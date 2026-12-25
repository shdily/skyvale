// Capture the real routes in a disposable browser profile. Never write to a shared account.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [url, out, mode = 'all'] = process.argv.slice(2);
assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out, {recursive:true});
const browser = await chromium.launch({channel:'chrome'});
const reports = [];
const routes = {
  home:'/', start:'/start', atlas:'/atlas', reader:'/atlas/1.4', first:'/first',
  lab:'/lab', pipeline:'/pipeline', code:'/code', chapter:'/chapter/1.4', missing:'/lost',
};
const save = (name, data) => writeFile(join(out,name), data);
try {
  for (const width of [1280,390]) {
    const mobile = width < 500;
    const viewport = {width, height: mobile ? 844 : 860};
    for (const [name,route] of Object.entries(routes)) {
      if (mode === 'quick' && !['home','start','atlas','lab'].includes(name)) continue;
      const id = name+'-'+width;
      const record = {id,errors:[]};
      reports.push(record);
      const page = await browser.newPage({viewport, screen:viewport, hasTouch:mobile, isMobile:mobile,
        reducedMotion:mobile?'reduce':'no-preference'});
      page.setDefaultTimeout(12000);
      page.on('pageerror', e=>record.errors.push(e.message));
      page.on('console', m=>{if(m.type()==='error') record.errors.push(m.text().slice(0,220))});
      const shot = async (suffix='') => {
        await page.screenshot({path:join(out,id+suffix+'.png'), animations:'disabled'});
        await save(id+suffix+'.aria.txt',await page.locator('body').ariaSnapshot());
      };
      try {
        await page.addInitScript(()=>{
          window.presses=[];
          new PerformanceObserver(list=>{
            for(const e of list.getEntries()) if(e.interactionId && /click|keydown/.test(e.name))
              window.presses.push([e.name,e.duration]);
          }).observe({type:'event',durationThreshold:16,buffered:true});
        });
        await page.goto(new URL('#'+route,url).href,{waitUntil:'domcontentloaded'});
        await page.locator('.shell, .topbar, main').first().waitFor();
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(name==='chapter'?1600:350);
        Object.assign(record,await page.evaluate(()=>({
          theme:document.documentElement.dataset.theme,
          viewport:[innerWidth,innerHeight], overflow:document.documentElement.scrollWidth-innerWidth,
          containers:[...document.querySelectorAll('.page,.topbar,.page__inner,main,.shell,.home-hero,.home-flow')].filter(
            n=>n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth-n.clientWidth]),
          heading:document.querySelector('h1')?.innerText,
        })));
        await shot();
        const press=el=>mobile?el.tap():el.click();
        if (name === 'first' && mode === 'all') {
          // Fail exactly one local data read, then retry on the same page using the real model.
          let interrupted = false;
          await page.route('**/datasets/mnist-lite.json',req=>{
            interrupted=true;
            return req.fulfill({status:503,body:'offline'});
          },{times:1});
          await page.reload();
          await page.getByRole('alert').waitFor();
          assert.ok(interrupted);
          record.expectedOffline = record.errors.filter(e=>e.includes('503'));
          record.errors = record.errors.filter(e=>!e.includes('503'));
          await shot('-offline');
          await press(page.getByRole('button',{name:'重新加载'}));
          const preset=page.getByRole('button',{name:'画「3」'});
          await page.getByRole('progressbar',{name:'模型预热'}).waitFor({state:'hidden'});
          await press(preset);
          await page.locator('.first__preview img').waitFor();
          record.prediction=await page.locator('.first__preview').innerText();
          await shot('-ready');
        }
        if (name !== 'home') continue;
        await page.keyboard.press('Tab');
        record.focus=await page.evaluate(()=>document.activeElement.className);
        await shot('-tab');
        const settings=page.locator('.topbar__trigger[aria-label="显示设置"]');
        await press(settings);
        await page.locator('.topbar__appearance').waitFor();
        await shot('-settings');
        await page.keyboard.press('Escape');
        await page.locator('.topbar__appearance').waitFor({state:'hidden'});
        record.escapeFocus=await settings.evaluate(n=>n===document.activeElement);
        const last=page.locator('.home-flow__step').last();
        await press(last);
        assert.equal(await last.getAttribute('aria-pressed'),'true');
        await last.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
        await shot('-steps');
        await page.locator('.page').evaluate(n=>n.scrollTop=n.scrollHeight);
        await page.waitForTimeout(150);
        await shot('-bottom');
        await page.locator('.page').evaluate(n=>n.scrollTop=0);
        await press(settings);
        record.presses=await page.evaluate(()=>window.presses);
        await press(page.getByRole('button',{name:'纯色', exact:true}));
        await page.keyboard.press('Escape');
        await shot('-solid');
        if(mobile) {
          await page.setViewportSize({width:844,height:390});
          await shot('-landscape');
          await page.setViewportSize(viewport);
        }
        await press(settings);
        await press(page.getByRole('button',{name:'深色', exact:true}));
        await page.keyboard.press('Escape');
        await page.reload();
        await page.locator('.home-hero').waitFor();
        record.persisted=await page.evaluate(()=>document.documentElement.dataset.theme);
        await shot('-dark');
        const client=await page.context().newCDPSession(page);
        await client.send('Emulation.setCPUThrottlingRate',{rate:4});
        await press(settings);
        await page.waitForTimeout(350);
        record.throttled=await page.evaluate(()=>window.presses);
      } catch(e) {
        record.errors.push(e.message.slice(0,260));
        await page.screenshot({path:join(out,id+'-error.png')}).catch(()=>{});
      } finally {
        console.log(id, record.theme, record.overflow, record.containers, record.errors);
        await page.close();
      }
    }
  }
} finally {
  await save('review.json', JSON.stringify(reports,null,2));
  await browser.close();
}
assert.deepEqual(reports.filter(r=>r.errors.length || r.overflow>0 || r.escapeFocus===false || (r.persisted && r.persisted!=='dark')).map(r=>r.id),[]);
