import type { HdModel } from './hdContract';

export type AssetTier = 'oss' | 'overlay' | 'hd-only';
export const ASSET_TIER: AssetTier =
  typeof __SKYVALE_ASSET_TIER__ === 'undefined' ? 'oss' : __SKYVALE_ASSET_TIER__;

const catalog = new Map<string, HdModel>();
let ready = ASSET_TIER === 'oss';
let pending: Promise<void> | undefined;
let manifestUrl = '';
let models: readonly HdModel[] = Object.freeze([]);

/** Initialise before constructing any actor. A rejected pack stays rejected for this page. */
export function initAssetRegistry(): Promise<void> {
  if (ready) return Promise.resolve();
  return pending ??= loadManifest();
}

async function readVerified(url: string, digest: string, size?: number, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { credentials: 'same-origin', redirect: 'error', signal });
  if (!response.ok) throw new Error('HD asset HTTP ' + response.status + ' at ' + url);
  let data = await response.arrayBuffer();
  if (size !== undefined && data.byteLength !== size) throw new Error('HD asset size mismatch at ' + url);
  if (digest) {
    let hash: Uint8Array;
    if (globalThis.crypto?.subtle) hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    else {
      const { localDigest } = await import('./lanDigest');
      ({hash, bytes:data} = await localDigest(response,data,signal));
    }
    if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== digest) {
      throw new Error('HD asset SHA-256 mismatch at ' + url);
    }
  }
  return data;
}

async function loadManifest(): Promise<void> {
  const contract: typeof import('./hdContract') = await import('./hdContract');
  const digest = __SKYVALE_HD_DIGEST__;
  if (ASSET_TIER === 'hd-only' && !digest) throw new Error('Missing production HD manifest digest');
  manifestUrl = new URL(__SKYVALE_HD_MANIFEST__, document.baseURI).href;
  const bytes = await readVerified(manifestUrl, digest);
  const manifest: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  contract.assertHdManifest(manifest);
  for (const item of manifest.models) {
    for (const value of [item.lod0, item.lod1, item.bones, item.sockets, item.clips]) Object.freeze(value);
    catalog.set(item.entityId, Object.freeze(item));
  }
  models = Object.freeze(manifest.models);
  ready = true;
}

export function getHdModels(): readonly HdModel[] {
  if (!ready) throw new Error('Await initAssetRegistry() before resolving HD models');
  return models;
}

/** Undefined means the *validated* pack does not claim this entity. Loading errors always propagate. */
export function getHdModel(entityId: string): HdModel | undefined {
  if (!ready) throw new Error('Await initAssetRegistry() before resolving ' + entityId);
  return catalog.get(entityId);
}

/** GLBs are self-contained. Untrusted external resources cannot escape digest verification. */
export async function fetchHdModel(model: HdModel, lod: 'lod0' | 'lod1', signal?: AbortSignal): Promise<ArrayBuffer> {
  if (getHdModel(model.entityId) !== model) throw new Error('Unregistered HD model ' + model.entityId);
  const [{ resolveHdAssetUrl }, { assertHdGlb }] = await Promise.all([
    import('./hdContract'), import('./hdValidation'),
  ]);
  const file = model[lod];
  const buffer = await readVerified(resolveHdAssetUrl(file.url, manifestUrl), file.sha256, file.bytes, signal);
  signal?.throwIfAborted();
  await assertHdGlb(new Uint8Array(buffer), model);
  return buffer;
}
