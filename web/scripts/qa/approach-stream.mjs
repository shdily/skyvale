import { portalProgress } from './portal-progress.mjs';
// Look for an idle request ahead of the old 36-unit boundary, followed by
// actual shader submissions for the pending room. No direct entry calls.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],runs:[]};
try {
  for (const compact of [false,true]) {
    const page=await browser.newPage({viewport:compact?{width:844,height:390}:{width:1920,height:1080},
      hasTouch:compact,isMobile:compact,deviceScaleFactor:compact?3:1});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
    await page.addInitScript(({compact, path})=>{
      if(compact){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      localStorage.setItem('mtlab.game.v1',JSON.stringify({
        xp:500,cores:0,talkedNpcs:{'npc-turing':true},
        ...path, defeatedEnemies:{'boss-entropy-overlord':true},
        companions:{seedbell:1,shale:1,swift:1},activeCompanion:'swift',
      }));
      window.trace=[];
      const note=event=>{
        const p=window.__worldPerf;
        if(window.tracking&&p)window.trace.push({event,walking:!!window.walking,t:performance.now(),x:p.x,z:p.z,
          distance:Math.hypot(p.x+62,p.z+96),room:p.sanctuaryId});
      };
      const idle=window.requestIdleCallback.bind(window);
      window.requestIdleCallback=(f,options)=>{
        if(options?.timeout===400)note('scheduled');
        return idle(f,options);
      };
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const compile=r.compile;
        r.compile=function(...args){note('compile');return compile.apply(this,args);};
      });
    },{compact,path:portalProgress('tide-echo-ruins')});
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
    assert.ok(await page.evaluate(()=>window.__worldPerf.gate1 && window.__worldPerf.gate2), 'Both gates must be open before approaching the portal');
    await page.evaluate(()=>window.__worldPlacePlayer(-14,-96,Math.PI/2,.14,8));
    await page.waitForTimeout(650);
    await page.evaluate(()=>{window.tracking=true;window.walking=true});
    await page.keyboard.down('w');
    try {
      await page.waitForTimeout(2800);
      console.log(await page.evaluate(()=>[window.__worldPerf.x,window.__worldPerf.z,window.trace.length]));
    } finally {await page.evaluate(()=>{window.walking=false});await page.keyboard.up('w');}
    await page.waitForTimeout(1100);
    const events=await page.evaluate(()=>window.trace);
    report.runs.push({compact,events});
    await page.screenshot({path:join(out,compact?'compact.png':'full.png')});
    await page.close();
    console.log(compact,events[0],events.filter(e=>e.event==='compile').length);
    assert.ok(events.some(e=>e.event==='scheduled'&&e.distance>36&&e.distance<58));
    assert.ok(events.some(e=>e.event==='compile')&&events.every(e=>!e.room));
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await browser.close();
  await writeFile(join(out,'approach.json'),JSON.stringify(report,null,2));
}
