import { MathUtils } from 'three';
import { terrainNoise } from './terrainNoise';
import { gridNormals } from './terrainGrid';
import { terracedHeight, type TerraceFootprint } from './terrainRelief';

export interface RidgeRequest {
  ridge: true;
  terraces: readonly TerraceFootprint[];
}

const segX = 320, segZ = 72;
const cols = segX + 1, rows = segZ + 1, count = cols * rows;

/** Rotate each octave to avoid an axis-aligned ridge line. */
function ridgedFbm(x: number, z: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.54;
  let freq = 1.0;
  let weight = 1.0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(terrainNoise(px * freq, pz * freq) * 2.0 - 1.0);
    const ridge = n * n * weight;
    weight = Math.min(1.0, Math.max(0.0, ridge * 1.9));
    sum += ridge * amp;
    const rx = px * 0.8 - pz * 0.6;
    const rz = px * 0.6 + pz * 0.8;
    px = rx + 19.7;
    pz = rz + 37.3;
    freq *= 2.08;
    amp *= 0.49;
  }
  return sum;
}

function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    sum += amp * (terrainNoise(px * freq, pz * freq) * 2.0 - 1.0);
    const rx = px * 0.8 - pz * 0.6;
    const rz = px * 0.6 + pz * 0.8;
    px = rx + 13.1;
    pz = rz + 27.9;
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}

/** Same grid and saddle diagonals in the worker and the sliced fallback.
 * Numeric terrace footprints are the only scene input. */
export function* ridgeGrid(terraces: readonly TerraceFootprint[]) {
  const minX = -270;
  const maxX = 650;
  const minZ = -345;
  const maxZ = -182;
  const positions = new Float32Array(count * 3);
  const indices = new Uint16Array(6 * segX * segZ);
  let cursor = 0;

  for (let iz = 0; iz < rows; iz++) {
    const v = iz / segZ; // 0 = far north (-345), 1 = front foot (-182)
    const wz = MathUtils.lerp(minZ, maxZ, v);
    // Sink both edges into the continent.
    const zEnv = Math.sin(v * Math.PI);
    const zCrest = Math.pow(Math.max(0, zEnv), 0.72);
    for (let ix = 0; ix < cols; ix++) {
      if (ix % 32 === 0) yield;
      const u = ix / segX;
      const wx = MathUtils.lerp(minX, maxX, u);
      const xEdge = MathUtils.smoothstep(u, 0.0, 0.06) * (1 - MathUtils.smoothstep(u, 0.94, 1.0));
      const mask = zCrest * xEdge;

      // Warp the large ridge and crags at independent scales.
      const warpX = fbm(wx * 0.0055, wz * 0.0055, 2) * 32.0;
      const warpZ = fbm(wx * 0.0055 + 7.3, wz * 0.0055 - 4.1, 2) * 26.0;
      const rx = (wx + warpX) * 0.0085;
      const rz = (wz + warpZ) * 0.0095;
      const macroRidge = ridgedFbm(rx, rz, 5);
      const medCrag = ridgedFbm((wx + warpX * 0.4) * 0.022 + 3.1, (wz + warpZ * 0.4) * 0.022 - 1.8, 4);
      const fineSaw = ridgedFbm(wx * 0.056 - 2.4, wz * 0.056 + 4.7, 3);
      const saddleWave = 0.62 + 0.38 * Math.sin(wx * 0.021 + 0.8) * Math.cos(wx * 0.009 - 0.5);

      // Keep clear sightlines over the harbor, falls and citadel.
      const harborOpen = MathUtils.smoothstep(-wx, 75, 130);
      const mirrorZone = MathUtils.smoothstep(wx, 105, 165) * (1 - MathUtils.smoothstep(wx, 305, 360));
      const tideCenterClear = MathUtils.smoothstep(wx, 385, 430) * (1 - MathUtils.smoothstep(wx, 505, 550));
      const tideFlank = MathUtils.smoothstep(wx, 340, 385) * (1 - MathUtils.smoothstep(wx, 545, 600)) * (1 - tideCenterClear * 0.72);

      let maxRise = 94.0;
      maxRise *= (1 - harborOpen * 0.62);
      maxRise = MathUtils.lerp(maxRise, 84.0, mirrorZone);
      // Lower the middle section for the storm skyline.
      maxRise = MathUtils.lerp(maxRise, 34.0, tideCenterClear);
      maxRise = MathUtils.lerp(maxRise, 62.0, tideFlank);

      // Stepped geological strata benches along steep mountain flanks
      let rise = (macroRidge * 0.64 + medCrag * 0.28 + fineSaw * 0.14) * saddleWave * maxRise * mask;
      if (rise > 12) {
        rise += Math.sin(rise * 0.34 + wx * 0.04) * 1.35 * mask;
      }

      const ground = terracedHeight(wx, wz, terraces);
      const footSink = (1 - mask) * 18.0;
      const wy = ground - 10.0 - footSink + rise;

      const idx = (iz * cols + ix) * 3;
      positions[idx] = wx;
      positions[idx + 1] = wy;
      positions[idx + 2] = wz;
    }
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Trace an elevation contour through each saddle. A fixed diagonal
      // leaves a row of slanted facets across long snow beds.
      const across = Math.abs(positions[3*a+1] - positions[3*d+1]);
      const along = Math.abs(positions[3*b+1] - positions[3*c+1]);
      indices[cursor++] = a;
      indices[cursor++] = c;
      indices[cursor++] = across < along ? d : b;
      indices[cursor++] = across < along ? a : b;
      indices[cursor++] = across < along ? d : c;
      indices[cursor++] = across < along ? b : d;
    }
    yield;
  }

  // Approximate the local horizon over the same distance at both LODs.
  // Concave snow pockets receive less skylight than exposed ridges.
  const shelter = new Float32Array(count);
  const dx = Math.round(18 * segX / (maxX - minX));
  const dz = Math.round(18 * segZ / (maxZ - minZ));
  const height = (i: number) => positions[i * 3 + 1];
  for (let z = dz; z + dz < rows; z++) {
    for (let x = dx; x + dx < cols; x++) {
      const i = z * cols + x;
      const side = height(i - dx) + height(i + dx);
      const along = height(i - dz * cols) + height(i + dz * cols);
      shelter[i] = MathUtils.clamp(((side + along) * .25 - height(i)) / 9, -1, 1);
    }
  }
  return {positions, indices, normals: gridNormals(positions,indices), shelter};
}

export type RidgeGrid = ReturnType<typeof finishRidge>;

export function finishRidge(terraces: readonly TerraceFootprint[]) {
  const steps = ridgeGrid(terraces);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export function validRidge(data: RidgeGrid | undefined): data is RidgeGrid {
  return !!data && data.positions instanceof Float32Array && data.positions.length === count * 3 &&
    data.indices instanceof Uint16Array && data.indices.length === 6 * segX * segZ &&
    data.normals instanceof Float32Array && data.normals.length === count * 3 &&
    data.shelter instanceof Float32Array && data.shelter.length === count;
}
