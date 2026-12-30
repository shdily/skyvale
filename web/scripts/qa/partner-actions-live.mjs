// From web/: node scripts/qa/partner-actions-live.mjs DIST REPORT.json desktop|touch
// CPU only: node scripts/qa/partner-actions-live.mjs --self-test [--json REPORT.json]
// All game input uses live controls. The only fixture is a one-time legacy save import
// in an isolated profile. The placement hook shortens travel to level ground.
import assert from 'node:assert/strict';
import {access,mkdir,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {installPartnerProbe,reviewCue,verifyShiny} from './partner-actions-probe.mjs';

const speciesId='mist-fox';
const twins=[
  {speciesId,uid:'wild-plain',nickname:'云梨',level:8,affection:4,shiny:false,source:'wild'},
  {speciesId,uid:'wild-shiny',nickname:'星梨',level:12,affection:17,shiny:true,source:'wild'},
];
const save={xp:500,cores:600,companions:{foundation:1,moss:2,echo:2},activeCompanion:'foundation',
  travellerId:'rowan',roster:{instances:twins,party:twins.map(p=>p.uid)}};

async function committed() {
  if (!(await indexedDB.databases()).some(d=>d.name==='echo-isles')) return null;
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('echo-isles');
    open.onerror=()=>reject(open.error);
    open.onupgradeneeded=()=>open.transaction.abort();
    open.onsuccess=()=>{
      const db=open.result;
      const tx=db.transaction('saveSlots','readonly');
      const slot=tx.objectStore('saveSlots').get('main');
      tx.onabort=()=>{db.close();reject(tx.error);};
      tx.oncomplete=()=>{
        db.close();
        const envelope=slot.result?.envelope;
        const game=envelope?.payload?.game;
        if (!game?.roster?.instances) return resolve(null);
        resolve({revision:envelope.revision,active:game.activeCompanion,cores:game.cores,
          pets:game.roster.instances.map(({uid,speciesId,shiny,affection})=>{
            const care=game.roster.care?.[uid];
            return {uid,speciesId,shiny:!!shiny,affection,touch:care?.touch??0,feed:care?.feed??0};
          })});
      };
    };
  });
}

// The price is in a nested <small>. Button.textContent joins "+4" and
// "6 碎片" into "+46 碎片", even when they occupy separate displayed lines.
function readCareOffer(button) {
  const detail=button.querySelector('small');
  if (!detail) throw Error('Missing care offer detail');
  const title=Array.from(detail.parentElement.childNodes)
    .filter(node=>node.nodeType===3).map(node=>node.textContent).join('').trim();
  const gain=Number(title.match(/\+(\d+)$/)?.[1]);
  const price=detail.textContent.trim();
  const cost=price==='不消耗碎片'?0:Number(price.match(/^(\d+)\s*碎片$/)?.[1]);
  if (!(gain>0) || !Number.isSafeInteger(cost)) throw Error('Unexpected care offer '+title+' / '+price);
  return {gain,cost};
}

function careCheck(before,after,selected,kind,gain,cost) {
  assert.equal(after.cores,before.cores-cost,'care charge differs from the displayed price');
  assert.equal(after.active,'foundation','care replaced the travelling partner');
  assert.equal(after.pets.length,twins.length);
  for (const {uid,shiny} of twins) {
    const old=before.pets.find(p=>p.uid===uid);
    const current=after.pets.find(p=>p.uid===uid);
    assert(old && current && current.speciesId===speciesId && current.shiny===shiny);
    const expected={...old};
    if (uid===selected) {
      expected.affection+=gain;
      expected[kind]++;
    }
    assert.deepEqual(current,expected,'care did not commit to the exact selected individual');
  }
}

function gate(report) {
  assert.equal(report.errors.length,0,JSON.stringify(report.errors));
  assert.equal(report.glErrors.length,0,JSON.stringify(report.glErrors));
  for (const flag of ['independent','restored','inputProtected','sameSpecies','persisted'])
    assert.equal(report[flag],true,flag+' evidence missing');
  assert(['desktop','touch'].includes(report.profile) && ['oss','hd-only'].includes(report.tier));
  for (const action of ['pet','feed','highFive','cheer','flight','guard','assist','ride'])
    assert(report.actions.some(c=>!c.uid && c.action===action && c.simultaneous>=2),action+' unverified');
  for (const pet of twins) for (const action of ['pet','feed'])
    assert(report.actions.some(c=>c.uid===pet.uid && c.action===action && c.simultaneous>=2),'wild '+action+' unverified');
  assert(report.actions.every(c=>c.tier===report.tier && c.passed.every(n=>n>0)));
  // This save has no evolved forms. A small follower that is enlarged
  // only for the saddle, flight, or a gesture must fail even on a still.
  assert(report.actions.every(c=>Math.abs(c.scale-1)<1e-6),'unexpected base-form scale');
  const starter=report.actions.filter(c=>!c.uid && c.id==='foundation');
  const seat=starter.findIndex(c=>c.action==='ride');
  assert(seat>0 && starter[seat-1].action==='rest' && starter[seat+1]?.action==='rest',
    'need the grounded follower on both sides of mounting');
  for (const a of report.actions.filter(c=>['pet','feed','highFive'].includes(c.action))) {
    assert(a.contact?.visible>=2 && a.contact.maxMm<=22 && a.contact.aimMaxMm<=25,'missing surface evidence');
  }
}

async function live(report,dist) {
  await access(join(dist,'index.html'));
  const {preview}=await import('vite');
  const {chromium}=await import('playwright');
  const touch=report.profile==='touch';
  const viewport=report.viewport=touch?{width:932,height:430}:{width:1920,height:1080};
  let browser,page,server;
  const dial='.world__travel-toggle', tray='dialog.partner-gestures[open]';
  const ability='.world__companion-ability:visible';
  const care='.pc .pet-interaction-panel';
  const el=s=>page.locator(s);
  const hit=target=>touch?target.tap():target.click();
  const wait=(fn,arg=null,timeout=15000)=>page.waitForFunction(fn,arg,{timeout}).then(h=>h.dispose());
  const phase=name=>{report.stage=name;};
  const position=()=>page.evaluate(()=>{
    const p=window.__worldPerf;
    return {x:p.x,y:p.y,z:p.z,speed:p.speed,gliding:p.gliding,landing:p.landing,
      jumping:p.jumping,partner:p.partnerId,uid:p.partnerUid,action:p.partnerAction,
      riding:Array.from(document.querySelectorAll('#world-travel-actions button'))
        .find(b=>/伙伴骑行|下坐骑/.test(b.textContent))?.getAttribute('aria-pressed'),
      inert:document.querySelector('.world').inert};
  });
  async function savedWhen(check) {
    const until=Date.now()+13000;
    do {
      const current=await page.evaluate(committed);
      if (current && check(current)) return current;
      await page.waitForTimeout(120);
    } while (Date.now()<until);
    throw Error('IndexedDB save did not reach expected state');
  }
  async function menu() {
    if (await el(dial).getAttribute('aria-expanded')!=='true') await hit(el(dial));
    await el(dial+'[aria-expanded=true]').waitFor();
  }
  async function openRoster() {
    await menu();
    await hit(el('#world-travel-actions .field-crew'));
    await el('.companion-roster:visible').waitFor();
    await wait(()=>document.querySelector('.world').inert);
  }
  async function openGestures() {
    await openRoster();
    await hit(el('.companion-roster:visible button[data-open-gestures=true]'));
    await el(tray).waitFor();
    await wait(()=>document.querySelector('.world').inert &&
      document.querySelector('dialog.partner-gestures:modal')?.contains(document.activeElement));
  }
  async function watch(action,id,pet) {
    phase([action,id,pet?.uid].filter(Boolean).join('/'));
    await page.evaluate(target=>window.__THREE_DEVTOOLS__.partners.watch(target),
      {action,id,tier:report.tier,uid:pet?.uid,shiny:!!pet?.shiny});
  }
  async function end(still=false) {
    await wait(still ? ()=>{
      const rec=window.__THREE_DEVTOOLS__.partners.active;
      if (rec.frames.filter(f=>f.avatar.passed && f.partner.passed).length<6) return false;
      rec.ended=true;
      return true;
    } : ()=>window.__THREE_DEVTOOLS__.partners.active.ended,null,30000);
    await wait(()=>{
      const s=window.__THREE_DEVTOOLS__.partners;
      s.flush();
      return !s.active.pending;
    });
    const record=await page.evaluate(()=>window.__THREE_DEVTOOLS__.partners.active);
    report.actions.push(reviewCue(record));
    return record;
  }
  async function idle() {
    await wait(()=>{
      const p=window.__worldPerf;
      return !p.partnerId && !p.partnerAction && p.partnerUid===null && p.partnerShiny===false &&
        !p.partnerAbility && !p.gliding && !p.landing && p.travellerVisible && p.companionVisible &&
        !document.querySelector('.world__companion-ability[data-assist]');
    },null,20000);
  }
  async function rest(id) {
    await idle();
    await wait(()=>!document.querySelector('.world').inert);
    await page.waitForTimeout(520);
    await watch('rest',id);
    await end(true);
  }
  async function lockedInput() {
    phase('input protection');
    const before=await position();
    assert(before.inert && !before.partner && !before.gliding);
    await page.keyboard.down('w');
    try {
      for (const key of ['j','r','e']) await page.keyboard.press(key);
      await page.waitForTimeout(360);
    } finally { await page.keyboard.up('w'); }
    const after=await position();
    assert(after.inert && !after.partner && !after.gliding && !after.jumping &&
      after.riding===before.riding && !after.action && after.speed<.02);
    const drift=Math.hypot(after.x-before.x,after.z-before.z,after.y-before.y);
    assert(drift<.015,'modal leaked movement');
    assert(await el(tray).isVisible());
    // Hit the same screen location as the underlying flight control while
    // the native modal owns pointer input. A backdrop dismissal is allowed.
    const bounds=await el(ability).first().boundingBox();
    assert(bounds,'no live ability hit target behind gesture tray');
    const x=bounds.x+bounds.width/2, y=bounds.y+bounds.height/2;
    const covered=await page.evaluate(([x,y])=>document.elementFromPoint(x,y)===
      document.querySelector('dialog.partner-gestures[open]'),[x,y]);
    assert(covered,'ability location not covered by modal backdrop');
    if (touch) await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
    await page.waitForTimeout(260);
    const pointer=await position();
    assert(!pointer.gliding && !pointer.partner && !pointer.action && !pointer.jumping &&
      Math.hypot(pointer.x-before.x,pointer.z-before.z)<.015,'backdrop activated the underlying HUD');
    if (!await el(tray).isVisible()) {
      await wait(()=>!document.querySelector('.world').inert);
      await openGestures();
    }
    report.input={pointer:touch?'touch':'mouse',drift,keys:['w','j','r','e']};
  }
  async function restoredInput() {
    phase('return input');
    await wait(()=>{
      const w=document.querySelector('.world');
      return !w.inert && w.contains(document.activeElement);
    });
    const before=await position();
    await page.keyboard.down('w');
    try { await wait(([x,z])=>Math.hypot(window.__worldPerf.x-x,window.__worldPerf.z-z)>.2,
      [before.x,before.z],3500); }
    finally { await page.keyboard.up('w'); }
    const after=await position();
    report.input.resumed=Math.hypot(after.x-before.x,after.z-before.z);
    report.inputProtected=true;
  }
  async function ground() {
    await page.evaluate(()=>window.__worldPlacePlayer(-87,10,Math.PI/2,.11,6));
    await wait(()=>{const p=window.__worldPerf; return !p.gliding && !p.landing &&
      Math.hypot(p.x+87,p.z-10)<.6 && p.speed<.02;});
    await page.waitForTimeout(650);
  }
  async function select(id) {
    phase('party '+id);
    if (await el('.field-party[data-fold=true]').isVisible()) await hit(el('.field-party__fold'));
    const chip=el('.field-pet[data-member="'+id+'"]');
    await hit(chip);
    await el('.field-pet[data-member="'+id+'"][aria-pressed=true]').waitFor();
    await savedWhen(s=>s.active===id);
    await rest(id);
  }
  async function cast(action,id) {
    phase('ready '+id);
    await el('.world__companion-ability:visible:enabled').first().waitFor({timeout:22000});
    const button=el(ability).first();
    await watch(action,id);
    await hit(button);
    await wait(a=>document.querySelector('.world__companion-ability[data-assist="'+a+'"]'),action);
    assert.equal(await button.getAttribute('data-fusion'),null);
    await end();
    if (action==='flight') {
      assert((await position()).gliding,'landed before visible flight');
      if (await el('.field-party[data-fold=true]').isVisible()) await hit(el('.field-party__fold'));
      await hit(el('.field-pet[data-member=echo]'));
      assert.equal(await el('.field-pet[data-member=foundation]').getAttribute('aria-pressed'),'true');
      assert((await position()).gliding,'switch interrupted flight');
      await hit(button);
    }
    await rest(id);
  }
  async function ride(on) {
    phase(on?'mount':'dismount');
    await menu();
    const btn=el('#world-travel-actions button').filter({hasText:/伙伴骑行|下坐骑/});
    assert.equal(await btn.getAttribute('aria-pressed'),String(!on));
    await hit(btn);
    await wait(value=>Array.from(document.querySelectorAll('#world-travel-actions button'))
      .some(b=>/伙伴骑行|下坐骑/.test(b.textContent) && b.getAttribute('aria-pressed')===value),String(on));
    if (!on) return rest('foundation');
    await page.waitForTimeout(700);
    await watch('ride','foundation');
    await end(true);
  }
  async function wildCare() {
    phase('open partner center');
    await menu();
    await hit(el('#world-travel-actions button[aria-label^="伙伴中心"]'));
    await hit(el('.pc__tab[data-page=interact]'));
    const list=el('.pc__selector[aria-label="选择野外伙伴"] .pc__chip');
    await list.first().waitFor();
    assert.equal(await list.count(),2);
    let before=await savedWhen(s=>s.pets.length===2 && s.active==='foundation');
    const records=[];
    for (const [pet,kind] of [[twins[0],'touch'],[twins[1],'feed'],[twins[0],'feed'],[twins[1],'touch']]) {
      const action=kind==='touch'?'pet':'feed';
      phase('select '+pet.uid);
      await hit(list.filter({hasText:pet.nickname}));
      const meter=el(care+' progress[aria-label="野外伙伴亲密度"]');
      await meter.waitFor();
      const initial=before.pets.find(p=>p.uid===pet.uid).affection;
      assert.equal(Number(await meter.getAttribute('value')),initial);
      assert.equal((await el(care+' .pet-care__portrait').getAttribute('data-shiny'))==='true',pet.shiny);
      const section=kind==='touch'?'抚摸':'喂食';
      const choice=el(care+' section[aria-label="'+section+'"] .pet-care__options button:enabled').first();
      const {gain,cost}=await choice.evaluate(readCareOffer);
      assert(gain>0,'care does not offer an affection increase');
      await watch(action,speciesId,pet);
      await hit(choice);
      await wait(({uid,action})=>{
        const p=window.__worldPerf;
        return p.partnerUid===uid && p.partnerAction===action;
      },{uid:pet.uid,action},30000);
      assert.equal(Number(await meter.getAttribute('value')),initial+gain);
      // Exit the last care card and return to the picker while still animating.
      // The transient visitor must finish independently of the card mount.
      if (records.length===3) await hit(el(care).getByRole('button',{name:'返回',exact:true}));
      const rec=await end();
      records.push(rec);
      const after=await savedWhen(s=>s.pets.find(p=>p.uid===pet.uid)?.affection===initial+gain);
      careCheck(before,after,pet.uid,kind,gain,cost);
      report.commits.push({uid:pet.uid,kind,gain,cost,from:initial,to:initial+gain,revision:after.revision});
      before=after;
      if (records.length<4) await hit(el(care).getByRole('button',{name:'返回',exact:true}));
      await list.first().waitFor();
      await wait(()=>{const p=window.__worldPerf;return p.partnerUid===null && p.partnerId===null &&
        !p.partnerAction && !p.partnerShiny && !p.partnerAbility;},null,12000);
    }
    report.tint=[verifyShiny(records[0],records[1]),verifyShiny(records[2],records[3])];
    report.sameSpecies=true;
    const close=el('.dialog:visible:has(.pc) .dialog__head button[aria-label="关闭"]');
    await hit(close);
    await el('.pc__landing').waitFor();
    await hit(close);
    await el('.pc').waitFor({state:'hidden'});
    await rest('foundation');
    return before;
  }
  async function startup() {
    await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
      window.__THREE_DEVTOOLS__.partners.frames>0 && !document.querySelector('.world__loading'),null,130000);
    const session=await page.evaluate(()=>{
      const root=document.querySelector('.world'),probe=window.__THREE_DEVTOOLS__.partners;
      return {tier:root.dataset.assetTier,mode:root.dataset.gameMode,playtest:root.dataset.playtest==='true',
        gpu:probe.gpu,gl:probe.gl,coarse:matchMedia('(pointer:coarse)').matches};
    });
    assert(session.mode==='adventure' && !session.playtest && ['oss','hd-only'].includes(session.tier));
    assert.equal(session.coarse,touch);
    assert(/^WebGL 2/.test(session.gl) && /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(session.gpu)
      && !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(session.gpu),'Hardware WebGL2 required');
    if (report.tier) assert.equal(session.tier,report.tier);
    Object.assign(report,session);
    await ground();
  }
  async function collectErrors() {
    if (!page || page.isClosed()) return;
    const probe=await page.evaluate(()=>{
      const s=window.__THREE_DEVTOOLS__?.partners;
      s?.flush?.();
      return {errors:s?.errors??[],frames:s?.frames??0};
    });
    report.glErrors.push(...probe.errors);
    report.renderedFrames=(report.renderedFrames??0)+probe.frames;
  }
  try {
    server=await preview({configFile:false,build:{outDir:dist},
      preview:{host:'127.0.0.1',port:0,strictPort:true}});
    const origin='http://127.0.0.1:'+server.httpServer.address().port;
    browser=await chromium.launch({channel:'chrome'});
    page=await browser.newPage({viewport,screen:viewport,isMobile:touch,hasTouch:touch,
      deviceScaleFactor:touch?3:1,reducedMotion:'no-preference',
      storageState:{cookies:[],origins:[{origin,localStorage:[{name:'mtlab.game.v1',value:JSON.stringify(save)}]}]}});
    page.setDefaultTimeout(14000);
    page.on('pageerror',e=>report.errors.push(report.stage+' '+e.message.slice(0,350)));
    page.on('console',msg=>{
      if (msg.type()==='error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(msg.text()))
        report.errors.push(report.stage+' '+msg.text().slice(0,350));
    });
    await page.addInitScript(installPartnerProbe);
    await page.goto(origin+'/?playtest=0#/world',{waitUntil:'domcontentloaded'});
    await startup();
    await rest('foundation');
    await openGestures();
    await lockedInput();
    for (const action of ['pet','feed','highFive','cheer']) {
      await watch(action,'foundation');
      const btn=el(tray+' button[data-gesture="'+action+'"]');
      await hit(btn);
      assert.equal(await btn.getAttribute('data-last'),'true');
      await end();
      await idle();
    }
    await hit(el(tray+' button[aria-label="结束互动"]'));
    await rest('foundation');
    await restoredInput();
    await ground();
    await ride(true);
    await ride(false);
    await cast('flight','foundation');
    await ground();
    await select('echo');
    await cast('assist','echo');
    await select('moss');
    await cast('guard','moss');
    await select('foundation');
    if (report.tier==='oss') {
      const bodies=['assist','guard'].map(a=>report.actions.find(c=>c.action===a).body);
      assert(bodies.every(Boolean) && bodies[0]!==bodies[1],'party switch retained the previous body');
    }
    const committedCare=await wildCare();
    await collectErrors();
    phase('reload saved adventure');
    await page.reload({waitUntil:'domcontentloaded'});
    await startup();
    await rest('foundation');
    const loaded=await savedWhen(s=>s.active==='foundation');
    assert.deepEqual(loaded.pets,committedCare.pets);
    await menu();
    await hit(el('#world-travel-actions button[aria-label^="伙伴中心"]'));
    await hit(el('.pc__tab[data-page=interact]'));
    for (const pet of twins) {
      const item=el('.pc__selector[aria-label="选择野外伙伴"] .pc__chip').filter({hasText:pet.nickname});
      const text=await item.innerText();
      assert(text.includes('亲密度 '+loaded.pets.find(x=>x.uid===pet.uid).affection));
      assert.equal(text.includes('异色'),pet.shiny);
    }
    report.persisted=true;
    report.restored=true;
    report.independent=report.actions.every(a=>a.simultaneous>=2);
    await collectErrors();
    gate(report);
    phase('complete');
  } catch(error) {
    if (page && !page.isClosed()) {
      report.position=await position().catch(()=>null);
      report.probe=await page.evaluate(()=>{
        const r=window.__THREE_DEVTOOLS__?.partners?.active;
        if (!r) return null;
        const n=r.frames.length;
        return {action:r.action,id:r.id,uid:r.uid,frames:n,pending:r.pending,misses:r.misses,
          evidence:[r.frames[0],r.frames[Math.floor(n/2)],r.frames.at(-1)]};
      }).catch(()=>null);
      await collectErrors().catch(()=>{});
    }
    throw error;
  } finally {
    try { await browser?.close(); } finally { await server?.close(); }
  }
}

// Replay the serialized renderer hooks with real Three meshes and a CPU query
// double. No DOM, WebGL context, Vite or Playwright is needed for this path.
async function selfTest(report) {
  const T=await import('three');
  const previous=globalThis.window;
  globalThis.window={};
  const original=globalThis.window;
  try {
    installPartnerProbe();
    const bus=original.__THREE_DEVTOOLS__,probe=bus.partners;
    const gl={RENDERER:1,VERSION:2,ANY_SAMPLES_PASSED:3,QUERY_RESULT_AVAILABLE:4,QUERY_RESULT:5,
      NO_ERROR:0,getError:()=>0,getExtension:()=>null,isContextLost:()=>false,getParameter:()=>'CPU',
      createQuery:()=>({}),beginQuery(){},endQuery(){},deleteQuery(){},getQueryParameter:()=>true};
    const rt={width:512,height:512,texture:{type:1016},depthTexture:{}};
    const r={isWebGLRenderer:true,getContext:()=>gl,getRenderTarget:()=>rt,
      domElement:{...rt,matches:()=>true,addEventListener(){}},info:{render:{calls:0}},
      render(scene,camera) {
        scene.traverseVisible(m=>{if (m.isMesh) this.renderBufferDirect(camera,scene,m.geometry,m.material,m);});
      },renderBufferDirect(){ this.info.render.calls++; }};
    bus.dispatchEvent(Object.assign(new Event('observe'),{detail:r}));
    const camera=new T.PerspectiveCamera();
    const group=(parent,name)=>{
      const node=new T.Group(); node.name=name; parent.add(node); return node;
    };
    function replay(tier,action,id,pet,fault) {
      const hd=tier==='hd-only';
      const scene=new T.Scene(),actor=group(scene,'player-adventurer');
      actor.position.set(-87,9,10);
      actor.rotation.y=Math.PI/2;
      const avatar=group(actor,'adventurer_asset');
      avatar.userData.appearance='rowan';
      const hips=group(avatar,'hips'),left=group(avatar,hd?'spare':'hand_l');
      const right=group(avatar,hd?'socket_weapon':'spare');
      const partner=group(actor,pet?'visiting-partner':id==='foundation'?'foundation-companion':'model-companion');
      const still=action==='rest' || action==='ride';
      function body(parent,entity,variant=false) {
        const geo=new T.BoxGeometry(.24,.24,.24);
        const paint=new T.MeshBasicMaterial();
        let mesh;
        const count=geo.attributes.position.count;
        const base=[.2,.4,.6],rgb=[.512,.232,.44];
        if (!hd) geo.setAttribute('color',new T.Uint8BufferAttribute(Array(count)
          .fill(variant?rgb:base).flat().map(x=>Math.round(255*x)),3,true));
        if (hd || entity===speciesId) {
          const rig=hd?group(parent,'hd-'+entity):parent;
          geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(new Uint16Array(count*4),4));
          geo.setAttribute('skinWeight',new T.Float32BufferAttribute(Array(count).fill([1,0,0,0]).flat(),4));
          mesh=new T.SkinnedMesh(geo,paint);
          if (hd) mesh.userData.hdEntity=entity;
          paint.uniforms={diffuse:{value:new T.Color(...(variant?[.288,.296,.672]:base))}};
          const joint=new T.Bone();
          rig.add(mesh); mesh.add(joint); mesh.bind(new T.Skeleton([joint]));
        } else {
          mesh=new T.Mesh(geo,paint);
          mesh.name='familiar-body';
          parent.add(mesh);
        }
        return mesh;
      }
      body(hd?avatar:hips,'rowan');
      // Tight wrist clusters on the HD bind pose, a direct child mesh on OSS.
      // Leave a separate body draw, including when the acting hand is hidden.
      const forearm=group(avatar,hd?'forearm_l':'forearm_r');
      const wrist=new T.Bone();
      wrist.name=hd?'hand_l':'hand_r';
      forearm.add(wrist);
      forearm.position.y=.4;
      wrist.position.y=-.4;
      const geometry=new T.BoxGeometry(.08,.08,.08);
      const paint=new T.MeshBasicMaterial();
      let hand;
      if (hd) {
        group(wrist,'socket_offhand');
        const count=geometry.attributes.position.count;
        geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(new Uint16Array(count*4),4));
        geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(Array(count).fill([1,0,0,0]).flat(),4));
        hand=new T.SkinnedMesh(geometry,paint);
        hand.userData.hdEntity='rowan';
        avatar.getObjectByName('hd-rowan').add(hand);
        scene.updateMatrixWorld(true);
        hand.bind(new T.Skeleton([wrist]));
      } else {
        hand=new T.Mesh(geometry,paint);
        wrist.add(hand);
      }
      if (fault==='wrong-hand') {
        if (hd) wrist.name='hand_r';
        else left.add(hand);
      }
      if (fault==='hidden') hand.visible=false;
      const mesh=body(partner,id,pet?.shiny);
      mesh.position.set(pet?-.67:0,.89,0);
      if (hd) mesh.skeleton.bones[0].name=action==='highFive'?'paw_fl':'head';
      else if (!pet && id==='foundation') {
        if (action==='highFive') group(partner,'starter-right-wing').add(mesh);
        else mesh.name='starter-mask';
      }
      if (fault==='hidden-target') mesh.visible=false;
      if (fault==='excluded') mesh.geometry.setDrawRange(0,3);
      camera.position.set(-92,10,10);
      camera.lookAt(fault==='offscreen'?-97:-87,10,10);
      camera.updateMatrixWorld(true);
      const seat=group(avatar,'hd-attachment-socket_seat');
      const saddle=group(partner,hd?'hd-attachment-socket_saddle':'starter-saddle');
      saddle.position.y=hd?1:0;
      const limb=hd?mesh.skeleton.bones[0]:group(partner,'starter-left-wing');
      hips.position.y=1.105;
      seat.position.set(0,1,.2);
      probe.watch({id,tier,action,uid:pet?.uid,shiny:!!pet?.shiny});
      for (const phase of [.04,.2,.35,.5,.65,.8,.94]) {
        original.__worldPerf={partnerId:still?null:id,partnerUid:pet?.uid??null,partnerShiny:!!pet?.shiny,
          partnerAction:still||action==='flight'?null:action,partnerAbility:still?null:action,partnerPhase:phase,
          x:phase*21,z:0,
          gliding:action==='flight',travellerVisible:true,companionVisible:true};
        const move=Math.min(1,Math.sin(phase*Math.PI)*1.55);
        if (action==='ride') partner.position.set(0,0,.2);
        else if (action==='flight') {
          partner.position.set(0,0,.2);
          limb.rotation.x=.36*move;
        }
        else if (still) partner.position.set(2.05,0,.45);
        else partner.position.set((pet?1.6:1)-.5*move,0,.2);
        if (fault==='wrong-side') partner.position.x-=1.35;
        scene.updateMatrixWorld(true);
        const point=mesh.getVertexPosition(0,new T.Vector3());
        if (pet) {
          point.set(0,0,0);
          // Exercise centroids and arbitrary interior contact points.
          const weights=pet.shiny?[.21,.32,.47]:[1/3,1/3,1/3];
          for(let i=0;i<3;i++) point.addScaledVector(
            mesh.getVertexPosition(mesh.geometry.index.getX(24+i),new T.Vector3()),weights[i]);
        }
        const aim=point.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(actor.matrixWorld.clone().invert());
        const gap=fault==='far'?.045:action==='feed'?.009:.004;
        forearm.position.copy(aim).add(new T.Vector3(0,.4,.04+gap));
        if (hd) right.position.set(-.25+.12*move,1,0);
        else left.position.copy(aim).add(new T.Vector3(action==='flight'?.11*move:0,0,.04+gap));
        if (fault==='stale') point.z+=.000002;
        if (fault==='outside') point.x+=.30;
        if (fault!=='absent') partner.userData.partnerContact={target:mesh.uuid,point,
          ...(pet?{triangle:24}:{vertex:0})};
        scene.updateMatrixWorld(true);
        r.render(scene,camera);
      }
      if (still) probe.active.ended=true;
      else {
        original.__worldPerf.partnerAction=null;
        r.render(scene,camera);
      }
      probe.flush();
      return probe.active;
    }
    let positive=0,negative=0;
    const reject=fn=>{assert.throws(fn);negative++;};
    for (const tier of ['oss','hd-only']) {
      const script=['rest','ride','pet','feed','highFive','cheer','flight','guard','assist'].map(action=>
        replay(tier,action,action==='guard'?'moss':action==='assist'?'echo':'foundation'));
      for (const pet of twins) for (const action of ['pet','feed']) script.push(replay(tier,action,speciesId,pet));
      script.splice(2,0,replay(tier,'rest','foundation'));
      const actions=script.map(reviewCue);
      for (const a of actions.filter(c=>['pet','feed','highFive'].includes(c.action))) {
        assert.equal(a.contact.medianMm,a.action==='feed'?9:4);
        if (a.uid) assert(a.rootRadius>1);
      }
      positive+=actions.length;
      const normal=script.find(c=>c.uid===twins[0].uid),rare=script.find(c=>c.uid===twins[1].uid);
      assert.equal(verifyShiny(normal,rare).source,tier==='oss'?'vertexColor':'diffuse');
      const clean={actions,tier,profile:'desktop',errors:[],glErrors:[],independent:true,restored:true,
        inputProtected:true,sameSpecies:true,persisted:true};
      gate(clean);
      reject(()=>gate({...clean,actions:actions.filter(a=>a.action!=='assist')}));
      reject(()=>gate({...clean,actions:actions.filter((_,i)=>i!==2)}));
      reject(()=>gate({...clean,actions:actions.map(c=>c.action==='rest'?{...c,scale:.55}:c)}));
      reject(()=>gate({...clean,actions:actions.map(c=>c.action==='flight'?{...c,scale:.74}:c)}));
      for (const breakRide of [
        f=>{f.mount.fill(0);},f=>{f.seat[1]=.6;},f=>{f.gliding=false;},
        f=>{f.pet[0]=2;},f=>{f.distance=1;},f=>{f.landing=true;},
      ]) {
        const unmounted=structuredClone(script.find(c=>c.action==='flight'));
        unmounted.frames.forEach(breakRide);
        reject(()=>reviewCue(unmounted));
      }
      const warped=structuredClone(script[1]);
      warped.frames[2].axes[1]*=.99;
      reject(()=>reviewCue(warped));
      reject(()=>verifyShiny(normal,{...rare,uid:normal.uid}));
      reject(()=>verifyShiny(normal,{...rare,colors:normal.colors}));
      for (const change of [
        f=>{f.partner.passed=0;},f=>{f.avatar.passed=0;},f=>{f.siblings=false;},
        f=>{f.hands=[0,0,0,0,0,0];},f=>{if (f.contact) f.contact.gap=.06;},
        f=>{if (f.contact) f.contact.aim=.06;},
        f=>{if (f.contact) f.contact.handDraw.passed=false;},
        f=>{if (f.contact) f.contact.targetDraw.passed=false;},f=>{f.partner.skinned=!f.partner.skinned;},
        f=>{f.uid='wrong';},f=>{f.shiny=true;},f=>{f.pet=[0,0,0];f.turn=[0,0,0,1];},
      ]) {
        const altered=structuredClone(normal);
        altered.frames.forEach(change);
        reject(()=>reviewCue(altered));
      }
      for (const fault of ['wrong-hand','hidden','hidden-target','wrong-side','offscreen','absent','far','excluded','stale','outside']) {
        const broken=replay(tier,'pet',speciesId,twins[0],fault);
        reject(()=>reviewCue(broken));
      }
      const ride=structuredClone(script[1]);
      ride.frames.forEach(f=>{f.seat[1]=.6;});
      reject(()=>reviewCue(ride));
    }
    const pets=twins.map(({uid,shiny,speciesId,affection})=>({uid,shiny,speciesId,affection,touch:0,feed:0}));
    const next=structuredClone(pets);
    next[0].affection+=2;
    next[0].touch++;
    const offer=(name,gain,price)=>{
      const nodes=[{nodeType:3,textContent:name},{nodeType:3,textContent:' +'+gain}];
      const detail={nodeType:1,textContent:price,parentElement:{childNodes:nodes}};
      nodes.push(detail);
      return {textContent:nodes.map(n=>n.textContent).join(''),querySelector:()=>detail};
    };
    const berry=offer('甜浆果',4,'6 碎片');
    assert.equal(berry.textContent,'甜浆果 +46 碎片');
    assert.deepEqual(readCareOffer(berry),{gain:4,cost:6});
    assert.deepEqual(readCareOffer(offer('摸头',2,'不消耗碎片')),{gain:2,cost:0});
    assert.deepEqual(readCareOffer(offer('星屿果冻',14,'26 碎片')),{gain:14,cost:26});
    const fed=structuredClone(pets);
    fed[1].affection+=4;
    fed[1].feed++;
    careCheck({cores:600,pets},{cores:594,active:'foundation',pets:fed},pets[1].uid,'feed',4,6);
    reject(()=>careCheck({cores:600,pets},{cores:600,active:'foundation',pets:fed},pets[1].uid,'feed',4,6));
    careCheck({cores:600,pets},{cores:600,active:'foundation',pets:next},pets[0].uid,'touch',2,0);
    next[1].affection+=2;
    reject(()=>careCheck({cores:600,pets},{cores:600,active:'foundation',pets:next},pets[0].uid,'touch',2,0));
    assert.deepEqual(probe.errors,[]);
    Object.assign(report,{positive,negative,syntheticFrames:probe.frames,stage:'CPU replay'});
  } finally {
    if (previous===undefined) delete globalThis.window;
    else globalThis.window=previous;
  }
}

const args=process.argv.slice(2);
const cpu=args[0]==='--self-test';
const output=cpu?(args[1]==='--json'?args[2]:undefined):args[1];
const report={ok:false,stage:'boot',profile:cpu?'self-test':args[2],started:new Date().toISOString(),
  errors:[],glErrors:[],actions:[],commits:[]};
try {
  if (cpu) {
    assert(args.length===1 || (args.length===3 && output),'--self-test [--json REPORT.json]');
    await selfTest(report);
  } else {
    assert(args.length===3 && output && ['desktop','touch'].includes(report.profile),
      'node scripts/qa/partner-actions-live.mjs DIST REPORT.json desktop|touch');
    await live(report,resolve(args[0]));
  }
  report.ok=true;
} catch (error) {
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
