// node scripts/qa/guest-live.mjs --url http://127.0.0.1:4173 [--touch] [--json result.json]
// node --single-threaded scripts/qa/guest-live.mjs --self-test
// The sole save fixture is imported into a fresh context. Only the normal
// placement hook shortens travel. Every visit, care order and cancellation
// goes through the production UI. No framebuffer reads or screenshots.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {installPartnerProbe,reviewCue,verifyShiny} from './partner-actions-probe.mjs';

const {values}=parseArgs({options:{
  url:{type:'string'},touch:{type:'boolean'},json:{type:'string'},'self-test':{type:'boolean'},
}});
const touch=!!values.touch;
const instances=[
  {uid:'meadow-fox',speciesId:'mist-fox',nickname:'云梨',level:8,affection:4,shiny:false},
  {uid:'luminous-fox',speciesId:'mist-fox',nickname:'星梨',level:12,affection:17,shiny:true},
  {uid:'guest-feather',speciesId:'fluff-sparrow',nickname:'鸣笛',level:9,affection:6,shiny:false},
  {uid:'guest-cloud',speciesId:'cloud-fox',nickname:'小岚',level:22,affection:31,shiny:false},
  {uid:'guest-tide',speciesId:'tide-shark',nickname:'沧浪',level:38,affection:23,shiny:false},
].map(p=>({...p,source:'wild'}));
const [ordinary,rare,bird,cloud,giant]=instances;
const {species}=JSON.parse(await readFile(new URL('../../src/world/rpg/petSpeciesExpanded.json',import.meta.url),'utf8'));

function visitorTarget(pet,action,tier,catalog) {
  const target={id:pet.speciesId,uid:pet.uid,shiny:pet.shiny,action,tier};
  // Match getHdModel() against the exact pack the game consumed. Missing
  // evidence, download failures or absent draws must never select a FieldRig.
  if(tier==='hd-only') {
    assert.ok(catalog?.has(fixture.travellerId),'missing HD manifest or traveller');
    if(!catalog.has(target.id))target.fieldName=species[target.id].name;
  }
  return target;
}
const entries={};
for(const p of instances) {
  const d=entries[p.speciesId]??={seen:true,caught:true,sightings:0,captures:0,maxLevel:0};
  d.sightings++; d.captures++; d.maxLevel=Math.max(d.maxLevel,p.level);
}
const fixture={xp:500,cores:600,activeCompanion:'foundation',companions:{foundation:1,echo:1,moss:1},
  travellerId:'rowan',roster:{instances,party:[ordinary.uid,bird.uid,cloud.uid]},
  petDex:{version:2,entries,claimed:[]},
  petPark:{unlocked:true,food:{'sweet-berry':1},pets:{foundation:{bond:8,stamina:88,mood:70,tired:false}}}};
const orders=[
  {kind:'touch',section:'抚摸',label:'摸头',action:'pet',gain:2,cost:0},
  {kind:'feed',section:'喂食',label:'甜浆果',action:'feed',gain:4,cost:0,stock:1},
  {kind:'feed',section:'喂食',label:'甜浆果',action:'feed',gain:4,cost:6},
  {kind:'gift',section:'赠礼',label:'海风铃',action:'cheer',gain:5,cost:12},
  {kind:'gift',section:'赠礼',label:'织围巾',action:'cheer',gain:7,cost:20},
];
const tray='dialog.partner-gestures[open]';
const care='.pc .pet-interaction-panel';
const report={ok:false,mode:values['self-test']?'cpu':touch?'touch':'desktop',
  visits:[],actions:[],payments:[],refused:[],errors:[],stage:'start'};

// Called in the page. Project only persistent care and identity data from
// the actual IndexedDB save, not React state or the one-time import slot.
async function receipt() {
  if(!(await indexedDB.databases()).some(db=>db.name==='echo-isles'))return null;
  return new Promise((done,fail)=>{
    const open=indexedDB.open('echo-isles');
    open.onerror=()=>fail(open.error);
    open.onupgradeneeded=()=>open.transaction.abort();
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('saveSlots','readonly');
      const saved=tx.objectStore('saveSlots').get('main');
      tx.onabort=()=>{db.close();fail(tx.error);};
      tx.oncomplete=()=>{
        db.close();
        const env=saved.result?.envelope,g=env?.payload?.game;
        if(!g?.roster?.instances)return done(null);
        done({rev:env.revision,active:g.activeCompanion,cores:g.cores,party:g.roster.party,
          berries:g.petPark?.food?.['sweet-berry']??0,
          roster:Object.fromEntries(g.roster.instances.map(p=>{
            const d=g.roster.care?.[p.uid];
            return [p.uid,{id:p.speciesId,shiny:!!p.shiny,affection:p.affection,
              touch:d?.touch??0,feed:d?.feed??0,gift:d?.gift??0}];
          }))});
      };
    };
  });
}

function afterOrder(before,pet,order) {
  const next=structuredClone(before);
  if(order) {
    next.roster[pet.uid][order.kind]++;
    next.roster[pet.uid].affection+=order.gain;
    next.cores-=order.cost;
    next.berries-=order.stock??0;
  }
  return next;
}
function check(before,after,pet,order) {
  const expected=afterOrder(before,pet,order);
  if(order)assert.ok(after.rev>before.rev,'care did not commit');
  assert.equal(after.active,'foundation');
  expected.rev=after.rev; // Autosaving the player's position may advance it.
  assert.deepEqual(after,expected,'wrong individual, price, inventory, daily count or travelling partner');
}
function validateOffer(title,detail,o) {
  assert.ok(title.includes(o.label) && title.endsWith('+'+o.gain),title);
  const price=o.stock?'库存 '+o.stock+' 份':o.cost?o.cost+' 碎片':'不消耗碎片';
  assert.equal(detail,price);
}

// The caller reads these events but cannot create a visit by assigning a
// uid to the probe. Both click-time identity and submitted models are tested.
function observe() {
  const audit=window.__guestAudit={inputs:[],calls:[],activity:0};
  const sample=()=>{
    const p=window.__worldPerf;
    if(p?.partnerUid) {
      audit.activity++;
      if(p.partnerScene?.action==='call' && !audit.calls.includes(p.partnerUid))audit.calls.push(p.partnerUid);
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  document.addEventListener('pointerdown',e=>{
    if(!e.isTrusted || !(e.target instanceof Element))return;
    const b=e.target.closest('button');
    if(!b)return;
    const kind=b.hasAttribute('data-visit-pet')?'invite':b.dataset.gesture??
      (b.classList.contains('partner-gestures__close')?'close':b.closest('.pet-care__options')?'care':null);
    if(!kind)return;
    const p=window.__worldPerf;
    audit.inputs.push({kind,type:e.pointerType,uid:p?.partnerUid,action:p?.partnerAction,phase:p?.partnerPhase});
  },true);
}

async function exercise(page) {
  let catalog,pack;
  const el=s=>page.locator(s),hit=locator=>touch?locator.tap():locator.click();
  const wait=(fn,arg=null,timeout=20000)=>page.waitForFunction(fn,arg,{timeout}).then(h=>h.dispose());
  const panel=el(care),dial=el('.world__travel-toggle');
  const meter=panel.locator('progress[aria-label="野外伙伴亲密度"]');
  const pick=el('.pc__selector[aria-label="选择野外伙伴"] .pc__chip');
  const invitation=el('section.pet-visit');
  const stage=text=>{report.stage=text;};
  async function saved(test=()=>true) {
    const end=Date.now()+14000;
    let s;
    do {
      s=await page.evaluate(receipt);
      if(s&&test(s))return s;
      await page.waitForTimeout(95);
    }while(Date.now()<end);
    throw Error('Save did not settle at '+report.stage+' '+JSON.stringify(s));
  }
  async function unchanged(before) {
    const now=await saved();
    check(before,now);
    return now;
  }
  async function idle(field=true) {
    await wait(outside=>{
      const p=window.__worldPerf;
      return !p.partnerAction && !p.partnerUid && !p.partnerShiny && !p.partnerId && !p.partnerAbility &&
        !p.partnerScene?.action && !p.partnerScene?.resting && p.travellerVisible && p.companionVisible &&
        !p.gliding && !p.landing && !p.jumping && p.speed<.025 &&
        (!outside || (!document.querySelector('.world').inert && !document.querySelector('dialog.partner-gestures[open]')));
    },field,30000);
  }
  async function place(x,z,yaw) {
    stage('place '+x+','+z);
    await page.evaluate(([x,z,yaw])=>window.__worldPlacePlayer(x,z,yaw,.11,6),[x,z,yaw]);
    await wait(([x,z])=>{
      const p=window.__worldPerf;
      return Math.hypot(p.x-x,p.z-z)<.1&&p.immersion<.54&&p.speed<.02;
    },[x,z]);
    await page.waitForTimeout(580);
    await idle();
  }
  async function open(key) {
    stage('open '+key);
    if(await dial.getAttribute('aria-expanded')!=='true')await hit(dial);
    await hit(el('#world-travel-actions button[aria-label^="伙伴中心"]'));
    await hit(el('.pc__tab[data-page="'+key+'"]'));
    await el(key==='dex'?'.pet-album.pet-dex':'.pc[data-page="'+key+'"]').waitFor();
    await wait(()=>document.querySelector('.world').inert);
  }
  async function selectCare(pet) {
    await pick.first().waitFor();
    assert.equal(await pick.count(),instances.length);
    await hit(pick.filter({hasText:pet.nickname}));
    await meter.waitFor();
    assert.equal(await panel.locator('.pet-care__portrait').getAttribute('data-shiny'),pet.shiny?'true':null);
    assert.equal(Number(await meter.getAttribute('value')),(await saved()).roster[pet.uid].affection);
  }
  async function leaveCare() {
    await hit(panel.getByRole('button',{name:'返回',exact:true}));
    await pick.first().waitFor();
    const close=el('.dialog:visible:has(.pc) .dialog__head button[aria-label="关闭"]');
    await hit(close);
    await el('.pc__landing').waitFor();
    await hit(close);
    await el('.pc').waitFor({state:'hidden'});
    await idle();
  }
  async function watch(pet,action) {
    await page.evaluate(target=>window.__THREE_DEVTOOLS__.partners.watch(target),
      visitorTarget(pet,action,report.tier,catalog));
  }
  async function end(source) {
    await wait(()=>window.__THREE_DEVTOOLS__.partners.active.ended,null,35000);
    await wait(()=>{const s=window.__THREE_DEVTOOLS__.partners;s.flush();return !s.active.pending;});
    const rec=await page.evaluate(()=>window.__THREE_DEVTOOLS__.partners.active);
    report.actions.push({source,...reviewCue(rec)});
    return rec;
  }
  async function invite(key,pet) {
    const before=await saved();
    await open(key);
    stage('invite '+key+' '+pet.uid);
    if(key==='dex') {
      const cell=el('.pet-album__cell').filter({hasText:'No.017'});
      assert.equal(await cell.locator('.pet-dex__caught-mark').count(),1);
      await hit(cell);
      await el('.pet-album__detail .pet-visit').waitFor();
    } else if(key==='interact')await selectCare(pet);
    await invitation.waitFor();
    const select=invitation.locator('select');
    if(await select.count()) {
      const names=await select.locator('option').allTextContents();
      const ix=names.findIndex(s=>s.includes(pet.nickname));
      assert.ok(ix>=0 && names.length===(key==='dex'?2:instances.length));
      await select.selectOption({index:ix});
      assert.match(await select.locator('option:checked').innerText(),new RegExp(pet.nickname));
    } else assert.ok((await invitation.innerText()).includes(pet.nickname));
    await hit(invitation.locator('button[data-visit-pet]'));
    await el(tray).waitFor();
    assert.equal(await el(tray+' .partner-gestures__name').innerText(),(pet.shiny?'异色 · ':'')+pet.nickname);
    await wait(pet=>{
      const p=window.__worldPerf;
      return window.__guestAudit.calls.includes(pet.uid) &&
        p.partnerUid===pet.uid && p.partnerId===pet.speciesId && p.partnerShiny===pet.shiny &&
        !p.partnerScene.action && !p.partnerScene.resting && !p.partnerAction && p.companionVisible &&
        p.travellerVisible && document.querySelector('.world')?.inert &&
        document.querySelector('dialog.partner-gestures:modal')?.contains(document.activeElement);
    },pet,35000);
    assert.equal(await el(tray+' [data-gesture]:enabled').count(),4);
    report.visits.push({from:key,id:pet.speciesId,uid:pet.uid,shiny:pet.shiny});
    await unchanged(before);
    return before;
  }
  async function gesture(pet,action) {
    stage('gesture '+pet.uid+' '+action);
    await watch(pet,action);
    await hit(el(tray+' button[data-gesture="'+action+'"]'));
    const rec=await end('visit');
    const who=await page.evaluate(()=>{
      const p=window.__worldPerf;
      return {uid:p.partnerUid,shiny:p.partnerShiny,modal:!!document.querySelector('dialog.partner-gestures:modal')};
    });
    assert.deepEqual(who,{uid:pet.uid,shiny:pet.shiny,modal:true},'guest dismissed after first action');
    return rec;
  }
  async function leave(before,interrupted) {
    stage(interrupted?'interrupt '+interrupted.uid:'close guest');
    if(interrupted) {
      await hit(el(tray+' button[data-gesture="feed"]'));
      await wait(uid=>{
        const p=window.__worldPerf;
        return p.partnerUid===uid && p.partnerAction==='feed' && p.partnerPhase>.045 && p.partnerPhase<.65;
      },interrupted.uid);
    }
    await hit(el(tray+' .partner-gestures__close'));
    await idle();
    if(interrupted) {
      const closing=await page.evaluate(()=>window.__guestAudit.inputs.findLast(a=>a.kind==='close'));
      assert.ok(closing.uid===interrupted.uid && closing.action==='feed' && closing.phase>0 && closing.phase<1,
        'close did not interrupt a live gesture');
      report.interrupted=closing;
    }
    await unchanged(before);
  }
  async function pay(pet,order) {
    stage('care '+pet.uid+' '+order.label);
    const before=await saved();
    const section=panel.locator('section[aria-label="'+order.section+'"]');
    const choice=section.locator('.pet-care__options button').filter({hasText:order.label});
    const offer=await choice.evaluate(node=>{
      const small=node.querySelector('small');
      const title=[...small.parentElement.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();
      return [title,small.textContent.trim()];
    });
    validateOffer(...offer,order);
    assert.ok(await choice.isEnabled());
    await watch(pet,order.action);
    await hit(choice);
    const output=section.locator('output.care-feedback');
    await output.waitFor();
    await end('care');
    const expected=before.roster[pet.uid].affection+order.gain;
    assert.equal(Number(await meter.getAttribute('value')),expected);
    const message=await output.innerText();
    assert.ok(message.includes(pet.nickname)&&message.includes('亲密度 +'+order.gain),message);
    if(order.cost)assert.ok(message.includes('回响碎片 −'+order.cost),message);
    if(order.stock)assert.ok(message.includes(order.label+' −1'),message);
    const after=await saved(s=>s.rev>before.rev && s.roster[pet.uid].affection===expected);
    check(before,after,pet,order);
    report.payments.push({uid:pet.uid,...order,affection:expected,berries:after.berries,cores:after.cores});
    await idle(false);
  }
  async function disabled(button,reason) {
    stage('protected '+reason);
    assert.ok(await button.isDisabled());
    assert.ok((await button.innerText()).includes(reason));
    const before=await saved();
    await button.scrollIntoViewIfNeeded();
    const target=await button.evaluate(b=>{
      const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return {x,y,exposed:b.contains(document.elementFromPoint(x,y))};
    });
    assert.ok(target.exposed,'disabled target not visible');
    // A normal Playwright click would wait for the disabled button to enable.
    // Send a physical press at its visible centre instead of bypassing the lock.
    if(touch)await page.touchscreen.tap(target.x,target.y);
    else await page.mouse.click(target.x,target.y);
    await page.waitForTimeout(380);
    await idle(false);
    await unchanged(before);
    report.refused.push(reason);
  }
  async function blocked() {
    // Doorway of the first camp's nursery. The tidal shark clears the meadow,
    // but its actual swimming silhouette cannot pass this lintel.
    await place(-38.8,33.42,0);
    await open('interact');
    await selectCare(giant);
    stage('blocked visit and purchase');
    const before=await saved();
    const frames=await page.evaluate(()=>window.__guestAudit.activity);
    await hit(invitation.locator('button[data-visit-pet]'));
    const warning=invitation.locator('[role=alert]');
    await warning.waitFor();
    assert.match(await warning.innerText(),/转不开身|开阔/);
    const section=panel.locator('section[aria-label="赠礼"]');
    const choice=section.locator('button').filter({hasText:'海风铃'});
    assert.ok(await choice.isEnabled() && (await choice.innerText()).includes('12 碎片'));
    await hit(choice);
    const result=section.locator('output.care-feedback');
    await result.waitFor();
    assert.match(await result.innerText(),/转不开身|开阔/);
    assert.equal(await result.locator('.care-pose').count(),0);
    assert.equal(Number(await meter.getAttribute('value')),giant.affection);
    await leaveCare();
    await page.waitForTimeout(550);
    assert.equal(await page.evaluate(()=>window.__guestAudit.activity),frames);
    await unchanged(before);
    report.refused.push('blocked visit','blocked gift');
  }

  const url=new URL(values.url);
  url.searchParams.set('playtest','0');
  url.hash='/world';
  page.on('response',response=>{
    const file=new URL(response.url());
    if(file.origin===url.origin && file.pathname.endsWith('/hd-pack/pack-manifest.json') && response.ok())
      pack=response.json().catch(()=>null);
  });
  await page.addInitScript({content:'('+installPartnerProbe.toString()+')();('+observe.toString()+')();'});
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
    window.__THREE_DEVTOOLS__.partners.frames>0 && !document.querySelector('.world__loading'),null,150000);
  const session=await page.evaluate(()=>{
    const node=document.querySelector('.world'),probe=window.__THREE_DEVTOOLS__.partners;
    return {mode:node.dataset.gameMode,tier:node.dataset.assetTier,playtest:node.dataset.playtest==='true',
      coarse:matchMedia('(pointer:coarse)').matches,gpu:probe.gpu,gl:probe.gl};
  });
  report.tier=session.tier;
  report.session=session;
  assert.ok(session.mode==='adventure'&&!session.playtest&&session.coarse===touch);
  assert.ok(['oss','hd-only'].includes(session.tier)&&/^WebGL 2/.test(session.gl));
  if(session.tier==='hd-only') {
    const manifest=await pack;
    assert.ok(manifest?.version===1 && Array.isArray(manifest.models),'HD pack response missing');
    catalog=new Set(manifest.models.map(m=>m.entityId));
    assert.ok([fixture.travellerId,ordinary.speciesId,bird.speciesId].every(id=>catalog.has(id)),
      'required HD cast missing');
    session.hdGuests=[...new Set(instances.map(p=>p.speciesId))].filter(id=>catalog.has(id));
  }
  const start=await saved(s=>Object.keys(s.roster).length===instances.length);
  assert.equal(start.active,'foundation');
  assert.equal(start.cores,fixture.cores);
  assert.equal(start.berries,1);
  for(const p of instances)assert.deepEqual(start.roster[p.uid],{
    id:p.speciesId,shiny:p.shiny,affection:p.affection,touch:0,feed:0,gift:0,
  });
  await place(-59,2,Math.PI/2);
  const dex=await invite('dex',ordinary);
  const normal=await gesture(ordinary,'pet');
  await gesture(ordinary,'feed');
  await leave(dex);
  const park=await invite('park',rare);
  const shiny=await gesture(rare,'pet');
  report.tint=verifyShiny(normal,shiny);
  await gesture(rare,'highFive');
  await leave(park);
  const evolved=await invite('interact',cloud);
  await gesture(cloud,'cheer');
  await leave(evolved);
  const flight=await invite('park',bird);
  await gesture(bird,'cheer');
  await leave(flight,bird);

  // Start from the same level boardwalk used by partner-care-live. Select
  // the shiny twin from storage, while its ordinary sibling stays in party.
  await place(-87,10,Math.PI/2);
  await open('interact');
  await selectCare(rare);
  await disabled(panel.locator('button').filter({hasText:'拥抱'}),'亲密度需达到 20');
  for(const order of orders)await pay(rare,order);
  const gifts=panel.locator('section[aria-label="赠礼"] .pet-care__options');
  assert.equal(await gifts.locator('button:enabled').count(),0);
  await disabled(gifts.locator('button').first(),'今日次数已用完');
  await leaveCare();
  await blocked();
  const final=await saved();
  const expected=orders.reduce((s,o)=>afterOrder(s,rare,o),start);
  check(expected,final);
  report.balance={cores:final.cores,berries:final.berries,roster:final.roster};
  const audit=await page.evaluate(()=>{
    const p=window.__THREE_DEVTOOLS__.partners;
    p.flush();
    return {...window.__guestAudit,errors:p.errors,frames:p.frames};
  });
  report.input=audit.inputs;
  report.frames=audit.frames;
  assert.ok(!audit.errors.length,JSON.stringify(audit.errors));
  for(const name of ['invite','pet','feed','cheer','highFive','close','care'])
    assert.ok(audit.inputs.some(e=>e.kind===name&&e.type===(touch?'touch':'mouse')),'missing trusted input '+name);
  assert.equal(audit.inputs.filter(e=>e.kind==='invite').length,5);
  assert.equal(report.payments.length,orders.length);
  assert.equal(report.visits.length,4);
  assert.ok(!report.errors.length,JSON.stringify(report.errors));
  stage('complete');
}

async function live() {
  assert.ok(values.url,'use --url http://localhost:PORT [--touch] [--json report.json]');
  const url=new URL(values.url);
  assert.ok(['http:','https:'].includes(url.protocol));
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const viewport=touch?{width:932,height:430}:{width:1600,height:900};
    const context=await browser.newContext({viewport,screen:viewport,isMobile:touch,hasTouch:touch,
      deviceScaleFactor:touch?2:1,reducedMotion:'no-preference',storageState:{cookies:[],origins:[
        {origin:url.origin,localStorage:[{name:'mtlab.game.v1',value:JSON.stringify(fixture)}]},
      ]}});
    try {
      const page=await context.newPage();
      page.setDefaultTimeout(18000);
      const error=s=>report.errors.push(report.stage+' '+s.slice(0,420));
      page.on('pageerror',e=>error(e.message));
      page.on('console',m=>{
        if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))error(m.text());
      });
      try {await exercise(page);}
      catch(e) {
        report.diagnostic=await page.evaluate(()=>{
          const p=window.__worldPerf,a=window.__THREE_DEVTOOLS__?.partners?.active;
          return {
            uid:p?.partnerUid,species:p?.partnerId,shiny:p?.partnerShiny,action:p?.partnerAction,
            progress:p?.partnerScene,visible:p?.companionVisible,foot:[p?.x,p?.y,p?.z],
            input:window.__guestAudit?.inputs?.slice(-4),calls:window.__guestAudit?.calls,
            samples:a?.frames?.length,misses:a?.misses,ended:a?.ended,
            fieldName:a?.fieldName,middle:a?.frames?.[Math.floor(a.frames.length/2)],
            overlay:document.querySelector('dialog[open],.dialog,.pet-visit')?.innerText?.slice(-440),
          };
        }).catch(()=>null);
        throw e;
      }
    } finally {await context.close();}
  } finally {await browser.close();}
}

// Deliberately run the accounting assertions on both correct and corrupt
// projections. This path has no Playwright import or browser side effects.
async function selfTest() {
  assert.ok(instances.every(p=>Object.hasOwn(species,p.speciesId)));
  assert.equal(species[ordinary.speciesId].dex,17);
  assert.equal(species[cloud.speciesId].rarity,'rare');
  assert.ok(species[giant.speciesId].height>3.28);
  assert.ok(ordinary.speciesId===rare.speciesId && ordinary.shiny!==rare.shiny && ordinary.uid!==rare.uid);
  const catalog=new Set([fixture.travellerId,ordinary.speciesId,bird.speciesId]);
  const target=visitorTarget(cloud,'cheer','hd-only',catalog);
  assert.equal(target.fieldName,'踏云灵狐');
  assert.throws(()=>visitorTarget(cloud,'cheer','hd-only'));
  assert.equal(visitorTarget(rare,'cheer','hd-only',catalog).fieldName,undefined);
  const replay={...target,ended:true,pending:0,frames:[.1,.5,.9].map(phase=>({
    phase,id:target.id,uid:target.uid,shiny:false,visible:true,visitor:true,siblings:true,
    avatar:{passed:1,draws:1,skinned:true,entity:fixture.travellerId},
    partner:{passed:1,draws:1,skinned:true,entity:null,fieldName:target.fieldName},
    hands:[phase,0,0,0,0,0],pet:[phase,0,0],turn:[0,0,0,1],axes:[1,1,1],scale:1,
  }))};
  assert.equal(reviewCue(replay).simultaneous,3);
  catalog.add(cloud.speciesId);
  const mapped=visitorTarget(cloud,'cheer','hd-only',catalog);
  assert.throws(()=>reviewCue({...mapped,frames:replay.frames,ended:true,pending:0}),/wrong tier/);
  assert.throws(()=>reviewCue({...replay,fieldName:species[bird.speciesId].name}),/wrong tier/);
  for(const f of replay.frames)f.partner.passed=0;
  assert.throws(()=>reviewCue(replay),/no simultaneous/);
  const before={rev:1,active:'foundation',cores:600,berries:1,party:fixture.roster.party,
    roster:Object.fromEntries(instances.map(p=>[p.uid,{id:p.speciesId,shiny:p.shiny,affection:p.affection,touch:0,feed:0,gift:0}]))};
  let state=before;
  for(const o of orders) {
    const after=afterOrder(state,rare,o);
    after.rev++;
    check(state,after,rare,o);
    assert.throws(()=>check(state,after,ordinary,o));
    assert.throws(()=>check(state,after));
    assert.throws(()=>check(state,{...after,cores:after.cores-1},rare,o));
    assert.throws(()=>check(state,{...after,berries:after.berries+1},rare,o));
    state=after;
  }
  check(state,{...state,rev:state.rev+1});
  validateOffer('甜浆果 +4','库存 1 份',orders[1]);
  validateOffer('甜浆果 +4','6 碎片',orders[2]);
  assert.throws(()=>validateOffer('甜浆果 +46','碎片',orders[2]));
  assert.deepEqual(state.roster[rare.uid],{id:'mist-fox',shiny:true,affection:39,touch:1,feed:2,gift:2});
  assert.equal(state.cores,562);
  assert.equal(state.berries,0);
  assert.deepEqual(state.roster[ordinary.uid],before.roster[ordinary.uid]);
  report.selfTest={mixedRig:true,species:new Set(instances.map(p=>p.speciesId)).size,individuals:instances.length,
    orders:orders.length,badProjectionsRejected:orders.length*4,cores:state.cores,affection:state.roster[rare.uid].affection};
  report.stage='CPU assertions only';
}

try {
  if(values['self-test'])await selfTest();
  else await live();
  report.ok=true;
} catch(e) {
  report.errors.push(String(e?.stack??e));
  process.exitCode=1;
} finally {
  const json=JSON.stringify(report,null,2);
  if(values.json) {
    await mkdir(dirname(resolve(values.json)),{recursive:true});
    await writeFile(resolve(values.json),json+'\n','utf8');
  }
  console.log(json);
}
