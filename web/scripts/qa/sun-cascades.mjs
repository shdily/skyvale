// CPU-only. Run from web with node --single-threaded scripts/qa/sun-cascades.mjs
// Optionally append ../.cache/release/routesK2.json 5 to replay the observed
// camp weather blend. The last argument is the first interpolation frame.
// Three's actual shadow-map driver runs against a recording state object.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';
import { WebGLShadowMap } from 'three/src/renderers/webgl/WebGLShadowMap.js';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(context.parentURL?.startsWith(src.href) && id.startsWith('.'))) return next(id, context);
    const file = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!file.search && existsSync(new URL(file.href + '.ts'))) file.pathname += '.ts';
    return { url: file.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (url.endsWith('?url')) return {format:'module',source:'export default '+JSON.stringify(url),shortCircuit:true};
    if (!url.startsWith(src.href) && !url.endsWith('.json')) return next(url, context);
    const text = readFileSync(new URL(url), 'utf8');
    const source = url.endsWith('.json') ? 'export default ' + text :
      stripTypeScriptTypes(text, { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});

const {SciFiLightingRig}=await import('@/world/render/scifiEnvironment');
const {SunCascades}=await import('@/world/render/sunCascades');
const {RegionalSky}=await import('@/world/render/regionalSky');
const {lerpLook,lookDistance}=await import('@/world/render/look');
const {HARBOR_MEADOW, ADVENTURE_CAMPS}=await import('@/world/render/adventureLocations');
const {MarketTown}=await import('@/world/render/MarketTown');
const {MARKET}=await import('@/world/render/marketLayout');
const {StreetCrowd}=await import('@/world/render/streetCrowd');
const {StreetFigure}=await import('@/world/render/streetFigures');
const {merchants}=await import('@/world/render/citizens');

const {Settlements}=await import('@/world/render/Settlements');
const {prepareResidents}=await import('@/world/nodes/art/residentMesh');
const {batchStones}=await import('@/world/render/staticBatches');
const {prepareHandheldShadow}=await import('@/world/render/painterly/handheld');
const {groveTiles}=await import('@/world/render/groveTiles');
const {createCrownDepthMaterial,spruceCrown}=await import('@/world/render/painterly/crowns');
const {setPassWindow,resetPassWindow,shadowPatches}=await import('@/world/render/passClip');

function fixture(look,compact=false,mask=false) {
  const size=compact?2048:4096;
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(49,16/9,.5,1500);
  const rig=new SciFiLightingRig(look,size), {sun}=rig;
  if(compact)prepareHandheldShadow(sun);
  const far=sun.shadow;
  const before=[far.getViewport,far.getViewportCount,far.updateMatrices];
  const cascades=new SunCascades(sun,rig.group,compact), near=cascades.near.shadow;
  scene.add(rig.group);
  let target=null, clip=null, clipped=false, pass;
  const wide=[],close=[],commands=[];
  let depthClear=1;
  const renderer={
    extensions:{},
    coordinateSystem:THREE.WebGLCoordinateSystem,
    capabilities:{reverseDepthBuffer:false,logarithmicDepthBuffer:false},
    state:{
      buffers:{color:{setClear(){},setMask(){}},depth:{setTest(){},setMask(){},
        setClear(value){depthClear=value;},getReversed:mask?()=>false:undefined}},
      setBlending(){},
      setScissorTest(on){clipped=on;},
      scissor(rect){
        clip=rect;
        pass=(target===far.map ? wide : close).find(p=>p.rect.equals(rect));
      },
      viewport(v){assert.deepEqual(v.toArray(),[0,0,target.width,target.height]);},
    },
    getRenderTarget:()=>target, getActiveCubeFace:()=>0, getActiveMipmapLevel:()=>0,
    setRenderTarget(map){
      target=map;
      clipped=!!map?.scissorTest;
      clip=map?.scissor;
    },
    clear(color=true,depth=true){
      const rect=clipped ? clip.clone() : new THREE.Vector4(0,0,target.width,target.height);
      assert.ok(rect.toArray().every(Number.isInteger) && rect.z>0 && rect.w>0);
      const passes=target===far.map ? wide : close;
      assert.ok(!passes.some(p=>p.draws.size),'a late clear would erase a shared footprint');
      assert.ok(depth);
      if(target===far.map) {
        assert.ok(!commands.some(c=>c.object),'cannot clear after a masked draw');
        commands.push({rect,color,depth:depthClear});
      }
      if(!color)return;
      pass={rect,draws:new Set()};
      passes.push(pass);
    },
    renderBufferDirect(c,s,g,m,object){
      assert.equal(target===far.map,c===far.camera);
      assert.equal(depthClear,1);
      if(target===far.map) {
        const rect=clipped?clip.clone():new THREE.Vector4(0,0,target.width,target.height);
        commands.push({rect,object,parts:object._multiDrawCount});
        if(shadowPatches(c))return;
      }
      if(clipped)assert.ok(pass.rect.equals(clip));
      pass.draws.add(object);
    },
  };
  const shadowMap=renderer.shadowMap=new WebGLShadowMap(renderer,{update:o=>o.geometry},{maxTextureSize:size});
  Object.assign(shadowMap,{enabled:true,autoUpdate:false,needsUpdate:true});
  function draw(){
    wide.length=close.length=commands.length=0;
    camera.updateMatrixWorld(true);
    scene.updateMatrixWorld(true);
    cascades.begin(renderer,camera);
    scene.traverseVisible(o=>{if(o.isMesh)cascades.collect(o,camera);});
    cascades.finish(renderer);
    shadowMap.render([sun,cascades.near],scene,camera);
    assert.equal(target,null);
    return [wide.length,close.length];
  }
  function release(){
    cascades.dispose();
    assert.deepEqual([far.getViewport,far.getViewportCount,far.updateMatrices],before);
    assert.ok(!far.map.scissorTest);
    sun.dispose();
  }
  return {scene,camera,rig,sun,far,near,cascades,renderer,draw,release,wide,close,commands};
}

// Bounds of every projected vertex, including skinned vertices and authored
// tilted geometry. The viewport must stay fixed even for a one-pixel change.
function footprint(mesh,far) {
  const p=new THREE.Vector3(), box=new THREE.Box2(), q=new THREE.Vector2();
  for(let i=0;i<mesh.geometry.attributes.position.count;i++){
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld).applyMatrix4(far.matrix);
    if (p.x>=0 && p.x<1 && p.y>=0 && p.y<1 && p.z>=0 && p.z<=1) {
      box.expandByPoint(q.set(p.x*far.map.width,p.y*far.map.height));
    }
  }
  assert.ok(!box.isEmpty());
  return box;
}
function covered(passes,box) {
  assert.ok(passes.some(({rect:r})=>r.x<=box.min.x && r.x+r.z>box.max.x &&
    r.y<=box.min.y && r.y+r.w>box.max.y),'missing old or new projected depth');
}
function fraction(passes,map) {
  return passes.reduce((n,{rect:r})=>n+r.z*r.w,0)/(map.width*map.height);
}

await prepareResidents();
{
  const h=fixture(new RegionalSky('day').look('light','start'));
  const {scene,camera,rig,far,near,renderer,draw,wide}=h;
  const feet=new THREE.Vector3(MARKET.x-41,MARKET.y,MARKET.z);
  camera.position.copy(feet).y+=4;
  camera.lookAt(MARKET.x,MARKET.y+3,MARKET.z);
  rig.updateShadowFocus(camera);
  assert.deepEqual(draw(),[1,1]);
  assert.deepEqual(draw(),[0,0]);

  // Attach an actual offstage district piece after the shadow map is clean.
  const district=new MarketTown(false,true);
  district.assembly.next();
  district.assembly.next();
  const gate=district.group.children.find(o=>o.castShadow);
  scene.add(district.group);
  assert.deepEqual(draw(),[1,0]);
  assert.ok(wide[0].draws.has(gate) && !near.getFrustum().intersectsObject(gate));
  const entrance=footprint(gate,far);
  covered(wide,entrance);
  const gateArea=fraction(wide,far.map);
  assert.ok(gateArea<.1);
  assert.deepEqual(draw(),[0,0]);
  district.group.removeFromParent();
  assert.deepEqual(draw(),[1,0]);
  covered(wide,entrance);
  assert.equal(wide[0].draws.size,0);

  const towns=new Settlements(false), crowd=new StreetCrowd(merchants);
  const actor=crowd.people[13];
  assert.equal(actor.person.trade,'porter');
  towns.prewarmCostume();
  const figure=new StreetFigure(towns.localShapes[0],towns.localPaint);
  figure.castShadow=true;
  figure.scale.setScalar(.93+.023*(13*3%7));
  scene.add(figure);
  function place(){
    figure.position.set(actor.x,actor.y,actor.z);
    figure.rotation.y=actor.yaw;
    figure.perform(actor,crowd.time,false);
  }
  place();
  assert.deepEqual(draw(),[1,0]);
  assert.ok(wide[0].draws.has(figure) && !near.getFrustum().intersectsObject(figure));
  renderer.shadowMap.needsUpdate=true;
  assert.deepEqual(draw(),[1,1]);
  assert.equal(fraction(wide,far.map),1);
  const origin=figure.position.clone();
  const start=origin.clone().applyMatrix4(far.matrix);
  let old=footprint(figure,far), peak=0;
  for(let i=0;i<60;i++) {
    crowd.update(feet,1/60,false);
    place();
    assert.deepEqual(draw(),[1,0]);
    assert.ok(wide[0].draws.has(figure));
    covered(wide,old);
    old=footprint(figure,far);
    covered(wide,old);
    peak=Math.max(peak,fraction(wide,far.map));
  }
  const end=figure.position.clone().applyMatrix4(far.matrix);
  const shift=Math.hypot(end.x-start.x,end.y-start.y)*far.map.width;
  assert.ok(peak<.01 && shift>20);
  figure.visible=false;
  assert.deepEqual(draw(),[1,0]);
  covered(wide,old);
  assert.equal(wide[0].draws.size,0);
  assert.deepEqual(draw(),[0,0]);
  console.log('market',{gateVertices:gate.geometry.attributes.position.count,gateArea,
    actorVertices:figure.geometry.attributes.position.count,meters:origin.distanceTo(figure.position),
    shift,frames:60,peak});
  figure.skeleton.dispose();
  crowd.dispose();
  towns.dispose();
  district.dispose();
  h.release();
}

for (const compact of [false,true]) {
  const h=fixture(new RegionalSky('day').look('light','start'),compact);
  const {scene,camera,far,renderer,draw,wide,close}=h;
  assert.deepEqual(draw(),[1,1]);
  const matrix=far.matrix.clone(), inverse=matrix.clone().invert();
  const shape=new THREE.BoxGeometry(1,2,1), paint=new THREE.MeshLambertMaterial();
  const block=(x,y,z=.5)=>{
    const m=new THREE.Mesh(shape,paint);
    m.castShadow=true;
    m.position.set(x,y,z).applyMatrix4(inverse);
    scene.add(m);
    return m;
  };
  const edge=[block(.11,.1),block(.85,.89),block(.09,.84)];
  const behind=block(.11,.1,.62), middle=block(.5,.5);
  draw();
  assert.deepEqual(draw(),[0,0]);
  const old=edge.map(o=>footprint(o,far));
  for(const o of edge)o.position.x+=.29;
  assert.deepEqual(draw(),[3,0]);
  assert.deepEqual(far.matrix.elements,matrix.elements);
  const scattered=fraction(wide,far.map);
  assert.ok(scattered<.01);
  for(const [i,o] of edge.entries()){
    assert.equal(wide.filter(p=>p.draws.has(o)).length,1);
    covered(wide,old[i]);
    covered(wide,footprint(o,far));
  }
  assert.ok(wide.some(p=>p.draws.has(behind)) && !wide.some(p=>p.draws.has(middle)));
  assert.deepEqual(draw(),[0,0]);

  // Two nearby diagonal patches overlap. Each caster fits in a single
  // window, while the larger static surface behind them must fill both.
  const wall=block(.686,.746,.62);
  wall.scale.setScalar(3);
  draw();
  const pair=[block(.68,.74),block(.692,.752)];
  assert.deepEqual(draw(),[2,0]);
  const [a,b]=wide.map(p=>p.rect);
  assert.ok(a.x+a.z>b.x && a.y+a.w>b.y);
  for(const o of pair) {
    const hits=wide.filter(p=>p.draws.has(o));
    assert.equal(hits.length,1);
    covered(hits,footprint(o,far));
  }
  assert.ok(wide.every(p=>p.draws.has(wall)));
  assert.deepEqual(draw(),[0,0]);

  // Less than one shadow pixel still changes coverage and cannot be rounded away.
  const center=footprint(middle,far);
  middle.position.x+=.002;
  assert.deepEqual(draw(),[1,1]);
  covered(wide,center);
  covered(wide,footprint(middle,far));
  assert.ok(fraction(wide,far.map)<.001 && fraction(close,h.near.map)<.01);
  camera.rotation.y=.68;
  assert.deepEqual(draw(),[0,0]);
  camera.position.x+=5;
  assert.deepEqual(draw(),[0,1]);
  assert.deepEqual(draw(),[0,0]);
  for (const invalidate of [
    ()=>{far.needsUpdate=true;},
    ()=>{renderer.shadowMap.needsUpdate=true;},
    ()=>{renderer.extensions={};},
    ()=>{h.sun.position.x+=.06;},
  ]){
    invalidate();
    assert.deepEqual(draw(),[1,1]);
    assert.equal(fraction(wide,far.map),1);
    assert.ok(!far.map.scissorTest && !h.near.map.scissorTest);
    assert.deepEqual(draw(),[0,0]);
  }
  edge[0].visible=false;
  assert.deepEqual(draw(),[1,0]);
  assert.ok(wide[0].draws.has(behind));
  assert.deepEqual(draw(),[0,0]);
  h.sun.castShadow=false;
  assert.deepEqual(draw(),[0,0]);
  h.sun.castShadow=true;
  assert.deepEqual(draw(),[1,1]);
  console.log('split',{compact,scattered,size:far.map.width});
  shape.dispose();
  paint.dispose();
  h.release();
}

// Compare every sample with a complete LessEqual shadow pass. Distinct
// packed values can tie in a 16-bit depth buffer. A long surface submitted
// over an unchanged centre must not replace a later coplanar occluder.
for (const compact of [false,true]) {
  const h=fixture(new RegionalSky('day').look('light','start'),compact,true);
  const {scene,renderer,far,draw,commands}=h;
  draw();
  const width=far.map.width, inverse=far.matrix.clone().invert(), size=96;
  const g=new THREE.PlaneGeometry(), m=new THREE.MeshLambertMaterial({side:THREE.DoubleSide});
  g.computeBoundingBox();
  const objects=[];
  function plate(x,y,z,w,h) {
    const object=new THREE.Mesh(g,m);
    object.castShadow=true;
    object.matrixAutoUpdate=false;
    scene.add(object);
    objects.push(object);
    object.place=(u,v)=>{
      object.matrix.copy(inverse).multiply(new THREE.Matrix4().makeTranslation(u,v,z))
        .scale(new THREE.Vector3(w,h,.001));
      object.matrixWorldNeedsUpdate=true;
      object.region=[u-w*.5,v-h*.5,u+w*.5,v+h*.5,z];
    };
    object.place(x,y);
    return object;
  }
  const wall=plate(.5,.5,.66,.94,.21);
  const coin=plate(.5,.5,.660005,.075,.13);
  const left=plate(.12,.5,.3,.074,.11), right=plate(.87,.5,.36,.09,.13);
  assert.equal(far.map.texture.format,compact?THREE.RGFormat:THREE.RGBAFormat);
  if(compact)assert.equal(far.map.depthTexture.type,THREE.UnsignedShortType);
  const colour=new Uint32Array(size*size), depth=new Uint16Array(size*size);
  const reference=colour.slice(), z=depth.slice();
  const all=new THREE.Vector4(0,0,width,width);
  // r170 emits the most significant bytes first. RG8 keeps only the first
  // two, independently of the depth buffer's rounding convention.
  function packedDepth(value) {
    const raw=Math.fround(value)*16777216;
    if (raw>=16777216) return compact ? 65535 : 0xffffffff;
    const high=Math.floor(raw);
    return compact ? high>>>8 : high*256+Math.round((raw-high)*255);
  }
  assert.equal(Math.round(wall.region[4]*65535),Math.round(coin.region[4]*65535));
  assert.notEqual(packedDepth(wall.region[4]),packedDepth(coin.region[4]));
  function paint(target,buffer,{rect:r,color,depth=1,object}) {
    const [x,y,u,v,d]=object?.region??[0,0,1,1,depth];
    const code=Math.round(Math.fround(d)*65535), packed=packedDepth(d);
    for(let j=0;j<size;j++){
      const b=(j+.5)/size;
      if(b<y || b>=v || b*width<r.y || b*width>=r.y+r.w)continue;
      for(let i=0;i<size;i++) {
        const a=(i+.5)/size;
        if(a<x || a>=u || a*width<r.x || a*width>=r.x+r.z)continue;
        const key=i+j*size;
        if(object && code>buffer[key]) continue;
        buffer[key]=code;
        if(object || color)target[key]=packed;
      }
    }
  }
  function verify() {
    draw();
    paint(reference,z,{rect:all,color:true});
    for(const object of objects)if(object.visible && object.castShadow)paint(reference,z,{object,rect:all});
    for(const command of commands)paint(colour,depth,command);
    const mismatch=colour.findIndex((v,i)=>v!==reference[i]);
    assert.equal(mismatch,-1,'stale packed shadow at pixel '+mismatch);
  }
  renderer.shadowMap.needsUpdate=true;
  verify();
  let shared=0;
  for(let i=0;i<48;i++){
    left.place(.19+Math.sin(i*.25)*.064,.48);
    right.place(.81+Math.sin(i*.33)*.081,.52);
    left.visible=i%7!==4;
    right.castShadow=i%8!==6;
    verify();
    if(!shadowPatches(far.camera))continue;
    shared++;
    assert.equal(commands.filter(c=>c.object===wall).length,1);
    assert.ok(!commands.some(c=>c.object===coin));
    assert.ok(commands.some(c=>!c.object&&!c.color&&c.depth===0));
  }
  assert.ok(shared>30);
  for(const property of ['reverseDepthBuffer','logarithmicDepthBuffer']){
    renderer.capabilities[property]=true;
    left.visible=right.castShadow=true;
    left.place(.16,.51);
    right.place(.81,.49);
    verify();
    assert.ok(!shadowPatches(far.camera));
    assert.ok(!commands.some(c=>c.depth===0));
    renderer.capabilities[property]=false;
    left.place(.18,.52);
    right.place(.82,.53);
    verify();
  }
  // A static caster can touch the near clip. Depth zero cannot reject it.
  plate(.5,.5,0,.8,.04);
  left.place(.17,.51);
  right.place(.78,.49);
  verify();
  assert.ok(!shadowPatches(far.camera));
  assert.ok(!commands.some(c=>c.depth===0));
  console.log('packed PCF',{compact,shared,samples:size*size*48});
  g.dispose();m.dispose();h.release();
}

// A wind-swept instance page straddles a quiet street. A translated
// BatchedMesh must cull its centre part even though its root spans both
// outer patches. The same objects still draw in the mirror and main pass.
{
  const h=fixture(new RegionalSky('day').look('light','start'),false,true);
  const {scene,renderer,far,draw,commands}=h;
  draw();
  const inverse=far.matrix.clone().invert();
  const position=(x,z=.67)=>new THREE.Vector3(x,.5,z).applyMatrix4(inverse);
  const offset=new THREE.Vector3(17,2,-25);
  // The two out-of-map rocks force the batch sphere across the near plane.
  // Treating that sphere as a solid object would disable every masked pass.
  const stones=[.2,.5,.8,-2,3].map(x=>{
    const p=position(x).sub(offset);
    return new THREE.BoxGeometry(1,1,1).translate(p.x,p.y,p.z);
  });
  const paint=new THREE.MeshLambertMaterial(), batch=batchStones(stones,paint);
  batch.position.copy(offset);
  batch.castShadow=true;
  scene.add(batch);
  const box=new THREE.BoxGeometry(1,1,1), simple=new THREE.MeshBasicMaterial();
  function ordinary(x) {
    const mesh=new THREE.Mesh(box,simple);
    mesh.position.copy(position(x,.59));
    mesh.castShadow=true;
    scene.add(mesh);
    return mesh;
  }
  const edge=ordinary(.2), middle=ordinary(.5);

  const card=new THREE.BufferGeometry();
  card.setAttribute('position',new THREE.BufferAttribute(new Float32Array(12),3));
  card.setAttribute('dabSize',new THREE.BufferAttribute(new Float32Array(8).fill(1.75),2));
  card.setAttribute('brush',new THREE.BufferAttribute(new Float32Array(16).fill(.7),4));
  card.setIndex([0,1,2,0,2,3]);
  const trees=new THREE.InstancedMesh(card,paint,2);
  trees.customDepthMaterial=createCrownDepthMaterial();
  trees.castShadow=true;
  trees.setMatrixAt(0,new THREE.Matrix4().setPosition(position(.2,.35)));
  trees.setMatrixAt(1,new THREE.Matrix4().setPosition(position(.8,.35)));
  assert.equal(groveTiles(trees,Infinity).tiles[0],trees);
  scene.add(trees);
  renderer.shadowMap.needsUpdate=true;
  draw();
  const drawn=o=>commands.filter(c=>c.object===o);
  assert.equal(drawn(batch)[0].parts,3);
  draw();
  assert.equal(shadowPatches(far.camera)?.length,2);
  assert.equal(drawn(trees).length,1);
  assert.equal(drawn(batch).length,1);
  assert.equal(drawn(batch)[0].parts,2);
  assert.equal(drawn(edge).length,1);
  assert.equal(drawn(middle).length,0);

  const mirror=new THREE.PerspectiveCamera(70,1,.1,500);
  mirror.position.copy(far.camera.position);
  mirror.quaternion.copy(far.camera.quaternion);
  mirror.updateMatrixWorld(true);
  function parts(camera) {
    batch.onBeforeRender(renderer,scene,camera,batch.geometry,paint,null);
    return batch._multiDrawCount;
  }
  assert.equal(parts(mirror),3);
  setPassWindow(mirror,new THREE.Vector4(465,0,70,1000),1000,1000);
  assert.equal(parts(mirror),1);
  resetPassWindow(mirror);
  assert.equal(parts(mirror),3);
  assert.equal(parts(far.camera),2);

  // A real near-plane crossing in a single part must disable the floor,
  // even if it only occurs inside a protected hole in the envelope.
  batch.position.add(position(.5,0).sub(position(.5)));
  draw();draw();
  assert.ok(!shadowPatches(far.camera));
  assert.ok(!commands.some(c=>c.depth===0));
  batch.position.copy(offset);
  draw();draw();
  assert.equal(drawn(batch)[0].parts,2);

  // On drivers without a supported depth state, retain the ordinary
  // scissor path. Removing a grove then clears its old footprint.
  renderer.capabilities.reverseDepthBuffer=true;
  draw();
  assert.ok(!shadowPatches(far.camera));
  assert.equal(drawn(batch)[0].parts,3);
  renderer.capabilities.reverseDepthBuffer=false;
  trees.visible=false;
  draw();
  draw();
  assert.equal(commands.length,0);
  middle.position.x+=.05;
  draw();
  assert.ok(!shadowPatches(far.camera));
  assert.equal(drawn(batch)[0].parts,1);
  assert.equal(parts(mirror),3);
  console.log('batched shadow, mask holes, mirror and single window OK');
  trees.customDepthMaterial.dispose();
  trees.dispose();card.dispose();
  batch.dispose();simple.dispose();box.dispose();paint.dispose();
  for(const stone of stones)stone.dispose();
  h.release();
}

// Fill every window, replace different pairs, then shrink the budget. All
// actor footprints must survive insertion, motion, camera reset and removal.
{
  const h=fixture(new RegionalSky('day').look('light','start'),false,true);
  const {scene,far,draw,wide}=h;
  const g=new THREE.BoxGeometry(1.7,1.21,.85),m=new THREE.MeshBasicMaterial();
  g.computeBoundingBox();
  draw();
  const inverse=far.matrix.clone().invert();
  const actors=Array.from({length:34},(_,i)=>{
    const o=new THREE.Mesh(g,m);
    o.castShadow=true;
    o.rotation.set(i*.12,i*.31,i*.46);
    scene.add(o);
    return o;
  });
  let old=[];
  for(let frame=0;frame<12;frame++) {
    h.renderer.capabilities.reverseDepthBuffer=frame%3===1;
    actors.forEach((o,i)=>{
      const n=i+frame*5;
      o.visible=frame===0 || n%7!==0;
      o.position.set(.06+.88*(n*719%997)/997,.05+.9*(n*509%977)/977,.47).applyMatrix4(inverse);
    });
    draw();
    const current=actors.filter(o=>o.visible).map(o=>footprint(o,far));
    for(const box of [...old,...current])covered(wide,box);
    const budget=h.renderer.capabilities.reverseDepthBuffer?3:10;
    assert.ok(wide.length<=budget && wide.length>=2);
    if(frame===0)assert.equal(wide.length,budget);
    old=current;
  }
  actors.forEach(o=>o.removeFromParent());
  draw();
  for(const box of old)covered(wide,box);
  draw();
  assert.equal(wide.length,0);
  g.dispose();m.dispose();h.release();
  console.log('dense disjoint footprints and budget transitions OK');
}

// Render a real, wind-driven canopy at three arbitrary sun angles. The
// shadow shader rotates each card in the light's image plane *after*
// instance scaling. Test the complete corner circle and both gust extrema,
// including an LOD change and removal just after a full refresh.
{
  const h=fixture(new RegionalSky('day').look('light','start'),false,true);
  const {scene,sun,far,draw,wide}=h;
  const lods=[spruceCrown(false,false),spruceCrown(false,true)];
  const material=new THREE.MeshLambertMaterial();
  const page=new THREE.InstancedMesh(lods[0],material,3);
  page.customDepthMaterial=createCrownDepthMaterial();
  page.castShadow=true;
  for(let i=0;i<page.count;++i) {
    const pose=new THREE.Matrix4().compose(
      new THREE.Vector3((i-1)*30,0,i*4-4),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(.12*i,-.37+i,.1-i*.16)),
      new THREE.Vector3(.61+i*.22,1.08+i*.31,.73+i*.13));
    page.setMatrixAt(i,pose);
  }
  assert.equal(groveTiles(page,Infinity,lods[1]).tiles[0],page);
  scene.add(page);
  let cards=0;
  function cover(geometry) {
    const {position,dabSize,brush}=geometry.attributes;
    const p=new THREE.Vector3(), pose=new THREE.Matrix4(), e=far.matrix.elements;
    const pixel=far.map.width;
    const pad=(axis,radius,sway)=>Math.hypot(e[axis],e[axis+4],e[axis+8])*radius+
      (.66*(Math.abs(e[axis])+Math.abs(e[axis+8]))+.06*Math.abs(e[axis+4]))*sway;
    for(let i=0;i<page.count;i++) {
      page.getMatrixAt(i,pose);
      const scale=new THREE.Vector3().setFromMatrixScale(pose);
      const box=new THREE.Box2(), edge=new THREE.Vector2();
      for(let j=0;j<position.count;j+=4) {
        p.fromBufferAttribute(position,j).applyMatrix4(pose).applyMatrix4(far.matrix);
        const radius=Math.hypot(scale.x*dabSize.getX(j),scale.y*dabSize.getY(j));
        const sway=Math.abs(brush.getW(j));
        const u=pad(0,radius,sway),v=pad(1,radius,sway);
        box.expandByPoint(edge.set((p.x-u)*pixel,(p.y-v)*pixel));
        box.expandByPoint(edge.set((p.x+u)*pixel,(p.y+v)*pixel));
        cards++;
      }
      covered(wide,box);
    }
  }
  for(const xyz of [[.46,.81,.26],[-.22,.49,-.72],[.78,.16,-.02]]) {
    sun.target.position.set(0,0,0);
    sun.position.set(...xyz).setLength(160);
    page.geometry=lods[0];page.visible=true;
    draw();draw();cover(lods[0]);
    page.geometry=lods[1];
    draw();cover(lods[0]);cover(lods[1]);
    draw();cover(lods[1]);
    h.renderer.shadowMap.needsUpdate=true;
    draw();
    page.visible=false;
    draw();cover(lods[1]);
    draw();assert.equal(wide.length,0);
  }
  console.log('wind, projected card sweeps and LOD removal',{cards});
  page.customDepthMaterial.dispose();
  page.dispose();material.dispose();lods.forEach(g=>g.dispose());
  h.release();
}

// The player stays still after travel, while the regional sun is still turning.
// Keep the original normalized interpolation and exact last key from WorldPage.
{
  const file=process.argv[2], onset=Number(process.argv[3]??(file?5:15));
  const rows=file ? JSON.parse(readFileSync(file,'utf8')).data.rows.filter(
    r=>r.phase==='camp:entry'||r.phase==='camp') : Array.from({length:190},()=>({rafGapMs:1000/60}));
  assert.ok(onset>0 && rows.length>onset);
  const sky=new RegionalSky('day');
  sky.move(HARBOR_MEADOW.x,HARBOR_MEADOW.z);
  const from=sky.look('light','start'), weight=sky.current.weight;
  const camp=ADVENTURE_CAMPS['sector-start'];
  sky.move(camp.x+1.65,camp.z+camp.arrivalOffsetZ);
  const to=sky.look('light','start');
  const degrees=from.sunDir.angleTo(to.sunDir)*180/Math.PI;
  const h=fixture(from), updated=[];
  h.camera.position.set(camp.x,8,camp.z);
  h.rig.updateShadowFocus(h.camera);
  let turning=0;
  for(const [i,row] of rows.entries()) {
    let changed=false;
    if(i>=onset && lookDistance(from,to)>.008) {
      lerpLook(from,to,Math.min(.05,row.rafGapMs/1000)*1.65);
      if(lookDistance(from,to)<=.008)lerpLook(from,to,1);
      changed=h.rig.directionChanged(from.sunDir);
      if(changed){h.renderer.shadowMap.needsUpdate=true;turning++;}
      h.rig.applyLook(from);
    }
    const [n]=h.draw();
    assert.equal(n,Number(i===0||changed));
    if(n){
      assert.equal(fraction(h.wide,h.far.map),1);
      updated.push(i);
    }
  }
  assert.ok(turning>0 && updated.at(-1)<rows.length-1);
  if(file){
    const observed=rows.flatMap((r,i)=>r.segments.some(s=>s.tag==='shadow.far' && s.calls>0) ? [i] : []);
    assert.deepEqual(updated,observed,'recorded far shadow draws differ from the lighting requests');
  }
  console.log('camp',{weight,degrees,onset,frames:rows.length,turning,full:updated.length,last:updated.at(-1)});
  h.release();
}
console.log('PASS cascade coverage, camera, selective clearing, forced refresh, recovery and sunlight');
