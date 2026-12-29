// Measure actual rendered articulated geometry in the HDR pass without
// changing camera settings. CDP supplies real touch events on local builds.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
const [server,out,mode='current',devices='all']=process.argv.slice(2);
const url=new URL(server);
assert(['127.0.0.1','localhost'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
const sizes=[[844,390,3],[568,320,2],[932,430,3],[960,540,1.5],[1440,900,1]];
const report={runs:[],errors:[],issues:[],mode};
const browser=await chromium.launch({channel:'chrome'});
await mkdir(out,{recursive:true});
try {
  for(const [width,height,deviceScaleFactor] of sizes){
    if(devices!=='all'&&!devices.split(',').includes(String(width)))continue;
    const touch=width<1200;
    const viewport={width,height};
    const row={...viewport,touch,deviceScaleFactor,scenes:{}};
    report.runs.push(row);
    const page=await browser.newPage({viewport,screen:viewport,isMobile:touch,hasTouch:touch,deviceScaleFactor});
    const el=s=>page.locator(s).first();
    const hit=target=>touch?target.tap():target.click();
    const react=ms=>page.waitForTimeout(ms);
    const check=(ok,text)=>{if(!ok)report.issues.push(width+' '+text)};
    page.setDefaultTimeout(20000);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{
      if(m.type()==='error'||/GL_INVALID|SHADER ERROR|context lost/i.test(m.text()))report.errors.push(m.text().slice(0,380));
    });
    await page.addInitScript(touch=>{
      if(touch){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>4});
      }
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer)return;
        const render=r.render;
        r.render=function(scene,camera){
          const target=r.getRenderTarget();
          const result=render.apply(this,arguments);
          if(r.domElement.matches('.world__canvas canvas')){
            if(camera.isPerspectiveCamera&&target?.depthTexture&&target.texture.type===1016
              &&target.width===r.domElement.width&&target.height===r.domElement.height)
              window.worldSample={r,camera,scene};
            if(window.submits&&!target&&scene.children[0]?.material?.uniforms?.tDrawn)
              window.submits.push(performance.now());
          }
          return result;
        };
      });
      window.actorInFrame=()=>{
        const {r,camera,scene}=window.worldSample;
        const player=scene.getObjectByName('player-adventurer');
        const m=camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
        const v=camera.position.clone();
        function measure(id){
          const actor=player.getObjectByName(id);
          if(!actor||!actor.visible)return;
          let l=Infinity,t=Infinity,b=-Infinity,h=-Infinity,count=0;
          actor.traverseVisible(o=>{
            if(!o.isMesh)return;
            const materials=Array.isArray(o.material)?o.material:[o.material];
            if(!materials.some(material=>material.visible&&!material.transparent))return;
            const p=o.geometry.attributes.position;
            const mv=m.clone().multiply(o.matrixWorld);
            for(let j=0;j<p.count;j++){
              // HD travellers and companions are skinned. The raw position
              // attribute describes the bind pose, even during flight.
              o.getVertexPosition(j,v).applyMatrix4(mv);
              const x=.5+v.x*.5,y=.5-v.y*.5;
              l=Math.min(x,l);h=Math.max(x,h);t=Math.min(y,t);b=Math.max(y,b);
            }
            count+=p.count;
          });
          return count?{id,count,l,h,t,b,height:b-t,width:h-l}:null;
        }
        const body=measure('adventurer_asset');
        const pet=measure('foundation-companion')||measure('model-companion');
        const a=camera.matrixWorld.elements;
        const view=window.__worldPerf;
        return {body,pet,fov:camera.fov,yaw:Math.atan2(a[8],a[10]),
          camera:camera.position.toArray(),player:player.position.toArray(),
          buffer:[r.domElement.width,r.domElement.height],gliding:view.gliding,sanctuary:view.sanctuaryId};
      };
    },touch);
    const read=()=>page.evaluate(()=>window.actorInFrame());
    const shot=async name=>{
      await react(300);
      const s=row.scenes[name]=await read();
      await page.screenshot({path:join(out,width+'-'+name+'.png'),scale:'css'});
      console.log(width,name,...[s.body?.height,s.pet?.height,s.body?.b].map(v=>Math.round(v*1000)/10));
      return s;
    };
    try{
      await page.goto(url.href,{waitUntil:'commit'});
      await page.waitForFunction(()=>window.worldSample&&window.__worldShaderWarmupDone&&window.__worldPerf?.active>0
        &&!document.querySelector('.world__loading'),null,{timeout:90000});
      await react(780);
      const first=await shot('start');
      check(first.body&&first.pet,'visible actors');
      if(mode!=='baseline'&&touch){
        check(first.body?.height>.29&&first.body.height<.405&&first.body.b<.925,'walking proportions');
        check(first.pet?.height>.118&&first.pet.b<.97&&first.pet.l>.13,'companion proportions');
      }
      if(!touch)continue;
      const cdp=await page.context().newCDPSession(page);
      const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      const point=(x,id)=>({x:Math.round(x*width),y:Math.round(.41*height),id});
      if(width===844){
        if(mode!=='baseline'){
          const pinch=async (a,b,reverse=false)=>{
            const pair=f=>[point(.55-f,1),point(.55+f,2)];
            await send('touchStart',...pair(a));
            for(let j=1;j<=10;j++)await send('touchMove',...pair(a+j*(b-a)/10));
            await send('touchEnd',pair(b)[reverse?0:1]);
            await send('touchEnd');
            await react(470);
          };
          await pinch(.134,.106);
          const wide=await shot('wide');
          await pinch(.106,.134,true);
          const close=await shot('restored');
          check(wide.body?.height<first.body.height*.89,'pinch out');
          check(Math.abs(close.body?.height-first.body.height)<.018,'pinch back');
          check(Math.abs(close.yaw-first.yaw)<.025,'no pinch drift');
          await page.setViewportSize({width:height,height:width});
          await el('.turn-phone[open]').waitFor();
          await react(270);
          await page.setViewportSize(viewport);
          await el('.turn-phone[open]').waitFor({state:'hidden'});
          await react(780);
          const rotated=await shot('landscape');
          check(Math.abs(rotated.body?.height-first.body.height)<.018,'rotation');
        }
        // No readback during a gesture. Measure resolved world frames.
        await page.evaluate(()=>{window.submits=[]});
        await send('touchStart',point(.77,2));
        for(let i=1;i<=48;i++)await send('touchMove',point(.77-.009*i,2));
        for(let i=47;i>=0;i--)await send('touchMove',point(.77-.009*i,2));
        await send('touchEnd');
        const frames=await page.evaluate(()=>{const a=window.submits;window.submits=null;return a});
        const gaps=frames.slice(1).map((x,i)=>x-frames[i]).sort((a,b)=>a-b);
        const fps=(frames.length-1)*1000/(frames.at(-1)-frames[0]);
        row.turn={fps,p95:gaps[Math.floor(gaps.length*.95)],max:gaps.at(-1),frames};
        check(frames.length>8,'swipe samples');
        await shot('swipe');
      }
      if(width!==844&&width!==568)continue;
      const map=async id=>{
        await hit(el('.field-bearing'));
        await el('.travel-chart canvas[data-painted=true]').waitFor();
        const pin=el('[data-site="'+id+'"]');
        if(!await pin.isVisible())await hit(page.locator('.travel-chart__tools').getByText('远行',{exact:true}));
        await pin.scrollIntoViewIfNeeded();
        await hit(pin);
        await hit(el('.travel-chart__warp'));
        await el('.travel-chart').waitFor({state:'hidden'});
        await react(1080);
      };
      if(width===844 && process.argv.includes('--journey')){
        const selected=()=>el('.field-pet[aria-pressed="true"]').getAttribute('data-member');
        for(const [id,name] of [['dawn-cavern','萤晶洞窟'],['waterfall-grotto','飞瀑花庭'],['tide-echo-ruins','潮汐圣殿']]){
          await map(id);
          const outside=await selected();
          await shot(id+'-outside');
          await hit(page.locator('.world__interact-prompt').filter({hasText:name}).first());
          await el('.room-guide[data-place="'+id+'"]').waitFor();
          await react(1100);
          const room=await shot(id+'-in');
          room.partner=await selected();
          check(room.sanctuary===id&&room.body?.b<.94,id+' feet');
          const swipe=async delta=>{
            await send('touchStart',point(.62,2));
            for(let j=1;j<=24;j++)await send('touchMove',point(.62+delta*j/24,2));
            await send('touchEnd');
          };
          await swipe(-.161);
          await shot(id+'-angled');
          await swipe(.161);
          await react(320);
          await hit(el('.room-guide button[title="返回群岛"]'));
          await page.waitForFunction(()=>!window.__worldPerf.sanctuaryId);
          await react(1240);
          check(await selected()===outside,id+' escort');
          await shot(id+'-out');
        }
        for(const id of ['vista-mirror-falls','vista-amethyst-coast']){
          await map(id);
          await shot(id);
        }
      }
      await map('mirror-illusion');
      await shot('gate');
      await hit(page.locator('.world__interact-prompt').filter({hasText:'月镜水廊'}).first());
      await el('.room-guide[data-place="mirror-illusion"]').waitFor();
      await react(1200);
      const mirror=await shot('mirror');
      check(mirror.sanctuary==='mirror-illusion'&&mirror.body?.b<.96,'mirror arrival');
      await hit(el('.room-guide[data-place="mirror-illusion"] button[title="返回群岛"]'));
      await page.waitForFunction(()=>!window.__worldPerf.sanctuaryId);
      await react(1100);
      const outside = await shot('return');
      if(mode!=='baseline'){
        check(mirror.body?.height<.42&&mirror.pet?.height>.098,'entrance framing');
        check(outside.pet?.id===first.pet.id,'return companion');
      }
      if(width===844){
        if(outside.pet?.id!==first.pet.id) {
          row.manualSwitch=true;
          const starter=el('.field-pet[data-member="foundation"]');
          if(!await starter.isVisible())await hit(el('.field-party__fold[aria-expanded="false"]'));
          await hit(starter);
          await react(620);
          assert.equal(await starter.getAttribute('aria-pressed'),'true');
        }
        await map('vista-golden-rim');
        await shot('cliff');
        const ride=el('.world__companion-actions .world__companion-ability');
        await hit(ride);
        await page.waitForFunction(()=>window.__worldPerf.gliding);
        await react(1960);
        const air=await shot('flight');
        check(air.gliding&&air.body?.b<.94&&air.pet?.t>0&&air.pet?.b<1,'flight');
        await hit(ride);
        await page.waitForFunction(()=>!window.__worldPerf.gliding,null,{timeout:34000});
        await react(1470);
        const after=await shot('landed');
        check(!after.gliding&&Math.abs(after.body?.height-first.body.height)<.055,'landing');
      }
    }catch(e){
      report.errors.push(width+' '+String(e).slice(0,550));
      await page.screenshot({path:join(out,width+'-error.png'),scale:'css'}).catch(()=>{});
    }finally{
      await page.close();
      await writeFile(join(out,'framing.json'),JSON.stringify(report,null,2));
    }
  }
  console.log(report.issues,report.errors);
  assert(report.runs.length);
  assert.equal(report.issues.length+report.errors.length,0);
}finally{await browser.close()}
