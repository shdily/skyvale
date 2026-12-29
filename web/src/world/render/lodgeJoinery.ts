import * as THREE from 'three';
import type { LodgeSite } from './lodgeSites';
import { SURFACE } from './painterly/lodgePaint';

// A turned solid uses the same radial divisions as the mould that cut it.
// Caps share their rim within the cap, not with the side's smooth normals.
// This leaves room for the handwork below without changing the silhouettes.
export function turning(top:number,base:number,height:number,n:number,backed=false) {
  const count=n*(backed?3:4);
  const position=new THREE.BufferAttribute(new Float32Array(3*count),3);
  const normal=new THREE.BufferAttribute(new Float32Array(3*count),3);
  const index:number[]=[];
  const slope=(base-top)/height, inv=1/Math.sqrt(1+slope*slope);
  for(let i=0;i<n;i++){
    const angle=i*2*Math.PI/n,x=Math.sin(angle),z=Math.cos(angle);
    position.setXYZ(i,x*top,height*.5,z*top);
    position.setXYZ(i+n,x*base,-height*.5,z*base);
    normal.setXYZ(i,x*inv,slope*inv,z*inv);
    normal.setXYZ(i+n,x*inv,slope*inv,z*inv);
    position.copyAt(i+2*n,position,i);
    normal.setXYZ(i+2*n,0,1,0);
    if(!backed){
      position.copyAt(i+3*n,position,i+n);
      normal.setXYZ(i+3*n,0,-1,0);
    }
    const j=(i+1)%n;
    index.push(i,i+n,j,i+n,j+n,j);
    if(i>0&&j>0){
      index.push(2*n,2*n+i,2*n+j);
      if(!backed)index.push(3*n,3*n+j,3*n+i);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position',position).setAttribute('normal',normal).setIndex(index);
}

type Kind=(typeof SURFACE)[keyof typeof SURFACE];
type Point=[number,number,number];
type Finish=readonly [Kind,THREE.Color];
export type JoineryFace=(finish:Finish,points:[Point,Point,Point]|[Point,Point,Point,Point])=>void;
const coat=(kind:Kind,color:string):Finish=>[kind,new THREE.Color(color)];
const oak=coat(SURFACE.timber,'#b07748'),walnut=coat(SURFACE.board,'#6c3929');
const gold=coat(SURFACE.brass,'#ffc274'),copper=coat(SURFACE.bronze,'#b1653a');
const flax=coat(SURFACE.fabric,'#ffe2ac'),lamp=coat(SURFACE.paper,'#ffdd86');
const fold=coat(SURFACE.fabric,'#703949'),crust=coat(SURFACE.stone,'#d97831');
const crumb=coat(SURFACE.stone,'#ffcf77'),apple=coat(SURFACE.stone,'#e34838');
const skin=coat(SURFACE.leaf,'#88bd47'),glaze=coat(SURFACE.clay,'#43a7ad');
const dyes={
  companions:[coat(SURFACE.fabric,'#1e7867'),coat(SURFACE.fabric,'#4faca1')],
  forge:[coat(SURFACE.fabric,'#943945'),coat(SURFACE.fabric,'#e87853')],
  routes:[coat(SURFACE.fabric,'#344182'),coat(SURFACE.fabric,'#608bc7')],
};

// Thin inlays follow the wall itself. The rear wall and the side walls
// already occupy 22 cm of the collision envelope's 24 and 25 cm.
export function* dressLodge(a:LodgeSite,face:JoineryFace) {
  const {d,half:w,use,lake}=a,h=a.top-a.floor;
  const [dye,light]=dyes[use];
  const edging=a.sector==='sector-arch'?glaze:a.sector==='sector-deep'?fold:copper;

  // A scallop for the nursery, pitched copper fins for the smith and
  // a sun compass for the waystation. Cut the panes into the fan rather
  // than overlaying a second coplanar surface on the back wall.
  const spring=2.54, rise=Math.min(h-spring-.39,lake?.52:1.38);
  const petals=lake?8:use==='forge'?6:use==='companions'?10:12;
  const centre:Point=[0,spring,-d+.224];
  const ray=(i:number,t:number,depth:number):Point=>{
    const theta=Math.PI*i/petals;
    const vault=use==='forge'?1-Math.abs(Math.cos(theta)):Math.sin(theta);
    const tip=use==='companions'&&i%2===1?1:.89;
    return [1.67*Math.cos(theta)*t,spring+rise*vault*tip*t,-d+depth];
  };
  for(let i=0;i<petals;i++){
    if(i%3===0)yield;
    const l=ray(i,.81,.23),r=ray(i+1,.81,.23);
    const u=ray(i,.88,.239),v=ray(i+1,.88,.239);
    const mid=ray(i+.5,.54,.238);
    face(i%2?dye:light,[centre,l,mid]);
    face(i%2?light:dye,[centre,mid,r]);
    face(i%2?edging:lamp,[l,r,mid]);
    face(gold,[l,u,v,r]);
    face(i%2?walnut:oak,[u,ray(i,1,.221),ray(i+1,1,.221),v]);
  }
  yield;
  // A chamfered rail closes the fan just above the two hanging banners.
  const rail=(x:number,y:number,z:number):Point=>[x,spring+y,-d+z];
  face(oak,[rail(-1.72,-.045,.224),rail(1.72,-.045,.224),rail(1.68,.008,.236),rail(-1.68,.008,.236)]);
  face(gold,[rail(-1.68,.008,.236),rail(1.68,.008,.236),rail(1.66,.033,.233),rail(-1.66,.033,.233)]);

  // Twin three-light clerestories above the bookcases. Inward facing
  // coordinates keep the folds, sash and hem on the lit side in both bays.
  for(const s of [-1,1]){
    yield;
    // Open shutters on the inward face of the front windows. Each leaf
    // sits behind its sill and inside the existing front wall clearance.
    for(const wing of [-1,1]){
      const blade=(u:number,y:number,depth:number):Point=>[s*a.windowX+wing*.675-u,y,d-depth];
      for(let i=-1;i<=1;i++){
        const l=i*.073-.036,r=i*.073+.036;
        face(i===0?oak:walnut,[blade(l,1.395,.226),blade(r,1.395,.238),blade(r,2.596,.238),blade(l,2.596,.226)]);
      }
      for(const y of [1.544,2.39]){
        face(copper,[blade(-.112,y,.245),blade(.112,y,.245),blade(.112,y+.071,.252),blade(-.112,y+.071,.252)]);
      }
      face(gold,[blade(0,1.775,.24),blade(.092,1.968,.25),blade(0,2.161,.24),blade(-.092,1.968,.25)]);
    }
    yield;
    const sill=2.035,rise=Math.min(1.69,h-sill-.51);
    const bay=(u:number,y:number,depth:number):Point=>[s*(w-depth),sill+y*rise,s*u-.12];
    face(walnut,[bay(-1.21,0,.221),bay(1.21,0,.221),bay(1.21,1,.221),bay(-1.21,1,.221)]);
    for(const i of [-1,0,1]){
      const x=i*.423,top=i===0?.82:.69;
      const l=bay(x-.177,top,.229),r=bay(x+.177,top,.229);
      face(lamp,[bay(x-.177,.106,.229),bay(x+.177,.106,.229),r,l]);
      face(lamp,[l,r,bay(x,top+.124,.229)]);
      face(oak,[bay(x-.177,.36,.23),bay(x+.177,.36,.23),bay(x+.177,.409,.23),bay(x-.177,.409,.23)]);
      face(gold,[bay(x,.502,.235),bay(x+.091,.59,.235),bay(x,.682,.235),bay(x-.091,.59,.235)]);
    }
    face(oak,[bay(-1.25,0,.245),bay(1.25,0,.245),bay(1.21,.088,.23),bay(-1.21,.088,.23)]);
    for(const wing of [-1,1]){
      yield;
      const pleat=(i:number)=>{
        const t=i/4,z=i%2?.249:.232;
        return [
          bay(wing*(.61+.56*t),.093+(i%2)*.033,z),
          bay(wing*(.84+.26*t),.32,z),
          bay(wing*(.84+.26*t),.405,z),
          bay(wing*(.365+.83*t),1,z),
        ];
      };
      let prev=pleat(0);
      for(let i=1;i<=4;i++){
        const next=pleat(i);
        const l=wing>0?prev:next,r=wing>0?next:prev;
        const satin=i%2?light:dye;
        for(let j=0;j<3;j++)face(j===1?gold:satin,[l[j],r[j],r[j+1],l[j+1]]);
        prev=next;
      }
    }
  }

  // Folded guest linens. Keep the back clear of the dado's cap moulding.
  yield;
  const linen=(u:number,y:number,depth:number):Point=>[-w+depth,y,.17-u];
  for(let i=0;i<3;i++){
    const l=i*.025-.414,r=.414-i*.025,y=.8425+i*.133;
    const edge=.555-.012*i;
    const tone=[dye,flax,light][i];
    const p=linen(l,y,edge),q=linen(r,y,edge);
    const t=linen(l,y+.133,edge-.021),u=linen(r,y+.133,edge-.021);
    const b=linen(l,y+.133,.354),c=linen(r,y+.133,.354);
    const left=linen(l,y,.354),right=linen(r,y,.354);
    face(tone,[p,q,u,t]);
    face(tone,[t,u,c,b]);
    face(tone,[left,p,t,b]);
    face(tone,[q,right,c,u]);
    face(tone,[right,left,b,c]);
    face(i===1?edging:flax,[linen(l+.094,y,edge+.004),linen(l+.16,y,edge+.004),
      linen(l+.16,y+.133,edge-.017),linen(l+.094,y+.133,edge-.017)]);
  }

  // A small tea service to the right. Broad planar facets on the shoulder
  // turn into a bright copper collar, with a darker foot at the shelf.
  function* vessel(x:number,y:number,z:number,profile:[number,number,Finish][],n:number,deep=1){
    const ring=(radius:number,height:number,i:number):Point=>{
      const angle=i*2*Math.PI/n;
      return [x+Math.sin(angle)*radius,y+height,z+Math.cos(angle)*radius*deep];
    };
    for(let j=1;j<profile.length;j++){
      yield;
      const [base,low]=profile[j-1],[rad,high,finish]=profile[j];
      for(let i=0;i<n;i++){
        const p=ring(base,low,i),q=ring(base,low,i+1),r=ring(rad,high,i+1);
        if(rad===0)face(finish,[p,q,r]);
        else face(finish,[p,q,r,ring(rad,high,i)]);
      }
    }
  }
  yield* vessel(w-.48,.8425,.38,[
    [.084,0,copper],[.12,.143,glaze],[.109,.258,glaze],[.061,.312,glaze],
    [.065,.354,gold],[0,.358,walnut],
  ],8);
  yield;
  const handle=(z:number,y:number):Point=>[w-.499,y,z];
  const loop=[
    [handle(.46,1.034),handle(.47,1.073)],
    [handle(.574,1.052),handle(.547,1.077)],
    [handle(.606,1.151),handle(.563,1.139)],
    [handle(.563,1.183),handle(.545,1.157)],
    [handle(.422,1.178),handle(.43,1.153)],
  ];
  const rear=([x,y,z]:Point):Point=>[x+.038,y,z];
  for(let i=1;i<loop.length;i++){
    const [p,q]=loop[i-1],[r,t]=loop[i];
    face(copper,[p,r,t,q]);
    face(copper,[rear(q),rear(t),rear(r),rear(p)]);
    face(gold,[rear(p),rear(r),r,p]);
    face(copper,[q,t,rear(t),rear(q)]);
  }
  for(const v of [-.281,-.013])yield* vessel(w-.47,.8425,v,[
    [.062,0,glaze],[.104,.118,glaze],[.094,.132,gold],[0,.109,walnut],
  ],6);

  // A warm roll, knife scores and a red windfall on a shallow serving
  // board. All three work surfaces have this hand-width clear at the left.
  const x=-1.274,z=a.counter+.254;
  yield* vessel(x,1.035,z,[[.156,0,walnut],[.187,.029,oak],[0,.029,oak]],10,.83);
  yield* vessel(x-.056,1.064,z,[
    [.079,0,crust],[.101,.043,crust],[.078,.093,crust],[0,.126,crumb],
  ],8,1.21);
  yield;
  for(const dz of [-.043,0,.043]){
    // Follow the octagonal top of the loaf, including the two flanks.
    const score=(dx:number,offset:number):Point=>{
      const v=dz-dx*.28+offset;
      const u=Math.abs(dx),q=Math.abs(v)/1.21;
      const radius=Math.max(u,q)+(Math.SQRT2-1)*Math.min(u,q);
      return [x-.056+dx,1.194-.033*radius/.078,z+v];
    };
    for(let i=-2;i<2;i++){
      const l=i*.026,r=l+.026;
      face(crust,[score(l,.005),score(r,.005),score(r,-.005),score(l,-.005)]);
    }
  }
  yield* vessel(x+.09,1.064,z+.012,[
    [.041,0,apple],[.074,.065,apple],[.047,.127,apple],[0,.114,apple],
  ],7);
  yield;
  face(skin,[[x+.09,1.18,z],[x+.128,1.192,z+.012],[x+.142,1.235,z],[x+.108,1.218,z-.013]]);
}
