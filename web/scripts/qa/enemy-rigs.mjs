// CPU protocol regression: no renderer, browser, private pack or textures.
// Run in web/ with node scripts/qa/enemy-rigs.mjs [--root path/to/checkout].
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import { build } from 'esbuild';

process.env.GOMAXPROCS = '1';
const { values } = parseArgs({ options: { root: { type: 'string' } } });
const dir = resolve(values.root ?? fileURLToPath(new URL('../../', import.meta.url)));
const web = existsSync(join(dir, 'web/src')) ? join(dir, 'web') : dir;
const source = [
  "export * as THREE from 'three';",
  "export * from './src/world/nodes/EnemySystem';",
  "export { beginBattle, playTurn } from './src/world/combat/petBattle';",
  "export * from './src/world/nodes/hdActors';",
  "export * from './src/world/nodes/hdContract';",
  "export * from './src/world/nodes/hdMotion';",
  "export { skyWhale } from './src/world/render/skyWhale';",
  "export { GUARDIAN_HEIGHT } from './src/world/nodes/SanctuaryGuardians';",
  "export { WORLD_ENEMIES } from './src/world/rpg/rpgContent';",
  "export { SANCTUARIES } from './src/world/rpg/sanctuaries';",
].join('\n');
const { outputFiles } = await build({
  absWorkingDir: web, tsconfig: join(web, 'tsconfig.json'),
  stdin: { contents: source, resolveDir: web },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  define: { 'import.meta.env': '{"DEV":false,"PROD":true,"MODE":"production"}' },
  plugins: [{
    name: 'cpu-enemy-scene',
    setup(builder) {
      builder.onResolve({ filter: /\/(?:macroTerrain|hdPool|assetRegistry|coarseSkyWhale|worldUniforms)$/ }, args => ({
        path: args.path.split('/').at(-1), namespace: 'cpu',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'cpu' }, ({ path }) => ({ contents: {
        macroTerrain: 'export const WATER_LEVEL = -20, sampleContinentHeight = fixture.floor;',
        assetRegistry: 'export const ASSET_TIER = fixture.tier, getHdModel = fixture.get;',
        coarseSkyWhale: 'export function skyWhale(){fixture.sculpted = true}',
        worldUniforms: 'export function sampleWorldWind(out){return out.set(fixture.wind,0,0)}',
        hdPool: 'export class HdPool { acquire(...args){return fixture.acquire(...args)} dispose(){} drop(){} }',
      }[path] }));
    },
  }],
});
const load = compileFunction(outputFiles[0].text, ['module', 'fixture']);
const floor = (x, z) => 5 + x * .013 - z * .021;
const report = { uncovered: 0, actors: 0, bosses: 0, guardians: 0, released: 0, acquired: 0,
  poses: 0, telegraphs: 0, wards: 0, peakGroundError: 0, clips: new Set(), reduced: 0,
  mouthSamples: 0, maxMouthError: 0, impactSamples: 0, minHeading: 1, whaleFrames: 0 };

function runtime(tier) {
  const module = { exports: {} };
  const models = new Map(), calls = [];
  const fixture = {
    tier, models, calls, floor, wind: 0,
    get(id) { calls.push(id); return models.get(id); },
    acquire(model, root) { return acquire(module.exports, model, root); },
  };
  load(module, fixture);
  return { ...module.exports, fixture };
}

// Real AnimationMixer/HdPose and HdMotion. A synthetic skeleton and two
// disjoint LOD intervals stand in for GPU-backed HdPool model resources.
const records = new Map();
function acquire(api, model, root) {
  const { THREE, HdMotion, HdPose } = api;
  report.acquired++;
  const scene = new THREE.Group();
  const bone = new THREE.Bone();
  bone.name = 'body';
  scene.add(bone);
  const durations = { attack: 1.08, charge: 1.36, purify: 2.45, break: 1.54, hit: .48 };
  const poses = model.clips.map((clip, index) => {
    const duration = durations[clip] ?? .82;
    return new THREE.AnimationClip(clip, duration, [
      new THREE.NumberKeyframeTrack('body.rotation[x]', [0, duration/2, duration], [0, (index + 1) * .08, .01]),
    ]);
  });
  const sockets = new Map();
  for (const name of model.sockets ?? []) {
    const anchor = new THREE.Group();
    anchor.name = name;
    const side = name.endsWith('_r') ? -1 : name.endsWith('_l') ? 1 : 0;
    anchor.position.set(2 * side, name === 'socket_wake' ? 0 : 6, name === 'socket_wake' ? -10 : 3);
    bone.add(anchor);
    sockets.set(name, anchor);
  }
  // Match the production constructor, which reads sole spacing from the
  // unscaled bind hierarchy before cloning either LOD.
  if (model.rig === 'biped') {
    for (const side of ['l', 'r']) {
      const sole = new THREE.Object3D();
      sole.name = 'socket_sole_' + side;
      sole.position.x = (side === 'l' ? -1 : 1) * .04 * model.heightM;
      bone.add(sole);
    }
  }
  const motion = new HdMotion(model, poses, scene);
  assert.equal(motion.compact, model.rig === 'biped');
  const pose = new HdPose(scene, poses);
  const left = new THREE.Vector2(), right = new THREE.Vector2();
  const paint = interval => new THREE.ShaderMaterial({ uniforms: {
    uHdCoverage: { value: interval }, emissive: { value: new THREE.Color(.02, .01, .03) },
  } });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), [paint(left), paint(left), paint(right)]);
  mesh.userData.enemyId = model.entityId;
  let disposed = false;
  mesh.geometry.addEventListener('dispose', () => { disposed = true; });
  scene.add(mesh);
  root.add(scene);
  const record = { root, bone, left, right, motion, mesh, sockets, clips: new Set(), released: false };
  records.set(model.entityId, record);
  return {
    ready: model.fail ? Promise.reject(new Error('fixture failed')) : Promise.resolve(),
    socket: name => sockets.get(name),
    update(dt, clip, distance, speed, sample, phase) {
      assert.ok(!record.released);
      assert.ok(model.clips.includes(clip), model.rig + ' unsupported clip ' + clip);
      if (model.kind !== 'sky') assert.equal(typeof sample, 'function');
      record.clips.add(clip);
      report.clips.add(clip);
      record.sample = sample;
      record.speed = speed;
      left.set(0, .65);
      right.set(.65, 1);
      root.updateWorldMatrix(true, false);
      motion.advance(dt, clip, model.heightM * root.scale.y, speed, phase);
      pose.sample(motion, dt);
      scene.updateMatrixWorld(true);
      assert.ok(bone.matrixWorld.elements.every(Number.isFinite));
      assert.ok(Math.abs(bone.quaternion.lengthSq() - 1) < 1e-6);
      report.poses++;
    },
    release() {
      assert.equal(disposed, false, 'shared geometry disposed by unit');
      assert.equal(record.released, false);
      record.released = true;
      report.released++;
      pose.dispose();
      root.removeFromParent();
      scene.removeFromParent();
      mesh.geometry.dispose();
      for (const material of mesh.material) material.dispose();
    },
  };
}

function definitions(api) {
  return [...api.WORLD_ENEMIES, ...api.SANCTUARIES.map(site => site.eliteEnemy)];
}

function rough(api) {
  const { EnemyUnit, THREE } = api;
  for (const [index, def] of definitions(api).entries()) {
    const unit = new EnemyUnit(def, false, index);
    assert.equal(unit.isGuardian, index >= api.WORLD_ENEMIES.length);
    const player = unit.group.position.clone().add(new THREE.Vector3(1, 0, 5));
    assert.equal(unit.group.getObjectByName('hd-' + def.id), undefined);
    const body = [];
    unit.group.traverse(node => {
      if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshLambertMaterial && node.visible) body.push(node);
    });
    assert.ok(body.length, def.id + ' missing ordinary body');
    unit.poseDuel(.2, .62);
    unit.update(.04, player, true, true);
    unit.showDuelHealth(unit.maxHp - 1, true);
    unit.update(.04, player, true, true);
    assert.equal(unit.state, 'combat');
    assert.equal(unit.takeDamage(unit.maxHp * 10), true);
    assert.equal(unit.state, 'broken');
    unit.shatter();
    assert.equal(unit.group.visible, false);
    unit.startChallenge();
    assert.equal(unit.hp, unit.maxHp);
    unit.dispose();
    report.uncovered++;
  }
}

const oss = runtime('oss');
rough(oss);
assert.equal(oss.fixture.calls.length, 0);
const api = runtime('hd-only');
const { THREE, EnemyUnit, HD_RIG_REQUIREMENTS, HD_BOSS_CLIPS, fixture } = api;
const scene = new THREE.Scene();
const unregister = api.configureHdRenderer({}, scene, new THREE.PerspectiveCamera());
rough(api);
const roster = definitions(api);
assert.deepEqual(fixture.calls, roster.map(def => def.id));
const rigs = Object.keys(HD_RIG_REQUIREMENTS);
const player = new THREE.Vector3();
const center = new THREE.Vector3();
const seconds = 1 / 60;
const advance = (unit, frames) => {
  for (let frame = 0; frame < frames; frame++) unit.update(seconds, player, true, true);
};

for (const [index, def] of roster.entries()) {
  const guardian = index >= api.WORLD_ENEMIES.length;
  const hydra = def.archetype === 'hydra-boss';
  const rig = hydra ? 'serpentine' : rigs[index % rigs.length];
  const clips = [...HD_RIG_REQUIREMENTS[rig].clips];
  if (def.isBoss) clips.push(...HD_BOSS_CLIPS);
  const sockets = hydra ? ['socket_mouth', 'socket_mouth_l', 'socket_mouth_r', 'socket_wake'] : [];
  fixture.models.set(def.id, { entityId: def.id, rig, clips, sockets, heightM: def.isBoss ? 14 : 4 });
  const unit = new EnemyUnit(def, false, index);
  scene.add(unit.group);
  const root = unit.group.getObjectByName('hd-' + def.id);
  assert.ok(root && !root.visible, 'covered model must wait for warming');
  assert.equal(root.parent.children.length, 1, 'a covered enemy also built its rough body');
  assert.equal(unit.isGuardian, guardian);
  assert.ok(!unit.group.getObjectByName('guardian-contact'));
  if (guardian) unit.group.position.y = 2.8 + api.GUARDIAN_HEIGHT;
  await api.waitForHdActors();
  const record = records.get(def.id);
  assert.equal(record.root, root);
  assert.equal(root.visible, true);
  assert.equal(record.mesh.userData.enemyId, def.id);
  const flying = ['winged', 'aquatic', 'serpentine'].includes(rig);
  for (let frame = 0; frame < 72; frame++) {
    const before = unit.group.position.clone();
    player.copy(before).addScalar(12);
    unit.update(seconds, player, guardian, guardian);
    root.getWorldPosition(center);
    const y = guardian ? 2.8 : floor(center.x, center.z);
    assert.ok(Math.abs(y - record.sample(center.x, center.z)) < 1e-7);
    if (flying) assert.ok(center.y > y);
    else {
      const error = Math.abs(center.y - y);
      assert.ok(error < .001, def.id + ' footing ' + error);
      report.peakGroundError = Math.max(report.peakGroundError, error);
    }
    const speed = Math.hypot(before.x - unit.group.position.x, before.z - unit.group.position.z) / seconds;
    assert.ok(Math.abs(record.speed - speed) < 1e-7);
    assert.ok(unit.labelAnchor.y > center.y);
  }
  const idle = record.motion.name;
  if (!guardian && !flying) assert.ok(['walk', 'run'].includes(idle));
  const anchor = unit.group.position.clone();
  player.copy(anchor).add(new THREE.Vector3(0, 0, 7));
  if (def.isBoss) {
    // Real field windup, telegraph and recovery. No extra strike from a pose-only frame.
    let damage = 0;
    const phases = new Set();
    const attackPhases = [];
    const breath = root.getObjectByName('hd-mouth-breath');
    assert.equal(!!breath, hydra);
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    for (let frame = 0; frame < 154; frame++) {
      const hit = unit.update(seconds, player, true);
      damage += hit;
      if (hit) {
        assert.equal(record.motion.name, 'attack');
        assert.equal(record.motion.phase, .5);
        assert.equal(unit.attackPhase, 'recovery');
        report.impactSamples++;
      }
      if (record.motion.name === 'attack') attackPhases.push(record.motion.phase);
      if (breath?.visible) {
        const position = breath.geometry.getAttribute('position');
        const stride = position.count / 3;
        assert.equal(breath.geometry.drawRange.count, position.count);
        for (let j = 0; j < 3; ++j) {
          record.sockets.get(sockets[j]).getWorldPosition(p);
          breath.localToWorld(q.fromBufferAttribute(position, j * stride));
          report.maxMouthError = Math.max(report.maxMouthError, p.distanceTo(q));
          assert.ok(p.distanceTo(q) < .00001);
          report.mouthSamples++;
        }
      }
      phases.add(unit.attackPhase);
    }
    assert.ok(attackPhases[0] < .08 && attackPhases.at(-1) === 1);
    assert.ok(attackPhases.every((phase, i) => !i || phase >= attackPhases[i-1]));
    if (breath) assert.ok(!breath.visible && report.mouthSamples > 0);
    assert.ok(phases.has('windup') && phases.has('recovery'));
    assert.equal(damage, 34);
    assert.ok(record.clips.has('charge') && record.clips.has('attack'));
    report.telegraphs++;
    unit.resetAttack();

    // Drive the same health and ward handoff as DuelView with real turn results.
    const battleOrder = ['foundation', 'echo', 'moss'];
    const lead = battleOrder[report.wards];
    const initial = api.beginBattle({
      level: 8, maxShield: 170, cannonDamage: 34, companions: { foundation: 3, echo: 3, moss: 3 },
      battleOrder: [lead, ...battleOrder.filter(id => id !== lead)], activeCompanion: lead,
    }, def);
    const beats = api.playTurn(initial, { skill: 'signature' });
    assert.ok(beats.some(beat => beat.brokeWard));
    for (const beat of beats) {
      for (let frame = 0; frame < 44; frame++) {
        unit.poseDuel(beat.source === 'foe' ? frame / 44 : undefined, .5);
        assert.equal(unit.update(seconds, player, true, true), 0);
        if (frame === 22) unit.showDuelHealth(beat.state.foe.hp, beat.brokeWard === true);
      }
    }
    assert.equal(unit.hp, beats.at(-1).state.foe.hp);
    assert.ok(record.clips.has('hit') && record.clips.has('break'));
    report.wards++;
  }
  for (let frame = 0; frame < 60; frame++) {
    unit.poseDuel(frame / 60, .54);
    advance(unit, 1);
  }
  assert.ok(record.clips.has('attack'), def.id);
  for (const contact of [.27, .54, .82]) {
    unit.poseDuel(contact, contact);
    advance(unit, 1);
    assert.equal(record.motion.name, 'attack');
    assert.equal(record.motion.phase, .5);
    unit.poseDuel(1, contact);
    advance(unit, 1);
    assert.equal(record.motion.phase, 1);
    report.impactSamples++;
  }
  if (def.isBoss) assert.ok(record.clips.has('charge'));
  unit.poseDuel();
  unit.showDuelHealth(unit.hp - 1, true);
  advance(unit, 2);
  assert.equal(record.motion.name, 'hit');
  assert.ok(record.mesh.material[0].uniforms.emissive.value.r > .02);
  advance(unit, 14);
  if (def.isBoss) assert.equal(record.motion.name, 'break');
  assert.equal(unit.state, 'combat', 'a broken ward is not a kill');
  advance(unit, 32);
  assert.deepEqual(unit.group.position, anchor, 'attack shifted the targeting origin');
  assert.ok(Math.abs(record.mesh.material[0].uniforms.emissive.value.r - .02) < 1e-8);
  assert.ok(Math.abs(record.bone.rotation.x) > .0001, 'skeleton did not move');
  unit.showDuelHealth(0);
  advance(unit, 14);
  assert.equal(unit.state, 'broken');
  unit.shatter();
  assert.equal(unit.state, 'defeated');
  assert.equal(unit.group.visible, true);
  if (def.isBoss) assert.equal(record.motion.name, 'purify');
  for (let frame = 0; frame < 35; frame++) unit.updatePurification(seconds);
  assert.ok(Math.abs(record.motion.phase - 35*seconds/.96) < 1e-8);
  assert.ok(record.right.y > 0 && record.right.y < 1);
  assert.ok(Math.abs(record.left.y - record.right.x) < 1e-7, 'LOD fade gap');
  for (let frame = 0; frame < 30; frame++) unit.updatePurification(seconds);
  assert.equal(unit.group.visible, false);
  assert.equal(record.motion.phase, 1);
  assert.equal(root.parent, null);
  assert.ok(record.released);
  unit.startChallenge();
  await api.waitForHdActors();
  assert.equal(unit.group.visible, true);
  assert.equal(unit.hp, unit.maxHp);
  const second = records.get(def.id);
  assert.notEqual(second, record);
  unit.setReduceMotion(true);
  unit.poseDuel(.25, .5);
  advance(unit, 2);
  assert.equal(second.motion.name, 'idle');
  assert.ok(!second.root.getObjectByName('hd-mouth-breath')?.visible);
  assert.equal(second.root.rotation.x, 0);
  unit.shatter();
  assert.equal(unit.group.visible, false);
  assert.ok(second.released);
  report.reduced++;
  unit.dispose();
  unit.dispose();
  unit.group.removeFromParent();
  report.actors++;
  report.bosses += Number(def.isBoss);
  report.guardians += Number(guardian);
}

// The HD carrier faces +Z. Test turns, a rotated parent, breath/wake
// attachment lifecycle and a paused frame without allocating a GL context.
api.skyWhale({});
assert.ok(fixture.sculpted);
fixture.models.set('sky-whale', { entityId:'sky-whale', kind:'sky', rig:'aquatic', clips:['idle','swim'],
  heightM:11.58, sockets:['socket_wake'] });
const group = new THREE.Group();
group.rotation.y = .74;
group.position.set(150, 28, -82);
scene.add(group);
let tick;
const clean = [];
api.skyWhale({ group, animate(fn){ tick = fn; }, onDispose(fn){ clean.push(fn); } });
await api.waitForHdActors();
const whale = records.get('sky-whale');
const carrier = whale.root.parent;
const wake = group.children.find(c => c.isPoints);
const forward = new THREE.Vector3(), delta = new THREE.Vector3();
const last = new THREE.Vector3(), previous = new THREE.Vector3();
const points = wake.geometry.getAttribute('position');
const frequency = .135;
const frameCount = 2880;
const interval = (Math.PI*2/frequency)/frameCount;
let checkedWind = false;
for (let frame = 0; frame <= frameCount; ++frame) {
  const time = interval * frame;
  tick(time, 2);
  assert.equal(whale.motion.name, 'swim');
  assert.ok(Math.abs(carrier.position.x + 7) <= 10.001 && Math.abs(carrier.position.z + 50) <= 6.001);
  forward.set(0, 0, 1).applyQuaternion(carrier.quaternion);
  if (frame) {
    delta.subVectors(carrier.position, last);
    assert.ok(delta.length() > 0);
    report.minHeading = Math.min(report.minHeading, delta.normalize().dot(forward));
    assert.ok(previous.dot(forward) > .999);
    report.whaleFrames++;
  }
  last.copy(carrier.position);
  previous.copy(forward);
  if (frame === 3) {
    const origin = group.worldToLocal(whale.sockets.get('socket_wake').getWorldPosition(new THREE.Vector3()));
    const particle = new THREE.Vector3().fromBufferAttribute(points,0);
    const initial = particle.clone().sub(origin);
    const travel = forward.clone().setY(0).normalize();
    assert.ok(Math.abs(initial.dot(travel) + 2.3*interval) < .00001, 'wisp launched in front');
    fixture.wind = 1.2;
    tick(time, 2);
    assert.ok(wake.visible && particle.equals(delta.fromBufferAttribute(points,0)));
    tick(time + .5*interval, 2);
    const drift = delta.fromBufferAttribute(points,0).sub(particle).multiplyScalar(2 / interval);
    drift.setY(0).addScaledVector(travel,2.3).applyQuaternion(group.quaternion);
    assert.ok(drift.distanceTo(new THREE.Vector3(1.2,0,0)) < .001);
    checkedWind = true;
  }
}
assert.ok(checkedWind && report.minHeading > .999);
for (const fn of clean) fn();
assert.ok(!wake.parent && whale.released);
group.removeFromParent();

// A previously defeated save entry should be released before asynchronous
// acquisition. Conversely a broken or rejected pack must never show a fallback.
const first = roster[0];
const count = report.acquired;
const restored = new EnemyUnit(first, false, 0);
restored.shatter();
await api.waitForHdActors();
assert.equal(restored.group.visible, false);
assert.equal(report.acquired, count);
restored.dispose();
const active = new EnemyUnit(first, false, 0);
await api.waitForHdActors();
active.dispose();
assert.ok(records.get(first.id).released);
fixture.models.get(first.id).fail = true;
const failed = new EnemyUnit(first, false, 0);
const holder = failed.group.getObjectByName('hd-' + first.id).parent;
await assert.rejects(api.waitForHdActors(), /fixture failed/);
assert.equal(holder.children.length, 0);
failed.dispose();
unregister();
api.disposeHdPool();
assert.equal(report.acquired, report.released);
assert.equal(report.bosses, 3);
assert.equal(report.guardians, 4);
assert.equal(report.uncovered, report.actors * 2);
console.log('PASS enemy-rigs', JSON.stringify({ ...report, clips: [...report.clips].sort() }));
