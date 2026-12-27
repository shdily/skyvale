// Usage: node scripts/qa/world-frame-budget.mjs http://127.0.0.1:4285/ report.json [touch|desktop] [duration-ms]
// Count full world submissions, not requestAnimationFrame ticks or averaged FPS from the HUD.
// Chrome's touch emulation exercises the phone rendering path, not phone hardware.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const [host, file, mode='touch', duration='3000'] = process.argv.slice(2);
assert(['touch','desktop'].includes(mode) && Number(duration)>=1000 && file);
const url = new URL(host);
assert(['127.0.0.1','localhost'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
const touch=mode==='touch';
const viewport=touch ? {width:932,height:430} : {width:1920,height:1080};
const browser=await chromium.launch({channel:'chrome'});
const report={mode,viewport,errors:[],routes:[]};
try {
  const page=await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?3:1});
  page.on('pageerror', e=>{ if(report.errors.length<5) report.errors.push(e.stack||e.message); });
  page.on('console', m=>{if(m.type()==='error'||/GL_INVALID|context lost/i.test(m.text())) report.errors.push(m.text().slice(0,300));});
  await page.addInitScript(()=>{
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer||window.profileWorld) return;
      const gl=r.getContext(), ext=gl.getExtension('WEBGL_debug_renderer_info');
      const meter=window.profileWorld={gpu:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER),rows:null};
      const draw=r.render;
      // Count the complete frame even if the mirror render is nested
      // inside the water draw or submitted ahead of the main render.
      r.info.autoReset=false;
      r.info.reset();
      let start, yaw;
      r.render=function(scene,camera){
        const target=r.getRenderTarget();
        const world=target?.depthTexture&&camera.isPerspectiveCamera&&target.width===r.domElement.width;
        if(target && camera.isPerspectiveCamera) start ??= performance.now();
        if(world){
          const e=camera.matrixWorld.elements;
          yaw=Math.atan2(e[8],e[10]);
          meter.buffer=[target.width,target.height,target.samples];
          meter.canvas=r.domElement;
        }
        const result=draw.apply(this,arguments);
        if(!target && scene.children[0]?.material?.uniforms?.tDrawn) {
          const now=performance.now();
          if(meter.rows && start!==undefined) {
            meter.rows.push([now,now-start,yaw,r.info.render.calls,r.info.render.triangles]);
          }
          r.info.reset();
          start=undefined;
        }
        return result;
      };
    });
  });
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&window.profileWorld?.buffer&&!document.querySelector('.world__loading'),null,{timeout:90000});
  Object.assign(report,await page.evaluate(()=>({gpu:profileWorld.gpu,buffer:profileWorld.buffer})));
  console.log(report.gpu,report.buffer);
  const position=()=>page.evaluate(()=>[__worldPerf.x,__worldPerf.y,__worldPerf.z]);
  const stats=values=>{
    values.sort((a,b)=>a-b);
    return [.5,.95,.99,1].map(q=>+values[Math.ceil(values.length*q)-1].toFixed(2));
  };
  const run=async (name,coords,pan=true)=>{
    // Time first entry separately. Don't let the settling period hide
    // a synchronous district build or a first-view shader stall.
    const entryFrames=await page.evaluate(async coords=>{
      profileWorld.rows=[];
      const start=performance.now();
      if(coords) __worldPlacePlayer(...coords);
      await new Promise(resolve=>setTimeout(resolve,coords?1300:750));
      const rows=profileWorld.rows;
      profileWorld.rows=null;
      return rows.map((r,i)=>r[0]-(i===0?start:rows[i-1][0]));
    },coords);
    assert.deepEqual(report.errors,[]);
    assert(entryFrames.length>0,name+' initial frame');
    if(name==='flight'){
      await page.evaluate(()=>{ profileWorld.rows=[]; });
      await page.keyboard.press('e');
      await page.waitForFunction(()=>__worldPerf.gliding,null,{timeout:5000});
      await page.waitForTimeout(800);
      const takeoff=await page.evaluate(()=>{
        const rows=profileWorld.rows;
        profileWorld.rows=null;
        return rows;
      });
      assert(takeoff.length>=3,'first takeoff');
      report.takeoff={
        intervalMs:stats(takeoff.slice(1).map((r,i)=>r[0]-takeoff[i][0])),
        submitMs:stats(takeoff.map(r=>r[1])),
      };
      console.log('takeoff',report.takeoff.intervalMs,report.takeoff.submitMs);
    }
    const before=await position();
    if(pan){
      await page.mouse.move(630,165);
      await page.mouse.down();
    } else await page.keyboard.down('w');
    const rows=await page.evaluate(async ({pan,ms})=>{
      const start=performance.now();
      profileWorld.rows=[];
      while(true){
        await new Promise(requestAnimationFrame);
        const t=(performance.now()-start)/ms;
        if(t>=1) break;
        // Same trajectory and duration even if the device drops frames.
        if(pan) profileWorld.canvas.dispatchEvent(new PointerEvent('pointermove',{
          bubbles:true, pointerId:1, pointerType:'mouse',buttons:1,
          clientX:630-405*Math.sin(Math.PI*t),clientY:165-30*Math.sin(2*Math.PI*t)
        }));
      }
      const data=profileWorld.rows;
      profileWorld.rows=null;
      return data;
    },{pan,ms:Number(duration)});
    if(pan) await page.mouse.up(); else await page.keyboard.up('w');
    const after=await position();
    assert.deepEqual(report.errors,[]);
    assert(rows.length>=3,name);
    const delta=rows.slice(1).map((r,i)=>r[0]-rows[i][0]);
    const travel=Math.hypot(...after.map((v,i)=>v-before[i]));
    const rotation=rows.slice(1).reduce((sum,r,i)=>sum+Math.abs(Math.atan2(Math.sin(r[2]-rows[i][2]),Math.cos(r[2]-rows[i][2]))),0);
    const fps=+(delta.length*1000/(rows.at(-1)[0]-rows[0][0])).toFixed(2);
    const entry={name,fps,before,after,travel,rotation,entryMs:stats(entryFrames),frames:rows.length,intervalMs:stats(delta),submitMs:stats(rows.map(r=>r[1])),
      calls:stats(rows.map(r=>r[3])),triangles:stats(rows.map(r=>r[4])),overBudget:delta.filter(ms=>ms>1000/60+0.5).length,over50:delta.filter(ms=>ms>50).length,over100:delta.filter(ms=>ms>100).length};
    report.routes.push(entry);
    console.log(name,fps,entry.intervalMs,entry.submitMs,entry.triangles[0],entry.over100,travel.toFixed(1),rotation.toFixed(1),entry.entryMs.at(-1));
    assert(pan?rotation>1:travel>1, name+' expected camera or avatar movement');
    if(name==='flight')assert(await page.evaluate(()=>__worldPerf.gliding));
  };
  await run('opening');
  await run('camp',[-22.35,40.5,0]);
  await run('walk',[-22.35,40.5,0],false);
  await run('harbor',[-85,15,0]);
  await run('market',[-331,124,0]);
  await run('castle',[747,-61,0]);
  await run('flight',[-53,227,0,.12,8],false);
  assert.deepEqual(report.errors,[]);
} finally {
  await writeFile(file,JSON.stringify(report,null,2));
  await browser.close();
}
