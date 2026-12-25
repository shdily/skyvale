import type { ReactNode } from 'react';
import { cx } from '@/shared/utils';
import './param-effect.css';

/**
 * ParamEffect — the "what does this knob actually change" example picture.
 *
 * Every training parameter in the product sits next to one of these. When a
 * learner drags a slider or picks a gear, the picture shows the three regimes
 * (too small / good / too much) as a picture instead of prose. Drawn with the
 * same ka-* step vocabulary as the knowledge-card animations, so it feels like
 * part of the same teaching system.
 */

export type ParamEffectId = 'lr' | 'batch' | 'momentum' | 'noise' | 'hidden' | 'epochs';

const TITLES: Record<ParamEffectId, string> = {
  lr: '学习率 η：步子大小的三种下场',
  batch: 'batch：一步喂多少样本',
  momentum: '动量 β：惯性在山谷里的作用',
  noise: '数据噪声：标注里混了多少错',
  hidden: '隐藏宽度：模型容量',
  epochs: '训练轮数：什么时候该停',
};

function Panel({
  x,
  label,
  tone,
  children,
}: {
  x: number;
  label: string;
  tone: 'dim' | 'good' | 'bad';
  children: ReactNode;
}) {
  const color = tone === 'good' ? 'var(--accent)' : tone === 'bad' ? 'var(--c-danger)' : 'var(--text-3)';
  return (
    <g transform={`translate(${x} 0)`}>
      {children}
      <text x={56} y={70} textAnchor="middle" fontSize={9.5} fill={color}>
        {label}
      </text>
    </g>
  );
}

/* ------------------------------------------------------------------ lr */
function LrArt() {
  return (
    <>
      <Panel x={0} label="太小 · 慢" tone="dim">
        <path d="M16 46 C 40 44, 70 40, 104 32" fill="none" stroke="var(--c-loss)" strokeWidth={1.8} />
      </Panel>
      <Panel x={124} label="合适 · 收敛" tone="good">
        <path d="M16 40 C 34 30, 52 22, 72 20 C 88 18.5, 96 18.4, 104 18.4" fill="none" stroke="var(--c-loss)" strokeWidth={1.8} />
        <circle cx={104} cy={18.4} r={2.6} fill="var(--accent)" className="ka-pulse" />
      </Panel>
      <Panel x={248} label="太大 · 爆炸" tone="bad">
        <path d="M16 44 L28 20 L40 54 L52 16 L64 60 L76 12 L88 64 L100 10" fill="none" stroke="var(--c-danger)" strokeWidth={1.6} />
        <text x={104} y={12} fontSize={9} fill="var(--c-danger)" textAnchor="end" fontFamily="var(--font-mono)">
          NaN
        </text>
      </Panel>
    </>
  );
}

/* --------------------------------------------------------------- batch */
function BatchArt() {
  const trail = (d: string, color: string, dash?: string) => (
    <path d={d} fill="none" stroke={color} strokeWidth={1.6} strokeDasharray={dash} strokeLinecap="round" />
  );
  return (
    <>
      <Panel x={0} label="小 batch · 抖但省" tone="dim">
        <circle cx={60} cy={40} r={26} fill="none" stroke="var(--line)" />
        {trail('M38 22 L52 46 L64 26 L76 44 L86 30 L94 36', 'var(--c-grad)')}
        <circle cx={94} cy={36} r={2.6} fill="var(--c-grad)" />
      </Panel>
      <Panel x={124} label="大 batch · 平滑但贵" tone="good">
        <circle cx={60} cy={40} r={26} fill="none" stroke="var(--line)" />
        {trail('M38 22 C 52 28, 70 36, 94 37', 'var(--accent)')}
        <circle cx={94} cy={37} r={2.6} fill="var(--accent)" className="ka-pulse" />
      </Panel>
      <Panel x={248} label="每步看几条样本" tone="dim">
        <g fill="var(--c-train)" opacity={0.75}>
          <circle cx={34} cy={34} r={3} />
          <circle cx={46} cy={44} r={3} />
          <circle cx={58} cy={32} r={3} />
        </g>
        <g fill="var(--accent)" opacity={0.8}>
          <circle cx={78} cy={36} r={3} />
          <circle cx={90} cy={36} r={3} />
          <circle cx={102} cy={36} r={3} />
        </g>
        <text x={68} y={52} textAnchor="middle" fontSize={9} fill="var(--text-3)">
          蓝 3 条 → 琥珀 128 条
        </text>
      </Panel>
    </>
  );
}

/* ------------------------------------------------------------ momentum */
function MomentumArt() {
  const bowl = 'M10 16 L44 50 L78 16';
  return (
    <>
      <Panel x={0} label="β=0 · 来回撞" tone="dim">
        <path d={bowl} fill="none" stroke="var(--line-strong)" strokeWidth={1.6} />
        <path d="M30 28 L52 46 L64 34 L54 44 L58 42" fill="none" stroke="var(--text-3)" strokeWidth={1.5} />
        <circle cx={58} cy={42} r={3} fill="var(--text-3)" />
      </Panel>
      <Panel x={124} label="β≈0.9 · 滑进去" tone="good">
        <path d={bowl} fill="none" stroke="var(--line-strong)" strokeWidth={1.6} />
        <path d="M28 26 C 40 40, 52 46, 60 47.5" fill="none" stroke="var(--accent)" strokeWidth={1.7} className="ka-flow" />
        <circle cx={60} cy={47.5} r={3.2} fill="var(--accent)" className="ka-pulse" />
      </Panel>
      <Panel x={248} label="β 太大 · 冲过头" tone="bad">
        <path d={bowl} fill="none" stroke="var(--line-strong)" strokeWidth={1.6} />
        <path d="M28 26 C 44 42, 62 48, 72 42" fill="none" stroke="var(--c-danger)" strokeWidth={1.6} />
        <circle cx={72} cy={42} r={3} fill="var(--c-danger)" />
      </Panel>
    </>
  );
}

/* ---------------------------------------------------------------- noise */
function Cloud({ cx0, cy, n, jitter, color, seedShift }: { cx0: number; cy: number; n: number; jitter: number; color: string; seedShift: number }) {
  const dots = [];
  let s = seedShift;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  for (let i = 0; i < n; i += 1) {
    const half = i % 2;
    const t = (i / n) * Math.PI;
    const x = (half === 0 ? Math.cos(t) : 1 - Math.cos(t)) * 16 + cx0 - 8;
    const y = (half === 0 ? Math.sin(t) : 0.4 - Math.sin(t)) * 10 + cy + (rand() - 0.5) * jitter * 34;
    dots.push(<circle key={i} cx={x} cy={y} r={2} fill={color} opacity={0.85} />);
  }
  return <g>{dots}</g>;
}

function NoiseArt() {
  return (
    <>
      <Panel x={0} label="噪声 0 · 分得开" tone="good">
        <Cloud cx0={56} cy={36} n={26} jitter={0.06} color="var(--c-train)" seedShift={7} />
        <Cloud cx0={56} cy={36} n={26} jitter={0.1} color="var(--accent)" seedShift={31} />
      </Panel>
      <Panel x={124} label="噪声 0.15 · 有重叠" tone="dim">
        <Cloud cx0={180} cy={36} n={26} jitter={0.28} color="var(--c-train)" seedShift={11} />
        <Cloud cx0={180} cy={36} n={26} jitter={0.34} color="var(--accent)" seedShift={41} />
      </Panel>
      <Panel x={248} label="噪声 0.4 · 记不住" tone="bad">
        <Cloud cx0={304} cy={36} n={26} jitter={0.62} color="var(--c-train)" seedShift={17} />
        <Cloud cx0={304} cy={36} n={26} jitter={0.66} color="var(--accent)" seedShift={53} />
      </Panel>
    </>
  );
}

/* --------------------------------------------------------------- hidden */
function Net({ x, width, tone }: { x: number; width: number; tone: 'dim' | 'good' | 'bad' }) {
  const shown = width === 2 ? 2 : width === 8 ? 6 : 10;
  const gap = 12;
  const startX = x + 56 - ((shown - 1) * gap) / 2;
  const xs: number[] = [];
  for (let i = 0; i < shown; i += 1) xs.push(startX + i * gap);
  const color = tone === 'good' ? 'var(--accent)' : 'var(--text-3)';
  return (
    <g>
      <circle cx={x + 14} cy={26} r={3.4} fill="var(--c-train)" opacity={0.8} />
      <circle cx={x + 14} cy={42} r={3.4} fill="var(--c-train)" opacity={0.8} />
      {xs.map((cx, i) => (
        <circle
          key={`h${i}`}
          cx={cx}
          cy={34}
          r={3.4}
          fill="var(--surface-2)"
          stroke={tone === 'good' ? 'var(--accent)' : 'var(--text-3)'}
          strokeWidth={1.2}
        />
      ))}
      <circle cx={x + 100} cy={34} r={3.4} fill="var(--c-val)" opacity={0.85} />
      {[26, 42].map((y) => (
        <g key={y} stroke={color} strokeWidth={0.6} opacity={0.5}>
          {xs.map((cx, i) => (
            <line key={i} x1={x + 17} y1={y} x2={cx} y2={34} />
          ))}
        </g>
      ))}
      {xs.map((cx, i) => (
        <line key={`o${i}`} x1={cx} y1={34} x2={x + 97} y2={34} stroke={color} strokeWidth={0.6} opacity={0.5} />
      ))}
    </g>
  );
}

function HiddenArt() {
  return (
    <>
      <Panel x={0} label="2 个 · 学不动" tone="dim">
        <Net x={0} width={2} tone="dim" />
      </Panel>
      <Panel x={124} label="8 个 · 刚刚好" tone="good">
        <Net x={124} width={8} tone="good" />
      </Panel>
      <Panel x={248} label="64 个 · 背答案" tone="bad">
        <Net x={248} width={64} tone="bad" />
      </Panel>
    </>
  );
}

/* --------------------------------------------------------------- epochs */
function EpochsArt() {
  return (
    <>
      <Panel x={0} label="太少 · 欠拟合" tone="dim">
        <path d="M16 44 C 40 40, 70 36, 104 34" fill="none" stroke="var(--c-loss)" strokeWidth={1.7} />
        <path d="M16 52 C 40 50, 70 47, 104 46" fill="none" stroke="var(--c-val)" strokeWidth={1.4} strokeDasharray="2 2" />
      </Panel>
      <Panel x={124} label="刚好 · 拐点前" tone="good">
        <path d="M16 42 C 36 30, 60 22, 80 20 C 92 19, 100 19, 104 19" fill="none" stroke="var(--c-loss)" strokeWidth={1.7} />
        <path d="M16 50 C 36 42, 58 34, 76 30 C 90 27, 98 26, 104 26" fill="none" stroke="var(--c-val)" strokeWidth={1.5} />
        <line x1={88} y1={12} x2={88} y2={56} stroke="var(--accent)" strokeWidth={1} strokeDasharray="2 2" />
        <circle cx={88} cy={30} r={2.6} fill="var(--accent)" className="ka-pulse" />
      </Panel>
      <Panel x={248} label="太多 · 过拟合" tone="bad">
        <path d="M16 42 C 36 30, 60 22, 80 20 C 92 19, 100 19, 104 19" fill="none" stroke="var(--c-loss)" strokeWidth={1.7} />
        <path d="M16 50 C 36 42, 58 34, 72 30 C 86 27, 96 34, 104 44" fill="none" stroke="var(--c-val)" strokeWidth={1.5} />
        <text x={104} y={54} fontSize={8.5} fill="var(--c-danger)" textAnchor="end">
          验证损失抬头
        </text>
      </Panel>
    </>
  );
}

const ARTS: Record<ParamEffectId, () => ReactNode> = {
  lr: LrArt,
  batch: BatchArt,
  momentum: MomentumArt,
  noise: NoiseArt,
  hidden: HiddenArt,
  epochs: EpochsArt,
};

export function ParamEffect({ id, className }: { id: ParamEffectId; className?: string }) {
  const Art = ARTS[id];
  return (
    <figure className={cx('param-effect', className)}>
      <svg className="ka param-effect__art" viewBox="0 0 360 74" role="img" aria-label={TITLES[id]}>
        <title>{TITLES[id]}</title>
        <Art />
      </svg>
      <figcaption className="param-effect__title">{TITLES[id]}</figcaption>
    </figure>
  );
}
