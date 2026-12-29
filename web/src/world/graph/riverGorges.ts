import { EXPEDITION_PLACES, expeditionTrailX } from './expeditionLayout';

interface Drop {
  readonly lip: number;
  readonly pool: number;
  readonly crestY: number;
  readonly floorY: number;
  readonly width: number;
  readonly branches?: readonly number[];
  readonly inletFraction?: number;
}

export interface RiverGorge {
  readonly id: string;
  readonly center: number;
  readonly curve: number;
  readonly phase: number;
  readonly shoulder: number;
  readonly asymmetry: number;
  readonly trail: (typeof EXPEDITION_PLACES)[number];
  readonly drops: readonly Drop[];
}

export const RIVER_GORGES: readonly RiverGorge[] = [
  { id: 'golden-rim', center: -83, curve: 5.4, phase: 0.6, shoulder: 16, asymmetry: -0.49, trail: EXPEDITION_PLACES[0], drops: [
    { lip: 147, pool: 155, crestY: 48, floorY: 25, width: 24, branches: [0.57, 0.43] },
    { lip: 172, pool: 180, crestY: 25, floorY: 10, width: 21 },
    { lip: 191, pool: 198, crestY: 10, floorY: -1.95, width: 24, branches: [0.37, 0.63] },
  ] },
  { id: 'mirror-falls', center: 236, curve: 4.8, phase: 3.1, shoulder: 23, asymmetry: 0.32, trail: EXPEDITION_PLACES[1], drops: [
    { lip: 145, pool: 153, crestY: 63, floorY: 43, width: 19 },
    { lip: 161, pool: 169, crestY: 43, floorY: 27, width: 21, branches: [0.42, 0.58] },
    { lip: 174, pool: 180, crestY: 27, floorY: 20.5, width: 19 },
    { lip: 187, pool: 195, crestY: 20.5, floorY: 11.65, width: 28, branches: [0.59, 0.41] },
    { lip: 214, pool: 229, crestY: 11.65, floorY: -2.0, width: 10, inletFraction: 0.47 },
  ] },
  { id: 'amethyst-coast', center: 485, curve: 5.2, phase: 4.7, shoulder: 20, asymmetry: -0.22, trail: EXPEDITION_PLACES[2], drops: [
    { lip: 143, pool: 151, crestY: 68, floorY: 41, width: 21, branches: [0.67, 0.33] },
    { lip: 166, pool: 176, crestY: 41, floorY: 17, width: 23, branches: [0.37, 0.27, 0.36] },
    { lip: 188, pool: 198, crestY: 17, floorY: 4, width: 20 },
    { lip: 202, pool: 210, crestY: 4, floorY: -2.0, width: 22 },
  ] },
];

const FIRST_GORGE_Z = 129;
const LAST_GORGE_Z = 260;
export const MIRROR_BASIN_LOOKOUT = { x: 203, z: 217, height: 40.15 } as const;

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function smooth(from: number, to: number, x: number): number {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
}

export function gorgeCenterX(gorge: RiverGorge, z: number): number {
  return gorge.center + Math.sin((z - 145) * 0.057 + gorge.phase) * gorge.curve
    + Math.sin((z - 120) * 0.113 + gorge.phase) * 1.7;
}

export function gorgePoolEnd(gorge: RiverGorge, tier: number): number {
  return gorge.drops[tier + 1]?.lip ?? gorge.drops[tier].pool + 16;
}

export function gorgePoolHalfWidth(gorge: RiverGorge, tier: number, z: number): number {
  const drop = gorge.drops[tier];
  const t = clamp01((z - drop.pool) / (gorgePoolEnd(gorge, tier) - drop.pool));
  return drop.width * (0.48 + Math.sin(t * Math.PI) * 0.16) + Math.sin(t * 5.0 + gorge.phase) * 0.65;
}

/** The inner shore has a deeper rock cove and a wider gravel bay opposite it. */
export function gorgePoolShoreX(gorge: RiverGorge, tier: number, z: number, cross: number): number {
  const center = gorgeCenterX(gorge, z);
  const width = gorgePoolHalfWidth(gorge, tier, z);
  if (gorge.id !== 'mirror-falls' || tier !== 3) return center + width * cross;
  const recess = smooth(195, 200, z) * (1 - smooth(205, 214, z));
  return center + width * cross * (1 + recess * (cross < 0 ? 0.19 : -0.13));
}

export function gorgePoolCross(gorge: RiverGorge, tier: number, x: number, z: number): number {
  const center = gorgeCenterX(gorge, z);
  const offset = x - center;
  const shore = gorgePoolShoreX(gorge, tier, z, offset < 0 ? -1 : 1);
  return offset / Math.abs(shore - center);
}

export function gorgePoolLevel(gorge: RiverGorge, tier: number): number {
  return gorge.drops[tier].floorY + 0.62;
}

export function gorgePoolStart(gorge: RiverGorge, tier: number, cross: number): number {
  const start = gorge.drops[tier].pool;
  if (gorge.id !== 'mirror-falls' || tier !== 3) return start;
  return start - 0.55 - Math.cos(cross * 6.7 + gorge.phase) * 0.28;
}

export function gorgePoolOutletInset(gorge: RiverGorge, tier: number, cross: number): number {
  const mainReach = Math.sin(gorge.phase + tier * 1.63) * 0.28;
  const r = Math.min(1.25, Math.abs(cross - mainReach));
  const phase = gorge.phase + tier * 2.2;
  const width = gorgePoolEnd(gorge, tier) - gorge.drops[tier].pool;
  return Math.min(width * 0.42, r * r * (2.45 + Math.sin((cross + 1) * 5.6 + phase) * 0.69));
}

/** Elevated pools share their real footprint with flight, walking and checkpoint recovery. */
export function gorgePoolSurface(x: number, z: number): number | null {
  if (z < FIRST_GORGE_Z || z > LAST_GORGE_Z) return null;
  for (const gorge of RIVER_GORGES) {
    if (Math.abs(x - gorge.center) > 27) continue;
    for (let tier = 0; tier < gorge.drops.length; tier++) {
      const drop = gorge.drops[tier];
      const end = gorgePoolEnd(gorge, tier);
      if (z < drop.pool - 0.75 || z > end + 0.10) continue;
      const cross = gorgePoolCross(gorge, tier, x, z);
      if (Math.abs(cross) <= 1 && z >= gorgePoolStart(gorge, tier, cross) - 0.10
          && z <= end - gorgePoolOutletInset(gorge, tier, cross) + 0.10) {
        return gorgePoolLevel(gorge, tier);
      }
    }
  }
  return null;
}

/** Rock around the active falls and within the splash line stays wet above the water itself. */
export function gorgeRockWetness(x: number, y: number, z: number): number {
  if (z < FIRST_GORGE_Z || z > LAST_GORGE_Z) return 0;
  for (const gorge of RIVER_GORGES) {
    if (Math.abs(x - gorge.center) > 34) continue;
    let wet = 0;
    for (const [tier, drop] of gorge.drops.entries()) {
      const end = gorgePoolEnd(gorge, tier);
      if (z < drop.lip - 5.2 || z > end + 3.6) continue;
      const cross = Math.abs(gorgePoolCross(gorge, tier, x, z));
      const course = (1 - smooth(0.96, 1.48, cross)) * smooth(drop.lip - 5.2, drop.lip - 0.6, z)
        * (1 - smooth(end - 1.2, end + 3.6, z));
      const surface = z < drop.pool
        ? drop.crestY + (drop.floorY - drop.crestY) * smooth(drop.lip - 1.4, drop.pool + 0.6, z) + 0.85
        : gorgePoolLevel(gorge, tier);
      const lipBoost = (1 - smooth(0.0, 4.2, Math.abs(z - drop.lip))) * 2.1;
      const poolBoost = (1 - smooth(0.0, 5.4, Math.abs(z - drop.pool))) * 2.4;
      const sprayReach = 2.6 + lipBoost + poolBoost;
      wet = Math.max(wet, course * (1 - smooth(surface + 0.65, surface + sprayReach, y)));
    }
    return wet;
  }
  return 0;
}

/** Cross-section shared by the landscape mesh, heights and the cascade ribbons. */
export function shapeRiverGorges(x: number, z: number, existing: number): number {
  if (z < FIRST_GORGE_Z || z > LAST_GORGE_Z) return existing;
  for (const gorge of RIVER_GORGES) {
    if (Math.abs(x - gorge.center) > 51) continue;
    const seam = gorgeCenterX(gorge, z);
    const side = x - seam;
    const lateral = Math.abs(side);
    const trailClearance = Math.abs(x - expeditionTrailX(gorge.trail, z));
    const footprint = (1 - smooth(25, 44, lateral)) * smooth(7.5, 17, trailClearance);
    const mirrorWindow = gorge.id === 'mirror-falls' && z > 184 && z < 247;
    if (footprint <= 0 && !mirrorWindow) continue;

    const first = gorge.drops[0];
    const last = gorge.drops[gorge.drops.length - 1];
    const along = smooth(first.lip - 18, first.lip - 7, z) * (1 - smooth(last.pool + 20, last.pool + 30, z));
    let bed = first.crestY;
    let channel = first.width * 0.5;
    for (let tier = 0; tier < gorge.drops.length; tier++) {
      const drop = gorge.drops[tier];
      const inlet = tier ? gorgePoolOutletInset(gorge, tier - 1, side / (drop.width * 0.53)) : 0;
      const lip = drop.lip - inlet * (1 - smooth(drop.width * 0.49, drop.width * 0.85, lateral));
      if (z < lip) break;
      if (z < drop.pool) {
        const fall = smooth(lip, drop.pool, z);
        bed = drop.crestY + (drop.floorY - drop.crestY) * fall;
        channel = drop.width * (0.48 + fall * 0.03);
        break;
      }
      channel = Math.abs(gorgePoolShoreX(gorge, tier, z, side < 0 ? -1 : 1) - seam);
      // Scour beneath the descending jet and leave the upstream sill,
      // downstream lip, lateral rock shelves and water elevations untouched.
      bed = drop.floorY;
      const t = (z - drop.pool) / (gorgePoolEnd(gorge, tier) - drop.pool);
      if (t < 0.93 && lateral < channel) {
        const core = 0.14 * Math.sin(gorge.phase + 1.43 * tier + 2.5 * t);
        const spread = Math.abs(side / channel - core);
        const plunge = smooth(0, 0.34, t) * (1 - smooth(0.41, 0.93, t)) * (1 - smooth(0.03, 0.81, spread));
        bed -= plunge * (1.08 + 0.04 * (drop.crestY - drop.floorY) + 0.018 * drop.width);
      }
    }

    const direction = side < 0 ? -1 : 1;
    const bend = z * 0.128 + gorge.phase + direction * 1.36;
    const fault = Math.sin(bend) * 1.55 + Math.sin(z * 0.31 - side * 0.152) * 0.69;
    const rockRise = smooth(channel + 0.72, channel + 4.95, lateral + fault * 1.03);
    const bench = smooth(channel + 6.0 + Math.cos(bend) * 2.3, channel + 12.6, lateral - fault);
    const exposure = 0.67 + 0.24 * Math.sin(bend) + 0.09 * Math.sin(bend * 2.4 + side * 0.074);
    const bluff = Math.sin(z * 0.087 + gorge.phase + direction) * 3.7;
    const wall = rockRise * gorge.shoulder * (1 + direction * gorge.asymmetry) * exposure + bench * (6.5 + bluff);
    const eroded = wall * (0.89 + Math.sin(z * 0.19 + side * 0.44) * 0.11);
    const terrain = existing + (bed + eroded - existing) * footprint * along;
    if (mirrorWindow) {
      // Keep both standing locations on the shelf. Peel back the gorge-facing lip and its trailing spur.
      const eastOfTrail = x - expeditionTrailX(gorge.trail, z);
      const beyondVista = smooth(gorge.trail.z + 2.3, gorge.trail.z + 5.1, z);
      const besideTrail = smooth(2.3, 8.4, eastOfTrail);
      const behindTrail = smooth(-1.2, 4.2, eastOfTrail) * beyondVista;
      const inward = Math.max(besideTrail, behindTrail);
      const towardGorge = 1 - smooth(-13.4, -5.5, side);
      const reach = smooth(184, 192, z) * (1 - smooth(237, 247, z));
      const ravines = Math.sin(z * 0.38 - x * 0.19) * 1.08 + Math.cos(z * 0.71 + x * 0.37) * 0.58;
      const shoulder = 14.1 + ravines + (1 - smooth(5.5, 14.5, eastOfTrail)) * 12.8;
      const opened = terrain + (Math.min(terrain, shoulder) - terrain) * inward * towardGorge * reach;
      const benchTail = 1 - smooth(0.36, 1, Math.hypot((x - 202.05) / 3.3, (z - 218.85) / 3.0));
      const edge = opened - benchTail * smooth(217.2, 218.5, z) * 0.76;
      // Generously broaden the MIRROR_BASIN_LOOKOUT shelf eastward & northward so BOTH hero boots stand 100% solidly on rock (ZERO overhanging cliff toes!)
      const lookout = 1 - smooth(0.58, 1, Math.hypot((x - (MIRROR_BASIN_LOOKOUT.x + 1.15)) / 5.4, (z - (MIRROR_BASIN_LOOKOUT.z - 0.55)) / 4.4));
      return edge + Math.max(0, MIRROR_BASIN_LOOKOUT.height - edge) * lookout;
    }

    // Cut an open bank on the side of the approach, exposing the lower water from the overlook.
    const uphillSide = Math.sign(gorge.center - gorge.trail.x);
    const fromPath = (x - expeditionTrailX(gorge.trail, z)) * uphillSide;
    const sideCut = smooth(7.7, 17.5, fromPath) * (1 - smooth(30, 39, fromPath));
    const sightline = smooth(last.pool - 2, last.pool + 7, z) * (1 - smooth(gorge.trail.z + 2, gorge.trail.z + 13, z));
    const terrace = smooth(16, 25, Math.hypot(x - gorge.trail.x, z - gorge.trail.z));
    const ledge = last.floorY + 3.8 + Math.sin(z * 0.21 + gorge.phase) * 1.1 + (1 - sideCut) * 5.0;
    const bank = terrain + (Math.min(terrain, ledge) - terrain) * sideCut * sightline * terrace;
    if (gorge.id !== 'golden-rim') return bank;
    // The lookout arch spans the eroded shoulder. Preserve a tongue of the
    // original bench under both piers, with a gentle descent to the lip.
    // Apply this to the actual height field so collision and cover agree.
    const dx = Math.abs(x - (gorge.trail.x - 9.95));
    const dz = z - (gorge.trail.z - 4.2);
    const footing = (1 - smooth(4.3, 8.6, dx)) * smooth(-9, -5.3, dz)
      * (1 - smooth(5.6, 9, dz));
    const grade = gorge.trail.shelfY - 1.55 * (1 - smooth(-1, 6.2, dz));
    return bank + Math.max(0, grade - bank) * footing;
  }
  return existing;
}
