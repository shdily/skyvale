import * as THREE from 'three';
import type { WorldIslandDef } from '../graph/worldContent';
import { sampleContinentHeight } from '../render/macroTerrain';
import {
  RuinCraft, ruinPaint, TAU, METAL, LIGHT, LEAF, STONE, gold, brass, dark, honey, teal, pearl,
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
function surface(done: boolean, light: boolean) {
  const index = Number(done)*2 + Number(light);
  let paint = surfaces.get(index);
  if (!paint) {
    paint = ruinPaint(done,light);
    surfaces.set(index,paint);
  }
  return paint;
}

function terrace(c: RuinCraft, colors: SanctuaryPalette, wide: boolean,
  seed: number, floor: (x:number,z:number) => number) {
  const r=wide?14.55:10.85, radius=wide?19.2:15.55;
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

  const random = () => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed/4294967296;
  };
  // Rubble and foliage follow the local bank. Preserve the open stairway.
  for(let j=0;j<28;j++) {
    const a=.29+(TAU-.58)*(j+random()*.65)/28, x=Math.sin(a),z=Math.cos(a);
    const d=r*1.19+random()*(radius-1.44-r*1.19);
    const y=floor(x*d,z*d);
    const height=.32+random()*.62;
    const shade=j%4===0?colors.wall:colors.base;
    c.rock(shade,[x*d,y+.08,z*d],[.53+random()*.55,height,.64+random()*.44],STONE,random()*.25,a);
    if (j%3===0) continue;
    c.rock(j%2?colors.leaf:'#7b9d58',[x*d,y+height*.72,z*d],[.63,.29,.55],LEAF,.17,a);
    for(let k=0;k<3;k++) {
      const angle=a+(k-1)*.34;
      const px=x*d+.56*Math.sin(angle), pz=z*d+.56*Math.cos(angle);
      c.gem(k===0?'#97bb55':colors.leaf,[px,floor(px,pz)+.23,pz],.16,.45+random()*.37,.128,LEAF,(k-1)*.67);
    }
  }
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
    this.wall.material=this.dial.material=surface(value,this.light);
  }

  applyTheme(theme: 'light'|'dark') {
    if(this.light===(theme==='light') || this.disposed) return;
    this.light=theme==='light';
    this.wall.material=this.dial.material=surface(this.done,this.light);
  }

  setFocused(_focused: boolean, _anyFocus: boolean) {}
  setReduceMotion(value: boolean) { this.reduceMotion=value; }

  update(dt: number) {
    if (this.reduceMotion || this.disposed) return;
    this.clock+=dt;
    const angle=this.clock*(this.done?.14:.059);
    this.dial.rotation.z=angle;
    this.dial.position.y=this.hubY+.075*Math.sin(this.clock*1.23+this.phase);
  }

  dispose() {
    if(this.disposed) return;
    this.disposed=true;
    this.group.clear();
    this.wall.geometry.dispose();
    if(--owners===0) {
      for(const geometry of dials.values()) geometry.dispose();
      for(const paint of surfaces.values()) paint.dispose();
      dials.clear();
      surfaces.clear();
    }
  }
}
