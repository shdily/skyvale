import * as THREE from 'three';
import { clipStaticRanges, type IndexBlock } from './clipStaticRanges';

const BLOCK_SIDE = 16;

/**
 * Keep the authored grid intact for travel, water, grass and ray queries.
 * Each render sector shares the same element buffer and vertex attributes.
 * Only the index order changes. The original SW/NE diagonals, outer edges,
 * normals, wetness, UVs and shared vertices at borders stay bit-identical.
 */
export function sectorTerrain(root: THREE.Group, plane: THREE.Mesh<THREE.PlaneGeometry>, side = 124) {
  const grid = plane.geometry;
  const {widthSegments: cols, heightSegments: rows} = grid.parameters;
  const source = grid.index!.array;
  const ordered = source instanceof Uint32Array ? new Uint32Array(source.length) : new Uint16Array(source.length);
  const xyz = grid.attributes.position.array;
  const element = new THREE.BufferAttribute(ordered, 1);
  let count = 0;

  // Write neighbouring blocks together so a clipped hillside can be skipped
  // with one range change. Include the shared row and column in both boxes.
  function append(blocks: IndexBlock[], x: number, z: number, x1: number, z1: number) {
    if (x1 - x > BLOCK_SIDE && x1 - x >= z1 - z) {
      const mid = (x + x1) >> 1;
      append(blocks, x, z, mid, z1);
      append(blocks, mid, z, x1, z1);
    } else if (z1 - z > BLOCK_SIDE) {
      const mid = (z + z1) >> 1;
      append(blocks, x, z, x1, mid);
      append(blocks, x, mid, x1, z1);
    } else {
      const start = count, part = 6 * (x1 - x);
      let low = Infinity, high = -Infinity;
      for (let row = z; row <= z1; row++) {
        if (row !== z1) {
          const offset = 6 * (row * cols + x);
          ordered.set(source.subarray(offset, offset + part), count);
          count += part;
        }
        for (let i = 3 * (row * (cols+1) + x) + 1, end = i + part / 2; i <= end; i += 3) {
          low = Math.min(low, xyz[i]);
          high = Math.max(high, xyz[i]);
        }
      }
      const a = 3 * (z * (cols+1) + x), b = 3 * (z1 * (cols+1) + x1);
      const box = new THREE.Box3(new THREE.Vector3(xyz[a], low, xyz[a+2]), new THREE.Vector3(xyz[b], high, xyz[b+2]));
      blocks.push({box: box.expandByScalar(.05), start, end: count});
    }
  }

  for (let row = 0; row < rows; row += side) {
    for (let col = 0; col < cols; col += side) {
      const first = count;
      const blocks: IndexBlock[] = [];
      append(blocks, col, row, Math.min(cols, col + side), Math.min(rows, row + side));
      const g = first === 0 ? grid : new THREE.BufferGeometry();
      if (first !== 0) {
        for (const key in grid.attributes) g.setAttribute(key, grid.attributes[key]);
      }
      g.setIndex(element);
      g.setDrawRange(first, count - first);
      const box = new THREE.Box3();
      for (const block of blocks) box.union(block.box);
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = first === 0 ? plane : new THREE.Mesh(g, plane.material);
      mesh.receiveShadow = plane.receiveShadow;
      mesh.castShadow = plane.castShadow;
      clipStaticRanges(mesh, blocks, true);
      root.add(mesh);
    }
  }
}
