// npm install --prefix build/pg-test --ignore-scripts @electric-sql/pglite@0.6.4
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { PGlite } = createRequire(new URL('../build/pg-test/package.json', import.meta.url))('@electric-sql/pglite');
const db = new PGlite();
const schema = fs.readFileSync(new URL('../ops/progress.sql', import.meta.url), 'utf8');
try {
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(schema);
  await db.exec(fs.readFileSync(new URL('../ops/verify-progress.sql', import.meta.url), 'utf8'));
  assert.equal((await db.query('select count(*)::int as n from hangyeol_private.progress')).rows[0].n,0);
  const call = async (rev = null, data = null) => (await db.query(
    'select public.hangyeol_progress($1,$2,$3::jsonb) as result',
    ['a'.repeat(64), rev, data && JSON.stringify(data)]
  )).rows[0].result;
  await db.exec('set role anon');
  await assert.rejects(call(), /permission denied/);
  await db.exec('reset role; set role service_role');
  assert.equal((await call()).exists, false);
  const first = await call('new', {name:'한결'});
  assert.ok((await call('new', {})).conflict);
  const next = await call(first.revision, {name:'学习'});
  assert.notEqual(first.revision, next.revision);
  assert.ok((await call(first.revision, {})).conflict);
  await db.exec('reset role');
  await db.exec(schema);
  assert.deepEqual((await call()).data, {name:'学习'});
  assert.deepEqual((await db.query('select previous_payload from hangyeol_private.progress')).rows[0].previous_payload, {name:'한결'});
  const archive = {hangyeol_practice_v1:[{id:'p1'},{id:'p2'}]};
  const saved = await call(next.revision, archive);
  assert.ok(saved.revision);
  assert.ok((await call(saved.revision, {})).conflict);
  assert.ok((await call(saved.revision, {hangyeol_practice_v1:[{id:'p2'}]})).conflict);
  assert.deepEqual((await call()).data, archive);
  assert.ok((await call(saved.revision, archive)).revision);
  console.log('PostgreSQL: role restrictions, create, stale write, previous snapshot and schema rerun passed');
} finally { await db.close(); }
