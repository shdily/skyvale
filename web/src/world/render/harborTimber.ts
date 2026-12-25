import * as THREE from 'three';
import { useRuntimeLod } from './waterVariant';
import { QUAY_POSTS } from './painterly/quay';

const PROFILE_FREQUENCY = 0.329;
const PLANK_GRID_X = 0.11;
const PLANK_GRID_Z = 0.18;
// 运行时 LOD 网格步长（8K 评审路径不使用）。
const RUNTIME_GRID_X = 0.16;
const RUNTIME_LENGTH_STEP = 0.32;
export const HARBOR_MAIN_PLANKS = { count: 132, start: -75.85, step: -0.43375, centerZ: QUAY_POSTS.axis };
export const HARBOR_SIDE_PLANKS = { count: 62, start: -19.78, step: 0.437, centerX: -96, width: 0.421, length: 4.2 };
export const HARBOR_CURB = { firstX: -78.2, step: 4.82, count: 12, offsetZ: 2.76, length: 4.76, width: 0.34, height: 0.38 };

// Periodic timber profiles in millimetres. The slow bow, cross-grain cup
// and twist share a phase with the fasteners. Salt wear varies on each edge.
const WARP_SAMPLES = 128;
const profiles = Array.from({ length: 8 }, (_, index) => {
  const phase = index * 2.39996;
  const warp: [number, number, number][] = [];
  const wear = [new Float32Array(WARP_SAMPLES), new Float32Array(WARP_SAMPLES)];
  for (let i = 0; i < WARP_SAMPLES; i++) {
    const t = (i + 0.5) * Math.PI * 2 / WARP_SAMPLES;
    const cup = 6 + 3 * Math.cos(t - phase) + 2 * Math.sin(3 * t + phase);
    const twist = 3 * Math.sin(t + phase) + 1.5 * Math.cos(2 * t - phase);
    const bow = 7 * Math.cos(t + phase) + 3 * Math.sin(2 * t + phase) + 1.5 * Math.cos(5 * t - phase);
    warp.push([cup, twist, bow]);
    for (let edge = 0; edge < 2; edge++) {
      const a = phase + edge * 3.8;
      const nick = 0.5 + 0.22 * Math.cos(3 * t + a) + 0.18 * Math.sin(7 * t - a) + 0.10 * Math.cos(11 * t + a);
      wear[edge][i] = 12 * THREE.MathUtils.smoothstep(nick, 0.33, 0.92);
    }
  }
  return { warp, wear };
});

function profileOriginAt(x: number, z: number) {
  const strip = Math.floor(THREE.MathUtils.euclideanModulo(Math.sin(x * 2.43 + z * 3.91) * 127.1, 1) * profiles.length);
  const phase = THREE.MathUtils.euclideanModulo(Math.sin(x * 4.09 - z * 1.39) * 311.7, 1);
  return { strip, phase };
}

export function seatHarborPlank(geometry: THREE.BufferGeometry, thickness: number, roll: number, bearingOffset: number) {
  const position = geometry.getAttribute('position');
  const half = thickness * 0.5;
  const tilt = Math.sin(roll);
  const upright = Math.cos(roll);
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const lowerHalf = THREE.MathUtils.smoothstep(-y, 0, half);
    const seat = (bearingOffset + position.getZ(i) * tilt) / upright;
    position.setY(i, y + (seat + half) * lowerHalf);
  }
  if (geometry.hasAttribute('harborBoard')) smoothTimberNormals(geometry);
  else geometry.computeVertexNormals();
}

// Round the cut stock once per size. Keep the section in double precision
// until wear and bow have been applied, just like the unbatched boards.
function cutStock(width: number, thickness: number, length: number, radius: number, runtime: boolean, lengthStep: number) {
  const cells = [Math.ceil(width / (runtime ? RUNTIME_GRID_X : PLANK_GRID_X)) + 4, 5, Math.ceil(length / lengthStep) + 4];
  const size = [width, thickness, length];
  const geometry = new THREE.BoxGeometry(2, 2, 2, cells[0], cells[1], cells[2]);
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const shape = new Float64Array(positions.count * 3);
  const board = new Uint32Array(positions.count);
  const edge = new THREE.Vector3();
  const flat = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    let key = 0;
    for (let axis = 0; axis < 3; axis++) {
      const ring = Math.round((positions.getComponent(i, axis) + 1) * cells[axis] * 0.5);
      key = key * (cells[axis] + 1) + ring;
      const core = THREE.MathUtils.clamp(ring, 2, cells[axis] - 2);
      const t = (core - 2) / (cells[axis] - 4);
      edge.setComponent(axis, (ring - core) * 0.5);
      flat.setComponent(axis, (size[axis] - 2 * radius) * (t - 0.5));
    }
    edge.normalize();
    flat.addScaledVector(edge, radius);
    const across = flat.x;
    const sectionHeight = flat.y;
    flat.toArray(shape, i * 3);
    positions.setXYZ(i, flat.x, flat.y, flat.z);
    normals.setXYZ(i, edge.x, edge.y, edge.z);
    uv.setXY(i, across / width + 0.5, sectionHeight / thickness + 0.5);
    board[i] = key;
  }
  geometry.setAttribute('harborBoard', new THREE.BufferAttribute(board, 1));
  return { geometry, shape };
}

/** One construction pass owns these blanks. No world data survives a remount. */
export function createHarborPlankBuilder() {
  const runtime = useRuntimeLod();
  const stock = new Map<string, ReturnType<typeof cutStock>>();
  return function harborPlankGeometry(width: number, thickness: number, length: number, radius: number,
    profileOrigin?: readonly [number, number], curb = false, warp = false,
    seat?: { roll: number; bearingOffset: number }) {
    const step = warp || (curb && profileOrigin) ? (runtime ? RUNTIME_LENGTH_STEP : 0.075) : PLANK_GRID_Z;
    if (!profileOrigin && !seat) return cutStock(width, thickness, length, radius, runtime, step).geometry;
    const key = [width, thickness, length, radius, step].join('/');
    let blank = stock.get(key);
    if (!blank) {
      blank = cutStock(width, thickness, length, radius, runtime, step);
      stock.set(key, blank);
    }
    const geometry = new THREE.BufferGeometry().copy(blank.geometry);
    const positions = geometry.getAttribute('position');
    if (profileOrigin) {
      const profile = profileOriginAt(...profileOrigin);
      const flat = new THREE.Vector3();
      for (let i = 0; i < positions.count; i++) {
        flat.fromArray(blank.shape, i * 3);
        const across = flat.x;
        const sectionHeight = flat.y;
        if (sectionHeight <= Math.min(0, thickness * 0.5 - 2 * radius)) continue;
        if (Math.abs(across) > width * 0.5 - 2 * radius) {
          const side = across < 0 ? 0 : 1;
          const samples = profiles[profile.strip].wear[side];
          const v = (profile.phase + flat.z * PROFILE_FREQUENCY) * samples.length - 0.5;
          const first = Math.floor(v);
          const at = THREE.MathUtils.euclideanModulo(first, samples.length);
          const wear = THREE.MathUtils.lerp(samples[at], samples[(at + 1) % samples.length], v - first) * 0.001;
          const nearSide = THREE.MathUtils.smoothstep(Math.abs(across), width * 0.5 - 2 * radius, width * 0.5);
          const nearTop = THREE.MathUtils.smoothstep(sectionHeight, thickness * 0.5 - 2 * radius, thickness * 0.5);
          const inset = wear * Math.min(1.0, radius / 0.036) * nearSide * nearTop;
          flat.x -= Math.sign(across) * inset * 0.6;
          flat.y -= inset * 0.8;
        }
        if (warp) {
          flat.y += harborBoardWarp(profile.strip, profile.phase + flat.z * PROFILE_FREQUENCY, 2 * across / width) *
            THREE.MathUtils.smoothstep(sectionHeight, 0, thickness * 0.5 - radius);
        }
        positions.setXYZ(i, flat.x, flat.y, flat.z);
      }
    }
    if (seat) seatHarborPlank(geometry, thickness, seat.roll, seat.bearingOffset);
    else smoothTimberNormals(geometry);
    return geometry;
  };
}

export function harborBoardWarp(strip: number, v: number, across: number) {
  const profile = profiles[strip].warp;
  const sample = THREE.MathUtils.euclideanModulo(v * WARP_SAMPLES - 0.5, WARP_SAMPLES);
  const start = Math.floor(sample);
  const t = sample - start;
  const a = profile[start];
  const b = profile[(start + 1) % WARP_SAMPLES];
  const cup = THREE.MathUtils.lerp(a[0], b[0], t);
  const skew = THREE.MathUtils.lerp(a[1], b[1], t);
  const bend = THREE.MathUtils.lerp(a[2], b[2], t);
  return 0.001 * (cup * (1 - across * across) + skew * across + bend);
}

export function harborPlankWarpAt(x: number, z: number, along: number) {
  const { strip, phase } = profileOriginAt(x, z);
  return harborBoardWarp(strip, phase + along * PROFILE_FREQUENCY, 0);
}

function smoothTimberNormals(geometry: THREE.BufferGeometry) {
  // Paired vertices on different box faces have the same lattice index.
  // Averaging by index avoids hashing deformed float coordinates per vertex.
  geometry.computeVertexNormals();
  const keys = geometry.getAttribute('harborBoard');
  const normals = geometry.getAttribute('normal');
  let last = 0;
  for (let i = 0; i < keys.count; i++) last = Math.max(last, keys.getX(i));
  const sums = new Float32Array(3 * (last + 1));
  for (let i = 0; i < keys.count; i++) {
    const offset = 3 * keys.getX(i);
    sums[offset] += normals.getX(i);
    sums[offset + 1] += normals.getY(i);
    sums[offset + 2] += normals.getZ(i);
  }
  const direction = new THREE.Vector3();
  for (let i = 0; i < keys.count; i++) {
    direction.fromArray(sums, 3 * keys.getX(i)).normalize();
    normals.setXYZ(i, direction.x, direction.y, direction.z);
  }
}
