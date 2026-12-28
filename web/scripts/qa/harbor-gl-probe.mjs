// GL 级归因探针：把首帧耗时拆到 WebGL 调用上（着色器编译/链接、贴图上传、缓冲上传、绘制）。
// 用法：node scripts/qa/harbor-gl-probe.mjs DIST_DIR REPORT.json
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';

const [distDir, reportFile] = process.argv.slice(2);
assert.ok(distDir && reportFile, 'Usage: node scripts/qa/harbor-gl-probe.mjs DIST_DIR REPORT.json');
const root = resolve(distDir);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ktx2': 'image/ktx2', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream', '.rgba16f': 'application/octet-stream',
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    const info = await stat(file).catch(() => null);
    if (!info || info.isDirectory()) file = join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}/`;

const shot = { x: -87, z: 10, yaw: Math.PI / 2, eye: [-78, 6.4, 29], target: [-147, 1, 14] };
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const errors = [];
try {
  const viewport = { width: 1920, height: 1080 };
  const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    const stats = (window.__glStats = { calls: {}, bytes: {}, timeline: [] });
    const bump = (name, ms) => {
      const entry = stats.calls[name] ?? (stats.calls[name] = { count: 0, ms: 0, maxMs: 0 });
      entry.count += 1; entry.ms += ms; if (ms > entry.maxMs) entry.maxMs = ms;
    };
    const wrap = (proto, name, label = name) => {
      const original = proto[name];
      if (typeof original !== 'function') return;
      proto[name] = function (...args) {
        const started = performance.now();
        const result = original.apply(this, args);
        bump(label, performance.now() - started);
        return result;
      };
    };
    for (const context of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
      for (const name of ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter',
        'getProgramInfoLog', 'getShaderInfoLog', 'texImage2D', 'texSubImage2D', 'texStorage2D',
        'texImage3D', 'texSubImage3D', 'texStorage3D', 'bufferData', 'bufferSubData',
        'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced',
        'generateMipmap', 'readPixels', 'getError', 'finish', 'flush', 'blitFramebuffer',
        'checkFramebufferStatus', 'getUniformLocation', 'getActiveUniform', 'getActiveAttrib']) {
        wrap(context, name);
      }
    }
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
      if (!renderer.isWebGLRenderer || window.__probeRenderer) return;
      window.__probeRenderer = renderer;
      const original = renderer.render;
      renderer.render = function (...args) {
        // tone.ts uses a bare Camera with clip-space vertices. The presented
        // colour pass consumes the completed HDR target via tDrawn.
        const screen = !this.getRenderTarget() && !!args[0]?.children[0]?.material?.uniforms?.tDrawn?.value;
        const before = new Map(Object.entries(stats.calls).map(([k, v]) => [k, v.ms]));
        const started = performance.now();
        const result = original.apply(this, args);
        const elapsed = performance.now() - started;
        const delta = {};
        for (const [k, v] of Object.entries(stats.calls)) delta[k] = Math.round(v.ms - (before.get(k) ?? 0));
        stats.timeline.push({ t: started, ms: elapsed, screen, delta,
          calls: this.info.render.calls, programs: this.info.programs?.length ?? 0 });
        return result;
      };
    });
  });
  await page.goto(new URL('#/world', base).href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worldPerf?.active + window.__worldPerf?.dormant > 0
    && typeof window.__worldFrameCamera === 'function', null, { timeout: 300_000 });
  await page.evaluate(async shot => {
    window.__worldSetWeather('sunset', true);
    window.__worldPlacePlayer(shot.x, shot.z, shot.yaw);
    window.__worldFrameCamera(shot.eye, shot.target);
    for (let i = 0; i < 240; i++) {
      await new Promise(requestAnimationFrame);
      if (Math.hypot(window.__worldPerf.x - shot.x, window.__worldPerf.z - shot.z) <= 2
        && window.__worldPerf.weather === 'sunset') break;
    }
  }, shot);
  // Several non-presenting passes share a frame. A gap between two Bloom
  // passes measures neither throughput nor the displayed camera cadence.
  await page.waitForFunction(() => window.__glStats.timeline.filter(s=>s.screen).length>=40,
    null,{timeout:90000});
  await page.waitForTimeout(8000);
  const data = await page.evaluate(() => {
    const stats = window.__glStats;
    const slow = [...stats.timeline].sort((a, b) => b.ms - a.ms).slice(0, 8);
    const totals = Object.entries(stats.calls)
      .map(([k, v]) => ({ call: k, count: v.count, totalMs: Math.round(v.ms), maxMs: Math.round(v.maxMs) }))
      .sort((a, b) => b.totalMs - a.totalMs);
    const steady = stats.timeline.filter(r => r.screen).slice(-40);
    const steadyMs = steady.slice(1).map((r, i) => r.t - steady[i].t).sort((a, b) => a - b);
    return {
      totals,
      presentedFrames: steady.length,
      steadyRenders: steady,
      slowestRenders: slow,
      steadyFrameP50Ms: steadyMs[Math.floor(steadyMs.length * 0.5)] ?? null,
      steadyFrameP95Ms: steadyMs[Math.floor(steadyMs.length * 0.95)] ?? null,
      steadyRenderCallMs: steady.map(r => r.ms).sort((a, b) => a - b)[Math.floor(steady.length * 0.5)] ?? null,
      parallelCompile: !!window.__probeRenderer?.extensions.has('KHR_parallel_shader_compile'),
    };
  });
  const result = { base, distDir, viewport, ...data, errors };
  await mkdir(dirname(reportFile), { recursive: true });
  assert.equal(data.presentedFrames, 40);
  assert.ok(data.steadyFrameP50Ms > 0 && data.steadyFrameP95Ms >= data.steadyFrameP50Ms);
  await writeFile(reportFile, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ parallelCompile: data.parallelCompile, steadyFrameP50Ms: data.steadyFrameP50Ms,
    steadyRenderCallMs: data.steadyRenderCallMs, errors }, null, 1));
  console.log('--- GL 调用累计耗时 ---');
  for (const row of data.totals.slice(0, 14)) console.log(`${row.totalMs.toString().padStart(8)} ms  n=${String(row.count).padStart(7)}  max=${String(row.maxMs).padStart(7)}  ${row.call}`);
  console.log('--- 最慢 render 调用 ---');
  for (const row of data.slowestRenders) {
    const top = Object.entries(row.delta).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
    console.log(`t=${row.t} ms=${row.ms} calls=${row.calls} programs=${row.programs} | ${top.map(([k, v]) => `${k}=${v}`).join(' ')}`);
  }
} finally {
  await browser.close();
  server.close();
}
