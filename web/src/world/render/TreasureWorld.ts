import * as THREE from 'three';
import { windDeck } from '../graph/windReach';
import { ruinPaint } from '../nodes/ruinCraft';
import {
  TREASURE_REGIONS, TREASURE_SITES, TreasureFlight, readTreasure, type TreasureKind,
  type TreasureNotice, type TreasurePass, type TreasureProgress, type TreasureSite,
} from '../rpg/treasure';
import type { Obstacle } from './frontierCraft';
import type { HeightAt } from './renderedGround';
import { worldUniforms } from './painterly/worldUniforms';
import { treasureGeometry } from './treasureCraft';

export const TREASURE_REACH = 3.8;
type Feet = {x:number; y:number; z:number};
const scale: Record<TreasureKind,number> = { wood:1, fine:1.075, grand:1.18, rune:1.05, vista:1 };
const bearing: Record<TreasureKind,number> = { wood:.81, fine:.81, grand:.81, rune:.787, vista:.656 };
const sparkleHeight: Record<TreasureKind,number> = { wood:1.47, fine:1.57, grand:1.82, rune:2, vista:2.04 };
const lift = 1.86;
const afterglow = .92;

interface Display {
  site: TreasureSite;
  root: THREE.Group;
  body: THREE.Mesh;
  lid?: THREE.Mesh;
  received: boolean;
  elapsed: number;
  opening?: THREE.MeshLambertMaterial;
}

// All distant reflections share one depth-tested draw. The old map remains
// readable in rain and the pinpoint light fades before its chest is culled.
function sparklePaint(motion: THREE.IUniform<number>) {
  const {uNow,uAirK,uNight,uHighland} = worldUniforms();
  return new THREE.ShaderMaterial({
    uniforms:{uNow,uAirK,uNight,uHighland,uMotion:motion},
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute float phase, activeMark;
      attribute vec3 tint;
      uniform float uNow, uAirK, uNight, uHighland, uMotion;
      varying vec3 glow;
      void main(){
        float t = uNow*uMotion + phase;
        vec4 world = modelMatrix*vec4(position,1.);
        world.y += .09*sin(t*1.7)*uMotion;
        vec4 view = viewMatrix*world;
        float d = length(view.xyz);
        float a = 1.-smoothstep(83.,160.,d);
        float gleam = .42+.56*pow(max(cos(t*1.9),0.),6.);
        glow = tint*mix(.76,gleam,uMotion)*exp(-d*uAirK)*uHighland*a*activeMark*(1.05+.31*uNight);
        gl_Position = projectionMatrix*view;
        gl_PointSize = clamp(320./max(d,1.),9.,27.);
      }`,
    fragmentShader:`
      varying vec3 glow;
      void main(){
        vec2 p = abs(gl_PointCoord-.5)*2.;
        float d = length(p);
        if(d>1.)discard;
        float ray = pow(max(0.,1.-min(p.x,p.y)*10.),2.)*(1.-d);
        float center = exp(-12.*d*d);
        gl_FragColor = vec4(glow*(ray+center),1.);
      }`,
  });
}

export class TreasureWorld {
  readonly group = new THREE.Group();
  readonly obstacles: Obstacle[] = [];
  private readonly library = new Map<TreasureKind,ReturnType<typeof treasureGeometry>>();
  private readonly displays: Display[] = [];
  private readonly bright = ruinPaint(true,false);
  private readonly patina = ruinPaint(false,false);
  private readonly flight = new TreasureFlight();
  private readonly spareLights: THREE.MeshLambertMaterial[] = [];
  private readonly motion = { value:1 };
  private readonly marks = new THREE.Float32BufferAttribute(new Float32Array(TREASURE_SITES.length).fill(1),1);
  private readonly glints = new THREE.Points(new THREE.BufferGeometry(),sparklePaint(this.motion));
  private first = true;
  private progress = readTreasure();

  constructor(visibleGround: HeightAt, reduceMotion=false) {
    this.group.name = 'island-treasures';
    this.motion.value = reduceMotion ? 0 : 1;
    this.patina.emissiveIntensity = .16;
    const xyz: number[] = [], colors: number[] = [], phases: number[] = [];
    const ground = (x:number,z:number) => windDeck(x,z) ?? visibleGround(x,z);
    for (const site of TREASURE_SITES) {
      const {x,z,kind,region} = site, size = scale[kind];
      const radius = bearing[kind]*size;
      let top = ground(x,z);
      for (let i=0;i<12;i++) {
        const a = site.yaw + i*Math.PI/6;
        top = Math.max(top,ground(x+radius*Math.sin(a),z+radius*Math.cos(a)));
      }
      const y = top+.009;
      const root = new THREE.Group();
      root.name = site.id;
      root.position.set(x,y,z);
      root.rotation.y = site.yaw;
      root.scale.setScalar(size);
      root.updateMatrix();
      root.matrixAutoUpdate = false;
      let art = this.library.get(kind);
      if (!art) { art = treasureGeometry(kind); this.library.set(kind,art); }
      const body = new THREE.Mesh(art.body,this.bright);
      body.name = 'treasure-' + kind;
      body.castShadow = body.receiveShadow = true;
      body.userData.treasureId = site.id;
      body.matrixAutoUpdate = false;
      root.add(body);
      const display: Display = {site,root,body,received:false,elapsed:0};
      if (art.lid) {
        const lid = new THREE.Mesh(art.lid,this.bright);
        lid.name = 'hinged-lid';
        lid.position.set(0,.724,-.45);
        lid.castShadow = lid.receiveShadow = true;
        lid.userData.dynamicMatrix = true;
        lid.userData.treasureId = site.id;
        root.add(lid);
        display.lid = lid;
      }
      this.displays.push(display);
      this.group.add(root);
      const h = sparkleHeight[kind]*size;
      this.obstacles.push({x,z,radius:art.lid ? .926*size : radius,top:y+h});
      xyz.push(x,y+h,z);
      phases.push(phases.length*2.3999);
      const tint = new THREE.Color(kind === 'wood' || kind === 'grand' ? '#ffe192' : TREASURE_REGIONS[region].stone);
      colors.push(tint.r,tint.g,tint.b);
    }
    const geometry = this.glints.geometry;
    this.glints.name = 'treasure-glints';
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    geometry.setAttribute('phase',new THREE.Float32BufferAttribute(phases,1));
    geometry.setAttribute('tint',new THREE.Float32BufferAttribute(colors,3));
    geometry.setAttribute('activeMark',this.marks);
    geometry.computeBoundingSphere();
    this.group.add(this.glints);
  }

  setReduceMotion(reduce: boolean) {
    this.motion.value = reduce ? 0 : 1;
    if (!reduce) return;
    for (let i=0;i<this.displays.length;i++) {
      const d=this.displays[i];
      if (d.opening) this.settle(d,i);
    }
    this.refreshMarks();
  }

  private settle(d:Display,i:number) {
    if (d.opening) {
      this.spareLights.push(d.opening);
      d.opening=undefined;
    }
    d.body.material=d.received?this.patina:this.bright;
    if (d.lid) {
      d.lid.material=d.body.material;
      d.elapsed=0;
      d.lid.rotation.x=d.received?-lift:0;
    }
    this.marks.setX(i,d.received?0:1);
    this.marks.needsUpdate=true;
  }

  private refreshMarks() {
    this.glints.visible=this.displays.some(e=>!e.received || !!e.opening);
  }
  /** Call this when replacing the flight controller without replacing the scene. */
  resetFlight() { this.flight.reset(); }

  sync(progress?: TreasureProgress) {
    this.progress = readTreasure(progress);
    // A single live find can glow. Restoring a different ledger should
    // settle existing lids without starting dozens of remote animations.
    let gains = 0;
    let restored = this.first;
    if (!restored) for (const d of this.displays) {
      const paid = !!this.progress.sites[d.site.id];
      if (paid === d.received) continue;
      if (!paid || ++gains > 1) { restored = true; break; }
    }
    for (let i=0;i<this.displays.length;i++) {
      const d = this.displays[i], paid = !!this.progress.sites[d.site.id];
      if (paid === d.received) {
        if (restored && d.opening) this.settle(d,i);
        continue;
      }
      d.received = paid;
      if (paid && d.lid && !restored && this.motion.value) {
        // Keep light on the catch while the lid lifts. Only this chest gets
        // the animated material, protecting other chests of the same type.
        d.opening=this.spareLights.pop() ?? ruinPaint(true,false);
        d.opening.color.r=1;
        d.opening.emissiveIntensity=this.bright.emissiveIntensity;
        d.body.material=d.lid.material=d.opening;
        d.elapsed=0;
      } else this.settle(d,i);
    }
    this.refreshMarks();
    this.first = false;
  }

  /** A person on a bridge above a chest must not reach the valley below. */
  nearby(feet: Feet): TreasureSite | null {
    let best: TreasureSite | null = null, range = TREASURE_REACH * TREASURE_REACH;
    if (!this.group.visible || !Number.isFinite(feet.y)) return null;
    for (const {site,root} of this.displays) {
      if (Math.abs(feet.y-root.position.y)>1.75) continue;
      const d = (feet.x-site.x)**2 + (feet.z-site.z)**2;
      if (d <= range) { range = d; best = site; }
    }
    return best;
  }

  update(dt:number, feet:Feet, pass?:TreasurePass | null): TreasureNotice | null {
    for (let i=0;i<this.displays.length;i++) {
      const d=this.displays[i], p=d.root.position;
      d.root.visible = (p.x-feet.x)**2+(p.z-feet.z)**2+(p.y-feet.y)**2 < 184*184;
      if (!d.opening || !d.lid || !(dt>0)) continue;
      d.elapsed+=dt;
      if (d.elapsed>=afterglow) { this.settle(d,i); this.refreshMarks(); continue; }
      d.lid.rotation.x=-lift*THREE.MathUtils.smoothstep(d.elapsed*1.72,0,1);
      if (d.elapsed<=.14) continue;
      const amount=1-THREE.MathUtils.smoothstep(d.elapsed,.14,afterglow);
      d.opening.color.r=amount;
      d.opening.emissiveIntensity=THREE.MathUtils.lerp(this.patina.emissiveIntensity,this.bright.emissiveIntensity,amount);
      this.marks.setX(i,amount);
      this.marks.needsUpdate=true;
    }
    if (!this.group.visible || dt === 0 && !pass) return null;
    const notice = this.flight.update(pass);
    if (notice?.action && pass && this.progress.flights[pass.pathId])
      return {message:notice.message + ' · 复飞完成'};
    return notice;
  }

  dispose() {
    for (const geometry of this.library.values()) {
      geometry.body.dispose();
      geometry.lid?.dispose();
    }
    this.library.clear();
    this.bright.dispose();
    this.patina.dispose();
    for (const d of this.displays) d.opening?.dispose();
    for (const light of this.spareLights) light.dispose();
    this.spareLights.length=0;
    this.glints.geometry.dispose();
    this.glints.material.dispose();
    this.group.clear();
    this.displays.length = this.obstacles.length = 0;
  }
}
