import * as THREE from 'three';
import { makeSeededRandom } from '@/scene3d/shared/studioKit';

const CLOUD_ATLAS_WIDTH = 2048;
const CLOUD_ATLAS_HEIGHT = 384;
let cloudAtlasPixels: Uint8Array | undefined;

/** Bake line integrals of the cloud volume, its visible surface and sky occlusion. */
export function cloudAtlas(): THREE.DataTexture {
  const width = CLOUD_ATLAS_WIDTH;
  const height = CLOUD_ATLAS_HEIGHT;
  if (!cloudAtlasPixels) {
    // The nearer and farther halves of a lobe can have different radii.
    // Each interval crosses the bank's centre plane. Union the two ends
    // separately to avoid dark overlap seams between neighbouring lobes.
    const front = new Float32Array(width * height);
    const depth = new Float32Array(width * height);
    const random = makeSeededRandom(79233);
    const brush = makeSeededRandom(83101);
    // Azimuth, condensation level, half width and rise, then the offset of
    // the summit and the relative heights of its two shoulders. Vary the
    // skyline deliberately. A low cluster opens a window beside a tower.
    const banks = [
      [.012, .129, .055, .453, -.23, .46, .71],
      [.142, .192, .046, .489,  .16, .58, .32],
      [.304, .116, .040, .302, -.09, .73, .43],
      [.437, .228, .054, .510, -.29, .42, .82],
      [.579, .125, .043, .344,  .23, .64, .41],
      [.713, .162, .060, .626, -.10, .68, .57],
      [.865, .193, .040, .363,  .25, .78, .34],
    ];
    let floor = 0;
    const bounds = () => ({ x0: width, x1: -width, y0: height, y1: 0 });
    const regions: ReturnType<typeof bounds>[] = [];
    let rect = bounds();
    const roundedMax = (a: number, b: number) => {
      const join = Math.max(0, Math.min(a,b,.105-Math.abs(a-b)));
      return Math.max(a,b) + join*join*1.8;
    };
    const puff = (x: number, y: number, w: number, h: number, radius: number, bias: number) => {
      const left = Math.floor((x - w) * width);
      const right = Math.ceil((x + w) * width);
      const bottom = Math.max(0, Math.floor((y - h) * height));
      const top = Math.min(height - 1, Math.ceil((y + h) * height));
      rect.x0 = Math.min(rect.x0,left);
      rect.x1 = Math.max(rect.x1,right);
      rect.y0 = Math.min(rect.y0,bottom);
      rect.y1 = Math.max(rect.y1,top);
      for (let row = bottom; row <= top; row++) {
        // The lower rolls dissolve into a common, slightly soft shelf.
        const foot = THREE.MathUtils.smoothstep(row / height, floor-.027, floor+.028);
        if (foot === 0) continue;
        const py = (row / height - y) / h;
        const yy = 1-py*py;
        if (yy <= 0) continue;
        const rowRadius = radius*foot;
        const start = row*width;
        for (let col = left; col <= right; col++) {
          const px = (col / width - x) / w;
          const section = yy - px*px;
          if (section <= 0) continue;
          const i = start + ((col+width) % width);
          // Analytic chord through an ellipsoid with a denser core.
          const chord = rowRadius*Math.sqrt(section)*(.72+.28*section);
          const rear = roundedMax(2*depth[i]-front[i],chord*(1-bias));
          front[i] = roundedMax(front[i],chord*(1+bias));
          depth[i] = .5*(front[i]+rear);
        }
      }
    };
    for (const [x, y, w, h, peak, left, right] of banks) {
      floor = y;
      rect = bounds();
      regions.push(rect);
      const roll = (dx: number, dy: number, rx: number, ry: number, radius: number, bias = 0) =>
        puff(x + dx*w, y + dy*h, rx*w, ry*h, radius,bias);
      // Grow smaller curls from *inside* the large lobes. Their centres
      // overlap the parent even at low resolution, so a crown cannot shed
      // detached specks when the camera moves or the atlas mip changes.
      const tower = (dx: number, top: number, rx: number, ry: number, count: number) => {
        const dy = top - ry;
        roll(dx, dy, rx, ry, .87,-.10);
        for (let i = 0; i < count; i++) {
          const angle = Math.PI * (i + .22 + .56*random()) / count;
          const radius = .28 + .19*random();
          const cx = dx + .79*rx*Math.cos(angle), cy = dy + .79*ry*Math.sin(angle);
          roll(cx, cy, rx*radius, ry*radius, .58 + .17*random(),.11);
          // A second curl on the upper lip catches light at grazing angles.
          // Bake its thickness once, sharing the atlas and existing mips.
          for (let j = -1; j <= 1; j++) {
            const tip = angle + (.67*j + .24*brush());
            const size = radius*(.25+.27*brush());
            roll(cx + .81*rx*radius*Math.cos(tip), cy + .81*ry*radius*Math.sin(tip),
              rx*size, ry*size, .32+.25*brush(),.22);
          }
        }
      };
      roll(0, .094, 1, .215, .59,-.14);
      roll(peak*.55, .315, .604, .318, .67,-.08);
      tower(peak, 1, .405, .397, 5);
      tower(-.467 + peak*.41, left, .342, left*.48, 3);
      tower( .467 + peak*.41, right, .363, right*.47, 4);
      // A few soft foreground lobes turn the light across the lower body.
      for (let i = -3; i <= 3; i++) {
        const size = .22 + .053*random() - .023*Math.abs(i);
        roll(i*.277, .12 + random()*.095, size, size*.98, .72 + .18*random(),.16);
      }
    }
    // Clamp Y once per scanline. The X neighbourhood wraps across the west
    // meridian, including the occluders high above the visible silhouette.
    const line = (y: number) => Math.max(0, Math.min(height - 1, y)) * width;
    // Empty sky has zero thickness, upright normals and no occlusion.
    // Use a clamping view for linear quantisation and pass the same bytes
    // to Three without a second allocation or a texture format change.
    const pixels = new Uint8ClampedArray(width * height * 4);
    new Uint32Array(pixels.buffer).fill(0x00808000);
    const writeRow = (row: number, x0: number, x1: number) => {
      const mid = row * width;
      const down = line(row - 4), up = line(row + 4);
      const lo = line(row - 3), hi = line(row + 3);
      const near = line(row + 18), far = line(row + 34);
      for (let x = x0-9; x <= x1+9; x++) {
        const col = (x+width)%width;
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
          pixels[index] = (edge + edge * (1 - edge) * flecks * .09) * 255;
        }
        const nx = (front[mid + (col + width - 5) % width] - front[mid + (col + 5) % width])*2.28;
        const ny = (front[down + col] - front[up + col])*1.86;
        const invLength = .5 / Math.sqrt(1 + nx*nx + ny*ny);
        pixels[index + 1] = (nx * invLength + .5) * 255;
        pixels[index + 2] = (ny * invLength + .5) * 255;
        const overhead = (depth[near + (col + width - 9) % width] + depth[near + (col + 9) % width]) * 0.36
          + depth[far + col] * 0.28;
        pixels[index + 3] = overhead * 1.32 * 255;
      }
    };
    // Padding covers every gradient and occlusion tap, including the
    // first tower's footprint that crosses the cylindrical seam.
    for (const {x0,x1,y0,y1} of regions) {
      const end = Math.min(height-1,y1+4);
      for (let row = Math.max(0,y0-34); row <= end; row++) writeRow(row,x0,x1);
    }
    cloudAtlasPixels = new Uint8Array(pixels.buffer);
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
