// Start on each approach in an existing save. From there only normal movement
// input can reach the lookout or return to the start. Leave HUD and motion on.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url,dir,save]=process.argv.slice(2);
assert.ok(url && dir && save,'gorge-walk.mjs URL OUT STORAGE_STATE');
const storageState=JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin=new URL(url).origin;
await mkdir(dir,{recursive:true});
const report={errors:[],assets:[],routes:[]};
const routes=[
  ['mirror',194,193.2,206,232],
  ['golden',-41,201,-53,225],
  ['coast',444,201,455,226],
];
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const compact of [false,true]) {
    const page=await browser.newPage({storageState,deviceScaleFactor:1,
      viewport:compact?{width:844,height:390}:{width:1920,height:1080}});
    if (compact) await page.addInitScript(()=>{
      Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
    });
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if (m.type()==='error') report.errors.push(m.text());});
    page.on('response',r=>{
      if (r.status()>=400) report.errors.push([r.status(),r.url()]);
      if (/\.(glb|gltf|obj|fbx|hdr|exr|ktx2|jpe?g|webp|png)(\?|$)/i.test(r.url())) report.assets.push(r.url());
    });
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
    const where=()=>page.evaluate(()=>{
      const {x,y,z,weather,sanctuaryId}=window.__worldPerf;
      return {x,y,z,weather,sanctuaryId};
    });
    const weather=compact?'rain':'clear';
    for (const [region,x,z,endX,endZ] of routes) {
      const name=region+'-'+weather;
      const yaw=Math.atan2(endX-x,endZ-z);
      await page.evaluate(([x,z,yaw,weather])=>{
        window.__worldSetWeather(weather,true);
        window.__worldPlacePlayer(x,z,yaw,.22,8);
      },[x,z,yaw,weather]);
      await page.waitForTimeout(600);
      const route={name,compact,from:await where(),steps:[]};
      report.routes.push(route);
      const capture=step=>page.screenshot({path:join(dir,name+'-'+step+'.png')});
      await capture('approach');
      for (const [step,key,tx,tz] of [['vista','s',endX,endZ],['return','w',x,z]]) {
        const samples=[];
        const started=Date.now();
        await page.keyboard.down(key);
        try {
          while (Date.now()-started < 12500) {
            const p=await where();
            samples.push(p);
            if (Math.hypot(tx-p.x,tz-p.z)<1.3) break;
            await page.waitForTimeout(130);
          }
        } finally { await page.keyboard.up(key); }
        await page.waitForTimeout(480);
        const end=await where();
        await capture(step);
        const distance=Math.hypot(tx-end.x,tz-end.z);
        const passed=distance<2 && samples.length>3 && [end,...samples].every(p=>
          [p.x,p.y,p.z].every(Number.isFinite) && p.weather===weather && !p.sanctuaryId);
        route.steps.push({step,passed,end,distance,samples});
        console.log(name,step,passed,JSON.stringify(end),distance.toFixed(2));
        if (!passed) break;
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
  await writeFile(join(dir,'walk.json'),JSON.stringify(report,null,2));
}
assert.deepEqual(report.errors,[]);
assert.ok(report.routes.length===routes.length*2 && report.routes.every(r=>r.steps.length===2 && r.steps.every(s=>s.passed)));
