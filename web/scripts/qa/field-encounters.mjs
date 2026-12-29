// Run with Node 24+ in a single CPU process. No renderer or application build.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';

const src = new URL('../../src/', import.meta.url);
const hook = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) {
      const url = new URL(id, context.parentURL);
      if (!/\.\w+$/.test(url.pathname)) url.pathname += '.ts';
      return { shortCircuit: true, url: url.href };
    }
    return next(id, context);
  },
});
const { EXPANDED_SPECIES } = await import('../../src/world/rpg/petStats.ts');
const {
  ENCOUNTER_REGIONS, FIELD_REGIONS, TIME_SLOTS, SHINY_DENOMINATOR,
  rollEncounter, rollFieldEncounter, fieldEncounterPool, speciesRegion, speciesSlot,
  regionById, availableIn, isShinyEncounter, requiresWater, fieldAffinity,
} = await import('../../src/world/rpg/wildEncounter.ts');
const { encounterSeed } = await import('../../src/world/rpg/sectorRegions.ts');
const { trailSlot, readTrail } = await import('../../src/world/rpg/fieldTrail.ts');
const { ROAMING_SPOTS, WILD_BIOMES } = await import('../../src/world/render/roamingCatalog.ts');
const { randomIVs, seedFromString } = await import('../../src/world/rpg/petIV.ts');
hook.deregister();
const skies = ['clear', 'rain', 'snow', 'storm', 'sunset'];

// Legacy encounters must continue to preserve a save's next roll, even if
// a trail was accepted before the weather field existed.
function legacySignature() {
  const hash = createHash('sha256');
  let count = 0;
  for (const region of ENCOUNTER_REGIONS) {
    for (const timeSlot of TIME_SLOTS) for (const weather of [undefined, ...skies]) {
      for (const playerLevel of new Set([region.requiredLevel - 1, region.requiredLevel, 10])) {
        for (const [i, trackedSpecies] of [undefined, ...region.slots.map(s => s.speciesId)].entries()) {
          const seed = encounterSeed(region.id, '2026-12-29', i + 31 * playerLevel);
          const result = rollEncounter(region.id, seed, {playerLevel, timeSlot, weather, trackedSpecies});
          hash.update(JSON.stringify(result) + '\n');
          count++;
        }
      }
    }
  }
  return { count, hash: hash.digest('hex') };
}

const legacy = legacySignature();
assert.deepEqual(legacy, {
  count: 3648, hash: '24bcf9703e36e61a11789b2f524fb511ba160e6ad6026a8ba137511a3444feb9',
});
const byId = new Map(EXPANDED_SPECIES.map(s => [s.id, s]));
const all = new Set(byId.keys());
const land = new Set(EXPANDED_SPECIES.filter(s => !['fish', 'shark'].includes(s.shape)).map(s => s.id));
const slots = FIELD_REGIONS.flatMap(r => r.slots);
assert.equal(ENCOUNTER_REGIONS.length, 6);
assert.equal(ENCOUNTER_REGIONS.flatMap(r => r.slots).length, 51);
assert.equal(FIELD_REGIONS.length, 9);
assert.equal(EXPANDED_SPECIES.filter(s => s.native).length, 36);
assert.equal(slots.length, 87);
assert.deepEqual(new Set(slots.map(s => s.speciesId)), all);
assert.equal(land.size, 81);
assert.equal(rollFieldEncounter('missing', 0), null);
assert.deepEqual(fieldEncounterPool('missing'), []);
assert.equal(fieldAffinity('missing'), undefined);

const base = { playerLevel: 10, timeSlot: 'day', weather: 'clear', shore: true };
const weights = (id, options) => new Map(fieldEncounterPool(id, options).map(s => [s.speciesId, s.weight]));
const first = FIELD_REGIONS[0].id;
const standard = weights(first, base);
const novice = weights(first, { ...base, playerLevel: 1 });
assert.deepEqual(weights(first, { ...base, trackedSpecies: 'missing' }), standard);
assert.deepEqual(new Set(weights(first, { ...base, shore: undefined }).keys()), land);
assert.deepEqual(rollFieldEncounter(first, -1, { ...base, timeSlot: undefined, now: new Date(2026, 0, 1, 12) }),
  rollFieldEncounter(first, 0xffffffff, base));

for (const region of FIELD_REGIONS) {
  const home = region.id, affinity = fieldAffinity(home);
  const away = FIELD_REGIONS.find(r => r.id !== home).id;
  assert.equal(regionById(home), region);
  assert.ok(affinity.biomes.every(key => WILD_BIOMES[key]));
  for (const timeSlot of TIME_SLOTS) for (const weather of skies) {
    const context = { ...base, playerLevel: 1, timeSlot, weather };
    const pool = fieldEncounterPool(home, context);
    assert.deepEqual(new Set(pool.map(s => s.speciesId)), all);
    assert.ok(pool.every(s => Number.isSafeInteger(s.weight) && s.weight > 0));
    assert.ok(pool.reduce((sum, s) => sum + s.weight, 0) < 2 ** 32);
    const hit = rollFieldEncounter(home, encounterSeed(home, '2026-12-29', 0), context);
    assert.ok(hit && hit.level > 0 && hit.level <= 3);
  }
  for (const slot of region.slots) {
    const id = slot.speciesId, species = byId.get(id);
    assert.equal(speciesRegion(id), home);
    assert.equal(requiresWater(id), !land.has(id));
    if (species.native) {
      assert.equal(species.native.regionId, home);
      assert.deepEqual(species.native.level, [slot.minLevel, slot.maxLevel]);
    }
    const tracked = weights(first, { ...base, trackedSpecies: id });
    assert.equal(tracked.get(id), 4 * standard.get(id));
    tracked.set(id, standard.get(id));
    assert.deepEqual(tracked, standard);
    if (slot.minLevel > 3) assert.ok(novice.get(id) < standard.get(id), id);
    const weight = (regionId, extra = {}) => weights(regionId, { ...base, ...extra }).get(id);
    assert.ok(weight(home) > weight(away), id);
    assert.ok(weight(home, { biome: affinity.biomes[0] }) > weight(home), id);
    if (affinity.time) assert.ok(weight(home, { timeSlot: affinity.time }) > weight(home, { timeSlot: 'dusk' }), id);
    if (affinity.weather) assert.ok(weight(home, { weather: affinity.weather }) > weight(home, { weather: 'storm' }), id);
    const available = [], unavailable = [];
    for (const timeSlot of TIME_SLOTS) for (const weather of skies) {
      const eligible = availableIn(slot, timeSlot, weather);
      (eligible ? available : unavailable).push(weight(home, { timeSlot, weather }));
      const options = { playerLevel: region.requiredLevel, timeSlot, weather, trackedSpecies: id };
      const trail = { speciesId: id, timeSlot, weather, steps: 1 };
      const hit = rollEncounter(home, 123, options);
      assert.equal(trailSlot(id, timeSlot, options.playerLevel, weather)?.speciesId, eligible ? id : undefined);
      assert.deepEqual(readTrail(trail), eligible ? trail : undefined);
      assert.equal(hit?.speciesId, eligible ? id : undefined);
      if (hit) assert.ok(hit.level >= slot.minLevel && hit.level <= slot.maxLevel);
      assert.equal(rollEncounter(away, 123, options), null);
      if (options.playerLevel > 1) assert.equal(rollEncounter(home, 123, { ...options, playerLevel: options.playerLevel - 1 }), null);
    }
    assert.ok(available.length, id);
    if (unavailable.length) assert.ok(Math.min(...available) > Math.max(...unavailable), id);
  }
}

// Compare identical seeds with and without a live trail. Select a moderate-
// probability species from the current catalogue rather than a scripted id.
const totalWeight = [...standard.values()].reduce((a, b) => a + b, 0);
const target = [...standard].find(([, w]) => w / totalWeight >= .025 && w / totalWeight <= .08)?.[0];
assert.ok(target);
let natural = 0, boosted = 0;
for (let i = 0; i < 2048; i++) {
  const seed = encounterSeed(first, '2026-12-29', i);
  natural += Number(rollFieldEncounter(first, seed, base).speciesId === target);
  boosted += Number(rollFieldEncounter(first, seed, { ...base, trackedSpecies: target }).speciesId === target);
}
assert.ok(natural > 0 && boosted > 2 * natural && boosted < 2048);
const share = (pool, rarity) => {
  let allWeight = 0, matching = 0;
  for (const [id, weight] of pool) {
    allWeight += weight;
    if (byId.get(id).rarity === rarity) matching += weight;
  }
  return matching / allWeight;
};
assert.ok(share(novice, 'legendary') > 0);
assert.ok(share(novice, 'legendary') < share(standard, 'legendary'));
assert.ok(share(novice, 'common') > share(standard, 'common'));

// Cycle every actual anchor through every clock and climate. The shore flag
// supplies both physical cases here. Terrain probes belong in roaming-pets.
const expected = new Map();
const observed = new Map();
const days = Array.from({ length: 32 }, (_, i) =>
  new Date(Date.UTC(2027, 0, i + 1)).toISOString().slice(0, 10));
const dry = new Set(), wet = new Set();
let draws = 0, shiny = 0, minimumVariety = Infinity;
for (const anchor of ROAMING_SPOTS) {
  const variety = new Set();
  const { regionId, biome } = anchor;
  for (const [h, timeSlot] of TIME_SLOTS.entries()) for (const [s, weather] of skies.entries()) {
    for (const shore of [false, true]) {
      const options = { playerLevel: 10, timeSlot, weather, biome, shore };
      const pool = fieldEncounterPool(regionId, options);
      const total = pool.reduce((sum, e) => sum + e.weight, 0);
      for (const { speciesId, weight } of pool) {
        const mean = weight / total * (days.length / 2);
        expected.set(speciesId, (expected.get(speciesId) ?? 0) + mean);
      }
      for (let day = Number(shore); day < days.length; day += 2) {
        const seed = encounterSeed(anchor.id, days[day], h * skies.length + s);
        const hit = rollFieldEncounter(regionId, seed, options);
        assert.ok(hit, anchor.id);
        const id = hit.speciesId;
        if (!shore) assert.ok(!requiresWater(id), id);
        const slot = speciesSlot(id);
        assert.ok(hit.level >= slot.minLevel && hit.level <= slot.maxLevel, id);
        assert.equal(hit.seed, seed);
        assert.equal(hit.regionId, regionId);
        assert.equal(hit.timeSlot, timeSlot);
        assert.equal(hit.weather, weather);
        assert.equal(!!hit.shiny, isShinyEncounter(id, seed));
        if (hit.shiny) shiny++;
        if (day < 2) {
          assert.deepEqual(rollFieldEncounter(regionId, seed, options), hit);
          const ivSeed = seedFromString([regionId, id, seed].join('|'));
          assert.deepEqual(hit.ivs, randomIVs(ivSeed, byId.get(id).rarity));
        }
        observed.set(id, (observed.get(id) ?? 0) + 1);
        (shore ? wet : dry).add(id);
        variety.add(id);
        draws++;
      }
    }
  }
  minimumVariety = Math.min(minimumVariety, variety.size);
}

assert.deepEqual(wet, all);
assert.deepEqual(dry, land);
assert.ok(minimumVariety >= 32);
assert.equal(SHINY_DENOMINATOR, 128);
const expectedShiny = draws / SHINY_DENOMINATOR;
assert.ok(Math.abs(shiny - expectedShiny) <= 5 * Math.sqrt(expectedShiny));
for (const [id, mean] of expected) {
  const count = observed.get(id);
  assert.ok(Math.abs(count - mean) <= 6 * Math.sqrt(mean), id + ' observed ' + count + ', expected ' + mean);
}
console.log('field-encounters passed', {
  legacy: legacy.count, regions: FIELD_REGIONS.length, anchors: ROAMING_SPOTS.length,
  draws, shore: wet.size, land: dry.size, minimumVariety, shiny, natural, boosted,
});
