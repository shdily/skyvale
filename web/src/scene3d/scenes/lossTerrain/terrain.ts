import type { TerrainKind } from '@/shared/types';

/**
 * Analytic teaching surfaces. The parameter plane is normalised: x,y ∈ [-7.2, 7.2].
 * Height is a stylised loss value (not a real network's loss) — the UI must say so
 * (see the "演示回放" tag and the expert note).
 *
 * Gradient is computed with central differences so every terrain shares one
 * correct implementation; no hand-derived (and hand-mistyped) formulas.
 */

export interface TerrainProfile {
  kind: TerrainKind;
  name: string;
  caption: string;
  range: number;
  heightScale: number;
  start: [number, number];
  height: (x: number, y: number) => number;
  gradient: (x: number, y: number) => [number, number];
  minimum: [number, number];
}

const RANGE = 7.2;

function ripple(x: number, y: number): number {
  return 0.35 * Math.sin(0.85 * x) * Math.cos(0.72 * y) * Math.exp(-0.035 * (x * x + y * y));
}

function bowl(x: number, y: number): number {
  return 0.5 * 2.2 * (x * x + y * y) + ripple(x, y) + 0.6;
}

function basins(x: number, y: number): number {
  // Soft-min of two quadratic wells → a smooth ridge between two local minima.
  const d1 = (x + 2.9) ** 2 + (y - 1.9) ** 2;
  const d2 = (x - 3.1) ** 2 + (y + 2.4) ** 2;
  const h1 = 1.05 * d1;
  const h2 = 1.05 * d2 + 2.6;
  const temp = 0.85;
  const merged = -temp * Math.log(Math.exp(-h1 / temp) + Math.exp(-h2 / temp));
  return merged + 0.4 + ripple(x, y) * 0.8;
}

function canyon(x: number, y: number): number {
  // A meandering, steep-walled valley: ill-conditioned curvature along x.
  const u = x - 0.9 * Math.sin(0.5 * y);
  return (
    0.5 * 6.4 * u * u +
    0.06 * y * y -
    0.5 * y +
    1.2 +
    0.25 * Math.sin(0.9 * u) * Math.exp(-0.02 * y * y)
  );
}

function plateau(x: number, y: number): number {
  const r2 = x * x + y * y;
  return 0.5 * 0.55 * r2 + 2.4 * Math.tanh(0.1 * r2) - 1.4 + 1.6 + ripple(x, y) * 0.4;
}

function centralGradient(fn: (x: number, y: number) => number) {
  return (x: number, y: number): [number, number] => {
    const eps = 0.012;
    const gx = (fn(x + eps, y) - fn(x - eps, y)) / (2 * eps);
    const gy = (fn(x, y + eps) - fn(x, y - eps)) / (2 * eps);
    return [gx, gy];
  };
}

function findMinimum(fn: (x: number, y: number) => number): [number, number] {
  let best: [number, number] = [0, 0];
  let bestValue = Number.POSITIVE_INFINITY;
  const steps = 72;
  for (let i = 0; i <= steps; i += 1) {
    const x = -RANGE + (2 * RANGE * i) / steps;
    for (let j = 0; j <= steps; j += 1) {
      const y = -RANGE + (2 * RANGE * j) / steps;
      const value = fn(x, y);
      if (value < bestValue) {
        bestValue = value;
        best = [x, y];
      }
    }
  }
  return best;
}

function makeProfile(
  kind: TerrainKind,
  name: string,
  caption: string,
  start: [number, number],
  height: (x: number, y: number) => number,
): TerrainProfile {
  return {
    kind,
    name,
    caption,
    range: RANGE,
    heightScale: 0.06,
    start,
    height,
    gradient: centralGradient(height),
    minimum: findMinimum(height),
  };
}

export const TERRAINS: Record<TerrainKind, TerrainProfile> = {
  bowl: makeProfile('bowl', '光滑碗', '凸问题：只有一个谷底', [5.5, 4.2], bowl),
  basins: makeProfile('basins', '多盆地', '两个洼地，中间隔着一道山脊', [5.4, 4.4], basins),
  canyon: makeProfile('canyon', '峡谷', '两壁很陡，谷底很窄', [4.8, -4.2], canyon),
  plateau: makeProfile('plateau', '高原', '中间平缓，梯度接近 0', [5.4, 4.2], plateau),
};

export const TERRAIN_ORDER: TerrainKind[] = ['bowl', 'basins', 'canyon', 'plateau'];
