// Fresh profile, no pre-completed chapters or injected XP. Test both save slots via the visible controls.
import { chromium } from 'playwright';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';
const [url,dir,mode='full']=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
const species=Object.keys(JSON.parse(await readFile('src/world/rpg/companionSpecies.json','utf8')).species);
const browser=await chromium.launch({channel:'chrome'});
await mkdir(dir,{recursive:true});
const report={errors:[],layouts:[],flags:[]};
try{
 const desktop=mode==='desktop';
 const viewport=desktop?{width:1440,height:900}:{width:844,height:390};
 const page=await browser.newPage({viewport,screen:viewport,isMobile:!desktop,hasTouch:!desktop,deviceScaleFactor:1});
 page.setDefaultTimeout(6500);
 page.on('pageerror',e=>report.errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text().slice(0,300))});
 const ready=()=>page.waitForFunction(()=>window.__worldShaderWarmupDone&&window.__worldPerf&&!document.querySelector('.world__loading'),null,{timeout:90000});
 const shot=async id=>{
   await page.waitForTimeout(240);
   await page.screenshot({path:join(dir,id+'.png')});
   await writeFile(join(dir,id+'.txt'),await page.locator('body').ariaSnapshot());
   const layout=await page.evaluate(()=>{
     const controls=[...document.querySelectorAll('.world__detail-switch,.world__travel-toggle,.explore-tool,.explore-mode,.world__log-head .rpg-close,.world__log-switch button,.travel-chart__warp,.world__companion-ability,.world__mission-bearing,.world__weather-pill,.world__hud-actions>.btn,.world__hud-actions>.voyage-mail,.adventure-controls button,.travel-chart__tools button')];
     const hidden=[],targets=[];
     const field=!!document.querySelector('.world[data-field-ui]');
     const isMap=!!document.querySelector('#travel-log');
     for(const el of controls){
       if(!el.checkVisibility()||getComputedStyle(el).visibility==='hidden'||el.closest('[inert]'))continue;
       const r=el.getBoundingClientRect();
       if(matchMedia('(pointer:coarse)').matches && el.matches('.adventure-controls button,.explore-tool,.world__travel-toggle,.world__companion-ability,.world__weather-pill,.world__hud-actions>.btn,.travel-chart__tools button,.world__log-switch button')){
         const style=getComputedStyle(el);
         const label=el.ariaLabel||el.innerText;
         const tint=style.backgroundImage==='none'?style.backgroundColor:style.backgroundImage;
         const amber=/rgba?\(\s*(?:77, 44, 26|81, 50, 35|161, 93, 30|113, 67, 42|121, 68, 21|53, 34, 21)/.test(tint);
         const hits=[[-.3,0],[.3,0],[0,-.3],[0,.3]].every(([dx,dy])=>el.contains(document.elementFromPoint(r.x+r.width*(.5+dx),r.y+r.height*(.5+dy))));
         const art=el.querySelector('.voyage-icon')?.getBoundingClientRect();
         const painted=field && !!art && art.height>=20 && art.width>=20;
         // The clock and mode buttons pair their emblems with a written
         // caption. Require the full caption to fit, as on the map tabs.
         const captioned=isMap ? !!el.closest('.travel-chart__tools,.world__log-switch')
           : el.matches('.explore-mode,.world__weather-pill') && !!el.closest('#world-travel-actions:has(.world__travel-toggle[aria-expanded=true])');
         const paper=field && captioned && el.innerText.trim().length>=2 &&
           parseFloat(style.fontSize)>=11 && !['transparent','rgba(0, 0, 0, 0)'].includes(style.color) &&
           el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1;
         const stick=field&&el.matches('.adventure-controls__stick')&&tint.includes('radial-gradient')&&r.width>=80;
         targets.push({label,painted,paper,stick,width:Math.round(r.width),height:Math.round(r.height),tint,amber,hits});
       }
       if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))hidden.push(el.className+' '+el.innerText);
     }
     const glass=[...document.querySelectorAll('#travel-log,.dialog,.companion-roster__card,.world__quest-box,.world__pilot-deck,.world__hud-actions')]
       .filter(el=>el.getClientRects().length && getComputedStyle(el).visibility==='visible')
       .map(el=>({name:el.className,tab:el.dataset.tab,fill:getComputedStyle(el).backgroundImage,
         color:getComputedStyle(el).backgroundColor,roster:!!el.querySelector('.companion-roster'),
         relief:!!el.querySelector('.travel-chart canvas[data-painted=true]')}));
     return {field,size:[innerWidth,innerHeight],hidden,targets,glass,panels:document.querySelector('.world')?.dataset.panels};
   });
   report.layouts.push({id,...layout});
 };
 const press=button=>desktop?button.click():button.tap();
 const tap=s=>press(page.locator(s).first());
 const menu=async()=>{if(await page.locator('.world__travel-toggle').getAttribute('aria-expanded')!=='true') await tap('.world__travel-toggle')};
 const flags=async value=>{
   const a=await page.evaluate(()=>[window.__worldPerf.gate1,window.__worldPerf.gate2,document.querySelector('.world').dataset.playtest==='true']);
   report.flags.push(a);assert.deepEqual(a,[value,value,value]);
 };
 const entry=new URL(url);
 entry.searchParams.set('playtest','1');
 entry.hash='/world';
 await page.goto(entry.href,{waitUntil:'commit'});
 await ready();
 await shot('explore');
 await flags(true);
 if(desktop){
   const flag=()=>page.locator('.world').getAttribute('data-panels');
   const state=await flag();
   const detail=page.locator('.world__detail-switch');
   const assertSide=async expected=>{
     assert.equal(await flag(),expected);
     assert.equal(await detail.getAttribute('aria-expanded'),String(expected==='expanded'));
     assert.equal(await page.locator('.explore-fold').getAttribute('aria-expanded'),String(expected==='expanded'));
   };
   await assertSide(state);
   await tap('.world__detail-switch');
   await assertSide(state==='expanded'?'folded':'expanded');
   await shot('compass-switch');
   await tap('.world__detail-switch');
   await assertSide(state);
   const party=page.locator('.field-party');
   assert.equal(await party.locator('.field-pet').count(),6);
   const names=()=>party.locator('.field-pet').evaluateAll(p=>p.map(e=>e.dataset.member));
   const ids=await names();
   await tap('.field-party__fold');
   assert.equal(await party.locator('.field-pet').count(),1);
   await shot('party-folded');
   await tap('.field-party__fold');
   assert.deepEqual(await names(),ids);
   const partner=party.locator('[aria-pressed=true]');
   const lead=await partner.getAttribute('data-member');
   await party.locator('[aria-pressed=false]').first().click();
   assert.notEqual(await partner.getAttribute('data-member'),lead);
   await party.locator('[data-member="'+lead+'"]').click();
   assert.equal(await partner.getAttribute('data-member'),lead);
   assert.match(await partner.getAttribute('aria-label'),/打开伙伴名册/);
   await partner.click();
   await page.locator('.companion-roster__card').first().waitFor();
   assert.equal(await page.locator('.companion-roster__card').count(),species.length);
   await page.keyboard.press('Escape');
   await page.locator('.companion-roster__card').first().waitFor({state:'hidden'});
   await assertSide(state);
   report.compass={ids,lead,initial:state,toggled:true,restored:true,roster:true};
 }
 const toggleSide=async expanded=>{
   if(!desktop)await menu();
   await tap('.explore-fold');
   assert.equal(await page.locator('.explore-fold').getAttribute('aria-expanded'),String(expanded));
   assert.equal(await page.locator('.world').getAttribute('data-panels'),expanded?'expanded':'folded');
   assert.equal(await page.locator('.world__travel-toggle').getAttribute('aria-expanded'),'false');
 };
 await toggleSide(true);await shot('sidebar');
 await toggleSide(false);
 await menu();await shot('menu');
 await tap('.world__travel-toggle');
 await tap('.chart-shortcut');
 await page.locator('.travel-chart canvas[data-painted=true]').waitFor();
 await shot('chart');
 assert.equal(await page.locator('.world__ledger').count(),0);
 await tap('.world__log-switch button:has-text("手记")');
 await shot('journal');
 assert.equal(await page.locator('.world__ledger button:disabled').count(),0);
 // Confirm the optional study route remains available in both adventure slots.
 await tap('.world__preferences summary');
  const returnLink=page.locator('.world__preferences a[href="#/start"]');
  await returnLink.waitFor({state:'visible'});
  assert.equal(await returnLink.innerText(),'返回启程页');
  assert.doesNotMatch(await page.locator('.world__preferences').innerText(),/智识学习|实验室|模型训练/);
 await tap('.world__preferences summary');
 await tap('.world__log-switch button:first-child');
 await tap('.rpg-close[aria-label="关闭旅图"]');
 await page.keyboard.press('m');
 await page.locator('#travel-log').waitFor();
 await page.keyboard.press('m');
 await page.locator('#travel-log').waitFor({state:'hidden'});
 await menu();
 await press(page.getByRole('button',{name:/^伙伴\s*\(/}));
 await page.locator(desktop?'.companion-roster__card':'.album-roll button').first().waitFor();
 await shot('team');
 assert.equal(await page.locator('.world').evaluate(el=>el.inert),true);
 assert.equal(await page.locator('.world__travel-toggle').getAttribute('aria-expanded'),'false');
 assert.equal(await page.locator(desktop?'.companion-roster__card':'.album-roll button').count(),species.length);
 if(!desktop)await press(page.getByRole('button',{name:/查看山岚翎/}));
 await press(page.getByRole('button',{name:/山岚翎.*设为同行/}));
 await page.keyboard.press('Escape');
 await page.locator(desktop?'.companion-roster__card':'.album-roll button').first().waitFor({state:'hidden'});
 if (await page.locator('.world__travel-toggle').getAttribute('aria-expanded')==='true') await tap('.world__travel-toggle');
 await page.getByRole('button',{name:/乘风飞行/}).first().waitFor();
 if(mode==='full'){
   for(const width of [667,932,568]){
     await page.setViewportSize({width,height:width===568?320:width===667?375:430});
     await shot('explore-'+width);
     await menu();await shot('menu-'+width);await tap('.world__travel-toggle');
     await tap('.chart-shortcut');
     await page.locator('.travel-chart canvas[data-painted=true]').waitFor();
     await shot('chart-'+width);
     await page.keyboard.press('Escape');
   }
   await page.setViewportSize(viewport);
   await menu();
   await Promise.all([page.waitForURL(/playtest=0/),tap('.explore-mode')]);
   await ready();await flags(false);await shot('normal');
   await menu();
   await Promise.all([page.waitForURL(/playtest=1/),tap('.explore-mode')]);
   await ready();await flags(true);
   await page.getByRole('button',{name:/乘风飞行/}).first().waitFor();
   await shot('restored');
 }
 const shells=report.layouts.flatMap(l=>l.glass.map(s=>({...s,field:l.field}))).filter(s=>/world__log$|^dialog\b/.test(s.name));
 // The chart is a full-screen relief over ocean blue. The journal and
 // companion book use different paintings under the same translucent glaze.
 assert.ok(shells.some(s=>s.tab==='chart') && shells.some(s=>s.tab==='journal') && shells.some(s=>s.roster),JSON.stringify(shells));
 assert.ok(shells.length>=2 && shells.every(s=>{
   if(s.tab==='chart')return s.relief && s.color==='rgb(44, 131, 148)' && s.fill==='none';
   const scene=s.tab==='journal'?'starfall-lake':s.roster?'first-light':null;
   return scene && s.fill.includes('/art/panels/'+scene+'.webp') &&
     s.fill.includes('linear-gradient(121deg') && s.fill.includes('linear-gradient(123deg');
 }),JSON.stringify(shells));
 assert.deepEqual(report.errors,[]);
 assert.deepEqual(report.layouts.filter(l=>l.hidden.length).map(l=>[l.id,l.hidden]),[]);
 if(!desktop){
   const keys=report.layouts.flatMap(l=>l.targets.map(t=>({...t,id:l.id})));
   assert.ok(keys.length>40);
   assert.deepEqual(keys.filter(t=>!(t.amber||t.painted||t.paper||t.stick)||!t.hits||t.width<44||t.height<44),[]);
 }
 report.passed=true;
}finally{
 await writeFile(join(dir,'playtest.json'),JSON.stringify(report,null,2));
 await browser.close();
}
