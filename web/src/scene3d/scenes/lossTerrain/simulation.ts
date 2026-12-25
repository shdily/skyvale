import type { Bookmark, TerrainKind } from '@/shared/types';
import { TERRAINS, type TerrainProfile } from './terrain';

export const STEPS_PER_SECOND = 4;
export const CHAPTER_DURATION = 72;
export const TOTAL_STEPS = CHAPTER_DURATION * STEPS_PER_SECOND;

export type RunStatus = 'ok' | 'oscillating' | 'diverged';

export interface SimSample {
  step: number;
  t: number;
  x: number;
  y: number;
  loss: number;
  gradNorm: number;
  lr: number;
  terrain: TerrainKind;
  status: RunStatus;
}

export interface RunResult {
  samples: SimSample[];
  bookmarks: Bookmark[];
  divergedAt: number | null;
  terrain: TerrainKind;
  guided: boolean;
}

interface ScriptPoint {
  t: number;
  lr: number;
  terrain?: TerrainKind;
  reset?: boolean;
  mark?: boolean;
  note?: string;
}

/**
 * Chapter 1.3 storyboard, aligned with the design doc §11.4 script.
 * Each segment starts from the same hillside so the effect of one variable is
 * legible. Values are tuned for the normalised teaching surface; they are NOT
 * presented as recommended learning rates for real networks.
 */
const SCRIPT: ScriptPoint[] = [
  { t: 0, lr: 0.01, reset: true },
  { t: 12, lr: 0.0015, reset: true, mark: true, note: '步子调得很小' },
  { t: 20, lr: 0.86, reset: true, mark: true, note: '步子明显过大' },
  { t: 28, lr: 1.05, reset: true, mark: true, note: '步子再大一点' },
  { t: 34, lr: 0.35, reset: true, mark: true, note: '换回合适的步子' },
  { t: 36, lr: 0.24 },
  { t: 38, lr: 0.16 },
  { t: 40, lr: 0.1 },
  { t: 42, lr: 0.06 },
  { t: 50, lr: 0.24, terrain: 'canyon', reset: true, mark: true, note: '换到峡谷地形' },
  { t: 60, lr: 0.06, mark: true, note: '把步子收小' },
];

/** The plotted trace starts again when the guided experiment restarts. */
export function traceStartAt(t: number): number {
  let start = 0;
  for (const point of SCRIPT) {
    if (point.t > t) break;
    if (point.reset) start = point.t;
  }
  return start;
}

export function scriptLrAt(t: number): number {
  let lr = SCRIPT[0].lr;
  for (const point of SCRIPT) {
    if (point.t <= t + 1e-6) lr = point.lr;
    else break;
  }
  return lr;
}

export function scriptTerrainAt(t: number): TerrainKind {
  let terrain: TerrainKind = 'bowl';
  for (const point of SCRIPT) {
    if (point.t <= t + 1e-6 && point.terrain) terrain = point.terrain;
  }
  return terrain;
}

export function scriptPointAt(t: number): ScriptPoint {
  let current = SCRIPT[0];
  for (const point of SCRIPT) {
    if (point.t <= t + 1e-6) current = point;
    else break;
  }
  return current;
}

function statusOfSignFlips(vxHistory: number[]): boolean {
  let flips = 0;
  for (let i = 1; i < vxHistory.length; i += 1) {
    if (vxHistory[i] * vxHistory[i - 1] < 0) flips += 1;
  }
  return flips >= 3;
}

interface IntegrateOptions {
  steps: number;
  lr: (step: number) => number;
  terrain: (step: number) => TerrainProfile;
  start: [number, number];
  momentum: number;
  resetAt?: Set<number>;
  onSegment?: (step: number, profile: TerrainProfile) => void;
}

function integrate({
  steps,
  lr,
  terrain,
  start,
  momentum,
  resetAt,
  onSegment,
}: IntegrateOptions): {
  samples: SimSample[];
  divergedAt: number | null;
  divergenceSteps: number[];
} {
  const samples: SimSample[] = [];
  let profile = terrain(0);
  let [x, y] = start;
  let vx = 0;
  let vy = 0;
  let divergedAt: number | null = null;
  let lastValidX = x;
  let lastValidY = y;
  const divergenceSteps: number[] = [];
  const vxHistory: number[] = [];

  for (let step = 0; step <= steps; step += 1) {
    const nextProfile = terrain(step);
    if (nextProfile.kind !== profile.kind) profile = nextProfile;
    if (resetAt?.has(step)) {
      [x, y] = profile.start;
      vx = 0;
      vy = 0;
      divergedAt = null;
      lastValidX = x;
      lastValidY = y;
      vxHistory.length = 0;
      onSegment?.(step, profile);
    }

    const rate = lr(step);

    // After a blow-up the run is frozen at its last finite point until the
    // next scripted reset. It must NOT terminate the whole storyboard: the
    // chapter intentionally demonstrates NaN at 28s and recovers at 34s.
    if (divergedAt !== null) {
      samples.push({
        step,
        t: step / STEPS_PER_SECOND,
        x: lastValidX,
        y: lastValidY,
        loss: Number.NaN,
        gradNorm: Number.NaN,
        lr: rate,
        terrain: profile.kind,
        status: 'diverged',
      });
      continue;
    }

    const [gx, gy] = profile.gradient(x, y);
    const gradNorm = Math.hypot(gx, gy);
    const loss = profile.height(x, y);

    if (
      !Number.isFinite(loss) ||
      loss > 1500 ||
      Math.abs(x) > profile.range * 2.6 ||
      Math.abs(y) > profile.range * 2.6
    ) {
      divergedAt = step;
      divergenceSteps.push(step);
      lastValidX = x;
      lastValidY = y;
    }

    const status: RunStatus =
      divergedAt !== null
        ? 'diverged'
        : statusOfSignFlips(vxHistory)
          ? 'oscillating'
          : 'ok';

    samples.push({
      step,
      t: step / STEPS_PER_SECOND,
      x,
      y,
      loss: status === 'diverged' ? Number.NaN : loss,
      gradNorm: Number.isFinite(gradNorm) ? gradNorm : Number.NaN,
      lr: rate,
      terrain: profile.kind,
      status,
    });

    if (status === 'diverged') continue;

    vx = momentum * vx - rate * gx;
    vy = momentum * vy - rate * gy;
    x += vx;
    y += vy;
    vxHistory.push(vx);
    if (vxHistory.length > 12) vxHistory.shift();
  }

  return {
    samples,
    divergedAt: divergenceSteps.length > 0 ? divergenceSteps[0] : null,
    divergenceSteps,
  };
}

export function simulateGuided(): RunResult {
  const resetAt = new Set<number>();
  const bookmarks: Bookmark[] = [];
  let lastTerrain: TerrainKind = 'bowl';

  SCRIPT.forEach((point) => {
    const step = Math.round(point.t * STEPS_PER_SECOND);
    if (point.reset) resetAt.add(step);
    if (point.mark) {
      bookmarks.push({
        step,
        kind: 'lr-change',
        note: `${point.note ?? '调整步子'} · lr ${point.lr.toFixed(3)}`,
      });
    }
    if (point.terrain && point.terrain !== lastTerrain) lastTerrain = point.terrain;
  });

  const terrainAt = (step: number): TerrainProfile => {
    const kind = scriptTerrainAt(step / STEPS_PER_SECOND);
    return TERRAINS[kind];
  };

  const { samples, divergenceSteps } = integrate({
    steps: TOTAL_STEPS,
    lr: (step) => scriptLrAt(step / STEPS_PER_SECOND),
    terrain: terrainAt,
    start: TERRAINS.bowl.start,
    momentum: 0,
    resetAt,
  });

  divergenceSteps.forEach((step, index) => {
    bookmarks.push({
      step,
      kind: 'nan',
      note: index === 0 ? '第一次 NaN：小车飞出了地图' : '又发散了：步子仍然太大',
    });
  });

  return {
    samples,
    bookmarks,
    divergedAt: divergenceSteps.length > 0 ? divergenceSteps[0] : null,
    terrain: lastTerrain,
    guided: true,
  };
}

export interface ManualParams {
  terrain: TerrainKind;
  lr: number;
  momentum: number;
  start: [number, number];
}

export function simulateManual({ terrain, lr, momentum, start }: ManualParams): RunResult {
  const profile = TERRAINS[terrain];
  const { samples, divergenceSteps } = integrate({
    steps: TOTAL_STEPS,
    lr: () => lr,
    terrain: () => profile,
    start,
    momentum,
  });

  const bookmarks: Bookmark[] = [];
  divergenceSteps.forEach((step, index) => {
    bookmarks.push({
      step,
      kind: 'nan',
      note: index === 0 ? '第一次 NaN：步子太大，发散了' : '又发散了：再把步子调小',
    });
  });

  return {
    samples,
    bookmarks,
    divergedAt: divergenceSteps.length > 0 ? divergenceSteps[0] : null,
    terrain,
    guided: false,
  };
}

export function sampleAt(samples: SimSample[], step: number): SimSample {
  if (samples.length === 0) {
    return {
      step: 0,
      t: 0,
      x: 0,
      y: 0,
      loss: Number.NaN,
      gradNorm: Number.NaN,
      lr: 0,
      terrain: 'bowl',
      status: 'ok',
    };
  }
  const index = Math.min(samples.length - 1, Math.max(0, Math.round(step)));
  return samples[index];
}
