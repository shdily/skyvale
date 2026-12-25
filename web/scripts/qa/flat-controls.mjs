import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [base,out]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--disable-webgl']});
const report={errors:[],checks:[]};
try{
  const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:844,height:390},deviceScaleFactor:1});
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  for(const id of ['1.3','1.1','2.1','2.2']){
    await page.goto(base+'#/chapter/'+id);
    const scene=page.locator('.flat-lesson');
    await scene.waitFor();
    const pause=page.locator('.transport__play[aria-label="暂停"]');
    if(await pause.isVisible())await pause.tap();
    for (const [width,height] of [[844,390],[390,844],[320,640],[1280,800]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(180);
      const key=id+'-'+width;
      const item=await page.evaluate(()=>{
        const scene=document.querySelector('.flat-lesson');
        const r=scene.querySelector('.flat-basin,svg').getBoundingClientRect();
        const hits=[];
        for(const el of document.querySelectorAll('.stage-head button,.stage-head__title,.subtitle-card,.dock,.rail')){
          const b=el.getBoundingClientRect();
          if(!b.width||!b.height||!el.checkVisibility())continue;
          const w=Math.min(r.right,b.right)-Math.max(r.left,b.left);
          const h=Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top);
          if(w>1&&h>1)hits.push([el.className||el.textContent.slice(0,6),Math.round(w),Math.round(h)]);
        }
        return {bounds:[r.x,r.y,r.width,r.height].map(Math.round),hits};
      });
      report.checks.push({key,...item});
      console.log(key,item.bounds,item.hits);
      await page.screenshot({path:join(out,key+'.png')});
    }
    await page.setViewportSize({width:844,height:390});
    await page.waitForTimeout(160);
    if (process.argv.includes('--actions')){
      if(id==='1.3'){
        await page.getByText('显示梯度场',{exact:true}).tap();
        await page.getByText('多学习率对比',{exact:true}).tap();
        await scene.locator('[data-vector]').first().waitFor();
        assert.equal(await scene.locator('[data-rate]').count(),2);
        const basin=scene.locator('.flat-basin');
        const before=await basin.locator('circle').last().getAttribute('cx');
        await basin.tap({position:{x:85,y:95}});
        await page.waitForTimeout(250);
        assert.notEqual(await basin.locator('circle').last().getAttribute('cx'),before);
      }else{
        const target=scene.locator('[data-control]');
        await target.nth(id==='2.2'?27:2).tap();
        await scene.locator('[data-selected="true"]').first().waitFor();
      }
      await page.screenshot({path:join(out,id+'-active.png')});
      const transport=page.locator('.transport__play');
      if(await pause.isVisible())await pause.tap();
      const start=await scene.getAttribute('data-step');
      await transport.tap();
      await page.waitForFunction(s=>document.querySelector('.flat-lesson')?.dataset.step!==s,start);
      await pause.tap();
    }
  }
  assert.deepEqual(report.errors,[]);
  assert.ok(report.checks.every(c=>!c.hits.length));
  report.passed=true;
}finally{
  await writeFile(join(out,'controls.json'),JSON.stringify(report,null,2));
  await browser.close();
}
