import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { byId, filterGrammar, lessons, levels, originalLessons } from './grammarLibrary';
import { grammarGuide } from './grammarGuide';

it('preserves the original 248 mastery keys regardless of display order', () => {
  assert.equal(byId.size, 248);
  assert.equal(originalLessons.length, 248);
  const keys = [...byId.keys()].sort();
  // Snapshot of all IDs before the phase 3 content edits.
  assert.equal(createHash('sha256').update(keys.join(',')).digest('hex'), '5d3e54aaf635ff63dfc9193d67edda6e929d5add2f7fdf19bd12f59a1ecc7dd1');
  assert.deepEqual(Object.keys(grammarGuide).sort(), keys);
});

it('assigns every lesson to exactly one recommended grade and links a different lesson', () => {
  const all = levels.flatMap(level => {
    const rows = filterGrammar(level, '');
    assert.ok(rows.length > 0);
    for (const row of rows) {
      assert.equal(row.grade, level);
      assert.notEqual(row.relatedId, row.id);
      assert.ok(byId.has(row.relatedId), row.id);
      assert.ok(row.comparison.trim() && row.commonMistake.trim(), row.id);
    }
    return rows;
  });
  assert.deepEqual(all, lessons);
});

it('requires usable rules, distinct bilingual audio examples and writing prompts', () => {
  for (const row of lessons) {
    assert.ok(row.conjugationRules.length >= 2, row.id);
    for (const rule of row.conjugationRules) assert.ok(rule.condition && rule.formula && rule.example, row.id);
    assert.ok(row.examples.length >= 2, row.id);
    assert.equal(new Set(row.examples.map(ex => ex.korean)).size, row.examples.length, row.id);
    for (const ex of row.examples) {
      assert.match(ex.korean, /[가-힣]/, row.id);
      assert.match(ex.chinese, /[一-龥]/, row.id);
      assert.ok(ex.spokenPronunciation, row.id);
    }
    assert.ok(row.challengePromptZh && row.sampleAnswerKr, row.id);
  }
});

it('finds Korean examples, Chinese translations and corrected forms under stable IDs', () => {
  assert.ok(filterGrammar(2, '这首歌就会想起家乡').some(x => x.id === 'g-eumyeon'));
  assert.ok(filterGrammar('all', '만드느라고').some(x => x.id === 'g3-neurago'));
  assert.equal(filterGrammar(1, '만드느라고').length, 0);
  assert.equal(byId.get('g5-neun-ri')?.pattern, '-(으)ㄹ 리가 있겠어요?');
  assert.equal(byId.get('g7-ni-mankeum')?.pattern, '-(으)니만큼');
  assert.equal(byId.get('g7-go-malgo')?.pattern, '-고말고요');
});
