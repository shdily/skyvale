// From web/ (Node 24): node --single-threaded scripts/qa/wayside-live.mjs --self-test
// node scripts/qa/wayside-live.mjs --url http://127.0.0.1:4173/ --json report.json [--touch]
// A fresh production adventure. Placement shortens the journeys only. All
// interactions, flight, steering and route choices use the real controls.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {parseArgs} from 'node:util';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const src=pathToFileURL(resolve('src')+'/');
const hooks=registerHooks({resolve(id,ctx,next){
  if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
  if(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href))id=new URL(id,ctx.parentURL).href;
  if(!id.startsWith(src.href))return next(id,ctx);
  if(!/\.[cm]?[jt]sx?$|\.json$/.test(id))id+='.ts';
  const result=next(id,ctx);
  return id.endsWith('.json')?{...result,importAttributes:{type:'json'}}:result;
},load(url,ctx,next){
  if(url.startsWith(src.href)&&url.endsWith('.ts')){
    return {format:'module',source:stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'}),shortCircuit:true};
  }
  return next(url,ctx);
}});
const {TRAIL_VISITS:visits,nearbyTrailVisit:near}=await import('@/world/render/trailVisits');
const {SECRET_SITES:sites}=await import('@/world/graph/secretSites');
const {expandedSpeciesById}=await import('@/world/rpg/petStats');

const {createStartingInventory}=await import('@/world/state/items');
const {ROAMING_SPOTS:spots}=await import('@/world/render/roamingCatalog');
const {WORLD_ISLANDS:islands}=await import('@/world/graph/worldContent');
hooks.deregister();

const {values:args}=parseArgs({options:{
  url:{type:'string'},json:{type:'string'},'self-test':{type:'boolean'},
  touch:{type:'boolean'},'executable-path':{type:'string'},
}});
const touch=!!args.touch,cpu=!!args['self-test'];
const viewport=touch?{width:844,height:390}:{width:1440,height:900};
const report={profile:cpu?'self-test':touch?'touch':'desktop',ok:false,stage:'start',
  viewport,seed:12802,walks:[],actions:[],revisions:[],errors:[]};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const yaw=(a,b)=>Math.atan2(a.x-b.x,a.z-b.z);
const delta=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
const offset=(p,h,r)=>({x:p.x+r*Math.sin(h),z:p.z+r*Math.cos(h)});
const direction=(a,b)=>['北','西北','西','西南','南','东南','东','东北'][(Math.round(yaw(a,b)*4/Math.PI)+8)%8];
const next=site=>sites.find(s=>s.id===site.nextId);
const inscription=visits.find(v=>v.id==='mark-25');
const lookout=visits.find(v=>v.id==='mark-58');
const bench=visits.find(v=>v.id==='mark-45');
const route=[inscription,lookout,bench];
const wild=spots.find(s=>s.id==='market-slope:chime-bud');
const playerChoice=sites.find(s=>s.id==='secret-harbor-prism');
const launch={x:-53,z:227};
const crossing=islands.find(s=>s.chapterId==='1.2');
const reach=s=>9+(s.kind==='terrain'?s.size*.85:16);
function clue(site) {
  const goal=next(site);
  const nearest=sites.filter(s=>s.y==null).sort((a,b)=>distance(site,a)-distance(site,b))[0];
  assert.equal(goal.id,nearest.id);
  const suffix=direction(site,goal)+'边约'+Math.round(distance(site,goal))+'米，去「'+goal.name+'」';
  assert(site.text.includes(suffix),'Wrong bearing or destination for '+site.id);
  return (site.kind==='rest'?'飞行体力已恢复 · ':'')+site.text;
}
function trace(from,pet){
  assert(pet && pet.visible && pet.spot===wild.id && pet.species===pet.model);
  const name=expandedSpeciesById(pet.species).name;
  assert.equal(pet.title,(pet.shiny?'✦ 异色 ':'')+name);
  const d=distance(from,pet);
  assert(d>3.55 && d<=14,'Expected a visible animal outside the capture radius');
  return name+'在'+direction(from,pet)+'边约'+Math.round(d)+'米处。放慢脚步，靠近后再试着结识它。';
}
function rewards(game) {
  return {xp:game.xp??0,cores:game.cores??0,bag:game.inventory??createStartingInventory(),
    ruins:game.discovered??{},lit:game.litRuins??{},
    discoveries:game.secrets??[],sky:game.skyStamps??0,wind:game.windSignals??0,
    trials:game.fieldTrials??{},visits:game.habitatVisits??{}};
}
// The northbound stamina flight first passes station 1.2. Discovery uses
// the horizontal radius even in flight. Predict the one allowed change
// independently of the save, before either interaction at the bench.
function discoveryReward(before){
  assert.deepEqual(before.ruins,{});
  assert.deepEqual(before.lit,{});
  return {...before,xp:before.xp+30,cores:before.cores+10,ruins:{'1.2':true}};
}
function verifyDiscovery(slot,expected,firstRevision){
  assert(slot.revision>firstRevision);
  assert.equal(slot.checkpoint?.trackId,playerChoice.id);
  assert.equal(slot.game.discovered?.['1.2'],true);
  assert.deepEqual(rewards(slot.game),expected,'Unexpected discovery transaction');
}
function layout({note,button,stick,fit,transparent},phone) {
  assert(fit && transparent && button && (!phone||stick),'Missing, clipped or interactive receipt');
  const gaps=[button,...(phone?[stick]:[])].map(b=>{
    assert(b.hit && b.w>0 && b.h>0,'Control is obstructed');
    const dx=Math.max(note.x-b.x-b.w,b.x-note.x-note.w);
    const dy=Math.max(note.y-b.y-b.h,b.y-note.y-note.h);
    assert(Math.max(dx,dy)>=0,'Receipt covers '+b.label);
    return Math.round(Math.max(dx,dy)*10)/10;
  });
  return {promptGap:gaps[0],stickGap:gaps[1]};
}
function selfTest(){
  assert.deepEqual(islands.filter(s=>s.position[2]<=launch.z &&
    Math.abs(s.position[0]-launch.x)<=reach(s)).map(s=>s.chapterId),['1.2']);
  const before=rewards({}),expected=discoveryReward(before);
  const game={xp:30,cores:10,discovered:{'1.2':true}};
  const slot={game,revision:2,checkpoint:{trackId:playerChoice.id}};
  verifyDiscovery(slot,expected,1);
  for(const change of [{xp:60},{cores:20},{discovered:{'1.1':true}},
    {discovered:{'1.2':true,'1.3':true}},{litRuins:{'1.2':true}}]){
    assert.throws(()=>verifyDiscovery({...slot,game:{...game,...change}},expected,1));
  }
  assert.throws(()=>discoveryReward(expected));
  assert.deepEqual(route.map(s=>s.kind),['inscription','lookout','rest']);
  assert.deepEqual(route.map(s=>s.action),['读碑','观景','歇脚']);
  assert.equal(wild.x,-357);assert.equal(wild.z,272);
  for(const s of route){
    assert.notEqual(s.nextId,playerChoice.id);
    assert(clue(s).endsWith('。'));
    const floor=()=>0;
    assert.equal(near({...s,y:0},floor),s);
    assert.equal(near({...s,y:3},floor),undefined);
    assert.equal(near({...offset(s,0,s.reach+.1),y:0},floor),undefined);
  }
  let checked=0;
  for(const s of visits)if(next(s)){clue(s);checked++;}
  const from={x:wild.x,z:wild.z+9,y:0},floor=()=>0;
  const species='chime-bud',name=expandedSpeciesById(species).name;
  const focus={spot:wild,individual:{speciesId:species,seed:7}};
  const mesh={visible:true,name:wild.id,userData:{speciesId:species},position:{x:wild.x,z:wild.z}};
  assert.equal(near(from,floor,focus,[{...mesh,visible:false}]),undefined);
  assert.equal(near(from,floor,focus,[{...mesh,userData:{speciesId:'dew-snail'}}]),undefined);
  assert.equal(near(from,floor,undefined,[mesh]),undefined);
  const target=near(from,floor,focus,[mesh]);
  assert.equal(target.kind,'tracks');
  for(let i=0;i<8;i++){
    Object.assign(mesh.position,offset(from,i*Math.PI/4,9));
    assert.equal(near(from,floor,focus,[mesh]),target);
    const pet={visible:true,spot:wild.id,species,model:species,title:name,...mesh.position};
    assert.equal(target.text,trace(from,pet));
    assert.throws(()=>trace(from,{...pet,model:'dew-snail'}));
  }
  const box={x:30,y:0,w:10,h:10,hit:true};
  const geometry={note:{...box,x:0},button:box,stick:{...box,y:20},fit:true,transparent:true};
  layout(geometry,true);
  for(const key of ['button','stick'])assert.throws(()=>layout({...geometry,[key]:geometry.note},true),/covers/);
  report.checks={directions:checked,plannedKinds:route.length+1,petBearings:8,overlapNegatives:2,discoveryNegatives:6};
}


// Keep the exact instant of trusted input. Reading the animal later would
// compare the displayed clue against a different point on its patrol.
function observe(seed) {
  let scene,calls=0;
  window.__worldFieldSeed=()=>{calls++;return seed;};
  const bus=window.__THREE_DEVTOOLS__=new EventTarget();
  const probe=window.__wayTest={events:[],notes:[],seedCalls:()=>calls};
  bus.addEventListener('observe',({detail:r})=>{
    if(!r?.isWebGLRenderer)return;
    const render=r.render;
    r.render=function(root,cam){
      if(!scene && cam.isPerspectiveCamera && r.domElement.matches('.world__canvas canvas') &&
          root.getObjectByName('野外伙伴')){
        scene=root;
        const gl=r.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
        probe.gpu=gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER);
        probe.version=gl.getParameter(gl.VERSION);
      }
      return render.apply(this,arguments);
    };
  });
  const read=()=>{
    const {x,y,z,heading,stamina,gliding}=window.__worldPerf;
    return {x,y,z,heading,stamina,gliding,at:performance.now()};
  };
  const visible=n=>n?.checkVisibility({opacityProperty:true,visibilityProperty:true}) && n.getBoundingClientRect().width>0;
  function animal(){
    const label=document.querySelector('.wild-meet-hud:not([hidden])');
    if(!visible(label))return;
    const {spot,species,shiny}=label.dataset;
    const mesh=scene?.getObjectByName('野外伙伴')?.children.find(m=>m.name===spot&&m.visible);
    if(!mesh)return;
    let shown=true;
    for(let a=mesh;a;a=a.parent)shown&&=a.visible;
    const title=label.querySelector('.wild-meet-hud__lock > span:first-child');
    return {spot,species,model:mesh.userData.speciesId,visible:!!(shown&&visible(title)),
      title:title?.innerText,shiny:shiny==='true',x:mesh.position.x,z:mesh.position.z};
  }
  probe.animal=animal;
  const prompt='button.world__interact-prompt';
  function input(e){
    if(!e.isTrusted || e.repeat || !window.__worldPerf)return;
    const kind=e.type==='keydown'&&e.key.toLowerCase()==='f'?'keyboard':
      e.pointerType==='touch' && e.target?.closest?.(prompt)?'touch':undefined;
    if(!kind)return;
    const button=document.querySelector(prompt);
    probe.events.push({...read(),kind,pet:animal(),button:button?.querySelector('strong')?.innerText});
  }
  window.addEventListener('keydown',input,true);
  window.addEventListener('pointerup',input,true);
  const recorded=new WeakSet();
  new MutationObserver(()=>{
    const n=document.querySelector('.world__trail-receipt');
    if(n && !recorded.has(n)){
      recorded.add(n);
      probe.notes.push({...read(),kind:n.dataset.kind,title:n.querySelector('.world__trail-title')?.textContent,
        text:n.querySelector('.world__trail-clue')?.textContent});
    }
  }).observe(document,{subtree:true,childList:true});
}
function rects(node) {
  function box(n,label) {
    if(!n || !n.checkVisibility({opacityProperty:true,visibilityProperty:true}))return;
    const {x,y,width:w,height:h}=n.getBoundingClientRect();
    return {x,y,w,h,label,hit:n.contains(document.elementFromPoint(x+w/2,y+h/2))};
  }
  const fit=[node,...node.querySelectorAll('.world__trail-title,.world__trail-clue')].every(n=>{
    const r=n.getBoundingClientRect();
    return n.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
      r.width>0 && r.height>0 && r.left>=-.5 && r.top>=-.5 && r.right<=innerWidth+.5 && r.bottom<=innerHeight+.5 &&
      n.scrollWidth<=n.clientWidth+1 && n.scrollHeight<=n.clientHeight+1;
  });
  return {fit,note:box(node),transparent:getComputedStyle(node).pointerEvents==='none',
    button:box(document.querySelector('.world__interact-prompt'),'prompt'),
    stick:box(document.querySelector('.adventure-controls__stick'),'stick')};
}

async function journey(page,committed){
  const el=s=>page.locator(s);
  const hit=target=>touch?target.tap():target.click();
  const wait=async(fn,param=null,timeout=12000)=>{
    const handle=await page.waitForFunction(fn,param,{timeout});
    await handle.dispose();
  };
  const state=()=>page.evaluate(()=>{
    const {x,y,z,heading,stamina,gliding,speed}=window.__worldPerf;
    return {x,y,z,heading,stamina,gliding,speed};
  });
  const prompt=el('button.world__interact-prompt');
  const note=el('.world__trail-receipt[role=status][aria-live=polite]');
  const track=el('[aria-label="野外探索目标"]');
  const stick=el('.adventure-controls__stick:visible');
  const id=wild.id;
  const badge=el('.wild-meet-hud:not([hidden])[data-spot="'+id+'"]');
  const cdp=touch?await page.context().newCDPSession(page):null;
  const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  async function saved(match=()=>true){
    const until=Date.now()+14000;
    do{
      const slot=await page.evaluate(committed);
      if(slot && match(slot)){
        assert.equal(slot.schema,1);
        assert(!slot.game.legacyGateAccess && !slot.game.legacyLearningPath);
        return slot;
      }
      await page.waitForTimeout(120);
    }while(Date.now()<until);
    throw Error('No matching committed save at '+report.stage);
  }
  let baseline;
  async function tracking(site){
    await track.waitFor();
    const title=track.locator('.field-guide__handle:visible,#field-directions strong:visible').first();
    assert((await title.innerText()).includes(site.name),'Wrong active route');
    const where=await state();
    await wait(expected=>[...document.querySelectorAll('.field-bearing__distance,#field-directions strong span')]
      .some(n=>n.textContent===expected),Math.round(distance(where,site))+' m');
    const slot=await saved(s=>s.checkpoint?.trackId===site.id && distance(where,s.checkpoint)<2);
    assert.deepEqual(rewards(slot.game),baseline);
    report.revisions.push({target:site.id,revision:slot.revision});
  }
  async function open(entry){
    if(!await entry.isVisible())await hit(el('.world__travel-toggle').first());
    await entry.waitFor();
    await hit(entry);
  }
  async function choose(){
    report.stage='choose a different route';
    await open(el('#world-travel-actions button[aria-label="奇遇集章册"]'));
    const book=el('dialog.secret-journal');
    await book.waitFor();
    for(const [label,value,name] of [['地区','harbor','晨岚碧原'],['主题','prism','折光虹']]){
      if(touch)await book.locator('select[aria-label="'+label+'"]').selectOption(value);
      else await hit(book.locator('.sj-options[aria-label="'+label+'"] button[aria-label^="'+name+' · "]'));
    }
    assert.equal(await book.locator('.sj-stamp').count(),1);
    assert.equal(await book.locator('.sj-copy p').textContent(),playerChoice.hint);
    await hit(book.locator('.sj-track'));
    await book.waitFor({state:'hidden'});
    await tracking(playerChoice);
  }
  async function place(p,h) {
    await page.evaluate(({x,z,h})=>window.__worldPlacePlayer(x,z,h,.1,7),{...p,h});
    const here=await state();
    assert(distance(p,here)<1.7 && delta(h,here.heading)<.02,'Unexpected landing at '+report.stage);
    return here;
  }
  async function steer(until,value){
    if(touch) {
      const b=await stick.boundingBox();
      const p={x:b.x+b.width/2,y:b.y+b.height/2,id:2,force:.7};
      assert(await stick.evaluate((n,p)=>n.contains(document.elementFromPoint(p.x,p.y)),p));
      await send('touchStart',p);
      try{
        await send('touchMove',{...p,y:p.y-b.height*.42});
        await wait(until,value,4500);
      }finally{await send('touchEnd');}
      await wait(()=>!document.querySelector('.adventure-controls__stick[data-active]'));
    }else{
      await page.keyboard.down('w');
      try{await wait(until,value,4500);}finally{await page.keyboard.up('w');}
    }
    await wait(()=>window.__worldPerf.speed<.08);
    return state();
  }


  async function checkButton(site) {
    await prompt.waitFor();
    const visible=await prompt.evaluate(b=>{
      const r=b.getBoundingClientRect();
      return {action:b.querySelector(':scope > span').firstChild.textContent.trim(),
        name:b.querySelector('strong').innerText,shortcut:b.querySelector('.world__key-hint').textContent,
        hit:b.contains(document.elementFromPoint(r.x+r.width*.5,r.y+r.height*.5))};
    });
    assert.equal(visible.action,site.action);
    assert.equal(visible.name,site.name);
    assert.match(visible.shortcut,/\[F\]/i);
    assert(visible.hit);
  }
  async function walk(site) {
    report.stage='walk '+site.id;
    const h=site===lookout?yaw(site,next(site))+Math.PI-.16:0;
    const before=await place(offset(site,h,9),h);
    await page.waitForTimeout(530);
    assert(distance(site,before)>site.reach);
    assert(!await prompt.filter({hasText:site.name}).isVisible(),'Prompt outside approach disc');
    const here=await steer(({x,z})=>Math.hypot(window.__worldPerf.x-x,window.__worldPerf.z-z)<5.4,site);
    const range=distance(here,site);
    assert(range>1.5 && range<=site.reach && distance(before,here)>1.8);
    await prompt.filter({hasText:site.name}).waitFor();
    await checkButton(site);
    report.walks.push({id:site.id,start:distance(site,before),end:range});
    return here;
  }
  async function drainStamina(back){
    report.stage='fly and land before rest';
    const ability=el('.world__companion-actions .world__companion-ability[data-field-ability=flight]');
    const activate=()=>touch?hit(ability):page.keyboard.press('e');
    const before=await saved();
    assert.deepEqual(rewards(before.game),baseline);
    const expected=discoveryReward(baseline);
    await place(launch,0);
    await page.waitForTimeout(800);
    await ability.waitFor();
    await activate();
    await wait(()=>window.__worldPerf.gliding);
    report.stage='automatic discovery in flight';
    const [x,,z]=crossing.position,radius=reach(crossing);
    await wait(({x,z,radius})=>window.__worldPerf.gliding &&
      Math.hypot(window.__worldPerf.x-x,window.__worldPerf.z-z)<radius-2,{x,z,radius},75000);
    const over=await state();
    assert(over.gliding && distance(over,{x,z})<=radius);
    const found=await saved(s=>s.game.discovered?.['1.2']===true);
    verifyDiscovery(found,expected,before.revision);
    await wait(()=>window.__worldPerf.stamina<.43,null,75000);
    const spent=await state();
    assert(spent.gliding && spent.stamina>0 && spent.stamina<.43 && spent.z<z-radius);
    const stable=await saved();
    verifyDiscovery(stable,expected,before.revision);
    assert(stable.revision>=found.revision);
    await activate();
    await wait(()=>!window.__worldPerf.gliding,null,28000);
    const landed=await saved();
    verifyDiscovery(landed,expected,before.revision);
    assert(landed.revision>=stable.revision);
    baseline=expected;
    report.flight={depleted:spent.stamina,discovery:{id:crossing.chapterId,xp:30,cores:10,
      range:distance(over,{x,z}),radius,revisions:[before.revision,found.revision,stable.revision,landed.revision]}};
    report.stage='return to rest stop';
    // Only shorten the return trip after a real landing. The bench was
    // already reached on foot and verified with its interaction button.
    await place(back,back.heading);
    await prompt.filter({hasText:bench.name}).waitFor({timeout:1900});
  }
  async function takeover(start,goal){
    const target=yaw(start,goal);
    assert(delta(start.heading,target)>2);
    await wait(h=>Math.abs(Math.sin(window.__worldPerf.heading-h))>.06,start.heading,3500);
    const moving=await state();
    assert(delta(moving.heading,target)>1.2,'Automatic bearing finished before manual control');
    const stopped=await steer(({x,z})=>Math.hypot(window.__worldPerf.x-x,window.__worldPerf.z-z)>.45,moving);
    assert(distance(moving,stopped)>.4,'Manual input did not move the traveller');
    assert(delta(moving.heading,stopped.heading)<.55,'Steering was ignored');
    await page.waitForTimeout(1650);
    const after=await state();
    const drift=delta(stopped.heading,after.heading),remaining=delta(after.heading,target);
    assert(drift<.01 && remaining>.8,'Automatic turn resumed after steering');
    report.takeover={distance:distance(moving,after),turnBeforeInput:delta(moving.heading,start.heading),remaining,drift};
  }
  async function act(site,repeat=false) {
    report.stage=(repeat?'repeat ':'interact ')+site.id;
    await checkButton(site);
    const counts=await page.evaluate(()=>[window.__wayTest.events.length,window.__wayTest.notes.length]);
    const start=await state();
    if(touch)await hit(prompt);else await page.keyboard.press('f');
    if(site===lookout&&!repeat)await takeover(start,next(site));
    await wait(n=>window.__wayTest.notes.length>n,counts[1],3800);
    const {event,receipt}=await page.evaluate(([e,n])=>{
      const probe=window.__wayTest;
      if(probe.events.length!==e+1 || probe.notes.length!==n+1)throw Error('Interaction must emit exactly one receipt');
      return {event:probe.events[e],receipt:probe.notes[n]};
    },counts);
    assert.equal(event.kind,touch?'touch':'keyboard');
    assert.equal(event.button,site.name);
    assert.equal(receipt.kind,site.kind);
    assert.equal(receipt.title,site.name);
    const expected=site.kind==='tracks'?trace(event,event.pet):clue(site);
    assert.equal(receipt.text,expected);
    if(site===bench&&!repeat) {
      assert(!event.gliding && event.stamina<.9,'Natural recovery occurred before resting');
      assert.equal(receipt.stamina,1);
      assert.equal((await state()).stamina,1);
      // Natural regeneration takes 4 seconds from empty. Bound the interval
      // at actual input, before any network or automation round trips.
      assert((receipt.at-event.at)/4000+.04 < 1-event.stamina,'Unproven stamina restoration');
      Object.assign(report.flight,{before:event.stamina,after:receipt.stamina,elapsedMs:receipt.at-event.at});
    }
    let turn;
    if((site===lookout && repeat) || site.kind==='tracks'){
      const aim=yaw(event,site===lookout?next(site):event.pet);
      await wait(h=>Math.cos(h-window.__worldPerf.heading)>.99999,aim,5200);
      const stop=await state();
      assert(distance(event,stop)<.09,'Sightseeing moved the traveller');
      assert(delta(stop.heading,aim)<.01);
      if(site===lookout)assert(delta(event.heading,aim)>.8,'No remaining turn after takeover');
      if(site.kind==='tracks' && !repeat)assert(delta(event.heading,aim)>.22,'Wild target was already centred');
      turn={from:event.heading,aim,final:stop.heading};
    }
    await wait(()=>{
      const receipt=document.querySelector('.world__trail-receipt');
      return receipt && Number(getComputedStyle(receipt).opacity)>.98;
    },null,3400);
    const measured=layout(await note.evaluate(rects),touch);
    assert.equal(await note.locator('.world__trail-title').innerText(),site.name);
    assert.equal(await note.locator('.world__trail-clue').innerText(),expected);
    await page.waitForTimeout(325);
    const slot=await saved();
    assert.deepEqual(rewards(slot.game),baseline,'An optional interaction changed earned rewards');
    await tracking(site===inscription?next(inscription):playerChoice);
    report.actions.push({id:site.id,kind:site.kind,name:site.name,action:site.action,repeat,text:expected,
      control:event.kind,turn,pet:site.kind==='tracks'?event.pet:undefined,...measured});
  }

  report.stage='fresh adventure';
  const initial=await saved(s=>s.checkpoint);
  baseline=rewards(initial.game);
  assert.deepEqual(baseline,rewards({}));
  assert(!initial.checkpoint.trackId && !await track.isVisible());
  await walk(inscription);
  await act(inscription);
  await act(inscription,true);
  await choose();
  await walk(lookout);
  await act(lookout);
  await act(lookout,true);
  const back=await walk(bench);
  await drainStamina(back);
  await act(bench);
  await act(bench,true);

  report.stage='observe wild individual';
  // Keep the animal on screen but off the centre line so an inert camera
  // cannot satisfy the bearing check.
  await place(offset(wild,-.32,9.6),.2);
  await badge.waitFor();
  await prompt.filter({hasText:'寻踪'}).waitFor();
  const pet=await page.evaluate(()=>window.__wayTest.animal());
  trace(await state(),pet);
  const tracks={id,kind:'tracks',action:'寻踪',name:expandedSpeciesById(pet.species).name};
  for(const again of [false,true]){
    await act(tracks,again);
    const observed=report.actions.at(-1).pet;
    for(const key of ['spot','species','shiny','title'])assert.equal(observed[key],pet[key]);
    assert(await badge.isVisible());
    assert(!await el('.wild-encounter').isVisible());
  }

  report.stage='journal';
  await open(el('button.voyage-mail'));
  const journal=el('dialog.voyage-book[aria-labelledby=voyage-book-title]');
  await journal.waitFor();
  const records=await journal.locator('ol li[data-tone=default] > span').allTextContents();
  for(const a of report.actions)assert(records.includes(a.text),'Missing journal record for '+a.id);
  await hit(journal.getByRole('button',{name:'关闭旅途记录',exact:true}));
  await journal.waitFor({state:'hidden'});
  await tracking(playerChoice);
  assert.equal(report.actions.length,8);
  assert.equal(report.actions.filter(a=>a.repeat).length,4);
  assert.equal(report.walks.length,3);
  assert.equal(report.revisions.length,10);
  assert.deepEqual(report.errors,[]);
  await cdp?.detach();
}


async function run(){
  const url=new URL(args.url);
  assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname) && /^https?:$/.test(url.protocol));
  assert(!url.username&&!url.password&&!url.search);
  url.hash='/world';
  const {chromium}=await import('playwright');
  const {committed}=await import(pathToFileURL(resolve('scripts/qa/adventure-save.mjs')).href);
  const executablePath=args['executable-path']??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const browser=await chromium.launch(executablePath?{executablePath}:{channel:'chrome'});
  try{
    const page=await browser.newPage({viewport,screen:viewport,isMobile:touch,hasTouch:touch,
      locale:'zh-CN',reducedMotion:'no-preference',deviceScaleFactor:1});
    page.setDefaultTimeout(16000);
    page.on('pageerror',e=>report.errors.push(e.message.slice(0,230)));
    page.on('console',m=>{
      if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))report.errors.push(m.text().slice(0,230));
    });
    await page.addInitScript(observe,report.seed);
    await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:140000});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__wayTest?.gpu &&
      window.__worldPerf?.active>0 && !document.querySelector('.world__loading,.world__crossing'),null,{timeout:160000});
    await page.locator('.sea-passage').first().waitFor({state:'hidden',timeout:90000});
    const session=await page.evaluate(()=>{
      const root=document.querySelector('.world.world--adventure');
      const {version,gpu,seedCalls}=window.__wayTest;
      return {version,gpu,calls:seedCalls(),tier:root?.dataset.assetTier,mode:root?.dataset.gameMode,
        playtest:root?.dataset.playtest==='true',coarse:matchMedia('(pointer:coarse)').matches,
        built:[...document.scripts].some(s=>s.type==='module'&&/\/assets\/[^/]+\.js$/.test(s.src))};
    });
    assert(session.built && session.mode==='adventure' && !session.playtest && ['oss','hd-only'].includes(session.tier));
    assert(session.calls>0 && session.coarse===touch);
    assert(/^WebGL 2/.test(session.version) && /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(session.gpu) &&
      !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(session.gpu),'Hardware WebGL2 required');
    report.tier=session.tier;
    await journey(page,committed);
    assert.deepEqual(report.errors,[]);
  }finally{await browser.close();}
}

const start=Date.now();
try{
  if(cpu)selfTest();else await run();
  report.ok=true;
  report.stage='done';
}catch(error){
  report.failure=String(error).slice(0,480);
  process.exitCode=1;
}finally{
  if(!cpu)report.passed=report.ok;
  report.elapsedMs=Date.now()-start;
  const json=JSON.stringify(report);
  if(args.json&&args.json!=='-'){
    await mkdir(dirname(args.json),{recursive:true});
    await writeFile(args.json,json+'\n');
  }
  console.log(json);
}
