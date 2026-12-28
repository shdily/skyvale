// Operate the chart, stick or keyboard, and the three wind seals. No pose injection.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const [server,out,mode='touch']=process.argv.slice(2);
const url=new URL(server);
assert(['127.0.0.1','localhost'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const mobile=mode!=='desktop';
const viewport=mobile?mode==='small'?{width:568,height:320}:{width:844,height:390}:{width:1920,height:1080};
const report={viewport,mode,passed:false,steps:[],errors:[]};
const page=await browser.newPage({viewport,screen:viewport,hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?3:1});
const press=loc=>mobile?loc.tap():loc.click();
const cdp=await page.context().newCDPSession(page);
page.setDefaultTimeout(8000);
page.on('pageerror',e=>report.errors.push(e.message));
page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1200))});
const ready=()=>page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active+window.__worldPerf?.dormant>0&&!document.querySelector('.world__loading'),null,{timeout:100000});
const read=()=>page.evaluate(()=>{
  const {x,y,z,weather,buffer,sanctuaryId}=window.__worldPerf;
  const task=document.querySelector('[data-wind-signals]');
  return {x,y,z,weather,buffer,sanctuaryId,signals:task?.getAttribute('data-wind-signals'),
    objective:task?.querySelector('small')?.textContent,prompt:document.querySelector('.world__interact-prompt')?.textContent};
});
async function shot(name,delay=375){
  await page.waitForTimeout(delay);
  const state=await read();
  report.steps.push({name,...state});
  console.log(name,state.x,state.z,state.signals,state.prompt);
  await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2));
  return state;
}
const send=(type,touchPoints=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
async function move(axis,target){
  const start=await read();
  if(Math.abs(start[axis]-target)<.56)return;
  const sign=Math.sign(target-start[axis]);
  const key=axis==='x'?sign>0?'d':'a':sign>0?'s':'w';
  if(mobile){
    const box=await page.locator('.adventure-controls__stick').boundingBox();
    assert(box);
    const p={id:1,x:box.x+box.width/2,y:box.y+box.height/2};
    await send('touchStart',[p]);
    await send('touchMove',[{...p,x:p.x+(axis==='x'?sign*box.width*.43:0),y:p.y+(axis==='z'?sign*box.height*.43:0)}]);
  }else await page.keyboard.down(key);
  try{
    await page.waitForFunction(({axis,target,sign})=>sign*(window.__worldPerf[axis]-target)>=-.5,
      {axis,target,sign},{timeout:Math.ceil(Math.abs(start[axis]-target)*650+5800)});
  }finally{
    if(mobile)await send('touchEnd');else await page.keyboard.up(key);
  }
  await page.waitForTimeout(370);
}
async function act(text,expected){
  const btn=page.locator('.world__interact-prompt').filter({hasText:text});
  await btn.waitFor();
  await press(btn);
  await page.waitForFunction(expected=>document.querySelector('[data-wind-signals]')?.getAttribute('data-wind-signals')===String(expected),expected,{timeout:4200});
}
async function warp(id){
  await press(page.locator('.chart-shortcut'));
  const chart=page.locator('#travel-log');
  await chart.locator('canvas[data-painted=true]').waitFor();
  const pin=chart.locator('[data-site="'+id+'"]');
  await pin.scrollIntoViewIfNeeded();
  await press(pin);
  assert.equal(await pin.getAttribute('aria-pressed'),'true');
  if(id==='sky-windward')await shot('chart');
  await press(chart.locator('.travel-chart__actions button').last());
  await chart.waitFor({state:'hidden'});
}
try{
  await page.goto(url.href,{waitUntil:'commit'});
  await ready();
  await warp('sky-windward');
  const landing=await shot('landing',730);
  assert(Math.hypot(landing.x-198,landing.z+195.4)<.2);
  assert(!landing.sanctuaryId);
  if(process.argv.includes('--overview')){
    await move('z',-218);await shot('bridge');
    await move('z',-243);await shot('plaza');
  }else{
    const east=mode==='desktop';
    await move('z',-218);await shot('bridge');
    await move('z',-243);await shot('plaza');
    const gather=async(right,expected)=>{
      await move('x',right?240.7:155.3);
      const name=right?'east':'west';
      await shot(name);
      await act(right?'收拢夜风':'收拢晨风',expected);
      const after=await shot(name+'-wind');
      if(expected!==3){
        await act('聆听风声',expected);
        await page.waitForTimeout(3200);
        await page.reload({waitUntil:'commit'});
        await ready();
        const resumed=await shot('resumed',630);
        assert(Math.hypot(resumed.x-after.x,resumed.z-after.z)<.3);
        assert.equal(resumed.signals,String(expected));
      }
    };
    await gather(east,east?2:1);
    await gather(!east,3);
    await move('x',198);await shot('confluence');
    await move('z',-267);await shot('north-gate');
    await move('z',-281.75);await shot('dials');
    await act('唤醒归航星',3);
    await move('x',east?202.2:193.8);await act('引风入印',east?19:11);
    await shot('first-seal');
    await move('x',198);await act('唤醒归航星',east?19:11);
    await move('x',east?193.8:202.2);await act('引风入印',27);
    await shot('paired-seals');
    await move('x',198);await act('唤醒归航星',7);
    await act('回望星路',7);
    await shot('solved');
    await move('z',-201);await shot('outbound');
    await warp('vista-mirror-falls');
    const outpost=await shot('back-on-land');
    assert(Math.hypot(outpost.x-206,outpost.z-232)<4.1);
    await warp('sky-windward');
    assert.equal((await shot('revisited')).signals,'7');
  }
  assert.deepEqual(report.errors,[]);
  report.passed=true;
}catch(e){
  report.failure=String(e);
  await shot('failure').catch(()=>{});
  console.error(report.errors.slice(0,3),e);
  process.exitCode=1;
}finally{
  await writeFile(join(out,'play.json'),JSON.stringify(report,null,2));
  await browser.close();
}
