import { backupLocal, previousLocal, readBase, saveBase } from '../utils/progressCache';
import { reconcile, snapshot, type Choice } from '../utils/mergeProgress';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_AI_CONFIG,
  clearAiConfig,
  loadAiConfig,
  saveAiConfig,
  type AiConfig,
} from '../utils/api';
import {
  applyProgress, bindProgress, disconnectProgress, uploadProgress, downloadProgress, markSynced, isAutoSyncEnabled,
  collectProgress, capacitySummary, maxProgressBytes,
  getProgressCode,
  getLastSync, localRevision,
} from '../utils/progressSync';

type StatusTone = 'idle' | 'busy' | 'ok' | 'error';

interface AiSettingsDialogProps {
  syncWarning?: string;
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export function AiSettingsDialog({ syncWarning, open, onClose, onSaved }: AiSettingsDialogProps) {
  const [config, setConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState<{ tone: StatusTone; text: string }>({
    tone: 'idle',
    text: '',
  });
  const [progressStatus, setProgressStatus] = useState<{ tone: StatusTone; text: string }>({
    tone: 'idle',
    text: '',
  });
  const [progressCode, setProgressCode] = useState('');
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [capacity,setCapacity] = useState<ReturnType<typeof capacitySummary>>();
  const generated = useRef('');
  const mergeFile = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    try { setCapacity(capacitySummary()); } catch { setCapacity(undefined); }
    setConfig(loadAiConfig());
    setStatus({ tone: 'idle', text: '' });
    setProgressStatus({ tone: 'idle', text: '' });
    try {
      setProgressCode(getProgressCode());
      setLastSync(getLastSync());
    } catch {
      setProgressCode('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const updateTime = () => setLastSync(getLastSync());
    window.addEventListener('hangyeol-sync-change', updateTime);
    return () => window.removeEventListener('hangyeol-sync-change', updateTime);
  }, [open]);

  if (!open) return null;

  const buildHeaders = (target: AiConfig): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (target.apiKey.trim()) headers['x-deepseek-key'] = target.apiKey.trim();
    if (target.baseUrl.trim()) headers['x-deepseek-base'] = target.baseUrl.trim();
    if (target.model.trim()) headers['x-deepseek-model'] = target.model.trim();
    return headers;
  };

  const handleTest = async () => {
    if (!config.apiKey.trim()) {
      setStatus({ tone: 'error', text: '先填入 API Key 再测试。' });
      return;
    }
    setStatus({ tone: 'busy', text: '正在连接 DeepSeek…' });
    try {
      const res = await fetch('/api/ai/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...buildHeaders(config) },
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; model?: string; error?: string };
      if (res.ok && data.ok) {
        setStatus({ tone: 'ok', text: `连接成功，模型 ${data.model || config.model} 可用。` });
      } else {
        setStatus({ tone: 'error', text: data.error || `连接失败（HTTP ${res.status}）。` });
      }
    } catch {
      setStatus({ tone: 'error', text: '网络异常，无法连接服务器。' });
    }
  };

  const handleSave = () => {
    saveAiConfig(config);
    setStatus({ tone: 'ok', text: '已保存到本机浏览器，AI 功能立即生效。' });
    onSaved?.();
  };

  const handleClear = () => {
    clearAiConfig();
    setConfig({ ...DEFAULT_AI_CONFIG });
    setStatus({ tone: 'idle', text: '已清除本机保存的密钥。' });
    onSaved?.();
  };

  // 清空本机学习数据（词库/进度/打卡/聊天），AI Key 与笔记本保留
  const handleResetLearningData = async () => {
    const ok = window.confirm(
      '清空本机的词库、学习进度、打卡记录、答题记录和聊天记录？\nAI Key 和笔记本会保留。清空前将保存本机备份。'
    );
    if (!ok) return;
    try { await backupLocal(collectProgress()); }
    catch {
      setProgressStatus({tone:'error',text:'备份失败，已取消清空'});
      return;
    }
    disconnectProgress();
    for (const key of [
      'hangyeol_vocab_v1',
      'hangyeol_stats_v2',
      'hangyeol_daily_plan_v1',
      'hangyeol_chat_v1',
      'hangyeol_checkin_v1',
      'hangyeol_practice_v1',
    ]) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
    }
    window.location.reload();
  };

  const handleExport = async (previous = false) => {
    try {
      const data = previous ? (await previousLocal())?.data : collectProgress();
      if (!data) {
        setProgressStatus({ tone: 'error', text: '暂无备份' });
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `hangyeol-progress-${stamp}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url),60000);
      setProgressStatus({ tone: 'ok', text: '已导出进度文件，换设备时导入即可。' });
    } catch {
      setProgressStatus({ tone: 'error', text: '导出失败，请重试。' });
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const payload = JSON.parse(text) as Record<string, unknown>;
      const before = collectProgress();
      // Validate any supplied legacy sections before replacing local state.
      snapshot({ ...before, ...payload });
      let incoming = payload;
      if (mergeFile.current) {
        const local = snapshot(before), legacy = snapshot(payload);
        const { conflicts } = reconcile(local, legacy);
        let choice: Choice | undefined;
        if (conflicts.length) {
          const answer = window.prompt([...new Set(conflicts)].join('、') + '有冲突。输入 1 保留本机，2 保留文件，取消则不修改。');
          if (answer !== '1' && answer !== '2') return;
          choice = answer === '1' ? 'local' : 'remote';
        }
        incoming = reconcile(local, legacy, undefined, choice).result;
      }
      if (!window.confirm(mergeFile.current ? '合并旧存档并断开同步？' : '导入将覆盖本机对应进度并断开同步，继续？')) return;
      await backupLocal(before);
      const count = applyProgress(incoming);
      if (count === 0) {
        setProgressStatus({ tone: 'error', text: '这个文件里没有可识别的进度数据。' });
        return;
      }
      disconnectProgress();
      setProgressStatus({ tone: 'ok', text: `已导入 ${count} 项数据，正在刷新…` });
      window.location.reload();
    } catch {
      setProgressStatus({ tone: 'error', text: '文件解析失败，请确认是本应用导出的 JSON。' });
    }
  };

  const handleCloud = async (restore = false) => {
    const code = progressCode.trim();
    if (!/^hg_[0-9a-f]{32}$/.test(code)) {
      setProgressStatus({ tone: 'error', text: '请生成新码，或粘贴另一台设备的同步码。' });
      return;
    }
    setProgressStatus({ tone: 'busy', text: '同步中…' });
    try {
      const remote = await downloadProgress(code);
      if (!remote.exists) {
        if (restore || localRevision(code) || code !== generated.current) {
          setProgressStatus({ tone: 'error', text: '未找到存档，请核对同步码。' });
          return;
        }
        const saved = await uploadProgress(code, 'new');
        bindProgress(code, saved.revision);
        markSynced(saved.savedAt);
        setLastSync(saved.savedAt);
        setProgressStatus({ tone: 'ok', text: '已同步，请保管同步码。' });
        return;
      }
      if (!remote.data) throw new Error();
      const cloud = snapshot(remote.data);
      const revision = localRevision(code);
      const localPapers = snapshot(collectProgress()).hangyeol_practice_v1 ?? [];
      const ids = new Set(localPapers.map(p => p.id));
      const missingPapers = cloud.hangyeol_practice_v1?.some(p => !ids.has(p.id));
      if (!restore && !missingPapers && revision === remote.revision) {
        const saved = await uploadProgress(code, revision);
        bindProgress(code, saved.revision);
        markSynced(saved.savedAt);
        setLastSync(saved.savedAt);
        setProgressStatus({ tone: 'ok', text: '已同步' });
        return;
      }
      const cached = await readBase(revision);
      const base = cached ? snapshot(cached) : undefined;
      const before = collectProgress();
      const local = snapshot(before);
      let choice: Choice | undefined;
      if (restore) {
        if (!window.confirm('恢复将替换本机学习数据，继续？')) return;
      } else {
        const { conflicts } = reconcile(local, cloud, base);
        if (conflicts.length) {
          const answer = window.prompt([...new Set(conflicts)].join('、') + '有冲突。输入 1 保留本机，2 保留云端，取消则不修改。');
          if (answer !== '1' && answer !== '2') return;
          choice = answer === '1' ? 'local' : 'remote';
        }
        if (!window.confirm('合并两端进度并刷新？本机原数据可从「上次备份」导出。')) return;
      }
      await backupLocal(before);
      if (localRevision(code) !== revision) throw new Error();
      const result = restore ? cloud : reconcile(snapshot(collectProgress()), cloud, base, choice).result;
      // Finish the conditional write before reloading. A conflict leaves the original device intact.
      const saved = restore ? null : await uploadProgress(code, remote.revision, result);
      if (restore) await saveBase(remote.revision, remote.data);
      if (localRevision(code) !== revision) throw new Error();
      applyProgress(result);
      bindProgress(code, saved?.revision ?? remote.revision);
      markSynced(saved?.savedAt ?? new Date().toISOString());
      window.location.reload();
    } catch {
      setProgressStatus({ tone: 'error', text: '同步未完成，请导出备份并检查网络、存档和容量。' });
    } finally {
      setProgressStatus(prev => prev.tone === 'busy' ? { tone: 'idle', text: '' } : prev);
    }
  };

  const toneClass =
    status.tone === 'ok'
      ? 'text-emerald-700'
      : status.tone === 'error'
        ? 'text-rose-600'
        : 'text-slate-500';

  const progressToneClass =
    progressStatus.tone === 'ok'
      ? 'text-emerald-700'
      : progressStatus.tone === 'error'
        ? 'text-rose-600'
        : 'text-slate-500';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-settings-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && progressStatus.tone !== 'busy') onClose();
      }}
    >
      <div className="w-full max-w-lg min-w-0 my-2 sm:my-8 bg-white rounded-2xl shadow-xl border border-slate-200">
        <div className="sticky top-0 z-10 sm:static bg-white rounded-t-2xl flex items-center justify-between px-4 sm:px-5 py-2 sm:py-4 border-b border-slate-100">
          <h2 id="ai-settings-title" className="text-base font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-700" aria-hidden="true" />
            设置 · API 与进度
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={progressStatus.tone === 'busy'}
            aria-label="关闭设置"
            className="p-3 sm:p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3 sm:px-5 py-4 space-y-6">
          {/* API 配置 */}
          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">我的 DeepSeek API</h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                只存在本机浏览器，服务器不保存。
              </p>
            </div>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">API Key</span>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={config.apiKey}
                  onChange={(e) => setConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                  placeholder="sk-..."
                  autoComplete="off"
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                  className="p-2 rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50 cursor-pointer"
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-medium text-slate-600">Base URL</span>
                <input
                  type="text"
                  value={config.baseUrl}
                  onChange={(e) => setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))}
                  placeholder="https://api.deepseek.com"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-slate-600">模型</span>
                <input
                  type="text"
                  value={config.model}
                  onChange={(e) => setConfig((prev) => ({ ...prev, model: e.target.value }))}
                  placeholder="deepseek-flash"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTest}
                disabled={status.tone === 'busy'}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-60 cursor-pointer inline-flex items-center gap-1.5"
              >
                {status.tone === 'busy' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                测试
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                保存
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
              >
                清除
              </button>
            </div>

            {status.text && (
              <p className={`text-xs ${toneClass} flex items-start gap-1.5`}>
                {status.tone === 'error' && <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
                <span>{status.text}</span>
              </p>
            )}
          </section>

          <hr className="border-slate-100" />

          {/* 进度存档 */}
          <fieldset className="min-w-0 space-y-3" disabled={progressStatus.tone === 'busy'}>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">学习进度</h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                {capacity ? '试卷 '+capacity.papers+' 份 · 云存档 '+(capacity.bytes/1048576).toFixed(2)+' / '+maxProgressBytes/1048576+' MiB' : '记录读取失败'}
                {capacity && (capacity.unsaved || capacity.bytes >= maxProgressBytes * 0.8) &&
                  <strong className="block text-rose-700">{capacity.unsaved ? '本机写入失败，请立即导出' : '接近容量上限，请导出备份'}</strong>}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExport()}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> 导出
              </button>
              <button
                type="button"
                onClick={() => { mergeFile.current = false; fileInputRef.current?.click(); }}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" /> 导入
              </button>
              <button type="button" className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg"
                onClick={() => { mergeFile.current = true; fileInputRef.current?.click(); }}>合并</button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportFile(file);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 max-sm:[&_button]:min-h-10">
              <label className="block">
                <span className="text-xs font-medium text-slate-600">同步码（仅自己保管）</span>
                <input
                  type="text"
                  autoCapitalize="none" spellCheck={false}
                  autoComplete="off"
                  disabled={progressStatus.tone === 'busy'}
                  value={progressCode}
                  onChange={(e) => {
                    const next = e.target.value;
                    setProgressCode(next);
                  }}
                  placeholder="生成或粘贴同步码"
                  className="mt-1 w-full px-3 py-2 text-base sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={progressStatus.tone === 'busy'}
                  onClick={() => {
                    generated.current = 'hg_' + crypto.randomUUID().replaceAll('-', '');
                    setProgressCode(generated.current);
                    setProgressStatus({ tone: 'idle', text: '点同步创建新存档' });
                  }}
                  className="px-2 py-2 text-xs text-slate-700"
                >生成</button>
                <button type="button" className="px-2 py-2 text-xs text-slate-700" onClick={() => void handleExport(true)}>上次备份</button>
                <button
                  type="button"
                  disabled={progressStatus.tone === 'busy'}
                  onClick={() => void handleCloud()}
                  className="px-3 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
                >
                  <CloudUpload className="w-3.5 h-3.5" /> 同步
                </button>
                <button
                  type="button"
                  disabled={progressStatus.tone === 'busy'}
                  onClick={() => void handleCloud(true)}
                  className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
                >
                  <CloudDownload className="w-3.5 h-3.5" /> 恢复
                </button>
                {getProgressCode() && (
                  <button type="button" disabled={progressStatus.tone === 'busy'} className="text-xs text-slate-600" onClick={() => {
                    disconnectProgress();
                    setProgressCode('');
                    setLastSync(null);
                  }}>断开</button>
                )}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500">
                {progressCode.trim() !== getProgressCode() || !getProgressCode()
                  ? '同步或恢复后绑定'
                  : syncWarning || (isAutoSyncEnabled() ? '自动同步已开启（约 8 秒）' : '自动同步已关闭')}
                {lastSync
                  ? ` · 上次 ${new Date(lastSync).toLocaleTimeString('zh-CN', { hour12: false })}`
                  : ''}
                ｜含学习进度和答题记录
              </p>
            </div>

            {progressStatus.text && (
              <p className={`text-xs ${progressToneClass} flex items-start gap-1.5`}>
                {progressStatus.tone === 'error' && <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
                <span>{progressStatus.text}</span>
              </p>
            )}

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">从零开始？</span>
              <button
                type="button"
                onClick={handleResetLearningData}
                className="text-[11px] font-semibold text-rose-600 hover:bg-rose-50 px-2 py-1 rounded-md cursor-pointer"
              >
                清空本机学习数据
              </button>
            </div>
          </fieldset>
        </div>
      </div>
    </div>
  );
}
