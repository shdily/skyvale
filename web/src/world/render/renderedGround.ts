import { terrainSampler } from './terrainSampler';
import * as THREE from 'three';
import { sampleContinentHeight } from './macroTerrain';
import { withHarborFloor } from './harborFloor';
export { harborFloor } from './harborFloor';

export type HeightAt = (x: number, z: number) => number;

/** Sample the visible terrain triangles on its nonuniform grid. */
export function renderedGround(terrain?: THREE.Group): HeightAt {
  const ground = terrain?.children.find((child): child is THREE.Mesh<THREE.PlaneGeometry> =>
    child instanceof THREE.Mesh && child.geometry instanceof THREE.PlaneGeometry
    && child.geometry.parameters.widthSegments > 1 && child.geometry.parameters.heightSegments > 1);
  const groundHeight = ground ? terrainSampler(ground.geometry, sampleContinentHeight) : sampleContinentHeight;
  return withHarborFloor(groundHeight);
}
