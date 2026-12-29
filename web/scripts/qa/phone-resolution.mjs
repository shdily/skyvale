// Exercise the live HDR path and menu. Delay RAFs only in this test page to
// make sustained frame pressure reproducible on a fast desktop GPU.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [host,out]=process.argv.slice(2);
const url=new URL(host);
assert(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
try {
  const viewport={width:932,height:430};
  const page=await browser.newPage({viewport,screen:viewport,deviceScaleFactor:3,hasTouch:true,isMobile:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error'||/GL_INVALID|Shader Error|context lost/i.test(e.text()))errors.push(e.text())});
  await page.addInitScript(()=>{
    const next=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>window.slowFrames?next(()=>next(fn)):next(fn);
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const draw=r.render;
      let water, reflected=0, target;
      r.render=function(scene,camera) {
        const rt=r.getRenderTarget(), canvas=r.domElement;
        if(!canvas.matches('.world__canvas canvas'))return draw.apply(this,arguments);
        if(!water && rt && camera.isPerspectiveCamera)scene.traverse(o=>{
          if(o.material?.uniforms?.uHarborReflection)water=o.material.uniforms;
        });
        // The reflected camera can draw before the HDR pass or inside it.
        // A matching width alone could also be a postprocessing target.
        if(water && rt?.texture===water.uHarborReflection.value && camera.isPerspectiveCamera) {
          if(rt.width<384 || rt.height<Math.round(384*canvas.height/canvas.width))throw Error('mirror resolution reduced');
          reflected++;
        }
        if(rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera) {
          if(rt.width!==canvas.width || rt.height!==canvas.height)throw Error('HDR size mismatch');
          target=rt.texture;
          const s=window.meter??={canvas,widths:[],sizes:[],frames:0,mirrors:0,unpaired:0};
          if(s.canvas!==canvas)throw Error('world canvas replaced');
          if(s.widths.at(-1)!==rt.width || s.sizes.at(-1)?.[1]!==rt.height){
            s.widths.push(rt.width);
            s.sizes.push([rt.width,rt.height]);
          }
          s.samples=rt.samples;
        }
        const material=scene.children[0]?.material;
        const result=draw.apply(this,arguments);
        if(!rt && material?.uniforms?.tDrawn && window.meter){
          const s=window.meter;
          if(!target||material.uniforms.tDrawn.value!==target)throw Error('Missing matching HDR pass');
          target=undefined;
          if(!r.shadowMap.enabled || (!s.samples && material.defines?.RESOLVE_CONTOURS!==1))throw Error('AA or shadows missing');
          if(reflected!==1)s.unpaired++;
          s.mirrors+=reflected;
          reflected=0;
          s.frames++;
        }
        return result;
      };
    });
  });
  await page.goto(url.href);
  await page.waitForFunction(()=>window.meter?.frames>5&&!document.querySelector('.world__loading'),null,{timeout:90000});
  const memory=await page.evaluate(()=>navigator.deviceMemory);
  const pixels=memory<=2?1280*720:memory<=4?1600*900:1920*1080;
  const density=Math.min(3,Math.sqrt(pixels/(viewport.width*viewport.height)));
  const dims=d=>[Math.floor(viewport.width*d),Math.floor(viewport.height*d)];
  const [initial]=dims(density);
  assert.deepEqual(await page.evaluate(()=>meter.sizes[0]),dims(density));
  const movingPasses=async()=>{
    const read=()=>page.evaluate(()=>[meter.frames,meter.mirrors,meter.unpaired]);
    // Begin every run at the same visible lake shore, including the first.
    await page.evaluate(()=>__worldPlacePlayer(222,-32,-.19,.135,7));
    await page.waitForFunction(()=>Math.abs(__worldPerf.z+32)<1);
    await page.waitForTimeout(600);
    await page.mouse.move(580,160);
    await page.mouse.down();
    await page.mouse.move(568,160,{steps:6});
    const [start,prior,missed]=await read();
    await page.mouse.move(538,160,{steps:30});
    await page.waitForFunction(n=>meter.frames>=n+15,start);
    const [end,after,unpaired]=await read();
    await page.mouse.up();
    assert.equal(unpaired,missed,'one visible-water reflection per presented frame');
    assert.equal(after-prior,end-start);
    return {frames:end-start,reflections:after-prior};
  };
  const tap=name=>page.getByRole('button',{name,exact:true}).tap();
  const shot=name=>page.screenshot({path:join(out,name+'.png'),scale:'css'});
  await tap('展开菜单');
  await tap('帧率');
  await tap('展开帧率详情');
  await tap('流畅');
  await page.waitForFunction(w=>meter.canvas.width<w,initial);
  const smooth=await page.evaluate(()=>meter.canvas.width);
  await page.waitForTimeout(950);
  await shot('smooth');
  const light=await movingPasses();
  assert.ok(light.reflections>0 && light.reflections===light.frames,JSON.stringify(light));
  await tap('清晰');
  await page.waitForFunction(w=>meter.canvas.width===w,initial);
  const full=await movingPasses();
  assert.equal(full.reflections,full.frames);
  await page.evaluate(()=>{window.slowFrames=true});
  await page.keyboard.down('w');
  await page.waitForTimeout(1650);
  assert.equal(await page.evaluate(()=>meter.canvas.width),initial);
  await tap('自动');
  const start=await page.evaluate(()=>meter.frames);
  await page.waitForFunction(n=>meter.frames>=n+55,start);
  assert.equal(await page.evaluate(()=>meter.canvas.width),initial);
  await page.keyboard.up('w');
  const automatic=await movingPasses();
  console.log({light,full,automatic});
  await page.evaluate(()=>{window.slowFrames=false});
  await page.waitForTimeout(850);
  await shot('adaptive');
  await tap('关闭读数');
  const result=await page.evaluate(()=>({
    widths:meter.widths,sizes:meter.sizes,frames:meter.frames,
    css:[meter.canvas.clientWidth,meter.canvas.clientHeight],
    contextLost:meter.canvas.getContext('webgl2').isContextLost()
  }));
  assert.deepEqual(result.css,[viewport.width,viewport.height]);
  assert(!result.contextLost);
  assert.deepEqual(result.widths,[initial,smooth,initial]);
  assert.deepEqual(result.sizes,[dims(density),dims(Math.max(1,density*.68)),dims(density)]);
  assert.deepEqual(errors,[]);
  console.log(result);
} finally {
  await browser.close();
}
