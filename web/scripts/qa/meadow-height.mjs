// CPU comparison of height-aware and horizontal-only lists. Check a full
// displacement envelope per rejected root, including tile and grid seams.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null },
  publicDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
const load = name => vite.ssrLoadModule('/src/world/render/' + name + '.ts');
try {
  const { terrainPlane } = await load('terrainPlane');
  const { terrainSampler } = await load('terrainSampler');
  const { meadowSurface } = await load('painterly/meadowSurface');
  const { groupRoots } = await load('painterly/meadowPlacement');
  const { meadowBlocks, GrowthMask } = await load('painterly/meadowBlocks');
  let seed = 113;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  // Uneven grid, sharp spikes and a clamped outer margin.
  const axis = () => Array.from({ length: 161 }, (_, i) => i - 80 + random() * .45);
  const ground = terrainPlane(160, 160, axis(), axis(), undefined,
    (x, z) => 4 * Math.sin(x * .21) + 2 * Math.cos(z * .16) + (random() < .002 ? 15 : 0));
  const surface = meadowSurface(ground);
  const sample = terrainSampler(ground, () => { throw Error('outside terrain'); });
  const map = new THREE.Vector4(-150, -150, 1/300, 300);
  ground.computeBoundingBox();
  const edge = ground.boundingBox;
  const camera = new THREE.PerspectiveCamera(49, 2.1, .5, 1500);
  const vp = new THREE.Matrix4(), box = new THREE.Box3(), frustum = new THREE.Frustum();
  const n = 96, data = new Float32Array(n * n * 4);
  for (const [tile, reach] of [[30, 1.61], [104, 1.81], [84, .68]]) {
    const count = 64011;
    const roots = groupRoots(Float32Array.from({ length: count * 4 }, random));
    const make = range => {
      const mask = new GrowthMask(map, n, range);
      const blocks = meadowBlocks(roots, tile, mask, undefined, reach);
      const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry());
      blocks.attach(mesh);
      return { mask, mesh, blocks, draw() {
        mesh.onBeforeRender(null, null, camera);
        return blocks.uniforms.tVisibleBlocks.value.image.data.subarray(0, Math.ceil(mesh.geometry.instanceCount/64));
      } };
    };
    const reference = make(), candidate = make(surface.heightRange);
    const seen = new Uint8Array(Math.ceil(count/64));
    let submitted = 0, rejected = 0;
    for (let v = 0; v < 40; v++) {
      const reflected = v % 3 === 0;
      camera.position.set(v % 4 ? random() * 170 - 85 : -tile/2,
        (reflected ? -1 : 1) * (4 + random() * 34), random() * 170 - 85);
      camera.rotation.set((reflected ? 1 : -1) * random(), random() * 6.28, random() * .2, 'YXZ');
      camera.setViewOffset(1920, 1080, random() * 300, 0, 1920, 1080);
      // An oblique near plane, as in the reflected camera.
      if (reflected) camera.projectionMatrix.elements[6] += .28;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const before = reference.draw(), after = candidate.draw();
      seen.fill(0);
      for (const id of before) seen[id/64] = 1;
      for (const id of after) {
        assert.equal(seen[id/64], 1);
        seen[id/64] = 2;
      }
      submitted += before.length;
      const wrap = (p, eye) => tile * (p + Math.floor(eye/tile - p + .5));
      for (const id of before) {
        if (seen[id/64] === 2) continue;
        rejected++;
        for (let k = id; k < Math.min(count, id+64); k++) {
          const x = wrap(roots[k*4], camera.position.x), z = wrap(roots[k*4+1], camera.position.z);
          const y = sample(THREE.MathUtils.clamp(x, edge.min.x, edge.max.x),
            THREE.MathUtils.clamp(z, edge.min.z, edge.max.z));
          box.min.set(x-reach, y-.16, z-reach);
          box.max.set(x+reach, y+1.14, z+reach);
          assert.ok(!frustum.intersectsBox(box), 'Visible plant lost at ' + [tile, v, x, y, z]);
        }
      }
    }
    assert.ok(rejected > submitted/10);
    // Changing growth data without moving the camera must invalidate both
    // the last projection and the cached empty-block decisions.
    camera.position.set(0, 6, 0);
    camera.rotation.set(-.5, 0, 0);
    camera.updateMatrixWorld();
    const active = candidate.draw().length;
    assert.ok(active > 0);
    data.fill(0);
    candidate.mask.bake(data);
    assert.equal(candidate.draw().length, 0);
    data.fill(1);
    candidate.mask.bake(data);
    assert.equal(candidate.draw().length, active);
    for (const { blocks, mesh } of [reference, candidate]) {
      blocks.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    console.log({ tile, submitted, rejected });
  }
  ground.dispose();
  surface.dispose();
} finally {
  await vite.close();
}
