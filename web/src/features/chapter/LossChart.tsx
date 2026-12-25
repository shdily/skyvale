import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bookmark } from '@/shared/types';
import type { SimSample } from '@/scene3d/scenes/lossTerrain/simulation';
import { formatNumber } from '@/shared/utils';

interface LossChartProps {
  samples: SimSample[];
  currentStep: number;
  totalSteps: number;
  bookmarks: Bookmark[];
  onHoverStep: (step: number | null) => void;
  onSeekStep: (step: number) => void;
}

const HEIGHT = 78;
const PAD = { left: 6, right: 38, top: 10, bottom: 14 };

export function LossChart({
  samples,
  currentStep,
  totalSteps,
  bookmarks,
  onHoverStep,
  onSeekStep,
}: LossChartProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoverStep, setHoverStep] = useState<number | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver((entries) => {
      setWidth(entries[0].contentRect.width);
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const yMax = useMemo(() => {
    const activeTerrain = samples[Math.min(currentStep, samples.length - 1)]?.terrain;
    let max = 10;
    for (const sample of samples) {
      if (sample.terrain === activeTerrain && Number.isFinite(sample.loss)) {
        max = Math.max(max, sample.loss);
      }
    }
    return Math.min(180, max * 1.08);
  }, [samples, currentStep]);

  const innerWidth = Math.max(1, width - PAD.left - PAD.right);
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const xOf = (step: number) => PAD.left + (step / totalSteps) * innerWidth;
  const yOf = (loss: number) => PAD.top + (1 - Math.min(1, loss / yMax)) * innerHeight;

  const { linePath, areaPath, lastPoint } = useMemo(() => {
    let line = '';
    let area = '';
    let segmentOpen = false;
    let firstX = 0;
    let last: { x: number; y: number; loss: number } | null = null;

    for (let i = 0; i <= Math.min(currentStep, samples.length - 1); i += 1) {
      const sample = samples[i];
      if (!Number.isFinite(sample.loss)) {
        segmentOpen = false;
        continue;
      }
      const x = xOf(i);
      const y = yOf(sample.loss);
      if (!segmentOpen) {
        line += `M${x.toFixed(2)},${y.toFixed(2)}`;
        if (!area) {
          area += `M${x.toFixed(2)},${(HEIGHT - PAD.bottom).toFixed(2)}L${x.toFixed(2)},${y.toFixed(2)}`;
        } else {
          area += `L${x.toFixed(2)},${(HEIGHT - PAD.bottom).toFixed(2)}L${x.toFixed(2)},${y.toFixed(2)}`;
        }
        firstX = x;
        segmentOpen = true;
      } else {
        line += `L${x.toFixed(2)},${y.toFixed(2)}`;
        area += `L${x.toFixed(2)},${y.toFixed(2)}`;
      }
      last = { x, y, loss: sample.loss };
    }

    if (segmentOpen) {
      area += `L${xOf(Math.min(currentStep, samples.length - 1)).toFixed(2)},${(HEIGHT - PAD.bottom).toFixed(2)}L${firstX.toFixed(2)},${(HEIGHT - PAD.bottom).toFixed(2)}Z`;
    }

    return { linePath: line, areaPath: area, lastPoint: last };
  }, [samples, currentStep, totalSteps, width, yMax]);

  const hoverSample =
    hoverStep !== null ? samples[Math.min(hoverStep, samples.length - 1)] : null;
  const hoverX = hoverStep !== null ? xOf(hoverStep) : 0;
  const hoverY = hoverSample && Number.isFinite(hoverSample.loss) ? yOf(hoverSample.loss) : null;

  const stepFromClientX = (clientX: number): number => {
    const rect = hostRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const x = clientX - rect.left;
    const ratio = (x - PAD.left) / innerWidth;
    const step = Math.round(ratio * totalSteps);
    return Math.max(0, Math.min(currentStep, step));
  };

  return (
    <div className="loss-chart" ref={hostRef}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label="损失曲线。悬停可查看任意历史 step。"
          onPointerMove={(event) => {
            const step = stepFromClientX(event.clientX);
            setHoverStep(step);
            onHoverStep(step);
          }}
          onPointerLeave={() => {
            setHoverStep(null);
            onHoverStep(null);
          }}
          onClick={() => {
            if (hoverStep !== null) onSeekStep(hoverStep);
          }}
        >
          {[0, 0.5, 1].map((ratio) => (
            <line
              key={ratio}
              x1={PAD.left}
              x2={width - PAD.right + 4}
              y1={PAD.top + ratio * innerHeight}
              y2={PAD.top + ratio * innerHeight}
              stroke="var(--line)"
              strokeWidth={1}
              strokeDasharray={ratio === 1 ? '0' : '2 4'}
            />
          ))}

          {areaPath && <path d={areaPath} fill="var(--c-loss)" opacity={0.13} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--c-loss)"
              strokeWidth={2.1}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {lastPoint && (
            <>
              <line
                x1={lastPoint.x}
                x2={lastPoint.x}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
                stroke="var(--accent-line)"
                strokeWidth={1}
                strokeDasharray="2 3"
              />
              <circle cx={lastPoint.x} cy={lastPoint.y} r={3} fill="var(--accent)" />
            </>
          )}

          {bookmarks
            .filter((bookmark) => bookmark.step <= currentStep)
            .map((bookmark, index) => {
              const x = xOf(bookmark.step);
              const color =
                bookmark.kind === 'nan'
                  ? 'var(--c-danger)'
                  : bookmark.kind === 'manual'
                    ? 'var(--text-3)'
                    : 'var(--accent)';
              return (
                <g
                  key={`${bookmark.kind}-${bookmark.step}-${index}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSeekStep(bookmark.step);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <title>{bookmark.note ?? bookmark.kind}</title>
                  <rect
                    x={x - 3}
                    y={3}
                    width={6}
                    height={6}
                    transform={`rotate(45 ${x} 6)`}
                    fill={color}
                  />
                </g>
              );
            })}

          {hoverStep !== null && (
            <>
              <line
                x1={hoverX}
                x2={hoverX}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
                stroke="var(--line-strong)"
                strokeWidth={1}
              />
              {hoverY !== null && (
                <circle cx={hoverX} cy={hoverY} r={3.4} fill="var(--text)" stroke="var(--accent)" strokeWidth={1.5} />
              )}
            </>
          )}

          <text x={PAD.left} y={9} fill="var(--text-3)" fontSize={9} letterSpacing={0.6}>
            损失
          </text>
          <text
            x={width - 4}
            y={PAD.top + 4}
            fill="var(--text-3)"
            fontSize={9}
            textAnchor="end"
            fontFamily="var(--font-mono)"
          >
            {formatNumber(yMax, 0)}
          </text>
          <text
            x={width - 4}
            y={HEIGHT - PAD.bottom}
            fill="var(--text-3)"
            fontSize={9}
            textAnchor="end"
            fontFamily="var(--font-mono)"
          >
            0
          </text>
          <text
            x={width - 4}
            y={HEIGHT - 2}
            fill="var(--text-3)"
            fontSize={9}
            textAnchor="end"
            fontFamily="var(--font-mono)"
          >
            step
          </text>
        </svg>
      )}

      {hoverStep !== null && hoverSample && (
        <div
          className="loss-chart__tip"
          style={{
            left: Math.min(width - 128, Math.max(8, hoverX + 8)),
          }}
        >
          <span className="u-mono">step {hoverStep}</span>
          <span className="u-mono" style={{ color: 'var(--c-loss)' }}>
            loss {Number.isFinite(hoverSample.loss) ? formatNumber(hoverSample.loss, 2) : 'NaN'}
          </span>
          <span className="u-mono" style={{ color: 'var(--text-3)' }}>
            lr {hoverSample.lr.toFixed(3)}
          </span>
        </div>
      )}
    </div>
  );
}
