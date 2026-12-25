import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.env.ECHO_QA_URL ?? 'http://127.0.0.1:4297/';
const output = process.env.ECHO_QA_REPORT ?? '.ui-review/2026-12-07-gv42/summoner.json';
const viewport = { width: 844, height: 390 };
const enemy = 'mob-overfit-mimic';
const report = { url, viewport, cpuThrottle: 4, tests: [] };
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });

try {
  for (const counter of [false, true]) {
    const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const result = { counter, errors: [] };
    report.tests.push(result);
    try {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
        Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
        window.__THREE_DEVTOOLS__ = new EventTarget();
        window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
          if (!renderer.isWebGLRenderer) return;
          const render = renderer.render;
          renderer.render = function (scene, camera) {
            if (scene.isScene && camera.isPerspectiveCamera && !renderer.getRenderTarget()) {
              window.echoEncounterScene = scene;
              const combat = scene.getObjectByName('combat-vfx');
              if (combat?.children.some(object => object.isMesh && object.material?.color?.getHexString() === 'ffe4a6')) {
                window.echoProjectileObserved = true;
              }
            }
            return render.call(this, scene, camera);
          };
        });
      });
      page.on('pageerror', error => result.errors.push(error.message));
      page.on('console', event => { if (event.type() === 'error') result.errors.push(event.text()); });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        ...viewport, screenWidth: viewport.width, screenHeight: viewport.height, deviceScaleFactor: 1, mobile: true,
        screenOrientation: { type: 'landscapePrimary', angle: 90 },
      });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.goto(url + '#/world', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(id => window.__worldPerf?.active > 0 && window.echoEncounterScene?.getObjectByName(id), enemy,
        { timeout: 85000 });
      await page.evaluate(id => {
        const { x, z } = window.echoEncounterScene.getObjectByName(id).position;
        window.__worldPlacePlayer(x - 5.1, z, -Math.PI * 0.5, 0.14, 9);
      }, enemy);
      const target = page.locator('.world__target-bar').filter({ hasText: '拟形狸' });
      const cue = target.locator('.world__combat-cue');
      const shield = page.locator('.world__shield-hud em');
      await target.getByRole('button', { name: '迎战' }).tap({ timeout: 15000 });
      await cue.filter({ hasText: '正在召唤' }).waitFor({ timeout: 10000 });
      result.windup = await cue.textContent();
      result.initialShield = await shield.textContent();

      if (counter) {
        await page.waitForFunction(id => window.echoEncounterScene.getObjectByName(`${id}-summoned-echo`).visible,
          enemy, { timeout: 10000 });
        result.aimFixture = await page.evaluate(id => {
          const echo = window.echoEncounterScene.getObjectByName(`${id}-summoned-echo`);
          const { x, z } = window.__worldPerf;
          const pos = echo.getWorldPosition(echo.position.clone());
          const distance = Math.hypot(pos.x - x, pos.z - z);
          window.__worldPlacePlayer(x, z, Math.atan2(x - pos.x, z - pos.z), 0.14, 9);
          return { x, z, distance };
        }, enemy);
        await target.getByRole('button', { name: /挥击/ }).tap();
        await page.getByText('残影已击碎，本体露出破绽。', { exact: true }).waitFor();
        await cue.filter({ hasText: '反击时机' }).waitFor({ timeout: 5000 });
        result.echoVisibleAfter = await page.evaluate(id => window.echoEncounterScene.getObjectByName(`${id}-summoned-echo`).visible, enemy);
        assert.equal(result.echoVisibleAfter, false);
        const health = target.locator('.world__target-head span');
        const before = Number.parseInt(await health.textContent(), 10);
        await page.waitForTimeout(480);
        await target.getByRole('button', { name: /挥击/ }).tap();
        await page.waitForFunction(hp => Number.parseInt(document.querySelector('.world__target-head span')?.textContent, 10) < hp,
          before, { timeout: 7000 });
        result.counterDamage = before - Number.parseInt(await health.textContent(), 10);
        assert.equal(await page.evaluate(() => Boolean(window.echoProjectileObserved)), false);
      } else {
        await cue.filter({ hasText: '对准金色残影挥击' }).waitFor();
        await page.waitForFunction(() => window.echoProjectileObserved, null, { timeout: 12000 });
        await page.waitForFunction(hp => document.querySelector('.world__shield-hud em')?.textContent !== hp,
          result.initialShield, { timeout: 12000 });
        result.shieldAfter = await shield.textContent();
        assert.equal(Number.parseInt(result.initialShield, 10) - Number.parseInt(result.shieldAfter, 10), 16);
        result.projectileObserved = true;
      }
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
