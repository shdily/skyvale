// CPU-only contact checks against the real public roster and, when available,
// both compressed levels of each installed companion. No image decode or renderer.
// node --single-threaded scripts/qa/partner-surface.mjs [--pack <pack directory>]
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

const { values } = parseArgs({ options: { pack: { type: 'string' }, contact: { type: 'string' } } });
const pack = resolve(values.pack ?? fileURLToPath(new URL('../../private-assets/hd-pack/', import.meta.url)));
const manifest = resolve(pack,'pack-manifest.json');
const { models } = values.pack || existsSync(manifest) ? JSON.parse(readFileSync(manifest,'utf8')) : { models: [] };
const { species } = JSON.parse(readFileSync(new URL('../../src/world/rpg/companionSpecies.json', import.meta.url),'utf8'));
const roster = Object.entries(species);
assert.equal(roster.length,13);

// Keep the real skinned meshes and animation tracks. Skip all image decoding.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(parser => ({
  name: 'CPU_partner',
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
globalThis.partnerBank = bank;

const stubs = new Map([
  ['./assetRegistry', "export const ASSET_TIER='overlay', getHdModel=id=>globalThis.enableHd ? globalThis.partnerBank.get(id)?.model : undefined;"],
  ['./hdAssets', `
    export const hdStep=(_,f)=>Promise.resolve().then(f);
    export class HdAssets {dispose(){}}
    export class HdContext {
      constructor(_,view){this.view=view;}
      retain(model){return globalThis.partnerBank.get(model.entityId);}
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
    if (specifier === base.href+'partnerContact.ts') return {shortCircuit:true,url:specifier};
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
    const file = values.contact && url.endsWith('/partnerContact.ts') ? values.contact : new URL(url);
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
const { PARTNER_ACTION_SECONDS } = await load('partnerActions');
const { getPartnerContact, onPartnerContact } = await load('partnerContact');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
const renderer = { compile() {}, initTexture() {}, properties:{get:()=>({})} };
const detach = actors.configureHdRenderer(renderer, scene, camera);
actors.setHdFailureHandler(error => { throw error; });
const owner = new THREE.Group();
scene.add(owner);
owner.position.set(13,2.3,-11);
owner.rotation.y = .33;
const world = new THREE.Vector3(), point = new THREE.Vector3(), vertex = new THREE.Vector3();
const report = { publicModels: 0, hdModels: 0, contactFrames: 0, checkedVertices: 0, supportFeet: 0,
  jumpCancellations: 0,
  lodPairs: {pet:0,feed:0,highFive:0}, maxLodGap: {pet:0,feed:0,highFive:0},
  maxGroundGap: 0, maxSupportSlip: 0, maxVertexError: 0, maxSurfaceStep: 0, raisedPadFrames: 0, near: 0, far: 0, maxOffset: 0, maxTravel: 0, minHeight: Infinity, maxHeight: 0, interruptions: 0 };
const actions = ['pet','feed','highFive'];
const pathHeight = owner.position.y;
const ground = { sampleVisualGround: (x,z) => pathHeight+.018*(x-13)-.013*(z+11) };

function checkVertex(pet, mark, action, hd) {
  const mesh = mark.target;
  const proxy = pet.group.userData.partnerContact;
  assert.equal(proxy.target,mesh.uuid);
  assert.ok(Number.isInteger(proxy.vertex));
  assert.ok(proxy.vertex >= 0 && proxy.vertex < mesh.geometry.attributes.position.count);
  // Bypass the actor's contact calculation. Three applies the current skin
  // itself, at the actual vertex reported to the draw-pass probe.
  mesh.getVertexPosition(proxy.vertex,vertex);
  const residual = vertex.distanceTo(mark.point);
  assert.ok(residual < 1e-6 && vertex.distanceTo(proxy.point)<1e-6,'contact left the animated surface');
  report.maxVertexError = Math.max(report.maxVertexError,residual);
  report.checkedVertices++;
  if (!hd) {
    const part = action === 'highFive' ? mesh.parent.name === 'starter-right-wing' || mesh.name === 'familiar-right-wing'
      : mesh.name === 'starter-mask' || mesh.name === 'familiar-mask';
    assert.ok(part,'wrong public interaction surface');
    return;
  }
  let level = mesh;
  while (level && !level.name.startsWith('qa-level-')) level = level.parent;
  assert.ok(level?.visible && mesh.castShadow,'inactive model received the contact');
  if (level.name === 'qa-level-0') report.near++;
  else report.far++;
  // Compare the two live, independently skinned vertices on the same
  // frame. Comparing consecutive frames would include the gesture itself.
  const peer = pet.response.modified.find(patch => patch.mesh !== mesh);
  if (peer) {
    mesh.localToWorld(vertex);
    peer.mesh.getVertexPosition(peer.vertex,world);
    peer.mesh.localToWorld(world);
    const delta = vertex.distanceTo(world);
    report.lodPairs[action]++;
    report.maxLodGap[action] = Math.max(report.maxLodGap[action],delta);
    assert.ok(delta < .001,'contact moved across model levels during ' + action);
  }
  const attrs = mesh.geometry.attributes;
  const primary = mesh.skeleton.bones[attrs.skinIndex.getX(proxy.vertex)];
  assert.ok(attrs.skinWeight.getX(proxy.vertex) > .72);
  assert.ok(action === 'highFive' ? ['paw_fl','wing_tip_l','fin_tip_l'].includes(primary.name) : primary.name === 'head',
    'wrong interaction joint');
  for (const name of ['socket_paw_fl','socket_wing_tip_l']) {
    const socket = primary.getObjectByName(name);
    if (!socket) continue;
    const stable = pet.hd.socket(name);
    assert.ok(socket.getWorldPosition(vertex).distanceTo(stable.getWorldPosition(world)) < .001,'stale attachment');
    if (name === 'socket_paw_fl') {
      assert.ok(world.y-ground.sampleVisualGround(world.x,world.z)>.1 && socket.userData.hdStance === false);
      report.raisedPadFrames++;
    }
  }
}

function measureFeet(pet, action, hd, planted) {
  let support = 0;
  pet.group.traverseVisible(node => {
    if (hd ? !node.name.startsWith('socket_paw_') || node.userData.hdStance !== true : node.name !== 'starter-hoof') return;
    node.getWorldPosition(world);
    if (!hd) world.y -= Math.hypot(...[1,5,9].map(i => node.matrixWorld.elements[i]));
    const error = Math.abs(world.y-ground.sampleVisualGround(world.x,world.z));
    report.maxGroundGap = Math.max(report.maxGroundGap,error);
    const previous = planted.get(node);
    if (previous) report.maxSupportSlip = Math.max(report.maxSupportSlip,previous.distanceTo(world));
    else planted.set(node,new THREE.Vector3());
    planted.get(node).copy(world);
    report.supportFeet++;
    support++;
  });
  assert.ok(support >= (hd && action === 'highFive' ? 3 : 4), 'missing supporting feet: '+support);
}

async function check([id,spec], hd, mobile) {
  const mount = id === 'foundation';
  const pet = mount ? new FoundationCompanion(mobile) : new ModelCompanion();
  owner.add(pet.group);
  camera.position.copy(owner.position).add(new THREE.Vector3(1,2,4));
  camera.updateMatrixWorld();
  if (!mount) pet.setSpecies({id,...spec},mobile ? 2 : 0);
  else if (mobile) pet.setQuality(2);
  await actors.waitForHdActors();
  assert.equal(!!pet.hd,hd);
  if (!mobile) {
    if (hd) report.hdModels++;
    else report.publicModels++;
  }
  const model = hd && bank.get(id).model;
  const quad = model?.rig === 'quadruped';
  const grounded = mount || quad;
  pet.hd?.setGroundSampler(ground.sampleVisualGround);
  const step = (dt, reduced, flying = false) => mount
    ? pet.update(dt,true,false,flying,0,reduced,ground)
    : pet.update(dt,flying,reduced,mobile,undefined,0,ground);
  step(0,true);
  const scale = pet.group.scale.clone();
  const small = quad && model.heightM*scale.y < .85;
  let updates = 0;
  onPartnerContact(pet.group, () => { updates++; });
  for (const reduced of [false,true]) {
    camera.position.z = owner.position.z + (reduced ? 90 : 4);
    camera.updateMatrixWorld();
    step(.016,reduced);
    for (const action of actions) {
      assert.ok(pet.interactWithPlayer(action,owner));
      const prior = pet.group.position.clone();
      const planted = new Map();
      const pairsBefore = report.lodPairs[action];
      const frames = mobile ? 84 : 40;
      let previous;
      for (let frame=1;frame<=frames;frame++) {
        const phase = frame/frames;
        const before = updates;
        if (hd && mobile && frame === 32) {
          camera.position.z = owner.position.z + (camera.position.z - owner.position.z > 45 ? 4 : 90);
          camera.updateMatrixWorld();
        }
        step(PARTNER_ACTION_SECONDS[action]/frames,reduced);
        assert.equal(pet.partnerAction,frame === frames ? undefined : action);
        assert.equal(pet.group.parent,owner);
        assert.equal(pet.group.visible,true);
        assert.equal(pet.group.scale.distanceTo(scale),0);
        const mark = getPartnerContact(pet.group);
        if (frame === frames) assert.equal(mark,undefined);
        report.maxTravel = Math.max(report.maxTravel,prior.distanceTo(pet.group.position));
        prior.copy(pet.group.position);
        if (phase < .26 || phase > .71) continue;
        assert.equal(updates,before+1,'missing contact event');
        assert.ok(mark?.target.isMesh && mark.point && mark.normal);
        assert.ok(Math.abs(mark.normal.length()-1) < 1e-5,'missing contact normal');
        owner.worldToLocal(mark.target.localToWorld(point.copy(mark.point)));
        assert.ok(point.toArray().every(Number.isFinite));
        report.contactFrames++;
        // Crouching feet need room even when the hand can reach closer.
        // Measure from the actual skinned surface, independently of the root.
        if (small) {
          const clearance = Math.hypot(point.x,point.z);
          report.minLowReachM = Math.min(report.minLowReachM ?? Infinity,clearance);
          assert.ok(clearance > .44,'low contact crossed into the crouching stance');
        }
        const offset = Math.hypot(point.x-.40,point.z-(small ? .31 : .30));
        report.maxOffset = Math.max(report.maxOffset,offset);
        report.minHeight = Math.min(report.minHeight,point.y);
        report.maxHeight = Math.max(report.maxHeight,point.y);
        if (mount && !hd && action === 'highFive') {
          assert.ok(point.y > 1.16 && point.y < 1.38,'starter wing beyond the shortest traveller’s reach');
        }
        if (previous) report.maxSurfaceStep = Math.max(report.maxSurfaceStep,previous.distanceTo(point));
        else previous = new THREE.Vector3();
        previous.copy(point);
        checkVertex(pet,mark,action,hd);
        if (grounded) measureFeet(pet,action,hd,planted);
      }
      if (hd && mobile) assert.ok(report.lodPairs[action] > pairsBefore, 'missing overlap during ' + action);
      step(0,reduced);
      assert.ok(pet.group.position.distanceTo(prior)<.001,'return jumped');
    }
  }
  pet.interactWithPlayer('feed',owner);
  step(.48,false);
  assert.ok(getPartnerContact(pet.group));
  const prior = pet.group.position.clone();
  pet.interactWithPlayer('highFive',owner);
  step(0,false);
  assert.ok(pet.group.position.distanceTo(prior)<.001,'interrupted position jumped');
  step(.32,false);
  assert.ok(getPartnerContact(pet.group));
  pet.playAction('hit',.24);
  assert.equal(getPartnerContact(pet.group),undefined);
  step(.26,true);
  assert.equal(pet.partnerAction,undefined);
  report.interruptions++;
  if (mount) {
    pet.interactWithPlayer('pet',owner);
    step(.5,false);
    pet.update(.016,true,true,false,0,true,ground);
    assert.equal(getPartnerContact(pet.group),undefined);
    assert.equal(pet.interactWithPlayer('pet',owner),false);
    assert.ok(pet.group.position.distanceTo(new THREE.Vector3(0,0,.18))<.001);
    assert.ok(pet.saddleHeight > .5);
    step(0,true);
  }
  // The field cancels a live cue when the traveller jumps. The companion
  // stays on the path below the airborne owner, then resumes ordinary follow.
  for (const reduced of [false,true]) {
    assert.ok(pet.interactWithPlayer('highFive',owner));
    step(.45,reduced);
    assert.ok(getPartnerContact(pet.group));
    pet.cancelInteraction();
    assert.equal(getPartnerContact(pet.group),undefined);
    assert.equal(pet.partnerAction,undefined);
    for (const rise of [.14,.28,.14,0]) {
      owner.position.y = pathHeight + rise;
      step(.025,reduced);
      assert.equal(getPartnerContact(pet.group),undefined);
      if (grounded) measureFeet(pet,'idle',hd,new Map());
    }
    report.jumpCancellations++;
  }
  // Taking off also clears both the marker and the temporary head turn.
  assert.ok(pet.interactWithPlayer('highFive',owner));
  step(.45,false);
  step(.016,false,true);
  assert.equal(getPartnerContact(pet.group),undefined);
  assert.equal(pet.partnerAction,undefined);
  assert.ok(pet.interactWithPlayer('flight',owner));
  for (let i=0;i<30;i++) step(.016,false,true);
  assert.equal(pet.partnerAction,'flight');
  if (mount) assert.ok(Math.hypot(pet.group.position.x-3.90*pet.group.scale.x,
      pet.group.position.y-.83,pet.group.position.z-.70)<.12,'mounted species flight formation');
  else assert.ok(pet.group.position.x > 1.55 && pet.group.position.z < -.50);
  step(.5,true,true);
  assert.equal(pet.partnerAction,undefined);
  step(0,true);
  pet.interactWithPlayer('pet',owner);
  step(.5,false);
  if (mount) pet.update(.01,false,false,false,0,false,ground);
  else pet.setSpecies(undefined);
  assert.equal(getPartnerContact(pet.group),undefined);
  assert.equal(pet.partnerAction,undefined);
  onPartnerContact(pet.group);
  pet.dispose();
}
try {
  globalThis.enableHd = false;
  for (const entry of roster) for (const mobile of [false,true]) await check(entry,false,mobile);
  globalThis.enableHd = true;
  for (const entry of roster) if (bank.has(entry[0])) for (const mobile of [false,true]) await check(entry,true,mobile);
  if (values.pack) assert.ok(report.hdModels > 0,'no installed companion matched the roster');
  if (report.hdModels) {
    assert.ok(report.near > 0 && report.far > 0,'both model levels must present contact geometry');
    if ([...bank.values()].some(({model}) => model.rig === 'quadruped')) assert.ok(report.raisedPadFrames > 0);
  }
  assert.equal(report.checkedVertices,report.contactFrames);
  assert.equal(report.contactFrames,336 * (report.publicModels+report.hdModels));
  assert.ok(report.supportFeet > 0 && report.maxGroundGap < .001 && report.maxSupportSlip < .001,
    'support pad left the ground or slipped during contact');
  assert.ok(report.maxTravel < .30 && report.maxSurfaceStep < .065,'discontinuous approach, release or surface change');
  assert.ok(report.maxOffset < .13 && report.minHeight > .28 && report.maxHeight < 1.56,
    'gesture surface outside the standing or crouching reach');
  console.log(JSON.stringify(report));
} finally {
  detach();
  hooks.deregister();
  delete globalThis.partnerBank;
  delete globalThis.enableHd;
}
