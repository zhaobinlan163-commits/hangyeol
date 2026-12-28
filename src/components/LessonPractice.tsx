import {lazy,Suspense,useState,useRef,useEffect,type ComponentProps} from 'react';
import {ListChecks} from 'lucide-react';
import type {lessons} from '../data/grammarLibrary';
import {lessonQuestions,score,type Paper} from '../utils/practice';
import {readHistory,savePaper} from '../utils/practiceHistory';

const PracticeView=lazy(()=>import('./PracticeView'));
type Props=Pick<ComponentProps<typeof PracticeView>,'speakKorean'|'stopAudio'|'isKeyLoading'|'isKeyPlaying'|'onSaved'>&{
  lesson:typeof lessons[number];
};

function lastSet(id:string){
  return readHistory().find(p=>p.questions.length===3 && p.questions.every(q=>q.lessonTask && q.sourceId===id));
}

export function LessonPractice({lesson,...props}:Props){
  const panel=useRef<HTMLDivElement>(null);
  const [active,setActive]=useState<Paper>();
  const [error,setError]=useState('');
  const [last,setLast]=useState(()=>{
    try{return lastSet(lesson.id);}catch{return undefined;}
  });
  useEffect(()=>{
    if(active) panel.current?.scrollIntoView({block:'start'});
  },[active]);
  function begin(){
    try{
      setError('');
      const previous=lastSet(lesson.id);
      if(previous && !previous.finishedAt){setActive(previous);return;}
      const paper:Paper={id:crypto.randomUUID(),topic:'grammar',mode:'practice',level:lesson.grade,
        startedAt:Date.now(),answers:[],questions:lessonQuestions(lesson)};
      savePaper(paper);
      setActive(paper);
      props.onSaved();
    }catch{setError('暂时无法保存练习，请检查记录和本机空间');}
  }
  if(active) return <div className="scroll-mt-20" ref={panel}><Suspense fallback={<p>加载中…</p>}>
    <PracticeView {...props} initialPaper={active} scope={{words:new Set(),grammar:new Set(),grade:lesson.grade}}
      onExit={()=>{
        setActive(undefined);
        try{setLast(lastSet(lesson.id));}catch{setError('记录读取失败');}
      }}/>
  </Suspense></div>;
  return <section aria-label="随堂练习" className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-2">
    <div>
      <h3 className="flex gap-2 items-center text-sm font-semibold"><ListChecks size={17} className="text-blue-700"/>随堂练习 · 3 题</h3>
      <p className="text-xs text-slate-500 mt-1">{last?.finishedAt?'上次答对 '+score(last).correct+' / 3':
        last?'已答 '+last.answers.length+' / 3':'句意 · 接续 · 填空'}</p>
      {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    </div>
    <button className="study-tool primary shrink-0" onClick={begin}>{last?.finishedAt?'再练一次':last?'继续答题':'开始练习'}</button>
  </section>;
}
