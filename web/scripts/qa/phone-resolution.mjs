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
  page.on('console',e=>{if(e.type()==='error'||/GL_INVALID|context lost/i.test(e.text()))errors.push(e.text())});
  await page.addInitScript(()=>{
    const next=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>window.slowFrames?next(()=>next(fn)):next(fn);
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const draw=r.render;
      r.render=function(scene,camera) {
        const rt=r.getRenderTarget(), canvas=r.domElement;
        if(window.meter && canvas===meter.canvas && rt?.width===384 && camera.isPerspectiveCamera) meter.mirrors++;
        if(rt?.depthTexture && rt.texture.type===1016 && camera.isPerspectiveCamera &&
          canvas.matches('.world__canvas canvas')) {
          if(rt.width!==canvas.width || rt.height!==canvas.height)throw Error('HDR size mismatch');
          const s=window.meter??={canvas,widths:[],frames:0,mirrors:0};
          if(s.canvas!==canvas)throw Error('world canvas replaced');
          if(s.widths.at(-1)!==rt.width)s.widths.push(rt.width);
          s.frames++;
        }
        return draw.apply(this,arguments);
      };
    });
  });
  await page.goto(url.href);
  await page.waitForFunction(()=>window.meter?.frames>5&&!document.querySelector('.world__loading'),null,{timeout:90000});
  const initial=await page.evaluate(()=>meter.widths[0]);
  const movingPasses=async()=>{
    const read=()=>page.evaluate(()=>[meter.frames,meter.mirrors]);
    // Turn in place so the two runs use the same light and shoreline.
    // Crossing a weather boundary refreshes shadows and forces fresh mirrors.
    await page.mouse.move(580,160);
    await page.mouse.down();
    await page.mouse.move(568,160,{steps:6});
    const [start,prior]=await read();
    await page.mouse.move(538,160,{steps:30});
    const [end,after]=await read();
    await page.mouse.up();
    await page.evaluate(()=>__worldPlacePlayer(-65,-18,1.51,-.15,9.7));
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
  assert.ok(light.reflections>0 && light.reflections<light.frames,JSON.stringify(light));
  await tap('清晰');
  await page.waitForFunction(w=>meter.canvas.width===w,initial);
  const full=await movingPasses();
  assert.ok(Math.abs(full.frames-full.reflections)<=1,JSON.stringify(full));
  console.log({light,full});
  await page.evaluate(()=>{window.slowFrames=true});
  await page.keyboard.down('w');
  await page.waitForTimeout(1650);
  assert.equal(await page.evaluate(()=>meter.canvas.width),initial);
  await tap('自动');
  await page.waitForFunction(w=>meter.canvas.width<w,initial,{timeout:6000});
  await page.evaluate(()=>{window.slowFrames=false});
  await page.keyboard.up('w');
  await page.waitForTimeout(850);
  await shot('adaptive');
  await tap('关闭读数');
  const result=await page.evaluate(()=>({
    widths:meter.widths,frames:meter.frames,
    css:[meter.canvas.clientWidth,meter.canvas.clientHeight],
    contextLost:meter.canvas.getContext('webgl2').isContextLost()
  }));
  assert.deepEqual(result.css,[viewport.width,viewport.height]);
  assert(!result.contextLost);
  assert.deepEqual(result.widths.slice(0,3),[initial,smooth,initial]);
  assert.deepEqual(errors,[]);
  console.log(result);
} finally {
  await browser.close();
}
