// Unscored lighting audit. Capture the submitted canvas, then test the same
// HDR buffer without each individual display term. Restore it before present.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const [url,out] = process.argv.slice(2);
assert.ok(out && ['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const baseline=process.argv.includes('--before');
const index=process.argv.indexOf('--routes');
const routes=index<0 ? null : JSON.parse(await readFile(process.argv[index+1],'utf8')).routes;
const report={rows:[],errors:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const compact of (baseline?[false]:[false,true])) {
    const viewport=compact?{width:844,height:390}:{width:1920,height:1080};
    const page=await browser.newPage({viewport,screen:viewport,isMobile:compact,hasTouch:compact,deviceScaleFactor:1});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{ if (m.type()==='error') report.errors.push(m.text().slice(0,700)); });
    await page.addInitScript(compact=>{
      if (compact) {
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if (!r.isWebGLRenderer) return;
        const render=r.render;
        let eye;
        r.render=function(scene,camera) {
          if (camera.isPerspectiveCamera && r.getRenderTarget()?.depthTexture) eye=camera.position.toArray();
          const result=render.apply(this,arguments);
          const u=scene.children?.[0]?.material?.uniforms;
          if (!window.lightAudit || r.getRenderTarget() || !u?.tDrawn || !u?.uSunUv) return result;
          const save=window.lightAudit;
          window.lightAudit=null;
          const sun=u.uSunUv.value.toArray(), bloom=u.uGlow.value;
          const gl=r.getContext(), w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
          const pixels=()=>{
            const data=new Uint8Array(w*h*4);
            gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
            return data;
          };
          const full=save===3?r.domElement.toDataURL('image/jpeg',.94):r.domElement.toDataURL('image/png');
          const src=pixels();
          const measure=()=>{
            render.apply(this,arguments);
            const dst=pixels();
            let count=0,peak=0,total=0;
            for(let k=0;k<src.length;k+=4) {
              const delta=Math.max(src[k]-dst[k],src[k+1]-dst[k+1],src[k+2]-dst[k+2]);
              if(delta>8) count++;
              peak=Math.max(peak,delta);
              total+=delta;
            }
            return {area:count/(w*h),peak,mean:total/(w*h)};
          };
          u.uSunUv.value.z=0;
          const beam=measure();
          const isolated=save===2?r.domElement.toDataURL('image/png'):null;
          u.uSunUv.value.z=sun[2];
          u.uGlow.value=false;
          const glow=measure();
          u.uGlow.value=bloom;
          render.apply(this,arguments);
          window.lightResult={full,isolated,eye,sun,bloom,beam,glow,w,h};
          return result;
        };
      });
    },compact);
    await page.goto(url+'#/world');
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf,null,{timeout:70000});
    const snap=async (id,room,coords,weather='clear',eye)=>{
      await page.evaluate(([coords,weather,eye])=>{
        window.__worldSetWeather(weather,true);
        window.__worldPlacePlayer(...coords);
        if (eye) window.__worldFrameCamera(eye,[eye[0]-25,eye[1]+28,eye[2]-33]);
      },[coords,weather,eye]);
      await page.waitForTimeout(routes?360:560);
      await page.evaluate(mode=>{window.lightResult=null;window.lightAudit=mode;},routes?3:baseline?2:1);
      await page.waitForFunction(()=>window.lightResult);
      const {full,isolated,...data}=await page.evaluate(()=>{
        const {x,y,z,sanctuaryId}=window.__worldPerf;
        return {...window.lightResult,feet:[x,y,z],sanctuaryId};
      });
      const key=(compact?'compact-':'')+id;
      for(const [file,img] of [[key,full],[key+'-no-beam',isolated]]) {
        if (img) await writeFile(join(out,file+(routes?'.jpg':'.png')),Buffer.from(img.split(',')[1],'base64'));
      }
      report.rows.push({key,room,coords,weather,compact,...data});
      console.log(key,data.sun.map(x=>x.toFixed(2)).join(','),data.beam.mean.toFixed(2),data.glow.mean.toFixed(2));
    };
    if (routes) {
      // Use the last walkable point reached by the controller. This measures
      // the view from a destination, not completion of its quest.
      for (const r of routes.filter(r=>r.compact===compact && r.passed)) {
        const [x,z]=r.path.at(-1);
        const yaw=Math.atan2(x-r.x,z-r.z);
        await snap(r.id,null,[x,z,yaw,-.18,8]);
        const {feet,sanctuaryId}=report.rows.at(-1);
        report.rows.at(-1).arrived=!sanctuaryId && Math.hypot(feet[0]-x,feet[2]-z)<1.6;
      }
      // Sight line through the southern face of the first harbour drum.
      await snap('blocked-disc',null,[-119,10,0,-.34,8],'clear',[-128,2.1,7.06]);
      await page.close();
      continue;
    }
    for (const [room,z] of [['mirror-illusion',32.7],['dawn-cavern',14],['waterfall-grotto',24],['tide-echo-ruins',42]]) {
      await page.evaluate(room=>window.__worldEnterSanctuary(room,true),room);
      await page.waitForFunction(id=>window.__worldPerf.sanctuaryId===id,room);
      await snap(room,room,[0,z,.032,-.34,8]);
      await snap(room+'-route',room,[0,z,0,.08,9]);
      await snap(room+'-dusk',room,[0,z,.032,-.34,8],'sunset');
      await page.evaluate(()=>window.__worldExitSanctuary());
      await page.waitForFunction(()=>!window.__worldPerf.sanctuaryId);
    }
    for(const weather of ['clear','sunset','rain','snow','storm']) {
      await snap('outdoor-'+weather,null,[-53,227,.032,-.34,8],weather);
    }
    // At the maximum follow-camera pitch the compact sun can still be
    // outside the frame. Use explicit lines of sight for the source tests.
    await snap('open-disc',null,[-53,227,0,-.34,8],'clear',[-53,36,227]);
    await snap('fort-disc',null,[-110,10,0,-.34,8],'clear',[-110,2.2,10]);
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  if (routes) {
    const visits=report.rows.filter(r=>!r.key.endsWith('blocked-disc'));
    assert.equal(visits.length,routes.length);
    assert.deepEqual(visits.filter(r=>!r.arrived).map(r=>r.key),[]);
    for (const row of report.rows.filter(r=>r.key.endsWith('blocked-disc'))) {
      assert.ok(row.sun[2]>0 && row.beam.peak<=1,'Sun passed through tower '+row.key);
    }
  }
  else if (!baseline) {
    for (const row of report.rows.filter(x=>x.room)) assert.equal(row.sun[2],0,row.key);
    for (const compact of [true,false]) {
      const open=report.rows.find(x=>x.compact===compact && x.key.endsWith('open-disc'));
      assert.ok(open.sun[2]>0 && open.beam.peak>0,'missing outdoor sunlight');
    }
  }
} finally {
  await browser.close();
  await writeFile(join(out,'lighting.json'),JSON.stringify(report,null,2));
}
