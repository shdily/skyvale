// Isolate the browser's HUD raster cost using a fresh process per trial.
// Only 'intact' and 'full' keep the original UI. These rAF probes are
// independent from the HDR submission intervals in world-motion.mjs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url, dir, ...tests] = process.argv.slice(2);
const entry = tests[0] === '--entry';
if (entry) tests.shift();
assert.ok(url && dir, 'return-raster.mjs URL OUT [--entry] [intact pilot stats xp overflow full]');
if (!tests.length) tests.push('intact','full');
const selectors = {
  round: '.room-crest', flat: '.room-ledger', outline: '.room-crest',
  room: '.room-guide', kit: '.room-kit', ledger: '.room-ledger', steps: '.room-steps',
  crest: '.room-crest', modes: '.room-modes', prompt: '.world__interact-prompt', toast: '.toast-stack',
  intact: null, full: null, none: '.world > :not(.world__canvas)',
  radar: '.world__radar-dock', center: '.world__center-stack', arrow: '.world__objective-arrow',
  objective: '.world__main-objective', nav: '.world__nav-bar', pilot: '.world__pilot-deck',
  brand: '.world__brand-row', stats: '.world__pilot-stats', xp: '.world__xp-bar',
  overflow: '.world__xp-bar,.world__shield-track', rank: '.world__rank-chip',
  speed: '.world__speed-readout', warp: '.world__warp-tag', logo: '.world__brand-mark',
  gems: '.world__cores-pill', shield: '.world__shield-hud', actions: '.world__hud-actions',
  pins: '.world__pins', quest: '.world__quest-box', top: '.world__hud-top', filter: '.world *',
};
await mkdir(dir, { recursive: true });
const results = [];
for (const test of tests) {
  assert.ok(Object.hasOwn(selectors, test), test);
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    const page = await browser.newPage({ viewport:{width:1920,height:1080}, deviceScaleFactor:1 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type()==='error') errors.push(msg.text()); });
    await page.goto(new URL('#/world',url).href);
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0);
    await page.evaluate(()=>{
      window.__worldSetWeather('rain',true);
      window.__worldPlacePlayer(177.5,78,-Math.PI/2,.12,6);
    });
    await page.waitForTimeout(600);
    if (!entry) {
      await page.evaluate(()=>window.__worldEnterSanctuary('tide-echo-ruins',true));
      await page.waitForFunction(()=>window.__worldPerf?.sanctuaryId==='tide-echo-ruins');
      await page.waitForTimeout(750);
    }
    const selector = selectors[test];
    const css = test==='round' ? 'border-radius:50%!important' :
      test==='flat' ? 'background:var(--world-glass)!important;box-shadow:none!important' :
      test==='outline' ? 'border:none!important;background:transparent!important;border-radius:0!important' :
      test==='overflow' ? 'overflow:visible!important' :
      test==='filter' ? 'filter:none!important;backdrop-filter:none!important' : 'opacity:0!important';
    if (selector) await page.addStyleTag({content:selector+'{'+css+'}'});
    await page.waitForTimeout(380);
    const data = await page.evaluate(async entry=>{
      const times = [];
      const start = performance.now();
      if (entry) window.__worldEnterSanctuary('dawn-cavern',true);
      else window.__worldExitSanctuary();
      let first = entry ? null : 0;
      let after = 0;
      let then = start;
      while ((first===null || performance.now()-start < first+1250) && performance.now()-start<9500) {
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        times.push(+(now-then).toFixed(1));
        if (first!==null) after=Math.max(after,now-then);
        else if (window.__worldPerf.sanctuaryId==='dawn-cavern') first=now-start;
        then = now;
      }
      const {x,z,sanctuaryId} = window.__worldPerf;
      return {times, peak:Math.max(...times), first, after:+after.toFixed(1), x, z, sanctuaryId};
    },entry);
    await page.screenshot({path:join(dir,test+'.png')});
    results.push({test,...data,errors});
    console.log(test,data.peak,data.times.indexOf(data.peak),data.x,data.z,data.after);
    assert.deepEqual(errors,[]);
    assert.ok((entry ? data.sanctuaryId==='dawn-cavern' : data.sanctuaryId==null) && data.times.length>1, test);
  } finally {
    await writeFile(join(dir,'probes.json'),JSON.stringify(results,null,2));
    await browser.close();
  }
}
