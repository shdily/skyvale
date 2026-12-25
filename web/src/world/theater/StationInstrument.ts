import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { relicPaint } from '../render/painterly/relic';

const palette = {
  deck:'#243d51', slate:'#436172', glass:'#215770', rail:'#d4a660', chrome:'#e4e6db',
  amber:'#ffbe56', cyan:'#59d8ee', mint:'#52daa3', rose:'#fa6969', violet:'#b294ff',
  white:'#fff4df', ice:'#9dc5f6',
};
type Colour = keyof typeof palette;
type Vec = [number, number, number];
type Key = [number, ...Vec];
type Shape = ['box'|'line'|'disc'|'cone'|'bead'|'path'|'button'|'ring', Colour, ...number[]];
type Part = Shape | ['pose', Vec, Vec, Vec, Part];
export type InstrumentPiece = {
  parts: Part[];
  p?: Vec; r?: Vec; s?: Vec;
  pKeys?: Key[]; rKeys?: Key[]; sKeys?: Key[];
  choice?: number; spin?: boolean;
};

const zero:Vec = [0,0,0], unit:Vec = [1,1,1];
function transform(position:Vec, rotation:Vec, scale:Vec) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation,'ZYX'));
  return new THREE.Matrix4().compose(new THREE.Vector3(...position), q, new THREE.Vector3(...scale));
}

function buildShape([kind,,...d]: Shape): THREE.BufferGeometry {
  const [x,y,z,w] = d;
  switch (kind) {
    case 'box': return new RoundedBoxGeometry(x,y,z,1,Math.min(w ?? .038,.22*Math.min(x,y,z)));
    case 'disc':
    case 'button': {
      const h = kind === 'disc' ? y : .16;
      const cap = kind === 'disc' ? x : x*.83;
      const bevel = kind === 'disc' && !w ? 0 : Math.min(.045,x*.16,h*.22);
      const profile = [new THREE.Vector2(0,-h*.5),new THREE.Vector2(x-bevel,-h*.5)];
      if (bevel) profile.push(new THREE.Vector2(x,-h*.5+bevel),new THREE.Vector2(cap,h*.5-bevel));
      profile.push(new THREE.Vector2(cap-bevel,h*.5),new THREE.Vector2(0,h*.5));
      return new THREE.LatheGeometry(profile,z ?? 20).rotateX(Math.PI*.5);
    }
    case 'line': return new THREE.CylinderGeometry(.5,.5,1,x).rotateX(Math.PI*.5);
    case 'cone': return new THREE.CylinderGeometry(y,x,z,w).rotateX(Math.PI*.5);
    case 'bead': return new THREE.IcosahedronGeometry(x,1);
    case 'ring': return new THREE.TorusGeometry(x,y,w,z);
    case 'path': {
      const points = [];
      for (let i=2;i<d.length;i+=3) points.push(new THREE.Vector3(d[i],d[i+1],d[i+2]));
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),points.length*2,x,y,false);
    }
  }
}

function sample(keys: Key[], frame:number, linear:boolean, target:THREE.Vector3 | THREE.Euler) {
  let i=0;
  while (i<keys.length-1 && frame>keys[i][0]) i++;
  const b=keys[i], a=keys[Math.max(0,i-1)];
  let t=b===a ? 1 : THREE.MathUtils.clamp((frame-a[0])/(b[0]-a[0]),0,1);
  if (!linear) t=t*t*(3-2*t);
  target.set(a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t, a[3]+(b[3]-a[3])*t);
}

/** Layouts use Z as height. All surfaces are generated in local coordinates.
 * Fixed components sharing a pigment are batched once per station. */
export class StationInstrument {
  readonly group = new THREE.Group();
  readonly targets:THREE.Mesh<THREE.BufferGeometry,THREE.MeshLambertMaterial>[] = [];
  private readonly moving:{node:THREE.Group; piece:InstrumentPiece; linearScale:boolean}[] = [];

  constructor(layout: InstrumentPiece[]) {
    this.group.name='station-instrument';
    const assembly=new THREE.Group();
    assembly.rotation.x=-Math.PI/2;
    this.group.add(assembly);
    const paints=new Map<Colour,THREE.MeshLambertMaterial>();
    const paint=(colour:Colour,unique:boolean)=>{
      const old=paints.get(colour);
      if(old && !unique) return old;
      const metal=colour==='rail' || colour==='chrome';
      const solid=metal || colour==='deck' || colour==='slate' || colour==='glass';
      const material=relicPaint(metal?'bronze':solid?'enamel':'crystal',palette[colour],palette[colour],solid?.045:.37);
      if(!unique) paints.set(colour,material);
      return material;
    };
    type Batch=Map<Colour, THREE.BufferGeometry[]>;
    const add=(part:Part, matrix:THREE.Matrix4,batch:Batch):void=>{
      if(part[0]==='pose'){
        add(part[4],matrix.clone().multiply(transform(part[1],part[2],part[3])),batch);
        return;
      }
      const colour=part[1];
      const geometry=buildShape(part).applyMatrix4(matrix);
      const pieces=batch.get(colour) ?? [];
      pieces.push(geometry.index ? geometry : geometry.setIndex(Array.from(
        {length:geometry.attributes.position.count},(_,i)=>i)));
      batch.set(colour,pieces);
    };
    const flush=(target:THREE.Group,batch:Batch,choice?:number)=>{
      for (const [colour,pieces] of batch) {
        const geometry=pieces.length===1?pieces[0]:mergeGeometries(pieces);
        if (pieces.length>1) for(const piece of pieces) piece.dispose();
        const mesh=new THREE.Mesh(geometry,paint(colour,choice!==undefined));
        if(choice!==undefined) {
          mesh.userData.lessonChoice=choice;
          this.targets.push(mesh);
        }
        target.add(mesh);
      }
    };
    const fixed:Batch = new Map();
    for (const piece of layout) {
      const dynamic=!!(piece.pKeys || piece.rKeys || piece.sKeys);
      const own=dynamic || piece.choice!==undefined;
      const batch=own ? new Map() : fixed;
      const matrix=dynamic?new THREE.Matrix4():transform(piece.p??zero,piece.r??zero,piece.s??unit);
      for(const part of piece.parts) add(part,matrix,batch);
      if (dynamic) {
        const node=new THREE.Group();
        node.position.set(...(piece.p??zero));
        node.rotation.set(...(piece.r??zero),'ZYX');
        node.scale.set(...(piece.s??unit));
        assembly.add(node);
        this.moving.push({node,piece,linearScale:!!piece.sKeys?.some(k=>Math.min(k[1],k[2],k[3])<=.02)});
        flush(node,batch,piece.choice);
      } else if(own) flush(assembly,batch,piece.choice);
    }
    flush(assembly,fixed);
  }

  show(mode:number,phase:number) {
    const frame=mode*72+71*phase;
    for (const {node,piece,linearScale} of this.moving) {
      if(piece.pKeys) sample(piece.pKeys,frame,false,node.position);
      if(piece.rKeys) sample(piece.rKeys,frame,!!piece.spin,node.rotation);
      if(piece.sKeys) sample(piece.sKeys,frame,linearScale,node.scale);
    }
    for(const mesh of this.targets) mesh.material.emissiveIntensity=mesh.userData.lessonChoice===mode ? .94 : .14;
  }
}
