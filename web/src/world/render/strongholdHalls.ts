import * as THREE from 'three';
import type { GeometryBatcher } from './GrandWorldLandmarks';
import { cutStoneArchGeometry } from './painterly/cutStone';
import type { MasonryBatch } from './painterly/masonry';
import {
  columnAt, pedestalRadius, firstRiser, lastTread, LAKE_PATH, bankTurn, LAKE_AXIS, LAKE_RAIL, LAKE_SPAN_END, LAKE_SPAN_START, LAKE_Y,
  QUAY_HALL, QUAY_RETURNS, QUAY_STEPS, STORM_HALL, STORM_GATE, STORM_STEPS, GATE_TREAD, COURT_Y,
  type Hall,
} from './strongholdSites';

const halfPi = Math.PI / 2;
const sandstone = '#bdaa8f', cream = '#ddcba9', ash = '#7c7480', dark = '#4c4860';
const palettes = {
  quay: { block:'#bfa58c', inlay:'#305664', glass:'#ffbf67', tile:'#485872', trim:'#dfb069' },
  orrery: { block:'#a6b5c8', inlay:'#216e80', glass:'#8edcf3', tile:'#334c67', trim:'#cfaa69' },
  tempest: { block:'#928ba1', inlay:'#4a3d69', glass:'#a996ff', tile:'#373452', trim:'#c09b79' },
};

function paving(s:MasonryBatch, x:number,z:number,y:number,w:number,d:number,stone:string,step=1.85) {
  const count=Math.ceil(d/step), cols=Math.ceil(w/step);
  for(let i=0;i<count;i++){
    const shift=i%2*.5;
    for(let j=0;j<cols+(i%2);j++){
      const a=Math.max(0,j-shift),b=Math.min(cols,j+1-shift);
      s.paver(x+((a+b)/(2*cols)-.5)*w,y-.103,z+((i+.5)/count-.5)*d,
        (b-a)*w/cols,.206,d/count,stone);
    }
  }
}

// Local +Z faces the gate. The same frame registers windows, arcades and
// inlays whether the entrance looks east or south.
function local(batch:GeometryBatcher,x:number,z:number,y:number,yaw:number) {
  const c=Math.cos(yaw),s=Math.sin(yaw), stone=batch.masonry;
  const at=(u:number,v:number):[number,number]=>[x+c*u+s*v,z-s*u+c*v];
  function block(u:number,h:number,v:number,w:number,rise:number,depth:number,
    tint:string,turn=0,roll=0,pitch=0) {
    const [a,b]=at(u,v);
    if(rise<.044 && !pitch && !roll)stone.inlay(a,y+h,b,w,rise,depth,yaw+turn,tint);
    else stone.box(a,y+h,b,w,rise,depth,yaw+turn,tint,false,pitch,roll);
  }
  function wall(u:number,bottom:number,v:number,w:number,h:number,d:number,tint:string,turn=0) {
    const [a,b]=at(u,v);
    stone.wall(a,y+bottom,b,w,h,d,yaw+turn,tint);
  }
  function light(u:number,h:number,v:number,w:number,rise:number,d:number,tint:string,turn=0) {
    const [a,b]=at(u,v);
    stone.pane(a,y+h,b,w,rise,d,yaw+turn,tint);
  }
  function metal(geo:THREE.BufferGeometry,u:number,h:number,v:number,rx=0,ry=0,rz=0) {
    const [a,b]=at(u,v);
    if (rx || rz) { geo.rotateX(rx); geo.rotateZ(rz); }
    batch.add('bronze',geo,a,y+h,b,0,yaw+ry);
    geo.dispose();
  }
  function arch(u:number,h:number,v:number,r:number,band:number,depth:number,turn=0) {
    // Build the ring as one buffer. Retain the actual face sizes and
    // individual stone seeds so the joints wrap around the intrados.
    const ring = cutStoneArchGeometry(r+band/2,band,depth,'round',15);
    const [a,b]=at(u,v);
    batch.add('voussoir',ring,a,y+h,b,0,yaw+turn);
    ring.dispose();
  }
  function doorway(v:number,span:number,r:number,spring:number,t:number,height:number,tint:string) {
    const trim=.50, outer=r+trim;
    for(const side of [-1,1]){
      wall(side*(span+outer)*.5,-.3,v,span-outer,height+.3,t,tint);
      wall(side*(r+trim/2),-.3,v,trim,spring+.3,t+.26,cream);
      block(side*(r+trim/2),spring-.13,v,trim+.14,.26,t+.38,sandstone);
      block(side*(r+trim/2),.23,v,trim+.17,.46,t+.38,ash);
    }
    arch(0,spring,v,r,trim,t+.21);
    const shape=new THREE.Shape();
    const cap=spring+outer+.16;
    shape.moveTo(-outer,spring);
    shape.lineTo(-outer,cap);
    shape.lineTo(outer,cap);
    for(let i=0;i<=15;i++)shape.lineTo(outer*Math.cos(i*Math.PI/15),spring+outer*Math.sin(i*Math.PI/15));
    shape.closePath();
    const fill=new THREE.ExtrudeGeometry(shape,{depth:t,bevelEnabled:false});
    fill.translate(0,0,-t/2);
    const [a,b]=at(0,v);
    batch.add('warmStone',fill,a,y,b,0,yaw);
    fill.dispose();
    if(height>cap+.01)wall(0,cap,v,2*outer,height-cap,t,tint);
  }
  return {at,block,wall,light,metal,arch,doorway};
}

export function buildGreatHall(batch:GeometryBatcher,h:Hall) {
  const s=batch.masonry, yaw=h.east?halfPi:0, palette=palettes[h.id];
  const {at,block,wall,light,metal,arch,doorway}=local(batch,h.x,h.z,h.floor,yaw);
  const {halfD:d,halfW:w,wall:t,height:H,aisles:a}=h;
  const lake=h.id==='orrery';
  const vDoor=d-t/2;
  const rear=-vDoor;
  const sideHeight=lake?4.6:6.35;
  const ribBase=H-(a+.83);
  const pitch=(d-t)*2/h.bays;
  // The runner is inlaid on the flagstones. It reaches through the reveal
  // and ends at the chamber's lit centrepiece.
  block(0,-.37,0,2*w,.45,2*d,ash);
  paving(s,h.x,h.z,h.floor,h.east?2*d:2*w,h.east?2*w:2*d,lake?'#bfcfd9':'#c5b39c',1.53);
  const span=2*d-t;
  for(const side of [-1,1]){
    block(side*1.284,.012,t/2,.102,.023,span,palette.trim);
    block(side*1.413,.008,t/2,.12,.015,span,palette.inlay);
  }
  const pieces=lake?6:10;
  for(let i=0;i<pieces;i++){
    const v=d-(i+.5)*span/pieces;
    block(0,.007,v,2.44,.014,span/pieces-.01,palette.inlay);
    block(0,.016,v,.36,.005,.36,palette.trim,Math.PI/4);
    block(0,.02,v,.24,.004,.24,palette.inlay,Math.PI/4);
  }
  doorway(vDoor,w,h.door,h.spring,t,H,palette.block);
  for(const side of [-1,1]){
    const u=side*(w-t/2);
    const uprights=side*halfPi;
    for(let i=0;i<h.bays;i++){
      const v=columnAt(h,i), width=pitch*.39;
      const a0=1.49, lintel=sideHeight;
      // The recessed panes leave a stone reveal on both sides.
      for(const sign of [-1,1])wall(u,0,v+sign*(pitch+width)/4,(pitch-width)/2,H,t,palette.block,uprights);
      wall(u,0,v,width,a0,t,palette.block,uprights);
      wall(u,lintel,v,width,H-lintel,t,palette.block,uprights);
      light(u,(lintel+a0)/2,v,width,lintel-a0,.055,palette.glass,uprights);
      block(u,(lintel+a0)/2,v,.16,lintel-a0,.077,dark);
      block(u,lintel-1.03,v,.16,.089,width,dark);
      for(const y of [a0,lintel])block(u,y,v,t+.27,.22,width+.31,cream);
      const foot=side*a;
      block(foot,.16,v,1.43,.32,1.43,ash);
      block(foot,.42,v,1.27,.20,1.27,cream);
      block(foot,.58,v,1.17,.12,1.17,palette.trim);
      const [px,pz]=at(foot,v);
      const shaft=new THREE.CylinderGeometry(.406,.493,ribBase-.75,14);
      batch.add('warmStone',shaft,px,h.floor+(ribBase+.52)/2,pz);
      shaft.dispose();
      for(const y of [.72,ribBase-.42])metal(new THREE.CylinderGeometry(.51,.51,.105,14),foot,y,v);
      block(foot,ribBase-.21,v,1.13,.24,1.13,palette.trim);
      block(foot,ribBase-.061,v,1.36,.19,1.36,cream);
      block(side*((w-t+a)*.5),ribBase+.27,v,w-t-a+.33,.56,.83,ash);
      if(i+1<h.bays)arch(foot,ribBase,v+pitch/2,pitch/2-.27,.42,.7,halfPi);
      block(foot,2.59,v+.54,.115,.13,.56,palette.trim);
      metal(new THREE.CylinderGeometry(.13,.22,.145,8),foot,2.45,v+.71);
      metal(new THREE.CylinderGeometry(.22,.13,.145,8),foot,1.90,v+.71);
      light(foot,2.18,v+.71,.28,.43,.28,h.id==='tempest'?'#ffa864':'#ffd07a');
    }
    for (const y of [.49,H-.52])block(u,y,0,t+.36,.21,2*d-.27,cream);
    block(side*a,H-.55,0,.74,.42,2*d-t,palette.inlay);
    block(side*a,H-.78,0,.61,.09,2*d-t,palette.trim);
  }
  for(let i=0;i<h.bays;i++)arch(0,ribBase,columnAt(h,i),a-.26,.59,.72);
  for(let i=0;i<h.bays*3;i++){
    const v=(i+.5-h.bays*1.5)*pitch/3;
    block(0,H-.12,v,2*w,.27,pitch/3,palette.inlay);
    block(0,H-.31,v,2*w,.13,.092,palette.trim);
  }
  const window=lake?1.69:2.81, top=H-1.42;
  for(const side of [-1,1])wall(side*(w+window)/2,0,rear,w-window,H,t,palette.block);
  wall(0,0,rear,window*2,1.52,t,palette.block);
  wall(0,top,rear,window*2,H-top,t,palette.block);
  light(0,(top+1.52)/2,rear,window*2,top-1.52,.11,palette.glass);
  block(0,1.52,rear,window*2+.52,.24,t+.42,cream);
  for(const side of [-1,1]){
    block(side*window,(top+1.52)/2,rear,.27,top-1.52,t+.24,cream);
    block(side*window*.61,(top+1.52)/2,rear,.124,top-1.52,.25,dark);
  }
  const centreY=(top+1.52)/2;
  for(const radius of [.38,.97])metal(new THREE.TorusGeometry(window*radius,.083,6,32),0,centreY,rear+.21);
  for(let i=0;i<8;i++){
    const angle=Math.PI*i/4;
    block(.666*window*Math.cos(angle),centreY+.666*window*Math.sin(angle),rear+.21,
      .60*window,.074,.08,palette.trim,0,angle);
  }
  const [px,pz]=at(0,h.table), r=pedestalRadius(h);
  for(const [height,ratio,rise] of [[.14,1,.28],[.5,.76,.53],[.85,.94,.18],[.98,.85,.073]]){
    const step=new THREE.CylinderGeometry(r*ratio,r*ratio+.03,rise,12);
    batch.add(height>.94?'bronze':'gothicStone',step,px,h.floor+height,pz);
    step.dispose();
  }
  const base=h.table;
  if(lake){
    for(let i=0;i<3;i++)metal(new THREE.TorusGeometry(.88+i*.091,.038,6,32),0,2.06,base,
      Math.PI*(i+1)/5,0,i*.52);
    const moon = new THREE.IcosahedronGeometry(.448,1);
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      metal(new THREE.OctahedronGeometry(i%2?.078:.106),.88*Math.cos(a),2.06+.88*Math.sin(a),base);
    }
    batch.add('orbitalFacet',moon,px,h.floor+2.06,pz);
    moon.dispose();
  } else if(h.id==='quay'){
    metal(new THREE.TorusGeometry(1.03,.055,8,32),0,1.06,base,halfPi);
    for(let i=0;i<8;i++) {
      const angle=i*Math.PI/4;
      block(.56*Math.sin(angle),1.067,base+.56*Math.cos(angle),i%2?.09:.18,.06,.74,
        i%2?cream:palette.inlay,angle);
    }
    metal(new THREE.TorusGeometry(1.08,.07,7,32),0,2.14,base);
    metal(new THREE.TorusGeometry(.88,.036,7,32),0,2.14,base,0,.42);
    for(let i=0;i<16;i++) {
      const a=i*Math.PI/8;
      block(Math.sin(a)*.95,2.14+.95*Math.cos(a),base+.044,.058,i%4?.17:.31,.086,cream,0,-a);
    }
    for(const side of [1,-1]){
      const needle=new THREE.ConeGeometry(.174,.96,4).rotateZ(side*.31+(side<0?Math.PI+.62:0));
      const u=side*-.146,y=2.14+side*.451;
      if(side>0)metal(needle,u,y,base);else{
        const [x,z]=at(u,base);
        batch.add('orbitalFacet',needle,x,h.floor+y,z,0,yaw);
        needle.dispose();
      }
    }
    light(0,2.14,base,.22,.22,.22,palette.glass);
  } else {
    for(const u of [-.8,.8])for(const v of [-.49,.49])
      metal(new THREE.CylinderGeometry(.042,.13,1.86,6),u,1.93,base+v);
    const crystal = new THREE.OctahedronGeometry(.58);
    batch.add('stormFacet',crystal,px,h.floor+2.35,pz,0,.52,0,1,2.08,1);
    for(let i=0;i<3;i++){
      const a=i*Math.PI*2/3;
      const [x,z]=at(.64*Math.cos(a),base+.63*Math.sin(a));
      batch.add('stormFacet',crystal,x,h.floor+1.78,z,0,a,.23*Math.cos(a),.27,.8,.27);
    }
    for(const ring of [-1,1])metal(new THREE.TorusGeometry(.932,.026,5,36),0,2.31,base,halfPi+ring*.51);
    crystal.dispose();
  }
  for(const y of [H-.18,H+.17])block(0,y,0,2*w+.51,.32,2*d+.52,cream);
  if (h.id==='tempest') {
    s.gable(h.x,h.floor+H+.15,h.z,2*w,d,yaw,palette.tile,palette.block);
  } else {
    for (const side of [-1,1]) {
      for (let k=-3;k<=3;k++)block(w*k/3.38,H+.79,side*d,w*.29,.96,.76,palette.block);
      for (let k=-2;k<=2;k++)block(side*w,H+.79,d*k/3.34,.76,.96,d*.29,palette.block);
    }
  }
}

export function buildQuayCourt(batch:GeometryBatcher) {
  const s=batch.masonry;
  const y=QUAY_HALL.floor;
  // Enlarge the quay to support the rear turrets. The tide line is well
  // above the last foundation course, including on the exposed west side.
  s.box(-149.9,y-2.81,10,25.9,4.51,28.28,0,ash);
  for(const side of [-1,1]){
    paving(s,-149.65,10+side*9,y-.017,26.2,10.24,sandstone);
    s.box(-152,y-2.64,10+side*15.92,7.88,5.24,8.98,0,ash);
    s.wall(-139,y-.69,10+side*3.96,4.53,1.42,.51,0,sandstone);
    s.box(-139,y+.82,10+side*3.96,4.61,.18,.63,0,cream);
  }
  const lower=firstRiser(QUAY_STEPS), upper=lastTread(QUAY_STEPS);
  paving(s,(upper-162.77)/2,10,y-.017,upper+162.77,7.76,sandstone);
  paving(s,(lower-136.23)/2,10,GATE_TREAD,-136.23-lower,7.76,sandstone);
  for(let i=0;i<QUAY_STEPS.count;i++){
    const x=QUAY_STEPS.start-i*QUAY_STEPS.depth;
    s.threshold(x,GATE_TREAD+(i+1)*QUAY_STEPS.rise-.34,10,QUAY_STEPS.depth,.68,7.72);
  }
  for(const [x,z,len,height,yaw,depth] of QUAY_RETURNS){
    s.wall(x,y-.28,z,len,height,depth,yaw,'#ab9886');
    s.box(x,y+height-.18,z,len,.27,depth+.33,yaw,cream);
    const n=Math.ceil(len/3);
    for(let i=0;i<n;i++){
      const offset=len*((i+.5)/n-.5);
      s.box(x+Math.cos(yaw)*offset,y+height+.41,z-Math.sin(yaw)*offset,len/(2*n),1,depth+.12,yaw,sandstone);
    }
  }
  buildGreatHall(batch,QUAY_HALL);
}

export function buildStormCourt(batch:GeometryBatcher) {
  const s=batch.masonry;
  const {z,inner,depth,spring}=STORM_GATE;
  const front=local(batch,468,z,COURT_Y,0);
  front.doorway(0,26,inner,spring-COURT_Y,depth,11.55,'#848097');
  front.block(0,11.49,0,52,.41,depth+.52,ash);
  for(let i=-8;i<=8;i++){
    front.block(i*3,12.25,0,1.52,1.23,depth+.13,'#a6959c');
    front.block(i*3,12.92,0,1.66,.20,depth+.35,'#beaea0');
  }
  for(const side of [-1,1]){
    for(const x of [5.58,13.36,20.9]){
      front.wall(side*x,-.68,1.59,1.02,12.05,.75,ash);
      front.block(side*x,.48,1.7,1.39,1.89,1.08,dark);
      front.block(side*x,10.71,1.62,1.46,.47,1.08,cream);
    }
    front.light(side*5.58,4.62,2.16,.45,1.18,.33,'#ffba69');
    for(const y of [3.96,5.28])front.block(side*5.58,y,2.16,.57,.14,.54,'#c28d50');
    paving(s,468+side*19.31,-104.48,COURT_Y,13.38,30.42,'#8e8d9c',2.48);
  }
  const h=STORM_HALL, lower=firstRiser(STORM_STEPS), upper=lastTread(STORM_STEPS);
  paving(s,468,(lower-89.23)/2,COURT_Y,25.24,-89.23-lower,'#bfae9d');
  s.box(468,h.floor-1,-107.86,25.24,1.59,18.65,0,ash);
  for(let i=0;i<STORM_STEPS.count;i++){
    const z=STORM_STEPS.start-i*STORM_STEPS.depth;
    for(let k=-5;k<=5;k++)s.threshold(468+k*2.294,COURT_Y+STORM_STEPS.rise*(i+1)-.56,z,
      2.294,1.12,STORM_STEPS.depth);
  }
  const porch=h.z+h.halfD;
  paving(s,468,(upper+porch)/2,h.floor,25.24,upper-porch,'#b6a497');
  for(const side of [-1,1]){
    const x=h.x+side*12.44;
    const front=lower+.23, back=-100.31;
    s.wall(x,COURT_Y-.35,(front+back)/2,front-back,1.97,.42,halfPi,ash);
    s.box(x,COURT_Y+1.7,(front+back)/2,.48,.18,front-back,0,cream);
    for (const z of [front-.22,back+.23]){
      s.box(x,COURT_Y+1.87,z,.52,.22,.56,0,dark);
      s.pane(x,COURT_Y+2.24,z,.34,.56,.34,0,'#ffbd75');
      s.box(x,COURT_Y+2.58,z,.55,.13,.56,0,ash);
    }
  }
  buildGreatHall(batch,h);
}

export function buildStarBridge(batch:GeometryBatcher) {
  const s=batch.masonry,span=LAKE_SPAN_END-LAKE_SPAN_START;
  const centre=(LAKE_SPAN_START+LAKE_SPAN_END)*.5;
  const y=LAKE_Y;
  s.box(centre,y-.57,LAKE_AXIS,span,.84,4.22,0,'#808695');
  paving(s,centre,LAKE_AXIS,y,span,4.08,'#bcb49f',1.36);
  const path=LAKE_PATH;
  const length=path.near-(LAKE_AXIS-2.04), width=path.x+path.width*.5-LAKE_SPAN_END;
  paving(s,LAKE_SPAN_END+width/2,path.near-length/2,y,width,length,'#bfbeae',1.42);
  s.box(LAKE_SPAN_END+width/2,y-.72,path.near-length/2,width,1.12,length,0,ash);
  for(let i=0;i<path.count;i++){
    const z=path.near+(i+.5)*path.depth, x=bankTurn(z);
    const tread=y+(i+1)*path.rise;
    s.box(x,tread-.74,z,path.width,1.12,path.depth,0,ash);
    for(let j=-1;j<=1;j++) {
      s.paver(x+j*1.36,tread-.102,z,1.36,.204,path.depth,j?'#b9b3a8':'#dfc79a');
    }
    for (const side of [-1,1]) {
      s.inlay(x+side*1.91,tread+.013,z,.15,.028,path.depth,0,'#67838a');
    }
  }
  for(const side of [-1,1]){
    s.inlay(path.x+.03,y+.012,LAKE_AXIS,.46,.022,2.96,side*Math.PI/4,'#598392');
  }
  s.inlay(path.x+.03,y+.026,LAKE_AXIS,1.23,.02,1.23,Math.PI/4,'#b58e55');
  s.inlay(path.x+.03,y+.041,LAKE_AXIS,.74,.015,.74,Math.PI/4,'#426379');
  for(let i=0;i<=5;i++){
    const x=LAKE_SPAN_START+i*span/5;
    s.box(x,y-4.16,LAKE_AXIS,.95,7.45,4.16,0,ash);
    s.box(x,y-1.29,LAKE_AXIS,1.25,.34,4.33,0,cream);
    if(i<5)local(batch,x+span/10,LAKE_AXIS,y,0).arch(0,-3.56,0,span/10-.45,.53,4.11);
  }
  for(const side of [-1,1]){
    const z=LAKE_AXIS+side*LAKE_RAIL;
    s.box(centre,y+.106,z,span,.23,.32,0,ash);
    s.box(centre,y+1.07,z,span,.135,.21,0,cream);
    for(let i=0;i<=20;i++){
      const x=LAKE_SPAN_START+i*span/20;
      s.box(x,y+.56,z,.17,1.04,.17,0,sandstone);
      if(i%4===0){
        s.box(x,y+.63,z,.36,1.29,.36,0,'#748099');
        s.box(x,y+1.28,z,.48,.14,.48,0,cream);
        s.pane(x,y+1.59,z,.28,.5,.28,0,'#b5ffef');
        s.box(x,y+1.88,z,.48,.11,.48,0,ash);
      }
    }
  }
}
