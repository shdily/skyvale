// CPU geometry inventory. Run from web with node --single-threaded --v8-pool-size=1 scripts/qa/tree-shapes.mjs
// --root <web directory> selects a different source checkout. Use --detail for per-area counters.
// No renderer, image, atlas or build. First hits are CPU line-of-sight estimates within
// each assembled group. They do not claim pixel coverage or include unrelated districts.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const arg = process.argv.indexOf('--root');
const base = arg<0 ? new URL('../../', import.meta.url) : pathToFileURL(resolve(process.argv[arg+1]) + '/');
const src = new URL('src/',base);
const textOf = url => readFileSync(url,'utf8');
registerHooks({
  resolve(id, ctx, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && ctx.parentURL?.startsWith(src.href))) return next(id,ctx);
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    let source = textOf(new URL(url));
    if (url.endsWith('.json')) return {format:'module',source:'export default '+source,shortCircuit:true};
    if (url.endsWith('/world/render/macroTerrain.ts')) source += '\nexport { visualContinentHeight };';
    return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
  },
});
globalThis.window = new EventTarget();
globalThis.document = {createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const load = name => import('@/world/'+name);
const render = name => load('render/'+name);
const {sampleContinentHeight,continentAxes,visualContinentHeight,PineAndCrystalGroves,BossCombatArenas,MacroHeroLandmarks} = await render('macroTerrain');
const {FrontierLandmarks} = await render('FrontierLandmarks');
const {GorgeRockRims} = await render('GorgeRockRims');
const {stationApproachView} = await render('stationApproach');
const {SANCTUARIES} = await load('rpg/sanctuaries');
const {crowdsLodge} = await render('lodgeSites');
const {WORLD_ISLANDS} = await load('graph/worldContent');
const {RIDGE_SITES,FAR_SITES} = await load('graph/outerRanges');
const {SKY_TREES, SKY_ISLANDS} = await load('graph/skyCapital');
const {withHarborFloor} = await render('harborFloor');
const {gridSampler} = await render('terrainSampler');
const {Craft,CANOPY,LEAF,SNOW_BOUGH,WOOD} = await render('marketCraft');
const {CITY_CROWN,CITY_LEAF} = await render('painterly/cityLeafPaint');
const {SanctuaryStage} = await render('SanctuaryStage');
const {SecretWorld} = await render('SecretWorld');

const {RuinCraft,LEAF:RUIN_LEAF}=await load('nodes/ruinCraft');
const {createLandmark}=await load('nodes/FrontierMonuments');
const {FarRanges}=await render('FarRanges');
const {HighCastle}=await render('HighCastle');
const {MarketTown}=await render('MarketTown');
const {MARKET}=await render('marketLayout');
const {CASTLE}=await render('highCastleLayout');
const {CONSERVATORY}=await render('royalParcels');
const {AdventureCommons}=await render('AdventureCommons');
const v = (...xyz)=>new THREE.Vector3(...xyz);
const {SECRET_SITES} = await load('graph/secretSites');
const {CANAL,BRIDGES,bridgeRise} = await render('townPlan');
const {CrownHorizon} = await render('CrownHorizon');
const {WindCity} = await render('WindCity');
const {SkyCapital} = await render('SkyCapital');

function surface(compact) {
  // Match the rendered Float32 terrain and dock override, computing only touched knots.
  const {xs,zs} = continentAxes(compact), heights = new Map();
  const x = i => xs[i % xs.length], z = i => zs[Math.floor(i / xs.length)];
  return withHarborFloor(gridSampler(xs.length-1,zs.length-1,{
    getX:i=>Math.fround(x(i)), getZ:i=>Math.fround(z(i)),
    getY:i=>{
      if (!heights.has(i)) heights.set(i,Math.fround(visualContinentHeight(x(i),z(i))));
      return heights.get(i);
    },
  },sampleContinentHeight));
}

// This is an import-path check. The probes below also build production objects.
const deps = new Set();
function walk(path) {
  if (deps.has(path)) return;
  deps.add(path);
  const file = new URL(path,src), source = textOf(file);
  for (const [,id] of source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"]((?:@\/|\.)[^'"]+)['"]/g)) {
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,file);
    if (!url.href.startsWith(src.href)) continue;
    for (const suffix of ['.ts','.tsx','/index.ts','/index.tsx']) {
      const path = url.href.slice(src.href.length)+suffix;
      if (existsSync(new URL(path,src))) { walk(path); break; }
    }
  }
}
walk('world/WorldPage.tsx');
const active = file => deps.has('world/render/'+file+'.ts');
const reports = [], problems = [], watch = new Set();
const names = ['AdventureCommons','macroTerrain','FrontierLandmarks','FarRanges','CrownHorizon',
  'SkyCapital','SanctuaryStage','MarketTown','HighCastle','WindCity','SecretWorld'];
for (const file of names) assert.ok(active(file), 'missing world entry to '+file);

// Retain the index spans as real authoring primitives are merged into their final meshes.
// The hooks record provenance only. They do not change colours, transforms or geometry.
const spans = new WeakMap();
const maple = new Set(['#bc3234','#e84128','#f36324','#ff932a','#ffbc3f']);
const planted = new Set([CANOPY,LEAF,SNOW_BOUGH,CITY_CROWN,CITY_LEAF]);
function register(prototype, method, count, select) {
  const emit = prototype[method], finish = prototype.finish, steps = prototype.finishSteps;
  prototype[method] = function(geometry, color, kind, ...args) {
    const start = this[count];
    const result = emit.call(this,geometry,color,kind,...args);
    const item = select(geometry,color,kind,args);
    if (item) {
      let parts = spans.get(this);
      if (!parts) spans.set(this,parts=[]);
      parts.push({start,stop:this[count],item,shape:geometry.type,color,kind});
    }
    return result;
  };
  const note = (target,out) => {
    const ranges = spans.get(target);
    if (ranges) spans.set(out,ranges);
    return out;
  };
  prototype.finish = function(...args) { return note(this,finish.apply(this,args)); };
  prototype.finishSteps = function*(...args) { return note(this,yield* steps.apply(this,args)); };
}
register(Craft.prototype,'shape','cursor',(g,color,kind,args) => {
  if (planted.has(kind)) return 'plant';
  if (kind===WOOD && g.type==='BoxGeometry' && args[4] > .8) return 'timber';
  if (maple.has(color) && !kind && args[3]>=.5) return 'maple';
  if (kind || !/^#[0-9a-f]{6}$/i.test(color) || Math.max(...args.slice(3,6))<.3) return;
  const rgb = Number.parseInt(color.slice(1),16), r = rgb>>16, green = rgb>>8&255, b = rgb&255;
  if (green > 1.1*r && green > 1.15*b && g.type!=='BoxGeometry') return 'green';
});
register(RuinCraft.prototype,'add','indices',(_g,_c,kind, [point]) =>
  kind===RUIN_LEAF ? (Math.hypot(point[0],point[2])<9 && point[1]>8?'amber':'ruin leaf') : null);

const fixed = n => +n.toFixed(2);
const samples = new WeakMap();
function triangles(mesh,part) {
  if (samples.has(part)) return samples.get(part);
  const g=mesh.geometry, {position:p,normal:n}=g.attributes;
  const box=new THREE.Box3(), a=v(), b=v(), c=v(), t=v(), u=v(), w=v();
  let area=0, hard=0, reversed=0;
  for (let i=part.start;i<part.stop;i+=3) {
    const x=g.index.getX(i), y=g.index.getX(i+1), z=g.index.getX(i+2);
    a.fromBufferAttribute(p,x); b.fromBufferAttribute(p,y); c.fromBufferAttribute(p,z);
    box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    t.fromBufferAttribute(n,x); u.fromBufferAttribute(n,y); w.fromBufferAttribute(n,z);
    assert.ok(Number.isFinite(t.lengthSq()+u.lengthSq()+w.lengthSq()), 'non-finite normals');
    b.sub(a).cross(c.sub(a));
    const m=b.length()/2;
    if (m<1e-10) continue;
    area+=m;
    if (t.distanceToSquared(u)<1e-8 && t.distanceToSquared(w)<1e-8) hard+=m;
    if (b.dot(t.add(u).add(w))<0) reversed+=m;
  }
  const data={area,hard,reversed,box};
  samples.set(part,data);
  return data;
}

function row(area) {
  return {area,material:new Set(),shapes:new Map(),count:0,triangles:0,hard:0,total:0,flipped:0};
}
function tally(target, mesh, part) {
  const values=triangles(mesh,part);
  target.material.add(mesh.material.customProgramCacheKey());
  target.count++;
  const n=(part.stop-part.start)/3;
  const shape=part.shape.replace('Geometry','')+'/'+n;
  target.shapes.set(shape,(target.shapes.get(shape)??0)+1);
  target.triangles+=n;
  target.hard+=values.hard;
  target.total+=values.area;
  target.flipped+=values.reversed;
}
function summarize(r) {
  if(!r.count) { reports.push({area:r.area,parts:0}); return; }
  assert.ok(r.total>0, 'degenerate geometry in '+r.area);
  reports.push({area:r.area,parts:r.count,triangles:r.triangles,flatAreaPct:fixed(100*r.hard/r.total),
    backAreaPct:fixed(100*r.flipped/r.total),
    shapes:Object.fromEntries([...r.shapes].sort((a,b)=>b[1]-a[1]).slice(0,4)),
    materials:[...r.material]});
}
function living(root,fn) {
  root.updateMatrixWorld(true);
  root.traverseVisible(mesh=>{
    if (mesh.isMesh && mesh.material.visible && !mesh.isBatchedMesh && (!mesh.isInstancedMesh || mesh.count)) fn(mesh);
  });
}
function inventory(root,parts) {
  living(root,mesh=>{
    for (const part of spans.get(mesh.geometry)??[]) {
      const bucket=parts(part,mesh);
      if (bucket) tally(bucket,mesh,part);
    }
  });
}

// A shared city paint handles solid lobes and double-sided leaf blades.
// Keep the latter separate because the shader reverses back-facing normals.
function cityPlanting(group,area) {
  const whole=row(area), lobes=row(area+'·树冠'), blades=row(area+'·叶缘');
  inventory(group,(p,mesh)=>{
    if(p.item!=='plant')return;
    if(p.kind===CITY_CROWN)tally(lobes,mesh,p);
    if(p.kind===CITY_LEAF)tally(blades,mesh,p);
    return whole;
  });
  for (const part of [whole,lobes,blades])summarize(part);
  for (const part of [lobes,blades]) {
    if(part.total && part.flipped>part.total*.1)
      watch.add(part.area+' · '+fixed(part.flipped*100/part.total)+'% 面积的面法线与顶点法线反向');
  }
}
function sightlines(area, source, root, eye, accepts, localGround) {
  // Ray to each primitive centre and upper edge. Only count rays whose FIRST hit in
  // this assembly is one of the target surfaces. No framebuffer needed.
  const batch=row(area), opaque=[], targets=new Map(), aims=[];
  living(root,mesh=>{
    if(mesh.material.transparent || !mesh.geometry.attributes.position || mesh.isInstancedMesh)return;
    opaque.push(mesh);
    for(const part of spans.get(mesh.geometry)??[]) {
      if(!accepts(part,mesh))continue;
      tally(batch,mesh,part);
      let set=targets.get(mesh); if(!set)targets.set(mesh,set=[]);
      set.push(part);
      const {box}=triangles(mesh,part);
      for(const lift of [0,.36]) {
        const center=box.getCenter(v());
        center.y+=lift*(box.max.y-box.min.y);
        aims.push(center.applyMatrix4(mesh.matrixWorld));
      }
    }
  });
  if(!aims.length) {
    reports.push({area,source,legacyShapes:0});
    return;
  }
  const ray=new THREE.Raycaster(), delta=v(), probe=v(), pool=[];
  const seen=new Set();
  let nearest=Infinity;
  for(const point of aims) {
    const d=point.distanceTo(eye);
    if(d>100)continue;
    ray.set(eye,delta.subVectors(point,eye).normalize());
    ray.far=d+2;
    pool.length=0;
    const [hit]=ray.intersectObjects(opaque,false,pool);
    if(!hit)continue;
    const visible=targets.get(hit.object)?.find(p=>p.start<=3*hit.faceIndex && 3*hit.faceIndex<p.stop);
    if(!visible)continue;
    let hidden=false;
    if(localGround)for(let s=.2;s<hit.distance;s+=.25) {
      ray.ray.at(s,probe);
      if(localGround(probe.x,probe.z)>probe.y) { hidden=true; break; }
    }
    if(!hidden){seen.add(visible); nearest=Math.min(nearest,hit.distance);}
  }
  summarize(batch);
  // Prioritize directly visible large crowns, then close planting, then distant props.
  // A matching primitive with softened normals stays in coverage for comparison.
  const tree = source.endsWith('FrontierMonuments.ts') || source.endsWith('frontierUplands.ts');
  const priority = !seen.size ? 4 : tree ? 1 : nearest<25 ? 2 : 3;
  if (batch.hard>batch.total*.5) problems.push({area,source,priority,count:batch.count,
    firstHits:seen.size,minMeters:seen.size?fixed(nearest):null,
    flatAreaPct:fixed(batch.hard*100/batch.total)});
}

function botanical(group,area) {
  const materials=new Set(), bark=new Set(), crowns=new Set(), groups=new Set(), anchors=new Map();
  const transform=new THREE.Matrix4(), world=new THREE.Matrix4();
  let stems=0, fronds=0, cards=0, invalid=0;
  living(group,mesh=>{
    const g=mesh.geometry, {wood,dabSize,normal,position}=g.attributes;
    if(!wood&&!dabSize)return;
    const count=mesh.isInstancedMesh?mesh.count:1;
    materials.add(mesh.material.customProgramCacheKey());
    if (wood) { stems+=count; bark.add(g); }
    else {fronds+=count; cards+=count*position.count/4; crowns.add(g);}
    for (let i=0;i<count;i++) {
      world.copy(mesh.matrixWorld);
      if(mesh.isInstancedMesh) { mesh.getMatrixAt(i,transform); world.multiply(transform); }
      const key=world.elements.join(',');
      anchors.set(key,(anchors.get(key)??0)+(wood?1:-1));
    }
    if (groups.has(g)) return;
    groups.add(g);
    const n=v();
    for (let j=0;j<normal.count;j++) {
      const len=n.fromBufferAttribute(normal,j).length();
      if(!(Math.abs(len-1)<.03))invalid++;
    }
  });
  const unpaired=[...anchors.values()].reduce((n,gap)=>n+Math.abs(gap),0);
  reports.push({area,woodInstances:stems,crownInstances:fronds,cards,unpaired,
    woodMeshes:bark.size,crownMeshes:crowns.size,invalidNormals:invalid,materials:[...materials]});
  if (unpaired || invalid) watch.add(area);
  return stems;
}

function scene(compact) {
  reports.length=problems.length=0;
  watch.clear();
  const ground=surface(compact);
  const arenas=new BossCombatArenas(true), rims=new GorgeRockRims(ground,compact);
  const obstacles=[...arenas.paving,...rims.outcrops], views=[];
  const ruins=row('遗迹基座');
  for(const def of WORLD_ISLANDS) {
    const node=createLandmark({def,reduceMotion:true});
    const view=stationApproachView(def,node.approachView(),obstacles);
    views.push(view);
    inventory(node.group,p=>p.item==='ruin leaf'?ruins:null);
    if (def===WORLD_ISLANDS[0]) sightlines('首座遗迹基座','nodes/LandmarkNodes.ts',node.group,view.position,
        p=>p.item==='ruin leaf',ground);
    if (def.chapterId==='2.6') sightlines('琥珀树庭','nodes/FrontierMonuments.ts',node.group,view.position,
        p=>p.item==='amber',ground);
    node.dispose();
  }
  summarize(ruins);
  arenas.dispose(); rims.dispose();
  const grove=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const population=botanical(grove.group,'露天树林');
  assert.ok(population===grove.crowns.length && population>700);
  const windmill=RIDGE_SITES.find(s=>s.id==='sun-hill');
  const probe=(x,z)=>v(x,ground(x,z)+1.65,z);
  for(const [name,x,z] of [['风轮原',windmill.x,windmill.z],['风车聚落',220,366],['听风原野',-24,37]]) {
    const eye=probe(x,z);
    grove.update(0,{isSphereVisible:(a,b,c,_r,dist)=>eye.distanceTo(v(a,b,c))<dist},compact);
    const near=new Set(),far=new Set(),m=new THREE.Matrix4(),point=v();
    living(grove.group,mesh=>{
      if(!mesh.isInstancedMesh || !mesh.geometry.attributes.wood)return;
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,m); point.setFromMatrixPosition(m);
        const d=point.distanceTo(eye);
        if (d<=35) near.add(point.toArray().join());
        else if(d<=100) far.add(point.toArray().join());
      }
    });
    reports.push({area:name,anchor:[x,z],within35:near.size,from35to100:far.size});
  }
  grove.dispose();

  const heroes=new MacroHeroLandmarks(ground);
  botanical(heroes.group,'草甸古树');
  heroes.dispose();
  const commons=new AdventureCommons(ground,compact);
  const plants=row('聚落庭院');
  inventory(commons.group,p=>p.item==='plant'||p.item==='green'?plants:null);
  summarize(plants);
  commons.dispose();

  const frontier=new FrontierLandmarks(ground,compact);
  let visited=0;
  for(const site of RIDGE_SITES) {
    const eye=probe(site.x,site.z);
    frontier.update(0,eye);
    const frame=frontier.group.getObjectByName(site.name);
    if (!frame?.visible)continue;
    visited++;
    const foliage=row(site.name), timber=row(site.name+'·长方梁');
    inventory(frame,p=>p.item==='plant'?foliage:p.item==='timber'&&site.id==='sunset-shelf'?timber:null);
    summarize(foliage); summarize(timber);
    if (site.id==='sunset-shelf') sightlines(site.name,'frontierUplands.ts',frame,eye,p=>p.item==='maple',ground);
  }
  frontier.dispose();

  assert.equal(visited,RIDGE_SITES.length);
  const far=new FarRanges(ground,compact);
  for(const site of FAR_SITES) {
    far.update(0,probe(site.x,site.z));
    const current=far.regions.find(r=>r.plan.site.id===site.id).scene.group;
    const flora=row(site.name??site.id);
    inventory(current,p=>p.item==='plant'?flora:null);
    living(current,mesh=>{
      const g=mesh.geometry;
      if (g.attributes.rose) tally(flora,mesh,{start:0,stop:g.index.count,shape:'Blossom'});
    });
    summarize(flora);
  }
  far.dispose();

  const horizon=new CrownHorizon(compact), background=row('远景浮庭');
  inventory(horizon.group,p=>p.item==='plant'?background:null);
  summarize(background); horizon.dispose();
  const sky=new SkyCapital(compact);
  assert.equal(botanical(sky.group,'浮岛庭院'),SKY_ISLANDS.length);
  sky.dispose();
  const skyway=new WindCity(compact);
  const cloud=row('风之城装饰');
  inventory(skyway.group,p=>p.item==='plant'||p.item==='green'?cloud:null);
  summarize(cloud);
  skyway.dispose();

  const castle=new HighCastle(compact);
  const promenade=v(CASTLE.x+CONSERVATORY.x,CASTLE.y+1.72,CASTLE.z+CONSERVATORY.z);
  castle.update(0,promenade);
  cityPlanting(castle.group,'云冠王城');
  sightlines('琉璃花苑绿篱','royalConservatory.ts',castle.group,promenade,
    (p,m)=>p.item==='green' && ['#438345','#609939'].includes(p.color) && m.name==='王都·琉璃花苑');
  castle.dispose();

  const market=new MarketTown(compact);
  const z=(CANAL.north+CANAL.south)/2;
  const bridge=v(MARKET.x+BRIDGES[0].x,MARKET.y+1.66+bridgeRise(z),MARKET.z+z);
  market.update(0,bridge);
  cityPlanting(market.group,'归帆集');
  sightlines('溪桥染坊岸边花木','townCanal.ts',market.group,bridge,p=>p.color==='#749146');
  market.dispose();

  const secrets=new SecretWorld(ground,compact);
  while (!secrets.step()) { /* finish the production template pass */ }
  let markers=0;
  for (const site of SECRET_SITES) {
    secrets.update(0,v(site.x,(site.y??ground(site.x,site.z))+1.65,site.z),true,[],undefined,0);
    if (secrets.marks.find(s=>s.site.id===site.id).shown && secrets.group.getObjectByName('secret-landmarks').visible)markers++;
  }
  assert.equal(markers,SECRET_SITES.length);
  secrets.dispose();
  for(const {id} of SANCTUARIES) {
    const stage=new SanctuaryStage(id,true,compact,compact);
    for(const _ of stage.assemble()) { /* exhaust cooperative steps */ }
    botanical(stage.group,id);
    stage.dispose();
  }
  problems.sort((a,b)=>a.priority-b.priority || a.minMeters-b.minMeters);
  return {tier:compact?'compact':'full',ridgeSites:visited,farSites:FAR_SITES.length,
    ruins:WORLD_ISLANDS.length,skyTrees:SKY_TREES.length,visibleSecretBatches:markers,secretSites:SECRET_SITES.length,
    matched:[...problems],inspect:[...watch],coverage:process.argv.includes('--detail')?[...reports]:undefined};
}
console.log(JSON.stringify({entry:'world/WorldPage.tsx',imports:deps.size,petParkModelImported:active('PetPark'),
  results:[true,false].map(scene)},null,2));
