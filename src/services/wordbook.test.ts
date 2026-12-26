import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { OfficialTopikWord } from '../types/learning';
import { enrichWord, matchesWord } from './wordbook';
import { createVocabFromOfficialTopik } from '../utils/srs';

const source: OfficialTopikWord[] = JSON.parse(fs.readFileSync('data/topik-official-book.json','utf8'));
const book = source.map(enrichWord);
it('preserves every word, original order and all daily draw ranking fields', () => {
  assert.equal(book.length,4056);
  for (const key of ['id','korean'] as const) assert.equal(new Set(book.map(w => w[key].trim())).size,4056);
  const identity = ({id,korean,level,levelNum,isOfficialTopik,freqRank}: OfficialTopikWord) =>
    [id,korean,level,levelNum,isOfficialTopik,freqRank];
  assert.deepEqual(book.map(identity),source.map(identity));
  for (const word of book) {
    assert.ok(word.meaningZh && word.pos && word.spokenPronunciation);
    assert.equal(!!word.collocation,!!word.collocationZh);
    assert.doesNotMatch(word.collocation, /~|^−$/);
    assert.doesNotMatch(word.memriseTip, /English gloss added/);
  }
});

it('renders and searches whole bilingual phrases in the browser and new cards', () => {
  for (const [word,phrase] of [['공부하다','한국어를 공부하다'],['하다','운동을 하다'],['집','집에 살다'],['먹다','밥을 먹다']]) {
    const entry = book.find(w => w.korean === word)!;
    assert.ok(matchesWord(entry,phrase));
    assert.ok(matchesWord(entry,entry.collocationZh!));
    assert.equal(createVocabFromOfficialTopik(entry).exampleKr,phrase);
  }
});
