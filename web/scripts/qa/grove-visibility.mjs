// Check submitted tree batches, including trees below a culled parent, on
// identical compact routes. Projected centres do not prove lack of occlusion.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out,save,mode]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
const storageState=JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin=new URL(url).origin;
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],views:[]};
try {
  const page=await browser.newPage({storageState,deviceScaleFactor:1,viewport:{width:844,height:390}});
  const profiler=process.argv.includes('--profile')?await page.context().newCDPSession(page):null;
  const timeline=process.argv.includes('--timeline')?await page.context().newCDPSession(page):null;
  if(profiler){
    assert.equal(mode,'diagnose');
    await profiler.send('Profiler.enable');
    await profiler.send('Profiler.setSamplingInterval',{interval:300});
  }
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if (m.type()==='error') report.errors.push(m.text().slice(0,600));});
  if(mode==='trace'){
    const bundle=await build({stdin:{contents:"export {Raycaster, Vector2} from 'three';",resolveDir:process.cwd()},
      bundle:true,write:false,format:'iife',globalName:'rays'});
    await page.addInitScript({content:bundle.outputFiles[0].text+'\nwindow.rays=rays;'});
  }
  await page.addInitScript(diagnose=>{
    window.stalls=[];
    if(diagnose && PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')){
      new PerformanceObserver(entries=>{
        for(const f of entries.getEntries()) window.stalls.push({
          type:'animation',at:f.startTime,ms:f.duration,scripts:f.scripts.map(s=>
            [s.sourceURL.split('/').at(-1),s.sourceFunctionName,s.sourceCharPosition,s.duration]),
        });
      }).observe({type:'long-animation-frame'});
    }
    Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
    Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      if(diagnose){
        const gl=r.getContext();
        for(const key of ['getProgramInfoLog','getShaderInfoLog','getProgramParameter',
          'bufferData','texImage2D','texSubImage2D','readPixels','drawElements','drawElementsInstanced']){
          const invoke=gl[key];
          gl[key]=function(){
            const at=performance.now();
            const result=invoke.apply(this,arguments);
            const ms=performance.now()-at;
            if(ms>3)window.stalls.push({type:key,at,ms});
            return result;
          };
        }
      }
      const render=r.render, drawn=new Set(), crowns=[];
      let camera, target, world, frame=0;
      window.intervals=[];
      r.render=function(scene,cam){
        const rt=r.getRenderTarget();
        if(!cam.isPerspectiveCamera || !rt?.depthTexture || rt.width!==r.domElement.width ||
           rt.height!==r.domElement.height || rt.texture.type!==1016) return render.apply(this,arguments);
        if(!crowns.length)scene.getObjectByName('macro-groves')?.traverse(obj=>{
          if(!obj.isInstancedMesh || !obj.customDepthMaterial)return;
          crowns.push(obj);
          const original=obj.onBeforeRender;
          obj.onBeforeRender=function(renderer,world,eye){
            if(eye===camera && renderer.getRenderTarget()===target) drawn.add(this);
            return original.apply(this,arguments);
          };
        });
        drawn.clear();
        camera=cam;
        target=rt;
        world=scene;
        const at=diagnose?performance.now():0;
        const result=render.apply(this,arguments);
        const t=performance.now();
        if(diagnose && frame && t-frame>40)window.stalls.push({type:'world',at,ms:t-at,gap:t-frame});
        if(frame)window.intervals.push(t-frame);
        frame=t;
        return result;
      };
      window.inspectValley=()=>{
        const meshes=[],ray=new rays.Raycaster();
        world.traverseVisible(o=>{
          if(o.isMesh&&!o.isInstancedMesh&&!o.geometry?.isInstancedBufferGeometry)meshes.push(o);
        });
        return [[611,166],[628,161],[601,171],[284,198],[346,188]].map(([x,y])=>{
          ray.setFromCamera(new rays.Vector2(x/422-1,1-y/195),camera);
          const hits=ray.intersectObjects(meshes,false).slice(0,6).map(({object:o,point})=>
            [o.name||o.parent.name||o.material.type,...point.toArray().map(Math.round)]);
          const bits=new Uint16Array(4);
          r.readRenderTargetPixels(target,Math.floor(target.width*x/844),Math.floor(target.height*(389-y)/390),1,1,bits);
          return {x,y,hits,bits:[...bits]};
        });
      };
      window.inspectForest=()=>{
        const v=camera.position.clone(),m=camera.matrixWorld.clone();
        const counts={};
        for(const obj of crowns) {
          const k=obj.parent.name;
          const b=counts[k]??={visible:obj.parent.visible,total:0,drawn:0,near:0,missing:0,closest:null,batches:0};
          b.total+=obj.count;
          if(drawn.has(obj)){b.drawn+=obj.count;b.batches++;}
          for(let i=0;i<obj.count;i++){
            obj.getMatrixAt(i,m);
            v.set(0,7,0).applyMatrix4(m).applyMatrix4(obj.matrixWorld);
            const d=v.distanceTo(camera.position);
            v.project(camera);
            if(Math.abs(v.x)>.98||Math.abs(v.y)>.98||Math.abs(v.z)>1||d>155)continue;
            b.near++;
            if(!drawn.has(obj)){
              b.missing++;
              b.closest=Math.min(b.closest??Infinity,d);
            }
          }
        }
        return {eye:camera.position.toArray(),direction:camera.getWorldDirection(v).toArray(),
          counts,buffer:[r.domElement.width,r.domElement.height]};
      };
    });
  },mode==='diagnose');
  await page.goto(url+'#/world');
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0,null,{timeout:90000});
  const views=[
    ['golden',-41,201,-12,24],['mirror',194,193.2,12,38.8],['coast',444,201,11,25],
    ['harbor',-87,10,1,0],['bridge',166,78,0,1],['snow',12,-96,0,-1],
  ];
  if(mode==='diagnose'&&process.argv.includes('--mirror-first')){
    [views[0],views[1]]=[views[1],views[0]];
  }
  for(const [name,x,z,dx,dz] of views){
    await page.evaluate(([name,x,z,dx,dz])=>{
      window.__worldSetWeather(name==='harbor'?'sunset':name==='snow'?'snow':'rain',true);
      window.__worldPlacePlayer(x,z,Math.atan2(dx,dz),.22,8);
    },[name,x,z,dx,dz]);
    await page.waitForTimeout(850);
    await page.evaluate(()=>{window.intervals.length=0;});
    await page.waitForTimeout(1800);
    const sample=await page.evaluate(()=>{
      const times=window.intervals.slice(1).sort((a,b)=>a-b);
      const {x,z,weather}=window.__worldPerf;
      return {...window.inspectForest(),x,z,weather,frames:times.length,
        median:times[Math.floor(times.length*.5)],p95:times[Math.floor(times.length*.95)]};
    });
    if(mode!=='diagnose'||!process.argv.includes('--no-screenshot')){
      await page.screenshot({path:join(out,name+'.png')});
    }
    const groups=Object.values(sample.counts);
    const total=key=>groups.reduce((a,b)=>a+b[key],0);
    console.log(name,total('near'),total('missing'),total('drawn'),sample.p95);
    const view={name,...sample,near:total('near'),missing:total('missing'),drawn:total('drawn')};
    report.views.push(view);
    if(mode==='trace'){
      report.valley=await page.evaluate(()=>window.inspectValley());
      break;
    }
    if(mode==='turn'||mode==='before-turn'||mode==='diagnose'){
      const events=[];
      const collect=chunk=>events.push(...chunk.value);
      let mark;
      if(timeline){
        timeline.on('Tracing.dataCollected',collect);
        await timeline.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,v8,disabled-by-default-devtools.timeline',
          transferMode:'ReportEvents'});
        mark=await page.evaluate(()=>performance.mark('grove-turn').startTime);
      }
      if(profiler)await profiler.send('Profiler.start');
      const start=profiler?await page.evaluate(()=>performance.now()):0;
      await page.mouse.move(397,204);
      await page.mouse.down();
      await page.evaluate(()=>{window.intervals.length=0;window.stalls.length=0;});
      try{
        await page.mouse.move(589,204,{steps:52});
        await page.waitForTimeout(155);
        view.side=await page.evaluate(()=>window.inspectForest());
        await page.mouse.move(397,204,{steps:52});
      }finally{await page.mouse.up();}
      view.turn=await page.evaluate(()=>{
        const t=window.intervals.slice(1).sort((a,b)=>a-b);
        return {frames:t.length,median:t[Math.floor(.5*t.length)],p95:t[Math.floor(.95*t.length)],max:t.at(-1)};
      });
      if(mode==='diagnose'){
        view.stalls=await page.evaluate(()=>window.stalls);
        if(timeline){
          const done=new Promise(resolve=>timeline.once('Tracing.tracingComplete',resolve));
          await timeline.send('Tracing.end');
          await done;
          timeline.off('Tracing.dataCollected',collect);
          const marker=events.find(e=>e.name==='grove-turn');
          assert.ok(marker);
          // Keep only task names and timings from this renderer's main thread.
          view.tasks=events.filter(e=>e.pid===marker.pid&&e.tid===marker.tid&&e.dur>3500)
            .map(e=>({name:e.name,ms:e.dur/1000,at:(e.ts-marker.ts)/1000+mark}))
            .sort((a,b)=>b.ms-a.ms).slice(0,40);
        }
        if(profiler){
          const {profile}=await profiler.send('Profiler.stop');
          await writeFile(join(out,name+'-cpu.json'),JSON.stringify({start,profile}));
          const nodes=new Map(profile.nodes.map(n=>[n.id,n.callFrame]));
          for(const stall of view.stalls.filter(s=>s.type==='world')){
            const byFunction=new Map();
            let time=start;
            for(const [i,id] of profile.samples.entries()){
              const dt=profile.timeDeltas[i]/1000;
              time+=dt;
              const overlap=Math.min(time,stall.at)-Math.max(time-dt,stall.at+stall.ms-stall.gap);
              if(overlap<=0)continue;
              const f=nodes.get(id);
              const k=[f.functionName,f.url.split('/').at(-1),f.lineNumber,f.columnNumber].join('|');
              byFunction.set(k,(byFunction.get(k)??0)+overlap);
            }
            stall.samples=[...byFunction].sort((a,b)=>b[1]-a[1]).slice(0,8);
          }
        }
        if(report.views.length===2) break;
      }
    }
  }
} finally {
  await browser.close();
  await writeFile(join(out,'visibility.json'),JSON.stringify(report,null,2));
}
assert.deepEqual(report.errors,[]);
assert.ok(report.views.every(v=>v.frames>=10 && Object.keys(v.counts).length===3));
assert.ok(report.views.slice(0,3).every(v=>v.near>0));
if(mode==='turn'||mode==='before-turn'){
  assert.ok(report.views.every(v=>v.turn.frames>15 && v.side.direction.reduce((s,n,i)=>s+n*v.direction[i],0)<.98));
}
if(mode!=='baseline'&&mode!=='before-turn'){
  assert.ok(report.views.every(v=>v.missing===0 && (!v.side||Object.values(v.side.counts).every(b=>!b.missing))));
}
