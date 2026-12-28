import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const root = pathToFileURL(resolve('scripts') + '/').href;
const self = new URL('./', import.meta.url).href;
const qa = new URL('../', import.meta.url).href;
const cpu = process.env.QA_CASE_GROUP === 'cpu';
const offline = cpu || process.env.QA_CASE_GROUP === 'build';
const entry = pathToFileURL(process.argv[1]).href;
const prepareSource = offline ? null : (await import('./no-capture.mjs')).prepareSource;
registerHooks({
  resolve(name, ctx, next) {
    if (offline && ctx.parentURL?.startsWith(root) && !ctx.parentURL.startsWith(self)) {
      if (cpu && name === 'vite') return { shortCircuit: true, url: new URL('vite-isolated.mjs', self).href };
      if (cpu && name === 'esbuild') return { shortCircuit: true, url: new URL('esbuild-assets.mjs', self).href };
      if (/^(playwright|playwright-core|puppeteer)/.test(name)) {
        throw Error('Browser dependency in CPU group: ' + name);
      }
    }
    return next(name, ctx);
  },
  load(url, ctx, next) {
    const payload = next(url, ctx);
    const helper = url.startsWith(qa) && !url.startsWith(self) && url.endsWith('.mjs');
    if (offline || url !== entry && !helper) return payload;
    const original = Buffer.from(payload.source).toString('utf8');
    const study = url === entry && process.env.QA_FIXTURE_MODE === 'study';
    const { text, captureSites, studyPages } = prepareSource(url, original, study);
    console.info('[no-capture] sites:', captureSites, 'study pages:', studyPages);
    return { ...payload, source: text };
  },
});
