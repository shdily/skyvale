// Rotate into landscape before using the outdoor HUD. Use a fresh local profile per size, including rotation.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url, out, flag] = process.argv.slice(2);
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(url).hostname));
await mkdir(out, {recursive:true});
const baseline = flag === '--before';
const report = {errors:[], views:[]};
const browser = await chromium.launch({channel:'chrome'});
try {
  for (const [width,height] of [[390,844],[320,568],[430,932],[1280,720]]) {
    const touch = width < 700;
    const viewport = {width,height};
    const page = await browser.newPage({viewport, hasTouch:touch, isMobile:touch, deviceScaleFactor:1});
    page.setDefaultTimeout(6500);
    if (width === 430) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:2});
      await page.emulateMedia({reducedMotion:'reduce'});
    }
    await page.addInitScript(()=>{
      window.hudEvents=[];
      new PerformanceObserver(list=>{
        for(const e of list.getEntries()) if(e.interactionId) window.hudEvents.push([e.name,e.duration,e.target?.closest('button')?.textContent.trim().slice(0,18),Math.round(e.startTime)]);
      }).observe({type:'event',buffered:true,durationThreshold:16});
    });
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text())});
    if (touch) await page.addInitScript(()=>{
      Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
      Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
    });
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    const curtain=page.locator('.turn-phone:modal');
    if(touch && !baseline) {
      await curtain.waitFor({timeout:50000});
      await page.screenshot({path:join(out,width+'-turn.png')});
      await page.setViewportSize({width:height,height:width});
    }
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
    await page.getByText('正在绘制晴岚物语…').waitFor({state:'hidden',timeout:60000});
    const hud = page.locator('.world__hud-top');
    const menu = hud.locator('.world__travel-toggle');
    const actions = hud.locator('.world__hud-actions');
    const snap = async name=>{
      await page.waitForTimeout(300);
      const state = await hud.evaluate(root=>{
        const missed = [];
        for (const b of root.querySelectorAll('button')) {
          const box=b.getBoundingClientRect();
          if (!box.width || !box.height || b.disabled || getComputedStyle(b).visibility==='hidden') continue;
          const x=box.x+box.width/2, y=box.y+box.height/2;
          if (!b.contains(document.elementFromPoint(x,y))) missed.push(b.textContent.trim());
        }
        const pad=document.querySelector('.adventure-controls__stick')?.getBoundingClientRect();
        const target=root.querySelector('.world__mission')?.getBoundingClientRect();
        if(target?.width && pad?.width && target.left<pad.right && target.bottom>pad.top)missed.push('mission overlaps joystick');
        return {bottom:Math.ceil(root.getBoundingClientRect().bottom),width:innerWidth,height:innerHeight,
          spill:document.documentElement.scrollWidth-innerWidth, missed};
      });
      report.views.push({name,...state});
      const file=join(out,width+'-'+name);
      await page.screenshot({path:file+'.png'});
      await writeFile(file+'.yml',await page.locator('body').ariaSnapshot());
      console.log(width,name,state.bottom,state.spill,state.missed);
      return state;
    };
    await snap('walk');
    if (!touch || baseline) {
      assert.ok(await actions.isVisible());
      await page.close();
      continue;
    }
    assert.ok(await menu.isVisible());
    const chart=actions.locator('button').filter({hasText:/旅图/});
    assert.ok(!await chart.isVisible());
    const bearing=hud.locator('.world__mission-bearing');
    await bearing.tap();
    await hud.locator('.world__mission-switch').tap();
    await hud.locator('#mission-notes').waitFor();
    await snap('notes');
    await hud.locator('.world__mission-switch').tap();
    await menu.tap();
    await chart.waitFor();
    await snap('open');
    const snow=hud.getByRole("button",{name:"飞雪",exact:true});
    await snow.tap();
    await page.waitForFunction(()=>window.__worldPerf.weather==='snow');
    await page.keyboard.press('Escape');
    await chart.waitFor({state:'hidden',timeout:3000});
    assert.ok(await menu.evaluate(el=>el===document.activeElement));
    await snap('snow');
    await menu.tap();
    await actions.getByRole('button',{name:/旅图/}).tap();
    await page.locator('#travel-log').waitFor({timeout:5000});
    await snap('chart');
    await page.getByRole('button',{name:'关闭旅图'}).tap();
    await page.locator('#travel-log').waitFor({state:'hidden',timeout:5000});
    await page.waitForTimeout(250);
    assert.ok(await actions.evaluate(el=>el.contains(document.activeElement)));
    const home=actions.getByRole('button',{name:'首页',exact:true});
    await home.tap({trial:true});
    await menu.tap();
    await page.setViewportSize(viewport);
    await curtain.waitFor();
    await page.screenshot({path:join(out,width+'-paused.png')});
    await page.setViewportSize({width:height,height:width});
    await curtain.waitFor({state:'hidden'});
    await snap('rotated');
    if (await bearing.getAttribute('aria-expanded')==='false') await bearing.tap();
    await hud.locator('.world__mission-route strong').waitFor();
    const mission=hud.locator('.world__mission');
    const pet=hud.locator('.world__companion-actions');
    const route=await mission.boundingBox(), ability=await pet.boundingBox();
    assert.ok(route.y+route.height<=ability.y || route.x>=ability.x+ability.width, 'ability overlaps quest');
    assert.ok(await hud.locator('.world__mission-route').evaluate(r=>r.getBoundingClientRect().width>90));
    await bearing.tap();
    await snap('return');
    assert.ok(!await chart.isVisible());
    report.events ??= {};
    report.events[width]=await page.evaluate(()=>window.hudEvents);
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  assert.ok(report.views.every(s=>s.spill<=1));
  if (!baseline) assert.ok(report.views.filter(s=>['walk','notes','open','snow','return'].includes(s.name)&&s.height<540)
    .every(s=>!s.missed.length && s.bottom<=s.height));
  report.passed=true;
} finally {
  await writeFile(join(out,'portrait.json'),JSON.stringify(report,null,2));
  await browser.close();
}
