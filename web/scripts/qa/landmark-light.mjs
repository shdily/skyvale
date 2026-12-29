// CPU only, from web/: node --single-threaded scripts/qa/landmark-light.mjs
// --local-effects reads just the two changed renderers from this script's worktree.
import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve,sep } from 'node:path';

const src=pathToFileURL(resolve('src')+sep);
const local=process.argv.includes('--local-effects');
const hooks=registerHooks({
  resolve(id,ctx,next) {
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') || id.startsWith('file:')) {
      const target=new URL(id,ctx.parentURL??src);
      for (const suffix of ['.ts','/index.ts']) {
        const url=target.href+suffix;
        if (existsSync(new URL(url))) return {shortCircuit:true,url};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const mod=source=>({shortCircuit:true,format:'module',source});
    if (url.endsWith('?url')) return mod('export default '+JSON.stringify(url));
    if (url.endsWith('.json')) return mod('export default '+readFileSync(new URL(url),'utf8'));
    if (!url.endsWith('.ts')) return next(url,ctx);
    const path=url.slice(src.href.length);
    const file=local && ['world/nodes/LandmarkNodes.ts','world/render/TreasureWorld.ts'].includes(path)
      ? new URL('../../src/'+path,import.meta.url):new URL(url);
    const code=readFileSync(file,'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return mod(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/'+id+'.ts',src));
const { WORLD_ISLANDS }=await load('graph/worldContent');
const { createLandmark }=await load('nodes/FrontierMonuments');
const { worldUniforms }=await load('render/painterly/worldUniforms');
const { TreasureWorld }=await load('render/TreasureWorld');
const { sampleContinentHeight }=await load('render/macroTerrain');
const { TREASURE_SITES,applyTreasure,treasureHint }=await load('rpg/treasure');
hooks.deregister();

const near=(a,b,eps=1e-7)=>assert(Math.abs(a-b)<eps,a+' vs '+b);
const { uDusk,uNight }=worldUniforms();
uDusk.value=0;
uNight.value=1;
const dials=[0,8,14].map(i=>WORLD_ISLANDS[i]);
const rates=[24,60,120];
const report={ok:false,sites:[],fps:rates,maxDegrees60:0,lightStep60:0,night:[],chests:[]};
const releases=new Map();
function watch(paint) {
  if (releases.has(paint)) return;
  releases.set(paint,0);
  paint.addEventListener('dispose',()=>releases.set(paint,releases.get(paint)+1));
}
function material(mesh) {
  const p=mesh.material;
  assert.equal(p.customProgramCacheKey(),'celestial-ruins');
  watch(p);
  return p;
}

// Evaluate the face-on LIGHT branch of ruinPaint before fog and tone mapping
// using the actual inlay pigments. These values are not display luminance.
function emission(mesh) {
  const {pigment}=mesh.geometry.attributes;
  const p=material(mesh);
  let brightest=0;
  for (let i=0;i<pigment.count;i++) {
    if (Math.round(255*pigment.getW(i))!==2) continue;
    const channels=[pigment.getX(i),pigment.getY(i),pigment.getZ(i)];
    for (const [k,base] of [.079,.4,.52].entries()) {
      const x=channels[k];
      brightest=Math.max(brightest,x+Math.max(0,base-x)*p.color.r*.29);
    }
  }
  return brightest*p.emissiveIntensity*(.29+2.16*Math.max(uNight.value,uDusk.value))*.99;
}

function station(def,fps) {
  const node=createLandmark({def,reduceMotion:false});
  const peer=createLandmark({def,reduceMotion:false});
  const dt=1/fps;
  const dial=node.group.getObjectByName('星盘');
  const wall=node.group.getObjectByName(def.stationName);
  const spare=peer.group.getObjectByName('星盘');
  assert.equal(node.group.children.length,2);
  const shared=material(dial);
  assert.equal(shared,material(spare));
  const sleeping=emission(dial);
  const q=dial.quaternion.clone();
  for (let i=0;i<38*fps;i++) node.update(dt);
  const start=dial.rotation.z;
  near(start,.059*38);
  node.setCompleted(true);
  assert(node.mastered);
  near(emission(dial),sleeping);
  const ignition=material(dial),echo=material(wall);
  assert.notEqual(ignition,shared);
  assert.notEqual(ignition,echo);
  assert.equal(ignition.customProgramCacheKey(),shared.customProgramCacheKey());
  let prior=ignition.emissiveIntensity;
  for (let i=0;i<fps;i++) {
    q.copy(dial.quaternion);
    node.update(dt);
    const degrees=q.angleTo(dial.quaternion)*180/Math.PI;
    assert(degrees<=.14*dt*180/Math.PI+1e-6,'jump at '+def.id+' '+degrees);
    const current=material(dial).emissiveIntensity;
    assert(current>=prior-1e-7 && current-prior<=1.75*dt);
    assert(material(wall).emissiveIntensity<=current+1e-7);
    if (i===Math.floor(.1*fps)) {
      assert(current>material(wall).emissiveIntensity);
      near(material(wall).emissiveIntensity,shared.emissiveIntensity);
      node.setCompleted(true);
    }
    if (fps===60) {
      report.maxDegrees60=Math.max(report.maxDegrees60,degrees);
      report.lightStep60=Math.max(report.lightStep60,current-prior);
    }
    prior=current;
  }
  near(dial.rotation.z-start,.14-(.14-.059)*.62*.5);
  assert.equal(material(dial),material(wall));
  const lit=emission(dial);
  near(emission(spare),sleeping);
  assert(lit>sleeping*2 && lit<3.25 && sleeping>1);
  if (fps===60) {
    report.sites.push(def.id);
    report.night.push([sleeping,lit]);
  }

  // Theme, quality and motion toggles preserve the solved state. Restored
  // progress should immediately share the steady-state surface.
  peer.setCompleted(true);
  assert.equal(material(spare),material(dial));
  node.setCompleted(false);
  node.setCompleted(true);
  node.update(.25);
  const before=material(dial).emissiveIntensity;
  node.applyTheme('light');
  near(material(dial).emissiveIntensity,before*.94);
  node.applyTheme('dark');
  node.setReduceMotion(true);
  const frozen=dial.rotation.z;
  node.update(.5);
  near(dial.rotation.z,frozen);
  near(emission(dial),lit);
  uNight.value=0;
  node.update(.5);
  near(material(dial).emissiveIntensity,1.72);
  uNight.value=1;
  node.setReduceMotion(false);
  node.update(dt);
  near(dial.rotation.z-frozen,.14*dt);
  node.setCompleted(false);
  node.setCompleted(true);
  node.dispose();
  node.dispose();
  near(emission(spare),lit);
  peer.dispose();
}
for (const def of dials) for (const fps of rates) station(def,fps);

function chest(kind,fps) {
  const [target,other]=TREASURE_SITES.filter(s=>s.kind===kind);
  const scene=new TreasureWorld(sampleContinentHeight);
  const group=scene.group.getObjectByName(target.id);
  const lid=group.getObjectByName('hinged-lid');
  const next=scene.group.getObjectByName(other.id).getObjectByName('hinged-lid');
  const glints=scene.group.getObjectByName('treasure-glints');
  const mark=glints.geometry.attributes.activeMark;
  const index=TREASURE_SITES.indexOf(target);
  let priorSites;
  if (kind==='grand') {
    for (const site of TREASURE_SITES.filter(s=>s.fragment && s.region===target.region)) {
      const moves=[];
      if (site.kind==='rune') {
        while (treasureHint(site.region,moves)>=0) moves.push(treasureHint(site.region,moves));
      }
      const step=applyTreasure(priorSites,{kind:'site',id:site.id,moves});
      assert(step.ok,step.message);
      priorSites=step.progress;
    }
  }
  const receipt=applyTreasure(priorSites,{kind:'site',id:target.id});
  assert(receipt.ok,receipt.message);
  scene.sync(priorSites);
  const bright=emission(lid);
  const closed=material(lid);
  assert.equal(material(next),closed);
  assert.equal(scene.nearby(group.position)?.id,target.id);
  scene.sync(receipt.progress);
  const glowing=material(lid);
  assert.notEqual(glowing,closed);
  near(emission(lid),bright);
  near(mark.getX(index),1);
  near(lid.rotation.x,0);
  const dt=1/fps;
  let step=0,prior=glowing.emissiveIntensity;
  for (let i=1;i<=fps;i++) {
    scene.update(dt,group.position);
    const u=Math.min(1,i*dt*1.72);
    near(lid.rotation.x,-1.86*u*u*(3-2*u));
    const amount=mark.getX(index);
    const current=material(lid).emissiveIntensity;
    assert(current<=prior+1e-7 && prior-current<3.01*dt);
    near(current,.16+1.56*amount,1e-6);
    if (i===Math.round(.33*fps)) scene.sync(receipt.progress);
    assert.equal(material(next),closed);
    step=Math.max(step,prior-current);
    prior=current;
  }
  assert.equal(material(lid).emissiveIntensity,.16);
  near(mark.getX(index),0);
  near(emission(next),bright);
  if (fps===60) report.chests.push({kind,maxStep:step,night:[bright,emission(lid)]});
  scene.sync(priorSites);
  scene.sync(receipt.progress);
  assert.equal(material(lid),glowing);
  scene.update(.21,group.position);
  scene.setReduceMotion(true);
  near(lid.rotation.x,-1.86);
  near(material(lid).emissiveIntensity,.16);
  near(mark.getX(index),0);
  scene.setReduceMotion(false);
  scene.sync(priorSites);
  scene.sync(receipt.progress);
  scene.update(.12,group.position);
  scene.dispose();

  const restored=new TreasureWorld(sampleContinentHeight);
  restored.sync(receipt.progress);
  const paid=restored.group.getObjectByName(target.id).getObjectByName('hinged-lid');
  near(paid.rotation.x,-1.86);
  near(material(paid).emissiveIntensity,.16);
  restored.dispose();
}
for (const kind of ['wood','fine','grand']) for (const fps of rates) chest(kind,fps);
for (const count of releases.values()) assert.equal(count,1);
report.ok=true;
console.log(JSON.stringify(report));
