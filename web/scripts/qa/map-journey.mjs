// Enter each chapter through the real touch map with WebGL disabled, then use browser Back.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { join } from 'node:path';
import { mkdir,writeFile } from 'node:fs/promises';
const [base,out]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--disable-webgl']});
const results={rows:[],errors:[]};
try{
  const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true,deviceScaleFactor:1});
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>results.errors.push([page.url(),e.message]));
  page.on('console',m=>{if(m.type()==='error') results.errors.push([page.url(),m.text().slice(0,200)])});
  await page.goto(base+'#/world');
  const main=page.locator('.flat-atlas'),title=main.locator('h1');
  const shot=id=>page.screenshot({path:join(out,id+'.png'),animations:'disabled'});
  for(const [i,n] of [5,7,9].entries()){
    for(let j=0;j<n;j++){
      const id=[i+1,j+1].join('.');
      await main.locator('nav button').nth(i).tap();
      const pin=main.locator('.flat-atlas__chart button').nth(j);
      assert.equal(await pin.innerText(),id);
      await pin.tap();
      const station=await title.innerText();
      await main.locator('.flat-atlas__go').tap();
      await page.waitForFunction(id=>location.hash==='#/chapter/'+id,id);
      await main.waitFor({state:'detached'});
      await page.waitForSelector('#root :is(h1,h2,.transport__play)');
      await page.waitForTimeout(360);
      const details=await page.evaluate(()=>({
        title:(document.querySelector('h1,h2')?.textContent??'').trim(),
        overflow:document.documentElement.scrollWidth-innerWidth,
        actions:document.querySelectorAll('button,a,input,select').length,
      }));
      await shot(id);
      await page.goBack({waitUntil:'commit'});
      await main.waitFor();
      const back=await title.innerText();
      results.rows.push({id,station,...details,back,restored:station===back});
      await writeFile(join(out,'test.json'),JSON.stringify(results,null,2));
      console.log(id,station===back,details.overflow,results.errors.length);
    }
  }
  assert.equal(results.rows.length,21);
  assert.deepEqual(results.errors,[]);
  assert.ok(results.rows.every(r=>r.restored && !r.overflow && r.actions>0));
}finally{
  await writeFile(join(out,'test.json'),JSON.stringify(results,null,2));
  await browser.close();
}
