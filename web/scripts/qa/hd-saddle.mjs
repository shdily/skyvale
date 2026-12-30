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
let motion = 'full';
const listeners = new Set();
globalThis.saddleSettings = {
  getState:()=>({motion}),
  subscribe(fn) { listeners.add(fn); return ()=>listeners.delete(fn); },
};
function setMotion(reduce) {
  const previous = {motion};
  motion = reduce ? 'reduced' : 'full';
  for (const fn of listeners) fn({motion},previous);
}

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
  ['@/app/settings', 'export const useSettings=globalThis.saddleSettings;'],
  ['@/scene3d/manager/FrameStream', 'export function streamFor(){throw Error("Unexpected renderer call");}'],
  ['@/scene3d/shared/studioKit', 'export function disposeSubtree(){} export function getGlowOrbTexture(){}'],
  ['../render/painterly/figure', "import { MeshBasicMaterial } from 'three'; export const figurePaint=()=>new MeshBasicMaterial();"],
  ['./FamiliarSurfaces', 'export function familiarCornea(){}'],
  ['./art/meshpack', 'export function unpackMesh(){throw Error("Coarse fallback");}'],
  ['./art/familiars.mesh.json', 'export default {};'],
  ['../render/lodgeSites', 'export function guideLodgeCompanion(){} export function nearLodge(){}'],
  ['./coarseFoundation', 'export default class Coarse {constructor(){throw Error("Coarse fallback");}}'],
  ['./coarseStarterPortrait', 'export function starterPortrait(){throw Error("Coarse fallback");}'],
  ['../rpg/evolution', 'export const evolutionStageView=(_,stage)=>({stage,formAccent:"#ffffff"});'],
  ['../render/painterly/worldUniforms', 'export function sampleWorldWind(){}'],
]);
const base = new URL('../../src/world/nodes/', import.meta.url);
const dynamics = new URL('../render/flightDynamics.ts', base);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(base.href)) {
      if (stubs.has(specifier)) {
        return { shortCircuit: true, url: new URL('qa-'+encodeURIComponent(specifier)+'.stub', base).href };
      }
      if (specifier.startsWith('./') || specifier==='../render/flightDynamics') {
        return { shortCircuit: true, url:new URL(specifier+'.ts', base).href };
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.startsWith(base.href) && url!==dynamics.href) return next(url, context);
    const source = url.endsWith('.stub')
      ? stubs.get(decodeURIComponent(url.slice(base.href.length+3, -5)))
      : stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', shortCircuit: true, source };
  },
});
const load = name => import(new URL(name+'.ts', base));
const actors = await load('hdActors');
const { FoundationCompanion } = await load('FoundationCompanion');
const { ModelCompanion } = await load('ModelCompanion');
const { HdTraveller } = await load('hdTraveller');
const { FlightDynamics } = await import(dynamics);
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
  followFrames: 0, turnInPlaceFrames: 0, peakFollowLagM: 0,
  pivotSteps: 0, brakeSteps: 0, peakRecoveryLiftM: 0,
  flightFrames: 0, peakLaunchStepM: 0, peakDescentStepM: 0, peakFlightCenterM: 0,
  peakAirPawM: 0, minFlightBendRad: Infinity, peakTouchdownPawM: 0,
  impactLandings: 0, peakImpactStepM: 0, pausedLegChecks: 0, peakPausedLegRad: 0,
  flightSwaps: 0, peakSwapStepM: 0, peakCarrierErrorM: 0,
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
  // A fitted follower traces its own arc when the traveller turns. Sample
  // both endpoints independently of the pace supplied to the animation.
  const before = surface.petPoseClear && !riding && !previous.get('fl')?.riding && dt > 0
    ? world(pet.group) : undefined;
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
  let pawSpeed = speed;
  if (before) {
    const after = world(pet.group);
    pawSpeed = Math.hypot(after.x-before.x,after.z-before.z) / dt;
    ++report.followFrames;
    if (speed===0 && turn && pawSpeed>.08) ++report.turnInPlaceFrames;
    peak('peakFollowLagM', Math.hypot(pet.group.position.x-2.12,pet.group.position.z-.56), .251);
  }
  const moving = pawSpeed > .08;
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
    if (speed <= .08) {
      const pivot = scenario.startsWith('follow-pivot-');
      const brake = scenario.startsWith('follow-brake-');
      const level = heroes.find(level=>level.getObjectByProperty('isSkinnedMesh',true)?.castShadow);
      assert(level);
      let support = 0;
      for (const side of ['l', 'r']) {
        const tag = 'socket_sole_'+side;
        const sole = level.getObjectByName(tag);
        const foot = world(rider.socket(tag));
        const gap = foot.y-ground(foot.x,foot.z);
        peak('peakProxyM',foot.distanceTo(world(sole)));
        if (!pivot && !brake || sole.userData.hdStance) {
          ++support;
          peak('peakDismountM', Math.abs(gap));
        } else {
          // Turning in place and finishing the last stride after braking
          // each require a real swing. The other foot must stay grounded.
          check(sole.userData.hdStance===false && gap>=0,'lost footing',gap);
          peak('peakRecoveryLiftM',gap,.22);
          if (pivot) ++report.pivotSteps;
          else ++report.brakeSteps;
        }
      }
      check(support>0, 'both feet airborne at rest', support);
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
      check(clip === (pawSpeed>3?'run':'walk'), 'wrong gait', clip);
      check(stance === (phase <= (clip==='walk' ? .625 : .4375)), 'gait support', phase);
      if (prior?.clip === clip) {
        const stride = paw.userData.hdHeightM * (clip==='walk' ? .42 : .66);
        const travelled = (phase-prior.phase+1)%1 * stride;
        peak('peakStepM', Math.abs(travelled-pawSpeed*dt));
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

function checkRest() {
  for (const side of ['l','r']) {
    const foot = world(rider.socket('socket_sole_'+side));
    peak('peakDismountM', Math.abs(foot.y-ground(foot.x,foot.z)));
  }
  for (const [tag,paw] of previous) {
    check(paw.clip==='idle' && paw.stance, 'unsettled paw at rest', tag);
  }
}

// At the traveller's right shoulder, reversing the pivot changes a backward
// step into a forward one. Check both the moving arc and the first new step
// after braking, when a support anchor may belong to the previous gait.
function reversePivot(fps) {
  const dt = 1/fps, half = Math.ceil(fps/2);
  const turns = report.turnInPlaceFrames, pivots = report.pivotSteps;
  far = fps===30;
  run('follow-pivot-reverse-'+fps, half, 0, -1.3, dt);
  assert(report.turnInPlaceFrames>turns && report.pivotSteps>pivots, 'missing reverse pivot');
  for (const pace of [5.4,2.4]) {
    const suffix = pace+'-'+fps;
    const start = report.brakeSteps;
    report.scenarios.push(scenario='follow-accelerate-'+suffix);
    for (let frame=1;frame<=fps;frame++) {
      step(dt, pace*(1-Math.exp(-16*frame*dt)), 0);
    }
    const clip = pace>3 ? 'run' : 'walk';
    check(previous.get('fl').clip===clip, 'did not reach target pace', clip);
    run('follow-brake-hard-'+suffix, half, 0, 0, dt);
    assert(report.brakeSteps>start, 'missed the recovery step at '+suffix);
    checkRest();
  }
}

// Compare each visible leg with its own untouched bind pose. An actor
// created in midair must already be tucked on its first visible frame.
function airPaws(handle, model, level, tucked) {
  const bind = bank.get(model.entityId).levels[Number(level.name.at(-1))].scene;
  for (const tag of tags) {
    const name = 'socket_paw_'+tag;
    const paw = level.getObjectByName(name);
    check(!paw.userData.hdStance, 'airborne paw locked to ground', tag);
    peak('peakAirPawM', world(paw).distanceTo(world(handle.socket(name))));
    const shin = level.getObjectByName('shin_'+tag);
    if (!tucked || !shin) continue;
    const bend = shin.quaternion.angleTo(bind.getObjectByName(shin.name).quaternion);
    report.minFlightBendRad = Math.min(report.minFlightBendRad,bend);
    check(bend>.30, 'unfolded leg in flight', bend);
  }
}

// A rider can stay exactly on the socket while both rigs jump sideways
// together. Subtract the controller's actual lift before testing each step.
function verticalFlight(fps, grade) {
  report.scenarios.push(scenario='vertical-flight-'+(grade ? 'slope-' : 'flat-')+fps);
  const dt = 1/fps, tick = 1/120;
  const flight = new FlightDynamics();
  const floor = px => 2.05 + grade*(px-168);
  const field = {...surface, sampleVisualGround:floor};
  mount.setGroundSampler(floor);
  rider.setGroundSampler(floor);
  let height = 0, previousHeight = 0, hitWindow = 0, lastSeat, airTime, previousLegs;
  const reducedMotion = fps===30;
  setMotion(reducedMotion);
  const flightLevels = new Set();
  const start = report.flightFrames;
  function frame(flying, landing, elapsed=dt) {
    // WorldPage clears the walking mount on takeoff and keeps the rider
    // attached for the entire flight, including the last descending frame.
    const mounted = !flying && !landing;
    const attached = mounted || flying;
    const y = reducedMotion || !flying ? height : previousHeight;
    owner.position.set(168, floor(168)+y, -245);
    owner.rotation.y = 0;
    camera.position.copy(owner.position).add(offset.set(0, 1, flying && !landing ? 62 : 5));
    const telemetry = {speed:0, yawRate:0, strafe:0, boosting:false, flying, mounted,
      climb:THREE.MathUtils.clamp(flight.pose.verticalSpeed/12,-1,1),
      flightPose:flight.pose, walked:0, travelEpoch:0};
    hero.update(elapsed, telemetry, flying, attached, 0, reducedMotion, false);
    pet.update(elapsed, true, attached, flying, 0, reducedMotion, field);
    if (attached) assert(actors.alignHdSockets(rider, mount));
    scene.updateMatrixWorld(true);
    ++report.frames;
    const reacting = hitWindow>0;
    hitWindow = Math.max(0,hitWindow-elapsed);
    airTime = flying ? Math.min(1,(airTime ?? 0)+elapsed) : undefined;
    const clock = mount.root.userData.hdAirTime;
    check(flying ? Math.abs(clock-airTime)<1e-8 : clock===undefined, 'flight clock', {clock,airTime});
    const active = visibleLevels(mount).find(level=>level.getObjectByProperty('isSkinnedMesh',true).castShadow);
    const legs = tags.flatMap(tag=>['leg_'+tag,'shin_'+tag])
      .map(name=>active.getObjectByName(name).quaternion.clone().normalize());
    if (!elapsed && previousLegs) for (let i=0; i<legs.length; i++) {
      peak('peakPausedLegRad', previousLegs[i].angleTo(legs[i]));
      ++report.pausedLegChecks;
    }
    previousLegs = legs;
    if (!attached) {
      check(rider.root.position.length()<eps, 'touchdown offset', rider.root.position.length());
      for (const tag of tags) {
        check(active.getObjectByName('socket_paw_'+tag).userData.hdStance, 'unplanted paw after landing', tag);
        const paw = world(mount.socket('socket_paw_'+tag));
        peak('peakTouchdownPawM', Math.abs(paw.y-floor(paw.x)));
      }
      return;
    }
    const seat = world(rider.socket('socket_seat'));
    const saddle = world(mount.socket('socket_saddle'));
    peak('peakSeatM', seat.distanceTo(saddle));
    for (const level of visibleLevels(rider)) {
      peak('peakSeatM', world(level.getObjectByName('socket_seat')).distanceTo(saddle));
    }
    for (const level of visibleLevels(mount)) {
      peak('peakProxyM', world(level.getObjectByName('socket_saddle')).distanceTo(saddle));
      if (flying && y>.05) {
        flightLevels.add(level.name);
        // The hit take extends the legs away from the resting fold.
        // Recheck the settled bend once its 125 ms fade completes.
        airPaws(mount,mountModel,level,airTime>.25 && !reacting);
      }
    }
    owner.worldToLocal(seat);
    if (flying) {
      ++report.flightFrames;
      // Releasing the slope in one tick used to push the seat 40 cm
      // sideways. Bound its speed independently of the display cadence.
      const key = reacting ? 'peakImpactStepM' : landing ? 'peakDescentStepM' : 'peakLaunchStepM';
      peak(key, seat.distanceTo(lastSeat), 4*dt);
      if (y>4) peak('peakFlightCenterM', Math.abs(seat.x), .08);
    }
    lastSeat = seat;
  }
  for (let i=0; i<fps/2; i++) frame(false,false);
  flight.launch(0);
  // Match the fixed 120 Hz climb with no steering, then land vertically.
  // A whole number of ticks per render leaves the displayed pose one tick
  // behind physics unless reduced motion bypasses interpolation.
  for (let i=0; i<2*fps; i++) {
    const landing = i>=fps/2;
    for (let n=0; n<120/fps; n++) {
      const vertical = landing ? -THREE.MathUtils.clamp(height*1.8,8.8,52)
        : THREE.MathUtils.clamp((6.5-height)*4.5,10.5,13);
      previousHeight = height;
      height = Math.max(0,height+tick*vertical);
      if (!height) { flight.reset(); break; }
      flight.update(tick,0,vertical,0,height,landing,false);
    }
    frame(height>0,landing);
    if (!height) break;
  }
  assert(height===0 && report.flightFrames-start>fps, 'missing vertical flight or touchdown');
  assert.equal(flightLevels.size,2,'missing airborne level switch');
  for (let i=0; i<fps/2; i++) frame(false,true);
  for (const side of ['l','r']) {
    const foot = world(rider.socket('socket_sole_'+side));
    peak('peakDismountM', Math.abs(foot.y-floor(foot.x)));
  }
  if (!grade) return;
  // A direct reaction bypasses HdPet's idle clip. It must still clear
  // the flight clock on contact, including when a menu holds that frame.
  report.scenarios.push(scenario='flight-hit-pause-relaunch-'+fps);
  for (let attempt=0; attempt<2; attempt++) {
    height = previousHeight = 0;
    frame(false,false);
    flight.launch(0);
    frame(true,false,0);
    for (let i=0; i<fps*.30; i++) {
      previousHeight = height;
      height += 13*dt;
      flight.update(dt,0,13,0,height,false,false);
      frame(true,false);
      if (i===fps/10) frame(true,false,0);
    }
    if (!attempt) {
      pet.playAction('hit',.7);
      hitWindow = .7+.125;
    }
    while (height>0) {
      previousHeight = height;
      height = Math.max(0,height-8.8*dt);
      if (height) flight.update(dt,0,-8.8,0,height,true,false);
      else flight.reset();
      frame(height>0,true);
    }
    if (!attempt) {
      for (const level of visibleLevels(mount)) {
        check(level.getObjectByName('socket_paw_fl').userData.hdClip==='hit','hit ended before landing',fps);
      }
      ++report.impactLandings;
    }
    frame(false,true,0);
  }
}

// Switch a live flight preview between a torso-derived perch and an
// authored saddle. Keep the same controller and FlightSeat across swaps.
async function switchCarriers() {
  const config = JSON.parse(readFileSync(new URL('../rpg/companionSpecies.json',base),'utf8'));
  const stage = ({entityId}) => {
    if (config.species[entityId]?.ability==='flight') return 0;
    const index = config.evolution[entityId]?.findIndex(entry=>entry.ability==='flight');
    return index>=0 ? index+1 : -1;
  };
  const eligible = models.filter(model=>model.kind==='pet' && model!==mountModel && stage(model)>=0);
  const saddled = eligible.find(model=>model.sockets.includes('socket_saddle'));
  const perched = eligible.find(model=>!model.sockets.includes('socket_saddle'));
  // Smaller custom packs may supply only the ground mount and rider.
  if (!saddled || !perched) return;
  for (const model of [saddled,perched]) {
    const levels = [await decode(model.lod0,0), await decode(model.lod1,1)];
    bank.set(model.entityId,{model,levels,ready:Promise.resolve()});
  }
  report.scenarios.push(scenario='flight-carrier-preview-swap');
  const carrier = new ModelCompanion();
  owner.add(carrier.group);
  const dt = 1/60, speed = 10;
  const flight = new FlightDynamics();
  flight.launch(speed);
  let previousSeat, overlap = 0;
  const field = {sampleVisualGround:()=>2.05};
  try {
    for (const model of [perched,saddled,perched]) {
      if (previousSeat) ++report.flightSwaps;
      carrier.setSpecies({id:model.entityId},stage(model));
      const handle = carrier.hd;
      assert(handle);
      handle.setGroundSampler(field.sampleVisualGround);
      for (let i=0; i<54; i++) {
        // The first render uses the provisional height before the HD
        // sockets become available on the next animation frame.
        if (i===1) await actors.waitForHdActors();
        assert.equal(handle.root.visible,i>0);
        flight.update(dt,speed,0,1,6,false,false);
        owner.rotation.y += dt;
        owner.position.x += speed*dt*Math.sin(owner.rotation.y);
        owner.position.z += speed*dt*Math.cos(owner.rotation.y);
        owner.position.y = 8.05;
        camera.position.copy(owner.position).add(offset.set(0,1,i>=15 && i<36 ? 62 : 5));
        hero.update(dt,{speed,yawRate:1,strafe:0,climb:0,flying:true,boosting:false,flightPose:flight.pose},
          true,true,0,false,false);
        carrier.update(dt,true,false,false,undefined,speed,field);
        pet.update(dt,false,false,true,speed,false,field);
        const height = carrier.seatForFlight(false);
        const aligned = actors.alignHdSockets(rider,handle);
        assert.equal(aligned, i>0 && model===saddled);
        if (!aligned) hero.alignRider(height);
        scene.updateMatrixWorld(true);
        ++report.frames;
        const at = world(rider.socket('socket_seat'));
        if (aligned) {
          const levels = visibleLevels(handle);
          if (levels.length===2) ++overlap;
          for (const level of levels) {
            peak('peakSeatM',at.distanceTo(world(level.getObjectByName('socket_saddle'))));
            airPaws(handle,model,level,true);
          }
        }
        owner.worldToLocal(at);
        peak('peakCarrierErrorM', Math.hypot(at.x,at.y-height,at.z));
        if (previousSeat) peak('peakSwapStepM', at.distanceTo(previousSeat), .08);
        previousSeat = at;
      }
    }
    assert(overlap>0,'missing carrier LOD overlap');
  } finally {
    carrier.dispose();
  }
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
  // Keep the original 899 frames above, including the over-speed stress
  // case. Exercise the normal fitted field slot at today's travel speeds.
  Object.assign(surface,{petPoseClear:()=>true,fitCompanionSlot:()=>true});
  for (const fps of [30,60]) {
    const dt = 1/fps;
    const turns = report.turnInPlaceFrames;
    const pivots = report.pivotSteps, brakes = report.brakeSteps;
    far = fps===30;
    reduced = false;
    run('follow-pivot-'+fps, fps/2, 0, 1.3, dt);
    assert(report.turnInPlaceFrames > turns, 'stationary owner did not move the follower');
    run('follow-travel-'+fps, fps, 5.4, .6, dt);
    run('follow-sprint-'+fps, fps/2, 10.2, -.5, dt);
    riding = true;
    run('ride-travel-'+fps, fps/2, 11, .7, dt);
    run('ride-sprint-'+fps, fps/2, 13, -.8, dt);
    run('ride-capped-'+fps, fps/2, 13.6, 1.2, dt);
    riding = false;
    run('moving-dismount-'+fps, fps/2, 5.4, 0, dt);
    run('follow-brake-'+fps, fps/2, 0, 0, dt);
    assert(report.pivotSteps>pivots && report.brakeSteps>brakes,'missing human recovery step');
    checkRest();
  }
  assert(report.followFrames>0 && report.peakFollowLagM>.05);
  assert.equal(report.frames,1304);
  for (const fps of [30,45,60]) reversePivot(fps);
  for (const fps of [30,60,120]) for (const grade of [0,.30]) verticalFlight(fps,grade);
  assert(report.impactLandings===3 && report.pausedLegChecks>0);
  await switchCarriers();
  assert(Number.isFinite(report.minFlightBendRad),'missing flight rig');
  report.lods = [...lods];
  check(gaits.size===2 && gaits.has('walk') && gaits.has('run'), 'unexpected active gaits', [...gaits]);
  assert(lods.size===2 && report.overlapFrames>0 && report.stance && report.swing);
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
  delete globalThis.saddleSettings;
}
