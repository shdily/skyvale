import * as THREE from 'three';
import type { Stop } from '../frontierCraft';
import { WOOD, type Craft } from '../marketCraft';
import { Branches } from './branches';
import { CITY_CROWN, CITY_LEAF } from './cityLeafPaint';

const tau=Math.PI*2;
const bark='#613337';
const shelves=['#be383d','#cf452a','#ae3745','#ec532a','#da4029','#f26020','#f77823','#e65729','#ff9a27'];
const autumn=['#c02e32','#eb482c','#ff7324','#ef5b29','#ffac31','#ffd158'];
type Light=(c:Craft,x:number,y:number,z:number,scale:number)=>void;

// The raised fold down each blade is the midrib. The smaller three-lobed
// leaves share the same pair of serrations as the five-lobed foreground tips.
function blade(large:boolean) {
  const shape=[[-.79,.71],[-.22,.54],[0,1.09],[.22,.54],[.79,.71]];
  if(large) {
    shape.unshift([-.7,.19],[-.34,.29]);
    shape.push([.34,.29],[.7,.19]);
  }
  const pos=[0,0,0],ids:number[]=[];
  for(const [x,y] of shape) {
    pos.push(x,y,.081*y-.16*Math.abs(x));
    const i=pos.length/3-1;
    if(i>1)ids.push(0,i,i-1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setIndex(ids);
  g.computeVertexNormals();
  return g;
}

const small=blade(false),large=blade(true);
const rib=new THREE.BufferGeometry();
rib.setAttribute('position',new THREE.Float32BufferAttribute([
  -.052,.033,.016,.052,.033,.016,0,.953,.093,
],3));
rib.computeVertexNormals();

const along=new THREE.Vector3(),side=new THREE.Vector3(),up=new THREE.Vector3();
const frame=new THREE.Matrix4(),rotation=new THREE.Quaternion();
function leaf(c:Craft,p:THREE.Vector3,a:number,pitch:number,roll:number,r:number,shade:number,
  primary:boolean,ground=false) {
  const dx=Math.cos(a),dz=Math.sin(a);
  along.set(dx,pitch,dz).normalize();
  side.set(-dz,roll,dx);
  up.crossVectors(side,along).normalize();
  side.crossVectors(along,up);
  const q=rotation.setFromRotationMatrix(frame.makeBasis(side,along,up));
  const kind=ground?0:CITY_LEAF;
  c.plant(primary?large:small,autumn[shade%autumn.length],kind,p.x,p.y,p.z,r,r,r,0,q);
  if(primary)c.plant(rib,shade%2?'#ffe193':'#ffbd5b',kind,p.x,p.y,p.z,r,r,r,0,q);
}

// One continuous, undercut fan per bough. Its broad sides follow the
// branching direction. Each rim has three larger scallops and finer folds.
// A second offset ring lifts the sunlit shoulder without a second solid.
function shelf(c:Craft,j:number,base:THREE.Vector3,tip:THREE.Vector3) {
  const phase=2.4*j,high=c.compact?8:12,low=c.compact?12:15;
  const dx=Math.cos(phase),dz=Math.sin(phase);
  const pos=[-.17*dz,.73,.17*dx],norm=[0,1,0],ids:number[]=[];
  const shoulder=1,rim=1+high;
  const point=(count:number,i:number,top:boolean)=>{
    const a=tau*i/count,cs=Math.cos(a),sn=Math.sin(a),turn=a+phase;
    const lobe=.13*Math.sin(3*a+1.71*j)+.086*Math.cos(5*a+phase);
    const fold=.13*Math.sin(4*a+1.27*j)-.082*Math.cos(2*a+.71*j);
    const r=(top ? .74:1)*(1.27+lobe+.12*sn*sn)*(1-.016*j);
    const h=top ? .385+.57*fold:-.096+fold;
    const across=r*sn+(top ? .17:0);
    pos.push(r*cs*dx-across*dz,h,r*cs*dz+across*dx);
    const ny=top ? .632+.18*fold:-.378+.29*fold,flat=Math.sqrt(1-ny*ny);
    norm.push(flat*Math.cos(turn),ny,flat*Math.sin(turn));
  };
  for(let i=0;i<high;i++)point(high,i,true);
  for(let i=0;i<low;i++)point(low,i,false);
  const underside=pos.length/3;
  pos.push(-.11*dx,-.59,-.11*dz);
  norm.push(0,-1,0);
  for(let i=0;i<high;i++)ids.push(0,shoulder+(i+1)%high,shoulder+i);
  for(let i=0;i<low;i++)ids.push(underside,rim+i,rim+(i+1)%low);
  let a=0,b=0;
  while(a<high||b<low) {
    const u=shoulder+a%high,v=rim+b%low;
    if((a+.5)*low<=(b+.5)*high)ids.push(u,shoulder+(++a)%high,v);
    else ids.push(u,rim+(++b)%low,v);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));
  g.setIndex(ids);
  c.plant(g,shelves[j],CITY_CROWN,tip.x,tip.y,tip.z,1,1,1);
  g.dispose();
  return {pos,high,low,rim,shoulder,tip,phase,base};
}

function* foliage(c:Craft,fan:ReturnType<typeof shelf>,j:number) {
  const {pos,high,low,rim,shoulder,tip,phase,base}=fan;
  const count=c.compact?9:26;
  for(let i=0;i<count;i++) {
    if(i%4===0)yield;
    const upper=!c.compact && i>=low;
    const index=upper ? shoulder+(i-low)%high : rim+Math.floor(i*low/Math.min(low,count));
    const point=new THREE.Vector3().fromArray(pos,index*3);
    const a=Math.atan2(point.z,point.x)+.41*Math.sin(2*i+phase);
    const angle=phase+i*2.4;
    const primary=i===1||i===6||i===12||i===21;
    const pitch=(upper ? .72:.11)+.56*Math.sin(angle*2.3);
    const radius=(primary ? .428:.334)+.057*Math.cos(angle);
    point.multiplyScalar(.922).add(tip);
    // Even the strongest gust stays inside the surveyed camera clearance.
    const reach=4.46-Math.hypot(point.x-base.x,point.z-base.z);
    leaf(c,point,a,pitch,.61*Math.cos(angle+1),Math.min(radius,reach/1.1),i+2*j,primary);
  }
}

export function* sunsetMaple(stop:Stop,x:number,y:number,z:number,light:Light) {
  const c=stop.craft;
  let wood=new Branches(new THREE.Color(bark));
  const bake=(shade:string)=>{
    const timber=wood.build();
    c.plant(timber,shade,WOOD,0,0,0,1,1,1);
    timber.dispose();
  };
  const at=(u:number,h:number,v:number)=>new THREE.Vector3(x+u,y+h,z+v);
  const base=at(0,0,0);
  yield;
  const trunk=wood.limb([at(0,-.46,0),at(-.36,1.27,.11),at(.22,2.83,-.21),
    at(.03,4.23,.38),at(.36,5.41,-.12)],.455,.132,c.compact?5:6,c.compact?7:8,.33);
  for(let i=0;i<3;i++) {
    yield;
    const a=i*tau/3+.39,dx=Math.cos(a),dz=Math.sin(a);
    const end=at(1.26*dx,0,1.26*dz);
    end.y=stop.ground(end.x,end.z)-.112;
    wood.limb([trunk.getPoint(.18),at(.53*dx,.18,.53*dz),end],.202,.061,c.compact?1:2,c.compact?3:4);
  }
  yield;
  bake(bark);
  const bough=['#6b3437','#7d3c35','#8a4936'];
  for(let j=0;j<9;j++) {
    if(j%3===0)wood=new Branches(new THREE.Color(bough[j/3]));
    yield;
    const a=j*2.4,dx=Math.cos(a),dz=Math.sin(a),r=2.67-.26*j;
    const tip=at(r*dx+.24,5.91+.27*j+.32*Math.sin(3*a),r*dz);
    const hung=j===0||j===3||j===5;
    const end=tip.clone();
    if(hung) {
      end.y-=.39;
      light(c,end.x,end.y,end.z,1.13);
      yield;
    }
    const start=trunk.getPoint(.49+.059*j);
    const elbow=start.clone().lerp(end,.47);
    elbow.x-=.25*dz;
    elbow.z+=.25*dx;
    elbow.y-=.24;
    wood.limb([start,elbow,end],.151-.007*j,.047,2,4);
    yield;
    if(j%3===2) {
      bake(bough[(j-2)/3]);
      yield;
    }
    yield* foliage(c,shelf(c,j,base,tip),j);
  }

  // The fallen leaves use the same outline but stay still on the slope.
  for(let j=0;j<(c.compact?30:90);j++) {
    if(j%4===0)yield;
    const a=j*2.4,r=.74+3.42*((j*.7234)%1),dx=Math.cos(a),dz=Math.sin(a);
    const u=x+r*dx,v=z+r*dz,h=stop.ground(u,v);
    const pitch=(stop.ground(u+.16*dx,v+.16*dz)-h)/.16;
    const roll=(stop.ground(u-.16*dz,v+.16*dx)-h)/.16;
    leaf(c,new THREE.Vector3(u,h+.024,v),a,pitch,roll,.16,j,j%2===0,true);
  }
}
