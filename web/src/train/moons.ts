/**
 * Built-in teaching dataset: two interleaving moons.
 * 100% offline, deterministic by seed, and hard enough that a linear
 * classifier visibly fails — so the MLP's decision boundary is the lesson.
 */

export interface Dataset {
  xs: number[][];
  labels: number[];
}

/** Coordinate window a dataset lives in (mirrors datasets.ts DatasetPlane). */
export type DatasetPlane = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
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

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function makeMoons(count = 600, noise = 0.12, seed = 7): Dataset {
  const rand = mulberry32(seed);
  const xs: number[][] = [];
  const labels: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const half = i % 2;
    const theta = rand() * Math.PI;
    const r = 1.15;
    let x: number;
    let y: number;
    if (half === 0) {
      x = Math.cos(theta) * r;
      y = Math.sin(theta) * r;
    } else {
      x = 1 - Math.cos(theta) * r;
      y = 0.45 - Math.sin(theta) * r;
    }
    xs.push([x + gaussian(rand) * noise, y + gaussian(rand) * noise]);
    labels.push(half);
  }
  return { xs, labels };
}

/** Plane bounds used by both the model grid and the canvas painter. */
export const PLANE = { minX: -1.8, maxX: 2.6, minY: -1.7, maxY: 1.7 };
