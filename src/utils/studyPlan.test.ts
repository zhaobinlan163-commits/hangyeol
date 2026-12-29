import { it } from 'node:test';
import { alignDrawLevel } from './studyPlan';
import assert from 'node:assert/strict';
import {recordSessionAnswer} from './ebbinghaus';
import { filterGrammar } from '../data/grammarLibrary';
import { grammarTasks, dailyDrawRequest, scheduledReviews, studyProgress, wordQueues, missingDailyWords } from './studyPlan';
import { createDefaultDailyPlan, planForToday } from '../hooks/useLearningStore';
import { SEED_VOCAB_CARDS } from '../data/seedData';
import type { DailyStats } from '../types/learning';

it('switching exact levels frees pending slots, preserves reviews and resumes old words',()=>{
  const cards=[1,3,4,5,6].map(n=>({...SEED_VOCAB_CARDS[0],id:'topik-book-'+n,
    stage:0 as const,lastReviewedAt:undefined,addedFrom:'TOPIK 官方词书 · TOPIK '+n+'级'}));
  const plan={...createDefaultDailyPlan(5),drawnCardIds:[cards[0].id]};
  const fourth=alignDrawLevel({...plan,targetLevel:'TOPIK 4级'},cards);
  assert.deepEqual(fourth.drawnCardIds,[cards[2].id]);
  assert.equal(missingDailyWords(fourth),4);
  assert.deepEqual(wordQueues(cards,fourth).fresh,[cards[2]]);
  assert.deepEqual(planForToday(fourth,'tomorrow',cards).drawnCardIds,[cards[2].id]);
  assert.deepEqual(alignDrawLevel({...fourth,targetLevel:'TOPIK 1级'},cards).drawnCardIds,plan.drawnCardIds);
  const reviewed={...cards[0],lastReviewedAt:123,isForgotten:false};
  assert.deepEqual(wordQueues([reviewed],fourth).due,[reviewed]);
});

const stats: DailyStats = {
  xp: 300, todayXp: 150, todayReviewed: 60, todayPracticeSeconds: 900, dailyGoal: 5,
  dailyMinutesGoal: 15, dailyXpGoal: 150, lastStudyDate: '2026-01-01', streakDays: 2,
  masteredGrammarIds: [],
};
const plan = {...createDefaultDailyPlan(5, 'TOPIK 3级'), dateKey:'2026-01-01'};

it('selects unstudied grammar in grade order, counts once, and preserves the goal on rollover', () => {
  const { todo } = grammarTasks(plan, stats);
  assert.equal(todo.length,2);
  assert.ok(todo.every(item => item.grade === 3));
  const advanced = {...stats, readGrammarIds:[todo[0].id], masteredGrammarIds:[todo[1].id]};
  const today = {...plan, grammarGoal:3, grammarDoneIds:[todo[0].id,todo[0].id]};
  const current = grammarTasks(today,advanced);
  assert.equal(current.todo.length,2);
  assert.ok(current.todo.every(item => !todo.includes(item)));
  const tomorrow = planForToday(today,'2026-01-02');
  assert.equal(tomorrow.grammarGoal,3);
  assert.deepEqual(tomorrow.grammarDoneIds,[]);
  assert.equal(grammarTasks(tomorrow,advanced).todo.length,3);
});

it('keeps the new-word goal independent of repeated reviews, XP, and study time', () => {
  const today = {...plan, stage1ConfirmedIds:['a','a','b','c','d'], grammarDoneIds:grammarTasks(plan,stats).todo.map(g=>g.id)};
  assert.deepEqual(studyProgress(today),{learned:4,goal:5,complete:false,percent:80});
  today.stage1ConfirmedIds.push('e');
  assert.equal(studyProgress(today).complete,true);
  today.stage1ConfirmedIds.push('f');
  assert.deepEqual(studyProgress(today),{learned:6,goal:5,complete:true,percent:100});
});

it('schedules only due learned cards, prioritizes forgotten ones and excludes every local word from draws', () => {
  const cards = SEED_VOCAB_CARDS.slice(0,4).map((card,i)=>({
    ...card, stage: i === 0 ? 0 as const : 1 as const, lastReviewedAt: i ? 1 : undefined,
    nextReviewAt:[1,5,10,11][i], isForgotten:i>=2,
  }));
  assert.deepEqual(scheduledReviews(cards,10).map(c=>c.id),[cards[2].id,cards[1].id]);
  assert.deepEqual(dailyDrawRequest(cards,5,plan.targetLevel,'s'),{
    count:5,level:'TOPIK 3级',seed:'s',sequential:true,excludeWords:cards.map(c=>c.korean),
  });
});

it('loads a legacy plan, avoids mastered grammar and rotates when a grade is finished', () => {
  const legacy = { ...plan };
  delete legacy.grammarDoneIds;
  delete legacy.grammarGoal;
  const first = grammarTasks(legacy,stats);
  assert.equal(first.goal,2);
  assert.deepEqual(first.done,[]);
  const masteredGrammarIds = first.todo.map(item => item.id);
  const advanced = grammarTasks(legacy,{...stats, masteredGrammarIds});
  assert.ok(advanced.todo.every(item => !masteredGrammarIds.includes(item.id)));
  const allKnown = { ...stats, masteredGrammarIds: filterGrammar(3,'').map(item => item.id) };
  const review = grammarTasks(legacy, allKnown);
  const next = grammarTasks(planForToday(legacy, '2026-01-02'), allKnown);
  assert.equal(review.todo.length,2);
  assert.ok(review.todo.every(item => item.grade === 3));
  assert.notEqual(review.todo[0].id,next.todo[0].id);
});

it('does not count draws, forgotten words, reviews or yesterday’s confirmations',()=>{
  const today={...plan,drawnCardIds:['a','b'],stage1ForgottenIds:['b'],stage2ReviewedIds:['b'],stage1ConfirmedIds:['a']};
  assert.equal(studyProgress(today).learned,1);
  assert.equal(studyProgress(planForToday(today,'2026-01-02')).learned,0);
});

it('separates unfinished learning, consolidation, forgotten and due cards across reloads',()=>{
  const base=SEED_VOCAB_CARDS[0];
  const fresh={...base,id:'new',stage:0 as const,lastReviewedAt:undefined};
  const known={...base,id:'old',stage:2 as const,lastReviewedAt:1,nextReviewAt:10,isForgotten:false};
  const weak=recordSessionAnswer({...known,id:'weak'},'forgotten','flashcard',20);
  const checking={...known,id:'check'};
  const today={...plan,stage1ConfirmedIds:['check'],stage3PassedIds:[]};
  const queues=wordQueues([fresh,known,weak,checking],today);
  assert.deepEqual(queues.fresh,[fresh]);
  assert.deepEqual(queues.relearn,[weak]);
  assert.deepEqual(queues.check,[checking]);
  assert.deepEqual(queues.flash,[known]);
  const recovered=recordSessionAnswer(weak,'remembered','review',22);
  assert.equal(wordQueues([recovered],today).relearn.length,0);
  assert.equal(recordSessionAnswer(recovered,'remembered','check',24).nextReviewAt,recovered.nextReviewAt);
  assert.deepEqual(wordQueues([checking],{...today,stage3PassedIds:['check']}).due,[]);
  assert.equal(wordQueues([fresh],today).flash.length,0);
});

it('fills only the unassigned quota and does not discard words on a decrease',()=>{
  assert.equal(missingDailyWords(plan),5);
  assert.equal(missingDailyWords({...plan,drawnCardIds:['a','a','b','c','d']}),1);
  assert.equal(missingDailyWords({...plan,drawnCardIds:['1','2','3','4','5','6']}),0);
});

it('prioritizes uncertain words and excludes reviewed words regardless of old time intervals',()=>{
  const c={...SEED_VOCAB_CARDS[0],stage:2 as const,isForgotten:false,nextReviewAt:Date.now()+99999999};
  const a={...c,id:'a'},b={...c,id:'b',lastResult:'vague' as const},d={...c,id:'d',nextReviewAt:0};
  assert.deepEqual(wordQueues([a,b,d],{...plan,stage2ReviewedIds:['d']}).flash,[b,a]);
});

it('credits one flashcard step without consulting elapsed time, even during extra practice',()=>{
  const c={...SEED_VOCAB_CARDS[0],stage:2 as const,ebbinghausStep:2,isForgotten:false,nextReviewAt:999999};
  const first=recordSessionAnswer(c,'remembered','flashcard',1,true);
  assert.equal(first.ebbinghausStep,3);
  assert.equal(recordSessionAnswer(first,'remembered','flashcard',first.nextReviewAt+1).ebbinghausStep,3);
  assert.equal(recordSessionAnswer(first,'remembered','check',first.nextReviewAt+1).ebbinghausStep,3);
});

it('keeps unfinished learning, checking and flashcards across multiple midnights',()=>{
  const known={...SEED_VOCAB_CARDS[0],stage:2 as const,lastReviewedAt:10,isForgotten:false};
  const fresh={...known,id:'new',stage:0 as const,lastReviewedAt:undefined};
  const cards=[fresh,{...known,id:'check'},{...known,id:'done',lastReviewedAt:1},
    {...known,id:'review'},{...known,id:'weak',isForgotten:true}];
  const before={...plan,drawnCardIds:['new','check','removed'],stage1ConfirmedIds:['check'],stage2ReviewedIds:['done']};
  const after=planForToday(before,'2026-01-02',cards);
  assert.deepEqual(after.drawnCardIds,['new']);
  assert.equal(missingDailyWords(after),4);
  assert.equal(studyProgress(after).learned,0);
  assert.deepEqual(after.carryReviewIds,['review']);
  assert.equal(wordQueues(cards,after).flash[0].id,'review');
  const later=planForToday(after,'2026-01-05',cards);
  const q=wordQueues(cards,later);
  assert.deepEqual(q.fresh,[fresh]);
  assert.deepEqual(q.check.map(c=>c.id),['check']);
  assert.deepEqual(q.relearn.map(c=>c.id),['weak']);
  const finished=planForToday({...later,stage3PassedIds:['check'],stage2ReviewedIds:['review','done']},'2026-01-06',cards);
  assert.deepEqual(finished.carryCheckIds,[]);
  assert.deepEqual(finished.carryReviewIds,[]);
});
