// From web/: node scripts/qa/hd-live.mjs dist ../.cache/release/hd-live.json desktop
// Append --lods to require fresh, settled main-camera draws for both LODs of every model.
// Dedicated production diagnostic. Keep separate from frame-budget runs.
import assert from 'node:assert/strict';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { installHdProbe } from './hd-live-probe.mjs';
import { contactLimitM, evaluateLive, fieldPlan, fieldReplay, summarizeMotion } from './hd-live-checks.mjs';

const [input='dist',out='../.cache/release/hd-live.json',mode='desktop']=process.argv.slice(2);
const checkBoth=process.argv.slice(5).includes('--lods');
assert(['desktop','touch'].includes(mode),'Expected desktop or touch');
const dist=resolve(input),touch=mode==='touch';
const viewport=touch ? {width:932,height:430} : {width:1920,height:1080};
const report={started:new Date().toISOString(),mode,viewport,contactLimitM,errors:[],glErrors:[],probeErrors:[],
  first:[],changes:[],trips:[],motion:[],loaded:{},manifestLoaded:false,gate:{pass:false,issues:[]},
  footTest:{surface:'Harbor deck, water level + 1.68 m',delta:'Solved socket world Y minus deck Y, in metres',
    stance:'Pre-IK classification. Every absolute error must be below 0.001 m.',
    swing:'Every signed clearance must be nonnegative. Missing phase evidence fails.'}};
let browser,server,page,models,plan;
let phase='start';
const loaded=new Map();
const phaseAt = async name=>{
  phase=name;
  return page.evaluate(name=>{
    const live=window.__hdLive;
    live.phase=name;
    return live.frame;
  },name);
};
const nextFrames=async count=>{
  const start=await page.evaluate(()=>window.__hdLive.frame);
  await page.waitForFunction(end=>window.__hdLive.frame>=end,start+count);
};
const waitVisible=async (id,after,timeout=12000,spotId)=>{
  try {
    await page.waitForFunction(({id,after,spotId})=>window.__hdLive.first.some(r=>r.id===id &&
      (!spotId || (r.role==='roaming' && r.spotId===spotId)) && r.lastPassed>after),
      {id,after,spotId},{timeout});
    return true;
  } catch (error) {
    if (error.name!=='TimeoutError') throw error;
    return false;
  }
};
const currentHero=()=>page.evaluate(()=>window.__hdLive.current.find(s=>s.role==='hero')?.id);

// Keep independent coverage if a menu action fails. A failed action always
// remains a gate issue, even if the next route works normally.
async function exercise(name,action) {
  try {
    await action();
  } catch (error) {
    if (page.isClosed()) throw error;
    report.errors.push(name+' '+error.message.slice(0,350));
    await page.evaluate(()=>{window.__hdLive.measure=null;});
    if (await page.locator('.traveller-picker').isVisible()) await page.keyboard.press('Escape');
    const menu=page.locator('.world__travel-toggle[aria-expanded=true]');
    if (await menu.isVisible()) await menu.click();
  }
}

async function pier() {
  await phaseAt('pier');
  await page.evaluate(()=>window.__worldPlacePlayer(-87,10,Math.PI/2,.11,6));
  await nextFrames(10);
  await page.waitForTimeout(1400);
}

async function flight() {
  await phaseAt('takeoff');
  await page.evaluate(()=>window.__worldPlacePlayer(-53,227,0,.12,8));
  await page.waitForTimeout(1300);
  await page.keyboard.press('e');
  await page.waitForFunction(()=>window.__worldPerf.gliding,null,{timeout:5000});
  await page.waitForTimeout(800);
  const start=await phaseAt('glide');
  const visible=await waitVisible(await currentHero(),start,3500);
  report.flight=await page.evaluate(visible=>{
    const hero=window.__hdLive.current.find(s=>s.role==='hero');
    return {...hero,visible,gliding:window.__worldPerf.gliding};
  },visible);
}

async function options(button) {
  if (!await button.isVisible()) await page.locator('.world__travel-toggle').click();
  await button.waitFor({state:'visible'});
}

async function ride(mount) {
  const button=page.getByRole('button',{name:mount ? /伙伴骑行|基座骑行/ : /下坐骑/});
  await options(button);
  await button.click();
  await page.locator('#world-travel-actions button').filter({hasText:mount ? '下坐骑' : /伙伴骑行|基座骑行/})
    .waitFor({state:'attached'});
  await nextFrames(6);
  await page.waitForTimeout(900);
}

async function motion(label) {
  await phaseAt(label);
  const moving=label==='walk'||label==='ride';
  if (moving) await page.keyboard.down('w');
  try {
    if (moving) await page.waitForFunction(()=>window.__worldPerf.speed>.1,null,{timeout:5000});
    // Stop on fixed travel, independent of measured foot height or animation
    // phase. Sample several strides and retain airborne intervals as well.
    const distanceM=label==='walk' ? 5.5 : label==='ride' ? 9 : 0;
    await page.evaluate(distanceM=>{
      window.__hdLive.measure={count:distanceM ? 180 : 10,distanceM,frames:[],done:false};
    },distanceM);
    await page.waitForFunction(()=>window.__hdLive.measure.done,null,{timeout:8000});
  } finally {
    if (moving) await page.keyboard.up('w');
    const frames=await page.evaluate(()=>{
      const frames=window.__hdLive.measure?.frames ?? [];
      window.__hdLive.measure=null;
      return frames;
    });
    const summary=summarizeMotion(label,frames);
    report.motion.push(summary);
    const {stance,swing,invalidSamples}=summary;
    console.log(label,'frames',summary.frames,'clips',summary.clips.join(','),'stance',stance.samples,
      'max error m',stance.maxErrorM,'swing',swing.samples,'min / max clearance m',swing.minClearanceM,swing.maxLiftM,
      'penetrations',swing.penetrations,'saddle m',summary.maxSeatM,'invalid',invalidSamples);
    if (invalidSamples || stance.failed || swing.penetrations) console.error('Foot evidence',JSON.stringify({
      label,invalid:summary.invalid,worstStance:stance.worst,lowestSwing:swing.lowest,byFoot:summary.byFoot,
    }));
  }
  if (moving) await page.waitForTimeout(850);
}

async function wardrobe(onChange) {
  const open=page.locator('.traveller-open');
  const grid=page.locator('.traveller-picker__grid button');
  const show=async()=>{
    await options(open);
    await open.click();
    await grid.first().waitFor();
  };
  await show();
  // The picker exposes an HD swatch for equipped assets, including added
  // appearances. Discover their order from the UI, never from private IDs.
  const choices=await grid.evaluateAll(buttons=>buttons.map((b,i)=>({
    i,hd:!!b.querySelector(':scope > span[aria-hidden=true]'),current:b.getAttribute('aria-current')==='true',
  })));
  const order=choices.filter(v=>v.hd && !v.current).concat(choices.filter(v=>v.hd && v.current));
  report.wardrobe={choices:choices.length,hd:order.length};
  for (const [index,choice] of order.entries()) {
    if (index) await show();
    const before=await currentHero();
    const start=await phaseAt('outfit-'+(index+1));
    await grid.nth(choice.i).click();
    const go=page.locator('.traveller-picker__go');
    await page.locator('.traveller-picker__go:enabled').waitFor();
    assert.equal(await page.locator('.traveller-picker [role=alert]').count(),0,'Appearance preflight failed');
    await go.click();
    await page.locator('.traveller-picker').waitFor({state:'hidden'});
    await page.waitForFunction(({before,start})=>{
      const live=window.__hdLive;
      const hero=live.current.find(v=>v.role==='hero' && v.id!==before);
      return hero && live.first.some(r=>r.id===hero.id && r.lastPassed>start);
    },{before,start},{timeout:25000});
    const after=await currentHero();
    if (onChange) await onChange(after);
    else report.changes.push({before,after,index:choice.i});
  }
}

async function visit({id,kind,x,z,yaw,y,spotId},record=true) {
  const start=await phaseAt(kind+'-'+report.trips.length);
  const gap=['boss','enemy','guardian'].includes(kind) ? 13 : kind==='sky' ? 0 : 4.2;
  const dx=1.5*Math.cos(yaw)+gap*Math.sin(yaw), dz=-1.5*Math.sin(yaw)+gap*Math.cos(yaw);
  await page.evaluate(([x,z,yaw,kind,weather])=>{
    if (kind==='roaming') window.__worldSetWeather(weather);
    window.__worldPlacePlayer(x,z,yaw,kind==='sky' ? -.18 : .12,kind==='sky' ? 10.5 : 6);
  },[x+dx,z+dz,yaw,kind,fieldReplay.weather]);
  let visible=await waitVisible(id,start,3000,spotId);
  if (!visible) {
    // A second, oblique approach avoids a building or the player's back
    // covering the target. Use the normal scene cameras and actor scheduler.
    const switched=await phaseAt(phase+'-alternate');
    await page.evaluate(({x,y,z,kind})=>{
      if (kind==='sky') window.__worldFrameCamera([x+3,y+7,z],[x,y+15,z-49]);
      else window.__worldPlacePlayer(x+5,z-1,Math.PI/2,.16,7);
    },{x,y,z,kind});
    visible=await waitVisible(id,switched,3500,spotId);
  }
  let target;
  if (!visible) {
    target=await page.evaluate(({id,spotId})=>window.__hdLive.locate(id,spotId),{id,spotId});
    if (target?.active && target.center?.every(Number.isFinite)) {
      const switched=await phaseAt(phase+'-focus');
      await page.evaluate(([x,y,z])=>window.__worldFrameCamera([x+3,y+1.1,z+3],[x,y,z]),target.center);
      visible=await waitVisible(id,switched,2500,spotId);
    }
  }
  if (record) report.trips.push({id,kind,visible,target,spotId,start});
}

async function readResult() {
  const state=await page.evaluate(()=>{
    const live=window.__hdLive;
    return {pending:live.drain?.(),glErrors:live.glErrors,probeErrors:live.errors,first:live.first,
      frames:live.frame,gpu:live.gpu,glVersion:live.glVersion};
  });
  Object.assign(report,state);
  report.loaded=Object.fromEntries([...loaded].map(([id,lods])=>[id,[...lods].sort()]));
}

await mkdir(dirname(resolve(out)),{recursive:true});
try {
  await access(join(dist,'index.html'));
  const pack=JSON.parse(await readFile(join(dist,'hd-pack','pack-manifest.json'),'utf8'));
  assert(pack.version===1 && pack.models?.length>0,'Missing production HD catalog');
  models=pack.models.map(({entityId:id,kind,rig,bones,sockets,heightM})=>({id,kind,rig,bones,sockets,heightM}));
  assert.equal(new Set(models.map(m=>m.id)).size,models.length,'Duplicate HD ID');
  plan=await fieldPlan(models);
  report.unmapped=plan.unmapped;
  if (plan.unmapped.length) console.warn('No field route for',plan.unmapped);
  const files=new Map();
  for (const m of pack.models) for (const lod of ['lod0','lod1']) {
    files.set('/hd-pack/'+m[lod].url,[m.entityId,lod]);
  }
  server=await preview({configFile:false,build:{outDir:dist},preview:{host:'127.0.0.1',port:0,strictPort:true}});
  const base='http://127.0.0.1:'+server.httpServer.address().port+'/';
  browser=await chromium.launch({channel:'chrome'});
  page=await browser.newPage({viewport,screen:viewport,isMobile:touch,hasTouch:touch,deviceScaleFactor:touch ? 3 : 1});
  // Fix the calendar and the one field seed. Math.random, the renderer,
  // game delta, input and asynchronous GPU queries run normally.
  await page.clock.setFixedTime(new Date('2026-04-02T06:20:00'));
  page.setDefaultTimeout(25000);
  page.on('pageerror',e=>report.errors.push(phase+' '+e.message.slice(0,400)));
  page.on('console',m=>{
    if (m.type()==='error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))
      report.errors.push(phase+' '+m.text().slice(0,400));
  });
  page.on('response',response=>{
    if (!response.url().startsWith(base)) return;
    const path=decodeURIComponent(new URL(response.url()).pathname);
    if (response.status()>=400) report.errors.push(phase+' HTTP '+response.status()+' '+response.request().resourceType());
    if (!response.ok()) return;
    if (path==='/hd-pack/pack-manifest.json') report.manifestLoaded=true;
    const file=files.get(path);
    if (!file) return;
    const [id,lod]=file;
    if (!loaded.has(id)) loaded.set(id,new Set());
    loaded.get(id).add(lod);
  });
  const replayField=plan.trips.some(t=>t.kind==='roaming');
  if (replayField) await page.addInitScript(seed=>{
    let calls=0;
    window.__worldFieldSeed=()=>{ calls++; return seed; };
    window.__hdFieldSeedCalls=()=>calls;
  },fieldReplay.seed);
  await page.addInitScript(installHdProbe,models);
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
    window.__hdLive.frame>0 && !document.querySelector('.world__loading'),null,{timeout:120000});
  Object.assign(report,await page.evaluate(async ()=>{
    const root=document.querySelector('.world');
    const date=new Date(),start=performance.now();
    const a=await new Promise(requestAnimationFrame);
    const b=await new Promise(requestAnimationFrame);
    const clock={hour:date.getHours(),minute:date.getMinutes(),fixed:Date.now()===date.getTime(),
      rafDeltaMs:b-a,elapsedMs:performance.now()-start};
    return {tier:root.dataset.assetTier,adventure:root.dataset.gameMode==='adventure',
      playtest:root.dataset.playtest==='true',gpu:window.__hdLive.gpu,clock};
  }));
  assert(report.tier==='hd-only' && report.adventure && !report.playtest,'Expected HD-only adventure');
  report.hardware=!!report.gpu && !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(report.gpu) &&
    /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(report.gpu);
  assert(report.hardware,'Hardware WebGL2 unverified');
  if (replayField) {
    report.fieldReplay={...fieldReplay,calls:await page.evaluate(()=>window.__hdFieldSeedCalls())};
    assert(report.fieldReplay.calls>0,'World did not consume the field replay seed');
  }
  const clockMenu=page.locator('.world__travel-toggle').first();
  if (await clockMenu.getAttribute('aria-expanded')!=='true') await clockMenu.click();
  await page.locator('#world-weather-actions button[data-clock="dawn"]').click();
  await page.waitForFunction(clock=>window.__worldPerf.clock===clock,fieldReplay.clock);
  await nextFrames(6);
  report.initialHero=await currentHero();
  await pier();
  await exercise('walking',async()=>{
    await motion('idle');
    await motion('walk');
  });
  await exercise('riding',async()=>{
    await ride(true);
    try {
      await motion('mounted');
      await motion('ride');
    } finally { await ride(false); }
    await motion('dismounted');
  });
  await exercise('wardrobe',async()=>{
    await wardrobe();
    await page.waitForTimeout(1900);
    await motion('changed');
  });
  await exercise('flight',flight);
  await pier();
  for (const id of plan.companions) {
    const start=await phaseAt('companion-'+report.trips.length);
    // A null immediate return may simply mean the asynchronous actor is
    // warming up. Only a subsequent main-view depth sample counts.
    await page.evaluate(id=>{ window.__worldShowPet(id); },id);
    report.trips.push({kind:'companion',id,visible:await waitVisible(id,start,8000)});
  }
  if (plan.mount) await page.evaluate(id=>{ window.__worldShowPet(id); },plan.mount);
  for (const trip of plan.trips) {
    if (trip.kind!=='roaming' && await page.evaluate(id=>window.__hdLive.first.some(r=>r.id===id && r.passed),trip.id)) {
      report.trips.push({kind:trip.kind,id:trip.id,visible:true,observedEarlier:true});
    } else await exercise(trip.kind,()=>visit(trip));
  }
  await phaseAt('finish');
  await nextFrames(5);
  await page.waitForFunction(()=>window.__hdLive.drain()===0,null,{timeout:10000});
  await readResult();
  report.gate=evaluateLive(report,models,plan);
  if (checkBoth) {
    const {sweepDetails,checkDetails}=await import('./hd-live-lods.mjs');
    report.originalGate=report.gate;
    const attempts=report.detailDraws=[];
    await sweepDetails({page,models,plan,phaseAt,nextFrames,pier,wardrobe,visit,exercise,attempts});
    await phaseAt('detail-finish');
    await nextFrames(5);
    await page.waitForFunction(()=>window.__hdLive.drain()===0,null,{timeout:10000});
    await readResult();
    const after=evaluateLive(report,models,plan);
    report.detailGate=checkDetails(report.first,models,attempts);
    const gates=[report.originalGate,after,report.detailGate];
    report.gate={...after,pass:gates.every(g=>g.pass),issues:[...new Set(gates.flatMap(g=>g.issues))]};
    console.log('Settled LOD pairs',report.detailGate.visible,'/',report.detailGate.expected);
  }
  if (!report.gate.pass) console.error('HD live diagnostics',JSON.stringify({
    browser:report.errors.slice(0,6),webgl:report.glErrors.slice(0,6),probe:report.probeErrors.slice(0,6),
    missed:report.trips.filter(t=>!t.visible),unmapped:plan.unmapped,
  }));
  console.log('HD live',report.gate.pass?'PASS':'FAIL',report.gate.coverage,report.gate.issues);
  if (!report.gate.pass) process.exitCode=1;
} catch (error) {
  report.failure={phase,message:error.message};
  if (page && !page.isClosed()) await readResult().catch(()=>{});
  report.gate=models && plan ? evaluateLive(report,models,plan) : {pass:false,issues:[]};
  report.gate.pass=false;
  report.gate.issues.unshift(phase+' '+error.message);
  throw error;
} finally {
  try { await browser?.close(); }
  finally {
    try { await server?.close(); }
    finally {
      report.finished=new Date().toISOString();
      await writeFile(out,JSON.stringify(report,null,2)+'\n');
    }
  }
}
