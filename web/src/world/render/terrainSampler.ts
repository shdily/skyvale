import type * as THREE from 'three';

// The terrain axes are fixed after displacement. Starting at the first
// interval in each bin makes repeated height tests cheap without changing
// the knots. Close knots and coordinates exactly on a bin edge are valid.
export function axisLookup(last: number, axisAt: (i: number) => number) {
  const axis = Float64Array.from({length: last + 1}, (_, i) => axisAt(i));
  const first = axis[0], end = axis[last];
  const bins = new Uint32Array(4 * last);
  const scale = bins.length / (end - first);
  let k = 0;
  for (let j = 0; j < bins.length; j++) {
    const x = first + j / scale;
    while (k < last - 1 && axis[k+1] <= x) k++;
    bins[j] = k;
  }
  const cell = (x: number) => {
    let i = bins[Math.min(bins.length - 1, Math.floor((x - first) * scale))];
    while (i > 0 && x < axis[i]) i--;
    while (i < last - 1 && x >= axis[i+1]) i++;
    return i;
  };
  return {axis, first, end, cell};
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
