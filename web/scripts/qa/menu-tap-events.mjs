// Simulate both iOS-style pointer+touch event ordering and delayed native
// clicks. Actual browser dispatch is covered by phone-icon-response.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bindMenuTaps} from '../../src/world/ui/menuTaps.ts';

class Bus {
  listeners=new Map();
  addEventListener(name,fn,options){
    if(name==='touchstart'||name==='touchmove'||name==='pointermove')
      assert.equal(options?.passive,true,name+' must preserve scrolling');
    (this.listeners.get(name)??this.listeners.set(name,new Set()).get(name)).add(fn);
  }
  removeEventListener(name,fn){assert(this.listeners.get(name)?.delete(fn));}
  emit(type,fields={}){
    const event={type,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},
      stopImmediatePropagation(){this.halted=true;},...fields};
    for (const fn of this.listeners.get(type)??[]) {fn(event);if(event.halted)break;}
    return event;
  }
  get count(){return [...this.listeners.values()].reduce((sum,s)=>sum+s.size,0);}
}
globalThis.window=new Bus();
globalThis.document=new Bus();
globalThis.Element=class {
  constructor(parent){this.parent=parent;}
  closest(selector){return this.parent?.closest(selector);}
};
globalThis.HTMLButtonElement=class extends Element {
  clicks=0;
  isConnected=true;
  contains(el){return el===this||el?.parent===this;}
  matches(){return !!this.disabled||!!this.ariaDisabled;}
  closest(selectors){return selectors.includes('[data-quick-tap]')?this:(this.portal?{}:null);}
  click(){this.clicks++;}
};
const root={contains:node=>node.local};
const a=new HTMLButtonElement(),b=new HTMLButtonElement(),icon=new Element(a);
a.local=true;b.portal=true;
const stick=new Element(),other=new HTMLButtonElement();
let now=0,top=icon;
document.elementFromPoint=()=>top;
const detach=bindMenuTaps(root);
const contact=(target=icon,x=120,id=1)=>({identifier:id,target,clientX:x,clientY:200});
const touch=(type,t,cancelable=true,extra={})=>document.emit('touch'+type,{
  changedTouches:Array.isArray(t)?t:[t],cancelable,timeStamp:++now,...extra,
});
const pointer=(type,t,id=t.identifier+50,pointerType='touch')=>window.emit('pointer'+type,{
  ...t,pointerId:id,pointerType,timeStamp:++now,
});
const compatibility=(t,extra={})=>window.emit('click',{
  ...t,pointerId:t.identifier+50,pointerType:'touch',timeStamp:++now,isTrusted:true,detail:1,...extra,
});
const first=contact(),second=contact(b,270,2);
function tap(t=first,cancelable=true,reversed=false){
  top=t.target;
  if(!reversed)pointer('down',t);
  touch('start',t);
  if(reversed)pointer('down',t);
  pointer('up',t);
  return touch('end',t,cancelable);
}
assert(tap().defaultPrevented);
assert(tap(first,true,true).defaultPrevented);
assert.equal(a.clicks,2,'two valid quick taps must both activate');
tap(first,false);
pointer('down',contact(stick,60,7));
tap(second,false,true);
assert.equal(a.clicks,3);assert.equal(b.clicks,1);
assert(!compatibility(first,{detail:0}).halted,'keyboard access');
assert(!compatibility(first,{isTrusted:false}).halted,'programmatic access');
assert(!compatibility(first,{pointerType:'mouse'}).halted,'mouse access');
assert(!compatibility(first,{pointerId:716}).halted,'different pointer');
assert(compatibility(first).halted,'first late click blocked after second finger');
assert(!compatibility(first).halted,'receipt consumed once');
assert(compatibility(second,{pointerType:undefined,pointerId:undefined}).halted,'legacy click');
tap(first,false);now+=701;
assert(!compatibility(first).halted,'receipt expiration');
const previous=a.clicks;
for (const reversed of [true,false]){
  if(!reversed)pointer('down',first);
  touch('start',first);
  if(reversed)pointer('down',first);
  pointer('cancel',first);touch('end',first);
}
touch('start',first);touch('cancel',first);touch('end',first);
touch('start',first);touch('move',contact(icon,134));touch('end',first);
touch('start',first);top=b;touch('end',first);top=icon;
for(const k of ['ariaDisabled','disabled','isConnected']){
  touch('start',first);a[k]=k!=='isConnected';touch('end',first);a[k]=!a[k];
}
for(const k of ['ariaDisabled','disabled']){
  a[k]=true;touch('start',first);a[k]=false;touch('end',first);
  assert.equal(a.clicks,previous,k+' at press time must not activate after re-enabling');
}
touch('start',first);touch('end',first,true,{defaultPrevented:true});
for(const key of ['orientationchange','blur','pagehide','visibilitychange']){
  touch('start',first);(key==='visibilitychange'?document:window).emit(key);touch('end',first);
}
assert.equal(a.clicks,previous,'canceled, dragged or covered contacts cannot activate');
pointer('down',first);pointer('up',first);
assert(!compatibility(first).halted,'pointer-only devices use native click');
assert(!tap(contact(stick)).defaultPrevented,'movement control retained');
assert(!tap(contact(other)).defaultPrevented,'outside game / modal');
assert.equal(other.clicks,0);
// The generic [data-quick-tap] fixture above cannot catch missing HUD selectors.
// These controls have ordinary click handlers and no explicit tap attribute.
// .room-nav and .room-choice live inside the tools and modes respectively.
// Check the two shared layouts that distinguish exits from game actions.
const jsx=name=>readFileSync(new URL('../../src/world/ui/'+name+'.tsx',import.meta.url),'utf8');
for(const file of ['CompanionCapture','WildCapture']){
  const headers=jsx(file).split('className="world__capture-head"').slice(1).map(s=>s.split('</div>')[0]);
  assert.equal(headers.length,2,file);
  assert.match(headers[0],/<\/strong>\s*<button\b[^>]*onClick=\{onClose\}/,file+' exit');
  assert.match(headers[1],/<\/output>\s*<button\b[^>]*className="world__capture-confirm"/,file+' confirmation');
}
const rituals=jsx('AdventureRituals').split('<Dialog ').slice(1).map(s=>s.split('</Dialog>')[0]);
assert(rituals.some(dialog=>dialog.includes('footer=')&&dialog.includes('className="guide-visit"')));
assert(rituals.some(dialog=>dialog.includes('footer=')&&dialog.includes('onClick={raise}')&&!dialog.includes('className="guide-visit"')));
const preferences=jsx('WorldPreferences');
assert.match(preferences,/className="wp-tabs"[^>]*>[\s\S]*?<button key=\{key\}[^>]*aria-pressed=/);
assert.equal((preferences.match(/className="wp-choices" role="group"[^>]+>/g)??[]).length,2);
for (const setting of ['battleHand','buttonScale'])assert(preferences.includes('aria-pressed={'+setting+' ===')||
  preferences.includes('aria-pressed={settings.'+setting+' ==='),setting+' selection');
const hud=['.field-party button','.field-bearing','.travel-chart__pin','.travel-chart__tools button',
  '.world__log-head button','#world-travel-actions > button:not([data-fullscreen-trigger])',
  '.world__preferences > .wp-tabs > button','.world__preferences .wp-choices > button[aria-pressed]'];
const guideFooter='.dialog--scroll-body > .dialog__foot > button.btn';
const portalIcons=new Set(['.sj-close','.dialog__head button[aria-label="关闭"]',guideFooter,
  '.secret-crown > button.secret-icon','.sbp__head-side > button[aria-label="返回伙伴选择"]',
  '.badge-wall__head > button','.stv__collapse']);
const icons=['.room-tools button','.room-modes button','.room-extra > button.btn',
  ...hud,'.camp-record','.world__detail-switch',
  '.world__cores-pill','.city-open','.world__sector-pill','.world__objective-actions button',
  '.world__spark-comms-close','.hall-trial header button','.wind-lamp-close',
  '.world__citizen > button.city-service','.world__hud-bottom .world__island-actions > button',
  '.wild-meet-hud__lock','.wild-meet-hud__quiet','.world__capture-head > strong + button',
  '.visit > header > button',...portalIcons];
const namedButton=(selector,portal=false,guide=false)=>{
  const button=new HTMLButtonElement();
  button.local=!portal;
  const dialog={querySelector:query=>query==='.guide-visit'&&guide?{}:null};
  button.matches=query=>query===selector||!!button.disabled||!!button.ariaDisabled;
  button.closest=selectors=>selectors.split(',').includes(selector)?button:
    portal && (selectors==='[role="dialog"],dialog'||selectors==='[role="dialog"]')?dialog:null;
  return button;
};
const movingFinger=contact(stick,55,22);
pointer('down',movingFinger);
touch('start',movingFinger);
for(const [i,selector] of icons.entries()){
  const button=namedButton(selector,portalIcons.has(selector),selector===guideFooter);
  const t=contact(new Element(button),300+30*i,40+i);
  top=t.target;
  pointer('down',t);touch('start',t);
  touch('move',contact(stick,80+i,22));
  pointer('up',t);
  touch('end',t,false);
  assert.equal(button.clicks,1,selector+' must work without a native click');
  assert(compatibility(t).halted,selector+' duplicate click');
  // A thumb that moved to scroll and returned to its starting point cannot
  // tap. Nor can a stationary thumb click through a newly opened overlay.
  pointer('down',t);touch('start',t);
  assert(!touch('move',{...t,clientY:t.clientY+10}).defaultPrevented,selector+' scroll');
  pointer('up',t);touch('end',t);
  pointer('down',t);touch('start',t);top=other;pointer('up',t);touch('end',t);
  assert.equal(button.clicks,1,selector+' canceled or covered');
}
for (const [i,selector] of hud.entries()){
  const button=namedButton(selector),t=contact(new Element(button),220+50*i,130+i);
  // Coalesced TouchEvents may expose just the endpoints. The matching pointer
  // still crossed the scroll threshold before the thumb returned to the icon.
  top=t.target;
  pointer('down',t);touch('start',t);
  pointer('move',{...t,clientY:t.clientY+18});pointer('move',t);
  pointer('up',t);touch('end',t,false);
  assert.equal(button.clicks,0,selector+' pointer excursion must cancel a tap');
  assert(compatibility(t).halted,selector+' no native toggle after slide');
  for(let j=1;j<=8;j++){
    if(j%2)pointer('down',t);
    touch('start',t);
    if(!(j%2))pointer('down',t);
    pointer('move',{...movingFinger,clientY:235});
    pointer('move',{...t,clientX:t.clientX+4});
    pointer('up',t);touch('end',t,false);
    assert.equal(button.clicks,j,selector+' repeated taps during movement');
    assert(compatibility(t).halted,selector+' one toggle per release');
  }
}
pointer('up',movingFinger);touch('end',movingFinger);
const training=namedButton(guideFooter,true,false);
assert(!tap(contact(training)).defaultPrevented,'a training dialog uses the same footer but has no guide');
assert.equal(training.clicks,0);
for(const excluded of ['[data-fullscreen-trigger]','#world-travel-actions > button','.action-hud__stick',
  '.adventure-controls__stick','.adventure-controls__actions button','.world__interact-prompt',
  '.companion-ability','.world__capture-confirm','.world__capture-head > button','.visit button',
  '.secret-stage','.secret-frame button','.dialog__foot button','.world__preferences button',
  '.wp-apply','.wp-reset','.world__preferences .wp-choices > button']){
  const button=namedButton(excluded);
  assert(!tap(contact(button)).defaultPrevented,excluded+' must own its input');
  assert.equal(button.clicks,0);
}
// A new finger lands at the exact point exposed when the previous tap closed
// a sheet. Preserve its native input while consuming only the old duplicate.
const late=contact(b,270,92);
tap(late,false);
const canvas=contact(stick,270,93);
pointer('down',canvas);
assert(!compatibility(canvas,{pointerType:undefined,pointerId:undefined}).halted,'unidentified new input');
assert(!compatibility(canvas).halted,'unrelated new pointer');
assert(compatibility(late).halted,'late original click at the same position');
assert(!compatibility(late).halted,'suppress once');
pointer('up',canvas);
// Touch-only dispatch has no pointerdown to invalidate an untyped receipt.
// A fresh press on the exposed surface still owns its subsequent native click.
const mapClose=namedButton('.world__log-head button');
const exit=contact(mapClose,736,101),exposed=contact(stick,736,102);
top=mapClose;touch('start',exit);touch('end',exit,false);
assert.equal(mapClose.clicks,1);
top=stick;touch('start',exposed);touch('end',exposed);
assert(!compatibility(exposed,{pointerType:undefined,pointerId:undefined}).halted,'new touch-only click after closing map');
detach();assert.equal(window.count+document.count,0);
assert(!tap().defaultPrevented);
assert.equal(a.clicks,previous);
console.log('Menu button event order, delayed clicks, multi-touch, cancellation, disposal OK,',icons.length,'HUD selectors');
