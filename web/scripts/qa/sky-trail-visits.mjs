// From web/: node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/sky-trail-visits.mjs
// CPU only. No server, canvas, save files or GPU. Interactions use the actual
// upper travel, marker and checkpoint code, then call the JSX event handlers.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes, createRequire } from 'node:module';
import { extname,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const require=createRequire(resolve('package.json'));
const {PerspectiveCamera,Vector3}=require('three');
const src=pathToFileURL(resolve('src')+'/');
const candidate=process.argv.find(x=>x.startsWith('--candidate='))?.slice(12);
const file=path=>resolve(candidate??'.','src/world',path);
const text=path=>readFileSync(file(path),'utf8');
registerHooks({
  resolve(id,context,next) {
    if (!id.startsWith(src.href) && !id.startsWith('@/') && !id.startsWith('.')) return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if (!url.href.startsWith(src.href)) return next(id,context);
    if (!extname(url.pathname)) {
      for(const suffix of ['.ts','/index.ts','.tsx','.js']) {
        if(existsSync(new URL(url.href+suffix))) {url.pathname+=suffix;break;}
      }
    }
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next){
    if (!url.startsWith(src.href))return next(url,context);
    const module=source=>({format:'module',source,shortCircuit:true});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,context);
    const path=/\/(skyTrailVisits|skyLookouts)\.ts$/.test(url)?file('render/'+url.split('/').at(-1)):new URL(url);
    return module(stripTypeScriptTypes(readFileSync(path,'utf8'),{mode:'transform'})
      .replaceAll('import.meta.env','({DEV:false,MODE:"production"})'));
  },
});
const load=name=>import(new URL('world/'+name+'.ts',src));
globalThis.window=new EventTarget();
globalThis.HTMLElement=class extends EventTarget {};
const {GroundTravelController}=await load('render/GroundTravelController');
const {SKY_BRIDGES,SKY_ISLANDS,skyDeck,blockedInSkyCapital,SKY_PLOTS,SKY_TREES}=await load('graph/skyCapital');
const {skyPort}=await load('graph/skyTrail');
const {SECRET_SITES}=await load('graph/secretSites');
const {SecretWorld}=await load('render/SecretWorld');
const {SKY_TRAIL_VISITS:lamps,nearbySkyTrailVisit:lamp}=await load('render/skyTrailVisits');
const {nearbySkyLookout:look}=await load('render/skyLookouts');
const {appSave,writeSaveRecord}=await import(new URL('app/appSave.ts',src));
const {createExplorationCheckpointWriter,readExplorationCheckpoint:read}=await load('state/explorationCheckpoint');
let writes=0;
appSave.schedule=()=>{writes++;};
const save=createExplorationCheckpointWriter();
const ground=()=>0;
const secrets=new SecretWorld(ground,true);
while (!secrets.step()) {}
const high=SECRET_SITES.filter(s=>s.y!==undefined);
const action=p=>skyPort(p,true)??secrets.nearby(p)??lamp(p)??look(p);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const round=n=>Math.round(n*100)/100;
const at=(span,t,cross=0)=>{
  const x=span.a.x+(span.b.x-span.a.x)*t-span.uz*cross;
  const z=span.a.z+(span.b.z-span.a.z)*t+span.ux*cross;
  return {x,z,y:skyDeck(x,z,.45)};
};
function createActor(phone) {
  const camera=new PerspectiveCamera(49,phone?844/390:16/9,.1,1800);
  const actor=new GroundTravelController({camera,domElement:new EventTarget(),visibleGround:ground,reduceMotion:phone});
  if(phone)actor.usePhoneCamera();
  return actor;
}
assert.equal(lamps.length,23);
assert.equal(new Set(lamps.map(s=>s.id)).size,23);
assert.equal(new Set(lamps.map(s=>s.bit)).size,23);
assert.equal(high.length,6);
for(const [i,s] of lamps.entries()){
  assert(Number.isFinite(s.x+s.y+s.z+s.anchorX+s.anchorY+s.anchorZ+s.yaw));
  assert.equal(s.bit,1<<i);
  assert(Math.abs(s.y-skyDeck(s.x,s.z,.45))<1e-9);
  assert.equal(lamp({x:s.x,y:s.y-620,z:s.z}),undefined);
  assert.equal(look({x:s.x,y:s.y-620,z:s.z}),undefined);
  assert(!blockedInSkyCapital(s.anchorX,s.anchorZ,.8,s.y+3));
  assert(Math.hypot(s.x-s.anchorX,s.z-s.anchorZ)>3);
}
assert.equal(lamp({x:0,y:NaN,z:0}),undefined);
const seenLamps=new Set(),seenViews=new Set();
let onRoad=0,outer=0,walks=0,angular=0,checkpoints=0;
const actor=createActor(false);
for(const phone of [false,true]) {
  const g=createActor(phone);
  try {
    for(const s of SKY_BRIDGES) {
      // Traverse in both directions, on both edges and diagonally. Sample
      // prompts at 10 Hz while sprinting. Holding a key is never required.
      for (const [left,right] of [[0,0],[-1,-1],[1,1],[-1,1],[1,-1]]) for(const reverse of [false,true]) {
        const margin=s.half-.46;
        const start=at(s,reverse?1:0,margin*left), end=at(s,reverse?0:1,margin*right);
        const x=end.x-start.x,z=end.z-start.z,n=Math.hypot(x,z);
        assert(g.restoreSkyPosition(start.x,start.z,0));
        assert(dist(start,g.getPlayerPosition())<.001);
        g.setSprintInput(true);
        g.setMoveInput(x/n,-z/n);
        let last=start,gap=0,reached=false,first=0,prior;
        const found=new Set();
        for(let frame=0;frame<1700;frame++){
          g.updateMovement(1/60);
          const p=g.getPlayerPosition();
          assert(g.inSkyCapital&&!g.jumping&&!g.immersion);
          assert(Math.abs(p.y-skyDeck(p.x,p.z,.45))<1e-5);
          const delta=dist(last,p);
          gap+=delta;last=p;
          onRoad=Math.max(onRoad,gap);
          if(frame%6===0){
            const hit=action(p);
            if(hit)gap=0;
            if(hit!==prior){
              if(prior?.bit && frame-first>=12) found.add(prior.id);
              first=frame;
              prior=hit;
            }
          }
          if(dist(p,end)<.18){reached=true;break;}
        }
        assert(reached,s.from+' to '+s.to+' interrupted');
        const lampsOnBridge=lamps.filter(v=>v.bridge===s.from+'-'+s.to);
        assert.equal(lampsOnBridge.length,2);
        for(const v of lampsOnBridge)assert(found.has(v.id),v.id+' lacks a usable prompt window');
        assert(onRoad<=50,s.from+' to '+s.to+' empty stretch '+onRoad);
        walks++;
      }
    }
    for(const complete of [false,true]){
      secrets.update(0,g.getPlayerPosition(),phone,complete?high.map(s=>s.id):[],undefined,0);
      for(const secret of high)assert.equal(action(secret),secret,'secret priority');
      for(const site of lamps){
        assert(g.restoreSkyPosition(site.x,site.z,.44));
        const p=g.getPlayerPosition();
        assert.equal(action(p),site);
        seenLamps.add(site.id);
        for(let i=0;i<30;i++){
          g.updateMovement(1/60);
          assert.equal(action(g.getPlayerPosition()),site,'stationary identity');
        }
        const point=g.getCheckpointPosition(new Vector3());
        save({x:point.x,z:point.z,yaw:g.groundYaw,skyCapital:true});
        const data=read();
        assert(data.skyCapital&&data.visitedWorld&&actor.restoreSkyPosition(data.x,data.z,data.yaw));
        assert.equal(action(actor.getPlayerPosition()),site,'checkpoint lost '+site.id);
        checkpoints++;
      }
    }
  } finally {g.dispose();}
}
writeSaveRecord('checkpoint',{x:276,z:-243,yaw:0});
assert.equal(read().skyCapital,undefined);
assert.equal(lamp({...read(),y:84}),undefined);
actor.dispose();

// Sample full rings in both directions. Break paths at roofs and trunks,
// never use an inaccessible stop to shorten an interval. Two laps account
// for the seam where the first step follows the last.
for(const island of SKY_ISLANDS) {
  for(const fraction of [.28,.38,.54,.7,.85,1])for(const side of [-1,1]) {
    let gap=0,last;
    const radius=(island.r-.48)*fraction;
    for(let i=0;i<=1440;i++){
      const angle=i*Math.PI/360;
      const p={x:island.x+radius*Math.cos(angle),y:island.y,z:island.z+side*radius*Math.sin(angle)};
      if(blockedInSkyCapital(p.x,p.z,.45,p.y+1.58)) {last=undefined;gap=0;continue;}
      if(last)gap+=dist(last,p);
      last=p;
      outer=Math.max(outer,gap);
      const hit=action(p);
      if(hit) gap=0;
      if(hit?.kind==='lookout'&&!hit.bit){
        seenViews.add(hit.id);
        assert.equal(look(p),hit);
        const feature=[...SKY_PLOTS,...SKY_TREES].find(s=>s.x===hit.x&&s.z===hit.z);
        assert.equal(feature?.island,island.id);
        // Check the physical line at eye level, excluding the subject.
        const d=Math.hypot(p.x-hit.x,p.z-hit.z);
        for(let k=.42;k<d-feature.radius-.02;k+=.42) {
          const t=k/d;
          assert(!blockedInSkyCapital(p.x+(hit.x-p.x)*t,p.z+(hit.z-p.z)*t,.01,island.y+1.58),hit.id);
        }
      }
    }
    assert(outer<=50,island.id+' empty rim '+outer);
    angular++;
  }
}
secrets.dispose();
const geometry={walks,angular,roadMax:round(onRoad),rimMax:round(outer),lamps:seenLamps.size,views:seenViews.size,checkpoints};

// Invoke the actual JSX handlers with in-memory hook slots, focus targets
// and a polled gamepad. No DOM snapshots or emulated reward handlers.
const ts=require('typescript');
const output=ts.transpileModule(text('ui/SkyTrailVisit.tsx'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},
}).outputText;
const css=text('ui/SkyTrailVisit.css');
assert(css.includes('min-height:44px') && css.includes('min-width:44px'));
assert(css.includes('prefers-reduced-motion:no-preference')&&css.includes('[data-still=false]'));
let host,serial=0;
const jsx=(type,props)=>({type,props});
const init=f=>typeof f==='function'?f():f;
function useEffect(fn,deps) {
  const h=host,i=h.slot++,old=h.slots[i];
  if(old && deps?.every((d,k)=>d===old.deps?.[k]))return;
  h.mount.push(()=>{
    old?.dispose?.();
    h.slots[i]={deps,dispose:fn()};
  });
}
const hooks={
  useState(initial) {
    const h=host,i=h.slot++;
    if(!(i in h.slots))h.slots[i]=init(initial);
    return [h.slots[i],v=>{h.slots[i]=typeof v==='function'?v(h.slots[i]):v;}];
  },
  useEffect,useLayoutEffect:useEffect,
  useRef:value=>hooks.useState({current:value})[0],
  useId:()=>hooks.useState(()=>String(++serial))[0],
};
const ui={};
const deps={react:hooks,'react/jsx-runtime':{jsx,jsxs:jsx},'./SkyTrailVisit.css':{}};
new Function('exports','require',output)(ui,id=>{assert(id in deps,'unexpected dependency '+id);return deps[id];});
class Element extends HTMLElement {
  isConnected=true;
  hiddenAncestor=false;
  closest(){return this.hiddenAncestor?this:null;}
  focus(){document.activeElement=this;}
  getClientRects(){return [1];}
  showModal(){this.open=true;}
  close(){this.open=false;}
}
const trigger=new Element(),keyboardButton=new Element(),roster=new Element();
roster.hiddenAncestor=true;
globalThis.document={
  body:new Element(),activeElement:trigger,hidden:false,hasFocus:()=>true,
  querySelector:s=>s==='.world__interact-prompt'?trigger:null,
  querySelectorAll:()=>[roster],
};
const frames=new Map();
globalThis.requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial;};
globalThis.cancelAnimationFrame=id=>frames.delete(id);
const pad={index:0,connected:true,axes:[0],buttons:Array.from({length:16},()=>({pressed:false}))};
Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});
function poll(button=-1) {
  pad.buttons.forEach((b,i)=>{b.pressed=i===button;});
  const queue=[...frames.values()];
  frames.clear();
  for(const tick of queue)tick();
}
function press(button) {poll(button);poll(button);poll();}
function reset() {
  host={slot:0,slots:[],mount:[],buttons:[new Element(),new Element(),new Element(),keyboardButton],dialog:new Element()};
  document.activeElement=trigger;
}
function mount() {
  for(const commit of host.mount)commit();
  host.mount=[];
}
function unmount() {
  for(const s of host.slots)s?.dispose?.();
  assert.equal(frames.size,0);
  assert.equal(document.activeElement,trigger,'prompt focus not restored');
}
let opens=0;
for(const enabled of [false,true]){
  reset();
  pad.buttons[0].pressed=true;
  ui.useSkyTrailButton(enabled,()=>{opens++;});
  mount();poll(0);poll();press(0);
  assert.equal(opens,Number(enabled));
  roster.hiddenAncestor=false;
  press(0);
  assert.equal(opens,Number(enabled),'visible modal must have priority');
  roster.hiddenAncestor=true;
  trigger.hiddenAncestor=true;
  press(0);
  assert.equal(opens,Number(enabled),'parked prompt cannot open a lamp');
  trigger.hiddenAncestor=false;
  unmount();
}
let played=0;
const controlWrites=writes;
for(const site of lamps) {
  let previous;
  for(const input of ['button','keyboard','gamepad','cancel']){
    reset();
    let lit=0,closed=0;
    const props={site,reducedMotion:input==='gamepad',onClose(){closed++;},onLit(v){assert.equal(v,site);lit++;}};
    function render() {
      host.slot=0;
      const result=ui.SkyTrailGame(props),dialog=result.type(result.props);
      const p=dialog.props;
      p.ref.current=host.dialog;
      const [header,,order,rack]=p.children;
      const buttons=rack.props.children;
      buttons.forEach((b,i)=>b.props.ref(host.buttons[i]));
      header.props.children[1].props.ref(host.buttons[3]);
      mount();
      assert.equal(p['data-still'],props.reducedMotion);
      assert.equal(p['data-site'],site.id);
      const labels=buttons.map(b=>b.props.children[1].props.children);
      const goal=order.props.children.map(item=>labels.indexOf(item.props.children[1]));
      assert.deepEqual([...goal].sort(),[0,1,2]);
      return {p,buttons,goal};
    }
    let state=render();
    const key=(key,repeat=false)=>state.p.onKeyDown({key,repeat,preventDefault(){},stopPropagation(){}});
    assert(host.dialog.open);
    assert.equal(document.activeElement,host.buttons[0]);
    if(input==='cancel'){
      key('Escape');
      state.p.onCancel({preventDefault(){}});
      assert.equal(lit,0);
    } else {
      const goal=state.goal;
      if(previous)assert.notDeepEqual(goal,previous,'rematch unchanged');
      previous=goal;
      state.buttons[(goal[0]+1)%3].props.onClick();
      state=render();
      assert(state.buttons.every(b=>!b.props['aria-pressed']));
      key(String(goal[0]+1),true);
      state=render();
      assert(state.buttons.every(b=>!b.props['aria-pressed']));
      for(const [step,index] of goal.entries()){
        if(input==='gamepad'){
          for(let j=0;j<3 && host.buttons[index]!==document.activeElement;j++)press(15);
          assert.equal(document.activeElement,host.buttons[index]);
          press(0);
        } else if(input==='keyboard')key(String(index+1));
        else state.buttons[index].props.onClick();
        state=render();
        assert.equal(state.buttons.filter(b=>b.props['aria-pressed']).length,step+1);
      }
      assert.equal(lit,1);
      for(const b of state.buttons)b.props.onClick();
      assert.equal(lit,1,'repeated completion');
      assert.equal(document.activeElement,host.buttons[3]);
      assert.equal(state.p.children.at(-1).props.children,site.text);
      if(input==='gamepad')press(1);
      else state.p.children[0].props.children[1].props.onClick();
      played++;
    }
    assert.equal(closed,1);
    unmount();
  }
}
assert.equal(writes,controlWrites,'game attempted to persist progress');
console.log(JSON.stringify({...geometry,played,controls:['button','keyboard','gamepad'],pass:true}));
