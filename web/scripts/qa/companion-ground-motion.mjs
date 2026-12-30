// From web/: node --single-threaded scripts/qa/companion-ground-motion.mjs [--pack <path>]
// The renderer and material upload are inert. Both decoded skins, motion,
// ground IK, owner transforms and formation updates use production code.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve, relative, isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const {values}=parseArgs({options:{pack:{type:'string'}}});
const src=new URL('../../src/',import.meta.url).href;
const pack=resolve(values.pack??'private-assets/hd-pack');
const {models}=JSON.parse(readFileSync(resolve(pack,'pack-manifest.json'),'utf8'));
const pets=models.filter(m=>m.kind==='pet'&&['quadruped','biped'].includes(m.rig));
assert.ok(pets.length>=7 && pets.some(m=>m.entityId==='foundation'));
const bank=globalThis.companionBank=new Map();
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser=>({name:'CPU_follower',beforeRoot(){
  for(const mesh of parser.json.meshes)for(const p of mesh.primitives)delete p.material;
}}));
async function decode(file,level) {
  const path=resolve(pack,file.url),rel=relative(pack,path);
  assert(!rel.startsWith('..')&&!isAbsolute(rel));
  const bytes=readFileSync(path);
  assert(bytes.length===file.bytes&&createHash('sha256').update(bytes).digest('hex')===file.sha256);
  const asset=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  asset.scene.name='test-lod-'+level;
  return asset;
}
const fixtures={
  'world/render/lodgeSites.ts':'export function guideLodgeCompanion(){} export function nearLodge(){return false}',
  'world/nodes/coarseFoundation.ts':'export default class UnusedSculpt { constructor(){throw Error("Expected a decoded mount")} }',
  'world/nodes/assetRegistry.ts':"export const ASSET_TIER='hd-only',getHdModel=id=>globalThis.companionBank.get(id)?.model;",
  'world/nodes/hdAssets.ts':`
    export const hdStep=(_,fn)=>Promise.resolve().then(fn);
    export class HdAssets { dispose(){} }
    export class HdContext {
      constructor(_,view){this.view=view}
      retain(m){return globalThis.companionBank.get(m.entityId)}
      release(){} dispose(){}
    }`,
  'world/nodes/hdPainterlyBridge.ts':`
    import {Mesh,ShaderMaterial} from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export function createHdContact(){
      const contact=new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}));
      contact.name='hd-contact';
      return contact;
    }`,
  'app/settings.ts':'export const useSettings={getState:()=>({}),subscribe:()=>()=>{}}',
  'scene3d/manager/FrameStream.ts':'export function streamFor(){throw Error("Unexpected renderer")}',
  'scene3d/shared/studioKit.ts':'export function getGlowOrbTexture(){return null} export function disposeSubtree(){}',
  'world/render/painterly/figure.ts':"import {MeshStandardMaterial} from 'three'; export const figurePaint=()=>new MeshStandardMaterial()",
};
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.')&&ctx.parentURL?.startsWith(src))id=new URL(id,ctx.parentURL).href;
    if(!id.startsWith(src))return next(id,ctx);
    if(!/\.\w+$/.test(id))id+='.ts';
    return {url:id,format:'module',shortCircuit:true,importAttributes:{}};
  },
  load(url,ctx,next) {
    if(!url.startsWith(src))return next(url,ctx);
    const key=url.slice(src.length);
    const raw=fixtures[key]?'':readFileSync(new URL(url),'utf8');
    const source=fixtures[key]??(key.endsWith('.json')?'export default '+raw:stripTypeScriptTypes(raw,{mode:'transform'}));
    return {format:'module',source,shortCircuit:true};
  },
});
const hd=await import('@/world/nodes/hdActors');
const {ModelCompanion}=await import('@/world/nodes/ModelCompanion');
const {FoundationCompanion}=await import('@/world/nodes/FoundationCompanion');
const {bridgeFloor,BRIDGE_X,BRIDGE_Z,HALF_SPAN}=await import('@/world/render/rainBridge');
const scene=new T.Scene(),camera=new T.PerspectiveCamera();
const detach=hd.configureHdRenderer({compile(){},initTexture(){},properties:{get:()=>({})}},scene,camera);
hd.setHdFailureHandler(error=>{throw error});
const stats={pets:0,levels:[0,0],feet:0,skins:0,maxSole:0,maxSkin:0,maxRoot:0,maxJump:0,missing:0,walk:0,rest:0,
  maxLag:0,bridges:0,slopes:0,cliffs:0,outings:0};
const point=new T.Vector3();
const location=node=>node.getWorldPosition(point);
for(const model of pets) {
  const levels=[await decode(model.lod0,0),await decode(model.lod1,1)];
  bank.set(model.entityId,{model,levels,ready:Promise.resolve()});
  const mount=model.entityId==='foundation';
  stats.pets++;
  for(const lod of [0,1]) {
    const dt=1/(lod?30:60),owner=new T.Group();
    scene.add(owner);
    const pet=mount?new FoundationCompanion(false):new ModelCompanion();
    if(!mount)pet.setSpecies({id:model.entityId});
    owner.add(pet.group);
    const run=pet.hd;
    assert.ok(run);
    let terrain=(x,z)=>7+.24*x-.11*z;
    const floor=(x,z)=>terrain(x,z);
    const space={sampleVisualGround:floor,canExploreWithPet:false,petPathClear:()=>true,petPoseClear:()=>true,
      fitCompanionSlot:()=>true,jumping:false};
    run.setGroundSampler(floor);
    let clip,speed;
    const advance=run.update;
    run.update=(dt,c,d,s,t)=>{clip=c;speed=s;advance(dt,c,d,s,t)};
    await run.ready;
    const update=(pace=0,dy=0,reduced=false)=>{
      owner.position.y=floor(owner.position.x,owner.position.z)+dy;
      space.jumping=dy>0;
      camera.position.copy(owner.position).add(new T.Vector3(0,1,lod?125:4));
      if(mount)pet.update(dt,true,false,false,pace,reduced,space,0,space);
      else pet.update(dt,false,reduced,true,space,pace,space);
      scene.updateMatrixWorld(true);
    };
    const inspect=(jump=false)=>{
      const root=run.root,at=location(root);
      const e=Math.abs(at.y-floor(at.x,at.z));
      if(jump)stats.maxJump=Math.max(stats.maxJump,e);
      else stats.maxRoot=Math.max(stats.maxRoot,e);
      const level=root.getObjectByName('test-lod-'+lod);
      assert(level?.visible);
      let planted=0,min=Infinity;
      level.traverseVisible(n=>{
        if(/^socket_(paw|sole)_/.test(n.name)&&n.userData.hdStance){
          const v=location(n);
          stats.maxSole=Math.max(stats.maxSole,Math.abs(v.y-floor(v.x,v.z)));
          stats.feet++;planted++;
        }
        if(!n.isSkinnedMesh)return;
        for(let i=0;i<n.geometry.attributes.position.count;i++){
          n.getVertexPosition(i,point).applyMatrix4(n.matrixWorld);
          min=Math.min(min,point.y-floor(point.x,point.z));
          stats.skins++;
        }
      });
      if(planted!==(model.rig==='quadruped'?4:2)||!root.getObjectByName('hd-contact').visible)stats.missing++;
      stats.maxSkin=Math.max(stats.maxSkin,Math.abs(min));
    };
    for(let i=0;i<24;i++)update();
    inspect();
    for(let i=0;i<12;i++)update(0,1.4);
    inspect(true);
    for(let i=0;i<24;i++)update(6);
    if(clip==='idle'&&speed<.08)stats.rest++;
    for(let i=0;i<18;i++){owner.rotation.y+=dt*1.3;update();}
    if(['walk','run'].includes(clip)&&speed>.15)stats.walk++;
    owner.rotation.y=0;
    owner.position.x=10;
    for(let i=0;i<30;i++)update();
    const home=pet.group.position.clone();
    for(let i=0;i<24;i++){owner.position.z+=2*dt;update();}
    const lag=home.z-pet.group.position.z;
    assert(lag>.05&&lag<=.251&&clip==='walk'&&Math.abs(speed-2)<.16);
    stats.maxLag=Math.max(stats.maxLag,lag);
    for(let i=0;i<42;i++)update();
    assert(Math.abs(home.z-pet.group.position.z)<.001&&clip==='idle');
    // A pause, a blocked trailing point or a teleport must not be smoothed
    // across the fitted slot. These cases exercise the actual owner transform.
    owner.position.z+=.04;
    update(0,0,true);
    assert(Math.abs(home.z-pet.group.position.z)<1e-6);
    space.petPoseClear=()=>false;
    owner.position.z+=.04;
    update();
    assert(Math.abs(home.z-pet.group.position.z)<1e-6);
    space.petPoseClear=()=>true;
    owner.position.z+=15;
    update();
    assert(clip==='idle'&&Math.abs(home.z-pet.group.position.z)<1e-6);
    terrain=(x,z)=>4-.51*(x-10)+.08*z;
    for(let i=0;i<28;i++)update();
    assert(Math.abs(pet.group.position.y)>.62);
    inspect();
    stats.slopes++;
    owner.position.set(BRIDGE_X-HALF_SPAN+.8,0,BRIDGE_Z);
    terrain=(x,z)=>bridgeFloor(x,z)??-5;
    for(let i=0;i<34;i++)update();
    inspect();
    for(let i=0;i<12;i++)update(0,1.4);
    inspect(true);
    stats.bridges++;
    // Two different terrain layers along a short edge. Never follow a
    // height query across the air gap from a deck down to the riverbed.
    owner.position.set(0,0,0);
    terrain=x=>x<.75?8:-5;
    for(let i=0;i<8;i++)update();
    assert(Math.abs(location(run.root).y-8)<.001);
    stats.cliffs++;
    // On a quiet field a follower can choose its own route while the owner
    // stands still. The gait must survive the transition out of formation.
    terrain=()=>8;
    space.canExploreWithPet=true;
    let outing=false;
    for(let i=0;i<Math.ceil(4/dt);i++){
      update();
      if(pet.roam.activity==='wandering'&&clip==='walk'&&
         Math.hypot(pet.group.position.x-home.x,pet.group.position.z-home.z)>.32){
        outing=true;
        break;
      }
    }
    assert(outing&&owner.position.x===0&&owner.position.z===0);
    stats.outings++;
    stats.levels[lod]++;
    pet.dispose();owner.removeFromParent();
  }
}
detach();hd.disposeHdPool();
console.log(JSON.stringify(stats));
assert(stats.maxJump<.001&&stats.maxRoot<.001&&stats.missing===0);
assert(stats.maxSole<.001&&stats.maxSkin<.001&&stats.skins>0);
assert(stats.rest===stats.pets*2&&stats.walk===stats.pets*2);
