// Keep the merge baseline and the previous on-device archive out of localStorage's small quota.
type Entry = { data: Record<string, unknown>; revision?: string };
function entry(key: 'base' | 'backup' | `day:${string}`, value?: Entry): Promise<Entry | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('hangyeol_progress_cache_v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('snapshots', value ? 'readwrite' : 'readonly');
      const store = tx.objectStore('snapshots');
      if(value && key.startsWith('day:')){
        const keys=store.getAllKeys(IDBKeyRange.bound('day:','day:~'));
        keys.onsuccess=()=>{
          const dates=[...new Set([...keys.result.map(String),key])].sort().reverse();
          for(const old of dates.slice(7)) store.delete(old);
        };
      }
      const op = value ? store.put(value, key) : store.get(key);
      tx.oncomplete = () => resolve(value || op.result);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

export const backupLocal = (data: Record<string, unknown>) => entry('backup', { data });
export const previousLocal = () => entry('backup');
export const saveBase = (revision: string, data: Record<string, unknown>) => entry('base', { revision, data });
export async function readBase(revision?: string) {
  if (!revision) return;
  const cached = await entry('base');
  if (cached?.revision === revision) return cached.data;
}

export const saveDay=(day:string,data:Record<string,unknown>)=>entry(`day:${day}`,{data});
export const readDay=(day:string)=>entry(`day:${day}`);
export function backupDays():Promise<string[]>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('hangyeol_progress_cache_v1',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('snapshots');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const op=db.transaction('snapshots').objectStore('snapshots').getAllKeys(IDBKeyRange.bound('day:','day:~'));
      op.onsuccess=()=>resolve(op.result.map(k=>String(k).slice(4)).reverse());
      op.onerror=()=>reject(op.error);
      db.close();
    };
  });
}
