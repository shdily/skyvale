// Node 24+, run with --single-threaded --v8-pool-size=1. No GPU or server.
// scripts/qa/secret-world.mjs --terrain also exercises both walkable terrain grids.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera, Vector3, ShaderLib } from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const load=id=>import(new URL('world/'+id+'.ts',src));


const {SECRET_SITES}=await load('graph/secretSites');
const {SecretWorld}=await load('render/SecretWorld');
const {worldUniforms}=await load('render/painterly/worldUniforms');
assert.equal(SECRET_SITES.length,48);
assert.equal(new Set(SECRET_SITES.map(s=>s.id)).size,48);
assert.equal(new Set(SECRET_SITES.map(s=>s.kind+'-'+s.region)).size,48);

async function surface(compact) {
  if(!process.argv.includes('--terrain')) {
    // A sloping surface with sub-decimetre bumps tests each skirt vertex.
    return {ground:(x,z)=>1+.063*x-.026*z+.076*Math.sin(x*1.9+z*.62),dispose(){}};
  }
  const {MacroContinentTerrain,MacroHeroLandmarks,BossCombatArenas}=await load('render/macroTerrain');
  const {computeLook}=await load('render/look');
  const {renderedGround}=await load('render/renderedGround');
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {AdventureCommons}=await load('render/AdventureCommons');
  const {SanctuaryPortals}=await load('render/SanctuaryPortals');
  const {GorgeRockRims}=await load('render/GorgeRockRims');
  const {LakeFalls}=await load('render/lakeFalls');
  const {LakeLanding}=await load('render/lakeLanding');
  const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const visible=renderedGround(terrain.group), heroes=new MacroHeroLandmarks(visible);
  const arenas=new BossCombatArenas(true),commons=new AdventureCommons(visible,compact);
  const portals=new SanctuaryPortals(true,compact),rocks=new GorgeRockRims(visible,compact);
  const falls=new LakeFalls(visible),steps=LakeLanding.assemble(visible,compact);
  let result=steps.next();
  while(!result.done)result=steps.next();
  const landing=result.value;
  const actor=new GroundTravelController({
    camera:new PerspectiveCamera(),domElement:new EventTarget(),reduceMotion:true,
    visibleGround:(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,visible(x,z))),
    portalFloor:(x,z,h)=>landing.heightAt(x,z,portals.floor.standingHeight(x,z,heroes.surface.standingHeight(x,z,h))),
    rockSurface:(x,z)=>Math.max(rocks.surface.heightAt(x,z),falls.surface.heightAt(x,z)),
  });
  return {ground:(x,z)=>actor.sampleVisualGround(x,z),dispose(){
    for(const item of [actor,landing,falls,rocks,portals,commons,arenas,heroes,terrain])item.dispose();
  }};
}

const round=n=>+n.toFixed(6);
function audit(compact,ground) {
  const stage=new SecretWorld(ground,compact);
  let steps=1;
  while(!stage.step()) assert(++steps<100,'stalled assembly');
  assert(steps>SECRET_SITES.length && stage.step());
  const {group}=stage;
  assert.equal(group.children.length,2);
  const [body,points]=group.children, mesh=body.geometry;
  assert(body.isMesh && points.isPoints);
  const source={...ShaderLib.lambert,uniforms:{}};
  body.material.onBeforeCompile(source,{});
  const weather=worldUniforms();
  for(const key of ['uSun','uNight','uWind','uSquall','uFrost'])assert.equal(source.uniforms[key],weather[key]);
  assert.equal(source.uniforms.secretCue,points.material.uniforms.secretCue);
  assert(source.vertexShader.includes('pivotTurn') && source.fragmentShader.includes('sunReach()'));
  assert(!/\b(?:cast|active)\b/.test(source.vertexShader));
  const state=source.uniforms.secretCue.value,clock=source.uniforms.secretClock.value;
  const {position,normal,pigment,inset}=mesh.attributes;
  const sites=SECRET_SITES.map(site=>({site,radius:0,top:-Infinity,foot:-Infinity,
    contacts:0,pigments:new Set(),vertices:0,mechanisms:new Set()}));
  let maxError=0,maxRise=0,maxTriangles=0;
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    const tag=pigment.array[4*i+3],mark=sites[inset.getW(i)],s=mark.site;
    const length=Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i));
    assert(Number.isFinite(x+y+z) && Math.abs(length-1)<.012,'invalid surface normal');
    mark.pigments.add(pigment.array[4*i]*65536+pigment.array[4*i+1]*256+pigment.array[4*i+2]);
    mark.mechanisms.add(tag);
    mark.radius=Math.max(mark.radius,Math.hypot(x-s.x,z-s.z));
    mark.top=Math.max(mark.top,y);
    mark.vertices++;
    if(tag===1 && inset.getY(i)===0) {
      const floor=s.y??ground(x,z);
      mark.foot=Math.max(mark.foot,floor);
      mark.contacts++;
      maxError=Math.max(maxError,Math.abs(y-floor+.018));
    }
  }
  const traits={prism:3,beacon:5,trail:6,garden:8,chime:9,pond:10};
  const feet=new Vector3();
  let updates=0;
  const oldVertex=position.version;
  const styles=new Set();
  for(const [i,mark] of sites.entries()) {
    const {site:s}=mark, y=s.y??ground(s.x,s.z);
    assert(mark.radius>.35 && mark.radius<.451,'radius '+s.id+' '+mark.radius);
    const h=mark.top-mark.foot;
    assert(h>.88 && h<1.16,'height '+s.id+' '+h);
    assert(mark.contacts>=10 && mark.mechanisms.has(traits[s.kind]) && mark.mechanisms.has(12));
    assert(mark.pigments.size>=5 && mark.vertices>350);
    maxRise=Math.max(maxRise,mark.foot-y);
    styles.add(s.kind+'-'+[...mark.pigments].sort().join(','));
    feet.set(s.x,y,s.z);
    stage.update(.04,feet,true,[],undefined,0);
    assert.equal(stage.nearby(feet),s);
    assert(body.visible && points.visible);
    const count=mesh.drawRange.count;
    assert(count>0 && count%3===0 && points.geometry.drawRange.count>0);
    let visible=0;
    for(let j=0;j<count;j++) {
      const id=mesh.index.array[j];
      assert(id<position.count);
      if(inset.getW(id)===i)visible++;
    }
    assert(visible>=mark.vertices);
    maxTriangles=Math.max(maxTriangles,count/3);
    feet.x+=3.099;
    assert.equal(stage.nearby(feet),s);
    feet.x+=.003;
    assert.notEqual(stage.nearby(feet),s);
    for(const dy of [-3,-1.34,1.34,3])assert.notEqual(stage.nearby(feet.set(s.x,y+dy,s.z)),s);
    feet.y=y;
    const version=mesh.index.version;
    const stopped=clock.x;
    stage.update(.1,feet,true,[],s.id,.35);
    const mid=state[i].y;
    assert(mid>0 && mid<1 && state[i].z===1);
    stage.update(.1,feet,true,[],s.id,1.2);
    assert(state[i].y===1 && clock.x===stopped);
    stage.update(.1,feet,true,[s.id],undefined,0);
    assert(state[i].x===1 && state[i].y===0);
    assert.equal(stage.nearby(feet),s);
    stage.update(.1,feet,false,[s.id],undefined,0);
    assert(clock.x>stopped && clock.y===1);
    assert.equal(mesh.index.version,version);
    assert.equal(position.version,oldVertex);
    group.visible=false;
    assert(!stage.nearby(feet));
    group.visible=true;
    updates++;
  }
  assert.equal(styles.size,48);
  assert(maxError<.00005 && maxRise<.35,'foot mismatch '+maxError+' rise '+maxRise);
  stage.update(.02,feet.set(1e4,1e4,1e4),false,[],undefined,0);
  assert(!body.visible && !points.visible && !mesh.drawRange.count);
  let released=0;
  for(const o of [body,points])for(const part of [o.geometry,o.material])part.addEventListener('dispose',()=>released++);
  stage.dispose();stage.dispose();
  assert.equal(released,4);
  assert.equal(group.children.length,0);
  assert(!stage.nearby(feet));
  const partial=new SecretWorld(ground,compact);
  partial.step();
  partial.dispose();
  assert(partial.step() && !partial.group.children.length);
  return {compact,steps,sites:updates,styles:styles.size,draws:2,vertices:position.count,
    maxTriangles,radius:round(Math.max(...sites.map(s=>s.radius))),maxError:round(maxError),maxRise:round(maxRise)};
}
for(const compact of [false,true]) {
  const floor=await surface(compact);
  try {console.log('Secret world PASS',audit(compact,floor.ground));} finally {floor.dispose();}
}
