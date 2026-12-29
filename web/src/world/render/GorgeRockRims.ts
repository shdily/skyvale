import { GorgeSurface } from './GorgeSurface';
import { clipStaticRanges, type IndexBlock } from './clipStaticRanges';
import * as THREE from 'three';
import { createPainterlySolid } from './painterly/paint';
import { painterlyAir } from './painterly/air';
import { RIVER_GORGES, gorgeCenterX, gorgePoolLevel, gorgePoolEnd, gorgePoolShoreX, type RiverGorge } from '@/world/graph/riverGorges';
import { gorgeSpillDividers, gorgeSpillSeams } from '@/world/graph/gorgeHydraulics';
import { expeditionTrailX } from '@/world/graph/expeditionLayout';
import type { HeightAt } from './renderedGround';

// Grow in fixed-size pages. A single Array.push on the old gorge-wide
// arrays could trigger a multi-megabyte resize inside an otherwise short
// step. Keep doubles until all ledges, skirts and clearance radii are final.
const PAGE = 3 * 1024;
class RimValues {
  private readonly pages: Float64Array[] = [];
  length = 0;

  push(x: number, y: number, z: number) {
    const i = this.length % PAGE;
    if (!i) this.pages.push(new Float64Array(PAGE));
    const page = this.pages[this.pages.length - 1];
    page[i] = x;
    page[i + 1] = y;
    page[i + 2] = z;
    this.length += 3;
  }

  get(i: number) {
    return this.pages[Math.floor(i / PAGE)][i % PAGE];
  }

  scale(i: number, factor: number) {
    this.pages[Math.floor(i / PAGE)][i % PAGE] *= factor;
  }

  *copyTo(array: THREE.TypedArray): Generator<void> {
    for (let i = 0; i < this.length; i += PAGE) {
      const page = this.pages[i / PAGE];
      array.set(page.subarray(0, Math.min(PAGE, this.length - i)), i);
      yield;
    }
    this.pages.length = 0;
  }
}

class RimBatch {
  readonly positions = new RimValues();
  readonly colors = new RimValues();
  readonly indices = new RimValues();
}

// Sandstone, warm grey granite and lilac shale. Face, broken edge, recess.
const COLORS = [
  ['#876953', '#ceb489', '#473937'],
  ['#716b62', '#b9af96', '#363443'],
  ['#716373', '#bea597', '#393240'],
] as const;

interface BeddingProfile {
  readonly strike: number;
  readonly step: number;
  readonly faultGap: number;
  readonly baseThickness: number;
}

const BEDDING: readonly BeddingProfile[] = [
  { strike: 2.4, step: 2.15, faultGap: 0.72, baseThickness: 0.48 },
  { strike: -3.6, step: 1.85, faultGap: 0.92, baseThickness: 0.44 },
  { strike: 3.9, step: 2.35, faultGap: 0.84, baseThickness: 0.50 },
];

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function mirrorPoolOpening(gorge: RiverGorge, side: number, z: number): number {
  if (gorge.id !== 'mirror-falls' || side > 0) return 0;
  return THREE.MathUtils.smoothstep(z, 193.0, 199.5) * (1 - THREE.MathUtils.smoothstep(z, 214.5, 223.0));
}

function connectCrossSections(batch: RimBatch, first: number, rows: number, samples: number, side: number): void {
  // A deeply buried side can be forty metres high. Its area-weighted normal
  // must not turn the sun-facing shelf inside out. Split the hard folds, but
  // keep every position identical on the two sides of the shared edge.
  const duplicate = (index: number) => {
    const offset = index * 3;
    const result = batch.positions.length / 3;
    batch.positions.push(batch.positions.get(offset), batch.positions.get(offset+1), batch.positions.get(offset+2));
    batch.colors.push(batch.colors.get(offset), batch.colors.get(offset+1), batch.colors.get(offset+2));
    return result;
  };
  const backs: number[] = [];
  for (let i = 0; i <= samples; i++) {
    const back = first + i * rows + rows - 2;
    backs.push(duplicate(back), duplicate(back+1), duplicate(back+2-rows));
  }
  for (let i = 1; i <= samples; i++) {
    for (let row = 0; row < rows; row++) {
      const previous = first + (i - 1) * rows;
      const wall = row >= rows - 2;
      const j = (i - 1) * 3 + row - (rows - 2);
      const a = wall ? backs[j] : previous + row;
      const next = wall ? backs[j+1] : a + 1;
      const b = wall ? backs[j+3] : a + rows;
      const nextB = wall ? backs[j+4] : b + 1;
      if (side > 0) {
        batch.indices.push(a, b, next);
        batch.indices.push(next, b, nextB);
      } else {
        batch.indices.push(a, next, b);
        batch.indices.push(next, nextB, b);
      }
    }
  }
  for (const end of [0, samples]) {
    const at = batch.positions.length / 3;
    for (let i=0;i<rows;i++) duplicate(first + end * rows + i);
    const reverse = (end === 0) !== (side > 0);
    for (let row = 0; row < rows - 2; row++) {
      if (reverse) batch.indices.push(at + row, at + rows - 1, at + row + 1);
      else batch.indices.push(at + row, at + row + 1, at + rows - 1);
    }
  }
}

/** Generate non-uniform strata splits per tier and side so no equal-thickness bands repeat across cliffs. */
function variedCourses(profile: BeddingProfile, seed: number, compact: boolean): number[] {
  const r0 = hash1(seed * 3.17 + 1.3);
  const r1 = hash1(seed * 7.91 + 5.7);
  const r2 = hash1(seed * 11.43 + 9.1);
  const first = THREE.MathUtils.clamp(profile.baseThickness + (r0 - 0.5) * 0.16, 0.34, 0.58);
  if (compact) {
    const mid = THREE.MathUtils.clamp(first + 0.24 + (r1 - 0.5) * 0.10, first + 0.18, 0.84);
    return [0, first, mid, 1];
  }
  const second = THREE.MathUtils.clamp(first + 0.22 + (r1 - 0.42) * 0.15, first + 0.15, 0.82);
  if (second > 0.77 || r2 > 0.58) {
    // 3 bold chunky monolithic courses
    return [0, first, second, 1];
  }
  // 4 varied courses: thick base + narrow wedged ledge + chunky crown
  const third = THREE.MathUtils.clamp(second + 0.12 + r2 * 0.12, second + 0.10, 0.90);
  return [0, first, second, third, 1];
}

/** Split a strata course into 2-3 asymmetric blocks with irregular fracture gap widths. */
function variedBlocks(
  fromZ: number, toZ: number, low: number, twist: number, faultGap: number, compact: boolean,
): Array<[number, number, number]> {
  const startTrim = low * (0.85 + hash1(twist * 2.3) * 1.15);
  const endTrim = low * (0.95 + hash1(twist * 4.7) * 1.25);
  const usableStart = fromZ + startTrim;
  const usableEnd = toZ - endTrim;
  const usable = usableEnd - usableStart;
  if (usable < 4.5) return [[usableStart, usableEnd, 0]];

  const splitCount = !compact && usable > 13.5 && hash1(twist * 6.1) > 0.38 ? 3 : 2;
  // Tightly overlap adjacent strata blocks slightly (+0.45m) so fractured cliff joints show geological depth without hollow dark daylight slits!
  if (splitCount === 2) {
    const ratio = 0.28 + hash1(twist * 3.9) * 0.44;
    const overlap = Math.min(0.42, faultGap * 0.45);
    const joint = usableStart + usable * ratio;
    return [
      [usableStart, joint + overlap, 0],
      [joint - overlap, usableEnd, 1],
    ];
  }
  const rA = 0.22 + hash1(twist * 2.9) * 0.20;
  const rB = 0.56 + hash1(twist * 8.3) * 0.22;
  const overlapA = Math.min(0.40, faultGap * 0.42);
  const overlapB = Math.min(0.44, faultGap * 0.46);
  const jA = usableStart + usable * rA;
  const jB = usableStart + usable * rB;
  return [
    [usableStart, jA + overlapA, 0],
    [jA - overlapA, jB + overlapB, 1],
    [jB - overlapB, usableEnd, 2],
  ];
}

/** Grounded stepped cliff monoliths rooted deep into bedrock so zero thin floating beams occur. */
function* appendBed(batch: RimBatch, heightAt: HeightAt, gorge: RiverGorge, tier: number, side: number,
    fromZ: number, toZ: number, phase: number, palette: (typeof COLORS)[number], profile: BeddingProfile,
    compact: boolean): Generator<void> {
  const drop = gorge.drops[tier];
  const span = Math.max(1, toZ - fromZ);
  const face = new THREE.Color(palette[0]);
  const cap = new THREE.Color(palette[1]);
  const shadow = new THREE.Color(palette[2]);
  const tint = new THREE.Color();
  const courses = variedCourses(profile, phase * 1.37 + tier * 5.1 + side * 2.9, compact);
  const overlooksDeeperChute = gorge.id === 'mirror-falls' && tier === 2 && side > 0;

  for (let course = 0; course < courses.length - 1; course++) {
    const low = courses[course];
    const high = courses[course + 1];
    const twist = phase + course * 2.31 + tier * 0.91;
    const blocks = variedBlocks(fromZ, toZ, low, twist, profile.faultGap, compact);

    for (const [start, end, blockIndex] of blocks) {
      if (end - start < 1.35) continue;
      const count = Math.max(2, Math.ceil((end - start) / (compact ? 5.6 : 2.9)));
      const first = batch.positions.length / 3;
      const roofCuts = compact ? 3 : 7;
      const blockSeed = twist * 1.83 + blockIndex * 3.17;
      const blockOffset = (hash1(blockSeed) - 0.5) * 2.0;
      const blockJut = (hash1(blockSeed + 7.4) - 0.45) * 1.45;
      const blockTilt = (hash1(blockSeed + 13.2) - 0.5) * 2.4;
      const blockShade = 0.92 + hash1(blockSeed + 21.6) * 0.17;

      for (let i = 0; i <= count; i++) {
        yield;
        const t = i / count;
        const z = THREE.MathUtils.lerp(start, end, t);
        const strike = (z - fromZ) / span - 0.5;
        const cavity = Math.sin(z * 0.34 + phase) * 0.72 + Math.cos(z * 0.71 + twist) * 0.52;
        const atEnd = Math.max(0, 1 - Math.min(t, 1 - t) * 4);
        const cut = mirrorPoolOpening(gorge, side, z);
        const axisX = gorgeCenterX(gorge, z);
        let waterRim = z < drop.pool ? drop.width * 0.53 : Math.abs(gorgePoolShoreX(gorge, tier, z, side) - axisX);
        // Smoothly widen cliff rim toward a wider downstream drop (e.g. Mirror tier 2 -> tier 3) so no rock slab pokes into the lower cascade!
        const nextDrop = gorge.drops[tier + 1];
        if (nextDrop && z > drop.pool) {
          const widen = THREE.MathUtils.smoothstep(z, drop.pool, nextDrop.lip);
          waterRim = Math.max(waterRim, THREE.MathUtils.lerp(waterRim, nextDrop.width * 0.56, widen));
        }
        // Give the steep outside bend room before the wider downstream drop.
        const shoulderSetback = overlooksDeeperChute ? 2.9 * THREE.MathUtils.smoothstep(z, drop.lip - 0.7, drop.pool - 0.8) : 0;
        waterRim += shoulderSetback;
        const bank = waterRim + 0.85 + cavity + atEnd * 0.55 + cut * 1.75;
        // Stepped terrace setback ensures every upper course rests solidly atop the lower monolith (zero hanging stalactites).
        const inset = (low * low * 0.55 + low * 0.45) * (profile.step + 2.65) + course * 0.55 + blockJut * 0.72 * (1 - cut * 0.7);
        const displacement = Math.sin(z * 0.21 + twist) * (0.64 + low * 0.40) + atEnd * (0.44 + blockOffset * 0.28);
        const erosion = compact ? 0 : Math.sin(z * 0.46 + twist * 1.9) * Math.cos(z * 0.16 - twist) * (1 - cut * 0.76);
        const lip = Math.max(waterRim + 0.45 + course * 0.85, bank + inset - 0.20 + displacement + erosion * 0.52);
        // Flare cliff base OUTWARD toward the canyon/pool floor so every rock face stays solidly in front of sloped terrain (zero hanging teeth!).
        const toe = Math.max(waterRim - 0.45, lip - (compact ? 0.85 : 1.55) - course * 0.25 + atEnd * 0.35)
          + shoulderSetback * 0.69;

        const frontX = axisX + side * lip;
        const frontGround = heightAt(frontX, z);
        const bed = Math.min(heightAt(axisX + side * bank, z), frontGround) - 1.15;
        const shoulder = heightAt(axisX + side * (waterRim + 5.6), z);
        const stream = THREE.MathUtils.lerp(drop.crestY, drop.floorY, THREE.MathUtils.smoothstep(z, drop.lip, drop.pool));
        const maxCliffTop = Math.min(
          stream + gorge.shoulder * 1.04 + 5.0,
          Math.max(shoulder + 4.8 + Math.cos(phase) * 1.2, stream + 12.6),
        );
        const height = Math.max(5.2, maxCliffTop - bed);
        const bedding = strike * (profile.strike + blockTilt * 0.45) + Math.sin(z * 0.31 + phase) * 0.52;
        const wedge = Math.sin(t * Math.PI) * Math.sin(twist * 1.3) * Math.min(1.6, height * 0.085);

        const depth = Math.min(9.6 + high * 1.4, Math.max(4.4,
          Math.abs(axisX - expeditionTrailX(gorge.trail, z)) - lip - 6.8));
        const back = axisX + side * (lip + depth);
        const bedrock = heightAt(back, z);

        // Ground EVERY course solidly down past the bottommost gorge floor so ZERO hanging rock blades or stalactites exist.
        const deepFloorY = gorge.drops[gorge.drops.length - 1].floorY;
        const hillEnvelope = Math.max(frontGround, bedrock) + (course === 0 ? 5.2 : 3.6);
        const normalTop = Math.min(hillEnvelope, bed + height * high + bedding + blockOffset * 0.50 + wedge);
        const groundedFloor = Math.min(bed - 3.8, drop.floorY - 4.0, deepFloorY - 4.5, frontGround - 3.8, bedrock - 3.2);
        const normalBottom = groundedFloor;
        const clearTop = Math.min(normalTop, stream + (2.0 + high * 1.45));
        const top = THREE.MathUtils.lerp(normalTop, clearTop, cut);
        const bottom = Math.min(top - 1.45, THREE.MathUtils.lerp(normalBottom, stream - 4.0, cut));

        const lipZ = z + (0.26 + low * 0.32) * blockOffset;
        const thickness = Math.max(1.15, top - bottom);
        const bevelDrop = compact ? Math.min(0.65, thickness * 0.22)
          : Math.min(thickness * 0.34, Math.max(0.32, (0.58 + 0.44 * (1 + erosion) + atEnd * 0.38) * (1 - cut * 0.46)));
        const midX = axisX + side * (Math.max(waterRim - 0.15, lip - 0.52) + erosion * 0.38 + atEnd * 0.22 + shoulderSetback * 0.32);
        const backTop = Math.min(top - 0.22, Math.max(bottom + 0.45, bedrock - 0.12));
        const backBottom = Math.min(bottom - 1.45, bedrock - 2.95);

        // The top of a stratum is a broken bench, not a diagonal strip
        // spanning the full distance to the hillside. The joint meanders
        // along strike. Interior cuts leave the existing rim and toe fixed.
        const crestX = axisX + side * (lip + 0.68 + cavity * 0.16);
        const roof: number[][] = [];
        const joint = .45 + .082 * Math.sin(z * .41 + blockSeed);
        for (let j = 1; j <= roofCuts; j++) {
          const u = j / (roofCuts + 1);
          const q = u + Math.sin(u*Math.PI) * (joint-.5);
          const xx = THREE.MathUtils.lerp(crestX, back, q);
          const zz = THREE.MathUtils.lerp(lipZ+.14, z+.18, q);
          const gouge = Math.abs(u-.5)<.04 ? .43 : 0;
          const cut = Math.sin(q*Math.PI) * (.34*Math.sin(xx*.78+zz*.46+blockSeed)
            + .20*Math.cos(zz*1.73-xx*.42+phase) - gouge);
          roof.push([xx,THREE.MathUtils.lerp(top,backTop,q)+cut,zz]);
        }
        const points = [
          [axisX + side * toe, bottom, z],
          ...(!compact ? [[midX, bottom + thickness * (0.36 + erosion * 0.14), z + atEnd * blockOffset * 0.46]] : []),
          [axisX + side * (lip + 0.18 + atEnd * 0.16), top - bevelDrop, lipZ],
          [crestX, top, lipZ + 0.14],
          ...roof,
          [back, backTop, z + 0.18],
          [back, backBottom, z - 0.22],
        ];
        for (const [row, [x, y, zz]] of points.entries()) {
          batch.positions.push(x, y, zz);
          const surface = row === points.length - 1 ? 4 : Math.min(3, compact ? row : row - 1);
          if (row === 0) tint.copy(shadow).lerp(face, 0.38 + high * 0.22);
          else if (surface === 0) tint.copy(shadow).lerp(face, 0.62 + erosion * 0.18);
          else if (surface === 1) tint.copy(face).lerp(shadow, 0.16 + 0.34 * atEnd);
          else if (surface === 4) tint.copy(shadow).lerp(face, 0.34);
          else tint.copy(face).lerp(cap, surface === 2 ? 0.46 + 0.14 * blockOffset - atEnd * 0.18 : 0.26);
          // Darken lower feet and deep fractures for strong painterly value separation.
          const footShadow = THREE.MathUtils.lerp(0.84, 1.05, high);
          tint.multiplyScalar(blockShade * footShadow);
          batch.colors.push(tint.r, tint.g, tint.b);
        }
      }
      connectCrossSections(batch, first, (compact ? 5 : 6) + roofCuts, count, side);
      yield;
    }
  }
}

/** Chunky grounded shoulder buttresses emerging solidly from the upper canyon rim (replaces thin floating beams). */
function* appendShoulderButtresses(batch: RimBatch, heightAt: HeightAt, gorge: RiverGorge, tier: number,
    side: number, phase: number, palette: (typeof COLORS)[number], compact: boolean): Generator<void> {
  const drop = gorge.drops[tier];
  const underLookout = gorge.id === 'mirror-falls' && side < 0 && tier === 3;
  const extent = gorgePoolEnd(gorge, tier) - drop.lip;
  const count = compact ? 2 : 3;
  for (let b = 0; b < count; b++) {
    const seed = phase * 2.13 + b * 4.71 + tier * 3.3;
    const along = (b + 0.28 + hash1(seed) * 0.44) / count;
    const z = drop.lip + extent * along;
    const axis = gorgeCenterX(gorge, z);
    const rim = Math.abs(gorgePoolShoreX(gorge, tier, z, side) - axis);
    const clearance = Math.abs(axis - expeditionTrailX(gorge.trail, z));
    const desiredOffset = rim + (underLookout ? 3.9 : 7.8) + hash1(seed + 1.9) * 3.8;
    const towardTrail = side === Math.sign(gorge.trail.x - gorge.center);
    if (towardTrail && desiredOffset > clearance - 9.2) continue;
    const x = axis + side * desiredOffset;
    // Never place a Mirror tier-2 east shoulder crag inside the wider tier-3 waterfall chute.
    if (gorge.id === 'mirror-falls' && tier === 2 && side > 0 && desiredOffset < 16.5) continue;
    const width = (underLookout ? 2.1 : 2.9) + hash1(seed + 3.7) * 2.4;
    const depth = (underLookout ? 2.4 : 3.2) + hash1(seed + 6.1) * 2.8;
    const rise = underLookout ? 2.8 + hash1(seed + 8.3) * 1.5 : 5.4 + hash1(seed + 8.3) * 4.2;
    const deepFloorY = gorge.drops[gorge.drops.length - 1].floorY;
    yield* appendCrag(batch, heightAt, [x, z], [width, depth, rise], seed, palette, compact, true, Math.min(drop.floorY, deepFloorY) - 3.6);
  }
}

// A buried skirt can span the entire height of several pools. Break up
// those long triangles with courses cut back into the original envelope.
// Each course shares its two boundary rings with its neighbours.
function* cutBenches(batch: RimBatch, first: number, sides: number, count: number, phase: number,
    x: number, z: number, width: number): Generator<void> {
  const {positions: p, colors: c, indices} = batch;
  let last = first;
  for (let row = 0; row <= count * 3; row++) {
    yield;
    const top = row === count * 3;
    const next = top ? first + sides : p.length / 3;
    const bed = Math.floor(row / 3);
    const lip = row % 3;
    const seed = phase + bed * 3.64;
    const cut = [0.04, 0.21, 0.12][lip] * (.73 + .4 * hash1(seed));
    const tone = [1.12, .72, .97][lip];
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      if (!top) {
        const a = (first + j) * 3;
        const b = a + sides * 3;
        const angle = j * Math.PI * 2 / sides;
        const dip = .18 * Math.cos(angle + phase) + .083 * Math.sin(angle * 4 + seed);
        const t = (bed + [.34, .42, .62][lip] + dip + .13 * (hash1(seed) - .5)) / count;
        const fissure = Math.sin(3 * angle + seed) + .42 * Math.cos(7 * angle + phase);
        const inset = cut * THREE.MathUtils.smoothstep(fissure, -1.52, .51) * Math.min(1, 6 / width);
        const px = THREE.MathUtils.lerp(p.get(a), p.get(b), t);
        const pz = THREE.MathUtils.lerp(p.get(a+2), p.get(b+2), t);
        p.push(px + (x-px)*inset, THREE.MathUtils.lerp(p.get(a+1),p.get(b+1),t), pz + (z-pz)*inset);
        const wash = 1 + (tone-1) * Math.min(1, inset*14);
        c.push(THREE.MathUtils.lerp(c.get(a), c.get(b), t) * wash,
          THREE.MathUtils.lerp(c.get(a + 1), c.get(b + 1), t) * wash,
          THREE.MathUtils.lerp(c.get(a + 2), c.get(b + 2), t) * wash);
      }
      indices.push(last+j, next+j, last+k);
      indices.push(last+k, next+j, next+k);
    }
    last = next;
  }
}

// Low shards grow out of the sampled walking surface. The submerged
// skirt reaches below the lowest corner even at the break of a slope.
function* appendShingle(batch: RimBatch, heightAt: HeightAt, gorge: RiverGorge,
    palette: (typeof COLORS)[number], compact: boolean): Generator<void> {
  const tint = new THREE.Color(palette[1]);
  const dark = new THREE.Color(palette[0]);
  function cluster(x: number, z: number, seed: number, size: number, level: number) {
    for (let i = 0; i < (compact ? 5 : 11); i++) {
      const id = seed + i * 7.73;
      const px = x + (hash1(id)-.5)*size*6;
      const pz = z + (hash1(id+1)-.5)*size*8;
      const py = heightAt(px,pz);
      if (py < level-.12 || py > level+2.5) continue;
      const radius = size * (.11 + .73 * hash1(id+2)**2);
      const rim = batch.positions.length/3;
      const n = 5 + i % 3;
      const points = [];
      let foot = py, high = py;
      for (let j = 0; j < n; j++) {
        const theta = (j + .19 * hash1(id+j)) * Math.PI * 2 / n;
        const dx = radius * Math.cos(theta);
        const dz = radius * .69 * Math.sin(theta);
        const y = heightAt(px+dx,pz+dz);
        foot = Math.min(y,foot);
        high = Math.max(y,high);
        points.push({dx,dz});
      }
      if (high-foot > radius*1.15) continue;
      const color = dark.clone().lerp(tint,hash1(id+8));
      for (let j = 0; j < n; j++) {
        const {dx,dz} = points[j];
        const a = rim+2*j, b = rim+2*((j+1)%n);
        const bevel = .48+.33*hash1(id-j);
        batch.positions.push(px+dx,foot-radius*.32,pz+dz);
        batch.positions.push(px+dx*bevel,py+radius*.46+.21*dx,pz+dz*bevel);
        batch.colors.push(color.r*.4,color.g*.4,color.b*.4);
        batch.colors.push(color.r,color.g,color.b);
        batch.indices.push(a,a+1,b);
        batch.indices.push(b,a+1,b+1);
        if (j > 0 && j < n-1) batch.indices.push(rim+1,b+1,a+1);
      }
    }
  }
  for (const [tier,drop] of gorge.drops.entries()) {
    for (const side of [-1,1]) for (let i = 0; i < 5; i++) {
      const z = THREE.MathUtils.lerp(drop.pool,gorgePoolEnd(gorge,tier),(i+.5)/5);
      const seed = gorge.phase + tier*41 + side*17 + i;
      cluster(gorgePoolShoreX(gorge,tier,z,side),z,seed,.36+.48*hash1(seed),drop.floorY);
      yield;
    }
  }
  if (gorge.id === 'mirror-falls') {
    for (let i = 0; i < 28; i++) {
      cluster(206.6 + .89*Math.sin(i*.47),211+i,72+i*2.3,.11+.16*hash1(i),38.3);
      yield;
    }
  }
}

function* appendCrag(batch: RimBatch, heightAt: HeightAt, center: readonly [number, number],
    size: readonly [number, number, number], phase: number, palette: (typeof COLORS)[number],
    compact: boolean, deeplyRooted = false, minFloorY?: number, insetSkirt = false, hero = false,
    escarpment = false): Generator<void> {
  const [x, z] = center;
  const [width, depth, rise] = size;
  const ground = heightAt(x, z);
  // Keep crown elevation anchored to actual terrain height while plunging only the basal skirt to minFloorY.
  const base = ground - rise * (deeplyRooted ? 0.72 : 0.66);
  const start = batch.positions.length / 3;
  const hasRelief = hero && !compact;
  const sides = compact ? (escarpment ? 12 : 6) : hasRelief ? 64 : 24;
  // Preserve the crown silhouette when subdividing a deep foundation.
  // Carry the stepped shoulder and the inclined cap through both quality
  // levels. The bottom two rings are foundations, buried below the cliff.
  const baseBevels = escarpment
    ? (compact ? [1.14,1.04,.97,.92,.74,.70,.51,.43,.24]
      : [1.32,1.25,1.19,1.11,1.06,1.03,.99,.96,.92,.76,.74,.70,.55,.51,.43,.24])
    : compact
    ? [1.14, 0.92, 0.56]
    : [1.32, 1.25, 1.19, 1.13, 1.07, 1.01, 0.96, 0.90, 0.84, 0.78, 0.70, 0.61, 0.50, 0.38, 0.24, 0.10];
  const baseBands = escarpment
    ? (compact ? [0,.08,.16,.57,.625,.79,.845,.955,1]
      : [0,.08,.16,.235,.29,.36,.43,.50,.57,.625,.69,.79,.845,.90,.955,1])
    : compact
    ? [0, 0.48, 1]
    : [0, 0.08, 0.16, 0.24, 0.32, 0.40, 0.48, 0.56, 0.64, 0.71, 0.78, 0.84, 0.89, 0.94, 0.975, 1.0];
  const subdivide = (values: number[]) => hasRelief
    ? values.flatMap((value, index) => index >= 2 && index < values.length - 1 ? [value, (value + values[index + 1]) * 0.5] : [value])
    : values;
  const bevels = subdivide(baseBevels);
  const bands = subdivide(baseBands);
  const body = new THREE.Color(palette[0]);
  const face = new THREE.Color(palette[1]);
  const seam = new THREE.Color(palette[2]);
  const color = new THREE.Color();
  const blockTone = 0.91 + hash1(phase * 3.1) * 0.18;

  const breakRing = deeplyRooted ? 2 : 1;
  const skirt = start + (breakRing - 1) * sides;
  let benches = 0;
  for (const [ring, scale] of bevels.entries()) {
    yield;
    const height = bands[ring];
    const isTopRing = ring === bevels.length - 1;
    const isNearTop = ring >= bevels.length - 3;
    for (let side = 0; side < sides; side++) {
      // Strictly periodic integer harmonics of `angle` ensure C-infinity seam continuity at side=0/sides (ZERO vertical zipper seam!)
      const angle = (side / sides) * Math.PI * 2 + phase * 0.37;
      const chipAmp = isTopRing ? 0.22 : isNearTop ? 0.56 : 1.0;
      // Sculpted angular granite arêtes & stepped sedimentary benches (replaces smooth thumb/clay blob monolith!)
      const ridgeA = 1.0 - Math.abs(Math.sin(angle * 2.0 + phase + height * 1.1));
      const ridgeB = 1.0 - Math.abs(Math.cos(angle * 3.0 - phase * 1.3 + height * 2.2));
      const strataLedge = compact ? 0 : Math.sin(height * Math.PI * 8.0 + phase) * 0.048 * (1 - height * 0.45);
      const joint = Math.cos(angle + phase) + .28 * Math.sin(3 * angle + phase);
      const split = escarpment ? .24 * THREE.MathUtils.smoothstep(joint, .32, .62)
        * THREE.MathUtils.smoothstep(height, .25, .68) : 0;
      const chip = 0.88 + strataLedge - split + (0.18 * ridgeA * ridgeA + 0.11 * ridgeB + 0.06 * Math.sin(angle * 5.0 + height * 3.2)) * chipAmp;
      // A flared buried foot breaks through a steep gully as a long grazing wedge.
      // Keep those foundations inside the bluff while preserving ledges higher up.
      const inset = insetSkirt ? THREE.MathUtils.lerp(0.48, 1, THREE.MathUtils.smoothstep(height, 0.06, 0.34)) : 1;
      const tx = x + Math.cos(angle) * width * scale * chip * inset + height * Math.sin(phase) * width * 0.18;
      const tz = z + Math.sin(angle) * depth * scale * chip * inset + height * Math.cos(phase) * depth * 0.16;
      const crownSculpt = escarpment
        ? rise * height * (.067*Math.sin(angle + phase) + .032*Math.cos(2*angle - phase) - .18*split)
        : isTopRing
        ? Math.sin(angle * 2.0 + phase) * rise * 0.055 + Math.cos(angle * 3.0 - phase) * rise * 0.035
        : Math.sin(angle * 3.0 + phase + height * 3.2) * rise * (ring ? 0.058 : 0.022) * height;
      // A narrow divider is tall compared with its cap. Limit relief by
      // cap width so the final ring cannot fold back into a needle.
      const ty = base + height * rise + crownSculpt * Math.min(1, Math.min(width,depth)*2.1/rise);
      // Anchor EVERY ring === 0 skirt vertex uniformly down to minFloorY so steep overhanging cliffs NEVER tear into hanging sawtooth triangles!
      const uniformBaseFloor = Math.min(ground - rise * (deeplyRooted ? 1.18 : 0.95), minFloorY !== undefined ? minFloorY - 3.2 : Infinity);
      const yOut = ring === 0
        ? Math.min(ty, uniformBaseFloor)
        : ring === 1 && deeplyRooted
          ? Math.min(ty, uniformBaseFloor + Math.max(1.8, rise * 0.22))
          : ty;
      batch.positions.push(tx, yOut, tz);
      color.copy(body).lerp(face, 0.14 + height * 0.38 + 0.12 * Math.sin(phase + angle * 2.0 + height * 2.5));
      if ((height === 0.32 || height === 0.71) && !compact) color.lerp(seam, 0.26);
      if (ring === 0) color.lerp(seam, 0.55);
      // Darken wet shoreline rock bases near Mirror plunge-pool level (y < 14.2) for crisp water contact.
      if (minFloorY !== undefined && minFloorY < 10.2 && yOut < 14.0) {
        const wetFoot = 1 - THREE.MathUtils.smoothstep(yOut, 11.6, 14.0);
        color.multiplyScalar(1 - wetFoot * 0.28);
      }
      color.multiplyScalar(blockTone);
      batch.colors.push(color.r, color.g, color.b);
      if (ring === 0) continue;
      const upper = start + ring * sides;
      if (ring === breakRing) {
        if (side === 0) {
          const span = yOut - batch.positions.get(skirt*3+1);
          benches = Math.min(compact ? 4 : 10, Math.floor(span / (compact ? 9 : 5.8)));
        }
        if (benches) continue;
      }
      const lower = upper - sides;
      const next = (side + 1) % sides;
      batch.indices.push(lower + side, upper + side, lower + next);
      batch.indices.push(lower + next, upper + side, upper + next);
    }
  }
  if (benches) yield* cutBenches(batch, skirt, sides, benches, phase, x, z, Math.max(width,depth));
  const rim = start + (bevels.length - 1) * sides;
  if (escarpment) {
    // Radial cuts stay inside the notched outline. A fan rooted on one
    // edge would stretch a triangle across the missing shoulder.
    const top = batch.positions.length / 3;
    batch.positions.push(x + Math.sin(phase)*width*.18, base + rise, z + Math.cos(phase)*depth*.16);
    color.copy(face).multiplyScalar(blockTone);
    batch.colors.push(color.r, color.g, color.b);
    for (let i = 0; i < sides; i++) batch.indices.push(top, rim + (i+1)%sides, rim + i);
    return;
  }
  for (let i = 1; i < sides - 1; i++) batch.indices.push(rim, rim + i + 1, rim + i);
}

function* appendRimCap(batch: RimBatch, center: readonly [number, number], topY: number,
    size: readonly [number, number, number], phase: number, palette: (typeof COLORS)[number], compact: boolean): Generator<void> {
  const [x, z] = center;
  const [width, depth, thickness] = size;
  const start = batch.positions.length / 3;
  const sides = compact ? 6 : 14;
  const bevels = compact ? [1.22, 0.96, 0.68] : [1.28, 1.12, 0.94, 0.72];
  const bands = compact ? [0, 0.72, 1] : [0, 0.56, 0.84, 1];
  const body = new THREE.Color(palette[0]);
  const cap = new THREE.Color(palette[1]);
  const seam = new THREE.Color(palette[2]);
  const color = new THREE.Color();
  for (const [ring, scale] of bevels.entries()) {
    yield;
    const h = bands[ring];
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2 + phase * 0.43;
      const chip = 1 + 0.20 * Math.sin(side * 4.7 + phase) + 0.11 * Math.cos(side * 3.1 - phase);
      const tx = x + Math.cos(angle) * width * scale * chip;
      const tz = z + Math.sin(angle) * depth * scale * chip;
      const shelf = Math.sin(side * 2.5 + phase) * 0.12 * h;
      const ty = topY - thickness * (1 - h) + shelf;
      batch.positions.push(tx, ty, tz);
      color.copy(body).lerp(cap, 0.18 + h * 0.36 + 0.10 * Math.sin(phase + side * 2.1));
      if (ring === 0) color.lerp(seam, 0.52);
      batch.colors.push(color.r, color.g, color.b);
      if (ring === 0) continue;
      const upper = start + ring * sides;
      const lower = upper - sides;
      const next = (side + 1) % sides;
      batch.indices.push(lower + side, upper + side, lower + next);
      batch.indices.push(lower + next, upper + side, upper + next);
    }
  }
  const rim = start + (bevels.length - 1) * sides;
  for (let i = 1; i < sides - 1; i++) batch.indices.push(rim, rim + i + 1, rim + i);
}

function* appendSpillRidges(batch: RimBatch, heightAt: HeightAt, gorge: RiverGorge, tier: number,
    palette: (typeof COLORS)[number], compact: boolean): Generator<void> {
  const drop = gorge.drops[tier];
  const steps = compact ? [0, 0.20, 0.52, 0.88] : [0, 0.10, 0.24, 0.42, 0.62, 0.82, 0.96];
  const sections = steps.map((t) => gorgeSpillSeams(gorge, tier, t));
  const tint = new THREE.Color();
  const base = new THREE.Color(palette[0]);
  const dark = new THREE.Color(palette[2]);
  const lit = new THREE.Color(palette[1]);
  for (let divider = 0; divider < sections[0].length; divider++) {
    const first = batch.positions.length / 3;
    const side = Math.cos(gorge.phase + tier + divider) > 0 ? 1 : -1;
    for (const [i, t] of steps.entries()) {
      yield;
      const { x, z, halfWidth } = sections[i][divider];
      const ground = heightAt(x, z);
      const plungeRoot = Math.min(
        ground - 4.2, heightAt(x - halfWidth, z) - 2.0, heightAt(x + halfWidth, z) - 2.0, drop.floorY - 4.0,
      );
      // Smoothly tapered stepped fracture rhythm (tucked cleanly beneath upstream waterfall lip at i === 0 so ZERO triangular rock shard pokes through the Mirror Falls crest!)
      const lipTuck = THREE.MathUtils.smoothstep(t, 0.0, 0.22);
      const stepJag = ((i % 2 === 0 ? 0.52 : -0.36) + Math.sin(i * 3.15 + gorge.phase + tier) * 0.36) * lipTuck;
      const crest = Math.sin(Math.min(1, t * 1.06) * Math.PI) * (2.65 + divider * 0.42) * lipTuck + stepJag - (1 - lipTuck) * 0.45;
      const extent = halfWidth * (i === 0 ? 0.36 : 1.08) * (0.90 + (i % 2) * 0.14);
      const wetDark = t > 0.55 ? 0.72 : 1.0;
      const ridgeShift = side * extent * (0.22 + (i % 2) * 0.12) * lipTuck;
      const points = [
        [x - extent * 1.04, plungeRoot],
        [x - extent * 1.08, ground + crest * 0.22],
        [x - extent * 0.38 + ridgeShift * 0.4, ground + crest * 0.86],
        [x + ridgeShift, ground + crest + 0.24 * lipTuck],
        [x + extent * 0.46 + ridgeShift * 0.3, ground + crest * 0.60],
        [x + extent * 1.00, ground + crest * 0.26],
        [x + extent * 1.06, plungeRoot],
      ];
      for (const [row, [px, y]] of points.entries()) {
        batch.positions.push(px, y, z + (row === 3 ? -0.58 : row === 2 ? -0.22 : row === 4 ? 0.08 : 0.28));
        // Strong sunlit-left vs deep-shadow-right cleavage plane contrast.
        if (row === 2 || row === 3) tint.copy(base).lerp(lit, row === 3 ? 0.62 : 0.40);
        else tint.copy(base).lerp(dark, row === 4 ? 0.48 : row === 0 || row === 6 ? 0.74 : 0.58);
        tint.multiplyScalar(wetDark);
        batch.colors.push(tint.r, tint.g, tint.b);
      }
    }
    connectCrossSections(batch, first, 7, steps.length - 1, 1);
    yield;
    // The downstream face of the divider meets the scoured bed. Continue
    // its strike into the shallows with a broken apron, then smaller chips.
    const toe = gorgeSpillSeams(gorge, tier, 1)[divider];
    const level = gorgePoolLevel(gorge, tier);
    if (level > 0) {
      const seed = gorge.phase + tier * 5.7 + divider * 11;
      const width = Math.min(1.45, toe.halfWidth * 1.58);
      const start = batch.colors.length;
      const chips = compact ? 5 : 15;
      for (let i = 0; i < chips; i++) {
        yield;
        const h = seed + i * 4.73;
        const spread = i === 0 ? 0 : (i % 2 ? -1 : 1) * (.32 + hash1(h) * .86);
        const reach = i === 0 ? -.4 : hash1(h + 1.7) * (i < 5 ? .94 : 1.78);
        const x = toe.x + width * (spread + reach * .14 * side);
        const z = toe.z + reach;
        const size = width * (i === 0 ? .99 : i < 5 ? .36 + .28 * hash1(h + .7) : .10 + .24 * hash1(h + 2));
        const bed = heightAt(x, z);
        const crown = Math.min(level + size * .33, bed + .09 + size * .68);
        if (bed > level + .22 || crown < bed + .04) continue;
        yield* appendRimCap(batch, [x, z], crown, [size, size * (.58 + .45 * hash1(h + 4)), crown - bed + .45 + size * .5],
          h, palette, compact);
      }
      // Wet slate near the impact, cooler and less chalky than the dry cap.
      for (let i = start; i < batch.colors.length; i += 3) {
        batch.colors.scale(i, .52);
        batch.colors.scale(i + 1, .68);
        batch.colors.scale(i + 2, .78);
      }
    }
  }
}

// Preserve Three's indexed face order, C-B cross A-B, Float32 rounding
// after each contribution, and box-centred bounding sphere. These gorges
// have no morph targets. Each step touches only a small contiguous range.
function* finishRim(geometry: THREE.BufferGeometry, batch: RimBatch, region: number,
    waterlines: { from: number; to: number; level: number }[]): Generator<void,IndexBlock[]> {
  const count = batch.positions.length / 3;
  const position = new THREE.Float32BufferAttribute(count * 3, 3);
  geometry.setAttribute('position', position);
  yield* batch.positions.copyTo(position.array);

  // The divider and its submerged chips share one waterline per pool.
  const levels = new Float32Array(count).fill(-100);
  for (const { from, to, level } of waterlines) levels.fill(level, from, to);
  geometry.setAttribute('poolLevel', new THREE.BufferAttribute(levels, 1));
  yield;

  const index = count >= 65536
    ? new THREE.Uint32BufferAttribute(batch.indices.length, 1)
    : new THREE.Uint16BufferAttribute(batch.indices.length, 1);
  geometry.setIndex(index);
  yield* batch.indices.copyTo(index.array);

  const p = position.array, faces = index.array;
  const n = new Float32Array(p.length);
  const normal = new THREE.BufferAttribute(n, 3);
  geometry.setAttribute('normal', normal);
  // Bound each existing normal-generation slice while its three corners
  // are hot. Preserve the original index stream and collision geometry.
  const blocks: IndexBlock[] = [];
  const stride = 3 * 256;
  let box!: THREE.Box3;
  for (let i = 0; i < faces.length; i += 3) {
    if (i % stride === 0) {
      yield;
      box = new THREE.Box3();
      blocks.push({start:i, end:Math.min(i+stride,faces.length), box});
    }
    const a = 3 * faces[i], b = 3 * faces[i + 1], c = 3 * faces[i + 2];
    box.min.x = Math.min(box.min.x,p[a],p[b],p[c]);
    box.min.y = Math.min(box.min.y,p[a+1],p[b+1],p[c+1]);
    box.min.z = Math.min(box.min.z,p[a+2],p[b+2],p[c+2]);
    box.max.x = Math.max(box.max.x,p[a],p[b],p[c]);
    box.max.y = Math.max(box.max.y,p[a+1],p[b+1],p[c+1]);
    box.max.z = Math.max(box.max.z,p[a+2],p[b+2],p[c+2]);
    if (i+3 === blocks[blocks.length-1].end) box.expandByScalar(.05);
    const ax = p[a] - p[b], ay = p[a + 1] - p[b + 1], az = p[a + 2] - p[b + 2];
    const cx = p[c] - p[b], cy = p[c + 1] - p[b + 1], cz = p[c + 2] - p[b + 2];
    const x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax;
    n[a] += x; n[a + 1] += y; n[a + 2] += z;
    n[b] += x; n[b + 1] += y; n[b + 2] += z;
    n[c] += x; n[c + 1] += y; n[c + 2] += z;
  }

  const point = new THREE.Vector3();
  const bounds = new THREE.Box3();
  for (let i = 0; i < count; i++) {
    if (i % 256 === 0) yield;
    point.fromBufferAttribute(normal, i).normalize().toArray(n, i * 3);
    bounds.expandByPoint(point.fromBufferAttribute(position, i));
  }
  normal.needsUpdate = true;
  geometry.boundingBox = bounds;
  const sphere = new THREE.Sphere();
  bounds.getCenter(sphere.center);
  let maxRadiusSq = 0;
  // paintSolid's rock parameters, with the final tint supplied directly
  // by the cliff courses instead of an intermediate white vertex buffer.
  const kind = new Float32Array(count * 4);
  const seed = ((region + 1) * 7.31) % 50;
  for (let i = 0; i < count; i++) {
    if (i % 256 === 0) yield;
    const d = point.fromBufferAttribute(position, i).distanceToSquared(sphere.center);
    maxRadiusSq = Math.max(maxRadiusSq, d);
    kind[i * 4] = 1;
    kind[i * 4 + 1] = .65;
    kind[i * 4 + 2] = seed;
    kind[i * 4 + 3] = .46;
  }
  sphere.radius = Math.sqrt(maxRadiusSq);
  geometry.boundingSphere = sphere;
  const tint = new THREE.Float32BufferAttribute(count * 3, 3);
  geometry.setAttribute('tint', tint);
  geometry.setAttribute('kind', new THREE.BufferAttribute(kind, 4));
  yield* batch.colors.copyTo(tint.array);
  return blocks;
}

const DEFER_RIMS = Symbol('defer-rims');

/** Grounded sculpted rock monoliths and varied cliff strata, merged once per gorge. */
export class GorgeRockRims {
  readonly surface = new GorgeSurface();
  readonly group = new THREE.Group();
  // Visual clearance only. The upstream face is not part of the walking mesh.
  readonly outcrops: { x: number; z: number; radius: number }[] = [];
  readonly obstacles: { x: number; z: number; radius: number }[] = [];
  private readonly material = createPainterlySolid(painterlyAir(), undefined, true);
  private readonly rocks: THREE.BufferGeometry[] = [];

  constructor(heightAt: HeightAt, compact: boolean, defer?: typeof DEFER_RIMS) {
    this.group.name = 'cut-gorge-stone';
    if (defer === DEFER_RIMS) return;
    const steps = this.populate(heightAt, compact);
    while (!steps.next().done) { /* Keep the synchronous constructor for CPU tools. */ }
  }

  static *assemble(heightAt: HeightAt, compact: boolean): Generator<void, GorgeRockRims> {
    const rims = new GorgeRockRims(heightAt, compact, DEFER_RIMS);
    return yield* rims.populate(heightAt, compact);
  }

  private *populate(heightAt: HeightAt, compact: boolean): Generator<void, GorgeRockRims> {
    let complete = false;
    try {
      yield;
      yield* this.build(heightAt, compact);
      complete = true;
      return this;
    } finally {
      // Also reached by return() while delegating to a bed or a surface scan.
      if (!complete) this.dispose();
    }
  }

  private *build(heightAt: HeightAt, compact: boolean): Generator<void> {
    for (const [region, gorge] of RIVER_GORGES.entries()) {
      const waterlines: { from: number; to: number; level: number }[] = [];
      const batch = new RimBatch();
      let seawardRange: [number, number] | undefined;
      const strata: [number, number][] = [];
      for (const [tier, drop] of gorge.drops.entries()) {
        const bankStart = batch.positions.length / 3;
        for (const side of [-1, 1]) {
          const phase = gorge.phase + tier * 2.71 + side * 1.62;
          const span = gorgePoolEnd(gorge, tier) - drop.lip;
          const seam = drop.lip + span * (0.48 + Math.sin(phase) * 0.20);
          const bankZ = drop.lip + Math.sin(phase) * 2.2;
          const towardPath = side === Math.sign(gorge.trail.x - gorge.center);
          const end = drop.lip + span * (towardPath ? 0.93 : 1.03);
          yield* appendBed(batch, heightAt, gorge, tier, side, bankZ - 2.4, end, phase, COLORS[region], BEDDING[region], compact);
          if (tier < 2 || (!towardPath && tier === 2)
              || (gorge.id === 'mirror-falls' && towardPath && tier === 3)
              || (gorge.id === 'amethyst-coast' && !towardPath && tier === 3)) {
            yield* appendShoulderButtresses(batch, heightAt, gorge, tier, side, phase, COLORS[region], compact);
          }
          const opening = mirrorPoolOpening(gorge, side, seam + 0.8);
          const nextFloor = gorge.drops[Math.min(gorge.drops.length - 1, tier + 1)].floorY;
          const bankOffset = gorge.id === 'mirror-falls' && tier === 2 && side > 0
            ? Math.max(drop.width * 0.55 + 4.4, 18.6) : drop.width * 0.55 + 4.4;
          yield* this.addBank(batch, heightAt, gorge, COLORS[region], seam + 0.8, side, bankOffset,
            [2.9, 3.8, THREE.MathUtils.lerp(7.2 + 1.8 * Math.sin(phase), 1.75, opening)], phase, compact, Math.min(drop.floorY, nextFloor) - 3.6);
        }
        const from = batch.positions.length / 3;
        // The outcrop in front of the upper bench belongs to the bank,
        // not the summit. Do not change the spill dividers or the shingle.
        if (gorge.id === 'golden-rim') strata.push([bankStart, from]);
        yield* appendSpillRidges(batch, heightAt, gorge, tier, COLORS[region], compact);
        const to = batch.positions.length / 3;
        if (to > from) waterlines.push({ from, to, level: gorgePoolLevel(gorge, tier) });
        for (const [i, rock] of gorgeSpillDividers(gorge, tier).entries()) {
          yield* appendCrag(batch, heightAt, [rock.x, rock.z], [rock.halfWidth * 1.06, rock.halfDepth * 1.05, 9.2 + 1.45 * i],
            gorge.phase + tier * 1.73 + i * 2.86, COLORS[region], compact, true, drop.floorY);
          this.obstacles.push({ x: rock.x, z: rock.z, radius: Math.max(rock.halfWidth, rock.halfDepth) });
        }
      }
      if (gorge.id === 'mirror-falls') {
        // Bold grounded plunge-pool shoreline boulders anchoring BOTH west & east cliff walls straight into the water
        // (replaces tiny pointy clipping tips in the east foam!).
        // On the left branch of the second drop the channel bed grazes
        // the falling sheet. A wet rib meets the divider below the lip.
        yield* appendCrag(batch, heightAt, [230.3,163.75], [2.08,2.15,13.8],
          32.6, COLORS[region], compact, true, 25.5);
        const shelfStones: readonly (readonly [number, number, number, number, number])[] = [
          [197.7, -0.92, 1.35, 1.45, 2.85],
          [201.4, -0.96, 1.45, 1.55, 2.35],
          [206.4, -0.97, 1.55, 1.60, 2.35],
          [198.2, 1.07, 2.85, 3.10, 4.95],
          [203.4, 1.09, 3.15, 3.45, 5.40],
          [208.8, 1.08, 2.95, 3.25, 4.85],
          [214.0, 1.05, 2.65, 2.90, 4.20],
        ];
        for (const [i, [z, cross, w, d, rise]] of shelfStones.entries()) {
          const x = gorgePoolShoreX(gorge, 3, z, cross);
          yield* appendCrag(batch, heightAt, [x, z], [w, d, rise],
            gorge.phase + i * 2.8, COLORS[region], compact, true, 9.6);
        }
        // Sculpted cliff monoliths covering:
        // 1) Mirror upper wet left/right waterfall margins (closing smooth collars & right detached water sliver),
        // 2) Mirror lower east plunge-pool base wall (grounding cliffs down to waterline),
        // 3) Foreground lookout bevel (02_arch x=48-66%) & lower-basin promontory rim edge (03_basin x=42-62%, clear of boots at 203,217).
        const mirrorCladding: readonly (readonly [number, number, number, number, number, number])[] = [
          // Upper-tier wet left & right waterfall margin flanks (clad z<=174 tight to east edge while keeping z=180..192 clear of tier-3 chute)
          [222.5, 165.0, 4.8, 5.2, 11.5, 22.0],
          [223.2, 173.5, 4.6, 5.0, 10.2, 18.0],
          [222.8, 182.5, 4.8, 5.2, 9.4, 15.0],
          [246.2, 164.5, 6.2, 6.4, 15.0, 10.0],
          [247.0, 172.8, 6.4, 6.6, 14.6, 10.0],
          [249.2, 165.5, 7.2, 7.4, 14.2, 8.0],
          [251.4, 174.5, 7.8, 7.8, 14.6, 8.0],
          [252.6, 184.5, 8.2, 8.2, 15.2, 8.0],
          [252.0, 193.0, 7.8, 7.8, 14.6, 8.0],
          [257.5, 182.0, 7.4, 7.6, 15.8, 8.0],
          [257.0, 192.0, 7.2, 7.4, 15.2, 8.0],
          // Lower-basin east wall boulders/buttresses grounded straight into plunge-pool water
          [252.5, 201.5, 6.2, 6.4, 13.5, 8.5],
          [251.5, 209.5, 6.0, 6.2, 12.4, 8.5],
          [249.5, 217.0, 5.8, 6.0, 11.2, 8.5],
          // West bank under lookout (below sightlines to lower cascade & plunge pool!)
          [214.8, 196.5, 4.8, 5.0, 7.8, 9.5],
          [213.6, 204.2, 5.0, 5.4, 7.0, 9.5],
          [212.5, 211.8, 4.5, 4.8, 5.8, 9.5],
          [210.4, 202.0, 4.6, 5.2, 5.4, 9.5],
          [209.8, 208.8, 4.2, 4.8, 4.6, 9.5],
          [211.8, 218.5, 4.4, 4.6, 4.8, 9.5],
          [207.2, 209.5, 3.8, 4.2, 3.6, 14.0],
        ];
        for (const [i, [cx, cz, w, d, r, floorY]] of mirrorCladding.entries()) {
          const steepEastShoulder = cx > gorge.center && cz < gorge.drops[3].lip;
          yield* appendCrag(batch, heightAt, [cx, cz], [w, d, r], 12.4 + i * 2.17, COLORS[region], compact, true, floorY, steepEastShoulder, i >= 11 && i <= 16);
        }
        // Subtle flush corner stones strictly clear of BOTH 03_basin & 02_arch plunge-pool sightlines!
        const mirrorRimCaps: readonly (readonly [number, number, number, number, number, number])[] = [
          [199.8, 215.2, 0.55, 0.60, 40.16, 1.2],
          [201.1, 214.5, 0.48, 0.52, 40.14, 1.2],
          // Lower foreground ledge slabs strictly at z >= 235.8 (right beside camera base in 02_arch, 0% pool obstruction!)
          [209.4, 236.2, 1.65, 1.75, 38.45, 10.5],
          [211.4, 237.4, 1.95, 2.05, 36.40, 12.0],
        ];
        for (const [i, [cx, cz, w, d, topY, thick]] of mirrorRimCaps.entries()) {
          yield* appendRimCap(batch, [cx, cz], topY, [w, d, thick], 41.3 + i * 2.47, COLORS[region], compact);
        }
      } else if (gorge.id === 'amethyst-coast') {
        // Clothe the ENTIRE eastern Tide dome, break smooth mid-shoulder bulges, sculpt west cliff bluff, AND cap top inflow headwall!
        const tideCladding: readonly (readonly [number, number, number, number, number])[] = [
          [476.5, 214.5, 6.4, 6.8, 9.8],
          [483.0, 211.0, 7.6, 8.2, 12.6],
          [490.5, 212.5, 8.4, 8.8, 13.8],
          [488.5, 204.5, 7.4, 8.0, 13.2],
          [495.5, 196.0, 8.6, 9.2, 15.0],
          // Sharp angular fracture ledges breaking mid-lower smooth bulge (crop_tide_rock x=56-74%)
          [497.5, 206.5, 5.2, 5.6, 14.8],
          [504.0, 202.0, 5.8, 6.0, 16.4],
          [501.0, 214.5, 5.4, 5.8, 15.2],
          [501.5, 186.5, 9.4, 9.8, 17.5],
          [506.0, 175.5, 9.8, 10.2, 19.2],
          [497.0, 219.5, 8.8, 9.4, 13.8],
          [504.5, 212.5, 9.4, 9.8, 16.5],
          [513.5, 208.5, 10.4, 10.8, 18.8],
          [521.5, 204.0, 10.8, 11.2, 20.4],
          [511.5, 221.5, 9.6, 10.0, 16.2],
          [522.0, 217.5, 10.4, 10.8, 18.0],
          [514.5, 195.5, 11.2, 11.6, 22.5],
          [524.5, 193.0, 11.6, 12.0, 23.8],
          [512.0, 182.0, 11.2, 11.4, 22.8],
          [522.5, 179.5, 11.8, 12.2, 24.5],
          [532.0, 186.5, 11.6, 12.0, 22.0],
          [516.5, 168.5, 11.0, 11.2, 22.4],
          [527.0, 167.0, 11.4, 11.6, 23.0],
          [508.5, 157.5, 10.2, 10.4, 19.8],
          [520.5, 156.0, 10.8, 11.0, 20.6],
          // West cliff stepped crags articulating the smooth bluff left of Tide Falls (04_tide x=22-36%)
          [463.5, 150.0, 8.4, 8.2, 17.5],
          [459.5, 162.5, 8.8, 8.6, 18.2],
          [465.0, 174.0, 8.0, 8.2, 16.8],
          [458.0, 184.5, 8.4, 8.0, 15.6],
          // Enclosing wet rock headwall lip behind Tide tier-0 cascade crest (eliminates sky-cut cyan tips completely!)
          [469.5, 140.5, 7.6, 6.4, 21.5],
          [475.5, 139.2, 7.4, 5.8, 21.0],
          [481.5, 138.8, 7.6, 5.8, 21.5],
          [487.5, 139.0, 7.4, 5.8, 21.0],
          [493.5, 139.8, 7.4, 6.0, 20.8],
          [499.0, 141.0, 7.8, 6.8, 19.6],
        ];
        for (const [i, [cx, cz, w, d, r]] of tideCladding.entries()) {
          this.outcrops.push({ x:cx, z:cz, radius:Math.max(w,d)*1.22 });
          yield* appendCrag(batch, heightAt, [cx, cz], [w, d, r], 21.7 + i * 3.13, COLORS[region], compact, true, -2.0, false, i < 4);
        }
      } else if (gorge.id === 'golden-rim') {
        // The dry seaward face below the inlet is also visible across the bay.
        // Overlap the long beds with short spurs. Their toes reach the valley
        // floor, while their backs stop short of the first cascade at z=147.
        const start = batch.positions.length / 3;
        for (const [i,[x,z,w,d,rise]] of [
          [-99.1,136.8,6.3,5.7,19.4], [-91.1,137.8,7.3,4.4,25.1],
          [-83.5,136.4,6.2,4.7,15.5], [-78.7,138.5,6.3,4.2,22.1],
          [-71.2,137.7,7.4,4.8,20.6], [-62.2,136.8,5.2,5.4,17.3],
          [-92.5,134.5,5.1,4.5,13.1], [-82.4,134.7,7.8,4.9,18.2],
          [-73.8,133.1,4.9,4.4,12.3], [-66.5,135.4,6.2,5.2,16.4],
        ].entries()) {
          const first = batch.positions.length;
          yield* appendCrag(batch, heightAt, [x,z], [w,d,rise], 74.3 + i*2.17, COLORS[region], compact, true, -2);
          // Derive clearance from the generated skirt, including displaced ledges.
          let radius = 0;
          for (let j = first; j < batch.positions.length; j += 3) {
            radius = Math.max(radius, Math.hypot(batch.positions.get(j)-x, batch.positions.get(j+2)-z));
          }
          this.obstacles.push({ x, z, radius });
        }
        seawardRange = [start, batch.positions.length / 3];
        // Frame Dawn's upper inflow lip, west upper rim, AND full-height eastern terraced cliff wall covering the smooth vertical pillar in crop_dawn_rock (x=77-91%) without spiking in 05_sky.
        for (const [i, [cx, cz, w, d, r]] of [
          [-98.5, 143.5, 6.4, 5.8, 11.2],
          [-66.5, 141.9, 6.3, 4.6, 11.8],
          [-102.5, 162.0, 7.2, 6.6, 12.2],
          [-58.5, 164.0, 8.6, 8.0, 14.4],
          [-56.0, 145.5, 8.4, 7.4, 17.8],
          [-49.5, 151.0, 8.8, 7.8, 18.2],
          [-53.5, 159.5, 8.6, 7.6, 16.4],
          [-47.5, 163.5, 9.2, 8.2, 16.8],
          [-48.0, 175.0, 8.8, 8.2, 14.6],
          [-56.0, 176.5, 8.2, 7.6, 13.6],
          [-61.5, 185.0, 7.2, 7.0, 11.8],
          // Join the east lip to the bank outside the falling lane.
          [-64.8, 151.2, 4.15, 5.4, 9.2],
        ].entries()) {
          yield* appendCrag(batch, heightAt, [cx, cz], [w, d, r], 31.2 + i * 2.7, COLORS[region], compact, true, -2.0, false, i >= 6, true);
        }
        strata.push([seawardRange[1], batch.positions.length / 3]);
      }
      yield* appendShingle(batch,heightAt,gorge,COLORS[region],compact);
      const geometry = new THREE.BufferGeometry();
      // Own the geometry before the first yield, including a half-filled mesh.
      this.rocks.push(geometry);
      const blocks = yield* finishRim(geometry, batch, region, waterlines);
      for (const [start, end] of strata) {
        // Rock kind 2 carries folded strata in place of the small boulder cells.
        for (let j = start; j < end; j++) {
          if (j % 512 === 0) yield;
          geometry.attributes.kind.setX(j, 2);
        }
      }
      if (seawardRange) {
        // Broader pigment on the salt-weathered face, less moss above the spray.
        for (let j = seawardRange[0]; j < seawardRange[1]; j++) {
          if (j % 512 === 0) yield;
          geometry.attributes.kind.setY(j, .36);
          geometry.attributes.kind.setW(j, .29);
        }
      }
      yield;
      const mesh = new THREE.Mesh(geometry, this.material);
      clipStaticRanges(mesh,blocks,'gorge');
      mesh.name = `${gorge.id}-beds-and-faults`;
      yield* this.surface.addSteps(geometry);
      this.group.add(mesh);
      yield;
    }
  }

  private *addBank(batch: RimBatch, heightAt: HeightAt, gorge: RiverGorge, palette: (typeof COLORS)[number],
    z: number, side: number, offset: number, size: readonly [number, number, number], phase: number, compact: boolean, minFloorY?: number): Generator<void> {
    const x = gorgeCenterX(gorge, z) + side * offset;
    const radius = Math.max(size[0], size[1]) * 1.22;
    if (Math.abs(x - expeditionTrailX(gorge.trail, z)) < radius + 8.5) return;
    yield* appendCrag(batch, heightAt, [x, z], size, phase, palette, compact, true, minFloorY);
    this.obstacles.push({ x, z, radius });
  }

  dispose(): void {
    for (const geometry of this.rocks) geometry.dispose();
    this.material.dispose();
    this.group.clear();
  }
}
