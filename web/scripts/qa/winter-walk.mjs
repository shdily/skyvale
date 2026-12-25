// The meadow uses the review pose, then a live walking input. The northern
// skyline is a fixed inspection view and makes no claim of reaching a summit.
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const report={errors:[],runs:[],frames:[]};
const browser=await chromium.launch({channel:'chrome'});
try{
  for(const low of [false,true]){
    const viewport=low?{width:844,height:390}:{width:1920,height:1080};
    const page=await browser.newPage({viewport,screen:viewport,hasTouch:low,isMobile:low,deviceScaleFactor:1});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error' || /GL_INVALID|SHADER ERROR|context lost/i.test(m.text()))report.errors.push(m.text())});
    await page.addInitScript(small=>{
      if(small){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
    },low);
    await page.goto(url+'#/world');
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:75000});
    const change=async weather=>{
      await page.evaluate(w=>window.__worldSetWeather(w,true),weather);
      await page.waitForFunction(w=>window.__worldPerf.weather===w,weather);
      await page.waitForTimeout(800);
    };
    const snap=async name=>{
      const id=(low?'low-':'full-')+name;
      const record=await page.evaluate(()=>{
        const {x,y,z,weather,active}=window.__worldPerf;
        return {x,y,z,weather,active};
      });
      report.runs.push({id,...record});
      await page.screenshot({path:join(out,id+'.png')});
      return record;
    };
    await page.evaluate(()=>window.__worldPlacePlayer(-33,62,-2.7,.08,8));
    await change('clear');
    const base=await snap('dry');
    await change('snow');
    const before=await snap('meadow');
    const times=await page.evaluate(async()=>{
      const frames=[];
      while(frames.length<121)frames.push(await new Promise(requestAnimationFrame));
      return frames.slice(1).map((t,i)=>t-frames[i]);
    });
    const sorted=[...times].sort((a,b)=>a-b);
    report.frames.push({low,fps:120000/times.reduce((a,b)=>a+b,0),p95:sorted[113],peak:sorted[119],times});
    assert.ok(Math.hypot(base.x-before.x,base.z-before.z)<.05);
    // Avoid including the key press delay in the stationary sample.
    await page.keyboard.down('w');
    try{
      await page.waitForFunction(p=>Math.hypot(p.x-window.__worldPerf.x,p.z-window.__worldPerf.z)>4,before,{timeout:5200});
    }finally{await page.keyboard.up('w')}
    await page.waitForTimeout(380);
    const near=await snap('bank');
    await page.keyboard.down('s');
    try{
      await page.waitForFunction(p=>Math.hypot(p.x-window.__worldPerf.x,p.z-window.__worldPerf.z)<.65,before,{timeout:5200});
    }finally{await page.keyboard.up('s')}
    await page.waitForTimeout(420);
    const back=await snap('return');
    console.log(low,Math.hypot(before.x-near.x,before.z-near.z),Math.hypot(before.x-back.x,before.z-back.z));
    await page.evaluate(()=>window.__worldPlacePlayer(-62,-91,0,.21,7));
    await page.waitForTimeout(700);
    await snap('arch');
    await page.evaluate(()=>window.__worldFrameCamera([-58,47,-141],[-42,59,-250]));
    await page.waitForTimeout(450);
    await snap('ridge');
    await page.evaluate(()=>window.__worldFrameCamera([160,75,-181],[171,45,-265]));
    await page.waitForTimeout(450);
    await snap('range');
    await change('clear');
    await snap('thaw');
    await page.close();
  }
  assert.equal(report.runs.length,16);
  assert.deepEqual(report.errors,[]);
}finally{
  await browser.close();
  await writeFile(join(out,'snow.json'),JSON.stringify(report,null,2));
}
