import type {VocabCard,SubtitleCue} from '../types/learning';
import {listVideos,readTrack} from './videoStudy';

export type Clip={videoId:string;start:number;end:number};
export type Hit={clip:Clip;line:string;surface:string;title:string};
export function forms(token:string){
  const result=[token];
  // Match whole Korean tokens, common particles and regular verb endings only.
  const noun=token.replace(/(에서|에게|으로|까지|부터|하고|은|는|이|가|을|를|에|의|와|과|도|만|로|랑|들)$/,'');
  if(noun && noun!==token) result.push(noun);
  const verb=token.replace(/(습니다|어요|아요|었어요|았어요|는다|는데|는|고|지만|으면|면|지|을|은|어|아)$/,'');
  if(verb && verb!==token) result.push(verb+'다');
  const hada=/(해요|합니다|했어요|했습니다|한다|하는|하고|해|한|할|했어)$/;
  if(hada.test(token)) result.push(token.replace(hada,'하다'));
  return [...new Set(result)];
}

export function wordStatus(cards:VocabCard[]){
  const map=new Map<string,boolean>();
  for(const c of cards) for(const word of [c.lemma,c.korean]){
    if(word) map.set(word.trim(),!!map.get(word.trim()) || (c.stage===5 && !c.isForgotten));
  }
  return (token:string)=>{
    for(const form of forms(token)) if(map.has(form)) return map.get(form)?'known':'learning';
    return 'new';
  };
}

export function collectHits(targets:Set<string>|null,videoId:string,title:string,cues:SubtitleCue[],hits=new Map<string,Hit>()){
  if(!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return hits;
  for(const [i,c] of cues.entries()){
    const end=Math.min(c.endSec,cues[i+1]?.startSec??Infinity);
    if(!(c.startSec>=0 && end-c.startSec>=0.3 && end-c.startSec<=45)) continue;
    for(const surface of c.korean.match(/[가-힣]+/g)??[]){
      const hit={clip:{videoId,start:c.startSec,end},title,line:c.korean,surface};
      for(const word of forms(surface)){
        if((!targets || targets.has(word)) && !hits.has(word)) hits.set(word,hit);
      }
    }
    if(targets && hits.size===targets.size) break;
  }
  return hits;
}
// Reuse the subtitle index as the learner moves between cards. Never persist it.
let cache:{version:string;index:Promise<Map<string,Hit>>}|undefined;
async function indexVideos(ids:string[]){
  const hits=new Map<string,Hit>();
  for(const id of ids){
    const track=await readTrack(id);
    if(track?.videoId) collectHits(null,track.videoId,track.title,track.cues,hits);
  }
  return hits;
}
export async function findClips(targets:Set<string>){
  const items=await listVideos();
  const version=JSON.stringify(items.map(i=>[i.id,i.updated]));
  if(cache?.version!==version){
    const index=indexVideos(items.map(i=>i.id));
    cache={version,index};
    index.catch(()=>{if(cache?.index===index) cache=undefined;});
  }
  const all=await cache.index;
  const hits=new Map<string,Hit>();
  for(const word of targets){
    const hit=all.get(word);
    if(hit) hits.set(word,hit);
  }
  return hits;
}
