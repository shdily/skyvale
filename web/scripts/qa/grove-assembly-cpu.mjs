// CPU-only. Run node --single-threaded --v8-pool-size=1 scripts/qa/grove-assembly-cpu.mjs
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const src = new URL('../../src/',import.meta.url);

// An isolated module graph recovers the pre-K45 inlet at every probe,
// including the off-centre soil samples used to fit each root. All other
// relief, vegetation, doors and builders come from the running revision.
const prior='?beforeSouthApron';
function restoreInlet(source){
  const patch=/let tide=z\+21\*roll\+10\*grain;[\s\S]*?return old\+\(h-old\)\*blend\(tide,474,546\)\+apron;/g;
  assert.equal(source.match(patch)?.length,1,'expected exactly one southern apron');
  return source.replace(patch,'return old+(h-old)*blend(z+21*roll+10*grain,474,546);');
}
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) return next(id, context);
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    if(context.parentURL?.endsWith(prior)&&/\/(terrainRelief|frontierRelief)\.ts$/.test(url.pathname))url.search=prior;
    return { url:url.href, shortCircuit:true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    if (url.endsWith('.json')) return {format:'module', shortCircuit:true, source:'export default '+readFileSync(new URL(url),'utf8')};
    if (!new URL(url).pathname.endsWith('.ts')) return next(url, context);
    let source=readFileSync(new URL(url),'utf8');
    if(url.endsWith('/frontierRelief.ts'+prior))source=restoreInlet(source);
    return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
  },
});
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const { PineAndCrystalGroves,sampleContinentHeight }=await import('@/world/render/macroTerrain');
const { SANCTUARIES }=await import('@/world/rpg/sanctuaries');
const { crowdsLodge }=await import('@/world/render/lodgeSites');
const args=compact=>[compact,[],sampleContinentHeight,SANCTUARIES,crowdsLodge];

function signature(g) {
  const hash=createHash('sha256'), geometries=new Set(),materials=new Set();
  const write=v=>hash.update(JSON.stringify(v));
  const attr=(name,a)=>{
    if(!a)return;
    write([name,a.itemSize,a.count,a.array.constructor.name,a.normalized]);
    hash.update(new Uint8Array(a.array.buffer,a.array.byteOffset,a.array.byteLength));
  };
  const geometry=geo=>{
    if(geometries.has(geo))return;
    geometries.add(geo);
    write([geo.boundingSphere,geo.boundingBox]);
    for(const [name,a] of Object.entries(geo.attributes))attr(name,a);
    attr('index',geo.index);
  };
  let instances=0,draws=0;
  g.group.traverse(obj=>{
    write([obj.name,obj.type,obj.children.length,obj.visible]);
    if(!obj.geometry)return;
    const mat=obj.material;
    materials.add(mat);
    draws++;
    write([obj.castShadow,obj.receiveShadow,obj.customDepthMaterial===g.crownDepth,
      obj.renderOrder,obj.boundingSphere,obj.boundingBox,mat.type,mat.side,mat.vertexColors,mat.transparent,mat.color?.getHexString()]);
    geometry(obj.geometry);
    if(obj.isInstancedMesh){
      instances+=obj.count;
      attr('matrix',obj.instanceMatrix);
      attr('tint',obj.instanceColor);
    }
  });
  for(const card of g.coniferCards)geometry(card);
  write([g.crowns,g.stoneBounds,g.coniferBatches.map(b=>b.bounds),g.groveProps.map(p=>p.bounds)]);
  return {trees:g.crowns.length,stones:g.stoneBounds.length,instances,draws,geometries:geometries.size,materials:materials.size,hash:hash.digest('hex')};
}

// Captured from the unsliced constructor with the same terrain and doors.
// Includes typed geometry, per-instance colours/matrices and both LOD bounds.
// The fitted roots add only groveRoot and the bark's instanceColor. Without
// those two attributes the wind-carved stone signatures remain unchanged.
const originals=[
  '130721a72512f0e7bab1b2cc994695162ca1128783ea6c79d8593dd860c766b3',
  'edb9edf3e440b9bb48a22d151f0b96f3dedcf5af89e15fcf510c442356830256',
];


// K45 smooths the southern seam between z=470 and z=482. These are the
// only affected grove roots in the K44 capture. Keep exact coordinates
// rather than matching a rectangular area or accepting a second hash on
// failure. The last two roots are culled by compact mode's seeded thinning.
// [x, z, pre-grade ground, graded ground]
const southRoots=[
  [-101.6158783597275,478.61770446922174,30.624634882155085,30.87269928058059],
  [-6.298748225635919,472.92908417608993,33.247176564578425,33.667278995055],
  [156.5251426850917,479.75852433280863,48.58243959030307,48.84401873403123],
  [695.3783701622814,478.66577856644284,55.734497509061164,55.995919281642074],
  [-6.346375957886259,478.9161971765397,32.4979126389408,32.64769946390744],
  [15.39796275086059,472.64005725362216,28.258977134913582,28.32456252313642],
];
const gradedSignatures=[
  '4a720f5e7e001dcace448d4065ba970b5ee8a398b8145964b1b54a1a011c4adc',
  'bf5765170e418fe36be6f5a8ff562d36b978baa8646849ddb071ccb047e727b2',
];

function southGrade(ground){
  const heights=southRoots.map(([x,z])=>ground(x,z));
  const graded=heights[0]===southRoots[0][3];
  assert.deepEqual(heights,southRoots.map(row=>row[graded?3:2]),'unexpected or mixed southern grade');
  return graded;
}
const graded=southGrade(sampleContinentHeight);

const historicalHeight=graded?
  (await import(new URL('world/render/macroTerrain.ts'+prior,src))).sampleContinentHeight:sampleContinentHeight;
assert.equal(southGrade(historicalHeight),false,'historical terrain was not recovered');
assert.throws(()=>southGrade((x,z)=>x===southRoots[0][0]?southRoots[0][3]:historicalHeight(x,z)),
  /mixed southern grade/);

function checkShore(assembled,compact,data){
  const mode=Number(compact);
  if(!graded){
    assert.equal(data.hash,originals[mode]);
    return;
  }
  const input=args(compact);
  input[2]=historicalHeight;
  const before=new PineAndCrystalGroves(...input);
  try{
    const original=signature(before);
    assert.equal(original.hash,originals[mode],'K44 scene replay');
    assert.deepEqual(data,{...original,hash:gradedSignatures[mode]},'K45 scene signature and budgets');
    assert.deepEqual(assembled.stoneBounds,before.stoneBounds,'stone collisions');
    const roots=southRoots.slice(0,compact?4:6);
    const changed=new Map();
    for(const [i,old] of before.crowns.entries()){
      const current=assembled.crowns[i];
      const root=roots.find(([x,z])=>x===old.x&&z===old.z);
      if(!root){
        assert.deepEqual(current,old,'tree outside the inlet '+i);
        continue;
      }
      const [,z,low,high]=root;
      assert.ok(z>470&&z<482&&high>low&&high-low<.43);
      assert.equal(old.y,low-.09,'K44 planting height');
      assert.deepEqual(current,{...old,y:high-.09},'only the planting height may change');
      changed.set(root,new Set());
    }
    assert.equal(changed.size,roots.length);
    const tiles=g=>{
      const list=[];
      g.group.traverse(o=>{if(o.isInstancedMesh)list.push(o);});
      return list;
    };
    const a=tiles(before),b=tiles(assembled);
    assert.equal(a.length,b.length);
    const bends=[];
    const at=(matrix,start)=>roots.find(([x,z])=>Math.fround(x)===matrix[start+12]&&Math.fround(z)===matrix[start+14]);
    let shiftCount=0;
    for(const [index,mesh] of b.entries()){
      const old=a[index];
      const from=old.instanceMatrix.array,to=mesh.instanceMatrix.array;
      assert.equal(from.length,to.length);
      const beforeColour=old.instanceColor?.array,colour=mesh.instanceColor?.array;
      assert.equal(beforeColour?.length,colour?.length);
      // Bark stores root-bend bytes in the otherwise unused RGB slots.
      // They sample the soil beside the trunk, not merely its centre.
      if(colour)for(let j=0;j<colour.length;j++){
        if(beforeColour[j]===colour[j])continue;
        const root=at(to,Math.floor(j/3)*16);
        assert.ok(root&&mesh.geometry.attributes.groveRoot,'colour drift outside fitted roots');
        bends.push([roots.indexOf(root),j%3,beforeColour[j]*16777216,colour[j]*16777216]);
      }
      for(let j=0;j<to.length;j++){
        if(to[j]===from[j])continue;
        assert.equal(j%16,13,'only matrix Y translations can change');
        const root=at(to,j-13);
        assert.ok(root,'moved a non-coastal instance');
        assert.equal(from[j],Math.fround(root[2]-.09-.30));
        assert.equal(to[j],Math.fround(root[3]-.09-.30));
        const attrs=mesh.geometry.attributes;
        const part=attrs.groveRoot?'trunk':attrs.dabColour?'foliage':null;
        assert.ok(part&&!changed.get(root).has(part),'missing or duplicate tree part');
        changed.get(root).add(part);
        shiftCount++;
      }
    }
    for(const parts of changed.values())assert.deepEqual(parts,new Set(['trunk','foliage']));
    assert.equal(shiftCount,2*roots.length);
    assert.deepEqual(bends,[[2,0,0,31],[3,0,compact?7:8,0],[3,2,0,10]],'unexpected root refit');
    console.log('replayed K44 southern grove',{compact,trees:changed.size,shiftCount,bends:bends.length});
  }finally{before.dispose();}
}

// The revised river/shore grades admit 27 more trees (17 on compact).
// Check every trunk and rock against the actual collision index, including
// relocated stems that are unlikely to be found by the random probes.
function checkPopulation(g,compact,data) {
  const counts=compact?[764,181,2240,577]:[1280,232,3980,691];
  assert.deepEqual([data.trees,data.stones,data.instances,data.draws],counts);
  for(const {x,y,z,s} of g.crowns){
    assert.ok(s>0 && g.obstacleTop(x,z,0)>=y+17*s,'missing trunk obstacle');
  }
  for(const {x,z,top} of g.stoneBounds){
    assert.ok(g.obstacleTop(x,z,0)>=top,'missing stone obstacle');
  }
}

function compareProbes(a,b) {
  const eye=new THREE.Vector3(),aim=new THREE.Vector3(),boom=new THREE.Vector3(7,1.7,-9);
  for(const {x,y,z} of [...a.crowns,...a.stoneBounds]){
    eye.set(x-3,y+1.5,z+4);
    aim.copy(eye).add(boom);
    assert.equal(a.obstacleTop(x,z,.45),b.obstacleTop(x,z,.45));
    assert.equal(a.trunkLimit(eye,boom),b.trunkLimit(eye,boom));
    assert.equal(a.canopyInView(eye,aim,.3),b.canopyInView(eye,aim,.3));
  }
}

for(const compact of [false,true]){
  const inputs=args(compact);
  let heights=0,maxHeights=0;
  inputs[2]=(x,z)=>{heights++;return sampleContinentHeight(x,z);};
  const it=PineAndCrystalGroves.assemble(...inputs);
  const timings=[];
  let state;
  const start=performance.now();
  do {
    heights=0;
    const t=performance.now();
    state=it.next();
    timings.push(performance.now()-t);
    maxHeights=Math.max(maxHeights,heights);
    if(!state.done)assert.equal(state.value,undefined,'only cooperative startup yields');
  } while(!state.done);
  const elapsed=performance.now()-start;
  assert.ok(maxHeights>0&&maxHeights<=64,'height probes must be sliced');
  assert.ok(timings.length>1000,'per-stand and per-rock work must yield');
  const assembled=state.value;
  assert.ok(assembled instanceof PineAndCrystalGroves);
  const data=signature(assembled);
  checkPopulation(assembled,compact,data);
  checkShore(assembled,compact,data);
  const direct=new PineAndCrystalGroves(...args(compact));
  assert.deepEqual(signature(direct),data);
  compareProbes(assembled,direct);
  for(const limit of [90,1000]){
    const scheduler={isSphereVisible:(_x,_y,_z,_r,range)=>range>limit};
    for(const g of [assembled,direct])g.update(.25,scheduler,compact);
    assert.deepEqual(signature(assembled),signature(direct));
  }
  for(const g of [assembled,direct]){
    g.dispose();
    g.dispose();
    assert.equal(g.group.children.length,0);
    assert.equal(g.resources.size,0);
  }
  timings.sort((a,b)=>a-b);
  const round=n=>Math.round(n*100)/100;
  console.log({compact,...data,steps:timings.length,maxHeights,ms:round(elapsed),
    p99:round(timings[Math.ceil(.99*timings.length)-1]),max:round(timings.at(-1))});
}

// Interrupt a delegated step while the current object is still private.
// Instrument allocations on these local Three prototypes only for this test.
function interrupt(phase) {
  const created=new Set(),released=new Set(),restore=[];
  let observed=false,tiles=0,rocks=0;
  function wrap(proto,name,before) {
    const original=proto[name];
    proto[name]=function(...args){
      before(this,...args);
      return original.apply(this,args);
    };
    restore.push(()=>{proto[name]=original;});
  }
  function free(resource) {
    assert.ok(!released.has(resource),'double disposal of '+resource.type);
    released.add(resource);
  }
  try {
    wrap(THREE.BufferGeometry.prototype,'setAttribute',(g,name,a)=>{
      created.add(g);
      if(phase==='canopy'&&name==='dabVariation')observed=true;
      // The rock template has eleven 18-vertex rings plus its two poles.
      if(phase==='stone'&&tiles>0&&name==='position'&&a.count===200)observed=true;
    });
    wrap(THREE.Material.prototype,'setValues',material=>created.add(material));
    wrap(THREE.InstancedMesh.prototype,'setMatrixAt',obj=>{
      if(!created.has(obj))tiles++;
      created.add(obj);
      if(phase==='tiles'&&tiles>=12)observed=true;
    });
    wrap(THREE.BatchedMesh.prototype,'setCustomSort',batch=>{
      created.add(batch);
      created.add(batch._matricesTexture);
      created.add(batch._indirectTexture);
    });
    wrap(THREE.BatchedMesh.prototype,'addGeometry',()=>{
      rocks++;
      if(phase==='batch'&&rocks===3)observed=true;
    });
    for(const type of [THREE.BufferGeometry,THREE.Material,THREE.InstancedMesh,THREE.BatchedMesh,THREE.Texture]){
      wrap(type.prototype,'dispose',free);
    }
    let step=0;
    if(phase==='throw'){
      const failing=PineAndCrystalGroves.assemble(true,[],()=>{ throw new Error('ground unavailable'); });
      assert.throws(()=>{while(!failing.next().done)step++;},/ground unavailable/);
      assert.ok(failing.next().done);
    } else {
      const steps=PineAndCrystalGroves.assemble(...args(true));
      do {
        assert.equal(steps.next().done,false,'missed interruption at '+phase);
        step++;
      } while(phase!=='start'&&!observed);
      assert.deepEqual(steps.return(),{value:undefined,done:true});
      assert.equal(steps.next().done,true);
      assert.equal(steps.return().done,true);
    }
    assert.ok(created.size>0);
    for(const resource of created)assert.ok(released.has(resource),phase+' leaked '+resource?.type);
    return {phase,step,created:created.size,disposed:released.size};
  } finally {
    for(const undo of restore.reverse())undo();
  }
}
for(const phase of ['start','throw','canopy','tiles','stone','batch'])console.log(interrupt(phase));
