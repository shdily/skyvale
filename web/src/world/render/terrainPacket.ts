// Reversible byte planes for the CDN's standard gzip/static file server.
// Keep integer words intact, including NaN sentinels used for terrain
// samples that must be recomputed on the running JavaScript engine.
const TAG = 0x31544c51; // QLT1
const HEADER = 16;
const PIGMENTS = 512 * 512;
const HEIGHTS = 8 + 4 * PIGMENTS;
const MAX_SIZE = 16 * 1024 * 1024;

function checksum(bytes: Uint8Array) {
  let sum = 2166136261;
  for (let i = 0; i < bytes.length; i++) sum = Math.imul(sum ^ bytes[i], 16777619);
  return sum >>> 0;
}

// Only called by the build plug-in. Place each channel in its own plane.
// Red contains elevation. Adjacent values have small first differences.
export function packTerrain(bytes: Uint8Array, tail: number) {
  const length = bytes.length;
  const count = (length - HEIGHTS - tail) / 4;
  if (length > MAX_SIZE || count <= 0 || !Number.isInteger(count)) throw Error('Invalid atlas layout');
  const packed = new Uint8Array(HEADER + length);
  new Uint32Array(packed.buffer, 0, 4).set([TAG, length, tail, checksum(bytes)]);
  const payload = packed.subarray(HEADER);
  payload.set(bytes.subarray(0, 8));
  payload.set(bytes.subarray(length - tail), length - tail);
  for (let i = 0, prior = 0; i < PIGMENTS; i++) {
    const r = bytes[8 + 4 * i];
    payload[8 + i] = r - prior;
    prior = r;
    for (let c = 1; c < 4; c++) payload[8 + c * PIGMENTS + i] = bytes[8 + 4 * i + c];
  }
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset + HEIGHTS, count);
  let previous = 0;
  for (let i = 0; i < count; i++) {
    const delta = (words[i] - previous) | 0;
    const zigzag = (delta << 1) ^ (delta >> 31);
    for (let c = 0; c < 4; c++) payload[HEIGHTS + c * count + i] = zigzag >>> (8 * c);
    previous = words[i];
  }
  return packed;
}

export function unpackTerrain(buffer: ArrayBuffer, tail: number): ArrayBuffer | undefined {
  if (buffer.byteLength < HEADER) return;
  const [tag, length, storedTail, expected] = new Uint32Array(buffer, 0, 4);
  // Legacy flat atlases remain valid when an older game bundle is cached.
  if (tag !== TAG) return buffer;
  const count = (length - HEIGHTS - tail) / 4;
  if (storedTail !== tail || length !== buffer.byteLength - HEADER || length > MAX_SIZE ||
      count <= 0 || !Number.isInteger(count)) return;
  const payload = new Uint8Array(buffer, HEADER);
  const bytes = new Uint8Array(length);
  bytes.set(payload.subarray(0, 8));
  bytes.set(payload.subarray(length - tail), length - tail);
  for (let i = 0, r = 0; i < PIGMENTS; i++) {
    r = (r + payload[8 + i]) & 255;
    bytes[8 + 4 * i] = r;
    for (let c = 1; c < 4; c++) bytes[8 + 4 * i + c] = payload[8 + c * PIGMENTS + i];
  }
  const words = new Uint32Array(bytes.buffer, HEIGHTS, count);
  let word = 0;
  for (let i = 0; i < count; i++) {
    const z = payload[HEIGHTS + i] | (payload[HEIGHTS + count + i] << 8)
      | (payload[HEIGHTS + 2 * count + i] << 16) | (payload[HEIGHTS + 3 * count + i] << 24);
    word = (word + ((z >>> 1) ^ -(z & 1))) | 0;
    words[i] = word;
  }
  return checksum(bytes) === expected ? bytes.buffer : undefined;
}
