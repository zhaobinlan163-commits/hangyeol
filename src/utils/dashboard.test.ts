import { it } from 'node:test';
import assert from 'node:assert/strict';
import { coverage, examStats, studyTime } from './dashboard';
import { lessons } from '../data/grammarLibrary';
import { buildQuestions, submitAnswer, type Paper } from './practice';

it('uses local calendar days across years and excludes future dates', () => {
  const time = studyTime({'2025-12-25':50,'2025-12-26':20,'2026-01-01':10,'2026-01-02':35},new Date(2026,0,1));
  assert.equal(time.total,80);
  assert.equal(time.recent,30);
  assert.equal(time.week.length,7);
  assert.equal(time.week[1].seconds,0);
});

it('counts known book words once and accepts legacy grammar records', () => {
  const id = lessons[0].id;
  const result = coverage([{korean:'가',stage:5},{korean:'가',stage:5},{korean:'나',stage:4}],
    {masteredGrammarIds:[id,id,'unknown']},[['가','나']]);
  assert.equal(result.grades[0].known,1);
  assert.equal(result.mastered,1);
  assert.equal(result.read,0);
  assert.equal(result.grades.reduce((sum,g)=>sum+g.grammar,0),248);
});

it('weights completed tests by question count and keeps practice errors separate', () => {
  function testPaper(count:5|10, correct:boolean) {
    let p:Paper = {id:String(count),mode:'test',level:1,topic:'blank',startedAt:1,questions:buildQuestions('blank',1,count,[]),answers:[]};
    for (const q of p.questions) p = submitAnswer(p,q.id,correct?q.answer:'错误',3);
    return p;
  }
  const a = testPaper(5,true), b = testPaper(10,false);
  const open = {...b,finishedAt:undefined,answers:b.answers.slice(0,1)};
  assert.deepEqual(examStats([open]),examStats([]));
  const result = examStats([a,b,{...open,mode:'practice'}]);
  assert.equal(result.correct,5);
  assert.equal(result.total,15);
  assert.equal(result.weak[0].wrong,2);
});
