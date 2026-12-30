// CPU-only save migration. Run from web/ or pass --root <repository|web>.
// Only the two browser storage transports are in memory. The production code
// handles loading, validation, transaction scheduling, checksums and imports.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';

const { values } = parseArgs({ options: { root: { type: 'string' } } });
const base = resolve(values.root ?? fileURLToPath(new URL('../../', import.meta.url)));
const root = existsSync(resolve(base, 'src/app/gameState.ts')) ? base : resolve(base, 'web');
assert.ok(existsSync(resolve(root, 'src/app/gameState.ts')), 'Expected a web/ project at ' + root);

const bundles = new Map();
async function bundle(mode) {
  if (bundles.has(mode)) return bundles.get(mode);
  const result = await build({
    absWorkingDir: root, tsconfig: resolve(root, 'tsconfig.json'),
    stdin: { resolveDir: root, contents: [
      "export * as game from './src/app/gameState'",
      "export * as save from './src/app/appSave'",
      "export { parseHash, entryForRoute } from './src/app/router'",
      "export { checkAchievements, unlockedAchievementTitles } from './src/world/state/achievements'",
      "export { useSettings } from './src/app/settings'",
      "export { playtest } from './src/app/playtest'",
      "export { computeAdventureFlow } from './src/world/rpg/knowledgeFlow'",
    ].join(';\n') },
    define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': JSON.stringify(mode) },
    bundle: true, platform: 'node', format: 'esm', write: false, metafile: true,
  });
  assert.deepEqual(Object.keys(result.metafile.inputs).filter(file =>
    /(?:^|\/)(?:studyProgress|studyActions|StudyRoutes|ModeChoice|atlasData)\./.test(file)), [],
    'Loading an archived save must not load a retired feature');
  const url = 'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64');
  bundles.set(mode, url);
  return url;
}

// Simulate just the asynchronous open, objectStore and atomic slot replacement
// used by SaveService. Each fixture has a separate localStorage and database set.
function storage(legacy = {}) {
  const raw = new Map(Object.entries(legacy).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  const reads = [];
  const databases = new Map();
  const localStorage = {
    getItem(key) { reads.push(key); return raw.get(key) ?? null; },
    setItem(key, value) { raw.set(key, String(value)); },
    removeItem(key) { raw.delete(key); },
  };
  const indexedDB = {
    open(name) {
      const request = {};
      const fresh = !databases.has(name);
      if (fresh) databases.set(name, { rows: new Map(), writes: 0 });
      const db = databases.get(name);
      request.result = {
        createObjectStore(store, options) { db.store = store; db.keyPath = options.keyPath; },
        close() {},
        transaction(storeName, access) {
          assert.equal(storeName, db.store);
          assert.equal(access, 'readwrite');
          const pending = structuredClone(db.rows);
          let aborted = false;
          let changed = false;
          const store = {
            getAll() {
              const read = { result: structuredClone([...pending.values()]) };
              queueMicrotask(() => {
                read.onsuccess();
                if (aborted) return tx.onabort();
                if (changed) { db.rows = pending; db.writes++; }
                tx.oncomplete();
              });
              return read;
            },
            put(value) { pending.set(value[db.keyPath], structuredClone(value)); changed = true; },
            delete(key) { pending.delete(key); changed = true; },
          };
          const tx = {
            objectStore(key) { assert.equal(key, storeName); return store; },
            abort() { aborted = true; },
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
  return { raw, reads, localStorage, indexedDB, databases };
}

const permanent = 'echo-isles';
const trial = 'echo-isles-playtest';
const gameKey = 'mtlab.game.v1';
const atlasKey = 'mtlab.progress.v1';
const preferencesKey = 'mtlab.settings';
const sessions = [];
let starts = 0;
async function boot(browser, mode = 'production', search = '', hash = '') {
  const location = { search, hash };
  for (const [key, value] of Object.entries({
    localStorage: browser.localStorage, indexedDB: browser.indexedDB, location,
    window: Object.assign(new EventTarget(), { location }),
  })) Object.defineProperty(globalThis, key, { value, configurable: true });

  // A fresh module graph is important: appSave reads legacy keys on import.
  const api = await import(await bundle(mode) + '#boot-' + ++starts);
  sessions.push(api.save.appSave);
  await api.save.loadAppSave();
  api.game.refreshGameState();
  const db = browser.databases.get(api.playtest ? trial : permanent);
  const slot = () => db?.rows.get('main')?.envelope;
  assert.equal(slot()?.format, 'echo-isles-save', 'Failed to initialize the real save service');
  const snap = api.game.getGameSnapshot;
  const gates = () => {
    const flow = api.computeAdventureFlow(snap().completed, snap());
    return [flow.gate1Unlocked, flow.gate2Unlocked];
  };
  const persisted = async () => JSON.parse(await api.save.exportAppSave()).payload;
  return { ...api, db, slot, snap, gates, persisted };
}

const results = { root, passed: [], failures: [] };
async function test(name, run) {
  try {
    await run();
    results.passed.push(name);
  } catch (error) {
    const line = error.stack?.match(/adventure-migration\.mjs:\d+:\d+/)?.[0];
    results.failures.push({ name, line, message: error.message.slice(0, 600) });
  } finally {
    for (const session of sessions.splice(0)) await session.close();
  }
}
const flags = (...ids) => Object.fromEntries(ids.map(id => [id, true]));
const legacyRoute = flags('1.1', '1.3', '1.4', '2.2', '2.3', '2.4', '2.7');

await test('pre-IndexedDB localStorage and in-place reload', async () => {
  const checkpoint = { x: 171, y: 25, z: 34, region: 'sector-arch' };
  const quests = { current: 'explore', done: ['meet-guide'] };
  const atlas = { completed: flags('1.1', '1.4', 'retired-extra'), lastChapter: 'retired-extra', lastVisitedAt: 12345 };
  const browser = storage({
    [gameKey]: { xp: 70, cores: 17, discovered: flags('2.1'), quizSolved: flags('1.3'), talkedNpcs: flags('npc-turing') },
    [atlasKey]: atlas,
    'mtlab.world.checkpoint.v1': checkpoint, 'mtlab.world.quests.v1': quests,
    'mtlab.world.weather': 'rain',
  });
  const original = new Map(browser.raw);
  const app = await boot(browser);
  assert.deepEqual(app.snap().completed, flags('1.1', '1.3', '1.4'));
  assert.equal(app.snap().xp, 380);
  assert.equal(app.snap().cores, 17);
  assert.equal(app.snap().legacyGateAccess, 1);
  assert.deepEqual(app.gates(), [true, false]);
  const commits = app.db.writes;
  assert.equal(app.game.recordChapterMastered('1.4').isNew, false);
  app.game.refreshGameState();
  await app.save.appSave.flush();
  assert.equal(app.db.writes, commits, 'A read or duplicate reward modified the slot');
  assert.equal(app.game.recordChapterMastered('1.2').isNew, true);
  const saved = await app.persisted();
  assert.deepEqual(saved.atlas, atlas);
  assert.deepEqual(saved.checkpoint, checkpoint);
  assert.deepEqual(saved.quests, quests);
  assert.equal(saved.weather, 'rain');
  assert.deepEqual(saved.game.litRuins, flags('1.1', '1.2', '1.3', '1.4'));
  assert.deepEqual(browser.raw, original, 'Legacy keys were rewritten');
  browser.raw.set(gameKey, '{"cores":99999}');
  browser.raw.set(atlasKey, '{"completed":{"3.9":true}}');
  const reloaded = await boot(browser);
  assert.deepEqual(await reloaded.persisted(), saved);
  assert.deepEqual(reloaded.gates(), [true, false]);
  assert.equal(reloaded.game.recordChapterMastered('1.2').isNew, false);
});

await test('knowledge history, missing chapters and forward fields', async () => {
  const history = {
    input: { datasetId: 'verified', learningRate: .32, batchSize: 8, earlyStop: true, l2: .02 },
    summary: { quality: 'converged', accuracy: .82, robustness: .7, generalization: .8,
      assistScale: 1.2, guardScale: .8, cooldownScale: 1.05 },
  };
  const old = {
    xp: 2300, cores: 90, companions: { foundation: 3, echo: 1 }, activeCompanion: 'echo',
    evolutionStages: { foundation: 2 }, companionTraining: { foundation: history },
    knowledge: flags('data', 'training', 'evaluation', 'regularization', 'finetuning', 'alignment', 'architecture'),
    studies: flags('route-2', 'retired-study'), weekly: { key: '2025-25', completed: flags('data') },
    quizSolved: flags('retired-extra', '1.4'), competitionBest: 92, forgettingTrialPassed: true,
    achievements: { 'acc-know-1': 107, 'acc-know-7': 109 },
    petQuest: { diary: ['updated'] }, petTraining: { pets: { extra: 1 } },
    futureSeason: { events: [{ name: 'first', done: true }], counters: [1, 0, 4] },
  };
  const atlas = { lastChapter: 'unlisted', completed: flags('unlisted', '1.4'), future: { section: 1 } };
  const app = await boot(storage({ [gameKey]: old, [atlasKey]: atlas }));
  assert.deepEqual(app.snap().completed, flags('1.3', '1.4', '1.5', '2.3', '3.3', '3.5', '3.6'));
  assert.equal(app.snap().speedMultiplier, 1);
  assert.equal(app.snap().xp, 2300);
  assert.equal(app.snap().cores, 90);
  assert.equal(app.game.recordChapterMastered('unlisted').isNew, false);
  app.game.recordDiscovery('1.2');
  const payload = await app.persisted();
  assert.deepEqual(payload.atlas, atlas);
  for (const [key, value] of Object.entries(old)) {
    if (key === 'companions') assert.deepEqual(payload.game[key], { 'prism-moth': 1, ...value }, key);
    else if (key !== 'xp' && key !== 'cores') assert.deepEqual(payload.game[key], value, key);
  }
  assert.equal(payload.game.xp, 2330);
  assert.equal(payload.game.cores, 100);
  // The old last chapter and unknown fields stay opaque across real game saves.
  assert.equal(app.game.recordChapterMastered('1.2').isNew, true);
  const updated = await app.persisted();
  assert.deepEqual(updated.atlas, atlas);
  assert.deepEqual(updated.game.litRuins, { ...payload.game.litRuins, '1.2': true });
  assert.deepEqual(updated.game.quizSolved, old.quizSolved);
});

await test('missing game or missing atlas record', async () => {
  const atlasOnly = await boot(storage({ [atlasKey]: { completed: flags('2.5', '3.9', 'removed') } }));
  assert.deepEqual(atlasOnly.snap().completed, flags('2.5', '3.9'));
  assert.deepEqual(atlasOnly.gates(), [false, false]);
  assert.equal(atlasOnly.game.recordChapterMastered('2.5').isNew, false);
  const brokenJson = await boot(storage({ [gameKey]: '{bogus', [atlasKey]: 'not-json' }));
  assert.equal(brokenJson.snap().completedCount, 0);
  assert.deepEqual(brokenJson.snap().companions, { foundation: 1, 'prism-moth': 1 });
  assert.deepEqual(brokenJson.gates(), [false, false]);
  const gameOnly = await boot(storage({ [gameKey]: { quizSolved: flags('1.3'), future: [3, 1] } }));
  assert.deepEqual(gameOnly.snap().completed, flags('1.3'));
  gameOnly.game.recordChapterMastered('1.4');
  const saved = await gameOnly.persisted();
  assert.equal(saved.atlas, undefined);
  assert.deepEqual(saved.game.future, [3, 1]);
});

await test('legacy gate inheritance and new gate prerequisites', async () => {
  for (const fields of [{ discovered: flags('3.2') }, { defeatedEnemies: flags('boss-entropy-overlord') }]) {
    const app = await boot(storage({ [gameKey]: { quizSolved: legacyRoute, ...fields } }));
    assert.equal(app.snap().legacyGateAccess, 2);
    assert.deepEqual(app.gates(), [true, true]);
    app.game.recordNpcLesson('npc-turing', ['1.5'], 5, 3);
    assert.equal((await app.persisted()).game.legacyGateAccess, 2);
  }
  const fresh = await boot(storage({ [gameKey]: {
    litRuins: legacyRoute, discovered: flags('3.2'), defeatedEnemies: flags('boss-entropy-overlord'),
  } }));
  assert.equal(fresh.snap().legacyGateAccess, 0);
  assert.deepEqual(fresh.gates(), [false, false]);
  fresh.game.recordSanctuaryClear('dawn-cavern', 53);
  assert.deepEqual(fresh.gates(), [true, false]);
  fresh.game.recordSanctuaryClear('mirror-illusion', 45);
  assert.deepEqual(fresh.gates(), [true, true]);
});

await test('production, playtest and query override separation', async () => {
  const browser = storage({ [gameKey]: { xp: 151, cores: 31 }, [atlasKey]: { completed: flags('1.4') } });
  const normal = await boot(browser);
  assert.equal(normal.playtest, false);
  normal.game.recordChapterMastered('1.3');
  const original = await normal.persisted();
  const marker = browser.reads.length;
  const sandbox = await boot(browser, 'playtest');
  assert.equal(sandbox.playtest, true);
  assert.equal(sandbox.snap().completedCount, 0);
  assert.deepEqual(sandbox.snap().capturedCompanions, { foundation: 1, 'prism-moth': 1 });
  assert.ok(!browser.reads.slice(marker).some(key => key === gameKey || key === atlasKey));
  sandbox.game.recordChapterMastered('3.7');
  const other = await sandbox.persisted();
  assert.deepEqual(other.game.litRuins, flags('3.7'));
  assert.equal(other.atlas, undefined);
  assert.deepEqual([...browser.databases.keys()].sort(), [permanent, trial]);
  const forceNormal = await boot(browser, 'playtest', '?playtest=0');
  assert.equal(forceNormal.playtest, false);
  assert.deepEqual(await forceNormal.persisted(), original);
  const forceTrial = await boot(browser, 'production', '?playtest=1');
  assert.equal(forceTrial.playtest, true);
  assert.deepEqual(await forceTrial.persisted(), other);
});

await test('old settings and current gameplay stay separate from archived receipts', async () => {
  const browser = storage({
    [preferencesKey]: { version: 1, state: { mode: 'expert', motion: 'reduced', theme: 'dark' } },
    [atlasKey]: { lastChapter: '1.3', completed: flags('1.1') },
    [gameKey]: { quizSolved: flags('1.1'), knowledge: flags('data'), studies: flags('retired-study') },
  });
  const app = await boot(browser);
  const settings = app.useSettings.getState();
  assert.equal(settings.gameMode, 'adventure');
  assert.equal(settings.mode, 'expert');
  assert.equal(settings.motion, 'reduced');
  const before = await app.persisted();
  app.game.recordNpcLesson('npc-turing', ['2.2'], 20, 8);
  app.game.recordEnemyDefeated('mob-noise-slime', '2.2', 12, 5);
  app.game.recordDiscovery('2.2');
  app.game.recordChapterMastered('2.2');
  app.game.recordFeeding('foundation');
  app.game.syncAchievements();
  const after = await app.persisted();
  assert.deepEqual(after.atlas, before.atlas);
  for (const key of ['knowledge', 'quizSolved', 'studies']) assert.deepEqual(after.game[key], before.game[key], key);
  assert.ok(!Object.keys(after.game.achievements).some(id => /^acc-(know|app-|study-)/.test(id)));
  assert.ok(!after.game.discovered['2.1']);
  assert.deepEqual(after.game.litRuins, flags('1.1', '1.4', '2.2'));
  for (const name of ['setMode', 'toggleMode', 'setGameMode']) assert.equal(Object.hasOwn(settings, name), false);
  settings.setUiEffects('solid');
  const resumed = await boot(browser, 'production', '', '#/start?guide=1');
  assert.equal(resumed.useSettings.getState().gameMode, 'adventure');
  assert.equal(resumed.useSettings.getState().mode, 'expert');
  assert.equal(resumed.useSettings.getState().uiEffects, 'solid');
  assert.deepEqual(resumed.snap().completed, after.game.litRuins);
  assert.deepEqual(resumed.gates(), [false, false]);
  assert.equal(resumed.game.recordChapterMastered('3.3').isNew, true);
  assert.equal(resumed.game.recordChapterMastered('3.3').isNew, false);
  const saved = await resumed.persisted();
  assert.deepEqual(saved.atlas, before.atlas);
  assert.deepEqual(saved.game.quizSolved, before.game.quizSolved);
  assert.deepEqual(saved.game.litRuins, { ...after.game.litRuins, '3.3': true });
});

// Frozen export from the original two-mode client, version 1. It opened
// chapter 1.1 on an empty profile and completed it twice. The original
// envelope and checksum must pass the real importer without regenerating them.
const archivedExport = '{"format":"echo-isles-save","schemaVersion":1,"revision":1,"savedAt":1767139200000,"payload":{"atlas":{"lastChapter":"1.1","lastVisitedAt":1767139200000,"completed":{"1.1":true}},"game":{"litRuins":{},"discovered":{},"legacyGateAccess":0,"xp":120,"cores":35,"quizSolved":{"1.1":true},"defeatedEnemies":{},"talkedNpcs":{},"upgrades":{"cannon":0,"thruster":0,"shield":0,"radar":0},"companions":{"foundation":1},"activeCompanion":"foundation","fieldTrials":{},"treasure":{"sites":{},"flights":{},"regions":{}},"habitatVisits":{},"hallSeals":{},"windSignals":0,"skyStamps":0,"secrets":[],"sanctuaries":{},"relics":{},"knowledge":{},"legacyLearningPath":false,"companionTraining":{},"studies":{},"forgettingTrialPassed":false,"weekly":null,"competitionBest":0,"inventory":{"heal-low":3,"cure-poison":2,"bell-resonance":3},"trade":{"day":"2025-12-31","gathered":[],"completed":[],"reputation":0},"heldItems":{},"daily":{"day":"2025-12-31","quests":["dq-battle-1","dq-battle-2","dq-knowledge-1","dq-train-1"],"counts":{},"claimed":{}},"achievements":{},"bond":{},"winStreak":0,"bestWinStreak":0,"gymBadges":{},"gymProgress":{}}},"checksum":"0f98dd73"}';

await test('original post-split export opens only the game and grants no unearned progress', async () => {
  const profile = { version: 1, state: { gameMode: 'study', mode: 'expert', theme: 'light', motion: 'reduced' } };
  const browser = storage({ [preferencesKey]: profile });
  const before = browser.raw.get(preferencesKey);
  const original = JSON.parse(archivedExport).payload;
  const current = await boot(browser);
  current.game.recordChapterMastered('2.2');
  await current.save.importAppSave(archivedExport);
  // A final pagehide from the superseded world may not overwrite the import.
  current.save.writeSaveRecord('atlas', { completed: flags('3.9') });
  current.save.writeSaveRecord('game', { cores: 999, litRuins: flags('3.9') });
  const app = await boot(browser, 'production', '', '#/chapter/1.1');
  const state = app.useSettings.getState();
  assert.equal(browser.raw.get(preferencesKey), before);
  assert.equal(state.gameMode, 'adventure');
  assert.equal(state.mode, 'expert');
  for (const hash of ['#/chapter/1.1', '#/start', '#/lab', '#exp=legacy', '#/atlas/1.1']) {
    const route = app.parseHash(hash);
    assert.deepEqual(route, { name: 'world' });
    assert.equal(app.entryForRoute(route, profile.state.gameMode), 'adventure');
  }
  const commits = app.db.writes;
  assert.deepEqual(await app.persisted(), original, 'Importer changed the archived payload');
  assert.deepEqual([app.snap().xp, app.snap().cores], [120, 35]);
  assert.deepEqual(app.snap().completed, {});
  assert.deepEqual(app.snap().discovered, {});
  assert.deepEqual(app.snap().quizSolved, flags('1.1'));
  assert.deepEqual(app.gates(), [false, false]);
  assert.equal(app.snap().legacyGateAccess, 0);
  assert.deepEqual(app.game.syncAchievements(), []);
  assert.equal(app.game.refineCompanion('echo').ok, false);
  assert.equal(app.game.evolveCompanion('foundation').ok, false);
  await app.save.appSave.flush();
  assert.equal(app.db.writes, commits);
  state.setTheme('dark');
  assert.deepEqual(JSON.parse(browser.raw.get(preferencesKey)).state,
    { ...profile.state, gameMode: 'adventure', theme: 'dark', uiEffects: 'auto' });
  assert.deepEqual(await app.persisted(), original, 'Preferences changed game or retired receipts');
  assert.equal(app.game.recordChapterMastered('1.1').isNew, true);
  const paid = await app.persisted();
  assert.deepEqual(paid.atlas, original.atlas);
  assert.deepEqual(paid.game.quizSolved, original.game.quizSolved);
  assert.deepEqual(paid.game.litRuins, flags('1.1'));
  const reloaded = await boot(browser);
  assert.equal(reloaded.useSettings.getState().gameMode, 'adventure');
  assert.equal(reloaded.game.recordChapterMastered('1.1').isNew, false);
  assert.deepEqual(await reloaded.persisted(), paid);
});

await test('post-split legacy marks cannot grant gates, inventory, titles or perks', async () => {
  const archived = {
    quizSolved: { ...legacyRoute, '3.9': true }, studies: flags('route-2', 'route-3'),
    knowledge: flags('data', 'training', 'architecture', 'regularization', 'evaluation', 'finetuning', 'alignment'),
    weekly: { key: 'previous', completed: flags('data') }, forgettingTrialPassed: true, competitionBest: 100,
    achievements: { 'acc-know-1': 912, 'acc-study-all': 933 },
  };
  const game = { ...archived, litRuins: {}, cores: 3, xp: 21 };
  const atlas = { completed: { ...legacyRoute, '3.9': true } };
  const baseline = await boot(storage({ [gameKey]: { litRuins: {}, cores: 3, xp: 21 } }));
  const app = await boot(storage({ [gameKey]: game, [atlasKey]: atlas }));
  for (const key of ['completed', 'discovered', 'legacyGateAccess', 'speedMultiplier', 'inventory',
    'companions', 'bond', 'evolutionStages', 'xp', 'cores', 'combatPower', 'rankTitle',
    'maxShield', 'cannonDamage', 'fireRateMs', 'lockRange', 'companionCooldownScale']) {
    assert.deepEqual(app.snap()[key], baseline.snap()[key], key);
  }
  assert.deepEqual(app.gates(), [false, false]);
  assert.deepEqual(app.game.syncAchievements(), []);
  const shown = api => api.checkAchievements(api.snap()).map(({ def, ...status }) => ({ id: def.id, ...status }));
  assert.deepEqual(shown(app), shown(baseline));
  assert.deepEqual(app.unlockedAchievementTitles(app.snap()), []);
  assert.deepEqual(await app.persisted(), { game, atlas });
  assert.equal(app.game.recordDiscovery('1.1').isNew, true);
  const saved = await app.persisted();
  for (const [key, value] of Object.entries(archived)) assert.deepEqual(saved.game[key], value, key);
  assert.deepEqual(saved.atlas, atlas);
  assert.deepEqual(saved.game.litRuins, {});
  assert.deepEqual([saved.game.xp, saved.game.cores], [51, 13]);
});

await test('JSON export, import, reload and rollback on invalid envelope', async () => {
  const source = await boot(storage({ [gameKey]: { quizSolved: legacyRoute, discovered: flags('3.4'), cores: 85 } }));
  source.game.recordChapterMastered('1.2');
  const exported = await source.save.exportAppSave();
  const browser = storage();
  const empty = await boot(browser);
  await empty.save.importAppSave(exported);
  const loaded = await boot(browser);
  assert.deepEqual(await loaded.persisted(), JSON.parse(exported).payload);
  assert.deepEqual(loaded.gates(), [true, true]);
  assert.equal(loaded.game.recordChapterMastered('1.2').isNew, false);
  const edited = JSON.parse(exported);
  edited.payload.game.cores += 10;
  const before = loaded.slot();
  await assert.rejects(loaded.save.importAppSave(JSON.stringify(edited)));
  assert.deepEqual(loaded.slot(), before);
  assert.deepEqual(await loaded.persisted(), before.payload);
});

await test('invalid ranks, stages, inventory references and unexpected fields', async () => {
  const stale = {
    ['__proto__']: { injected: true }, constructor: 'bad', prototype: true, future: { safe: true },
    companions: { foundation: 700, echo: 1.9, unknown: 5, kite: -1, moss: '3' },
    evolutionStages: { foundation: 100, echo: -1, kite: 1, unknown: 1 },
    battleOrder: ['unknown', 'moss', 'echo', 'echo', 'foundation', null],
    bond: { foundation: 99, echo: -2, unknown: 8 },
    achievements: { 'acc-know-5': -77, 'acc-know-1': 14565, constructor: 22 },
    litRuins: { '1.2': 'yes', '1.3': true, '2.8': true, removed: true },
    legacyGateAccess: 9, winStreak: -5, bestWinStreak: '88',
    sanctuaries: { 'dawn-cavern': { cleared: 'true' } },
    inventory: { nonexistent: 12, 'bell-resonance': -5 },
  };
  const app = await boot(storage({ [gameKey]: stale }));
  const s = app.snap();
  assert.deepEqual(s.companions, { foundation: 3, 'prism-moth': 1, echo: 1 });
  assert.deepEqual(s.battleOrder, ['echo', 'foundation']);
  assert.deepEqual(s.evolutionStages, { foundation: 2 });
  assert.deepEqual(s.bond, { foundation: 10 });
  assert.deepEqual(s.completed, flags('1.3'));
  assert.deepEqual(s.achievements, { 'acc-know-1': 14565 });
  assert.equal(s.legacyGateAccess, 0);
  assert.equal(s.sanctuariesClearedCount, 0);
  assert.equal(s.winStreak, 0);
  assert.equal(s.bestWinStreak, 0);
  assert.equal(s.inventory.nonexistent, undefined);
  assert.equal(s.inventory['bell-resonance'] ?? 0, 0);
  app.game.recordNpcLesson('npc-turing', [], 0, 0);
  const persisted = (await app.persisted()).game;
  for (const key of ['__proto__', 'constructor', 'prototype']) assert.equal(Object.hasOwn(persisted, key), false);
  assert.deepEqual(persisted.future, { safe: true });
});

await test('invalid currency, experience and fractional upgrades', async () => {
  const app = await boot(storage({ [gameKey]: {
    litRuins: {}, xp: -5, cores: -12.7, upgrades: { cannon: 2.5, shield: 3.9, thruster: -1, radar: 99 },
  } }));
  const s = app.snap();
  assert.deepEqual([s.xp, s.cores, s.levelProgress], [0, 0, 0]);
  assert.deepEqual(s.upgrades, { cannon: 2, shield: 3, thruster: 0, radar: 5 });
  assert.equal(app.game.refineCompanion('foundation').ok, false);
});

await test('invalid active companion is not inherited from the object prototype', async () => {
  const app = await boot(storage({ [gameKey]: { activeCompanion: 'constructor' } }));
  assert.equal(app.snap().activeCompanion, 'prism-moth');
});

await test('non-boolean marks cannot grant achievements or suppress first rewards', async () => {
  const app = await boot(storage({
    [gameKey]: {
      defeatedEnemies: { 'boss-entropy-overlord': 'false' },
      talkedNpcs: { 'npc-turing': 'false' }, discovered: { '1.1': 'false' },
      quizSolved: { '1.5': 'false' }, knowledge: { data: 'true' }, gymBadges: { 'badge-a': 'false' },
    },
    [atlasKey]: { completed: { '1.5': 'false' } },
  }));
  const s = app.snap();
  assert.deepEqual([s.defeatedCount, s.talkedNpcCount, s.discoveredCount, s.completedCount, s.legacyGateAccess], [0, 0, 0, 0, 0]);
  assert.equal(Boolean(s.gymBadges['badge-a']), false);
  assert.equal(s.legacyLearningPath, false);
  assert.deepEqual(app.game.syncAchievements(), []);
  assert.equal(app.game.recordDiscovery('1.1').isNew, true);
  assert.equal(app.game.recordNpcLesson('npc-turing', [], 10, 3).firstTalk, true);
  assert.equal(app.game.recordChapterMastered('1.5').isNew, true);
  assert.equal(app.game.recordChapterMastered('1.5').isNew, false);
  assert.deepEqual((await app.persisted()).atlas, { completed: { '1.5': 'false' } });
  assert.equal(app.game.recordEnemyDefeated('boss-entropy-overlord', '3.9', 5, 2).firstKill, true);
});

console.log(JSON.stringify({ ...results, starts, ok: !results.failures.length }, null, 2));
if (results.failures.length) process.exitCode = 1;
