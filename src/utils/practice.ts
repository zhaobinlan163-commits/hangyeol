import { blanks } from '../data/practiceBlanks';
import { lessons, type GrammarLevelFilter } from '../data/grammarLibrary';
import type { OfficialTopikWord } from '../types/learning';
import { normalizeKoreanInput } from './korean';

export const topics = {
  mixed: '综合', vocab: '词汇选择', grammar: '语法选择', blank: '填空', spelling: '拼写',
} as const;
export type Topic = keyof typeof topics;
export type Kind = Exclude<Topic,'mixed'>;
export type Question = {
  id: string;
  kind: Kind;
  sourceId: string;
  grade: number;
  prompt: string;
  clue: string;
  options: string[];
  answer: string;
  explanation: string;
};
export type Attempt = {
  id: string;
  questionId: string;
  response: string;
  correct: boolean;
  answeredAt: number;
};
export type Paper = {
  id: string;
  topic: Topic;
  mode: 'practice' | 'test';
  level: GrammarLevelFilter;
  startedAt: number;
  finishedAt?: number;
  questions: Question[];
  answers: Attempt[];
};

function shuffle<T>(list: T[]) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function choices(answer: string, candidates: string[]) {
  const distinct = [...new Set(candidates)].filter(v => v && v !== answer);
  if (distinct.length < 3) throw Error('可用选项不足');
  return shuffle([answer,...shuffle(distinct).slice(0,3)]);
}

function initials(value: string) {
  const letters = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  return value.replace(/[가-힣]/g, c => letters[Math.floor((c.charCodeAt(0)-44032)/588)]);
}

export function buildQuestions(topic: Topic, level: GrammarLevelFilter, count: 5 | 10, words: OfficialTopikWord[]) {
  const grades = lessons.filter(g => level === 'all' || g.grade === level);
  const grammar = shuffle(grades);
  const pool = shuffle(words.filter(w => level === 'all' || w.levelNum === level));
  const used = new Set<string>();
  const kinds: Kind[] = ['vocab','blank','spelling','grammar'];
  // Reserve cloze items first so an earlier grammar question cannot exhaust them.
  const order = Array.from({length:count}, (_,i) => topic === 'mixed' ? kinds[i%4] : topic);
  const cloze = grammar.filter(g => blanks[g.id]).slice(0,order.filter(kind => kind === 'blank').length);
  return order.map((kind): Question => {
    if (kind === 'vocab' || kind === 'spelling') {
      const w = pool.find(item => !used.has(item.id) && (kind !== 'spelling' || /^[가-힣 ]+$/.test(item.korean)));
      if (!w) throw Error('词汇不足，请换级别');
      used.add(w.id);
      const choice = kind === 'vocab';
      const answer = choice ? w.meaningZh : w.korean;
      const meanings = new Set(w.meaningZh.split(/[、，,；;／/]/).map(s => s.trim()));
      const candidates = pool.filter(other => !other.meaningZh.split(/[、，,；;／/]/).some(part => meanings.has(part.trim())));
      return {
        id: kind + ':' + w.id, kind, sourceId:w.id, grade:w.levelNum,
        prompt: choice ? w.korean : w.meaningZh,
        clue: choice ? w.pos : w.pos + ' · ' + initials(w.korean),
        answer, options: choice ? choices(answer,candidates.map(o => o.meaningZh)) : [],
        explanation: [w.korean + ' · ' + w.meaningZh, w.collocation && w.collocation + ' · ' + w.collocationZh].filter(Boolean).join('。'),
      };
    }
    const g = kind === 'blank' ? cloze.pop() : grammar.find(item => !used.has(item.id) && !cloze.includes(item));
    if (!g) throw Error('语法题量不足');
    used.add(g.id);
    const base = { id:kind + ':' + g.id, kind, sourceId:g.id, grade:g.grade };
    if (kind === 'blank') {
      const answer = blanks[g.id];
      const ex = g.examples.slice().reverse().find(item => item.korean.includes(answer));
      if (!ex) throw Error('例句已更新，请重新出题');
      return { ...base, answer, options:[], prompt:ex.korean.replace(answer,'____'),
        clue: ex.chinese + ' · ' + initials(answer), explanation: ex.korean + ' · ' + g.pattern + '。' + g.commonMistake };
    }
    const ex = g.examples[0];
    const others = grades.filter(other => other.id !== g.relatedId && other.relatedId !== g.id);
    return { ...base, prompt: ex.korean, clue: g.titleZh, answer:g.pattern,
      options:choices(g.pattern,others.map(other => other.pattern)),
      explanation:ex.chinese + '。' + g.summary };
  });
}

const normalized = (value: string) => normalizeKoreanInput(value.normalize('NFC')).trim();

export function submitAnswer(paper: Paper, questionId: string, input: string, now = Date.now()): Paper {
  const q = paper.questions[paper.answers.length];
  if (!q || paper.finishedAt || q.id !== questionId || !normalized(input)) return paper;
  if (q.options.length && !q.options.includes(input)) return paper;
  const correct = q.options.length ? input === q.answer : normalized(input) === normalized(q.answer);
  const answers = [...paper.answers, {
    id: paper.id + ':' + q.id, questionId:q.id, response:input.trim(), correct, answeredAt:now,
  }];
  return { ...paper, answers, finishedAt: answers.length === paper.questions.length ? now : undefined };
}

export function score(paper: Paper) {
  const correct = paper.answers.filter(a => a.correct).length;
  return { correct, percent: Math.round(correct * 100 / paper.questions.length) };
}

// Preserve the original prompts and options even when the wordbook is updated.
export function printablePaper(paper: Paper) {
  return {
    questions: paper.questions.map(({id, kind, prompt, clue, options}) => ({ id, kind, prompt, clue, options })),
    key: paper.questions.map(({id, answer, explanation}) => ({id, answer, explanation})),
  };
}
