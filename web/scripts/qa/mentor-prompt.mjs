import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.env.ECHO_QA_URL ?? 'http://127.0.0.1:4294/';
const output = process.env.ECHO_QA_REPORT ?? '.ui-review/2026-12-07-gv39/mentor-prompt.json';
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const report = { url, cpuThrottle: 4, tests: [] };

try {
  for (const viewport of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const result = { viewport, positions: [], errors: [] };
    report.tests.push(result);
    try {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
        Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
      });
      page.on('pageerror', error => result.errors.push(error.message));
      page.on('console', event => { if (event.type() === 'error') result.errors.push(event.text()); });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        ...viewport, screenWidth: viewport.width, screenHeight: viewport.height, mobile: true, deviceScaleFactor: 1,
        screenOrientation: viewport.width > viewport.height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 },
      });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.goto(url + '#/world', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__worldPerf?.active > 0, null, { timeout: 85000 });
      const prompt = page.locator('.world__interact-prompt').filter({ hasText: '苔灯' });
      async function place(label, z) {
        await page.evaluate(z => window.__worldPlacePlayer(-24, z, 0), z);
        await page.waitForFunction(z => Math.hypot(window.__worldPerf.x + 24, window.__worldPerf.z - z) < 0.1, z);
        await page.waitForTimeout(850);
        const { x, z: actualZ } = await page.evaluate(() => window.__worldPerf);
        result.positions.push({ label, x, z: actualZ, distance: Math.hypot(x + 24, actualZ - 28), prompt: await prompt.isVisible() });
      }
      await place('outside acquire radius', 36.9);
      assert.equal(await prompt.isVisible(), false);
      await place('within acquire radius', 35.6);
      await prompt.waitFor({ state: 'visible' });
      await place('outside release radius', 37.85);
      await prompt.waitFor({ state: 'hidden' });
      await place('acquire again', 35.6);
      await prompt.waitFor({ state: 'visible' });
      await place('retain at the edge', 37.15);
      await prompt.waitFor({ state: 'visible', timeout: 6000 });
      await prompt.tap();
      const lesson = page.getByRole('region', { name: '导师现场演示' });
      await lesson.waitFor();
      assert.match(await lesson.locator('.field-lesson__takeaway').textContent(), /晨环台/);
      await lesson.getByRole('button', { name: /^1\.2 ·/ }).tap();
      assert.match(await lesson.locator('.field-lesson__takeaway').textContent(), /量损井/);
      assert.deepEqual(result.errors, []);
      result.passed = true;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await writeFile(output, JSON.stringify(report, null, 2));
}
