// 诊断探针：定位海港首帧与稳态帧的真实瓶颈。
// 记录 renderer.info（draw calls / 三角形 / programs / textures / geometries）、
// 每次 render 调用耗时（区分首帧着色器编译与稳态）、主线程 long task。
// 用法：node scripts/qa/harbor-draw-probe.mjs DIST_DIR REPORT.json
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';

const [distDir, reportFile] = process.argv.slice(2);
assert.ok(distDir && reportFile, 'Usage: node scripts/qa/harbor-draw-probe.mjs DIST_DIR REPORT.json');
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
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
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
    window.__probe = { renders: [], longTasks: [], renderer: null };
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          window.__probe.longTasks.push({ start: entry.startTime, duration: entry.duration });
        }
      }).observe({ entryTypes: ['longtask'] });
    } catch { /* longtask unsupported */ }
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
      if (!renderer.isWebGLRenderer || window.__probe.renderer) return;
      window.__probe.renderer = renderer;
      const original = renderer.render;
      renderer.render = function (...args) {
        const before = new Set((this.info.programs ?? []).map(p => p.id));
        const started = performance.now();
        const result = original.apply(this, args);
        const elapsed = performance.now() - started;
        const info = this.info;
        const added = (info.programs ?? []).filter(p => !before.has(p.id)).map(p => p.name || '(unnamed)');
        window.__probe.renders.push({
          t: started, ms: elapsed,
          calls: info.render.calls, triangles: info.render.triangles,
          programs: info.programs?.length ?? 0,
          textures: info.memory.textures, geometries: info.memory.geometries,
          added,
        });
        return result;
      };
    });
  });
  const navStart = Date.now();
  await page.goto(new URL('#/world', base).href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worldPerf?.active + window.__worldPerf?.dormant > 0
    && typeof window.__worldFrameCamera === 'function', null, { timeout: 300_000 });
  const worldReadyMs = Date.now() - navStart;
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
  const placedMs = Date.now() - navStart;
  await page.waitForTimeout(8000);
  const data = await page.evaluate(() => {
    const probe = window.__probe;
    const renders = probe.renders;
    const recent = renders.slice(-60);
    const ms = recent.slice(1).map((r, i) => r.t - recent[i].t).sort((a, b) => a - b);
    const last = renders.at(-1);
    const programs = probe.renderer?.info.programs?.map(p => ({ name: p.name, type: p.type })) ?? [];
    return {
      renderCount: renders.length,
      firstRenders: renders.slice(0, 12).map(r => ({ t: Math.round(r.t), ms: Math.round(r.ms), calls: r.calls, programs: r.programs })),
      slowestRenders: [...renders].sort((a, b) => b.ms - a.ms).slice(0, 8)
        .map(r => ({ t: Math.round(r.t), ms: Math.round(r.ms), calls: r.calls, triangles: r.triangles, programs: r.programs, added: r.added })),
      steady: {
        samples: ms.length,
        p50Ms: ms[Math.floor(ms.length * 0.5)] ?? null,
        p95Ms: ms[Math.floor(ms.length * 0.95)] ?? null,
        maxMs: ms.at(-1) ?? null,
      },
      lastFrame: last,
      programCount: programs.length,
      programNames: [...new Set(programs.map(p => p.name))].slice(0, 80),
      longTasks: probe.longTasks.slice(0, 40),
      longTaskTotalMs: probe.longTasks.reduce((sum, t) => sum + t.duration, 0),
      longestTaskMs: probe.longTasks.reduce((max, t) => Math.max(max, t.duration), 0),
    };
  });
  const result = { base, distDir, viewport, worldReadyMs, placedMs, ...data, errors };
  await mkdir(dirname(reportFile), { recursive: true });
  await writeFile(reportFile, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({
    worldReadyMs, placedMs, renderCount: data.renderCount, programCount: data.programCount,
    steady: data.steady, lastFrame: data.lastFrame,
    longestTaskMs: data.longestTaskMs, longTaskTotalMs: data.longTaskTotalMs, errors,
  }, null, 1));
} finally {
  await browser.close();
  server.close();
}
