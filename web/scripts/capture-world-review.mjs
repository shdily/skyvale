import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const shots = {
  'world-canyon-arch': { x: 206, z: 234, yaw: -0.35, tilt: 0.24, zoom: 11 },
  'world-arch-basin': { x: 203, z: 217, yaw: -0.68, tilt: 0.45, zoom: 11 },
  'world-canyon-dawn': { x: -53, z: 227, yaw: 0.36, tilt: 0.17, zoom: 10 },
  'world-canyon-tide': { x: 455, z: 229, yaw: -0.40, tilt: 0.20, zoom: 10 },
  'world-sky': { x: -53, z: 227, yaw: 0.20, tilt: -0.18, zoom: 11 },
  'showcase-harbor-sunset': { x: -87, z: 10, yaw: Math.PI / 2, eye: [-78, 2.62, 10.62], target: [-147, 19.5, 10], weather: 'sunset' },
  'showcase-mirror-spires': { x: 224, z: -41.5, yaw: -0.19, eye: [222.5, 4.37, -32.5], target: [238, 11.5, -91] },
  'showcase-rain-bridge': { x: 166, z: 102, yaw: 0, tilt: 0.11, zoom: 10, weather: 'rain' },
  'showcase-snow-blizzard': { x: -33, z: 62, yaw: -2.7, tilt: 0.08, zoom: 8, weather: 'snow' },
  'showcase-storm-citadel': { x: 468, z: -63, yaw: 0, eye: [467, 27.2, -52], target: [468, 34, -105], weather: 'storm' },
  'showcase-portal-ref20': { x: -60, z: -77, yaw: 0.04, eye: [-59.3, 7.1, -68.4], target: [-59, 7.7, -100] },
  'sanctuary-cavern-gorge': { sanctuary: 'dawn-cavern', x: 0, z: 14, yaw: 0, tilt: 0.14, zoom: 11 },
  'sanctuary-grotto-curtain': { sanctuary: 'waterfall-grotto', x: 0, z: 34, yaw: Math.PI, tilt: -0.12, zoom: 10 },
  'sanctuary-grotto-lagoon': { sanctuary: 'waterfall-grotto', x: 1.30, z: 24.75, yaw: 0, tilt: 0.17, zoom: 9 },
  'sanctuary-illusion-ocean': { sanctuary: 'mirror-illusion', x: 0, z: 34, yaw: 0, tilt: 0.08, zoom: 10 },
  'sanctuary-ruins-citadel': { sanctuary: 'tide-echo-ruins', x: 0, z: 42, yaw: 0, tilt: 0.16, zoom: 10 },
};

const base = process.env.ECHO_REVIEW_URL ?? 'http://127.0.0.1:5184/';
const out = process.env.ECHO_REVIEW_OUT ?? '.ui-review/2026-12-07-gv30';
const native = !process.env.ECHO_REVIEW_PREVIEW;
const freezeMotion = process.env.ECHO_REVIEW_FREEZE === '1';
const compact = process.env.ECHO_REVIEW_COMPACT === '1';
const width = native ? 7680 : 1536;
const height = native ? 4320 : 864;
const readyTimeout = 240_000;
const keys = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const context = await browser.newContext({
  viewport: { width: 1536, height: 864 }, screen: { width, height }, deviceScaleFactor: 1,
  reducedMotion: freezeMotion ? 'reduce' : 'no-preference',
});
if (compact) await context.addInitScript(() => {
  Object.defineProperty(navigator, 'hardwareConcurrency', { value: 4 });
});
const page = await context.newPage();
const capture = await context.newCDPSession(page);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => {
  if (message.type() === 'error') errors.push(message.text());
});
const report = JSON.parse(await readFile(out + '/report.json', 'utf8').catch(() => '{}'));
try {
  await mkdir(out, { recursive: true });
  await page.goto(base + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const perf = window.__worldPerf;
    return perf && perf.active + perf.dormant > 0 && window.__worldPlacePlayer
      && document.querySelector('.world__canvas canvas');
  }, null, { timeout: readyTimeout });
  // 渲染器在并行着色器预编译就绪前挂起绘制；必须等就绪标记再取景，否则截到未绘制的画布。
  await page.waitForFunction(() => window.__worldShaderWarmupDone === true, null, { timeout: 300_000 }).catch(() => {});
  if (native) await page.setViewportSize({ width, height });
  await page.addStyleTag({ content: '.world--adventure > :not(.world__canvas), .toast-stack { visibility: hidden !important; }' });
  for (const name of keys.length ? keys : Object.keys(shots)) {
    const shot = shots[name];
    assert.ok(shot, name);
    console.log(`Framing ${name}`);
    const { sanctuary = null, weather = 'clear' } = shot;
    const currentSanctuary = await page.evaluate(() => window.__worldPerf.sanctuaryId);
    if (currentSanctuary && currentSanctuary !== sanctuary) {
      await page.evaluate(() => window.__worldExitSanctuary());
      await page.waitForFunction(() => !window.__worldPerf?.sanctuaryId, null, { timeout: readyTimeout });
    }
    await page.evaluate(mode => window.__worldSetWeather(mode, true), weather);
    if (sanctuary && sanctuary !== currentSanctuary) {
      await page.evaluate(id => window.__worldEnterSanctuary(id, true), sanctuary);
    }
    await page.waitForFunction(({ sanctuary, weather }) => (
      window.__worldPerf?.sanctuaryId === sanctuary && window.__worldPerf?.weather === weather
    ), { sanctuary, weather }, { timeout: readyTimeout });
    await page.evaluate(({ x, z, yaw, tilt, zoom }) => window.__worldPlacePlayer(x, z, yaw, tilt, zoom), shot);
    await page.waitForFunction(({ x, z, tolerance }) => {
      const p = window.__worldPerf;
      return p && Math.hypot(p.x - x, p.z - z) < tolerance;
    }, { ...shot, tolerance: name.startsWith('showcase-') ? 24 : 2 }, { timeout: readyTimeout });
    if (shot.eye && shot.target) {
      await page.evaluate(({ eye, target }) => window.__worldFrameCamera(eye, target), shot);
    }
    await page.waitForTimeout(shot.weather === 'storm' ? 180 : 1150);
    const perf = await page.evaluate(() => {
      const canvas = document.querySelector('.world__canvas canvas');
      const gl = canvas.getContext('webgl2');
      const gpu = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        ...window.__worldPerf,
        buffer: [canvas.width, canvas.height],
        renderer: gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : null,
      };
    });
    const file = name + (native ? '-8k.png' : '-preview.png');
    // Faster PNG encoding keeps native pixels and avoids repeatedly waiting for
    // page-wide layout stabilization while the WebGL scene animates.
    const png = Buffer.from((await capture.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, optimizeForSpeed: true,
    })).data, 'base64');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], 'unexpected PNG dimensions');
    await writeFile(out + '/' + file, png);
    report[name] = { file, shot, freezeMotion, compact, perf, errors: errors.splice(0) };
    console.log(name, JSON.stringify(report[name]));
    await writeFile(out + '/report.json', JSON.stringify(report, null, 2));
    if (native) assert.deepEqual(perf.buffer, [width, height], 'WebGL drawing buffer must be native 8K');
    assert.deepEqual(report[name].errors, []);
  }
} catch (error) {
  const perf = await page.evaluate(() => window.__worldPerf).catch(() => null);
  console.error('Capture stopped', JSON.stringify({ errors, perf }));
  throw error;
} finally {
  await browser.close();
}
