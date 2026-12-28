// CPU only. Compare the built representation against the editable OSS packs,
// down to the bytes consumed by Three.js, including gradients and face shading.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const server = await createServer({
  configFile: false, root, publicDir: false, appType: 'custom',
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true, include: [] },
});
const read = name => JSON.parse(readFileSync(
  new URL('../../src/world/nodes/art/' + name + '.mesh.json', import.meta.url), 'utf8'));
const asBytes = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
const same = (a, b, key) => {
  assert.equal(a.constructor.name, b.constructor.name, key);
  assert(asBytes(a).equals(asBytes(b)), key + ' changed');
};

try {
  const { packMeshParts, meshpackPlugin } = await server.ssrLoadModule('/scripts/meshpackPlugin.ts');
  const { MESH_COLUMNS, restoreMeshColumns } = await server.ssrLoadModule('/src/world/nodes/art/meshColumns.ts');
  const { unpackMesh } = await server.ssrLoadModule('/src/world/nodes/art/meshpack.ts');
  const { decodeOutfit } = await server.ssrLoadModule('/src/world/nodes/art/travellerDecode.ts');
  const names = ['ranger', 'lunar', 'travellers', 'navigator', 'leafDrake', 'boss', 'pets', 'familiars'];
  const source = {}, packed = {};
  let parts = 0, bytes = 0, optimised = 0;
  for (const name of names) {
    const original = source[name] = read(name);
    const result = packed[name] = packMeshParts(structuredClone(original));
    assert.deepEqual(Object.keys(result), Object.keys(original));
    assert.deepEqual(result.rig, original.rig);
    const size = pack => gzipSync(JSON.stringify(pack)).length;
    assert(size(result) < size(original), name + ' did not shrink');
    for (const [key, part] of Object.entries(original)) {
      if (key === 'rig') continue;
      parts++;
      const next = result[key];
      assert.deepEqual({ ...next, data: undefined }, { ...part, data: undefined });
      const raw = gunzipSync(Buffer.from(part.data, 'base64'));
      bytes += raw.length;
      if (next.data.startsWith(MESH_COLUMNS)) {
        const encoded = gunzipSync(Buffer.from(next.data.slice(MESH_COLUMNS.length), 'base64'));
        assert(raw.equals(restoreMeshColumns(encoded, next.count)), key + ' bytes');
        optimised++;
      } else assert.equal(next.data, part.data);
      const palette = Object.fromEntries(part.paints.map((p,i) => [p, p.startsWith('#') ? p :
        '#' + (0x404040 + i * 0x7123).toString(16).slice(-6)]));
      const before = unpackMesh(part, palette), after = unpackMesh(next, palette);
      for (const attr of ['position','color','normal','uv']) {
        same(before.attributes[attr].array, after.attributes[attr].array, key + ' ' + attr);
      }
      same(before.index.array, after.index.array, key + ' indices');
      before.dispose();
      after.dispose();
    }
  }

  // Check the exact worker output, including accessories merged into the
  // classic heads, both common boots, and the drake on the ranger's shoulder.
  const styles = { rowan: 'travellers', clover: 'travellers', reef: 'navigator', dusk: 'lunar', alder: 'ranger' };
  for (const [id, file] of Object.entries(styles)) {
    const decode = packs => decodeOutfit({ id, meshes: packs[file], drake: id === 'alder' ? packs.leafDrake : undefined });
    const a = decode(source), b = decode(packed);
    assert.deepEqual(Object.keys(a), Object.keys(b));
    for (const key of Object.keys(a)) {
      for (const attr of Object.keys(a[key])) same(a[key][attr], b[key][attr], id + ' ' + key + ' ' + attr);
    }
  }

  // An empty HD overlay must stay empty, including when the original OSS
  // source is present on disk. A bypass or malformed payload must fail closed.
  const plugin = meshpackPlugin();
  plugin.configResolved({ define: { __SKYVALE_ASSET_TIER__: '"hd-only"' } });
  const file = '/src/world/nodes/art/ranger';
  assert.equal(plugin.transform('export default {};', '\0skyvale:coarse:' + file + ':').code, 'export default {};');
  const verify = code => plugin.generateBundle({}, { 'audit.js': { type:'chunk', code } });
  assert.throws(() => verify(packed.ranger.alder_head.data), /Unapproved compressed/);
  const overlay = 'export default ' + JSON.stringify({ cubPaw:source.pets.cubPaw }) + ';';
  const filtered = plugin.transform(overlay, '\0skyvale:coarse:/src/world/nodes/art/pets:');
  verify(filtered.code);
  plugin.buildStart();
  assert.throws(() => verify(filtered.code), /Unapproved compressed/);
  assert.throws(() => plugin.transform('{}', file + '.mesh.json'), /unfiltered/);
  assert.throws(() => plugin.transform('export default null;', '\0skyvale:coarse:' + file + ':'), /overlay format/);
  assert.throws(() => decodeOutfit({ id:'alder', meshes:{} }), /Missing/);
  assert.throws(() => decodeOutfit({ id:'alder', meshes:packed.ranger, drake:{} }), /companion/);
  assert.throws(() => restoreMeshColumns(new Uint8Array(13), 1), /lengths/);
  const small = { count: 3, paints: ['#ffbb00'], scale: .0001 };
  const triangle = Buffer.alloc(30);
  // Exercise modular wrap-around in signed positions and unsigned shades.
  triangle.writeInt16LE(-32768, 0);
  triangle.writeInt16LE(32767, 8);
  triangle[7] = triangle[23] = 255;
  triangle[26] = 1;
  triangle[28] = 2;
  const check = () => packMeshParts({ test: { ...small, data: gzipSync(triangle).toString('base64') } });
  check();
  triangle[28] = 3;
  assert.throws(check, /vertex range/);
  triangle[28] = 2;
  triangle[6] = 1;
  assert.throws(check, /palette/);
  console.log('PASS', names.length, 'packs,', optimised + '/' + parts, 'compressed,', bytes,
    'original bytes, 5 complete outfits, 9 rejection checks');
} finally {
  await server.close();
}
