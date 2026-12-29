// Node 24, CPU only. From web:
// node --single-threaded scripts/qa/market-shell.mjs [reference web directory]
import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { verifyDistrictBudget } from './district-render-budget.mjs';

const local=new URL('../../src/',import.meta.url);
const src=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):local;
const area=new URL('world/render/',src);
const files=['MarketTown.ts','marketShell.ts'];
const hooks=registerHooks({
  resolve(id,context,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(/^(\.{1,2}\/|file:)/.test(id)){
      const url=new URL(id,context.parentURL);
      if(url.pathname.endsWith('.ts')&&url.search==='?unfiltered')return {url:url.href,shortCircuit:true};
      for(const suffix of ['','.ts','/index.ts']){
        const full=url.href+suffix;
        if(full.startsWith(area.href)&&files.includes(full.slice(area.href.length)))return {url:full,shortCircuit:true};
        if(suffix&&existsSync(new URL(full)))return {url:full,shortCircuit:true};
      }
    }
    return next(id,context);
  },
  load(id,context,next){
    const url=new URL(id);
    if(!url.pathname.endsWith('.ts'))return next(id,context);
    const raw=url.href.split('?')[0];
    const path=files.includes(raw.slice(area.href.length))?new URL(raw.slice(src.href.length),local):url;
    let code=readFileSync(path,'utf8');
    if(url.search==='?unfiltered'){
      assert.ok(code.includes('new MarketShell(compact)'));
      code=code.replaceAll('new MarketShell(compact)','new Craft(compact)');
    }
    return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(code,{mode:'transform'})};
  },
});
const load=name=>import(new URL(name,area));
const {MarketTown}=await load('MarketTown.ts');
const {MarketTown:Unfiltered}=await load('MarketTown.ts?unfiltered');
const {MarketShell}=await load('marketShell.ts');
const {Craft,FLAG,LEAF,WATER}=await load('marketCraft.ts');
const {CITY_LEAF}=await load('painterly/cityLeafPaint.ts');
const moving=new Set([FLAG,LEAF,CITY_LEAF,WATER]);
const loader={ssrLoadModule:path=>import(new URL('.'+path,src))};

// Stop the timing at the last affected assembly step. Include building
// each real market object, from the first cobble through the festoons.
function timed(Kind,compact){
  const town=new Kind(compact,true);
  const t=performance.now();
  let count=0;
  while(!town.group.children.some(m=>m.name==='帆旗')){
    assert.ok(!town.assembly.next().done);
    count++;
  }
  const elapsed=performance.now()-t;
  town.dispose();
  return {elapsed,count};
}
function profile(compact){
  const a=[],b=[];
  for(let i=0;i<10;i++){
    const order=i%2?[MarketTown,Unfiltered]:[Unfiltered,MarketTown];
    const [first,second]=order.map(k=>timed(k,compact));
    assert.equal(first.count,second.count);
    if(i>=3){
      a.push((i%2?second:first).elapsed);
      b.push((i%2?first:second).elapsed);
    }
  }
  const median=list=>+list.sort((x,y)=>x-y)[3].toFixed(2);
  return {beforeMs:median(a),afterMs:median(b)};
}

function exclusions(){
  const c=new MarketShell(false);
  c.box('#666',0,0,0,1,1,1);
  const flat=(x,kind=0)=>c.panel('#666',kind,[x,0,0],[x,.25,0],[x,0,.25]);
  flat(.5);flat(.4999);flat(.498);
  for(const kind of moving)flat(.02,kind);
  c.pennant('#666',[-.2,.1,0],[.2,.1,0],[0,-.1,.1]);
  const g=c.finish();
  assert.equal(g.index.count/3,12+2+moving.size+1);
  g.dispose();
  const split=new MarketShell(true);
  split.box('#666',-.4,0,0,.9,1,1);
  split.box('#666',.4,0,0,.9,1,1);
  split.panel('#fff',0,[-.2,.1,0],[.2,.1,0],[0,-.1,.1]);
  const other=split.finish();
  assert.deepEqual([...other.index.array.slice(-3)],[48,49,50]);
  other.dispose();
}

// Capture actual source ranges solely in the test. The oracle below uses
// the triangle coordinates emitted by Craft, not MarketShell's equations.
const solids=new WeakMap(),sources=new WeakMap();
const shape=Craft.prototype.shape,finish=Craft.prototype.finish;
function track(){
  Craft.prototype.shape=function(...args){
    const start=this.cursor,base=this.count;
    shape.apply(this,args);
    if(!(this instanceof MarketShell)||moving.has(args[2]))return;
    const template=args[0];
    if(!['BoxGeometry','CylinderGeometry','ConeGeometry','IcosahedronGeometry'].includes(template.type)
      &&!(template.type==='BufferGeometry'&&template.attributes.position.count===12&&template.index.count===60))return;
    if(!solids.has(this))solids.set(this,[]);
    solids.get(this).push({start,stop:this.cursor,base,end:this.count});
  };
  Craft.prototype.finish=function(){
    const g=finish.call(this);
    if(this instanceof MarketShell)sources.set(g,{solids:solids.get(this)??[],ids:g.index.array.slice()});
    return g;
  };
}
function restore(){
  Craft.prototype.shape=shape;
  Craft.prototype.finish=finish;
}

// Weld cap and side duplicates. Each undirected edge must have one face
// on either side. Normals come from the actual triangles and all vertices
// must be inside the resulting half-spaces up to Float32 rounding.
function reconstruct(points,ids,range){
  const {start,stop,base,end}=range;
  const list=points.slice(base,end),bounds=new THREE.Box3().setFromPoints(list);
  const center=bounds.getCenter(new THREE.Vector3());
  const planes=[],edges=new Map();
  const keys=list.map(v=>v.toArray().map(k=>Math.round(k*1e5)).join(','));
  function edge(a,b){
    const i=keys[a-base],j=keys[b-base],key=i<j?i+'|'+j:j+'|'+i;
    let pair=edges.get(key);
    if(!pair)edges.set(key,pair=[0,0]);
    pair[Number(i<j)]++;
  }
  for(let j=start;j<stop;j+=3){
    const a=ids[j],b=ids[j+1],c=ids[j+2];
    const tri=new THREE.Triangle(points[a],points[b],points[c]);
    if(tri.getArea()<1e-11)continue;
    edge(a,b);edge(b,c);edge(c,a);
    const plane=tri.getPlane(new THREE.Plane());
    if(plane.distanceToPoint(center)>0)plane.negate();
    planes.push(plane);
  }
  const closed=[...edges.values()].every(([a,b])=>a===1&&b===1);
  const convex=planes.every(plane=>list.every(p=>plane.distanceToPoint(p)<.00007));
  return {bounds,planes,closed,convex,base,end};
}

function prove(original,mesh,report){
  const source=original.geometry,g=mesh.geometry,record=sources.get(g);
  assert.equal(original.name,mesh.name);
  assert.equal(original.castShadow,mesh.castShadow);
  assert.equal(original.receiveShadow,mesh.receiveShadow);
  assert.deepEqual(g.boundingSphere,source.boundingSphere);
  for(const name of ['position','normal','pigment']){
    assert.deepEqual(g.attributes[name].array,source.attributes[name].array);
  }
  if(!record){
    assert.deepEqual(g.index.array,source.index.array);
    return;
  }
  assert.deepEqual(record.ids,source.index.array);
  const positions=g.attributes.position,pigment=g.attributes.pigment.array;
  const points=Array.from({length:positions.count},(_,id)=>new THREE.Vector3().fromBufferAttribute(positions,id));
  const solids=record.solids.map(range=>reconstruct(points,record.ids,range));
  const before=record.ids,after=g.index.array;
  let next=0;
  for(let cursor=0;cursor<before.length;cursor+=3){
    const ids=[before[cursor],before[cursor+1],before[cursor+2]];
    if(ids.every((v,k)=>v===after[next+k])){next+=3;continue;}
    assert.ok(ids.every(i=>!moving.has(pigment[4*i+3])),'discarded a moving surface');
    let depth=0;
    for(const s of solids){
      if(!s.closed||!s.convex||!s.planes.length||!s.bounds.containsPoint(points[ids[0]]))continue;
      if(!ids.every(id=>id<s.base||id>=s.end))continue;
      let clearance=Infinity;
      for(const plane of s.planes){
        for(const id of ids)clearance=Math.min(clearance,-plane.distanceToPoint(points[id]));
        if(clearance<.0002)break;
      }
      depth=Math.max(depth,clearance);
      if(depth>=.0002)break;
    }
    assert.ok(depth>=.0002,'no complete enclosing solid for '+mesh.name+' triangle '+cursor/3);
    report.minimumDepth=Math.min(report.minimumDepth,depth);
    report.removed++;
    report.byBatch[mesh.name]=(report.byBatch[mesh.name]??0)+1;
  }
  assert.equal(next,after.length,'source order or indices changed');
}

exclusions();
for(const compact of [true,false]){
  const report={compact,...profile(compact),minimumDepth:Infinity,removed:0,byBatch:{}};
  const original=new Unfiltered(compact);
  track();
  const town=new MarketTown(compact);
  restore();
  const before=original.group.children,after=town.group.children;
  assert.equal(after.length,before.length);
  for(let i=0;i<after.length;i++)prove(before[i],after[i],report);
  assert.ok(report.removed>0);
  console.log('market shell',JSON.stringify(report));
  original.dispose();
  await verifyDistrictBudget(loader,town,'market',compact);
  town.dispose();
}
hooks.deregister();
