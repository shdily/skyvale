import * as THREE from 'three';
import { makeSeededRandom } from '@/scene3d/shared/studioKit';

const CLOUD_ATLAS_WIDTH = 1536;
const CLOUD_ATLAS_HEIGHT = 288;
let cloudAtlasPixels: Uint8Array | undefined;

/** Store optical thickness, two relief gradients and a soft underside occlusion field. */
export function cloudAtlas(): THREE.DataTexture {
  const width = CLOUD_ATLAS_WIDTH;
  const height = CLOUD_ATLAS_HEIGHT;
  if (!cloudAtlasPixels) {
    const depth = new Float32Array(width * height);
    const random = makeSeededRandom(79233);
    const banks = [
      [0.013, 0.29, 0.055, 0.27], [0.148, 0.46, 0.066, 0.37],
      [0.326, 0.30, 0.037, 0.17], [0.439, 0.55, 0.056, 0.30],
      [0.575, 0.29, 0.047, 0.21], [0.714, 0.40, 0.067, 0.39],
      [0.866, 0.34, 0.052, 0.29],
    ];
    let floor = 0;
    const puff = (x: number, y: number, w: number, h: number, density: number) => {
      const left = Math.floor((x - w) * width);
      const right = Math.ceil((x + w) * width);
      const bottom = Math.max(0, Math.floor((y - h) * height));
      const top = Math.min(height - 1, Math.ceil((y + h) * height));
      for (let row = bottom; row <= top; row++) {
        // Every lobe has the same condensation shelf across a row. A zero
        // foot still participates in the smooth union with earlier lobes.
        const foot = THREE.MathUtils.smoothstep(row / height, floor-.027, floor+.028);
        const py = (row / height - y) / h;
        const yy = py * py;
        for (let col = left; col <= right; col++) {
          const px = (col / width - x) / w;
          const r = px * px + yy;
          if (r >= 1) continue;
          const index = row * width + (col + width) % width;
          const crest = Math.pow(1 - r, 0.67) * density * foot;
          const previous = depth[index];
          const merge = Math.max(0, 0.12 - Math.abs(previous - crest));
          depth[index] = Math.max(previous, crest) + merge * merge * 1.6;
        }
      }
    };
    for (const [x, y, w, h] of banks) {
      floor = y - h * .46;
      puff(x, y - h * .23, w, h * .46, .57);
      // Multi-tiered sculpted cumulus cauliflower towers instead of horizontal capsule blobs.
      for (let i = 0; i < 20; i++) {
        const u = (random() - 0.5) * 1.65;
        const side = 1 - Math.abs(u) * 0.68;
        const rise = (random() - 0.38) * side;
        const rScale = 0.14 + random() * 0.24;
        puff(x + u * w, y + rise * h, w * rScale,
          h * (0.22 + random() * 0.38) * side, 0.52 + random() * 0.44);
      }
      const peak = x + (random() - 0.5) * w * 0.52;
      puff(peak, y + h * 0.44, w * 0.29, h * 0.42, 0.88);
      puff(peak + w * 0.20, y + h * 0.22, w * 0.21, h * 0.40, 0.80);
      puff(peak - w * 0.18, y + h * 0.26, w * 0.19, h * 0.38, 0.78);
      for (let i = 0; i < 16; i++) {
        const side = random() * 2 - 1;
        const crown = 1 - Math.abs(side) * 0.70;
        const dx = peak + side * w * 0.86;
        let dy = y + h * (0.24 + crown * (0.28 + random() * 0.34));
        const lobeWidth = w * (0.045 + random() * 0.072);
        const lobeHeight = h * (0.075 + random() * 0.093);
        const sampleX = (Math.round(dx * width) + width) % width;
        for (let step = 0; step < 3; step++) {
          const sampleY = Math.min(height - 1, Math.max(0, Math.round((dy - lobeHeight * 0.58) * height)));
          if (depth[sampleY * width + sampleX] >= 0.22) break;
          dy -= h * 0.058;
        }
        puff(dx, dy, lobeWidth, lobeHeight, 0.54 + random() * 0.34);
      }
    }
    // Clamp Y once per scanline. The X neighbourhood wraps across the west
    // meridian, including the occluders high above the visible silhouette.
    const line = (y: number) => Math.max(0, Math.min(height - 1, y)) * width;
    const pack = (signed: number) => Math.round(THREE.MathUtils.clamp(signed + 0.5, 0, 1) * 255);
    cloudAtlasPixels = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row++) {
      const mid = row * width;
      const down = line(row - 4), up = line(row + 4);
      const lo = line(row - 3), hi = line(row + 3);
      const near = line(row + 14), far = line(row + 26);
      for (let col = 0; col < width; col++) {
        const index = (mid + col) * 4;
        const coverage = depth[mid + col];
        // Empty centres cannot acquire positive thickness from the unsharp
        // mask. Retain normals and occlusion there for bilinear filtering.
        if (coverage > 0) {
          const flecks = Math.sin(col / width * Math.PI * 78 + row * 0.265)
            * Math.cos(col / width * Math.PI * 152 - row * 0.23);
          const lobes = depth[mid + (col + width - 4) % width] + depth[mid + (col + 4) % width]
            + depth[lo + col] + depth[hi + col];
          const edge = coverage + (coverage - lobes * 0.25) * 0.20;
          cloudAtlasPixels[index] = Math.round(THREE.MathUtils.clamp(edge + edge * (1 - edge) * flecks * 0.09, 0, 1) * 255);
        }
        cloudAtlasPixels[index + 1] = pack((depth[mid + (col + width - 5) % width] - depth[mid + (col + 5) % width]) * 1.05);
        cloudAtlasPixels[index + 2] = pack((depth[down + col] - depth[up + col]) * 0.76);
        const overhead = (depth[near + (col + width - 9) % width] + depth[near + (col + 9) % width]) * 0.36
          + depth[far + col] * 0.28;
        cloudAtlasPixels[index + 3] = Math.round(THREE.MathUtils.clamp(overhead * 1.32, 0, 1) * 255);
      }
    }
  }
  const texture = new THREE.DataTexture(cloudAtlasPixels, width, height);
  texture.name = 'sunlit-cumulus-density';
  texture.wrapS = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
