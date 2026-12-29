import * as THREE from 'three';
import { surfaceNormals } from './landmarkStream';
import { painterlyAir } from './painterly/air';
import { createPainterlySolid, paintSolid } from './painterly/paint';

type Crest = readonly [x: number, z: number, radius: number, height: number];

/**
 * 远山（清单 R10 重做）。
 * 几何沿用原来的山脊造型；材质换成画家内核的实心画法：面被切成不规则色块，
 * 朝太阳的棱边变亮，面与面之间一条深色线，最后统一过 air()。
 * 原先的 PBR 扫描贴图与顶点位移已移除：画家画法不靠颗粒。
 */
export function createMountainRidge(...args:Parameters<typeof createMountainRidgeSteps>) {
  const steps = createMountainRidgeSteps(...args);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

/** Directly emit the rotated plane in rows. Preserve the float32 rounding
 * of the original plane before translation and its face order, because
 * shared vertex normals depend on accumulation order. */
function* grid(geometry: THREE.PlaneGeometry, nx: number, nz: number, cx: number, cz: number) {
  const {width, height} = geometry.parameters;
  Object.assign(geometry.parameters, {widthSegments: nx, heightSegments: nz});
  const stride = nx + 1, count = stride * (nz + 1);
  const position = new THREE.Float32BufferAttribute(count * 3, 3);
  const normal = new THREE.Float32BufferAttribute(count * 3, 3);
  const uv = new THREE.Float32BufferAttribute(count * 2, 2);
  const index = count < 65536 ? new Uint16Array(nx * nz * 6) : new Uint32Array(nx * nz * 6);
  const dx = width / nx, dz = height / nz;
  let k = 0;
  for (let j = 0; j <= nz; j++) {
    yield;
    const z = Math.fround(j * dz - height / 2) + cz;
    for (let i = 0; i <= nx; i++) {
      const id = j * stride + i;
      position.setXYZ(id, Math.fround(i * dx - width / 2) + cx, 0, z);
      uv.setXY(id, i / nx, 1 - j / nz);
      if (i === nx || j === nz) continue;
      index[k++] = id;
      index[k++] = id + stride;
      index[k++] = id + 1;
      index[k++] = id + stride;
      index[k++] = id + stride + 1;
      index[k++] = id + 1;
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('uv', uv);
  return position;
}

export function* createMountainRidgeSteps(crests: readonly Crest[], heightAt: (x: number, z: number) => number,
  compact: boolean, grade?: (x:number,z:number,height:number)=>number) {
  const padding = 1.31;
  const minX = Math.min(...crests.map(([x, , r]) => x - r * padding));
  const maxX = Math.max(...crests.map(([x, , r]) => x + r * padding));
  const minZ = Math.min(...crests.map(([, z, r]) => z - r * padding));
  const maxZ = Math.max(...crests.map(([, z, r]) => z + r * padding));
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const step = compact ? 4 : 1.45;
  yield;
  const geometry = new THREE.PlaneGeometry(width, depth);
  let complete = false;
  try {
    const positions = yield* grid(geometry,
      Math.ceil(width / step), Math.ceil(depth / step), (maxX + minX) / 2, (maxZ + minZ) / 2);
    const peaks = crests.map(([peakX, peakZ, radius, rise]) => {
      const yaw = peakX * .093;
      return {peakX, peakZ, radius, rise, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw)};
    });
    for (let i = 0; i < positions.count; i++) {
      if ((i & 15) === 0) yield;
      const x = positions.getX(i);
      const z = positions.getZ(i);
      let height = 0;
      for (const {peakX, peakZ, radius, rise, yaw, cos, sin} of peaks) {
        const dx = (x - peakX) / radius;
        const dz = (z - peakZ) / radius;
        const along = dx * cos + dz * sin;
        const across = -dx * sin + dz * cos;
        const distance = Math.hypot(along * .79, across * 1.23);
        const shoulder = 1 - THREE.MathUtils.smoothstep(distance, .07, 1.12);
        const spur = (rise - 9) * .70 * (1 - THREE.MathUtils.smoothstep(
          Math.hypot((along - .33) * .99, (across + .19) * 2.02), 0, .82));
        if (shoulder === 0) {
          height = Math.max(height, spur);
          continue;
        }
        const azimuth = Math.atan2(dz, dx);
        const drainage = Math.sin(azimuth * 5 + peakX * .083 + distance * 1.7);
        const ribs = .32 * Math.pow(Math.max(0, drainage), 2)
          + .11 * Math.pow(Math.max(0, Math.sin(azimuth * 11 - distance * 3.6 + yaw)), 2);
        const eroded = (rise - 5) * Math.pow(shoulder, 1.29) * (1 - ribs * Math.sin(Math.PI * shoulder));
        height = Math.max(height, eroded, spur);
      }
      const y=heightAt(x, z) + height - 2.0;
      positions.setY(i,grade ? grade(x,z,y) : y);
    }
    yield;
    yield* surfaceNormals(geometry);

    yield;
    const material = createPainterlySolid(painterlyAir());
    // 每米 0.08 个面：这座山宽约 120 米，一个面大约 12 米。
    paintSolid(geometry, '#6a6268', { scale: 0.08, moss: 0, seed: 3.7 });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    complete = true;
    return mesh;
  } finally {
    if (!complete) geometry.dispose();
  }
}
