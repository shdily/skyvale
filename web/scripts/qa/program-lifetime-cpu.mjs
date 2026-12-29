// CPU only. Run with node --no-warnings --single-threaded scripts/qa/program-lifetime-cpu.mjs
// Reuse r170's live unordered program list, reference counts, KHR poll, first
// uniform fetch and disposal path. Only the underlying GL calls are simulated.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as THREE from 'three';
import {WebGLPrograms} from 'three/src/renderers/webgl/WebGLPrograms.js';
import {WebGLProperties} from 'three/src/renderers/webgl/WebGLProperties.js';
import {WebGLRenderStates} from 'three/src/renderers/webgl/WebGLRenderStates.js';

assert.equal(THREE.REVISION,'170');
const web=new URL('../../',import.meta.url), src=new URL('src/',web);
const read=name=>readFileSync(new URL(name,web),'utf8');
const ts=s=>stripTypeScriptTypes(s,{mode:'transform'});
registerHooks({
  resolve(id,context,next){
    if(id.startsWith('.') && context.parentURL?.startsWith(src.href)){
      const url=new URL(id+'.ts',context.parentURL);
      if(existsSync(url))return {url:url.href,shortCircuit:true};
    }
    return next(id,context);
  },
  load(url,context,next){
    if(url.startsWith(src.href)&&url.endsWith('.ts'))return {shortCircuit:true,format:'module',source:ts(read(url))};
    return next(url,context);
  }
});
const {streamFor}=await import('../../src/scene3d/manager/FrameStream.ts');
const {PipelineWarmup}=await import('../../src/world/render/painterly/pipelineWarmup.ts');
const {VertexWarmup}=await import('../../src/world/render/painterly/vertexWarmup.ts');
const {PortalPreparation}=await import('../../src/world/render/PortalPreparation.ts');
const source=read('node_modules/three/src/renderers/WebGLRenderer.js');
function between(text,start,end){
  const a=text.indexOf(start), b=text.indexOf(end,a+start.length);
  assert(a>=0 && b>a,start);
  return text.slice(a,b);
}
const compile=between(source,'this.compile = function','// compileAsync');
const dispose=between(source,'function onMaterialDispose( event )','// Buffer rendering');
const frames=new Map();
let serial=0,now=1;
const requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial;};
Object.assign(globalThis,{requestAnimationFrame,cancelAnimationFrame:id=>frames.delete(id)});
Object.defineProperty(globalThis,'performance',{value:{now:()=>now},configurable:true});
const hdStep=runInNewContext('('+ts(between(read('src/world/nodes/hdAssets.ts'),'function hdStep','export class HdAssets'))+')',
  {streamFor,requestAnimationFrame});
const prepareActor=runInNewContext('('+ts(between(read('src/world/nodes/hdPool.ts'),'async function prepareActor','export class HdInstance'))+')',
  {THREE,streamFor,hdStep,performance});
async function tick(){
  now+=16;
  const work=[...frames.values()];
  frames.clear();
  for(const fn of work)fn(now);
  await new Promise(resolve=>setImmediate(resolve));
}
function rig(){
  const stale=[], live=new Set(), properties=WebGLProperties();
  const renderer={extensions:{has:key=>key==='KHR_parallel_shader_compile'},debug:{checkShaderErrors:true},
    state:{buffers:{depth:{getReversed:()=>false}}},shadowMap:{enabled:false,type:THREE.PCFShadowMap},
    outputColorSpace:THREE.SRGBColorSpace,toneMapping:THREE.NoToneMapping,getRenderTarget:()=>null,getContext:()=>gl,
    properties,setRenderTarget(){},getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    render(){assert.fail('No simulation draw expected');}};
  const gl={
    LINK_STATUS:0x8b82,ACTIVE_ATTRIBUTES:0x8b89,ACTIVE_UNIFORMS:0x8b86,COMPLETION_STATUS_KHR:0x91b1,
    ALREADY_SIGNALED:1,TIMEOUT_EXPIRED:2,linkComplete:false,signal:false,
    createProgram(){const p={};live.add(p);return p;},
    deleteProgram(p){assert(live.delete(p));},
    getProgramParameter(p,kind){
      if(!live.has(p))stale.push(kind===this.COMPLETION_STATUS_KHR?'isReady':'getUniforms');
      return kind===this.COMPLETION_STATUS_KHR?this.linkComplete:kind===this.LINK_STATUS;
    },
    getProgramInfoLog(p){p.uniforms=true;return '';},getShaderInfoLog(){return '';},
    createShader(){return {};},shaderSource(){},compileShader(){},attachShader(){},linkProgram(){},deleteShader(){},
    isContextLost:()=>false,flush(){},deleteSync(){},fenceSync(){this.fence=true;return {};},
    clientWaitSync(){return this.signal?this.ALREADY_SIGNALED:this.TIMEOUT_EXPIRED;},
  };
  const programCache=WebGLPrograms(renderer,new Map(),new Map(),renderer.extensions,
    {precision:'highp',vertexTextures:true},{releaseStatesOfProgram(){}},{numPlanes:0,numIntersection:0});
  renderer.info={programs:programCache.programs};
  const scope={properties,programCache,renderStateStack:[],renderStates:WebGLRenderStates(renderer.extensions),
    currentRenderState:null,prepareMaterial(material,scene,node){
      const state=scope.currentRenderState.state;
      const params=programCache.getParameters(material,state.lights.state,state.shadowsArray,scene,node);
      const key=programCache.getProgramCacheKey(params);
      const props=properties.get(material);
      if(!props.programs){
        props.programs=new Map();
        material.addEventListener('dispose',scope.onMaterialDispose);
      }
      if(!props.programs.has(key))props.programs.set(key,programCache.acquireProgram(params,key));
      props.currentProgram=props.programs.get(key);
    }};
  runInNewContext(dispose+'\n'+compile,scope);
  renderer.compile=scope.compile;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(),view={renderer,scene,camera};
  const root=new THREE.Group();
  const add=(tag='ordinary')=>{
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial());
    mesh.material.customProgramCacheKey=()=>tag;
    root.add(mesh);
    return mesh;
  };
  function drop(node){
    node.removeFromParent();node.material.dispose();node.geometry.dispose();
  }
  function finish(){
    streamFor(renderer).dispose();
    for(const node of root.children.slice())drop(node);
    assert.equal(frames.size,0);
    assert.equal(renderer.info.programs.length,0);
    assert.equal(live.size,0);
  }
  return {view,renderer,scene,camera,root,gl,stale,add,drop,finish};
}
const observations={};
{
  const {root,renderer,camera,add,drop,finish,gl,stale}=rig();
  const first=add(),second=add();
  renderer.compile(root,camera);
  const [program]=renderer.info.programs;
  assert.equal(program.usedTimes,2);
  drop(first);
  assert.equal(program.usedTimes,1);
  assert.equal(program.isReady(),false);
  assert.equal(stale.length,0);
  drop(second);
  assert.equal(program.program,undefined);
  assert.equal(renderer.info.programs.length,0);
  // The wrapper can still call the captured deleted handle.
  program.isReady();
  assert.deepEqual(stale,['isReady']);
  finish();
}
{
  const {root,renderer,camera,add,drop,finish,stale}=rig();
  const mesh=add();
  const portal=new PortalPreparation({def:{},*assemble(){},dispose(){}},renderer,
    function*(){renderer.compile(root,camera);yield .5;});
  await tick();
  assert.equal(renderer.info.programs.length,1);
  drop(mesh);
  const done=portal.enter();
  await tick();
  assert(await done);
  portal.cancel();
  finish();
  observations.portal=stale;
}
{
  const {renderer,finish,stale}=rig();
  const upload=new VertexWarmup(renderer),g=new THREE.BoxGeometry();
  const done=upload.stage(g);
  await tick();
  assert.equal(renderer.info.programs.length,1);
  upload.dispose();
  await tick();await done;
  g.dispose();finish();
  observations.vertex=stale;
}
for(const mode of ['close','shared','remove','swap','sameProgram','restore']){
  const {view,renderer,root,add,drop,finish,stale,gl}=rig();
  let closed=false;
  if(mode==='remove')add('retained-body');
  const mesh=add();
  if(mode==='shared'||mode==='sameProgram')add();
  const ready=prepareActor(view,root,()=>closed);
  await tick();await tick();
  assert.equal(renderer.info.programs.length,mode==='remove'?2:1);
  closed=mode==='close';
  drop(mesh);
  const replace=['swap','sameProgram','restore'].includes(mode);
  const next=replace?add('incoming'):undefined;
  if(mode==='restore')renderer.extensions={...renderer.extensions};
  gl.linkComplete=true;
  for(let i=0;i<6&&frames.size;i++)await tick();
  await ready;
  if(next)assert(renderer.properties.get(next.material).currentProgram?.program.uniforms,'incoming actor not staged');
  finish();
  observations['hd-'+mode]=stale;
}
for(const failure of ['timeout','shader','exception']){
  const {view,renderer,root,add,finish,stale,gl}=rig();
  add();
  const expected={timeout:/HD shader link timed out/,shader:/HD shader link failed/,exception:/driver failure/};
  const failed=assert.rejects(prepareActor(view,root,()=>false),expected[failure]);
  await tick();
  if(failure==='timeout')now+=12001;
  if(failure==='shader'){
    renderer.info.programs[0].diagnostics={runnable:false};
    gl.linkComplete=true;
  }
  if(failure==='exception')gl.getProgramParameter=()=>{throw Error('driver failure');};
  await tick();await failed;
  finish();
  observations['hd-'+failure]=stale;
}
{
  const {root,renderer,camera,scene,add,drop,finish,stale,gl}=rig();
  add('existing');
  renderer.compile(root,camera);
  const target=new THREE.WebGLRenderTarget(2,2),pipeline=new PipelineWarmup(renderer,scene,camera,target,false);
  gl.linkComplete=true;
  pipeline.start([]);
  await tick();
  assert(gl.fence);
  // A late district appends a still-linking program after the first scan.
  gl.linkComplete=false;
  const late=add('late');
  const survivor=add('survivor');
  renderer.compile(root,camera);
  gl.signal=true;
  await tick();
  drop(late);
  gl.linkComplete=true;
  await tick();
  assert(renderer.properties.get(survivor.material).currentProgram.program.uniforms);
  pipeline.dispose();target.dispose();
  finish();
  observations.pipeline=stale;
}
{
  const {root,renderer,camera,scene,add,drop,finish,stale,gl}=rig();
  const first=add('old'), second=add('sibling');
  scene.add(root);
  renderer.compile(scene,camera);
  // A material with multiple variants needs another compile for the tiny pass.
  first.material.customProgramCacheKey=()=> 'other';
  renderer.compile(scene,camera);
  first.material.customProgramCacheKey=()=> 'late';
  const target=new THREE.WebGLRenderTarget(2,2),pipeline=new PipelineWarmup(renderer,scene,camera,target,false);
  const compile=renderer.compile;
  gl.linkComplete=gl.signal=true;
  let late=false,submitted=0;
  renderer.compile=(...args)=>{
    late=true;
    gl.linkComplete=false;
    return compile(...args);
  };
  renderer.render=room=>{
    assert.equal(room.children.length,1);
    assert.equal(room.children[0].material,second.material);
    submitted++;
  };
  pipeline.start([]);
  for(let i=0;i<8&&!late;i++)await tick();
  assert(late);
  drop(first);
  gl.linkComplete=true;
  for(let i=0;i<6&&frames.size;i++)await tick();
  assert.equal(submitted,1);
  pipeline.dispose();target.dispose();finish();
  observations.probe=stale;
}
console.log(observations);
for(const [name,hits] of Object.entries(observations))assert.deepEqual(hits,[],name);
