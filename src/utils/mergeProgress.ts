import { validateHistory } from './practiceHistory';
import type { ChatMessage, DailyStats, DailyVocabPlan, StudyNote, VocabCard } from '../types/learning';

export type Snapshot = {
  hangyeol_practice_v1?: ReturnType<typeof validateHistory>;
  hangyeol_vocab_v1: VocabCard[];
  hangyeol_notes_v1: StudyNote[];
  hangyeol_chat_v1: ChatMessage[];
  hangyeol_stats_v2: DailyStats;
  hangyeol_daily_plan_v1: DailyVocabPlan;
  hangyeol_checkin_v1: Record<string, number>;
};

export function snapshot(data: Record<string, unknown>): Snapshot {
  const s = data as Snapshot;
  const marks=s.hangyeol_stats_v2?.videoMarks;
  if(marks!==undefined && (!marks || typeof marks!=='object' || Array.isArray(marks) ||
    Object.values(marks).some(m=>!m||!Number.isFinite(m.at)||typeof m.track!=='string'||typeof m.title!=='string'||
      (m.cue!==undefined && (!m.cue||typeof m.cue.korean!=='string'||typeof m.cue.id!=='string'||
       !Number.isFinite(m.cue.startSec)||!Number.isFinite(m.cue.endSec)||typeof m.cue.chinese!=='string'))))) throw Error('视频收藏格式错误');
  const ratings=s.hangyeol_stats_v2?.grammarRatings;
  if(ratings!==undefined && (!ratings || typeof ratings!=='object' || Array.isArray(ratings) ||
    Object.values(ratings).some(r=>!r || !Number.isFinite(r.at)||typeof r.known!=='boolean'))) throw Error('语法闪卡格式错误');
  if (s.hangyeol_practice_v1 !== undefined) validateHistory(s.hangyeol_practice_v1);
  for (const rows of [s.hangyeol_vocab_v1, s.hangyeol_notes_v1, s.hangyeol_chat_v1]) {
    if (!Array.isArray(rows) || rows.some(row => !row || !row.id || typeof row.id !== 'string') ||
        new Set(rows.map(row => row.id)).size !== rows.length) throw Error('记录格式错误');
  }
  for (const ids of [s.hangyeol_stats_v2?.readGrammarIds, s.hangyeol_daily_plan_v1?.grammarDoneIds, s.hangyeol_daily_plan_v1?.carryCheckIds, s.hangyeol_daily_plan_v1?.carryReviewIds]) {
    if (ids !== undefined && (!Array.isArray(ids) || ids.some(id => typeof id !== 'string'))) throw Error('学习进度格式错误');
  }
  if (!s.hangyeol_vocab_v1.every(c => typeof c.korean === 'string' && Number.isInteger(c.stage) && c.stage >= 0 && c.stage <= 5)
      || !Number.isFinite(s.hangyeol_stats_v2?.xp)
      || !Array.isArray(s.hangyeol_stats_v2?.masteredGrammarIds)
      || !Array.isArray(s.hangyeol_daily_plan_v1?.drawnCardIds)
      || !s.hangyeol_checkin_v1 || typeof s.hangyeol_checkin_v1 !== 'object' || Array.isArray(s.hangyeol_checkin_v1)
      || Object.entries(s.hangyeol_checkin_v1).some(([day, secs]) => !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(secs) || secs < 0)
      || s.hangyeol_chat_v1.length > 40) throw Error('存档不完整');
  return s;
}

// PostgreSQL jsonb may reorder object fields.
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && same(v, (b as Record<string, unknown>)[k]));
}

function union(a: string[], b: string[]) {
  return [...new Set([...a, ...b])];
}

export type Choice = 'local' | 'remote';
export function reconcile(local: Snapshot, remote: Snapshot, base?: Snapshot, choice?: Choice) {
  const conflicts: string[] = [];
  function pick<T>(label: string, l: T, r: T, old?: T): T {
    if (same(l, r) || same(r, old)) return l;
    if (same(l, old)) return r;
    conflicts.push(label);
    return choice === 'remote' ? r : l;
  }
  function rows<T extends {id:string}>(label: string, localRows: T[], remoteRows: T[], oldRows: T[] = []) {
    const index = (list: T[]) => new Map(list.map(row => [row.id, row]));
    const l = index(localRows), r = index(remoteRows), old = index(oldRows);
    const merged: T[] = [];
    for (const id of new Set([...l.keys(), ...r.keys()])) {
      const item = pick(label, l.get(id), r.get(id), old.get(id));
      if (item) merged.push(item);
    }
    return merged;
  }
  const checkins = { ...local.hangyeol_checkin_v1 };
  for (const [day, seconds] of Object.entries(remote.hangyeol_checkin_v1)) {
    checkins[day] = Math.max(checkins[day] || 0, seconds);
  }
  const l = local.hangyeol_stats_v2, r = remote.hangyeol_stats_v2, old = base?.hangyeol_stats_v2;
  const stats = { ...(l.lastStudyDate >= r.lastStudyDate ? l : r) };
  // Independent increases are additive only with a common baseline.
  const total = (a: number, b: number, start?: number) =>
    start === undefined ? Math.max(a, b) : Math.max(a, b, a + b - start);
  stats.xp = total(l.xp, r.xp, old?.xp);
  if (l.lastStudyDate === r.lastStudyDate) {
    for (const key of ['todayXp', 'todayReviewed'] as const) {
      stats[key] = total(l[key], r[key], old && (old.lastStudyDate === l.lastStudyDate ? old[key] : 0));
    }
    stats.todayPracticeSeconds = Math.max(l.todayPracticeSeconds, r.todayPracticeSeconds);
  }
  stats.readGrammarIds = union(l.readGrammarIds ?? [], r.readGrammarIds ?? []);
  stats.masteredGrammarIds = union(l.masteredGrammarIds, r.masteredGrammarIds);
  if(l.videoMarks||r.videoMarks){
    const marks={...l.videoMarks};
    for(const [key,mark] of Object.entries(r.videoMarks??{})){
      if(!Object.hasOwn(marks,key)||mark.at>marks[key].at) marks[key]=mark;
    }
    stats.videoMarks=marks;
  }
  if(l.grammarRatings || r.grammarRatings){
    const ratings={...l.grammarRatings};
    for(const [id,rating] of Object.entries(r.grammarRatings??{})){
      if(!Object.hasOwn(ratings,id)||rating.at>ratings[id].at) ratings[id]=rating;
    }
    stats.grammarRatings=ratings;
    const known=new Set(stats.masteredGrammarIds);
    for(const [id,rating] of Object.entries(ratings)) rating.known?known.add(id):known.delete(id);
    stats.masteredGrammarIds=[...known];
  }
  const a = local.hangyeol_daily_plan_v1, b = remote.hangyeol_daily_plan_v1, prev = base?.hangyeol_daily_plan_v1;
  const plan = { ...(a.dateKey >= b.dateKey ? a : b) };
  plan.grammarGoal = pick('语法目标', a.grammarGoal ?? 2, b.grammarGoal ?? 2, prev?.grammarGoal ?? 2);
  if (a.dateKey === b.dateKey) {
    plan.carryCheckIds = union(a.carryCheckIds ?? [], b.carryCheckIds ?? []);
    plan.carryReviewIds = union(a.carryReviewIds ?? [], b.carryReviewIds ?? []);
    plan.grammarDoneIds = union(a.grammarDoneIds ?? [], b.grammarDoneIds ?? []);
    plan.dailyCount = pick('词量', a.dailyCount, b.dailyCount, prev?.dailyCount);
    plan.targetLevel = pick('等级', a.targetLevel, b.targetLevel, prev?.targetLevel);
    plan.drawNonce = Math.max(a.drawNonce, b.drawNonce);
    for (const key of ['drawnCardIds','stage1ConfirmedIds','stage1ForgottenIds','stage2ReviewedIds','stage3PassedIds','stage3FailedIds'] as const) {
      // Respect a one-sided reset instead of bringing back yesterday's or deleted IDs.
      const previous = prev?.dateKey === a.dateKey ? prev[key] : undefined;
      plan[key] = same(a[key], previous) ? b[key] : same(b[key], previous) ? a[key] : union(a[key], b[key]);
    }
    plan.stage3PassedIds = plan.stage3PassedIds.filter(id => !plan.stage3FailedIds.includes(id));
  }
  stats.dailyGoal = plan.dailyCount;
  for (const key of ['dailyMinutesGoal', 'dailyXpGoal'] as const) {
    stats[key] = pick('目标', l[key], r[key], old?.[key]);
  }
  // Attempts are append-only. A shorter shared prefix can safely resume on either device.
  const papers = new Map((local.hangyeol_practice_v1 ?? []).map(p => [p.id,p]));
  for (const incoming of remote.hangyeol_practice_v1 ?? []) {
    const current = papers.get(incoming.id);
    if (!current) {
      papers.set(incoming.id,incoming);
      continue;
    }
    const shared = Math.min(current.answers.length,incoming.answers.length);
    if (same(current.questions,incoming.questions) && current.mode === incoming.mode &&
        same(current.answers.slice(0,shared),incoming.answers.slice(0,shared))) {
      if (incoming.answers.length > shared) papers.set(incoming.id,incoming);
    } else {
      conflicts.push('答题记录');
      if (choice === 'remote') papers.set(incoming.id,incoming);
    }
  }
  const result = snapshot({
    ...(local.hangyeol_practice_v1 || remote.hangyeol_practice_v1 ? {
      hangyeol_practice_v1: [...papers.values()].sort((a,b) => b.startedAt - a.startedAt),
    } : {}),
    hangyeol_vocab_v1: rows('词卡', local.hangyeol_vocab_v1, remote.hangyeol_vocab_v1, base?.hangyeol_vocab_v1),
    hangyeol_notes_v1: rows('笔记', local.hangyeol_notes_v1, remote.hangyeol_notes_v1, base?.hangyeol_notes_v1),
    hangyeol_chat_v1: rows('对话', local.hangyeol_chat_v1, remote.hangyeol_chat_v1, base?.hangyeol_chat_v1)
      .sort((x,y) => x.createdAt - y.createdAt),
    hangyeol_checkin_v1: checkins, hangyeol_stats_v2: stats, hangyeol_daily_plan_v1: plan,
  });
  return { result, conflicts };
}
