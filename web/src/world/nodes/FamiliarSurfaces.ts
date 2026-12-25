import * as THREE from 'three';
import venation from './wing-venation.json';

/** A curved cornea, with the iris projected onto the plane of the limbus. */
export function familiarCornea(): THREE.BufferGeometry {
  const lens = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  lens.rotateX(Math.PI / 2);
  const positions = lens.getAttribute('position');
  const uv = lens.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, .5 + .5 * positions.getX(i), .5 + .5 * positions.getY(i));
  }
  lens.scale(.019, .022, .009);
  return lens;
}

export function familiarBodyProfile(height: number): number {
  const waist = Math.exp(-Math.pow((height + .21) / .22, 2));
  const abdomen = Math.exp(-Math.pow((height + .68) / .24, 2));
  return 1 - .155 * waist + .065 * abdomen;
}

/** A continuous thorax and abdomen. Transform the sphere normals with the deformation. */
export function familiarBody(radius: number): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(1, 44, 30);
  const positions = body.getAttribute('position');
  const normals = body.getAttribute('normal');
  const transformed = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const profile = familiarBodyProfile(y);
    const slope = (familiarBodyProfile(y + .001) - familiarBodyProfile(y - .001)) / .002;
    const horizontal = .82 * radius;
    const vertical = 1.55 * radius;
    positions.setXYZ(i, x * profile * horizontal, y * vertical, z * profile * horizontal);
    transformed.set(x / (profile * horizontal), (y - (x * x + z * z) * slope / profile) / vertical,
      z / (profile * horizontal)).normalize();
    normals.setXYZ(i, transformed.x, transformed.y, transformed.z);
  }
  return body;
}

function veinProfile(distance: number, radius: number): number {
  const remaining = Math.max(0, 1 - (distance / radius) ** 2);
  return remaining * remaining;
}

function wingSection(v: number, width: number) {
  const arch = Math.sin(Math.PI * v);
  const sweep = width * (.17 * arch - .26 * v * v);
  const span = .038 + .95 * Math.sin(Math.PI * v ** 1.18) ** .75;
  const scallop = span * (.92 + .08 * Math.cos(12 * Math.PI * v + v));
  return { arch, sweep, span, scallop };
}

function wingRim(length: number, width: number, camber: number, stations: number[], side: number) {
  const tolerance = .00009;

  function edge(v: number): THREE.Vector3 {
    const { arch, sweep, span, scallop } = wingSection(v, width);
    return new THREE.Vector3(sweep + width * .5 * side * (side < 0 ? span : scallop),
      length * (v - .11 * side * arch), camber * (.52 * arch - .30 * v * v));
  }

  function refine(start: number, end: number, depth: number, points: number[]): void {
    if (depth === 4) return;
    const chord = new THREE.Line3(edge(start), edge(end));
    const closest = new THREE.Vector3();
    for (const fraction of [.25, .5, .75]) {
      const sample = edge(THREE.MathUtils.lerp(start, end, fraction));
      if (chord.closestPointToPoint(sample, true, closest).distanceToSquared(sample) > tolerance ** 2) {
        const middle = (start + end) * .5;
        refine(start, middle, depth + 1, points);
        points.push(middle);
        refine(middle, end, depth + 1, points);
        return;
      }
    }
  }

  return stations.slice(1).map((end, row) => {
    const points: number[] = [];
    refine(stations[row], end, 0, points);
    return points.map(v => ({ v, position: edge(v) }));
  });
}

/** Closed cambered membrane, with the vein graph thickening both faces at each fork. */
export function familiarWing(length: number, width: number, camber: number): THREE.BufferGeometry {
  const columns = 28;
  const rows = 44;
  const stations = Array.from({ length: rows + 1 }, (_, row) => .5 - .5 * Math.cos(Math.PI * row / rows));
  const positions: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const across = columns + 1;
  const underneath = new Uint16Array(across * (rows + 1));
  const thicknesses = new Float32Array(underneath.length);
  const sampling = new Float64Array(129);
  const bottomFaces: number[] = [];

  function addVertex(x: number, y: number, z: number, u: number, v: number): number {
    const index = positions.length / 3;
    positions.push(x, y, z);
    uv.push(u, v);
    return index;
  }

  for (let row = 0; row <= rows; row++) {
    const v = stations[row];
    const { arch, sweep, span, scallop } = wingSection(v, width);
    const shaft = .12 * arch - .04;
    const trunkRadius = venation.trunk.radius * (1 - venation.trunk.taper * v);
    const forks = venation.branches.filter(branch => v > branch.start && v < branch.end).map(branch => {
      const t = (v - branch.start) / (branch.end - branch.start);
      const center = shaft + branch.reach * t * (branch.sweep + (1 - branch.sweep) * t);
      const radius = branch.radius * (1 - .58 * t);
      const height = branch.height * THREE.MathUtils.smoothstep(t, 0, .12)
        * (1 - THREE.MathUtils.smoothstep(t, .75, 1));
      return { center, radius, height };
    });
    const veinAt = (side: number) => {
      let vein = veinProfile(side - shaft, trunkRadius);
      for (const fork of forks) vein = Math.max(vein, fork.height * veinProfile(side - fork.center, fork.radius));
      return vein;
    };
    // Invert the row's sampling density to concentrate vertices around the veins
    // while keeping a single indexed shell and the original surface coordinates.
    const intervals = sampling.length - 1;
    for (let i = 1; i <= intervals; i++) {
      sampling[i] = sampling[i - 1] + 1 + 3.2 * veinAt(2 * (i - .5) / intervals - 1);
    }
    let interval = 1;
    for (let column = 0; column <= columns; column++) {
      const target = sampling[intervals] * column / columns;
      while (interval < intervals && sampling[interval] < target) interval++;
      const fraction = (target - sampling[interval - 1]) / (sampling[interval] - sampling[interval - 1]);
      const u = (interval - 1 + fraction) / intervals;
      const s = u * 2 - 1;
      const edge = row === 0 || row === rows || column === 0 || column === columns;
      const x = sweep + width * .5 * s * (s < 0 ? span : scallop);
      const y = length * (v - .11 * s * arch);
      const envelope = edge ? 0 : Math.sqrt(Math.sin(Math.PI * u) * arch);
      const z = camber * (arch * (1 - .48 * s * s) - .30 * v * v);
      const rise = width * veinAt(s) * (.84 - .34 * v);
      const top = envelope * (width * .010 + rise * .044);
      const bottom = envelope * (width * .010 + rise * .026);
      const index = row * across + column;
      thicknesses[index] = top + bottom;
      underneath[index] = addVertex(x, y, z + top, u, v);
    }
  }
  for (let row = 1; row < rows; row++) {
    for (let column = 1; column < columns; column++) {
      const index = row * across + column;
      underneath[index] = addVertex(positions[3 * index], positions[3 * index + 1],
        positions[3 * index + 2] - thicknesses[index], uv[2 * index], uv[2 * index + 1]);
    }
  }
  // Both faces reuse each inserted rim vertex. The interior grid and vein
  // sampling stay at their original density as the silhouette gains detail.
  const rim = [-1, 1].map(side => wingRim(length, width, camber, stations, side).map(segment =>
    segment.map(({ v, position }) => addVertex(position.x, position.y, position.z, (side + 1) * .5, v))));

  function face(a: number, b: number, c: number): void {
    indices.push(a, b, c);
    bottomFaces.push(underneath[a] ?? a, underneath[c] ?? c, underneath[b] ?? b);
  }

  function rimFan(anchor: number, start: number, end: number, segments: number[], left: boolean): void {
    for (const next of [...segments, end]) {
      if (left) face(anchor, next, start);
      else face(anchor, start, next);
      start = next;
    }
  }

  function rimCell(leading: number, trailing: number, edge: number[], left: boolean): void {
    // Keep every triangle attached to the inner row. A triangle with three
    // rim vertices would coincide with its opposite face at zero thickness.
    const last = edge.length - 1;
    const cross = (anchor: number, a: number, b: number) =>
      (positions[3 * a] - positions[3 * anchor]) * (positions[3 * b + 1] - positions[3 * anchor + 1])
      - (positions[3 * a + 1] - positions[3 * anchor + 1]) * (positions[3 * b] - positions[3 * anchor]);
    const leadingFaces = edge.slice(0, -1).map((start, i) => (left ? -1 : 1) * cross(leading, start, edge[i + 1]));
    const trailingFaces = edge.slice(0, -1).map((start, i) => (left ? -1 : 1) * cross(trailing, start, edge[i + 1]));
    const preferred = left ? last : 0;
    const order = Array.from(edge.keys(), i => left ? last - i : i);
    const split = order.find(i => leadingFaces.slice(0, i).every(area => area > 0)
      && trailingFaces.slice(i).every(area => area > 0)) ?? preferred;
    for (let i = 0; i < last; i++) {
      const anchor = i < split ? leading : trailing;
      if (left) face(anchor, edge[i + 1], edge[i]);
      else face(anchor, edge[i], edge[i + 1]);
    }
    if (left) face(leading, trailing, edge[split]);
    else face(leading, edge[split], trailing);
  }

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = row * across + column;
      const b = a + 1;
      const c = a + across;
      const d = c + 1;
      if (column === 0) {
        if (row === 0) {
          face(a, b, d);
          rimFan(d, a, c, rim[0][row], true);
        } else if (row < rows - 1 && rim[0][row].length) {
          rimCell(b, d, [a, ...rim[0][row], c], true);
        } else {
          rimFan(b, a, c, rim[0][row], true);
          face(b, d, c);
        }
      } else if (column === columns - 1) {
        if (row === rows - 1) {
          rimFan(a, b, d, rim[1][row], false);
          face(a, d, c);
        } else if (row > 0 && rim[1][row].length) {
          rimCell(a, c, [b, ...rim[1][row], d], false);
        } else {
          face(a, b, c);
          rimFan(c, b, d, rim[1][row], false);
        }
      } else {
        face(a, b, c);
        face(b, d, c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.name = 'familiar-wing';
  geometry.userData.upperIndexCount = indices.length;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices.concat(bottomFaces));
  geometry.computeVertexNormals();
  return geometry;
}
