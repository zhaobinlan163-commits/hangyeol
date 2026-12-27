import {it} from 'node:test';
import assert from 'node:assert/strict';
import {sentenceAt,sentenceAction} from './sentencePlayback';

it('clips overlapping lines and leaves silent gaps alone',()=>{
  const cues=[{id:'a',startSec:1,endSec:4,chinese:'',korean:'가'},{id:'b',startSec:3,endSec:5,chinese:'',korean:'나'}];
  assert.equal(sentenceAt(cues,0),undefined);
  assert.equal(sentenceAt(cues,1)?.end,3);
  assert.equal(sentenceAt(cues,3)?.id,'b');
  assert.equal(sentenceAt(cues,5),undefined);
});
it('counts the first playback and allows unbounded repetition',()=>{
  assert.equal(sentenceAction('loop',1,2,1,1),'repeat');
  assert.equal(sentenceAction('loop',2,2,1,1),'finish');
  assert.equal(sentenceAction('loop',3,3,1,1),'finish');
  assert.equal(sentenceAction('loop',20,Infinity,1,1),'repeat');
});
it('shadowing accounts for playback rate and short lines',()=>{
  assert.equal(sentenceAction('pause',1,2,2,1),'pause');
  assert.equal(sentenceAction('shadow',1,2,3,0.75),4000);
  assert.equal(sentenceAction('shadow',1,2,0.2,1),1000);
  assert.equal(sentenceAction('off',1,2,2,1),'continue');
});
