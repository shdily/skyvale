import assert from 'node:assert/strict';
import { committed } from './adventure-save.mjs';
import { dirname } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const address = new URL(process.env.ECHO_QA_URL ?? process.argv[2] ?? 'http://127.0.0.1:4294/');
assert.ok(['127.0.0.1', 'localhost'].includes(address.hostname));
address.searchParams.set('playtest', '0');
address.hash = '/world';
const url = address.href;
const output = process.env.ECHO_QA_REPORT ?? process.argv[3] ?? '.ui-review/mentor-prompt.json';
await mkdir(dirname(output), { recursive: true });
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
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      if (viewport.width < viewport.height) {
        const rotate = page.locator('.turn-phone:modal');
        await rotate.waitFor({ timeout: 60000 });
        assert.match(await rotate.innerText(), /请横屏游玩/);
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: 844, height: 390, screenWidth: 844, screenHeight: 390, mobile: true, deviceScaleFactor: 1,
          screenOrientation: { type: 'landscapePrimary', angle: 90 },
        });
        await rotate.waitFor({ state: 'hidden' });
        result.rotated = true;
      }
      await page.waitForFunction(() => window.__worldPerf?.active > 0 &&
        !document.querySelector('.world__loading'), null, { timeout: 120000 });
      await page.locator('.sea-passage').first().waitFor({ state: 'hidden', timeout: 90000 });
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
      const dialog = page.getByRole('dialog').filter({ has: page.locator('.guide-visit') });
      const speech = dialog.locator('.guide-visit p');
      async function visit(first) {
        await prompt.tap();
        await speech.filter({ hasText: /海盐.*蚀噪游灵/ }).waitFor();
        assert.match(await dialog.innerText(), /苔灯/);
        await dialog.getByRole('button', { name: '再听一段' }).tap();
        await speech.filter({ hasText: /汲星井.*矿粉/ }).waitFor();
        await dialog.getByRole('button', { name: '再听一段' }).tap();
        await speech.filter({ hasText: /三色藏珍库.*银叶/ }).waitFor();
        assert.match(await dialog.locator('.guide-visit aside').innerText(), /蚀噪游灵.*萤晶洞窟/);
        const reward = dialog.locator('.guide-visit small');
        if (first) assert.match(await reward.innerText(), /经验 \+100\s+回响碎片 \+40/);
        else assert.equal(await reward.count(), 0);
        await dialog.getByRole('button', { name: first ? '记下线索' : '继续探索', exact: true }).tap();
        await dialog.waitFor({ state: 'hidden' });
        await page.locator('.world__mission .route-target').filter({ hasText: '迎战蚀噪游灵' })
          .waitFor({ state: 'attached' });
      }
      const balance = game => [game?.xp ?? 0, game?.cores ?? 0];
      const initial = balance((await page.evaluate(committed))?.game);
      await visit(true);
      const deadline = Date.now() + 15000;
      let saved;
      do {
        saved = await page.evaluate(committed);
        if (saved?.game.talkedNpcs?.['npc-turing']) break;
        await page.waitForTimeout(160);
      } while (Date.now() < deadline);
      assert.ok(saved?.game.talkedNpcs?.['npc-turing'], '苔灯首访未写入冒险档');
      result.first = balance(saved.game);
      assert.deepEqual(result.first, [initial[0] + 100, initial[1] + 40]);
      assert.deepEqual(saved.game.litRuins, {});
      await place('revisit near the guide', 30);
      await prompt.waitFor();
      await visit(false);
      await page.waitForTimeout(1200);
      result.revisit = balance((await page.evaluate(committed))?.game);
      assert.deepEqual(result.revisit, result.first, '再次交谈不应重复领赏');
      assert.deepEqual(result.errors, []);
      result.passed = true;
    } finally {
      await page.close();
    }
  }
  report.passed = report.tests.length === 2 && report.tests.every(test => test.passed);
} finally {
  await browser.close();
  await writeFile(output, JSON.stringify(report, null, 2));
}
