import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const address = new URL(process.env.ECHO_QA_URL ?? process.argv[2] ?? 'http://127.0.0.1:4301/');
assert.ok(['127.0.0.1', 'localhost'].includes(address.hostname));
address.searchParams.set('playtest', '0');
address.hash = '/world';
const url = address.href;
const output = process.env.ECHO_QA_REPORT ?? process.argv[3] ?? '.ui-review/chapter-navigation.json';
await mkdir(dirname(output), { recursive: true });
const viewport = { width: 844, height: 390 };
const report = { url, viewport, cpuThrottle: 4, errors: [] };
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });

try {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
    if (sessionStorage.getItem('chapter-navigation-seed')) return;
    sessionStorage.setItem('chapter-navigation-seed', '1');
    localStorage.setItem('mtlab.game.v1', JSON.stringify({
      xp: 180, cores: 20, litRuins: { '1.4': true },
      talkedNpcs: { 'npc-turing': true }, defeatedEnemies: { 'mob-noise-slime': true }, upgrades: { cannon: 1 },
    }));
  });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', event => { if (event.type() === 'error') report.errors.push(event.text()); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    ...viewport, screenWidth: viewport.width, screenHeight: viewport.height, deviceScaleFactor: 1, mobile: true,
    screenOrientation: { type: 'landscapePrimary', angle: 90 },
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldPerf?.active > 0 && !document.querySelector('.world__loading'), null, { timeout: 120000 });
  await page.locator('.sea-passage').first().waitFor({ state: 'hidden', timeout: 90000 });
  const objective = page.getByRole('region', { name: '当前主线任务' });
  await objective.getByText(/主线 4\/14/).waitFor({ timeout: 10000 });
  const fold = objective.locator('.world__mission-bearing');
  if (await fold.getAttribute('aria-expanded') === 'false') await fold.tap();
  await objective.locator('.route-target').filter({ hasText: '鸣帆峡' }).waitFor();
  await fold.tap();
  const where = () => page.evaluate(() => ({ ...window.__worldPerf }));
  const steering = () => page.evaluate(() => {
    const arrow = document.querySelector('.field-bearing > svg,.world__mission .world__objective-arrow');
    const distance = document.querySelector('.field-bearing__distance,.world__mission .route-distance')?.textContent;
    const missionDistance = document.querySelector('.world__mission .route-distance')?.textContent;
    return { angle: Number(arrow?.style.transform.match(/rotate\((-?[\d.]+)rad\)/)?.[1]), distance, missionDistance };
  });
  await page.waitForFunction(() => /\d+ m/.test(document.querySelector('.world__mission .route-distance')?.textContent ?? ''),
    null, { timeout: 6000 });
  report.before = { position: await where(), ...(await steering()) };
  assert.ok(Number.isFinite(report.before.angle));
  assert.match(report.before.distance, /^\d+ m$/);
  await page.evaluate(()=>{
    window.walkTrace=[];
    const start=performance.now();
    window.walkTick=setInterval(()=>{
      const {x,z,speed}=window.__worldPerf;
      const distance=document.querySelector('.world__mission .route-distance')?.textContent;
      const turn=document.querySelector('.world__objective-arrow')?.style.transform;
      window.walkTrace.push({time:Math.round(performance.now()-start),x,z,speed,distance,turn});
    },200);
  });
  const joystick = page.getByRole('button', { name: '移动摇杆' });
  await joystick.waitFor();
  const stick = await joystick.boundingBox();
  assert.ok(stick);
  const point = { id: 1, x: stick.x + stick.width * 0.5, y: stick.y + stick.height * 0.5 };
  assert.ok(await joystick.evaluate((el, p) => el.closest('.adventure-controls__stick-zone')
    .contains(document.elementFromPoint(p.x, p.y)), point),
    '移动摇杆被遮挡');
  report.stick=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.outerHTML.slice(0,200),point);
  const delta = stick.width * 0.34;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  try {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ ...point, x: point.x + delta * Math.sin(report.before.angle),
        y: point.y - delta * Math.cos(report.before.angle) }],
    });
    await page.waitForFunction(previous => {
      const current = Number.parseFloat(document.querySelector('.world__mission .route-distance')?.textContent ?? '');
      return current < previous - 2;
    }, Number.parseFloat(report.before.distance), { timeout: 8500 });
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    report.trace=await page.evaluate(()=>{clearInterval(window.walkTick);return window.walkTrace;});
  }
  report.after = { position: await where(), ...(await steering()) };
  assert.ok(Math.hypot(report.after.position.x - report.before.position.x, report.after.position.z - report.before.position.z) > 1.0);
  assert.ok(parseFloat(report.after.distance) < parseFloat(report.before.distance) - 2, '摇杆移动后目标距离没有缩短');
  await page.locator('.field-bearing > svg:visible,.world__mission .world__objective-arrow:visible').first().waitFor();
  assert.equal(report.before.missionDistance, report.before.distance);
  assert.equal(report.after.missionDistance, report.after.distance);
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  await browser.close();
  await writeFile(output, JSON.stringify(report, null, 2));
}
