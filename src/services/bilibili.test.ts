import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBili,biliLink} from '../utils/bilibili.ts';
import {loadBili} from './bilibili.ts';

const bv='BV1xx411c7mD';
test('BV, mobile share and distinct multi-part storage keys',()=>{
  assert.equal(parseBili(bv)?.id,bv+'-1');
  const id=parseBili('分享 https://m.bilibili.com/video/'+bv+'/?p=2&share=abc')!.id!;
  assert.equal(id,bv+'-2');
  assert.equal(parseBili(biliLink(id)!.url)?.id,id);
  assert.equal(new URL(biliLink(id)!.embed).searchParams.get('p'),'2');
  assert.equal(biliLink('dQw4w9WgXcQ'),undefined);
  assert.equal(parseBili('https://bilibili.com.example.org/video/'+bv),undefined);
});
test('short redirects cannot initiate requests to arbitrary hosts',async()=>{
  let calls=0;
  assert.equal(await loadBili('https://b23.tv/abc123',async()=>{
    calls++;
    return Response.redirect('https://example.org/video/'+bv);
  }),undefined);
  assert.equal(calls,1);
});
test('public Korean track uses the requested part and filters malformed rows',async()=>{
  const calls:string[]=[];
  const responses=[Response.redirect('https://www.bilibili.com/video/'+bv+'?p=2'),
    Response.json({data:{pages:[{cid:1},{cid:42}],title:'한국어'}}),
    Response.json({data:{subtitle:{subtitles:[{lan:'ko',subtitle_url:'//aisubtitle.hdslb.com/caption'}]}}}),
    Response.json({body:[{from:0,to:2,content:'안녕'}, {from:4,to:2,content:'bad'}]})];
  const track=await loadBili('分享 https://b23.tv/abc123',async url=>{
    calls.push(String(url));
    return responses.shift()!;
  });
  assert.match(calls[2],/cid=42$/);
  assert.equal(track?.videoId,bv+'-2');
  assert.deepEqual(track?.cues.map(c=>c.korean),['안녕']);
});
test('metadata failure still allows manual import',async()=>{
  const track=await loadBili(bv,async()=>new Response('',{status:403}));
  assert.equal(track?.videoId,bv+'-1');
  assert.deepEqual(track?.cues,[]);
});
