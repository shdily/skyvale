// node --single-threaded --experimental-transform-types scripts/qa/pipeline-deadline.mjs
// Replay the real warmup and FrameStream against a deterministic, non-blocking
// queue. These schedules are adversarial CPU fixtures, not GPU timings.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import * as T from 'three';

const src=new URL('../../src/',import.meta.url);
const hooks=registerHooks({
  resolve(id,ctx,next) {
    // The standalone sky study imports a Vite asset URL. The live dome
    // uses the procedural painterly atlas and never fetches that asset.
    if(id.endsWith('.rgba?url'))return {url:'data:text/javascript,export default ""',shortCircuit:true};
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href)&&(id.startsWith('.')||id.startsWith('file:'))) {
      const url=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(url.pathname))return {url:url.href+(existsSync(new URL(url.href+'/index.ts'))?'/index.ts':'.ts'),shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith('file:')&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
const load=path=>import(new URL(path+'.ts',src));
const {PipelineWarmup}=await load('world/render/painterly/pipelineWarmup');
const {streamFor}=await load('scene3d/manager/FrameStream');
const {SciFiSkyDome}=await load('world/render/scifiEnvironment');
const {computeLook}=await load('world/render/look');
const dome=new SciFiSkyDome(computeLook('light','start'),true);
const sky=dome.mesh;
assert.equal(sky.geometry.index.count,6624);
assert.match(sky.material.vertexShader,/gl_Position\.z\s*=\s*gl_Position\.w/);

// Rasterize the two-dimensional footprint at the four single-sample texel
// centres. The dome uses mat3(viewMatrix) and forces depth to one.
function shade(probe,view,depth) {
  const material=probe.material, isSky=material===sky.material;
  const p=probe.geometry.attributes.position;
  const points=[0,1,2].map(i=>{
    const v=new T.Vector3().fromBufferAttribute(p,i);
    if(isSky) {
      v.applyMatrix3(new T.Matrix3().setFromMatrix4(view.matrixWorldInverse));
      v.applyMatrix4(view.projectionMatrix);
      v.z=1;
    } else v.project(view);
    return v;
  });
  const edge=(a,b,q)=>(b.x-a.x)*(q.y-a.y)-(b.y-a.y)*(q.x-a.x);
  const area=edge(...points);
  assert.ok(isSky?area<0:area>0);
  let covered=0;
  for(let i=0;i<4;i++) {
    const sample={x:(i&1) ? .5 : -.5,y:(i&2) ? .5 : -.5};
    if(points.some((v,j)=>area*edge(v,points[(j+1)%3],sample)<0))continue;
    if(points[0].z>depth[i])continue;
    if(material.depthWrite)depth[i]=points[0].z;
    covered|=1<<i;
  }
  assert.equal(covered,isSky?12:3,'probe occluded by a previous draw');
}

function run(period,latency,slowFinal=false) {
  const scene=new T.Scene(), camera=new T.PerspectiveCamera();
  const large=new T.SphereGeometry(1,64,30),small=new T.BoxGeometry();
  const info={programs:[]},properties=new Map(), staged=new Set();
  // Without a first-frame priority the small sky trails 87 larger choices.
  for(let id=0;id<92;id++) {
    const node=id===87?sky:new T.Mesh(id<87?large:small,new T.MeshLambertMaterial());
    if(id<4)staged.add(node);
    scene.add(node);
    const program={id,usedTimes:1,isReady:()=>true,getUniforms:()=>({}),getAttributes:()=>({position:{location:0}})};
    info.programs.push(program);
    properties.set(node.material,{currentProgram:program,programs:new Map([[id,program]])});
  }
  let clock=0, next, frame=0, issued=0, peak=0, first, finalDraw, lastFence, lastAck=0;
  let target=null, skyAt=0, pendingAtRelease=0;
  const depth=[1,1,1,1], seen=new Set(), live=new Set();
  globalThis.performance={now:()=>clock};
  globalThis.requestAnimationFrame=f=>{next=f;return 1;};
  globalThis.cancelAnimationFrame=()=>{next=undefined;};
  const gl={
    ALREADY_SIGNALED:1,TIMEOUT_EXPIRED:2,isContextLost:()=>false,
    fenceSync(){
      const sync={done:clock+(seen.size?latency:0),draws:seen.size,frame};
      live.add(sync);
      assert.ok(live.size<=2);
      return lastFence=sync;
    },
    flush(){},
    clientWaitSync(sync,flags,timeout) {
      assert.ok(live.has(sync));
      assert.equal(flags,0);assert.equal(timeout,0);
      if(clock<sync.done)return this.TIMEOUT_EXPIRED;
      lastAck=sync.draws;
      return this.ALREADY_SIGNALED;
    },
    deleteSync(sync){
      if(clock<sync.done)pendingAtRelease++;
      assert.ok(live.delete(sync));
    },
  };
  const renderer={
    extensions:{has:()=>true},info,properties,xr:{isPresenting:false},getContext:()=>gl,
    shadowMap:{enabled:false,autoUpdate:false,needsUpdate:false},
    getRenderTarget:()=>target,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,setRenderTarget:t=>{target=t;},
    render(room,view) {
      assert.notEqual(room,scene);
      assert.ok(target.scissorTest && target.width===2 && target.height===2 && !target.samples);
      first??=clock;
      finalDraw=frame;
      for(const probe of room.children) {
        assert.ok(!seen.has(probe.material));
        seen.add(probe.material);
        peak=Math.max(peak,++issued);
        shade(probe,view,depth);
        if(probe.material===sky.material)skyAt=seen.size;
      }
      // Consume the rest of the shared slice. Fencing must not slip to
      // another RAF where the deadline could cancel the terminal batch.
      if(slowFinal && seen.size===92)clock+=1.3;
    },
  };
  const stream=streamFor(renderer);
  const warm=new PipelineWarmup(renderer,scene,camera,{samples:4},false);
  warm.start([],staged);
  while(next && frame<150) {
    const callback=next;
    next=undefined;
    issued=0;clock=++frame*period;
    callback(clock);
  }
  assert.equal(stream.preparing,false);
  assert.equal(target,null);
  assert.equal(live.size,0);
  assert.equal(peak,3);
  assert.equal(skyAt,5,'sky must follow staged owners and precede ordinary scenery');
  assert.equal(sky.parent,scene);
  assert.equal(sky.geometry.index.count,6624);
  assert.ok(clock-first<1100+period);
  if(seen.size===92)assert.equal(lastFence.frame,finalDraw,'deferred terminal fence');
  warm.dispose();
  stream.dispose();
  for(const node of scene.children)if(node!==sky)node.material.dispose();
  scene.remove(sky);
  small.dispose();large.dispose();
  return {period,latency,draws:seen.size,lastAck,pendingAtRelease,elapsed:clock-first,skyAt};
}

const prior=globalThis.performance;
try {
  const fast=run(16,2,true);
  const slow=run(33,75);
  const edge=run(34,75);
  const capped=run(41,43);
  const late=run(36,40);
  for(const test of [fast,slow]) {
    assert.equal(test.draws,92);
    assert.equal(test.lastAck,92);
    assert.equal(test.pendingAtRelease,0);
  }
  assert.ok(fast.elapsed<=496 && slow.elapsed<=1089);
  // A simulated signal just before the deadline can still miss the next
  // poll. The physical state in the fixture is not an application ACK.
  assert.equal(edge.draws,92);
  assert.equal(edge.pendingAtRelease,0);
  assert.ok(edge.lastAck<edge.draws && late.pendingAtRelease>0);
  assert.ok(capped.draws>=81 && late.draws===92,'lost probes at the deadline');
  console.log(JSON.stringify({fast,slow,edge,capped,late}));
} finally {
  globalThis.performance=prior;
  delete globalThis.requestAnimationFrame;
  delete globalThis.cancelAnimationFrame;
  dome.dispose();
  hooks.deregister();
}
