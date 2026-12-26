import { it } from 'node:test';
import assert from 'node:assert/strict';
import { applyProgress, persistLearning, collectProgress, downloadProgress, uploadProgress, PROGRESS_KEYS } from './progressSync';

function fixture() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, raw: string) => { data.set(key, raw); },
    removeItem: (key: string) => data.delete(key),
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  for (const key of PROGRESS_KEYS) if (key !== "hangyeol_practice_v1") data.set(key, /vocab|chat|notes/.test(key) ? '[]' : '{}');
  return { data, storage };
}

it('round trips legacy data without exporting keys or sync metadata', () => {
  const { data } = fixture();
  data.set('hangyeol_ai_config_v1', '{"apiKey":"private"}');
  data.set('hangyeol_sync_revision_v1', '{"code":"private"}');
  data.set('hangyeol_vocab_v1', '[{"id":"one","stage":0}]');
  const backup = collectProgress();
  assert.ok(!JSON.stringify(backup).includes('private'));
  data.delete('hangyeol_vocab_v1');
  assert.equal(applyProgress(backup), 6);
  assert.deepEqual(collectProgress().hangyeol_vocab_v1, backup.hangyeol_vocab_v1);
});

it('rejects damaged data and rolls back a partial import on quota failure', () => {
  const { data, storage } = fixture();
  const before = new Map(data);
  assert.throws(() => applyProgress({ hangyeol_vocab_v1: {}, hangyeol_stats_v2: [] }));
  const write = storage.setItem;
  storage.setItem = (key, raw) => {
    if (key === 'hangyeol_vocab_v1') throw Error('quota');
    write(key, raw);
  };
  assert.throws(() => applyProgress({ hangyeol_vocab_v1: [{ id: 'new' }], hangyeol_stats_v2: {xp:1} }));
  assert.deepEqual(data, before);
});

it('sends the expected version, includes edits and rejects conflict and read failures', async t => {
  const { data } = fixture();
  data.set('hangyeol_notes_v1', '[{"id":"n","body":"edited"}]');
  let posts = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'POST') {
      posts++;
      assert.equal(new Headers(init.headers).get('x-progress-revision'), 'old');
      assert.match(String(init.body), /edited/);
      return Response.json({ error: 'conflict' }, { status: 409 });
    }
    return Response.json({}, { status: 500 });
  });
  await assert.rejects(downloadProgress('demo'));
  assert.equal(posts, 0);
  await assert.rejects(uploadProgress('demo', 'old'), /conflict/);
  data.delete('hangyeol_notes_v1');
  await assert.rejects(uploadProgress('demo', 'old'));
  assert.equal(posts, 1);
});

it('keeps unsaved edits exportable and prevents stale uploads when storage is full', async () => {
  const { storage } = fixture();
  const write = storage.setItem;
  storage.setItem = () => { throw Error('quota'); };
  const notes = [{id:'x',body:'unsaved'}];
  persistLearning('hangyeol_notes_v1',notes);
  assert.deepEqual(collectProgress().hangyeol_notes_v1,notes);
  await assert.rejects(uploadProgress('demo','old'), /本机存储不足/);
  storage.setItem = write;
  persistLearning('hangyeol_notes_v1',notes);
});

it('uploads a merged snapshot in one request without replacing local data on conflict', async t => {
  const {data} = fixture();
  const before = new Map(data);
  const incoming = {hangyeol_notes_v1:[{id:'remote'}],hangyeol_progress_code_v1:'private'};
  t.mock.method(globalThis,'fetch',async (_url:string, init:RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.deepEqual(body.hangyeol_notes_v1,incoming.hangyeol_notes_v1);
    assert.ok(!Object.hasOwn(body,'hangyeol_progress_code_v1'));
    assert.equal(new Headers(init.headers).get('x-progress-revision'),'remote-version');
    return Response.json({error:'conflict'},{status:409});
  });
  await assert.rejects(uploadProgress('demo','remote-version',incoming),/conflict/);
  assert.deepEqual(data,before);
});
