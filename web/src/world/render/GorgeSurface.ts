import type { BufferGeometry } from 'three';

// Four samples per metre, below the travel capsule radius. Only the gorge
// bounds allocate storage. No triangle walks or garbage on a camera drag.
const SCALE = 4;

interface Shelf {
  x: number;
  z: number;
  width: number;
  depth: number;
  heights: Float32Array;
}

/** A vertical projection of the rendered rim meshes. The base terrain
 * alone can be several metres below a sill, even on a level bank. */
export class GorgeSurface {
  private readonly shelves: Shelf[] = [];

  add(geometry: BufferGeometry) {
    const steps = this.addSteps(geometry);
    while (!steps.next().done) { /* Synchronous callers use the same rasterizer. */ }
  }

  /** Only publish a shelf once every triangle has been projected. Abandoning
   * this generator discards its private height field without affecting queries. */
  *addSteps(geometry: BufferGeometry): Generator<void> {
    const indices = geometry.index?.array;
    if (!indices) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    const left = Math.floor(min.x * SCALE) - 1, north = Math.floor(min.z * SCALE) - 1;
    const width = Math.ceil(max.x * SCALE) - left + 2;
    const depth = Math.ceil(max.z * SCALE) - north + 2;
    const heights = new Float32Array(width * depth);
    for (let start = 0; start < heights.length; start += 16384) {
      heights.fill(-Infinity, start, start + 16384);
      yield;
    }
    const p = geometry.getAttribute('position').array;
    let cells = 0;
    for (let k = 0; k < indices.length; k += 3) {
      // Most triangles are tiny or back-facing. Bound both their count and
      // the work of the occasional wide overhang in the same traversal.
      if (k % (256 * 3) === 0) {
        cells = 0;
        yield;
      }
      const a = indices[k] * 3, b = indices[k + 1] * 3, c = indices[k + 2] * 3;
      const x = p[a] * SCALE - left, z = p[a + 2] * SCALE - north;
      const dx1 = (p[b] - p[a]) * SCALE, dz1 = (p[b + 2] - p[a + 2]) * SCALE;
      const dx2 = (p[c] - p[a]) * SCALE, dz2 = (p[c + 2] - p[a + 2]) * SCALE;
      const det = dz1 * dx2 - dx1 * dz2;
      if (det <= 1e-9) continue;
      const x0 = Math.ceil(x + Math.min(0, dx1, dx2)), x1 = Math.floor(x + Math.max(0, dx1, dx2));
      const z0 = Math.ceil(z + Math.min(0, dz1, dz2)), z1 = Math.floor(z + Math.max(0, dz1, dz2));
      const y = p[a + 1], dy1 = p[b + 1] - y, dy2 = p[c + 1] - y;
      const ux = -dz2 / det, uz = dx2 / det, vx = dz1 / det, vz = -dx1 / det;
      for (let j = z0; j <= z1; j++) {
        cells += x1 - x0 + 1;
        if (cells >= 4096) {
          cells = 0;
          yield;
        }
        const row = j * width, u0 = uz * (j - z), v0 = vz * (j - z);
        for (let i = x0; i <= x1; i++) {
          const u = ux * (i - x) + u0, v = vx * (i - x) + v0;
          if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
          const h = y + dy1 * u + dy2 * v;
          if (h > heights[row + i]) heights[row + i] = h;
        }
      }
    }
    this.shelves.push({ x: left, z: north, width, depth, heights });
  }

  /** Use the upper envelope of the four samples around the feet. A
   * bilinear blend through missing cells would let a walker into a cliff. */
  heightAt(x: number, z: number) {
    const i = Math.floor(x * SCALE), j = Math.floor(z * SCALE);
    let height = -Infinity;
    for (const s of this.shelves) {
      const col = i - s.x, row = j - s.z;
      if (col < 0 || row < 0 || col+1 >= s.width || row+1 >= s.depth) continue;
      const k = row * s.width + col, h = s.heights;
      height = Math.max(height, h[k], h[k+1], h[k+s.width], h[k+s.width+1]);
    }
    return height;
  }
}
