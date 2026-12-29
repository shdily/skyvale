// CPU only. node --single-threaded --experimental-transform-types scripts/qa-mirror-horizon.mjs [--world]
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import * as T from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

registerHooks({resolve(spec, context, next) {
  if (spec.startsWith('@/') || (spec.startsWith('.') && !spec.endsWith('.js') && context.parentURL?.includes('/src/'))) {
    const url = spec.startsWith('@/') ? new URL('../src/'+spec.slice(2),import.meta.url) : new URL(spec,context.parentURL);
    for (const suffix of ['.ts','/index.ts','']) {
      const file = new URL(url.href+suffix);
      if (existsSync(file)) return next(file.href,context);
    }
  }
  return next(spec,context);
}});
const { bindTerrainHorizon, mirrorHorizonFor, horizonFor } = await import('../src/world/render/terrainHorizon.ts');
const { passClip, setPassWindow } = await import('../src/world/render/passClip.ts');
const { sectorTerrain } = await import('../src/world/render/terrainSectors.ts');
const { axisLookup } = await import('../src/world/render/terrainSampler.ts');
const { groveTiles, GroveDraws } = await import('../src/world/render/groveTiles.ts');

const scene = new T.Scene(), root = new T.Group();
const camera = new T.PerspectiveCamera(49,16/9,.5,1500);
const reflector = new Reflector(new T.PlaneGeometry(1,1),{ multisample:0,clipBias:.0006 });
reflector.rotation.x = -Math.PI/2;
const mirror = reflector.camera;
const renderer = {
  xr:{},shadowMap:{},state:{buffers:{depth:{setMask(){}}}},
  getRenderTarget(){}, setRenderTarget(){}, render(){},
};
const cut = new T.Vector4();
const clip = new T.Matrix4(), visible = new T.Frustum(), main = new T.Frustum();
const plane = new T.PlaneGeometry(200,200,100,100);
plane.rotateX(-Math.PI/2);
const pos = plane.attributes.position;
for (let i=0; i<pos.count; ++i) {
  // A submerged eye, dry bank, second trough, then a ridge with an open notch.
  const x=pos.getX(i), z=pos.getZ(i), d=Math.hypot(x,z);
  const ridge=d>38 && d<54 && (Math.abs(z)>4 || x<0);
  const y=d<16 ? 6 : ridge ? 18+.35*Math.sin(z) : -9;
  pos.setY(i,y);
}
const land = new T.MeshLambertMaterial();
land.customProgramCacheKey=()=> 'painted-continent';
sectorTerrain(root,new T.Mesh(plane,land),32);
scene.add(root);
scene.updateMatrixWorld(true);
bindTerrainHorizon(camera,root);

// Independent triangle intersection oracle. Walk every cell crossed by the
// ray. A front-facing hit must survive the actual oblique depth clip.
function oracle(geometry) {
  const p=geometry.attributes.position, { widthSegments:w,heightSegments:h }=geometry.parameters;
  const xs=axisLookup(w,i=>p.getX(i)), zs=axisLookup(h,i=>p.getZ(i*(w+1)));
  const ray=new T.Ray(), a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3(), d=new T.Vector3();
  const contact=new T.Vector3(), ndc=new T.Vector3();
  return (eye,point,projection)=>{
    const dx=point.x-eye.x,dz=point.z-eye.z;
    const stepX=Math.sign(dx),stepZ=Math.sign(dz);
    ray.set(eye,ray.direction.subVectors(point,eye).normalize());
    const end=eye.distanceToSquared(point), depth=ndc.copy(point).applyMatrix4(projection).z;
    function hit(v0,v1,v2) {
      if (!ray.intersectTriangle(v0,v1,v2,true,contact) || eye.distanceToSquared(contact) >= end) return false;
      const z=ndc.copy(contact).applyMatrix4(projection).z;
      return z>=-1 && z<depth-2/65535;
    }
    let i=xs.cell(eye.x),j=zs.cell(eye.z);
    while (i>=0 && i<w && j>=0 && j<h) {
      const k=j*(w+1)+i;
      a.fromBufferAttribute(p,k); b.fromBufferAttribute(p,k+w+1);
      c.fromBufferAttribute(p,k+w+2); d.fromBufferAttribute(p,k+1);
      if (hit(a,b,d) || hit(b,c,d)) return true;
      const tx=dx ? (xs.axis[i+(dx>0?1:0)]-eye.x)/dx : Infinity;
      const tz=dz ? (zs.axis[j+(dz>0?1:0)]-eye.z)/dz : Infinity;
      if (Math.min(tx,tz)>1) break;
      if (tx<=tz) i+=stepX;
      if (tz<=tx) j+=stepZ;
    }
    return false;
  };
}

const checkRay=oracle(plane);
const point=new T.Vector3(), center=new T.Vector3();
let tests=0, hidden=0, checked=0, offscreen=0, fallback=0, notch=0;
function verify(horizon,box,eye,frustum,matrix,intersects) {
  ++tests;
  if (!horizon?.hides(box)) return false;
  ++hidden;
  box.getCenter(center);
  for (let i=0; i<=14; ++i) {
    if (i<8) point.set(i&1 ? box.max.x : box.min.x,i&2 ? box.max.y : box.min.y,i&4 ? box.max.z : box.min.z);
    else {
      point.copy(center);
      if (i<14) point.setComponent((i-8)>>1, (i&1 ? box.max : box.min).getComponent((i-8)>>1));
    }
    if (!frustum.containsPoint(point)) continue;
    ++checked;
    assert.ok(intersects(eye,point,matrix),'visible sample lost behind an unproven ridge');
  }
  return true;
}
function view(level,height,yaw,pitch,roll) {
  camera.position.set(.73,level+height,-.36);
  camera.rotation.set(pitch,yaw,roll,'YXZ');
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  reflector.position.y=level;
  reflector.updateMatrixWorld();
  reflector.onBeforeRender(renderer,null,camera);
  const inverse=mirror.projectionMatrixInverse.clone();
  setPassWindow(mirror,cut,896,504);
  visible.setFromProjectionMatrix(passClip(clip,mirror));
  main.setFromProjectionMatrix(passClip(new T.Matrix4(),camera));
  const horizon=mirrorHorizonFor(scene,camera,mirror,visible);
  assert.ok(mirror.projectionMatrixInverse.equals(inverse));
  assert.equal(horizonFor(mirror,root.children[0]),undefined);
  if (!horizon) ++fallback;
  return horizon;
}

const extent=new T.Vector3(2,4,2);
for (let k=0;k<360;k++) {
  const yaw=T.MathUtils.degToRad(k);
  const targets=[];
  for (const offset of [-.45,-.17,0,.23,.49]) for (const y of [1,6,12,21,39]) {
    const angle=yaw+offset;
    targets.push(new T.Box3().setFromCenterAndSize(
      new T.Vector3(-76*Math.sin(angle),y,-76*Math.cos(angle)),extent));
  }
  for (let j=0;j<8;j++) {
    const level=[-4.14,-1.35,0,1.44,6][(k+j)%5];
    const height=[.001,.14,.5,3,8,16][(k+2*j)%6];
    camera.aspect=[9/16,1,16/9,32/9][(k+j)%4];
    camera.fov=[36,49,78][(k+j)%3];
    camera.near=[.05,.5,2][k%3];
    camera.filmOffset=k%9-4;
    const pitch=T.MathUtils.degToRad([-89,-50,-19,-5,0,19,50,89][j]);
    const roll=T.MathUtils.degToRad((k*17+j*13)%360);
    cut.set(k%2?64:0,k%2?27:0,k%2?768:896,k%2?321:504);
    const horizon=view(level,height,yaw,pitch,roll);
    for (const box of targets) {
      if (!visible.intersectsBox(box)) continue;
      if (!main.intersectsBox(box)) ++offscreen;
      verify(horizon,box,mirror.position,visible,clip,checkRay);
    }
  }
}
assert.ok(hidden>250 && checked>1000 && offscreen>100 && fallback>0);

camera.aspect=16/9; camera.fov=49; camera.filmOffset=0; camera.near=.5;
cut.set(0,0,896,504);
const blocked=new T.Box3().setFromCenterAndSize(new T.Vector3(-76,8,0),extent);
const gap=new T.Box3().setFromCenterAndSize(new T.Vector3(76,8,0),extent);
let horizon=view(-1.35,3,-Math.PI/2,-.14,0);
assert.ok(visible.intersectsBox(gap));
assert.ok(horizon && !horizon.hides(gap));
assert.ok(!checkRay(mirror.position,gap.getCenter(point),clip));
++notch;
horizon=view(-1.35,3,Math.PI/2,-.14,0);
assert.ok(visible.intersectsBox(blocked));
assert.ok(verify(horizon,blocked,mirror.position,visible,clip,checkRay));
const prep=()=>mirrorHorizonFor(scene,camera,mirror,visible);
const sector=root.children[1];
for (const [object,key,value] of [[land,'transparent',true],[land,'depthWrite',false],[land,'wireframe',true],
  [land,'side',T.BackSide],[sector,'visible',false],[scene,'overrideMaterial',land],
  [sector.geometry.drawRange,'count',0],[mirror.projectionMatrix.elements,14,NaN],
  [mirror.matrixWorldInverse.elements,12,100],[mirror.projectionMatrix.elements,6,1e6]]) {
  const saved=object[key]; object[key]=value;
  assert.equal(prep(),undefined); object[key]=saved;
}
assert.ok(prep());

const tile = new T.InstancedMesh(new T.BoxGeometry(2,4,2),new T.MeshLambertMaterial(),1);
tile.setMatrixAt(0,new T.Matrix4().makeTranslation(-76,8,0));
groveTiles(tile,Infinity);
scene.add(tile);
const draws=new GroveDraws();
draws.begin();draws.collect(tile);
function packed(primary) {
  draws.pack(scene,mirror,primary);
  let total=0;
  scene.traverseVisible(node=>{if(node.name==='visible-grove') total+=node.count;});
  draws.restore(scene);
  assert.equal(tile.count,1);
  return total;
}
assert.equal(packed(),1);
assert.equal(packed(camera),0);
sector.visible=false;
assert.equal(packed(camera),1);
sector.visible=true;
assert.equal(packed(camera),0);
assert.equal(packed(),1);
draws.dispose();
reflector.geometry.dispose();
reflector.dispose();
console.log(JSON.stringify({views:360*8,tests,hidden,checked,offscreen,fallback,notch}));

// Inject failures into both render orders, including the gap between the
// source's zero-count callback and onAfterRender. Then redraw the same pose.
{
  const { attachHarborReflection }=await import('../src/world/render/painterly/harborReflection.ts');
  const world=new T.Scene(), group=new T.Group(), eye=new T.PerspectiveCamera(49,16/9,.5,1500);
  eye.position.set(144.56,3.24,78.74);
  eye.lookAt(155.75,2.34,78.74);
  eye.viewport=new T.Vector4(7,5,101,71);
  eye.layers.enable(1);
  eye.updateMatrixWorld();
  const water=new T.Mesh(new T.PlaneGeometry(1680,1392),new T.ShaderMaterial());
  water.position.set(215,-1.35,0);
  const reflection=attachHarborReflection(water,-1.35,false), uniforms=water.material.uniforms;
  group.add(water); world.add(group);
  const box=new T.BoxGeometry(), paint=new T.MeshLambertMaterial();
  const sources=Array.from({length:5},(_,i)=>{
    const mesh=new T.InstancedMesh(box,paint,1);
    mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(170+i,3,78));
    mesh.castShadow=i!==4;
    groveTiles(mesh,Infinity);
    world.add(mesh);
    return mesh;
  });
  sources[1].add(new T.Group());
  const hook=sources[2].onBeforeRender;
  sources[2].onBeforeRender=function(...args){hook.apply(this,args);};
  sources[3].visible=false;
  sources[4].layers.set(1);
  world.updateMatrixWorld();
  const children=world.children.slice(), before=world.onBeforeRender;
  const outer=new T.WebGLRenderTarget(101,71);
  const signal=new Error('mirror failure probe');
  let current=outer,face=0,mip=0,viewport,fail,skip,virtual,attempts=0;
  const pages=()=>{
    const entries=[];
    world.traverseVisible(o=>{
      if (o.name==='visible-grove') entries.push([...o.instanceMatrix.array.slice(0,o.count*16)]);
    });
    return entries;
  };
  let reflected,primary,nestedPrimary;
  const cpu={xr:{enabled:true},shadowMap:{enabled:true,autoUpdate:false,needsUpdate:false,type:T.PCFShadowMap},
    state:{buffers:{depth:{setMask(){}}},viewport(v){viewport=v;}},
    getRenderTarget(){return current;}, getActiveCubeFace(){return face;}, getActiveMipmapLevel(){return mip;},
    setRenderTarget(t,f=0,m=0){current=t; face=f; mip=m; viewport=null;},
    getDrawingBufferSize(v){v.set(1920,1080);},
    render(s,c) {
      s.onBeforeRender(this,s,c);
      if (c===eye) {
        // The non-caster belongs only to the primary layer. A nested mirror
        // must not re-enable it when restoring its own temporary visibility.
        const show=[this.shadowMap.autoUpdate || this.shadowMap.needsUpdate,true,true,false,false];
        assert.deepEqual(sources.map(o=>o.visible),show);
        primary??=pages();
        assert.deepEqual(pages(),primary);
        water.onBeforeRender(this,s,c,water.geometry,water.material,null);
        assert.deepEqual(pages(),primary);
        assert.deepEqual(sources.map(o=>o.visible),show);
        return;
      }
      virtual=c;
      attempts++;
      assert.equal(this.xr.enabled,false);
      assert.equal(this.shadowMap.autoUpdate,false);
      assert.notEqual(current,outer);
      assert.equal(water.visible,false);
      assert.deepEqual(sources.map(o=>o.visible),[!skip,true,true,false,!nestedPrimary]);
      reflected??=pages();
      assert.deepEqual(pages(),reflected);
      if (fail) {
        if (!skip) {
          const source=sources[0];
          source.onBeforeRender(this,s,c,box,paint,null);
          assert.equal(source.count,0);
        }
        this.shadowMap.needsUpdate=false;
        throw signal;
      }
    },
  };
  function submit(nested,pending,hide,inject=false) {
    skip=hide; fail=inject; nestedPrimary=nested;
    cpu.shadowMap.autoUpdate=nested;
    cpu.shadowMap.needsUpdate=pending;
    face=inject?3:0; mip=inject?1:0;
    const attempt=attempts;
    const render=()=>reflection.renderWorld(cpu,world,eye);
    if (inject) assert.throws(render,e=>e===signal);
    else render();
    assert.equal(attempts,attempt+1);
    assert.equal(current,outer);
    assert.equal(face,inject?3:0); assert.equal(mip,inject?1:0);
    assert.equal(viewport,eye.viewport);
    assert.equal(cpu.xr.enabled,true);
    assert.equal(cpu.shadowMap.autoUpdate,nested);
    assert.equal(cpu.shadowMap.needsUpdate,pending);
    assert.equal(world.onBeforeRender,before);
    assert.equal(water.visible,true);
    assert.deepEqual(world.children,children);
    assert.ok(sources.every(o=>o.count===1));
    assert.deepEqual(sources.map(o=>o.visible),[true,true,true,false,true]);
    if (inject) {
      for (const key of ['uHarborVisibility','uCreekVisibility','uLakeVisibility']) assert.equal(uniforms[key].value,0);
      const raw=new T.Matrix4().multiplyMatrices(virtual.projectionMatrix,virtual.matrixWorldInverse);
      assert.ok(passClip(new T.Matrix4(),virtual).equals(raw));
    } else assert.ok(uniforms.uCreekVisibility.value>0);
  }
  submit(false,false,false);       // first mirror, original casters retained
  submit(false,false,true);        // prepared, colour only
  submit(true,false,true);         // nested, colour only
  submit(false,true,false);        // pending shadow
  submit(false,true,false,true);   // skipped onAfterRender
  submit(false,false,false);       // first retry is conservative
  submit(true,false,true,true);    // nested failure after suppressing originals
  submit(true,false,false);
  submit(true,false,true);
  assert.equal(primary.flat().length,4*16);
  assert.equal(reflected.flat().length,3*16);
  console.log(JSON.stringify({attempts,failuresRecovered:2,primary:4,mirror:3}));
  reflection.dispose(); outer.dispose();
  for (const o of sources) o.dispose();
  box.dispose();paint.dispose();water.geometry.dispose();water.material.dispose();
}

if (process.argv.includes('--world')) {
  const macro=await import('../src/world/render/macroTerrain.ts');
  const { computeLook }=await import('../src/world/render/look.ts');
  const { terrainSampler }=await import('../src/world/render/terrainSampler.ts');
  const { FrustumScheduler }=await import('../src/world/render/FrustumScheduler.ts');
  const { GroundTravelController }=await import('../src/world/render/GroundTravelController.ts');
  const terrain=new macro.MacroContinentTerrain(computeLook('light','start','rain'),false,false,false);
  const geometry=terrain.group.children[0].geometry;
  const ground=terrainSampler(geometry,macro.sampleContinentHeight), intersects=oracle(geometry);
  const water=terrain.group.getObjectByName('continent-water'), u=water.material.uniforms;
  const world=new T.Scene(), follow=new T.PerspectiveCamera(49,16/9,.5,1500);
  follow.layers.enable(1);
  globalThis.window=new EventTarget();
  window.matchMedia=()=>({matches:false}); window.innerWidth=1920; window.innerHeight=1080;
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
  })})};
  const grove=new macro.PineAndCrystalGroves(false,[],ground);
  world.add(terrain.group,grove.group);
  world.updateMatrixWorld();
  bindTerrainHorizon(follow,terrain.group);
  const move=new GroundTravelController({camera:follow,domElement:new EventTarget(),reduceMotion:false,
    visibleGround:ground,trunkLimit:(eye,boom)=>grove.trunkLimit(eye,boom),
    groveTop:(x,z,pad)=>grove.obstacleTop(x,z,pad)});
  const scheduler=new FrustumScheduler(), trees=new GroveDraws();
  const always={hides:()=>true}, totals=[];
  let rt, reflected, passes=[], audit;
  const submitted=new T.Frustum(), vp=new T.Matrix4();
  const cpu={...renderer,shadowMap:{enabled:true,autoUpdate:false,needsUpdate:false,type:T.PCFShadowMap},
    getRenderTarget(){return rt??null;}, setRenderTarget(t){rt=t;},
    getDrawingBufferSize(size){size.set(1920,1080);},
    render(s,c) {
      s.onBeforeRender(this,s,c);
      let count=0, tris=0, empty=0, originals=0, casters=0;
      const pages=[];
      const pending=this.shadowMap.autoUpdate || this.shadowMap.needsUpdate;
      if (audit) {
        submitted.setFromProjectionMatrix(vp.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse));
        for(const {tile} of trees.visible) {
          if (!c.layers.test(tile.layers)) continue;
          // Shadow cameras use different frusta. All original casters must
          // survive a pending PCF refresh, including those behind the eye.
          if(pending && tile.castShadow) assert.ok(tile.visible && tile.count===tile.instanceMatrix.count);
          if(tile.frustumCulled && !submitted.intersectsObject(tile))continue;
          originals++;
          if(tile.castShadow)casters++;
        }
      }
      s.traverseVisible(o=>{
        if(o.name==='visible-grove'){
          count+=o.count;
          tris+=o.count*o.geometry.index.count/3;
          if (audit) pages.push([o.geometry.id,o.material.id,o.instanceMatrix.array.slice(0,16*o.count),
            o.instanceColor?.array.slice(0,3*o.count)]);
        } else if (audit && o.isInstancedMesh && c.layers.test(o.layers) &&
            (!o.frustumCulled || submitted.intersectsObject(o)) && o.material.visible) {
          // Three's submission list uses the full oblique frustum, not the
          // smaller scissor. Count CPU callbacks before the WebGL zero guard.
          const n=o.count;
          o.onBeforeRender(this,s,c,o.geometry,o.material,null);
          if (o.count===0) ++empty;
          o.onAfterRender(this,s,c,o.geometry,o.material,null);
          assert.equal(o.count,n);
        }
      });
      if (audit) {
        assert.equal(empty,pending ? casters : 0);
        audit.push({empty,originals,pages});
      }
      // Match r170. A prepared mirror consumes an explicit PCF refresh.
      this.shadowMap.needsUpdate=false;
      passes.push([c===follow?'main':'mirror',count,tris]);
      if (c!==follow) reflected=c;
      else if (this.shadowMap.autoUpdate) water.onBeforeRender(this,s,c,water.geometry,water.material,null);
    },
  };
  tests=hidden=checked=offscreen=0;
  for (const [name,x,z,yaw,tilt,zoom] of [['bridge',154.5,78,-Math.PI/2,.11,10],
    ['lake',224,-41.5,-.19,.11,10],['bay',-110,4,1.57,.11,10],['storm',-190,-15,1.48,.25,9]]) {
    for (let j=0;j<30;j++) {
      u.uWetnessAmount.value=[.94,1,0][j%3]; u.uSquall.value=name==='storm'?1:0;
      u.uFoot.value.set(224,-1.35,-42,1);
      for (const wave of u.uStrokes.value) wave.set(224,-42,.04,1.25);
      move.placeAt(x,z,yaw+(j?(j-15)*.2089:0));
      move.setCameraView(tilt+(j%4)*.08,zoom);
      follow.updateMatrixWorld(); scheduler.beginFrame(follow);
      grove.update(1/60,scheduler,false); terrain.update(1/60,follow.position);
      world.updateMatrixWorld();
      const children=world.children.length;
      passes=[]; reflected=undefined; audit=j===0?[]:null;
      if(audit) {
        trees.begin();
        world.traverseVisible(o=>{if(o.isInstancedMesh)trees.collect(o);});
      }
      cpu.shadowMap.autoUpdate=false;
      cpu.shadowMap.needsUpdate=!!audit;
      terrain.reflection.renderWorld(cpu,world,follow);
      cpu.shadowMap.autoUpdate=true;
      cpu.shadowMap.needsUpdate=false;
      terrain.reflection.renderWorld(cpu,world,follow);
      assert.equal(world.children.length,children);
      assert.deepEqual(passes[0],passes[3]);
      assert.deepEqual(passes[1],passes[2]);
      assert.ok(reflected);
      visible.setFromProjectionMatrix(passClip(clip,reflected));
      main.setFromProjectionMatrix(passClip(new T.Matrix4(),follow));
      const proof=mirrorHorizonFor(world,follow,reflected,visible);
      assert.ok(proof);
      trees.begin();
      world.traverseVisible(o=>{if(o.isInstancedMesh)trees.collect(o);});
      let count=0, tris=0;
      for (const {tile,boxes} of trees.visible) {
        if (!reflected.layers.test(tile.layers) || !visible.intersectsBox(tile.boundingBox)) continue;
        const test=proof.hides(tile.boundingBox)?always:proof;
        for (const box of boxes) {
          if (!visible.intersectsBox(box)) continue;
          count++; tris+=tile.geometry.index.count/3;
          if (!main.intersectsBox(box)) ++offscreen;
          verify(test,box,reflected.position,visible,clip,intersects);
        }
      }
      if (!j) {
        assert.ok(passes[0][1]<count && passes[0][2]<tris);
        assert.deepEqual(audit[0].pages,audit[3].pages);
        assert.deepEqual(audit[1].pages,audit[2].pages);
        assert.ok(audit[0].empty<audit[0].originals && audit[1].empty===0 && audit[3].empty===0);
        totals.push({name,count,tris,kept:passes[0].slice(1),
          zero:[audit[0].originals+audit[1].originals,audit[0].empty+audit[1].empty],
          draws:audit[3].pages.length});
      }
    }
  }
  assert.ok(checked>100000 && offscreen>1000);
  console.log(JSON.stringify({views:120,tests,hidden,checked,offscreen,totals}));
  audit=null;
  await shorelineQA(world,follow,terrain,water,macro.WATER_LEVEL,move,intersects);
  trees.dispose(); grove.dispose(); terrain.dispose();
}

// Independent oracle for the primary pass. For each pixel ray intersect the
// whole water column between BOTH wave extrema, including dry atlas cells.
// The mirror samples the mean plane. Its V is fractional-linear along this
// segment, so checking the two endpoints covers every phase in between.
async function shorelineQA(world,follow,terrain,water,L,move,intersects) {
  const { ReflectionWindow,waterFootprint }=await import('../src/world/render/reflectionWindow.ts');
  const { Shoreline }=await import('../src/world/render/shoreline.ts');
  const { MAX_SWELL }=await import('../src/world/render/stormSea.ts');
  const u=water.material.uniforms, ground=terrain.group.children[0];
  const bounds=new T.Box3(new T.Vector3(-625.4,L-.4,-696.4),new T.Vector3(-61.6,L+.4,120.4));
  const cells=waterFootprint(water,bounds,L,40);
  const crop=new ReflectionWindow(), cut=new Shoreline(cells,L);
  const target=new T.WebGLRenderTarget(896,504);
  const vp=new T.Matrix4(), a=new T.Vector3(), b=new T.Vector3(), d=new T.Vector3();
  const uv=new T.Vector4();
  let width=1920,height=1080, mirror, seen, frames=0, pixels=0, blocked=0, clipped=0;
  const cpu={...renderer,shadowMap:{autoUpdate:false},
    state:{...renderer.state,viewport(){}},
    getDrawingBufferSize(size){size.set(width,height);},
    setRenderTarget(t){if(t?.scissor) seen=t;}, render(s,c){if(c!==follow) mirror=c;},
  };
  function draw() {
    follow.updateMatrixWorld();
    seen=undefined;
    water.onBeforeRender(cpu,world,follow,water.geometry,water.material,null);
    if (!seen) return;
    ++frames;
    target.setSize(seen.width,seen.height);
    crop.begin(follow,L);
    assert.ok(crop.includeBay(cells,u.uSquall.value>.001 ? MAX_SWELL : undefined));
    crop.write(target);
    const before=target.scissor.clone(), after=seen.scissor;
    assert.equal(after.x,before.x); assert.equal(after.z,before.z);
    assert.equal(after.y+after.w,before.y+before.w);
    assert.ok(after.y>=before.y && after.w>0);
    if (after.y>before.y) ++clipped;
    return {before,after:after.clone()};
  }
  function retained() {
    const {before,after}=draw();
    assert.ok(before.equals(after),'uncertain depth must retain the entire original window');
  }
  function checkPixels(stride,sx=.5,sy=.5) {
    const {before,after}=draw()??{};
    if (!before || after.y===before.y) return;
    const p=follow.projectionMatrix.elements, m=follow.matrixWorld.elements, eye=follow.position;
    vp.multiplyMatrices(follow.projectionMatrix,follow.matrixWorldInverse);
    const projection=u.uHarborProjection.value;
    const lookup=q=>{
      uv.set(q.x,-q.z,0,1).applyMatrix4(projection);
      return uv.w>0 ? uv.y/uv.w : 0;
    };
    for (let j=0;j<height;j+=stride) for (let i=0;i<width;i+=stride) {
      ++pixels;
      const x=(2*(i+sx)/width-1+p[8])/p[0], y=(2*(j+sy)/height-1+p[9])/p[5];
      d.set(m[0]*x+m[4]*y-m[8],m[1]*x+m[5]*y-m[9],m[2]*x+m[6]*y-m[10]);
      if (d.y>=0) continue;
      const start=Math.max(follow.near,(L+.03528-eye.y)/d.y);
      const end=Math.min(follow.far,(L-.03528-eye.y)/d.y);
      if (start>end) continue;
      a.copy(eye).addScaledVector(d,start); b.copy(eye).addScaledVector(d,end);
      if (Math.min(a.x,b.x)>-62 || Math.max(a.x,b.x)<-625 ||
          Math.min(a.z,b.z)>120 || Math.max(a.z,b.z)<-696) continue;
      const low=T.MathUtils.clamp(Math.min(lookup(a),lookup(b))-.22*.074,.002,.998);
      if (Math.floor(low*seen.height-.5)>=after.y) continue;
      ++blocked;
      if (!intersects(eye,a,vp)) assert.fail('uncovered first bilinear tap at '+[i,j,eye.toArray(),a.toArray(),after.y]);
    }
  }
  u.uSquall.value=0;
  move.restoreGroundPosition(-65,-18,1.51);
  move.frameHallEntrance(-.15,9.7,true);
  world.updateMatrixWorld();
  // A weather transition can leave the refined topology selected until
  // terrain.update. Refuse to assume the calm triangle slopes in that gap.
  if (water.geometry.drawRange.start) retained();
  terrain.update(0,follow.position);
  const opening=draw(), pose=follow.clone();
  assert.equal(opening.before.w,260);
  assert.ok(opening.after.y>=50 && opening.after.y<100);
  assert.ok(mirror && seen.scissorTest);
  checkPixels(1);
  assert.ok(blocked>100000);
  for (const x of [.001,.999]) for (const y of [.001,.999]) checkPixels(4,x,y);
  for (const wave of [1e-8,.000999,.001,.001001,.12,.5,1]) {
    u.uSquall.value=wave; terrain.update(0,follow.position); retained();
  }
  u.uSquall.value=0;
  retained();
  terrain.update(0,follow.position);
  const originalFog=world.fog;
  world.fog=new T.FogExp2(0x554433,.2);
  for (const wet of [0,.4,1]) {
    u.uWetnessAmount.value=wet;
    assert.ok(draw().after.equals(opening.after));
  }
  world.fog=originalFog;
  const sector=terrain.group.children[1];
  for (const [o,k,v] of [[ground.material,'depthWrite',false],[ground.material,'transparent',true],
    [ground.material,'side',T.BackSide],[sector,'visible',false],[sector.geometry.drawRange,'count',0],
    [world,'overrideMaterial',ground.material],[sector.matrixWorld.elements,12,1],[water.material,'depthTest',false],
    [water.matrixWorld.elements,13,L+.001],[water.geometry.drawRange,'start',3],
    [ground.geometry.attributes.position,'version',1],[ground.geometry.index,'version',1],
    [follow.projectionMatrixInverse.elements,0,999],[follow,'viewport',new T.Vector4(0,0,100,100)],
    [cpu,'clippingPlanes',[new T.Plane()]],[cpu,'xr',{isPresenting:true}],
    [cpu,'capabilities',{reverseDepthBuffer:true}],[cpu,'getRenderTarget',()=>({depthBuffer:false})]]) {
    const saved=o[k];o[k]=v;retained();o[k]=saved;
  }
  assert.ok(draw().after.equals(opening.after));
  follow.position.set(-78,6.4,29);follow.lookAt(-147,1,14);
  retained();
  for (const size of [[390,844],[844,390],[640,640],[2560,1080],[1920,1080]]) {
    [width,height]=size;
    follow.copy(pose);follow.aspect=width/height;follow.updateProjectionMatrix();
    checkPixels(2);
    for (let i=-3;i<=3;i++) {
      follow.quaternion.copy(pose.quaternion);
      follow.rotateZ(.073*i); follow.rotateY(-.02*i); follow.rotateX(.03*i);
      follow.filmOffset=i; follow.updateProjectionMatrix();
      checkPixels(6);
    }
    for(let i=0;i<36;i++) {
      follow.position.copy(pose.position);
      follow.position.y=L+[.001,.14,.3,3,7.54,20][i%6];
      follow.rotation.set((i%5-2)*.27,i*Math.PI/18,(i%11)*.37,'YXZ');
      follow.filmOffset=i%7-3;follow.fov=[36,49,78][i%3];
      follow.near=[.05,.5,2][i%3];follow.updateProjectionMatrix();
      checkPixels(11);
    }
  }
  for (const x of [-48.001,-51,-54,-58,-61.99,-62,-62.01,-69,-76,-93,-110]) {
    follow.copy(pose);follow.position.x=x;
    checkPixels(6);
    follow.position.y=L+.001;
    const low=draw();
    if (low) assert.ok(low.after.equals(low.before));
  }
  follow.copy(pose);follow.updateMatrixWorld();
  assert.ok(draw().after.equals(opening.after));
  const elapsed=[];
  for(let i=0;i<100;++i) {
    follow.position.x+=i%2?-.002:.002; follow.updateMatrixWorld();
    crop.begin(follow,L);crop.includeBay(cells);crop.write(target);
    const start=performance.now();
    cut.trim(world,follow,water,target,width,height);
    elapsed.push(performance.now()-start);
    assert.ok(target.scissor.y>=50);
  }
  elapsed.sort((a,b)=>a-b);
  const {before,after}=opening;
  console.log(JSON.stringify({shoreline:{frames,clipped,pixels,blocked,before:before.toArray(),after:after.toArray(),
    savedPixels:before.z*(before.w-after.w),medianMs:elapsed[50],p95Ms:elapsed[95]}}));
  target.dispose();
}
