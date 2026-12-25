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
try {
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
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    const portrait=touch && width<height;
    if(portrait){
      const turn=page.locator('.turn-phone:modal');
      await turn.waitFor();
      assert.equal(await page.locator('.world__canvas canvas').count(),0);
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
    assert.ok(portrait ? !info.moving : info.moving>0);
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await writeFile(join(out,'review.json'),JSON.stringify(report,null,2));
  await browser.close();
}
