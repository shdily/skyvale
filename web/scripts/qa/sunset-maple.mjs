// node --single-threaded scripts/qa/sunset-maple.mjs (Node 24+, no renderer)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera, Raycaster, Vector3, Triangle, Mesh, ShaderLib } from 'three';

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
    let code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');

    // Sample the production mesh on demand at just the local grid knots.
    if(url.endsWith('/macroTerrain.ts'))code+='\nexport {visualContinentHeight};';
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const load=id=>import(new URL('world/'+id,src));

const {maple,mapleSteps}=await load('render/frontierUplands');
const {Stop}=await load('render/frontierCraft');
const {RIDGE_SITES}=await load('graph/outerRanges');
const {sampleContinentHeight,visualContinentHeight,continentAxes,WATER_LEVEL}=await load("render/macroTerrain");
const {gridSampler,onHarborDeck}=await load('render/terrainSampler');
const {GroundTravelController}=await load('render/GroundTravelController');
const {marketPaint,LAMP,WOOD}=await load('render/marketCraft');
const {CITY_CROWN,CITY_LEAF}=await load('render/painterly/cityLeafPaint');
function sparseGrid(compact) {
  const {xs,zs}=continentAxes(compact), stride=xs.length, heights=new Map();
  const mesh=gridSampler(stride-1,zs.length-1,{
    getX:i=>Math.fround(xs[i%stride]),getZ:i=>Math.fround(zs[Math.floor(i/stride)]),
    getY:i=>{
      if(!heights.has(i))heights.set(i,Math.fround(visualContinentHeight(xs[i%stride],zs[Math.floor(i/stride)])));
      return heights.get(i);
    },
  },sampleContinentHeight);
  return (x,z)=>onHarborDeck(x,z) ? WATER_LEVEL+1.68 : mesh(x,z);
}
const site=RIDGE_SITES.find(s=>s.id==='sunset-shelf');
const x=-3.67,z=-6.56;
const point=(p,i)=>new Vector3().fromBufferAttribute(p,i);

// A single indexed shell must share the normals across every seam. Each
// original hanging light remains visible from all five approach samples.
function checkGeometry(g,compact) {
  const {position:p,normal:n,pigment}=g.attributes,idx=g.index.array;
  const tags=new Map(),borders=new Map(),dyes=new Set();
  let angle=0;
  for(let i=0;i<idx.length;i+=3) {
    const ids=Array.from(idx.slice(i,i+3)),kind=Math.round(pigment.getW(ids[0])*255);
    const face=new Triangle(...ids.map(k=>point(p,k)));
    assert.ok(face.getArea()>1e-7,'degenerate triangle');
    const avg=new Vector3();
    for(let j=0;j<3;j++) {
      const a=ids[j],b=ids[(j+1)%3],normal=point(n,a);
      assert.ok(Math.abs(normal.length()-1)<.012);
      avg.add(normal);
      if(kind!==CITY_CROWN)continue;
      assert.equal(Math.round(pigment.getW(a)*255),kind);
      const key=Math.min(a,b)*p.count+Math.max(a,b);
      borders.set(key,(borders.get(key)??0)+1);
      angle=Math.max(angle,normal.angleTo(point(n,b))*180/Math.PI);
      dyes.add(pigment.array.slice(a*4,a*4+3).join(','));
    }
    assert.ok(face.getNormal(new Vector3()).dot(avg)>0,'inverted face');
    tags.set(kind,(tags.get(kind)??0)+1);
  }
  assert.equal(dyes.size,9);
  for(const count of borders.values())assert.equal(count,2,'open seam');
  assert.ok(angle<73);
  assert.equal(tags.get(CITY_CROWN),9*(compact?40:54));
  assert.equal(tags.get(CITY_LEAF),9*(compact?46:124));
  assert.equal(tags.get(WOOD),compact?320:384);
  assert.equal(tags.get(LAMP),60);
  assert.equal(tags.get(0),(compact?15:45)*13+72,'fallen pairs and lamp caps');
  const bytes=Object.values(g.attributes).reduce((sum,a)=>sum+a.array.byteLength,idx.byteLength);
  assert.ok(idx.length/3<=(compact?1437:2715));
  assert.ok(bytes<(compact?71265:127497));
  return {triangles:idx.length/3,bytes,angle:+angle.toFixed(2)};
}

for(const compact of [true,false]){
  const ground=sparseGrid(compact),solids=[];
  const stop=new Stop(site,ground,solids,compact);
  const y=stop.ground(x,z);
  maple(stop);
  assert.equal(solids.length,1);
  const [tree]=solids;
  assert.deepEqual([tree.radius,tree.top,tree.coping.y,tree.coping.radius],
    [1.54,ground(tree.x,tree.z)+9.18,ground(tree.x,tree.z)+3.98,4.53]);
  const paint=marketPaint(),geo=stop.craft.finish(),mesh=new Mesh(geo,paint);
  const stats=checkGeometry(geo,compact);
  const copy=[],staged=new Stop(site,ground,copy,compact);
  const steps=mapleSteps(staged);
  let slices=0;
  for(const step of steps) {assert.equal(step,undefined);slices++;}
  assert.ok(slices>=50);
  const next=staged.craft.finish();
  assert.deepEqual(copy,solids);
  assert.deepEqual(next.index.array,geo.index.array);
  for(const k of Object.keys(geo.attributes))
    assert.deepEqual(next.attributes[k].array,geo.attributes[k].array);
  next.dispose();
  const shader={...ShaderLib.lambert,uniforms:{}};
  paint.onBeforeCompile(shader);
  assert.match(shader.vertexShader,/kind==13\./);
  assert.match(shader.vertexShader,/windPhase\(windField/);
  assert.ok(shader.uniforms.uWind);
  const {position:p,pigment}=geo.attributes;
  const tag=i=>Math.round(pigment.getW(i)*255);
  const actor=new GroundTravelController({camera:new PerspectiveCamera(49,16/9,.1,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround:ground});
  actor.setExclusions(solids);
  let radius=0,tipHeight=0;
  for(let i=0;i<p.count;i++) {
    const pos=point(p,i),high=pos.y-stop.ground(pos.x,pos.z);
    const wx=site.x+Math.cos(site.yaw)*pos.x+Math.sin(site.yaw)*pos.z;
    const wz=site.z+Math.cos(site.yaw)*pos.z-Math.sin(site.yaw)*pos.x;
    if(high>.9) {
      assert.ok(!actor.isFree(wx,wz,null,site.y+pos.y),'camera clearance');
      if(high<2.5)assert.ok(!actor.isFree(wx,wz),'rider clearance');
    }
    if(tag(i)===0&&high<.5)assert.ok(high>0&&high<.043,'fallen leaf on bank');
    if([CITY_CROWN,CITY_LEAF].includes(tag(i))) {
      radius=Math.max(radius,Math.hypot(pos.x-x,pos.z-z));
      tipHeight=Math.max(tipHeight,pos.y-y);
      assert.ok(pos.y-y>3.98 && pos.y-y<9.18);
    }
  }
  assert.ok(radius+.048<tree.coping.radius,'max wind');
  for(const j of [0,3,5]) {
    const a=2.4*j,r=2.67-.26*j;
    const cx=x+r*Math.cos(a)+.24,cz=z+r*Math.sin(a);
    const cy=y+5.91+.27*j+.32*Math.sin(3*a)-.39-.75*1.13;
    const target=new Vector3(cx,cy,cz);
    for(const dx of [-3,-1.5,0,1.5,3]) {
      const eye=new Vector3(dx,stop.ground(dx,0)+1.55,0);
      const ray=new Raycaster(eye,target.clone().sub(eye).normalize(),0,eye.distanceTo(target));
      const [hit]=ray.intersectObject(mesh,false);
      assert.ok(hit&&tag(hit.face.a)===LAMP,'visible lantern');
    }
  }
  for(let i=-3;i<=3;i++)assert.ok(actor.restoreGroundPosition(site.x+Math.cos(site.yaw)*i,
    site.z-Math.sin(site.yaw)*i,site.yaw));
  console.log({compact,slices,...stats,radius:+radius.toFixed(3),tip:+tipHeight.toFixed(3),lamps:15});
  geo.dispose();paint.dispose();actor.dispose();
}
