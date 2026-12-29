import * as THREE from 'three';
import { CANOPY, SNOW_BOUGH, WOOD, type Craft, type Point } from '../marketCraft';
import { Branches } from './branches';
import { firChannels } from './polarFirPaint';
import { polarSurface } from './foliageForms';

type Sample = (x:number, y:number, z:number, angle:number) => void;

function shell(sides:number, rows:number, fill:(p:number[],n:number[])=>Sample) {
  const p:number[]=[], n:number[]=[], indices:number[]=[];
  polarSurface(sides,rows,fill(p,n),indices);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));
  g.setIndex(indices);
  return g;
}

// The centre plume remains a closed shell. Its three transverse rings
// divide it into four slabs, each bounded by a strip of triangular facets.
// A leaflet face is redundant only if every vertex of its intersection
// with EACH slab lies behind ALL the strip's outward supporting planes.
// This tests a conservative convex subset, even on twisted quadrilaterals.
class FirInterior {
  private readonly planes:THREE.Plane[]=[];
  private readonly cuts=new Float64Array(3);
  private readonly from=new Int32Array(5);
  private readonly tips:THREE.Vector3[]=[];
  private readonly depth:number[]=[];
  private readonly buried:boolean[]=[];
  private readonly cross=new THREE.Vector3();
  private readonly skip:number[]=[];
  private sin=0;
  private cos=1;

  collar(p:number[],idx:number[],start:number,first:number,sides:number,angle:number) {
    this.sin=Math.sin(angle);
    this.cos=Math.cos(angle);
    for(let j=0;j<3;j++){
      const k=3*(start+1+j*sides);
      this.cuts[j]=p[k]*this.sin+p[k+2]*this.cos;
      this.from[j+1]=(1+2*j)*sides;
    }
    this.from[4]=6*sides;
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    for(let j=0;j<this.from[4];j++){
      const t=first+3*j;
      const plane=this.planes[j]??=new THREE.Plane();
      plane.setFromCoplanarPoints(a.fromArray(p,3*idx[t]),b.fromArray(p,3*idx[t+1]),c.fromArray(p,3*idx[t+2]));
    }
  }

  private inside(point:THREE.Vector3, slab:number) {
    for(let j=this.from[slab];j<this.from[slab+1];j++){
      // At least 3.6 mm inside even on the shortest fir. This is larger
      // than the accumulated rounding of the template and Craft buffers.
      if(!(this.planes[j].distanceToPoint(point)<-.0004))return false;
    }
    return true;
  }

  private edge(i:number,j:number) {
    const a=this.depth[i],b=this.depth[j];
    for(let k=0;k<3;k++){
      const cut=this.cuts[k];
      if((a-cut)*(b-cut)>0)continue;
      if(a===b)return false;
      this.cross.lerpVectors(this.tips[i],this.tips[j],(cut-a)/(b-a));
      if(!this.inside(this.cross,k)||!this.inside(this.cross,k+1))return false;
    }
    return true;
  }

  leaflet(p:number[],idx:number[],start:number,first:number) {
    for(let i=0;i<p.length/3-start;i++){
      const q=(this.tips[i]??=new THREE.Vector3()).fromArray(p,3*(start+i));
      const d=this.depth[i]=this.sin*q.x+this.cos*q.z;
      const slab=d<this.cuts[1]?(d<this.cuts[0]?0:1):(d<this.cuts[2]?2:3);
      this.buried[i]=this.inside(q,slab);
    }
    for(let i=first;i<idx.length;i+=3){
      const a=idx[i]-start,b=idx[i+1]-start,c=idx[i+2]-start;
      if(this.buried[a]&&this.buried[b]&&this.buried[c]&&
         this.edge(a,b)&&this.edge(b,c)&&this.edge(c,a))this.skip.push(i);
    }
  }

  trim(g:THREE.BufferGeometry) {
    if(!this.skip.length)return;
    const indices=g.index!.array;
    let j=0,w=0;
    for(let i=0;i<indices.length;i+=3){
      if(this.skip[j]===i){j++;continue;}
      indices[w++]=indices[i];indices[w++]=indices[i+1];indices[w++]=indices[i+2];
    }
    g.setIndex(new THREE.BufferAttribute(indices.subarray(0,w),1));
  }
}

// Each plume is a separate closed, bent volume. Adjacent branches overlap
// at the collar, then separate at the edge into a hanging spray and a lifted
// terminal. Snow comes from the same smooth SNOW_BOUGH normals as before.
class FirBoughs {
  private readonly points:number[]=[];
  readonly strokes:number[]=[];
  private readonly indices:number[]=[];
  private readonly interior: FirInterior | undefined;
  constructor(near:boolean){this.interior=near?new FirInterior():undefined;}

  plume(count:number, sides:number, angle:number, centre:(t:number)=>Point,
        width:number, depth:number, roll:number, leader=false, twig=false) {
    const p=this.points, faces=this.indices, start=p.length/3, offset=faces.length;
    const sin=Math.sin(angle), cos=Math.cos(angle);
    const type=leader?0:twig?2:1;
    const vein=.063*Math.cos(2.1*angle), tilt=.152*Math.sin(3.79*angle+.8*roll);
    p.push(...centre(0));
    this.strokes.push(0,vein,tilt,type);
    for(let j=0;j<count;j++){
      const t=count===3?[.22,.51,.842][j]:[.31,.722][j];
      const [x,y,z]=centre(t);
      const r=leader?1.13-t:count===3?[.77,1,.588][j]:[1,.68][j];
      const first=p.length/3;
      for(let k=0;k<sides;k++) {
        const theta=2*Math.PI*k/sides+Math.PI*.5+roll*(t-.42);
        const u=Math.cos(theta),v=Math.sin(theta);
        this.strokes.push(t,.93*r*u+vein,.84*r*v+tilt,type);
        const w=width*r*u;
        const d=depth*r*(v-.32*u*u+roll*u);
        if(leader)p.push(x+w,y,z-d);
        else p.push(x+w*cos,y+d,z-w*sin);
        const a=first+k,b=first+(k+1)%sides;
        if(j===0)faces.push(start,b,a);
        else faces.push(a-sides,b-sides,a,a,b-sides,b);
      }
    }
    const end=p.length/3;
    p.push(...centre(1));
    this.strokes.push(1,vein,tilt,type);
    for(let k=0;k<sides;k++) faces.push(end,end-sides+k,end-sides+(k+1)%sides);
    if(!leader&&this.interior){
      if(count===3)this.interior.collar(p,faces,start,offset,sides,angle);
      else this.interior.leaflet(p,faces,start,offset);
    }
  }

  build() {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.points,3));
    g.setIndex(this.indices);
    // Preserve the full area-weighted normals and the original snow line.
    g.computeVertexNormals();
    this.interior?.trim(g);
    return g;
  }
}

export function islandFir(c:Craft,x:number,y:number,z:number,h:number,phase:number,
                          ground?:(u:number,v:number)=>number,near=false) {
  const small=c.compact, wood=new Branches(new THREE.Color('#794932'));
  const axis=(t:number):Point=>{
    const bend=.021*Math.sin(7.1*t)*THREE.MathUtils.clamp(t*4.2,0,1);
    return [.011*t+bend*Math.cos(phase),t,-.008*t+bend*Math.sin(phase)];
  };
  const root=(a:number,r:number,lift:number)=>{
    const u=r*Math.sin(a),v=r*Math.cos(a);
    const height=ground?(ground(x+h*u,z+h*v)-y)/h:0;
    return new THREE.Vector3(u,height+lift,v);
  };
  wood.limb([-.044,.156,.31,.57,.82,.987].map(t=>new THREE.Vector3(...axis(t))),
    .032,.0035,near?9:small?5:6,near?9:small?6:8,.44);
  const roots=near?6:4;
  for(let i=0;i<roots;i++){
    const a=phase+i*2*Math.PI/roots+.17*Math.sin(i*1.88+phase);
    wood.limb([root(a,.017,.035),root(a+.11,.035,.004),root(a-.13,.049,-.01)],
      .0118,.0028,near?3:2,near?5:4);
  }
  const stems=wood.build();
  c.plant(stems,'#774933',WOOD,x,y,z,h,h,h);

  // A shallow, broken snow skirt contacts the actual hillside at every
  // sample. The blue-grey inner trough melts against warmer exposed bark.
  const rim=near?14:small?9:11;
  const bands:number[][]=[[],[],[]];
  for(let i=0;i<rim;i++) {
    const a=phase+2*Math.PI*i/rim;
    const wave=Math.sin(3*a+phase)+.4*Math.cos(5*a);
    bands[0].push(...root(a,.051+.0018*wave,-.006).toArray());
    bands[1].push(...root(a,.042+.003*wave,.007+.0027*wave).toArray());
    bands[2].push(...root(a,.023+.002*wave,.001).toArray());
  }
  for(let k=0;k<2;k++) {
    const g=new THREE.BufferGeometry(), index:number[]=[];
    g.setAttribute('position',new THREE.Float32BufferAttribute(bands[k].concat(bands[k+1]),3));
    for(let i=0;i<rim;i++) {
      const j=(i+1)%rim;
      index.push(i,j,j+rim,i,j+rim,i+rim);
    }
    g.setIndex(index);
    g.computeVertexNormals();
    c.plant(g,k?'#738c97':'#8ea8b2',k?CANOPY:SNOW_BOUGH,x,y,z,h,h,h);
    g.dispose();
  }

  const sprays=new FirBoughs(near);
  const count=near?(small?46:50):(small?34:39);
  const sides=near?(small?6:7):small?6:5;
  for(let i=0;i<count;i++){
    // Spiral phyllotaxis keeps gaps between boughs out of register. The
    // weight of snow bends long sprays lower and rolls the lee-side leaflets.
    const t=(i+.32+.26*Math.sin(3.21*i+phase))/count;
    const a=phase+2.39996323*i+.157*Math.sin(1.67*i+.42*phase);
    const s=Math.sin(a),v=Math.cos(a);
    const length=.233*(1-.51*t-.286*t**4)*(1+.068*Math.sin(2.73*i+phase));
    const snow=.5+.5*Math.cos(3.1*a+2*t);
    const bend=.48+.15*snow+.055*(1-t);
    const twist=.087*Math.sin(a*3.68+phase);
    const roll=.147*Math.sin(i*1.79+phase);
    const [u,b,w]=axis(.303+.656*t+.011*Math.cos(1.31*a));
    const spine=(f:number):Point=>{
      const offset=length*twist*f*f;
      const drop=length*(.075*f-bend*f*f+(.201+.27*t)*f**6);
      return [u+length*f*s+offset*v,b+drop,w+length*f*v-offset*s];
    };
    sprays.plume(!near&&small?2:3,sides,a,spine,length*.343,.17*length+.005,roll);
    const forks=near?(small?2:i%2===0?3:2):small?Number(i%5<3):i%2;
    for(let j=0;j<forks;j++){
      const sign=(i+j)%2?1:-1;
      const g=j===0?.32:j===1?.41:.62;
      const side=a+sign*(.68+.13*Math.sin(a+j));
      const l=length*(j===2?.32:.475+.038*Math.cos(i*7.21));
      const [sx,sy,sz]=spine(g);
      const twig=(f:number):Point=>[sx+f*l*Math.sin(side),sy+l*((.05*g-.58-.15*snow)*f+.18*f**4),
        sz+f*l*Math.cos(side)];
      sprays.plume(2,4,side,twig,l*.282,l*.181,sign*.14,false,true);
    }
  }
  sprays.plume(3,6,0,t=>axis(.848+.167*t),.045,.041,.077,true);
  const foliage=sprays.build();
  const shade=Math.sin(phase);
  c.plant(foliage,shade<-.36?'#196861':shade>.36?'#287354':'#1b7167',SNOW_BOUGH,x,y,z,h,h,h);
  firChannels(c,stems,rim,sprays.strokes);
  stems.dispose();
  foliage.dispose();
}

// A ray starting at the branch tip exits each of the original five plum
// lobes once. Keep the farthest hit and blend the overlapping sphere normals.
// The live petal clusters and petal fall still use the full authored counts.
function plumMantle() {
  const centres=Array.from({length:5},(_,i)=>{
    const radius=i===4?.23:.8, angle=i*2.4;
    return new THREE.Vector3(radius*Math.sin(angle),i*.31-.57,radius*Math.cos(angle));
  });
  const inv=new THREE.Vector3(1/1.11,1/.97,1/1.24);
  const distances=new Float64Array(centres.length);
  const ray=new THREE.Vector3(), o=new THREE.Vector3(), n=new THREE.Vector3();
  return shell(11,5,(points,normals)=>(x,y,z)=>{
    ray.set(x,y,z).multiply(inv);
    const a=ray.lengthSq();
    let far=0;
    for(const [k,centre] of centres.entries()){
      o.copy(centre).multiply(inv);
      const b=ray.dot(o);
      distances[k]=(b+Math.sqrt(b*b+a*(1-o.lengthSq())))/a;
      far=Math.max(far,distances[k]);
    }
    points.push(x*far,y*far,z*far);
    n.set(x,y,z);
    for(const [k,centre] of centres.entries()){
      const weight=THREE.MathUtils.smoothstep(distances[k]-far,-.41,0);
      if(weight>0){
        o.set(x,y,z).multiplyScalar(far).sub(centre).multiply(inv).multiply(inv).normalize();
        n.addScaledVector(o,weight);
      }
    }
    n.normalize();
    normals.push(n.x,n.y,n.z);
  });
}

let mantle:THREE.BufferGeometry|undefined;

export function islandPlum(c:Craft,foot:Point,fork:Point,size:number) {
  const tree=new Branches(new THREE.Color('#8a4a42'));
  const start=new THREE.Vector3(...foot),joint=new THREE.Vector3(...fork);
  tree.limb([start,start.clone().lerp(joint,.48).add(new THREE.Vector3(-.12*size,0,.1*size)),joint],
    .361*size,.198*size,5,8,.19);
  return {
    spray(bend:Point,tip:Point,angle:number,color:string) {
      tree.limb([joint,new THREE.Vector3(...bend),new THREE.Vector3(...tip)],.132*size,.032*size,3,6);
      c.plant(mantle??=plumMantle(),color,CANOPY,...tip,size,size,size,angle);
    },
    finish(){
      const limbs=tree.build();
      c.plant(limbs,'#8a4a42',WOOD,0,0,0,1,1,1);
      limbs.dispose();
    },
  };
}
