// 人物与宠物特写截帧：1920×1080，固定在残响圣殿的同一站位，从正面、侧面与双人三个角度拍。
// 用法：ECHO_REVIEW_URL=http://127.0.0.1:<端口>/ ECHO_REVIEW_OUT=<目录> node scripts/capture-figure-review.mjs [镜头名...]
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = process.env.ECHO_REVIEW_URL ?? 'http://127.0.0.1:5184/';
const out = process.env.ECHO_REVIEW_OUT ?? '.ui-review/2026-12-11-figure';
const freezeMotion = process.env.ECHO_REVIEW_FREEZE !== '0';
const width = 1920;
const height = 1080;
const readyTimeout = 240_000;
// 与 scripts/capture-painterly-review.mjs 的 sanctuary-figure-close 同一站位
const place = { sanctuary: 'tide-echo-ruins', x: 0, z: 42, yaw: 0 };
const shots = {
  'figure-pair': { eye: [-0.6, 1.4, 45.6], target: [-0.6, 1.0, 42.0] },
  'figure-front': { eye: [0.1, 1.45, 44.6], target: [0.0, 1.1, 42.0] },
  'figure-side': { eye: [2.7, 1.3, 42.3], target: [0.0, 1.1, 42.0] },
  'pet-front': { eye: [-1.34, 0.95, 44.3], target: [-1.34, 0.75, 42.0] },
  'pet-side': { eye: [-3.7, 0.95, 42.3], target: [-1.34, 0.75, 42.0] },
  // 角色与宠物朝 -z 走，所以真正的正面要从 z 更小的一侧拍
  'figure-face': { eye: [0.15, 1.5, 39.6], target: [0.0, 1.25, 42.0] },
  'figure-34': { eye: [1.9, 1.45, 40.0], target: [0.0, 1.2, 42.0] },
  'pet-face': { eye: [-1.34, 0.9, 39.9], target: [-1.34, 0.7, 42.0] },
};
const keys = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({
  viewport: { width, height }, screen: { width, height }, deviceScaleFactor: 1,
  reducedMotion: freezeMotion ? 'reduce' : 'no-preference',
});
const page = await context.newPage();
const capture = await context.newCDPSession(page);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
try {
  await mkdir(out, { recursive: true });
  await page.goto(base + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const perf = window.__worldPerf;
    return perf && perf.active + perf.dormant > 0 && window.__worldPlacePlayer
      && document.querySelector('.world__canvas canvas');
  }, null, { timeout: readyTimeout });
  await page.waitForFunction(() => window.__worldShaderWarmupDone === true, null, { timeout: 300_000 });
  await page.addStyleTag({ content: '.world--adventure > :not(.world__canvas), .toast-stack { visibility: hidden !important; }' });
  await page.evaluate(() => window.__worldSetWeather('clear', true));
  await page.waitForFunction(() => window.__worldPerf?.weather === 'clear', null, { timeout: readyTimeout });
  await page.evaluate(id => window.__worldEnterSanctuary(id, true), place.sanctuary);
  await page.waitForFunction(id => window.__worldPerf?.sanctuaryId === id, place.sanctuary, { timeout: readyTimeout });
  await page.evaluate(({ x, z, yaw }) => window.__worldPlacePlayer(x, z, yaw, 0, 10), place);
  await page.waitForFunction(({ x, z }) => {
    const p = window.__worldPerf;
    return p && Math.hypot(p.x - x, p.z - z) < 2;
  }, place, { timeout: readyTimeout });
  await page.waitForTimeout(1500);
  const perf = await page.evaluate(() => ({ ...window.__worldPerf }));
  console.log('placed', JSON.stringify({ x: perf.x, y: perf.y, z: perf.z, sanctuary: perf.sanctuaryId }));
  for (const name of keys.length ? keys : Object.keys(shots)) {
    const shot = shots[name];
    assert.ok(shot, name);
    await page.evaluate(({ eye, target }) => window.__worldFrameCamera(eye, target), shot);
    await page.waitForTimeout(900);
    const png = Buffer.from((await capture.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, optimizeForSpeed: true,
    })).data, 'base64');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], 'unexpected PNG dimensions');
    await writeFile(`${out}/${name}-1080p.png`, png);
    console.log(name, JSON.stringify({ errors: errors.splice(0) }));
  }
  await writeFile(`${out}/report.json`, JSON.stringify({ place, shots, perf, errors }, null, 2));
  assert.deepEqual(errors, []);
} catch (error) {
  console.error('Capture stopped', JSON.stringify({ errors }));
  throw error;
} finally {
  await browser.close();
}
