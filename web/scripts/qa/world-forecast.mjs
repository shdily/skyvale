import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: [
    "export { forecastWorldAction } from './src/world/combat/worldForecast'",
    "export { beginWorldBattle, playWorldTurn, worldSkillUnavailable } from './src/world/combat/worldBattle'",
    "export { fusionArt, FUSION_COST } from './src/world/combat/fusionArts'",
    "export { default as catalog } from './src/world/combat/skillsExpanded.json'",
  ].join(';') },
  platform: 'node', format: 'esm', write: false, bundle: true,
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.MODE': '"production"' },
});
const { beginWorldBattle, forecastWorldAction, playWorldTurn, worldSkillUnavailable, fusionArt, FUSION_COST, catalog } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const pet = {
  id:'s1', name:'霜羽雀', element:'风', level:5, power:21, hp:61, max:82, speed:9, charge:1,
  signature:'wind-dash', role:'flight', slots:[], afflictions:[{ status:'burn', turns:2 }],
  uses:{ pulse:Infinity, signature:4, shelter:4, resonance:3 },
  meta:{ speciesId:'fluff-sparrow', stats:{ atk:21, def:16, spa:26, spd:15, spe:9, hp:82 }, types:['gale'] },
};
const enemy = {
  hp:80, max:80, name:'灵萤', level:4, speciesId:'fluff-sparrow', element:'潮', power:17,
  speed:12, moves:[], boss:false, afflictions:[{ status:'poison', turns:2 }],
};
const start = beginWorldBattle([pet, { ...pet, id:'s2', name:'后援', hp:12, afflictions:[] }], enemy);
const snapshot = structuredClone(start);
const pulse = forecastWorldAction(start, { skill:'pulse' });
assert.equal(pulse.label, '后手');
assert.equal(pulse.allyDelta, -20);
assert.equal(pulse.foeDelta, -26);
assert.equal(pulse.charge, 2);
const guard = forecastWorldAction(start, { skill:'shelter' });
assert.equal(guard.label, '先手');
assert.equal(guard.allyDelta, 6);
assert.equal(guard.foeDelta, -5);
assert.equal(forecastWorldAction(start, { skill:'resonance' }), undefined);
const swap = forecastWorldAction(start, { swap:1 });
assert.equal(swap.swapped, true);
assert.equal(swap.allyHp, 0);
assert.equal(swap.allyDelta, -12);
const call = playWorldTurn(start, { swap:1 });
assert.equal(call.find(b => b.source === 'swap').text, '后援应声上场');
const replace = call.at(-1).state;
assert.equal(replace.result, 'replace');
const returnTurn = playWorldTurn(replace, { swap:0 });
assert.equal(returnTurn.length, 1);
assert.equal(returnTurn[0].source, 'swap');
assert.equal(returnTurn[0].text, pet.name + '接替出战');
assert.equal(returnTurn[0].state.turn, replace.turn);
const relief = forecastWorldAction(replace, { swap:0 });
assert.equal(relief.allyDelta, 0);
assert.equal(relief.foeDelta, 0);
const tickWin = forecastWorldAction({ ...start, foe:{ ...enemy, hp:1 } }, { swap:1 });
assert.equal(tickWin.label, '状态结算');
assert.equal(tickWin.result, 'won');
assert.equal(tickWin.swapped, false);
const defeated = forecastWorldAction({ ...start, team:[{ ...pet, hp:8 }] }, { skill:'pulse' });
assert.equal(defeated.label, '未出招');
assert.equal(defeated.result, 'lost');
assert.equal(defeated.charge, 1);

for (const { id, pp } of catalog.skills) {
  const team = [{ ...pet, slots:[id], uses:{ ...pet.uses, [id]:pp } }];
  const state = beginWorldBattle(team, enemy);
  const before = structuredClone(state);
  const prediction = forecastWorldAction(state, { skill:id });
  assert.ok(prediction, id);
  assert.deepEqual(state, before, 'forecast spent an action on ' + id);
  const actual = playWorldTurn(state, { skill:id }).at(-1).state;
  assert.equal(prediction.allyDelta, actual.team[0].hp - pet.hp, id);
  assert.equal(prediction.foeDelta, actual.foe.hp - enemy.hp, id);
  assert.equal(prediction.charge, actual.team[0].charge, id);
}
assert.deepEqual(start, snapshot);
console.log('PASS world forecast, initiative, status, swaps, incapacitation and', catalog.skills.length, 'skills');

const fusion = { skill:'fusion' };
const full = { ...pet, hp:50, max:100, charge:3, power:20, afflictions:[] };
const target = { ...enemy, hp:200, max:200, power:20, afflictions:[] };
assert.equal(FUSION_COST, 3);
for (const [element, speed, label, damage, hp] of [
  ['风', 9, '先手', 48, 30],
  ['潮', 9, '后手', 40, 55],
  ['潮', 16, '先手', 40, 55],
  ['岩', 9, '后手', 42, 40],
  ['岩', 16, '先手', 42, 40],
]) {
  const state = beginWorldBattle([{ ...full, element, speed }], { ...target, element });
  const before = structuredClone(state);
  const plan = forecastWorldAction(state, fusion);
  assert.equal(plan.label, label);
  assert.equal(plan.allyHp, hp);
  assert.equal(plan.foeDelta, -damage);
  assert.equal(plan.charge, 0);
  const beats = playWorldTurn(state, fusion);
  const actual = beats.at(-1).state;
  const casts = beats.filter(b => b.skill === 'fusion');
  assert.equal(casts.length, 1);
  assert.equal(casts[0].source, 'pet');
  assert.equal(casts[0].cast, fusionArt(element).name);
  assert.ok(casts[0].text.startsWith(full.name + ' · 共鸣技 · ' + casts[0].cast));
  assert.equal(beats.find(b => b.source === 'foe').guarded, element === '岩');
  assert.equal(actual.team[0].hp, plan.allyHp);
  assert.equal(actual.foe.hp, target.hp + plan.foeDelta);
  assert.equal(actual.team[0].charge, plan.charge);
  assert.deepEqual(actual.team[0].uses, full.uses);
  assert.deepEqual(playWorldTurn(actual, fusion), []);
  assert.deepEqual(state, before);
}
for (const unit of [
  { ...full, charge:2 },
  { ...full, afflictions:[{ status:'silence', turns:1 }] },
]) {
  const state = beginWorldBattle([unit], { ...enemy, hp:1 });
  assert.ok(worldSkillUnavailable(state, 'fusion'));
  assert.equal(forecastWorldAction(state, fusion), undefined);
  assert.deepEqual(playWorldTurn(state, fusion), []);
}
const asleep = beginWorldBattle([{ ...full, element:'岩', afflictions:[{ status:'sleep', turns:1 }] }], { ...target, element:'岩' });
const skipped = forecastWorldAction(asleep, fusion);
assert.equal(playWorldTurn(asleep, fusion).some(b => b.skill === 'fusion'), false);
assert.equal(skipped.label, '未出招');
assert.equal(skipped.charge, 3);
assert.equal(skipped.allyHp, 30);
assert.equal(skipped.foeDelta, 0);
const ready = beginWorldBattle([full, { ...full, id:'s2', charge:1 }], target);
const incoming = playWorldTurn(ready, { swap:1 }).at(-1).state;
assert.equal(forecastWorldAction(incoming, fusion), undefined);
assert.equal(incoming.team[0].charge, 3);
const back = playWorldTurn(incoming, { swap:0 }).at(-1).state;
assert.equal(forecastWorldAction(back, fusion).charge, 0);
assert.equal(forecastWorldAction(back, { skill:'resonance' }).charge, 1);
const capped = beginWorldBattle([{ ...full, element:'潮', hp:95, speed:16 }], { ...target, hp:10 });
assert.equal(forecastWorldAction(capped, fusion).allyHp, 100);
assert.equal(forecastWorldAction(capped, fusion).result, 'won');
console.log('PASS world resonance arts, three elements, cost, silence, sleep, swap, healing cap and forecast parity');
