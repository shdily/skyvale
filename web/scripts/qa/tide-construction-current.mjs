// Run directly from web/ with Node --single-threaded. The archived
// tide-construction.mjs and its original 1a0d49e comparison remain intact.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {historyEvidence} from './regression/history-evidence.mjs';
import {scene,THREE,tideInventory} from './regression/tide-arches.mjs';

const details=process.argv.includes('--head-analysis');
const [output]=process.argv.slice(2).filter(a=>a!=='--current' && a!=='--head-analysis');
const problems=[];
const archived=await readFile(new URL('./tide-construction.mjs',import.meta.url),'utf8');
const provenance=historyEvidence({file:'scripts/qa/tide-construction.mjs'},{},archived,problems);
assert.deepEqual(problems,[],'Original tide script must match the pinned source revision');
const {live,before,report}=await tideInventory(details);
report.archive=provenance;
const {PortalPreparation}=live;

// The stream reads the clock before work. A half-millisecond increment gives
// one construction yield per frame. Link tests control elapsed time directly.
async function withFrames(clockStep,test){
  const callbacks=new Map(),names=['performance','requestAnimationFrame','cancelAnimationFrame'];
  const saved=names.map(name=>Object.getOwnPropertyDescriptor(globalThis,name));
  let serial=0,time=1000;
  const pending=()=>callbacks.size;
  const tick=(elapsed=16)=>{
    time+=elapsed;
    assert.equal(pending(),1,'Only one scheduler frame may be outstanding');
    const [id,run]=callbacks.entries().next().value;
    callbacks.delete(id);
    run();
  };
  try{
    globalThis.performance={now:()=>time+=clockStep};
    globalThis.requestAnimationFrame=f=>{callbacks.set(++serial,f);return serial;};
    globalThis.cancelAnimationFrame=id=>callbacks.delete(id);
    const result=await test(tick,pending);
    assert.equal(pending(),0);
    return result;
  }finally{
    names.forEach((name,i)=>{
      if(saved[i])Object.defineProperty(globalThis,name,saved[i]);
      else delete globalThis[name];
    });
  }
}

async function stop(name,at){
  return withFrames(.5,async tick=>{
    const original=name==='published-cherry';
    const {group,tasks}=scene(original?before:live,false);
    const make=tasks[original?'cherry':name];
    const freed=new Set(),geometry=THREE.BufferGeometry.prototype;
    const dispose=geometry.dispose;
    let disposed=0,steps=0,unwound=false,dragging=true;
    const stage={
      def:{id:'tide-echo-ruins'},
      *assemble(){
        try{for(const _ of make()){steps++;yield;}}
        finally{unwound=true;}
      },
      dispose(){
        assert(unwound,'Dispose after generator.return()');
        for(const m of group.children)m.geometry.dispose();
        group.clear();
        disposed++;
      },
    };
    // Geometry IDs bound temporary allocations between the two sentinels.
    const marker=name==='cherry'?new THREE.BufferGeometry():null;
    marker?.dispose();
    const renderer={info:{programs:[]},extensions:{has:()=>true}};
    const job=new PortalPreparation(stage,renderer,function*(){},()=>dragging);
    tick();
    assert.equal(steps,0);
    dragging=false;
    for(let i=0;i<at;i++)tick();
    assert.equal(steps,at);
    const pending=job.enter();
    geometry.dispose=function(){
      if(!unwound){
        assert(!freed.has(this),'Double release in '+name);
        freed.add(this);
      }
      dispose.call(this);
    };
    try{
      job.cancel();job.cancel();
      assert.equal(await pending,null);
      assert.equal(disposed,1);
      assert(unwound);
    }finally{geometry.dispose=dispose;}
    let temporary;
    if(marker){
      const end=new THREE.BufferGeometry();
      temporary=end.id-marker.id-1;
      end.dispose();
      assert.equal(freed.size,temporary);
      assert.equal(temporary,0,'Defer spline geometry until completion');
    }else assert(freed.size>0,'No detached geometry released in '+name);
    return {name,at,released:freed.size,disposed,temporary};
  });
}

async function queue(mode){
  return withFrames(0,async (tick,pending)=>{
    const atDoor=mode.startsWith('door-'),ready=[false,false],progress=[];
    let draws=0,queries=0,cancelled=0;
    const stage={def:{id:'test'},*assemble(){yield;},dispose(){cancelled++;}};
    const programs=[];
    const renderer={info:{programs},extensions:{has:()=>mode!=='serial'}};
    function* submit(){
      for(let i=0;i<ready.length;i++){
        draws++;
        programs.push({isReady:()=>ready[i],getUniforms(){assert(ready[i]);queries++;}});
        yield (i+1)/ready.length;
      }
    }
    const job=new PortalPreparation(stage,renderer,submit,undefined,atDoor);
    const enter=()=>job.enter(value=>progress.push(value));
    const cancel=async()=>{
      job.cancel();job.cancel();
      assert.equal(await job.enter(),null);
    };
    const finish=async expected=>{
      assert.equal(draws,2);
      assert.equal(queries,0);
      ready.fill(true);
      tick();
      assert.equal(await job.enter(),stage);
      assert.equal(job.complete,true);
      assert.equal(queries,expected);
    };
    if(mode==='door-immediate')enter();
    tick();
    assert.equal(queries,0);
    if(atDoor){
      if(mode!=='door-immediate')assert.deepEqual([pending(),draws,job.complete],[0,0,false]);
      if(mode==='door-cancel'){
        await cancel();
        assert.equal(cancelled,1);
      }else{
        if(mode!=='door-immediate'){enter();job.enter();tick();}
        assert.equal(draws,1);
        tick();assert.equal(draws,1);
        tick();assert.deepEqual(progress,[.5,1]);
        await finish(2);
      }
    }else if(mode==='serial'){
      assert.equal(draws,2);
      assert.equal(await job.enter(),stage);
    }else{
      tick();assert.equal(draws,1);
      if(mode==='cancel'){
        await cancel();
        // Detach immediately, retain the submitted program until linking
        // finishes and never query uniforms on the cancelled job.
        assert.equal(cancelled,0);
        tick();assert.deepEqual([cancelled,draws],[0,1]);
        ready[0]=true;
        tick();assert.deepEqual([cancelled,draws,queries],[1,1,0]);
      }else{
        if(mode==='enter')job.enter();
        if(mode==='ready')ready[0]=true;
        if(mode==='removed')programs.shift();
        tick(mode==='timeout'?161:16);
        assert.equal(job.complete,false);
        await finish(mode==='removed'?1:2);
      }
    }
    return {mode,draws,queries,cancelled};
  });
}

const counts=Object.fromEntries(report.meshes[0].now.map(c=>[c.name,c.count]));
for(const [name,at] of [['islets',8],['static stone',2],['arcade',counts.arcade-5],
  ['garden',12],['published-cherry',6],['cherry',6],['cavern',counts.cavern-4]]){
  assert(at>0);
  report.stops.push(await stop(name,at));
}
for(const mode of ['serial','cancel','enter','ready','removed','timeout','door-enter','door-cancel','door-immediate']){
  report.queues.push(await queue(mode));
}
assert.equal(report.queues.length,9);
assert.equal(report.stops.length,7);
report.passed=true;
if(output)await writeFile(output,JSON.stringify(report,null,2));
console.log('Published geometry',report.comparisons.map(({low,fixed,unchanged,cypresses,maxPositionM,maxHeightM})=>
  ({low,fixed,unchanged,cypresses,maxPositionM,maxHeightM})));
console.log('Vertices',report.meshes.map(m=>m.items.reduce((n,i)=>n+i.vertices,0)),
  'queues',report.queues.length,'released',report.stops.map(o=>o.released));
