// Browser-only entry point. The inventory, metadata check and assembler never
// import this file. One capture call per approved pose, no polling by image.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

function observeWorld() {
  window.__THREE_DEVTOOLS__=new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if (!r.isWebGLRenderer) return;
    const render=r.render, direct=r.renderBufferDirect;
    let primary, camera, current, lastFrame=0;
    r.render=function(scene,view){
      const target=r.getRenderTarget();
      const world=target?.depthTexture && view.isPerspectiveCamera && target.texture.type===1016 &&
        target.width===r.domElement.width && target.height===r.domElement.height &&
        r.domElement.matches('.world__canvas canvas');
      if (world) {
        primary=target;
        camera=view;
        current={frame:++lastFrame,models:{},wake:false,lightning:false,fireworks:null,treasure:false,
          buffer:[target.width,target.height,target.samples],shadows:r.shadowMap.enabled};
      }
      const result=render.apply(this,arguments);
      if (world) {
        current.eye=camera.position.toArray();
        current.quaternion=camera.quaternion.toArray();
        current.fov=camera.fov;
        current.at=performance.now();
        const p=window.__worldPerf;
        if (p?.partnerAction && p.partnerId) {
          current.partner={id:p.partnerId,action:p.partnerAction,phase:p.partnerPhase,
            travellerVisible:p.travellerVisible,companionVisible:p.companionVisible};
        }
        window.__finalView=current;
        primary=undefined;
      }
      return result;
    };
    r.renderBufferDirect=function(view,scene,geometry,material,mesh) {
      if (!primary || view!==camera || r.getRenderTarget()!==primary) return direct.apply(this,arguments);
      const before=r.info.render.calls, result=direct.apply(this,arguments);
      if (r.info.render.calls<=before) return result;
      const model=mesh.userData?.hdEntity;
      if (mesh.name==='flight-condensation') current.wake=true;
      if (mesh.isPoints && geometry.attributes?.spark && material.uniforms?.uClock) current.fireworks=material.uniforms.uClock.value%10.5;
      for(let node=mesh;node;node=node.parent) {
        const n=node.name;
        if(n==='offshore-discharge' || n==='storm-discharge') current.lightning=true;
        if(n==='chart-harbor') current.treasure=true;
        if (!model) continue;
        if (n==='adventurer_asset') current.models.hero=model;
        if (n==='model-companion') current.models.companion=model;
        if (n==='foundation-companion') current.models.mount=model;
        if (n==='野外伙伴') current.models.wild=model;
      }
      return result;
    };
  });
}

async function openPage(browser,url,profile,errors) {
  const touch=profile==='touch',viewport=touch ? {width:932,height:430} : {width:1920,height:1080};
  const page=await browser.newPage({viewport,screen:viewport,deviceScaleFactor:touch?3:1,
    isMobile:touch,hasTouch:touch,reducedMotion:'no-preference'});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{
    if(m.type()==='error'||/GL_INVALID|context lost|GL_OUT_OF_MEMORY/i.test(m.text()))errors.push(m.text().slice(0,500));
  });
  await page.addInitScript(observeWorld);
  if (profile==='partner') await page.addInitScript(()=>{
    localStorage.setItem('mtlab.game.v1',JSON.stringify({xp:500,cores:0,
      companions:{moss:2,echo:2,foundation:1},activeCompanion:'moss'}));
  });
  if (profile==='wild') await page.clock.setFixedTime(new Date('2026-04-02T06:20:00'));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__finalView &&
    window.__worldPerf?.active>0 && !document.querySelector('.world__loading'),null,{timeout:180000});
  const entry=await page.evaluate(()=>{
    const root=document.querySelector('.world');
    return {mode:root.dataset.gameMode,tier:root.dataset.assetTier,playtest:root.dataset.playtest==='true',
      touch:matchMedia('(pointer: coarse)').matches,root:location.href};
  });
  assert.deepEqual(entry,{mode:'adventure',tier:'hd-only',playtest:false,touch,root:url});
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
  if(s.action==='menu') {
    await menu(page,true);
    await page.locator('#world-travel-actions:visible').waitFor({timeout:5000});
  }
  if(s.action==='partner') {
    await page.waitForFunction(id=>window.__worldPerf?.companionVisible &&
      window.__worldPerf?.travellerVisible && window.__finalView?.models?.companion===id,s.partnerId,{timeout:7000});
    assert(await page.evaluate(()=>'partnerPhase' in window.__worldPerf),'Exact partner phase telemetry required');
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

// Observe a real draw and actual game state before pressing the shutter.
// The recorded pose is evidence of submission, not a substitute for visual review.
async function pose(page,s) {
  const handle=await page.waitForFunction(s=>{
    const v=window.__finalView,p=window.__worldPerf;
    if(!v || !v.shadows || !p.active || document.querySelector('.world__loading')) return;
    if(s.hero && !v.models.hero) return;
    if(s.action==='flight' && !(p.gliding && p.boosting && p.speed>19.8 && v.wake)) return;
    if(s.verticalKey==='Space' && !(p.climbing && p.flightPose?.verticalSpeed>0)) return;
    if(s.verticalKey==='Control' && !(p.flightPose?.dive>.3 && p.flightPose.height<4.5)) return;
    if(s.id==='D03' && p.flightPose?.phase!=='glide') return;
    if(s.action==='mount' && !v.models.mount) return;
    let partner;
    if(s.action==='partner') {
      const cue=v.partner;
      if (!cue || cue.action!==s.gesture || cue.id!==s.partnerId || !cue.travellerVisible ||
        !cue.companionVisible || v.models.companion!==s.partnerId || !v.models.hero) return;
      const phase=cue.phase;
      if (!Number.isFinite(phase) || phase<s.contact[0] || phase>s.contact[1]) return;
      partner={...cue,source:'partnerPhase'};
    }
    if(s.action==='lightning' && !v.lightning) return;
    if(s.action==='fireworks' && !(v.fireworks>=8.18 && v.fireworks<=8.85)) return;
    if(s.action==='wild' && (!v.treasure ||
      !document.querySelector('.wild-meet-hud__lock[aria-pressed="true"]') ||
      !document.querySelector('.wild-meet-hud__aim')?.getClientRects().length)) return;
    if(s.action==='menu' && !document.querySelector('.world__travel-toggle[aria-expanded="true"]')) return;
    if(p.clock!==s.clock || (s.weather!=='regional' && p.weather!==s.weather)) return;
    return {...v,position:[p.x,p.y,p.z],heading:p.heading,speed:p.speed,boosting:p.boosting,
      gliding:p.gliding,flightPhase:p.flightPose?.phase,altitude:p.flightPose?.height,
      verticalSpeed:p.flightPose?.verticalSpeed,partner,
      clock:p.clock,weather:p.weather,district:p.district,moonlight:p.moonlight,
      viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,
      label:s.action==='wild' ? document.querySelector('.wild-meet-hud__lock').textContent : undefined};
  },s,{timeout:s.action==='flight' ? 3200 : s.action==='partner' ? s.durationMs+2000 : 18000});
  try {return await handle.jsonValue();}
  finally {await handle.dispose();}
}

export async function captureShots(url,shots,save) {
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
      if (profile!==currentProfile) {
        if (page) await page.context().close();
        page=await openPage(browser,url,profile,errors);
        currentProfile=profile;
        await page.evaluate(()=>document.fonts.ready.then(()=>true));
      }
      try {
        await setScene(page,s);
        await action(page,s);
        const observed=await pose(page,s);
        assert.deepEqual(errors,[]);
        const png=await page.screenshot({type:'png',scale:'device',fullPage:false});
        await save(s,png,{...hardware,observed,localFixture:profile,errors:[...errors]});
        assert.deepEqual(errors,[]);
      } catch(e) {
        throw new Error(s.id+' '+s.title+' - '+e.message,{cause:e});
      } finally {
        if(s.action==='flight') {
          if (s.verticalKey) await page.keyboard.up(s.verticalKey);
          await page.keyboard.up('w');
          await page.keyboard.up('Shift');
        }
      }
    }
  } finally { await browser.close(); }
}
