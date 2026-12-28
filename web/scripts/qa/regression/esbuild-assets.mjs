// Keep Vite's ?url imports as URLs in in-memory CPU fixtures. esbuild resolves
// the real file first and exposes the query separately as OnLoadArgs.suffix.
// Importing the .js decoder itself on a browser target would pull in Node fs.
import { build as bundle } from 'esbuild';
import { statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export * from 'esbuild';

export const assetUrls = {
  name: 'qa-asset-urls',
  setup(api) {
    api.onLoad({ filter: /./, namespace: 'file' }, ({ path, suffix }) => {
      if (suffix !== '?url') return;
      if (!statSync(path).isFile()) throw Error('Cannot resolve asset URL: ' + path);
      return { loader: 'text', contents: pathToFileURL(path).href };
    });
  },
};

export function build(options) {
  if (!options?.bundle || options.write !== false) return bundle(options);
  return bundle({ ...options, plugins: [...(options.plugins || []), assetUrls] });
}
