// CPU only. node --single-threaded --experimental-transform-types scripts/qa/mirror-startup.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import * as T from 'three';
import { WebGLTextures } from 'three/src/renderers/webgl/WebGLTextures.js';
import { WebGLProperties } from 'three/src/renderers/webgl/WebGLProperties.js';
import { WebGLUtils } from 'three/src/renderers/webgl/WebGLUtils.js';

registerHooks({ resolve(spec, context, next) {
  if (spec.startsWith('@/') || (spec.startsWith('.') && context.parentURL?.includes('/src/'))) {
    const url=spec.startsWith('@/') ? new URL('../../src/'+spec.slice(2),import.meta.url) : new URL(spec,context.parentURL);
    for (const suffix of ['.ts','/index.ts']) {
      const file=new URL(url.href+suffix);
      if (existsSync(file)) return next(file.href,context);
    }
  }
  return next(spec,context);
}});
const { attachHarborReflection }=await import('../../src/world/render/painterly/harborReflection.ts');

// Run r170's actual WebGLTextures.setupRenderTarget and disposal listeners.
// Record commands and handles in JS. No canvas or GPU context is created.
function recorder(width,height) {
  const live=new Set(), allocations=[], colours=[], depths=[];
  let target, properties, textures, face=3, mip=2, bound, lost=false, fail=false;
  const outer=new T.WebGLCubeRenderTarget(128);
  let current=bound=outer;
  const info={memory:{textures:0}};
  const state={
    buffers:{depth:{setMask(){}}},
    bindTexture(){},unbindTexture(){},
    bindFramebuffer(_,f){bound=f;},
    texImage2D(_,level,format,w,h){colours.push([level,format,w,h]);},
  };
  function make() { const handle={}; live.add(handle); return handle; }
  function free(handle) { assert.ok(live.delete(handle),'stale attachment'); }
  const gl={
    TEXTURE_2D:3553, RGBA:6408, HALF_FLOAT:5131, RGBA16F:34842, DEPTH_COMPONENT24:33190,
    createTexture:make, createFramebuffer:make, createRenderbuffer:make,
    deleteTexture:free, deleteFramebuffer:free, deleteRenderbuffer:free,
    isContextLost:()=>lost, texParameteri(){}, bindRenderbuffer(){},
    framebufferTexture2D(){}, framebufferRenderbuffer(){},
    renderbufferStorage(_,format,w,h) {
      depths.push([format,w,h]);
      if (fail) { fail=false; throw new Error('injected failure in depth storage'); }
    },
  };
  // The shared cache test in WebGLRenderer.initRenderTarget and setRenderTarget.
  function ensure(t,phase) {
    target??=t;
    assert.equal(t,target);
    if (properties.get(t).__webglFramebuffer===undefined) {
      allocations.push([phase,t.width,t.height]);
      textures.setupRenderTarget(t);
    }
  }
  return {
    state, colours, depths, allocations, live, info, xr:{enabled:true,isPresenting:false},
    capabilities:{maxTextureSize:8192}, shadowMap:{enabled:true,type:T.PCFShadowMap,autoUpdate:false,needsUpdate:true},
    size:new T.Vector2(width,height), getDrawingBufferSize(v){return v.copy(this.size);},
    getContext:()=>gl, getRenderTarget:()=>current, getActiveCubeFace:()=>face, getActiveMipmapLevel:()=>mip,
    get target(){return target;}, get bound(){return bound;}, outer,
    setRenderTarget(t,f=0,m=0) {
      current=t; face=f; mip=m;
      if (!t || t===outer) { bound=t; return; }
      ensure(t,'bind');
      bound=properties.get(t).__webglFramebuffer;
    },
    initRenderTarget(t){ ensure(t,'prepare'); },
    interrupt(){fail=true;}, lose(){lost=true;},
    restore() {
      assert.equal(live.size,0);
      lost=false;
      this.extensions={has:()=>false,get:()=>null};
      properties=WebGLProperties();
      textures=new WebGLTextures(gl,this.extensions,state,properties,this.capabilities,new WebGLUtils(gl,this.extensions),info);
    },
  };
}

function fixture(width,height,compact=false,review=false) {
  const r=recorder(width,height);
  r.restore();
  const scene=new T.Scene(), root=new T.Group(), camera=new T.PerspectiveCamera(49,width/height,.5,1500);
  camera.position.set(144.56,3.24,78.74);
  camera.lookAt(155.75,2.34,78.74);
  camera.updateMatrixWorld();
  const water=new T.Mesh(new T.PlaneGeometry(1680,1392),new T.ShaderMaterial());
  water.position.set(215,-1.35,0);
  root.add(water); scene.add(root); scene.updateMatrixWorld();
  globalThis.window={screen:{width:review?7680:1920}};
  const reflection=attachHarborReflection(water,-1.35,compact);
  delete globalThis.window;
  const uniforms=water.material.uniforms, texture=uniforms.uHarborReflection.value;
  const passes=[];
  r.render=function(s,c) {
    s.onBeforeRender(this,s,c);
    if (this.shadowMap.needsUpdate) {
      passes.push('shadow');
      this.shadowMap.needsUpdate=false;
    }
    if (c===camera) {
      passes.push('main');
      water.onBeforeRender(this,s,c,water.geometry,water.material,null);
    } else {
      const t=this.getRenderTarget();
      assert.equal(t.texture,texture);
      assert.equal(this.shadowMap.autoUpdate,false);
      assert.equal(water.visible,false);
      passes.push(['mirror',t.scissorTest,t.scissor.toArray(),t.viewport.toArray(),c.projectionMatrix.toArray()]);
    }
  };
  function prepare() {
    const before=[r.bound,r.getActiveCubeFace(),r.getActiveMipmapLevel(),r.getRenderTarget()];
    const shadow={...r.shadowMap}, n=passes.length;
    reflection.prepareTarget(r);
    assert.deepEqual([r.bound,r.getActiveCubeFace(),r.getActiveMipmapLevel(),r.getRenderTarget()],before);
    assert.deepEqual(r.shadowMap,shadow);
    assert.equal(passes.length,n);
    assert.equal(uniforms.uHarborReflection.value,texture);
  }
  function draw() {
    passes.length=0;
    reflection.renderWorld(r,scene,camera);
    assert.equal(r.bound,r.outer);
    assert.equal(r.xr.enabled,true);
    return [...passes,uniforms.uCreekVisibility.value,uniforms.uHarborProjection.value.toArray()];
  }
  function finish() {
    reflection.dispose(); water.geometry.dispose(); water.material.dispose(); r.outer.dispose();
    prepare();
    assert.equal(r.info.memory.textures,0);
    assert.equal(r.live.size,0);
  }
  return {r,reflection,camera,prepare,draw,finish};
}

const summary=[];
for (const profile of [[1920,1080,false,false,896],[1170,2532,true,false,384],[1529,853,false,true,1280]]) {
  const [x,y,compact,review,w]=profile, h=Math.round(w*y/x);
  const cold=fixture(x,y,compact,review), first=cold.draw(), second=cold.draw();
  assert.deepEqual(cold.r.allocations,[['bind',w,h]]);
  assert.equal(first[0],'shadow'); assert.equal(first[1][0],'mirror'); assert.equal(first[2],'main');
  assert.ok(first[3]>0); assert.equal(second[0][0],'mirror');
  cold.finish();
  const {r,reflection,prepare,draw,finish,camera}=fixture(x,y,compact,review);
  prepare(); prepare();
  assert.deepEqual(r.colours,[[0,34842,w,h]]);
  assert.deepEqual(r.depths,[[33190,w,h]]);
  assert.equal(r.target.samples,0);
  assert.equal(r.target.texture.generateMipmaps,false);
  assert.deepEqual(draw(),first);
  prepare(); assert.deepEqual(draw(),second);
  assert.deepEqual(r.allocations,[['prepare',w,h]]);
  r.size.set(x*2,y*2); prepare(); assert.deepEqual(draw(),second);
  assert.equal(r.live.size,3);
  r.size.set(1000,1000); prepare(); prepare(); draw();
  r.size.set(x,y); draw();
  assert.deepEqual(r.allocations,[['prepare',w,h],['prepare',w,w],['bind',w,h]]);
  r.lose(); reflection.releaseTarget(); reflection.releaseTarget(); prepare();
  assert.equal(r.live.size,0);
  r.restore(); r.shadowMap.needsUpdate=true;
  prepare(); assert.deepEqual(draw(),first);
  assert.deepEqual(r.allocations.slice(3),[['prepare',w,h]]);
  camera.position.y=-2; camera.updateMatrixWorld();
  assert.deepEqual(draw().slice(0,2),['main',0]);
  finish();
  summary.push({size:[w,h],initial:1,sameAspect:0,resize:1,restore:1});
}
{
  const {r,prepare,draw,finish}=fixture(1920,1080);
  const init=r.initRenderTarget;
  r.initRenderTarget=undefined; prepare(); r.initRenderTarget=init;
  r.xr.isPresenting=true; prepare(); r.xr.isPresenting=false;
  r.size.set(0,0); prepare(); r.size.set(1,8192); prepare(); r.size.set(1920,1080);
  assert.equal(r.allocations.length,0);
  r.interrupt(); prepare();
  assert.equal(r.live.size,0);
  assert.equal(r.info.memory.textures,0);
  assert.equal(draw()[1][0],'mirror');
  assert.deepEqual(r.allocations,[['prepare',896,504],['bind',896,504]]);
  finish();
}
console.log(JSON.stringify({profiles:summary,partialFailureRecovered:true}));
