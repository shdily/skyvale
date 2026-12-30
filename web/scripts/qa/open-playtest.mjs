// node --single-threaded --v8-pool-size=1 scripts/qa/open-playtest.mjs
// Load the real mode switch, appSave, game snapshot, RPG gates and encounter
// tables twice in a single process. Only the storage driver lives in memory.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const src = new URL('../../src/', import.meta.url);
const moduleUrl = source => 'data:text/javascript,' + encodeURIComponent(source);
const storage = moduleUrl(`
  export const databases = new Map();
  export const reads = [];
  export function readLegacyJson(key) {
    reads.push(key);
    if (key === 'mtlab.game.v1') return { companions:{ foundation:1 }, cores:17, xp:0 };
  }
  export const readLocalSetting = () => null;
  export const writeLocalSetting = () => {};
  export class SaveService {
    constructor(options) { this.options = options; this.name = options.databaseName; }
    async load() {
      if (!databases.has(this.name)) this.schedule(this.options.readLegacy());
      return structuredClone(databases.get(this.name));
    }
    schedule(value) {
      if (!this.options.validate(value)) throw Error('invalid save');
      databases.set(this.name, structuredClone(value));
    }
    async flush() {}
  }
`);
const memory = await import(storage);
let page = 0;
const hook = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, context);
    if (!/\.(?:[cm]?[jt]sx?|json)$/.test(id)) id += '.ts';
    if (id.endsWith('/app/SaveService.ts')) return { url: storage, shortCircuit: true };
    if (id.endsWith('/travellers.bind.json') && !context.importAttributes?.type) {
      const url = moduleUrl('import entries from ' + JSON.stringify(id) + ' with {type:"json"}; export const {palettes}=entries;');
      return { url, shortCircuit: true };
    }
    if (id.endsWith('.json')) return { ...next(id, context), importAttributes: { type: 'json' } };
    return next(id + '?page=' + page, context);
  },
});

async function boot(preview) {
  ++page;
  const priorReads = memory.reads.length;
  globalThis.location = new URL('https://example.invalid/?playtest=' + Number(preview) + '#/world');
  const mode = await import('@/app/playtest');
  assert.equal(mode.playtest, preview);
  const save = await import('@/app/appSave');
  await save.loadAppSave();
  assert.equal(save.appSave.name, preview ? 'echo-isles-playtest' : 'echo-isles');
  if (preview) assert.equal(memory.reads.length, priorReads, 'Preview must never import legacy saves');
  const game = await import('@/app/gameState');
  const snapshot = game.getGameSnapshot();
  return { preview, save, game, snapshot,
    gyms: await import('@/world/rpg/gymChallenge'),
    travellers: await import('@/world/rpg/trainerBattle'),
    pvp: await import('@/world/rpg/pvpBattle'),
    park: await import('@/world/rpg/petPark'),
    wild: await import('@/world/rpg/wildEncounter'),
    regions: await import('@/world/rpg/sectorRegions'),
    tracks: await import('@/world/rpg/fieldTrail'),
    roster: await import('@/world/state/rosterState'),
  };
}

function gates({ preview, snapshot, gyms, travellers, pvp, park, save }) {
  const initial = structuredClone(save.readSaveRecord('game'));
  const fresh = { ...snapshot, level: 1 };
  assert.equal(gyms.GYMS.length, 8);
  assert.deepEqual(gyms.ownedBadgeList(fresh), []);
  assert.equal(gyms.checkGymPrerequisites('missing', fresh).ok, false);
  const views = gyms.gymProgressViews(fresh);
  assert.equal(views.length, 8);
  for (const { gym, prerequisites, owned, cleared } of views) {
    const expected = preview || gyms.gymBadgeIndex(gym.badge) === 0;
    assert.equal(prerequisites.ok, expected, gym.id);
    assert.equal(prerequisites.ownedBadges, 0);
    assert.ok(!owned && !cleared);
    const result = gyms.beginGymChallenge(gym.id, fresh, { seed: 27 });
    assert.equal(result.ok, expected, gym.id + ' ' + result.reason);
    if (result.ok) assert.ok(result.session.battle.team.length && result.session.battle.foes.length);
  }
  // Formal play still checks the full preceding sequence, even at level cap.
  const last = gyms.GYMS.at(-1);
  assert.equal(gyms.checkGymPrerequisites(last.id, { ...fresh, level: 10 }).ok, preview);
  const badges = Object.fromEntries(gyms.BADGE_ORDER.slice(0, -1).map(id => [id, true]));
  assert.equal(gyms.checkGymPrerequisites(last.id, { ...fresh, gymBadges: badges }).ok, preview);
  assert.equal(gyms.checkGymPrerequisites(last.id, { ...fresh, level: 10, gymBadges: badges }).ok, true);
  assert.ok(travellers.TRAINERS.some(t => t.type !== 'gym'));
  let trainers = 0;
  for (const trainer of travellers.TRAINERS) {
    const open = preview || trainer.type === 'gym';
    assert.equal(travellers.trainerUnlock(trainer, fresh).unlocked, open);
    assert.equal(!!travellers.beginTrainerBattle(trainer.id, fresh), open);
    if (open) trainers++;
  }
  assert.equal(travellers.beginTrainerBattle('missing', fresh), null);
  const prep = pvp.createPrep(fresh);
  assert.ok(pvp.validatePrep(prep, fresh).ok);
  assert.ok(!pvp.validatePrep({ ...prep, banned: prep.selected }, fresh).ok);
  assert.ok(!pvp.validatePrep({ selected: ['unknown'], banned: [] }, fresh).ok);
  assert.equal(park.canVisitPark(park.getParkState()), preview);
  assert.deepEqual(save.readSaveRecord('game'), initial, 'Viewing or opening a challenge wrote progress');
  return { gyms: views.filter(v => v.prerequisites.ok).length, trainers };
}

function wildlife(formal, preview) {
  const { wild, tracks, regions, roster } = preview;
  assert.equal(regions.availableRegions(1).length, 6);
  assert.equal(formal.regions.availableRegions(1).length, 1);
  assert.equal(wild.FIELD_REGIONS.length, 9);
  const unique = new Set();
  let cases = 0, overrides = 0, natural = 0;
  for (const region of wild.FIELD_REGIONS) {
    const base = formal.wild.regionById(region.id);
    assert.equal(region.requiredLevel, 1);
    assert.deepEqual(region, { ...base, requiredLevel: 1 });
    for (const timeSlot of wild.TIME_SLOTS) for (const weather of ['clear','sunset','rain','snow','storm']) {
      const options = { playerLevel: 1, timeSlot, weather };
      const seed = ++natural;
      // Both midair and shoreline populations still respect natural ecology.
      for (const shore of [false, true]) {
        const field = { ...options, shore };
        assert.deepEqual(wild.rollFieldEncounter(region.id, seed, field),
          formal.wild.rollFieldEncounter(region.id, seed, field));
      }
      const encounter = wild.rollEncounter(region.id, seed, options);
      assert.ok(encounter && wild.availableIn(wild.speciesSlot(encounter.speciesId), timeSlot, weather));
      assert.equal(!!formal.wild.rollEncounter(region.id, seed, options), base.requiredLevel === 1);
      for (const slot of region.slots) {
        const id = slot.speciesId;
        unique.add(id);
        const expected = formal.wild.availableIn(slot, timeSlot, weather);
        assert.equal(wild.availableIn(slot, timeSlot, weather), expected);
        assert.equal(!!formal.tracks.trailSlot(id, timeSlot, 1, weather), base.requiredLevel === 1 && expected);
        assert.equal(!!formal.tracks.trailSlot(id, timeSlot, 10, weather), expected);
        assert.ok(tracks.trailSlot(id, timeSlot, 1, weather));
        const tracked = { ...options, trackedSpecies: id };
        const hit = wild.rollEncounter(region.id, ++cases, tracked);
        assert.equal(hit?.speciesId, id);
        assert.equal(hit.timeSlot, timeSlot);
        assert.equal(hit.weather, weather);
        assert.ok(hit.level >= slot.minLevel && hit.level <= slot.maxLevel);
        assert.equal(!!formal.wild.rollEncounter(region.id, cases, { ...tracked, playerLevel: 10 }), expected);
        if (!expected) overrides++;
      }
    }
  }
  assert.equal(unique.size, 87);
  assert.equal(cases, 1740);
  assert.ok(overrides > 0);
  assert.equal(tracks.trailSlot('unknown', 'day', 1, 'clear'), undefined);
  assert.equal(tracks.readTrail({ speciesId: [...unique][0], timeSlot: 'bad' }), undefined);
  assert.equal(wild.rollEncounter('unknown', 1, { trackedSpecies: [...unique][0] }), null);
  // A chosen trail remains real gameplay. Rehydrate the slot, then walk the
  // required steps and consume it once, including out-of-season targets.
  for (const id of unique) {
    const slot = wild.speciesSlot(id);
    const time = wild.TIME_SLOTS.find(t => !wild.availableIn(slot, t, 'storm')) ?? 'day';
    assert.ok(roster.setFieldTrail(id, time, 'storm'));
    assert.equal(roster.getRoster().trail.speciesId, id);
    assert.equal(roster.meetTrackedPet(), null);
    roster.recordFieldSteps(tracks.trailLength(id));
    const hit = roster.meetTrackedPet();
    assert.equal(hit?.speciesId, id);
    assert.equal(hit?.timeSlot, time);
    assert.equal(hit?.weather, 'storm');
    assert.equal(roster.meetTrackedPet(), null);
  }
  return { species: unique.size, cases, overrides, natural };
}

function parkVisit({ park, snapshot, save }) {
  const id = Object.keys(snapshot.companions).find(id => id !== 'foundation');
  assert.ok(id);
  const food = park.FOODS[0].id;
  assert.equal(park.feedPet(id, food).ok, false);
  assert.equal(park.playWithPet('unknown', park.TOYS[0].id).ok, false);
  for (let i = 0; i <= park.FEED_DAILY_LIMIT; i++) {
    assert.ok(park.buyFood(food).ok);
    assert.ok(park.feedPet(id, food).ok);
  }
  for (let i = 0; i <= park.PLAY_DAILY_LIMIT; i++) {
    assert.ok(park.playWithPet(id, park.TOYS[0].id).ok);
    assert.ok(park.restPet(id).ok);
  }
  for (let i = 0; i <= park.CATCH_DAILY_LIMIT; i++) {
    const start = park.startCatchGame(id);
    assert.ok(start.ok);
    assert.equal(park.startCatchGame(id).ok, false);
    assert.equal(park.finishCatchGame([]).ok, false);
    const picks = start.round.throws.map(t => t.lane);
    assert.equal(park.finishCatchGame(picks).hits, picks.length);
    assert.equal(park.finishCatchGame(picks).ok, false);
  }
  const state = park.getParkState();
  assert.equal(state.unlocked, false);
  assert.equal(state.keyHeld, false);
  assert.equal(state.pendingCatch, null);
  assert.deepEqual(state.daily, park.emptyParkState().daily);
  assert.ok(state.pets[id].bond > 0);
  assert.ok(!save.readSaveRecord('game').habitatVisits?.[id]);
}

async function win({ gyms, game }) {
  // Play the last gym before the others. A real timed win grants its own
  // reward once. Entry, retry and duplicate callbacks grant no badges.
  const { gymMatch } = await import('@/world/combat/actionMatches');
  const { ActionEngine } = await import('@/world/combat/actionEngine');
  const gym = gyms.GYMS.at(-1);
  const intro = gyms.beginGymChallenge(gym.id, game.getGameSnapshot(), { seed: 417 });
  assert.ok(intro.ok);
  assert.ok(gyms.recordGymAttempt(intro.session));
  assert.equal(gyms.recordGymAttempt(intro.session), false);
  assert.deepEqual(gyms.ownedBadgeList(game.readGame()), []);
  const session = gyms.confirmGymBattle(intro.session);
  const arena = new ActionEngine({ ...gymMatch(session, gym.name), seed: 417 });
  for (let i = 0; i < 2400 && !arena.result(); i++) {
    const { player, foe } = arena.state;
    const x = foe.x-player.x, z = foe.z-player.z, d = Math.hypot(x, z);
    arena.command({ kind:'move', x: d > 4 ? x : 0, z: d > 4 ? z : 0 });
    if (foe.cast && foe.cast.move.windup-foe.cast.elapsed < .15) arena.command({ kind:'dodge' });
    if (!(d <= 5 && arena.command({ kind:'skill', index:3 })) &&
        !(d <= 4 && arena.command({ kind:'skill', index:1 }))) arena.command({ kind:'skill', index:0 });
    arena.advance(.05);
  }
  const result = arena.result();
  assert.equal(result?.outcome, 'won');
  const finished = { ...session, phase:'victory', battle:{ ...session.battle, result:result.outcome } };
  const reward = gyms.claimGymVictory(finished, result.seconds);
  assert.equal(reward?.badgeGranted, gym.badge);
  assert.equal(reward.coresGained, gym.reward.cores);
  assert.equal(reward.firstClear, true);
  assert.equal(gyms.claimGymVictory(finished, result.seconds), null);
  assert.deepEqual(gyms.ownedBadgeList(game.readGame()), [gym.badge]);
  return { badge: gym.badge, seconds: result.seconds };
}

try {
  const formal = await boot(false);
  assert.equal(formal.snapshot.cores, 17);
  const baseline = structuredClone(memory.databases.get('echo-isles'));
  const adventure = gates(formal);
  assert.equal(formal.park.buyFood(formal.park.FOODS[0].id).ok, false);
  const preview = await boot(true);
  const open = gates(preview);
  const ecology = wildlife(formal, preview);
  parkVisit(preview);
  const result = await win(preview);
  assert.deepEqual(memory.databases.get('echo-isles'), baseline);
  const restored = await boot(true);
  assert.deepEqual(restored.gyms.ownedBadgeList(restored.snapshot), [result.badge]);
  assert.equal(restored.park.getParkState().bestCatch, restored.park.CATCH_THROWS);
  const back = await boot(false);
  assert.deepEqual(gates(back), adventure);
  assert.deepEqual(back.save.readSaveRecord('game'), baseline.game);
  assert.equal(memory.databases.size, 2);
  console.log('PASS open-playtest', { adventure, open, ecology, result, slots: memory.databases.size });
} finally {
  hook.deregister();
  delete globalThis.location;
}
