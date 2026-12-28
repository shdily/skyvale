import * as THREE from 'three';
import { CANOPY, SNOW_BOUGH, WOOD, type Craft, type Point } from '../marketCraft';
import { Branches } from './branches';
import { polarSurface } from './foliageForms';
import { gardenBranch } from './gardenTrees';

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

// Preserve each of the seven overlapping snowy fans as three exposed
// parallels: shaded undercut, rounded wet lip and upper snow shelf.
// Internal faces between adjacent puffs never enter the district buffer.
export function islandFir(c:Craft,x:number,y:number,z:number,h:number,phase:number) {
  const r=.232*h, arms=c.compact?8:11;
  gardenBranch(c,'#995539',[x,y-.036*h,z],[x+.034*r,y+.945*h,z-.017*r],r*.29,r*.042);
  const normal=new THREE.Vector3();
  const foliage=shell(arms*3,24,(p,n)=>(u,v,w,a)=>{
    const row=Math.round(24*Math.acos(v)/Math.PI);
    if(row===0 || row===24) {
      p.push(0,row===0?1.019:.078,0);
      n.push(0,Math.sign(v),0);
      return;
    }
    const k=Math.max(0,Math.min(20,22-row));
    const tier=Math.floor(k/3), t=tier/6, band=k%3;
    const turn=phase+tier*2.39996323;
    const fan=arms*(a-turn), lobe=.5+.5*Math.cos(fan);
    const turnUp=.009*Math.sin(3*a+turn)+.003*Math.cos(5*a-.72*phase);
    const reach=(1-.537*t)*(.892+.115*lobe+.044*Math.sin(3*a+phase));
    let width=reach*(band===0?.875:band===1?1:.897);
    let height=.221+.624*t+(band===0?-.049:band===1?-.015:.025)+turnUp-.009*lobe;
    let lift=band===0?-.41:band===1?.025:.588;
    if(row===1) { width*=.72; height=.964+turnUp; lift=.54; }
    if(row===23) { width*=.79; height=.113+turnUp; lift=-.72; }
    const roll=.215*Math.sin(fan)+.069*Math.cos(3*a+phase);
    const m=1/Math.sqrt(u*u+w*w), dx=u*m, dz=w*m;
    p.push(dx*width+.036*height,height,dz*width-.018*height);
    // Convert the spherical bough normals to template space. Craft.plant
    // applies the inverse transpose of the anisotropic instance scale.
    normal.set((dx-dz*roll)*r,(lift+.094*(lobe-.5))*h,(dz+dx*roll)*r).normalize();
    n.push(normal.x,normal.y,normal.z);
  });
  const shade=Math.sin(phase);
  c.plant(foliage,shade<-.36?'#1a7669':shade>.36?'#3a925d':'#26806d',SNOW_BOUGH,x,y,z,r,h,r);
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
