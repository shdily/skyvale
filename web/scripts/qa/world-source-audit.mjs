// Compare the candidate with a clean in-memory build of the current source.
// Pass the candidate directory and a report path outside it. No server is required.
import { build } from 'vite';
import { relative, resolve, extname } from 'node:path';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { parse } from 'postcss';
import { spawnSync } from 'node:child_process';

const [candidate, output, mode = 'playtest'] = process.argv.slice(2);
assert.ok(candidate && output && ['playtest','production'].includes(mode),
  'node scripts/qa/world-source-audit.mjs DIST OUT.json [playtest|production]');
const root = process.cwd();
const key = file => relative(root,file).replaceAll('\\','/');
const bytes = p => readFileSync(p);
const digest = data => createHash('sha256').update(data).digest('hex');
const collect = path => readdirSync(path,{recursive:true,withFileTypes:true})
  .filter(f=>f.isFile()).map(f=>key(resolve(f.parentPath,f.name))).sort();
const report = {mode, candidate, counts:{}, sources:[], rendered:[], dormant:[], images:[], issues:[]};
const fail = message => report.issues.push(message);
const files = ['index.html','pelican-ride.html','vite.config.ts','tsconfig.json','package.json','package-lock.json',
  ...['src','scripts','content','public'].flatMap(collect)];
const python = [];
const html = [];
// Check the code that reaches the renderer. Merely finding "lowSpec" in a
// helper says nothing about which branch a phone will actually take.
const flags = new Set(['compact','lowSpec','softwareRendering','lowCapacity']);
const constructors = new Map();
const uses = [];
const updates = new Set(['ridgeWaterfalls','roads','gates','commons','heroLandmarks',
  'grandLandmarks','sanctuaryPortals','arenas','groves']);
function collectScenePolicy(script, file) {
  function visit(node, owner) {
    if (ts.isClassDeclaration(node) && node.name) {
      const ctor = node.members.find(ts.isConstructorDeclaration);
      const params = ctor?.parameters.flatMap((p,i) => flags.has(p.name.getText(script))
        ? [{ index:i, name:p.name.getText(script), fallback:p.initializer?.kind }] : []);
      if (params?.length) constructors.set(node.name.text, params);
    }
    if (ts.isClassDeclaration(node)) {
      ts.forEachChild(node, child=>visit(child, ts.isConstructorDeclaration(child) ? node.name?.text : undefined));
      return;
    }
    if (ts.isNewExpression(node) || ts.isCallExpression(node)) {
      const name = node.expression.getText(script);
      const update = /^world\.(\w+)\.update$/.exec(name);
      const fixed = name === 'GrandWorldLandmarks.bridgeLamp' ? 0 :
        update && updates.has(update[1]) ? (['commons','heroLandmarks'].includes(update[1]) ? 1 : 2) : -1;
      if (fixed >= 0 || ts.isNewExpression(node)) {
        const line = script.getLineAndCharacterOfPosition(node.getStart(script)).line+1;
        const args = node.arguments?.map(arg=>ts.isIdentifier(arg) ? arg.text : arg.kind) ?? [];
        uses.push({ file, line, name, fixed, args, owner });
      }
    }
    ts.forEachChild(node,child=>visit(child, ts.isFunctionLike(child) ? undefined : owner));
  }
  visit(script);
}
for(const file of files) {
  const ext=extname(file);
  const payload=bytes(file);
  report.sources.push([file,digest(payload)]);
  report.counts[ext]=(report.counts[ext]??0)+1;
  if(ext==='.py')python.push(file);
  if(ext==='.html')html.push(file);
  if(!['.ts','.tsx','.js','.mjs','.css','.json'].includes(ext))continue;
  const text=payload.toString('utf8').replace(/^\uFEFF/,'');
  try {
    if(/^<{7} |^>{7} /m.test(text))fail(file+' unresolved merge');
    if(ext==='.json') JSON.parse(text);
    else if(ext==='.css')parse(text,{from:file});
    else {
      const script=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,false);
      for(const diagnostic of script.parseDiagnostics)fail(file+' '+diagnostic.messageText);
      if (file.startsWith('src/')) collectScenePolicy(script,file);
    }
  } catch(e) { fail(file+' '+e.message); }
}
const scan = spawnSync('python',['-c',`from pathlib import Path
import sys,json,ast
from html.parser import HTMLParser
py,html=json.load(sys.stdin)
for f in py: ast.parse(Path(f).read_bytes(),filename=f)
for f in html:
    p=HTMLParser()
    p.feed(Path(f).read_text(encoding="utf-8-sig"))
    p.close()`],{input:JSON.stringify([python,html]),encoding:'utf8'});
if(scan.status!==0)fail(String(scan.error||scan.stderr));
const bundle = await build({mode,logLevel:'error',build:{write:false,outDir:candidate}});
const result = Array.isArray(bundle)?bundle:[bundle];
const materialized = new Map();
const modules = new Map();
for (const item of result.flatMap(b=>b.output)) {
  const data=item.type==='chunk'?item.code:item.source;
  materialized.set(item.fileName,digest(data));
  if (item.type!=='chunk')continue;
  for(const [id,meta] of Object.entries(item.modules)){
    if(id.startsWith('\0'))continue;
    const path=key(id.split('?')[0]);
    if(path.startsWith('src/'))modules.set(path,{bytes:meta.renderedLength,chunk:item.fileName});
  }
  for(const target of item.imports.concat(item.dynamicImports)) {
    if(!result.some(r=>r.output.some(out=>out.fileName===target)))fail('Missing chunk '+target);
  }
  if(/低配降级|已自动降低画质|\u4f59\u54cd\u7fa4\u5c9b|\.glb\b|\.gltf\b|\.hdr\b|\.exr\b|\.serviceWorker\.register\(/i.test(data))
    fail('Obsolete UI, model/lighting download or unexpected worker in '+item.fileName);
}
for(const file of collect('public')) materialized.set(file.slice(7),digest(bytes(file)));
const actual = new Map(collect(candidate).map(f=>[relative(candidate,f).replaceAll('\\','/'),digest(bytes(f))]));
report.artifacts = Object.fromEntries(actual);
for(const [path,hash] of materialized) if(hash!==actual.get(path))fail('Stale or missing '+path);
for(const path of actual.keys()){
  if(!materialized.has(path))fail('Unexpected output '+path);
  if(/\.(?:webp|rgba|bin|jpe?g|svg|png)$/.test(path))report.images.push(path);
}
for (const [path,meta] of modules)report.rendered.push({path,...meta});
report.quality = [];
const active = uses.filter(u=>modules.get(u.file)?.bytes);
// NPCs, companions and bridge lights forward their constructor argument.
// Follow it back to every live caller. Unknown expressions fail closed.
function fullQuality(call, param, seen = new Set()) {
  const arg = call.args[param.index] ?? param.fallback;
  if (arg === ts.SyntaxKind.FalseKeyword) return true;
  const forwarded = constructors.get(call.owner)?.find(p=>p.name===arg);
  if (!forwarded || seen.has(call)) return false;
  const callers = active.filter(u=>u.name===call.owner);
  return callers.length>0 && callers.every(u=>fullQuality(u,forwarded,new Set(seen).add(call)));
}
for (const call of active) {
  const {file,line,name,fixed} = call;
  const params = fixed < 0 ? constructors.get(name) : [{index:fixed,name:'simplify'}];
  for (const p of params ?? []) {
    const full = fullQuality(call,p);
    report.quality.push({file,line,name,flag:p.name,full});
    if (!full) fail(file+':'+line+' recheck quality flag '+name+'.'+p.name);
  }
}
for (const name of ['SanctuaryStage','WeatherSystem','MacroContinentTerrain','PineAndCrystalGroves',
    'GorgeRockRims','GorgeWater','GrandWorldLandmarks','AdventureCommons','SanctuaryPortals',
    ...Array.from(updates,key=>'world.'+key+'.update')]) {
  if (!report.quality.some(q=>q.name===name)) fail('Missing scene policy evidence for '+name);
}
report.dormant=files.filter(f=>/^src\/.*\.(ts|tsx|css)$/.test(f)&&!modules.has(f));
for(const file of ['src/world/render/MeadowGrowth.ts','src/world/render/contactAo.ts','src/world/render/harborWaveGlints.ts'])
  if(modules.get(file)?.bytes)fail('Unexpected old renderer '+file);
for(const file of ['src/world/render/painterly/grass.ts','src/world/render/painterly/meadowBlocks.ts',
  'src/world/theater/LessonRoom.ts','src/world/WorldPage.tsx','src/scene3d/manager/MobileRenderScale.ts'])
  if(!modules.get(file)?.bytes)fail('Missing current renderer '+file);
const css=[...actual.keys()].filter(f=>f.endsWith('.css')).map(f=>bytes(resolve(candidate,f)).toString()).join('\n');
for (const mark of ['--panel-amber','--amber-shell','station-console__body'])if(!css.includes(mark))fail('Missing '+mark);
report.chapters=[...modules.keys()].filter(f=>/instruments\/\d\.\d\.json$/.test(f)).length;
if(report.chapters!==21)fail('Missing teaching chapter');
writeFileSync(output,JSON.stringify(report,null,2));
console.log(JSON.stringify({files:files.length,counts:report.counts,modules:modules.size,artifacts:actual.size,
  chapters:report.chapters,quality:report.quality.length,issues:report.issues.slice(0,8)}));
assert.deepEqual(report.issues,[]);
