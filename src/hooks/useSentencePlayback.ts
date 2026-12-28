import {useEffect,useRef,useState} from 'react';
import type {SubtitleCue} from '../types/learning';
import {sentenceAt,sentenceAction,type SentenceMode} from '../utils/sentencePlayback';

interface Controls {
  playing:boolean;
  seek:(time:number)=>void;
  play:()=>void;
  pause:()=>void;
  rate:()=>number;
}

export function useSentencePlayback(cues:SubtitleCue[],time:number,controls:Controls){
  const [range,setRange]=useState<{a:number;b?:number}>();
  const [mode,setMode]=useState<SentenceMode>('off');
  const [limit,setLimit]=useState(Infinity);
  const [hold,setHold]=useState<number>();
  const current=useRef<ReturnType<typeof sentenceAt>>(undefined);
  const completed=useRef<ReturnType<typeof sentenceAt>>(undefined);
  const plays=useRef(1);
  const last=useRef(time);
  const seeking=useRef<{target:number;until:number}|undefined>(undefined);
  const latest=useRef(controls);
  useEffect(()=>{latest.current=controls;});
  function reset(){
    setRange(undefined);
    completed.current=undefined;
    current.current=undefined;
    seeking.current=undefined;
    plays.current=1;
    setHold(undefined);
  }
  function markRange(){
    if(range?.b!==undefined){reset();return;}
    if(!range){
      select('off');
      setRange({a:time});
      return;
    }
    if(time-range.a<0.5) return;
    setRange({a:range.a,b:time});
    seeking.current={target:range.a,until:Date.now()+1500};
    controls.seek(range.a);
    controls.play();
  }
  function select(next:SentenceMode){
    reset();
    setMode(next);
    if(next==='loop'){
      const cue=sentenceAt(cues,time);
      if(cue){
        seeking.current={target:cue.start,until:Date.now()+1500};
        controls.seek(cue.start);
        controls.play();
      }
    }
  }
  useEffect(()=>{reset();setMode('off');},[cues]);
  useEffect(()=>{
    if(hold===undefined || !hold) return;
    const timer=window.setTimeout(()=>{
      setHold(undefined);
      if(!document.hidden) latest.current.play();
    },hold);
    return ()=>clearTimeout(timer);
  },[hold]);
  useEffect(()=>{
    const prev=last.current;
    last.current=time;
    if(range?.b!==undefined){
      if(seeking.current && Math.abs(time-range.a)>0.4 && Date.now()<seeking.current.until) return;
      seeking.current=undefined;
      if(controls.playing && (time>=range.b-0.045 || time<range.a-0.35)){
        seeking.current={target:range.a,until:Date.now()+1500};
        controls.seek(range.a);
      }
      return;
    }
    if(mode==='off') return;
    if(hold!==undefined){
      if(Math.abs(time-prev)>0.6) reset();
      else if(controls.playing && time!==prev) setHold(undefined);
      return;
    }
    if(seeking.current!==undefined){
      if(Math.abs(time-seeking.current.target)>0.5 && Date.now()<seeking.current.until) return;
      seeking.current=undefined;
    }
    else if(time<prev-0.15 || time-prev>0.65) {
      current.current=undefined;
      plays.current=1;
    }
    const cue=current.current;
    if(!cue || time<cue.start){
      const next=sentenceAt(cues,time);
      if(next?.id!==completed.current?.id){current.current=next;completed.current=undefined;}
      return;
    }
    if(!controls.playing || time<cue.end-0.045) return;
    current.current=undefined;
    const action=sentenceAction(mode,plays.current,limit,cue.end-cue.start,controls.rate());
    if(action==='repeat'){
      plays.current++;
      seeking.current={target:cue.start,until:Date.now()+1500};
      controls.seek(cue.start);
    }else if(action==='finish'){
      setMode('off');
    }else if(action!=='continue'){
      completed.current=cue;
      controls.pause();
      setHold(action==='pause'?0:action);
    }
  },[time,mode,controls.playing,cues,limit,hold,range]);
  return {range,markRange,mode,manualSeek:()=>{if(!range || range.b!==undefined) reset();},limit,hold,reset,select,heldTime:hold!==undefined?completed.current?.start:undefined,
    changeLimit:(n:number)=>{plays.current=1;setLimit(n);},
    resume:()=>{setHold(undefined);controls.play();}};
}
