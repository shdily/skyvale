// Pure helpers for the current release audit. No Vite build is started here.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function compareFiles(expected, actual) {
  const issues = [];
  for (const [name, hash] of expected) {
    if (!actual.has(name)) issues.push('Missing artifact ' + name);
    else if (actual.get(name) !== hash) issues.push('Stale artifact ' + name);
  }
  for (const name of actual.keys()) {
    if (!expected.has(name)) issues.push('Unexpected artifact ' + name);
  }
  return issues;
}

// write:false skips adventureGuard.writeBundle. Reconstruct its manifest from
// the actual Rollup chunks and compare it with the external release index.
const study = /\/(?:app\/(?:StudyRoutes|studyActions|studyProgress)\.|features\/(?:atlas|chapter|lab|pipeline|first|code|home)\/|world\/(?:learning|lessons)\/|train\/|scene3d\/scenes\/lossTerrain\/|shared\/content\/knowledge\/|i18n\/index\.ts)/;
const training = /\/node_modules\/@tensorflow\//;

export function inspectChunks(items, persisted, tier) {
  const issues = [], chunks = new Map(), entry = [];
  for (const item of items) {
    if (item.type !== 'chunk') continue;
    const name = item.fileName;
    const paths = Object.entries(item.modules).filter(([,meta]) => meta.renderedLength > 0)
      .map(([id]) => id.replaceAll('\\','/'));
    if (item.isEntry || paths.some(id => id.endsWith('/world/WorldPage.tsx'))) entry.push(name);
    const row = {
      imports: item.imports, study: paths.filter(id => study.test(id)).length,
      tf: paths.filter(id => training.test(id)).length, hash: digest(item.code),
    };
    if (chunks.has(name)) issues.push('Duplicate chunk ' + name);
    chunks.set(name, row);
    if (!isDeepStrictEqual(persisted?.chunks?.[name], row)) issues.push('Stale or missing adventure index entry ' + name);
    // The HD contract validates a file extension. Permit only that predicate,
    // never a path, URL, embedded model or unlisted download.
    const source = tier === 'hd-only' && paths.some(id => id.endsWith('/world/nodes/hdContract.ts'))
      ? item.code.replace(/\.endsWith\((["'])\.glb\1\)/g, '') : item.code;
    if (/低配降级|已自动降低画质|\u4f59\u54cd\u7fa4\u5c9b|\.glb\b|\.gltf\b|\.hdr\b|\.exr\b|\.serviceWorker\.register\(/i.test(source)) {
      issues.push('Obsolete UI, model/lighting download or unexpected worker in ' + name);
    }
  }
  for (const name of Object.keys(persisted?.chunks ?? {})) {
    if (!chunks.has(name)) issues.push('Unexpected adventure index entry ' + name);
  }
  if (!entry.length || !Array.isArray(persisted?.entry) ||
      !isDeepStrictEqual(entry.toSorted(), persisted.entry.toSorted())) issues.push('Entry graph mismatch');
  for (const item of items) {
    if (item.type !== 'chunk') continue;
    for (const name of [...item.imports, ...item.dynamicImports]) {
      if (!chunks.has(name)) issues.push('Missing chunk ' + name);
    }
  }
  const reachable = new Set(entry);
  for (const name of reachable) {
    const chunk = chunks.get(name);
    if (!chunk) continue;
    if (chunk.tf || chunk.study) issues.push('Study code in adventure import graph ' + name);
    for (const next of chunk.imports) reachable.add(next);
  }
  const all = Array.from(chunks.values());
  if (!all.some(c => c.study > 0) || !all.some(c => c.tf > 0)) issues.push('Missing study or TensorFlow positive control');
  return { issues, entries: entry, chunks: chunks.size, staticChunks: reachable.size };
}
