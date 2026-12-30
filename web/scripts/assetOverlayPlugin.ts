import { existsSync, readFileSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { loadEnv, normalizePath, type Plugin } from 'vite';
import { assertPublicClean, filesIn, hasPrivateData, privateFingerprints, privateName } from '../../tools/ossGuard.mjs';
import { HD_MANIFEST_NAME } from '../src/world/nodes/hdContract';
import type { AssetTier } from '../src/world/nodes/assetRegistry';
import { coarseExclusions, filterCoarseMesh, removedCoarsePayloads } from './coarseAssets';
import { PACK_PATH, readHdPack, sha256 } from './hdPack';

function externalManifest(base: string) {
  const url = new URL(base, 'https://skyvale.invalid/');
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash ||
      base.startsWith('//') || base.includes('\\')) throw new Error('Invalid VITE_HD_ASSET_BASE_URL');
  return base.replace(/\/+$/, '') + '/' + HD_MANIFEST_NAME;
}

function selectTier(mode: string, requested: string, hasExternal: boolean, auto: boolean): AssetTier {
  if (requested && !['oss', 'overlay', 'hd-only'].includes(requested)) throw new Error('Invalid VITE_ASSET_TIER');
  const required = mode === 'production-hd' ? 'hd-only' : mode === 'overlay' ? 'overlay'
    : mode === 'playtest' || mode === 'oss' ? 'oss' : '';
  if (requested && required && requested !== required) throw new Error('VITE_ASSET_TIER conflicts with mode ' + mode);
  if (required) return required;
  if (requested) return requested as AssetTier;
  return hasExternal || auto ? 'overlay' : 'oss';
}

/** Use compiled constants instead of a mandatory virtual registry import so CPU-only SSR/QA stays portable. */
export function assetOverlayPlugin(): Plugin {
  let tier: AssetTier = 'oss';
  let pack: Awaited<ReturnType<typeof readHdPack>> | undefined;
  let remote = '';
  let directory = '';
  let publicDir = '';
  let building = false;
  let filterPublic = false;
  let excluded = coarseExclusions(new Set());
  const previewDigests = new Set<string>();
  const previewSizes = new Set<number>();
  const removedPreview = (name: string, bytes: Buffer) =>
    excluded.previews.has(name) || (previewSizes.has(bytes.length) && previewDigests.has(sha256(bytes)));
  let isPrivate: ReturnType<typeof privateFingerprints>;
  const virtual = new Map<string, string>();
  const stripped = new Set<string>();
  return {
    name: 'skyvale-asset-overlay',
    enforce: 'pre',
    // Preview serves the completed distribution. It must not discover or validate a local dev pack.
    apply(_config, env) { return !env.isPreview; },
    async config(config, { mode, command }) {
      const root = resolve(config.root ?? '.');
      const env = loadEnv(mode, resolve(root, config.envDir ?? '.'), ['SKYVALE_', 'STRICT_', 'VITE_']);
      const explicit = env.SKYVALE_ASSET_PACK_DIR?.trim();
      directory = resolve(root, explicit || 'private-assets/hd-pack');
      remote = env.VITE_HD_ASSET_BASE_URL?.trim() || '';
      tier = selectTier(mode, env.VITE_ASSET_TIER || '', !!(explicit || remote),
        command === 'serve' && existsSync(resolve(directory, HD_MANIFEST_NAME)));
      if (tier === 'oss') remote = '';
      const strict = env.STRICT_ALL_ORGANIC_HD === '1';
      const local = tier === 'hd-only' || (tier === 'overlay' && (!remote || !!explicit));
      if (strict && !local) throw new Error('STRICT_ALL_ORGANIC_HD requires a validated local HD pack');
      pack = local ? await readHdPack(directory, tier === 'hd-only', strict) : undefined;
      excluded = coarseExclusions(tier === 'hd-only' && pack ? pack.covered : new Set());
      filterPublic = command === 'build' && excluded.previews.size > 0 && config.build?.copyPublicDir !== false;
      const manifest = tier === 'oss' ? '' : remote ? externalManifest(remote) : './' + PACK_PATH + HD_MANIFEST_NAME;
      return {
        // Vite's default publicDir copy bypasses module hooks and tree-shaking.
        // Emit allowed files explicitly. Never modify the source directory.
        ...(filterPublic ? { build: { copyPublicDir: false } } : {}),
        define: {
          __SKYVALE_ASSET_TIER__: JSON.stringify(tier),
          __SKYVALE_HD_MANIFEST__: JSON.stringify(manifest),
          __SKYVALE_HD_DIGEST__: JSON.stringify(pack?.digest ?? ''),
        },
        server: { fs: { deny: [
          '.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private-assets/**', '**/model/**',
          '**/docs/modeling-guide/**', '**/hd-pack/**', '**/tripo_convert_*.glb', normalizePath(directory) + '/**',
        ] } },
      };
    },
    configResolved(config) {
      building = config.command === 'build';
      publicDir = config.publicDir;
      const folders = ['../model', '../docs/modeling-guide', 'private-assets'].map(path => resolve(config.root, path));
      if (directory !== resolve(config.root, 'private-assets/hd-pack')) folders.push(directory);
      isPrivate = privateFingerprints(folders);
      if (publicDir) assertPublicClean(publicDir, isPrivate);
    },
    configureServer(server) {
      // The allowlist contains only the exact byte snapshots checked above, not the source directory.
      server.middlewares.use((request, response, next) => {
        let path: string;
        try {
          path = decodeURIComponent((request.url ?? '').split('?')[0]).replace(/^\/+/, '').replaceAll('\\', '/');
        } catch {
          response.writeHead(400).end();
          return;
        }
        const file = !remote && pack?.files.get(path);
        if (file) {
          response.setHeader('Content-Type', path.endsWith('.glb') ? 'model/gltf-binary' : 'application/json');
          response.setHeader('Content-Length', file.length);
          response.setHeader('Cache-Control', 'no-store');
          response.end(request.method === 'HEAD' ? undefined : file);
        } else if (privateName(path) || excluded.previews.has(path)) {
          response.writeHead(404).end();
        } else next();
      });
    },
    buildStart() {
      if (publicDir) assertPublicClean(publicDir, isPrivate);
      previewSizes.clear();
      previewDigests.clear();
      if (building && publicDir && filterPublic) {
        for (const { path, name } of filesIn(publicDir)) {
          this.addWatchFile(path);
          const source = readFileSync(path);
          if (excluded.previews.has(name)) {
            previewSizes.add(source.length);
            previewDigests.add(sha256(source));
          } else this.emitFile({ type: 'asset', fileName: name, source });
        }
      }
      if (building && pack && !remote) {
        for (const [fileName, source] of pack.files) this.emitFile({ type: 'asset', fileName, source });
      }
    },
    async resolveId(source, importer) {
      const [file, query = ''] = source.split('?');
      const module = basename(file, '.ts');
      const replacement = excluded.modules.get(module);
      if (replacement && (file === './' + module || file === './' + module + '.ts')) {
        const id = '\0skyvale:stripped:' + module;
        const signature = replacement === 'default' ? 'default function' : 'function ' + replacement;
        virtual.set(id, 'export ' + signature + '(){throw new Error("Missing required HD actor")}');
        return id;
      }
      if (!file.endsWith('.mesh.json') || (tier !== 'hd-only' && !query.includes('style='))) return;
      const params = new URLSearchParams(query);
      if ([...params.keys()].some(key => !['style', 'import', 'v', 't'].includes(key))) {
        throw new Error('Unsupported coarse asset import: ' + source);
      }
      const resolved = await this.resolve(file, importer, { skipSelf: true });
      if (!resolved || !isAbsolute(resolved.id)) throw new Error('Missing coarse asset: ' + file);
      const name = basename(resolved.id, '.mesh.json');
      const style = params.get('style');
      const id = '\0skyvale:coarse:' + normalizePath(resolved.id).slice(0, -10) + ':' + (style ?? '');
      if (!virtual.has(id)) {
        this.addWatchFile(resolved.id);
        const mesh = JSON.parse(readFileSync(resolved.id, 'utf8'));
        const covered = tier === 'hd-only' && pack ? pack.covered : new Set<string>();
        const kept = filterCoarseMesh(name, mesh, style, covered);
        if (tier === 'hd-only') {
          const all = style === null ? kept : filterCoarseMesh(name, mesh, null, covered);
          for (const bytes of removedCoarsePayloads(mesh, all)) stripped.add(bytes);
        }
        virtual.set(id, 'export default ' + JSON.stringify(kept) + ';');
      }
      return id;
    },
    load(id) {
      const source = virtual.get(id);
      if (source !== undefined) return source;
      const path = normalizePath(id.split('?')[0]);
      if (!isAbsolute(path) || path.includes('/node_modules/')) return;
      if (privateName(path) || path.startsWith(normalizePath(directory) + '/') ||
          (path.endsWith('.json') && !path.endsWith('.mesh.json') && existsSync(path) &&
            hasPrivateData(readFileSync(path), isPrivate))) {
        throw new Error('Direct import of private assets is forbidden: ' + basename(path));
      }
      // Vite emits Worker URLs while transforming modules, before unreachable
      // imports are removed. Do not run the HD decoders through that pass on OSS.
      if (building && tier === 'oss') {
        if (path.endsWith('/src/world/nodes/hdPool.ts'))
          return 'export class HdPool { constructor(){throw new Error("HD assets unavailable in OSS")} }';
        if (path.endsWith('/src/world/nodes/lanDigest.ts'))
          return 'export function localDigest(){throw new Error("HD assets unavailable in OSS")}';
      }
    },
    generateBundle(_, bundle) {
      for (const [name, entry] of Object.entries(bundle)) {
        if (tier === 'hd-only' && entry.type === 'chunk' &&
            Object.keys(entry.modules).some(id => excluded.modules.has(basename(id.split('?')[0], '.ts')))) {
          throw new Error('Covered coarse assembly module in ' + name);
        }
        const expected = !remote && pack?.files.get(name);
        if (expected) {
          if (entry.type !== 'asset' || !Buffer.from(entry.source).equals(expected)) {
            throw new Error('Validated HD asset changed before emission: ' + name);
          }
          continue;
        }
        if (privateName(name)) throw new Error('Unexpected private asset in bundle: ' + name);
        if (hasPrivateData(Buffer.from(entry.type === 'chunk' ? entry.code : entry.source), isPrivate)) {
          throw new Error('Embedded private asset in bundle: ' + name);
        }
        if (tier !== 'hd-only') continue;
        if (name.endsWith('.mesh.json')) throw new Error('Unfiltered coarse mesh in ' + name);
        if (entry.type === 'asset' && removedPreview(name, Buffer.from(entry.source))) {
          throw new Error('Covered traveller preview in ' + name);
        }
        const source = entry.type === 'chunk' ? entry.code : Buffer.from(entry.source).toString('latin1');
        for (const marker of excluded.markers) {
          if (source.includes(marker)) throw new Error('Covered coarse assembly remains in ' + name);
        }
        for (const bytes of stripped) {
          if (source.includes(bytes)) throw new Error('Covered coarse payload remains in ' + name);
        }
      }
    },
    writeBundle(output) {
      if (!output.dir) return;
      const expected = !remote && pack ? pack.files : new Map<string, Buffer>();
      let count = 0;
      for (const { path, name } of filesIn(output.dir)) {
        const bytes = readFileSync(path);
        const source = expected.get(name);
        if (source) {
          if (!source.equals(bytes)) throw new Error('HD output changed: ' + name);
          count++;
          continue;
        }
        if (privateName(name) || hasPrivateData(bytes, isPrivate)) throw new Error('Unexpected private output: ' + name);
        if (tier !== 'hd-only') continue;
        if (name.endsWith('.mesh.json')) throw new Error('Unfiltered coarse mesh in ' + name);
        if (removedPreview(name, bytes)) throw new Error('Covered traveller preview in ' + name);
        for (const marker of excluded.markers) {
          if (bytes.includes(marker)) throw new Error('Covered coarse assembly remains in ' + name);
        }
        for (const payload of stripped) {
          if (bytes.includes(payload)) throw new Error('Covered coarse payload remains in ' + name);
        }
      }
      if (count !== expected.size) throw new Error('Incomplete HD output');
    },
  };
}
