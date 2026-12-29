#!/usr/bin/env node
// node --single-threaded scripts/qa/visiting-shore.mjs [--pack <pack directory>]
// Real meshes and motions. Texture metadata only, no canvas, GL or live storage.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as T from 'three';
import { basisAsset, extensionsFor, installBasisFixture } from './hd-basis.mjs';

const require = createRequire(import.meta.url);
const src = fileURLToPath(new URL('../../src/', import.meta.url));
const path = process.argv[2]==='--pack' ? process.argv[3] : process.argv[2];
if (process.argv[2]==='--pack') assert(path,'Missing --pack directory');
const pack = path && resolve(path);
const base = 'https://fixture.local/pack/';
const manifest = pack && readFileSync(join(pack,'pack-manifest.json'));
const digest = manifest && createHash('sha256').update(manifest).digest('hex');
const files = new Map([[base+'pack-manifest.json', manifest]]);
globalThis.self = globalThis;
globalThis.Image = class { height = 1; set src(_v) { queueMicrotask(()=>this.onload()); } };
globalThis.createImageBitmap = async () => ({width:1,height:1,close(){}});
globalThis.matchMedia = () => ({matches:false,addEventListener(){},removeEventListener(){}});
globalThis.localStorage = {getItem:()=>null,setItem(){},removeItem(){}};
const originalFetch = globalThis.fetch;
globalThis.fetch = async input => {
  const url = input.url ?? String(input);
  if (url.startsWith('blob:')) return originalFetch(input);
  assert(files.has(url),'Unexpected asset request');
  return new Response(files.get(url));
};

function modules(tier) {
  const cache = new Map();
  function load(folder, name) {
    if (name === 'three') return T;
    if (name.endsWith('?url')) return basisAsset(name);
    if (name.startsWith('@/')) name = join(src,name.slice(2));
    if (!name.startsWith('.') && !name.startsWith(src)) return require(name);
    const path = resolve(folder,name);
    if (name.endsWith('.json')) return require(path);
    if (cache.has(path)) return cache.get(path);
    const source = readFileSync(path+'.ts','utf8').replaceAll('import.meta.url','undefined')
      .replaceAll('import.meta.env','undefined');
    const js = ts.transpileModule(source,{compilerOptions:{
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true,
    }}).outputText;
    const target = {};
    cache.set(path,target);
    const run = new Function('exports','require','__SKYVALE_ASSET_TIER__','__SKYVALE_HD_MANIFEST__',
      '__SKYVALE_HD_DIGEST__','document',js);
    run(target,id=>load(dirname(path),id),tier,base+'pack-manifest.json',digest,
      path.endsWith('assetRegistry') ? {baseURI:base} : undefined);
    return target;
  }
  return name => load(join(src,'world/nodes'),'./'+name);
}
globalThis.window=Object.assign(new EventTarget(),{innerHeight:960});
const publicLoad=modules('oss');
await publicLoad('assetRegistry').initAssetRegistry();
publicLoad('../render/pbrMaterials').getGroundContactAoTexture=()=>null;
publicLoad('../../scene3d/shared/studioKit').getGlowOrbTexture=()=>null;
const { PlayerAdventurer }=publicLoad('PlayerAdventurer');
const { prepareTraveller }=publicLoad('art/travellerMesh');
const style=publicLoad('../rpg/travellers').TRAVELLERS.find(t=>t.id==='reef');
await prepareTraveller(style.id);
const scene=new T.Scene(), camera=new T.PerspectiveCamera(47,1.78,.025,110);
const hero=new PlayerAdventurer(false,style.id,{...style,entityId:style.id});
const rest={speed:0,strafe:0,climb:0,forward:0,walked:0,dodgeProgress:0,heading:0,yawRate:0,turn:0,grounded:true,slip:0};
const origin=new T.Vector3(), point=new T.Vector3();
scene.add(hero.group);
for(let i=0;i<8;i++) hero.updateGround(1/60,origin,0,rest);
assert(hero.ready);
const water={
  sampleVisualGround:(x,z)=>.021*x-Math.min(2.8,.48*Math.max(0,z-1.04)),
  waterHeight:()=>-.36,immersion:0,
};
const samples={
  recall:[0,.4,1.15,1.83,2.18],
  call:[0,.42,1.08,1.2,1.64,2.4],
  spray:[0,.42,1.08,1.55,1.82,2.25,3.55,3.85,4.32,4.67,5],
  plunge:[0,.42,1.02,1.4,1.83,2.21,2.58,2.86,3.18,3.42,4.28,4.9,5.26,5.52],
};

async function verify(hdTier) {
  const load=hdTier ? modules('hd-only') : publicLoad;
  const hd=load('hdActors'), catalog=load('assetRegistry');
  if(hdTier) await catalog.initAssetRegistry();
  const {EXPANDED_SPECIES:species}=load('../rpg/petStats');
  const {VisitingPartner}=load('VisitingPartner');
  const {PARTNER_ACTION_SECONDS}=load('partnerActions');
  const {PartnerScene}=load('../render/partnerScene');
  const {getPartnerContact}=load('partnerContact');
  assert.equal(new Set(species.map(s=>s.id)).size,87);
  let basis, detach;
  if(hdTier) {
    detach=hd.configureHdRenderer({extensions:extensionsFor('etc'),capabilities:{maxTextureSize:4096},
      properties:{get:()=>({})},initTexture(){},compile(){}},scene,camera);
    const models=species.map(s=>catalog.getHdModel(s.id)).filter(Boolean);
    assert(models.length);
    for(const m of models) for(const lod of [m.lod0,m.lod1]) {
      files.set(new URL(lod.url.split('/').map(encodeURIComponent).join('/'),base).href,readFileSync(join(pack,lod.url)));
    }
    await hd.prepareHd(models[0].entityId);
    basis=installBasisFixture();
  }
  const ps=new PartnerScene(camera,water,()=>true,()=>{});
  scene.add(ps.group);
  const result={visitors:0,grounded:0,hover:0,actions:0,frames:0,landings:0,anchors:0,
    maxGap:0,maxCenter:0,maxNozzle:0,maxSplash:0,pauses:0,released:0,cheers:0,lodNear:0,lodFar:0};
  // Reconstruct every visible vertex independently of the support palette.
  function measure(actor,frame,id) {
    let low=Infinity,high=-Infinity,gap=Infinity,nozzle=Infinity,joint;
    actor.group.traverseVisible(mesh=>{
      if (!mesh.isSkinnedMesh) return;
      const {position,skinIndex,skinWeight}=mesh.geometry.attributes;
      for(let i=0;i<position.count;i++) {
        mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
        low=Math.min(low,point.y); high=Math.max(high,point.y);
        gap=Math.min(gap,point.y-water.sampleVisualGround(point.x,point.z));
        const distance=point.distanceTo(frame.mouth);
        if(distance<nozzle) {
          nozzle=distance;
          joint=Array.from({length:4},(_,k)=>skinWeight.getComponent(i,k)>0 && mesh.skeleton.bones[skinIndex.getComponent(i,k)])
            .some(b=>b&&(b.name==='head'||b.userData.fieldRole==='head'));
        }
      }
    });
    const center=Math.abs(frame.position.y+actor.centerY-(low+high)*.5);
    assert(center<1e-5,id+' camera centre '+center);
    assert(Math.abs(ps.target.y-(low+high)*.5)<1e-5,id+' camera aim');
    result.maxCenter=Math.max(result.maxCenter,center);
    assert(gap>-.001,id+' buried '+frame.time+' '+gap);
    if(frame.action==='spray'){
      if(actor.body.hover) assert(gap>.03,id+' lost lift '+gap);
      else {
        assert(Math.abs(gap)<.001,id+' unplanted '+gap);
        result.maxGap=Math.max(result.maxGap,Math.abs(gap));
      }
      assert(joint && nozzle<1e-6 && frame.mouth.y>frame.waterY,id+' nozzle '+nozzle+' '+joint);
      result.maxNozzle=Math.max(result.maxNozzle,nozzle);
      result.anchors++;
    } else if(Math.abs(frame.time-2.58)<1e-8) {
      const splash=Math.abs(low-frame.waterY);
      assert(splash<.001 && frame.splash>.99,id+' splash '+splash);
      result.maxSplash=Math.max(result.maxSplash,splash);
      result.landings++;
    } else if(Math.abs(frame.time-2.86)<1e-8) {
      assert(low<frame.waterY-.005,id+' did not enter water '+(low-frame.waterY));
    }
  }
  try {
    for(const compact of [false,true]){
      const visitor=new VisitingPartner(water,compact);
      hero.group.add(visitor.group);
      camera.position.set(.15,2.6,compact ? -62 : -5);camera.lookAt(0,.7,0);camera.updateMatrixWorld();
      for(const {id,height,shape} of species){
        if(hdTier&&!catalog.getHdModel(id)) continue;
        visitor.select(id,!compact,'first');
        const other=visitor.sceneActor, first=visitor.group.children[0];
        visitor.select(id,compact,'second');
        const actor=visitor.sceneActor;
        assert(actor && actor!==other && !first.parent);
        visitor.select(id,compact,'second');
        assert.equal(actor,visitor.sceneActor);
        assert.equal(actor.body.height,height);
        assert.equal(actor.body.hover,['fish','shark','bird','bug'].includes(shape)||
          (!actor.hd && ['jelly','sprout','wisp'].includes(shape)),id);
        if(!hdTier) {
          const mesh=visitor.group.children[0];
          assert.equal(mesh.geometry.attributes.position.array,first.geometry.attributes.position.array);
          assert.notEqual(mesh.geometry.attributes.color.array,first.geometry.attributes.color.array);
          assert.notEqual(mesh.skeleton,first.skeleton);
        }
        await hd.waitForHdActors();
        for(let i=0;i<16;i++) visitor.update(1/60,compact);
        assert(visitor.ready);
        if(hdTier){
          const levels=actor.hd.root.children.filter(n=>n.getObjectByProperty('isSkinnedMesh',true));
          assert.equal(levels.length,2);
          assert(levels[Number(compact)].visible && !levels[Number(!compact)].visible,id+' LOD');
          result[compact?'lodFar':'lodNear']++;
        }
        result.visitors++; result[actor.body.hover?'hover':'grounded']++;
        const group=visitor.group, scale=group.scale.clone(), current=group.children[0];
        for(const [action,times]of Object.entries(samples)){
          assert.equal(ps.begin(action,actor,hero),undefined,id+' '+action);
          let previous=0;
          for(const t of times){
            ps.restore();
            const dt=t-previous; previous=t;
            hero.updateGround(Math.min(.1,dt),origin,0,rest);
            visitor.update(dt,compact);
            scene.updateMatrixWorld(true);
            const home=group.position.clone(), q=group.quaternion.clone();
            ps.update(hero,actor,dt,compact);
            scene.updateMatrixWorld(true);
            assert(Number.isFinite(ps.signal.hand.lengthSq()) && ps.signal.hand.y>.35,id);
            assert.equal(group.parent,hero.group);
            assert.equal(group.children[0],current);
            assert(group.scale.equals(scale));
            if(action==='call'&&t===.42 || action==='recall'&&t===1.83) assert(!group.visible,id+' remained visible');
            if(ps.frame){
              const f=ps.frame;
              assert(f.position.distanceTo(group.getWorldPosition(point))<1e-6);
              assert(Math.abs(f.direction.length()-1)<1e-6);
              if(action==='spray'?[1.82,2.25,3.55].includes(t):[1.4,2.58,2.86,4.28].includes(t))
                measure(actor,f,id);
              if(t===2.25||t===2.58){
                const mouth=f.mouth.clone();
                ps.restore();
                ps.update(hero,actor,0,compact);
                assert(ps.frame.mouth.distanceTo(mouth)<1e-5,id+' paused pose drift');
                result.pauses++;
              }
            }
            ps.restore();
            assert(home.distanceTo(group.position)<1e-7&&Math.abs(q.dot(group.quaternion))>1-1e-8,id+' restore');
            result.frames++;
          }
          assert(!ps.active && ps.resting===(action==='recall') && group.visible,id+' did not finish');
          result.actions++;
        }
        assert.equal(ps.begin('spray',actor,hero),undefined);
        const before=[];
        group.traverse(n=>before.push([n,n.position.clone(),n.quaternion.clone(),n.scale.clone(),n.visible]));
        ps.update(hero,actor,1.54,compact);
        ps.cancel();
        for(const [node,p,q,s,visible]of before){
          assert(node.position.distanceTo(p)<1e-7&&node.quaternion.equals(q)&&
            node.scale.distanceTo(s)<1e-7&&node.visible===visible,id+' pose survived cancellation '+node.name);
        }
        visitor.play('cheer');
        visitor.update(.5*PARTNER_ACTION_SECONDS.cheer,compact);
        assert.equal(visitor.partnerAction,'cheer');
        assert(Math.abs(visitor.partnerPhase-.5)<1e-8 && !getPartnerContact(group));
        visitor.update(.5*PARTNER_ACTION_SECONDS.cheer+1e-8,compact);
        assert(!visitor.partnerAction && visitor.sceneActor===actor);
        result.cheers++;
        visitor.play('pet');
        visitor.update(.42,false);
        assert(getPartnerContact(group));
        if (hdTier) {
          // Force a LOD transition during touch and reject stale skin markers.
          camera.position.z=compact ? -5 : -62;
          camera.updateMatrixWorld();
          for(let i=0;i<14;i++) {
            visitor.update(1/60,false);
            const mark=getPartnerContact(group);
            assert(mark?.target.castShadow,id+' inactive touch mesh');
          }
          camera.position.z=compact ? -62 : -5;
          camera.updateMatrixWorld();
        }
        visitor.select();
        assert(!visitor.sceneActor&&!visitor.ready&&!group.children.length&&!current.parent&&!getPartnerContact(group));
        result.released++;
      }
      visitor.dispose();visitor.group.removeFromParent();
    }
    if(!hdTier) assert.equal(result.visitors,174);
    assert(result.landings===result.visitors&&result.anchors===result.visitors*3);
    assert(result.actions===result.visitors*4 && result.released===result.visitors);
    console.log(hdTier?'hd':'oss',JSON.stringify(result));
  } finally {
    ps.dispose();
    hd.disposeHdPool();
    detach?.();
    basis?.restore();
  }
}
try {
  await verify(false);
  if(pack) await verify(true);
} finally {hero.dispose();}
