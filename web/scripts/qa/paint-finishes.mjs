// Diagnostic only. The readbacks intentionally synchronize the GPU and must
// never be used as frame timings. Read the selected brush AFTER each draw.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [base,out,device='desktop']=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const compact=device==='compact';
await mkdir(out,{recursive:true});
const report={errors:[],device,shots:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:compact?{width:844,height:390}:{width:1920,height:1080}});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{ if(m.type()==='error')report.errors.push(m.text().slice(0,400)); });
  await page.addInitScript(small=>{
    if(small){
      Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
    }
    const order={
      'painted-joinery':['timber','boards','hull','plaster','tile','rope','bronze','lamp'],
      'painted-instrument':['hull','deck','armor','glass'],
      'painted-relic':['crystal','lens','bronze','enamel'],
    };
    const checks=window.paintChecks={draws:{},mismatches:[],declared:{},programs:{}};
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const gl=r.getContext();
      const direct=r.renderBufferDirect;
      const inspected=new WeakSet();
      r.renderBufferDirect=function(camera,scene,geometry,material){
        const result=direct.apply(this,arguments);
        if(!material.userData.paintFinish||inspected.has(material))return result;
        const family=material.customProgramCacheKey();
        if(!order[family])return result;
        inspected.add(material);
        const name=material.userData.paintFinish;
        const key=family+'/'+name;
        const program=r.properties.get(material).currentProgram;
        const loc=gl.getUniformLocation(program.program,'uFinish');
        const id=loc && gl.getUniform(program.program,loc);
        if(id!==order[family].indexOf(name)||gl.getParameter(gl.CURRENT_PROGRAM)!==program.program){
          checks.mismatches.push({key,id,program:program.id});
        }
        checks.draws[key]=(checks.draws[key]||0)+1;
        checks.programs[program.id]??=[];
        if(!checks.programs[program.id].includes(key))checks.programs[program.id].push(key);
        return result;
      };
      const render=r.render;
      let scanned=false;
      r.render=function(scene,camera){
        if(!scanned && camera.isPerspectiveCamera && r.getRenderTarget()?.depthTexture){
          scanned=true;
          const found=new Set();
          scene.traverse(o=>{
            if(!o.material)return;
            for(const m of [].concat(o.material)){
              const family=m.customProgramCacheKey();
              if(!order[family]||found.has(m))continue;
              found.add(m);
              const name=m.userData.paintFinish;
              const key=family+'/'+name;
              const id=r.properties.get(m).uniforms?.uFinish?.value;
              if(id!==order[family].indexOf(name))checks.mismatches.push({key,id,phase:'prepared'});
              checks.declared[key]=(checks.declared[key]||0)+1;
            }
          });
        }
        return render.apply(this,arguments);
      };
    });
  },compact);
  await page.goto(base+'#/world');
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
  for(const [name,x,z,yaw,weather] of [
    ['home',-87,10,Math.PI/2,'clear'],['quay',-108,10,Math.PI/2,'sunset'],
    ['rain',166,102,0,'rain'],['gate',-62,-90,0,'clear'],['snow',-33,62,-2.7,'snow'],
  ]){
    await page.evaluate(([x,z,yaw,weather])=>{
      window.__worldSetWeather(weather,true);
      window.__worldPlacePlayer(x,z,yaw,.12,7);
    },[x,z,yaw,weather]);
    await page.waitForTimeout(600);
    await page.screenshot({path:join(out,name+'.png')});
    report.shots.push(name);
  }
  await page.goto(base+'#/world?node=1.4',{waitUntil:'commit'});
  await page.locator('.world__island-card .world__model-choices button').first().waitFor();
  await page.waitForTimeout(1600);
  report.shots.push('lesson');
  await page.screenshot({path:join(out,'lesson.png')});
  Object.assign(report,await page.evaluate(()=>window.paintChecks));
}finally{
  await browser.close();
  await writeFile(join(out,'finishes.json'),JSON.stringify(report,null,2));
}
console.log(device,report.declared,report.draws);
assert.deepEqual(report.errors,[]);
assert.deepEqual(report.mismatches,[]);
assert.equal(Object.keys(report.declared).length,15);
assert.deepEqual(Object.keys(report.draws).sort(),Object.keys(report.declared).sort());
for (const kind of ['painted-joinery','painted-instrument','painted-relic']){
  assert.ok(Object.keys(report.draws).some(key=>key.startsWith(kind+'/')),kind);
}
assert.ok(Object.values(report.programs).some(keys=>keys.length>1));
