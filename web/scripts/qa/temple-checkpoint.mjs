// Verify the footprint change with an actual save from the preceding build.
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [oldUrl,newUrl,out]=process.argv.slice(2);
const headwall=process.argv.includes('--headwall');
const oldFooting=headwall?[-82.4,134.7]:[448,-30];
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const result={errors:[]};
try{
  async function boot(url,state){
    const ctx=await browser.newContext({viewport:{width:1440,height:900},storageState:state});
    const page=await ctx.newPage();
    page.on('pageerror',e=>result.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')result.errors.push(m.text())});
    await page.goto(url+'#/world');
    await ready(page);
    return page;
  }
  async function ready(page){
    // Facing away from all stations can leave the entire district dormant.
    await page.waitForFunction(()=>window.__worldShaderWarmupDone &&
      window.__worldPerf.active + window.__worldPerf.dormant > 0,null,{timeout:60000});
    await page.waitForTimeout(750);
  }
  async function sample(page,key){
    const pos=await page.evaluate(()=>{
      const {x,z,sanctuaryId}=window.__worldPerf;
      const read = selector=>document.querySelector(selector)?.textContent?.trim();
      return {x,z,sanctuaryId,cores:read('.world__cores-pill'),rank:read('.world__rank-chip'),
        companion:read('.world__companion-actions')};
    });
    console.log(key,pos.x,pos.z);
    await page.screenshot({path:join(out,key+'.png')});
    result[key]=pos;
    return pos;
  }
  const previous=await boot(oldUrl);
  await previous.evaluate(([x,z])=>window.__worldPlacePlayer(x,z,0),oldFooting);
  await previous.waitForTimeout(2600);
  const before=await sample(previous,'before');
  assert.ok(before.cores && before.rank && before.companion);
  assert.ok(Math.hypot(before.x-oldFooting[0],before.z-oldFooting[1])<.2);
  await previous.reload();
  await ready(previous);
  assert.deepEqual(await sample(previous,'original'),before);
  const state=await previous.context().storageState({indexedDB:true});
  const site=state.origins.find(o=>o.origin===new URL(oldUrl).origin);
  assert.ok(site.indexedDB.length);
  site.origin=new URL(newUrl).origin;
  await previous.context().close();
  const page=await boot(newUrl,state);
  const after=await sample(page,'recovered');
  const offset=Math.hypot(after.x-before.x,after.z-before.z);
  if(headwall) assert.ok(offset>7 && offset<=27,'Expected nearby recovery outside the new spur');
  else {
    assert.ok(offset<10);
    assert.ok(Math.hypot(after.x-448,after.z+42)>=16.45);
  }
  assert.deepEqual({...after,x:before.x,z:before.z},before);
  await page.waitForTimeout(2200);
  await page.reload();
  await ready(page);
  assert.deepEqual(await sample(page,'reloaded'),after);
  await page.keyboard.down('w');
  await page.waitForTimeout(600);
  await page.keyboard.up('w');
  const moved=await sample(page,'walk');
  assert.ok(Math.hypot(moved.x-after.x,moved.z-after.z)>1);
  assert.deepEqual(result.errors,[]);
}finally{
  await browser.close();
  await writeFile(join(out,'recovery.json'),JSON.stringify(result,null,2));
}
