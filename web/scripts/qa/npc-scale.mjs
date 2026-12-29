// node --single-threaded scripts/qa/npc-scale.mjs [--pack <directory>]
// CPU only. Exercise live skeletons and both settlement wardrobes without drawing.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { relative, resolve, isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import residents from '../../src/world/rpg/residents.json' with {type:'json'};

const src=new URL('../../src/',import.meta.url);
const {values}=parseArgs({options:{pack:{type:'string'}}});
const bank=new Map();
if (values.pack) {
  const pack=resolve(values.pack);
  const manifest=JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8'));
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser=>({name:'CPU_resident',beforeRoot() {
    for (const mesh of parser.json.meshes) for (const part of mesh.primitives) delete part.material;
  }}));
  for (const model of manifest.models.filter(m=>m.kind==='npc')) {
    const levels=[];
    for (const file of [model.lod0,model.lod1]) {
      const path=resolve(pack,file.url);
      const rel=relative(pack,path);
      assert(!rel.startsWith('..') && !isAbsolute(rel));
      const data=readFileSync(path);
      const asset=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
      asset.scene.name='resident-lod-'+levels.length;
      levels.push(asset);
    }
    bank.set(model.entityId,{model,levels,ready:Promise.resolve()});
  }
}
globalThis.residentBank=bank;
const fixtures={
  'world/nodes/assetRegistry.ts':`
    export const ASSET_TIER='overlay',getHdModels=()=>[],
      getHdModel=id=>globalThis.testHdResidents?globalThis.residentBank.get(id)?.model:undefined;`,
  'world/nodes/hdAssets.ts':`
    export class HdAssets { dispose(){} }
    export class HdContext {
      constructor(_,view){this.view=view}
      retain(model){return globalThis.residentBank.get(model.entityId)}
      release(){} dispose(){}
    }
    export const hdStep=(_,f)=>Promise.resolve().then(f);`,
  'world/nodes/hdPainterlyBridge.ts':`
    import {Mesh,ShaderMaterial} from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export const createHdContact=()=>new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}));`,
};
const hooks=registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') || id.startsWith('file:')) {
      const file=new URL(id,ctx.parentURL??src);
      for (const suffix of ['.ts','/index.ts']) {
        const url=new URL(file.href+suffix);
        if (existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    const replacement=fixtures[url.slice(src.href.length)];
    if (replacement) return module(replacement);
    if (url.endsWith('?url')) return module('export default '+JSON.stringify(url));
    const code=readFileSync(new URL(url),'utf8');
    if (url.endsWith('.json')) return module('const data='+code+';export default data;export const {palettes}=data;');
    if (!url.endsWith('.ts')) return next(url,ctx);
    return module(stripTypeScriptTypes(code.replaceAll('import.meta.env','({DEV:false,MODE:"production"})'),{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id,src));
const {Settlements}=await load('render/Settlements');
const {NpcNode}=await load('nodes/NpcNodes');
const hd=await load('nodes/hdActors');
const camera=new T.PerspectiveCamera(),scene=new T.Scene();
const detach=hd.configureHdRenderer({compile(){},initTexture(){},properties:{get:()=>({})}},scene,camera);
hd.setHdFailureHandler(error=>{throw error;});
const stats={npc:0,packed:0,street:0,children:0,levels:0,poses:0,minEye:Infinity,maxEye:0,
  maxSole:0,minMarkerGap:Infinity,maxLabelError:0};
const v=new T.Vector3(), eye=new T.Vector3();
const close=(x,y,limit,message)=>assert(Math.abs(x-y)<limit,message+' '+(x-y));
function adult(height) {
  stats.minEye=Math.min(stats.minEye,height);
  stats.maxEye=Math.max(stats.maxEye,height);
  assert(height>=1.54 && height<=1.76,'adult eye height '+height);
}
function contact(y,floor) {
  stats.maxSole=Math.max(stats.maxSole,Math.abs(y-floor));
  close(y,floor,.002,'sole');
}
function silhouette(root,floor) {
  let low=Infinity,top=-Infinity;
  root.traverseVisible(mesh=>{
    if (!mesh.isMesh) return;
    for (let i=0;i<mesh.geometry.attributes.position.count;i++) {
      const y=mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld).y;
      low=Math.min(low,y);
      top=Math.max(top,y);
    }
  });
  contact(low,floor);
  return top;
}
async function guide(def,packed,compact) {
  const floor=2.75;
  const actor=new NpcNode({...def,position:[3,0,-6]},false,compact,()=>floor);
  scene.add(actor.group);
  const listener=new T.Vector3(3,floor,-3.7);
  const gaze=listener.clone().add(new T.Vector3(0,1.61,0));
  const label=actor.labelAnchor.clone();
  const levels=new Set();
  try {
    await hd.waitForHdActors();
    assert.equal(!!actor.hd,packed);
    for (const distance of packed?[4,92,4]:[4]) {
      camera.position.set(3,floor+1.61,-6+distance);
      camera.updateMatrixWorld(true);
      for (let i=0;i<48;i++) {
        actor.setReduceMotion(i>=40);
        actor.update(1/60,listener,i>=18 && i<40,gaze);
        scene.updateMatrixWorld(true);
        assert.equal(actor.group.position.y,floor);
        assert(actor.eyePosition(eye).isVector3 && Number.isFinite(eye.length()));
        assert(actor.approachView().lookAt.distanceTo(eye)<1e-6);
        stats.maxLabelError=Math.max(stats.maxLabelError,actor.labelAnchor.distanceTo(label));
        stats.poses++;
        if (![15,33,47].includes(i)) continue;
        if (i!==33) adult(eye.y-floor);
        const root=packed?actor.hd.handle.root.children.find(c=>c.visible&&c.name.startsWith('resident-lod-')):actor.bodyRoot;
        assert(root);
        levels.add(root.name);
        const crown=silhouette(root,floor);
        const marker=actor.marker.getWorldPosition(v).y;
        const gap=marker-.149*actor.marker.scale.y-crown;
        stats.minMarkerGap=Math.min(stats.minMarkerGap,gap);
        assert(gap>.015 && label.y>marker+.2,'marker obscured');
      }
    }
    assert.equal(levels.size,packed?2:1);
    stats.levels+=levels.size;
    if (packed) stats.packed++; else stats.npc++;
  } finally {actor.group.removeFromParent();actor.dispose();}
}

// Only vertices on the actual boot soles are needed to verify an entire
// stride. The baked wardrobe and its bind pivots stay shared across residents.
const soles=new Map();
function streetFeet(model,floor) {
  const geometry=model.geometry;
  let ids=soles.get(geometry);
  if (!ids) {
    ids=[];
    const {position,skinIndex}=geometry.attributes;
    for (let i=0;i<position.count;i++) {
      if (position.getY(i)<.001 && [11,14].includes(skinIndex.getX(i))) ids.push(i);
    }
    assert(ids.length);
    soles.set(geometry,ids);
  }
  let lowest=Infinity;
  for (const i of ids) lowest=Math.min(lowest,model.getVertexPosition(i,v).applyMatrix4(model.matrixWorld).y);
  contact(lowest,floor);
}
function street(compact) {
  const town=new Settlements(compact);
  try {
    for (const region of town.regions) {
      town.updatePeople(region,0);
      const crowd=region.crowd;
      for (const actor of crowd.people) {
        const person=actor.person, model=region.rigs[person.slot];
        assert.equal(model.userData.citizenId,person.id);
        const scale=model.scale.clone();
        for (let i=0;i<18;i++) {
          const walking=i>0 && i<=14;
          const pose={...actor,blend:walking?1:0,stride:i*Math.PI/7,action:walking?'walk':'listen',
            addressed:i>14,emphasis:i>14?1:0,reply:(i-14)*.3};
          model.perform(pose,i*.16,i===0);
          model.updateMatrixWorld(true);
          assert(model.scale.equals(scale));
          assert(town.citizenEye(person,eye));
          assert(eye.distanceTo(model.getObjectByName('eyes').getWorldPosition(v))<1e-6);
          if (i===0) {
            const height=eye.y-actor.y;
            close(height,actor.eyeHeight,.025,'wardrobe eye');
            if (actor.manner==='child') {
              stats.children++;
              assert(height>=1.1 && height<1.4);
            } else adult(height);
          }
          streetFeet(model,actor.y);
          stats.poses++;
        }
        model.visible=false;
        assert.equal(town.citizenEye(person,eye),false);
        model.visible=true;
        stats.street++;
      }
    }
  } finally {town.dispose();soles.clear();}
}

try {
  for (const compact of [false,true]) {
    globalThis.testHdResidents=false;
    for (const def of residents) await guide(def,false,compact);
    street(compact);
    globalThis.testHdResidents=true;
    for (const def of residents) if (bank.has(def.id)) await guide(def,true,compact);
  }
  assert.equal(stats.npc,residents.length*2);
  assert.equal(stats.packed,bank.size*2);
  assert.equal(stats.street,124);
  assert(stats.children>0 && stats.maxLabelError===0);
  console.log('NPC scale PASS',stats);
} finally {
  detach();
  hd.disposeHdPool();
  hooks.deregister();
  delete globalThis.testHdResidents;
  delete globalThis.residentBank;
}
