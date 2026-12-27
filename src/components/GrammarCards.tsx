import {useRef,useState} from 'react';
import {byId} from '../data/grammarLibrary';
import type {StudyNote} from '../types/learning';
import {ArrowLeft,Check,X} from 'lucide-react';

export interface CardProps {
  notes:StudyNote[];
  onNote:(id:string,title:string,body:string)=>void;
  onRate:(id:string,known:boolean)=>void;
}

export function LessonNote({id,notes,onNote}:Pick<CardProps,'notes'|'onNote'>&{id:string}){
  const lesson=byId.get(id)!;
  const note=notes.find(n=>n.grammarId===id);
  return <details key={id} className="text-sm rounded-xl border border-slate-200 p-3">
    <summary className="text-blue-700 cursor-pointer">我的笔记{note?.body?' · 已记':''}</summary>
    <textarea aria-label="语法笔记" className="w-full mt-3 rounded-lg p-3 bg-slate-50 text-slate-800" rows={5}
      value={note?.body??''} placeholder="输入或粘贴课堂笔记，自动保存"
      onChange={e=>onNote(id,lesson.pattern+' · '+lesson.titleZh,e.target.value)}/>
  </details>;
}

export function GrammarCards({ids,close,notes,onNote,onRate,speak}:CardProps & {
  ids:string[];close:()=>void;speak:(text:string)=>Promise<void>;
}){
  const [index,setIndex]=useState(0);
  const [back,flip]=useState(false);
  const [missed,setMissed]=useState<string[]>([]);
  const [queue,setQueue]=useState(ids);
  const start=useRef<{x:number;y:number}|null>(null);
  const g=byId.get(queue[index]);
  function rate(known:boolean){
    if(!back || !g) return;
    onRate(g.id,known);
    if(!known) setMissed(a=>[...a,g.id]);
    flip(false);setIndex(i=>i+1);
    window.scrollTo(0,0);
  }
  return <section className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
    <div className="flex items-center justify-between">
      <button aria-label="退出闪卡" className="p-2" onClick={close}><ArrowLeft size={18}/></button>
      <h2 className="font-semibold">语法闪卡</h2><span>{Math.min(index+1,queue.length)} / {queue.length}</span>
    </div>
    {g ? <>
      <div key={g.id} className="rounded-xl bg-slate-50 p-4 touch-pan-y touch-pinch-zoom"
        onTouchStart={e=>{const t=e.touches[0];start.current=e.touches.length===1 && t.clientX>24 && t.clientX<innerWidth-24 && !(e.target as Element).closest('button[aria-label="朗读例句"]')?{x:t.clientX,y:t.clientY}:null;}}
        onTouchCancel={()=>{start.current=null;}}
        onTouchEnd={e=>{
          const a=start.current;start.current=null;
          if(!a||!back||e.touches.length) return;
          const t=e.changedTouches[0],dx=t.clientX-a.x;
          if(Math.abs(dx)>=70 && Math.abs(dx)>2*Math.abs(t.clientY-a.y)){
            if(e.cancelable)e.preventDefault();
            rate(dx>0);
          }
        }}>
        <button aria-label="翻转语法" onClick={()=>flip(!back)} className="w-full min-h-32 font-kr text-2xl font-bold break-words">
          <span className="block text-xs mb-4 text-blue-700">TOPIK {g.grade}级</span>{g.pattern}
          {!back && <span className="block text-xs mt-5 font-normal text-slate-500">点击翻面</span>}
        </button>
        {back && <div className="space-y-3 text-sm">
          <h3 className="font-bold">{g.titleZh}</h3><p>{g.summary}</p>
          {g.conjugationRules.map((r,i)=><p key={i}>{r.condition} · <b className="text-blue-700">{r.formula}</b><br/>{r.example}</p>)}
          <button aria-label="朗读例句" onClick={()=>speak(g.examples[0].korean)} className="text-left text-blue-700 py-2">▶ {g.examples[0].korean}</button>
          <p>{g.examples[0].chinese}</p>
          <p className="border-t border-slate-200 pt-3">{byId.get(g.relatedId)?.pattern} · {g.comparison}</p>
        </div>}
      </div>
      {back && <>
        <div className="grid grid-cols-2 gap-3">
          <button aria-label="没记住" className="bg-rose-50 text-rose-700 rounded-xl py-3" onClick={()=>rate(false)}><X className="mx-auto"/></button>
          <button aria-label="掌握" className="bg-emerald-50 text-emerald-700 rounded-xl py-3" onClick={()=>rate(true)}><Check className="mx-auto"/></button>
        </div>
        <LessonNote id={g.id} notes={notes} onNote={onNote}/>
      </>}
    </> : <div className="text-center space-y-4"><p>掌握 {queue.length-missed.length} / {queue.length}</p>
      <button className="bg-blue-700 text-white rounded-xl py-3 px-6" onClick={()=>{
        if(!missed.length) return close();
        setQueue(missed);setMissed([]);setIndex(0);
      }}>{missed.length?'重练 '+missed.length:'完成'}</button></div>}
  </section>;
}
