// node --single-threaded --v8-pool-size=1 scripts/qa/harbor-faults.mjs [--before K43.bin] [--atlas CURRENT.bin]
// Compare the actual packed height grids and replay both directions on the rendered triangles.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PerspectiveCamera, Vector3 } from 'three';

function option(name) {
  const i=process.argv.indexOf(name);
  if (i<0) return;
  assert.ok(process.argv[i+1] && !process.argv[i+1].startsWith('--'),name);
  return process.argv[i+1];
}
const local=new URL('../../src/',import.meta.url);
const src=option('--web') ? pathToFileURL(resolve(option('--web'),'src')+'/') : local;
registerHooks({
  resolve(id,ctx,next) {
    if(!id.startsWith('@/')&&!(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href)))return next(id,ctx);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    if(ctx.parentURL?.endsWith('?before')&&/\/(macroTerrain|terrainRelief)\.ts$/.test(url.pathname))url.search='?before';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next) {
    if(!url.startsWith(src.href))return next(url,ctx);
    const relief=/\/terrainRelief\.ts(\?before)?$/.test(url);
    let text=readFileSync(relief ? new URL('world/render/terrainRelief.ts',local) : new URL(url),'utf8');
    // Isolate the K43 -> K44 comparison from the later southern inlet.
    // south-faults.mjs verifies that edit against this same K44 packet.
    if(url.endsWith('/frontierRelief.ts'))text=text.replace(
      /  let tide=z\+21\*roll\+10\*grain;[\s\S]*?return old\+\(h-old\)\*blend\(tide,474,546\)\+apron;/,
      '  return old+(h-old)*blend(z+21*roll+10*grain,474,546);');
    // Keep the entire preceding sampler intact except for the two approved factors.
    if(relief&&url.endsWith('?before')) {
      const west=' * MathUtils.smoothstep(x, -360, -354)';
      const north=' * (1 - skerries * (1 - MathUtils.smoothstep(-z + ravine, 101, 109)))';
      for(const [factor,old] of [[west,''],[north,''],['z < -101 + ravine','z < -101']]) {
        assert.equal(text.split(factor).length,2);
        text=text.replace(factor,old);
      }
    }
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {source,shortCircuit:true,format:'module'};
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({getContext:()=>({
  createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
})})};
const load=id=>import('@/world/render/'+id);
const { TERRAIN_CX,TERRAIN_W,TERRAIN_D,GROVE_BYTES }=await load('terrainAtlas');
const { packTerrain,unpackTerrain }=await load('terrainPacket');
const { gridSampler }=await load('terrainSampler');
const { cutDeckHeight }=await load('terrainRelief');
const { WORLD_ISLANDS }=await import('@/world/graph/worldContent');
const { FRONTIER_SITES,FRONTIER_TRAILS }=await import('@/world/graph/outerRanges');
const { WILD_CLEARINGS }=await load('wildClearings');
const { ROAMING_SPOTS }=await load('roamingCatalog');
const { SKY_PASSAGES }=await load('skyPassages');
const { RoamingPets }=await load('RoamingPets');
const hash=b=>createHash('sha256').update(b).digest('hex');
const original='681dc0461de434597777cafbc1005098e46cc54a68e98cb58a97a4af643f99c5';
const fixed='ef43c5f3fe4b092ce7b48a4a99dbc95e729a67588eee360b76709b79947ca17e';

async function scene(before) {
  const tag=before?'?before':'';
  const macro=await load('macroTerrain'+tag);
  const {GroundTravelController}=await load('GroundTravelController'+tag);
  const file=before&&option('--before');
  const packet=file?readFileSync(file):packTerrain(macro.bakeTerrainAtlas(),GROVE_BYTES);
  assert.equal(hash(packet),before?original:fixed);
  if(!before&&option('--atlas'))assert.equal(Buffer.compare(packet,readFileSync(option('--atlas'))),0);
  const buffer=unpackTerrain(packet.buffer.slice(packet.byteOffset,packet.byteOffset+packet.byteLength),GROVE_BYTES);
  assert.ok(buffer);
  const sample=macro.sampleContinentHeight;
  const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({x,z,ceiling:sample(x,z)+.32}));
  let offset=8+512*512*4;
  const grids=[false,true].map((compact,index)=>{
    const {xs,zs}=macro.continentAxes(compact),w=xs.length,n=w*zs.length;
    assert.equal(new Uint32Array(buffer,0,2)[index],n);
    const data=new Float32Array(buffer,offset,n);
    offset+=4*n;
    const x=i=>xs[i%w],z=i=>zs[Math.floor(i/w)];
    // NaN sentinels are the engine-dependent samples recalculated by terrainGrid.
    const getY=i=>Number.isNaN(data[i])?Math.fround(cutDeckHeight(x(i),z(i),sample(x(i),z(i)),cuts)):data[i];
    const ground=gridSampler(w-1,zs.length-1,{getX:i=>Math.fround(x(i)),getZ:i=>Math.fround(z(i)),getY},sample);
    return {x,z,data,getY,ground};
  });
  return {grids,sample,GroundTravelController,pigments:new Uint8Array(buffer,8,512*512*4),tail:new Uint8Array(buffer,offset)};
}
const old=await scene(true),now=await scene(false);
assert.deepEqual(now.tail,old.tail,'Meadow margins or grove candidates moved');
function band(x,z){
  if(x> -360&&x< -354&&z> -126&&z< -101)return 0;
  if(x> -289&&x< -198&&z> -109&&(z< -101||Math.abs(x+236)<4.5&&z< -93))return 1;
  return -1;
}
let colors=0;
for(let i=0;i<512*512;i++){
  const x=TERRAIN_CX+(i%512/511-.5)*TERRAIN_W,z=(Math.floor(i/512)/511-.5)*TERRAIN_D;
  const j=i*4;
  assert.equal(old.pigments[j+3],now.pigments[j+3],'Trail paint changed');
  const height=old.pigments[j]!==now.pigments[j]||old.pigments[j+1]!==now.pigments[j+1];
  const cavity=old.pigments[j+2]!==now.pigments[j+2];
  if(!height&&!cavity)continue;
  colors++;
  // Ambient occlusion uses exactly the centre and its four cardinal neighbours.
  if(height)assert.ok(band(x,z)>=0);
  if(cavity)assert.ok([[0,0],[-1,0],[1,0],[0,-1],[0,1]].some(([u,v])=>band(x+u*TERRAIN_W/511,z+v*TERRAIN_D/511)>=0));
}
assert.equal(colors,131);
const unchanged=(x,z)=>{
  assert.ok(Number.isFinite(x+z));
  assert.equal(now.sample(x,z),old.sample(x,z));
  for(let i=0;i<2;i++)assert.equal(now.grids[i].ground(x,z),old.grids[i].ground(x,z));
};
for(const {position:[x,,z]} of WORLD_ISLANDS)unchanged(x,z);
for(const {x,z} of [...FRONTIER_SITES,...ROAMING_SPOTS,...SKY_PASSAGES])unchanged(x,z);
for(const [x,z] of WILD_CLEARINGS)if(x!==-236||z!==-105)unchanged(x,z);
for(const path of FRONTIER_TRAILS)for(const [x,z] of path)unchanged(x,z);
// Sample around the root flares of all four pines on the neighbouring shelves.
for(const [x,z] of [[-250,-98],[-244,-96],[-228,-96],[-224,-98]]) {
  unchanged(x,z);
  for(let i=0;i<12;i++)unchanged(x+.7*Math.sin(i*Math.PI/6),z+.7*Math.cos(i*Math.PI/6));
}

function clearing(scene,index) {
  const x=-236,z=-105;
  const ground=scene.grids[index].ground,h=ground(x,z);
  assert.equal(scene.sample(x,z),old.sample(x,z));
  assert.ok(Math.abs(scene.sample(x,z)-h)<.88);
  for(let i=0;i<16;i++)for(const r of [.68,1.55,2.85]) {
    const angle=i*Math.PI/8;
    assert.ok(Math.abs(ground(x+r*Math.sin(angle),z+r*Math.cos(angle))-h)<.57*r+.08);
  }
  const pets=new RoamingPets(ground,Boolean(index),195773);
  try{
    const p=new Vector3(x,h,z);
    pets.update(1/60,p,false,'dusk','sunset',10);
    const visitor=pets.nearby(p);
    assert.equal(visitor?.id,'clearing:-236:-105');
    assert.ok(pets.setLock(visitor.id));
    const hit=pets.encounterFor(visitor,10);
    assert.equal(hit?.speciesId,visitor.speciesId);
    return hit;
  }finally{pets.dispose();}
}

const cases=[[-213.6,-99,0],[-213.6,-106,Math.PI],[-233,-99,0],[-233,-104,Math.PI],[-236,-99,0],[-236,-105,Math.PI],
  [-359,-116,Math.PI/2],[-361,-116,-Math.PI/2]];
function walk(scene,index,hz,[x,z,yaw]) {
  const compact=Boolean(index),visibleGround=scene.grids[index].ground;
  const camera=new PerspectiveCamera(49,compact?844/390:16/9,.5,1500);
  const g=new scene.GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:compact,visibleGround});
  if(compact)g.usePhoneCamera();
  assert.ok(g.restoreGroundPosition(x,z,yaw));
  g.setCameraView(.14,compact?7.12:10.1);
  g.setMoveInput(0,1);
  const p=g.getVisualPlayerPosition(new Vector3());
  let jump=0,air=0;
  for(let frame=0;frame<hz*1.3;frame++){
    const y=p.y;
    g.update(1/hz);
    g.getVisualPlayerPosition(p);
    jump=Math.max(jump,Math.abs(y-p.y));
    air=Math.max(air,Math.abs(p.y-visibleGround(p.x,p.z)));
  }
  g.dispose();
  return {jump,air,travel:(x-p.x)*Math.sin(yaw)+(z-p.z)*Math.cos(yaw)};
}
const report=[];
for(const [index,grid] of now.grids.entries()){
  const prior=old.grids[index],baked=[0,0],changed=[0,0];
  for(let i=0;i<grid.data.length;i++){
    const same=Object.is(grid.data[i],prior.data[i]);
    if(same&&(!Number.isNaN(grid.data[i])||prior.getY(i)===grid.getY(i)))continue;
    const area=band(grid.x(i),grid.z(i));
    assert.ok(area>=0,'Unrelated terrain sample changed at '+grid.x(i)+','+grid.z(i));
    if(!same)baked[area]++;
    changed[area]++;
  }
  assert.deepEqual(baked,index?[8,44]:[34,163]);
  assert.deepEqual(changed,index?[8,48]:[34,174]);
  assert.deepEqual(clearing(now,index),clearing(old,index));
  const priorWalk=walk(old,index,60,cases[0]);
  assert.ok(priorWalk.jump>1.9&&priorWalk.air>5,JSON.stringify(priorWalk));
  const runs=[];
  for(const hz of [30,60])for(const route of cases){
    const result=walk(now,index,hz,route);
    assert.ok(result.travel>6.5&&result.jump*hz<18&&result.air<.001,JSON.stringify({index,hz,route,result}));
    runs.push(result);
  }
  report.push({compact:!!index,baked,changed,priorWalk,runs:runs.length,air:Math.max(...runs.map(r=>r.air)),
    maxStep60:Math.max(...runs.slice(cases.length).map(r=>r.jump))});
}
console.log(JSON.stringify({original,fixed,colors,report}));
