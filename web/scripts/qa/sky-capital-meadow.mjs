// CPU only. From web/ run node --single-threaded --v8-pool-size=1 scripts/qa/sky-capital-meadow.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { extname } from 'node:path';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if(!id.startsWith('.') && !id.startsWith('@/'))return next(id,context);
    const u=id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if(!u.href.startsWith(src.href))return next(id,context);
    if(!extname(u.pathname)) {
      for(const ext of ['.ts','/index.ts','.js']){
        if(existsSync(new URL(u.href+ext))){u.pathname+=ext;break;}
      }
    }
    return {url:u.href,shortCircuit:true};
  },
  load(url,context,next) {
    if(!url.startsWith(src.href))return next(url,context);
    if(url.endsWith('?url'))return {format:'module',shortCircuit:true,source:'export default '+JSON.stringify(url)};
    const text=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json') ? 'export default '+text :
      stripTypeScriptTypes(text,{mode:'transform'}).replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return {format:'module',shortCircuit:true,source};
  },
});
globalThis.window=new EventTarget();
globalThis.document=new EventTarget();
const {GroundTravelController}=await import('../../src/world/render/GroundTravelController.ts');
const {SkyCapitalMeadow,IslandSoil,grassIsland}=await import('../../src/world/render/skyCapitalMeadow.ts');
const {SkyCapital}=await import('../../src/world/render/SkyCapital.ts');
const {SKY_TRAIL_VISITS:sites}=await import('../../src/world/render/skyTrailVisits.ts');
const {SKY_BRIDGES,SKY_ISLANDS,SKY_TREES,skyBridgeHeight,skyDeck,blockedInSkyCapital}=await import('../../src/world/graph/skyCapital.ts');

const vec=()=>new THREE.Vector3();
const dist=(x,z,p)=>Math.hypot(x-p.anchorX,z-p.anchorZ);
const size=geometry=>{
  const attributes=new Set(Object.values(geometry.attributes).map(a=>a.array));
  return [...attributes].reduce((n,a)=>n+a.byteLength,geometry.index.array.byteLength);
};
const poses=[
  [170.54,-327.18,.92,.096,10],
  [95.69,-172.846,1.396,-.16,11],
];

// Project blade tips and seed centres through the real stationary follow
// camera. This checks the frustum only. GPU depth and weather remain visual QA.
function project(view,compact){
  const camera=new THREE.PerspectiveCamera(49,1920/1080,.5,1500);
  const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:false,visibleGround:()=>0});
  const point=vec();
  const results=[];
  for(const [x,z,yaw,tilt,zoom] of poses){
    assert(actor.restoreSkyPosition(x,z,yaw));
    actor.setCameraView(tilt,zoom);
    for(let t=0;t<60;t++)actor.update(1/60);
    camera.updateMatrixWorld(true);
    const feet=actor.getPlayerPosition();
    assert(Math.abs(feet.y-skyDeck(x,z))<.001);
    view.update(.016,feet,true);
    const field=view.meadow;
    const geometry=field.mesh.geometry;
    const {root,blade}=geometry.attributes;
    let visible=0,blooms=0,seeds=0;
    for(let i=0;i<geometry.instanceCount;i++){
      point.fromBufferAttribute(root,i);
      const kind=blade.getW(i),phase=blade.getZ(i),height=root.getW(i);
      const reach=point.distanceTo(feet),cutoff=field.range+(kind===5?14:0);
      if(reach>cutoff-3 || reach<1.1 || point.distanceTo(camera.position)<1.44)continue;
      const lean=Math.min(.465,Math.abs(height))*.419;
      point.x+=lean*blade.getX(i);
      point.z+=lean*blade.getY(i);
      point.y+=height+(kind===5?1.16+4.98*phase:kind===4?.53+1.23*phase:0);
      point.project(camera);
      if(Math.max(Math.abs(point.x),Math.abs(point.y))>=1||point.z>=1||point.z<=0)continue;
      visible++;
      if(kind>3)seeds++;
      else if(kind>0)blooms++;
    }
    if(results.length===0)assert(visible>=9 && blooms>=2 && seeds>=2);
    else assert(visible>(compact?190:630) && blooms>(compact?34:190) && seeds>=5);
    results.push({visible,blooms,seeds,submitted:geometry.instanceCount*geometry.index.count/3});
  }
  actor.dispose();
  return results;
}

function measureRoots(field,compact){
  let total=0,bytes=0,clearance=Infinity,rail=Infinity,margin=Infinity;
  const kinds=Array(6).fill(0);
  for(const [i,bank] of field.banks.entries()){
    const island=SKY_ISLANDS[i];
    const soil=island?new IslandSoil(island):null;
    const span=SKY_BRIDGES[i-SKY_ISLANDS.length];
    const data=bank.data;
    assert(data.length>0 && data.length%10===0 && data.every(Number.isFinite));
    bytes+=data.byteLength;
    for(let j=0;j<data.length;j+=10){
      const x=data[j],y=data[j+1],z=data[j+2],h=data[j+3],kind=data[j+7];
      kinds[kind]++;total++;
      assert(Math.abs(Math.hypot(data[j+4],data[j+5])-1)<.001);
      assert(data[j+6]>=0 && data[j+6]<=1);
      for(const site of sites)clearance=Math.min(clearance,dist(x,z,site));
      if(island){
        assert(y===island.y && h>0 && h<.414*1.04);
        assert(!blockedInSkyCapital(x,z,.235,y));
        const ground=soil.sample(x,z);
        const width=ground.margin;
        margin=Math.min(margin,width);
        assert(Math.abs(data[j+8]-ground.pigment.r)<.0002);
        assert(Math.abs(data[j+9]-ground.pigment.g)<.0002);
        if(kind===5){
          const tree=SKY_TREES.find(p=>p.id==='greatTree');
          assert.equal(island.id,'tree');
          assert(y+h+6.14+.32+.285<tree.canopyY);
        }
      }else{
        const d=(x-span.a.x)*span.ux+(z-span.a.z)*span.uz;
        assert(d>span.start && d<span.end);
        const side=Math.abs((x-span.a.x)*span.uz-(z-span.a.z)*span.ux);
        rail=Math.min(rail,side-span.half);
        const off=side-span.half;
        const vertical=y-skyBridgeHeight(span,d);
        // Fully bedded heel on the outer drip moulding or limestone cap.
        if(h<0)assert(off+.039*.465<.374 && vertical>-.53 && vertical<-.465);
        else assert(off+.039*h<.399 && vertical>.07 && vertical<.093);
      }
    }
  }
  assert(total>(compact?3600:7400));
  assert(kinds[4]>200 && kinds[5]>=6);
  assert(kinds[1]>(compact?750:1850) && kinds[2]>120 && kinds[3]>120);
  assert(clearance>2.79 && rail>.34 && margin>.288);
  return {total,kinds,bytes,clearance:+clearance.toFixed(3),rail:+rail.toFixed(3),margin:+margin.toFixed(3)};
}

function ground(view){
  let variants=0,delta=0,bytes=0;
  for(const island of SKY_ISLANDS){
    if(!grassIsland(island))continue;
    const g=view.group.getObjectByName('sky-island-'+island.id).geometry;
    const {position,tint,aBrush}=g.attributes;
    const layers=new Set(),seam=new Map(),colours=new Set();
    let n=0;
    for(let i=0;i<position.count;i++){
      const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
      if(aBrush.getX(i)!==4 || y!==island.y)continue;
      const key=x+'/'+z,colour=[tint.getX(i),tint.getY(i),tint.getZ(i)];
      if(seam.has(key))assert.deepEqual(colour,seam.get(key));
      seam.set(key,colour);
      layers.add(Math.round(Math.hypot(x-island.x,z-island.z)*100));
      colours.add(colour.map(c=>Math.floor(100*c)).join(','));
      n++;
    }
    assert(colours.size>105 && layers.size>=16 && n>2400);
    variants+=colours.size;
    // The previous disc had one radial strip. Every extra quad uses four
    // independent normals, four UV pairs and six indices in the same draw.
    assert(g.index.array instanceof Uint16Array);
    const faces=n/2-n/2/(layers.size-1);
    delta+=faces;
    bytes+=faces*(2*12*4+3*2);
  }
  return {variants,delta,bytes};
}

for(const compact of [false,true]){
  const view=new SkyCapital(compact),field=view.meadow;
  const {mesh}=field,g=mesh.geometry,material=mesh.material;
  assert.equal(mesh.parent.name,'sky-capital-gardens');
  assert(material.transparent && !material.depthWrite && material.forceSinglePass);
  assert(!mesh.castShadow && mesh.receiveShadow);
  assert(g.isInstancedBufferGeometry && g.attributes.root.data.isInstancedInterleavedBuffer);
  assert(g.index.array.every(i=>i<g.attributes.position.count));
  const shader={...THREE.ShaderLib.lambert,uniforms:{}};
  material.onBeforeCompile(shader,{});
  const {painterlyAir}=await import('../../src/world/render/painterly/air.ts');
  assert.equal(shader.uniforms.uWind,painterlyAir().uniforms.uWind);
  assert.equal(shader.uniforms.uCloudDrift,painterlyAir().uniforms.uCloudDrift);
  assert(shader.vertexShader.includes('windField(root.xz)') && shader.fragmentShader.includes('air(litLeaf'));
  const timer=shader.uniforms.uLawnTime.value,feet=vec();
  const roots=measureRoots(field,compact),turf=ground(view);
  const overlays=project(view,compact);
  let max=0;
  for(const p of [...SKY_ISLANDS,...sites]){
    feet.copy(p);
    view.update(1/60,feet,false);
    assert(mesh.visible);
    const instanceCount=g.instanceCount;
    let expected=0;
    for(const bank of field.banks)for(let j=0;j<bank.data.length;j+=10){
      const data=bank.data;
      const r=field.range+4.1+(data[j+7]===5?14:0);
      if((data[j]-feet.x)**2+(data[j+1]-feet.y)**2+(data[j+2]-feet.z)**2<=r*r)expected++;
    }
    assert.equal(instanceCount,expected,'no truncated roots');
    assert(g.instanceCount<g.attributes.root.count);
    max=Math.max(max,instanceCount);
    for(let i=0;i<instanceCount;i++){
      const pt=vec().fromBufferAttribute(g.attributes.root,i);
      assert(g.boundingSphere.distanceToPoint(pt)<-4);
    }
    const age=timer.x, uploads=g.attributes.root.data.version;
    for(let tick=0;tick<35;tick++)view.update(1/60,feet,true);
    assert.equal(timer.x,age);assert.equal(timer.y,0);
    view.update(0,feet,false);assert.equal(timer.x,age);
    view.update(.04,feet,false);
    assert(timer.x>age && timer.y===1);
    assert.equal(g.attributes.root.data.version,uploads);
  }
  const work=max*g.index.count/3;
  assert(work<(compact?14500:34500));
  view.update(.016,feet.set(60,42,-204),false);
  assert(!mesh.visible);
  let freed=0;
  for(const obj of [material,g])obj.addEventListener('dispose',()=>freed++);
  view.dispose();view.dispose();
  assert.equal(freed,2);assert.equal(mesh.parent,null);
  console.log(JSON.stringify({compact,roots,turf,overlays,draws:1,work,
    geometryBytes:size(g),packedUploadBytes:g.attributes.root.array.byteLength}));
}
