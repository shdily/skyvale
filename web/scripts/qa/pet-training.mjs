// Run from web/. Only the in-memory save service is used.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: [
    "export * as training from './src/world/rpg/petTraining'",
    "export * as stats from './src/world/rpg/petStats'",
    "export * as breeding from './src/world/rpg/petBreeding'",
    "export * as roster from './src/world/state/rosterState'",
    "export * as save from './src/app/appSave'",
  ].join(';') },
  platform: 'node', bundle: true, format: 'esm', write: false,
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': '"production"' },
});
const { training, stats, breeding, roster, save } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
save.appSave.schedule = () => {};
save.appSave.flush = async () => {};
const { EV_MAX_PER_STAT: limit, EV_TOTAL_MAX: total } = stats;
const { trainPet, getTrainingMeta, canTrain, TRAININGS } = training;
const snapshot = () => structuredClone(save.readSaveRecord('game'));

assert.ok(roster.chooseFirstEgg('fluff-sparrow'));
assert.ok(roster.setFieldTrail('fluff-sparrow'));
roster.recordFieldSteps(64);
const capture = roster.captureWildPet(roster.meetTrackedPet());
assert.ok(capture.ok);
const [caught] = roster.getRosterPets();
const pet = breeding.gainExp(caught, stats.expToLevel(10)).pet;
assert.ok(roster.updateRosterPet(pet).ok);
const fresh = snapshot();
assert.deepEqual(getTrainingMeta(pet.uid), training.emptyTrainingMeta());
assert.deepEqual(snapshot(), fresh);
const first = trainPet(pet, 'strength');
assert.ok(first.ok);
assert.ok(roster.updateRosterPet(first.pet).ok);
const [saved] = roster.getRosterPets();
assert.equal(saved.evs.atk, 4);
assert.equal(saved.exp, pet.exp + 30);
assert.equal(getTrainingMeta(saved.uid).dayCount, 1);

for (const def of TRAININGS) {
  const other = stats.STAT_KEYS.filter(key => key !== def.stat);
  const full = { ...pet, evs: { [def.stat]: limit } };
  const near = { ...pet, evs: { [def.stat]: limit - 1 } };
  const budget = { [other[0]]: limit, [other[1]]: limit, [other[2]]: total - 2 * limit };
  for (const evs of [full.evs, budget]) {
    const before = snapshot();
    const blocked = trainPet({ ...pet, evs }, def.id);
    assert.equal(blocked.ok, false, def.id + ' must not consume a session at either cap');
    assert.deepEqual(snapshot(), before);
  }
  for (const evs of [near.evs, { ...budget, [other[2]]: budget[other[2]] - 1 }]) {
    const candidate = { ...pet, uid: def.id + '-' + Object.keys(evs).length, evs };
    const delta = trainPet(candidate, def.id);
    assert.ok(delta.ok);
    assert.equal(delta.pet.evs[def.stat], (evs[def.stat] ?? 0) + 1);
    assert.deepEqual(delta.evGain, { [def.stat]: 1 });
    assert.match(delta.message, /努力 \+1，/);
    assert.equal(delta.meta.stamina, training.TRAIN_STAMINA_MAX - def.staminaCost);
  }
  assert.ok(!canTrain({ ...pet, level: 1 }, def, training.emptyTrainingMeta()).ok);
}
let daily = saved;
for (let i = 1; i < training.TRAIN_DAILY_LIMIT; i++) {
  const result = trainPet(daily, 'guard');
  assert.ok(result.ok);
  daily = result.pet;
}
assert.equal(getTrainingMeta(pet.uid).stamina, 0);
const before = snapshot();
assert.equal(trainPet(daily, 'guard').ok, false);
assert.deepEqual(snapshot(), before);
const yesterday = { ...getTrainingMeta(pet.uid), day: '2000-01-01' };
assert.deepEqual(training.refreshMeta(yesterday), { ...training.emptyTrainingMeta(), totalSessions: training.TRAIN_DAILY_LIMIT });
console.log('OK: capture, roster persistence, six traits, individual & total limits, partial gains, daily reset');
