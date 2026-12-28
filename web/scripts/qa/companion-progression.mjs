// CPU-only. Production game/roster modules, isolated in-memory save and server-rendered panel markup.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const args = parseArgs({ options: { root: { type: 'string' }, 'wild-root': { type: 'string' } } });
const root = resolve(args.values.root ?? fileURLToPath(new URL('../../', import.meta.url)));
const wildlife = args.values['wild-root'];
process.env.GOMAXPROCS = '1';
const bundle = await build({
  absWorkingDir: root, platform: 'node', bundle: true, write: false, metafile: true, format: 'cjs', jsx: 'automatic',
  external: ['react', 'react-dom/*'], tsconfig: resolve(root, 'tsconfig.json'),
  loader: { '.css': 'empty' }, define: { 'import.meta.env': '{"MODE":"production","DEV":false}' },
  stdin: { resolveDir: root, loader: 'ts', contents: `
    export * as roster from './src/world/state/rosterState';
    export * as wild from './src/world/rpg/wildEncounter';
    export * as field from './src/world/rpg/fieldTrail';
    export * as stats from './src/world/rpg/petStats';
    export * as breed from './src/world/rpg/petBreeding';
    export * as capture from './src/world/rpg/petCapture';
    export * as training from './src/world/rpg/petTraining';
    export * as skills from './src/world/rpg/skillTree';
    export * as study from './src/world/rpg/skillLearning';
    export * as equipment from './src/world/rpg/skillLoadout';
    export * as fighter from './src/world/rpg/rosterFighter';
    export * as battle from './src/world/combat/worldBattle';
    export * as flow from './src/world/rpg/evolutionFlow';
    export * as evolution from './src/world/rpg/evolutionSystem';
    export * as evoRules from './src/world/rpg/evolutionData';
    export * as game from './src/app/gameState';
    export * as save from './src/app/appSave';
    export { PetTrainingPanel } from './src/world/ui/PetTrainingPanel';
    export { RosterInteractionPanel } from './src/world/ui/PetInteractionPanel';
  ` },
  plugins: wildlife ? [{ name: 'wildlife-overlay', setup(api) {
    api.onLoad({ filter: /[/\\](wildEncounter|fieldTrail)\.ts$/ }, ({ path }) => ({
      contents: readFileSync(resolve(wildlife, 'src/world/rpg', basename(path)), 'utf8'), loader: 'ts',
    }));
  } }] : [],
});
for (const path of Object.keys(bundle.metafile?.inputs ?? {})) {
  assert.doesNotMatch(path, /tensorflow|src\/features\/(?:learn|train)/);
}
const require = createRequire(resolve(root, 'package.json'));
const mod = { exports: {} };
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, mod, mod.exports);
const { roster, wild, field, stats, breed, capture, training, skills, study, equipment, fighter,
  battle, flow, evolution, evoRules, game, save, PetTrainingPanel, RosterInteractionPanel } = mod.exports;
save.appSave.schedule = () => {};
save.appSave.flush = async () => {};
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const raw = () => structuredClone(save.readSaveRecord('game'));
function reload(record = raw()) {
  save.writeSaveRecord('game', structuredClone(record));
  game.refreshGameState();
}
const pet = roster.getRosterPet;
const slot = roster.getPetSkills;
const ok = result => {
  assert.ok(result.ok, result.reason ?? result.message);
  return result;
};
function blocked(run) {
  const before = raw();
  assert.equal(run().ok, false);
  assert.deepEqual(raw(), before);
}

const levels = {};
for (const level of [1, 5, 10, 20, 35, 49]) {
  const need = stats.expToLevel(level + 1) - stats.expToLevel(level);
  const payout = stats.battleExpGain(14, level);
  const count = Math.ceil(need / payout);
  assert.ok(count >= 4 && count <= 10);
  levels[level] = count;
}
assert.ok(stats.battleExpGain(51, 5) < stats.battleExpGain(1, 30) / 3);
assert.ok(stats.battleExpGain(1, 50) > 0);
assert.equal(roster.getRoster().instances.length, 0);
assert.equal(roster.chooseFirstEgg('fluff-sparrow'), true);
reload({ ...raw(), cores: 390, inventory: { ...raw().inventory, 'skill-shard': 20, 'sky-plume': 1 },
  petPark: { food: { 'sweet-berry': 1 } }, extension: { retained: true } });
assert.equal(roster.setFieldTrail('fluff-sparrow', 'day', 'clear'), true);
roster.recordFieldSteps(field.trailLength('fluff-sparrow'));
reload();
const track = roster.meetTrackedPet();
assert.equal(track.weather, 'clear');
assert.equal(track.timeSlot, 'day');
assert.equal(roster.meetTrackedPet(), null);
const uid = ok(roster.captureWildPet(track, 'bell-resonance')).pet.uid;
assert.equal(raw().inventory['bell-resonance'], 2);
// Old journals clipped totals at 186. Only complete owned IVs may reconstruct a best score.
{
  const original = raw();
  const species = track.speciesId;
  const readBest = () => game.readGame().petDex.entries[species].bestIvTotal;
  assert.equal(readBest(), Object.values(pet(uid).ivs).reduce((a, b) => a + b, 0));
  const old = structuredClone(original);
  const entry = old.petDex.entries[species];
  const owner = old.roster.instances.find(item => item.uid === uid);
  entry.bestIvTotal = 186;
  owner.ivs = { hp:43, atk:50, def:40, spa:40, spd:40, spe:35 };
  reload(old);
  assert.equal(readBest(), 248);
  assert.equal(raw().petDex.entries[species].bestIvTotal, 186, 'Read must not write into the old game');
  ok(roster.releaseRosterPet(uid));
  reload();
  assert.equal(readBest(), 248, 'Keep the recovered best after release');
  assert.equal(raw().petDex.entries[species].captures, entry.captures);
  delete owner.ivs.spe;
  reload(old);
  assert.equal(readBest(), 186, 'No invented score for an incomplete set');
  owner.ivs = { hp:100, atk:100, def:100, spa:100, spd:100, spe:100 };
  reload(old);
  assert.equal(readBest(), 600);
  owner.ivs.hp = 101;
  reload(old);
  assert.equal(readBest(), 186);
  old.petDex.entries[species].bestIvTotal = 12345;
  reload(old);
  assert.equal(readBest(), 600);
  reload(original);
}
// Regression: repairing a damaged roster for gameplay must not manufacture a dex record on a later write.
{
  const original = raw();
  const species = track.speciesId;
  const perfect = { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 };
  const best = () => game.readGame().petDex.entries[species].bestIvTotal;
  const legacy = ivs => {
    const record = structuredClone(original);
    record.petDex.entries[species].bestIvTotal = 186;
    record.roster.instances.find(candidate => candidate.uid === uid).ivs = ivs;
    return record;
  };
  const partial = { ...perfect };
  delete partial.spe;
  const damaged = [undefined, null, partial, ...[101, -1, 99.5, '100', null, { toString: 3, valueOf: 5 }]
    .map(hp => ({ ...perfect, hp }))];
  for (const ivs of damaged) {
    const record = legacy(ivs);
    reload(record);
    assert.equal(best(), 186);
    assert.deepEqual(raw(), record);
    ok(roster.arrangeRosterParty([uid]));
    reload();
    assert.equal(pet(uid).ivsInferred, true);
    assert.equal(best(), 186);
    ok(roster.updateRosterPet(pet(uid)));
    ok(roster.releaseRosterPet(uid));
    assert.equal(best(), 186);
    assert.equal(raw().petDex.entries[species].bestIvTotal, 186);
  }
  for (const version of [undefined, 0, '*', 99]) {
    const record = legacy(perfect);
    record.roster.v = record.petDex.version = version;
    reload(record);
    assert.equal(best(), 600);
    assert.deepEqual(raw(), record);
    ok(roster.releaseRosterPet(uid));
    assert.equal(best(), 600);
  }
  for (const ivs of [partial, undefined, perfect]) {
    const record = legacy(partial);
    record.roster.daycare.egg = {
      uid: 'egg-legacy', speciesId: species, ivs, parents: ['', ''], seed: 0, natureSeed: 0,
      progress: stats.EGG_STEPS, requiredSteps: stats.EGG_STEPS,
    };
    reload(record);
    ok(roster.arrangeRosterParty([uid]));
    assert.equal(roster.getRoster().daycare.egg.seed, 0);
    const hatch = ok(roster.hatchRosterEgg()).pet;
    const capt = ok(roster.captureWildPet({ ...track, ivs })).pet;
    const expected = ivs === perfect ? 600 : 186;
    assert.equal(best(), expected);
    assert.equal(hatch.ivsInferred === true, ivs !== perfect);
    assert.equal(capt.ivsInferred === true, ivs !== perfect);
    ok(roster.releaseRosterPet(capt.uid));
    ok(roster.releaseRosterPet(hatch.uid));
    assert.equal(best(), expected);
  }
  const saturated = legacy(perfect);
  saturated.roster.seq = Number.MAX_SAFE_INTEGER;
  reload(saturated);
  for (let i = 0; i < 4; i++) ok(roster.captureWildPet(track));
  const saved = raw().roster;
  const ids = saved.instances.map(entry => entry.uid);
  assert.ok(Number.isSafeInteger(saved.seq));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(roster.getRosterPets().map(entry => entry.uid), ids);
  const sample = saved.instances[0];
  const repaired = roster.readRoster({ instances: [{ ...sample, uid: '' }, sample, sample] });
  assert.equal(repaired.instances[1].uid, sample.uid);
  assert.equal(new Set(repaired.instances.map(entry => entry.uid)).size, 3);
  const oversized = legacy(perfect);
  oversized.roster.instances = Array.from({ length: roster.ROSTER_BOX_CAP + 1 }, (_, i) =>
    ({ ...sample, uid: 'old-' + i, ivs: i === roster.ROSTER_BOX_CAP ? perfect : partial }));
  reload(oversized);
  assert.equal(best(), 186);
  reload(original);
}
assert.equal(roster.hatchRosterEgg().ok, false);
roster.recordFieldSteps(stats.EGG_STEPS);
const hatch = ok(roster.hatchRosterEgg()).pet;
assert.equal(hatch.level, 5);
assert.equal(hatch.source, 'egg');
assert.notEqual(uid, hatch.uid);

let shiny;
for (let seed = 0; seed < 8192; seed++) {
  const encounter = wild.rollEncounter(wild.speciesRegion('chime-bud'), seed, {
    trackedSpecies: 'chime-bud', timeSlot: 'dawn', weather: 'clear', playerLevel: 5,
  });
  if (encounter?.shiny) { shiny = encounter; break; }
}
assert.ok(shiny, 'expected a deterministic shiny encounter');
const rare = ok(roster.captureWildPet(shiny, capture.BARE_HAND_ID)).pet;
reload();
assert.equal(pet(rare.uid).shiny, true);
assert.match(breed.petLabel(pet(rare.uid)), /异色/);
assert.ok(!Object.hasOwn(breed.readPetInstance({ ...rare, shiny: 'true' }), 'shiny'));
const legacy = { ...hatch, level: 22, exp: stats.expToLevel(22) + 20 };
assert.equal(breed.readPetInstance(legacy).exp, legacy.exp);
assert.equal(breed.gainExp(legacy, 1).pet.level, 22);
assert.equal(breed.gainExp({ ...legacy, exp: 0 }, 1).pet.level, 22);
const interactionView = () => renderToStaticMarkup(createElement(RosterInteractionPanel, {
  pet: pet(rare.uid), onBack: () => {},
}));
assert.match(interactionView(), /异色/);
assert.match(interactionView(), /甜浆果/);
assert.match(renderToStaticMarkup(createElement(PetTrainingPanel, {
  pets: roster.getRosterPets(), onTrain: roster.trainRosterPet,
})), /风铃接力/);

const affectionRule = 'evo-affection-chime-bud';
const care = id => roster.careForRosterPet(rare.uid, id);
blocked(() => roster.evolveRosterPet(rare.uid, affectionRule, { affection: 100 }));
blocked(() => care('hug'));
blocked(() => care('invalid'));
const wallet = raw().cores;
ok(care('sweet-berry'));
assert.equal(raw().cores, wallet);
assert.equal(raw().petPark.food['sweet-berry'], 0);
for (let i = 0; i < 4; i++) ok(care('star-jelly'));
blocked(() => care('sweet-berry'));
ok(care('star-album'));
ok(care('star-album'));
blocked(() => care('wind-chime'));
assert.equal(raw().cores, wallet - 26 * 4 - 32 * 2);
assert.equal(pet(rare.uid).affection, 80);
assert.equal(pet(uid).affection ?? 0, 0);
assert.match(interactionView(), /已可前往进化/);
const report = evolution.evaluatePetEvolution(pet(rare.uid), evolution.contextFor(pet(rare.uid)));
assert.ok(report.readyBranches.some(branch => branch.rule.id === affectionRule));
let state = flow.offerEvolution(flow.idleFlow(), rare.uid, affectionRule, [affectionRule], 10);
state = flow.beginAnimation(flow.confirmOffer(state, 20), 100);
const emitted = [];
flow.registerEvolutionAnimation(event => emitted.push(event.phase));
let now = 100;
for (const step of flow.EVOLUTION_ANIMATION_STEPS) {
  state = flow.advanceAnimation(state, now);
  flow.emitAnimationStep(state, 'chime-bud', 'lily-sprite', now);
  assert.equal(flow.animationProgress(state, now).phase, step.phase);
  now += step.durationMs;
}
assert.equal(flow.advanceAnimation(state, now).phase, 'complete');
assert.deepEqual(emitted, ['gather', 'glow', 'burst', 'reshape', 'reveal']);
flow.registerEvolutionAnimation(null);
ok(roster.evolveRosterPet(rare.uid, affectionRule, {}));
blocked(() => roster.evolveRosterPet(rare.uid, affectionRule, {}));
reload();
assert.equal(pet(rare.uid).speciesId, 'lily-sprite');
assert.equal(pet(rare.uid).shiny, true);
assert.equal(pet(rare.uid).affection, 80);
assert.ok(raw().petDex.entries['lily-sprite'].caught);
for (let i = 0; i < 6; i++) ok(care('fur-stroke'));
blocked(() => care('head-pat'));
const tomorrow = raw();
tomorrow.roster.care[rare.uid].day = '2001-01-01';
reload(tomorrow);
ok(care('hug'));
assert.equal(pet(rare.uid).affection, 100);
blocked(() => care('star-jelly'));

const lead = hatch.uid;
ok(roster.arrangeRosterParty([lead, uid]));
assert.deepEqual(roster.fieldParty(roster.getRoster()).map(p => p.uid), [lead, uid]);
const advanced = skills.treeOf(hatch.speciesId).nodes.find(n => n.tier === 'advanced' && n.minLevel <= 10);
assert.ok(advanced);
blocked(() => roster.unlockSkillNode(lead, advanced.id, 50));
blocked(() => roster.learnPetSkill(lead, advanced.skillId, 50));
blocked(() => roster.upgradePetSkill(lead, advanced.skillId));
const chimes = () => training.trainingChimes(lead, 'strength', training.getTrainingMeta(lead));
const pattern = chimes();
assert.equal(pattern.length, 5);
assert.ok(pattern.every((key, i) => key !== pattern[i - 1]));
blocked(() => roster.trainRosterPet(lead, 'strength', pattern.slice(0, 4)));
const wrong = (pattern[0] + 1) % 3;
blocked(() => roster.trainRosterPet(lead, 'strength', [wrong, wrong, wrong, wrong, ...pattern]));
blocked(() => roster.trainRosterPet(lead, 'strength', [...pattern, pattern.at(-1)]));
const perfect = ok(roster.trainRosterPet(lead, 'strength', pattern));
assert.ok(perfect.expGain > 30);
assert.equal(pet(lead).exp, hatch.exp + perfect.expGain);
const again = chimes();
const partial = ok(roster.trainRosterPet(lead, 'strength', [(again[0] + 1) % 3, ...again]));
assert.ok(partial.expGain > 30 && partial.expGain < perfect.expGain);
for (let i = 0; i < 2; i++) assert.equal(ok(roster.trainRosterPet(lead, 'strength')).expGain, 30);
assert.equal(pet(lead).evs.atk, 16);
assert.equal(training.getTrainingMeta(lead).stamina, 0);
blocked(() => roster.trainRosterPet(lead, 'strength', chimes()));
const teamDay = raw();
teamDay.petTraining.metas[lead].day = '2001-01-01';
reload(teamDay);
assert.equal(training.getTrainingMeta(lead).stamina, 100);

let victories = 0;
function win(id) {
  const p = pet(id);
  const s = slot(id);
  const player = fighter.prepareRosterFighter(p, s.loadout, s.book, s.upgrades);
  const foe = wild.rollEncounter(wild.speciesRegion('bubble-toad'), ++victories, {
    trackedSpecies: 'bubble-toad', timeSlot: 'day', playerLevel: Math.max(1, p.level - 2),
  });
  let state = battle.beginWorldBattle([player], battle.spawnWildFoe(foe));
  while (state.result === 'choose' && state.turn < 45) {
    const skill = ['resonance', 'signature', 'pulse'].find(key => !battle.worldSkillUnavailable(state, key));
    state = battle.playWorldTurn(state, { skill }).at(-1).state;
  }
  assert.equal(state.result, 'won');
  const reward = battle.applyWorldRewards(p, state.foe);
  assert.equal(state.expGained, reward.expGained);
  assert.equal(p.exp + reward.expGained, reward.pet.exp);
  ok(roster.updateRosterPet(reward.pet));
  assert.equal(pet(id).affection, Math.min(100, (p.affection ?? 0) + 1));
  assert.ok(victories < 550, 'wild progression stalled');
}
while (pet(lead).level < 10) win(lead);
ok(roster.unlockSkillNode(lead, advanced.id, pet(lead).level));
const learnable = slot(lead);
assert.ok(study.pendingPrompts(learnable.book, {
  level: pet(lead).level, unlockedNodes: learnable.tree.unlocked,
}).some(prompt => prompt.skillId === advanced.skillId));
ok(roster.learnPetSkill(lead, advanced.skillId, pet(lead).level));
const loadout = ok(equipment.equipSkill(slot(lead).loadout, 0, advanced.skillId, slot(lead).book.known)).loadout;
ok(roster.setPetLoadout(lead, loadout));
ok(roster.upgradePetSkill(lead, advanced.skillId));
while (pet(lead).level < 16) win(lead);
const first = evoRules.getRulesFor(pet(lead).speciesId).find(rule => rule.origin === 'species');
const before = pet(lead);
ok(roster.evolveRosterPet(lead, first.id, {}));
while (pet(uid).level < stats.MIN_BREED_LEVEL) win(uid);
blocked(() => roster.pairRosterPets(lead, lead));
const pair = ok(roster.pairRosterPets(lead, uid));
assert.deepEqual(pair.egg.parents, [lead, uid]);
blocked(() => roster.pairRosterPets(lead, uid));
roster.recordFieldSteps(stats.EGG_STEPS - 1);
blocked(() => roster.hatchRosterEgg());
reload();
roster.recordFieldSteps(1);
const child = ok(roster.hatchRosterEgg()).pet;
assert.equal(child.speciesId, 'fluff-sparrow');
assert.deepEqual(child.ivs, pair.egg.ivs);
assert.equal(child.shiny, undefined);
assert.equal(roster.getRoster().daycare.totalHatched, 2);
assert.equal(new Set(roster.getRosterPets().map(p => p.uid)).size, 4);
blocked(() => roster.hatchRosterEgg());

const second = 'evo-item-sky-plume';
const eligible = raw();
reload({ ...eligible, inventory: { ...eligible.inventory, 'sky-plume': 0 } });
blocked(() => roster.evolveRosterPet(lead, second, { inventory: eligible.inventory }));
reload(eligible);
ok(roster.evolveRosterPet(lead, second, {}));
blocked(() => roster.evolveRosterPet(lead, second, {}));
reload();
assert.equal(raw().inventory['sky-plume'] ?? 0, 0);
assert.equal(pet(lead).speciesId, 'azure-plume');
assert.deepEqual(pet(lead).ivs, before.ivs);
assert.deepEqual(pet(lead).evs, before.evs);
assert.equal(slot(lead).book.speciesId, pet(lead).speciesId);
assert.equal(slot(lead).loadout.slots[0], advanced.skillId);
assert.equal(slot(lead).upgrades.levels[advanced.skillId], 2);
assert.equal(roster.fieldParty(roster.getRoster())[0].uid, lead);
assert.ok(raw().petDex.entries['azure-plume'].caught);

blocked(() => roster.pairRosterPets(lead, uid));
ok(roster.releaseRosterPet(rare.uid));
assert.equal(roster.getRoster().care?.[rare.uid], undefined);
assert.equal(raw().extension.retained, true);
console.log('PASS companion progression', { levels, victories, evolutions: 3, hatches: 2,
  perfectXP: perfect.expGain, partialXP: partial.expGain, rareRetained: true });
