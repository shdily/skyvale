import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';

const mode = process.argv[2] ?? 'complete';
const base = process.env.ECHO_RENDER_URL ?? 'http://127.0.0.1:4287/';
const out = process.env.ECHO_RENDER_PROBE ?? '.ui-review/2026-12-07-gv32/probe.json';
const native = process.env.ECHO_RENDER_NATIVE === '1';
const glints = mode === 'glints';
assert.ok(!glints || native, 'Glint crops use native 8K pixel coordinates');
const cameraReference = glints && process.env.ECHO_RENDER_CAMERA
  ? JSON.parse(await readFile(process.env.ECHO_RENDER_CAMERA, 'utf8')).cases['mirror-glints'] : null;
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: native ? { width: 7680, height: 4320 } : { width: 1536, height: 864 },
  deviceScaleFactor: 1, reducedMotion: glints ? 'reduce' : 'no-preference' });
const report = { url: base, errors: [], cases: {} };
const cases = [
  { name: 'world-canyon-arch', x: 206, z: 234, yaw: -0.35, tilt: 0.24, zoom: 11, points: [[4782, 2010], [4780, 2070], [4768, 2130], [4740, 2130], [4654, 2015]] },
  { name: 'world-arch-basin', x: 203, z: 217, yaw: -0.68, tilt: 0.45, zoom: 11, points: [[4051, 1572], [4055, 1592], [4032, 1642], [3915, 1558]] },
];
try {
  await page.route('**/__probe_three.js', route => route.fulfill({
    path: resolve('node_modules/three/build/three.module.js'), contentType: 'text/javascript',
  }));
  await page.addInitScript(() => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
      if (!renderer.isWebGLRenderer) return;
      const draw = renderer.render;
      renderer.render = function(scene, camera) {
        // The first perspective camera is often the inverse view of the water.
        // Follow only the full size scene pass, never a mirror or a warmup.
        const target=renderer.getRenderTarget();
        if (scene.isScene && camera.isPerspectiveCamera && target?.depthTexture &&
            target.texture.type===1016 && target.width===renderer.domElement.width &&
            scene.getObjectByName('player-adventurer')) {
          window.echoProbe = { scene, camera, renderer };
        }
        return draw.call(this, scene, camera);
      };
    });
  });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error') report.errors.push(msg.text());
  });
  await page.goto(base + '#/world', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__worldPerf?.active > 0 && window.__worldShaderWarmupDone && window.echoProbe, null, { timeout: 65000 });
  if (mode !== 'water' && !glints) for (const shot of cases) {
    await page.evaluate(({ x, z, yaw, tilt, zoom }) => window.__worldPlacePlayer(x, z, yaw, tilt, zoom), shot);
    await page.waitForFunction(({ x, z }) => Math.hypot(window.__worldPerf.x - x, window.__worldPerf.z - z) < 0.2, shot);
    await page.waitForTimeout(750);
    report.cases[shot.name] = await page.evaluate(async ({ points }) => {
      const THREE = await import('/__probe_three.js');
      const { scene, camera } = window.echoProbe;
      const ray = new THREE.Raycaster();
      const meshes = [];
      scene.traverseVisible(object => {
        if (object.isMesh && !object.isInstancedMesh) meshes.push(object);
      });
      return {
        eye: camera.position.toArray(),
        hits: points.map(([x, y]) => {
          ray.setFromCamera(new THREE.Vector2(x / 7680 * 2 - 1, 1 - y / 4320 * 2), camera);
          return [x, y, ray.intersectObjects(meshes, false).slice(0, 5).map(hit => {
            const object = hit.object;
            const mesh = object.geometry.getAttribute('position');
            return {
              name: object.name || object.parent.name, geometry: object.geometry.type,
              material: object.material.type, direction: hit.face?.normal?.toArray(),
              face: hit.faceIndex,
              point: hit.point.toArray(), triangle: hit.face ? [hit.face.a, hit.face.b, hit.face.c]
                .map(index => new THREE.Vector3().fromBufferAttribute(mesh, index).applyMatrix4(object.matrixWorld).toArray()) : null,
            };
          })];
        }),
      };
    }, shot);
    const {eye}=report.cases[shot.name];
    assert.ok(Math.hypot(eye[0]-shot.x,eye[2]-shot.z)<shot.zoom+5,shot.name+' primary camera must follow the player');
  }
  if (mode !== 'rock') {
    await page.evaluate(() => window.__worldEnterSanctuary('mirror-illusion', true));
    await page.waitForFunction(() => window.__worldPerf?.sanctuaryId === 'mirror-illusion');
    await page.evaluate(() => window.__worldPlacePlayer(0, 34, 0, 0.08, 10));
    await page.waitForTimeout(950);
    if (glints) {
      await page.addStyleTag({ content: '.world--adventure > :not(.world__canvas), .toast-stack { visibility: hidden !important; }' });
      report.cases['mirror-glints'] = await page.evaluate(savedCamera => {
        const { scene, renderer, camera } = window.echoProbe;
        const eye = savedCamera?.eye ?? camera.position.toArray();
        const lookAt = savedCamera?.lookAt ?? camera.getWorldDirection(camera.position.clone()).add(camera.position).toArray();
        window.__worldFrameCamera(eye, lookAt);
        const player = scene.getObjectByName('player-adventurer');
        const stage = scene.getObjectByName('sanctuary-stage-mirror-illusion');
        const reflected = stage.getObjectsByProperty('isReflector', true)[0];
        const target = reflected.getRenderTarget();
        const particles = [];
        const hair = [];
        stage.traverse(object => { if (object.isPoints) particles.push(object); });
        player.traverse(object => {
          if (object.isMesh && object.material?.isMeshPhysicalMaterial && object.material.anisotropy > 0) hair.push(object);
        });
        const draw = renderer.render;
        const sun = reflected.material.uniforms.uSunColor.value;
        const sunColor = sun.clone();
        window.setEchoGlintProbe = (variant) => {
          window.echoGlintProbe = variant;
          sun.copy(sunColor).multiplyScalar(variant === 'without-water-glitter' ? 0 : 1);
        };
        renderer.render = function(...args) {
          if (this.getRenderTarget() !== target) return draw.apply(this, args);
          const hidden = window.echoGlintProbe === 'without-reflected-player' ? [player]
            : window.echoGlintProbe === 'without-reflected-hair' ? hair
              : window.echoGlintProbe === 'without-reflected-particles' ? particles : [];
          const prior = hidden.map(object => object.visible);
          for (const object of hidden) object.visible = false;
          try {
            return draw.apply(this, args);
          } finally {
            hidden.forEach((object, i) => { object.visible = prior[i]; });
          }
        };
        const canvas = renderer.domElement;
        return { buffer: [canvas.width, canvas.height], target: [target.width, target.height], particles: particles.length,
          hair: hair.length, hairWithTangent: hair.filter(object => object.geometry.hasAttribute('tangent')).length, eye, lookAt };
      }, cameraReference);
      assert.deepEqual(report.cases['mirror-glints'].buffer, [7680, 4320]);
      const clip = { x: 3330, y: 3650, width: 740, height: 660 };
      const variants = process.env.ECHO_RENDER_GLINT_REFERENCE_ONLY === '1' ? ['reference']
        : ['reference', 'without-reflected-player', 'without-reflected-hair', 'without-reflected-particles', 'without-water-glitter'];
      await mkdir(dirname(resolve(out)), { recursive: true });
      for (const variant of variants) {
        await page.evaluate(value => window.setEchoGlintProbe(value), variant);
        await page.evaluate(() => new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
        await page.screenshot({ path: resolve(dirname(out), `${variant}.png`), clip, timeout: 60000 });
      }
      report.cases['mirror-glints'].variants = variants;
    }
    if (!glints) report.cases['mirror-illusion'] = await page.evaluate(async ({ inspectMaterials, verify, stressSize }) => {
      const { scene, renderer } = window.echoProbe;
      const model = scene.getObjectByName('player-adventurer');
      const counts = (omit) => {
        model.visible = !omit;
        const reflected = scene.getObjectByName('sanctuary-stage-mirror-illusion').getObjectsByProperty('isReflector', true)[0];
        const target = reflected.getRenderTarget();
        return new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(() => {
          const raw = new Uint16Array(target.width * target.height * 4);
          renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, raw);
          let nonFinite = 0;
          let negatives = 0;
          let pureBlack = 0;
          const bounds = [target.width, target.height, 0, 0];
          for (let i = 0; i < raw.length; i += 4) {
            if ([raw[i], raw[i + 1], raw[i + 2]].some(v => (v & 0x7c00) === 0x7c00)) {
              nonFinite++;
              const x = (i / 4) % target.width;
              const y = target.height - 1 - Math.floor(i / 4 / target.width);
              bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y);
              bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
            }
            if ([raw[i], raw[i + 1], raw[i + 2]].some(v => (v & 0x8000) && (v & 0x7fff))) negatives++;
            if (raw[i] === 0 && raw[i + 1] === 0 && raw[i + 2] === 0) pureBlack++;
          }
          resolveFrame({ size: [target.width, target.height], nonFinite, negatives, pureBlack, bounds, playerVisible: model.visible });
        })));
      };
      const standard = await counts(false);
      const additionalFrames = [];
      if (verify) for (let i = 0; i < 7; i++) additionalFrames.push(await counts(false));
      // Verify the default target first. Also stress exactly the two legacy
      // target sizes, separately, without changing the runtime defaults.
      const stress=[];
      if(verify) {
        const target=scene.getObjectByName('sanctuary-stage-mirror-illusion')
          .getObjectsByProperty('isReflector',true)[0].getRenderTarget();
        const {width,height}=target;
        try {
          target.setSize(...stressSize);
          for(let i=0;i<8;i++)stress.push(await counts(false));
        } finally { target.setSize(width,height); }
      }
      const withoutPlayer = await counts(true);
      model.visible = true;
      const materials = [];
      if (inspectMaterials) {
        const meshes = [];
        model.traverseVisible(mesh => { if (mesh.isMesh && mesh.layers.test(window.echoProbe.camera.layers)) meshes.push(mesh); });
        const pool = [...new Set(meshes.map(mesh => mesh.material))];
        for (const [index, material] of pool.entries()) {
          for (const mesh of meshes) mesh.visible = mesh.material === material;
          materials.push({ index, type: material.type, color: material.color?.getHexString(),
            program: material.customProgramCacheKey?.().slice(0, 30), ...(await counts(false)) });
        }
        for (const mesh of meshes) mesh.visible = true;
      }
      return { standard, additionalFrames, stress, withoutPlayer, materials };
    }, { inspectMaterials: mode === 'materials', verify: mode === 'verify', stressSize:native?[2048,1152]:[1024,1024] });
  }
  assert.deepEqual(report.errors, []);
  if (mode === 'verify') {
    for (const shot of cases) {
      for (const [x, y, hits] of report.cases[shot.name].hits) {
        assert.equal(hits[0]?.name, 'macro-continent', `${shot.name} (${x}, ${y}) must meet the continuous terrain face`);
      }
    }
    const reflection = report.cases['mirror-illusion'];
    assert.equal(reflection.stress.length,8);
    for(const sample of [reflection.standard,...reflection.additionalFrames]){
      assert.deepEqual(sample.size,native?[1024,576]:[768,432]);
      assert.equal(sample.nonFinite,0,'Default mirror must produce finite color');
      assert.ok(sample.pureBlack<sample.size[0]*sample.size[1]/2,'Default mirror must contain scene color');
    }
    for (const sample of reflection.stress) {
      assert.deepEqual(sample.size, native ? [2048, 1152] : [1024, 1024]);
      assert.equal(sample.nonFinite, 0, 'Reflected adventurer must produce finite color');
      assert.ok(sample.pureBlack < sample.size[0] * sample.size[1] / 2, 'Reflection target must contain scene color');
    }
  }
} finally {
  await browser.close();
  await mkdir(resolve(out, '..'), { recursive: true });
  await writeFile(out, JSON.stringify(report, null, 2));
}
