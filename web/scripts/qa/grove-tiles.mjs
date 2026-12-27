// CPU-only regression for the static vegetation batches. The geometry bounds
// must include screen-facing leaves in either LOD, even in shadow/mirror views.
import { createServer } from 'vite';
import * as THREE from 'three';
import assert from 'node:assert/strict';

const vite = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  publicDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] },
});
const load = name => vite.ssrLoadModule('/src/world/render/' + name + '.ts');
try {
  const { groveTiles } = await load('groveTiles');
  const { buildAlpineSpruceGeometry, buildBroadleafTreeGeometry, buildUnderstoryBushGeometry } =
    await load('BotanicalFoliage');
  const near = buildAlpineSpruceGeometry(false), far = buildAlpineSpruceGeometry(true);
  const oak = buildBroadleafTreeGeometry(false);
  const cases = [
    ['fern', buildUnderstoryBushGeometry(), null],
    ['spruce', near.foliage, far.foliage],
    ['compact spruce', far.foliage, null],
    ['oak', oak.foliage, null],
  ];
  const points = [[-1, -120], [2, 114], [-3, -119], [178, 1], [4, 117], [-172, 3]];
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), color = new THREE.Color();
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  for (const [name, geometry, distant] of cases) {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), points.length);
    mesh.castShadow = mesh.receiveShadow = name !== 'fern';
    if (mesh.castShadow) mesh.customDepthMaterial = new THREE.MeshDepthMaterial();
    for (const [i, [x, z]] of points.entries()) {
      matrix.makeRotationFromEuler(new THREE.Euler(.02, i * 1.14, -.03));
      matrix.scale(new THREE.Vector3(.96, 1.12, .96).multiplyScalar(.6 + .3 * i));
      mesh.setMatrixAt(i, matrix.setPosition(x, i * 1.25, z));
      if (name !== 'oak') mesh.setColorAt(i, color.setRGB(.1 * i, .3, .8));
    }
    mesh.computeBoundingSphere();
    const original = mesh.boundingSphere.clone();
    const { bounds, tiles } = groveTiles(mesh, 34, distant);
    assert.deepEqual(bounds, original, 'unchanged range and detail gate');
    assert.equal(tiles.length, 4);
    const seen = [];
    for (const tile of tiles) {
      assert.equal(tile.geometry, geometry);
      assert.equal(tile.material, mesh.material);
      assert.equal(tile.customDepthMaterial, mesh.customDepthMaterial);
      assert.equal(tile.castShadow, mesh.castShadow);
      assert.equal(tile.receiveShadow, mesh.receiveShadow);
      assert.equal(Boolean(tile.instanceColor), Boolean(mesh.instanceColor));
      for (let i = 0; i < tile.count; i++) {
        tile.getMatrixAt(i, matrix);
        const index = points.findIndex(([x, z]) => matrix.elements[12] === x && matrix.elements[14] === z);
        assert.ok(index >= 0);
        seen.push(index);
        const originalMatrix = new THREE.Matrix4();
        mesh.getMatrixAt(index, originalMatrix);
        assert.deepEqual(matrix, originalMatrix);
        if (mesh.instanceColor) {
          const originalTint = new THREE.Color();
          mesh.getColorAt(index, originalTint);
          tile.getColorAt(i, color);
          assert.deepEqual(color, originalTint);
        }
        for (const g of distant ? [geometry, distant] : [geometry]) {
          const { position: vertices, dabSize } = g.attributes;
          const scale = matrix.getMaxScaleOnAxis();
          for (let j = 0; j < vertices.count; j += dabSize ? 4 : 1) {
            position.fromBufferAttribute(vertices, j).applyMatrix4(matrix);
            const radius = dabSize ? Math.hypot(dabSize.getX(j), dabSize.getY(j)) * scale + .9 : 0;
            assert.ok(tile.boundingSphere.distanceToPoint(position) + radius < 1e-5);
            assert.ok(tile.boundingBox.containsPoint(position.addScalar(-radius)));
            assert.ok(tile.boundingBox.containsPoint(position.addScalar(2 * radius)));
          }
        }
      }
    }
    assert.deepEqual(seen.sort(), [0, 1, 2, 3, 4, 5]);
    const eye = new THREE.PerspectiveCamera(49, 16 / 9, .5, 1500);
    for (const yaw of [0, Math.PI]) {
      eye.rotation.y = yaw;
      eye.updateMatrixWorld();
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
      assert.ok(frustum.intersectsObject(mesh));
      const drawn = tiles.filter(tile => frustum.intersectsObject(tile));
      assert.equal(drawn.length, 1);
      assert.equal(drawn[0].count, 2);
      assert.equal(Math.sign(drawn[0].boundingSphere.center.z), yaw ? 1 : -1);
    }
    console.log(name, 'passed');
  }
} finally {
  await vite.close();
}
