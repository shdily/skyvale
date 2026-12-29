// Node 24, run from web/ with node --single-threaded scripts/qa/action-moves.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, context);
    if (!/\.(ts|json)$/.test(id)) id += '.ts';
    if (id.endsWith('.json')) return { ...next(id, context), importAttributes:{ type:'json' } };
    return next(id, context);
  },
});
const load = path => import(new URL('world/' + path + '.ts', src));
const { playerMoves } = await load('combat/actionMoves');
const { ActionEngine } = await load('combat/actionEngine');
const { enemyPlan } = await load('combat/actionAI');
const { SKILLS } = await load('combat/battleMechanics');
const { species, prepareFighter, equipSlots, elementalMovesForElement } = await load('combat/petBattle');
const { EXPANDED_SPECIES, moveDefById } = await load('rpg/petStats');
const { newPet } = await load('rpg/petBreeding');
const { prepareRosterFighter } = await load('rpg/rosterFighter');
const { LOADOUT_SIZE, emptyLoadout, equipSkill, autoEquip, readLoadout } = await load('rpg/skillLoadout');
const { createSkillBook, learnSkill, readSkillBook } = await load('rpg/skillLearning');
const { treeOf } = await load('rpg/skillTree');
const { MAX_SKILL_LEVEL } = await load('rpg/skillUpgrade');
const { statusInfo } = await load('combat/statusEffects');
hooks.deregister();

const shapes = new Set(), signatures = new Set(), slots = new Set();
const core = ['pulse','signature','shelter','resonance'];
assert.equal(LOADOUT_SIZE,4);
let bookCasts = 0;
const asSeed = fighter => ({ ...fighter, fighter });
function check(seed) {
  const before = structuredClone(seed);
  const moves = playerMoves(seed);
  assert.deepEqual(moves, playerMoves(seed), seed.id + ' deterministic');
  assert.deepEqual(seed, before, seed.id + ' unchanged');
  assert.ok(moves.length >= 4 && moves.length <= core.length + LOADOUT_SIZE);
  assert.deepEqual(moves.slice(0, 4).map(m => m.id), core);
  assert.equal(new Set(moves.map(m => m.id)).size, moves.length, seed.id + ' duplicate');
  assert.equal(moves[0].shape, 'bolt');
  assert.equal(moves[0].power, 1);
  assert.ok(moves[0].cd < .92 && !moves[0].cost);
  assert.equal(moves[2].shape, 'guard');
  assert.ok(moves[2].restore === .16 && moves[2].cd >= 5);
  assert.ok(moves[3].power >= 3 && moves[3].cost === 75);
  for (const m of moves) {
    const note = seed.id + ' / ' + m.id;
    assert.ok(m.name && m.description && !/回合|合体/.test(m.description), note);
    assert.ok(['风','潮','岩'].includes(m.element), note);
    assert.ok(!m.status || Object.hasOwn(statusInfo, m.status), note);
    for (const field of ['power','windup','recovery','cd','range','radius','breakPower']) {
      assert.ok(Number.isFinite(m[field]) && m[field] >= 0, note + ' ' + field);
    }
    assert.ok(m.windup > 0 && m.recovery > 0 && m.cd > m.windup + m.recovery, note);
    if (m.cost != null) assert.ok(m.cost > 0 && m.cost <= (m.id === 'resonance' ? 100 : 30), note);
    if (m.shape === 'guard' || m.shape === 'heal') {
      assert.ok(m.power === 0 && m.restore > 0 && m.restore <= .25, note);
    } else {
      assert.ok(m.power > 0 && m.power <= 3.1 && m.breakPower > 0, note);
      assert.ok(m.radius > 0 && (m.range > 0 || m.shape === 'disk'), note);
      if (m.shape === 'arc') assert.ok(m.angle > 0 && m.angle < Math.PI * 2, note);
      if (m.shape === 'bolt') assert.ok(m.speed > 0, note);
      if (m.restore) assert.ok(m.restore <= .12, note);
    }
    shapes.add(m.shape);
  }
  return moves;
}

assert.equal(Object.keys(species).length, 13);
for (const [id, [element, name]] of Object.entries(species)) {
  const prepare = rank => prepareFighter({ companions:{ [id]:rank }, maxShield:100, cannonDamage:22, level:8 }, id);
  const base = check(asSeed(prepare(1)));
  const mature = prepare(3);
  const grown = check(asSeed(mature));
  assert.equal(grown[1].name, name);
  assert.ok(grown[1].power > base[1].power, id);
  signatures.add(name);
  const ids = elementalMovesForElement(element).map(m => m.id);
  for (let i = 0; i < ids.length; i += 2) {
    const fighter = equipSlots(mature, ids.slice(i, i+2));
    const equipped = check(asSeed(fighter)).slice(4).map(m => m.id);
    assert.deepEqual(equipped, fighter.slots);
    equipped.forEach(id => slots.add(id));
  }
}
assert.equal(slots.size, 12);
assert.equal(EXPANDED_SPECIES.length, 87);
for (const s of EXPANDED_SPECIES) {
  const pet = newPet(s.id, s.dex, { level:25 });
  assert.ok(pet, s.id);
  const fighter = prepareRosterFighter(pet);
  const moves = check(asSeed(fighter));
  assert.equal(moves[1].name, moveDefById(s.signature).name, s.id);
  signatures.add(moves[1].name);
  assert.deepEqual(moves.slice(4).map(m => m.id), fighter.slots, s.id);
  const foe = { id:'foe', speciesId:s.id, element:s.element, moves:[s.signature, ...s.moves] };
  assert.deepEqual(check(foe), moves, s.id + ' same moves on either side');
  assert.deepEqual(playerMoves({ id:s.id, element:s.element }), moves, s.id + ' species only');

  // Regression: the three starting skills used to auto-equip correctly but
  // the last one never reached the battle. Add a fourth and reload the book.
  const initial = createSkillBook(pet.uid, s.id, pet.level);
  const auto = autoEquip(emptyLoadout(pet.uid), initial.known, s.id);
  assert.ok(auto.ok);
  const first = check(asSeed(prepareRosterFighter(pet,auto.loadout,initial)));
  assert.deepEqual(first.slice(4).map(m=>m.id),auto.loadout.slots.filter(Boolean));
  const next = treeOf(s.id).nodes.find(n=>n.minLevel<=pet.level && !initial.known.includes(n.skillId));
  assert.ok(next,s.id);
  const learnt = learnSkill(initial,{level:pet.level,unlockedNodes:[next.id]},next.skillId);
  assert.ok(learnt.ok,s.id+' '+learnt.reason);
  const fourth = equipSkill(auto.loadout,3,next.skillId,learnt.book.known);
  assert.ok(fourth.ok);
  const saved = JSON.parse(JSON.stringify({book:learnt.book,loadout:fourth.loadout}));
  const book = readSkillBook(saved.book,pet.uid,s.id);
  const loadout = readLoadout(saved.loadout,pet.uid);
  const equipped = prepareRosterFighter(pet,loadout,book,{levels:{[next.skillId]:8}});
  const ids = [...core,...loadout.slots];
  assert.equal(new Set(ids).size,8,s.id);
  assert.deepEqual(check(asSeed(equipped)).map(m=>m.id),ids,s.id+' restored');
  for (let index=4;index<=7;index++) {
    const seed=asSeed(equipped);
    const loop=new ActionEngine({mode:'wild',title:s.name,seed:s.dex,team:[seed],foes:[seed]});
    const state=loop.state, actor=state.player.team[0], opponent=state.foe.team[0];
    assert.deepEqual(opponent.skills.map(m=>m.id),ids,s.id+' opponent');
    assert.deepEqual(actor.cooldowns,[0,0,0,0,0,0,0,0]);
    // Give the real AI only this slot, close enough to attack and low
    // enough to use support. Check that none are unreachable by index.
    state.foe.z=state.player.z-2.1;
    opponent.hp=Math.ceil(opponent.max*.25);
    opponent.cooldowns.fill(9);
    opponent.cooldowns[index]=0;
    assert.equal(enemyPlan(state,index).index,index,s.id+' AI '+index);
    actor.energy=100;
    actor.hp--;
    const command={kind:'skill',index};
    assert.ok(loop.command(command),s.id+' cast '+index);
    assert.equal(state.player.cast.move.id,ids[index]);
    assert.equal(actor.energy,100-(actor.skills[index].cost??0));
    assert.deepEqual(actor.cooldowns.map(cd=>cd>0),ids.map((_,i)=>i===index));
    assert.equal(loop.command(command),false,'duplicate cast');
    loop.advance(actor.skills[index].windup+.02);
    assert.equal(state.player.cast,null);
    bookCasts++;
  }
}
assert.equal(signatures.size, 30);
assert.equal(SKILLS.length, 48);
const pet = newPet(EXPANDED_SPECIES[0].id, 123, { level:40 });
for (const { id, name } of SKILLS) {
  const known = [id];
  const { ok, loadout } = equipSkill(emptyLoadout(pet.uid), 2, id, known);
  assert.ok(ok, id);
  let previous;
  for (let level = 1; level <= MAX_SKILL_LEVEL; level++) {
    const fighter = prepareRosterFighter(pet, loadout, { known }, { levels:{ [id]:level } });
    const moves = check(asSeed(fighter));
    const m = moves[4];
    assert.deepEqual(playerMoves(fighter), moves, id + ' direct roster fighter');
    assert.equal(moves.length, 5);
    assert.equal(m.id, id);
    assert.equal(m.name, name);
    if (previous) {
      assert.ok(m.power > previous.power || m.restore > previous.restore || m.cd < previous.cd, id + ' level ' + level);
      assert.ok(m.cost === previous.cost && m.windup === previous.windup, id);
    }
    previous = m;
  }
}
const a = SKILLS[0].id, b = SKILLS[1].id, c = SKILLS[2].id;
const raw = { id:'visitor', element:'风', moves:['constructor','toString','__proto__','missing',null,'signature',a,a,b,c] };
assert.deepEqual(check(raw).map(m => m.id), [...core,a,b,c]);
const d=SKILLS[3].id;
assert.deepEqual(check({ ...raw,moves:[b,null,b,'shelter',c,a,d,SKILLS[4].id] }).map(m=>m.id),[...core,b,c,a,d]);
assert.deepEqual(check({ ...raw,moves:[],fighter:{slots:[null,c,c,a]} }).map(m=>m.id),[...core,c,a]);
assert.deepEqual(check({ ...raw,moves:[],meta:{known:[a,b,c,d]} }).map(m=>m.id),core);
const nested = { ...raw, fighter:{ slots:[c,b,a], meta:{ known:[a,c], skillLevels:{ [a]:Infinity, [c]:9000 } } } };
const chosen = check(nested);
assert.deepEqual(chosen.slice(4).map(m => m.id), [c,a]);
assert.equal(chosen[5].power, playerMoves(raw)[4].power);
assert.equal(chosen[4].power, playerMoves({ ...raw, moves:[c], meta:{ skillLevels:{ [c]:MAX_SKILL_LEVEL } } })[4].power);
chosen[0].radius = 99;
assert.equal(playerMoves(nested)[0].radius, .6, 'independent mutable casts');
assert.deepEqual([...shapes].sort(), ['arc','bolt','dash','disk','guard','heal','line']);
console.log('action-moves OK', {
  companions:Object.keys(species).length, wildlife:EXPANDED_SPECIES.length,
  signatures:signatures.size, elementalSlots:slots.size, shapes:shapes.size,
  equippedLevels:SKILLS.length * MAX_SKILL_LEVEL, bookCasts,
});
