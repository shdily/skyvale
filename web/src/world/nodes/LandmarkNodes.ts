import * as THREE from 'three';
import type { WorldIslandDef } from '../graph/worldContent';
import { sampleContinentHeight } from '../render/macroTerrain';
import { terraceVerge } from './terraceVerge';
import { worldUniforms } from '../render/painterly/worldUniforms';
import {
  RuinCraft, ruinPaint, TAU, METAL, LIGHT, STONE, gold, brass, dark, honey, teal, pearl,
  point, type Point,
} from './ruinCraft';

export interface LandmarkOptions {
  def: WorldIslandDef;
  reduceMotion: boolean;
}

export interface SanctuaryPalette {
  wall: string;
  base: string;
  edge: string;
  leaf: string;
  roof: string;
  lamp: string;
}

const palettes: readonly SanctuaryPalette[] = [
  {wall:'#e7c998',base:'#876d54',edge:'#fff3cf',leaf:'#7ba842',roof:'#be5841',lamp:honey},
  {wall:'#b8ccad',base:'#557370',edge:'#fff2ce',leaf:'#39866a',roof:'#207f7d',lamp:teal},
  {wall:'#d1b5b1',base:'#645975',edge:'#ffe7c5',leaf:'#759685',roof:'#474876',lamp:honey},
];

export interface Orrery {
  center: Point;
  radius: number;
  tilt?: number;
  golden?: boolean;
}
export type Carving = (c: RuinCraft, colors: SanctuaryPalette) => Orrery;

function skyDial(warm: boolean) {
  const c = new RuinCraft(), lamp = warm ? honey : teal;
  c.band(brass,[0,0,0],1,.066,.091);
  c.band(lamp,[0,0,0],.925,.023,.038,LIGHT);
  c.band(gold,[0,0,0],.68,.028,.036,METAL,0,TAU,.98);
  c.band(gold,[0,0,0],.68,.028,.036,METAL,0,TAU,-.98);
  for (let i=0; i<16; i++) {
    const a=i*TAU/16, x=Math.cos(a), y=Math.sin(a);
    if (i%4===0) {
      c.gem(gold,[x,y,0],.225,.113,.093,METAL,a);
      c.gem(lamp,[x,y,.081],.131,.05,.066,LIGHT,a);
      c.rod(gold,[x*.17,y*.17,0],[x*.93,y*.93,0],.019);
    } else {
      c.gem(i%2?lamp:pearl,[x,y,0],.066,.038,.04,LIGHT,a);
    }
  }
  for (let i=0;i<4;i++) c.gem(i%2?lamp:gold,[0,0,0],.45,.09,.095,i%2?LIGHT:METAL,i*TAU/8);
  c.gem(lamp,[0,0,0],.235,.235,.227);
  return c.finish();
}

let owners = 0;
const dials = new Map<boolean, THREE.BufferGeometry>();
const surfaces = new Map<number, THREE.MeshLambertMaterial>();
// The sky supplies an 8.45x day-to-night gain in ruinPaint. Keep the sleeping
// dial legible against the sky without letting its lamps look fully lit.
const { smoothstep } = THREE.MathUtils;
const rise = .62, wallDelay = .19;
const spareInlays: THREE.MeshLambertMaterial[] = [];

function setInlay(paint: THREE.MeshLambertMaterial, amount: number, light: boolean) {
  const { uDusk, uNight } = worldUniforms();
  const night = Math.max(uDusk.value, uNight.value);
  paint.color.r = amount;
  paint.emissiveIntensity = (light ? .94 : 1)*(1.27-.66*night+amount*(.45+.24*night));
}

// Integral of the smooth speed change. A long frame crossing the end of the
// ramp covers the same angle as several short ones.
function travel(t: number) {
  const f = Math.min(1,t/rise);
  return .059*t+.081*(rise*f*f*f*(1-.5*f)+Math.max(0,t-rise));
}

function surface(done: boolean, light: boolean) {
  const index = Number(done)*2 + Number(light);
  let paint = surfaces.get(index);
  if (!paint) {
    paint = ruinPaint(done,light);
    surfaces.set(index,paint);
  }
  setInlay(paint,Number(done),light);
  return paint;
}

function terrace(c: RuinCraft, colors: SanctuaryPalette, wide: boolean,
  seed: number, floor: (x:number,z:number) => number) {
  const r=wide?14.55:10.85;
  let low=-1.2;
  for(let j=0;j<60;j++) {
    const a=j*TAU/60;
    low=Math.min(low,floor(Math.sin(a)*r*1.25,Math.cos(a)*r*1.25)-.65);
  }
  // The tapered retaining wall reaches below the lowest point on the bank.
  c.drum(colors.base,[0,(low+.84)*.5,0],r*1.23,.84-low,STONE,true);
  c.drum(colors.wall,[0,.94,0],r*1.064,.32);
  c.drum(colors.base,[0,1.15,0],r*1.026,.145);
  c.drum(colors.edge,[0,1.36,0],r*1.032,.28);
  c.drum(colors.wall,[0,1.55,0],r,.20);
  c.horizontal(brass,[0,1.172,0],r*1.035,.081,.083);
  c.horizontal(dark,[0,1.668,0],r-.64,.71,.04);
  c.horizontal(colors.lamp,[0,1.696,0],r-.56,.061,.032,LIGHT);
  c.horizontal(brass,[0,1.702,0],r-.96,.088,.045);
  c.horizontal(colors.base,[0,1.666,0],r*.47,.52,.04);
  c.horizontal(brass,[0,1.69,0],r*.47,.136,.038);

  // A tiny compass rose in the path of the approaching visitor.
  for(let j=0;j<24;j++) {
    const a=j*TAU/24;
    c.box(j%3?gold:colors.lamp,point(a,r-.76,1.705),[.108,.054,j%3?.22:.51],j%3?METAL:LIGHT,0,a);
    if(j%3===0) {
      c.gem(brass,point(a,r*.72,1.681),.44,.061,r*.124,METAL,0,a);
      c.box(colors.base,point(a,r*.694,1.669),[.076,.029,r*.345],STONE,0,a);
    }
  }
  for(let j=0;j<6;j++) {
    const y=1.57-j*.258, z=r+.35+j*.50;
    c.box(j%2?colors.wall:colors.edge,[0,y-.25,z],[4.78+j*.19,.5,.73]);
    c.box(colors.base,[0,y-.095,z+.366],[4.77+j*.19,.084,.055]);
  }

  terraceVerge(c,colors,wide,seed,floor);
}

/** Footprint and interaction identity are independent of the site's silhouette.
 * Only the brass star dial changes transform. All other parts share one batch. */
export class LandmarkNode {
  readonly group = new THREE.Group();
  readonly labelAnchor = new THREE.Vector3();
  readonly id: string;
  private readonly wall: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private readonly dial: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private readonly bearing: number;
  private readonly tilt: number;
  private readonly hubY: number;
  private readonly phase: number;
  private done=false;
  private light=false;
  private reduceMotion: boolean;
  private clock=0;
  private waking=-1;
  private disposed=false;

  constructor({def,reduceMotion}: LandmarkOptions, sculpt: Carving) {
    const [x,,z]=def.position, y=sampleContinentHeight(x,z);
    const [section,ordinal]=def.chapterId.split('.').map(Number);
    const wide=def.kind==='terrain';
    this.phase=section*20+ordinal;
    this.id=def.id;
    this.reduceMotion=reduceMotion;
    this.group.name=this.id;
    this.group.userData.islandId=this.id;
    this.group.position.set(x,y,z);
    this.bearing=Math.atan2(19,23) + (def.chapterId==='1.4'? -Math.PI*.58 : def.chapterId==='2.5'?-.95:0);
    const sx=Math.sin(this.bearing), cz=Math.cos(this.bearing);
    const colors=palettes[section-1];
    const c=new RuinCraft();
    terrace(c,colors,wide,this.phase,(u,v)=>sampleContinentHeight(x+cz*u+sx*v,z-sx*u+cz*v)-y);
    const dial=sculpt(c,colors);
    const body=c.finish(), warm=dial.golden??(section!==2);
    let ring=dials.get(warm);
    if (!ring) {
      ring=skyDial(warm);
      dials.set(warm,ring);
    }
    const paint=surface(false,false);
    this.wall=new THREE.Mesh(body,paint);
    this.wall.name=def.stationName;
    this.wall.rotation.y=this.bearing;
    this.wall.updateMatrix();
    this.wall.matrixAutoUpdate=false;
    this.dial=new THREE.Mesh(ring,paint);
    this.dial.name='星盘';
    this.dial.userData.dynamicMatrix=true;
    this.dial.scale.setScalar(dial.radius);
    const [u,v,w]=dial.center;
    this.hubY=v;
    this.tilt=dial.tilt??0;
    this.dial.position.set(cz*u+sx*w,v,-sx*u+cz*w);
    this.dial.rotation.set(this.tilt,this.bearing,0,'YXZ');
    for(const mesh of [this.wall,this.dial]) {
      mesh.castShadow=mesh.receiveShadow=true;
      mesh.userData.islandId=this.id;
      this.group.add(mesh);
    }
    this.labelAnchor.set(x,y+Math.max(body.boundingBox!.max.y,v+dial.radius*1.23)+.85,z);
    owners++;
  }

  approachView() {
    const center=this.group.position;
    return {
      position: new THREE.Vector3(19,13.5,23).add(center),
      lookAt: new THREE.Vector3(0,5.5,0).add(center),
    };
  }

  get mastered() { return this.done; }

  setCompleted(value: boolean) {
    if(this.done===value || this.disposed) return;
    this.done=value;
    this.settle();
    // Initial sync and imported saves have no ceremony. Only a live solve
    // borrows two materials, with the very same shader as the steady state.
    if (value && this.clock>0 && !this.reduceMotion) {
      this.waking=0;
      this.dial.material=spareInlays.pop() ?? ruinPaint(true,this.light);
      this.wall.material=spareInlays.pop() ?? ruinPaint(true,this.light);
      this.lightUp();
    }
  }

  private settle() {
    if (this.waking>=0) {
      spareInlays.push(this.wall.material,this.dial.material);
      this.waking=-1;
    }
    this.wall.material=this.dial.material=surface(this.done,this.light);
  }

  private lightUp() {
    setInlay(this.dial.material,smoothstep(this.waking,0,rise),this.light);
    setInlay(this.wall.material,smoothstep(this.waking,wallDelay,wallDelay+rise),this.light);
  }

  applyTheme(theme: 'light'|'dark') {
    if(this.light===(theme==='light') || this.disposed) return;
    this.light=theme==='light';
    if (this.waking>=0) this.lightUp();
    else this.settle();
  }

  setFocused(_focused: boolean, _anyFocus: boolean) {}
  setReduceMotion(value: boolean) {
    this.reduceMotion=value;
    if (value && this.waking>=0 && !this.disposed) this.settle();
  }

  update(dt: number) {
    if (this.disposed || !Number.isFinite(dt) || dt<=0) return;
    if (this.waking<0) setInlay(this.wall.material,Number(this.done),this.light);
    if (this.reduceMotion) return;
    this.clock+=dt;
    if (this.waking>=0) {
      this.dial.rotation.z+=travel(this.waking+dt)-travel(this.waking);
      this.waking+=dt;
      if (this.waking>=rise+wallDelay) this.settle();
      else this.lightUp();
    } else {
      this.dial.rotation.z+=dt*(this.done?.14:.059);
    }
    this.dial.position.y=this.hubY+.075*Math.sin(this.clock*1.23+this.phase)*smoothstep(this.clock,0,.6);
  }

  dispose() {
    if(this.disposed) return;
    if (this.waking>=0) this.settle();
    this.disposed=true;
    this.group.clear();
    this.wall.geometry.dispose();
    if(--owners===0) {
      for(const geometry of dials.values()) geometry.dispose();
      for(const paint of surfaces.values()) paint.dispose();
      dials.clear();
      surfaces.clear();
      for(const paint of spareInlays) paint.dispose();
      spareInlays.length=0;
    }
  }
}
