import type * as THREE from 'three';

// The terrain axes are fixed after displacement. The production axes fit
// in 16 bits, so twice as many lookup bins take the same number of bytes.
export function axisLookup(last: number, axisAt: (i: number) => number) {
  const axis = Float64Array.from({length: last + 1}, (_, i) => axisAt(i));
  const first = axis[0], end = axis[last];
  const bins = last <= 65536 ? new Uint16Array(8 * last) : new Uint32Array(4 * last);
  const scale = bins.length / (end - first);
  const limit = bins.length - 1, final = last - 1;
  let k = 0;
  // Project knots with the exact same arithmetic as the query. Skip only
  // knots strictly before this bin. Even a rounded edge or several knots
  // in one bin can then be resolved by walking forward alone.
  for (let j = 0; j <= limit; j++) {
    while (k < final && (axis[k+1] - first) * scale < j) k++;
    bins[j] = k;
  }
  const cell = (x: number) => {
    let i = bins[Math.min(limit, Math.floor((x - first) * scale))];
    while (i < final && x >= axis[i+1]) i++;
    return i;
  };
  // Horizon scans visit thousands of clipped edges per view. Share the
  // existing lookup without allocating another grid or changing the knots.
  return {axis, first, end, cell, scale, bins:bins as ArrayLike<number>} as const;
}

/** Interpolate the displaced PlaneGeometry at a world coordinate on its nonuniform grid. */
export function terrainSampler(geometry: THREE.PlaneGeometry, outside: (x: number, z: number) => number) {
  const { widthSegments: cols, heightSegments: rows } = geometry.parameters;
  const points = geometry.getAttribute('position');
  return gridSampler(cols, rows, points, outside);
}

/** Accept either a BufferAttribute or copied XYZ coordinates from the field worker. */
export function gridSampler(cols:number, rows:number,
  points:Pick<THREE.BufferAttribute, 'getX'|'getY'|'getZ'>, outside:(x:number,z:number)=>number) {
  const stride = cols + 1;
  const xs = axisLookup(cols, i => points.getX(i));
  const zs = axisLookup(rows, j => points.getZ(j * stride));

  return (x: number, z: number) => {
    if (x < xs.first || x > xs.end || z < zs.first || z > zs.end) return outside(x, z);
    const col = xs.cell(x);
    const row = zs.cell(z);
    const i = row * stride + col;
    const u = (x - xs.axis[col]) / (xs.axis[col + 1] - xs.axis[col]);
    const v = (z - zs.axis[row]) / (zs.axis[row + 1] - zs.axis[row]);
    const east = points.getY(i + 1);
    const south = points.getY(i + stride);
    // PlaneGeometry uses the southwest–northeast diagonal.
    if (u + v <= 1) return east * u + south * v + points.getY(i) * (1 - u - v);
    return east * (1 - v) + south * (1 - u) + points.getY(i + stride + 1) * (u + v - 1);
  };
}

/** Plane and field both meet the raised timber deck on this strip. */
export const onHarborDeck = (x:number,z:number) => x <= -75.0 && x >= -134.5 && Math.abs(z - 10) < 2.85;
