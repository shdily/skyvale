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
    "export { expandedSpeciesById } from './src/world/rpg/petStats'",
    "export { ROAMING_SPOTS } from './src/world/render/roamingCatalog'",
    "export { weatherAt } from './src/world/render/regionalSky'",
    "export { availableIn, speciesSlot } from './src/world/rpg/wildEncounter'",
  ].join(';') },
  platform:'node', bundle:true, format:'esm', write:false,
  define: { 'import.meta.env.DEV':'false', 'import.meta.env.MODE':'"production"' },
});
const map = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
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
try {
  await page.addInitScript(() => {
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
  for (const spot of map.ROAMING_SPOTS) {
    const place = map.FRONTIER_SITES.find(s => s.id === spot.siteId);
    const species = map.expandedSpeciesById(spot.speciesId);
    assert.ok(spot.placeName?.trim(),spot.id+' needs a mapped place');
    if(place)assert.equal(spot.placeName,place.name);
    await setFieldClock(spot);
    await openBook('寻精灵');
    await page.getByRole('button',{name:'前往'+spot.placeName+'寻找'+species.name,exact:true}).click();
    await checkLanding(spot,3,species.name);
    const label=page.locator('.wild-meet-hud[data-spot="'+spot.id+'"]');
    await label.getByRole('button',{name:new RegExp('锁定.*'+species.name)}).waitFor();
    const lock=label.locator('.wild-meet-hud__lock');
    await lock.click();
    await label.locator('.wild-meet-hud__aim').waitFor();
    await label.getByRole('button',{name:'潜行'}).click();
    await label.getByRole('button',{name:'起身'}).click();
    await lock.click();
    await label.locator('.wild-meet-hud__aim').waitFor({state:'hidden'});
  }
  assert.deepEqual(errors,[]);
  console.log('Distinct travel action destinations:',landings.size);
} catch (error) {
  console.error(await page.locator('.world__interact-prompt,.toast-stack').allInnerTexts());
  throw error;
} finally {
  await browser.close();
}
