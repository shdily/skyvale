import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, MathUtils, Matrix4,
  Mesh, MeshBasicMaterial, Sphere, Vector3, type Camera,
} from 'three';
import type { ShoreActor, ShoreSurface } from '../nodes/shorePartner';

export type CallAction = 'recall' | 'call';
export const CALL_SECONDS = { call: 2.4, recall: 2.18 } as const;
const { smoothstep, clamp } = MathUtils;
const SUN = new Color(0xffad32), LIGHT = new Color(2.6, 2.1, 1.29);
const SPRING = new Color(0x00ccdf), FOAM = new Color(1.1, 2.2, 2.4);
const ROSE = new Color(0xff447b), SILK = new Color(2.2, 1.15, 1.5);
const fract = (n: number) => n - Math.floor(n);
const TAU = 2 * Math.PI;
const SAMPLES = 288;
const DENSITY = 5; // Five knots per metre, anchored to the world, not the camera.
const CELLS = 32*32;

function dynamic(count: number, size: number) {
  return new BufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage);
}

/** The ground sampler includes buildings and bridge decks. Cache only the
 * patch touched by a gesture, retaining overlapping cells when the pet walks. */
class CallFloor {
  surface?: ShoreSurface;
  private readonly keys = new Int32Array(CELLS);
  private readonly ground = new Float32Array(CELLS);
  private readonly support = new Float32Array(CELLS);
  private next = 0;
  private last = 0;

  reset(surface?: ShoreSurface) {
    this.surface = surface;
    this.next = this.last = 0;
    if (surface) this.keys.fill(-2147483648);
  }

  /** The first frame of the spiral touches the entire silhouette. Spread
   * those samples over the hand gesture. A frozen clock does no extra work. */
  prime(x: number, z: number, radius: number, time: number) {
    if (time <= this.last) return;
    this.last = time;
    const half = Math.ceil((radius+.16)*DENSITY)+2, side = 2*half+1;
    const end = Math.min(this.next+48, side*side);
    const left = Math.round(x*DENSITY)-half, near = Math.round(z*DENSITY)-half;
    for (; this.next<end; this.next++)
      this.knot(left+this.next%side, near+Math.floor(this.next/side), true);
  }

  private knot(x: number, z: number, raw = false): number {
    const slot = (x & 31) + ((z & 31) << 5), key = x + z * 65536;
    if (this.keys[slot] !== key) {
      const surface = this.surface!;
      const wx = x/DENSITY, wz = z/DENSITY;
      const terrain = surface.sampleVisualGround(wx,wz), water = surface.waterHeight(wx,wz);
      this.keys[slot] = key;
      this.ground[slot] = Math.max(Number.isFinite(terrain) ? terrain : -1e4,
        water !== undefined && Number.isFinite(water) ? water : -1e4);
      this.support[slot] = NaN;
    }
    const h = this.ground[slot];
    if (raw) return h;
    if (Number.isNaN(this.support[slot])) {
      // A plane needs no extra lift. A change of slope at a stair lip
      // raises the low side before interpolation, without snapping to steps.
      const l = this.knot(x-1,z,true), r = this.knot(x+1,z,true);
      const b = this.knot(x,z-1,true), f = this.knot(x,z+1,true);
      // A diagonal tread can cross only one corner of the cache cell.
      const lb = this.knot(x-1,z-1,true), lf = this.knot(x-1,z+1,true);
      const rb = this.knot(x+1,z-1,true), rf = this.knot(x+1,z+1,true);
      const bend = Math.max(Math.abs(l+r-2*h), Math.abs(b+f-2*h),
        Math.abs(lb+rf-2*h), Math.abs(lf+rb-2*h), Math.abs(lb+h-l-b),
        Math.abs(lf+h-l-f), Math.abs(rb+h-r-b), Math.abs(rf+h-r-f));
      this.support[slot] = Math.min(Math.max(h,l,r,b,f,lb,lf,rb,rf), h+bend);
    }
    return this.support[slot];
  }

  at(x: number, z: number) {
    const i = Math.floor(x*DENSITY), j = Math.floor(z*DENSITY);
    const u = x*DENSITY-i, v = z*DENSITY-j;
    const a = this.knot(i,j)*(1-u) + this.knot(i+1,j)*u;
    const b = this.knot(i,j+1)*(1-u) + this.knot(i+1,j+1)*u;
    return a*(1-v) + b*v + .012;
  }
}

/** A wind seed leaves the palm and opens into a spiral following the actual
 * companion's silhouette. Its origin is latched on release, never on menu open. */
export class PartnerCall {
  readonly group = new Group();
  private readonly floor = new CallFloor();
  private readonly geometry = new BufferGeometry();
  private readonly paint = new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide,
  });
  private readonly light = new Mesh(this.geometry, this.paint);
  private readonly vertices = dynamic(3072, 3);
  private readonly shades = dynamic(3072, 4);
  private readonly indices = new BufferAttribute(new Uint16Array(12288), 1).setUsage(DynamicDrawUsage);
  private readonly streams = [this.vertices, this.shades, this.indices];
  private readonly samples = Array.from({length: SAMPLES}, () => new Vector3());
  private readonly release = new Vector3();
  private readonly start = new Vector3();
  private readonly end = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly p = new Vector3();
  private readonly q = new Vector3();
  private readonly tangent = new Vector3();
  private readonly color = new Color();
  readonly focus = new Vector3();
  readonly center = new Vector3();
  private released = false;
  private count = 0;
  private n = 0;
  private height = 1;
  private width = 1;
  private mid = 0;
  private span = 1;

  constructor() {
    this.group.name = 'partner-call';
    this.geometry.setAttribute('position', this.vertices);
    this.geometry.setAttribute('color', this.shades);
    this.geometry.setIndex(this.indices);
    this.geometry.boundingSphere = new Sphere();
    this.paint.forceSinglePass = true;
    this.light.name = 'wind-seed';
    this.light.layers.set(1);
    this.light.renderOrder = 5;
    this.light.matrixAutoUpdate = false;
    this.light.raycast = () => {};
    this.group.add(this.light);
    this.clear();
  }

  /** Bounded single sample, independent of the high resolution triangle count.
   * getVertexPosition also resolves the current skin and morph targets. */
  begin(actor: ShoreActor, surface?: ShoreSurface) {
    this.clear();
    const { group, body } = actor;
    group.updateWorldMatrix(true, true);
    const parts: Mesh[] = [];
    let total = 0;
    group.traverseVisible(node => {
      if (!(node instanceof Mesh) || node.name.includes('contact') || node.name.includes('shadow')) return;
      const { material, geometry } = node;
      if (!Array.isArray(material) && (!material.visible || material.opacity < .25)) return;
      const count = geometry.getAttribute('position')?.count;
      if (count) { parts.push(node); total += count; }
    });
    if (!total) return false;
    const inverse = new Matrix4().copy(group.matrixWorld).invert();
    let base = 0, part = 0, low = Infinity, high = -Infinity;
    const rootY = this.p.setFromMatrixPosition(group.matrixWorld).y;
    for (let i=0; i<SAMPLES; i++) {
      const index = Math.floor(total * (i + .5) / SAMPLES);
      while (index - base >= parts[part].geometry.attributes.position.count)
        base += parts[part++].geometry.attributes.position.count;
      const mesh = parts[part];
      const point = mesh.getVertexPosition(index - base, this.samples[i]).applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(point.x + point.y + point.z)) return false;
      low = Math.min(low, point.y);
      high = Math.max(high, point.y);
      point.applyMatrix4(inverse);
    }
    this.height = clamp(high - low, body.height * .68, body.height * 1.32);
    this.mid = .5 * (high + low) - rootY;
    this.width = Math.max(.19, body.radius, this.height * .36);
    this.center.setFromMatrixPosition(group.matrixWorld).y += this.mid;
    this.focus.copy(this.center);
    this.floor.reset(surface);
    return true;
  }

  private point(p: Vector3, color: Color, opacity: number, dx=0, dy=0) {
    const i = this.count++;
    const r = this.right, u = this.up;
    const x = p.x+r.x*dx+u.x*dy, y = p.y+r.y*dx+u.y*dy, z = p.z+r.z*dx+u.z*dy;
    // Transparent tips still contribute to the visible interior of every
    // triangle. Check their actual camera-facing offset, not just the centre.
    this.vertices.setXYZ(i, x, this.floor.surface ? Math.max(y,this.floor.at(x,z)) : y, z);
    this.shades.setXYZW(i, color.r, color.g, color.b, opacity);
    return i;
  }

  private tri(a: number, b: number, c: number) {
    const indices = this.indices.array;
    indices[this.n++] = a;
    indices[this.n++] = b;
    indices[this.n++] = c;
  }

  private spark(p: Vector3, radius: number, color: Color, opacity: number, lean: number) {
    const i = this.point(p, color, opacity);
    this.point(p, color, 0, -radius, 0);
    this.point(p, color, 0, radius*lean, radius*1.55);
    this.point(p, color, 0, radius, 0);
    this.point(p, color, 0, -radius*lean, -radius*1.55);
    this.tri(i,i+1,i+2); this.tri(i,i+2,i+3);
    this.tri(i,i+3,i+4); this.tri(i,i+4,i+1);
  }

  private arc(t: number, out: Vector3) {
    out.lerpVectors(this.start, this.end, t);
    out.y += this.span * 4 * t * (1-t);
    return out;
  }

  /** The three columns across each ribbon fade from a fine luminous core
   * towards both edges. Its width faces the lens, even during a camera pan. */
  private strand(p: Vector3, prev: Vector3, width: number, edge: Color, core: Color, gain: number, first: boolean) {
    const v = this.tangent.subVectors(p, prev);
    const h = v.dot(this.right), k = v.dot(this.up);
    const scale = width / Math.max(1e-7, Math.hypot(h,k));
    const i = this.point(p, edge, 0, k*scale, -h*scale);
    this.point(p, core, gain);
    this.point(p, edge, 0, -k*scale, h*scale);
    if (!first) {
      this.tri(i-3,i,i-2); this.tri(i-2,i,i+1);
      this.tri(i-2,i+1,i-1); this.tri(i-1,i+1,i+2);
    }
    prev.copy(p);
  }

  private flight(time: number, returning: boolean, reduced: boolean) {
    const edge = returning ? ROSE : SUN, core = returning ? SILK : LIGHT;
    const begin = returning ? 1.15 : .46;
    const finish = returning ? 1.85 : 1.04;
    const t = clamp((time-begin)/(finish-begin), 0, 1);
    const fade = smoothstep(time, begin-.23, begin) * (1-smoothstep(time, finish, finish+.13));
    if (!fade) return;
    const power = fade*(reduced ? .6 : 1);
    const len = Math.min(t,reduced ? .17 : .46);
    if (len > .001) {
      const start = t-len;
      this.arc(start, this.q);
      for (let i=0; i<=24; i++) {
        const u = i/24;
        const position = this.arc(start+u*len, this.p);
        this.strand(position,this.q,.067*u,edge,this.color.copy(edge).lerp(core,u*u),power*u,i===0);
      }
      for (let i=0; i<(reduced ? 3 : 15); i++) {
        const u = fract(.618034*i+time*1.76);
        const p = this.arc(t-len*u,this.p);
        p.y += (.12*Math.cos(i*9)-.09*u)*u;
        p.x += .14*Math.sin(i*3.7)*u;
        p.z -= .16*Math.cos(i*5.2)*u;
        this.spark(p,.019+.026*fract(i*.37),i%3?core:edge,(1-u)*power,i%2-.5);
      }
    }
    const seed = this.arc(t, this.p);
    if (this.floor.surface) seed.y = Math.max(seed.y,this.floor.at(seed.x,seed.z));
    this.focus.copy(seed);
    this.spark(seed,.245,edge,power*.64,.23);
    this.spark(seed,.098,edge,power,-.3);
    this.spark(seed,.046,core,fade,.48);
  }

  private blossom(time: number, returning: boolean, reduced: boolean, actor: ShoreActor) {
    const gain = returning ? smoothstep(time,.32,.64)*(1-smoothstep(time,1.14,1.43))
      : smoothstep(time,.88,1.055)*(1-smoothstep(time,1.29,1.89));
    if (!gain) return;
    const edge = returning ? ROSE : SPRING, core = returning ? SILK : FOAM;
    const power = gain*(reduced ? .46 : 1);
    const envelope = returning ? 1-smoothstep(time,.94,1.21) : smoothstep(time,.92,1.37);
    const lift = this.height*.53;
    const radius = this.width + .11;
    const spin = (returning ? -time : time)*(reduced ? .9 : 5.8);
    for (let j=0; j<(reduced ? 1 : 3); j++) {
      const twist = spin + j*TAU/3;
      const center = this.center;
      for (let i=0; i<=42; i++) {
        const u=i/42, angle=twist+u*TAU*.76;
        const a = Math.sin(u*Math.PI);
        const r = radius*envelope*(.53+.58*a);
        // Lift the foot of each section on the uphill side. Keep the crest
        // at the real silhouette rather than lifting the entire spiral.
        const x = center.x+r*Math.sin(angle), z = center.z+r*Math.cos(angle);
        const width = (.037+this.height*.038)*a;
        const bottom = center.y - .86*lift*envelope;
        const base = this.floor.surface ? Math.max(bottom,this.floor.at(x,z)+.018+width) : bottom;
        const p = this.p.set(x, base*(1-u) + (center.y+lift*envelope)*u, z);
        if (!i) this.q.copy(p);
        this.strand(p,this.q,width,edge,
          this.color.copy(edge).lerp(core, a*a*.66),power*a,i===0);
      }
    }

    const r = clamp(.055*this.height,.027,.098);
    for (let i=0; i<SAMPLES; i+=reduced?4:1) {
      const f = fract(i*.618034);
      const t = returning ? time+.105*f : time-.092*f;
      const travel = returning ? smoothstep(t,.99,1.24) : 1-smoothstep(t,.92,1.175);
      const age = returning ? 1-smoothstep(t,.54,1.05) : smoothstep(t,1.18,1.84);
      const w = this.p.copy(this.samples[i]).applyMatrix4(actor.group.matrixWorld);
      const angle = i*2.39996 + spin*.51;
      const curl = (age*.42+Math.sin(travel*Math.PI)*.27)*radius;
      w.lerp(this.center,travel);
      w.x += Math.cos(angle)*curl;
      w.z += Math.sin(angle)*curl;
      w.y += age*lift*(.23+.65*f);
      const pulse = (1-age)*power * (.58+.42*f);
      this.spark(w,r*(.73+.52*f), i%4 ? edge : core, pulse, .62*Math.cos(angle));
    }
    this.spark(this.center, (.24 + lift*.58)*(1-envelope), edge, power*.25, .34);
  }

  update(action: CallAction, time: number, actor: ShoreActor, hand: Vector3, camera: Camera, reduced: boolean) {
    this.count = this.n = 0;
    const returning = action === 'recall';
    const group = actor.group;
    group.updateWorldMatrix(true,false);
    this.center.setFromMatrixPosition(group.matrixWorld).y += this.mid;
    if (this.floor.surface && time < (returning ? .32 : .88))
      this.floor.prime(this.center.x,this.center.z,this.width,time);
    this.focus.copy(this.center);
    // From the last visible pose to the waiting hand. In the other direction
    // capture the launch pose once so the trail never sticks to the thrower.
    if (!this.released) {
      this.release.copy(returning ? this.center : hand);
      this.released = time >= (returning ? 1.15 : .46);
    }
    this.start.copy(this.release);
    this.end.copy(returning ? hand : this.center);
    this.span = (reduced ? .12 : .27)*clamp(this.start.distanceTo(this.end),1.55,3.6);
    this.right.set(1,0,0).applyQuaternion(camera.quaternion);
    this.up.set(0,1,0).applyQuaternion(camera.quaternion);
    this.flight(time, returning, reduced);
    this.blossom(time, returning, reduced, actor);
    this.light.visible = this.n > 0;
    this.geometry.setDrawRange(0,this.n);
    if (!this.n) return;
    const bound = this.geometry.boundingSphere!;
    bound.center.copy(this.center);
    bound.radius = this.start.distanceTo(this.end) + this.span + this.height + this.width*1.6 + 1;
    for (const attribute of this.streams) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, attribute===this.indices ? this.n : this.count*attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  clear() {
    this.floor.reset();
    this.released = false;
    this.geometry.setDrawRange(0,0);
    this.light.visible = false;
  }

  dispose() {
    this.clear();
    this.group.removeFromParent();
    this.geometry.dispose();
    this.paint.dispose();
    this.group.clear();
  }
}
