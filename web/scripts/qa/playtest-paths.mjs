// New profile. Reach all four rooms using only visible controls, including a map exit.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const [url,dir]=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={steps:[],errors:[]};
const viewport={width:844,height:390};
const page=await browser.newPage({viewport,screen:viewport,isMobile:true,hasTouch:true,deviceScaleFactor:1});
page.on('pageerror',e=>report.errors.push(e.message));
page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,300))});
page.setDefaultTimeout(12000);
const tap=s=>page.locator(s).first().tap();
const use=name=>page.getByRole('button',{name}).first().tap();
const record=async id=>{
  await page.waitForTimeout(350);
  const state=await page.evaluate(()=>{
    const {x,z,sanctuaryId,gate1,gate2,sanctuaryCleared}=window.__worldPerf;
    const panels=[...document.querySelectorAll('.knowledge-trial,.rpg-forge,.room-ledger,.room-tools')].filter(el=>el.getClientRects().length).map(el=>{
      const {left,top,right,bottom}=el.getBoundingClientRect();
      const painted=el.querySelectorAll('button > .voyage-icon');
      const marks=[...painted].filter(icon=>icon.getBoundingClientRect().width>=20).length;
      return {id:el.className,marks,glass:getComputedStyle(el).backgroundImage,
        visible:left>=-1 && top>=-1 && right<=innerWidth+1 && bottom<=innerHeight+1};
    });
    return {x,z,sanctuaryId,gate1,gate2,sanctuaryCleared,panels};
  });
  report.steps.push({id,...state});
  await page.screenshot({path:join(dir,id+'.png')});
  for (const panel of state.panels) {
    assert.ok(panel.visible,'Panel outside viewport '+panel.id);
    if(panel.id==='room-tools'||panel.id==='room-ledger'){
      assert.equal(panel.glass,'none',panel.id+' should leave the scene visible');
      assert.equal(panel.marks,panel.id==='room-tools'?3:1);
    }else assert.ok(panel.glass.includes('76, 48, 29'),panel.id+' lost amber surface');
  }
  console.log(id,state.sanctuaryId);
};
const chart=async ()=>{
  if(await page.locator('.room-guide').isVisible()){
    await tap('.room-nav');
    await tap('.world__log-toggle');
  } else await tap('.chart-shortcut');
  await page.locator('.travel-chart__tools').waitFor();
};
const warp=async id=>{
  await chart();
  const pin=page.locator('[data-site="'+id+'"]');
  await pin.scrollIntoViewIfNeeded();
  await pin.tap();
  assert.equal(await pin.getAttribute('aria-pressed'),'true');
  await tap('.travel-chart__warp');
  await page.locator('#travel-log').waitFor({state:'hidden'});
};
try {
  await page.goto(url+'#/world');
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf&&!document.querySelector('.world__loading'),null,{timeout:90000});
  await page.locator('.world[data-playtest=true]').waitFor();
  await tap('.world__travel-toggle');
  await use(/^行装工坊/);
  const upgrade=page.locator('.rpg-forge__card-foot button').first();
  const level=page.locator('.rpg-forge__lv').first();
  assert.match(await level.innerText(),/LV\.0\//);
  await upgrade.tap();
  await page.locator('.rpg-forge__lv').filter({hasText:'LV.1/'}).first().waitFor();
  await record('upgrade');
  await use('关闭行装工坊');
  await tap('.world__travel-toggle');
  await use(/^伙伴\s*\(/);
  await use(/查看山岚翎/);
  await use(/山岚翎.*训练/);
  await page.getByRole('heading',{name:/山岚翎.*星盘训练/}).waitFor();
  assert.equal(await page.locator('.knowledge-trial__controls :disabled').count(),0);
  await record('training');
  await use('离开星盘');
  await chart();
  await use(/^手记$/);
  await use('开启终局考核');
  await page.getByRole('heading',{name:'知识大赛',exact:true}).waitFor();
  await record('competition');
  await use('离开星盘');
  for(const id of ['dawn-cavern','waterfall-grotto','mirror-illusion','tide-echo-ruins']){
    await warp(id);
    const portal=page.locator('.world__interact-prompt[data-portal]');
    await portal.waitFor();
    await record(id+'-outside');
    await portal.tap();
    await page.locator('.room-guide[data-place="'+id+'"]').waitFor({timeout:45000});
    await record(id);
    assert.equal(report.steps.at(-1).sanctuaryId,id);
    assert.equal(report.steps.at(-1).sanctuaryCleared,false);
  }
  await warp('vista-golden-rim');
  await record('back');
  const last=report.steps.at(-1);
  assert.equal(last.sanctuaryId,null);
  assert.ok(Math.hypot(last.x+53,last.z-225)<5);
  await chart();
  await use(/^手记$/);
  assert.equal(await page.locator('.world__ledger .is-done').count(),0);
  await record('ledger');
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} finally {
  if(!report.passed){
    await page.screenshot({path:join(dir,'failure.png')});
    await writeFile(join(dir,'failure.txt'),await page.locator('body').ariaSnapshot());
  }
  await writeFile(join(dir,'paths.json'),JSON.stringify(report,null,2));
  await browser.close();
}
