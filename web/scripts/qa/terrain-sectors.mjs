// CPU-only. Every omitted triangle must lie outside one homogeneous clip plane.
// Use a nearly flat nonuniform grid so no terrain ridge can hide the test faces.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({server:{middlewareMode:true, hmr:false, watch:null},
  publicDir:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}});
const load = name => vite.ssrLoadModule('/src/world/render/'+name+'.ts');
try {
  const { terrainPlane } = await load('terrainPlane');
  const { sectorTerrain } = await load('terrainSectors');
  for (const [cols, rows] of [[121, 149], [271, 257]]) {
    const axis = n => Array.from({length:n+1}, (_,i) => (i-n/2) * (1+.15*i/n));
    const grid = terrainPlane(cols, rows, axis(cols), axis(rows), undefined,
      (x,z) => .02 * Math.sin(x) * Math.cos(z));
    const source = grid.index.array;
    const root = new THREE.Group();
    root.position.set(9, 2, -15);
    root.rotation.y = .31;
    root.scale.set(1.3, 1, .85);
    sectorTerrain(root, new THREE.Mesh(grid));
    root.updateMatrixWorld(true);
    const index = grid.index.array;
    assert.equal(index.constructor, source.constructor);

    // Each source quad keeps its two oriented triangles and occurs exactly once.
    const seen = new Set();
    for (let i = 0; i < index.length; i += 6) {
      const vertex = index[i];
      const cell = vertex - Math.floor(vertex / (cols+1));
      for (let j = 0; j < 6; j++) assert.equal(index[i+j], source[6*cell+j]);
      seen.add(cell);
    }
    assert.equal(seen.size, cols*rows);

    const camera = new THREE.PerspectiveCamera(49, 16/9, .5, 550);
    const p = new THREE.Vector4(), clip = new THREE.Matrix4();
    const pos = grid.attributes.position, codes = new Uint8Array(pos.count);
    let skipped = 0, submitted = 0, extraDraws = 0;
    for (let step = 0; step < 32; step++) {
      const reflection = step % 2 === 1;
      camera.position.set(-57, reflection ? -7 : 9, 19);
      camera.rotation.set(reflection ? .21 : -.21, step * Math.PI/16, 0, 'YXZ');
      camera.updateProjectionMatrix();
      if (reflection) camera.projectionMatrix.elements[6] = .24; // oblique clip plane
      camera.updateMatrixWorld();
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(root.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        const {x,y,z,w} = p.set(pos.getX(i), pos.getY(i), pos.getZ(i), 1).applyMatrix4(clip);
        codes[i] = (x < -w) | ((x > w) << 1) | ((y < -w) << 2) | ((y > w) << 3)
          | ((z < -w) << 4) | ((z > w) << 5);
      }
      let cursor = 0;
      function checkGap(end) {
        assert(cursor <= end);
        for (; cursor < end; cursor += 3) {
          assert(codes[index[cursor]] & codes[index[cursor+1]] & codes[index[cursor+2]]);
          skipped++;
        }
      }
      for (const mesh of root.children) {
        const g = mesh.geometry, original = {...g.drawRange};
        assert.equal(g.index, grid.index);
        assert.equal(g.attributes.position, pos);
        function draw() {
          const {start, count} = g.drawRange;
          checkGap(start);
          assert.equal(count % 6, 0);
          submitted += count/3;
          cursor += count;
          assert(cursor <= original.start+original.count);
        }
        const renderer = {renderBufferDirect() { extraDraws++; draw(); }};
        const args = [renderer, root, camera, g, mesh.material, null];
        mesh.onBeforeRender(...args);
        draw();
        mesh.onAfterRender(...args);
        assert.deepEqual(g.drawRange, original);
      }
      checkGap(index.length);
    }
    assert(skipped > 0 && submitted > 0 && extraDraws > 0);
    assert.equal(submitted+skipped, 32*cols*rows*2);
    console.log({cols, rows, submitted, skipped, extraDraws});
  }
} finally {
  await vite.close();
}
