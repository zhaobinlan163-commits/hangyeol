import {videoQuestions,savedLines,markKey} from './videoReview';
import {grammarDeck} from './grammarDeck';
import {listeningQuestions} from './listening';
import {forms,collectHits,wordStatus} from './videoWords';
import {SEED_VOCAB_CARDS} from '../data/seedData';
import { analyzePractice } from './practiceReview';
import { validateHistory } from './practiceHistory';
import { historyKey, savePaper, readHistory } from './practiceHistory';
import { applyProgress, collectProgress } from './progressSync';
import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blanks } from '../data/practiceBlanks';
import { lessons, levels, byId } from '../data/grammarLibrary';
import { lessonQuestions, buildQuestions, printablePaper, score, submitAnswer, topics, type Topic, type Paper } from './practice';
import type { OfficialTopikWord } from '../types/learning';

const words: OfficialTopikWord[] = JSON.parse(fs.readFileSync('data/topik-official-book.json','utf8'));
function sample(): Paper {
  return {id:'session',topic:'blank',mode:'test',startedAt:10,level:1,
    questions:buildQuestions('blank',1,5,[]), answers:[]};
}

it('every curated blank belongs to an existing example and every grade has enough', () => {
  assert.equal(Object.keys(blanks).length,72);
  for (const [id, answer] of Object.entries(blanks)) {
    assert.ok(byId.get(id)?.examples.some(ex => ex.korean.includes(answer)),id);
  }
});

it('all six grades support every topic with distinct sources and unique choices', () => {
  for (const grade of levels) for (const topic of Object.keys(topics) as Topic[]) {
    const questions = buildQuestions(topic,grade,10,words);
    assert.equal(new Set(questions.map(q=>q.sourceId)).size,10);
    if (topic === 'mixed') assert.equal(new Set(questions.map(q=>q.kind)).size,4);
    for (const q of questions) {
      assert.equal(q.grade,grade);
      if (q.kind === 'grammar' || q.kind === 'vocab') {
        assert.equal(q.options.length,4);
        assert.equal(new Set(q.options).size,4);
        assert.ok(q.options.includes(q.answer));
      }
      if (q.kind === 'blank') assert.ok(byId.get(q.sourceId)?.examples.some(ex => ex.korean === q.prompt.replace('____',q.answer)));
    }
  }
});

it('ignores empty, duplicate and late submissions, normalizes Hangul and scores once', () => {
  let paper = sample();
  const first = paper.questions[0];
  assert.equal(submitAnswer(paper,first.id,' ? '),paper);
  paper = submitAnswer(paper,first.id, first.answer.normalize('NFD')+'。',123);
  assert.equal(submitAnswer(paper,first.id,'bad'),paper);
  assert.equal(paper.answers[0].correct,true);
  assert.equal(paper.answers[0].answeredAt,123);
  for(const q of paper.questions.slice(1)) paper = submitAnswer(paper,q.id,'틀림',456);
  assert.equal(paper.finishedAt,456);
  assert.deepEqual(score(paper),{correct:1,percent:20});
  assert.equal(submitAnswer(paper,first.id,'again'),paper);
  const exportData = printablePaper(paper);
  assert.ok(exportData.questions.every(q => !('answer' in q) && !('explanation' in q)));
  assert.deepEqual(exportData.key.map(q => q.answer),paper.questions.map(q=>q.answer));
});

it('resumes from backups and protects history on stale writes, quota errors and corrupt imports', () => {
  const data = new Map<string,string>();
  let full = false;
  const localStorage = {
    getItem: (key:string) => data.get(key) ?? null,
    setItem(key:string,value:string) {
      if (full) throw Error('quota');
      data.set(key,value);
    },
    removeItem: (key:string) => data.delete(key),
  };
  Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage}});
  const paper = sample();
  savePaper(paper);
  const one = submitAnswer(paper,paper.questions[0].id,'가');
  savePaper(one);
  const backup = collectProgress();
  data.clear();
  assert.equal(applyProgress(backup),1);
  assert.equal(readHistory()[0].answers[0].response,'가');
  assert.throws(()=>savePaper(one));
  const stale = submitAnswer(paper,paper.questions[0].id,'나');
  assert.throws(()=>savePaper(submitAnswer(stale,paper.questions[1].id,'가')));
  assert.throws(()=>applyProgress({[historyKey]:[{id:'bad'}]}));
  full = true;
  assert.throws(()=>savePaper(submitAnswer(one,paper.questions[1].id,'나')),/quota/);
  assert.deepEqual(collectProgress()[historyKey],backup[historyKey]);
});

it('groups repeat errors across question types, excludes open tests and resets mastery on relapse', () => {
  const [blank] = sample().questions;
  const grammar = {...blank, kind:'grammar' as const, id:'grammar:' + blank.sourceId,
    options:[blank.answer,'가','나','다']};
  function attempt(id: string, time: number, correct: boolean, question = blank) {
    const paper: Paper = {...sample(),id,mode:'practice',questions:[question]};
    return submitAnswer(paper,question.id,correct ? question.answer : question.options[1] ?? '틀림',time);
  }
  const openTest = submitAnswer(sample(),blank.id,'틀림',5);
  const pending: Paper = {...openTest,questions:[blank],answers:[]};
  assert.deepEqual(analyzePractice([pending]),[]);
  const first = attempt('a',10,false), second = attempt('b',20,false,grammar);
  const c = attempt('c',30,true), d = attempt('d',40,true);
  const group = analyzePractice(validateHistory([d,second,c,first]));
  assert.equal(group.length,1);
  assert.equal(group[0].wrong,2);
  assert.equal(group[0].total,4);
  assert.equal(group[0].mastered,true);
  assert.equal(group[0].question.id,grammar.id);
  assert.equal(analyzePractice([d,c,first,second,attempt('e',50,false)])[0].mastered,false);
  const unfinished = submitAnswer({...sample(),questions:[blank,...sample().questions.slice(1)]},blank.id,'틀림',60);
  assert.deepEqual(analyzePractice([unfinished]),[]);
});

it('compresses large local archives but exports complete portable arrays', () => {
  const data = new Map<string,string>();
  Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:{
    getItem:(key:string)=>data.get(key) ?? null,
    setItem:(key:string,value:string)=>data.set(key,value),
  }}});
  const original = sample();
  const papers = Array.from({length:150},(_,i)=>({...original,id:'paper-'+i}));
  applyProgress({[historyKey]:papers});
  const stored = data.get(historyKey)!;
  assert.ok(stored.length < JSON.stringify(papers).length / 2);
  assert.deepEqual(readHistory(),papers);
  assert.deepEqual(collectProgress()[historyKey],papers);
  data.set(historyKey,stored.slice(0,40));
  assert.throws(()=>collectProgress());
  assert.throws(()=>savePaper(sample()));
});

it('uses studied material for four of five questions and stays near the plan',()=>{
  const learned=words.filter(w=>w.levelNum===1&&/^[가-힣 ]+$/.test(w.korean)).slice(0,16);
  const scope={words:new Set(learned.map(w=>w.korean.trim())),grammar:new Set<string>(),grade:1};
  for(const topic of ['mixed','vocab','spelling'] as const) for(const size of [5,10] as const){
    const questions=buildQuestions(topic,'all',size,words,scope);
    assert.equal(questions.filter(q=>learned.some(w=>w.id===q.sourceId)).length,size*.8);
    assert.ok(questions.every(q=>q.grade===1));
  }
  scope.grammar=new Set(Object.keys(blanks).slice(0,12));
  for(const topic of ['grammar','blank'] as const){
    const questions=buildQuestions(topic,'all',10,words,scope);
    assert.equal(questions.filter(q=>scope.grammar.has(q.sourceId)).length,8);
  }
});

it('prioritizes unresolved mistakes and forgotten cards without losing extension slots',()=>{
  const pool=words.filter(w=>w.levelNum===1 && /^[가-힣 ]+$/.test(w.korean));
  const [wrong,forgotten,...others]=pool;
  const scope={words:new Set(others.slice(0,15).map(w=>w.korean.trim())),
    grammar:new Set<string>(),grade:1,weak:new Set(['vocab:'+wrong.id]),
    forgotten:new Set([forgotten.korean.trim()])};
  for(const topic of ['vocab','spelling','mixed'] as const){
    const q=buildQuestions(topic,'all',5,words,scope);
    assert.deepEqual(q.filter(item=>item.kind==='vocab'||item.kind==='spelling').slice(0,2).map(item=>item.sourceId),[wrong.id,forgotten.id]);
    assert.equal(new Set(q.map(item=>item.sourceId)).size,5);
  }
  assert.ok(buildQuestions('vocab',2,5,words,scope).every(item=>item.grade===2));
  const id=Object.keys(blanks)[0];
  scope.weak.add('grammar:'+id);
  for(const topic of ['blank','grammar'] as const)
    assert.ok(buildQuestions(topic,'all',5,[],scope).some(item=>item.sourceId===id));
});

it('matches particle and verb forms, keeps mastered words plain and clips overlapping subtitles',()=>{
  assert.ok(forms('학교에서').includes('학교'));
  assert.ok(forms('공부했어요').includes('공부하다'));
  assert.ok(!forms('대학교').includes('학교'));
  const status=wordStatus([{...SEED_VOCAB_CARDS[0],korean:'학교',lemma:'학교',stage:5,isForgotten:false}]);
  assert.equal(status('학교에서'),'known');
  assert.equal(status('가방은'),'new');
  const hits=collectHits(null,'abcdefghijk','영상',[
    {id:'a',korean:'학교에서 공부했어요',chinese:'',startSec:2,endSec:6},
    {id:'b',korean:'내일',chinese:'',startSec:5,endSec:7}]);
  assert.equal(hits.get('공부하다')?.clip.end,5);
  assert.equal(hits.get('학교')?.surface,'학교에서');
});
it('keeps listening answers hidden, prioritizes mistakes and preserves audio on retry',()=>{
  const word=words.find(w=>w.korean==='학교')!;
  const scope={words:new Set<string>(),grammar:new Set<string>(),grade:1,weak:new Set(['vocab:'+word.id])};
  for(const t of ['choice','dictation','sentence','video'] as const){
    const hits=collectHits(new Set(['학교']),'abcdefghijk','영상',[{id:'a',korean:'학교에서 공부했어요',chinese:'',startSec:2,endSec:6}]);
    const questions=listeningQuestions(t,'all',5,words,scope,hits);
    const q=questions[0];
    assert.ok(q.audio?.text);
    if(t!=='sentence') assert.equal(q.sourceId,word.id);
    if(t==='sentence') assert.equal(q.audio.text,q.prompt.replace('____',q.answer));
    if(t==='video') {
      assert.equal(questions.length,1);
      assert.equal(q.prompt,'____ 공부했어요');
      assert.equal(q.audio.clip?.start,2);
    }
    assert.ok(!q.prompt.includes(q.answer));
    const paper:Paper={...sample(),level:'all',topic:q.kind,mode:'practice',questions};
    const wrong=submitAnswer(paper,q.id,q.options.find(o=>o!==q.answer)??'틀림');
    const saved=validateHistory(JSON.parse(JSON.stringify([wrong])))[0];
    assert.deepEqual(analyzePractice([saved])[0].question.audio,q.audio);
    assert.equal(submitAnswer(paper,q.id,q.answer).answers[0].correct,true);
  }
  assert.deepEqual(listeningQuestions('video',1,5,words,scope,new Map()),[]);
});

it('prioritizes missed grammar within the filter until it is reviewed',()=>{
  const p={...sample(),mode:'practice' as const};
  const q=p.questions[0];
  const wrong=submitAnswer(p,q.id,'틀림',10);
  const ids=['a','b',q.sourceId];
  assert.equal(grammarDeck(ids,[],{},[wrong],'a')[0],q.sourceId);
  assert.equal(grammarDeck(ids,[],{[q.sourceId]:{at:12,known:true}},[wrong],'a')[0],'a');
  assert.deepEqual(grammarDeck(['a','b'],[],{b:{at:9,known:false}},[wrong],'a'),['b','a']);
});

it('prioritizes bookmarked lines from the selected track and records original-sound cloze mistakes',()=>{
  const cues=['저는 공부합니다','학교에서 한국어를 배워요'].map((korean,i)=>({id:String(i),startSec:i,endSec:i+1,korean,chinese:''}));
  const key=markKey('track',cues[1]);
  const marks={[key]:{track:'track',at:10,title:'lesson',cue:cues[1]}};
  assert.deepEqual(savedLines('other',marks),[]);
  const questions=videoQuestions('track','abcdefghijk','lesson',cues,savedLines('track',marks),[],words,new Set());
  const first=questions[0];
  assert.equal(first.audio?.text,cues[1].korean);
  assert.equal(first.audio?.clip?.start,1);
  assert.ok(first.prompt.includes('____'));
  assert.ok(questions.length<=2);
  const paper:Paper={...sample(),level:'all',topic:'spelling',mode:'practice',questions};
  const result=submitAnswer(paper,first.id,'틀림');
  assert.equal(analyzePractice(validateHistory([result]))[0].question.videoTitle,'lesson');
  assert.ok(submitAnswer(paper,first.id,first.answer).answers[0].correct);
});

it('all 248 grammar drills have three distinct, gradable questions backed by lesson examples',()=>{
  assert.equal(lessons.length,248);
  for(const lesson of lessons){
    const questions=lessonQuestions(lesson);
    assert.deepEqual(questions.map(q=>q.lessonTask),['句意选择','接续判断','原句填空']);
    const [meaning,rule,blank]=questions;
    assert.ok(lesson.examples.some(ex=>ex.korean===meaning.prompt && ex.chinese===meaning.answer));
    assert.ok(lesson.conjugationRules.some(r=>r.example===rule.prompt && r.formula===rule.answer));
    for(const q of [meaning,rule]){
      assert.equal(new Set(q.options).size,4);
      assert.equal(q.options.filter(o=>o===q.answer).length,1);
    }
    const full=blank.prompt.replace('____',blank.answer);
    assert.notEqual(meaning.prompt,full);
    assert.ok(lesson.examples.some(ex=>ex.korean===full));
    assert.ok(!blank.prompt.includes(blank.answer));
    let p:Paper={id:'drill',topic:'grammar',mode:'practice',level:lesson.grade,startedAt:1,answers:[],questions};
    for(const q of questions){
      assert.equal(q.sourceId,lesson.id);
      assert.equal(q.grade,lesson.grade);
      const wrong=submitAnswer(p,q.id,q.options.find(o=>o!==q.answer)??'错误答案',10);
      assert.equal(analyzePractice([wrong])[0].key,'grammar:'+lesson.id);
      p=submitAnswer(p,q.id,q.answer,10);
      validateHistory([p]);
    }
    assert.equal(score(p).percent,100);
    assert.ok(p.finishedAt);
  }
});
