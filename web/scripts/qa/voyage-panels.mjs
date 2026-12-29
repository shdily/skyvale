// Inspect the actual world UI, including a narrow fine-pointer window.
// No injected CSS, fabricated state or edits to the user's save.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out,dimensions='712x680,1280x720,844x390t,568x320t',kind='all']=process.argv.slice(2);
const entry=new URL(url);
assert(['127.0.0.1','localhost'].includes(entry.hostname));
entry.searchParams.set('playtest','1');
entry.hash='/world';
await mkdir(out,{recursive:true});
const report={runs:[],errors:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  for(const tag of dimensions.split(',')){
    const [width,height]=tag.replace('t','').split('x').map(Number),mobile=tag.includes('t');
    const viewport={width,height};
    const run={tag,viewport,steps:[],labels:[],clipped:[]};
    report.runs.push(run);
    const page=await browser.newPage({screen:viewport,viewport,deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile});
    page.on('pageerror',e=>report.errors.push([tag,e.message]));
    page.on('console',m=>{if(m.type()==='error')report.errors.push([tag,m.text().slice(0,400)])});
    page.setDefaultTimeout(7300);
    const el=s=>page.locator(s).first();
    const hit=async b=>mobile?await b.tap():await b.click();
    const tap=s=>hit(el(s));
    const key=()=>page.keyboard.press('Escape');
    const open=async()=>{
      const menu=el('.world__travel-toggle');
      if(await menu.isVisible()&&await menu.getAttribute('aria-expanded')==='false')await hit(menu);
    };
    const shot=async (name,selector='')=>{
      await page.waitForTimeout(330);
      const file=tag+'-'+name+'.png';
      await page.screenshot({path:join(out,file)});
      const check=await page.evaluate(query=>{
        const vis=e=>e.checkVisibility()&&getComputedStyle(e).visibility==='visible';
        const rect=e=>{let {x,y,width:w,height:h}=e.getBoundingClientRect();return {x,y,w,h}};
        const nodes=sel=>[...document.querySelectorAll(sel)].filter(vis);
        const buttons=query?nodes(query).map(e=>{
          const {x,y,w,h}=rect(e);
          const points=[[.5,.5],[.24,.5],[.76,.5],[.5,.24],[.5,.76]];
          const hits=points.filter(([u,v])=>e.contains(document.elementFromPoint(x+w*u,y+h*v))).length;
          return {label:e.ariaLabel||e.textContent,rect:[x,y,w,h].map(Math.round),hits,
            issue:h<43.9||w<43.9||x<-.5||y<-.5||x+w>innerWidth+.5||y+h>innerHeight+.5||hits<5};
        }):[];
        const overlap=(a,b)=>Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>1.5&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>1.5;
        const bounds=nodes('.travel-chart__pin,.travel-chart__pin span,.travel-chart__region');
        const pairs=[];
        const rectangles=bounds.map(rect);
        for(let i=0;i<bounds.length;i++)for(let j=0;j<i;j++){
          if(overlap(rectangles[i],rectangles[j]))pairs.push([bounds[i].ariaLabel||bounds[i].innerText,bounds[j].ariaLabel||bounds[j].innerText]);
        }
        const pilot=nodes('.world__cores-pill,.world__shield-hud em,.world__rank-chip,.world__speed-readout,.world__warp-tag,.world__brand-meta strong');
        for(let i=0;i<pilot.length;i++)for(let j=0;j<i;j++){
          if(overlap(rect(pilot[i]),rect(pilot[j])))pairs.push([pilot[i].innerText,pilot[j].innerText]);
        }
        const area=nodes('.album-roll')[0];
        const clipped=area?nodes('.album-roll button').map(rect)
          .filter(b=>b.y<rect(area).y+rect(area).h-1&&b.y+b.h>rect(area).y+rect(area).h+1).length:0;
        return {buttons,clipped,pairs};
      },selector);
      run.steps.push({name,file,...check});
      if(selector)assert.ok(check.buttons.length,tag+' '+name+' has no visible controls');
      const issues=check.buttons.filter(b=>b.issue);
      console.log(tag,name,'controls',check.buttons.length,'bad',issues.length,'collisions',check.pairs.length,'clipped',check.clipped);
    };
    try{
      await page.goto(entry.href,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active+window.__worldPerf?.dormant>0&&!document.querySelector('.world__loading'),null,{timeout:120000});
      await shot('field');
      const fold=el('.explore-fold');
      const toggleSide=async expanded=>{
        // On a touch screen the sidebar action moves into the travel menu.
        if(mobile)await open();
        await hit(fold);
        assert.equal(await fold.getAttribute('aria-expanded'),String(expanded));
        assert.equal(await el('.world').getAttribute('data-panels'),expanded?'expanded':'folded');
        assert.equal(await el('.world__travel-toggle').getAttribute('aria-expanded'),'false');
      };
      await toggleSide(true);
      await shot('detail');
      await toggleSide(false);
      await open();
      await shot('menu','.world__hud-actions button');
      if(await el('.world__log-toggle').isVisible())await tap('.world__log-toggle');
      else await tap('.chart-shortcut');
      await el('.travel-chart canvas[data-painted=true]').waitFor();
      const chart='.travel-chart__tools button,.travel-chart__actions button,.world__log-switch button,#travel-log .rpg-close';
      await shot('chart',chart);
      await tap('[data-site="hall-tempest"]');
      await el('.travel-chart__destination[data-place="hall-tempest"]').waitFor();
      await shot('castle',chart);
      await tap('[aria-label="放大地图"]');
      await shot('zoom',chart);
      await tap('[aria-label="缩小地图"]');
      await tap('[aria-label="定位当前区域"]');
      await el('.travel-chart__destination').waitFor({state:'detached'});
      await shot('center',chart);
      const filters=page.locator('.travel-chart__tools');
      if(kind!=='quick')for(const [i,k] of ['遗迹','栖地','试炼','远行','远足'].entries()){
        const filter=filters.getByText(k,{exact:true});
        await hit(filter);
        assert.equal(await filter.getAttribute('aria-pressed'),'true');
        assert.ok(await page.locator('.travel-chart__pin').count(),k+' must have markers');
        await shot('layer-'+i,chart);
      }
      await hit(page.locator('#travel-log').getByRole('button',{name:'手记',exact:true}));
      await shot('journal','.world__log-switch button,#travel-log .rpg-close');
      await hit(page.locator('#travel-log').getByRole('button',{name:'地图',exact:true}));
      await tap('[aria-label="关闭旅图"]');
      await page.locator('#travel-log').waitFor({state:'hidden'});
      await open();
      await hit(page.locator('#world-travel-actions').getByText('行装工坊',{exact:true}).first());
      await page.locator('.rpg-forge').waitFor();
      await shot('forge','.rpg-forge__card:nth-child(-n+2) button,.rpg-forge .rpg-close');
      if(kind!=='quick'){
        const upgrade=el('.rpg-forge__card button');
        if(await upgrade.isEnabled()){
          const before=await el('.rpg-forge__lv').textContent();
          await hit(upgrade);
          await page.waitForFunction(l=>document.querySelector('.rpg-forge__lv')?.textContent!==l,before);
          await shot('upgrade');
        }
        await page.locator('.rpg-forge__card').last().scrollIntoViewIfNeeded();
        await shot('forge-end');
      }
      await tap('.rpg-forge .rpg-close');
      await open();
      await tap('.field-crew');
      await el('.companion-roster').waitFor();
      await shot('roster');
      await key();
      await el('.companion-roster').waitFor({state:'hidden'});
      await shot('back');
    }catch(error){
      report.errors.push([tag,String(error).slice(0,525)]);
      await page.screenshot({path:join(out,tag+'-failure.png')}).catch(()=>{});
    }finally{
      await page.close();
      await writeFile(join(out,'panels.json'),JSON.stringify(report,null,2));
    }
  }
  assert.deepEqual(report.errors,[]);
  for(const run of report.runs)for(const check of run.steps){
    assert.equal(check.clipped,0,run.tag+' '+check.name+' partial thumbnail');
    assert.deepEqual(check.pairs,[],run.tag+' '+check.name+' collisions');
    assert.deepEqual(check.buttons.filter(v=>v.issue),[],run.tag+' '+check.name+' buttons');
  }
}finally{await browser.close()}
