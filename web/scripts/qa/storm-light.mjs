// Capture live HDR resolves during a naturally occurring discharge and lull.
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],runs:[]};
try{
  for(const compact of [false,true]){
    const viewport={width:1920,height:1080};
    const page=await browser.newPage({viewport,screen:viewport,deviceScaleFactor:1,hasTouch:compact});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
    await page.addInitScript(low=>{
      if(low){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const draw=r.render;
        let sky,world,position;
        r.render=function(scene,camera){
          const result=draw.apply(this,arguments);
          if(camera.isPerspectiveCamera && scene.getObjectByName('player-adventurer')){
            if(!sky)scene.traverse(o=>{
              if(o.material?.uniforms?.uStrike)sky=o.material.uniforms;
            });
            world=scene;
            position=camera.position;
          }
          const state=window.stormRecord;
          if(!state || !sky || r.getRenderTarget() || camera.isPerspectiveCamera)return result;
          const level=sky.uLightningFlash.value;
          const key=level>.92?'peak':level<.002?'lull':null;
          if(key && !state[key]){
            const bolts=[];
            world.traverseVisible(o=>{
              const u=o.material?.uniforms;
              if(u?.uOpacity && o.geometry?.attributes?.position && o.material.transparent && u.uOpacity.value>0){
                const p=position.clone().fromBufferAttribute(o.geometry.attributes.position,0).applyMatrix4(o.matrixWorld);
                const angle=p.clone().sub(position).angleTo(sky.uStrike.value);
                if(angle<.04)bolts.push({angle,emitter:p.toArray()});
              }
            });
            state[key]={level,axis:sky.uStrike.value.toArray(),eye:position.toArray(),bolts,
              clock:performance.now(),data:r.domElement.toDataURL('image/png')};
          }
          return result;
        };
      });
    },compact);
    await page.goto(url+'#/world');
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf.active>0,null,{timeout:60000});
    await page.evaluate(()=>window.__worldSetWeather('storm',true));
    await page.waitForFunction(()=>window.__worldPerf.weather==='storm');
    for(const [name,x,z,eye,target] of [
      ['court',468,-63,[467,27.2,-52],[468,34,-105]],
      ['west',432,-59,[432,27,-56],[442,44,-111]],
      ['path',432,-58.8,null,null]
    ]){
      await page.evaluate(([x,z])=>window.__worldPlacePlayer(x,z,0,.21,6),[x,z]);
      await page.waitForTimeout(350);
      if(eye)await page.evaluate(([eye,target])=>window.__worldFrameCamera(eye,target),[eye,target]);
      await page.waitForTimeout(500);
      await page.evaluate(()=>{window.stormRecord={}});
      await page.waitForFunction(()=>window.stormRecord.peak && window.stormRecord.lull,null,{timeout:20000});
      const {peak,lull}=await page.evaluate(()=>{const a=window.stormRecord;window.stormRecord=null;return a;});
      const tag=(compact?'low-':'full-')+name;
      for(const [k,s] of Object.entries({peak,lull})){
        await writeFile(join(out,tag+'-'+k+'.png'),Buffer.from(s.data.split(',')[1],'base64'));
        delete s.data;
      }
      report.runs.push({tag,peak,lull});
      console.log(tag,peak.level,lull.level,peak.bolts.length);
      assert.ok(peak.bolts.length && peak.eye.every((v,i)=>Math.abs(v-lull.eye[i])<.05),tag);
    }
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
}finally{
  await browser.close();
  await writeFile(join(out,'light.json'),JSON.stringify(report,null,2));
}
