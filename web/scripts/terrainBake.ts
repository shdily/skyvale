import { packTerrain, unpackTerrain } from '../src/world/render/terrainPacket';
import { GROVE_BYTES } from '../src/world/render/terrainAtlas';
import { build } from 'esbuild';
import { relative, resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Bake elevation, pigments and deterministic grove placement masks. The mesh, normals, coast mask and all collisions
 * are constructed by the game. A changed sampler or map produces a new URL. */
export function terrainBake(): Plugin {
  let root: string;
  return {
    name: 'procedural-continent',
    apply: 'build',
    configResolved(config) { root = config.root; },
    // The inline boot script has selected the surface before this head tag.
    // Reuse that decision for the default adventure entry, direct world links
    // and study-mode root visits. No second storage read or route parser.
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        if (context.path !== '/index.html' || !context.bundle) return;
        const asset = Object.keys(context.bundle).find(p => /(^|\/)continent-height-[\w-]+\.bin$/.test(p));
        if (!asset) return;
        return [{
          tag: 'script', injectTo: 'head',
          children: `if(document.documentElement.dataset.surface==='game'){
            const atlas=document.createElement('link');
            atlas.rel='preload';atlas.as='fetch';atlas.crossOrigin='anonymous';
            atlas.href=${JSON.stringify('./'+asset)};
            document.head.appendChild(atlas);
          }`,
        }];
      },
    },
    async load(id) {
      if (relative(root,id).replaceAll('\\','/') !== 'src/world/render/terrainAtlasUrl.ts') return;
      const result = await build({
        absWorkingDir: root,
        stdin: {
          contents: 'export { bakeTerrainAtlas } from "./src/world/render/macroTerrain"',
          resolveDir: root,
        },
        define: { 'import.meta.env.DEV': 'false' },
        format: 'esm', platform: 'node', bundle: true, write: false, metafile: true,
      });
      for (const file of Object.keys(result.metafile.inputs)) {
        if (file !== '<stdin>') this.addWatchFile(resolve(root,file));
      }
      const entry = 'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64');
      const { bakeTerrainAtlas } = await import(entry);
      const original: Uint8Array = bakeTerrainAtlas();
      const source = packTerrain(original, GROVE_BYTES);
      const roundTrip = unpackTerrain(source.buffer, GROVE_BYTES);
      if (!roundTrip || !Buffer.from(original).equals(Buffer.from(roundTrip))) {
        throw Error('Lossless terrain round trip failed');
      }
      const ref = this.emitFile({type:'asset',name:'continent-height.bin',source});
      return `export const terrainAtlasUrl = import.meta.ROLLUP_FILE_URL_${ref};`;
    },
  };
}
