import { useState } from 'react';

type Writer = typeof import('../utils/wordExport');

export function WordButton({title, label, disabled, entries}: {
  title: string;
  label: React.ReactNode;
  disabled?: boolean;
  entries: (writer: Writer) => Parameters<Writer['makeWord']>[1];
}) {
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  async function download() {
    setBusy(true);
    setFailed(false);
    try {
      const writer = await import('../utils/wordExport');
      const bytes = writer.makeWord(title,entries(writer));
      const blob = new Blob([new Uint8Array(bytes)], {
        type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'HanGyeol-'+title+'.docx';
      window.setTimeout(() => URL.revokeObjectURL(link.href),60000);
      link.click();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return <span className="inline-flex items-center gap-2">
    <button type="button" disabled={busy || disabled} onClick={download} title={'下载 Word · '+title}
      className="text-xs font-semibold text-blue-700 py-2 px-2 rounded-lg bg-blue-50 disabled:opacity-40">
      {busy ? '生成中' : label}
    </button>
    {failed && <span role="alert" className="text-xs text-rose-700">导出失败，请重试</span>}
  </span>;
}
