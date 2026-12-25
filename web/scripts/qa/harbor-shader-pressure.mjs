import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const [url, reportFile] = process.argv.slice(2);
assert.ok(url && reportFile, 'Usage: node scripts/qa/harbor-shader-pressure.mjs URL REPORT.json');
const viewport = { width: 1920, height: 1080 };
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11'] });
try {
  const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    const observed = new Set();
    const observations = { slowCalls: [], samplerWarnings: [], longTasks: [] };
    window.echoShaderPressure = observations;
    new PerformanceObserver(list => {
      for (const { startTime, duration } of list.getEntries()) observations.longTasks.push({ startTime, duration });
    }).observe({ entryTypes: ['longtask'] });
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
      if (!renderer.isWebGLRenderer) return;
      const gl = renderer.getContext();
      window.echoPressureRenderer = renderer;
      for (const name of ['linkProgram', 'useProgram', 'getProgramParameter', 'getUniformLocation', 'texStorage2D', 'texSubImage2D']) {
        const original = gl[name];
        gl[name] = function (...args) {
          const start = performance.now();
          const result = original.apply(this, args);
          const duration = performance.now() - start;
          if (duration >= 25) {
            const program = renderer.info.programs?.find(program => program.program === args[0]);
            observations.slowCalls.push({ name, start, duration, program: program?.name ?? null });
          }
          return result;
        };
      }
      const warn = console.warn;
      const types = new Set(Object.getOwnPropertyNames(WebGL2RenderingContext.prototype)
        .concat(Object.getOwnPropertyNames(WebGLRenderingContext.prototype))
        .filter(name => /^(INT_|UNSIGNED_INT_)?SAMPLER_/.test(name)).map(name => gl[name]));
      let programBeingUploaded;
      const renderBufferDirect = renderer.renderBufferDirect;
      renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
        programBeingUploaded = material;
        return renderBufferDirect.call(this, camera, scene, geometry, material, object, group);
      };
      console.warn = function (...args) {
        const message = String(args[0]);
        if (!message.startsWith('THREE.WebGLTextures: Trying to use')) return warn.apply(this, args);
        const program = gl.getParameter(gl.CURRENT_PROGRAM);
        const key = renderer.info.programs?.find(item => item.program === program)?.cacheKey;
        if (observed.has(key)) return;
        observed.add(key);
        const uniforms = [];
        if (program) {
          const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
          for (let index = 0; index < count; index++) {
            const uniform = gl.getActiveUniform(program, index);
            if (uniform && types.has(uniform.type)) uniforms.push({ name: uniform.name, size: uniform.size });
          }
        }
        observations.samplerWarnings.push({ message, key, uniforms, material: programBeingUploaded?.name,
          type: programBeingUploaded?.type, at: performance.now() });
        return warn.apply(this, args);
      };
    });
  });
  await page.goto(new URL('#/world', url).href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worldPerf?.active + window.__worldPerf?.dormant > 0, null, { timeout: 240_000 });
  await page.evaluate(() => {
    window.__worldSetWeather('sunset', true);
    window.__worldPlacePlayer(-87, 10, Math.PI / 2);
    window.__worldFrameCamera([-78, 6.4, 29], [-147, 1, 14]);
  });
  await page.waitForTimeout(5000);
  const report = await page.evaluate(() => {
    const gl = window.echoPressureRenderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return { ...window.echoShaderPressure, readyMs: performance.now(),
      renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      limits: { fragment: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), combined: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) } };
  });
  await mkdir(dirname(reportFile), { recursive: true });
  await writeFile(reportFile, JSON.stringify({ url, viewport, errors, ...report }, null, 2));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
