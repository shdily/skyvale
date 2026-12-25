// A continent height query revisits the same lattice cells at several octaves.
// Cache their original double-precision corners; collisions only cause a recompute.
const slots = 1 << 15;
const cellX = new Float64Array(slots).fill(NaN);
const cellZ = new Float64Array(slots);
const corners = new Float64Array(slots * 4);

function hash(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function terrainNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const slot = (Math.imul(ix, 131) ^ Math.imul(iz, 193)) & (slots - 1);
  const k = slot * 4;
  if (cellX[slot] !== ix || cellZ[slot] !== iz) {
    cellX[slot] = ix;
    cellZ[slot] = iz;
    corners[k] = hash(ix, iz);
    corners[k + 1] = hash(ix + 1, iz);
    corners[k + 2] = hash(ix, iz + 1);
    corners[k + 3] = hash(ix + 1, iz + 1);
  }
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = corners[k], b = corners[k + 1], c = corners[k + 2], d = corners[k + 3];
  return a + (b - a) * ux + (c - a + (a - b - c + d) * ux) * uz;
}
