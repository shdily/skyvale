import * as THREE from 'three';
import { horizonFor } from './terrainHorizon';
import { passClip } from './passClip';
import { registerDepthSurface } from './earlyDepth';
import { MirrorPass } from './mirrorHorizon';

export interface IndexBlock {
  box: THREE.Box3;
  start: number;
  end: number;
}

// The regular path keeps a small upper bound on calls. Multi-draw can skip
// every gap between visible runs for the price of a single extra submission.
const SPLIT_GAP = 4608 * 3;
const MAX_DRAWS = 3;
const identity = new THREE.Matrix4();
const extensions = new WeakMap<THREE.WebGLRenderer['extensions'], WEBGL_multi_draw | null>();
// r170 can throw after onBeforeRender but before onAfterRender. A gorge
// also serves ground queries, so never leave a camera's range behind.
const activeRims = new WeakMap<THREE.WebGLRenderer, (()=>void) | undefined>();
export function restoreRimDraw(renderer: THREE.WebGLRenderer) {
  const restore = activeRims.get(renderer);
  if (restore) {
    restore();
    activeRims.set(renderer,undefined);
  }
}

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

export function clipStaticRanges(mesh: THREE.Mesh, blocks: IndexBlock[], terrain: boolean | 'gorge' = false) {
  registerDepthSurface(mesh);
  const geometry = mesh.geometry;
  const {start, count} = geometry.drawRange;
  const frustum = new THREE.Frustum();
  const clip = new THREE.Matrix4();
  const offsets = new Int32Array(blocks.length), counts = new Int32Array(blocks.length);
  const bytes = geometry.index?.array.BYTES_PER_ELEMENT ?? 1;
  let runs = 0;
  let extension: WEBGL_multi_draw | null = null;
  const gorge = terrain === 'gorge';
  const restore = () => geometry.setDrawRange(start,count);

  // For static opaque surfaces without vertex displacement. Bounds use local
  // space, so apply the object's transform to the frustum, not to every box.
  // Recompute for each pass, including the oblique reflection camera.
  mesh.onBeforeRender = (renderer, scene, camera, _geometry, material, group) => {
    runs = 0;
    if (gorge && (scene.overrideMaterial || material !== mesh.material || group ||
        !(material instanceof THREE.MeshLambertMaterial) || material.customProgramCacheKey() !== 'gorge-rock' ||
        material.wireframe || material.displacementMap || material.transparent || material.polygonOffset ||
        !material.depthTest || material.depthFunc !== THREE.LessEqualDepth || renderer.clippingPlanes?.length)) {
      geometry.setDrawRange(start,count);
      return;
    }
    frustum.setFromProjectionMatrix(passClip(clip,camera).multiply(mesh.matrixWorld));
    const indexed = geometry.index && (bytes === 2 || bytes === 4);
    extension = indexed && !group && !(material as THREE.MeshBasicMaterial)?.wireframe
      ? multiDraw(renderer) : null;
    const bounds = geometry.boundingBox!;
    if (frustum.intersectsBox(bounds)) {
      // A gorge is a static opaque consumer of the grid's depth. It need
      // not be part of the grid, but its boxes must be in world space.
      const mirror = terrain ? MirrorPass.current(renderer,scene,camera) : undefined;
      const primary = mirror ? undefined : horizonFor(camera,mesh);
      const horizon = gorge
        ? mirror ? (mesh.matrixWorld.equals(identity) ? mirror : undefined)
                 : primary?.mirror.completeSurface(scene,camera) ? primary : undefined
        : mirror?.ownsSector(mesh) ? mirror : primary;
      // The harbor emitter can supply many disjoint runs with the very
      // same bounds. The outer test already accepted that box. Share the
      // ridge result for this call only; a different box still needs both
      // tests, even if its coordinates happen to match.
      const shared = !terrain && blocks.length > 1 && blocks[0].box === bounds && blocks[1].box === bounds;
      const hidden = shared && horizon?.hides(bounds);
      let end = -1;
      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (shared && block.box === bounds ? hidden :
            !frustum.intersectsBox(block.box) || horizon?.hides(block.box)) continue;
        if (runs === 0 || (extension ? block.start > end : runs < MAX_DRAWS && block.start-end >= SPLIT_GAP)) {
          offsets[runs++] = block.start * bytes;
        }
        end = block.end;
        counts[runs-1] = end - offsets[runs-1]/bytes;
      }
    }
    if (gorge) activeRims.set(renderer,restore);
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
      restore();
      if (gorge) activeRims.set(renderer,undefined);
    }
  };
}
