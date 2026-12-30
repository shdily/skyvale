import * as THREE from 'three';
import { surfaceNormals } from './landmarkStream';
import { useRuntimeLod } from './waterVariant';
export { HARBOR_MAIN_PLANKS, HARBOR_SIDE_PLANKS, HARBOR_CURB } from './harborFloor';

const PROFILE_FREQUENCY = 0.329;
const PLANK_GRID_X = 0.11;
const PLANK_GRID_Z = 0.18;
// 运行时 LOD 网格步长（8K 评审路径不使用）。
const RUNTIME_GRID_X = 0.16;
const RUNTIME_LENGTH_STEP = 0.32;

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

function finish<T>(steps: Generator<void,T>): T {
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

export function seatHarborPlank(...args: Parameters<typeof seatPlank>) {
  finish(seatPlank(...args));
}

function* seatPlank(geometry: THREE.BufferGeometry, thickness: number, roll: number, bearingOffset: number) {
  const position = geometry.getAttribute('position');
  const half = thickness * 0.5;
  const tilt = Math.sin(roll);
  const upright = Math.cos(roll);
  for (let i = 0; i < position.count; i+=256) {
    yield;
    seatSection(position,half,tilt,upright,bearingOffset,i,Math.min(i+256,position.count));
  }
  if (geometry.hasAttribute('harborBoard')) yield* smoothTimberNormals(geometry);
  else geometry.computeVertexNormals();
}

function seatSection(position:THREE.BufferAttribute|THREE.InterleavedBufferAttribute, half:number,
  tilt:number, upright:number, bearingOffset:number, start:number, end:number) {
  for (let i = start; i < end; i++) {
    const y = position.getY(i);
    const lowerHalf = THREE.MathUtils.smoothstep(-y, 0, half);
    const seat = (bearingOffset + position.getZ(i) * tilt) / upright;
    position.setY(i, y + (seat + half) * lowerHalf);
  }
}

// Round the cut stock once per size. Keep the section in double precision
// until wear and bow have been applied, just like the unbatched boards.
// Face orientation and winding match BoxGeometry. Emit the rounded lattice
// directly instead of allocating and traversing a large temporary flat box
// for each of the two 50-metre stringers.
const panelAxes = [
  [2,1,0,-1,-1,1], [2,1,0,1,-1,-1], [0,2,1,1,1,1],
  [0,2,1,1,-1,-1], [0,1,2,1,-1,1], [0,1,2,-1,-1,-1],
] as const;

function* cutStock(width: number, thickness: number, length: number, radius: number,
  cells: readonly [number, number, number], track?: TrackStock) {
  const size = [width, thickness, length];
  const geometry = new THREE.BoxGeometry(2, 2, 2);
  track?.(geometry);
  geometry.clearGroups();
  Object.assign(geometry.parameters,{widthSegments: cells[0],heightSegments: cells[1],depthSegments: cells[2]});
  const count = panelAxes.reduce((n,[u,v])=>n+(cells[u]+1)*(cells[v]+1),0);
  const faces = panelAxes.reduce((n,[u,v])=>n+cells[u]*cells[v],0);
  const index = count<65536 ? new Uint16Array(6*faces) : new Uint32Array(6*faces);
  const positions = new THREE.Float32BufferAttribute(count*3,3);
  const normals = new THREE.Float32BufferAttribute(count*3,3);
  const uv = new THREE.Float32BufferAttribute(count*2,2);
  const shape = new Float64Array(count * 3);
  const board = new Uint32Array(count);
  const edge = new THREE.Vector3();
  const flat = new THREE.Vector3();
  const ring = [0,0,0];
  const axes = cells.map((n,axis)=>Array.from({length:n+1},(_,i)=>{
    const core = THREE.MathUtils.clamp(i, 2, n - 2);
    const t = (core - 2) / (n - 4);
    return {edge: (i - core) * 0.5, flat: (size[axis] - 2 * radius) * (t - 0.5)};
  }));
  let id = 0, k = 0;
  for (const [face,[u,v,w,su,sv,sw]] of panelAxes.entries()) {
    const start = k;
    const stride = cells[u]+1;
    ring[w] = sw>0 ? cells[w] : 0;
    for (let j = 0; j <= cells[v]; j++) {
      ring[v] = sv>0 ? j : cells[v]-j;
      for (let i = 0; i <= cells[u]; i++, id++) {
        if ((id & 127) === 0) yield;
        ring[u] = su>0 ? i : cells[u]-i;
        const a = axes[0][ring[0]], b = axes[1][ring[1]], c = axes[2][ring[2]];
        edge.set(a.edge,b.edge,c.edge).normalize();
        flat.set(a.flat,b.flat,c.flat).addScaledVector(edge,radius);
        flat.toArray(shape,id*3);
        positions.setXYZ(id,flat.x,flat.y,flat.z);
        normals.setXYZ(id,edge.x,edge.y,edge.z);
        uv.setXY(id,flat.x/width+.5,flat.y/thickness+.5);
        board[id] = (ring[0]*(cells[1]+1)+ring[1])*(cells[2]+1)+ring[2];
        if (i===cells[u] || j===cells[v]) continue;
        index[k++]=id;
        index[k++]=id+stride;
        index[k++]=id+1;
        index[k++]=id+stride;
        index[k++]=id+stride+1;
        index[k++]=id+1;
      }
    }
    geometry.addGroup(start,k-start,face);
  }
  geometry.setIndex(new THREE.BufferAttribute(index,1));
  geometry.setAttribute('position',positions);
  geometry.setAttribute('normal',normals);
  geometry.setAttribute('uv',uv);
  geometry.setAttribute('harborBoard',new THREE.BufferAttribute(board,1));
  return { geometry, shape };
}

type TrackStock = (geometry: THREE.BufferGeometry) => void;

/** One construction pass owns these blanks. No world data survives a remount. */
export function createHarborPlankBuilder(track?: TrackStock) {
  const runtime = useRuntimeLod();
  const stock = new Map<string, {geometry:THREE.BoxGeometry; shape:Float64Array}>();
  // Straight supports have no profile, warp or bearing correction. Between
  // the two bevel cells at each end the stock is a linear extrusion. Keep
  // both end rings; the grain is painted per fragment in local metres.
  function* straightBeam(width: number, thickness: number, length: number, radius: number) {
    return (yield* cutStock(width, thickness, length, radius, [5,5,5], track)).geometry;
  }
  function cutBoard(width: number, thickness: number, length: number, radius: number, step: number) {
    return cutStock(width, thickness, length, radius,
      [Math.ceil(width / (runtime ? RUNTIME_GRID_X : PLANK_GRID_X)) + 4, 5, Math.ceil(length / step) + 4], track);
  }
  function* steps(width: number, thickness: number, length: number, radius: number,
    profileOrigin?: readonly [number, number], curb = false, warp = false,
    seat?: { roll: number; bearingOffset: number }) {
    const step = warp || (curb && profileOrigin) ? (runtime ? RUNTIME_LENGTH_STEP : 0.075) : PLANK_GRID_Z;
    if (!profileOrigin && !seat) return (yield* cutBoard(width, thickness, length, radius, step)).geometry;
    const key = [width, thickness, length, radius, step].join('/');
    let blank = stock.get(key);
    if (!blank) {
      blank = yield* cutBoard(width, thickness, length, radius, step);
      stock.set(key, blank);
    }
    yield;
    const geometry = new THREE.BufferGeometry().copy(blank.geometry);
    track?.(geometry);
    const positions = geometry.getAttribute('position');
    if (profileOrigin) {
      const profile = profileOriginAt(...profileOrigin);
      const flat = new THREE.Vector3();
      for (let i = 0; i < positions.count; i+=128) {
        yield;
        profileSection(positions,blank.shape,flat,profile,width,thickness,radius,warp,i,Math.min(i+128,positions.count));
      }
    }
    if (seat) yield* seatPlank(geometry, thickness, seat.roll, seat.bearingOffset);
    else yield* smoothTimberNormals(geometry);
    return geometry;
  }
  function harborPlankGeometry(...args: Parameters<typeof steps>) {
    return finish(steps(...args));
  }
  return Object.assign(harborPlankGeometry, {steps, straightBeam});
}

function profileSection(positions: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, shape: Float64Array,
  flat: THREE.Vector3, profile: ReturnType<typeof profileOriginAt>, width: number, thickness: number,
  radius: number, warp: boolean, start: number, end: number) {
  for (let i = start; i < end; i++) {
    flat.fromArray(shape, i * 3);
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

function* smoothTimberNormals(geometry: THREE.BufferGeometry) {
  // Paired vertices on different box faces have the same lattice index.
  // Averaging by index avoids hashing deformed float coordinates per vertex.
  yield* surfaceNormals(geometry);
  yield;
  const keys = geometry.getAttribute('harborBoard');
  const normals = geometry.getAttribute('normal');
  let last = 0;
  for (let i = 0; i < keys.count; i++) last = Math.max(last, keys.getX(i));
  const sums = new Float32Array(3 * (last + 1));
  for (let i = 0; i < keys.count; i++) {
    if (i && (i & 511) === 0) yield;
    const offset = 3 * keys.getX(i);
    sums[offset] += normals.getX(i);
    sums[offset + 1] += normals.getY(i);
    sums[offset + 2] += normals.getZ(i);
  }
  const direction = new THREE.Vector3();
  for (let i = 0; i < keys.count; i++) {
    if (i && (i & 511) === 0) yield;
    direction.fromArray(sums, 3 * keys.getX(i)).normalize();
    normals.setXYZ(i, direction.x, direction.y, direction.z);
  }
}
