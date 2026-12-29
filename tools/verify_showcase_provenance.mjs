#!/usr/bin/env node
/**
 * Check the published game gallery against its Git tree, both README files,
 * rendered WebPs and, when supplied, its private local build and source PNGs.
 *   node tools/verify_showcase_provenance.mjs
 *   node tools/verify_showcase_provenance.mjs --dist <HD output> --originals <PNG folder>
 * No model paths, per-asset digests or pack metadata are published.
 */
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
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

const { values: args } = parseArgs({ options: { dist:{ type:'string' }, originals:{ type:'string' } } });
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const prov = JSON.parse(fs.readFileSync(PROV_PATH, 'utf8'));
const hash = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const expected = 24;
assert.equal(prov.version, 2);
assert.equal(prov.build, 'hd-only');
assert.equal(prov.publicEdition, 'original-models');
assert(commit.test(prov.capturedFromBaseCommit));
assert(commit.test(prov.webTreeSha));
assert(hash.test(prov.distManifestSha256));
assert(Number.isSafeInteger(prov.distFileCount) && prov.distFileCount>0);
assert(Object.keys(prov.keyBundles).length>=3 && prov.keyBundles['index.html']);
for (const [key,digest] of Object.entries(prov.keyBundles)) {
  assert(/^(index\.html|assets\/[a-zA-Z0-9_-]+\.js)$/.test(key) && hash.test(digest));
}
git('merge-base', '--is-ancestor', prov.capturedFromBaseCommit, 'HEAD');
assert.equal(prov.webTreeSha, git('rev-parse', prov.capturedFromBaseCommit + ':web'));
// The gallery's own credits were updated after photography. No other file
// under web/ may differ, including staged or untracked build inputs.
const gamePaths = ['--', 'web', ':(exclude)web/assets/CREDITS.md'];
git('diff', '--quiet', prov.capturedFromBaseCommit + '..HEAD', ...gamePaths);
git('diff', '--quiet', 'HEAD', ...gamePaths);
git('diff', '--cached', '--quiet', 'HEAD', ...gamePaths);
assert.equal(git('ls-files','--others','--exclude-standard','--','web'), '', 'Untracked Web input');
console.log('[PASS] Photographed commit matches Web game inputs (excluding gallery credits)');

function webpDimensions(buf) {
  assert.equal(buf.toString('ascii',0,4), 'RIFF');
  assert.equal(buf.readUInt32LE(4) + 8, buf.length);
  assert.equal(buf.toString('ascii',8,12), 'WEBP');
  let size, image;
  for (let i=12; i+8<=buf.length;) {
    const key = buf.toString('ascii',i,i+4);
    const bytes = buf.readUInt32LE(i+4), data = i+8;
    assert(data+bytes<=buf.length && !['ANIM','ANMF'].includes(key));
    if (key==='VP8X') {
      assert.equal(bytes,10);
      size = [1+buf.readUIntLE(data+4,3),1+buf.readUIntLE(data+7,3)];
    } else if (key==='VP8 ') {
      assert(bytes>=10 && !image && buf.readUIntBE(data+3,3)===0x9d012a);
      image = [buf.readUInt16LE(data+6)&0x3fff,buf.readUInt16LE(data+8)&0x3fff];
    } else if (key==='VP8L') {
      assert(bytes>=5 && !image && buf[data]===0x2f);
      const word = buf.readUInt32LE(data+1);
      image = [1+(word&0x3fff),1+((word>>>14)&0x3fff)];
    }
    i = data+bytes+(bytes&1);
  }
  assert(image, 'Missing WebP pixel data');
  if (size) assert.deepEqual(size,image);
  return image;
}
assert.equal(prov.captures.length, expected);
const files = [], encoded = new Set(), originals = new Set(), count = {};
for (const [i,shot] of prov.captures.entries()) {
  const { id, file, method, dimensions } = shot;
  assert(/^\d{2}-[a-z]+(?:-[a-z]+)*$/.test(id) && Number(id.slice(0,2))===i+1);
  assert.equal(file,id+'.webp');
  assert(['photo','portrait','gesture','flight','touch'].includes(method));
  count[method] = (count[method] ?? 0) + 1;
  assert(shot.hdVerified && !shot.overlay && shot.glError===0 && Number.isFinite(Date.parse(shot.capturedAt)));
  assert.equal(shot.tier,prov.build);
  assert(Number.isFinite(shot.dpr) && shot.dpr>=1);
  assert.deepEqual(dimensions, shot.viewport.map(n=>n*shot.dpr));
  assert(Array.isArray(shot.location) && shot.location.length===3 && shot.location.every(Number.isFinite));
  assert(hash.test(shot.nativeSha256) && hash.test(shot.sha256));
  const buf = fs.readFileSync(path.join(SHOWCASE_DIR,file));
  assert.equal(sha256(buf),shot.sha256,file+' checksum');
  assert.deepEqual(webpDimensions(buf),dimensions,file+' dimensions');
  assert(dimensions[0]>=1600 && dimensions[1]>=720);
  if (args.originals) {
    const png = fs.readFileSync(path.resolve(args.originals,id+'.png'));
    assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],dimensions);
    assert.equal(sha256(png),shot.nativeSha256,id+' original');
  }
  if (method==='gesture') assert(shot.trustedClick && shot.phase>0 && shot.phase<1);
  if (method==='flight') assert(shot.gliding && shot.boosting && shot.speed>20);
  if (method==='touch') assert(shot.emulatedTouch && shot.dpr>1);
  if (method==='portrait') {
    assert(['hero','pet','pair'].includes(shot.subject));
    assert([shot.eye,shot.focus].every(v=>v.length===3 && v.every(Number.isFinite)));
  }
  files.push(file);
  encoded.add(shot.sha256);
  originals.add(shot.nativeSha256);
}
assert.equal(encoded.size,expected);
assert.equal(originals.size,expected);
assert.deepEqual(count, { photo:8, portrait:11, gesture:3, flight:1, touch:1 });
assert.deepEqual(prov.captures.filter(s=>s.method==='gesture').map(s=>s.action).sort(),
  ['feed','highFive','pet']);
assert.deepEqual(prov.captures.filter(s=>s.method==='portrait').map(s=>s.subject).sort(),
  ['hero','hero','hero','hero','hero','pair','pair','pair','pet','pet','pet']);
assert.deepEqual(walkFiles(SHOWCASE_DIR),[...files,'capture-provenance.json'].sort());
const manifest=fs.readFileSync(path.resolve(SHOWCASE_DIR,'..','MANIFEST.md'),'utf8');
assert.deepEqual([...manifest.matchAll(/\]\(\.\/web\/([\w-]+\.webp)\)/g)].map(m=>m[1]), files);
assert(manifest.includes(prov.capturedFromBaseCommit));
console.log('[PASS]',expected,'distinct WebP stills, native dimensions and capture methods',count);
let first;
for (const file of ['README.md','README.zh-CN.md']) {
  const md=fs.readFileSync(path.join(REPO_ROOT,file),'utf8');
  const images = [...md.matchAll(/!\[([^\]\n]+)\]\(([^)\n]+)\)/g)].map(m=>m[2]);
  assert(!/<(?:img|picture|svg|video)[\s>]/i.test(md),file+' contains untracked embedded media');
  assert.deepEqual([...images].sort(),files.map(f=>'./docs/showcase/web/'+f).sort(),file);
  if (first) assert.deepEqual(images,first);
  first=images;
  assert(file==='README.md' ? /HD build.*open-source game.*original character/i.test(md) :
    /高清版.*开源版.*原有/.test(md),file+' lacks the edition distinction');
}
console.log('[PASS] Both README galleries match and label the two asset editions');
if (args.originals) console.log('[PASS] All original PNGs match');
if (args.dist) {
  const dist = path.resolve(args.dist);
  assert(fs.existsSync(path.join(dist,'hd-pack','pack-manifest.json')), 'An HD build is required');
  const result=computeDistManifest(dist);
  assert.equal(result.fileCount,prov.distFileCount);
  assert.equal(result.manifestSha256,prov.distManifestSha256,'Wrong HD build');
  for(const [key,digest] of Object.entries(prov.keyBundles)) {
    assert.equal(result.hashes[key],digest,'Unexpected frontend bundle');
  }
  console.log('[PASS] Built distribution and frontend bundles');
}
console.log('PROVENANCE VERIFICATION: PASS');
