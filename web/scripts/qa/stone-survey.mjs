// CPU only. From web, run node --single-threaded --v8-pool-size=1 scripts/qa/stone-survey.mjs
// Optional --compact, --json, --src=<absolute web/src folder>. No renderer or output files.
// Sampled outdoor routes, portal approaches, arena rings, spring banks and
// indoor walkable strips. "Near" uses a triangle centre above the ground and
// within 12 m of eye height. A hard shell has a nearby welded edge >=32 cm
// spanning a plane turn >=35 degrees. Coarse shells have <=36 triangles.
// Report both shell share and the surface share of triangles adjoining those
// edges. A part is a connected set of vertices welded to 0.1 mm per instance.
// Proximity is geometric. This does not estimate visibility through plants, walls or fog.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const args=process.argv.slice(2), compact=args.includes('--compact');
const source=args.find(a=>a.startsWith('--src='))?.slice(6);
const src=source?pathToFileURL(resolve(source)+'/'):new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,c,next){
    if(!id.startsWith('@/') && !(id.startsWith('.') && c.parentURL?.startsWith(src.href)))return next(id,c);
    const f=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,c.parentURL);
    if(!f.search && existsSync(new URL(f.href+'.ts')))f.pathname+='.ts';
    return {url:f.href,shortCircuit:true};
  },
  load(url,c,next){
    if(!url.startsWith(src.href))return next(url,c);
    if(url.endsWith('?url'))return {format:'module',source:'export default '+JSON.stringify(url),shortCircuit:true};
    const body=readFileSync(new URL(url),'utf8');
    const code=url.endsWith('.json')?'export default '+body:stripTypeScriptTypes(body,{mode:'transform'});
    return {format:'module',source:code,shortCircuit:true};
  },
});
// Constructors paint a radial sprite, which is irrelevant to the stone meshes.
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const load=n=>import('@/world/render/'+n);
const {sampleContinentHeight,continentAxes,MacroHeroLandmarks,PineAndCrystalGroves,BossCombatArenas}=await load('macroTerrain');
const {gridSampler}=await load('terrainSampler');
const {cutDeckHeight}=await load('terrainRelief');
const {withHarborFloor}=await load('harborFloor');
const {crowdsLodge}=await load('lodgeSites');
const {SANCTUARIES}=await import('@/world/rpg/sanctuaries');
const {WORLD_ISLANDS}=await import('@/world/graph/worldContent');
const {FAR_SITES,RIDGE_SITES}=await import('@/world/graph/outerRanges');
const {TRAIL_ROUTES,WALKING_APPROACHES}=await load('explorationTrails');
const {SanctuaryPortals}=await load('SanctuaryPortals');
const {SanctuaryStage}=await load('SanctuaryStage');
const {GorgeRockRims}=await load('GorgeRockRims');
const {LakeFalls}=await load('lakeFalls');
const {FrontierLandmarks}=await load('FrontierLandmarks');
const {FarRanges}=await load('FarRanges');
const {GrandWorldLandmarks}=await load('GrandWorldLandmarks');
const {SecretWorld}=await load('SecretWorld');
const {SECRET_SITES}=await import('@/world/graph/secretSites');
const {AdventureCommons}=await load('AdventureCommons');

// Resolve only the requested Float32 grid knots, with the production diagonal and deck masks.
const {xs,zs}=continentAxes(compact),cols=xs.length,cache=new Map();
const cuts=WORLD_ISLANDS.filter(s=>s.kind!=='terrain').map(({position:[x,,z]})=>({
  x,z,ceiling:sampleContinentHeight(x,z)+.32,
}));
const ground=withHarborFloor(gridSampler(cols-1,zs.length-1,{
  getX:i=>Math.fround(xs[i%cols]),getZ:i=>Math.fround(zs[Math.floor(i/cols)]),
  getY:i=>{
    if(!cache.has(i)){
      const x=xs[i%cols],z=zs[Math.floor(i/cols)];
      cache.set(i,Math.fround(cutDeckHeight(x,z,sampleContinentHeight(x,z),cuts)));
    }
    return cache.get(i);
  },
},sampleContinentHeight));

const reach=12, edgeM=.32, turn=35, cos=Math.cos(turn*Math.PI/180);
const eyeHeight=1.55, spacing=2;
function routeSet(floor){
  const cells=new Map(),key=(x,z)=>x+4096*z;
  let count=0;
  function add(x,z,y=floor(x,z)){
    assert(Number.isFinite(x+y+z));
    const eye=new THREE.Vector3(x,y+eyeHeight,z);
    const cx=Math.floor(x/reach),cz=Math.floor(z/reach);
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
      const k=key(cx+dx,cz+dz);
      if(!cells.has(k))cells.set(k,[]);
      cells.get(k).push(eye);
    }
    count++;
  }
  function path(points){
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],[xx,zz]=points[i];
      const n=Math.max(1,Math.ceil(Math.hypot(xx-x,zz-z)/spacing));
      for(let j=i===1?0:1;j<=n;j++)add(x+(xx-x)*j/n,z+(zz-z)*j/n);
    }
  }
  function near(p){
    const eyes=cells.get(key(Math.floor(p.x/reach),Math.floor(p.z/reach)));
    if(!eyes)return false;
    for(const eye of eyes)if(p.distanceToSquared(eye)<=reach*reach)return p.y>=floor(p.x,p.z)-.06;
    return false;
  }
  return {add,path,near,get count(){return count;}};
}
const outdoors=routeSet(ground);
for(const {path} of TRAIL_ROUTES)outdoors.path(path);
for(const path of Object.values(WALKING_APPROACHES))outdoors.path(path);
for(const site of [...FAR_SITES,...RIDGE_SITES])outdoors.add(site.x,site.z);
// Additional inspection paths, kept separate from the navigation graph.
for(const x of [212,224])outdoors.path([[x,-107],[x,-125]]);
for(const {x,y,z} of SECRET_SITES)outdoors.add(x,z,y);
for(const s of SANCTUARIES){
  for(const d of [0,2,4,5.2,8,12])outdoors.add(s.entryX+Math.sin(s.entryYaw)*d,s.entryZ+Math.cos(s.entryYaw)*d);
}

const records=new Map();
const empty=family=>({family,geometry:new Set(),materials:new Set(),parts:0,near:0,hard:0,
  coarse:0,tris:0,nearTris:0,area:0,hardArea:0,edges:0,worst:0,at:[]});
function materialKey(m){
  const key=m.customProgramCacheKey();
  return m.name || (/^[\w.-]+$/.test(key)?key:m.type);
}
// Weld only within one transformed instance. UV seams and split normal
// vertices must rejoin. Connected shells count separately in merged draws.
function inspect(row,g,matrix,route,start,count,pick){
  const p=g.attributes.position,index=g.index?.array;
  const ids=new Int32Array(p.count).fill(-1),points=[],weld=new Map();
  const parent=[],degree=[],areas=[],hard=[];
  const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
  const join=(i,j)=>{i=root(i);j=root(j);if(i!==j)parent[j]=i;};
  const edges=new Map(),faces=[],tmp=new THREE.Vector3(),ab=new THREE.Vector3(),ac=new THREE.Vector3();
  function id(i){
    if(ids[i]>=0)return ids[i];
    const q=new THREE.Vector3().fromBufferAttribute(p,i).applyMatrix4(matrix);
    const k=Math.round(q.x*1e4)+','+Math.round(q.y*1e4)+','+Math.round(q.z*1e4);
    let n=weld.get(k);
    if(n===undefined){n=points.length;weld.set(k,n);points.push(q);parent.push(n);}
    ids[i]=n;return n;
  }
  function edge(u,v,face){
    const d=points[u].distanceToSquared(points[v]);
    if(d<edgeM*edgeM)return;
    const k=Math.min(u,v)*p.count+Math.max(u,v);
    const prev=edges.get(k);
    if(!prev){edges.set(k,face);return;}
    edges.delete(k);
    if(!face.area&&!prev.area)return;
    if(Math.abs(face.n.dot(prev.n))>cos)return;
    if(!route.near(tmp.addVectors(points[u],points[v]).multiplyScalar(.5)))return;
    face.hard=prev.hard=true;
    row.edges++;
    if(d>row.worst){
      row.worst=d;
      row.at=tmp.addVectors(points[u],points[v]).multiplyScalar(.5).toArray().map(n=>+n.toFixed(2));
    }
  }
  for(let i=start;i+2<start+count;i+=3){
    const first=index?index[i]:i;
    if(pick&&!pick(first))continue;
    const a=id(first),b=id(index?index[i+1]:i+1),c=id(index?index[i+2]:i+2);
    const A=points[a],B=points[b],C=points[c];
    const n=new THREE.Vector3().crossVectors(ab.subVectors(B,A),ac.subVectors(C,A));
    const twice=n.length();
    if(twice<1e-9)continue;
    join(a,b);join(a,c);
    const near=route.near(tmp.copy(A).add(B).add(C).multiplyScalar(1/3));
    const face={a,n:n.divideScalar(twice),area:near?twice*.5:0,hard:false};
    faces.push(face);
    edge(a,b,face);edge(b,c,face);edge(c,a,face);
  }
  if(!faces.length)return;
  row.geometry.add(g.type);
  row.tris+=faces.length;
  for(const face of faces){
    const i=root(face.a);
    degree[i]=(degree[i]??0)+1;
    if(!face.area)continue;
    row.nearTris++;
    areas[i]=(areas[i]??0)+face.area;
    if(face.hard)hard[i]=(hard[i]??0)+face.area;
  }
  degree.forEach((tri,i)=>{
    row.parts++;
    if(!areas[i])return;
    row.near++;
    row.area+=areas[i];
    if(hard[i]){
      row.hard++;
      row.hardArea+=hard[i];
      if(tri<=36)row.coarse++;
    }
  });
}
function survey(group,select,route=outdoors){
  group.updateMatrixWorld(true);
  const matrix=new THREE.Matrix4();
  group.traverse(o=>{
    if(!o.isMesh||o.isSkinnedMesh)return;
    const g=o.geometry;
    const materials=[].concat(o.material);
    const key=materials.map(materialKey).join('+');
    const match=select(o,key);
    if(!match)return;
    const [family,pick]=Array.isArray(match)?match:[match];
    if(!records.has(family))records.set(family,empty(family));
    const row=records.get(family);
    materials.forEach(m=>row.materials.add(materialKey(m)));
    const copies=o.isBatchedMesh?o.instanceCount:o.isInstancedMesh?o.count:1;
    for(let i=0;i<copies;i++){
      const range=o.isBatchedMesh?o.getGeometryRangeAt(o.getGeometryIdAt(i)):g.drawRange;
      if(o.isBatchedMesh&&!o.getVisibleAt(i))continue;
      if(o.isBatchedMesh||o.isInstancedMesh){o.getMatrixAt(i,matrix);matrix.premultiply(o.matrixWorld);}
      else matrix.copy(o.matrixWorld);
      const total=g.index?.count??g.attributes.position.count;
      inspect(row,g,matrix,route,range.start,Math.min(range.count,total-range.start),pick);
    }
  });
}
// Exercise the real seam detector on duplicated UV seams and one distant
// instance. A coplanar square has no sharp diagonal.
{
  const test=empty('fixture'),path=routeSet(()=>-1),world=new THREE.Matrix4();
  path.add(0,0);
  const box=new THREE.BoxGeometry().toNonIndexed(),square=new THREE.PlaneGeometry();
  inspect(test,box,world,path,0,36);
  inspect(test,square,world,path,0,6);
  inspect(test,box,world.makeTranslation(50,0,0),path,0,36);
  assert.deepEqual([test.parts,test.near,test.hard,test.coarse,test.edges,test.hardArea],[3,2,1,1,12,6]);
  box.dispose();square.dispose();
}

function run(obj,select){try{survey(obj.group,select);}finally{obj.dispose();}}
const stone=key=>/cut-stone|painterly-solid|painted-object-solid|mossed-river-stone|cavern-bedding|grotto-wet-paving|dawn-ashlar/.test(key);
const portals=new SanctuaryPortals(true,compact);
for(const s of SANCTUARIES){
  const entry=portals.group.getObjectByName('sanctuary-portal-'+s.id);
  assert(entry,s.id);
  survey(entry,(o,k)=>{
    if(o.geometry.type==='OctahedronGeometry')return 'portal/gems';
    if(!stone(k))return;
    if(k.includes('painterly-solid'))return 'portal/boulders';
    if(/arch/i.test(k))return 'portal/arch';
    if(/column/.test(k))return 'portal/shaft';
    if(o.name.startsWith('portal-floor'))return 'portal/floor';
    return 'portal/plinth and trim';
  });
}
portals.dispose();
const arenas=new BossCombatArenas(true);
for(const c of arenas.paving){
  const ring=Array.from({length:81},(_,i)=>[c.x+23*Math.cos(i*Math.PI/40),c.z+23*Math.sin(i*Math.PI/40)]);
  outdoors.path(ring);
}
run(arenas,(o,k)=>k==='MeshLambertMaterial'?'arena/crystals':stone(k)?(o.geometry.type==='BufferGeometry'?'arena/columns':'arena/curb'):null);
run(new MacroHeroLandmarks(ground),(o,k)=>/prism/.test(o.name)?'summit/prism':stone(k)?'summit/gate':k==='elder-verge'?['camp/handstones',i=>o.geometry.attributes.kind.getX(i)>=0]:null);
run(new AdventureCommons(ground,compact),(o,k)=>stone(k)?'camp/stone':null);
run(new PineAndCrystalGroves(compact,[],ground,SANCTUARIES,crowdsLodge),(o,k)=>
  o.name==='field-boulders'?'field/boulders':k.includes('wind-cut')?'field/basalt':null);
run(new GrandWorldLandmarks(false,compact),(o,k)=>
  /landmark-(granite|volcanic)/.test(o.name)?'landmarks/outcrops':
  /arch/.test(k)?'landmarks/mountain arches':stone(k)?'landmarks/masonry':null);
run(new LakeFalls(ground),(o,k)=>stone(k)?'lake/waterfall':null);
run(new GorgeRockRims(ground,compact),(o,k)=>k==='gorge-rock'?'gorge/'+o.name.split('-beds')[0]:null);
const stacks=new Set(RIDGE_SITES.filter(s=>['white-comb','glass-hill','icefield','longwall','red-quarry','agate-fork','opal-reef'].includes(s.id)).map(s=>s.name));
run(new FrontierLandmarks(ground,compact),(o,k)=>{
  if(k!=='market-pigments'||!o.geometry.attributes.pigment)return;
  const ridge=stacks.has(o.name)||stacks.has(o.parent.name);
  return [ridge?'frontier/rock sites':'frontier/stone',i=>{
    const kind=Math.round(255*o.geometry.attributes.pigment.getW(i));
    return kind===1 || (ridge&&kind===0);
  }];
});
// SecretWorld packs every site into one initial index buffer. Select only
// the original GEM-coded faces of the eight prism sites before view culling.
const secrets=new SecretWorld(ground,compact);
while(!secrets.step()){ /* finish assembly */ }
const gemBody=secrets.group.getObjectByName('secret-landmarks');
const gems=gemBody.geometry;
const gemRow=empty('field/secret prisms');
gemRow.materials.add(materialKey(gemBody.material));
gemBody.updateWorldMatrix(true,false);
inspect(gemRow,gems,gemBody.matrixWorld,outdoors,0,gems.index.count,
  i=>SECRET_SITES[gems.attributes.inset.getW(i)].kind==='prism' && Math.round(255*gems.attributes.pigment.getW(i))===3);
records.set(gemRow.family,gemRow);
secrets.dispose();
const far=new FarRanges(ground,compact);
const seen=new WeakSet();
for(const site of FAR_SITES){
  far.update(0,new THREE.Vector3(site.x,site.y,site.z));
  survey(far.group,(o,k)=>{
    if(seen.has(o))return;
    seen.add(o);
    if(k==='glacier-ice')return 'polar/ice';
    if(k==='market-pigments'&&o.geometry.attributes.pigment)
      return ['far/stone',i=>Math.round(255*o.geometry.attributes.pigment.getW(i))===1];
  });
}
far.dispose();
let eyes=outdoors.count;
for(const s of SANCTUARIES){
  const stage=new SanctuaryStage(s.id,true,compact,compact);
  try{
    for(const _ of stage.assemble()){ /* exact frozen scene, no render */ }
    const {heightAt,isWalkable,bounds}=stage.travelConfig;
    const route=routeSet(heightAt);
    for(let z=bounds.minZ+1;z<bounds.maxZ;z+=spacing){
      for(const x of [-5,0,5])if(isWalkable(x,z))route.add(x,z);
    }
    eyes+=route.count;
    survey(stage.group,(o,k)=>{
      if(o.geometry.type==='OctahedronGeometry'||o.name==='rune-heart')return 'inside/crystal and gem';
      if(!stone(k))return;
      if(/arch/i.test(k))return 'inside/arches';
      if(/column/i.test(k))return 'inside/columns';
      return 'inside/'+s.id;
    },route);
  }finally{stage.dispose();}
}

// An intentionally sharp jewel can score high. This ranks inspectable edges,
// without claiming the object is a defect or estimating occluded pixels.
const pct=(a,b)=>b?+(100*a/b).toFixed(2):null;
const rows=[...records.values()].filter(r=>r.parts).map(r=>({
  family:r.family,parts:r.parts,near:r.near,hard:r.hard,hardPct:pct(r.hard,r.near),coarse:r.coarse,
  nearM2:+r.area.toFixed(2),hardM2:+r.hardArea.toFixed(2),hardAreaPct:pct(r.hardArea,r.area),edges:r.edges,
  longest:+Math.sqrt(r.worst).toFixed(2),at:r.at,tris:r.tris,nearTris:r.nearTris,
  geometry:[...r.geometry],materials:[...r.materials],
})).sort((a,b)=>b.hardM2-a.hardM2);
assert(eyes>100 && rows.length>12);
for(const r of rows){
  assert(r.near<=r.parts && r.coarse<=r.hard && r.hard<=r.near && r.hardM2<=r.nearM2,r.family);
  assert(Number.isFinite(r.longest+r.nearM2+r.hardM2),r.family);
}
const summary={compact,reach,turn,edgeM,spacing,eyeHeight,eyes,terrainKnots:cache.size};
function aggregate(group){
  const totals={parts:0,near:0,hard:0,coarse:0};
  for(const r of group)for(const k of Object.keys(totals))totals[k]+=r[k];
  const {hard,near,coarse}=totals;
  return {...totals,hardPct:pct(hard,near),coarsePct:pct(coarse,near)};
}
summary.components=aggregate(rows);
summary.outside=aggregate(rows.filter(r=>!r.family.startsWith('inside/')));
summary.portal=aggregate(rows.filter(r=>r.family.startsWith('portal/')));
summary.inside=aggregate(rows.filter(r=>r.family.startsWith('inside/')));
assert(summary.outside.near+summary.inside.near===summary.components.near);
assert(summary.portal.near>0 && summary.inside.near>0 && summary.outside.near>summary.portal.near);
if(args.includes('--json'))console.log(JSON.stringify({...summary,rows}));
else{
  console.log(summary);
  console.table(rows.map(({family,parts,near,hard,hardPct,coarse,hardAreaPct,longest,at,materials})=>
    ({family,parts,near,hard,hardPct,coarse,hardAreaPct,longest,at:at.join(','),material:materials[0]})));
}
