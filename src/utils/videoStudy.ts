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

const memory = new Map<string,ParsedSentence>();
const pending = new Map<string,Promise<ParsedSentence>>();

function videoTransaction<T>(mode:IDBTransactionMode, run:(entries:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('hangyeol_video_v1',1);
    request.onupgradeneeded = () => request.result.createObjectStore('entries');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction('entries',mode);
        tx.onabort = () => reject(tx.error);
        const result = run(tx.objectStore('entries'));
        tx.oncomplete = () => resolve(result.result);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

async function storeEntry<T>(key:string, value?:T):Promise<T | undefined> {
  if (value === undefined) return videoTransaction('readonly', entries => entries.get(key));
  await videoTransaction('readwrite',entries => entries.put(value,key));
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

export async function saveTrack(track:VideoTrack | null) {
  if (!track) return storeEntry('lastTrack',null);
  const id = trackId(track);
  const item:LibraryItem = {id,title:track.title,count:track.cues.length,updated:Date.now()};
  await videoTransaction('readwrite',entries => {
    entries.put(track,'track:'+id);
    entries.put(item,'item:'+id);
    return entries.put(id,'lastTrack');
  });
}

export async function lastTrack() {
  const saved = await storeEntry<string | VideoTrack | null>('lastTrack');
  if (typeof saved === 'string') return readTrack(saved);
  if (saved) await saveTrack(saved);
  return saved;
}

export async function cachedAnalysis(key:string) {
  return memory.get(key) ?? await storeEntry<ParsedSentence>(key).catch(() => undefined);
}

export function analyzeOnce(key:string, generate:()=>Promise<ParsedSentence>, force=false,
  onStorageError=()=>{}) {
  const active = pending.get(key);
  if (active) return active;
  const job = (async () => {
    if (!force) {
      const saved = await cachedAnalysis(key);
      if (saved) return saved;
    }
    const data = await generate();
    if (!data.tokens?.length || !data.naturalTranslation) throw Error('拆解不完整，请重试');
    memory.set(key,data);
    if (memory.size > 100) memory.delete(memory.keys().next().value!);
    await storeEntry(key,data).catch(onStorageError);
    return data;
  })().finally(()=>pending.delete(key));
  pending.set(key,job);
  return job;
}
