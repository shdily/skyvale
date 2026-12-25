// Time the real sky draw on the HDR target. Compare depth ordering without
// changing the camera, weather, reflection passes or cloud resolution.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out] = process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome'});
const report = {errors:[],runs:[],comparisons:[]};
try {
  const page = await browser.newPage({viewport:{width:1920,height:1080},reducedMotion:'reduce'});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|context lost/i.test(m.text())) report.errors.push(m.text());});
  await page.addInitScript(()=>{
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const gl = r.getContext(), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const draw = r.render;
      r.render = function(scene,camera){
        const rt = r.getRenderTarget();
        if(!window.skyTest && rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera){
          const sky = scene.getObjectByName('scifi-sky');
          if(sky){
            const t = window.skyTest = {timer:!!timer,sky,order:sky.renderOrder,depth:sky.material.depthTest};
            const pending = [];
            let active;
            sky.onBeforeRender = ()=>{
              if(!t.run || r.getRenderTarget()!==rt)return;
              const now = performance.now();
              if(t.last)t.run.frames.push(now-t.last);
              t.last = now;
              if(!timer)return;
              if(gl.getParameter(timer.GPU_DISJOINT_EXT)){
                t.run.disjoint++;
                for(const item of pending)gl.deleteQuery(item.query);
                pending.length=0;
              }
              while(pending.length && gl.getQueryParameter(pending[0].query,gl.QUERY_RESULT_AVAILABLE)){
                const {query,run} = pending.shift();
                const ms = gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
                gl.deleteQuery(query);
                run.gpu.push(ms);
              }
              active = gl.createQuery();
              gl.beginQuery(timer.TIME_ELAPSED_EXT,active);
            };
            sky.onAfterRender = ()=>{
              if(!active)return;
              gl.endQuery(timer.TIME_ELAPSED_EXT);
              pending.push({query:active,run:t.run});
              active=undefined;
            };
          }
        }
        const t=window.skyTest;
        if(t?.compare){
          t.seen++;
          if(rt?.depthTexture&&camera.isPerspectiveCamera){
            t.target=[rt.width,rt.height,rt.texture.type,scene.getObjectByName('scifi-sky')===t.sky];
          }
        }
        if(t?.compare && rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera &&
            rt.width===1920 && rt.height===1080 && scene.getObjectByName('scifi-sky')===t.sky){
          // Replay identical geometry and uniforms within one animation tick.
          // Separate screen captures cannot compare moving rain or waves.
          t.compare=false;
          t.started=performance.now();
          const renderAt=late=>{
            t.sky.material.depthTest=late;
            t.sky.renderOrder=late?1000:-10;
            r.clear();
            draw.call(r,scene,camera);
            const pixels=new Uint16Array(rt.width*rt.height*4);
            r.readRenderTargetPixels(rt,0,0,rt.width,rt.height,pixels);
            return pixels;
          };
          const warm=renderAt(false),a=renderAt(false),b=renderAt(true);
          let partial=0,alphaMismatch=0,invalid=0;
          let different=0,nonzero=0,settling=0,maxDelta=0,overLimit=0;
          const half=n=>(n>=32768?-1:1)*((n&1023)/1024+((n&31744)?1:0))*2**Math.max(-14,((n>>10)&31)-15);
          for(let i=0;i<a.length;i+=4){
            // Transmission rides in the HDR alpha channel. A depth pass
            // could preserve the visible RGB yet break the shaft mask.
            if(a[i+3]!==b[i+3])alphaMismatch++;
            if(b[i+3]>0 && b[i+3]<0x3c00)partial++;
            if((b[i+3]&0x7c00)===0x7c00)invalid++;
            if(a[i]!==warm[i]||a[i+1]!==warm[i+1]||a[i+2]!==warm[i+2])settling++;
            if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]){
              different++;
              const diff=Math.max(...[0,1,2].map(j=>Math.abs(half(a[i+j])-half(b[i+j]))));
              if(diff>.001)overLimit++;
              maxDelta=Math.max(maxDelta,diff);
            }
            if(a[i]||a[i+1]||a[i+2])nonzero++;
          }
          t.comparison={partial,alphaMismatch,invalid,different,settling,maxDelta,overLimit,nonzero,pixels:a.length/4};
          if (alphaMismatch || overLimit) {
            // Isolate differences in repeated draws without advancing the game.
            // Restore the full live scene before any timing or screen capture.
            const water=scene.getObjectByName('continent-water');
            const weather=scene.getObjectByName('weather-system');
            const reflect=water?.onBeforeRender, visible=weather?.visible;
            const measure=(first,second)=>{
              let rgb=0,alpha=0;
              for(let i=0;i<first.length;i+=4){
                if(first[i]!==second[i]||first[i+1]!==second[i+1]||first[i+2]!==second[i+2])rgb++;
                if(first[i+3]!==second[i+3])alpha++;
              }
              return {rgb,alpha};
            };
            const tests=t.comparison.controls={repeat:measure(b,renderAt(true))};
            try {
              if(water)water.onBeforeRender=()=>{};
              tests.reuseReflection=measure(renderAt(false),renderAt(true));
              if(weather)weather.visible=false;
              tests.reuseWithoutWeather=measure(renderAt(false),renderAt(true));
              if(water)water.onBeforeRender=reflect;
              tests.withoutWeather=measure(renderAt(false),renderAt(true));
            } finally {
              if(water)water.onBeforeRender=reflect;
              if(weather)weather.visible=visible;
            }
          }
          t.elapsed=performance.now()-t.started;
          t.sky.material.depthTest=t.depth;
          t.sky.renderOrder=t.order;
          r.clear();
        }
        return draw.apply(this,arguments);
      };
    });
  });
  await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.skyTest && window.__worldShaderWarmupDone && window.__worldPerf.active>0,null,{timeout:60000});
  Object.assign(report,await page.evaluate(()=>{
    const {timer,order,depth}=window.skyTest;
    return {timer,order,depth};
  }));
  console.log(report.timer,report.order,report.depth);
  for(const [id,weather,x,z,yaw,tilt,zoom] of [
    ['pier','sunset',-87,10,Math.PI/2,.11,6],['meadow','clear',-53,227,.2,-.44,11],
    ['bridge','rain',166,102,0,.11,10],
  ]){
    await page.evaluate(([weather,...pose])=>{
      window.skyTest.run=null;
      window.__worldSetWeather(weather,true);
      window.__worldPlacePlayer(...pose);
    },[weather,x,z,yaw,tilt,zoom]);
    await page.waitForTimeout(850);
    await page.evaluate(()=>{Object.assign(window.skyTest,{run:null,compare:true,comparison:null,started:null,seen:0,target:null,elapsed:null});});
    // Synchronous HDR readback repeats up to ten draws before one animation
    // tick can finish. Account for this separately from the timed 105 frames.
    try{
      await page.waitForFunction(()=>window.skyTest.comparison&&window.skyTest.elapsed!==null,null,{timeout:45000});
    }finally{
      const check=await page.evaluate(()=>{
        const {seen,started,target,elapsed}=window.skyTest;
        return {seen,started,target,elapsed,buffer:window.__worldPerf.buffer};
      });
      report.comparisons.push({id,...check});
      console.log('HDR',id,check);
    }
    const sameFrame=await page.evaluate(()=>window.skyTest.comparison);
    assert.equal(sameFrame.invalid,0);
    console.log(id,sameFrame);
    assert.ok(sameFrame.nonzero>1e6);
    for(const late of (id==='meadow'?[true,false]:[false,true])){
      await page.evaluate(late=>{
        const t=window.skyTest;
        t.run=null;
        t.sky.material.depthTest=late;
        t.sky.renderOrder=late?1000:-10;
      },late);
      await page.waitForTimeout(300);
      await page.screenshot({path:join(out,id+(late?'-late':'-early')+'.png')});
      await page.evaluate(()=>{
        window.skyTest.last=0;
        window.skyTest.run={frames:[],gpu:[],disjoint:0};
      });
      await page.waitForFunction(()=>window.skyTest.run.frames.length>=105,null,{timeout:15000});
      const run=await page.evaluate(()=>window.skyTest.run);
      const q=(a,p)=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length*p)];
      const row={id,late,sameFrame,...run,median:q(run.gpu,.5),p95:q(run.frames,.95)};
      console.log(id,late,run.gpu.length,row.median,row.p95);
      report.runs.push(row);
    }
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await browser.close();
  await writeFile(join(out,'sky-cost.json'),JSON.stringify(report,null,2));
}
