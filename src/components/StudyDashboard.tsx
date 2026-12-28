import { useEffect, useMemo, useRef, useState } from 'react';
import type { DailyStats, VocabCard } from '../types/learning';
import { coverage, examStats, studyTime } from '../utils/dashboard';
import { readHistory } from '../utils/practiceHistory';
import { formatPracticeDuration } from '../utils/dailyOverview';
import { byId } from '../data/grammarLibrary';
import { topics } from '../utils/practice';

function percent(value:number,total:number) {
  if (!total) return '—';
  return (100 * value / total).toLocaleString('zh-CN',{maximumFractionDigits:2}) + '%';
}

interface Props {
  cards: VocabCard[];
  known: number;
  stats: DailyStats;
  days: Record<string,number>;
  close: () => void;
}

export default function StudyDashboard({cards,known,stats,days,close}:Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [book,setBook] = useState<string[][]>();
  const [failed,setFailed] = useState(false);
  const [retry,setRetry] = useState(0);
  const [exam] = useState(() => {
    try { return examStats(readHistory()); } catch { return null; }
  });
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  },[]);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch('/api/topik/grade-words',{signal:controller.signal})
      .then(response => response.json())
      .then(data => {
        if (!Array.isArray(data) || data.length !== 6 || !data.every(Array.isArray)) throw Error();
        setBook(data);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[retry]);
  const progress = useMemo(() => coverage(cards,stats,book ?? []),
    [cards,stats.readGrammarIds,stats.masteredGrammarIds,book]);
  const time = studyTime(days);
  const peak = Math.max(1,...time.week.map(day=>day.seconds));
  return <dialog ref={dialog} aria-label="备考统计" onCancel={close}
    className="m-auto w-[94vw] max-w-xl max-h-[88dvh] rounded-2xl bg-white text-slate-800 backdrop:bg-slate-900/40">
    <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-3">
      <h2 className="font-bold">备考统计</h2>
      <button onClick={close} aria-label="关闭统计" className="h-8 w-8 rounded-full bg-slate-100">✕</button>
    </header>
    <div className="space-y-5 p-4 text-sm">
      <section>
        <h3 className="font-semibold">近七天 · {formatPracticeDuration(time.recent)}</h3>
        <p className="mt-1 text-xs text-slate-500">累计 {formatPracticeDuration(time.total)} · 按页面可见时长</p>
        <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] tabular-nums">
          {time.week.map(({key,seconds},i)=><div key={key} aria-label={key+' '+formatPracticeDuration(seconds)}>
            <span>{seconds && seconds<60 ? '<1' : Math.floor(seconds/60)}</span>
            <div className="mx-auto my-1 flex h-14 w-4 items-end overflow-hidden rounded bg-slate-100">
              <div className={i===6?'w-full bg-blue-700':'w-full bg-blue-300'} style={{height:100*seconds/peak+'%'}}/>
            </div>
            {i===6?'今天':key.slice(5).replace('-','/')}
          </div>)}
        </div>
        <p className="mt-1 text-right text-xs text-slate-500">单位 · 分钟</p>
      </section>
      <div className="grid grid-cols-2 gap-2">
        {[
          ['词卡掌握率',percent(known,cards.length),known+' / '+cards.length+' 词'],
          ['语法掌握率',percent(progress.mastered,progress.grammar),progress.mastered+' / '+progress.grammar+' · 已读 '+progress.read],
          ['测试正确率',exam ? percent(exam.correct,exam.total) : '—',exam ? '已交 '+exam.tests+' 份 · 对 '+exam.correct+'/'+exam.total : '记录读取失败'],
          ['今日学习',formatPracticeDuration(time.week[6].seconds),'仅作记录'],
        ].map(([label,value,detail])=><div key={label} className="rounded-xl bg-blue-50 p-3">
          <p className="text-xs">{label}</p>
          <strong className="my-1 block text-lg text-blue-800">{value}</strong>
          <p className="text-xs text-slate-600">{detail}</p>
        </div>)}
      </div>
      <section>
        <h3 className="font-semibold">TOPIK 备考</h3>
        {failed && <button className="py-2 text-blue-700" onClick={()=>setRetry(v=>v+1)}>重载词库</button>}
        <table className="mt-2 w-full text-right text-xs tabular-nums">
          <thead><tr><th className="text-left">等级</th><th>词汇掌握</th><th>语法掌握</th></tr></thead>
          <tbody>{progress.grades.map(g=><tr key={g.grade} className="border-b border-slate-100">
            <th className="py-2 text-left">{g.grade}级</th>
            <td>{book ? g.known+' / '+g.words : '—'}</td>
            <td>{g.mastered} / {g.grammar}</td>
          </tr>)}</tbody>
        </table>
      </section>
      <section>
        <h3 className="font-semibold">薄弱知识点 {exam && '· '+exam.weak.length}</h3>
        {!exam ? <p>记录读取失败</p> : !exam.weak.length ? <p className="py-2 text-slate-500">暂无待巩固项</p> :
          exam.weak.slice(0,5).map(({key,question:q,wrong,total})=>
            <div key={key} className="flex justify-between gap-2 border-b border-slate-100 py-2">
              <span className="break-words min-w-0">{q.kind==='spelling'?q.answer:q.kind==='vocab'?(q.audio?.text??q.prompt):byId.get(q.sourceId)?.pattern ?? q.prompt}
                <small className="block text-slate-500">{q.grade?q.grade+'级':'视频'} · {q.videoTitle?'视频专项':topics[q.kind]}</small>
              </span>
              <span className="shrink-0">错 {wrong}/{total} 次</span>
            </div>)}
      </section>
    </div>
  </dialog>;
}
