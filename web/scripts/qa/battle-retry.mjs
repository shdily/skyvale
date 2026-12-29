// From web/: node --single-threaded scripts/qa/battle-retry.mjs
// Real panel callbacks, combat rules, DuelView and HD lease barriers. No DOM,
// renderer, browser, build, save access or timers. Tick at 24 frames/second.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';

const src = pathToFileURL(resolve('src') + sep);
const panels = new URL('../../src/world/ui/', import.meta.url);
const load = name => import(new URL('world/' + name + '.ts', src));
const offsets = [0, 1, 4, 12];
const report = { ok: false, offsets, retries: 0, doubleClicks: 0, blocked: 0, resumed: 0,
  oss: 0, hd: 0, wild: 0, lowMotion: 0, suspended: 0, acquired: 0, released: 0 };
const models = new Map();
globalThis.window = Object.assign(new EventTarget(), { innerHeight: 960 });
globalThis.retryTest = { models, acquire };
const fixtures = {
  'world/nodes/assetRegistry.ts': 'export let ASSET_TIER="oss";export function setHD(){ASSET_TIER="hd-only"}' +
    'export const getHdModel=id=>globalThis.retryTest.models.get(id),getHdModels=()=>[...globalThis.retryTest.models.values()]',
  'world/nodes/hdPool.ts': 'export class HdPool { acquire(...a){return globalThis.retryTest.acquire(...a)} drop(){} dispose(){} }',
  'world/render/lodgeSites.ts': 'export function guideLodgeCompanion(){} export function nearLodge(){}',
  'world/render/painterly/worldUniforms.ts': 'export function sampleWorldWind(out){return out.set(0,0,0)}',
  'world/render/painterly/figure.ts': 'import { MeshLambertMaterial } from "three"; export const figureOutdoors={value:1};' +
    'export const figurePaint=(color,_,p)=>new MeshLambertMaterial({color,...p});',
  'world/render/pbrMaterials.ts': 'export function getGroundContactAoTexture(){return null}',
  'scene3d/shared/studioKit.ts': 'export function getGlowOrbTexture(){return null}' +
    'export function disposeSubtree(root){root.traverse(n=>{n.geometry?.dispose();n.material?.dispose?.()})}',
  'app/appSave.ts': 'export function readSaveRecord(){} export function writeSaveRecord(){throw Error("Unexpected save")}',

  'world/ui/widgets': 'export const PartnerMark=()=>null,FusionCrest=()=>null,VoyageIcon=()=>null,useFieldLayout=()=>false',
  'world/ui/hooks': 'export const { useState,useRef,useCallback,useMemo,useEffect }=globalThis.retryHooks',
};
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id = new URL(id, ctx.parentURL).href;
    if (id === 'react' && ctx.parentURL?.startsWith(src.href + 'world/ui/')) id = src.href + 'world/ui/hooks';
    if (!id.startsWith(src.href)) return next(id, ctx);
    if (/\/ui\/(PartnerMark|FusionCrest|VoyageIcon|FieldParty)$|\.css$/.test(id)) id = src.href + 'world/ui/widgets';
    if (id.endsWith('/ChallengeFusion')) id += '.tsx';
    if (!fixtures[id.slice(src.href.length)] && !/\.(tsx?|json)(\?|$)/.test(id)) id += '.ts';
    return { url: id, shortCircuit: true };
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    const key = url.slice(src.href.length);
    let source = fixtures[key];
    if (!source) {
      const file = /\/(PetBattlePanel|WorldBattlePanel)\.tsx$/.test(key)
        ? new URL(key.split('/').pop(), panels) : new URL(url);
      const text = readFileSync(file, 'utf8');
      source = /\.json(\?|$)/.test(key) ? 'const data=' + text + ';export default data;export const {palettes}=data;'
        : key.endsWith('.tsx') ? ts.transpileModule(text, {
          fileName: key, compilerOptions: { target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
        }).outputText : stripTypeScriptTypes(text, { mode: 'transform' });
    }
    return { format: 'module', source, shortCircuit: true };
  },
});

// Simulate late asset delivery. Only the bytes and GPU resources of the HD
// pet are replaced. hdActors still owns visibility, release and cancellation.
let pending;
function acquire(model, root) {
  const geometry = new THREE.BoxGeometry(.62, model.heightM, .51);
  const actor = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  root.add(actor);
  const waiting = pending;
  let released = false;
  report.acquired++;
  return {
    ready: waiting?.promise ?? Promise.resolve(),
    socket() {},
    update() { assert(!released, 'updated a returned model'); },
    release() {
      assert(!released, 'returned a model twice');
      actor.removeFromParent();
      geometry.dispose();
      actor.material.dispose();
      released = true;
      report.released++;
    },
  };
}

// A shallow hook host keeps handlers from the rendered TSX, including stale
// callbacks queued within one input frame. Children, CSS and focus are inert.
let slots, cursor, effects, dirty;
function slot(initial) {
  const index = cursor++;
  return slots[index] ??= { value:initial };
}
function changed(cell, deps) {
  if (deps && cell.deps && deps.every((d, i) => Object.is(d,cell.deps[i]))) return false;
  cell.deps = deps;
  return true;
}
function memo(make, deps) {
  const cell = slot();
  if (changed(cell, deps)) cell.value = make();
  return cell.value;
}
globalThis.retryHooks = {
  useMemo: memo,
  useCallback: (fn, deps) => memo(() => fn, deps),
  useRef: value => slot({ current: value }).value,
  useState(value) {
    const cell = slot(value);
    return [cell.value, next => {
      const result = typeof next === 'function' ? next(cell.value) : next;
      if (!Object.is(result, cell.value)) { cell.value = result; dirty = true; }
    }];
  },
  useEffect(effect, deps) {
    const cell = slot();
    if (changed(cell, deps)) effects.push(() => { cell.dispose?.(); cell.dispose = effect(); });
  },
};
function mount(Panel, props) {
  slots = [];
  dirty = true;
  let dialog, buttons;
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node?.props) return;
    if (node.type === 'button') buttons.push(node.props);
    visit(node.props.children);
  }
  return {
    async render() {
      let loops = 0;
      while (dirty) {
        assert(++loops < 12);
        cursor = 0;
        dirty = false;
        effects = [];
        dialog = Panel(props).props;
        buttons = [];
        visit(dialog.children);
        effects.forEach(effect => effect());
        await Promise.resolve();
      }
    },
    get result() { return dialog['data-result']; },
    get busy() { return dialog['aria-busy']; },
    get pulse() { return buttons.find(button => button['data-skill'] === 'pulse'); },
    get retry() { return buttons.find(button => button.children === '再战一次'); },
    get enabled() { return buttons.filter(button => !button.disabled); },
    dispose() { slots.forEach(cell => cell.dispose?.()); },
  };
}

async function run() {
  const { prepareTraveller } = await load('nodes/art/travellerMesh');
  await prepareTraveller('rowan');
  const { DuelView } = await load('combat/DuelView');
  const hd = await load('nodes/hdActors');
  const registry = await load('nodes/assetRegistry');
  const { beginBattle } = await load('combat/petBattle');
  const { beginWorldBattle, spawnWildFoe } = await load('combat/worldBattle');
  const { WORLD_ENEMIES } = await load('rpg/rpgContent');
  const { newPet } = await load('rpg/petBreeding');
  const { prepareRosterFighter } = await load('rpg/rosterFighter');
  const { EXPANDED_SPECIES } = await load('rpg/petStats');
  const { PetBattlePanel } = await import(new URL('world/ui/PetBattlePanel.tsx', src));
  const { WorldBattlePanel } = await import(new URL('world/ui/WorldBattlePanel.tsx', src));

  const def = WORLD_ENEMIES.find(e => e.isBoss);
  const game = { travellerId:'rowan', completed:{}, companions:{ foundation:1 },
    activeCompanion:'foundation', level:1, maxShield:120, cannonDamage:24 };
  const individual = { ...newPet(EXPANDED_SPECIES[0].id, 133, { shiny:true }), uid:'pet-x' };
  const wildFoe = spawnWildFoe({ speciesId:EXPANDED_SPECIES[1].id, level:45, ivs:individual.ivs });

  for (const mode of ['wild', 'oss', 'hd']) {
    const wild = mode === 'wild', packed = mode === 'hd';
    if (packed) {
      registry.setHD();
      models.set('foundation', { entityId:'foundation', rig:'quadruped', kind:'companion',
        heightM:1.1, clips:['idle','attack','hit','run'] });
    }
    for (const reduced of wild ? [false] : [false, true]) {
      // Let the real engine resolve a guaranteed first-strike loss. The same
      // initial state must be reusable without consuming PP or mutating HP.
      const initial = wild ? beginWorldBattle([prepareRosterFighter(individual)], wildFoe)
        : beginBattle(game, def);
      initial.team[0].speed = 1;
      initial.foe = { ...initial.foe, power:9000, speed:900 };
      const pristine = structuredClone(initial);
      const scene = new THREE.Scene(), trainer = new THREE.Group(), group = new THREE.Group();
      const camera = new THREE.PerspectiveCamera(46, 16 / 9, .1, 500);
      camera.position.set(4,5,12);
      group.position.z = -7;
      scene.add(group, trainer);
      const unregister = hd.configureHdRenderer({}, scene, camera);
      const foe = { def, group, resetAttack() {}, poseDuel() {}, update() {}, showDuelHealth() {} };
      const effects = { update() {}, spawnSeededBurst() {}, spawnRingPulse() {} };
      const view = wild ? null : new DuelView(camera, scene, trainer, foe, game, effects, initial, () => true);
      await hd.waitForHdActors();
      view?.update(1 / 24, reduced);
      let clock, latest, starts = 0, impacts = 0, ends = 0;
      const announces = [];
      const panel = mount(wild ? WorldBattlePanel : PetBattlePanel, {
        initial, pets:[individual],
        onPartnerChange: wild ? (pet, action) => announces.push([pet?.uid,action,pet?.shiny]) : undefined,
        onLeave: () => assert.fail('Unexpected escape'), onVictory: () => assert.fail('Unexpected victory'),
        onBeat(beat, impact, finish) {
          assert.equal(starts, ends, 'a queued click interrupted the previous beat');
          starts++;
          const hit = () => {
            impacts++;
            assert.equal(impacts, starts);
            latest = beat;
            if (view) assert.equal(view.partner?.id, beat.state.team[beat.state.active].id);
            impact?.();
          };
          const end = () => {
            ends++;
            assert.equal(ends, impacts);
            finish?.();
          };
          if (view) view.animate(beat, hit, end);
          else clock = { frames:0, hit, end };
        },
      });
      async function frame() {
        if (view) view.update(1 / 24, reduced);
        else if (clock) {
          // WorldPage resolves wild HP at 300 ms, then waits another 380 ms.
          const k = ++clock.frames;
          if (k === Math.ceil(.3*24)) clock.hit();
          if (k === Math.ceil(.68*24)) { const last = clock; clock = undefined; last.end(); }
        }
        await panel.render();
      }
      async function finish() {
        for (let i=0; starts !== ends && i<90; i++) await frame();
        assert.equal(ends, starts, 'stuck on an entry beat');
        assert.equal(panel.busy, false);
      }
      function checkPresent() {
        if (wild) {
          assert.deepEqual(announces.at(-1), [individual.uid,'cheer',true]);
          return;
        }
        const actors = scene.children.filter(node => node.visible && node.name === 'duel-partner');
        assert.equal(actors.length, 1);
        assert.equal(actors[0].userData.partnerId, game.activeCompanion);
        const player = scene.getObjectByName('duel-traveller');
        assert(player.visible && player.parent === scene && actors[0] !== player);
        assert(player.position.distanceTo(actors[0].position) > .035);
      }
      async function lose() {
        const button = panel.pulse;
        assert(button && !button.disabled);
        button.onClick();
        button.onClick();
        await panel.render();
        assert(panel.busy);
        await finish();
        assert.equal(panel.result, 'lost');
        assert.equal(view?.partner, undefined);
        if (wild) assert.equal(announces.at(-1)[0], undefined);
      }
      await panel.render();
      checkPresent();
      for (const ticks of offsets) {
        await lose();
        const before = starts, retry = panel.retry;
        assert(retry && !retry.disabled);
        if (packed) pending = Promise.withResolvers();
        retry.onClick();
        retry.onClick();
        report.doubleClicks++;
        assert.equal(starts, before+1);
        await panel.render();
        assert(panel.busy && panel.result === 'lost', 'HP reset before entry');
        assert.equal(panel.enabled.length, 0);
        if (packed) {
          for (let i=0;i<4;i++) await frame();
          assert.equal(impacts, before, 'entry clock ran before model delivery');
          assert.equal(view.partner, undefined);
          assert.equal(report.acquired-report.released, 1);
          pending.resolve();
          pending = undefined;
          await hd.waitForHdActors();
          report.suspended++;
        }
        for(let i=0;i<ticks;i++) await frame();
        const ready = starts === ends;
        assert.equal(ready, !wild && reduced && ticks === 12);
        if (!ready) {
          assert.equal(panel.enabled.length, 0);
          assert.equal(panel.result, impacts === before ? 'lost' : 'choose');
          // Even if a keyboard callback was already queued before the cut,
          // it cannot replace the pending swap or resolve the retry twice.
          panel.pulse.onClick();
          retry.onClick();
          assert.equal(starts, before+1);
          report.blocked++;
        } else report.resumed++;
        await finish();
        assert.equal(panel.result, 'choose');
        assert.equal(latest.source, 'swap');
        assert.equal(latest.state, initial);
        assert.deepEqual(initial, pristine);
        checkPresent();
        report.retries++;
        report[mode]++;
        if (reduced) report.lowMotion++;
      }
      // A legal input must still reach a visible fighter on the next turn.
      await lose();
      if (packed) {
        pending = Promise.withResolvers();
        panel.retry.onClick();
        await panel.render();
        await frame();
        const prior = impacts;
        view.dispose();
        pending.resolve();
        pending = undefined;
        await hd.waitForHdActors();
        await frame();
        assert.equal(impacts, prior, 'late HD delivery triggered an abandoned callback');
      }
      panel.dispose();
      view?.dispose();
      assert.equal(scene.children.length, 2);
      assert.equal(trainer.visible, true);
      unregister();
    }
  }
  hd.disposeHdPool();
  assert.equal(report.acquired, report.released);
  assert(report.released > 0 && report.suspended === 8);
  assert.equal(report.retries, offsets.length*5);
  report.ok = true;
}

try { await run(); }
finally {
  hooks.deregister();
  delete globalThis.retryTest;
  delete globalThis.retryHooks;
  console.log(JSON.stringify(report));
}
