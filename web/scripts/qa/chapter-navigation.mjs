import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.env.ECHO_QA_URL ?? 'http://127.0.0.1:4301/';
const output = process.env.ECHO_QA_REPORT ?? '.ui-review/2026-12-07-gv45/chapter-navigation.json';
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
      xp: 180, cores: 20, knowledge: { data: true }, legacyLearningPath: false,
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
  await page.goto(url + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldPerf?.active > 0, null, { timeout: 85000 });
  const objective = page.getByRole('region', { name: '当前主线任务' });
  await objective.getByText(/主线 4\/14/).waitFor({ timeout: 10000 });
  const where = () => page.evaluate(() => ({ ...window.__worldPerf }));
  const steering = () => page.evaluate(() => {
    const arrow = document.querySelector('.world__main-objective .world__objective-arrow');
    const distance = document.querySelector('.world__main-objective small > span')?.textContent;
    return { angle: Number(arrow?.style.transform.match(/rotate\((-?[\d.]+)rad\)/)?.[1]), distance };
  });
  report.before = { position: await where(), ...(await steering()) };
  await page.waitForFunction(() => /\d+ m/.test(document.querySelector('.world__main-objective small > span')?.textContent ?? ''),
    null, { timeout: 6000 });
  report.before = { position: await where(), ...(await steering()) };
  assert.ok(Number.isFinite(report.before.angle));
  assert.match(report.before.distance, /^\d+ m$/);
  await page.getByText('正在绘制晴岚物语…').waitFor({state:'hidden',timeout:60000});
  await page.evaluate(()=>{
    window.walkTrace=[];
    const start=performance.now();
    window.walkTick=setInterval(()=>{
      const {x,z,speed}=window.__worldPerf;
      const distance=document.querySelector('.world__main-objective small > span')?.textContent;
      const turn=document.querySelector('.world__objective-arrow')?.style.transform;
      window.walkTrace.push({time:Math.round(performance.now()-start),x,z,speed,distance,turn});
    },200);
  });
  const stick = await page.getByRole('button', { name: '移动摇杆' }).boundingBox();
  assert.ok(stick);
  const point = { id: 1, x: stick.x + stick.width * 0.5, y: stick.y + stick.height * 0.5 };
  report.stick=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.outerHTML.slice(0,200),point);
  const delta = stick.width * 0.34;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  try {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ ...point, x: point.x + delta * Math.sin(report.before.angle),
        y: point.y - delta * Math.cos(report.before.angle) }],
    });
    await page.waitForFunction(previous => {
      const current = Number.parseFloat(document.querySelector('.world__main-objective small > span')?.textContent ?? '');
      return current < previous - 2;
    }, Number.parseFloat(report.before.distance), { timeout: 8500 });
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    report.trace=await page.evaluate(()=>{clearInterval(window.walkTick);return window.walkTrace;});
    await page.screenshot({path:output+'.png'});
  }
  report.after = { position: await where(), ...(await steering()) };
  assert.ok(Math.hypot(report.after.position.x - report.before.position.x, report.after.position.z - report.before.position.z) > 1.0);
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  await browser.close();
  await writeFile(output, JSON.stringify(report, null, 2));
}
