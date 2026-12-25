import * as THREE from 'three';
import { markJoinery } from './painterly/joinery';

type Page = { geometries: Map<THREE.BufferGeometry, THREE.Mesh[]>; vertices: number; indices: number };

/**
 * A station can have hundreds of small separate meshes. Entering its frustum
 * used to allocate one GL buffer per channel per primitive in a single frame.
 * Pack local coordinates once and give each mesh its own index interval.
 * Materials, transforms, picking, animation and shadow coverage are unchanged.
 *
 * Only for generated groups with immutable vertex data and joint lifetimes.
 * All mesh views in a page are destroyed together. Never pack a dynamic trail
 * or a surface that uses its vertex ID as a procedural seed.
 */
export function shareStationBuffers(roots: THREE.Object3D[]) {
  const pages: Page[] = [];
  const owners = new Map<THREE.BufferGeometry, Page>();
  for(const root of roots) root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node instanceof THREE.InstancedMesh ||
        node instanceof THREE.SkinnedMesh || node instanceof THREE.BatchedMesh ||
        Array.isArray(node.material) || (node.material as THREE.MeshBasicMaterial).wireframe || node.customDepthMaterial ||
        node.customDistanceMaterial || node.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
    if (node.material instanceof THREE.ShaderMaterial && node.material.vertexShader.includes('gl_VertexID')) return;
    if (!node.material.userData.pieceAxes && node.material.onBeforeRender !== THREE.Material.prototype.onBeforeRender) return;
    const g = node.geometry as THREE.BufferGeometry;
    if (g.drawRange.start || g.drawRange.count !== Infinity ||
        Object.keys(g.morphAttributes).length || Object.keys(g.attributes).length !== 3) return;
    const { position, normal, uv } = g.attributes;
    if (!position || !normal || !uv || position.count > 1536 ||
        position.itemSize !== 3 || normal.itemSize !== 3 || uv.itemSize !== 2 ||
        normal.count !== position.count || uv.count !== position.count) return;
    for (const a of [position, normal, uv]) {
      if (!(a instanceof THREE.BufferAttribute) || !(a.array instanceof Float32Array) ||
          a.usage !== THREE.StaticDrawUsage || a.normalized || a instanceof THREE.InstancedBufferAttribute) return;
    }
    let page = owners.get(g);
    if (!page) {
      page = pages[pages.length - 1];
      if (!page || page.vertices + position.count > 20160) {
        page = { geometries: new Map(), vertices: 0, indices: 0 };
        pages.push(page);
      }
      page.vertices += position.count;
      page.indices += g.index?.count ?? position.count;
      page.geometries.set(g, []);
      owners.set(g, page);
    }
    page.geometries.get(g)!.push(node);
  });
  for (const page of pages) {
    if (page.geometries.size < 3) continue;
    const geometry = new THREE.BufferGeometry();
    const indices = new Uint16Array(page.indices);
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    // Joinery measures each individual piece. Computing these channels
    // lazily on a shared view would both change the grain and allocate
    // the entire page again for every plank seen on the first turn.
    const joinery = new Set<THREE.BufferGeometry>();
    for (const [g, meshes] of page.geometries) {
      if (meshes.some(mesh => (mesh.material as THREE.Material).userData.pieceAxes)) joinery.add(g);
    }
    const channels = ['position','normal','uv'];
    if (joinery.size) channels.push('pieceCoord','pieceExtent');
    for (const key of channels) {
      const size = key === 'uv' ? 2 : key === 'pieceExtent' ? 4 : 3;
      geometry.setAttribute(key, new THREE.BufferAttribute(new Float32Array(size * page.vertices), size));
    }
    let vertex = 0, cursor = 0;
    for (const [original, meshes] of page.geometries) {
      const view = new THREE.BufferGeometry();
      if (joinery.has(original)) markJoinery(original, 1);
      for (const key of channels) {
        if (!original.attributes[key]) continue;
        const shared = geometry.attributes[key] as THREE.BufferAttribute;
        shared.array.set(original.attributes[key].array, vertex * shared.itemSize);
        view.setAttribute(key, shared);
      }
      const start = cursor;
      const count = original.attributes.position.count;
      if (original.index) {
        for (const index of original.index.array) indices[cursor++] = vertex + index;
      } else {
        for (let j = 0; j < count; j++) indices[cursor++] = vertex + j;
      }
      view.setIndex(geometry.index);
      view.setDrawRange(start, cursor - start);
      if (!original.boundingSphere) original.computeBoundingSphere();
      if (!original.boundingBox) original.computeBoundingBox();
      view.boundingSphere = original.boundingSphere!.clone();
      view.boundingBox = original.boundingBox!.clone();
      view.name = original.name;
      view.userData = original.userData;
      for (const mesh of meshes) mesh.geometry = view;
      vertex += count;
    }
  }
}
