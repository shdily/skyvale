// Set only the two starting positions. Travel, return and recovery use the
// production input, save writer, follow camera and live HDR scene.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [url, out] = process.argv.slice(2);
const pace = process.argv.includes('--pace');
const diagnose = pace && process.argv.includes('--diagnose');
assert.ok(url && out, 'field-motion.mjs URL OUT');
await mkdir(out,{recursive:true});
const report = { frames: [], errors: [] };
const browser = await chromium.launch({channel:'chrome'});
try {
  for (const compact of [false,true]) {
    if (diagnose && compact) continue;
    const profile = compact ? 'touch' : 'desktop';
    const viewport = compact ? {width:844,height:390} : {width:1920,height:1080};
    const page = await browser.newPage({viewport,screen:viewport,hasTouch:compact,isMobile:compact,
      deviceScaleFactor:compact ? 3 : 1});
    page.on('pageerror', e=>report.errors.push(e.message));
    page.on('console', m=>{
      if (m.type()==='error'||/GL_INVALID|SHADER ERROR|context lost/i.test(m.text()))
        report.errors.push(m.text().slice(0,1100));
    });
    await page.addInitScript(([compact,diagnose])=>{
      if (compact) {
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if (!r.isWebGLRenderer) return;
        const render = r.render;
        let lake, player, swifts, hips, arm, butterfly, hdr;
        if (diagnose) {
          window.hitches=[];
          const drawn=new Set();
          const draw=r.renderBufferDirect;
          r.renderBufferDirect=function(camera,scene,geo,mat,object,...rest) {
            const key=geo.id+':'+mat.id;
            if (!drawn.has(key)) {
              drawn.add(key);
              if (window.swimFrames) window.hitches.push([performance.now(),0,'first',object.name,
                object.parent?.name,mat.name,mat.type,mat.customProgramCacheKey().slice(-65),
                object.matrixWorld.elements.slice(12,15),r.getRenderTarget()?.width]);
            }
            return draw.call(this,camera,scene,geo,mat,object,...rest);
          };
          new PerformanceObserver(list=>{
            for (const t of list.getEntries()) window.hitches.push([t.startTime,t.duration,'task']);
          }).observe({entryTypes:['longtask']});
          const gl=r.getContext();
          for (const name of ['linkProgram','getProgramParameter','getActiveUniform','getActiveAttrib','useProgram',
            'texImage2D','bufferData','drawElements','drawElementsInstanced','drawArrays','readPixels']) {
            const fn=gl[name];
            gl[name]=function(...args) {
              if (!window.swimFrames) return fn.apply(this,args);
              const start=performance.now(), result=fn.apply(this,args), ms=performance.now()-start;
              if (ms>3 || name==='linkProgram') window.hitches.push([start,ms,name]);
              return result;
            };
          }
        }
        r.render = function(scene,camera) {
          const target=r.getRenderTarget();
          if (camera.isPerspectiveCamera && target?.depthTexture && target.texture.type===1016
              && target.width===r.domElement.width && target.height===r.domElement.height) {
            hdr=target.texture;
            if (!lake || !player || !butterfly || !swifts) scene.traverse(o=>{
              if (o.material?.uniforms?.uLakeVisibility) lake=o.material.uniforms;
              if (o.name==='player-adventurer') {
                player=o; hips=o.getObjectByName('hips'); arm=o.getObjectByName('upper_arm_l');
              }
              if (o.name==='coastal-swifts') swifts=o;
              if (o.name==='meadow-butterflies') butterfly=o;
            });
            if (player && lake && swifts && butterfly) {
              const {x,y,z}=player.position;
              window.motion = {x,y,z, eye:camera.position.toArray(), pitch:hips.rotation.x, arm:arm.rotation.x,
                trail:lake.uTrail.value.toArray(), strokes:lake.uStrokes.value.map(v=>v.toArray()),
                mirror:lake.uLakeVisibility.value, birds:swifts.geometry.instanceCount,
                flight:swifts.material.uniforms.uFlightTime.value, wind:lake.uWind.value.z,
                butterflies:butterfly.geometry.instanceCount};
            }
          }
          const start=diagnose?performance.now():0;
          const result=render.apply(this,arguments);
          if (diagnose && performance.now()-start>5 && window.swimFrames)
            window.hitches.push([start,performance.now()-start,'render',target?.width,window.motion.z]);
          if (!target && hdr && scene.children?.[0]?.material?.uniforms?.tDrawn?.value===hdr) {
            if (window.swimFrames && window.motion) {
              const m=window.motion;
              window.swimFrames.push([performance.now(),m.z,m.y,m.arm,m.pitch,m.mirror,r.domElement.width,r.domElement.height,r.info.programs.length]);
            }
            hdr=undefined;
          }
          return result;
        };
      });
    },[compact,diagnose]);
    const cdp = await page.context().newCDPSession(page);
    const shot = async name=>{
      const f=await page.evaluate(()=>window.motion);
      report.frames.push({name,profile,...f});
      console.log(profile,name, ...[f.x,f.y,f.z,f.pitch,f.mirror].map(n=>n.toFixed(2)));
      await page.screenshot({path:join(out,profile+'-'+name+'.png')});
      return f;
    };
    const ready = async ()=>{
      await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.motion?.birds > 0,
        null,{timeout:30000});
      await page.evaluate(()=>window.__worldSetWeather('clear',true));
      await page.waitForTimeout(480);
    };
    const move = async (dir,fn)=>{
      const key=dir<0?'w':'s';
      const send=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      if (compact) {
        const stick=await page.getByRole('button',{name:'移动摇杆'}).boundingBox();
        assert.ok(stick);
        const point={id:1,x:stick.x+stick.width/2,y:stick.y+stick.height/2};
        await send('touchStart',[point]);
        await send('touchMove',[{...point,y:point.y+dir*stick.height*.38}]);
      } else await page.keyboard.down(key);
      try { await fn(); }
      catch(e) { await shot('blocked'); throw e; }
      finally { if (compact) await send('touchEnd',[]); else await page.keyboard.up(key); }
    };
    const until = fn=>page.waitForFunction(fn,null,{timeout:10000});
    await page.goto(url+'#/world');
    if (diagnose && process.argv.includes('--composite')) {
      await page.addStyleTag({content:'.world__objective-arrow { will-change: transform; }'});
    }
    await ready();
    if (pace) {
      await page.evaluate(()=>window.__worldPlacePlayer(222,-38,0,.11,5.8));
      await page.waitForTimeout(750);
      await move(-1,async()=>{
        await until(()=>window.motion.z< -39);
        await page.evaluate(()=>{ window.swimFrames=[]; });
        if (diagnose) {
          await until(()=>window.motion.z< -58);
          await cdp.send('Tracing.start',{categories:'devtools.timeline,cc,gpu,blink.user_timing,v8,disabled-by-default-gpu.service,toplevel',transferMode:'ReturnAsStream'});
          report.start=await page.evaluate(()=>{
            new MutationObserver(changes=>{
              if (!window.swimFrames) return;
              for (const m of changes) {
                const el=m.target.nodeType===1?m.target:m.target.parentElement;
                if (!el) continue;
                window.hitches.push([performance.now(),0,'dom',el.getAttribute('class')||el.tagName,
                  m.attributeName,m.attributeName?el.getAttribute(m.attributeName):el.textContent.slice(0,48)]);
              }
            }).observe(document.body,{subtree:true,attributes:true,childList:true,characterData:true});
            performance.mark('lake-trace');
            return performance.now();
          });
        }
        await until(()=>window.motion.z< -66);
      });
      const all=await page.evaluate(()=>{
        const result=window.swimFrames;
        delete window.swimFrames;
        return result;
      });
      if (diagnose) {
        const done=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
        await cdp.send('Tracing.end');
        const {stream}=await done;
        let raw='';
        for (;;) {
          const {data,eof}=await cdp.send('IO.read',{handle:stream});
          raw+=data;
          if(eof)break;
        }
        await cdp.send('IO.close',{handle:stream});
        const {traceEvents:events}=JSON.parse(raw);
        const threads=new Map(events.filter(e=>e.name==='thread_name').map(e=>[e.tid,e.args.name]));
        const mark=events.find(e=>e.name==='lake-trace');
        report.trace=events.filter(e=>e.dur>4000).map(e=>[
          (e.ts-mark.ts)/1000+report.start,e.dur/1000,threads.get(e.tid),e.name,
        ]);
      }
      const stats=frames=>{
        const gaps=frames.slice(1).map(([end],i)=>end-frames[i][0]).sort((a,b)=>a-b);
        return { count:frames.length, fps:1000*gaps.length/(frames.at(-1)[0]-frames[0][0]),
          p95:gaps[Math.floor(gaps.length*.95)], peak:gaps.at(-1), over50:gaps.filter(t=>t>50).length };
      };
      const deep=all.filter(f=>f[2]< -2.60);
      assert.ok(deep.length>40 && deep.every(f=>f[5]>.9 && f[4]>.66));
      const arms=deep.map(f=>f[3]);
      assert.ok(Math.max(...arms)-Math.min(...arms)>1);
      const crossing=stats(all), swimming=stats(deep), size=all[0].slice(6,8);
      assert.ok(all.every(f=>f[6]===size[0]&&f[7]===size[1]));
      console.log(profile,size,crossing,swimming);
      report.frames.push({profile,size,crossing,swimming,all});
      if (diagnose) report.hitches=await page.evaluate(()=>window.hitches);
      await page.close();
      continue;
    }
    await page.evaluate(()=>window.__worldPlacePlayer(-53,227,0,.17,4.3));
    await page.waitForTimeout(500);
    const rest=await shot('meadow');
    await move(-1, async()=>{
      await until(()=>window.motion.z<224);
      const run=await shot('grass');
      assert.ok(run.trail[3]>.4 && run.trail[2]>run.z+.45);
      assert.ok(run.flight>rest.flight && run.wind!==rest.wind && run.birds>=6 && run.butterflies>0);
    });
    await page.waitForTimeout(1350);
    assert.ok((await shot('recover')).trail[3]<.08);
    await page.evaluate(()=>window.__worldPlacePlayer(222,-36,0,.17,5.8));
    await page.waitForTimeout(500);
    await shot('bank');
    await move(-1, async()=>{
      await until(()=>window.motion.y< -1.51);
      await shot('wade');
      await until(()=>window.motion.z< -51);
      const swim=await shot('swim');
      await page.waitForTimeout(330);
      const pull=await shot('pull');
      assert.ok(swim.y< -2.53 && swim.pitch>.68 && swim.eye[1]>-1.35 && swim.mirror>.4);
      assert.ok(pull.strokes.filter(w=>w[3]>0).length>=3 && pull.z<swim.z-.4);
    });
    await page.waitForTimeout(1300);
    const float=await shot('float');
    assert.ok(float.pitch<.41 && float.pitch>.11);
    await move(1,()=>until(()=>window.motion.z> -38));
    await page.waitForTimeout(500);
    const back=await shot('ashore');
    assert.ok(back.y> -1.31 && !back.pitch);
    await move(-1,()=>until(()=>window.motion.z< -49));
    await page.waitForTimeout(2700);
    await page.reload();
    await ready();
    const save=await shot('reload');
    assert.ok(Math.abs(save.x-222)<2 && save.z< -37 && save.z> -49 && save.y>=-1.31 && !save.pitch);
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await browser.close();
  await writeFile(join(out,pace?'pace.json':'motion.json'),JSON.stringify(report,null,2));
}
