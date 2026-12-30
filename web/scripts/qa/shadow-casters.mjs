// From web/ run node --single-threaded scripts/qa/shadow-casters.mjs
// r170's real shadow driver runs against a recording renderer. No GL context.
import assert from 'node:assert/strict';
import * as T from 'three';
import {WebGLShadowMap} from 'three/src/renderers/webgl/WebGLShadowMap.js';
import {ShadowCasters} from '../../src/world/render/shadowCasters.ts';

assert.equal(T.REVISION,'170');

const scene=new T.Scene(),foreign=new T.Scene();
const camera=new T.PerspectiveCamera(49,2,.5,1500);
camera.name='view';
const shape=new T.BoxGeometry(.8,.9,.7);
const paint=new T.MeshLambertMaterial(),hidden=paint.clone(),back=paint.clone();
hidden.visible=false;
back.side=T.BackSide;
back.alphaTest=.45;
const node=(parent,name,object,casts=false)=>{
  object.name=name;
  object.castShadow=casts;
  parent.add(object);
  return object;
};
const group=(parent,name,casts)=>node(parent,name,new T.Group(),casts);
const mesh=(parent,name,casts=true,material=paint)=>node(parent,name,new T.Mesh(shape,material),casts);
const scenery=group(scene,'scenery');
for(let i=0;i<32;i++){
  const row=group(scenery,'row'+i);
  for(let j=0;j<6;j++)mesh(row,'leaf'+i+'-'+j,false);
}
const off=group(scene,'off');
off.visible=false;
mesh(off,'hidden-parent-caster');
const receiver=mesh(scene,'receiver',false);
receiver.receiveShadow=true;
const branch=group(scene,'moved');
branch.layers.set(7);
const layered=mesh(branch,'visible-grandchild');
layered.position.x=-1;
const masked=mesh(branch,'masked-caster');
masked.layers.set(7);
mesh(masked,'masked-child');
const child=mesh(mesh(branch,'parent'),'child');
child.position.y=.9;
const family=group(branch,'caster-group',true);
mesh(family,'in-group');
mesh(family,'off-child').visible=false;
const multi=mesh(scene,'groups',true,[paint,hidden,back,undefined,paint,back]);
multi.customDepthMaterial=new T.MeshDepthMaterial();
multi.customDepthMaterial.name='custom';
const invisiblePaint=mesh(scene,'no-pigment',true,hidden);
mesh(invisiblePaint,'pigment-child');
const outside=mesh(scene,'outside');
outside.position.x=1200;
mesh(outside,'outside-child').position.x=-1200;
const permanent=mesh(scene,'no-cull');
permanent.position.x=-1200;
permanent.frustumCulled=false;
const trail=new T.BufferGeometry().setFromPoints([new T.Vector3(-.1,0,0),new T.Vector3(.1,0,0)]);
node(scene,'stroke',new T.Line(trail,new T.LineBasicMaterial()),true);
node(scene,'seeds',new T.Points(trail,new T.PointsMaterial()),true);
const instances=node(scene,'instances',new T.InstancedMesh(shape,paint,2),true);
instances.setMatrixAt(0,new T.Matrix4().makeTranslation(1,0,0));
instances.setMatrixAt(1,new T.Matrix4().makeTranslation(-2,0,0));
const lod=node(scene,'lod',new T.LOD());
const close=mesh(lod,'lod-close'),distant=mesh(lod,'lod-distant');
lod.addLevel(close,0);lod.addLevel(distant,10);
const guest=mesh(foreign,'guest');
mesh(guest,'guest-child');
const far=node(scene,'far',new T.DirectionalLight(),true);
const near=node(scene,'near',new T.DirectionalLight(),true);
const point=node(scene,'point',new T.PointLight(0xffffff,1,38),true);
const lamps=[far,near,point];
far.position.set(6,12,5);near.position.set(-4,8,2);point.position.set(.5,2.3,.75);
for(const light of lamps){
  light.shadow.mapSize.set(128,128);
  light.shadow.camera.name=light.name+'-shadow';
  // r170 tests the view camera's layers, not the shadow camera's.
  light.shadow.camera.layers.set(9);
}
near.shadow.camera.left=near.shadow.camera.bottom=-2;
near.shadow.camera.right=near.shadow.camera.top=2;
let windows=1;
far.shadow.getViewportCount=()=>windows;
far.shadow.getViewport=i=>new T.Vector4(i/windows,0,1/windows,1);

// Snapshot both array identity and order. The staging root may borrow
// objects, but real parents, transforms and render hooks must remain intact.
let visits=0,mutations=0,events=[],draws=[],calls=[],snapshot=[];
let target=null,viewport=null,nested=false,reenter=false,throwOn='',reference=false;
const error=new Error('expected shadow callback failure');
for(const root of [scene,foreign])root.traverse(o=>{
  const test=o.layers.test;
  o.layers.test=function(layer){visits++;return test.call(this,layer);};
  for(const event of ['added','removed','childadded','childremoved'])
    o.addEventListener(event,()=>mutations++);
  if(!(o.isMesh||o.isLine||o.isPoints))return;
  for(const hook of ['onBeforeShadow','onAfterShadow'])o[hook]=(r,obj,view,sun,g,m,part)=>{
    assert.equal(r,renderer);assert.equal(obj,o);assert.equal(view,camera);assert.equal(g,o.geometry);
    events.push([hook,o.name,sun.name,m.type,m.name,part?.materialIndex]);
    if(o.name===throwOn)throw error;
  };
});
function remember(root){
  root.traverse(o=>snapshot.push({o,parent:o.parent,children:o.children,list:o.children.slice(),
    visible:o.visible,layer:o.layers.mask,cast:o.castShadow,matrix:o.matrixWorld.toArray()}));
}
function intact(){
  assert.equal(mutations,0,'the live graph was reparented');
  for(const {o,parent,children,list,visible,layer,cast,matrix} of snapshot){
    assert.equal(o.parent,parent,o.name+' changed parent');
    assert.equal(o.children,children,o.name+' swapped children array');
    assert.equal(children.length,list.length);
    for(let i=0;i<list.length;i++)assert.equal(children[i],list[i],o.name+' changed sibling order');
    assert.equal(o.visible,visible);assert.equal(o.layers.mask,layer);assert.equal(o.castShadow,cast);
    assert.deepEqual(o.matrixWorld.toArray(),matrix,o.name+' changed world transform');
  }
}
const props=new WeakMap();
const renderer={
  properties:{get(m){if(!props.has(m))props.set(m,{});return props.get(m);}},
  state:{buffers:{color:{setClear(){}},depth:{setTest(){}}},
    setScissorTest(){},setBlending(){},viewport(v){viewport=v.toArray();events.push(['viewport',...viewport]);}},
  getRenderTarget:()=>target,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
  setRenderTarget(value){target=value;},
  clear(){events.push(['clear',target.width,target.height]);},
  renderBufferDirect(c,s,g,m,o,part){
    assert.equal(s,null);
    assert.equal(g,o.geometry);
    if(m.isMeshDistanceMaterial)assert.equal(props.get(m).light,point);
    const blur=m.isShaderMaterial;
    const light=lamps.find(l=>target===l.shadow.map||target===l.shadow.mapPass);
    assert(light);
    assert.equal(c,blur?camera:light.shadow.camera);
    if(!blur){
      const expected=new T.Matrix4().multiplyMatrices(c.matrixWorldInverse,o.matrixWorld);
      assert.deepEqual(o.modelViewMatrix.elements,expected.elements);
    }
    const record=[o.name,c.name,target===light.shadow.map?'depth':'blur',viewport,
      m.type,m.name,m.side,m.alphaTest,part&&[part.start,part.count,part.materialIndex],
      o.modelViewMatrix.toArray(),c.projectionMatrix.toArray(),c.matrixWorldInverse.toArray()];
    draws.push(record);events.push(['draw',record]);
  },
};
const map=renderer.shadowMap=new WebGLShadowMap(renderer,{
  update(o){events.push(['geometry',o.name]);return o.geometry;},
},{maxTextureSize:2048});
map.enabled=true;
const driver=map.render;
// Record the actual root argument at the boundary of Three's own renderer.
// Recursive entry must not clear the active outer list.
const original=map.render=function(lights,root,c){
  assert.equal(this,map);assert.equal(c,camera);
  intact();
  const children=root.children.slice();
  calls.push({root,children,lights});
  if(reenter&&!nested){
    nested=true;
    try{(reference?original:map.render).call(map,[near,far],scene,c);}finally{nested=false;}
    assert.equal(root.children.length,children.length);
    children.forEach((o,i)=>assert.equal(root.children[i],o));
  }
  return driver.call(this,lights,root,c);
};

const casters=new ShadowCasters();
casters.restore();
map.enabled=false;
casters.install(renderer,scene);
assert.equal(map.render,original);
map.enabled=true;
casters.install(renderer,scene);
const wrapped=map.render;
assert.notEqual(wrapped,original);
casters.install(renderer,foreign);
assert.equal(map.render,wrapped);
let reused,passes=0,optimized=0,priorVisits=0,liveVisits=0,totalDraws=0;
function prepare(distance=6){
  camera.position.set(0,0,distance);
  camera.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);foreign.updateMatrixWorld(true);
  lod.update(camera);
  snapshot=[];remember(scene);remember(foreign);
}
function render(raw,lights,root,{enabled=true,auto=true,dirty=true,skip=[],force=[]}){
  visits=0;calls=[];draws=[];events=[];viewport=null;
  reference=raw;
  map.enabled=enabled;map.autoUpdate=auto;map.needsUpdate=dirty;
  for(const light of lamps){
    light.shadow.autoUpdate=!skip.includes(light);
    light.shadow.needsUpdate=force.includes(light);
  }
  const fn=raw?original:map.render;
  fn.call(map,lights,root,camera);
  assert.equal(target,null);
  intact();
  return {visits,calls,draws,events,dirty:map.needsUpdate,lights:lights.map(l=>l.shadow.needsUpdate)};
}
function compare(label,lights,useRoot,options={}){
  const root=options.root??scene;
  map.type=options.type??T.PCFShadowMap;
  const a=render(true,lights,root,options);
  const b=render(false,lights,root,options);
  assert.equal(a.calls[0].root,root);
  assert.equal(b.calls[0].lights,lights);
  assert.equal(a.calls.length,b.calls.length);
  assert.deepEqual(b.events,a.events,label+' changed events, draw order or matrices');
  assert.deepEqual(b.lights,a.lights);
  assert.equal(b.dirty,a.dirty);
  assert.equal(map.render,wrapped);
  const actual=b.calls[0];
  if(useRoot){
    assert.notEqual(actual.root,root,label+' missed a multi-viewport pass');
    assert(actual.root.isScene);
    reused??=actual.root;
    assert.equal(actual.root,reused,'allocated another staging root');
    assert.equal(reused.children.length,0);
    const expected=[];
    // Independently derive top-level casters using visible ancestors.
    root.traverseVisible(o=>{
      if(!o.castShadow)return;
      for(let p=o.parent;p;p=p.parent)if(p.castShadow)return;
      expected.push(o);
    });
    assert.equal(actual.children.length,expected.length,label);
    expected.forEach((o,i)=>assert.equal(actual.children[i],o,label+' wrong root '+i));
    if(reenter){
      assert.equal(b.calls.length,2);assert.equal(b.calls[1].root,scene);
    }
    if(scene.visible&&!scene.castShadow){
      assert(b.visits<a.visits,label+' failed to skip non-casters');
      priorVisits+=a.visits;liveVisits+=b.visits;
    }
    optimized++;
  }else{
    assert.equal(actual.root,root,label+' must bypass compaction');
    assert.equal(b.visits,a.visits);
  }
  totalDraws+=b.draws.length;
  passes++;
  return b.draws;
}

prepare();
const first=compare('two suns',[far,near],true);
const names=first.filter(d=>d[1]==='far-shadow').map(d=>d[0]);
assert.deepEqual(names,['visible-grandchild','masked-child','parent','child','in-group',
  'groups','groups','groups','groups','pigment-child','outside-child','no-cull','stroke','seeds','instances','lod-close']);
assert.deepEqual(first.filter(d=>d[0]==='groups'&&d[1]==='far-shadow').map(d=>d[8][2]),[0,2,4,5]);
assert(first.filter(d=>d[0]==='groups').every(d=>d[5]==='custom'));
compare('PCF soft',[near,far],true,{type:T.PCFSoftShadowMap});
compare('clean light',[far,near],false,{skip:[near]});
compare('forced light',[far,near],true,{skip:[near],force:[near]});
compare('one viewport',[far],false);
compare('no light',[],false);
compare('no live viewport',[far,near],false,{skip:[near,far]});
compare('disabled',[far,near],false,{enabled:false});
compare('cached map',[far,near],false,{auto:false,dirty:false});
compare('forced map',[far,near],true,{auto:false});
compare('foreign scene',[far,near],false,{root:foreign});
compare('basic shadows',[far,near],false,{type:T.BasicShadowMap});
const vsm=compare('VSM including receivers and blur',[far,near],false,{type:T.VSMShadowMap});
assert(vsm.some(d=>d[0]==='receiver'));
assert.equal(vsm.filter(d=>d[4]==='ShaderMaterial').length,4);
scene.onBeforeRender=()=>{};
compare('custom scene projection',[far,near],false);
delete scene.onBeforeRender;
windows=3;
const patches=compare('three far patches',[far,near],true,{skip:[near]});
assert.equal(patches.length,names.length*windows);
assert.equal(new Set(patches.map(d=>d[3].join())).size,windows);
windows=1;
const cube=compare('six point faces',[point],true);
assert.equal(new Set(cube.map(d=>d[3].join())).size,6);
assert(cube.every(d=>d[4]==='MeshDistanceMaterial'));
compare('point plus sun',[point,far],true,{type:T.PCFSoftShadowMap});

// Apply real frame-to-frame visibility, layer, matrix and topology changes
// with the hook installed. LOD was already selected in the view projection.
const oldPose=first.find(d=>d[0]===layered.name)[9];
branch.position.set(1,.3,-.7);
branch.rotation.y=.79;
branch.children.reverse();
instances.setMatrixAt(0,new T.Matrix4().makeTranslation(2,1,1));
instances.instanceMatrix.needsUpdate=true;
instances.computeBoundingSphere();
off.visible=true;
close.castShadow=false;
permanent.castShadow=false;
prepare(17);
const second=compare('moving actors and LOD swap',[near,far],true);
assert.notDeepEqual(second.find(d=>d[0]===layered.name&&d[1]==='far-shadow')[9],oldPose);
assert(second.some(d=>d[0]==='lod-distant'));
assert(second.some(d=>d[0]==='hidden-parent-caster'));
assert(!second.some(d=>d[0]==='lod-close'||d[0]==='no-cull'));
camera.layers.set(7);
const layer7=compare('camera layer 7',[far,near],true);
assert(layer7.length&&layer7.every(d=>d[0]==='masked-caster'));
camera.layers.set(0);
scene.visible=false;
prepare();
assert.equal(compare('invisible scene',[far,near],true).length,0);
scene.visible=true;
scene.castShadow=true;
prepare();
compare('root is a caster',[far,near],true);
scene.castShadow=false;
prepare();
reenter=true;
compare('recursive shadow pass',[far,near],true);
reenter=false;
throwOn='child';
assert.throws(()=>map.render([far,near],scene,camera),e=>e===error);
throwOn='';
// r170 does not restore its render target on callback failure. Model the
// caller's target reset before checking the next independent pass.
target=null;
assert.equal(reused.children.length,0);
intact();
compare('after callback failure',[far,near],true);
casters.restore();casters.restore();
assert.equal(map.render,original);
assert.equal(render(false,[far,near],scene,{}).calls[0].root,scene);

// Nested installs are LIFO. A later owner replacing render remains owner.
const next=new ShadowCasters();
casters.install(renderer,scene);
next.install(renderer,foreign);
assert.notEqual(map.render,wrapped);
next.restore();
assert.equal(map.render,wrapped);
compare('after nested restore',[far,near],true);
const later=()=>{};
map.render=later;
casters.restore();
assert.equal(map.render,later);
map.render=original;
casters.install(renderer,scene);
compare('reinstall',[far,near],true);
casters.restore();
assert.equal(map.render,original);
intact();
assert(liveVisits<priorVisits*.5);
for(const light of lamps)light.dispose();
for(const asset of [shape,trail,paint,hidden,back,multi.customDepthMaterial])asset.dispose();
console.log(JSON.stringify({revision:T.REVISION,passes,optimized,totalDraws,sourceLayerChecks:[priorVisits,liveVisits],
  windows:3,pointFaces:6,mutations,restored:map.render===original}));
