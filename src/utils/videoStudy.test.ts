import {it} from 'node:test';
import assert from 'node:assert/strict';
import {analysisKey, analyzeOnce, cueAt, upcomingCues, ObsoletePrefetch} from './videoStudy';
import {parseTranscriptText} from './korean';
import {CURATED_VIDEO_LESSONS} from '../data/seedData';

it('tracks fractional times, overlapping subtitles, gaps and backwards seeks',()=>{
  const cues=parseTranscriptText('1\n00:00:01,100 --> 00:00:02,000\n안녕하세요\n\n2\n00:00:01,750 --> 00:00:02,100\n반갑습니다');
  assert.equal(cueAt(cues,1),undefined);
  assert.equal(cueAt(cues,1.75),cues[1]);
  assert.equal(cueAt(cues,2.1),undefined);
  assert.equal(cueAt(cues,1.4),cues[0]);
});

it('reuses completed and concurrent analyses, isolates videos and retries failures',async()=>{
  const result=CURATED_VIDEO_LESSONS[0].cues[0].preParsed!;
  const key=analysisKey('a','오늘  날씨');
  assert.equal(key,analysisKey('a',' 오늘 날씨 '));
  assert.notEqual(key,analysisKey('b','오늘 날씨'));
  let calls=0;
  const generate=async()=>{ calls++; return result; };
  await assert.rejects(analyzeOnce(key,async()=>{throw Error('network')}));
  await Promise.all([analyzeOnce(key,generate),analyzeOnce(key,generate)]);
  await analyzeOnce(key,generate);
  assert.equal(calls,1);
  await analyzeOnce(key,generate,true);
  assert.equal(calls,2);
});

it('keeps wrapped Korean lines and separate repeated captions',()=>{
  const cues=parseTranscriptText('1\n00:00:01,000 --> 00:00:03,000\n오늘\n학교에 가요\n今天去学校\n\n2\n00:00:08,000 --> 00:00:09,000\n오늘 학교에 가요');
  assert.equal(cues.length,2);
  assert.equal(cues[0].korean,'오늘 학교에 가요');
  assert.equal(cues[0].chinese,'今天去学校');
});

it('follows pasted YouTube timestamps until the next line',()=>{
  const cues=parseTranscriptText('0:04\n하나\n0:14\n둘');
  assert.equal(cueAt(cues,13.9)?.korean,'하나');
  assert.equal(cueAt(cues,14)?.korean,'둘');
});

it('limits lookahead to the next two positions and skips repeated or built-in captions',()=>{
  const cues=['현재','하나','둘','셋'].map((korean,i)=>({id:String(i),korean,startSec:i,endSec:i+1,chinese:''}));
  assert.deepEqual(upcomingCues(cues,'0'),cues.slice(1,3));
  assert.deepEqual(upcomingCues(cues,'2'),[cues[3]]);
  assert.deepEqual(upcomingCues(cues,'3'),[]);
  assert.deepEqual(upcomingCues(cues,'missing'),[]);
  assert.deepEqual(upcomingCues([cues[0],{...cues[1],preParsed:CURATED_VIDEO_LESSONS[0].cues[0].preParsed},...cues.slice(2)],'0'),[cues[2]]);
  cues[2].korean=' 하나 ';
  assert.deepEqual(upcomingCues(cues,'0'),[cues[1]]);
});

it('cancels stale work before billing and lets a foreground click take over',async()=>{
  const result=CURATED_VIDEO_LESSONS[0].cues[0].preParsed!;
  const key=analysisKey('cancel','테스트');
  let calls=0;
  const generate=async()=>{calls++;return result;};
  const queued=analyzeOnce(key,generate,false,undefined,()=>false);
  const user=analyzeOnce(key,generate);
  await assert.rejects(queued,ObsoletePrefetch);
  assert.equal(await user,result);
  await analyzeOnce(key,generate,false,undefined,()=>true);
  assert.equal(calls,1);
});
