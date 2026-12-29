import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

// Audit every emitted chunk, including optional chunks outside the initial graph.
const study = /\/(?:app\/(?:StudyRoutes|studyActions|studyProgress|ModeChoice)\.|features\/|world\/(?:learning|lessons|theater)\/|train\/|scene3d\/scenes\/lossTerrain\/|shared\/content\/|i18n\/index\.ts)/;
const tf = /\/node_modules\/@tensorflow\//;
export function adventureGuard(): Plugin {
  return {
    name: 'skyvale-adventure-guard',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      if (!dir || !bundle['index.html']) return;
      const chunks: Record<string, { imports: string[], study: number, tf: number, hash: string }> = {};
      const entry: string[] = [];
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue;
        const modules = Object.entries(item.modules)
          .filter(([, m]) => m.renderedLength > 0).map(([id]) => id.replaceAll('\\', '/'));
        if (item.isEntry || modules.some(id => /\/world\/WorldPage\.tsx$/.test(id))) entry.push(item.fileName);
        chunks[item.fileName] = {
          imports: item.imports,
          study: modules.filter(id => study.test(id)).length,
          tf: modules.filter(id => tf.test(id)).length,
          hash: createHash('sha256').update(item.code).digest('hex'),
        };
      }
      for (const [id, chunk] of Object.entries(chunks)) {
        if (chunk.study || chunk.tf) this.error('Unexpected study code in game build: ' + id);
      }
      // Keep the QA index out of the published application and private pack.
      const cache = resolve(dir, '../.cache/adventure');
      mkdirSync(cache, { recursive: true });
      writeFileSync(resolve(cache, basename(dir) + '.json'), JSON.stringify({ entry, chunks }, null, 2));
    },
  };
}
