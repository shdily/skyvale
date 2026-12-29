// node --single-threaded --v8-pool-size=1 scripts/qa/south-faults.mjs [--before K44.bin] [--atlas K45.bin]
// CPU only. Cover the full coast, both displaced grids and real two-way travel.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PerspectiveCamera,Vector3 } from 'three';

function option(name){
  const i=process.argv.indexOf(name);
  if(i<0)return;
  assert.ok(process.argv[i+1]&&!process.argv[i+1].startsWith('--'),name);
  return process.argv[i+1];
}
const local=new URL('../../src/',import.meta.url);
const src=option('--web')?pathToFileURL(resolve(option('--web'),'src')+'/'):local;
registerHooks({
  resolve(id,ctx,next){
    if(!id.startsWith('@/')&&!(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href)))return next(id,ctx);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    if(ctx.parentURL?.endsWith('?k44')&&/\/(macroTerrain|terrainRelief|frontierRelief)\.ts$/.test(url.pathname))url.search='?k44';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const relief=/\/frontierRelief\.ts(\?k44)?$/.test(url);
    let text=readFileSync(relief?new URL('world/render/frontierRelief.ts',local):new URL(url),'utf8');
    if(relief&&url.endsWith('?k44')){
      const inlet=/  let tide=z\+21\*roll\+10\*grain;[\s\S]*?return old\+\(h-old\)\*blend\(tide,474,546\)\+apron;/;
      assert.match(text,inlet);
      text=text.replace(inlet,'  return old+(h-old)*blend(z+21*roll+10*grain,474,546);');
    }
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {source,format:'module',shortCircuit:true};
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({getContext:()=>({
  createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
})})};
const load=id=>import('@/world/render/'+id);
const {TERRAIN_CX,TERRAIN_W,TERRAIN_D,GROVE_BYTES}=await load('terrainAtlas');
const {packTerrain,unpackTerrain}=await load('terrainPacket');
const {terrainNoise}=await load('terrainNoise');
const {gridSampler}=await load('terrainSampler');
const {cutDeckHeight}=await load('terrainRelief');
const {WORLD_ISLANDS}=await import('@/world/graph/worldContent');
const {FRONTIER_SITES,FRONTIER_TRAILS,FRONTIER_BOUNDS}=await import('@/world/graph/outerRanges');
const {ROAMING_SPOTS}=await load('roamingCatalog');
const {WILD_CLEARINGS}=await load('wildClearings');
const {RoamingPets}=await load('RoamingPets');
const {SKY_PASSAGES}=await load('skyPassages');
const k44='ef43c5f3fe4b092ce7b48a4a99dbc95e729a67588eee360b76709b79947ca17e';
const k45='268ded3520fc518ca890360d2aabbbb320a314962e9897c8ce79ef06c7d74e42';
const hash=data=>createHash('sha256').update(data).digest('hex');
async function coast(before){
  const tag=before?'?k44':'';
  const {sampleContinentHeight:height,bakeTerrainAtlas,continentAxes}=await load('macroTerrain'+tag);
  const {GroundTravelController:Actor}=await load('GroundTravelController'+tag);
  const file=before&&option('--before');
  const bytes=file?readFileSync(file):packTerrain(bakeTerrainAtlas(),GROVE_BYTES);
  assert.equal(hash(bytes),before?k44:k45);
  if(!before&&option('--atlas'))assert.equal(Buffer.compare(bytes,readFileSync(option('--atlas'))),0);
  const raw=unpackTerrain(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),GROVE_BYTES);
  assert.ok(raw);
  const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({x,z,ceiling:height(x,z)+.32}));
  let offset=8+512*512*4;
  const grids=[false,true].map((compact,index)=>{
    const {xs,zs}=continentAxes(compact),w=xs.length,n=w*zs.length;
    assert.equal(new Uint32Array(raw,0,2)[index],n);
    const data=new Float32Array(raw,offset,n);
    offset+=4*n;
    const x=i=>xs[i%w],z=i=>zs[Math.floor(i/w)];
    const y=i=>Number.isNaN(data[i])?Math.fround(cutDeckHeight(x(i),z(i),height(x(i),z(i)),cuts)):data[i];
    const ground=gridSampler(w-1,zs.length-1,{getX:i=>Math.fround(x(i)),getZ:i=>Math.fround(z(i)),getY:y},height);
    return {x,z,y,data,ground};
  });
  return {height,Actor,grids,pigment:new Uint8Array(raw,8,512*512*4),tail:new Uint8Array(raw,offset)};
}
const old=await coast(true),now=await coast(false);
assert.deepEqual(old.tail,now.tail,'Margins or grove sequence changed');
// Use the old warped coordinate at the exact cut, independently of the
// corrective profile. Only a pre-existing overhang can move a vertex.
function allowed(x,z){
  if(z<=470||z>=482)return false;
  return 470+21*(terrainNoise(x*.026,470*.038)-.5)+10*(terrainNoise(x*.103,470*.091)-.5)>474;
}
let pixels=0;
for(let i=0;i<512*512;i++){
  const j=i*4;
  const x=TERRAIN_CX+(i%512/511-.5)*TERRAIN_W,z=(Math.floor(i/512)/511-.5)*TERRAIN_D;
  assert.equal(old.pigment[j+3],now.pigment[j+3],'Trail pigment moved');
  const height=old.pigment[j]!==now.pigment[j]||old.pigment[j+1]!==now.pigment[j+1];
  const ao=old.pigment[j+2]!==now.pigment[j+2];
  if(height)assert.ok(allowed(x,z));
  if(ao)assert.ok([[0,0],[-1,0],[1,0],[0,-1],[0,1]].some(([u,v])=>allowed(x+u*TERRAIN_W/511,z+v*TERRAIN_D/511)));
  if(height||ao)pixels++;
}
let coastSamples=0,was=0,current=0;
for(let x=FRONTIER_BOUNDS.minX;x<=FRONTIER_BOUNDS.maxX;x+=.5){
  for(const z of [469.99999,470,482,482.00001])assert.equal(now.height(x,z),old.height(x,z));
  const north=old.height(x,469.99999);
  was=Math.max(was,Math.abs(north-old.height(x,470.00001)));
  current=Math.max(current,Math.abs(north-now.height(x,470.00001)));
  coastSamples++;
}
assert.equal(coastSamples,3069);
assert.equal(pixels,723);
assert.ok(was>3.18&&current<.00008);
const unchanged=(x,z)=>{
  assert.ok(Number.isFinite(x+z));
  assert.equal(old.height(x,z),now.height(x,z));
  for(let i=0;i<2;i++)assert.equal(old.grids[i].ground(x,z),now.grids[i].ground(x,z));
};
for(const {position:[x,,z]} of WORLD_ISLANDS)unchanged(x,z);
for(const {x,z} of [...FRONTIER_SITES,...ROAMING_SPOTS,...SKY_PASSAGES])unchanged(x,z);
for(const path of FRONTIER_TRAILS)for(const [x,z] of path)unchanged(x,z);
const clearings=WILD_CLEARINGS.filter(([,z])=>z>460&&z<492);
assert.equal(clearings.length,10);
function wildlife(scene,index,x,z){
  const ground=scene.grids[index].ground,y=ground(x,z);
  assert.ok(Math.abs(scene.height(x,z)-y)<.88);
  for(let i=0;i<16;i++)for(const r of [.68,1.55,2.85]){
    const a=i*Math.PI/8;
    assert.ok(Math.abs(ground(x+r*Math.sin(a),z+r*Math.cos(a))-y)<.57*r+.08);
  }
  const pets=new RoamingPets(ground,Boolean(index),195773);
  try{
    const point=new Vector3(x,y,z);
    pets.update(1/60,point,false,'dusk','sunset',10);
    const visitor=pets.nearby(point);
    assert.equal(visitor?.id,'clearing:'+x+':'+z);
    assert.ok(pets.setLock(visitor.id));
    const hit=pets.encounterFor(visitor,10);
    assert.equal(hit?.speciesId,visitor.speciesId);
    return hit;
  }finally{pets.dispose();}
}
function walk(scene,index,hz,x,north){
  const compact=Boolean(index),visibleGround=scene.grids[index].ground;
  const camera=new PerspectiveCamera(49,compact?844/390:16/9,.5,1500);
  const g=new scene.Actor({camera,domElement:new EventTarget(),reduceMotion:compact,visibleGround});
  if(compact)g.usePhoneCamera();
  const z=north?471.7:468.3;
  assert.ok(g.restoreGroundPosition(x,z,north?0:Math.PI));
  g.setCameraView(.14,compact?7.12:10.1);
  g.setMoveInput(0,1);
  const p=g.getVisualPlayerPosition(new Vector3());
  let jump=0,air=0;
  for(let i=0;i<hz*.8;i++){
    const prev=p.y;
    g.update(1/hz);
    g.getVisualPlayerPosition(p);
    air=Math.max(air,Math.abs(p.y-visibleGround(p.x,p.z)));
    jump=Math.max(jump,Math.abs(prev-p.y));
  }
  g.dispose();
  return {travel:(north?-1:1)*(p.z-z),jump,air};
}
const report=[];
for(const [index,grid] of now.grids.entries()){
  const prior=old.grids[index];
  let baked=0,changed=0,maxRise=0,runs=0,step60=0;
  for(let i=0;i<grid.data.length;i++){
    const same=Object.is(grid.data[i],prior.data[i]);
    if(same&&(!Number.isNaN(grid.data[i])||prior.y(i)===grid.y(i)))continue;
    assert.ok(allowed(grid.x(i),grid.z(i)),'Drift at '+grid.x(i)+','+grid.z(i));
    if(!same)baked++;
    changed++;
    maxRise=Math.max(maxRise,Math.abs(grid.y(i)-prior.y(i)));
  }
  assert.equal(baked,index?191:567);
  assert.equal(changed,baked);
  assert.ok(maxRise<(index?5.42:9.94));
  for(const [x,z] of clearings)assert.deepEqual(wildlife(now,index,x,z),wildlife(old,index,x,z));
  for(const x of [-515,-496.6,-115,153,728,846]){
    assert.ok(walk(old,index,60,x,true).travel<1.8,'Expected old blockage at '+x);
    for(const north of [false,true])for(const hz of [30,60]){
      const run=walk(now,index,hz,x,north);
      assert.ok(run.travel>3.9&&run.air<.001&&run.jump*hz<10,JSON.stringify({index,north,hz,x,run}));
      if(hz===60)step60=Math.max(step60,run.jump);
      runs++;
    }
  }
  report.push({compact:Boolean(index),baked,changed,maxRise,runs,step60});
}
console.log(JSON.stringify({k44,k45,pixels,coastSamples,was,current,clearings:clearings.length,report}));
