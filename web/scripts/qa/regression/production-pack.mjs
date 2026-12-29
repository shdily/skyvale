import { resolve } from 'node:path';
import { loadEnv } from 'vite';

// Keep checks aligned with Vite's production-hd mode, including local
// per-mode overrides. An explicit CLI directory always takes precedence.
export function productionPack(root, override) {
  const path = override?.trim() ||
    loadEnv('production-hd', root, 'SKYVALE_').SKYVALE_ASSET_PACK_DIR?.trim();
  return resolve(root, path || 'private-assets/hd-pack');
}
