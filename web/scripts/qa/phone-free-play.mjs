// Disposable UI session. No save seeding, script movement, camera overrides or media capture.
// Isolate each room shortcut in a fresh session:
// node scripts/qa/phone-free-play.mjs <local-url> <report> iphone room-action interact|ride|fly
import { chromium, devices, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const [base,out,profile='iphone',scope='smoke',shortcut]=process.argv.slice(2);
const roomLabels={interact:'离境互动',ride:'离境骑行',fly:'离境飞行'};
const fromRoom=scope==='room'||scope==='room-action';
if(scope==='room-action')assert(Object.hasOwn(roomLabels,shortcut),'room-action requires interact, ride or fly');
const url=new URL(base);
assert(['localhost','127.0.0.1'].includes(url.hostname) && out);
url.searchParams.set('playtest','1');
if(fromRoom)url.hash='/world?sanctuary=dawn-cavern';
const android=profile==='android',small=profile==='small';
const width=small?568:android?915:844,height=small?320:android?412:390;
const safari=profile==='webkit';
const browser=safari ? await webkit.launch({executablePath:process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH})
  : await chromium.launch({channel:'chrome'});
const page=await browser.newPage({viewport:{width,height},screen:{width,height},hasTouch:true,isMobile:true,
 deviceScaleFactor:small?2:android?2.625:3,userAgent:devices[android?'Pixel 7':'iPhone 13'].userAgent});
const session=safari?null:await page.context().newCDPSession(page);
const notes=[],errors=[],report={profile,scope,errors,notes};
if(scope==='room-action')report.shortcut=shortcut;
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='error'||/INVALID_OPERATION|CONTEXT_LOST_WEBGL/.test(m.text()))errors.push(m.text().slice(0,170));});
page.setDefaultTimeout(7000);
const tick=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
const log=(name,result=true)=>{notes.push([name,result]); console.log(name,JSON.stringify(result).slice(0,210));};
const open='.play-desk-open',panel='.play-desk',list=panel+'__list',cards=list+' > button',field='.world__canvas canvas';
const btn=(n)=>panel+' nav button:nth-child('+n+')';
const action=(n)=>panel+' footer button:nth-of-type('+n+')';
async function tap(target){
 const loc=typeof target==='string'?page.locator(target):target;
 await loc.waitFor({state:'visible'});
 await loc.scrollIntoViewIfNeeded();
 const b=await loc.boundingBox();
 assert(b && b.width>=43.9 && b.height>=43.9,'small target '+loc+' '+JSON.stringify(b));
 const x=b.x+b.width/2,y=b.y+b.height/2;
 const hit=await loc.evaluate((el,{x,y})=>{
   const top=document.elementFromPoint(x,y);
   return el.contains(top)?null:{tag:top?.tagName,cl:top?.getAttribute('class'),x,y};
 },{x,y});
 assert(!hit,'blocked '+loc+' '+JSON.stringify(hit));
 await page.touchscreen.tap(x,y);
}
async function desk(n=1){
 if(fromRoom && await page.locator('.room-nav[aria-expanded=false]').isVisible())await tap('.room-nav');
 await tap(open);
 await page.locator(panel).waitFor();
 if(n!==1)await tap(btn(n));
 await page.locator(cards).first().waitFor();
}
async function pickGround(){
 await page.locator('.travel-chart__pin').first().waitFor();
 await page.locator('.travel-chart__relief canvas').waitFor();
 const pick=await page.evaluate(()=>{
  const r=document.querySelector('.travel-chart__paper').getBoundingClientRect();
  for(let x=innerWidth*.3;x<innerWidth*.72;x+=25)for(let y=100;y<innerHeight-115;y+=25){
   if(document.elementFromPoint(x,y)?.matches('.travel-chart__paper'))return {x,y,ratio:[(x-r.x)/r.width,(y-r.y)/r.height]};
  }
 });
 assert(pick,'no clear chart point');
 await page.touchscreen.tap(pick.x,pick.y);
 await tap('.travel-chart__point-warp');
 await page.locator('#travel-log').waitFor({state:'detached'});
}
async function waitForRoom(){
 await page.locator('.room-guide[data-place="dawn-cavern"]').waitFor({timeout:60000});
 await page.waitForFunction(()=>document.elementFromPoint(
   document.querySelector('.room-nav').getBoundingClientRect().x+8,
   document.querySelector('.room-nav').getBoundingClientRect().y+8)?.closest('.room-nav'));
}
async function roomAction(kind){
 await waitForRoom();
 const before=await snapshot();
 assert(!before.ride&&!before.glide,'expected a fresh room on foot');
 const footer=page.locator(panel+' footer');
 const control=label=>footer.getByRole('button',{name:label,exact:true});
 const label=roomLabels[kind];
 log('room-action',{kind,label,before});
 await desk();
 await inspect();
 await tap(control(label));
 await closed();
 await page.locator('.room-guide').waitFor({state:'detached'});
 await page.waitForFunction(kind=>{
   const t=window.__worldPerf;
   if(!t.travellerVisible||!t.companionVisible)return false;
   if(kind==='interact')return !t.riding&&!t.gliding&&!!document.querySelector('.partner-gestures[open]');
   if(t.partnerUid||!(t.petRadius<.5))return false;
   return kind==='ride'?t.riding&&!t.gliding:t.gliding&&!t.landing&&t.flightPose?.height>.35;
 },kind,{timeout:15000});
 const outside=await snapshot();
 assert.equal(outside.traveller,before.traveller);
 log('room-'+kind+'-outside',outside);
 if(kind==='interact'){
   await tap('.partner-gestures [data-gesture="pet"]');
   await page.waitForFunction(()=>window.__worldPerf.partnerAction==='pet');
   await tap('.partner-gestures__close');
   await page.locator('.partner-gestures').waitFor({state:'detached'});
 }else{
   if(kind==='ride'){
     const moved=await walk();
     assert(moved.ride&&moved.visiblePet&&Math.hypot(moved.x-outside.x,moved.z-outside.z)>.2,'mount did not move');
     log('room-ride-motion',moved);
   }else{
     log('room-flight-height',await page.evaluate(()=>window.__worldPerf.flightPose.height));
   }
   await desk();
   await tap(control(kind==='ride'?'下骑':'降落'));
   await closed();
 }
 await page.waitForFunction(()=>{
   const t=window.__worldPerf;
   return !t.riding&&!t.gliding&&!t.landing&&!t.jumping&&t.travellerVisible&&t.companionVisible;
 },null,{timeout:15000});
 await page.locator(open).waitFor();
 assert.equal(await page.locator('.room-guide').count(),0);
 log('room-'+kind+'-finished',await snapshot());
}
async function room(){
 await waitForRoom();
 for(const [n,kind] of [[1,'traveller'],[2,'pet'],[3,'wild']]){
   await desk(n);await inspect();
   const card=page.locator(cards+':not([aria-pressed=true])').first();
   const label=await card.locator('b').innerText();
   await tap(card);await closed();
   await page.waitForFunction(({n,label})=>{
     const t=window.__worldPerf;
     return n===1 ? t.travellerVisible && (!t.travellerName || t.travellerName===label) :
       t.companionVisible && t.followerName===label && !!t.partnerUid===(n===3);
   },{n,label},{timeout:15000});
   assert(await page.locator('.room-nav[aria-expanded=false]').isVisible());
   log('room-'+kind,label);
 }
 const before=await snapshot();
 await desk();await tap(btn(4));await closed();
 await pickGround();
 await page.locator('.room-guide').waitFor({state:'detached'});
 await page.waitForFunction(()=>window.__worldPerf.partnerUid && window.__worldPerf.companionVisible);
 const after=await snapshot();
 assert(after.pet===before.pet && Math.hypot(after.x-before.x,after.z-before.z)>1);
 log('room-warp',after);
}
async function closed(){
 await page.locator(panel).waitFor({state:'detached'});
 await tick();
}
async function snapshot(){
 return page.evaluate(()=>{
  const t=window.__worldPerf;
  return {traveller:t.travellerName,visible:t.travellerVisible,pet:t.followerName,visiblePet:t.companionVisible,
   guest:!!t.partnerUid,ride:t.riding,glide:t.gliding,radius:t.petRadius,x:t.x,y:t.y,z:t.z};
 });
}
async function inspect(){
 const state=await page.evaluate(()=>{
  const d=document.querySelector('.play-desk');
  if(!d)return null;
  const box=n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)};
  return {list:box(d.querySelector('.play-desk__list')),dialog:box(d.closest('.dialog')),page:d.querySelector('[data-page]').dataset.page,
    overscroll:[d,...d.querySelectorAll('nav,footer,.play-desk__list,.play-desk__search')].map(n=>n.scrollWidth-n.clientWidth),
    clipped:[...d.querySelectorAll('b,small')].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.textContent)};
 });
 log('layout',state);
 assert(state && state.list[3]>=54 && state.overscroll.every(d=>d<3),'unusable sheet '+JSON.stringify(state));
}
async function walk() {
 // WebKit's automation API exposes tap but no multi-point dispatch.
 // Keep taps native and use keyboard movement only for that engine.
 if(!session){
   await page.keyboard.down('w');
   try {await page.waitForFunction(()=>window.__worldPerf.speed>1);
     await page.waitForTimeout(340);return await snapshot();}
   finally {await page.keyboard.up('w');}
 }
 const pad=await page.locator('.adventure-controls__stick').boundingBox();
 assert(pad);
 const x=pad.x+pad.width/2,y=pad.y+pad.height/2;
 const send=(type,touchPoints=[])=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
 await send('touchStart',[{x,y,id:4}]);
 await send('touchMove',[{x,y:y-55,id:4}]);
 try {await page.waitForFunction(()=>window.__worldPerf.speed>1);
   await page.waitForTimeout(340);return await snapshot();}
 finally {await send('touchEnd');}
}
async function run(){
 if(session&&!android&&!small)await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:47,right:47,top:0,bottom:21}});
 await page.goto(url.href,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 && !document.querySelector('.world__loading'),null,{timeout:120000});
 await page.locator(field).waitFor();
 await page.waitForTimeout(360);
 log('start',await snapshot());
 if(scope==='room-action')return roomAction(shortcut);
 if(scope==='room')await room();
 if(safari||small){
   for(let i=0;i<4;i++){
     await tap('.world__travel-toggle');
     await page.locator('.world__travel-toggle[aria-expanded=true]').waitFor();
     await tap('.world__travel-toggle');
     await page.locator('.world__travel-toggle[aria-expanded=false]').waitFor();
   }
   for(let i=0;i<3;i++){
     await tap('.chart-shortcut');
     await tap('#travel-log .rpg-close');
     await page.locator('#travel-log').waitFor({state:'detached'});
   }
   log('repeat-controls',{drawer:4,map:3});
 }
 await desk();
 await inspect();
 const entry=page.locator(cards);
 const count=await entry.count();
 log('appearances',count);
 assert(count>=4);
 const people=await entry.locator('b').allTextContents();
 const old=await page.locator(cards+'[aria-pressed=true] b').innerText();
 for(const name of (scope==='all'?people:people.filter(n=>n!==old).slice(-1))){
   await tap(entry.filter({has:page.getByText(name,{exact:true})}));
   await closed();await page.waitForFunction(()=>window.__worldPerf.travellerVisible,null,{timeout:15000});
   await desk();
   assert.equal(await page.locator(cards+'[aria-pressed=true] b').innerText(),name);
   const actual=await snapshot();
   if(actual.traveller)assert.equal(actual.traveller,name);
   assert(actual.visible);log('appearance',name);
 }
 await tap(btn(2));await inspect();
 assert.equal(await entry.count(),13);
 for(const n of (scope==='all'?Array.from({length:13},(_,i)=>12-i):[12])){
   const name=await entry.nth(n).locator('b').innerText();
   await tap(entry.nth(n));
   await closed();
   await page.waitForFunction(()=>window.__worldPerf.companionVisible,null,{timeout:15000});
   const actual=await snapshot();
   if(actual.pet)assert.equal(actual.pet,name);
   await desk(2);
   assert.equal(await page.locator(cards+'[aria-pressed=true] b').innerText(),name);
   log('native',n+1);
 }
 await tap(btn(3));await inspect();
 const seen=new Set();
 for(let p=0;p<8;p++){
   for(const name of await entry.locator('b').allTextContents())seen.add(name);
   if(p<7)await tap(panel+'__search [aria-label="下一页"]');
 }
 log('wild-count',seen.size);assert.equal(seen.size,87);
 const last=await entry.last().locator('b').innerText();
 const search=page.locator(panel+'__search input');
 const checkWild=scope==='all'?[...seen]:[last];
 const liveWild=report.liveWild=[];
 for(const name of checkWild){
   if(liveWild.length)await desk(3);
   await search.fill(name);
   const target=entry.filter({has:page.getByText(name,{exact:true})});
   assert.equal(await target.count(),1,'wild card '+name);
   await tap(target);
   await closed();
   await page.waitForFunction(expected=>{
     const world=window.__worldPerf;
     return world.partnerUid && world.companionVisible && world.followerName===expected;
   },name,{timeout:15000});
   const companion=await snapshot();
   assert(companion.visible && companion.guest && !companion.ride && !companion.glide);
   assert(Number.isFinite(companion.radius) && companion.radius>0,'invalid spacing for '+name);
   liveWild.push(name);
   if(liveWild.length%12===0)log('wild-switched',liveWild.length);
 }
 assert.equal(liveWild.length,checkWild.length);
 log('wild-switched',liveWild.length);
 const guest=await snapshot();
 log('wild',guest);
 const moving=await walk();
 assert(moving.guest && moving.visiblePet && Math.hypot(moving.x-guest.x,moving.z-guest.z)>.2);
 log('following',moving);
 await page.waitForFunction(()=>window.__worldPerf.speed<.1);
 await tap('.field-pet--guest');
 await tap('.partner-gestures [data-gesture="pet"]');
 await page.waitForFunction(()=>window.__worldPerf.partnerAction==='pet');
 await tap('.partner-gestures__close');
 await page.locator('.partner-gestures').waitFor({state:'detached'});
 assert((await snapshot()).guest,'lost follower after closing tray');
 log('interaction');
 await desk();await tap(action(2));await closed();
 await page.waitForFunction(()=>document.querySelector('[aria-pressed=true] [data-mark=hoof]')||window.__worldPerf.riding);
 const mounted=await walk();log('mounted',mounted);
 assert(!mounted.guest && mounted.visiblePet && mounted.radius<.5);
 await desk();await tap(action(2));await closed();
 await page.waitForFunction(()=>window.__worldPerf.partnerUid && window.__worldPerf.companionVisible);
 await desk();await tap(action(3));await closed();
 await page.waitForFunction(()=>window.__worldPerf.gliding && window.__worldPerf.companionVisible);
 const air=await snapshot();log('air',air);
 assert(air.visible && air.radius<.5);
 await desk(2);await tap(entry.nth(1));await closed();
 await page.waitForFunction(()=>!window.__worldPerf.gliding && !window.__worldPerf.partnerUid && window.__worldPerf.companionVisible,null,{timeout:15000});
 log('switched-on-landing',await snapshot());
 await desk();await tap(btn(4));await closed();
 await pickGround();
 const after=await snapshot();
 assert(Math.hypot(after.x-air.x,after.z-air.z)>1 && Number.isFinite(after.y));
 log('teleported',after);
 await desk();await tap('.dialog:has(.play-desk) button[aria-label="关闭"]');await closed();
}
try {
 await run();
 assert.deepEqual(errors,[]);
 report.ok=true;
} finally {
 if(!report.ok && !page.isClosed()){
   console.log('stopped',await snapshot().catch(()=>null),errors.slice(0,4));
   console.log('visible',await page.locator('body').innerText().then(t=>t.slice(-280)).catch(()=>null));
 }
 await writeFile(out,JSON.stringify(report,null,2));await browser.close();
}
