import {useEffect,useState} from 'react';
import {findClips,type Clip,type Hit} from '../utils/videoWords';
import {formatSeconds} from '../utils/korean';
import {useYoutubeClock} from '../hooks/useYoutubeClock';

export function VideoClip({clip}:{clip:Clip}){
  const [time,setTime]=useState(clip.start);
  const player=useYoutubeClock(clip.videoId,setTime,clip.start,clip.end);
  useEffect(()=>{
    if(player.playing && time>=clip.end-0.05) player.pause();
  },[time,player.playing,clip.end]);
  return <div className="space-y-2">
    <div ref={player.container} className="w-full aspect-video min-h-[200px] rounded-xl overflow-hidden bg-black"/>
    {player.failed && <p className="text-xs text-amber-800">无法播放，可打开原视频</p>}
    <div className="flex items-center justify-between text-xs">
      <button type="button" className="px-3 py-2 rounded-lg bg-blue-50 text-blue-700" onClick={()=>{
        setTime(clip.start);player.seek(clip.start);player.play();
      }}>▶ 重播</button>
      <a target="_blank" rel="noopener noreferrer" className="text-blue-700 py-2"
        href={'https://www.youtube.com/watch?v='+clip.videoId+'&t='+Math.floor(clip.start)}>原视频 · {formatSeconds(clip.start)} ↗</a>
    </div>
  </div>;
}

export function WordClip({word,lemma}:{word:string;lemma:string}){
  const [hit,setHit]=useState<Hit>();
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    let live=true;
    setOpen(false);setHit(undefined);
    findClips(new Set([word,lemma].filter(Boolean))).then(matches=>{
      if(live) setHit(matches.get(lemma)??matches.get(word));
    }).catch(()=>{});
    return ()=>{live=false;};
  },[word,lemma]);
  if(!hit) return null;
  return <div className="space-y-2 text-left" onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)} className="rounded-lg bg-blue-50 text-blue-700 px-3 py-2 text-xs font-semibold">
      {open?'收起':'▶ 原片段'} · {formatSeconds(hit.clip.start)}
    </button>
    {open && <><VideoClip clip={hit.clip}/><p className="text-sm" lang="ko">{hit.line}</p><p className="truncate text-xs text-slate-500">{hit.title}</p></>}
  </div>;
}
