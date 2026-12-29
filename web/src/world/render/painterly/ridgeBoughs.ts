import * as THREE from 'three';
import { CANOPY, LEAF, type Craft, type Point } from '../marketCraft';
import { polarSurface } from './foliageForms';

const tau=2*Math.PI;
const V=THREE.Vector3;
interface Bough {
  shell:THREE.BufferGeometry;
  edge:THREE.BufferGeometry;
  sides:number;
}

const models=new Map<number,Bough>();
function shape(p:number[],n:number[],index:number[]) {
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));
  g.setIndex(index);
  return g;
}

/** A low fan on the cedar, or a flowering spray on the terrace. The inner
 * shoulder stays broad at the fork. The three outer pads curl independently
 * and share one skin, with soft normals spanning the dimples. */
function bough(compact:boolean,size:number,seed:number,cedar:boolean):Bough {
  const key=((Number(compact)*2+Number(cedar))*3+size)*16+seed;
  const known=models.get(key);
  if(known)return known;
  const phase=seed*2.399963;
  const sides=(compact?[8,11,13]:[9,12,15])[size];
  const rows=size?5:4;
  const pos:number[]=[],normal:number[]=[],index:number[]=[];
  const vector=new V(), lean=.112*Math.sin(phase),curl=.081*Math.cos(phase);
  polarSurface(sides,rows,(x,y,z,a)=>{
    const r=1-y*y;
    const pad=Math.cos(a*3+phase+y*.94),tip=Math.sin(a*5-phase*.72);
    const bevel=(.157*pad+.071*tip)*r;
    const extension=cedar?.092:.046;
    const length=x*(.964+bevel+extension*x)+lean*y;
    const side=z*(.964+bevel+.078*Math.cos(phase)-.115*x)+curl*y;
    const arc=cedar?.14-.37*x*x-.16*x:.135*x-.143*z*z;
    const rise=y*(.84+.086*Math.sin(phase)+.29*bevel)+arc+.143*r*pad;
    pos.push(length,rise,side);
    vector.set(x+.061*pad*r,1.16*y+.084*z,z+.053*tip*r).normalize();
    normal.push(vector.x,vector.y,vector.z);
  },index);
  const shell=shape(pos,normal,index);

  // Reserve the old triangle count, spending more of it at the outline.
  // Each fan has three folded ends sharing an inset rib. The rib remains
  // inside its actual cushion during the full excursion of the leaf wind.
  const blades=(compact?[8,12,25]:[9,18,27])[size];
  const fans=Math.ceil(blades/3);
  const p:number[]=[],n:number[]=[],faces:number[]=[];
  const side=new V(),up=new V(),center=new V(),root=new V(),aim=new V(),point=new V();
  for(let j=0;j<fans;j++){
    const a=tau*(j+.151*Math.sin(phase+j))/fans+phase;
    const sector=((Math.round(sides*a/tau)%sides)+sides)%sides;
    const layer=rows===4?2:2+((j+seed)%2);
    const id=1+sides*(layer-1)+sector;
    center.fromArray(pos,3*id);
    vector.fromArray(normal,3*id);
    root.copy(center).multiplyScalar(.79);
    side.set(-vector.z,0,vector.x).normalize();
    const start=p.length/3;
    p.push(root.x,root.y,root.z);
    const slope=(cedar?-.72:.52)+.16*Math.cos(a*3.1);
    const twist=.33*Math.sin(a*2.38+phase);
    side.applyAxisAngle(vector,twist);
    up.crossVectors(side,vector);
    const facing=cedar?1:-1;
    aim.copy(vector).addScaledVector(up,.38*facing).normalize();
    n.push(aim.x,aim.y,aim.z);
    const count=Math.min(3,blades-j*3);
    // Retain a wind margin on the longest lobes at the camera corridor.
    const room=Math.min(1,(1.353-Math.hypot(root.x,root.z))/.51);
    for(let k=0;k<=count*2;k++){
      const tip=k%2, t=(k-count)/count;
      const turn=phase+1.53*j+2.41*k;
      const u=t+.22*Math.sin(turn)*(1-t*t)/count;
      const depth=room*((tip?.486:.351)+.035*Math.sin(turn)-.033*u*u+.018*Math.cos(a));
      const lift=slope+(.091*(1-u*u)+.023*tip)*facing;
      point.copy(root).addScaledVector(side,u*depth*.746)
        .addScaledVector(up,depth*lift).addScaledVector(vector,depth);
      p.push(point.x,point.y,point.z);
      aim.copy(vector).addScaledVector(up,(.44+.12*tip)*facing).addScaledVector(side,u*.13).normalize();
      n.push(aim.x,aim.y,aim.z);
      if(k){
        const left=start+k;
        if(cedar)faces.push(start,left+1,left);
        else faces.push(start,left,left+1);
      }
    }
  }
  const edge=shape(p,n,faces);
  const result={shell,edge,sides};
  models.set(key,result);
  return result;
}

/** Positive angle along the bough, measured from local X towards Z. */
export function ridgeSpray(c:Craft,color:string,x:number,y:number,z:number,
  rx:number,ry:number,rz:number,angle:number,cedar=false){
  const span=Math.max(rx,ry,rz), size=span>1.5?2:span>.69?1:0;
  const seed=Math.floor(1e4*Math.abs(Math.sin(x*.79+y*.31+z*.63)))%16;
  const {shell,edge,sides}=bough(c.compact,size,seed,cedar);
  const heading=angle+.219*Math.sin(seed*2.41);
  c.plant(shell,color,CANOPY,x,y,z,rx,ry,rz,-heading);
  c.plant(edge,color,LEAF,x,y,z,rx,ry,rz,-heading);

  // Blossom centres sit directly on a shoulder vertex. Their five petals
  // extend away from that contact towards the light.
  return (bearing:number,height:number):Point=>{
    const sector=Math.round((bearing-heading)*sides/tau);
    const row=height>.74?1:height<-.69&&size?4:height<0?3:2;
    const i=1+sides*(row-1)+((sector%sides)+sides)%sides;
    const p=shell.attributes.position;
    const u=p.getX(i)*rx,v=p.getZ(i)*rz,dx=Math.cos(heading),dz=Math.sin(heading);
    return [x+dx*u-dz*v,y+p.getY(i)*ry,z+dz*u+dx*v];
  };
}

/** Bake contact shadow and the warm upper edge into the existing interpolated
 * pigment. Large soft patches stay stable when seen from across the valley. */
export function* ridgeTones(g:THREE.BufferGeometry,cedar:boolean){
  const {position:p,normal:n,pigment:t}=g.attributes;
  const rgb=t.array;
  for(let i=0;i<p.count;i++){
    if(i%512===0)yield;
    const j=4*i, kind=rgb[j+3];
    if(kind!==CANOPY&&kind!==LEAF)continue;
    const x=p.getX(i),z=p.getZ(i),y=p.getY(i);
    const air=.47+.31*n.getY(i)+.13*Math.sin(1.81*x+.94*z-.74*y)
      +.089*Math.cos(2.13*z-1.14*x+.82*y);
    const light=air+(kind===LEAF?.17:0);
    const r=cedar?.72+.65*light:.79+.33*light;
    const green=.67+.59*light, blue=cedar?.84+.27*light:.75+.42*light;
    rgb[j]=Math.min(255,Math.round(rgb[j]*r));
    rgb[j+1]=Math.min(255,Math.round(rgb[j+1]*green));
    rgb[j+2]=Math.min(255,Math.round(rgb[j+2]*blue));
  }
}
