import { same, snapshot } from '../utils/mergeProgress';
import { useEffect, useRef, useState } from 'react';
import {
  collectProgress, PROGRESS_KEYS, downloadProgress, bindProgress, getProgressCode, isAutoSyncEnabled, localRevision, markSynced, uploadProgress,
} from '../utils/progressSync';

function binding() {
  const code = getProgressCode();
  return { code, revision: localRevision(code) };
}

export function useAutoSync(version: object, mergeCheckins: (remote: Record<string, number>) => void) {
  const [{ code, revision }, setBinding] = useState(binding);
  const uploaded = useRef(version);
  const latest = useRef(version);
  useEffect(() => { latest.current = version; }, [version]);
  const [initial, setInitial] = useState(binding);
  useEffect(() => {
    const retry = () => { setReady(false); setInitial(binding()); };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, []);
  const [ready, setReady] = useState(false);
  const [warning, setWarning] = useState('');

  // 旧设备的存档保留原样，版本不一致时只合并单调递增的打卡记录。
  useEffect(() => {
    let cancelled = false;
    if (!initial.code.startsWith('hg_') || !isAutoSyncEnabled()) return;
    const stillCurrent = () => !cancelled && getProgressCode() === initial.code &&
      localRevision(initial.code) === initial.revision && isAutoSyncEnabled();
    void downloadProgress(initial.code).then(remote => {
      if (!stillCurrent()) return;
      if (!remote.exists || !remote.data) {
        setWarning('云端存档缺失，请检查同步码');
        return;
      }
      const days = snapshot(remote.data).hangyeol_checkin_v1;
      if (days && typeof days === 'object') mergeCheckins(days as Record<string, number>);
      if (remote.revision !== initial.revision) setWarning('云端有更新，请同步');
      else {
        // 恢复上次关闭页面前还没来得及上传的修改。
        const local = collectProgress();
        if (PROGRESS_KEYS.some(key => !same(local[key], remote.data?.[key]))) {
          uploaded.current = {};
        }
        setWarning('');
        setReady(true);
      }
    }).catch(() => {
      if (stillCurrent()) setWarning('云存档读取失败');
    });
    return () => { cancelled = true; };
  }, [initial, mergeCheckins]);

  useEffect(() => {
    const refresh = (event: Event) => {
      if (!(event as CustomEvent).detail?.automatic) uploaded.current = latest.current;
      setBinding(binding());
      setReady(true);
      setWarning('');
    };
    window.addEventListener('hangyeol-sync-change', refresh);
    return () => window.removeEventListener('hangyeol-sync-change', refresh);
  }, []);

  useEffect(() => {
    if (!ready || uploaded.current === version || !code || !revision || !isAutoSyncEnabled()) return;
    const current = () => code === getProgressCode() && revision === localRevision(code) && isAutoSyncEnabled();
    const timer = window.setTimeout(async () => {
      if (!current()) {
        setWarning('同步暂停，请刷新');
        return;
      }
      try {
        const saved = await uploadProgress(code, revision);
        if (!current()) return;
        uploaded.current = version;
        markSynced(saved.savedAt);
        bindProgress(code, saved.revision, true);
      } catch (error) {
        if (current()) setWarning(error instanceof Error && error.message.includes('容量') ?
          '存档超出容量，请先导出' : '未同步，请点同步重试');
      }
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [version, code, revision, ready]);

  return warning || (code && (!code.startsWith('hg_') || !revision) ? '请先备份，再生成新码' : '');
}
