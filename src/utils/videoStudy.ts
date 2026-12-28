import {videoTransaction,memory,pending} from './videoDb';
import {analysisUnavailable,markVideo,scheduleVideo,syncVideo} from './videoSync';
import type { ParsedSentence, SubtitleCue } from '../types/learning';

export interface VideoTrack {
  libraryId?: string;
  selectedId?: string;
  videoId: string;
  title: string;
  author: string;
  cues: SubtitleCue[];
}

// Overlapping captions are common in automatic YouTube transcripts.
export function cueAt(cues: SubtitleCue[], seconds: number) {
  let low = 0, high = cues.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (cues[mid].startSec <= seconds) low = mid + 1;
    else high = mid;
  }
  const cue = cues[low - 1];
  return cue && seconds < cue.endSec ? cue : undefined;
}

export function analysisKey(source: string, sentence: string) {
  return JSON.stringify([source, sentence.normalize('NFC').trim().replace(/\s+/g,' ')]);
}

async function storeEntry<T>(key:string, value?:T):Promise<T | undefined> {
  if (value === undefined) return videoTransaction('readonly', entries => entries.get(key));
  await videoTransaction('readwrite',entries => {
    if(key.startsWith('time:') || key.startsWith('["')) markVideo(entries,key);
    return entries.put(value,key);
  });
  if(key.startsWith('time:')) scheduleVideo('position');
  if(key.startsWith('["')) scheduleVideo('analyses');
  return value;
}

export interface LibraryItem {
  id: string;
  title: string;
  count: number;
  updated: number;
}

export function trackId(track:VideoTrack) {
  return track.videoId || track.libraryId || 'legacy-manual';
}

export async function listVideos():Promise<LibraryItem[]> {
  const items = await videoTransaction<LibraryItem[]>('readonly',entries =>
    entries.getAll(IDBKeyRange.bound('item:', 'item:~')));
  return items.sort((a,b) => b.updated - a.updated);
}

export const readTrack = (id:string) => storeEntry<VideoTrack>('track:'+id);
export const savePosition = (id:string,time:number) => storeEntry('time:'+id,time);
export const readPosition = (id:string) => storeEntry<number>('time:'+id);

export async function saveTrack(track:VideoTrack | null, reopen=false) {
  if (!track) return storeEntry('lastTrack',null);
  const id = trackId(track);
  if(reopen){await storeEntry("lastTrack",id);return;}
  const item:LibraryItem = {id,title:track.title,count:track.cues.length,updated:Date.now()};
  await videoTransaction('readwrite',entries => {
    markVideo(entries,'track:'+id,item.updated);
    entries.put(track,'track:'+id);
    entries.put(item,'item:'+id);
    return entries.put(id,'lastTrack');
  });
  scheduleVideo('tracks');
}

// Only update the selection against the latest stored captions.
export async function selectStoredCue(track:VideoTrack,selectedId:string) {
  const latest=await readTrack(trackId(track));
  if(latest && latest.selectedId!==selectedId && latest.cues.some(c=>c.id===selectedId)) await saveTrack({...latest,selectedId});
}

export async function lastTrack() {
  const saved = await storeEntry<string | VideoTrack | null>('lastTrack');
  if (typeof saved === 'string') return readTrack(saved);
  if (saved) await saveTrack(saved);
  return saved;
}

export function savedSentences(source:string) {
  const prefix=JSON.stringify([source]).slice(0,-1)+',';
  return videoTransaction('readonly',s=>s.getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff')));
}

function keepRecent(key:string,data:ParsedSentence) {
  memory.set(key,data);
  if(memory.size>100) memory.delete(memory.keys().next().value!);
}

export const recentAnalysis=(key:string)=>memory.get(key);
export async function cachedAnalysis(key:string) {
  const recent=recentAnalysis(key);
  if(recent) return recent;
  const saved=await storeEntry<ParsedSentence>(key).catch(()=>undefined);
  if(saved) keepRecent(key,saved);
  return saved;
}

// A cached or repeated line still occupies its place in the two-cue window.
export function upcomingCues(cues:SubtitleCue[],id:string){
  const index=cues.findIndex(c=>c.id===id);
  if(index<0) return [];
  const seen=new Set([analysisKey('',cues[index].korean)]);
  return cues.slice(index+1,index+3).filter(c=>{
    const key=analysisKey('',c.korean);
    if(!c.korean.trim() || c.preParsed || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export class ObsoletePrefetch extends Error {}

export function analyzeOnce(key:string, generate:()=>Promise<ParsedSentence>, force=false,
  onStorageError=()=>{}, stillNeeded?:()=>boolean):Promise<ParsedSentence> {
  const active = pending.get(key);
  if (active) return active.catch(error=>{
    // The learner may select a queued cue while its cloud lookup is still running.
    if(error instanceof ObsoletePrefetch && (!stillNeeded || stillNeeded()))
      return analyzeOnce(key,generate,force,onStorageError,stillNeeded);
    throw error;
  });
  const job = (async () => {
    if (!force) {
      const saved = await cachedAnalysis(key);
      if (saved) return saved;
      await syncVideo('analyses');
      const remote = await cachedAnalysis(key);
      if (remote) return remote;
      if (analysisUnavailable()) throw Error('暂时无法核对云端解析，请稍后重试');
    }
    if(stillNeeded && !stillNeeded()) throw new ObsoletePrefetch();
    const data = await generate();
    if (!data.tokens?.length || !data.naturalTranslation) throw Error('拆解不完整，请重试');
    keepRecent(key,data);
    const stored=await storeEntry(key,data).catch(onStorageError);
    if(stored) window.dispatchEvent(new CustomEvent('video-saved',{detail:key}));
    return data;
  })().finally(()=>pending.delete(key));
  pending.set(key,job);
  return job;
}

// Stream the entries instead of retaining every analysis in the React tree.
export async function analysisUsage(){
  let bytes=0,count=0;
  const encoder=new TextEncoder();
  await videoTransaction('readonly',s=>{
    const cursor=s.openCursor(IDBKeyRange.bound('["','["\uffff'));
    cursor.onsuccess=()=>{
      const row=cursor.result;
      if(!row) return;
      bytes+=encoder.encode(JSON.stringify([row.key,row.value])).length;
      count++;
      row.continue();
    };
    return s.count();
  });
  return {bytes,count};
}
export async function releaseAnalysisMemory(){
  // An analysis may exist only in RAM if a previous write exceeded local quota.
  const recent=[...memory];
  let released=0;
  await videoTransaction('readonly',s=>{
    for(const [key,value] of recent){
      const stored=s.get(key);
      stored.onsuccess=()=>{
        if(memory.get(key)===value && JSON.stringify(stored.result)===JSON.stringify(value)){
          memory.delete(key);
          released++;
        }
      };
    }
    return s.count();
  });
  return released;
}
