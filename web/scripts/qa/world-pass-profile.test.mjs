import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { installPassProfiler } from './world-pass-profile-meter.mjs';
import { summarizePasses } from './world-pass-profile.mjs';

async function sample({timer=true,disjoint=false,unknown=false,bootstrap=false}={}) {
  let t=0,raf,current,issued=0,deleted=0,readyReads=0,invalid=false;
  const env={performance:{now:()=>t},EventTarget,setTimeout:(fn,dt)=>{t+=dt;fn();},
    document:{hidden:false,addEventListener(){},removeEventListener(){}},
    window:{__worldPerf:{}},requestAnimationFrame:f=>raf=f};
  vm.runInNewContext('('+installPassProfiler.toString()+')({limit:3})',env);
  const ext={TIME_ELAPSED_EXT:61,GPU_DISJOINT_EXT:62};
  const gl={QUERY_RESULT_AVAILABLE:70,QUERY_RESULT:71,NO_ERROR:0,
    getExtension:name=>timer && name.startsWith('EXT_disjoint')?ext:null,
    getParameter:name=>name===62?invalid:'renderer',getError:()=>0,isContextLost:()=>false,
    getQuery:()=>current,createQuery:()=>({id:++issued}),
    beginQuery(k,q){assert(!current,'Nested elapsed query');current=q;q.start=t;},
    endQuery(){assert(current);current.ns=(t-current.start)*1e6;current=null;},
    getQueryParameter(q,key) {
      if(key===70) {
        q.polled=(q.polled??0)+1;
        return q.polled>1;
      }
      assert(q.polled>1,'Read a pending query');
      readyReads++;
      return q.ns;
    },deleteQuery(){deleted++;},blitFramebuffer(){t+=2;},
    bufferData(){t+=3;},getProgramInfoLog(){t+=65;},
    finish(){assert.fail('Synchronous wait');},readPixels(){assert.fail('Pixel readback');}};
  const primary={texture:{type:1016},depthTexture:{},width:800,height:600,samples:4};
  const mirror={texture:{},width:384,height:216};
  const tiny={texture:{},width:2,height:2};
  const near={name:'near-sun',isDirectionalLight:true,shadow:{map:{texture:{}}}},
    far={name:'sun',isDirectionalLight:true,shadow:{map:{texture:{}}}};
  near.parent=far.parent={children:[near,far]};
  const view={isPerspectiveCamera:true},flat={},proxy={name:'temporary-no-parent'};
  const world={children:[{name:'opaque-depth',children:[proxy]}],
    getObjectByName:()=>({material:{uniforms:{uHarborReflection:{value:mirror.texture}}}})};
  const tone={children:[{material:{uniforms:{tDrawn:{value:primary.texture},tGlow:{value:{}},tRays:{value:{}}}}}]};
  let target,nested=false;
  const draw=(amount,object={})=>renderer.renderBufferDirect(view,world,{}, {},{...object,amount});
  const renderer={domElement:{width:800,height:600,matches:()=>true,addEventListener(){}},isWebGLRenderer:true,
    info:{render:{calls:0,triangles:0}},getContext:()=>gl,getRenderTarget:()=>target,
    setRenderTarget(value){target=value;},shadowMap:{enabled:true,render(lights) {
      const saved=target;
      for(const light of lights) {
        renderer.setRenderTarget(light.shadow.map);
        draw(light===near ? 2 : 4);
      }
      renderer.setRenderTarget(saved);
    }},
    renderBufferDirect(view,scene,g,m,mesh) {
      renderer.info.render.calls++; renderer.info.render.triangles+=10;
      t+=mesh.amount;
    },
    render(scene,camera) {
      if(target===tiny){gl.getProgramInfoLog();return;}
      if(scene.bootstrap){t+=1.9;if (bootstrap==='draw')draw(1);return;}
      if(!target && scene!==tone){gl.bufferData(0,new Float32Array(4),0);return;}
      if(target===mirror) {renderer.shadowMap.render([near,far]);draw(9);return;}
      if(target===primary) {
        if (nested) {
          renderer.setRenderTarget(mirror);
          renderer.render(world,view);
          renderer.setRenderTarget(primary);
        }
        proxy.amount=3;
        renderer.renderBufferDirect(camera,scene,{}, {},proxy);
        draw(6);
        gl.blitFramebuffer();
        return;
      }
      draw(scene===tone ? 2 : 1);
      if(scene.pollen)draw(.25,{isPoints:true});
    }};
  const original=renderer.render;
  env.window.__THREE_DEVTOOLS__.dispatchEvent(Object.assign(new Event('observe'),{detail:renderer}));
  const pass=(rt,scene,camera=flat)=>{
    renderer.setRenderTarget(rt);
    renderer.render(scene,camera);
  };
  raf(0);
  if(bootstrap)pass(null,{children:[],bootstrap},view);
  pass(null,{children:[]});
  if(bootstrap==='repeat')pass(null,{children:[],bootstrap},view);
  pass(tiny,world,view);
  t+=500;
  invalid=disjoint;
  for(let i=0;i<3;i++) {
    t+=10; raf(t-1);
    nested=i===1;
    if(!nested)pass(mirror,world,view);
    pass(primary,world,view);
    const post=(name,up=false,pollen=false)=>pass({texture:{name},width:200,height:150},
      {pollen,children:[{material:{name,defines:up?{KAWASE_UP:1}:{}}}]});
    post('Solar transmission');post('Sun scatter');
    post('Bloom 1/2');post('Bloom 1/4');post('Bloom 1/8');post('Bloom 1/4',true);post('Bloom 1/2',true,true);
    if(unknown)post('Unrecognized attachment');
    pass(null,tone);
  }
  const data=await env.window.profileWorld.finish();
  assert.equal(renderer.render,original);
  assert.equal(deleted,issued);
  assert.equal(readyReads,timer && !disjoint ? issued : 0);
  return {data,summary:summarizePasses(data)};
}

test('nested and sequential mirror, distinct shadows and temporary early-Z proxies never overlap',async()=>{
  const {data,summary:s}=await sample();
  assert.equal(data.rows.length,3);
  assert.equal(data.unclassified.length,0);
  assert.equal(data.preparation.length,2);
  assert.equal(data.preparation[0].segments[0].gl.bufferData.sourceBytes,16);
  assert.equal(s.warmup['warmup.pipeline'].gpuMs.mean,65);
  assert.equal(data.rows[1].nestedMirror,true);
  assert.equal(s.detail['shadow.near'].gpuMs.mean,2);
  assert.equal(s.detail['shadow.far'].gpuMs.mean,4);
  assert.equal(s.detail['main.resolve'].gpuMs.p50,2);
  const expected={shadow:6,mirror:9,earlyZ:3,main:8,bloom:5,tone:2,post:2.25};
  for(const [key,n] of Object.entries(expected)) {
    assert.equal(s.all.parts[key].gpuMs.mean,n,key);
    assert.equal(s.all.parts[key].cpuMs.p95,n,key);
  }
  assert.equal(s.all.gpuMs.mean,35.25);
  assert.equal(s.afterFirst.frames,2);
  assert.equal(s.all.cpuMs.p50,35.25);
  assert.equal(s.all.completeGpuFrames,3);
  assert(data.startup.legacySubmitMs>500);
  assert.equal(data.startup.actualSubmitMs,35.25);
  assert.equal(s.detail['post.pollen'].calls.mean,1);
  assert.equal(s.all.parts.earlyZ.calls.mean,1);
});

test('initial empty perspective screen pass stays in preparation and all other draws remain visible',async()=>{
  const {data,summary:s}=await sample({bootstrap:'empty'});
  assert.equal(data.unclassified.length,0);
  const row=data.preparation[0], part=row.segments[0];
  assert.equal(row.frame,0);
  assert.equal(part.tag,'warmup.clear');
  assert.equal(part.calls,0);
  assert.equal(part.cpuMs,1.9);
  assert.equal(s.warmup['warmup.clear'].gpuMs.mean,1.9);
  assert.equal(s.all.gpuMs.mean,35.25);
  for (const bootstrap of ['draw','repeat']) {
    const {data:d}=await sample({bootstrap});
    assert.equal(d.unclassified.length,1);
    assert.equal(d.unclassified[0].frame,0);
    assert.equal(d.unclassified[0].tick,1);
    assert.equal(d.unclassified[0].tag,'other.perspective');
    assert.equal(d.preparation.find(p=>p.segments[0].tag==='other.perspective').segments[0].calls,
      bootstrap==='draw'?1:0);
    assert.equal(d.rows.length,3);
  }
});

test('missing timer or disjoint results cannot look like zero GPU cost',async()=>{
  for(const options of [{timer:false},{disjoint:true}]) {
    const {data,summary:s}=await sample(options);
    assert.equal(s.all.gpuMs.mean,null);
    assert.equal(s.all.completeGpuFrames,0);
    assert.equal(s.all.parts.mirror.cpuMs.mean,9);
    assert.equal(s.all.parts.mirror.gpuMs.mean,null);
    assert(s.status[options.disjoint?'disjoint':'unsupported']>0);
    assert.equal(data.rows.length,3);
  }
});

test('unknown target is recorded separately and retained in totals',async()=>{
  const {data,summary:s}=await sample({unknown:true});
  assert.equal(data.unclassified.length,3);
  assert.equal(data.unclassified[0].target,'Unrecognized attachment');
  assert.equal(s.all.parts.other.gpuMs.p95,1);
  assert.equal(s.all.gpuMs.p95,36.25);
});

test('one invalid segment invalidates the frame total without hiding its CPU work',async()=>{
  const {data}=await sample();
  const part=data.rows[0].segments.find(s=>s.tag==='shadow.near');
  part.status='disjoint';
  part.gpuMs=null;
  const s=summarizePasses(data);
  assert.equal(s.timeline.rows[0].at(-1),null);
  assert.equal(s.all.completeGpuFrames,2);
  assert.equal(s.all.parts.shadow.gpuMs.n,2);
  assert.equal(s.all.parts.shadow.cpuMs.n,3);
  assert.equal(s.all.parts.mirror.gpuMs.n,3);
  assert.equal(s.all.parts.shadow.meanGpuPerCompleteFrameMs,6);
});
