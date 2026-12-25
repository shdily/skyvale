import * as THREE from 'three';

interface Caster {
  x: number;
  z: number;
  radius: number;
  height: number;
  opacity: number;
}

export interface FloorShadows {
  map: THREE.DataTexture;
  bounds: THREE.Vector4;
}

/** Rasterize soft projections from fixed casters onto a horizontal floor. */
export function createTempleFloorShadows(casters: readonly Caster[], direction: THREE.Vector3): FloorShadows {
  const width = 512;
  const height = 1024;
  const bounds = new THREE.Vector4(-22, -68, 44, 125);
  const pixels = new Uint8Array(width * height).fill(255);
  const pitchX = bounds.z / width;
  const pitchZ = bounds.w / height;
  const dx = -direction.x / direction.y;
  const dz = -direction.z / direction.y;
  const directionLengthSquared = dx * dx + dz * dz;
  for (const caster of casters) {
    const endX = caster.x + dx * caster.height;
    const endZ = caster.z + dz * caster.height;
    const padding = caster.radius + 0.20 + caster.height * 0.048;
    const minX = Math.max(0, Math.floor((Math.min(caster.x, endX) - padding - bounds.x) / pitchX));
    const maxX = Math.min(width - 1, Math.ceil((Math.max(caster.x, endX) + padding - bounds.x) / pitchX));
    const minZ = Math.max(0, Math.floor((Math.min(caster.z, endZ) - padding - bounds.y) / pitchZ));
    const maxZ = Math.min(height - 1, Math.ceil((Math.max(caster.z, endZ) + padding - bounds.y) / pitchZ));
    for (let iz = minZ; iz <= maxZ; iz++) {
      const z = bounds.y + (iz + 0.5) * pitchZ - caster.z;
      for (let ix = minX; ix <= maxX; ix++) {
        const x = bounds.x + (ix + 0.5) * pitchX - caster.x;
        const altitude = THREE.MathUtils.clamp((x * dx + z * dz) / directionLengthSquared, 0, caster.height);
        const lateralX = x - dx * altitude;
        const lateralZ = z - dz * altitude;
        const distance = Math.sqrt(lateralX * lateralX + lateralZ * lateralZ);
        const penumbra = 0.16 + altitude * 0.042;
        const occlusion = 1 - THREE.MathUtils.smoothstep(distance, Math.max(0, caster.radius - penumbra), caster.radius + penumbra);
        const index = iz * width + ix;
        pixels[index] = Math.min(pixels[index], Math.round(255 * (1 - occlusion * caster.opacity)));
      }
    }
  }
  const map = new THREE.DataTexture(pixels, width, height, THREE.RedFormat, THREE.UnsignedByteType);
  map.name = 'sanctuary-colonnade-shadows';
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return { map, bounds };
}
