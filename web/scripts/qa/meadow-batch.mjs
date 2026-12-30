// From web/: node --single-threaded scripts/qa/meadow-batch.mjs [prior-meadowBlocks.ts] [--regular]
// CPU-only replay. Real terrain, authored seeds and island clearings.
// Measures the selection callbacks, not a GPU, a device or a whole frame.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const here=new URL('../../src/',import.meta.url);
const args=process.argv.slice(2),compact=!args.includes('--regular');
const prior=args.find(arg=>arg!=='--regular');
const src=[here,pathToFileURL(resolve('src')+'/'),pathToFileURL(resolve('web/src')+'/')]
  .find(root=>existsSync(new URL('world/render/macroTerrain.ts',root)));
assert.ok(src,'Run in the project or web directory');
const path='world/render/painterly/meadowBlocks.ts',candidate=new URL(path,here);
const THREE=await import(new URL('../node_modules/three/build/three.module.js',src));
const hooks=registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href))id=new URL(id,ctx.parentURL).href;
    if(!id.startsWith(src.href))return next(id,ctx);
    const url=new URL(id);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const file=new URL(url);
    if(file.pathname.endsWith('.json'))return {format:'module',source:'export default '+readFileSync(file,'utf8'),shortCircuit:true};
    if(!file.pathname.endsWith('.ts'))return next(url,ctx);
    let source=readFileSync(file,'utf8');
    if(file.pathname.endsWith('/macroTerrain.ts'))source+='\nexport {visualContinentHeight};';
    if(file.pathname.endsWith('/painterly/meadowBlocks.ts')){
      source=readFileSync(candidate,'utf8');
      // Without a separate checkout replay the same code with the batch
      // rejection disabled. Production code has no test switches.
      if(file.search) {
        const baseline=prior?readFileSync(prior,'utf8')
          :source.replace('&& outsideBatch(b / batchSize * 4)','&& false');
        assert.notEqual(baseline,source,'Missing baseline or batch guard');
        source=baseline;
      }else source+='\nexport {blockBounds};';
    }
    return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
  }
});
const load=file=>import(new URL('world/render/'+file+'.ts',src));
const {terrainPlane}=await load('terrainPlane');
const {terrainSampler,onHarborDeck}=await load('terrainSampler');
const {TERRAIN_W,TERRAIN_D}=await load('terrainAtlas');
const {continentAxes,visualContinentHeight,sampleContinentHeight,WATER_LEVEL}=await load('macroTerrain');
const {preparePainterlyGrass}=await load('painterly/grass');
const {painterlyAir}=await load('painterly/air');
const {HARBOR_MEADOW:spawn}=await load('adventureLocations');
const {GroundTravelController}=await load('GroundTravelController');
const {WORLD_ISLANDS}=await import('@/world/graph/worldContent');
const {setPassWindow,resetPassWindow}=await load('passClip');
const {MirrorPass}=await load('mirrorHorizon');
const defs=[await import(new URL(path+'?before',src)),await import(new URL(path,src))];
hooks.deregister();

// Independent reference in world units, including the Float32 rounding
// between the 64-root blocks and their Float64 parent rectangles.
function verifyBounds(roots,tile,wrap){
  const n=Math.ceil(roots.length/256),offsets=new Float32Array(n).fill(-1);
  const actual=defs[1].blockBounds(roots,tile,n,offsets,wrap);
  const expected=new Float32Array(4*n);
  for(let b=0;b<n;b++){
    assert.equal(offsets[b],64*b);
    const xs=[],zs=[];
    for(let j=256*b;j<Math.min(roots.length,(b+1)*256);j+=4){
      xs.push(roots[j]*tile);zs.push(roots[j+1]*tile);
    }
    let left=Math.min(...xs),right=Math.max(...xs);
    if(wrap&&right-left>tile*.5){
      const row=xs.map(x=>x<tile*.5?x+tile:x);
      const lo=Math.min(...row),hi=Math.max(...row);
      if(hi-lo<right-left){left=lo;right=hi;}
    }
    const top=Math.min(...zs),bottom=Math.max(...zs);
    expected.set([(left+right)/2,(top+bottom)/2,(right-left)/2+.001,(bottom-top)/2+.001],4*b);
  }
  assert.deepEqual(actual.bounds,expected);
  assert.equal(actual.batchSize,8);
  const parents=new Float64Array(4*Math.ceil(n/8));
  for(let b=0;b<n;b+=8){
    const xs=[],zs=[];
    for(let j=b*4;j<Math.min(b+8,n)*4;j+=4){
      const [x,z,w,d]=expected.subarray(j,j+4);
      xs.push(x-w,x+w);zs.push(z-d,z+d);
    }
    const x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
    parents.set([(x0+x1)/2,(z0+z1)/2,(x1-x0)/2+.001,(z1-z0)/2+.001],b/2);
  }
  assert.deepEqual(actual.batches,parents);
  return expected.byteLength+parents.byteLength;
}

// Look directly at each of the four periodic copies. The first eight
// blocks all straddle both seams, the next eight span a whole tile, and
// the final block is short. Losing any alternate copy is observable here.
function seamCorners(){
  const tile=13.75,n=16*64-5,roots=new Float32Array(n*4);
  for(let i=0;i<n;i++){
    const half=i<8*64 ? .003 : .49999;
    roots[4*i]=.5+(i&1?half:-half);
    roots[4*i+1]=.5+(i&2?half:-half);
  }
  const camera=new THREE.PerspectiveCamera(14,1,.01,200);
  const lists=defs.map(({meadowBlocks})=>{
    const blocks=meadowBlocks(roots,tile,undefined,undefined,.1);
    const mesh=new THREE.Mesh(new THREE.InstancedBufferGeometry());
    blocks.attach(mesh);
    return {blocks,mesh};
  });
  for(const [x,z] of [[0,0],[-3*tile,4*tile],[tile+.0001,-tile-.0001]]){
    camera.position.set(x,0,z);
    for(const sx of [-1,1])for(const sz of [-1,1]){
      camera.lookAt(x+sx*tile/2,0,z+sz*tile/2);
      camera.updateMatrixWorld();
      for(const {blocks,mesh} of lists){
        mesh.onBeforeRender(null,null,camera);
        assert.equal(mesh.geometry.instanceCount,n);
        const data=blocks.uniforms.tVisibleBlocks.value.image.data;
        for(let i=0;i<16;i++)assert.equal(data[i],64*i);
      }
    }
  }
  for(const {blocks,mesh} of lists){
    blocks.dispose();mesh.geometry.dispose();mesh.material.dispose();
  }
}
seamCorners();
const {xs,zs}=continentAxes(compact);
const geo=terrainPlane(TERRAIN_W,TERRAIN_D,xs,zs,undefined,visualContinentHeight);
const cpu=terrainSampler(geo,sampleContinentHeight);
const heightAt=(x,z)=>onHarborDeck(x,z)?WATER_LEVEL+1.68:cpu(x,z);
const land=new THREE.Group(),ground=new THREE.Mesh(geo);
land.add(ground);
const exclusions=WORLD_ISLANDS.map(({position:[x,,z],size,kind})=>({x,z,radius:kind==='terrain'?size*.85:16}));
const field=preparePainterlyGrass(painterlyAir(),land,heightAt);
field.bake({heightAt,exclusions});
const {texture,map}=ground.material.userData.painterlyGround;
const mask=texture.userData.growthMask;
// Both flower meshes bind the same selector. The second call reads its
// cached list, so count that set of roots only once.
const sources=[];
land.getObjectByName('painterly-grass').traverse(m=>{
  if(m.geometry?.userData.rootCount && m.name!=='flower-heads')sources.push(m);
});
assert.equal(sources.length,3);
globalThis.window=new EventTarget();
const aspect=compact?932/430:16/9, fov=Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/Math.pow(Math.max(1,aspect*9/16),.35))*360/Math.PI);
const camera=new THREE.PerspectiveCamera(fov,aspect,.5,1500);
const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:false,visibleGround:heightAt});
if(compact)actor.usePhoneCamera();
assert.ok(actor.restoreGroundPosition(spawn.x,spawn.z,spawn.yaw));
actor.frameHallEntrance(spawn.tilt,spawn.zoom,true);
for(let i=0;i<120;i++)actor.update(1/60);
camera.updateMatrixWorld();
const orig=camera.clone();
const scene=new THREE.Scene(),renderer={};
const inputs=sources.map(mesh=>{
  const shader={...THREE.ShaderLib.lambert,uniforms:{}};
  mesh.material.onBeforeCompile(shader,null);
  const u=shader.uniforms,n=u.uRootCount.value,tile=u.uTile.value.x;
  const size=u.uSize?.value.toArray(),fade=u.uFade.value.toArray();
  const reach=size?1.5*size[1]*1.55*1.35+size[0]*1.3*(1+(fade[1]+fade[2]*.5)*size[2])+.01:.73;
  return [u.tRoots.value.image.data.subarray(0,n*4),tile,fade,reach,size];
});
const make=({GrowthMask,meadowBlocks})=>{
  const field=new GrowthMask(map,texture.image.width,mask.heightRange);
  field.bake(texture.image.data);
  const layers=inputs.map(([roots,tile,fade,reach,size])=>{
    const blocks=meadowBlocks(roots,tile,field,fade,reach,size);
    const mesh=new THREE.Mesh(new THREE.InstancedBufferGeometry());
    blocks.attach(mesh);
    return {mesh,blocks};
  });
  return {layers,field};
};
const [before,after]=defs.map(make);
let boundsBytes=0;
for(const [i,[roots,tile,,,size]] of inputs.entries()){
  boundsBytes+=verifyBounds(roots,tile,!!size);
  const texture=after.layers[i].blocks.uniforms.tRoots.value;
  assert.deepEqual(texture.image.data.subarray(0,roots.length),roots);
}
function draw(set,c){
  let n=0;
  for(const {mesh} of set.layers){
    mesh.onBeforeRender(renderer,scene,c);
    n+=mesh.geometry.instanceCount;
  }
  return n;
}

let passes=0,orderedBlocks=0;
function compare(c) {
  const count=draw(before,c);
  assert.equal(draw(after,c),count);
  for(let i=0;i<before.layers.length;i++){
    const a=before.layers[i],b=after.layers[i],n=a.mesh.geometry.instanceCount;
    assert.equal(b.mesh.geometry.instanceCount,n);
    const ta=a.blocks.uniforms.tVisibleBlocks.value,tb=b.blocks.uniforms.tVisibleBlocks.value;
    assert.equal(ta.version,tb.version);
    assert.equal(ta.image.height,tb.image.height);
    const used=Math.ceil(n/64);
    assert.deepEqual(tb.image.data.subarray(0,used),ta.image.data.subarray(0,used));
    orderedBlocks+=used;
  }
  passes++;
  return count;
}
const spawnCount=compare(camera);
assert.ok(spawnCount>0);
const mirror=new MirrorPass(),water=camera.clone(),side=camera.clone();
const proof={proofVersion:1,hidesTransient:box=>box.max.y<1.2&&box.min.z>0};
const world=orig.position;
function pose(c,x,y,z,angle,pitch,roll=0) {
  c.position.set(x,y,z);
  c.rotation.set(pitch,angle,roll,'YXZ');
  c.updateMatrixWorld();
}
for(let j=0;j<270;j++){
  const tile=inputs[j%3][1],turn=j*.137;
  // Step across every periodic seam, including a cropped and a rolled view.
  const x=(j%5-2.5)*tile+Math.sin(turn)*.0001,z=(j%7-3.5)*tile+Math.cos(turn)*.0001;
  pose(camera,x,world.y,z,turn,-.18+Math.sin(turn*2)*1.3);
  compare(camera);
  pose(water,x,2*WATER_LEVEL-world.y,z,turn,.2+Math.sin(turn),turn*.2);
  if(j%3===0)setPassWindow(water,new THREE.Vector4(5,30,600,350),932,430);
  if(j%3===1)resetPassWindow(water);
  proof.proofVersion++;
  mirror.begin(renderer,scene,water,proof);
  try {compare(water);} finally {mirror.end();}
  if(j%9===0)compare(camera);
  if(j%13===0)compare(side);
}
// Steep and orthographic views project different sets of horizontal sides.
// Stress asymmetric crops while preserving the same camera identity.
const overhead=new THREE.OrthographicCamera(-20,17,12,-15,.05,280);
for(let i=0;i<48;i++){
  const c=i&1?overhead:side;
  pose(c,spawn.x,55,spawn.z,spawn.yaw+i*.17,-Math.PI*.5+(i%3-1)*.001,.22);
  if(i%4<2)setPassWindow(c,new THREE.Vector4(120,60,490,300),932,430);
  else resetPassWindow(c);
  compare(c);
  compare(c);
}
for(const data of [new Float32Array(texture.image.data.length),texture.image.data]){
  before.field.bake(data);after.field.bake(data);compare(orig);
}
const quantile=(a,q)=>a.slice().sort((u,v)=>u-v)[Math.floor(q*a.length)];
const us=x=>Math.round(x*10)/10;
function test(label,route){
  const timing=[[],[]],sets=[before,after];
  for(let i=0;i<120;i++){route(i);compare(camera);}
  for(let r=-24;r<90;r++){
    const sums=[0,0];
    for(let f=0;f<12;f++){
      route(12*r+f);
      for(let j=0;j<2;j++){
        const k=(j+r+f)&1, t=performance.now();
        sums[k]+=draw(sets[k],camera);
        const dt=(performance.now()-t)*1000;
        if(r>=0)timing[k].push(dt);
      }
    }
    assert.equal(sums[0],sums[1]);
  }
  const median=timing.map(t=>quantile(t,.5));
  return {label,p50us:median.map(us),p90us:timing.map(t=>us(quantile(t,.9))),
    savedPct:us(100*(1-median[1]/median[0]))};
}
// The motion paths start near the phone spawn and exercise continuous
// changes rather than the stationary cache. Alternate order every frame.
const result=[
  test('turn',i=>pose(camera,world.x,world.y,world.z,spawn.yaw+i*.007,-.19)),
  test('walk',i=>pose(camera,world.x+10*Math.sin(i*.01),world.y,world.z+3*Math.sin(i*.017),spawn.yaw+.32*Math.sin(i*.007),-.22)),
];
console.log(JSON.stringify({compact,passes,orderedBlocks,spawnCount,boundsBytes,order:['prior','batch'],result}));
for(const set of [before,after])for(const {blocks} of set.layers)blocks.dispose();
