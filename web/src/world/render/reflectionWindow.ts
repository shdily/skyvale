import * as THREE from 'three';
import { BRIDGE_X, BRIDGE_Z, HALF_SPAN } from './rainBridge';

// Bounds are in world metres. The water shader displaces the mainland plane
// vertically, then projects the *undisplaced* xz position into harborInk.
// waterSwell in macroTerrain: .49 * (.038 + .022 + .012) = .03528 m.
// vOcean is zero in the creek and lake, even at the edge of a storm.
const swell = .04;
const spanX = HALF_SPAN + 6, spanZ = 27;
type Water = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
type Rect = { left: number; right: number; front: number; back: number };

function distanceXZ(r: Rect, x: number, z: number) {
  const dx = Math.max(0,r.left-x,x-r.right), dz = Math.max(0,r.front-z,z-r.back);
  return Math.sqrt(dx*dx+dz*dz);
}

// The .19 m separation exceeds the sum of the two ring widths (.070+.048).
// Their weights never add within a single stroke. Different strokes can all
// coincide, so accumulate the bounds for every pulse reaching this cell.
function wake(r: Rect, foot?: THREE.Vector4, strokes?: readonly THREE.Vector4[]) {
  if (!foot || !strokes) return 6*.19*1.25; // FieldMotion's first contact
  if (foot.w <= 0 || distanceXZ(r,foot.x,foot.z) > 12.05) return 0;
  let amplitude = 0;
  for (const pulse of strokes) {
    if (pulse.w <= 0 || pulse.z > 1.65) continue;
    // .28 + 1.62*age, plus .06 for noise, .070 for the edge, and roundoff.
    if (distanceXZ(r,pulse.x,pulse.y) > .42+1.62*pulse.z) continue;
    amplitude += .19*pulse.w*(1-THREE.MathUtils.smoothstep(pulse.z,.04,1.65));
  }
  return amplitude;
}

function mayReflect(texture: THREE.DataTexture | undefined, r: Rect, cx: number, cz: number,
                    width: number, depth: number, level?: number) {
  const image = texture?.image;
  if (!image?.data || texture!.generateMipmaps || texture!.flipY) return true;
  const { width: w, height: h, data } = image;
  // Include *both* taps of the linear filter. The height decode is affine,
  // so a quad of dry taps cannot hide a wet sample between texel centres.
  const x0 = Math.max(0, Math.floor(((r.left-cx)/width+.5)*w-.51));
  const x1 = Math.min(w-1, Math.ceil(((r.right-cx)/width+.5)*w-.49));
  const z0 = Math.max(0, Math.floor(((r.front-cz)/depth+.5)*h-.51));
  const z1 = Math.min(h-1, Math.ceil(((r.back-cz)/depth+.5)*h-.49));
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const i = z*w+x;
    if (level === undefined) {
      if (data[i] >= 49) return true; // creekDepth = sample * 5.1 - 1
    } else if ((data[4*i]*256+data[4*i+1])*185/65535-10 <= level+.04) return true;
  }
  return false;
}

/** Conservative water-footprint proxy. Dry land, including the long banks on
 * the rain bridge, must not trigger a whole reflected forest behind it. */
export function waterFootprint(water: Water, box: THREE.Box3, level: number, step: number, creek = false) {
  const u = water.material.uniforms;
  const { width, height } = water.geometry.parameters;
  const cells: Rect[] = [];
  for (let x = box.min.x; x < box.max.x; x += step) {
    for (let z = box.min.z; z < box.max.z; z += step) {
      const r = { left:x, right:Math.min(x+step,box.max.x), front:z, back:Math.min(z+step,box.max.z) };
      // creekDepth blends the two height fields on the outer .19 of the
      // patch. The centre is entirely controlled by the fine texture.
      if (creek && mayReflect(u.uCreekDepth?.value, r, BRIDGE_X, BRIDGE_Z, spanX*2, spanZ*2)) {
        cells.push(r);
      } else if (creek && Math.max(Math.abs(r.left-BRIDGE_X), Math.abs(r.right-BRIDGE_X)) < .8*spanX &&
                 Math.max(Math.abs(r.front-BRIDGE_Z), Math.abs(r.back-BRIDGE_Z)) < .8*spanZ) {
        continue;
      } else if (mayReflect(u.uDataTex?.value, r, water.position.x, water.position.z, width, height, level)) {
        cells.push(r);
      }
    }
  }
  return cells;
}

/** Clip the footprint against all six planes, expanding each half-space
 * by the full vertical excursion. Projecting just the rectangle corners
 * fails when they straddle the eye, especially when standing on a bridge. */
export class ReflectionWindow {
  private readonly vp = new THREE.Matrix4();
  private readonly view = new THREE.Frustum();
  private readonly polygon = new Float64Array(24);
  private readonly scratch = new Float64Array(24);
  private left = 0;
  private right = 0;
  private bottom = 0;
  private top = 0;
  private level = 0;
  private shift = 0;
  private readonly eye = new THREE.Vector3();

  begin(camera: THREE.Camera, level: number) {
    this.level = level;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.view.setFromProjectionMatrix(this.vp);
    this.shift = camera.projectionMatrix.elements[8];
    this.left = this.bottom = 1;
    this.right = this.top = 0;
  }

  include(cells: Rect[], margin: number, excursion = .4) {
    return this.includeCells(cells,margin,margin,excursion);
  }

  includeCreek(cells: Rect[], wetness: number) {
    // noise2 and filtered grain give |N.xz| <= (.135,.175) before
    // normalization. In creekWash, rotation preserves the drop radius.
    // Both lobes are nonnegative. Their difference times radius is bounded
    // by (.053+.30*age)*(1-smoothstep(.14,.96,age)) times wetness:
    // .012+.009+.032 for the crest, .012-.024+.012+.034 for the hollow.
    // On age intervals split at .35, .50, .65, taking the rising factor
    // at the right endpoint and fading factor at the left gives <= .170.
    const drop = .42*.17*Math.abs(wetness);
    return this.includeCells(cells,.052*(.49*.135+.018+drop),.074*(.84*.175+.0475+drop),swell,'water');
  }

  includeLake(cells: Rect[], foot?: THREE.Vector4, strokes?: readonly THREE.Vector4[]) {
    return this.includeCells(cells,.052*.33*.135,.074*.64*.175,swell,'lake',foot,strokes);
  }

  includeBay(cells: Rect[], stormExcursion?: number) {
    // A storm face can reach the shader's explicit +/- .22 clamp.
    return this.includeCells(cells,.052*(stormExcursion ? .22 : .135),
      .074*(stormExcursion ? .22 : .175),stormExcursion ?? swell,'water');
  }

  private includeCells(cells: Rect[], u: number, v: number, excursion: number,
                       mode?: 'water' | 'lake', foot?: THREE.Vector4, strokes?: readonly THREE.Vector4[]) {
    let any = false;
    for (let i = 0; i < cells.length; i++) {
      const r = cells[i];
      // harborInk attenuates both axes monotonically. Use the nearest
      // point of the entire cell, even when only part of it is in view.
      const scale = mode ? 1-.55*THREE.MathUtils.smoothstep(distanceXZ(r,this.eye.x,this.eye.z)-.05,14,90) : 1;
      const peak = mode === 'lake' ? wake(r,foot,strokes) : 0;
      const pad = mode ? .00025 : 0;
      if (this.project(r,(u+.052*peak)*scale+pad,(v+.074*peak)*scale+pad,excursion)) any = true;
      if (any && this.left <= 0 && this.right >= 1 && this.bottom <= 0 && this.top >= 1) break;
    }
    return any;
  }

  private project(r: Rect, marginU: number, marginV: number, excursion: number) {
    let a = this.polygon, b = this.scratch;
    a[0] = a[6] = r.left; a[2] = a[4] = r.right;
    a[1] = a[3] = r.front; a[5] = a[7] = r.back;
    let n = 8;
    for (let j = 0; j < 6; j++) {
      const plane = this.view.planes[j], normal = plane.normal;
      const h = plane.constant + normal.y*this.level + Math.abs(normal.y)*excursion + .002;
      let x = a[n-2], z = a[n-1], d = x*normal.x + z*normal.z + h, m = 0;
      for (let i = 0; i < n; i += 2) {
        const u = a[i], v = a[i+1], s = u*normal.x + v*normal.z + h;
        if ((d < 0) !== (s < 0)) {
          const t = d/(d-s);
          b[m++] = x+t*(u-x); b[m++] = z+t*(v-z);
        }
        if (s >= 0) { b[m++] = u; b[m++] = v; }
        x = u; z = v; d = s;
      }
      if (m === 0) return false;
      const swap = a; a = b; b = swap; n = m;
    }
    const e = this.vp.elements, y = this.level;
    for (let i = 0; i < n; i += 2) {
      const x = a[i], z = a[i+1], w = e[3]*x+e[7]*y+e[11]*z+e[15];
      if (w <= .001) {
        this.left = this.bottom = 0; this.right = this.top = 1;
        return true;
      }
      // Reflector mirrors camera up and look vectors. Their cross product
      // reverses the horizontal axis, including an off-axis camera's shift.
      const u = .5 - .5*(e[0]*x+e[4]*y+e[8]*z+e[12])/w - this.shift;
      const v = .5 + .5*(e[1]*x+e[5]*y+e[9]*z+e[13])/w;
      this.left = Math.min(this.left,u-marginU); this.right = Math.max(this.right,u+marginU);
      this.bottom = Math.min(this.bottom,v-marginV); this.top = Math.max(this.top,v+marginV);
    }
    return true;
  }

  write(target: THREE.WebGLRenderTarget) {
    const {width: w, height: h} = target;
    // harborInk clamps to [.002,.998]. Keep both bilinear taps and one
    // extra texel at the edges even for a wave projecting off screen.
    const x = Math.max(0,Math.floor(Math.min(.998,this.left)*w)-2);
    const y = Math.max(0,Math.floor(Math.min(.998,this.bottom)*h)-2);
    const right = Math.min(w,Math.ceil(Math.max(.002,this.right)*w)+2);
    const top = Math.min(h,Math.ceil(Math.max(.002,this.top)*h)+2);
    target.scissor.set(x,y,right-x,top-y);
    target.scissorTest = right-x < w || top-y < h;
  }
}
