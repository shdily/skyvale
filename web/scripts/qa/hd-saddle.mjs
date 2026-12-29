// Real near/far GLBs through the production motion, IK, mount and actor code.
// Only renderer services and unrelated scene dependencies are replaced.
// node --single-threaded scripts/qa/hd-saddle.mjs [--pack <pack directory>]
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

const { values } = parseArgs({ options: { pack: { type: 'string' } } });
const pack = resolve(values.pack ?? fileURLToPath(new URL('../../private-assets/hd-pack/', import.meta.url)));
const { models } = JSON.parse(readFileSync(resolve(pack, 'pack-manifest.json'), 'utf8'));
const mountModel = models.find(m => m.entityId === 'foundation' && m.rig === 'quadruped');
const traveller = models.find(m => m.kind === 'traveller' && m.clips.includes('ride'));
assert(mountModel && traveller, 'Expected HD mount and traveller');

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
for (const model of [mountModel, traveller]) {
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
const { FoundationCompanion } = await load('FoundationCompanion');
const { HdTraveller } = await load('hdTraveller');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
const renderer = { compile() {}, initTexture() {}, properties:{get:()=>({})} };
const detach = actors.configureHdRenderer(renderer, scene, camera);
actors.setHdFailureHandler(error => { throw error; });
const owner = new THREE.Group();
scene.add(owner);
const pet = new FoundationCompanion(false);
owner.add(pet.group);
const hero = new HdTraveller(owner, traveller);
const mount = pet.hd;
assert(mount);
const rider = hero.handle;
await actors.waitForHdActors();
assert(hero.ready && rider.root.visible && mount.root.visible);

const eps = .001;
const report = {
  pass: false, frames: 0, scenarios: [], peakContactM: 0, peakSlipM: 0, peakSeatM: 0,
  peakProxyM: 0, minSwingM: Infinity, peakStretch: 0, minKneeM: Infinity, peakCenterM: 0,
  stance: 0, swing: 0, lods: [], overlapFrames: 0, peakSkinM: 0, peakSkinSlipM: 0,
  peakStepM: 0, peakSlope: 0, peakLiftM: 0, peakDismountM: 0, minSwingSkinM: Infinity, coastingFrames: 0,
};
const issues = new Map();
function check(ok, label, value) {
  if (!ok && !issues.has(label)) issues.set(label, {scenario, frame: report.frames, value});
}
function peak(key, value, bound=eps) {
  report[key] = Math.max(report[key], value);
  check(Number.isFinite(value) && value < bound, key, value);
}
function world(node) {
  assert(node);
  return node.getWorldPosition(new THREE.Vector3());
}
function visibleLevels(handle) {
  const nodes = handle.root.children.filter(n => n.visible && n.name.startsWith('qa-level-'));
  assert(nodes.length > 0);
  return nodes;
}
const tags = ['fl','fr','bl','br'];
const soleVertices = new WeakMap();
function skinPoint(level, tag) {
  const mesh = level.getObjectByProperty('isSkinnedMesh', true);
  const {position, skinIndex, skinWeight} = mesh.geometry.attributes;
  if (!soleVertices.has(mesh)) {
    const feet = {};
    for (const side of tags) {
      const idx = mesh.skeleton.bones.findIndex(bone => bone.name === 'paw_'+side);
      let lowest = -1;
      for (let i = 0; i < position.count; i++) {
        if (skinIndex.getX(i) === idx && skinWeight.getX(i) > .999 &&
            (lowest < 0 || position.getY(i) < position.getY(lowest))) lowest = i;
      }
      assert(lowest >= 0, 'No rigid foot pad in mesh');
      feet[side] = lowest;
    }
    soleVertices.set(mesh, feet);
  }
  const i = soleVertices.get(mesh)[tag];
  const vertex = new THREE.Vector3().fromBufferAttribute(position, i);
  return mesh.applyBoneTransform(i, vertex).applyMatrix4(mesh.matrixWorld);
}
const offset = new THREE.Vector3();
const anchors = new Map(), skinAnchors = new Map();
const lods = new Set();
const previous = new Map();
const gaits = new Set();
let scenario, riding = false, reduced = false, x = 168, z = -245, yaw = .04, far = false;
let pivotX = x, pivotZ = z, hill = false;
function ground(px, pz) {
  if (!hill) return 2.05;
  // The approach changes grade continuously. Farther up the hill there
  // is a stable cross slope combined with a longitudinal climb.
  const d = .8*(px-pivotX)+.6*(pz-pivotZ);
  const ramp = THREE.MathUtils.clamp(d, 0, 9);
  return 2.05 + .036*(px-pivotX) + .292*(ramp*ramp/18 + Math.max(0, d-9));
}
const surface = { sampleVisualGround: ground };
mount.setGroundSampler(ground);
rider.setGroundSampler(ground);

function step(dt, speed, turn) {
  const moving = speed > .08;
  yaw += dt*turn;
  x += dt*speed*Math.sin(yaw);
  z += dt*speed*Math.cos(yaw);
  owner.position.set(x, ground(x,z), z);
  owner.rotation.y = yaw;
  camera.position.copy(owner.position).add(offset.set(0, 1, far ? 62 : 5));
  // Same order as WorldPage, including the previous frame's rider offset.
  hero.update(dt, {speed, yawRate:turn, flying:false, boosting:speed>13}, false, riding, 0, reduced, false);
  pet.update(dt, true, riding, false, speed, reduced, surface);
  if (riding) assert(actors.alignHdSockets(rider, mount));
  scene.updateMatrixWorld(true);
  ++report.frames;
  report.peakSlope = Math.max(report.peakSlope, Math.hypot(
    ground(x+.1,z)-ground(x,z), ground(x,z+.1)-ground(x,z))/.1);

  const beasts = visibleLevels(mount), heroes = visibleLevels(rider);
  const saddle = world(mount.socket('socket_saddle'));
  if (beasts.length === 2) report.overlapFrames++;
  for (const level of beasts) {
    lods.add(level.name.at(-1));
    peak('peakProxyM', world(level.getObjectByName('socket_saddle')).distanceTo(saddle));
  }
  if (riding) {
    const seat = world(rider.socket('socket_seat'));
    peak('peakSeatM', seat.distanceTo(saddle));
    peak('peakCenterM', Math.abs(pet.group.position.x));
    for (const level of heroes) {
      peak('peakSeatM', world(level.getObjectByName('socket_seat')).distanceTo(saddle));
      for (const side of ['l','r']) {
        const knee = owner.worldToLocal(world(level.getObjectByName('shin_'+side)));
        const span = Math.abs(knee.x - owner.worldToLocal(saddle.clone()).x);
        report.minKneeM = Math.min(report.minKneeM, span);
        check(span > .31, 'knee clearance', span);
      }
    }
    check(!rider.root.getObjectByName('hd-contact')?.visible, 'rider shadow', true);
  } else {
    check(rider.root.position.length()<eps, 'dismount offset', rider.root.position.length());
    for (const side of ['l', 'r']) {
      const foot = world(rider.socket('socket_sole_'+side));
      if (!moving) peak('peakDismountM', Math.abs(foot.y-ground(foot.x,foot.z)));
    }
  }
  const active = beasts.find(level=>level.getObjectByProperty('isSkinnedMesh',true)?.castShadow);
  assert(active);
  check(mount.root.getObjectByName('hd-contact')?.visible, 'missing shadow', true);
  for (const tag of tags) {
    const key = 'socket_paw_'+tag;
    const paw = active.getObjectByName(key);
    const at = world(paw);
    peak('peakProxyM', at.distanceTo(world(mount.socket(key))));
    const {hdClip:clip, hdStance:stance, hdStretch:stretch, hdPhase:phase} = paw.userData;
    const err = at.y-ground(at.x,at.z);
    check(typeof stance==='boolean' && Number.isFinite(phase), 'missing IK', tag);
    const prior = previous.get(tag);
    if (moving) {
      check(clip === (speed>3?'run':'walk'), 'wrong gait', clip);
      check(stance === (phase <= (clip==='walk' ? .625 : .4375)), 'gait support', phase);
      if (prior?.clip === clip) {
        const stride = paw.userData.hdHeightM * (clip==='walk' ? .42 : .66);
        const travelled = (phase-prior.phase+1)%1 * stride;
        peak('peakStepM', Math.abs(travelled-speed*dt));
      }
      gaits.add(clip);
    }
    if (stance) {
      ++report.stance;
      const skin = skinPoint(active, tag);
      peak('peakSkinM', Math.abs(skin.y-ground(skin.x,skin.z)));
      peak('peakContactM', Math.abs(err));
      if (prior?.stance && prior.riding === riding &&
          (prior.clip !== clip || !moving || phase >= prior.phase)) {
        const anchor = anchors.get(tag);
        peak('peakSlipM', Math.hypot(at.x-anchor.x,at.z-anchor.z));
        const pad = skinAnchors.get(tag);
        peak('peakSkinSlipM', Math.hypot(skin.x-pad.x,skin.z-pad.z));
      } else {
        anchors.set(tag,at);
        skinAnchors.set(tag,skin);
      }
    } else if (stance === false) {
      ++report.swing;
      const skin = skinPoint(active, tag);
      const above = skin.y-ground(skin.x,skin.z);
      report.minSwingSkinM = Math.min(report.minSwingSkinM, above);
      check(above >= 0, 'swing pad penetration', above);
      report.minSwingM = Math.min(report.minSwingM, err);
      report.peakLiftM = Math.max(report.peakLiftM, err);
      check(err >= 0, 'swing penetration', err);
    }
    if (stretch !== undefined) peak('peakStretch',stretch,.18);
    previous.set(tag,{clip,phase,stance,riding});
  }
}
function run(name, frames, speed=0, turn=0, dt=1/60) {
  report.scenarios.push(scenario=name);
  const stance = report.stance, swing = report.swing;
  for (let i=0;i<frames;i++) step(dt,speed,turn);
  check(report.stance>stance && (!speed || report.swing>swing), 'incomplete stance or swing', name);
}

// GroundTravelController eases into movement and decays the remaining
// speed exponentially after key-up. Speed can pass below the idle cutoff
// several frames before the last small translation stops.
function throttle(fps) {
  const dt = 1 / fps;
  report.scenarios.push(scenario = 'accelerate-and-release-' + fps);
  const start = report.coastingFrames;
  for (let frame = 1; frame <= Math.ceil(fps * 1.5); frame++) {
    const ratio = frame <= fps ? 1 - Math.exp(-16 * frame * dt) : Math.exp(-24 * (frame - fps) * dt);
    const speed = 15.6 * ratio * dt > .0001 ? 15.6 * ratio : 0;
    if (speed > 0 && speed <= .08) report.coastingFrames++;
    far = frame >= fps * .45 && frame < fps * .85 || frame >= fps * 1.2;
    step(dt, speed, frame < fps && fps === 30 ? 1.5 : 0);
  }
  assert(report.coastingFrames > start, 'missed the moving-to-idle transition');
}

try {
  run('follower',8);
  riding = true;
  run('mount',20);
  run('walk',96,2);
  run('run',50,12.3);
  run('turn',70,12.3,1.8);
  run('fast-turn',16,12.3,-5.5);
  run('brake-to-walk',35,2.3,1.1);
  run('stop',12);
  run('pause',5,0,0,0);
  run('overlay-idle',26);
  riding = false;
  pivotX = x; pivotZ = z;
  hill = true;
  run('dismount',24);
  run('cross-slope',6);
  riding = true;
  run('mount-on-slope',18);
  run('walk-on-slope',72,2.4,-.8);
  run('climb',64,12.3,-.15);
  far = true;
  run('turn-and-switch-lod',42,12.3,-2.1);
  reduced = true;
  run('reduced-sprint',50,15.6,1.2,1/30);
  far = false;
  run('sprint-near',36,15.6,1.5);
  run('stop-on-slope',10);
  riding = false;
  run('dismount-on-slope',12);
  run('approach-at-speed',16,3.3);
  riding = true;
  run('mount-at-speed',32,7.8,-.9);
  riding = false;
  run('dismount-at-speed',16,3.3);
  run('halt',10);
  riding = true;
  reduced = false;
  run('remount-before-acceleration',8);
  throttle(60);
  throttle(30);
  riding = false;
  run('final-dismount',10);
  report.lods = [...lods];
  assert(gaits.size===2 && lods.size===2 && report.overlapFrames>0 && report.stance && report.swing);
  check(report.peakSlope>.25 && report.peakLiftM>.08, 'insufficient slope or lift', report.peakSlope);
  report.pass = !issues.size;
  console.log(JSON.stringify(report));
  if (issues.size) {
    console.error(JSON.stringify(Object.fromEntries(issues)));
    process.exitCode=1;
  }
} finally {
  hero.release();
  pet.dispose();
  detach();
  actors.disposeHdPool();
  hooks.deregister();
  delete globalThis.saddleBank;
}
