// Phone-shaped Chromium runs on the host, not physical phone timings.
// A sample is counted only when the world HDR target is presented by the final pass.
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out,profile='compact']=process.argv.slice(2);
const software=profile==='software';
const off=profile==='off';
const compact=profile!=='touch';
await mkdir(out,{recursive:true});
const viewport={width:844,height:390};
const report={profile,viewport,errors:[],segments:[]};
const args=off?['--disable-webgl']:software?['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[];
const browser=await chromium.launch({channel:'chrome',args});
const excluded = /tensorflow|tfjs|\/tf-(?:core|cpu|webgl|learning)\b|\/(?:features|train|world\/theater|courses|lessons?)\/|\/(?:study(?:Routes|Actions|Progress)?|(?:Home|Start|Chapter|TrainLab|Atlas|Pipeline|FirstRun|Code)Page|stationModels|chapterSimSpecs|atlasData|learning)(?:[./-]|$)/i;
try{
  const page=await browser.newPage({viewport,screen:viewport,hasTouch:true,isMobile:true,deviceScaleFactor:3});
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|SHADER ERROR|context lost/i.test(m.text()))report.errors.push(m.text().slice(0,1100))});
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('request', request => {
    const path=decodeURIComponent(new URL(request.url()).pathname);
    if(excluded.test(path))report.errors.push('Unexpected module '+path);
  });
  const cdp=await page.context().newCDPSession(page);
  await page.addInitScript(small=>{
    Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>small?4:8});
    Object.defineProperty(navigator,'deviceMemory',{get:()=>small?2:8});
    window.__THREE_DEVTOOLS__=new EventTarget();
    const timing=window.phoneTiming={marks:[],started:null};
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      const render=r.render, gl=r.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
      timing.name=gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);
      timing.canvasAA=gl.getContextAttributes().antialias;
      let world;
      r.render=function(scene,camera){
        const rt=r.getRenderTarget(),canvas=r.domElement;
        const result=render.apply(this,arguments);
        if(rt && camera.isPerspectiveCamera && rt.depthTexture && rt.texture.type===1016
           && rt.width===canvas.width && rt.height===canvas.height){
          world=rt;
        }else if(!rt && world && world.texture===scene.children[0]?.material?.uniforms?.tDrawn?.value
           && canvas.matches('.world__canvas canvas')){
          const t=performance.now();
          timing.started??=t;
          timing.marks.push(t);
          timing.buffer=[canvas.width,canvas.height];
          timing.samples=world.samples;
          timing.shadow=r.shadowMap.enabled;
          world=undefined;
        }
        return result;
      };
    });
  },compact);
  const target=new URL(url);
  target.hash='/world';
  await page.goto(target.href);
  const snap=name=>page.screenshot({path:join(out,profile+'-'+name+'.png'),scale:'css'});
  if(off||software){
    const panel=page.locator('.world-fallback');
    await panel.waitFor();
    report.mapMs=await page.evaluate(()=>performance.now());
    report.message=await panel.innerText();
    report.stations=[];
    await panel.locator('canvas[data-painted="true"]').waitFor();
    report.paintedMs=await page.evaluate(()=>performance.now());
    report.pinGap=Infinity;
    for (const size of [viewport,{width:740,height:360},{width:640,height:320}]) {
      await page.setViewportSize(size);
      const regions=panel.locator('nav button');
      for(let i=0;i<3;i++){
        await regions.nth(i).tap();
        const pins=panel.locator('.flat-atlas__chart button');
        const gap=await pins.evaluateAll(nodes=>{
          const boxes=nodes.map(node=>node.getBoundingClientRect());
          return Math.min(...boxes.flatMap((a,i)=>boxes.slice(0,i).map(b=>
            Math.hypot(b.x-a.x,b.y-a.y)-a.width)));
        });
        report.pinGap=Math.min(gap,report.pinGap);
        assert.ok(gap>0, 'Station buttons overlap');
        for(let j=0;j<await pins.count();j++){
          const pin=pins.nth(j);
          await pin.tap({timeout:3500});
          const name=await pin.getAttribute('aria-label');
          assert.equal(await pin.getAttribute('aria-pressed'),'true');
          assert.equal((await panel.locator('h1').innerText()).replace(/\s+/g,' '),name);
          report.stations.push([size.width,name]);
        }
        await snap('map-'+size.width+'-'+i);
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    assert.equal(report.stations.length,63);
    await page.setViewportSize(viewport);
    await panel.locator('nav button').first().tap();
    await snap('fallback');
    const pin=panel.locator('.flat-atlas__chart button').nth(2);
    await pin.tap();
    const label=await pin.getAttribute('aria-label');
    assert.match(label,/鸣帆峡/);
    assert.equal(await panel.locator('footer button').count(),1);
    const initial=await panel.elementHandle();
    for(const hash of ['#/start','#/chapter/1.3']){
      await page.evaluate(hash=>{location.hash=hash},hash);
      await page.waitForURL(u=>u.hash===hash);
      await page.waitForFunction(()=>document.querySelector('.world-fallback canvas[data-painted=true]'));
      assert.ok(await initial.evaluate(el=>el.isConnected));
      assert.equal(await pin.getAttribute('aria-pressed'),'true');
      assert.equal((await panel.locator('[aria-live=polite] h1').innerText()).replace(/\s+/g,' '),label);
    }
    if(software){
      // Opting into the software renderer is explicit. Keep the selected stop.
      await panel.locator('.flat-atlas__go').tap();
      await page.waitForFunction(()=>location.hash==='#/world?node=island-1-3');
      await page.locator('.world__canvas canvas').waitFor({timeout:150000});
      await page.waitForFunction(()=>window.phoneTiming?.started,null,{timeout:150000});
      assert.match(await page.evaluate(()=>window.phoneTiming.name),/SwiftShader|llvmpipe|Software Rasterizer/i);
      await snap('retry-software');
    }else{
      // WebGL is disabled. Retry must return to a freshly painted, usable map.
      await panel.locator('footer button').tap();
      await initial.waitForElementState('hidden');
      await panel.locator('canvas[data-painted="true"]').waitFor();
      await panel.locator('nav button').first().tap();
      await pin.tap();
      assert.equal(await pin.getAttribute('aria-pressed'),'true');
      assert.match(await panel.locator('h1').innerText(),/鸣帆峡/);
      await snap('retry-map');
    }
    report.retry=page.url();
    report.exit=report.retry;
    assert.deepEqual(report.errors,[]);
  }else{
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.phoneTiming?.started && window.__worldPerf?.active>0,
      null,{timeout:software?150000:60000});
    const position=()=>page.evaluate(()=>{const {x,z}=window.__worldPerf;return {x,z}});
    await page.evaluate(()=>{
      window.__worldPlacePlayer(-33,62,-2.7,.08,8);
      window.__worldSetWeather('snow',true);
    });
    await page.waitForFunction(()=>window.__worldPerf.weather==='snow');
    await page.waitForTimeout(1400);
    const start=()=>page.evaluate(()=>{window.phoneTiming.marks=[]});
    const sample=async label=>{
      const {marks,...details}=await page.evaluate(()=>window.phoneTiming);
      const gaps=marks.slice(1).map((v,i)=>v-marks[i]);
      const sorted=[...gaps].sort((a,b)=>a-b);
      const fps=1000*gaps.length/(marks.at(-1)-marks[0]);
      const item={label,...details,count:marks.length,fps,p95:sorted[Math.ceil(gaps.length*.95)-1],peak:sorted.at(-1),marks};
      report.segments.push(item);
      console.log(profile,label,item.count,fps.toFixed(2),item.p95,item.buffer,item.samples,item.canvasAA);
    };
    await start();
    await page.waitForTimeout(software?5200:2200);
    await sample('idle');
    await snap('meadow');
    report.before=await position();
    const stick=await page.getByRole('button',{name:'移动摇杆'}).boundingBox();
    assert.ok(stick);
    const point={id:1,x:stick.x+stick.width/2,y:stick.y+stick.height/2};
    const touch=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    await start();
    await touch('touchStart',[point]);
    try{
      await touch('touchMove',[{...point,y:point.y-stick.height*.22}]);
      await page.waitForTimeout(software?6500:1900);
      await sample('walk');
    }finally{await touch('touchEnd',[])}
    report.after=await position();
    await snap('bank');
    const distance=Math.hypot(report.after.x-report.before.x,report.after.z-report.before.z);
    report.distance=distance;
    assert.ok(distance>.2);
    assert.equal(/SwiftShader|llvmpipe|Software Rasterizer/i.test(report.segments[0].name),software);
    await page.evaluate(()=>{window.originalWorld=window.__worldPerf});
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('dialog',{name:'请横屏游玩'}).waitFor();
    await page.waitForTimeout(software?3500:900);
    await snap('portrait');
    report.rotated=await page.evaluate(()=>window.phoneTiming.buffer);
    assert.ok(await page.evaluate(()=>document.querySelector('.turn-phone:modal')!==null));
    const renders=await page.evaluate(()=>window.phoneTiming.marks.length);
    await page.waitForTimeout(350);
    assert.equal(await page.evaluate(()=>window.phoneTiming.marks.length),renders);
    await page.setViewportSize(viewport);
    await page.waitForFunction(n=>window.phoneTiming.marks.length>n+2,renders);
    report.resumed=await page.evaluate(()=>window.originalWorld===window.__worldPerf);
    assert.ok(report.resumed);
    await snap('resumed');
    assert.deepEqual(report.errors,[]);
  }
  report.passed=true;
}finally{
  await writeFile(join(out,profile+'.json'),JSON.stringify(report,null,2));
  await browser.close();
}
