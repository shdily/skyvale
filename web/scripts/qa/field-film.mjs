// Keep recording separate from frame timing. No shaders, rate or poses are
// overridden. For the two walks only the start is placed by the QA harness.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { recordTurns } from './record-turns.mjs';

const [url, out, only] = process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out, { recursive:true });
const browser = await chromium.launch({ channel:'chrome' });
const report = { clips:{}, errors:[] };
try {
  const page = await browser.newPage({ viewport:{width:1600,height:900},deviceScaleFactor:1 });
  page.on('pageerror', e=>report.errors.push(e.message));
  page.on('console', m=>{ if (m.type()==='error') report.errors.push(m.text().slice(0,600)); });
  await page.addInitScript(()=>{
    localStorage.setItem('mtlab.game.v1', JSON.stringify({
      xp:500, cores:0, talkedNpcs:{'npc-turing':true}, knowledge:{data:true,training:true,evaluation:true},
      quizSolved:{'2.1':true,'2.2':true}, companions:{shale:1},activeCompanion:'shale',
    }));
  });
  await page.goto(url+'#/world');
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf, null, {timeout:90000});
  const wait = ms=>page.waitForTimeout(ms);
  const place = async (coords,weather='clear')=>{
    await page.evaluate(([args,weather])=>{
      window.__worldSetWeather(weather,true);
      window.__worldPlacePlayer(...args);
    },[coords,weather]);
    await wait(850);
  };
  const walk = async (key,target)=>{
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(([target,sign])=>(window.__worldPerf.z-target)*sign>=0,
        [target,key==='w'?-1:1],{timeout:12000});
    } finally { await page.keyboard.up(key); }
  };
  const shot = name=>page.screenshot({path:join(out,name+'.jpg'),quality:95});
  const clip = async (id,perform)=>{
    const stop = await recordTurns(page,out,id);
    await perform();
    const video = await stop();
    report.clips[id] = video;
    console.log(id,video);
  };
  if (!only || only==='meadow') {
    await place([-53,229,0,.18,4.2]);
    await clip('meadow',async()=>{
      await walk('w',220);
      await wait(1100);
      await walk('s',227);
    });
  }
  if (!only || only==='sky') {
    await place([-53,227,.20,-.22,11]);
    await clip('sky',async()=>{ await wait(6200); });
    await shot('sky');
  }
  if (!only || only==='lake') {
    await place([222,-38,0,.11,5.8]);
    await clip('lake',async()=>{
      await walk('w',-54);
      await wait(1750);
      await walk('s',-39);
    });
  }
  if (!only || only==='sunset') {
    await place([-87,10,Math.PI/2,-.22,9],'sunset');
    await clip('sunset',async()=>{ await wait(5800); });
    await shot('sunset');
  }
  if (!only || only==='mirror') {
    await place([148,-40,0]);
    const portal = page.locator('.world__interact-prompt').filter({hasText:'月镜水廊'});
    await portal.waitFor({timeout:8000});
    await portal.click();
    await page.waitForFunction(()=>window.__worldPerf.sanctuaryId==='mirror-illusion');
    await wait(1200);
    await clip('mirror',async()=>{
      await walk('w',33);
      await wait(700);
      await page.mouse.move(903,486);
      await page.mouse.down();
      await page.mouse.move(907,532,{steps:18});
      await wait(600);
      await page.mouse.move(895,318,{steps:58});
      await page.mouse.up();
      await wait(1200);
    });
    await shot('mirror');
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await browser.close();
  await writeFile(join(out, (only||'film')+'.json'),JSON.stringify(report,null,2));
}
