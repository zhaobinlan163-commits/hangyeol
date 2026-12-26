import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readProgressFile, saveProgressFile } from './progressFile';

it('prevents stale devices, missing revisions and concurrent creation from replacing a save', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hangyeol-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'test.json');
  const initial = readProgressFile(file);
  const first = saveProgressFile(file, initial.revision, '{"xp":1}');
  assert.ok(first);
  assert.equal(saveProgressFile(file, 'new', '{}'), null);
  assert.ok(saveProgressFile(file, first, '{"xp":2}'));
  assert.equal(saveProgressFile(file, first, '{}'), null);
  assert.equal(saveProgressFile(file, undefined, '{}'), null);
  assert.deepEqual(readProgressFile(file).data, { xp: 2 });
  assert.deepEqual(fs.readdirSync(dir), ['test.json']);
  const withHistory = saveProgressFile(file,readProgressFile(file).revision,'{"hangyeol_practice_v1":[{"id":"one"}]}');
  assert.ok(withHistory);
  assert.equal(saveProgressFile(file,withHistory,'{}'),null);
  assert.equal(saveProgressFile(file,withHistory,'{"hangyeol_practice_v1":[]}'),null);
  assert.equal(readProgressFile(file).revision,withHistory);
  fs.writeFileSync(file, 'broken');
  assert.throws(() => saveProgressFile(file, first, '{}'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'broken');
});
