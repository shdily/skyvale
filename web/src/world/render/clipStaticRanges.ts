import * as THREE from 'three';

import { horizonFor } from './terrainHorizon';

export interface IndexBlock {
  box: THREE.Box3;
  start: number;
  end: number;
}

// Pay for another draw only when it removes a substantial contiguous gap.
const SPLIT_GAP = 4608 * 3;
const MAX_DRAWS = 3;

export function clipStaticRanges(mesh: THREE.Mesh, blocks: IndexBlock[]) {
  const geometry = mesh.geometry;
  const {start, count} = geometry.drawRange;
  const frustum = new THREE.Frustum();
  const clip = new THREE.Matrix4();
  const starts = new Uint32Array(MAX_DRAWS), ends = new Uint32Array(MAX_DRAWS);
  let runs = 0;

  // For static opaque surfaces without vertex displacement. Bounds use local
  // space, so apply the object's transform to the frustum, not to every box.
  // Recompute for each pass, including the oblique reflection camera.
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    clip.multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(clip);
    runs = 0;
    if (frustum.intersectsBox(geometry.boundingBox!)) {
      const horizon = horizonFor(camera, mesh);
      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (!frustum.intersectsBox(block.box) || horizon?.hides(block.box)) continue;
        if (runs === 0 || (runs < MAX_DRAWS && block.start - ends[runs-1] >= SPLIT_GAP)) {
          starts[runs++] = block.start;
        }
        ends[runs-1] = block.end;
      }
    }
    geometry.setDrawRange(runs ? starts[0] : start, runs ? ends[0] - starts[0] : 0);
  };
  mesh.onAfterRender = (renderer, scene, camera, _geometry, material, group) => {
    // The first range has already used this object's material and matrices.
    // Finish any disjoint ranges with the same state, then leave the complete
    // mesh in place for ray queries and shadow passes.
    try {
      for (let i = 1; i < runs; i++) {
        geometry.setDrawRange(starts[i], ends[i] - starts[i]);
        renderer.renderBufferDirect(camera, scene, geometry, material, mesh, group);
      }
    } finally {
      geometry.setDrawRange(start, count);
    }
  };
}
