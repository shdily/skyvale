import { useMemo, useState } from 'react';
import { useResolvedTheme } from '@/app/useResolvedTheme';
import { useSettings } from '@/app/settings';
import { Tag } from '@/ui/components';
import {
  DEMO_TOKENS,
  HEAD_COUNT,
  HEAD_STORIES,
  SCALE_D,
  attentionWeights,
  rawScores,
  softmax,
  scoreCellColor,
  tokenValue,
  weightOpacity,
} from '@/train/attention';
import './attention.css';

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/* ---------------------------------------------------------------- arcs */

interface Arc {
  i: number;
  j: number;
  weight: number;
  x1: number;
  x2: number;
}

const TOKEN_W = 64;
const TOKEN_GAP = 10;
const PAD_X = 24;
const ARC_AREA_H = 152;
const TOKEN_ROW_Y = ARC_AREA_H + 14;

const tokenCenter = (idx: number): number => PAD_X + idx * (TOKEN_W + TOKEN_GAP) + TOKEN_W / 2;

/* ------------------------------------------------------------ component */

export function AttentionLab() {
  const theme = useResolvedTheme();
  const mode = useSettings((s) => s.mode);

  // Active heads (bertviz semantics: click toggles, double-click isolates).
  const [active, setActive] = useState<Set<number>>(new Set([0, 1, 2, 3]));
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  /** Inspected (query, key) pair for the live-computation panel. */
  const [pair, setPair] = useState<{ i: number; j: number }>({ i: 1, j: 2 });
  /** Head used by the live panel (default: determiner head). */
  const [panelHead, setPanelHead] = useState(1);

  const weightsByHead = useMemo(() => range(HEAD_COUNT).map((h) => attentionWeights(h)), []);
  const activeList = useMemo(() => [...active].sort((a, b) => a - b), [active]);

  /** Mean weight across active heads — what the arcs and heatmap show. */
  const meanWeights = useMemo(() => {
    const n = DEMO_TOKENS.length;
    const sum = range(n).map(() => new Array<number>(n).fill(0));
    if (activeList.length === 0) return sum;
    for (const h of activeList) {
      for (let i = 0; i < n; i += 1) {
        for (let j = 0; j < n; j += 1) sum[i][j] += weightsByHead[h][i][j];
      }
    }
    return sum.map((row) => row.map((v) => v / activeList.length));
  }, [activeList, weightsByHead]);

  const toggleHead = (h: number) => {
    setActive((prev) => {
      const next = new Set(prev);
      if (next.has(h)) next.delete(h);
      else next.add(h);
      return next;
    });
  };

  const isolateHead = (h: number) => {
    setActive(new Set([h]));
    setPanelHead(h);
  };

  // Arcs: every (i→j) with j ≠ i, thickness ∝ mean weight.
  const arcs = useMemo<Arc[]>(() => {
    const out: Arc[] = [];
    for (let i = 0; i < DEMO_TOKENS.length; i += 1) {
      for (let j = 0; j < DEMO_TOKENS.length; j += 1) {
        if (i === j) continue;
        out.push({
          i,
          j,
          weight: meanWeights[i][j],
          x1: tokenCenter(i),
          x2: tokenCenter(j),
        });
      }
    }
    return out;
  }, [meanWeights]);

  const focus = hoverIdx;
  const svgWidth = PAD_X * 2 + DEMO_TOKENS.length * (TOKEN_W + TOKEN_GAP) - TOKEN_GAP;

  /* -------------------------------------------------- live computation */

  const panel = useMemo(() => {
    const { i, j } = pair;
    const raw = rawScores(panelHead)[i];
    const scaled = raw.map((x) => x / Math.sqrt(SCALE_D));
    const w = softmax(scaled);
    return { i, j, raw, scaled, w };
  }, [pair, panelHead]);

  const fmt = (v: number, digits = 2): string => Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(digits);

  return (
    <div className="at">
      <div className="at__main">
        <div className="at__panel">
          <div className="at__panel-head">
            <h2>注意力透视</h2>
            <Tag tone="quiet">三视图范式 · 移植自 bertviz（Apache-2.0）</Tag>
            <span className="at__spacer" />
            <code className="at__formula">softmax(q·kᵀ / √{SCALE_D}) · v</code>
          </div>
          <p className="at__lead">
            句子「{DEMO_TOKENS.join(' ')}」· 悬停任意词，看它把注意力分给了谁；点击热图小格，查看那一步注意力是怎么算出来的。
            <em className="at__lead-note">分数矩阵为教学预置（模拟已训练的头），softmax 与加权求和全部实时计算。</em>
          </p>

          <div className="at__svg-wrap">
            <svg
              viewBox={`0 0 ${svgWidth} ${TOKEN_ROW_Y + 32}`}
              className="at__svg"
              role="img"
              aria-label="注意力弧线图：弧线越高越实，权重越大"
            >
              {/* arcs soaring cleanly above the token row */}
              {arcs.map((arc) => {
                const dimmed = focus !== null && arc.i !== focus;
                const h = 24 + arc.weight * 124;
                const mid = (arc.x1 + arc.x2) / 2;
                return (
                  <path
                    key={`${arc.i}-${arc.j}`}
                    d={`M ${arc.x1} ${TOKEN_ROW_Y - 16} Q ${mid} ${TOKEN_ROW_Y - 16 - h * 1.45}, ${arc.x2} ${TOKEN_ROW_Y - 16}`}
                    className={'at__arc' + (dimmed ? ' is-dim' : '')}
                    style={{ opacity: weightOpacity(arc.weight, activeList.length || 1) }}
                  />
                );
              })}
              {/* weight labels on focus */}
              {focus !== null &&
                DEMO_TOKENS.map((_tok, j) => {
                  if (j === focus) return null;
                  const w = meanWeights[focus][j];
                  if (w < 0.08) return null;
                  const y = TOKEN_ROW_Y - 16 - (24 + w * 124) * 0.78 - 6;
                  const mid = (tokenCenter(focus) + tokenCenter(j)) / 2;
                  return (
                    <text key={`wl-${j}`} x={mid} y={y} className="at__arc-label">
                      {(100 * w).toFixed(0)}%
                    </text>
                  );
                })}
              {/* baseline */}
              <line x1={PAD_X - 8} y1={TOKEN_ROW_Y} x2={svgWidth - PAD_X + 8} y2={TOKEN_ROW_Y} className="at__baseline" />
              {/* tokens */}
              {DEMO_TOKENS.map((tok, i) => (
                <g
                  key={i}
                  className={'at__token' + (focus === i ? ' is-focus' : '')}
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onClick={() => setPair({ i, j: i === 2 ? 1 : 2 })}
                >
                  <rect x={PAD_X + i * (TOKEN_W + TOKEN_GAP)} y={TOKEN_ROW_Y - 16} width={TOKEN_W} height={32} rx={8} />
                  <text x={tokenCenter(i)} y={TOKEN_ROW_Y + 5}>
                    {tok}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          {/* head toggles — click to toggle, double-click to isolate (bertviz). */}
          <div className="at__heads">
            {HEAD_STORIES.map((story, h) => (
              <button
                key={story.id}
                type="button"
                className={'at__head' + (active.has(h) ? ' is-on' : '')}
                title={`${story.label}——${story.story}`}
                onClick={() => toggleHead(h)}
                onDoubleClick={() => isolateHead(h)}
              >
                <strong>{story.label}</strong>
                <span>{story.story}</span>
              </button>
            ))}
            <p className="at__heads-note">
              点击开关头；双击只看一个头。弧线粗细 = 激活头平均权重（透明度编码同 bertviz）。
            </p>
          </div>
        </div>

        <div className="at__row">
          {/* heatmap */}
          <div className="at__panel at__heat">
            <h3>权重热图 <span>行 = 查询词，列 = 被看的词；点击小格看计算过程</span></h3>
            <div className="at__grid">
              <span />
              {DEMO_TOKENS.map((tok, j) => (
                <span key={`h-${j}`} className="at__grid-h">
                  {tok}
                </span>
              ))}
              {DEMO_TOKENS.map((tok, i) => (
                <FragmentRow
                  key={`r-${i}`}
                  i={i}
                  token={tok}
                  weights={meanWeights[i]}
                  theme={theme}
                  showValue={mode === 'expert'}
                  focus={pair}
                  onPick={(j) => {
                    setPair({ i, j });
                    setHoverIdx(null);
                  }}
                />
              ))}
            </div>
          </div>

          {/* live computation */}
          <div className="at__panel at__calc">
            <div className="at__calc-head">
              <h3>这一步怎么算的</h3>
              <div className="at__calc-head-picker">
                {HEAD_STORIES.map((story, h) => (
                  <button
                    key={story.id}
                    type="button"
                    className={'at__chipbtn' + (panelHead === h ? ' is-on' : '')}
                    onClick={() => setPanelHead(h)}
                  >
                    头 {h + 1}
                  </button>
                ))}
              </div>
            </div>
            <p className="at__calc-q">
              <strong>{DEMO_TOKENS[panel.i]}</strong> 看向 <strong>{DEMO_TOKENS[panel.j]}</strong>
              <span className="at__calc-sub">（{HEAD_STORIES[panelHead].label}）</span>
            </p>
            <ol className="at__steps">
              <li>
                <span className="at__step-k">① 点积</span>
                <span className="at__step-v">
                  q·k = {fmt(panel.raw[panel.j])}
                  {mode === 'expert' && (
                    <em>（q={fmt(tokenValue(panel.i)[0])},{fmt(tokenValue(panel.i)[1])} · k 同维）</em>
                  )}
                </span>
              </li>
              <li>
                <span className="at__step-k">② 缩放 ÷√d</span>
                <span className="at__step-v">
                  {fmt(panel.raw[panel.j])} ÷ √{SCALE_D} = {fmt(panel.scaled[panel.j])}
                </span>
              </li>
              <li>
                <span className="at__step-k">③ softmax（和同行 6 个分数竞争）</span>
                <span className="at__step-v">{(100 * panel.w[panel.j]).toFixed(1)}%</span>
              </li>
            </ol>
            {mode === 'expert' && (
              <table className="at__table">
                <thead>
                  <tr>
                    <th>key</th>
                    <th>q·k</th>
                    <th>÷√d</th>
                    <th>softmax→</th>
                  </tr>
                </thead>
                <tbody>
                  {DEMO_TOKENS.map((tok, j) => (
                    <tr key={j} className={j === panel.j ? 'is-pick' : ''}>
                      <td>{tok}</td>
                      <td>{fmt(panel.raw[j])}</td>
                      <td>{fmt(panel.scaled[j])}</td>
                      <td>{(100 * panel.w[j]).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="at__calc-note">
              加权求和：out = Σ w<sub>ij</sub>·v<sub>j</sub>。分数矩阵为教学预置，①②③与求和全部实时计算；
              本页为原理模拟演示，非真实训练。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- heatmap row */

interface FragmentRowProps {
  i: number;
  token: string;
  weights: number[];
  theme: 'light' | 'dark';
  showValue: boolean;
  focus: { i: number; j: number };
  onPick: (j: number) => void;
}

function FragmentRow({ i, token, weights, theme, showValue, focus, onPick }: FragmentRowProps) {
  return (
    <>
      <span className={'at__grid-h' + (focus.i === i ? ' is-pick' : '')}>{token}</span>
      {weights.map((w, j) => (
        <button
          key={j}
          type="button"
          className={'at__cell' + (focus.i === i && focus.j === j ? ' is-pick' : '')}
          style={{ background: scoreCellColor(w * 10, theme) }}
          title={`${token} → ${DEMO_TOKENS[j]}: ${(100 * w).toFixed(1)}%`}
          onClick={() => onPick(j)}
        >
          {showValue ? (100 * w).toFixed(0) : ''}
        </button>
      ))}
    </>
  );
}
