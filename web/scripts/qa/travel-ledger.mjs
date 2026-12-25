import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const [url,out,flag]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const report={errors:[],views:[]};
const b=await chromium.launch({channel:'chrome'});
try {
  for(const [width,height] of [[568,320],[640,360],[667,375],[844,390],[1280,720]]){
    const touch=width<1000;
    const p=await b.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch});
    p.setDefaultTimeout(6500);
    p.on('pageerror',e=>report.errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
    await p.addInitScript(()=>{
      window.clicks=[];
      new PerformanceObserver(list=>{
        for(const e of list.getEntries()) if(e.interactionId&&e.name==='click')
          window.clicks.push({delay:e.processingStart-e.startTime,handler:e.processingEnd-e.processingStart,total:e.duration});
      }).observe({type:'event',buffered:true,durationThreshold:16});
    });
    await p.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await p.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0,null,{timeout:65000});
    await p.waitForTimeout(800);
    const press=l=>touch?l.tap():l.click();
    const shot=async tag=>{
      await p.waitForTimeout(220);
      await p.screenshot({path:join(out,width+'-'+tag+'.png')});
      await writeFile(join(out,width+'-'+tag+'.yml'),await p.locator('body').ariaSnapshot());
    };
    const toggle=p.locator('.world__travel-toggle');
    if(await toggle.isVisible()){await press(toggle);await p.waitForTimeout(450)}
    await press(p.locator('.world__hud-actions button').filter({hasText:'旅图'}));
    const log=p.locator('#travel-log');
    await log.locator('canvas[data-painted=true]').waitFor();
    await shot('paper');
    const visible=await log.locator('.travel-chart__scroll').boundingBox();
    const entry={width,height,map:visible.height,events:await p.evaluate(()=>window.clicks),sections:[]};
    report.views.push(entry);
    const journal=log.getByRole('button',{name:'手记',exact:true});
    assert.ok(await journal.isVisible());
    assert.equal(await log.locator('.world__ledger').count(),0);
    await press(journal);
    assert.ok(!await log.locator('.travel-chart').isVisible());
    await shot('start');
    const ledger=log.locator('.world__ledger');
    const sections=ledger.locator('section');
    for(const section of await sections.all()){
      const title=section.locator('h3');
      await title.evaluate(h=>h.scrollIntoView({block:'start',behavior:'instant'}));
      await p.waitForTimeout(120);
      const result=await title.evaluate(h=>{
        const r=h.getBoundingClientRect();
        return [h.textContent,h.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))];
      });
      entry.sections.push(result);
    }
    await shot('end');
    entry.overflow=await ledger.evaluate(l=>l.scrollWidth-l.clientWidth);
    console.log(width,visible.height,entry.overflow,entry.sections.length,entry.sections.filter(s=>!s[1]));
    if(flag!=='--before'){
      assert.ok(visible.height>=100);
      assert.ok(entry.overflow<=1);
      assert.ok(entry.sections.length>=11&&entry.sections.every(s=>s[1]));
      if(await journal.isVisible()){
        const pos=await ledger.evaluate(el=>el.scrollTop);
        await press(log.getByRole('button',{name:'地图',exact:true}));
        await log.locator('.travel-chart__scroll').waitFor();
        await press(journal);
        await ledger.waitFor();
        await p.waitForTimeout(120);
        entry.returnDrift=Math.abs(await ledger.evaluate(el=>el.scrollTop)-pos);
        assert.ok(entry.returnDrift<4,'journal jumped after switch');
      }
      const trails=sections.filter({hasText:'南境观景路线'});
      await press(trails.locator('button').first());
      await log.waitFor({state:'hidden'});
      if(await toggle.isVisible())assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      await p.getByRole('region',{name:'野外探索目标'}).waitFor();
      await shot('route');
      const blocked=await p.locator('.world__companion-actions').evaluate(el=>{
        const a=el.getBoundingClientRect();
        return [...document.querySelectorAll('.world__pin:not([hidden])')].some(pin=>{
          const b=pin.getBoundingClientRect();
          return Math.min(a.right,b.right)>Math.max(a.left,b.left)&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top);
        });
      });
      assert.ok(!blocked,'companion covers destination');
    }
    await p.close();
  }
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} finally {
  await writeFile(join(out,'ledger.json'),JSON.stringify(report,null,2));
  await b.close();
}
