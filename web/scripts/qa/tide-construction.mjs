// Compare the procedural buffers to the last synchronous implementation.
// No GPU, screenshots or persistent user data are used by this check.
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {relative} from 'node:path';

const require=createRequire(import.meta.url);
const THREE=require('three');
const columns=Array.from({length:9},(_,row)=>Math.max(-20,46-row*8.4));
const spires=[[-42,-56,52,4.4],[44,-52,58,4.8],[-34,-14,38,3.6],
  [36,-10,42,3.8],[-48,28,36,3.6],[46,24,40,3.8],[-25,-110,62,5.4],[30,-122,72,6.2]];
const previous='1a0d49e';
async function factories(ref){
  const bundle=await build({
    stdin:{resolveDir:process.cwd(),contents:[
      "export * from './src/world/render/tideCrown'",
      "export {tidePavement} from './src/world/render/tideMasonry'",
      "export {addDawnHall} from './src/world/render/dawnHall'",
      "export {addGrottoGarden} from './src/world/render/grottoGarden'",
      "export {buildLunarCherry} from './src/world/render/painterly/cherry'",
      "export {PortalPreparation} from './src/world/render/PortalPreparation'",
    ].join(';')},
    plugins:ref?[{name:'original',setup(b){
      b.onLoad({filter:/[\\/](tideCrown|tideMasonry|grottoGarden|cherry|dawnHall)\.ts$/},({path})=>({
        contents:execFileSync('git',['show',ref+':'+relative(process.cwd(),path).split('\\').join('/')],{encoding:'utf8'}),loader:'ts',
      }));
    }}]:[],
    define:{'import.meta.env.DEV':'false'},format:'cjs',external:['three'],bundle:true,platform:'node',write:false,
  });
  const module={exports:{}};
  new Function('module','require',bundle.outputFiles[0].text)(module,require);
  return module.exports;
}
const before=await factories(previous),after=await factories();
const report={previous,meshes:[],stops:[],passed:false};
function fingerprint(parent) {
  return parent.children.map(mesh=>{
    const g=mesh.geometry,hash=createHash('sha256');
    for(const [name,attr] of Object.entries({index:g.index,...g.attributes})){
      if(!attr)continue;
      hash.update([name,attr.array.constructor.name,attr.itemSize,attr.normalized].join(' '));
      hash.update(Buffer.from(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength));
    }
    return {name:mesh.name,paint:mesh.material.name,cast:mesh.castShadow,receive:mesh.receiveShadow,
      position:mesh.position.toArray(),vertices:g.attributes.position.count,hash:hash.digest('hex')};
  });
}
function scene(){
  const group=new THREE.Group();
  const names=['pale','dark','bronze','arch','amber'];
  const coats=Object.fromEntries(names.map(name=>[name,new THREE.MeshBasicMaterial({name})]));
  for(let i=0;i<96;i++){
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(1+i/200,2,1),i%2?coats.pale:coats.dark);
    mesh.position.set(i*1.4,1,-3);
    mesh.castShadow=i%3===0;
    group.add(mesh);
  }
  return {group,coats};
}
function floor(z){
  if(z>=-2&&z<=22)return Math.sin((22-z)/24*Math.PI)*1.15;
  return z< -34?Math.min(1,(-34-z)/4)*.75:0;
}
function create(lib,low,incremental){
  const {group,coats}=scene();
  const calls=[];
  function run(name,fn){
    const t0=performance.now();
    let value=fn(),count=0,peakMs=0;
    if(incremental){
      for(;;){
        const start=performance.now();
        const result=value.next();
        peakMs=Math.max(peakMs,performance.now()-start);
        if(result.done){value=result.value;break;}
        count++;
      }
      assert.ok(count>0,name);
    }
    calls.push({name,count,elapsedMs:performance.now()-t0,peakMs});
    return value;
  }
  group.add(run('pavement',()=>lib.tidePavement(columns,low)));
  run('islets',()=>lib.tideIslets(group,spires,columns));
  run('static stone',()=>lib.batchTideStone(group,[coats.pale,coats.dark]));
  run('arcade',()=>lib.buildTideCrown(group,low,coats));
  run('garden',()=>lib.addGrottoGarden(group));
  const tree=run('cherry',()=>lib.buildLunarCherry(low));
  for(const geometry of [tree.trunk,tree.foliage])group.add(new THREE.Mesh(geometry,coats.pale));
  run('cavern',()=>lib.addDawnHall(group,floor,low,coats.dark,[]));
  const items=fingerprint(group);
  return {items,calls};
}
for(const low of [false,true]){
  const a=create(before,low,false),b=create(after,low,true);
  assert.deepEqual(b.items,a.items);
  report.meshes.push({low,items:b.items,old:a.calls,now:b.calls});
}
// Advance the actual scheduler with a synthetic frame budget to cancel exactly
// at the specified yield. Track detached pieces only during iterator.return().
async function interrupt(name,at,make){
  const {group,coats}=scene();
  const callbacks=new Map(),released=new Set();
  let id=0,t=0,disposed=0,steps=0,cancelling=false,unwound=false;
  const originalDispose=THREE.BufferGeometry.prototype.dispose;
  const saved=globalThis.performance;
  globalThis.performance={now:()=>t+=10};
  globalThis.requestAnimationFrame=fn=>{callbacks.set(++id,fn);return id};
  globalThis.cancelAnimationFrame=handle=>callbacks.delete(handle);
  THREE.BufferGeometry.prototype.dispose=function(){
    if(cancelling&&!unwound){
      assert.ok(!released.has(this));
      released.add(this);
    }
    originalDispose.call(this);
  };
  try{
    const room={
      def:{id:'tide-echo-ruins'},
      *assemble(){
        try{for(const _ of make(group,coats)){steps++;yield;}}
        finally{unwound=true;}
      },
      dispose(){
        assert.ok(unwound);
        group.children.forEach(m=>m.geometry.dispose());
        group.clear();disposed++;
      }
    };
    const renderer={extensions:{has:()=>true},info:{programs:[]}};
    let dragging=true;
    const job=new after.PortalPreparation(room,renderer,function*(){},()=>dragging);
    function frame(){
      assert.equal(callbacks.size,1);
      const [key,fn]=callbacks.entries().next().value;callbacks.delete(key);fn();
    }
    frame();assert.equal(steps,0);dragging=false;
    for(let i=0;i<at;i++)frame();
    assert.equal(steps,at);
    const pending=job.enter();
    cancelling=true;job.cancel();job.cancel();
    assert.equal(await pending,null);
    assert.equal(disposed,1);assert.ok(unwound);assert.equal(callbacks.size,0);
    assert.ok(released.size>0,name+' should release temporary geometry');
    report.stops.push({name,at,released:released.size,disposed});
  }finally{
    THREE.BufferGeometry.prototype.dispose=originalDispose;
    globalThis.performance=saved;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  }
}
await interrupt('islets',8,g=>after.tideIslets(g,spires,columns));
await interrupt('static stone',2,(g,m)=>after.batchTideStone(g,[m.pale,m.dark]));
const cuts=report.meshes[0].now.find(a=>a.name==='arcade').count;
await interrupt('arcade',cuts-5,(g,m)=>after.buildTideCrown(g,false,m));
await interrupt('garden',12,g=>after.addGrottoGarden(g));
await interrupt('cherry',6,()=>after.buildLunarCherry(false));
const cavern=report.meshes[0].now.find(a=>a.name==='cavern').count;
await interrupt('cavern',cavern-4,(g,m)=>after.addDawnHall(g,floor,false,m.dark,[]));
// A deterministic GL queue tests the back-pressure contract without assuming
// the driver will compile a given program within one refresh.
async function exerciseQueue(mode){
  let time=1000,draws=0,queries=0,cancelled=0;
  const saved=globalThis.performance;
  const frames=new Map();
  let id=0;
  const gl={extensions:{has:()=>mode!=='serial'},info:{programs:[]}};
  const room={def:{id:'test'},*assemble(){yield;},dispose(){cancelled++}};
  const states=[false,false],progress=[];
  function* link(){
    for(let i=0;i<2;i++){
      draws++;
      gl.info.programs.push({
        isReady:()=>states[i],
        getUniforms:()=>{assert.ok(states[i]);queries++},
      });
      yield (i+1)/2;
    }
  }
  globalThis.performance={now:()=>time};
  globalThis.requestAnimationFrame=fn=>{frames.set(++id,fn);return id};
  globalThis.cancelAnimationFrame=i=>frames.delete(i);
  const advance=(ms=16)=>{
    time+=ms;
    assert.equal(frames.size,1);
    const [key,cb]=frames.entries().next().value;
    frames.delete(key);cb();
  };
  try{
    const atDoor=mode.startsWith('door-');
    const job=new after.PortalPreparation(room,gl,link,undefined,atDoor);
    if(mode==='door-immediate')job.enter(value=>progress.push(value));
    advance();
    assert.equal(queries,0);
    if(atDoor){
      if(mode!=='door-immediate'){
        assert.equal(frames.size,0);
        assert.equal(draws,0);
        assert.equal(job.complete,false);
      }
      if(mode==='door-cancel'){
        job.cancel();job.cancel();
        assert.equal(await job.enter(),null);
        assert.equal(cancelled,1);
      }else{
        if(mode!=='door-immediate'){
          job.enter(value=>progress.push(value));job.enter();
          advance();
        }
        assert.equal(draws,1);
        advance();
        assert.equal(draws,1);
        advance();
        assert.equal(draws,2);
        assert.deepEqual(progress,[.5,1]);
        states.fill(true);
        advance();
        assert.equal(await job.enter(),room);
        assert.equal(queries,2);
      }
    }else if(mode==='serial'){
      assert.equal(draws,2);
      assert.equal(await job.enter(),room);
    }else{
      advance();
      assert.equal(draws,1);
      if(mode==='cancel'){
        job.cancel();job.cancel();
        assert.equal(await job.enter(),null);
        assert.equal(cancelled,1);
      }else{
        if(mode==='enter')job.enter();
        if(mode==='ready')states[0]=true;
        if(mode==='removed')gl.info.programs.shift();
        advance(mode==='timeout'?161:16);
        assert.equal(draws,2);
        assert.equal(queries,0);
        assert.equal(job.complete,false);
        states.fill(true);
        advance();
        assert.equal(await job.enter(),room);
        assert.equal(job.complete,true);
        assert.equal(queries,mode==='removed'?1:2);
      }
    }
    assert.equal(frames.size,0);
    return {mode,draws,queries,cancelled};
  }finally{
    globalThis.performance=saved;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  }
}
report.queues=[];
for(const mode of ['serial','cancel','enter','ready','removed','timeout','door-enter','door-cancel','door-immediate'])report.queues.push(await exerciseQueue(mode));
report.passed=true;
if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(report,null,2));
console.log('vertices',report.meshes.map(o=>o.items.reduce((n,i)=>n+i.vertices,0)),
 'released',report.stops.map(o=>o.released));
