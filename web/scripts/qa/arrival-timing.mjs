// Local cold profile. Separate transfer, first paint, WebGL creation and map input.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [url,out,mode='desktop']=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
const mobile=mode==='touch';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const test={mode,errors:[],menu:[]};
try {
  const viewport=mobile?{width:844,height:390}:{width:1280,height:720};
  const page=await browser.newPage({viewport,screen:viewport,isMobile:mobile,hasTouch:mobile});
  page.on('pageerror',e=>test.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')test.errors.push(m.text().slice(0,350))});
  await page.addInitScript(()=>{
    const a=window.times={contexts:[],events:[],tasks:[],stages:[]};
    const now=()=>Math.round(performance.now());
    let stage='';
    new MutationObserver(()=>{
      const t=document.querySelector('.world__loading [role=progressbar]')?.ariaValueNow;
      if(t && stage!==t){a.stages.push([t,now()]);stage=t;}
    }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-valuenow']});
    const old=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(...params) {
      const start=now();
      const result=old.apply(this,params);
      const end=now();
      if(end-start>2||params[0]==='webgl2')a.contexts.push([params[0],start,end,this.width,this.height]);
      return result;
    };
    const observe=(type,fn)=>new PerformanceObserver(l=>l.getEntries().forEach(fn)).observe({type,buffered:true,durationThreshold:16});
    observe('longtask',e=>a.tasks.push([Math.round(e.startTime),Math.round(e.duration)]));
    observe('event',e=>{
      if(!e.interactionId)return;
      const t=e.target?.closest?.('button');
      a.events.push([e.name,t?.ariaLabel||t?.textContent||e.target?.nodeName,Math.round(e.startTime),e.duration,
          Math.round(e.processingStart-e.startTime), Math.round(e.processingEnd-e.processingStart)]);
    });
  });
  await page.goto(url+'#/world',{waitUntil:'commit'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf&&!document.querySelector('.world__loading'),null,{timeout:90000});
  const use=l=>mobile?l.tap():l.click();
  for(let i=0;i<3;i++){
    const toggle=page.locator('.world__travel-toggle');
    if(await toggle.isVisible() && await toggle.getAttribute('aria-expanded')!=='true')await use(toggle);
    await page.waitForTimeout(200);
    const start=await page.evaluate(()=>performance.now());
    await use(page.getByRole('button',{name:/^旅图\s*\(/}));
    await page.locator('.travel-chart__paper canvas[data-painted=true]').waitFor();
    test.menu.push(Math.round(await page.evaluate(()=>performance.now())-start));
    await page.waitForTimeout(250);
    await use(page.getByRole('button',{name:'关闭旅图'}));
    await page.waitForTimeout(400);
  }
  Object.assign(test,await page.evaluate(()=>({
    ...window.times,paint:performance.getEntriesByType('paint').map(e=>Math.round(e.startTime)),
    response:performance.getEntriesByType('navigation')[0].responseEnd,
    network:performance.getEntriesByType('resource').map(r=>[r.name.split('/').at(-1),Math.round(r.startTime),Math.round(r.responseEnd),r.encodedBodySize])
  })));
  assert.deepEqual(test.errors,[]);
  console.log(mode,test.menu,test.paint,test.contexts.slice(0,3),test.events.filter(e=>e[0]==='click'));
}finally{
  await writeFile(join(out,mode+'.json'),JSON.stringify(test,null,2));
  await browser.close();
}
