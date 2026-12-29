import * as THREE from 'three';
import { makeSeededRandom } from '@/scene3d/shared/studioKit';

const CLOUD_ATLAS_WIDTH = 2048;
const CLOUD_ATLAS_HEIGHT = 384;
let cloudAtlasPixels: Uint8Array | undefined;

// Periodic mixing field in the cloud's local frame. A large eddy moves
// several neighbouring updrafts together. Finer scales erode their rims.
// Build it once, away from the inner loop that integrates each lobe.
function mixingField() {
  const random = makeSeededRandom(31991);
  const field = new Float32Array(256 * 256);
  const grid = new Float32Array(64 * 64);
  const blend = new Float32Array(64);
  const octave = (span: number, weight: number) => {
    const count = 256 / span;
    for (let i = 0; i < count * count; i++) grid[i] = 2 * random() - 1;
    for (let i = 0; i < span; i++) {
      const t = i / span;
      blend[i] = t*t*(3-2*t);
    }
    for (let y = 0; y < 256; y++) {
      const low = Math.floor(y / span) * count;
      const high = (low + count) % (count * count);
      const t = blend[y % span];
      let i = y * 256;
      for (let cell = 0; cell < count; cell++) {
        const end = (cell + 1) % count;
        const a = grid[low+cell] + (grid[high+cell]-grid[low+cell])*t;
        const b = grid[low+end] + (grid[high+end]-grid[low+end])*t;
        for (let x = 0; x < span; x++) field[i++] += weight*(a+(b-a)*blend[x]);
      }
    }
  };
  octave(64, .31);
  octave(32, .30);
  octave(16, .22);
  octave(8, .12);
  octave(4, .05);
  return field;
}

/** R is optical path, GB the projected near normal and A sky occlusion. */
export function cloudAtlas(): THREE.DataTexture {
  const width = CLOUD_ATLAS_WIDTH;
  const height = CLOUD_ATLAS_HEIGHT;
  const wrap = width-1; // The azimuth has a power-of-two period.
  if (!cloudAtlasPixels) {
    const front = new Float32Array(width * height);
    const depth = new Float32Array(width * height);
    const mixing = mixingField();
    const base = new Float32Array(width);
    const random = makeSeededRandom(79233);
    const eddy = makeSeededRandom(83101);
    // Azimuth, condensation level, horizontal radius, rise, summit and
    // shoulder heights. These openings also control when the sun emerges.
    const banks = [
      // Two unequal western updrafts have separate feet. The open air
      // in between shows the farther deck as the wind crosses the bay.
      [.966, .165, .037, .616, -.16, .62, .48],
      [.142, .192, .046, .489, -.20, .58, .32],
      [.304, .138, .042, .392, -.13, .79, .47],
      [.437, .228, .054, .563, -.29, .42, .79],
      [.579, .149, .041, .410,  .23, .67, .36],
      [.713, .173, .059, .648, -.10, .68, .51],
      [.865, .201, .042, .477,  .25, .81, .46],
      [.054, .185, .025, .455,  .13, .68, .42],
    ];
    const bounds = () => ({
      left: new Int16Array(height).fill(width),
      right: new Int16Array(height).fill(-width),
      y0: height, y1: 0,
    });
    const regions: ReturnType<typeof bounds>[] = [];
    let rect = bounds();
    let floor = 0, shift = 0, shear = 0;
    const roundedMax = (a: number, b: number) => {
      if (a === 0 || b-a >= .145) return b;
      if (a-b >= .145) return a;
      const join = Math.min(a,b,.145-Math.abs(a-b));
      return Math.max(a,b) + join*join*1.45;
    };

    // All chords meet the same interior plane. The visible and hidden
    // halves have different radii. Union their outer ends independently.
    const puff = (x: number, y: number, w: number, h: number, radius: number,
      bias: number, tilt: number, scud = false) => {
      const cx = x * width, cy = y * height;
      const rx = w * width, ry = h * height;
      const invX = 1/rx, invY = 1/ry;
      const bottom = Math.max(0, Math.floor(cy - ry));
      const top = Math.min(height - 1, Math.ceil(cy + ry));
      rect.y0 = Math.min(rect.y0,bottom);
      rect.y1 = Math.max(rect.y1,top);
      // For q=1-r² the density of a ray through the mixing layer is
      // min(1,q/shell). Its exact integral is proportional to the difference
      // of two positive 3/2 powers. Add a denser core proportional to q.
      // Both the chord and its slope now vanish at the outer surface.
      const fine = Math.min(1, 15 / Math.min(rx,ry));
      const shell = .12 + .39*fine;
      const shellScale = radius*.77 / (1-(1-shell)*Math.sqrt(1-shell));
      const coreScale = radius*.23;
      const erosion = scud ? .86 : .165 + .245*fine;
      const seed = shift + Math.floor(eddy()*35);
      const foot = floor - (scud ? 17 : 9);
      const invRise = scud ? 1/10 : 1/17;
      for (let row = bottom; row <= top; row++) {
        const py = (row-cy)*invY;
        const yy = 1 - py*py;
        if (yy <= 0) continue;
        const center = cx + rx * tilt * py;
        const span = rx * Math.sqrt(yy);
        const start = Math.ceil(center-span), end = Math.floor(center+span);
        rect.left[row] = Math.min(rect.left[row],start);
        rect.right[row] = Math.max(rect.right[row],end);
        const line = row*width;
        const phase = row*(scud ? 3 : 1)+seed;
        const yNoise = (phase & 255) << 8;
        const yBend = ((phase+101) & 255) << 8;
        const nearBase = row < floor + 36;
        for (let col = start; col <= end; col++) {
          const px = (col-center)*invX;
          const dry = Math.max(0,.39 - mixing[yNoise + ((col+shift) & 255)]);
          const q = yy - px*px - erosion * dry;
          if (q <= 0) continue;
          const column = col & wrap;
          const i = line + column;
          const inner = Math.max(0, q-shell);
          const outerChord = q*Math.sqrt(q);
          let chord = shellScale*(outerChord-inner*Math.sqrt(inner)) + coreScale*outerChord;
          if (nearBase) {
            const t = (row-foot-base[column])*invRise;
            if (t <= 0) continue;
            if (t < 1) chord *= t*t*(3-2*t);
          }
          // Displace the two ends together along the ray. This exposes
          // folds in the lit face while preserving the integrated chord.
          const bend = bias + .43*mixing[yBend + ((col+113)&255)];
          const far = roundedMax(2*depth[i]-front[i],chord*(1-bend));
          front[i] = roundedMax(front[i],chord*(1+bend));
          depth[i] = .5*(front[i]+far);
        }
      }
    };

    const prepareBase = () => {
      // Condensation follows the local moist layer. A long undulation
      // rides over short, humid pockets where strands develop below it.
      for (let col = 0; col < width; col++) {
        const k = (col + shift) & 255;
        base[col] = 24*mixing[(shift<<8)+k] + 10*mixing[((shift^83)<<8)+((k*2)&255)];
      }
    };
    for (const [x, y, w, h, peak, left, right] of banks) {
      rect = bounds();
      regions.push(rect);
      floor = y * height;
      shift = Math.floor(256*random());
      shear = .28*random() - .09;
      prepareBase();
      const roll = (dx: number, dy: number, rx: number, ry: number,
        depth: number, bias: number, tilt: number, scud = false) =>
        puff(x + (dx+shear*dy)*w, y + dy*h, rx*w, ry*h, depth, bias, tilt, scud);

      const tower = (dx: number, top: number, rx: number, ry: number, count: number) => {
        const dy = top - ry;
        const lean = .35*random() - .17;
        roll(dx,dy,rx,ry,.987,-.09,lean);
        // New turrets emerge in uneven groups. Their flow is inherited
        // from this updraft, with a separate tilt and width for each curl.
        const start = .09 + .35*random();
        for (let i = 0; i < count; i++) {
          const angle = start + (Math.PI-.49) * (i+.89*random()) / count;
          const size = .32 + .23*random();
          const rise = .765 + .233*random();
          const ax = Math.cos(angle), ay = Math.sin(angle);
          const cx = dx + rx*rise*(ax+lean*ay), cy = dy + ry*rise*ay;
          const sx = rx*size*(.82+.43*random()), sy = ry*size*(.78+.46*random());
          const depth = .36+.675*size+.09*random();
          roll(cx,cy,sx,sy,depth,.16,lean+.5*random()-.25);
          const curls = 2 + Math.floor(4*random());
          for (let j = 0; j < curls; j++) {
            const direction = angle + (random()-.5)*2.4;
            const spread = .755+.30*random();
            const ratio = .28+.40*random();
            const tip = depth*(.19+.64*ratio);
            roll(cx + sx*spread*Math.cos(direction), cy + sy*spread*Math.sin(direction),
              sx*ratio, sy*ratio*(.66+.72*random()), tip,.25,.75*random()-.32);
          }
        }
      };
      roll(0,.086,1.01,.217,.564,-.14,.12*random()-.06);
      roll(peak*.53,.30,.629,.322,.795,-.09,shear);
      tower(peak,1,.375,.365,5);
      tower(-.475 + peak*.39,left,.374,left*.53,3 + Math.floor(2*random()));
      tower( .466 + peak*.38,right,.391,right*.49,3 + Math.floor(2*random()));
      // Broad low cells in front of the towers. Stagger their altitude
      // and size along the bank, then pull out a few thin trailing wisps.
      for (let i = 0; i < 8; i++) {
        const dx = (i+random()*.91)*.232-.902;
        const size = .164+.119*random()-.042*Math.abs(dx);
        roll(dx,.053 + random()*.205,size,size*(.53+.56*random()),
          .75+.228*random(),.16,.54*random()-.24);
      }
      for (let i = 0; i < 9; i++) {
        const side = random() < .5 ? -1 : 1;
        const dx = side*(.38+.69*random());
        roll(dx,-.052+.122*random(),.092+.22*random(),.024+.052*random(),
          .14+.18*random(),-.07,side*(.22+.83*random()),true);
      }
    }

    const pixels = new Uint8ClampedArray(width*height*4);
    new Uint32Array(pixels.buffer).fill(0x00808000);
    // Bound each scanline by the contributing rays, including the normal
    // and sky-occlusion taps of otherwise transparent texels.
    const writeRow = (y: number, left: Int16Array, right: Int16Array) => {
      const lo = Math.max(0,y-3), hi = Math.min(height-1,y+3);
      const a = Math.min(height-1,y+11), b = Math.min(height-1,y+35);
      const start = Math.min(left[y]-3,left[lo],left[hi],left[a]-9,left[b]);
      const end = Math.max(right[y]+3,right[lo],right[hi],right[a]+9,right[b]);
      const mid = y*width, down = lo*width, up = hi*width;
      const near = a*width, far = b*width;
      for (let x=start; x<=end; x++) {
        const col = x & wrap;
        const i = (mid+col)*4;
        pixels[i] = depth[mid+col]*255;
        // Match the non-square angular footprint of an atlas texel.
        const nx = (front[mid+((col-2)&wrap)]-front[mid+((col+2)&wrap)])*3.94;
        const ny = (front[down+col]-front[up+col])*3.67;
        const invLength = .5 / Math.sqrt(1+nx*nx+ny*ny);
        pixels[i+1] = (nx*invLength+.5)*255;
        pixels[i+2] = (ny*invLength+.5)*255;
        const overhead = (depth[near+((col-9)&wrap)]+depth[near+((col+9)&wrap)])*.33
          + depth[far+col]*.34;
        pixels[i+3] = overhead*1.32*255;
      }
    };
    for (const {left,right,y0,y1} of regions) {
      const end = Math.min(height-1,y1+4);
      for (let y=Math.max(0,y0-35); y<=end; y++) writeRow(y,left,right);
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
