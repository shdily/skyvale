import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url,dir,save]=process.argv.slice(2);
await mkdir(dir,{recursive:true});
const storageState=JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin=new URL(url).origin;
const report={errors:[],screens:[],visits:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  for(const mode of ['desktop','touch','fresh']) {
    const touch=mode==='touch';
    const page=await browser.newPage({storageState:mode==='fresh'?undefined:storageState,
      viewport:touch?{width:844,height:390}:{width:1920,height:1080},deviceScaleFactor:1,hasTouch:touch,isMobile:touch});
    page.setDefaultTimeout(4200);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
    await page.waitForTimeout(600);
    const log=page.locator('#travel-log');
    const press=locator=>touch?locator.tap():locator.click();
    const tools=log.locator('.travel-chart__tools');
    const item=name=>log.getByRole('button',{name,exact:true});
    const trigger=page.locator('.chart-shortcut');
    const open=async()=>{
      await press(trigger);
      await log.waitFor({state:'visible'});
      await log.locator('canvas[data-painted=true]').waitFor();
    };
    const snap=async name=>{
      await page.waitForTimeout(220);
      await page.screenshot({path:join(dir,name+'.png')});
      const info=await log.evaluate(log=>{
        const rect=el=>el.getBoundingClientRect();
        const labels=[...log.querySelectorAll('.travel-chart__pin,.travel-chart__pin span,.travel-chart__region')];
        const overlap=[];
        for (const [i,a] of labels.entries()) for(const b of labels.slice(i+1)){
          const r=rect(a), t=rect(b);
          if(Math.min(r.right,t.right)-Math.max(r.left,t.left)>1 && Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>1)
            overlap.push([a.title||a.textContent,b.title||b.textContent]);
        }
        const blocked=[];
        for(const el of log.querySelectorAll('.world__log-head button,.travel-chart__tools button,.travel-chart__destination button')){
          const {x,y,width,height}=rect(el);
          if(!el.contains(document.elementFromPoint(x+width/2,y+height/2))) blocked.push(el.ariaLabel||el.textContent);
        }
        const ledger=log.querySelector('.world__ledger');
        const paper=log.querySelector('.travel-chart__paper');
        return {overlap,blocked,overflow:ledger?ledger.scrollWidth-ledger.clientWidth:0,paper:rect(paper).width};
      });
      console.log(name,JSON.stringify(info));report.screens.push({name,...info});
    };
    if(touch) {
      const menu=page.locator('.world__travel-toggle[aria-expanded=false]');
      if(await menu.isVisible())await press(menu);
      await press(page.getByRole('button',{name:'切换界面主题'}));
    }
    await trigger.evaluate(el=>el.addEventListener('click',()=>{
      const now=performance.now();
      requestAnimationFrame(()=>{window.chartTime=performance.now()-now});
    },{once:true}));
    await open();
    await snap(mode);
    console.log(mode,'map open ms',await page.evaluate(()=>window.chartTime));
    report.screens.at(-1).openMs=await page.evaluate(()=>window.chartTime);
    assert.equal(await log.locator('button:focus').getAttribute('aria-label'),'关闭旅图');
    await press(tools.getByText('遗迹'));
    await snap(mode+'-ruins');
    if(touch){
      await page.setViewportSize({width:390,height:844});
      await page.locator('.turn-phone:modal').waitFor();
      await page.screenshot({path:join(dir,'portrait.png')});
      await page.setViewportSize({width:844,height:390});
      await page.locator('.turn-phone:modal').waitFor({state:'hidden'});
      await press(tools.getByText('远行'));
      await snap('resumed');
    }
    const select=async pin=>{
      const dismiss=item('收起地点详情');
      if(await dismiss.isVisible())await press(dismiss);
      await pin.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));
      await press(pin);
      const name=await pin.getAttribute('title');
      assert.equal(await pin.getAttribute('aria-pressed'),'true');
      assert.equal(await log.locator('.travel-chart__destination strong').innerText(),name);
      return name;
    };
    const action=log.locator('.travel-chart__destination button').first();
    const execute=async(kind,index=0)=>{
      const layer={camp:'远行',gate:'远行',view:'远行',grotto:'远行',wild:'栖地',trial:'试炼',ruin:'遗迹'}[kind];
      await press(tools.getByText(layer));
      const name=await select(log.locator('[data-kind='+kind+']').nth(index));
      await press(action);
      await log.waitFor({state:'hidden'});
      if(!['camp','ruin'].includes(kind)) {
        const objective=page.getByRole('region',{name:'野外探索目标'});
        await objective.waitFor();
        if(kind!=='gate') assert.ok((await objective.innerText()).includes(name));
      }
      await page.waitForTimeout(360);
      await page.screenshot({path:join(dir,mode+'-'+kind+index+'.png')});
      report.visits.push({mode,kind,index,name});
    };
    if(mode==='fresh'){
      await press(tools.getByText('远行'));
      await select(log.locator('[data-site="sector-arch"]'));
      assert.ok(await action.isDisabled());
      await snap('sealed');
      await press(item('手记'));
      await press(log.getByRole('navigation',{name:'营地快捷通行'}).getByRole('button',{name:'银叶林海'}));
      await page.locator('.toast-stack').getByText(/先完成萤晶洞窟和听风渡门条件/).waitFor();
      await press(item('关闭旅图'));
      await log.waitFor({state:'hidden'});
      await open();
      await execute('wild');
    }else{
      const ids=new Set();
      for(const [label,count] of [['远行',51],['远足',4],['遗迹',21],['栖地',3],['试炼',3]]){
        await press(tools.getByText(label));
        const pins=log.locator('[data-site]');
        assert.equal(await pins.count(),count);
        for(const id of await pins.evaluateAll(elements=>elements.map(el=>el.dataset.site))) {
          assert.ok(id && !ids.has(id),'duplicate or missing destination '+id);
          ids.add(id);
        }
        const names=[];
        for(const pin of await pins.all()) names.push(await select(pin));
        report.visits.push({mode,label,names});
        await snap(mode+'-'+count+'-'+(label==='试炼'?'trial':'pins'));
      }
      assert.equal(ids.size,82);
      await press(item('放大地图'));
      await press(item('定位当前区域'));
      await snap(mode+'-zoom');
      await press(item('缩小地图'));
      if(touch)await press(item('关闭旅图'));
      else await page.keyboard.press('Escape');
      await log.waitFor({state:'hidden'});
      await page.waitForTimeout(200);
      if(!touch) assert.ok(await trigger.evaluate(el=>el===document.activeElement),'focus restoration');
      await open();
      for(const kind of ['camp','gate','view','wild','trial','grotto','ruin']) {
        await execute(kind);
        if(kind!=='ruin')await open();
      }
    }
    await page.close();
    if(process.argv.includes('--quick')) break;
  }
} finally {
  await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
assert.deepEqual(report.errors,[]);

for(const check of report.screens) {
  assert.deepEqual(check.overlap,[],check.name);
  assert.deepEqual(check.blocked,[],check.name);
  assert.equal(check.overflow,0,check.name);
}
