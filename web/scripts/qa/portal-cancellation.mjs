import { portalProgress } from './portal-progress.mjs';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const report={errors:[],runs:[]};
const browser=await chromium.launch({channel:'chrome'});
try{
  for(const touch of [false,true]){
    const viewport=touch?{width:844,height:390}:{width:1920,height:1080};
    const page=await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:1});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
    await page.addInitScript(({touch, path})=>{
      if(touch){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      if(!localStorage.getItem('mtlab.game.v1'))localStorage.setItem('mtlab.game.v1',JSON.stringify({
        xp:500,cores:0,talkedNpcs:{'npc-turing':true},
        ...path, defeatedEnemies:{'boss-entropy-overlord':true},
        companions:{seedbell:1,shale:1,swift:1},activeCompanion:'swift',
      }));
    },{touch,path:portalProgress('tide-echo-ruins')});
    const tag=touch?'touch':'desktop';
    const press=button=>touch?button.tap():button.click();
    const close=page.getByRole('group',{name:'秘境通行'}).getByRole('button',{name:'取消'});
    const hud=page.getByRole('region',{name:'秘境原位状态'});
    const shot=key=>page.screenshot({path:join(out,tag+'-'+key+'.png')});
    const boot=()=>page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
    const state=()=>page.evaluate(()=>{
      const {x,z,sanctuaryId}=window.__worldPerf;
      const {activeCompanion,xp,cores}=JSON.parse(localStorage.getItem('mtlab.game.v1'));
      return {x,z,sanctuaryId,activeCompanion,xp,cores};
    });
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await boot();
    assert.ok(await page.evaluate(()=>window.__worldPerf.gate1 && window.__worldPerf.gate2), 'Both gates must be open before approaching the portal');
    await page.evaluate(()=>window.__worldPlacePlayer(432,-62,0));
    const portal=page.locator('.world__interact-prompt').filter({hasText:'潮汐圣殿'});
    await portal.waitFor();
    // The prompt can be ready a tick before position telemetry. Never use
    // the previous camp coordinates as the pre-cancellation snapshot.
    await page.waitForFunction(()=>{
      const {x,z,sanctuaryId}=window.__worldPerf;
      return !sanctuaryId && Math.hypot(x-432,z+62)<.05;
    },null,{timeout:4000});
    const before=await state();
    // Capture the hit area in the same DOM update that shows the button.
    // Two separate Playwright locator calls can straddle a completed load.
    await page.evaluate(()=>{
      window.portalHit=new Promise(resolve=>{
        const observer=new MutationObserver(()=>{
          const b=document.querySelector('.world__crossing button');
          if(!b || b.textContent.trim()!=='取消')return;
          const {left,top,width,height}=b.getBoundingClientRect();
          if(!width || !height)return;
          const hit=[.2,.5,.8].every(x=>b.contains(document.elementFromPoint(left+x*width,top+.5*height)));
          observer.disconnect();
          clearTimeout(timer);
          resolve({x:left+width/2,y:top+height/2,hit});
        });
        const timer=setTimeout(()=>{observer.disconnect();resolve(null);},5000);
        observer.observe(document.body,{subtree:true,childList:true});
      });
    });
    await press(portal);
    const point=await page.evaluate(()=>window.portalHit);
    assert.ok(point,'Missing cancellable loading state');
    const {hit}=point;
    assert.ok(hit);
    if(touch)await page.touchscreen.tap(point.x,point.y);else await page.keyboard.press('Escape');
    await close.waitFor({state:'hidden'});
    await page.waitForTimeout(1100);
    const after=await state();
    await shot('cancelled');
    assert.deepEqual(after,before);
    await portal.waitFor({timeout:4000});
    await press(portal);
    await close.waitFor({timeout:4000});
    await shot('opening');
    await hud.waitFor({timeout:8000});
    await page.waitForFunction(()=>window.__worldPerf.sanctuaryId==='tide-echo-ruins');
    const entered=await state();
    assert.deepEqual([entered.x,entered.z],[0,50]);
    await shot('retry');
    await press(hud.getByRole('button',{name:'返回群岛'}));
    await page.waitForFunction(()=>window.__worldPerf.sanctuaryId===null);
    const back=await state();
    assert.ok(Math.hypot(back.x-432,back.z+58.8)<.15);
    await page.reload({waitUntil:'domcontentloaded'});
    await boot();
    await page.waitForTimeout(260);
    const reload=await state();
    assert.ok(Math.hypot(reload.x-back.x,reload.z-back.z)<.15);
    await shot('reload');
    // Stay near an unlocked gate until its background preparation finishes.
    // Include those outdoor frames in the evidence, not just a warmed tap.
    await page.evaluate(()=>{
      window.approachFrames=[];
      const frame=()=>{
        window.approachFrames.push(performance.now());
        if(window.approachFrames.length<360)requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      window.__worldPlacePlayer(-62,-94,0);
    });
    const cave=page.locator('.world__interact-prompt').filter({hasText:'萤晶洞窟'});
    await cave.waitFor({timeout:5000});
    await page.waitForTimeout(2100);
    await cave.evaluate(b=>b.addEventListener('pointerdown',()=>window.pressedAt=performance.now(),{once:true}));
    await press(cave);
    await hud.waitFor({timeout:7000});
    await page.waitForFunction(()=>window.__worldPerf.sanctuaryId==='dawn-cavern');
    const warm=await page.evaluate(()=>{
      const t=window.approachFrames;
      return {pointerToTelemetry:performance.now()-window.pressedAt,
        intervals:t.slice(1).map((v,i)=>v-t[i])};
    });
    assert.ok(warm.intervals.length>=10 && warm.pointerToTelemetry>=0);
    await shot('cave');
    const run={tag,hit,before,after,entered,back,reload,warm};
    report.runs.push(run);
    console.log(tag,'cancelled, entered, exited, reloaded',entered.x,entered.z,back.x,back.z);
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
}finally{
  await writeFile(join(out,'cancellation.json'),JSON.stringify(report,null,2));
  await browser.close();
}
