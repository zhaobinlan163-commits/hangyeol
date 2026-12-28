import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultDailyPlan } from '../hooks/useLearningStore';
import { reconcile, snapshot, same } from './mergeProgress';

function archive() {
  return snapshot({
    hangyeol_vocab_v1: [{ id:'one', korean:'책', stage:0 }],
    hangyeol_chat_v1: [],
    hangyeol_notes_v1: [{id:'n', body:'original'}],
    hangyeol_daily_plan_v1: createDefaultDailyPlan(),
    hangyeol_stats_v2: {xp:100, todayReviewed:5, todayXp:20, todayPracticeSeconds:10, masteredGrammarIds:[], lastStudyDate:'2026-01-01'},
    hangyeol_checkin_v1: {'2026-01-01':10},
  });
}

it('merges offline work from both devices without losing new words, notes or check-ins', () => {
  const base = archive(), a = archive(), b = archive();
  a.hangyeol_vocab_v1[0].stage = 1;
  b.hangyeol_vocab_v1.push({...b.hangyeol_vocab_v1[0], id:'two', korean:'사과'});
  b.hangyeol_notes_v1[0].body = 'changed';
  a.hangyeol_checkin_v1['2026-01-01'] = 100;
  b.hangyeol_checkin_v1['2026-01-02'] = 30;
  a.hangyeol_stats_v2.xp += 15;
  b.hangyeol_stats_v2.xp += 20;
  b.hangyeol_stats_v2.masteredGrammarIds = ['g'];
  const { result, conflicts } = reconcile(a,b,base);
  assert.deepEqual(conflicts, []);
  assert.equal(result.hangyeol_stats_v2.xp,135);
  assert.deepEqual(result.hangyeol_stats_v2.masteredGrammarIds,['g']);
  assert.deepEqual(result.hangyeol_checkin_v1,{'2026-01-01':100,'2026-01-02':30});
  assert.deepEqual(result.hangyeol_vocab_v1.map(c => c.stage),[1,0]);
  assert.equal(result.hangyeol_notes_v1[0].body,'changed');
  assert.equal(reconcile(result,b,b).result.hangyeol_stats_v2.xp,135);
});

it('honors deletions with known base and flags concurrent edits or delete versus edit', () => {
  const a = archive(), b = archive(), base = archive();
  a.hangyeol_notes_v1 = [];
  assert.deepEqual(reconcile(a,b,base).result.hangyeol_notes_v1,[]);
  assert.equal(reconcile(a,b).result.hangyeol_notes_v1.length,1);
  b.hangyeol_notes_v1[0].body = 'remote';
  assert.deepEqual(reconcile(a,b,base).conflicts,['笔记']);
  assert.equal(reconcile(a,b,base,'remote').result.hangyeol_notes_v1[0].body,'remote');
  assert.equal(reconcile(a,b,base,'local').result.hangyeol_notes_v1.length,0);
  assert.equal(base.hangyeol_notes_v1[0].body,'original');
});

it('does not double-count legacy XP and rejects malformed or over-capacity imports', () => {
  const a = archive();
  assert.equal(reconcile(a,a).result.hangyeol_stats_v2.xp,100);
  assert.ok(same({a:1,b:2},{b:2,a:1}));
  assert.throws(() => snapshot({...a, hangyeol_vocab_v1:[{}]}));
  assert.throws(() => snapshot({...a, hangyeol_chat_v1:Array.from({length:41},(_,i)=>({id:String(i)}))}));
});

it('merges daily grammar and independent reading history while accepting the original plan shape', () => {
  const a = archive(), b = archive();
  delete a.hangyeol_daily_plan_v1.grammarGoal;
  a.hangyeol_daily_plan_v1.grammarDoneIds = ['a'];
  b.hangyeol_daily_plan_v1.grammarDoneIds = ['b'];
  b.hangyeol_daily_plan_v1.grammarGoal = 4;
  a.hangyeol_stats_v2.readGrammarIds = ['a'];
  b.hangyeol_stats_v2.readGrammarIds = ['b'];
  const { result } = reconcile(a,b);
  assert.deepEqual(result.hangyeol_stats_v2.readGrammarIds,['a','b']);
  assert.deepEqual(result.hangyeol_daily_plan_v1.grammarDoneIds,['a','b']);
  assert.equal(result.hangyeol_daily_plan_v1.grammarGoal,4);
  b.hangyeol_daily_plan_v1.dateKey = '2099-01-01';
  assert.deepEqual(reconcile(a,b).result.hangyeol_daily_plan_v1.grammarDoneIds,['b']);
});

import { buildQuestions, submitAnswer, type Paper } from './practice';

it('preserves independent papers, detects divergent answers and accepts legacy backups', () => {
  const a = archive(), b = archive();
  const paper: Paper = {id:'a',mode:'test',level:1,topic:'blank',startedAt:1,
    questions:buildQuestions('blank',1,5,[]),answers:[]};
  a.hangyeol_practice_v1 = [paper];
  assert.deepEqual(reconcile(a,b,a).result.hangyeol_practice_v1,[paper]);
  b.hangyeol_practice_v1 = [{...paper,id:'b'}];
  assert.equal(reconcile(a,b).result.hangyeol_practice_v1?.length,2);
  const base = structuredClone(a);
  a.hangyeol_practice_v1 = [submitAnswer(paper,paper.questions[0].id,'가')];
  b.hangyeol_practice_v1 = [paper];
  assert.equal(reconcile(b,a).result.hangyeol_practice_v1?.[0].answers.length,1);
  assert.deepEqual(reconcile(b,a).conflicts,[]);
  assert.equal(reconcile(a,{...b,hangyeol_practice_v1:[]},base).result.hangyeol_practice_v1?.length,1);
  b.hangyeol_practice_v1 = [submitAnswer(paper,paper.questions[0].id,'나')];
  assert.ok(reconcile(a,b,base).conflicts.includes('答题记录'));
  assert.throws(() => snapshot({...a,hangyeol_practice_v1:[{id:'bad'}]}));
});

it('preserves long-term notes past the previous 500 note cutoff', () => {
  const first = archive();
  const notes = Array.from({length:501},(_,i) => ({id:'note-'+i,body:'한글'}));
  const merged = reconcile(snapshot({...first,hangyeol_notes_v1:notes}),archive());
  assert.equal(merged.result.hangyeol_notes_v1.length,502);
});

it('keeps the newest grammar rating from each device without losing other mastery',()=>{
  const base=archive(),a=archive(),b=archive();
  a.hangyeol_stats_v2.grammarRatings={g:{known:true,at:4},h:{known:true,at:2}};
  a.hangyeol_stats_v2.masteredGrammarIds=['g','h'];
  b.hangyeol_stats_v2.grammarRatings={g:{known:false,at:5}};
  const {result}=reconcile(a,b,base);
  assert.deepEqual(result.hangyeol_stats_v2.masteredGrammarIds,['h']);
  assert.equal(result.hangyeol_stats_v2.grammarRatings?.g.known,false);
});

it('merges sentence bookmarks and respects newer removals',()=>{
  const a=archive(), b=archive();
  const cue={id:'1',startSec:0,endSec:1,korean:'한국어',chinese:'韩语'};
  const mark={cue,at:10,title:'lesson',track:'track'};
  a.hangyeol_stats_v2.videoMarks={a:mark,b:mark};
  b.hangyeol_stats_v2.videoMarks={a:{...mark,at:20,cue:undefined},c:mark};
  const merged=reconcile(a,b).result.hangyeol_stats_v2.videoMarks!;
  assert.equal(merged.a.cue,undefined);
  assert.equal(merged.b.cue?.korean,'한국어');
  assert.equal(merged.c.cue?.chinese,'韩语');
});
