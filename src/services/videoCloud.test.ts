import {it} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import express from 'express';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {progressStore} from './progressStore';
import {videoCloud} from './videoCloud';
it('separates video slots, rejects invalid codes and preserves concurrent progress and captions',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'hg-video-'));
  const app=express(),store=progressStore(dir,{});
  app.use(express.json({limit:"8mb"}));
  videoCloud(app,store);
  const server=app.listen(0,'127.0.0.1');
  try{
    await new Promise(resolve=>server.once('listening',()=>resolve(true)));
    const code='hg_'+'1'.repeat(32);
    function send(changes={},known={},kind='position',id=code){
      return fetch('http://127.0.0.1:'+(server.address() as any).port+'/api/video/sync/'+kind,{
        method:'POST',headers:{'content-type':'application/json','x-progress-code':id},body:JSON.stringify({known,changes})
      });
    }
    assert.equal((await send({}, {},'position','bad')).status,400);
    assert.equal((await send({'time:a':[1,-1]})).status,400);
    await Promise.all([send({'time:a':[3,12]}),send({'time:b':[1,42]})]);
    assert.deepEqual((await (await send({'time:a':[2,44]},{'time:b':1})).json()).delta,{'time:a':[3,12]});
    const track={videoId:'a',title:'a',cues:[{startSec:1,endSec:2,korean:'영상'}]};
    assert.ok((await send({'track:a':[1,track]}, {},'tracks')).ok);
    assert.deepEqual((await (await send({'track:a':[2,{...track,cues:[]}]},{},'tracks')).json()).delta,{'track:a':[1,track]});
    const large={...track,title:randomBytes(2700000).toString('base64')};
    assert.equal((await send({'track:a':[3,large]}, {},'tracks')).status,413);
    assert.deepEqual((await (await send({},{},'tracks')).json()).delta,{'track:a':[1,track]});
    assert.equal((await store.read(code)).exists,false);
  } finally {server.close();rmSync(dir,{recursive:true,force:true});}
});
