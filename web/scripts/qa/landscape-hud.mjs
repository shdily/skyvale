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
const report={errors:[],screens:[],themes:[],dismissed:[]};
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
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
      !document.querySelector('.world__loading'),null,{timeout:90000});
    await page.evaluate(()=>{
      window.__worldSetWeather('rain',true);
      window.__worldPlacePlayer(206,232,.3,.22,8);
    });
    const button=page.getByRole('region',{name:'主线完成'}).getByRole('button',{name:'继续探索'});
    await button.waitFor({state:'visible'});
    const mode=touch?'touch':'mouse';
    const use=control=>touch?control.tap():control.click();
    const travel=page.locator('#world-travel-actions');
    const toggle=travel.locator('.world__travel-toggle');
    const detail=travel.locator('.explore-fold');
    const curtain=page.locator('.turn-phone:modal');
    const world=page.locator('.world--adventure');
    const setPanels=async expanded=>{
      if(await detail.getAttribute('aria-expanded')!==String(expanded))await use(detail);
      await page.locator('.world--adventure[data-panels='+(expanded?'expanded':'folded')+']').waitFor();
      assert.equal(await detail.getAttribute('aria-expanded'),String(expanded));
    };
    // A campaign save may have either sidebar preference. Exercise both
    // on desktop, including the radar in the expanded layout.
    if(!touch)await setPanels(true);
    else assert.equal(await world.getAttribute('data-panels'),'folded');
    await page.waitForTimeout(350);
    const measure=async(name,portrait=false)=>{
      const {width,height}=page.viewportSize();
      const target=portrait?curtain:button;
      await target.waitFor({state:'visible'});
      const info=await target.evaluate((target,portrait)=>{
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
        if(portrait){
          // A modal now owns input while the running scene is paused.
          for(const el of target.children)if(el.getClientRects().length)
            panels[el.id||el.getAttribute('class')||el.localName]=area(el);
        } else {
          for (const key of ['pilot-deck','hud-actions','weather-strip','main-objective','companion-actions','sector-card','radar-dock']) {
            const el=document.querySelector('.world__'+key);
            if (el?.getClientRects().length) panels[key]=area(el);
          }
          const sprint=document.querySelector('.adventure-controls__sprint');
          if(sprint?.getClientRects().length)panels.sprint=area(sprint);
        }
        const overlap=[];
        const entries=Object.entries(panels);
        for (let i=0;i<entries.length;i++) {
          const [a,[l,t,r,b]]=entries[i];
          for (const [other,[u,v,s,z]] of entries.slice(i+1)) {
            if (Math.min(s,r)-Math.max(u,l)>1 && Math.min(z,b)-Math.max(v,t)>1) overlap.push([a,other]);
          }
        }
        const outOfBounds=Object.entries(panels).filter(([, [l,t,r,b]])=>
          l<0 || t<0 || r>innerWidth || b>innerHeight || r<=l || b<=t).map(([key])=>key);
        return {rect,panels,blocked,overlap,outOfBounds,scroll:document.documentElement.scrollWidth-innerWidth,
          layout:document.querySelector('.world--adventure').dataset.panels,
          theme:document.documentElement.dataset.theme};
      },portrait);
      report.screens.push({name,width,height,touch,portrait,...info});
      console.log(name,info.blocked.length,JSON.stringify(info.overlap));
      if(portrait){
        assert.deepEqual(info.rect,[0,0,width,height]);
        assert.ok(info.panels['turn-title']);
        assert.ok(await curtain.evaluate(el=>el.open && el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight));
      }else{
        for(const key of ['pilot-deck','hud-actions','main-objective','companion-actions'])assert.ok(info.panels[key],name+' '+key);
        if(info.layout==='expanded' && width>760)assert.ok(info.panels['radar-dock'],name+' radar');
        if(touch){
          assert.ok(info.panels.sprint,name+' sprint/boost');
          await page.locator('.adventure-controls__sprint').tap({trial:true});
        }
        assert.ok(info.rect[2]-info.rect[0]>=44 && info.rect[3]-info.rect[1]>=44,name+' button size');
      }
    };
    const sizes=touch?[[390,844],[568,320],[667,375],[740,360],[932,430],[844,390]]
      :[[1920,1080],[1024,500],[821,320],[800,450],[760,375],[667,375],[568,320],[932,430],[844,390]];
    for(const [width,height] of sizes){
      const name=mode+'-'+width;
      const portrait=touch && width<height;
      await page.setViewportSize({width,height});
      await curtain.waitFor({state:portrait?'visible':'hidden'});
      await page.waitForTimeout(480);
      await page.screenshot({path:join(dir,name+'.png')});
      await measure(name,portrait);
      if(portrait){
        await page.setViewportSize({width:height,height:width});
        await curtain.waitFor({state:'hidden'});
        await page.waitForTimeout(480);
        await measure(name+'-resumed');
      }
    }
    if(!touch){
      await setPanels(false);
      await measure(mode+'-folded');
      await setPanels(true);
    }
    const theme=travel.getByRole('button',{name:'切换界面主题',exact:true});
    const initial=await page.locator('html').getAttribute('data-theme');
    assert.ok(['dark','light'].includes(initial));
    const changeTheme=async expected=>{
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      await use(toggle);
      await theme.waitFor({state:'visible'});
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      if(!touch && process.argv.includes('--remap')){
        // The original save bound J to strike before jump existed.
        // The migration chooses B because both J and V are occupied.
        report.bindings=await page.locator('.world__controls-hint kbd').allTextContents();
        assert.deepEqual(report.bindings,['IAOD','Shift','H','B','J','Y']);
        const workshop=travel.getByRole('button',{name:'行装工坊',exact:true});
        await workshop.waitFor({state:'visible'});
        assert.equal(await workshop.getAttribute('title'),'打开行装工坊 [V]');
      }
      await use(theme);
      await page.waitForFunction(value=>document.documentElement.dataset.theme===value,expected);
      await theme.waitFor({state:'hidden'});
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      await button.waitFor({state:'visible'});
      report.themes.push({mode,theme:await page.locator('html').getAttribute('data-theme')});
    };
    await changeTheme(initial==='dark'?'light':'dark');
    if (!touch) await button.focus();
    await page.waitForTimeout(450);
    await page.screenshot({path:join(dir,(touch?'touch':'mouse')+'-alternate.png')});
    await measure(mode+'-alternate');
    await changeTheme(initial);
    await measure(mode+'-restored');
    if(!touch){
      await button.focus();
      assert.ok(await button.evaluate(el=>el===document.activeElement));
    }
    if (touch) await button.tap(); else await page.keyboard.press('Enter');
    await button.waitFor({state:'hidden'});
    await page.waitForTimeout(320);
    assert.equal(await page.locator('.world__homecoming').count(),0);
    report.dismissed.push({mode,input:touch?'tap':'Enter'});
    await page.screenshot({path:join(dir,(touch?'touch':'mouse')+'-dismissed.png')});
    await page.close();
  }
} finally {
  await browser.close();
  await writeFile(join(dir,'layout.json'),JSON.stringify(report,null,2));
}
assert.deepEqual(report.errors,[]);
assert.equal(report.themes.length,4);
assert.equal(report.dismissed.length,2);
if (!process.argv.includes('--baseline')) {
  assert.ok(report.screens.every(s=>!s.blocked.length && !s.overlap.length && !s.scroll));
  assert.ok(report.screens.every(s=>!s.outOfBounds.length));
}
