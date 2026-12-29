import * as THREE from 'three';
import { terrainGrid, type TerrainGrid } from './terrainGrid';

/** Build the final displaced grid directly, without a second full-size flat mesh. */
export function terrainPlane(
  width: number, depth: number, xs: readonly number[], zs: readonly number[],
  heights: Float32Array | undefined, heightAt: (x: number, z: number) => number,
) {
  return planeFromGrid(width, depth, xs.length - 1, zs.length - 1, terrainGrid(xs, zs, heights, heightAt));
}

export function planeFromGrid(width: number, depth: number, cols: number, rows: number, grid: TerrainGrid) {
  // Keep PlaneGeometry for the grass, travel and creek samplers. All dimensions
  // and attributes of this one-quad shell are replaced before it is attached.
  const plane = new THREE.PlaneGeometry(width, depth);
  Object.assign(plane.parameters, {widthSegments: cols, heightSegments: rows});
  const { xyz, uv, faces, normals } = grid;
  plane.setIndex(new THREE.BufferAttribute(faces, 1));
  plane.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  plane.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  plane.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return plane;
}
