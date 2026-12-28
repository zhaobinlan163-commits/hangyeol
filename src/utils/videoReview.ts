import type {SubtitleCue,VocabCard,VideoMark} from '../types/learning';
import type {PracticeWord,Question} from './practice';
import {forms} from './videoWords';

export const markKey=(track:string,c:SubtitleCue)=>JSON.stringify([track,c.startSec,c.id]);
export function savedLines(track:string,marks:Record<string,VideoMark>){
  return Object.values(marks).filter(m=>m.track===track && m.cue).map(m=>m.cue!).sort((a,b)=>a.startSec-b.startSec);
}

export function videoQuestions(track:string,videoId:string,title:string,cues:SubtitleCue[],saved:SubtitleCue[],
  cards:VocabCard[],words:PracticeWord[],weak:Set<string>):Question[]{
  const book=new Map(words.map(w=>[w.korean,w]));
  const garden=new Map(cards.flatMap(c=>[c.korean,c.lemma].map(w=>[w,c] as const)));
  const lines=new Map(cues.map(c=>[markKey(track,c),c]));
  const stars=new Set(saved.map(c=>markKey(track,c)));
  for(const c of saved) lines.set(markKey(track,c),c);
  const ranked:{priority:number;cue:SubtitleCue;surface:string;sourceId:string;word?:PracticeWord;card?:VocabCard}[]=[];
  for(const [key,cue] of lines){
    const star=stars.has(key);
    const candidates=(cue.korean.match(/[가-힣]+/g)??[]).filter(s=>s.length<=60);
    let best:typeof ranked[number]|undefined;
    for(const surface of candidates){
      const variants=forms(surface);
      const word=variants.map(w=>book.get(w)).find(Boolean);
      const card=variants.map(w=>garden.get(w)).find(Boolean);
      if(!star && !word && !card && surface.length<2) continue;
      const sourceId=word?.id??card?.id??'video-word:'+surface;
      const priority=(star?100:0)+(weak.has('vocab:'+sourceId)?50:0)+
        (card?.isForgotten?30:!card?18:card.stage===5?0:14)+(word?5:0)+(card?.category==='视频收藏'?10:0)+Math.random();
      if(!best || priority>best.priority) best={priority,cue,surface,sourceId,word,card};
    }
    if(best) ranked.push(best);
  }
  const used=new Set<string>();
  const questions:Question[]=[];
  for(const {cue,surface,sourceId,word,card} of ranked.sort((a,b)=>b.priority-a.priority)){
    if(used.has(sourceId)) continue;
    used.add(sourceId);
    const clip=/^[a-zA-Z0-9_-]{11}$/.test(videoId) && cue.endSec>cue.startSec && cue.startSec>=0
      ? {videoId,start:cue.startSec,end:cue.endSec}:undefined;
    questions.push({
      id:'video:'+sourceId,kind:'spelling',sourceId,grade:word?.levelNum??0,videoTitle:title.trim()||'视频',videoTrack:track,
      prompt:cue.korean.replace(/[가-힣]+/g,t=>t===surface?'____':t),
      clue:'听原句，写出空格处的韩语',answer:surface,options:[],
      explanation:[cue.korean,cue.chinese,word?.meaningZh??card?.meaningZh].filter(Boolean).join(' · '),
      audio:{text:cue.korean,clip},
    });
    if(questions.length===5) break;
  }
  return questions;
}
