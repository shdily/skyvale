// CPU only, use the installed r170 compile path and program keys.
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as T from 'three';
import { WebGLBindingStates } from 'three/src/renderers/webgl/WebGLBindingStates.js';
import { WebGLBufferRenderer } from 'three/src/renderers/webgl/WebGLBufferRenderer.js';
import { WebGLIndexedBufferRenderer } from 'three/src/renderers/webgl/WebGLIndexedBufferRenderer.js';
import { WebGLRenderStates } from 'three/src/renderers/webgl/WebGLRenderStates.js';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';

const root=new URL('../../',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('.') && ctx.parentURL?.startsWith(root.href)) {
      const path=new URL(id+'.ts',ctx.parentURL);
      if(existsSync(path))return {url:path.href,shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(root.href) && url.endsWith('.ts'))return {format:'module',shortCircuit:true,
      source:stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'})};
    return next(url,ctx);
  }
});
const {PipelineWarmup}=await import('../../src/world/render/painterly/pipelineWarmup.ts');
const {StagedBindings}=await import('../../src/world/render/painterly/vertexWarmup.ts');
const {WarmupMeshes}=await import('../../src/world/render/painterly/warmupMeshes.ts');
const {streamFor,STREAM_BUDGET_MS}=await import('../../src/scene3d/manager/FrameStream.ts');
const source=readFileSync(new URL('node_modules/three/src/renderers/WebGLRenderer.js',root),'utf8');
const compile=source.slice(source.indexOf('this.compile = function'),source.indexOf('// compileAsync'));
assert.equal(T.REVISION,'170');

const original=globalThis.performance;
let now=1,frame=0,id=0;
globalThis.performance={now:()=>now};
const frames=new Map();
globalThis.requestAnimationFrame=fn=>{frames.set(++id,fn);return id;};
globalThis.cancelAnimationFrame=n=>frames.delete(n);

// Exercise the actual r170 dispatcher, vertex-array cache and indexed and
// non-indexed backends. Only the GL primitives below are test doubles.
function verifyBindings(props, owners, reject) {
  const draws=[], bound=[], vaos=new Set();
  let pointers=0, attempts=0;
  const gl={
    getParameter:()=>16, FLOAT:5126, UNSIGNED_SHORT:5123, UNSIGNED_INT:5125, INT:5124,
    createVertexArray(){const vao={};vaos.add(vao);return vao;},
    deleteVertexArray(vao){assert(vaos.delete(vao));},
    bindVertexArray(){},bindBuffer(){},enableVertexAttribArray(){},disableVertexAttribArray(){},vertexAttribDivisor(){},
    vertexAttribPointer(){pointers++;},vertexAttribIPointer(){pointers++;},
    drawElements(_mode,count){draws.push(count);},
    drawArrays(_mode,_start,count){draws.push(count);},
    drawElementsInstanced(){assert.fail('nonzero instance draw');},
    drawArraysInstanced(){assert.fail('nonzero instance draw');},
  };
  const attributes={
    update(){},
    get(a){return {buffer:a,type:a.array instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.FLOAT,
      bytesPerElement:a.array.BYTES_PER_ELEMENT};},
  };
  const states=WebGLBindingStates(gl,attributes), info={update(){}};
  let selected;
  const scope={_gl:gl,state:{setMaterial(){}},attributes,bindingStates:states,
    setProgram:()=>selected,bufferRenderer:new WebGLBufferRenderer(gl,{},info),
    indexedBufferRenderer:new WebGLIndexedBufferRenderer(gl,{},info)};
  const begin=source.indexOf('this.renderBufferDirect = function');
  runInNewContext(source.slice(begin,source.indexOf('// Compile',begin)),scope);
  let failure;
  return {
    direct(view,room,geometry,paint,shell,range) {
      attempts++;
      if(reject)throw Error('optional binding path unavailable');
      try {
        const original=owners.find(node=>node.geometry===geometry);
        assert(original);
        assert.notEqual(shell,original);
        assert.equal(range.count,0);
        assert.equal(range.start,0);
        const inputs={position:{location:0,locationSize:1}};
        if(shell.isInstancedMesh){
          assert.equal(shell.count,0);
          assert.equal(shell.instanceMatrix,original.instanceMatrix);
          assert.equal(shell.instanceColor,original.instanceColor);
          inputs.instanceMatrix={location:1,locationSize:4};
          inputs.instanceColor={location:5,locationSize:1};
        }
        const program=props.get(paint).currentProgram;
        selected={id:program.id,getAttributes:()=>inputs};
        const prior=pointers;
        scope.renderBufferDirect(view,room,geometry,paint,shell,range);
        assert(pointers>prior,'zero range must reach setup once per program');
        const warm=pointers;
        states.resetDefaultState();
        states.setup(original,paint,selected,geometry,geometry.index);
        assert.equal(pointers,warm,'first real owner must reuse the VAO');
        bound.push([original.name,paint.isMeshDepthMaterial?'depth':'colour']);
      } catch(e) { failure=e; }
    },
    finish(){
      if(failure)throw failure;
      assert.equal(vaos.size,bound.length);
      assert(draws.every(n=>n===0));
      for(const node of owners)states.releaseStatesOfGeometry(node.geometry);
      assert.equal(vaos.size,0);
      return {attempts,bound,emptyDraws:draws.length,pointers};
    },
  };
}

function fixture(options={}) {
  const begin=frame;
  const active=new Set(),targets=new Set(),destruction=new Set(),calls=[],keys=new Map(),props=new WeakMap();
  const camera=new T.PerspectiveCamera(), scene=new T.Scene();
  const hdr=new T.WebGLRenderTarget(1920,1080,{samples:options.compact?0:4,type:T.HalfFloatType});
  const previous={name:'retained'};
  scene.fog=new T.FogExp2(0x777777,.01);
  scene.environment=new T.Texture();
  const sun=new T.DirectionalLight(),near=new T.DirectionalLight();
  sun.castShadow=near.castShadow=true;
  const nearMap=near.shadow.map=new T.WebGLRenderTarget(1536,1536);
  near.shadow.mapSize.set(1536,1536);
  sun.shadow.mapSize.set(4096,4096);
  const allocated=[];
  const lights=[sun,near,new T.HemisphereLight(),new T.PointLight()];
  scene.add(...lights);
  const hiddenLight=new T.PointLight();
  hiddenLight.visible=false;
  scene.add(hiddenLight);
  const ge=new T.PlaneGeometry(1,1,40,40),paint=new T.MeshLambertMaterial();
  const pos=ge.attributes.position.array.slice(), indices=ge.index.array.slice();
  const mesh=new T.Mesh(ge,paint);
  mesh.name='terrain';
  mesh.castShadow=true;
  scene.add(mesh);
  for(let i=0;i<100;i++)scene.add(new T.Mesh(ge,new T.MeshLambertMaterial()));
  const skinned=ge.clone();
  const count=ge.attributes.position.count;
  skinned.setAttribute('skinIndex',new T.Uint16BufferAttribute(new Uint16Array(count*4).fill(7),4));
  skinned.setAttribute('skinWeight',new T.Uint8BufferAttribute(new Uint8Array(count*4).fill(64),4,true));
  const map=new T.Texture();
  const actor=new T.SkinnedMesh(skinned,new T.MeshStandardMaterial({map,side:T.DoubleSide}));
  actor.castShadow=true;
  scene.add(actor);
  const tile=new T.InstancedMesh(ge,paint,400);
  tile.setColorAt(0,new T.Color());
  tile.castShadow=true;
  scene.add(tile);
  // The camp's two-sided coloured bells use a separate PCF winding.
  const accent=new T.InstancedMesh(ge,new T.MeshLambertMaterial({side:T.DoubleSide}),4);
  accent.setColorAt(0,new T.Color());
  accent.castShadow=true;
  scene.add(accent);
  const leaves=new T.InstancedMesh(ge,paint,80);
  leaves.castShadow=true;
  leaves.customDepthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.DoubleSide});
  leaves.customDepthMaterial.customProgramCacheKey=()=> 'crown-depth';
  scene.add(leaves);
  const batch=new T.BatchedMesh(4,12,18,paint);
  batch.addInstance(batch.addGeometry(new T.PlaneGeometry()));
  batch.castShadow=true;
  scene.add(batch);
  const interleaved=new T.BufferGeometry(),data=new T.InterleavedBuffer(new Float32Array(5*9),5);
  interleaved.setAttribute('position',new T.InterleavedBufferAttribute(data,3,0));
  interleaved.setAttribute('uv',new T.InterleavedBufferAttribute(data,2,3));
  const cloth=new T.Mesh(interleaved,paint);
  scene.add(cloth);
  const rain=new T.InstancedBufferGeometry();
  rain.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
  rain.setAttribute('fall',new T.InstancedBufferAttribute(new Uint16Array(300),3,true));
  rain.instanceCount=100;
  const rainGrid=new T.Mesh(rain,new T.ShaderMaterial());
  rainGrid.visible=false;
  scene.add(rainGrid,new T.Points(ge,new T.PointsMaterial()),new T.Sprite());
  if(options.crowded){
    // More linked programs than the startup draw cap. Large static layouts
    // come first in traversal, but a few vertices can cover an entire field.
    for(let i=0;i<95;i++){
      const material=new T.MeshLambertMaterial();
      material.customProgramCacheKey=()=> 'static-'+i;
      scene.add(new T.Mesh(ge,material));
    }
    for(const [i,vertices] of [5,4,6,4,7,5,4].entries()){
      const field=new T.InstancedBufferGeometry();
      field.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(vertices*3),3));
      field.instanceCount=[110000,110000,120,5200,150000,0,250000][i];
      const material=new T.MeshLambertMaterial({side:T.DoubleSide});
      material.customProgramCacheKey=()=> 'field-'+i;
      const node=new T.Mesh(field,material);
      node.frustumCulled=false;
      node.visible=i!==6;
      scene.add(node);
    }
  }
  const shadow=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.BackSide});
  const both=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.DoubleSide});
  const mapped=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.DoubleSide,map:new T.Texture()});
  const originalMap=mapped.map;
  const animated=new T.MeshBasicMaterial();
  animated.onBeforeRender=()=>assert.fail('live callback');
  scene.add(new T.Mesh(ge,animated));
  scene.traverse(node=>{node.onBeforeRender=()=>assert.fail('scene update');});
  ge.addEventListener('dispose',()=>assert.fail('live geometry disposed'));
  paint.addEventListener('dispose',()=>assert.fail('live paint disposed'));
  const district = new T.Group();
  const town=new T.BatchedMesh(4,12,18,new T.MeshLambertMaterial({side:T.DoubleSide}));
  town.material.customProgramCacheKey=()=> 'town-pigments';
  town.addInstance(town.addGeometry(new T.PlaneGeometry()));
  town.castShadow=true;
  const resident=new T.SkinnedMesh(skinned,new T.MeshLambertMaterial({side:T.DoubleSide}));
  resident.castShadow=true;
  const joinery=new T.MeshLambertMaterial();
  joinery.customProgramCacheKey=()=> 'fixture-joinery';
  joinery.userData.pieceAxes=true;
  joinery.onBeforeRender=()=>assert.fail('live joinery hook');
  const pier=new T.Mesh(ge.clone(),joinery);
  pier.geometry.setAttribute('pieceCoord',new T.Float32BufferAttribute(new Float32Array(count*3),3));
  pier.geometry.setAttribute('pieceExtent',new T.Float32BufferAttribute(new Float32Array(count*4),4));
  const shadowSpot=new T.InstancedMesh(ge,new T.MeshBasicMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,
  }),4);
  shadowSpot.visible=false;
  const same=new T.ShaderMaterial();
  const hidden=new T.Mesh(ge,same),shown=new T.Mesh(ge,same);
  hidden.visible=false;
  if(options.regional){
    scene.add(pier,shadowSpot,hidden,shown);
    district.add(town,resident);
  }
  const owners=[];
  const staged=options.bindings ? new StagedBindings({completed:()=>true}) : undefined;
  if(staged) {
    for(const kind of ['indexed','arrays','instance']){
      const g=kind==='arrays'?ge.toNonIndexed():ge.clone();
      const mat=new T.MeshLambertMaterial();
      mat.customProgramCacheKey=()=> 'vao-'+kind;
      const node=kind==='instance'?new T.InstancedMesh(g,mat,8):new T.Mesh(g,mat);
      if(node.isInstancedMesh){
        node.setColorAt(0,new T.Color());
        staged.observe(node);
      }
      node.name=kind;
      node.castShadow=true;
      scene.add(node);
      owners.push(node);
      staged.admit(node);
      assert(staged.has(node));
    }
  }
  const verify=verifyBindings(props,owners,options.reject);
  const snapshot=scene.children.slice();

  let started=0,firstPassMs=0,compiles=0;
  let passes=0,queries=0,peak=0,flushes=0,waits=0,maxPending=0,target=hdr,face=2,mip=3;
  const gl={
    SYNC_GPU_COMMANDS_COMPLETE:1,TIMEOUT_EXPIRED:2,ALREADY_SIGNALED:3,CONDITION_SATISFIED:4,WAIT_FAILED:5,
    isContextLost:()=>!!options.lost,
    fenceSync(condition,flags) {
      assert.deepEqual([condition,flags],[1,0]);
      if(options.noFence)return null;
      const fence={until:frame+3};
      active.add(fence);
      maxPending=Math.max(maxPending,active.size);
      assert(active.size<=2);
      return fence;
    },
    clientWaitSync(fence,flags,timeout) {
      assert(active.has(fence));
      assert.deepEqual([flags,timeout],[0,0]);
      waits++;
      if(options.waitFail)return this.WAIT_FAILED;
      if(options.never || frame<fence.until)return this.TIMEOUT_EXPIRED;
      return this.CONDITION_SATISFIED;
    },
    flush(){flushes++;},deleteSync(fence){assert(active.delete(fence));},
  };
  const extensions={has:()=>!options.noKHR};
  const delayed=options.slowCache?Array.from({length:116},(_,i)=>({
    id:1000+i,isReady:()=>true,getUniforms(){assert(!passes);now+=1;queries++;},
  })):[];
  const r={
    capabilities:{maxTextureSize:options.weakGPU?4096:16384,maxVertexTextures:16},
    info:{get programs(){return [...keys.values(),...delayed];}},
    debug:{checkShaderErrors:true},
    extensions,outputColorSpace:T.SRGBColorSpace,state:{buffers:{depth:{getReversed:()=>false}}},
    properties:{get:paint=>props.get(paint)??{}},toneMappingExposure:1.73,autoClear:true,sortObjects:true,
    shadowMap:{enabled:true,type:T.PCFShadowMap,autoUpdate:true,needsUpdate:true},
    initRenderTarget(next){
      allocated.push(next);
      assert.equal(passes,0);
      if(options.allocationError)throw Error('Allocation unavailable');
      // The real allocator temporarily changes the framebuffer binding.
      target=next;face=0;mip=0;
    },
    getContext:()=>gl,getRenderTarget:()=>target,getActiveCubeFace:()=>face,getActiveMipmapLevel:()=>mip,
    setRenderTarget(next,a=0,b=0) {
      target=next;face=a;mip=b;
      if(next!==previous && next!==hdr && !targets.has(next)) {
        targets.add(next);
        next.addEventListener('dispose',()=>destruction.add(next));
      }
    },
    renderBufferDirect:verify.direct,
    render(room,view) {
      assert.notEqual(room,scene);
      assert.notEqual(view,camera);
      assert(view.isOrthographicCamera&&camera.isPerspectiveCamera);
      assert.deepEqual([view.left,view.right,view.top,view.bottom,view.near,view.far],[-1,1,1,-1,.1,10]);
      if(!passes)firstPassMs=now-started;
      assert.equal(room.matrixWorldAutoUpdate,false);
      assert.equal(room.background,null);
      assert(!r.autoClear&&!r.sortObjects&&!r.shadowMap.autoUpdate&&!r.shadowMap.needsUpdate);
      assert.deepEqual([target.width,target.height],[2,2]);
      passes++;
      const samples=room.children.slice(lights.length);
      assert(samples.length>0&&samples.length<=3);
      for(const sample of samples) {
      const g=sample.geometry;
      assert(!scene.children.includes(sample));
      assert.equal(room.children.length,lights.length+samples.length);
      assert.equal(room.children.filter(node=>node.castShadow).length,2);
      assert.notEqual(g,ge);
      if(!sample.isSprite){
        assert(g.attributes.position.count<=3);
        for(let i=0;i<g.attributes.position.count;++i){
          const clip=new T.Vector3().fromBufferAttribute(g.attributes.position,i).project(view);
          assert(Math.max(Math.abs(clip.x),Math.abs(clip.y),Math.abs(clip.z))<=1,'clipped pipeline triangle');
        }
      }
      if(sample.isInstancedMesh)assert.equal(sample.count,1);
      if(sample.isBatchedMesh)assert.equal(sample.instanceCount,1);
      if(sample.isSkinnedMesh) {
        assert.equal(sample.skeleton.bones.length,1);
        assert.equal(g.attributes.skinIndex.getX(0),0);
        assert.equal(g.attributes.skinWeight.getX(0),1);
        if (sample.material.map) assert.equal(sample.material.map,map);
      }
      if(g.isInstancedBufferGeometry)assert.equal(g.instanceCount,1);
      if(g.attributes.position.isInterleavedBufferAttribute&&!sample.isSprite){
        assert.notEqual(g.attributes.position.data,data);
        assert.equal(g.attributes.position.data,g.attributes.uv.data);
        assert.equal(g.attributes.uv.offset,3);
      }
      const depth=sample.material.isMeshDepthMaterial;
      assert.equal(target.texture.type,depth?T.UnsignedByteType:T.HalfFloatType);
      assert.equal(room.fog,depth?null:scene.fog);
      assert.equal(room.environment,depth?null:scene.environment);
      if(options.compact){
        assert.equal(target.samples,0);
        assert.equal(target.texture.format,depth?T.RGFormat:T.RGBAFormat);
        assert.equal(target.depthTexture.type,depth?T.UnsignedShortType:T.UnsignedIntType);
      }
      if(depth)assert.equal(target.samples,0);
      else assert([0,4].includes(target.samples));
      const program=props.get(sample.material).currentProgram;
      assert(program.isReady()&&program.cached);
      assert.equal(r.debug.checkShaderErrors,true);
      assert.equal(sample.material.onBeforeRender,T.Material.prototype.onBeforeRender);
      if(sample.material.customProgramCacheKey()==='fixture-joinery'){
        assert.notEqual(sample.material,joinery);
        assert(g.hasAttribute('pieceCoord')&&g.hasAttribute('pieceExtent'));
      }
      calls.push({id:program.id,depth,msaa:target.samples,skin:sample.isSkinnedMesh,
        both:sample.material.side===T.DoubleSide, map:!!sample.material.map,
        spot:sample.material===shadowSpot.material, shown:sample.material===same,
        key:sample.material.customProgramCacheKey(),
        batch:sample.isBatchedMesh,instanced:sample.isInstancedMesh,rain:g.isInstancedBufferGeometry,
        interleaved:g.attributes.position.isInterleavedBufferAttribute});
      sample.onAfterRender(r,room,view,g,sample.material,null);
      now+=.24;
      }
    },
  };
  const programCache=WebGLPrograms(r,new Map(),new Map(),extensions,
    {precision:'highp',vertexTextures:true},{},{numPlanes:0,numIntersection:0});
  const scope={renderStates:WebGLRenderStates(extensions),renderStateStack:[],currentRenderState:null,
    prepareMaterial(material,room,node){
      const state=scope.currentRenderState.state;
      const params=programCache.getParameters(material,state.lights.state,state.shadowsArray,room,node);
      const key=programCache.getProgramCacheKey(params);
      if(!keys.has(key))keys.set(key,{
        id:keys.size+1,isReady:()=>!options.neverLink&&frame-begin>=3,
        getUniforms(){
          assert(this.isReady());
          assert(r.debug.checkShaderErrors);
          assert.equal(active.size,0,'synchronous diagnostics during queued GPU commands');
          assert.equal(passes,0,'first-use log query after a draw');
          assert(!this.cached);
          this.cached=true;queries++;
          now+=options.slowCache?1:.12;
        },
        getAttributes(){assert(this.cached);return {position:{},uv:{},skinIndex:{},skinWeight:{},fall:{}};},
      });
      const programs=props.get(material)?.programs??new Map();
      programs.set(key,keys.get(key));
      props.set(material,{currentProgram:keys.get(key),programs});
      now+=.08;
    }};
  runInNewContext(compile,scope);
  r.compile=(...args)=>{compiles++;return scope.compile(...args);};
  r.compile(scene,camera);
  const depthScene=new T.Scene();
  depthScene.children.push(...lights,new T.Mesh(ge,shadow),new T.Mesh(ge,both),new T.SkinnedMesh(skinned,mapped),
    new T.BatchedMesh(1,3,3,shadow),new T.InstancedMesh(ge,leaves.customDepthMaterial,1));
  const tintDepth=new T.InstancedMesh(ge,shadow,1);
  tintDepth.setColorAt(0,new T.Color());
  const bellsDepth=new T.InstancedMesh(ge,both,1);
  bellsDepth.setColorAt(0,new T.Color());
  depthScene.add(tintDepth,bellsDepth);
  if(options.regional){
    depthScene.add(new T.SkinnedMesh(skinned,both),new T.BatchedMesh(1,3,3,both));
    const room=new T.Scene();
    room.fog=scene.fog;
    room.environment=scene.environment;
    room.children.push(...lights,district);
    r.compile(room,camera);
  }
  r.compile(depthScene,camera);
  const planned=keys.size;
  target=previous;
  const stream=streamFor(r),pipe=new PipelineWarmup(r,scene,camera,hdr,!!options.compact);
  function tick(){
    const before=now;
    const pending=[...frames.values()];
    frames.clear();frame++;
    for(const fn of pending)fn(now);
    peak=Math.max(peak,now-before);
    now=before+(options.slowCache?25:16.7);
    assert.equal(target,previous);
    assert.deepEqual([face,mip],[2,3]);
    assert(r.autoClear&&r.sortObjects&&r.shadowMap.autoUpdate&&r.shadowMap.needsUpdate);
    assert.equal(r.toneMappingExposure,1.73);
  }
  const start=()=>pipe.start([shadow,both,mapped],staged);
  started=now;
  start();
  compiles=0;
  // The district can finish after the shader scan has already begun.
  if(options.regional) {
    tick();
    for(const node of district.children)pipe.includeDistrict(node);
  }
  if(options.cancel || options.lostAfter || options.reset || options.teardown){
    for(let i=0;i<40&&(!active.size||!calls.length);i++)tick();
    assert(active.size);
    if(options.cancel)pipe.dispose();
    if(options.lostAfter)options.lost=true;
    if(options.reset)r.extensions={has:()=>true};
    if(options.teardown)stream.dispose();
  }
  while(frames.size){assert(frame-begin<200);tick();}
  assert.equal(stream.preparing,false);
  assert.equal(active.size,0);
  assert.equal(targets.size,destruction.size);
  assert.equal(keys.size,planned,'unexpected program compiled during probe');
  if(calls.length) {
    assert.equal(allocated.length,2);
    assert.equal(allocated[1],nearMap);
    if(options.allocationError)assert.equal(sun.shadow.map,null);
    else{
      assert.equal(sun.shadow.map,allocated[0]);
      assert.equal(sun.shadow.needsUpdate,true);
      assert.equal(sun.shadow.map.texture.minFilter,T.NearestFilter);
      assert.deepEqual([sun.shadow.map.width,sun.shadow.map.height],[4096,4096]);
    }
  }
  assert.equal(mapped.map,originalMap);
  assert.deepEqual(scene.children,snapshot);
  assert.deepEqual(ge.attributes.position.array,pos);
  assert.deepEqual(ge.index.array,indices);
  assert.equal(skinned.attributes.skinIndex.getX(0),7);
  assert.equal(rain.instanceCount,100);
  assert.equal(tile.count,400);
  assert(peak<=STREAM_BUDGET_MS+1e-7,'peak '+peak);
  pipe.dispose();pipe.dispose();
  if(staged)for(const node of owners)assert(!staged.has(node));
  return {bindings:verify.finish(),calls,passes,compiles,queries,firstPassMs:+firstPassMs.toFixed(1),targets:targets.size,frames:frame-begin,flushes,waits,maxPending,peak:+peak.toFixed(3)};
}
const bindingRun=fixture({bindings:true}).bindings;
for(const owner of ['indexed','arrays','instance']){
  const passes=bindingRun.bound.filter(([name])=>name===owner).map(([,pass])=>pass);
  assert.deepEqual(passes.sort(),['colour','depth']);
}
assert.equal(bindingRun.emptyDraws,4,'instanced backends return without any draw call');
assert.equal(fixture({bindings:true,reject:true}).bindings.attempts,1);
for(const option of ['cancel','teardown','lostAfter','reset','noKHR','noFence']){
  fixture({bindings:true,[option]:true});
}
console.log('r170 VAO reuse',bindingRun);
const result=fixture();
const {calls,...stats}=result;
assert(calls.some(row=>row.depth&&row.skin));
assert(calls.some(row=>row.depth&&row.batch));
assert(calls.some(row=>row.depth&&row.instanced));
assert(calls.some(row=>row.msaa===4&&row.skin));
assert(calls.some(row=>row.msaa===0&&row.skin&&!row.depth));
assert(calls.some(row=>row.rain));
assert(calls.some(row=>row.interleaved));
assert.equal(calls.filter(row=>row.depth&&row.instanced&&row.both).length,2);
assert.equal(calls.filter(row=>row.depth).length,6);
assert.equal(calls.length,25);
assert(stats.flushes&&stats.waits&&stats.targets===3);
assert(stats.passes<=13);
assert(stats.queries>0);
console.log('pipeline',{draws:calls.length,...stats});
const region=fixture({regional:true});
assert(region.compiles<region.passes);
for(const msaa of [0,4]){
  const colour=region.calls.filter(row=>!row.depth&&row.msaa===msaa);
  assert(colour.some(row=>row.key==='fixture-joinery'),'joinery');
  assert(colour.some(row=>row.key==='town-pigments'&&row.batch),'district batch');
  assert(colour.some(row=>row.spot),'hidden contact');
  assert(colour.some(row=>row.shown),'hidden sibling did not displace visible variant');
}
assert(region.calls.some(row=>row.depth&&row.batch&&row.both));
assert(region.calls.some(row=>row.depth&&row.skin&&row.both&&!row.map));
console.log('late district, visible siblings and contact',{draws:region.calls.length,passes:region.passes,compiles:region.compiles});
{
  const references=fixture({regional:true,bindings:true});
  const packed=fixture({crowded:true,regional:true,bindings:true});
  const fields=packed.calls.filter(row=>row.key.startsWith('field-'));
  assert.deepEqual(fields.map(row=>row.key).sort(),['field-0','field-1','field-2','field-3','field-4']);
  assert(fields.every(row=>row.rain && row.msaa===0),'first prepare the reflected geometry layout');
  assert.equal(packed.calls.length,92);
  assert.equal(packed.calls.filter(row=>row.depth).length,references.calls.filter(row=>row.depth).length);
  assert.deepEqual(packed.bindings.bound,references.bindings.bound);
  assert(packed.calls.some(row=>row.key==='town-pigments' && row.batch));
  assert(packed.calls.some(row=>row.skin && !row.depth));
  assert(packed.calls.some(row=>row.spot));
  assert(packed.calls.some(row=>row.key==='vao-instance'));
  console.log('crowded pipeline',{draws:packed.calls.length,fields:fields.length,peak:packed.peak});
}
{
  const world=new T.Scene(), paint=new T.MeshLambertMaterial();
  const g=new T.BoxGeometry();
  const variants=[];
  for(let i=0;i<10;i++){
    const batch=new T.BatchedMesh(1,3,3,paint),colorBatch=new T.BatchedMesh(1,3,3,paint);
    const tri=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(new Float32Array(9),3));
    colorBatch.setColorAt(colorBatch.addInstance(colorBatch.addGeometry(tri)),new T.Color());
    const tinted=new T.InstancedMesh(g,paint,1);
    tinted.setColorAt(0,new T.Color());
    world.add(new T.Mesh(g,paint),new T.SkinnedMesh(g,paint),batch,colorBatch,
      new T.InstancedMesh(g,paint,1),tinted);
  }
  new WarmupMeshes(world).traverse(node=>{if(node.isMesh)variants.push(node);});
  assert.equal(variants.length,6);
  const objects=variants.map(o=>o.isSkinnedMesh?'skin':o.isBatchedMesh?(o._colorsTexture?'batch-color':'batch'):
    o.isInstancedMesh?(o.instanceColor?'instances-color':'instances'):'mesh');
  assert.deepEqual(objects,['mesh','skin','batch','batch-color','instances','instances-color']);
  console.log('60 meshes retain',variants.length,'distinct program variants');
}
function handheld(deviceMemory,weakGPU=false,crowded=false){
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{deviceMemory}});
  try{return fixture({compact:true,weakGPU,crowded});}
  finally{
    if(original)Object.defineProperty(globalThis,'navigator',original);
    else delete globalThis.navigator;
  }
}
assert.equal(fixture({allocationError:true}).calls.length,calls.length);
const slow=fixture({slowCache:true});
assert(slow.firstPassMs>2800&&slow.calls.length===calls.length);
const touch=handheld(8);
assert(touch.calls.length>0&&touch.calls.every(row=>row.msaa===0));
assert(touch.calls.some(row=>row.depth&&row.skin));
const packedTouch=handheld(8,false,true);
assert.equal(packedTouch.calls.length,92);
assert.equal(packedTouch.calls.filter(row=>row.key.startsWith('field-')).length,5);
assert.equal(handheld(4).calls.length,0);
assert.equal(handheld(undefined).calls.length,0);
assert.equal(handheld(8,true).calls.length,0);
console.log('progress watchdog and touch',{firstPassMs:slow.firstPassMs,slowDraws:slow.calls.length,touchDraws:touch.calls.length});
for(const key of ['noKHR','lost'])assert.equal(fixture({[key]:true}).calls.length,0);
for(const key of ['cancel','teardown','reset','lostAfter','noFence','waitFail','never','neverLink']) {
  const item=fixture({[key]:true});
  assert(item.calls.length<=12);
}
globalThis.performance=original;
console.log('asynchronous fence, restoration, cancellation and fallback cases passed');
