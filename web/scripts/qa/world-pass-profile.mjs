// Run separately from the release benchmark. No screenshots or pixel readbacks.
// node scripts/qa/world-pass-profile.mjs dist ../.cache/passes.json desktop --frames=90
// Optional --route=rain-bridge,sprint-grass --duration=3000 uses existing input routes.
import assert from 'node:assert/strict';
import { access,mkdir,writeFile } from 'node:fs/promises';
import { dirname,join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { installPassProfiler } from './world-pass-profile-meter.mjs';
import { createInput,entryURL,measure,routes,validateEntry } from './world-frame-routes.mjs';

const groups=['shadow','mirror','earlyZ','main','bloom','tone','post','other'];
const round=n=>Math.round(n*1000)/1000;
function stats(values) {
  const a=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(!a.length)return {n:0,mean:null,p50:null,p95:null,max:null};
  return {n:a.length,mean:round(a.reduce((n,x)=>n+x,0)/a.length),
    p50:a[Math.ceil(a.length*.50)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};
}

function aggregate(row,detail=false) {
  const parts={};
  for(const seg of row.segments) {
    const key=detail ? seg.tag : seg.tag.split('.')[0];
    const part=parts[key] ??= {cpuMs:0,gpuMs:0,calls:0,triangles:0};
    part.cpuMs=round(part.cpuMs+seg.cpuMs);
    part.gpuMs=seg.status==='gpu' && Number.isFinite(seg.gpuMs) && part.gpuMs!==null ?
      round(part.gpuMs+seg.gpuMs) : null;
    part.calls+=seg.calls;
    part.triangles+=seg.triangles;
  }
  return parts;
}

function totals(row) {
  const parts=aggregate(row);
  const values=Object.values(parts);
  const gpuMs=values.length && values.every(p=>p.gpuMs!==null) ?
    round(values.reduce((sum,p)=>sum+p.gpuMs,0)) : null;
  const {frame,tick,phase,start,at,intervalMs,callbackWaitMs,preRenderMs,cpuSubmitMs,unassignedCpuMs}=row;
  return {frame,tick,phase,start,at,intervalMs,callbackWaitMs,preRenderMs,cpuSubmitMs,
    unassignedCpuMs,gpuMs,parts};
}
function breakdown(items,keys) {
  const result={};
  for(const key of keys) {
    const seen=items.map(row=>row.parts[key]).filter(Boolean);
    result[key]={activeFrames:seen.length,cpuMs:stats(seen.map(p=>p.cpuMs)),
      gpuMs:stats(seen.map(p=>p.gpuMs)),calls:stats(seen.map(p=>p.calls)),
      triangles:stats(seen.map(p=>p.triangles))};
  }
  return result;
}
function windowStats(items) {
  const worst=k=>items.reduce((peak,row)=>Number.isFinite(row[k]) &&
    (!peak || row[k]>peak[k]) ? row : peak,null);
  const parts=breakdown(items,groups);
  const completed=items.filter(row=>row.gpuMs!==null);
  const total=completed.reduce((n,row)=>n+row.gpuMs,0);
  for (const [key,value] of Object.entries(parts)) {
    const sum=completed.reduce((n,row)=>n+(row.parts[key]?.gpuMs ?? 0),0);
    value.gpuSharePct=total ? round(100*sum/total) : null;
    value.meanGpuPerCompleteFrameMs=completed.length ? round(sum/completed.length) : null;
  }
  return {frames:items.length,completeGpuFrames:completed.length,
    intervalMs:stats(items.map(r=>r.intervalMs)),cpuMs:stats(items.map(r=>r.cpuSubmitMs)),
    gpuMs:stats(items.map(r=>r.gpuMs)),unassignedCpuMs:stats(items.map(r=>r.unassignedCpuMs)),
    over50:{interval:items.filter(r=>r.intervalMs>50).length,cpu:items.filter(r=>r.cpuSubmitMs>50).length,
      gpu:items.filter(r=>r.gpuMs>50).length},
    peakFrames:{cpu:worst('cpuSubmitMs')?.frame,gpu:worst('gpuMs')?.frame,interval:worst('intervalMs')?.frame},
    parts};
}

export function summarizePasses(data) {
  const items=data.rows.map(totals);
  const detailed=data.rows.map(row=>({parts:aggregate(row,true)}));
  const prep=data.preparation.map(row=>({parts:aggregate(row,true)}));
  const byPhase={};
  const status={};
  for(const row of [...data.preparation,...data.rows]) for(const part of row.segments)
    status[part.status]=(status[part.status] ?? 0)+1;
  for(const phase of new Set(items.map(i=>i.phase)))
    byPhase[phase]=windowStats(items.filter(i=>i.phase===phase));
  const subgroups=a=>breakdown(a,new Set(a.flatMap(t=>Object.keys(t.parts))));
  const peaks=items.filter(row=>row.frame<=2 || row.intervalMs>50 || row.cpuSubmitMs>50 || row.gpuMs>50);
  return {
    units:'CPU submit and per-pass elapsed GPU time in ms. CPU and GPU overlap. Never add the two.',
    accounting:'The GPU sum is the sum of disjoint-in-time segments. A missing segment invalidates that frame total. '+
      'Per-pass percentiles use active frames. Shares and per-complete-frame means use only intact GPU totals. '+
      'CPU includes JS and driver calls. GL costs are nested inside pass times. Unassigned CPU includes timer switches.',
    limits:['GPU elapsed includes driver and queue effects, not proof of shader-only execution or CPU waiting.',
      'No fence, swap-chain or presentation timestamp. Callback gaps are not assigned to the GPU.',
      'Mirror is identified by the live water uniform. Early Z uses the active opaque-depth proxy set.',
      'Shadow work starts at the map bind. Earlier scene traversal belongs to the enclosing pass.',
      'main.resolve measures explicit framebuffer blits. Implicit resolves remain in main.',
      'post.bind covers transitions after HDR. other.preHdrBind covers the transition back from a mirror.',
      'Unknown render passes are listed separately. Shadow maps without a recognized light are shadow.other.',
      'warmup.clear is the initial default-framebuffer perspective pass with no recorded geometry.',
      'The separate warmup list and beforeWorld GL counters exclude asynchronous idle gaps.'],
    status,all:windowStats(items),afterFirst:windowStats(items.slice(1)),byPhase,detail:subgroups(detailed),
    warmup:subgroups(prep),firstAndSpikes:peaks,
    slowestGpu:items.reduce((a,b)=>b.gpuMs!==null && (!a || b.gpuMs>a.gpuMs) ? b : a,null),
    slowestCpu:items.reduce((a,b)=>!a || b.cpuSubmitMs>a.cpuSubmitMs ? b : a,null),
    timeline:{columns:['frame','phase','intervalMs','callbackWaitMs','preRenderMs','cpuSubmitMs','gpuMs'],
      rows:items.map(t=>[t.frame,t.phase,t.intervalMs,t.callbackWaitMs,t.preRenderMs,t.cpuSubmitMs,t.gpuMs])},
  };
}

async function main() {
  const {positionals:[host,file,mode='desktop',...extra],values}=parseArgs({allowPositionals:true,
    options:{frames:{type:'string',default:'90'},route:{type:'string'},duration:{type:'string',default:'3000'}}});
  const count=Number(values.frames),duration=Number(values.duration);
  assert(host && file && !extra.length && ['desktop','touch'].includes(mode),
    'Usage: world-pass-profile.mjs <dist|loopback URL> report.json [desktop|touch] [--frames=90] [--route=rain-bridge]');
  assert(Number.isInteger(count) && count>=2 && count<=1800 && duration>=1000 && duration<=60000);
  const selected=values.route ? values.route.split(',').map(name=>{
    const route=routes.find(r=>r.name===name);
    assert(route,'Unknown route '+name);
    return route;
  }) : [];
  const touch=mode==='touch',viewport=touch ? {width:932,height:430} : {width:1920,height:1080};
  const report={diagnostic:true,eligibleForRelease:false,started:new Date().toISOString(),
    mode,viewport,requestedFrames:count,touchEmulation:touch,routeObservations:[],errors:[],issues:[]};
  let server,browser,page;
  const capture=async()=>{
    report.data=await page.evaluate(()=>window.profileWorld?.finish());
    if(report.data)report.summary=summarizePasses(report.data);
  };
  await mkdir(dirname(file),{recursive:true});
  try {
    let base=host;
    if(!/^https?:\/\//.test(host)) {
      await access(join(host,'index.html'));
      const {preview}=await import('vite');
      server=await preview({configFile:false,build:{outDir:host},
        preview:{host:'127.0.0.1',port:0,strictPort:true}});
      base='http://127.0.0.1:'+server.httpServer.address().port+'/';
    }
    report.url=entryURL(base).href;
    const {chromium}=await import('playwright');
    browser=await chromium.launch({channel:'chrome'});
    report.chrome=browser.version();
    const cdp=await browser.newBrowserCDPSession();
    const {gpu}=await cdp.send('SystemInfo.getInfo');
    report.adapter=gpu.auxAttributes.glRenderer;
    page=await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,
      deviceScaleFactor:touch?3:1});
    page.on('pageerror',e=>report.errors.push(e.message.slice(0,400)));
    page.on('console',m=>{
      if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))
        report.errors.push(m.text().slice(0,400));
    });
    await page.addInitScript(installPassProfiler,{limit:selected.length ? 0 : count});
    await page.goto(report.url,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
      window.profileWorld?.rows.length && !document.querySelector('.world__loading'),null,{timeout:150000});
    Object.assign(report,await page.evaluate(()=>{
      const root=document.querySelector('.world');
      return {readyAt:performance.now(),entryUrl:location.href,gameMode:root.dataset.gameMode,
        surface:document.documentElement.dataset.surface,playtest:root.dataset.playtest==='true',
        assetTier:root.dataset.assetTier ?? window.__worldPerf.assetTier,
        coarse:matchMedia('(pointer: coarse)').matches,dpr:devicePixelRatio};
    }));
    report.build=report.assetTier;
    assert(['oss','hd-only'].includes(report.build),'Expected OSS or HD-only production');
    validateEntry(report);
    assert.equal(report.coarse,touch);
    await page.waitForFunction(n=>window.profileWorld.rows.length>=n,count,{timeout:120000});
    if(selected.length) {
      const input=await createInput(page,touch);
      for(const route of selected) report.routeObservations.push(await measure(page,input,route,duration));
    }
    await capture();
    const {data,summary}=report;
    report.hardware=/^WebGL 2/.test(data.glVersion) && !!report.adapter &&
      !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(data.gpu+' '+report.adapter) &&
      /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(data.gpu);
    if(!report.hardware)report.issues.push('Hardware WebGL2 unverified');
    if(report.errors.length || data.glErrors.length)report.issues.push('Browser or WebGL errors');
    if(data.visibility.some(x=>x[1]))report.issues.push('Hidden tab');
    if(data.partial || data.rows.length<count)report.issues.push('Incomplete frame capture');
    if(!data.timerSupported)report.issues.push('GPU timer extension unavailable');
    else if(summary.all.completeGpuFrames!==data.rows.length)report.issues.push('Incomplete GPU timings');
    if(data.unclassified.length)report.issues.push('Unclassified passes. Inspect data.unclassified');
    if(data.rows.some(row=>!row.buffer || !row.shadows))report.issues.push('HDR or shadows missing');
    console.log(mode,report.assetTier,data.gpu,'frames',data.rows.length,'status',summary.status);
    console.table(summary.firstAndSpikes.slice(0,12).map(({parts,...row})=>row));
    console.table(Object.entries(summary.afterFirst.parts).map(([tag,p])=>({
      tag,active:p.activeFrames,cpuP50:p.cpuMs.p50,cpuP95:p.cpuMs.p95,gpuP50:p.gpuMs.p50,
      gpuP95:p.gpuMs.p95,gpuSharePct:p.gpuSharePct})));
    console.log('GPU total after first',summary.afterFirst.gpuMs,'issues',report.issues);
    if(report.issues.length)process.exitCode=1;
  } catch(error) {
    report.failure=error.stack || String(error);
    if(!report.data && page && !page.isClosed()) await capture().catch(()=>{});
    throw error;
  } finally {
    try {await browser?.close();}
    finally {
      try {await server?.close();}
      finally {
        report.finished=new Date().toISOString();
        await writeFile(file,JSON.stringify(report)+'\n');
      }
    }
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
