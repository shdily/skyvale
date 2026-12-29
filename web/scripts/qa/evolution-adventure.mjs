// Node 24+, CPU only. Run with node --single-threaded scripts/qa/evolution-adventure.mjs.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Exercise the shipped adventure rules. Only persistence is in memory, so
// interrupted writes and a full JSON save round trip leave real slots untouched.
const src = new URL('../../src/', import.meta.url);
const moduleURL = code => 'data:text/javascript,' + encodeURIComponent(code);
const memory = moduleURL(`
  let state = {}, reject = false;
  export function reset(game) { state = { game: structuredClone(game) }; }
  export function reload() { state = JSON.parse(JSON.stringify(state)); }
  export function interrupt(value) { reject = value; }
  export function readSaveRecord(key) { return structuredClone(state[key]); }
  export function writeSaveRecord(key, value) {
    if (reject) throw Error('Interrupted save');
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
const { getRuleById, getAllRules } = await import('@/world/rpg/evolutionData');
const { contextFor, evaluatePetEvolution } = await import('@/world/rpg/evolutionSystem');
const { adventureEvolutionContext, requestExchange } = await import('@/world/rpg/evolutionAdventure');
const { newPet } = await import('@/world/rpg/petBreeding');
const flow = await import('@/world/rpg/evolutionFlow');
const { CITY_STOPS } = await import('@/world/graph/cityGuide');
const { islandByChapterId } = await import('@/world/graph/worldContent');
const { citizenAt } = await import('@/world/render/citizens');
hook.deregister();

const read = () => save.readSaveRecord('game');
function refresh() {
  save.reload();
  refreshGameState();
}
function setup(rule, stock = 1, level = 6) {
  const condition = rule.conditions[0];
  const item = condition.itemId;
  save.reset({ inventory: item ? { [item]: stock } : {} });
  refreshGameState();
  const pet = { ...newPet(rule.from, 17, { level }), uid: 'original', affection: 90, shiny: true };
  assert.ok(roster.addRosterPet(pet).ok);
  refresh();
  return roster.getRosterPet(pet.uid);
}
function siteAt(x, z, sectorId) {
  return { x, z, sectorId, nearDyer: citizenAt(x, z) === CITY_STOPS.loom.npc };
}
const loom = CITY_STOPS.loom;
const dyer = siteAt(loom.x, loom.z, loom.sectorId);
const deer = islandByChapterId('2.7');
const forest = siteAt(deer.position[0], deer.position[2], deer.sectorId);
const trade = getRuleById('evo-trade-jelly-mini');
const night = getRuleById('evo-time-night-fox');
const grove = getRuleById('evo-location-moss-golem');
const day = { time: 'day', site: undefined };
const atLoom = { time: 'day', site: dyer };
function preview(pet, rule, { time, site, exchange }, now) {
  const ctx = contextFor(pet, {
    inventory: getGameSnapshot().inventory, now,
    ...adventureEvolutionContext(time, site, pet.uid, exchange),
  });
  return evaluatePetEvolution(pet, ctx).branches.find(branch => branch.rule.id === rule.id);
}
function submit(pet, rule, { time, site, exchange }) {
  const ctx = adventureEvolutionContext(time, site, pet.uid, exchange, rule.id);
  return roster.evolveRosterPet(pet.uid, rule.id, ctx);
}
function blocked(pet, rule, visit) {
  const before = read();
  assert.equal(preview(pet, rule, visit).ready, false);
  assert.equal(submit(pet, rule, visit).ok, false);
  assert.deepEqual(read(), before, 'blocked progression must not write rewards');
}

assert.equal(loom.service, 'evolution');
assert.equal(dyer.nearDyer, true);
assert.equal(deer.stationName, '白鹿跃台');
assert.equal(getGameSnapshot().legacyLearningPath, false);
const stone = setup(grove);
for (const site of [undefined, dyer, { ...forest, sectorId: 'sector-start' },
  siteAt(338.01, 96, 'sector-arch'), siteAt(NaN, 96, 'sector-arch')]) {
  blocked(stone, grove, { ...day, site });
}
assert.ok(preview(stone, grove, { ...day, site: siteAt(338, 96, 'sector-arch') }).ready);
assert.ok(preview(stone, grove, { ...day, site: forest }).ready);

const fox = setup(night);
for (const time of ['dawn', 'day', 'dusk']) {
  assert.equal(preview(fox, night, { time }, new Date(2026, 0, 1, 22)).ready, false);
  blocked(fox, night, { time });
}
assert.ok(preview(fox, night, { time: 'night' }, new Date(2026, 0, 1, 12)).ready);

const noToken = setup(trade, 0);
assert.equal(requestExchange(dyer, noToken, trade, getGameSnapshot().inventory), undefined);
blocked(noToken, trade, atLoom);
const jelly = setup(trade);
for (const site of [undefined, siteAt(loom.x + 5, loom.z, loom.sectorId), forest,
  { ...dyer, sectorId: 'sector-deep' }]) {
  assert.equal(requestExchange(site, jelly, trade, getGameSnapshot().inventory), undefined);
}
blocked(jelly, trade, atLoom);
const agreement = requestExchange(dyer, jelly, trade, getGameSnapshot().inventory);
assert.ok(agreement);
blocked(jelly, trade, { ...atLoom, exchange: { ...agreement, petUid: 'different' } });
blocked(jelly, trade, { ...day, exchange: agreement });
const agreed = { ...atLoom, exchange: agreement };
assert.ok(preview(jelly, trade, agreed).ready);
assert.equal(submit(jelly, trade, { ...agreed, exchange: { ...agreement, ruleId: grove.id } }).ok, false);

const levelRoute = getAllRules().find(rule => rule.from === trade.from && rule.origin === 'species');
const beforeOffer = read();
const offer = flow.offerEvolution(flow.idleFlow(), jelly.uid, trade.id, [levelRoute.id, trade.id], 0);
const confirm = flow.confirmOffer(offer, 1);
assert.equal(flow.cancelFlow(confirm, 2).phase, 'cancelled');
const started = flow.beginAnimation(confirm, 2);
assert.equal(flow.advanceAnimation(started, 2 + flow.EVOLUTION_ANIMATION_TOTAL_MS - 1).phase, 'animating');
refresh();
assert.deepEqual(read(), beforeOffer, 'a cancelled or interrupted exchange is free');
blocked(jelly, trade, atLoom);

// A second real evolution may have spent the last token during the animation.
const otherRule = getRuleById('evo-item-sea-tear');
const other = { ...newPet(otherRule.from, 7), uid: 'other' };
assert.ok(roster.addRosterPet(other).ok);
assert.ok(submit(other, otherRule, day).ok);
refresh();
blocked(jelly, trade, agreed);
assert.equal(roster.getRosterPet(jelly.uid).speciesId, trade.from);

// Switching back to the ordinary level route consumes no exchange material.
const mature = setup(trade, 1, levelRoute.conditions[0].minLevel);
assert.equal(flow.chooseBranch(confirm, levelRoute.id).ruleId, levelRoute.id);
assert.ok(submit(mature, levelRoute, day).ok);
refresh();
assert.equal(getGameSnapshot().inventory['sea-tear'], 1);
assert.equal(roster.getRosterPet(mature.uid).speciesId, levelRoute.to);

let count = 0, items = 0, bonus = 0;
for (const rule of getAllRules()) {
  const condition = rule.conditions[0];
  const pet = setup(rule, 2, condition.minLevel ?? 6);
  const exchange = requestExchange(dyer, pet, rule, getGameSnapshot().inventory);
  const visit = condition.kind === 'trade' ? { ...atLoom, exchange }
    : condition.kind === 'location' ? { ...day, site: forest }
    : condition.kind === 'time' ? { time: 'night' } : day;
  assert.ok(preview(pet, rule, visit).ready, rule.id);
  const pending = flow.confirmOffer(flow.offerEvolution(flow.idleFlow(), pet.uid, rule.id, [rule.id], 0), 1);
  const done = flow.advanceAnimation(flow.beginAnimation(pending, 2), 2 + flow.EVOLUTION_ANIMATION_TOTAL_MS);
  assert.equal(done.phase, 'complete');
  const before = read();
  save.interrupt(true);
  assert.throws(() => submit(pet, rule, visit), /Interrupted save/);
  save.interrupt(false);
  refresh();
  assert.deepEqual(read(), before);
  const outcome = submit(pet, rule, visit);
  assert.ok(outcome.ok, rule.id + ' ' + outcome.message);
  refresh();
  const evolved = roster.getRosterPet(pet.uid);
  assert.equal(evolved.uid, pet.uid);
  assert.equal(evolved.speciesId, rule.to);
  assert.equal(evolved.shiny, true);
  assert.equal(evolved.exp, pet.exp + (rule.reward?.expBonus ?? 0));
  assert.equal(roster.getRoster().instances.length, 1);
  assert.equal(roster.getRoster().evolution.totalEvolved, 1);
  assert.ok(read().petDex.entries[rule.to].caught);
  assert.equal(roster.getPetSkills(pet.uid).book.speciesId, rule.to);
  assert.equal(roster.getPetSkills(pet.uid).tree.speciesId, rule.to);
  if (condition.itemId) {
    assert.equal(getGameSnapshot().inventory[condition.itemId], 2 - condition.count);
    assert.deepEqual(outcome.consumed, [{ itemId: condition.itemId, count: condition.count }]);
    items += condition.count;
  } else assert.deepEqual(outcome.consumed, []);
  const settled = read();
  assert.equal(submit(pet, rule, visit).ok, false);
  assert.deepEqual(read(), settled, 'no duplicate settlement');
  count++;
  bonus += outcome.expBonus;
}
const testedRules=getAllRules();
assert.equal(new Set(testedRules.map(rule=>rule.id)).size, count);
assert.equal(testedRules.filter(rule=>rule.origin==='species').length,48);
assert.equal(testedRules.filter(rule=>rule.origin==='extra').length,7);
assert.deepEqual([count, items, bonus], [55, 4, 390]);
console.log('Adventure evolution passed', { count, items, bonus, dyer, forest });
