// Browser travel, mobile captured hold, keyboard priority, passive activity
// and release are verified via the same public controls as playtest users.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';

const [server,out,devices='844,568,1440']=process.argv.slice(2);
const url=new URL(server);
assert(['127.0.0.1','localhost'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash='/world';
const report={runs:[],errors:[]};
const browser=await chromium.launch({channel:'chrome'});
await mkdir(out,{recursive:true});
const save=()=>writeFile(join(out,'flight.json'),JSON.stringify(report,null,2));
try {
  for(const [width,height,deviceScaleFactor] of [[1440,900,1],[844,390,2],[568,320,2]]) {
    if(!devices.split(',').includes(String(width)))continue;
    const touch=width<1200;
    const viewport={width,height};
    const row={...viewport,touch,deviceScaleFactor,scenes:[]};
    report.runs.push(row);
    const page=await browser.newPage({viewport,screen:viewport,isMobile:touch,hasTouch:touch,deviceScaleFactor});
    const el=s=>page.locator(s).first();
    const hit=target=>touch?target.tap():target.click();
    const react=ms=>page.waitForTimeout(ms);
    const wait=fn=>page.waitForFunction(fn,null,{timeout:18000});
    const state=()=>page.evaluate(()=>{
      const {x,y,z,gliding,climbing,landing,petActivity,petRadius,stamina,speed}=window.__worldPerf;
      return {x,y,z,gliding,climbing,landing,petActivity,petRadius,stamina,speed};
    });
    const shot=async name=>{
      const file=width+'-'+name+'.png';
      const s=await state();
      row.scenes.push({file,name,...s});
      console.log(width,name,s.petActivity,s.petRadius.toFixed(2),s.y.toFixed(2),s.stamina.toFixed(3));
      await page.screenshot({path:join(out,file),scale:'css'});
      await save();
      return s;
    };
    page.on('pageerror',e=>report.errors.push([width,e.message]));
    page.on('console',m=>{
      if(m.type()==='error'||/GL_INVALID|SHADER ERROR|context lost/i.test(m.text()))report.errors.push([width,m.text().slice(0,560)]);
    });
    page.setDefaultTimeout(12000);
    try{
      await page.goto(url.href,{waitUntil:'commit'});
      await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0
        &&!document.querySelector('.world__loading'),null,{timeout:120000});
      await react(560);
      await shot('start');
      await wait(()=>window.__worldPerf.petActivity==='looking');
      const idle=await shot('watch');
      assert.ok(idle.petRadius>1.28 && idle.petRadius<3.45);
      await page.keyboard.down('w');
      await wait(()=>window.__worldPerf.petActivity==='following');
      await react(110);
      await page.keyboard.up('w');
      const recall=await shot('recall');
      assert.ok(recall.petRadius<1.36);
      const starter=el('.field-pet[data-member=foundation]');
      if(await starter.getAttribute('aria-pressed')!=='true'){
        await hit(starter);await react(630);
      }
      await hit(el('.field-bearing'));
      await el('.travel-chart canvas[data-painted=true]').waitFor();
      const pin=el('[data-site="vista-golden-rim"]');
      if(!await pin.isVisible())await hit(page.locator('.travel-chart__tools').getByText('远行',{exact:true}));
      await pin.scrollIntoViewIfNeeded();
      await hit(pin);
      await hit(el('.travel-chart__warp'));
      await el('.travel-chart').waitFor({state:'hidden'});
      await react(1720);
      const ground=await shot('ground');
      // An idle outing may legitimately start while the warp settles. Test
      // membership, tether and grounded state here, then the actual recall
      // at liftoff. The walking recall was timed separately at the camp.
      assert.equal(await starter.getAttribute('aria-pressed'),'true');
      assert.ok(!ground.gliding && !ground.landing && ground.petRadius<=3.45);
      const action=el('.world__companion-actions .world__companion-ability');
      if(touch)await hit(action);else await page.keyboard.press('e');
      await wait(()=>window.__worldPerf.gliding);
      await react(890);
      const climb=el('.world__climb');
      await climb.waitFor();
      const boxes=await page.evaluate(()=>{
        const controls=[...document.querySelectorAll('.world__climb,.world__companion-actions .world__companion-ability')];
        return controls.map(n=>{
          const {x,y,width:w,height:h}=n.getBoundingClientRect();
          const hit=n.contains(document.elementFromPoint(x+w/2,y+h/2));
          return {x,y,w,h,hit};
        });
      });
      row.boxes=boxes;
      assert.equal(boxes.length,2);
      for(const b of boxes)assert.ok(b.hit && b.w>=44 && b.h>=44 && b.x>=0 && b.x+b.w<=width+.3 && b.y>=0 && b.y+b.h<=height+.3,JSON.stringify(boxes));
      assert.ok(boxes[0].x+boxes[0].w<=boxes[1].x+.1);
      const cdp=await page.context().newCDPSession(page);
      const b=boxes[0],point={x:Math.round(b.x+b.w*.5),y:Math.round(b.y+b.h*.5),id:7};
      const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      const hold=async()=>touch?send('touchStart',point):page.keyboard.down('Space');
      const release=async(cancel=false)=>touch?send(cancel?'touchCancel':'touchEnd'):page.keyboard.up('Space');
      await hold();
      await wait(()=>window.__worldPerf.climbing);
      const lift=await shot('lift');
      assert.equal(lift.petActivity,'following');
      assert.ok(lift.petRadius<.36 && lift.climbing);
      await react(1350);
      const peak=await shot('high');
      await release();
      await wait(()=>!window.__worldPerf.climbing);
      assert.ok(peak.y>lift.y+5.5 && peak.stamina<lift.stamina && Math.hypot(peak.x-lift.x,peak.z-lift.z)<.2);
      await react(740);
      const drift=await shot('drift');
      assert.ok(drift.y>peak.y-.05 && Math.hypot(peak.x-drift.x,peak.z-drift.z)>2);
      await hold();
      await wait(()=>window.__worldPerf.climbing);
      await react(730);
      await release(true);
      await wait(()=>!window.__worldPerf.climbing);
      const higher=await shot('second');
      assert.ok(higher.y>drift.y+2.7);
      if(touch)await hit(action);else await page.keyboard.press('e');
      await wait(()=>!window.__worldPerf.gliding);
      const landed=await shot('landing');
      assert.ok(!landed.climbing && landed.y<higher.y-1);
      await wait(()=>window.__worldPerf.stamina===1);
      assert.ok(!await climb.count());
      await shot('restored');
      row.passed=true;
    } catch(err){
      report.errors.push([width,String(err).slice(0,570)]);
      console.error(width,report.errors.at(-1));
      await shot('fail').catch(()=>{});
    } finally {await save();await page.close();}
  }
  report.passed=report.errors.length===0&&report.runs.every(r=>r.passed);
  if(!report.passed)process.exitCode=1;
} finally {await browser.close();await save();}
