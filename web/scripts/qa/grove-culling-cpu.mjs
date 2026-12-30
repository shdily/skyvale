// From web/ run node --single-threaded --v8-pool-size=1 scripts/qa/grove-culling-cpu.mjs [continent-height-*.bin]
// Optional extra arguments: [prior-web-directory] [cpuFrames18.json]. Only
// groveTiles and groveRidges differ: both passes use the same scene and camera.
// Three's actual view and reflection math with a CPU-only renderer stub. The
// logged routes supply player positions, with an estimated flight lens.
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {GroveRangeProof} from './grove-range-proof.mjs';
const src = new URL('../../src/',import.meta.url);
const prior=process.argv[3] && resolve(process.argv[3],'src/world/render');
const shared=prior?pathToFileURL(resolve(prior,'../..')+'/'):src;
registerHooks({
  resolve(id, context, next) {
    if (context.parentURL?.endsWith('?prior') && id==='./groveRidges') {
      return {url:new URL('world/render/groveRidges.ts?prior',src).href, shortCircuit:true};
    }
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) return next(id, context);
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { url:url.href, shortCircuit:true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    if (url.endsWith('.ts?prior')) {
      const file=new URL(url).pathname.split('/').pop();
      let source=readFileSync(resolve(prior,file),'utf8');
      if(file==='groveTiles.ts')source=source.replace(/^const plantings = new WeakMap.*$/m,
        "import { plantings } from './groveTiles';");
      return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
    }
    // A comparison across isolated trees must still execute the same water
    // crop, terrain and weather code. Only these two candidates come from src.
    const file=/\/grove(Tiles|Ridges)\.ts$/.test(url)?new URL(url):new URL(url.slice(src.href.length),shared);
    if (url.endsWith('.json')) return {format:'module', shortCircuit:true, source:'export default '+readFileSync(file,'utf8')};
    if (!url.endsWith('.ts')) return next(url, context);
    let source=readFileSync(file,'utf8');
    if(url.endsWith('groveTiles.ts'))source+='\nexport { plantings, PlantingPage };';
    return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
  },
});
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const { PineAndCrystalGroves }=await import('@/world/render/macroTerrain');
const { SANCTUARIES }=await import('@/world/rpg/sanctuaries');
const { crowdsLodge }=await import('@/world/render/lodgeSites');
const {primeTerrainAtlas,settleTerrainAtlas,groveMask}=await import('@/world/render/terrainAtlas');
const {terrainSampler}=await import('@/world/render/terrainSampler');
const {GroveDraws,plantings,PlantingPage}=await import('@/world/render/groveTiles');
const {FrustumScheduler}=await import('@/world/render/FrustumScheduler');
const {passClip,setPassWindow,resetPassWindow}=await import('@/world/render/passClip');
const {bindTerrainHorizon,worldHorizonFor,mirrorHorizonFor}=await import('@/world/render/terrainHorizon');

// Only a single bufferSubData span may be queued per attribute. Simulate
// partial consumption, shrinking draws and interruption before upload().
function checkPageUploads(coloured) {
  const tile=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial(),8);
  for(let i=0;i<8;i++) {
    tile.setMatrixAt(i,new THREE.Matrix4().makeTranslation(i+.25,-i,3*i));
    if(coloured)tile.setColorAt(i,new THREE.Color(i/8,.25,1-i/8));
  }
  const page=new PlantingPage(tile), {mesh}=page;
  function fill(ids,finish=true) {
    mesh.count=0;
    for(const i of ids)page.append(tile,i);
    if(finish)page.upload();
  }
  const matrix=mesh.instanceMatrix,tint=mesh.instanceColor;
  const buffers=new Map();
  const consume=(attr,start,end)=>{
    const size=attr.itemSize;
    const ranges=attr.updateRanges;
    if(!buffers.has(attr)) {
      // The first WebGLAttributes allocation copies the complete buffer,
      // invokes onUploadCallback and does not clear updateRanges itself.
      buffers.set(attr,attr.array.slice());
    } else {
      assert.deepEqual(ranges,[{start:start*size,count:(end-start)*size}]);
      buffers.get(attr).set(attr.array.subarray(start*size,end*size),start*size);
      attr.clearUpdateRanges();
    }
    attr.onUploadCallback();
    assert.equal(ranges.length,0);
  };
  const verify=()=>{
    for(const [attr,copy] of buffers) {
      assert.deepEqual(copy.subarray(0,mesh.count*attr.itemSize),attr.array.subarray(0,mesh.count*attr.itemSize));
      assert.equal(attr.updateRanges.length,0);
    }
  };
  fill([0,1,2,3,4,5,6,7]);
  consume(matrix);
  if(tint)consume(tint);
  fill([0,1,2,3,4,5,7,6]);
  if(tint)consume(tint,6,8); // matrix upload was interrupted
  fill([0,3,2,3]);
  consume(matrix,1,8);
  if(tint)consume(tint,1,2);
  const version=matrix.version;
  fill([0,3,2,3,4,5,7,6]);
  assert.equal(matrix.version,version,'an unchanged regrown tail was uploaded twice');
  verify();
  fill([0,3,2,3,4,1,7,6],false);
  fill([0,3,1]);
  consume(matrix,2,6);
  if(tint)consume(tint,2,6);
  fill([0,3,1,3,4,1,7,6]);
  verify();
  fill([0,3,1,3,4,1,6,6]);
  consume(matrix,6,7);
  if(tint)consume(tint,6,7);
  verify();
  mesh.dispose();tile.dispose();tile.geometry.dispose();tile.material.dispose();
}
checkPageUploads(false);
checkPageUploads(true);
if(process.argv[2]){
  const bytes=readFileSync(process.argv[2]), original=globalThis.fetch;
  globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
  try {
    primeTerrainAtlas('local-height-packet');
    await settleTerrainAtlas();
    assert.ok(groveMask(false),'invalid cached terrain');
  } finally {globalThis.fetch=original;}
}
const {computeLook}=await import('@/world/render/look');
const {MacroContinentTerrain}=await import('@/world/render/macroTerrain');
const {renderedGround}=await import('@/world/render/renderedGround');
const lookRain=computeLook('light','start','rain');
const terrainModel=new MacroContinentTerrain(lookRain,true,false,false);
terrainModel.applyLook(lookRain);
const terrain=terrainModel.group,land=terrain.children[0],ground=land.geometry,pos=ground.attributes.position;
const surface=renderedGround(terrain);
const grove=new PineAndCrystalGroves(false,[],surface,SANCTUARIES,crowdsLodge);
const scene=new THREE.Scene();scene.add(terrain,grove.group);scene.updateMatrixWorld(true);
const eye=new THREE.PerspectiveCamera(49,16/9,.5,1500),scheduler=new FrustumScheduler();let reflected,activeTarget;
const fake={
  xr:{isPresenting:false}, extensions:{}, shadowMap:{enabled:false,autoUpdate:false,needsUpdate:false},
  capabilities:{maxTextureSize:4096}, autoClear:true, state:{buffers:{depth:{setMask(){}}}},
  getRenderTarget:()=>activeTarget, setRenderTarget(t){activeTarget=t;},
  getDrawingBufferSize(o){return o.set(1920,1080);},
  render(s,c){
    s.onBeforeRender(this,s,c,activeTarget);
    if(activeTarget)reflected=c;
  },
};
bindTerrainHorizon(eye,terrain);
function look(x,y,z,yaw,pitch,length,flight=z>125){
 if(flight){length+=1.8; pitch+=.087;eye.fov=57.35;}else eye.fov=49;
 eye.updateProjectionMatrix();
 const v=new THREE.Vector3(x,y+1.58,z);
 const dx=Math.sin(yaw),dz=Math.cos(yaw);
 eye.position.set(x+dx*length*Math.cos(pitch)+dz*.74,v.y+Math.sin(pitch)*length,z+dz*length*Math.cos(pitch)-dx*.74);
 v.x-=dx*1.25;v.y+=.2;v.z-=dz*1.25;
 eye.lookAt(v);eye.updateMatrixWorld(true);
 scheduler.beginFrame(eye);grove.update(0,scheduler,false);
 reflected=undefined;
 if(!flight){const water=terrain.getObjectByName('continent-water');water.onBeforeRender(fake,scene,eye,water.geometry,water.material,water.parent);}
}
const basis=[['bridge',164.286,2.356,78,-Math.PI/2,.11,10],['flight',-53,35.017,203.2,0,.12,8]];
// Rebuild the previous instance bounds. The original draw order, index buffers,
// transforms, colours and survival under the shared horizon are the reference.
const previous=new Map(),cards=new Map();
function priorCard(g) {
  if(cards.has(g))return cards.get(g);
  const {position,dabSize}=g.attributes,box=new THREE.Box3(),v=new THREE.Vector3();
  let radius=0;
  for(let i=0;i<position.count;i+=4){
    const r=Math.hypot(dabSize.getX(i),dabSize.getY(i));
    v.fromBufferAttribute(position,i);
    box.expandByPoint(v.addScalar(-r));
    box.expandByPoint(v.addScalar(2*r));
    radius=Math.max(radius,r);
  }
  const prior={box,radius};
  cards.set(g,prior);
  return prior;
}

const p=new THREE.Vector3(),m=new THREE.Matrix4(),s=new THREE.Vector3();
let checked=0,slack=Infinity;
grove.group.traverse(tile=>{
  const entry=plantings.get(tile);
  if(!entry)return;
  const boxes=[];
  const variants=grove.coniferCards.includes(tile.geometry)?grove.coniferCards:[tile.geometry];
  for(let i=0;i<tile.count;i++){
    tile.getMatrixAt(i,m);
    s.setFromMatrixScale(m);
    const box=new THREE.Box3();
    let radius=0;
    for(const geometry of variants){
      const {position,dabSize,brush,blossom}=geometry.attributes;
      if(dabSize){
        const card=priorCard(geometry);
        box.union(card.box);
        radius=Math.max(radius,card.radius);
      } else box.union(geometry.boundingBox);
      const {min,max}=entry.boxes[i];
      for(let j=0;j<position.count;j+=dabSize?4:1){
        p.fromBufferAttribute(position,j).applyMatrix4(m);
        const r=dabSize?Math.hypot(s.x*dabSize.getX(j),s.y*dabSize.getY(j)):0;
        const lateral=dabSize?.66*brush.getW(j):blossom?.088*Math.max(s.x,s.z):0;
        const lift=dabSize?.06*brush.getW(j):0;
        slack=Math.min(slack,Math.min(p.x-min.x,p.z-min.z,max.x-p.x,max.z-p.z)-lateral-r,
          Math.min(p.y-min.y,max.y-p.y)-lift-r);
        checked++;
      }
    }
    box.applyMatrix4(m);
    if(radius)box.expandByScalar((Math.max(s.x,s.y,s.z)-Math.min(s.x,s.y,s.z))*radius);
    boxes.push(box.expandByScalar(radius?1:.02));
  }
  previous.set(tile,boxes);
});
assert.ok(checked>1e6&&slack>0,'a moving vertex could escape its box');
console.log({tiles:previous.size,checked,slack});

const groundAt=terrainSampler(ground,()=>-Infinity);
const {widthSegments:cols,heightSegments:rows}=ground.parameters;
const axes=[
  Array.from({length:cols+1},(_,i)=>pos.getX(i)),
  Array.from({length:rows+1},(_,i)=>pos.getZ(i*(cols+1))),
];
let rays=0;
function mountain(camera,box) {
  // Independent ray probes at actual edge crossings on the rendered grid.
  const origin=camera.position;
  for(let k=0;k<9;k++){
    p.set((k&1?box.min:box.max).x,(k&2?box.min:box.max).y,(k&4?box.min:box.max).z);
    if(k===8)box.getCenter(p);
    const x=p.x-origin.x,y=p.y-origin.y,z=p.z-origin.z;
    const east=Math.abs(x)>Math.abs(z);
    let found=false;
    for(const v of axes[east?0:1]){
      const t=east?(v-origin.x)/x:(v-origin.z)/z;
      if(t<=0||t>=1)continue;
      if(groundAt(origin.x+t*x,origin.z+t*z)>origin.y+t*y+.02){
        found=true;
        break;
      }
    }
    assert.ok(found,'unblocked ridge ray');
    rays++;
  }
}
const proof=new GroveRangeProof(axes,groundAt);
for(const tile of previous.keys())proof.register(tile.geometry);
for(const geometry of grove.coniferCards)proof.register(geometry);
const key=(obj,i)=>proof.key(obj,i);
const draws=new GroveDraws(),nested=new GroveDraws();
function begin(pass){
  pass.begin();
  grove.group.traverseVisible(o=>{if(o.isInstancedMesh)pass.collect(o);});
}
function verify(camera) {
  const mirror=camera!==eye;
  const frustum=new THREE.Frustum().setFromProjectionMatrix(passClip(new THREE.Matrix4(),camera));
  const horizon=mirror?mirrorHorizonFor(scene,eye,camera,frustum):worldHorizonFor(camera);
  assert.ok(horizon);
  begin(draws);
  draws.pack(scene,camera,mirror?eye:undefined,true,THREE.PCFShadowMap);
  const actual=new Map();
  const before=[0,0,0],after=[0,0,0];
  for(const page of draws.stage.children)for(let i=0;i<page.count;i++){
    assert.ok(!actual.has(key(page,i)),'duplicate packed instance');
    const id=key(page,i),range=page.geometry.drawRange;
    if(range.start)proof.assertInvisible(page,i,range.start,id,camera,frustum,mirror);
    actual.set(id,Math.min(page.geometry.index.count,range.count)/3);
  }
  for(const {tile,boxes} of draws.visible){
    if(!frustum.intersectsBox(tile.boundingBox)||horizon.hides(tile.boundingBox))continue;
    const group=tile.geometry.attributes.dabSize?0:tile.geometry.attributes.wood?1:2;
    const prior=previous.get(tile);
    for(const [i,box] of boxes.entries()){
      if(!frustum.intersectsBox(prior[i])||horizon.hides(prior[i]))continue;
      const triangles=tile.geometry.index.count/3;
      before[group]+=triangles;
      const id=key(tile,i);
      if(actual.has(id)){
        after[group]+=actual.get(id);
        actual.delete(id);
      }
      else if(frustum.intersectsBox(box)&&!horizon.hides(box)){
        assert.ok(!mirror);
        mountain(camera,box);
      }
    }
  }
  assert.equal(actual.size,0,'changed geometry, colour or transform');
  draws.restore(scene);
  assert.equal(scene.children.length,2);
  console.log(mirror?'mirror':'main',{before,after});
}
function checkRecovery(){
  const horizon=worldHorizonFor(eye);
  const sector=terrain.children[1];
  sector.visible=false;
  assert.equal(draws.crests.prepare(scene,eye,horizon),undefined,'missing terrain sector');
  sector.visible=true;
  const before=[...previous.keys()].map(t=>[t,t.visible,t.count]);
  begin(draws);
  const {tile}=draws.visible.find(set=>set.tile.castShadow);
  const original=tile.boundingBox;
  // A throw during collection may leave some tiles hidden and others packed.
  try {
    tile.boundingBox=null;
    assert.throws(()=>draws.pack(scene,eye,undefined,true,THREE.PCFShadowMap),TypeError);
  } finally {
    tile.boundingBox=original;
    draws.restore(scene);
  }
  for(const [t,visible,count] of before){
    assert.equal(t.visible,visible);
    assert.equal(t.count,count);
    assert.equal(plantings.get(t).packed,undefined);
  }
  begin(draws);
  draws.pack(scene,eye,undefined,false,THREE.PCFShadowMap);
  tile.onBeforeRender(fake,scene,eye,tile.geometry,tile.material,null);
  assert.equal(tile.count,0);
  draws.restore(scene);
  assert.equal(tile.count,previous.get(tile).length);
  assert.equal(scene.children.length,2);
}

let lost=0,shadowTests=0;
function shadows(camera,size,weather){
  const light=new THREE.OrthographicCamera(-size,size,size,-size,20,340);
  const focus=eye.position.clone();
  if(size===84){
    focus.addScaledVector(eye.getWorldDirection(new THREE.Vector3()),62);
    focus.y=0;
  }
  light.position.copy(focus).addScaledVector(computeLook('light','start',weather).sunDir,160);
  light.lookAt(focus);
  light.updateMatrixWorld(true);
  const partial=[new THREE.Vector4(0,0,940,1536),new THREE.Vector4(940,0,596,1536)];
  const mode=camera===eye?draws:nested;
  const before=[...previous.keys()].map(t=>[t,t.visible,t.count]);
  begin(draws);begin(nested);
  draws.pack(scene,eye,undefined,false,THREE.PCFShadowMap);
  if(mode===nested)nested.pack(scene,camera,eye,false,THREE.PCFShadowMap);
  for(const rect of [null,...partial]){
    if(rect)setPassWindow(light,rect,1536,1536);
    const f=new THREE.Frustum().setFromProjectionMatrix(passClip(new THREE.Matrix4(),light));
    let prior=0,kept=0;
    for(const {tile,boxes} of mode.visible){
      if(!tile.castShadow||!f.intersectsObject(tile))continue;
      const n=tile.count,tri=tile.geometry.index.count/3;
      const args=[fake,scene,camera,light,tile.geometry,tile.customDepthMaterial,null];
      tile.onBeforeShadow(...args);
      prior+=n*tri;
      kept+=tile.count*tri;
      for(let i=tile.count;i<n;i++){
        assert.ok(!f.intersectsBox(boxes[i]),'lost caster inside light window');
        shadowTests++;
      }
      tile.onAfterShadow(...args);
      assert.equal(tile.count,n);
      for(let i=0;i<n;i++)assert.ok(boxes[i].isBox3);
    }
    if(!rect)console.log('shadow',{size,prior,kept});
    lost+=prior-kept;
  }
  // Simulate an interrupted draw after clipping, before onAfterShadow.
  const caster=mode.visible.find(({tile})=>tile.castShadow);
  light.position.set(5000,5000,5000);
  light.updateMatrixWorld(true);
  const o=caster.tile,n=o.count;
  o.onBeforeShadow(fake,scene,camera,light,o.geometry,o.customDepthMaterial,null);
  assert.equal(o.count,0);
  if(mode===nested) {
    nested.restore(scene);
    assert.equal(o.count,n);
    assert.equal(caster.packed,eye);
  }
  draws.restore(scene);
  assert.equal(o.count,n);
  assert.equal(caster.packed,undefined);
  for(const [t,visible,count] of before){
    assert.equal(t.visible,visible);
    assert.equal(t.count,count);
  }
  assert.equal(scene.children.length,2);
  resetPassWindow(light);
}

// An unchanged view may reuse the selected indices only after a complete
// pass. New camera crops, a missing terrain sector and a new binding must
// all invalidate the selection even when the eye has not moved.
function checkStationary() {
  const entry=[154.5,.56,78,-Math.PI/2,.11,10];
  look(...entry);
  for(const camera of [eye,reflected]) {
    const d=new GroveDraws();
    const packet=pass=>{
      begin(pass);
      try {
        pass.pack(scene,camera,camera===eye?undefined:eye,true,THREE.PCFShadowMap,fake);
        const rows=[];
        for(const page of pass.stage.children){
          const draw=[page.material.id,page.receiveShadow,page.layers.mask,page.renderOrder,
            page.geometry.drawRange.start,page.geometry.drawRange.count].join(',');
          for(let i=0;i<page.count;i++)rows.push(draw+','+key(page,i));
        }
        return rows;
      } finally {pass.restore(scene);}
    };
    const expected=packet(d);
    assert.ok(expected.length>50);
    const page=d.pages.find(p=>p.mesh.count>0&&grove.coniferCards.includes(proof.source(p.mesh.geometry)));
    const append=page.append;
    let needle;
    page.append=function(tile,i){
      append.call(this,tile,i);
      needle=tile;
      throw new Error('interrupted selection');
    };
    try {assert.throws(()=>packet(d),/interrupted selection/);}
    finally {page.append=append;}
    assert.equal(d.replay.complete,false);
    assert.deepEqual(packet(d),expected);
    const main=worldHorizonFor(eye);
    const horizon=camera===eye?main:main.mirror;
    const hides=horizon.hides;
    horizon.hides=()=>{throw new Error('unchanged view repeated terrain tests');};
    try {assert.deepEqual(packet(d),expected);}
    finally {horizon.hides=hides;}
    const compareFresh=()=>{
      const ref=new GroveDraws();
      try {assert.deepEqual(packet(d).sort(),packet(ref).sort());}
      finally {ref.dispose();}
    };
    // A range/LOD update, layer change or custom material can occur while
    // the lens remains fixed. Page reuse must follow the current tile set.
    const {geometry,material,receiveShadow}=needle;
    const mask=needle.layers.mask,depth=material.depthTest;
    try {
      needle.geometry=grove.coniferCards.find(g=>g!==geometry);
      compareFresh();
      assert.notDeepEqual(packet(d),expected);
      needle.geometry=geometry;
      needle.receiveShadow=!receiveShadow;
      compareFresh();
      needle.receiveShadow=receiveShadow;
      needle.layers.disableAll();
      compareFresh();
      assert.ok(packet(d).length<expected.length);
      needle.layers.mask=mask;
      material.depthTest=false;
      compareFresh();
      assert.equal(d.replay.complete,false);
      assert.ok(d.pages.every(p=>!p.mesh.count||!p.mesh.geometry.drawRange.start));
    } finally {
      needle.geometry=geometry;
      needle.receiveShadow=receiveShadow;
      needle.layers.mask=mask;
      material.depthTest=depth;
    }
    assert.deepEqual(packet(d),expected);
    setPassWindow(camera,new THREE.Vector4(0,0,390,350),896,504);
    try {
      compareFresh();
      const smaller=packet(d);
      assert.ok(smaller.length<expected.length);
      assert.deepEqual(packet(d),smaller);
      const sector=terrain.children[1];
      sector.visible=false;
      try {
        compareFresh();
        assert.ok(d.pages.every(p=>!p.mesh.count||!p.mesh.geometry.drawRange.start));
      }
      finally {sector.visible=true;}
      compareFresh();
      bindTerrainHorizon(eye,terrain);
      compareFresh();
    } finally {resetPassWindow(camera);}
    const sources=grove.coniferCards.map(g=>[g,g.attributes,g.index]);
    d.dispose();
    for(const [g,attributes,index] of sources) {
      assert.ok(g.attributes===attributes && g.index===index && g.drawRange.start===0);
    }
    assert.equal(scene.children.length,2);
  }
}

async function compareRoutes() {
  const {GroveDraws:Before}=await import(new URL('world/render/groveTiles.ts?prior',src).href);
  // Give each implementation its own projection, terrain proof and mirror
  // cache. A shared mirror would hand the second run the first one's answers.
  const independent=eye.clone();
  bindTerrainHorizon(independent,terrain);
  const before=[new Before(),new Before()],after=[new GroveDraws(),new GroveDraws()];
  const report=JSON.parse(readFileSync(process.argv[4],'utf8'));
  const routes=report.observations?.map(obs=>({obs}))??report.results;
  const bridge=routes.find(r=>['rain-bridge','sprint-bridge'].includes(r.obs.name))?.obs;
  // rainK11list had an unchanged set of grove draw counts for 34 frames
  // at entry. Exercise the estimated stationary lens and actual water crop.
  if(bridge)routes.push({obs:{...bridge,name:'rain-entry',after:bridge.before}});
  const quantile=(d,q)=>d.sort((a,b)=>a-b)[Math.floor(q*d.length)];
  const summary=(a,b)=>[quantile(a,.5),quantile(b,.5),quantile(a,.9),quantile(b,.9)]
    .map(v=>Math.round(v*1000)).join('/');
  let frames=0, instances=0;
  const totals=[[],[]];
  for(const {obs} of routes) {
    const timings=[[],[]],mirrors=[[],[]];
    const batches=[[],[]];
    let dry=0;
    const [,,heading=0,pitch=.11,length=9]=obs.coords??[];
    const stationary=obs.name==='rain-entry';
    for(let i=stationary?0:-18;i<(stationary?34:72);i++) {
      const t=Math.max(0,i)/71;
      const player=obs.before.map((a,k)=>a+(obs.after[k]-a)*t);
      const onBridge=stationary||obs.name==='rain-bridge'||obs.name==='sprint-bridge';
      if(onBridge)terrain.getObjectByName('continent-water').material.uniforms.uWetnessAmount.value=1;
      look(...player,heading+(obs.pan?t*2*Math.PI:0),pitch,length,obs.flight);
      independent.copy(eye);
      // Include full and cropped oblique passes. The same angle and cut are
      // presented to each implementation, with alternating execution order.
      const wantsMirror=onBridge||obs.name==='sprint-harbor';
      if(wantsMirror&&!reflected) {
        const water=terrain.getObjectByName('continent-water').material.uniforms;
        assert.ok(['uCreekVisibility','uHarborVisibility','uLakeVisibility'].every(k=>!water[k].value),
          'missing reflection with a live water sample at '+player);
        dry++;
      }
      const cameras=wantsMirror&&reflected?[eye,reflected]:[eye];
      for(const [pass,camera] of cameras.entries()) {
        assert.ok(camera,'missing mirror');
        if(pass&&!report.observations&&!stationary&&i%3)setPassWindow(camera,new THREE.Vector4(90,48,758,426),960,540);
        const sample=pass?mirrors:timings;
        for(let order=0;order<2;order++) {
          const index=(i+order)&1, d=index?after[pass]:before[pass];
          const primary=index?eye:independent;
          begin(d);
          const start=performance.now();
          try {d.pack(scene,pass?camera:primary,pass?primary:undefined,true,THREE.PCFShadowMap,fake);}
          finally {d.restore(scene);}
          const elapsed=performance.now()-start;
          if(i>=0)sample[index].push(elapsed);
        }
        const f=new THREE.Frustum().setFromProjectionMatrix(passClip(new THREE.Matrix4(),camera));
        const sampleCounts=proof.compare(before[pass].pages,after[pass].pages,camera,f,!!pass);
        instances+=sampleCounts.n;
        if(i>=0)batches[pass].push(sampleCounts);
        if(pass)resetPassWindow(camera);
        assert.equal(scene.children.length,2);
        frames++;
      }
    }
    if(!stationary)for(let k=0;k<2;k++)totals[k].push(...timings[k]);
    const means=rows=>['old','now','oldDraws','draws'].map(field=>
      +((rows.reduce((n,row)=>n+row[field],0))/rows.length).toFixed(2));
    if(stationary||obs.name===bridge?.name||obs.name==='sprint-harbor')assert.ok(batches[1].length,'no reflected coverage '+obs.name);
    console.log(obs.name,'mean triangles and draws (old,new)',batches.filter(t=>t.length).map(means),{dry});
    console.log(obs.name,'pack+restore us p50(old/new) p90(old/new)',summary(...timings),
      mirrors[0].length?'mirror '+summary(...mirrors):'');
  }
  for(const d of [...before,...after])d.dispose();
  console.log({frames,instances,mainUs:summary(...totals)});
}

function benchmark(camera,v) {
  const mirror=camera!==eye,dt=[];
  for(let i=-10;i<50;i++){
    look(v[0]+i*.024,...v.slice(1));
    begin(draws);
    const t=performance.now();
    draws.pack(scene,camera,mirror?eye:undefined,true,THREE.PCFShadowMap);
    draws.restore(scene);
    if(i>=0)dt.push(performance.now()-t);
  }
  dt.sort((a,b)=>a-b);
  console.log(mirror?'mirror ms':'main ms',{p50:dt[24],p90:dt[44]});
}

// The compact forest has only one conifer geometry. Compare each colour pass
// with the same camera and horizon while a pending VSM refresh requires whole
// trees. GroveRangeProof checks the actual omitted indices, wind and card sizes.
async function checkCompactMirror() {
  globalThis.window??=new EventTarget();
  const {GroundTravelController}=await import('@/world/render/GroundTravelController');
  const island=new MacroContinentTerrain(lookRain,true,true,false);
  island.applyLook(lookRain);
  const visibleGround=renderedGround(island.group);
  const trees=new PineAndCrystalGroves(true,[],visibleGround,SANCTUARIES,crowdsLodge);
  assert.equal(trees.coniferCards.length,1);
  const room=new THREE.Scene();
  room.add(island.group,trees.group);
  room.updateMatrixWorld(true);
  const aspect=932/430, widen=aspect/(16/9);
  const fov=Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/widen**.35)*360/Math.PI);
  const phone=new THREE.PerspectiveCamera(fov,aspect,.5,1500);
  bindTerrainHorizon(phone,island.group);
  const actor=new GroundTravelController({camera:phone,domElement:new EventTarget(),reduceMotion:true,visibleGround});
  const water=island.group.getObjectByName('continent-water');
  water.material.uniforms.uWetnessAmount.value=1;
  const reference=new GroveDraws(),colour=new GroveDraws();
  const oracle=new GroveRangeProof(axes,groundAt);
  const sources=new Map();
  const uploads=new WeakMap();
  const bytes={old:0,now:0};
  function consume(page) {
    const {mesh}=page;
    for(const attr of [mesh.instanceMatrix,mesh.instanceColor]) {
      if(!attr)continue;
      const count=mesh.count*attr.itemSize;
      let gpu=uploads.get(attr);
      if(!gpu) {
        uploads.set(attr,gpu=attr.array.slice());
        attr.onUploadCallback();
      } else if(attr.updateRanges.length) {
        assert.equal(attr.updateRanges.length,1);
        const {start,count:n}=attr.updateRanges[0];
        assert(n>0&&start>=0&&start+n<=count);
        bytes.old+=4*count;
        bytes.now+=4*n;
        gpu.set(attr.array.subarray(start,start+n),start);
        attr.clearUpdateRanges();
        attr.onUploadCallback();
      }
      assert.deepEqual(gpu.subarray(0,count),attr.array.subarray(0,count),'stale visible planting');
    }
  }
  const crowns=mesh=>mesh.material.customProgramCacheKey()==='painterly-crown-v2';
  trees.group.traverse(tree=>{
    if(!plantings.has(tree)||!crowns(tree))return;
    oracle.register(tree.geometry);
    sources.set(tree,[tree.geometry,tree.geometry.index,tree.count,tree.instanceMatrix]);
  });
  const packet=(pass,c,original)=>{
    pass.begin();
    trees.group.traverseVisible(mesh=>{if(mesh.isInstancedMesh)pass.collect(mesh);});
    try {
      pass.pack(room,c,c===phone?undefined:phone,!original,original?THREE.VSMShadowMap:THREE.PCFShadowMap,fake);
      if(!original)for(const page of pass.pages)if(page.mesh.count)consume(page);
      return pass.pages.filter(({mesh})=>mesh.count&&crowns(mesh));
    } finally { pass.restore(room); }
  };
  const compare=c=>{
    const frustum=new THREE.Frustum().setFromProjectionMatrix(passClip(new THREE.Matrix4(),c));
    const base=packet(reference,c,true),selected=packet(colour,c,false);
    assert(base.every(({mesh})=>mesh.geometry.drawRange.start===0),'shadow refresh clipped a crown');
    return oracle.compare(base,selected,c,frustum,c!==phone);
  };
  try {
    actor.restoreGroundPosition(154.5,78,-Math.PI/2);
    actor.frameHallEntrance(.11,10,true);
    phone.updateMatrixWorld(true);
    scheduler.beginFrame(phone);
    trees.update(0,scheduler,false);
    const primary=compare(phone);
    assert(primary.n>0 && primary.old===primary.now && primary.draws===primary.oldDraws);
    const seen=new Map();
    // An initial selection, recording and replay all use the same camera.
    for(const height of [177,178,178,178,177]) {
      const renderer={...fake,getDrawingBufferSize:o=>o.set(384,height)};
      reflected=undefined;
      water.onBeforeRender(renderer,room,phone,water.geometry,water.material,water.parent);
      assert(reflected);
      const result=compare(reflected);
      assert(result.n>0 && result.old>result.now,'compact water crop did not exclude any lower cards');
      assert(result.draws<=result.oldDraws+1,'more than one new upper-crown draw');
      if(seen.has(height))assert.deepEqual(result,seen.get(height),'stale reflected draw range');
      else console.log('single-detail reflected crowns',height,result);
      seen.set(height,result);
    }
    assert(oracle.counts.cutByPlane>0 && !oracle.counts.cutByGround && !oracle.counts.whole);
    console.log('single-detail range proof',oracle.counts);
    assert.deepEqual(compare(phone),primary,'reflected ranges leaked into the primary camera');
    const saved=phone.quaternion.clone(),up=new THREE.Vector3(0,1,0);
    const renderer={...fake,getDrawingBufferSize:o=>o.set(384,177)};
    for(let i=0;i<8;i++) {
      phone.rotateOnWorldAxis(up,.01);
      phone.updateMatrixWorld(true);
      scheduler.beginFrame(phone);
      trees.update(0,scheduler,false);
      reflected=undefined;
      water.onBeforeRender(renderer,room,phone,water.geometry,water.material,water.parent);
      assert(reflected);
      compare(reflected);
    }
    phone.quaternion.copy(saved);
    phone.updateMatrixWorld(true);
    scheduler.beginFrame(phone);
    trees.update(0,scheduler,false);
    assert.deepEqual(compare(phone),primary);
    assert(bytes.now>0 && bytes.now<bytes.old,'whole pages retransmitted after camera changes');
    console.log('matrix and tint update bytes',bytes);
    assert.equal(room.children.length,2);
  } finally {
    colour.dispose();reference.dispose();
    for(const [tile,[geometry,index,count,matrices]] of sources) {
      assert(tile.geometry===geometry && geometry.index===index && geometry.drawRange.start===0);
      assert(tile.count===count && tile.instanceMatrix===matrices);
    }
    actor.dispose();trees.dispose();island.dispose();
  }
}

for(const [name,...v] of basis) {
  console.log(name);
  look(...v);
  checkRecovery();
  verify(eye);
  if(name==='bridge')verify(reflected);
  shadows(name==='bridge'?reflected:eye,24,name==='bridge'?'rain':'clear');
  shadows(eye,84,name==='bridge'?'rain':'clear');
  benchmark(eye,v);
  if(name==='bridge')benchmark(reflected,v);
}
assert.ok(rays>0&&lost>0&&shadowTests>0);
console.log({rays,shadowTests});
checkStationary();
if (prior&&process.argv[4])await compareRoutes();
console.log(proof.counts);
draws.dispose();
nested.dispose();
grove.dispose();
terrainModel.dispose();
await checkCompactMirror();
