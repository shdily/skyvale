// Abort after the first terrain link, before the first world submission.
// Exercise the hash router so a cached return reuses the same document.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url,dir]=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
await mkdir(dir,{recursive:true});
const report={errors:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  await page.addInitScript(()=>{
    window.log=[];
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const compile=r.compile,render=r.render,release=r.forceContextLoss;
      let item;
      r.compile=function(){
        const v=compile.apply(this,arguments);
        if(!item && r.domElement.matches('.world__canvas canvas')) {
          item={draws:0,released:false,after:0,covered:!!r.domElement.closest('[inert]')};
          window.log.push(item);
          if(window.log.length===1)queueMicrotask(()=>{location.hash='#/start';});
        }
        return v;
      };
      r.render=function(){
        if(item){item.draws++;if(item.released)item.after++;}
        return render.apply(this,arguments);
      };
      r.forceContextLoss=function(){if(item)item.released=true;return release.apply(this,arguments);};
    });
  });
  await page.goto(new URL('#/world',url).href,{waitUntil:'commit'});
  const leave=()=>page.waitForFunction(()=>location.hash==='#/start' &&
    window.log.at(-1)?.released && !document.querySelector('.world__loading,.world__canvas'));
  await leave();
  for(let i=0;i<2;i++){
    await page.evaluate(()=>{location.hash='#/world';});
    if(i===0){
      await page.waitForFunction(()=>document.querySelector('.world[inert] .world__canvas canvas') &&
        Number(document.querySelector('.world__loading [role=progressbar]')?.getAttribute('aria-valuenow'))>=84);
      // A global listener can receive keys even while the overlay owns focus.
      await page.keyboard.press('m');
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      report.chartDuringLoading=await page.locator('#travel-log:visible').count();
      assert.equal(report.chartDuringLoading,0,'Travel chart opened behind the loading scene');
    }
    await page.waitForFunction(expected=>window.log.length===expected && window.log.at(-1).draws>1 &&
      !document.querySelector('.world__loading,.world[inert]') && window.__worldPerf?.active>0, i+2);
    assert.equal(await page.locator('#travel-log:visible').count(),0,'Deferred action leaked into play');
    if(i===0){
      await page.keyboard.press('m');
      await page.locator('#travel-log').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#travel-log').waitFor({state:'hidden'});
    }
    await page.locator('.world__travel-toggle').tap();
    await page.waitForFunction(()=>document.querySelector('.world__travel-toggle')?.getAttribute('aria-expanded')==='true');
    await page.evaluate(()=>{location.hash='#/start';});
    await leave();
  }
  report.sessions=await page.evaluate(()=>window.log);
  assert.equal(report.sessions.length,3);
  assert.equal(report.sessions[0].draws,0);
  for(const entry of report.sessions){
    assert.ok(entry.covered && entry.released);
    assert.equal(entry.after,0);
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await writeFile(join(dir,'sessions.json'),JSON.stringify(report,null,2));
  await browser.close();
}
