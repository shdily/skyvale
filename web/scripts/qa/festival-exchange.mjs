// Node 24, CPU only. Import the real game transaction with a private in-memory save.
// Run from web/ with node --single-threaded scripts/qa/festival-exchange.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, context);
    if (!/\.(ts|json)$/.test(id)) id += '.ts';
    return { url:id, format:'module', importAttributes:{}, shortCircuit:true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    const file = url.slice(src.href.length);
    let source;
    if (file === 'app/appSave.ts') {
      source = `
        export let game, writes;
        export function seed(value) { game = structuredClone(value); writes = 0; }
        export function readSaveRecord(key) { if (key === 'game') return game; }
        export function writeSaveRecord(key, value) {
          if (key !== 'game') throw Error('Unexpected save slot');
          game = structuredClone(value);
          writes++;
        }
      `;
    } else if (file === 'app/playtest.ts') source = 'export const playtest = false';
    else {
      const text = readFileSync(new URL(url), 'utf8');
      source = file.endsWith('.json')
        ? 'const data=' + text + ';export default data;export const {palettes}=data;'
        : stripTypeScriptTypes(text, {mode:'transform',sourceUrl:url});
    }
    return { format:'module', source, shortCircuit:true };
  },
});

try {
  const save = await import('../../src/app/appSave.ts');
  const { finishCommission, refreshGameState, getGameSnapshot } = await import('../../src/app/gameState.ts');
  const { FESTIVAL_GOODS, ALL_SEALS, readTownLife } = await import('../../src/world/rpg/townLife.ts');
  const { ITEM_STACK_MAX, countItem } = await import('../../src/world/state/items.ts');
  const { default: trainers } = await import('../../src/world/rpg/trainerContent.json');

  function reset(value) {
    save.seed(value);
    refreshGameState();
  }
  function reject(proof, message) {
    const before = structuredClone(save.game);
    const writes = save.writes;
    const result = finishCommission(proof);
    assert.equal(result.ok, false, proof.item);
    assert.equal(result.reward, undefined);
    assert.match(result.message, message);
    assert.equal(save.writes, writes, 'a rejected transaction wrote the save');
    assert.deepEqual(save.game, before, 'a rejected transaction changed inventory or receipts');
  }

  assert.equal(FESTIVAL_GOODS.length, 7);
  const full = Object.fromEntries(FESTIVAL_GOODS.map(g => [g.id, ITEM_STACK_MAX]));
  reset({inventory:full, townLife:{tickets:41}});
  for (const {id} of FESTIVAL_GOODS) reject({job:'exchange', item:id}, /已满/);
  assert.equal(save.game.townLife.tickets, 41);
  assert.equal(save.writes, 0);

  for (const {id,cost} of FESTIVAL_GOODS) {
    const proof = {job:'exchange', item:id};
    reset({inventory:{[id]:ITEM_STACK_MAX-1}, townLife:{tickets:cost-1}});
    reject(proof, /集市券不足/);
    // The second click still has enough tickets but no capacity.
    reset({inventory:{[id]:ITEM_STACK_MAX-1}, townLife:{tickets:cost*2}});
    const result = finishCommission(proof);
    assert.equal(result.ok, true);
    assert.equal(result.reward.item, id);
    reject(proof, /已满/);
    assert.equal(save.writes, 1);
    assert.equal(save.game.townLife.tickets, cost);
    assert.equal(countItem(save.game.inventory,id), ITEM_STACK_MAX);
    assert.equal(countItem(getGameSnapshot().inventory,id), ITEM_STACK_MAX);
    // Exact funds, spare capacity. A second tap must fail on price alone.
    reset({inventory:{}, townLife:{tickets:cost}});
    assert.equal(finishCommission(proof).ok, true);
    reject(proof, /集市券不足/);
    assert.equal(save.game.townLife.tickets, 0);
    assert.equal(countItem(save.game.inventory,id), 1);
    assert.equal(save.writes, 1);
  }

  reset({inventory:{}, cores:0, xp:0, defeatedEnemies:{[trainers.trainers[0].id]:true},
    petDex:{entries:{'mist-fox':{caught:true}}}, townLife:readTownLife({sightings:['mist-fox','fluff-sparrow']})});
  for (const job of ALL_SEALS) {
    const proof = {job, score:9};
    assert.ok(finishCommission(proof).reward, job);
    assert.equal(finishCommission(proof).reward, undefined, 'duplicate commission reward '+job);
  }
  const stamped = structuredClone(save.game.townLife);
  assert.equal(Object.keys(stamped.seals).length, 12);
  assert.deepEqual([stamped.tickets,save.game.cores,save.game.xp], [41,414,820]);
  for (const {id} of FESTIVAL_GOODS) {
    const prior = countItem(save.game.inventory,id);
    assert.equal(finishCommission({job:'exchange',item:id}).ok, true, id);
    assert.equal(countItem(save.game.inventory,id), prior+1);
  }
  assert.deepEqual(save.game.townLife, {...stamped,tickets:14});
  assert.deepEqual([save.game.cores,save.game.xp], [414,820]);
  console.log(JSON.stringify({ok:true, goods:7, full:7, insufficient:7, doubleTaps:14, seals:12, tickets:[41,14]}));
} finally {
  hooks.deregister();
}
