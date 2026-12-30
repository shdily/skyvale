// CPU-only. Keep the real registry, handle lifecycle, LOD mixers, meshes and portrait controller.
// Synthetic decoded fixtures and a recording renderer stand in for private GLBs and WebGL.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const args = parseArgs({ options: { root: { type: 'string' } } });
const root = resolve(args.values.root ?? fileURLToPath(new URL('../../', import.meta.url)));
const require = createRequire(resolve(root, 'package.json'));
const T = require('three');
process.env.GOMAXPROCS = '1';
const source = `
  export { initAssetRegistry } from './src/world/nodes/assetRegistry';
  export { HD_RIG_REQUIREMENTS } from './src/world/nodes/hdContract';
  export * from './src/world/nodes/hdActors';
  export { FoundationCompanion } from './src/world/nodes/FoundationCompanion';
  export { ModelCompanion } from './src/world/nodes/ModelCompanion';
  export { createPortrait } from './src/world/nodes/CompanionPortrait';
  export { PARTNER_ACTION_SECONDS } from './src/world/nodes/partnerActions';
  export { getPartnerContact } from './src/world/nodes/partnerContact';
  export { CompanionFieldSites } from './src/world/nodes/CompanionFieldSites';
  export { WILD_HABITATS } from './src/world/rpg/wildHabitats';
  export { streamFor } from './src/scene3d/manager/FrameStream';
  export { MODEL_COMPANIONS } from './src/world/rpg/modelCompanions';
`;
const assets = `
  export class HdAssets { dispose() {} }
  export class HdContext {
    constructor(_, view) { this.view = view; fixture.contexts.add(this); }
    retain(model) {
      fixture.retained++;
      return { ready: Promise.resolve(), levels: [fixture.asset(model), fixture.asset(model)] };
    }
    release() { fixture.released++; }
    dispose() { fixture.contexts.delete(this); }
  }
  export async function hdStep(_, work) {
    const result = work();
    if (fixture.gate) await fixture.gate;
    return result;
  }
`;
const bundle = await build({
  absWorkingDir: root, bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node20',
  stdin: { contents: source, resolveDir: root, loader: 'ts' }, tsconfig: resolve(root, 'tsconfig.json'),
  define: { 'import.meta.env': '{}', __SKYVALE_ASSET_TIER__: 'fixture.tier', __SKYVALE_HD_MANIFEST__: '"pack-manifest.json"',
    __SKYVALE_HD_DIGEST__: 'fixture.digest' },
  plugins: [{ name: 'cpu-companions', setup(api) {
    api.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true }));
    api.onLoad({ filter: /hdAssets\.ts$/ }, () => ({ contents: assets, loader: 'js' }));
    api.onLoad({ filter: /(?:familiars|pets)\.mesh\.json$/ }, ({ path }) => ({
      contents: 'export default fixture.pack(' + JSON.stringify(basename(path)) + ',' + readFileSync(path, 'utf8') + ');',
      loader: 'js',
    }));
  } }],
});

function newSession(tier) {
  const fixture = {
    tier, contexts: new Set(), retained: 0, released: 0, reads: 0, rendererCount: 0, draws: 0,
    disposed: 0, lost: 0, geometryDisposals: 0, covered: new Set(),
    pack(file, data) {
      return new Proxy(tier === 'hd-only' ? {} : data, {
        get(record, key) {
          assert.notEqual(tier, 'hd-only', 'covered pet touched empty ' + file + '.' + String(key));
          if (tier === 'overlay') {
            const id = file === 'pets.mesh.json' ? 'foundation' : String(key).replace(/(Wing|Tail|Vest)$/, '');
            assert.ok(!fixture.covered.has(id), 'covered pet touched ' + file + '.' + String(key));
          }
          fixture.reads++;
          return record[key];
        },
      });
    },
    asset(model) {
      const scene = new T.Group();
      const geometry = new T.BoxGeometry(1.4, model.heightM, .6).translate(0, model.heightM / 2, 0);
      geometry.addEventListener('dispose', () => fixture.geometryDisposals++);
      const mesh = new T.SkinnedMesh(geometry, new T.MeshStandardMaterial());
      const bone = new T.Bone();
      bone.name = 'root';
      mesh.add(bone);
      mesh.bind(new T.Skeleton([bone]));
      scene.add(mesh);
      for (const name of model.sockets) {
        const socket = new T.Group();
        socket.name = name;
        socket.position.y = .82;
        bone.add(socket);
      }
      const animations = model.clips.map((name, index) => {
        const x = (index + 1) * .001;
        const track = new T.VectorKeyframeTrack('root.position', [0, 1], [x, 0, 0, x, 0, 0]);
        return new T.AnimationClip(name, 1, [track]);
      });
      return { scene, animations };
    },
  };
  class CpuRenderer {
    domElement = { remove() {} };
    constructor() { fixture.rendererCount++; fixture.lastRenderer = this; }
    initTexture() {}
    properties = { get: () => ({}) };
    compile(actor, camera, scene) {
      assert.equal(actor.visible, false);
      assert.equal(actor.parent.parent === scene || !!scene.getObjectById(actor.id), true);
      if (camera.isOrthographicCamera) fixture.portraitRenderer = this;
      if (fixture.fail) throw Error('synthetic shader failure');
    }
    async compileAsync(...args) { this.compile(...args); await fixture.gate; }
    render(scene, camera) {
      if (fixture.tier === 'hd-only') {
        assert.equal(this, fixture.portraitRenderer, 'portrait warmed in main world context');
        assert.ok(camera.right >= .7 && camera.top >= .5);
        assert.ok(scene.children[0].visible && scene.children[0].children[0].visible);
      }
      fixture.lastScene = scene;
      fixture.draws++;
    }
    setSize() {}
    dispose() { fixture.disposed++; }
    forceContextLoss() { fixture.lost++; }
  }
  const document = {
    baseURI: 'https://fixture.invalid/',
    createElement() {
      return { getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) };
    },
  };
  const mod = { exports: {} };
  const localRequire = id => id === 'three' ? { ...T, WebGLRenderer: CpuRenderer } : require(id);
  const load = new Function('module', 'exports', 'require', 'fixture', 'document', 'window', 'fetch',
    bundle.outputFiles[0].text);
  load(mod, mod.exports, localRequire, fixture, document, { devicePixelRatio: 1 }, async () => {
    assert.notEqual(tier, 'oss');
    return new Response(fixture.json);
  });
  const app = mod.exports;
  const models = app.MODEL_COMPANIONS.filter((pet, i) => tier === 'hd-only' || (tier === 'overlay' && i < 2))
    .map(({ id: entityId }, i) => {
      fixture.covered.add(entityId);
      const rig = entityId === 'foundation' ? 'quadruped' : ['biped', 'winged', 'aquatic', 'serpentine', 'quadruped'][i % 5];
      const spec = app.HD_RIG_REQUIREMENTS[rig];
      return { entityId, kind: 'pet', rig, heightM: 1.2, ...spec,
        clips: [...spec.clips, 'sniff', 'startle', 'look', 'shake'],
        lod0: { url: entityId + '/near.glb', bytes: 1, sha256: '0'.repeat(64) },
        lod1: { url: entityId + '/far.glb', bytes: 2, sha256: '1'.repeat(64) } };
    });
  fixture.json = JSON.stringify({ version: 1, models });
  fixture.digest = createHash('sha256').update(fixture.json).digest('hex');
  const scene = new T.Scene(), renderer = new CpuRenderer();
  const unregister = app.configureHdRenderer(renderer, scene, new T.PerspectiveCamera());
  return { app, scene, fixture, models, async finish() {
    unregister();
    renderer.dispose();
    renderer.forceContextLoss();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fixture.contexts.size, 0);
    assert.equal(fixture.retained, fixture.released);
    assert.equal(fixture.geometryDisposals, 0, 'a pet disposed geometry owned by the HD pool');
    assert.equal(fixture.disposed, fixture.rendererCount);
    assert.equal(fixture.lost, fixture.rendererCount);
    app.disposeHdPool();
  } };
}

function checkClip(pet, model, name) {
  const bone = posedRoot(pet);
  assert.equal(model.clips[Math.round(bone.position.x * 1000) - 1], name, model.entityId);
}

function posedRoot(pet) {
  let bone;
  pet.hd.root.traverseVisible(node => { if (node.isBone && node.name === 'root') bone = node; });
  assert.ok(bone, 'expected a visible, posed root bone');
  return bone;
}

function checkHitRecovery(mount, model) {
  // The fixture encodes clip numbers as millimetres of root translation.
  // A blended value is not a clip number. Verify the actual pose on the
  // first frame, throughout the 125 ms fade and after idle freezes.
  const from = model.clips.indexOf('hit') + 1;
  const to = model.clips.indexOf('idle') + 1;
  assert.ok(from && to);
  let elapsed = 0;
  for (const dt of [.02, .02, .02, .02, .02, .02, .005, .02]) {
    mount.update(dt, true, false, true, 8, true);
    elapsed += dt;
    const expected = T.MathUtils.lerp(from,to,T.MathUtils.smoothstep(elapsed,0,.125));
    const actual = posedRoot(mount).position.x * 1000;
    assert.ok(Math.abs(actual - expected) < 1e-5, 'hit recovery at ' + elapsed + 's: ' + actual + ' vs ' + expected);
  }
}

// The fixture has an empty player root. Its sleeve envelope is .94 m,
// or 1.22 m for the wider swing beside a rigid flying familiar. Project
// the nearest corner of each visible part through the three turn poses.
function cheerMark(pet, owner, mount) {
  const group = pet.group;
  group.updateWorldMatrix(true, true);
  const local = group.matrixWorld.clone().invert();
  const corner = new T.Vector3();
  let reach = 0;
  group.traverseVisible(node => {
    if (!node.isMesh || !node.geometry.getAttribute('position')) return;
    const box = new T.Box3().setFromBufferAttribute(node.geometry.getAttribute('position'))
      .applyMatrix4(local.clone().multiply(node.matrixWorld));
    if (box.isEmpty()) return;
    for (const angle of [-1.20, -1.02, -.84]) {
      corner.set(box.min.x, 0, box.max.z).multiply(group.scale)
        .applyAxisAngle(T.Object3D.DEFAULT_UP, angle);
      reach = Math.max(reach, -corner.x);
    }
  });
  assert.ok(reach > 0, 'empty cheer envelope');
  const sleeve = mount || pet.hd ? .94 : 1.22;
  return owner.localToWorld(new T.Vector3(sleeve + reach + .06, 0, .34));
}

function interactions(pet, id, owner, surface, models, app, fixture) {
  const mount = id === 'foundation';
  const model = models.find(m => m.entityId === id);
  const ground = mount || ['quadruped', 'biped'].includes(model?.rig);
  const retained = fixture.retained;
  const original = pet.hd;
  const slot = owner.localToWorld(new T.Vector3(.50, 0, .20));
  const world = new T.Vector3();
  const step = (dt, reduced, flying = false) => mount
    ? pet.update(dt, true, false, flying, 0, reduced, surface)
    : pet.update(dt, flying, reduced, false, undefined, 0, surface);
  step(0, true);
  const scale = pet.group.scale.clone();
  for (const reduced of [false, true]) {
    for (const [action, seconds] of Object.entries(app.PARTNER_ACTION_SECONDS)) {
      assert.ok(pet.interactWithPlayer(action, owner));
      const mark = action === 'cheer' ? cheerMark(pet, owner, mount) : slot;
      assert.ok(pet.interactionLift(action) > 0);
      const touch = ['pet','feed','highFive'].includes(action);
      const previous = pet.group.position.clone();
      for (let frame = 1; frame <= 40; frame++) {
        step(seconds / 40, reduced);
        assert.equal(pet.group.parent, owner);
        assert.equal(pet.group.visible, true);
        assert.equal(pet.hd, original);
        assert.equal(pet.group.scale.distanceTo(scale), 0);
        assert.equal(pet.partnerAction, frame < 40 ? action : undefined);
        const travel = pet.group.position.distanceTo(previous);
        assert.ok(travel < .42, 'discontinuous approach or departure');
        fixture.maxTravel = Math.max(fixture.maxTravel ?? 0, travel);
        previous.copy(pet.group.position);
        if (frame === 40 || !touch) assert.equal(app.getPartnerContact(pet.group), undefined);
        pet.group.getWorldPosition(world);
        assert.ok(world.toArray().every(Number.isFinite));
        if (ground) assert.ok(Math.abs(world.y - surface.sampleVisualGround(world.x, world.z)) < .001);
        if (frame >= 11 && frame <= 28) {
          const centreError = Math.hypot(world.x - mark.x, world.z - mark.z);
          let error = centreError;
          if (touch) {
            const contact = app.getPartnerContact(pet.group);
            const probe = pet.group.userData.partnerContact;
            assert.ok(contact?.target.isMesh && contact.point && contact.normal);
            assert.ok(Math.abs(contact.normal.length()-1) < .001);
            assert.equal(probe.target,contact.target.uuid);
            assert.ok(Number.isInteger(probe.vertex));
            // Synthetic rig fixtures omit skin weights. Public meshes are real.
            const local = new T.Vector3().fromBufferAttribute(contact.target.geometry.attributes.position,probe.vertex);
            error = local.distanceTo(contact.point);
            const point = owner.worldToLocal(contact.target.localToWorld(local));
            const small = ground && model && model.heightM * scale.y < .85;
            // The flying high five presents a wing from the side, in a slot
            // 5 cm wider and 3 cm farther forward than the muzzle actions.
            const wing = !ground && action === 'highFive';
            const offset = Math.hypot(point.x-(wing ? .45 : .40),point.z-(wing ? .33 : small ? .31 : .30));
            if (!ground) {
              const height = {pet:1.02, feed:.99, highFive:1.08}[action];
              assert.ok(Math.abs(point.y-height) < .001, 'hovering surface at wrong height');
            }
            assert.ok(offset < (ground ? .14 : .001), 'surface outside hand approach');
            fixture.maxContactOffset = Math.max(fixture.maxContactOffset ?? 0, offset);
            fixture.maxHistoricalOffset = Math.max(fixture.maxHistoricalOffset ?? 0, centreError);
            fixture.surfaceFrames = (fixture.surfaceFrames ?? 0) + 1;
          }
          assert.ok(error < .001, id + ' ' + action + ' contact error ' + error);
          fixture.maxReachError = Math.max(fixture.maxReachError ?? 0, error);
          fixture.contacts = (fixture.contacts ?? 0) + 1;
        }
        if (frame === 20 && model) {
          const expected = { pet: model.rig === 'quadruped' ? 'sit' : 'look', feed: 'sniff',
            highFive: 'startle', cheer: 'shake', guard: 'look', flight: model.rig === 'winged' ? 'glide' : 'look',
            assist: 'attack' };
          checkClip(pet, model, expected[action]);
        }
      }
      const returned = pet.group.position.clone();
      step(0, reduced);
      assert.ok(pet.group.position.distanceTo(returned) < .001, 'snap after ' + action);
      fixture.responses = (fixture.responses ?? 0) + 1;
    }
  }
  assert.ok(pet.interactWithPlayer('feed', owner));
  step(.16, false);
  const interrupted = pet.group.position.clone();
  assert.ok(pet.interactWithPlayer('highFive', owner));
  step(0, false);
  assert.ok(pet.group.position.distanceTo(interrupted) < .001);
  pet.playAction('hit', .24);
  step(.02, false);
  assert.equal(pet.partnerAction, undefined);
  step(.25, true);
  if (mount) {
    pet.interactWithPlayer('pet', owner);
    step(.25, false);
    pet.update(.016, true, true, false, 0, true, surface);
    assert.equal(pet.partnerAction, undefined);
    assert.equal(pet.group.position.x, 0);
    assert.equal(pet.group.position.z, .18);
    assert.equal(pet.interactWithPlayer('pet', owner), false);
    step(0, true);
    pet.interactWithPlayer('feed', owner);
    pet.update(.01, false, false, false, 0, false, surface);
    assert.equal(pet.partnerAction, undefined);
    step(0, true);
    assert.ok(pet.interactWithPlayer('flight', owner));
    for (let i = 0; i < 30; i++) step(.016, false, true);
    assert.equal(pet.partnerAction, 'flight');
    assert.ok(Math.hypot(pet.group.position.x-3.90*pet.group.scale.x,
      pet.group.position.y-.83,pet.group.position.z-.70)<.12,'mounted species flight formation');
    assert.ok(pet.group.position.y > .7);
    step(.5, true, true);
    assert.equal(pet.partnerAction, undefined);
  } else {
    pet.interactWithPlayer('flight', owner);
    for (let i = 0; i < 30; i++) step(.016, false, true);
    assert.equal(pet.partnerAction, 'flight');
    assert.ok(pet.group.position.x > 1.55 && pet.group.position.z < -.50, 'flight formation broken');
    step(.5, true, true);
    assert.equal(pet.partnerAction, undefined);
    step(0, true);
  }
  assert.equal(fixture.retained, retained, 'response created a second skeleton');
}

async function exercise(tier) {
  const { app, scene, fixture, models, finish } = newSession(tier);
  await app.initAssetRegistry();
  const owner = new T.Group();
  scene.add(owner);
  owner.position.set(13, 2.3, -11);
  owner.rotation.y = .33;
  const ground = { sampleVisualGround: () => 2.4, canExploreWithPet: false };
  const mount = new app.FoundationCompanion(false);
  const pet = new app.ModelCompanion();
  owner.add(mount.group, pet.group);
  mount.sync({ '1.1': true });
  mount.setQuality(2);
  assert.equal(!!mount.hd, fixture.covered.has('foundation'));
  if (mount.hd) assert.equal(mount.hd.root.visible, false);
  await app.waitForHdActors();
  mount.update(.02, true, false, false, 0, true, ground);
  assert.ok(Math.abs(mount.group.position.y - .1) < .001);
  if (mount.hd) {
    const model = models.find(m => m.entityId === 'foundation');
    mount.hd.setGroundSampler(ground.sampleVisualGround);
    mount.update(0, true, true, false, 2, true, ground);
    checkClip(mount, model, 'walk');
    assert.ok(Math.abs(mount.saddleHeight - mount.group.scale.y * .82) < .001);
    mount.update(0, true, true, false, 5, true);
    checkClip(mount, model, 'run');
    // Allow the 125 ms mixer transition to finish before reading the clip.
    mount.playAction('hit', .2);
    for (let i = 0; i < 4; i++) mount.update(.055, true, true, false, 5, true);
    checkClip(mount, model, 'hit');
    checkHitRecovery(mount, model);
    checkClip(mount, model, 'idle');
    // Once the preceding idle has frozen, a new hit must still blend back.
    mount.playAction('hit', .2);
    for (let i = 0; i < 4; i++) mount.update(.055, true, false, true, 8, true);
    checkClip(mount, model, 'hit');
    checkHitRecovery(mount, model);
    checkClip(mount, model, 'idle');
  } else {
    assert.ok(mount.group.getObjectByName('starter-head'));
    assert.ok(mount.group.getObjectByName('starter-saddle'));
  }
  interactions(mount, 'foundation', owner, ground, models, app, fixture);
  const sites = new app.CompanionFieldSites();
  scene.add(sites.group);
  await app.waitForHdActors();
  for (const site of app.WILD_HABITATS) {
    sites.update(.04, site.x, site.z, false);
    const node = sites.group.getObjectByName(site.id);
    assert.ok(node?.visible);
    assert.equal(!!node.getObjectByName('hd-' + site.petId), fixture.covered.has(site.petId));
  }
  sites.dispose();
  assert.equal(sites.group.parent, null);
  let last;
  for (const def of app.MODEL_COMPANIONS.filter(p => p.id !== 'foundation')) {
    pet.setSpecies(def, 0);
    assert.equal(pet.partnerAction, undefined);
    if (last) assert.equal(last.root.parent, null);
    last = pet.hd;
    assert.equal(!!pet.hd, fixture.covered.has(def.id));
    if (pet.hd) {
      assert.equal(pet.hd.root.visible, false);
      await pet.hd.ready;
      assert.equal(pet.hd.root.visible, true);
      pet.setSpecies(def, 2);
      assert.equal(pet.hd, last);
      const model = models.find(m => m.entityId === def.id);
      pet.update(0, false, true, false, ground, 1);
      const grounded = ['biped', 'quadruped'].includes(model.rig);
      // A grounded follower measures displacement between samples. The
      // initial placement seeds its world position, even with nonzero telemetry.
      if (grounded) {
        checkClip(pet, model, 'idle');
        const start = owner.position.clone();
        const forward = new T.Vector3(0, 0, 1).applyQuaternion(owner.quaternion);
        const dt = .02;
        // Walk at 1 m/s and return to the fixture origin. Let the 125 ms
        // blend finish before decoding the clip number from the root bone.
        for (let i = 1; i <= 20; i++) {
          owner.position.copy(start).addScaledVector(forward, dt * Math.min(i, 20 - i));
          pet.update(dt, false, true, false, ground, 1);
          if (i === 10) checkClip(pet, model, 'walk');
        }
      }
      checkClip(pet, model, model.rig === 'winged' ? 'fly' : grounded ? 'walk' : 'swim');
      if (grounded) {
        // Verify an actual stop independently of the later flight fallback.
        for (let i = 0; i < 16; i++) pet.update(.02, false, true, false, ground, 0);
        checkClip(pet, model, 'idle');
        const slope = { sampleVisualGround: (x, z) => 2.36 + .037 * (x - 13) - .041 * (z + 11) };
        for (let i = 0; i < 12; ++i) {
          owner.rotation.y = i * Math.PI / 6;
          // Exploration is forbidden in trials, while guarding and in combat.
          pet.update(.016, false, i % 2 === 0, i % 3 === 0, undefined, 1, slope);
          const feet = pet.group.getWorldPosition(new T.Vector3());
          const error = Math.abs(feet.y - slope.sampleVisualGround(feet.x, feet.z));
          assert.ok(error < .001, 'non-roaming feet left the surface: ' + error);
          fixture.soles = (fixture.soles ?? 0) + 1;
          fixture.maxError = Math.max(fixture.maxError ?? 0, error);
        }
      }
      pet.update(0, true, true, false, ground, 6);
      checkClip(pet, model, model.rig === 'winged' ? 'glide' : grounded ? 'idle' : 'swim');
      pet.playAction('attack', .2);
      for (let i = 0; i < 4; i++) pet.update(.055, false, true);
      checkClip(pet, model, 'attack');
    } else {
      assert.ok(pet.group.getObjectByName('familiar-body'));
      pet.update(.04, false, false);
    }
    pet.setSpecies(def, 2);
    assert.equal(pet.group.visible, true);
    interactions(pet, def.id, owner, ground, models, app, fixture);
    assert.ok(pet.interactWithPlayer('cheer', owner));
  }
  pet.setSpecies(undefined);
  assert.equal(pet.partnerAction, undefined);
  assert.equal(pet.interactWithPlayer('pet', owner), false);
  assert.equal(pet.group.children.length, 0);
  if (tier === 'hd-only') {
    pet.setSpecies(app.MODEL_COMPANIONS.find(def => def.id !== 'foundation'));
    const pending = pet.hd;
    pet.setSpecies(undefined);
    await pending.ready;
    assert.equal(pending.root.parent, null);
    assert.equal(pending.root.visible, false);
  }
  for (const { id } of [app.MODEL_COMPANIONS.find(def => def.id === 'foundation'),
    app.MODEL_COMPANIONS.find(def => def.id !== 'foundation')]) {
    const before = fixture.draws;
    const portrait = app.createPortrait('fixture', id, 1, {});
    if (fixture.covered.has(id)) {
      portrait.render(0, 0, true);
      assert.equal(fixture.draws, before);
    }
    await portrait.ready;
    portrait.resize(240, 215);
    portrait.render(0, 22, true);
    portrait.render(.04, 68, false);
    portrait.dispose();
    portrait.dispose();
    portrait.render(0, 0, true);
    assert.equal(fixture.draws, before + 2);
    let cancelled = false;
    app.streamFor(fixture.lastRenderer).enqueue(() => 'done', false, () => { cancelled = true; });
    assert.ok(cancelled, 'preview stream still accepts work after disposal');
  }
  if (tier === 'hd-only') {
    let open;
    fixture.gate = new Promise(resolve => { open = resolve; });
    const pending = app.createPortrait('race', 'foundation', 0, {});
    await new Promise(resolve => setImmediate(resolve));
    pending.dispose();
    open();
    await pending.ready;
    assert.equal(fixture.reads, 0);
  } else assert.ok(fixture.reads);
  mount.dispose();
  mount.dispose();
  pet.dispose();
  pet.dispose();
  assert.equal(owner.children.length, 0);
  await app.waitForHdActors();
  await finish();
  console.log(tier, { species: app.MODEL_COMPANIONS.length, covered: models.length, reads: fixture.reads,
    retained: fixture.retained, released: fixture.released, portraits: fixture.draws / 2,
    soles: fixture.soles ?? 0, maxError: fixture.maxError ?? 0,
    responses: fixture.responses, contacts: fixture.contacts, maxReachError: fixture.maxReachError,
    surfaceFrames: fixture.surfaceFrames, maxContactOffset: fixture.maxContactOffset,
    maxHistoricalOffset: fixture.maxHistoricalOffset, maxTravel: fixture.maxTravel });
}

async function reusePortrait() {
  const { app, fixture, finish } = newSession('hd-only');
  await app.initAssetRegistry();
  const portrait = app.createPortrait('visit', 'echo', 0, {});
  await portrait.ready;
  const rendererCount = fixture.rendererCount;
  const canvas = portrait.canvas;
  const renders = new Set();
  for (const id of ['echo', 'foundation', 'echo']) {
    await portrait.select(id, 0, {});
    portrait.resize(180, 160);
    portrait.render(.03, 5, false);
    const group = fixture.lastScene.children[0];
    assert.equal(fixture.lastScene.children.length, 1);
    renders.add(group);
    const rig = group.children[0];
    const retained = fixture.retained;
    const materials = [];
    rig.traverse(node => {
      if (node.isSkinnedMesh) materials.push(node.material);
    });
    assert.equal(materials.length, 2);
    const pigments = () => materials.map(m => m.uniforms.diffuse.value.toArray());
    const original = pigments();
    let first;
    for (const stage of [1, 2, 0, 1]) {
      await portrait.select(id, stage, { '1.1': stage > 0 });
      portrait.render(.03, stage * 75, !!stage);
      assert.equal(fixture.retained, retained, 'evolving a portrait spawned another skeleton');
      assert.equal(fixture.lastScene.children[0].children[0], rig);
      assert.equal(group.scale.x, 1 + stage * (id === 'foundation' ? .04 : .06));
      assert.deepEqual(pigments()[0], pigments()[1], 'LOD colours diverged');
      if (stage === 0) assert.deepEqual(pigments(), original);
      else assert.notDeepEqual(pigments(), original);
      if (stage === 1) {
        if (first) assert.deepEqual(pigments(), first, 'cumulative tint');
        first = pigments();
      } else if (stage === 2) assert.notDeepEqual(pigments(), first);
      assert.equal(portrait.canvas, canvas);
      assert.equal(fixture.rendererCount, rendererCount);
    }
  }
  portrait.dispose();
  assert.equal(renders.size, 3);
  assert.ok([...renders].every(group => !group.parent));
  assert.equal(fixture.reads, 0);
  await finish();
  console.log('PASS 3 selections, 12 form changes, both LODs, one portrait context');
}

async function rejectBadPreview() {
  const { app, fixture, finish } = newSession('hd-only');
  await app.initAssetRegistry();
  fixture.fail = true;
  const bad = app.createPortrait('bad', 'foundation', 0, {});
  await assert.rejects(bad.ready, /synthetic shader failure/);
  await assert.rejects(app.waitForHdActors(), /synthetic shader failure/);
  bad.render(0, 0, false);
  assert.equal(fixture.draws, 0);
  assert.equal(fixture.reads, 0);
  bad.dispose();
  await finish();
}

for (const tier of ['oss', 'overlay', 'hd-only']) await exercise(tier);
await reusePortrait();
await rejectBadPreview();
console.log('PASS companion CPU lifecycle, poses, saddle, preview registration and failure barrier');
