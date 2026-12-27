// node scripts/qa/panel-performance.mjs http://127.0.0.1:4173/
// Timings are diagnostic. Assert frame ordering and reuse, independent of GPU speed.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.argv[2]);
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest', '1');
url.hash = '/world';
const browser = await chromium.launch({channel:'chrome'});
const viewport = {width:844, height:390};
try {
  for (const fallback of [false, true]) {
    const page = await browser.newPage({viewport, screen:viewport, isMobile:true, hasTouch:true,
      deviceScaleFactor:2, reducedMotion:'no-preference'});
    const errors = [];
    // A missing optional illustration must not hide or stall the terrain.
    if (fallback) await page.route('**/art/atlas/*.webp', route => route.abort());
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(fallback => {
      if (fallback) {
        window.OffscreenCanvas = undefined;
        const Worker = window.Worker;
        window.Worker = class extends Worker {
          constructor(url, opts) {
            if (String(url).includes('chartPaint')) throw new Error('No chart worker');
            super(url, opts);
          }
        };
      }
      const probe = window.panels = {world:0, preview:0, timings:[]};
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe', ({detail:r}) => {
        if (!r.isWebGLRenderer) return;
        const render = r.render;
        r.render = function(...args) {
          if (r.domElement.matches('.world__canvas canvas')) probe.world++;
          if (r.domElement.closest('.traveller-picker')) {
            const [scene,camera] = args;
            probe.preview++;
            probe.inFrame = camera.position.z > camera.near + 1 && camera.position.z < camera.far - 1 &&
              scene.children.filter(node => node.name === 'player-adventurer' && node.visible).length === 1;
          }
          return render.apply(this, args);
        };
      });
      window.addEventListener('click', () => {
        const {world,preview} = probe;
        const start = performance.now();
        const sample = {};
        probe.timings.push(sample);
        requestAnimationFrame(() => {
          sample.ms = Math.round(performance.now() - start);
          sample.worldFrames = probe.world - world;
          sample.previewFrames = probe.preview - preview;
        });
      }, true);
    }, fallback);
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.__worldShaderWarmupDone && window.panels.world &&
      window.__worldPerf?.active > 0 && !document.querySelector('.world__loading'), null, {timeout:90000});
    const tap = async (name, locator) => {
      const count = await page.evaluate(() => window.panels.timings.length);
      await (typeof locator === 'string' ? page.locator(locator).first() : locator).tap();
      await page.waitForFunction(i => window.panels.timings[i]?.ms !== undefined, count);
      const timing = await page.evaluate(i => window.panels.timings[i], count);
      console.log(fallback?'fallback':'normal', name, timing);
      assert.equal(timing.worldFrames, 0, name + ' rendered the world before painting the control');
      assert.equal(timing.previewFrames, 0, name + ' rendered a preview before painting the control');
    };
    const checkWorld = async paused => {
      const start = await page.evaluate(() => window.panels.world);
      if (!paused) return page.waitForFunction(n => window.panels.world > n, start);
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => window.panels.world), start, 'world advanced under dialog');
    };
    await page.waitForTimeout(1200);
    const raster = page.locator('.travel-chart canvas[data-painted=true]');
    if (fallback) {
      // Dismiss during incremental painting. The callback must not mount to a stale host.
      await tap('open pending map','.field-bearing');
      await tap('dismiss pending map','#travel-log .rpg-close');
    }
    for (let i=0; i<2; i++) {
      await tap('map','.field-bearing');
      await raster.waitFor();
      assert.ok(await raster.evaluate(el => {
        window.firstRaster ??= el;
        const opaque = el.getContext('2d').getImageData(el.width >> 1, el.height >> 1, 1, 1).data[3] === 255;
        const rect = el.closest('.travel-chart__scroll').getBoundingClientRect();
        return el === window.firstRaster && el.width > 1000 && opaque
          && Math.abs(rect.width - innerWidth) < 1 && Math.abs(rect.height - innerHeight) < 1
          && !document.querySelector('.travel-chart__destination');
      }), 'expected the same opaque full-screen relief and no initial popover');
      await checkWorld(true);
      await tap('map close','#travel-log .rpg-close');
      assert.ok(await page.evaluate(() => !window.firstRaster.isConnected));
      await checkWorld(false);
    }
    if (!fallback) {
      const close = '.overlay:not(.overlay--parked) .dialog__head button';
      for (const [name, open, exit] of [
        ['traveller', '.traveller-open', close],
        ['roster', '.field-crew', close],
        ['forge', page.locator('#world-travel-actions button').filter({hasText:'行装工坊'}).first(), '[aria-label="关闭行装工坊"]'],
      ]) {
        await tap('bag','.world__travel-toggle');
        await checkWorld(true);
        await tap(name,open);
        if (name === 'traveller') {
          await page.waitForFunction(() => window.panels.preview > 0);
          const images = page.locator('.traveller-picker__grid img');
          assert.equal(await images.count(),5);
          await images.evaluateAll(items => Promise.all(items.map(img => img.decode())));
          for (const option of await page.locator('.traveller-picker__grid button').all()) {
            await option.tap();
            assert.equal(await option.getAttribute('aria-pressed'),'true');
            const frame = await page.evaluate(() => window.panels.preview);
            await page.waitForFunction(n => window.panels.preview > n, frame);
            assert.ok(await page.evaluate(() => window.panels.inFrame), 'actor clipped or missing');
          }
          for (const size of [{width:568,height:320}, {width:1440,height:900}, viewport]) {
            await page.setViewportSize(size);
            const picker = page.locator('.dialog:has(.traveller-picker)');
            const layout = await picker.evaluate(el => {
              const body = el.querySelector('.dialog__body');
              const bounds = body.getBoundingClientRect();
              const clipped = [...el.querySelectorAll('button')].filter(btn => {
                const {width,height,top,bottom,left,right} = btn.getBoundingClientRect();
                return width < 44 || height < 44 || top < bounds.top || bottom > bounds.bottom ||
                  left < bounds.left || right > bounds.right;
              }).map(btn => btn.ariaLabel || btn.textContent);
              return {clipped, overflow:body.scrollHeight > body.clientHeight || body.scrollWidth > body.clientWidth};
            });
            assert.deepEqual(layout,{clipped:[],overflow:false},'picker bounds at ' + size.width);
            assert.ok(await picker.locator('.traveller-picker__options header p').isVisible());
          }
        }
        await checkWorld(true);
        await tap(name+' close', exit);
        await checkWorld(false);
      }
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser.close();
}
