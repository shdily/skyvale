import * as THREE from 'three';
import { makeSeededRandom } from '@/scene3d/shared/studioKit';

const CLOUD_ATLAS_WIDTH = 2048;
const CLOUD_ATLAS_HEIGHT = 384;
let cloudAtlasPixels: Uint8Array | undefined;

/** Store optical thickness, two relief gradients and a soft underside occlusion field. */
export function cloudAtlas(): THREE.DataTexture {
  const width = CLOUD_ATLAS_WIDTH;
  const height = CLOUD_ATLAS_HEIGHT;
  if (!cloudAtlasPixels) {
    const depth = new Float32Array(width * height);
    const random = makeSeededRandom(79233);
    const brush = makeSeededRandom(83101);
    // Azimuth, condensation level, half width and rise, then the offset of
    // the summit and the relative heights of its two shoulders. Vary the
    // skyline deliberately. A low cluster opens a window beside a tower.
    const banks = [
      [.012, .129, .055, .426, -.23, .46, .71],
      [.142, .192, .046, .489,  .16, .58, .32],
      [.304, .116, .040, .272, -.09, .73, .43],
      [.437, .228, .054, .447, -.29, .42, .82],
      [.579, .125, .043, .344,  .23, .64, .41],
      [.713, .162, .060, .538, -.10, .68, .57],
      [.865, .193, .040, .313,  .25, .78, .34],
    ];
    let floor = 0;
    const puff = (x: number, y: number, w: number, h: number, density: number) => {
      const left = Math.floor((x - w) * width);
      const right = Math.ceil((x + w) * width);
      const bottom = Math.max(0, Math.floor((y - h) * height));
      const top = Math.min(height - 1, Math.ceil((y + h) * height));
      for (let row = bottom; row <= top; row++) {
        // The lower rolls dissolve into a common, slightly soft shelf.
        const foot = THREE.MathUtils.smoothstep(row / height, floor-.027, floor+.028);
        if (foot === 0) continue;
        const py = (row / height - y) / h;
        const yy = py * py;
        for (let col = left; col <= right; col++) {
          const px = (col / width - x) / w;
          const r = px * px + yy;
          if (r >= 1) continue;
          const index = row * width + (col + width) % width;
          const crest = Math.pow(1 - r, 0.67) * density * foot;
          const previous = depth[index];
          const merge = Math.max(0, Math.min(previous, crest, 0.12 - Math.abs(previous - crest)));
          depth[index] = Math.max(previous, crest) + merge * merge * 1.6;
        }
      }
    };
    for (const [x, y, w, h, peak, left, right] of banks) {
      floor = y;
      const roll = (dx: number, dy: number, rx: number, ry: number, density: number) =>
        puff(x + dx*w, y + dy*h, rx*w, ry*h, density);
      // Grow smaller curls from *inside* the large lobes. Their centres
      // overlap the parent even at low resolution, so a crown cannot shed
      // detached specks when the camera moves or the atlas mip changes.
      const tower = (dx: number, top: number, rx: number, ry: number, count: number) => {
        const dy = top - ry;
        roll(dx, dy, rx, ry, .87);
        for (let i = 0; i < count; i++) {
          const angle = Math.PI * (i + .22 + .56*random()) / count;
          const radius = .28 + .19*random();
          const cx = dx + .79*rx*Math.cos(angle), cy = dy + .79*ry*Math.sin(angle);
          roll(cx, cy, rx*radius, ry*radius, .58 + .17*random());
          // A second curl on the upper lip catches light at grazing angles.
          // Bake its thickness once, sharing the atlas and existing mips.
          for (let j = -1; j <= 1; j++) {
            const tip = angle + (.67*j + .24*brush());
            const size = radius*(.25+.27*brush());
            roll(cx + .81*rx*radius*Math.cos(tip), cy + .81*ry*radius*Math.sin(tip),
              rx*size, ry*size, .32+.25*brush());
          }
        }
      };
      roll(0, .094, 1, .215, .59);
      roll(peak*.55, .315, .604, .318, .67);
      tower(peak, 1, .405, .397, 5);
      tower(-.467 + peak*.41, left, .342, left*.48, 3);
      tower( .467 + peak*.41, right, .363, right*.47, 4);
      // A few soft foreground lobes turn the light across the lower body.
      for (let i = -3; i <= 3; i++) {
        const size = .22 + .053*random() - .023*Math.abs(i);
        roll(i*.277, .12 + random()*.095, size, size*.98, .72 + .18*random());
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
      const near = line(row + 18), far = line(row + 34);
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
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
