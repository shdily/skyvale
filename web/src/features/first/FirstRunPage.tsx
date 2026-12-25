import { useEffect, useRef, useState } from 'react';
import { navigate } from '@/app/router';
import { Icon, Tag } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { loadMnistLite } from '@/train/mnist';
import { MnistTrainer } from '@/train/mnistTrainer';
import './first.css';

type Phase = 'training' | 'ready' | 'guessed' | 'correcting' | 'corrected';

const CANVAS = 320;
const BRUSH = 20;

/** Preset stroke paths so users on trackpads can also 1-click test digits. */
const SAMPLE_STROKES: Record<number, [number, number][][]> = {
  3: [
    [
      [96, 78],
      [176, 68],
      [218, 96],
      [196, 144],
      [142, 156],
      [212, 178],
      [218, 224],
      [170, 254],
      [92, 240],
    ],
  ],
  7: [
    [
      [88, 78],
      [226, 78],
      [182, 148],
      [136, 254],
    ],
  ],
  8: [
    [
      [162, 68],
      [112, 92],
      [116, 134],
      [166, 158],
      [216, 192],
      [206, 242],
      [152, 258],
      [104, 232],
      [114, 186],
      [164, 154],
      [210, 124],
      [204, 84],
      [162, 68],
    ],
  ],
};

function extractDigit(source: HTMLCanvasElement): { image: Float32Array; thumb: string } | null {
  const ctx = source.getContext('2d');
  if (!ctx) return null;
  const { width, height } = source;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (data[offset] < 120) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0 || maxY < 0) return null;
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  if (w < 8 || h < 8) return null;

  const scale = Math.min(20 / w, 20 / h);
  const dw = Math.max(2, Math.round(w * scale));
  const dh = Math.max(2, Math.round(h * scale));
  const dx = Math.round((28 - dw) / 2);
  const dy = Math.round((28 - dh) / 2);

  const tile = document.createElement('canvas');
  tile.width = 28;
  tile.height = 28;
  const tileCtx = tile.getContext('2d');
  if (!tileCtx) return null;
  tileCtx.fillStyle = '#ffffff';
  tileCtx.fillRect(0, 0, 28, 28);
  tileCtx.imageSmoothingEnabled = true;
  tileCtx.drawImage(source, minX, minY, w, h, dx, dy, dw, dh);

  const pixels = tileCtx.getImageData(0, 0, 28, 28).data;
  const image = new Float32Array(784);
  for (let i = 0; i < 784; i += 1) {
    image[i] = (255 - pixels[i * 4]) / 255;
  }

  const preview = document.createElement('canvas');
  preview.width = 112;
  preview.height = 112;
  const previewCtx = preview.getContext('2d');
  if (previewCtx) {
    previewCtx.fillStyle = '#f6f7f4';
    previewCtx.fillRect(0, 0, 112, 112);
    previewCtx.imageSmoothingEnabled = false;
    previewCtx.drawImage(tile, 0, 0, 112, 112);
  }
  return { image, thumb: preview.toDataURL() };
}

export function FirstRunPage() {
  const boardRef = useRef<HTMLCanvasElement>(null);
  const trainerRef = useRef<MnistTrainer | null>(null);
  const imageRef = useRef<Float32Array | null>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);

  const [phase, setPhase] = useState<Phase>('training');
  const [progress, setProgress] = useState(0);
  const [probs, setProbs] = useState<number[] | null>(null);
  const [before, setBefore] = useState<number[] | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [correctLabel, setCorrectLabel] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [trainingError, setTrainingError] = useState<string | null>(null);

  const resetPad = () => {
    const canvas = boardRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = CANVAS * dpr;
    canvas.height = CANVAS * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CANVAS, CANVAS);
    ctx.strokeStyle = '#111418';
    ctx.lineWidth = BRUSH;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  useEffect(() => {
    resetPad();
    let disposed = false;
    async function warmup() {
      const data = await loadMnistLite();
      if (disposed) return;
      const trainer = new MnistTrainer(data, { lr: 0.002, batch: 32 });
      try {
        const total = 220;
        for (let step = 1; step <= total; step += 1) {
          if (disposed) return;
          trainer.trainStep();
          if (step % 10 === 0) {
            setProgress(step / total);
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          }
        }
        if (disposed) return;
        trainerRef.current = trainer;
        setPhase('ready');
      } finally {
        if (trainerRef.current !== trainer) trainer.dispose();
      }
    }
    void warmup().catch((error: unknown) => {
      if (!disposed) setTrainingError(error instanceof Error ? error.message : '请检查网络后重试');
    });
    return () => {
      disposed = true;
      trainerRef.current?.dispose();
      trainerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const pointerPos = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * CANVAS,
      y: ((event.clientY - rect.top) / rect.height) * CANVAS,
    };
  };

  const predict = () => {
    const board = boardRef.current;
    const trainer = trainerRef.current;
    if (!board || !trainer) return;
    const extracted = extractDigit(board);
    if (!extracted) {
      setThumb(null);
      setProbs(null);
      return;
    }
    imageRef.current = extracted.image;
    setThumb(extracted.thumb);
    setProbs(trainer.predictOne(extracted.image));
    setBefore(null);
    setCorrectLabel(null);
    setPhase('guessed');
  };

  const drawPresetDigit = (digit: number) => {
    if (phase === 'training' || phase === 'correcting') return;
    resetPad();
    const ctx = boardRef.current?.getContext('2d');
    const paths = SAMPLE_STROKES[digit];
    if (!ctx || !paths) return;
    for (const pts of paths) {
      ctx.beginPath();
      pts.forEach(([x, y], idx) => {
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    predict();
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase === 'training' || phase === 'correcting') return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    lastRef.current = pointerPos(event);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = boardRef.current?.getContext('2d');
    if (!ctx) return;
    const point = pointerPos(event);
    const last = lastRef.current ?? point;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    lastRef.current = point;
  };

  const onPointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastRef.current = null;
    predict();
  };

  const teach = async (label: number) => {
    const trainer = trainerRef.current;
    const image = imageRef.current;
    if (!trainer || !image) return;
    setCorrectLabel(label);
    setPhase('correcting');
    setBefore(probs);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    trainer.fineTune(image, label, 6);
    setProbs(trainer.predictOne(image));
    setPhase('corrected');
  };

  const restart = () => {
    resetPad();
    setThumb(null);
    setProbs(null);
    setBefore(null);
    setCorrectLabel(null);
    imageRef.current = null;
    setPhase('ready');
  };

  const top = probs
    ? probs
        .map((probability, digit) => ({ probability, digit }))
        .sort((a, b) => b.probability - a.probability)
        .slice(0, 3)
    : [];

  return (
    <div className="first">
      <TopBar />

      <div className="first__body">
        <section className="first__draw card" aria-label="画板">
          <div className="first__head">
            <div>
              <span className="kicker">60–90 SECONDS · 真实模型</span>
              <h1>画一个数字，教它认出来</h1>
              <p>它会先猜一次；猜错了你告诉它正确答案，立刻看到神经网络的置信度怎么重排。</p>
            </div>
            <Tag tone="quiet">鼠标 / 触屏手绘</Tag>
          </div>

          <div className="first__pad-stage">
            <canvas
              ref={boardRef}
              className={`first__pad ${phase === 'training' ? 'is-disabled' : ''}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
              aria-label="画数字的画板"
            />
            {trainingError ? (
              <div className="first__pad-overlay">
                <strong role="alert">模型预热中断</strong>
                <p className="first__error">{trainingError}</p>
                <button className="btn btn--primary" type="button" onClick={() => {
                  setTrainingError(null);
                  setProgress(0);
                  setAttempt(n => n + 1);
                }}>重新加载</button>
              </div>
            ) : phase === 'training' && (
              <div className="first__pad-overlay" role="status">
                <span className="first__scan-badge">模型预热 · {Math.round(progress * 100)}%</span>
                <strong>正在用 1500 张手写数字预热迷你网络…</strong>
                <div className="first__trainbar" role="progressbar" aria-label="模型预热" aria-valuenow={Math.round(progress * 100)}>
                  <span style={{ width: `${progress * 100}%` }} />
                </div>
              </div>
            )}
          </div>

          <div className="first__pad-foot">
            <div className="first__presets">
              <span>快速试画：</span>
              {[3, 7, 8].map((d) => (
                <button
                  key={d}
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={phase === 'training' || phase === 'correcting'}
                  onClick={() => drawPresetDigit(d)}
                >
                  画「{d}」
                </button>
              ))}
            </div>
            <button type="button" className="btn btn--ghost btn--sm" onClick={restart} disabled={phase === 'training'}>
              清空重画
              <Icon name="reset" size={12} />
            </button>
          </div>
        </section>

        <aside className="first__result card" aria-label="预测与纠错">
          <div className="card__head">
            <span className="card__title">模型的判断</span>
            <Tag tone={phase === 'corrected' ? 'success' : 'quiet'}>
              {trainingError ? '已中断' : phase === 'training' ? '预热中' : phase === 'ready' ? '等待你画' : '实时预测'}
            </Tag>
          </div>

          <div className="first__preview">
            {thumb ? (
              <>
                <img src={thumb} alt="你画的数字（28×28）" className="first__thumb" />
                <div className="first__top">
                  <span>它最像</span>
                  <strong>{top[0]?.digit}</strong>
                  <span className="u-mono">{((top[0]?.probability ?? 0) * 100).toFixed(0)}%</span>
                </div>
              </>
            ) : (
              <div className="first__placeholder">
                <Icon name="spark" size={16} />
                {trainingError ? '重新加载模型后即可试画' : phase === 'training' ? '模型正在学习辨认数字…' : '画完一笔，或点下方「画 3 / 7 / 8」立刻看预测'}
              </div>
            )}
          </div>

          <div className="first__probs">
            {(probs ?? Array.from({ length: 10 }, () => 0)).map((probability, digit) => (
              <div
                key={digit}
                className={`first__prob ${correctLabel === digit ? 'is-correct' : ''} ${
                  top[0]?.digit === digit ? 'is-top' : ''
                }`}
              >
                <span className="first__prob-label">{digit}</span>
                <span className="first__prob-track">
                  <span style={{ width: `${Math.max(probs ? 1 : 0, probability * 100)}%` }} />
                </span>
                <span className="first__prob-value">
                  {probs ? (probability * 100).toFixed(0) : '–'}
                </span>
              </div>
            ))}
          </div>

          {phase === 'guessed' && probs && (
            <div className="first__teach">
              <p>它猜对了吗？如果不对，告诉它正确答案：</p>
              <div className="first__digits">
                {Array.from({ length: 10 }, (_, digit) => (
                  <button key={digit} type="button" onClick={() => teach(digit)}>
                    {digit}
                  </button>
                ))}
              </div>
            </div>
          )}

          {phase === 'correcting' && <p className="first__note">正在用这一张样本微调（6 步 × 4 份）…</p>}

          {phase === 'corrected' && probs && before && (
            <div className="first__compare">
              <p>
                你告诉它这是 <strong>{correctLabel}</strong>。它把这一张的把握从{' '}
                <strong>{(before[correctLabel ?? 0] * 100).toFixed(0)}%</strong> 调到了{' '}
                <strong>{(probs[correctLabel ?? 0] * 100).toFixed(0)}%</strong>。
              </p>
              <p className="first__note">
                注意：只喂一张，它很容易把这一张「背下来」——这就是过拟合的雏形。真实训练要成千上万张
                样本，还要留一部分当验证集，防止它只会背题。
              </p>
              <div className="first__cta">
                <button type="button" className="btn btn--primary btn--sm" onClick={() => navigate('/lab?tab=mnist')}>
                  看它继续学（实验区）
                  <Icon name="arrow-right" size={12} />
                </button>
                <button type="button" className="btn btn--ghost btn--sm" onClick={restart}>
                  再画一个
                </button>
              </div>
            </div>
          )}

          {!probs && phase !== 'training' && (
            <p className="first__note">
              提示：这个迷你模型只训练了几秒，准确率约 85%——它也会犯错，这正是我们要观察的。
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
