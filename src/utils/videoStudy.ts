import type { ParsedSentence, SubtitleCue } from '../types/learning';

export interface VideoTrack {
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

async function storeEntry<T>(key:string, value?:T):Promise<T | undefined> {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('hangyeol_video_v1',1);
    request.onupgradeneeded = () => request.result.createObjectStore('entries');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('entries',value === undefined ? 'readonly':'readwrite');
      const entries = tx.objectStore('entries');
      const op = value === undefined ? entries.get(key) : entries.put(value,key);
      tx.oncomplete = () => resolve(value === undefined ? op.result : value);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

export const lastTrack = () => storeEntry<VideoTrack | null>('lastTrack');
export const saveTrack = (track:VideoTrack | null) => storeEntry('lastTrack',track);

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
