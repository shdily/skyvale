// node --single-threaded --experimental-transform-types scripts/qa/harbor-intervals.mjs [--atlas=path.bin]
// Independently reconstruct every interval with the original forward scan.
// Capture the partition, never an answer from the selector itself.
import assert from 'node:assert/strict';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url), captured=new Map();
globalThis.recordHarborPartition=(mesh,pieces,bounds)=>{
  if(pieces.every(p=>!p.planes))captured.set(mesh,{pieces,bounds});
};
const hooks=registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url===src.href+'world/render/harborRanges.ts') {
      const code=readFileSync(new URL(url),'utf8').replace('attach(mesh,pieces,bounds);',
        'globalThis.recordHarborPartition(mesh,pieces,bounds);attach(mesh,pieces,bounds);');
      return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(code+'\nexport {attach};',{mode:'transform'})};
    }
    if(url.startsWith(src.href)&&url.endsWith('.json')) return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};

const {GrandWorldLandmarks}=await load('GrandWorldLandmarks');
const {attach}=await load('harborRanges');
const {GroundTravelController}=await load('GroundTravelController');
const {renderedGround}=await load('renderedGround');
const {WATER_LEVEL,continentAxes,sampleContinentHeight}=await load('macroTerrain');
const {passClip,setPassWindow,resetPassWindow}=await load('passClip');
const {bindTerrainHorizon,horizonFor,mirrorHorizonFor}=await load('terrainHorizon');
const {MirrorPass}=await load('mirrorHorizon');
const atlas=process.argv.find(a=>a.startsWith('--atlas='))?.slice(8);
const scene=new THREE.Scene(), ref=new MirrorPass(), frustum=new THREE.Frustum(), matrix=new THREE.Matrix4();
const camera=new THREE.PerspectiveCamera(49,16/9,.5,1500), mirror=camera.clone();
const submissions=[];
const ext={multiDrawElementsWEBGL(mode,counts,start,bytes,offsets,first,n) {
  for(let i=0;i<n;i++)submissions.push([offsets[first+i]/bytes,counts[start+i]]);
}};
const multi={has:()=>true,get:()=>ext}, basic={has:()=>false,get:()=>null};
const renderer={extensions:multi,xr:{isPresenting:false},info:{render:{calls:0,triangles:0}},
  getContext:()=>({TRIANGLES:4,UNSIGNED_SHORT:2,UNSIGNED_INT:4}),
  renderBufferDirect(c,s,g){submissions.push([g.drawRange.start,g.drawRange.count]);}};
let checks=0, ranges=0, empty=0, linear=0, measured=0, repeated=0;

function verify(mesh,lens,partition,mirrorProof,reuse=false) {
  const {pieces,bounds}=partition, g=mesh.geometry;
  const primary=lens===mirror ? undefined : horizonFor(lens,mesh);
  const proof=mirrorProof??primary;
  const split=(renderer.extensions===multi?3072:4608)*3;
  const expected=[];
  frustum.setFromProjectionMatrix(passClip(matrix,lens));
  for(const piece of pieces) {
    if(!frustum.intersectsBox(piece.box))continue;
    if(proof && !reuse)linear++;
    if(proof?.hides(piece.box))continue;
    const last=expected.at(-1);
    const capacity=renderer.extensions===multi?192:3;
    if(!last || (expected.length<capacity && piece.start-last[0]-last[1]>=split))
      expected.push([piece.start,piece.end-piece.start]);
    else last[1]=piece.end-last[0];
  }
  if(!frustum.intersectsBox(bounds) || primary?.hides(bounds))expected.length=0;
  const {start,count}=g.drawRange, original=proof?.hides;
  const seen=new Set();
  if(proof)proof.hides=function(box) {
    if(box!==bounds) {
      assert(!seen.has(box),'one piece queried twice');
      seen.add(box);
      measured++;
    }
    return original.call(this,box);
  };
  try {
    const args=[renderer,scene,lens,g,mesh.material,null];
    submissions.length=0;
    mesh.onBeforeRender(...args);
    if(g.drawRange.count)submissions.push([g.drawRange.start,g.drawRange.count]);
    mesh.onAfterRender(...args);
    assert.deepEqual(submissions,expected,mesh.name+' interval mismatch');
    assert.deepEqual(g.drawRange,{start,count});
    checks++;
    ranges+=expected.length;
    if(!expected.length)empty++;
  } finally {
    if(proof)proof.hides=original;
  }
}

function boundaries() {
  // Exactly split is not bridgeable. Include dense alternating holes, no
  // witnesses at either end, and more gaps than either emitter can retain.
  const geometry=new THREE.PlaneGeometry(1,1), mesh=new THREE.Mesh(geometry,new THREE.MeshLambertMaterial());
  const pieces=[], bounds=new THREE.Box3().setFromBufferAttribute(geometry.attributes.position);
  let end=0;
  for(let k=0;k<208;k++) {
    for(const len of [6,(k%2?9216:13824)+(k%3-1)*3]) {
      const box=bounds.clone();
      pieces.push({start:end,end:end+=len,box});
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(end),1));
  attach(mesh,pieces,bounds);
  mirror.position.set(0,0,10);
  mirror.updateMatrixWorld(true);
  const absent=new Set();
  const proof={proofVersion:0,hides:box=>absent.has(box)};
  let seed=17;
  for(const mode of [multi,basic]) {
    renderer.extensions=mode;
    for(let k=0;k<96;k++) {
      absent.clear();
      for(let i=0;i<pieces.length;i++) {
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        if(k===0||k===1&&i%2||k===2&&i!==0&&i!==pieces.length-1||
            k>=4&&seed/4294967296<k/96)absent.add(pieces[i].box);
      }
      proof.proofVersion++;
      ref.begin(renderer,scene,mirror,proof);
      try { verify(mesh,mirror,{pieces,bounds},proof); } finally { ref.end(); }
    }
  }
  geometry.dispose();
  mesh.material.dispose();
}

function reflect() {
  const n=new THREE.Vector3(0,1,0);
  mirror.copy(camera);
  mirror.position.y=2*WATER_LEVEL-camera.position.y;
  const dir=camera.getWorldDirection(new THREE.Vector3()).reflect(n);
  mirror.up.set(0,1,0).applyQuaternion(camera.quaternion).reflect(n);
  mirror.lookAt(mirror.position.clone().add(dir));
  mirror.updateMatrixWorld(true);
  const plane=new THREE.Plane(n,-WATER_LEVEL).applyMatrix4(mirror.matrixWorldInverse);
  const v=new THREE.Vector4(...plane.normal.toArray(),plane.constant),p=mirror.projectionMatrix.elements;
  const q=new THREE.Vector4((Math.sign(v.x)+p[8])/p[0],(Math.sign(v.y)+p[9])/p[5],-1,(1+p[10])/p[14]);
  v.multiplyScalar(2/v.dot(q));
  p[2]=v.x;p[6]=v.y;p[10]=v.z+1-.0006;p[14]=v.w;
}

async function exercise(compact) {
  captured.clear();
  const start=checks,before=linear,after=measured;
  const terrain=new THREE.Group(), paint=new THREE.MeshLambertMaterial();
  paint.customProgramCacheKey=()=>'painted-continent';
  const {xs,zs}=atlas?continentAxes(compact):{
    xs:Array.from({length:131},(_,i)=>i*10-600),
    zs:Array.from({length:101},(_,i)=>i*10-500),
  };
  const ground=new THREE.PlaneGeometry(1,1,xs.length-1,zs.length-1);
  const points=ground.attributes.position;
  let heights, cut;
  if(atlas) {
    const {unpackTerrain}=await load('terrainPacket');
    const {GROVE_BYTES}=await load('terrainAtlas');
    const {cutDeckHeight}=await load('terrainRelief');
    const {WORLD_ISLANDS}=await import(new URL('world/graph/worldContent.ts',src));
    const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({
      x,z,ceiling:sampleContinentHeight(x,z)+.32,
    }));
    cut=(x,z)=>cutDeckHeight(x,z,sampleContinentHeight(x,z),cuts);
    const packet=readFileSync(atlas);
    const data=unpackTerrain(packet.buffer.slice(packet.byteOffset,packet.byteOffset+packet.byteLength),GROVE_BYTES);
    const [full,small]=new Uint32Array(data,0,2);
    assert.equal(points.count,compact?small:full);
    heights=new Float32Array(data,8+512*512*4+(compact?full*4:0),points.count);
  }
  let k=0;
  for(const z of zs)for(const x of xs) {
    const y=heights?(Number.isFinite(heights[k])?heights[k]:cut(x,z)):x>243&&x<312?20:x< -75?-4:2;
    points.setXYZ(k++,x,y,z);
  }
  ground.setDrawRange(0,ground.index.count);
  terrain.add(new THREE.Mesh(ground,paint));
  scene.add(terrain);
  bindTerrainHorizon(camera,terrain);
  const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,
    visibleGround:renderedGround(atlas?terrain:undefined)});
  if(compact)actor.usePhoneCamera();
  const stage=new GrandWorldLandmarks(false,compact);
  scene.add(stage.group);
  scene.updateMatrixWorld(true);
  assert.ok(captured.size>=8);
  const poses=[[-65,-18,1.51,-.15,9.7],[-88.897,12.75,0,.14,10.1]];
  for(const direction of [1,-1]) {
    for(let i=0;i<=30;i+=2) {
      const dx=direction>0?i:30-i;
      poses.push([-91-dx,10,direction*Math.PI/2,.11,9]);
      poses.push([154.5+dx,78,-direction*Math.PI/2,.11,10]);
    }
  }
  for(let i=0;i<24;i++)poses.push([164,78,i*Math.PI/12,.11,10]);
  for(const [w,h] of [[1920,1080],[844,390]]) {
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    for(const [i,[x,z,yaw,tilt,zoom]] of poses.entries()) {
      assert.ok(actor.restoreGroundPosition(x,z,yaw),'cannot restore '+[x,z,yaw]);
      actor.frameHallEntrance(tilt,zoom,true);
      camera.updateMatrixWorld(true);
      reflect();
      for(const lens of [mirror,camera]) {
        const isMirror=lens===mirror;
        for(let mode=0;mode<4;mode++) {
          renderer.extensions=mode===2?basic:multi;
          if(mode===1||mode===2)setPassWindow(lens,new THREE.Vector4(i%7,i%19,Math.trunc(w*.61),Math.trunc(h*.49)),w,h);
          else resetPassWindow(lens);
          const proof=isMirror?mirrorHorizonFor(scene,camera,mirror,frustum.setFromProjectionMatrix(passClip(matrix,mirror))):undefined;
          if(isMirror)ref.begin(renderer,scene,mirror,proof);
          try {
            for(const [mesh,partition] of captured) {
              verify(mesh,lens,partition,proof);
              if(i%19===0 && mode===0) {
                const saved=measured;
                verify(mesh,lens,partition,proof,true);
                assert.equal(measured,saved,'identical pose failed to reuse its selection');
                repeated++;
              }
            }
          } finally { if(isMirror)ref.end(); }
        }
      }
    }
  }
  const mesh=captured.keys().next().value;
  const g=mesh.geometry, {start:from,count}=g.drawRange;
  mesh.onBeforeRender(renderer,scene,camera,g,mesh.material,null);
  mesh.onBeforeShadow(renderer,mesh,camera,new THREE.OrthographicCamera());
  assert.deepEqual(g.drawRange,{start:from,count},'failed colour pass leaked into a shadow');
  assert.ok(measured-after<linear-before);
  console.log({compact,meshes:captured.size,checks:checks-start,linear:linear-before,measured:measured-after});
  actor.dispose();
  stage.dispose();
  stage.group.removeFromParent();
  terrain.removeFromParent();
  ground.dispose();
  paint.dispose();
}

try {
  boundaries();
  for(const compact of [false,true])await exercise(compact);
  assert.ok(repeated>0 && empty>0 && ranges>0);
  console.log('harbor intervals PASS',{checks,ranges,empty,repeated});
} finally {
  hooks.deregister();
  delete globalThis.recordHarborPartition;
}
