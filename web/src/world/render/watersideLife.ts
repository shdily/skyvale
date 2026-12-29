import { Craft, cream, ink, lamp, oak, teal, trim, vermilion, FABRIC, LAMP, WOOD, type Point } from './marketCraft';
import { BOARD_PITCH, BOARDS, BRIDGE_X, BRIDGE_Z, RAIL_OFFSET, bridgeJointY } from './rainBridge';
import type { HeightAt } from './renderedGround';
import { WATER_LEVEL } from './waterSurface';
import { QUAY_POSTS } from './painterly/quay';
import type { Footprint, PlaceProp } from './villageTrades';

const pi=Math.PI;

// The apprentice hull on trestles in the east is a smaller version of the
// fishing skiffs in the western bay. Local bow faces +Z.
export function fishingBoat(c:Craft,waterline:number,scale:number,dye:string) {
  const steps = assembleFishingBoat(c, waterline, scale, dye);
  while (!steps.next().done) { /* synchronous entry */ }
}

export function* assembleFishingBoat(c:Craft,waterline:number,scale:number,dye:string): Generator<void, void> {
  const p=(x:number,y:number,z:number):Point=>[scale*x,waterline+scale*y,scale*z];
  const beam=(colour:string,a:Point,b:Point,d:number)=>c.beam(colour,a,b,d*scale);
  const rail=(t:number,s:number,u:number):Point=>{
    const bow=Math.max(t,0);
    const w=1.26*(1-.81*t*t-.16*bow)*(1-.32*(1-u));
    return p(s*w,-.57+1.41*u+(.36*t*t+.22*bow)*(.5+.5*u),t*3.99);
  };
  for(let i=0;i<10;i++) {
    yield;
    const a=i*.2-1,b=a+.2;
    for(const s of [-1,1]){
      for(const [lo,hi,colour] of [[0,.43,ink],[.43,.81,dye],[.81,.94,cream],[.94,1,oak]] as const){
        c.panel(colour,WOOD,rail(a,s,lo),rail(b,s,lo),rail(b,s,hi),rail(a,s,hi));
      }
      beam(trim,rail(a,s,1),rail(b,s,1),.098);
      if(i%2===1)beam(oak,rail(a,s,.34),rail(a,s,1),.087);
    }
    c.panel(ink,WOOD,rail(a,-1,0),rail(a,1,0),rail(b,1,0),rail(b,-1,0));
    c.panel(oak,WOOD,rail(a,-1,.48),rail(a,1,.48),rail(b,1,.48),rail(b,-1,.48));
  }
  for(const s of [-1,1]){
    yield;
    c.panel(oak,WOOD,rail(s,-1,0),rail(s,1,0),rail(s,1,1),rail(s,-1,1));
    beam(ink,rail(s,-1,1),rail(s,1,1),.114);
    beam('#ce8851',rail(s*.41,-1,.863),rail(s*.41,1,.863),.241);
    beam(ink,p(0,5.67,.37),rail(s,0,1),.038);
  }
  yield;
  beam(oak,p(0,.022,.37),p(0,6.39,.37),.139);
  beam(oak,p(0,1.56,-2.89),p(0,1.21,.54),.11);
  beam(oak,p(0,5.93,.44),p(0,4.98,-1.49),.12);
  c.jewel(trim,...p(0,6.43,.37),.138*scale);
  c.pennant(vermilion,p(0,6.36,.37),p(0,5.93,.37),p(.06,6.28,-1.03));
  // Sew the panels on a cambered grid, with a warm stripe along the foot.
  for(const s of [-1,1]){
    const at=(u:number,v:number)=>{
      const edge=s<0?2.49*(1-.44*v):2.62*(1-v);
      const top=5.86-(s<0?.84*u:.95);
      const bottom=1.27+.32*u;
      return p(.14+.72*Math.sin(pi*u)*Math.sin(pi*v),bottom+(top-bottom)*v,.32+s*(.198+u*edge));
    };
    for(let j=0;j<8;j++)for(let i=0;i<6;i++) {
      if (i === 0) yield;
      const l=i/6,r=(i+1)/6,a=j/8,b=(j+1)/8;
      const tint = j===0||j===6 ? dye : i%2 ? cream : '#f9eac9';
      // The foresail narrows to a single point at the upper batten.
      c.panel(tint,FABRIC,at(l,a),at(r,a),at(r,b),s>0 && j===7 ? undefined : at(l,b));
    }
    yield;
    for(const u of [0,1])beam(trim,at(u,0),at(u,1),.032);
    beam(oak,at(1,0),rail(s,0,1),.049);
    beam('#de9850',at(0,0),p(0,1.31,.37),.045);
    beam('#de9850',at(0,1),p(0,5.86,.37),.045);
    if(s<0){
      // Paired darts point towards the mast. Draw on both faces.
      for(const face of [-1,1]) {
        const crest=(u:number,v:number):Point=>{
          const q=at(u,v);
          q[0]+=.066*face*scale;
          return q;
        };
        c.panel('#ce6339',FABRIC,crest(.5,.576),crest(.288,.385),crest(.5,.45),crest(.712,.385));
        c.panel(dye,FABRIC,crest(.5,.435),crest(.288,.313),crest(.5,.379),crest(.712,.313));
      }
    }
  }
  // Tied cork floats along the gunwales and a creel just aft of the mast.
  for(const s of [-1,1]){
    for(let j=-2;j<=2;j++){
      yield;
      const t=j*.17;
      const [x,y,z]=rail(t,s,1);
      beam(ink,[x,y,z],[x+.113*s*scale,y-.278*scale,z],.036);
      c.jewel(j%2 ? vermilion : trim,x+.113*s*scale,y-.31*scale,z,.133*scale);
    }
  }
  yield;
  c.taper('#ac5c34',...p(0,.573,-.684),scale*.416,.818*scale,WOOD);
  for(let j=0;j<3;j++)c.column(ink,...p(0,.22+j*.322,-.684),scale*(.435-.052*j),.067*scale);
  c.jewel(lamp,...p(.036,1.654,3.67),.182*scale,.308*scale,.182*scale,LAMP);
  beam(oak,p(0,1.267,3.67),p(0,1.685,3.67),.089);
}

// A low arc of veined pads and two layers of folded petals.
function waterLily(c:Craft,x:number,z:number,r:number,angle:number,bloom:boolean) {
  r=bloom ? Math.max(.36,r) : r;
  const at=(a:number,v:number,h:number):Point=>[x+r*Math.cos(a)*v,h,z+r*Math.sin(a)*v];
  const n=c.compact?8:13;
  for(let i=0;i<n;i++){
    const a=angle+5.92*i/n,b=angle+5.92*(i+1)/n;
    c.panel(i%3 ? '#418a69' : '#589c66',0,[x,.065,z],at(a,1,.104+.03*Math.sin(4*a)),at(b,1,.104+.03*Math.sin(4*b)));
  }
  if(!bloom)return;
  const count=c.compact?6:9;
  for(let i=0;i<count;i++) {
    const a=i*pi*2/count+angle;
    for(const k of [0,1]){
      const b=a+k*.31,t=.74-.22*k,v=.101+.082*k+.038*Math.cos(angle);
      const tip=at(b,t,.128+v+.021*Math.sin(i*3));
      for(const s of [-1,1]) {
        const tone=s===1 ? k?'#ffe8c6':'#ff91b9' : k?'#fff5e5':'#ffc9dc';
        const side=at(b+s*.416,t*.683,.12+v*.471);
        const outer=at(b+s*.258,t*.927,.126+v*.749);
        const fold=at(b,t*.651,.112+v*.307);
        c.panel(tone,0,[x,.082,z],side,outer,fold);
        c.panel(tone,0,fold,outer,tip);
      }
    }
  }
  c.jewel(trim,x,.189,z,.073,.086,.073,LAMP);
}

function* swan(c:Craft,x:number,z:number,size:number,turn:number) {
  const point=(u:number,y:number,v:number):Point=>[x+u*size,y*size,z+v*size];
  const feather='#fff9e0',frost='#f0f0ff';
  const oval=(u:number,y:number,v:number,w:number,h:number,d:number)=>{
    const at=(a:number,b:number)=>point(u+w*Math.sin(a)*Math.cos(b),y+h*Math.sin(b),v+d*Math.cos(a)*Math.cos(b));
    const loops=c.compact?8:14;
    for(let i=0;i<loops;i++) {
      const a=i*2*pi/loops,b=(i+1)*2*pi/loops;
      for(let j=-3;j<3;j++){
        const lo=j*pi/6,hi=lo+pi/6;
        if(j===-3)c.panel(frost,0,at(a,lo),at(a,hi),at(b,hi));
        else if(j===2)c.panel(feather,0,at(a,lo),at(a,hi),at(b,lo));
        else c.panel(j>=0?feather:frost,0,at(a,lo),at(a,hi),at(b,hi),at(b,lo));
      }
    }
  };
  yield;
  oval(0,.201,0,1.068,.453,.503);
  for(const side of [-1,1]){
    yield;
    for(let i=0;i<8;i++){
      const u=.71-.119*i,v=side*(.282+.214*Math.sin(i*.39)),h=.63+.21*Math.sin(i*.43);
      const heel=point(u,.31,v),tip=point(u-.741,h+.02,v*.764);
      const arch=point(u-.35,h-.043,v),edge=point(u-.297,.23,v*1.084);
      c.panel(i%2 ? '#fff0d3' : feather,0,heel,edge,tip,arch);
      c.panel(feather,0,tip,point(u-.52,.416,0),arch);
      c.panel(frost,0,heel,arch,point(u-.52,.416,0));
    }
  }
  yield;
  c.panel(feather,0,point(-.32,.23,-.32),point(-1.36,.71,0),point(-.32,.23,.32));
  // Taper the neck along its S curve so the neck and head remain one silhouette.
  const neck=[[.59,.37,.24],[.728,.7,.184],[.68,.94,.127],[.52,1.267,.109],[.551,1.5,.113],[.735,1.612,.168]];
  for(let i=1;i<neck.length;i++){
    const at=(j:number,k:number)=>{
      const [u,y,r]=neck[j],a=k*pi/3;
      return point(u+r*Math.cos(a),y,turn*y*.105+r*Math.sin(a));
    };
    for(let j=0;j<6;j++)c.panel(feather,0,at(i-1,j),at(i-1,j+1),at(i,j+1),at(i,j));
  }
  const v=turn*.17;
  yield;
  oval(.777,1.593,v,.27,.182,.198);
  c.jewel('#ff9447',...point(1.092,1.524,v),.248*size,.081*size,.101*size);
  c.jewel(ink,...point(1.01,1.59,v),.075*size,.066*size,.105*size);
  for(const side of [-1,1])c.jewel(ink,...point(.926,1.627,v+.14*side),.046*size);
  for(const r of [1.25,1.72]){
    yield;
    const edge=(a:number,t:number)=>point(t*Math.cos(a)*1.186,.081,t*Math.sin(a)*.681);
    for(let i=0;i<18;i++){
      const a=i*pi/9;
      if(Math.sin(i*1.4+r)>.53)continue;
      c.panel('#96e4de',0,edge(a,r),edge(a+.287,r),edge(a+.287,r+.017),edge(a,r+.017));
    }
  }
}

function* hangingVines(c:Craft) {
  for(const s of [-1,1])for(let j=2;j<BOARDS-1;j++){
    if(j%7===0 || (c.compact && j%2))continue;
    yield;
    const x=(j-BOARDS/2)*BOARD_PITCH,z=s*(RAIL_OFFSET+.258);
    const y=bridgeJointY(j)-.118;
    let prev:Point=[x,y,z-.134*s];
    const length=.508+.967*Math.cos(j*.24)**2;
    for(let i=0;i<6;i++){
      const p:Point=[x+.114*Math.sin(j+i*.68),y-length*(i+1)/6,z+.105*s];
      c.beam('#577d4b',prev,p,.028,0);
      for(const d of [-1,1]){
        const [u,h,v]=p;
        c.panel((i+j)%3 ? '#679c47' : '#b4ce5f',0,p,[u+d*.256,h+.083,v+.079*s],[u+d*.109,h-.11,v+.131*s]);
      }
      prev=p;
    }
    if(j%3===0) {
      for(let i=0;i<4;i++)c.jewel(i%2 ? '#cea4ef' : '#aa91dc',prev[0]+.08*Math.sin(i*2),prev[1]-i*.117,prev[2],.13-i*.022,.119,.108);
    }
  }
}

/** Water objects are entirely off walking surfaces. The spars also have
 * clearance volumes so a glider cannot land on an empty sail. */
export function watersideLife(place:PlaceProp,ground:HeightAt,compact:boolean,obstacles:Footprint[]) {
  const steps = assembleWatersideLife(place, ground, compact, obstacles);
  while (!steps.next().done) { /* synchronous entry */ }
}

export function* assembleWatersideLife(place:PlaceProp,ground:HeightAt,compact:boolean,obstacles:Footprint[]): Generator<void, void> {
  for(const [index,[x,z,scale,yaw]] of [[-113,1.56,1.23,.019],[-91.22,-8.27,.827,-.144]].entries()) {
    yield;
    const boat=new Craft(compact);
    yield* assembleFishingBoat(boat,0,scale,index?vermilion:teal);
    // The line ends remain inside the oak piles throughout the small tidal roll.
    for(const s of [-1,1]){
      yield;
      const dx=(index ? -94.24 : QUAY_POSTS.first-(s===1?5:6)*QUAY_POSTS.stride)-x;
      const dz=(index ? -9+s*5 : QUAY_POSTS.axis-2.58)-z;
      const reach=dx*Math.cos(yaw)-dz*Math.sin(yaw),run=dz*Math.cos(yaw)+dx*Math.sin(yaw);
      const tied:Point=index ? [-.615*scale,1.161*scale,2.96*s*scale] : [s*.289*scale,1.28*scale,3.58*scale];
      const line=(t:number):Point=>[
        tied[0]*(1-t)+reach*t,tied[1]*(1-t)+.863*t-.41*Math.sin(pi*t),tied[2]*(1-t)+run*t,
      ];
      for(let j=0;j<7;j++)boat.beam('#deae77',line(j/7),line((j+1)/7),.043);
      boat.jewel(trim,...tied,.085);
    }
    yield;
    const part=place(index?'收网渔船':'晨汐帆船',boat,x,WATER_LEVEL,z);
    const m=part.mesh;
    m.rotation.y=yaw;
    part.animate=time=>{
      const a=time*.83+x*.052+z*.174;
      m.position.y=WATER_LEVEL+.047*Math.sin(a);
      m.rotation.z=.027*Math.sin(a+.876);
      m.rotation.x=.012*Math.sin(time*1.03+.711);
    };
    const halfX=1.61*scale,halfZ=4.1*scale;
    obstacles.push({x,z,radius:Math.hypot(halfX,halfZ),top:WATER_LEVEL+6.776*scale,footing:{halfX,halfZ}});
  }
  const blooms=new Craft(compact);
  for(const [i,[x,z]] of [[215,-47.4],[233,-48.6],[204,-54.3],[238,-53.6],[217,-49.5],[210,-53.8]].entries()){
    for(let j=0;j<(compact?10:17);j++){
      yield;
      const t=j*2.4+i*1.54,r=.82*Math.sqrt(j);
      const u=x+1.31*r*Math.cos(t),v=z+.66*r*Math.sin(t);
      if(ground(u,v)>WATER_LEVEL-.28)continue;
      waterLily(blooms,u-224,v+50,.352+.141*Math.sin(i+2*j),t,j%4===0);
    }
  }
  yield;
  place('镜湖睡莲',blooms,224,WATER_LEVEL,-50);
  yield;
  const birds=new Craft(compact);
  yield* swan(birds,0,0,1,1);
  yield* swan(birds,-2.93,-1.49,.89,-1);
  yield;
  const pair=place('镜湖天鹅',birds,222,WATER_LEVEL,-54.34);
  pair.animate=time=>{
    const phase=time*.097;
    const p=pair.mesh;
    p.position.set(222+6.1*Math.sin(phase),WATER_LEVEL+.044*Math.sin(time*.94),-57.45+3.11*Math.cos(phase));
    p.rotation.y=Math.atan2(3.11*Math.sin(phase),6.1*Math.cos(phase));
  };

  yield;
  const vines=new Craft(compact);
  yield* hangingVines(vines);
  yield;
  place('白汀藤桥',vines,BRIDGE_X,0,BRIDGE_Z);
}
