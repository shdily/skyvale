import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [url,out,flag]=process.argv.slice(2);
await mkdir(out,{recursive:true});
const starter=process.argv.includes('--foundation');
const report={errors:[],screens:[]};
const browser=await chromium.launch({channel:'chrome'});
try {
  for(const touch of [false,true]){
    const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1,hasTouch:touch,isMobile:touch});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
    await page.addInitScript(starter=>{
      if(starter && navigator.maxTouchPoints){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      if(!localStorage.getItem('mtlab.game.v1'))localStorage.setItem('mtlab.game.v1',JSON.stringify({
        xp:500,cores:0,talkedNpcs:{'npc-turing':true},
        knowledge:{data:true,training:true,evaluation:true,regularization:true,finetuning:true,alignment:true,architecture:true},
        quizSolved:{'2.1':true,'2.2':true},defeatedEnemies:{'boss-entropy-overlord':true},
        companions:{seedbell:1,shale:1,swift:1},activeCompanion:starter?'foundation':'swift',
      }));

    },starter);
    await page.goto(url+'#/world',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0,null,{timeout:60000});
    if(flag==='--actions'){
      await page.setViewportSize(touch?{width:844,height:390}:{width:1280,height:720});
      const mode=touch?'touch':'mouse';
      const press=button=>touch?button.tap():button.click();
      const step=async label=>{
        await page.screenshot({path:join(out,mode+'-'+label+'.png')});
        report.screens.push({mode,label,route:new URL(page.url()).hash});
      };
      const quest=page.getByRole('region',{name:'当前主线任务'});
      const select=async name=>{
        const fold=quest.locator('.route-fold[aria-expanded=false]');
        if(await fold.count())await press(fold);
        await press(quest.getByRole('button',{name,exact:true}));
      };
      await quest.getByText(/主线 2\/14/).waitFor();
      await select('基座初训');
      const training=page.locator('.companion-training');
      await press(training.getByRole('button',{name:'未核对素材'}));
      assert.equal(await training.getAttribute('data-quality'),'underfit');
      await press(training.getByRole('button',{name:'多地核对素材'}));
      assert.equal(await training.getAttribute('data-quality'),'converged');
      await step('training');
      await press(training.getByRole('button',{name:'离开星盘'}));
      await select('快捷抵达');
      const duel=page.getByRole('dialog',{name:'精灵对战'});
      await duel.waitFor();
      if(starter){
        await duel.getByText(/苍岚灵狐/).first().waitFor({timeout:5000});
        await page.waitForTimeout(650);
      }
      await step('challenge');
      await press(duel.getByRole('button',{name:'撤离',exact:true}));
      await press(duel.getByRole('button',{name:'撤离战斗'}));
      await duel.waitFor({state:'hidden'});
      await select('章末试炼');
      await page.waitForURL(/#\/chapter\//);
      await page.waitForTimeout(1100);
      await step('chapter');
      await page.goBack();
      await page.waitForFunction(()=>window.__worldPerf?.active>0,null,{timeout:50000});
      await quest.getByText(/主线 2\/14/).waitFor();
      await page.getByText('正在绘制苍岚之境…').waitFor({state:'hidden',timeout:60000});
      await step('back');
      await page.close();
      continue;
    }
    for(const [scene,x,z,yaw] of [['temple',432,-62,0],['gate',-62,-94,0],['harbor',-87,10,Math.PI/2]]){
      await page.evaluate(([x,z,yaw])=>window.__worldPlacePlayer(x,z,yaw),[x,z,yaw]);
      await page.waitForTimeout(680);
      const sizes=touch?[[390,844],[360,740],[820,1180],[667,375],[844,390]]:[[1920,1080],[1366,768],[1280,720],[1280,600],[1024,600],[960,548],[1024,500],[821,320],[667,375]];
      for(const [width,height] of sizes){
        const id=[touch?'touch':'mouse',scene,width+'x'+height].join('-');
        await page.setViewportSize({width,height});
        await page.waitForTimeout(410);
        if(touch && height>width && width<=700 && flag!=='--baseline'){
          await page.getByRole('dialog',{name:'请横屏游玩'}).waitFor();
          assert.ok(await page.evaluate(()=>document.querySelector('.turn-phone:modal')!==null));
          report.screens.push({id,rotation:true,boxes:{},blocked:[],clipped:[],overlaps:[]});
          await page.screenshot({path:join(out,id+'.png')});
          continue;
        }
        const bearing=page.locator('.world__mission-bearing.route-fold');
        if(await bearing.isVisible()){
          const change=async()=>touch?bearing.tap():bearing.click();
          if(await bearing.getAttribute('aria-expanded')==='true')await change();
          await page.screenshot({path:join(out,id+'-folded.png')});
          await change();
        }
        const info=await page.evaluate(()=>{
          const boxes={},blocked=[],clipped=[];
          const keys=['pilot-deck','hud-actions','main-objective','companion-actions','quest-box','sector-card','interact-prompt','weather-strip','radar-dock'];
          for(const key of keys){
            const el=document.querySelector('.world__'+key);
            if(!el || !el.offsetWidth)continue;
            const box=el.getBoundingClientRect();
            boxes[key]=[box.x,box.y,box.right,box.bottom].map(Math.round);
            if(box.x<-.5 || box.right>innerWidth+.5 || box.y<-.5 || box.bottom>innerHeight+.5)clipped.push(key);
            if(key==='pilot-deck'){
              const region = el.querySelector('.world__phase');
              if(region && region.offsetWidth && [region,...region.children].some(node =>
                node.clientWidth && node.scrollWidth>node.clientWidth+1))clipped.push('region-progress');
              const selectors=['brand-row','brand-mark','brand-meta','cores-pill','rank-chip',
                'shield-hud','xp-bar','speed-readout','warp-tag'];
              for(const selector of selectors){
                const part=el.querySelector('.world__'+selector);
                if(!part || !part.offsetWidth)continue;
                const bounds=part.getBoundingClientRect();
                if(bounds.left<box.left-.5 || bounds.right>box.right+.5 ||
                    bounds.top<box.top-.5 || bounds.bottom>box.bottom+.5)clipped.push(selector);
                if(selector==='warp-tag' && bounds.height>32)clipped.push('wrapped-sprint');
              }
            }
            const buttons=el.matches('button')?[el]:[...el.querySelectorAll('button:not(:disabled)')];
            for(const b of buttons){
              if(!b.offsetWidth)continue;
              const {x,y,width,height}=b.getBoundingClientRect();
              if(key==='hud-actions' && (x<box.x || x+width>box.right))continue;
              if(!b.contains(document.elementFromPoint(x+width/2,y+height/2)))blocked.push([key,b.textContent]);
            }
          }
          const covered=boxes['main-objective'];
          const centerWidth=covered?Math.max(0,Math.min(covered[2],innerWidth*.62)-Math.max(covered[0],innerWidth*.38)):0;
          return {boxes,blocked,clipped,centerArea:covered?Math.round(centerWidth*(covered[3]-covered[1])):0};
        });
        const toggle=page.locator('.world__mission-switch');
        if(await toggle.isVisible()){
          const press=async()=>touch?toggle.tap():toggle.click();
          const actions=page.locator('.world__mission .world__objective-actions');
          const notes=page.locator('#mission-notes');
          await press();
          assert.ok(await notes.isVisible() && !(await actions.isVisible()),id+' hints');
          await page.screenshot({path:join(out,id+'-hint.png')});
          await press();
          assert.ok(!(await notes.isVisible()) && await actions.isVisible(),id+' actions');
          info.toggled=true;
        }
        const keys=Object.keys(info.boxes);
        const overlaps=[];
        for(const [i,k] of keys.entries())for(const other of keys.slice(i+1)){
          const [x,y,r,b]=info.boxes[k], [X,Y,R,B]=info.boxes[other];
          if(Math.min(r,R)>Math.max(x,X)+1 && Math.min(b,B)>Math.max(y,Y)+1)overlaps.push(k+' '+other);
        }
        report.screens.push({id,...info,overlaps});
        await page.screenshot({path:join(out,id+'.png')});
      }
    }
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
  if(flag==='--actions')assert.equal(report.screens.length,8);
  else if(flag!=='--baseline'){
    for(const screen of report.screens){
      assert.deepEqual(screen.overlaps,[],screen.id+' overlap '+JSON.stringify(screen.overlaps));
      assert.deepEqual(screen.clipped,[],screen.id+' clipped '+JSON.stringify(screen.clipped));
      assert.deepEqual(screen.blocked,[],screen.id+' blocked '+JSON.stringify(screen.blocked));
    }
  }
}finally{
  await writeFile(join(out,'heads-up.json'),JSON.stringify(report,null,2));
  await browser.close();
}
