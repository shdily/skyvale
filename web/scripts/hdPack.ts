import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { HD_MANIFEST_NAME, assertHdManifest, isHdEntityId } from '../src/world/nodes/hdContract';
import { assertHdGlb } from '../src/world/nodes/hdValidation';
import { organicGaps } from './coarseAssets';

export const REQUIRED_NAME = 'required-entities.json';
export const PACK_PATH = 'hd-pack/';
export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function readPackFile(root: string, file: string): Buffer {
  const full = realpathSync(resolve(root, file));
  const rel = relative(root, full);
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error('HD path escapes pack: ' + file);
  return readFileSync(full);
}

function requireCoverage(root: string, declared: Set<string>) {
  const data = JSON.parse(readPackFile(root, REQUIRED_NAME).toString('utf8'));
  const ids: unknown = data?.entityIds;
  if (data?.version !== 1 || !Array.isArray(ids) || !ids.every(isHdEntityId) ||
      ids.length !== declared.size || new Set(ids).size !== ids.length || ids.some(id => !declared.has(id))) {
    throw new Error('HD manifest does not match private ' + REQUIRED_NAME);
  }
}

/** Snapshot only validated public payloads. Keep reports, references and the required set outside dist. */
export async function readHdPack(directory: string, production: boolean, strict: boolean) {
  const root = realpathSync(directory);
  const raw = readPackFile(root, HD_MANIFEST_NAME);
  const manifest: unknown = JSON.parse(raw.toString('utf8'));
  assertHdManifest(manifest);
  const covered = new Set(manifest.models.map(m => m.entityId));
  if (production) requireCoverage(root, covered);
  const gaps = organicGaps(covered);
  console.info('[HD] models=' + covered.size + ' organicGaps=' + gaps.length);
  if (strict && gaps.length) throw new Error('[HD] Uncovered organic IDs: ' + gaps.join(', '));
  const files = new Map<string, Buffer>([[PACK_PATH + HD_MANIFEST_NAME, raw]]);
  const paths = new Set<string>();
  for (const model of manifest.models) {
    for (const lod of ['lod0', 'lod1'] as const) {
      const file = model[lod];
      const key = PACK_PATH + file.url;
      const normalized = key.normalize('NFC').toLowerCase();
      if (paths.has(normalized) && !files.has(key)) throw new Error('HD path collision: ' + file.url);
      const bytes = files.get(key) ?? readPackFile(root, file.url);
      if (bytes.length !== file.bytes) throw new Error('HD size mismatch: ' + file.url);
      if (sha256(bytes) !== file.sha256) throw new Error('HD SHA-256 mismatch: ' + file.url);
      try {
        await assertHdGlb(bytes, model, true);
      } catch (error) {
        throw new Error('HD validation failed for ' + model.entityId + '/' + lod + ': ' + String(error), { cause: error });
      }
      files.set(key, bytes);
      paths.add(normalized);
    }
  }
  return { digest: sha256(raw), files, covered, gaps };
}
