// From web/: node --single-threaded scripts/qa/supply-loop.mjs
// Exercise the same production-save, roster, craft and combat paths as WorldPage.
// Storage remains in memory. The two entry panels use static markup only.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(src.href)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, ctx);
    if (!/\.(ts|tsx|json|css)$/.test(id)) {
      id += ['.ts', '.tsx', '/index.ts'].find(ext => existsSync(new URL(id + ext))) ?? '.ts';
    }
    return { url: id, format: 'module', importAttributes: {}, shortCircuit: true };
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href)) return next(url, ctx);
    const raw = readFileSync(new URL(url), 'utf8').replaceAll('import.meta.env', '({DEV:false,MODE:"production"})');
    const source = url.endsWith('.css') ? ''
      : url.endsWith('.json') ? 'const data=' + raw + ';export default data;export const {palettes}=data;'
      : url.endsWith('.tsx') ? ts.transpileModule(raw, { compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX,
      } }).outputText
      : stripTypeScriptTypes(raw, { mode: 'transform', sourceUrl: url });
    return { source, format: 'module', shortCircuit: true };
  },
});
const load = id => import(new URL(id + '.ts', src).href);
const realNow = Date.now;
Date.now = () => Date.parse('2028-02-28T15:59:59Z');
let service;
try {
  const save = await load('app/appSave');
  const game = await load('app/gameState');
  const { buyItem, listShop, listSellable, sellItem, useItemInBattle } = await load('world/state/inventory');
  const { itemById, countItem, listItems } = await load('world/state/items');
  const { craftItem, getWorkshop } = await load('world/state/workshop');
  const { readTradeLedger } = await load('world/state/tradeLedger');
  const rs = await load('world/state/rosterState');
  const { EXPANDED_SPECIES, STAT_KEYS, expToLevel } = await load('world/rpg/petStats');
  const { newPet } = await load('world/rpg/petBreeding');
  const { getRulesFor } = await load('world/rpg/evolutionData');
  const { prepareRosterFighter } = await load('world/rpg/rosterFighter');
  const { spawnWildFoe, beginWorldBattle, applyWorldRewards } = await load('world/combat/worldBattle');
  const { beginBattle } = await load('world/combat/petBattle');
  const { WORLD_ENEMIES } = await load('world/rpg/rpgContent');
  const { wildMatch, fieldMatch } = await load('world/combat/actionMatches');
  const { ActionEngine } = await load('world/combat/actionEngine');
  const { medicineGate, medicineChoice, boostScale } = await load('world/combat/battleItems');
  const { captureChanceForSpecies, resolveCapture, beginCaptureFlow,
    advanceCaptureFlow, captureOutcomeFrom } = await load('world/rpg/petCapture');
  const { WildEncounterPanel, captureInputLocked } = await import('@/world/ui/WildEncounterPanel');
  const { PetTrainingPanel } = await import('@/world/ui/PetTrainingPanel');

  service = save.appSave;
  const storage = new Map();
  service.transact = async writes => service.readAndWrite({
    put: slot => storage.set(slot.key, structuredClone(slot)),
    delete: key => storage.delete(key),
  }, [...storage.values()], writes);
  await save.loadAppSave();
  const raw = () => save.readSaveRecord('game');
  const bag = () => game.getGameSnapshot().inventory;
  const held = id => countItem(bag(), id);
  const pet = uid => rs.getRosterPets().find(p => p.uid === uid);
  const offer = (target, id, stat) => rs.previewTrainingSupply(target, bag(), id, stat);
  async function reload() {
    const expected = JSON.parse(JSON.stringify(raw()));
    await service.flush();
    await save.loadAppSave();
    game.refreshGameState();
    assert.deepEqual(raw(), expected);
    assert.deepEqual(storage.get('main').envelope.payload.game, expected);
  }
  function reject(action) {
    const before = structuredClone(raw());
    assert.equal(action().ok, false);
    assert.deepEqual(raw(), before);
  }

  // One established workshop, an empty backpack and no wild companions.
  const initial = game.readGame();
  let balance = 5000;
  save.writeSaveRecord('game', { ...initial, inventory: {}, cores: balance,
    trade: { ...readTradeLedger(), reputation: 18 }, extension: { keep: true } });
  game.refreshGameState();
  const prices = new Map();
  for (const { shop, listings } of listShop()) {
    for (const { item, price } of listings) {
      prices.set(item.id, price);
      const count = item.type === 'material' ? 30 : 2;
      assert.ok(buyItem(shop.id, item.id, count, 0).ok, item.id);
      balance -= count * price;
      assert.equal(raw().cores, balance);
      assert.equal(held(item.id), count);
    }
  }
  assert.equal(prices.size, 25);
  const recipes = getWorkshop().recipes;
  const ingredients = new Set();
  for (const recipe of recipes) {
    const old = held(recipe.itemId);
    const amounts = recipe.needs.map(n => held(n.itemId));
    const value = recipe.needs.reduce((cost, n) => cost + prices.get(n.itemId) * n.count, recipe.fee);
    assert.ok(value < prices.get(recipe.itemId) && value > Math.floor(prices.get(recipe.itemId) / 2), recipe.id);
    assert.ok(craftItem(recipe.id, 1, old).ok, recipe.id);
    balance -= recipe.fee;
    assert.equal(raw().cores, balance);
    assert.equal(held(recipe.itemId), old + recipe.count);
    reject(() => craftItem(recipe.id, 1, old));
    recipe.needs.forEach((n, i) => {
      ingredients.add(n.itemId);
      assert.equal(held(n.itemId), amounts[i] - n.count);
    });
  }
  assert.equal(recipes.length, 14);
  assert.equal(ingredients.size, 6);
  await reload();

  const encounter = (speciesId, level, seed = 58) => ({ speciesId, level, seed, regionId: 'harbor',
    timeSlot: 'day', ivs: newPet(speciesId, seed, { level }).ivs });
  const captureView = inventory => renderToStaticMarkup(createElement(WildEncounterPanel,
    { encounter: encounter('scale-fry', 5), inventory, currentHp: 1, maxHp: 20 }));
  const ordinary = captureView(bag());
  assert.match(ordinary, /投掷共鸣铃铛/);
  assert.match(ordinary, /成功才消耗共鸣铃铛/);
  assert.match(ordinary, /95%/);
  assert.match(captureView({ 'seal-boss': 1, 'bell-strong': 1 }), />徒手捕捉<\/button>/);
  assert.match(captureView({ 'seal-boss': 1 }), /徒手不消耗道具/);
  for (const item of listItems('capture')) {
    assert.equal(captureChanceForSpecies('scale-fry', { hp: 1, maxHp: 20, level: 5, itemId: item.id }), .95);
  }
  function catchWith(e, itemId, hp = 1, maxHp = 1) {
    const chance = captureChanceForSpecies(e.speciesId, { hp, maxHp, level: e.level, itemId });
    const { rarity } = EXPANDED_SPECIES.find(s => s.id === e.speciesId);
    const before = held(itemId);
    let outcome;
    for (let seed = 0; seed < 200 && outcome?.result !== 'caught'; seed++) {
      const result = resolveCapture(chance, seed, { rarity, level: e.level });
      let flow = beginCaptureFlow();
      for (let n = 0; n < 8; n++) flow = advanceCaptureFlow(flow, result);
      outcome = captureOutcomeFrom(flow, e.speciesId, e.level, itemId);
    }
    assert.equal(outcome.result, 'caught');
    const caught = rs.captureWildPet(e, outcome.itemId);
    assert.ok(caught.ok);
    assert.equal(held(itemId), before - 1);
    return caught.pet;
  }
  const hero = catchWith(encounter('scale-fry', 12), 'bell-resonance');
  const other = catchWith(encounter('mist-fox', 17), 'bell-strong');
  const training = renderToStaticMarkup(createElement(PetTrainingPanel, { pets: rs.getRosterPets(),
    onTrain: rs.trainRosterPet, inventory: bag(), onSupply: rs.applyTrainingSupply }));
  assert.match(training, /道具培养/);
  assert.match(training, /普通研习/);
  assert.match(training, /风铃接力/);

  const untouched = structuredClone(raw().petTraining);
  const plans = listItems('evolution').filter(item => item.id.startsWith('pattern-'));
  let routes = 0;
  for (const s of EXPANDED_SPECIES) {
    const level = s.evolveLevel ? s.evolveLevel - 1 : 10;
    const candidate = newPet(s.id, 1, { level });
    for (const plan of plans) {
      const quote = offer(candidate, plan.id);
      const matches = Boolean(s.evolvesTo && s.evolveLevel && s.element === plan.effect.element);
      assert.equal(quote.ok, matches, s.id + '/' + plan.id);
      if (!matches) continue;
      assert.equal(quote.pet.level, s.evolveLevel);
      assert.equal(quote.pet.exp, expToLevel(s.evolveLevel));
      assert.equal(offer(quote.pet, plan.id).ok, false);
      assert.equal(offer({ ...candidate, level: 5, exp: expToLevel(5) + 17 }, plan.id).pet.exp, expToLevel(7) + 17);
      routes++;
    }
  }
  assert.equal(routes, 48);
  for (const stat of STAT_KEYS) {
    const quote = offer(hero, 'dust-exp', stat);
    assert.equal(quote.pet.evs[stat], 20);
    assert.equal(offer({ ...hero, evs: { [stat]: 81 } }, 'dust-exp', stat).ok, false);
  }
  assert.equal(offer({ ...hero, evs: { atk: 100, def: 100, hp: 21 } }, 'dust-exp', 'spe').ok, false);
  for (const wrong of ['dragon-scale', 'sea-tear', 'sky-plume', 'skill-shard', 'heal-low']) {
    assert.equal(rs.previewTrainingSupply(hero, { [wrong]: 1 }, wrong, 'hp').ok, false);
    assert.equal(rs.previewTrainingSupply(hero, { [wrong]: 1 }, wrong).ok, false);
  }
  function spend(target, id, stat) {
    const quote = offer(target, id, stat);
    const before = held(id);
    assert.ok(quote.ok, quote.message);
    const result = rs.applyTrainingSupply(quote.offer);
    assert.ok(result.ok, result.message);
    assert.deepEqual(result.pet, quote.pet);
    assert.equal(held(id), before - 1);
    reject(() => rs.applyTrainingSupply(quote.offer));
    return pet(target.uid);
  }
  const boosted = spend(hero, 'dust-exp', 'hp');
  assert.ok(prepareRosterFighter(boosted).max > prepareRosterFighter(hero).max);
  const quote = offer(boosted, 'pattern-tide').offer;
  reject(() => rs.applyTrainingSupply({ ...quote, uid: 'not-in-roster' }));
  reject(() => rs.applyTrainingSupply({ ...quote, itemId: 'pattern-rock' }));
  reject(() => rs.applyTrainingSupply({ ...quote, itemId: 'power-tonic' }));
  reject(() => rs.applyTrainingSupply({ ...quote, owned: 99 }));
  reject(() => rs.applyTrainingSupply({ ...quote, before: 0 }));
  const ready = spend(boosted, 'pattern-tide');
  assert.equal(ready.level, 14);
  const wind = spend(other, 'pattern-wind');
  assert.equal(wind.level, 18);
  assert.deepEqual(raw().petTraining, untouched);
  assert.equal(raw().cores, balance);
  await reload();
  assert.equal(pet(hero.uid).evs.hp, 20);
  assert.equal(pet(hero.uid).speciesId, hero.speciesId);
  const rule = getRulesFor(wind.speciesId).find(r => r.origin === 'species');
  assert.ok(rs.evolveRosterPet(wind.uid, rule.id, {}).ok);
  assert.equal(pet(wind.uid).speciesId, rule.to);
  assert.equal(held('pattern-wind'), 1);
  assert.equal(offer(ready, 'pattern-tide').ok, false);
  reject(() => rs.applyTrainingSupply(quote));

  // Use real opponents for every status. The swarm is the field source of poison.
  const swarm = WORLD_ENEMIES.find(e => e.id === 'mob-imbalance-swarm');
  const world = e => {
    const individual = pet(hero.uid);
    const slot = rs.getPetSkills(hero.uid);
    const fighter = prepareRosterFighter(individual, slot.loadout, slot.book, slot.upgrades);
    return beginWorldBattle([fighter], spawnWildFoe(e));
  };
  const arena = match => new ActionEngine(match, undefined, medicineGate(useItemInBattle));
  const start = id => arena(id ? wildMatch(world(encounter(id, 5)))
    : fieldMatch(beginBattle(game.getGameSnapshot(), swarm), swarm));
  const active = loop => loop.state.player.team[loop.state.player.active];
  const afflicted = (loop, status) => active(loop).afflictions.some(a => a.status === status);
  const consumed = new Set();
  function take(loop, id) {
    const before = held(id);
    const command = { kind: 'item', item: medicineChoice(active(loop), id, bag()) };
    assert.ok(loop.command(command), id);
    assert.equal(loop.command(command), false);
    assert.equal(held(id), before - 1);
    consumed.add(id);
  }
  for (const [id, foe, status] of [
    ['cure-poison', null, 'poison'], ['cure-freeze', 'bubble-toad', 'freeze'],
    ['cure-confusion', 'mist-fox', 'confusion'], ['cleanse-all', 'fluff-sparrow', 'paralysis'],
    ['heal-full', 'fluff-sparrow', 'paralysis'],
  ]) {
    const loop = start(foe);
    const old = held(id);
    assert.equal(loop.command({ kind: 'item', item: medicineChoice(active(loop), id, bag()) }), false);
    assert.equal(held(id), old);
    for (let n = 0; n < 800 && !loop.result() && !afflicted(loop, status); n++) {
      if (status === 'confusion') {
        const { player: p, foe: f } = loop.state;
        loop.command({ kind: 'move', x: f.x - p.x, z: f.z - p.z });
      }
      loop.advance(.025);
    }
    assert.ok(afflicted(loop, status), id);
    const hp = active(loop).hp;
    take(loop, id);
    assert.ok(!afflicted(loop, status));
    assert.equal(active(loop).hp, id === 'heal-full' ? active(loop).max : hp);
  }
  for (const id of ['heal-low', 'heal-mid', 'heal-high']) {
    const loop = start('mist-fox');
    const unit = active(loop);
    for (let n = 0; n < 800 && !loop.result() && unit.hp > unit.max * .35; n++) loop.advance(.025);
    const expected = Math.min(unit.max, unit.hp + Math.round(unit.max * itemById(id).effect.ratio));
    take(loop, id);
    assert.equal(unit.hp, expected);
  }
  const strike = {};
  for (const id of ['baseline', 'power-tonic', 'chip-knowledge', 'ward-tonic', 'crystal-guard']) {
    const loop = start('mist-fox');
    const unit = active(loop);
    if (id !== 'baseline') take(loop, id);
    for (let i = 0; i < 118; i++) {
      loop.command({ kind: 'skill', index: 0 });
      loop.advance(.025);
    }
    strike[id] = { dealt: loop.state.damage, hp: unit.hp };
    if (id !== 'baseline') {
      const effect = itemById(id).effect;
      assert.equal(boostScale(unit, effect.stat, loop.state.time), effect.multiplier);
      loop.advance(.05);
      assert.equal(boostScale(unit, effect.stat, loop.state.time), 1);
    }
  }
  assert.ok(strike['chip-knowledge'].dealt > strike['power-tonic'].dealt);
  assert.ok(strike['power-tonic'].dealt > strike.baseline.dealt);
  assert.ok(strike['crystal-guard'].hp > strike['ward-tonic'].hp);
  assert.ok(strike['ward-tonic'].hp > strike.baseline.hp);
  assert.deepEqual(consumed, new Set(listItems().filter(i => i.battleUsable).map(i => i.id)));

  // Play through one wild fight with the live inventory, then catch the weakened foe.
  const foe = encounter('pebble-dumpling', 5);
  const battle = world(foe);
  const loop = arena(wildMatch(battle));
  take(loop, 'power-tonic');
  for (let i = 0; i < 650 && !loop.result(); i++) {
    const { player: p, foe: f } = loop.state;
    const x = f.x - p.x, z = f.z - p.z;
    if (f.cast && f.cast.move.windup - f.cast.elapsed < .19) {
      loop.command({ kind: 'move', x: -z, z: x });
      loop.command({ kind: 'dodge' });
    } else {
      const close = Math.hypot(x, z) < 2;
      loop.command({ kind: 'move', x: close ? 0 : x, z: close ? 0 : z });
      for (const index of [3, 2, 1, 0]) {
        if (active(loop).skills[index]?.power && loop.command({ kind: 'skill', index })) break;
      }
    }
    loop.advance(.05);
  }
  assert.equal(loop.result()?.outcome, 'won');
  const reward = applyWorldRewards(pet(hero.uid), battle.foe);
  assert.ok(reward.expGained > 0 && rs.updateRosterPet(reward.pet).ok);
  const rock = catchWith(foe, 'seal-boss', 1, battle.foe.max);
  assert.equal(spend(rock, 'pattern-rock').level, 7);
  const flee = { caught: false, wobbles: 0, fled: true };
  const broken = advanceCaptureFlow(beginCaptureFlow(), flee);
  assert.equal(broken.phase, 'broken');
  assert.ok(captureInputLocked(broken, flee));
  assert.ok(!captureInputLocked(broken, { ...flee, fled: false }));
  assert.equal(advanceCaptureFlow(broken, flee).phase, 'fled');
  await reload();
  assert.equal(pet(hero.uid).exp, reward.pet.exp);
  assert.equal(pet(rock.uid).level, 7);
  assert.deepEqual(raw().extension, { keep: true });
  assert.equal(raw().boosts, undefined);

  // Return to each merchant. Every quote now reflects the real post-fight bag.
  for (const { listings } of listShop()) {
    for (const { item, owned } of listings) assert.equal(owned, held(item.id));
  }
  for (const id of ingredients) {
    const { owned, unitPrice } = listSellable().find(row => row.item.id === id);
    assert.equal(unitPrice, Math.floor(prices.get(id) / 2));
    assert.ok(sellItem(id, 1, owned).ok);
    reject(() => sellItem(id, 1, owned));
    assert.equal(held(id), owned - 1);
    balance += unitPrice;
    assert.equal(raw().cores, balance);
  }
  await reload();
  console.log('PASS supply-loop', {
    goods: prices.size, recipes: recipes.length, materials: ingredients.size, medicines: consumed.size,
    routes, strike, outcome: loop.result().outcome, balance,
  });
} finally {
  await service?.close();
  Date.now = realNow;
  hooks.deregister();
}
