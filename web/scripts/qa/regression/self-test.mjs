// CPU-only. Parse real QA sources, never invoke a browser or test application.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { manifest } from './manifest.mjs';
import { prepareSource } from './no-capture.mjs';
import { auditManifest, inputKeys } from './preflight.mjs';
import { classify, runChild, saddleEvidence } from './execute.mjs';
import { compareFiles, digest, inspectChunks, inspectLandmarks, isStudyInput, studyDependencies } from './current-output.mjs';
import { scenePolicy } from './current-policy.mjs';
import './live-evidence.test.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
process.chdir(process.argv[2] ? resolve(root, process.argv[2]) : root);
const audit = auditManifest();
assert.equal(audit.registered - audit.missing.length, audit.files - audit.unknown.length);
const incomplete = audit.missing.length || audit.unknown.length;
if (incomplete) console.error('BLOCKED incomplete inventory', audit);
const byId = id => manifest.find(j => j.id === id);
assert.deepEqual(byId('hd-only-gate').args, ['--cpu-only']);
assert.equal(byId('hd-only-gate.full').group, 'build');
assert.equal(byId('world-source-audit').group, 'build');
assert.equal(byId('world-source-audit').story,'legacy');
assert.deepEqual(byId('world-source-current').args,['$dist','$report','oss']);
assert.deepEqual(byId('world-source-current.hd').args,['$hd-dist','$report','hd-only']);
assert.equal(manifest.filter(j=>j.file.endsWith('/field-journey.mjs')).length,4);
assert.deepEqual(byId('twin-city-campaign').args,['$url','$dir']);
assert.deepEqual(byId('twin-city-campaign.self-test').args,['--self-test']);
assert.deepEqual(byId('adventure-campaign').args,['--url','$url','--route','full','--json','$report','--states','$dir']);
assert.equal(byId('adventure-campaign.fixture').story,'adventure-fixture');
assert.equal(byId('adventure-campaign.self-test').group,'cpu');
assert.equal(byId('preload-upload').group, 'cpu');
assert.equal(byId('flutter-cpu').group, 'cpu');
assert.deepEqual(byId('district-cache').nodeArgs,['--experimental-transform-types']);
assert.equal(byId('world-frame-matrix').group,'support');
assert.equal(byId('world-frame-matrix').file,'scripts/world-frame-matrix.mjs');
assert.equal(byId('sky-passages').group, 'cpu');
assert.equal(byId('treasureQa').file, 'scripts/treasureQa.mjs');
assert.deepEqual(byId('qa-mirror-horizon').args, ['--world']);
assert.equal(byId('world-assembly').group, 'render');
assert.equal(byId('world-assembly.anchors').group, 'cpu');
assert.deepEqual(byId('world-assembly.anchors').args, ['--check']);
assert.ok(['pipeline-warmup','flight-dynamics','companion-progression','street-crowd','weather-clock-cpu','verify-contracts']
  .every(id => byId(id).group === 'cpu'));
assert.equal(byId('district-render-budget').group, 'support');
assert.deepEqual(byId('qa-reflection-window').nodeArgs, ['--experimental-transform-types']);
assert.equal(byId('tide-construction').git.length, 5);
assert.ok(byId('tide-construction').git.every(item => item.startsWith('1a0d49e:src/world/render/')));
assert.deepEqual(byId('harbor-planks').git, ['feb1442:src/world/render/harborTimber.ts']);
for (const [name,kind] of [['harbor-planks','harbor'],['tide-construction','tide']]) {
  const job = byId(name+'.current');
  assert.equal(byId(name).story,'legacy');
  assert.equal(job.published,kind);
  assert.equal(job.group,'cpu');
  assert.deepEqual(job.args,['$report','--current']);
}
assert.equal(byId('tide-construction.head').group,'support');
assert.equal(byId('world-pass-profile.test').group,'cpu');
assert.equal(byId('world-pass-profile').group,'support');
assert.equal(byId('world-pass-profile-meter').group,'support');
assert.equal(byId('duel-partners').group,'cpu');
assert.deepEqual(byId('duel-partners').args,['--json','$report']);
assert.equal(byId('hd-saddle').group,'hd');
assert.deepEqual(byId('hd-saddle').args,['--pack','$pack']);
assert.deepEqual(byId('hd-saddle').nodeArgs,['--single-threaded']);
const gait = {pass:true,frames:746,scenarios:Array(24).fill('schema'),lods:[1,2],stance:1,swing:1,
  overlapFrames:1,minSwingM:0,minSwingSkinM:0,peakContactM:0,peakSlipM:0,peakSeatM:0,peakProxyM:0,
  peakSkinM:0,peakSkinSlipM:0,peakStepM:0,peakDismountM:.00099};
assert.equal(saddleEvidence(gait),true);
for (const partial of [{pass:false},{frames:0},{scenarios:[]},{lods:[1]},{peakContactM:.001},
  {minSwingM:-.00001},{peakSkinM:undefined},{peakStepM:NaN},{peakDismountM:.001}]) {
  assert.equal(saddleEvidence({...gait,...partial}),false);
}
assert.equal(byId('names').group, 'cpu');
assert.deepEqual(byId('names.save').args, ['--save']);
assert.equal(byId('names.save').group, 'browser');
for (const job of manifest.filter(j => j.file.endsWith('/world-frame-budget.mjs'))) {
  assert.equal(job.group, 'performance');
  assert.ok(job.timeout >= 180 && !job.args.includes('--diagnostic'));
  assert.ok(job.args.includes('$baseline-' + job.args[2]));
  assert.equal(job.args[4], job.args[0] === '$hd-dist' ? '--build=hd-only' : '--build=oss');
}
assert.equal(manifest.filter(j => j.file.endsWith('/world-frame-budget.mjs')).length, 4);
assert.throws(() => inputKeys({url:'https://example.invalid/'}), /loopback/);
assert.throws(() => inputKeys({url:'http://127.0.0.1/', 'previous-url':'http://127.0.0.1/'}), /separate/);
assert.equal(inputKeys({url:'http://127.0.0.1:4173/'})['play-url'], 'http://127.0.0.1:4173/?playtest=1');
const plain = 'await page.screenshot({path:name}); assert.equal(score, 17);';
const transformed = prepareSource('fixture.mjs', plain);
assert.equal(transformed.captureSites, 1);
assert.ok(!transformed.text.includes('screenshot(') && transformed.text.includes('assert.equal(score, 17)'));
for (const unsupported of [
  'const bytes = await page.screenshot({path:name});',
  'const shot=()=>page.screenshot({path:name});const result=await shot();',
  'await page.screenshot();',
  'const payload = canvas.toDataURL();',
  'await cdp.send("Page.startScreencast");',
  'await cdp.send("Page.captureScreenshot");',
  'await browser.newContext({recordVideo:{dir:"x"}});',
  'const save = page.screenshot.bind(page); await save();',
  'const { screenshot: save } = page;',
  'await page["screen"+"shot"]();',
  'const snapshot = "screenshot"; await page[snapshot]();',
  'const save = canvas.toBlob;',
  'await cdp.send("Page."+"captureScreenshot");',
  'await browser.newContext({recordVideo});',
  'await context.tracing?.start({screenshots:true});',
  'new MediaRecorder(video);',
]) assert.throws(() => prepareSource('fixture.mjs', unsupported), /Capture result|media operation/);
let fixtures = 0, skipped = 0;
const assertions = src => (src.match(/\bassert(?:[.(]|\s*\()/g) || []).length;
for (const job of manifest) {
  assert.ok(![job.group,job.story,job.mode].includes('study'), job.id);
  if (job.variantOf || ['support', 'cpu', 'build', 'material'].includes(job.group) || job.file.endsWith('.py') || audit.missing.includes(job.file)) continue;
  const src = readFileSync(job.internal ? resolve(root, job.file) : job.file, 'utf8');
  const { text, captureSites } = prepareSource(job.file, src);
  const parsed = ts.createSourceFile(job.file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.deepEqual(parsed.parseDiagnostics, [], job.id);
  assert.equal(assertions(src), assertions(text), job.id);
  assert.ok(!text.includes('.screenshot('), job.id);
  fixtures++;
  skipped += captureSites;
}
const scratch = join(root, 'scripts/qa/regression/.cache');
mkdirSync(scratch, { recursive: true });
const dir = mkdtempSync(join(scratch, 'harness-'));
const signal = new AbortController().signal;
const check = { args:['$report'] };
const success = { exitCode: 0 };
const checkResult = () => classify(check, success, dir, signal)[0];
assert.equal(checkResult(), 'Fail', 'missing evidence');
const report = join(dir, 'report.json');
writeFileSync(report, '{"errors":["intentional"]}');
assert.equal(checkResult(), 'Fail', 'error report');
writeFileSync(report, '{"passed":false}');
assert.equal(checkResult(), 'Fail', 'explicit failure');
writeFileSync(report, '{"passed":true}');
assert.equal(checkResult(), 'Pass');
for (const id of ['harbor-planks.current','tide-construction.current','duel-partners','adventure-campaign']) {
  assert.equal(classify(byId(id),success,dir,signal)[0],'Fail',id+' rejects incomplete evidence');
}
const fullRun = byId('adventure-campaign');
writeFileSync(report, JSON.stringify({ok:true,route:'full',campaignComplete:true,persisted:true,bossWins:['a','b','c']}));
assert.equal(classify(fullRun,success,dir,signal)[0],'Fail','incomplete browser checkpoints');
const state = {cookies:[],origins:[{indexedDB:[{name:'echo-isles',stores:[{name:'saveSlots',records:[
  {value:{key:'main',envelope:{payload:{game:{}}}}}]}]}]}]};
for(const file of ['before-final-boss.json','after-ending.json'])writeFileSync(join(dir,file),JSON.stringify(state));
assert.equal(classify(fullRun,success,dir,signal)[0],'Pass');
writeFileSync(join(dir,'before-final-boss.json'), JSON.stringify({...state,cookies:[{}]}));
assert.equal(classify(fullRun,success,dir,signal)[0],'Fail','unrelated browser state');
const files = new Map([['index.html',digest('index')]]);
assert.deepEqual(compareFiles(files,files),[]);
assert.equal(compareFiles(files,new Map()).length,1);
assert.equal(compareFiles(new Map(),files).length,1);
assert.equal(compareFiles(files,new Map([['index.html',digest('stale')]])).length,1);
const example = [
  ['app.js','/src/world/WorldPage.tsx'], ['land.js','/src/world/graph/worldContent.ts'],
  ['route.js','/src/world/render/stationApproach.ts'],
].map(([fileName,path],i)=>({type:'chunk',fileName,code:fileName,modules:{[path]:{renderedLength:1}},
  isEntry:!i,imports:i?[]:['land.js'],dynamicImports:i?[]:['route.js']}));
const index = {entry:['app.js'],chunks:Object.fromEntries(example.map(item=>[item.fileName,
  {imports:item.imports,study:0,tf:0,hash:digest(item.code)}]))};
for (const tier of ['oss','hd-only']) {
  const graph = inspectChunks(example,index,tier);
  assert.deepEqual(graph.issues,[]);
  assert.deepEqual([graph.staticChunks,graph.study,graph.tf],[2,0,0]);
}
for (const patch of [{code:'stale'},{imports:['route.js']},{dynamicImports:['lost.js']}]) {
  const changed = [{...example[0],...patch}, ...example.slice(1)];
  assert.ok(inspectChunks(changed,index,'oss').issues.length);
}
// Lazy and unreferenced chunks must fail even when the sidecar matches.
for (const [path,field] of [
  ['/src/world/learning/example.ts','study'],['/src/world/theater/instruments/1.1.json','study'],
  ['C:\\main\\src\\features\\chapter\\Example.tsx','study'],['/shared/content/courses/1.1.json','study'],
  ['/node_modules/@tensorflow/tfjs-core/dist/index.js','tf'],
]) {
  for (const lazy of [true,false]) {
    const chunks = structuredClone(example), sidecar = structuredClone(index);
    if (!lazy) chunks[0].dynamicImports = [];
    chunks[2].modules = {[path]:{renderedLength:1}};
    sidecar.chunks['route.js'][field] = 1;
    const graph = inspectChunks(chunks,sidecar,'oss');
    assert.equal(graph[field],1);
    assert.ok(graph.issues.some(e => e.includes('Study or TensorFlow module in route.js')));
  }
}
assert.ok(isStudyInput('public/datasets/mnist-lite.json'));
assert.ok(inspectChunks([...example,{type:'asset',fileName:'datasets/mnist-lite.json'}],index,'oss').issues.length);
assert.deepEqual(studyDependencies('package.json',{dependencies:{three:'1',alias:'npm:@tensorflow/tfjs@4'}}),['npm:@tensorflow/tfjs@4']);
assert.equal(studyDependencies('package-lock.json',{packages:{'node_modules/@tensorflow/tfjs':{}}}).length,1);
const stationRows = [5,7,9].flatMap((count,s) => Array.from({length:count},(_,i)=>({
  chapterId:(s+1)+'.'+(i+1),stationName:'site-'+s+'-'+i,kind:'dome',position:[i,0,-s],
})));
const roster = rows => 'const RUINS='+JSON.stringify(rows)+';';
const good = roster(stationRows);
const stationTest = inspectLandmarks(good,good);
assert.deepEqual(stationTest.issues,[]);
assert.equal(stationTest.landmarks.length,21);
for (const rows of [
  stationRows.slice(1), [...stationRows,...stationRows], stationRows.toReversed(),
  ...[{chapterId:'3.5'},{position:[90,0,1]},{position:[1,0,0]},{kind:'tower'},{stationName:'relabelled'}]
    .map(patch => [{...stationRows[0],...patch},...stationRows.slice(1)]),
]) assert.ok(inspectLandmarks(good,roster(rows)).issues.length);
assert.ok(inspectLandmarks(good,JSON.stringify(good)).issues.length);
assert.ok(inspectLandmarks(good,good+good).issues.length);
const policy = origin => {
  const test = scenePolicy(), name = 'src/world/WorldPage.tsx';
  const src = 'const compact = '+origin+'; class Stage { constructor(compact:boolean){} } new Stage(compact);';
  test.collect(ts.createSourceFile(name,src,ts.ScriptTarget.Latest,true),name);
  return test.evaluate(new Set([name])).quality[0].profile;
};
assert.equal(policy('handheldSurface()'),'device');
for (const source of ['true','lowCapacity','fps < 60','softwareRendering']) assert.equal(policy(source),'unknown');
const journey = byId('field-journey.hd.touch');
const sample = {tier:'hd-only',mode:'touch',stages:Array.from({length:17},()=>({pass:true})),
  sessions:[1,2].map(()=>({tier:'hd-only',mode:'adventure',playtest:false})), gate:{pass:true,issues:[]}};
for (const patch of [{mode:'desktop'},{tier:'oss'},{stages:[]},{sessions:[]},{errors:['error']},null]) {
  writeFileSync(report,JSON.stringify({...sample,...patch}));
  assert.equal(classify(journey,success,dir,signal)[0],patch?'Fail':'Pass');
}
for (const file of ['hd-live', 'world-numeric']) {
  const gated = { ...check, file: 'scripts/qa/' + file + '.mjs' };
  const coverage = {distinctTextureUploads:3,textureFormats:{'image/webp → RGBA':3}};
  for (const [value, expected] of [
    [{}, 'Fail'], [{ gate: { pass: false } }, 'Fail'],
    [{ gate: { pass: true }, probeErrors: ['error'] }, 'Fail'],
    [{ gate: { pass: true, issues: ['bad'] } }, 'Fail'],
    [{ gate: { pass: true, issues: [] } }, file==='hd-live'?'Fail':'Pass'],
    [{ gate: { pass: true, issues: [], coverage } }, 'Pass'],
  ]) {
    writeFileSync(report, JSON.stringify(value));
    assert.equal(classify(gated, success, dir, signal)[0], expected, file);
  }
}
const frameJob = byId('world-frame-budget');
const frame = {
  mode: 'desktop', build: 'oss', durationMs: 3000, diagnostic: false,
  eligibleForRelease: true, gate: { pass: true, issues: [] },
};
for (const override of [
  { diagnostic: true }, { eligibleForRelease: false }, { build: 'playtest' },
  { mode: 'touch' }, { durationMs: 1000 }, { gate: { pass: false } }, null,
]) {
  writeFileSync(report, JSON.stringify({ ...frame, ...override }));
  assert.equal(classify(frameJob, success, dir, signal)[0], override ? 'Fail' : 'Pass');
}
assert.equal(classify(check, {exitCode:1}, dir, signal)[0], 'Fail');
assert.equal(classify(check, {launchError:'missing'}, dir, signal)[0], 'Blocked');
assert.equal(classify(check, {timedOut:true}, dir, signal)[0], 'Fail');
const log = join(dir, 'run.log');
const nonzero = await runChild(process.execPath, ['--single-threaded','--v8-pool-size=1','-e', 'console.log("intentional exit");process.exitCode=7'], log, process.env, 30, signal);
assert.equal(nonzero.exitCode, 7);
assert.ok(existsSync(log) && readFileSync(log, 'utf8').includes('intentional exit'));
console.log(incomplete ? 'BLOCKED' : 'PASS', JSON.stringify({files:audit.files, cases:manifest.length, fixtures, captureSites:skipped}));
if (incomplete) process.exitCode = 2;
