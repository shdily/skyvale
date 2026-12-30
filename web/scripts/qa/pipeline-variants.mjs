// CPU only. node --single-threaded --experimental-transform-types scripts/qa/pipeline-variants.mjs
import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as T from 'three';
import { WebGLRenderStates } from 'three/src/renderers/webgl/WebGLRenderStates.js';
import { WebGLPrograms } from 'three/src/renderers/webgl/WebGLPrograms.js';

const root=new URL('../../',import.meta.url);
registerHooks({resolve(id,ctx,next) {
  if (id.startsWith('@/') || id.startsWith('.') && ctx.parentURL?.startsWith(root.href)) {
    const file=id.startsWith('@/')?new URL('src/'+id.slice(2)+'.ts',root):new URL(id+'.ts',ctx.parentURL);
    if (existsSync(file)) return next(file.href,ctx);
  }
  return next(id,ctx);
},load(url,ctx,next){
  // Reuse the two real generators without making them public entry points.
  const hooks=url.endsWith('/waysideWonders.ts')?'windRibbons,windPaint':
    url.endsWith('/painterly/grass.ts')?'createLayer':null;
  if(!hooks)return next(url,ctx);
  return {shortCircuit:true,format:'module',source:stripTypeScriptTypes(
    readFileSync(new URL(url),'utf8')+'\nexport {'+hooks+'};',{mode:'transform'})};
}});
const {PipelineWarmup}=await import('@/world/render/painterly/pipelineWarmup');
const {GoldenKnowledgeRoads}=await import('@/world/render/macroTerrain');
const {HabitatTrails}=await import('@/world/render/HabitatTrails');
const {FieldRig}=await import('@/world/render/roamingRig');
const {patchPainterlyAir}=await import('@/world/render/painterly/globalAir');
const {WeatherSystem}=await import('@/world/render/WeatherSystem');
const {createDabs,createCrownMaterial,createCrownDepthMaterial}=await import('@/world/render/painterly/crowns');
const {RiverCascades}=await import('@/world/render/RiverCascades');
const {GorgeWater}=await import('@/world/render/GorgeWater');
const {seaSwifts}=await import('@/world/render/painterly/seaSwifts');
const {DataStarfield}=await import('@/world/render/cosmos');
const {windRibbons,windPaint}=await import('@/world/render/waysideWonders');
const {COLUMN_RISE}=await import('@/world/render/skyPassages');
const {hdPainterlyBridge}=await import('@/world/nodes/hdPainterlyBridge');
const {createLayer}=await import('@/world/render/painterly/grass');
const {createButterflies}=await import('@/world/render/painterly/butterflies');
const {createFlowers,flowerSeeds}=await import('@/world/render/painterly/flowers');
const {GrowthMask}=await import('@/world/render/painterly/meadowBlocks');
const {meadowSurface}=await import('@/world/render/painterly/meadowSurface');
const {painterlyAir}=await import('@/world/render/painterly/air');
const {computeLook}=await import('@/world/render/look');
const code=readFileSync(new URL('node_modules/three/src/renderers/WebGLRenderer.js',root),'utf8');
const compile=code.slice(code.indexOf('function prepareMaterial('),code.indexOf('// compileAsync'));
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const roads=new GoldenKnowledgeRoads(false), weather=new WeatherSystem(computeLook('light','start'),false,false,false);
delete globalThis.document;
const beacon=roads.guideBeacon, rain=weather.rainMesh, snow=weather.snowFinePoints;
const habitat=new HabitatTrails(), trail=habitat.group.children[0];
patchPainterlyAir(beacon,true);
patchPainterlyAir(habitat.group,true);
assert(!trail.visible && trail.isInstancedMesh && trail.count*trail.geometry.index.count===30);
const [beam,ring]=beacon.children;
assert(!beacon.visible && !rain.visible && !snow.visible);
assert.equal((2*beam.geometry.index.count+ring.geometry.index.count)/3,568);
// Compare the active depth inputs against the actual roaming rig, which can
// arrive only after scene startup. Loaded actor skins use other integer widths.
function fieldProbe(compact) {
  const rig=new FieldRig({id:'probe',name:'probe',shape:'bug',height:1,rarity:'common',accent:'#fff'},compact);
  // Bone zero anchors the rig. A moving body owns the actual skin weights.
  const body=rig.joint(0,[0,.4,0],(bone,t)=>{bone.position.y=.4+.1*Math.sin(t);});
  rig.oval(body,'#fff',[0,.4,0],[.4,.5,.4]);
  const model=rig.finish();
  const {geometry,skeleton}=model.mesh;
  assert.equal(skeleton.bones[body].parent,skeleton.bones[0]);
  const {position,skinIndex,skinWeight}=geometry.attributes;
  assert.ok(position.count>0 && position.count===skinIndex.count && position.count===skinWeight.count);
  for(let i=0;i<position.count;i++) {
    assert.equal(skinIndex.getX(i),body);
    assert.equal(skinWeight.getX(i),1);
  }
  model.pose(0,0);
  assert.ok(Math.abs(model.crest-1.4)<1e-6);
  model.pose(Math.PI/2,0);
  assert.ok(Math.abs(model.crest-1.5)<1e-6);
  return model;
}
const field=fieldProbe(false);
function depthLayout(g) {
  return [g.index?.array.constructor.name,...['position','skinIndex','skinWeight'].map(name=>{
    const a=g.getAttribute(name);
    return [a.array.constructor.name,a.itemSize,a.normalized,a.itemSize*a.array.BYTES_PER_ELEMENT];
  })];
}
for(const compact of [false,true]) {
  const fresh=compact?fieldProbe(true):field, cached=fieldProbe(compact);
  assert.deepEqual(depthLayout(fresh.mesh.geometry),depthLayout(field.mesh.geometry));
  assert.deepEqual(depthLayout(cached.mesh.geometry),depthLayout(field.mesh.geometry));
  assert.equal(cached.mesh.geometry.attributes.skinIndex.array,fresh.mesh.geometry.attributes.skinIndex.array);
  assert.notEqual(cached.mesh.skeleton.bones[1],fresh.mesh.skeleton.bones[1]);
  cached.dispose();
  if(compact)fresh.dispose();
}

// Project the copied WeatherSystem particles through their wind/box transforms.
// Count sample centres within the triangle after the fragment alpha threshold.
function weatherSamples(probe,view,depth) {
  const rain=probe.geometry.hasAttribute('aSpeed'), a=probe.geometry.attributes;
  const u=probe.material.uniforms, eye=u.uCamPos.value;
  assert.equal(u.uTime.value,0);
  assert.equal(u.uTravel.value.length(),0);
  assert.equal(u.uWind.value.length(),0);
  assert.deepEqual(eye.toArray(),view.position.toArray());
  const center=new T.Vector3().fromBufferAttribute(a.aOffset,0);
  if (!rain) {
    const phase=a.aMeta.getX(0);
    center.x-=Math.sin(phase)*2.6;
    center.z+=Math.cos(phase*1.3)*2.1;
  }
  const volume=rain?new T.Vector3(76,34,76):u.uBox.value;
  for (const axis of ['x','y','z']) {
    const n=volume[axis];
    center[axis]=T.MathUtils.euclideanModulo(center[axis]-eye[axis]+n/2,n)-n/2+eye[axis];
  }
  const rel=center.clone().sub(eye), dist=rain?Math.hypot(rel.x,rel.z):rel.length();
  const smooth=T.MathUtils.smoothstep;
  const fade=rain?smooth(dist,2.8,7)*(1-smooth(dist,25,38)):
    smooth(dist,2.6,5.8)*(1-smooth(dist,volume.x*.28,volume.x*.48));
  const alpha=u.uOpacity.value*u.uHighland.value*fade*(rain?.64:1);
  assert(alpha>(rain?.008:.012));
  const points=[0,1,2].map(i=>{
    assert.equal(a.uv.getX(i),.5); assert.equal(a.uv.getY(i),.5);
    const p=center.clone(), x=a.position.getX(i),y=a.position.getY(i);
    if (rain) {
      assert(a.aSpeed.getX(0)>0);
      const right=new T.Vector3(-rel.z+.0001,0,rel.x-.0001).normalize();
      p.addScaledVector(right,x); p.y+=y;
    } else {
      p.x+=x*a.aMeta.getZ(0)*.72;
      p.y+=y*a.aMeta.getZ(0)*(.86+.56*u.uStreak.value);
    }
    p.project(view);
    assert(Math.max(...p.toArray().map(Math.abs))<1);
    assert(p.z<=depth,'earlier opaque 2x2 sample rejected precipitation');
    return p;
  });
  let hit=0;
  for(const x of [-.5,.5])for(const y of [-.5,.5]) {
    if(points.every((p,i)=>{
      const q=points[(i+1)%3];
      return (q.x-p.x)*(y-p.y)-(q.y-p.y)*(x-p.x)>0;
    })) ++hit;
  }
  assert(hit>0,'a linked program with a clipped particle is insufficient');
  return hit;
}

const maps=['map','normalMap','aoMap','metalnessMap','roughnessMap'];
function effectsFixture(skin,shifted){
  const pbr=new T.MeshStandardMaterial({side:T.DoubleSide});
  for(const key of maps){
    pbr[key]=new T.Texture();
    pbr[key].clone=()=>assert.fail('cloned actor texture');
  }
  const actor=new T.SkinnedMesh(skin,hdPainterlyBridge(pbr,new T.Vector2(0,.04),new T.Vector3()));
  const steps=windRibbons();let next;
  do{next=steps.next();}while(!next.done);
  const ribbon=new T.Mesh(next.value,windPaint({value:3.54}));
  assert.equal(ribbon.geometry.index.count,1320);
  const map=new T.Vector4(-8,-8,.0625,16),air=painterlyAir();
  function meadow(height){
    const terrain=meadowSurface(new T.PlaneGeometry(16,16,4,4).rotateX(-Math.PI/2).translate(0,height,0));
    const n=16,data=new Float32Array(n*n*4);
    for(let y=8;y<12;y++)for(let x=12;x<16;x++)data.set([height,.99,.73,0],(y*n+x)*4);
    for(let y=2;y<5;y++)for(let x=8;x<13;x++)data.set([height,.97,.98,0],(y*n+x)*4);
    const texture=new T.DataTexture(data,n,n,T.RGBAFormat,T.FloatType);
    texture.internalFormat='RGBA16F';
    texture.userData.surfaceUniforms={...terrain.uniforms,uGroundOrigin:{value:new T.Vector2()},
      uGroundMotion:{value:new T.Vector4()},uWetnessAmount:{value:0}};
    texture.userData.growthMask=new GrowthMask(map,n,terrain.heightRange);
    texture.userData.growthMask.bake(data);
    return texture;
  }
  const ground=meadow(2.75531);
  const grass=createLayer(air,ground,map,{count:64,tile:30,segs:3,fade:[10,15,6,-100],size:[.016,.50,.012],seed:11});
  const butterflies=createButterflies(air,ground,map,new Float32Array([.015,.009,.52,.08,.018,.011,.4,.01]));
  // The world's first seed in the first sorted cell is already in this prefix.
  const seeds=flowerSeeds(1024,37);
  if(shifted)for(let i=3;i<seeds.length;i+=4)seeds[i]=.9;
  const stem=createFlowers(air,shifted?meadow(-.27):ground,map,seeds).children[0];
  if(shifted){
    const shader={uniforms:{},vertexShader:T.ShaderLib.lambert.vertexShader,fragmentShader:T.ShaderLib.lambert.fragmentShader};
    stem.material.onBeforeCompile(shader,{});
    shader.uniforms.tVisibleBlocks.value.image.data[0]=64;
  }
  return {actor,ribbon,grass,butterflies,stem};
}

function samples(points,view,depth){
  const v=points.map(p=>p.project(view));
  const area=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
  let n=0;
  for(const x of [-.5,.5])for(const y of [-.5,.5]){
    const weights=v.map((p,i)=>{
      const b=v[(i+1)%3],c=v[(i+2)%3];
      return area(b,c,{x,y})/area(b,c,p);
    });
    const z=weights.reduce((s,w,i)=>s+w*v[i].z,0);
    if(weights.every(w=>w>=0)&&z>=-1&&z<=depth)n++;
  }
  return n;
}

function checkEffect(kind,source,probe,props,view,depth){
  const m=probe.material,a=probe.geometry.attributes,owner=props.get(source.material),copy=props.get(m);
  assert.equal(owner.currentProgram,copy.currentProgram);
  const corners=[0,1,2],p=a.position;
  if(kind==='actor'){
    const hits=material=>{
      const {x:lo,y:hi}=material.uniforms.uHdCoverage.value;
      let k=0;
      for(const x of [.5,1.5])for(const y of [.5,1.5]){
        const rank=(52.9829189*((x*.06711056+y*.00583715)%1))%1;
        if(rank>=lo&&rank<hi)k++;
      }
      return k;
    };
    assert.equal(hits(source.material),0);
    assert.equal(hits(m),4);
    assert(samples(corners.map(i=>new T.Vector3().fromBufferAttribute(p,i)),view,depth)>0);
    assert.notEqual(m.uniforms.directionalLights,source.material.uniforms.directionalLights);
    for(const key of maps)assert.equal(m[key],source.material[key]);
    return p.getZ(0);
  }
  if(kind==='ribbon'){
    for(const t of [0,1,8.5,70,10000])for(let j=0;j<9;j++){
      const points=corners.map(i=>{
        const u=a.uv.getX(i),w=a.uv.getY(i),v=p.getY(i),ang=p.getX(i)+t*w+v*4.5;
        const h=(t*.32*w+u+v*.37)%1,pinch=Math.sin(v*Math.PI);
        assert(pinch*pinch*Math.sin(h*Math.PI)>.01);
        const r=1.6+1.09*h+.58*w+p.getZ(i)*.093*pinch,drift=4*h*h*1.42;
        return new T.Vector3(Math.cos(ang)*r+Math.cos(j)*drift,h*COLUMN_RISE+.13,Math.sin(ang)*r+Math.sin(j)*drift);
      });
      assert.equal(samples(points,view,depth),2);
    }
    return;
  }
  const u=copy.uniforms;
  assert.equal(owner.vertexShader,copy.vertexShader); assert.equal(owner.fragmentShader,copy.fragmentShader);
  assert.equal(u.tGround,owner.uniforms.tGround);
  assert.notEqual(u.uMap,owner.uniforms.uMap);
  assert.deepEqual(owner.uniforms.uMap.value.toArray(),[-8,-8,.0625,16]);
  const image=u.tGround.value.image,b=u.uMap.value;
  const index=Math.floor(-b.x*b.z*image.width)+image.width*Math.floor((1-b.y)*b.z*image.height);
  assert(image.data[index*4+1]>.8 && image.data[index*4+2]>.5);
  assert(u.uTile.value.x<.00002 && !u.uFrost.value && !u.uHighland.value && !u.uNow.value);
  if(kind==='stem'){
    assert.equal(source.geometry.index.count,9);
    for(const name of ['tRoots','tVisibleBlocks'])assert.equal(owner.uniforms[name],u[name]);
    const first=u.tVisibleBlocks.value.image.data[0],seeds=u.tRoots.value.image.data;
    const w=seeds[first*4+3],seed=seeds[first*4+2];
    assert(Math.abs(w-(first===0?.24563:.9))<.00001);
    assert(w<=1.15*image.data[index*4+2]);
    const floor=first===0?2.75531:-.27,tile=u.uTile.value.x;
    const root=(i,eye)=>{
      const x=tile*seeds[first*4+i];
      return x+Math.floor((eye-x)/tile+.5)*tile;
    };
    const x=root(0,view.position.x),z=root(1,view.position.z);
    const side=new T.Vector2(z-view.position.z-.0001,view.position.x-x+.0001).normalize();
    const angle=seed*18.85,bend=.16+.26*w;
    for(const height of [.50,.59]){
      const tall=height*(.75+.5*seed)*image.data[index*4+1];
      const points=corners.map(i=>{
        const t=p.getY(i),width=.007*p.getX(i),lean=.42*tall*t*t*bend;
        return new T.Vector3(x+side.x*width+Math.cos(angle)*lean,floor+tall*t*(1-.12*bend*bend),
          z+side.y*width+Math.sin(angle)*lean).applyMatrix4(probe.matrixWorld);
      });
      assert(samples(points,view,depth)>=2);
    }
    return probe.matrixWorld.elements[14]+.000002;
  }
  if(kind==='butterflies'){
    for(const q of [a.perch0,a.perch1,a.perch2,a.perch3])assert.deepEqual(Array.from(q.array.slice(0,4)),[0,0,.5,0]);
    const points=corners.map(i=>new T.Vector3(0,3,1).applyMatrix4(probe.matrixWorld).add(new T.Vector3(
      Math.cos(.72)*.12*p.getX(i),.77*.12*p.getY(i),Math.abs(p.getX(i))*Math.sin(.72)*.12)));
    const z=points[0].z;
    assert(points.every(q=>Math.abs(q.z-z)<1e-6)&&Math.abs(z-p.getZ(0))<1e-5);
    assert.equal(samples(points,view,depth),1);
    return z;
  }
  // Bound the root's facing over the tiny wrap interval. Exercise the full
  // height-noise range, seed endpoints and both sides of the view vector.
  for(const dx of [.92,1.08])for(const dz of [.92,1.08])for(let j=0;j<=32;j++)
    for(const w of [0,1])for(const growth of [.7,1.35])for(const floor of [2.65,2.85]){
      const seed=j/32,angle=18.85*seed,own=new T.Vector2(-Math.sin(angle),Math.cos(angle));
      const side=new T.Vector2(-dz,dx).normalize(),across=own.multiplyScalar(Math.sign(own.dot(side)+.0001)).lerp(side,.6).normalize();
      const h=u.uSize.value.y*(.5+.8*w*w+.25*seed)*growth,width=u.uSize.value.x*(.7+.6*seed),lean=.16+.26*w;
      const points=corners.map(i=>{
        const t=p.getY(i);assert(t>0&&t<1);
        const span=p.getX(i)*width*Math.pow(1-t,.7),bend=lean*t*t*h;
        return new T.Vector3(across.x*span+Math.cos(angle)*bend,floor+h*t*(1-.3*lean*lean*t),
          1+across.y*span+Math.sin(angle)*bend).applyMatrix4(probe.matrixWorld);
      });
      // Taller blades can span both rows of the 2x2 surface.
      assert(samples(points,view,depth)>=2);
    }
  return probe.matrixWorld.elements[14]+.00002;
}

function fixture({linked=true,crowded=false,interrupt=false,rival=false,loadedBack=false,coverage=false,skyPass=false,effects=false}={}) {
  const world=new T.Scene(), camera=new T.PerspectiveCamera(), light=new T.DirectionalLight();
  world.fog=new T.FogExp2(0,0.01); light.castShadow=true;
  world.add(light);
  const geometry=new T.PlaneGeometry(), skin=geometry.clone();
  skin.setAttribute('skinIndex',new T.Uint8BufferAttribute(new Uint8Array(16),4));
  skin.setAttribute('skinWeight',new T.Uint16BufferAttribute(new Uint16Array(16),4,true));
  const map=new T.Texture(), owners=[];
  const shadowScene=new T.Scene();
  shadowScene.children.push(light);
  const extras=[], missed=[];
  const sources=effects?effectsFixture(skin,effects==='shifted'):{};
  if(effects){extras.push(...Object.values(sources));world.add(...extras);}
  let sea,stars,bindings=0;
  if(skyPass){
    // A dry atlas and an already attached reflection texture. No sampler
    // or render target should ever be cloned during a shader-only probe.
    const atlas=new T.DataTexture(new Uint8Array([255,255,0,0]),1,1);
    atlas.clone=()=>assert.fail('duplicated the terrain texture');
    const waterGeometry=geometry.clone();
    waterGeometry.setAttribute('aShoal',new T.Float32BufferAttribute([1,1,1,1],1));
    sea=new T.Mesh(waterGeometry,new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{
      uWaterLevel:{value:0},uDataTex:{value:atlas},uCreekDepth:{value:map},uHarborReflection:{value:map},
    }}));
    const sky=new T.Mesh(geometry,new T.ShaderMaterial({depthWrite:false,side:T.BackSide,
      uniforms:{uCloudAtlas:{value:atlas}},vertexShader:'void main(){gl_Position=vec4(position.xy,1.,1.);}'}));
    const swifts=seaSwifts();
    swifts.material.uniforms.uFlightTime.value=17.4;
    globalThis.window={devicePixelRatio:1};
    try { stars=new DataStarfield(8).points; } finally { delete globalThis.window; }
    stars.material.uniforms.uGain.value=0;
    extras.push(sea,stars,sky,swifts);
    world.add(...extras);
  }
  if(coverage){
    const cards=createDabs(5);
    for(let i=0;i<4;i++)cards.add(3,12,-2,{normal:new T.Vector3(0,0,1),w:.35,turn:.2,kind:1,
      inner:.92,seed:.5,colour:new T.Color(),sway:1,variation:[0,0,.4,.7]});
    const crown=new T.InstancedMesh(cards.build(),createCrownMaterial('#fff',true),1);
    crown.castShadow=true;
    crown.customDepthMaterial=createCrownDepthMaterial();
    shadowScene.add(new T.InstancedMesh(crown.geometry,crown.customDepthMaterial,1));
    const surface=new T.MeshLambertMaterial({side:T.DoubleSide});
    const sheet=new T.Mesh(geometry,surface), faces=new T.Mesh(geometry.toNonIndexed(),surface);
    sheet.castShadow=faces.castShadow=true;
    const spring=new RiverCascades(false).group.children[0];
    const gorge=new GorgeWater(()=>0,false,true).group.children[0];
    extras.push(crown,sheet,faces,spring,gorge);
    world.add(...extras);
  }
  for(const texture of [null,map]){
    const actor=new T.SkinnedMesh(skin,new T.MeshLambertMaterial({side:T.DoubleSide,map:texture}));
    actor.castShadow=true;
    world.add(actor);
    if(loadedBack && !texture) {
      const other=new T.SkinnedMesh(skin,new T.MeshLambertMaterial());
      other.castShadow=true;
      world.add(other);
    }
    for(const side of [T.BackSide,T.DoubleSide]){
      const depth=new T.MeshDepthMaterial({side,depthPacking:T.RGBADepthPacking,map:texture?new T.Texture():null});
      owners.push(depth);
      shadowScene.add(!linked && side===T.BackSide ? new T.Mesh(geometry,depth) : new T.SkinnedMesh(skin,depth));
    }
  }
  if(coverage) shadowScene.add(new T.Mesh(geometry,owners.find(m=>!m.map && m.side===T.DoubleSide)));
  if(crowded) for(let i=0;i<108;i++){
    const m=new T.MeshLambertMaterial();
    m.customProgramCacheKey=()=>'extra-'+i;
    world.add(new T.Mesh(geometry,m));
  }
  if(rival) {
    const arc=new T.Mesh(new T.TorusGeometry(48,.24,8,96),ring.material.clone());
    arc.material.onBeforeCompile=ring.material.onBeforeCompile;
    arc.material.customProgramCacheKey=ring.material.customProgramCacheKey;
    arc.material.color.set('#52c8ec');
    world.add(arc);
  }
  if(crowded) {
    const wire=ring.material.clone();
    wire.wireframe=true;
    wire.onBeforeCompile=ring.material.onBeforeCompile;
    wire.customProgramCacheKey=ring.material.customProgramCacheKey;
    world.add(new T.Mesh(geometry,wire));
  }
  world.children.push(beacon,rain,snow,trail);
  const hdr=new T.WebGLRenderTarget(1600,900,{type:T.HalfFloatType,samples:4});
  let target=hdr, face=0, mip=0, started=false, issued=0, draws=0, peak=0;
  const programs=new Map(), props=new WeakMap(), calls=[], recycled=new Set(), borrowed=new Set();
  const depths=new Map(), cleared=new Set();
  let depthMask=true;
  const extensions={has:()=>true};
  const gl={ALREADY_SIGNALED:1,clientWaitSync:()=>1,fenceSync:()=>({}),flush(){},deleteSync(){}};
  const r={
    extensions,autoClear:true,sortObjects:true,outputColorSpace:T.SRGBColorSpace,
    state:{buffers:{depth:{getReversed:()=>false,setMask(m){depthMask=m;}}}},
    clearDepth() {
      assert(depthMask && target!==hdr && target.texture.type===T.HalfFloatType);
      assert.deepEqual([target.width,target.height],[2,2]);
      depths.set(target,1);
      cleared.add(target);
    },
    shadowMap:{enabled:true,type:T.PCFShadowMap,autoUpdate:true,needsUpdate:true},
    info:{get programs(){return Array.from(programs.values());}},
    properties:{get:m=>props.get(m)??{}},
    getRenderTarget:()=>target,getActiveCubeFace:()=>face,getActiveMipmapLevel:()=>mip,
    setRenderTarget(t,f=0,m=0){target=t;face=f;mip=m;},
    renderBufferDirect(view,scene,g,m,shell,group){
      assert.equal(g,sea.geometry);assert.equal(m,sea.material);assert.equal(group.count,0);++bindings;
    },
    render(scene,view){
      assert.notEqual(scene,world);
      assert.deepEqual([target.width,target.height],[2,2]);
      assert(!r.shadowMap.autoUpdate&&!r.shadowMap.needsUpdate);
      const pass=target.texture.type===T.UnsignedByteType?'shadow':target.samples?'hdr':'mirror';
      assert.equal(target.scissorTest,pass==='mirror');
      assert.deepEqual(target.scissor.toArray(),[0,0,2,2]);
      assert.equal(scene.fog,pass==='shadow'?null:world.fog);
      if(pass==='shadow')assert(!target.samples && target.texture.format===T.RGBAFormat && !target.depthTexture);
      if(pass==='mirror')assert(!target.depthTexture);
      // r170 always renders opaque before transparent, even with sorting
      // disabled. No automatic clear separates batches on the same target.
      const ordered=scene.children.filter(o=>o.isMesh||o.isPoints).sort((a,b)=>+a.material.transparent-+b.material.transparent);
      for(const probe of ordered){
        ++draws; peak=Math.max(peak,++issued);
        const m=probe.material,g=probe.geometry, program=props.get(m)?.currentProgram;
        probe.onBeforeRender(this,scene,view,g,m,null);
        depthMask=m.depthWrite;
        assert(program?.ready);
        assert.equal((g.index??g.attributes.position).count,3);
        if(effects){
          const kind=Object.keys(sources).find(key=>props.get(sources[key].material).currentProgram===program);
          if(kind){
            const z=checkEffect(kind,sources[kind],probe,props,view,depths.get(target)??1);
            calls.push([kind,pass]);
            if(depthMask){
              assert(z>=0&&z<.1);
              depths.set(target,new T.Vector3(0,0,z).project(view).z);
            }
            continue;
          }
        }
        const a=g.attributes.position;
        const winding=(a.getX(1)-a.getX(0))*(a.getY(2)-a.getY(0))-(a.getY(1)-a.getY(0))*(a.getX(2)-a.getX(0));
        assert(m.side===T.BackSide?winding<0:winding>0);
        const {brush,dabCorner,dabVariation,flow,aFlow,uv}=g.attributes;
        // Counterexample for retained depth. A gust along +Z with force 1,
        // noise .5 and sine 1 displaces the crown toward the eye by .12 m.
        // Quantize to D16, the coarsest boot target.
        const advance=brush?.getW(0)??0;
        const z=new T.Vector3(0,0,a.getZ(0)*(g.attributes.flight?.getW(0)??1)+advance*.12).project(view).z;
        const d=Math.round((z+1)*32767.5)/32767.5-1;
        const prior=depths.get(target)??1;
        if((coverage||skyPass)&&m.depthTest&&d>prior)missed.push([pass,draws,m.type]);
        if(depthMask && d<=prior)depths.set(target,d);
        if(m.uniforms?.uCloudAtlas){
          assert(a.getY(0)>0 && a.getY(1)>0 && a.getY(2)<0 && !m.depthWrite);
          calls.push(['sky',pass]);
        } else if(g.hasAttribute('aShoal')){
          const source=sea.material.uniforms;
          assert.equal(source.uWaterLevel.value,0);
          assert(m.uniforms.uWaterLevel.value>175 && g.attributes.aShoal.getX(0)===0);
          for(const key of ['uDataTex','uCreekDepth','uHarborReflection'])assert.equal(m.uniforms[key].value,source[key].value);
          assert.equal(program,props.get(sea.material).currentProgram);
          calls.push(['sea',pass]);
        } else if(probe.isPoints){
          assert.equal(stars.material.uniforms.uGain.value,0);
          assert(m.uniforms.uGain.value>=.02);
          calls.push(['stars',pass]);
        } else if(g.hasAttribute('orbit')){
          const {orbit,flight}=g.attributes, t=m.uniforms.uFlightTime.value, phase=flight.getZ(0);
          const heading=t*flight.getY(0)+flight.getX(0)+.085*Math.sin(.83*t+phase);
          const centre=new T.Vector3().fromBufferAttribute(orbit,0).add(new T.Vector3(
            Math.cos(heading)*orbit.getW(0),1.82*Math.sin(2*heading+phase),.68*Math.sin(heading)*orbit.getW(0)));
          assert(centre.length()<1e-5 && Math.abs(Math.cos(2*heading+phase))<1e-5);
          assert.equal(g.instanceCount,1);
          calls.push(['swifts',pass]);
        } else if(brush){
          for(let i=0;i<3;i++){
            assert.deepEqual([brush.getZ(i),brush.getW(i),dabVariation.getW(i),dabCorner.getX(i),dabCorner.getY(i)],
              [1,0,0,0,0],'probe must hit the static twig spine');
          }
          calls.push(['crown',pass]);
        } else if(flow||aFlow){
          for(let i=0;i<3;i++){
            if(flow)assert(flow.getY(i)>.28 && flow.getY(i)<11.25 && Math.abs(flow.getX(i))<.7 && !flow.getW(i));
            else assert(aFlow.getX(i)===1 && Math.hypot(uv.getX(i)-.5,uv.getY(i)-.5)<.2);
          }
          calls.push([flow?'spring':'pool',pass]);
        } else if(m.isMeshDepthMaterial&&!probe.isSkinnedMesh){
          assert.equal(m.side,T.DoubleSide);
          calls.push(['sheets',!!g.index]);
        } else if(m===trail.material) {
          assert(probe.isInstancedMesh && probe.count===1 && !probe.instanceColor);
          assert(!m.transparent && m.depthWrite && m.side===T.DoubleSide && !m.map);
          assert.equal(pass,'hdr');
          calls.push(['trail',pass]);
        }else if(m.isMeshBasicMaterial){
          assert(!m.wireframe,'wire edges displaced a missing filled program');
          assert(m.transparent && !m.depthWrite && m.blending===T.AdditiveBlending && m.fog);
          const source=m.opacity===beam.material.opacity?beam:ring;
          assert.equal(m.color.getHex(),source.material.color.getHex());
          assert.notEqual(g,source.geometry);
          calls.push([source===beam?'beam':'ring',m.side,pass]);
          if(interrupt)throw Error('interrupted additive draw');
        }else if(m.isShaderMaterial){
          assert(probe.isInstancedMesh && probe.count===1 && m.forceSinglePass && m.side===T.DoubleSide);
          const source=g.hasAttribute('aSpeed')?rain:snow;
          assert.equal(m.vertexShader,source.material.vertexShader);
          assert.equal(m.fragmentShader,source.material.fragmentShader);
          assert.notEqual(m.uniforms.uWind.value,source.material.uniforms.uWind.value);
          calls.push([source===rain?'rain':'snow',pass,weatherSamples(probe,view,depths.get(target)??1)]);
        }else if(m.isMeshDepthMaterial){
          assert(probe.isSkinnedMesh && view.isOrthographicCamera && pass==='shadow');
          assert(!m.map || m.map===map);
          const roaming=!loadedBack && !m.map && m.side===T.BackSide;
          assert.deepEqual(depthLayout(g),depthLayout(roaming?field.mesh.geometry:skin));
          assert.equal(g.attributes.skinWeight.getX(0),1);
          calls.push(['depth',m.side,!!m.map]);
        }
        probe.onAfterRender(this,scene,view,g,m,null);
      }
    },
  };
  // Use Three's own two-sided preparation and cache key generation. Mock only
  // linked attribute locations and the device, and reject any new program.
  const cache=WebGLPrograms(r,new Map(),new Map(),extensions,{precision:'highp',vertexTextures:true},
    {},{numPlanes:0,numIntersection:0});
  const scope={renderStates:WebGLRenderStates(extensions),renderStateStack:[],currentRenderState:null,
    BackSide:T.BackSide,FrontSide:T.FrontSide,DoubleSide:T.DoubleSide,
    getProgram(m,s,node){
      const state=scope.currentRenderState.state;
      const params=cache.getParameters(m,state.lights.state,state.shadowsArray,s,node);
      const key=cache.getProgramCacheKey(params);
      if(!programs.has(key)) {
        assert(!started,'unexpected new program during micro draw');
        const attrs={position:{location:0}};
        if(params.skinning)Object.assign(attrs,{skinIndex:{location:1},skinWeight:{location:2}});
        programs.set(key,{id:programs.size+1,isReady:()=>true,getUniforms(){this.ready=true;},getAttributes:()=>attrs});
      }
      const known=props.has(m);
      const variants=props.get(m)?.programs??new Map();
      variants.set(key,programs.get(key));
      const data={programs:variants,currentProgram:programs.get(key)};
      if(effects&&node.geometry?.isInstancedBufferGeometry&&m.isMeshLambertMaterial){
        Object.assign(data,{uniforms:{},vertexShader:T.ShaderLib.lambert.vertexShader,fragmentShader:T.ShaderLib.lambert.fragmentShader});
        m.onBeforeCompile(data,r);
      }
      props.set(m,data);
      if(started && !known) {
        borrowed.add(m);
        m.addEventListener('dispose',()=>recycled.add(m));
      }
    }};
  runInNewContext(compile,scope); r.compile=scope.compile;
  r.compile(world,camera); r.compile(shadowScene,camera);
  started=true;
  // r170's camera type feeds uniforms, not the program key. Recompile the
  // exact live materials under the probe camera and check actual handles.
  const compare=[beam,ring,rain,snow,trail].map(o=>props.get(o.material).currentProgram);
  r.compile(world,new T.OrthographicCamera(-1,1,1,-1,.1,10));
  for(const [i,o] of [beam,ring,rain,snow,trail].entries()) {
    assert.equal(props.get(o.material).currentProgram,compare[i]);
  }
  const snapshot=()=>[beam,ring,rain,snow,trail,...extras].map(o=>[o.visible,o.count,o.material.version,o.material.side,o.material.opacity,
    o.material.blending,o.material.forceSinglePass,JSON.stringify(o.material.uniforms),
    ...Object.values(o.geometry.attributes).map(a=>a.array.slice(0,12))]);
  const before=snapshot();
  const pipe=new PipelineWarmup(r,world,camera,hdr,false);
  function run(){
    const sequence=pipe.run(gl,owners,skyPass?new Set([sea]):undefined,false,()=>{},()=>{});
    for(const step of sequence){
      assert.equal(target,hdr);
      if(step==='wait'){pipe.frame++;issued=0;}
    }
  }
  if(interrupt)assert.throws(run,/interrupted additive draw/); else run();
  assert.equal(target,hdr);
  assert(r.shadowMap.autoUpdate&&r.shadowMap.needsUpdate&&r.sortObjects&&r.autoClear);
  assert.deepEqual(snapshot(),before);
  assert(peak<=3 && draws<=92);
  for(const m of borrowed)if(m.isMeshBasicMaterial||m.isShaderMaterial||m.isMeshDepthMaterial||m.isMeshLambertMaterial)assert(recycled.has(m));
  if(!interrupt) {
    const count=(...values)=>calls.filter(row=>values.every((v,i)=>v===row[i])).length;
    if(effects)for(const key of Object.keys(sources))for(const pass of ['mirror','hdr'])assert.equal(count(key,pass),1);
    if(coverage){
      assert.deepEqual(missed,[],'an earlier probe hid a later draw');
      for(const pass of ['mirror','hdr','shadow'])assert.equal(count('crown',pass),1);
      for(const indexed of [false,true])assert.equal(count('sheets',indexed),1);
      for(const effect of ['spring','pool'])for(const pass of ['mirror','hdr'])assert.equal(count(effect,pass),1);
    }
    if(skyPass){
      assert.deepEqual(missed,[]);
      assert.equal(bindings,1);
      assert.equal(count('sea','hdr'),1);
      for(const key of ['stars','sky','swifts'])for(const pass of ['mirror','hdr'])assert.equal(count(key,pass),1);
    }
    assert.equal(count('beam',T.FrontSide,'hdr'),1);assert.equal(count('beam',T.BackSide,'hdr'),1);
    assert.equal(count('ring',T.FrontSide,'hdr'),1);
    assert.equal(count('ring',T.FrontSide,'mirror'),Number(rival));
    assert.equal(count('trail','hdr'),1);
    for(const name of ['rain','snow'])for(const pass of ['mirror','hdr'])assert.equal(count(name,pass),1);
    assert.equal(cleared.size,2);
    for(const mapped of [true,false]) {
      assert.equal(count('depth',T.BackSide,mapped),Number(linked));
      assert.equal(count('depth',T.DoubleSide,mapped),1);
    }
    if(crowded)assert.equal(draws,92);
  }
  pipe.dispose();
  return {peak,draws,calls};
}
const crowded=fixture({crowded:true});
const unlinked=fixture({linked:false});
const shared=fixture({rival:true});
const coverage=fixture({coverage:true});
const skyPass=fixture({skyPass:true});
const effects=fixture({effects:true});
fixture({effects:'shifted'});
fixture({loadedBack:true});
fixture({interrupt:true});
field.dispose();
console.log(JSON.stringify({crowded,withoutBackSkin:unlinked.draws,shared:shared.draws,coverage,skyPass:skyPass.draws,effects:effects.draws,interrupted:true}));
