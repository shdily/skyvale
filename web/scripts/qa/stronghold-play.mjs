// Use real chart pins, then ordinary keyboard / touch input to walk
// through the entrances, across each hall and back. No placement helpers.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';

const [url,out,mode='both'] = process.argv.slice(2);
const entry=new URL(url);
assert(['localhost','127.0.0.1'].includes(entry.hostname));
entry.searchParams.set('playtest','1');
entry.hash='/world';
const routes=[
  {id:'quay',x:-121,z:10,yaw:Math.PI/2,weather:'sunset',legs:[
    ['forecourt','w','x',-138.8],['interior','w','x',-151.2],['return','s','x',-122]]},
  {id:'orrery',x:277.9,z:-94.6,yaw:Math.PI/2,weather:'clear',legs:[
    ['bridge','w','x',254],['interior','w','x',241.05],['return','s','x',276.3]]},
  {id:'tempest',x:468,z:-77,yaw:0,weather:'storm',legs:[
    ['forecourt','w','z',-94.5],['interior','w','z',-108.8],['return','s','z',-78]]},
  {id:'summit',x:12,z:-77,yaw:0,weather:'snow',legs:[
    ['passage','w','z',-91.7],['interior','d','x',18.6],['passage-back','a','x',12.2],['return','s','z',-77.2]]},
];
const report={passed:false,errors:[],runs:[],map:[]};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
try{
  for(const mobile of (mode==='both'?[false,true]:[mode==='touch'])){
    const viewport=mobile?(process.argv.includes('--small')?{width:568,height:320}:{width:844,height:390}):{width:1920,height:1080};
    const device=mobile?'touch':'desktop';
    const page=await browser.newPage({screen:viewport,viewport,hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?2:1});
    const touch=await page.context().newCDPSession(page);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,590))});
    await page.addInitScript(mobile=>{
      if(mobile){
        Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>4});
        Object.defineProperty(navigator,'deviceMemory',{get:()=>2});
      }
      localStorage.setItem('mtlab.game.v1',JSON.stringify({xp:500,cores:0,talkedNpcs:{'npc-turing':true},
        companions:{foundation:1,kite:1},activeCompanion:'kite'}));
      window.steps=null;
      const watch=()=>{
        const p=window.__worldPerf;
        if(p&&window.steps)window.steps.push([performance.now(),p.x,p.y,p.z]);
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    },mobile);
    await page.goto(entry.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active+window.__worldPerf?.dormant>0&&!document.querySelector('.world__loading'),
      null,{timeout:120000});
    const control = async(key,pressed)=>{
      if(!mobile)return pressed?page.keyboard.down(key):page.keyboard.up(key);
      const send=(type,points)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:points});
      if(!pressed)return send('touchEnd',[]);
      const b=await page.locator('.adventure-controls__stick').boundingBox();
      assert(b,'touch joystick not found');
      const p={id:1,x:b.x+b.width/2,y:b.y+b.height/2};
      const [dx,dy]={w:[0,-1],s:[0,1],d:[1,0],a:[-1,0]}[key];
      await send('touchStart',[p]);
      await send('touchMove',[{...p,x:p.x+dx*b.width*.43,y:p.y+dy*b.height*.43}]);
    };
    const openHall=async(id)=>{
      const chart=page.locator('#travel-log');
      const press=locator=>mobile?locator.tap():locator.click();
      await press(page.locator('.chart-shortcut'));
      await chart.waitFor({state:'visible'});
      await chart.locator('canvas[data-painted=true]').waitFor();
      const pin=chart.locator('[data-site="hall-'+({quay:'harbor',summit:'summit-east'}[id]??id)+'"]');
      await pin.scrollIntoViewIfNeeded();
      await press(pin);
      await page.waitForTimeout(190);
      assert.equal(await pin.getAttribute('aria-pressed'),'true');
      const overlap=await chart.evaluate(c=>{
        const labels=[...c.querySelectorAll('.travel-chart__pin,.travel-chart__pin span,.travel-chart__region')];
        const conflicts=[];
        for (const [i,a] of labels.entries()) for(const b of labels.slice(i+1)){
          const r=a.getBoundingClientRect(),t=b.getBoundingClientRect();
          if(r.width && t.width && Math.min(r.right,t.right)-Math.max(r.left,t.left)>1 &&
            Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>1)
            conflicts.push([a.title||a.textContent,b.title||b.textContent]);
        }
        return conflicts;
      });
      report.map.push({id,device,overlap});
      await page.screenshot({path:join(out,device+'-'+id+'-map.png')});
      await press(chart.locator('.travel-chart__warp'));
      await chart.waitFor({state:'hidden'});
    };
    for(const {id,x,z,weather,legs} of routes){
      const row={id,device,viewport,weather,start:[x,z],steps:[],segments:[]};
      report.runs.push(row);
      const shot=async name=>{
        await page.waitForTimeout(310);
        const file=device+'-'+id+'-'+name+'.png';
        const state=await page.evaluate(()=>{
          const {x,y,z,weather,buffer,sanctuaryId}=window.__worldPerf;
          return {x,y,z,weather,buffer,sanctuaryId};
        });
        await page.screenshot({path:join(out,file),scale:'device'});
        row.steps.push({name,file,...state});
        console.log(device,id,name,state.x,state.y,state.z);
        assert.equal(state.weather,weather);
        assert(!state.sanctuaryId);
        return state;
      };
      const solve=async(id)=>{
        const panel=page.locator('.hall-trial');
        const enter=async()=>{
          const button=page.locator('.world__interact-prompt').filter({hasText:/机关|练习|校准/});
          await button.waitFor({timeout:5000});
          if(mobile)await button.tap();
          else await page.keyboard.press('f');
          await panel.waitFor({timeout:4500});
        };
        const pick=async i=>{
          await page.waitForTimeout(520);
          if(mobile)await panel.locator('.hall-trial__choices button').nth(i).tap();
          else await page.keyboard.press(String(i+1));
        };
        const presses={quay:[0,1,1],orrery:[1,0,0],tempest:[1,0,1],summit:[0,1,0]}[id];
        await enter();
        const box=await panel.evaluate(el=>{
          const a=el.getBoundingClientRect(),hits=[];
          for (const sibling of document.querySelectorAll('.adventure-controls button,.adventure-controls__stick,.field-party button,.chart-shortcut,.world__interact-prompt')){
            const b=sibling.getBoundingClientRect();
            if(getComputedStyle(sibling).visibility==='hidden'||b.width===0||b.height===0)continue;
            if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)hits.push(sibling.className);
          }
          return {rect:[a.x,a.y,a.width,a.height],hits,controls:[...el.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height),
            clipped:a.x<0||a.y<0||a.right>innerWidth||a.bottom>innerHeight||el.scrollWidth>el.clientWidth+1};
        });
        row.trial={box};
        if(box.clipped||box.hits.length||box.controls.some(h=>h<41))report.errors.push([id,device,box]);
        await pick(1-presses[0]);
        assert.equal(await panel.getAttribute('data-step'),'0');
        assert.equal(await panel.getAttribute('data-missed'),'true');
        await shot('clue');
        for(let i=0;i<3;i++){
          await pick(presses[i]);
          await page.locator('.hall-trial[data-step="'+(i+1)+'"]').waitFor({timeout:4200});
          if(i===0){
            await shot('dial');
            if(id==='quay'){
              const before=await page.evaluate(()=>[window.__worldPerf.x,window.__worldPerf.z]);
              await page.waitForTimeout(780);
              await page.reload({waitUntil:'domcontentloaded'});
              // A hall can legitimately have all 46 exterior stations culled.
              // Check the submitted frame, loaded world, controls and saved feet.
              await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active+window.__worldPerf?.dormant>0&&!document.querySelector('.world__loading'),null,{timeout:120000});
              await page.waitForFunction(([x,z])=>Math.hypot(window.__worldPerf.x-x,window.__worldPerf.z-z)<.25,before,{timeout:5000});
              await page.evaluate(w=>window.__worldSetWeather(w,true),weather);
              await shot('restored-room');
              await enter();
              assert.equal(await panel.getAttribute('data-step'),'1');
              row.trial.restored=true;
              await shot('resumed');
            }
          }
        }
        row.trial.reward=await panel.locator('p').innerText();
        assert.match(row.trial.reward,/18 碎片/);
        await shot('complete');
        await panel.getByRole('button',{name:'继续探索'}).click();
        await enter();
        for(const choice of presses)await pick(choice);
        await page.locator('.hall-trial[data-cleared]').waitFor({timeout:3900});
        row.trial.replay=await panel.locator('p').innerText();
        assert.doesNotMatch(row.trial.replay,/碎片/);
        if(mobile)await panel.getByRole('button',{name:'收起机关'}).tap();
        else await page.keyboard.press('Escape');
        await panel.waitFor({state:'hidden'});
      };
      await page.evaluate(w=>window.__worldSetWeather(w,true),weather);
      await openHall(id);
      await page.waitForFunction(({x,z,weather})=>{
        const p=window.__worldPerf;
        return Math.hypot(p.x-x,p.z-z)<.6&&p.weather===weather;
      },{x,z,weather},{timeout:9000});
      await shot('arrival');
      if(mobile){
        const guide=page.locator('.field-guide'),fold=guide.locator('.route-fold');
        await fold.waitFor({timeout:3800});
        const measure=async expanded=>{
          assert.equal(await fold.getAttribute('aria-expanded'),String(expanded));
          const result=await guide.evaluate(el=>{
            const r=el.getBoundingClientRect(),overlaps=[];
            for(const other of document.querySelectorAll('.world__pilot-deck,.field-party button,.field-bearing,.adventure-controls__stick,.chart-shortcut,.world__companion-actions button,.world__travel-toggle')){
              const t=other.getBoundingClientRect();
              if(t.width<1||t.height<1||getComputedStyle(other).visibility==='hidden')continue;
              if(Math.min(t.right,r.right)-Math.max(t.left,r.left)>1&&Math.min(t.bottom,r.bottom)-Math.max(t.top,r.top)>1)
                overlaps.push(other.className);
            }
            return {rect:[r.x,r.y,r.width,r.height],overlaps,
              clipped:r.x<0||r.right>innerWidth||r.bottom>innerHeight||el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1};
          });
          if(result.clipped||result.overlaps.length)report.errors.push([id,'guide',expanded,result]);
          return result;
        };
        row.guide=[await measure(false)];
        await fold.tap();
        await shot('directions');
        row.guide.push(await measure(true));
        await fold.tap();
        await measure(false);
      }
      for(const [name,key,axis,target] of legs){
        const sign=Math.sign(target-row.steps.at(-1)[axis]);
        const record={name,key,axis,target};
        row.segments.push(record);
        await page.evaluate(()=>{window.steps=[]});
        await control(key,true);
        try{
          await page.waitForFunction(({axis,target,sign})=>sign*(window.__worldPerf[axis]-target)>=0,
            {axis,target,sign},{timeout:18000});
        } catch(err) {
          record.timeout=String(err);
        } finally {
          await control(key,false);
          record.frames=await page.evaluate(()=>{const r=window.steps;window.steps=null;return r;});
        }
        const state=await shot(name);
        if(name==='interior')await solve(id);
        const distances=record.frames.slice(1).map((v,i)=>Math.hypot(v[1]-record.frames[i][1],v[3]-record.frames[i][3]));
        record.peakStep=Math.max(0,...distances);
        record.peakFrameMs=Math.max(0,...record.frames.slice(1).map((v,i)=>v[0]-record.frames[i][0]));
        if(record.timeout||Math.abs(state[axis]-target)>1.25||record.peakStep>1.4){
          report.errors.push([device,id,name,record.timeout??'abnormal displacement',state.x,state.z]);
          break;
        }
      }
      await writeFile(join(out,'play.json'),JSON.stringify(report,null,2));
    }
    await page.close();
  }
  assert.ok(report.runs.every(row=>row.trial?.replay&&row.steps.at(-1).name==='return'));
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.map.flatMap(r=>r.overlap),[]);
  report.passed=true;
}finally{
  await browser.close();
  await writeFile(join(out,'play.json'),JSON.stringify(report,null,2));
}
