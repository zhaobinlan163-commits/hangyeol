import {getProgressCode,isAutoSyncEnabled,localRevision} from './progressSync';
import {videoTransaction, memory} from './videoDb';

type Kind='position'|'tracks'|'analyses';
type Stamp={key:string,time:number,owner?:string};
const prefixes={position:'time:',tracks:'track:',analyses:'["'};
const running=new Map<Kind,Promise<void>>();
const timers=new Map<Kind,number>();
const errors=new Map<Kind,string>();
export function videoCode(){
  if(typeof window==='undefined') return '';
  const code=getProgressCode();
  return /^hg_[0-9a-f]{32}$/.test(code) && localRevision(code) && isAutoSyncEnabled()?code:'';
}
export function analysisUnavailable(){
  return videoCode() && errors.get('analyses');
}
export function videoStatus(){
  return !videoCode()?'本机':errors.values().next().value || (running.size || timers.size?'同步中':'已同步');
}
function notify(){
  window.dispatchEvent(new Event('video-status'));
}
export function markVideo(entries:IDBObjectStore,key:string,time=Date.now()){
  entries.put({key,time},'stamp:'+key);
}
export function scheduleVideo(kind:Kind){
  if(!videoCode() || timers.has(kind)) return;
  timers.set(kind,window.setTimeout(()=>{
    timers.delete(kind);
    const active=running.get(kind);
    if(active) void active.then(()=>syncVideo(kind));
    else void syncVideo(kind);
  },kind==='position'?9000:300));
  notify();
}
async function exchange(kind:Kind,code:string){
  const prefix=prefixes[kind];
  const range=(p:string)=>IDBKeyRange.bound(p,p+'\uffff');
  const owner=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code)))).join('-');
  const [keys,meta]=await Promise.all([
    videoTransaction('readonly',s=>s.getAllKeys(range(prefix))),
    videoTransaction<Stamp[]>('readonly',s=>s.getAll(range('stamp:'+prefix)))
  ]);
  const stamps=new Map(meta.map(m=>[m.key,m]));
  const known:Record<string,number>={}, changes:Record<string,[number,unknown]>={};
  // Unversioned entries predate cloud video sync.
  await videoTransaction('readonly',s=>{
    for(const k of keys){
      const key=String(k),stamp=stamps.get(key);
      if(stamp?.owner===owner) known[key]=stamp.time;
      else {
        const read=s.get(key);
        read.onsuccess=()=>{changes[key]=[stamp?.time??1,read.result];};
      }
    }
    return s.count();
  });
  if(videoCode()!==code) return;
  const response=await fetch('/api/video/sync/'+kind,{
    method:'POST',headers:{'Content-Type':'application/json','x-progress-code':code},
    body:JSON.stringify({known,changes}),signal:AbortSignal.timeout(25000)
  });
  if(!response.ok) throw Error(String(response.status));
  const {delta}=await response.json();
  if(videoCode()!==code) return;
  const updates=new Set([...Object.keys(delta),...Object.keys(changes)]);
  if(!updates.size) return;
  await videoTransaction('readwrite',s=>{
    for(const key of updates){
      if(!key.startsWith(prefix)) continue;
      const check=s.get('stamp:'+key);
      check.onsuccess=()=>{
        if(check.result?.time!==stamps.get(key)?.time) return;
        const [time,value]=delta[key]??changes[key];
        if(delta[key]){
          if(changes[key]) s.put(changes[key][1],'previous:'+key);
          s.put(value,key);
          if(kind==='tracks'){
            const id=key.slice(prefix.length);
            s.put({id,title:value.title,count:value.cues.length,updated:time},'item:'+id);
          }
          if(kind==='analyses') memory.delete(key);
        }
        s.put({key,time,owner},'stamp:'+key);
      };
    }
    return s.count();
  });
  if(kind==='analyses' && Object.keys(delta).length) window.dispatchEvent(new Event('video-saved'));
  if(kind==='tracks') window.dispatchEvent(new Event('video-library'));
}
export function syncVideo(kind:Kind){
  const code=videoCode();
  if(!code) return Promise.resolve();
  const active=running.get(kind);
  if(active) return active;
  clearTimeout(timers.get(kind));
  timers.delete(kind);
  const task=exchange(kind,code).then(()=>{errors.delete(kind);}).catch(e=>{
    errors.set(kind,e.message==='413'?'云端已满，保留本机':'待同步');
  }).finally(()=>{running.delete(kind);notify();});
  running.set(kind,task);
  notify();
  return task;
}
export function syncVideos(){
  return Promise.all([syncVideo('tracks'),syncVideo('position'),syncVideo('analyses')]);
}
export function watchVideos(){
  const refresh=()=>{if(!document.hidden) void syncVideos();};
  const retry=window.setInterval(()=>{
    if(!document.hidden && navigator.onLine) for(const kind of errors.keys()) void syncVideo(kind);
  },120000);
  const binding=(ev:Event)=>{if(!(ev as CustomEvent).detail?.automatic) refresh();};
  refresh();
  window.addEventListener('online',refresh);
  window.addEventListener('hangyeol-sync-change',binding);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{
    clearInterval(retry);
    window.removeEventListener('online',refresh);
    window.removeEventListener('hangyeol-sync-change',binding);
    document.removeEventListener('visibilitychange',refresh);
  };
}
