// CPU-only. Exercise r170's real BatchedMesh, Reflector and shadow-camera
// math. Submission and depth candidate counts are not GPU time measurements.
import assert from 'node:assert/strict';
import * as T from 'three';
import {createWorldServer} from './world-test-server.mjs';

const vite = await createWorldServer();
const load = file => vite.ssrLoadModule('/world/render/'+file+'.ts');
const eye = new T.PerspectiveCamera(49,16/9,.5,1500);
const vp = new T.Matrix4(), frustum = new T.Frustum();
const look = (x,y,z,yaw,pitch=-.2,roll=0) => {
  eye.position.set(x,y,z);
  eye.rotation.set(pitch,yaw,roll,'YXZ');
  eye.updateMatrixWorld();
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse));
};
const view = {coordinateSystem:T.WebGLCoordinateSystem,sortObjects:true,xr:{isPresenting:false}};
// Count samples entering the expensive colour shader in a coarse software
// raster. Reject near-plane crossings on both paths; this probes only the
// static, tested subset of the city, not the browser's hardware early tests.
function overdrawProbe() {
  const w=96,h=54,pre=new Float64Array(w*h).fill(1),normal=new Float64Array(w*h).fill(1);
  const positions=new Map(),clip=new T.Matrix4(),v=new T.Vector4();
  let plain=0,primed=0;
  function draw(o,start,count,depth) {
    const {geometry:g,material:m}=o, attr=g.attributes.position;
    let p=positions.get(attr);
    if (!p) {
      clip.multiplyMatrices(vp,o.matrixWorld);
      p=new Float64Array(3*attr.count);
      for(let j=0;j<attr.count;j++) {
        v.set(attr.getX(j),attr.getY(j),attr.getZ(j),1).applyMatrix4(clip);
        p[3*j]=w*(.5+.5*v.x/v.w);
        p[3*j+1]=h*(.5+.5*v.y/v.w);
        p[3*j+2]=v.w>.5?v.z/v.w:2;
      }
      positions.set(attr,p);
    }
    const ix=g.index.array;
    for(let i=start;i<start+count;i+=3) {
      const a=3*ix[i],b=3*ix[i+1],c=3*ix[i+2];
      const za=p[a+2],zb=p[b+2],zc=p[c+2];
      if (Math.max(za,zb,zc)>1) continue;
      const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
      const det=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
      if(!det || (m.side===T.FrontSide&&det<0)) continue;
      const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))), x1=Math.min(w,Math.ceil(Math.max(ax,bx,cx)));
      const y0=Math.max(0,Math.floor(Math.min(ay,by,cy))), y1=Math.min(h,Math.ceil(Math.max(ay,by,cy)));
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++) {
        const u=((x+.5-ax)*(cy-ay)-(y+.5-ay)*(cx-ax))/det;
        const t=((y+.5-ay)*(bx-ax)-(x+.5-ax)*(by-ay))/det;
        if(u<0||t<0||u+t>1)continue;
        const z=za+u*(zb-za)+t*(zc-za), k=y*w+x;
        if(depth) {pre[k]=Math.min(pre[k],z+1e-5);continue;}
        if(z<=normal[k]){normal[k]=z;plain++;}
        if(z<=pre[k]){pre[k]=z;primed++;}
      }
    }
  }
  return {draw,finish(){
    assert.deepEqual(pre,normal,'early pass must preserve every final depth sample');
    return [plain,primed];
  }};
}

try {
  const {FrustumScheduler} = await load('FrustumScheduler');
  const {clipStaticRanges} = await load('clipStaticRanges');
  const {EarlyDepth,occluderFaces} = await load('earlyDepth');
  {
    const {FLAG,LEAF,CANOPY}=await load('marketCraft');
    const plane=new T.PlaneGeometry(4,4);
    plane.computeBoundingBox();
    const paint=new Uint8Array(16);
    plane.setAttribute('pigment',new T.BufferAttribute(paint,4,true));
    const index=plane.index.array;
    for(const kind of [FLAG,LEAF]) {
      for(let tip=0;tip<4;tip++) {
        paint.fill(CANOPY);
        paint[tip*4+3]=kind;
        const fixed=[];
        for(let i=0;i<6;i+=3) {
          const face=index.slice(i,i+3);
          if(!face.includes(tip)) fixed.push(...face);
        }
        assert.deepEqual([...occluderFaces(plane,4,12)],fixed.map(i=>i+12));
      }
      paint.fill(kind);
      assert.equal(occluderFaces(plane,4).length,0);
    }
    paint.fill(CANOPY);
    assert.deepEqual([...occluderFaces(plane,4)],[...index]);
    plane.dispose();
  }
  const {batchDistrict,disposeDistrictBatches} = await load('staticBatches');
  const {SunCascades,snapSunFocus} = await load('sunCascades');
  const {MarketTown} = await load('MarketTown');
  const {MacroContinentTerrain, PineAndCrystalGroves} = await load('macroTerrain');
  const {computeLook} = await load('look');
  const {attachHarborReflection} = await load('painterly/harborReflection');
  const {createReflectiveWater} = await load('ReflectiveWater');
  const {HighCastle} = await load('HighCastle');

  // Reflector may render inside a colour pass if the sun has pending work
  // on a different layer. Popping its camera must restore the primary pack.
  const {GroveDraws,groveTiles}=await load('groveTiles');
  {
    const scene=new T.Scene(), mirror=eye.clone(), primary=new GroveDraws(), nested=new GroveDraws();
    look(0,0,0,0,0);
    mirror.copy(eye);
    const source=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),2);
    source.setMatrixAt(0,new T.Matrix4().makeTranslation(1,0,-10));
    source.setMatrixAt(1,new T.Matrix4().makeTranslation(-1,0,-10));
    const {tiles}=groveTiles(source,1);
    scene.add(...tiles);
    tiles[1].layers.set(1);
    eye.layers.enable(1);
    const assertCounts=(camera,want)=>{
      for (const [i,tile] of tiles.entries()) {
        const args=[null,scene,camera,tile.geometry,tile.material,null];
        tile.onBeforeRender(...args);
        assert.equal(tile.count,want[i],'packed grove tile '+i+' submitted twice');
        tile.onAfterRender(...args);
        assert.equal(tile.count,1);
      }
    };
    for (const pass of [primary,nested]) {
      pass.begin();
      for(const tile of tiles)pass.collect(tile);
    }
    primary.pack(scene,eye);
    assertCounts(eye,[0,0]);
    nested.pack(scene,mirror);
    assertCounts(mirror,[0,1]);
    nested.restore(scene);
    assertCounts(eye,[0,0]);
    scene.overrideMaterial=source.material;
    nested.pack(scene,mirror);
    nested.restore(scene);
    assertCounts(eye,[0,0]);
    scene.overrideMaterial=null;
    primary.restore(scene);
    assertCounts(eye,[1,1]);
    assert.equal(scene.children.length,tiles.length);
    tiles[0].castShadow=true;
    tiles[1].receiveShadow=true;
    const visibility=()=>tiles.map(tile=>tile.visible);
    for (const [type,colourOnly,shown] of [
      [T.PCFShadowMap,false,[true,false]], [T.BasicShadowMap,false,[true,false]],
      [T.VSMShadowMap,false,[true,true]], [undefined,false,[true,true]],
      [T.VSMShadowMap,true,[false,false]], [T.PCFShadowMap,true,[false,false]],
    ]) {
      primary.pack(scene,eye,undefined,colourOnly,type);
      assert.deepEqual(visibility(),shown);
      nested.pack(scene,mirror,eye,true,type);
      assert.deepEqual(visibility(),[false,shown[1]]);
      nested.restore(scene);
      assert.deepEqual(visibility(),shown);
      primary.restore(scene);
      assert.deepEqual(visibility(),[true,true]);
      assertCounts(eye,[1,1]);
    }
    source.material.onBeforeRender=()=>{};
    primary.pack(scene,eye,undefined,true,T.PCFShadowMap);
    assert.deepEqual(visibility(),[true,true]);
    primary.restore(scene);
    eye.layers.disable(1);
    primary.dispose();nested.dispose();
    tiles.forEach(tile=>tile.dispose());
    source.geometry.dispose();source.material.dispose();source.dispose();
  }
  const scheduler = new FrustumScheduler();
  look(0,0,0,0,0);
  let mid=0,elapsed=0;
  for (let i=0;i<60;i++) {
    scheduler.beginFrame(eye);
    const opts={maxVisibleDist:250,maxActiveDist:215};
    const result=scheduler.evaluate('m',0,0,-158,1,1/60,opts);
    if (result.animateDt) mid++;
    elapsed+=result.animateDt;
    assert.equal(scheduler.evaluate('a',0,0,-30,1,1/60,opts).animateDt,1/60);
    assert.equal(scheduler.evaluate('b',0,0,8,1,1/60,opts).visible,true);
    assert.equal(scheduler.evaluate('c',0,0,28,1,1/60,opts).visible,false);
  }
  assert.equal(mid,20);
  assert(Math.abs(elapsed-1)<1e-8);

  // Separated, indexed intervals. The first is issued by Three itself.
  for (const ArrayType of [Uint16Array,Uint32Array]) {
    const geo = new T.BufferGeometry();
    geo.setIndex(new T.BufferAttribute(new ArrayType(24),1));
    geo.boundingBox = new T.Box3(new T.Vector3(-3,-3,-5),new T.Vector3(3,3,5));
    const mesh = new T.Mesh(geo);
    const blocks = Array.from({length:8},(_,i)=>({
      start:i*3,end:i*3+3,box:geo.boundingBox.clone().translate(new T.Vector3(0,0,i%2?20:-20)),
    }));
    clipStaticRanges(mesh,blocks);
    let multi=0;
    const renderer = {
      extensions:{has:()=>true,get:()=>({multiDrawElementsWEBGL(_mode,counts,j,_type,offsets,k,n) {
        assert.deepEqual([...counts.slice(j,j+n)],[3,3,3]);
        assert.deepEqual([...offsets.slice(k,k+n)].map(v=>v/ArrayType.BYTES_PER_ELEMENT),[6,12,18]);
        multi++;
      }})},
      getContext:()=>({}),info:{render:{triangles:1,calls:1}},
    };
    const args = [renderer,new T.Scene(),eye,geo,mesh.material,null];
    mesh.onBeforeRender(...args);
    assert.equal(geo.drawRange.count,3);
    mesh.onAfterRender(...args);
    assert.equal(geo.drawRange.count,Infinity);
    assert.equal(multi,1);
    assert.deepEqual(renderer.info.render,{triangles:4,calls:2});
    mesh.geometry.dispose();
    mesh.material.dispose();
  }

  // District geometry is local to its town, while ridges are in world space.
  // Only the bound outdoor camera can reject an otherwise visible batch entry.
  const {terrainPlane} = await load('terrainPlane');
  const {bindTerrainHorizon,horizonFor} = await load('terrainHorizon');
  let ridgeRays=0;
  for(const alongX of [false,true]) for(const sign of [-1,1]) {
    const point=(s,y,c=0)=>alongX ? new T.Vector3(sign*s,y,c) : new T.Vector3(c,y,sign*s);
    const world=new T.Scene(), land=new T.Group(), district=new T.Group();
    const axis=Array.from({length:51},(_,i)=>(i-25)*2);
    const ground=new T.Mesh(terrainPlane(100,100,axis,axis,undefined,
      (x,z)=>Math.abs(alongX?x:z)<5 ? 11 : 0));
    land.add(ground);
    world.add(land,district);
    district.position.copy(point(19,3,2));
    const paint=new T.MeshLambertMaterial();
    paint.customProgramCacheKey=()=>'market-pigments';
    const sites=[point(20,3),point(20,22)];
    for(const v of sites) {
      const local=v.clone().sub(district.position);
      district.add(new T.Mesh(new T.BoxGeometry(2,2,2).translate(...local.toArray()),paint));
    }
    for(const _ of batchDistrict(district)) { /* finish both entries */ }
    const town=district.children[0], camera=eye.clone();
    camera.position.copy(point(-20.25,5));
    camera.lookAt(point(20,12));
    camera.updateMatrixWorld(true);
    world.updateMatrixWorld(true);
    bindTerrainHorizon(camera,land);
    assert.equal(horizonFor(camera,town),undefined,'local bounds must never reach the world test');
    function draws(cam,expected) {
      world.updateMatrixWorld(true);
      town.onBeforeRender(view,world,cam,town.geometry,paint,null);
      assert.equal(town._multiDrawCount,expected);
      if (expected===1) assert.equal(town._multiDrawStarts[0],36*town.geometry.index.array.BYTES_PER_ELEMENT);
    }
    draws(camera,1);
    const caster=new T.Raycaster();
    for(const x of [-1.61,0,1.61]) for(const y of [-1.61,0,1.61]) for(const z of [-1.61,0,1.61]) {
      const ray=sites[0].clone().add(new T.Vector3(x,y,z)).sub(camera.position);
      caster.far=ray.length()-.001;
      caster.set(camera.position,ray.normalize());
      caster.near=camera.near/ray.dot(camera.getWorldDirection(new T.Vector3()));
      assert(caster.intersectObject(ground).length>0,'omitted district point has an open sight line');
      ridgeRays++;
    }
    draws(camera.clone(),2);
    const light=new T.OrthographicCamera(-40,40,40,-40,.1,120);
    light.position.copy(camera.position);
    light.quaternion.copy(camera.quaternion);
    light.updateMatrixWorld(true);
    town.onBeforeShadow(view,town,camera,light,town.geometry,paint,null);
    assert.equal(town._multiDrawCount,2);
    district.rotation.y=.01;draws(camera,2);
    district.rotation.y=0;district.scale.x=1.001;draws(camera,2);
    district.scale.x=1;ground.material.depthWrite=false;draws(camera,2);
    ground.material.depthWrite=true;draws(camera,1);
    disposeDistrictBatches(district);
    ground.geometry.dispose();ground.material.dispose();paint.dispose();
  }
  console.log('translated district',{ridgeRays});

  // Every dynamic footprint includes both the lit and vacated texels.
  for (const compact of [true,false]) {
    const scene=new T.Scene(), group=new T.Group(), sun=new T.DirectionalLight();
    group.add(sun,sun.target);
    sun.castShadow=true;
    sun.position.set(88,120,65);
    sun.shadow.mapSize.setScalar(compact ? 2048 : 4096);
    Object.assign(sun.shadow.camera,{left:-84,right:84,top:84,bottom:-84,near:20,far:340});
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.map=new T.WebGLRenderTarget(sun.shadow.mapSize.x,sun.shadow.mapSize.y);
    const cascades=new SunCascades(sun,group,compact);
    const actor = new T.Mesh(new T.BoxGeometry(1,2,1));
    actor.castShadow=true;
    scene.add(group,actor);
    const renderer = {extensions:{},shadowMap:{enabled:true,autoUpdate:false,needsUpdate:true}};
    const near = cascades.near.shadow;
    function draw(expectWide,expectNear) {
      scene.updateMatrixWorld(true);
      cascades.begin(renderer,eye);
      if (actor.visible) cascades.collect(actor,eye);
      cascades.finish(renderer);
      assert.equal(sun.shadow.needsUpdate,expectWide);
      assert.equal(near.needsUpdate,expectNear);
      if (sun.shadow.needsUpdate) sun.shadow.updateMatrices(sun);
      if (near.needsUpdate) near.updateMatrices(cascades.near);
      sun.shadow.needsUpdate=near.needsUpdate=renderer.shadowMap.needsUpdate=false;
    }
    draw(true,true);
    const fixed = near.matrix.clone();
    look(.001,0,.001,1);
    draw(false,false);
    assert.deepEqual(near.matrix.elements,fixed.elements);
    actor.position.set(1,0,-1);
    draw(true,true);
    const map=near.map, rect=map.scissor;
    const far=sun.shadow.map, patch=far.scissor;
    assert(far.scissorTest && patch.z*patch.w < far.width*far.height*.01);
    assert(map.scissorTest && rect.z*rect.w < map.width*map.height*.01);
    const area=rect.z*rect.w/(map.width*map.height);
    assert(near.getFrustum().intersectsObject(actor));
    for (const i of [0,1]) {
      const p=new T.Vector3(i,0,-i).applyMatrix4(near.matrix);
      assert(p.x*map.width>rect.x && p.x*map.width<rect.x+rect.z);
      assert(p.y*map.height>rect.y && p.y*map.height<rect.y+rect.w);
      const q=new T.Vector3(i,0,-i).applyMatrix4(sun.shadow.matrix);
      assert(q.x*far.width>patch.x && q.x*far.width<patch.x+patch.z);
      assert(q.y*far.height>patch.y && q.y*far.height<patch.y+patch.w);
    }
    actor.material.visible=false;
    draw(true,true);
    draw(false,false);
    actor.material.visible=true;
    draw(true,true);
    actor.material.needsUpdate=true;
    draw(true,true);
    actor.geometry.setDrawRange(0,12);
    draw(true,true);
    actor.geometry.index.needsUpdate=true;
    draw(true,true);
    draw(false,false);
    actor.visible=false;
    draw(true,true);
    draw(false,false);
    renderer.extensions={};
    draw(true,true);
    assert(!map.scissorTest && !far.scissorTest);
    const point=new T.Vector3(111.437,29.151,-68.133);
    snapSunFocus(point,point,sun.position,sun.shadow.camera.up,.03125,.03125);
    const basis=new T.Matrix4().lookAt(sun.position,new T.Vector3(),sun.shadow.camera.up);
    point.applyMatrix4(basis.transpose()).multiplyScalar(32);
    assert(Math.abs(Math.round(point.x)-point.x)<1e-8);
    assert(Math.abs(Math.round(point.y)-point.y)<1e-8);
    console.log('cascade',{compact,near:map.width,far:sun.shadow.mapSize.x,movingArea:area});
    cascades.dispose();
    sun.dispose();
    actor.geometry.dispose();
    actor.material.dispose();
    look(0,0,0,0,0);
  }

  for (const District of [MarketTown,HighCastle]) {
    const town = new District(false);
    const scene = new T.Scene();
    scene.add(town.group);
    scene.updateMatrixWorld(true);
    const before=town.group.children.slice();
    const triangles = list => list.reduce((sum,o)=>sum+(o.geometry.index?.count??0)*(o.count??1)/3,0);
    const total = triangles(before);
    const original=before.map(o=>o.geometry);
    for(const _ of batchDistrict(town.group)) { /* finish the staged build */ }
    assert.equal(triangles(town.group.children),total);
    const batched=town.group.children.filter(o=>o.isBatchedMesh);
    assert(batched.length>0);
    assert(town.group.children.length<before.length*.5);
    const entries=batched.reduce((n,b)=>n+b.instanceCount,0);
    assert.equal(entries+town.group.children.length-batched.length,before.length);
    const early = new EarlyDepth();
    let submitted=0,baseDraws=0,afterDraws=0,preTriangles=0,preDraws=0,plain=0,primed=0;
    const p=town.group.position;
    for(let i=0;i<16;i++) {
      look(p.x-(District===MarketTown?41:0),p.y+4,p.z+(District===MarketTown?0:58),i*Math.PI/8);
      town.update(.016,eye.position);
      scene.updateMatrixWorld(true);
      for(let j=0;j<before.length;j++) {
        const o=before[j];
        const sphere=original[j].boundingSphere;
        if (!sphere) original[j].computeBoundingSphere();
        if (o.visible && frustum.intersectsSphere(original[j].boundingSphere.clone().applyMatrix4(o.matrixWorld))) baseDraws++;
      }
      const samples=overdrawProbe(), colour=[];
      early.prepare(eye);
      for (const o of town.group.children) {
        early.collect(o);
        if (!o.visible || !frustum.intersectsObject(o)) continue;
        if (o.isBatchedMesh) {
          o.onBeforeRender(view,scene,eye,o.geometry,o.material,null);
          if (!o._multiDrawCount) continue;
          for(let j=0;j<o._multiDrawCount;j++) {
            const start=o._multiDrawStarts[j]/o.geometry.index.array.BYTES_PER_ELEMENT;
            const count=o._multiDrawCounts[j];
            assert(start>=0 && count>0 && start+count<=o.geometry.index.count);
            submitted+=count/3;
            colour.push([o,start,count]);
          }
        }
        afterDraws++;
      }
      early.render({...view,render() {
        for(const o of early.group.children) {
          const g=o.geometry, ids=g.index.array;
          assert(o.material.colorWrite===false && o.material.depthWrite===true);
          assert(ids.every(v=>v<g.attributes.position.count));
          samples.draw(o,0,g.drawRange.count,true);
          preTriangles += g.drawRange.count/3;
          preDraws++;
        }
      }},scene,eye);
      for(const [o,start,count] of colour) samples.draw(o,start,count,false);
      const [unprimed,withDepth]=samples.finish();
      plain+=unprimed;primed+=withDepth;
      assert.equal(scene.children.length,1);
    }
    assert(preTriangles>0 && preTriangles<total*16*.2);
    assert(submitted>0 && submitted<total*16);
    assert(afterDraws+preDraws < baseDraws);
    assert(primed<plain);
    console.log(town.group.name,{meshes:[before.length,town.group.children.length],total,entries,
      baseDraws,afterDraws,preDraws,preTriangles,submitted,plain,primed,views:16});
    early.dispose();
    disposeDistrictBatches(town.group);
    town.dispose();
  }
  // Run Reflector with a CPU renderer. Check random sample positions against
  // the real reflected projection and exact output scissor, including roll.
  const rect=new T.Vector4(), mirrorVP=new T.Matrix4(), worldVP=new T.Matrix4();
  let activeTarget=null, mirrors=0;
  const renderer={
    ...view,extensions:{},shadowMap:{enabled:false,autoUpdate:false,needsUpdate:false},
    capabilities:{maxTextureSize:4096},autoClear:true,
    state:{buffers:{depth:{setMask(){}}}},getRenderTarget:()=>activeTarget,
    setRenderTarget(value){activeTarget=value;},
    getDrawingBufferSize(out){return out.set(1920,1080);},
    render(scene,camera) {
      scene.onBeforeRender(this,scene,camera,activeTarget);
      if (activeTarget) {
        mirrors++;
        const rt=activeTarget;
        rect.copy(rt.scissor);
        rect.x/=rt.width;rect.y/=rt.height;rect.z/=rt.width;rect.w/=rt.height;
        mirrorVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      }
    },
  };
  const scene=new T.Scene(), root=new T.Group();
  const plane=new T.Mesh(new T.PlaneGeometry(1680,1392),new T.ShaderMaterial());
  plane.position.set(215,-1.35,0);
  const water=attachHarborReflection(plane,-1.35,false);
  root.add(plane);
  scene.add(root);
  scene.updateMatrixWorld();
  const {MAX_SWELL}=await load('stormSea');
  let samples=0,area=0,views=0,stormSamples=0;
  const p=new T.Vector3(), q=new T.Vector3();
  for (const [x,z,w,d,r,squall] of [
    [166,78,15,27,.056],[-118,12,54,54,.016],[224,-80,55,37,.1],
    [-118,12,54,54,.016,0],[-186,-20,54,54,.016,1],
  ]) {
    if (squall===undefined) delete plane.material.uniforms.uSquall;
    else plane.material.uniforms.uSquall={value:squall};
    for (let k=0;k<36;k++) {
      eye.setViewOffset(1920,1080,k%3===1?80:0,0,1920,1080);
      look(x+7*Math.cos(k),2+5*(k%3),z+20*Math.sin(k),k*.7,-.1-.14*(k%5),.06*Math.sin(k));
      worldVP.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse);
      const last=mirrors;
      water.renderWorld(renderer,scene,eye,false);
      assert.equal(activeTarget,null);
      if(mirrors>last) { area+=rect.z*rect.w;views++; }
      for(let i=0;i<43;i++)for(let j=0;j<51;j++) {
        const u=x+w*(i/21-1), v=z+d*(j/25-1);
        const wave=squall ? MAX_SWELL*(i%2===0 ? 1 : -1) : .035*Math.sin(i*12+j*.2);
        p.set(u,-1.35+wave,v).applyMatrix4(worldVP);
        if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1)continue;
        assert.equal(mirrors,last+1,'visible water skipped');
        q.set(u,-1.35,v).applyMatrix4(mirrorVP);
        for(const t of [-r,r]) {
          const sx=T.MathUtils.clamp(.5+.5*q.x+t,.002,.998);
          const sy=T.MathUtils.clamp(.5+.5*q.y+t,.002,.998);
          assert(sx>=rect.x && sx<=rect.x+rect.z && sy>=rect.y && sy<=rect.y+rect.w,
            'reflection crop missed a wave '+[sx,sy,...rect.toArray(),k]);
          samples++;
          if(squall) stormSamples++;
        }
      }
    }
  }
  assert(stormSamples>1000);
  plane.material.uniforms.uSquall.value=0;
  eye.clearViewOffset();
  for (const [x,y,z,pitch] of [[166,-2,78,0],[166,4,78,1],[0,5,0,0],[-92,12,6,1.1]]) {
    look(x,y,z,0,pitch);
    const last=mirrors;
    water.renderWorld(renderer,scene,eye,false);
    assert.equal(mirrors,last);
  }
  assert(samples>1000);
  console.log('mirror',{views,samples,stormSamples,area:area/views,skips:4});
  water.dispose();
  plane.material.dispose();plane.geometry.dispose();
  const independent=createReflectiveWater({width:12,height:12,deepColor:'#123456',shallowColor:'#226688'});
  independent.mesh.updateMatrixWorld(true);
  for(const [y,pitch,expected] of [[-2,.4,0],[5,1,0],[5,-.75,1]]) {
    look(0,y,5,0,pitch);
    const last=mirrors;
    independent.mesh.onBeforeRender(renderer,scene,eye,independent.mesh.geometry,independent.mesh.material,null);
    assert.equal(mirrors-last,expected);
  }
  independent.dispose();

  globalThis.window=new EventTarget();
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
  })})};
  const terrain=new MacroContinentTerrain(computeLook('light','start','rain'),true,false,false);
  const groves=new PineAndCrystalGroves(false);
  const forest=new T.Scene();
  forest.add(terrain.group,groves.group);
  forest.updateMatrixWorld(true);
  const river=forest.getObjectByName('continent-water');
  assert(river);
  const byView={};
  renderer.render=function(scene,camera) {
    scene.onBeforeRender(this,scene,camera,activeTarget);
    if (activeTarget) {
      const rt=activeTarget;
      byView.area+=rt.scissor.z*rt.scissor.w/(rt.width*rt.height);
      byView.mirrors++;
      return;
    }
    // Exercise both the prepared reflection path and the nested one.
    river.onBeforeRender(this,scene,camera,river.geometry,river.material,river.parent);
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse));
    scene.traverseVisible(o=>{
      if (!o.isInstancedMesh || o.frustumCulled&&!frustum.intersectsObject(o)) return;
      const packed=o.name==='visible-grove';
      if(!o.geometry.hasAttribute('dabSize'))return;
      if(packed) {
        byView.packedCalls++;
        byView.packedTrees+=o.count;
        byView.packedTris+=o.count*o.geometry.index.count/3;
      } else byView.emptyCallbacks++;
      const n=o.count;
      const args=[this,scene,camera,o.geometry,o.material,null];
      o.onBeforeRender(...args);
      if(!packed)assert.equal(o.count,0,'duplicate crowns');
      o.onAfterRender(...args);
      assert.equal(o.count,n);
    });
  };
  for (const [where,x,y,z] of [['rain-bridge',166,6,78],['harbor',-87,4,11],['flight',-53,45,200]]) {
    Object.assign(byView,{area:0,mirrors:0,originalCalls:0,packedCalls:0,originalTrees:0,packedTrees:0,originalTris:0,packedTris:0,emptyCallbacks:0});
    for(let i=0;i<24;i++) {
      look(x,y,z,i*Math.PI/12,-.22);
      scheduler.beginFrame(eye);
      groves.update(1/60,scheduler,false);
      // Record the original population before pack hides zero-count tiles.
      forest.traverseVisible(o=>{
        if(!o.isInstancedMesh || !o.geometry.hasAttribute('dabSize') ||
            o.frustumCulled && !frustum.intersectsObject(o))return;
        byView.originalCalls++;
        byView.originalTrees+=o.count;
        byView.originalTris+=o.count*o.geometry.index.count/3;
      });
      renderer.shadowMap.autoUpdate=(i%2===1);
      terrain.reflection.renderWorld(renderer,forest,eye,true);
      assert.equal(forest.children.length,2);
    }
    assert(byView.packedCalls>0 && byView.packedCalls<byView.originalCalls);
    assert(byView.emptyCallbacks<byView.originalCalls);
    assert(byView.packedTris<=byView.originalTris);
    assert.equal(byView.mirrors,where==='flight'?0:24);
    if (byView.mirrors) byView.area/=byView.mirrors;
    console.log(where,byView);
  }
  terrain.dispose();
  groves.dispose();
} finally {
  await vite.close();
}
