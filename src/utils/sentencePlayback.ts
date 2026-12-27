import type { SubtitleCue } from '../types/learning';

export type SentenceMode='off'|'loop'|'pause'|'shadow';
export function sentenceAt(cues:SubtitleCue[],time:number){
  let lo=0,hi=cues.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(cues[mid].startSec<=time) lo=mid+1;
    else hi=mid;
  }
  const cue=cues[lo-1];
  if(!cue || time>=cue.endSec) return;
  return {id:cue.id,start:cue.startSec,end:Math.min(cue.endSec,cues[lo]?.startSec??Infinity)};
}

export function sentenceAction(mode:SentenceMode,plays:number,limit:number,seconds:number,rate:number){
  if(mode==='loop') return plays<limit ? 'repeat' : 'finish';
  if(mode==='pause') return 'pause';
  if(mode==='shadow') return Math.max(1000,Math.round(seconds*1000/rate));
  return 'continue';
}
