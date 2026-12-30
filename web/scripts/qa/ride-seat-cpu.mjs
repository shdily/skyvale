// Flight seating with the actual near and far skeletons, without a renderer.
// Only renderer services and unrelated scene dependencies are replaced.
// node --single-threaded scripts/qa/ride-seat-cpu.mjs [--pack <pack directory>] [--all]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const { values } = parseArgs({ options: { pack: { type: 'string' }, all: { type: 'boolean' } } });
const pack = resolve(values.pack ?? fileURLToPath(new URL('../../private-assets/hd-pack/', import.meta.url)));
const { models } = JSON.parse(readFileSync(resolve(pack, 'pack-manifest.json'), 'utf8'));
const data = JSON.parse(readFileSync(new URL('../../src/world/rpg/companionSpecies.json',import.meta.url),'utf8'));
const carriers = models.filter(m => !m.sockets.includes('socket_saddle') && (data.species[m.entityId]?.ability==='flight' ||
  data.evolution[m.entityId]?.some(s=>s.ability==='flight')));
const travellers = models.filter(m => m.kind === 'traveller' && m.clips.includes('ride')).slice(0,values.all ? undefined : 1);
assert(carriers.length && travellers.length, 'Expected a flight carrier and rider');

// Keep the real skinned meshes and animation tracks. Skip all image decoding.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser => ({
  name: 'CPU_saddle',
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
for (const model of [...carriers, ...travellers]) {
  const levels = [await decode(model.lod0, 0), await decode(model.lod1, 1)];
  bank.set(model.entityId, { model, levels, ready: Promise.resolve() });
}
globalThis.saddleBank = bank;

const stubs = new Map([
  ['./assetRegistry', "export const ASSET_TIER='hd-only', getHdModel=id=>globalThis.saddleBank.get(id)?.model;"],
  ['./hdAssets', `
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets {dispose(){}}
    export class HdContext {
      constructor(_,view){this.view=view;}
      retain(model){return globalThis.saddleBank.get(model.entityId);}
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
  ['@/scene3d/shared/studioKit', 'export function disposeSubtree(){}'],
  ['../render/lodgeSites', 'export function guideLodgeCompanion(){} export function nearLodge(){}'],
  ['./coarseFoundation', 'export default class Coarse {constructor(){throw Error("Coarse fallback");}}'],
  ['./coarseStarterPortrait', 'export function starterPortrait(){throw Error("Coarse fallback");}'],
  ['../rpg/evolution', 'export const evolutionStageView=(_,stage)=>({stage,formAccent:"#ffffff"});'],
  ['../render/flightDynamics', 'export class Spring {}'],
  ['../render/painterly/worldUniforms', 'export function sampleWorldWind(){}'],
]);
const base = new URL('../../src/world/nodes/', import.meta.url);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(base.href)) {
      if (stubs.has(specifier)) {
        return { shortCircuit: true, url: new URL('qa-'+encodeURIComponent(specifier)+'.stub', base).href };
      }
      if (specifier.startsWith('./')) return { shortCircuit: true, url:new URL(specifier+'.ts', base).href };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.startsWith(base.href)) return next(url, context);
    const source = url.endsWith('.stub')
      ? stubs.get(decodeURIComponent(url.slice(base.href.length+3, -5)))
      : stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', shortCircuit: true, source };
  },
});
const load = name => import(new URL(name+'.ts', base));
const actors = await load('hdActors');
const { FlightSeat } = await load('FlightSeat');
const { HdTraveller } = await load('hdTraveller');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
const renderer = { compile() {}, initTexture() {}, properties:{get:()=>({})} };
const detach = actors.configureHdRenderer(renderer, scene, camera);
actors.setHdFailureHandler(error => { throw error; });
const owner = new THREE.Group();
scene.add(owner);
const ground=(x,z)=>1.5+.13*x+.08*z;
const view=new THREE.Matrix4(), control=new THREE.Matrix4();
const offset=new THREE.Vector3(), v=new THREE.Vector3(), inverse=new THREE.Matrix4(), matrix=new THREE.Matrix4();
const stats={riders:travellers.length,models:carriers.length,frames:0,far:0,overlap:0,minGap:Infinity,maxGap:-Infinity,peakPhaseError:0,peakHorizontal:0,peakHeightError:0};
const local=node=>owner.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
let walking=0, boneChecks=0, soleError=0;
function walkOff(hero,reference){
  const rider=hero.handle;
  for(let i=0;i<36;i++){
    const speed=i<12?0:2;
    const x=3+Math.max(i-12,0)*speed/60, z=10;
    owner.position.set(x,ground(x,z),z);
    owner.rotation.y=Math.PI*.5;
    camera.position.set(x,owner.position.y+1,z+5);
    camera.updateMatrixWorld(true);
    owner.updateMatrixWorld(true);
    view.copy(camera.matrixWorld);
    control.copy(owner.matrixWorld);
    for(const instance of [hero,reference]){
      instance.update(1/60,{speed,yawRate:0,flying:false,boosting:false},false,false,0,false,false);
    }
    scene.updateMatrixWorld(true);
    assert.equal(rider.root.position.lengthSq(),0,'Residual seat offset after dismount');
    assert.ok(view.equals(camera.matrixWorld)&&control.equals(owner.matrixWorld),'Moved controller or camera');
    const visible=handle=>handle.root.children.filter(level=>level.visible&&level.name.startsWith('qa-level-'));
    const actual=visible(rider),expected=visible(reference.handle);
    assert.ok(actual.length&&actual.length===expected.length);
    for(let level=0;level<actual.length;level++){
      const bones=node=>node.getObjectByProperty('isSkinnedMesh',true).skeleton.bones;
      const a=bones(actual[level]), b=bones(expected[level]);
      assert.equal(a.length,b.length);
      for(let j=0;j<a.length;j++){
        assert.ok(a[j].matrixWorld.equals(b[j].matrixWorld),'Changed unmounted skeleton');
        boneChecks++;
      }
    }
    if(!speed)for(const side of ['l','r']){
      const sole=rider.socket('socket_sole_'+side).getWorldPosition(v);
      soleError=Math.max(soleError,Math.abs(sole.y-ground(sole.x,sole.z)));
    }
    walking++;
  }
}
// Read the deformed back in the rider's frame independently of FlightSeat.
// Only the list of candidate indices is static, never their animated height.
const centres=new WeakMap();
function highest(mesh) {
  const {position}=mesh.geometry.attributes;
  inverse.copy(owner.matrixWorld).invert();
  matrix.multiplyMatrices(inverse,mesh.matrixWorld);
  let points=centres.get(mesh);
  if(!points){
    points=[];
    for(let i=0;i<position.count;i++){
      if(Math.abs(position.getX(i))<=.23&&Math.abs(position.getZ(i))<=.28)points.push(i);
    }
    centres.set(mesh,points);
  }
  let top=-Infinity;
  for(const i of points){
    v.fromBufferAttribute(position,i);
    mesh.applyBoneTransform(i,v).applyMatrix4(matrix);
    if(Math.abs(v.x)<.11&&Math.abs(v.z)<.12)top=Math.max(top,v.y);
  }
  assert.ok(Number.isFinite(top),'No skinned torso under seat');
  return top;
}
// Replay identical animation without attaching the reference rider.
// Dismounting must discard all seat translation in the first tick.
for(const traveller of travellers){
  const hero=new HdTraveller(owner,traveller), reference=new HdTraveller(owner,traveller);
  const rider=hero.handle;
  rider.setGroundSampler(ground);
  reference.handle.setGroundSampler(ground);
  for(const model of carriers) {
    const group=new THREE.Group();
    owner.add(group);
    const mount=actors.acquireHd(model.entityId,group);
    await actors.waitForHdActors();
    assert.ok(hero.ready&&rider.root.visible&&mount?.root.visible);
    const seat=new FlightSeat();
    const levels=mount.root.children.filter(n=>n.name.startsWith('qa-level-'));
    assert.equal(levels.length,2);
    const meshes=levels.map(l=>l.getObjectByProperty('isSkinnedMesh',true));
    const clip=model.clips.includes('fly')?'fly':'swim';
    for(let frame=0;frame<180;frame++) {
      const dt=1/60,time=frame*dt;
      owner.position.set(8*Math.sin(time),3+time*2,14*time);
      owner.rotation.y=time;
      camera.position.copy(owner.position).add(offset.set(0,1,frame>=60&&frame<140?62:5));
      for(const instance of [hero,reference]){
        instance.update(dt,{speed:10,yawRate:1,flying:true,boosting:false},true,true,0,false,false);
      }
      group.position.set(1.8,2.25,-.6);
      group.rotation.set(.15,.1,.09);
      mount.update(dt,clip,undefined,10);
      const args=[group,mount,model.heightM,.6*Math.sin(time*2),.032*Math.sin(time*5)];
      const y=seat.place(...args);
      if(!actors.alignHdSockets(rider,mount))hero.alignRider(y);
      scene.updateMatrixWorld(true);
      const seatPos=local(rider.socket('socket_seat'));
      stats.peakHorizontal=Math.max(stats.peakHorizontal,Math.hypot(seatPos.x,seatPos.z));
      stats.peakHeightError=Math.max(stats.peakHeightError,Math.abs(seatPos.y-y));
      const active=levels[0].visible?0:1;
      if(active===1)stats.far++;
      if(levels.every(l=>l.visible))stats.overlap++;
      for(let index=0;index<levels.length;index++){
        if(!levels[index].visible)continue;
        const gap=seatPos.y-highest(meshes[index]);
        stats.maxGap=Math.max(stats.maxGap,gap);
        stats.minGap=Math.min(stats.minGap,gap);
      }
      if(frame%9===0&&!levels.every(l=>l.visible)){
        // Mounting midway through a wing stroke must produce the same
        // body-relative solution as staying on the same carrier throughout.
        const saved=group.position.clone();
        new FlightSeat().place(...args);
        stats.peakPhaseError=Math.max(stats.peakPhaseError,saved.distanceTo(group.position));
      }
      stats.frames++;
    }
    mount.release();
    owner.remove(group);
    walkOff(hero,reference);
  }
  hero.release();
  reference.release();
}
detach();
actors.disposeHdPool();
hooks.deregister();
delete globalThis.saddleBank;
console.log(JSON.stringify({...stats,walking,boneChecks,soleError}));
assert.ok(boneChecks&&soleError<.001,'Boots lost contact with the slope');
assert.ok(stats.far&&stats.overlap);
assert.ok(stats.peakPhaseError<.001,'Seat depends on mount animation phase');
assert.ok(stats.peakHeightError<1e-7&&stats.peakHorizontal<1e-7,'Rider seat translation mismatch');
assert.ok(stats.maxGap<.045&&stats.minGap>-.015,'Rider detached from carrier');
