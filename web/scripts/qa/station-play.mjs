// Use the public chapter route and normal controls. Observe the rendered HDR
// scene only, never call game actions through the scene tree.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root=process.env.ECHO_QA_URL ?? 'http://127.0.0.1:5420/';
const out=process.argv[2];
await mkdir(out,{recursive:true});
const chapters=JSON.parse(await readFile(process.argv[3],'utf8')).filter(r=>r.choices);
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],requests:[],stations:[]};
const openingViews = ['showcase-harbor-sunset.webp', 'sanctuary-illusion-ocean.webp',
  'sky-city.webp', 'world-canyon-dawn.webp', 'tide-eve.webp', 'cloud-crown.webp', 'bell-market.webp'].map(name => new URL('art/'+name,root).href);
let openingRequests;
const [width,height]=(process.env.ECHO_STATION_VIEW??'1920x1080').split('x').map(Number);
report.viewport={width,height};
const page=await browser.newPage({viewport:{width,height},isMobile:width<1100,deviceScaleFactor:1,hasTouch:true});
page.setDefaultTimeout(24000);
if(process.env.ECHO_TRACE) {
  const {build}=await import('esbuild');
  const built=await build({stdin:{contents:"export { Raycaster } from 'three';",resolveDir:process.cwd()},
    bundle:true,write:false,format:'iife',globalName:'optics'});
  await page.addInitScript({content:built.outputFiles[0].text+'\nwindow.optics=optics;'});
}
await page.addInitScript(()=>{
  window.__THREE_DEVTOOLS__=new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if (!r.isWebGLRenderer) return;
    const render=r.render;
    r.render=function(scene,camera) {
      const rt=this.getRenderTarget();
      if (camera.isPerspectiveCamera && rt?.depthTexture && rt.texture.type===1016
        && rt.width===this.domElement.width && rt.height===this.domElement.height) {
        window.stationFrame={scene,camera};
      }
      return render.call(this,scene,camera);
    };
  });
});
page.on('request',req=>{
  if(/\.(?:glb|gltf|hdr|exr|jpe?g|png|webp)$|\/models\//i.test(new URL(req.url()).pathname)) report.requests.push(req.url());
});
page.on('pageerror',e=>report.errors.push(e.message));
page.on('console',e=>{if(e.type()==='error'||/shader error|GL_INVALID|context lost/i.test(e.text()))report.errors.push(e.text())});
const record=()=>writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
try {
  for(const {id,choices} of chapters) {
    if(process.argv.length>4&&!process.argv.slice(4).includes(id)) continue;
    console.log('Opening',id);
    await page.goto(root+'#/world?node='+id,{waitUntil:'domcontentloaded'});
    const card=page.locator('.world__island-card').filter({hasText:'遗迹 '+id});
    const buttons=card.locator('.world__model-choices button');
    await buttons.first().waitFor();
    if (!openingRequests) {
      const preload = await page.locator('link[rel="preload"][as="image"]').evaluate(link => link.href);
      assert.equal(report.requests[0], preload);
      assert.ok(report.requests.every(url => openingViews.includes(url)), 'Unexpected opening asset');
      assert.equal(new Set(report.requests).size, report.requests.length, 'Duplicate poster request');
      openingRequests = report.requests.slice();
    }
    assert.equal(await buttons.count(),choices);
    await page.waitForFunction(()=>window.stationFrame?.scene.getObjectByName('station-instrument'));
    const readRig=()=>page.evaluate(()=>{
      const {scene,camera}=window.stationFrame;
      const rig=scene.getObjectByName('station-instrument');
      const room=scene.children.find(n=>n.name.startsWith('sanctuary-stage-'));
      const info={scene:scene.name,room:room?.name,dais:!!scene.getObjectByName('lesson-dais'),
        meshes:0,pbr:[],selected:[],buttons:[]};
      scene.traverse(o=>{
        for(const m of [o.material].flat()) if(m?.isMeshStandardMaterial||m?.isMeshPhysicalMaterial) info.pbr.push(o.name);
      });
      rig.traverse(o=>{
        if(!o.isMesh)return;
        info.meshes++;
        if(Number.isInteger(o.userData.lessonChoice)){
          if(o.material.emissiveIntensity>.8)info.selected.push(o.userData.lessonChoice);
          if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();
          const p=o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld).project(camera);
          info.buttons.push([o.userData.lessonChoice,(p.x+1)*innerWidth*.5,(1-p.y)*innerHeight*.5]);
        }
      });
      return info;
    });
    // A long chapter must leave both actions above the panel's scroll area.
    const exit=card.getByRole('button',{name:'继续探索'});
    const onScreen=await exit.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return box.bottom<=innerHeight+1 && el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
    });
    assert.ok(onScreen,'Return is covered at '+id);
    const before=await readRig();
    const span = await page.evaluate(() => {
      const {scene,camera} = window.stationFrame;
      const stage=scene.getObjectByName('lesson-dais');
      const point=stage.position.clone().setY(1.85);
      const left=point.clone().setX(-3.3).project(camera);
      const right=point.clone().setX(3.3).project(camera);
      const center=point.project(camera);
      return {width:Math.round((right.x-left.x)*innerWidth/2),
        clear:document.elementFromPoint((center.x+1)*innerWidth/2,(1-center.y)*innerHeight/2)?.tagName==='CANVAS'};
    });
    assert.ok(span.clear && span.width>=Math.min(height*.6,width*.34),id+' obscured or too small');
    before.dial=span;
    if(process.env.ECHO_TRACE) {
      before.trace=await page.evaluate(()=>{
        const {scene,camera}=window.stationFrame;
        const rig=scene.getObjectByName('station-instrument');
        const center=rig.getWorldPosition(camera.position.clone());
        const delta=center.clone().sub(camera.position);
        const ray=new window.optics.Raycaster(camera.position,delta.clone().normalize(),.01,delta.length()-.2);
        const hits=[];
        scene.traverseVisible(o=>{
          if(!o.isMesh || o.isInstancedMesh || o.geometry.isInstancedBufferGeometry || o.material.transparent) return;
          let n=o;
          const names=[];
          while(n && n!==rig){
            if(n.name)names.push(n.name);
            n=n.parent;
          }
          if(n===rig) return;
          const h=ray.intersectObject(o,false)[0];
          if(h)hits.push({path:names,d:h.distance,p:h.point.toArray(),origin:o.getWorldPosition(center.clone()).toArray()});
        });
        return {eye:camera.position.toArray(),center:center.toArray(),hits:hits.sort((a,b)=>a.d-b.d).slice(0,4)};
      });
      console.log(JSON.stringify(before.trace));
    }
    assert.equal(before.scene,'lesson-'+id);
    assert.ok(before.dais && before.room, 'Missing chapter dais or sanctuary');
    assert.deepEqual(before.pbr,[]);
    assert.equal(before.buttons.length,choices);
    const modes=[];
    for(let i=0;i<choices;i++){
      await buttons.nth(i).tap();
      assert.equal(await buttons.nth(i).getAttribute('aria-pressed'),'true');
      assert.deepEqual((await readRig()).selected,[i]);
      modes.push(await buttons.nth(i).innerText());
    }
    const [pause,step]=await card.locator('.world__model-step').all();
    await pause.tap();
    assert.equal(await pause.getAttribute('aria-pressed'),'true');
    for(let i=1;i<=8;i++){
      await step.tap();
      assert.match(await step.innerText(),new RegExp(i+'/8'));
      if(i===5) await page.screenshot({path:join(out,id+'.png')});
    }
    const slider=card.locator('.station-console__track');
    await slider.press('Home');
    for(let s=0;s<3;s++)await slider.press('ArrowRight');
    assert.match(await step.innerText(),/4\/8/);
    await pause.tap();
    assert.equal(await pause.getAttribute('aria-pressed'),'false');
    await page.waitForFunction(()=>document.querySelector('.station-console__track')?.value!=='4');
    const picks=[];
    for(const [key,x,y] of before.buttons){
      if(x<0||x>=width||y<0||y>=height) continue;
      const surface=await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.tagName,[x,y]);
      if(surface!=='CANVAS') {console.log('Covered',x,y,surface);continue;}
      await page.touchscreen.tap(x,y);
      await page.waitForTimeout(60);
      if(await buttons.nth(key).getAttribute('aria-pressed')==='true')picks.push(key);
    }
    if (picks.length!==choices)report.errors.push(id+' projected '+picks.length+'/'+choices);
    assert(await card.evaluate(c=>c.scrollWidth<=c.clientWidth+1),id+' horizontal overflow');
    const verify = card.getByRole('button',{name:'验证知识'});
    await verify.tap();
    const question = card.locator('.world__model-check');
    await question.waitFor();
    assert.ok(await question.evaluate(el=>{
      const b=el.getBoundingClientRect(), parent=el.parentElement.getBoundingClientRect();
      return b.top<parent.bottom && b.bottom>parent.top;
    }),'Hidden question '+id);
    await card.getByRole('button',{name:'收起验证'}).tap();
    await exit.tap();
    await card.waitFor({state:'hidden'});
    await page.waitForFunction(()=>!window.stationFrame.scene.getObjectByName('station-instrument'));
    report.stations.push({id,before,modes,picks,exited:true});
    await record();
    console.log(id,'controls',choices,'direct',picks.length);
  }
  assert.deepEqual(report.errors,[]);
  // A slow opening can cycle its local views. Changing stations must neither
  // reload them nor fetch any additional images or models.
  assert.deepEqual(report.requests, openingRequests);
} catch(error) {
  await page.screenshot({path:join(out,'failure.png')}).catch(()=>{});
  report.errors.push(String(error));
  throw error;
} finally {
  await record();
  await browser.close();
}
