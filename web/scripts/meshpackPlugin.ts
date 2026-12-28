import { gzipSync, gunzipSync } from 'node:zlib';
import { normalizePath, type Plugin } from 'vite';
import { MESH_COLUMNS, restoreMeshColumns } from '../src/world/nodes/art/meshColumns';

interface PackedPart {
  data: string;
  count: number;
  scale: number;
  paints: string[];
  albedo?: string;
}

/** Separate low and high bytes so gzip can recognise repeated topology,
 * including triangles with the same winding but different base indices. */
function predict(data: Buffer, count: number, paints: number) {
  const start = count * 8;
  const triangles = (data.length - start) / 6;
  if (!Number.isInteger(count) || count < 1 || count > 65535 ||
      !Number.isInteger(triangles) || triangles < 1) throw new Error('Malformed source mesh');
  const columns = Buffer.alloc(data.length);
  function plane(lo: number, hi: number, offset: number, stride: number, size: number) {
    let last = 0;
    for (let i = 0; i < size; i++, offset += stride) {
      const word = data.readUInt16LE(offset);
      if (offset >= start && word >= count) throw new Error('Mesh triangle outside vertex range');
      const delta = (word - last) << 16 >> 16;
      const encoded = (delta << 1) ^ (delta >> 15);
      columns[lo + i] = encoded;
      columns[hi + i] = encoded >>> 8;
      last = word;
    }
  }
  for (let j = 0; j < 3; j++) {
    plane(2*j*count, (2*j+1)*count, j*2, 8, count);
    plane(start + j*triangles, start + (j+3)*triangles, start + j*2, 6, triangles);
  }
  let last = 0;
  for (let i = 0; i < count; i++) {
    const slot = data[i*8 + 6];
    if (slot >= paints) throw new Error('Mesh paint outside palette');
    columns[6*count + i] = slot;
    const value = data[i*8 + 7];
    const d = (value - last) << 24 >> 24;
    columns[7*count + i] = (d << 1) ^ (d >> 7);
    last = value;
  }
  return columns;
}

/** Operate only on the parts the overlay has retained. No source file reads
 * here: a removed entity can never be reintroduced by an optimizer cache. */
export function packMeshParts(parts: Record<string, PackedPart>) {
  for (const [key, part] of Object.entries(parts)) {
    if (key === 'rig') continue;
    if (!part || !part.data || !Array.isArray(part.paints) || !(part.scale > 0)) {
      throw new Error('Malformed coarse mesh part ' + key);
    }
    const raw = gunzipSync(Buffer.from(part.data, 'base64'));
    const columns = predict(raw, part.count, part.paints.length);
    const packed = gzipSync(columns, { level: 8 });
    if (!raw.equals(restoreMeshColumns(gunzipSync(packed), part.count))) {
      throw new Error('Mesh compression changed ' + key);
    }
    const encoded = MESH_COLUMNS + packed.toString('base64');
    if (encoded.length < part.data.length) part.data = encoded;
  }
  return parts;
}

const art = /\/src\/world\/nodes\/art\/(?:travellers|ranger|navigator|lunar|leafDrake|boss|pets|familiars)(?:\.mesh\.json|:[a-z]*)$/;

/** Run after assetOverlayPlugin, before Vite converts regular JSON to JS.
 * Both raw OSS JSON and the overlay's already-filtered virtual module use
 * the same reversible format. An HD build must never see unfiltered input. */
export function meshpackPlugin(): Plugin {
  let hdOnly = false;
  const permitted = new Set<string>();
  return {
    name: 'skyvale-meshpack',
    enforce: 'pre',
    apply: 'build',
    configResolved(config) {
      hdOnly = config.define?.__SKYVALE_ASSET_TIER__ === '"hd-only"';
    },
    buildStart() {
      permitted.clear();
    },
    shouldTransformCachedModule({ id }) {
      // In watch mode a changed manifest must refresh the permission set.
      return hdOnly && art.test(normalizePath(id.split('?')[0])) ? true : null;
    },
    transform(code, id) {
      const file = normalizePath(id.split('?')[0]);
      if (!art.test(file)) return;
      const virtual = file.startsWith('\0skyvale:coarse:');
      if (hdOnly && !virtual) throw new Error('HD build received unfiltered coarse geometry');
      const source = virtual ? /^export default (\{[\s\S]*\});$/.exec(code)?.[1] : code;
      if (!source) throw new Error('Unexpected coarse overlay format');
      const parts = packMeshParts(JSON.parse(source));
      if (hdOnly) {
        for (const part of Object.values(parts)) {
          if (part.data?.startsWith(MESH_COLUMNS)) permitted.add(part.data);
        }
      }
      const json = JSON.stringify(parts);
      return { code: virtual ? 'export default ' + json + ';' : json, map: null };
    },
    // C1 checks original bytes. Also reject any new encoded frame that did
    // not come from this build's filtered virtual modules.
    generateBundle(_, bundle) {
      if (!hdOnly) return;
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type === 'asset' && name.endsWith('.glb')) continue;
        const body = item.type === 'chunk' ? item.code : Buffer.from(item.source).toString('latin1');
        for (const [frame] of body.matchAll(/mc1:[A-Za-z0-9+/]{24,}={0,2}/g)) {
          if (!permitted.has(frame)) throw new Error('Unapproved compressed coarse geometry in ' + name);
        }
      }
    },
  };
}
