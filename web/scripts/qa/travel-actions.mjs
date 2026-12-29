// Run from web/ with a local playtest or production URL. Optionally pass
// chart-warps' warps.json to compare landings across all travel controls.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const url = new URL(process.argv[2]);
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest', '0');
url.hash = '/world';
const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: [
    "export { WORLD_ISLANDS } from './src/world/graph/worldContent'",
    "export { CITY_VISITS } from './src/world/graph/cityGuide'",
    "export { FRONTIER_SITES } from './src/world/graph/outerRanges'",
    "export { RIDGE_HIKE } from './src/world/rpg/ridgeHike'",
    "export { expandedSpeciesById, EXPANDED_SPECIES } from './src/world/rpg/petStats'",
    "export { ROAMING_SPOTS } from './src/world/render/roamingCatalog'",
    "export { weatherAt } from './src/world/render/regionalSky'",
    "export { availableIn, speciesSlot } from './src/world/rpg/wildEncounter'",
  ].join(';') },
  platform:'node', bundle:true, format:'esm', write:false,
  define: { 'import.meta.env.DEV':'false', 'import.meta.env.MODE':'"production"' },
});
const map = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const roster=new Set(map.EXPANDED_SPECIES.map(s=>s.id));
assert.equal(roster.size,87);
assert.equal(map.ROAMING_SPOTS.length,68);
assert.equal(new Set(map.ROAMING_SPOTS.map(s=>s.speciesId)).size,51);
const chart = process.argv[3] ? JSON.parse(await readFile(process.argv[3], 'utf8')).rows : [];
const landings = new Map(chart.map(row => [row.id,row.after]));
const browser = await chromium.launch({ channel:'chrome' });
const page = await browser.newPage({ viewport:{ width:1280, height:720 } });
page.setDefaultTimeout(6000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
async function checkLanding({id,x,z}, reach, prompt) {
  await page.locator('.world[data-phase="cruising"]').waitFor();
  if (prompt) await page.locator('.world__interact-prompt').filter({hasText:prompt}).waitFor();
  await page.waitForFunction(({x,z,reach}) => {
    const feet = window.__worldPerf;
    return Math.hypot(feet.x-x,feet.z-z) <= reach;
  }, {x,z,reach});
  const feet = await page.evaluate(() => ({ x:window.__worldPerf.x, z:window.__worldPerf.z }));
  for (const [other, p] of landings) {
    const distance = Math.hypot(feet.x-p.x,feet.z-p.z);
    if (other === id) assert.ok(distance < .1,id+' changed landing');
    else assert.ok(distance > 1,id+' overlaps '+other);
  }
  landings.set(id,feet);
  console.log(id,feet.x,feet.z,prompt ?? '');
}
async function openChart(layer,id) {
  await page.locator('.chart-shortcut').click();
  await page.locator('.travel-chart__tools').getByText(layer,{exact:true}).click();
  await page.locator('[data-site="'+id+'"]').press('Enter');
}
async function openBook(tab) {
  if (!await page.locator('.city-shortcut').isVisible()) await page.locator('.world__travel-toggle').click();
  await page.locator('.city-shortcut').click();
  await page.locator('.town-book nav').getByText(tab,{exact:true}).click();
}
async function setFieldClock(spot) {
  const slot=map.speciesSlot(spot.speciesId);
  const weather=map.weatherAt(spot.x,spot.z).weather;
  const time=['day','dawn','dusk','night'].find(t=>map.availableIn(slot,t,weather));
  assert.ok(time,'missing natural population window '+spot.id);
  const world=page.locator('.world[data-clock]');
  if(await world.getAttribute('data-clock')===time)return;
  const key=page.locator('.sky-clock .world__weather-pill[data-clock="'+time+'"]');
  if(!await key.isVisible())await page.locator('.world__travel-toggle').click();
  await key.click();
  await page.locator('.world[data-clock="'+time+'"]').waitFor();
}
// The map describes a habitat clue. Resolve the actual individual only
// after the destination's HUD is visible. A previous stop can still own
// the prompt for a frame while the next visitor is being streamed.
async function visitorAt(spot,label) {
  await label.waitFor();
  const {species,shiny,title,level}=await label.evaluate(node=>({
    species:node.dataset.species,shiny:node.dataset.shiny,
    title:node.querySelector('.wild-meet-hud__lock > span:first-child').innerText,
    level:node.querySelector('.wild-meet-hud__level').innerText,
  }));
  assert(roster.has(species),'Unregistered visitor at '+spot.id);
  assert(['true','false'].includes(shiny));
  const name=map.expandedSpeciesById(species).name;
  assert.equal(title,(shiny==='true'?'✦ 异色 ':'')+name);
  assert.match(level,/^Lv\.[1-9]\d*$/);
  return {species,shiny,title,name,level};
}
try {
  await page.addInitScript(() => {
    let calls=0;
    window.__worldFieldSeed=()=>{calls++;return 23;};
    window.__travelFieldSeedCalls=()=>calls;
    const completed = {};
    for (let i=1;i<=3;i++) for (let j=1;j<=3+i*2;j++) completed[i+'.'+j] = true;
    localStorage.setItem('mtlab.progress.v1',JSON.stringify({completed}));
    localStorage.setItem('mtlab.game.v1',JSON.stringify({
      xp:5200,legacyLearningPath:true,ridgeStamps:4,talkedNpcs:{'npc-turing':true},
      sanctuaries:{'dawn-cavern':{cleared:true},'mirror-illusion':{cleared:true}},
    }));
  });
  await page.goto(url.href);
  await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.gate2 &&
    !document.querySelector('.world__loading'),null,{timeout:90000});
  assert((await page.evaluate(()=>window.__travelFieldSeedCalls()))>0,'Field seed was ignored');
  for (const site of map.WORLD_ISLANDS) {
    await openChart('遗迹',site.id);
    await page.locator('.travel-chart__actions button').first().click();
    await page.locator('.world[data-phase="approaching"]').waitFor();
    await page.keyboard.press('Escape');
    const [x,,z] = site.position;
    await checkLanding({id:site.id,x,z}, (site.kind === 'terrain' ? site.size*.85 : 16)+6,site.stationName);
  }
  // A second destination can be selected directly from the ruin overview.
  const [first,last] = [map.WORLD_ISLANDS[0],map.WORLD_ISLANDS.at(-1)];
  await openChart('遗迹',last.id);
  await page.locator('.travel-chart__actions button').first().click();
  await page.locator('.world[data-phase="approaching"]').waitFor();
  await openChart('遗迹',first.id);
  await page.locator('.travel-chart__warp').click();
  await checkLanding({id:first.id,...landings.get(first.id)},.1,first.stationName);
  for (const stop of map.RIDGE_HIKE) {
    await openChart('远足',stop.id);
    await page.locator('.travel-chart__warp').click();
    await checkLanding(stop,4);
  }
  for (const stop of map.CITY_VISITS) {
    await openBook(stop.street === 'bell-market' ? '归帆集' : '云冠王城');
    await page.locator('.city-map').getByRole('button',{name:stop.name,exact:true}).click();
    await page.locator('.city-buttons').getByRole('button',{name:'前往'+stop.name,exact:true}).click();
    await checkLanding(stop,.32,stop.npc.name);
    if (stop.job === 'courier') {
      // A stale delivery can suppress the interaction at the new destination.
      await page.locator('.world__interact-prompt').click();
      await page.locator('.city-buttons').getByText(stop.action,{exact:true}).click();
      await page.locator('.city-run').waitFor();
      await openChart('遗迹',first.id);
      await page.locator('.travel-chart__actions button').first().click();
      await page.locator('.world[data-phase="approaching"]').waitFor();
      await page.keyboard.press('Escape');
      await checkLanding({id:first.id,...landings.get(first.id)},.1,first.stationName);
      await page.locator('.city-run').waitFor({state:'hidden'});
    }
  }
  const visited=new Set(),visitors=new Set(),clocks=new Set();
  let different=0;
  for (const spot of map.ROAMING_SPOTS) {
    const place = map.FRONTIER_SITES.find(s => s.id === spot.siteId);
    const species = map.expandedSpeciesById(spot.speciesId);
    assert.ok(spot.placeName?.trim(),spot.id+' needs a mapped place');
    if(place)assert.equal(spot.placeName,place.name);
    await setFieldClock(spot);
    clocks.add(await page.locator('.world').getAttribute('data-clock'));
    await openBook('寻精灵');
    await page.getByRole('button',{name:'前往'+spot.placeName+'寻找'+species.name,exact:true}).click();
    const label=page.locator('.wild-meet-hud:not([hidden])[data-spot="'+spot.id+'"]');
    const visitor=await visitorAt(spot,label);
    await checkLanding(spot,3,visitor.name);
    await label.getByRole('button',{name:'锁定'+visitor.title+'，'+visitor.level,exact:true}).waitFor();
    const lock=label.locator('.wild-meet-hud__lock');
    assert.equal(await lock.getAttribute('aria-pressed'),'false');
    await lock.click();
    await label.locator('.wild-meet-hud__aim').waitFor();
    assert.equal(await lock.getAttribute('aria-pressed'),'true');
    await label.getByRole('button',{name:'潜行'}).click();
    await label.locator('.wild-meet-hud__note').waitFor();
    await label.getByRole('button',{name:'起身'}).click();
    await label.locator('.wild-meet-hud__note').waitFor({state:'hidden'});
    await lock.click();
    await label.locator('.wild-meet-hud__aim').waitFor({state:'hidden'});
    assert.equal(await lock.getAttribute('aria-pressed'),'false');
    assert.deepEqual(await visitorAt(spot,label),visitor,'Visitor changed during interaction at '+spot.id);
    visited.add(spot.id);
    visitors.add(visitor.species);
    if(visitor.species!==spot.speciesId)different++;
  }
  assert.equal(visited.size,map.ROAMING_SPOTS.length);
  assert.deepEqual(clocks,new Set(['day','dawn','dusk','night']));
  assert(different>0 && visitors.size>1,'Expected independent visitor rolls');
  console.log('Roaming visits', {spots:visited.size,visitors:visitors.size,different,clocks:clocks.size});
  assert.deepEqual(errors,[]);
  console.log('Distinct travel action destinations:',landings.size);
} catch (error) {
  console.error(await page.locator('.world__interact-prompt,.toast-stack').allInnerTexts());
  throw error;
} finally {
  await browser.close();
}
