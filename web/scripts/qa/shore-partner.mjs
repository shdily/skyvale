// Exercise the real roster and both HD levels with no browser, renderer or texture decode.
// node --single-threaded scripts/qa/shore-partner.mjs [--pack <pack directory>]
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
const { species } = JSON.parse(readFileSync(new URL('../../src/world/rpg/companionSpecies.json', import.meta.url),'utf8'));
const roster = Object.entries(species);
assert.equal(roster.length,13);

// Keep the real skinned meshes and animation tracks. Skip all image decoding.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser => ({
  name: 'CPU_shore',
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
for (const model of models.filter(m => Object.hasOwn(species,m.entityId))) {
  const levels = [await decode(model.lod0, 0), await decode(model.lod1, 1)];
  bank.set(model.entityId, { model, levels, ready: Promise.resolve() });
}
globalThis.shoreBank = bank;

const stubs = new Map([
  ['./assetRegistry', "export const ASSET_TIER='overlay', getHdModel=id=>globalThis.enableHd ? globalThis.shoreBank.get(id)?.model : undefined;"],
  ['./hdAssets', `
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets {dispose(){}}
    export class HdContext {
      constructor(_,view){this.view=view;}
      retain(model){return globalThis.shoreBank.get(model.entityId);}
      release(){}
      dispose(){}
    }`],
  ['./hdPainterlyBridge', `
    import { Mesh, ShaderMaterial } from 'three';
    export const hdPainterlyBridge=()=>new ShaderMaterial();
    export function createHdContact(){
      const m=new Mesh(undefined,new ShaderMaterial({uniforms:{strength:{value:1}}}));
      m.name='hd-contact';
      return m;
    }`],
  ['@/app/settings', 'export const useSettings={getState:()=>({}),subscribe:()=>()=>{}};'],
  ['@/scene3d/manager/FrameStream', 'export function streamFor(){throw Error("Unexpected renderer call");}'],
  ['@/scene3d/shared/studioKit', "import {Texture} from 'three';export function disposeSubtree(){};export const getGlowOrbTexture=()=>new Texture();"],
  ['../render/painterly/figure', "import {MeshLambertMaterial} from 'three';export const figurePaint=(color,_,options)=>new MeshLambertMaterial({color,...options});"],
  ['../render/pbrMaterials', "import {Texture} from 'three';export const getGroundContactAoTexture=()=>new Texture();"],
  ['@/world/graph/worldContent', 'export const WORLD_ISLANDS=[];'],
  ['../render/lodgeSites', 'export function guideLodgeCompanion(){} export function nearLodge(){}'],
  ['../rpg/evolution', 'export const evolutionStageView=(_,stage)=>({stage,formAccent:"#ffffff"});'],
  ['../render/flightDynamics', 'export class Spring {}'],
  ['../render/painterly/worldUniforms', 'export function sampleWorldWind(){}'],
]);
const base = new URL('../../src/world/nodes/', import.meta.url);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === base.href+'shorePartner.ts') return {shortCircuit:true,url:specifier};
    if (context.parentURL?.startsWith(base.href)) {
      if (stubs.has(specifier)) {
        return { shortCircuit: true, url: new URL('qa-'+encodeURIComponent(specifier)+'.stub', base).href };
      }
      if (specifier.startsWith('./')) return { shortCircuit: true, url:new URL(specifier + (specifier.endsWith('.json') ? '' : '.ts'), context.parentURL).href };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.startsWith(base.href)) return next(url, context);
    const file = new URL(url);
    const source = url.endsWith('.json') ? 'export default '+readFileSync(file, 'utf8') : url.endsWith('.stub')
      ? stubs.get(decodeURIComponent(url.slice(base.href.length+3, -5)))
      : stripTypeScriptTypes(readFileSync(file, 'utf8'), { mode: 'transform' });
    return { format: 'module', shortCircuit: true, source };
  },
});
const load = name => import(new URL(name+'.ts', base));
const actors = await load('hdActors');
const { FoundationCompanion } = await load('FoundationCompanion');
const { ModelCompanion } = await load('ModelCompanion');
const { ShorePartner, SHORE_TIMING } = await load('shorePartner');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
const renderer = { compile() {}, initTexture() {}, properties:{get:()=>({})} };
const detach = actors.configureHdRenderer(renderer, scene, camera);
actors.setHdFailureHandler(error => { throw error; });
const owner = new THREE.Group();
scene.add(owner);

const report = { pass:false, public:0, hd:0, actions:0, frames:0, cancellations:0, dryRejected:0,
  peakScaleError:0, peakGroundError:0, peakReturnError:0, peakStep:0, peakMuzzleStep:0,
  lowNozzle:Infinity, minLandingDepth:Infinity, peakLandingError:0, peakAir:0, footFrames:0,
  peakSocketError:0, peakLegChange:0, peakPauseDrift:0, lod0:0, lod1:0 };
const v=new THREE.Vector3(), w=new THREE.Vector3();
const close=(x,y,epsilon=1e-6)=>assert(Math.abs(x-y)<epsilon,'measurement outside tolerance');
const peak=(key,x)=>{assert(Number.isFinite(x),key); report[key]=Math.max(report[key],x);};
const normalize=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));

function sampleSurface(yaw,y,bank) {
  // The lake is generated in the traveller's frame and sampled in world coordinates.
  const sx=Math.sin(yaw), sz=Math.cos(yaw);
  const level=y-.36;
  return {
    waterHeight:()=>level,
    sampleVisualGround(x,z) {
      const u=x-owner.position.x, v=z-owner.position.z;
      const along=u*sx+v*sz, across=u*sz-v*sx;
      return y+.021*across-Math.min(2.8,.48*Math.max(0,along-bank));
    },
  };
}

async function exercise([id,spec], index, hd, reduced) {
  const mount=id==='foundation';
  const actor=mount?new FoundationCompanion(reduced):new ModelCompanion();
  owner.position.set(23-index,1.74+index*.15,-15+index*.4);
  owner.rotation.y=normalize(.71+index*.68+(reduced ? -1.31 : 0));
  owner.add(actor.group);
  camera.position.copy(owner.position).add(new THREE.Vector3(0,2,reduced?58:5));
  camera.updateMatrixWorld();
  if (mount) actor.setQuality(reduced?2:0);
  else actor.setSpecies({id,...spec},reduced?2:0);
  await actors.waitForHdActors();
  assert.equal(!!actor.hd,hd);
  const water=sampleSurface(owner.rotation.y,owner.position.y,reduced?1.22:1.04);
  actor.hd?.setGroundSampler(water.sampleVisualGround);
  const update=dt=>mount?actor.update(dt,true,false,false,0,reduced,water) :
    actor.update(dt,false,reduced,reduced,undefined,0,water);
  const shore=new ShorePartner();
  update(0);
  const scale=actor.group.scale.clone();
  const dry={...water,waterHeight:()=>undefined};
  const shallow={...water,waterHeight:(x,z)=>water.sampleVisualGround(x,z)+.03};
  const backward=sampleSurface(owner.rotation.y+Math.PI,owner.position.y,1.6);
  for(const action of ['spray','plunge']) {
    assert(!shore.canBegin(action,actor,dry));
    assert(!shore.canBegin(action,actor,shallow));
    assert(!shore.canBegin(action,actor,backward));
    report.dryRejected+=3;
    assert(shore.canBegin(action,actor,water),'valid shore unavailable');
    assert(shore.begin(action,actor,water));
    assert(!shore.begin(action,actor,water));
    const duration=action==='spray'?SHORE_TIMING.sprayDuration:SHORE_TIMING.plungeDuration;
    const samples=[0,.28,.42,.57,.81,1.02,1.08,1.32,1.53,1.66,1.72,1.84,1.95,2.21,2.36,
      2.51,2.58,2.71,2.88,3.12,3.25,3.42,3.57,3.72,3.89,4.05,4.32,4.55,4.74,4.90,duration];
    const times=[...new Set([...samples,...Array.from({length:Math.ceil(duration*15)},(_,i)=>i/15)])].sort((a,b)=>a-b);
    let last=0, oldPos, oldMouth, impact, start, tilt, turned, emitted=false, landed=false, wet=false;
    const stages=new Set();
    for(const t of times) {
      const dt=t-last;
      shore.restore();
      update(dt);
      const neutral=actor.group.getWorldPosition(v).clone();
      const base=actor.group.quaternion.clone();
      const limbs=[];
      actor.group.traverseVisible(node=>{
        if (/^socket_(paw|sole)_/.test(node.name)) limbs.push([node,node.parent.position.length()]);
      });
      const frame=shore.update(dt,reduced);
      assert(frame,'shore action stopped early');
      const {position,mouth,stage,target,direction}=frame;
      stages.add(stage);
      if (actor.hd) {
        for(const part of actor.hd.root.children) {
          if (part.visible && part.name.startsWith('qa-level-')) report['lod'+part.name.at(-1)]++;
        }
        for(const [node,length] of limbs) {
          const proxy=actor.hd.socket(node.name);
          peak('peakSocketError',node.getWorldPosition(v).distanceTo(proxy.getWorldPosition(w)));
          peak('peakLegChange',Math.abs(1-node.parent.position.length()/length));
        }
      }
      if (t===1.53 || t===2.21 || t===4.90) {
        const saved=mouth.clone();
        shore.restore();
        const paused=shore.update(0,reduced);
        assert.equal(paused.time,frame.time);
        peak('peakPauseDrift',saved.distanceTo(paused.mouth));
      }
      peak('peakScaleError',scale.distanceTo(actor.group.scale));
      peak('peakReturnError',position.distanceTo(actor.group.getWorldPosition(v)));
      close(direction.length(),1);
      assert(direction.dot(w.subVectors(target,mouth).normalize())>.99999);
      close(target.y,water.waterHeight(target.x,target.z));
      if (!impact) impact=target.clone();
      else close(impact.distanceTo(target),0);
      if (!start) start=position.clone();
      if (oldPos && dt>0 && dt<.067) {
        peak('peakStep',position.distanceTo(oldPos));
        peak('peakMuzzleStep',mouth.distanceTo(oldMouth));
      }
      oldPos=position.clone();
      oldMouth=mouth.clone();
      if(t===.42) tilt=actor.group.getWorldDirection(v).clone();
      if(t===1.08) turned=actor.group.getWorldDirection(v).clone();
      if(frame.jet>0) {
        assert.equal(action,'spray');
        assert(t>=SHORE_TIMING.sprayStart-1e-8 && t<=SHORE_TIMING.sprayEnd+1e-8);
        report.lowNozzle=Math.min(report.lowNozzle,mouth.y-target.y);
        assert(mouth.y>target.y,'spray below water');
        emitted=true;
      }
      if (t===SHORE_TIMING.landing && action==='plunge') {
        assert(frame.splash>.99);
        const depth=target.y-water.sampleVisualGround(target.x,target.z);
        assert(depth>.12);
        report.minLandingDepth=Math.min(report.minLandingDepth,depth);
        peak('peakLandingError',Math.hypot(position.x-target.x,position.z-target.z));
        landed=true;
      }
      if (action==='plunge' && t===2.21)
        peak('peakAir',position.y-water.sampleVisualGround(position.x,position.z));
      if (action==='plunge' && t===2.88) wet=position.y<target.y+actor.body.height*.44;
      if (stage==='spray' && !actor.body.hover) {
        let supporting=0;
        actor.group.traverseVisible(node=>{
          if(!/^socket_(paw|sole)_/.test(node.name) && node.name!=='starter-hoof') return;
          const at=node.getWorldPosition(v), m=node.matrixWorld.elements;
          const pad=node.name==='starter-hoof'?Math.hypot(m[1],m[5],m[9]):0;
          const gap=at.y-pad-water.sampleVisualGround(at.x,at.z);
          assert(gap>=-.001,'leg below ground');
          if (gap<.001) {supporting++;peak('peakGroundError',Math.abs(gap));}
        });
        assert(supporting>=2,'no supported stance');
        report.footFrames++;
      }
      if (t===duration) {
        assert(frame.done && !shore.active);
        peak('peakReturnError',neutral.distanceTo(position));
        close(base.angleTo(actor.group.quaternion),0,.00001);
      }
      report.frames++;
      last=t;
    }
    assert(tilt && turned && tilt.angleTo(turned)>.1,'no glance towards player');
    assert(action==='spray' ? emitted : landed&&wet);
    for(const stage of action==='spray'?['watch','turn','charge','spray','recover','join']:
      ['watch','turn','run','leap','splash','return','join']) assert(stages.has(stage),stage);
    report.actions++;
    assert(shore.begin(action,actor,water));
    const baseline=[];
    actor.group.traverse(node=>baseline.push([node,node.position.clone(),node.quaternion.clone(),node.visible]));
    shore.update(action==='spray'?1.54:2.22,reduced);
    shore.cancel();
    for(const [node,pos,q,visible] of baseline){
      assert(pos.equals(node.position)&&q.equals(node.quaternion)&&visible===node.visible,'pose survived cancellation');
    }
    report.cancellations++;
  }
  if(hd) report.hd++; else report.public++;
  actor.dispose();
  owner.remove(actor.group);
}

try {
  close(SHORE_TIMING.sprayEnd-SHORE_TIMING.sprayStart,2);
  for(const hd of [false,true]) {
    globalThis.enableHd=hd;
    for(const [index,entry] of roster.entries()) {
      if(hd&&!bank.has(entry[0])) continue;
      for(const reduced of [false,true]) await exercise(entry,index,hd,reduced);
    }
  }
  assert(report.peakScaleError<1e-9 && report.peakGroundError<.001 && report.peakLandingError<.001);
  assert(report.peakReturnError<.001 && report.footFrames>0 && report.peakAir>.4);
  assert(report.peakSocketError<.001 && report.peakLegChange<.061 && report.peakPauseDrift<.001);
  if(report.hd) assert(report.lod0>0 && report.lod1>0);
  report.pass=true;
  console.log(JSON.stringify(report));
} finally {
  detach();
  actors.disposeHdPool();
  hooks.deregister();
  delete globalThis.enableHd;
  delete globalThis.shoreBank;
}
