import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { toast } from '@/app/toast';
import {
  configFromState,
  readLabStateFromLocation,
  stateFromConfig,
  writeLabState,
} from '@/app/urlState';
import { DATASET_LABELS, type DatasetKind } from '@/train/datasets';
import { INPUT_FEATURES, type FeatureKey } from '@/train/features';
import {
  TransparencyTrainer,
  type ActivationKey,
  type BatchResult,
  type NnTrainConfig,
} from '@/train/nnTrainer';
import type { Histogram } from '@/train/diagnostics';
import { RunTracker } from '@/train/tracker';
import { runRegistry } from '@/train/runRegistry';
import { RunCompareView } from './RunCompareView';
import { Dialog, Icon, Segmented, Slider, Tag } from '@/ui/components';
import { HelpChip } from '@/ui/components/HelpChip';
import { TextbookPlayer } from '@/features/guide/TextbookPlayer';
import {
  highlightTargets,
  unhighlightTargets,
  type TextbookPage,
} from '@/features/guide/textbook';
import './transparency.css';

const GRID = 64;
const PLAY_INTERVAL = 120;

interface Metrics {
  loss: number;
  acc: number;
  valLoss: number;
  valAcc: number;
  epoch: number;
}

interface UpdateInfo {
  meanRatio: number;
  deadLinks: number;
}

/* --------------------------------------------------------------- painters */

function paintBoard(
  canvas: HTMLCanvasElement,
  trainer: TransparencyTrainer,
  theme: 'light' | 'dark',
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 480;
  const h = canvas.clientHeight || 360;
  if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
  if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 决策边界：64×64 概率网格 → 逐像素混色。
  const probs = trainer.boundary(GRID);
  const off = document.createElement('canvas');
  off.width = GRID;
  off.height = GRID;
  const offCtx = off.getContext('2d');
  if (!offCtx) return;
  const image = offCtx.createImageData(GRID, GRID);
  const c0 = theme === 'light' ? [58, 110, 150] : [95, 158, 201];
  const c1 = theme === 'light' ? [196, 116, 28] : [232, 162, 60];
  for (let i = 0; i < GRID * GRID; i += 1) {
    const p = Math.max(0, Math.min(1, probs[i]));
    const r = Math.round(c0[0] + (c1[0] - c0[0]) * p);
    const g = Math.round(c0[1] + (c1[1] - c0[1]) * p);
    const b = Math.round(c0[2] + (c1[2] - c0[2]) * p);
    const alpha = 46 + Math.round(Math.abs(p - 0.5) * 2 * 150);
    image.data[i * 4] = r;
    image.data[i * 4 + 1] = g;
    image.data[i * 4 + 2] = b;
    image.data[i * 4 + 3] = alpha;
  }
  offCtx.putImageData(image, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, w, h);

  // 样本点：未做特征变换的原始坐标（训练看到的是"描述"，画布展示的是"数据"）。
  const plane = trainer.plane;
  const toX = (x: number) => ((x - plane.minX) / (plane.maxX - plane.minX)) * w;
  const toY = (y: number) => ((plane.maxY - y) / (plane.maxY - plane.minY)) * h;
  const colors = theme === 'light' ? ['#3a6e96', '#c4741c'] : ['#5f9ec9', '#e8a23c'];
  trainer.points.forEach((point, i) => {
    ctx.beginPath();
    ctx.arc(toX(point[0]), toY(point[1]), 2.4, 0, Math.PI * 2);
    ctx.fillStyle = colors[trainer.labels[i]] ?? colors[0];
    ctx.fill();
  });
}

function paintHistogram(canvas: HTMLCanvasElement, hist: Histogram, color: string) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 140;
  const h = canvas.clientHeight || 64;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const maxCount = Math.max(1, ...hist.counts);
  const bw = w / hist.counts.length;
  ctx.fillStyle = color;
  hist.counts.forEach((count, i) => {
    const bh = (count / maxCount) * (h - 10);
    ctx.fillRect(i * bw, h - bh, Math.max(1, bw - 1), bh);
  });
  ctx.fillStyle = 'rgba(128,138,150,0.85)';
  ctx.font = '9px var(--font-mono, monospace)';
  ctx.fillText(formatNum(hist.min), 1, h - 1);
  const maxLabel = formatNum(hist.max);
  ctx.fillText(maxLabel, w - ctx.measureText(maxLabel).width - 1, h - 1);
}

function paintLoss(
  canvas: HTMLCanvasElement,
  tracker: RunTracker,
  keys: [string, string],
  theme: 'light' | 'dark',
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 96;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const s1 = tracker.seriesThrottled(keys[0], 240);
  const s2 = tracker.seriesThrottled(keys[1], 240);
  if (s1.length < 2 && s2.length < 2) return;
  let max = 0.1;
  for (const s of [...s1, ...s2]) max = Math.max(max, s.value);
  max *= 1.1;
  const line = (series: { step: number; value: number }[], color: string) => {
    if (series.length < 2) return;
    ctx.beginPath();
    series.forEach((pt, i) => {
      const x = ((pt.step - series[0].step) / Math.max(1, series[series.length - 1].step - series[0].step)) * (w - 8) + 4;
      const y = h - (pt.value / max) * (h - 8) - 4;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  };
  line(s1, theme === 'light' ? '#a9660f' : '#f2b75b');
  line(s2, theme === 'light' ? '#157a52' : '#3dc38a');
}

/** update:data 比曲线，log10 纵轴 + 1e-3 经验参考线（makemore part3 cell 18）。 */
function paintRatioChart(canvas: HTMLCanvasElement, tracker: RunTracker, theme: 'light' | 'dark') {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 96;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const series = tracker.seriesThrottled('update_data', 240);
  const yOf = (v: number) => {
    const lg = Math.log10(Math.max(1e-6, v));
    const clamped = Math.max(-6, Math.min(0, lg));
    return h - ((clamped + 6) / 6) * (h - 10) - 5;
  };
  // 参考线
  ctx.beginPath();
  ctx.setLineDash([4, 4]);
  ctx.moveTo(0, yOf(1e-3));
  ctx.lineTo(w, yOf(1e-3));
  ctx.strokeStyle = theme === 'light' ? 'rgba(47,107,255,0.55)' : 'rgba(91,140,255,0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = theme === 'light' ? 'rgba(47,107,255,0.9)' : 'rgba(91,140,255,0.9)';
  ctx.font = '9px var(--font-mono, monospace)';
  ctx.fillText('update:data ≈ 1e-3（经验参考）', 4, yOf(1e-3) - 3);
  if (series.length < 2) return;
  ctx.beginPath();
  series.forEach((pt, i) => {
    const x = (i / Math.max(1, series.length - 1)) * (w - 8) + 4;
    const y = yOf(pt.value);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = theme === 'light' ? '#0f8a63' : '#3dc38a';
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function formatNum(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 100 || abs < 0.01) return v.toExponential(1);
  return v.toFixed(abs < 1 ? 3 : 1);
}

/* ------------------------------------------------------------- component */

export function TransparencyLab() {
  const theme = useResolvedTheme();
  const initialConfig = useMemo(() => configFromState(readLabStateFromLocation()), []);
  const trainerRef = useRef<TransparencyTrainer | null>(null);
  if (!trainerRef.current) trainerRef.current = new TransparencyTrainer(initialConfig);
  const trackerRef = useRef<RunTracker | null>(null);
  if (!trackerRef.current) trackerRef.current = new RunTracker({ name: '透明内核实验', tags: ['nn.ts', '两阶段单步'] });

  const [config, setConfig] = useState<NnTrainConfig>(initialConfig);
  const [metrics, setMetrics] = useState<Metrics>({ loss: 0, acc: 0, valLoss: 0, valAcc: 0, epoch: 1 });
  const [lastBatch, setLastBatch] = useState<BatchResult | null>(null);
  const [lastUpdate, setLastUpdate] = useState<UpdateInfo | null>(null);
  const [twoPhase, setTwoPhase] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [, setTick] = useState(0);

  const boardRef = useRef<HTMLCanvasElement>(null);
  const lossRef = useRef<HTMLCanvasElement>(null);
  const actRef = useRef<HTMLCanvasElement>(null);
  const gradRef = useRef<HTMLCanvasElement>(null);
  const ratioRef = useRef<HTMLCanvasElement>(null);

  // 列定义先于数据（SwanLab 语义）。
  useEffect(() => {
    trackerRef.current!.define([
      { key: 'train_loss', label: '训练损失', section: 'train', colors: { light: '#a9660f', dark: '#f2b75b' } },
      { key: 'val_loss', label: '验证损失', section: 'eval', colors: { light: '#157a52', dark: '#3dc38a' } },
      { key: 'acc', label: '训练准确率', section: 'train', yRange: [0, 1] },
      { key: 'grad_data', label: 'grad:data 比', section: 'train' },
      { key: 'update_data', label: 'update:data 比', section: 'train' },
    ]);
  }, []);

  const repaint = useCallback(() => {
    const trainer = trainerRef.current!;
    if (boardRef.current) paintBoard(boardRef.current, trainer, theme);
    if (lossRef.current) paintLoss(lossRef.current, trackerRef.current!, ['train_loss', 'val_loss'], theme);
    if (ratioRef.current) paintRatioChart(ratioRef.current, trackerRef.current!, theme);
    if (actRef.current && lastBatch) paintHistogram(actRef.current, lastBatch.layers[0]?.activations ?? { counts: [], min: 0, max: 0, binCount: 0, count: 0 }, theme === 'light' ? '#a9660f' : '#f2b75b');
    if (gradRef.current && lastBatch) paintHistogram(gradRef.current, lastBatch.layers[0]?.gradients ?? { counts: [], min: 0, max: 0, binCount: 0, count: 0 }, theme === 'light' ? '#2f6bff' : '#5b8cff');
  }, [theme, lastBatch]);

  useEffect(() => {
    repaint();
  }, [repaint, config]);

  /** 阶段 A + B 一起走一步（连续播放用），记录指标并落 RunTracker。 */
  const fullStep = useCallback(() => {
    const trainer = trainerRef.current!;
    const gradients = trainer.stepGradients();
    const apply = trainer.applyGradients();
    const val = trainer.evaluateVal();
    setLastBatch(gradients);
    setLastUpdate({ meanRatio: apply.meanUpdateRatio, deadLinks: apply.deadLinks });
    setMetrics({
      loss: gradients.loss,
      acc: gradients.acc,
      valLoss: val.loss,
      valAcc: val.acc,
      epoch: Math.floor((trainer.step * trainer.config.batch) / trainer.trainIdx.length) + 1,
    });
    trackerRef.current!.log({
      train_loss: gradients.loss,
      val_loss: val.loss,
      acc: gradients.acc,
      grad_data: trainer.gradDataMean(),
      update_data: apply.meanUpdateRatio,
    });
    setTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(fullStep, PLAY_INTERVAL);
    return () => window.clearInterval(id);
  }, [playing, fullStep]);

  useEffect(() => {
    writeLabState(stateFromConfig(config));
  }, [config]);

  const resetAll = useCallback(
    (patch: Partial<NnTrainConfig>) => {
      const trainer = trainerRef.current!;
      trainer.reset(patch);
      trackerRef.current!.reset();
      setLastBatch(null);
      setLastUpdate(null);
      setMetrics({ loss: 0, acc: 0, valLoss: 0, valAcc: 0, epoch: 1 });
      setConfig({ ...trainer.config });
      setTick((t) => t + 1);
    },
    [],
  );

  useEffect(() => {
    const restoreLink = () => {
      const [path, query] = window.location.hash.split('?');
      if (!path.startsWith('#exp=') && (path !== '#/lab' || new URLSearchParams(query).get('tab') !== 'transparent')) return;
      const next = readLabStateFromLocation();
      if (JSON.stringify(next) === JSON.stringify(stateFromConfig(trainerRef.current!.config))) return;
      setPlaying(false);
      resetAll(configFromState(next));
    };
    window.addEventListener('hashchange', restoreLink);
    return () => window.removeEventListener('hashchange', restoreLink);
  }, [resetAll]);

  // phaseStep 里要读「阶段 A 的结果」，用 ref 避免闭包过期。
  const lastBatchRef = useRef<BatchResult | null>(null);
  useEffect(() => {
    lastBatchRef.current = lastBatch;
  }, [lastBatch]);

  /** 两阶段单步：一次点击只走一个相位。 */
  const phaseStep = useCallback(() => {
    const trainer = trainerRef.current!;
    if (trainer.phase === 'apply') {
      const apply = trainer.applyGradients();
      const train = trainer.evaluateTrain();
      const val = trainer.evaluateVal();
      setLastUpdate({ meanRatio: apply.meanUpdateRatio, deadLinks: apply.deadLinks });
      setMetrics((m) => ({ ...m, valLoss: val.loss, valAcc: val.acc, epoch: Math.floor((trainer.step * trainer.config.batch) / trainer.trainIdx.length) + 1 }));
      trackerRef.current!.log({
        train_loss: lastBatchRef.current?.loss ?? train.loss,
        val_loss: val.loss,
        acc: lastBatchRef.current?.acc ?? train.acc,
        grad_data: trainer.gradDataMean(),
        update_data: apply.meanUpdateRatio,
      });
    } else {
      const gradients = trainer.stepGradients();
      setLastBatch(gradients);
    }
    setTick((t) => t + 1);
  }, []);

  const toggleFeature = (key: FeatureKey) => {
    const has = config.features.includes(key);
    if (has && config.features.length === 1) {
      toast('至少保留一个输入特征');
      return;
    }
    const next = has ? config.features.filter((f) => f !== key) : [...config.features, key];
    resetAll({ features: next });
  };

  const trainer = trainerRef.current;
  const phaseLabel = trainer.phase === 'gradients' ? '阶段 A · 算梯度' : '阶段 B · 应用梯度';

  const textbookPages: TextbookPage[] = useMemo(
    () => [
      {
        id: 'welcome',
        title: '这里是「透明内核」',
        content:
          '这一页的每个数字都来自同一份手写反向传播代码：没有任何黑盒。\n\n网络只有几十个参数，你可以看着每一个权重、每一条梯度怎么变化。',
        on: () => highlightTargets('[data-guide="board"]'),
        out: () => unhighlightTargets('[data-guide="board"]'),
      },
      {
        id: 'twophase',
        title: '两阶段单步：梯度先显形',
        content:
          '打开「两阶段单步」后，单步按钮被拆成两半：第一次点击算出梯度（权重不动），第二次点击才把梯度应用上去。\n\n这把反向传播这个黑盒拆成了「梯度是什么」和「权重怎么变」两道题。',
        on: () => highlightTargets('[data-guide="transport"]'),
        out: () => unhighlightTargets('[data-guide="transport"]'),
      },
      {
        id: 'boundary',
        title: '决策边界：模型眼里的世界',
        content:
          '彩色背景是模型对每个位置「属于橙色类」的概率。训练就是让这片颜色越来越贴合两团数据。\n\n改一个参数，边界立刻变化——先改，再看变化，最后问为什么。',
        on: () => highlightTargets('[data-guide="canvas"]'),
        out: () => unhighlightTargets('[data-guide="canvas"]'),
      },
      {
        id: 'diag',
        title: '训练诊断四件套',
        content:
          '训练好坏不靠猜：激活直方图（饱和/死区）、梯度直方图（爆/消失）、grad:data 比与 update:data 比。\n\nupdate:data 比值贴着 1e-3 参考线附近，通常说明学习率量级合适——这是经验值，不是标准答案。',
        on: () => highlightTargets('[data-guide="diag"]'),
        out: () => unhighlightTargets('[data-guide="diag"]'),
      },
      {
        id: 'features',
        title: '特征工程：换一种描述',
        content:
          '圆环数据只用 X₁、X₂ 永远训不动；勾上 X₁²、X₂² 秒收敛——模型没变，是输入的「描述」变了。\n\nCNN 的意义就是自动学出这些特征，这正是 2.2 章要讲的事。',
        on: () => highlightTargets('[data-guide="features"]'),
        out: () => unhighlightTargets('[data-guide="features"]'),
        complete: () => trainerRef.current!.step > 0,
      },
    ],
    [],
  );

  return (
    <div className="xt">
      <div className="xt__main">
        <div className="xt__board" data-guide="board">
          <div className="xt__board-head">
            <h2>决策边界</h2>
            <Tag tone="quiet">透明内核 · 单节点输出（教学简化）</Tag>
            <button type="button" className="xt__guide-btn" onClick={() => setGuideOpen((v) => !v)}>
              {guideOpen ? '关闭引导' : '分步引导'}
            </button>
          </div>
          <HelpChip conceptId="neural-net-backprop">反向传播演示</HelpChip>
          <div className="xt__canvas-wrap" data-guide="canvas">
            <canvas ref={boardRef} className="xt__canvas" aria-label="决策边界与样本点画布" />
            {guideOpen && <TextbookPlayer pages={textbookPages} onClose={() => setGuideOpen(false)} />}
          </div>
          <div className="xt__transport" data-guide="transport">
            <button type="button" className="xt__btn" onClick={() => setPlaying((v) => !v)}>
              <Icon name={playing ? 'pause' : 'play'} size={13} />
              {playing ? '暂停' : '播放'}
            </button>
            <button type="button" className="xt__btn" onClick={twoPhase ? phaseStep : fullStep}>
              单步
            </button>
            <button
              type="button"
              className="xt__btn"
              onClick={() => {
                setPlaying(false);
                resetAll({ seed: config.seed });
              }}
            >
              <Icon name="reset" size={13} />
              重置
            </button>
            <button
              type="button"
              className="xt__btn"
              title="把当前曲线与配置快照存为一个 run，供对比视图使用"
              onClick={() => {
                const saved = runRegistry.save(trackerRef.current!, [
                  { label: '数据集', value: DATASET_LABELS[config.dataset] },
                  { label: '学习率', value: config.lr.toExponential(1) },
                  { label: '批大小', value: String(config.batch) },
                  { label: 'L2 正则', value: config.regRate.toFixed(3) },
                  { label: '隐藏层', value: config.hidden.join('·') },
                  { label: '激活', value: config.activation },
                  { label: '特征', value: config.features.join('+') },
                ]);
                toast(saved ? `已保存 ${saved.meta.name}` : '还没有训练数据，先跑几步再保存');
                if (saved) setCompareOpen(true);
              }}
            >
              存为 run
            </button>
            <button type="button" className="xt__btn" onClick={() => setCompareOpen(true)}>
              对比
            </button>
            <label className="xt__switch">
              <input
                type="checkbox"
                checked={twoPhase}
                onChange={(e) => {
                  setTwoPhase(e.target.checked);
                  if (e.target.checked) setPlaying(false);
                }}
              />
              两阶段单步
            </label>
            <span className={'xt__phase' + (twoPhase ? ' is-on' : '')}>
              {twoPhase ? phaseLabel : '连续模式'}
            </span>
            <span className="xt__readout">
              step {trainer.step} · epoch {metrics.epoch}
            </span>
          </div>
          {twoPhase && (
            <p className="xt__phase-note">
              {trainer.phase === 'gradients'
                ? '下一步将取一批样本做前向 + 反向传播：梯度累计显形，权重不动。'
                : '梯度已就绪：下一步按学习率把累计梯度应用到全部权重。'}
            </p>
          )}
        </div>

        <div className="xt__charts" data-guide="diag">
          <div className="xt__panel">
            <div className="xt__panel-head">
              <h3>损失曲线</h3>
              <span className="xt__legend">
                <i style={{ background: 'var(--c-loss)' }} /> 训练
                <i style={{ background: 'var(--c-val)' }} /> 验证
              </span>
            </div>
            <canvas ref={lossRef} className="xt__chart" aria-label="训练与验证损失曲线" />
          </div>
          <div className="xt__panel">
            <div className="xt__panel-head">
              <h3>诊断四件套</h3>
            </div>
            <HelpChip conceptId="diagnosis">训练诊断演示</HelpChip>
            <div className="xt__diag">
              <figure>
                <canvas ref={actRef} className="xt__hist" aria-label="第一隐藏层激活值直方图" />
                <figcaption>
                  ① 激活直方图
                  {lastBatch && (
                    <em className={lastBatch.layers[0]?.saturation > 0.3 ? 'is-warn' : ''}>
                      危险区 {(100 * (lastBatch.layers[0]?.saturation ?? 0)).toFixed(0)}%
                    </em>
                  )}
                </figcaption>
              </figure>
              <figure>
                <canvas ref={gradRef} className="xt__hist" aria-label="第一隐藏层梯度直方图" />
                <figcaption>② 梯度直方图</figcaption>
              </figure>
              <div className="xt__ratios">
                <div>
                  <span>③ grad:data（全网）</span>
                  <strong>{trainer.gradDataMean().toExponential(2)}</strong>
                </div>
                <div>
                  <span>④ update:data（全网）</span>
                  <strong>{lastUpdate ? lastUpdate.meanRatio.toExponential(2) : '—'}</strong>
                </div>
              </div>
              <canvas ref={ratioRef} className="xt__chart" aria-label="update:data 比值曲线与 1e-3 参考线" />
              <p className="xt__diag-note">
                死链路 {trainer.deadLinkCount} 条（L1 正则把权重压过零即剪枝）；本页为原理模拟演示，非真实训练。
              </p>
            </div>
          </div>
        </div>
      </div>

      <aside className="xt__side">
        <section className="xt__panel" data-guide="features">
          <h3>特征输入</h3>
          <div className="xt__chips">
            {INPUT_FEATURES.map((feature) => (
              <button
                key={feature.key}
                type="button"
                className={'xt__chip' + (config.features.includes(feature.key) ? ' is-on' : '')}
                title={feature.hint}
                onClick={() => toggleFeature(feature.key)}
              >
                {feature.label}
              </button>
            ))}
          </div>
        </section>

        <section className="xt__panel">
          <h3>数据</h3>
          <Segmented
            ariaLabel="数据集"
            full
            value={config.dataset}
            options={(Object.keys(DATASET_LABELS) as DatasetKind[]).map((k) => ({
              value: k,
              label: DATASET_LABELS[k],
            }))}
            onChange={(d) => resetAll({ dataset: d })}
          />
          <Slider
            label="噪声"
            value={config.noise}
            min={0}
            max={0.5}
            step={0.01}
            format={(v) => v.toFixed(2)}
            onChange={(n) => setConfig((c) => ({ ...c, noise: n }))}
            onCommit={(n) => resetAll({ noise: n })}
          />
        </section>

        <section className="xt__panel">
          <h3>结构与激活（改动即重置）</h3>
          <Segmented
            ariaLabel="隐藏层结构"
            full
            value={config.hidden.join('·')}
            options={[
              { value: '8·8', label: '8·8' },
              { value: '8', label: '8' },
              { value: '4·4', label: '4·4' },
            ]}
            onChange={(v) => resetAll({ hidden: v.split('·').map(Number) })}
          />
          <Segmented
            ariaLabel="激活函数"
            full
            value={config.activation}
            options={[
              { value: 'tanh', label: 'tanh' },
              { value: 'relu', label: 'ReLU' },
              { value: 'sigmoid', label: 'sigmoid' },
            ]}
            onChange={(a) => resetAll({ activation: a as ActivationKey })}
          />
        </section>

        <section className="xt__panel">
          <h3>超参（可实时调整）</h3>
          <Slider
            label="学习率"
            value={config.lr}
            min={0.001}
            max={3}
            step={0.001}
            scale="log"
            format={(v) => v.toExponential(1)}
            onChange={(l) => {
              trainer.config.lr = l;
              setConfig((c) => ({ ...c, lr: l }));
            }}
          />
          <Slider
            label="L2 正则率"
            value={config.regRate}
            min={0}
            max={0.2}
            step={0.005}
            format={(v) => v.toFixed(3)}
            onChange={(r) => {
              trainer.config.regRate = r;
              setConfig((c) => ({ ...c, regRate: r }));
            }}
          />
          <Slider
            label="批大小"
            value={config.batch}
            min={1}
            max={60}
            step={1}
            format={(v) => String(v)}
            onChange={(b) => {
              trainer.config.batch = b;
              setConfig((c) => ({ ...c, batch: b }));
            }}
          />
          <p className="xt__hint">
            档位思路来自 playground：学习率按对数尺度调整（当前 {config.lr.toExponential(1)}）。
          </p>
        </section>

        <section className="xt__panel">
          <h3>实时指标</h3>
          <div className="xt__stats">
            <div>
              <span>train loss</span>
              <strong>{metrics.loss.toFixed(4)}</strong>
            </div>
            <div>
              <span>val loss</span>
              <strong>{metrics.valLoss.toFixed(4)}</strong>
            </div>
            <div>
              <span>batch acc</span>
              <strong>{(metrics.acc * 100).toFixed(1)}%</strong>
            </div>
            <div>
              <span>val acc</span>
              <strong>{(metrics.valAcc * 100).toFixed(1)}%</strong>
            </div>
          </div>
        </section>
      </aside>

      <Dialog
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title="多 run 对比"
        eyebrow="实验记录"
        wide
      >
        <RunCompareView />
      </Dialog>
    </div>
  );
}
