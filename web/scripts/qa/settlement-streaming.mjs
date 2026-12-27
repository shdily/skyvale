// Measure the CPU part of first contact, before any shader or buffer upload.
// Run from web with node scripts/qa/settlement-streaming.mjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

function fingerprint(group) {
  const hash=createHash('sha256');
  group.traverse(o=>{
    hash.update(JSON.stringify([o.name,o.position,o.quaternion,o.scale,o.visible,o.castShadow,
      o.receiveShadow,o.matrixAutoUpdate,o.userData.dynamicMatrix]));
    if(!o.isMesh)return;
    for(const a of [o.geometry.index,...Object.values(o.geometry.attributes),o.instanceMatrix,o.instanceColor]) {
      if(a)hash.update(a.array);
    }
  });
  return hash.digest('hex');
}

const vite=await createWorldServer();
const navigatorDescriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
try {
  const { Settlements }=await vite.ssrLoadModule('/world/render/Settlements.ts');
  const { SETTLEMENTS }=await vite.ssrLoadModule('/world/graph/outerRanges.ts');
  // Force eviction to exercise cleanup on both geometry profiles.
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{deviceMemory:4}});
  for(const compact of [false,true]) for(const site of SETTLEMENTS) {
    const towns=new Settlements(compact);
    assert.equal(towns.prepareChartStep(true),false,'skip speculative builds on low memory');
    while(towns.prewarmStep()) { /* benchmark only the district */ }
    const market=site.id==='bell-market';
    const range=market?191:314;
    const region=towns.regions.find(r=>r.site.id===site.id);
    const tick=margin=>{
      const feet=new Vector3(site.x+(market?1:-1)*(site.halfX+range+margin),site.y,site.z);
      const start=performance.now();
      towns.update(feet,.05,false);
      return +(performance.now()-start).toFixed(2);
    };

    // Approach at full flight speed, with the same 50 ms simulation cap as the game.
    const times=[];
    for(let m=59.9;m>0;m-=24.8*.05) {
      times.push(tick(m));
      assert.equal(towns.group.children.length,0,'no partial district or premature reveal');
      if(region.scenery)break;
    }
    assert(times.length>1 && region.scenery && !region.building,'ready before entry');
    tick(0);
    assert.equal(towns.group.children.length,0);
    const revealMs=tick(-.1);
    const original=towns.group.getObjectByName(site.name);
    const expected=fingerprint(original);
    tick(71);
    assert.equal(original.parent,null);
    assert.equal(region.scenery,null);
    const warpMs=tick(-.1);
    assert.equal(fingerprint(towns.group.getObjectByName(site.name)),expected,'direct warp matches prepared district');
    tick(71);
    tick(50);
    assert(region.building);
    tick(-.1);
    assert.equal(fingerprint(towns.group.getObjectByName(site.name)),expected,'warp finishes pending work synchronously');

    // Cancel a partially built district. Its iterator must not resume or leak
    // resources when the player turns around or leaves the world.
    for(const exit of [false,true]) {
      tick(71);
      do tick(50); while(region.building && region.building.group.children.length<2);
      const partial=region.building;
      assert(partial);
      const released=new Map();
      partial.group.traverse(o=>{
        if(!o.isMesh)return;
        for(const resource of [o.geometry,o.material,...(o.isInstancedMesh?[o]:[])]) {
          if(released.has(resource))continue;
          released.set(resource,0);
          resource.addEventListener('dispose',()=>released.set(resource,released.get(resource)+1));
        }
      });
      if(exit)towns.dispose();
      else tick(71);
      assert.equal(region.building,null);
      assert.equal(partial.assembly.next().done,true);
      assert.equal(partial.group.children.length,0);
      assert(released.size>0);
      for(const count of released.values())assert.equal(count,1);
    }
    console.log(site.id, {compact,batches:times.length,peakStepMs:Math.max(...times),revealMs,warpMs});
  }

  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{deviceMemory:8,hardwareConcurrency:8}});
  const cached=new Settlements(false);
  while(cached.prepareChartStep(false)) assert.equal(cached.group.children.length,0);
  const [market,castle]=cached.regions;
  assert(market.scenery && !castle.scenery && !castle.building,'locked destinations stay unloaded');
  while(cached.prepareChartStep(true)) assert.equal(cached.group.children.length,0);
  const ready=castle.scenery;
  assert(ready);
  cached.update(new Vector3(castle.site.x,castle.site.y,castle.site.z),.016,false);
  assert.equal(ready.group.parent,cached.group,'warp attaches the prepared district');
  cached.dispose();
} finally {
  if(navigatorDescriptor)Object.defineProperty(globalThis,'navigator',navigatorDescriptor);
  else delete globalThis.navigator;
  await vite.close();
}
