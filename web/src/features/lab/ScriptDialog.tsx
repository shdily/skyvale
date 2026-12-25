import { useEffect, useState } from 'react';
import { Button, Dialog, Icon } from '@/ui/components';
import { buildPyTorchScript, type ExportConfig } from '@/train/exportScript';
import './script-dialog.css';

interface ScriptDialogProps {
  open: boolean;
  config: ExportConfig;
  onClose: () => void;
}

export function ScriptDialog({ open, config, onClose }: ScriptDialogProps) {
  const code = buildPyTorchScript(config);
  const [copyStatus, setCopyStatus] = useState('');
  const fileName = config.dataset === 'mnist' ? 'train_mnist_mlp.py' : 'train_moons_mlp.py';

  useEffect(() => {
    if (!open) setCopyStatus('');
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopyStatus('已复制');
    } catch {
      setCopyStatus('复制失败，可选中脚本复制');
    }
  };

  const download = () => {
    const blob = new Blob([code], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      bodyScroll
      title="导出训练脚本"
      footer={
        <>
          <span className="u-muted" style={{ fontSize: 11 }}>
            {config.dataset === 'mnist' ? 'MNIST' : '双月'} · hidden {config.hidden} · lr{' '}
            {config.lr} · batch {config.batch} · {config.epochs} epochs
          </span>
          <div className="export__actions">
            <Button variant="ghost" size="sm" onClick={copy}>
              复制
            </Button>
            <span className="export__status" role="status">{copyStatus}</span>
            <Button variant="primary" size="sm" onClick={download}>
              下载 .py
              <Icon name="arrow-right" size={13} />
            </Button>
          </div>
        </>
      }
    >
      <div className="export">
        <p className="export__note">PyTorch · 使用当前训练配置</p>
        <pre className="export__code">
          <code>{code}</code>
        </pre>
      </div>
    </Dialog>
  );
}
