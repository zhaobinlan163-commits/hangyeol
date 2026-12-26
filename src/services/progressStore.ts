import { snapshot } from '../utils/mergeProgress';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { readProgressFile, saveProgressFile } from './progressFile';
import { PROGRESS_KEYS } from '../utils/progressSync';

export const secureCode = /^hg_[0-9a-f]{32}$/;

export function cleanPayload(data: Record<string, unknown>) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const clean: Record<string, unknown> = { app: 'hangyeol', version: 2, exportedAt: new Date().toISOString() };
  for (const key of PROGRESS_KEYS) {
    const value = data[key];
    if (key === 'hangyeol_practice_v1' && value === undefined) continue;
    const list = ['hangyeol_practice_v1','hangyeol_vocab_v1','hangyeol_chat_v1','hangyeol_notes_v1'].includes(key);
    if (!value || typeof value !== 'object' || Array.isArray(value) !== list) return null;
    if (Array.isArray(value) && value.some(item => !item || typeof item.id !== 'string')) return null;
    clean[key] = value;
  }
  try { snapshot(clean); } catch { return null; }
  return clean;
}

export function progressStore(dir: string, env: NodeJS.ProcessEnv = process.env) {
  const url = env.SUPABASE_URL?.trim();
  const secret = env.SUPABASE_SECRET_KEY?.trim();
  // Never silently switch a configured or hosted service to temporary storage.
  const persistent = Boolean(url || secret || env.RENDER === 'true');
  async function rpc(code: string, expected: string | null, data: unknown) {
    if (!url || !secret || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)) {
      throw new Error('Database configuration missing');
    }
    const res = await fetch(new URL('/rest/v1/rpc/hangyeol_progress', url), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_slot: createHash('sha256').update(code).digest('hex'),
        p_expected: expected, p_data: data,
      }),
    });
    if (!res.ok) throw new Error('Database unavailable');
    const result = await res.json();
    if (!result?.revision && !result?.conflict) throw new Error('Invalid database response');
    return result;
  }
  return {
    persistent,
    async read(code: string) {
      return persistent ? rpc(code, null, null) : readProgressFile(path.join(dir, code + '.json'));
    },
    async write(code: string, expected: string, data: Record<string, unknown>) {
      if (persistent) {
        const saved = await rpc(code, expected, data);
        return saved.conflict ? null : saved.revision as string;
      }
      return saveProgressFile(path.join(dir, code + '.json'), expected, JSON.stringify(data));
    },
  };
}
