import assert from 'node:assert/strict';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const [base, buildDir, output, heightVariant] = process.argv.slice(2);
assert.ok(base && buildDir && output,
  'Usage: node scripts/qa/harbor-wave-texture-load.mjs BASE_URL DIST REPORT.json [r16f]');
assert.ok(heightVariant === undefined || heightVariant === 'r16f');

const filenames = await readdir(resolve(buildDir, 'assets'));
const paths = ['height', 'normal-roughness'].map(kind => {
  const prefix = `harbor-wave-packets-${kind}-4k`;
  const file = kind === 'height' && heightVariant
    ? filenames.find(name => name === `${prefix}-${heightVariant}.ktx2`)
    : (filenames.find(name => name === `${prefix}.ktx2`) ??
      filenames.find(name => name.startsWith(prefix + '-') && name.endsWith('.png')));
  assert.ok(file, `Missing ${prefix} texture in ${buildDir}`);
  return new URL(`assets/${file}`, base).href;
});
const harnessUrl = new URL('wave-texture-bench', base).href;
const decoderPath = new URL('wave-texture-basis/', base).href;
const { outputFiles } = await build({
  bundle: true,
  format: 'iife',
  write: false,
  stdin: {
    contents: `
      import * as THREE from 'three';
      import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
      globalThis.textureBenchmark = async (paths, decoderPath) => {
        const renderer = new THREE.WebGLRenderer();
        const gl = renderer.getContext();
        const debug = gl.getExtension('WEBGL_debug_renderer_info');
        const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        const loader = new KTX2Loader().setTranscoderPath(decoderPath).setWorkerLimit(1).detectSupport(renderer);
        const samples = [];
        try {
          for (const path of paths) {
            const start = performance.now();
            const response = await fetch(path, { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + path);
            const bytes = await response.arrayBuffer();
            const downloaded = performance.now();
            const ktx = path.endsWith('.ktx2');
            const bitmap = !ktx && await createImageBitmap(new Blob([bytes], {type: 'image/png'}),
              { colorSpaceConversion: 'none' });
            const texture = ktx
              ? await new Promise((resolve, reject) => loader.parse(bytes, resolve, reject))
              : new THREE.Texture(bitmap);
            const decoded = performance.now();
            try {
              texture.colorSpace = THREE.NoColorSpace;
              texture.flipY = false;
              texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
              texture.minFilter = texture.magFilter = THREE.LinearFilter;
              texture.generateMipmaps = false;
              texture.needsUpdate = true;
              renderer.initTexture(texture);
              gl.finish();
              const uploaded = performance.now();
              const { width, height } = texture.image;
              const compressed = !!texture.isCompressedTexture && texture.format !== THREE.RGBAFormat;
              const residentBytes = ktx
                ? texture.mipmaps.reduce((sum, level) => sum + level.data.byteLength, 0)
                : 4 * width * height;
              samples.push({
                file: path.split('/').pop(), encodedBytes: bytes.byteLength, residentBytes,
                width, height, compressed, format: texture.format, mipLevels: texture.mipmaps.length || 1,
                downloadMs: downloaded - start, decodeMs: decoded - downloaded,
                uploadMs: uploaded - decoded, loadMs: uploaded - start, glError: gl.getError(),
              });
            } finally {
              texture.dispose();
              if (bitmap) bitmap.close();
            }
          }
          return { gpu, samples };
        } finally {
          loader.dispose();
          renderer.dispose();
        }
      };
    `,
    resolveDir: process.cwd(),
  },
});

const browser = await chromium.launch({
  channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=d3d11'],
});
try {
  const page = await browser.newPage();
  await page.route(harnessUrl, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  for (const file of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
    await page.route(decoderPath + file, route => route.fulfill({
      path: resolve('node_modules/three/examples/jsm/libs/basis', file),
    }));
  }
  const attempts = [];
  for (let index = 0; index < 3; index++) {
    await page.goto(harnessUrl);
    await page.addScriptTag({ content: outputFiles[0].text });
    const result = await page.evaluate(({ paths, decoderPath }) => window.textureBenchmark(paths, decoderPath),
      { paths, decoderPath });
    attempts.push(result);
  }
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ paths, attempts }, null, 2));
  assert.ok(attempts.every(result => result.samples.every(sample => sample.glError === 0)));
} finally {
  await browser.close();
}
