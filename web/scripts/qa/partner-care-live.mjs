// From web/: node scripts/qa/partner-care-live.mjs DIST REPORT.json both|desktop|touch [oss|hd-only]
// CPU assertions only: node --single-threaded scripts/qa/partner-care-live.mjs --self-test [--json REPORT.json]
// Reuse the main-pass probe. No framebuffer reads. Only a fresh legacy save and a level-ground
// position are supplied. All gifts, lane choices and switches go through the production controls.
import assert from 'node:assert/strict';
import {access,mkdir,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {installPartnerProbe,reviewCue,verifyShiny} from './partner-actions-probe.mjs';

const names={foundation:'苍岚灵狐',echo:'溯音灵',moss:'苔纹甲'};
const twins=[
  {speciesId:'mist-fox',uid:'care-plain',nickname:'云梨',level:8,affection:4,shiny:false,source:'wild'},
  {speciesId:'mist-fox',uid:'care-shiny',nickname:'星梨',level:12,affection:17,shiny:true,source:'wild'},
];
const fixture={xp:500,cores:600,companions:{foundation:1,moss:2,echo:2},activeCompanion:'foundation',
  travellerId:'rowan',roster:{instances:twins,party:twins.map(p=>p.uid)},
  petPark:{unlocked:true,pets:Object.fromEntries(Object.keys(names).map((id,i)=>
    [id,{bond:5+i*2,stamina:88,mood:60,tired:false}]))}};
const gifts=[
  {id:'echo',name:'星屿相册',gain:10,cost:32},
  {id:twins[1].speciesId,pet:twins[1],name:'织围巾',gain:7,cost:20},
  {id:twins[0].speciesId,pet:twins[0],name:'海风铃',gain:5,cost:12},
];
const lanes=['左道','中道','右道'];
const balls=6;
const identity=(action,id,pet)=>({action,id,uid:pet?.uid??null,shiny:!!pet?.shiny});

// Only return the selected durable fields from the production slot. Project all three
// journey partners and both individual UIDs so a correct total on the wrong pet fails.
async function slot() {
  if (!(await indexedDB.databases()).some(d=>d.name==='echo-isles')) return null;
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('echo-isles');
    open.onerror=()=>reject(open.error);
    open.onupgradeneeded=()=>open.transaction.abort();
    open.onsuccess=()=>{
      const db=open.result;
      const tx=db.transaction('saveSlots','readonly');
      const request=tx.objectStore('saveSlots').get('main');
      tx.onabort=()=>{db.close();reject(tx.error);};
      tx.oncomplete=()=>{
        db.close();
        const envelope=request.result?.envelope;
        const g=envelope?.payload?.game;
        if (!g?.roster?.instances || !g.petPark?.pets) return resolve(null);
        const p=g.petPark;
        resolve({revision:envelope.revision,active:g.activeCompanion,cores:g.cores,
          plays:p.daily?.plays??0,games:p.daily?.games??0,best:p.bestCatch??0,pending:p.pendingCatch??null,
          journey:Object.fromEntries(Object.entries(p.pets).map(([id,pet])=>[id,{
            bond:pet.bond,mood:pet.mood,stamina:pet.stamina,tired:pet.tired,
            shared:g.bond?.[id]??0,gifts:g.petInteraction?.daily?.[id]?.gifts??0,
          }])),
          wild:Object.fromEntries(g.roster.instances.map(pet=>[pet.uid,{
            species:pet.speciesId,shiny:!!pet.shiny,affection:pet.affection,gifts:g.roster.care?.[pet.uid]?.gift??0,
          }]))});
      };
    };
  });
}

function checkSave(before,after,step) {
  const expected=structuredClone(before);
  expected.revision=after.revision;
  assert.equal(after.active,'foundation','care changed equipped partner');
  if (step.type!=='unchanged') assert(after.revision>before.revision,'no new save revision for '+step.type);
  if (step.type==='gift') {
    const {pet,id,cost,gain}=step;
    expected.cores-=cost;
    if (pet) {
      expected.wild[pet.uid].affection+=gain;
      expected.wild[pet.uid].gifts++;
    } else {
      const target=expected.journey[id];
      target.gifts++;
      target.bond+=gain;
      target.mood+=10; // Star album.
      target.shared=Math.max(target.shared,Math.ceil(target.bond/10));
    }
  } else if (step.type==='start') {
    const pending=after.pending;
    assert.equal(before.pending,null,'a second game replaced an unfinished round');
    assert(pending?.petId===step.id && Number.isSafeInteger(pending.seed) && pending.seed>=0 &&
      pending.seed<=0xffffffff && /^\d{4}-\d\d-\d\d$/.test(pending.day),'bad saved catch owner, seed or day');
    expected.pending={petId:step.id,seed:pending.seed,day:pending.day};
    expected.plays++;
    expected.games++;
  } else if (step.type==='finish') {
    assert.equal(before.pending?.petId,step.id,'settlement applied to a different partner');
    const perfect=step.hits===balls;
    const target=expected.journey[step.id];
    target.stamina-=6;
    target.bond+=perfect?4:2;
    target.mood+=4;
    target.shared=Math.max(target.shared,Math.ceil(target.bond/10));
    expected.pending=null;
    expected.best=Math.max(expected.best,step.hits);
    expected.cores+=step.hits*4+(perfect?6:0);
  } else assert.equal(step.type,'unchanged');
  assert.deepEqual(after,expected,'unexpected '+step.type+' settlement for '+(step.pet?.uid??step.id??'all partners'));
}

// Independent observation catches unsolicited actions on misses, peeks, chip changes and
// opening/closing the dialog. Verify that the actual face and prop matrices both move.
function installCareObserver() {
  const trace=window.__careTrace={visits:[],poses:[]};
  let previous='';
  function poll() {
    const p=window.__worldPerf;
    const current=p?.partnerAction && {action:p.partnerAction,id:p.partnerId,uid:p.partnerUid,shiny:p.partnerShiny};
    const key=current?JSON.stringify(current):'';
    if (key && previous!==key) trace.visits.push(current);
    previous=key;
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);
  document.addEventListener('animationstart',event=>{
    if (event.animationName!=='care-hop') return;
    const face=event.target, pose=face.closest('.care-pose');
    const gesture=pose?.dataset.gesture;
    if (gesture!=='gift' && gesture!=='ball') return;
    const prop=pose.querySelector(gesture==='gift'?'.care-pose__lid':'.care-pose__ball');
    if (!prop) return;
    const state={gesture,receipt:!!pose.closest('.care-feedback'),face:false,prop:false,frames:0};
    trace.poses.push(state);
    const start=[face,prop].map(e=>getComputedStyle(e).transform);
    const until=performance.now()+1900;
    function sample() {
      if (!pose.isConnected || performance.now()>until) return;
      state.frames++;
      state.face ||= getComputedStyle(face).transform!==start[0];
      state.prop ||= getComputedStyle(prop).transform!==start[1];
      if (!state.face || !state.prop) requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
}

function checkReceipt(data,gesture,parts) {
  assert.equal(data.gesture,gesture,'wrong receipt pose');
  assert(data.visible && data.inFlow && !data.blocking,'receipt clipped, floating or intercepting controls');
  for (const part of parts) assert(data.text.includes(part),'receipt lacks '+part+' in '+data.text);
  if (gesture) assert(data.motion?.gesture===gesture && data.motion.receipt &&
    data.motion.face && data.motion.prop && data.motion.frames>0,'no animated receipt '+JSON.stringify(data.motion));
  else assert(!data.motion,'a failed or empty action showed a reward animation');
}

function gate(run) {
  assert.deepEqual(run.errors,[],'browser or WebGL errors');
  assert(['oss','hd-only'].includes(run.tier) && ['desktop','touch'].includes(run.profile),'unknown rendering profile');
  const expected=[...gifts.map(g=>identity('cheer',g.id,g.pet)),identity('highFive','moss')];
  assert.deepEqual(run.visits,expected,'extra, missing or misdirected world action');
  assert.deepEqual(run.actions.map(c=>identity(c.action,c.id,c)),expected,'missing scene evidence');
  for (const a of run.actions) {
    assert(a.tier===run.tier && a.simultaneous>=2 && a.passed?.length===2 && a.passed.every(n=>n>0) &&
      a.handTravel>.032 && (a.partnerTravel>.035 || a.partnerTurn>.025),'incomplete two-body motion '+a.id);
  }
  const contact=run.actions.at(-1).contact;
  assert(contact?.visible>=2 && contact.maxMm<=22 && contact.aimMaxMm<=25,'missing catch high-five contact');
  assert(run.restored?.action==='rest' && run.restored.id==='foundation' && run.restored.simultaneous>=2,
    'travelling partner did not return');
  assert(run.tint?.source===(run.tier==='oss'?'vertexColor':'diffuse'),'gift went to the wrong colour variant');
  assert.deepEqual(run.receipts.map(r=>r.gesture),['gift','gift','gift',null,'ball',null,null]);
  assert.deepEqual(run.rounds.map(r=>[r.id,r.hits,r.reward]),[['moss',6,30],['echo',0,0]]);
  assert(run.resume?.locked && run.resume.reloaded && run.resume.route.length===balls &&
    run.resume.resetPicks && run.resume.firstHits===1,'unfinished round did not resume correctly');
  assert(run.switched && run.persisted && run.commits.length===7,'missing committed care state');
}

async function exercise(browser,origin,run,expectedTier) {
  const touch=run.profile==='touch';
  const viewport=run.viewport=touch?{width:932,height:430}:{width:1920,height:1080};
  const context=await browser.newContext({viewport,screen:viewport,isMobile:touch,hasTouch:touch,
    deviceScaleFactor:touch?3:1,reducedMotion:'no-preference',
    storageState:{cookies:[],origins:[{origin,localStorage:[{name:'mtlab.game.v1',value:JSON.stringify(fixture)}]}]}});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>run.errors.push(run.stage+' '+e.message.slice(0,350)));
  page.on('console',msg=>{
    if (msg.type()==='error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(msg.text()))
      run.errors.push(run.stage+' '+msg.text().slice(0,350));
  });
  const phase=name=>{run.stage=name;};
  const wait=(fn,arg=null,timeout=15000)=>page.waitForFunction(fn,arg,{timeout}).then(h=>h.dispose());
  const el=selector=>page.locator(selector);
  const hit=target=>touch?target.tap():target.click();
  const close=el('.dialog:visible:has(.pc) .dialog__head button[aria-label="关闭"]');
  const card=el('.pc .pet-interaction-panel');
  const game=el('.park section[aria-label="接球小游戏"]');
  const button=(root,name)=>root.getByRole('button',{name,exact:true});
  const chip=id=>el('.park__chip').filter({hasText:names[id]});
  const tab=key=>hit(el('.pc__tab[data-page="'+key+'"]'));
  const begin=button(game,'开始接球');
  const lane=index=>game.locator('.park__lane').filter({hasText:lanes[index]});
  let latest;
  async function saved(check) {
    const deadline=Date.now()+13000;
    do {
      latest=await page.evaluate(slot);
      if (latest && check(latest)) return latest;
      await page.waitForTimeout(110);
    } while (Date.now()<deadline);
    throw Error('IndexedDB did not commit '+run.stage+' '+JSON.stringify(latest));
  }
  async function commit(before,step) {
    const after=await saved(s=>s.revision>before.revision &&
      (step.type==='gift' ? s.cores!==before.cores : step.type==='start'?!!s.pending:!s.pending));
    checkSave(before,after,step);
    run.commits.push({operation:step.type,owner:step.pet?.uid??step.id,from:before.revision,to:after.revision,
      delta:after.cores-before.cores,plays:after.plays,games:after.games,best:after.best});
    return after;
  }
  async function unchanged(before) {
    const now=await saved(()=>true);
    checkSave(before,now,{type:'unchanged'});
    return now;
  }
  async function idle() {
    await wait(()=>{
      const p=window.__worldPerf;
      return p?.partnerId===null && !p.partnerAction && p.partnerUid===null && !p.partnerShiny && !p.partnerAbility &&
        p.travellerVisible && p.companionVisible && !p.gliding && !p.landing;
    },null,20000);
  }
  async function boot(reload=false) {
    phase(reload?'reload pending catch':'open adventure');
    if (reload) await page.reload({waitUntil:'domcontentloaded'});
    else await page.goto(origin+'/?playtest=0#/world',{waitUntil:'domcontentloaded'});
    await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
      window.__THREE_DEVTOOLS__.partners.frames>0 && !document.querySelector('.world__loading'),null,130000);
    const session=await page.evaluate(()=>{
      const root=document.querySelector('.world'),probe=window.__THREE_DEVTOOLS__.partners;
      return {tier:root.dataset.assetTier,mode:root.dataset.gameMode,playtest:root.dataset.playtest==='true',
        coarse:matchMedia('(pointer:coarse)').matches,gpu:probe.gpu,gl:probe.gl};
    });
    assert(session.mode==='adventure' && !session.playtest && session.coarse===touch,'wrong game or pointer profile');
    assert(['oss','hd-only'].includes(session.tier) && /^WebGL 2/.test(session.gl) &&
      /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(session.gpu) &&
      !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(session.gpu),'hardware WebGL2 required');
    if (expectedTier || run.tier) assert.equal(session.tier,expectedTier??run.tier,'unexpected asset tier');
    Object.assign(run,session);
    await page.evaluate(()=>window.__worldPlacePlayer(-87,10,Math.PI/2,.11,6));
    await wait(()=>{const p=window.__worldPerf;return Math.hypot(p.x+87,p.z-10)<.6 && p.speed<.02;});
    await page.waitForTimeout(650);
    await idle();
    await page.evaluate(installCareObserver);
  }
  async function finishPage() {
    const summary=await page.evaluate(()=>{
      const probe=window.__THREE_DEVTOOLS__.partners;
      probe.flush();
      return {visits:window.__careTrace.visits,gl:probe.errors,frames:probe.frames};
    });
    run.visits.push(...summary.visits);
    run.errors.push(...summary.gl);
    run.renderedFrames+=summary.frames;
  }
  async function open(key) {
    const dial=el('.world__travel-toggle');
    if (await dial.getAttribute('aria-expanded')!=='true') await hit(dial);
    await hit(el('#world-travel-actions button[aria-label^="伙伴中心"]'));
    await tab(key);
    await el('.pc[data-page="'+key+'"]').waitFor();
    await wait(()=>document.querySelector('.world').inert);
  }
  async function watch(action,id,pet) {
    await idle();
    await page.evaluate(t=>window.__THREE_DEVTOOLS__.partners.watch(t),{...identity(action,id,pet),tier:run.tier});
  }
  async function end(rest=false) {
    await wait(still=>{
      const record=window.__THREE_DEVTOOLS__.partners.active;
      if (still && record.frames.filter(f=>f.avatar.passed && f.partner.passed).length>=6) record.ended=true;
      return record.ended;
    },rest,30000);
    await wait(()=>{const p=window.__THREE_DEVTOOLS__.partners;p.flush();return !p.active.pending;});
    const record=await page.evaluate(()=>window.__THREE_DEVTOOLS__.partners.active);
    const evidence=reviewCue(record);
    if (rest) run.restored=evidence;
    else run.actions.push(evidence);
    await idle();
    return record;
  }
  async function receipt(root,gesture,parts) {
    const output=root.locator('output.care-feedback[role=status]');
    await output.waitFor();
    assert.equal(await el('.pc output.care-feedback').count(),1,'stale secondary receipt');
    await output.scrollIntoViewIfNeeded();
    if (gesture) await wait(expected=>{
      const a=window.__careTrace.poses.filter(p=>p.receipt);
      const p=a.at(-1);
      return a.length===expected && p.face && p.prop;
    },run.receipts.filter(r=>r.gesture && r.gesture===gesture).length+1,4500);
    const data=await output.evaluate(node=>{
      const pose=node.querySelector('.care-pose');
      const box=node.getBoundingClientRect();
      const center=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
      const poseBox=pose?.getBoundingClientRect();
      return {text:node.textContent.trim(),gesture:pose?.dataset.gesture??null,
        visible:box.width>0 && box.height>0 && node.contains(center) &&
          (!poseBox || (poseBox.width>=40 && poseBox.height>=30 && poseBox.x>=0 && poseBox.right<=innerWidth+1)),
        inFlow:['relative','static'].includes(getComputedStyle(node).position),
        blocking:!!pose && getComputedStyle(pose).pointerEvents!=='none',
        motion:pose?window.__careTrace.poses.filter(p=>p.receipt).at(-1):null};
    });
    checkReceipt(data,gesture,parts);
    run.receipts.push(data);
  }
  async function give(before,g) {
    const who=g.pet?.nickname??names[g.id];
    phase('gift '+(g.pet?.uid??g.id));
    const picker=g.pet?'选择野外伙伴':'选择旅途伙伴';
    await hit(el('.pc__selector[aria-label="'+picker+'"] .pc__chip').filter({hasText:who}));
    await card.waitFor();
    assert.equal(await card.locator('output.care-feedback').count(),0,'previous gift leaked across pets');
    const group=card.locator('section[aria-label="'+(g.pet?'赠礼':'礼物')+'"]');
    const choice=group.locator('button:enabled').filter({hasText:g.name});
    if (g.pet) {
      assert.equal(await choice.locator('small').innerText(),g.cost+' 碎片','wrong gift price');
      assert((await choice.innerText()).includes('+'+g.gain),'wrong advertised affection');
      assert.equal((await card.locator('.pet-care__portrait').getAttribute('data-shiny'))==='true',g.pet.shiny);
    } else assert.equal(await choice.innerText(),g.name+'（'+g.cost+'）');
    await watch('cheer',g.id,g.pet);
    await hit(choice);
    await receipt(group,'gift',[who,'收下了'+g.name,'亲密度 +'+g.gain,(g.pet?'−':'-')+g.cost]);
    const record=await end();
    const after=await commit(before,{type:'gift',...g});
    if (g.pet) assert.equal(Number(await card.locator('progress[aria-label="野外伙伴亲密度"]').getAttribute('value')),
      after.wild[g.pet.uid].affection,'receipt and saved affinity disagree');
    await hit(button(card,'返回'));
    await el('.pc__selector[aria-label="选择旅途伙伴"]').waitFor();
    return {after,record};
  }
  async function select(id) {
    await hit(chip(id));
    await el('.park__chip.is-on').filter({hasText:names[id]}).waitFor();
    assert.equal(await el('.park output.care-feedback').count(),0,'another partner’s receipt remained selected');
  }
  async function locked(id) {
    await game.locator('.care-catch').waitFor();
    assert.equal(await el('.park__chip.is-on').count(),1,'ambiguous active catcher');
    assert((await el('.park__chip.is-on').innerText()).includes(names[id]),'catch owner changed');
    assert.equal(await el('.park__chip:enabled').count(),0,'partner switch possible during catch');
    assert.equal(await button(el('.park'),'重选伙伴').count(),0,'reselect still available during catch');
    const status=await game.locator('.care-catch [role=status]').innerText();
    assert(status.includes(names[id]) && status.includes('第 1/'+balls+' 球'),'wrong resumed progress '+status);
    assert.equal(await game.locator('.park__dot.is-done').count(),0,'provisional picks survived reload');
    // A physical hit on a disabled *different* chip must not switch or reset the round.
    const other=chip('foundation');
    await other.scrollIntoViewIfNeeded();
    const box=await other.boundingBox();
    assert(box,'no alternate party member');
    const x=box.x+box.width/2,y=box.y+box.height/2;
    assert(await other.evaluate((b,[x,y])=>b.contains(document.elementFromPoint(x,y)),[x,y]),'switch test missed chip');
    if (touch) await page.touchscreen.tap(x,y); else await page.mouse.click(x,y);
    assert((await el('.park__chip.is-on').innerText()).includes(names[id]),'disabled party member replaced catcher');
  }
  async function route() {
    await hit(button(game,'偷看飞行路线'));
    const items=game.locator('.park__seq-item');
    await items.first().waitFor();
    const sequence=(await items.allTextContents()).map(t=>lanes.findIndex(label=>t.includes(label)));
    assert(sequence.length===balls && sequence.every(n=>n>=0),'invalid visible route '+JSON.stringify(sequence));
    await hit(button(game,'收起路线，开始接球'));
    await game.locator('.park__lanes').waitFor();
    return sequence;
  }
  async function start(before,id) {
    phase('start catch '+id);
    await select(id);
    await hit(begin);
    await receipt(game,null,[names[id],'准备接球']);
    const after=await commit(before,{type:'start',id});
    await locked(id);
    return {after,route:await route()};
  }
  async function pick(index,sequence,hitLane) {
    const choice=hitLane?sequence[index]:(sequence[index]+1)%lanes.length;
    await hit(lane(choice));
    const row=game.locator('.care-catch');
    const label=await row.locator('[role=status]').innerText();
    assert(label.includes('第 '+(index+2)+'/'+balls+' 球') && label.includes(hitLane?'接住了':'差一点'),
      'incorrect throw '+(index+1)+' feedback '+label);
    assert.equal(await game.locator('.park__dot.is-done').count(),index+1,'duplicate or dropped lane choice');
    assert.equal(await row.locator('.care-pose[data-gesture=ball]').count(),hitLane?1:0,'wrong per-throw pose');
    if (hitLane) await wait(n=>{
      const poses=window.__careTrace.poses.filter(p=>!p.receipt && p.gesture==='ball');
      return poses.length===n && poses.at(-1).face && poses.at(-1).prop;
    },index+1,4500);
  }
  async function finish(before,sequence,id,hits) {
    phase('play '+id+' '+hits+'/'+balls);
    const perfect=hits===balls;
    for (let i=0;i<balls-1;i++) await pick(i,sequence,perfect);
    before=await unchanged(before);
    const expected=await page.evaluate(()=>window.__careTrace.visits);
    assert.deepEqual(expected,perfect?[]:[identity('highFive','moss')],'individual throws triggered world rewards');
    if (perfect) await watch('highFive',id);
    await hit(lane(perfect?sequence.at(-1):(sequence.at(-1)+1)%lanes.length));
    await begin.waitFor();
    const reward=perfect?30:0;
    await receipt(game,perfect?'ball':null,['接住了 '+hits+'/'+balls,'获得 '+reward+' 枚回响碎片']);
    if (perfect) await end();
    else await idle();
    const after=await commit(before,{type:'finish',hits,id});
    assert.equal(await game.locator('.park__lanes').count(),0,'round can be submitted twice');
    assert((await game.locator('.park__head-note').innerText()).includes('最佳 '+after.best+'/'+balls));
    assert.equal(await begin.isDisabled(),!perfect,'wrong daily catch allowance');
    assert(await chip('foundation').isEnabled(),'selection did not unlock');
    run.rounds.push({id,hits,reward});
    return after;
  }
  try {
    await page.addInitScript(installPartnerProbe);
    await boot();
    let before=await saved(s=>s.active==='foundation' && !!s.journey.echo && !!s.wild[twins[1].uid]);
    assert(before.games===0 && before.plays===0 && !before.pending && before.best===0,'unexpected starting park');
    await open('interact');
    const records=[];
    for (const gift of gifts) {
      const result=await give(before,gift);
      before=result.after;
      records.push(result.record);
    }
    run.tint=verifyShiny(records[2],records[1]);
    await hit(close);
    await tab('park');
    const first=await start(before,'moss');
    phase('interrupt after one hit and one miss');
    await pick(0,first.route,true);
    await pick(1,first.route,false);
    before=await unchanged(first.after);
    await finishPage();
    assert.deepEqual(run.visits,gifts.map(g=>identity('cheer',g.id,g.pet)),'catch setup or a partial throw triggered a world action');
    await boot(true);
    before=await unchanged(before);
    await open('park');
    phase('verify resumed owner and route');
    await locked('moss');
    const resumed=await route();
    assert.deepEqual(resumed,first.route,'route changed after reload');
    run.resume={locked:true,reloaded:true,route:resumed,resetPicks:true,firstHits:1,seed:before.pending.seed};
    before=await finish(before,resumed,'moss',balls);
    const second=await start(before,'echo');
    run.switched=true;
    before=await finish(second.after,second.route,'echo',0);
    await select('moss');
    phase('restore travelling party');
    await hit(button(el('.park'),'离开牧原'));
    await el('.pc__landing').waitFor();
    await hit(close);
    await el('.pc').waitFor({state:'hidden'});
    await wait(()=>!document.querySelector('.world').inert);
    await page.waitForTimeout(550);
    await watch('rest','foundation');
    await end(true);
    run.final=await unchanged(before);
    run.persisted=true;
    await finishPage();
    gate(run);
    phase('complete');
  } catch(error) {
    run.lastSave=latest;
    run.diagnostics=await page.evaluate(()=>{
      const state=window.__THREE_DEVTOOLS__?.partners;
      const record=state?.active;
      const p=window.__worldPerf;
      return {action:p?.partnerAction,id:p?.partnerId,uid:p?.partnerUid,trace:window.__careTrace,
        gl:state?.errors,probe:record && {expected:[record.id,record.uid,record.action],misses:record.misses,
          frames:record.frames.length,pending:record.pending,last:record.frames.at(-1)},
        receipt:document.querySelector('.pc output.care-feedback')?.textContent};
    }).catch(()=>null);
    throw new Error(run.profile+' / '+run.stage+'\n'+(error.stack??error));
  } finally { await context.close(); }
}

async function live(report,dist,profile,tier) {
  await access(join(dist,'index.html'));
  const {preview}=await import('vite');
  const {chromium}=await import('playwright');
  const server=await preview({configFile:false,build:{outDir:dist},preview:{host:'127.0.0.1',port:0,strictPort:true}});
  let browser;
  try {
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({channel:'chrome'});
    for (const mode of profile==='both'?['desktop','touch']:[profile]) {
      const run={profile:mode,stage:'boot',errors:[],visits:[],actions:[],commits:[],receipts:[],rounds:[],renderedFrames:0};
      report.runs.push(run);
      await exercise(browser,origin,run,tier??report.tier);
      report.tier=run.tier;
    }
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
}

// Keep this path entirely in memory. Exercise the same checks with deliberate bad
// rewards, mixed-up UIDs, stale cards, hidden actors, wrong poses and replayed rounds.
function selfTest(report) {
  let positive=0,negative=0;
  const fail=fn=>{assert.throws(fn);negative++;};
  const ok=(a,b,s)=>{checkSave(a,b,s);positive++;};
  let state={revision:10,active:'foundation',cores:600,plays:0,games:0,best:0,pending:null,
    journey:Object.fromEntries(Object.entries(fixture.petPark.pets).map(([id,p])=>[id,{...p,shared:0,gifts:0}])),
    wild:Object.fromEntries(twins.map(p=>[p.uid,{species:p.speciesId,affection:p.affection,shiny:p.shiny,gifts:0}]))};
  const mutate=fn=>{
    const copy=structuredClone(state);
    copy.revision++;
    fn(copy);
    return copy;
  };
  for (const gift of gifts) {
    const step={type:'gift',...gift};
    const after=mutate(s=>{
      s.cores-=gift.cost;
      if (gift.pet) {
        s.wild[gift.pet.uid].affection+=gift.gain;
        s.wild[gift.pet.uid].gifts++;
      } else Object.assign(s.journey.echo,{bond:17,mood:70,shared:2,gifts:1});
    });
    ok(state,after,step);
    fail(()=>checkSave(state,{...after,active:'echo'},step));
    fail(()=>checkSave(state,{...after,cores:state.cores},step));
    if (gift.pet) fail(()=>checkSave(state,after,{...step,pet:twins.find(t=>t!==gift.pet)}));
    state=after;
  }
  for (const [id,hits] of [['moss',6],['echo',0]]) {
    const step={type:'start',id};
    const start=mutate(s=>{s.plays++;s.games++;s.pending={petId:id,seed:138,day:'2026-01-02'};});
    ok(state,start,step);
    fail(()=>checkSave(state,{...start,plays:0},step));
    fail(()=>checkSave(state,{...start,pending:{...start.pending,petId:'foundation'}},step));
    state=start;
    ok(state,structuredClone(state),{type:'unchanged'});
    fail(()=>checkSave(state,{...state,pending:{...state.pending,seed:73}},{type:'unchanged'}));
    const finish={type:'finish',hits,id};
    const settled=mutate(s=>{
      s.pending=null;
      if (hits) s.cores+=30;
      s.best=6;
      Object.assign(s.journey[id],{stamina:82,bond:hits?13:19,mood:hits?64:74,shared:2});
    });
    ok(state,settled,finish);
    fail(()=>checkSave(state,{...settled,cores:settled.cores+30},finish));
    fail(()=>checkSave(state,{...settled,games:settled.games+1},finish));
    fail(()=>checkSave(state,{...settled,pending:state.pending},finish));
    fail(()=>checkSave(settled,settled,finish));
    state=settled;
  }
  assert.equal(state.cores,566);
  const receipt={text:'星梨 · 异色收下了织围巾！亲密度 +7 · 回响碎片 −20',gesture:'gift',visible:true,
    inFlow:true,blocking:false,motion:{gesture:'gift',receipt:true,face:true,prop:true,frames:5}};
  const read=data=>checkReceipt(data,'gift',['星梨','织围巾','+7','−20']);
  read(receipt);positive++;
  for (const patch of [{gesture:'ball'},{visible:false},{inFlow:false},{blocking:true},{text:'云梨收下了海风铃！'},
    {motion:null},{motion:{...receipt.motion,face:false}},{motion:{...receipt.motion,prop:false}}])
    fail(()=>read({...receipt,...patch}));
  for (const tier of ['oss','hd-only']) {
    const visits=[...gifts.map(g=>identity('cheer',g.id,g.pet)),identity('highFive','moss')];
    const actions=visits.map(v=>({...v,tier,simultaneous:3,passed:[5,6],handTravel:.23,partnerTravel:.3,
      contact:v.action==='highFive'?{visible:3,maxMm:8,aimMaxMm:10}:undefined}));
    const run={profile:tier==='oss'?'desktop':'touch',tier,actions,visits,errors:[],restored:{action:'rest',id:'foundation',simultaneous:4},
      tint:{source:tier==='oss'?'vertexColor':'diffuse'},receipts:['gift','gift','gift',null,'ball',null,null].map(gesture=>({gesture})),
      rounds:[{id:'moss',hits:6,reward:30},{id:'echo',hits:0,reward:0}],
      resume:{locked:true,reloaded:true,route:[0,1,2,0,1,0],resetPicks:true,firstHits:1},switched:true,persisted:true,commits:Array(7)};
    gate(run);positive++;
    for (const change of [
      r=>r.visits.push(r.visits.at(-1)),r=>r.actions[1].uid=twins[0].uid,
      r=>r.actions[0].simultaneous=0,r=>r.actions[2].passed[0]=0,r=>r.actions[2].handTravel=0,
      r=>r.actions[0].partnerTravel=0,r=>r.actions[3].contact.maxMm=24,r=>r.resume.locked=false,
      r=>r.resume.reloaded=false,r=>r.receipts.at(-1).gesture='ball',r=>r.rounds[1].reward=6,
      r=>r.restored.id='echo',r=>r.switched=false,r=>r.persisted=false,
    ]) {
      const altered=structuredClone(run);
      change(altered);
      fail(()=>gate(altered));
    }
  }
  Object.assign(report,{positive,negative,stage:'CPU fixtures'});
}

const args=process.argv.slice(2);
const cpu=args[0]==='--self-test';
const output=cpu?(args[1]==='--json'?args[2]:undefined):args[1];
const report={ok:false,started:new Date().toISOString(),profile:cpu?'self-test':args[2],runs:[],errors:[]};
try {
  if (cpu) {
    assert(args.length===1 || (args.length===3 && output),'--self-test [--json REPORT.json]');
    selfTest(report);
  } else {
    assert((args.length===3 || args.length===4) && output && ['both','desktop','touch'].includes(report.profile) &&
      (!args[3] || ['oss','hd-only'].includes(args[3])),
      'node scripts/qa/partner-care-live.mjs DIST REPORT.json both|desktop|touch [oss|hd-only]');
    await live(report,resolve(args[0]),report.profile,args[3]);
    report.stage='complete';
  }
  report.ok=true;
} catch(error) {
  report.errors.push(String(error?.stack??error));
  process.exitCode=1;
} finally {
  report.finished=new Date().toISOString();
  const json=JSON.stringify(report,null,2);
  if (output) {
    await mkdir(dirname(resolve(output)),{recursive:true});
    await writeFile(resolve(output),json+'\n','utf8');
  }
  console.log(json);
}
