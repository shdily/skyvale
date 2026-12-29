// Exercise the running touch HUD with real multi-pointer dispatch and capture.
// node scripts/qa/phone-stick.mjs http://127.0.0.1:4287/ <screenshots>
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const [server,out]=process.argv.slice(2);
const url=new URL(server);
assert(['127.0.0.1','localhost'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
try {
  const viewport={width:844,height:390};
  const page=await browser.newPage({viewport,screen:viewport,isMobile:true,hasTouch:true,deviceScaleFactor:3});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|Shader Error|context lost/i.test(m.text()))errors.push(m.text())});
  const cdp=await page.context().newCDPSession(page);
  const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const snap=name=>page.screenshot({path:join(out,name+'.png'),scale:'css'});
  await page.goto(url.href,{waitUntil:'commit'});
  await page.waitForFunction(()=>window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:90000});
  const stick=page.getByRole('button',{name:'移动摇杆'});
  const read=()=>stick.evaluate(el=>{
    const rect=el.getBoundingClientRect(), thumb=el.firstElementChild.getBoundingClientRect();
    const {x,z,heading,speed}=window.__worldPerf;
    return {x,z,heading,speed,active:el.dataset.active==='true',size:rect.width,
      cx:rect.x+rect.width/2,cy:rect.y+rect.height/2,
      dx:thumb.x+thumb.width/2-rect.x-rect.width/2,dy:thumb.y+thumb.height/2-rect.y-rect.height/2};
  });
  const anchored=async(p,active)=>{
    const s=await read();
    assert.equal(s.active,active);
    assert.ok(Math.hypot(p.x-s.cx,p.y-s.cy)<1,JSON.stringify({p,s}));
    return s;
  };
  const rest=await read();
  const first={x:207,y:290,id:1};
  assert.ok(Math.hypot(rest.cx-first.x,rest.cy-first.y)>rest.size/2);
  await send('touchStart',first);
  const origin=await anchored(first,true);
  assert.ok(Math.hypot(origin.dx,origin.dy)<1);
  const far={...first,y:110};
  await send('touchMove',far);
  await page.waitForFunction(()=>window.__worldPerf.speed>1);
  const held=await anchored(first,true);
  assert.ok(Math.abs(held.dy+held.size*.34)<1&&Math.abs(held.dx)<1);
  // Emulate a Safari toolbar changing only the visual viewport.
  for(const height of [360,viewport.height]){
    await page.evaluate(h=>{
      Object.defineProperty(visualViewport,'height',{configurable:true,value:h});
      visualViewport.dispatchEvent(new Event('resize'));
    },height);
    await page.waitForFunction(h=>document.querySelector('.world').clientHeight===h,height);
    await anchored(first,true);
  }
  await page.evaluate(()=>{delete visualViewport.height});
  await send('touchStart',far,{id:2,x:632,y:145});
  for(let i=1;i<=16;i++)await send('touchMove',far,{id:2,x:632-10*i,y:145});
  await snap('walking-pan');
  const pan=await anchored(first,true);
  assert.ok(Math.hypot(pan.x-origin.x,pan.z-origin.z)>.4);
  assert.ok(Math.abs(pan.heading-origin.heading)>.4);
  await send('touchEnd');
  await page.waitForFunction(()=>window.__worldPerf.speed<.01);
  const released=await anchored(first,false);
  assert.ok(Math.hypot(released.dx,released.dy)<1);
  const second={id:3,x:95,y:312};
  await send('touchStart',second);
  await send('touchMove',{...second,x:490});
  await anchored(second,true);
  await snap('reanchored');
  await send('touchCancel');
  await anchored({x:rest.cx,y:rest.cy},false);
  await page.waitForFunction(()=>window.__worldPerf.speed<.01);
  await send('touchStart',first);
  await send('touchMove',far);
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await anchored({x:rest.cx,y:rest.cy},false);
  await send('touchEnd');
  await page.waitForFunction(()=>window.__worldPerf.speed<.01);
  // A toolbar, shade or app switch can hide the original pointer release.
  // A late release must not activate sprint and the next touch must work.
  const sprint=page.getByRole('button',{name:'奔跑',exact:true});
  const box=await sprint.boundingBox();
  assert.ok(box && box.width>=44 && box.height>=44);
  const key={id:8,x:box.x+box.width/2,y:box.y+box.height/2};
  for(const event of ['blur','orientationchange','pagehide']) {
    await send('touchStart',key);
    await page.evaluate(type=>window.dispatchEvent(new Event(type)),event);
    await send('touchEnd');
    if(event==='pagehide')await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
    assert.equal(await sprint.getAttribute('aria-pressed'),'false');
    await sprint.tap();
    assert.equal(await sprint.getAttribute('aria-pressed'),'true');
    await sprint.tap();
    assert.equal(await sprint.getAttribute('aria-pressed'),'false');
  }
  assert.deepEqual(errors,[]);
  console.log('Touch anchor, drag, simultaneous pan, release, re-anchor, cancel and blur passed');
} finally {
  await browser.close();
}
