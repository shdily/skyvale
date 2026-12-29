// Inspect the live HDR scene after a direct entry and after approaching the outdoor portal.
// Touch traversal is checked separately by sanctuary-traversal.mjs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const [url,dir,save]=process.argv.slice(2);
assert.ok(url && dir && save,'tide-court-review.mjs URL OUT STORAGE_STATE');
const storageState=JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin=new URL(url).origin;
const room=JSON.parse(await readFile('src/world/rpg/sanctuaryContent.json','utf8')).find(r=>r.id==='tide-echo-ruins');
const report={errors:[],samples:[]};
await mkdir(dir,{recursive:true});
const {outputFiles}=await build({stdin:{contents:"export { Raycaster, Vector3 } from 'three';",resolveDir:process.cwd()},
  bundle:true,write:false,format:'iife',globalName:'courtMath'});
const browser=await chromium.launch({channel:'chrome'});
try {
  for (const mode of ['direct','approach','compact']){
    const compact=mode==='compact';
    const viewport=compact?{width:844,height:390}:{width:1920,height:1080};
    const page=await browser.newPage({storageState,viewport,screen:viewport,hasTouch:compact,
      isMobile:compact,deviceScaleFactor:1});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
    await page.addInitScript({content:outputFiles[0].text+'\nwindow.courtMath=courtMath;'});
    await page.addInitScript(low=>{
      if(low){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        window.courtEvents=[];
        for(const name of ['compile','render']){
          const method=r[name];
          r[name]=function(scene,camera){
            const rt=this.getRenderTarget();
            const start=performance.now();
            const result=method.apply(this,arguments);
            if(name==='compile'||(rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera)){
              const dt=performance.now()-start;
              if(name==='render') window.courtFrame={scene,camera};
              if(window.courtMeasure)window.courtEvents.push({name,dt,start,programs:this.info.programs.length,calls:this.info.render.calls});
            }
            return result;
          };
        }
      });
    },compact);
    await page.goto(new URL('#/world',url).href);
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.courtFrame && window.__worldPerf?.active>0,null,{timeout:100000});
    await page.evaluate(()=>{window.courtMeasure=true});
    if(mode==='approach'){
      await page.evaluate(s=>window.__worldPlacePlayer(s.entryX,s.entryZ+6,s.entryYaw),room);
      await page.waitForTimeout(2800);
    }
    const timing=await page.evaluate(id=>{
      const start=performance.now();
      window.__worldEnterSanctuary(id,false);
      return {start,entryMs:performance.now()-start};
    },room.id);
    await page.waitForFunction(id=>window.__worldPerf?.sanctuaryId===id,room.id);
    await page.waitForTimeout(600);
    const data=await page.evaluate(({start})=>{
      window.courtMeasure=false;
      const {scene}=window.courtFrame;
      const rose=scene.getObjectByName('sanctum-rose-window');
      const court=rose.parent;
      const floor=[],materials=new Set();
      let meshes=0,triangles=0,pbr=0;
      court.traverseVisible(o=>{
        if(!o.isMesh)return;
        meshes++;
        triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3*(o.isInstancedMesh?o.count:1);
        for(const m of [o.material].flat()){
          if(m.isMeshStandardMaterial||m.isMeshPhysicalMaterial)pbr++;
          materials.add(m.uuid);
        }
        if(o.name.startsWith('tide-crown-') || (o.geometry.type==='CylinderGeometry' && o.geometry.parameters.radiusTop===18.5))floor.push(o);
      });
      const {Raycaster,Vector3}=window.courtMath;
      const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,1.35);
      let misses=0,points=0,maxError=0;
      for(let i=-35;i<=35;i++)for(let j=0;j<=54;j++){
        const z=Math.max(-61,-34.4-j*.5);
        ray.ray.origin.set(i*.5,2.2,z);
        const hit=ray.intersectObjects(floor,false)[0];
        points++;
        if(!hit)misses++;
        else maxError=Math.max(maxError,Math.abs(1.1-hit.point.y));
      }
      const events=window.courtEvents;
      const first=events.find(t=>t.name==='render' && t.start>=start);
      return {low:window.__worldPerf.sanctuaryLowSpec,meshes,triangles,pbr,materials:materials.size,
        touch:matchMedia('(pointer: coarse)').matches,ram:navigator.deviceMemory,cores:navigator.hardwareConcurrency,
        points,misses,maxError,firstRenderMs:first.start+first.dt-start,
        events:events.filter(t=>t.name==='compile'||t.dt>8||t===first)};
    },timing);
    report.samples.push({mode,...timing,...data});
    console.log(mode,Math.round(timing.entryMs),Math.round(data.firstRenderMs),data.meshes,data.triangles,data.misses,data.maxError);
    const stops=report.samples.at(-1).stops=[];
    for(const [x,z,label] of [[0,-37.2,'arrival'],[16.7,-35,'corner'],[-16.7,-35,'west'],
      [-16.7,-60.4,'far-west'],[16.7,-60.4,'far-east'],[0,-55,'return']]){
      await page.evaluate(({x,z})=>window.__worldPlacePlayer(x,z,0,.12,6),{x,z});
      await page.waitForTimeout(390);
      const at=await page.evaluate(()=>{const {x,y,z}=window.__worldPerf;return {x,y,z}});
      stops.push({label,...at});
      assert.ok(Math.hypot(at.x-x,at.z-z)<.35 && Math.abs(at.y-1.1)<.06,JSON.stringify(at));
      await page.screenshot({path:join(dir,mode+'-'+label+'.png')});
    }
    await page.evaluate(()=>window.__worldExitSanctuary());
    await page.waitForFunction(()=>!window.__worldPerf.sanctuaryId);
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  for(const s of report.samples) {
    // Memory may change the upload budget. The room keeps its authored detail.
    assert.equal(s.touch,s.mode==='compact',s.mode+' input');
    assert.equal(s.low,false,s.mode+' unexpectedly reduced room detail');
    if(s.mode==='compact') assert.deepEqual([s.ram,s.cores],[2,4]);
    for(const key of ['meshes','triangles','materials','points']) {
      assert.ok(s[key]>0,s.mode+' missing '+key);
      assert.equal(s[key],report.samples[0][key],s.mode+' '+key+' differs from direct entry');
    }
    assert.equal(s.pbr,0);
    assert.equal(s.misses,0);
    assert.ok(s.maxError<.04);
  }
} finally {
  await writeFile(join(dir,'court.json'),JSON.stringify(report,null,2));
  await browser.close();
}
