import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

function revision(raw: string) {
  return createHash('sha256').update(raw).digest('hex');
}

export function readProgressFile(file: string) {
  if (!fs.existsSync(file)) return { exists: false, data: null, revision: 'new' };
  const raw = fs.readFileSync(file, 'utf8');
  return { exists: true, data: JSON.parse(raw), revision: revision(raw) };
}

// Render 单进程内同步比较并替换，旧 JSON 文件无需迁移。
export function saveProgressFile(file: string, expected: string | undefined, raw: string) {
  const original = readProgressFile(file);
  if (!expected || original.revision !== expected) return null;
  if (original.data?.hangyeol_practice_v1?.length) {
    const ids = new Set(JSON.parse(raw).hangyeol_practice_v1?.map((p:{id:string}) => p.id));
    if (original.data.hangyeol_practice_v1.some((p:{id:string}) => !ids.has(p.id))) return null;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, raw, { flag: 'wx', flush: true });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return revision(raw);
}
