// From web/: node scripts/qa/field-journey.mjs dist ../.cache/release/journey.json desktop
// A fresh adventure. Pin the public field seed and weather for first contact.
// Capture rolls, controls, rewards and IndexedDB stay live.
import assert from 'node:assert/strict';
import {access,mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {chromium} from 'playwright';
import {preview} from 'vite';
import {installJourneyProbe,committedRecord} from './field-journey-probe.mjs';
import {aptitudeBadge,checkCaught,checkReload,checkReward,checkRings,harbor,lane,lit,region,solve,toggle}
  from './field-journey-checks.mjs';

const [input='dist',output='../.cache/release/journey.json',mode='desktop']=process.argv.slice(2);
assert(['desktop','touch'].includes(mode),'Expected desktop or touch');
const dist=resolve(input),touch=mode==='touch';
const viewport=touch ? {width:932,height:430} : {width:1920,height:1080};
const report={started:new Date().toISOString(),mode,viewport,errors:[],glErrors:[],stages:[],
  focus:[],sessions:[],gate:{pass:false,issues:[]}};
const issues=report.gate.issues;
const book='.treasure-book',prompt='.world__interact-prompt',wild='.wild-encounter';
const ability='.world__companion-actions .world__companion-ability';
const dial='.world__travel-toggle',hud='.wild-meet-hud:not([hidden])';
const fireworks='云冠王城 · 星羽礼花';
const {species:visitors}=JSON.parse(await readFile(new URL('../../src/world/rpg/petSpeciesExpanded.json',import.meta.url),'utf8'));
assert.equal(Object.keys(visitors).length,87);
// At Lv.1 the first update is at the edge of the sunset belt (-65,-18)
// during the day. It rolls the two dry meadow spots before any UI action.
// The rebalanced pool needs a new journey seed to retain both visitors and IV total 222.
const replay=report.fieldReplay={seed:12802,first:'mist-butterfly',second:'dew-snail'};
const dawn={spot:'dawn-grass:mist-butterfly',x:-64,z:-28};
const sparrow={spot:'dawn-grass:fluff-sparrow',x:-57,z:-34};
const morning={spot:'market-slope:chime-bud',x:-357,z:272,landing:[-357,275,0,.075,6]};
const night={spot:'orchard-moon:dream-moth',x:-425,z:391};
// Approach along the pier, looking west through the gate. Walking south of the
// ramp makes the collision solver relocate the player beyond the 3.55 m reach.
const dusk={spot:'sunset-point:bolt-swallow',x:-135,z:10,landing:[-132.1,11.1,Math.PI/2]};
let browser,server,page,cdp,base,phase='boot',lastSave;
const el=s=>page.locator(s);
const hit=target=>touch ? target.tap() : target.click();
const wait=(fn,arg=null,timeout=12000)=>page.waitForFunction(fn,arg,{timeout}).then(handle=>handle.dispose());
const frames=(count=3)=>page.evaluate(async n=>{
  for(let i=0;i<n;i++) await new Promise(requestAnimationFrame);
},count);
const watch=(name,kind)=>page.evaluate(args=>window.__THREE_DEVTOOLS__.journey.watch(...args),[name,kind]);
const watched=()=>page.evaluate(()=>window.__THREE_DEVTOOLS__.journey.active);
const position=()=>page.evaluate(()=>{
  const {x,y,z,speed,gliding,climbing,diving,landing,stamina,flightPose,clock,moonlight}=window.__worldPerf;
  return {x,y,z,speed,gliding,climbing,diving,landing,stamina,flightPose,clock,moonlight};
});
async function visibleSample(hd=false) {
  await wait(hd=>{
    const a=window.__THREE_DEVTOOLS__.journey.active;
    return a.visible && a.draws>0 && (hd ? a.hdPassed>0 : a.passed>0);
  },hd);
  return watched();
}
async function saved(predicate=()=>true) {
  const end=Date.now()+9000;
  do {
    lastSave=await page.evaluate(committedRecord);
    if (lastSave && predicate(lastSave)) return lastSave;
    await page.waitForTimeout(120);
  } while (Date.now()<end);
  throw Error('Committed adventure save did not reach expected state');
}
async function openGame(reload=false) {
  if (reload) await page.reload({waitUntil:'domcontentloaded'});
  else await page.goto(base,{waitUntil:'domcontentloaded'});
  await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
    window.__THREE_DEVTOOLS__.journey.frames>0 && !document.querySelector('.world__loading'),null,120000);
  const session=await page.evaluate(()=>{
    const root=document.querySelector('.world'),{gl,gpu}=window.__THREE_DEVTOOLS__.journey;
    return {gpu,gl,tier:root.dataset.assetTier,mode:root.dataset.gameMode,playtest:root.dataset.playtest==='true',
      coarse:matchMedia('(pointer:coarse)').matches,clock:window.__worldPerf.clock,
      fieldSeedCalls:window.__journeySeedCalls()};
  });
  report.sessions.push(session);
  assert(session.mode==='adventure' && !session.playtest && ['oss','hd-only'].includes(session.tier),
    'Requires a production adventure build');
  assert.equal(session.coarse,touch,'Wrong input profile');
  assert(session.fieldSeedCalls>0,'World did not consume the field replay seed');
  assert(/^WebGL 2/.test(session.gl) && /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(session.gpu)
    && !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(session.gpu),'Hardware WebGL2 required');
  assert.equal(session.tier,report.sessions[0].tier);
  report.tier=session.tier;
}
async function flushGL() {
  await wait(()=>window.__THREE_DEVTOOLS__.journey.flush()===0,null,10000);
  const {errors,frames}=await page.evaluate(()=>{
    const state=window.__THREE_DEVTOOLS__.journey;
    return {errors:state.errors.splice(0),frames:state.frames};
  });
  report.sessions.at(-1).frames=frames;
  report.glErrors.push(...errors.map(e=>phase+' '+e));
}
async function stage(name,fn) {
  phase=name;
  const row={name,pass:false};
  report.stages.push(row);
  const start=Date.now(),index=issues.length;
  try {
    await fn(row);
    row.pass=issues.length===index;
  } catch(e) {
    row.error=e.message.slice(0,850);
    issues.push(name+' '+row.error);
    if (!page || page.isClosed()) throw e;
    row.at=await position().catch(()=>null);
    row.probe=await watched().catch(()=>null);
    row.ui=await page.evaluate(()=>Array.from(document.querySelectorAll(
      '.world__interact-prompt,.dialog__title,.treasure-result,.wild-meet-hud:not([hidden]),.wild-encounter__message'
    ),node=>node.textContent.trim().slice(0,90))).catch(()=>[]);
    // Recover for independent checks. Keep every failure in the final gate.
    // Escape on an unobstructed field OPENS the map. Only dismiss UI that
    // is actually present, otherwise later tests inherit a paused world.
    for(const selector of ['.dialog:visible .dialog__head button[aria-label="关闭"]',
      '.world__log:visible .rpg-close',dial+'[aria-expanded=true]']) {
      const close=el(selector).first();
      if (await close.isVisible()) {
        await (touch ? close.tap({timeout:2000}) : close.click({timeout:2000})).catch(()=>{});
        await frames().catch(()=>{});
      }
    }
  } finally {
    row.elapsedMs=Date.now()-start;
    console.log('field-journey',mode,name,row.pass?'PASS':'FAIL',row.error??issues.slice(index).join(' / '),row.elapsedMs+'ms');
  }
}
async function place(x,z,yaw=0,tilt=.12,zoom=6) {
  await page.evaluate(args=>window.__worldPlacePlayer(...args),[x,z,yaw,tilt,zoom]);
  await wait(([x,z])=>{
    const p=window.__worldPerf;
    return !p.gliding && !p.landing && Math.hypot(x-p.x,z-p.z)<.65;
  },[x,z],5000);
  await frames(5);
}
async function menu() {
  if (await el(dial).getAttribute('aria-expanded')!=='true') await hit(el(dial));
  await el(dial+'[aria-expanded=true]').waitFor();
}
async function focusAfter(label) {
  await frames(3);
  const focus=await page.evaluate(()=>{
    const world=document.querySelector('.world'),target=document.activeElement;
    return {inert:world.inert,tag:target?.tagName,control:target?.className,
      good:!world.inert && !!target && world.contains(target) && !target.closest('[inert],[hidden]') &&
        target.getClientRects().length>0 && getComputedStyle(target).visibility==='visible' &&
        target.matches('.world__canvas,button:not(:disabled),[tabindex="0"]')};
  });
  report.focus.push({phase,label,...focus});
  if (!focus.good) issues.push(phase+' '+label+' focus not returned to a live control');
}
async function clock(time) {
  await menu();
  const button=el('#world-weather-actions button[data-clock="'+time+'"]');
  await hit(button);
  await wait(t=>window.__worldPerf.clock===t &&
    document.querySelector('.world').dataset.clock===t &&
    document.querySelector('.world__travel-toggle').getAttribute('aria-expanded')==='false',time);
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  await focusAfter(time);
}
async function assertDialog(selector) {
  await el(selector).waitFor();
  await wait(selector=>{
    const dialog=document.querySelector(selector)?.closest('[role=dialog]');
    return document.querySelector('.world').inert && dialog?.contains(document.activeElement);
  },selector,4000);
}
async function closeDialog(selector,button) {
  // Adventure CSS suppresses the nested encounter header's duplicate leave
  // button. Use the active dialog's visible, accessible close control.
  const dialog=page.getByRole('dialog').filter({has:el(selector)});
  const close=button??dialog.locator('.dialog__head').getByRole('button',{name:'关闭',exact:true});
  await hit(close);
  await el(selector).waitFor({state:'hidden'});
  await focusAfter(selector);
}
async function atlas() {
  await menu();
  await hit(el('#world-travel-actions button').filter({hasText:'寻宝手记'}));
  await assertDialog(book);
  if (await el(book+' select').inputValue()!=='harbor') await el(book+' select').selectOption('harbor');
  assert.equal(await el(book+' select option').count(),7);
  assert.equal(await el(book+' nav button').count(),7);
}
async function initialAtlas(row) {
  await clock('day');
  const first=await saved(s=>s.weather==='clear');
  assert.deepEqual(first.treasure,{sites:{},flights:{},regions:{}});
  assert.equal(first.pets.length,0);
  await atlas();
  row.regions=await el(book+' select option').allTextContents();
  row.route=await el(book+' nav button').allTextContents();
  assert.match(await el(book+' header b').innerText(),/0\s*\/\s*7/);
  await hit(el(book+' nav button').filter({hasText:'图中的秘藏'}));
  assert.equal(await el('.treasure-scraps [data-found=false]').count(),3);
  assert.equal(await el('.treasure-entry .treasure-claim').count(),0);
  await hit(el(book+' nav button').filter({hasText:harbor[1].name}));
  await el('.treasure-map').waitFor();
  await closeDialog(book);
}
async function puzzle(row) {
  const tiles=el('.treasure-grid button');
  const bits=()=>tiles.evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-pressed')==='true'?'1':'0').join(''));
  assert.equal(await tiles.count(),9);
  let current=row.initialBoard=await bits();
  assert.notEqual(current,lit);
  row.moves=solve(current);
  await hit(tiles.nth(8));
  assert.equal(await bits(),toggle(current,8));
  await hit(el('.treasure-tools').getByRole('button',{name:'复原'}));
  assert.equal(await bits(),current);
  await hit(el('.treasure-tools').getByRole('button',{name:'提示一步'}));
  assert.equal(await tiles.nth(row.moves[0]).getAttribute('data-guided'),'true');
  for(const index of row.moves) {
    await hit(tiles.nth(index));
    current=toggle(current,index);
    assert.equal(await bits(),current,'Incorrect rune neighbours');
  }
  assert.equal(current,lit);
}
async function visitSite(site,row,paid=false) {
  const {id,name,key}=site;
  // Resolve the landmark in this build before moving. The tide chest was
  // moved off the station's approach. A checkout may target an older dist.
  await watch(id,'treasure');
  await wait(()=>!!window.__THREE_DEVTOOLS__.journey.active.site);
  const {x,z,yaw}=(await watched()).site;
  assert([x,z,yaw].every(Number.isFinite),'Invalid site transform for '+id);
  const reach=key==='chart'?2.55:2.7;
  await place(x+reach*Math.sin(yaw)+.85*Math.cos(yaw),z+reach*Math.cos(yaw)-.85*Math.sin(yaw),yaw);
  // Only count samples submitted from the actual interaction position.
  await watch(id,'treasure');
  const action=el(prompt).filter({hasText:name});
  await action.waitFor();
  row.geometry=await visibleSample();
  const hinged=!['glyph','view'].includes(key);
  if (hinged) assert(Math.abs(row.geometry.lid-(paid?-1.86:0))<1e-5 && Number.isFinite(row.geometry.lid),'Wrong initial lid');
  await hit(action);
  await assertDialog(book);
  assert.equal(await el('.treasure-heading strong').innerText(),name);
  if (paid) {
    assert.equal(await el('.treasure-heading span').innerText(),'已收录');
    assert.equal(await el('.treasure-claim').count(),0,'Duplicate reward available');
    await closeDialog(book);
    return;
  }
  if (key==='glyph') await puzzle(row);
  const before=await saved();
  await hit(el('.treasure-entry .treasure-claim'));
  await el('.treasure-result[data-ok=true]').waitFor();
  row.receipt=await el('.treasure-result').innerText();
  const after=await saved(s=>s.treasure.sites[id]===true);
  row.reward=checkReward(before,after,'sites',site);
  assert.equal(await el('.treasure-entry .treasure-claim').count(),0);
  assert.equal(await el('.treasure-heading span').innerText(),'已收录');
  row.fragments=harbor.slice(1,4).filter(s=>after.treasure.sites[s.id]).length;
  assert((await el(book+' footer strong').innerText()).includes(row.fragments+'/3'));
  await closeDialog(book,el('.treasure-action').getByRole('button',{name:'继续探索'}));
  if (hinged) {
    await wait(()=>Math.abs(window.__THREE_DEVTOOLS__.journey.active.lid+1.86)<1e-5);
    row.openAngle=(await watched()).lid;
  }
}

async function flightButton() {
  if (touch) await hit(el(ability));
  else await page.keyboard.press('e');
}
async function rings(row) {
  await place(lane.x,lane.z,lane.yaw,.12,8);
  await page.waitForTimeout(1300);
  const before=await saved();
  await flightButton();
  await wait(()=>window.__worldPerf.gliding);
  await wait(()=>window.__THREE_DEVTOOLS__.journey.passes.length>=3 || !window.__worldPerf.gliding,null,25000);
  row.events=await page.evaluate(()=>window.__THREE_DEVTOOLS__.journey.passes);
  checkRings(row.events);
  const after=await saved(s=>s.treasure.flights.harbor);
  row.reward=checkReward(before,after,'flights',lane);
  assert((await position()).gliding,'Unexpected forced landing after third ring');
}
async function altitude(row) {
  const dispatch=(type,touchPoints=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const controls=await page.evaluate(selectors=>selectors.map((selector,index)=>{
    const node=document.querySelector(selector),r=node?.getBoundingClientRect();
    if (!r) return {selector,missing:true};
    const x=r.left+r.width/2,y=r.top+r.height/2;
    return {selector,id:index+1,x,y,w:r.width,h:r.height,
      inside:r.left>=0 && r.top>=0 && r.right<=innerWidth+.3 && r.bottom<=innerHeight+.3,
      hit:node.contains(document.elementFromPoint(x,y))};
  }),['.world__climb','.world__dive',ability]);
  row.controls=controls;
  const point=({id,x,y})=>({id,x,y});
  if (touch) {
    for(const b of controls) assert(b.inside && b.hit && b.w>=44 && b.h>=44,'Inaccessible flight control '+b.selector);
    for(const [i,a] of controls.entries()) for(const b of controls.slice(i+1)) {
      assert(Math.abs(a.x-b.x)>=(a.w+b.w)/2-.1 || Math.abs(a.y-b.y)>=(a.h+b.h)/2-.1,
        'Overlapping flight controls');
    }
  }
  const held=async(index,key,body)=>{
    try {
      if (touch) await dispatch('touchStart',[point(controls[index])]);
      else await page.keyboard.down(key);
      await body();
    } finally {
      if (touch) await dispatch('touchCancel');
      else await page.keyboard.up(key);
    }
    await wait(()=>!window.__worldPerf.climbing && !window.__worldPerf.diving);
  };
  await held(0,'Space',async()=>{
    await wait(()=>window.__worldPerf.climbing && window.__worldPerf.flightPose?.phase==='climb');
    row.start=await position();
    if (touch) {
      await dispatch('touchStart',controls.slice(0,2).map(point));
      await frames();
      const second=await position();
      assert(second.climbing && !second.diving,'Second finger stole climb control');
    }
    await wait(y=>window.__worldPerf.y>y+5.5,row.start.y);
    row.peak=await position();
    assert(row.peak.stamina<row.start.stamina && row.peak.gliding);
  });
  await wait(()=>window.__worldPerf.gliding && window.__worldPerf.flightPose?.phase==='glide');
  row.released=await position();
  await held(1,'Control',async()=>{
    await wait(()=>window.__worldPerf.diving && window.__worldPerf.flightPose?.phase==='dive');
    await wait(y=>window.__worldPerf.y<y-3,row.peak.y);
    row.dive=await position();
    assert(row.dive.flightPose.dive>.3 && !row.dive.climbing);
  });
  row.afterCancel=await position();
  await flightButton();
  await wait(()=>window.__worldPerf.landing || !window.__worldPerf.gliding);
  const landing=await position();
  await wait(()=>!window.__worldPerf.gliding && !window.__worldPerf.landing);
  row.ground=await position();
  assert(Math.hypot(landing.x-row.ground.x,landing.z-row.ground.z)<.001,'Horizontal drift during landing');
  assert(!row.ground.diving && !row.ground.climbing);
  await el('.world__climb,.world__dive').first().waitFor({state:'hidden'});
  row.phases=await page.evaluate(()=>window.__THREE_DEVTOOLS__.journey.flightPhases);
}
async function finishAtlas(row) {
  await atlas();
  assert.match(await el(book+' header b').innerText(),/7\s*\/\s*7/);
  assert.equal(await el(book+' nav button span').filter({hasText:'✓'}).count(),7);
  const before=await saved();
  await hit(el(book+' footer .treasure-claim'));
  await el('.treasure-result[data-ok=true]').waitFor();
  const after=await saved(s=>s.treasure.regions.harbor);
  row.reward=checkReward(before,after,'regions',region);
  assert.match(await el(book+' footer strong').innerText(),/纪念礼已领取/);
  assert.equal(await el(book+' footer .treasure-claim').count(),0);
  await closeDialog(book);
}

const badgeFor=({spot})=>el(hud+'[data-spot="'+spot+'"]');
async function sighting(site) {
  const badge=badgeFor(site);
  await badge.waitFor();
  const {spot,species,shiny,title,level}=await badge.evaluate(node=>({
    ...node.dataset,title:node.querySelector('.wild-meet-hud__lock > span:first-child').innerText,
    level:Number(node.querySelector('.wild-meet-hud__level').innerText.replace('Lv.','')),
  }));
  assert.equal(spot,site.spot);
  assert(Object.hasOwn(visitors,species),'Unknown live visitor at '+spot);
  const name=visitors[species].name;
  assert(['true','false'].includes(shiny));
  assert.equal(title,(shiny==='true'?'✦ 异色 ':'')+name,'Name and visitor ID disagree');
  assert(Number.isInteger(level) && level>0);
  return {spot,species,name,level,shiny:shiny==='true'};
}
function sameIndividual(before,after,encounter=false) {
  const keys=['spot','species','name','level','shiny'];
  if(encounter) keys.push('ivLabel','ivTotal','sky');
  for(const key of keys) {
    assert.notEqual(before[key],undefined,'Missing '+key);
    assert.equal(after[key],before[key],'Visitor changed: '+key);
  }
}
async function weather(value) {
  await page.evaluate(v=>window.__worldSetWeather(v,true),value);
  await wait(v=>window.__worldPerf.weather===v && document.querySelector('.world').dataset.weather===v,value);
  await frames(5);
}
async function leaveSighting(site) {
  // Leave both streaming ranges. Returning immediately preserves the
  // individual, while releasing its mesh, aim and sneaking controls.
  await place(-256,117.25);
  await wait(()=>!window.__THREE_DEVTOOLS__.journey.active.present);
  assert(!await badgeFor(site).isVisible(),'Unloaded visitor still has a label');
}
async function sampleVisitor(site,hd=false) {
  await watch(site.spot,'wild');
  const individual=await sighting(site);
  // The existing depth probe counts a skinned draw only for the primary
  // mist-butterfly target. Verify the actual rolled species independently.
  if(hd) assert.equal(individual.species,replay.first);
  const geometry=await visibleSample(hd && report.tier==='hd-only');
  sameIndividual(individual,await sighting(site));
  return {...individual,geometry};
}
async function approach(site,hd=false) {
  await place(...(site.landing??[site.x+1.2,site.z+2.9]));
  const {x,z}=await position();
  const distance=Math.hypot(x-site.x,z-site.z);
  assert(distance<3.55,'Outside interaction radius '+site.spot+' at '+distance.toFixed(3)+' m');
  // Start the query after arrival so a frame left over from the prior
  // vantage point cannot satisfy the new visibility assertion.
  return {...await sampleVisitor(site,hd),distance};
}
async function observe(row) {
  row.spawn=await position();
  assert(row.spawn.clock==='day' && Math.hypot(row.spawn.x+65,row.spawn.z+18)<.65,'Unexpected start of replay');
  assert.equal(await el('.world').getAttribute('data-weather'),'sunset');
  await clock('dawn');
  await weather('clear');
  row.target=await approach(dawn,true);
  await meet(row.target,'白天');
  assert.equal(row.target.sky,'落日');
  assert.equal(row.target.level,2);
  assert.equal(row.target.ivTotal,222,'Wrong first meadow roll');
  await closeDialog(wild);
  const badge=badgeFor(dawn),lock=badge.locator('.wild-meet-hud__lock'),quiet=badge.locator('.wild-meet-hud__quiet');
  const other=badgeFor(sparrow);
  assert.equal(await lock.getAttribute('aria-pressed'),'false');
  await hit(lock);
  await badge.locator('.wild-meet-hud__aim').waitFor();
  assert.equal(await lock.getAttribute('aria-pressed'),'true');
  await hit(quiet);
  assert.equal(await quiet.getAttribute('aria-pressed'),'true');
  await badge.locator('.wild-meet-hud__note').waitFor();
  await hit(quiet);
  assert.equal(await quiet.getAttribute('aria-pressed'),'false');
  // Another individual is now close enough to interact. A distant locked
  // animal must not silently redirect its prompt to that neighbour.
  await place(-57,-30.9,Math.atan2(7,-2.9));
  await page.waitForTimeout(380);
  assert(await badge.isVisible() && !await other.isVisible());
  assert.equal(await lock.getAttribute('aria-pressed'),'true');
  assert(!await el(prompt).filter({hasText:/接近/}).isVisible(),'Another target stole wild interaction');
  await hit(lock);
  await el(prompt).filter({hasText:/接近/}).waitFor();
  row.unlockedPrompt=await el(prompt).innerText();
  assert(!row.unlockedPrompt.includes(row.target.name));
  assert(row.unlockedPrompt.includes(visitors[replay.second].name),'Wrong neighbouring visitor');
  row.neighbour=await approach(sparrow);
  assert.equal(row.neighbour.species,replay.second);
  // A fresh day/rain roll from this same seed yields a different species.
  // Keep the visitor in range throughout the switch and compare its IVs.
  await clock('day');
  sameIndividual(row.target,await approach(dawn,true));
  await hit(lock);
  await hit(quiet);
  await weather('rain');
  row.rain=await sampleVisitor(dawn,true);
  sameIndividual(row.target,row.rain);
  assert.equal(await lock.getAttribute('aria-pressed'),'true');
  assert.equal(await quiet.getAttribute('aria-pressed'),'true');
  await badge.locator('.wild-meet-hud__aim').waitFor();
  await meet(row.rain,'白天');
  sameIndividual(row.target,row.rain,true);
  await closeDialog(wild);
  await weather('clear');
  row.day=await sampleVisitor(dawn,true);
  sameIndividual(row.target,row.day);
  await meet(row.day,'白天');
  sameIndividual(row.target,row.day,true);
  await closeDialog(wild);
  await hit(lock);
  await hit(quiet);
  assert.equal(await lock.getAttribute('aria-pressed'),'true');
  assert.equal(await quiet.getAttribute('aria-pressed'),'true');
  await leaveSighting(dawn);
  await clock('dawn');
  // Visit an unstreamed low-rank spot to verify the new dawn roll as well
  // as the original daytime visitor still present on the return journey.
  row.morning=await approach(morning);
  await meet(row.morning,'黎明');
  assert.equal(row.morning.sky,'晨雾');
  await closeDialog(wild);
  row.returned=await approach(dawn,true);
  sameIndividual(row.target,row.returned);
  assert.equal(await lock.getAttribute('aria-pressed'),'false');
  assert.equal(await quiet.getAttribute('aria-pressed'),'false');
}
async function meet(target,timeLabel) {
  await hit(el(prompt).filter({hasText:target.name}));
  await assertDialog(wild);
  assert(!await el(hud).isVisible(),'Floating label remained interactive under dialog');
  assert((await el(wild+'__region').innerText()).includes(timeLabel),'Wrong encounter time');
  const label=await el(wild+'__foe-name').innerText();
  assert(label.includes(target.name),'Encounter changed species');
  assert.equal(Number(label.match(/Lv\.(\d+)/)?.[1]),target.level);
  assert.equal(await el('.wild-meet-panel').getAttribute('data-shiny')==='true',target.shiny);
  target.sky=await el('.wild-meet-panel__sky span').innerText();
  target.ivLabel=await el(wild+' .we-badge--iv').getAttribute('title');
  target.ivTotal=aptitudeBadge(target.ivLabel);
}
async function encounter(row) {
  const target=row.individual=await approach(dawn,true);
  await hit(badgeFor(dawn).locator('.wild-meet-hud__lock'));
  await meet(target,'白天');
  sameIndividual(report.stages.find(s=>s.name==='wild-lock').target,target,true);
  const before=await position();
  await page.keyboard.down('w');
  try {await page.waitForTimeout(320);} finally {await page.keyboard.up('w');}
  const after=await position();
  assert(Math.hypot(after.x-before.x,after.z-before.z)<.001,'World accepted movement under dialog');
  await closeDialog(wild);
  await badgeFor(dawn).waitFor();
  assert.equal(await badgeFor(dawn).locator('.wild-meet-hud__lock').getAttribute('aria-pressed'),'false');
}
async function capture(row) {
  // Let real throws resolve with the live clock. A fled animal retires for
  // 35 seconds. Move to another available individual instead of resetting it.
  const candidates=[[dawn,'白天'],[sparrow,'白天'],[{spot:'quay-field:chime-bud',x:-46,z:3},'白天'],
    [morning,'黎明'],[{spot:'north-orchard:dew-snail',x:-369,z:329},'黎明']];
  const before=await saved();
  row.attempts=[];
  for(const [site,time] of candidates) {
    const target=await approach(site,site===dawn);
    const attempt={target,throws:[]};
    row.attempts.push(attempt);
    await meet(target,time);
    if(site===dawn) sameIndividual(report.stages.find(s=>s.name==='wild-encounter').individual,target,true);
    for(let i=0;i<10;i++) {
      const throwButton=el(wild+'__actions').getByRole('button',{name:/^投掷|^徒手捕捉/});
      const item=await throwButton.innerText();
      await hit(throwButton);
      await wait(()=>['throw','wobble'].includes(document.querySelector('.wild-encounter')?.dataset.phase));
      await wait(()=>['caught','broken','fled'].includes(document.querySelector('.wild-encounter')?.dataset.phase));
      if (await el(wild).getAttribute('data-phase')==='broken') await page.waitForTimeout(690);
      const result=await el(wild).getAttribute('data-phase');
      attempt.throws.push({item,result});
      if (result==='broken') continue;
      assert(['caught','fled'].includes(result));
      await el(wild+'__message').waitFor();
      await closeDialog(wild,el(wild+'__actions').getByRole('button',{name:'关闭'}));
      await wait(()=>!window.__THREE_DEVTOOLS__.journey.active.present);
      assert(!await badgeFor(site).isVisible(),'Retired encounter still available');
      await el(prompt).filter({hasText:target.name}).waitFor({state:'hidden'});
      await focusAfter('retired '+site.spot);
      if (result==='caught') {
        const after=await saved(s=>s.pets.length>before.pets.length);
        row.pet=checkCaught(before,after,target);
        const spent=Object.entries(before.inventory).filter(([id,n])=>(after.inventory[id]??0)!==n);
        assert.equal(spent.length,item==='徒手捕捉'?0:1,'Unexpected capture inventory change');
        if (spent.length) {
          const [id,n]=spent[0];
          assert.equal(n-(after.inventory[id]??0),1);
          row.spent=id;
        }
        return;
      }
      break;
    }
    if (await el(wild).isVisible()) await closeDialog(wild);
  }
  throw Error('No successful capture after all natural encounters');
}

async function daylight(row) {
  await clock('dusk');
  row.dusk=await approach(dusk);
  await el(prompt).filter({hasText:row.dusk.name}).waitFor();
  row.levelGate=await el(prompt).innerText();
  assert.match(row.levelGate,/Lv\.10/,'High-level animal did not retain its gate');
  await hit(el(prompt));
  await frames(5);
  assert(!await el(wild).isVisible(),'Level gate bypassed');
  await clock('night');
  row.afterDark=await sampleVisitor(dusk);
  sameIndividual(row.dusk,row.afterDark);
  await el(prompt).filter({hasText:row.dusk.name}).waitFor();
  assert.equal(await el(prompt).innerText(),row.levelGate);
  await leaveSighting(dusk);
  row.night=await approach(night);
  await meet(row.night,'夜晚');
  await closeDialog(wild);
  await place(-65,-18,1.51,-.15,9.7);
  await clock('day');
}
async function citizen(row) {
  await clock('night');
  await place(-256,117.25,0);
  const button=el(prompt).filter({hasText:'栀子'});
  await button.waitFor();
  assert((await button.innerText()).includes('交谈'));
  await hit(button);
  await el('.world__citizen').waitFor();
  row.name=await el('.world__citizen strong').innerText();
  row.dialogue=await el('.world__citizen span').first().innerText();
  assert(row.name.includes('栀子') && row.dialogue.length>8);
  await hit(el(prompt).filter({hasText:'道别'}));
  await el('.world__citizen').waitFor({state:'hidden'});
  await button.filter({hasText:'交谈'}).waitFor();
}
async function salute(row) {
  await clock('night');
  await place(747,-61,0,.12,8);
  await page.evaluate(()=>window.__worldFrameCamera([747,154,128],[747,171,-202]));
  await watch(fireworks,'salute');
  await visibleSample();
  await wait(()=>{
    const j=window.__THREE_DEVTOOLS__.journey.active;
    return j.ticks.length>=2 && window.__worldPerf.moonlight>0;
  });
  row.night=await watched();
  assert.equal(row.night.energy,1);
  assert(row.night.vertices>0 && row.night.ticks.every(t=>t>=0 && t<10.5));
  row.moonlight=(await position()).moonlight;
  await clock('day');
  await watch(fireworks,'salute');
  await wait(()=>window.__THREE_DEVTOOLS__.journey.active.frames>=6);
  row.day=await watched();
  assert(!row.day.visible && !row.day.visibleFrames && !row.day.draws && !row.day.passed,'Daylight fireworks');
}
async function reload(row) {
  await place(-87,10,Math.PI/2);
  await clock('night');
  const before=await saved(s=>s.weather==='night');
  await flushGL();
  await openGame(true);
  assert.equal(report.sessions.at(-1).clock,'night','Clock did not survive reload');
  const after=await saved();
  checkReload(before,after);
  row.revisions=[before.revision,after.revision];
  row.treasure=after.treasure;
  row.pets=after.pets;
  assert(after.pets.length===1 && after.treasure.regions.harbor,'Incomplete journey after reload');
  await atlas();
  assert.match(await el(book+' header b').innerText(),/7\s*\/\s*7/);
  assert.match(await el(book+' footer strong').innerText(),/纪念礼已领取/);
  assert.equal(await el(book+' nav button span').filter({hasText:'✓'}).count(),7);
  assert.equal(await el(book+' footer .treasure-claim').count(),0);
  await closeDialog(book);
  await visitSite(harbor[1],row,true);
  checkReload(after,await saved());
}
async function run() {
  await access(join(dist,'index.html'));
  server=await preview({configFile:false,build:{outDir:dist},preview:{host:'127.0.0.1',port:0,strictPort:true}});
  base='http://127.0.0.1:'+server.httpServer.address().port+'/';
  browser=await chromium.launch({channel:'chrome'});
  page=await browser.newPage({viewport,screen:viewport,isMobile:touch,hasTouch:touch,deviceScaleFactor:touch?3:1,
    reducedMotion:'no-preference'});
  if (touch) cdp=await page.context().newCDPSession(page);
  page.setDefaultTimeout(11000);
  page.on('pageerror',e=>report.errors.push(phase+' '+e.message.slice(0,350)));
  page.on('console',e=>{
    if(e.type()==='error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(e.text()))
      report.errors.push(phase+' '+e.text().slice(0,350));
  });
  page.on('response',r=>{
    if (r.url().startsWith(base) && r.status()>=400) report.errors.push(phase+' HTTP '+r.status()+' '+r.request().resourceType());
  });
  await page.addInitScript(seed=>{
    let calls=0;
    window.__worldFieldSeed=()=>{calls++;return seed;};
    window.__journeySeedCalls=()=>calls;
  },replay.seed);
  await page.addInitScript(installJourneyProbe);
  await openGame();
  await stage('atlas',initialAtlas);
  // Verify the first streamed individuals before later trips can expire
  // them or increase the traveller rank.
  await stage('wild-lock',observe);
  await stage('wild-encounter',encounter);
  await stage('capture',capture);
  await stage('dusk-night',daylight);
  for(const site of harbor) await stage(site.id,row=>visitSite(site,row));
  await stage('rings',rings);
  await stage('air-input',altitude);
  await stage('region',finishAtlas);
  await stage('citizen',citizen);
  await stage('salute',salute);
  await stage('reload',reload);
  await flushGL();
}
await mkdir(dirname(output),{recursive:true});
try {
  await run();
} catch(error) {
  issues.push(phase+' '+error.message.slice(0,900));
  if (page && !page.isClosed() && report.sessions.length) await flushGL().catch(()=>{});
} finally {
  try { await browser?.close(); }
  finally { await server?.close(); }
  if (report.errors.length) issues.push('Browser errors '+report.errors.length);
  if (report.glErrors.length) issues.push('WebGL errors '+report.glErrors.length);
  if (report.stages.length!==17 || report.sessions.length!==2) issues.push('Incomplete journey');
  report.gate.pass=!issues.length && report.stages.every(s=>s.pass);
  report.finished=new Date().toISOString();
  await writeFile(output,JSON.stringify(report,null,2)+'\n');
  console.log('field-journey',mode,report.gate.pass?'PASS':'FAIL',report.stages.filter(s=>s.pass).length,
    'of',report.stages.length,issues,report.errors.slice(0,4),report.glErrors.slice(0,4));
  if (!report.gate.pass) process.exitCode=1;
}
