import { gorgePoolSurface, gorgeRockWetness } from '../../graph/riverGorges';
import { harborRockExposure } from '../coastalMask';
import { gridSampler, onHarborDeck } from '../terrainSampler';
import { MEADOW_GRID, MARGIN_ROWS } from '../terrainAtlas';
import { frontierTrail } from '../frontierRelief';
import { noise } from './meadowNoise';

export interface FieldBounds { x:number; y:number; w:number }
export interface FieldSource {
  bounds: FieldBounds;
  water: number;
  margins: Float32Array;
  cols: number;
  rows: number;
  xyz: Float32Array;
}

/** Sample the same displaced triangles in a worker. Never transfer live geometry. */
export function fieldFromGrid({bounds,water,margins,cols,rows,xyz}:FieldSource) {
  const sample = gridSampler(cols, rows, {
    getX:i=>xyz[i*3], getY:i=>xyz[i*3+1], getZ:i=>xyz[i*3+2],
  }, () => {throw Error('Missing meadow border sample')});
  const data = new Float32Array(MEADOW_GRID * MEADOW_GRID * 4);
  growMeadow(bounds, data, (x,z) => onHarborDeck(x,z) ? water+1.68 : sample(x,z), margins, water);
  return data;
}

/** Elevation, growth and flower drift are independent of the remaining scenery. */
export function growMeadow(map:FieldBounds, data:Float32Array, heightAt:(x:number,z:number)=>number,
  margins:Float32Array | undefined, WATER_LEVEL:number) {
  const N = MEADOW_GRID;
  const { x: x0, y: z0, w: size } = map;
  const cell = size / N;
  const heights = new Float32Array(N * N);
  let sample = 0;
  for (let j = 0; j < N; j++) {
    const z = z0 + (j + 0.5) * cell;
    if (margins && (j < MARGIN_ROWS || j >= N - MARGIN_ROWS)) {
      for (let i = 0; i < N; i++) {
        const h = margins[sample++];
        heights[j * N + i] = Number.isFinite(h) ? h : heightAt(x0 + (i + 0.5) * cell, z);
      }
    } else {
      for (let i = 0; i < N; i++) heights[j * N + i] = heightAt(x0 + (i + 0.5) * cell, z);
    }
  }
  const growth = new Float32Array(N * N);
  const smooth = (from: number, to: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const h = heights[k];
      const hx = heights[j * N + Math.min(N - 1, i + 1)] - heights[j * N + Math.max(0, i - 1)];
      const hz = heights[Math.min(N - 1, j + 1) * N + i] - heights[Math.max(0, j - 1) * N + i];
      const slope = Math.hypot(hx, hz) / (2 * cell);
      const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
      // 海岬的缓坡台地能积土，迎风陡壁露出岩层。近景草叶和远景草色共用此值。
      const cape = harborRockExposure(x, z);
      const turf = 1 - smooth(0.7 - 0.42 * cape, 1.2 - 0.5 * cape, slope);
      // Elevated basins share the same shoreline as travel. Keep the stem,
      // petals and butterfly perch on the dry side of the water together.
      const water = Math.max(WATER_LEVEL, gorgePoolSurface(x,z) ?? WATER_LEVEL);
      const splash = gorgeRockWetness(x,h,z);
      growth[k] = smooth(water + 0.2, water + 0.9, h) * turf * (1 - smooth(.08,.54,splash));
      // Use the same eased footprint as the atlas. Short grass fringes the
      // new paths; the centre must stay clear in both the worker and fallback.
      growth[k] *= 1 - frontierTrail(x,z);
      // Clear the flowing strip and the interpolation margin of its wet lip.
      // Stems and petals share this field in both the worker and fallback.
      if (z > 49 && z < 61 && x > 10 && x < 24) {
        const cross = Math.abs((x - 18) * .955 + (z - 51.17) * .296);
        const reach = (z - 51.17) * .955 - (x - 18) * .296;
        const width = 2.55 + .1 * Math.max(0, reach) + cell * .52;
        if (reach > -cell * .52) growth[k] *= smooth(width, width + .7, cross);
      }
      // 海港栈桥是木板，不长草
      if (x <= -75.0 && x >= -134.5 && Math.abs(z - 10) < 3.4) growth[k] = 0;
    }
  }
  for (let k = 0; k < N * N; k++) {
    data[k * 4] = heights[k];
    data[k * 4 + 1] = growth[k];
    if (growth[k] > 0) {
      const x = x0 + (k % N + 0.5) * cell;
      const z = z0 + (Math.floor(k / N) + 0.5) * cell;
      const drift = noise(x * 0.035 + 50, z * 0.035) + 0.5 * noise(x * 0.11, z * 0.11 + 9);
      // Smaller stands also colonize gaps in the large low-frequency drifts.
      const clearing = noise(x * 0.13 - 17, z * 0.13 + 23);
      const wildGarden = 0.60 * smooth(0.12, 0.63, clearing);
      data[k * 4 + 2] = growth[k] * Math.max(wildGarden, 0.07 + 0.62 * smooth(0.12, 0.6, drift));
    }
  }
}

/** 一层草。tile：铺在哪块方砖里。fade：[从, 到, 参差, 内缘]。size：[半宽, 高, 随距离变宽多少]。 */

/** Staggered stonework is known only after all buildings are assembled. */
export function clearPaths(
  map:FieldBounds, data:Float32Array,
  exclusions: readonly { x: number; z: number; radius: number }[],
  paving: readonly { x: number; z: number; radius: number }[],
): void {
  const N = MEADOW_GRID;
  const { x:x0, y:z0 } = map;
  const cell = map.w / N;
  // A blade samples four ground texels. Clear its interpolation footprint at paving edges.
  const clearings = exclusions.map(({x,z,radius}) => ({x,z,radius: Math.max(0.5,radius*0.85)}));
  for (const stone of paving) clearings.push({ ...stone, radius: stone.radius + cell*Math.SQRT2 + 0.18 });
  for (const { x, z, radius: r } of clearings) {
    const i0 = Math.max(0, Math.floor((x - r - x0) / cell)), i1 = Math.min(N - 1, Math.ceil((x + r - x0) / cell));
    const j0 = Math.max(0, Math.floor((z - r - z0) / cell)), j1 = Math.min(N - 1, Math.ceil((z + r - z0) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (Math.hypot(x0 + (i + 0.5) * cell - x, z0 + (j + 0.5) * cell - z) <= r) {
          const k = (j * N + i) * 4;
          data[k + 1] = data[k + 2] = 0;
        }
      }
    }
  }
}
