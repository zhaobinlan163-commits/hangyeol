// Keep the merge baseline and the previous on-device archive out of localStorage's small quota.
type Entry = { data: Record<string, unknown>; revision?: string };
function entry(key: 'base' | 'backup', value?: Entry): Promise<Entry | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('hangyeol_progress_cache_v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('snapshots', value ? 'readwrite' : 'readonly');
      const store = tx.objectStore('snapshots');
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
