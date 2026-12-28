// node scripts/qa/world-frame-budget.mjs dist report.json desktop 3000 --build=oss
// --build=playtest|oss|hd-only, --target=60|40, --baseline=prior.json
// --diagnostic adds CPU pass timings and long tasks. Never use diagnostic runs
// as official scores. All runs use the same route order, samples and limits.
// A loopback URL works in place of dist. Use one GPU session at a time.
import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { cpus } from 'node:os';
import { parseArgs } from 'node:util';
import { installMeter, installFrameDiagnostics } from './world-frame-meter.mjs';
import { createInput, entryURL, measure, routes, validateEntry } from './world-frame-routes.mjs';
import { evaluateBudget, initialResources, summarizeRun } from './world-frame-metrics.mjs';

const { positionals:[host,file,mode='touch',duration='3000'],values } = parseArgs({
  allowPositionals:true,
  options:{
    build:{type:'string'},target:{type:'string',default:'60'},
    baseline:{type:'string'},diagnostic:{type:'boolean',default:false},
  },
});
const {build,diagnostic} = values, target = Number(values.target), ms = Number(duration);
assert(['touch','desktop'].includes(mode) && Number.isFinite(ms) && ms>=1000 && file && host);
assert((!build || ['oss','hd-only','playtest'].includes(build)) && [40,60].includes(target));
const touch = mode==='touch';
const viewport = touch ? {width:932,height:430} : {width:1920,height:1080};
const report = {
  schema:2,started:new Date().toISOString(),build,mode,viewport,durationMs:ms,diagnostic,
  input:touch ? 'Chrome touch emulation: drag, stick, sprint toggle, ability tap'
    : 'mouse drag, W, Shift+W, E',
  touchEmulation:touch,cpu:cpus()[0]?.model,logicalCpus:cpus().length,
  systemExclusive:false,errors:[],glErrors:[],routes:[],sprints:[],
  quantiles:['p50','p95','p99','max'],
  eligibleForRelease:false,
};
const cpuTime = () => cpus().reduce(([idle,total],{times}) =>
  [idle+times.idle,total+Object.values(times).reduce((a,b)=>a+b,0)], [0,0]);
if (values.baseline) {
  const reference = JSON.parse(await readFile(values.baseline,'utf8'));
  assert.equal(reference.mode,mode,'Baseline mode mismatch');
  assert.deepEqual(reference.viewport,viewport,'Baseline viewport mismatch');
  assert(reference.buffer?.length===3 && reference.buffer.every(Number.isFinite),'Baseline buffer missing');
  report.referenceBuffer = reference.buffer;
}

let server,browser,page,finished;
try {
  await mkdir(dirname(file),{recursive:true});
  let base = host;
  if (!/^https?:\/\//.test(host)) {
    await access(join(host,'index.html'));
    server = await preview({configFile:false,build:{outDir:host},
      preview:{host:'127.0.0.1',port:0,strictPort:true}});
    base = 'http://127.0.0.1:'+server.httpServer.address().port+'/';
  }
  const url = entryURL(base,build);
  report.url = url.href;
  browser = await chromium.launch({channel:'chrome'});
  page = await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?3:1});
  const cdp = await browser.newBrowserCDPSession();
  const {gpu} = await cdp.send('SystemInfo.getInfo');
  report.chrome = browser.version();
  report.adapter = gpu.auxAttributes.glRenderer;
  report.webgl = gpu.featureStatus.webgl;
  page.on('pageerror',e=>report.errors.push(e.message.slice(0,500)));
  page.on('console',m=>{
    if (m.type()==='error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))
      report.errors.push(m.text().slice(0,500));
  });
  const input = await createInput(page,touch);
  if (diagnostic) {
    // Playwright does not guarantee ordering between multiple init scripts.
    // Observe the renderer before compile() while keeping release runs untouched.
    await page.addInitScript({content:'('+installMeter.toString()+')({diagnostic:true});('+
      installFrameDiagnostics.toString()+')();'});
  } else await page.addInitScript(installMeter,{diagnostic});
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
    window.profileWorld?.firstFrame && !document.querySelector('.world__loading'),null,{timeout:120000});
  Object.assign(report,await page.evaluate(()=>{
    const root = document.querySelector('.world'), meter = window.profileWorld;
    const {width,height,samples} = meter.quality[0];
    return {
      entryUrl:location.href,gameMode:root.dataset.gameMode,surface:document.documentElement.dataset.surface,
      gpu:meter.gpu,glVersion:meter.version,buffer:[width,height,samples],
      coarse:matchMedia('(pointer: coarse)').matches,dpr:devicePixelRatio,
      playtest:root.dataset.playtest==='true',assetTier:root.dataset.assetTier ?? window.__worldPerf.assetTier,
      firstSubmitMs:meter.firstSubmitMs,readyMs:performance.now(),
    };
  }));
  // Without an explicit flag, observe the unmodified build, including a native
  // playtest build. Only an explicit playtest request appends an override.
  report.build ??= report.playtest ? 'playtest' : report.assetTier;
  assert(['playtest','oss','hd-only'].includes(report.build),'Unidentified build');
  report.hardware = /^WebGL 2/.test(report.glVersion) && !!report.adapter &&
    !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(report.gpu+' '+report.adapter) &&
    /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(report.gpu);
  assert(report.hardware,'Hardware WebGL2 unverified');
  assert.equal(report.coarse,touch,'Incorrect device path');
  validateEntry(report);
  const [idle,total] = cpuTime();
  const observations = [];
  for (const route of routes) observations.push(await measure(page,input,route,ms));
  const [endIdle,endTotal] = cpuTime();
  report.systemCpuBusyPct = +(100*(1-(endIdle-idle)/(endTotal-total))).toFixed(2);
  const {resources,frames} = await page.evaluate(async ready=>{
    const meter=window.profileWorld;
    const finished=meter.finishDetailed ? meter.finishDetailed(ready) : meter.finish();
    // Include requests that started before entry but finished while playing.
    const resources = performance.getEntriesByType('resource')
      .filter(r=>r.startTime<=ready && new URL(r.name).origin===location.origin)
      .map(r=>[r.name,r.decodedBodySize]);
    return {frames:await finished,resources};
  },report.readyMs);
  finished = true;
  await browser.close();
  browser = undefined;
  summarizeRun(report,frames,observations);
  report.initial = await initialResources(url,resources);
  report.gate = evaluateBudget(report,target);
  report.eligibleForRelease = !diagnostic && report.build!=='playtest' && report.gate.pass;
  console.log(mode,report.build,report.chrome,report.gpu,report.buffer,report.firstSubmitMs,
    diagnostic ? 'DIAGNOSTIC' : 'BENCHMARK');
  for (const r of [...report.routes,...report.sprints]) {
    console.log(r.name,r.fps,r.minRolling1sFps,r.minFps,r.intervalMs,r.over50,r.entryMs[3],r.entry.over50);
  }
  console.log('takeoff',report.takeoff.intervalMs,report.takeoff.over50,'initial JS gzip',report.initial.jsGzipBytes,
    'system CPU',report.systemCpuBusyPct,'gate',report.gate.pass?'PASS':'FAIL');
  if (!report.gate.pass) process.exitCode = 1;
} catch(error) {
  if (!finished && page && !page.isClosed()) {
    // Preserve samples on a failed input or loading check. Partial data can
    // never satisfy the gate or claim a complete cycle.
    report.partial = await page.evaluate(()=>window.profileWorld?.finish()).catch(()=>undefined);
  }
  report.failure = error.stack || String(error);
  report.gate = {pass:false,issues:[error.message]};
  throw error;
} finally {
  try { await browser?.close(); }
  finally {
    await server?.close();
    report.finished = new Date().toISOString();
    await writeFile(file,JSON.stringify(report,null,2)+'\n');
  }
}
