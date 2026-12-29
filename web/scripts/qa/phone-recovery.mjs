// Exercise rotation and WebGL restoration without switching profiles or reloading.
import { chromium,webkit } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
// Append "weak" after "932 restore" to delay same-origin asset requests,
// including any recovery-time refetches, on WebKit as well as Chromium.
const [host,out,engine='webkit',size='932',option='restore',network='normal']=process.argv.slice(2);
const url=new URL(host);
assert(['chrome','webkit'].includes(engine));
assert(['normal','weak'].includes(network));
assert(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
await mkdir(out,{recursive:true});
const viewport={width:+size,height:Math.round(+size*430/932)};
const mobile={viewport,screen:viewport,hasTouch:true,isMobile:true,deviceScaleFactor:3};
const b=engine==='webkit'?await webkit.launch({executablePath:process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH}):await chromium.launch({channel:'chrome'});
const page=await b.newPage(mobile);
const result={engine,viewport,network,assetDelayMs:network==='weak'?250:0,delayed:0,events:[],errors:[],steps:[],starts:0};
const file=join(out,'recovery.json');
const save=()=>writeFile(file,JSON.stringify(result,null,2));
page.on('pageerror',e=>{result.errors.push(e.message.slice(0,500));console.log('error',e.message.slice(0,175))});
page.on('console',m=>{
  if(m.type()==='error'||/GL_INVALID|Shader Error|context lost|context restored/i.test(m.text())){
    const text=m.text().slice(0,750);
    if(m.type()==='error'||/GL_INVALID|Shader Error/i.test(text))result.errors.push(text);
    if(result.events.length<12){result.events.push(text);console.log(text.slice(0,180))}
  }
});
page.on('crash',()=>{result.errors.push('crash');console.log('crash')});
page.on('request',r=>{if(r.resourceType()==='document')result.starts++});
page.on('response',r=>{if(r.status()>=400)result.errors.push([r.status(),new URL(r.url()).pathname])});
page.setDefaultTimeout(13000);
const read=()=>page.evaluate(()=>{
  const canvas=document.querySelector('.world__canvas canvas');
  const {x,y,z,speed,active}=window.__worldPerf||{};
  const dims=canvas&&[canvas.width,canvas.height];
  return {now:Math.round(performance.now()),x,y,z,speed,active,dims,frames:window.probe.draws,worlds:window.probe.worlds,
    same:canvas===window.probe.canvas,lost:window.probe.lost,restored:window.probe.restored,
    passages:window.probe.openings,curtain:!!document.querySelector('.turn-phone[open]'),
    loading:!!document.querySelector('.world__loading'),warnings:document.querySelector('.world__context-note')?.textContent};
});
const shot=async name=>{
  const state=await read();
  result.steps.push({name,delayed:result.delayed,...state});
  console.log(name,...[state.now,state.frames,state.worlds,state.x,state.z,state.lost,state.restored]);
  await save();await page.screenshot({path:join(out,name+'.png'),scale:'css'});
  return state;
};
await page.addInitScript(()=>{
  const p=window.probe={draws:0,lost:0,restored:0,worlds:0,openings:0};
  const seen=new Set();
  new MutationObserver(()=>{
    const curtain=document.querySelector('.world__loading');
    if(curtain&&!seen.has(curtain)){seen.add(curtain);p.openings++}
  }).observe(document,{childList:true,subtree:true});
  window.__THREE_DEVTOOLS__=new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
    if(!r.isWebGLRenderer)return;
    const render=r.render;
    r.render=function(scene,camera){
      const world=r.domElement.matches('.world__canvas canvas');
      if(world&&!p.canvas){
        p.canvas=r.domElement;
        p.canvas.addEventListener('webglcontextlost',()=>p.lost++);
        p.canvas.addEventListener('webglcontextrestored',()=>p.restored++);
      }
      const quad=world&&!r.getRenderTarget()&&scene.children[0]?.material?.uniforms?.tDrawn;
      if(quad&&p.r!==r){p.r=r;p.worlds++}
      const output=render.apply(this,arguments);
      if(quad&&!r.getContext().isContextLost())p.draws++;
      return output;
    };
  });
});
const waitPlaying=()=>page.waitForFunction(()=>window.probe?.draws>4&&window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&
  document.querySelector('.world[data-playtest="true"][data-game-mode="adventure"]')&&!document.querySelector('.world__loading'),null,{timeout:95000});
try{
  if(network==='weak'){
    await page.route(asset=>asset.origin===url.origin&&/\.(bin|glb|ktx2|json|webp|png|jpg|avif)$/i.test(asset.pathname),async route=>{
      result.delayed++;
      await new Promise(resolve=>setTimeout(resolve,result.assetDelayMs));
      await route.continue();
    });
  }
  await page.goto(url.href,{waitUntil:'commit'});
  await waitPlaying();
  const first=await shot('entry');
  if(network==='weak')assert(result.delayed>0,'Weak network must exercise real asset requests');
  assert(first.same&&first.worlds===1&&first.passages>0);
  // 3x is the display density. The HDR surface has its own memory budget.
  const memory=await page.evaluate(()=>navigator.deviceMemory);
  const limit=memory<=2?1280*720:memory<=4?1600*900:1920*1080;
  const ratio=Math.min(3,Math.sqrt(limit/(viewport.width*viewport.height)));
  assert.deepEqual(first.dims,[Math.floor(viewport.width*ratio),Math.floor(viewport.height*ratio)]);
  await page.keyboard.down('w');await page.waitForTimeout(950);await page.keyboard.up('w');
  const walked=await shot('walked');
  assert.ok(Math.hypot(first.x-walked.x,first.z-walked.z)>.4);
  await page.waitForTimeout(560);
  await page.setViewportSize({width:viewport.height,height:viewport.width});
  await page.waitForFunction(()=>document.querySelector('.turn-phone[open]'));
  await page.waitForTimeout(430);
  const turned=await shot('turned');
  assert.ok(turned.same&&turned.curtain);
  assert.equal((await read()).frames,turned.frames);
  await page.setViewportSize(viewport);
  await page.waitForFunction(()=>!document.querySelector('.turn-phone[open]'));
  await page.waitForTimeout(780);
  const back=await shot('resumed');
  assert.ok(back.frames>walked.frames&&back.same);
  assert.ok(back.frames>turned.frames&&!back.curtain);
  assert.deepEqual(back.dims,first.dims);
  if(option==='restore'){
    const available=await page.evaluate(()=>{
      const ext=window.probe.canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
      if(!ext)return false;
      window.probe.ext=ext;ext.loseContext();return true;
    });
    assert(available);
    await page.waitForFunction(()=>window.probe.lost===1);
    await page.waitForTimeout(360);
    const lost=await shot('lost');
    assert.ok(lost.same&&lost.warnings&&!lost.loading);
    await page.evaluate(()=>window.probe.ext.restoreContext());
    await page.waitForFunction(n=>window.probe.restored===1&&window.probe.draws>n+4,lost.frames,{timeout:70000});
    await page.waitForTimeout(500);
    const recovered=await shot('recovered');
    assert.deepEqual(recovered.dims,first.dims);
    assert.ok(recovered.dims[0]*recovered.dims[1]<=limit);
    assert.equal(recovered.warnings,undefined);
    assert.equal(recovered.passages,back.passages);
    assert.ok(recovered.same&&Math.hypot(back.x-recovered.x,back.z-recovered.z)<.07);
    // After a second loss while a menu owns pause, replace only its retained
    // frame. Do not run movement, dismiss the menu or reload the document.
    const menu=page.getByRole('button',{name:'展开菜单',exact:true});
    await menu.tap();
    const close=page.getByRole('button',{name:'收起菜单',exact:true});
    await close.waitFor();
    const held=await read();
    await page.evaluate(()=>{
      const p=window.probe;
      p.ext=p.canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
      p.ext.loseContext();
    });
    await page.waitForFunction(()=>window.probe.lost===2 && document.querySelector('.world__context-note'));
    await page.evaluate(()=>window.probe.ext.restoreContext());
    await page.waitForFunction(()=>window.probe.restored===2&&!document.querySelector('.world__context-note'),null,{timeout:70000});
    const paused=await shot('paused-restored');
    assert.deepEqual(paused.dims,first.dims);
    assert.equal(paused.frames,held.frames+1);
    assert.ok(paused.same&&paused.worlds===1&&Math.hypot(held.x-paused.x,held.z-paused.z)<.07);
    assert.ok(await close.isVisible());
    await close.tap();
    await page.waitForFunction(n=>window.probe.draws>n+4,paused.frames);

    // Synthetic page lifecycle events exercise the app's background handlers
    // without navigating or replacing the document. The GL loss itself is real.
    const transition=type=>page.evaluate(type=>{
      const event=new Event(type);
      Object.defineProperty(event,'persisted',{value:true});
      window.dispatchEvent(event);
    },type);
    await transition('pagehide');
    const hidden=await read();
    await page.evaluate(()=>{
      const p=window.probe;
      p.ext=p.canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
      p.ext.loseContext();
    });
    await page.waitForFunction(()=>window.probe.lost===3&&document.querySelector('.world__context-note'));
    await page.evaluate(()=>window.probe.ext.restoreContext());
    await page.waitForFunction(()=>window.probe.restored===3,null,{timeout:70000});
    await page.waitForTimeout(360);
    const waiting=await read();
    result.steps.push({name:'background-waiting',delayed:result.delayed,...waiting});
    assert.ok(waiting.same&&waiting.warnings&&waiting.frames===hidden.frames);
    await transition('pageshow');
    await page.waitForFunction(n=>window.probe.draws>n+4&&!document.querySelector('.world__context-note'),hidden.frames,{timeout:70000});
    const foreground=await shot('foreground-restored');
    assert.deepEqual(foreground.dims,first.dims);
    assert.equal(foreground.passages,first.passages);
    assert.ok(foreground.same&&foreground.worlds===1&&!foreground.loading&&Math.hypot(hidden.x-foreground.x,hidden.z-foreground.z)<.07);
  }
  await page.locator('.field-bearing').first().tap();
  await page.locator('.travel-chart canvas[data-painted=true]').first().waitFor({timeout:32000});
  await shot('chart');
  const pin=page.locator('[data-site="sky-windward"]').first();
  await pin.scrollIntoViewIfNeeded();await pin.tap();
  await page.locator('.travel-chart__warp').first().tap();
  await page.waitForFunction(()=>window.__worldPerf.z < -185&&!document.querySelector('.world__loading'));
  await page.waitForTimeout(840);
  const end=await shot('arrival');
  assert.ok(end.same&&end.worlds===1&&!end.loading);
  assert.equal(end.passages,first.passages);
  assert.equal(end.lost,option==='restore'?3:0);
  assert.equal(end.restored,end.lost);
  assert.equal(result.starts,1);assert.equal(result.errors.length,0);
  result.passed=true;
}catch(e){
  result.failure=e.message.slice(0,540);
  await shot('failure').catch(()=>{});
  throw e;
}finally{
  await save();await b.close();
}
