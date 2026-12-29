// CPU only. From web/ run node --single-threaded --no-warnings scripts/qa/lake-profiles.mjs
// --baseline=old.bin checks protected samples against an earlier terrain packet.
// --atlas=new.bin verifies every populated height in a newly released packet.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {PerspectiveCamera,Vector3} from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.')||id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url))return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({format:'module',shortCircuit:true,source});
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    let text=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    if(url.endsWith('/macroTerrain.ts'))text+='\nexport {visualContinentHeight};';
    return module(stripTypeScriptTypes(text,{mode:'transform'}));
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget()};
const load=id=>import(new URL('world/'+id+'.ts',src));
const {continentAxes,sampleContinentHeight,visualContinentHeight,WATER_LEVEL}=await load('render/macroTerrain');
const {terrainSampler}=await load('render/terrainSampler');
const {terrainPlane}=await load('render/terrainPlane');
const {TERRAIN_W,TERRAIN_D,GROVE_BYTES}=await load('render/terrainAtlas');
const {unpackTerrain}=await load('render/terrainPacket');
const {GroundTravelController}=await load('render/GroundTravelController');
const {LAKE_LANDING}=await load('render/lakeLanding');
const {LAKE_AXIS}=await load('render/strongholdSites');
const {EXPEDITION_PLACES,expeditionDivide,expeditionTrailX}=await load('graph/expeditionLayout');
const {RIVER_GORGES,gorgePoolLevel,gorgePoolEnd,gorgePoolSurface,gorgeCenterX}=await load('graph/riverGorges');
const {WORLD_ISLANDS}=await load('graph/worldContent');
const {SKY_ISLANDS,SKY_LAUNCH}=await load('graph/skyCapital');
const {FORAGE_SITES}=await load('graph/forageSites');
const {FAR_SITES}=await load('graph/outerRanges');

function packet(name){
  const path=process.argv.find(s=>s.startsWith('--'+name+'='))?.split('=').slice(1).join('=');
  if(!path)return;
  const u=readFileSync(path);
  const b=unpackTerrain(u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength),GROVE_BYTES);
  assert.ok(b,'invalid '+name);
  const [regular,compact]=new Uint32Array(b,0,2);
  return [new Float32Array(b,8+512*512*4,regular),new Float32Array(b,8+512*512*4+4*regular,compact)];
}
const baseline=packet('baseline'),atlas=packet('atlas');
function unchanged(position,old){
  assert.equal(position.count,old.length);
  const masks={
    sky:(x,z)=>[...SKY_ISLANDS,SKY_LAUNCH].some(s=>(x-s.x)**2+(z-s.z)**2<=s.r**2),
    approaches:(x,z)=>EXPEDITION_PLACES.some(p=>z>=p.approachZ && z<=p.z && Math.abs(x-expeditionTrailX(p,z))<5.5),
    stations:(x,z)=>WORLD_ISLANDS.some(s=>Math.abs(x-s.position[0])<3.8 && Math.abs(z-s.position[2])<3.8),
    forage:(x,z)=>FORAGE_SITES.some(s=>Math.abs(x-s.x)<2.8 && Math.abs(z-s.z)<2.8),
    landing:(x,z)=>x>=219 && x<=227 && z>=-51 && z<=-40,
    falls:(x,z)=>x>=216 && x<=220 && z>=-114 && z<=-108,
    bridge:(x,z)=>x>=239 && x<=283 && Math.abs(z-LAKE_AXIS)<2.6,
  };
  const hits={};
  for(const [name,inside] of Object.entries(masks)){
    let n=0;
    for(let i=0;i<position.count;i++){
      if(!Number.isFinite(old[i])||!inside(position.getX(i),position.getZ(i)))continue;
      assert.equal(position.getY(i),old[i],name+' changed at '+[position.getX(i),position.getZ(i)]);
      n++;
    }
    assert.ok(n>0,name);
    hits[name]=n;
  }
  return hits;
}

// Start from a submerged seed. Locate both shores on the actual rendered
// triangles, including their 32-bit rounding, before measuring the dry rise.
function section(h,x,z,dx,dz) {
  const elevation=t=>h(x+t*dx,z+t*dz)-WATER_LEVEL;
  assert.ok(elevation(0)<0,'dry seed '+[x,z]);
  function bank(sign){
    let t=0;
    while(t<160 && elevation(t*sign)<0)t+=.05;
    assert.ok(t<160,'missing bank '+[x,z]);
    t-=.025;
    const rise=elevation((t+2)*sign)-elevation(t*sign);
    return {t,angle:Math.atan(rise/2)*180/Math.PI};
  }
  const a=bank(-1),b=bank(1);
  let depth=0;
  for(let t=-a.t;t<b.t;t+=.05)depth=Math.max(depth,-elevation(t));
  return {left:x-a.t,right:x+b.t,width:a.t+b.t,depth,slopes:[a.angle,b.angle]};
}
function stats(a){
  a.sort((x,y)=>x-y);
  return [a[0],a[a.length>>1],a.at(-1)].map(x=>+x.toFixed(2));
}

// Drive the ordinary input and collision step at 60 Hz. Fail on a ledge,
// an automatic sidestep, a submerged checkpoint or a false bank exit.
function traverse(actor,x,z,endX,endZ,swim) {
  const at=[x,z,endX,endZ].join(',');
  assert.ok(actor.restoreGroundPosition(x,z,0),'start '+at);
  const length=Math.hypot(endX-x,endZ-z),dx=(endX-x)/length,dz=(endZ-z)/length;
  const feet=actor.feet,save=new Vector3();
  actor.setMoveInput(dx,-dz);
  let along=0,deep=0,ticks=0;
  while(along<length){
    actor.updateMovement(1/60);
    assert.ok(!actor.jumping,'fall '+at);
    const travel=(feet.x-x)*dx+(feet.z-z)*dz;
    assert.ok(travel>along+.001 && Math.abs((feet.x-x)*dz-(feet.z-z)*dx)<.02,'blocked '+at);
    if(actor.immersion>deep){
      deep=actor.immersion;
      actor.getCheckpointPosition(save);
      assert.ok(save.y>=WATER_LEVEL,'submerged save '+at);
    }
    along=travel;
    assert.ok(++ticks<1900,'timeout '+at);
  }
  assert.ok(swim ? deep>=1.18 : !deep,'unexpected immersion '+at);
  assert.equal(actor.immersion,0,'wet exit '+at);
  assert.ok(actor.getCheckpointPosition(save).distanceTo(feet)<.001,'stale save '+at);
  return ticks/60;
}
function bothWays(actor,x,z,endX,endZ,swim) {
  const a=traverse(actor,x,z,endX,endZ,swim);
  const b=traverse(actor,endX,endZ,x,z,swim);
  return Math.max(a,b);
}

function valley(h,actor,origin,start) {
  const widths=[],slopes=[],seconds=[];
  let longer=0;
  for(let z=210;z<=630;z+=5){
    // The seed lies west of its divide in both regions.
    const x=origin+expeditionDivide(origin,z);
    const s=section(h,x,z,1,0);
    widths.push(s.width);slopes.push(...s.slopes);
    assert.ok(s.depth>1.65 && s.depth<4.8,'depth '+[x,z,s.depth]);
    seconds.push(bothWays(actor,s.left-5,z,s.right+5,z,true));
    if(z>=start && (z-start)%50===0){
      bothWays(actor,s.left-15,z,s.right+15,z,true);
      longer++;
    }
  }
  assert.ok(Math.min(...widths)>11 && Math.max(...widths)<31 && Math.max(...widths)-Math.min(...widths)>9);
  assert.ok(Math.min(...slopes)>7 && Math.max(...slopes)<38);
  assert.ok(longer>=8);
  return {crossings:2*widths.length,extended:2*longer,width:stats(widths),angle:stats(slopes),seconds:stats(seconds)};
}
function pools(h) {
  const depths=[];
  for(const g of RIVER_GORGES)for(const [tier,drop] of g.drops.entries()){
    const level=gorgePoolLevel(g,tier);
    const end=gorgePoolEnd(g,tier);
    let depth=0;
    for(let j=0;j<=40;j++){
      const z=drop.pool+(end-drop.pool)*j/40;
      const x=gorgeCenterX(g,z);
      if(gorgePoolSurface(x,z)!==level)continue;
      depth=Math.max(depth,level-h(x,z));
    }
    assert.ok(depth>1.65 && depth<3.5,'plunge basin '+[g.id,tier,depth]);
    assert.equal(level,drop.floorY+.62);
    // The approach and the lip centre at each ledge must retain their
    // elevated water contact. No jump in the incoming fall's bed.
    const x=gorgeCenterX(g,drop.pool);
    assert.equal(gorgePoolSurface(x,drop.pool),level);
    assert.ok(Math.abs(sampleContinentHeight(x,drop.pool)-drop.floorY)<.02,'impact '+g.id);
    depths.push(depth);
  }
  assert.equal(depths.length,12);
  return stats(depths);
}

for(const compact of [false,true]){
  const {xs,zs}=continentAxes(compact);
  const geo=terrainPlane(TERRAIN_W,TERRAIN_D,xs,zs,undefined,visualContinentHeight);
  const pos=geo.attributes.position;
  if(atlas){
    const a=atlas[+compact];
    assert.equal(a.length,pos.count);
    for(let i=0;i<a.length;i++)if(Number.isFinite(a[i]))assert.equal(pos.getY(i),a[i],'stale packet '+i);
  }
  const h=terrainSampler(geo,sampleContinentHeight);
  const actor=new GroundTravelController({camera:new PerspectiveCamera(),domElement:new EventTarget(),reduceMotion:true,visibleGround:h});
  actor.setEnabled(true);
  if(compact)actor.usePhoneCamera();
  try{
    const protectedPoints=baseline && unchanged(pos,baseline[+compact]);
    const west=valley(h,actor,75,245),east=valley(h,actor,300,220);
    const plunge=pools(h);
    const north=section(h,238,-111,0,1);
    const lake=section(h,210,-80,1,0);
    assert.ok(north.width>16 && north.width<24 && Math.max(...north.slopes)<35);
    assert.ok(lake.width>95 && lake.width<115 && lake.depth>4.65 && lake.depth<6);
    const dock=WATER_LEVEL-h(LAKE_LANDING.x,LAKE_LANDING.tip);
    assert.ok(dock>2.1 && dock<3.1);
    for(let i=0;i<=24;i++)for(let j=0;j<=32;j++){
      assert.ok(h(216.8+i*.1,-112.55+j*.1)<WATER_LEVEL-1.25,'blocked falls');
    }
    bothWays(actor,277.5,LAKE_AXIS,244,LAKE_AXIS,false);
    bothWays(actor,154.5,78,177,78,false);
    bothWays(actor,156,-124,158,-119,false);
    const swim=bothWays(actor,210,-43,210,-117,true);
    assert.equal(FORAGE_SITES.length,49);
    for(const {x,z,id} of FORAGE_SITES)assert.ok(h(x,z)>WATER_LEVEL+.6,id);
    for(const p of EXPEDITION_PLACES){
      assert.ok(Math.abs(h(p.x,p.z)-p.shelfY)<.02,p.id);
      for(let z=p.approachZ;z<=p.z;z+=.5)assert.ok(h(expeditionTrailX(p,z),z)>WATER_LEVEL+.85,p.id);
    }
    for(const p of FAR_SITES.filter(s=>s.z<0))assert.equal(Math.fround(h(p.x,p.z)),p.y,p.id);
    console.log('PASS',JSON.stringify({compact,protectedPoints,west,east,plunge,
      lake:[lake.width,lake.depth,north.width,dock,swim].map(x=>+x.toFixed(2))}));
  }finally{
    actor.dispose();geo.dispose();
  }
}
