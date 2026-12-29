// Single-thread CPU geometry and route checks. No renderer or preview server.
import assert from 'node:assert/strict';
import {
  SKY_ISLANDS, SKY_BRIDGES, SKY_PLOTS, SKY_TREES, SKY_RINGS, SKY_ARRIVAL, SKY_LAUNCH,
  SKY_ASCENT_SECONDS, skyAscend, skyDeck, skyIsland, skyBridgeHeight, nearestSkyLanding,
  blockedInSkyCapital, skyRoof,
} from '../../src/world/graph/skyCapital.ts';
import {windDeck,windInstrument,blockedInWindCity,PLATFORMS} from '../../src/world/graph/windReach.ts';

const margin=.5;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const near=(a,b)=>assert(Math.abs(a-b)<1e-7,`${a} differs from ${b}`);
function along(s,p) {
  const x=p.x-s.a.x,z=p.z-s.a.z;
  return Math.max(0,Math.min(s.length,x*s.ux+z*s.uz));
}
function at(s,d,c=0) {
  return {x:s.a.x+s.ux*d+s.uz*c,y:skyBridgeHeight(s,d),z:s.a.z+s.uz*d-s.ux*c};
}
const lateral=(s,p)=>distance(p,at(s,along(s,p)));
const safe=p=>{
  near(skyDeck(p.x,p.z,margin),p.y);
  assert(!blockedInSkyCapital(p.x,p.z,margin,p.y+1.58));
};

// Approach around the old instrument, through the gap between the columns.
// A straight approach through the instrument must remain obstructed.
const east=PLATFORMS.east;
assert(blockedInWindCity(243,-243,margin,east.y+1.58));
assert.equal(windInstrument(SKY_LAUNCH.x,SKY_LAUNCH.z),undefined);
const path=[[east.x,east.z],[241,-240.6],[245,-240.6],[247,-243],[SKY_LAUNCH.x,SKY_LAUNCH.z]];
for(let k=1;k<path.length;k++)for(let j=0;j<=100;j++){
  const [x,z]=path[k].map((v,i)=>v*j/100+path[k-1][i]*(1-j/100));
  near(windDeck(x,z,margin),SKY_LAUNCH.y);
  assert(!blockedInWindCity(x,z,margin,SKY_LAUNCH.y+1.58));
}
for(let k=0;k<64;k++){
  const x=SKY_LAUNCH.x+Math.sin(k*Math.PI/32)*SKY_LAUNCH.r;
  const z=SKY_LAUNCH.z+Math.cos(k*Math.PI/32)*SKY_LAUNCH.r;
  near(windDeck(x,z,margin),SKY_LAUNCH.y);
  assert(!blockedInWindCity(x,z,margin,SKY_LAUNCH.y+1.58));
}
assert.equal(skyDeck(SKY_LAUNCH.x,SKY_LAUNCH.z),undefined);
assert.equal(skyDeck(0,0),undefined);
assert.equal(skyRoof(0,0),-Infinity);
assert.equal(skyIsland('capital').y,780);
assert.equal(skyIsland('relay').y,720);
safe(SKY_ARRIVAL);
assert(SKY_ISLANDS.length>=7);
const ids=new Set();
for(const p of [...SKY_ISLANDS,...SKY_PLOTS,...SKY_TREES]){
  assert(!ids.has(p.id),p.id);
  ids.add(p.id);
}
for(const a of SKY_ISLANDS){
  safe(a);
  assert(a.y>=720&&a.y<=900);
  for(const b of SKY_ISLANDS)if(a!==b)assert(distance(a,b)>a.r+b.r+10);
}

// Check actual clearances against every radial road, including bridge mouths.
const solids=[...SKY_PLOTS,...SKY_TREES];
let minGap=Infinity;
for(const p of solids) {
  const site=skyIsland(p.island);
  near(p.y,site.y);
  assert(distance(p,site)+p.radius<site.r-1);
  assert(blockedInSkyCapital(p.x,p.z,margin,p.y+1.58));
  assert(!blockedInSkyCapital(p.x,p.z,margin,84));
  assert(!blockedInSkyCapital(p.x,p.z,margin,p.y+p.height+margin+.1));
  near(skyRoof(p.x,p.z),p.y+p.height);
  safe(nearestSkyLanding(p.x,p.z));
  for(const b of solids)if(b!==p)assert(distance(p,b)>p.radius+b.radius+2*margin);
  for(const s of SKY_BRIDGES){
    const gap=lateral(s,p)-s.half-p.radius;
    minGap=Math.min(gap,minGap);
    assert(gap>=1.2,`bridge clearance for ${p.id} is ${gap}`);
  }
}
for(const p of SKY_TREES) {
  const x=p.x+(p.crown+p.radius)/2;
  assert(!blockedInSkyCapital(x,p.z,margin,p.y+1.58));
  assert(blockedInSkyCapital(x,p.z,margin,p.canopyY+.1));
  near(skyRoof(x,p.z),p.y+p.height);
}

const seen=new Set(['relay']);
for(let i=0;i<SKY_ISLANDS.length;i++)for(const {from,to} of SKY_BRIDGES){
  if(seen.has(from))seen.add(to);
  if(seen.has(to))seen.add(from);
}
assert.equal(seen.size,SKY_ISLANDS.length);
assert(SKY_BRIDGES.length>=SKY_ISLANDS.length);
let walk=0,grade=0;
for(const s of SKY_BRIDGES) {
  near(s.a.r,s.start);
  near(s.b.r,s.length-s.end);
  near(skyBridgeHeight(s,s.start),s.a.y);
  near(skyBridgeHeight(s,s.end),s.b.y);
  near(skyBridgeHeight(s,(s.start+s.end)/2),(s.a.y+s.b.y)/2+s.arch);
  assert(s.half-margin>=1.9);
  const steps=Math.ceil(s.length/.12);
  for(const c of [0,s.half-margin-.01,margin+.01-s.half]){
    let last;
    for(let j=0;j<=steps;j++){
      const p=at(s,s.length*j/steps,c);
      safe(p);
      if(last)grade=Math.max(grade,Math.abs(p.y-last.y)*steps/s.length);
      last=p;walk++;
    }
  }
  const edge=at(s,(s.start+s.end)/2,s.half+.05);
  assert.equal(skyDeck(edge.x,edge.z),undefined);
  safe(nearestSkyLanding(edge.x,edge.z));
}
assert(grade<.52);
for(let x=35;x<=367;x+=7)for(let z=-390;z<=-89;z+=7)safe(nearestSkyLanding(x,z));

// Sample both branches and every air-ring crossing. A high flight path must
// pass above the edge, never rise through the rock hanging under the relay.
const start=skyAscend(-1),finish=skyAscend(2);
for(const axis of ['x','y','z']){
  near(start[axis],SKY_LAUNCH[axis]);
  near(finish[axis],SKY_ARRIVAL[axis]);
}
near(windDeck(198,-243),81);
near(skyDeck(198,-243),780);
const frames=SKY_ASCENT_SECONDS*120;
let peak=0,previous=start,topSpeed=0;
for(let j=1;j<=frames;j++){
  const t=j/frames,p=skyAscend(t),q=skyAscend(1-(frames-j)/frames);
  for(const axis of ['x','y','z'])near(p[axis],q[axis]);
  topSpeed=Math.max(topSpeed,Math.hypot(distance(previous,p),p.y-previous.y)*120);
  peak=Math.max(peak,p.y);
  assert(p.y>=SKY_LAUNCH.y&&p.y<780);
  assert(!blockedInWindCity(p.x,p.z,margin,p.y+1.58));
  if(p.y<east.y+11)assert(distance(p,east)>9.3+margin);
  // The early turns can run below a floating island. Include the hanging
  // crystal, arch depth and three metres of rider clearance on those turns.
  for(const a of SKY_ISLANDS)if(distance(p,a)<a.r+margin)
    assert(p.y>=a.y-1e-7 || p.y+3<a.y-1.22*a.r);
  for(const s of SKY_BRIDGES)if(lateral(s,p)<s.half+margin){
    const deck=skyBridgeHeight(s,along(s,p));
    assert(p.y>=deck-1e-7 || p.y+3<deck-12);
  }
  assert(!blockedInSkyCapital(p.x,p.z,margin,p.y+1.58));
  if(p.y>=SKY_ARRIVAL.y)assert(skyRoof(p.x,p.z,margin)<p.y);
  previous=p;
}
assert(topSpeed<52&&peak>720);
let prior=-1;
assert(SKY_RINGS.length>=10);
for(const ring of SKY_RINGS){
  assert(ring.t>prior&&ring.t<1);
  prior=ring.t;
  const p=skyAscend(ring.t),a=skyAscend(ring.t-.0001),b=skyAscend(ring.t+.0001);
  near(distance(p,ring),0);near(p.y,ring.y);
  near(Math.hypot(ring.dx,ring.dy,ring.dz),1);
  assert((b.x-a.x)*ring.dx+(b.y-a.y)*ring.dy+(b.z-a.z)*ring.dz>0);
  assert(ring.r>2.5);
}
console.log('PASS sky capital', {islands:seen.size,bridges:SKY_BRIDGES.length,walk,
  maxGrade:+grade.toFixed(3),minSolidGap:+minGap.toFixed(2),rings:SKY_RINGS.length,
  frames,peak:+peak.toFixed(2),topSpeed:+topSpeed.toFixed(2)});
