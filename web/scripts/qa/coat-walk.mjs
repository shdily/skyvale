// Walk the pier under the regular follow camera. Measure the inside edge of
// each riding panel in hip space so the test is independent of the heading.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url,out] = process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome'});
const report = {errors:[],runs:[]};
try {
  for (const compact of [false,true]) {
    const page = await browser.newPage({
      viewport: compact ? {width:844,height:390} : {width:1920,height:1080},
      hasTouch:compact, isMobile:compact,
    });
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{ if(m.type()==='error') report.errors.push(m.text()); });
    await page.addInitScript(low=>{
      if(low) {
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if (!r.isWebGLRenderer) return;
        const render=r.render;
        let left,right,mantle;
        const edge=(mesh,side)=>{
          const geo=mesh.geometry;
          const {widthSegments:w,heightSegments:h}=geo.parameters;
          const point=mesh.position.clone();
          const transform=mesh.parent.matrix.clone().multiply(mesh.matrix);
          const values=[];
          for(let row=0;row<=h;row++){
            point.fromBufferAttribute(geo.attributes.position,row*(w+1)+(side<0?w:0));
            values.push(point.applyMatrix4(transform).x);
          }
          return values;
        };
        r.render=function(scene,camera) {
          const hdr=camera.isPerspectiveCamera && r.getRenderTarget()?.depthTexture;
          const result=render.apply(this,arguments);
          if(hdr && window.walkSamples){
            left??=scene.getObjectByName('voyager-left-tail');
            right??=scene.getObjectByName('voyager-right-tail');
            mantle??=scene.getObjectByName('voyager-mantle');
            if(left && right && mantle){
              const a=edge(left,-1),b=edge(right,1);
              window.walkSamples.push({x:window.__worldPerf.x,min:Math.min(...b)-Math.max(...a),
                hem:b.at(-1)-a.at(-1),sway:mantle.parent.rotation.x});
            }
          }
          return result;
        };
      });
    },compact);
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:90000});
    await page.evaluate(()=>{
      window.__worldSetWeather('sunset',true);
      window.__worldPlacePlayer(-87,10,Math.PI/2,.10,6);
    });
    await page.waitForTimeout(600);
    await page.evaluate(()=>window.walkSamples=[]);
    const tag=compact?'compact':'full';
    const until=x=>page.waitForFunction(x=>window.__worldPerf.x<=x,x,{timeout:15000});
    await page.keyboard.down('w');
    try {
      await until(-92);
      await page.screenshot({path:join(out,tag+'-walk.png')});
      await page.keyboard.down('Shift');
      await until(-99);
      await page.screenshot({path:join(out,tag+'-run.png')});
      await until(-107);
    } finally {
      await page.keyboard.up('Shift');
      await page.keyboard.up('w');
    }
    await page.waitForTimeout(500);
    const samples=await page.evaluate(()=>window.walkSamples);
    const min=Math.min(...samples.map(v=>v.min));
    const hem=Math.min(...samples.map(v=>v.hem));
    const range=Math.max(...samples.map(v=>v.sway))-Math.min(...samples.map(v=>v.sway));
    console.log(tag,samples.length,min,hem,range);
    report.runs.push({tag,min,hem,range,samples});
    await page.close();
  }
  for(const r of report.runs) {
    assert.ok(r.samples.length>20 && r.range>.05,r.tag+' motion');
    assert.ok(r.samples[0].x-r.samples.at(-1).x>=19,r.tag+' distance');
    assert.ok(r.min>0 && r.hem>0,r.tag+' panel overlap');
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await browser.close();
  await writeFile(join(out,'walk.json'),JSON.stringify(report));
}
