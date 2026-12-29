// Node 24, CPU only. Import the real game transaction with a private in-memory save.
// Run from web/ with node --single-threaded scripts/qa/expanded-dex.mjs
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, context);
    if (!/\.(ts|tsx|css|json)$/.test(id)) id += '.ts';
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
    else if (file.endsWith('.css')) source = '';
    // The dialog portal and portraits require no DOM or rendering assets in this test.
    else if (file === 'ui/components.ts') source = 'export function Dialog({children}){return children} export const Button=Dialog';
    else if (file === 'world/ui/SpeciesPortrait.ts') source = 'export function SpeciesPortrait(){return null}';
    else if (file === 'world/ui/PetDexModal.tsx' || file === 'world/ui/CareResponse.ts') {
      const dex = file === 'world/ui/PetDexModal.tsx';
      const text = readFileSync(new URL(dex ? url : url+'x'),'utf8')+
        (dex?'\nexport { DexDetailView, selectEntries };':'');
      source = ts.transpileModule(text, {
        fileName:dex?file:file+"x", compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022},
      }).outputText;
    } else {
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
  const game = await import('../../src/app/gameState.ts');
  const stats = await import('../../src/world/rpg/petStats.ts');
  const dex = await import('../../src/world/rpg/petDex.ts');
  const field = await import('../../src/world/rpg/wildEncounter.ts');
  const { PetDexModal, DexDetailView, selectEntries } = await import('../../src/world/ui/PetDexModal.tsx');
  const species = stats.EXPANDED_SPECIES;
  const original = species.filter(s => s.dex <= 64);
  const additions = species.filter(s => s.dex >= 65);
  const status = (state, id) => dex.milestoneStatuses(state).find(row => row.milestone.id === id);
  const captures = list => Object.fromEntries(list.map(s => [s.id, {caught:true, captures:1}]));
  const reload = state => dex.readDexState(JSON.parse(JSON.stringify(state)));

  assert.deepEqual(species.map(s => s.dex), Array.from({length:87}, (_,i) => 14+i));
  assert.equal(new Set(species.map(s => s.id)).size, 87);
  assert.deepEqual([original.length,additions.length,field.FIELD_REGIONS.length], [51,36,9]);
  // Reproduce the pre-expansion curve independently, including its capped final level.
  const peer = {common:26,rare:36,epic:45,legendary:55};
  const oldXp = level => level <= 1 ? 0 : Math.round(24 * Math.pow(level,2.35));
  let xpChecks = 0;
  for (const s of species) {
    const index = s.dex <= 64 ? s.dex : peer[s.rarity];
    assert.equal(original.find(o => o.dex===index)?.rarity,s.rarity);
    for (let level = 1; level <= 50; level++) {
      const step = Math.min(level,49);
      const wins = 4 + 6 * Math.pow((level-1)/49,1.5);
      const expected = Math.round((oldXp(step+1)-oldXp(step))/wins * (1 + .06 * Math.min(index,51)/51));
      assert.equal(stats.battleExpGain(s.dex,level),expected,s.id+' level '+level);
      xpChecks++;
    }
  }
  const slots = field.FIELD_REGIONS.flatMap(r => r.slots.map(slot => slot.speciesId));
  assert.deepEqual([...slots].sort(), species.map(s => s.id).sort(), 'each species needs one home range');
  const empty = dex.emptyDexState();
  let full = empty;
  for (const s of species) {
    const seen = dex.markSeen(full, s.id, 111);
    const caught = dex.markCaught(seen.state, s.id, {level:99, ivTotal:500}, 222);
    assert.ok(seen.isNew && caught.isNew);
    assert.equal(seen.state.entries[s.id].caught, false);
    assert.equal(caught.state.entries[s.id].maxLevel, stats.LEVEL_CAP);
    full = caught.state;
  }
  full = reload(full);
  const progress = dex.dexProgress(full);
  assert.deepEqual([progress.total,progress.seen,progress.caught,progress.percent], [87,87,87,100]);
  assert.deepEqual(Object.values(progress.byElement).map(row => row.caught), [30,30,27]);
  assert.equal(progress.byRarity.legendary.caught,10);
  const entries = dex.dexEntries(full);
  const filters = {status:'all',element:'all',region:'all',rarity:'all',sort:'dex'};
  for (const area of field.FIELD_REGIONS) {
    const n = area.slots.length;
    assert.deepEqual(progress.byRegion[area.id], {total:n,caught:n,seen:n}, area.id);
    assert.equal(selectEntries(entries,{...filters,region:area.id}).length,n);
    for (const rarity of Object.keys(progress.byRarity)) {
      const selected = selectEntries(entries,{...filters,region:area.id,rarity,status:'caught'});
      const expected = area.slots.map(slot => stats.expandedSpeciesById(slot.speciesId))
        .filter(s => s.rarity===rarity).map(s => s.id).sort();
      assert.deepEqual(selected.map(row => row.species.id).sort(),expected,area.id+' '+rarity);
    }
  }
  const first = dex.markSeen(empty,additions[0].id).state;
  const some = dex.dexEntries(dex.markCaught(first,additions[1].id).state);
  assert.deepEqual(['seen','caught','missing'].map(status => selectEntries(some,{...filters,status}).length),[1,1,85]);
  for (const sort of ['height','weight']) {
    const sorted = selectEntries(entries,{...filters,sort});
    assert.ok(sorted.every((row,i) => !i || row.species[sort] <= sorted[i-1].species[sort]),sort);
    assert.deepEqual(selectEntries(some,{...filters,sort}).slice(2),some.filter(e => !e.seen));
  }
  assert.deepEqual(entries.map(e => e.species.dex),species.map(s => s.dex));
  for (const s of species) {
    const detail = dex.dexDetail(full,s.id);
    const slot = field.speciesSlot(s.id);
    assert.ok(slot && field.regionById(detail.regionId),s.id);
    assert.ok(s.height > 0 && s.weight > 0,s.id);
    if (s.dex >= 65) {
      assert.equal(s.native.regionId,detail.regionId);
      assert.deepEqual(s.native.level,[slot.minLevel,slot.maxLevel],s.id);
    }
    assert.deepEqual(detail.moves.map(m => m.id), [...s.moves,s.signature],s.id);
    assert.deepEqual(detail.chain,stats.speciesChain(s.id),s.id);
    const parents = species.filter(p => p.evolvesTo === s.id).map(p => p.id);
    const routes = new Set();
    for (const path of detail.chains) {
      assert.ok(path.includes(s.id) && new Set(path).size === path.length,s.id);
      path.slice(1).forEach((to,i) => assert.equal(stats.nextEvolution(path[i]).to,to));
      if (path.indexOf(s.id)>0) routes.add(path[path.indexOf(s.id)-1]);
    }
    assert.deepEqual(routes,new Set(parents),s.id);
    const html = renderToStaticMarkup(createElement(DexDetailView,{detail,dex:full}));
    for (const label of [s.name,s.habitat,s.height+' m',s.weight+' kg','野外偶遇概率',field.regionById(detail.regionId).name]) {
      assert.ok(html.includes(label),s.id+' missing '+label);
    }
    assert.equal(html.includes('仅在水岸'),field.requiresWater(s.id),s.id);
    if (s.dex===86) assert.ok(html.includes('1.65 m') && html.includes('20 m'));
    const hidden = renderToStaticMarkup(createElement(DexDetailView,{detail:dex.dexDetail(empty,s.id),dex:empty}));
    assert.ok(!hidden.includes(s.name) && !hidden.includes('体重'),s.id+' revealed before discovery');
  }
  const modal = renderToStaticMarkup(createElement(PetDexModal,{dex:full,onClose(){}}));
  assert.equal(modal.match(/role="option"/g)?.length,87);
  for (const region of field.FIELD_REGIONS) assert.ok(modal.includes(region.name));
  assert.ok(modal.includes('按稀有度筛选') && modal.includes('图鉴排序'));

  const legacyIds = ['wind-all','tide-all','rock-all','dex-complete'];
  const expected = {'first-catch':20,'dex-5':40,'dex-12':80,'wind-all':60,'tide-all':60,
    'rock-all':60,'dex-25':120,'legend-3':150,'dex-40':200,'dex-complete':500};
  const rewards = Object.fromEntries(dex.DEX_MILESTONES.map(m => [m.id,m.reward.cores]));
  assert.deepEqual(rewards,expected);
  assert.deepEqual(legacyIds.map(id => status(full,id).milestone.count),[30,30,27,87]);
  assert.ok(dex.milestoneStatuses(full).every(row => row.reached && !row.claimed));
  const legacy = {version:1,entries:captures(original)};
  const fresh = reload({...empty,entries:legacy.entries});
  for (const id of legacyIds) assert.equal(dex.claimMilestone(fresh,id),null,'fresh save '+id);
  for (const version of [undefined,0,1]) {
    const migrated = reload(reload({...legacy,version}));
    assert.equal(dex.dexProgress(migrated).caught,51,'no fabricated catches');
    for (const id of legacyIds) assert.ok(dex.claimMilestone(migrated,id),'old unclaimed '+id);
  }
  const gap = original.find(s => s.element==='风');
  const replacement = additions.find(s => s.element==='风');
  const mixed = captures([...original.filter(s => s !== gap),replacement]);
  const partial = reload({version:1,entries:mixed});
  assert.deepEqual(partial.legacyEarned,['tide-all','rock-all']);
  assert.equal(dex.claimMilestone(reload({...partial,legacyEarned:legacyIds}),'wind-all'),null);
  const late = reload(dex.markCaught(partial,gap.id).state);
  for (const id of ['wind-all','dex-complete']) assert.equal(dex.claimMilestone(late,id),null);
  const claimed = reload({...legacy,claimed:[...legacyIds,...legacyIds,'bad']});
  assert.deepEqual(claimed.claimed,legacyIds);
  for (const id of legacyIds) {
    assert.ok(status(claimed,id).reached);
    assert.equal(dex.claimMilestone(claimed,id),null);
  }

  // A real sighting writes the migrated save before any rewards are claimed.
  save.seed({cores:0,inventory:{},petDex:legacy});
  assert.ok(game.recordWildSighting(additions[0].id).isNew);
  assert.equal(save.game.petDex.version,dex.DEX_VERSION);
  assert.equal(save.game.petDex.legacyEarned.length,4);
  for (const [id,amount] of Object.entries(expected)) {
    const before = save.writes;
    assert.equal(game.claimDexMilestone(id).coresGained,amount,id);
    assert.equal(game.claimDexMilestone(id).ok,false,id);
    assert.equal(save.writes,before+1,id);
  }
  assert.equal(save.game.cores,1290);
  assert.equal(save.game.petDex.legacyEarned,undefined);
  for (const item of ['bell-resonance','pattern-wind','pattern-tide','pattern-rock','bell-strong','seal-boss']) {
    assert.equal(save.game.inventory[item],1,item);
  }
  for (const s of additions) assert.ok(game.recordPetCapture(s.id).isNew,s.id);
  assert.equal(dex.dexProgress(game.readGame().petDex).caught,87);
  for (const id of legacyIds) assert.equal(game.claimDexMilestone(id).ok,false,id);
  assert.equal(save.game.cores,1290);
  console.log(JSON.stringify({ok:true,species:87,regions:9,regionRarityPairs:36,details:87,hidden:87,legacyClaims:10,cores:1290,xpChecks}));
} finally {
  hooks.deregister();
}
