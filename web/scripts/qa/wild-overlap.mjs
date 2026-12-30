// Node 24+. Exercise the production CSS-pixel solver without a browser or GL.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const src=new URL('../../src/',import.meta.url);
const hook=registerHooks({
  resolve(id,context,next) {
    if(context.parentURL?.startsWith(src.href) && id.startsWith('.')) {
      if(id==='./WildMeet.css')return {shortCircuit:true,url:'data:text/javascript,export{}'};
      const url=new URL(id,context.parentURL);
      if(!/\.\w+$/.test(url.pathname))url.pathname+='.ts';
      return {shortCircuit:true,url:url.href};
    }
    return next(id,context);
  },
});
const {placeWildLabel,WildMeetHud}=await import('../../src/world/ui/WildMeetHud.ts');
const {EXPANDED_SPECIES}=await import('../../src/world/rpg/petStats.ts');
hook.deregister();

const rect=(x,y,w,h)=>({left:x,top:y,right:x+w,bottom:y+h});
const gap=(a,b)=>Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom);
const result={cases:0,previouslyBlocked:0,unchanged:0,minGap:Infinity};
function verify(width,height,bw,bh,x,y,buttons) {
  const original=placeWildLabel(width,height,x,y,bw,bh,[]);
  const box=p=>rect(p.x-bw/2,p.y-bh,bw,bh);
  const overlaps=buttons.some(b=>gap(box(original),b)<0);
  const out={x:0,y:0};
  assert.equal(placeWildLabel(width,height,x,y,bw,bh,buttons,out),out);
  const p=box(out);
  const message=()=>JSON.stringify({width,height,bw,bh,x,y,p,buttons});
  if(!(Number.isInteger(out.x) && Number.isInteger(out.y) && p.left>=8 &&
      p.top>=8 && p.right<=width-8 && p.bottom<=height-8))assert.fail(message());
  for(const button of buttons) {
    const pixels=gap(p,button);
    if(pixels<8)assert.fail(message());
    result.minGap=Math.min(result.minGap,pixels);
  }
  if(buttons.every(b=>gap(box(original),b)>=9)) {
    assert.deepEqual(out,original);
    result.unchanged++;
  }
  if(overlaps)result.previouslyBlocked++;
  result.cases++;
  return out;
}

// travel-actions uses 1280x720. Model its centred interaction pill with the
// desktop bottom inset of 180 px. The old quiet button centre sits inside it.
const approach=rect(568,500,144,40);
const old=placeWildLabel(1280,720,580,530,176,40,[]);
assert.deepEqual(old,{x:580,y:530});
assert(gap(rect(old.x+64,old.y-20,1,1),approach)<0);
const fixed=verify(1280,720,176,40,580,530,[approach]);
assert.deepEqual(fixed,{x:580,y:492});

// A top control can preclude an upward shift. Both axes must be considered.
const wall=rect(320,4,124,366);
const lateral=verify(760,375,172,44,390,192,[wall]);
assert.equal(lateral.y,192);
assert(lateral.x>wall.right);
const profiles=[[1280,720],[1920,1080],[932,430],[844,390],[667,375],[568,320],[390,844],[320,568]];
for(const [width,height] of profiles) {
  const touch=width<1200;
  const pw=touch?Math.min(210,width*.34):160;
  const prompt=touch?rect(width-14-pw,height-176,pw,44):rect(width/2-80,height-221,160,41);
  const buttons=[prompt,rect(12,10,104,42),rect(width-72,10,58,48)];
  if(touch)buttons.push(rect(12,height-120,108,108),rect(width-180,height-112,166,100));
  for(const bw of [137.5,178,238.5])for(const bh of [touch?44:40,touch?58.5:54.5]) {
    for(let y=-6;y<=height+36;y+=23)for(let x=-15;x<=width+36;x+=31) {
      verify(width,height,bw,bh,x+.25,y+.75,buttons);
    }
  }
}
assert(result.previouslyBlocked>500 && result.unchanged>500 && result.minGap>=8);

// Deliver only real size changes or first observations. An unconditional
// callback every frame would mask a missed invalidation on same-size text.
function exerciseHud(withResize){
  const original=new Map(['document','window','getComputedStyle','MutationObserver','ResizeObserver']
    .map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  let resize,changes,reads=0,deliveries=0;
  class TrackedTarget extends EventTarget {
    listeners=new Set();
    addEventListener(type,fn){super.addEventListener(type,fn);this.listeners.add(fn);}
    removeEventListener(type,fn){super.removeEventListener(type,fn);this.listeners.delete(fn);}
  }
  const viewport=new TrackedTarget(),offsetX=27,offsetY=15;
  class Element extends TrackedTarget {
    nodeType=1; children=[]; style={}; dataset={}; attrs={}; hidden=false;
    append(...nodes){for(const node of nodes){this.children.push(node);node.parentElement=this;}}
    remove(){const list=this.parentElement.children;list.splice(list.indexOf(this),1);this.parentElement=null;}
    contains(node){return node===this||this.children.some(child=>child.contains(node));}
    setAttribute(key,value){this.attrs[key]=value;}
    click(){this.dispatchEvent(new Event('click'));}
    bounds(x,y,width,height){this.box={...rect(offsetX+x,offsetY+y,width,height),width,height};}
    layout(){
      for(let n=this;n;n=n.parentElement)if(n.hidden)return {...rect(0,0,0,0),width:0,height:0};
      return this.box;
    }
    getBoundingClientRect(){reads++;return this.layout();}
  }
  class Resize {
    sizes=new Map();
    constructor(callback){resize=this;this.callback=callback;}
    observe(node){if(!this.sizes.has(node))this.sizes.set(node,null);}
    unobserve(node){this.sizes.delete(node);}
    disconnect(){this.sizes.clear();}
    flush(){
      const entries=[];
      for(const [target,last] of this.sizes){
        const {width,height}=target.layout();
        if(last && last.width===width && last.height===height)continue;
        const contentRect={width,height};
        this.sizes.set(target,contentRect);
        entries.push({target,contentRect});
      }
      if(entries.length){deliveries++;this.callback(entries);}
      return entries.length;
    }
  }
  class Changes {
    constructor(callback){changes=this;this.callback=callback;}
    observe(node,options){assert(options.childList&&options.subtree);this.host=node;}
    disconnect(){this.host=null;}
    notify(target,addedNodes=[],removedNodes=[]){
      if(this.host?.contains(target))this.callback([{target,addedNodes,removedNodes}]);
    }
  }
  Object.assign(globalThis,{document:{createElement:()=>new Element()},window:viewport,
    getComputedStyle:node=>node.style,MutationObserver:Changes,ResizeObserver:withResize?Resize:undefined});
  try {
    const host=new Element(),canvas={closest:selector=>selector==='.world'?host:null};
    const buttons=[],sneak=[];
    host.clientWidth=800;host.clientHeight=400;host.bounds(0,0,800,400);
    host.querySelector=selector=>buttons.find(b=>selector==='.'+b.className)??null;
    host.querySelectorAll=selectors=>buttons.filter(b=>selectors.includes('.'+b.className));
    let sight={spot:{id:'first',placeName:'shore'},individual:{speciesId:EXPANDED_SPECIES[0].id,level:4,seed:11},
      head:{x:0,y:0},body:{x:.25,y:.25}};
    const pets={observe:()=>sight,sneaking:false,setSneaking(value){this.sneaking=value;},
      setLock(id){this.lockedId=id;return true;}};
    const hud=new WildMeetHud(pets,{},canvas,value=>sneak.push(value));
    const [layer]=host.children,[badge,aim]=layer.children,[lock,quiet,note]=badge.children;
    assert.equal(viewport.listeners.size,withResize?0:1);
    assert.equal(lock.listeners.size+quiet.listeners.size,2);
    layer.bounds(0,0,800,400);badge.bounds(0,0,170,40);note.bounds(0,0,210,26);
    const frame=(enabled=true)=>hud.update({},enabled);
    const draw=(x,y)=>{
      const before=reads;
      frame();
      if(resize){
        assert.equal(reads,before,'forced layout from update');
        assert(resize.flush()>0,'missing resize delivery');
      }
      assert(reads>before,'visible badge was not measured');
      assert.equal(badge.style.transform,'translate('+x+'px,'+y+'px) translate(-50%,-100%)');
    };
    assert(layer.hidden);
    draw(400,193);
    assert(!layer.hidden&&changes.host===host);
    const initialReads=reads;
    changes.notify(lock,[new Element()]);
    changes.notify(host,[{nodeType:3}]);
    for(let i=0;i<20;i++)frame();
    assert.equal(resize?.flush()??0,0);
    assert.equal(reads,initialReads,'stable frames must reuse measured controls');

    // A late React prompt overlaps the unchanged badge. Its replacement
    // has the same size, but occupies another part of the screen.
    const prompt=new Element();
    prompt.className='world__interact-prompt';prompt.bounds(335,175,130,44);
    buttons.push(prompt);host.append(prompt);changes.notify(host,[prompt]);
    draw(400,167);
    if(resize)assert(resize.sizes.has(prompt));
    // The same mounted control can wrap after a font or orientation change.
    // The fallback receives a window resize instead of a per-node delivery.
    prompt.bounds(335,161,130,58);
    if(!resize)viewport.dispatchEvent(new Event('resize'));
    draw(400,153);
    prompt.bounds(335,175,130,44);
    if(!resize)viewport.dispatchEvent(new Event('resize'));
    draw(400,167);
    const replacement=new Element();
    replacement.className=prompt.className;replacement.bounds(335,290,130,44);
    buttons[0]=replacement;prompt.remove();host.append(replacement);
    changes.notify(host,[replacement],[prompt]);
    if(resize)assert(!resize.sizes.has(prompt)&&resize.sizes.has(replacement));
    draw(400,193);
    const label=lock.children[0].textContent;
    replacement.bounds(335,160,130,44);
    sight.individual.seed++;
    draw(400,152);
    assert.equal(lock.children[0].textContent,label);
    replacement.bounds(335,120,130,44);
    sight.spot.id='second';
    draw(400,212);
    assert.equal(layer.dataset.spot,'second');
    lock.click();quiet.click();
    assert.equal(pets.lockedId,'second');assert(!note.hidden&&!aim.hidden);
    draw(400,238);
    assert.equal(aim.style.transform,'translate(500px,150px) translate(-50%,-50%)');
    note.bounds(0,0,210,32);
    if(!resize)viewport.dispatchEvent(new Event('resize'));
    draw(400,244);
    const beforeHide=reads;
    frame(false);
    assert(layer.hidden&&!changes.host&&!pets.lockedId&&!pets.sneaking);
    assert.deepEqual(sneak,[true,false]);
    if(resize)assert(!resize.sizes.has(replacement));
    host.clientWidth=676;host.clientHeight=360;
    host.bounds(0,0,676,360);layer.bounds(0,0,676,360);
    replacement.bounds(30,90,130,44);
    if(resize)resize.flush();else viewport.dispatchEvent(new Event('resize'));
    assert.equal(reads,beforeHide,'hidden label forced layout');
    draw(338,173);
    assert(note.hidden && aim.hidden && changes.host===host);
    host.clientWidth=720;host.clientHeight=400;
    host.bounds(0,0,720,400);layer.bounds(0,0,720,400);
    if(!resize)viewport.dispatchEvent(new Event('resize'));
    draw(360,193);
    const saved=sight;
    sight=null;frame();assert(layer.hidden&&!changes.host);
    sight=saved;draw(360,193);
    // A temporarily collapsed world must not retain an active target.
    host.clientWidth=0;host.bounds(0,0,0,400);
    if(resize)resize.flush();else viewport.dispatchEvent(new Event('resize'));
    frame();assert(layer.hidden&&!changes.host);
    host.clientWidth=720;host.bounds(0,0,720,400);
    if(resize)resize.flush();else viewport.dispatchEvent(new Event('resize'));
    draw(360,193);
    hud.dispose();
    assert(!host.contains(layer)&&!changes.host);
    assert.equal(viewport.listeners.size+lock.listeners.size+quiet.listeners.size,0);
    if(resize)assert.equal(resize.sizes.size,0);
    const after=reads;
    lock.click();quiet.click();viewport.dispatchEvent(new Event('resize'));resize?.flush();
    assert.equal(reads,after);assert(!pets.sneaking&&!pets.lockedId);
    return {measureReads:reads,deliveries};
  } finally {
    for(const [k,descriptor] of original){
      if(descriptor)Object.defineProperty(globalThis,k,descriptor);
      else delete globalThis[k];
    }
  }
}
const observer=exerciseHud(true),fallback=exerciseHud(false);
console.log(JSON.stringify({pass:true,profiles:profiles.length,...result,observer,fallback}));
