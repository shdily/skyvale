import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.env.ECHO_QA_URL ?? 'http://127.0.0.1:4288/';
const output = process.env.ECHO_QA_REPORT ?? '.ui-review/2026-12-07-gv33/cold-entry-breakdown.json';
const profilePath = process.env.ECHO_QA_CPU_PROFILE;
const id = process.argv[2] ?? 'waterfall-grotto';
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const viewport = { width: 844, height: 390 };
const errors = [];
try {
  const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
      if (renderer.isWebGLRenderer) window.echoRenderer = renderer;
    });
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', event => { if (event.type() === 'error') errors.push(event.text()); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    ...viewport, screenWidth: viewport.width, screenHeight: viewport.height, mobile: true, deviceScaleFactor: 1,
    screenOrientation: { type: 'landscapePrimary', angle: 90 },
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(base + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldPerf?.active > 0 && window.echoRenderer, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  if (profilePath) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
    await cdp.send('Profiler.start');
  }
  const breakdown = await page.evaluate(async (sanctuary) => {
    const renderer = window.echoRenderer;
    const gl = renderer.getContext();
    const monitored = ['compileShader', 'linkProgram', 'getShaderParameter', 'getProgramParameter', 'getProgramInfoLog', 'getShaderInfoLog',
      'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation', 'texImage2D', 'texSubImage2D',
      'compressedTexImage2D', 'generateMipmap', 'bufferData', 'drawElements', 'drawArrays'];
    const api = Object.fromEntries(monitored.map(name => [name, { calls: 0, milliseconds: 0 }]));
    const slowCalls = [];
    const frames = [];
    for (const name of monitored) {
      const original = gl[name];
      gl[name] = function(...args) {
        const start = performance.now();
        const result = original.apply(this, args);
        const stats = api[name];
        const elapsed = performance.now() - start;
        stats.calls++;
        stats.milliseconds += elapsed;
        if (elapsed > 35) {
          const program = renderer.info.programs.find(item => item.program === args[0]);
          slowCalls.push({ api: name, elapsed, shaderName: program?.name ?? null, key: program?.cacheKey ?? null });
        }
        return result;
      };
    }
    const render = renderer.render;
    renderer.render = function(scene, camera) {
      const isMain = camera.isPerspectiveCamera && this.getRenderTarget() === null;
      const start = performance.now();
      const result = render.call(this, scene, camera);
      if (isMain && frames.length < 8) frames.push({ start, milliseconds: performance.now() - start });
      return result;
    };
    const programCountBefore = renderer.info.programs.length;
    const start = performance.now();
    window.__worldEnterSanctuary(sanctuary, true);
    const placementMs = performance.now() - start;
    await new Promise(resolve => {
      const waitFrame = () => frames.length >= 8 ? resolve() : requestAnimationFrame(waitFrame);
      requestAnimationFrame(waitFrame);
    });
    const toFirstSubmittedFrame = frames[0].start + frames[0].milliseconds - start;
    const timings = Object.fromEntries(Object.entries(api).map(([name, row]) => [name,
      { calls: row.calls, milliseconds: Number(row.milliseconds.toFixed(2)) }]));
    return { placementMs, toFirstSubmittedFrame, frames, timings, slowCalls, programCountBefore,
      programCountAfter: renderer.info.programs.length, lowSpec: window.__worldPerf.sanctuaryLowSpec };
  }, id);
  assert.equal(breakdown.lowSpec, false, 'Hardware hints must not simplify sanctuary geometry');
  assert.deepEqual(errors, []);
  if (profilePath) {
    const { profile } = await cdp.send('Profiler.stop');
    await writeFile(profilePath, JSON.stringify(profile));
  }
  await writeFile(output, JSON.stringify({ url: base, id, viewport, cpuThrottle: 4, breakdown, errors }, null, 2));
} finally {
  await browser.close();
}
