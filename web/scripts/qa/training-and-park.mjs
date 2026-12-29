// Node 24+, CPU only. Run with node --single-threaded scripts/qa/training-and-park.mjs.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Exercise the shipped adventure rules. Only persistence is in memory, so
// interrupted writes and a full JSON save round trip leave real slots untouched.
const src = new URL('../../src/', import.meta.url);
const moduleURL = code => 'data:text/javascript,' + encodeURIComponent(code);
const memory = moduleURL(`
  let state = {};
  export let writes = 0;
  let failure = -1;
  export function reset(game) { state = { game: structuredClone(game) }; }
  export function reload() { state = JSON.parse(JSON.stringify(state)); }
  export function interrupt(at = -1) { failure = at; }
  export function readSaveRecord(key) { return structuredClone(state[key]); }
  export function writeSaveRecord(key, value) {
    if (writes + 1 === failure) throw Error('Interrupted save');
    writes++;
    state[key] = structuredClone(value);
  }
`);
const hook = registerHooks({ resolve(id, context, next) {
  if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
  if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
  if (!id.startsWith(src.href)) return next(id, context);
  if (!/\.[cm]?[jt]sx?$|\.json$/.test(id)) id += '.ts';
  if (id === new URL('app/appSave.ts', src).href) return { url: memory, shortCircuit: true };
  if (id.endsWith('/travellers.bind.json') && !context.importAttributes?.type) {
    const url = moduleURL('import data from ' + JSON.stringify(id) + ' with {type:"json"};export const {palettes}=data;');
    return { url, shortCircuit: true };
  }
  const result = next(id, context);
  return id.endsWith('.json') ? { ...result, importAttributes: { type: 'json' } } : result;
} });
const save = await import(memory);
const { refreshGameState, getGameSnapshot } = await import('@/app/gameState');
const roster = await import('@/world/state/rosterState');
const { newPet } = await import('@/world/rpg/petBreeding');
const training = await import('@/world/rpg/petTraining');
const quests = await import('@/world/rpg/petQuest');
const park = await import('@/world/rpg/petPark');
const sites = await import('@/world/rpg/wildHabitats');
const visits = await import('@/world/rpg/habitatVisits');
const { captureWildCompanion, finishHabitatVisit } = await import('@/app/gameState');
hook.deregister();

const read = () => save.readSaveRecord('game');
const ok = result => { assert.ok(result.ok, result.message || result.reason); return result; };
function reload() {
  save.reload();
  refreshGameState();
}
function start(game = {}, pets = 0) {
  save.reset({ companions: { foundation: 1 }, cores: 0, ...game });
  reload();
  for (let n = 0; n < pets; n++) {
    ok(roster.addRosterPet({ ...newPet('fluff-sparrow', n + 7, { level: 15 }), uid: 'pet-' + n }));
  }
  reload();
  assert.equal(getGameSnapshot().legacyLearningPath, false);
}
function blocked(action) {
  const before = read(), writes = save.writes;
  const result = action();
  assert.equal(result.ok, false);
  assert.equal(save.writes, writes);
  assert.deepEqual(read(), before);
  return result;
}
function interrupt(action) {
  const before = read();
  save.interrupt(save.writes + 1);
  assert.throws(action, /Interrupted save/);
  save.interrupt();
  reload();
  assert.deepEqual(read(), before);
}
function oneWrite(action) {
  const writes = save.writes;
  save.interrupt(writes + 2);
  const result = ok(action());
  save.interrupt();
  reload();
  assert.equal(save.writes, writes + 1);
  return result;
}

const view = id => quests.questViews(quests.getQuestState()).find(v => v.def.id === id);
const claim = id => quests.claimQuest(id, 'foundation');
const train = (uid, taps) => roster.trainRosterPet(uid, 'strength', taps);

// The second-write trap used to leave stamina at 75 and the first quest at 0/2.
const goals = [2, 8, 20];
for (const delayed of [false, true]) {
  start({}, 5);
  const taps = training.trainingChimes('pet-0', 'strength', training.getTrainingMeta('pet-0'));
  blocked(() => train('pet-0', taps.slice(1)));
  interrupt(() => train('pet-0', taps));
  for (let count = 1; count <= 20; count++) {
    const uid = 'pet-' + Math.floor((count - 1) / 4);
    const before = roster.getRosterPet(uid);
    const result = oneWrite(() => train(uid, count === 1 ? taps : undefined));
    assert.equal(training.getTrainingMeta(uid).stamina, 100 - 25 * ((count - 1) % 4 + 1));
    assert.equal(roster.getRosterPet(uid).exp, before.exp + result.expGain);
    assert.equal(roster.getRosterPet(uid).evs.atk, (before.evs.atk ?? 0) + 4);
    assert.equal(getGameSnapshot().petQuest.trainingCredit, count);
    for (const [i, goal] of goals.entries()) assert.equal(view('train-' + (i + 1)).progress, Math.min(count, goal));
    if (count % 4 === 0) blocked(() => train(uid));
    if (!delayed && goals.includes(count)) {
      const quest = 'train-' + (goals.indexOf(count) + 1);
      assert.equal(view(quest).status, 'claimable');
      oneWrite(() => claim(quest));
      blocked(() => claim(quest));
    }
  }
  if (delayed) {
    assert.equal(read().cores, 0);
    assert.equal(view('train-2').status, 'locked');
    blocked(() => claim('train-2'));
    interrupt(() => claim('train-1'));
    for (const id of ['train-1', 'train-2', 'train-3']) {
      assert.equal(view(id).status, 'claimable');
      oneWrite(() => claim(id));
      blocked(() => claim(id));
    }
  }
  assert.equal(read().cores, 150);
  assert.equal(read().petPark.pets.foundation.bond, 18);
  assert.equal(read().petPark.food['honey-cake'], 2);
  assert.equal(quests.readDiary().length, 3);
}

// Legacy progress was local to each stage. Preserve earned credit, including
// unclaimed sessions still in pet metadata, without adding the two histories.
const completed = { 'train-1': '2025-11-26' };
const old = { completed, progress: { 'train-1': 2, 'train-2': 6 } };
start({ petQuest: old, petTraining: { metas: { 'pet-0': { totalSessions: 7 } } } }, 1);
assert.equal(view('train-2').status, 'claimable');
blocked(() => claim('train-1'));
oneWrite(() => claim('train-2'));
assert.equal(read().petQuest.completed['train-1'], completed['train-1']);
assert.equal(read().cores, 45);
for (let i = 0; i < 3; i++) {
  const state = quests.getQuestState();
  assert.equal(state.trainingCredit, 8);
  assert.deepEqual(quests.readQuestState(state), state);
  reload();
}
oneWrite(() => train('pet-0'));
assert.equal(view('train-3').progress, 9);
const third = { completed: { ...completed, 'train-2': '2025-11-27' }, progress: { 'train-3': 10 } };
start({ petQuest: third });
assert.equal(view('train-3').status, 'claimable');
oneWrite(() => claim('train-3'));
assert.equal(read().cores, 80);
start({ petQuest: { progress: { 'train-1': 2 } }, petTraining: { metas: { 'pet-0': { totalSessions: 12 } } } }, 1);
assert.equal(view('train-2').status, 'locked');
oneWrite(() => roster.releaseRosterPet('pet-0'));
assert.equal(view('train-3').progress, 12);
assert.equal(read().petTraining.metas['pet-0'], undefined);
oneWrite(() => claim('train-1'));
oneWrite(() => claim('train-2'));
assert.equal(view('train-3').progress, 12);
start({ petTraining: { metas: { 'pet-0': { totalSessions: 1 } } } }, 1);
assert.equal(view('train-1').progress, 1);
oneWrite(() => train('pet-0'));
assert.equal(view('train-1').progress, 2);
assert.deepEqual(quests.reportQuestProgress('gift', 2), []);
assert.equal(view('bond-2').progress, 0);
assert.deepEqual(quests.reportQuestProgress('touch', 3), ['bond-1']);
assert.equal(view('bond-1').status, 'claimable');
// Reopening an old slot with missing quest data or a saved training counter
// cannot multiply the same sessions when a different module rewrites the game.
assert.equal(captureWildCompanion('seed-hollow', { kind: 'melody', notes: sites.SEED_MELODY }), true);
reload();
assert.equal(view('train-3').progress, 2);
start();
quests.reportQuestProgress('train', 8);
reload();
assert.equal(view('train-1').status, 'claimable');
assert.equal(view('train-2').status, 'locked');
oneWrite(() => claim('train-1'));
assert.equal(view('train-2').status, 'claimable');
assert.equal(view('train-3').progress, 8);

// Rank 3 in one habitat still counts as one site. Use the actual capture,
// visit validation and reward paths, then test invalid and legacy saves.
start();
const proof = {
  'seed-hollow': { kind: 'melody', notes: sites.SEED_MELODY },
  'shale-creek': { kind: 'shelter', coveredMs: sites.RAIN_DURATION_MS },
  'wind-perch': { kind: 'updraft', angle: sites.UPDRAFT_ANGLE },
};
for (const site of sites.WILD_HABITATS) assert.equal(captureWildCompanion(site.id, proof[site.id]), true);
function visit(site, rank) {
  const request = { site, rank, seed: 23 };
  const actions = visits.visitTurns(request).map(turn => turn.kind === 'bell' ? turn.note
    : turn.kind === 'wind' ? turn.goal - turn.drift : turn.drops.indexOf(Math.max(...turn.drops)));
  assert.equal(finishHabitatVisit(request, []), null);
  assert.equal(finishHabitatVisit(request, actions), visits.VISIT_REWARDS[rank - 1]);
  reload();
}
function locked(progress) {
  const hint = park.parkUnlockHint();
  assert.ok(hint.includes(progress));
  assert.doesNotMatch(hint, /Visit|钥匙|公园/);
  assert.equal(blocked(park.unlockPark).message, hint);
}
locked('0/2');
for (const rank of [1, 2, 3]) {
  visit('seed-hollow', rank);
  locked('1/2');
}
assert.ok(!park.parkUnlockHint().includes('青芽坡'));
visit('shale-creek', 1);
assert.match(park.parkUnlockHint(), /可以打开/);
interrupt(park.unlockPark);
oneWrite(park.unlockPark);
blocked(park.unlockPark);
assert.equal(park.getParkState().food['sweet-berry'], 3);
for (const bad of [4, -1, 1.5, '2', true]) {
  start({ habitatVisits: { 'seed-hollow': 3, 'shale-creek': bad, unknown: 2 } });
  locked('1/2');
}
start({ petPark: { keyHeld: true } });
oneWrite(park.unlockPark);
assert.equal(park.getParkState().keyHeld, false);
blocked(park.unlockPark);
console.log('Training and park passed', { sessions: 40, goals, rewards: 150, visits: 4, sites: 2 });
