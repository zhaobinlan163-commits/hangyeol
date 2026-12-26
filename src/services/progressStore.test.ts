import { it } from 'node:test';
import assert from 'node:assert/strict';
import { progressStore, cleanPayload } from './progressStore';

const code = 'hg_' + 'a'.repeat(32);
it('never falls back to a file on Render or a failed database request', async t => {
  const unconfigured = progressStore('unused',{ RENDER:'true' });
  await assert.rejects(unconfigured.read(code));
  const store = progressStore('unused',{ SUPABASE_URL:'https://example.supabase.co', SUPABASE_SECRET_KEY:'test-secret' });
  t.mock.method(globalThis,'fetch',async (url: URL, init: RequestInit) => {
    assert.equal(url.pathname,'/rest/v1/rpc/hangyeol_progress');
    assert.equal(new Headers(init.headers).get('apikey'),'test-secret');
    assert.ok(!String(init.body).includes(code));
    const body = JSON.parse(String(init.body));
    if (body.p_expected === 'old') return Response.json({ conflict:true });
    if (body.p_expected === 'new') return Response.json({ revision:'one' });
    return Response.json({}, { status:503 });
  });
  assert.equal(await store.write(code,'new',{}),'one');
  assert.equal(await store.write(code,'old',{}),null);
  await assert.rejects(store.read(code));
});

it('accepts legacy learning fields only and rejects partial writes', () => {
  const data = {
    hangyeol_vocab_v1:[], hangyeol_chat_v1:[], hangyeol_notes_v1:[],
    hangyeol_daily_plan_v1:{drawnCardIds:[]}, hangyeol_stats_v2:{xp:0,masteredGrammarIds:[]},
    hangyeol_checkin_v1:{}, hangyeol_ai_config_v1:{apiKey:'private'}, hangyeol_progress_code_v1:'private',
  };
  assert.equal(cleanPayload({}),null);
  assert.ok(cleanPayload(data));
  assert.ok(!JSON.stringify(cleanPayload(data)).includes('private'));
});
