// 稳态帧成本归因：用 gl.finish() 量真实 GPU 耗时，并按开关逐项拆解。
// 用法：node scripts/qa/harbor-frame-cost.mjs DIST_DIR REPORT.json
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';

const [distDir, reportFile] = process.argv.slice(2);
assert.ok(distDir && reportFile, 'Usage: node scripts/qa/harbor-frame-cost.mjs DIST_DIR REPORT.json');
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
    // 记录每个 rAF 回调的 JS 耗时，区分游戏逻辑与渲染提交。
    const raf = window.requestAnimationFrame.bind(window);
    window.__raf = { ms: 0, count: 0 };
    window.requestAnimationFrame = callback => raf(time => {
      const started = performance.now();
      callback(time);
      const frame = window.__raf;
      frame.ms += performance.now() - started;
      frame.count += 1;
    });
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
      if (!renderer.isWebGLRenderer || window.__r) return;
      window.__r = renderer;
      const gl = renderer.getContext();
      const original = renderer.render;
      renderer.render = function (...args) {
        if (args[0] && args[0].isScene && !window.__scene) { window.__scene = args[0]; window.__camera = args[1]; }
        const started = performance.now();
        const result = original.apply(this, args);
        // gl.finish() 在 Chrome 里不会阻塞到 GPU 进程完成，用 1x1 readPixels 强制同步。
        try {
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, window.__px ?? (window.__px = new Uint8Array(4)));
        } catch { gl.finish(); }
        const frame = window.__frame ?? (window.__frame = { ms: 0, calls: 0, tris: 0 });
        frame.ms += performance.now() - started;
        frame.calls += 1;
        frame.tris += this.info.render.triangles;
        return result;
      };
    });
  });
  await page.goto(new URL('#/world', base).href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worldPerf?.active + window.__worldPerf?.dormant > 0
    && typeof window.__worldFrameCamera === 'function', null, { timeout: 300_000 });
  await page.waitForFunction(() => window.__worldShaderWarmupDone === true, null, { timeout: 300_000 }).catch(() => {});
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
  await page.waitForTimeout(6000);

  const result = await page.evaluate(async () => {
    const R = window.__r;
    const scene = window.__scene;
    const wait = n => new Promise(done => { let i = 0; const step = () => (++i >= n ? done() : requestAnimationFrame(step)); requestAnimationFrame(step); });
    const measure = async (label, frames = 20) => {
      await wait(8);
      const gpu = [], js = [], total = [];
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        await new Promise(requestAnimationFrame);
        const span = performance.now() - t0;
        const frame = window.__frame;
        const rafFrame = window.__raf;
        if (!frame || frame.calls === 0) continue;
        gpu.push(frame.ms);
        js.push(rafFrame.ms);
        total.push(span);
        window.__frame = { ms: 0, calls: 0, tris: 0 };
        window.__raf = { ms: 0, count: 0 };
      }
      const med = list => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length * 0.5)] ?? 0; };
      const p95 = list => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length * 0.95)] ?? 0; };
      return { label, renderP50: med(gpu), renderP95: p95(gpu), jsP50: med(js), jsP95: p95(js),
        spanP50: med(total), spanP95: p95(total), samples: gpu.length };
    };
    const out = [];
    out.push(await measure('baseline'));

    const waters = [];
    scene.traverse(o => {
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      if (mats.some(m => m && m.name === 'AaaReflectiveWaterShader')) waters.push(o);
    });
    const vis = waters.map(w => w.visible);
    waters.forEach(w => { w.visible = false; });
    out.push(await measure('water-hidden'));
    waters.forEach((w, i) => { w.visible = vis[i]; });

    const shadowOn = R.shadowMap.enabled;
    R.shadowMap.enabled = false;
    out.push(await measure('shadows-off'));
    R.shadowMap.enabled = shadowOn;

    const byMaterial = new Map();
    scene.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m) return;
      const key = m.name || m.type;
      const entry = byMaterial.get(key) ?? { key, meshes: 0, triangles: 0 };
      entry.meshes += 1;
      entry.triangles += (o.geometry?.index?.count ?? o.geometry?.attributes?.position?.count ?? 0) / 3;
      byMaterial.set(key, entry);
    });
    const top = [...byMaterial.values()].sort((a, b) => b.triangles - a.triangles).slice(0, 25);

    return { measurements: out, waterMeshes: waters.length, topMaterials: top,
      programs: R.info.programs?.length ?? 0, textures: R.info.memory.textures, geometries: R.info.memory.geometries };
  });

  await mkdir(dirname(reportFile), { recursive: true });
  await writeFile(reportFile, JSON.stringify({ base, distDir, viewport, ...result, errors }, null, 2));
  console.log('--- 稳态帧成本 (render + gl.finish) ---');
  for (const row of result.measurements) {
    console.log(`${row.label.padEnd(14)} render(含finish)=${row.renderP50.toFixed(2).padStart(7)} ms  rAF回调JS=${row.jsP50.toFixed(2).padStart(7)} ms  帧间隔=${row.spanP50.toFixed(2).padStart(7)} ms`);
  }
  console.log(`waterMeshes=${result.waterMeshes} programs=${result.programs} textures=${result.textures} geometries=${result.geometries}`);
  console.log('--- 三角形最多的材质 ---');
  for (const row of result.topMaterials.slice(0, 14)) {
    console.log(`${Math.round(row.triangles).toString().padStart(9)} tris  ${String(row.meshes).padStart(5)} meshes  ${row.key}`);
  }
  if (errors.length) console.log('errors', errors);
} finally {
  await browser.close();
  server.close();
}
