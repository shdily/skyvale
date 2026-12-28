// The old CPU fixtures use only ssrLoadModule. Vite 6 otherwise writes its
// bundled config into node_modules/.vite-temp, including through junctions.
import { createServer as original } from 'vite';
import { resolve } from 'node:path';
export * from 'vite';
export function createServer(options) {
  if (!options?.server?.middlewareMode || options.appType !== 'custom') {
    throw Error('The isolated Vite loader is only for middleware SSR tests.');
  }
  return original({
    resolve: { alias: { '@': resolve('src') } },
    ...options,
    configFile: false,
    cacheDir: resolve(process.env.QA_CASE_DIR, '.vite'),
    server: { ...options.server, ws: false },
  });
}
