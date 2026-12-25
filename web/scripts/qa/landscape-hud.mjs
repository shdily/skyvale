// Short viewport and landscape HUD checks. Use a real completed campaign so
// the completion action, companion command and map can coexist.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url,dir,save]=process.argv.slice(2);
assert.ok(url && dir && save,'landscape-hud.mjs URL OUT STORAGE_STATE [--baseline]');
await mkdir(dir,{recursive:true});
const storageState=JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin=new URL(url).origin;
const report={errors:[],screens:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const touch of [false,true]) {
    const viewport={width:844,height:390};
    const page=await browser.newPage({storageState,viewport,deviceScaleFactor:1,hasTouch:touch,isMobile:touch});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if (m.type()==='error') report.errors.push(m.text());});
    if (process.argv.includes('--remap')) await page.addInitScript(()=>{
      localStorage.setItem('echo-isles.preferences.v1',JSON.stringify({keys:{
        forward:'i',back:'o',dodge:'h',strike:'j',interact:'y',workshop:'v',
      }}));
    });
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
    await page.evaluate(()=>{
      window.__worldSetWeather('rain',true);
      window.__worldPlacePlayer(206,232,.3,.22,8);
    });
    const button=page.getByRole('region',{name:'主线完成'}).getByRole('button',{name:'继续探索'});
    await button.waitFor({state:'visible'});
    await page.waitForTimeout(350);
    const sizes=touch?[[390,844],[667,375],[844,390]]:[[1920,1080],[1024,500],[821,320],[800,450],[760,375],[667,375],[844,390]];
    for (const [width,height] of sizes) {
      const name=(touch?'touch':'mouse')+'-'+width;
      await page.setViewportSize({width,height});
      await page.waitForTimeout(480);
      await page.screenshot({path:join(dir,name+'.png')});
      const info=await button.evaluate(target=>{
        const area=el=>{
          const {left,top,right,bottom}=el.getBoundingClientRect();
          return [left,top,right,bottom].map(Math.round);
        };
        const rect=area(target);
        const [x,y,X,Y]=rect;
        const blocked=[];
        for (const px of [x+4,(x+X)/2,X-4]) for (const py of [y+5,(y+Y)/2,Y-5]) {
          const top=document.elementFromPoint(px,py);
          if (!target.contains(top)) blocked.push([px,py,top?.getAttribute('class')]);
        }
        const panels={};
        for (const key of ['pilot-deck','hud-actions','weather-strip','main-objective','companion-actions','sector-card','radar-dock']) {
          const el=document.querySelector('.world__'+key);
          if (el?.getClientRects().length) panels[key]=area(el);
        }
        const overlap=[];
        const entries=Object.entries(panels);
        for (let i=0;i<entries.length;i++) {
          const [a,[l,t,r,b]]=entries[i];
          for (const [other,[u,v,s,z]] of entries.slice(i+1)) {
            if (Math.min(s,r)-Math.max(u,l)>1 && Math.min(z,b)-Math.max(v,t)>1) overlap.push([a,other]);
          }
        }
        return {rect,panels,blocked,overlap,scroll:document.documentElement.scrollWidth-innerWidth};
      });
      report.screens.push({name,width,height,touch,...info});
      console.log(name,info.blocked.length,JSON.stringify(info.overlap));
    }
    if (!touch && process.argv.includes('--remap')) {
      report.bindings=await page.locator('.world__controls-hint kbd').allTextContents();
      assert.deepEqual(report.bindings,['IAOD','Shift','H','J','Y']);
      await page.getByRole('button',{name:/行装强化.*V/}).waitFor({state:'visible'});
    }
    const theme=page.getByRole('button',{name:'切换界面主题'});
    const initial=await page.locator('html').getAttribute('data-theme');
    if (touch) await theme.tap(); else await theme.click();
    await page.waitForFunction(before=>document.documentElement.dataset.theme!==before,initial);
    if (!touch) await button.focus();
    await page.waitForTimeout(450);
    await page.screenshot({path:join(dir,(touch?'touch':'mouse')+'-alternate.png')});
    if (touch) await button.tap(); else await page.keyboard.press('Enter');
    await button.waitFor({state:'hidden'});
    await page.waitForTimeout(320);
    await page.screenshot({path:join(dir,(touch?'touch':'mouse')+'-dismissed.png')});
    await page.close();
  }
} finally {
  await browser.close();
  await writeFile(join(dir,'layout.json'),JSON.stringify(report,null,2));
}
assert.deepEqual(report.errors,[]);
if (!process.argv.includes('--baseline')) {
  assert.ok(report.screens.every(s=>!s.blocked.length && !s.overlap.length && !s.scroll));
}
