import { QUAY_POSTS } from './painterly/quay';
import { WATER_LEVEL } from './waterLevel';

// Dimensions shared by the timber builder and the walking and meadow
// samplers. Keep this module free of mesh generation and terrain imports.
export const HARBOR_MAIN_PLANKS = { count: 132, start: -75.85, step: -0.43375, centerZ: QUAY_POSTS.axis };
export const HARBOR_SIDE_PLANKS = { count: 62, start: -19.78, step: 0.437, centerX: -96, width: 0.421, length: 4.2 };
export const HARBOR_CURB = { firstX: -78.2, step: 4.82, count: 12, offsetZ: 2.76, length: 4.76, width: 0.34, height: 0.38 };

// GrandWorldLandmarks seats both runs on separate bearings. Bridge the narrow
// joints within each run, but stop at the outer edges of the timber.
const main = HARBOR_MAIN_PLANKS, side = HARBOR_SIDE_PLANKS, curb = HARBOR_CURB;
const sideStart = side.start - side.width / 2;
const sideEnd = side.start + (side.count - 1) * side.step + side.width / 2;
const curbStart = curb.firstX - (curb.count - 1) * curb.step - curb.length / 2;
const curbEnd = curb.firstX + curb.length / 2;
const mainStart = main.start + (main.count - .5) * main.step;
const mainEnd = main.start - main.step / 2;

/** The raised curb overlaps the last side board by 17.5 mm at the junction. */
export function harborFloor(x: number, z: number, water = WATER_LEVEL): number | undefined {
  if (x < curbStart || x > mainEnd) return;
  const cross = Math.abs(z - main.centerZ);
  const pier = water + 1.55;
  if (x <= curbEnd && Math.abs(cross - curb.offsetZ) <= curb.width / 2) {
    return pier + .14 + curb.height / 2;
  }
  if (x >= mainStart && cross <= curb.offsetZ) return water + 1.68;
  if (Math.abs(x - side.centerX) <= side.length / 2 && z >= sideStart && z <= sideEnd) {
    return pier - .085 + .198 - .003;
  }
}

export function withHarborFloor(sample: (x: number, z: number) => number, water = WATER_LEVEL) {
  return (x: number, z: number) => harborFloor(x, z, water) ?? sample(x, z);
}
