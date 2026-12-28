import type { HdModel } from './hdContract';

interface Compression {
  buffer: number; byteOffset?: number; byteLength: number; count: number; byteStride: number;
  mode: string; filter?: string;
}
interface GltfNode {
  name?: string; children?: number[]; skin?: number; mesh?: number;
  matrix?: number[]; scale?: number[]; rotation?: number[]; translation?: number[];
}
interface TextureInfo { index: number }
interface Gltf {
  asset: { version: string };
  buffers: { uri?: string; byteLength: number }[];
  bufferViews: {
    buffer: number; byteOffset?: number; byteLength: number; byteStride?: number;
    extensions?: { EXT_meshopt_compression?: Compression };
  }[];
  accessors: {
    type: string; count: number; componentType: number; bufferView: number; byteOffset?: number; normalized?: boolean;
  }[];
  nodes: GltfNode[];
  scene?: number;
  scenes: { nodes: number[] }[];
  meshes: { primitives: {
    material: number; attributes: Record<string, number>; extensions?: { KHR_draco_mesh_compression?: unknown };
  }[] }[];
  skins: { joints: number[]; inverseBindMatrices: number }[];
  animations: {
    name: string; channels: { sampler: number; target: { node: number; path: string } }[];
    samplers: { input: number; output: number }[];
  }[];
  materials: {
    pbrMetallicRoughness: { baseColorTexture: TextureInfo; metallicRoughnessTexture: TextureInfo };
    normalTexture: TextureInfo; occlusionTexture: TextureInfo;
  }[];
  textures: { source?: number; extensions?: Record<string, { source?: number }> }[];
  images: { bufferView: number; mimeType: string; uri?: string }[];
}

function check(test: unknown, field: string): asserts test {
  if (!test) throw new Error('Invalid HD GLB ' + field);
}

function offset(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 0;
}

function vector(values: number[], n: number): boolean {
  return Array.isArray(values) && values.length === n && values.every(Number.isFinite);
}

/** Reject collapsed affine transforms, including a nonzero matrix with two parallel axes. */
function checkMatrix(m: number[]): void {
  check(vector(m, 16), 'matrix');
  const determinant = m[0] * (m[5] * m[10] - m[6] * m[9]) -
    m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  check(Number.isFinite(determinant) && determinant !== 0 && Math.abs(m[15] - 1) < 1e-4 &&
    Math.abs(m[3]) + Math.abs(m[7]) + Math.abs(m[11]) < 1e-4, 'singular matrix');
}

/** Check the container and dimensions before sending the payload to the texture decoder. */
function checkImage(bytes: Uint8Array, mime: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  const u32 = (i: number) => view.getUint32(i, true);
  const u16 = (i: number) => view.getUint16(i, true);
  let w = 0, h = 0;
  check(bytes.length > 24, 'texture payload');
  switch (mime) {
    case 'image/webp': {
      check(text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP' && u32(4) + 8 === bytes.length, 'WebP');
      for (let i = 12; i + 8 <= bytes.length;) {
        const type = text(i, i + 4);
        const size = u32(i + 4);
        const start = i + 8;
        check(start + size <= bytes.length, 'WebP chunk');
        if (type === 'VP8 ' && size > 10 && text(start + 3, start + 6) === '\x9d\x01\x2a') {
          w = u16(start + 6) & 16383; h = u16(start + 8) & 16383;
        } else if (type === 'VP8L' && size > 5 && bytes[start] === 0x2f) {
          const dims = u32(start + 1);
          w = (dims & 16383) + 1; h = ((dims >>> 14) & 16383) + 1;
        }
        i = start + size + (size & 1);
      }
      break;
    }
    case 'image/ktx2': {
      check(bytes.length > 104 && text(0, 12) === '\xabKTX 20\xbb\r\n\x1a\n', 'KTX2');
      w = u32(20); h = u32(24);
      const levels = Math.max(1, u32(40));
      check(levels <= 16 && 80 + levels * 24 < bytes.length, 'KTX2 levels');
      for (let i = 0; i < levels; i++) {
        const start = Number(view.getBigUint64(80 + i * 24, true));
        const length = Number(view.getBigUint64(88 + i * 24, true));
        check(length > 0 && start >= 80 + levels * 24 && start + length <= bytes.length, 'KTX2 mip');
      }
      break;
    }
    case 'image/png':
      check(text(0, 8) === '\x89PNG\r\n\x1a\n' && text(12, 16) === 'IHDR' &&
        text(bytes.length - 8, bytes.length - 4) === 'IEND' && bytes.length > 45, 'PNG');
      w = view.getUint32(16); h = view.getUint32(20);
      break;
    case 'image/jpeg':
      check(view.getUint16(0) === 0xffd8 && view.getUint16(bytes.length - 2) === 0xffd9, 'JPEG');
      for (let p = 2; p + 9 <= bytes.length;) {
        const marker = view.getUint16(p);
        const length = view.getUint16(p + 2);
        check(length >= 2 && p + 2 + length <= bytes.length, 'JPEG marker');
        if (marker >= 0xffc0 && marker <= 0xffc3) {
          h = view.getUint16(p + 5); w = view.getUint16(p + 7);
          break;
        }
        p += length + 2;
      }
  }
  check(w > 0 && h > 0 && w <= 16384 && h <= 16384, 'texture dimensions');
}

function parse(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u32 = (i: number) => view.getUint32(i, true);
  check(data.length >= 32 && u32(0) === 0x46546c67 && u32(4) === 2 && u32(8) === data.length, 'header');
  const bin = 20 + u32(12);
  check(u32(16) === 0x4e4f534a && bin % 4 === 0 && bin + 8 <= data.length, 'JSON chunk');
  check(u32(bin + 4) === 0x004e4942 && u32(bin) % 4 === 0 && bin + 8 + u32(bin) === data.length, 'BIN chunk');
  const doc: Gltf = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(20, bin)));
  const size = doc.buffers?.[0]?.byteLength;
  check(doc.asset?.version === '2.0' && offset(size) && size <= u32(bin) && size + 3 >= u32(bin), 'buffer');
  check(doc.buffers.every(b => b.uri === undefined) && doc.images?.every(i => i.uri === undefined), 'external URI');
  return { doc, payload: data.subarray(bin + 8, bin + 8 + size) };
}

/** Shared by the production gate and external packs. Only reachable skinned geometry counts. */
export async function assertHdGlb(data: Uint8Array, model: HdModel, auditCompression = false): Promise<void> {
  const { doc, payload } = parse(data);
  const decoded = new Map<number, Uint8Array>();
  function slice(buffer: number, start: number, length: number): Uint8Array {
    check(buffer === 0 && offset(start) && offset(length) && length > 0 && start + length <= payload.length, 'bufferView');
    return payload.subarray(start, start + length);
  }
  async function readView(index: number): Promise<Uint8Array> {
    const cached = decoded.get(index);
    if (cached) return cached;
    const view = doc.bufferViews[index];
    check(offset(index) && view, 'bufferView index');
    const ext = view.extensions?.EXT_meshopt_compression;
    if (!ext) return slice(view.buffer, view.byteOffset ?? 0, view.byteLength);
    const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
    await MeshoptDecoder.ready;
    const source = slice(ext.buffer, ext.byteOffset ?? 0, ext.byteLength);
    check(offset(ext.count) && offset(ext.byteStride) && ext.count * ext.byteStride === view.byteLength &&
      view.byteLength > 0 && view.byteLength <= 128 * 1024 * 1024, 'Meshopt size');
    const output = new Uint8Array(view.byteLength);
    MeshoptDecoder.decodeGltfBuffer(output, ext.count, ext.byteStride, source, ext.mode, ext.filter);
    decoded.set(index, output);
    return output;
  }
  if (auditCompression) {
    for (let i = 0; i < doc.bufferViews.length; i++) await readView(i);
  }
  /** Verify joint palette indices and normalised weights once, before distributing the pack. */
  async function skinAttribute(index: number, weights: boolean) {
    const a = doc.accessors[index];
    const bytes = await readView(a.bufferView);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size = a.componentType === 5121 ? 1 : a.componentType === 5123 ? 2 : 4;
    check((size < 4 && Boolean(a.normalized) === weights) ||
      (weights && a.componentType === 5126 && !a.normalized), 'skin format');
    const stride = doc.bufferViews[a.bufferView].byteStride ?? 4 * size;
    const start = a.byteOffset ?? 0;
    check(offset(start) && offset(stride) && stride >= size * 4 &&
      start + (a.count - 1) * stride + 4 * size <= view.byteLength, 'skin length');
    const divisor = !weights ? 1 : size === 1 ? 255 : size === 2 ? 65535 : 1;
    return (vertex: number, slot: number) => {
      const pos = start + vertex * stride + slot * size;
      return (size === 1 ? view.getUint8(pos) : size === 2 ? view.getUint16(pos, true) : view.getFloat32(pos, true)) / divisor;
    };
  }

  const active = new Set<number>();
  const visit = (index: number) => {
    const node = doc.nodes[index];
    check(offset(index) && node && !active.has(index), 'node hierarchy');
    active.add(index);
    if (node.matrix) checkMatrix(node.matrix);
    if (node.rotation) check(vector(node.rotation, 4) && Math.abs(Math.hypot(...node.rotation) - 1) < .01, 'rotation');
    if (node.scale) check(vector(node.scale, 3) && !node.scale.includes(0), 'scale');
    if (node.translation) check(vector(node.translation, 3), 'translation');
    for (const child of node.children ?? []) visit(child);
  };
  for (const root of doc.scenes[doc.scene ?? 0].nodes) visit(root);
  const names = new Set(Array.from(active, i => doc.nodes[i].name));
  for (const socket of model.sockets) check(names.has(socket), 'socket ' + socket);
  const skins = new Set<number>(), materials = new Set<number>();
  for (const index of active) {
    const node = doc.nodes[index];
    if (node.mesh === undefined) continue;
    check(doc.meshes[node.mesh]?.primitives.length, 'mesh');
    if (node.skin !== undefined) skins.add(node.skin);
    for (const part of doc.meshes[node.mesh].primitives) {
      const attrs = part.attributes;
      const count = doc.accessors[attrs.POSITION]?.count;
      check(offset(count) && count >= 3 && doc.accessors[attrs.POSITION].type === 'VEC3', 'positions');
      const uv = doc.accessors[attrs.TEXCOORD_0];
      check(uv?.count === count && uv.type === 'VEC2', 'UV');
      if (node.skin !== undefined) {
        const indices = doc.accessors[attrs.JOINTS_0], weights = doc.accessors[attrs.WEIGHTS_0];
        check(indices?.count === count && weights?.count === count && indices.type === 'VEC4' && weights.type === 'VEC4', 'skin weights');
        if (auditCompression && !part.extensions?.KHR_draco_mesh_compression) {
          const joint = await skinAttribute(attrs.JOINTS_0, false);
          const weight = await skinAttribute(attrs.WEIGHTS_0, true);
          const jointCount = doc.skins[node.skin].joints.length;
          for (let i = 0; i < count; i++) {
            let sum = 0;
            for (let slot = 0; slot < 4; slot++) {
              const w = weight(i, slot);
              check(w >= 0 && w <= 1 && joint(i, slot) < jointCount, 'skin influence');
              sum += w;
            }
            check(sum > 0 && (attrs.WEIGHTS_1 !== undefined || Math.abs(sum - 1) < .02), 'skin weight sum');
          }
        }
      }
      materials.add(part.material);
    }
  }
  check(skins.size && materials.size, 'skinned mesh');
  const joints = new Set<string | undefined>();
  for (const skinId of skins) {
    const skin = doc.skins[skinId];
    check(skin?.joints.length && new Set(skin.joints).size === skin.joints.length, 'joints');
    for (const i of skin.joints) {
      check(active.has(i), 'detached joint');
      joints.add(doc.nodes[i].name);
    }
    const accessor = doc.accessors[skin.inverseBindMatrices];
    check(accessor?.type === 'MAT4' && accessor.componentType === 5126 && accessor.count === skin.joints.length, 'inverse bind');
    const bytes = await readView(accessor.bufferView);
    const stride = doc.bufferViews[accessor.bufferView].byteStride ?? 64;
    const matrices = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < accessor.count; i++) {
      const start = (accessor.byteOffset ?? 0) + i * stride;
      check(offset(start) && stride >= 64 && start + 64 <= bytes.length, 'inverse bind length');
      checkMatrix(Array.from({ length: 16 }, (_, k) => matrices.getFloat32(start + k * 4, true)));
    }
  }
  for (const bone of model.bones) check(joints.has(bone), 'bone ' + bone);
  for (const name of model.clips) {
    const clip = doc.animations?.find(a => a.name === name);
    check(clip?.channels.length, 'clip ' + name);
    for (const channel of clip.channels) {
      const sampler = clip.samplers[channel.sampler];
      check(active.has(channel.target.node) && sampler && doc.accessors[sampler.input]?.count > 0 &&
        doc.accessors[sampler.output]?.count > 0, 'clip sampler ' + name);
    }
  }

  const seen = new Set<number>();
  for (const index of materials) {
    const material = doc.materials[index], pbr = material?.pbrMetallicRoughness;
    for (const info of [pbr?.baseColorTexture, pbr?.metallicRoughnessTexture, material?.normalTexture, material?.occlusionTexture]) {
      const texture = info && doc.textures?.[info.index];
      const basis = texture?.extensions?.KHR_texture_basisu;
      const webp = texture?.extensions?.EXT_texture_webp;
      const imageId = basis?.source ?? webp?.source ?? texture?.source;
      check(typeof imageId === 'number' && offset(imageId), 'texture slot');
      const image = doc.images[imageId];
      check(image && (!basis || image.mimeType === 'image/ktx2') && (!webp || image.mimeType === 'image/webp'), 'texture source');
      if (seen.has(imageId)) continue;
      seen.add(imageId);
      checkImage(await readView(image.bufferView), image.mimeType);
    }
  }
}
