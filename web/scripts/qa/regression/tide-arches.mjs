// Current-only controls for the cut-stone artwork. All historical tree and
// architecture checks still run through the original comparison functions.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {relative} from 'node:path';
import {published, publishedSource} from './published-source.mjs';
import {classifyTide, compareTide, releasedParts} from './tide-integrity.mjs';

const archPath='src/world/render/painterly/cutStone.ts';
const arches=new Map([
  [11,['tide-arcade-voussoirs',182,'05cc1534cfc7de7f37195ffea2d2a34e74f41e1b97c7c1b351f073b9203c3170']],
  [16,['pointed-voussoir-arch',14,'8e4ecb8e97f06c648bea09e5fd4a15667776865695d8f056c2f323628319193e']],
  [17,['pointed-voussoir-arch',18,'7b50bb78c7975886bca703665c33036cf8060b25b5cab51ca3dcf8a692d20671']],
]);

export function compareArches(control,live){
  assert.equal(control.fixed.length,22);
  assert.equal(live.fixed.length,control.fixed.length);
  assert.deepEqual(live.art,control.art);
  assert.deepEqual(live.positions,control.positions);
  const differences=[];
  for(const [index,old] of control.fixed.entries()){
    const row=live.fixed[index],cut=arches.get(index);
    if(!cut){
      assert.deepEqual(row,old,'Unexpected change to '+old.name);
      continue;
    }
    const [name,stones,hash]=cut;
    assert.equal(old.name,name);
    assert.equal(old.vertices,stones*36);
    assert.deepEqual(row,{...old,vertices:stones*40,hash},'Unexpected arch change at '+index);
    differences.push({index,name,stones,published:old.hash,current:row.hash});
  }
  assert.equal(differences.length,arches.size);
  return differences;
}

const require=createRequire(import.meta.url);
export const THREE=require('three');
function fingerprint(mesh){
  const g=mesh.geometry,hash=createHash('sha256');
  for(const [name,attr] of Object.entries({index:g.index,...g.attributes})){
    if(!attr)continue;
    const a=attr.array;
    hash.update([name,a.constructor.name,attr.itemSize,attr.normalized].join(' '));
    hash.update(Buffer.from(a.buffer,a.byteOffset,a.byteLength));
  }
  return {name:mesh.name,paint:mesh.material.name,cast:mesh.castShadow,receive:mesh.receiveShadow,
    position:mesh.position.toArray(),vertices:g.attributes.position.count,hash:hash.digest('hex')};
}

// The published, live and restored-cutter scenes share the same fixture.
// Cancellation uses these same generators and their measured yield counts.
export function scene(lib,low){
  const group=new THREE.Group();
  const columns=Array.from({length:9},(_,i)=>Math.max(-20,46-i*8.4));
  const spires=[[-42,-56,52,4.4],[44,-52,58,4.8],[-34,-14,38,3.6],[36,-10,42,3.8],
    [-48,28,36,3.6],[46,24,40,3.8],[-25,-110,62,5.4],[30,-122,72,6.2]];
  const coats=Object.fromEntries(['pale','dark','bronze','arch','amber'].map(name=>
    [name,new THREE.MeshBasicMaterial({name})]));
  for(let i=0;i<96;i++){
    const box=new THREE.Mesh(new THREE.BoxGeometry(1+i/200,2,1),i%2?coats.pale:coats.dark);
    box.position.set(i*1.4,1,-3);
    box.castShadow=i%3===0;
    group.add(box);
  }

  const floor=z=>z>=-2&&z<=22?Math.sin((22-z)/24*Math.PI)*1.15:z< -34?Math.min(1,(-34-z)/4)*.75:0;
  return {group,coats,tasks:{
    pavement:()=>lib.tidePavement(columns,low),
    islets:()=>lib.tideIslets(group,spires,columns),
    'static stone':()=>lib.batchTideStone(group,[coats.pale,coats.dark]),
    arcade:()=>lib.buildTideCrown(group,low,coats),
    garden:()=>lib.addGrottoGarden(group),
    cherry:()=>lib.buildLunarCherry(low),
    cavern:()=>lib.addDawnHall(group,floor,low,coats.dark,[]),
  }};
}

function assemble(lib,low,mode){
  const {group,coats,tasks}=scene(lib,low);
  const calls=[];
  let tree,parts;
  for(const [name,make] of Object.entries(tasks)){
    const run=()=>{
      const t0=performance.now(),iterator=make();
      let count=0,peakMs=0,value;
      if(mode==='incremental'){
        for(;;){
          const start=performance.now(),step=iterator.next();
          peakMs=Math.max(peakMs,performance.now()-start);
          if(step.done){value=step.value;break;}
          count++;
        }
      }else{
        function* drain(){value=yield* iterator;}
        for(const _ of drain())count++;
      }
      assert(count>0,name);
      calls.push({name,count,elapsedMs:performance.now()-t0,peakMs});
      if(name==='pavement')group.add(value);
      if(name==='cherry'){
        tree=value;
        for(const g of [tree.trunk,tree.foliage])group.add(new THREE.Mesh(g,coats.pale));
      }
    };
    if(mode==='published' && name==='islets')parts=releasedParts(THREE,run);
    else run();
  }
  const items=group.children.map(fingerprint);
  return {items,calls,inventory:classifyTide(group,items,tree,parts)};
}

export async function tideInventory(details){
  const reference=publishedSource('tide');
  process.env.GOMAXPROCS='1';
  const {build}=await import('esbuild');
  async function factories(plugins=[]){
    const files=['tideCrown','tideMasonry','dawnHall','grottoGarden','painterly/cherry','PortalPreparation'];
    const bundle=await build({
      stdin:{resolveDir:process.cwd(),contents:files.map(f=>"export * from './src/world/render/"+f+"'").join(';')},
      format:'cjs',platform:'node',external:['three'],define:{'import.meta.env.DEV':'false'},
      bundle:true,write:false,plugins,
    });
    const module={exports:{}};
    new Function('module','require',bundle.outputFiles[0].text)(module,require);
    return module.exports;
  }
  // Independent builds avoid sharing geometry and material caches.
  const before=await factories([reference.plugin]);
  const live=await factories();
  const sync=await factories();
  const baseline=reference.evidence(),blob=baseline.blobs[archPath];
  assert.match(blob,/^[a-f0-9]{40}$/);
  const contents=execFileSync('git',['--no-replace-objects','cat-file','blob',blob],{
    windowsHide:true,encoding:'utf8',env:{...process.env,GIT_NO_LAZY_FETCH:'1'},
  });
  let replaced=0;
  const cutter={name:'published-arch-control',setup(api){
    api.onLoad({filter:/[\\/]painterly[\\/]cutStone\.ts$/},({path})=>{
      assert.equal(relative(process.cwd(),path).replaceAll('\\','/'),archPath);
      replaced++;
      return {contents,loader:'ts'};
    });
  }};

  const control=await factories([cutter]);
  assert.equal(replaced,1,'Expected one published stone cutter');
  const meshes=[],comparisons=[];
  const phases=run=>run.calls.map(({name,count})=>({name,count}));
  for(const low of [false,true]){
    const a=assemble(sync,low,'sync'),b=assemble(live,low,'incremental');
    assert.deepEqual(b.items,a.items);
    assert.deepEqual(b.inventory,a.inventory);
    assert.deepEqual(phases(b),phases(a));
    const head=assemble(before,low,'published'),restored=assemble(control,low,'sync');
    assert.deepEqual(phases(restored),phases(b));
    const comparison=compareTide(head.inventory,restored.inventory);
    const arches=compareArches(restored.inventory,b.inventory);
    assert.equal(comparison.fixed,22);
    assert.equal(comparison.cypresses,196);
    comparisons.push({low,...comparison,unchanged:comparison.fixed-arches.length,arches,
      cutterBlob:blob,...(details?{publishedMeshes:head.items}:{})});
    meshes.push({low,items:b.items,old:a.calls,now:b.calls});
  }
  return {before,live,report:{previous:published,baseline,comparisons,meshes,queues:[],stops:[],passed:false}};
}
