// Node 24+, CPU only. Run with node --single-threaded scripts/qa/region-species.mjs.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Exercise the shipped adventure rules. Only persistence is in memory, so
// a full JSON round trip leaves real slots untouched.
const src = new URL('../../src/', import.meta.url);
const moduleURL = code => 'data:text/javascript,' + encodeURIComponent(code);
const memory = moduleURL(`
  let state = {};
  export function reset(game = {}) { state = { game: structuredClone(game) }; }
  export function reload() { state = JSON.parse(JSON.stringify(state)); }
  export function readSaveRecord(key) { return structuredClone(state[key]); }
  export function writeSaveRecord(key, value) {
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
const { refreshGameState } = await import('@/app/gameState');
const roster = await import('@/world/state/rosterState');
const stats = await import('@/world/rpg/petStats');
const { getAllRules, getRulesFor } = await import('@/world/rpg/evolutionData');
const { contextFor, performEvolution } = await import('@/world/rpg/evolutionSystem');
const { MODEL_COMPANIONS } = await import('@/world/rpg/modelCompanions');
const breeding = await import('@/world/rpg/petBreeding');
const { BARE_HAND_ID, captureChanceForSpecies, resolveCapture } = await import('@/world/rpg/petCapture');
const { seedFromString } = await import('@/world/rpg/petIV');
const { prepareRosterFighter } = await import('@/world/rpg/rosterFighter');
const battle = await import('@/world/combat/worldBattle');
const { readDexState, dexProgress } = await import('@/world/rpg/petDex');
const { default: expanded } = await import('@/world/rpg/petSpeciesExpanded.json');
const { default: atlas } = await import('@/world/rpg/newRegions.json');
hook.deregister();

// The first 13 numbers belong to travel companions. The next 51 form the
// stable save and portrait mapping. New entries follow the three atlas lists.
const original = `fluff-sparrow gale-falcon azure-plume mist-fox cloud-fox nine-mists
bolt-swallow thunder-swallow violet-falcon chime-bud lily-sprite vale-wind
sand-gull whirl-gull storm-plume mist-butterfly prism-butterfly dream-moth
bubble-toad wave-toad abyss-toad scale-fry brocade-carp dragon-carp
jelly-mini mirage-jelly lantern-abyss shell-pebble pearl-shell tide-tyrant
mist-shark wave-shark tide-shark dew-snail fog-snail veil-snail
pebble-dumpling bulwark-tortoise titan-rock glint-mouse radi-mouse prism-beast
ember-loam molten-core magma-titan moss-golem moss-idol mountain-warden
sand-crab iron-claw reef-tyrant`.split(/\s+/);
const regional = atlas.regions.flatMap(region => region.pets);
const catalog = stats.EXPANDED_SPECIES;
const ids = [...original, ...regional.map(pet => pet.id)];
assert.equal(regional.length, 36);
assert.deepEqual(Object.keys(expanded.species), ids);
assert.equal(new Set([...MODEL_COMPANIONS.map(pet => pet.id), ...ids]).size, 100);
assert.deepEqual(catalog.map(pet => pet.id), ids);
assert.deepEqual(catalog.map(pet => pet.dex), ids.map((_, index) => index + 14));

// Four native stats become six combat stats. Native spd denotes speed.
// A single native attack or defence unit contributes ten points shared
// between physical and special stats. Shells and claws lean physical,
// spirits lean special. Distribute rounding remainders to the largest shares.
// Preserve strength order in each native tier. The two middle native tiers
// occupy separate bands within the old rare tier (300–422).
function sixStats(source, form, catalog) {
  const scale = ({hp, atk, def, spd}) => hp + 10*(atk+def) + 5*spd;
  const bounds = {
    common:[270,300], uncommon:[330,370], rare:[380,422], epic:[460,534], legendary:[538,560],
  };
  const {hp, atk, def, spd} = source.baseStats;
  const rank = catalog.filter(entry=>entry.rarity===source.rarity).map(entry=>scale(entry.baseStats));
  const [floor, ceiling] = bounds[source.rarity];
  const span = Math.max(1, Math.max(...rank) - Math.min(...rank));
  const target = floor + Math.round((scale(source.baseStats) - Math.min(...rank)) * (ceiling - floor) / span);
  const physical = [
    'bear','beetle','scorpion','hedgehog','golem','giant','jackal','eagle','lynx','leopard','serpent',
    'sphinx','turtle','tortoise'];
  const magical = ['moth','dryad','wisp','firefly','bee','wraith','owl','monarch','spider'];
  const bias = physical.includes(form) ? 1 : magical.includes(form) ? -1 : 0;
  const profile = [hp, (5 + bias)*atk, (5 + bias/2)*def, (5 - bias)*atk, (5 - bias/2)*def, 5*spd];
  const shares = profile.map(value=>value * target / scale(source.baseStats));
  const stats = shares.map(value=>Math.floor(value));
  const owed = target - stats.reduce((sum, value)=>sum + value, 0);
  const order = shares.map((value, i)=>({i, part:value - stats[i]})).sort((a,b)=>b.part-a.part);
  for (let i = 0; i < owed; i++) stats[order[i].i] += 1;
  return Object.fromEntries(['hp','atk','def','spa','spd','spe'].map((key, i)=>[key, stats[i]]));
}

const counters = { captured: 0, released: 0, battles: 0, evolutions: 0, eggs: 0 };
const read = () => save.readSaveRecord('game');
function reload() { save.reload(); refreshGameState(); }
function checkEntry(source, region, def) {
  const native = def.native;
  assert.equal(def.name, source.name);
  assert.equal(def.desc, source.desc);
  assert.equal(native.regionId, region.id);
  for (const key of ['element', 'rarity', 'level', 'baseStats', 'catchRate']) {
    assert.deepEqual(native[key], source[key], def.id + ' ' + key);
  }
  assert.equal(def.element, ({ 草: '风', 虫: '风', 岩石: '岩', 地面: '岩', 冰: '潮' })[source.element]);
  assert.equal(def.rarity, source.rarity === 'uncommon' ? 'rare' : source.rarity);
  assert.equal(def.catchRate, Math.round(255 * source.catchRate));
  assert.deepEqual(def.stats, sixStats(source, native.form, regional));
  assert.ok(region.scenes.some(scene => def.habitat === region.name + ' · ' + scene.name));
  assert.ok(native.form && def.role && def.shape && def.eggGroup && def.height > 0 && def.weight > 0);
  assert.match(def.accent, /^#[\da-f]{6}$/i);
  if (def.id === 'dune-serpent') assert.equal(native.lengthM, 20);
  const moves = stats.movesOf(def.id);
  assert.deepEqual(moves.map(move => move.id), [...def.moves, def.signature]);
  assert.equal(new Set(moves.map(move => move.id)).size, moves.length);
  assert.ok(moves.every(move => move.element === def.element && move.uses > 0));
  assert.ok(moves.some(move => move.power > 0));
  assert.equal(def.evolvesTo, source.evolvesTo?.into ?? null);
  assert.equal(def.evolveLevel, source.evolvesTo?.at ?? null);
  assert.ok(stats.speciesChain(def.id).includes(def.id));
  const pet = breeding.newPet(def.id, def.dex, { level: 18 });
  const other = breeding.newPet(def.id, def.dex + 7, { level: 18 });
  const pairing = breeding.createEgg(pet, other, def.dex);
  assert.equal(pairing.ok, def.rarity !== 'legendary');
  if (pairing.ok) {
    assert.equal(pairing.egg.speciesId, stats.baseOf(def.id));
    counters.eggs++;
  }
  if (!source.evolvesTo) return;
  const rule = getRulesFor(def.id).find(item => item.origin === 'species');
  assert.equal(rule.to, source.evolvesTo.into);
  const tooYoung = breeding.newPet(def.id, def.dex, { level: def.evolveLevel - 1 });
  assert.equal(performEvolution(tooYoung, rule.id, contextFor(tooYoung)).ok, false);
  const ready = breeding.newPet(def.id, def.dex, { level: def.evolveLevel });
  const result = performEvolution(ready, rule.id, contextFor(ready));
  assert.ok(result.ok, result.message);
  assert.equal(result.pet.uid, ready.uid);
  assert.equal(result.pet.speciesId, source.evolvesTo.into);
  assert.ok(stats.statsTotal(stats.expandedSpeciesById(rule.to).stats) > stats.statsTotal(def.stats));
  counters.evolutions++;
}
for (const region of atlas.regions) {
  for (const source of region.pets) checkEntry(source, region, stats.expandedSpeciesById(source.id));
}
assert.equal(getAllRules().filter(rule => rule.origin === 'species').length, 48);

// Region odds and placement are covered separately. Here we enter with one
// encounter per species and exercise capture odds, storage, skill books,
// battles and dex persistence across a full box and subsequent releases.
save.reset({ petDex: { v: 1, claimed: ['first-catch'], entries: {} } });
reload();
for (const def of catalog) {
  const level = def.native?.level[0] ?? 8;
  const seed = seedFromString('regional/' + def.id);
  const encounter = { speciesId: def.id, seed, level, shiny: def.dex === 100 };
  const chance = captureChanceForSpecies(def.id, { hp: 1, maxHp: 1, level, itemId: BARE_HAND_ID });
  assert.ok(chance >= .02 && chance <= .95);
  let caught = false;
  for (let n = 0; n < 1024 && !caught; n++) {
    caught = resolveCapture(chance, seedFromString(seed + '/' + n), { level, rarity: def.rarity }).caught;
  }
  assert.ok(caught, def.id);
  const box = roster.getRoster().instances;
  if (box.length === roster.ROSTER_BOX_CAP) {
    const before = read();
    assert.equal(roster.captureWildPet(encounter, BARE_HAND_ID).ok, false);
    assert.deepEqual(read(), before);
    assert.ok(roster.releaseRosterPet(box[0].uid).ok);
    counters.released++;
  }
  const result = roster.captureWildPet(encounter, BARE_HAND_ID);
  assert.ok(result.ok, result.reason);
  assert.equal(result.pet.speciesId, def.id);
  assert.ok(roster.getPetSkills(result.pet.uid).book.known.length);
  counters.captured++;
  if (!def.native) continue;
  const fighter = prepareRosterFighter(result.pet);
  const foe = battle.spawnWildFoe({ ...encounter, ivs: result.pet.ivs });
  assert.equal(fighter.speciesId, def.id);
  assert.equal(fighter.signature, def.signature);
  assert.equal(foe.name, def.name);
  const state = battle.beginWorldBattle([fighter], foe);
  const beats = battle.playWorldTurn(state, { skill: 'signature' });
  assert.ok(beats.some(beat => beat.skill === 'signature'), def.id);
  assert.ok(beats.every(beat => Number.isFinite(beat.state.foe.hp) && Number.isFinite(beat.state.team[0].hp)));
  counters.battles++;
}
reload();
const game = read();
const dex = readDexState(game.petDex, game.roster);
const progress = dexProgress(dex);
assert.deepEqual([progress.seen, progress.caught, progress.total, progress.percent], [87, 87, 87, 100]);
assert.ok(dex.claimed.includes('first-catch'));
const pets = roster.getRoster().instances;
assert.ok(pets.some(pet => pet.speciesId === 'frost-monarch' && pet.shiny));
assert.equal(new Set(pets.map(pet => pet.uid)).size, pets.length);
assert.deepEqual(counters, {
  captured: 87, released: Math.max(0, 87 - roster.ROSTER_BOX_CAP), battles: 36, evolutions: 14, eggs: 33,
});
console.log('Region species passed', counters);
