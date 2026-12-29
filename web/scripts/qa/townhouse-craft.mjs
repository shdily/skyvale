// Node 24, CPU only. node --single-threaded scripts/qa/townhouse-craft.mjs
// Optional web directory supplies unstaged dependencies for an isolated run.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const local=new URL('../../src/world/render/',import.meta.url);
const src=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):new URL('../../src/',import.meta.url);
const render=new URL('world/render/',src);
const hooks=registerHooks({
  resolve(id,ctx,next){
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(/^(\.{1,2}\/|file:)/.test(id)){
      const url=new URL(id,ctx.parentURL);
      for(const ext of ['.ts','/index.ts']){
        const full=url.href+ext;
        if(full===render.href+'townhouseCraft.ts'||existsSync(new URL(full)))return {url:full,shortCircuit:true};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.endsWith('.ts'))return next(url,ctx);
    const staged=url.startsWith(render.href)&&/\/(townRoofs|townhouseCraft)\.ts$/.test(url);
    const raw=readFileSync(staged?new URL(url.slice(render.href.length),local):new URL(url),'utf8');
    return {format:'module',source:stripTypeScriptTypes(raw,{mode:'transform'}),shortCircuit:true};
  },
});
const load=name=>import(new URL(name+'.ts',render));
const {townhouse,roof,tileTurret}=await load('townRoofs');
const {Craft,TILE,WOOD,LAMP,FABRIC}=await load('marketCraft');
const {GardenQuarter}=await load('gardenQuarters');
const {Facade}=await load('townDetail');
const {TOWN_HOUSES}=await load('townPlan');
const {MARKET,hitsMarket}=await load('marketLayout');
hooks.deregister();

// The station still receives the same gambrel, crossing roof and turret.
const station={base:new Craft(false),near:new Craft(false)};
roof(station,61,-30,13.016,24.19,27.41,6.91,'#c84057','gambrel',true);
roof(station,61,-21.89,12.86,11.91,11.16,5.82,'#bc3447','cross');
tileTurret(station,69.44,-20.67,16.72,3.38,6.93,'#248778');
assert.deepEqual(Object.values(station).map(c=>{
  const g=c.finish(),counts=[g.index.count/3,g.attributes.position.count];
  g.dispose();return counts;
}),[[808,1756],[624,1248]]);

const close=(a,b)=>Math.abs(a-b)<.00004;
const key=(x,y,z)=>[x,y,z].map(v=>Math.round(v*1e4)).join(',');
const windows=[],original=Facade.prototype.window;
Facade.prototype.window=function(...args){
  windows.push({wall:this,args});
  return original.apply(this,args);
};
const stats=[];
for(const compact of [false,true]){
  const rows=[],quarters=new Map(),plots=new Map();
  for(const lot of TOWN_HOUSES){
    const {x,z,w,d,h,rise,face,roof:kind}=lot;
    const tag=kind+' @ '+[x,z];
    windows.length=0;
    const art={base:new GardenQuarter(compact,plots),near:new Craft(compact)};
    townhouse(art,lot);
    const base=art.base.finish(),near=art.near.finish();
    const seen=new Set(),points=[];
    for(const g of [base,near]){
      const {position:p,normal:n,pigment}=g.attributes;
      const verts=[];
      for(let i=0;i<p.count;i++){
        const u=p.getX(i),y=p.getY(i),v=p.getZ(i);
        assert(Number.isFinite(u+y+v)&&y>=-.00501,tag);
        assert(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<.015,tag+' invalid normal');
        // The centre door moulding bites 5 mm into the paving.
        assert(hitsMarket(MARKET.x+u,MARKET.z+v,0,MARKET.y+Math.max(0,y)),tag+' outside solid '+[u,y,v]);
        points.push({u,y,v,k:pigment.array[4*i+3],depth:(v-z)*face-d/2});
        verts.push(key(u,y,v));
      }
      const idx=g.index.array;
      for(let i=0;i<idx.length;i+=3){
        const face=[verts[idx[i]],verts[idx[i+1]],verts[idx[i+2]]].sort();
        assert(face[0]&&face[0]!==face[1]&&face[1]!==face[2],tag+' collapsed face');
        const k=face.join('|');
        assert(!seen.has(k),tag+' duplicate face '+k);
        seen.add(k);
      }
    }
    // Test the returned jambs on both sides of every lower opening and
    // every upper opening facing the street. Use the real yaw of each wall.
    const wood=points.filter(p=>p.k===WOOD);
    const has=(x,y,z)=>wood.some(p=>close(p.u,x)&&close(p.y,y)&&close(p.v,z));
    let frames=0;
    for(const {wall,args:[u,y,width]} of windows){
      if(y>=4&&!close(wall.z,z+face*d/2))continue;
      for(const s of [-1,1]){
        const a=u+s*(width/2+.026);
        assert(has(...wall.point(a,y,0))&&has(...wall.point(a,y,.198)),tag+' open jamb');
      }
      frames++;
    }
    // Both ends of every lip have to rise above both inner shoulders.
    const axes=kind==='belfry'?[0,1]:[kind==='mill'||kind==='oven'?1:0];
    for(const axis of axes)for(const s of [-1,1]){
      const run=(axis?w:d)/2+(kind==='belfry'?1.06:.87);
      const edge=points.filter(p=>p.k===TILE&&close((axis?p.v-z:p.u-x)*s,(axis?d:w)/2+1.06));
      const shoulders=edge.filter(p=>Math.abs(axis?p.u-x:p.v-z)<run-1);
      assert(shoulders.length>=2,tag+' missing eave');
      for(const end of [-1,1]){
        const corner=edge.find(p=>close((axis?p.u-x:p.v-z)*end,run));
        assert(corner&&corner.y>shoulders[0].y+.19,tag+' flat or open corner');
      }
    }
    let lights=0;
    if(kind==='belfry'||kind==='mill')for(const s of [-1,1]){
      const u=x+s*(Math.min(7.1,w*.45)*.5-(kind==='mill'?.96:.42));
      const depth=kind==='mill'?.925:1.49;
      const centre=points.filter(p=>close(p.depth,depth)&&close(p.u,u));
      assert(centre.some(p=>close(p.y,3.226))&&centre.some(p=>close(p.y,3.996)),tag+' lamp mounting');
      for(const q of [-.357,0,.357]){
        assert(!hitsMarket(MARKET.x+u,MARKET.z+z+face*(d/2+depth+q),0,MARKET.y+3.17),tag+' blocked passage');
      }
      lights++;
    }
    const signature={
      belfry:p=>p.k===LAMP&&p.y>h+rise*.685,
      fan:p=>p.k===0&&close(p.depth,.74)&&p.y>h,
      gambrel:p=>p.k===WOOD&&close(p.depth,.776)&&p.y>h,
      lean:p=>p.k===FABRIC&&close(p.depth,.932)&&p.y>h,
      cross:p=>p.k===WOOD&&close(p.depth,1.765)&&p.y>4.7&&p.y<5.6,
      mill:p=>p.k===FABRIC&&close(p.depth,1.314),
      oven:p=>p.k===WOOD&&close(p.depth,.165)&&p.y<3.1,
    }[kind];
    assert(points.filter(signature).length>=6,tag+' missing trade detail');
    const quarter=(x<-51?'W':'E')+(z<0?'N':'S');
    const totals=quarters.get(quarter)??[0,0];
    totals[0]+=base.attributes.position.count;
    totals[1]+=near.attributes.position.count;
    quarters.set(quarter,totals);
    rows.push({kind,windows:windows.length,frames,lights,base:base.index.count/3,near:near.index.count/3,vertices:points.length});
    base.dispose();near.dispose();
  }
  const sum=k=>rows.reduce((a,r)=>a+r[k],0);
  const kinds=new Set(rows.map(r=>r.kind)).size;
  assert.equal(quarters.size,4);
  assert.equal(plots.size,0);
  assert(Math.max(...[...quarters.values()].flat())<65535);
  assert.equal(rows.length,20);assert.equal(kinds,7);assert.equal(sum('windows'),514);
  assert.equal(sum('lights'),8);assert.equal(sum('frames'),247);
  const total=sum('base')+sum('near');
  assert(sum('base')<17600&&total<=(compact?39000:40000));
  stats.push({compact,lots:rows.length,kinds,windows:sum('windows'),frames:sum('frames'),lights:sum('lights'),
    vertices:sum('vertices'),base:sum('base'),near:sum('near'),total,delta:total-(compact?35757:36797)});
}
Facade.prototype.window=original;
assert.equal(stats[0].base,stats[1].base);
console.log(JSON.stringify(stats));
