import { useEffect, useMemo, useRef, useState } from 'react';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { useSettings } from '@/app/settings';
import { finalValue, runColor, runRegistry, type StoredRun } from '@/train/runRegistry';
import { Icon, IconButton } from '@/ui/components';
import './runcompare.css';

const COMPARE_KEY = 'train_loss';

/**
 * Multi-run comparison view — curves overlaid per metric key plus a config
 * diff table (elite mode). Runs come from the session-scoped RunRegistry.
 */
export function RunCompareView() {
  const theme = useResolvedTheme();
  const mode = useSettings((s) => s.mode);
  const [runs, setRuns] = useState<StoredRun[]>(() => runRegistry.all());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => runRegistry.subscribe(() => setRuns([...runRegistry.all()])), []);

  const metricKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const run of runs) {
      for (const column of run.columns) {
        if (run.series[column.key]?.length) keys.add(column.key);
      }
    }
    return [...keys];
  }, [runs]);

  const [activeKey, setActiveKey] = useState(COMPARE_KEY);
  const plotKey = metricKeys.includes(activeKey) ? activeKey : (metricKeys[0] ?? COMPARE_KEY);

  // Draw the overlay chart whenever inputs or theme change.
  useEffect(() => {
    drawOverlay(canvasRef.current, runs, plotKey, theme);
  }, [runs, plotKey, theme, canvasRef]); // eslint-disable-line react-hooks/exhaustive-deps

  if (runs.length === 0) {
    return (
      <div className="rc__empty">
        <Icon name="layers" size={22} />
        <p>还没有保存的实验。训练一段后点「存为 run」，把当前曲线快照存下来；跑几次不同配置，就能在这里叠加对比。</p>
      </div>
    );
  }

  return (
    <div className="rc">
      {/* metric key picker */}
      <div className="rc__keys">
        {metricKeys.map((key) => (
          <button
            key={key}
            type="button"
            className={'rc__key' + (key === plotKey ? ' is-on' : '')}
            onClick={() => setActiveKey(key)}
          >
            {key}
          </button>
        ))}
      </div>

      <div className="rc__chart-wrap">
        <canvas ref={canvasRef} className="rc__chart" aria-label={`多 run ${plotKey} 曲线叠加对比`} />
      </div>

      {/* run table */}
      <table className="rc__table">
        <thead>
          <tr>
            <th>实验</th>
            <th>标签</th>
            <th>步数</th>
            <th>最终 {plotKey}</th>
            <th>最低</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {runs.map((run, i) => {
            const last = finalValue(run, plotKey);
            let min: number | null = null;
            for (const p of run.series[plotKey] ?? []) min = min === null ? p.value : Math.min(min, p.value);
            return (
              <tr key={run.id}>
                <td>
                  <i className="rc__dot" style={{ background: runColor(i, theme) }} />
                  {run.meta.name}
                </td>
                <td className="rc__tags">{(run.meta.tags ?? []).join(' · ') || '—'}</td>
                <td className="rc__mono">{run.stepCount}</td>
                <td className="rc__mono">{last === null ? '—' : last.toFixed(4)}</td>
                <td className="rc__mono">{min === null ? '—' : min.toFixed(4)}</td>
                <td>
                  <IconButton label="删除该 run" size="sm" onClick={() => runRegistry.remove(run.id)}>
                    <Icon name="close" size={13} />
                  </IconButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* config diff (elite) */}
      {mode === 'expert' && runs.some((r) => r.config.length > 0) && (
        <div className="rc__config">
          <h4>配置对照</h4>
          <table className="rc__table rc__table--config">
            <thead>
              <tr>
                <th>超参</th>
                {runs.map((run, i) => (
                  <th key={run.id}>
                    <i className="rc__dot" style={{ background: runColor(i, theme) }} />
                    {run.meta.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {collectConfigKeys(runs).map((label) => (
                <tr key={label}>
                  <td>{label}</td>
                  {runs.map((run) => (
                    <td key={run.id} className="rc__mono">
                      {run.config.find((c) => c.label === label)?.value ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="rc__note">
        run 数据仅保存在当前浏览器会话内存中，不上传、不持久化。对比语义（name/tags/逐列曲线）沿 SwanLab 实验模型（Apache-2.0）。
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ utils */

function collectConfigKeys(runs: StoredRun[]): string[] {
  const seen = new Set<string>();
  for (const run of runs) for (const c of run.config) seen.add(c.label);
  return [...seen];
}

function drawOverlay(
  canvas: HTMLCanvasElement | null,
  runs: StoredRun[],
  key: string,
  theme: 'light' | 'dark',
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 560;
  const h = canvas.clientHeight || 240;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const series = runs.map((run) => run.series[key] ?? []).filter((s) => s.length >= 2);
  if (series.length === 0) return;

  let max = 0.0001;
  let min = 0;
  let maxStep = 1;
  for (const s of series) {
    for (const p of s) {
      max = Math.max(max, p.value);
      min = Math.min(min, p.value);
      maxStep = Math.max(maxStep, p.step);
    }
  }
  const pad = (max - min) * 0.08 || 0.1;
  max += pad;
  min = Math.max(0, min - pad);

  const px = (step: number) => 34 + (step / maxStep) * (w - 44);
  const py = (v: number) => h - 22 - ((v - min) / (max - min)) * (h - 34);

  // axes
  ctx.strokeStyle = theme === 'light' ? 'rgba(15,19,25,0.16)' : 'rgba(233,238,246,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(34, 8);
  ctx.lineTo(34, h - 22);
  ctx.lineTo(w - 10, h - 22);
  ctx.stroke();
  ctx.fillStyle = theme === 'light' ? '#8a929e' : '#6b7480';
  ctx.font = '10px var(--font-mono, monospace)';
  ctx.fillText(max.toFixed(3), 4, 18);
  ctx.fillText(min.toFixed(3), 4, h - 24);

  series.forEach((s, i) => {
    ctx.strokeStyle = runColor(i, theme);
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    s.forEach((p, j) => {
      const x = px(p.step);
      const y = py(p.value);
      if (j === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });
}
