/** A build-only encoding flag. Original .mesh.json files contain plain base64. */
export const MESH_COLUMNS = 'mc1:';

/** Undo the integer predictor before meshpack reads a single coordinate.
 * The first six planes carry little-endian XYZ deltas, followed by paint
 * slots and shade deltas. The final six hold the three triangle corners.
 * Accumulating modulo 2^16 preserves wrap-around and the exact vertex order. */
export function restoreMeshColumns(columns: Uint8Array, count: number): Uint8Array {
  const start = count * 8;
  const triangles = (columns.length - start) / 6;
  if (!Number.isInteger(count) || count < 1 || count > 65535 ||
      !Number.isInteger(triangles) || triangles < 1) {
    throw new Error('Invalid mesh column lengths');
  }
  const bytes = new Uint8Array(columns.length);
  function expand(lo: number, hi: number, offset: number, stride: number, size: number) {
    let last = 0;
    for (let i = 0; i < size; i++, offset += stride) {
      const word = columns[lo + i] | columns[hi + i] << 8;
      last = (last + ((word >>> 1) ^ -(word & 1))) & 65535;
      bytes[offset] = last;
      bytes[offset + 1] = last >>> 8;
    }
  }
  for (let j = 0; j < 3; j++) {
    expand(2*j*count, (2*j+1)*count, j*2, 8, count);
    expand(start + j*triangles, start + (j+3)*triangles, start + j*2, 6, triangles);
  }
  let shade = 0;
  for (let i = 0; i < count; i++) {
    const d = columns[7*count + i];
    shade = (shade + ((d >>> 1) ^ -(d & 1))) & 255;
    bytes[i*8 + 6] = columns[6*count + i];
    bytes[i*8 + 7] = shade;
  }
  return bytes;
}
