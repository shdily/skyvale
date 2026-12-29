// From web, node --single-threaded scripts/qa/gorge-rims-cpu.mjs [--repeat].
// CPU only. Compare every geometry and collision buffer in assembly order,
// plus the world-space bounds, trail blockers and visual clearance radii.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) specifier = new URL(specifier.slice(2),src).href;
    if (/^(\.{1,2}\/|file:)/.test(specifier)) {
      const url = new URL(specifier,context.parentURL);
      // Only the historical graph gets the original level pool floor.
      // Production modules and the variable-slope fixture remain independent.
      if (context.parentURL?.endsWith('?flat') && /\/(terrainRelief|riverGorges)$/.test(url.pathname)) {
        return {url:url.href+'.ts?flat',shortCircuit:true};
      }
      for (const suffix of ['.ts','/index.ts']) {
        if (existsSync(fileURLToPath(url)+suffix)) return {url:url.href+suffix,shortCircuit:true};
      }
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    const flat=url.endsWith('.ts?flat');
    if (flat) url=url.slice(0,-5);
    if (!url.endsWith('.ts')) return next(url,context);
    let source=readFileSync(new URL(url),'utf8');
    if (flat && url.endsWith('/riverGorges.ts')) {
      const incision=/bed\s*-=\s*plunge\s*\*[^;]+;/;
      assert.match(source,incision);
      source=source.replace(incision,'bed = drop.floorY;');
    }
    // Expose the renderer's private deck cut for this process only.
    if (url.endsWith('/macroTerrain.ts')) source+='\nexport {visualContinentHeight};';
    return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
  },
});
const load = file=>import(new URL('world/render/'+file+'.ts',src));
const {GorgeRockRims}=await load('GorgeRockRims');
const {GorgeSurface}=await load('GorgeSurface');
const {gridSampler}=await load('terrainSampler');
const current=await load('macroTerrain');
const historical=await import(new URL('world/render/macroTerrain.ts?flat',src));
function terrain(compact,flat) {
  const {continentAxes,visualContinentHeight,sampleContinentHeight}=flat?historical:current;
  const {xs,zs}=continentAxes(compact), stride=xs.length;
  const heights=new Float32Array(stride*zs.length).fill(NaN);
  return gridSampler(stride-1,zs.length-1,{
    getX:i=>Math.fround(xs[i%stride]),
    getZ:i=>Math.fround(zs[Math.floor(i/stride)]),
    getY:i=>{
      if(Number.isNaN(heights[i])) heights[i]=visualContinentHeight(xs[i%stride],zs[Math.floor(i/stride)]);
      return heights[i];
    },
  },sampleContinentHeight);
}
function snapshot(rims) {
  const hash=createHash('sha256');
  const add=value=>hash.update(JSON.stringify(value));
  add([rims.group.name,rims.obstacles,rims.outcrops]);
  const counts=[];
  for(const mesh of rims.group.children) {
    const g=mesh.geometry;
    const geo=[g.attributes.position.count,g.index.count/3];
    add([mesh.name,geo,g.boundingBox,g.boundingSphere]);
    for(const key of ['position','normal','tint','kind','poolLevel','index']) {
      const a=key==='index'?g.index:g.attributes[key];
      add([key,a.itemSize,a.normalized,a.array.constructor.name]);
      hash.update(a.array);
    }
    counts.push(geo);
  }
  for(const {x,z,width,depth,heights} of rims.surface.shelves) {
    add([x,z,width,depth]);
    hash.update(heights);
  }
  return {counts,digest:hash.digest('hex')};
}

function advance(ground,compact) {
  const timer=[];
  const it=GorgeRockRims.assemble(ground,compact);
  for (;;) {
    const start=performance.now();
    const result=it.next();
    timer.push(performance.now()-start);
    if(result.done) return {rims:result.value,timer};
    assert.equal(result.value,undefined);
  }
}

function metrics(timer) {
  const sorted=timer.slice().sort((a,b)=>a-b);
  const round=x=>+x.toFixed(4);
  return {steps:timer.length,total:round(timer.reduce((s,v)=>s+v,0)),
    p99:round(sorted[Math.floor(sorted.length*.99)]),
    peak:round(sorted.at(-1)),
    overBudget:sorted.filter(v=>v>1.2).length};
}

// Recorded before making construction resumable. The variable slope also
// takes one gorge over the Uint16 vertex limit, exercising the Uint32 path.
const slope=(x,z)=>20+.07*x+.02*z+3*Math.sin(.19*x+.2*z);
const before = [
  ['7b94a2671fa7960b167544caab2ed43a12095a2efee690d4f156e26817a30907',
   '4c06658fbeb1dd568ed2be14288cd11421dac4b1476bdc8764f9f6d242a536f3'],
  ['24a746ce94228ec3a74679ef5390478958023a94657c4047da8b6306a49fb3fb',
   '5f1c90dcdb7f9957313e24eedacdb087dff3a3f9dbe7090a18740968a097c502'],
];

// The scoured jet changes the bed sampled by submerged boulders. Keep the
// pre-scour reference above to test the original mesh, contacts and order.
const scoured = [
  '7394e415766aaef01a6686c8908667045e53f11c13f778416ff5c2df5aaeb7a3',
  '3531739d229d3d7480fa890a2eb651983384fe4f9d6ae901f1ead830f292954f',
];
for (const compact of [false,true]) {
  for (const fixture of ['slope','original-level-bed','continent']) {
    const real=fixture!=='slope',live=fixture==='continent';
    const ground=real ? terrain(compact,!live) : slope;
    // As in production, the underlying terrain grid is ready before
    // assembling the gorge. Only evaluate the knots actually sampled.
    const samples=[];
    const sync=new GorgeRockRims((x,z)=>{
      samples.push(x,z);
      return ground(x,z);
    },compact);
    assert.equal(samples.length/2,(live ? [12498,5767] : real ? [12552,5816] : [6672,3332])[+compact]);
    const reference=snapshot(sync);
    assert.equal(reference.digest,(live ? scoured : before[+real])[+compact]);
    const observed=new Float64Array(samples.length);
    let at=0;
    const {rims,timer}=advance((x,z)=>{
      observed[at++]=x;
      observed[at++]=z;
      return ground(x,z);
    },compact);
    assert.equal(at,samples.length);
    assert.deepEqual(observed,Float64Array.from(samples));
    assert.ok(rims instanceof GorgeRockRims);
    assert.deepEqual(snapshot(rims),reference);
    assert.equal(rims.group.children.length,3);
    assert.equal(rims.obstacles.length,41);
    assert.equal(rims.outcrops.length,35);
    const surface=new GorgeSurface();
    for (const {geometry} of rims.group.children) surface.add(geometry);
    assert.deepEqual(surface.shelves,rims.surface.shelves);
    const report={fixture,compact,...reference,groundQueries:at/2,...metrics(timer)};
    // Optional repeated runs expose the cost of the same slice across trials,
    // alongside raw peaks including synchronous compilation and GC.
    if(live && process.argv.includes('--repeat')) {
      const trials=[timer];
      for(let i=0;i<4;i++) {
        const trial=advance(ground,compact);
        assert.equal(trial.timer.length,timer.length);
        assert.deepEqual(snapshot(trial.rims),reference);
        trial.rims.dispose();
        trials.push(trial.timer);
      }
      report.peaks=trials.map(t=>metrics(t).peak);
      const median=timer.map((_,i)=>trials.map(t=>t[i]).sort((a,b)=>a-b)[2]);
      report.peakOfSliceMedians=metrics(median).peak;
    }
    console.log(JSON.stringify(report));
    sync.dispose();
    rims.dispose();
  }
}
// Abort before work, midway through stone, during buffer upload preparation,
// while a later shelf is projected, and after all three meshes are attached.
// Record allocations independently of the owner's disposal list.
function cancellation(stop) {
  const g=THREE.BufferGeometry.prototype, m=THREE.Material.prototype;
  const s=GorgeSurface.prototype, r=GorgeRockRims.prototype;
  const setAttribute=g.setAttribute, disposeGeometry=g.dispose, disposeMaterial=m.dispose;
  const addSteps=s.addSteps, disposeRims=r.dispose;
  const owned=[],disposed=[],materials=[];
  let group, projections=0, shelves, steps=0;
  g.setAttribute=function(name,attr) {
    if(name==='position') owned.push(this);
    return setAttribute.call(this,name,attr);
  };
  g.dispose=function() { disposed.push(this); return disposeGeometry.call(this); };
  m.dispose=function() { materials.push(this); return disposeMaterial.call(this); };
  s.addSteps=function*(geometry) {
    projections++;
    shelves=this.shelves;
    yield* addSteps.call(this,geometry);
  };
  r.dispose=function() {
    group=this.group;
    return disposeRims.call(this);
  };
  try {
    const sample=(x,z)=>{
      if(stop==='exception' && shelves?.length===1) throw new Error('cancelled terrain');
      return slope(x,z);
    };
    const it=GorgeRockRims.assemble(sample,true);
    function run() {
      for(;;) {
        if ((stop==='unstarted' && steps===0) || (stop==='stone' && steps===10)
          || (stop==='buffer' && owned.length===2)
          || (stop==='projection' && projections===2)
          || (stop==='attached' && shelves?.length===3)) break;
        assert.equal(it.next().done,false,'unexpected completion at '+stop);
        steps++;
      }
    }
    if(stop==='exception') assert.throws(run,/cancelled terrain/);
    else run();
    assert.equal(it.return().done,true);
    assert.equal(it.next().done,true);
    assert.equal(materials.length,steps ? 1 : 0,stop);
    assert.equal(group?.children.length ?? 0,0,stop);
    assert.equal(disposed.length,owned.length,stop);
    owned.forEach((geometry,i)=>assert.strictEqual(disposed[i],geometry,stop));
    if(stop==='buffer') assert.ok(!owned[1].index,'not a partial buffer');
    if(stop==='projection') assert.equal(shelves.length,1,'partly projected shelf leaked');
    if(stop==='attached') assert.equal(owned.length,3);
  } finally {
    g.setAttribute=setAttribute;
    g.dispose=disposeGeometry;
    m.dispose=disposeMaterial;
    s.addSteps=addSteps;
    r.dispose=disposeRims;
  }
}

for(const stop of ['unstarted','stone','buffer','projection','attached','exception']) cancellation(stop);
console.log('All six mesh and collision fixtures, synchronous surfaces and six cancellation cases passed.');
