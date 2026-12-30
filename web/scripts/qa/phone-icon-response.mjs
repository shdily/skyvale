// Local Chromium emulation. No camera writes, save injection, image or audio capture.
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const [base,out,profile='iphone']=process.argv.slice(2);
const url=new URL(base);
assert(['localhost','127.0.0.1'].includes(url.hostname) && out);
if(!url.searchParams.has('playtest'))url.searchParams.set('playtest','1');
const android=profile==='android', width=android?915:844,height=android?412:390;
const browser=await chromium.launch({channel:'chrome'});
const page=await browser.newPage({viewport:{width,height},screen:{width,height},hasTouch:true,isMobile:true,
 deviceScaleFactor:android?2.625:3,userAgent:devices[android?'Pixel 7':'iPhone 13'].userAgent});
const session=await page.context().newCDPSession(page);
const errors=[],runs=[],report={errors,runs,profile};
const fallback=process.argv.includes('--vector-fallback');
if(fallback)await page.addInitScript(()=>{
  const nativeContext=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(type,options){
    // Refuse only small atlas brush canvases. This exercises the vector
    // fallback on a device with no extra 2D backing-store capacity.
    if(type==='2d' && options?.willReadFrequently && this.width===this.height &&
        this.width>=128 && this.width<=336)return null;
    return nativeContext.apply(this,arguments);
  };
});
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='error'||/INVALID_OPERATION|CONTEXT_LOST_WEBGL/.test(m.text()))errors.push(m.text().slice(0,190));});
page.setDefaultTimeout(6000);
const send=(type,touchPoints=[])=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
const menu='.world__travel-toggle',memo='.voyage-mail',book='.voyage-book[aria-labelledby=voyage-book-title][open]';
const stick='.adventure-controls__stick-zone';
async function point(sel,id=1){
 return page.evaluate(({sel,id})=>{
  const el=[...document.querySelectorAll(sel)].find(n=>n.getClientRects().length);
  if(!el)return;
  const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
  const hit=document.elementFromPoint(x,y);
  return {p:{x,y,id,radiusX:3,radiusY:3,force:1},hit:el===hit||el.contains(hit),top:hit?.className?.baseVal||hit?.className||hit?.tagName};
 },{sel,id});
}
async function tap(sel,check,kind='tap'){
 const r=await point(sel,2);
 if (!r?.hit) {runs.push({sel,kind,pass:false,why:'not hit',r});return false;}
 const b=r.p,keep=[];
 if(sel===menu){
  report.menuPoint??={...b};
  if(Math.hypot(b.x-report.menuPoint.x,b.y-report.menuPoint.y)>4)
    throw Error('menu moved on toggle: '+JSON.stringify([report.menuPoint,b]));
  Object.assign(b,report.menuPoint);
 }
 if(kind==='chord'){
  const a=await point(stick,1);
  assert(a?.hit,'missing live stick '+JSON.stringify(a));
  keep.push(a.p);
  await send('touchStart',keep);
 }
 await page.evaluate(check=>{
   const log=window.probe={events:[],start:performance.now(),early:!!document.querySelector(check)};
   const controller=new AbortController();
   document.addEventListener('touchend',e=>{log.release=e.timeStamp-log.start;},
     {once:true,capture:true,passive:true,signal:controller.signal});
   window.abortProbe=()=>controller.abort();
   for(const k of ['pointerdown','touchstart','pointermove','pointerup','touchend','click','pointercancel']) {
     document.addEventListener(k,e=>{log.events.push([k,Math.round(performance.now()-log.start),e.isTrusted,e.target.closest?.('button')?.className,e.cancelable,e.defaultPrevented,e.pointerId,e.isPrimary,
     e.changedTouches&&Array.from(e.changedTouches,t=>[t.identifier,t.clientX,t.clientY,document.elementFromPoint(t.clientX,t.clientY)?.closest('button')?.className])]);},{capture:true,signal:controller.signal});
   }
   const tick=()=>{if(controller.signal.aborted)return;
    if(log.events.some(event=>event[0]==='click')&&document.querySelector(check)){
      log.seen=performance.now()-log.start;
      requestAnimationFrame(()=>log.following=performance.now()-log.start);
      return;
    }
    requestAnimationFrame(tick);
   };
   requestAnimationFrame(tick);
 },check);
 await send('touchStart',[...keep,b]);
 if(kind==='jitter'||kind==='chord')await send('touchMove',[...keep,{...b,x:b.x+4,y:b.y+2}]);
 await send('touchEnd',keep.length?[b]:[]);
 if(keep.length)await send('touchEnd');
 const done=await page.waitForFunction(()=>window.probe.seen>0,null,{timeout:750}).then(()=>true,()=>false);
 const log=await page.evaluate(async check=>{
  await new Promise(requestAnimationFrame);
  window.abortProbe();
  return {...window.probe,final:!!document.querySelector(check)};
 },check);
 const down=log.events.find(e=>e[0]==='pointerdown');
 const up=log.events.find(e=>e[0]==='pointerup'&&e[6]===down?.[6]);
 const latency=up&&done?Math.round(log.seen-up[1]):null;
 const clicks=log.events.filter(e=>e[0]==='click').length;
 const pass=done&&clicks===1&&!!up&&!log.early&&log.final&&latency>=0;
 runs.push({sel,kind,pass,latency,clicks,log,
   releaseToFrame:done?Math.round(log.seen-log.release):null,
   nextGap:done?Math.round(log.following-log.seen):null});
 console.log(sel,kind,pass,latency,clicks);
 return log.final;
}
try{
 if(!android)await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:47,right:47,top:0,bottom:21}});
 await page.goto(url.href,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 && !document.querySelector('.world__loading'),null,{timeout:120000});
 await page.waitForTimeout(340);
 report.initial=await page.evaluate(()=>[...document.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>b.className));
 const open=menu+'[aria-expanded=true]',closed=menu+'[aria-expanded=false]';
 for(const kind of ['tap','jitter','chord','tap','jitter','tap']) {
   let on=await page.locator(open).count();
   const changed=await tap(menu,on?closed:open,kind);
   if(changed)await tap(menu,on?open:closed,kind);
 }
 // Probe immediately alternating presses, with no geometry reads, waits or
 // automatic retries between fingers. A slide or system cancel cannot toggle.
 if(await page.locator(open).count())await tap(menu,closed);
 const b=report.menuPoint;
 await page.evaluate(sel=>{
  window.tapCount=0;
  document.querySelector(sel).addEventListener('click',()=>window.tapCount++);
 },menu);
 for(const type of ['touchEnd','touchCancel']){
  await send('touchStart',[b]);
  if(type==='touchEnd')await send('touchMove',[{...b,x:b.x-36}]);
  await send(type);
 }
 await page.evaluate(()=>new Promise(requestAnimationFrame));
 assert.equal(await page.evaluate(()=>window.tapCount),0);
 const burst=report.burst=[];
 for(let i=0;i<8;i++){
  await send('touchStart',[b]);await send('touchEnd');
  burst.push(await page.evaluate(sel=>({clicks:window.tapCount,open:document.querySelector(sel).ariaExpanded==='true'}),menu));
 }
 assert.deepEqual(burst,Array.from({length:8},(_,i)=>({clicks:i+1,open:i%2===0})));
 if(!await page.locator(open).count())await tap(menu,open);
 if(await page.locator(open).count()){
   if(await tap(memo,book,'jitter'))await tap(book+' button[aria-label="关闭旅途记录"]','body:not(:has('+book+'))','jitter');
   if(!await page.locator(open).count())await tap(menu,open);
   if(await tap('.world__log-toggle','#travel-log','jitter')){
     await page.locator('.travel-chart__pin').first().waitFor();
     report.chartReady=Math.round(await page.evaluate(()=>performance.now()-window.probe.start-window.probe.events.find(e=>e[0]==='pointerup')[1]));
     report.mapMarks=await page.evaluate(async()=>{
       const marks=[...document.querySelectorAll('.travel-chart__pin svg.atlas-mark')];
       const plates=marks.map(s=>s.querySelector('image')?.getAttribute('href')).filter(Boolean);
       const sizes=[];
       for(const href of new Set(plates)){
         const img=new Image();img.src=href;await img.decode();
         sizes.push(img.naturalWidth);
       }
       const halos=[...document.querySelectorAll('.travel-chart__pin:not([data-site^="sky-high-"]) > span')];
       const brushes=halos.map(n=>getComputedStyle(n).backgroundImage);
       return {count:marks.length,rims:plates.length,sizes,
         paw:!!document.querySelector('.travel-chart__tools [data-mark="call"] image'),
         vectors:marks.filter(n=>n.querySelector('g[data-rim]')).length,
         halos:halos.length,soft:brushes.filter(s=>s.startsWith('radial-gradient(')).length,
         prepared:brushes.filter(s=>s.startsWith('url("blob:')).length};
     });
     const {count,rims,vectors,halos,soft,prepared}=report.mapMarks;
     assert(count>=10 && halos>0);
     assert.equal(report.mapMarks.paw,!fallback,'wrong habitat artwork path');
     assert.equal(rims+vectors,count,'missing marker art');
     assert.equal(prepared+soft,halos,'missing label wash');
     if(fallback)assert(vectors===count && soft===halos,'fallback should retain all vector marks and labels');
     else assert(rims===count && prepared===halos,'touch artwork was not ready at first map visit');
     assert(report.mapMarks.sizes.every(n=>n>=48*(android?2.625:3)),'undersized travel marker');
     console.log('Travel marker cache',JSON.stringify(report.mapMarks));
     await tap('#travel-log .rpg-close','body:not(:has(#travel-log))','jitter');
   }
 }
 // Interrupt deferred routes/labels with an immediate close. A stale
 // callback must not resurrect the panel or change the next tap target.
 if(await page.locator(open).count())await tap(menu,closed);
 for(const gesture of ['tap','jitter','tap','jitter']){
   assert(await tap('.chart-shortcut','#travel-log',gesture),'direct map open');
   assert(await tap('#travel-log .rpg-close','body:not(:has(#travel-log))',gesture),'direct map close');
 }
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 assert.equal(await page.locator('#travel-log').count(),0);
 if(url.searchParams.get('devicePerf')==='1'){
   if(await page.locator(open).count())await tap(menu,closed);
   await page.locator('.device-perf > button').tap();
   const perf=page.locator('.device-perf section');
   await perf.waitFor();
   const values=await perf.locator('article > div').evaluateAll(rows=>Object.fromEntries(
     rows.map(n=>[n.querySelector('span').textContent,n.querySelector('b').textContent])));
   const stats=report.touchStats={
     counts:values['菜单触控次数 / ≥50 毫秒'],
     delays:values['排队 / 松手到下一帧 P95'],
   };
   console.log('Menu touch stats',stats);
   assert.equal(parseInt(stats.counts,10),runs.length+burst.length,'dropped, cancelled or duplicate menu samples');
   assert.match(stats.delays,/^[\d.]+ ms \/ [\d.]+ ms$/);
   await perf.getByRole('button',{name:'收起',exact:true}).tap();
   await perf.waitFor({state:'hidden'});
 }
 assert.deepEqual(errors,[]);
 assert(runs.length>=16 && runs.every(s=>s.pass),'failed controls '+runs.filter(r=>!r.pass).length);
}finally{await writeFile(out,JSON.stringify(report,null,2));await browser.close();}
