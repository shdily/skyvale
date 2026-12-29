// Request a distant room immediately before a game frame. React has not
// committed the loading overlay yet. Range eviction must ignore this transfer.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],attempts:[]};
try {
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error')report.errors.push(msg.text());});
  await page.addInitScript(()=>{
    const frame=window.requestAnimationFrame.bind(window);
    let activeFrame,gameFrame,remaining=0;
    // Identify the game callback by the public telemetry tick. Hold just
    // two frames for 52 ms each, so the second spans the 80 ms HUD timer.
    window.watchHud=()=>{
      const perf=window.__worldPerf;
      // The position is a live getter. Keep it intact and intercept the
      // count that is still assigned during each outdoor HUD update.
      let value=perf.active;
      Object.defineProperty(perf,'active',{configurable:true,enumerable:true,get:()=>value,set:next=>{
        value=next;
        if(window.transferAtFrameStart && !remaining){
          gameFrame=activeFrame;
          remaining=2;
        }
      }});
    };
    window.requestAnimationFrame=callback=>frame(t=>{
      const id=window.transferAtFrameStart;
      activeFrame=callback;
      if(id && remaining && callback===gameFrame){
        const until=performance.now()+52;
        while(performance.now()<until) { /* simulate a slow frame */ }
        window.stalledFrames++;
        if(--remaining===0){
          window.transferAtFrameStart=null;
          window.__worldEnterSanctuary(id,true);
        }
      }
      callback(t);
    });
  });
  await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
  await page.evaluate(()=>window.watchHud());
  for(const id of ['tide-echo-ruins','dawn-cavern','waterfall-grotto','mirror-illusion','tide-echo-ruins']){
    await page.evaluate(()=>{
      window.__worldPlacePlayer(-87,10,1.57);
    });
    await page.waitForFunction(()=>Math.hypot(window.__worldPerf.x+87,window.__worldPerf.z-10)<1);
    const result=await page.evaluate(async id=>{
      const start=performance.now();
      window.stalledFrames=0;
      window.transferAtFrameStart=id;
      let frames=0;
      do{
        await new Promise(requestAnimationFrame);
        frames++;
      }while(window.__worldPerf.sanctuaryId!==id && performance.now()-start<6000);
      return {id,frames,stalled:window.stalledFrames,entered:window.__worldPerf.sanctuaryId,elapsed:performance.now()-start,
        pending:!!document.querySelector('.world__crossing')};
    },id);
    report.attempts.push(result);
    console.log(result);
    if(id!==result.entered)await page.screenshot({path:join(out,'stalled.png')});
    assert.equal(result.stalled,2,'transfer must straddle two simulated slow frames');
    assert.equal(result.entered,id);
    await page.evaluate(()=>window.__worldExitSanctuary());
    await page.waitForFunction(()=>window.__worldPerf.sanctuaryId===null,null,{timeout:8000});
  }
  assert.deepEqual(report.errors,[]);
}finally{
  await writeFile(join(out,'race.json'),JSON.stringify(report,null,2));
  await browser.close();
}
