import assert from 'node:assert/strict';
import { build } from 'esbuild';

const source = {
  trainer: 'rpg/trainerBattle', gym: 'rpg/gymChallenge', pvp: 'rpg/pvpBattle',
  arts: 'combat/fusionArts', world: 'combat/worldBattle', core: 'combat/petBattle', species: 'rpg/modelCompanions',
};
const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: [
    ...Object.entries(source).map(([key, path]) => "export * as "+key+" from './src/world/"+path+"'"),
    "export * as save from './src/app/appSave'",
    "export * as gameState from './src/app/gameState'",
  ].join(';') },
  platform: 'node', bundle: true, format: 'esm', write: false,
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': '"production"' },
});
const { trainer, gym, pvp, world, core, arts, save, gameState, species } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
assert.equal(arts.RESONANCE_COST, 3);
assert.equal(arts.FUSION_COST, arts.RESONANCE_COST);
assert.equal(arts.fusionArt, arts.resonanceArt);
for (const [expected, signal, response, skills] of [
  ['assist', '指向对手', '伙伴应声出击', ['pulse', 'signature', 'wind-dash']],
  ['guard', '抬臂示警', '伙伴挺身掩护', ['shelter', 'rock-wall', 'tide-mirror']],
  ['highFive', '伸出手掌', '伙伴击掌回应', ['fusion', 'resonance']],
]) {
  for (const skill of skills) assert.deepEqual(arts.partnerCue(skill), { action: expected, signal, response });
}
console.log('PASS partner attack, guard and high-five signals and replies');
save.appSave.schedule = () => {};
save.appSave.flush = async () => {};
const game = {
  ...gameState.getGameSnapshot(), level: 10, cannonDamage: 60,
  companions: Object.fromEntries(species.MODEL_COMPANIONS.map(p => [p.id, 3])),
  battleOrder: ['moss', 'foundation', 'kite'],
};
const battle = trainer.beginTrainerBattle('wanderer-start', game);
const ally = battle.team[0];
const wild = { ...battle.roster[0], hp: 1, level: 2, speciesId: 'fluff-sparrow', moves: [],
  afflictions: [{status:'burn',turns:2}], boss:false, rarity:'common' };
const encounter = world.beginWorldBattle([{ ...ally, meta: {} }], wild);
const checks = {
  'trainer lineup': () => assert.deepEqual(battle.team.map(p=>p.id),game.battleOrder),
  'insufficient charge': () => assert.equal(trainer.playTrainerTurn(battle,'resonance').length,0),
  'trainer skill uses': () => {
    const next=trainer.playTrainerTurn(battle,'signature').at(-1).state;
    assert.equal(next.team[0].uses.signature,3);
    assert.equal(ally.uses.signature,4);
    assert.ok(next.team[0].charge>0);
  },
  'trainer replacement': () => {
    const start={...battle,roster:battle.roster.map(p=>({...p,hp:1}))};
    const next=trainer.playTrainerTurn(start,'pulse').at(-1).state;
    assert.ok(trainer.activeFoe(next).hp>0);
  },
  'pvp lineup': () => assert.deepEqual(pvp.createPrep(game).selected,game.battleOrder),
  'pvp duplicate': () => assert.equal(pvp.validatePrep({ selected:['moss','moss'], banned:[] },game).ok,false),
  'pvp charge': () => {
    const start=pvp.beginPvpBattle('A','B',[ally],[ally],5);
    assert.equal(pvp.playPvpTurn(start,'resonance').length,0);
  },
  'lethal damage over time': () => {
    const end=world.playWorldTurn(encounter,{skill:'pulse'}).at(-1)?.state;
    assert.equal(end?.result,'won');
    assert.ok(end.expGained>0);
  },
  'free replacement does not tick poison twice': () => {
    const start={...encounter,team:[{...ally,hp:0},{...ally,id:'kite'}],result:'replace'};
    const next=world.playWorldTurn(start,{swap:1}).at(-1)?.state;
    assert.equal(next?.foe.hp,1);
    assert.equal(next?.active,1);
    assert.equal(next?.turn,1);
  },
};
let failed=0;
for(const [name,run] of Object.entries(checks)){
  try { run(); console.log('PASS',name); }
  catch(e){ console.error('FAIL',name,e.message.slice(0,160)); failed++; }
}
if(failed) process.exitCode=1;
const choose = pet => pet.charge >= 2 && pet.uses.resonance ? 'resonance' : pet.uses.signature ? 'signature' : 'pulse';
for (const t of trainer.TRAINERS) {
  let fight = trainer.beginTrainerBattle(t.id, game);
  while (fight.result === 'choose' && fight.turn <= 70) {
    const active = trainer.activePet(fight);
    const next = trainer.playTrainerTurn(fight, choose(active)).at(-1);
    assert.ok(next);
    fight = next.state;
  }
  assert.equal(fight.result, 'won', t.id);
}
console.log('PASS all trainers', trainer.TRAINERS.length);
for (let i=0; i<gym.GYMS.length; i++){
  const g = gym.GYMS[i];
  const snap = { ...game, gymBadges: Object.fromEntries(gym.BADGE_ORDER.slice(0,i).map(id=>[id,true])) };
  const start = gym.beginGymChallenge(g.id, snap, {seed:11});
  assert.ok(start.ok,start.reason);
  let session = gym.confirmGymBattle(start.session);
  assert.equal(gym.stepGymChallenge(session,'resonance'),null);
  while(session.phase==='battle' && session.battle.turn<=60) {
    const active = session.battle.team[session.battle.playerActive];
    const next=gym.stepGymChallenge(session, choose(active));
    assert.ok(next);
    session=next.session;
  }
  console.log('Gym',g.id,session.phase,session.battle.turn-1);
  if(session.phase==='victory') {
    const settle=gym.claimGymVictory(session);
    assert.equal(settle.turns,session.battle.turn-1);
    assert.equal(gym.readGymProgress()[g.id].bestTurns,settle.turns);
  } else failed++;
}
for (let seed=0; seed<100; seed++) {
  let duel = pvp.beginPvpBattle('A','B',battle.team,battle.team,seed);
  const history=[];
  while (duel.result==='choose' && duel.turn<=70) {
    const beats=pvp.playPvpTurn(duel,choose(duel.player.team[duel.player.active]));
    assert.ok(beats.length);
    assert.ok(beats.every(beat=>beat.turn===duel.turn));
    history.push(...beats);
    duel=beats.at(-1).state;
    for(const pet of [...duel.player.team,...duel.rival.team]){
      assert.ok(pet.charge>=0 && pet.charge<=3);
      assert.ok(Object.values(pet.uses).every(n=>n>=0));
    }
  }
  assert.notEqual(duel.result,'choose');
  const summary=pvp.settlePvp(duel,history);
  assert.equal(summary.turns,history.at(-1).turn);
  assert.ok(summary.mvp);
}
console.log('PASS 100 ladder simulations');
const asleep={...ally,afflictions:[{status:'sleep',turns:1}]};
const awakeFoe={...wild,afflictions:[],hp:100};
for(const resolve of [world.playWorldTurn,core.playTurn]) {
  const final = resolve({...encounter,team:[asleep],foe:awakeFoe},{skill:'pulse'}).at(-1).state;
  assert.equal(final.foe.hp,awakeFoe.hp);
  assert.ok(final.team[0].hp<ally.hp);
  assert.equal(final.team[0].afflictions.length,0);
  assert.equal(final.team[0].charge,0);
  assert.equal(resolve(encounter,{skill:'pulse'}).at(-1).state.result,'won');
}
console.log('PASS status expiry and terminal damage in both engines');
if(failed) process.exitCode=1;
// Story arena uses the same 3-point arts but keeps its own deterministic
// counter order. Use a faster foe to catch late application of rock guard.
for (const element of ['风','潮','岩']) {
  const unit = {...core.prepareFighter(game,'moss'),hp:60,max:100,charge:3,element,power:10,speed:1,crit:0};
  const d = {...encounter,team:[unit],bonus:false,foe:{...awakeFoe,element,power:20,speed:1000}};
  const turn = (patch,skill='fusion') => core.playTurn({...d,team:[{...unit,...patch}]},{skill});
  assert.deepEqual(turn({charge:2}),[]);
  assert.deepEqual(turn({afflictions:[{status:'silence',turns:1}]}),[]);
  const sleeping = turn({afflictions:[{status:'sleep',turns:1}]});
  assert.equal(sleeping.at(-1).state.team[0].charge,3);
  assert.equal(sleeping.some(beat => beat.skill === 'fusion'), false);
  const beats=turn({});
  assert.deepEqual(beats,turn({}));
  const casts = beats.filter(beat => beat.skill === 'fusion');
  assert.equal(casts.length, 1);
  assert.equal(casts[0].source, 'pet');
  assert.equal(casts[0].cast, arts.resonanceArt(element).name);
  assert.ok(casts[0].text.startsWith(unit.name + ' · 共鸣技 · ' + casts[0].cast));
  const final=beats.at(-1).state;
  assert.equal(beats[0].source,element==='风'?'pet':'foe');
  assert.equal(final.team[0].charge,0);
  assert.deepEqual(final.team[0].uses,unit.uses);
  assert.equal(final.foe.hp,100-({'风':24,'潮':20,'岩':21})[element]);
  assert.equal(final.team[0].hp,60+({'风':-20,'潮':5,'岩':-10})[element]);
  assert.equal(turn({},'resonance').at(-1).state.team[0].charge,1);
  assert.equal(unit.charge,3);
  if (element==='潮') assert.equal(turn({hp:99}).at(-1).state.team[0].hp,100);
}
console.log('PASS story resonance arts, 3 elements, silence and sleep, retained 2-point resonance');

const enemy = {name:'测试异象',archetype:'sentinel',maxHp:9999,level:3,isBoss:false};
const ward=core.beginBattle(game,enemy,false,'guard');
assert.equal(ward.openingWard,true);
const opening=core.playTurn(ward,{swap:1});
assert.equal(opening[0].text, ward.team[1].name + '应声上场');
const blocked=opening.at(-1);
assert.equal(blocked.text, '伙伴的护盾挡下了' + core.nextIntent(ward).name);
assert.equal(blocked.damage,0);
assert.equal(blocked.guarded,true);
assert.equal(blocked.state.openingWard,false);
assert.equal(blocked.state.team[1].hp,ward.team[1].hp);
const hit=core.playTurn(blocked.state,{skill:'pulse'}).find(b=>b.source==='foe');
assert(hit.damage>0);
const slept=core.playTurn({...ward,foe:{...ward.foe,afflictions:[{status:'sleep',turns:1}]}},{skill:'pulse'});
assert.equal(slept.at(-1).state.openingWard,true);
const stride=core.beginBattle(game,enemy,false,'assist');
assert.equal(stride.team[0].charge,1);
assert.equal(stride.team[1].charge,0);
assert.deepEqual(stride.team.map(p=>p.id),ward.team.map(p=>p.id));
console.log('PASS field to duel, preserved party, opening momentum and one-hit shield');
