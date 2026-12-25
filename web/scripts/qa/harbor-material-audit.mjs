// 材质与几何审计：定位 GPU 侧开销（transmission 二次渲染、physical 材质、阴影投射、三角形分布）。
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright';

const [distDir, reportFile] = process.argv.slice(2);
const root = resolve(distDir);
const TYPES = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.ktx2':'image/ktx2','.wasm':'application/wasm','.glb':'model/gltf-binary','.bin':'application/octet-stream','.rgba16f':'application/octet-stream' };
const server = createServer(async (req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1');let f=normalize(join(root,decodeURIComponent(u.pathname)));if(!f.startsWith(root)){res.writeHead(403).end();return;}const i=await stat(f).catch(()=>null);if(!i||i.isDirectory())f=join(root,'index.html');res.writeHead(200,{'content-type':TYPES[extname(f)]??'application/octet-stream','cache-control':'no-store'});res.end(await readFile(f));}catch{res.writeHead(404).end();}});
await new Promise(d=>server.listen(0,'127.0.0.1',d));
const base=`http://127.0.0.1:${server.address().port}/`;
const shot = { x: -87, z: 10, yaw: Math.PI / 2, eye: [-78, 6.4, 29], target: [-147, 1, 14] };
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, screen: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.addInitScript(() => { window.__THREE_DEVTOOLS__ = new EventTarget(); window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: r }) => { if (r.isWebGLRenderer && !window.__r) { window.__r = r; const o = r.render; r.render = function (...a) { if (a[0] && a[0].isScene && !window.__scene) { window.__scene = a[0]; } return o.apply(this, a); }; } }); });
  await page.goto(new URL('#/world', base).href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worldPerf?.active + window.__worldPerf?.dormant > 0 && typeof window.__worldFrameCamera === 'function', null, { timeout: 300_000 });
  await page.waitForFunction(() => window.__worldShaderWarmupDone === true, null, { timeout: 300_000 }).catch(() => {});
  await page.evaluate(async shot => { window.__worldSetWeather('sunset', true); window.__worldPlacePlayer(shot.x, shot.z, shot.yaw); window.__worldFrameCamera(shot.eye, shot.target); for (let i = 0; i < 240; i++) { await new Promise(requestAnimationFrame); if (Math.hypot(window.__worldPerf.x - shot.x, window.__worldPerf.z - shot.z) <= 2 && window.__worldPerf.weather === 'sunset') break; } }, shot);
  await page.waitForTimeout(5000);
  const data = await page.evaluate(() => {
    const scene = window.__scene;
    const stats = { transmission: [], clearcoat: [], sheen: [], iridescence: [], physical: 0, standard: 0, basic: 0, shader: 0,
      shadowCasters: 0, shadowCasterTris: 0, visibleMeshes: 0, visibleTris: 0, instanced: 0, transparent: 0, doubleSided: 0 };
    const groups = new Map();
    scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      const tris = (o.geometry?.index?.count ?? o.geometry?.attributes?.position?.count ?? 0) / 3;
      if (o.visible) { stats.visibleMeshes += 1; stats.visibleTris += tris; }
      if (o.castShadow && o.visible) { stats.shadowCasters += 1; stats.shadowCasterTris += tris; }
      if (o.isInstancedMesh) stats.instanced += 1;
      for (const m of mats) {
        if (!m) continue;
        if (m.isMeshPhysicalMaterial) stats.physical += 1;
        else if (m.isMeshStandardMaterial) stats.standard += 1;
        else if (m.isMeshBasicMaterial) stats.basic += 1;
        else if (m.isShaderMaterial) stats.shader += 1;
        if (m.transparent) stats.transparent += 1;
        if (m.side === 2) stats.doubleSided += 1;
        if (m.transmission > 0) stats.transmission.push({ name: m.name || m.type, transmission: m.transmission, tris: Math.round(tris) });
        if (m.clearcoat > 0) stats.clearcoat.push({ name: m.name || m.type, tris: Math.round(tris) });
        if (m.sheen > 0) stats.sheen.push({ name: m.name || m.type, tris: Math.round(tris) });
        if (m.iridescence > 0) stats.iridescence.push({ name: m.name || m.type, tris: Math.round(tris) });
        const key = (m.name || m.type) + (m.map ? '+map' : '') + (m.normalMap ? '+n' : '') + (m.roughnessMap ? '+r' : '') + (m.envMap ? '+env' : '');
        const g = groups.get(key) ?? { key, meshes: 0, tris: 0 };
        g.meshes += 1; g.tris += tris; groups.set(key, g);
      }
    });
    const big = [];
    scene.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const tris = (o.geometry?.index?.count ?? o.geometry?.attributes?.position?.count ?? 0) / 3;
      if (tris < 20000) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const wp = o.getWorldPosition(new o.position.constructor());
      const chain = []; let n = o; while (n && chain.length < 5) { if (n.name) chain.push(n.name); n = n.parent; }
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      big.push({ chain: chain.join(' < '), size: [Math.round(bb.max.x-bb.min.x), Math.round(bb.max.y-bb.min.y), Math.round(bb.max.z-bb.min.z)], name: o.name || '(unnamed)', tris: Math.round(tris), type: m?.type, matName: m?.name || '',
        clearcoat: m?.clearcoat ?? 0, sheen: m?.sheen ?? 0, iridescence: m?.iridescence ?? 0,
        pos: [Math.round(wp.x), Math.round(wp.y), Math.round(wp.z)], instanced: !!o.isInstancedMesh, count: o.count ?? null });
    });
    big.sort((a, b) => b.tris - a.tris);
    return { stats, bigMeshes: big.slice(0, 18), topGroups: [...groups.values()].sort((a, b) => b.tris - a.tris).slice(0, 20).map(g => ({ key: g.key, meshes: g.meshes, tris: Math.round(g.tris) })) };
  });
  await mkdir(dirname(reportFile), { recursive: true });
  await writeFile(reportFile, JSON.stringify({ base, distDir, ...data }, null, 2));
  const s = data.stats;
  console.log(`可见网格 ${s.visibleMeshes} / 三角形 ${Math.round(s.visibleTris)}；阴影投射 ${s.shadowCasters} 网格 / ${Math.round(s.shadowCasterTris)} 三角形`);
  console.log(`材质：physical ${s.physical} / standard ${s.standard} / basic ${s.basic} / shader ${s.shader}；透明 ${s.transparent}；双面 ${s.doubleSided}；instanced ${s.instanced}`);
  console.log(`transmission>0: ${s.transmission.length}  ${JSON.stringify(s.transmission.slice(0, 6))}`);
  console.log(`clearcoat>0: ${s.clearcoat.length}  ${JSON.stringify(s.clearcoat.slice(0, 6))}`);
  console.log(`sheen>0: ${s.sheen.length}  iridescence>0: ${s.iridescence.length}`);
  console.log('--- 最大的单个网格 ---');
  for (const g of (data.bigMeshes || [])) console.log(`${String(g.tris).padStart(9)} tris  size=${g.size} ${g.type} cc=${g.clearcoat} ${g.instanced ? 'inst x' + g.count : ''} chain=[${g.chain}]`);
  console.log('--- 三角形最多的材质组 ---');
  for (const g of data.topGroups.slice(0, 14)) console.log(`${String(g.tris).padStart(9)} tris  ${String(g.meshes).padStart(5)} meshes  ${g.key}`);
} finally { await browser.close(); server.close(); }
