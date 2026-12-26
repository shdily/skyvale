// Run from web with node scripts/qa/league-fusion.mjs. No browser or save writes.
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    export * as trainer from './src/world/rpg/trainerBattle'
    export * as gym from './src/world/rpg/gymChallenge'
    export * as pvp from './src/world/rpg/pvpBattle'
    export { fusionArt } from './src/world/combat/fusionArts'
    export { getGameSnapshot } from './src/app/gameState'
  ` },
  platform: 'node', bundle: true, format: 'esm', write: false,
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': '"production"' },
});
const { trainer, gym, pvp, fusionArt, getGameSnapshot } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const game = {
  ...getGameSnapshot(), level: 10, companions: { foundation: 3, echo: 3, moss: 3 },
  battleOrder: ['foundation', 'echo', 'moss'],
  gymBadges: Object.fromEntries(gym.BADGE_ORDER.map(id => [id, true])),
};
const base = trainer.beginTrainerBattle('wanderer-start', game);
const [wind, tide, rock] = base.team.map(pet => ({
  ...pet, charge: 3, hp: 60, max: 100, speed: 1, power: 20,
}));
const opponent = pet => ({ ...pet, hp: 100, speed: 50, charge: 0 });
const gymStart = gym.confirmGymBattle(gym.beginGymChallenge('gym-silk', game, { seed: 11 }).session);
const session = (pet, turn) => ({
  ...gymStart, battle: {
    ...gymStart.battle, turn, team: [pet, pet.id === wind.id ? rock : wind], foes: [opponent(pet)],
    playerStatus: gymStart.battle.playerStatus.slice(0, 2),
  },
});

for (const [pet, damage, hp] of [[wind, 48, 40], [tide, 40, 65], [rock, 42, 50]]) {
  const { name } = fusionArt(pet.element);
  const unready = { ...pet, charge: 2 };
  const start = { ...base, team: [pet], roster: [opponent(pet)] };
  assert.deepEqual(trainer.playTrainerTurn({ ...start, team: [unready] }, 'fusion'), []);
  const beats = trainer.playTrainerTurn(start, 'fusion');
  const end = beats.at(-1).state;
  assert.equal(beats[0].source, pet === wind ? 'player' : 'trainer');
  assert.ok(beats.find(beat => beat.source === 'player').text.includes(name));
  assert.equal(end.team[0].hp, hp);
  assert.equal(end.roster[0].hp, 100 - damage);
  assert.equal(end.team[0].charge, 0);
  assert.deepEqual(end.team[0].uses, pet.uses);
  assert.equal(gym.stepGymChallenge(session(unready, 1), 'fusion'), null);
  const outcome = gym.stepGymChallenge(session(pet, 1), 'fusion');
  assert.ok(outcome.events.some(text => text.includes(name)));
  assert.equal(outcome.session.battle.team[0].hp, hp);
  assert.equal(outcome.session.battle.foes[0].hp, 100 - damage);
  assert.equal(outcome.session.battle.team[0].charge, 0);
  const rival = { ...opponent(pet), uses: { ...pet.uses, signature: 0 } };
  const match = pvp.beginPvpBattle('A', 'B', [pet], [rival], 3);
  assert.deepEqual(pvp.playPvpTurn(pvp.beginPvpBattle('A', 'B', [unready], [rival], 3), 'fusion'), []);
  const history = pvp.playPvpTurn(match, 'fusion');
  const final = history.at(-1).state;
  assert.deepEqual(history, pvp.playPvpTurn(match, 'fusion'));
  assert.equal(history[0].side, pet === wind ? 'player' : 'rival');
  assert.equal(final.player.team[0].hp, hp);
  assert.equal(final.player.team[0].charge, 0);
  assert.equal(final.rival.team[0].hp, 100 - damage);
  assert.equal(pet.charge, 3);
  assert.equal(pet.hp, 60);
  console.log('PASS', name, 'trainer, gym, ladder');
}

// The web catches the slowest fighter at turn 5. No free guard or spent charge.
const blocked = gym.stepGymChallenge(session(rock, 5), 'fusion');
assert.equal(blocked.session.battle.team[0].charge, 3);
assert.equal(blocked.session.battle.team[0].hp, 40);
assert.equal(blocked.session.battle.foes[0].hp, 100);
assert.ok(blocked.events.some(text => text.includes('无法行动')));
const capped = gym.stepGymChallenge(session({ ...tide, hp: 99, speed: 90 }, 1), 'fusion');
assert.equal(capped.session.battle.team[0].hp, 74);
assert.ok(capped.events.some(text => text.includes('回复 1')));

const weakened = { ...tide, hp: 1 };
const reserve = { ...rock, charge: 1 };
const replacement = trainer.playTrainerTurn({
  ...base, team: [weakened, reserve], roster: [opponent(tide)],
}, 'fusion').at(-1);
assert.ok(replacement.text.includes(`改与${reserve.name}合体`));
assert.equal(replacement.state.playerActive, 1);
assert.equal(replacement.state.team[0].charge, 3);
assert.equal(replacement.state.team[1].charge, 1);
assert.deepEqual(trainer.playTrainerTurn(replacement.state, 'fusion'), []);

const duel = pvp.beginPvpBattle('A', 'B', [weakened, reserve], [wind], 1);
const rivalFirst = pvp.playPvpTurn(duel, 'fusion');
assert.equal(rivalFirst.length, 1);
assert.equal(rivalFirst[0].side, 'rival');
assert.equal(rivalFirst[0].state.player.active, 1);
assert.equal(rivalFirst[0].state.rival.team[0].charge, 0);
assert.equal(rivalFirst[0].state.player.team[0].charge, 3);
assert.ok(rivalFirst[0].text.includes(fusionArt(wind.element).name));
console.log('PASS skip, healing cap, replacement, rival priority, independent charge and replay');
