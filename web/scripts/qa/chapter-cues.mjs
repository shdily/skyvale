// A chapter must never consume a prediction marker from the outgoing clock.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const [base,out]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--disable-webgl']});
const report={errors:[],checks:[]};
try{
  const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:844,height:390}});
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text())});
  const ask=page.locator('.chapter-inline');
  const clock=page.locator('.timeline-panel__range');
  const seek=async t=>clock.evaluate((input,t)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(t));
    input.dispatchEvent(new Event('input',{bubbles:true}));
  },t);
  const open=async id=>{
    await page.goto(base+'#/chapter/'+id);
    await page.locator('.flat-lesson').waitFor();
    await page.waitForTimeout(320);
    const pause=page.locator('.transport__play[aria-label="暂停"]');
    if(await pause.isVisible())await pause.tap();
  };
  for(const [width,height] of [[844,390],[390,844],[320,640],[1280,800]]){
    await page.setViewportSize({width,height});
    for(const [id,t] of [['2.1',12],['2.2',6],['1.1',24],['1.3',42]]){
      await open(id==='1.3'?'1.1':'1.3');
      await seek(t);
      assert.ok(Math.abs(Number(await clock.inputValue())-t)<.15);
      await open(id);
      const stale=await ask.count();
      if(!stale)await seek(t+.1);
      await ask.waitFor();
      await page.waitForTimeout(150);
      const key=id+'-'+width;
      await page.screenshot({path:join(out,key+'.png')});
      const overlaps=await ask.evaluate(el=>{
        const p=el.getBoundingClientRect();
        return [...document.querySelectorAll('.stage-head button,.subtitle-card,.dock,.flat-lesson')].filter(k=>{
          const r=k.getBoundingClientRect();
          return Math.min(r.right,p.right)-Math.max(r.left,p.left)>1&&Math.min(r.bottom,p.bottom)-Math.max(r.top,p.top)>1;
        }).map(k=>k.className||k.textContent);
      });
      await ask.getByRole('button',{name:'收起演示'}).tap();
      await ask.waitFor({state:'detached'});
      await page.waitForTimeout(120);
      const resumed=Number(await clock.inputValue());
      const scroll=await page.locator('.chapter').evaluate(el=>el.scrollTop);
      console.log(key,stale,overlaps,resumed,scroll);
      report.checks.push({key,t,stale,overlaps,resumed,scroll});
    }
  }
  assert.ok(report.checks.every(c=>!c.stale&&c.overlaps.length===0&&c.resumed>c.t&&c.scroll===0));
  assert.deepEqual(report.errors,[]);
  report.passed=true;
}finally{
  await writeFile(join(out,'quiz.json'),JSON.stringify(report,null,2));
  await browser.close();
}
