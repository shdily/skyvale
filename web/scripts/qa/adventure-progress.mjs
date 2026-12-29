// CPU-only integration of the production save path, companion progression,
// retired receipts and both gate conditions. No browser, renderer or disk slots.
// Run from web/ or pass --root <web>. All bundles remain in memory.
import assert from 'node:assert/strict';
import { build } from './regression/esbuild-assets.mjs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { root: { type: 'string' } } });
const root = resolve(values.root ?? process.cwd());

const sources = `
  export * as game from './src/app/gameState';
  export * as save from './src/app/appSave';
  export * as progress from './src/app/progress';
  export * as pets from './src/world/rpg/modelCompanions';
  export * as evolution from './src/world/rpg/evolution';
  export * as awards from './src/world/state/achievements';
  export { computeAdventureFlow } from './src/world/rpg/knowledgeFlow';
  export { todayKey } from './src/world/state/dailyQuests';
`;

function bundle(contents, mode = 'production', platform = 'node') {
  return build({
    absWorkingDir: root, stdin: { resolveDir: root, contents }, platform, bundle: true,
    format: 'esm', write: false, metafile: true,
    define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': JSON.stringify(mode) },
  });
}

// Inspect the actual graph, including the two portrait/field rigs, without
// instantiating WebGL or executing their browser-only setup.
const graph = await bundle(sources + `
  export { FoundationCompanion } from './src/world/nodes/FoundationCompanion';
  export { ModelCompanion } from './src/world/nodes/ModelCompanion';
`, 'production', 'browser');
const inputs = Object.keys(graph.metafile.inputs);
const forbidden = inputs.filter(file =>
  /(?:^|\/)(?:learning|train|chapter|atlas|@tensorflow)\/|(?:studyActions|studyProgress|StudyRoutes|ModeChoice|atlasData)\./.test(file));
assert.deepEqual(forbidden, [], 'Adventure pulls in archived study code');

let sessions = 0;
async function open(mode) {
  const app = await bundle(sources, mode);
  const js = Buffer.from(app.outputFiles[0].contents).toString('base64');
  const api = await import('data:text/javascript;base64,' + js + '#boot-' + ++sessions);
  const { save, game } = api;
  const db = save.appSave;
  // Replace only the IndexedDB transport. Use the actual SaveService validation,
  // migration, scheduling, backup rotation, checksums and JSON import/export.
  const slots = new Map();
  db.transact = async writes => db.readAndWrite({
    put: slot => slots.set(slot.key, structuredClone(slot)),
    delete: key => slots.delete(key),
  }, [...slots.values()], writes);
  let writes = 0;
  const schedule = db.schedule.bind(db);
  db.schedule = snapshot => { writes++; schedule(snapshot); };
  const refresh = () => game.refreshGameState();
  const snap = game.getGameSnapshot;
  const seed = (record, atlas = {}) => {
    save.writeSaveRecord('atlas', atlas);
    save.writeSaveRecord('game', record);
    refresh();
  };
  const flow = () => api.computeAdventureFlow(snap().completed, snap());
  return { ...api, db, slots, snap, flow, seed, refresh, writes: () => writes };
}

const normal = await open('production');
const { game, save, progress, pets, evolution, awards, db, snap, seed, flow, refresh, writes } = normal;
const light = game.recordChapterMastered;
assert.equal(db.options.databaseName, 'echo-isles');
assert.deepEqual(snap().companions, { foundation: 1 });
assert.equal(snap().completedCount, 0);
assert.equal(snap().totalCount, 21);
assert.equal(new Set(progress.RUIN_IDS).size, 21);
assert.equal(flow().gate1Unlocked || flow().gate2Unlocked, false);
assert.equal(game.refineCompanion('foundation').ok, false);
assert.equal(game.refineCompanion('echo').ok, false);
assert.equal(game.recordFeeding('echo').ok, false);
assert.equal(game.evolveCompanion('foundation').ok, false);
assert.equal(light('missing').isNew, false);
assert.equal(game.recordDiscovery('__proto__').isNew, false);
assert.equal(writes(), 0, 'Reading, invalid actions and failed purchases must not write');

// A legacy save can contain only the old atlas record, without a game record.
save.writeSaveRecord('atlas', { completed: { '1.2': true, 'unknown': true } });
refresh();
assert.deepEqual(snap().completed, { '1.2': true });
assert.equal(snap().xp, 120);
assert.equal(light('1.2').isNew, false);
assert.equal(save.readSaveRecord('game'), undefined);

const stableDaily = {
  day: normal.todayKey(), quests: ['dq-capture-1', 'dq-battle-2', 'dq-knowledge-1'], counts: {}, claimed: {},
};
seed({ daily: stableDaily });
const beforeTalk = snap();
assert.deepEqual(game.recordNpcLesson('npc-turing', ['1.4'], 20, 8), { firstTalk: true, xpGained: 20, coresGained: 8 });
assert.deepEqual(snap().discovered, {});
assert.deepEqual(beforeTalk.talkedNpcs, {});
const afterTalk = writes();
assert.equal(game.recordNpcLesson('npc-turing', ['1.4'], 20, 8).firstTalk, false);
assert.equal(writes(), afterTalk);
game.recordEnemyDefeated('mob-noise-slime', '1.1', 17, 12);
assert.deepEqual(snap().completed, {});
assert.deepEqual(snap().quizSolved, {});
assert.deepEqual(snap().knowledge, {});
assert.deepEqual(save.readSaveRecord('atlas'), {});
assert.equal(game.recordDiscovery('1.1').isNew, true);
assert.equal(game.recordDiscovery('1.1').isNew, false);
assert.equal(snap().completedCount, 0);
const beforeRuin = snap();
assert.deepEqual(light('1.1', 27, 11), { isNew: true, xpGained: 27, coresGained: 11 });
assert.equal(snap().xp - beforeRuin.xp, 27);
assert.equal(snap().cores - beforeRuin.cores, 11 + 15); // first of the daily ruins
assert.deepEqual(beforeRuin.completed, {});
const paid = writes();
assert.equal(light('1.1').isNew, false);
assert.equal(writes(), paid);
assert.deepEqual(save.readSaveRecord('atlas'), {});
assert.deepEqual(snap().quizSolved, {});
assert.deepEqual(snap().knowledge, {});

// New discoveries beyond a gate must never be treated as legacy access.
game.recordDiscovery('3.1');
light('1.4'); light('1.5');
assert.equal(snap().legacyGateAccess, 0);
assert.equal(flow().gate1Unlocked, false);
game.recordSanctuaryClear('dawn-cavern', 37);
assert.equal(flow().gate1Unlocked, true);
for (const id of ['2.7', '2.2', '2.6', '2.5']) light(id);
assert.equal(flow().gate2Unlocked, false);
game.recordSanctuaryClear('waterfall-grotto', 54);
assert.equal(flow().gate2Unlocked, true);
for (const id of progress.RUIN_IDS) light(id);
assert.equal(snap().completedCount, 21);
assert.deepEqual(snap().quizSolved, {});
assert.deepEqual(save.readSaveRecord('atlas'), {});
assert.equal(awards.ACHIEVEMENT_DEFS.some(def => /know|study|app-all/.test(def.id)), false);

await db.flush(); // commit the first profile before replacing it with the migration fixture

const history = { input: { learningRate: .32 }, summary: {
  quality: 'converged', accuracy: .3, robustness: .2, generalization: .8,
  assistScale: .5, guardScale: 1.8, cooldownScale: .5,
} };
const old = {
  xp: 130, cores: 80, companions: { foundation: 2, echo: 1 }, activeCompanion: 'echo',
  quizSolved: { '1.1': true, '1.2': true }, knowledge: { data: true },
  discovered: { '2.1': true }, companionTraining: { foundation: history },
  studies: { 'route-stone': true }, weekly: { key: 'previous', completed: { data: true } },
  evolutionStages: { foundation: 1 }, bond: { foundation: 2 },
  achievements: { 'acc-know-1': 12345678, 'acc-evolve-1': 87654321 },
  roster: { version: 1, box: [] }, futureModule: { version: 3, marks: [4, 6] },
  petTraining: { future: true }, gymBadges: { badge: true },
};
const oldAtlas = { lastChapter: '1.3', lastVisitedAt: 42, completed: { '1.3': true, rlhf: true } };
seed(old, oldAtlas);
const beforeRead = writes();
refresh();
assert.equal(writes(), beforeRead);
assert.equal(snap().legacyGateAccess, 1);
assert.equal(flow().gate1Unlocked, true);
assert.equal(flow().gate2Unlocked, false);
assert.equal(snap().xp, 500); // legacy 4 completed, 5 discovered
assert.equal(snap().speedMultiplier, 1);
assert.deepEqual(Object.keys(snap().completed).sort(), ['1.1', '1.2', '1.3', '1.4']);
assert.equal(light('1.4').isNew, false);
assert.equal(writes(), beforeRead);
assert.equal(old.litRuins, undefined);
game.recordNpcLesson('npc-new', [], 12, 4);
game.syncAchievements();
const migrated = await save.exportAppSave();
const parsed = JSON.parse(migrated);
assert.equal(parsed.payload.game.xp, 512);
assert.equal(parsed.payload.game.cores, 84);
assert.deepEqual(parsed.payload.atlas, oldAtlas);
for (const key of ['quizSolved', 'knowledge', 'companionTraining', 'achievements', 'studies', 'weekly', 'evolutionStages',
  'roster', 'futureModule', 'petTraining', 'gymBadges', 'companions', 'activeCompanion']) {
  assert.deepEqual(parsed.payload.game[key], old[key], key);
}
await db.importJson(migrated);
await save.loadAppSave();
refresh();
assert.equal(snap().legacyGateAccess, 1);
assert.equal(light('1.1').isNew, false);
assert.equal(await save.exportAppSave(), migrated, 'Round-trip changed a previously paid save');
assert.ok(normal.slots.has('backup-1'));
await assert.rejects(() => db.importJson(migrated.replace('"xp": 512', '"xp": 999')));

seed({ cores: 53, daily: stableDaily, companionTraining: { foundation: history }, litRuins: {} });
assert.equal(pets.companionTrainCost(1, 'foundation'), 8);
assert.equal(pets.companionTrainCost(1, 'echo'), 20);
assert.equal(pets.companionTrainCost(2), 45);
assert.equal(pets.companionTrainCost(3), 0);
assert.equal(game.refineCompanion('foundation').rank, 2);
assert.equal(snap().cores, 45);
assert.equal(snap().achievements['acc-evolve-1'], undefined);
assert.equal(game.evolveCompanion('foundation').ok, false);
assert.equal(game.recordFeeding('foundation').bond, 1);
const forms = [];
evolution.registerEvolutionEffect(event => forms.push(event.to.stage));
assert.equal(game.evolveCompanion('foundation').stage, 1);
assert.equal(game.evolveCompanion('foundation').ok, false);
const beforeMax = snap().cores;
assert.equal(game.refineCompanion('foundation').rank, 3);
assert.equal(snap().cores, beforeMax - 45 + awards.achievementById('acc-rank-max').reward);
assert.equal(game.evolveCompanion('foundation').ok, false);
game.recordFeeding('foundation'); game.recordFeeding('foundation');
assert.equal(game.evolveCompanion('foundation').stage, 2);
assert.deepEqual(forms, [1, 2]);
const afterMax = writes();
assert.equal(game.refineCompanion('foundation').ok, false);
assert.equal(game.evolveCompanion('foundation').ok, false);
assert.equal(writes(), afterMax);
assert.deepEqual(snap().companionTraining.foundation, history);
assert.deepEqual(snap().knowledge, {});
let formsChecked = 0;
for (const pet of pets.MODEL_COMPANIONS) {
  const chain = evolution.getEvolutionChain(pet.id);
  for (const next of chain.slice(1)) {
    const { minRank, minBond } = next.condition;
    assert.equal(minBond, minRank === 2 ? 1 : 3);
    const previous = next.stage - 1;
    assert.equal(evolution.canEvolve(pet.id, minRank - 1, previous, minBond), false);
    assert.equal(evolution.canEvolve(pet.id, minRank, previous, minBond - 1), false);
    assert.equal(evolution.canEvolve(pet.id, minRank, previous, minBond), true);
    assert.deepEqual(pets.companionPower(pet, minRank, history.summary, 7, next.stage),
      pets.companionPower(pet, minRank, undefined, 0, next.stage));
    formsChecked++;
  }
}
assert.equal(pets.MODEL_COMPANIONS.length, 13);
assert.equal(formsChecked, 17);
// The original rank-two guide keeps its full flight allowance once seven
// ruins have been lit, including receipts from a migrated save.
const guide = pets.companionById('foundation');
const wing = pets.companionById('kite');
const marks = n => Object.fromEntries(Array.from({length:n},(_,i) => [String(i+1),true]));
const rangeAt = (n, pet=guide) => pets.fieldCompanionPower(pet, 2, 0, marks(n)).flightDistance;
assert.equal(rangeAt(0),33);
assert.equal(rangeAt(1),34.5);
assert.equal(rangeAt(7),43.5);
assert.equal(rangeAt(21),43.5);
assert.equal(rangeAt(0,wing),rangeAt(7,wing));
assert.equal(pets.fieldCompanionPower(guide,2,0,{ignored:false}).flightDistance,33);
await db.close();

const trial = await open('playtest');
assert.equal(trial.db.options.databaseName, 'echo-isles-playtest');
assert.equal(Object.keys(trial.snap().companions).length, 13);
assert.deepEqual(trial.snap().capturedCompanions, { foundation: 1 });
assert.equal(trial.snap().completedCount, 0);
assert.equal(trial.writes(), 0);
await trial.db.close();

// A post-split file has an authoritative (even when empty) litRuins.
// An archived 1.1 mark and a first-time in-game 1.1 reward can coexist.
// The full envelope exported by the retired client is covered by adventure-migration.
const resumed = await open('production');
const receipts = { '1.1': true };
const atlas = { lastChapter: '1.1', completed: receipts };
resumed.seed({ xp: 120, cores: 35, litRuins: {}, quizSolved: receipts }, atlas);
const initialWrites = resumed.writes();
resumed.refresh();
assert.deepEqual(resumed.snap().completed, {});
assert.deepEqual(resumed.snap().discovered, {});
assert.deepEqual(resumed.snap().quizSolved, receipts);
assert.deepEqual(resumed.save.readSaveRecord('atlas'), atlas);
assert.deepEqual([resumed.snap().xp, resumed.snap().cores], [120, 35]);
assert.equal(resumed.flow().gate1Unlocked || resumed.flow().gate2Unlocked, false);
assert.deepEqual(resumed.game.syncAchievements(), []);
assert.equal(resumed.writes(), initialWrites, 'Loading historical marks paid a new reward');
assert.equal(resumed.game.recordChapterMastered('1.1').isNew, true);
const settled = resumed.writes();
assert.equal(resumed.game.recordChapterMastered('1.1').isNew, false);
assert.equal(resumed.writes(), settled);
assert.equal(resumed.game.recordChapterMastered('2.2').isNew, true);
const persisted = JSON.parse(await resumed.save.exportAppSave()).payload;
assert.deepEqual(persisted.atlas, atlas);
assert.deepEqual(persisted.game.quizSolved, receipts);
assert.deepEqual(persisted.game.litRuins, { '1.1': true, '2.2': true });
assert.deepEqual(resumed.snap().completed, persisted.game.litRuins);
await resumed.db.close();
console.log(JSON.stringify({ passed: true, adventureModules: inputs.length, studyModules: forbidden.length,
  ruins: progress.RUIN_IDS.length, partners: pets.MODEL_COMPANIONS.length, formsChecked, gateChecks: 4,
  saveRoundTrip: true, archivedReceiptsPreserved: true, separatePlaytest: true }));
