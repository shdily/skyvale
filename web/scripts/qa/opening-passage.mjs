// Follow the compositor separately from the main thread. Page screenshots
// requested inside a busy animation frame cannot see a frozen opening.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [url,dir,mode='desktop']=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
const touch=mode!=='desktop';
const viewport=touch?{width:844,height:390}:{width:1920,height:1080};
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const errors=[],pictures=[];
try {
  const page=await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,
    reducedMotion:mode==='reduced'?'reduce':'no-preference'});
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  const cdp=await page.context().newCDPSession(page);
  await page.addInitScript(()=>{
    const report=window.openingReport={origin:performance.timeOrigin,events:[]};
    let active;
    const note=label=>report.events.push([label,Math.round(performance.now())]);
    new MutationObserver(()=>{
      const curtain=document.querySelector('.world__loading');
      if(curtain && curtain!==active){active=curtain;note('curtain');}
      if(active && !curtain){active=null;note('revealed');}
    }).observe(document,{childList:true,subtree:true});
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
      if(!r.isWebGLRenderer)return;
      note('context');
      let hdr; const draw=r.render;
      r.render=function(scene,camera){
        const target=this.getRenderTarget();
        const result=draw.apply(this,arguments);
        if(!report.first && r.domElement.matches('.world__canvas canvas')){
          if(target?.depthTexture && camera.isPerspectiveCamera && target.texture.type===1016 &&
             target.width===r.domElement.width && target.height===r.domElement.height) hdr=target.texture;
          else if(!target && hdr && scene.children[0]?.material?.uniforms?.tDrawn?.value===hdr &&
              window.__worldPerf?.active+window.__worldPerf?.dormant>0){
            report.first=performance.now();note('hdr');
          }
        }
        return result;
      };
    });
  });
  cdp.on('Page.screencastFrame',({sessionId,data,metadata})=>{
    void cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
    pictures.push([metadata.timestamp*1000,data]);
  });
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:86,maxWidth:960,maxHeight:540,everyNthFrame:2});
  await page.goto(new URL('#/world',url).href,{waitUntil:'commit'});
  await page.waitForFunction(()=>window.openingReport?.first && !document.querySelector('.world__loading'),
    null,{timeout:60000});
  await page.waitForTimeout(750);
  await cdp.send('Page.stopScreencast');
  const report=await page.evaluate(()=>({
    ...window.openingReport,paint:performance.getEntriesByType('paint').map(p=>p.startTime),
  }));
  report.errors=errors;
  report.pictures=[];
  for(const [stamp,jpeg] of pictures){
    const ms=Math.round(stamp-report.origin);
    if(ms<0)continue;
    const file='frame-'+String(report.pictures.length).padStart(3,'0')+'.jpg';
    report.pictures.push({ms,file});
    await writeFile(join(dir,file),Buffer.from(jpeg,'base64'));
  }
  console.log(mode,report.events,report.pictures.length,report.pictures.slice(0,8).map(x=>x.ms));
  await writeFile(join(dir,'opening.json'),JSON.stringify(report,null,2));
  assert.deepEqual(errors,[]);
  const names=report.events.map(x=>x[0]);
  assert.equal(names.filter(n=>n==='curtain').length,1);
  assert.ok(names.indexOf('hdr')>names.indexOf('curtain')&&names.indexOf('revealed')>names.indexOf('hdr'));
} finally { await browser.close(); }
