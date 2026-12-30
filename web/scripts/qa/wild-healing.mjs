// Single-threaded CPU regression. Run with Node 24+ from any directory.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { chooseMove, readPlan, tactics } from './wild-strategy.mjs';

// Load the game modules directly. The normal app resolver supplies the
// extension for sibling modules, the @ alias and JSON import attributes.
const src = new URL('../../src/', import.meta.url);
const hook = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/') || (id.startsWith('.') && context.parentURL?.startsWith(src.href))) {
      const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
      if (!/\.\w+$/.test(url.pathname)) url.pathname += '.ts';
      return { shortCircuit: true, url: url.href };
    }
    return next(id, context);
  },
  load(url, context, next) {
    if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { type: 'json' } });
    return next(url, context);
  },
});
const { beginWorldBattle, playWorldTurn, spawnWildFoe, worldSkillUnavailable, foeIntent, applyWorldRewards }
  = await import('../../src/world/combat/worldBattle.ts');
const { forecastWorldAction } = await import('../../src/world/combat/worldForecast.ts');
const { prepareRosterFighter } = await import('../../src/world/rpg/rosterFighter.ts');
const { EXPANDED_SPECIES, movesOf, moveDefById, stageOf } = await import('../../src/world/rpg/petStats.ts');
const { wildMatch } = await import('../../src/world/combat/actionMatches.ts');
const { ActionEngine } = await import('../../src/world/combat/actionEngine.ts');
const { playerMoves } = await import('../../src/world/combat/actionMoves.ts');
const { rollEncounter } = await import('../../src/world/rpg/wildEncounter.ts');
const { encounterSeed } = await import('../../src/world/rpg/sectorRegions.ts');
const { newPet } = await import('../../src/world/rpg/petBreeding.ts');
hook.deregister();

// A fixture uses real species, move definitions and PP. Only HP, speed and
// power are normalized so that the boundary conditions are easy to verify.
function duel(allyId, foeId, hp = 100, foeHp = 100) {
  const pet = newPet(allyId, 7, { level: 2 });
  const ally = { ...prepareRosterFighter({ ...pet, uid: 'test' }), hp, max: 100, speed: 99 };
  const foe = { ...spawnWildFoe({ speciesId: foeId, level: 2, ivs: pet.ivs }),
    hp: foeHp, max: 100, speed: 1, power: 20 };
  return beginWorldBattle([ally], foe);
}

function resolve(state, skill) {
  const snapshot = structuredClone(state);
  const plan = forecastWorldAction(state, { skill });
  const beats = playWorldTurn(state, { skill });
  const next = beats.at(-1).state;
  assert.deepEqual(state, snapshot);
  assert.equal(plan.allyHp, next.team[0].hp);
  assert.equal(plan.foeDelta, next.foe.hp - state.foe.hp);
  assert.equal(plan.charge, next.team[0].charge);
  assert.equal(plan.result, next.result);
  return { next, own: beats.find(beat => beat.skill), reply: beats.find(beat => beat.source === 'foe' && !beat.statusTick) };
}

// WorldPage plays wildMatch, while saved turn-based battles retain 25/35%.
// The album shows the ordinary percentage in the note and derives a signature's
// percentage from the species (not the roster UID). Exercise both lookups.
function liveHeal(species, move, skill) {
  const special = skill === 'signature';
  const amount = special ? 18 + stageOf(species.id) : 15;
  const preview = playerMoves({ ...species, speciesId: species.id }).find(m => m.id === skill);
  assert.equal(preview.restore, amount / 100);
  if (!special) assert.match(move.note, /恢复体力上限的 15%/);
  for (const [hp, charge, cancel] of [[20, 1], [98, 1], [100, 1], [20, 0], [20, 1, true]]) {
    const start = duel(species.id, 'fluff-sparrow', hp);
    start.team[0].charge = charge;
    const events = [];
    const engine = new ActionEngine(wildMatch(start), event => {
      if (event.side === 'player' && event.kind === 'heal') events.push(event.value);
    });
    const pet = engine.state.player.team[0];
    const index = pet.skills.findIndex(m => m.id === skill);
    assert.deepEqual(pet.skills[index], preview);
    assert.equal(preview.shape, 'heal');
    assert.equal(preview.cost ?? 0, special ? 0 : 18);
    const command = { kind: 'skill', index };
    const accepted = hp < 100 && (special || charge > 0);
    assert.equal(engine.command(command), accepted);
    if (cancel) assert.ok(engine.command({ kind: 'dodge' }));
    engine.advance(.30);
    assert.equal(pet.hp, hp);
    engine.advance(.40);
    const healed = accepted && !cancel ? Math.min(amount, 100 - hp) : 0;
    assert.deepEqual(events, healed ? [healed] : []);
    assert.equal(pet.hp, hp + healed);
    assert.equal(pet.energy, charge * 25 - (accepted && !special ? 18 : 0));
    assert.equal(engine.state.foe.team[0].hp, 100);
    assert.equal(pet.cooldowns[index] > 0, accepted);
    assert.equal(engine.command(command), false);
  }
}

// Single-heal wild opponents, one ordinary and one signature. With no incoming
// damage, 36% triggers exactly once. At 20% a second cast must wait for cooldown.
for (const opponent of ['gale-falcon', 'sprout-fawn']) {
  for (const [hp, casts] of [[37, 0], [36, 1], [20, 2]]) {
    const start = duel('fluff-sparrow', opponent, 100, hp);
    start.team[0].hp = start.team[0].max = 1000;
    const times = [];
    const engine = new ActionEngine(wildMatch(start), event => {
      if (event.side !== 'foe' || event.kind !== 'heal') return;
      assert.equal(event.value, 7);
      times.push(engine.state.time);
    });
    engine.advance(23);
    assert.equal(engine.result(), null);
    assert.equal(times.length, casts, opponent + ' at ' + hp);
    if (casts === 2) assert.ok(times[1] - times[0] >= 13 - 1e-8);
    assert.equal(engine.state.foe.team[0].hp, hp + 7 * casts);
  }
}

const newCounts = () => ({ healers: 0, signatures: 0, support: 0, regular: 0 });
const original = newCounts(), regional = newCounts();
for (const species of EXPANDED_SPECIES) {
  const count = species.native ? regional : original;
  const state = duel('fluff-sparrow', species.id, 100, 50);
  const heals = movesOf(species.id).filter(move => move.kind === 'heal');
  if (heals.length) {
    count.healers++;
    assert.equal(state.foe.healsLeft, 1);
    const above = { ...state, foe: { ...state.foe, hp: 51 } };
    const predicted = foeIntent(above).name;
    assert.ok(!heals.some(move => move.name === predicted));
    const crossed = resolve(above, 'pulse');
    assert.equal(crossed.reply.cast, predicted);
    assert.ok(crossed.next.foe.hp < 50);
    assert.equal(crossed.next.foe.healsLeft, 1);

    const expected = heals.find(move => move.name === foeIntent(state).name);
    assert.ok(expected);
    const first = resolve(state, 'shelter');
    assert.equal(first.reply.cast, expected.name);
    assert.equal(first.reply.damage, 0);
    assert.equal(first.next.foe.hp, 50 + (expected.id === species.signature ? 35 : 25));
    assert.equal(first.next.foe.healsLeft, 0);
    const wounded = { ...first.next, foe: { ...first.next.foe, hp: 20 } };
    const second = resolve(wounded, 'shelter');
    assert.equal(second.next.foe.hp, 20);
    assert.ok(!heals.some(move => move.name === second.reply.cast));
    assert.equal(beginWorldBattle(state.team, wounded.foe).foe.healsLeft, 1);

    const asleep = { ...state, foe: { ...state.foe, afflictions: [{ status: 'sleep', turns: 1 }] } };
    assert.equal(resolve(asleep, 'shelter').next.foe.healsLeft, 1);
    const fatal = { ...state, foe: { ...state.foe, hp: 1 } };
    const knockout = resolve(fatal, 'pulse');
    assert.equal(knockout.next.result, 'won');
    assert.equal(knockout.reply, undefined);
    assert.equal(knockout.next.foe.healsLeft, 1);
    fatal.foe.afflictions = [{ status: 'poison', turns: 1 }, { status: 'regen', turns: 1 }];
    const tick = resolve(fatal, 'shelter');
    assert.equal(tick.next.result, 'won');
    assert.equal(tick.next.foe.hp, 0);
    assert.equal(tick.reply, undefined);
  } else {
    assert.equal(state.foe.healsLeft, undefined);
  }

  const own = duel(species.id, 'fluff-sparrow', 20);
  own.foe.moves = [];
  own.foe.element = own.team[0].element;
  const signature = moveDefById(species.signature);
  for (const move of heals) {
    const special = move.id === species.signature;
    const skill = special ? 'signature' : move.id;
    liveHeal(species, move, skill);
    if (special) count.signatures++;
    else count.regular++;
    const sample = structuredClone(own);
    sample.foe.afflictions = [{ status: 'sleep', turns: 5 }];
    sample.team[0].afflictions = [{ status: 'silence', turns: 2 }];
    assert.equal(worldSkillUnavailable(sample, skill), undefined);
    const amount = special ? 35 : 25;
    const first = resolve(sample, skill);
    assert.equal(first.own.cast, move.name);
    assert.equal(first.own.damage, 0);
    assert.equal(first.next.team[0].hp, 20 + amount);
    assert.equal(first.next.foe.hp, 100);
    const again = resolve(first.next, skill);
    assert.equal(again.next.team[0].hp, 20 + amount * 2);
    assert.equal(again.next.team[0].uses[skill], sample.team[0].uses[skill] - 2);
    for (const hp of [98, 100]) {
      sample.team[0].hp = hp;
      const capped = resolve(sample, skill);
      assert.equal(capped.own.damage, 0);
      assert.equal(capped.next.team[0].hp, 100);
      assert.equal(capped.next.foe.hp, 100);
    }
  }
  if (signature.kind === 'support') {
    count.support++;
    own.team[0].afflictions = [{ status: 'silence', turns: 1 }];
    const result = resolve(own, 'signature');
    assert.equal(result.own.damage, 0);
    assert.equal(result.next.foe.hp, 100);
    if (signature.id === 'dream-scale') {
      assert.equal(result.own.status, 'paralysis');
      assert.ok(result.next.foe.afflictions.some(item => item.status === 'paralysis'));
    } else {
      assert.equal(result.reply.guarded, true);
      assert.equal(result.reply.damage, 10);
    }
  } else if (signature.kind !== 'heal') {
    assert.ok(resolve(own, 'signature').own.damage > 0);
  }
}
// A new regional move must not hide a regression on the original roster.
assert.equal(EXPANDED_SPECIES.filter(s => !s.native).length, 51);
assert.equal(EXPANDED_SPECIES.length, 87);
assert.deepEqual(original, { healers: 26, signatures: 6, support: 15, regular: 25 });
assert.deepEqual(regional, { healers: 16, signatures: 6, support: 13, regular: 10 });
const count = Object.fromEntries(Object.keys(original).map(key => [key, original[key] + regional[key]]));
const empty = duel('fluff-sparrow', 'dew-snail', 100, 0);
assert.equal(forecastWorldAction(empty, { skill: 'shelter' }), undefined);
assert.deepEqual(playWorldTurn(empty, { skill: 'shelter' }), []);
const healerOnly = duel('fluff-sparrow', 'dew-snail', 100, 20);
healerOnly.foe.moves = ['tide-heal'];
const exhausted = resolve(healerOnly, 'shelter').next;
assert.equal(exhausted.foe.healsLeft, 0);
assert.equal(foeIntent(exhausted).name, '猛撞');
assert.ok(resolve(exhausted, 'shelter').reply.damage > 0);

// Legacy instances have no persisted battle counter. Legacy battle fixtures
// can omit the roster map or supply a display-only signature.
const legacyPet = JSON.parse(JSON.stringify(newPet('chime-bud', 11, { level: 2 })));
delete legacyPet.shiny;
const legacy = duel('chime-bud', 'jelly-mini', 10, 50);
legacy.team[0] = { ...prepareRosterFighter(legacyPet), max: 100, hp: 10 };
delete legacy.roster;
delete legacy.foe.healsLeft;
const both = resolve(legacy, 'signature');
assert.equal(both.next.team[0].hp, 45);
assert.equal(both.next.foe.hp, 85);
assert.equal(both.next.foe.healsLeft, 0);
assert.ok(resolve(both.next, 'signature').own.text.includes('回复 35'));
legacy.team[0].signature = 'wind-mend';
assert.equal(resolve(legacy, 'signature').next.team[0].hp, 35);
legacy.team[0].signature = '旧招式';
assert.ok(resolve(legacy, 'signature').own.damage > 0);
legacy.team[0].hp = 0;
assert.equal(forecastWorldAction(legacy, { skill: 'signature' }), undefined);
assert.deepEqual(playWorldTurn(legacy, { skill: 'signature' }), []);
const interrupted = duel('chime-bud', 'jelly-mini', 1, 50);
interrupted.team[0].afflictions = [{ status: 'burn', turns: 1 }];
const lost = resolve(interrupted, 'signature');
assert.equal(lost.next.result, 'lost');
assert.equal(lost.own, undefined);
assert.equal(lost.next.foe.healsLeft, 1);
const disrupted = resolve(duel('fluff-sparrow', 'dew-snail'), 'pulse');
assert.equal(disrupted.reply.damage, 0);
assert.equal(disrupted.reply.status, 'freeze');
assert.ok(disrupted.next.team[0].afflictions.some(item => item.status === 'freeze'));
console.log('PASS wild healing, live casts, interrupts, cooldowns, intent, PP, HP, legacy and forecast parity', count);

// Reproduce the captured starter and the next natural encounter. No RNG
// overrides, date changes, game state or browser session are needed.
function meadow(day, sequence) {
  const region = 'qinglan-meadow';
  const encounter = (index, trackedSpecies) => rollEncounter(region, encounterSeed(region, day, index),
    { playerLevel: 1, trackedSpecies, timeSlot: 'day', weather: 'clear' });
  const found = encounter(sequence, sequence === 0 ? 'fluff-sparrow' : undefined);
  const pet = { ...newPet(found.speciesId, found.seed, {
    level: found.level, ivs: found.ivs, shiny: found.shiny,
  }), uid: 'pet-0' };
  const foe = spawnWildFoe(encounter(sequence + 1));
  return { pet, start: beginWorldBattle([prepareRosterFighter(pet)], foe) };
}

const delta = n => n > 0 ? '+' + n : n < 0 ? '−' + -n : '±0';
function simulate(start, style) {
  let state = start;
  let casts = 0;
  while (state.result === 'choose' && state.turn <= 32) {
    const ally = state.team[0];
    const options = ['pulse', 'signature', 'shelter', 'resonance', 'fusion', ...ally.slots];
    const plans = options.filter(id => !worldSkillUnavailable(state, id)).map(id => {
      const forecast = forecastWorldAction(state, { skill: id });
      const note = moveDefById(id === 'signature' ? ally.signature : id)?.note;
      const label = forecast.label + ' · ' + (forecast.result === 'won' ? '击败对手' : '敌 ' + delta(forecast.foeDelta));
      const detail = (forecast.allyHp ? '我 ' + delta(forecast.allyDelta) : '我方倒下') + ' · 共鸣 ' + forecast.charge + '/3';
      return readPlan({ id, note, label, detail }, [ally.hp, state.foe.hp]);
    });
    const plan = chooseMove(plans, { hp: ally.hp, max: ally.max, cast: casts > 0, style });
    const beats = playWorldTurn(state, { skill: plan.id });
    const next = beats.at(-1).state;
    assert.equal(plan.acted, beats.some(beat => beat.skill === plan.id));
    assert.equal(next.team[0].hp, plan.ally);
    assert.equal(next.team[0].charge, plan.charge);
    assert.equal(next.foe.hp, state.foe.hp - plan.damage);
    assert.equal(next.result, plan.win ? 'won' : plan.ally ? 'choose' : 'lost');
    const art = beats.find(beat => beat.skill === 'fusion');
    if (art) {
      assert.match(art.text, /共鸣技/);
      assert.equal(next.team[0].charge, 0);
      casts++;
    }
    state = next;
  }
  return { state, casts };
}

const first = meadow('2026-12-29', 0);
const fresh = structuredClone(first.start);
let old = first.start;
for (const skill of ['shelter', 'shelter', 'shelter', 'fusion', 'pulse', 'pulse', 'pulse']) {
  old = playWorldTurn(old, { skill }).at(-1).state;
}
assert.equal(old.result, 'lost');
assert.equal(old.team[0].hp, 0);
assert.deepEqual(first.start, fresh);
const replay = simulate(first.start, 0);
assert.equal(replay.state.result, 'won');
assert.equal(replay.state.foe.hp, 0);
assert.ok(replay.casts > 0);
const reward = applyWorldRewards(first.pet, replay.state.foe);
assert.ok(reward.expGained > 0);
assert.equal(reward.expGained, replay.state.expGained);
assert.deepEqual(first.start, fresh);

const wins = tactics.map(() => 0);
const levels = new Set();
const opponents = new Set();
const ivs = new Set();
for (let d = 0; d < 365; d++) {
  const day = new Date(Date.UTC(2026, 11, 29 + d)).toISOString().slice(0, 10);
  // Cover every possible encounter index within the ten capture attempts.
  for (let sequence = 0; sequence < 10; sequence++) {
    const { pet, start } = meadow(day, sequence);
    levels.add(pet.level);
    opponents.add(start.foe.speciesId);
    ivs.add(JSON.stringify(pet.ivs));
    const initial = structuredClone(start);
    let won = false;
    for (let style = 0; style < tactics.length; style++) {
      const { state, casts } = simulate(start, style);
      assert.deepEqual(start, initial);
      if (state.result === 'won') {
        assert.ok(casts > 0);
        assert.equal(state.foe.hp, 0);
        assert.ok(state.team[0].hp > 0);
        wins[style]++;
        won = true;
        break;
      }
      assert.equal(state.result, 'lost');
      assert.equal(state.team[0].hp, 0);
    }
    assert.ok(won, [day, sequence, pet.speciesId, start.foe.speciesId].join(' '));
  }
}
assert.ok(wins.slice(1).some(n => n > 0));
assert.ok(levels.size > 1 && opponents.size > 1 && ivs.size > 1);
assert.equal(wins.reduce((sum, n) => sum + n), 3650);
console.log('PASS 3,650 meadow encounters, real losses, retries, arts, wins and rewards',
  { wins, levels: [...levels], opponents: opponents.size, ivs: ivs.size });
