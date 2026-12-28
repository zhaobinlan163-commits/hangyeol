import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {Bookmark,Database,Headphones,X} from 'lucide-react';
import type {SubtitleCue,VocabCard} from '../types/learning';
import {analysisKey,analysisUsage,cachedAnalysis,releaseAnalysisMemory} from '../utils/videoStudy';
import {videoQuestions} from '../utils/videoReview';
import {formatSeconds} from '../utils/korean';
import type {Paper,PracticeWord} from '../utils/practice';
import {readHistory,savePaper} from '../utils/practiceHistory';
import {analyzePractice} from '../utils/practiceReview';
const PracticeView=lazy(()=>import('./PracticeView'));

interface Props {
  track:string;source:string;videoId:string;title:string;cards:VocabCard[];cues:SubtitleCue[];saved:SubtitleCue[];
  pause:()=>void;jump:(c:SubtitleCue)=>void;remove:(c:SubtitleCue)=>void;
  onPracticeSaved:()=>void;stopAudio:()=>void;
  speakKorean:(text:string,opts?:{slow?:boolean})=>Promise<void>;
  isKeyPlaying:(text:string,slow?:boolean)=>boolean;
  isKeyLoading:(text:string,slow?:boolean)=>boolean;
}
function SavedRow({cue,tools}:{cue:SubtitleCue;tools:Props}){
  const [translation,setTranslation]=useState(cue.chinese);
  useEffect(()=>{
    if(cue.chinese)return;
    let live=true;
    cachedAnalysis(analysisKey(tools.source,cue.korean)).then(a=>{if(live && a)setTranslation(a.naturalTranslation);});
    return ()=>{live=false;};
  },[cue,tools.source]);
  return <li className="flex items-center gap-2 py-2">
    <button type="button" className="flex-1 text-left break-words leading-relaxed" onClick={()=>tools.jump(cue)}>
      <span className="text-xs text-blue-700 mr-2">{formatSeconds(cue.startSec)}</span>{cue.korean}
      {translation&&<span className="block text-slate-500 text-xs">{translation}</span>}
    </button>
    <button aria-label="取消收藏" className="p-3 text-slate-500" onClick={()=>tools.remove(cue)}><X size={15}/></button>
  </li>;
}
export function VideoTools(props:Props){
  const [panel,setPanel]=useState<'saved'|'cache'>();
  const [usage,setUsage]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [paper,setPaper]=useState<Paper>();
  const modal=useRef<HTMLDialogElement>(null);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{if(paper) modal.current?.showModal();},[paper]);
  useEffect(()=>{
    if(panel!=='cache') return;
    let live=true;
    function refresh(){
      analysisUsage().then(({bytes,count})=>{
        if(live)setUsage(count+' 句 · '+(bytes/1024/1024).toFixed(2)+' MB');
      }).catch(()=>{if(live)setUsage('无法读取缓存');});
    }
    refresh();
    window.addEventListener('video-saved',refresh);
    return ()=>{live=false;window.removeEventListener('video-saved',refresh);};
  },[panel]);
  async function start(){
    if(busy)return;
    props.pause();setBusy(true);setMessage('');
    const controller=new AbortController();
    request.current=controller;
    try{
      const unfinished=readHistory().find(p=>!p.finishedAt && p.questions.length>0 &&
        p.questions.every(q=>q.videoTrack===props.track));
      if(unfinished){setPaper(unfinished);return;}
      const response=await fetch('/api/topik/practice-words',{signal:controller.signal});
      if(!response.ok) throw Error();
      const words:PracticeWord[]=await response.json();
      if(controller.signal.aborted)return;
      const weak=new Set(analyzePractice(readHistory()).filter(p=>!p.mastered).map(p=>p.key));
      const questions=videoQuestions(props.track,props.videoId,props.title,props.cues,props.saved,props.cards,words,weak);
      if(!questions.length){setMessage('暂无可练习的韩语字幕');return;}
      const next:Paper={id:crypto.randomUUID(),topic:'spelling',level:'all',mode:'practice',startedAt:Date.now(),questions,answers:[]};
      savePaper(next);props.onPracticeSaved();setPaper(next);
    }catch{if(!controller.signal.aborted)setMessage('出题失败，请检查词书和存储空间');}
    finally{setBusy(false);}
  }
  return <div className="lg:col-span-12 text-sm video-tools">
    <div className="grid grid-cols-3 gap-1.5">
      <button className="study-tool" aria-pressed={panel==='saved'} onClick={()=>{setMessage('');setPanel(panel==='saved'?undefined:'saved');}}><Bookmark size={14}/>收藏 {props.saved.length}</button>
      <button className="study-tool" aria-pressed={panel==='cache'} onClick={()=>{setMessage('');setPanel(panel==='cache'?undefined:'cache');}}><Database size={14}/>缓存</button>
      <button className="study-tool primary" disabled={busy || !props.cues.length && !props.saved.length} onClick={start}><Headphones size={15}/>{busy?'准备中':'专项练习'}</button>
    </div>
    {panel==='saved' && <ul aria-label="本片收藏" className="mt-2 max-h-56 overflow-y-auto divide-y divide-slate-100 px-2">
      {!props.saved.length && <li className="py-2 text-xs text-slate-500">点字幕旁的书签收藏整句</li>}
      {props.saved.map(c=><SavedRow key={c.id+c.startSec} cue={c} tools={props}/>)}
    </ul>}
    {panel==='cache' && <div className="mt-2 p-3 rounded-xl bg-slate-50 space-y-2">
      <p>本机解析 · {usage||'读取中'}</p>
      <p className="text-xs text-slate-500">仅释放临时内存，已保存的解析仍可复用。</p>
      <button className="study-tool" onClick={async()=>{
        try{
          const count=await releaseAnalysisMemory();
          setMessage('已释放 '+count+' 条临时解析');
        }catch{setMessage('暂时无法核对本机缓存');}
      }}>释放内存</button>
    </div>}
    {message&&<p role="status" className="py-2 text-xs">{message}</p>}
    {paper && <dialog ref={modal} aria-label="视频专项" onClose={()=>setPaper(undefined)}
      className="m-auto max-h-[88dvh] w-[min(95vw,540px)] bg-transparent text-slate-900 rounded-2xl backdrop:bg-slate-950/50">
      <Suspense fallback={<p className="bg-white p-4">加载中…</p>}><PracticeView initialPaper={paper}
        onExit={()=>modal.current?.close()} onSaved={props.onPracticeSaved}
        scope={{words:new Set(),grammar:new Set(),grade:1}}
        speakKorean={props.speakKorean} stopAudio={props.stopAudio} isKeyLoading={props.isKeyLoading} isKeyPlaying={props.isKeyPlaying}/></Suspense>
    </dialog>}
  </div>;
}
