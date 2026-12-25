import { useRef, useState } from 'react';
import { exportAppSave, importAppSave } from '@/app/appSave';
import { Button } from '@/ui/components';

export function downloadWorldFile(blob: Blob, name: string): void {
  const uri = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.download = name;
  anchor.href = uri;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(uri), 30_000);
}

export function WorldSaveControls() {
  const file = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const [candidate, setCandidate] = useState<File | null>(null);
  const [status, setStatus] = useState('');

  const save = async () => {
    if (lock.current) return;
    lock.current = true;
    try {
      const source = await exportAppSave();
      downloadWorldFile(new Blob([source], { type: 'application/json' }), 'echo-isles-save.json');
      setStatus('存档已导出。');
    } catch {
      setStatus('导出失败，请重试。');
    } finally {
      lock.current = false;
    }
  };

  const restore = async () => {
    if (lock.current || !candidate) return;
    lock.current = true;
    try {
      await importAppSave(await candidate.text());
      window.location.reload();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '导入失败，请重试。');
      setCandidate(null);
      lock.current = false;
    }
  };

  return (
    <section className="world__save">
      <h3>存档备份</h3>
      <div>
        <Button size="sm" onClick={() => void save()}>导出存档</Button>
        <Button size="sm" variant="ghost" onClick={() => file.current?.click()}>选择存档</Button>
        <input hidden ref={file} type="file" accept=".json,application/json" onChange={event => {
          setCandidate(event.target.files?.[0] ?? null);
          setStatus('');
          event.target.value = '';
        }} />
      </div>
      {candidate && (
        <div>
          <span>{candidate.name}</span>
          <Button size="sm" onClick={() => void restore()}>覆盖当前进度</Button>
          <Button size="sm" variant="ghost" onClick={() => setCandidate(null)}>取消</Button>
        </div>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
