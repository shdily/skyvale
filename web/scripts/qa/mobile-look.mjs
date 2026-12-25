// Compare the same touch swipe and portal approach on two built versions.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [url,dir,rate='4']=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
await mkdir(dir,{recursive:true});
const viewport={width:844,height:390};
const browser=await chromium.launch({channel:'chrome'});
const report={viewport,rate:+rate,errors:[],intermediateCapture:!process.argv.includes('--continuous')};
try {
  const page=await browser.newPage({viewport,screen:viewport,isMobile:true,hasTouch:true,deviceScaleFactor:3});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text().slice(0,180))});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
    Object.defineProperty(navigator,'deviceMemory',{get:()=>4});
    const turns=window.turns={frames:[],moves:[],tasks:[],phase:'load'};
    const marks=()=>performance.now();
    new PerformanceObserver(l=>l.getEntries().forEach(t=>turns.tasks.push([turns.phase,Math.round(t.startTime),Math.round(t.duration)]))).observe({type:'longtask'});
    window.addEventListener('pointermove',e=>turns.moves.push([turns.phase,marks(),e.clientX,e.clientY]),true);
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const render=r.render;
      let yaw=0;
      r.render=function(scene,camera){
        const target=this.getRenderTarget();
        const result=render.apply(this,arguments);
        if (!this.domElement.matches('.world__canvas canvas')) return result;
        if(target?.depthTexture&&camera.isPerspectiveCamera&&target.texture.type===1016){
          const v=camera.matrixWorld.elements;
          yaw=Math.atan2(v[8],v[10]);
        }
        if(!target&&scene.children[0]?.material?.uniforms?.tDrawn)
          turns.frames.push([turns.phase,marks(),yaw,this.domElement.width,this.domElement.height]);
        return result;
      };
    });
  });
  const cdp=await page.context().newCDPSession(page);
  await page.goto(new URL('#/world',url).href,{waitUntil:'commit'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf&&!document.querySelector('.world__loading'),null,{timeout:90000});
  await page.waitForTimeout(800);
  if(report.intermediateCapture)await page.screenshot({path:join(dir,'start.png')});
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:+rate});
  const mark=phase=>page.evaluate(phase=>{window.turns.phase=phase},phase);
  async function drag(phase){
    await mark(phase);
    const touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:176,id:2}]});
    await touch('touchStart',632);
    for(let i=1;i<=64;i++)await touch('touchMove',632-6*i);
    await touch('touchEnd');
    await page.waitForTimeout(550);
  }
  await drag('turn');
  await mark('approach');
  // Reproducible start on the walkable approach, outside the interaction radius.
  await page.evaluate(()=>window.__worldPlacePlayer(-62,-65,0,.14,8));
  await page.keyboard.down('w');
  await page.waitForTimeout(1200);
  await page.keyboard.up('w');
  await page.waitForTimeout(1100);
  await drag('near');
  // Keep synchronous screenshot readback outside the measured gestures.
  await mark('capture');
  if(report.intermediateCapture)await page.screenshot({path:join(dir,'near.png')});
  // Hold the left stick with one finger while the other sweeps the camera.
  const stick=await page.getByRole('button',{name:'移动摇杆'}).boundingBox();
  assert.ok(stick);
  const start={x:stick.x+stick.width/2,y:stick.y+stick.height/2,id:1};
  const forward={...start,y:start.y-stick.height*.32};
  const position=()=>page.evaluate(()=>[window.__worldPerf.x,window.__worldPerf.z]);
  const dispatch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const gestures=process.argv.includes('--repeat')?['walkTurn0','walkTurn1','walkTurn2','walkTurn3']:['walkTurn'];
  const trace=process.argv.includes('--trace');
  if(trace)await cdp.send('Tracing.start',{categories:'devtools.timeline,cc,gpu,blink.user_timing,input,latencyInfo,v8,disabled-by-default-gpu.service,toplevel',transferMode:'ReturnAsStream'});
  for(const phase of gestures){
    const begin=await position();
    if(trace)await page.evaluate(k=>performance.mark(k),phase);
    await mark(phase);
    await dispatch('touchStart',start);
    await dispatch('touchMove',forward);
    await dispatch('touchStart',forward,{x:600,y:160,id:2});
    for(let i=1;i<=48;i++)await dispatch('touchMove',forward,{x:600-6*i,y:160,id:2});
    await dispatch('touchEnd');
    await page.waitForTimeout(400);
    const finish=await position();
    report.metres=Math.hypot(begin[0]-finish[0],begin[1]-finish[1]);
    assert.ok(report.metres>.4,'left stick did not move the player while turning');
    if(gestures.length>1)(report.distances??=[]).push(report.metres);
  }
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  if(trace){
    const complete=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
    await cdp.send('Tracing.end');
    const {stream}=await complete;
    let json='';
    for(;;){
      const {data,eof}=await cdp.send('IO.read',{handle:stream});
      json+=data;
      if(eof)break;
    }
    await cdp.send('IO.close',{handle:stream});
    const {traceEvents:events}=JSON.parse(json);
    const threads=new Map(events.filter(t=>t.name==='thread_name').map(t=>[t.tid,t.args.name]));
    const zero=events.find(t=>t.name===gestures[0]).ts;
    const timeline=events.filter(t=>t.dur>8000||t.name==='FireAnimationFrame'||t.name==='EventDispatch'||t.name==='DrawFrame').map(t=>[
      +((t.ts-zero)/1000).toFixed(1),+((t.dur??0)/1000).toFixed(1),threads.get(t.tid),t.name,t.args?.data?.type??t.args?.src_func
    ]).sort((a,b)=>a[0]-b[0]);
    await writeFile(join(dir,'touch-trace.json'),JSON.stringify(timeline));
  }
  const raw=await page.evaluate(()=>window.turns);
  await writeFile(join(dir,'frames.json'),JSON.stringify(raw));
  for(const phase of ['turn','approach','near',...gestures]){
    const fs=raw.frames.filter(x=>x[0]===phase);
    const dt=fs.slice(1).map((x,i)=>x[1]-fs[i][1]).sort((a,b)=>a-b);
    const moves=raw.moves.filter(x=>x[0]===phase);
    const last=moves.at(-1)?.[1];
    const finish=last&&fs.find(f=>f[1]>=last);
    const end=fs.at(-1);
    const lag=finish?Math.abs(Math.atan2(Math.sin(end[2]-finish[2]),Math.cos(end[2]-finish[2])))*180/Math.PI:0;
    const moving=fs.filter(f=>f[1]>=moves[0]?.[1] && f[1]<=last);
    const activeIntervals=moving.slice(1).map((x,i)=>x[1]-moving[i][1]);
    report[phase]={activeMax:activeIntervals.length?Math.round(Math.max(...activeIntervals)):null,n:fs.length,moves:moves.length,size:end?.slice(3),p50:Math.round(dt[Math.floor(dt.length*.5)]),
      p95:Math.round(dt[Math.floor(dt.length*.95)]),max:Math.round(dt.at(-1)),tailDegrees:+lag.toFixed(2),
      longTasks:raw.tasks.filter(t=>t[0]===phase).map(t=>t[2])};
    assert.ok(fs.length>3 && (phase==='approach'||moves.length>12),phase);
    if (moves.length) assert.ok(Math.abs(end[2]-fs[0][2])>.5);
  }
  await page.screenshot({path:join(dir,'walk-turn.png')});
  assert.deepEqual(report.errors,[]);
} finally {
  console.log(report);
  await writeFile(join(dir,'summary.json'),JSON.stringify(report,null,2));
  await browser.close();
}
