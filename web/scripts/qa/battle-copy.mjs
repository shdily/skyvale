// node --single-threaded scripts/qa/battle-copy.mjs
// Render the two move lists against the species and attacks used by a live match.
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

const { AlbumBattleMoves } = await import('@/world/ui/PartnerAlbum');
const { DexBattleMoves } = await import('@/world/ui/PetDexModal');
const { EXPANDED_SPECIES } = await import('@/world/rpg/petStats');
const { newPet } = await import('@/world/rpg/petBreeding');
const { dexDetail, markCaught, emptyDexState } = await import('@/world/rpg/petDex');
const { prepareRosterFighter } = await import('@/world/rpg/rosterFighter');
const { ActionEngine } = await import('@/world/combat/actionEngine');
const { species, prepareFighter } = await import('@/world/combat/petBattle');
const { TRAINERS, beginTrainerBattle } = await import('@/world/rpg/trainerBattle');
const { GYMS } = await import('@/world/rpg/gymChallenge');
const { statusInfo } = await import('@/world/combat/statusEffects');
const { trainerMatch, wildMatch } = await import('@/world/combat/actionMatches');
const { beginWorldBattle, spawnWildFoe } = await import('@/world/combat/worldBattle');
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const { getGameSnapshot } = await import('@/app/gameState');
const { ruleForGym } = await import('@/world/rpg/gymRules');
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const stale = /回合|击掌|抢先出手|[三3]点共鸣|伤害减半|抵挡.*80%/;
const game = { ...getGameSnapshot(), level:2 };
const match = id => ({ ...trainerMatch(beginTrainerBattle(id, game)), seed:39 });
const tide = match('npc-gym-tide');
const cast = index => ({ kind:'skill', index });
const newDuel = () => new ActionEngine(tide);
const active = engine => engine.state.player.team[engine.state.player.active];

for (const trainer of TRAINERS) {
  const duel = new ActionEngine(match(trainer.id));
  assert.equal(duel.state.foe.team.length, trainer.team.length);
  for (const line of Object.values(trainer.dialogue)) assert.doesNotMatch(line, stale);
}
for (const gym of GYMS) {
  assert.doesNotMatch(ruleForGym(gym.id).desc, stale);
  for (const line of Object.values(gym.leader.dialogue)) assert.doesNotMatch(line, stale);
}
assert.equal(TRAINERS.find(t => t.id === 'wanderer-deep').dialogue.victory,
  '星星总要走上一夜，别急着一出手就分出胜负。');
const hint = TRAINERS.find(t => t.id === 'npc-gym-tide').dialogue.victory;
assert.match(hint, /精准闪避.*75\s*点.*第三招.*共鸣技/);

// Reach the threshold using real inputs, including a second duel with a perfect dodge.
const duel = newDuel();
const unit = active(duel);
for (let i = 1; i <= 6; i++) {
  assert.equal(duel.command(cast(3)), false);
  assert.ok(duel.command(cast(0)));
  duel.advance(.65);
  assert.equal(unit.energy, 13 * i);
}
assert.ok(duel.command(cast(3)));
assert.equal(unit.energy, 3);
assert.equal(unit.cooldowns[3], 7);
assert.equal(duel.state.player.cast.move.windup, .47);
assert.ok(duel.command({ kind:'dodge' }));
assert.equal(unit.energy, 3, 'cancelling a strike must not refund the cost');
const roll = newDuel();
roll.advance(1.08);
assert.ok(roll.command({ kind:'dodge' }));
roll.advance(.35);
assert.equal(roll.state.perfect, 1);
assert.equal(active(roll).energy, 22);

// Exercise the exact energy boundary and control locks independently of enemy timing.
for (const status of ['freeze', 'sleep', 'silence', null]) {
  const engine = newDuel();
  const pet = active(engine);
  pet.energy = 74;
  assert.equal(engine.command(cast(3)), false);
  pet.energy = 75;
  if (status) pet.afflictions.push({ status, end:2 });
  assert.equal(engine.command(cast(3)), !status);
  assert.equal(pet.energy, status ? 75 : 0);
}

for (const id of Object.keys(species)) {
  const fighter = prepareFighter({ ...game, companions:{ ...game.companions, [id]:2 } }, id);
  const engine = new ActionEngine({ ...tide, team:[{ ...fighter, fighter }] });
  const pet = active(engine);
  const html = render(AlbumBattleMoves, { fighter });
  const rows = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map(m => text(m[1]));
  assert.equal(rows.length, 4, id);
  for (const action of pet.skills.slice(0, 4)) {
    const row = rows.find(r => r.includes(action.name));
    assert.ok(row, action.name);
    assert.doesNotMatch(row, stale);
    if (action.id === 'pulse') assert.match(row, /13 点能量/);
    else {
      assert.ok(row.includes(action.description) && row.includes('冷却 ' + action.cd + ' 秒'), row);
      if (action.id === 'resonance') {
        assert.equal(action.cost, 75);
        assert.match(row, /共鸣技.*第三招或按 3.*消耗 75 点能量/);
      }
    }
  }
  assert.ok(engine.command(cast(2)));
  engine.advance(.1);
  assert.equal(pet.shield, Math.round(.16 * pet.max));
}

const checked = new Set();
let rows = 0;
for (const { id, signature } of EXPANDED_SPECIES) {
  const detail = dexDetail(markCaught(emptyDexState(), id).state, id);
  const pet = newPet(id, 23, { level:34 });
  const fighter = prepareRosterFighter(pet);
  const foe = spawnWildFoe({ speciesId:id, level:34, seed:23, ivs:pet.ivs });
  const engine = new ActionEngine(wildMatch(beginWorldBattle([fighter], foe)));
  const html = render(DexBattleMoves, detail);
  const cards = [...html.matchAll(/<div class="pet-album__move">([\s\S]*?)<\/div>/g)].map(m => text(m[1]));
  assert.equal(cards.length, detail.moves.length, id);
  for (const move of detail.moves) {
    const action = active(engine).skills.find(a => a.id === (move.id === signature ? 'signature' : move.id));
    const card = cards.find(row => row.includes(move.name));
    assert.ok(action && card, id + '/' + move.id);
    assert.equal(card.includes('招牌招式'), move.id === signature, card);
    assert.doesNotMatch(card, stale);
    if (action.power) assert.ok(card.endsWith('威力 ×' + action.power), id + ' ' + card);
    if (action.restore) assert.ok(card.includes(Math.round(100 * action.restore) + '%'), id + ' ' + card);
    if (action.status) assert.ok(card.includes(statusInfo[action.status].name), id + ' ' + card);
    if (action.shape === 'heal' || action.shape === 'guard') {
      const check = new ActionEngine(engine.state.match);
      const target = active(check);
      const before = target.hp = Math.ceil(target.max / 2);
      const index = active(engine).skills.indexOf(action);
      target.energy = 100;
      assert.ok(check.command(cast(index)));
      check.advance(.4);
      const amount = target.shield || target.hp - before;
      assert.equal(amount, Math.round(action.restore * target.max), card);
      assert.equal(target.energy, 100 - (action.cost ?? 0), card);
    }
    checked.add(move.id);
    rows++;
  }
}
assert.ok(checked.size >= 32);
hooks.deregister();
console.log(JSON.stringify({ trainers:TRAINERS.length, gyms:GYMS.length, travelling:Object.keys(species).length,
  wildlife:EXPANDED_SPECIES.length, moves:checked.size, rows, resonanceSpent:78 - unit.energy, perfect:active(roll).energy }));
