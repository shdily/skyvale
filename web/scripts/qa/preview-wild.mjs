// node --single-threaded --v8-pool-size=1 scripts/qa/preview-wild.mjs
// The real mode switch, roster, save namespace and battle adapter run in memory.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const src = new URL('../../src/', import.meta.url);
const data = text => 'data:text/javascript,' + encodeURIComponent(text);
const driver = data(`
  export const slots = new Map();
  export let writes = 0;
  export const readLegacyJson = () => undefined;
  export const readLocalSetting = () => null;
  export const writeLocalSetting = () => {};
  export class SaveService {
    constructor(options) { this.options = options; this.name = options.databaseName; }
    async load() { return structuredClone(slots.get(this.name) ?? this.options.createDefault()); }
    schedule(value) {
      if (!this.options.validate(value)) throw Error('Invalid save');
      slots.set(this.name, structuredClone(value));
      ++writes;
    }
    async flush() {}
  }
`);
const memory = await import(driver);
let turn = 0;
const hook = registerHooks({ resolve(id, context, next) {
  if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
  if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
  if (!id.startsWith(src.href)) return next(id, context);
  if (!/\.(?:[cm]?[jt]sx?|json)$/.test(id)) id += '.ts';
  if (id.endsWith('/app/SaveService.ts')) return { url: driver, shortCircuit: true };
  if (id.endsWith('/travellers.bind.json') && !context.importAttributes?.type) {
    return { url: data('import entries from ' + JSON.stringify(id) + ' with {type:"json"}; export const {palettes}=entries;'), shortCircuit:true };
  }
  if (id.endsWith('.json')) return { ...next(id, context), importAttributes: { type: 'json' } };
  return next(id + '?turn=' + turn, context);
} });

async function boot(preview) {
  ++turn;
  globalThis.location = new URL('https://example.invalid/?playtest=' + Number(preview) + '#/world');
  const save = await import('@/app/appSave');
  await save.loadAppSave();
  assert.equal(save.appSave.name, preview ? 'echo-isles-playtest' : 'echo-isles');
  const game = await import('@/app/gameState');
  const state = await import('@/world/state/rosterState');
  return { save, game, state, read: () => save.readSaveRecord('game') };
}

function success(outcome) {
  assert.ok(outcome.ok, outcome.reason ?? outcome.message);
  return outcome.pet;
}

function silent(fn) {
  const n = memory.writes;
  const value = fn();
  assert.equal(memory.writes, n, 'Rejected or redundant selection must not write');
  return value;
}

try {
  const formal = await boot(false);
  const formalGame = { ...formal.game.readGame(), cores: 73, xp: 172 };
  formal.save.writeSaveRecord('game', formalGame);
  const baseline = structuredClone(memory.slots.get('echo-isles'));
  const { EXPANDED_SPECIES } = await import('@/world/rpg/petStats');
  const ids = EXPANDED_SPECIES.map(species => species.id);
  assert.equal(new Set(ids).size, 87);
  for (const id of ids) assert.equal(silent(() => formal.state.previewWildPet(id)).ok, false);
  const { game, state, save, read } = await boot(true);
  const { newPet } = await import('@/world/rpg/petBreeding');
  const { prepareRosterFighter } = await import('@/world/rpg/rosterFighter');
  const { emptyDexState, markCaught } = await import('@/world/rpg/petDex');
  const { getRoster, readRoster, rosterBoxCount, previewWildPet, fieldParty, ROSTER_BOX_CAP } = state;
  for (const id of ['', 'invalid', 'constructor', '__proto__']) {
    assert.equal(silent(() => previewWildPet(id)).ok, false);
  }

  // An earlier capture was released. Its best IV is still historical evidence,
  // even if the preview version has stronger traits and is on the current team.
  const dex = markCaught(emptyDexState(), ids[0], { level: 2, ivTotal: 12 }, 123).state;
  const start = { ...game.readGame(), petDex: dex, xp: 117, cores: 9, roster: state.emptyRoster() };
  save.writeSaveRecord('game', start);
  game.refreshGameState();
  const previewIds = new Set();
  for (const id of ids) {
    const created = success(previewWildPet(id));
    assert.equal(created.source, 'gift');
    assert.equal(created.speciesId, id);
    assert.equal(success(silent(() => previewWildPet(id))).uid, created.uid);
    previewIds.add(created.uid);
    const roster = readRoster(game.getGameSnapshot().roster);
    const [pet] = fieldParty(roster);
    assert.equal(pet.uid, created.uid);
    assert.equal(rosterBoxCount(roster), 0);
    assert.equal(roster.instances.length, previewIds.size);
    const { loadout, book, upgrades } = state.getPetSkills(pet.uid, roster);
    const fighter = prepareRosterFighter(pet, loadout, book, upgrades);
    assert.equal(fighter.id, created.uid);
    assert.equal(fighter.speciesId, id);
    assert.ok(fighter.hp > 0 && fighter.speed > 0);
  }
  assert.equal(previewIds.size, 87);
  assert.equal(read().roster.instances.length, 0);
  assert.equal(read().roster.previewInstances.length, 87);
  assert.deepEqual(game.getGameSnapshot().petDex, dex);
  const withoutRoster = ({ roster, ...rest }) => rest;
  assert.deepEqual(withoutRoster(read()), withoutRoster(start));
  const [first, second] = [...previewIds];
  success(state.arrangeRosterParty([first, second]));
  success(state.careForRosterPet(first, 'head-pat'));
  assert.equal(state.getRosterPet(first).affection, 2);
  const renamed = { ...state.getRosterPet(first), nickname: '试飞', level: 21, shiny: true };
  success(state.updateRosterPet(renamed));
  assert.deepEqual(success(silent(() => previewWildPet(ids[0]))), renamed);
  const saved = getRoster();
  assert.deepEqual(readRoster(saved), saved, 'Decoded roster must be idempotent');
  const reloaded = await boot(true);
  assert.deepEqual(reloaded.state.getRoster(), saved);
  assert.deepEqual(reloaded.game.getGameSnapshot().petDex, dex);
  assert.deepEqual(reloaded.state.fieldParty(saved).map(p => p.uid), [first, second]);
  assert.ok(reloaded.state.releaseRosterPet(first).ok);
  assert.equal(reloaded.read().roster.released, 0);
  assert.equal(reloaded.state.getRosterPet(first), undefined);
  assert.equal(reloaded.read().roster.skills[first], undefined);
  assert.notEqual(success(reloaded.state.previewWildPet(ids[0])).uid, first);

  // Saturated old box with duplicate species, full party and high-value
  // individuals. Never evict these animals or consume stock to try another one.
  const legacy = state.emptyRoster();
  assert.equal(ROSTER_BOX_CAP, 60);
  legacy.instances = Array.from({ length: ROSTER_BOX_CAP }, (_, i) => ({
    ...newPet(ids[0], 184 + i, { level: i%20 + 3, shiny: i === 0, nickname: '旧友' + i }),
    uid: 'pet-' + i.toString(36),
  }));
  legacy.party = legacy.instances.slice(0, 6).map(p => p.uid);
  legacy.seq = 0;
  legacy.encounterSeq = 173;
  legacy.released = 11;
  save.writeSaveRecord('game', { ...start, roster: legacy });
  game.refreshGameState();
  // Reading a migrated, full box restores historic IV records from its
  // real captures. Compare against that normalised save, before any loans.
  const beforeLoans = { ...withoutRoster(read()), petDex: game.getGameSnapshot().petDex };
  const oldPets = getRoster().instances;
  assert.equal(success(silent(() => previewWildPet(ids[0]))).uid, legacy.party[0]);
  for (const id of ids.slice(1)) {
    const guest = success(previewWildPet(id));
    const roster = getRoster();
    assert.equal(rosterBoxCount(roster), ROSTER_BOX_CAP);
    assert.equal(roster.party[0], guest.uid);
    assert.equal(roster.party.length, 6);
    assert.equal(new Set(roster.party).size, 6);
    if (id === ids[1]) assert.deepEqual(roster.party.slice(1), legacy.party.slice(0, 5));
  }
  assert.deepEqual(read().roster.instances, oldPets);
  assert.deepEqual(withoutRoster(read()), beforeLoans);
  assert.equal(read().roster.encounterSeq, 173);
  assert.equal(read().roster.released, 11);
  assert.equal(new Set(getRoster().instances.map(p => p.uid)).size, 146);
  const catchData = { speciesId:ids[1], seed:71, level:7, regionId:'qinglan-meadow', timeSlot:'day' };
  assert.equal(silent(() => state.captureWildPet(catchData)).ok, false);
  const regular = getRoster().instances[0];
  success(state.releaseRosterPet(regular.uid));
  assert.equal(rosterBoxCount(getRoster()), 59);
  const caught = success(state.captureWildPet(catchData));
  assert.equal(rosterBoxCount(getRoster()), 60);
  assert.equal(read().petDex.entries[ids[1]].captures, 1);
  assert.ok(read().roster.instances.some(p => p.uid === caught.uid));
  assert.equal(read().roster.previewInstances.length, 86);
  const final = await boot(true);
  assert.deepEqual(final.state.getRoster(), getRoster());
  const back = await boot(false);
  assert.deepEqual(memory.slots.get('echo-isles'), baseline);
  assert.deepEqual(back.read(), baseline.game);
  assert.equal(back.state.getRoster().instances.length, 0);
  assert.equal(back.state.readRoster(read().roster).instances.length, 60);
  assert.equal(silent(() => back.state.previewWildPet(ids[0])).ok, false);
  console.log('PASS preview-wild', { species:previewIds.size, original:oldPets.length,
    extra:read().roster.previewInstances.length, captures:1, slots:memory.slots.size });
} finally {
  hook.deregister();
  delete globalThis.location;
}
