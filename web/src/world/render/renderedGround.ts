import { terrainSampler, onHarborDeck } from './terrainSampler';
import * as THREE from 'three';
import { sampleContinentHeight, WATER_LEVEL } from './macroTerrain';

export type HeightAt = (x: number, z: number) => number;

/** Sample the visible terrain triangles on its nonuniform grid. */
export function renderedGround(terrain?: THREE.Group): HeightAt {
  const ground = terrain?.children.find((child): child is THREE.Mesh<THREE.PlaneGeometry> =>
    child instanceof THREE.Mesh && child.geometry instanceof THREE.PlaneGeometry
    && child.geometry.parameters.widthSegments > 1 && child.geometry.parameters.heightSegments > 1);
  if (!ground) return sampleContinentHeight;

  const groundHeight = terrainSampler(ground.geometry, sampleContinentHeight);
  return (x, z) => {
    // Walkable Dawn Harbor wooden jetty pier surface (visual terrain beneath pier is depressed -2.4m to guarantee 0 Z-fighting while hero boots stand 100% flush on timber planks!)
    if (onHarborDeck(x,z)) {
      return WATER_LEVEL + 1.68;
    }
    return groundHeight(x,z);
  };
}
