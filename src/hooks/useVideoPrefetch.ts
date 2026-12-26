import {useEffect, useRef, useState} from 'react';
import type {ParsedSentence,SubtitleCue} from '../types/learning';
import {safeFetchJson} from '../utils/api';
import {VIDEO_PREFETCH_KEY} from '../utils/progressSync';
import {analysisKey,analyzeOnce,ObsoletePrefetch,upcomingCues} from '../utils/videoStudy';

export function requestAnalysis(sentence:string,videoTitle:string){
  return safeFetchJson<ParsedSentence>('/api/video/parse',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({sentence,videoTitle}),
  },'韩语台词解析失败');
}

function canRun(){
  return !document.hidden && navigator.onLine;
}

export function useVideoPrefetch(cues:SubtitleCue[],anchor:string,source:string,title:string,open:boolean){
  const [enabled,setEnabled]=useState(()=>{
    try {return localStorage.getItem(VIDEO_PREFETCH_KEY)==='1';} catch {return false;}
  });
  const [available,setAvailable]=useState(canRun);
  const [failed,setFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  const generation=useRef(0);
  const queue=useRef(Promise.resolve());
  useEffect(()=>{
    const update=()=>setAvailable(canRun());
    document.addEventListener('visibilitychange',update);
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    return ()=>{
      document.removeEventListener('visibilitychange',update);
      window.removeEventListener('online',update);
      window.removeEventListener('offline',update);
    };
  },[]);

  useEffect(()=>{
    setBusy(false);
    if(!enabled || failed || !open || !available || !anchor) return;
    const next=upcomingCues(cues,anchor);
    if(!next.length) return;
    let current=true;
    const batch=generation.current;
    const needed=()=>current && batch===generation.current && canRun();
    // Debounce seeking. Only one background request runs at a time, even across jumps.
    const timer=window.setTimeout(()=>{
      queue.current=queue.current.then(async()=>{
        if(!needed()) return;
        try {
          for(const cue of next){
            if(!needed()) break;
            const text=cue.korean.trim();
            await analyzeOnce(analysisKey(source,text),()=>{
              setBusy(true);
              return requestAnalysis(text,title);
            },false,()=>{throw Error('storage');},needed);
          }
        } catch(error){
          // Pause even if playback moved on during a failed request.
          if(batch===generation.current && canRun() && !(error instanceof ObsoletePrefetch)){
            generation.current++;
            setFailed(true);
          }
        } finally {
          if(current) setBusy(false);
        }
      });
    },400);
    return ()=>{current=false;clearTimeout(timer);};
  },[enabled,failed,available,open,cues,anchor,source,title]);

  function toggle(){
    generation.current++;
    setFailed(false);
    setEnabled(!enabled);
    try {localStorage.setItem(VIDEO_PREFETCH_KEY,enabled?'0':'1');} catch { /* session only */ }
  }
  return {enabled,busy,failed,toggle};
}
