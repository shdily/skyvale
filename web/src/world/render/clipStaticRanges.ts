import * as THREE from 'three';
import { horizonFor } from './terrainHorizon';
import { passClip } from './passClip';
import { registerDepthSurface } from './earlyDepth';

export interface IndexBlock {
  box: THREE.Box3;
  start: number;
  end: number;
}

// The regular path keeps a small upper bound on calls. Multi-draw can skip
// every gap between visible runs for the price of a single extra submission.
const SPLIT_GAP = 4608 * 3;
const MAX_DRAWS = 3;
const extensions = new WeakMap<THREE.WebGLRenderer['extensions'], WEBGL_multi_draw | null>();

function multiDraw(renderer: THREE.WebGLRenderer) {
  if (!renderer.extensions) return null;
  let extension = extensions.get(renderer.extensions);
  if (extension === undefined) {
    extension = renderer.extensions?.has('WEBGL_multi_draw')
      ? renderer.extensions.get('WEBGL_multi_draw') as WEBGL_multi_draw : null;
    extensions.set(renderer.extensions, extension);
  }
  return extension;
}

export function clipStaticRanges(mesh: THREE.Mesh, blocks: IndexBlock[]) {
  registerDepthSurface(mesh);
  const geometry = mesh.geometry;
  const {start, count} = geometry.drawRange;
  const frustum = new THREE.Frustum();
  const clip = new THREE.Matrix4();
  const offsets = new Int32Array(blocks.length), counts = new Int32Array(blocks.length);
  const bytes = geometry.index?.array.BYTES_PER_ELEMENT ?? 1;
  let runs = 0;
  let extension: WEBGL_multi_draw | null = null;

  // For static opaque surfaces without vertex displacement. Bounds use local
  // space, so apply the object's transform to the frustum, not to every box.
  // Recompute for each pass, including the oblique reflection camera.
  mesh.onBeforeRender = (renderer, _scene, camera, _geometry, material, group) => {
    frustum.setFromProjectionMatrix(passClip(clip,camera).multiply(mesh.matrixWorld));
    const indexed = geometry.index && (bytes === 2 || bytes === 4);
    extension = indexed && !group && !(material as THREE.MeshBasicMaterial)?.wireframe
      ? multiDraw(renderer) : null;
    runs = 0;
    if (frustum.intersectsBox(geometry.boundingBox!)) {
      const horizon = horizonFor(camera, mesh);
      let end = -1;
      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (!frustum.intersectsBox(block.box) || horizon?.hides(block.box)) continue;
        if (runs === 0 || (extension ? block.start > end : runs < MAX_DRAWS && block.start-end >= SPLIT_GAP)) {
          offsets[runs++] = block.start * bytes;
        }
        end = block.end;
        counts[runs-1] = end - offsets[runs-1]/bytes;
      }
    }
    geometry.setDrawRange(runs ? offsets[0]/bytes : start, runs ? counts[0] : 0);
  };
  mesh.onAfterRender = (renderer, scene, camera, _geometry, material, group) => {
    // Three has already bound the VAO, shader and uniforms for the first
    // range. Submit the remaining disjoint ranges before any state changes.
    // Keep Three's real draw/triangle counters accurate on both paths.
    try {
      if (extension && runs > 2) {
        const gl = renderer.getContext();
        extension.multiDrawElementsWEBGL(gl.TRIANGLES,counts,1,bytes === 2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
          offsets,1,runs-1);
        let indices = 0;
        for (let i = 1; i < runs; i++) indices += counts[i];
        renderer.info.render.triangles += indices / 3;
        renderer.info.render.calls++;
      } else {
        for (let i = 1; i < runs; i++) {
          geometry.setDrawRange(offsets[i]/bytes, counts[i]);
          renderer.renderBufferDirect(camera, scene, geometry, material, mesh, group);
        }
      }
    } finally {
      geometry.setDrawRange(start, count);
    }
  };
}
