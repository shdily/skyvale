import * as THREE from 'three';
import { gunzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { MESH_COLUMNS, restoreMeshColumns } from './meshColumns';

/** See scripts/art/meshpack.py. Each record holds XYZ snorm16, paint slot and
 * lightness. Smooth normals come from the sculpt's shared vertex topology. */
interface PackedMesh {
  count: number;
  scale: number;
  paints: string[];
  data: string;
  albedo?: string;
}

interface DecodedMeshTopology {
  xyz: Float32Array;
  normals: Float32Array;
  weave: Float32Array;
  slots: Uint8Array;
  shades: Uint8Array;
  indices: Uint16Array;
  albedo?: Uint8Array;
}

const topologyCache = new WeakMap<PackedMesh, DecodedMeshTopology>();

function decompress(payload: string) {
  const raw = atob(payload);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return gunzipSync(bytes);
}

function decodeTopology(part: PackedMesh): DecodedMeshTopology {
  const cached = topologyCache.get(part);
  if (cached) return cached;
  const albedo = part.albedo ? decompress(part.albedo) : undefined;
  const data = part.data.startsWith(MESH_COLUMNS)
    ? restoreMeshColumns(decompress(part.data.slice(MESH_COLUMNS.length)), part.count)
    : decompress(part.data);
  const coords = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const xyz = new Float32Array(part.count * 3);
  const weave = new Float32Array(part.count);
  const slots = new Uint8Array(part.count);
  const shades = new Uint8Array(part.count);
  for (let i = 0; i < part.count; i++) {
    const offset = i * 8;
    const x = coords.getInt16(offset, true) * part.scale;
    const y = coords.getInt16(offset + 2, true) * part.scale;
    const z = coords.getInt16(offset + 4, true) * part.scale;
    xyz[3 * i] = x;
    xyz[3 * i + 1] = y;
    xyz[3 * i + 2] = z;
    slots[i] = data[offset + 6];
    shades[i] = data[offset + 7];
    // Coordinates are local to a joint. Even a moving shoulder keeps its
    // weave registered to the cloth instead of sliding through a world texture.
    weave[i] = x + 0.63 * z + 0.26 * y;
  }
  const indices = new Uint16Array((data.length - part.count * 8) / 2);
  for (let i = 0; i < indices.length; i++) {
    indices[i] = coords.getUint16(part.count * 8 + i * 2, true);
  }
  const tempGeo = new THREE.BufferGeometry();
  tempGeo.setIndex(new THREE.BufferAttribute(indices, 1));
  tempGeo.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
  tempGeo.computeVertexNormals();
  const normals = (tempGeo.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array;
  const decoded: DecodedMeshTopology = { xyz, normals, weave, slots, shades, indices, albedo };
  topologyCache.set(part, decoded);
  return decoded;
}

export function unpackMesh(part: PackedMesh, palette: Readonly<Record<string, string>> = {}) {
  const base = decodeTopology(part);
  const colors = part.paints.map(key => new THREE.Color(palette[key] ?? key));
  const finishes = part.paints.map(key => {
    if (key === 'skin') return -1;
    if (key === 'hair' || key === 'streak') return -2;
    if (key === 'jewel' || key === 'trim' || key === '#ffbf42') return -3;
    if (key === 'iris') return -4;
    if (key === 'coat' || key === 'lining' || key === 'cape' || key === '#fff8e6') return -5;
    return key === 'boot' || key === 'glove' ? -6 : 0;
  });
  const { xyz, normals, weave, slots, shades, indices, albedo } = base;
  const surface = new Float32Array(part.count * 2);
  const rgb = new Float32Array(part.count * 3);
  for (let i = 0; i < part.count; i++) {
    const x = xyz[3 * i];
    const y = xyz[3 * i + 1];
    const z = xyz[3 * i + 2];
    const slot = slots[i];
    const paint = colors[slot];
    const finish = surface[i * 2] = finishes[slot];
    surface[i * 2 + 1] = weave[i];
    const shade = shades[i] / 128;
    rgb[3 * i] = paint.r * shade;
    rgb[3 * i + 1] = paint.g * shade;
    rgb[3 * i + 2] = paint.b * shade;
    if (albedo && albedo[4 * i + 3]) {
      // Linear-light vertex paint baked from local-space material samples.
      const weight = albedo[4 * i + 3] / 255;
      for (let c = 0; c < 3; c++) {
        const tint = (albedo[4 * i + c] / 255) ** 2;
        rgb[3 * i + c] = THREE.MathUtils.lerp(rgb[3 * i + c], tint * shade, weight);
      }
    }
    if (finish === -1 && z > 0.19) {
      // Gradual cheek colour in local head space, following the curved skin.
      const dx = (Math.abs(x) - 0.241) / 0.105;
      const dy = (y - 0.259) / 0.065;
      const blush = Math.exp(-dx * dx - dy * dy);
      rgb[3 * i] += (0.99 - paint.r) * 0.27 * blush;
      rgb[3 * i + 1] *= 1 - 0.178 * blush;
      rgb[3 * i + 2] *= 1 - 0.125 * blush;
    } else if (finish === -4) {
      const v = THREE.MathUtils.smoothstep(y, -0.115, 0.045);
      rgb[3 * i] *= 1.18 - v;
      rgb[3 * i + 1] *= 1.32 - 1.12 * v;
      rgb[3 * i + 2] *= 1.24 - 0.78 * v;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(new THREE.BufferAttribute(indices.slice(), 1));
  geo.setAttribute('position', new THREE.BufferAttribute(xyz.slice(), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals.slice(), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(surface, 2));
  return geo;
}
