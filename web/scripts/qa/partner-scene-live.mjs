// node scripts/qa/partner-scene-live.mjs DIST REPORT.json [desktop|touch|both] [oss|hd-only]
// Run on the built adventure, with real input and the normal animation clock.
// The save fixture unlocks companions. Only travel between test sites is shortened.
import assert from 'node:assert/strict';
import {access,mkdir,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {installPartnerProbe,reviewCue} from './partner-actions-probe.mjs';

const gestures=['pet','feed','highFive','cheer'];
const scripts={
  recall:{seconds:2.18,stages:['signal','gather','return','settle'],starts:[0,.32,1.15,1.85],cut:1.34},
  call:{seconds:2.40,stages:['windup','cast','bloom','settle'],starts:[0,.46,1.04,1.62],cut:.62},
  spray:{seconds:5,stages:['watch','turn','charge','spray','recover','join'],starts:[0,.42,1.08,1.72,3.72,4.32],cut:2.07},
  plunge:{seconds:5.52,stages:['watch','turn','run','leap','splash','return','join'],starts:[0,.42,1.02,1.84,2.58,3.42,4.90],cut:2.84},
};
const save={xp:500,cores:600,companions:{foundation:1,moss:1,echo:1},
  activeCompanion:'foundation',travellerId:'rowan'};
const tray='dialog.partner-gestures[open]';
const gap=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const round=n=>+n.toFixed(4);

// Attach to the same final-size HDR colour pass as partner-actions-live.
// Pair actual submissions with the read-only simulation status. Depth queries
// on the scene effects confirm visible fragments without reading back pixels.
function installSceneObserver() {
  const bus=window.__THREE_DEVTOOLS__;
  const state=bus.scenes={last:null,record:null,pending:0,contacts:[]};
  state.arm=(action,id,tier)=>{
    state.record={action,id,tier,travel:state.travel,before:state.last,frames:[],clicks:[],downs:[]};
  };
  // Quick taps call the button synchronously from the trusted touchend.
  // Only accept that exact release, on the same button, while it is being
  // dispatched. An unrelated click() (even on the next microtask) is invalid.
  let releasing;
  document.addEventListener('touchend',e=>{ if (e.isTrusted) releasing=e; },true);
  document.addEventListener('touchend',()=>{releasing=undefined;});
  for(const event of ['pointerdown','click'])document.addEventListener(event,e=>{
    if(!(e.target instanceof Element))return;
    const button=e.target.closest('button');
    if(!button)return;
    if(!e.isTrusted && !(event==='click' && e.detail===0 &&
      releasing?.eventPhase===Event.CAPTURING_PHASE &&
      Array.from(releasing.changedTouches).some(t=>button.contains(t.target))))return;
    const action=button.dataset.scene;
    if(event==='click' && button.dataset.openGestures==='true')state.travel=state.last;
    if(event==='pointerdown' && (action || button.dataset.gesture || button.dataset.openGestures)) {
      state.contacts.push([action || button.dataset.gesture || 'open',e.pointerType]);
    }
    const r=state.record;
    if(r && action===r.action) {
      if(event==='click'){
        r.before=state.last;
        r.clicks.push(performance.now());
      }
      else r.downs.push(e.pointerType);
    }
  },true);

  bus.addEventListener('observe',({detail:renderer})=>{
    if(!renderer?.isWebGLRenderer)return;
    const original=renderer.render, direct=renderer.renderBufferDirect;
    let pass,gl,record,avatar,pet,owners;
    const queries=[];
    function drain() {
      for(let i=queries.length-1;i>=0;i--) {
        const [q,frame]=queries[i];
        if(!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))continue;
        if(gl.getQueryParameter(q,gl.QUERY_RESULT))frame.samples++;
        gl.deleteQuery(q);
        queries.splice(i,1);
        state.pending--;
      }
    }
    const world=o=>o.matrixWorld.elements.slice(12,15);
    const under=(mesh,parent)=>{
      for(let n=mesh;n;n=n.parent)if(n===parent)return true;
      return false;
    };
    renderer.renderBufferDirect=function(camera,scene,g,material,mesh) {
      if(!pass || pass.camera!==camera || pass.target!==renderer.getRenderTarget() ||
        !mesh.isMesh || !material.visible || material.colorWrite===false || material.opacity===0)
        return direct.apply(this,arguments);
      const {frame}=pass;
      const fx=mesh.name==='wind-seed'?'wind':mesh.name==='shore-water'?'water':null;
      let side=fx??owners.get(mesh);
      if(side===undefined) {
        side=!!mesh.isSkinnedMesh!==(record.tier==='hd-only') ? null :
          under(mesh,avatar)?'heroDraws':under(mesh,pet)?'petDraws':null;
        owners.set(mesh,side);
      }
      if(!side)return direct.apply(this,arguments);
      const q=fx && state.pending<16 ? gl.createQuery() : null;
      if(q)gl.beginQuery(gl.ANY_SAMPLES_PASSED,q);
      const before=renderer.info.render.calls;
      let result;
      try {result=direct.apply(this,arguments);}
      finally {if(q)gl.endQuery(gl.ANY_SAMPLES_PASSED);}
      if(renderer.info.render.calls>before) {
        frame[side]++;
        if(q){queries.push([q,frame]);state.pending++;}
      } else if(q)gl.deleteQuery(q);
      return result;
    };
    renderer.render=function(scene,camera) {
      const target=renderer.getRenderTarget();
      if(!camera.isPerspectiveCamera || !target?.depthTexture || target.texture.type!==1016 ||
        !renderer.domElement.matches('.world__canvas canvas') ||
        target.width!==renderer.domElement.width || target.height!==renderer.domElement.height)
        return original.apply(this,arguments);
      gl??=renderer.getContext();
      drain();
      const p=window.__worldPerf,s=p?.partnerScene;
      if(!s)return original.apply(this,arguments);
      if(record!==state.record) {
        record=state.record;
        if(record) {
          const owner=scene.getObjectByName('player-adventurer');
          avatar=owner?.getObjectByName('adventurer_asset');
          pet=owner?.getObjectByName(record.id==='foundation'?'foundation-companion':'model-companion');
          owners=new WeakMap();
        }
      }
      const frame={
        action:s.action,stage:s.stage,phase:s.phase,jet:s.jet,splash:s.splash,resting:s.resting,
        visible:p.companionVisible,traveller:p.travellerVisible,ability:p.partnerAbility,
        feet:[p.x,p.y,p.z],speed:p.speed,heading:p.heading,fov:p.fov,
        moving:p.jumping||p.gliding||p.landing,gesture:p.partnerAction,
        heroDraws:0,petDraws:0,wind:0,water:0,samples:0,
      };
      const capturing=record?.clicks.length && record.frames.length<2000;
      if(capturing)pass={camera,target,frame};
      let result;
      try {result=original.apply(this,arguments);}
      finally {pass=null;}
      frame.at=performance.now();
      frame.index=bus.partners.frames;
      frame.eye=world(camera);
      frame.z=camera.matrixWorld.elements.slice(8,11);
      frame.modal=!!document.querySelector('dialog.partner-gestures:modal') &&
        !!document.querySelector('.world')?.inert;
      state.last=frame;
      if(state.returning?.length<600)state.returning.push(frame);
      if(capturing) {
        if(pet) {
          frame.pet=world(pet);
          frame.turn=pet.quaternion.toArray();
          frame.scale=pet.scale.toArray();
        }
        let handL,handR,wrist;
        const hd=record.tier==='hd-only';
        avatar?.traverseVisible(bone=>{
          if(bone.name===(hd?'socket_offhand':'hand_l'))handL??=bone;
          if(bone.name==='hand_l')wrist??=bone;
          if(bone.name===(hd?'socket_weapon':'hand_r'))handR??=bone;
        });
        handL??=wrist;
        if(handL && handR)frame.hands=[...world(handL),...world(handR)];
        record.frames.push(frame);
      }
      return result;
    };
  });
}

function checkIdle(frame,resting) {
  assert.equal(frame.action,null,'scene still active');
  assert.equal(frame.resting,resting,'rest state');
  assert.equal(frame.stage,resting?'resting':'idle');
  assert.equal(frame.phase,0);
  assert.equal(frame.visible,!resting,'follower visibility');
  assert.equal(frame.jet,0);
  assert.equal(frame.splash,0);
  assert(frame.traveller && !frame.ability && !frame.moving && !frame.gesture,'input leaked into travel');
  assert(!frame.wind && !frame.water,'effect survived the scene');
}

function travelLens(frame,travel,stage) {
  assert(travel && !travel.modal,'no pre-dialog travel view');
  const eye=gap(frame.eye,travel.eye),turn=gap(frame.z,travel.z),fov=Math.abs(frame.fov-travel.fov);
  assert(eye<.18 && turn<.04 && fov<.08,'camera did not return to the travel lens '+stage+' '+[eye,turn,fov]);
  return [eye,turn,fov].map(round);
}

function review(record,mode,pointer) {
  const {action,id,clicks,downs,before,frames,travel}=record;
  const spec=scripts[action];
  const cancelled=mode==='cancel', dry=mode==='dry';
  const rest=mode==='complete' && action==='recall';
  assert.deepEqual(downs,[pointer],'scene input did not come from the requested device');
  assert.equal(clicks.length,1,'one tap must result in one click');
  assert(frames.length>=4 && frames.length<2000,'missing or unbounded scene frames');
  checkIdle(before,action==='call');
  assert(before.modal && travel && !travel.modal,'missing travel to tray transition');
  const active=frames.filter(f=>f.action===action);
  const after=frames.at(-1);
  checkIdle(after,rest);
  const drift=Math.max(...frames.map(f=>gap(f.feet,before.feet)));
  assert(drift<.015 && frames.every(f=>!f.moving && !f.ability && !f.gesture && f.speed<.03),
    'modal leaked movement or combat input');
  const baseline={action,id,mode,frames:frames.length,drift:round(drift)};
  if(dry) {
    assert(frames.every(f=>f.action===null && !f.jet && !f.splash && !f.water && !f.wind &&
      f.modal && f.visible && !f.resting),'an invalid shore action started');
    assert(after.at-clicks[0]>=450 && frames.some(f=>f.petDraws>0 && f.heroDraws>0));
    return baseline;
  }
  const first=active[0], last=active.at(-1);
  assert(first && last && first.at-clicks[0]<1000 && first.phase<.14,'missing start of '+action);
  const exit=frames[frames.indexOf(last)+1];
  assert(exit && frames.slice(frames.indexOf(first),frames.indexOf(exit)).length===active.length,
    'interrupted or replayed scene');
  assert(frames.every(f=>f.action===action || f.action===null),'another scene started');
  assert(active.every((f,i)=>f.modal && f.traveller && !f.resting && f.heroDraws>0 && f.hands?.length===6 &&
    [f.at,f.phase,f.jet,f.splash,...f.eye,...f.z,...f.pet,...f.turn,...f.scale].every(Number.isFinite) &&
    f.phase>=0 && f.phase<=1 && (!i || (f.phase>=active[i-1].phase && f.at>active[i-1].at)) &&
    f.scale.every(x=>Math.abs(x-1)<1e-6)),'invalid camera, rig scale, actor or simulation clock');
  const stages=[...new Set(active.map(f=>f.stage))];
  assert.deepEqual(stages,cancelled?spec.stages.slice(0,stages.length):spec.stages,'stage coverage '+action);
  for(const f of active) {
    const index=spec.stages.indexOf(f.stage), seconds=f.phase*spec.seconds;
    assert(index>=0 && seconds>=spec.starts[index]-.025 &&
      seconds<=(spec.starts[index+1]??spec.seconds)+.025,'wrong stage timing '+f.stage);
    assert(f.jet>=0 && f.jet<=1 && f.splash>=0 && f.splash<=1);
    if(f.jet)assert(action==='spray' && f.stage==='spray','jet outside spray');
    if(f.splash)assert(action==='plunge' && f.stage==='splash','splash outside landing');
  }
  const intervals=active.slice(1).map((f,i)=>f.at-active[i].at).sort((a,b)=>a-b);
  const fps=1000*intervals.length/(last.at-first.at);
  const elapsed=(exit.at-first.at)/1000+first.phase*spec.seconds;
  const p95=intervals[Math.floor(.95*intervals.length)];
  assert(Number.isFinite(fps) && fps>0 && p95>0);
  if(cancelled) {
    assert(last.phase*spec.seconds>=spec.cut-.02 && last.phase<.96 && !after.modal,
      'cancel missed the intended action');
  } else {
    assert(last.phase>.89 && after.modal,'tray or completion lost');
    assert(Math.abs(elapsed-spec.seconds)<Math.max(.22,.12*spec.seconds),
      action+' expected '+spec.seconds+'s, measured '+elapsed+'s at '+fps+' FPS');
  }
  const eyeTravel=Math.max(...active.map(f=>gap(f.eye,before.eye)));
  const turn=Math.max(...active.map(f=>gap(f.z,before.z)));
  assert(eyeTravel>.10 || turn>.06,'camera never framed the action');
  // Check the actual handoff, including its first frame. A completed
  // non-resting action starts the idle framing again on the following tick.
  const entry=frames[frames.indexOf(first)-1]??before;
  const step=first.phase*spec.seconds;
  const entryShift=gap(first.eye,entry.eye),entryTurn=gap(first.z,entry.z);
  assert(entryShift<.18+18*step && entryTurn<.04+Math.PI*step &&
    Math.abs(first.fov-entry.fov)<.08,'jump from the tray into '+action);
  baseline.entry=[round(entryShift),round(entryTurn)];
  // A cancelled action closes the tray. Its camera follows an orbit to
  // the original travel lens. Natural completions still release it now.
  baseline.restore=travelLens(cancelled?after:exit,travel,'action exit');
  if(cancelled||rest)travelLens(after,travel,cancelled?'cancel':'resting');
  else {
    assert(exit.modal && after.modal && !after.resting,'idle tray did not resume');
    baseline.trayReturn=round(gap(after.eye,exit.eye));
  }
  const calls=action==='recall'||action==='call';
  const visible=active.filter(f=>f.visible && f.petDraws>0);
  const fx=active.filter(f=>(calls?f.wind:f.water)>0 && f.samples>0);
  assert(fx.length>0 && active.every(f=>!(calls?f.water:f.wind)),'missing or mixed effect geometry');
  if(calls) {
    const end=action==='recall'?1.10:1.11;
    const beforeSwitch=active.filter(f=>f.phase*spec.seconds<end-.09);
    const afterSwitch=active.filter(f=>f.phase*spec.seconds>end+.09);
    const shown=f=>f.visible && f.petDraws>0;
    const hidden=f=>!f.visible && !f.petDraws;
    assert(beforeSwitch.length && beforeSwitch.every(action==='recall'?shown:hidden),'wrong initial visibility');
    if(!cancelled || action==='recall')assert(afterSwitch.length && afterSwitch.every(action==='recall'?hidden:shown),
      'companion visibility did not switch');
  } else {
    assert(visible.length>=2 && active.some(f=>f.stage==='watch' && f.petDraws>0),'shore actor not drawn');
    const impulse=action==='spray'?'jet':'splash';
    assert(Math.max(...active.map(f=>f[impulse]))>.6 && fx.some(f=>f[impulse]>.2),
      'no visible crest during '+action);
    if(action==='spray' && !cancelled) {
      const jets=active.filter(f=>f.jet>0);
      const seconds=(jets.at(-1).at-jets[0].at)/1000;
      assert(seconds>1.72 && seconds<2.32,'water stream did not last two seconds');
      baseline.jetSeconds=round(seconds);
    }
    if(action==='plunge') {
      const height=stage=>active.filter(f=>f.stage===stage).map(f=>f.pet[1]);
      const drop=Math.max(...height('leap'))-Math.min(...height('splash'));
      assert(drop>.26,'no actual descent into the water');
      baseline.drop=round(drop);
    }
  }
  const handTravel=Math.max(...active.map(f=>gap(f.hands,first.hands)));
  const petTravel=Math.max(...active.map(f=>gap(f.pet,first.pet)));
  assert(Number.isFinite(handTravel) && handTravel>.032 && Number.isFinite(petTravel),'traveller hand pose frozen');
  if(action==='plunge')assert(petTravel>1,'partner did not leave the bank');
  if(!calls)assert(petTravel>.03 || active.some(f=>gap(f.turn,first.turn)>.05),'static shore partner');
  return {...baseline,stages,seconds:round(elapsed),fps:round(fps),p95ms:round(p95),lastPhase:round(last.phase),
    eyeTravel:round(eyeTravel),turn:round(turn),handTravel:round(handTravel),petTravel:round(petTravel),
    visibleFrames:visible.length,effectFrames:fx.length,resting:after.resting};
}

async function exercise(browser,origin,run,expectedTier) {
  const touch=run.profile==='touch',pointer=touch?'touch':'mouse';
  const viewport=run.viewport=touch?{width:932,height:430}:{width:1920,height:1080};
  const context=await browser.newContext({viewport,screen:viewport,isMobile:touch,hasTouch:touch,
    deviceScaleFactor:touch?3:1,reducedMotion:'no-preference',
    storageState:{cookies:[],origins:[{origin,localStorage:[{name:'mtlab.game.v1',value:JSON.stringify(save)}]}]}});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  const cdp=touch?await context.newCDPSession(page):null;
  const at=stage=>{run.stage=stage;};
  const error=text=>run.errors.push(run.stage+' '+text.slice(0,400));
  page.on('pageerror',e=>error(e.message));
  page.on('console',m=>{
    if(m.type()==='error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))error(m.text());
  });
  const el=s=>page.locator(s);
  const hit=target=>touch?target.tap():target.click();
  const wait=(fn,arg=null,timeout=15000)=>page.waitForFunction(fn,arg,{timeout}).then(h=>h.dispose());
  const now=()=>page.evaluate(()=>window.__THREE_DEVTOOLS__.scenes.last);
  const sceneButton=action=>el(tray+' button[data-scene="'+action+'"]');
  const dial=el('.world__travel-toggle');
  let companion='foundation';
  async function idle(resting=false) {
    await wait(rest=>{
      const s=window.__THREE_DEVTOOLS__.scenes.last;
      return s?.action===null && s.resting===rest && s.visible===!rest && s.traveller &&
        !s.ability && !s.gesture && !s.moving && s.speed<.03 && !s.jet && !s.splash;
    },resting,20000);
    checkIdle(await now(),resting);
  }
  async function menu() {
    if(await dial.getAttribute('aria-expanded')!=='true')await hit(dial);
    await el('.world__travel-toggle[aria-expanded=true]').waitFor();
  }
  async function theme() {
    at('switch theme');
    const from=await page.evaluate(()=>document.documentElement.dataset.theme);
    assert(['dark','light'].includes(from));
    await menu();
    await hit(el('#world-travel-actions button[aria-label="切换界面主题"]'));
    const to=from==='dark'?'light':'dark';
    await wait(value=>document.documentElement.dataset.theme===value,to);
    if(await dial.getAttribute('aria-expanded')==='true')await hit(dial);
    run.themes.push({from,to});
  }
  async function place(x,z,yaw) {
    at('walkable position '+x+','+z);
    await page.evaluate(([x,z,yaw])=>window.__worldPlacePlayer(x,z,yaw,.11,6),[x,z,yaw]);
    await wait(([x,z])=>{
      const p=window.__worldPerf;
      return !p.gliding && !p.landing && p.immersion<.54 && Math.hypot(p.x-x,p.z-z)<.6 && p.speed<.02;
    },[x,z]);
    await page.waitForTimeout(650);
    await idle();
    const frame=await now();
    assert(Math.hypot(frame.feet[0]-x,frame.feet[2]-z)<.6);
    assert(Math.abs(Math.sin((frame.heading-yaw)/2))<.025,'wrong approach direction');
    run.locations.push({id:companion,feet:frame.feet,heading:frame.heading});
  }
  async function controls(resting) {
    await sceneButton(resting?'call':'recall').waitFor();
    const buttons=await el(tray+' button').evaluateAll(nodes=>nodes.map(b=>{
      const r=b.getBoundingClientRect();
      return {key:b.dataset.gesture??b.dataset.scene??b.getAttribute('aria-label'),disabled:b.disabled,
        width:r.width,height:r.height,inside:r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight,
        reachable:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
    }));
    assert.deepEqual(buttons.map(b=>b.key),[...gestures,resting?'call':'recall','spray','plunge','结束互动']);
    for(const b of buttons) {
      assert.equal(b.disabled,resting && !['call','结束互动'].includes(b.key),b.key+' availability');
      assert(b.inside && b.width>=44 && b.height>=44 && (b.disabled||b.reachable),JSON.stringify(b));
    }
    run.minButton=Math.min(run.minButton,...buttons.map(b=>Math.min(b.width,b.height)));
  }
  async function open(resting=false) {
    at('open gestures '+companion);
    await menu();
    await hit(el('#world-travel-actions .field-crew'));
    await el('.companion-roster:visible').waitFor();
    await hit(el('.companion-roster:visible button[data-open-gestures=true]'));
    await el(tray).waitFor();
    await wait(()=>document.querySelector('.world').inert &&
      document.querySelector('dialog.partner-gestures:modal')?.contains(document.activeElement));
    await idle(resting);
    await controls(resting);
  }
  async function close(escape=false) {
    const previous=await page.evaluate(()=>{
      const s=window.__THREE_DEVTOOLS__.scenes;
      s.returning=[s.last];
      return s.last.index;
    });
    if(escape)await page.keyboard.press('Escape');
    else await hit(el(tray+' button[aria-label="结束互动"]'));
    await el(tray).waitFor({state:'detached'});
    await wait(()=>{
      const w=document.querySelector('.world');
      return !w.inert && w.contains(document.activeElement);
    });
    await wait(i=>{
      const s=window.__THREE_DEVTOOLS__.scenes,t=s.travel;
      const dist=(a,b)=>Math.hypot(...a.map((x,j)=>x-b[j]));
      return s.returning.length>=4 && s.returning.slice(-3).every(f=>f.index>i &&
        !f.modal && f.action===null && dist(f.eye,t.eye)<.18 &&
        dist(f.z,t.z)<.04 && Math.abs(f.fov-t.fov)<.08);
    },previous,4500);
    const closed=await page.evaluate(()=>{
      const s=window.__THREE_DEVTOOLS__.scenes;
      const trace=s.returning;
      s.returning=null;
      return {last:s.last,travel:s.travel,trace};
    });
    const start=closed.trace.findIndex(f=>!f.modal && f.action===null);
    assert(start>=1,'no final interaction frame');
    const path=closed.trace.slice(start-1);
    const elapsed=path.at(-1).at-path[1].at;
    assert(elapsed<3000,'travel camera failed to settle within 3s');
    let peak=0;
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i], dt=Math.max(1/60,Math.min(.1,(b.at-a.at)/1000));
      const turn=2*Math.asin(Math.min(1,gap(a.z,b.z)*.5));
      assert(turn<.09+5*dt && gap(a.eye,b.eye)<.45+34*dt,
        'return discontinuity '+[i,dt,turn,gap(a.eye,b.eye)]);
      peak=Math.max(peak,turn);
    }
    (run.lensReturns??=[]).push(travelLens(closed.last,closed.travel,'dialog close'));
    (run.returnPaths??=[]).push({frames:path.length,elapsed:round(elapsed),peak:round(peak)});
  }
  async function rendered(action='rest') {
    at('render '+companion+' '+action);
    await idle();
    await page.evaluate(target=>window.__THREE_DEVTOOLS__.partners.watch(target),
      {action,id:companion,tier:run.tier});
    if(action!=='rest') {
      const btn=el(tray+' button[data-gesture="'+action+'"]');
      await hit(btn);
      assert.equal(await btn.getAttribute('data-last'),'true');
    }
    await wait(still=>{
      const p=window.__THREE_DEVTOOLS__.partners;
      if(still && p.active.frames.filter(f=>f.avatar.passed && f.partner.passed).length>=5)p.active.ended=true;
      p.flush();
      return p.active.ended && !p.active.pending;
    },action==='rest',25000);
    const record=await page.evaluate(()=>window.__THREE_DEVTOOLS__.partners.active);
    run.poses.push(reviewCue(record));
    await idle();
  }
  async function choose(id) {
    at('select '+id);
    if(await el('.field-party[data-fold=true]').isVisible())await hit(el('.field-party__fold'));
    await hit(el('.field-pet[data-member="'+id+'"]'));
    await el('.field-pet[data-member="'+id+'"][aria-pressed=true]').waitFor();
    companion=id;
    await idle();
  }

  async function play(action,mode='complete') {
    at([companion,action,mode].join('/'));
    const cancelled=mode==='cancel',dry=mode==='dry';
    await idle(action==='call');
    await controls(action==='call');
    const before=(await now()).index;
    await wait(index=>window.__THREE_DEVTOOLS__.scenes.last.index>=index+3,before);
    await page.evaluate(args=>window.__THREE_DEVTOOLS__.scenes.arm(...args),[action,companion,run.tier]);
    const btn=sceneButton(action);
    await hit(btn);
    if(dry) {
      const hint=el(tray+' output[role=status]');
      await hint.waitFor();
      assert.equal(await btn.getAttribute('aria-describedby'),await hint.getAttribute('id'));
      const text=(await hint.innerText()).trim();
      assert.match(text,/水|岸|湖|海|溪|河|码头/,'no directions to a usable bank');
      assert.equal(await btn.getAttribute('data-last'),null);
      run.hints.push({action,text});
      await wait(()=>{
        const r=window.__THREE_DEVTOOLS__.scenes.record;
        return r.frames.length>=6 && r.frames.at(-1).at-r.clicks[0]>=550;
      });
    } else {
      await wait(name=>window.__THREE_DEVTOOLS__.scenes.record.frames.some(f=>f.action===name),action,4500);
      if(action==='spray' && mode==='complete') {
        await hit(sceneButton('plunge'));
        const hint=el(tray+' output[role=status]');
        await hint.waitFor();
        assert.equal(await sceneButton('plunge').getAttribute('aria-describedby'),await hint.getAttribute('id'));
        run.busy=(await hint.innerText()).trim();
        assert.match(run.busy,/等.*完成/);
        assert.equal((await now()).action,action,'a second tap replaced a running shot');
      }
      if(action==='spray' || action==='plunge') {
        // The dialog, not the travelling avatar, owns key input during a shot.
        await page.keyboard.down('w');
        try {
          for(const key of ['j','r','e'])await page.keyboard.press(key);
          await page.waitForTimeout(230);
        } finally {await page.keyboard.up('w');}
      }
      if(cancelled) {
        await wait(({name,phase})=>{
          const f=window.__THREE_DEVTOOLS__.scenes.last;
          return f.action===name && f.phase>=phase;
        },{name:action,phase:scripts[action].cut/scripts[action].seconds});
        await close(!touch && action==='recall');
      }
      await wait(({name,closed})=>{
        const s=window.__THREE_DEVTOOLS__.scenes,r=s.record;
        return r.frames.some(f=>f.action===name) && r.frames.length>=5 &&
          r.frames.slice(-4).every(f=>f.action===null && f.modal===!closed) && !s.pending;
      },{name:action,closed:cancelled},22000);
    }
    const record=await page.evaluate(()=>window.__THREE_DEVTOOLS__.scenes.record);
    run.scenes.push(review(record,mode,pointer));
    await page.evaluate(()=>{window.__THREE_DEVTOOLS__.scenes.record=null;});
    const resting=mode==='complete' && action==='recall';
    await idle(resting);
    if(!cancelled)await controls(resting);
    else await rendered();
  }
  const dispatch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  async function travel(resting=false) {
    at('resume movement'+(resting?' with resting partner':''));
    await wait(()=>!document.querySelector('.world').inert && !document.querySelector('dialog.partner-gestures'));
    const before=await now();
    checkIdle(before,resting);
    const moves=()=>wait(([x,,z])=>{
      const s=window.__THREE_DEVTOOLS__.scenes.last;
      return Math.hypot(s.feet[0]-x,s.feet[2]-z)>.25;
    },before.feet,5000);
    if(touch) {
      const stick=page.getByRole('button',{name:'移动摇杆'});
      const b=await stick.boundingBox();
      assert(b,'missing movement stick');
      const centre={x:b.x+b.width/2,y:b.y+b.height/2,id:3,force:.8};
      await dispatch('touchStart',centre);
      try {
        await dispatch('touchMove',{...centre,y:centre.y+b.height*.34});
        await moves();
        assert.equal(await stick.getAttribute('data-active'),'true');
      } finally {await dispatch('touchEnd');}
      await wait(()=>!document.querySelector('.adventure-controls__stick[data-active=true]'));
    } else {
      await page.keyboard.down('s');
      try {await moves();} finally {await page.keyboard.up('s');}
    }
    await idle(resting);
    const after=await now();
    const metres=Math.hypot(after.feet[0]-before.feet[0],after.feet[2]-before.feet[2]);
    assert(metres>.25);
    run.movement.push({resting,metres:round(metres),source:touch?'stick':'keyboard'});
  }
  async function turnCamera() {
    at('resume travel camera');
    const start=await page.evaluate(()=>{
      for(const v of [.44,.37,.52])for(const u of [.67,.61,.53,.45]) {
        const x=Math.round(innerWidth*u),y=Math.round(innerHeight*v);
        if(document.elementFromPoint(x,y)?.matches('.world__canvas canvas'))return {x,y};
      }
    });
    assert(start,'no accessible camera input surface');
    const before=await now();
    if(touch) {
      await dispatch('touchStart',{...start,id:7});
      try {
        for(let i=1;i<=12;i++)await dispatch('touchMove',{x:start.x-i*8,y:start.y,id:7});
      } finally {await dispatch('touchEnd');}
    } else {
      await page.mouse.move(start.x,start.y);
      await page.mouse.down();
      try {await page.mouse.move(start.x-100,start.y,{steps:12});} finally {await page.mouse.up();}
    }
    await wait(({heading,z})=>{
      const f=window.__THREE_DEVTOOLS__.scenes.last;
      return Math.abs(Math.sin((f.heading-heading)/2))>.035 && Math.hypot(...f.z.map((n,i)=>n-z[i]))>.05;
    },{heading:before.heading,z:before.z},4500);
    const after=await now();
    const change=gap(before.z,after.z);
    assert(change>.05 && gap(before.feet,after.feet)<.04,'camera drag moved the traveller or failed to steer');
    run.turned.push(round(change));
  }
  try {
    // Supply one ordered initialization script. Both probes share the same Three event bus.
    await page.addInitScript({content:'('+installPartnerProbe.toString()+')();('+installSceneObserver.toString()+')();'});
    await page.goto(origin+'/?playtest=0#/world',{waitUntil:'domcontentloaded'});
    await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
      window.__THREE_DEVTOOLS__.partners.frames>0 && !document.querySelector('.world__loading'),null,130000);
    const session=await page.evaluate(()=>{
      const root=document.querySelector('.world'),p=window.__THREE_DEVTOOLS__.partners;
      return {tier:root.dataset.assetTier,mode:root.dataset.gameMode,playtest:root.dataset.playtest==='true',
        coarse:matchMedia('(pointer:coarse)').matches,gpu:p.gpu,gl:p.gl,sceneAPI:!!window.__worldPerf.partnerScene};
    });
    Object.assign(run,session);
    assert(session.mode==='adventure' && !session.playtest && session.sceneAPI && session.coarse===touch);
    assert(['oss','hd-only'].includes(run.tier) && /^WebGL 2/.test(run.gl) &&
      /nvidia|intel|radeon|amd|apple|adreno|mali|powervr/i.test(run.gpu) &&
      !/swiftshader|llvmpipe|software|basic render|warp|lavapipe/i.test(run.gpu),'hardware WebGL2 required');
    if(expectedTier)assert.equal(run.tier,expectedTier);
    // The western jetty is dry on top but sits in open water. The meadow
    // east of it is more than a full jet length from any water on both grids.
    await place(-59,2,Math.PI/2);
    await rendered();
    await open();
    await play('spray','dry');
    await play('recall','cancel');
    await travel();
    await place(-59,2,Math.PI/2);
    await open();
    await play('recall');
    await close();
    await travel(true);
    await open(true);
    await play('call');
    await close();
    await rendered();
    await turnCamera();

    await place(-59,2,Math.PI/2);
    await open();
    for(const gesture of gestures)await rendered(gesture);
    await play('plunge','dry');
    await play('recall');
    await play('call','cancel');
    await theme();
    await open();
    await play('recall');
    await close();
    await choose('moss');
    await place(223,-48.5,0);
    await rendered();
    await open();
    await play('spray','cancel');
    await open();
    await play('spray');
    await play('plunge','cancel');
    await open();
    await play('plunge');
    await close();
    await rendered();
    await travel();
    await turnCamera();
    await theme();

    const final=await page.evaluate(()=>{
      const {partners,scenes}=window.__THREE_DEVTOOLS__;
      partners.flush();
      return {contacts:scenes.contacts,glErrors:partners.errors,renderedFrames:partners.frames,pending:scenes.pending};
    });
    Object.assign(run,final);
    assert(!run.pending && !run.errors.length && !run.glErrors.length,JSON.stringify([run.errors,run.glErrors]));
    assert.equal(run.themes[1].to,run.themes[0].from);
    for(const action of [...gestures,...Object.keys(scripts),'open'])
      assert(run.contacts.some(([a,type])=>a===action && type===pointer),'no trusted '+pointer+' input '+action);
    for(const action of Object.keys(scripts))for(const mode of ['complete','cancel'])
      assert(run.scenes.some(s=>s.action===action && s.mode===mode),'missing '+action+' '+mode);
    assert.deepEqual(run.hints.map(h=>h.action),['spray','plunge']);
    assert.deepEqual(run.movement.map(m=>m.resting),[false,true,false]);
    assert.equal(run.turned.length,2);
    at('complete');
  } catch(error) {
    run.diagnostic=await page.evaluate(()=>{
      const bus=window.__THREE_DEVTOOLS__,r=bus?.scenes?.record;
      return {last:bus?.scenes?.last,travel:r?.travel,errors:bus?.partners?.errors,action:r?.action,count:r?.frames.length,clicks:r?.clicks,downs:r?.downs,
        evidence:r?[r.before,r.frames[0],r.frames[Math.floor(r.frames.length/2)],r.frames.at(-1)]:undefined,
        dialog:document.querySelector('dialog.partner-gestures')?.innerText,
        focus:document.activeElement?.outerHTML?.slice(0,220)};
    }).catch(()=>null);
    throw error;
  } finally {await context.close();}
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
    for(const mode of profile==='both'?['desktop','touch']:[profile]) {
      const run={profile:mode,stage:'boot',errors:[],locations:[],themes:[],scenes:[],poses:[],hints:[],
        minButton:Infinity,movement:[],turned:[]};
      report.runs.push(run);
      await exercise(browser,origin,run,tier??report.tier);
      report.tier=run.tier;
    }
  } finally {
    try {await browser?.close();} finally {await server.close();}
  }
}

const args=process.argv.slice(2);
const [dist,output,profile='both',tier]=args;
const report={ok:false,started:new Date().toISOString(),runs:[],errors:[]};
try {
  assert(dist && output && args.length<=4 && ['desktop','touch','both'].includes(profile) &&
    (!tier || ['oss','hd-only'].includes(tier)),
    'node scripts/qa/partner-scene-live.mjs DIST REPORT.json [desktop|touch|both] [oss|hd-only]');
  await live(report,resolve(dist),profile,tier);
  report.ok=true;
} catch(error) {
  report.errors.push(String(error?.stack??error));
  process.exitCode=1;
} finally {
  report.finished=new Date().toISOString();
  const json=JSON.stringify(report,null,2);
  if(output) {
    await mkdir(dirname(resolve(output)),{recursive:true});
    await writeFile(resolve(output),json+'\n','utf8');
  }
  console.log(json);
}
