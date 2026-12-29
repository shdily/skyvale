// Local, disposable profile. Capture cancellation before committing a room.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,out]=process.argv.slice(2);
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const report={errors:[],runs:[]};
// Keep the scene chunk pending, independent of how fast this machine can
// initialise WebGL. Check that art never delays the real game in the runs below.
async function checkPosters(){
  const viewport={width:844,height:390};
  const page=await browser.newPage({viewport,screen:viewport,hasTouch:true,isMobile:true});
  try {
    await page.route(/\/WorldPage(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/,()=>{});
    await page.goto(new URL('#/world',url).href,{waitUntil:'domcontentloaded'});
    const art='.world__loading img.first-light';
    const loaded=async()=>page.waitForFunction(selector=>document.querySelector(selector)?.naturalWidth>0,art);
    await loaded();
    const first=await page.locator(art).first().evaluate(el=>el.currentSrc);
    assert.equal(first,await page.locator('link[rel=preload][as=image]').evaluate(el=>el.href));
    // The shell shuffles six landscape views. React moves the active view
    // to the tail, leaving the next one at the head, even on a cache hit.
    await page.waitForFunction(first=>first.endsWith('/art/'+document.documentElement.dataset.posters.split(' ').at(-1)),first);
    const deck=await page.evaluate(()=>document.documentElement.dataset.posters.split(' '));
    const landscape=['first-light.webp','bellwind-harbor.webp','starfall-lake.webp','silverleaf-grove.webp',
      'harbor-trail.webp','whale-aurora.webp'];
    assert.equal(new Set(deck).size,6);
    assert.deepEqual([...deck].sort(),landscape.sort());
    await page.screenshot({path:join(out,'opening.png')});
    await page.waitForFunction(({art,first})=>{
      const frames=document.querySelectorAll(art);
      return frames.length===1 && frames[0].naturalWidth>0 && frames[0].currentSrc!==first;
    },{art,first},{timeout:14000});
    const second=await page.locator(art).evaluate(el=>el.currentSrc);
    assert.ok(second.endsWith('/art/'+deck[0]));
    for(const [width,height] of [[568,320],[320,568]]){
      await page.setViewportSize({width,height});
      if(width<height)await page.waitForFunction(selector=>{
        const frame=document.querySelector(selector);
        return frame?.currentSrc.endsWith('/high-winds.webp') && frame.naturalWidth>0;
      },art);
      const bar=await page.getByRole('progressbar').boundingBox();
      assert.ok(bar && bar.width>width*.75 && bar.x>=0 && bar.x+bar.width<=width && bar.y+bar.height<=height);
      await page.screenshot({path:join(out,width+'-loading.png')});
    }
    report.posters={first,second,deck};
  } finally { await page.close(); }
}
try {
  await checkPosters();
  for(const [width,height,touch,slow] of [[1280,720,false,false],[390,844,true,false],[844,390,true,true]]){
    const viewport={width,height};
    const page=await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,
      reducedMotion:width===390?'reduce':'no-preference'});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
    const session=await page.context().newCDPSession(page);
    await page.addInitScript(()=>{
      window.feedback=[];
      new PerformanceObserver(list=>{
        for(const e of list.getEntries())if(e.interactionId)window.feedback.push([e.name,e.duration]);
      }).observe({type:'event',buffered:true,durationThreshold:16});
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        r.render=function(scene,camera){
          const target=this.getRenderTarget();
          const result=render.apply(this,arguments);
          if(target?.texture.type===1016&&target.depthTexture&&camera.isPerspectiveCamera){
            window.mapShadow=this.shadowMap.enabled;
            if(!window.terrainVertices)scene.traverse(o=>{
              if(o.geometry?.attributes?.aCoast)window.terrainVertices=o.geometry.attributes.position.count;
            });
          }
          return result;
        };
      });
    });
    await page.goto(new URL('#/world',url).href,{waitUntil:'domcontentloaded'});
    const portrait=touch && width<height;
    if(portrait){
      const turn=page.locator('.turn-phone:modal');
      await turn.waitFor();
      assert.equal(await page.locator('.world__canvas canvas').count(),0);
      assert.ok(await turn.evaluate(el=>getComputedStyle(el).backgroundImage.includes('high-winds.webp')
        && el.scrollHeight<=el.clientHeight && el.scrollWidth<=el.clientWidth));
      await page.screenshot({path:join(out,width+'-turn.png')});
      await page.setViewportSize({width:height,height:width});
      await turn.waitFor({state:'hidden'});
    }
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0
      && !document.querySelector('.world__loading'),null,{timeout:90000});
    if(slow)await session.send('Emulation.setCPUThrottlingRate',{rate:2});
    await page.evaluate(()=>window.__worldEnterSanctuary('tide-echo-ruins',true));
    const overlay=page.getByRole('group',{name:'秘境通行'});
    const cancel=overlay.getByRole('button',{name:'取消'});
    await cancel.waitFor({timeout:6000});
    await page.keyboard.press('Tab');
    const info=await page.evaluate(()=>{
      const el=document.querySelector('.world__crossing'),button=el.querySelector('button');
      const {x,y,width,height}=button.getBoundingClientRect();
      const box=el.querySelector('[role=status]').getBoundingClientRect();
      return {width:innerWidth,focus:document.activeElement===button,
        poster:el.querySelector('img.first-light')?.src,
        inBounds:x>=0&&y>=0&&x+width<=innerWidth&&y+height<=innerHeight,
        hit:button.contains(document.elementFromPoint(x+width/2,y+height/2)),
        separate:box.bottom<=y||box.right<=x,
        moving:el.getAnimations({subtree:true}).length,vertices:window.terrainVertices,shadow:window.mapShadow};
    });
    await Promise.all([page.screenshot({path:join(out,width+'-focus.png')}),
      overlay.ariaSnapshot().then(s=>writeFile(join(out,width+'-tree.txt'),s))]);
    if(touch)await cancel.tap({timeout:1600});else await page.keyboard.press('Escape');
    await overlay.waitFor({state:'hidden'});
    await page.waitForTimeout(850);
    Object.assign(info,await page.evaluate(()=>({id:window.__worldPerf.sanctuaryId,
      feedback:window.feedback,returned:document.activeElement?.className})));
    info.portraitStart=portrait;
    assert.equal(info.width,portrait?height:width);
    report.runs.push(info);
    console.log(JSON.stringify(info));
    await page.close();
    assert.ok(info.focus&&info.inBounds&&info.hit&&info.separate&&info.id===null);
    assert.match(info.poster,/\/art\/[\w-]+\.webp$/);
    assert.ok(portrait ? !info.moving : info.moving>0);
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await writeFile(join(out,'review.json'),JSON.stringify(report,null,2));
  await browser.close();
}
