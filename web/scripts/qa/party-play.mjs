// Fresh browser profile per width. Old campaign fixture only unlocks a quest,
// the party, travel companion and all battle turns are changed through the UI.
import {chromium} from 'playwright';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const [base,out,width='844',mode='open']=process.argv.slice(2);
const flight=mode==='flight';
const legacy=mode==='legacy'||mode==='fusion'||flight, fresh=mode==='fresh';
const url=new URL(base);
assert.ok(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest',legacy||fresh?'0':'1');
url.hash='/world';
const viewport={width:+width,height:({568:320,667:375,844:390,932:430,1440:900})[width]};
const touch=viewport.width<1000;
const species=JSON.parse(await readFile('src/world/rpg/companionSpecies.json','utf8')).species;
const report={mode,viewport,errors:[],steps:[],passed:false};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const page=await browser.newPage({viewport,screen:viewport,isMobile:touch,hasTouch:touch,deviceScaleFactor:touch?2:1});
page.setDefaultTimeout(9500);
page.on('pageerror',e=>report.errors.push(e.message));
page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,250))});
const el=s=>page.locator(s);
const hit=l=>touch?l.tap():l.click();
const btn=name=>page.getByRole('button',{name,exact:true});
const ready=()=>page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:88000});
const shot=async name=>{
  await page.waitForTimeout(270);
  if(process.env.SKYVALE_SCREENSHOTS==='1') await page.screenshot({path:join(out,name+'.png')});
  const view=await page.evaluate(()=>{
    const targets=[...document.querySelectorAll('.party__slot,.party-reset,.party-toggle,.duel__team button')].map(b=>{
      const r=b.getBoundingClientRect();
      return [b.textContent,Math.round(r.width),Math.round(r.height),b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),b.scrollWidth-b.clientWidth,
        [r.left,r.top,innerWidth-r.right,innerHeight-r.bottom].every(gap=>gap>=-.5)
          && [[r.left+8,r.top+8],[r.right-8,r.bottom-8]].every(([x,y])=>b.contains(document.elementFromPoint(x,y)))];
    });
    return {targets,cards:[...document.querySelectorAll('.party__choice b')].filter(t=>t.scrollWidth>t.clientWidth+1).map(b=>b.textContent)};
  });
  report.steps.push({name,...view});
};
const roster=async()=>{
  const menu=el('.world__travel-toggle');
  if(await menu.getAttribute('aria-expanded')!=='true')await hit(menu);
  await hit(page.getByRole('button',{name:/^伙伴\s*\(/}));
  await el(touch?'.album-roll button':'.companion-roster__card').first().waitFor();
};
const interact=async id=>{
  const open=el('[data-open-gestures]:visible');
  await open.waitFor();
  assert.equal(await open.getAttribute('aria-label'),species[id].name+' · 互动');
  assert.ok(await open.isEnabled());
  await hit(open);
  const tray=el('.partner-gestures');
  await tray.waitFor();
  assert.equal(await open.count(),0);
  const actions=['pet','feed','highFive','cheer'];
  assert.deepEqual((await tray.locator('[data-gesture]').evaluateAll(nodes=>nodes.map(n=>n.dataset.gesture))).sort(),
    [...actions].sort());
  report.gestures=[];
  for(const action of actions) {
    const control=tray.locator('[data-gesture="'+action+'"]');
    await hit(control);
    await page.waitForFunction(([id,action])=>{
      const p=window.__worldPerf;
      return p.partnerId===id && p.partnerAction===action;
    },[id,action],{timeout:4000});
    const state=await page.evaluate(()=>{
      const p=window.__worldPerf;
      return {action:p.partnerAction,partner:p.partnerId,traveller:p.travellerVisible,companion:p.companionVisible};
    });
    assert.deepEqual(state,{action,partner:id,traveller:true,companion:true});
    report.gestures.push(state);
    assert.ok(await tray.isVisible());
    await page.waitForFunction(()=>window.__worldPerf.partnerAction===null,null,{timeout:6000});
  }
  if(touch)await hit(btn('结束互动'));
  else await page.keyboard.press('Escape');
  await tray.waitFor({state:'hidden'});
  await page.waitForFunction(()=>{
    const p=window.__worldPerf;
    return p.partnerId===null && p.partnerAbility===null && p.travellerVisible && p.companionVisible;
  },null,{timeout:5000});
};
const verifyBattlePartner=async(id,action)=>{
  const cue=el('.duel .fusion-crest[data-partner-id="'+id+'"][data-partner-action="'+action+'"]');
  await cue.locator('.partner-cue__hand').waitFor();
  await cue.locator('.partner-cue__paw').waitFor();
  await page.waitForFunction(id=>{
    const p=window.__worldPerf;
    return p.partnerId===id && p.travellerVisible && p.companionVisible;
  },id,{timeout:4000});
  assert.deepEqual(await page.evaluate(()=>{
    const p=window.__worldPerf;
    return [p.travellerVisible,p.companionVisible,p.partnerId];
  }),[true,true,id]);
  assert.doesNotMatch(await el('.duel').innerText(),/合体/);
};
const team=()=>el('.party__slot').evaluateAll(list=>list.map(b=>b.dataset.pet));
const place=async(i,id)=>{
  await hit(el('.party__slot').nth(i));
  await hit(el('.party__choice[data-pet="'+id+'"]'));
  assert.equal((await team())[i],id);
};
try{
  if(legacy)await page.addInitScript(ids=>{
    if(localStorage.getItem('mtlab.game.v1'))return;
    localStorage.setItem('mtlab.game.v1',JSON.stringify({
      xp:500,cores:0,talkedNpcs:{'npc-turing':true},
      knowledge:{data:true,training:true,evaluation:true,regularization:true,finetuning:true,alignment:true,architecture:true},
      quizSolved:{'2.1':true,'2.2':true},defeatedEnemies:{'boss-entropy-overlord':true},
      companions:Object.fromEntries(ids.map((id,i)=>[id,i<6?2:1])),activeCompanion:'foundation'
    }));
  },Object.keys(species));
  await page.goto(url.href,{waitUntil:'commit'});
  await ready();await roster();await shot('list');
  const foundation=el(touch?'.album-page':'.companion-roster__card').filter({hasText:species.foundation.name});
  assert.match(await foundation.innerText(),legacy?/满体力约 48 秒/:/满体力约 \d+ 秒/);
  await hit(btn('出战编队'));await shot('automatic');
  const auto=await team();
  assert.equal(auto.length,fresh?1:6);
  assert.equal(auto[0],'foundation');
  assert.ok(await btn('恢复自动').isDisabled());
  if(!fresh){
    await place(5,'astral-echo');await shot('reserve');
    await place(0,'shale');await place(1,'foundation');await place(4,'astral-echo');
    const chosen=await team();
    assert.equal(new Set(chosen).size,6);
    assert.equal(chosen[5],auto[4]);
    report.chosen=chosen;
    await shot('ordered');
    await hit(btn('返回名册'));
    if(touch)await hit(page.getByRole('button',{name:/查看山岚翎/}));
    await hit(page.getByRole('button',{name:/山岚翎.*设为同行/}));
    await hit(btn('出战编队'));
    assert.deepEqual(await team(),chosen);
    await page.keyboard.press('Escape');
    await el('.party').waitFor({state:'hidden'});
    await page.waitForTimeout(500);
    await page.reload({waitUntil:'commit'});await ready();await roster();
    if(touch){
      const selected=page.getByRole('button',{name:'查看山岚翎，风系，同行中',exact:true});
      await selected.waitFor();
      assert.equal(await selected.getAttribute('aria-pressed'),'true');
    }
    await interact('kite');
    await roster();
    await hit(btn('出战编队'));await shot('resumed');
    assert.deepEqual(await team(),chosen);
    if(flight){
      await page.keyboard.press('Escape');
      await el('.party').waitFor({state:'hidden'});
      await hit(el('.chart-shortcut'));
      await hit(el('[data-site="vista-golden-rim"]'));
      await hit(el('.travel-chart__warp'));
      await el('#travel-log').waitFor({state:'hidden'});
      await page.waitForTimeout(800);
      const sample=()=>page.evaluate(()=>{
        const {x,z,y,gliding,landing,stamina,partnerId,partnerAbility,travellerVisible,companionVisible}=window.__worldPerf;
        return {time:performance.now(),x,y,z,gliding,landing,stamina,partnerId,partnerAbility,travellerVisible,companionVisible};
      });
      const arrived=await sample();
      assert.ok(Math.hypot(arrived.x+53,arrived.z-225)<5);
      const ride=()=>hit(el('.world__companion-actions .world__companion-ability'));
      const flying=()=>page.waitForFunction(()=>window.__worldPerf.gliding);
      const ground=()=>page.waitForFunction(()=>!window.__worldPerf.gliding);
      report.flight=[arrived];
      await ride();await flying();
      if(touch){
        if (await el('.field-party[data-fold=true]').count()) await hit(el('.field-party__fold'));
        const standby=el('.field-pet[aria-pressed=false]').first();
        const before=await page.evaluate(()=>JSON.parse(localStorage.getItem('mtlab.game.v1')).activeCompanion);
        await standby.tap();
        await el('.field-tip').filter({hasText:'落地后再换伙伴'}).waitFor();
        assert.ok((await sample()).gliding);
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mtlab.game.v1')).activeCompanion),before);
        report.flightGuard={before,blocked:true};
        await shot('airborne-lock');
      }
      for(let i=0;i<150;i++){
        const state=await sample();
        report.flight.push(state);
        if(!state.gliding)break;
        if(i===10)await shot('flight');
        await page.waitForTimeout(480);
      }
      assert.ok(report.flight.some(s=>s.stamina<.045));
      const airborne=report.flight.filter(s=>s.gliding && !s.landing);
      assert.ok(airborne.length>8 && airborne.every(s=>s.partnerId==='kite' && s.partnerAbility==='flight' &&
        s.travellerVisible===true && s.companionVisible===true));
      assert.ok(!report.flight.at(-1).gliding);
      assert.ok(report.flight.at(-1).time-arrived.time>20000);
      await shot('landed');
      await page.waitForFunction(()=>window.__worldPerf.stamina===1,null,{timeout:26000});
      report.recovered=await sample();
      await ride();await flying();await page.waitForTimeout(1500);await shot('relaunched');
      await ride();await ground();
      await roster();await hit(btn('出战编队'));
      assert.deepEqual(await team(),chosen);
      await shot('retained');
    } else if(legacy){
      await page.keyboard.press('Escape');
      await el('.party').waitFor({state:'hidden'});
      await hit(el('.explore-fold'));
      await hit(el('.world__mission-bearing'));
      await hit(el('.world__mission').getByRole('button',{name:'快捷抵达'}));
      const duel=el('.duel');
      await duel.waitFor({timeout:23000});
      await el('.world__crossing').waitFor({state:'hidden'});
      await page.waitForTimeout(700);
      await shot('battle');
      await verifyBattlePartner('shale','cheer');
      await hit(btn('换宠'));await shot('choices');
      const labels=await el('.duel__team button b').allTextContents();
      assert.deepEqual(labels.map(s=>s.split(' · ')[0]),chosen.map(id=>species[id].name));
      await hit(el('.duel__team button').nth(4));
      await el('.duel[data-turn="2"][aria-busy="false"]').waitFor();
      assert.ok((await el('.duel__head').innerText()).includes(species['astral-echo'].name));
      await shot('swapped');
      await verifyBattlePartner('astral-echo','cheer');
      if(mode==='fusion'){
        for(let turn=3;turn<=5;turn++){
          await hit(el('.duel__moves [data-skill="shelter"]'));
          await el('.duel[data-turn="'+turn+'"][aria-busy="false"]').waitFor();
          await verifyBattlePartner('astral-echo','guard');
        }
        const ultimate=el('.duel__fusion');
        assert.match(await ultimate.innerText(),/共鸣技/);
        assert.match(await ultimate.innerText(),/磐曜重击/);
        if(touch) {
          await hit(btn('推演'));
          assert.match(await ultimate.innerText(),/敌 −60/);
        }
        report.fusion=await ultimate.boundingBox();
        assert.ok(report.fusion.width>44 && report.fusion.height>=44);
        await hit(ultimate);
        await el('.duel[data-result="won"][aria-busy="false"]').waitFor({timeout:16000});
        assert.match(await el('.duel__head').innerText(),/共鸣 0\/3/);
        await hit(btn('继续净化'));
      } else {
        await hit(btn('撤离'));await hit(btn('撤离战斗'));
      }
      await duel.waitFor({state:'hidden'});
      await page.waitForTimeout(650);
      await page.waitForFunction(()=>window.__worldPerf.partnerId===null,null,{timeout:5000});
      assert.deepEqual(await page.evaluate(()=>{
        const p=window.__worldPerf;
        return [p.partnerAbility,p.travellerVisible,p.companionVisible];
      }),[null,true,true]);
      if(mode!=='fusion') {
        assert.ok(await page.evaluate(()=>window.__worldPerf.companionVisible));
        await roster();await hit(btn('出战编队'));
        assert.deepEqual(await team(),chosen);
      }
    }
    if(mode!=='fusion') {
      await hit(btn('恢复自动'));await shot('reset');
      assert.equal((await team())[0],'kite');
      assert.ok(await btn('恢复自动').isDisabled());
    }
  }
  assert.deepEqual(report.errors,[]);
  for(const step of report.steps){
    assert.deepEqual(step.cards,[],step.name+' clipped labels '+step.cards);
    for(const [name,w,h,clear,overflow,inside] of step.targets)
      assert.ok(w>=40&&h>=40&&clear&&inside&&overflow<=1,step.name+' '+JSON.stringify([name,w,h,clear,overflow,inside]));
  }
  report.passed=true;
}catch(e){
  report.failure=String(e).slice(0,420);
  await shot('failure').catch(()=>{});
  throw e;
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));await browser.close();
}
