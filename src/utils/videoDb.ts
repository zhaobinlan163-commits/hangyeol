import type { ParsedSentence } from '../types/learning';
export const memory = new Map<string,ParsedSentence>();
export const pending = new Map<string,Promise<ParsedSentence>>();

export function videoTransaction<T>(mode:IDBTransactionMode, run:(entries:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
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
