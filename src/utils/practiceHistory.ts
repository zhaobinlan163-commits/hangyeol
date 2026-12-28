import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate';
import type { Paper } from './practice';

export const historyKey = 'hangyeol_practice_v1';
const text = (v: unknown) => typeof v === 'string' && !!v.trim();
const grade = (v: unknown) => Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 6;

function valid(p: Paper) {
  return p && text(p.id) && ['practice','test'].includes(p.mode)
    && ['mixed','grammar','vocab','blank','spelling'].includes(p.topic)
    && (p.level === 'all' || grade(p.level)) && Number.isFinite(p.startedAt)
    && Array.isArray(p.questions) && ((p.questions.length >= 1 && p.questions.length <= 5) || p.questions.length === 10)
    && p.questions.every(q => q && [q.id,q.prompt,q.sourceId,q.answer,q.explanation].every(text)
      && (q.audio===undefined || (q.audio && text(q.audio.text) && (q.audio.clip===undefined ||
        (q.audio.clip && /^[a-zA-Z0-9_-]{11}$/.test(q.audio.clip.videoId) &&
          Number.isFinite(q.audio.clip.start) && q.audio.clip.start>=0 &&
          Number.isFinite(q.audio.clip.end) && q.audio.clip.end>q.audio.clip.start))))
      && (q.lessonTask===undefined || ['句意选择','接续判断','原句填空'].includes(q.lessonTask))
      && (q.videoTitle===undefined||text(q.videoTitle))
      && typeof q.clue === 'string' && (grade(q.grade)||(q.grade===0 && q.videoTitle && q.audio && q.kind==='spelling')) && Array.isArray(q.options)
      && (['grammar','vocab'].includes(q.kind)
        ? q.options.length === 4 && q.options.every(text) && q.options.includes(q.answer)
        : ['blank','spelling'].includes(q.kind) && !q.options.length))
    && new Set(p.questions.map(q => q.id)).size === p.questions.length
    && Array.isArray(p.answers) && p.answers.length <= p.questions.length
    && p.answers.every((a,i) => a && a.questionId === p.questions[i].id
      && a.id === p.id + ':' + a.questionId && text(a.response)
      && typeof a.correct === 'boolean' && Number.isFinite(a.answeredAt))
    && (p.answers.length === p.questions.length ? Number.isFinite(p.finishedAt) : p.finishedAt === undefined);
}

export function validateHistory(value: unknown): Paper[] {
  if (!Array.isArray(value) || !value.every(valid) || new Set(value.map(p => p.id)).size !== value.length)
    throw Error('答题记录格式错误');
  return value;
}

// Only local storage uses compression. Cloud and portable exports retain plain arrays.
const prefix = 'gzip1:';
export function encodeHistory(history: Paper[]) {
  const json = JSON.stringify(history);
  if (json.length < 65536) return json;
  const bytes = gzipSync(strToU8(json), {level: 1});
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i,i+8192));
  }
  return prefix + btoa(binary);
}

export function decodeHistory(raw: string) {
  if (!raw.startsWith(prefix)) return validateHistory(JSON.parse(raw));
  const bytes = Uint8Array.from(atob(raw.slice(prefix.length)), c => c.charCodeAt(0));
  return validateHistory(JSON.parse(strFromU8(gunzipSync(bytes))));
}

export function readHistory() {
  return decodeHistory(window.localStorage.getItem(historyKey) ?? '[]');
}

export function savePaper(paper: Paper) {
  const history = readHistory();
  const previous = history.find(p => p.id === paper.id);
  // Reject stale tabs, including equally long but divergent answer histories.
  if (previous ? previous.answers.length + 1 !== paper.answers.length ||
      previous.answers.some((a,i) => a.id !== paper.answers[i].id ||
        a.response !== paper.answers[i].response || a.answeredAt !== paper.answers[i].answeredAt)
      : paper.answers.length !== 0)
    throw Error('记录已变化，请刷新');
  const next = validateHistory([paper,...history.filter(p => p.id !== paper.id)]);
  window.localStorage.setItem(historyKey, encodeHistory(next));
  return next;
}
