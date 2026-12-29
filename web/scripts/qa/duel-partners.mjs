// CPU-only scene test. Run in web/ using Node 24:
//   node scripts/qa/duel-partners.mjs [--json report.json]
// No renderer, images, browser, Vite server or app build. Keep the public meshes,
// character controllers, game rules, HD leases and animation clocks real.
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import * as THREE from 'three';

const { values } = parseArgs({ options: { json: { type: 'string' }, actors: { type: 'string' } } });
const src = new URL('../../src/', import.meta.url);
const report = { ok: false, oss: 0, hd: 0, frames: 0, attacks: 0, swaps: 0, wards: 0,
  guards: 0, knockbacks: 0, resonance: 0, reduced: 0, retreats: 0, interrupted: 0,
  acquired: 0, released: 0, minSeparation: 2, casts: 0, commands: 0, joins: 0,
  statusInks: 0, actorFrames: 0, closestEdge: 2, maxVertical: 0, victories: 0, retries: 0 };
const fixtures = {
  'world/nodes/assetRegistry.ts': 'export let ASSET_TIER="oss";export function setHD(){ASSET_TIER="hd-only"}' +
    'export const getHdModel=id=>globalThis.duelTest.models.get(id),getHdModels=()=>[...globalThis.duelTest.models.values()]',
  'world/nodes/hdPool.ts': 'export class HdPool { acquire(...a){return globalThis.duelTest.acquire(...a)} drop(){} dispose(){} }',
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
    if (values.actors && id.endsWith('/partnerActions.ts')) return { url: id, format: 'module', shortCircuit: true };
    const resolved = next(id, ctx);
    return json ? { ...resolved, format: 'module', importAttributes: {} } : resolved;
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    const key = url.slice(src.href.length);
    let source = fixtures[key];
    if (!source) {
      const other = values.actors && /^world\/nodes\/(PlayerAdventurer|hdTraveller|partnerActions)\.ts$/.test(key);
      const input = readFileSync(other ? join(values.actors, basename(key)) : new URL(url), 'utf8');
      source = /\.json(\?|$)/.test(url)
        ? 'const data=' + input + ';export default data;export const {palettes}=data;'
        : stripTypeScriptTypes(input, { mode: 'transform', sourceUrl: url });
    }
    return { format: 'module', source, shortCircuit: true };
  },
});

globalThis.window = Object.assign(new EventTarget(), { innerHeight: 960 });
const models = new Map(), leases = [], clips = new Set();
globalThis.duelTest = { models, acquire };
const load = name => import(new URL('world/' + name + '.ts', src));

let HdMotion;
function acquire(model, root) {
  const scene = new THREE.Group();
  const bones = [];
  function joint(parent, name, x = 0, y = 0, z = 0) {
    const bone = new THREE.Bone();
    bone.position.set(x, y, z);
    bone.name = name;
    bones.push(bone);
    parent.add(bone);
    return bone;
  }
  const base = joint(scene, 'root');
  const human = model.kind === 'traveller';
  if (human) {
    const hips = joint(base, 'hips', 0, .89);
    const chest = joint(hips, 'chest', 0, .34);
    joint(chest, 'head', 0, .29);
    joint(hips, 'socket_seat', 0, -.11);
    for (const side of ['l', 'r']) {
      const dx = side === 'l' ? 1 : -1;
      const thigh = joint(hips, 'upper_leg_' + side, dx * .12, -.03);
      const shin = joint(thigh, 'shin_' + side, 0, -.38, .02);
      const ankle = joint(shin, 'ankle_' + side, 0, -.38, -.02);
      joint(ankle, 'socket_sole_' + side, 0, -.10, .025);
      const arm = joint(chest, 'upper_arm_' + side, dx * .17, .12);
      const elbow = joint(arm, 'forearm_' + side, dx * .05, -.24);
      const hand = joint(elbow, 'hand_' + side, dx * .02, -.24);
      joint(hand, 'socket_' + (side === 'l' ? 'offhand' : 'weapon'));
    }
  }
  const geometry = new THREE.BoxGeometry(.64, model.heightM, .51).translate(0, model.heightM / 2, 0);
  const n = geometry.attributes.position.count * 4;
  const weights = new Float32Array(n);
  for (let i = 0; i < n; i += 4) weights[i] = 1;
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n), 4));
  const mat = new THREE.ShaderMaterial({ uniforms: {
    diffuse: { value: new THREE.Color(0xffffff) }, emissive: { value: new THREE.Color(0) },
  } });
  mat.name = 'hd-painterly';
  const mesh = new THREE.SkinnedMesh(geometry, mat);
  scene.add(mesh);
  root.add(scene);
  mesh.bind(new THREE.Skeleton(bones));
  const animations = model.clips.map(name => new THREE.AnimationClip(name, 1, [
    new THREE.NumberKeyframeTrack('root.rotation[x]', [0, .5, 1], [0, name === 'attack' ? .21 : .025, 0]),
  ]));
  const motion = new HdMotion(model, animations, scene);
  const mixer = new THREE.AnimationMixer(scene);
  const lease = { id: model.entityId, shots: [], released: false };
  leases.push(lease);
  report.acquired++;
  let last;
  return {
    ready: Promise.resolve(),
    socket(name) { return scene.getObjectByName(name); },
    update(dt, clip, _range, speed, floor, phase) {
      assert.equal(lease.released, false);
      assert.ok(!floor || Number.isNaN(floor(0, 0)), 'Unexpected outdoor ground in camera space');
      motion.advance(dt, clip, model.heightM, speed, phase);
      if (last?.getClip().name !== motion.name) {
        last?.stop();
        last = mixer.clipAction(animations.find(a => a.name === motion.name)).reset().play();
        if (!human) clips.add(motion.name);
      }
      if (!human && (clip === 'hit' || clip === 'attack')) {
        assert.ok(phase >= 0 && phase <= 1 && phase === motion.phase);
        lease.shots.push([clip, phase]);
      }
      last.time = motion.phase;
      mixer.update(0);
      scene.updateMatrixWorld(true);
    },
    release() {
      assert.equal(lease.released, false);
      lease.released = true;
      mixer.stopAllAction();
      mesh.skeleton.dispose();
      geometry.dispose();
      mat.dispose();
      scene.removeFromParent();
      report.released++;
    },
  };
}

function assertFinite(node) {
  assert.ok(node.matrixWorld.elements.every(Number.isFinite), 'Invalid transform: ' + node.name);
}
function countGeometry(group) {
  let count = 0;
  group.traverseVisible(part => {
    if (part.isMesh) count += part.geometry.attributes.position.count;
    assertFinite(part);
  });
  return count;
}

// Test screen bounds from the actual OSS vertices, without rendering an image.
function extent(group, camera) {
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const m = new THREE.Matrix4(), sample = new THREE.Vector3();
  const bounds = new THREE.Box3();
  group.traverseVisible(part => {
    if (!part.isMesh) return;
    m.multiplyMatrices(projection, part.matrixWorld);
    const vertices = part.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++) bounds.expandByPoint(sample.fromBufferAttribute(vertices, i).applyMatrix4(m));
  });
  return bounds;
}

async function check() {
  const { prepareTraveller } = await load('nodes/art/travellerMesh');
  await prepareTraveller('rowan');
  const { DuelView } = await load('combat/DuelView');
  const { SkillTrails } = await load('combat/SkillTrails');
  const { statuses } = await load('combat/statusEffects');
  const { MODEL_COMPANIONS } = await load('rpg/modelCompanions');
  const { evolutionStageView } = await load('rpg/evolution');
  const { WORLD_ENEMIES } = await load('rpg/rpgContent');
  const { SANCTUARIES } = await load('rpg/sanctuaries');
  const { beginBattle, playTurn } = await load('combat/petBattle');
  const hd = await load('nodes/hdActors');
  const registry = await load('nodes/assetRegistry');
  const { HD_RIG_REQUIREMENTS } = await load('nodes/hdContract');
  ({ HdMotion } = await load('nodes/hdMotion'));
  const encounters = [...WORLD_ENEMIES.filter(e => e.isBoss), WORLD_ENEMIES[0], ...SANCTUARIES.map(s => s.eliteEnemy)];
  const n = MODEL_COMPANIONS.length;
  assert.ok(n >= 13);
  for (const covered of [false, true]) {
    if (covered) {
      registry.setHD();
      const rigs = ['quadruped', 'aquatic', 'biped', 'winged', 'serpentine'];
      for (const [i, pet] of MODEL_COMPANIONS.entries()) {
        const rig = rigs[i % rigs.length];
        models.set(pet.id, { entityId: pet.id, kind: 'companion', rig, heightM: .75 + i * .05,
          clips: [...HD_RIG_REQUIREMENTS[rig].clips] });
      }
      models.set('rowan', { entityId: 'rowan', kind: 'traveller', rig: 'humanoid', heightM: 1.8,
        clips: [...HD_RIG_REQUIREMENTS.humanoid.clips] });
    }
    for (const [index, entry] of MODEL_COMPANIONS.entries()) {
      report.current = (covered ? 'hd/' : 'oss/') + entry.id;
      const backup = MODEL_COMPANIONS[(index + 1) % n];
      const game = {
        travellerId: 'rowan', completed: { '1.1': true },
        companions: { [entry.id]: 3, [backup.id]: 2 }, activeCompanion: entry.id,
        level: 5, maxShield: 185, cannonDamage: 44, evolutionStages: { [entry.id]: 2 },
      };
      const def = encounters[index % encounters.length];
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(46, 16 / 9, .1, 500);
      const unregister = hd.configureHdRenderer({}, scene, camera);
      const trainer = new THREE.Group();
      trainer.position.set(5, 1, 7);
      camera.position.set(4, 5, 12);
      camera.lookAt(trainer.position);
      const original = camera.clone();
      const foe = new THREE.Group();
      foe.position.set(2, 3, -7);
      scene.add(foe, trainer);
      const enemy = { def, group: foe, isGuardian: def.id.startsWith('sanctuary-'),
        resetAttack() {}, poseDuel() {}, update(_dt, target) { assert.ok(target.isVector3); },
        showDuelHealth(hp, ward) { assert.ok(hp >= 0); if (ward) report.wards++; } };
      let bursts = 0;
      const effects = { update() {}, spawnSeededBurst() { bursts++; }, spawnRingPulse() { bursts++; } };
      const state = beginBattle(game, def);
      if (!covered && index===0) {
        // A status uses both the strip and the chip paths. An incomplete ink
        // table used to throw at first contact on a super-effective attack.
        const ink = new SkillTrails();
        camera.updateMatrixWorld(true);
        for (const status of statuses) {
          const beat = { source: 'pet', state, skill: 'resonance', status, crit: true, damage: 12 };
          ink.draw(beat, trainer.position, foe.position, camera, 8, .66, false);
          const count = ink.mesh.geometry.drawRange.count;
          const buffer = ink.mesh.geometry.attributes.ink.data.array;
          assert.ok(count > 100 && count * 8 <= buffer.length);
          assert.ok(buffer.subarray(0, count * 8).every(Number.isFinite), status);
          report.statusInks++;
        }
        assert.ok(report.statusInks >= 11);
        ink.dispose();
      }
      let rays = 0;
      const view = new DuelView(camera, scene, trainer, enemy, game, effects, state, () => ++rays > 1);
      const fighter = view.fighter;
      const gesture = fighter.interactWithPartner.bind(fighter);
      const commands = [];
      fighter.interactWithPartner = (action, partner, lift) => {
        assert.ok(partner.visible && partner.parent === scene && partner !== fighter.group);
        assert.equal(partner.name, 'duel-partner');
        commands.push(action);
        report.commands++;
        gesture(action, partner, lift);
      };
      function frame(reduced = false) {
        view.update(1 / 24, reduced);
        scene.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
        assertFinite(camera);
        assertFinite(fighter.group);
        report.frames++;
      }
      if (covered) {
        frame();
        assert.equal(trainer.visible, true, 'Traveller hidden before preload');
        assert.ok(!view.actor.ready);
        await hd.waitForHdActors();
      }
      frame();
      assert.ok(!trainer.visible && view.root.visible && view.actor.group.visible);
      const form = evolutionStageView(entry.id, 2);
      assert.deepEqual(view.partner, { id: entry.id, accent: form.formAccent, ability: form.ability });
      assert.ok(rays > 6, 'Camera did not check the second subject');
      const actor = view.actor.group;
      assert.ok(actor.parent === scene && fighter.group.parent === view.root && actor !== view.root);
      const vertices = countGeometry(actor);
      if (covered) {
        assert.equal(vertices, 24, 'Covered partner built a second mesh');
        assert.ok(actor.getObjectByName('hd-' + entry.id));
        report.hd++;
      } else {
        assert.ok(vertices > 200, 'No articulated OSS companion');
        assert.ok(!actor.getObjectByName('hd-' + entry.id));
        report.oss++;
      }
      for (const aspect of [.48, 1, 2.3, 16 / 9]) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        window.innerHeight = aspect > 2 ? 320 : 960;
        frame();
        const human = view.root.position.clone().project(camera);
        const companion = actor.position.clone().project(camera);
        const gap = companion.x - human.x;
        report.minSeparation = Math.min(report.minSeparation, gap);
        assert.ok(gap > .38 && human.x > -.8 && companion.x < -.12);
        assert.ok(Math.abs(human.y) < .18 && Math.abs(companion.y) < .18);
        const bounds = extent(actor, camera);
        report.actorFrames++;
        report.closestEdge = Math.min(report.closestEdge, bounds.min.x - human.x);
        report.maxVertical = Math.max(report.maxVertical, Math.abs(bounds.min.y), Math.abs(bounds.max.y));
        assert.ok(bounds.min.x > -1 && bounds.max.x < .9 && bounds.min.y > -.98 && bounds.max.y < .98);
      }

      // Every skill must resolve exactly once. Damage, announcements and the
      // party HUD change at the contact frame, never during async warmup.
      async function run(beat, reduced = false) {
        let impacts = 0, finished = 0, maxOffset = 0, linked = false;
        const old = view.partner?.id;
        const start = view.actor?.group.position.clone();
        const before = bursts;
        const home = view.root.position.clone();
        const eye = camera.position.clone();
        const poses = new Set();
        view.animate(beat, () => {
          assert.equal(view.partner?.id, beat.state.team[beat.state.active].id);
          impacts++;
        }, () => { assert.equal(impacts, 1); finished++; });
        if (covered && beat.source === 'swap') {
          for (let i = 0; i < 6; i++) frame(reduced);
          assert.equal(view.partner?.id, old);
          assert.equal(impacts, 0);
          await hd.waitForHdActors();
        }
        for (let i = 0; i < 75 && !finished; i++) {
          frame(reduced);
          assert.ok(view.root.position.distanceTo(home) < 1e-6, 'Traveller lunged with partner');
          const visible = scene.children.filter(child => child.visible && child.name === 'duel-partner');
          assert.equal(visible.length, Number(!!view.partner));
          if (visible.length) {
            const subject = visible[0];
            assertFinite(subject);
            poses.add(subject.userData.pose);
            if (start) maxOffset = Math.max(maxOffset, subject.position.distanceTo(start));
            assert.ok(subject.position.distanceTo(home) > .035);
          }
          linked ||= !!view.harmony?.mesh.visible;
          if (reduced) assert.ok(camera.position.distanceTo(eye) < 1e-6);
        }
        assert.equal(finished, 1);
        assert.equal(impacts, 1);
        if (beat.state.result === 'won') {
          assert.equal(commands.at(-1), 'cheer');
          frame(reduced);
          assert.equal(view.actor.group.userData.pose, 'cheer');
          for (let k = 0; view.playing && k < 45; k++) frame(reduced);
          report.victories++;
        }
        assert.ok(!view.playing && !view.trails.mesh.visible && !view.harmony?.mesh.visible);
        if (reduced) {
          assert.equal(bursts, before);
          assert.ok(maxOffset < 1e-6);
          report.reduced++;
        } else if (beat.source === 'swap') {
          assert.ok(poses.has('enter'));
          if (old) assert.ok(poses.has('leave'));
          report.swaps++;
        } else if (beat.guarded || beat.skill === 'shelter') {
          assert.ok(poses.has('guard') && commands.includes('guard'));
          report.guards++;
        } else if (beat.skill && beat.damage > 0) {
          assert.ok(poses.has('attack') && maxOffset > .1);
          if (beat.skill === 'fusion') {
            assert.ok(linked && commands.includes('cheer'));
            report.resonance++;
          }
          report.attacks++;
        } else if (beat.source === 'foe' && beat.damage > 0 && !beat.statusTick) {
          assert.ok(poses.has('hit') && maxOffset > .01);
          report.knockbacks++;
        }
        report.casts++;
      }
      for (const beat of playTurn(state, { skill: 'signature' })) await run(beat);
      const charged = { ...state, team: state.team.map(p => ({ ...p, charge: 3 })) };
      const special = playTurn(charged, { skill: 'fusion' }).find(b => b.skill === 'fusion');
      assert.ok(special);
      await run({ ...special, crit: true });
      for (const beat of playTurn(state, { skill: 'shelter' })) await run(beat);
      await run({ state, source: 'foe', damage: 27 });
      frame(true);
      await run({ ...special, crit: true }, true);
      if (covered) {
        const lease = leases.filter(l => l.id === entry.id).at(-1);
        for (const clip of ['attack', 'hit']) {
          assert.ok(lease.shots.filter(([name]) => name === clip).length > 1);
        }
      }
      const swap = playTurn(state, { swap: 1 })[0];
      await run(swap);
      assert.equal(view.partner.id, backup.id);
      assert.equal(actor.parent, null);
      const faint = { ...swap.state, result: 'replace' };
      await run({ state: faint, source: 'foe', damage: 90 });
      assert.equal(view.partner, undefined);
      assert.equal(view.root.visible, true);
      report.retreats++;
      await run(playTurn(faint, { swap: 0 })[0]);
      assert.equal(view.partner.id, entry.id);
      report.joins++;
      if (index === 1) {
        // A wiped party cannot leave an orphan actor on screen. The retry
        // action, like the UI, supplies the initial team via a swap beat.
        await run({ state: { ...state, result: 'lost' }, source: 'foe', damage: 100 });
        assert.equal(view.partner, undefined);
        await run({ state, source: 'swap', damage: 0 });
        assert.equal(view.partner.id, entry.id);
        report.retries++;
      }
      if (index === 2) {
        await run({ ...special, state: { ...special.state, result: 'won', foe: { ...special.state.foe, hp: 0 } } });
      }
      if (index === 0) {
        // Closing a suspended swap must not resurrect an HD actor or deliver a
        // late impact into a new battle.
        const stale = () => assert.fail('Late callback');
        view.animate(swap, stale, stale);
        report.interrupted++;
      }
      view.dispose();
      view.dispose();
      if (covered) await hd.waitForHdActors();
      frame();
      assert.ok(trainer.visible && !view.partner && !view.playing);
      assert.equal(scene.children.length, 2);
      assert.ok(camera.position.equals(original.position) && camera.quaternion.equals(original.quaternion));
      unregister();
    }
  }
  hd.disposeHdPool();
  assert.equal(report.acquired, report.released);
  assert.ok(report.released >= n * 4 && leases.every(l => l.released));
  assert.ok(report.closestEdge > .09 && report.maxVertical < .7);
  assert.ok(report.victories >= 2 && report.retries === 2);
  assert.ok(report.wards > 0 && clips.has('attack') && clips.has('hit'));
  report.hdClips = [...clips].sort();
  for (const k of ['minSeparation', 'closestEdge', 'maxVertical']) report[k] = Number(report[k].toFixed(3));
}

try {
  await check();
  delete report.current;
  report.ok = true;
} catch (error) {
  report.error = error.stack ?? String(error);
  process.exitCode = 1;
} finally { hooks.deregister(); }
if (values.json) {
  mkdirSync(dirname(values.json), { recursive: true });
  writeFileSync(values.json, JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
