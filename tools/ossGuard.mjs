import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, lstatSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const privatePath = /(?:^|\/)(?:private-assets|hd-pack|model|docs\/modeling-guide|__MACOSX)(?:\/|$)/i;
const privateFile = /(?:^|\/)(?:required-entities\.json|pack-manifest\.json|(?:hd[-_])?(?:model[-_])?mapping\.json|tripo_convert_[^/]*|[^/]*\.(?:glb|gltf|vrm|blend))$/i;

export function privateName(path) {
  return privatePath.test(path) || privateFile.test(path);
}

export function privateContent(bytes) {
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'glTF' && bytes.readUInt32LE(4) === 2) return true;
  if ([123, 91, 32, 10, 9, 13, 239].includes(bytes[0])) {
    // Recognise a copied manifest or source mapping even after renaming.
    const head = bytes.toString('utf8', 0, 16384);
    if (/"entityIds"\s*:\s*\[/.test(head) && /"version"\s*:/.test(head)) return true;
    if (/"entityId"\s*:\s*"/.test(head) &&
        /"(?:lod0|source|referenceDir)"\s*:/.test(head) && /"(?:lod1|gameId|rig)"\s*:/.test(head)) return true;
  }
  return false;
}

/** Do not follow links in an input that Vite copies wholesale. */
export function* filesIn(root, dir = root) {
  if (!existsSync(dir)) return;
  if (lstatSync(dir).isSymbolicLink()) throw new Error('Refusing linked asset directory ' + dir);
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isSymbolicLink()) throw new Error('Refusing linked asset ' + path);
    if (item.isDirectory()) yield* filesIn(root, path);
    else if (item.isFile()) yield { path, name: relative(root, path).replaceAll('\\', '/') };
  }
}

/** Index sizes first. Only a size match needs the private file's digest. */
export function privateFingerprints(directories) {
  const hash = data => createHash('sha256').update(data).digest('hex');
  const sizes = new Map();
  const digests = new Map();
  for (const dir of new Set(directories)) {
    for (const { path, name } of filesIn(dir)) {
      if (!/\.(?:webp|png|ktx2?|jpe?g|avif|tiff?|tga|bmp|glb|gltf|blend|json)$/i.test(name)) continue;
      const size = statSync(path).size;
      if (!size) continue;
      if (!sizes.has(size)) sizes.set(size, []);
      sizes.get(size).push(path);
    }
  }
  return bytes => {
    const length = bytes.length;
    if (!sizes.has(length)) return false;
    if (!digests.has(length)) {
      digests.set(length, new Set(sizes.get(length).map(path => hash(readFileSync(path)))));
    }
    return digests.get(length).has(hash(bytes));
  };
}

/** Vite may inline small images. Check decoded data as well as standalone assets. */
export function hasPrivateData(bytes, isPrivate) {
  if (privateContent(bytes) || isPrivate?.(bytes)) return true;
  if (!bytes.includes('base64,')) return false;
  const embedded = /data:(?:image|model|application)\/[\w.+-]+;base64,([a-zA-Z0-9+/]+=*)/g;
  for (const match of bytes.toString('latin1').matchAll(embedded)) {
    const blob = Buffer.from(match[1], 'base64');
    if (privateContent(blob) || isPrivate?.(blob)) return true;
  }
  return false;
}

export function assertPublicClean(root, isPrivate) {
  for (const { path, name } of filesIn(root)) {
    if (privateName(name) || hasPrivateData(readFileSync(path), isPrivate)) {
      throw new Error('Private asset in public directory: ' + name);
    }
  }
}
