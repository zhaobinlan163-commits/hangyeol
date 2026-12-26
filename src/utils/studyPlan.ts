import { byId, lessons } from '../data/grammarLibrary';
import type { DailyStats, DailyVocabPlan, VocabCard } from '../types/learning';
import { buildEbbinghausReviewQueue, isPendingLearn } from './ebbinghaus';

export function grammarGoal(value?: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : 2;
}

export function grammarTasks(plan: DailyVocabPlan, stats: DailyStats) {
  const goal = grammarGoal(plan.grammarGoal);
  const done = [...new Set(plan.grammarDoneIds)].filter(id => byId.has(id));
  const seen = new Set([...(stats.readGrammarIds ?? []), ...stats.masteredGrammarIds]);
  const pool = lessons.filter(item => (plan.targetLevel === 'all' || plan.targetLevel === 'TOPIK ' + item.grade + '级')
    && !done.includes(item.id));
  const fresh = pool.filter(item => !seen.has(item.id));
  const known = pool.filter(item => seen.has(item.id));
  // Rotate familiar material only after the selected grade runs out of new lessons.
  const offset = known.length ? Math.floor(Date.parse(plan.dateKey) / 86400000) % known.length : 0;
  const todo = [...fresh, ...known.slice(offset), ...known.slice(0, offset)].slice(0, Math.max(0, goal - done.length));
  return { goal, done, todo };
}

export function scheduledReviews(cards: VocabCard[], now = Date.now()) {
  const due = cards.filter(card => !isPendingLearn(card) && card.stage > 0 && card.nextReviewAt <= now);
  return buildEbbinghausReviewQueue(due, [], now, due.length);
}

export function studyProgress(plan: DailyVocabPlan, stats: DailyStats, due: number, seconds: number) {
  const learned = new Set(plan.stage1ConfirmedIds).size;
  const grammar = new Set(plan.grammarDoneIds?.filter(id => byId.has(id))).size;
  const completed = [
    learned >= plan.dailyCount,
    grammar >= grammarGoal(plan.grammarGoal),
    due === 0,
    stats.todayXp >= stats.dailyXpGoal,
    seconds >= stats.dailyMinutesGoal * 60,
  ];
  return { learned, grammar, completed: completed.filter(Boolean).length, total: completed.length };
}

export function dailyDrawRequest(cards: VocabCard[], count: number, level: DailyVocabPlan['targetLevel'], seed: string) {
  return { count, level, sequential: true, excludeWords: cards.map(c => c.korean), seed };
}
