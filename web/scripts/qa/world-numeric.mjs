// From web/: node scripts/qa/world-numeric.mjs dist ../.cache/release/numeric.json desktop
// Run separately from world-frame-budget. This diagnostic includes readbacks
// and query instrumentation, so its pass timings cannot establish frame rate.
import assert from 'node:assert/strict';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { installNumericMeter } from './world-numeric-meter.mjs';
import { evaluateNumeric, hdrDistribution, inspectActor, limits, routes, summarizeCosts }
  from './world-numeric-metrics.mjs';

const [host,file,mode='desktop'] = process.argv.slice(2);
assert(host && file && ['desktop','touch'].includes(mode),
  'Usage: node scripts/qa/world-numeric.mjs DIST_OR_LOOPBACK_URL REPORT.json desktop|touch');
const touch = mode === 'touch';
const viewport = touch ? {width:932,height:430} : {width:1920,height:1080};
const report = {
  started:new Date().toISOString(),mode,viewport,limits,errors:[],glErrors:[],routes:[],
  quantiles:['p01','p05','p50','p95','p99'],
  units:'Linear RGBA16F, Rec.709 luminance, RGB range chroma. Times in ms and distances in metres.',
  costs:'Per displayed frame. Entry is the first frame after placement. GPU time is null if unavailable or disjoint.',
};

async function measure(page,{name,weather,coords}) {
  const first = await page.evaluate(async ({weather,coords}) => {
    window.__worldSetWeather(weather,true);
    window.__worldPlacePlayer(...coords);
    const {x,y,z} = window.__worldPerf;
    const entry = await window.__numeric.sample(1);
    return {placed:[x,y,z],entry:entry.rows[0],entryTimer:entry.timer};
  },{weather,coords});
  // Let sector and outfit workers settle before measuring an idle view.
  await page.waitForTimeout(1300);
  if (name === 'flight') {
    await page.keyboard.press('e');
    await page.waitForFunction(() => window.__worldPerf.gliding,null,{timeout:5000});
    await page.waitForTimeout(800);
  }
  const sample = await page.evaluate(frames=>window.__numeric.sample(frames),limits.frames);
  const actor = await page.evaluate(inspectActor);
  const hdr = await page.evaluate(hdrDistribution);
  const {glErrors,gliding} = await page.evaluate(() =>
    ({glErrors:window.__numeric.drain(),gliding:window.__worldPerf.gliding}));
  report.glErrors = glErrors;
  const means = summarizeCosts(sample.rows);
  report.routes.push({name,coords,...first,...sample,gliding,actor,hdr,means});
  console.log(name,'Y50',hdr.luma[2].toFixed(3),'C95',hdr.chroma[3].toFixed(3),
    'player',sample.visibility.player?.passed ?? 0,'near/far/water calls',
    means.near.calls,means.far.calls,means.water.calls,'timer',sample.timer);
}

let server,browser,page;
await mkdir(dirname(file),{recursive:true});
try {
  let base = host;
  if (!/^https?:\/\//.test(host)) {
    await access(join(host,'index.html'));
    server = await preview({configFile:false,build:{outDir:host},
      preview:{host:'127.0.0.1',port:0,strictPort:true}});
    base = 'http://127.0.0.1:'+server.httpServer.address().port+'/';
  }
  const url = new URL(base);
  assert(['127.0.0.1','localhost'].includes(url.hostname) && !url.search && !url.username && !url.password,
    'Expected an unmodified loopback production build URL');
  url.hash = '/world';
  report.url = url.href;
  browser = await chromium.launch({channel:'chrome'});
  page = await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:touch ? 3 : 1});
  const cdp = await browser.newBrowserCDPSession();
  const {gpu} = await cdp.send('SystemInfo.getInfo');
  report.chrome = browser.version();
  report.adapter = gpu.auxAttributes.glRenderer;
  page.on('pageerror',e=>report.errors.push(e.message.slice(0,500)));
  page.on('console',m=>{
    if (m.type()==='error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))
      report.errors.push(m.text().slice(0,500));
  });
  await page.addInitScript(installNumericMeter);
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
    window.__numeric?.view && !document.querySelector('.world__loading'),null,{timeout:120000});
  Object.assign(report,await page.evaluate(()=>{
    const root = document.querySelector('.world');
    const {view:{rt},glVersion,gpu} = window.__numeric;
    return {glVersion,gpu,buffer:[rt.width,rt.height,rt.samples],coarse:matchMedia('(pointer: coarse)').matches,
      dpr:devicePixelRatio,playtest:root.dataset.playtest==='true',assetTier:root.dataset.assetTier};
  }));
  report.hardware = /^WebGL 2/.test(report.glVersion) && !!report.adapter &&
    !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(report.gpu+' '+report.adapter) &&
    /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(report.gpu);
  console.log(mode,report.assetTier,report.gpu,report.buffer);
  assert(report.hardware,'Hardware WebGL2 unverified');
  for (const route of routes) await measure(page,route);
  report.gate = evaluateNumeric(report);
  console.log('world numeric',report.gate.pass ? 'PASS' : 'FAIL',report.gate.issues);
  if (!report.gate.pass) process.exitCode = 1;
} catch (error) {
  report.failure = error.stack || String(error);
  report.gate = {pass:false,issues:[error.message]};
  if (page && !page.isClosed()) {
    const errors = await page.evaluate(()=>window.__numeric?.drain()).catch(()=>null);
    if (errors) report.glErrors = errors;
  }
  throw error;
} finally {
  try { await browser?.close(); }
  finally {
    try { await server?.close(); }
    finally {
      report.finished = new Date().toISOString();
      await writeFile(file,JSON.stringify(report,null,2)+'\n');
    }
  }
}
