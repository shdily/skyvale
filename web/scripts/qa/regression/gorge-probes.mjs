// Produce the seven numerical samples consumed by gorge-rim-check.mjs.
// Keep the camera and rays aligned with world-canyon-dawn in capture-painterly-review.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const [base, output] = process.argv.slice(2);
assert.ok(output && ['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
const { outputFiles } = await build({
  stdin: { contents: "export { Raycaster, Vector2, Vector3 } from 'three';", resolveDir: process.cwd() },
  bundle: true, write: false, format: 'iife', globalName: 'gorgeMath',
});
const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
try {
  const viewport = { width: 1920, height: 1080 };
  const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' || /GL_INVALID|context lost/i.test(m.text())) errors.push(m.text());
  });
  await page.addInitScript({ content: outputFiles[0].text + '\nwindow.gorgeMath = gorgeMath;' });
  await page.addInitScript(() => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
      if (!renderer.isWebGLRenderer) return;
      const original = renderer.render;
      renderer.render = function(scene, camera) {
        const target = this.getRenderTarget();
        if (target?.depthTexture && camera.isPerspectiveCamera && target.texture.type === 1016 &&
            target.width === this.domElement.width && target.height === this.domElement.height) {
          window.gorgeView = { scene, camera };
        }
        return original.apply(this, arguments);
      };
    });
  });
  await page.goto(new URL('#/world', base).href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldShaderWarmupDone && window.gorgeView &&
    window.__worldPlacePlayer && !document.querySelector('.world__loading'), null, { timeout: 300000 });
  await page.evaluate(() => {
    window.__worldSetWeather('clear', true);
    window.__worldPlacePlayer(-53, 227, .36, .17, 10);
  });
  await page.waitForFunction(() => {
    const p = window.__worldPerf;
    return p?.weather === 'clear' && !p.sanctuaryId && Math.hypot(p.x + 53, p.z - 227) < 2;
  });
  await page.waitForTimeout(1150);
  const probes = await page.evaluate(() => {
    const { Raycaster, Vector2, Vector3 } = window.gorgeMath;
    const { scene, camera } = window.gorgeView;
    const ray = new Raycaster(), meshes = [];
    ray.far = 90;
    scene.traverseVisible(m => {
      if (m.isMesh && !m.material?.wireframe && !m.geometry?.isInstancedBufferGeometry) meshes.push(m);
    });
    const points = [[1174,395],[1174,422],[1174,451],[1174,471],[1258,449],[1280,482],[1271,406]];
    const samples = points.map(([x,y]) => {
      ray.setFromCamera(new Vector2(x / 960 - 1, 1 - y / 540), camera);
      const [first] = ray.intersectObjects(meshes, false);
      if (!first?.face) return { x, y, hits: [] };
      const { object, face, faceIndex, distance } = first;
      const path = [];
      for (let p = object; p; p = p.parent) if (p.name) path.unshift(p.name);
      return { x, y, hits: [{
        path, face: faceIndex, distance, normal: face.normal.toArray(),
        points: [face.a, face.b, face.c].map(i => [i, ...new Vector3().fromBufferAttribute(object.geometry.attributes.position, i).toArray()]),
      }] };
    });
    return { eye: camera.position.toArray(), samples };
  });
  await writeFile(output, JSON.stringify({ 'world-canyon-dawn': { errors, probes } }, null, 2));
  assert.deepEqual(errors, []);
  assert.ok(probes.samples.every(s => s.hits.length === 1));
} finally { await browser.close(); }
