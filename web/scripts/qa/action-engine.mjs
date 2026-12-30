// CPU-only, Node 24. Run from web/ with node --single-threaded scripts/qa/action-engine.mjs.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = pathToFileURL(resolve('src') + '/').href;
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), root).href;
    if (id.startsWith('.') && ctx.parentURL?.startsWith(root)) id = new URL(id, ctx.parentURL).href;
    if (!id.startsWith(root)) return next(id, ctx);
    if (!/\.[cm]?[jt]sx?$|\.json$/.test(id)) id += '.ts';
    if (id.endsWith('/travellers.bind.json') && !ctx.importAttributes?.type) {
      const source = 'import data from ' + JSON.stringify(id) + ' with {type:"json"}; export const {palettes}=data;';
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    }
    const result = next(id, ctx);
    return id.endsWith('.json') ? { ...result, importAttributes: { type: 'json' } } : result;
  },
});

const { ActionEngine } = await import('@/world/combat/actionEngine');
const { DODGE_CD } = await import('@/world/combat/actionTypes');
const { medicineGate, medicineChoice, boostScale } = await import('@/world/combat/battleItems');
const { resolveItemUse } = await import('@/world/state/items');
const { WORLD_ENEMIES } = await import('@/world/rpg/rpgContent');
const matches = await import('@/world/combat/actionMatches');
const { beginPvpBattle } = await import('@/world/rpg/pvpBattle');
const { beginBattle } = await import('@/world/combat/petBattle');
const { EXPANDED_SPECIES } = await import('@/world/rpg/petStats');
const { newPet } = await import('@/world/rpg/petBreeding');
const { prepareRosterFighter } = await import('@/world/rpg/rosterFighter');
const { beginWorldBattle, spawnWildFoe } = await import('@/world/combat/worldBattle');
const { GYMS, beginGymChallenge } = await import('@/world/rpg/gymChallenge');
const { ruleForGym } = await import('@/world/rpg/gymRules');
const { TRAINERS, beginTrainerBattle } = await import('@/world/rpg/trainerBattle');

const initial = {
  level: 1, companions: { foundation: 1 }, activeCompanion: 'foundation', defeatedEnemies: {},
  cannonDamage: 20, maxShield: 100, battleOrder: ['foundation'],
};
const fieldMatch = (enemy, game = initial) => {
  const start = beginBattle(game, enemy);
  return { ...matches.fieldMatch(start, enemy), seed: 1921 };
};
const first = fieldMatch(WORLD_ENEMIES[0]);
const skill = index => ({ kind: 'skill', index });
const move = (x, z) => ({ kind: 'move', x, z });
const active = body => body.team[body.active];

const mastery = (level, upgrades = Math.floor(level / 3)) => ({
  ...initial, level, cannonDamage: 20 + 2 * (level - 1) + upgrades * 9,
  maxShield: 100 + 10 * (level - 1) + upgrades * 30, companions: { foundation: Math.ceil(level / 4) },
});
function wildMatch(species, index) {
  const raw = { ...newPet(species.id, index + 123, { level: 18 }), uid: 'pet-' + index.toString(36) };
  const fighter = prepareRosterFighter(raw);
  const opponent = spawnWildFoe({ speciesId: raw.speciesId, seed: 458, level: 18, ivs: raw.ivs });
  return { ...matches.wildMatch(beginWorldBattle([fighter], opponent)), seed: index };
}

const leagues = {
  ...mastery(10, 5), companions: { foundation: 3, moss: 3, echo: 3 },
  battleOrder: ['foundation', 'moss', 'echo'],
  gymBadges: Object.fromEntries(GYMS.map(g => [g.badge, true])),
};
function gymMatch(gym) {
  const started = beginGymChallenge(gym.id, leagues, { seed: 12 });
  assert.ok(started.ok, started.reason);
  return matches.gymMatch(started.session, gym.name);
}
function trainerMatch(trainer) {
  return { ...matches.trainerMatch(beginTrainerBattle(trainer.id, leagues)), seed: 234 };
}
function simulate(match, pilot = 1) {
  let enemyCasts = 0, breaks = 0, hits = 0;
  const loop = new ActionEngine(match, event => {
    if (event.side === 'foe' && event.kind === 'cast') enemyCasts++;
    if (event.kind === 'break') breaks++;
    if (event.side === 'player' && event.kind === 'hit') hits++;
  });
  const { state } = loop;
  for (let frame = 0; frame < 2400 && !state.result; ++frame) {
    if (pilot) {
      const { player, foe } = state;
      const x = foe.x - player.x, z = foe.z - player.z;
      const distance = Math.hypot(x, z);
      loop.command(move(distance > 4 ? x : 0, distance > 4 ? z : 0));
      const cast = foe.cast;
      if (cast && cast.move.windup - cast.elapsed < .15 && cast.move.shape !== 'bolt') loop.command({ kind: 'dodge' });
      const finisher = distance <= 5 && loop.command(skill(3));
      const signature = !finisher && distance <= 3.6 && loop.command(skill(1));
      if (!finisher && !signature) loop.command(skill(0));
    } else loop.command(skill(0));
    loop.advance(1/20);
  }
  return { name: match.title, outcome: state.result, time: Number(state.time.toFixed(2)), hits,
    hp: active(state.player).hp, foeHp: active(state.foe).hp, perfect: state.perfect, enemyCasts, breaks };
}
const mainSet = WORLD_ENEMIES.map(enemy => fieldMatch(enemy, mastery(enemy.level)));
const wildSet = EXPANDED_SPECIES.map(wildMatch);
const gymSet = GYMS.map(gymMatch);
const trainerSet = TRAINERS.map(trainerMatch);

// Match using a fixed seed and the same input times at four display rates.
// advance() must not leak display-rate rounding into lifetimes or cooldowns.
function replay(rate) {
  const events = [];
  const loop = new ActionEngine(mainSet[4], event => events.push(event));
  for (let second = 0; second < 7; second++) {
    loop.command(move(second % 2 ? 1 : -1, .3));
    if (second === 1 || second === 4) loop.command({ kind: 'dodge' });
    else loop.command(skill(second % 3 ? 0 : 1));
    for (let i = 0; i < rate; i++) loop.advance(1 / rate);
  }
  return { state: loop.state, events };
}
const fixed = replay(120);
assert.equal(fixed.state.time, 7);
for (const hz of [30, 60, 144]) assert.deepEqual(replay(hz), fixed);

// Isolate individual collision frames with one controlled enemy cast.
// Every position, timer and damage result below is produced by ActionEngine.
const frame = 1 / 120;
function testCast(loop, shape, contact, radius = 6, overrides = {}) {
  const { player, foe } = loop.state;
  const move = {
    id: 'probe', name: 'probe', shape, radius, power: 1, element: '风', angle: Math.PI / 3,
    windup: contact, recovery: 2, cd: 3, range: 12, speed: 24, breakPower: 8, ...overrides,
  };
  foe.cast = { side: 'foe', move, elapsed: 0, x: foe.x, z: foe.z, tx: player.x, tz: player.z };
}
function dodgeAt(ticks, queueSecond = false) {
  const events = [];
  const loop = new ActionEngine(first, event => events.push(event));
  testCast(loop, 'disk', ticks * frame);
  assert.ok(loop.command({ kind: 'dodge' }));
  assert.equal(loop.state.dodgeCd, DODGE_CD);
  assert.ok(!loop.command({ kind: 'dodge' }));
  loop.advance(ticks * frame);
  if (queueSecond) {
    testCast(loop, 'disk', frame);
    loop.advance(frame);
  }
  return { state: loop.state, events };
}
for (const ticks of [1, 4, 5, 29, 30, 42]) {
  const { state, events } = dodgeAt(ticks);
  const expected = ticks >= 5 && ticks <= 29;
  assert.equal(state.player.invincible, expected);
  assert.equal(active(state.player).hp === 98, expected);
  assert.equal(state.perfect, Number(expected));
  assert.equal(events.filter(e => e.kind === 'perfect').length, Number(expected));
}
const twice = dodgeAt(8, true);
assert.equal(twice.state.perfect, 1);
assert.equal(active(twice.state.player).energy, 22);
const arena = new ActionEngine(first);
assert.ok(!arena.command(move(NaN, 0)));
assert.ok(!arena.command(skill(-1)));
assert.ok(!arena.command(skill(3))); // no energy
assert.ok(arena.command(move(4, 4)));
arena.advance(2.5);
const atRun = Math.hypot(arena.state.player.x, arena.state.player.z);
assert.ok(atRun > 11, 'crossed the former arena boundary');
assert.ok(arena.command({ kind: 'dodge' }));
arena.advance(.4);
assert.ok(Math.hypot(arena.state.player.x, arena.state.player.z) > atRun + 2, 'dodge should continue past the boundary');
assert.ok(!arena.command({ kind: 'dodge' }));
arena.advance(.7);
assert.ok(arena.command({ kind: 'dodge' }));
const wallClock = arena.state.time;
for (const dt of [-10, NaN, Infinity, 0]) arena.advance(dt);
assert.equal(arena.state.time, wallClock);

for (const shape of ['arc', 'disk', 'line', 'dash', 'bolt']) {
  for (const dodge of [false, true]) {
    const loop = new ActionEngine(first);
    testCast(loop, shape, .8, .6, { angle: .32 });
    const warning = loop.state.foe.cast;
    const end = [warning.tx, warning.tz];
    if (dodge) loop.command(move(1, 0));
    loop.advance(.6);
    assert.deepEqual([warning.tx, warning.tz], end);
    loop.advance(.7);
    assert.equal(active(loop.state.player).hp === 98, dodge, shape);
    assert.equal(loop.state.perfect, 0); // walking out is different from a timed dodge
  }
}

const opening = new ActionEngine({ ...first, openingWard: true });
testCast(opening, 'disk', frame);
opening.advance(frame);
assert.equal(active(opening.state.player).hp, 98);
testCast(opening, 'disk', frame);
opening.advance(frame);
assert.ok(active(opening.state.player).hp < 98);
const rapid = new ActionEngine(first);
assert.ok(rapid.command(skill(0)));
assert.ok(!rapid.command(skill(0)));
assert.ok(!rapid.command(skill(1)));
rapid.advance(.15);
assert.equal(rapid.state.bolts.length, 1);
rapid.advance(.22);
assert.ok(active(rapid.state.player).cooldowns[0] > 0);
assert.equal(active(rapid.state.player).cooldowns[1], 0);
assert.ok(rapid.command(skill(1)));

const interrupted = new ActionEngine(first);
interrupted.state.foe.poise = 1;
testCast(interrupted, 'disk', .7);
assert.ok(interrupted.command(skill(0)));
interrupted.advance(.5);
assert.equal(interrupted.state.foe.cast, null);
assert.ok(interrupted.state.foe.stun > 0);
assert.equal(interrupted.state.foe.poise, 0);
assert.equal(interrupted.state.combo, 1);
assert.equal(active(interrupted.state.player).energy, 28);
interrupted.advance(1);
assert.equal(interrupted.state.foe.poise, interrupted.state.foe.maxPoise);
assert.equal(interrupted.state.combo, 0);
assert.equal(interrupted.state.bestCombo, 1);
assert.equal(active(interrupted.state.player).hp, 98);

const pair = { ...first, team: [first.team[0], { ...first.team[0], id: 'echo', name: '回声', element: '潮' }] };
const swapping = new ActionEngine(pair);
assert.ok(swapping.command(skill(0)));
assert.ok(!swapping.command({ kind: 'swap', index: 1 }));
swapping.advance(.2);
assert.ok(swapping.command({ kind: 'swap', index: 1 }));
assert.ok(!swapping.command({ kind: 'swap', index: 0 }));
assert.ok(swapping.state.player.team[0].cooldowns[0] > 0);
assert.equal(swapping.state.player.team[1].cooldowns[0], 0);
swapping.advance(.3);
assert.equal(swapping.state.player.team[0].energy, 13);
assert.equal(swapping.state.player.team[1].energy, 0);
const disabledSwap = new ActionEngine({ ...pair, rule: ruleForGym('gym-leaf') });
assert.ok(!disabledSwap.command({ kind: 'swap', index: 1 }));
testCast(disabledSwap, 'disk', frame, 6, { power: 100 });
disabledSwap.advance(frame);
assert.equal(disabledSwap.state.player.active, 1);
assert.equal(disabledSwap.result(), null);
testCast(disabledSwap, 'disk', frame, 6, { power: 100 });
disabledSwap.advance(frame);
assert.equal(disabledSwap.result().outcome, 'lost');
assert.deepEqual(matches.healthAfter(pair.team, disabledSwap.result().team), pair.team.map(p => ({ ...p, hp: 0 })));
assert.equal(pair.team[0].hp, 98);
const stopped = structuredClone(disabledSwap.state);
assert.ok(!disabledSwap.command({ kind: 'flee' }));
disabledSwap.advance(20);
assert.deepEqual(disabledSwap.state, stopped);

// Use the real inventory resolver with a local bag. Neither UI retries,
// an empty slot nor a prohibited arena should reach a second payment.
let stock = { 'heal-low': 2, 'cleanse-all': 1, 'ward-tonic': 1, 'power-tonic': 1 };
let payments = 0;
const use = medicineGate((id, target) => {
  const used = resolveItemUse(stock, id, target);
  stock = used.nextInventory;
  if (used.result.ok) payments++;
  return used.result;
});
const dose = (loop, id) => ({ kind: 'item', item: medicineChoice(active(loop.state.player), id, stock) });
const injured = { ...first, team: [{ ...first.team[0], hp: 31 }] };
for (const patch of [{ noItems: true }, { mode: 'pvp' }, { rule: ruleForGym('gym-tide') }, { rule: ruleForGym('gym-gale') }]) {
  const banned = new ActionEngine({ ...injured, ...patch }, undefined, use);
  assert.ok(!banned.command(dose(banned, 'heal-low')));
}
const empty = new ActionEngine(first, undefined, use);
assert.ok(!empty.command(dose(empty, 'heal-low')));
assert.ok(!empty.command(dose(empty, 'cleanse-all')));
assert.equal(payments, 0);
const fight = new ActionEngine(injured, undefined, use);
const medicine = dose(fight, 'heal-low');
assert.ok(fight.command(medicine));
assert.equal(active(fight.state.player).hp, 60);
assert.ok(!fight.command(medicine));
assert.equal(payments, 1);
assert.equal(stock['heal-low'], 1);
assert.ok(fight.state.itemCd > 0);
assert.ok(fight.command({ kind: 'dodge' }));
fight.advance(.1);
assert.ok(fight.state.player.invincible);
assert.ok(!fight.command(dose(fight, 'power-tonic')));
assert.ok(fight.state.player.invincible);
fight.advance(3.9);
assert.ok(!fight.command(medicine));
testCast(fight, 'disk', frame, 6, { status: 'poison' });
fight.advance(frame);
assert.ok(active(fight.state.player).afflictions.some(a => a.status === 'poison'));
assert.ok(fight.command(dose(fight, 'cleanse-all')));
assert.deepEqual(active(fight.state.player).afflictions, []);
assert.equal(payments, 2);
assert.ok(fight.command({ kind: 'flee' }));
assert.equal(fight.result().outcome, 'fled');
assert.ok(!fight.command(dose(fight, 'heal-low')));
assert.equal(payments, 2);

const tonic = new ActionEngine(first, undefined, medicineGate((id, target) => resolveItemUse(stock, id, target).result));
assert.ok(tonic.command(dose(tonic, 'ward-tonic')));
testCast(tonic, 'disk', frame);
tonic.advance(frame);
assert.equal(boostScale(active(tonic.state.player), 'defense', tonic.state.time), 1.35);
assert.ok(active(tonic.state.player).hp > active(opening.state.player).hp);
tonic.advance(3);
assert.equal(boostScale(active(tonic.state.player), 'defense', tonic.state.time), 1);
const dot = new ActionEngine(first);
testCast(dot, 'disk', frame, 6, { status: 'burn' });
dot.advance(frame);
const unburned = active(dot.state.player).hp;
dot.advance(1);
assert.ok(active(dot.state.player).hp < unburned);
const lightning = new ActionEngine(first);
testCast(lightning, 'disk', frame, 6, { status: 'silence' });
lightning.advance(frame);
assert.ok(!lightning.command(skill(1)));
assert.ok(lightning.command(skill(0)));

const chilled = new ActionEngine(first);
assert.ok(chilled.command(skill(0)));
testCast(chilled, 'disk', frame, 6, { status: 'freeze' });
chilled.advance(.25);
assert.ok(chilled.state.player.cast);
assert.equal(chilled.state.bolts.length, 0);
assert.ok(!chilled.command({ kind: 'dodge' }));
chilled.advance(.5);
assert.equal(chilled.state.player.cast, null);
assert.equal(chilled.state.bolts.length, 1);

const rivals = beginBattle(leagues, WORLD_ENEMIES[0]).team;
const pvp = matches.pvpMatch(beginPvpBattle('左', '右', rivals, [...rivals].reverse(), 45));
const duel = new ActionEngine(pvp, undefined, use);
assert.ok(!duel.command(dose(duel, 'power-tonic')));
assert.equal(payments, 2);
assert.equal(simulate(pvp).outcome, 'won');
const played = [...mainSet, ...wildSet, ...gymSet, ...trainerSet].map(m => simulate(m));
assert.deepEqual([mainSet.length, wildSet.length, gymSet.length, trainerSet.length], [15, 87, 8, 6]);
assert.deepEqual(played.filter(test => test.outcome !== 'won'), []);
assert.ok(played.some(test => test.breaks > 0));
assert.ok(played.some(test => test.perfect > 0));
for (const encounter of mainSet.slice(0, 2)) {
  const opening = simulate(encounter, 0);
  assert.equal(opening.outcome, 'won');
  assert.ok(opening.hits > 0 && opening.hp > 0);
}
const bosses = WORLD_ENEMIES.filter(enemy => enemy.isBoss);
assert.equal(bosses.length, 3);
const endgame = bosses.map(enemy => fieldMatch(enemy, leagues));
const stationary = endgame.map(match => simulate(match, 0));
const agile = endgame.map(match => simulate(match));
assert.ok(stationary.filter(test => test.outcome === 'lost').length >= 2);
assert.ok(agile.every(test => test.outcome === 'won'));
assert.ok(agile.every(test => test.perfect > 0));
const modest = bosses.map(enemy => fieldMatch(enemy, { ...mastery(enemy.level, 0), companions: { foundation: 1 } }));
assert.ok(modest.every(match => simulate(match).outcome === 'won'));

console.log('PASS action-engine', {
  fixedHz: 120, replayHz: [30, 60, 120, 144], collisionShapes: 5, dodgeSamples: 6,
  campaign: played.length, pvp: true, bossIdle: stationary.map(t => t.outcome), bossActiveSeconds: agile.map(t => t.time),
  medicinePayments: payments,
});
