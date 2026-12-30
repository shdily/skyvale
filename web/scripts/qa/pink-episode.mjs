// Isolated, local-only browser. No save seeding. Play through the invitation
// and use real controller input in the court. No screenshots or save injection.
import {attachPinkFrames} from './pink-frame.mjs';
import {chromium,webkit,devices} from 'playwright';
import {writeFile,readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const [base,out,profile='iphone',scope='story']=process.argv.slice(2);
const url=new URL(base);
assert(['localhost','127.0.0.1'].includes(url.hostname)&&out);
if(scope!=='adventure')url.searchParams.set('playtest','1');
const safari=profile==='webkit',desktop=profile==='desktop',small=profile==='small',portrait=profile==='portrait';
const width=small?568:desktop?1536:844,height=small?320:desktop?864:390;
const browser=safari?await webkit.launch({executablePath:process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH})
  :await chromium.launch({channel:'chrome'});
const page=await browser.newPage({viewport:{width,height},screen:{width,height},hasTouch:!desktop,isMobile:!desktop,
  deviceScaleFactor:small?2:desktop?1:3,userAgent:desktop?undefined:devices['iPhone 13'].userAgent,acceptDownloads:true});
const errors=[],notes=[],assets=[],tips=[];
const report={profile,scope,errors,notes,assets,tips};
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{
  const line=m.text();
  if(m.type()==='error'||/INVALID_OPERATION|CONTEXT_LOST_WEBGL/.test(line))errors.push(line.slice(0,510));
  else if(m.type()==='warning'&&tips.length<8)tips.push(line.slice(0,1200));
});
page.on('request',r=>{
  const name=new URL(r.url()).pathname.split('/').pop();
  if(name&&/pink|season|new-year|rose-palace/i.test(name))assets.push(name);
});
page.setDefaultTimeout(9000);
const tick=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
const log=(name,value=true)=>{notes.push([name,value]);console.log(name,JSON.stringify(value).slice(0,225))};
const at=n=>'[data-pink-at="'+n+'"]',panel=name=>'[data-pink-panel="'+name+'"]';
const map=()=>page.evaluate(()=>{
  const s=window.__worldPerf,p=document.querySelector('.pink-event');
  const b=document.querySelector('[data-pink-at]');
  return {x:s?.x,y:s?.y,z:s?.z,heading:s?.heading,speed:s?.speed,traveller:s?.travellerName,pet:s?.followerName,visible:s?.travellerVisible,
    room:p?.dataset.pinkRoom,companion:s?.companionVisible,mode:p?.dataset.pinkZone,near:b?.textContent,step:p?.dataset.pinkStep,
    show:p?.dataset.pinkShow,phase:document.querySelector('.world')?.dataset.phase,
    dialog:document.querySelector('dialog[open]')?.textContent?.slice(0,120)};
});
const getSave=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('skyvale:new-year:'))
  .map(k=>({k,...JSON.parse(localStorage.getItem(k))}))[0]);
async function inspect(flag){
  const boxes=await page.evaluate(()=>{
    const root=document.querySelector('.pink-event');
    if(!root)return [];
    const cut=root.querySelector('dialog[open]')??root;
    const a=[];
    for(const el of cut.querySelectorAll('button')){
      const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
      if(!b.width||!b.height||el.disabled||el.closest('[inert]'))continue;
      const target=document.elementFromPoint(x,y);
      const clipped=b.x<-.5||b.right>innerWidth+.5||b.y<-.5||b.bottom>innerHeight+.5;
      const block=!el.contains(target);
      if(clipped||block||b.width<42||b.height<42)a.push({text:el.textContent.slice(0,24),box:[b.x,b.y,b.width,b.height].map(Math.round),
        block:block&&target?.className?.toString()?.slice(0,48),clipped});
    }
    return a;
  });
  if(boxes.length)log(flag+'-bounds',boxes);
  if(/^sky(?:$|-)/.test(flag))assert.deepEqual(boxes,[],flag+' inaccessible controls');
}
async function tap(sel){
  const loc=page.locator(sel).first();
  await loc.waitFor();
  await loc.scrollIntoViewIfNeeded();
  const r=await loc.evaluate(el=>{
    const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
    const target=document.elementFromPoint(x,y);
    return {x,y,blocked:!el.contains(target),by:target?.outerHTML.slice(0,116)};
  });
  assert(!r.blocked,sel+' covered '+r.by);
  if(desktop)await page.mouse.click(r.x,r.y);
  else await page.touchscreen.tap(r.x,r.y);
  await tick();
}
async function start(){
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf?.active>0&&!document.querySelector('.world__loading'),null,{timeout:150000});
  await page.locator('.pink-event').waitFor();
  log('start',await map());
  await inspect('start');
}
// Outside the holiday window use the real configuration in a disposable
// browser clock. Do not install an alternative public event or a save fixture.
const fix='/events/new-year.json';
const dates=await (await fetch(new URL(fix,url))).json();
let eventTime=null;
if(Date.now()<Date.parse(dates.startsAt)||Date.now()>=Date.parse(dates.endsAt)){
  eventTime=Date.parse(dates.startsAt)+86400*1000;
}
if(scope==='midnight')eventTime=Date.parse(dates.midnight)-3600000;
assert.equal(dates.enabled,true,'use an enabled local build for the playthrough');
const perf=await attachPinkFrames(page,{profile,eventTime,low:profile==='low'});
const long=scope==='full'||scope==='garden';
let on=true;
if(scope==='switch')await page.route('**'+fix,async route=>{
  const r=await route.fetch();
  await route.fulfill({response:r,json:{...await r.json(),enabled:on}});
});
async function guide(i){
  await page.locator(panel('guide')).waitFor();
  assert.equal((await getSave()).clues,i);
  await inspect('guide'+i);
  await tap('[data-pink-follow]');
  await page.locator(at(i)).waitFor();
  log('guide'+i,await map());
}
async function mini(kind,sequence){
  const sel='dialog[data-pink-game="'+kind+'"]';
  await page.locator(sel).waitFor();
  if(kind==='shell')await page.locator('[data-pink-choice="1"]:enabled').waitFor();
  await inspect(kind);
  let n=0;
  for(const i of sequence){
    const button=kind==='sugar'?'[data-sugar-point="'+i+'"]':kind==='weave'?'[data-weave-side="'+i+'"]':'[data-pink-choice="'+i+'"]';
    await tap(sel+' '+button);
    n++;
    if(n!==sequence.length)await page.locator(sel+'[data-pink-step="'+n+'"]').waitFor();
  }
  await tap(sel+' [data-pink-finish]');
  log(kind,await getSave());
}
async function unlock(){
  await page.locator(at(0)).waitFor();
  assert.equal(await getSave(),undefined);
  await tap(at(0));
  await inspect('letter');
  assert(!/王子|城堡|王城|王冠/.test(await page.locator('.pink-event').textContent()));
  await tap('[data-pink-read]');
  await guide(1);
  await tap(at(1));
  await mini('shell',[2,1,3]);
  await guide(2);
  await tap(at(2));
  assert(!assets.some(a=>/rose-palace|pinkStage/i.test(a)),'premature stage request');
  await mini('ribbon',[1,3,5,2,4]);
  assert.equal((await getSave()).clues,3);
  await page.locator(at(3)).waitFor();
}
async function enter(cancel=false){
  if(cancel){
    // Delay just the optional chunk, never the application's button events.
    let resume;
    const hold=new Promise(resolve=>{resume=resolve});
    await page.route(/\/pinkStage[-.]/,async route=>{await hold;await route.continue();},{times:1});
    try {
      await tap(at(3));
      await tap('[data-pink-enter]');
      await tap('[data-pink-cancel]');
    } finally { resume(); }
    await page.waitForTimeout(900);
    assert.equal((await map()).mode,'field');
    assert.equal((await getSave()).clues,3);
  }
  await perf.mark('enter');
  await tap(at(3));
  await page.locator(panel('ticket')).waitFor();
  await inspect('ticket');
  const before=Date.now();
  await tap('[data-pink-enter]');
  await page.locator('[data-pink-show="arrival"]').waitFor({timeout:45000});
  await perf.mark('arrival');
  await tick();
  log('arrival',{ms:Date.now()-before,...await map()});
  await page.locator('[data-pink-zone="court"][data-pink-show="none"]').waitFor({timeout:18000});
  await perf.mark('market');
  await inspect('court');
  assert(assets.some(a=>/rose-palace/.test(a)));
}
async function switchOff(){
  const refresh=async()=>{
    const seen=page.waitForResponse(r=>r.url().endsWith(fix));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await seen;
  };
  on=false;
  await refresh();
  await page.locator('.pink-event').waitFor({state:'detached'});
  await tick();
  const d=await map();
  assert(!d.mode && Math.hypot(d.x+257,d.z-124)<5);
  assert.equal(await page.locator('.world[data-new-year]').count(),0);
  await page.keyboard.down('s');
  try {await page.waitForFunction(()=>window.__worldPerf.speed>0);}
  finally{await page.keyboard.up('s');}
  log('switched-off',d);
  on=true;
  await refresh();
  await page.locator('[data-pink-zone="field"]').waitFor();
  assert.equal((await getSave()).clues,3);
  log('reopened',await map());
}
async function leave(){
  await tap('[data-pink-back]');
  await tap('[data-pink-leave]');
  await page.locator('[data-pink-zone="field"]').waitFor();
  const d=await map();
  assert(Math.hypot(d.x+257,d.z-124)<5);
  log('returned',d);
}
async function walk(axis,to) {
  const start=await map(),from=start[axis],d=Math.sign(to-from);
  if(Math.abs(to-from)<.65)return;
  const heading=Math.round(start.heading*2/Math.PI);
  assert(Math.abs(start.heading*2/Math.PI-heading)<.025,'unexpected steering '+start.heading);
  const target=axis==='x'?(d>0?3:1):(d>0?2:0);
  const key='wasd'[(target-heading+12)%4];
  const sprint=Math.abs(to-from)>10;
  if(sprint)await page.keyboard.down('Shift');
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(([axis,to,sign])=>(window.__worldPerf[axis]-to)*sign>-.68,[axis,to,d],{timeout:27000});
  }finally{
    await page.keyboard.up(key);
    if(sprint)await page.keyboard.up('Shift');
  }
  await page.waitForFunction(()=>window.__worldPerf.speed<.08);
  const end=await map();
  assert(Math.abs(end[axis]-to)<2,axis+' target '+to+' landed '+end[axis]);
}
async function visit(i){
  await tap(at(i));await page.locator(panel('visit')).waitFor();
  await inspect('visit'+i);
  log('visit'+i,await map());
}
const confirm=()=>tap('[data-pink-confirm]');
async function playStalls(){
  for(const [i,x,z] of [[3,17,15],[5,17,0],[7,17,-15],[6,-17,-15],[4,-17,0],[2,-17,15]]){
    if(i===6)await walk('z',-12.4);
    await walk('x',x);
    await walk('z',z);
    await visit(i);await confirm();
    if(i===2)await mini('sugar',[1,2,3,4,5,6,7]);
    if(i===4)await mini('weave',['left','right','left','right','left','right']);
    await page.waitForFunction(n=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('skyvale:new-year:')))).stamps&(1<<n),i);
    if(i===5){
      await walk('x',5.2);
      await visit(11);
      await confirm();
      assert.equal((await getSave()).blessed,true);
      await walk('x',17);
    }
  }
  assert.equal((await getSave()).stamps,255);
  await walk('z',30);
}
// Offset the calendar only, in the disposable test tab. Keep RAF, timers,
// browser input and the simulation's frame clock on real elapsed time.
async function crossMidnight(){
  const before=await getSave();
  await page.evaluate(peak=>{
    const from=performance.now();
    const now=()=>Math.trunc(peak-3800+performance.now()-from);
    globalThis.Date=new Proxy(Date,{get:(target,key)=>key==='now'?now:target[key]});
  },Date.parse(dates.midnight));
  async function checkNotice(sel) {
    const notice=page.locator('.pink-event '+sel);
    await notice.waitFor();
    const result=await notice.evaluate(el=>{
      const r=el.getBoundingClientRect(),left=r.left>=-.5&&r.right<=innerWidth*.45;
      const inside=left&&r.top>=0&&r.bottom<=innerHeight;
      const hit=[...el.parentElement.querySelectorAll('button,.pe-midnight,.pe-toast')].some(node=>{
        if(node===el)return false;
        const b=node.getBoundingClientRect();
        return b.width&&b.height&&b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top;
      });
      return {inside,hit,text:el.textContent};
    });
    assert(result.inside&&!result.hit,'sky notice was obscured '+JSON.stringify(result));
    log('midnight-'+sel,result);
  }
  await checkNotice('.pe-midnight');
  await page.locator('.pink-event .pe-toast').filter({hasText:'新年快乐'}).waitFor();
  await checkNotice('.pe-toast');
  await page.locator('.pink-event .pe-midnight').waitFor({state:'detached'});
  await inspect('sky-midnight');
  assert.equal((await getSave()).lit,before.lit,'the countdown volley marked a personal launch');
}

async function checkBook(){
  const drawer=page.locator('[data-pink-panel="book"]');
  const body=drawer.locator('.pe-book-body');
  const info=await body.evaluate(el=>{
    const box=el.getBoundingClientRect();
    const clipped=Array.from(el.querySelectorAll('[data-pink-pin]')).filter(btn=>{
      const b=btn.getBoundingClientRect();
      return b.left<box.left-.5||b.right>box.right+.5||b.top<box.top-.5||b.bottom>box.bottom+.5;
    }).map(el=>el.getAttribute('data-pink-pin'));
    return {clipped,range:el.scrollHeight-el.clientHeight,extra:el.scrollWidth-el.clientWidth};
  });
  log('book-layout',info);
  assert.equal(info.extra,0,'horizontal scrolling in the book');
  assert.deepEqual(info.clipped,[],'hidden directions on the first page');
  if(info.range>0){
    // Inspect the furthest position of the actual scroller. No automatic
    // scroll-into-view before the close target's hit test.
    await body.evaluate(el=>{el.scrollTop=el.scrollHeight});
    await tick();
    const hit=await drawer.locator('[data-pink-close]').evaluate(button=>{
      const r=button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
    assert(hit,'the close button scrolled away with the book');
    await tap('[data-pink-close]');
    await drawer.waitFor({state:'detached'});
    await tap('[data-pink-book]');
    await drawer.waitFor();
  }
}

async function story(){
  await tap('[data-pink-book]');await inspect('book');
  await checkBook();
  await tap('[data-pink-pin="0"]');
  await walk('z',30);
  await walk('x',-17);
  await visit(0);
  await tap('[data-pink-option="1"]');
  await walk('x',17);
  await visit(1);
  await tap('[data-pink-option="2"]');
  assert.equal((await getSave()).stamps,3);
  if(long)await playStalls();
  await walk('x',10);
  await walk('z',22.5);
  await visit(8);await confirm();
  await page.locator('[data-pink-beat]').waitFor();
  await inspect('beat');
  const assist=page.locator('[data-pink-assist]');
  if(await assist.getAttribute('aria-pressed')!=='true')await tap('[data-pink-assist]');
  // Locator retry intervals can become longer than a beat. Observe the
  // same visible cue once per display frame, then send a genuine tap.
  const cue=state=>page.waitForFunction(value=>
    document.querySelector('[data-pink-beat]')?.dataset.pinkWindow===value,
    state,{polling:'raf',timeout:5000});
  const finish=page.locator('[data-pink-finish]');
  for(let i=0;i<6&&!(await finish.isVisible());i++){
    await cue('wait');
    await cue('open');
    await tap('[data-pink-beat]');
  }
  assert(await finish.isVisible(),'three downbeats missed in six attempts');
  await tap('[data-pink-finish]');
  assert.equal((await getSave()).cheered,true);
  await walk('x',5.8);
  await walk('z',-18.2);
  await walk('x',0);
  await visit(10);
  await perf.mark('crown');
  await confirm();
  await page.locator('[data-pink-show="crown"]').waitFor();
  await inspect('crown');
  const start=await map();
  assert(Math.abs(start.z+19.95)<.01&&Math.abs(start.x)<.01);
  await page.keyboard.down('w');
  await page.waitForTimeout(1100);
  await page.keyboard.up('w');
  const locked=await map();
  assert.equal(locked.z,start.z);
  await page.locator('[data-pink-show="sky"]').waitFor({timeout:23000});
  await perf.mark('fireworks');
  log('crowned',await getSave());
  if(portrait){
    // The walk into the court is landscape only. Turn the device after the
    // fixed camera takes over, then test the original pause prompt on exit.
    await page.setViewportSize({width:390,height:844});
    await page.waitForTimeout(540);
    await page.locator('#turn-title').waitFor({state:'hidden'});
  }
  await inspect('sky');
  await tap('[data-pink-quiet]');await tap('[data-pink-quiet]');
  const daytime=async value=>assert.equal(await page.locator('button[data-pink-day]').getAttribute('aria-pressed'),String(value));
  await daytime(false);
  if(long)await tap('[data-pink-triple]');
  for(let i=0;i<(long?12:4);i++){
    if(i===2){
      await tap('button[data-pink-day]');
      await inspect('sky-day');
      if(scope==='midnight'){
        await crossMidnight();
        await daytime(true);
      }
    }
    if(i>0&&i%4===0){
      if(i===4)await tap('[data-pink-triple]');
      await tap('[data-pink-cycle]');
      await inspect('sky-group-'+(1+i/4));
    }
    await tap('[data-pink-shell="'+i+'"]');
    for(let j=0;j<10;j++){
      await tap('[data-pink-fire]');
      if((await getSave()).lit&(1<<i))break;
      await page.waitForTimeout(610);
    }
    assert.equal((await getSave()).lit,(1<<(i+1))-1);
    await daytime(i>=2);
  }
  await tap('[data-pink-cycle]');
  await tap('button[data-pink-day]');
  await daytime(false);
  await tap('button[data-pink-day]');
  await daytime(true);
  log('lights-tested',await getSave());
  if(portrait||long){
    await tap('[data-pink-shutter]');
    await page.locator('[data-pink-photo][open]').waitFor();
    await inspect('sky-picture');
    await tap('[data-pink-photo-close]');
    await page.locator('[data-pink-show="sky"]').waitFor();
    await daytime(true);
    await tap('button[data-pink-day]');
    await daytime(false);
  }
  await tap('[data-pink-skip]');
  await page.locator('[data-pink-zone="court"][data-pink-daylight="true"]').waitFor();
  if(portrait){
    await page.locator('#turn-title').waitFor();
    await page.setViewportSize({width,height});
    await page.locator('#turn-title').waitFor({state:'hidden'});
    await tick();
  }
  await perf.mark('card');
  await tap('[data-pink-postcard]');
  await page.locator('[data-pink-card]').waitFor();
  await page.locator('[data-pink-save]:enabled').waitFor();
  await inspect('card');
  if(!safari){
    const download=page.waitForEvent('download',{timeout:15000});
    await tap('[data-pink-save]');
    const f=await download;
    const bytes=await readFile(await f.path());
    log('postcard',[f.suggestedFilename(),bytes.length,bytes.readUInt32BE(16),bytes.readUInt32BE(20)]);
    assert(f.suggestedFilename().endsWith('.png'));
    assert.equal(bytes.readUInt32BE(16),1536);assert.equal(bytes.readUInt32BE(20),2048);
  }
  await tap('[data-pink-close]');
  log('postcard-saved',await getSave());
}
async function aim(name,trigger='[data-pink-view]'){
  if(trigger)await tap(trigger);
  await page.locator('[data-pink-show="view"]').waitFor();
  await page.locator('[data-pink-shutter]').waitFor();
  await inspect(name);
  await tap('[data-pink-lens]');
  await tap('[data-pink-pose]');
  await tap('[data-pink-next-gift]');
  await tap('[data-pink-quiet]');
  await tap('[data-pink-quiet]');
  await tap('[data-pink-skip]');
  await page.locator('[data-pink-show="none"]').waitFor();
}
async function palace(){
  await perf.mark('terrace');
  await tap('[data-pink-book]');
  await tap('[data-pink-gift="0"]');
  await walk('x',2.6);await walk('z',-24.1);await walk('x',0);
  await visit(17);
  await perf.mark('hall');
  await confirm();
  await page.locator('[data-pink-room="hall"]').waitFor();
  log('hall',await map());
  await inspect('hall');
  await aim('vault');
  await walk('z',0);await visit(19);
  await perf.mark('dance');
  await confirm();
  await page.locator('[data-pink-show="waltz"]').waitFor();
  await page.locator('[data-pink-show="none"]').waitFor({timeout:30000});
  assert.equal((await getSave()).danced,true);
  await perf.mark('gallery');
  if(long){
    for(const sign of [-1,1]){
      await walk('z',-4.2);
      await walk('x',sign*16);
      await walk('z',-24);
      assert(Math.abs((await map()).y-4.5)<.2);
      await walk('x',sign*13.9);
      await visit(sign<0?21:22);
      await confirm();await aim('balcony',null);
      await walk('x',sign*16);
      await walk('z',-4.2);await walk('x',0);
    }
    assert.equal((await getSave()).balcony,3);
    await walk('z',-20);await visit(20);
    await confirm();await aim('throne',null);
  }
  await walk('z',20.7);await visit(18);
  await perf.mark('return-court');
  await confirm();
  await page.locator('[data-pink-room="market"]').waitFor();
  log('dance-saved',await getSave());
}
async function gardens(){
  await walk('z',-10.5);await walk('x',6);await walk('z',7.25);
  await perf.mark('flowers');
  for(const sign of [-1,1]){
    await tap('[data-pink-book]');
    await tap('[data-pink-pin="'+(sign<0?13:14)+'"]');
    await walk('x',sign*36);
    await walk('z',14);
    await visit(sign<0?13:14);
    await tap('[data-pink-option="1"]');
    await aim(sign<0?'river':'letter',null);
    await walk('z',7.25);
  }
  assert.equal((await getSave()).river,1);assert.equal((await getSave()).letter,1);
  await walk('x',41);await walk('z',-7);
  await visit(15);await confirm();await aim('carousel',null);
  await walk('z',2);await walk('x',39);await walk('z',29);await walk('x',46);
  await visit(16);await confirm();await aim('portrait',null);
  log('garden-saved',await getSave());
}
try{
  await start();
  await unlock();
  await enter(scope==='switch');
  if(scope==='switch')await switchOff();
  else {
    if(scope!=='entry')await story();
    if(scope==='hall'||long)await palace();
    if(scope==='garden')await gardens();
    await perf.mark('leave');
    await leave();
  }
  assert.deepEqual(errors,[]);
  report.pass=true;
}catch(e){
  report.failure=e.stack;
  console.log('state',JSON.stringify(await map().catch(()=>null)));
  console.log('assets',assets);
  console.log('errors',errors.slice(0,4));
  console.log('tips',tips.slice(0,4));
  console.error(e);
  process.exitCode=1;
}finally{
  const required=scope==='switch'||scope==='entry'?['enter','arrival']:
    ['enter','arrival','market','fireworks',...(scope==='hall'||long?['hall','dance']:[])];
  report.frames=await perf.finish({required}).catch(e=>({complete:false,error:e.message}));
  if(report.pass&&!report.frames.complete){
    report.pass=false;
    report.failure=report.frames.error??report.frames.issues.join(', ');
    console.error('Incomplete festival trace',report.failure);
    process.exitCode=1;
  }
  await writeFile(out,JSON.stringify(report,null,2));
  await browser.close();
}
