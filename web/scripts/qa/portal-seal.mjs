// Compare locked and unlocked approaches to the actual world entrances.
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import portals from '../../src/world/rpg/sanctuaryContent.json' with { type:'json' };

const [url, out, save, flag] = process.argv.slice(2);
const storageState = JSON.parse(await readFile(save,'utf8'));
storageState.origins[0].origin = new URL(url).origin;
const report = {errors:[], runs:[]};
await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:'chrome'});
try {
  for(const [profile,touch] of [['new',false],['new',true],['clear',false]]) {
    const viewport = touch ? {width:844,height:390} : {width:1920,height:1080};
    const page = await browser.newPage({viewport,screen:viewport,deviceScaleFactor:1,
      hasTouch:touch,isMobile:touch,storageState:profile==='new'?undefined:storageState});
    page.on('pageerror',err=>report.errors.push(err.message));
    page.on('console',msg=>{ if (msg.type()==='error') report.errors.push(msg.text()); });
    await page.addInitScript(low=>{
      if (low) {
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:renderer})=>{
        if(!renderer.isWebGLRenderer)return;
        const draw=renderer.render;
        renderer.render=function(scene,camera) {
          if (!window.portalScene && camera.isPerspectiveCamera && scene.getObjectByName('player-adventurer')) window.portalScene=scene;
          return draw.apply(this,arguments);
        };
      });
      window.portalAt = id=>{
        const g=window.portalScene.getObjectByName('sanctuary-portal-'+id);
        const p=window.portalScene.getObjectByName('player-adventurer');
        const local=g.worldToLocal(p.getWorldPosition(p.position.clone()));
        const seal=g.getObjectByName('portal-seal');
        const prompt=document.querySelector('.world__interact-prompt[data-portal]');
        return {along:local.z,across:local.x,visible:seal?.visible,draws:seal?.children.length,
          label:prompt?.textContent,realm:window.__worldPerf.sanctuaryId};
      };
    },touch);
    await page.goto(new URL('#/world',url).href);
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.portalScene && window.__worldPerf.active>0);
    for(const {id,name:title,entryX:x,entryZ:z,entryYaw:yaw,sectorId} of portals){
      const name=profile+'-'+(touch?'touch':'mouse')+'-'+id;
      const shot=label=>page.screenshot({path:join(out,name+'-'+label+'.png')});
      await page.evaluate(([x,z,yaw])=>window.__worldPlacePlayer(x,z,yaw,.12,6),[x+7*Math.sin(yaw),z+7*Math.cos(yaw),yaw]);
      await page.waitForTimeout(520);
      const start=await page.evaluate(id=>window.portalAt(id),id);
      await shot('approach');
      const move=async(key,target)=>{
        await page.keyboard.down(key);
        try{
          await page.waitForFunction(([id,k,d])=>k==='w'?window.portalAt(id).along<=d:window.portalAt(id).along>=d,[id,key,target],{timeout:6000});
        } finally {await page.keyboard.up(key);}
        await page.waitForTimeout(460);
        return page.evaluate(id=>window.portalAt(id),id);
      };
      const front=await move('w',1.8);
      await shot('near');
      const locked=front.label?.includes('封印未解') ?? false;
      const run={name,start,front,locked};
      report.runs.push(run);
      console.log(name,locked,front.visible,front.label);
      assert.ok(front.label && !front.realm,JSON.stringify(front));
      if (flag!=='--baseline') {
        assert.ok(Math.abs(start.along-7)<.1 && Math.abs(start.across)<.1,JSON.stringify(start));
        assert.ok(Math.abs(front.across)<.25,JSON.stringify(front));
        assert.equal(front.visible,locked);
        assert.ok(front.draws>0);
      }
      if (profile==='clear') assert.ok(!locked);
      if(locked) {
        const press = () => touch ? page.locator('.world__interact-prompt[data-portal]').tap() : page.keyboard.press('f');
        await press();
        if(flag!=='--baseline') {
          await page.waitForTimeout(180);
          await press();
        }
        await page.waitForTimeout(370);
        run.feedback=await page.locator('.toast').allTextContents();
        run.post=await page.evaluate(id=>window.portalAt(id),id);
        await shot('reason');
        run.notice=await page.evaluate(()=>{
          const t=document.querySelector('.toast');
          if(!t)return null;
          const {left,right,top,bottom}=t.getBoundingClientRect();
          const occupied=[...document.querySelectorAll('.world__interact-prompt,.adventure-controls button,.adventure-controls__stick,.world__radar-dock,.world__sector-card,.world__companion-actions')].some(el=>{
            const b=el.getBoundingClientRect();
            return b.width && b.height && b.left<right && b.right>left && b.top<bottom && b.bottom>top;
          });
          return {left,right,top,bottom,occupied,inFrame:left>=0 && right<=innerWidth && bottom<=innerHeight && top>=0};
        });
        if(flag!=='--baseline'){
          assert.equal(run.feedback.length,1);
          assert.ok(run.notice.inFrame && !run.notice.occupied,JSON.stringify(run.notice));
          if(touch)assert.ok(run.notice.top>viewport.height*.79);
        }
        assert.ok(!run.post.realm && run.post.label?.includes('封印未解'));
        assert.ok(run.feedback.some(t=>/先解开通往目标区域的渡门|需先点亮|封印/.test(t)),JSON.stringify(run.feedback));
      }
      run.back=await move('s',6.4);
      assert.ok(!run.back.realm && run.back.along>=6.3);
      if(flag!=='--baseline'){
        const activate=loc=>touch?loc.tap({timeout:4000}):loc.click({timeout:4000});
        await activate(page.locator('.chart-shortcut'));
        await activate(page.locator('.world__log-switch').getByRole('button',{name:'手记',exact:true}));
        const log=page.locator('#travel-log');
        await activate(log.locator('.world__log-item').filter({hasText:title}).first());
        // A character walking up to a portal and a traveller jumping to its
        // region have independent locks. A fresh journal must respect both.
        if(profile==='new' && sectorId!=='sector-start'){
          await page.getByText('先解开通往目标区域的渡门。',{exact:true}).last().waitFor({state:'visible',timeout:4000});
          assert.ok(await log.isVisible());
          run.denied=await page.evaluate(id=>window.portalAt(id),id);
          assert.ok(!run.denied.realm && Math.abs(run.denied.along-run.back.along)<.05 &&
            Math.abs(run.denied.across-run.back.across)<.05,JSON.stringify(run.denied));
          await activate(log.getByRole('button',{name:'关闭旅图',exact:true}));
          await log.waitFor({state:'detached',timeout:4000});
          continue;
        }
        await log.waitFor({state:'detached',timeout:4000});
        await page.waitForTimeout(420);
        run.arrival=await page.evaluate(id=>window.portalAt(id),id);
        await shot('arrival');
        assert.ok(run.arrival.label?.includes(title) && Math.abs(run.arrival.along-3.5)<.05 &&
          Math.abs(run.arrival.across)<.05 && !run.arrival.realm,JSON.stringify(run.arrival));
      }
    }
    await page.close();
  }
  assert.equal(report.runs.length,12);
  if(flag!=='--baseline'){
    assert.equal(report.runs.filter(run=>run.denied).length,6);
    assert.equal(report.runs.filter(run=>run.arrival).length,6);
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await browser.close();
  await writeFile(join(out,'entries.json'),JSON.stringify(report,null,2));
}
