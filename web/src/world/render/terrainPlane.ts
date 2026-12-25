import * as THREE from 'three';

// Grid positions and indices are tightly packed. Preserve the face order,
// area weighting and float32 rounding at each shared vertex of the r170 mesh.
function gridNormals(xyz: Float32Array, faces: Uint16Array | Uint32Array) {
  const normals = new Float32Array(xyz.length);
  for (let i = 0; i < faces.length; i += 3) {
    const a = 3 * faces[i], b = 3 * faces[i + 1], c = 3 * faces[i + 2];
    const ax = xyz[a] - xyz[b], ay = xyz[a + 1] - xyz[b + 1], az = xyz[a + 2] - xyz[b + 2];
    const cx = xyz[c] - xyz[b], cy = xyz[c + 1] - xyz[b + 1], cz = xyz[c + 2] - xyz[b + 2];
    const x = cy * az - cz * ay, y = cz * ax - cx * az, z = cx * ay - cy * ax;
    normals[a] += x; normals[a + 1] += y; normals[a + 2] += z;
    normals[b] += x; normals[b + 1] += y; normals[b + 2] += z;
    normals[c] += x; normals[c + 1] += y; normals[c + 2] += z;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const x = normals[i], y = normals[i + 1], z = normals[i + 2];
    const inverse = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    normals[i] = x * inverse;
    normals[i + 1] = y * inverse;
    normals[i + 2] = z * inverse;
  }
  return normals;
}

/** Build the final displaced grid directly, without a second full-size flat mesh. */
export function terrainPlane(
  width: number, depth: number, xs: readonly number[], zs: readonly number[],
  heights: Float32Array | undefined, heightAt: (x: number, z: number) => number,
) {
  // Keep PlaneGeometry for the grass, travel and creek samplers. All dimensions
  // and attributes of this one-quad shell are replaced before it is attached.
  const plane = new THREE.PlaneGeometry(width, depth);
  const cols = xs.length - 1, rows = zs.length - 1, count = xs.length * zs.length;
  Object.assign(plane.parameters, {widthSegments: cols, heightSegments: rows});
  const xyz = new Float32Array(3 * count);
  const uv = new Float32Array(2 * count);
  const faces = count >= 65536 ? new Uint32Array(6 * cols * rows) : new Uint16Array(6 * cols * rows);
  let k = 0, f = 0;
  for (let j = 0; j <= rows; j++) {
    const z = zs[j], v = 1 - j / rows;
    for (let i = 0; i <= cols; i++, k++) {
      const x = xs[i], y = heights?.[k];
      xyz[3*k] = x;
      xyz[3*k+1] = y !== undefined && Number.isFinite(y) ? y : heightAt(x,z);
      xyz[3*k+2] = z;
      uv[2*k] = i / cols;
      uv[2*k+1] = v;
      if (i === cols || j === rows) continue;
      // The shared diagonal is also used for height interpolation on CPU and GPU.
      const south = k + xs.length;
      faces[f++] = k;
      faces[f++] = south;
      faces[f++] = k + 1;
      faces[f++] = south;
      faces[f++] = south + 1;
      faces[f++] = k + 1;
    }
  }
  plane.setIndex(new THREE.BufferAttribute(faces, 1));
  plane.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  plane.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  plane.setAttribute('normal', new THREE.BufferAttribute(gridNormals(xyz, faces), 3));
  return plane;
}
