// 稳态 CPU 剖析：CDP Profiler 抓 5 秒，聚合 self time，定位非渲染开销。
// 用法：node scripts/qa/harbor-cpu-profile.mjs DIST_DIR REPORT.json [steady|startup]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';

const [distDir, reportFile, phase = 'steady'] = process.argv.slice(2);
assert.ok(['steady', 'startup'].includes(phase), 'Choose steady or startup');
assert.ok(distDir && reportFile, 'Usage: node scripts/qa/harbor-cpu-profile.mjs DIST_DIR REPORT.json [steady|startup]');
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
try {
  const viewport = { width: 1920, height: 1080 };
  const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  if (phase === 'startup') {
    await page.addInitScript(() => {
      window.__profileEvents = [];
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
        if (!renderer.isWebGLRenderer) return;
        // Diagnostic run only. Observe driver completion separately from the
        // first use of a program. Never change what the warmup waits for.
        const gl = renderer.getContext();
        const ext = gl.getExtension('KHR_parallel_shader_compile');
        const linked = new Map(), shaderIds = new WeakMap(), attached = new WeakMap();
        const sources = new Map();
        const records = window.__startupPrograms = [];
        const now = ()=>Math.round(performance.now()*10)/10;
        const observe = (method, callback) => {
          const original = gl[method];
          gl[method] = function(...args){
            if (!window.__profileWorldFrame) callback(...args);
            return original.apply(this,args);
          };
        };
        observe('shaderSource',(shader,source)=>{
          if(!sources.has(source))sources.set(source,sources.size);
          shaderIds.set(shader,sources.get(source));
        });
        observe('attachShader',(program,shader)=>{
          if(!attached.has(program)) attached.set(program,[]);
          attached.get(program).push(shaderIds.get(shader));
        });
        observe('linkProgram',program=>{
          const item={ link:now(), sources:attached.get(program), uses:0 };
          records.push(item);
          linked.set(program,item);
        });
        observe('useProgram',program=>{
          const item=linked.get(program);
          if(!item) return;
          item.firstUse ??= now();
          item.uses++;
        });
        let scheduled=false;
        const readPrograms=()=>{
          scheduled=false;
          let pending=false;
          for (const p of renderer.info.programs) {
            const item=linked.get(p.program);
            if(!item) continue;
            if(item.id===undefined){
              item.id=p.id;
              item.name=p.name;
              item.key=p.cacheKey.slice(-88);
            }
            if(ext && item.ready===undefined){
              if(gl.getProgramParameter(p.program,ext.COMPLETION_STATUS_KHR)) item.ready=now();
              else pending=true;
            }
          }
          if(pending && !window.__profileWorldFrame){
            setTimeout(readPrograms,40);
            scheduled=true;
          }
        };
        let pendingHdr;
        for (const name of ['compile', 'render']) {
          const original = renderer[name];
          renderer[name] = function (...args) {
            const start = performance.now();
            const target = this.getRenderTarget();
            const screen = target === null;
            const result = original.apply(this, args);
            const end = performance.now();
            if (!window.__profileWorldFrame) {
              const world = window.__worldPerf;
              if (name === 'render' && this.domElement.matches('.world__canvas canvas')) {
                if (target && target.depthTexture && args[1]?.isPerspectiveCamera && target.texture.type===1016
                    && target.width===this.domElement.width && target.height===this.domElement.height) {
                  pendingHdr=target.texture;
                } else if (screen && pendingHdr && world?.active + world?.dormant > 0 &&
                    args[0]?.children?.[0]?.material?.uniforms?.tDrawn?.value === pendingHdr) {
                  window.__profileWorldFrame=end;
                }
              }
              if(!scheduled || window.__profileWorldFrame) readPrograms();
              window.__profileEvents.push({ name, screen, start, end, programs: this.info.programs.length });
            }
            return result;
          };
        }
      });
    });
    await cdp.send('Profiler.start');
  }
  await page.goto(new URL('#/world', base).href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worldPerf?.active + window.__worldPerf?.dormant > 0
    && typeof window.__worldFrameCamera === 'function', null, { timeout: 300_000 });
  await page.waitForFunction(() => window.__worldShaderWarmupDone === true, null, { timeout: 300_000 }).catch(() => {});
  if (phase === 'startup') {
    await page.waitForFunction(() => window.__profileWorldFrame > 0, null, { timeout: 300_000 });
  } else {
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

    await cdp.send('Profiler.start');
    await page.waitForTimeout(5000);
  }
  const { profile } = await cdp.send('Profiler.stop');

  const byId = new Map(profile.nodes.map(node => [node.id, node]));
  const self = new Map();
  const delta = profile.timeDeltas;
  let total = 0;
  profile.samples.forEach((id, index) => {
    const node = byId.get(id);
    const dt = delta[index] ?? 0;
    total += dt;
    const frame = node.callFrame;
    const key = `${frame.functionName || '(anonymous)'} @${frame.url.split('/').pop()}:${frame.lineNumber}:${frame.columnNumber}`;
    self.set(key, (self.get(key) ?? 0) + dt);
  });
  const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)
    .map(([key, us]) => ({ key, ms: +(us / 1000).toFixed(1), share: +((us / total) * 100).toFixed(1) }));

  const events = phase === 'startup' ? await page.evaluate(() => window.__profileEvents) : undefined;
  const programs = phase === 'startup' ? await page.evaluate(() => window.__startupPrograms) : undefined;
  await mkdir(dirname(reportFile), { recursive: true });
  await writeFile(reportFile, JSON.stringify({ base, distDir, phase, events, programs, totalMs: +(total / 1000).toFixed(1), rows }, null, 2));
  console.log(`采样总时长 ${(total / 1000).toFixed(0)} ms`);
  for (const row of rows) console.log(`${row.ms.toString().padStart(8)} ms  ${row.share.toString().padStart(5)}%  ${row.key}`);
} finally {
  await browser.close();
  server.close();
}
