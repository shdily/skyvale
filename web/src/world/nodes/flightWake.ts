import * as THREE from 'three';
import type { GroundTelemetry } from '../render/GroundTravelController';
import type { TravelSurface } from '../render/flightDynamics';
import { sampleWorldWind } from '../render/painterly/worldUniforms';

const HISTORY = 23, RATE = 36, SECTIONS = 2*HISTORY, STRANDS = 5;
const WIND_SPEED = 1.6; // metres per second at unit field strength
const MOTES = 48, STREAKS = 16;
const VERTICES = SECTIONS*STRANDS*2 + (MOTES+STREAKS)*4;
const INDICES = SECTIONS*(STRANDS-1)*6*2 + (MOTES+STREAKS)*6;
const { smoothstep } = THREE.MathUtils;
const tint = {
  grass: new THREE.Color(0xc1e889), sand: new THREE.Color(0xffcf90), water: new THREE.Color(0xb5f6ff),
  snow: new THREE.Color(0xefffff), stone: new THREE.Color(0xd1bca1), timber: new THREE.Color(0xe1b781),
};
const mist = new THREE.Color(0xc8f6ff);
const glint = new THREE.Color(0xf6ffff);

class Stream {
  readonly history = Array.from({length:HISTORY}, () => new THREE.Vector3());
  readonly head = new THREE.Vector3();
  readonly previous = new THREE.Vector3();
  index = 0;
  count = 0;
  reset() { this.index = this.count = 0; }
  advect(delta: THREE.Vector3) {
    for (let i=0; i<this.count; i++) this.history[i].add(delta);
    // Interpolating from this displaced position to the attached tip gives
    // each sample born inside this frame just its own fraction of the drift.
    this.previous.add(delta);
  }
  push(t: number) {
    this.history[this.index].lerpVectors(this.previous,this.head,t);
    this.index = (this.index+1)%HISTORY;
    this.count = Math.min(HISTORY,this.count+1);
  }
  read(age: number) {
    return age < 1 ? this.head : this.history[(this.index+HISTORY-Math.min(this.count,age))%HISTORY];
  }
}

interface Mote {
  origin: THREE.Vector3;
  velocity: THREE.Vector3;
  surface: TravelSurface;
  age: number;
  duration: number;
}

/** One transparent batch. Trail samples are stored in world space at 36 Hz,
 * independent of both rendering and skeleton sampling. A camera turn therefore
 * leaves the condensation behind instead of rotating it around the actor. */
export class FlightWake {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.MeshBasicMaterial({
    transparent:true, vertexColors:true, depthWrite:false, side:THREE.DoubleSide,
  });
  readonly mesh = new THREE.Mesh(this.geometry,this.material);
  private readonly xyz = new THREE.BufferAttribute(new Float32Array(VERTICES*3),3).setUsage(THREE.DynamicDrawUsage);
  private readonly rgba = new THREE.BufferAttribute(new Float32Array(VERTICES*4),4).setUsage(THREE.DynamicDrawUsage);
  private readonly indices = new THREE.BufferAttribute(new Uint16Array(INDICES),1).setUsage(THREE.DynamicDrawUsage);
  private readonly streams = [new Stream(),new Stream()];
  private readonly drift = new THREE.Vector3();
  private readonly center = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly motes: Mote[] = Array.from({length:MOTES}, () => ({
    origin: new THREE.Vector3(), velocity: new THREE.Vector3(), surface:'water', age:1, duration:0,
  }));
  private vertex = 0;
  private index = 0;
  private flight = -1;
  private clock = 0;
  private sample = 0;
  private dust = 0;
  private generated = 0;
  private strength = 0;

  constructor() {
    this.geometry.setAttribute('position',this.xyz);
    this.geometry.setAttribute('color',this.rgba);
    this.geometry.setIndex(this.indices);
    this.geometry.setDrawRange(0,0);
    this.material.forceSinglePass = true;
    this.mesh.name = 'flight-condensation';
    this.mesh.layers.set(1);
    this.mesh.renderOrder = 4;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.raycast = () => {};
  }

  clear() {
    if (this.flight < 0) return;
    this.flight = -1;
    this.mesh.visible = false;
    this.geometry.setDrawRange(0,0);
    this.sample = this.dust = this.clock = this.strength = 0;
    for (const s of this.streams) s.reset();
    for (const m of this.motes) m.duration = 0;
  }

  update(dt: number, parent: THREE.Object3D, t: GroundTelemetry, a: THREE.Object3D, b: THREE.Object3D,
      wingTips: boolean) {
    const p = t.flightPose;
    if (!p || !t.flying || p.phase === 'ground') { this.clear(); return; }
    const [left,right] = this.streams;
    parent.updateWorldMatrix(true,false);
    a.updateWorldMatrix(true,false);
    b.updateWorldMatrix(true,false);
    left.head.set(wingTips ? Math.sign(a.position.x)*1.36 : 0,wingTips ? .66 : 0,wingTips ? -.23 : 0).applyMatrix4(a.matrixWorld);
    right.head.set(wingTips ? Math.sign(b.position.x)*1.36 : 0,wingTips ? .66 : 0,wingTips ? -.23 : 0).applyMatrix4(b.matrixWorld);
    if (this.flight !== p.flight || left.head.distanceToSquared(left.previous) > 36 ||
        right.head.distanceToSquared(right.previous) > 36) {
      this.clear();
      this.flight = p.flight;
      for (const s of this.streams) { s.previous.copy(s.head); s.push(1); }
      return;
    }
    this.mesh.matrix.copy(parent.matrixWorld).invert();
    this.mesh.matrixWorldNeedsUpdate = true;
    this.clock += dt;
    sampleWorldWind(this.drift).multiplyScalar(WIND_SPEED*dt);
    left.advect(this.drift); right.advect(this.drift);
    this.sample += dt*RATE;
    while (this.sample >= 1-1e-9) {
      this.sample = Math.max(0,this.sample-1);
      const t = 1-this.sample/Math.max(1e-8,dt*RATE);
      left.push(t); right.push(t);
    }
    left.previous.copy(left.head); right.previous.copy(right.head);
    this.vertex = this.index = 0;
    const speed = smoothstep(t.speed,3,29);
    const weight = this.strength = THREE.MathUtils.damp(this.strength,
      p.air * smoothstep(t.speed,1.8,12), 15, dt);
    if (weight > .002 && left.count > 1) {
      this.ribbon(left,-1,weight,speed,p.bank);
      this.ribbon(right,1,weight,speed,p.bank);
    }

    const c = Math.cos(parent.rotation.y), s = Math.sin(parent.rotation.y);
    const wind = smoothstep(t.speed,23,34) * smoothstep(p.height,6,23) * Math.max(p.dive,p.boost*.45);
    if (wind > .02) this.streaks(parent.position,s,c,wind);
    const wash = weight * speed * (1-smoothstep(p.height,1.3,3.9));
    this.spray(parent.position,s,c,p.height,t.surface ?? 'grass',wash,dt);
    this.mesh.visible = this.index > 0;
    this.geometry.setDrawRange(0,this.index);
    if (!this.index) return;
    this.xyz.needsUpdate = this.rgba.needsUpdate = this.indices.needsUpdate = true;
  }

  private point(x: number,y: number,z: number,color: THREE.Color,alpha: number) {
    this.xyz.setXYZ(this.vertex,x,y,z);
    this.rgba.setXYZW(this.vertex++,color.r,color.g,color.b,alpha);
  }

  private quad(a: number,b: number,c: number,d: number) {
    const data = this.indices.array;
    data[this.index++] = a; data[this.index++] = b; data[this.index++] = c;
    data[this.index++] = b; data[this.index++] = d; data[this.index++] = c;
  }

  private ribbon(stream: Stream,side: number,weight: number,speed: number,bank: number) {
    const spans = Math.min(stream.count,HISTORY-1);
    const signed = side*.32;
    for (let i=0; i<=2*spans; i++) {
      const j = i>>1;
      const a=stream.read(j-1), b=stream.read(j), c=stream.read(j+1), d=stream.read(j+2);
      const at = this.center.copy(b);
      // Cubic midpoint between adjacent samples, with end tangents clamped.
      if (i%2) {
        at.add(c).multiplyScalar(.5625).addScaledVector(a,-.0625).addScaledVector(d,-.0625);
      }
      const age = i/(2*spans);
      const spread = age*age;
      this.axis.subVectors(c,a);
      const scale = 1/Math.max(.0001,Math.hypot(this.axis.x,this.axis.z));
      const dx = -this.axis.z*scale, dz = this.axis.x*scale;
      const drift = signed*age*(2 + .08*Math.sin(11*age-this.clock*3));
      const width = (.043+.03*speed+.095*age)*(1-spread*.7);
      const opacity = weight*(.45+.27*speed)*(1-smoothstep(age,.05,1));
      const sy = .54+side*bank*.26;
      const base = this.vertex;
      for (let band=0; band<STRANDS; band++) {
        const k = band-2;
        const offset = k*width*.64;
        this.point(at.x+dx*(drift+offset),at.y+sy*offset+.18*spread,at.z+dz*(drift+offset),
          k ? mist : glint, opacity*(k===0 ? 1 : Math.abs(k)===1 ? .38 : 0));
        if (i && band) {
          const n=base+band;
          this.quad(n-STRANDS-1,n-STRANDS,n-1,n);
        }
      }
    }
  }

  private streaks(origin: THREE.Vector3,s: number,c: number,wind: number) {
    for (let i=0; i<STREAKS; i++) {
      const phase = (i*.618 + this.clock*(1.58+.15*(i%5)))%1;
      const span = (i%2 ? 1 : -1)*(2.8+(i*7%9)*.47);
      const ahead = 8-phase*16;
      const x = origin.x+c*span+s*ahead, z = origin.z-s*span+c*ahead;
      const y = origin.y+1.4+Math.sin(i*1.31)*3.5;
      const alpha = .32*wind*Math.sin(Math.PI*phase);
      const k = this.vertex;
      this.point(x+s*.73,y,z+c*.73,glint,0);
      this.point(x,y+.017,z,mist,alpha);
      this.point(x,y-.017,z,mist,alpha);
      this.point(x-s*2.4,y,z-c*2.4,glint,0);
      this.quad(k,k+1,k+2,k+3);
    }
  }

  private spray(at: THREE.Vector3,s: number,c: number,height: number,surface: TravelSurface,weight: number,dt: number) {
    this.dust += dt*weight*78;
    while (this.dust>=1) {
      this.dust--;
      const n = this.generated++, m=this.motes[n%MOTES];
      const side = n%2 ? -1 : 1;
      const radial = side*(.32+.19*Math.sin(n*2.03));
      m.surface = surface;
      m.age = 0;
      m.duration = .42+.16*Math.cos(n*.72);
      m.origin.set(at.x+c*radial-s*.53,at.y-height+.12,at.z-s*radial-c*.53);
      const outward = side*(2.65+Math.cos(n*1.31));
      m.velocity.set(c*outward-s*1.9,(surface==='water' ? 2.72 : 1.37)+.57*Math.sin(n*3.25),-s*outward-c*1.9);
    }
    for (const m of this.motes) {
      m.age += dt;
      if (m.age >= m.duration) continue;
      const water = m.surface === 'water';
      const t = m.age, u=t/m.duration;
      const {x,y,z}=this.center.copy(m.origin).addScaledVector(m.velocity,t);
      const h = y - (water ? 4.8 : 1.55)*t*t;
      const radius = water ? .046 : .052+.12*u;
      const color = tint[m.surface];
      const alpha = (1-u)*(water ? .68 : .36);
      const k = this.vertex;
      this.point(x,h+radius*1.65,z,color,0);
      this.point(x+c*radius,h,z-s*radius,color,alpha);
      this.point(x-c*radius,h,z+s*radius,color,alpha);
      this.point(x,h-radius,z,color,0);
      this.quad(k,k+1,k+2,k+3);
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
