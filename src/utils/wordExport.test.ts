import { it } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { lessons } from '../data/grammarLibrary';
import { buildQuestions, submitAnswer, type Paper } from './practice';
import { analyzePractice } from './practiceReview';
import { grammarEntries, makeWord, mistakeEntries, paperEntries } from './wordExport';

function xml(entries: ReturnType<typeof paperEntries>) {
  const files = unzipSync(makeWord('中韩 & <한글>',entries));
  assert.ok(files['_rels/.rels'] && files['[Content_Types].xml']);
  return strFromU8(files['word/document.xml']);
}

it('exports all grammar entries including escaped bilingual text', () => {
  const entries = grammarEntries(lessons);
  assert.equal(entries.length,248);
  const text = xml(entries);
  assert.ok(text.includes('中韩 &amp; &lt;한글&gt;'));
  assert.ok(text.includes(lessons[247].commonMistake));
  assert.throws(()=>makeWord('empty',[]));
});

it('isolates answer keys and preserves attempts and mistakes', () => {
  const q = {...buildQuestions('blank',1,5,[])[0],answer:'정답검증',explanation:'解析验证'};
  const paper: Paper = {id:'id',mode:'test',level:1,topic:'blank',startedAt:1,questions:[q],answers:[]};
  assert.throws(()=>paperEntries(paper,true));
  const done = submitAnswer(paper,q.id,'오답검증',2);
  const before = structuredClone(done);
  assert.doesNotMatch(xml(paperEntries(done,false)),/정답검증|오답검증|解析验证/);
  const key = xml(paperEntries(done,true));
  assert.match(key,/정답검증/);
  assert.match(key,/解析验证/);
  assert.doesNotMatch(key,/오답검증/);
  assert.match(xml(mistakeEntries(analyzePractice([done]))),/오답검증/);
  assert.deepEqual(done,before);
});
