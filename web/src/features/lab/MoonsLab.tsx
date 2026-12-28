import { useEffect, useRef, useState } from 'react';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { toast } from '@/app/toast';
import { Icon, Segmented, Slider, Tag } from '@/ui/components';
import { HelpChip } from '@/ui/components/HelpChip';
import { ParamEffect } from '@/ui/components/ParamEffect';
import type { DatasetPlane } from '@/train/moons';
import { DATASET_LABELS, type DatasetKind } from '@/train/datasets';
import { INPUT_FEATURES, type FeatureKey } from '@/train/features';
import { RunTracker } from '@/train/tracker';
import { Trainer, type SamplePrediction, type TrainMetrics } from '@/train/trainer';
import { ScriptDialog } from './ScriptDialog';
import './lab.css';

const GRID = 64;
const HISTORY = 240;

interface Point {
  loss: number;
  acc: number;
}

/**
 * Real example picture: the actual current dataset, drawn from the same
 * arrays the model trains on. When noise or the dataset changes, this is
 * the "before" photo the learner reasons from.
 */
function paintDatasetPreview(
  canvas: HTMLCanvasElement,
  trainer: Trainer,
  theme: 'light' | 'dark',
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth || 280;
  const height = canvas.clientHeight || 116;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const plane = trainer.plane;
  const toX = (x: number) => ((x - plane.minX) / (plane.maxX - plane.minX)) * width;
  const toY = (y: number) => ((plane.maxY - y) / (plane.maxY - plane.minY)) * height;
  const colors =
    theme === 'light'
      ? ['rgba(47,107,255,0.75)', 'rgba(169,102,15,0.75)']
      : ['rgba(91,140,255,0.8)', 'rgba(232,163,61,0.8)'];
  trainer.dataset.xs.forEach((point, i) => {
    ctx.beginPath();
    ctx.arc(toX(point[0]), toY(point[1]), 1.9, 0, Math.PI * 2);
    ctx.fillStyle = colors[trainer.dataset.labels[i]] ?? colors[0];
    ctx.fill();
  });
}

function paintBoundary(
  canvas: HTMLCanvasElement,
  trainer: Trainer,
  theme: 'light' | 'dark',
  errorsOnly: boolean,
) {
  const plane: DatasetPlane = trainer.plane;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const { probs, size: grid } = trainer.boundary(GRID);

  const off = document.createElement('canvas');
  off.width = grid;
  off.height = grid;
  const offCtx = off.getContext('2d');
  if (!offCtx) return;
  const image = offCtx.createImageData(grid, grid);

  const c0 = theme === 'light' ? [58, 110, 150] : [95, 158, 201];
  const c1 = theme === 'light' ? [196, 116, 28] : [232, 162, 60];
  for (let i = 0; i < grid * grid; i += 1) {
    const p = probs[i];
    const mix = p;
    const base = theme === 'light' ? 246 : 13;
    const r = Math.round(base + (c0[0] * (1 - mix) + c1[0] * mix - base) * 0.55);
    const g = Math.round(base + (c0[1] * (1 - mix) + c1[1] * mix - base) * 0.55);
    const b = Math.round(base + (c0[2] * (1 - mix) + c1[2] * mix - base) * 0.55);
    image.data[i * 4] = r;
    image.data[i * 4 + 1] = g;
    image.data[i * 4 + 2] = b;
    image.data[i * 4 + 3] = theme === 'light' ? 150 : 170;
  }
  offCtx.putImageData(image, 0, 0);
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, size, size);

  // samples
  const toX = (x: number) => ((x - plane.minX) / (plane.maxX - plane.minX)) * size;
  const toY = (y: number) => ((plane.maxY - y) / (plane.maxY - plane.minY)) * size;
  const samples = trainer.predictions();
  samples.forEach((sample, i) => {
    if (errorsOnly && sample.correct) return;
    const [x, y] = trainer.dataset.xs[i];
    const cx = toX(x);
    const cy = toY(y);
    ctx.beginPath();
    ctx.arc(cx, cy, errorsOnly ? 4.5 : 3.4, 0, Math.PI * 2);
    ctx.fillStyle = sample.label === 0 ? (theme === 'light' ? '#2f6f93' : '#8ec4e8') : theme === 'light' ? '#a45c10' : '#f2b75b';
    ctx.fill();
    if (!sample.correct) {
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#d96b57';
      ctx.stroke();
    }
  });
}

function paintHistory(canvas: HTMLCanvasElement, history: Point[], theme: 'light' | 'dark') {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth || 300;
  const height = canvas.clientHeight || 84;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (history.length < 2) return;

  const pad = 6;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;
  const n = Math.max(history.length - 1, 1);

  const drawLine = (values: number[], color: string, minV: number, maxV: number) => {
    ctx.beginPath();
    values.forEach((v, i) => {
      const x = pad + (i / n) * plotW;
      const y = pad + plotH - ((v - minV) / Math.max(maxV - minV, 1e-6)) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  };

  const losses = history.map((point) => point.loss);
  const accs = history.map((point) => point.acc);
  const lossMax = Math.max(...losses, 0.7);
  drawLine(losses, theme === 'light' ? '#b46a12' : '#f2b75b', 0, lossMax);
  drawLine(accs, theme === 'light' ? '#2f6f93' : '#8ec4e8', 0, 1);

  ctx.fillStyle = theme === 'light' ? '#6b7480' : '#7d8894';
  ctx.font = '9px ui-monospace, monospace';
  ctx.fillText('loss', pad, pad + 8);
  ctx.fillText('acc', pad, pad + 20);
}

export function MoonsLab() {
  const theme = useResolvedTheme();
  const trainerRef = useRef<Trainer | null>(null);
  const boardRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const runningRef = useRef(false);
  const trackerRef = useRef<RunTracker | null>(null);
  const metricsRef = useRef<TrainMetrics>({ step: 0, epoch: 1, loss: 0, acc: 0 });
  const samplesRef = useRef<SamplePrediction[]>([]);

  const [metrics, setMetrics] = useState<TrainMetrics>(metricsRef.current);
  const [samples, setSamples] = useState<SamplePrediction[]>([]);
  const [running, setRunning] = useState(false);
  const [lr, setLr] = useState(0.01);
  const [batch, setBatch] = useState(32);
  const [noise, setNoise] = useState(0.12);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [checkpoint, setCheckpoint] = useState<'unknown' | 'none' | 'exists'>('unknown');
  const [busy, setBusy] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [dataset, setDataset] = useState<DatasetKind>('moons');
  const [features, setFeatures] = useState<FeatureKey[]>(['x1', 'x2']);

  const ensureTracker = (): RunTracker => {
    if (!trackerRef.current) {
      const tracker = new RunTracker({ name: 'moons-lab', tags: ['mlp-2-12-12-2'] });
      tracker.define([
        { key: 'loss', label: 'batch loss', section: 'train' },
        { key: 'acc', label: 'batch acc', section: 'train', yRange: [0, 1] },
      ]);
      trackerRef.current = tracker;
    }
    return trackerRef.current;
  };

  const repaint = () => {
    const trainer = trainerRef.current;
    const board = boardRef.current;
    if (!trainer || !board) return;
    paintBoundary(board, trainer, theme, errorsOnly);
    if (previewRef.current) paintDatasetPreview(previewRef.current, trainer, theme);
    const tracker = ensureTracker();
    const lossPts = tracker.seriesThrottled('loss', HISTORY);
    const accPts = tracker.seriesThrottled('acc', HISTORY);
    const history: Point[] = lossPts.map((p, i) => ({ loss: p.value, acc: accPts[i]?.value ?? 0 }));
    if (chartRef.current) paintHistory(chartRef.current, history, theme);
  };

  useEffect(() => {
    const trainer = new Trainer({ lr, batch, noise, dataset, features });
    trainerRef.current = trainer;
    ensureTracker();
    const board = boardRef.current;
    if (board) {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const rect = board.getBoundingClientRect();
      board.width = Math.round(rect.width * ratio);
      board.height = Math.round(rect.width * ratio);
    }
    repaint();
    Trainer.hasCheckpoint().then((exists) => setCheckpoint(exists ? 'exists' : 'none')).catch(() => setCheckpoint('none'));
    return () => {
      runningRef.current = false;
      trainer.dispose();
      trainerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    repaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, errorsOnly]);

  const toggle = () => {
    const trainer = trainerRef.current;
    if (!trainer) return;
    if (runningRef.current) {
      runningRef.current = false;
      setRunning(false);
      return;
    }
    runningRef.current = true;
    setRunning(true);
    const loop = async () => {
      let lastPaint = 0;
      while (runningRef.current) {
        const { metrics: next, samples: batchSamples } = trainer.trainStep();
        metricsRef.current = next;
        samplesRef.current = batchSamples;
        ensureTracker().log({ loss: next.loss, acc: next.acc });
        const now = performance.now();
        if (now - lastPaint > 140) {
          lastPaint = now;
          setMetrics({ ...next });
          setSamples([...batchSamples]);
          repaint();
        }
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      setRunning(false);
    };
    void loop();
  };

  const reset = () => {
    const old = trainerRef.current;
    runningRef.current = false;
    setRunning(false);
    old?.dispose();
    const trainer = new Trainer({ lr, batch, noise, dataset, features });
    trainerRef.current = trainer;
    ensureTracker().reset();
    metricsRef.current = { step: 0, epoch: 1, loss: 0, acc: 0 };
    setMetrics(metricsRef.current);
    setSamples([]);
    repaint();
    toast('实验已重置：同一份数据，重新初始化。');
  };

  const rebuildWithNoise = (value: number) => {
    setNoise(value);
    const old = trainerRef.current;
    runningRef.current = false;
    setRunning(false);
    old?.dispose();
    const trainer = new Trainer({ lr, batch, noise: value, dataset });
    trainerRef.current = trainer;
    ensureTracker().reset();
    metricsRef.current = { step: 0, epoch: 1, loss: 0, acc: 0 };
    setMetrics(metricsRef.current);
    setSamples([]);
    repaint();
  };

  const rebuildWithFeatures = (value: FeatureKey[]) => {
    setFeatures(value);
    const old = trainerRef.current;
    runningRef.current = false;
    setRunning(false);
    old?.dispose();
    const trainer = new Trainer({ lr, batch, noise, dataset, features: value });
    trainerRef.current = trainer;
    ensureTracker().reset();
    metricsRef.current = { step: 0, epoch: 1, loss: 0, acc: 0 };
    setMetrics(metricsRef.current);
    setSamples([]);
    repaint();
  };

  const toggleFeature = (key: FeatureKey) => {
    const next = features.includes(key)
      ? features.filter((item) => item !== key)
      : [...features, key];
    if (next.length === 0) {
      toast('至少保留一个输入特征。');
      return;
    }
    rebuildWithFeatures(next);
  };

  const rebuildWithDataset = (value: DatasetKind) => {
    setDataset(value);
    const old = trainerRef.current;
    runningRef.current = false;
    setRunning(false);
    old?.dispose();
    const trainer = new Trainer({ lr, batch, noise, dataset: value, features });
    trainerRef.current = trainer;
    ensureTracker().reset();
    metricsRef.current = { step: 0, epoch: 1, loss: 0, acc: 0 };
    setMetrics(metricsRef.current);
    setSamples([]);
    repaint();
    toast(`已切换到「${DATASET_LABELS[value]}」数据集，重新训练看边界的差别。`);
  };

  const save = async () => {
    const trainer = trainerRef.current;
    if (!trainer) return;
    setBusy(true);
    try {
      await trainer.save();
      setCheckpoint('exists');
      toast('已保存到浏览器 IndexedDB：刷新页面也还在。', 'success');
    } catch (error) {
      console.error(error);
      toast('保存失败：浏览器可能禁用了 IndexedDB。', 'warning');
    } finally {
      setBusy(false);
    }
  };

  const load = async () => {
    const trainer = trainerRef.current;
    if (!trainer) return;
    setBusy(true);
    try {
      const ok = await trainer.load();
      if (ok) {
        repaint();
        toast('已载入检查点的权重（优化器状态会重置）。', 'success');
      } else {
        toast('没有找到检查点，先训练并保存一次。', 'warning');
      }
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    const trainer = trainerRef.current;
    if (!trainer) return;
    await trainer.clearCheckpoint();
    setCheckpoint('none');
    toast('检查点已删除。');
  };

  const errorCount = samples.filter((sample) => !sample.correct).length;

  return (
    <div className="lab__body">
        <section className="lab__board card" aria-label="决策边界与样本">
          <div className="lab__board-head">
            <div>
              <span className="kicker">DECISION BOUNDARY</span>
              <h1>亲眼看模型「学会」分开两类点</h1>
            </div>
            <div className="lab__board-tools">
              <label className="lab__switch">
                <input
                  type="checkbox"
                  checked={errorsOnly}
                  onChange={(event) => setErrorsOnly(event.target.checked)}
                />
                只看错分
              </label>
              <Tag tone="quiet">{errorCount} / {samples.length} 错</Tag>
            </div>
          </div>
          <canvas ref={boardRef} className="lab__canvas" aria-label="决策边界：背景色表示模型对每个位置的判断，点是训练样本" />
          <div className="lab__legend">
            <span><i className="lab__dot lab__dot--a" /> 类别 A</span>
            <span><i className="lab__dot lab__dot--b" /> 类别 B</span>
            <span><i className="lab__ring" /> 红圈 = 分错</span>
            <span className="lab__legend-note">背景 = 模型此刻的判断区域</span>
          </div>
          <canvas ref={chartRef} className="lab__chart" aria-label="损失与准确率曲线" />
        </section>

        <aside className="lab__panel" aria-label="训练控制与指标">
          <section className="card">
            <div className="card__head">
              <span className="card__title">实时指标</span>
              <Tag tone={running ? 'accent' : 'quiet'}>{running ? '训练中' : '已暂停'}</Tag>
            </div>
            <div className="lab__metrics">
              <div><span>step</span><strong className="u-mono">{metrics.step}</strong></div>
              <div><span>epoch</span><strong className="u-mono">{metrics.epoch}</strong></div>
              <div><span>batch loss</span><strong className="u-mono">{metrics.loss.toFixed(3)}</strong></div>
              <div><span>batch acc</span><strong className="u-mono">{(metrics.acc * 100).toFixed(1)}%</strong></div>
            </div>
            <div className="lab__actions">
              <button type="button" className="btn btn--primary btn--sm" onClick={toggle}>
                {running ? '暂停训练' : metrics.step === 0 ? '开始训练' : '继续训练'}
                <Icon name={running ? 'pause' : 'play'} size={12} />
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={reset}>
                重置
                <Icon name="reset" size={12} />
              </button>
            </div>
          </section>

          <section className="card">
            <div className="card__head">
              <span className="card__title">训练参数</span>
              <Tag tone="quiet">改动即时生效</Tag>
            </div>
            <div className="lab__params">
              <div className="lab__param-row">
                <span>数据集</span>
                <Segmented
                  ariaLabel="数据集"
                  value={dataset}
                  onChange={(value) => rebuildWithDataset(value as DatasetKind)}
                  options={(Object.keys(DATASET_LABELS) as DatasetKind[]).map((kind) => ({
                    value: kind,
                    label: DATASET_LABELS[kind],
                  }))}
                />
              </div>
              <div className="lab__param-row lab__features">
                <span>特征</span>
                <div className="lab__feature-toggles" role="group" aria-label="输入特征">
                  {INPUT_FEATURES.map((feature) => (
                    <button
                      key={feature.key}
                      type="button"
                      title={feature.hint}
                      aria-pressed={features.includes(feature.key)}
                      className={`lab__feature${features.includes(feature.key) ? ' is-on' : ''}`}
                      onClick={() => toggleFeature(feature.key)}
                    >
                      {feature.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="lab__preview-note">
                勾上 X₁²、X₂² 再看圆环数据——线性特征训不动的题，二次特征秒收敛。
                这就是「特征工程」；2.2 章会看到 CNN 如何自动学出它们。
              </p>
              <canvas
                ref={previewRef}
                className="lab__preview"
                aria-label="当前数据集的真实点分布例图"
              />
              <p className="lab__preview-note">
                例图：这就是模型要学的 {DATASET_LABELS[dataset]} 数据。噪声越大，两类点混得越厉害。
              </p>
              <Slider
                label="学习率"
                value={lr}
                min={0.0005}
                max={0.08}
                step={0.0001}
                scale="log"
                format={(value) => value.toFixed(4)}
                onChange={(value) => {
                  setLr(value);
                  trainerRef.current?.setLearningRate(value);
                }}
              />
              <HelpChip conceptId="learning-rate">学习率演示</HelpChip>
              <div className="lab__param-row">
                <span>batch</span>
                <Segmented
                  ariaLabel="批大小"
                  value={String(batch)}
                  onChange={(value) => {
                    const next = Number(value);
                    setBatch(next);
                    trainerRef.current?.setBatch(next);
                  }}
                  options={[8, 16, 32, 64].map((value) => ({ value: String(value), label: String(value) }))}
                />
              </div>
              <ParamEffect id="batch" />
              <Slider
                label="数据噪声"
                value={noise}
                min={0.02}
                max={0.35}
                step={0.01}
                format={(value) => value.toFixed(2)}
                hint="改噪声会重建数据与模型"
                onChange={rebuildWithNoise}
              />
              <HelpChip conceptId="data-quality">数据质量演示</HelpChip>
            </div>
          </section>

          <section className="card">
            <div className="card__head">
              <span className="card__title">检查点</span>
              <Tag tone={checkpoint === 'exists' ? 'success' : 'quiet'}>
                {checkpoint === 'exists' ? '已保存' : checkpoint === 'none' ? '无' : '检查中'}
              </Tag>
            </div>
            <div className="lab__actions lab__actions--three">
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={save}>
                保存
              </button>
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={load}>
                载入
              </button>
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={clear}>
                删除
              </button>
            </div>
            <p className="lab__note">保存在 IndexedDB，只在这台设备；刷新页面不会丢。</p>
          </section>

          <section className="card">
            <div className="card__head">
              <span className="card__title">样本墙</span>
              <Tag tone="quiet">最近一批</Tag>
            </div>
            <div className="lab__wall" aria-label="最近一批样本的预测结果">
              {samples.length === 0 && <p className="lab__note">开始训练后，这里显示每个样本的预测。</p>}
              {samples.map((sample, index) => (
                <span
                  key={index}
                  className={`lab__chip ${sample.correct ? '' : 'is-wrong'}`}
                  style={{
                    background:
                      sample.pred === 0
                        ? 'rgba(95, 158, 201, 0.35)'
                        : 'rgba(230, 162, 60, 0.35)',
                  }}
                  title={`真实 ${sample.label === 0 ? 'A' : 'B'} · 预测 ${sample.pred === 0 ? 'A' : 'B'} · 置信 ${(sample.confidence * 100).toFixed(0)}%`}
                >
                  {(sample.confidence * 100).toFixed(0)}
                </span>
              ))}
            </div>
          </section>

          <p className="lab__note lab__note--foot">
            这是浏览器内真实训练（TensorFlow.js + Adam），不是预计算回放。当前数据集为合成的「双月」二维数据；
            MNIST 手写数字与拖拽管线在下一批接入。
          </p>
        </aside>

      <ScriptDialog
        open={scriptOpen}
        onClose={() => setScriptOpen(false)}
        config={{ dataset: 'moons', hidden: 12, lr, batch, epochs: 60 }}
      />
    </div>
  );
}
