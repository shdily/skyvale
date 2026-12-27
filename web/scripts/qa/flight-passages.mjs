// Use a fresh local profile. All interactions go through the real map, keyboard or touch controls.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
const [url,dir,mode='touch'] = process.argv.slice(2);
assert.ok(['127.0.0.1','localhost',...Object.values(networkInterfaces()).flat().map(n=>n.address)].includes(new URL(url).hostname));
const touch=mode!=='desktop';
// The preview server defaults to an unlocked playtest. Select the save
// explicitly so the locked-destination assertion also covers normal saves.
const entry=new URL(url);
const playtest=entry.searchParams.get('playtest')==='1';
entry.searchParams.set('playtest',playtest?'1':'0');
entry.hash='/world';
const viewport=touch?{width:844,height:390}:{width:1280,height:720};
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={mode,playtest,viewport,errors:[],flight:[],passed:false};
try {
  const page=await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:1});
  page.setDefaultTimeout(13000);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,400))});
  await page.addInitScript(()=>{
    localStorage.setItem('mtlab.game.v1',JSON.stringify({xp:500,cores:0,talkedNpcs:{'npc-turing':true},companions:{foundation:1,kite:1},activeCompanion:'kite'}));
    window.stages=[];window.events=[];
    new PerformanceObserver(list=>{ for(const e of list.getEntries())if(e.interactionId)
      window.events.push([e.name,e.duration,e.target?.className?.toString()]); }).observe({type:'event',durationThreshold:16});
    new MutationObserver(()=>{
      const n=document.querySelector('.world__loading [role=progressbar]');
      if(n && window.stages.at(-1)?.[0]!==n.ariaValueNow)window.stages.push([n.ariaValueNow,Math.round(performance.now())]);
    }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-valuenow']});
  });
  const shot=async k=>{
    await page.screenshot({path:join(dir,k+'.png')});
    await writeFile(join(dir,k+'.yml'),await page.locator('body').ariaSnapshot());
  };
  const press=async l=>touch?l.tap():l.click();
  const state=()=>page.evaluate(()=>{
    const {stamina,gliding,landing,x,y,z}=window.__worldPerf;
    return {stamina,gliding,landing,x,y,z,t:performance.now()};
  });
  await page.goto(entry.href,{waitUntil:'commit'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf && !document.querySelector('.world__loading'),null,{timeout:90000});
  report.start=await page.evaluate(()=>({
    paint:performance.getEntriesByType('paint').map(e=>[e.name,e.startTime]),stages:window.stages,
    bytes:performance.getEntriesByType('resource').reduce((a,e)=>a+e.encodedBodySize,0),
    training:performance.getEntriesByType('resource').filter(e=>/mnistTrainer/.test(e.name)).map(e=>e.name)
  }));
  console.log('start',report.start);
  await shot('ready');
  assert.equal(await page.locator('.world[data-playtest]').count(),playtest?1:0);
  const map=async()=>{
    const t=page.locator('.world__travel-toggle');
    if(await t.isVisible()&&await t.getAttribute('aria-expanded')!=='true')await press(t);
    await press(page.locator('.world__log-toggle'));
    await page.locator('.travel-chart__scroll').waitFor();
  };
  await map();
  const pin=id=>page.locator('[data-site="'+id+'"]');
  const warp=page.locator('.travel-chart__warp');
  await press(pin('vista-mirror-falls'));
  await shot('gate');
  report.gateLocked=await warp.isDisabled();
  assert.equal(report.gateLocked,!playtest);
  await press(pin('vista-golden-rim'));
  if(!touch) { await page.locator('.travel-chart__actions button').first().focus(); await page.keyboard.press('Tab'); }
  await shot('map');
  report.pin=await page.locator('.travel-chart__destination').innerText();
  report.before=await state();
  if(touch) await press(warp); else await page.keyboard.press('Enter');
  await page.locator('#travel-log').waitFor({state:'hidden'});
  await page.waitForTimeout(800);
  report.arrival=await state();
  await shot('arrived');
  assert.equal(await page.locator('.world__travel-toggle[aria-expanded=true]').count(),0);
  assert.ok(Math.hypot(report.arrival.x+53,report.arrival.z-225)<5);
  const ability=page.locator('.world__companion-actions .world__companion-ability');
  const ride=()=>touch?press(ability):page.keyboard.press('e');
  await page.evaluate(()=>window.__worldPlacePlayer(-53,227,0,.12,8));
  await page.waitForTimeout(500);
  await ride();
  await page.waitForFunction(()=>window.__worldPerf.gliding);
  await page.waitForTimeout(1850);
  report.flight.push(await state());
  await shot('air');
  // Opening the map in flight should suspend the same ride, neither
  // spending stamina behind the chart nor forcing a landing on close.
  await press(page.locator('.chart-shortcut'));
  await page.locator('.travel-chart__scroll').waitFor();
  const paused=await state();
  await page.waitForTimeout(500);
  const still=await state();
  assert.ok(paused.gliding && still.gliding && !still.landing);
  for(const key of ['x','y','z','stamina']) assert.equal(still[key],paused[key],key);
  await press(page.getByRole('button',{name:'关闭旅图'}));
  await page.waitForFunction(amount=>window.__worldPerf.stamina<amount,still.stamina);
  await ride();
  await page.waitForFunction(()=>!window.__worldPerf.gliding);
  report.manual=await state();
  await page.waitForTimeout(1500);
  await ride();
  await page.waitForFunction(()=>window.__worldPerf.gliding);
  if(touch){
    await page.waitForTimeout(3600);
    await ride();
  } else {
    for(let k=0;k<70;k++) {
      await page.waitForTimeout(1000);
      const pos=await state();report.flight.push(pos);
      if(k===9)await shot('cruise');
      if(!pos.gliding)break;
    }
    assert.ok(report.flight.some(r=>r.stamina<.045));
    assert.ok(report.flight.length>20);
  }
  await page.waitForFunction(()=>!window.__worldPerf.gliding);
  report.landed=await state();
  await shot('ground');
  await page.waitForFunction(()=>window.__worldPerf.stamina===1,null,{timeout:22000});
  report.restored=await state();
  await ride();await page.waitForFunction(()=>window.__worldPerf.gliding);
  report.events=await page.evaluate(()=>window.events);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} finally {
  await writeFile(join(dir,'test.json'),JSON.stringify(report,null,2));
  await browser.close();
}
