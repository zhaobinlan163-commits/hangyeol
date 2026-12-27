import {useEffect,useState} from 'react';
import {backupDays,readDay,saveDay,backupLocal} from '../utils/progressCache';
import {applyProgress,collectProgress,disconnectProgress,THEME_KEY,SESSION_KEY,REVIEW_SESSION_KEY} from '../utils/progressSync';
import {getTodayDateKey} from '../utils/korean';
import {snapshot} from '../utils/mergeProgress';

export function useDayBackups(version:object){
  const [error,setError]=useState(false);
  useEffect(()=>{
    let pending=true;
    async function save(){
      if(!pending) return;
      pending=false;
      try{
        const data=collectProgress();
        snapshot(data);
        await saveDay(getTodayDateKey(),{hangyeol_practice_v1:[],...data});
        setError(false);
        window.dispatchEvent(new Event('hangyeol-backup'));
      }catch{setError(true);}
    }
    const timer=window.setTimeout(save,1800);
    const hide=()=>{if(document.hidden) void save();};
    document.addEventListener('visibilitychange',hide);
    return ()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',hide);};
  },[version]);
  return error;
}

export function DeviceSettings({error}:{error:boolean}){
  const [theme,setTheme]=useState(()=>document.documentElement.dataset.theme??'system');
  const [offline,setOffline]=useState(false);
  useEffect(()=>{
    if(!('serviceWorker' in navigator) || !('caches' in window)) return;
    let live=true;
    const check=async()=>{
      try{
        await navigator.serviceWorker.ready;
        const data=await Promise.all(['/api/topik/offline-book','/api/topik/practice-words'].map(url=>caches.match(url)));
        if(live) setOffline(data.every(Boolean));
      }catch{ /* Storage may be unavailable in private browsing. */ }
    };
    void check();
    navigator.serviceWorker.addEventListener('controllerchange',check);
    return ()=>{live=false;navigator.serviceWorker.removeEventListener('controllerchange',check);};
  },[]);
  const [days,setDays]=useState<string[]>([]);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    const refresh=()=>backupDays().then(setDays).catch(()=>setMessage('无法读取备份'));
    void refresh();
    window.addEventListener('hangyeol-backup',refresh);
    return ()=>window.removeEventListener('hangyeol-backup',refresh);
  },[]);
  async function restore(day:string){
    try{
      const data=(await readDay(day))?.data;
      if(!data) throw Error();
      snapshot(data);
      if(!confirm('恢复 '+day+' 的学习进度、笔记和答题记录？将替换本机学习数据并断开云同步。当前进度会保留在「上次备份」。')) return;
      const before=collectProgress();
      await backupLocal(before);
      applyProgress(data);
      disconnectProgress();
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(REVIEW_SESSION_KEY);
      location.reload();
    }catch{setMessage('恢复失败，请检查本机存储');}
  }
  return <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 text-sm">
    <div className="flex items-center justify-between"><h2 className="font-semibold">外观</h2>
      <div className="flex gap-1">{[['system','系统'],['light','浅色'],['dark','深色']].map(([key,title])=>
        <button key={key} aria-pressed={key===theme} className="rounded-lg px-3 min-h-10 bg-slate-50 aria-pressed:bg-blue-700 aria-pressed:text-white"
          onClick={()=>{
            document.documentElement.dataset.theme=key;window.dispatchEvent(new Event('hangyeol-theme'));setTheme(key);
            try{localStorage.setItem(THEME_KEY,key);}catch{setMessage('外观设置未保存');}
          }}>{title}</button>)}</div>
    </div>
    <div className="flex items-center justify-between"><span>离线词书</span><span className="text-xs text-slate-500">{offline?'已就绪':'待缓存'}</span></div>
    <details className="border-t border-slate-100 pt-3">
      <summary className="cursor-pointer font-semibold">本机备份 · {days.length}/7</summary>
      <p className="text-xs text-slate-500 my-2">每天自动更新，保留最近 7 个学习日。不含视频和密钥，清除网站数据会删除备份。</p>
      {days.map(day=><div key={day} className="flex justify-between items-center"><span>{day}</span>
        <button className="min-h-11 text-blue-700 px-3" onClick={()=>void restore(day)}>恢复</button></div>)}
    </details>
    {(error||message)&&<p role="alert" className="text-rose-700">{message||'自动备份失败，请导出学习数据'}</p>}
  </section>;
}
