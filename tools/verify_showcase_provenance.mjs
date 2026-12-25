#!/usr/bin/env node
/**
 * Skyvale Showcase Provenance Verifier (MIT License, Copyright (c) 2026 The Skyvale Contributors).
 *
 * Verifies:
 *   1. Git tree & commit closure:
 *      - `git rev-parse HEAD:web` equals `webTreeSha` in `docs/showcase/web/capture-provenance.json`
 *      - `capturedFromBaseCommit` is an ancestor of `HEAD`
 *      - `git diff <capturedFromBaseCommit>..HEAD -- web` is empty
 *   2. Image integrity:
 *      - All 6 region PNGs in `docs/showcase/web/` exist, have unique `regionId`s, match recorded
 *        2560x1440 dimensions, and match their exact SHA-256 digests.
 *   3. Optional built `dist` manifest verification (`--dist <path>`):
 *      - Recomputes `distManifestSha256` using the exact documented formula:
 *          sorted POSIX relative paths -> "<sha256>  <relpath>\n" -> SHA-256(UTF-8)
 *      - Checks `distFileCount`, `keyBundles`, and `distManifestSha256`.
 *
 * Usage:
 *   node tools/verify_showcase_provenance.mjs
 *   node tools/verify_showcase_provenance.mjs --dist web/dist
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SHOWCASE_DIR = path.join(REPO_ROOT, 'docs', 'showcase', 'web');
const PROV_PATH = path.join(SHOWCASE_DIR, 'capture-provenance.json');

function git(...args) {
  return execFileSync('git', ['-C', REPO_ROOT, ...args], { encoding: 'utf8' }).trim();
}

function walkFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, base));
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

function computeDistManifest(distDir) {
  const files = walkFiles(distDir);
  const lines = [];
  const hashes = {};
  for (const rel of files) {
    const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(distDir, rel))).digest('hex');
    lines.push(`${h}  ${rel}`);
    hashes[rel] = h;
  }
  const manifestSha256 = crypto.createHash('sha256').update(lines.join('\n') + '\n', 'utf8').digest('hex');
  return { fileCount: files.length, manifestSha256, hashes };
}

const args = process.argv.slice(2);
const distIdx = args.indexOf('--dist');
const distArg = distIdx >= 0 ? args[distIdx + 1] : null;

const prov = JSON.parse(fs.readFileSync(PROV_PATH, 'utf8'));
let failures = 0;

function check(cond, msg) {
  if (cond) console.log(`  [PASS] ${msg}`);
  else {
    failures++;
    console.error(`  [FAIL] ${msg}`);
  }
}

console.log('=== 1. Git Commit & Web Tree Closure ===');
const head = git('rev-parse', 'HEAD');
const headWebTree = git('rev-parse', 'HEAD:web');
check(headWebTree === prov.webTreeSha, `HEAD:web (${headWebTree}) === webTreeSha (${prov.webTreeSha})`);

let isAncestor = false;
try {
  execFileSync('git', ['-C', REPO_ROOT, 'merge-base', '--is-ancestor', prov.capturedFromBaseCommit, 'HEAD']);
  isAncestor = true;
} catch {
  isAncestor = false;
}
check(isAncestor, `capturedFromBaseCommit (${prov.capturedFromBaseCommit.slice(0, 12)}) is ancestor of HEAD (${head.slice(0, 12)})`);

const webDiff = git('diff', `${prov.capturedFromBaseCommit}..HEAD`, '--', 'web');
check(webDiff === '', 'git diff <capturedFromBaseCommit>..HEAD -- web is empty');

console.log('=== 2. Showcase Image Integrity & Region Uniqueness ===');
const seenRegions = new Set();
for (const cap of prov.captures) {
  const full = path.join(SHOWCASE_DIR, cap.file);
  const exists = fs.existsSync(full);
  check(exists, `${cap.file} exists (${cap.regionId})`);
  if (!exists) continue;
  const buf = fs.readFileSync(full);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const dims = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  check(sha === cap.sha256, `${cap.file} SHA-256 matches (${sha.slice(0, 12)})`);
  check(dims[0] === cap.dimensions[0] && dims[1] === cap.dimensions[1], `${cap.file} dimensions ${dims.join('x')}`);
  check(!seenRegions.has(cap.regionId), `unique regionId: ${cap.regionId}`);
  seenRegions.add(cap.regionId);
}

if (distArg) {
  console.log(`=== 3. Built dist Manifest Verification (${distArg}) ===`);
  const distDir = path.resolve(distArg);
  const res = computeDistManifest(distDir);
  check(res.fileCount === prov.distFileCount, `distFileCount (${res.fileCount}) === ${prov.distFileCount}`);
  check(res.manifestSha256 === prov.distManifestSha256, `distManifestSha256 (${res.manifestSha256.slice(0, 16)}...) matches`);
  for (const [bundle, expectedSha] of Object.entries(prov.keyBundles || {})) {
    check(res.hashes[bundle] === expectedSha, `key bundle ${bundle} matches`);
  }
}

console.log(failures === 0 ? 'PROVENANCE VERIFICATION: PASS' : `PROVENANCE VERIFICATION: FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
