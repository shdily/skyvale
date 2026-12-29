// From web/: node --single-threaded scripts/qa/save-opaque-roundtrip.mjs
// Only the localStorage transport and the IndexedDB transaction are in memory.
// Validation, scheduling, daily rewards, backup rotation and import are real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { root: { type: 'string' }, overlay: { type: 'boolean' } } });
const here = fileURLToPath(new URL('../../', import.meta.url));
const root = resolve(values.root ?? here);
const { build } = createRequire(resolve(root, 'package.json'))('esbuild');
const result = await build({
  absWorkingDir: root, tsconfig: resolve(root, 'tsconfig.json'),
  stdin: { resolveDir: root, contents: [
    "export * as save from './src/app/appSave'",
    "export * as game from './src/app/gameState'",
    "export { grantItems } from './src/world/state/inventory'",
    "export { computeAdventureFlow } from './src/world/rpg/knowledgeFlow'",
    "export { unlockedAchievementTitles } from './src/world/state/achievements'",
  ].join(';\n') },
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': '"production"' },
  bundle: true, platform: 'node', format: 'esm', write: false, metafile: true,
  // Optional for checking an isolated patch against the rest of the source tree.
  plugins: values.overlay ? [{ name: 'local-save-files', setup(api) {
    api.onLoad({ filter: /[\\/]app[\\/](appSave|gameState|SaveService)\.ts$/ }, ({ path }) => ({
      loader: 'ts', contents: readFileSync(resolve(here, 'src/app', basename(path)), 'utf8'),
    }));
  } }] : [],
});
const inputs = Object.keys(result.metafile.inputs);
assert.deepEqual(inputs.filter(id => /(?:\/learning\/|studyActions|studyProgress|atlasData)/.test(id)), []);
const bundle = 'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64');
const atlasKey = 'mtlab.progress.v1', gameKey = 'mtlab.game.v1';
let starts = 0;
const checks = [], failures = [];
const sessions = [];
function storage(game, atlas) {
  const raw = new Map([[gameKey, JSON.stringify(game)], [atlasKey, JSON.stringify(atlas)]]);
  const localStorage = { getItem: key => raw.get(key) ?? null };
  return { raw, localStorage, slots: new Map(), reject: 0 };
}
async function open(store) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store.localStorage });
  const api = await import(bundle + '#boot-' + ++starts);
  const { save, game } = api;
  const db = save.appSave;
  sessions.push(db);
  db.transact = async writes => {
    const tx = structuredClone(store.slots);
    const envelope = db.readAndWrite({
      put: value => tx.set(value.key, structuredClone(value)), delete: id => tx.delete(id),
    }, [...tx.values()], writes);
    if (store.reject > 0) {
      store.reject--;
      throw new Error('Simulated local storage interruption');
    }
    store.slots = tx;
    return envelope;
  };
  await save.loadAppSave();
  game.refreshGameState();
  const snapshot = game.getGameSnapshot;
  return { ...api, snapshot, db, exported: async () => JSON.parse(await save.exportAppSave()).payload };
}
async function test(name, run) {
  try { await run(); checks.push(name); }
  catch (error) { failures.push({ name, message: error.message.slice(0, 650) }); }
  finally { for (const db of sessions.splice(0)) await db.close(); }
}

const archived = {
  quizSolved: { '1.1': true, '3.9': false, retired: { attempts: 2 } },
  knowledge: { data: true, training: false, newer: { attempts: 4 } },
  companionTraining: {
    foundation: { input: { step: 3 }, summary: { assistScale: 9 }, timeline: [3, 1] },
    echo: { input: { step: 1 }, pending: true },
  },
  studies: { 'route-2': true, 'retired-study': false, planned: [2, 3] },
  weekly: { key: '2025-25', completed: { training: false, data: true }, streak: 2, past: ['first'] },
  forgettingTrialPassed: false, competitionBest: 71,
  extraArchive: { labels: ['first', 'second'], progress: [0, 1] },
};
const atlas = {
  completed: { '1.2': true, '3.5': false }, lastChapter: 'retired',
  lastVisitedAt: 1750000000000, extensions: { notes: [null, '一', { done: false }] },
};
const historical = { xp: 512, cores: 7, ...archived, achievements: { 'acc-know-1': 9500 } };
const split = { ...historical, litRuins: {} };
function preserved(payload) {
  assert.deepEqual(payload.atlas, atlas, 'atlas');
  const changes = Object.keys(archived).filter(key =>
    JSON.stringify(payload.game[key]) !== JSON.stringify(archived[key]));
  assert.deepEqual(changes, [], 'Archived data changed: ' + changes.join(', '));
  assert.equal(payload.game.achievements['acc-know-1'], 9500);
}
for (const [generation, initial] of [['pre-split', historical], ['post-split', split]]) {
  await test(generation + ' local import, gameplay, reload and export', async () => {
    const store = storage(initial, atlas);
    const original = new Map(store.raw);
    const app = await open(store);
    const s = app.snapshot();
    assert.deepEqual(s.completed, initial === split ? {} : { '1.1': true, '1.2': true, '1.4': true });
    assert.equal(s.speedMultiplier, 1);
    assert.equal(s.legacyGateAccess, 0);
    assert.deepEqual(app.unlockedAchievementTitles(s), []);
    assert.deepEqual(app.game.syncAchievements(), []);
    assert.equal(app.computeAdventureFlow(s.completed, s).gate1Unlocked, false);
    assert.equal(s.xp, 512);
    assert.equal(s.cores, 7);
    preserved(await app.exported());
    assert.equal(app.game.recordDiscovery('1.5').isNew, true);
    app.save.writeSaveRecord('checkpoint', { x: 22, y: 5, z: -6 });
    await app.db.flush();
    preserved(await app.exported());
    app.grantItems({ 'heal-low': 1 });
    assert.equal(app.game.recordChapterMastered('1.5').isNew, true);
    assert.equal(app.game.recordChapterMastered('1.5').isNew, false);
    app.save.writeSaveRecord('weather', 'rain');
    const file = await app.save.exportAppSave();
    const persisted = JSON.parse(file).payload;
    preserved(persisted);
    assert.equal(persisted.weather, 'rain');
    assert.deepEqual(persisted.checkpoint, { x: 22, y: 5, z: -6 });
    assert.deepEqual(persisted.game.litRuins, { ...s.completed, '1.5': true });
    assert.deepEqual(store.raw, original);
    const reloaded = await open(store);
    assert.deepEqual(await reloaded.exported(), persisted);
    const other = storage({}, {});
    const blank = await open(other);
    await blank.save.importAppSave(file);
    const imported = await open(other);
    assert.deepEqual(await imported.exported(), persisted);
    assert.equal(imported.game.recordChapterMastered('1.5').isNew, false);
    assert.equal(imported.game.recordDiscovery('2.2').isNew, true);
    preserved(await imported.exported());
  });
}

await test('three backups and a damaged main record', async () => {
  const store = storage(split, atlas);
  const app = await open(store);
  for (const id of ['1.1', '1.2', '1.3', '1.4']) {
    assert.equal(app.game.recordDiscovery(id).isNew, true);
    await app.db.flush();
  }
  assert.equal(store.slots.size, 4);
  const prior = structuredClone(store.slots.get('backup-1').envelope.payload);
  store.slots.get('main').envelope.checksum = 'damaged';
  const restored = await open(store);
  const recovered = await restored.exported();
  assert.deepEqual(recovered, prior);
  assert.equal(restored.snapshot().discovered['1.4'], undefined);
  for (const slot of store.slots.values()) preserved(slot.envelope.payload);
  assert.equal(restored.game.recordDiscovery('1.4').isNew, true);
  preserved(await restored.exported());
});

await test('rejected file replacement cannot reappear on export', async () => {
  const source = await open(storage({ xp: 10, cores: 8, litRuins: {} }, { completed: {} }));
  const file = await source.save.exportAppSave();
  const store = storage(split, atlas);
  const app = await open(store);
  const original = await app.exported();
  store.reject = 1;
  await assert.rejects(app.save.importAppSave(file), /storage interruption/);
  assert.deepEqual(store.slots.get('main').envelope.payload, original);
  assert.deepEqual(await app.exported(), original, 'Uncommitted import escaped the failed transaction');
});

await test('a transient load failure must not replace a newer backup with localStorage', async () => {
  const store = storage(split, atlas);
  const first = await open(store);
  first.save.writeSaveRecord('weather', 'rain');
  const durable = await first.exported();
  store.raw.set(gameKey, '{"xp":1}');
  store.raw.delete(atlasKey);
  store.reject = 1;
  const reopening = await open(store);
  assert.deepEqual(await reopening.exported(), durable, 'Export replaced the durable game with stale keys');
});

await test('blocked open followed by checkpointing cannot overwrite a different profile', async () => {
  const store = storage(split, atlas);
  const first = await open(store);
  first.save.writeSaveRecord('weather', 'rain');
  const durable = await first.exported();
  store.raw.set(gameKey, '{"xp":1}');
  store.raw.delete(atlasKey);
  store.reject = 2;
  const fallback = await open(store);
  assert.equal(fallback.snapshot().xp, 1);
  fallback.save.writeSaveRecord('checkpoint', { x: 12, y: 0, z: 3 });
  fallback.game.recordDiscovery('1.2');
  assert.deepEqual(await fallback.exported(), durable);
  fallback.save.writeSaveRecord('weather', 'snow', true);
  assert.deepEqual(await fallback.exported(), durable);
  const reloaded = await open(store);
  assert.deepEqual(await reloaded.exported(), durable);
  preserved(await reloaded.exported());
});

await test('an interrupted first migration can resume from matching data', async () => {
  const store = storage(split, atlas);
  store.reject = 3;
  const app = await open(store);
  assert.equal(app.snapshot().xp, 512);
  assert.equal(app.game.recordDiscovery('1.5').isNew, true);
  await app.db.flush();
  app.save.writeSaveRecord('weather', 'snow');
  app.save.writeSaveRecord('checkpoint', { x: 12, y: 0, z: 3 });
  const saved = await app.exported();
  assert.equal(saved.game.discovered['1.5'], true);
  assert.equal(saved.weather, 'snow');
  assert.deepEqual(saved.checkpoint, { x: 12, y: 0, z: 3 });
  preserved(saved);
  const reloaded = await open(store);
  assert.deepEqual(await reloaded.exported(), saved);
});

await test('a failed import preserves legitimate pending game writes', async () => {
  const other = await open(storage({ xp: 23, litRuins: {} }, {}));
  const file = await other.save.exportAppSave();
  const store = storage(split, atlas);
  const app = await open(store);
  app.save.writeSaveRecord('weather', 'snow');
  store.reject = 1;
  await assert.rejects(app.save.importAppSave(file), /storage interruption/);
  const actual = await app.exported();
  assert.equal(actual.weather, 'snow');
  preserved(actual);
  await app.save.importAppSave(file);
  const imported = await open(store);
  assert.deepEqual(await imported.exported(), JSON.parse(file).payload);
});

await test('an interrupted autosave still retries', async () => {
  const store = storage(split, atlas);
  const app = await open(store);
  store.reject = 1;
  app.save.writeSaveRecord('weather', 'rain');
  await assert.rejects(app.db.flush(), /storage interruption/);
  const actual = await app.exported();
  assert.equal(actual.weather, 'rain');
  preserved(actual);
});

await test('mixed historical achievements remain portable without blocking a live reward', async () => {
  const original = {
    'acc-know-1': 123456,
    'acc-study-all': { completed: false, progress: [1, 2] },
    'acc-app-all': false, 'acc-first-win': 'false',
    constructor: 1, prototype: 2, ['__proto__']: 3,
  };
  const store = storage({ ...split, achievements: original }, atlas);
  const app = await open(store);
  assert.deepEqual(app.snapshot().achievements, { 'acc-know-1': 123456 });
  assert.deepEqual(app.unlockedAchievementTitles(app.snapshot()), []);
  assert.deepEqual(app.game.syncAchievements(), []);
  assert.equal(app.game.recordEnemyDefeated('mob-noise-slime', '1.1', 10, 3).firstKill, true);
  const earned = await app.exported();
  assert.equal(typeof earned.game.achievements['acc-first-win'], 'number');
  for (const id of ['acc-know-1', 'acc-study-all', 'acc-app-all'])
    assert.deepEqual(earned.game.achievements[id], original[id], id);
  for (const id of ['__proto__', 'constructor', 'prototype'])
    assert.equal(Object.hasOwn(earned.game.achievements, id), false);
  const resumed = await open(store);
  assert.equal(resumed.unlockedAchievementTitles(resumed.snapshot()).length, 1);
  assert.deepEqual(resumed.game.syncAchievements(), []);
  assert.deepEqual((await resumed.exported()).game.achievements, earned.game.achievements);
});

await test('opaque extensions cannot grant rank, travel or combat multipliers', async () => {
  const old = {
    ...archived,
    quizSolved: { '3.9': 'true', '1.4': 1 },
    knowledge: { data: 'true', training: 1 }, studies: { old: null },
    weekly: { history: ['a', 'b'] }, forgettingTrialPassed: { stage: 9 }, competitionBest: { score: 80 },
  };
  const store = storage({ ...historical, ...old }, { completed: { '2.1': 'true' } });
  const app = await open(store);
  assert.deepEqual(app.snapshot().completed, {});
  assert.equal(app.snapshot().legacyGateAccess, 0);
  assert.equal(app.snapshot().speedMultiplier, 1);
  assert.equal(app.snapshot().competitionBest, 0);
  assert.equal(app.snapshot().forgettingTrialPassed, false);
  assert.equal(app.snapshot().weekly, null);
  assert.deepEqual(app.snapshot().companions, { foundation: 1 });
  assert.equal(app.game.recordDiscovery('1.4').isNew, true);
  const saved = await app.exported();
  for (const [key, value] of Object.entries(old)) assert.deepEqual(saved.game[key], value, key);
  const resumed = await open(store);
  assert.deepEqual(resumed.snapshot().completed, {});
  assert.equal(resumed.snapshot().legacyGateAccess, 0);
});

console.log(JSON.stringify({ ok: failures.length === 0, starts, checks, failures }, null, 2));
if (failures.length) process.exitCode = 1;
