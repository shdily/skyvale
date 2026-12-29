// On-demand travel UI, native portrait curtain and horizontal camera framing.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url, out] = process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out, {recursive:true});
const report = {errors:[], frames:[], events:[], screens:[]};
const browser = await chromium.launch({channel:'chrome'});
try {
  for (const touch of [true,false]) {
    const mode = touch ? 'phone' : 'desktop';
    const page = await browser.newPage({viewport:touch ? {width:390,height:844} : {width:1280,height:720},
      hasTouch:touch, isMobile:touch, reducedMotion:touch ? 'reduce' : 'no-preference'});
    const cdp = await page.context().newCDPSession(page);
    page.setDefaultTimeout(10000);
    page.on('pageerror', error=>report.errors.push(error.message));
    page.on('console', message=>{ if(message.type()==='error')report.errors.push(message.text()); });
    await page.addInitScript(()=>{
      window.events=[];
      new PerformanceObserver(list=>{
        for (const e of list.getEntries()) if(e.interactionId) window.events.push({
          type:e.name, id:e.interactionId, duration:e.duration, target:e.target?.closest('button')?.className,
          waiting:Math.round(e.processingStart-e.startTime), execution:Math.round(e.processingEnd-e.processingStart)
        });
      }).observe({type:'event', durationThreshold:16, buffered:true});
    });
    const shot=async name=>{
      const id=mode+'-'+name;
      await page.screenshot({path:join(out,id+'.png')});
      const ax=await cdp.send('Accessibility.getFullAXTree');
      const tree=ax.nodes.filter(n=>!n.ignored).map(n=>[n.role?.value,n.name?.value,
        n.properties?.filter(p=>['expanded','focused','modal'].includes(p.name)).map(p=>[p.name,p.value.value])]);
      await writeFile(join(out,id+'.aria.json'),JSON.stringify(tree));
      report.screens.push(id);
    };
    const press=el=>touch?el.tap():el.click();
    const curtain=page.locator('.turn-phone:modal');
    const entry=new URL(url);
    // Preview unlocks both gates. Exercise the locked route and its journal
    // warning on a fresh adventure save, keeping desktop on the supplied URL.
    if(touch)entry.searchParams.set('playtest','0');
    entry.hash='/world';
    await page.goto(entry.href,{waitUntil:'domcontentloaded'});
    if(touch) {
      await curtain.waitFor({timeout:30000});
      await page.keyboard.press('Escape');
      assert.ok(await curtain.isVisible());
      assert.equal(await page.locator('.world__canvas canvas').count(),0);
      await shot('start');
      await page.setViewportSize({width:844,height:390});
    }
    await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0,null,{timeout:80000});
    await page.waitForTimeout(700);
    const mission=page.locator('.world__mission-bearing');
    const menu=page.locator('.world__travel-toggle');
    const mail=page.locator('.voyage-mail');
    const fold=page.locator('.explore-fold');
    if(touch){
      assert.deepEqual(await page.evaluate(()=>[window.__worldPerf.gate1,window.__worldPerf.gate2]),[false,false]);
      assert.equal(await page.locator('.world').getAttribute('data-playtest'),null);
      // The sidebar control lives in the drawer in landscape.
      await press(menu);
      assert.equal(await menu.getAttribute('aria-expanded'),'true');
    }
    assert.equal(await fold.getAttribute('aria-expanded'),'false');
    await press(fold);
    assert.equal(await menu.getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('.world').getAttribute('data-panels'),'expanded');
    await mission.waitFor();
    assert.equal(await mission.getAttribute('aria-expanded'),'false');
    await shot('start-hud');
    if(touch) {
      await page.evaluate(()=>window.__worldPlacePlayer(-87,10,Math.PI/2));
      for(const [width,height] of [[640,360],[667,375],[844,390],[932,430],[960,432]]) {
        await page.setViewportSize({width,height});
        await page.waitForFunction(r=>Math.abs(window.__worldPerf.aspect-r)<0.002,width/height);
        await page.waitForTimeout(450);
        const info=await page.evaluate(()=>{
          const {aspect,fov}=window.__worldPerf;
          return {aspect,fov, horizontal:360/Math.PI*Math.atan(aspect*Math.tan(fov*Math.PI/360))};
        });
        assert.ok(info.fov>=44 && info.fov<=49.01 && info.horizontal>=77 && info.horizontal<88);
        report.frames.push({width,height,...info});
        await shot('harbor-'+width);
      }
      await page.setViewportSize({width:667,height:375});
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:3});
      await page.waitForTimeout(750);
      await press(mission);
      const hint=page.locator('.world__mission-switch');
      await press(hint);
      await shot('hint');
      await press(mission);
      assert.ok(!(await hint.isVisible()));
      await press(menu);
      await shot('menu');
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
      await press(page.getByRole('button',{name:/^旅图\s*\(/}));
      const log=page.locator('#travel-log');
      await press(log.getByRole('button',{name:'手记',exact:true}));
      await press(log.getByRole('navigation',{name:'营地快捷通行'}).getByRole('button',{name:'银叶林海'}));
      await page.locator('.toast-stack').getByText(/先完成萤晶洞窟/).waitFor();
      assert.equal(await page.locator('.world').getAttribute('data-land'),'sector-start');
      await shot('warning');
      if(await log.isVisible())await press(log.getByRole('button',{name:'关闭旅图'}));
      await page.locator('.toast').waitFor({state:'hidden'});
      if(await menu.getAttribute('aria-expanded')!=='true')await press(menu);
      await mail.locator('b').waitFor();
    } else {
      const radar=page.locator('.world__radar-head');
      for(const el of [mission,page.locator('.world__quest-head'),radar]){
        await el.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        assert.ok(await el.evaluate(node=>node===document.activeElement));
        await page.keyboard.press('Enter');
        assert.equal(await el.getAttribute('aria-expanded'),'true');
        await shot('focus-'+(await el.getAttribute('aria-controls')).split(' ')[0]);
        await page.keyboard.press('Enter');
        assert.equal(await el.getAttribute('aria-expanded'),'false');
      }
    }
    if(await menu.getAttribute('aria-expanded')!=='true')await press(menu);
    await press(mail);
    const book=page.locator('.voyage-book:modal');
    await book.waitFor();
    if(touch) {
      assert.match(await book.innerText(),/先完成萤晶洞窟/);
      await page.setViewportSize({width:375,height:667});
      await curtain.waitFor();
      await shot('paused');
      await page.setViewportSize({width:667,height:375});
      await curtain.waitFor({state:'hidden'});
      assert.ok(await book.isVisible());
    }
    await shot('journal');
    await page.keyboard.press('Escape');
    await book.waitFor({state:'hidden'});
    await mail.locator('b').waitFor({state:'hidden'});
    assert.ok(await menu.evaluate(el=>document.activeElement===el));
    await page.waitForTimeout(400);
    report.events.push({mode,raw:await page.evaluate(()=>window.events)});
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} finally {
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
