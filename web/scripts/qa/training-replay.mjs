// Local save clone only. Run against an isolated production build.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const [url,out,save,mode]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
const storageState=JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin=new URL(url).origin;
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],views:[]};
const read=async page=>{
  const state=await page.context().storageState({indexedDB:true});
  const game=state.origins[0].indexedDB.find(db=>db.name==='echo-isles').stores.find(s=>s.name==='saveSlots')
    .records.find(r=>r.value.key==='main').value.envelope.payload.game;
  return {cores:game.cores,companions:game.companions,training:game.companionTraining};
};
try{
  for(const [width,height,theme] of [[390,844,'light'],[1280,800,'dark'],[320,640,'dark'],[844,390,'light'],[1440,900,'dark']]){
    if(mode==='timing' && width!==844 && width!==1280)continue;
    const compact=width<900;
    const page=await browser.newPage({storageState,deviceScaleFactor:1,viewport:{width,height},hasTouch:compact,
      reducedMotion:width===390?'reduce':'no-preference'});
    page.setDefaultTimeout(12000);
    const row={width,height,theme,captures:[]};
    report.views.push(row);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,450))});
    await page.addInitScript(compact=>{
      if(compact){
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
      }
      window.draws=0;
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        r.render=function(scene,camera){
          if(camera.isPerspectiveCamera && r.getRenderTarget()?.depthTexture)window.draws++;
          return render.apply(this,arguments);
        };
      });
      window.press=[];
      new PerformanceObserver(entries=>{for(const e of entries.getEntries())if(e.interactionId)
        window.press.push([e.name,e.duration,e.target?.textContent?.slice(0,16),
          e.processingStart-e.startTime,e.processingEnd-e.processingStart,e.startTime+e.duration-e.processingEnd,
          e.interactionId,e.target?.className])}).observe({type:'event',durationThreshold:16});
    },compact);
    if(width===320)await page.addInitScript(()=>{window.requestIdleCallback=undefined;});
    const button=name=>page.getByRole('button',{name}).first();
    const use=async b=>compact?b.tap():b.click();
    const hit=name=>use(button(name));
    const panel=page.locator('.companion-training');
    const shot=async key=>{
      if(mode==='timing')return;
      const file=width+'-'+key;
      await page.screenshot({path:join(out,file+'.png')});
      await writeFile(join(out,file+'.yml'),await page.locator('body').ariaSnapshot());
      const geometry=await panel.evaluate(e=>{
        const rect=e.getBoundingClientRect();
        return {bounds:[rect.x,rect.y,rect.right,rect.bottom],scroll:e.scrollHeight-e.clientHeight,
          overflow:e.scrollWidth-e.clientWidth,targets:[...e.querySelectorAll('button,input,summary')]
            .filter(n=>n.offsetWidth>0&&(n.offsetHeight<24||n.offsetWidth<24)).map(n=>n.textContent)};
      });
      if(mode!=='before'){
        const controls=panel.locator('.knowledge-trial__header button,.knowledge-trial__footer button,.training-replay:not([hidden]) .training-replay__nav button,.training-replay:not([hidden]) .training-replay__transport button');
        const hidden=await controls.evaluateAll(buttons=>buttons.filter(b=>{
          const r=b.getBoundingClientRect();
          return !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }).map(b=>b.textContent));
        assert.deepEqual(hidden,[],file);
        assert.deepEqual(geometry.targets,[],file);
      }
      row.captures.push({file,...geometry});
      assert.ok(geometry.overflow<=1,JSON.stringify(geometry));
    };
    await page.goto(url+'#/world');
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    const partner=button('伙伴 (');
    if(!await partner.isVisible())await use(page.locator('.world__travel-toggle'));
    await use(partner);
    await hit(/ · (复训|训练) · .*碎片/);
    await panel.waitFor();
    const before=await read(page);
    await hit('多地核对素材');
    await page.waitForTimeout(900);
    row.prepared=await panel.locator('.training-replay[hidden]').count();
    assert.equal(await page.getByRole('slider',{name:'训练回放进度'}).count(),0);
    if(width===320)assert.equal(row.prepared,0);
    await shot('bench');
    if(mode==='before'){await page.close();continue;}
    const cdp=await page.context().newCDPSession(page);
    if(width===844)await cdp.send('Emulation.setCPUThrottlingRate',{rate:3});
    await page.evaluate(()=>window.press=[]);
    await hit('逐步回看训练');
    await button('返回调参').waitFor();
    await shot('replay');
    const firstLoss=await panel.locator('.training-replay__loss').innerText();
    const slider=page.getByRole('slider',{name:'训练回放进度'});
    assert.equal(await slider.inputValue(),'1');
    await page.keyboard.press('Tab');
    assert.equal(await button('播放').evaluate(e=>e===document.activeElement),true);
    if(width===1280)await shot('focus');
    const held=await page.evaluate(()=>window.draws);
    assert.ok(held>0);
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>+document.querySelector('.training-replay input').value>1);
    await hit('暂停');
    row.worldDrawsDuringPlayback=await page.evaluate(()=>window.draws)-held;
    assert.equal(row.worldDrawsDuringPlayback,0);
    const paused=await slider.inputValue();
    await page.waitForTimeout(1120);
    assert.equal(await slider.inputValue(),paused);
    await hit('下一步');
    assert.equal(+await slider.inputValue(),+paused+1);
    await hit('上一步');
    await hit('偏置');
    await use(page.locator('.training-replay summary'));
    if(mode==='timing'){
      await button('不变').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      for(let i=0;i<15;i++){
        await hit(['不变','增大','减小'][i%3]);
        await page.waitForTimeout(170);
      }
    }
    await hit('不变');
    await panel.locator('[role="status"]').filter({hasText:/判断正确|再想/}).waitFor();
    await shot('sample');
    for(const label of ['增大','减小','不变']){
      await hit(label);
      if((await panel.locator('[role="status"]').innerText()).includes('判断正确'))break;
    }
    assert.match(await panel.locator('[role="status"]').innerText(),/判断正确/);
    row.predicted=true;
    await slider.press('End');
    await button('重播').waitFor();
    await hit('重播');
    await hit('暂停');
    assert.equal(await slider.inputValue(),'1');
    await hit('返回调参');
    await button('逐步回看训练').waitFor();
    assert.ok(await button('逐步回看训练').evaluate(e=>e===document.activeElement));
    assert.equal(await button('多地核对素材').getAttribute('aria-pressed'),'true');
    await page.waitForFunction(n=>window.draws>n,held);
    await page.waitForTimeout(250);
    row.events=await page.evaluate(()=>window.press);
    assert.deepEqual(await read(page),before);
    row.replayUntouched=true;
    if(width===390 || width===320){
      await hit('未核对素材');
      await hit('逐步回看训练');
      assert.notEqual(await panel.locator('.training-replay__loss').innerText(),firstLoss);
      assert.equal(await slider.inputValue(),'1');
      await hit('返回调参');
      assert.equal(await button('未核对素材').getAttribute('aria-pressed'),'true');
      row.refreshed=true;
    }
    if(width===1280 && mode!=='timing'){
      const apply=button(/应用训练/);
      const cost=Number((await apply.innerText()).match(/(\d+) 碎片/)[1]);
      await use(apply);
      await panel.locator('[role="status"]').filter({hasText:'已应用'}).waitFor();
      await shot('applied');
      await hit('逐步回看训练');
      await hit('返回调参');
      assert.ok(await button('继续试调').isVisible());
      await page.waitForTimeout(1400);
      const after=await read(page);
      assert.equal(after.cores,before.cores-cost);
      assert.ok(!JSON.stringify(after.training).includes('"updates"'));
      row.paidOnce=cost;
      await hit('离开星盘');
      await panel.waitFor({state:'hidden'});
      await page.reload();
      await page.waitForFunction(()=>window.__worldPerf?.active>0,null,{timeout:60000});
      assert.deepEqual(await read(page),after);
      row.persisted=true;
    }else{
      if(width===390){
        await hit('逐步回看训练');
        await button('播放').waitFor();
        const n=await page.evaluate(()=>window.draws);
        await page.keyboard.press('Escape');
        await page.waitForFunction(held=>window.draws>held,n);
        row.escape=true;
      }else await hit('离开星盘');
      await panel.waitFor({state:'hidden'});
      row.focus=await page.evaluate(()=>document.activeElement?.className);
      assert.equal(row.focus,'world__canvas');
    }
    console.log(width,Math.max(0,...row.events.map(e=>e[1])),row.paidOnce??0);
    await page.close();
  }
} finally{
  await browser.close();
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
}
assert.deepEqual(report.errors,[]);
