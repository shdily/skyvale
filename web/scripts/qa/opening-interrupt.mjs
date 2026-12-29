// Interrupt real preparation after the terrain has registered its teardown.
// A legacy bookmark now keeps the active world, including during startup.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url,dir]=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
await mkdir(dir,{recursive:true});
const faultMessage='QA interrupted the second outdoor shader batch';
const report={errors:[],sessions:[],bookmarks:[],expectedErrors:0};
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  page.on('pageerror',e=>report.errors.push(e.message));
  const errors=[];
  page.on('console',m=>{
    if(m.type()!=='error')return;
    errors.push((async()=>{
      const args=m.args();
      if(args.length===3 && await args[0].jsonValue()==='Skyvale asset failed' &&
        await args[1].jsonValue()==='world' &&
        await args[2].evaluate((error,text)=>error instanceof Error && error===window.openingFault &&
          error.message===text,faultMessage)){
        report.expectedErrors++;
      }else report.errors.push(m.text());
    })().catch(()=>report.errors.push(m.text())));
  });
  await page.addInitScript(message=>{
    const marker='qa.opening-interrupt.retry';
    const inject=!sessionStorage.getItem(marker);
    window.log=[];
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const compile=r.compile,render=r.render,release=r.forceContextLoss;
      let item,armed=false;
      r.compile=function(){
        if(armed && inject && !item.interrupted){
          // On the next batch startWorld already owns releaseTerrain. Do not
          // throw inside the first link, before that handoff has occurred.
          item.interrupted=true;
          item.progress=Number(document.querySelector('.world__loading [role=progressbar]')?.getAttribute('aria-valuenow'));
          sessionStorage.setItem(marker,'1');
          window.openingFault=new Error(message);
          throw window.openingFault;
        }
        const v=compile.apply(this,arguments);
        if(!item && r.domElement.matches('.world__canvas canvas')){
          item={draws:0,releases:0,after:0,covered:!!r.domElement.closest('[inert]')};
          window.log.push(item);
          window.firstCanvas=r.domElement;
          queueMicrotask(()=>{
            if(inject)armed=true;
            else location.hash='#/start';
          });
        }
        return v;
      };
      r.render=function(){
        if(item){item.draws++;if(item.releases)item.after++;}
        return render.apply(this,arguments);
      };
      r.forceContextLoss=function(){if(item)item.releases++;return release.apply(this,arguments);};
    });
  },faultMessage);
  await page.goto(new URL('#/world',url).href,{waitUntil:'commit'});
  const retry=page.getByRole('button',{name:'重新进入',exact:true});
  await retry.waitFor({timeout:90000});
  await page.waitForFunction(()=>window.log[0]?.releases===1 &&
    !document.querySelector('.world__loading,.world__canvas') && !window.firstCanvas.isConnected);
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const failed=await page.evaluate(()=>({origin:performance.timeOrigin,log:window.log}));
  assert.equal(failed.log.length,1);
  const first=failed.log[0];
  report.sessions.push(first);
  assert.ok(first.interrupted && first.covered && first.progress>=58 && first.progress<84);
  assert.equal(first.draws,0);
  assert.equal(first.releases,1);
  assert.equal(first.after,0);
  await Promise.all(errors);
  assert.equal(report.expectedErrors,1);
  assert.deepEqual(report.errors,[]);

  await retry.tap();
  await page.waitForFunction(origin=>performance.timeOrigin!==origin && location.hash==='#/start' &&
    document.querySelector('.world[inert] .world__canvas canvas') &&
    Number(document.querySelector('.world__loading [role=progressbar]')?.getAttribute('aria-valuenow'))>=84,
    failed.origin,{timeout:90000});
  // A global listener can receive keys even while the opening owns input.
  await page.keyboard.press('m');
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  report.chartDuringLoading=await page.locator('#travel-log:visible').count();
  assert.equal(report.chartDuringLoading,0,'Travel chart opened behind the loading scene');
  await page.waitForFunction(()=>window.log.length===1 && window.log[0].draws>1 &&
    !document.querySelector('.world__loading,.world[inert]') && window.__worldPerf?.active>0,null,{timeout:90000});
  assert.equal(await page.locator('#travel-log:visible').count(),0,'Deferred action leaked into play');
  await page.keyboard.press('m');
  await page.locator('#travel-log').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#travel-log').waitFor({state:'hidden'});

  const origin=await page.evaluate(()=>performance.timeOrigin);
  const menu=page.locator('.world__travel-toggle');
  for(const hash of ['#/world','#/start']){
    await menu.tap();
    await page.locator('.world__travel-toggle[aria-expanded=true]').waitFor();
    const draws=await page.evaluate(value=>{
      location.hash=value;
      return window.log[0].draws;
    },hash);
    await page.waitForURL(url=>url.hash===hash);
    assert.equal(await menu.getAttribute('aria-expanded'),'true');
    await menu.tap();
    await page.waitForFunction(count=>window.log[0].draws>count+1 &&
      document.querySelector('.world__travel-toggle')?.getAttribute('aria-expanded')==='false',draws);
    const state=await page.evaluate(()=>({origin:performance.timeOrigin,hash:location.hash,
      retained:window.firstCanvas===document.querySelector('.world__canvas canvas'),
      count:window.log.length,active:window.__worldPerf.active,draws:window.log[0].draws}));
    report.bookmarks.push(state);
    assert.equal(state.hash,hash);
    assert.equal(state.origin,origin);
    assert.equal(state.count,1);
    assert.ok(state.retained && state.active>0);
  }
  const live=await page.evaluate(()=>window.log[0]);
  report.sessions.push(live);
  assert.equal(report.sessions.length,2);
  assert.equal(report.bookmarks.length,2);
  assert.ok(live.covered && live.draws>1);
  assert.equal(live.releases,0);
  assert.equal(live.after,0);
  await Promise.all(errors);
  assert.equal(report.expectedErrors,1);
  assert.deepEqual(report.errors,[]);
} finally {
  await writeFile(join(dir,'sessions.json'),JSON.stringify(report,null,2));
  await browser.close();
}
