import {VideoClip} from './VideoClip';
import {findClips} from '../utils/videoWords';
import {listening,listeningQuestions,label,type Listening} from '../utils/listening';
import { byId } from '../data/grammarLibrary';
import { WordButton } from './WordButton';
import { useEffect, useMemo, useRef, useState } from 'react';
import { levels, type GrammarLevelFilter } from '../data/grammarLibrary';
import { buildQuestions, score, submitAnswer, topics, type PracticeWord, type StudyScope, type Paper, type Topic } from '../utils/practice';
import { analyzePractice } from '../utils/practiceReview';
import { readHistory, savePaper } from '../utils/practiceHistory';

const chip = 'rounded-xl border px-2 py-2.5 text-sm font-semibold aria-pressed:bg-blue-700 aria-pressed:text-white aria-pressed:border-blue-700 border-slate-200';
const action = 'w-full rounded-xl bg-blue-700 text-white font-bold py-3 disabled:opacity-40';
const instructions = { vocab:'选择中文释义', grammar:'选择对应语法', blank:'按首音补全原句', spelling:'按首音写出韩语' };

function paperTitle(p:Paper){
  const first=p.questions[0];
  return first.lessonTask && p.questions.every(q=>q.lessonTask && q.sourceId===first.sourceId)
    ? (byId.get(first.sourceId)?.pattern??'语法')+' · 随堂练习'
    : (label(first)??topics[p.topic])+(p.mode==='test'?'测试':'练习');
}

function Feedback({paper,index}: {paper:Paper; index:number}) {
  const q = paper.questions[index], a = paper.answers[index];
  return <div className="rounded-xl bg-slate-50 p-3 space-y-2 text-sm">
    <p className={a.correct ? 'text-emerald-700' : 'text-rose-700'}>{a.correct ? '✓' : '✕'} 你的答案 · {a.response}</p>
    {!a.correct && <p className="font-semibold">正确答案 · {q.answer}</p>}
    <p className="text-slate-600">{q.explanation}</p>
  </div>;
}

export default function PracticeView({initialPaper,onExit,onSaved,scope,speakKorean,stopAudio,isKeyLoading,isKeyPlaying}:{
  initialPaper?:Paper;
  isKeyLoading:(text:string,slow?:boolean)=>boolean;
  isKeyPlaying:(text:string,slow?:boolean)=>boolean;
  stopAudio:()=>void;speakKorean:(text:string,opts?:{slow?:boolean})=>Promise<void>;scope:StudyScope; onExit:()=>void; onSaved:()=>void}) {
  const [history,setHistory] = useState(() => {
    try { return readHistory(); } catch { return null; }
  });
  const [paperLimit,setPaperLimit] = useState(20);
  const [reviewLimit,setReviewLimit] = useState(20);
  const [showReview,setShowReview] = useState(false);
  const points = useMemo(() => analyzePractice(history ?? []), [history]);
  const recommended = points.filter(point => !point.mastered).slice(0,5);
  const [listen,setListen]=useState<Listening>();
  const [topic,setTopic] = useState<Topic>('mixed');
  const [level,setLevel] = useState<GrammarLevelFilter>('all');
  const [count,setCount] = useState<5|10>(5);
  const [mode,setMode] = useState<Paper['mode']>('practice');
  const [paper,setPaper] = useState<Paper|undefined>(initialPaper);
  const [input,setInput] = useState('');
  const [feedback,setFeedback] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function open(next?: Paper, show = false) {
    setPaper(next);
    setInput('');
    setFeedback(show);
    setError('');
  }

  function persist(next: Paper, show = false) {
    try {
      setHistory(savePaper(next));
    } catch (err) {
      setError(err instanceof DOMException ? '存储失败，请先备份并释放空间' : '记录异常或已更新，请刷新');
      return;
    }
    open(next,show);
    onSaved();
  }

  function retry(questions: Paper['questions']) {
    if (!questions.length || busy) return;
    persist({
      id:crypto.randomUUID(), topic:questions.length === 1 ? questions[0].kind : 'mixed',
      level:'all', mode:'practice', startedAt:Date.now(), questions, answers:[],
    });
  }

  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    const controller = new AbortController();
    pending.current = controller;
    try {
      let words: PracticeWord[] = [];
      if (topic !== 'grammar' && topic !== 'blank') {
        const response = await fetch('/api/topik/practice-words',{signal:controller.signal});
        if (!response.ok) throw Error();
        words = await response.json();
      }
      if (!controller.signal.aborted) {
        const selection={
          ...scope,
          weak:new Set(points.filter(p=>!p.mastered).map(p=>p.key)),
        };
        const hits=listen==='video' ? await findClips(new Set(words.filter(w=>level==='all'||w.levelNum===level).map(w=>w.korean))) : undefined;
        if(controller.signal.aborted) return;
        const questions=listen?listeningQuestions(listen,level,count,words,selection,hits):buildQuestions(topic,level,count,words,selection);
        if(!questions.length) return setError('未匹配到原声，请导入带韩语字幕的 YouTube 视频或更换等级');
        persist({id:crypto.randomUUID(),topic,level,mode,startedAt:Date.now(),questions,answers:[]});
      }
    } catch {
      if (!controller.signal.aborted) setError('出题失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  const index = paper ? paper.answers.length - Number(feedback) : 0;
  const q = paper?.questions[index];
  useEffect(()=>()=>stopAudio(),[q?.id,stopAudio]);
  function submit() {
    if (!paper || !q || feedback) return;
    const result = submitAnswer(paper,q.id,input);
    if (result === paper) return setError('请填写答案');
    persist(result,paper.mode === 'practice');
  }

  return <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-4 space-y-4 text-slate-800 break-words">
    <header className="flex items-center gap-3">
      <button className={chip} aria-label="返回" onClick={() => initialPaper ? onExit() : paper ? open() : showReview ? setShowReview(false) : onExit()}>←</button>
      <h2 className="font-bold">{paper ? paperTitle(paper) : showReview ? '错题本' : '练习与测试'}</h2>
      {paper && q && <span className="ml-auto shrink-0 text-sm">{index+1} / {paper.questions.length}</span>}
    </header>
    {(!history || error) && <p role="alert" className="text-rose-700 text-sm">{error || '记录读取失败，已停止写入'}</p>}
    {!paper && history && showReview && <>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">薄弱知识点</h3>
        <button className={chip} disabled={!recommended.length} onClick={()=>retry(recommended.map(point=>point.question))}>推荐练习</button>
      </div>
      <p className="text-sm text-slate-600">连续答对两次标为已掌握。推荐优先重练错得多的未掌握项。</p>
      <WordButton title="错题集" label="导出错题" disabled={!points.length} entries={w=>w.mistakeEntries(points)} />
      {!points.length && <p className="text-sm text-slate-500">暂无错题</p>}
      {points.slice(0,reviewLimit).map(point => <details key={point.key} className="border-t pt-3 text-sm">
        <summary className="cursor-pointer">
          {point.mastered ? '已掌握' : '待巩固'} · {point.question.lessonTask??label(point.question)??topics[point.question.kind]} · {point.question.grade?point.question.grade+'级':'视频'} · 错 {point.wrong}/{point.total} 次
          <span className="block mt-1">{point.question.audio?.text??point.question.prompt}</span>
        </summary>
        <div className="my-2 space-y-1">
          <p>最近错答 · {point.lastError?.response}</p>
          <p>正确答案 · {point.question.answer}</p>
          <p>{point.question.explanation}</p>
        </div>
        <button className={chip} onClick={()=>retry([point.question])}>重练</button>
      </details>)}
      {points.length > reviewLimit && <button className={chip} onClick={()=>setReviewLimit(n=>n+20)}>更多错题</button>}
    </>}
    {!paper && history && !showReview && <>
      <fieldset disabled={busy} className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button className={chip} aria-pressed={mode==='practice'} onClick={()=>setMode('practice')}>逐题练习</button>
          <button className={chip} aria-pressed={mode==='test'} onClick={()=>setMode('test')}>专项测试</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(topics) as Topic[]).map(t=><button key={t} className={chip} aria-pressed={!listen && topic===t} onClick={()=>{setListen(undefined);setTopic(t);setError('');}}>{topics[t]}</button>)}
          <div className="col-span-3 grid grid-cols-2 gap-2 border-t pt-2">
            {(Object.keys(listening) as Listening[]).map(t=><button key={t} className={chip} aria-pressed={listen===t}
              onClick={()=>{setListen(t);setError('');setTopic(t==='sentence'?'blank':t==='dictation'?'spelling':'vocab');}}><span aria-hidden="true">♫ </span>{listening[t]}</button>)}
          </div>
        </div>
        <div className="flex gap-2">
          <select aria-label="TOPIK 等级" className={chip+' flex-1'} value={level} onChange={e=>setLevel(e.target.value==='all'?'all':Number(e.target.value) as GrammarLevelFilter)}>
            <option value="all">全部等级</option>
            {levels.map(n=><option key={n} value={n}>TOPIK {n}级</option>)}
          </select>
          {([5,10] as const).map(n=><button key={n} className={chip+' px-4'} aria-pressed={n===count} onClick={()=>setCount(n)}>{n} 题</button>)}
        </div>
        <p className="text-xs text-slate-500">{mode==='test'?'交卷后显示答案':'提交后显示解析'} · {listen==='video'?'按匹配词量出题，最多为所选题数':'已学优先，约两成拓展，题源不足时补题'}</p>
        <button className={action} onClick={start}>{busy?'出题中…':'开始'}</button>
      </fieldset>
      <button className={chip + ' w-full'} disabled={busy} onClick={()=>setShowReview(true)}>
        错题本 · {points.filter(point=>!point.mastered).length} 待巩固
      </button>
      <h3 className="font-bold">答题历史</h3>
      {!history.length && <p className="text-sm text-slate-500">暂无记录</p>}
      {history.slice(0,paperLimit).map(h=><div key={h.id}><button disabled={busy} onClick={()=>open(h)} className="flex w-full items-center justify-between text-left text-sm border-t pt-3">
        <span>{paperTitle(h)} · {h.level==='all'?'全部':h.level+'级'}
          <small className="block text-slate-500">{new Date(h.startedAt).toLocaleString()}</small></span>
        <span className="text-blue-700">{h.finishedAt ? score(h).percent+'% 回顾' : h.answers.length+'/'+h.questions.length+' 继续'} →</span>
      </button>
        <div className="mt-2 flex gap-2">
          <WordButton title={'练习试卷-'+h.startedAt} label="导出试卷" entries={w=>w.paperEntries(h,false)} />
          {h.finishedAt !== undefined && <WordButton title={'答案解析-'+h.startedAt} label="答案解析" entries={w=>w.paperEntries(h,true)} />}
        </div>
      </div>)}
      {history.length > paperLimit && <button className={chip} onClick={()=>setPaperLimit(n=>n+20)}>更多记录</button>}
    </>}
    {paper && q && <div key={q.id} className="space-y-4">
      <progress aria-label="进度" className="block w-full h-1.5 accent-blue-700" value={paper.answers.length} max={paper.questions.length}/>
      <p className="text-xs text-blue-700">{q.videoTitle??('TOPIK '+q.grade+'级')} · {q.lessonTask??label(q)??instructions[q.kind]}</p>
      {q.audio && <div className="space-y-3">
        {q.audio.clip && <VideoClip clip={q.audio.clip}/>}
        <div className="flex gap-2">
          <button type="button" className={chip+' flex-1 bg-blue-50 text-blue-800'} disabled={isKeyLoading(q.audio.text)}
            onClick={()=>speakKorean(q.audio!.text)}>{isKeyLoading(q.audio.text)?'加载中':isKeyPlaying(q.audio.text)?'■ 停止':q.audio.clip?'朗读替代':'▶ 播放'}</button>
          <button type="button" className={chip} disabled={isKeyLoading(q.audio.text,true)}
            onClick={()=>speakKorean(q.audio!.text,{slow:true})}>{isKeyLoading(q.audio.text,true)?'加载中':isKeyPlaying(q.audio.text,true)?'■ 停止':'慢速'}</button>
        </div>
      </div>}
      {(!q.audio || q.audio.clip || q.videoTitle || q.kind==='blank') && <p className="text-xl font-bold" lang={q.kind==='spelling'&&!q.videoTitle?'zh':'ko'}>{q.prompt}</p>}
      <p className="text-sm text-slate-600">{q.clue}</p>
      {feedback ? <>
        <Feedback paper={paper} index={index}/>
        <button className={action} onClick={()=>setFeedback(false)}>{paper.finishedAt?'看成绩':'下一题'}</button>
      </> : <>
        {q.options.length ? <div className="grid gap-2">{q.options.map((o,i)=>
          <button key={o} className={chip+' text-left'} aria-pressed={input===o} onClick={()=>setInput(o)}>{'ABCD'[i]}　{o}</button>)}</div>
          : <input aria-label="韩语答案" lang="ko" autoComplete="off" maxLength={120} placeholder="输入韩语" value={input}
              className="w-full rounded-xl border p-3" onChange={e=>setInput(e.target.value)}
              onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing && !e.repeat) submit();}}/>}
        <button className={action} disabled={!input.trim()} onClick={submit}>{paper.mode==='test' && index+1===paper.questions.length?'交卷':'提交'}</button>
      </>}
    </div>}
    {paper && !q && <>
      <div className="bg-blue-50 rounded-xl p-4 text-blue-800" role="status">
        <strong className="text-2xl">{score(paper).percent}%</strong>　答对 {score(paper).correct} / {paper.questions.length}
      </div>
      {paper.questions.map((item,i)=><details key={item.id} className="text-sm border-t pt-3">
        <summary className="cursor-pointer">{paper.answers[i].correct?'✓':'✕'} {i+1}. {item.lessonTask??label(item)??topics[item.kind]} · {item.grade?item.grade+'级':'视频'} · {item.audio?.text??item.prompt}</summary>
        <p className="my-2">{item.clue}</p>
        {item.options.length>0 && <p className="mb-2">{item.options.join(' / ')}</p>}
        <Feedback paper={paper} index={i}/>
      </details>)}
      <button className={action} onClick={()=>initialPaper?onExit():open()}>{initialPaper?'完成':showReview ? '错题本' : '答题历史'}</button>
    </>}
  </section>;
}
