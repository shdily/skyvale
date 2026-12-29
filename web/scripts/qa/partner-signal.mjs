// Real public and optional skinned player rigs. No GL context or image decode.
// node --single-threaded scripts/qa/partner-signal.mjs [--pack <pack directory>]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const { values } = parseArgs({ options: { pack: { type: 'string' } } });
const pack = resolve(values.pack ?? fileURLToPath(new URL('../../private-assets/hd-pack/', import.meta.url)));
const manifest = resolve(pack,'pack-manifest.json');
const { models } = values.pack || existsSync(manifest) ? JSON.parse(readFileSync(manifest,'utf8')) : { models: [] };

// Keep the real skinned meshes and animation tracks. Skip all image decoding.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser => ({
  name: 'CPU_signal',
  beforeRoot() {
    for (const mesh of parser.json.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  },
}));
async function decode(file, level) {
  const path = resolve(pack, file.url);
  const rel = relative(pack, path);
  assert(!rel.startsWith('..') && !isAbsolute(rel));
  const bytes = readFileSync(path);
  assert.equal(bytes.byteLength, file.bytes);
  assert(createHash('sha256').update(bytes).digest('hex') === file.sha256, 'Invalid mesh digest');
  const asset = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  asset.scene.name = 'qa-level-' + level;
  return asset;
}
const bank = new Map();
for (const model of models.filter(m => m.rig==='humanoid' && m.kind==='traveller')) {
  const levels = [await decode(model.lod0, 0), await decode(model.lod1, 1)];
  bank.set(model.entityId, { model, levels, ready: Promise.resolve() });
}
globalThis.signalBank = bank;

const src=new URL('../../src/',import.meta.url);
const fixtures = {
  'world/nodes/hdAssets.ts': `
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets {dispose(){}}
    export class HdContext {
      constructor(_,view){this.view=view;}
      retain(model){return globalThis.signalBank.get(model.entityId);}
      release(){}
      dispose(){}
    }`,
  'world/nodes/hdPainterlyBridge.ts': `
    import {Mesh,ShaderMaterial} from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export function createHdContact(){return new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}))}
  `,
  'app/settings.ts':'export const useSettings={getState:()=>({}),subscribe:()=>()=>{}};',
  'scene3d/manager/FrameStream.ts':'export function streamFor(){throw Error("Unexpected renderer call")}',
  'world/nodes/assetRegistry.ts': 'export const ASSET_TIER="overlay",getHdModel=id=>globalThis.useHd?globalThis.signalBank.get(id)?.model:undefined,getHdModels=()=>[]',
  'world/render/lodgeSites.ts': 'export function guideLodgeCompanion(){} export function nearLodge(){}',
  'world/render/painterly/worldUniforms.ts': 'export function sampleWorldWind(out){return out.set(0,0,0)}',
  'world/render/painterly/figure.ts': 'import { MeshLambertMaterial } from "three"; export const figureOutdoors={value:1};' +
    'export const figurePaint=(color,_,p)=>new MeshLambertMaterial({color,...p});',
  'world/render/pbrMaterials.ts': 'export function getGroundContactAoTexture(){return null}',
  'scene3d/shared/studioKit.ts': 'export function getGlowOrbTexture(){return null}' +
    'export function disposeSubtree(root){root.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.()})}',
  'app/appSave.ts': 'export function readSaveRecord(){} export function writeSaveRecord(){throw Error("Unexpected save")}',
};
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, ctx);
    const json = /\.json(\?|$)/.test(id);
    if (!json && !id.endsWith('.ts')) id += '.ts';
    if (id.endsWith("/partnerSignal.ts")) return {url:id,shortCircuit:true};
    const resolved = next(id, ctx);
    return json ? { ...resolved, format: 'module', importAttributes: {} } : resolved;
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    const key = url.slice(src.href.length);
    let source = fixtures[key];
    if (!source) {
      const input=readFileSync(new URL(url),'utf8');
      source = /\.json(\?|$)/.test(url)
        ? 'const data=' + input + ';export default data;export const {palettes}=data;'
        : stripTypeScriptTypes(input, { mode: 'transform', sourceUrl: url });
    }
    return { format: 'module', source, shortCircuit: true };
  },
});


const load=name=>import(new URL('world/nodes/'+name+'.ts',src));
const rest={speed:0,strafe:0,climb:0,forward:0,walked:0,dodgeProgress:0,heading:0,yawRate:0,turn:0,grounded:true,slip:0};

globalThis.window=Object.assign(new EventTarget(),{innerHeight:960});
const { PartnerSignal }=await load('partnerSignal');
const { PlayerAdventurer }=await load('PlayerAdventurer');
const { prepareTraveller }=await load('art/travellerMesh');
const { TRAVELLERS }=await load('../rpg/travellers');
const actors=await load('hdActors');
const camera=new THREE.PerspectiveCamera();
const scene=new THREE.Scene();
const renderer={compile(){},initTexture(){},properties:{get:()=>({})}};
const detach=actors.configureHdRenderer(renderer,scene,camera);
actors.setHdFailureHandler(error=>{throw error;});
const signal=new PartnerSignal();

const timing={call:[.58,1.42],recall:[.45,1.85],spray:[.34,1.22],plunge:[.35,1.15]};
const report={pass:false,public:0,hd:0,frames:0,profiles:0,near:0,far:0,crossfade:0,
  maxGripError:0,maxHandError:0,maxFootShift:0,maxPartnerShift:0,maxScaleChange:0,
  maxTurn:0,maxJointStep:0,maxHandStep:0,maxResetError:0,minThrow:Infinity,minReach:Infinity,
  minTurnSpread:Infinity,minReceive:Infinity};
const point=node=>node.getWorldPosition(new THREE.Vector3());
const tmp=new THREE.Vector3(), rotation=new THREE.Quaternion();
const peak=(key,x)=>{assert(Number.isFinite(x),key);report[key]=Math.max(report[key],x);};
const poseAngle=(q,original)=>{
  rotation.copy(original).invert().multiply(q);
  tmp.set(0,0,1).applyQuaternion(rotation);
  return Math.atan2(tmp.x,tmp.z);
};
function activeLevel(hero) {
  if (!hero.hd) return hero.group.getObjectByName('adventurer_asset');
  const levels=hero.hd.root.children.filter(n=>n.name.startsWith('qa-level-')&&n.visible);
  if (levels.length===2) report.crossfade++;
  const level=levels.find(n=>n.getObjectByProperty('isSkinnedMesh',true).castShadow);
  assert(level,'no dominant skin');
  if (level.name.endsWith('0')) report.near++; else report.far++;
  return level;
}

async function exercise(style,model,index) {
  const packed=!!model;
  globalThis.useHd=packed;
  if (!packed) await prepareTraveller(style.id);
  const appearance={...style,entityId:packed?model.entityId:style.id};
  const hero=new PlayerAdventurer(false,style.id,appearance);
  const holder=new THREE.Group(), witness=new THREE.Group();
  holder.position.set(19,.42,-7);
  holder.rotation.y=-.6+.16*index;
  scene.add(holder);
  holder.add(hero.group);
  hero.group.add(witness);
  witness.position.set(1.6,.12,.55);
  const position=new THREE.Vector3(.13,0,-.34), yaw=.7-.14*index;
  const update=dt=>{
    hero.updateGround(dt,position,yaw,rest);
    scene.updateMatrixWorld(true);
  };
  camera.position.copy(holder.position).add(tmp.set(0,1.2,4));
  camera.updateMatrixWorld();
  await actors.waitForHdActors();
  assert(hero.ready && !!hero.hd===packed);
  hero.hd?.setGroundSampler(()=>holder.position.y);
  for(let i=0;i<8;i++)update(1/60);
  for(const [action,[peakTime,end]] of Object.entries(timing)) {
    const headings=[];
    for(const side of [-1,1]) {
      const reduced=side<0;
      const steps=Array.from({length:Math.ceil(60*end)},(_,i)=>i/60);
      steps.push(peakTime,end);
      if(action==='call') steps.push(.36,.90);
      if(action==='recall') steps.push(1.75);
      let oldPalm, oldAngles, draw, out, received, last=0;
      for(const elapsed of [...new Set(steps)].sort((a,b)=>a-b)) {
        if(packed) {
          const far=(action==='call' || action==='spray') ? elapsed>.22 : elapsed<.54;
          camera.position.copy(holder.position).add(tmp.set(0,1.1,far?62:4));
          camera.updateMatrixWorld();
        }
        signal.restore();
        update(elapsed-last);
        const group=hero.group, root=activeLevel(hero), get=name=>root.getObjectByName(name);
        const weapon=get(packed?'socket_weapon':'trail_sabre');
        const free=get('upper_arm_l').getObjectByName(weapon.name)?'r':'l';
        const other=free==='l'?'r':'l';
        const chest=get('chest'), head=get('head');
        const arm=get('upper_arm_'+free), elbow=get('forearm_'+free), wrist=get('hand_'+free);
        const joints=[chest,head,arm,elbow,wrist];
        const protectedNodes=[group,root,get('hips'),get('upper_arm_'+other),get('forearm_'+other),get('hand_'+other)];
        const initial=joints.map(b=>b.quaternion.clone());
        const feet=['l','r'].map(s=>get((packed?'socket_sole_':'ankle_')+s));
        const locked=feet.map(point), nearby=point(witness);
        const protectedPose=protectedNodes.map(n=>[n.position.clone(),n.quaternion.clone(),n.scale.clone()]);
        const scales=joints.map(n=>n.scale.clone());
        const target=group.localToWorld(new THREE.Vector3(2.35*side,side<0 ? .44 : 1.8,2.3));
        const immutable=target.clone();
        signal.update(hero,action,elapsed,target,reduced);
        assert(target.equals(immutable));
        assert(Number.isFinite(signal.hand.lengthSq()));
        for(const [i,node] of protectedNodes.entries()){
          const [p,q,s]=protectedPose[i];
          assert(node.position.equals(p)&&node.quaternion.equals(q)&&node.scale.equals(s),'root or weapon arm moved');
        }
        peak('maxPartnerShift',nearby.distanceTo(point(witness)));
        for(let i=0;i<2;i++) peak('maxFootShift',locked[i].distanceTo(point(feet[i])));
        for(let i=0;i<joints.length;i++) {
          peak('maxScaleChange',scales[i].distanceTo(joints[i].scale));
          if(oldAngles && elapsed>last) peak('maxJointStep',joints[i].quaternion.angleTo(oldAngles[i]));
        }
        const chestTurn=poseAngle(chest.quaternion,initial[0]);
        const headTurn=poseAngle(head.quaternion,initial[1]);
        peak('maxTurn',Math.max(Math.abs(chestTurn),Math.abs(headTurn)));
        if(packed) {
          for(const name of ['socket_weapon','socket_offhand','socket_armor','socket_shoulder']) {
            const source=get(name), proxy=hero.hd.socket(name);
            if(source&&proxy)peak('maxGripError',point(source).distanceTo(point(proxy)));
          }
          peak('maxGripError',point(weapon).distanceTo(point(hero.hd.root.getObjectByName('traveller-grip'))));
          peak('maxHandError',signal.hand.distanceTo(point(get('socket_offhand'))));
        } else {
          const glove=wrist.children.find(m=>m.isMesh);
          if(!glove.geometry.boundingBox)glove.geometry.computeBoundingBox();
          peak('maxHandError',signal.hand.distanceTo(glove.localToWorld(glove.geometry.boundingBox.getCenter(tmp))));
        }
        if(oldPalm && elapsed>last)peak('maxHandStep',oldPalm.distanceTo(signal.hand));
        if(elapsed===peakTime) {
          headings.push(chestTurn+headTurn);
          out=group.worldToLocal(signal.hand.clone());
          report.minReach=Math.min(report.minReach,out.z);
        }
        if(action==='call' && elapsed===.36)draw=group.worldToLocal(signal.hand.clone());
        if(action==='recall' && elapsed===1.75)received=group.worldToLocal(signal.hand.clone());
        if(elapsed===0||elapsed===end) {
          for(const [i,joint] of joints.entries()) assert(joint.quaternion.equals(initial[i]),'signal boundary changed pose');
        }
        oldPalm=signal.hand.clone();
        oldAngles=joints.map(n=>n.quaternion.clone());
        signal.restore();
        for(const [i,joint] of joints.entries()) {
          assert(joint.quaternion.equals(initial[i]),'signal cancellation changed neutral pose');
          const base=initial[i], live=joint.quaternion;
          peak('maxResetError',Math.hypot(base.x-live.x,base.y-live.y,base.z-live.z,base.w-live.w));
        }
        last=elapsed;
        report.frames++;
      }
      if(draw)report.minThrow=Math.min(report.minThrow,out.z-draw.z);
      if(received)report.minReceive=Math.min(report.minReceive,out.distanceTo(received));
      report.profiles++;
    }
    report.minTurnSpread=Math.min(report.minTurnSpread,headings[1]-headings[0]);
  }
  hero.dispose();
  holder.removeFromParent();
  if(packed) report.hd++; else report.public++;
}

try {
  let i=0;
  for(const style of TRAVELLERS) await exercise(style,undefined,i++);
  for(const {model} of bank.values()) await exercise(TRAVELLERS[0],model,i++);
  assert(report.maxGripError<.001 && report.maxHandError<.001);
  assert(report.maxPartnerShift<1e-8 && report.maxFootShift<1e-8 && report.maxScaleChange===0);
  assert(report.minReach>.08 && report.minThrow>.25 && report.minReceive>.12);
  assert(report.minTurnSpread>1 && report.maxTurn<.72);
  assert(report.maxJointStep<.52 && report.maxHandStep<.20 && report.maxResetError===0);
  if(report.hd) assert(report.near && report.far && report.crossfade);
  report.pass=true;
  console.log(JSON.stringify(report));
} finally {
  signal.restore();
  detach();
  actors.disposeHdPool();
  hooks.deregister();
  delete globalThis.useHd;
  delete globalThis.signalBank;
  delete globalThis.window;
}
