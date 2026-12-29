// Run from web/ with node --single-threaded scripts/qa/dex-counts.mjs.
// Use the game modules with a cloned in-memory save, no storage or renderer.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = pathToFileURL(resolve('src') + '/').href;
const js = source => 'data:text/javascript,' + encodeURIComponent(source);
const saveModule = js([
  'let game;',
  'export function readSaveRecord(key) { if (key === "game") return structuredClone(game) }',
  'export function writeSaveRecord(key, data) { if (key !== "game") throw Error(key); game = structuredClone(data) }',
].join('\n'));
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), root).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(root)) id = new URL(id, context.parentURL).href;
    if (!id.startsWith(root)) return next(id, context);
    if (!/\.[cm]?[jt]sx?$|\.json$/.test(id)) id += '.ts';
    if (id.endsWith('/app/appSave.ts')) return { url: saveModule, shortCircuit: true };
    if (id.endsWith('/travellers.bind.json') && !context.importAttributes?.type) {
      const url = js('import data from ' + JSON.stringify(id) + ' with {type:"json"}; export const {palettes}=data;');
      return { url, shortCircuit: true };
    }
    const result = next(id, context);
    return id.endsWith('.json') ? { ...result, importAttributes: { type: 'json' } } : result;
  },
  load(id, context, next) {
    return next(id, id.endsWith('.json') ? { ...context, importAttributes: { type: 'json' } } : context);
  },
});
const { readSaveRecord, writeSaveRecord } = await import(saveModule);
const game = await import('@/app/gameState.ts');
const roster = await import('@/world/state/rosterState.ts');
const dex = await import('@/world/rpg/petDex.ts');
const { EXPANDED_SPECIES: wild, expandedSpeciesById, expToLevel, LEVEL_CAP } = await import('@/world/rpg/petStats.ts');
const { MODEL_COMPANIONS: travellers } = await import('@/world/rpg/modelCompanions.ts');
const { newPet } = await import('@/world/rpg/petBreeding.ts');
const { randomIVs } = await import('@/world/rpg/petIV.ts');
const { getAllRules } = await import('@/world/rpg/evolutionData.ts');
const { prepareRosterFighter } = await import('@/world/rpg/rosterFighter.ts');
const { prepareFighter } = await import('@/world/combat/petBattle.ts');
const field = await import('@/world/rpg/wildEncounter.ts');
const battle = await import('@/world/combat/worldBattle.ts');
hooks.deregister();

const fresh = game.readGame();
const snapshot = game.getGameSnapshot;
const saved = () => readSaveRecord('game');
const reset = (data = fresh) => {
  writeSaveRecord('game', data);
  game.refreshGameState();
};
const counts = id => {
  const entry = snapshot().petDex.entries[id];
  return [entry.sightings, entry.captures, entry.maxLevel];
};
const pet = (s, i = 0) => ({
  ...newPet(s.id, i, { level: 30, shiny: true }), uid: 'pet-' + i.toString(36), affection: 90,
});
const encounter = s => ({
  speciesId: s.id, seed: 33, ivs: randomIVs(33, s.rarity), level: 16, shiny: true,
  regionId: field.speciesRegion(s.id), timeSlot: 'day',
});
const original = wild.filter(s => s.dex <= 64);
const added = wild.filter(s => s.dex > 64);
assert.deepEqual([original.length, added.length, travellers.length], [51, 36, 13]);
assert.equal(new Set([...wild, ...travellers].map(s => s.id)).size, 100);
assert.deepEqual(field.FIELD_REGIONS.flatMap(r => r.slots.map(s => s.speciesId)).sort(), wild.map(s => s.id).sort());

// No save at all. A bad ID must not create one or affect the town's sightings.
assert.deepEqual(game.recordWildSighting('unknown-pet', true), { ok: false, isNew: false });
assert.equal(saved(), undefined);
const id = 'fluff-sparrow';
const direct = encounter(expandedSpeciesById(id));
reset();
assert.ok(game.recordWildSighting(id).isNew);
assert.deepEqual(counts(id), [1, 0, 0]);
assert.equal(game.recordWildSighting(id, true, 40).isNew, false);
assert.deepEqual(counts(id), [2, 0, 40]);
assert.ok(roster.captureWildPet(direct).ok); // another encounter, no prior record for this one
assert.deepEqual(counts(id), [3, 1, 40]);
assert.equal(roster.getRoster().instances[0].shiny, true);
reset();
assert.ok(roster.captureWildPet(direct, undefined, { alreadySeen: true }).ok);
assert.deepEqual(counts(id), [1, 1, 16]); // no matching sighting, still count one
reset();
assert.ok(roster.setFieldTrail(id, 'day', 'clear'));
roster.recordFieldSteps(9999);
const tracked = roster.meetTrackedPet();
assert.equal(tracked.speciesId, id);
assert.deepEqual(counts(id), [1, 0, tracked.level]);
assert.ok(roster.captureWildPet(tracked, undefined, { alreadySeen: true }).ok);
assert.deepEqual(counts(id), [1, 1, tracked.level]);
const timestamped = dex.markSeen(dex.emptyDexState(), id, 123, 12).state;
assert.equal(timestamped.entries[id].seenAt, 123);
assert.equal(dex.markSeen(timestamped, id, 456, NaN).state.entries[id].maxLevel, 12);
assert.equal(dex.markSeen(timestamped, id, 456, 9999).state.entries[id].maxLevel, LEVEL_CAP);

reset({ ...fresh, inventory: { 'bell-resonance': 1 } });
assert.ok(game.recordWildSighting(id, true, direct.level).isNew);
const pending = saved();
assert.ok(!roster.captureWildPet(direct, 'unknown-item', { alreadySeen: true }).ok);
assert.deepEqual(saved(), pending);
assert.ok(roster.captureWildPet(direct, 'bell-resonance', { alreadySeen: true }).isNew);
assert.equal(saved().inventory['bell-resonance'] ?? 0, 0);
assert.deepEqual(counts(id), [1, 1, 16]);
assert.deepEqual(game.recordPetCapture(id), { ok: true, isNew: false });
assert.deepEqual(counts(id), [2, 2, 16]);
assert.equal(roster.getRoster().instances.length, 1);

// Roll a real encounter per species. Catching an already recorded encounter
// and then a separate one should yield two sightings, two pets, one dex entry.
const climates = ['clear', 'rain', 'storm', 'snow', 'fog', 'sunset', 'cloudy', 'sunny'];
for (const [index, species] of wild.entries()) {
  const slot = field.speciesSlot(species.id);
  const window = field.TIME_SLOTS.flatMap(t => climates.map(w => [t, w]))
    .find(([t, w]) => field.availableIn(slot, t, w));
  assert.ok(window, species.id);
  const [timeSlot, weather] = window;
  const meet = field.rollEncounter(field.speciesRegion(species.id), 8781 + index, {
    playerLevel: 10, trackedSpecies: species.id, timeSlot, weather,
  });
  assert.equal(meet.speciesId, species.id);
  reset({ ...fresh, xp: 99999, cores: 500 });
  assert.ok(game.recordWildSighting(species.id, true, meet.level).isNew);
  assert.deepEqual(counts(species.id), [1, 0, meet.level]);
  assert.ok(snapshot().townLife.sightings.includes(species.id));
  const seenAt = snapshot().petDex.entries[species.id].seenAt;
  const first = roster.captureWildPet({ ...meet, shiny: true }, undefined, { alreadySeen: true });
  assert.ok(first.ok, first.reason);
  assert.ok(first.isNew);
  assert.deepEqual(counts(species.id), [1, 1, meet.level]);
  const entry = snapshot().petDex.entries[species.id];
  assert.equal(entry.seenAt, seenAt);
  assert.equal(entry.bestIvTotal, Object.values(meet.ivs).reduce((a, b) => a + b, 0));
  const second = roster.captureWildPet({ ...meet, seed: meet.seed + 1, shiny: false });
  assert.ok(second.ok, second.reason);
  assert.equal(second.isNew, false);
  assert.deepEqual(counts(species.id), [2, 2, meet.level]);
  assert.equal(dex.dexProgress(snapshot().petDex).caught, 1);
  const [uid, other] = [first.pet.uid, second.pet.uid];
  assert.deepEqual([uid, other], ['pet-0', 'pet-1']);
  assert.ok(!roster.arrangeRosterParty([uid, uid]).ok);
  assert.ok(!roster.arrangeRosterParty([species.id]).ok);
  assert.ok(roster.arrangeRosterParty([other, uid]).ok);
  const party = roster.fieldParty(roster.getRoster());
  assert.deepEqual(party.map(p => [p.uid, !!p.shiny]), [[other, false], [uid, true]]);
  const team = party.map(p => {
    const skills = roster.getPetSkills(p.uid);
    assert.equal(skills.book.petId, p.uid);
    assert.equal(skills.book.speciesId, species.id);
    return prepareRosterFighter(p, skills.loadout, skills.book, skills.upgrades);
  });
  const foe = battle.spawnWildFoe(meet);
  const fight = battle.beginWorldBattle(team, foe);
  assert.equal(foe.speciesId, species.id);
  assert.equal(fight.roster[uid].speciesId, species.id);
  assert.equal(Object.keys(fight.roster).length, 2);
  const skill = Object.keys(team[0].uses).find(key => !battle.worldSkillUnavailable(fight, key));
  assert.ok(skill, species.id);
  assert.ok(battle.playWorldTurn(fight, { skill }).length);
  const otherBefore = roster.getRosterPet(other);
  const reward = battle.applyWorldRewards(roster.getRosterPet(uid), foe);
  assert.equal(reward.pet.uid, uid);
  assert.ok(roster.updateRosterPet(reward.pet).ok);
  assert.ok(roster.careForRosterPet(uid, 'head-pat').ok);
  assert.ok(roster.getRosterPet(uid).affection > 0);
  assert.ok(roster.trainRosterPet(uid, 'strength').ok, species.id);
  assert.equal(saved().petTraining.metas[uid].totalSessions, 1);
  assert.equal(saved().petTraining.metas[other], undefined);
  assert.deepEqual(roster.getRosterPet(other), otherBefore);
}

reset({ ...fresh, cores: 9000, companions: Object.fromEntries(travellers.map(s => [s.id, 1])) });
for (const s of travellers) {
  game.equipCompanion(s.id);
  assert.equal(snapshot().activeCompanion, s.id);
  assert.equal(prepareFighter(snapshot(), s.id).id, s.id);
  assert.ok(game.refineCompanion(s.id).ok);
  assert.ok(game.recordFeeding(s.id).ok);
  assert.deepEqual([snapshot().companions[s.id], snapshot().bond[s.id]], [2, 1]);
}

// Old 51-species saves keep existing rewards and may claim the original
// collection milestones once. No newly added species may be auto-discovered.
const legacyDex = original.reduce((d, s) => dex.markCaught(d, s.id, { level: 9, ivTotal: 186 }, 1234).state,
  { version: 1, entries: {}, claimed: ['first-catch'] });
const instances = original.map(pet);
const party = instances.slice(0, 6).map(p => p.uid);
reset({ ...fresh, cores: 100, petDex: legacyDex, future: { tag: 19 },
  roster: { ...roster.emptyRoster(), seq: 51, instances, party } });
const receipts = ['wind-all', 'tide-all', 'rock-all', 'dex-complete'];
assert.deepEqual(snapshot().petDex.legacyEarned, receipts);
assert.equal(saved().petDex.version, 1);
roster.bumpEncounterSeq();
assert.deepEqual(saved().petDex.legacyEarned, receipts);
assert.deepEqual(saved().future, { tag: 19 });
assert.deepEqual(saved().roster.party, party);
assert.deepEqual(saved().roster.instances.map(p => p.uid), instances.map(p => p.uid));
assert.equal(dex.dexProgress(snapshot().petDex).caught, 51);
assert.ok(added.every(s => !snapshot().petDex.entries[s.id]));
const rewards = dex.milestoneStatuses(snapshot().petDex).filter(s => s.reached && !s.claimed);
assert.equal(rewards.length, 9);
for (const { milestone } of rewards) assert.ok(game.claimDexMilestone(milestone.id).ok);
assert.equal(saved().cores, 1370);
assert.ok(!game.claimDexMilestone('dex-complete').ok);
assert.ok(!game.claimDexMilestone('first-catch').ok);
assert.equal(saved().cores, 1370);

for (const s of added.slice(0, 9)) assert.ok(roster.captureWildPet(encounter(s)).ok);
assert.equal(roster.getRoster().instances.length, 60);
assert.ok(roster.chooseFirstEgg(id));
roster.recordFieldSteps(512);
const last = added.at(-1);
assert.ok(game.recordWildSighting(last.id, true, 16).isNew);
const full = saved();
assert.ok(!roster.captureWildPet(encounter(last), 'bell-resonance', { alreadySeen: true }).ok);
assert.ok(!roster.hatchRosterEgg().ok);
assert.deepEqual(saved(), full);
assert.deepEqual(counts(last.id), [1, 0, 16]);
assert.ok(roster.releaseRosterPet('pet-0').ok);
const hatch = roster.hatchRosterEgg();
assert.ok(hatch.ok);
assert.equal(hatch.pet.uid, 'pet-1o');
assert.deepEqual(counts(id), [2, 2, 9]);
assert.equal(new Set(roster.getRoster().instances.map(p => p.uid)).size, 60);
assert.deepEqual(roster.getRoster().party, party.slice(1));

// Duplicate or reserved IDs are repaired, preserving the first owner's
// bindings and leaving established custom IDs and pet-0 unchanged.
for (const key of ['__proto__', 'constructor', 'toString', ' ', travellers[0].id]) {
  const broken = { ...pet(original[0]), uid: key };
  const stable = { ...pet(original[1]), uid: 'custom:v1' };
  reset({ ...fresh, cores: 500, petTraining: { metas: { [key]: { totalSessions: 5 } } },
    roster: { ...roster.emptyRoster(), party: [key, stable.uid, key],
      instances: [broken, stable, { ...broken }, { ...stable, uid: '' }, pet(original[2])],
      skills: { [key]: { book: { bonusMemory: 1 } } }, care: { [key]: {} } } });
  const res = roster.getRoster();
  const ids = res.instances.map(p => p.uid);
  assert.deepEqual(ids, ['pet-1', stable.uid, 'pet-2', 'pet-3', 'pet-0']);
  assert.deepEqual(res.party, ids.slice(0, 2));
  assert.ok(Object.hasOwn(res.care, ids[0]));
  const skills = roster.getPetSkills(ids[0]);
  assert.equal(skills.book.bonusMemory, 1);
  for (const part of [skills.tree, skills.book, skills.loadout]) assert.equal(part.petId, ids[0]);
  roster.bumpEncounterSeq();
  assert.equal(saved().petTraining.metas[ids[0]].totalSessions, 5);
  assert.ok(roster.trainRosterPet(ids[0], 'strength').ok);
  assert.equal(saved().petTraining.metas[ids[0]].totalSessions, 6);
  assert.deepEqual(roster.getRoster().instances.map(p => p.uid), ids);
}

const rules = getAllRules();
assert.equal(rules.length, 55);
for (const rule of rules) {
  const p = { ...pet(expandedSpeciesById(rule.from)), level: 50, exp: expToLevel(50) };
  reset({ ...fresh, cores: 500, inventory: { 'sky-plume': 5, 'sea-tear': 5, 'dragon-scale': 5 },
    roster: { ...roster.emptyRoster(), instances: [p], party: [p.uid] },
    petDex: dex.markCaught(dex.emptyDexState(), p.speciesId, { level: 50 }).state });
  const result = roster.evolveRosterPet(p.uid, rule.id, {
    trading: true, timeSlot: 'night', locationId: 'secret-forest',
  });
  assert.ok(result.ok, result.reason);
  const evolved = roster.fieldParty(roster.getRoster())[0];
  assert.equal(evolved.uid, p.uid);
  assert.equal(evolved.speciesId, rule.to);
  assert.equal(evolved.shiny, true);
  assert.ok(snapshot().petDex.entries[rule.to]?.caught);
  assert.equal(roster.getPetSkills(p.uid).book.speciesId, rule.to);
}

console.log('PASS dex-counts: 51 + 36 wild, 13 companions, 55 evolutions, 60 slots, 5 UID repairs');
