// CPU-only. From web/ run node --single-threaded --experimental-transform-types scripts/qa/crown-architecture.mjs
// Resolve the same TS aliases as the game, without a web server, browser or build artifacts.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({
  resolve(specifier,context,next) {
    if(specifier.startsWith('@/'))specifier=new URL(specifier.slice(2),src).href;
    if(context.parentURL?.startsWith(src.href) && (specifier.startsWith('.') || specifier.startsWith('file:'))) {
      const path=new URL(specifier,context.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {shortCircuit:true,url:path.href+'.ts'};
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    if(url.endsWith('.json') && url.startsWith(src.href))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,context);
  },
});
const load=file=>import(new URL('world/render/'+file+'.ts',src));
const { HighCastle }=await load('HighCastle');
const { MarketTown }=await load('MarketTown');
const { CrownHorizon }=await load('CrownHorizon');
const { Craft }=await load('marketCraft');
const { gardenBranch,gardenCrown }=await load('painterly/gardenTrees');
const { foliageForm }=await load('painterly/foliageForms');
const { buildDistrictPacket,restoreDistrict }=await load('districtPacket');
const { batchDistrict,disposeDistrictBatches }=await load('staticBatches');
const { CASTLE,highCastleRoof,hitsHighCastle }=await load('highCastleLayout');
const { MARKET,BELL_LIFT,BELL_TOP,marketRoof,hitsMarket }=await load('marketLayout');
const { CROWN,crownRoof }=await load('crownProfile');
const { HARBOR_MEADOW }=await load('adventureLocations');
const { GroundTravelController }=await load('GroundTravelController');
const { continentAxes,sampleContinentHeight }=await load('macroTerrain');
const { gridSampler }=await load('terrainSampler');
const { FRONTIER_BOUNDS }=await load('../graph/outerRanges');
globalThis.window=new EventTarget();

const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
const triangles=m=>m.geometry.index.count/3*(m.isInstancedMesh?m.count:1);
const total=meshes=>meshes.reduce((n,m)=>n+triangles(m),0);
const report=[];
function equalGeometry(a,b) {
  assert.equal(a.name,b.name);
  assert.deepEqual(a.position.toArray(),b.position.toArray());
  assert.deepEqual(a.rotation.toArray(),b.rotation.toArray());
  assert.deepEqual(a.scale.toArray(),b.scale.toArray());
  assert.deepEqual(a.userData,b.userData);
  assert.equal(a.castShadow,b.castShadow);
  assert.equal(a.receiveShadow,b.receiveShadow);
  assert.equal(a.material.customProgramCacheKey(),b.material.customProgramCacheKey());
  const attributes=m=>({...m.geometry.attributes,index:m.geometry.index,
      matrix:m.instanceMatrix,colour:m.instanceColor});
  const source=attributes(a),target=attributes(b);
  assert.deepEqual(Object.keys(source),Object.keys(target));
  for(const [key,attr] of Object.entries(source)) {
    if(!attr){assert.ok(!target[key]);continue;}
    const other=target[key];
    assert.equal(attr.itemSize,other.itemSize);
    assert.equal(attr.normalized,other.normalized);
    assert.equal(attr.usage,other.usage);
    assert.equal(attr.array.constructor,other.array.constructor);
    assert.ok(bytes(attr.array).equals(bytes(other.array)),a.name+' '+key);
  }
}

function geometry(mesh,dome=false,limb=null) {
  const {position:p,normal:n,pigment}=mesh.geometry.attributes;
  const idx=mesh.geometry.index.array, a=new THREE.Vector3(), b=new THREE.Vector3();
  const c=new THREE.Vector3(), normal=new THREE.Vector3(), vertex=new THREE.Vector3();
  const wall=limb ? limb.sides*(limb.rows+1) : 0;
  const capFaces=[0,0];
  for(let j=0;j<p.count;j++){
    a.fromBufferAttribute(p,j);
    assert.ok(Number.isFinite(a.lengthSq()));
    assert.ok(Math.abs(normal.fromBufferAttribute(n,j).length()-1)<.016,mesh.name+' normal');
    if(dome) {
      assert.ok(a.y<=crownRoof(a.x,a.z,0));
      assert.ok(a.y+CASTLE.y<=highCastleRoof(a.x+CASTLE.x,a.z+CASTLE.z,0));
      assert.ok(hitsHighCastle(a.x+CASTLE.x,a.z+CASTLE.z,.01,a.y+CASTLE.y));
    }
  }
  for(let i=0;i<idx.length;i+=3) {
    a.fromBufferAttribute(p,idx[i]);
    b.fromBufferAttribute(p,idx[i+1]).sub(a);
    c.fromBufferAttribute(p,idx[i+2]).sub(a);
    b.cross(c);
    assert.ok(b.lengthSq()>1e-14,mesh.name+' degenerate triangle');
    if(limb) {
      if(i<6*limb.sides*limb.rows) {
        for(let j=i;j<i+3;j++)assert.ok(idx[j]<wall,'bark uses cap vertex');
      } else {
        // The root and tip have independent normal rings after the bark.
        const end=idx[i]<wall+limb.sides?0:1;
        const first=wall+end*limb.sides, sign=end?1:-1;
        capFaces[end]++;
        assert.ok(b.y*sign>0,'branch cap winding');
        b.normalize();
        for(let j=i;j<i+3;j++) {
          assert.ok(idx[j]>=first && idx[j]<first+limb.sides,'mixed branch cap rings');
          vertex.fromBufferAttribute(n,idx[j]).normalize();
          assert.ok(vertex.y*sign>0,'inward branch cap normal');
          assert.ok(vertex.dot(b)>.999,'branch cap normal disagrees with face');
        }
      }
    }
    // Folded double-sided leaf tips carry the canopy normal, by design.
    if(pigment?.array[idx[i]*4+3]===10)continue;
    normal.fromBufferAttribute(n,idx[i]).add(vertex.fromBufferAttribute(n,idx[i+1]))
      .add(vertex.fromBufferAttribute(n,idx[i+2]));
    assert.ok(normal.dot(b)>0,mesh.name+' winding');
  }
  if(limb)assert.deepEqual(capFaces,[limb.sides-2,limb.sides-2],'closed root and tip');
}

// Exercise all 64 cached branch variants, including the thinnest exposed
// twigs and the flared roots. Check each ring against the prior ring.
function nursery(compact) {
  let count=0;
  for(const width of [.18,.68])for(let taper=1;taper<=16;taper++) {
    const c=new Craft(compact);
    gardenBranch(c,'#804018',[0,0,0],[0,5,0],width,width*taper/16);
    const g=c.finish(),p=g.attributes.position;
    const sides=(compact?7:9)+(width>.33?3:0),rows=width>.33?7:4;
    const wall=sides*(rows+1);
    assert.equal(g.index.count/3,2*sides*rows+2*(sides-2));
    assert.equal(p.count,wall+2*sides);
    geometry({name:'garden branch',geometry:g},false,{sides,rows});
    for(let i=0;i<wall;i++) {
      const t=p.getY(i)/5;
      assert.ok(t>-.04&&t<1.04,'branch end overreach');
      if(i>=sides)assert.ok(p.getY(i)>p.getY(i-sides),'backtracking branch');
    }
    // Each cut duplicates the adjacent bark ring at exactly the same
    // coordinates, even after placement and packing by Craft.
    const rim=new THREE.Vector3(),cap=new THREE.Vector3();
    for(let end=0;end<2;end++)for(let j=0;j<sides;j++) {
      rim.fromBufferAttribute(p,end*rows*sides+j);
      cap.fromBufferAttribute(p,wall+end*sides+j);
      assert.ok(cap.equals(rim),end?'branch tip seam':'branch root seam');
    }
    count+=g.index.count/3;
    g.dispose();
  }
  for(const [size,r] of [.4,.8,1.7].entries()) {
    const sides=(compact?9:11)+size*2;
    const expected=foliageForm(sides,5+size,sides*1.17);
    const c=new Craft(compact);
    gardenCrown(c,'#2c8942',0,0,0,r);
    const g=c.finish();
    const skirt=size===0?0:2*((compact?7:11)+4*size);
    assert.equal(g.index.count,expected.index.count+3*skirt,'tier-specific crown rings');
    geometry({name:'garden crown',geometry:g});
    g.dispose();expected.dispose();
  }
  return count;
}

// Lazy sampling on the original nonuniform game grid. Use the public
// terrain surface, without the renderer-only local undercuts at piers.
function terrain(compact) {
  const {xs,zs}=continentAxes(compact),memo=new Map();
  const x=i=>xs[i%xs.length],z=i=>zs[Math.floor(i/xs.length)];
  return gridSampler(xs.length-1,zs.length-1,{
    getX:i=>Math.fround(x(i)),getZ:i=>Math.fround(z(i)),
    getY:i=>{
      if(!memo.has(i))memo.set(i,Math.fround(sampleContinentHeight(x(i),z(i))));
      return memo.get(i);
    },
  },sampleContinentHeight);
}

function view(camera,travel,ground,horizon,district,castle) {
  if(castle) {
    travel.placeAt(790,135,.159);
    travel.setCameraView(-.12,12);
  } else {
    const h=HARBOR_MEADOW;
    assert.ok(travel.restoreGroundPosition(h.x,h.z,h.yaw));
    travel.frameHallEntrance(h.tilt,h.zoom,true);
  }
  district.update(0,travel.getPlayerPosition());
  district.group.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const cursor=camera.position;
  const visible=[...district.group.children,...horizon.group.children].filter(m=>m.visible);
  const probes=castle?[
    ['绛霞穹顶',747,127,-118.75],['北境·浮庭·云中巨树',340,348,-763],['北境·螺旋白塔',965,235,-767],
  ]:[
    ['钟楼',MARKET.x,MARKET.y+BELL_LIFT+14.38,MARKET.z-24],
    ['云端古堡',-657,122,-7],['浮庭·云中巨树',-636,161,-133],
    ['浮庭·鎏金圣殿',-629,137,-181],['螺旋白塔',-650,155,-250],
  ];
  const positions=[];
  for(const [name,x,y,z] of probes) {
    const p=new THREE.Vector3(x,y,z), clip=p.clone().project(camera);
    assert.ok(Math.abs(clip.x)<1 && Math.abs(clip.y)<1 && Math.abs(clip.z)<1,name+' frustum');
    const ray=new THREE.Raycaster(cursor,p.clone().sub(cursor).normalize(),.5,p.distanceTo(cursor)+10);
    const first=ray.intersectObjects(visible)[0];
    assert.ok(first?.object.name.includes(name),name+' blocked by '+first?.object.name);
    const length=Math.hypot(x-cursor.x,z-cursor.z);
    const check=new THREE.Vector3();
    for(let d=1;d<length-1;d+=.5){
      check.lerpVectors(cursor,p,d/length);
      if(check.x< -625 || check.z< -696)break;
      assert.ok(check.y>ground(check.x,check.z),name+' behind terrain');
    }
    positions.push([name,Math.round((1+clip.x)*50),Math.round((1-clip.y)*50)]);
  }
  const frustum=new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const objects=horizon.group.children.filter(m=>frustum.intersectsObject(m));
  assert.ok(total(objects)<28000,'skyline triangle budget');
  return {positions,horizonDraws:objects.length,horizonTriangles:total(objects)};
}

function packet(ctor,kind,compact,camera,travel,ground,horizon) {
  const castle=ctor===HighCastle;
  const reference=new ctor(compact), district=new ctor(compact,true);
  const {packet:payload,transfer}=buildDistrictPacket(kind,compact);
  const size=transfer.reduce((n,b)=>n+b.byteLength,0);
  const restored=structuredClone(payload,{transfer});
  assert.ok(transfer.every(b=>b.byteLength===0));
  const faces=new WeakMap();
  for(const step of restoreDistrict(district,restored,faces))void step;
  const nodes=district.group.children,original=reference.group.children;
  assert.deepEqual(reference.streamBinding(),district.streamBinding());
  assert.deepEqual(reference.streamBinding(),restored.binding);
  assert.equal(nodes.length,original.length);
  const b=restored.binding,active=nodes[castle?b.planets:b.hands];
  const key=()=>castle?active.rotation.y:active.geometry.attributes.position.getX(0);
  const initial=key();
  const feet=new THREE.Vector3(castle?747:-290,0,castle?-94:124);
  district.update(.41,feet);reference.update(.41,feet);
  for(let i=0;i<nodes.length;i++){
    assert.ok(nodes[i].geometry.attributes.position.count>0);
    assert.equal(nodes[i].visible,original[i].visible);
    equalGeometry(nodes[i],original[i]);
  }
  assert.notEqual(key(),initial);
  if(castle){
    assert.equal(CROWN.ribs,24);
    geometry(nodes.find(n=>n.name.includes('绛霞穹顶')),true);
    assert.ok(!hitsHighCastle(CASTLE.x,CASTLE.z+CROWN.z,.1,CASTLE.y+6));
  } else {
    assert.equal(active.position.y,BELL_LIFT);
    const top=MARKET.y+BELL_TOP;
    assert.ok(hitsMarket(MARKET.x,MARKET.z-24,.05,top-.1));
    assert.equal(marketRoof(MARKET.x,MARKET.z-24,0),top);
    assert.ok(nodes[b.wheel].rotation.z>0 && nodes[b.rotor].rotation.z>.47);
  }
  const framing=view(camera,travel,ground,horizon,district,castle);
  const triangleCount=total(nodes), meshCount=nodes.length;
  const before=key();
  for(const step of batchDistrict(district.group,faces))void step;
  assert.equal(total(nodes),triangleCount);
  assert.ok(nodes.length<=(castle?8:5),kind+' draw budget');
  district.update(.52,feet);
  assert.ok(nodes.includes(active));
  assert.notEqual(key(),before);
  report.push({kind,compact,bytes:size,meshes:meshCount,batched:nodes.length,triangles:triangleCount,...framing});
  disposeDistrictBatches(district.group);
  district.dispose();reference.dispose();
}

function flight(travel,fps) {
  let lowest=Infinity;
  for(const [x,z,yaw,length,roof] of [
    [747,17,0,176,highCastleRoof],[710,-119,-Math.PI/2,70,highCastleRoof],
    [-290,129,0,52,marketRoof],[-245,100,Math.PI/2,81,marketRoof],
  ]) {
    travel.placeAt(x,z,yaw);
    assert.ok(travel.startGlide(28),x+' takeoff');
    const p=new THREE.Vector3();
    let distance=0;
    for(let i=0;i<fps*20&&distance<length;i++){
      travel.update(1/fps);
      travel.getPlayerPosition(p);
      distance=Math.hypot(p.x-x,p.z-z);
      lowest=Math.min(lowest,p.y-roof(p.x,p.z,.45));
    }
    assert.ok(distance>=length,'stalled at '+x);
  }
  assert.ok(lowest>.45,'flight clearance '+lowest);
  report.push({fps,minClearance:lowest});
}

for(const compact of [false,true]){
  report.push({compact,branchTriangles:nursery(compact)});
  const ground=terrain(compact),aspect=compact?20/9:16/9;
  const fov=Math.max(44,360/Math.PI*Math.atan(Math.tan(49*Math.PI/360)/(aspect/(16/9))**.35));
  const camera=new THREE.PerspectiveCamera(fov,aspect,.5,1500);
  const travel=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:compact,visibleGround:ground});
  if(compact)travel.usePhoneCamera();
  const horizon=new CrownHorizon(compact);
  horizon.group.updateMatrixWorld(true);
  const unique=new Set(),disposed=new Set();
  for(const m of horizon.group.children) {
    const box=new THREE.Box3().setFromObject(m);
    assert.ok(box.max.x<FRONTIER_BOUNDS.minX-12 || box.max.z<FRONTIER_BOUNDS.minZ-12);
    if(unique.has(m.geometry))continue;
    unique.add(m.geometry);
    m.geometry.addEventListener('dispose',()=>disposed.add(m.geometry));
    geometry(m);
  }
  packet(MarketTown,'bell-market',compact,camera,travel,ground,horizon);
  packet(HighCastle,'cloud-crown',compact,camera,travel,ground,horizon);
  flight(travel,compact?24:60);
  travel.dispose();
  horizon.dispose();
  assert.equal(disposed.size,unique.size);
  assert.equal(horizon.group.children.length,0);
}
console.log(JSON.stringify(report));
