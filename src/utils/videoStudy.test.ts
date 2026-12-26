import {it} from 'node:test';
import assert from 'node:assert/strict';
import {analysisKey, analyzeOnce, cueAt} from './videoStudy';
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
