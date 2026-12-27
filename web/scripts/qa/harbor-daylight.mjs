// Record the actual outdoor sky, sun, water, stone and shadow camera during
// a weather change with a stationary player. Includes the indoor return path.
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out,mode]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],runs:[]};
try {
  for(const compact of [false,true]){
    const viewport=compact?{width:844,height:390}:{width:1920,height:1080};
    const p=await browser.newPage({viewport,isMobile:compact,hasTouch:compact});
    const run={compact,shots:[]};report.runs.push(run);
    p.on('pageerror',e=>report.errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|context lost/i.test(m.text()))report.errors.push(m.text().slice(0,900))});
    await p.addInitScript(compact=>{
      if(compact){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.samples=[];
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        let sky,water,sun,paint;
        const vec=v=>v.toArray().map(n=>+n.toFixed(5));
        r.render=function(scene,camera){
          const rt=r.getRenderTarget();
          const value=render.apply(this,arguments);
          if(!camera.isPerspectiveCamera||!rt?.depthTexture||rt.width!==r.domElement.width||rt.texture.type!==1016)return value;
          if(!sky||!water||!sun||!paint)scene.traverse(o=>{
            if(o.name==='scifi-sky')sky=o.material.uniforms;
            if(o.name==='scifi-lights')sun=o.children.find(c=>c.isDirectionalLight);
            if(!o.material||Array.isArray(o.material))return;
            if(o.material.uniforms?.uHarborProjection)water=o.material.uniforms;
            if(!paint&&o.material.customProgramCacheKey?.()==='painted-building-piece'){
              const u=r.properties.get(o.material).uniforms;
              if(u?.uSunCol && u?.uHaze)paint=u;
            }
          });
          if(sky&&water&&sun&&paint){
            const shadow=sun.shadow.camera;
            window.samples.push({t:+performance.now().toFixed(1),layer:+sky.uLayers.value.x.toFixed(4),
              sun:vec(sun.position.clone().sub(sun.target.position).normalize()),
              shadow:sun.castShadow&&r.shadowMap.enabled?vec(shadow.getWorldDirection(sun.position.clone()).negate()):null,
              water:vec(water.uSunDir.value),beam:vec(water.uSunColor.value),
              sky:vec(sky.uSunDir.value),stone:vec(paint.uSun.value),dusk:paint.uDusk?.value??null});
          }
          return value;
        };
      });
    },compact);
    await p.goto(url+'#/world');
    await p.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0,null,{timeout:70000});
    await p.evaluate(()=>{window.__worldSetWeather('clear',true);window.__worldPlacePlayer(-87,10,Math.PI/2,.1,6)});
    const take=async(name,delay=500)=>{
      await p.waitForTimeout(delay);
      const snap=await p.evaluate(()=>({frame:window.samples.at(-1),room:window.__worldPerf.sanctuaryId,weather:window.__worldPerf.weather}));
      assert.ok(snap.frame,'missing renderer sample');
      run.shots.push({name,...snap});
      await p.screenshot({path:join(out,(compact?'low':'full')+'-'+name+'.png')});
    };
    await p.waitForFunction(()=>window.samples.length>0,null,{timeout:8000});
    await take('clear',950);
    await p.evaluate(()=>{window.samples=[]});
    // The HUD now controls day/night only. Exercise the gradual weather
    // transition, keeping the same pose for both directions.
    await p.evaluate(()=>window.__worldSetWeather('sunset',false));
    await take('turn',330);
    await p.waitForFunction(()=>window.samples.at(-1)?.layer>.99,null,{timeout:10000});
    await take('amber');
    run.transition=await p.evaluate(()=>window.samples);
    await p.evaluate(()=>window.__worldEnterSanctuary('dawn-cavern',true));
    await p.waitForFunction(()=>window.__worldPerf.sanctuaryId==='dawn-cavern');
    await take('cave');
    await p.evaluate(()=>window.__worldExitSanctuary());
    await p.waitForFunction(()=>window.__worldPerf.sanctuaryId==null);
    await take('shore',950);
    await p.evaluate(()=>{window.__worldSetWeather('sunset',true);window.__worldPlacePlayer(-87,10,Math.PI/2,.1,6)});
    await take('fixed');
    await p.evaluate(()=>window.__worldSetWeather('clear',false));
    await p.waitForFunction(()=>window.samples.at(-1)?.layer<.01,null,{timeout:10000});
    await take('back',1000);
    const diff=(v,w)=>Math.hypot(...v.map((x,i)=>x-w[i]));
    const frames=run.transition.filter(s=>s.layer>.005);
    const times=frames.slice(1).map((s,i)=>s.t-frames[i].t).sort((a,b)=>a-b);
    run.peak=times.at(-1);run.p95=times[Math.floor(times.length*.95)];
    run.axisError=Math.max(...frames.map(s=>Math.max(...[s.water,s.stone,s.sun,s.shadow].filter(Boolean).map(v=>diff(s.sky,v)))));
    console.log(compact,frames.length,run.peak,run.p95,run.axisError);
    if(mode!=='--before'){
      assert.ok(run.axisError<.0001);
      const [clear,,amber,cave,shore,fixed,back]=run.shots.map(x=>x.frame);
      assert.ok(clear.sun[1]>.55&&amber.sun[1]<.31&&amber.beam[2]<clear.beam[2]*.5);
      assert.ok(cave.dusk===0&&shore.dusk>.99&&fixed.dusk===1&&back.dusk===0);
      assert.ok(diff(shore.sky,shore.stone)<.0001);
      assert.ok(diff(shore.sky,shore.water)<.0001);
      assert.ok(diff(cave.stone,shore.stone)>.1);
      if(!compact)assert.ok(diff(fixed.shadow,fixed.sun)<.0001);
      assert.deepEqual(clear.sun,back.sun);
      assert.ok(frames.length>12&&frames.every(f=>Math.abs(f.dusk-f.layer)<.0001));
      if(!compact)assert.ok(frames.every(f=>f.shadow));
    }
    await p.close();
  }
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} finally {
  await writeFile(join(out,'daylight.json'),JSON.stringify(report,null,2));
  await browser.close();
}
