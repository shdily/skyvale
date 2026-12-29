// node --single-threaded scripts/qa/silk-pagoda.mjs (Node 24+, no renderer)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera,Raycaster,Vector3 } from 'three';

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

const {FarRanges}=await load('render/FarRanges');
const {FAR_SITES,PAGODA_OFFSET}=await load('graph/outerRanges');
const {sampleContinentHeight,visualContinentHeight,continentAxes,WATER_LEVEL}=await load("render/macroTerrain");
const {gridSampler,onHarborDeck}=await load('render/terrainSampler');
const {GroundTravelController}=await load('render/GroundTravelController');
const {Craft,LAMP,FLAG}=await load("render/marketCraft");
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
const site=FAR_SITES.find(s=>s.id==='silk-pagoda');
const quantize=value=>Math.round(value*1000)/1000;
const kind=(pig,i)=>pig.array[i*4+3];

function authoredGeometry(draw,compact) {
  const fixed=new Craft(compact);
  draw({fixed});
  const g=fixed.finish(),p=g.attributes.position;
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  for(let i=0;i<g.index.count;i+=3){
    a.fromBufferAttribute(p,g.index.getX(i));
    b.fromBufferAttribute(p,g.index.getX(i+1));
    c.fromBufferAttribute(p,g.index.getX(i+2));
    assert.ok(b.sub(a).cross(c.sub(a)).lengthSq()>1e-12,'finite non-degenerate face');
  }
  return g;
}

// Measure actual baked linear pigments. The same market material scales all
// LAMP faces by the same night factor; no shader changes or point lights.
function paperGradient(g,post,ground,barriers) {
  const {position:p,pigment:pig}=g.attributes, bands=new Map();
  let min=Infinity,max=-Infinity;
  const base=ground(post.x,post.z);
  for(let i=0;i<p.count;i++){
    const d=Math.hypot(site.x-p.getX(i)-post.x,site.z-p.getZ(i)-post.z);
    if(d>post.radius+.001){
      const x=site.x-p.getX(i),z=site.z-p.getZ(i),y=site.y+p.getY(i);
      assert.ok(barriers.some(s=>{
        const u=Math.abs(x-s.x),v=Math.abs(z-s.z);
        return y<=s.top+.001 && (s.footing ?
          u<=s.footing.halfX+.001 && v<=s.footing.halfZ+.001 : Math.hypot(u,v)<=s.radius+.001);
      }),'bridge rail contained by its footing and lamp bases');
      continue;
    }
    min=Math.min(min,p.getY(i)+site.y-base);
    max=Math.max(max,p.getY(i)+site.y-base);
  }
  assert.ok(min<0 && min>-.1 && max>3.93 && base+max<=post.top+.001);
  for(let i=0;i<g.index.count;i+=3) {
    const a=g.index.getX(i),b=g.index.getX(i+1),c=g.index.getX(i+2);
    if(kind(pig,a)!==LAMP)continue;
    const bottom=quantize(Math.min(p.getY(a),p.getY(b),p.getY(c)));
    const row=bands.get(bottom)??[];
    for(const v of [a,b,c]){
      assert.ok(Math.hypot(site.x-p.getX(v)-post.x,site.z-p.getZ(v)-post.z)<post.radius);
      assert.ok(pig.getX(v)>pig.getY(v) && pig.getY(v)>pig.getZ(v),'warm paper');
      row.push(.2126*pig.getX(v)+.7152*pig.getY(v)+.0722*pig.getZ(v));
    }
    bands.set(bottom,row);
  }
  const levels=[...bands.keys()].sort((a,b)=>a-b).map(h=>{
    const row=bands.get(h);
    assert.equal(row.length,8*2*3,'eight paper panels all around');
    return quantize(row.reduce((a,b)=>a+b,0)/row.length);
  });
  assert.equal(levels.length,9);
  assert.deepEqual(levels,levels.slice().reverse(),'both ends shaded');
  for(let j=1;j<=4;j++)assert.ok(levels[j]>levels[j-1]+.03,'brighter towards flame');
  assert.ok(levels[4]>levels[0]*4,'paper contrast');
  return levels;
}

function checkTower(g,plan){
  const {position:p,pigment:pig}=g.attributes;
  let top=-Infinity,base=Infinity,deck=0;
  const tiers=Array(5).fill(0);
  const tower=plan.solids[0];
  for(let i=0;i<p.count;i++){
    const y=p.getY(i),d=Math.hypot(p.getX(i),p.getZ(i)+PAGODA_OFFSET);
    if(p.getZ(i)>-40 && y>=0 && y<=.02){
      const gap=y-plan.ground(p.getX(i),p.getZ(i));
      assert.ok(gap>.005 && gap<.02,'flush bridge and approach slabs');
      deck++;
      continue;
    }
    top=Math.max(top,y);
    base=Math.min(base,y);
    assert.ok(d<=(site.y+y<tower.coping.y?tower.radius:tower.coping.radius)+.001,'within tower or eaves');
    if(kind(pig,i)===FLAG)tiers[Math.floor(y/5.44)]++;
  }
  assert.deepEqual(tiers,[8,8,8,8,8],'one bell tassel per corner');
  assert.ok(deck>=600 && base<0 && base>-.1 && top>34.8 && top+site.y<=tower.top);
}

function walk(ground,far) {
  const actor=new GroundTravelController({camera:new PerspectiveCamera(49,16/9,.1,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround:ground});
  actor.setExclusions(far.obstacles);
  const distance=[];
  for(const offset of [-2,0,2]){
    assert.ok(actor.restoreGroundPosition(site.x+offset,site.z,site.yaw));
    actor.setMoveInput(0,1);
    for(let i=0;i<550;i++){
      actor.update(1/60);
      const p=actor.getPlayerPosition();
      assert.ok(Math.abs(p.y-site.y)<.01,'flat bridge walk');
      assert.ok(Math.hypot(p.x-site.x,p.z-site.z-PAGODA_OFFSET)>=8.9,'no tower penetration');
    }
    const progress=actor.getPlayerPosition().z-site.z;
    assert.ok(progress>=38,'reach the steps along the full walkway');
    distance.push(quantize(progress));
    actor.setMoveInput(0,0);
  }
  actor.dispose();
  return distance;
}

for(const compact of [true,false]) {
  const ground=sparseGrid(compact),far=new FarRanges(ground,compact);
  const entry=far.regions.find(s=>s.plan.site===site),{plan}=entry;
  const posts=plan.solids.filter(p=>p.radius===.61);
  assert.equal(plan.solids.length,29);
  assert.equal(posts.length,12);
  assert.equal(plan.solids.filter(p=>p.footing).length,10);
  const feet=new Vector3(site.x,site.y,site.z);
  far.update(1/60,feet);
  far.group.updateMatrixWorld(true);
  const group=entry.scene.group;
  assert.equal(group.children.length,2,'one static batch and one flower batch');
  const mesh=group.getObjectByName(site.id),g=mesh.geometry;
  const flowers=group.getObjectByName('silk-cherry-grove');
  assert.ok(flowers?.isMesh && mesh.isMesh);
  assert.equal(mesh.castShadow,!compact);
  assert.equal(flowers.castShadow,!compact);
  assert.equal(flowers.receiveShadow,true);
  assert.equal(flowers.material.map,flowers.customDepthMaterial.map);
  assert.equal(flowers.material.alphaTest,flowers.customDepthMaterial.alphaTest);
  const triangles=(g.index.count+flowers.geometry.index.count)/3;
  assert.ok(triangles<(compact?26000:32000));
  const tower=authoredGeometry(plan.paint.at(-13),compact);
  checkTower(tower,plan);
  tower.dispose();
  let gradient;
  for(const [index,post] of posts.entries()){
    const lamp=authoredGeometry(plan.paint.at(index-12),compact);
    const levels=paperGradient(lamp,post,ground,plan.solids);
    gradient??=levels;
    assert.deepEqual(levels,gradient);
    lamp.dispose();
    // From the walking line, light must be in front of the post and foliage.
    const eye=new Vector3(site.x,site.y+1.61,post.z-3.6);
    const aim=new Vector3(post.x,ground(post.x,post.z)+2.853,post.z);
    const ray=new Raycaster(eye,aim.clone().sub(eye).normalize(),0,eye.distanceTo(aim));
    const [hit]=ray.intersectObjects([mesh,flowers],false);
    assert.equal(hit?.object,mesh,'flowering sprays clear the lamp sight line');
    assert.ok(hit && kind(g.attributes.pigment,hit.face.a)===LAMP,'visible paper '+index);
  }
  const metres=walk(ground,far);
  far.update(.25,feet);
  assert.equal(mesh.geometry,g);
  assert.equal(group.getObjectByName('silk-cherry-grove'),flowers);
  let disposed=0;
  const owned=[g,flowers.geometry,flowers.material,flowers.customDepthMaterial,flowers.material.map];
  for(const asset of owned)asset.addEventListener('dispose',()=>disposed++);
  far.dispose();
  assert.equal(disposed,owned.length);
  console.log({compact,triangles,posts:posts.length,gradient,metres});
}
