// Run from web/. All save mutations stay in the isolated in-memory store.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: [
    "export * as hike from './src/world/rpg/ridgeHike'",
    "export * as game from './src/app/gameState'",
    "export * as roster from './src/world/state/rosterState'",
    "export * as save from './src/app/appSave'",
  ].join(';') },
  platform: 'node', bundle: true, format: 'esm', write: false,
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': '"production"' },
});
const { hike, game, roster, save } = await import('data:text/javascript;base64,' +
  Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
save.appSave.schedule = () => {};
save.appSave.flush = async () => {};
const read = () => structuredClone(save.readSaveRecord('game'));
const restore = data => { save.writeSaveRecord('game', structuredClone(data)); game.refreshGameState(); };
const { RIDGE_HIKE: stops, HIKE_REWARD, resumeHike } = hike;
const stamp = game.stampRidgeHike;
assert.equal(stops.length, 4);
assert.equal(hike.readHikeStamps(undefined), 0);
for (const bad of [null, '4', NaN, -1, 4.1, Infinity, 9, {}]) assert.equal(hike.readHikeStamps(bad), 0);

// A pet trail can be active throughout the trip.
assert.equal(roster.setFieldTrail('fluff-sparrow'), true);
roster.recordFieldSteps(13);
const original = { ...JSON.parse(JSON.stringify(read())), otherSystem: { token: 7 }, cores: 113 };
restore(original);
assert.equal(resumeHike('cedar-saddle', 0), null);
assert.equal(stamp(1, stops[1]), null);
assert.equal(stamp(0, stops[1]), null);
assert.equal(stamp(0, { ...stops[0], y: stops[0].y + 6 }), null);
assert.equal(stamp(0, { ...stops[0], x: NaN }), null);
assert.deepEqual(read(), original);
for (const stop of stops) {
  const count = stop.hike + 1;
  const reward = count === stops.length ? HIKE_REWARD : 0;
  assert.deepEqual(stamp(stop.hike, stop), { stamps: count, reward });
  assert.equal(stamp(stop.hike, stop), null);
  assert.equal(read().cores, original.cores + reward);
  assert.deepEqual(read().roster, original.roster);
  assert.deepEqual(read().otherSystem, original.otherSystem);
  restore(JSON.parse(JSON.stringify(read())));
  const progress = game.getGameSnapshot().ridgeStamps;
  assert.equal(progress, count);
  assert.equal(resumeHike(stop.id, progress), stops[count] ?? null);
}
for (const stop of stops) assert.equal(stamp(stop.hike, stop), null);
game.chooseTraveller('reef');
assert.equal(read().ridgeStamps, stops.length);
assert.equal(read().cores, original.cores + HIKE_REWARD);
console.log('Ridge hike passed. Four ordered stamps, one reward, resume, invalid inputs and concurrent pet trail.');
