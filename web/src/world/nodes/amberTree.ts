import * as THREE from 'three';
import { Branches } from '../render/painterly/branches';
import { polarSurface } from '../render/painterly/foliageForms';
import { ASH, LEAF, LIGHT, TAU, point, type RuinCraft } from './ruinCraft';

const V = THREE.Vector3;
const angle = (i:number) => i*TAU/11;
const radial = (a:number,r:number,y:number) => new V().fromArray(point(a,r,y));

// These are also the sockets for the original eleven pendants.
export function amberTip(i:number) {
  const a=angle(i);
  return point(a,5.3+Math.sin(5*a),11.6+Math.cos(a*3)*1.23);
}

const origin: [number,number,number]=[0,0,0];
const unit: [number,number,number]=[1,1,1];

function wood(c:RuinCraft){
  const hue=new THREE.Color();
  const tree=new Branches(hue),limbs=new Branches(hue),shoots=new Branches(hue);
  const fork=new V(.87,6.5,-1.22), top=new V(-.37,10.23,-1.36);
  const trunk=tree.limb([new V(0,1.28,-1),new V(.08,3.47,-1.28),fork,
    new V(.33,8.38,-1.04),top,new V(.13,12.5,-.38)],1.36,.28,15,16,.19);
  for(let i=0;i<11;i++){
    const a=angle(i), curl=.13*Math.sin(4*a+1);
    const end=5.8+.8*Math.sin(a*3);
    const foot=trunk.getPoint(.21+.048*Math.cos(a*4));
    const knee=radial(a+curl,2.16,2.24);
    tree.limb([foot,foot.clone().lerp(knee,.56).add(new V(0,-.16,0)),
      knee,radial(a-curl*.53,end*.71,1.88),radial(a,end,1.54)],.66,.088,6,8);
    const v=new V().fromArray(amberTip(i));
    const front=Math.cos(a)>.8;
    const elbow=radial(a,3.37,(front?9.48:8.29)+Math.cos(a*3)*.88);
    // Rotate upper crotches back toward their parent instead of making a
    // radial row of right-angle joints behind the moving astrolabe.
    const crotch=front?trunk.getPoint(.62+.041*Math.cos(a*4)):i%2?fork:trunk.getPoint(.53+.075*Math.cos(a*3));
    const bow=crotch.clone().lerp(elbow,.55);
    bow.x+=.42*Math.cos(a)*Math.cos(a*4);
    bow.z-=.42*Math.sin(a)*Math.cos(a*4);
    bow.y+=front?.12:-.19;
    if(!front && Math.cos(a)>.3)bow.z-=.52;
    const arm=limbs.limb([crotch,bow,elbow,radial(a+curl*.63,3.37*.46+Math.hypot(v.x,v.z)*.54,
      (v.y+elbow.y)*.5),v],.59,.135,8,8);
    const start=arm.getPoint(.62);
    const shoot=v.clone().add(new V(Math.cos(a+2.4),.59,Math.sin(a+2.4)));
    const joint=start.clone().lerp(shoot,.49);
    joint.x+=.46*Math.cos(a+2.4);
    joint.z+=.46*Math.sin(a+2.4);
    shoots.limb([start,joint,shoot],.218,.054,4,6);
  }
  for(const [group,bark] of [[tree,'#8a4e31'],[limbs,'#a46439'],[shoots,'#bf7a3d']] as const){
    c.add(group.build(),bark,ASH,origin,unit);
  }
}

const copper=new THREE.Color('#d16c24'), amber=new THREE.Color('#ffae36'), honey=new THREE.Color('#ffe686');
const leafTones=['#ed852b','#ffb036','#ffda69','#ffec98'];

// Two ridges, one high and one shallow, close the tapered blade without
// needing an alpha pass or a separate back-face material in the shadows.
function blade(){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([
    0,0,0, 1,0,0, .44,.23,0, .54,0,.123, .43,-.23,0, .4,0,-.066,
  ],3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute([
    -1,0,0, 1,0,0, 0,1,0, 0,0,1, 0,-1,0, 0,0,-1,
  ],3));
  const faces:number[]=[];
  for(let i=0;i<4;i++){
    const j=2+i,k=2+(i+1)%4;
    faces.push(0,k,j,1,j,k);
  }
  g.setIndex(faces);
  return g;
}
const leaf=blade();

function spray(c:RuinCraft,p:THREE.Vector3,n:THREE.Vector3,phase:number,luminous:boolean){
  const base=p.clone().addScaledVector(n,-.092);
  const side=new V(n.z,0,-n.x).normalize();
  const rotation=new THREE.Quaternion(), frame=new THREE.Matrix4();
  for(let k=-1;k<=1;k++){
    const a=phase+k*2.61;
    const axis=n.clone().addScaledVector(side,k*.86);
    axis.y+=.34*Math.cos(a)-.12;
    axis.normalize();
    const u=side.clone().addScaledVector(axis,-side.dot(axis)).normalize().applyAxisAngle(axis,.7*Math.sin(a));
    const v=new V().crossVectors(axis,u);
    const l=.52+.093*Math.sin(a)+(k===0?.115:0);
    const tone=leafTones[k+1+Number(Math.cos(phase)>0)];
    rotation.setFromRotationMatrix(frame.makeBasis(axis,u,v));
    c.add(leaf,tone,luminous&&k===0?LIGHT:LEAF,[base.x,base.y,base.z],[l,l,l],0,0,0,rotation);
  }
}

function lobe(site:RuinCraft,center:THREE.Vector3,seed:number,height:number,scale=1){
  const phase=seed*2.39996;
  const xSize=scale*(1.68+.17*Math.sin(phase)), zSize=scale*(1.74+.15*Math.cos(phase));
  const ySize=scale*(1.13+.11*Math.sin(2*phase));
  const pos=new V(),n=new V(),xyz:number[]=[],normals:number[]=[],faces:number[]=[];
  const spin=.84*phase, c=Math.cos(spin),s=Math.sin(spin);
  // Offset the equator and curl the lower rim. The lighting normal follows
  // the parent ellipsoid so the dimples don't turn into hard facets.
  polarSurface(8,5,(x,y,z,a)=>{
    const lip=(1-y*y)*(.093*Math.sin(3*a+phase+1.7*y)+.046*Math.cos(4*a-.6*phase));
    const dx=(x*(1+lip)+y*.17)*xSize, dz=z*zSize*(1+lip);
    const dy=(y+.12*x+.42*lip)*ySize;
    xyz.push(c*dx-s*dz,dy,c*dz+s*dx);
    n.set(c*x/xSize-s*z/zSize,y/ySize,c*z/zSize+s*x/xSize).normalize();
    normals.push(n.x,n.y,n.z);
  },faces);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  g.setIndex(faces);
  const t=.16+.34*height+.094*Math.cos(phase);
  const tint=t<.5?copper.clone().lerp(amber,t*2):amber.clone().lerp(honey,t*2-1);
  site.add(g,'#'+tint.getHexString(),LEAF,[center.x,center.y,center.z],unit);
  // Attach each leaf fan to a real vertex, not the nominal lobe radius.
  const slot=seed*5%8;
  const fan=(id:number,turn:number,light:boolean)=>{
    pos.fromArray(xyz,id*3).add(center);
    spray(site,pos,n.fromArray(normals,id*3),turn,light);
  };
  fan(9+slot,phase,seed%4===0);
  fan(17+(slot+3)%8,phase+1.73,false);
}

export function amberCanopy(c:RuinCraft){
  wood(c);
  for(let i=0;i<11;i++){
    const tip=new V().fromArray(amberTip(i));
    for(let k=0;k<3;k++){
      const a=angle(i)+k*2.4;
      const center=tip.clone().add(new V(Math.cos(a),k*.59,Math.sin(a)));
      lobe(c,center,i*3+k,k);
    }
  }
  // A central leader fills the hollow above the fork without widening the
  // pendant ring or raising the mark above the existing roofline.
  lobe(c,new V(-.9,12.67,-1.17),33,1,1.28);
  lobe(c,new V(1.12,13.17,-.5),34,1,1.19);
  lobe(c,new V(-.37,13.77,.13),35,2,1.14);
}
