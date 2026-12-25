/**
 * Teaching dataset generators.
 *
 * Ported from tensorflow/playground `src/dataset.ts` (Apache 2.0) — spiral,
 * circle, XOR and two-Gaussians — re-projected onto one shared plane so a
 * single decision-boundary painter serves every dataset. The two moons stay in
 * `moons.ts`; here they are exposed through the same interface so the lab can
 * switch datasets without touching the model code.
 *
 * All generators are deterministic by seed and fully offline.
 */

import { makeMoons, type Dataset } from './moons';

export type DatasetKind = 'moons' | 'spiral' | 'circle' | 'xor' | 'gauss';

export interface DatasetPlane {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Shared world for every generator — keeps one boundary painter honest. */
export const DATASET_PLANE: DatasetPlane = { minX: -3.2, maxX: 3.2, minY: -3.2, maxY: 3.2 };

export const DATASET_LABELS: Record<DatasetKind, string> = {
  moons: '双月',
  spiral: '螺旋',
  circle: '圆环',
  xor: '异或',
  gauss: '双高斯',
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box–Muller normal, ported from playground `normalRandom`. */
function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function uniform(rand: () => number, min: number, max: number): number {
  return min + rand() * (max - min);
}

/** Two interleaving spirals — the "linear models can never do this" dataset. */
function classifySpiralData(count: number, noise: number, rand: () => number): Dataset {
  const n = Math.floor(count / 2);
  const xs: number[][] = [];
  const labels: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const r = (i / n) * 3;
    const base = 1.75 * (i / n) * 2 * Math.PI;
    for (let side = 0; side < 2; side += 1) {
      const t = base + (side === 0 ? 0 : Math.PI) + gaussian(rand) * noise * 1.6;
      xs.push([r * Math.sin(t) + gaussian(rand) * noise * 0.35, r * Math.cos(t) + gaussian(rand) * noise * 0.35]);
      labels.push(side);
    }
  }
  return { xs, labels };
}

/** Inner disk vs outer ring — impossible for any linear feature set. */
function classifyCircleData(count: number, noise: number, rand: () => number): Dataset {
  const n = Math.floor(count / 2);
  const xs: number[][] = [];
  const labels: number[] = [];
  const inner = 1.1;
  const outer = 2.3;
  for (let i = 0; i < n; i += 1) {
    const angle = rand() * 2 * Math.PI;
    const rInner = uniform(rand, 0, inner * (1 - noise * 0.35));
    xs.push([rInner * Math.cos(angle) + gaussian(rand) * noise * 0.2, rInner * Math.sin(angle) + gaussian(rand) * noise * 0.2]);
    labels.push(0);
  }
  for (let i = 0; i < n; i += 1) {
    const angle = rand() * 2 * Math.PI;
    const rOuter = uniform(rand, outer * (1 - noise * 0.12), outer * (1 + noise * 0.18));
    xs.push([rOuter * Math.cos(angle) + gaussian(rand) * noise * 0.2, rOuter * Math.sin(angle) + gaussian(rand) * noise * 0.2]);
    labels.push(1);
  }
  return { xs, labels };
}

/** XOR quadrants — the dataset that literally motivated hidden layers. */
function classifyXorData(count: number, noise: number, rand: () => number): Dataset {
  const xs: number[][] = [];
  const labels: number[] = [];
  const pad = 0.35;
  for (let i = 0; i < count; i += 1) {
    const x = uniform(rand, -3 + pad, 3 - pad) + gaussian(rand) * noise * 0.12;
    const y = uniform(rand, -3 + pad, 3 - pad) + gaussian(rand) * noise * 0.12;
    xs.push([x, y]);
    labels.push(x * y >= 0 ? 1 : 0);
  }
  return { xs, labels };
}

/** Two Gaussian blobs — the "linear model is enough here" baseline. */
function classifyTwoGaussData(count: number, noise: number, rand: () => number): Dataset {
  const n = Math.floor(count / 2);
  const xs: number[][] = [];
  const labels: number[] = [];
  const sigma = 0.85 + noise * 2.4;
  const centers = [
    [-1.6, -1.6],
    [1.6, 1.6],
  ];
  for (let i = 0; i < n; i += 1) {
    for (let c = 0; c < 2; c += 1) {
      xs.push([centers[c][0] + gaussian(rand) * sigma, centers[c][1] + gaussian(rand) * sigma]);
      labels.push(c);
    }
  }
  return { xs, labels };
}

export function buildDataset(kind: DatasetKind, count = 600, noise = 0.12, seed = 7): Dataset {
  const rand = mulberry32(seed);
  switch (kind) {
    case 'spiral':
      return classifySpiralData(count, noise, rand);
    case 'circle':
      return classifyCircleData(count, noise, rand);
    case 'xor':
      return classifyXorData(count, noise, rand);
    case 'gauss':
      return classifyTwoGaussData(count, noise, rand);
    case 'moons':
    default:
      return makeMoons(count, noise, seed);
  }
}

export function planeFor(kind: DatasetKind): DatasetPlane {
  void kind;
  return DATASET_PLANE;
}
