import * as THREE from 'three';
import { gardenBranch } from './painterly/gardenTrees';
import { ridgeSpray, ridgeTones } from './painterly/ridgeBoughs';
import { WaysideWonders } from './waysideWonders';
import { RIDGE_SITES } from '../graph/outerRanges';
import type { HeightAt } from './renderedGround';
import { Craft, cream, ink, lamp, marketPaint, oak, slate, teal, trim, vermilion,
  FABRIC, LAMP, STONE, TILE, WOOD, type Point } from './marketCraft';
import { Stop, type Obstacle } from './frontierCraft';
import { frostWatch, millHouse, seaLantern, summitJoinery } from './frontierRoofs';
import { cedarPassSteps, mapleSteps, skyKitesSteps, harvestSteps, cloudPavilionSteps, poppiesSteps } from './frontierUplands';
import { summitBannerSteps, copperCrownSteps, agateSteps, longwallSteps, amethystSteps, icefieldSteps } from './frontierCrags';
import { amberPoolsSteps, coralFanSteps, pearlShellSteps, seaArchSteps } from './frontierTide';

const pi=Math.PI, navy='#283c67', snow='#ebfbff', sky='#78e3ff';

function* gallery(c:Craft,y:number,z:number,r:number) {
  c.column(ink,0,y,z,r+.23,.44,WOOD);
  c.column(trim,0,y+.19,z,r+.26,.12);
  for(let i=0;i<16;i++){
    yield;
    const point=(a:number,h:number):Point=>[Math.sin(a)*r,h,z+Math.cos(a)*r];
    const a=i*pi/8;
    c.beam(navy,point(a,y+.19),point(a,y+1.42),.105);
    c.beam(navy,point(a,y+1.4),point(a+pi/8,y+1.4),.125);
    if(!c.compact)c.beam(trim,point(a,y+.77),point(a+pi/8,y+.77),.063);
    if(i%2===0)c.jewel(trim,...point(a,y+1.49),.118);
  }
}

function* lighthouse(stop:Stop) {
  const c=stop.craft,z=-8.6,y=stop.foot(0,z,3.65,24.6);
  c.column(slate,0,y-.8,z,3.68,3.6,STONE);
  c.column(cream,0,y+1.14,z,3.56,.5,STONE);
  // Eight long faces with a continuous taper through the three painted bands.
  for(let i=0;i<8;i++){
    yield;
    const point=(side:number,h:number):Point=>{
      const a=(i+side-.5)*pi/4, r=3.35-(h-1)*.094;
      return [r*Math.sin(a),y+h,z+r*Math.cos(a)];
    };
    for(let j=0;j<5;j++) {
      const bottom=1.24+3*j;
      c.panel(j%2 ? '#d13d35' : cream,STONE,point(0,bottom),point(0,bottom+3),
        point(1,bottom+3),point(1,bottom));
    }
    const a=i*pi/4;
    c.column(navy,1.93*Math.sin(a),y+18.19,z+1.93*Math.cos(a),.113,3.6,WOOD);
    if(i%2===0){
      for(const h of [6.2,12.1]){
        const r=(3.35-(h-1)*.094)*.93;
        const x=r*Math.sin(a),w=z+r*Math.cos(a);
        c.box(navy,x,y+h,w,.94,1.78,.33,WOOD,0,a);
        c.box(lamp,x+.175*Math.sin(a),y+h,w+.175*Math.cos(a),.56,1.3,.069,LAMP,0,a);
      }
    }
  }
  yield;
  c.box(ink,0,y+1.89,z+3.03,1.94,3.69,.45,WOOD);
  c.box(teal,0,y+1.81,z+3.28,1.53,3.37,.17,WOOD);
  c.ring(trim,0,y+2.58,z+3.43,.346);
  c.jewel(trim,.49,y+1.44,z+3.42,.12);
  c.column(navy,0,y+15.69,z,2.48,.67,STONE);
  yield* gallery(c,y+16.12,z,3.13);
  yield;
  c.column('#ff9d31',0,y+18.13,z,1.81,3.56,LAMP);
  for(const h of [16.67,17.8,19.09,19.68])c.column(trim,0,y+h,z,1.98,.116);
  c.column(navy,0,y+19.93,z,2.67,.41,WOOD);
  yield* seaLantern(c,y,z);
  c.column(navy,0,y+23.17,z,.12,2.37);
  c.jewel(trim,0,y+24.23,z,.27,.44,.27,LAMP);
  c.pennant(vermilion,[0,y+24,z],[0,y+22.74,z],[3.1,y+23.16,z]);
}

// Small, open sprays at the edge of a darker crown. Each cluster faces
// outwards, with highlights on the two petals that catch the sky.
function apricotSpray(c:Craft,x:number,y:number,z:number,a:number,r:number,shade:number) {
  const side=Math.cos(a),forward=Math.sin(a);
  const petal=(angle:number,reach:number):Point=>{
    const u=r*reach*Math.cos(angle),v=r*reach*Math.sin(angle);
    const depth=r*(.26*reach+.16*Math.cos(angle*2+a));
    return [x-u*forward+depth*side,y+v,z+u*side+depth*forward];
  };
  const center:Point=[x,y,z];
  for(let j=0;j<5;j++) {
    const t=j*2*pi/5+a;
    const color=j===shade?'#ff8f9e':Math.sin(t)>0?'#fff9db':'#ffbfb9';
    c.panel(color,LAMP,center,petal(t-.69,.54),petal(t,1.07),petal(t+.69,.54));
  }
}

function* blossomTerraces(stop:Stop) {
  const c=stop.craft;
  const rose=['#ca4c6d','#ec7884','#ff998f','#ffc3af','#ffddc3'];
  const wood='#6a382d';
  for(const [i,[x,z]] of [[.32,-6.82],[6.5,-5.8],[-5,-12.1],[.6,-12.5],[7.2,-11.1],
    [-7.4,-17.8],[-1.2,-19],[5.6,-17.5]].entries()) {
    yield;
    const w=1+(i%3)*.087;
    // Lift the outer branches over the upslope side of the terrace.
    const high=Math.max(stop.ground(x,z-3),stop.ground(x-3,z),stop.ground(x+3,z),stop.ground(x,z+3));
    const lift=Math.max(.28,high-stop.ground(x,z)-.32);
    const y=stop.foot(x,z,1.6,8.1+lift,[2.96+lift,3.62*w]);
    const lean=Math.sin(7.4*i+2);
    const knot:Point=[x+.27*lean,y+1.12,z-.11];
    const fork:Point=[x-.16*lean,y+2.16*w,z+.24];
    const top:Point=[x+.82*lean,y+lift+5.71*w,z-.46];
    yield;
    gardenBranch(c,wood,[x,y-.45,z],knot,.51);
    gardenBranch(c,wood,knot,fork,.41);
    yield;
    gardenBranch(c,wood,fork,top,.28);
    yield;
    ridgeSpray(c,rose[1+i%3],...top,1.8,1.37,1.54,i*2.4);
    for(let k=0;k<5;k++){
      yield;
      const a=i*2.4+k*2*pi/5;
      const sx=Math.cos(a),sz=Math.sin(a),push=1.68+.36*Math.sin(a*3.4);
      const dx=x+sx*push*w,dz=z+sz*push*w;
      const h=y+lift+4.56+.62*Math.sin(3*a)+.43*lean;
      const joint:Point=[x+sx*w,y+lift+2.74+.61*Math.cos(2*a),z+sz*w];
      yield;
      gardenBranch(c,wood,k%2?knot:fork,joint,.218);
      gardenBranch(c,wood,joint,[dx,h,dz],.152);
      gardenBranch(c,wood,joint,[dx-sz*.96,h-.51,dz+sx*.96],.11);
      yield;
      const u=x+sx*1.32,v=z+sz*1.32;
      gardenBranch(c,wood,[x,y+.43,z],[u,stop.ground(u,v)-.1,v],.19);
      // A loose, staggered crown reveals the forked branches between sprays.
      yield;
      const shoulder=ridgeSpray(c,rose[(k+i)%3],dx,h,dz,1.51,1.13,1.42,a);
      yield;
      const crest=ridgeSpray(c,rose[3+(k+i)%2],dx-.39*sx,h+.76,dz-.34*sz,1.72,1.07,1.61,a+.49);
      yield;
      if(!c.compact)ridgeSpray(c,rose[1+(k+i)%3],dx-.94*sz,h-.36,dz+.94*sx,.95,.84,.96,a+1.13);
      const count=c.compact?4:9;
      for(let n=0;n<count;n++){
        if ((n & 3)===0) yield;
        const b=a+2.4*n,dy=Math.sin(1.35*n+i+.6*k);
        const [px,py,pz]=dy>0?crest(b,dy):shoulder(b,dy);
        apricotSpray(c,px,py,pz,b,.28+.15*Math.cos(b*3.36)**2,(i+n)%5);
      }
    }
    // Petals and grass sit on the real slope, including beside exposed roots.
    for(let j=0;j<(c.compact?28:63);j++){
      if ((j & 3)===0) yield;
      const a=j*2.4+i, radius=.44+2.28*Math.sqrt((j*.38197)%1);
      const u=x+radius*Math.cos(a),v=z+radius*Math.sin(a),b=stop.ground(u,v);
      if(j%4===0){
        for(let k=-1;k<=1;k++){
          c.panel(k===0?'#829944':'#61944c',0,[u-.086,b-.03,v],[u+.08,b-.03,v+.03],
            [u+.23*k,b+.32+.11*Math.cos(a+k),v+.16*Math.sin(a+k)]);
        }
      } else {
        c.panel(j%3?'#ffc6b9':'#ff8497',LAMP,[u-.087,b+.022,v],[u,b+.011,v+.063],
          [u+.087,b+.026,v-.028],[u,b+.031,v-.083]);
      }
    }
  }
}

function* starCircle(stop:Stop) {
  const c=stop.craft;
  // Two open aisles, north and south. Footings follow each stone separately.
  for(const sign of [-1,1])for(let j=1;j<=5;j++){
    yield;
    const a=j*pi/6,x=5.65*Math.sin(a)*sign,z=-9.3+5.65*Math.cos(a);
    const h=4.12+j*.92, y=stop.foot(x,z,1.1,h+.69);
    c.column('#77688a',x,y-.3,z,1.07,1.61,STONE);
    c.taper('#575577',x,y+h*.5,z,.84,h,STONE);
    c.column(trim,x,y+h-.31,z,.69,.16);
    c.jewel('#bdf8ff',x,y+h+.23,z,.38,.58,.38,LAMP);
    c.box('#58d3df',x,y+h*.57,z+.737,.09,h*.52,.094,LAMP);
  }
  const z=-9.3,y=stop.foot(0,z,1.76,7.58,[2.84,3.16]);
  c.column(slate,0,y-.44,z,1.68,1.86,STONE);
  c.column(trim,0,y+.62,z,1.46,.2);
  c.taper(navy,0,y+1.37,z,1.14,1.55,STONE);
  c.ring(trim,0,y+4.3,z,2.57);
  c.ring(teal,0,y+4.3,z,2.14,.94,.53);
  c.ring('#fff3b8',0,y+4.3,z,1.91,-.98,-.3,LAMP);
  c.jewel(sky,0,y+4.3,z,.73,1.62,.73,LAMP);
  for(let i=0;i<12;i++){
    yield;
    const a=i*pi/6;
    c.box(cream,2.57*Math.sin(a),y+4.3+2.57*Math.cos(a),z,.238,i%3===0?1.14:.56,.34,LAMP,-a);
  }
}

function* iceCrystals(stop:Stop) {
  const c=stop.craft;
  // x, z, basal radius, height, axis drift, shoulder height, azimuth.
  // Each cut has its own oblique table. Keep the six rooted footprints.
  const spires=[
    [0,-9.6,2.1,14,.18,.74,.14],[-3.7,-7.5,1.54,8.6,-.58,.61,.72],
    [3.24,-8.2,1.28,9.45,.51,.79,-.34],[4.54,-5.4,.94,4.9,.84,.56,.32],
    [-1.67,-5.8,1.1,5.6,-.35,.71,-.17],[1.3,-6.29,.92,3.62,.3,.57,1.13],
  ];
  const glass=['#4168b1','#6277bd','#419aba','#5fbecf','#68cddd','#4595cd'];
  const tint=['#97deed','#6eddea','#8ca1e7','#82cadd','#89d2fa','#85e3d0'];
  // Optical path lengths at each corner of the cut, in metres. Baking
  // absorption per vertex lets the thin edges transmit more sky colour
  // while retaining the one solid depth surface shared by the district.
  const thickness:number[]=[];
  for(const [i,[x,z,r,h,lean,shoulder,turn]] of spires.entries()){
    yield;
    const y=stop.foot(x,z,r+Math.abs(x)*.115,h+.3,[h*.45,r+Math.abs(x)*.2]);
    const rim=Array.from({length:6},(_,j)=>{
      const a=turn+j*pi/3+.076*Math.sin(i*3.5+j*2.4);
      const radius=.916+.079*Math.sin(i*2.7+j*3.7);
      return {u:radius*Math.sin(a),v:radius*Math.cos(a)};
    });
    const edges=rim.flatMap(({u,v},j)=>[-1,1].map(sign=>{
      const next=rim[(j+sign+6)%6];
      const trim=.046+.026*Math.sin(i*5+j);
      return [u+trim*(next.u-u),v+trim*(next.v-v)];
    }));
    const layer=(t:number,w:number,slope:number)=>edges.map(([u,v]):Point=>{
      const f=t+slope*(u*Math.cos(turn*3.1)+v*Math.sin(turn*3.1));
      const dx=x+r*(lean*f+u*w),dz=z+r*(v*w+.14*f*Math.sin(i*2.3));
      return [dx,t<0?Math.min(y-.6,stop.ground(dx,dz)-.17):y+h*f,dz];
    });
    const rings=[layer(-.08,1,0),layer(.26,.97,-.095),layer(shoulder,.78,.115),
      layer(.956,.15+.12*(i%2),.042)];
    const root:Point=[x,y-.78,z],tip:Point=[x+lean*r,y+h,z+.14*r*Math.sin(i*2.3)];
    for(let j=0;j<edges.length;j++){
      const k=(j+1)%edges.length, face=(Math.floor(j/2)+2*i)%6;
      const bevel=j%2===0, edge=bevel && face%3!==0;
      c.panel('#254674',0,root,rings[0][k],rings[0][j]);
      thickness.push(3,3,3);
      const depth=r*(bevel?.17:.71+.28*Math.cos(face*3.7+i));
      for(let level=0;level<3;level++){
        const a=rings[level],b=rings[level+1];
        const color=bevel?(edge?'#b7fcf7':'#7cc2ec'):level===0?'#405c9d':level===1?glass[face]:tint[face];
        c.panel(color,edge && level>0?LAMP:0,a[j],a[k],b[k],b[j]);
        const near=level===0?2.1:level===1?1.31:.59,far=level===0?1.24:level===1?.57:.12;
        thickness.push(near*depth,near*depth*.87,far*depth,far*depth*.68);
      }
      c.panel('#c5fbff',face%3===1?LAMP:0,rings[3][j],rings[3][k],tip);
      thickness.push(.16,.09,.03);
    }
  }
  return (geometry:THREE.BufferGeometry)=>{
    const color=geometry.getAttribute('pigment');
    for(let i=0;i<color.count;i++){
      const light=Math.exp(-thickness[i]);
      color.setXYZ(i,
        Math.min(1,color.getX(i)*(.49+.51*light)+.074*light),
        Math.min(1,color.getY(i)*(.61+.39*light)+.103*light),
        Math.min(1,color.getZ(i)*(.76+.24*light)+.085*light));
    }
  };
}

function* sandstone(stop:Stop) {
  const c=stop.craft;
  const bodies=[[0,-9.8,2.07,17],[-4.4,-10.7,1.83,11.4],[3.83,-8.6,1.69,13],
    [-3.1,-6.9,1.47,7.7],[.62,-5.91,1.56,5.12],[6.8,-7.2,1.3,7.9]];
  const strata=['#914636','#b95a3a','#d37349','#eb8953','#df7646','#ffac64'];
  for(const [i,[x,z,r,h]] of bodies.entries()){
    yield;
    const y=stop.foot(x,z,r*1.11,h+.3);
    const lean=i%2===0?.53:-.61;
    const slant=.44*Math.sin(i*3.63+1.7);
    // A deep, narrow notch breaks the sunlit faces vertically. Vary the
    // amount of tilt and offset in each bed so the fracture meanders.
    const angles=[-.13,-.014,.079,.68,1.3,2.12,2.51,3.34,4.29,4.97,5.52];
    const layers=[[-1.97/h,.98],[.14,1],[.34,.87],[.48,.94],[.56,.72],
      [.73,.78],[.81,.47],[.95,.32]];
    const beds=layers.map(([t,width],j)=>angles.map((angle,k):Point=>{
      const a=angle+.57*Math.sin(i*6.72+1.27)+.13*Math.sin(3.59*j+i);
      const extent=k===1?.48:.956+.113*Math.sin(i*8+k*5+j*1.9);
      const u=r*width*extent*Math.sin(a),v=r*width*extent*Math.cos(a);
      const dy=slant*u+.094*v+.155*Math.sin(a*3+j*2+i);
      return [x+u+lean*r*t,y+t*h+dy,z+v+.3*r*t*Math.cos(2.4*i)];
    }));
    const tip:Point=[x+lean*r*1.16,y+h,z+.31*r*Math.cos(2.4*i)];
    for(let k=0;k<angles.length;k++){
      yield;
      const next=(k+1)%angles.length;
      c.panel(strata[0],0,[x,y-2,z],beds[0][next],beds[0][k]);
      for(let j=1;j<beds.length;j++){
        const low=beds[j-1],high=beds[j];
        const band=Math.min(4,Math.floor(j*.54)+(k+i)%2);
        const broken=k<2&&j>1;
        c.panel(broken?'#64312a':strata[band],0,low[k],low[next],high[k]);
        c.panel(broken?'#883c31':strata[band+(j+k)%2],0,high[k],low[next],high[next]);
      }
      const crown=beds[beds.length-1];
      c.panel(strata[4+k%2],0,crown[k],crown[next],tip);
    }
    // Fallen talus. Only the small rubble spills past the blocked footprint.
    for(let j=0;j<(c.compact?8:14);j++){
      yield;
      const a=j*2.4+i,scale=j%3===0?1:.31;
      const span=r*(scale===1?.85:1.11+.36*Math.sin(j*3.82));
      const u=x+span*Math.cos(a),v=z+span*Math.sin(a),b=stop.ground(u,v);
      const w=scale*(.44+.28*Math.sin(j*4.29)**2);
      const peak:Point=[u+w*.34,b+w*(1.2+.7*Math.cos(a)),v-w*.11];
      const corner=(t:number):Point=>[u+w*Math.cos(a+t),b-.35,v+w*Math.sin(a+t)];
      for(let k=0;k<5;k++)c.panel(strata[(j+k)%4],0,corner(k*2*pi/5),corner((k+1)*2*pi/5),peak);
    }
  }
}

function* windmill(stop:Stop) {
  const c=stop.craft,z=-8.78,y=stop.foot(0,z,3.68,19.6,[4.34,8.96]);
  c.column('#937164',0,y-.12,z,3.69,3.37,STONE);
  c.taper(cream,0,y+6.56,z,3.61,10.34,STONE);
  c.column(oak,0,y+1.62,z,3.68,.43,WOOD);
  c.column(oak,0,y+11.2,z,2.88,.72,WOOD);
  yield* millHouse(c,y,z);
  c.jewel(trim,0,y+15.47,z,.27,.64,.27);
  for(let i=0;i<8;i++){
    yield;
    const a=i*pi/4;
    const x=Math.sin(a),v=Math.cos(a);
    c.box(oak,x*2.78,y+7.65,z+v*2.78,1.08,2.22,.38,WOOD,0,a);
    c.box(lamp,x*2.98,y+7.65,z+v*2.98,.73,1.86,.1,LAMP,0,a);
    c.box(ink,x*3.08,y+7.65,z+v*3.08,.83,.114,.13,WOOD,0,a);
  }
  c.box(oak,0,y+1.95,z+3.27,2.2,3.97,.57,WOOD);
  c.box(vermilion,0,y+1.84,z+3.57,1.76,3.71,.16,WOOD);
  c.column(oak,0,y+11.38,z+3.34,.45,2.26,WOOD,pi*.5,0);
  const rotor=new Craft(c.compact);
  for(let i=0;i<4;i++){
    yield;
    const a=i*pi/2;
    const point=(r:number,t=0):Point=>[r*Math.sin(a)+t*Math.cos(a),r*Math.cos(a)-t*Math.sin(a),0];
    rotor.beam(oak,point(.2),point(7.86),.261);
    rotor.panel(cream,FABRIC,point(1.96),point(6.81),point(6.81,1.66),point(1.96,.65));
    rotor.panel(vermilion,FABRIC,point(6.81),point(7.77),point(7.77,1.86),point(6.81,1.66));
    rotor.beam(oak,point(1.96,.65),point(7.77,1.86),.111);
    for(let j=0;j<=5;j++){
      yield;
      const t=j/5,r=1.96+5.81*t;
      rotor.beam(oak,point(r),point(r,.65+t*1.21),.12);
    }
  }
  rotor.column(trim,0,0,.2,.84,.66,0,pi/2,0);
  rotor.jewel(vermilion,0,0,.57,.67,.67,.42);
  return {geometry:yield* rotor.finishSteps(),hub:new THREE.Vector3(0,y+11.38,z+4.24)};
}

function* watchtower(stop:Stop) {
  const c=stop.craft,z=-8.91,y=stop.foot(0,z,3.1,23.4,[12,4.1]);
  c.column(slate,0,y-.31,z,3.05,3.91,STONE);
  c.taper('#7197b6',0,y+6.99,z,2.89,11.52,STONE);
  for(let i=0;i<8;i++) {
    yield;
    const a=i*pi/4,x=Math.sin(a)*2.32,v=Math.cos(a)*2.32;
    c.beam(navy,[x*1.19,y+1,z+v*1.19],[x*.87,y+12.28,z+v*.87],.44,STONE);
    c.beam(navy,[x*.86,y+9.7,z+v*.86],[x*1.56,y+12.32,z+v*1.56],.34);
    c.column(oak,x,y+14.28,z+v,.17,4.51,WOOD);
    c.jewel(sky,x*1.53,y+12.14,z+v*1.53,.24,.7,.24,LAMP);
  }
  for(const h of [1.73,5.49,8.56])c.column(navy,0,y+h,z,3.07-h*.081,.37,STONE);
  for(const h of [3.6,7.1,10.4]){
    yield;
    c.box(navy,0,y+h,z+2.58-h*.068,.65,2.21,.53,WOOD);
    c.box(lamp,0,y+h,z+2.89-h*.068,.31,1.85,.14,LAMP);
  }
  yield* gallery(c,y+12.42,z,3.53);
  yield;
  c.jewel(sky,0,y+14.47,z,1.14,2.36,1.14,LAMP);
  c.ring(trim,0,y+14.46,z,1.88);
  c.column(navy,0,y+16.52,z,3.92,.58,WOOD);
  yield* frostWatch(c,y,z);
  c.cone(snow,0,y+19.67,z,2.47,2.46);
  c.column(trim,0,y+21.47,z,.116,2.02);
  c.jewel(sky,0,y+22.48,z,.47,.91,.47,LAMP);
}

const DEFER_FRONTIER = Symbol('defer frontier construction');

// Keep branch, coral and cliff pigments out of the architectural finish.
const roofSites=new Set(['west-light','cloud-dial','glacier-beacon','sun-hill','mist-summit']);

// Tint the dark undersides of beams, ledges and roof tiles with reflected
// ochre. Site frames only turn around Y. Bake into the existing linear
// pigment bytes, leaving the moving sails and the shared shader untouched.
function* undersideGlaze(geometry:THREE.BufferGeometry) {
  const {normal,pigment}=geometry.attributes;
  const rgb=pigment.array;
  for(let start=0;start<pigment.count;start+=1024) {
    yield;
    const end=Math.min(start+1024,pigment.count);
    for(let i=start;i<end;i++) {
      const p=i*4, kind=rgb[p+3];
      if(kind!==WOOD&&kind!==STONE&&kind!==TILE)continue;
      const down=-normal.getY(i);
      if(down<=0)continue;
      const peak=Math.max(rgb[p],rgb[p+1],rgb[p+2]);
      if(peak>=120)continue;
      const amount=THREE.MathUtils.smoothstep(down,0,.88)*(1-THREE.MathUtils.smoothstep(peak,42,120));
      rgb[p]+=Math.round(4*amount);
      rgb[p+1]+=Math.round(3*amount);
    }
  }
}

/** One frustum-culled batch per pass, plus the four moving sails. */
export class FrontierLandmarks {
  readonly group=new THREE.Group();
  readonly obstacles:Obstacle[]=[];
  private readonly paint=marketPaint();
  private readonly districts:THREE.Group[]=[];
  private rotor?:THREE.Mesh;
  private wayside!:WaysideWonders;

  constructor(visibleGround:HeightAt,compact:boolean,mode?:typeof DEFER_FRONTIER) {
    this.group.name='frontier-landmarks';
    if(mode===DEFER_FRONTIER)return;
    const steps=this.populate(visibleGround,compact);
    while (!steps.next().done) { /* synchronous callers */ }
  }

  static *assemble(visibleGround:HeightAt,compact:boolean): Generator<void,FrontierLandmarks> {
    const frontier=new FrontierLandmarks(visibleGround,compact,DEFER_FRONTIER);
    return yield* frontier.populate(visibleGround,compact);
  }

  private *populate(ground:HeightAt,compact:boolean): Generator<void,FrontierLandmarks> {
    let complete=false;
    try {
      yield;
      this.wayside=yield* WaysideWonders.assemble(this.group,ground,compact,this.paint,this.obstacles);
      yield* this.buildSites(ground,compact);
      complete=true;
      return this;
    } finally {
      if(!complete) {
        this.dispose();
        this.obstacles.length=0;
      }
    }
  }

  private *buildSites(visibleGround:HeightAt,compact:boolean) {
    for(const site of RIDGE_SITES) {
      yield;
      const stop=new Stop(site,visibleGround,this.obstacles,compact);
      const frame=new THREE.Group();
      let glaze:((geometry:THREE.BufferGeometry)=>void)|undefined;
      switch(site.id) {
        case 'tide-pools': yield* amberPoolsSteps(stop); break;
        case 'coral-fan': yield* coralFanSteps(stop); break;
        case 'shell-bay': yield* pearlShellSteps(stop); break;
        case 'opal-reef': yield* seaArchSteps(stop); break;
        case 'cedar-saddle': yield* cedarPassSteps(stop); break;
        case 'sunset-shelf': yield* mapleSteps(stop); break;
        case 'north-sky': yield* skyKitesSteps(stop); break;
        case 'sunfield': yield* harvestSteps(stop); break;
        case 'mist-summit':
          yield* cloudPavilionSteps(stop);
          yield* summitJoinery(stop.craft);
          break;
        case 'poppy-pass': yield* poppiesSteps(stop); break;
        case 'white-comb': yield* summitBannerSteps(stop); break;
        case 'copper-crown': yield* copperCrownSteps(stop); break;
        case 'agate-fork': yield* agateSteps(stop); break;
        case 'longwall': yield* longwallSteps(stop); break;
        case 'violet-shelf': yield* amethystSteps(stop); break;
        case 'icefield': yield* icefieldSteps(stop); break;
        case 'west-light': yield* lighthouse(stop); break;
        case 'orchard': yield* blossomTerraces(stop); break;
        case 'cloud-dial': yield* starCircle(stop); break;
        case 'glass-hill': glaze=yield* iceCrystals(stop); break;
        case 'red-quarry': yield* sandstone(stop); break;
        case 'glacier-beacon': yield* watchtower(stop); break;
        case 'sun-hill': {
          const {geometry,hub}=yield* windmill(stop);
          this.rotor=new THREE.Mesh(geometry,this.paint);
          this.rotor.name='风轮';
          this.rotor.userData.dynamicMatrix=true;
          this.rotor.position.copy(hub);
          this.rotor.rotation.z=.58;
          this.rotor.castShadow=!compact;
          this.rotor.receiveShadow=true;
          frame.add(this.rotor);
          break;
        }
        default: continue;
      }
      // The group stays private until assembly completes. Attach the rotor's
      // frame before suspending so cancellation owns the moving geometry too.
      this.group.add(frame);
      yield;
      const mesh=new THREE.Mesh(yield* stop.craft.finishSteps(),this.paint);
      glaze?.(mesh.geometry);
      mesh.castShadow=!compact;
      mesh.receiveShadow=true;
      frame.name=site.name;
      frame.position.set(site.x,site.y,site.z);
      frame.rotation.y=site.yaw;
      frame.add(mesh);
      this.districts.push(frame);
      if(site.id==='orchard'||site.id==='cedar-saddle')yield* ridgeTones(mesh.geometry,site.id==='cedar-saddle');
      if(roofSites.has(site.id))yield* undersideGlaze(mesh.geometry);
    }
  }

  update(dt:number,feet:THREE.Vector3) {
    this.wayside.update(dt,feet);
    for(const frame of this.districts)frame.visible=frame.position.distanceToSquared(feet)<320*320;
    if(this.rotor?.parent?.visible)this.rotor.rotation.z-=dt*.34;
  }

  dispose() {
    this.group.traverse(o=>{ if(o instanceof THREE.Mesh)o.geometry.dispose(); });
    this.wayside?.dispose();
    this.paint.dispose();
    this.group.clear();
    this.districts.length=0;
    this.rotor=undefined;
  }
}
