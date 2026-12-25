import { useEffect, useRef, useState } from 'react';
import { Icon, Segmented, Slider, Tag } from '@/ui/components';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { toast } from '@/app/toast';
import { imageToRgba, loadMnistLite, type MnistLite } from '@/train/mnist';
import { MnistTrainer, type DigitPrediction, type MnistMetrics } from '@/train/mnistTrainer';
import { RunTracker } from '@/train/tracker';
import { emitWorldEvent } from '@/world/state/quests';
import { ScriptDialog } from './ScriptDialog';

const COLS = 20;
const CELL = 34;
const ROWS = 15;
const WALL_W = COLS * CELL;
const WALL_H = ROWS * CELL;

function drawChart(canvas: HTMLCanvasElement, history: { loss: number; acc: number }[], theme: 'light' | 'dark') {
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
  const line = (values: number[], color: string, max: number) => {
    ctx.beginPath();
    values.forEach((v, i) => {
      const x = pad + (i / n) * plotW;
      const y = pad + plotH - (Math.min(v, max) / max) * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  };
  line(history.map((p) => p.acc), theme === 'light' ? '#2f6f93' : '#8ec4e8', 1);
  line(history.map((p) => p.loss), theme === 'light' ? '#b46a12' : '#f2b75b', 2.3);
}

export function MnistLab() {
  const theme = useResolvedTheme();
  const [data, setData] = useState<MnistLite | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const trainerRef = useRef<MnistTrainer | null>(null);
  const wallRef = useRef<HTMLCanvasElement>(null);
  const bigRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<HTMLCanvasElement>(null);
  const confusionRef = useRef<HTMLCanvasElement>(null);
  const trackerRef = useRef<RunTracker | null>(null);

  const ensureTracker = (): RunTracker => {
    if (!trackerRef.current) {
      const tracker = new RunTracker({ name: 'mnist-lite', tags: ['mlp-784-128-10'] });
      tracker.define([
        { key: 'loss', label: 'batch loss', section: 'train' },
        { key: 'acc', label: 'batch acc', section: 'train', yRange: [0, 1] },
        { key: 'test_acc', label: 'test acc', section: 'eval', yRange: [0, 1] },
      ]);
      trackerRef.current = tracker;
    }
    return trackerRef.current;
  };

  const chartHistory = () => {
    const tracker = ensureTracker();
    const lossPts = tracker.seriesThrottled('loss', 300);
    const accPts = tracker.seriesThrottled('acc', 300);
    return lossPts.map((point, i) => ({ loss: point.value, acc: accPts[i]?.value ?? 0 }));
  };
  const predsRef = useRef<DigitPrediction[]>([]);
  const runningRef = useRef(false);
  const selectedRef = useRef(0);
  const errorsRef = useRef(false);
  const stepRef = useRef(0);

  const [metrics, setMetrics] = useState<MnistMetrics>({ step: 0, epoch: 1, loss: 0, acc: 0, testAcc: null });
  const [testAcc, setTestAcc] = useState<number | null>(null);
  const [preds, setPreds] = useState<DigitPrediction[]>([]);
  const [selected, setSelected] = useState(0);
  const [running, setRunning] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [lr, setLr] = useState(0.001);
  const [batch, setBatch] = useState(32);
  const [checkpoint, setCheckpoint] = useState<'unknown' | 'none' | 'exists'>('unknown');
  const [busy, setBusy] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);

  /* --------------------------------------------------------------- painting */

  const paintWall = () => {
    const canvas = wallRef.current;
    const dataset = data;
    if (!canvas || !dataset) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = WALL_W * dpr;
    canvas.height = WALL_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = theme === 'light' ? '#f4f5f2' : '#0d1116';
    ctx.fillRect(0, 0, WALL_W, WALL_H);

    const list = errorsRef.current ? predsRef.current.filter((p) => !p.correct) : predsRef.current;
    const off = document.createElement('canvas');
    off.width = 28;
    off.height = 28;
    const offCtx = off.getContext('2d');

    list.slice(0, COLS * ROWS).forEach((prediction, slot) => {
      const index = predsRef.current.indexOf(prediction);
      const col = slot % COLS;
      const row = Math.floor(slot / COLS);
      const x = col * CELL + 3;
      const y = row * CELL + 3;
      if (offCtx) {
        offCtx.putImageData(new ImageData(imageToRgba(dataset.test, index), 28, 28), 0, 0);
        ctx.imageSmoothingEnabled = false;
        // MNIST is white-on-black; invert for a paper-like tile.
        ctx.save();
        ctx.filter = 'invert(1)';
        ctx.drawImage(off, x, y, 28, 28);
        ctx.restore();
      }
      // Before the first optimizer steps every prediction is wrong; showing
      // 300 red boxes at step 0 is noise, not information.
      const markWrong = !prediction.correct && stepRef.current > 0;
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = markWrong
        ? '#d96b57'
        : selectedRef.current === index
          ? '#e6a23c'
          : theme === 'light'
            ? 'rgba(0,0,0,0.12)'
            : 'rgba(255,255,255,0.12)';
      ctx.strokeRect(x - 1.5, y - 1.5, 31, 31);
    });
    if (list.length === 0) {
      ctx.fillStyle = theme === 'light' ? '#6b7480' : '#7d8894';
      ctx.font = '12px ui-monospace, monospace';
      ctx.fillText('没有错分样本（或还没开始训练）', 12, 26);
    }
  };

  const paintBig = () => {
    const canvas = bigRef.current;
    const dataset = data;
    if (!canvas || !dataset) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = 196;
    canvas.width = size;
    canvas.height = size;
    const off = document.createElement('canvas');
    off.width = 28;
    off.height = 28;
    const offCtx = off.getContext('2d');
    if (!offCtx) return;
    offCtx.putImageData(new ImageData(imageToRgba(dataset.test, selectedRef.current), 28, 28), 0, 0);
    ctx.fillStyle = '#f6f7f4';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.filter = 'invert(1)';
    ctx.drawImage(off, 0, 0, size, size);
    ctx.restore();
  };

  const paintConfusion = (confusion: number[][]) => {
    const canvas = confusionRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cell = 18;
    const pad = 16;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = (cell * 10 + pad + 4) * dpr;
    canvas.height = (cell * 10 + pad + 4) * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const max = Math.max(...confusion.flat(), 1);
    for (let r = 0; r < 10; r += 1) {
      for (let c = 0; c < 10; c += 1) {
        const value = confusion[r][c];
        const alpha = value === 0 ? 0.04 : 0.15 + 0.85 * (value / max);
        ctx.fillStyle = r === c ? `rgba(230, 162, 60, ${alpha})` : `rgba(217, 107, 87, ${alpha})`;
        ctx.fillRect(pad + c * cell, pad + r * cell, cell - 1.5, cell - 1.5);
        if (value > 0) {
          ctx.fillStyle = value / max > 0.5 ? '#14181d' : theme === 'light' ? '#3a434e' : '#c9d2dc';
          ctx.font = '8px ui-monospace, monospace';
          ctx.fillText(String(value), pad + c * cell + 4, pad + r * cell + 12);
        }
      }
    }
    ctx.fillStyle = theme === 'light' ? '#6b7480' : '#7d8894';
    ctx.font = '8px ui-monospace, monospace';
    ctx.fillText('预测 →', pad + cell * 10 - 34, 10);
    ctx.save();
    ctx.translate(8, pad + cell * 10);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('真实 ↓', 0, 0);
    ctx.restore();
  };

  const repaintAll = () => {
    paintWall();
    paintBig();
    if (chartRef.current) drawChart(chartRef.current, chartHistory(), theme);
  };

  /* ------------------------------------------------------------- lifecycle */

  useEffect(() => {
    let disposed = false;
    loadMnistLite()
      .then((dataset) => {
        if (disposed) return;
        setData(dataset);
        trainerRef.current = new MnistTrainer(dataset, { lr, batch });
        predsRef.current = trainerRef.current.testPredictions();
        setPreds(predsRef.current);
        setLoading(false);
        repaintAll();
        MnistTrainer.hasCheckpoint()
          .then((exists) => setCheckpoint(exists ? 'exists' : 'none'))
          .catch(() => setCheckpoint('none'));
      })
      .catch((error: unknown) => {
        if (disposed) return;
        setLoadError(error instanceof Error ? error.message : '加载失败');
        setLoading(false);
      });
    return () => {
      disposed = true;
      runningRef.current = false;
      trainerRef.current?.dispose();
      trainerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    repaintAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, errorsOnly, selected]);

  // Canvas refs only exist after loading flips false — repaint on mount.
  useEffect(() => {
    if (!loading && data) {
      repaintAll();
      const trainer = trainerRef.current;
      if (trainer) {
        const { acc, confusion } = trainer.evaluateTest();
        setTestAcc(acc);
        paintConfusion(confusion);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, data]);

  /* --------------------------------------------------------------- actions */

  const toggle = () => {
    const trainer = trainerRef.current;
    if (!trainer) return;
    if (runningRef.current) {
      runningRef.current = false;
      setRunning(false);
      // 一次训练会话结束：把最终步数与测试准确率交给世界挑战判定。
      const finalAcc = trainer.evaluateTest().acc;
      emitWorldEvent({ type: 'train-finished', steps: trainer.step, testAcc: finalAcc });
      return;
    }
    runningRef.current = true;
    setRunning(true);
    const loop = async () => {
      let lastPaint = 0;
      while (runningRef.current) {
        const { metrics: next } = trainer.trainStep();
        stepRef.current = next.step;
        ensureTracker().log({ loss: next.loss, acc: next.acc });
        // 世界层挑战 C01 订阅真实训练流（架构文档 §7.4 单一数据源）。
        emitWorldEvent({
          type: 'train-step',
          step: next.step,
          loss: next.loss,
          acc: next.acc,
          testAcc: null,
        });

        if (next.step % 20 === 0) {
          const { acc: evalAcc, confusion } = trainer.evaluateTest();
          ensureTracker().log({ test_acc: evalAcc });
          emitWorldEvent({
            type: 'train-step',
            step: next.step,
            loss: next.loss,
            acc: next.acc,
            testAcc: evalAcc,
          });
          predsRef.current = trainer.testPredictions();
          setPreds(predsRef.current);
          setTestAcc(evalAcc);
          paintConfusion(confusion);
          paintWall();
          paintBig();
        }

        const now = performance.now();
        if (now - lastPaint > 160) {
          lastPaint = now;
          setMetrics({ ...next, testAcc: null });
          drawChartIfReady();
        }
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      setRunning(false);
    };
    void loop();
  };

  const drawChartIfReady = () => {
    if (chartRef.current) drawChart(chartRef.current, chartHistory(), theme);
  };

  const reset = () => {
    const dataset = data;
    if (!dataset) return;
    runningRef.current = false;
    setRunning(false);
    trainerRef.current?.dispose();
    trainerRef.current = new MnistTrainer(dataset, { lr, batch });
    ensureTracker().reset();
    predsRef.current = trainerRef.current.testPredictions();
    setPreds(predsRef.current);
    stepRef.current = 0;
    setMetrics({ step: 0, epoch: 1, loss: 0, acc: 0, testAcc: null });
    setTestAcc(null);
    repaintAll();
    toast('实验已重置：同一批 1500 张训练图，重新初始化。');
  };

  const save = async () => {
    const trainer = trainerRef.current;
    if (!trainer) return;
    setBusy(true);
    try {
      await trainer.save();
      setCheckpoint('exists');
      toast('MNIST 模型已保存到 IndexedDB。', 'success');
    } catch {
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
        predsRef.current = trainer.testPredictions();
        setPreds(predsRef.current);
        const { acc, confusion } = trainer.evaluateTest();
        setTestAcc(acc);
        paintConfusion(confusion);
        repaintAll();
        toast('已载入 MNIST 检查点（优化器状态重置）。', 'success');
      } else {
        toast('还没有 MNIST 检查点。', 'warning');
      }
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    await trainerRef.current?.clearCheckpoint();
    setCheckpoint('none');
    toast('MNIST 检查点已删除。');
  };

  const onWallClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = wallRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * WALL_W;
    const y = ((event.clientY - rect.top) / rect.height) * WALL_H;
    const slot = Math.floor(y / CELL) * COLS + Math.floor(x / CELL);
    const list = errorsOnly ? predsRef.current.filter((p) => !p.correct) : predsRef.current;
    const target = list[slot];
    if (!target) return;
    const index = predsRef.current.indexOf(target);
    selectedRef.current = index;
    setSelected(index);
    paintWall();
    paintBig();
  };

  const selectedPred = preds[selected] ?? null;
  const wrongCount = preds.filter((prediction) => !prediction.correct).length;

  if (loading) {
    return (
      <div className="lab__body">
        <div className="lab__loading" role="status">
          <span className="dot dot--pulse" style={{ color: 'var(--accent)' }} />
          正在装载 MNIST-lite（1500 张训练 / 300 张测试，约 1.8 MB）…
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="lab__body">
        <div className="lab__loading" role="status">
          <Icon name="alert" size={16} />
          {loadError}。请确认 `public/datasets/mnist-lite.json` 存在。
        </div>
      </div>
    );
  }

  return (
    <div className="lab__body">
      <section className="lab__board card" aria-label="MNIST 样本墙与训练状态">
        <div className="lab__board-head">
          <div>
            <span className="kicker">MNIST-LITE · 1500 TRAIN / 300 TEST</span>
            <h1>手写数字：看它一张张学会</h1>
          </div>
          <div className="lab__board-tools">
            <label className="lab__switch">
              <input
                type="checkbox"
                checked={errorsOnly}
                onChange={(event) => {
                  errorsRef.current = event.target.checked;
                  setErrorsOnly(event.target.checked);
                }}
              />
              只看错分
            </label>
            <Tag tone="quiet">{wrongCount} / {preds.length} 错</Tag>
          </div>
        </div>
        <canvas
          ref={wallRef}
          className="lab__wall-canvas"
          onClick={onWallClick}
          aria-label="测试集样本墙：每格是一张 28×28 手写数字，红框表示预测错误，点击可跟拍"
        />
        <div className="lab__legend">
          <span><i className="lab__ring" /> 红框 = 预测错误</span>
          <span><i className="lab__dot" style={{ background: '#e6a23c' }} /> 黄框 = 当前跟拍</span>
          <span className="lab__legend-note">点击任意一张，右侧跟拍它的 10 类概率</span>
        </div>
        <canvas ref={chartRef} className="lab__chart" aria-label="损失与 batch 准确率曲线" />
      </section>

      <aside className="lab__panel" aria-label="MNIST 训练控制">
        <section className="card">
          <div className="card__head">
            <span className="card__title">实时指标</span>
            <Tag tone={running ? 'accent' : 'quiet'}>{running ? '训练中' : '已暂停'}</Tag>
          </div>
          <div className="lab__metrics">
            <div><span>step</span><strong className="u-mono">{metrics.step}</strong></div>
            <div><span>epoch</span><strong className="u-mono">{metrics.epoch}</strong></div>
            <div><span>batch loss</span><strong className="u-mono">{metrics.loss.toFixed(3)}</strong></div>
            <div><span>batch acc</span><strong className="u-mono">{(metrics.acc * 100).toFixed(0)}%</strong></div>
          </div>
          <div className="lab__testacc">
            <span>测试集准确率</span>
            <strong>{testAcc === null ? '—' : `${(testAcc * 100).toFixed(1)}%`}</strong>
            <span className="lab__testacc-note">每 20 步在 300 张没见过的图上评估</span>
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
            <Slider
              label="学习率"
              value={lr}
              min={0.0002}
              max={0.02}
              step={0.0001}
              scale="log"
              format={(value) => value.toFixed(4)}
              onChange={(value) => {
                setLr(value);
                trainerRef.current?.setLearningRate(value);
              }}
            />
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
                options={[16, 32, 64].map((value) => ({ value: String(value), label: String(value) }))}
              />
            </div>
          </div>
        </section>

        <section className="card mnist__track" aria-label="单样本跟拍">
          <div className="card__head">
            <span className="card__title">单样本跟拍</span>
            <Tag tone="quiet">第 {selected + 1} 张</Tag>
          </div>
          <div className="mnist__track-body">
            <div className="mnist__big-wrap">
              <canvas ref={bigRef} className="mnist__big" aria-label="当前跟拍样本放大图" />
              {selectedPred && (
                <p className="mnist__truth">
                  真实 <strong>{selectedPred.label}</strong> · 预测{' '}
                  <strong style={{ color: selectedPred.correct ? 'var(--accent)' : '#d96b57' }}>
                    {selectedPred.pred}
                  </strong>
                </p>
              )}
            </div>
            <div className="mnist__probs">
              {selectedPred?.probs.map((probability, digit) => (
                <div
                  key={digit}
                  className={`mnist__prob ${digit === selectedPred.pred ? 'is-pred' : ''} ${
                    digit === selectedPred.label ? 'is-true' : ''
                  }`}
                >
                  <span className="mnist__prob-label">{digit}</span>
                  <span className="mnist__prob-track">
                    <span style={{ width: `${Math.round(probability * 100)}%` }} />
                  </span>
                  <span className="mnist__prob-value">{(probability * 100).toFixed(0)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card__head">
            <span className="card__title">混淆矩阵（测试集）</span>
            <Tag tone="quiet">每 20 步更新</Tag>
          </div>
          <div className="mnist__confusion-wrap">
            <canvas ref={confusionRef} className="mnist__confusion" aria-label="10×10 混淆矩阵：对角线是分对的，其他格是分错的" />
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
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={save}>保存</button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={load}>载入</button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={clear}>删除</button>
          </div>
          <p className="lab__note">784→128→10 的 MLP，Adam；每步只更新一小批，和真实训练流程一致。</p>
          <div className="lab__actions">
            <button type="button" className="btn btn--ghost btn--sm" style={{ width: '100%' }} onClick={() => setScriptOpen(true)}>
              导出 PyTorch 脚本
              <Icon name="formula" size={12} />
            </button>
          </div>
        </section>
      </aside>

      <ScriptDialog
        open={scriptOpen}
        onClose={() => setScriptOpen(false)}
        config={{
          dataset: 'mnist',
          hidden: 128,
          lr,
          batch,
          epochs: Math.max(1, Math.round(metrics.epoch)),
        }}
      />
    </div>
  );
}
