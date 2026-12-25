// Position at the mentor, then use only player-facing controls. Observe the
// submitted HDR scene rather than assuming that a visible HUD means success.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const [url,dir]=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
await mkdir(dir,{recursive:true});
const report={shots:[],errors:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  const viewport=process.argv.includes('--small')?{width:568,height:320}:{width:844,height:390};
  const page=await browser.newPage({viewport,screen:viewport,isMobile:true,hasTouch:true,deviceScaleFactor:2});
  // A screen can be inside the viewport and still be hidden by a vault
  // between camera and board. Cast into the same meshes as the HDR pass.
  const rays = await build({stdin:{contents:"import {Raycaster} from 'three/src/core/Raycaster.js';window.diagramProbe={Raycaster}",resolveDir:process.cwd()},
    bundle:true, write:false, format:'iife'});
  await page.addInitScript({content:rays.outputFiles[0].text});
  page.setDefaultTimeout(16000);
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
    Object.defineProperty(navigator,'deviceMemory',{get:()=>4});
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const draw=r.render;
      r.render=function(scene,camera){
        const target=this.getRenderTarget();
        const result=draw.apply(this,arguments);
        if(camera.isPerspectiveCamera && target?.depthTexture && target.width===r.domElement.width && target.texture.type===1016) {
          window.roomFrame=scene.name;
          window.roomDiagram=null;
          scene.getObjectByName('lesson-dais')?.traverse(m=>{
            if(m.geometry?.type==='PlaneGeometry' && m.material.map?.isCanvasTexture)window.roomDiagram={m,camera,scene};
          });
        }
        return result;
      };
    });
  });
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')report.errors.push(e.text().slice(0,240))});
  await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
  await page.evaluate(()=>window.__worldPlacePlayer(-24,35.6,0));
  const record=async id=>{
    await page.waitForTimeout(300);
    const status=await page.evaluate(()=>{
      const {x,z,sanctuaryId}=window.__worldPerf;
      const panel=document.querySelector('.field-lesson');
      let corners, blocked=[];
      if(window.roomDiagram && panel){
        const {m,camera,scene}=window.roomDiagram;
        const {width,height}=m.geometry.parameters;
        const stone=[];
        scene.traverseVisible(n=>{
          if(n.isMesh && n!==m && !n.material?.transparent && n.material?.depthWrite && camera.layers.test(n.layers))stone.push(n);
        });
        const ray=new window.diagramProbe.Raycaster();
        for(const i of [-.48,-.24,0,.24,.48])for(const j of [-.48,0,.48]){
          const p=m.position.clone().set(i*width,j*height,0).applyMatrix4(m.matrixWorld);
          ray.far=p.distanceTo(camera.position)-.01;
          ray.set(camera.position,p.sub(camera.position).normalize());
          const hit=ray.intersectObjects(stone,false)[0];
          if(hit)blocked.push([i,j,hit.object.name,hit.point.toArray()]);
        }
        const rect=panel.getBoundingClientRect();
        const canvas=document.querySelector('.world__canvas canvas').getBoundingClientRect();
        corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>{
          const p=m.position.clone().set(i*width/2,j*height/2,0).applyMatrix4(m.matrixWorld);
          const aboveDeck=p.y-.55;
          p.project(camera);
          const sx=canvas.left+(1+p.x)*canvas.width/2, sy=canvas.top+(1-p.y)*canvas.height/2;
          const inset=Math.min(sx,sy,innerWidth-sx,innerHeight-sy);
          const clearance=Math.max(rect.left-sx,sx-rect.right,rect.top-sy,sy-rect.bottom);
          return {x:Math.round(sx),y:Math.round(sy),aboveDeck:+aboveDeck.toFixed(3),inset,clearance};
        });
      }
      return {x,z,sanctuaryId,scene:window.roomFrame,corners,blocked,panel:panel && getComputedStyle(panel).backgroundImage};
    });
    report.shots.push({id,...status});
    assert.equal(status.sanctuaryId,null);
    await page.screenshot({path:join(dir,id+'.png')});
    if(status.scene?.startsWith('lesson-')){
      assert.equal(status.corners?.length,4,id+' missing screen quad');
      assert.deepEqual(status.blocked,[],id+' occluded by geometry '+JSON.stringify(status.blocked[0]));
      for(const c of status.corners){
        assert.ok(c.aboveDeck>.05 && c.inset>=3 && c.clearance>=3, id+' obscured diagram '+JSON.stringify(c));
      }
    }
  };
  const prompt=page.locator('.world__interact-prompt').filter({hasText:'苔灯'});
  await prompt.waitFor();
  await record('arrive');
  await prompt.tap();
  const card=page.locator('.field-lesson');
  for(const chapter of ['1.1','1.2']) {
    if(chapter==='1.2')await card.getByRole('button',{name:/^1\.2 ·/}).tap();
    await page.waitForFunction(id=>window.roomFrame==='lesson-'+id,chapter);
    await page.waitForTimeout(1200);
    await record(chapter);
    assert.ok(report.shots.at(-1).panel.includes('76, 48, 29'));
    const steps=card.locator('.field-lesson__demonstration button');
    assert.equal(await steps.count(),5);
    for(let i=0;i<4;i++){
      await steps.nth(i).tap();
      assert.equal(await steps.nth(i).getAttribute('aria-pressed'),'true');
    }
    await steps.last().tap();
    assert.match(await steps.last().innerText(),/播放/);
    await record(chapter+'-paused');
    if(chapter==='1.1' && process.argv.includes('--resize')){
      for(const [width,height] of [[640,360],[650,360],[667,375],[740,360],[812,375],[932,430],[844,390],[568,320]]){
        await page.setViewportSize({width,height});
        await page.waitForTimeout(420);
        await record('paused-'+width);
        assert.match(await steps.last().innerText(),/播放/);
      }
    }
    await steps.last().tap();
    assert.match(await steps.last().innerText(),/暂停/);
  }
  await card.getByRole('button',{name:'退出演示'}).tap();
  await card.waitFor({state:'hidden'});
  await page.waitForFunction(()=>!window.roomFrame.startsWith('lesson-'));
  await record('return');
  const a=report.shots[0],b=report.shots.at(-1);
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<.5);
  assert.deepEqual(report.errors,[]);
  report.passed=true;
} catch(e){
  report.failure=String(e);
  await browser.contexts()[0]?.pages()[0]?.screenshot({path:join(dir,'failure.png')}).catch(()=>{});
  throw e;
} finally {
  await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
}
