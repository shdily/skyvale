import { unpackTerrain } from './terrainPacket';

// Vite supplies a content-addressed file in production. Development,
// offline fallback and review grids use the same procedural samplers.
const DATA_BYTES = 512 * 512 * 4;
export const TERRAIN_W = 1680;
export const TERRAIN_D = 1040;
export const TERRAIN_CX = 215;
export const MEADOW_GRID = 512;
// The meadow uses square texels. Only the northern and southern margins
// lie beyond the rendered triangles, so both terrain detail levels share them.
export const MARGIN_ROWS = Math.max(0, Math.ceil((1 - TERRAIN_D / TERRAIN_W) * MEADOW_GRID / 2 - 0.5));
export const MARGIN_SAMPLES = MEADOW_GRID * MARGIN_ROWS * 2;
// One bit per candidate, in the same seeded sequence as the procedural fallback.
// Keep both detail levels available if the viewport changes before mounting.
export const groveTrials = (compact: boolean) => compact
  ? { trees: 1500, bushes: 600, stones: 900 }
  : { trees: 3800, bushes: 2400, stones: 900 };
function groveBytes(compact: boolean) {
  const n = groveTrials(compact);
  return Math.ceil((n.trees + n.bushes + n.stones) / 8);
}
export const GROVE_BYTES = groveBytes(false) + groveBytes(true);
export function groveMask(compact: boolean, buffer = atlas) {
  if (!buffer) return;
  const start = buffer.byteLength - GROVE_BYTES + (compact ? groveBytes(false) : 0);
  return new Uint8Array(buffer, start, groveBytes(compact));
}

let atlas: ArrayBuffer | undefined;
let pending: Promise<void> | undefined;
let progress = 0;
const listeners = new Set<() => void>();
export const terrainProgress = () => progress;
export function watchTerrain(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function reportTerrain(value: number) {
  if (progress >= value) return;
  progress = value;
  for (const listener of listeners) listener();
}

export function primeTerrainAtlas(url: string | undefined) {
  if (!url || pending) return;
  pending = fetch(url).then(async response => {
    if (!response.ok) return;
    reportTerrain(15);
    const buffer = unpackTerrain(await response.arrayBuffer(), GROVE_BYTES);
    if (!buffer || buffer.byteLength < DATA_BYTES + 8) return;
    const [regular, small] = new Uint32Array(buffer, 0, 2);
    if (buffer.byteLength === DATA_BYTES + 8 + 4*(regular + small + MARGIN_SAMPLES) + GROVE_BYTES) {
      atlas = buffer;
      reportTerrain(26);
    }
  }).catch(() => { /* Recompute locally when a mount has no static asset support. */ });
}

// Once the route chunk is ready, let an in-flight body finish before the
// synchronous WebGL setup monopolises the event loop. A missing or slow
// atlas still falls back to the original height and pigment functions.
export function settleTerrainAtlas(): Promise<void> | undefined {
  if (!pending || atlas) return;
  const request = pending;
  return new Promise<void>(resolve => {
    // A cellular transfer can trail the JS chunks by several seconds. On
    // touch devices the old 90 ms race forced the full generator to run
    // right as input and shader compilation began. Keep a bounded fallback
    // for a stalled connection. A failed or empty response resolves now.
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const timeout = setTimeout(resolve, touch ? 6500 : 1250);
    void request.then(() => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

export function terrainPigments() {
  return atlas && new Uint8Array(atlas, 8, DATA_BYTES);
}

export function terrainHeights(compact: boolean, count: number) {
  if (!atlas) return;
  const [regular, small] = new Uint32Array(atlas, 0, 2);
  if (count !== (compact ? small : regular)) return;
  return new Float32Array(atlas, DATA_BYTES + 8 + (compact ? regular*4 : 0), count);
}

export function meadowMargins(x0: number, z0: number, size: number) {
  if (!atlas || size !== TERRAIN_W || x0 !== TERRAIN_CX - size / 2 || z0 !== -size / 2) return;
  return new Float32Array(atlas, atlas.byteLength - GROVE_BYTES - MARGIN_SAMPLES * 4, MARGIN_SAMPLES);
}
