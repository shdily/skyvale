import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const run = (...args) => execFileSync('git', args, { cwd:root, encoding:'utf8' }).trim();
if (resolve(run('rev-parse','--show-toplevel')) !== resolve(root)) throw Error('Unexpected Git checkout');
const previous = spawnSync('git', ['config','--get','core.hooksPath'], {cwd:root,encoding:'utf8'});
if (previous.status !== 0 && previous.status !== 1) throw Error('Cannot inspect Git hook configuration');
if (previous.status === 0 && previous.stdout.trim() !== 'tools/hooks') {
  throw Error('Existing hooksPath preserved. Chain tools/hooks/pre-commit from the existing pre-commit hook.');
}
if (previous.status === 1) {
  const hooks = run('rev-parse','--git-path','hooks');
  const { readdirSync } = await import('node:fs');
  const path = resolve(root, hooks);
  if (existsSync(path) && readdirSync(path).some(file => !file.endsWith('.sample'))) {
    throw Error('Custom Git hooks preserved. Chain tools/hooks/pre-commit from the existing pre-commit hook.');
  }
}
chmodSync(resolve(root,'tools/hooks/pre-commit'), 0o755);
if (previous.status === 1) run('config','--local','core.hooksPath','tools/hooks');
console.log('Skyvale pre-commit audit installed for this checkout.');
