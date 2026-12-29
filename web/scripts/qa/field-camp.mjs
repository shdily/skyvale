// No browser storage is touched. Run from web/ with node scripts/qa/field-camp.mjs.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: [
    "export * as roster from './src/world/state/rosterState'",
    "export * as breeding from './src/world/rpg/petBreeding'",
    "export * as wild from './src/world/rpg/wildEncounter'",
    "export * as field from './src/world/rpg/fieldTrail'",
    "export * as stats from './src/world/rpg/petStats'",
    "export * as travellers from './src/world/rpg/travellers'",
    "export * as game from './src/app/gameState'",
    "export * as save from './src/app/appSave'",
  ].join(';') },
  platform: 'node', bundle: true, format: 'esm', write: false,
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': '"production"' },
});
const { roster, breeding, wild, field, stats, travellers, game, save } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
save.appSave.schedule = () => {};
save.appSave.flush = async () => {};
const current = roster.getRoster;
const record = () => structuredClone(save.readSaveRecord('game'));
const write = data => { save.writeSaveRecord('game', data); game.refreshGameState(); };

// Old saves, changed wardrobe, and first action on a blank save.
assert.equal(current().instances.length, 0);
assert.equal(roster.chooseFirstEgg('unknown'), false);
assert.equal(roster.chooseFirstEgg('fluff-sparrow'), true);
assert.equal(record().inventory['bell-resonance'], 3);
assert.equal(roster.chooseFirstEgg('bubble-toad'), false);
const initial = record();
for (const person of travellers.TRAVELLERS) {
  game.chooseTraveller(person.id);
  assert.equal(game.getGameSnapshot().travellerId, person.id);
  assert.deepEqual(record().roster, initial.roster);
}
write({ ...record(), travellerId: 'missing', passthrough: { keep: 27 } });
assert.equal(game.getGameSnapshot().travellerId, travellers.TRAVELLERS[0].id);
game.chooseTraveller('clover');
assert.equal(roster.setFieldTrail('tide-shark'), false);
assert.equal(roster.setFieldTrail('fluff-sparrow'), true);
assert.equal(roster.setFieldTrail('scale-fry'), false);
assert.equal(roster.meetTrackedPet(), null);
for (const invalid of [-1, NaN, Infinity, .25]) roster.recordFieldSteps(invalid);
assert.equal(current().trail.steps, 0);
roster.recordFieldSteps(64);
assert.equal(current().daycare.egg.progress, 64);
const meeting = roster.meetTrackedPet();
assert.equal(meeting.speciesId, 'fluff-sparrow');
assert.equal(roster.meetTrackedPet(), null);
assert.equal(current().encounterSeq, 1);
assert.equal(game.getGameSnapshot().petDex.entries['fluff-sparrow'].sightings, 1);
assert.equal(roster.hatchRosterEgg().ok, false);
const wildPet = roster.captureWildPet(meeting, 'bell-resonance');
assert(wildPet.ok);
assert.equal(record().inventory['bell-resonance'], 2);
roster.recordFieldSteps(448);
assert.equal(current().daycare.egg.progress, 512);
assert.equal(roster.hatchRosterEgg().ok, true);
assert.equal(roster.hatchRosterEgg().ok, false);
assert.equal(roster.chooseFirstEgg('bubble-toad'), false);
assert.equal(current().daycare.totalHatched, 1);
assert.equal(game.getGameSnapshot().petDex.entries['fluff-sparrow'].captures, 2);
assert.equal(record().passthrough.keep, 27);
assert.equal(record().travellerId, 'clover');
const [a,b] = current().instances;
assert.equal(b.source, 'egg');
assert.notEqual(a.uid,b.uid);
assert(current().skills[b.uid]);
assert.equal(roster.arrangeRosterParty([b.uid,b.uid]).ok, false);
assert.equal(roster.arrangeRosterParty([b.uid,a.uid]).ok, true);
assert.equal(roster.fieldParty(current())[0].uid,b.uid);
assert.equal(roster.pairRosterPets(a.uid,b.uid).ok, false);
for (const pet of [a,b]) roster.updateRosterPet(breeding.gainExp(pet, stats.expToLevel(stats.MIN_BREED_LEVEL)).pet);
assert.equal(roster.pairRosterPets(a.uid,a.uid).ok, false);
assert.equal(roster.pairRosterPets(a.uid,b.uid).ok, true);
assert.equal(roster.pairRosterPets(b.uid,a.uid).ok, false);
roster.recordFieldSteps(10000);
const preFull = current();
write({ ...record(), roster: { ...preFull, instances: [
  ...preFull.instances, ...Array.from({length:roster.ROSTER_BOX_CAP-2}, (_,i) => ({ ...a, uid:'extra-'+i })),
] } });
const full = record();
assert.equal(roster.hatchRosterEgg().ok,false);
assert.deepEqual(record(), full);
assert(roster.releaseRosterPet(b.uid).ok);
assert.equal(current().skills[b.uid],undefined);
assert.equal(roster.fieldParty(current())[0].uid, a.uid);
assert(roster.hatchRosterEgg().ok);
assert.equal(current().instances.length,roster.ROSTER_BOX_CAP);
assert.equal(current().daycare.totalHatched,2);
assert.equal(current().instances.at(-1).speciesId,'fluff-sparrow');
assert.equal(new Set(current().instances.map(p=>p.uid)).size,roster.ROSTER_BOX_CAP);

// Camp tracking uses the original six regions. Field encounters also cover the regional species.
assert.equal(wild.ENCOUNTER_REGIONS.length,6);
let species = 0;
for(const region of wild.ENCOUNTER_REGIONS) {
  for(const slot of region.slots) {
    species++;
    for(const timeSlot of wild.TIME_SLOTS) {
      const available = !slot.slots || slot.slots.includes(timeSlot);
      const roll = wild.rollEncounter(region.id, 23, { timeSlot, playerLevel: 10, trackedSpecies: slot.speciesId });
      assert.equal(roll?.speciesId,available ? slot.speciesId : undefined);
      assert.equal(!!field.trailSlot(slot.speciesId,timeSlot,10),available);
    }
  }
}
assert.equal(species,51);
assert.equal(field.readTrail({speciesId:'bad',steps:300}),undefined);
const walk = new field.FieldPedometer();
walk.sample(0,0,1/60);
for(let i=1;i<=90;i++) walk.sample(0,i*.1,1/60);
assert.equal(walk.steps,15);
walk.sample(1000,1000,.05);
walk.interrupt();
walk.sample(0,0,.05);
assert.equal(walk.takeSteps(),15);
assert.equal(walk.steps,0);
console.log('PASS wardrobe persistence, first supplies, camp tracking in 6 regions (51 species × 4 time slots), field encounters, party, egg inheritance, full storage, travel distance');
