/** Minimal, self-contained GLB 2 reader/writer for the HD pipeline. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const MESHOPT = 'EXT_meshopt_compression';
export const WEBP = 'EXT_texture_webp';
export const widths = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const formats = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const align = n => (n + 3) & ~3;

export function parseGlb(bytes, decoder) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const start = 20 + bytes.readUInt32LE(12);
  assert.equal(bytes.readUInt32LE(16), 0x4e4f534a);
  assert.equal(bytes.readUInt32LE(start + 4), 0x004e4942);
  assert.equal(bytes.readUInt32LE(start) + start + 8, bytes.length);
  const doc = JSON.parse(bytes.toString('utf8', 20, start));
  assert.equal(doc.asset.version, '2.0');
  assert(doc.buffers.every(b => !('uri' in b)) && (doc.images ?? []).every(i => !('uri' in i)), 'External URI');
  const bin = bytes.subarray(start + 8);
  const cache = new Map();
  function slice({ buffer, byteOffset = 0, byteLength }) {
    assert.equal(buffer, 0);
    assert(byteLength > 0 && byteOffset >= 0 && byteOffset + byteLength <= bin.length);
    return bin.subarray(byteOffset, byteOffset + byteLength);
  }
  function view(id) {
    const src = doc.bufferViews[id];
    const ext = src.extensions?.[MESHOPT];
    if (!ext) return slice(src);
    assert(decoder, 'Expected uncompressed input GLB');
    if (!cache.has(id)) {
      assert.equal(ext.count * ext.byteStride, src.byteLength);
      assert(src.byteLength > 0 && src.byteLength <= 128 * 1024 * 1024);
      const out = Buffer.alloc(src.byteLength);
      decoder.decodeGltfBuffer(out, ext.count, ext.byteStride, slice(ext), ext.mode, ext.filter);
      cache.set(id, out);
    }
    return cache.get(id);
  }
  function accessor(id) {
    const a = doc.accessors[id], width = widths[a.type], Type = formats[a.componentType];
    assert(width && Type && !a.sparse && a.count > 0, 'Unsupported accessor ' + id);
    const bytes = view(a.bufferView);
    const n = width * Type.BYTES_PER_ELEMENT;
    const stride = doc.bufferViews[a.bufferView].byteStride ?? n;
    const offset = a.byteOffset ?? 0;
    assert(stride >= n && offset + (a.count - 1) * stride + n <= bytes.length, 'Accessor out of bounds');
    let data;
    if (stride === n) data = new Type(bytes.buffer, bytes.byteOffset + offset, a.count * width);
    else {
      const packed = Buffer.alloc(n * a.count);
      for (let i = 0; i < a.count; ++i) bytes.copy(packed, i * n, offset + i * stride, offset + i * stride + n);
      data = new Type(packed.buffer, packed.byteOffset, a.count * width);
    }
    if (a.normalized) {
      const divisor = ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 })[a.componentType];
      data = Float32Array.from(data, n => Math.max(-1, n / divisor));
    }
    if (data instanceof Float32Array) assert(data.every(Number.isFinite), 'Non-finite accessor ' + id);
    return data;
  }
  return { doc, view, accessor };
}

export function bounds(values, width = 3) {
  const min = Array(width).fill(Infinity), max = Array(width).fill(-Infinity);
  for (let i = 0; i < values.length; i++) {
    const k = i % width;
    min[k] = Math.min(min[k], values[i]);
    max[k] = Math.max(max[k], values[i]);
  }
  return { min, max };
}

export function writer(encoder, doc) {
  const parts = [], views = [], accessors = [];
  const reused = new Map(), curves = new Map();
  let length = 0, virtualLength = 0;
  function append(bytes) {
    const ref = { buffer: 0, byteOffset: length, byteLength: bytes.byteLength };
    length += align(bytes.byteLength);
    parts.push(bytes, Buffer.alloc(align(bytes.byteLength) - bytes.byteLength));
    return ref;
  }
  function raw(bytes, extra = {}) {
    return views.push({ ...append(bytes), ...extra }) - 1;
  }
  function compressed(bytes, count, stride, info, filter) {
    const mode = info.target === 34963 ? 'TRIANGLES' : 'ATTRIBUTES';
    const encoded = encoder.encodeGltfBuffer(bytes, count, stride, mode);
    const ext = { ...append(encoded), byteStride: stride, count, mode };
    if (filter) ext.filter = filter;
    const id = views.push({ ...info, buffer: 1, byteOffset: virtualLength, byteLength: bytes.length,
      extensions: { [MESHOPT]: ext } }) - 1;
    virtualLength += align(bytes.length);
    return id;
  }
  function add(values, type, options = {}) {
    const { normalized, target, filter, size, compress = true, range = false, curve = false } = options;
    const componentType = Number(Object.keys(formats).find(k => values instanceof formats[k]));
    const stride = size ?? widths[type] * values.BYTES_PER_ELEMENT;
    const count = values.byteLength / stride;
    assert(componentType && Number.isInteger(count) && count > 0);
    const bytes = options.encoded ?? new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    assert.equal(bytes.byteLength, values.byteLength);
    const key = curve && [type, componentType, range, sha256(bytes)].join('/');
    if (key && reused.has(key)) return reused.get(key);
    const attr = { componentType, type, count };
    if (normalized) attr.normalized = true;
    if (range) Object.assign(attr, bounds(values, widths[type]));
    const info = target ? { target } : {};
    if (size) info.byteStride = stride;
    if (curve) {
      // Pool short samplers of the same width into one view. This avoids one
      // Meshopt header, decoder job and JSON extension per joint in every clip.
      assert.equal(componentType, 5126);
      if (!curves.has(stride)) curves.set(stride, { buffers: [], attrs: [], length: 0 });
      const pool = curves.get(stride);
      attr.byteOffset = pool.length;
      pool.buffers.push(bytes);
      pool.attrs.push(attr);
      pool.length += bytes.length;
    } else if (compress) attr.bufferView = compressed(bytes, count, stride, info, filter);
    else attr.bufferView = raw(bytes, info);
    const index = accessors.push(attr) - 1;
    if (key) reused.set(key, index);
    return index;
  }
  function finish() {
    for (const [stride, pool] of curves) {
      const bytes = Buffer.concat(pool.buffers);
      const id = bytes.length < 256 ? raw(bytes) : compressed(bytes, bytes.length / stride, stride, {});
      for (const attr of pool.attrs) attr.bufferView = id;
    }
    const buffers = [{ byteLength: length }];
    // The second buffer names decompressed address space. It has no resource or fallback bytes.
    if (virtualLength) buffers.push({ byteLength: virtualLength, extensions: { [MESHOPT]: { fallback: true } } });
    const header = Buffer.from(JSON.stringify({ ...doc, buffers, bufferViews: views, accessors }));
    const h = align(header.length), total = 28 + h + length;
    const prelude = Buffer.alloc(28 + h, 32);
    [0x46546c67, 2, total, h, 0x4e4f534a].forEach((v, i) => prelude.writeUInt32LE(v, 4 * i));
    header.copy(prelude, 20);
    prelude.writeUInt32LE(length, 20 + h);
    prelude.writeUInt32LE(0x004e4942, 24 + h);
    return Buffer.concat([prelude, ...parts], total);
  }
  return { add, raw, finish };
}
