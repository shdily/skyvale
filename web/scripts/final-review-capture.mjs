// Browser-only entry point. The inventory, metadata check and assembler never
// import this file. One capture call per approved pose, no polling by image.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { installReviewEvidence } from './final-review-evidence.mjs';

async function openPage(browser,url,profile,errors,created) {
  const touch=profile==='touch',viewport=touch ? {width:932,height:430} : {width:1920,height:1080};
  const page=await browser.newPage({viewport,screen:viewport,deviceScaleFactor:touch?3:1,
    isMobile:touch,hasTouch:touch,reducedMotion:'no-preference'});
  created(page);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{
    if(m.type()==='error'||/GL_INVALID|context lost|GL_OUT_OF_MEMORY/i.test(m.text()))errors.push(m.text().slice(0,500));
  });
  if (profile==='wild') await page.clock.setFixedTime(new Date('2026-04-02T06:20:00'));
  await page.addInitScript(installReviewEvidence);
  if (profile==='partner') await page.addInitScript(()=>{
    localStorage.setItem('mtlab.game.v1',JSON.stringify({xp:500,cores:0,
      companions:{moss:2,echo:2,foundation:1},activeCompanion:'moss'}));
  });
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__finalView &&
    window.__worldPerf?.active>0 && !document.querySelector('.world__loading'),null,{timeout:180000});
  const entry=await page.evaluate(()=>{
    const root=document.querySelector('.world');
    return {mode:root.dataset.gameMode,tier:root.dataset.assetTier,playtest:root.dataset.playtest==='true',
      touch:matchMedia('(pointer: coarse)').matches,root:location.href};
  });
  assert.deepEqual(entry,{mode:'adventure',tier:'hd-only',playtest:false,touch,root:url});
  if (profile==='wild') {
    const {species}=JSON.parse(await readFile(new URL('../src/world/rpg/petSpeciesExpanded.json',import.meta.url),'utf8'));
    const names=Object.entries(species).map(([id,item])=>[id,item.name]);
    await page.evaluate(entries=>window.__finalReview.setSpeciesNames(entries),names);
  }
  await page.addStyleTag({content:
    'html[data-review-canvas] .world--adventure > :not(.world__canvas), '+
    'html[data-review-canvas] .partner-gestures, html[data-review-canvas] .partner-gestures::backdrop, '+
    'html[data-review-canvas] .toast-stack {visibility:hidden!important}'});
  return page;
}

async function menu(page,open) {
  const button=page.locator('.world__travel-toggle:visible').first();
  await button.waitFor({timeout:7000});
  if ((await button.getAttribute('aria-expanded')==='true')!==open) {
    if (await page.evaluate(()=>matchMedia('(pointer: coarse)').matches)) await button.tap();
    else await button.click();
    await page.locator('.world__travel-toggle[aria-expanded="'+open+'"]:visible').first().waitFor();
  }
}

async function setScene(page,s) {
  await page.evaluate(anchor=>{
    document.documentElement.removeAttribute('data-review-canvas');
    window.__worldPlacePlayer(...anchor);
  },s.anchor);
  await page.waitForFunction(([x,z])=>{
    const p=window.__worldPerf;
    return Math.hypot(p.x-x,p.z-z)<6 && !p.gliding;
  },s.anchor,{timeout:10000});
  await menu(page,true);
  await page.locator('#world-weather-actions button[data-clock="'+s.clock+'"]').click();
  await page.waitForFunction(clock=>window.__worldPerf.clock===clock,s.clock);
  await menu(page,false);
  // A reference weather preset bypasses the regional night/dawn lighting.
  if (s.weather!=='regional') await page.evaluate(w=>window.__worldSetWeather(w,true),s.weather);
  await page.waitForFunction(s=>{
    const p=window.__worldPerf;
    return (s.weather==='regional' || p.weather===s.weather) && p.clock===s.clock &&
      (s.clock!=='night' || p.moonlight>.5);
  },s,{timeout:15000});
  await page.waitForTimeout(1150);
}

// Exercise the two real play states on either side of the native modal
// menu. The stationary stick press does not change the intended camera.
async function touchSequence(page) {
  const cdp=await page.context().newCDPSession(page);
  const sprint=page.locator('.adventure-controls__sprint');
  async function check(step) {
    const handle=await page.waitForFunction(step=>window.__finalReview.touchStep(step),step,{timeout:4500});
    try {return await handle.jsonValue();}
    finally {await handle.dispose();}
  }
  async function exercise(step) {
    const {stick:[left,top,width,height]}=await check(step);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',
      touchPoints:[{id:1,x:left+width/2,y:top+height/2}]});
    try {await check(step+'Held');}
    finally {await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
    await page.waitForFunction(()=>!document.querySelector('.adventure-controls__stick[data-active="true"]'),
      null,{timeout:3500});
    await sprint.tap({timeout:3500});
    await check(step+'Run');
    await sprint.tap({timeout:3500});
    await check(step+'Idle');
  }
  try {
    await exercise('before');
    await menu(page,true);
    await check('open');
    // A real daytime selection dismisses this panel and keeps the scene
    // in the approved clock mode. Do not close it via a helper on failure.
    await page.locator('#world-weather-actions button[data-clock="day"]').tap({timeout:3500});
    await page.locator('.world__travel-toggle[aria-expanded="false"]:visible').waitFor({timeout:4500});
    await exercise('after');
    await menu(page,true);
    await page.locator('#world-travel-actions:visible').waitFor({timeout:5000});
  } finally {await cdp.detach();}
}

async function action(page,s) {
  if(s.action==='mount') {
    await menu(page,true);
    await page.getByRole('button',{name:/伙伴骑行|基座骑行/}).first().click();
    await page.locator('#world-travel-actions button').filter({hasText:'下坐骑'}).first()
      .waitFor({state:'attached',timeout:5000});
    await menu(page,false);
    await page.waitForTimeout(900);
  }
  if(s.action==='partner') {
    const party=page.locator('.field-party[aria-label="旅途小队"]:visible').first();
    const folded=party.locator('.field-party__fold[aria-expanded="false"]');
    if(await folded.isVisible()) await folded.click();
    const companion=party.locator('.field-pet[aria-pressed="true"]:visible').first();
    assert.equal(await companion.getAttribute('data-member'),s.partnerId,'Unexpected travelling partner');
    await companion.click();
    const open=page.locator('[data-open-gestures]:visible').first();
    await open.click({timeout:6000});
    await open.waitFor({state:'hidden',timeout:5000});
    await page.locator('.partner-gestures[open]').waitFor({timeout:5000});
  }
  // Opening the tray resumes follow mode, so set the close-up afterwards.
  if(s.eye) await page.evaluate(s=>{
    const p=window.__worldPerf,feet=[p.x,p.y,p.z];
    const point=v=>s.relative ? v.map((n,i)=>n+feet[i]) : v;
    window.__worldFrameCamera(point(s.eye),point(s.look));
  },s);
  if(s.action==='wild') {
    const lock=page.locator('.wild-meet-hud__lock:visible').first();
    await lock.click({timeout:12000});
    await page.locator('.wild-meet-hud__aim:visible').first().waitFor({timeout:5000});
  }
  if(s.action==='menu') await touchSequence(page);
  if(s.action==='partner') {
    await page.waitForFunction(id=>window.__worldPerf?.companionVisible &&
      window.__worldPerf?.travellerVisible && window.__finalView?.models?.companion===id,s.partnerId,{timeout:7000});
    assert(await page.evaluate(()=>'partnerPhase' in window.__worldPerf),'Exact partner phase telemetry required');
    await page.evaluate(s=>window.__finalReview.arm(s),s);
    await page.locator('.partner-gestures[open] [data-gesture="'+s.gesture+'"]').click();
  }
  await page.evaluate(show=>document.documentElement.toggleAttribute('data-review-canvas',!show),s.hud);
  if(s.action==='partner')return;
  await page.waitForTimeout(s.action==='lightning' ? 60 : 360);
  if(s.action==='flight') {
    await page.keyboard.press('e');
    await page.waitForFunction(()=>window.__worldPerf.gliding,null,{timeout:7000});
    await page.keyboard.down('Shift');
    await page.keyboard.down('w');
    if (s.verticalKey) await page.keyboard.down(s.verticalKey);
    await page.waitForTimeout(s.flightMs);
  }
}

// The probe holds only the accepted scene loop, never the browser's own RAF.
async function pose(page,s) {
  if (s.action!=='partner') await page.evaluate(s=>window.__finalReview.arm(s),s);
  let handle;
  try {
    handle=await page.waitForFunction(()=>window.__finalReview.poll(),null,
      {timeout:s.action==='flight' ? 3200 : s.action==='partner' ? s.durationMs+2000 : 18000});
    return await handle.jsonValue();
  } catch(e) {
    const status=await page.evaluate(()=>window.__finalReview.status()).catch(()=>null);
    throw new Error((status || 'Review pose')+' - '+e.message,{cause:e});
  } finally {await handle?.dispose();}
}

async function visitShots(url,shots,visit,numeric) {
  const { chromium }=await import('playwright');
  const browser=await chromium.launch({channel:'chrome'});
  const errors=[];
  let page,currentProfile;
  try {
    const cdp=await browser.newBrowserCDPSession();
    const {gpu}=await cdp.send('SystemInfo.getInfo');
    const adapter=gpu.auxAttributes.glRenderer;
    assert(adapter && !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(adapter),
      'Hardware WebGL required for final capture');
    const hardware={chrome:browser.version(),adapter};
    for (const s of shots) {
      const profile=['partner','wild'].includes(s.action) ? s.action : s.profile;
      let stage='entry',observed;
      try {
        if (profile!==currentProfile) {
          if (page) await page.context().close();
          page=undefined;
          await openPage(browser,url,profile,errors,created=>{page=created;});
          currentProfile=profile;
          await page.evaluate(()=>document.fonts.ready.then(()=>true));
        }
        stage='scene';
        await setScene(page,s);
        stage='action';
        await action(page,s);
        stage='pose';
        observed=await pose(page,s);
        assert.deepEqual(errors,[]);
        stage='record';
        await visit(page,s,{...hardware,observed,localFixture:profile},errors);
        assert.deepEqual(errors,[]);
        stage='release';
        await page.evaluate(()=>window.__finalReview.reset());
        if(s.action==='flight') {
          if (s.verticalKey) await page.keyboard.up(s.verticalKey);
          await page.keyboard.up('w');
          await page.keyboard.up('Shift');
        }
      } catch(e) {
        if (!numeric) throw new Error(s.id+' '+s.title+' - '+e.message,{cause:e});
        const detail=page && await page.evaluate(()=>window.__finalReview?.diagnostics()).catch(()=>null);
        const failure={stage,timeout:e.name==='TimeoutError' || e.cause?.name==='TimeoutError',
          browserErrors:errors.length,detail};
        // A failed pose can be paused, in a modal, or holding input keys.
        // Never reuse its tab or its diagnostics for the next independent pose.
        if (page) await page.context().close().catch(()=>{});
        page=currentProfile=undefined;
        errors.length=0;
        await numeric.fail(s,failure);
        if (!numeric.continueOnError) break;
        continue;
      }
      if (numeric) await numeric.pass(s,observed);
    }
  } finally { await browser.close(); }
}

// The numeric rehearsal has no access to a page or to image data in its callback.
export function probeShots(url,shots,report,{onFailure,continueOnError=false}={}) {
  const numeric={pass:report,continueOnError,fail:onFailure??((s,diagnostic)=>{
    throw new Error(s.id+' '+JSON.stringify(diagnostic));
  })};
  return visitShots(url,shots,async(page,s,{observed})=>{
    assert(await page.evaluate(frame=>window.__finalReview.unchanged(frame),observed.frame));
  },numeric);
}

export function captureShots(url,shots,save) {
  return visitShots(url,shots,async(page,s,data,errors)=>{
    const png=await page.screenshot({type:'png',scale:'device',fullPage:false});
    if (!await page.evaluate(frame=>window.__finalReview.unchanged(frame),data.observed.frame).catch(()=>false))
      errors.push('World changed during the single approved capture of '+s.id);
    await save(s,png,{...data,errors:[...errors]});
  });
}
