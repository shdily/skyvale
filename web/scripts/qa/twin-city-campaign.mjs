// Exercise the production adventure through its own controls. No page-side
// imports, debug warps, clock overrides or calls to the game's reducers.
// node scripts/qa/twin-city-campaign.mjs URL OUT_DIR [--state STORAGE_STATE.json]
// An optional Playwright storage state must have both gates, a catch and
// two sightings, with an empty city ledger and no previous trainer wins.
// node --single-threaded scripts/qa/twin-city-campaign.mjs --self-test
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const routes={
  courier:[[-230,124],[-246,124],[-270,124],[-297,124],[-330,124],[-355,124],[-372,124],[-372,112]],
  falcon:[[661,-163],[683,-163],[683,-133],[683,-96],[683,-77],[714,-77],[780,-77],[844,-77]],
};
const stops=[
  ['orchard','蜜梨果园','提起果篮','栖风牧原','栖风牧原','park'],
  ['oven','烘焙巷','开始烘焙','道具商店','商店'],
  ['nursery','琉芽温室','送一份梨酥','灵脉共育','巡野营地','nest'],
  ['guild','远帆商会','提交观察手记','灵契博物志','灵契博物志'],
  ['courier','归帆驿站','接下邮袋','出战编队','巡野营地','team'],
  ['loom','溪桥染坊','接通染渠','形态进化','进化工坊'],
  ['outpost','南门驿站','递交信和彩缎','冒险委托','任务看板'],
  ['garden','琉璃花苑','请伙伴吃梨酥','陪伴伙伴','互动','interact'],
  ['academy','潮汐书院','点亮星图','技能搭配','技能','skills'],
  ['falcon','飞羽台','开始巡游','灵能研习','灵能研习','training'],
  ['arena','曦光练武场','验证战绩','旅人切磋','旅人切磋'],
  ['sanctum','星辉圣堂','点亮星羽环','查看徽章','徽章','badge'],
].map(([job,place,action,service,heading,tab],index)=>({
  job,place,action,service,heading,tab,city:index<6?'归帆集':'云冠王城',
}));
const jobById=Object.fromEntries(stops.map(s=>[s.job,s]));
const once=['guild','nursery','outpost','garden','arena','sanctum'];
const stock=['pears','tarts','ribbons','tickets'];
const goods={
  orchard:[5,0,0], oven:[-2,3,0], nursery:[0,-1,0], loom:[0,0,2],
  outpost:[0,0,-1], garden:[0,-1,0],
};
function expected(ids){
  return ids.reduce((levels,id)=>{
    const delta=goods[id]??[0,0,0];
    return levels.map((v,i)=>v+(i<3?delta[i]:id==='sanctum'?8:3));
  },[0,0,0,0]);
}

const directions=[
  ['ArrowUp'],['ArrowUp','ArrowRight'],['ArrowRight'],['ArrowRight','ArrowDown'],
  ['ArrowDown'],['ArrowDown','ArrowLeft'],['ArrowLeft'],['ArrowLeft','ArrowUp'],
];
// Only inspect the read-only compass telemetry. Every step in both timed
// courses uses browser keydown / keyup, including the two right-angle turns.
function steer({x,z,heading},[tx,tz]){
  const dx=tx-x,dz=tz-z,s=Math.sin(heading),c=Math.cos(heading);
  const right=dx*c-dz*s,forward=-dx*s-dz*c;
  return directions[(Math.round(Math.atan2(right,forward)*4/Math.PI)+8)%8];
}

function fruitColumn(label){
  const match=/^(蜜梨|松果)落在第 (\d) 列$/.exec(label);
  assert.ok(match,'unrecognized drop '+label);
  const lane=Number(match[2])-1;
  return match[1]==='蜜梨'?lane:(lane+1)%4;
}

function validSave(game,ids){
  assert.ok(game&&game.litRuins&&game.legacyLearningPath!==true,'adventure save expected');
  assert.ok(!game.legacyGateAccess,'legacy route bypass');
  const b=game.townLife;
  assert.ok(b?.sightings?.length>=2,'needs two field observations');
  assert.ok(Object.values(game.petDex?.entries??{}).some(v=>v.caught),'needs a recorded catch');
  assert.deepEqual(Object.keys(b.seals??{}).sort(),ids.slice().sort(),'unexpected stamp');
  assert.deepEqual(Object.keys(b.paid??{}).sort(),ids.slice().sort(),'receipt mismatch');
  for(const id of ids){
    assert.equal(b.seals[id],true);
    assert.match(b.paid[id],/^\d{4}-\d{2}-\d{2}$/);
  }
  assert.deepEqual(stock.map(k=>b[k]??0),expected(ids),'supply ledger');
  if(ids.includes('orchard'))assert.equal(b.best.orchard,10);
  if(ids.includes('oven'))assert.equal(b.best.oven,9);
  if(ids.includes('academy'))assert.equal(b.best.academy,3);
  if(ids.includes('loom'))assert.ok(b.best.loom>0);
  for(const id of ['falcon','courier'])if(ids.includes(id)){
    assert.ok(b.best[id]>0&&b.best[id]<(id==='falcon'?100000:65000));
  }
  return b;
}

function aim([ax,az],[bx,bz],{x,z}){
  // Correct lateral drift through narrow gates without cutting the corners.
  const dx=bx-ax,dz=bz-az,d=Math.hypot(dx,dz);
  const progress=((x-ax)*dx+(z-az)*dz)/(d*d);
  const t=Math.min(1,Math.max(0,progress)+1.65/d);
  return [ax+t*dx,az+t*dz];
}

// Adventure prerequisites only. The first visit goes through the app's
// legacy-storage migration. All seals, trainer victories, run times and
// ticket balances must come from this browser session's actions.
function startingAdventure(){
  const litRuins={};
  for(const [act,count] of [[1,5],[2,7]])for(let j=1;j<=count;j++)litRuins[act+'.'+j]=true;
  return {
    xp:5200,cores:42,litRuins,legacyLearningPath:false,legacyGateAccess:0,
    talkedNpcs:{'npc-turing':true},defeatedEnemies:{},
    sanctuaries:{'dawn-cavern':{cleared:true},'mirror-illusion':{cleared:true}},
    companions:{tide:3,foundation:3,shale:3,kite:3},activeCompanion:'tide',
    townLife:{seals:{},paid:{},best:{},sightings:['mist-fox','fluff-sparrow'],
      pears:0,tarts:0,ribbons:0,tickets:0},
    petDex:{version:1,entries:{'mist-fox':{seen:true,caught:true,seenAt:1000,caughtAt:2000,
      sightings:1,captures:1,bestIvTotal:64,maxLevel:3}},claimed:[]},
  };
}

async function selfTest(){
  assert.equal(stops.length,12);
  assert.equal(Object.keys(jobById).length,12);
  assert.equal(new Set(stops.map(s=>s.service)).size,12);
  const guide=await readFile(new URL('../../src/world/graph/cityGuide.ts',import.meta.url),'utf8');
  for(const {job,place,action,service} of stops){
    for(const name of [place,action,service])assert.ok(guide.includes("'"+name+"'"),job+' missing '+name);
  }
  const courses=guide.slice(guide.indexOf('export const COURSES:')).replace(/\s+/g,'');
  for(const [job,legs] of Object.entries(routes)){
    assert.ok(courses.includes(job+':'+JSON.stringify(legs)),job+' gate coordinates changed');
  }
  const ids=stops.map(s=>s.job);
  assert.deepEqual(expected(ids),[3,1,1,41]);
  assert.deepEqual(expected(ids.slice(0,6)),[3,2,2,18]);
  for(let i=0;i<=ids.length;i++)assert.ok(expected(ids.slice(0,i)).every(n=>n>=0));
  validSave(startingAdventure(),[]);
  assert.throws(()=>validSave(startingAdventure(),['guild']));
  for(let i=1;i<=4;i++){
    assert.equal(fruitColumn('蜜梨落在第 '+i+' 列'),i-1);
    assert.notEqual(fruitColumn('松果落在第 '+i+' 列'),i-1);
  }
  const timings={};
  // Pure navigation sanity test. The browser run separately requires
  // the real gold-ring counter, acceptance message and committed score.
  for(const [job,legs] of Object.entries(routes)){
    assert.equal(legs.length,8);
    const start=job==='falcon'?[652,-166]:[-229,114.5];
    const heading=Math.atan2(start[0]-legs[0][0],start[1]-legs[0][1]);
    const pos={x:start[0],z:start[1],heading};
    let ticks=0;
    for(let gate=0;gate<legs.length;gate++){
      const target=legs[gate];
      while(Math.hypot(pos.x-target[0],pos.z-target[1])>.96){
        const keys=steer(pos,aim(legs[gate-1]??start,target,pos));
        const x=Number(keys.includes('ArrowRight'))-Number(keys.includes('ArrowLeft'));
        const z=Number(keys.includes('ArrowUp'))-Number(keys.includes('ArrowDown'));
        const stride=.54/Math.hypot(x,z);
        pos.x+=stride*(x*Math.cos(heading)-z*Math.sin(heading));
        pos.z+=stride*(-x*Math.sin(heading)-z*Math.cos(heading));
        assert.ok(++ticks<1000,'stuck on '+job+' '+gate);
      }
    }
    assert.ok(ticks<(job==='falcon'?1000:650));
    timings[job]=ticks/10;
  }
  console.log({selfTest:true,stops:ids.length,services:12,courseGates:16,timings});
}

async function browserTest(args){
  const [base,dir,flag,state]=args;
  assert.ok(base&&dir&&(!flag||(flag==='--state'&&state))&&args.length<=4,
    'node scripts/qa/twin-city-campaign.mjs URL OUT_DIR [--state STORAGE_STATE.json]');
  const url=new URL(base);
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
  assert.ok(['http:','https:'].includes(url.protocol));
  url.search=''; // production's default route, with no playtest or study flags
  url.hash='/world';
  await mkdir(dir,{recursive:true});
  const report={passed:false,source:state?'external-storage-state':'adventure-migration',
    seals:[],handoffs:[],runs:{},reloads:[],exclusive:[],stock:[],errors:[]};
  const {chromium}=await import('playwright');
  let browser,context,page;
  const out=resolve(dir,'twin-city-campaign.json');
  const log=async()=>writeFile(out,JSON.stringify(report,null,2)+'\n');
  const button=(root,name)=>root.getByRole('button',{name,exact:true});
  const dialog=()=>page.getByRole('dialog');
  const panel=()=>page.locator('.city-tale');
  const receipt=()=>panel().locator('.city-receipt');
  const book=()=>page.locator('.town-book');
  const clickAction=()=>panel().locator('.city-action').click();
  const map=()=>page.locator('#travel-log');
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));

  // Only read the committed primary. A HUD rerender or a legacy localStorage
  // record alone cannot establish that a transaction survived the visit.
  async function committed(count=report.seals.length,trainer=false,afterExchange=false){
    const result=await page.waitForFunction(async ({count,trainer,afterExchange})=>{
      if(!(await indexedDB.databases()).some(db=>db.name==='echo-isles'))return false;
      const db=await new Promise((resolve,reject)=>{
        const req=indexedDB.open('echo-isles');
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
      try {
        if(!db.objectStoreNames.contains('saveSlots'))return false;
        const slot=await new Promise((resolve,reject)=>{
          const tx=db.transaction('saveSlots','readonly');
          const req=tx.objectStore('saveSlots').get('main');
          req.onsuccess=()=>resolve(req.result);
          req.onerror=()=>reject(req.error);
        });
        const e=slot?.envelope,game=e?.payload?.game;
        if(!e?.checksum||!game||Object.keys(game.townLife?.seals??{}).length<count)return false;
        if(trainer&&!game.defeatedEnemies?.['wanderer-start'])return false;
        if(afterExchange&&game.townLife?.tickets!==40)return false;
        return game;
      } finally {db.close();}
    },{count,trainer,afterExchange},{polling:160,timeout:20000});
    try{return await result.jsonValue();}finally{await result.dispose();}
  }
  async function boot(storageState){
    context=await browser.newContext({viewport:{width:1600,height:900},
      reducedMotion:'reduce',locale:'zh-CN',storageState});
    page=await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror',error=>report.errors.push(error.message.slice(0,480)));
    page.on('console',m=>{
      if(/CONTEXT_LOST_WEBGL|GL_OUT_OF_MEMORY|GL_INVALID_OPERATION/i.test(m.text()))
        report.errors.push(m.text().slice(0,240));
    });
    await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:120000});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0
      &&document.querySelector('.world__canvas canvas')&&!document.querySelector('.world__loading'),
      null,{timeout:150000});
    await page.locator('.world[data-game-mode="adventure"][data-phase="cruising"]:not([data-playtest])').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('playtest'),null);
    assert.deepEqual(await page.evaluate(()=>[window.__worldPerf.gate1,window.__worldPerf.gate2]),[true,true],
      'Use a default adventure save with both gates unlocked');
    assert.equal(await dialog().count(),0,'unexpected entry overlay');
  }
  async function reloadAt(count){
    // Cold load into another isolated profile. Deliberately omit localStorage
    // and sessionStorage. Only the game's own IndexedDB slots survive.
    const before=await committed(count);
    validSave(before,report.seals);
    const snapshot=await context.storageState({indexedDB:true});
    const origin=snapshot.origins.find(o=>o.origin===url.origin);
    const index=origin?.indexedDB?.find(db=>db.name==='echo-isles');
    assert.ok(index?.stores?.some(s=>s.name==='saveSlots'&&s.records.length>0));
    await context.close();
    await boot({cookies:[],origins:[{origin:url.origin,localStorage:[],indexedDB:[index]}]});
    const after=await committed(count);
    validSave(after,report.seals);
    for(const key of ['seals','best','paid',...stock])assert.deepEqual(after.townLife[key],before.townLife[key]);
    if(count===12)assert.equal(after.defeatedEnemies['wanderer-start'],true);
    report.reloads.push(count);
  }

  async function only(label,view,probeKey=false){
    await view.waitFor({state:'visible'});
    if(probeKey)await page.keyboard.press('m');
    await settle();
    assert.equal(await dialog().count(),1,label+' competing dialog');
    assert.equal(await map().count(),0,label+' map leaked through dialog');
    assert.equal(await page.locator('.city-run:visible').count(),0,label+' delivery overlay');
    assert.ok(await view.isVisible(),label+' lost focus');
    report.exclusive.push(label);
  }
  async function closeDialogs(){
    for(let i=0;i<3&&await dialog().count();i++){
      await dialog().locator('.dialog__head').getByRole('button',{name:'关闭',exact:true}).click();
      await settle();
    }
    assert.equal(await dialog().count(),0,'dialog did not dismiss');
    assert.equal(await map().count(),0);
  }
  async function openMap(){
    await page.locator('.chart-shortcut').click();
    await map().waitFor();
    assert.equal(await dialog().count(),0);
    assert.equal(await page.locator('.city-run:visible,.trn--battle:visible,.treasure-book:visible').count(),0);
  }
  async function toBook(){
    await openMap();
    await button(map(),'城镇手册').click();
    await only('map → town',book());
  }
  async function showTreasure(){
    const journal=button(page.locator('#world-travel-actions'),'寻宝手记');
    if(!await journal.isVisible())await page.locator('.world__travel-toggle').click();
    await journal.click();
    await only('treasure blocks map',page.locator('.treasure-book'),true);
    assert.equal(await page.locator('.trn:visible,.town-book:visible').count(),0);
    await closeDialogs();
    await openMap();
    await button(map(),'关闭旅图').click();
    await map().waitFor({state:'detached'});
    report.exclusive.push('treasure → map → world');
  }
  async function choose(stop){
    await button(book().locator('nav'),stop.city).click();
    await button(book().locator('.city-map'),stop.place).click();
    await book().locator('.city-tale[data-job="'+stop.job+'"]').waitFor();
  }
  async function visit(stop){
    if(!await book().isVisible())await toBook();
    await choose(stop);
    const travel=button(panel(),'前往'+stop.place);
    if(await travel.isVisible()){
      const name=(await panel().locator('.city-host small span').innerText()).trim();
      await travel.click();
      await book().waitFor({state:'detached'});
      const prompt=page.locator('.world__interact-prompt').filter({hasText:name});
      await prompt.waitFor({timeout:40000});
      await prompt.click();
    }
    await only(stop.job+' host',page.locator('.city-tale[data-job="'+stop.job+'"]'));
    await button(panel(),stop.service).waitFor();
  }
  async function checkBook(ids){
    const progress=page.locator('.city-progress b');
    await page.waitForFunction(n=>document.querySelector('.city-progress b')?.textContent.trim()===n+' / 12',ids.length);
    assert.equal((await progress.innerText()).trim(),ids.length+' / 12');
    assert.deepEqual((await page.locator('.city-stock b').allTextContents()).map(Number),expected(ids));
  }

async function battle(){
    const trainer=page.locator('.trn-card').filter({hasText:'拾种人·禾安'});
    await button(trainer,'发起挑战').click();
    await only('battle blocks map',page.locator('.trn--battle'),true);
    const outcome=page.locator('.trn__outcome');
    const turns=[];
    for(let n=0;n<24;n++){
      await page.waitForFunction(()=>document.querySelector('.trn__outcome,.trn__moves button:enabled'));
      if(await outcome.isVisible())break;
      const enabled=await page.locator('.trn__moves button:enabled').evaluateAll(list=>list.map(el=>el.dataset.skill));
      const action=['resonance','signature','pulse'].find(k=>enabled.includes(k));
      assert.ok(action,'no available skill');
      const turn=await dialog().locator('.dialog__eyebrow').innerText();
      await page.locator('.trn__moves [data-skill="'+action+'"]').click();
      turns.push(action);
      await page.waitForFunction(before=>document.querySelector('.trn__outcome')
        ||document.querySelector('.trn--battle')?.closest('.dialog')?.querySelector('.dialog__eyebrow')?.innerText!==before,
        turn);
      assert.equal(await page.locator('#travel-log,.treasure-book:visible,.town-book:visible').count(),0);
    }
    assert.equal(await outcome.getAttribute('data-outcome'),'won');
    await outcome.locator('.trn__first').waitFor();
    assert.ok(turns.length>0);
    assert.ok((await committed(report.seals.length,true)).defeatedEnemies['wanderer-start']);
    report.battle={trainer:'wanderer-start',turns};
    await button(outcome,'返回世界').click();
    await dialog().waitFor({state:'detached'});
  }

  async function service(stop){
    await button(panel(),stop.service).click();
    // The dialog itself can be replaced or keep its shell mounted.
    await only(stop.job+' → '+stop.service,
      page.getByRole('dialog',{name:stop.heading,exact:true}),true);
    assert.equal((await dialog().locator('.dialog__title').innerText()).trim(),stop.heading);
    assert.equal(await book().count(),0);
    if(['nest','team'].includes(stop.tab)){
      const selected=page.locator('.field-camp nav button[aria-pressed="true"]');
      assert.ok((await selected.innerText()).includes(stop.service));
    }else if(stop.tab){
      await page.locator('.pc[data-page="'+stop.tab+'"]').waitFor();
    }
    if(stop.job==='arena')await battle();
    else await closeDialogs();
    report.handoffs.push({job:stop.job,service:stop.service,opened:stop.heading});
    await visit(stop);
  }

  async function orchard(){
    await button(book(),'开始采摘').click();
    let cones=0;
    for(let i=0;i<12;i++){
      await book().locator('.town-play header').getByText(i+' / 12',{exact:true}).waitFor();
      const label=await book().locator('.orchard svg[aria-label]').getAttribute('aria-label');
      const lane=fruitColumn(label),cone=label.startsWith('松果');
      if(cone)cones++;
      await book().locator('.orchard button').nth(lane).click();
      assert.equal(await book().locator('.orchard button').nth(lane).getAttribute('aria-pressed'),'true');
      await button(book(),cone?'放下松果':'放下蜜梨').click();
    }
    assert.equal(cones,2);
  }
  async function oven(){
    for(let i=1;i<=3;i++){
      await book().locator('.town-play header strong').filter({hasText:i+' / 3'}).waitFor();
      const slider=book().getByRole('slider');
      const hint=await book().locator('label').filter({has:page.locator('input[type=range]')}).innerText();
      const match=/目标\s*(\d+)%/.exec(hint);
      assert.ok(match,'missing oven target '+hint);
      const target=Number(match[1]);
      await slider.press('Home');
      for(let j=0;j<Math.floor(target/10);j++)await slider.press('PageUp');
      for(let j=0;j<target%10;j++)await slider.press('ArrowRight');
      assert.equal(await slider.inputValue(),String(target));
      await book().locator('.town-play .city-action').click();
    }
  }
  async function loom(){
    await button(book(),'提示下一格').click();
    for(let i=0;i<36;i++){
      if(await receipt().isVisible())break;
      const next=book().locator('.loom button.suggest');
      const label=await next.getAttribute('aria-label');
      assert.match(label,/第\d+格 [北东南西]{2}/);
      await next.click();
      await page.waitForFunction(before=>document.querySelector('.city-tale .city-receipt')
        ||document.querySelector('.loom button.suggest')?.getAttribute('aria-label')!==before,label);
    }
    await receipt().waitFor();
  }
  async function academy(){
    for(let round=0;round<3;round++){
      const count=round+3,stars=[];
      await book().locator('.town-play header strong').filter({hasText:'第 '+(round+1)+' / 3 轮'}).waitFor();
      for(let i=1;i<=count;i++){
        // Follow the visible demo one star at a time. No random seed or
        // React internals are needed, even when the same star opens a round.
        const label=await page.waitForFunction(number=>{
          const text=document.querySelector('.town-play header b')?.textContent;
          if(!text?.startsWith('第 '+number+' 颗'))return false;
          return document.querySelector('.academy-sky button[data-lit=true]')?.getAttribute('aria-label');
        },i,{polling:60,timeout:5000});
        stars.push(await label.jsonValue());
        await label.dispose();
      }
      assert.equal(new Set(stars).size,count);
      await book().locator('.academy-sky button:enabled').first().waitFor();
      for(const name of stars)await button(book(),name).click();
    }
  }

  async function run(job){
    const gates=routes[job],seen=new Set();
    const hud=page.locator('.city-run');
    await hud.waitFor();
    await settle();
    assert.match(await hud.innerText(),/金环 0 \/ 8/);
    const sample=()=>page.evaluate(()=>{
      const {x,z,heading}=window.__worldPerf;
      const text=document.querySelector('.city-run span')?.textContent??'';
      return {x,z,heading,next:Number(/金环 (\d+) \/ 8/.exec(text)?.[1]??-1)};
    });
    const origin=await sample();
    const start=Date.now(),held=new Set();
    async function keys(active){
      for(const key of held)if(!active.includes(key)){await page.keyboard.up(key);held.delete(key);}
      for(const key of active)if(!held.has(key)){await page.keyboard.down(key);held.add(key);}
    }
    let gate=0;
    try{
      while(Date.now()-start<240000){
        const feet=await sample();
        if(feet.next===-1)break;
        assert.ok(Number.isFinite(feet.heading)&&Number.isFinite(feet.x)&&Number.isFinite(feet.z));
        seen.add(feet.next);
        // The HUD advances 2.45 m before the centre. Keep the old bearing
        // long enough to clear the inside corner at the castle arch.
        const [tx,tz]=gates[gate];
        if(feet.next>gate&&Math.hypot(feet.x-tx,feet.z-tz)<=.96)gate++;
        const last=gates[gate-1]??[origin.x,origin.z];
        await keys(steer(feet,aim(last,gates[gate],feet)));
        await page.waitForTimeout(48);
      }
    } finally {await keys([]);}
    assert.deepEqual([...seen],[0,1,2,3,4,5,6,7],job+' missing ring');
    await receipt().waitFor();
    assert.match(await receipt().innerText(),/用时 [\d.]+ 秒。获得新印章/);
    report.runs[job]={hud:[...seen],closedByReceipt:true};
  }

const games={orchard,oven,loom,academy};
  async function claim(stop){
    const {job,action}=stop;
    await visit(stop);
    if(job==='arena'){
      assert.ok(await panel().locator('.city-action').isDisabled(),'trainer prerequisite was bypassed');
      assert.match(await panel().locator('.city-need').innerText(),/获胜/);
    }
    await service(stop);
    await checkBook(report.seals);
    await button(panel(),action).click();
    if(games[job])await games[job]();
    else if(routes[job])await run(job);
    await receipt().waitFor();
    const title=await receipt().innerText();
    assert.match(title,job==='sanctum'?/十二枚印章齐了.*星羽环已点亮/:/获得新印章/);
    assert.ok(title.includes('集市券 ×'+(job==='sanctum'?8:3)));
    await panel().getByText('已盖章',{exact:true}).waitFor();
    const ids=[...report.seals,job];
    await checkBook(ids);
    const game=await committed(ids.length);
    const saved=validSave(game,ids);
    if(routes[job])report.runs[job].milliseconds=saved.best[job];
    if(once.includes(job))assert.equal(await button(panel(),action).count(),0,'duplicate hand-in '+job);
    if(job==='orchard'){
      await button(panel(),'再练一次').click();
      await orchard();
      await receipt().waitFor();
      assert.match(await receipt().innerText(),/今天的报酬已领取/);
      await checkBook(ids);
    }
    report.seals=ids;
    report.stock.push({job,levels:stock.map(k=>saved[k])});
    console.log('stamp',ids.length,job,expected(ids));
    await log();
  }

  async function finale(){
    await visit(jobById.sanctum);
    await checkBook(report.seals);
    assert.match(await page.locator('.city-progress').innerText(),/星羽环已点亮/);
    assert.equal(await button(panel(),'点亮星羽环').count(),0);
    for(const city of ['归帆集','云冠王城']){
      await button(book().locator('nav'),city).click();
      assert.equal(await book().locator('.city-seals button[data-done="true"]').count(),6);
    }
    const before=await committed();
    await button(book().locator('nav'),'换物').click();
    const exchange=book().locator('.festival-stalls button').first();
    assert.match(await exchange.getAttribute('aria-label'),/需要1张集市券/);
    await exchange.click();
    await book().locator('.city-receipt').filter({hasText:'已换取'}).waitFor();
    const after=await committed(12,true,true);
    assert.equal(after.inventory['bell-resonance'],(before.inventory['bell-resonance']??0)+1);
    assert.deepEqual(after.townLife.paid,before.townLife.paid);
    report.exchange={cost:1,remaining:after.townLife.tickets};
    await closeDialogs();
  }

  try {
    browser=await chromium.launch({channel:'chrome'});
    await boot(state??{cookies:[],origins:[{origin:url.origin,localStorage:[
      {name:'mtlab.game.v1',value:JSON.stringify(startingAdventure())},
    ]}]});
    const initial=await committed();
    validSave(initial,[]);
    assert.ok(!initial.defeatedEnemies?.['wanderer-start']);
    await showTreasure();
    await visit(jobById.oven);
    await checkBook([]);
    assert.ok(await panel().locator('.city-action').isDisabled());
    assert.match(await panel().locator('.city-need').innerText(),/需要 2 颗蜜梨/);
    await choose(jobById.outpost);
    assert.match(await panel().locator('.city-need').innerText(),/送信/);
    await choose(jobById.sanctum);
    assert.match(await panel().locator('.city-need').innerText(),/还差 11 枚/);
    await button(panel(),'寻找下一枚印章').click();
    await page.locator('.city-tale[data-job="courier"]').waitFor();

    for(const stop of stops){
      await claim(stop);
      await closeDialogs();
      if(report.seals.length===6||report.seals.length===12)await reloadAt(report.seals.length);
    }
    await finale();
    await showTreasure();
    assert.equal(report.handoffs.length,12);
    assert.deepEqual(report.reloads,[6,12]);
    assert.deepEqual(report.errors,[]);
    report.passed=true;
  } catch(error){
    report.errors.push(String(error.stack??error).slice(0,1400));
    if(page&&!page.isClosed())report.lastUI=await page.locator(
      '.dialog__title,.city-receipt,.city-need,.city-run,.world__interact-prompt,.toast-stack'
    ).allInnerTexts().catch(()=>[]);
    throw error;
  } finally {
    await browser?.close();
    await log();
  }
  console.log('Twin cities',report.seals.length,'stamps',report.handoffs.length,'services',report.reloads,out);
}

if(process.argv[2]==='--self-test')await selfTest();
else await browserTest(process.argv.slice(2));
