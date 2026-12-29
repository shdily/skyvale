// The east approach brings a roaming target into range beside the mission.
// Use the normal player camera, with no camera lock or overlay suppression.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out] = process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome'});
const report = { errors:[], captures:[] };
try {
  for (const [width,height] of [[844,390],[667,375],[568,320],[390,844],[1280,720]]) {
    const touch = width < 1000;
    const page = await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,
      reducedMotion:width===667?'reduce':'no-preference'});
    const cdp = await page.context().newCDPSession(page);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text());});
    await page.addInitScript(touch=>{
      window.pressTimes=[];
      new PerformanceObserver(list=>{
        for (const e of list.getEntries()) if(e.interactionId) window.pressTimes.push([e.name,e.duration]);
      }).observe({type:'event',durationThreshold:16});
      if (touch) {
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
    },touch);
    const snap = async state => {
      const id=width+'-'+state;
      await page.screenshot({path:join(out,id+'.png')});
      await writeFile(join(out,id+'.yml'),await page.locator('body').ariaSnapshot());
      const data=await page.evaluate(()=>{
        const box = selector => {
          const el=document.querySelector(selector);
          if(!el) return null;
          const {x,y,width,height}=el.getBoundingClientRect();
          return [x,y,width,height].map(Math.round);
        };
        const buttons=[...document.querySelectorAll('.world__mission button,.world__target-bar button')];
        const lines = selector => {
          const el = document.querySelector(selector);
          return el ? Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)) : null;
        };
        return { mission:box('.world__mission'),target:box('.world__target-bar'),weather:box('.world__weather-strip'),
          stick:box('.adventure-controls__stick'),
          titleLines:lines('.world__mission-route strong'),
          distanceLines:lines('.world__mission-route small'),
          focus:document.activeElement?.className, presses:window.pressTimes,
          buttons:buttons.filter(b=>b.offsetWidth).map(b=>{
            const {x,y,width,height}=b.getBoundingClientRect();
            return [b.innerText,Math.round(width),Math.round(height),b.contains(document.elementFromPoint(x+width/2,y+height/2))];
          }) };
      });
      report.captures.push({id,...data});
      console.log(id,data.mission,data.target,data.buttons.filter(b=>!b[3]));
    };
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    if(width===844) await snap('loading');
    if(touch && height>width && !process.argv.includes('--baseline')){
      await page.locator('.turn-phone:modal').waitFor({timeout:50000});
      await page.screenshot({path:join(out,width+'-rotate.png')});
      await page.close();
      continue;
    }
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
    await page.evaluate(()=>{
      window.__worldSetWeather('rain',true);
      window.__worldPlacePlayer(178,78,Math.PI/2,0.11,10);
    });
    await page.waitForTimeout(1200);
    await snap('east');
    const bearing=page.locator('.world__mission-bearing.route-fold');
    if(await bearing.isVisible())await (touch?bearing.tap():bearing.click());
    if (touch && width > height) {
      // The firefly patrol is not always on the bridge when we arrive.
      // Look down the patrol route first. Off-camera enemies are dormant.
      await page.evaluate(()=>window.__worldPlacePlayer(178,78,-0.46,0.11,10));
      await page.locator('.world__target-bar').waitFor({state:'visible',timeout:48000});
      await page.waitForTimeout(1150);
      await page.evaluate(()=>window.__worldPlacePlayer(178,78,Math.PI/2,0.11,10));
      await page.waitForTimeout(450);
      await snap('patrol');
    }
    const button=page.locator('.world__mission-switch');
    if (await button.isVisible()) {
      if(width===667) await cdp.send('Emulation.setCPUThrottlingRate',{rate:3});
      if(touch)await button.tap();else await button.click();
      await page.waitForTimeout(280);
      await snap('hint');
      assert.equal(await button.getAttribute('aria-expanded'),'true');
      await button.focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(280);
      assert.equal(await button.getAttribute('aria-expanded'),'false');
      assert.ok(await button.evaluate(b=>document.activeElement===b));
      await snap('back');
      if(width===667) await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
      if(width===844) {
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        assert.ok(await button.evaluate(b=>document.activeElement===b));
        await snap('focus');
      }
    }
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  if (!process.argv.includes('--baseline')) {
    for (const v of report.captures.filter(v=>/^(568|667|844)-patrol/.test(v.id))) {
      const width=Number(v.id.split('-')[0]);
      assert.ok(v.mission && v.target && v.mission[0]+v.mission[2]<width/2 && v.target[0]>width/2,v.id);
      assert.ok(v.buttons.every(b=>b[3]),v.id);
      assert.equal(v.titleLines,1,v.id);
      assert.equal(v.distanceLines,1,v.id);
      assert.ok(v.stick && v.mission[1]+v.mission[3]+10<=v.stick[1],v.id);
    }
  }
} finally {
  await writeFile(join(out,'review.json'),JSON.stringify(report,null,2));
  await browser.close();
}
