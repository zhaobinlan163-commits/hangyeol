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
  const [online,setOnline]=useState(()=>navigator.onLine);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine);
    window.addEventListener('offline',update);
    window.addEventListener('online',update);
    return ()=>{window.removeEventListener('offline',update);window.removeEventListener('online',update);};
  },[]);
  const [{ code, revision }, setBinding] = useState(binding);
  const uploaded = useRef(version);
  const latest = useRef(version);
  useEffect(() => { latest.current = version; }, [version]);
  const [initial, setInitial] = useState(binding);
  useEffect(() => {
    const retry = () => {
      if (!isAutoSyncEnabled() || !code.startsWith('hg_') || !revision) return;
      setReady(false);
      if (getProgressCode() !== code || localRevision(code) !== revision) {
        setWarning('其他页面已同步，请刷新');
        return;
      }
      setRetryCount(0);
      setInitial({code, revision});
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) retry();
    };
    window.addEventListener('online', retry);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [code, revision]);
  const [ready, setReady] = useState(false);
  const [warning, setWarning] = useState('');
  const [retryCount,setRetryCount] = useState(0);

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
      setRetryCount(0);
      setBinding(binding());
      setReady(true);
      setWarning('');
    };
    window.addEventListener('hangyeol-sync-change', refresh);
    return () => window.removeEventListener('hangyeol-sync-change', refresh);
  }, []);

  // One timer per dirty period so continuous typing cannot postpone sync indefinitely.
  const dirty = uploaded.current !== version;
  useEffect(() => {
    if (!online || !ready || !dirty || !code || !revision || !isAutoSyncEnabled()) return;
    const current = () => code === getProgressCode() && revision === localRevision(code) && isAutoSyncEnabled();
    const timer = window.setTimeout(async () => {
      if (!current()) {
        setWarning('同步暂停，请刷新');
        return;
      }
      try {
        const sending = latest.current;
        const saved = await uploadProgress(code, revision);
        if (!current()) return;
        setRetryCount(0);
        uploaded.current = sending;
        markSynced(saved.savedAt);
        bindProgress(code, saved.revision, true);
      } catch (error) {
        if (!current()) return;
        if (error instanceof Error && error.message.includes('云端已更新')) {
          setReady(false);
          setWarning('云端有更新，请同步');
        } else {
          if (error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError')) {
            setRetryCount(count => Math.min(count + 1, 3));
          }
          setWarning(error instanceof Error && error.message.includes('容量') ?
            '存档超出容量，请先导出' : '未同步，请点同步重试');
        }
      }
    }, 8000 * 2 ** retryCount);
    return () => window.clearTimeout(timer);
  }, [dirty, code, revision, ready, retryCount,online]);

  if(!online) return {syncWarning:'离线 · 本机保存',canDraw:!code||!isAutoSyncEnabled()||Boolean(revision && localRevision(code)===revision)};
  const syncWarning = warning || (code && (!code.startsWith('hg_') || !revision) ? '请先备份，再生成新码' : '');
  return {syncWarning, canDraw: !code || !isAutoSyncEnabled() || (ready && !syncWarning)};
}
