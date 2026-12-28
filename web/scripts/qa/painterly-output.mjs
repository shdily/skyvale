// Compare the real display pass with the licensed v2.2.1 renderer on identical HDR input.
// node scripts/qa/painterly-output.mjs <v2.2.1 source directory> <report.json>
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'esbuild';

const [sourceDir, reportFile] = process.argv.slice(2);
assert.ok(sourceDir && reportFile, 'Specify the v2.2.1 src directory and an output JSON path');
// Resolve the same transitive render modules as the application. Keep THREE shared
// with the licensed reference so instanceof and WebGL caches are comparable.
const compile = async name => {
  const result = await build({ entryPoints: ['src/world/render/' + name + '.ts'],
    format:'esm', platform:'browser', bundle:true, external:['three'], write:false });
  return result.outputFiles[0].text;
};
const modules = new Map([
  ['/tone.js', await compile('painterly/tone')],
  ['/page.js', await readFile(join(sourceDir, 'page.js'), 'utf8')],
  ['/air.js', await readFile(join(sourceDir, 'air.js'), 'utf8')],
  ['/sigil.js', await readFile(join(sourceDir, 'sigil.js'), 'utf8')],
  ['/three.module.js', await readFile('node_modules/three/build/three.module.js', 'utf8')],
]);
for (const name of ['look', 'painterly/air']) {
  modules.set('/' + name, await compile(name));
}
if (modules.get('/three.module.js').includes('./three.core.js')) {
  modules.set('/three.core.js', await readFile('node_modules/three/build/three.core.js', 'utf8'));
}
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('http://fixture.local/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html',
      body: '<link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/three.module.js"}}</script>' });
    if (!modules.has(path)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body: modules.get(path) });
  });
  await page.goto('http://fixture.local/');
  const palette = await page.evaluate(async () => {
    const reference = await import('/air.js');
    const { createPainterlyAir, MEADOW } = await import('/painterly/air');
    const { computeLook } = await import('/look');
    const expected = reference.createAir().uniforms;
    const read = uniform => uniform.value.toArray?.() ?? uniform.value;
    const actual = {};
    const air = createPainterlyAir(computeLook('light', 'start', 'clear'));
    for (const weather of ['clear', 'rain', 'snow', 'sunset', 'storm']) {
      air.applyLook(computeLook('light', 'start', weather));
      for (const key of ['uSunCol', 'uSkyCol', 'uHaze', 'uHazeSun', 'uAirK', 'uG1', 'uG2', 'uG3', 'uG4']) {
        actual[key] = read(air.uniforms[key]);
        if (JSON.stringify(actual[key]) !== JSON.stringify(read(expected[key]))) throw Error(`${weather} ${key}`);
      }
    }
    if (!reference.GROUND.includes(MEADOW.trim())) throw Error('meadow() differs');
    return actual;
  });
  const samples = await page.evaluate(async () => {
    const THREE = await import('/three.module.js');
    const { createPage } = await import('/page.js');
    const { createPainterlyOutput } = await import('/tone.js');
    const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
    renderer.setSize(1920, 1080);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0.05, 0.2, 0.72);
    const camera = new THREE.PerspectiveCamera(47, 16 / 9, 0.1, 500);
    camera.position.z = 7;
    camera.updateMatrixWorld();
    const geometry = new THREE.BoxGeometry(1, 2, 1);
    for (const [i, rgb] of [[0.015, 0.015, 0.015], [0.18, 0.18, 0.18], [0.92, 0.4, 0.08],
      [0.1, 2.4, 0.4], [4.5, 3.2, 2.7]].entries()) {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(...rgb) }));
      mesh.position.x = (i - 2) * 1.3;
      scene.add(mesh);
    }
    const reference = createPage(renderer);
    // main.js sends the idle spell state every tick. Vector4 constructors alone have w=1.
    const origin = new THREE.Vector3();
    reference.hole(camera, origin, 0, 0, 0);
    reference.shock(camera, origin, 0, 0);
    reference.cleave({ a: new THREE.Vector2(), b: new THREE.Vector2(), C: origin,
      N: new THREE.Vector3(0, 1, 0), age: 0, haze: 0, mode: 0, k: 0, written: 0,
      fringe: 0, ring: 0, ringPower: 0, focus: 0, pulse: 0, frame: 0, circle: 0, split: 0, camera });
    const sun = new THREE.Vector3();
    const production = createPainterlyOutput(renderer, scene, camera, sun);
    const gl = renderer.getContext();
    const pixels = () => {
      const data = new Uint8Array(1920 * 1080 * 4);
      gl.readPixels(0, 0, 1920, 1080, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return data;
    };
    const result = [];
    for (const z of [1, -1]) {
      sun.set(0.45, 0.25, z).normalize();
      renderer.autoClear = false;
      reference.render(scene, camera, null, sun);
      const expected = pixels();
      renderer.autoClear = true;
      // Match the reference sky without rain, snow or a storm bank.
      production.setSun(sun, new THREE.Vector4(0, 0, 0, 0));
      production.render();
      const actual = pixels();
      let maxDelta = 0, differingPixels = 0;
      for (let i = 0; i < actual.length; i += 4) {
        const d = Math.max(...[0, 1, 2].map(c => Math.abs(actual[i + c] - expected[i + c])));
        maxDelta = Math.max(maxDelta, d);
        if (d) differingPixels++;
      }
      const center = (540 * 1920 + 960) * 4;
      result.push({ sunZ: z, pixels: 1920 * 1080, maxDelta, differingPixels,
        center: Array.from(actual.slice(center, center + 3)), corner: Array.from(actual.slice(0, 3)) });
    }
    production.dispose();
    renderer.dispose();
    return result;
  });
  await writeFile(reportFile, JSON.stringify({ palette, samples, errors }, null, 2));
  console.log(JSON.stringify(samples));
  assert.deepEqual(errors, []);
  for (const sample of samples) {
    assert.notDeepEqual(sample.center, sample.corner);
    assert.ok(sample.maxDelta <= 1, 'RGB differs by more than one 8-bit level');
  }
} finally {
  await browser.close();
}
