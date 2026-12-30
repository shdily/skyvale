// CPU-only adventure regression. From web/ run node scripts/qa/adventure-league.mjs.
// --root accepts either a checkout or its web directory. No Vite server, browser,
// profile or GL context is used. Replace the IDB transport and fix the game clock.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { compileFunction } from 'node:vm';
import { build } from 'esbuild';
import { actionDecision, simulateAction } from './action-campaign.mjs';

process.env.GOMAXPROCS = '1';
const { values } = parseArgs({ options: { root: { type: 'string' } } });
const base = resolve(values.root || join(dirname(fileURLToPath(import.meta.url)), '../..'));
const web = existsSync(join(base, 'web/src/app/gameState.ts')) ? join(base, 'web') : base;
assert.ok(existsSync(join(web, 'src/app/gameState.ts')), 'Expected a checkout or web/ as --root');

const modules = {
  sites: 'world/graph/worldContent', save: 'app/appSave', game: 'app/gameState', roster: 'world/state/rosterState',
  battle: 'world/combat/petBattle', wildBattle: 'world/combat/worldBattle', wildPlan: 'world/combat/worldForecast',
  action: 'world/combat/actionEngine', actionMatches: 'world/combat/actionMatches',
  ...Object.fromEntries([
    'modelCompanions', 'rpgContent', 'knowledgeFlow', 'wildHabitats', 'habitatVisits', 'petInteraction',
    'petStatus', 'petPark', 'petTraining', 'petStats', 'petQuest', 'fieldTrail',
    'petCapture', 'wildEncounter', 'rosterFighter', 'skillTree', 'skillLoadout',
    'skillUpgrade', 'evolutionData', 'gymChallenge', 'badgeSystem', 'challengeMoves', 'gymRules',
    'sanctuaries', 'trainerBattle', 'trainerAI', 'pvpBattle', 'pvpMatchmaking', 'rankingSystem', 'battleRecord',
  ].map(name => [name, 'world/rpg/' + name])),
};
const bundle = await build({
  absWorkingDir: web, tsconfig: join(web, 'tsconfig.json'),
  stdin: { resolveDir: web, contents: Object.entries(modules)
    .map(([id, file]) => "export * as " + id + " from './src/" + file + "';").join('\n') },
  bundle: true, platform: 'node', format: 'cjs', write: false, metafile: true,
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': '"production"', 'process.env.NODE_ENV': '"production"' },
});
const inputs = Object.keys(bundle.metafile.inputs).map(file => file.replaceAll('\\', '/'));
const forbidden = inputs.filter(file => /(?:@tensorflow\/|src\/(?:train|world\/learning|features\/chapter)\/)/.test(file));
assert.deepEqual(forbidden, [], 'Adventure imported a study module');
const loadBundle = compileFunction(bundle.outputFiles[0].text, ['module', 'globalThis', 'Date', 'localStorage'], { filename: 'adventure-league.cjs' });

// Minimal, isolated transaction transport for SaveService. Let the actual game
// serialize, validate, rotate backups and select its current revision. Recreate
// the entire module graph and reopen the file on each cold-start verification.
function storage(file, legacy) {
  const database = {
    close() {},
    transaction() {
      const records = new Map(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []);
      let aborted = false, dirty = false;
      const tx = {
        abort() { aborted = true; },
        objectStore() {
          return {
            getAll() {
              const request = { result: [...records.values()] };
              queueMicrotask(() => {
                request.onsuccess();
                if (aborted) return tx.onabort();
                if (dirty) writeFileSync(file, JSON.stringify([...records]));
                tx.oncomplete();
              });
              return request;
            },
            put(record) { dirty = true; records.set(record.key, record); },
            delete(key) { dirty = true; records.delete(key); },
          };
        },
      };
      return tx;
    },
  };
  return {
    localStorage: {
      getItem(key) {
        if (legacy && key === 'mtlab.game.v1') return JSON.stringify(legacy);
        const items = existsSync(file + '.local') ? JSON.parse(readFileSync(file + '.local', 'utf8')) : {};
        return items[key] ?? null;
      },
      setItem(key, value) {
        const items = existsSync(file + '.local') ? JSON.parse(readFileSync(file + '.local', 'utf8')) : {};
        items[key] = String(value);
        writeFileSync(file + '.local', JSON.stringify(items));
      },
    },
    indexedDB: { open() {
      const request = { result: database };
      queueMicrotask(() => request.onsuccess());
      return request;
    } },
  };
}

// Anchor daily quests, trail slots and stamina to the same local noon on every run.
const noon = new Date(2026, 11, 28, 12).valueOf();
class GameDate extends Date {
  constructor(...args) { super(...(args.length ? args : [noon])); }
  static now() { return noon; }
}

async function boot(file, legacy) {
  const module = { exports: {} };
  const transport = storage(file, legacy);
  loadBundle(module, transport, GameDate, transport.localStorage);
  const api = module.exports;
  await api.save.loadAppSave();
  api.game.refreshGameState();
  return api;
}

const report = { modules: inputs.length, study: forbidden.length, checkpoints: [], bosses: [],
  guardians: [], trainers: [], arena: [], predictions: 0, leagueSwaps: 0, leagueFusions: 0,
  gyms: [], wildWins: 0, wildLevels: 0, hatches: 0, swaps: 0, fusions: 0, wards: 0, losses: 0 };
const ok = value => {
  assert.equal(value?.ok, true, value?.reason || value?.message || 'Expected a successful action');
  return value;
};

// Play the same encounters through the live rules. Only public commands are
// sent to the simulation. A loss opens with a basic attack and holds position.
const realtime = { field: 0, wild: 0, gym: 0, trainer: 0, pvp: 0, lost: 0, perfect: 0, resonance: 0, swaps: 0 };
function play(api, match, { lose = false, swap = false } = {}) {
  const moments = [];
  let beforeCast;
  const engine = new api.action.ActionEngine(match, event => {
    const s = engine.state;
    if (event.kind === 'perfect') {
      assert.equal(event.value, 22);
      realtime.perfect++;
    }
    if (event.side === 'player' && event.kind === 'cast' && event.move.id === 'resonance') {
      assert.ok(beforeCast >= 75);
      assert.equal(s.player.team[s.player.active].energy, beforeCast - 75);
      realtime.resonance++;
    }
    // As in ActionArena, damage events name the victim. A replay credits
    // the attacker and preserves the simulation timestamp, including ties.
    if (!event.text || moments.length >= 512) return;
    const hit = event.kind === 'hit' || event.kind === 'crit';
    const side = hit ? (event.side === 'player' ? 'foe' : 'player') : event.side;
    const actor = s[side].team[s[side].active];
    moments.push({ seconds: s.time, side, actor: actor.id, text: actor.name + ' · ' + event.text,
      damage: hit ? event.value ?? 0 : 0 });
  });
  const p = engine.state.player;
  if (swap) {
    const allowed = !match.rule?.flags?.noSwitch;
    assert.equal(engine.command({ kind: 'swap', index: 1 }), allowed);
    assert.equal(p.active, allowed ? 1 : match.active);
    realtime.swaps += Number(allowed);
  }
  const skill = p.team[p.active].skills[3];
  assert.equal(skill.id, 'resonance');
  assert.equal(skill.cost, 75);
  assert.ok(p.team[p.active].energy < skill.cost);
  assert.equal(engine.command({ kind: 'skill', index: 3 }), false);
  const decide = s => {
    beforeCast = s.player.team[s.player.active].energy;
    return lose ? { direction: { x: 0, z: 0 }, skill: s.time === 0 ? 0 : undefined } : actionDecision(s);
  };
  const summary = simulateAction(engine, { decide });
  const result = engine.result();
  assert.equal(result.outcome, lose ? 'lost' : 'won', match.mode + ' ' + match.title);
  assert.ok(summary.moves.length > 0 && moments.length > 0);
  assert.equal(result.team.every(pet => !pet.hp), lose);
  assert.equal(result.foes.every(pet => !pet.hp), !lose);
  if (!lose) assert.ok(summary.movement > 0 && result.damage > 0);
  realtime[match.mode]++;
  realtime.lost += Number(lose);
  return { ...result, moments };
}

async function run(api, file, restoredFile) {
  const { save, game, roster, battle, wildBattle, wildHabitats, habitatVisits, petInteraction,
    petStatus, petPark, petTraining, petStats, petQuest, fieldTrail, petCapture, wildEncounter,
    rosterFighter, skillTree, skillLoadout, skillUpgrade, evolutionData, modelCompanions, rpgContent,
    gymChallenge: league, challengeMoves, badgeSystem } = api;
  const intel = api.knowledgeFlow.sparkBossIntel('boss-entropy-overlord').text;
  const tideHint = api.trainerBattle.trainerById('npc-gym-tide').dialogue.victory;
  assert.match(intel, /伙伴击掌发动共鸣技/);
  assert.match(tideHint, /精准闪避.*积攒能量.*75 点.*点按第三招使出共鸣技/);
  assert.doesNotMatch(tideHint, /三点共鸣|本回合/);
  const snap = game.getGameSnapshot;
  const getPet = roster.getRosterPet;
  const getSkills = roster.getPetSkills;
  const main = () => save.readSaveRecord('game');
  async function checkpoint(name) {
    const intended = JSON.parse(JSON.stringify(main()));
    const envelope = JSON.parse(await save.exportAppSave());
    assert.deepEqual(envelope.payload.game, intended, name + ' commit');
    const loaded = await boot(file);
    assert.deepEqual(JSON.parse(await loaded.save.exportAppSave()).payload, envelope.payload, name + ' reload');
    assert.deepEqual(loaded.roster.getRoster(), roster.getRoster(), name + ' roster');
    assert.deepEqual(loaded.gymChallenge.readGymProgress(), league.readGymProgress(), name + ' results');
    assert.deepEqual(loaded.game.getGameSnapshot().companions, snap().companions, name + ' partners');
    await loaded.save.appSave.close();
    report.checkpoints.push(name);
  }

  function storyTurn(state, action) {
    const forecast = battle.forecastPetAction(state, action);
    const beats = battle.playTurn(state, action);
    const next = beats.at(-1)?.state;
    assert.ok(next && forecast, 'Invalid turn ' + JSON.stringify(action));
    assert.equal(forecast.allyHp, next.team[next.active].hp);
    assert.equal(forecast.foeDamage, state.foe.hp - next.foe.hp);
    assert.equal(forecast.charge, next.team[next.active].charge);
    assert.equal(forecast.result, next.result);
    report.swaps += Number(forecast.swapped);
    const casts = beats.filter(beat => beat.skill === 'fusion');
    if (casts.length) {
      assert.equal(casts.length, 1);
      assert.equal(casts[0].source, 'pet');
      assert.ok(casts[0].text.startsWith(state.team[state.active].name + ' · 共鸣技 · ' + casts[0].cast));
      assert.equal(next.team[state.active].charge, 0);
      report.fusions++;
    }
    report.wards += Number(forecast.brokeWard);
    return next;
  }

  // Fight first, then settle, report the quest and grant the bond event. This
  // mirrors WorldPage, including the first-kill check before a recruitment.
  function story(enemy, { repeat = false, swap = false, sanctuary } = {}) {
    let state = battle.beginBattle(snap(), enemy, Boolean(sanctuary));
    play(api, api.actionMatches.fieldMatch(state, enemy), { swap });
    const before = snap();
    assert.ok(!enemy.breakPhases?.length);
    if (enemy.isBoss) {
      const weakness = battle.weakTo(state.foe.element);
      assert.equal(state.foe.ward, 2);
      assert.equal(state.team[swap ? 1 : 0].element, weakness);
      if (swap) state = storyTurn(state, { swap: 1 });
      state = storyTurn(state, { skill: 'signature' });
      assert.equal(state.foe.ward, 0);
      assert.ok(state.foe.afflictions.length);
    }
    while (state.result !== 'won' && state.result !== 'lost' && state.turn < 64) {
      if (state.result === 'replace') {
        state = storyTurn(state, { swap: state.team.findIndex(pet => pet.hp > 0) });
        continue;
      }
      const pet = state.team[state.active];
      const order = battle.nextIntent(state).heavy ? ['shelter', 'fusion', 'signature', 'pulse']
        : ['fusion', 'signature', 'resonance', 'pulse'];
      const skill = order.find(id => !battle.skillBlocked(pet, id));
      state = storyTurn(state, { skill });
    }
    assert.equal(state.result, 'won', enemy.id);
    if (sanctuary) {
      const clearTime = repeat ? 64 : 72;
      const rewards = game.recordSanctuaryClear(sanctuary.id, clearTime);
      assert.equal(rewards.firstClear, !repeat);
      assert.equal(rewards.shardsGained, repeat ? sanctuary.replayShards : sanctuary.firstClearShards);
      assert.equal(rewards.companionGranted, repeat ? null : sanctuary.exclusiveCompanionId);
      assert.equal(rewards.relicGranted, repeat ? null : sanctuary.relic.name);
      assert.equal(snap().sanctuaries[sanctuary.id].bestTimeSec, clearTime);
      assert.equal(snap().sanctuaries[sanctuary.id].clears, repeat ? 2 : 1);
      if (!repeat) report.guardians.push(sanctuary.id);
      return;
    }
    const result = game.recordEnemyDefeated(enemy.id, enemy.chapterId, enemy.rewardXp, enemy.rewardCores);
    assert.equal(result.firstKill, !repeat);
    assert.equal(result.xpGained, repeat ? Math.round(enemy.rewardXp * .35) : enemy.rewardXp);
    assert.equal(result.coresGained, repeat ? Math.round(enemy.rewardCores * .4) : enemy.rewardCores);
    assert.equal(snap().defeatedEnemies[enemy.id], true);
    assert.equal(snap().winStreak, (before.winStreak ?? 0) + 1);
    petQuest.reportQuestProgress('battle', 1);
    const leader = snap().activeCompanion;
    if (leader) ok(petInteraction.triggerBondEvent(leader, 'victory-parade'));
    game.refreshGameState();
    if (enemy.isBoss) report.bosses.push({ id: enemy.id, turns: state.turn - 1 });
  }

  function verifyPlan(before, action, forecast, after, messages) {
    const index = typeof action === 'string' ? before.playerActive : action.swap;
    const partner = after.team[index];
    assert.ok(forecast);
    assert.equal(forecast.actor, partner.id);
    assert.equal(forecast.next, after.team[after.playerActive].id);
    assert.equal(forecast.hp, partner.hp);
    assert.equal(forecast.delta, partner.hp - before.team[index].hp);
    assert.equal(forecast.charge, partner.charge);
    assert.equal(forecast.damage, before.foes.reduce((n, foe, i) => n + foe.hp - after.foes[i].hp, 0));
    assert.equal(forecast.result, after.result);
    assert.deepEqual(forecast.messages, messages);
    if (typeof action !== 'string') {
      assert.equal(partner.charge, before.team[index].charge);
      assert.deepEqual(partner.uses, before.team[index].uses);
      assert.ok(messages.some(line => line.startsWith(partner.name + '应声上场 · 本回合不出招')));
      report.leagueSwaps++;
    } else if (action === 'fusion' && !partner.charge) {
      assert.ok(messages.some(line => line.startsWith(partner.name + ' · 共鸣技 · ')));
      assert.deepEqual(partner.uses, before.team[index].uses);
      report.leagueFusions++;
    }
    report.predictions++;
  }

  // Keep a separate slot for timed settlements. The same award cannot be
  // claimed twice to test both the historic turn and current seconds formats.
  const current = () => live.game.getGameSnapshot();
  async function syncParty() {
    // Import seals the prior runtime against pagehide writes. Reopen it
    // before playing, just as the application does after a successful import.
    await live?.save.appSave.close();
    live = await boot(liveFile);
    await live.save.importAppSave(await save.exportAppSave());
    await live.save.appSave.close();
    live = await boot(liveFile);
    assert.deepEqual(live.gymChallenge.readGymProgress(), league.readGymProgress());
    assert.deepEqual(current().companions, snap().companions);
  }
  let lastDefeat;
  function liveChallenge(gym, options, lose, retry) {
    const { gymChallenge: timed, actionMatches: { healthAfter } } = live;
    const start = retry ? timed.retryGymChallenge(gym.id, current(), lastDefeat, options)
      : timed.beginGymChallenge(gym.id, current(), options);
    const { session: intro } = ok(start);
    const battle = timed.confirmGymBattle(intro);
    assert.ok(timed.recordGymAttempt(intro));
    assert.equal(timed.recordGymAttempt(intro), false);
    const outcome = play(live, live.actionMatches.gymMatch(battle, gym.name),
      { lose, swap: battle.battle.team.length > 1 });
    const finished = { ...battle, phase: outcome.outcome === 'won' ? 'victory' : 'defeat', battle: {
      ...battle.battle, result: outcome.outcome, playerActive: outcome.active, active: outcome.enemy,
      team: healthAfter(battle.battle.team, outcome.team), foes: healthAfter(battle.battle.foes, outcome.foes),
    } };
    if (lose) {
      assert.ok(timed.recordGymDefeat(finished));
      assert.equal(timed.recordGymDefeat(finished), false);
      live.game.recordBattleLoss();
      assert.equal(timed.claimGymVictory(finished, outcome.seconds), null);
      assert.equal(current().winStreak, 0);
      assert.deepEqual(timed.ownedBadgeList(current()), []);
      lastDefeat = finished;
      return;
    }
    const best = timed.readGymProgress()[gym.id]?.bestSeconds ?? Infinity;
    const paid = timed.claimGymVictory(finished, outcome.seconds);
    assert.ok(paid);
    assert.equal(paid.seconds, outcome.seconds);
    assert.equal(paid.bestSeconds, Math.min(best, outcome.seconds));
    assert.equal(timed.readGymProgress()[gym.id].bestSeconds, paid.bestSeconds);
    assert.equal(timed.claimGymVictory(structuredClone(finished), outcome.seconds), null);
    live.petQuest.reportQuestProgress('battle', 1);
    ok(live.petInteraction.triggerBondEvent(finished.battle.team[outcome.active].id, 'victory-parade'));
    live.game.refreshGameState();
    return paid;
  }

  function challenge(gym, { lose = false, previous, repeat = false } = {}) {
    const timed = live.gymChallenge;
    const before = snap();
    const options = { seed: 11, damageBonusByElement:
      badgeSystem.badgeDamageBonusByBattleElement(league.ownedBadgeList(before)) };
    const timedReward = liveChallenge(gym, options, lose, Boolean(previous));
    const start = previous ? league.retryGymChallenge(gym.id, before, previous, options)
      : league.beginGymChallenge(gym.id, before, options);
    const { session: intro } = ok(start);
    assert.equal(intro.phase, 'intro');
    assert.equal(league.recordGymAttempt(intro), true);
    assert.equal(league.recordGymAttempt(structuredClone(intro)), false);
    assert.equal(league.claimGymVictory(intro), null);
    const locked = api.gymRules.ruleForGym(gym.id).flags?.noSwitch;
    let session = league.confirmGymBattle(intro);
    assert.equal(league.stepGymChallenge(session, 'fusion'), null);
    while (session.phase === 'battle' && session.battle.turn < 72) {
      const ally = session.battle.team[session.battle.playerActive];
      const order = lose ? ['shelter', 'pulse'] : ['fusion', 'signature', 'resonance', 'pulse'];
      const opening = session.battle.turn === 1;
      const reserve = { swap: 1 };
      assert.equal(league.forecastGymAction(session, { swap: session.battle.playerActive }), undefined);
      assert.equal(league.stepGymChallenge(session, { swap: 500 }), null);
      if (locked) assert.equal(league.stepGymChallenge(session, reserve), null);
      const move = opening && !locked && session.battle.team.length > 1
        ? reserve : order.find(id => challengeMoves.challengeMoveReady(ally, id));
      const copy = structuredClone(session);
      const forecast = league.forecastGymAction(session, move);
      const outcome = league.stepGymChallenge(session, move);
      assert.ok(outcome, gym.id + " rejected " + JSON.stringify(move));
      assert.deepEqual(session, copy);
      verifyPlan(session.battle, move, forecast, outcome.session.battle, outcome.events);
      if (typeof move !== 'string') assert.equal(outcome.playerSkill, undefined);
      else if (outcome.playerSkill) assert.equal(outcome.playerSkill, move);
      session = outcome.session;
    }
    if (lose) {
      assert.equal(session.phase, 'defeat');
      assert.equal(league.recordGymDefeat(session), true);
      assert.equal(league.recordGymDefeat(structuredClone(session)), false);
      game.recordBattleLoss();
      assert.equal(league.claimGymVictory(session), null);
      assert.equal(snap().winStreak, 0);
      assert.equal(snap().bestWinStreak, before.bestWinStreak);
      assert.equal(snap().cores, before.cores);
      assert.equal(league.readGymProgress()[gym.id].defeats, 1);
      assert.deepEqual(timed.readGymProgress(), league.readGymProgress());
      assert.equal(current().cores, before.cores);
      assert.deepEqual(league.ownedBadgeList(snap()), []);
      report.losses++;
      return session;
    }
    assert.equal(session.phase, 'victory', gym.id);
    const wrongGym = league.GYMS.find(other => other.id !== gym.id);
    assert.equal(league.claimGymVictory({ ...session, gymId: wrongGym.id }), null);
    const result = league.claimGymVictory(session);
    for (const key of ['firstClear', 'title', 'coresGained', 'badgeGranted', 'shardsGained', 'clears'])
      assert.equal(timedReward[key], result[key], gym.id + ' ' + key);
    assert.deepEqual(timed.ownedBadgeList(current()), league.ownedBadgeList(snap()));
    assert.equal(current().cores, snap().cores);
    assert.equal(current().inventory['skill-shard'], snap().inventory['skill-shard']);
    assert.equal(result.firstClear, !repeat);
    assert.equal(result.title, repeat ? null : gym.reward.title);
    const paid = structuredClone(main());
    assert.equal(league.claimGymVictory(structuredClone(session)), null);
    assert.deepEqual(main(), paid, 'Replaying the final turn cannot award another victory');
    assert.equal(result.coresGained, repeat ? Math.round(gym.reward.cores * .35) : gym.reward.cores);
    assert.equal(result.badgeGranted, repeat ? null : gym.badge);
    assert.equal(result.shardsGained, (2 + league.gymBadgeIndex(gym.badge)) * (repeat ? 1 : 2));
    assert.equal(snap().cores - before.cores, result.coresGained);
    assert.equal(snap().inventory['skill-shard'], (before.inventory['skill-shard'] ?? 0) + result.shardsGained);
    petQuest.reportQuestProgress('battle', 1);
    ok(petInteraction.triggerBondEvent(session.battle.team[session.battle.playerActive].id, 'victory-parade'));
    game.refreshGameState();
    const saved = league.readGymProgress()[gym.id];
    assert.equal(saved.clears, repeat ? 2 : 1);
    assert.equal(saved.bestTurns, result.bestTurns);
    assert.equal(saved.attempts, saved.clears + saved.defeats);
    if (!repeat) report.gyms.push({ id: gym.id, turns: result.turns, shards: result.shardsGained });
    return session;
  }

  const enemies = rpgContent.WORLD_ENEMIES;
  const bosses = enemies.filter(enemy => enemy.isBoss);
  assert.equal(bosses.length, 3);
  assert.equal(league.GYMS.length, 8);
  // Exercise every out-of-order badge set against each level threshold.
  for (let mask = 0; mask < 256; mask++) {
    const gymBadges = Object.fromEntries(league.BADGE_ORDER.map((id, i) => [id, !!(mask & (1 << i))]));
    for (const [i, gym] of league.GYMS.entries()) {
      const prefix = (1 << i) - 1;
      for (let level = 1; level <= 4; level++) {
        const expected = (mask & prefix) === prefix && level >= 1 + Math.floor(i / 2);
        assert.equal(league.checkGymPrerequisites(gym.id, { gymBadges, level }).ok, expected,
          gym.id + ' level ' + level + ' mask ' + mask);
      }
    }
  }
  assert.equal(league.beginGymChallenge('gym-ember', { ...snap(), gymBadges: { tide: true } }).ok, false);
  for (const trainer of api.trainerBattle.TRAINERS) {
    for (const [level, defeatedEnemies, unlocked] of [
      [1, {}, trainer.type === 'gym'],
      [1, { 'gym-leaf': true, 'wanderer-deep': false, 'boss-nan-hydra': true }, trainer.type === 'gym'],
      [1, { 'npc-gym-wind': true }, true],
      [1, { [trainer.id]: true }, true],
      [2, {}, true],
    ]) {
      const state = { ...snap(), level, defeatedEnemies };
      assert.equal(api.trainerAI.trainerUnlock(trainer, state).unlocked, unlocked);
      assert.equal(!!api.trainerBattle.beginTrainerBattle(trainer.id, state), unlocked);
      assert.equal(!!api.trainerAI.beginTrainerBattleExtended(trainer.id, state), unlocked);
    }
  }
  assert.deepEqual(snap().companions, { foundation: 1 });
  assert.equal(snap().level, 1);
  assert.equal(game.refineCompanion('moss').ok, false);
  assert.equal(game.evolveCompanion('foundation').ok, false);
  assert.equal(league.beginGymChallenge(league.GYMS[1].id, snap()).ok, false);

  // A migrated history remains readable but cannot grant rank, power, form or badges.
  const history = { input: { epochs: 999 }, summary: { accuracy: 1, power: 999 } };
  const migrated = await boot(legacyFile, {
    knowledge: { '1.1': true }, companions: { foundation: 1 }, companionTraining: { foundation: history },
  });
  try {
    const legacy = migrated.game.getGameSnapshot();
    assert.deepEqual(legacy.companions, snap().companions);
    assert.deepEqual(battle.prepareFighter(legacy, 'foundation'), battle.prepareFighter(snap(), 'foundation'));
    assert.deepEqual(league.ownedBadgeList(legacy), []);
    assert.equal(migrated.game.evolveCompanion('foundation').ok, false);
    assert.deepEqual(migrated.save.readSaveRecord('game').companionTraining.foundation, history);
    // Old saves retained different parts of the same win. None should
    // get a second first-win bonus, even when the record is incomplete.
    const old = { xp: 5200, cores: 100, upgrades: { cannon: 4, shield: 4 },
      companions: { foundation: 3, moss: 3, echo: 3 }, battleOrder: ['foundation', 'moss', 'echo'] };
    const mg = migrated.gymChallenge;
    const previous = [
      { gymBadges: { leaf: true } },
      { defeatedEnemies: { 'gym-leaf': true } },
      { gymProgress: { 'gym-leaf': { attempts: 1, clears: 1, defeats: 0, bestTurns: 4 } } },
    ];
    for (const history of previous) {
      migrated.save.writeSaveRecord('game', { ...old, ...history });
      migrated.game.refreshGameState();
      const state = migrated.game.getGameSnapshot();
      assert.deepEqual(mg.ownedBadgeList(state), ['leaf']);
      assert.equal(mg.gymProgressViews(state)[0].cleared, true);
      assert.equal(migrated.badgeSystem.badgeWallEntries(state)[0].owned, true);
      assert.equal(mg.checkGymPrerequisites('gym-ember', state).ok, true);
      const begin = () => ok(mg.beginGymChallenge('gym-leaf', migrated.game.getGameSnapshot(), { seed: 11 })).session;
      const cancelled = begin();
      assert.ok(mg.recordGymAttempt(cancelled));
      const play = intro => {
        let session = mg.confirmGymBattle(intro);
        while (session.phase === 'battle' && session.battle.turn <= 60) {
          const ally = session.battle.team[session.battle.playerActive];
          const skill = ['fusion', 'signature', 'resonance', 'pulse'].find(id => challengeMoves.challengeMoveReady(ally, id));
          session = mg.stepGymChallenge(session, skill).session;
        }
        assert.equal(session.phase, 'victory');
        return session;
      };
      const current = begin();
      assert.ok(mg.recordGymAttempt(current));
      assert.equal(mg.claimGymVictory(play(cancelled)), null, 'An abandoned attempt was superseded');
      const victory = play(current);
      const paid = mg.claimGymVictory(victory);
      assert.deepEqual([paid.firstClear, paid.coresGained, paid.shardsGained, paid.title, paid.badgeGranted],
        [false, 21, 2, null, null]);
      assert.equal(mg.claimGymVictory(structuredClone(victory)), null);
      const after = migrated.game.getGameSnapshot();
      assert.deepEqual([after.xp, after.cores, after.inventory['skill-shard']], [5212, 121, 2]);
      assert.ok(after.gymBadges.leaf && after.defeatedEnemies['gym-leaf']);
      assert.equal(after.gymProgress['gym-leaf'].clears, 2);
      assert.equal(after.gymProgress['gym-leaf'].attempts, 3);
      if (history.gymProgress) assert.equal(after.gymProgress['gym-leaf'].bestTurns, 4);
    }
    report.legacy = true;
  } finally {
    await migrated.save.appSave.close();
  }

  story(enemies[0]);
  assert.equal(snap().winStreak, 1);
  await syncParty();
  const defeat = challenge(league.GYMS[0], { lose: true });
  await checkpoint('defeat');
  story(enemies[0], { repeat: true });

  const claims = {
    'seed-hollow': { kind: 'melody', notes: wildHabitats.SEED_MELODY },
    'shale-creek': { kind: 'shelter', coveredMs: wildHabitats.RAIN_DURATION_MS },
    'wind-perch': { kind: 'updraft', angle: wildHabitats.UPDRAFT_ANGLE },
  };
  assert.equal(petPark.unlockPark().ok, false);
  for (const site of wildHabitats.WILD_HABITATS) {
    assert.equal(game.captureWildCompanion(site.id, claims[site.id]), true);
    assert.equal(game.captureWildCompanion(site.id, claims[site.id]), false);
    const request = { site: site.id, rank: 1, seed: 23 };
    const actions = habitatVisits.visitTurns(request).map(turn => turn.kind === 'bell' ? turn.note
      : turn.kind === 'wind' ? turn.goal - turn.drift : turn.drops.indexOf(Math.max(...turn.drops)));
    assert.equal(game.finishHabitatVisit(request, []), null);
    assert.equal(game.finishHabitatVisit(request, actions), habitatVisits.VISIT_REWARDS[0]);
    assert.equal(game.finishHabitatVisit(request, actions), 0);
  }
  ok(petPark.unlockPark());
  const friend = 'shale';
  ok(petInteraction.touchPet(friend, 'head-pat'));
  assert.ok(ok(petInteraction.talkToPet(friend)).dialogue);
  ok(petInteraction.giftPet(friend, 'wind-chime'));
  const beforeFeed = petPark.getParkState().pets[friend].bond;
  ok(petPark.feedPet(friend, 'sweet-berry'));
  ok(petPark.playWithPet(friend, 'bounce-ball'));
  const round = ok(petPark.startCatchGame(friend)).round;
  const picks = round.throws.map(t => t.lane);
  assert.equal(ok(petPark.finishCatchGame(picks)).hits, petPark.CATCH_THROWS);
  assert.equal(petPark.finishCatchGame(picks).ok, false);
  assert.ok(petPark.getParkState().pets[friend].bond > beforeFeed);
  game.refreshGameState();

  const starter = 'foundation';
  const initialPower = battle.prepareFighter(snap(), starter).power;
  assert.equal(ok(game.refineCompanion(starter)).rank, 2);
  assert.equal(ok(game.evolveCompanion(starter)).stage, 1);
  while ((snap().bond[starter] ?? 0) < 3) {
    ok(petStatus.offerSnack(starter));
    ok(game.recordFeeding(starter));
  }
  await checkpoint('interaction');
  report.interaction = { catches: picks.length, bond: petPark.getParkState().pets[friend].bond };

  const species = 'fluff-sparrow';
  const bell = 'bell-resonance';
  const nextRule = pet => evolutionData.getRulesFor(pet.speciesId).find(rule => rule.origin === 'species');
  const evolve = pet => roster.evolveRosterPet(pet.uid, nextRule(pet).id, { inventory: snap().inventory, affection: 0 });

  function hatch() {
    const { egg } = roster.getRoster().daycare;
    assert.equal(egg.requiredSteps, 512);
    roster.recordFieldSteps(egg.requiredSteps - egg.progress - 1);
    assert.equal(roster.hatchRosterEgg().ok, false);
    roster.recordFieldSteps(1);
    const pet = ok(roster.hatchRosterEgg()).pet;
    assert.equal(pet.level, 5);
    assert.equal(pet.speciesId, egg.speciesId);
    assert.deepEqual(pet.ivs, egg.ivs);
    assert.equal(roster.hatchRosterEgg().ok, false);
    assert.equal(roster.getRoster().daycare.totalHatched, ++report.hatches);
    return pet;
  }

  assert.equal(roster.chooseFirstEgg(species), true);
  assert.equal(roster.chooseFirstEgg(species), false);
  assert.equal(roster.setFieldTrail(species), true);
  roster.recordFieldSteps(fieldTrail.trailLength(species) - 1);
  assert.equal(roster.meetTrackedPet(), null);
  roster.recordFieldSteps(1);
  await checkpoint('tracking');
  const hatchling = hatch();
  const encounter = roster.meetTrackedPet();
  assert.equal(encounter.speciesId, species);
  assert.equal(roster.meetTrackedPet(), null);
  const foe = wildBattle.spawnWildFoe(encounter);
  const initialSkills = getSkills(hatchling.uid);
  const fighter = rosterFighter.prepareRosterFighter(hatchling, initialSkills.loadout, initialSkills.book, initialSkills.upgrades);
  let encounterBattle = wildBattle.beginWorldBattle([fighter], foe);
  play(api, api.actionMatches.wildMatch(encounterBattle));
  while (encounterBattle.result === 'choose' && encounterBattle.turn < 36) {
    const skill = ['fusion', 'signature', 'pulse'].find(id => !wildBattle.worldSkillUnavailable(encounterBattle, id));
    const plan = api.wildPlan.forecastWorldAction(encounterBattle, { skill });
    encounterBattle = wildBattle.playWorldTurn(encounterBattle, { skill }).at(-1).state;
    assert.equal(plan.allyHp, encounterBattle.team[encounterBattle.active].hp);
    assert.equal(plan.result, encounterBattle.result);
  }
  assert.equal(encounterBattle.result, 'won');
  const reward = wildBattle.applyWorldRewards(hatchling, encounterBattle.foe);
  ok(roster.updateRosterPet(reward.pet));
  report.wildWins++;
  report.wildLevels += reward.levelsGained;
  const first = getPet(hatchling.uid);
  const chance = petCapture.captureChanceForSpecies(species, {
    hp: 1, maxHp: foe.max, level: foe.level, itemId: bell,
  });
  assert.ok(chance > 0 && chance < 1);
  const outcome = petCapture.resolveCapture(chance, 1972, { rarity: foe.rarity, level: foe.level });
  let flow = petCapture.beginCaptureFlow();
  for (let i = 0; i < 5; i++) flow = petCapture.advanceCaptureFlow(flow, outcome);
  const capture = petCapture.captureOutcomeFrom(flow, species, foe.level, bell);
  assert.equal(capture.result, 'caught');
  const bells = snap().inventory[bell];
  const caught = ok(roster.captureWildPet(encounter, capture.itemId)).pet;
  assert.equal(snap().inventory[bell], bells - 1);
  assert.deepEqual(caught.ivs, encounter.ivs);
  await checkpoint('capture');
  assert.notEqual(first.uid, caught.uid);
  assert.equal(roster.chooseFirstEgg(species), false);
  assert.equal(roster.pairRosterPets(first.uid, caught.uid).ok, false);
  assert.equal(evolve(first).ok, false);

  const uid = first.uid;
  const node = skillTree.treeOf(species).nodes.find(n => n.tier === 'advanced' && n.minLevel <= 10);
  assert.ok(node && node.minLevel > first.level);
  assert.equal(roster.unlockSkillNode(uid, node.id, first.level).ok, false);
  assert.equal(roster.learnPetSkill(uid, node.skillId, first.level).ok, false);
  for (let i = 1; i <= 4; i++) {
    const trained = ok(petTraining.trainPet(getPet(uid), 'strength')).pet;
    ok(roster.updateRosterPet(trained));
    assert.equal(getPet(uid).evs.atk, (first.evs.atk ?? 0) + 4 * i);
    assert.equal(getPet(uid).exp, first.exp + 30 * i);
    assert.equal(petTraining.getTrainingMeta(uid).stamina, 100 - 25 * i);
  }
  assert.equal(petTraining.trainPet(getPet(uid), 'strength').ok, false);
  await checkpoint('training');
  report.training = petTraining.getTrainingMeta(uid).totalSessions;
  assert.equal(report.training, 4);

  function rankUp(id) {
    while (snap().companions[id] < 3) {
      const rank = snap().companions[id];
      assert.ok(snap().cores >= modelCompanions.companionTrainCost(rank, id));
      assert.equal(ok(game.refineCompanion(id)).rank, rank + 1);
      assert.equal(snap().companions[id], rank + 1);
    }
  }
  function recruit(enemy) {
    const pet = modelCompanions.MODEL_COMPANIONS.find(p => p.source === enemy.id);
    if (!pet) return;
    assert.equal(game.captureCompanion(pet.id, pet.tuning + 20), false);
    assert.equal(game.captureCompanion(pet.id, pet.tuning), true);
    assert.equal(game.captureCompanion(pet.id, pet.tuning), false);
    assert.equal(snap().companions[pet.id], 1);
    rankUp(pet.id);
  }
  function arrange(...leaders) {
    const party = [...new Set([...leaders, ...Object.keys(snap().companions)])].slice(0, 6);
    game.equipCompanion(leaders[0]);
    game.arrangeParty(party);
    assert.deepEqual(snap().battleOrder, party);
  }

  rankUp(starter);
  assert.equal(ok(game.evolveCompanion(starter)).stage, 2);
  assert.ok(battle.prepareFighter(snap(), starter).power > initialPower);
  const capped = snap().cores;
  assert.equal(game.refineCompanion(starter).ok, false);
  assert.equal(game.evolveCompanion(starter).ok, false);
  assert.equal(snap().cores, capped);
  report.starter = { rank: snap().companions[starter], stage: snap().evolutionStages[starter], bond: snap().bond[starter] };
  recruit(enemies[0]);
  arrange('foundation', 'echo');
  const sites = api.sanctuaries.SANCTUARIES;
  function enterSanctuary(site, repeat = false) {
    assert.equal(api.sanctuaries.getSanctuaryUnlockState(site, snap()).unlocked, true);
    story(site.eliteEnemy, { sanctuary: site, repeat });
  }
  assert.equal(api.sanctuaries.getSanctuaryUnlockState(sites[2], snap()).unlocked, false);
  assert.equal(api.sanctuaries.getSanctuaryUnlockState(sites[3], snap()).unlocked, false);
  enterSanctuary(sites[0]);
  enterSanctuary(sites[0], true);
  enterSanctuary(sites[1]);
  const leaders = [['echo', 'foundation'], ['echo', 'moss'], ['moss', 'foundation']];
  for (const enemy of enemies.slice(1)) {
    if (enemy.isBoss) arrange(...leaders[report.bosses.length]);
    story(enemy, { swap: enemy === bosses[0] });
    recruit(enemy);
    if (enemy === bosses[0]) {
      const ruins = api.sites.WORLD_ISLANDS.filter(ruin => ruin.sectorId === 'sector-arch');
      for (const ruin of ruins.slice(0, sites[2].requiresMirrorRuins)) {
        game.recordDiscovery(ruin.chapterId);
        game.recordChapterMastered(ruin.chapterId);
      }
      enterSanctuary(sites[2]);
    }
  }
  enterSanctuary(sites[3]);
  assert.equal(report.guardians.length, 4);
  assert.equal(report.bosses.length, 3);
  assert.equal(report.wards, 3);
  assert.ok(report.swaps > 0 && report.fusions > 0);
  await checkpoint('bosses');

  // Earn the late-game party and equipment from regular exploration rewards.
  for (const island of api.sites.WORLD_ISLANDS) {
    game.recordDiscovery(island.chapterId);
    game.recordChapterMastered(island.chapterId);
    assert.equal(game.recordChapterMastered(island.chapterId).isNew, false);
  }
  for (const id of ['shale', 'seedbell', 'swift']) rankUp(id);
  for (const key of ['cannon', 'shield']) {
    for (let level = 1; level <= 4; level++) assert.equal(ok(game.upgradeShipModule(key)).newLevel, level);
  }
  arrange('moss', 'foundation', 'kite', 'echo', 'shale', 'swift');
  // Sync the newly recruited party, carrying the same validated first defeat.
  await syncParty();
  for (const [index, gym] of league.GYMS.entries()) {
    assert.equal(league.ownedBadgeList(snap()).length, index);
    if (league.GYMS[index + 1]) assert.equal(league.beginGymChallenge(league.GYMS[index + 1].id, snap()).ok, false);
    challenge(gym, { previous: index === 0 ? defeat : undefined });
  }
  const rematchSession = challenge(league.GYMS[0], { repeat: true });
  assert.deepEqual(league.ownedBadgeList(snap()), league.GYMS.map(g => g.badge));
  assert.equal(report.gyms.reduce((sum, gym) => sum + gym.shards, 0), 88);
  await checkpoint('gyms');

  const { trainerAI, trainerBattle: travellers, pvpBattle: arena, pvpMatchmaking: matching,
    rankingSystem: ranking, battleRecord: matches } = api;
  const { healthAfter } = live.actionMatches;
  function replay(mode, opponent, result, rating) {
    const records = live.battleRecord;
    const count = records.readStore().records.length;
    const saved = records.recordAction(mode, opponent, noon, result, rating);
    assert.equal(records.readStore().records.length, count + 1);
    assert.equal(saved.won, result.outcome === 'won');
    assert.equal(saved.seconds, result.seconds);
    assert.equal(saved.turns, undefined);
    assert.equal(saved.ratingDelta, rating?.ratingDelta);
    assert.equal(saved.steps.length, result.moments.length);
    assert.ok(saved.steps.some(step => step.damage > 0));
    assert.ok(saved.steps.every(step => step.actor && step.seconds >= 0 && step.seconds <= result.seconds));
    assert.deepEqual(records.replaySteps(records.readStore().records.at(-1)), saved.steps);
  }
  function liveTrainer(initial, lose = false) {
    const outcome = play(live, live.actionMatches.trainerMatch(initial), { lose, swap: !lose });
    const final = { ...initial, playerActive: outcome.active, active: outcome.enemy, result: outcome.outcome,
      team: healthAfter(initial.team, outcome.team), roster: healthAfter(initial.roster, outcome.foes) };
    replay('trainer', initial.trainer.name, outcome);
    const rewards = live.trainerBattle.trainerRewards(final);
    for (const pet of final.team) if (pet.hp < pet.max) live.petPark.recordBattleWear(pet.id, pet.max - pet.hp);
    if (final.result === 'lost') {
      const before = current();
      live.game.recordBattleLoss();
      assert.equal(current().winStreak, 0);
      assert.equal(current().cores, before.cores);
      assert.equal(current().xp, before.xp);
      return;
    }
    const paid = live.game.recordTrainerVictory(initial.trainer.id, initial.trainer.type === 'gym',
      rewards.cores, rewards.badge);
    live.game.refreshGameState();
    return paid;
  }
  const travellerFrame = b => ({ ...b, foes: b.roster });
  function traveller(definition, rematch = false) {
    const paid = liveTrainer(live.trainerAI.beginTrainerBattleExtended(definition.id, current(), rematch ? 1 : 0));
    let fight = trainerAI.beginTrainerBattleExtended(definition.id, snap(), rematch ? 1 : 0);
    assert.ok(fight && fight.trainer.id === definition.id);
    assert.equal(fight.team.length, 3);
    assert.equal(fight.team[1].name, battle.prepareFighter(snap(), 'foundation').name);
    assert.deepEqual(trainerAI.playTravellerTurn(fight, { swap: 7 }), []);
    const log = matches.startTrainerLog(fight);
    assert.equal(log.finish(fight), null);
    const priorRecords = matches.readStore().records.length;
    while (fight.result === 'choose' && fight.turn < 60) {
      const active = travellers.activePet(fight);
      const action = fight.turn === 1 ? { swap: 1 }
        : ['fusion', 'signature', 'resonance', 'pulse'].find(id => challengeMoves.challengeMoveReady(active, id));
      const copy = structuredClone(fight);
      const forecast = trainerAI.forecastTravellerAction(fight, action);
      const beats = trainerAI.playTravellerTurn(fight, action);
      log.addTurn(beats);
      const next = beats.at(-1).state;
      assert.deepEqual(fight, copy);
      assert.equal(next.turn, fight.turn + 1);
      if (typeof action !== 'string') {
        assert.equal(beats[0].source, 'switch');
        assert.equal(beats.filter(b => b.source === 'trainer').length, 1);
        assert.equal(beats.some(b => b.source === 'player'), false);
      }
      verifyPlan(travellerFrame(fight), action, forecast, travellerFrame(next), beats.map(b => b.text));
      for (const beat of beats) assert.equal(beat.skill, beat.source === 'player' ? action : undefined);
      fight = next;
    }
    assert.equal(fight.result, 'won', definition.id);
    const record = log.finish(fight);
    assert.equal(log.finish(fight), null);
    assert.equal(matches.readStore().records.length, priorRecords + 1);
    assert.equal(record.mode, 'trainer');
    assert.equal(record.opponent, definition.name);
    assert.equal(record.won, true);
    assert.equal(record.turns, fight.turn - 1);
    assert.equal(record.ratingDelta, undefined);
    assert.deepEqual(record.teamIds, fight.team.map(pet => pet.id));
    assert.equal(record.steps[0].side, 'player');
    assert.equal(record.steps[0].damage, 0);
    assert.ok(record.steps.some(step => step.side === 'rival' && step.damage > 0));
    assert.ok(record.steps.some(step => step.side === 'rival' && step.text.startsWith(definition.name + ' 派出 ')));
    assert.equal(record.steps.at(-1).turn, record.turns);
    assert.deepEqual(matches.replaySteps(matches.readStore().records.at(-1)), record.steps);
    const rewards = travellers.trainerRewards(fight);
    for (const pet of fight.team) if (pet.hp < pet.max) petPark.recordBattleWear(pet.id, pet.max - pet.hp);
    const before = snap();
    const result = game.recordTrainerVictory(definition.id, definition.type === 'gym', rewards.cores, rewards.badge);
    game.refreshGameState();
    assert.deepEqual(paid, result);
    assert.equal(current().xp, snap().xp);
    assert.equal(current().cores, snap().cores);
    assert.equal(result.firstWin, !rematch);
    assert.equal(result.coresGained, rematch ? Math.round(rewards.cores * .35) : rewards.cores);
    assert.equal(snap().cores, before.cores + result.coresGained);
    assert.equal(snap().xp, before.xp + (rematch ? 12 : 40));
    assert.equal(snap().defeatedEnemies[definition.id], true);
    assert.equal(trainerAI.rematchInfo(definition.id, snap(), 1).available, true);
    if (!rematch) report.trainers.push({ id: definition.id, turns: fight.turn - 1 });
  }
  for (const travellerDef of travellers.TRAINERS) traveller(travellerDef);
  assert.equal(report.trainers.length, 6);
  traveller(travellers.TRAINERS[0], true);
  // An exit before the final beat has no record. A loss counts once and
  // never changes rating. Use a single starter against a full opposing team.
  const novice = { ...snap(), companions: { foundation: 1 }, level: 1, cannonDamage: 20,
    activeCompanion: 'foundation', battleOrder: ['foundation'] };
  let rival = trainerAI.beginTrainerBattleExtended('npc-gym-wind', novice);
  liveTrainer(live.trainerAI.beginTrainerBattleExtended('npc-gym-wind', novice), true);
  const abandoned = matches.startTrainerLog(rival);
  const firstTurn = trainerAI.playTravellerTurn(rival, 'pulse');
  abandoned.addTurn(firstTurn);
  assert.equal(abandoned.finish(firstTurn.at(-1).state), null);
  assert.equal(matches.readStore().records.length, 7);
  const defeatLog = matches.startTrainerLog(rival);
  while (rival.result === 'choose' && rival.turn < 60) {
    const beats = trainerAI.playTravellerTurn(rival, 'pulse');
    defeatLog.addTurn(beats);
    rival = beats.at(-1).state;
  }
  assert.equal(rival.result, 'lost');
  assert.equal(defeatLog.finish(rival).won, false);
  assert.equal(defeatLog.finish(rival), null);
  assert.equal(ranking.readProfile(), null);
  assert.equal(matches.computeStats(matches.readStore()).trainerGames, 8);
  await checkpoint('travellers');

  const arenaFrame = b => ({ team: b.player.team, playerActive: b.player.active,
    foes: b.rival.team, active: b.rival.active, result: b.result });
  const priorLive = structuredClone(live.save.readSaveRecord('game'));
  function ladder(lose, seed) {
    const profile = ranking.readProfile() ?? ranking.defaultProfile();
    const pool = matching.ladderPool(12, 20250106);
    let match;
    for (let wait = 0; wait <= 90000; wait += 6000) {
      match = matching.findMatch({ ...profile, provisional: profile.games < 5 }, pool, wait);
      if (match.kind !== 'searching') break;
    }
    const rival = match.candidate;
    assert.ok(rival);
    const prep = arena.createPrep(snap());
    const banned = arena.toggleBan(prep, prep.selected[0]);
    assert.ok(!banned.selected.includes(prep.selected[0]));
    assert.equal(arena.toggleSelected(banned, prep.selected[0]), banned);
    const mirrored = arena.beginPreparedPvp(snap(), banned, profile.name, rival.name, seed);
    assert.ok(mirrored.rival.team.every(pet => !banned.banned.includes(pet.id)));
    assert.equal(arena.beginPreparedPvp(snap(), { selected: [], banned: [] }, 'a', 'b', seed), null);
    const entry = lose ? { ...prep, selected: ['cavern-spark'] } : prep;
    const initial = live.pvpBattle.beginPreparedPvp(current(), entry, profile.name, rival.name, seed);
    assert.ok(initial);
    const outcome = play(live, live.actionMatches.pvpMatch(initial), { lose, swap: !lose });
    const final = { ...initial, result: outcome.outcome,
      player: { ...initial.player, active: outcome.active, team: healthAfter(initial.player.team, outcome.team) },
      rival: { ...initial.rival, active: outcome.enemy, team: healthAfter(initial.rival.team, outcome.foes) } };
    const standing = live.pvpBattle.settlePvp(final, outcome.moments.map(moment => ({
      ...moment, state: final, turn: 0, side: moment.side === 'player' ? 'player' : 'rival',
    })));
    assert.equal(standing.winner, lose ? 'rival' : 'player');
    assert.ok(final[standing.winner].team.some(pet => pet.id === standing.mvp));
    const liveRating = live.rankingSystem.rateMatch(live.rankingSystem.readProfile() ?? profile, rival.mmr, outcome.outcome === 'won');
    live.rankingSystem.writeProfile(liveRating.profile);
    replay('pvp', rival.name, outcome, { ratingDelta: liveRating.delta, mvp: standing.mvp });
    let battle = arena.beginPreparedPvp(snap(), entry, profile.name, rival.name, seed);
    assert.ok(battle);
    assert.equal(battle.rival.team.length, 3);
    assert.deepEqual(arena.playPvpTurn(battle, { swap: 0 }), []);
    assert.equal(arena.forecastPvpAction(battle, 'fusion'), undefined);
    const beats = [];
    while (battle.result === 'choose' && battle.turn < 60) {
      const active = battle.player.team[battle.player.active];
      const order = lose ? ['shelter', 'pulse'] : ['fusion', 'signature', 'resonance', 'pulse'];
      const action = !lose && battle.turn === 1 ? { swap: 1 }
        : order.find(id => challengeMoves.challengeMoveReady(active, id));
      const copy = structuredClone(battle);
      const forecast = arena.forecastPvpAction(battle, action);
      const round = arena.playPvpTurn(battle, action);
      assert.deepEqual(copy, battle);
      assert.deepEqual(round, arena.playPvpTurn(battle, action));
      const next = round.at(-1).state;
      assert.equal(next.turn, battle.turn + 1);
      verifyPlan(arenaFrame(battle), action, forecast, arenaFrame(next), round.map(b => b.text));
      for (const beat of round) {
        if (beat.side === 'player') assert.equal(beat.skill, typeof action === 'string' ? action : undefined);
      }
      beats.push(...round);
      battle = next;
    }
    const summary = arena.settlePvp(battle, beats);
    assert.equal(summary.winner, lose ? 'rival' : 'player');
    assert.equal(summary.turns, battle.turn - 1);
    assert.ok(battle[summary.winner].team.some(pet => pet.id === summary.mvp));
    const rated = ranking.rateMatch(profile, rival.mmr, !lose);
    assert.deepEqual(liveRating, rated);
    ranking.writeProfile(rated.profile);
    const record = matches.makeRecord({
      mode: 'pvp', opponent: rival.name, won: !lose, turns: summary.turns,
      teamIds: battle.player.team.map(pet => pet.id), mvp: summary.mvp, ratingDelta: rated.delta,
      steps: beats.map(({ turn, side, text, damage }) => ({ turn, side, text, damage })),
    });
    matches.writeStore(matches.appendRecord(matches.readStore(), record));
    assert.deepEqual(matches.replaySteps(matches.readStore().records.at(-1)), record.steps);
    assert.deepEqual(ranking.readProfile(), rated.profile);
    report.arena.push({ result: battle.result, turns: summary.turns, ratingDelta: rated.delta });
  }
  const priorGame = structuredClone(main());
  ladder(true, 21);
  ladder(false, 19);
  assert.deepEqual(main(), priorGame, 'Arena modified the adventure save');
  assert.deepEqual(live.save.readSaveRecord('game'), priorLive, 'Timed arena modified the adventure save');
  const timedProgress = live.gymChallenge.readGymProgress();
  const timedRecords = live.battleRecord.readStore();
  await live.save.appSave.close();
  live = await boot(liveFile);
  assert.deepEqual(live.gymChallenge.readGymProgress(), timedProgress);
  assert.deepEqual(live.gymChallenge.ownedBadgeList(current()), league.ownedBadgeList(snap()));
  assert.deepEqual(live.battleRecord.readStore(), timedRecords);
  assert.deepEqual(live.rankingSystem.readProfile(), ranking.readProfile());
  const timedStats = live.battleRecord.computeStats(timedRecords);
  assert.deepEqual([timedStats.pvpGames, timedStats.trainerGames, timedStats.total, timedStats.wins], [2, 8, 10, 8]);
  assert.ok(report.leagueSwaps >= 14 && report.leagueFusions >= 1);
  const reopened = await boot(file);
  try {
    assert.deepEqual(reopened.rankingSystem.readProfile(), ranking.readProfile());
    assert.deepEqual(reopened.battleRecord.readStore(), matches.readStore());
    const stats = matches.computeStats(matches.readStore());
    assert.equal(stats.pvpGames, 2);
    assert.equal(stats.trainerGames, 8);
    assert.equal(stats.total, 10);
    assert.equal(stats.wins, 8);
    assert.equal(matches.readStore().records.filter(record => record.mode === 'pvp' && record.won).length, 1);
    report.records = { pvp: stats.pvpGames, trainer: stats.trainerGames, wins: stats.wins };
    assert.equal(ranking.readProfile().wins, 1);
    report.checkpoints.push('arena');
  } finally {
    await reopened.save.appSave.close();
  }


  function fieldFight(pet, slot, skill) {
    const trackedSpecies = 'bubble-toad';
    const wild = wildEncounter.rollEncounter(wildEncounter.speciesRegion(trackedSpecies), report.wildWins + 1,
      { playerLevel: snap().level, timeSlot: 'day', trackedSpecies });
    const fighter = rosterFighter.prepareRosterFighter(pet, slot.loadout, slot.book, slot.upgrades);
    let state = wildBattle.beginWorldBattle([fighter], wildBattle.spawnWildFoe(wild));
    play(api, api.actionMatches.wildMatch(state));
    if (skill) {
      assert.ok(fighter.slots.includes(skill));
      assert.equal(fighter.meta.skillLevels[skill], 2);
      assert.equal(wildBattle.worldSkillUnavailable(state, skill), undefined);
      const beats = wildBattle.playWorldTurn(state, { skill });
      assert.ok(beats.some(beat => beat.source === 'pet' && beat.skill === skill));
      state = beats.at(-1).state;
    }
    while (state.result === 'choose' && state.turn < 40) {
      const choice = ['resonance', 'signature', 'pulse'].find(id => !wildBattle.worldSkillUnavailable(state, id));
      state = wildBattle.playWorldTurn(state, { skill: choice }).at(-1).state;
    }
    assert.equal(state.result, 'won', pet.speciesId + ' Lv.' + pet.level + ' vs ' + wild.level);
    const reward = wildBattle.applyWorldRewards(pet, state.foe);
    assert.ok(reward.expGained > 0);
    assert.equal(reward.expGained, state.expGained);
    assert.equal(reward.pet.uid, pet.uid);
    assert.equal(reward.pet.exp, pet.exp + reward.expGained);
    report.wildLevels += reward.levelsGained;
    report.wildWins++;
    return reward.pet;
  }

  function raise(id, target) {
    const slot = getSkills(id);
    let pet = getPet(id);
    while (pet.level < target) {
      assert.ok(report.wildWins < 2500, 'Wild encounter progression stalled');
      pet = fieldFight(pet, slot);
      ok(roster.updateRosterPet(pet));
    }
    assert.equal(getPet(id).level, pet.level);
  }
  raise(uid, 10);
  raise(caught.uid, 10);
  assert.equal(roster.pairRosterPets(uid, uid).ok, false);
  const pair = ok(roster.pairRosterPets(uid, caught.uid));
  assert.deepEqual(pair.egg.parents, [uid, caught.uid]);
  assert.equal(roster.pairRosterPets(uid, caught.uid).ok, false);
  const child = hatch();
  assert.ok(![uid, caught.uid].includes(child.uid));
  assert.equal(roster.getRosterPets().length, 3);

  const level = getPet(uid).level;
  const skill = node.skillId;
  ok(roster.unlockSkillNode(uid, node.id, level));
  assert.equal(roster.unlockSkillNode(uid, node.id, level).ok, false);
  ok(roster.learnPetSkill(uid, skill, level));
  assert.equal(roster.learnPetSkill(uid, skill, level).ok, false);
  const slot = getSkills(uid);
  const equipped = ok(skillLoadout.equipSkill(slot.loadout, 0, skill, slot.book.known));
  ok(roster.setPetLoadout(uid, equipped.loadout));
  const shards = snap().inventory['skill-shard'];
  ok(roster.upgradePetSkill(uid, skill));
  assert.equal(shards - snap().inventory['skill-shard'], skillUpgrade.upgradeMaterials(1)['skill-shard']);
  assert.equal(skillUpgrade.skillLevel(getSkills(uid).upgrades, skill), 2);
  ok(roster.updateRosterPet(fieldFight(getPet(uid), getSkills(uid), skill)));
  await checkpoint('skills');

  report.evolution = [species];
  for (const [target, form] of [[16, 'gale-falcon'], [32, 'azure-plume']]) {
    assert.equal(evolve(getPet(uid)).ok, false);
    raise(uid, target);
    const pet = getPet(uid);
    assert.ok(pet.exp >= petStats.expToLevel(target));
    assert.equal(nextRule(pet).to, form);
    const evolved = ok(evolve(pet)).pet;
    assert.equal(evolved.uid, uid);
    assert.equal(getPet(uid).speciesId, form);
    assert.deepEqual(evolved.ivs, first.ivs);
    const learned = getSkills(uid);
    assert.equal(learned.tree.speciesId, form);
    assert.equal(learned.book.speciesId, form);
    assert.ok(learned.book.known.includes(skill));
    assert.equal(learned.loadout.slots[0], skill);
    assert.equal(skillUpgrade.skillLevel(learned.upgrades, skill), 2);
    ok(roster.updateRosterPet(fieldFight(getPet(uid), learned, skill)));
    report.evolution.push(form);
    await checkpoint(form);
  }
  assert.ok(evolutionData.isFinalForm(getPet(uid).speciesId));
  assert.equal(realtime.field, enemies.length + sites.length + 2);
  assert.equal(realtime.wild, report.wildWins);
  assert.deepEqual([realtime.gym, realtime.trainer, realtime.pvp, realtime.lost], [10, 8, 2, 3]);
  assert.ok(realtime.perfect > 0 && realtime.resonance > 0 && realtime.swaps >= 14);
  report.realtime = realtime;
  report.skill = { id: skill, level: 2, shards: snap().inventory['skill-shard'] };

  // Round-trip an exported save to an empty slot. A fresh runtime must recover
  // the same roster, gym progress and party after import has been committed.
  const exported = await save.exportAppSave();
  const original = JSON.parse(exported).payload.game;
  const restore = await boot(restoredFile);
  try {
    await restore.save.importAppSave(exported);
    assert.deepEqual(restore.save.readSaveRecord('game'), original);
  } finally {
    await restore.save.appSave.close();
  }
  const cold = await boot(restoredFile);
  try {
    assert.deepEqual(cold.save.readSaveRecord('game'), original);
    assert.deepEqual(cold.roster.getRoster(), roster.getRoster());
    assert.deepEqual(cold.gymChallenge.readGymProgress(), league.readGymProgress());
    assert.equal(cold.gymChallenge.claimGymVictory(structuredClone(rematchSession)), null);
    assert.deepEqual(cold.save.readSaveRecord('game'), original);
    report.checkpoints.push('import');
  } finally {
    await cold.save.appSave.close();
  }

}

const dir = mkdtempSync(join(tmpdir(), 'skyvale-adventure-league-'));
const legacyFile = join(dir, 'legacy.json');
const file = join(dir, 'active.json');
const restoredFile = join(dir, 'restore.json');
const liveFile = join(dir, 'live.json');
let live;
try {
  const api = await boot(file);
  try {
    await run(api, file, restoredFile);
  } finally {
    await live?.save.appSave.close();
    await api.save.appSave.close();
  }
  console.log('PASS adventure-league', JSON.stringify(report));
} finally {
  for (const path of [file, restoredFile, legacyFile, liveFile].flatMap(name => [name, name + '.local'])) if (existsSync(path)) unlinkSync(path);
  rmdirSync(dir);
}
