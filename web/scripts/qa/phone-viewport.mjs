// Run against a built game: node scripts/qa/phone-viewport.mjs <url> <shots> [chrome|webkit]
// Tests real WebGL layout and touch events with emulated iOS capabilities.
// Browser chrome, hardware cutouts and Home Screen launch still need a phone.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, devices, webkit } from 'playwright';

const [base, out, engine = 'chrome'] = process.argv.slice(2);
const url = new URL(base);
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
assert.ok(['chrome', 'webkit'].includes(engine));
url.searchParams.set('playtest', '1');
const excluded = /tensorflow|tfjs|\/tf-(?:core|cpu|webgl|learning)\b|\/(?:features|train|world\/theater|courses|lessons?)\/|\/(?:study(?:Routes|Actions|Progress)?|(?:Home|Start|Chapter|TrainLab|Atlas|Pipeline|FirstRun|Code)Page|stationModels|chapterSimSpecs|atlasData|learning)(?:[./-]|$)/i;
await mkdir(out, { recursive: true });
const browser = engine === 'webkit'
  ? await webkit.launch({ executablePath: process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH })
  : await chromium.launch({ channel: 'chrome' });
const portrait = { width: 390, height: 844 };
const landscape = { width: 844, height: 390 };
try {
  for (const mode of ['standalone', 'installed', 'denied', 'legacy', 'safari']) {
    const page = await browser.newPage({ ...devices['iPhone 14'], viewport: portrait, deviceScaleFactor: 2 });
    const errors = [];
    page.on('request', request => {
      const path = decodeURIComponent(new URL(request.url()).pathname);
      if (excluded.test(path)) errors.push('Unexpected module ' + path);
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' || /GL_INVALID|Shader Error|context lost/i.test(message.text())) errors.push(message.text());
    });
    const shot = label => page.screenshot({ path: join(out, engine + '-' + label + '.png'), scale: 'css' });
    const tap = name => page.getByRole('button', { name, exact: true }).tap();
    await page.addInitScript(mode => {
      window.requests = 0;
      Object.defineProperty(navigator, 'standalone', { value: mode === 'standalone' });
      if (mode === 'installed') {
        const original = window.matchMedia.bind(window);
        window.matchMedia = query => query === '(display-mode: fullscreen)' ? { matches:true } : original(query);
      }
      Object.defineProperty(document, 'webkitFullscreenEnabled', { value: mode === 'legacy' });
      Object.defineProperty(document, 'fullscreenEnabled', { value: !['safari','legacy'].includes(mode) });
      if (mode === 'legacy') {
        // Exercise the explicit button even if navigation itself is activated.
        Object.defineProperty(navigator, 'userActivation', { value: { isActive:false } });
        Object.defineProperty(HTMLHtmlElement.prototype, 'webkitRequestFullscreen', { value() {
          window.requests++;
          setTimeout(() => {
            Object.defineProperty(document, 'webkitFullscreenElement', { value: document.documentElement });
            document.dispatchEvent(new Event('webkitfullscreenchange'));
          }, 60);
        } });
      }
      // Mobile emulation can strip the inherited Element method after init.
      Object.defineProperty(HTMLHtmlElement.prototype, 'requestFullscreen', { value: async () => {
        window.requests++;
        throw new DOMException('Rejected by host', 'NotAllowedError');
      } });
    }, mode);
    try {
      // Exercise cold links too, before touch activation grants fullscreen.
      url.hash = mode === 'legacy' ? '/start' : mode === 'safari' ? '' : '/world';
      await page.goto(url.href);
      await page.locator('.turn-phone[open]').waitFor();
      assert.equal(await page.locator('.world__canvas canvas').count(), 0, 'defer first canvas until landscape');
      assert.equal(await page.locator('.turn-phone__fullscreen').isVisible(), ['denied','legacy'].includes(mode));
      assert.equal(await page.locator('.turn-phone__tip').isVisible(), mode === 'safari');
      if (mode === 'legacy') {
        await tap('全屏进入');
        await page.waitForFunction(() => document.webkitFullscreenElement === document.documentElement);
        assert.equal(await page.locator('.turn-phone__tip').isVisible(), false);
      }
      for (let i = 0; i < 3; ++i) await page.locator('#turn-title').tap();
      assert.equal(await page.evaluate(() => window.requests), ['denied','legacy'].includes(mode) ? 1 : 0);
      if (mode === 'denied') {
        await tap('全屏进入');
        await page.locator('.turn-phone__tip').waitFor();
        assert.equal(await page.evaluate(() => window.requests), 2, 'manual retry must be possible');
      }
      if (mode === 'safari') {
        await shot('portrait');
        await page.setViewportSize(landscape);
        await page.locator('.world__canvas canvas').waitFor({ timeout: 90000 });
        await page.locator('.world__loading').waitFor({ state: 'hidden', timeout: 90000 });
        await page.locator('.world[data-playtest="true"][data-game-mode="adventure"]').waitFor();
        await page.evaluate(() => { window.canvas = document.querySelector('.world__canvas canvas'); });
        const checkSize = height => page.waitForFunction(height => {
          const rect = window.canvas.getBoundingClientRect();
          return window.canvas.isConnected && rect.x === 0 && rect.y === 0 &&
            rect.width === innerWidth && rect.height === height;
        }, height, { timeout: 10000 });
        await checkSize(landscape.height);
        await tap('展开菜单');
        await tap('全屏指南');
        await page.getByRole('dialog', { name: '全屏游玩指南' }).waitFor();
        await shot('guide');
        await tap('关闭全屏指南');
        await page.evaluate(() => {
          Object.defineProperty(visualViewport, 'height', { configurable: true, value: 312.25 });
          visualViewport.dispatchEvent(new Event('resize'));
        });
        await checkSize(312);
        for (const name of ['移动摇杆','跳跃','展开菜单']) {
          const box = await page.getByRole('button', { name, exact:true }).boundingBox();
          assert.ok(box && box.y >= 0 && box.y + box.height <= 312, name + ' visible above toolbar');
        }
        await shot('toolbar');
        await tap('展开菜单');
        const retained = await page.evaluate(() => [window.canvas.width, window.canvas.height]);
        await page.evaluate(() => {
          Object.defineProperty(visualViewport, 'height', { configurable: true, value: 250 });
          visualViewport.dispatchEvent(new Event('resize'));
        });
        await checkSize(250);
        const menu = await page.locator('#world-travel-actions').boundingBox();
        assert.ok(menu && menu.y + menu.height <= 250, 'menu scrolls above browser toolbar');
        await tap('全屏指南');
        const help = await page.getByRole('dialog', { name: '全屏游玩指南' }).boundingBox();
        assert.ok(help && help.y >= 0 && help.y + help.height <= 250, 'guide stays above toolbar');
        await shot('short');
        assert.deepEqual(await page.evaluate(() => [window.canvas.width, window.canvas.height]), retained,
          'switching between paused panels must not clear the retained world frame');
        await tap('关闭全屏指南');
        await page.evaluate(() => {
          delete visualViewport.height;
          visualViewport.dispatchEvent(new Event('resize'));
        });
        await checkSize(landscape.height);
        await page.setViewportSize(portrait);
        await page.locator('.turn-phone[open]').waitFor();
        await page.setViewportSize(landscape);
        await page.locator('.turn-phone[open]').waitFor({ state: 'hidden' });
        await checkSize(landscape.height);
        await tap('展开菜单');
        await tap('游戏设置');
        const preferences = page.locator('.world__preferences[open]');
        const tabs = preferences.getByRole('group', { name: '设置分类' });
        await tabs.waitFor();
        assert.ok(await preferences.evaluate(el => el.querySelector('summary') === document.activeElement));
        const box = await tabs.boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height <= landscape.height, 'settings tabs in view');
        const sound = tabs.getByRole('button', { name: '音画', exact: true });
        await sound.tap();
        assert.equal(await sound.getAttribute('aria-pressed'), 'true');
        await tap('关闭旅图');
        await preferences.waitFor({ state: 'hidden' });
        for (const hash of ['#/start', '#/world']) {
          await page.evaluate(hash => { location.hash = hash; }, hash);
          await page.waitForURL(url => url.hash === hash);
          await checkSize(landscape.height);
          assert.ok(await page.evaluate(() =>
            document.querySelector('.world__canvas canvas') === window.canvas &&
            document.documentElement.style.getPropertyValue('--world-height') &&
            document.querySelector('meta[name=viewport]').content.includes('viewport-fit=cover')));
          await tap('展开菜单');
          await tap('收起菜单');
        }
        assert.equal(await page.evaluate(() => window.requests), 0);
      }
      assert.deepEqual(errors, []);
      console.log(engine, mode, 'passed');
    } catch (error) {
      await shot('failure-' + mode);
      console.error(errors);
      throw error;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
