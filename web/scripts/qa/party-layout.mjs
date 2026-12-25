// Mouse layout shares the six-slot field party. Exercise the actual control
// rectangles at the CSS breakpoints, including after a world -> room swap.
import { chromium } from 'playwright';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const [server,out]=process.argv.slice(2);
const url=new URL(server);
assert(['127.0.0.1','localhost'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
const sizes=[[1920,1080],[1440,900],[1280,720],[1024,640],[920,540],[844,390],[710,405],[667,375],[568,320]];
const report={passed:false,runs:[],errors:[]};
const browser=await chromium.launch({channel:'chrome'});
await mkdir(out,{recursive:true});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const el=s=>page.locator(s).first();
  const click=s=>el(s).click();
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,350));});
  page.setDefaultTimeout(8000);
  const check=async tag=>{
    await page.waitForTimeout(310);
    const row=await page.evaluate(()=>{
      const items=[],bad=[];
      const selector='.field-party button,.field-bearing,.world__detail-switch,.world__companion-ability,.world__travel-toggle,.explore-fold,.chart-shortcut,.room-tools button,.room-choice,.world__mission-bearing,.world__interact-prompt';
      for(const b of document.querySelectorAll(selector)){
        const r=b.getBoundingClientRect();
        if(!r.width||!r.height||getComputedStyle(b).visibility==='hidden')continue;
        const name=b.dataset.member||b.ariaLabel||b.className;
        const hits=[[.5,.5],[.24,.5],[.76,.5],[.5,.25],[.5,.75]].map(([x,y])=>{
          const n=document.elementFromPoint(r.x+r.width*x,r.y+r.height*y);
          return b.contains(n)?null:(n?.closest('button')||n)?.className||'outside';
        }).filter(Boolean);
        if(hits.length||r.x<-.5||r.y<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)bad.push([name,hits]);
        items.push({name,rect:[r.x,r.y,r.width,r.height].map(Math.round)});
      }
      return {items,bad,width:innerWidth,height:innerHeight,party:document.querySelectorAll('.field-pet').length};
    });
    const file=tag+'-'+row.width+'.png';
    if(row.party!==6)row.bad.push(['party',row.party]);
    await page.screenshot({path:join(out,file)});
    report.runs.push({file,tag,...row});
    console.log(tag,row.width,row.bad.length,JSON.stringify(row.bad).slice(0,180));
  };
  const series=async (tag)=>{
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      await check(tag);
    }
    await page.setViewportSize({width:1440,height:900});
  };
  await page.goto(url.href,{waitUntil:'commit'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:100000});
  await series('travel');
  await click('.explore-fold');
  await series('details');
  await click('.explore-fold');
  await el('.field-pet').hover();
  await check('hint');
  await click('.field-bearing');
  await el('.travel-chart canvas[data-painted=true]').waitFor();
  const pin=el('[data-site="mirror-illusion"]');
  if(!await pin.isVisible())await page.locator('.travel-chart__tools').getByText('远行',{exact:true}).click();
  await pin.scrollIntoViewIfNeeded();await pin.click();
  await click('.travel-chart__warp');
  await page.locator('.world__interact-prompt').filter({hasText:'月镜水廊'}).click({timeout:21000});
  await el('.room-guide[data-place="mirror-illusion"]').waitFor({timeout:24000});
  await page.waitForTimeout(890);
  await series('mirror');
  await page.getByRole('button',{name:'返回群岛'}).first().click();
  await page.waitForFunction(()=>window.__worldPerf.sanctuaryId===null,null,{timeout:18000});
  await check('return');
  assert.deepEqual(report.errors,[]);
  assert.equal(report.runs.flatMap(r=>r.bad).length,0);
  report.passed=true;
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
