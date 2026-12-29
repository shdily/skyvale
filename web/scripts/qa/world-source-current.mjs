// From web/: node scripts/qa/world-source-current.mjs DIST REPORT.json oss|hd-only
// Rebuild in memory only. Keep world-source-audit.mjs for the historical layout.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parse } from 'postcss';
import ts from 'typescript';
import { build } from 'vite';
import { compareFiles, digest, inspectChunks, inspectLandmarks, isStudyInput, studyDependencies } from './regression/current-output.mjs';
import { scenePolicy } from './regression/current-policy.mjs';

const [candidate, output, tier] = process.argv.slice(2);
assert.ok(candidate && output && ['oss','hd-only'].includes(tier),
  'Usage: world-source-current.mjs DIST REPORT.json oss|hd-only');
const dist = resolve(candidate), target = resolve(output), rel = relative(dist,target);
assert.ok(rel && (isAbsolute(rel) || rel.startsWith('..'+sep)), 'Write the report outside the release');
const mode = tier === 'oss' ? 'oss' : 'production-hd';
const report = {tier,mode,candidate,counts:{},sources:[],rendered:[],dormant:[],images:[],issues:[]};
const fail = msg => report.issues.push(msg);
const key = (path,root=process.cwd()) => relative(root,path).replaceAll('\\','/');
const bytes = path => readFileSync(path);
const policy = scenePolicy();

function collect(root, source=false) {
  const files = [];
  function walk(dir) {
    for (const item of readdirSync(dir,{withFileTypes:true})) {
      const path = join(dir,item.name);
      if (source && item.isDirectory() && ['.cache','__pycache__'].includes(item.name)) continue;
      if (item.isDirectory()) walk(path);
      else if (item.isFile()) files.push(key(path));
      else fail('Unsupported filesystem entry ' + key(path));
    }
  }
  walk(root);
  return files.sort();
}

function inspectSources() {
  const python = [], html = [];
  const files = [
    'index.html','vite.config.ts','tsconfig.json','package.json','package-lock.json','../tools/ossGuard.mjs',
    ...['src','scripts','public','assets/generated'].flatMap(root => collect(root,true)),
  ];
  for (const file of files) {
    if (isStudyInput(file)) fail('Retired source or dataset ' + file);
    const ext = extname(file), payload = bytes(file);
    report.sources.push([file,digest(payload)]);
    report.counts[ext] = (report.counts[ext] ?? 0) + 1;
    if (ext === '.py') python.push(file);
    if (ext === '.html') html.push(file);
    if (!['.ts','.tsx','.js','.mjs','.css','.json'].includes(ext)) continue;
    const text = payload.toString('utf8').replace(/^\uFEFF/,'');
    try {
      if (/^<{7} |^>{7} /m.test(text)) fail(file + ' unresolved merge');
      if (ext === '.json') {
        const pkg = JSON.parse(text);
        if (file === 'package.json' || file === 'package-lock.json') {
          for (const name of studyDependencies(file,pkg)) fail('Training dependency in ' + file + ' ' + name);
        }
      }
      else if (ext === '.css') parse(text,{from:file});
      else {
        const script = ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
        for (const diagnostic of script.parseDiagnostics) fail(file + ' ' + diagnostic.messageText);
        if (file.startsWith('src/')) policy.collect(script,file);
      }
    } catch (error) { fail(file + ' ' + error.message); }
  }
  const check = spawnSync(process.env.QA_PYTHON || 'python', ['-B','-X','utf8','-c',[
    'from pathlib import Path', 'import sys,json,ast', 'from html.parser import HTMLParser',
    'py,html=json.load(sys.stdin)',
    'for f in py: ast.parse(Path(f).read_bytes(),filename=f)',
    'for f in html:',
    '    parser=HTMLParser()',
    '    parser.feed(Path(f).read_text(encoding="utf-8-sig"))',
    '    parser.close()',
  ].join('\n')],{input:JSON.stringify([python,html]),encoding:'utf8',windowsHide:true});
  if (check.status !== 0) fail(String(check.error || check.stderr));
  return files;
}

async function inspectRelease() {
  const files = inspectSources();
  const generated = new Map(), actual = new Map(), modules = new Map();
  let publicDir, resolvedTier;
  const bundle = await build({
    mode,logLevel:'error',build:{outDir:dist,write:false,emptyOutDir:false},
    plugins:[{name:'qa-current-output',configResolved(config) {
      resolvedTier = config.define?.__SKYVALE_ASSET_TIER__;
      // HD's overlay plugin can emit a filtered public tree in buildStart.
      if (config.build.copyPublicDir) publicDir = config.publicDir;
    }}],
  });
  if (resolvedTier !== JSON.stringify(tier)) fail('Unexpected build tier');
  const items = [bundle].flat().flatMap(b => b.output);
  function expect(name, data) {
    if (generated.has(name)) fail('Duplicate output ' + name);
    generated.set(name, digest(data));
  }
  for (const item of items) {
    expect(item.fileName, item.type === 'chunk' ? item.code : item.source);
    if (item.type !== 'chunk') continue;
    for (const [id,meta] of Object.entries(item.modules)) {
      if (id.startsWith('\0')) continue;
      const path = key(id.split('?')[0]);
      if (!path.startsWith('src/')) continue;
      if ((modules.get(path)?.bytes ?? -1) < meta.renderedLength) {
        modules.set(path,{bytes:meta.renderedLength,chunk:item.fileName});
      }
    }
  }
  if (publicDir) {
    for (const file of collect(publicDir)) expect(key(file,publicDir),bytes(file));
  }
  if (!generated.has('index.html')) fail('Missing entry page');
  if (generated.has('hd-pack/pack-manifest.json') !== (tier === 'hd-only')) fail('HD manifest tier mismatch');
  for (const file of collect(dist)) actual.set(key(file,dist), digest(bytes(file)));
  report.artifacts = Object.fromEntries(actual);
  report.expected = Object.fromEntries(generated);
  report.issues.push(...compareFiles(generated,actual));
  for (const name of actual.keys()) {
    if (isStudyInput(name)) fail('Retired release asset ' + name);
    if (/\.(?:webp|rgba|bin|jpe?g|svg|png)$/i.test(name)) report.images.push(name);
    if (/\.(?:glb|gltf|hdr|exr)$/i.test(name) &&
      !(tier === 'hd-only' && /^hd-pack\/.+\.glb$/i.test(name) && generated.has(name))) {
      fail('Unapproved binary asset ' + name);
    }
  }
  const sidecar = resolve(dist,'../.cache/adventure',basename(dist)+'.json');
  report.graph = inspectChunks(items, JSON.parse(bytes(sidecar).toString('utf8')), tier);
  report.issues.push(...report.graph.issues);
  report.rendered = Array.from(modules,([path,meta]) => ({path,...meta}));
  const live = new Set(report.rendered.filter(m => m.bytes > 0).map(m => m.path));
  const evidence = policy.evaluate(live);
  report.quality = evidence.quality;
  report.qualityRoots = evidence.roots;
  report.issues.push(...evidence.issues);
  report.dormant = files.filter(f => /^src\/.*\.(ts|tsx|css)$/.test(f) && !live.has(f));
  for (const file of ['src/world/render/MeadowGrowth.ts','src/world/render/contactAo.ts','src/world/render/harborWaveGlints.ts']) {
    if (live.has(file)) fail('Unexpected old renderer ' + file);
  }
  for (const file of ['src/world/render/painterly/grass.ts','src/world/render/painterly/meadowBlocks.ts',
    'src/world/nodes/LandmarkNodes.ts','src/world/nodes/ruinCraft.ts','src/world/render/stationApproach.ts',
    'src/world/graph/worldContent.ts','src/world/WorldPage.tsx','src/scene3d/manager/MobileRenderScale.ts']) {
    if (!live.has(file)) fail('Missing current renderer ' + file);
  }
  const css = [...actual.keys()].filter(f=>f.endsWith('.css')).map(f=>bytes(resolve(dist,f)).toString()).join('\n');
  for (const mark of ['--panel-amber','--amber-shell','station-console__body']) {
    if (!css.includes(mark)) fail('Missing ' + mark);
  }
  const registry = 'src/world/graph/worldContent.ts';
  const chunk = modules.get(registry)?.chunk;
  const checks = inspectLandmarks(bytes(registry).toString('utf8'),
    chunk && actual.has(chunk) ? bytes(resolve(dist,chunk)).toString('utf8') : '');
  report.issues.push(...checks.issues);
  report.landmarks = checks.landmarks;
  // Preserve the report shape expected by the runner. These are real save keys.
  report.chapters = checks.landmarks.map(row => row.chapterId);
}

try { await inspectRelease(); }
catch (error) { fail(error.message); }
report.gate = {pass:!report.issues.length,issues:report.issues};
mkdirSync(dirname(target),{recursive:true});
writeFileSync(target,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({tier,files:report.sources.length,modules:report.rendered.length,
  expected:Object.keys(report.expected ?? {}).length,actual:Object.keys(report.artifacts ?? {}).length,
  chapters:report.chapters?.length,quality:report.quality?.length,issues:report.issues.slice(0,8)}));
assert.deepEqual(report.issues,[]);
