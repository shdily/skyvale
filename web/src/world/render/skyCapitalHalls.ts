import * as THREE from 'three';
import { SKY_PLOTS, skyIsland, type SkyPlot } from '../graph/skyCapital';
import { Craft, LAMP, STONE, WOOD, marketPaint, type Point } from './marketCraft';
import {
  brass, cupola, ends, gold, greatBell, ivory, lantern, lozenge, marble, mould, night, opal,
  panel, pier, roof, shadow, spire, streamers, sun, tau, translate, turn, type Frame, type Glaze,
} from './skyHallCraft';

const azure:Glaze={main:'#2860ac',shade:'#202f68',edge:'#45a2c3',silk:'#bc3158',glass:'#61b9da'};
const jade:Glaze={main:'#168979',shade:'#135059',edge:'#46bcaa',silk:'#0c606c',glass:'#83dec3'};
const orchid:Glaze={main:'#754a98',shade:'#342c64',edge:'#bd77ae',silk:'#b42355',glass:'#f09d87'};
const apricot:Glaze={main:'#d05731',shade:'#953036',edge:'#ec9859',silk:'#117b73',glass:'#f7ad53'};
const ink='#142841',wine='#712d45';
const schemes:Record<string,Glaze>={
  palace:azure, northHall:jade, southHall:orchid, relayGate:azure, jadeHall:jade,
  gardenCourt:orchid, belfry:azure, orchardHouse:apricot,
};

// Each storey is specified in metres; each radius is a fraction of its plot.
// The second roof on the music hall has fewer, wider petals than the archive.
interface Floor {
  sides:number;
  wall:number;
  eave:number;
  start:number;
  spring:number;
  cap:number;
  bell?:boolean;
}
interface Design { floors:Floor[]; drum:number; crown:number; }
const designs:Record<string,Design>={
  palace:{floors:[
    {sides:8,wall:.735,eave:.954,start:1.01,spring:7.72,cap:10.67},
    {sides:8,wall:.493,eave:.657,start:10.67,spring:15.33,cap:17.97},
    {sides:12,wall:.345,eave:.469,start:17.97,spring:21.51,cap:23.5},
  ],drum:.339,crown:29.75},
  northHall:{floors:[
    {sides:8,wall:.735,eave:.95,start:.658,spring:5.03,cap:6.67},
    {sides:8,wall:.494,eave:.685,start:6.67,spring:9.65,cap:10.76},
  ],drum:.398,crown:12.22},
  southHall:{floors:[
    {sides:6,wall:.728,eave:.948,start:.658,spring:5.04,cap:7.21},
    {sides:6,wall:.483,eave:.671,start:7.21,spring:9.74,cap:10.83},
  ],drum:.344,crown:12.45},
  relayGate:{floors:[
    {sides:6,wall:.719,eave:.945,start:.519,spring:4.836,cap:5.948},
  ],drum:.398,crown:6.922},
  jadeHall:{floors:[
    {sides:8,wall:.739,eave:.95,start:.676,spring:5.16,cap:6.789},
    {sides:8,wall:.512,eave:.738,start:6.789,spring:9.83,cap:11.13},
  ],drum:.491,crown:13.255},
  gardenCourt:{floors:[
    {sides:8,wall:.743,eave:.949,start:.572,spring:4.973,cap:6.015},
  ],drum:.618,crown:8.81},
  belfry:{floors:[
    {sides:8,wall:.758,eave:.957,start:.827,spring:5.46,cap:7.37},
    {sides:8,wall:.536,eave:.765,start:7.37,spring:14.283,cap:16.59,bell:true},
  ],drum:.45,crown:19.548},
  orchardHouse:{floors:[
    {sides:6,wall:.719,eave:.945,start:.546,spring:4.756,cap:6.76},
  ],drum:.36,crown:7.821},
};

function frame(plot:SkyPlot):Frame {
  const island=skyIsland(plot.island);
  const yaw=Math.atan2(island.x-plot.x,island.z-plot.z);
  return turn((x,y,z)=>[plot.x+x,plot.y+y,plot.z+z],yaw);
}

// A low, circular stone curb follows the collision surface. The stairs
// are cut into its crown, all the way back to the closed double doors.
function* foundation(c:Craft,root:Frame,plot:SkyPlot,floor:Floor) {
  const r=plot.radius,y=floor.start,base=y*.368;
  const n=floor.sides*(c.compact?3:5);
  const width=r*.302,d=Math.cos(Math.PI/floor.sides)*floor.wall*r;
  mould(c,root,n,r*.997,0,[
    [r*.997,base*.637,shadow,STONE],[r*.981,base,ivory,STONE],
    [0,base,marble,STONE],
  ]);
  yield;
  const edge:Frame=(x,y,z)=>root(x,y,Math.min(d,z));
  mould(c,edge,n,r*.876,base,[
    [r*.858,y*.729,night,WOOD],
    [r*.872,y*.791,gold],[r*.843,y,ivory,STONE],[0,y,marble,STONE],
  ]);
  yield;
  const steps=r>7?5:3;
  for(let i=0;i<steps;i++){
    const v=i/steps,depth=(.949*r-d)*(1-v);
    const z=d+depth*.5,top=base+(y-base)*(i+1)/steps;
    const w=width*(.973-v*.14);
    const p=(s:number,a:number,t:number):Point=>root(s*w,t,d+depth*a);
    const foot=top-(y-base)/steps;
    c.panel(marble,STONE,p(-1,1,foot),p(1,1,foot),p(1,1,top),p(-1,1,top));
    c.panel(ivory,STONE,p(-1,1,top),p(1,1,top),p(1,0,top),p(-1,0,top));
    for(const s of ends) {
      c.panel(ink,STONE,p(s,1,foot),p(s,1,top),p(s,0,top),p(s,0,foot));
      c.box(gold,...root(s*w*.865,top+.009,z),.052,.025,depth,0,0,yawOf(root));
    }
  }
  yield;
}

function yawOf(at:Frame) {
  const a=at(0,0,0),b=at(0,0,1);
  return Math.atan2(b[0]-a[0],b[2]-a[2]);
}

function doors(c:Craft,at:Frame,paint:Glaze,r:number,y:number,t:number) {
  const h=t-y;
  for(const s of ends) {
    panel(c,at,paint.shade,WOOD,s*.007,s*r,y,t,.117);
    for(const h0 of [.09,.529]){
      const low=y+h*h0,high=y+h*(h0+.36);
      panel(c,at,brass,0,r*.116*s,r*.887*s,low,high,.136);
      panel(c,at,paint.main,WOOD,r*.177*s,r*.83*s,low+.075,high-.075,.153);
      const cy=(low+high)*.5;
      lozenge(c,at,r*.5*s,cy,.173,r*.228,h*.139,gold);
      lozenge(c,at,r*.5*s,cy,.192,r*.138,h*.093,paint.edge);
    }
    for(const v of [.044,.488,.961]) {
      const q=y+v*h;
      c.panel(ink,WOOD,at(s*r,q-.068,.177),at(s*r,q+.068,.177),
        at(s*.344*r,q+.038,.177),at(s*.344*r,q-.038,.177));
      if(!c.compact)c.jewel(gold,...at(s*.721*r,q,.184),.058);
    }
    const u=s*r*.152,v=y+.488*h;
    lozenge(c,at,u,v,.187,r*.142,r*.244,brass);
    c.puff(sun,...at(u,v,.215),.085,.105,.085);
  }
  panel(c,at,ink,WOOD,-.031,.031,y,t,.166);
}

function windowLight(c:Craft,at:Frame,paint:Glaze,r:number,y:number,t:number,warm:boolean) {
  const h=t-y;
  // Deep blue glass at the sides, warm lit panels on the processional axis.
  panel(c,at,warm?'#ffb559':paint.shade,warm?LAMP:0,-r,r,y,t,.047);
  for(const s of ends){
    panel(c,at,warm?'#ffe6a3':paint.glass,0,s*r*.133,s*r*.833,y+.085,t-.071,.066);
    const p=(u:number,v:number)=>at(u*r*s,y+h*v,.087);
    c.panel(night,WOOD,p(.06,.272),p(.86,.624),p(.86,.688),p(.06,.344));
    c.panel(gold,0,p(.06,.806),p(.86,.554),p(.86,.604),p(.06,.868));
    if(!c.compact)panel(c,at,brass,0,s*r*.861,s*r*.928,y,t,.102);
  }
  panel(c,at,night,WOOD,-.054,.054,y,t,.111);
  lozenge(c,at,0,y+h*.32,.136,r*.299,h*.167,gold);
  lozenge(c,at,0,y+h*.32,.154,r*.194,h*.105,warm?paint.shade:opal,warm?0:LAMP);
}

// Stone archivolts step out from the plaster. The bevels turn inward again
// to meet the glass so they have depth from under the portico as well.
function arch(c:Craft,at:Frame,paint:Glaze,w:number,bottom:number,top:number,door:boolean,warm:boolean) {
  const y=door?bottom+.012:bottom+.157*(top-bottom);
  const radius=w*(door?.671:.568),outside=radius*1.263;
  const rise=Math.min((top-y)*.317,radius*1.237);
  const shoulder=top-(door?.36:.389)-rise;
  const depth=door?.117:.047;
  if(door)doors(c,at,paint,radius,y,shoulder);
  else windowLight(c,at,paint,radius,y,shoulder,warm);
  const p=(u:number,v:number,d:number)=>at(radius*u,y+v,d);
  for(const s of ends) {
    c.panel(shadow,STONE,at(s*outside,y,0),at(s*outside,shoulder,0),
      at(s*outside,shoulder,.233),at(s*outside,y,.233));
    panel(c,at,ivory,STONE,s*radius,s*outside,y,shoulder,.233);
    panel(c,at,brass,0,s*radius,s*radius*1.067,y,shoulder,.252);
    c.panel(night,WOOD,at(s*radius,y,depth),at(s*radius,shoulder,depth),
      at(s*radius,shoulder,.233),at(s*radius,y,.233));
    const v=shoulder-y;
    c.panel(gold,0,p(1.378*s,v,.266),p(1.332*s,v-.128,.266),p(.918*s,v-.128,.266),p(.918*s,v,.266));
    if(!c.compact)panel(c,at,marble,STONE,s*radius*.985,s*outside*1.071,y,y+.199,.256);
  }
  const v=(radius:number,i:number,d:number):Point=>{
    const a=i*Math.PI/segments;
    return at(Math.cos(a)*radius,shoulder+Math.sin(a)*rise*radius/outside,d);
  };
  const segments=c.compact?8:12;
  const centre=at(0,shoulder,depth);
  for(let i=0;i<segments;i++){
    const j=i+1;
    const hue=i===segments/2||j===segments/2?gold:i%2===0?ivory:marble;
    c.panel(hue,STONE,v(outside,i,.233),v(outside,j,.233),v(radius,j,.233),v(radius,i,.233));
    c.panel(shadow,STONE,v(outside,i,0),v(outside,j,0),v(outside,j,.233),v(outside,i,.233));
    c.panel(night,WOOD,v(radius,i,depth),v(radius,j,depth),v(radius,j,.233),v(radius,i,.233));
    c.panel(i%2===0?paint.glass:warm?'#f59b38':paint.main,warm?LAMP:0,v(radius,i,depth),v(radius,j,depth),centre);
    if(i%2===0&&i>0)c.panel(ink,WOOD,v(radius,i,depth+.022),v(radius,i+.158,depth+.022),at(0,shoulder,depth+.022));
  }
  const bar=(u:number,v:number,d:number)=>at(u*radius,shoulder+v,d);
  panel(c,at,night,WOOD,-radius,radius,shoulder-.062,shoulder+.062,.126);
  c.panel(gold,0,bar(-.201,0,.256),bar(0,.23,.256),bar(.201,0,.256),bar(0,-.23,.256));
  lozenge(c,at,0,shoulder,.277,radius*.132,.15,opal,LAMP);
  if(!door) {
    c.box(night,...at(0,y-.038,.111),outside*2.118,.154,.397,WOOD,0,yawOf(at));
    panel(c,at,gold,0,-outside,outside,y-.065,y+.021,.328);
  }
}

function rail(c:Craft,at:Frame,w:number,y:number,hue:string) {
  for(const level of [y+.156,y+.826]){
    c.beam(level>y+.5?gold:brass,at(-w,level,0),at(w,level,0),.093,0);
  }
  for(let i=0;i<4;i++){
    const u=-w+2*w*i/4;
    c.column(ink,...at(u,y+.476,0),.058,.947,WOOD);
    if(!c.compact)c.jewel(hue,...at(u,y+.955,0),.115,.173,.115);
    const p=(v:number,b:number)=>at(u+v*w*.5,y+b,.048);
    c.panel(hue,0,p(.054,.49),p(.5,.85),p(.944,.49),p(.5,.134));
    c.panel(ink,WOOD,p(.256,.49),p(.5,.714),p(.744,.49),p(.5,.268));
  }
}


// Spreading wing relief over each main door. The raised inner vanes catch
// the setting sun from both the bridges and the central plaza.
function crest(c:Craft,at:Frame,r:number,paint:Glaze) {
  const k=c.compact?3:5;
  for(const s of ends){
    const p=(u:number,v:number,d:number)=>at(r*u*s,r*v,r*d);
    for(let j=0;j<k;j++) {
      const u=j/(k-1),reach=4.58-u*2.89,level=1.266-u*1.963;
      const root=p(.679,.133-u*.602,.04);
      const joint=p(reach*.725,level*.459+.217,.073);
      const tip=p(reach,level,.022);
      const rib=p(reach*.671,level*.456-.058,.237);
      c.panel(sun,0,root,joint,rib);
      c.panel(gold,0,joint,tip,rib);
      c.panel(brass,0,p(.617,-.196-u*.627,0),root,rib,p(reach*.719,level*.449-.207,.093));
      c.panel(gold,0,p(reach*.719,level*.449-.207,.093),rib,tip);
    }
  }
  const petals=c.compact?8:12;
  const p=(i:number,w:number,d:number)=>at(r*w*Math.sin(tau*i/petals),r*w*Math.cos(tau*i/petals),d*r);
  for(let i=0;i<petals;i++){
    c.panel(paint.shade,WOOD,p(i,1.09,.18),p(i+1,1.09,.18),p(0,0,.214));
    c.panel(i%2?gold:ivory,0,p(i,.944,.212),p(i+.5,.577,.3),p(i,.28,.326),p(i-.5,.577,.3));
  }
  c.puff(opal,...at(0,0,r*.38),r*.418,r*.471,r*.286,LAMP);
}

function planter(c:Craft,face:Frame,w:number,y:number,fruit:boolean) {
  const at=translate(face,0,y,.246);
  c.box(ink,...at(0,-.114,0),w*1.328,.273,.417,WOOD,0,yawOf(at));
  panel(c,at,gold,0,-w*.655,w*.655,-.096,-.051,.227);
  for(let j=-2;j<=2;j++){
    const u=j*.243*w,h=.152+.137*Math.sin(j*3.59);
    const p=(x:number,v:number,d:number)=>at(u+x,v,.193+d);
    for(const s of ends) {
      c.panel(j%2?'#279f72':'#568b46',0,p(0,-.018,0),p(s*.062,h*.5+.123,.067),
        p(s*.264,h+.145,.021),p(s*.202,h*.5+.004,.04));
      if(!c.compact)c.panel('#4cb794',0,p(0,.092,0),p(.139*s,-.249,.102),
        p(.138*s,-.421,.142),p(.035*s,-.289,.096));
    }
    if(fruit)c.puff(j%2?'#fd9048':'#ffd057',...p(0,h,.131),.126,.149,.126);
    else for(const s of ends){
      c.panel(j%2?'#d75085':'#ffa1bd',0,p(0,h-.067,.123),p(s*.131,h,.151),p(s*.162,h+.204,.172),p(0,h+.087,.135));
      c.panel('#ffbc68',LAMP,p(0,h+.123,.177),p(s*.061,h+.031,.177),p(0,h-.047,.178));
    }
  }
}

// A leafy fruit finial on the orchard and a pink lotus over the garden
// distinguish the two one-storey roofs even from the neighbouring bridges.
function blossom(c:Craft,root:Frame,y:number,h:number,fruit:boolean) {
  c.puff(fruit?'#ff9846':opal,...root(0,y+h*.437,0),h*.409,h*.456,h*.409,LAMP);
  for(let i=0;i<8;i++){
    const at=turn(root,i*tau/8);
    const p=(u:number,v:number,d:number)=>at(u*h,y+v*h,d*h);
    const tip=p(0,i%2===0?.545:.76,i%2===0?.859:.599);
    for(const s of ends){
      const hue=fruit?'#36a97d':i%2?wine:'#dd6ba1';
      const side=p(.198*s,.134,.412),rib=p(0,.168,.507);
      c.panel(hue,0,p(0,-.123,.125),side,rib);
      c.panel(hue,0,rib,side,tip);
    }
  }
  mould(c,root,8,.117,y+h*.741,[[.077,y+h*.936,brass],[0,y+h,gold]]);
}

function* storey(c:Craft,root:Frame,plot:SkyPlot,i:number) {
  const {floors,drum}=designs[plot.id],paint=schemes[plot.id];
  const section=floors[i];
  const {sides:n,start:y,spring:t,cap,bell}=section;
  const r=plot.radius,wall=r*section.wall,outer=r*section.eave;
  const w=wall*Math.sin(Math.PI/n),d=wall*Math.cos(Math.PI/n);
  const pierRadius=Math.max(.105,Math.min(.368,w*.141));
  const grand=plot.id==='palace',jade=plot.id==='jadeHall',house=plot.id==='orchardHouse';
  const aperture=i+1<floors.length?floors[i+1].wall:drum;
  if(i>0) {
    mould(c,root,n,wall*.851,y-.335,[
      [wall*1.273,y-.131,ink,WOOD],
      [wall*1.27,y+.067,brass],[wall*1.236,y+.198,ivory,STONE],[0,y+.198,marble,STONE],
    ]);
    yield;
  }
  if(bell){
    yield* greatBell(c,root,y+.62,t-.321,wall*.584);
    mould(c,root,n,wall*1.044,t-.354,[[0,t-.354,ink,WOOD]]);
    yield;
  }
  for(let j=0;j<n;j++) {
    const direction=j*tau/n;
    const face=turn(root,direction,d);
    const main=j===0&&i===0;
    if(!bell){
      panel(c,face,house?'#ffe0a1':ivory,STONE,-w,w,y,t,.001);
      if(!main){
        panel(c,face,paint.shade,WOOD,-w,w,y+.028,y+.311,.025);
        panel(c,face,gold,0,-w,w,y+.263,y+.317,.045);
      }
      const warm=main||house||(i===0?j%3===1:j%3===0);
      arch(c,face,paint,w,y,t,main,warm);
      if(main)crest(c,translate(face,0,t-.847,.334),w*.201,paint);
      if((house||plot.id==='gardenCourt')&&!main)planter(c,face,w,y+.157*(t-y),house);
    } else {
      rail(c,translate(face,0,0,.122),w,y+.201,paint.edge);
      const up=translate(face,0,t-.209,0);
      c.beam(ink,up(-w,0,0),up(w,0,0),.3);
    }
    yield;
    const pillar=translate(face,-w,0,.113);
    pier(c,pillar,pierRadius,y,t,w,n,house?wine:jade?paint.shade:night);
    if((main||grand&&i===1&&j%2===0)&&!bell) {
      for(const side of ends){
        const hanger=translate(face,w*.818*side,t-.165,pierRadius+.364);
        if(i===0&&r>7)streamers(c,hanger,.677,paint.silk);
        else lantern(c,hanger,.153,'#ffb049');
      }
    }
    if(!bell&&i===0&&(grand||jade||plot.id==='southHall')&&j%2===1){
      streamers(c,translate(face,-w,t-.42,pierRadius+.24),grand?.662:.449,paint.silk);
    }
    if(!bell&&grand&&i===1)rail(c,translate(face,0,0,.635),w,y+.186,brass);
    yield;
  }
  // A chorus of fine dentils and a contrasting shadow line remain visible
  // below the roof in a ground-level view.
  mould(c,root,n,wall*1.034,t-.361,[
    [wall*1.081,t-.341,marble,STONE],[wall*1.116,t-.271,gold],
    [wall*1.154,t-.207,paint.shade,WOOD],[wall*1.14,t+.047,brass],
  ]);
  yield;
  yield* roof(c,root,paint,n,outer,r*aperture*.898,t,cap-t,i===0||!!bell);
}

function* turret(c:Craft,at:Frame,paint:Glaze) {
  // Four single-storey lanterns emerge from the main palace's tiled skirt.
  mould(c,at,8,1.05,7.74,[
    [1.05,9.534,ivory,STONE],[1.227,9.672,brass],[1.217,9.808,sun],
    [.93,9.914,paint.shade,WOOD],[.93,11.897,'#f8ac51',LAMP],
    [1.239,11.996,brass],[1.387,12.153,gold],[1.366,12.363,paint.shade,WOOD],
  ]);
  yield;
  for(let j=0;j<8;j++){
    const f=turn(at,j*tau/8-Math.PI/8,.957);
    c.column(ink,...f(0,10.91,0),.106,2.239,WOOD);
    c.jewel(sun,...f(0,11.766,0),.155,.224,.155);
  }
  yield* cupola(c,at,paint,8,1.276,12.353,1.761);
  mould(c,at,8,.19,14.064,[[.218,14.283,gold],[0,14.984,sun]]);
}

function* buildPlot(c:Craft,plot:SkyPlot) {
  const root=frame(plot),paint=schemes[plot.id];
  const {floors,drum,crown}=designs[plot.id];
  const last=floors[floors.length-1];
  yield* foundation(c,root,plot,floors[0]);
  for(let i=0;i<floors.length;i++)yield* storey(c,root,plot,i);
  if(plot.id==='palace'){
    for(let j=0;j<4;j++)yield* turret(c,turn(root,(j+.5)*Math.PI/2,plot.radius*.759),jade);
  }
  yield* cupola(c,root,paint,last.sides,plot.radius*drum,last.cap,crown-last.cap);
  if(plot.id==='orchardHouse'||plot.id==='gardenCourt')blossom(c,root,crown,plot.height-crown,plot.id==='orchardHouse');
  else spire(c,root,crown,plot.height-crown,plot.id==='palace'||plot.id==='belfry');
  yield;
}

export interface SkyCapitalHalls {
  group:THREE.Group;
  dispose():void;
}

// One pre-existing material program and one independently culled mesh per
// inhabited island. The tree sanctuary has no masonry. Returning early
// releases completed meshes and the material, even mid-geometry copy.
export function* assembleSkyCapitalHalls(compact:boolean):Generator<void,SkyCapitalHalls> {
  const group=new THREE.Group();
  group.name='天阙 · 云上宫苑';
  const paint=marketPaint();
  const owned:THREE.BufferGeometry[]=[];
  let handedOff=false,disposed=false;
  function dispose(){
    if(disposed)return;
    disposed=true;
    for(const g of owned)g.dispose();
    owned.length=0;
    paint.dispose();
    group.clear();
  }
  try {
    yield;
    for(const id of new Set(SKY_PLOTS.map(p=>p.island))){
      const craft=new Craft(compact);
      for(const plot of SKY_PLOTS)if(plot.island===id)yield* buildPlot(craft,plot);
      const geometry=yield* craft.finishSteps();
      owned.push(geometry);
      geometry.boundingSphere!.radius+=.6;
      const mesh=new THREE.Mesh(geometry,paint);
      mesh.name=skyIsland(id).name+' · 云阙';
      mesh.userData.skyIsland=id;
      mesh.receiveShadow=mesh.castShadow=true;
      group.add(mesh);
      yield;
    }
    handedOff=true;
    return {group,dispose};
  } finally {
    if(!handedOff)dispose();
  }
}

export function buildSkyCapitalHalls(compact:boolean):SkyCapitalHalls {
  const iterator=assembleSkyCapitalHalls(compact);
  for(;;){
    const step=iterator.next();
    if(step.done)return step.value;
  }
}
