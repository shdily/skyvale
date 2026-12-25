// Start on the public lookout, then use movement input and the follow
// camera only. Check both sides of the spring line and the waystone.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [url, out] = process.argv.slice(2);
assert.ok(url && out, 'vista-walk.mjs URL OUT');
await mkdir(out, { recursive: true });
const report = { views: [], errors: [] };
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const compact of [false, true]) {
    const profile = compact ? 'compact' : 'desktop';
    const viewport = compact ? { width:844, height:390 } : { width:1920, height:1080 };
    const page = await browser.newPage({
      viewport, screen: viewport, isMobile:compact, hasTouch:compact, deviceScaleFactor:compact ? 3 : 1,
    });
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' || /GL_INVALID|SHADER ERROR|context lost/i.test(m.text()))
        report.errors.push(m.text().slice(0, 600));
    });
    if (compact) await page.addInitScript(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
      Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
    });
    const shot = async name => {
      await page.waitForTimeout(450);
      const pos = await page.evaluate(() => {
        const { x, z, weather } = window.__worldPerf;
        return { x, z, weather };
      });
      report.views.push({ profile, name, ...pos });
      await page.screenshot({ path:join(out, profile+'-'+name+'.png') });
      return pos;
    };
    const walk = async (key, axis, target) => {
      await page.keyboard.down(key);
      try {
        await page.waitForFunction(([axis, target, sign]) =>
          (window.__worldPerf[axis] - target) * sign >= 0,
          [axis, target, 'ds'.includes(key) ? 1 : -1], { timeout:7500 });
      } catch (e) {
        await shot('blocked');
        throw e;
      } finally { await page.keyboard.up(key); }
    };
    await page.goto(url+'#/world');
    await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0,
      null, { timeout:90000 });
    await page.evaluate(() => {
      window.__worldSetWeather('clear', true);
      window.__worldPlacePlayer(-53, 227, 0, -.13, 6);
    });
    await shot('start');
    await walk('a', 'x', -62.8);
    const pier = await shot('approach');
    assert.ok(Math.abs(pier.x + 62.95) < 1 && pier.z > 223);
    await walk('w', 'z', 220.99);
    const under = await shot('under');
    assert.ok(Math.abs(under.z - 220.8) < .95);
    await walk('w', 'z', 218);
    const across = await shot('across');
    assert.ok(Math.abs(across.x + 62.95) < 1 && across.z < 219);
    await walk('s', 'z', 225);
    await shot('return');
    await walk('d', 'x', -47.4);
    const sign = await shot('waystone');
    assert.ok(Math.hypot(sign.x + 47.2, sign.z - 221.8) < 4.5);
    await page.close();
  }
  assert.deepEqual(report.errors, []);
} finally {
  await browser.close();
  await writeFile(join(out, 'walk.json'), JSON.stringify(report, null, 2));
}
