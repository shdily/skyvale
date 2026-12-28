import * as THREE from 'three';
import { CANOPY, LEAF, SNOW_BOUGH, WOOD, type Craft, type Point } from '../marketCraft';
import { Branches } from './branches';
import { foliageForm } from './foliageForms';

const golden = 2.39996323;
const body = new Map<number,THREE.BufferGeometry>();
const branches = new Map<number,THREE.BufferGeometry>();
const skirts = new Map<number,THREE.BufferGeometry>();
const p = new THREE.Vector3(), n = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
const rotation = new THREE.Quaternion();
// Sweep a slim template so neighbouring rings do not roll through a bend.
// Undo its axial stretch on placement, preserving lengths and diameters.
const sweepLength = 4;

function foliageSkirt(count:number) {
  const known = skirts.get(count);
  if(known) return known;
  const pos:number[] = [], normal:number[] = [], idx:number[] = [];
  const side = new THREE.Vector3(), tangent = new THREE.Vector3();
  for(let j=0; j<count; j++) {
    const a=j*golden, y=.16+.73*Math.sin(j*6.04+.23);
    const r=Math.sqrt(1-y*y);
    n.set(Math.cos(a)*r,y,Math.sin(a)*r);
    side.set(-Math.sin(a),0,Math.cos(a));
    tangent.crossVectors(side,n);
    const start=pos.length/3;
    const leaf=(radius:number,dx:number,dy:number)=>{
      p.copy(n).multiplyScalar(radius).addScaledVector(side,dx).addScaledVector(tangent,dy);
      pos.push(p.x,p.y,p.z);
      p.normalize();
      normal.push(p.x,p.y,p.z);
    };
    const tilt=.074*Math.cos(a*1.93);
    leaf(.811,0,-.037);
    leaf(1.012,-.061+tilt,.035);
    leaf(1.077,tilt*1.4,.162);
    leaf(1.011,.082+tilt,.042);
    // Both folds share their midrib. Keep all four silhouette points and
    // interpolate the botanical normal along it without a central fan.
    idx.push(start,start+1,start+2,start,start+2,start+3);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
  g.setIndex(idx);
  skirts.set(count,g);
  return g;
}

/** Copy soft indexed lobes and their carved fringe into the owning street,
 * orchard or island mesh. Fruit, gems and other small props stay independent. */
export function gardenCrown(c:Craft,color:string,x:number,y:number,z:number,
  rx:number,ry=rx,rz=rx,snow=false) {
  const span = Math.max(rx,ry,rz);
  const size = span > 1.5 ? 2 : span > .69 ? 1 : 0;
  const sides = (c.compact ? 9 : 11) + size*2;
  // Both tiers can request 11 or 13 meridians with different latitudes.
  const rings = 5+size, key = sides*16+rings;
  let g = body.get(key);
  if (!g) {
    g = foliageForm(sides,rings,sides*1.17);
    body.set(key,g);
  }
  const angle=1.8*Math.sin(x*.61-y*.35+z*.942);
  c.plant(g,color,snow ? SNOW_BOUGH : CANOPY,x,y,z,rx,ry,rz,angle);
  if(size>0) {
    const count = (c.compact ? 7 : 11) + 4*size;
    c.plant(foliageSkirt(count),color,snow ? SNOW_BOUGH : LEAF,x,y,z,rx,ry,rz,angle);
  }
}

/** A directed, tapered spline. The former beam width is a diameter. */
export function gardenBranch(c:Craft,color:string,a:Point,b:Point,width:number,endWidth=width*.54) {
  n.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
  const h=n.length();
  if(h<.0001 || width<=0)return;
  const large=width>.33;
  const sides=(c.compact?7:9)+(large?3:0);
  const taper=Math.round(16*THREE.MathUtils.clamp(endWidth/width,.07,1));
  const key=sides*32+taper;
  let g=branches.get(key);
  if(!g) {
    const wood=new Branches(new THREE.Color(color));
    wood.limb([new THREE.Vector3(0,-.024*sweepLength,0),new THREE.Vector3(.124,.31*sweepLength,.049),
      new THREE.Vector3(-.057,.74*sweepLength,-.111),new THREE.Vector3(0,1.024*sweepLength,0)],
      .562,.54*taper/16,large?7:4,sides,large?.132:0);
    g=wood.build();
    // Split the two cut faces from the smooth bark. Sharing their normals
    // makes long, thin stems shade inward under the axial placement scale.
    const ring=g.getAttribute('position') as THREE.BufferAttribute;
    const positions=new Float32Array((ring.count+2*sides)*3);
    positions.set(ring.array);
    positions.set(ring.array.subarray(0,3*sides),3*ring.count);
    positions.set(ring.array.subarray(3*(ring.count-sides)),3*(ring.count+sides));
    const ids=g.index!.array;
    for(let i=6*(ring.count-sides);i<ids.length;i++){
      ids[i]+=ids[i]<sides?ring.count:2*sides;
    }
    g.setAttribute('position',new THREE.BufferAttribute(positions,3));
    g.deleteAttribute('wood');
    g.deleteAttribute('tint');
    g.deleteAttribute('normal');
    g.computeVertexNormals();
    branches.set(key,g);
  }
  rotation.setFromUnitVectors(up,n.normalize());
  c.plant(g,color,WOOD,...a,width,h/sweepLength,width,0,rotation);
}

/** Taper the reach of individual drooping fans up a living trunk. */
export function gardenFir(c:Craft,x:number,y:number,z:number,h:number,r:number,phase:number,snow=false) {
  const root:Point=[x,y-.036*h,z], tip:Point=[x+.034*r,y+.945*h,z-.017*r];
  gardenBranch(c,'#995539',root,tip,r*.29,r*.042);
  const levels=snow?7:5;
  for(let i=0;i<levels;i++){
    const t=i/(levels-1), base=y+h*(.221+.624*t);
    const radius=r*(1-.537*t);
    const halfHeight=h*(.147-.031*t);
    const turn=phase+i*golden;
    const tone=i<2 ? '#1a7669' : i<4 ? '#329358' : '#65af58';
    gardenCrown(c,tone,x,base+.041*h,z,radius*.743,halfHeight*1.21,radius*.751,snow);
    const arms = snow ? (c.compact ? 8 : 11) : 4;
    for(let j=0;j<arms;j++){
      const a=turn+j*2*Math.PI/arms;
      const reach=radius*(.48+.073*Math.sin(3.72*j+turn));
      const dx=Math.cos(a),dz=Math.sin(a);
      const lift=.026*h*Math.sin(a*3.54);
      gardenCrown(c,j%2===0?tone:'#3a925d',x+dx*reach,base+lift,z+dz*reach,
        radius*.472,halfHeight*.784,radius*.491,snow);
    }
  }
}
