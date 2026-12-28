// Exercise the release save path in isolated local contexts, including old
// localStorage poses, walking, IndexedDB resume and the public chart action.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const [host,out] = process.argv.slice(2);
const url = new URL(host);
assert.ok(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','0');
url.hash = '/world';
await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome'});
const meadow = {x:-65,z:-18,yaw:1.51};
const camp = {x:-22.35,z:40.5,yaw:0};
const phone = {width:932,height:430};
const mobile = {viewport:phone,screen:phone,hasTouch:true,isMobile:true,deviceScaleFactor:3};
const errors = [];
const position = page => page.evaluate(()=>{
  const {x,z,immersion,speed}=window.__worldPerf;
  return {x,z,immersion,speed};
});
const wait = async page => {
  await page.waitForFunction(()=>window.__worldPerf?.active+window.__worldPerf?.dormant>0 && !document.querySelector('.world__loading'),null,{timeout:90000});
  await page.waitForTimeout(400);
};
const check = async (page,expected,name) => {
  const p = await position(page);
  await page.screenshot({path:join(out,name+'.png'),scale:'css'});
  console.log(name,p);
  assert.ok(Math.hypot(p.x-expected.x,p.z-expected.z)<.05,name);
  assert.equal(p.immersion,0);
  assert.deepEqual(errors,[]);
};
const start = async (options,legacy) => {
  const page=await browser.newPage(options);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',m=>{if(/GL_INVALID|Shader Error|context lost/i.test(m.text()))errors.push(m.text().slice(0,200));});
  if(legacy)await page.addInitScript(p=>localStorage.setItem('mtlab.world.checkpoint.v1',JSON.stringify(p)),legacy);
  await page.goto(url.href,{waitUntil:'commit'});
  await wait(page);
  return page;
};
try {
  const page=await start(mobile);
  await check(page,meadow,'mobile');
  await page.keyboard.down('w');
  await page.waitForTimeout(1050);
  await page.keyboard.up('w');
  await page.waitForFunction(()=>window.__worldPerf.speed<.01);
  const walked=await position(page);
  assert.ok(walked.x < meadow.x-3 && !walked.immersion);
  await page.waitForTimeout(3300);
  await page.reload({waitUntil:'commit'});
  await wait(page);
  await check(page,walked,'resumed');
  const tap = name => page.getByRole('button',{name,exact:true}).tap();
  await page.locator('.field-bearing').first().tap();
  await tap('查找地点');
  const search=page.getByRole('searchbox',{name:'查找地点'});
  await search.fill('朝岚花坡');
  await page.getByRole('dialog',{name:'地点索引'}).getByRole('button',{name:/朝岚花坡/}).tap();
  await tap('传送至朝岚花坡');
  await page.waitForFunction(()=>Math.abs(window.__worldPerf.x+65)<.01 && !document.querySelector('.world__loading'));
  await page.waitForTimeout(900);
  await check(page,meadow,'chart-return');
  await page.locator('.field-bearing').first().tap();
  await tap('查找地点');
  await search.fill('朝岚花坡');
  await search.press('Enter');
  await page.getByRole('button',{name:'传送至朝岚花坡'}).waitFor();
  assert.equal(await page.getByRole('dialog',{name:'地点索引'}).count(),0);
  await page.close();
  for(const [name,legacy,expected] of [
    ['desktop',undefined,meadow],
    ['legacy-start',camp,meadow],
    ['turned',{...camp,yaw:.52},camp],
    ['camp-return',{...camp,visitedWorld:true},camp],
    ['tracking',{...camp,trackId:'harbor-meadow'},camp],
  ]) {
    const sample=await start(legacy ? mobile : {viewport:{width:1440,height:900}},legacy);
    await check(sample,expected,name);
    await sample.close();
  }
} finally {
  await browser.close();
}
