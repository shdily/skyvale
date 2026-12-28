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
    await press(p.locator('.world__log-toggle'));
    const log=p.locator('#travel-log');
    await log.locator('canvas[data-painted=true]').waitFor();
    await shot('paper');
    const visible=await log.locator('.travel-chart__scroll').boundingBox();
    const entry={width,height,map:visible.height,events:await p.evaluate(()=>window.clicks),sections:[]};
    report.views.push(entry);
    if(flag!=='--before'){
      assert.deepEqual(visible,{x:0,y:0,width,height});
      const details=log.locator('.travel-chart__destination');
      assert.equal(await details.count(),0);
      // Look up a gate from another layer. Selecting a result must restore
      // its layer and label both the centre and the distinct landing.
      await press(log.locator('.travel-chart__tools').getByText('遗迹',{exact:true}));
      await press(log.getByRole('button',{name:'查找地点'}));
      const index=log.getByRole('dialog',{name:'地点索引'});
      await index.getByRole('searchbox').fill('集市东口');
      await shot('index');
      await press(index.getByRole('button',{name:/归帆集/}));
      await details.waitFor();
      await shot('detail');
      assert.equal(await log.locator('.travel-chart__pin[aria-pressed=true]').getAttribute('data-site'),'bell-market');
      assert.match(await details.locator('.travel-chart__point').innerText(),/X -331.0\s+Z 124.0/);
      assert.match(await details.locator('.travel-chart__landing').innerText(),/集市东口.*X -206.0\s+Z 124.0/);
      const paper=await log.locator('.travel-chart__paper').boundingBox();
      const card=await details.boundingBox();
      for(const [selector,x] of [['[data-site="bell-market"]',-331],['.travel-chart__entry',-206]]){
        const r=await log.locator(selector).boundingBox();
        const px=r.x+r.width/2,py=r.y+r.height/2;
        assert.ok(Math.abs((px-paper.x)/paper.width*1578-574-x)<.05);
        assert.ok(Math.abs((py-paper.y)/paper.height*1306-653-124)<.05);
        assert.ok(px>0 && py>0 && px<width && py<height);
        assert.ok(px<card.x || px>card.x+card.width,'detail card covers '+selector);
        entry[selector]=[px,py];
      }
      await press(log.getByRole('button',{name:'收起地点详情'}));
      assert.equal(await details.count(),0);
      await press(log.getByRole('button',{name:'定位当前区域'}));
      // Probe an empty point near the gesture area. Read coordinates from
      // the pre-click viewport because the chart can pan to reveal the tip.
      const base=await log.locator('.travel-chart__paper').boundingBox();
      const tap=await p.evaluate(()=>{
        for(let y=innerHeight-20;y>innerHeight-80;y-=8) for(let x=54;x<135;x+=6){
          const el=document.elementFromPoint(x,y);
          if(el?.closest('.travel-chart__paper') && !el.closest('button'))return {x,y};
        }
      });
      assert.ok(tap);
      if(touch)await p.touchscreen.tap(tap.x,tap.y);
      else await p.mouse.click(tap.x,tap.y);
      const survey=log.locator('.travel-chart__survey');
      const coords=await survey.innerText();
      assert.ok(coords.includes(((tap.x-base.x)/base.width*1578-574).toFixed(1)),coords);
      assert.ok(coords.includes(((tap.y-base.y)/base.height*1306-653).toFixed(1)),coords);
      const r=await survey.boundingBox(),tools=await log.locator('.travel-chart__tools').boundingBox();
      assert.ok(r.x>=0 && r.y>=0 && r.x+r.width<=width && r.y+r.height<=tools.y,'clipped coordinates');
      await press(log.getByRole('button',{name:'定位当前区域'}));
    }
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
