#!/usr/bin/env node
/** Verify the Git index (including staged blobs), working files, public/ and the OSS build. */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { filesIn, hasPrivateData, privateFingerprints, privateName } from './ossGuard.mjs';

const { values: args } = parseArgs({ options: {
  repo: { type: 'string' }, dist: { type: 'string' },
  'tracked-only': { type: 'boolean' }, 'require-dist': { type: 'boolean' },
} });
const root = resolve(args.repo ?? fileURLToPath(new URL('..', import.meta.url)));
const web = join(root, 'web');
const dist = resolve(root, args.dist || 'web/dist');
function git(argv, input) {
  return execFileSync('git', ['-C', root, ...argv], { input, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
}

function verifyIgnoreRules() {
  const probes = [
    'model/check.glb', 'docs/modeling-guide/check.png', 'web/private-assets/hd-pack/pack-manifest.json',
    'web/public/hd-pack/check.glb', 'tripo_convert_check.glb',
  ];
  const result = git(['check-ignore', '--no-index', '-z', '--stdin'], probes.join('\0') + '\0');
  const covered = new Set(result.toString().split('\0'));
  for (const path of probes) if (!covered.has(path)) throw new Error('Missing ignore rule: ' + path);
}

function verify() {
  if (relative(root, git(['rev-parse', '--show-toplevel']).toString().trim())) {
    throw new Error('Expected the repository root, use --repo to specify it');
  }
  if (args['tracked-only'] && (args['require-dist'] || args.dist)) throw new Error('Conflicting dist audit options');
  verifyIgnoreRules();
  const folders = [join(root, 'model'), join(root, 'docs/modeling-guide'), join(web, 'private-assets')];
  if (process.env.SKYVALE_ASSET_PACK_DIR) folders.push(resolve(web, process.env.SKYVALE_ASSET_PACK_DIR));
  const isPrivate = privateFingerprints(folders);
  const leaks = new Map();
  function audit(name, bytes, tracked = false) {
    // Godot has independent checked-in game assets. Still compare all of their digests.
    const gameAsset = tracked && /^godot\/assets\/models\/[^/]+\.glb$/i.test(name) &&
      !/\/tripo_convert_/i.test(name);
    if (gameAsset ? isPrivate(bytes) : privateName(name) || hasPrivateData(bytes, isPrivate)) {
      leaks.set(name, bytes.length);
    }
  }

  const files = git(['ls-files', '-s', '-z']).toString().split('\0').filter(Boolean);
  const staged = new Map();
  for (const entry of files) {
    const tab = entry.indexOf('\t');
    const [mode, oid] = entry.slice(0, tab).split(' ');
    const name = entry.slice(tab + 1);
    if (mode === '160000') continue;
    if (!staged.has(oid)) staged.set(oid, []);
    staged.get(oid).push(name);
    const path = join(root, name);
    if (existsSync(path) && lstatSync(path).isFile()) audit(name, readFileSync(path), true);
  }

  // Check the actual index, even when the working tree was changed after git add.
  const ids = [...staged.keys()];
  for (let i = 0; i < ids.length; i += 64) {
    const batch = ids.slice(i, i + 64);
    const output = git(['cat-file', '--batch'], batch.join('\n') + '\n');
    let offset = 0;
    for (const id of batch) {
      const end = output.indexOf(10, offset);
      const [actual, type, length] = output.toString('ascii', offset, end).split(' ');
      if (actual !== id || type !== 'blob' || !Number.isSafeInteger(+length)) throw new Error('Invalid Git blob ' + id);
      const bytes = output.subarray(end + 1, end + 1 + Number(length));
      for (const name of staged.get(id)) audit(name, bytes, true);
      offset = end + 2 + Number(length);
    }
  }

  let publicFiles = 0, outputFiles = 0;
  for (const { path, name } of filesIn(join(web, 'public'))) {
    audit('web/public/' + name, readFileSync(path));
    publicFiles++;
  }
  if (!args['tracked-only']) {
    for (const { path, name } of filesIn(dist)) {
      audit('dist/' + name, readFileSync(path));
      outputFiles++;
    }
    if ((args['require-dist'] || args.dist) && !outputFiles) throw new Error('Missing OSS build: ' + dist);
  }
  const bytes = [...leaks.values()].reduce((a, b) => a + b, 0);
  console.log('[verify_oss_clean] tracked=' + files.length + ' public=' + publicFiles +
    ' dist=' + (outputFiles || 'not-scanned') + ' privateFiles=' + leaks.size + ' privateBytes=' + bytes);
  if (leaks.size) throw new Error('Private assets found: ' + [...leaks.keys()].join(', '));
}
try {
  verify();
} catch (error) {
  console.error('[verify_oss_clean] FAIL ' + error.message);
  process.exitCode = 1;
}
