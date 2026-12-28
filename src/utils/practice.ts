import {lessonBlanks} from '../data/lessonBlanks';
import type {Clip} from './videoWords';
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
  lessonTask?:'句意选择'|'接续判断'|'原句填空';
  videoTitle?:string;
  videoTrack?:string;
  audio?:{text:string;clip?:Clip};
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

// Use a different example for comprehension so the cloze isn't shown in advance.
export function lessonQuestions(g:typeof lessons[number]):Question[]{
  const answer=blanks[g.id]??lessonBlanks[g.id];
  const sentence=g.examples.slice().reverse().find(e=>answer && e.korean.includes(answer));
  if(!sentence) throw Error('请核对填空例句');
  const example=shuffle(g.examples.filter(e=>e!==sentence))[0];
  const rule=shuffle(g.conjugationRules)[0];
  const others=lessons.filter(item=>item.grade===g.grade && item.id!==g.id);
  const translations=others.flatMap(item=>item.examples.map(e=>e.chinese))
    .filter(t=>!g.examples.some(e=>e.chinese===t));
  const formulas=others.flatMap(item=>item.conjugationRules.map(r=>r.formula))
    .filter(t=>!g.conjugationRules.some(r=>r.formula===t));
  const base={grade:g.grade,sourceId:g.id};
  return [
    {...base,id:'meaning:'+g.id,kind:'grammar',lessonTask:'句意选择',
      prompt:example.korean,clue:'选出这句话的中文意思',answer:example.chinese,
      options:choices(example.chinese,translations),explanation:example.chinese+' · '+g.summary},
    {...base,id:'rule:'+g.id,kind:'grammar',lessonTask:'接续判断',
      prompt:rule.example,clue:rule.condition+' · 选出本课对应的接续规则',
      answer:rule.formula,options:choices(rule.formula,formulas),
      explanation:g.pattern+' · '+rule.condition+'：'+rule.formula+'。'+g.commonMistake},
    {...base,id:'cloze:'+g.id,kind:'blank',lessonTask:'原句填空',
      prompt:sentence.korean.replace(answer,'____'),clue:sentence.chinese+' · 首音 '+initials(answer),
      answer,options:[],explanation:sentence.korean+' · '+g.pattern+'。'+g.commonMistake},
  ];
}

export type PracticeWord = Pick<OfficialTopikWord,'id'|'korean'|'meaningZh'|'pos'|'levelNum'|'collocation'|'collocationZh'>;
export interface StudyScope {
  forgotten?:Set<string>;
  weak?:Set<string>;
  eligible?:Set<string>;
  words:Set<string>;
  grammar:Set<string>;
  grade:number;
}

export function buildQuestions(topic: Topic, level: GrammarLevelFilter, count: 5 | 10, words: PracticeWord[], scope?:StudyScope, size:number=count) {
  const grades = lessons.filter(g => level === 'all' || g.grade === level);
  const grammar = shuffle(grades);
  const bank=words.filter(w=>level==='all'||w.levelNum===level);
  const pool=shuffle(scope?.eligible?bank.filter(w=>scope.eligible!.has(w.korean)):bank);
  const used = new Set<string>();
  const kinds: Kind[] = ['vocab','blank','spelling','grammar'];

  const order = Array.from({length:size}, (_,i) => topic === 'mixed' ? kinds[i%4] : topic);
  // analyzePractice returns unresolved errors in descending priority.
  const ranks=new Map(Array.from(scope?.weak??[],(key,i)=>[key,i] as const));
  const wordRank=(w:PracticeWord)=>ranks.get('vocab:'+w.id) ??
    (scope?.forgotten?.has(w.korean.trim()) ? ranks.size : Infinity);
  const grammarRank=(g:typeof grammar[number])=>ranks.get('grammar:'+g.id) ?? Infinity;
  const familiarWord=(w:PracticeWord)=>wordRank(w)<Infinity || !!scope?.words.has(w.korean.trim());
  const familiarGrammar=(g:typeof grammar[number])=>grammarRank(g)<Infinity || !!scope?.grammar.has(g.id);
  if(scope){
    // Keep new material close to the selected learning level.
    pool.sort((a,b)=>Math.abs(a.levelNum-scope.grade)-Math.abs(b.levelNum-scope.grade));
    // Reserve up to two priority words per five questions. Other slots retain
    // their normal level-based order and may also contain missed words.
    const priority=new Set(pool.filter(w=>wordRank(w)<Infinity && (topic!=='spelling'||/^[가-힣 ]+$/.test(w.korean)))
      .sort((a,b)=>wordRank(a)-wordRank(b)).slice(0,count*2/5));
    pool.sort((a,b)=>Number(priority.has(b))-Number(priority.has(a)) ||
      (priority.has(a)?wordRank(a)-wordRank(b):0));
    grammar.sort((a,b)=>grammarRank(a)-grammarRank(b) || Math.abs(a.grade-scope.grade)-Math.abs(b.grade-scope.grade));
  }
  if(scope && topic==='mixed'){
    let vocabLeft=pool.filter(familiarWord).length;
    let grammarLeft=grammar.filter(familiarGrammar).length;
    let blanksLeft=grammar.filter(g=>familiarGrammar(g)&&blanks[g.id]).length;
    const spare:number[]=[];
    order.forEach((kind,i)=>{
      if(kind==='vocab'||kind==='spelling'){
        if(vocabLeft>0) vocabLeft--;
        else spare.push(i);
      }else if(grammarLeft>0){
        if(kind==='blank' && !blanksLeft) order[i]='grammar';
        else if(kind==='blank') blanksLeft--;
        grammarLeft--;
      }else spare.push(i);
    });
    while(spare.length>count/5 && (vocabLeft||grammarLeft)){
      const i=spare.pop()!;
      if(vocabLeft){order[i]='vocab';vocabLeft--;}
      else {order[i]='grammar';grammarLeft--;}
    }
  }
  const blankCount=order.filter(k=>k==='blank').length;
  const grammarCount=order.filter(k=>k==='grammar').length;
  const wordCount=size-blankCount-grammarCount;
  const quota=scope?Math.round(size/5):0;
  const knownWords=pool.filter(familiarWord).length;
  const knownGrammar=grammar.filter(familiarGrammar).length;
  const knownBlanks=grammar.filter(g=>blanks[g.id] && familiarGrammar(g)).length;
  // Use the extension slots for unavoidable gaps first.
  const grammarGap=Math.max(0,blankCount-knownBlanks,grammarCount+blankCount-knownGrammar);
  const wordExtra=Math.min(wordCount,Math.max(wordCount-knownWords,quota-grammarGap));
  const grammarExtra=Math.max(0,quota-wordExtra);
  function prioritize<T>(list:T[],known:(t:T)=>boolean,n:number,extra:number){
    if(!scope) return list;
    const learned=list.filter(known);
    const fresh=list.filter(t=>!known(t));
    const split=Math.max(0,n-extra);
    return [...learned.slice(0,split),...fresh.slice(0,extra),...learned.slice(split),...fresh.slice(extra)];
  }
  const cloze=prioritize(grammar.filter(g=>blanks[g.id]),familiarGrammar,blankCount,
    Math.min(grammarExtra,Math.max(blankCount-knownBlanks,grammarExtra-grammarCount))).slice(0,blankCount);
  const reserved=new Set(cloze);
  const patterns=prioritize(grammar.filter(g=>!reserved.has(g)),familiarGrammar,grammarCount,
    Math.max(0,grammarExtra-cloze.filter(g=>!familiarGrammar(g)).length));
  const vocabulary=prioritize(topic==='spelling'?pool.filter(w=>/^[가-힣 ]+$/.test(w.korean)):pool,familiarWord,wordCount,wordExtra);
  return order.map((kind): Question => {
    if (kind === 'vocab' || kind === 'spelling') {
      const w = vocabulary.find(item => !used.has(item.id) && (kind !== 'spelling' || /^[가-힣 ]+$/.test(item.korean)));
      if (!w) throw Error('词汇不足，请换级别');
      used.add(w.id);
      const choice = kind === 'vocab';
      const answer = choice ? w.meaningZh : w.korean;
      const meanings = new Set(w.meaningZh.split(/[、，,；;／/]/).map(s => s.trim()));
      const candidates = choice ? bank.filter(other => !other.meaningZh.split(/[、，,；;／/]/).some(part => meanings.has(part.trim()))) : [];
      const nearby = scope ? candidates.filter(c=>c.levelNum===w.levelNum) : [];
      return {
        id: kind + ':' + w.id, kind, sourceId:w.id, grade:w.levelNum,
        prompt: choice ? w.korean : w.meaningZh,
        clue: choice ? w.pos : w.pos + ' · ' + initials(w.korean),
        answer, options: choice ? choices(answer,(nearby.length>10 ? nearby : candidates).map(o => o.meaningZh)) : [],
        explanation: [w.korean + ' · ' + w.meaningZh, w.collocation && w.collocation + ' · ' + w.collocationZh].filter(Boolean).join('。'),
      };
    }
    const g = kind === 'blank' ? cloze.pop() : patterns.shift();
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
    const nearby = scope ? others.filter(o=>o.grade===g.grade) : [];
    return { ...base, prompt: ex.korean, clue: g.titleZh, answer:g.pattern,
      options:choices(g.pattern,(nearby.length>5 ? nearby : others).map(other => other.pattern)),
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
