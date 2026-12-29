// From web/: node --single-threaded scripts/qa/battle-medicines.mjs
// Real save service and combat engines. Only localStorage / IndexedDB are in memory.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import 'react';
import 'zustand';

const legacy = {
  xp: 271, cores: 45, companions: { foundation: 2 }, activeCompanion: 'foundation',
  inventory: { 'heal-low': 2, 'cure-poison': 1 }, oldExtension: { retained: true },
};
const local = new Map([['mtlab.game.v1', JSON.stringify(legacy)]]);
globalThis.location = { search: '' };
globalThis.localStorage = {
  getItem: key => local.get(key) ?? null,
  setItem: (key, value) => local.set(key, String(value)),
  removeItem: key => local.delete(key),
};
const db = new Map();
globalThis.indexedDB = {
  open(name) {
    const request = {};
    const fresh = !db.has(name);
    if (fresh) db.set(name, { rows: new Map() });
    const data = db.get(name);
    request.result = {
      createObjectStore(_id, options) { data.key = options.keyPath; },
      close() {},
      transaction() {
        const pending = structuredClone(data.rows);
        let aborted = false;
        const tx = {
          abort() { aborted = true; },
          objectStore: () => ({
            put(value) { pending.set(value[data.key], structuredClone(value)); },
            delete(key) { pending.delete(key); },
            getAll() {
              const read = { result: [...pending.values()] };
              queueMicrotask(() => {
                read.onsuccess();
                if (aborted) return tx.onabort();
                data.rows = pending;
                tx.oncomplete();
              });
              return read;
            },
          }),
        };
        return tx;
      },
    };
    queueMicrotask(() => {
      if (fresh) request.onupgradeneeded();
      request.onsuccess();
    });
    return request;
  },
};

const root = pathToFileURL(resolve('src') + '/').href;
const scope = new URL('../../', root).href;
let generation = 1;
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), root).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(scope)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(scope) || id.includes('node_modules/')) return next(id, ctx);
    if (!/\.[cm]?[jt]sx?$|\.json$/.test(id)) id += '.ts';
    if (id.endsWith('/travellers.bind.json') && !ctx.importAttributes?.type) {
      const source = 'import data from ' + JSON.stringify(id) + ' with {type:"json"}; export const {palettes}=data;';
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    }
    if (id.endsWith('.json')) return { ...next(id, ctx), importAttributes: { type: 'json' } };
    return next(id + '?boot=' + generation, ctx);
  },
});

async function boot() {
  const save = await import('@/app/appSave');
  const game = await import('@/app/gameState');
  await save.loadAppSave();
  game.refreshGameState();
  return { save, game, snapshot: game.getGameSnapshot, payload: async () => JSON.parse(await save.exportAppSave()).payload };
}

const first = await boot();
const { snapshot, save, payload } = first;
const bag = await import('@/world/state/inventory');
const { ITEM_LIST } = await import('@/world/state/items');
const { medicineGate, boostScale, boostLabel, medicineChoice, resolveMedicine } = await import('@/world/combat/battleItems');
const { statuses } = await import('@/world/combat/statusEffects');
const choose = (pet, id) => medicineChoice(pet, id, snapshot().inventory);
const hero = { id: 'foundation', hp: 31, max: 119, afflictions: [], energy: 8, dodgeReady: true };
const dose = choose(hero, 'heal-low');
const live = medicineGate(bag.useItemInBattle);
const full = { ...hero, hp: 119 };

for (const id of ['heal-low', 'cure-poison', 'power-tonic', 'bell-resonance', 'no-id']) {
  assert.equal(live(full, 0, choose(full, id)).ok, false);
}
for (const patch of [{ hp: 0 }, { hp: NaN }, { max: 10 }, { id: 'echo' }]) {
  assert.equal(live({ ...hero, ...patch }, 0, dose).ok, false);
}
const projection = resolveMedicine(hero, 0, dose);
assert.equal(projection.fighter.hp, 67);
assert.deepEqual((await payload()).game, legacy);
const actual = live(hero, 0, dose);
assert.deepEqual(actual, projection);
assert.deepEqual(actual.fighter, { ...hero, hp: 67 });
assert.equal(hero.hp, 31);
assert.ok(!live(hero, 0, { ...dose }).ok);
assert.ok(!live(hero, 0.05, dose).ok);
assert.equal(bag.getItemCount('heal-low'), 1);
const poisoned = { ...actual.fighter, afflictions: [{ status: 'poison', turns: 2 }] };
const healed = live(poisoned, 1.2, choose(poisoned, 'cure-poison'));
assert.deepEqual(healed.fighter, actual.fighter);
assert.deepEqual((await payload()).game, { ...legacy, inventory: { 'heal-low': 1 } });

// Two battles see one remaining dose. A save subscriber must not be able
// to re-enter before its caller has finished the first payment.
let repeated;
const concurrent = medicineGate((itemId, target) => {
  repeated = concurrent(hero, 3, choose(hero, itemId));
  return bag.useItemInBattle(itemId, target);
});
const lastDose = choose(hero, 'heal-low');
assert.ok(concurrent(hero, 2, lastDose).ok);
assert.equal(repeated.ok, false);
assert.equal(bag.getItemCount('heal-low'), 0);
assert.equal(live(hero, 2.2, lastDose).ok, false);

const medicines = ITEM_LIST.filter(item => item.battleUsable);
assert.equal(medicines.length, 12);
bag.grantItems(Object.fromEntries(medicines.map(item => [item.id, 2])));
const status = { ...hero, afflictions: statuses.map(status => ({ status, turns: 4 })) };
const start = 4.25;
for (const item of medicines) {
  const action = choose(status, item.id);
  const result = resolveMedicine(status, start, action);
  assert.ok(result.ok, item.id);
  const after = result.fighter;
  const effect = item.effect;
  if (effect.kind === 'heal') {
    assert.equal(after.hp, Math.min(hero.max, hero.hp + Math.round(hero.max * effect.ratio)));
  } else if (effect.kind === 'revive-full' || effect.statuses === 'all') {
    assert.equal(after.hp, effect.kind === 'revive-full' ? hero.max : hero.hp);
    assert.deepEqual(after.afflictions.map(a => a.status), ['regen']);
  } else if (effect.kind === 'cleanse') {
    assert.deepEqual(after.afflictions.map(a => a.status), statuses.filter(s => !effect.statuses.includes(s)));
  } else {
    assert.equal(effect.kind, 'boost');
    const end = start + effect.turns;
    assert.equal(boostScale(after, effect.stat, start), effect.multiplier);
    assert.equal(boostScale(after, effect.stat, end - .001), effect.multiplier);
    assert.equal(boostScale(after, effect.stat, end), 1);
    assert.ok(boostLabel(after, start));
    assert.equal(boostLabel(after, end), '');
    assert.equal(resolveMedicine(after, start + .1, choose(after, item.id)).ok, false);
    assert.ok(resolveMedicine(after, end, choose(after, item.id)).ok);
    const longer = resolveMedicine(status, start, action, 2);
    assert.equal(boostScale(longer.fighter, effect.stat, end), effect.multiplier);
    assert.equal(boostScale(longer.fighter, effect.stat, start + effect.turns * 2), 1);
  }
  assert.equal(bag.getItemCount(item.id), 2);
  assert.deepEqual(medicineGate(bag.useItemInBattle)(status, start, action), result);
  assert.equal(bag.getItemCount(item.id), 1);
  assert.equal(after.energy, hero.energy);
  assert.equal(after.dodgeReady, true);
}
assert.ok(!resolveMedicine(full, 7, choose(full, 'heal-full')).ok);
const glowing = { ...full, afflictions: [{ status: 'regen', turns: 2 }] };
assert.ok(!resolveMedicine(glowing, 7, choose(glowing, 'cleanse-all')).ok);
const paid = await payload();
await save.appSave.close();
generation++;
const resumed = await boot();
assert.deepEqual(await resumed.payload(), paid);
assert.deepEqual(resumed.snapshot().inventory, Object.fromEntries(medicines.map(item => [item.id, 1])));
assert.deepEqual(paid.game.oldExtension, legacy.oldExtension);
assert.equal(paid.game.boosts, undefined);
await resumed.save.appSave.close();
console.log('PASS battle-medicines', {
  items: medicines.length, hp: [31, 67], protectedStatuses: ['regen'], timedBoosts: true,
  reloaded: true, reentrantAndDuplicateSpendBlocked: true,
});
