// The uniform probes synchronize the GPU. Keep them out of frame timing runs.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [base, out, device = 'desktop'] = process.argv.slice(2);
const url = new URL(base);
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
const compact = device === 'compact';
url.hash = '/world';
await mkdir(out, { recursive: true });
const report = { errors: [], device, views: [] };
// Match the order in each paintVariants map, including reserved slots.
// The harbor's plaster swatch has no geometry. The old instrument swatches
// still get checked if a ship carrying them returns to the visible scene.
const order = {
  'painted-joinery': ['timber', 'boards', 'hull', 'plaster', 'tile', 'rope', 'bronze', 'lamp'],
  'painted-relic': ['crystal', 'lens', 'bronze', 'enamel'],
  'tidal-marker': ['stone', 'bronze', 'crystal'],
  'painted-instrument': ['hull', 'deck', 'armor', 'glass'],
};
const active = ['painted-joinery', 'painted-relic', 'tidal-marker'];
const expected = active.flatMap(family => order[family].filter(name => name !== 'plaster').map(name => family + '/' + name));
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: compact ? { width: 844, height: 390 } : { width: 1920, height: 1080 },
    hasTouch: compact, isMobile: compact, deviceScaleFactor: 1 });
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text().slice(0, 400)); });
  await page.addInitScript(({ small, order }) => {
    if (small) {
      Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });
      Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
    }
    const checks = window.paintChecks = { draws: {}, mismatches: [], declared: {}, programs: {} };
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: r }) => {
      if (!r.isWebGLRenderer) return;
      const gl = r.getContext();
      const direct = r.renderBufferDirect;
      const inspected = new WeakMap();
      const declared = new WeakSet();
      const scenes = new Set();
      // Materials are streamed. Re-inspect the actual scene after each move.
      function inspect(m) {
        const family = m.customProgramCacheKey();
        const name = m.userData.paintFinish;
        if (!order[family] && !name) return;
        const key = family + '/' + name;
        const expected = order[family]?.indexOf(name) ?? -1;
        if (!declared.has(m)) {
          declared.add(m);
          checks.declared[key] = (checks.declared[key] || 0) + 1;
          if (expected < 0) checks.mismatches.push({ key, phase: 'unknown' });
        }
        const uniforms = r.properties.get(m).uniforms;
        if (uniforms && uniforms.uFinish?.value !== expected) {
          checks.mismatches.push({ key, id: uniforms.uFinish?.value, phase: 'prepared' });
        }
        return { key, expected };
      }
      window.paintScan = () => {
        for (const scene of scenes) {
          scene.traverse(o => {
            if (o.material) for (const m of [].concat(o.material)) inspect(m);
          });
        }
        scenes.clear();
        const { x, z, weather } = window.__worldPerf;
        return { keys: Object.keys(checks.draws).sort(), x, z, weather };
      };
      r.renderBufferDirect = function(camera, scene, geometry, material) {
        const result = direct.apply(this, arguments);
        if (!window.paintPose || !material.userData.paintFinish || inspected.get(material) === window.paintPose) return result;
        inspected.set(material, window.paintPose);
        if (scene?.isScene) scenes.add(scene);
        const { key, expected } = inspect(material);
        const program = r.properties.get(material).currentProgram;
        const loc = gl.getUniformLocation(program.program, 'uFinish');
        const id = loc && gl.getUniform(program.program, loc);
        if (id !== expected || gl.getParameter(gl.CURRENT_PROGRAM) !== program.program) {
          checks.mismatches.push({ key, id, program: program.id, phase: 'draw', view: window.paintPose });
        }
        checks.draws[key] = (checks.draws[key] || 0) + 1;
        checks.programs[program.id] ??= [];
        if (!checks.programs[program.id].includes(key)) checks.programs[program.id].push(key);
        return result;
      };
      const render = r.render;
      r.render = function(scene, camera) {
        if (window.paintPose && camera.isPerspectiveCamera && scene.isScene) {
          scenes.add(scene);
          window.paintPasses++;
        }
        return render.apply(this, arguments);
      };
    });
  }, { small: compact, order });
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0 &&
    !document.querySelector('.world__loading'), null, { timeout: 120000 });
  await page.locator('.sea-passage').first().waitFor({ state: 'hidden', timeout: 90000 });
  for (const [name, x, z, yaw, weather] of [
    ['home', -87, 10, Math.PI / 2, 'clear'], ['quay', -108, 10, Math.PI / 2, 'sunset'],
    ['rain', 166, 102, 0, 'rain'], ['gate', -62, -90, 0, 'clear'], ['snow', -33, 62, -2.7, 'snow'],
    ['ruin', 46, 65, 0, 'clear'], ['court', -6, -22, 0, 'clear'], ['summit', 12, -70, 0, 'clear'],
  ]) {
    await page.evaluate(([name, x, z, yaw]) => {
      window.paintPose = name;
      window.paintPasses = 0;
      window.__worldPlacePlayer(x, z, yaw, .12, 7);
    }, [name, x, z, yaw]);
    // Let the outdoor camera settle before probing this view's weather.
    await page.waitForFunction(() => window.paintPasses > 1);
    await page.evaluate(weather => window.__worldSetWeather(weather, true), weather);
    await page.waitForFunction(weather => window.__worldPerf.weather === weather, weather);
    await page.waitForTimeout(750);
    const pose = await page.evaluate(() => window.paintScan());
    report.views.push({ name, x: pose.x, z: pose.z, weather: pose.weather, keys: pose.keys });
    assert.equal(pose.weather, weather, name);
    if (report.views.length > 1) {
      const last = report.views.at(-2);
      assert.ok(Math.hypot(last.x - pose.x, last.z - pose.z) > 1, 'Did not reach ' + name);
    }
  }
  Object.assign(report, await page.evaluate(() => window.paintChecks));
  console.log(device, report.declared, report.draws);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.mismatches, []);
  assert.deepEqual(expected.filter(key => !report.draws[key]), [], 'Missing live world finishes');
  assert.deepEqual(Object.keys(report.draws).sort(), Object.keys(report.declared).sort());
  for (const family of active) {
    assert.ok(Object.values(report.programs).some(keys => keys.filter(k => k.startsWith(family + '/')).length > 1),
      family + ' did not share a shader between finishes');
  }
  report.passed = true;
} finally {
  await browser.close();
  await writeFile(join(out, 'finishes.json'), JSON.stringify(report, null, 2));
}
