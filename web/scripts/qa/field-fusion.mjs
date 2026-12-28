// Run against a local production preview. Each fixture gets a separate Chrome
// context, including a fresh IndexedDB. No game saves or image files are exported.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:5190/');
assert(['127.0.0.1','localhost'].includes(url.hostname));
url.searchParams.set('playtest','0');
url.searchParams.set('fps','1');
url.hash='/world';
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const [id,ability] of [['moss','guard'],['echo','assist']]) {
    const context=await browser.newContext({viewport:{width:1440,height:900}});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{ if(m.type()==='error') errors.push(m.text()); });
    await page.addInitScript(activeCompanion=>{
      localStorage.setItem('mtlab.game.v1',JSON.stringify({
        xp:500,cores:0,companions:{moss:2,echo:2,foundation:1},activeCompanion
      }));
    },id);
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0
      && !document.querySelector('.world__loading'),null,{timeout:90000});
    const action=page.locator('.world__companion-ability:visible').first();
    await action.waitFor();
    await page.waitForTimeout(900);
    const position=()=>page.evaluate(()=>[window.__worldPerf.x,performance.now()]);
    const speed=async()=>{
      const [x,t]=await position();
      await page.waitForTimeout(640);
      const [next,end]=await position();
      return (x-next)*1000/(end-t);
    };
    let pace;
    if(ability==='assist'){
      await page.evaluate(()=>window.__worldPlacePlayer(-87,10,Math.PI/2,.11,6));
      await page.waitForTimeout(700);
      await page.keyboard.down('w');
      await page.waitForTimeout(800);
      pace=await speed();
    }
    try {
      if(ability==='guard') await action.click();
      else await page.keyboard.press('e');
      await page.waitForFunction(([id,ability])=>{
        const p=window.__worldPerf;
        return p.partnerId===id && p.partnerAbility===ability && p.partnerAction===ability &&
          !!document.querySelector('.world__companion-ability[data-assist="'+ability+'"]');
      },[id,ability],{timeout:4000});
      assert.equal(await action.getAttribute('data-assist'),ability);
      assert.equal(await action.getAttribute('data-fusion'),null);
      const pair=()=>page.evaluate(()=>{
        const p=window.__worldPerf;
        return [p.travellerVisible,p.companionVisible,p.partnerId,p.partnerAbility];
      });
      assert.deepEqual(await pair(),[true,true,id,ability]);
      if (ability==='assist'){
        await page.waitForTimeout(500);
        const boosted=await speed();
        assert.deepEqual(await pair(),[true,true,id,ability]);
        console.log('ground speed m/s',pace.toFixed(2),boosted.toFixed(2));
        assert.ok(pace>0 && boosted/pace>1.25 && boosted/pace<1.6);
      }
    } finally {
      await page.keyboard.up('w');
    }
    await page.waitForFunction(()=>{
      const p=window.__worldPerf;
      return p.partnerId===null && p.partnerAbility===null && p.partnerAction===null &&
        p.companionVisible===true && p.travellerVisible===true &&
        !document.querySelector('.world__companion-ability[data-assist]');
    },null,{timeout:11500});
    assert.equal(await action.getAttribute('data-assist'),null);
    assert.deepEqual(errors,[]);
    console.log('PASS',id,ability,'activation and restoration');
    await context.close();
  }
} finally {
  await browser.close();
}
