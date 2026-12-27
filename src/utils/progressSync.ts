import { historyKey, encodeHistory, decodeHistory, validateHistory } from './practiceHistory';
import { saveBase } from './progressCache';
/**
 * 学习进度的本地收集 / 云端上传与恢复。
 * 词表、统计、每日计划、聊天、打卡日历、笔记本都在这份 payload 里。
 */

export const PROGRESS_KEYS = [
  'hangyeol_vocab_v1',
  'hangyeol_stats_v2',
  'hangyeol_chat_v1',
  'hangyeol_daily_plan_v1',
  'hangyeol_checkin_v1',
  'hangyeol_notes_v1',
  'hangyeol_practice_v1',
] as const;

export const PROGRESS_CODE_KEY = 'hangyeol_progress_code_v1';
// Device-only opt-in: restoring another device must not enable paid requests.
export const THEME_KEY='hangyeol_theme_v1';
// Device-local cursor only. The authoritative answers live in the synced cards.
export const SESSION_KEY = 'hangyeol_session_v1';
export const REVIEW_SESSION_KEY = 'hangyeol_review_session_v1';
export const VIDEO_FOLLOW_KEY = 'hangyeol_video_follow_v1';
export const VIDEO_PREFETCH_KEY = 'hangyeol_video_prefetch_v1';
export const AUTOSYNC_KEY = 'hangyeol_autosync_v1';
export const LAST_SYNC_KEY = 'hangyeol_last_sync_v1';

export function getLastSync(): string | null {
  try {
    return window.localStorage.getItem(LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

export function markSynced(iso: string): void {
  try {
    window.localStorage.setItem(LAST_SYNC_KEY, iso);
  } catch {
    // ignore
  }
}

export function getProgressCode(): string {
  try {
    return (window.localStorage.getItem(PROGRESS_CODE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setProgressCode(code: string): void {
  try {
    window.localStorage.setItem(PROGRESS_CODE_KEY, code.trim());
  } catch {
    // ignore
  }
}

export function isAutoSyncEnabled(): boolean {
  try {
    return window.localStorage.getItem(AUTOSYNC_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setAutoSyncEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTOSYNC_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

// A quota failure must not silently upload an older browser snapshot.
const unsaved = new Map<typeof PROGRESS_KEYS[number], unknown>();
export const hasUnsavedProgress = () => unsaved.size > 0;

export function persistLearning(key: typeof PROGRESS_KEYS[number], value: unknown) {
  try {
    window.localStorage.setItem(key, key === historyKey ? encodeHistory(validateHistory(value)) : JSON.stringify(value));
    unsaved.delete(key);
  } catch {
    unsaved.set(key, value);
  }
}

export function collectProgress(): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    app: 'hangyeol',
    version: 2,
  };
  for (const key of PROGRESS_KEYS) {
    try {
      if (unsaved.has(key)) {
        payload[key] = unsaved.get(key);
        continue;
      }
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      payload[key] = key === historyKey ? decodeHistory(raw) : JSON.parse(raw);
    } catch {
      throw new Error('本机数据读取失败，已停止导出或上传。');
    }
  }
  return payload;
}

export function applyProgress(payload: Record<string, unknown>): number {
  // Release space before expanding another section. Rollback uses reverse order.
  const entries = PROGRESS_KEYS.filter(key => payload[key] !== undefined);
  const storage = window.localStorage;
  const previous = entries.map(key => storage.getItem(key));
  const values = entries.map(key => {
    const value = payload[key];
    const list = ['hangyeol_practice_v1','hangyeol_vocab_v1', 'hangyeol_notes_v1', 'hangyeol_chat_v1'].includes(key);
    if (!value || typeof value !== 'object' || Array.isArray(value) !== list ||
        (Array.isArray(value) && value.some(item => !item || typeof item !== 'object'))) {
      throw new Error('存档格式错误');
    }
    return key === historyKey ? encodeHistory(validateHistory(value)) : JSON.stringify(value);
  });
  const order = entries.map((_,i) => i);
  const delta = (i:number) => values[i].length - (previous[i]?.length ?? 0);
  order.sort((a,b) => delta(a) - delta(b));
  let written = 0;
  try {
    for (const i of order) {
      storage.setItem(entries[i], values[i]);
      written++;
    }
  } catch (error) {
    while (written > 0) {
      const i = order[--written];
      const raw = previous[i];
      if (raw === null) storage.removeItem(entries[i]);
      else storage.setItem(entries[i], raw);
    }
    throw error;
  }
  for (const key of entries) unsaved.delete(key);
  return written;
}

// 设备同步元数据不随学习存档导出。页面只使用自己读过或写过的版本。
const REVISION_KEY = 'hangyeol_sync_revision_v1';
export function localRevision(code: string): string | undefined {
  try {
    const binding = JSON.parse(window.localStorage.getItem(REVISION_KEY) || 'null');
    if (binding?.code === code) return binding.revision;
  } catch { /* 未绑定 */ }
}

export function bindProgress(code: string, revision: string, automatic = false) {
  window.localStorage.setItem(REVISION_KEY, JSON.stringify({ code, revision }));
  setProgressCode(code);
  window.dispatchEvent(new CustomEvent('hangyeol-sync-change', { detail: { automatic } }));
}

export function disconnectProgress() {
  window.localStorage.removeItem(REVISION_KEY);
  setProgressCode('');
  window.dispatchEvent(new Event('hangyeol-sync-change'));
}

export const maxProgressBytes = 12 * 1024 * 1024;

export function capacitySummary() {
  const payload = collectProgress();
  const bytes = new Blob([JSON.stringify(payload)]).size;
  const papers = payload[historyKey];
  return { bytes, papers: Array.isArray(papers) ? papers.length : 0, unsaved:unsaved.size > 0 };
}

export async function uploadProgress(code: string, revision: string, merged?: Record<string, unknown>) {
  if (unsaved.size) throw new Error('本机存储不足，请先导出');
  const payload = collectProgress();
  if (merged) {
    for (const key of PROGRESS_KEYS) {
      if (merged[key] !== undefined) payload[key] = merged[key];
    }
  }
  if (PROGRESS_KEYS.some(key => key !== 'hangyeol_practice_v1' && payload[key] === undefined)) throw new Error('本机存档不完整');
  const body = JSON.stringify(payload);
  if (new Blob([body]).size > maxProgressBytes) throw Error('存档超出容量，请先导出');
  const res = await fetch('/api/progress', {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', 'x-progress-code': code, 'x-progress-revision': revision },
    body,
  });
  const data = await res.json();
  if (!res.ok || !data.ok || !data.revision) throw new Error(data.error || '上传失败');
  if (typeof indexedDB !== 'undefined') await saveBase(data.revision, payload);
  return data as { revision: string; savedAt: string };
}

export async function downloadProgress(code: string) {
  const res = await fetch('/api/progress', { cache: 'no-store', signal: AbortSignal.timeout(30000), headers: { 'x-progress-code': code } });
  const data = await res.json();
  if (!res.ok || !data.revision || typeof data.exists !== 'boolean' || (data.exists && !data.data)) {
    throw new Error('无法确认云端存档版本');
  }
  return data as { exists: boolean; data: Record<string, unknown> | null; revision: string };
}
