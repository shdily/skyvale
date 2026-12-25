import * as THREE from 'three';
import { painterlyAir } from './painterly/air';
import { createPainterlySolid, paintSolid } from './painterly/paint';

type Crest = readonly [x: number, z: number, radius: number, height: number];

/**
 * 远山（清单 R10 重做）。
 * 几何沿用原来的山脊造型；材质换成画家内核的实心画法：面被切成不规则色块，
 * 朝太阳的棱边变亮，面与面之间一条深色线，最后统一过 air()。
 * 原先的 PBR 扫描贴图与顶点位移已移除：画家画法不靠颗粒。
 */
export function createMountainRidge(crests: readonly Crest[], heightAt: (x: number, z: number) => number, compact: boolean) {
  const padding = 1.31;
  const minX = Math.min(...crests.map(([x, , r]) => x - r * padding));
  const maxX = Math.max(...crests.map(([x, , r]) => x + r * padding));
  const minZ = Math.min(...crests.map(([, z, r]) => z - r * padding));
  const maxZ = Math.max(...crests.map(([, z, r]) => z + r * padding));
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const step = compact ? 4 : 1.45;
  const geometry = new THREE.PlaneGeometry(width, depth, Math.ceil(width / step), Math.ceil(depth / step));
  geometry.rotateX(-Math.PI / 2);
  geometry.translate((maxX + minX) / 2, 0, (maxZ + minZ) / 2);
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    let height = 0;
    for (const [peakX, peakZ, radius, rise] of crests) {
      const dx = (x - peakX) / radius;
      const dz = (z - peakZ) / radius;
      const azimuth = Math.atan2(dz, dx);
      const yaw = peakX * .093;
      const along = dx * Math.cos(yaw) + dz * Math.sin(yaw);
      const across = -dx * Math.sin(yaw) + dz * Math.cos(yaw);
      const distance = Math.hypot(along * .79, across * 1.23);
      const shoulder = 1 - THREE.MathUtils.smoothstep(distance, .07, 1.12);
      const drainage = Math.sin(azimuth * 5 + peakX * .083 + distance * 1.7);
      const ribs = .32 * Math.pow(Math.max(0, drainage), 2)
        + .11 * Math.pow(Math.max(0, Math.sin(azimuth * 11 - distance * 3.6 + yaw)), 2);
      const eroded = (rise - 5) * Math.pow(shoulder, 1.29) * (1 - ribs * Math.sin(Math.PI * shoulder));
      const spur = (rise - 9) * .70 * (1 - THREE.MathUtils.smoothstep(
        Math.hypot((along - .33) * .99, (across + .19) * 2.02), 0, .82));
      height = Math.max(height, eroded, spur);
    }
    positions.setY(i, heightAt(x, z) + height - 2.0);
  }
  geometry.computeVertexNormals();

  const material = createPainterlySolid(painterlyAir());
  // 每米 0.08 个面：这座山宽约 120 米，一个面大约 12 米。
  paintSolid(geometry, '#6a6268', { scale: 0.08, moss: 0, seed: 3.7 });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}
