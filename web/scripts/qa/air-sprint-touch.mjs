// node scripts/qa/air-sprint-touch.mjs <dist|loopback-url> <report.json> [oss|hd-only] [568,667,844,932]
// Run serially. Use the same fresh adventure entry, HDR probe, touch sequence
// and three-second flight as world-frame-budget. No save seed or pixel reads.
import assert from 'node:assert/strict';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { installMeter } from './world-frame-meter.mjs';
import { createInput, entryURL, measure, routes, validateEntry } from './world-frame-routes.mjs';
import { summarize } from './world-frame-metrics.mjs';

const [host,file,build='oss',widths='568,667,844,932'] = process.argv.slice(2);
const devices = [[568,320,2],[667,375,2],[844,390,3],[932,430,3]];
const requested = widths.split(',').map(Number);
const cases = devices.filter(([width])=>requested.includes(width));
assert(host && file && ['oss','hd-only'].includes(build) && cases.length && cases.length===requested.length);
const flight = routes.find(r=>r.name==='sprint-flight');
assert(flight?.flight && flight.sprint);
assert.deepEqual(flight.coords,[-53,227,0,.12,8]);
const report = {build,passed:false,runs:[]};

function verifySprint(run,held,released) {
  const rows = run.meter.rows.filter(r=>r.phase===flight.name);
  const sustained = rows.filter(r=>r.at>=held.at+500 && r.at<released.at);
  const coast = run.meter.rows.filter(r=>r.phase==='released' && r.at>=run.cruiseStart+750 && r.at<=run.cruiseEnd);
  const median = samples=>{
    const speeds = samples.map(r=>r.speed).sort((a,b)=>a-b);
    return speeds[Math.ceil(speeds.length/2)-1];
  };
  const movement = run.movement = summarize(rows);
  movement.boostFrames = rows.filter(r=>r.boosting).length;
  movement.medianSpeed = median(rows);
  movement.peakSpeed = Math.max(...rows.map(r=>r.speed));
  movement.heldMs = released.at-held.at;
  movement.sustainedMs = sustained.length ? sustained.at(-1).at-sustained[0].at : 0;
  movement.cruiseFrames = coast.length;
  movement.cruiseSpeed = median(coast);
  movement.gain = movement.medianSpeed/movement.cruiseSpeed-1;
  assert(rows.length>=2 && movement.durationMs>=3000 && rows.every(r=>r.gliding));
  assert(movement.heldMs>=3000 && run.input.filter(e=>e.at>=held.at && e.at<released.at)
    .every(e=>e.held && e.pressed==='true' && e.gliding),'sprint or stick released during hold');
  // The route has no speed rings. Compare to the same actor after release,
  // with the spring settled, and enforce the same limits as world-frame-metrics.
  assert(coast.length>=2 && coast.at(-1).at-coast[0].at>=500 &&
    coast.every(r=>r.gliding && !r.boosting) && Math.abs(movement.cruiseSpeed-13.6)<.15,
    'flight did not return to normal cruise');
  assert(movement.peakSpeed<=18.501,'flight exceeded the dive speed cap');
  assert(movement.medianSpeed>16 && movement.gain>.18 && movement.boostFrames>rows.length/2 &&
    movement.sustainedMs>=2000 && sustained.every(r=>r.boosting && r.speed>16),
    'flight boost not sustained');
}

// Sample nine points within each rounded button, then check whole rectangles
// pairwise. A visible label underneath another touch layer must fail.
async function layout(page,run,stage) {
  const flying = stage==='air';
  const boxes = await page.evaluate(()=>{
    const controls = document.querySelectorAll('.adventure-controls button,.world__companion-actions[data-hand] button');
    return [...controls].filter(b=>b.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})).map(b=>{
      const {x,y,width,height} = b.getBoundingClientRect();
      const covered = [];
      for(const u of [.25,.5,.75]) for(const v of [.25,.5,.75]) {
        const hit = document.elementFromPoint(x+u*width,y+v*height);
        if(!b.contains(hit)) covered.push([u,v,hit?.className?.toString() ?? null]);
      }
      return {name:[...b.classList].find(c=>/^(adventure-controls__|world__)/.test(c)),
        text:b.innerText.trim(),disabled:b.disabled,x,y,width,height,covered};
    });
  });
  run.layouts[stage] = boxes;
  const byName = name=>boxes.find(b=>b.name===name);
  for (const [i,b] of boxes.entries()) {
    const label = stage+' '+b.name;
    assert(b.width>=44 && b.height>=44,label+' smaller than 44px');
    assert(b.x>=0 && b.y>=0 && b.x+b.width<=run.viewport.width && b.y+b.height<=run.viewport.height,label+' clipped');
    if(!b.disabled) assert.deepEqual(b.covered,[],label+' obscured');
    for (const a of boxes.slice(0,i)) {
      assert(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y,
        label+' overlaps '+a.name);
    }
  }
  const sprint = byName('adventure-controls__sprint');
  const land = byName('world__companion-ability');
  assert(land && (stage==='landed' || !land.disabled));
  assert(sprint && !sprint.disabled && byName('adventure-controls__stick')?.disabled===false);
  assert.equal(sprint.text,flying?'加速':'奔跑');
  assert.equal(await page.locator('.adventure-controls__sprint:visible').getAttribute('aria-pressed'),'false');
  if(flying) {
    assert.match(land.text,/降落/);
    for(const key of ['world__climb','world__dive']) assert.equal(byName(key)?.disabled,false,key);
    assert.equal(boxes.filter(b=>b.name.startsWith('adventure-controls__')).length,2,'ground actions visible in flight');
    assert.equal(await page.locator('.world__interact-prompt:visible').count(),0);
  } else {
    assert(byName('adventure-controls__jump') && byName('adventure-controls__dodge'));
    assert(!byName('world__climb') && !byName('world__dive'));
  }
}

async function exercise(page,run) {
  const input = await createInput(page,true);
  const sprint = page.locator('.adventure-controls__sprint:visible');
  const stick = page.locator('.adventure-controls__stick:visible');
  const ability = page.locator('.world__companion-ability:visible');
  const wait = fn=>page.waitForFunction(fn,null,{timeout:5000});
  await page.addInitScript(installMeter,{diagnostic:false});
  await page.goto(run.url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
    window.profileWorld?.firstFrame && !document.querySelector('.world__loading'),null,{timeout:120000});
  Object.assign(run,await page.evaluate(()=>{
    const root = document.querySelector('.world');
    return {entryUrl:location.href,gameMode:root.dataset.gameMode,playtest:root.dataset.playtest==='true',
      assetTier:root.dataset.assetTier,surface:document.documentElement.dataset.surface,
      gpu:window.profileWorld.gpu,screen:[innerWidth,innerHeight,devicePixelRatio],touch:matchMedia('(pointer: coarse)').matches};
  }));
  validateEntry(run);
  assert(run.touch);
  assert.deepEqual(run.screen,[run.viewport.width,run.viewport.height,run.dpr]);
  const partner = page.locator('.field-pet[data-member=foundation]');
  if(!await partner.isVisible()) await page.locator('.field-party__fold[aria-expanded=false]').tap();
  if(await partner.getAttribute('aria-pressed')!=='true') await partner.tap();
  await page.locator('.field-pet[data-member=foundation][aria-pressed=true]').waitFor();
  await wait(()=>window.__worldPerf.travellerVisible && window.__worldPerf.companionVisible);
  run.flight = await measure(page,{
    async fly() {
      await layout(page,run,'ground');
      await input.fly();
      await wait(()=>window.__worldPerf.gliding && document.querySelector('.world__climb'));
      await layout(page,run,'air');
      // Observe the benchmark's unmodified touch sequence, including the
      // period when the sprint toggle and stick are both active.
      await page.evaluate(()=>{
        const root = document.querySelector('.adventure-controls');
        const sprint = root.querySelector('.adventure-controls__sprint');
        const stick = root.querySelector('.adventure-controls__stick');
        const log = window.airInput = [];
        const record = ()=>log.push({at:performance.now(),pressed:sprint.getAttribute('aria-pressed'),
          held:stick.dataset.active==='true',gliding:window.__worldPerf.gliding});
        window.airObserver = new MutationObserver(record);
        window.airObserver.observe(root,{subtree:true,attributes:true,attributeFilter:['aria-pressed','data-active']});
        record();
      });
    },
    forward:input.forward,
  },flight,3000);
  run.input = await page.evaluate(()=>{
    window.airObserver.disconnect();
    window.profileWorld.phase='released';
    return window.airInput;
  });
  const held = run.input.find(e=>e.held && e.pressed==='true' && e.gliding);
  const released = run.input.find(e=>held && e.at>held.at && !e.held && e.gliding);
  assert(held && released && released.at-held.at>=3000,'boost and stick not held together for the flight');
  assert.equal(await stick.getAttribute('data-active'),null);
  assert.equal(await sprint.getAttribute('aria-pressed'),'false');
  await wait(()=>window.__worldPerf.gliding && !window.__worldPerf.boosting);
  const [x,z] = flight.coords;
  assert(Math.hypot(run.flight.placed[0]-x,run.flight.placed[2]-z)<6);
  assert(run.flight.gliding && run.flight.travel>19.8 && run.flight.weather===flight.weather);

  // Keep the original three-second sprint untouched. Sample a fixed release
  // interval before the first climb, which would otherwise reset forward speed.
  run.cruiseStart = await page.evaluate(()=>performance.now());
  await page.waitForFunction(start=>window.profileWorld.rows.at(-1)?.at>=start+1500,run.cruiseStart,{timeout:10000});
  run.cruiseEnd = await page.evaluate(()=>performance.now());
  const climb = run.layouts.air.find(b=>b.name==='world__climb');
  const cdp = await page.context().newCDPSession(page);
  const position = ()=>page.evaluate(()=>{
    const {x,y,z,gliding,landing,climbing,boosting,stamina} = window.__worldPerf;
    return {x,y,z,gliding,landing,climbing,boosting,stamina};
  });
  run.beforeClimb = await position();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[
    {x:climb.x+climb.width/2,y:climb.y+climb.height/2,id:7,force:.8},
  ]});
  try {
    await page.waitForFunction(y=>window.__worldPerf.climbing && window.__worldPerf.y>y+1,run.beforeClimb.y,{timeout:5000});
    run.climbing = await position();
  } finally { await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); }
  await wait(()=>!window.__worldPerf.climbing && window.__worldPerf.gliding);

  // Leave boost latched for the landing. The ground sprint must reset itself.
  await sprint.tap();
  await wait(()=>window.__worldPerf.boosting && document.querySelector('.adventure-controls__sprint[aria-pressed=true]'));

  // Two fingers must still be able to steer and climb while boost is latched.
  const pad = await stick.boundingBox();
  assert(pad);
  const steering = {x:pad.x+pad.width/2,y:pad.y+pad.height/2,id:8,force:.8};
  const lift = {x:climb.x+climb.width/2,y:climb.y+climb.height/2,id:9,force:.8};
  const send = (type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  run.beforeJoint = await position();
  await send('touchStart',steering);
  try {
    await send('touchStart',steering,lift);
    await send('touchMove',{...steering,y:steering.y-pad.height*.5},lift);
    await page.waitForFunction(({x,y,z})=>{
      const p=window.__worldPerf;
      return p.climbing && p.gliding && p.boosting && p.y>y+.45 && Math.hypot(p.x-x,p.z-z)>.8 &&
        document.querySelector('.adventure-controls__stick[data-active=true]') &&
        document.querySelector('.adventure-controls__sprint[aria-pressed=true]');
    },run.beforeJoint,{timeout:5000});
    run.joint = await position();
  } finally { await send('touchEnd'); }
  await wait(()=>!window.__worldPerf.climbing && !document.querySelector('.adventure-controls__stick[data-active]'));
  assert.equal(await sprint.getAttribute('aria-pressed'),'true');
  await ability.tap();
  await wait(()=>window.__worldPerf.landing && document.querySelector('.adventure-controls__sprint:disabled[aria-pressed=false]'));
  run.descending = await position();
  await page.waitForFunction(()=>!window.__worldPerf.gliding && !window.__worldPerf.landing &&
    !document.querySelector('.world__stamina[data-airborne]'),null,{timeout:34000});
  run.landed = await position();
  assert(run.descending.y>run.landed.y && !run.landed.boosting && !run.landed.climbing);
  assert.equal(run.landed.x,run.descending.x);
  assert.equal(run.landed.z,run.descending.z);
  await layout(page,run,'landed');
  await sprint.tap();
  assert.equal(await sprint.getAttribute('aria-pressed'),'true');
  await sprint.tap();
  assert.equal(await sprint.getAttribute('aria-pressed'),'false');

  run.meter = await page.evaluate(()=>{
    if(window.profileWorld.canvas!==document.querySelector('.world__canvas canvas')) throw Error('world canvas replaced');
    return window.profileWorld.finish();
  });
  verifySprint(run,held,released);
  assert.equal(run.meter.quality.length,1,'HDR quality changed');
  assert(run.meter.quality[0].shadows);
  assert.deepEqual(run.meter.glErrors,[]);
  assert.deepEqual(run.errors,[]);
  assert.equal(run.documents,1);
}

let server,browser;
await mkdir(dirname(file),{recursive:true});
try {
  let base = host;
  if(!/^https?:\/\//.test(host)) {
    await access(join(host,'index.html'));
    server = await preview({configFile:false,build:{outDir:host},preview:{host:'127.0.0.1',port:0,strictPort:true}});
    base = 'http://127.0.0.1:'+server.httpServer.address().port+'/';
  }
  const url = entryURL(base,build).href;
  browser = await chromium.launch({channel:'chrome'});
  for(const [width,height,dpr] of cases) {
    const viewport = {width,height};
    const run = {build,url,viewport,dpr,documents:0,layouts:{},errors:[]};
    report.runs.push(run);
    const page = await browser.newPage({viewport,screen:viewport,deviceScaleFactor:dpr,hasTouch:true,isMobile:true});
    page.setDefaultTimeout(13000);
    page.on('request',r=>{if(r.resourceType()==='document')run.documents++});
    page.on('response',r=>{if(r.status()>=400)run.errors.push([r.status(),new URL(r.url()).pathname])});
    page.on('pageerror',e=>run.errors.push(e.message));
    page.on('crash',()=>run.errors.push('page crash'));
    page.on('console',m=>{
      if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|shader error|context lost/i.test(m.text())) run.errors.push(m.text());
    });
    try {
      await exercise(page,run);
      run.passed = true;
      console.log(build,width,run.movement.frames,run.movement.medianSpeed,run.movement.boostFrames);
    } catch(error) {
      // Preserve the last phase and every submitted frame on an input timeout.
      try {
        run.partial = await page.evaluate(finished=>{
          const p = window.__worldPerf;
          return {phase:window.profileWorld?.phase,gliding:p?.gliding,landing:p?.landing,boosting:p?.boosting,
            input:window.airInput,meter:finished ? undefined : window.profileWorld?.finish()};
        },!!run.meter);
      } catch(probeError) { run.errors.push(probeError.message); }
      throw error;
    } finally { await page.close(); }
  }
  report.passed = true;
} catch(error) {
  report.failure = error.stack || String(error);
  throw error;
} finally {
  await writeFile(file,JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  await server?.close();
}
