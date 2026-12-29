// Node 24, from web. Pass the production atlas and optionally an unmodified
// pre-fix meadowField.ts for a byte comparison of the two historical paths.
// node --single-threaded scripts/qa/meadow-harbor.mjs ATLAS.bin [OLD_FIELD.ts]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const [packet,prior]=process.argv.slice(2);
assert.ok(packet,'Expected a continent-height binary');
const src=new URL('../../src/',import.meta.url);
const modules=new Set();
let loadingWorker=true;
registerHooks({
  resolve(id,context,next) {
    if (loadingWorker && id.startsWith('three')) throw Error('Rendering import in meadow worker');
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (/^(\.{1,2}\/|file:)/.test(id)) {
      const url=new URL(id,context.parentURL);
      for(const suffix of ['.ts','/index.ts']) {
        if(existsSync(fileURLToPath(url)+suffix)) return {url:url.href+suffix,shortCircuit:true};
      }
    }
    return next(id,context);
  },
  load(url,context,next) {
    const old=url.endsWith('/meadowField.ts?prior');
    if(!old && !url.endsWith('.ts'))return next(url,context);
    if(loadingWorker) {
      assert.doesNotMatch(url,/\/(macroTerrain|harborTimber|waterSurface|renderedGround|GrandWorldLandmarks)\.ts$/);
      modules.add(url);
    }
    let source=readFileSync(old?prior:new URL(url),'utf8');
    if(url.endsWith('/macroTerrain.ts'))source+='\nexport {visualContinentHeight};';
    return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
  },
});

const load=name=>import(new URL('world/render/'+name+'.ts',src));
let reply;
globalThis.self={
  postMessage(value,options) {
    assert.equal(options.transfer[0],value.buffer);
    reply=value;
  },
};
await load('painterly/meadow.worker');
loadingWorker=false;
assert.ok([...modules].some(url=>url.endsWith('/harborFloor.ts')));
const {growMeadow,clearPaths}=await load('painterly/meadowField');
const previous=prior?await import(new URL('world/render/painterly/meadowField.ts?prior',src)):null;
const THREE=await import('three');
const {terrainPlane}=await load('terrainPlane');
const {terrainSampler,onHarborDeck}=await load('terrainSampler');
const {renderedGround,harborFloor}=await load('renderedGround');
const layout=await load('harborFloor');
const timber=await load('harborTimber');
for(const key of ['HARBOR_MAIN_PLANKS','HARBOR_SIDE_PLANKS','HARBOR_CURB'])assert.equal(layout[key],timber[key]);
assert.equal(layout.harborFloor,harborFloor);
const {continentAxes,visualContinentHeight,sampleContinentHeight,WATER_LEVEL:water}=await load('macroTerrain');
const {MEADOW_GRID:N,MARGIN_ROWS:R,TERRAIN_W:w,TERRAIN_D:d,TERRAIN_CX:cx,GROVE_BYTES}=await load('terrainAtlas');
const {unpackTerrain}=await load('terrainPacket');
const atlas=unpackTerrain(Uint8Array.from(readFileSync(packet)).buffer,GROVE_BYTES);
assert.ok(atlas,'Invalid terrain packet');
const counts=new Uint32Array(atlas,0,2);
const borders=new Float32Array(atlas,atlas.byteLength-GROVE_BYTES-8*R*N,2*R*N);
const digest=array=>createHash('sha256').update(array).digest('hex');
const float=Math.fround;
const main=float(water+1.68),side=float(water+1.55-.085+.198-.003),curb=float(water+1.55+.14+.19);
const coast={x:cx-w/2,y:-w/2,w};
// At the ordinary 3.28125 m spacing some 34 cm curbs receive no samples.
// This 12.5 cm grid includes a sample inside the 17.5 mm board/curb joint.
const detail={x:-135.9375,y:-32.9825,w:64};

function worker(source) {
  reply=undefined;
  self.onmessage({data:source});
  assert.ok(reply instanceof Float32Array);
  assert.equal(reply.length,4*N*N);
  return reply;
}

function prepareMargins(bounds,ground) {
  const margins=bounds===coast ? borders.slice() : new Float32Array(borders.length).fill(NaN);
  const step=bounds.w/N;
  for(let i=0;i<margins.length;i++) {
    if(Number.isFinite(margins[i]))continue;
    const row=Math.floor(i/N),j=row<R?row:row+N-2*R;
    margins[i]=ground(bounds.x+(i%N+.5)*step,bounds.y+(j+.5)*step);
  }
  return margins;
}

function probe(ground,raw) {
  for(const [x,z,y] of [
    [-111,10,main],[-111,7.42,main],[-111,7.24,curb],[-111,12.76,curb],
    [-96,7.065,side],[-96,7.08,curb],[-96,7.24,curb],[-96,7.42,main],
    [-96,-19.78,side],[-96,0,side],[-98.09,0,side],[-93.91,0,side],
  ]) {
    assert.equal(float(ground(x,z)),y);
    assert.equal(float(harborFloor(x,z)),y);
  }
  for(const [x,z] of [[-98.11,0],[-93.89,0],[-96,-20],[-111,7.06],[-111,12.94],[-99,7],[-75.4,10],[-134.4,10]]) {
    assert.equal(harborFloor(x,z),undefined);
    assert.equal(ground(x,z),raw(x,z));
  }
}

// Record discrepancies between the two untouched pre-fix algorithms first.
// These records never grant an exception when checking the new output.
function history(source,current,ground,raw) {
  if (!previous) return;
  const oldWorker=previous.fieldFromGrid(source);
  const oldLocal=new Float32Array(current.length);
  previous.growMeadow(coast,oldLocal,ground,undefined,water);
  const changes={worker:digest(oldWorker),local:digest(oldLocal),sideHeights:0,extraDeck:0,
    oldWorkerSlope:[],localClears:0};
  const bits=a=>new Uint32Array(a.buffer,a.byteOffset,a.length);
  const workerBits=bits(oldWorker),localBits=bits(oldLocal),now=bits(current);
  for(let i=0;i<N*N;i++) {
    const k=i*4,x=coast.x+(i%N+.5)*w/N,z=coast.y+(Math.floor(i/N)+.5)*w/N;
    const deck=harborFloor(x,z);
    if(workerBits[k]!==localBits[k]) {
      assert.equal(oldWorker[k],float(onHarborDeck(x,z)?water+1.68:raw(x,z)));
      assert.equal(oldLocal[k],float(deck??raw(x,z)));
      if(deck===undefined) {
        assert.ok(onHarborDeck(x,z));
        changes.extraDeck++;
      } else {
        assert.equal(float(deck),side);
        changes.sideHeights++;
      }
    }
    for(const channel of [1,2]) {
      if(workerBits[k+channel]===localBits[k+channel] || float(deck)===side)continue;
      // The two finite differences in the old slope calculation use
      // precisely these four neighbours. Trace the corresponding misplaced
      // deck endpoint. The current result must still match oldLocal below.
      const edge=[i-1,i+1,i-N,i+N].find(j=>workerBits[j*4]!==localBits[j*4]);
      assert.notEqual(edge,undefined,'Pre-existing gap away from a height change');
      const px=coast.x+(edge%N+.5)*w/N,pz=coast.y+(Math.floor(edge/N)+.5)*w/N;
      assert.ok(onHarborDeck(px,pz)&&harborFloor(px,pz)===undefined);
      changes.oldWorkerSlope.push({x,z,channel,worker:oldWorker[k+channel],local:oldLocal[k+channel]});
    }
  }
  // The only permitted change relative to the former rendered-ground
  // result is removing grass and flowers located on an actual side board.
  for(let k=0;k<current.length;k++) {
    if(localBits[k]===now[k])continue;
    const i=k>>2,x=coast.x+(i%N+.5)*w/N,z=coast.y+(Math.floor(i/N)+.5)*w/N;
    assert.equal(float(harborFloor(x,z)),side,'Changed outside the side deck');
    assert.ok(k%4===1||k%4===2);
    assert.ok(oldLocal[k]>0);
    assert.equal(now[k],0);
    assert.equal(workerBits[k],0);
    changes.localClears++;
  }
  assert.equal(changes.localClears,2*changes.sideHeights);
  return changes;
}

for(const compact of [false,true]) {
  const {xs,zs}=continentAxes(compact);
  assert.equal(xs.length*zs.length,counts[+compact]);
  const heights=new Float32Array(atlas,8+4*512*512+(compact?counts[0]*4:0),counts[+compact]);
  const plane=terrainPlane(w,d,xs,zs,heights,visualContinentHeight);
  const land=new THREE.Group(),mesh=new THREE.Mesh(plane);
  land.add(mesh);
  const raw=terrainSampler(plane,sampleContinentHeight),ground=renderedGround(land);
  probe(ground,raw);
  const xyz=plane.attributes.position.array.slice();
  for(const bounds of [coast,detail]) {
    const margins=prepareMargins(bounds,ground);
    const source={bounds,margins,water,xyz,cols:xs.length-1,rows:zs.length-1};
    const remote=worker(source);
    const fallback=new Float32Array(remote.length),local=new Float32Array(remote.length);
    growMeadow(bounds,fallback,ground,undefined,water);
    growMeadow(bounds,local,ground,margins,water);
    const hash=digest(remote);
    assert.equal(digest(fallback),hash,'Bare fallback mismatch');
    assert.equal(digest(local),hash,'Worker timeout fallback mismatch');
    const covered={main:0,side:0,curb:0};
    let grass=0,flowers=0;
    for(let i=0;i<N*N;i++) {
      const x=bounds.x+(i%N+.5)*bounds.w/N,z=bounds.y+(Math.floor(i/N)+.5)*bounds.w/N;
      const k=4*i,deck=harborFloor(x,z);
      assert.ok(Number.isFinite(remote[k]+remote[k+1]+remote[k+2]+remote[k+3]));
      assert.equal(remote[k],float(ground(x,z)));
      if(deck===undefined) {
        if(remote[k+1]>0)grass++;
        if(remote[k+2]>0)flowers++;
      } else {
        assert.equal(remote[k+1],0,'Grass on timber');
        assert.equal(remote[k+2],0,'Flowers on timber');
        const y=float(deck);
        assert.ok(y===main || y===side || y===curb);
        covered[y===main?'main':y===side?'side':'curb']++;
      }
    }
    assert.ok(covered.main>0 && covered.side>0);
    if(bounds===detail)assert.ok(covered.curb>0);
    else assert.ok(grass>0 && flowers>0);
    const historical=bounds===coast?history(source,remote,ground,raw):undefined;
    const obstacles=[{x:-22,z:37,radius:9},{x:0,z:0,radius:4},{x:192,z:241,radius:5}];
    const paving=[{x:-146,z:10,radius:16.2},{x:-77,z:13,radius:1.2}];
    for(const data of [remote,fallback,local])clearPaths(bounds,data,obstacles,paving);
    assert.equal(digest(remote),digest(local));
    assert.equal(digest(remote),digest(fallback));
    console.log(JSON.stringify({compact,area:bounds===coast?'continent':'jetty',workerModules:modules.size,
      channels:remote.length,hash,cleared:digest(remote),covered,grass,flowers,historical}));
  }
  mesh.material.dispose();
  plane.dispose();
}
delete globalThis.self;
