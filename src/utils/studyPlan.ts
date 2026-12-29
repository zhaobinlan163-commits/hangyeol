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

export function studyProgress(plan: DailyVocabPlan) {
  const learned = new Set(plan.stage1ConfirmedIds).size;
  const goal = plan.dailyCount;
  return { learned, goal, complete: learned >= goal, percent: Math.min(100, 100 * learned / goal) };
}

export function dailyDrawRequest(cards: VocabCard[], count: number, level: DailyVocabPlan['targetLevel'], seed: string) {
  return { count, level, sequential: true, excludeWords: cards.map(c => c.korean), seed };
}

export const GROUP_SIZE = 5;

// Keep initial learning, forgotten cards and interrupted consolidation disjoint.
export function missingDailyWords(plan: DailyVocabPlan){
  return Math.max(0,plan.dailyCount-new Set(plan.drawnCardIds).size);
}

export function cardLevel(card:VocabCard){
  return (card.id.startsWith('topik-book-') && card.addedFrom?.match(/TOPIK [1-6]级/)?.[0]) || card.topikLevel;
}

export function matchesDrawLevel(card:VocabCard,level:DailyVocabPlan['targetLevel']){
  // topikLevel groups 3/4 and 5/6. Official cards retain the exact grade in their source.
  if(level==='all' || !card.id.startsWith('topik-book-')) return true;
  const grade=cardLevel(card);
  return !grade || grade.includes(level.slice(6,7));
}

export function alignDrawLevel(plan:DailyVocabPlan,cards:VocabCard[]){
  const pending=cards.filter(isPendingLearn);
  const parked=new Set(pending.filter(c=>!matchesDrawLevel(c,plan.targetLevel)).map(c=>c.id));
  const ids=new Set(plan.drawnCardIds.filter(id=>!parked.has(id)));
  for(const c of pending){
    if(ids.size>=plan.dailyCount) break;
    if(c.id.startsWith('topik-book-') && !parked.has(c.id)) ids.add(c.id);
  }
  const drawnCardIds=[...ids];
  return drawnCardIds.length===plan.drawnCardIds.length && drawnCardIds.every((id,i)=>id===plan.drawnCardIds[i])
    ? plan : {...plan,drawnCardIds};
}

export function wordQueues(cards:VocabCard[],plan:DailyVocabPlan){
  const drawn=new Set(plan.drawnCardIds);
  const fresh=cards.filter(c=>isPendingLearn(c) && matchesDrawLevel(c,plan.targetLevel))
    .sort((a,b)=>Number(drawn.has(a.id))-Number(drawn.has(b.id)));
  const known=cards.filter(c=>!isPendingLearn(c));
  const relearn=known.filter(c=>c.isForgotten);
  const confirmed=new Set([...plan.stage1ConfirmedIds,...(plan.carryCheckIds??[])]);
  const passed=new Set(plan.stage3PassedIds);
  const check=known.filter(c=>!c.isForgotten && confirmed.has(c.id) && !passed.has(c.id));
  const checking=new Set(check.map(c=>c.id));
  const reviewable=known.filter(c=>!c.isForgotten && !checking.has(c.id));
  const reviewed=new Set([...plan.stage1ConfirmedIds,...plan.stage2ReviewedIds,...plan.stage3PassedIds]);
  const priority=new Map(plan.carryReviewIds?.map((id,i)=>[id,i]));
  const ordered=reviewable.sort((a,b)=>(priority.get(a.id)??Infinity)-(priority.get(b.id)??Infinity)
    || Number(b.lastResult==='vague')-Number(a.lastResult==='vague')
    || (a.lastReviewedAt??0)-(b.lastReviewedAt??0));
  const due=ordered.filter(c=>!reviewed.has(c.id));
  const flash=(due.length ? due : ordered).slice(0,plan.dailyCount);
  return {fresh,relearn,check,due,flash};
}
