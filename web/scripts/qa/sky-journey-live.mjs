// From web/  node scripts/qa/sky-journey-live.mjs --url http://127.0.0.1:4173/ [--touch] [--json file]
// A migrated first-gate save starts beside the old east instrument. No high
// checkpoint, island discoveries, scripted movement or clock overrides.
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const saveSource=new URL('./adventure-save.mjs',import.meta.url);
const { committed } = await import((existsSync(saveSource)?saveSource:pathToFileURL(resolve('scripts/qa/adventure-save.mjs'))).href);
const argv=process.argv.slice(2);

const { values: args, positionals } = parseArgs({args:argv.map((v,i)=>v==='--json'&&(!argv[i+1]||argv[i+1].startsWith('--'))?'--json=-':v),allowPositionals:true, options:{
  url:{type:'string'}, touch:{type:'boolean'}, json:{type:'string'},
  'self-test':{type:'boolean'}, headed:{type:'boolean'}, 'executable-path':{type:'string'},
}});
assert.ok(!positionals.length || (positionals.length===1 && positionals[0]==='desktop' && !args.touch));
const touch = !!args.touch;
const print=(...items)=>{if(args.json!=='-')console.log(...items);};
const url = new URL(args.url ?? 'http://127.0.0.1:4173/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname) && /^https?:$/.test(url.protocol));
assert.ok(!url.username && !url.password && (!url.hash || url.hash==='#/world'));
assert.ok([...url.searchParams].every(([k,v])=>k==='playtest' && v==='0'));
url.search = '?playtest=0';
url.hash = '/world';

// The graph is a read-only reference for the recorded feet. Its functions
// never enter the browser. The fallback supports an isolated QA checkout.
const source = new URL('../../src/world/graph/skyCapital.ts',import.meta.url);
const { SKY_ISLANDS:islands, SKY_RINGS:rings, SKY_LAUNCH:low, SKY_ARRIVAL:high,
  SKY_ASCENT_SECONDS:seconds, skyAscend, skyDeck, blockedInSkyCapital } =
  await import((existsSync(source) ? source : pathToFileURL(resolve('src/world/graph/skyCapital.ts'))).href);
const route = ['relay','jade','garden','capital','bells','tree','orchard'].map(id=>{
  const index = islands.findIndex(i=>i.id===id);
  assert.ok(index>=0,id);
  return { ...islands[index], bit:1<<index, pin:'sky-high-'+id };
});
assert.equal(seconds,19);
assert.deepEqual([low.y,high.y,route[3].y,route[5].y,rings.length],[84,720,780,809,15]);
assert.equal(route.reduce((mask,p)=>mask|p.bit,0),127);
// Use the production data to allow only the prompt actually under the feet.
// The earlier guard against ground-floor merchants and instruments still holds.
const worldSource = file => {
  const local = new URL('../../src/world/'+file,import.meta.url);
  return existsSync(local) ? local : pathToFileURL(resolve('src/world',file));
};
async function skyModule(file) {
  const data = stripTypeScriptTypes(readFileSync(worldSource(file),'utf8'),{mode:'transform'})
    .replaceAll("'../graph/skyCapital'",JSON.stringify(worldSource('graph/skyCapital.ts').href));
  return import('data:text/javascript,'+encodeURIComponent(data));
}
const { SKY_TRAIL_VISITS:lamps, nearbySkyTrailVisit }=await skyModule('render/skyTrailVisits.ts');
const { nearbySkyLookout }=await skyModule('render/skyLookouts.ts');
const { SECRET_SITES }=await import(worldSource('graph/secretSites.ts').href);
const upperSecrets=SECRET_SITES.filter(s=>s.y!==undefined);
const titles={prism:'折光寻虹',beacon:'回应灯号',trail:'循迹寻宝',garden:'唤蝶开花',chime:'拨响风铃',pond:'引鱼跃水'};
function upperPrompt(p) {
  if (Math.abs(p.y-high.y)<=.25 && gap(p,high)<=high.r) return {id:'cloud-return',action:'返回地表',name:'云帆驿 · 东塔'};
  const secret=upperSecrets.find(s=>Math.abs(s.y-p.y)<=1.32 && gap(s,p)<=3.1);
  if(secret) return {...secret,action:titles[secret.kind]};
  return nearbySkyTrailVisit(p)??nearbySkyLookout(p);
}
function checkData() {
  assert.equal(lamps.length,23);
  assert.equal(upperSecrets.length,6);
  for(const p of [...lamps,...upperSecrets])assert.equal(upperPrompt(p)?.id,p.id);
  assert.equal(upperPrompt(high)?.action,'返回地表');
  assert.equal(upperPrompt({x:241.5,y:780,z:-243})?.action,'观景');
}

const start = {x:245.6,z:-243,yaw:0,visitedWorld:true};
const fixture = {
  xp:1500,cores:220,travellerId:'rowan',upgrades:{thruster:3},
  litRuins:{'1.1':true,'1.2':true,'1.3':true},
  sanctuaries:{'dawn-cavern':{cleared:true,clears:1}},
};
const angle = a=>Math.atan2(Math.sin(a),Math.cos(a));
const gap = (a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const distance = (a,b)=>Math.hypot(gap(a,b),a.y-b.y);
const round = x=>+x.toFixed(3);
const point = p=>[p.x,p.y,p.z].map(round);
const near = (a,b,t=.035)=>assert.ok(Math.abs(a-b)<=t,a+' vs '+b);
const report = { mode:touch?'touch':'desktop', stage:'launch', stamps:[], moves:[], trips:[], warps:[], errors:[], passed:false };
const phase = name=>{ report.stage=name; print('sky-journey',name); };

// Camera yaw zero points north. Pick the closest cardinal key, then trim
// the bearing with one captured drag. Touch can steer in any direction.
function controls(p,target) {
  const bearing = Math.atan2(p.x-target.x,p.z-target.z);
  const a = angle(p.heading-bearing);
  const n = Math.round(a/(Math.PI/2));
  return { key:['w','d','s','a'][(n+4)%4], drag:(a-n*Math.PI/2)/.004,
    x:Math.sin(a), y:-Math.cos(a) };
}

function verifyTrip({direction,startMs,startFeet,events,frames,end}) {
  const up = direction==='up';
  const source = up ? low : high, dest = up ? high : low;
  assert.deepEqual(events,[touch?'touch':'f'],'one trusted activation');
  assert.ok(gap(startFeet,source)<=source.r && Math.abs(startFeet.y-source.y)<.25);
  assert.ok(frames.length>=180 && frames[0].phase<.02 && frames.at(-1).phase>.98);
  let previous={...startFeet,phase:0,time:startMs}, debt=0, step=0, peak=0;
  const seen = new Set();
  for (const p of frames) {
    assert.equal(p.transit,direction);
    assert.equal(p.high,!up);
    assert.ok(!p.rescue && p.phase>=previous.phase && p.phase<=1);
    const dt = (p.phase-previous.phase)*seconds;
    const elapsed = (p.time-previous.time)/1000;
    // Scene3DManager clamps only the movement part of a stalled frame at 100 ms.
    debt += Math.max(0,elapsed-.1);
    assert.ok(dt<=.10001 && distance(previous,p)<=dt*55+.01,'route discontinuity');
    const expected = skyAscend(up?p.phase:1-p.phase);
    if (p.phase*seconds>=.9) assert.ok(distance(expected,p)<.025,'off the spiral');
    for (const [index,r] of rings.entries()) if(distance(r,p)<r.r) seen.add(index);
    step = Math.max(step,distance(previous,p));
    peak = Math.max(peak,p.y);
    previous=p;
  }
  assert.equal(seen.size,15);
  assert.ok(peak>735 && peak<760 && !end.transit && end.high===up);
  assert.ok(distance(end,dest)<.025);
  assert.ok(distance(previous,end)<5.52);
  debt += Math.max(0,(end.time-previous.time)/1000-.1);
  const wall = (end.time-startMs)/1000;
  near(wall-debt,seconds,.38);
  return {direction,input:events[0],wall:round(wall),clipped:round(debt),frames:frames.length,
    maxStep:round(step),peak:round(peak),rings:seen.size,arrival:point(end)};
}

function inspectWalk(points,a,b) {
  assert.ok(points.length>1);
  let longest = 0, rise = 0;
  let previous = a;
  for(const p of points){
    assert.ok(p.high && !p.transit && !p.rescue && !p.gliding && !p.jumping);
    near(p.y,skyDeck(p.x,p.z,.45));
    assert.ok(!blockedInSkyCapital(p.x,p.z,.45,p.y+1.58));
    longest = Math.max(longest,gap(p,previous));
    rise = Math.max(rise,Math.abs(p.y-previous.y));
    previous=p;
  }
  assert.ok(longest<2.1 && rise<1.3,'unexpected jump across a sky bridge');
  assert.ok(gap(points.at(-1),b)<1.75);
  return {samples:points.length,maxStep:round(longest),maxRise:round(rise)};
}

function installObserver() {
  // The observer samples the same immutable telemetry as the HUD. All
  // controls travel through Playwright's keyboard, mouse, or touch input.
  const sample = () => {
    const p = window.__worldPerf;
    return { time:performance.now(),x:p.x,y:p.y,z:p.z,heading:p.heading,speed:p.speed,
      high:p.skyHigh,transit:p.skyTransit,phase:p.skyTransitPhase,rescue:p.skyRescuing,
      gliding:p.gliding,jumping:p.jumping };
  };
  const state = window.__skyQA = { sample, trip:null, walk:null };
  function record(event) {
    const r=state.trip;
    if(!r || !event.isTrusted) return;
    if(event.type==='keydown' && event.key.toLowerCase()==='f') r.events.push('f');
    else if(event.type==='pointerdown' && event.target.closest('.world__interact-prompt')) r.events.push(event.pointerType);
    else return;
    if(!r.startMs) r.startMs=performance.now();
  }
  document.addEventListener('keydown',record,true);
  document.addEventListener('pointerdown',record,true);
  state.beginTrip = direction=>{
    const r=state.trip={direction,startFeet:sample(),events:[],frames:[]};
    function tick() {
      if(state.trip!==r)return;
      const p=sample();
      if(p.transit) r.frames.push(p);
      else if(r.frames.length){ r.end=p; return; }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  };
  state.beginWalk = ()=>{
    const data=state.walk=[];
    function tick(){
      if(state.walk!==data)return;
      data.push(sample());
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  };
}

function selfTest(){
  for(const [i,direction] of ['up','down'].entries()){
    const startFeet = i ? high : low, rate = i ? 30 : 60;
    const frames = Array.from({length:seconds*rate-1},(_,k)=>{
      const phase=(k+1)/(seconds*rate);
      return {...skyAscend(i?1-phase:phase),phase,transit:direction,high:!!i,time:phase*seconds*1000};
    });
    const trip = {direction,startFeet,startMs:0,events:[touch?'touch':'f'],frames,
      end:{...(i?low:high),time:seconds*1000,high:!i}};
    assert.equal(verifyTrip(trip).rings,15);
    assert.throws(()=>verifyTrip({...trip,end:{...trip.end,high:!!i}}));
    assert.throws(()=>verifyTrip({...trip,events:[]}));
    assert.throws(()=>verifyTrip({...trip,frames:frames.slice(35)}));
    assert.throws(()=>verifyTrip({...trip,frames:frames.map(p=>({...p,time:p.time*.75}))}));
  }
  for(let i=1;i<route.length;i++){
    const a=route[i-1], b=route[i];
    const points=Array.from({length:300},(_,k)=>{
      const t=(k+1)/300,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t;
      return {x,z,high:true,y:skyDeck(x,z,.45)};
    });
    inspectWalk(points,a,b);
    assert.throws(()=>inspectWalk([points[0],points.at(-1)],a,b));
    for(const heading of [0,-Math.PI/2,.47,2.92,-1.8]){
      const {key,drag,x,y}=controls({...a,heading},b);
      assert.ok(Math.abs(drag)<197);
      const yaw=heading-drag*.004-['w','d','s','a'].indexOf(key)*Math.PI/2;
      near(-Math.sin(yaw),(b.x-a.x)/gap(a,b),1e-8);
      near(-Math.cos(yaw),(b.z-a.z)/gap(a,b),1e-8);
      near(x*Math.cos(heading)+y*Math.sin(heading),(b.x-a.x)/gap(a,b),1e-8);
      near(y*Math.cos(heading)-x*Math.sin(heading),(b.z-a.z)/gap(a,b),1e-8);
    }
  }
  print('PASS sky journey numeric self-test, 2 transfers, 6 spans, 30 bearings, invalid traces rejected. Browser not run.');
}

async function journey(page,extension) {
  const wait = (fn,arg=null,timeout=18000)=>page.waitForFunction(fn,arg,{timeout}).then(h=>h.dispose());
  const state = ()=>page.evaluate(()=>window.__skyQA.sample());
  const el = selector=>page.locator(selector);
  const press = target=>touch ? target.tap() : target.click();
  const prompt = el('.world__interact-prompt');
  const chart = el('#travel-log');
  const hud = el('.world__brand-meta');
  const stick = el('.adventure-controls__stick');
  const sprint = el('.adventure-controls__sprint');
  const cdp = touch ? await page.context().newCDPSession(page) : null;
  const finger = (type,touchPoints=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const settle = ()=>wait(()=>window.__worldPerf.speed<.02,null,3000);
  const saved = async (mask,p,high,check=true)=>{
    let last;
    for(const end=Date.now()+18000; Date.now()<end;) {
      const slot = await page.evaluate(committed);
      if(slot) {
        const {checkpoint:cp,game}=slot;
        last = { cp,stamp:game.skyStamps,revision:slot.revision };
        if(cp && !!cp.skyCapital===high && gap(cp,p)<.12 && (game.skyStamps??0)===mask){
          assert.equal(slot.schema,1);
          assert.ok(cp.visitedWorld && Number.isFinite(cp.yaw));
          assert.ok(!game.legacyGateAccess && !game.legacyLearningPath);
          if(check) assert.equal(game.windSignals??0,0,'instrument activated outside its layer');
          return slot;
        }
      }
      await page.waitForTimeout(160);
    }
    throw Error('Missing committed checkpoint '+JSON.stringify({mask,p:point(p),high,last}));
  };
  async function boot(reload=false) {
    if(reload) await page.reload({waitUntil:'domcontentloaded'});
    else await page.goto(url.href,{waitUntil:'domcontentloaded'});
    await wait(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active+window.__worldPerf?.dormant>0 &&
      !document.querySelector('.world__loading,.world__crossing'),null,160000);
    await el('.sea-passage').first().waitFor({state:'hidden',timeout:90000});
    const root=el('.world.world--adventure[data-game-mode=adventure]');
    await root.waitFor();
    assert.notEqual(await root.getAttribute('data-playtest'),'true');
    const tier=await root.getAttribute('data-asset-tier');
    assert.ok(['oss','hd-only'].includes(tier),'expected adventure asset tier');
    if(reload) assert.equal(tier,report.tier);
    report.tier=tier;
    assert.ok(await page.evaluate(()=>window.__worldPerf.gate1));
    if(touch) await stick.waitFor();
    await settle();
  }

  async function selectPlace(dest,locked=false){
    const shortcut=el('.chart-shortcut');
    if(!await shortcut.isVisible()) await press(el('.world__travel-toggle').first());
    await press(shortcut);
    await chart.locator('canvas[data-painted=true]').waitFor({timeout:30000});
    assert.equal(await chart.locator('[data-site^="sky-high-"]').count(),7);
    const pin = chart.locator('[data-site="'+dest.pin+'"]');
    assert.equal(await pin.getAttribute('aria-label'),'标记 · '+dest.name);
    // Pins for two different altitudes can project onto the same map pixel.
    // The map's accessible index must reach each one on both input devices.
    await press(chart.getByRole('button',{name:'查找地点',exact:true}));
    const index=chart.getByRole('dialog',{name:'地点索引'});
    await index.getByRole('searchbox').fill(dest.name);
    const match=index.locator('.travel-chart__results button').filter({hasText:dest.name});
    await press(match);
    const panel=chart.locator('.travel-chart__destination[data-place="'+dest.pin+'"]');
    await panel.waitFor();
    assert.equal(await pin.getAttribute('aria-pressed'),'true');
    const warp=panel.locator('.travel-chart__warp');
    assert.equal(await warp.isDisabled(),locked,dest.name+' lock');
    assert.equal(await warp.getAttribute('aria-label'),(locked?'传送未解锁 · ':'传送至')+dest.name);
    if(locked) {
      assert.ok(await panel.getByText('追踪云桥',{exact:true}).isEnabled());
      await press(chart.getByRole('button',{name:'关闭旅图'}));
    } else await press(warp);
    await chart.waitFor({state:'hidden'});
    await settle();
  }

  async function warp(dest,mask){
    phase('map '+dest.name);
    await selectPlace(dest);
    const p=await state();
    assert.ok(p.high && !p.transit && !p.rescue && distance(p,dest)<.04,dest.id+' warp');
    const slot=await saved(mask,p,true);
    assert.equal(slot.checkpoint.trackId,dest.pin);
    report.warps.push({id:dest.id,feet:point(p),revision:slot.revision});
  }

  async function trip(direction) {
    const up=direction==='up';
    phase('lift '+direction);
    const button=prompt.filter({hasText:up?'乘风上行':'返回地表'});
    await button.waitFor();
    assert.match(await button.innerText(),up ? /天空之城/ : /云帆驿/);
    await page.evaluate(d=>window.__skyQA.beginTrip(d),direction);
    if(touch) await button.tap();
    else await page.keyboard.press('f');
    await wait(d=>window.__worldPerf.skyTransit===d,direction,8000);
    await prompt.waitFor({state:'hidden'});
    await wait(value=>document.querySelector('.world__brand-meta strong')?.textContent===value,up?'穿云而上':'乘风下行');
    await wait(()=>!!window.__skyQA.trip.end,null,85000);
    const trace=await page.evaluate(()=>{
      const r=window.__skyQA.trip;
      window.__skyQA.trip=null;
      return r;
    });
    const result=verifyTrip(trace);
    report.trips.push(result);
    print('transfer',JSON.stringify(result));
  }

  async function aim(target) {
    for(let i=0;i<3;i++){
      const plan=controls(await state(),target);
      if(Math.abs(plan.drag)<3) return plan.key;
      const from=await page.evaluate(dx=>{
        for(const y of [.48,.52,.39,.63,.43,.56,.31]){
          for(const x of [.47,.53,.6,.4,.32,.68]){
            const u=Math.round(innerWidth*x),v=Math.round(innerHeight*y);
            const surface=document.elementFromPoint(u,v);
            if(surface?.tagName==='CANVAS' && surface.clientWidth>=innerWidth*.75 &&
              u+dx>1 && u+dx<innerWidth-1) return {x:u,y:v};
          }
        }
      },plan.drag);
      assert.ok(from,'no scenery available for drag');
      await page.mouse.move(from.x,from.y);
      await page.mouse.down();
      try { await page.mouse.move(from.x+plan.drag,from.y); }
      finally { await page.mouse.up(); }
    }
    throw Error('camera did not follow trusted drag');
  }

  async function leg(target,label,upper=true,sloped=false){
    phase(label);
    const initial=await state();
    if(upper) await page.evaluate(()=>window.__skyQA.beginWalk());
    const radius=upper?1.6:.79;
    for(let attempt=0;attempt<4;attempt++){
      const p=await state();
      if(gap(p,target)<radius) break;
      const fast=gap(p,target)>12;
      const brake=fast?1.12:.60;
      const deadline=Date.now()+12000+gap(p,target)*350;
      let key,base;
      try {
        if(touch){
          if((await sprint.getAttribute('aria-pressed')==='true')!==fast) await sprint.tap();
          const box=await stick.boundingBox();
          assert.ok(box && box.width>0);
          base={id:1,x:box.x+box.width/2,y:box.y+box.height/2};
          await finger('touchStart',[base]);
          await el('.adventure-controls__stick[data-active=true]').waitFor();
          // Re-aim with the same finger. Fractional pointer coordinates can
          // otherwise accumulate several metres of drift on the long spans.
          while(Date.now()<deadline){
            const start=await state(),d=gap(start,target);
            if(d<=brake)break;
            const a=controls(start,target);
            const radius=Math.max(29,box.width*.405);
            await finger('touchMove',[{...base,x:base.x+a.x*radius,y:base.y+a.y*radius}]);
            const final=d<9;
            await wait(({start,target,brake,final})=>{
              const p=window.__worldPerf;
              const dx=target.x-start.x,dz=target.z-start.z;
              const left=((target.x-p.x)*dx+(target.z-p.z)*dz)/Math.hypot(dx,dz);
              return left<=brake || (!final && Math.hypot(p.x-start.x,p.z-start.z)>=6);
            },{start,target,brake,final},7000);
            if(final || gap(await state(),target)<=brake) break;
          }
        } else {
          key=await aim(target);
          if(fast)await page.keyboard.down('Shift');
          await page.keyboard.down(key);
          await wait(({p,target,brake})=>{
            const u=window.__worldPerf;
            const dx=target.x-p.x,dz=target.z-p.z;
            return (target.x-u.x)*dx+(target.z-u.z)*dz<=brake*Math.hypot(dx,dz);
          },{p,target,brake},Math.ceil(deadline-Date.now()));
        }
      } finally {
        if(touch && base) await finger('touchEnd');
        if(!touch && key) await page.keyboard.up(key);
        if(!touch && fast) await page.keyboard.up('Shift');
      }
      await settle();
      if(Date.now()>deadline)throw Error('no route to '+label);
    }
    const p=await state();
    assert.ok(gap(p,target)<radius,label+' actual '+point(p)+' target '+point(target));
    if(sloped)near(p.y,skyDeck(p.x,p.z,.45));
    else near(p.y,target.y);
    assert.equal(p.high,upper);
    const steps=upper?await page.evaluate(()=>{
      const records=window.__skyQA.walk;
      window.__skyQA.walk=null;
      records.push(window.__skyQA.sample());
      return records;
    }):null;
    report.moves.push({label,feet:point(p),...(upper ? inspectWalk(steps,initial,target) : {})});
    return p;
  }

  async function verifyUpperPrompt(){
    const p=await state(),expected=upperPrompt(p);
    assert.ok(p.high && !p.transit && !p.rescue,'expected upper ground');
    await wait(expected=>{
      const all=document.querySelectorAll('.world__interact-prompt');
      if(!expected)return all.length===0;
      if(all.length!==1)return false;
      const label=all[0].querySelector(':scope > span')?.firstChild?.textContent?.trim();
      const name=all[0].querySelector('strong')?.textContent?.trim();
      return label===expected.action && name===expected.name;
    },expected??null,5500);
    assert.equal(await prompt.count(),expected?1:0,'unexpected interaction on upper floor');
    if(expected) {
      assert.equal(await prompt.locator('strong').textContent(),expected.name);
      assert.equal(await prompt.locator(':scope > span').evaluate(n=>n.firstChild.textContent.trim()),expected.action);
    }
    return expected;
  }

  async function checkHud(dest,count) {
    await wait(({name,y,count})=>{
      const brand=document.querySelector('.world__brand-meta');
      const alt=brand?.querySelector('.world__sky-altitude');
      return brand?.querySelector('strong')?.textContent===name &&
        alt?.querySelector('span')?.textContent===y+' m' && alt.textContent.includes('云印 '+count+'/7');
    },{name:dest.name,y:dest.y,count});
    assert.equal(await hud.locator('.world__sky-altitude').count(),1);
    await verifyUpperPrompt();
  }

  phase('first gate, old east tower');
  await boot();
  const before=await state();
  assert.ok(!before.high && !before.transit && gap(before,start)<.1);
  near(before.y,low.y);
  await prompt.filter({hasText:'收拢夜风'}).waitFor();
  assert.doesNotMatch(await prompt.innerText(),/乘风上行|返回地表/);
  await selectPlace(route[3],true);
  assert.ok(distance(before,await state())<.05,'locked marker changed the feet');
  const takeoff=await leg(low,'walk to east lift',false);
  let last=await saved(0,takeoff,false);
  await trip('up');
  if(extension) return extension.afterLift({page,wait,state,el,press,prompt,settle,saved,boot,leg,trip,verifyUpperPrompt,report,phase,touch,lamps,upperSecrets,upperPrompt,route,high,low,gap,point});
  let mask=0;
  for(const [i,dest] of route.entries()){
    const p=i ? await leg(dest,'walk '+dest.name) : await state();
    mask |= dest.bit;
    assert.ok(p.high && !p.transit && gap(p,dest)<1.65);
    near(p.y,dest.y);
    await checkHud(dest,i+1);
    const slot=await saved(mask,p,true);
    assert.ok(slot.revision>last.revision);
    const xp=slot.game.xp-last.game.xp, cores=slot.game.cores-last.game.cores;
    assert.equal(xp,i===6?90:15,'island XP '+dest.name);
    assert.ok(cores>=(i===6?65:5),'island cores '+dest.name);
    report.stamps.push({id:dest.id,mask,feet:point(p),revision:slot.revision,xp,cores});
    last=slot;
    if(dest.id==='capital'){
      phase('reload above the old plaza');
      await boot(true);
      const restored=await state();
      assert.ok(restored.high && !restored.transit && distance(restored,p)<.15);
      near(angle(restored.heading-slot.checkpoint.yaw),0);
      await checkHud(dest,i+1);
      const resumed=await saved(mask,restored,true);
      assert.equal(resumed.game.xp,slot.game.xp);
      report.restored=point(restored);
    }
  }
  assert.equal(mask,127);
  await warp(route[0],mask);
  await checkHud(route[0],7);
  await trip('down');
  await prompt.filter({hasText:'乘风上行'}).waitFor();
  assert.equal(await hud.locator('.world__sky-altitude').count(),0);
  const ground=await saved(mask,low,false);
  assert.ok(!ground.checkpoint.trackId?.startsWith('sky-high-'));
  assert.equal(ground.game.xp,last.game.xp,'return paid a second time');
  await warp(route[3],mask);
  await checkHud(route[3],7);
  // Reach the same x/z as the unclaimed east vane below. The palace occupies
  // the direct path, so follow the south lane before turning back north.
  for(const [x,z] of [[206,-228],[238,-228],[241.5,-243]]) {
    await leg({x,y:780,z},'upper plaza '+x);
  }
  const above=await state();
  assert.ok(gap(above,{x:243,z:-243})<4.1,'missed the lower instrument footprint');
  await checkHud(route[3],7);
  if(!touch) await page.keyboard.press('f');
  await page.waitForTimeout(650);
  assert.ok(distance(await state(),above)<.05);
  assert.equal((await verifyUpperPrompt())?.action,'观景','wrong upper view above old vane');
  const final=await saved(mask,above,true);
  assert.equal(final.game.xp,last.game.xp,'revisit paid a second time');
  report.oldVane={low:point(before),high:point(above),signals:final.game.windSignals??0};
  // Re-open the original lower-layer map destination after a high warp.
  await selectPlace({name:'云帆驿',pin:'sky-windward'});
  const station=await state();
  assert.ok(!station.high && !station.transit && gap(station,{x:198,z:-195.4})<.2);
  near(station.y,75);
  await saved(mask,station,false);
  await warp(route[5],mask);
  await checkHud(route[5],7);
  assert.equal((await saved(mask,route[5],true)).game.xp,last.game.xp);
  assert.deepEqual(report.errors,[]);
}

async function run(extension){
  const { chromium }=await import('playwright');
  const executablePath=args['executable-path'] ?? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const browser=await chromium.launch({headless:!args.headed,...(executablePath?{executablePath}:{channel:'chrome'})});
  let page;
  try {
    const viewport=touch ? {width:844,height:390} : {width:1440,height:900};
    const context=await browser.newContext({ viewport,screen:viewport,hasTouch:touch,isMobile:touch,
      deviceScaleFactor:touch?3:1,locale:'zh-CN',reducedMotion:'no-preference',
      storageState:{cookies:[],origins:[{origin:url.origin,localStorage:[
        {name:'mtlab.game.v1',value:JSON.stringify(fixture)},
        {name:'mtlab.world.checkpoint.v1',value:JSON.stringify(start)},
      ]}]}});
    page=await context.newPage();
    page.setDefaultTimeout(18000);
    page.setDefaultNavigationTimeout(130000);
    page.on('pageerror',e=>report.errors.push(report.stage+' '+e.message));
    page.on('console',m=>{
      if(m.type()==='error' || /GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))
        report.errors.push(report.stage+' '+m.text().slice(0,400));
    });
    await page.addInitScript(installObserver);
    if(extension) await page.addInitScript(extension.install);
    await journey(page,extension);
    assert.deepEqual(report.errors,[]);
    report.passed=true;
    print('PASS',extension?'sky-trail':'sky-journey',JSON.stringify(report));
  } catch(error) {
    report.failure=String(error);
    if(page && !page.isClosed()) report.atFailure=await page.evaluate(()=>({
      feet:window.__worldPerf && window.__skyQA?.sample(),
      prompt:document.querySelector('.world__interact-prompt')?.textContent,
      altitude:document.querySelector('.world__sky-altitude')?.textContent,
      chart:document.querySelector('.travel-chart__destination')?.dataset.place,
      tripFrames:window.__skyQA?.trip?.frames.length,
    })).catch(()=>null);
    console.error('FAIL sky-journey',JSON.stringify(report));
    throw error;
  } finally {
    await browser.close();
    if(args.json==='-')console.log(JSON.stringify(report));
    else if(args.json){await mkdir(dirname(resolve(args.json)),{recursive:true});await writeFile(args.json,JSON.stringify(report,null,2)+'\n');}
  }
}

export async function runSkyCheck(extension) {
  checkData();
  if(args['self-test']){
    selfTest();
    if(extension)extension.selfTest({upperPrompt,lamps,upperSecrets,route,high,low,gap,touch,skyDeck});
    if(args.json==='-')console.log(JSON.stringify({passed:true,mode:'cpu',lamps:lamps.length,skySecrets:upperSecrets.length}));
  } else await run(extension);
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await runSkyCheck();
