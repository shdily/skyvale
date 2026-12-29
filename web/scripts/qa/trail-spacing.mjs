// CPU only. Run from web with Node 24 and --single-threaded --v8-pool-size=1.
// --json includes each interval, alternate turn and scenic placement.
// The 50 m rule is an upper bound. Two real encounters closer than 30 m
// are allowed. Route lengths include alternative journeys over shared roads.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { extname } from 'node:path';
import { PerspectiveCamera, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !id.startsWith('.')) return next(id,context);
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if (!url.href.startsWith(src.href)) return next(id,context);
    if (!extname(url.pathname)) {
      for (const ext of ['.ts','/index.ts','.tsx','.js']) {
        if (existsSync(fileURLToPath(url)+ext)) { url.pathname+=ext; break; }
      }
    }
    return { url:url.href, shortCircuit:true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url,context);
    const module = source => ({ format:'module',source,shortCircuit:true });
    if (url.endsWith('?url')) return module('export default '+JSON.stringify(url));
    if (url.endsWith('.json')) return module('export default '+readFileSync(new URL(url),'utf8'));
    if (!url.endsWith('.ts')) return next(url,context);
    const text = stripTypeScriptTypes(readFileSync(new URL(url),'utf8'),{mode:'transform'});
    return module(text.replaceAll('import.meta.env','({DEV:false,MODE:"production"})'));
  },
});

const load = file => import(new URL('world/'+file+'.ts',src));
const { GroundTravelController,waterSurfaceAt } = await load('render/GroundTravelController');
const { WORLD_ISLANDS } = await load('graph/worldContent');
const { createLandmark } = await load('nodes/FrontierMonuments');
const { stationApproachView } = await load('render/stationApproach');
const { EXPEDITION_PLACES } = await load('graph/expeditionLayout');
const { ADVENTURE_CAMPS, ADVENTURE_GATES, HARBOR_MEADOW } = await load('render/adventureLocations');
const { AdventureCommons } = await load('render/AdventureCommons');
const { SanctuaryPortals } = await load('render/SanctuaryPortals');
const { ExpeditionVistas } = await load('render/ExpeditionVistas');
const { GorgeRockRims } = await load('render/GorgeRockRims');
const { SANCTUARIES } = await load('rpg/sanctuaries');
const { crowdsLodge } = await load('render/lodgeSites');
const { FarRanges } = await load('render/FarRanges');
const { FrontierLandmarks } = await load('render/FrontierLandmarks');
const { citizenObstacles, merchants, courtiers, citizenAt } = await load('render/citizens');
const { springObstacles } = await load('render/springTrail');
const { TreasureWorld } = await load('render/TreasureWorld');
const { TREASURE_SITES } = await load('rpg/treasureSites');
const { SETTLEMENTS, FRONTIER_SITES } = await load('graph/outerRanges');
const { MacroContinentTerrain, PineAndCrystalGroves, BossCombatArenas, SectorWarpGates, sampleContinentHeight } = await load('render/macroTerrain');
const { computeLook } = await load('render/look');
const { renderedGround } = await load('render/renderedGround');
const { WORLD_NPCS, WORLD_ENEMIES } = await load('rpg/rpgContent');
const { WILD_HABITATS } = await load('rpg/wildHabitats');
const { FIELD_TRIALS } = await load('rpg/fieldTrials');
const { CITY_VISITS, COURSES } = await load('graph/cityGuide');
const { HALL_STOPS, HALL_REACH } = await load('graph/hallStops');
const { SPANS, PLATFORMS, INSTRUMENTS, windDeck } = await load('graph/windReach');
const { TRAIL_ROUTES, TRAIL_MARKS } = await load('render/explorationTrails');
const { WALKING_APPROACHES, compassRoute } = await load('graph/compassRoutes');
const { TRAIL_STOPS } = await load('render/trailStops');
const { TRAIL_VISITS,nearbyTrailVisit } = await load('render/trailVisits');
const { SECRET_SITES } = await load('graph/secretSites');
const { SKY_PASSAGES } = await load('render/skyPassages');
const { ROAMING_SPOTS } = await load('render/roamingCatalog');
const { marketFloor } = await load('render/marketLayout');
const { highCastleFloor } = await load('render/highCastleLayout');
const { strongholdFloor } = await load('render/strongholdSites');
const { HARBOR_SIDE_PLANKS, HARBOR_MAIN_PLANKS } = await load('render/harborTimber');
const { BRIDGE_X, BRIDGE_Z, HALF_SPAN, ABUTMENT } = await load('render/rainBridge');
const { ECHO_TREE_GROVES } = await load('render/heroSites');

globalThis.window = new EventTarget();
globalThis.document = {
  createElementNS:()=>new EventTarget(),
  createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})}),
};

const stations = WORLD_ISLANDS.map(({id,chapterId,kind,size,position:[x,,z]})=>({
  id,chapterId,x,z,radius:kind==='terrain'?size*.85:16,
  coping:{radius:kind==='terrain'?size*.74:13.35,y:sampleContinentHeight(x,z)+1.65},
}));
const neighbors = WORLD_NPCS.map(({id,position:[x,,z]})=>({id,x,z,radius:.62}));
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const round = n => Math.round(n*100)/100;
const coords = p => [round(p.x),round(p.y),round(p.z)];
const limit = 50;

function scene(compact) {
  // Same contact layers and canopy clearings as WorldPage, without a renderer.
  const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const ground=renderedGround(terrain.group);
  const portals=new SanctuaryPortals(true,compact), rocks=new GorgeRockRims(ground,compact);
  const arenas=new BossCombatArenas(true), gates=new SectorWarpGates(true);
  const commons=new AdventureCommons(ground,compact), frontier=new FrontierLandmarks(ground,compact);
  const farRanges=new FarRanges(ground,compact), expedition=new ExpeditionVistas(EXPEDITION_PLACES,ground);
  const nodes=WORLD_ISLANDS.map(def=>createLandmark({def,reduceMotion:true}));
  const barriers=[...arenas.paving,...rocks.outcrops];
  const views=WORLD_ISLANDS.map((def,i)=>stationApproachView(def,nodes[i].approachView(),barriers));
  const groves=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const visibleGround=(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z)));
  const treasure=new TreasureWorld(visibleGround,true);
  const obstacles=[...stations,...commons.obstacles,...frontier.obstacles,...farRanges.obstacles,
    ...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,...expedition.obstacles,
    ...rocks.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
  const actor=new GroundTravelController({
    camera:new PerspectiveCamera(49,compact?844/390:16/9,.5,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround,
    portalFloor:(x,z,h)=>portals.floor.standingHeight(x,z,h),
    groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
    rockSurface:(x,z)=>rocks.surface.heightAt(x,z),
  });
  actor.setExclusions(obstacles);
  if(compact)actor.usePhoneCamera();
  const floor=(x,z)=>windDeck(x,z)??highCastleFloor(x,z)??marketFloor(x,z)??strongholdFloor(x,z)??ground(x,z);
  return {actor,groves,treasure,frontier,obstacles,floor,compact,dispose(){
    for(const part of [actor,treasure,groves,...nodes,expedition,farRanges,frontier,commons,gates,arenas,rocks,portals,terrain])part.dispose();
  }};
}

// Match the actual batches to their foundations. Collision records alone are
// not evidence of a visible object. Ignore a few isolated vertices or trim.
function measureScenery(world) {
  const stops=new Map();
  const key=(x,z)=>Math.floor(x/4)+Math.floor(z/4)*2048;
  const samples=[...TRAIL_MARKS,...TRAIL_STOPS.filter(s=>s.replaces===undefined)].map(p=>({
    ...p,y:world.floor(p.x,p.z),count:0,peak:0,high:0,west:Infinity,east:-Infinity,north:Infinity,south:-Infinity,
  }));
  for(const p of samples){
    const k=key(p.x,p.z);
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const cell=k+i+j*2048;
      if(!stops.has(cell))stops.set(cell,[]);
      stops.get(cell).push(p);
    }
  }
  world.frontier.group.updateMatrixWorld(true);
  const v=new Vector3();
  for(const mesh of world.frontier.group.children){
    if(!mesh.isMesh || !mesh.name.startsWith('trail-verge-') || !mesh.visible || !mesh.material.visible)continue;
    const points=mesh.geometry.getAttribute('position');
    for(let i=0;i<points.count;i++){
      v.fromBufferAttribute(points,i).applyMatrix4(mesh.matrixWorld);
      const group=stops.get(key(v.x,v.z));
      if(!group)continue;
      for(const p of group){
        if((p.x-v.x)**2+(p.z-v.z)**2>1.55**2)continue;
        p.count++;
        p.peak=Math.max(p.peak,v.y-p.y);
        if(v.y>p.y+.76){
          p.high++;
          p.west=Math.min(p.west,v.x);p.east=Math.max(p.east,v.x);
          p.north=Math.min(p.north,v.z);p.south=Math.max(p.south,v.z);
        }
      }
    }
  }
  return p=>{
    const item=samples.find(q=>distance(q,p)<.001);
    return item?.count>30 && item.peak>.9 && item.high>=8
      && Math.hypot(item.east-item.west,item.south-item.north)>.45;
  };
}

// Some entries in compassRoutes are sparse turns (one has a single point).
// For those, record the same 60 Hz analogue traversal as world-connectivity.
function approach(actor,id,sector,target,reach) {
  const camp=ADVENTURE_CAMPS[sector], path=[];
  assert.ok(actor.restoreGroundPosition(camp.x+1.65,camp.z+camp.arrivalOffsetZ,0));
  const p=new Vector3(), key=id==='gate-1-return'?'gate-1':id;
  for(let frame=0;frame<4800;frame++){
    actor.getPlayerPosition(p);
    if(distance(p,target)<=reach){path.push([p.x,p.z]);actor.setMoveInput(0,0);return path;}
    const marker=actor.walkingWaypoint(target,reach,key,compassRoute(key,p.x))??target;
    if(frame%8===0){
      path.push([p.x,p.z]);
      const d=distance(p,marker)||1;
      actor.setMoveInput((marker.x-p.x)/d,(p.z-marker.z)/d);
    }
    actor.update(1/60);
  }
  throw Error('Unreachable compass leg '+id);
}

// A side deck can have dry endpoints and a single impassable lip. Walk it
// in both directions without placing the actor between the two crossings.
function crossing(actor,row) {
  const start=row.points[0],end=row.points.at(-1);
  assert.ok(actor.restoreGroundPosition(start.x,start.z,0));
  for(const [a,b] of [[start,end],[end,start]]){
    const frames=Math.ceil(distance(a,b)/.09);
    actor.setMoveInput((b.x-a.x)/(frames*.09),(a.z-b.z)/(frames*.09));
    for(let i=0;i<frames;i++){
      actor.update(1/60);
      const feet=actor.getPlayerPosition();
      if(actor.immersion>0 || actor.jumping || feet.y<Math.min(a.y,b.y)-.3){
        return {id:row.id,from:coords(a),to:coords(b),blockedAt:coords(feet)};
      }
    }
    const feet=actor.getPlayerPosition();
    if(distance(feet,b)>.01)return {id:row.id,from:coords(a),to:coords(b),stoppedAt:coords(feet)};
  }
  actor.setMoveInput(0,0);
}

function routes(actor) {
  const rows=TRAIL_ROUTES.map(({region,path},i)=>({id:region+'-'+i,region,path}));
  const add=(id,region,path)=>rows.push({id,region,path});
  add('quay-return','harbor',approach(actor,'hall-harbor','sector-start',HALL_STOPS[0],HALL_REACH));
  for (const s of SANCTUARIES) {
    const id='sanctuary-'+s.id;
    if (!WALKING_APPROACHES[id] || id==='sanctuary-waterfall-grotto')continue;
    add(id,s.sectorId==='sector-start'?'harbor':'falls',
      approach(actor,id,s.sectorId,{x:s.entryX,z:s.entryZ},5));
  }
  for(const s of stations.filter(s=>s.chapterId.startsWith('3.') && WALKING_APPROACHES[s.chapterId])) {
    add(s.chapterId,'dunes',approach(actor,s.chapterId,'sector-deep',s,s.radius+9));
  }
  const boss=WORLD_ENEMIES.find(e=>e.id==='boss-entropy-overlord');
  add(boss.id,'dunes',approach(actor,boss.id,boss.sectorId,{x:boss.patrolCenter[0],z:boss.patrolCenter[2]},20));
  add('gate-1-return','dunes',approach(actor,'gate-1-return','sector-deep',ADVENTURE_GATES[1],10));
  for(const [id,path] of Object.entries(COURSES))add(id,id==='courier'?'orchard':'crown',path);
  // The first two sky spans already belong to the southern ascent.
  for(const {from,to,a,b} of SPANS.slice(2))add('deck-'+from+'-'+to,'crown',[[a.x,a.z],[b.x,b.z]]);
  const bank=HALF_SPAN+ABUTMENT;
  add('rain-bridge','falls',[[BRIDGE_X-bank,BRIDGE_Z],[BRIDGE_X+bank,BRIDGE_Z]]);
  const {centerX,start}=HARBOR_SIDE_PLANKS;
  add('side-pier','harbor',[[centerX,HARBOR_MAIN_PLANKS.centerZ],[centerX,start]]);
  const blocked=[];
  for(const row of rows){
    const points=[];
    let failure;
    let length=0;
    for(let i=1;i<row.path.length;i++){
      const [x,z]=row.path[i-1], dx=row.path[i][0]-x, dz=row.path[i][1]-z;
      const pitch=row.id==='side-pier' || row.id==='rain-bridge' ? .09 : .5;
      const count=Math.ceil(Math.hypot(dx,dz)/pitch);
      if(!count)continue;
      for(let j=i===1?0:1;j<=count;j++){
        const p=new Vector3(),u=x+dx*j/count,v=z+dz*j/count;
        if(!actor.tryPlace(u,v,null,p)){
          const location=[round(u),round(actor.outdoorFooting(u,v)),round(v)];
          failure??={id:row.id,from:location,blockedSamples:0};
          failure.to=location;
          failure.blockedSamples++;
          continue;
        }
        if(points.length)length+=p.distanceTo(points.at(-1));
        p.s=length;
        points.push(p);
      }
    }
    if(failure){blocked.push(failure);continue;}
    assert.ok(length>0,row.id);
    Object.assign(row,{points,length});
    if(row.id==='side-pier' || row.id==='rain-bridge'){
      const stop=crossing(actor,row);
      if(stop){blocked.push(stop);delete row.points;}
    }
  }
  return {roads:rows.filter(row=>row.points),blocked};
}

function fixtures(world) {
  const built=measureScenery(world);
  const list=[];
  const add=(p,kind,range,reach,height,id=p.id)=>list.push({x:p.x,z:p.z,id,kind,range,reach,height});
  const upgrades=new Set(TRAIL_STOPS.map(s=>s.replaces));
  // Lamps, weather vanes and repeated wayfinding arrows are not discoveries.
  // The physical height identifies the remaining authored wayside scenes.
  const types=new Map([[284,'tablet'],[143,'bench'],[266,'window'],[245,'garden']]);
  const body=p=>world.frontier.obstacles.find(q=>distance(q,p)<.001);
  for(const [i,m] of TRAIL_MARKS.entries()){
    if(upgrades.has(i))continue;
    const solid=body(m);
    assert.ok(solid,'missing wayside object '+i);
    const h=solid.top-world.floor(m.x,m.z), type=types.get(Math.round(h*100));
    if(type && built(m))add(m,type,8,2.4,h*.7,'wayside-'+i);
  }
  for(const s of TRAIL_STOPS){
    const b=body(s);
    assert.ok(b && built(s) && Math.abs(b.radius-.85)<.001 && b.top-world.floor(s.x,s.z)>1.3,'missing full-size fixture '+s.id);
    add(s,s.kind,8,2.4,1.32,s.id);
  }
  for(const p of TREASURE_SITES)add(p,'treasure',8,3.75,.99);
  for(const p of FRONTIER_SITES)add(p,'landmark',12,4,1.8);
  for(const p of EXPEDITION_PLACES)add(p,'vista',10,4,1.6);
  for(const p of WILD_HABITATS)add(p,'habitat',8,5,.98);
  for(const p of FIELD_TRIALS)add(p,'trial',8,5,1.2);
  // Do not rely on a creature available only in particular weather or hours.
  for(const p of ROAMING_SPOTS)if(!p.slots && !p.skies)add(p,'wild',8,3,.85);
  for(const p of stations)add(p,'ruin',p.radius+9,p.radius+8,2);
  for(const p of neighbors)add(p,'guide',8,7,1.5);
  for(const p of [...courtiers,...merchants])if(!p.errand)add(p,'resident',7,3.35,1.5);
  for(const p of HALL_STOPS)add(p,'hall',8,2,1.8);
  for(const p of SKY_PASSAGES)add(p,'updraft',10,4.5,2.4,'wind-'+p.id);
  for(const p of SANCTUARIES)add({id:p.id,x:p.entryX,z:p.entryZ},'portal',10,8,1.8);
  for(const p of INSTRUMENTS)add(p,'tower',8,4,2);
  for(const [id,p] of Object.entries(ADVENTURE_CAMPS))add(p,'camp',8,5,1.5,id);
  for(const [i,p] of ADVENTURE_GATES.entries())add(p,'gate',10,8,2,'gate-'+i);
  for(const [i,[x,z]] of ECHO_TREE_GROVES.entries())add({x,z},'grove',10,6,2,'grove-'+i);
  for(const id of ['pass','bend','south','center'])add(PLATFORMS[id],'balcony',7,4,1.5,'sky-'+id);
  add(HARBOR_MEADOW,'meadow',7,4,1);
  return list;
}

function visible(world,p,q) {
  const {actor,groves}=world;
  const d=distance(p,q),drop=Math.max(0,d-q.reach);
  // Never use an interaction behind a wall, across a cliff or underwater.
  if(!actor.restoreGroundPosition(p.x,p.z,0))return false;
  const count=Math.ceil(drop/.09);
  for(let i=1;i<=count;i++){
    const f=drop*i/(d*count);
    if(!actor.walkTo(p.x+(q.x-p.x)*f,p.z+(q.z-p.z)*f) || actor.jumping || actor.saveOnBank)return false;
  }
  const probe=actor.getPlayerPosition();
  if(distance(probe,q)>q.reach+.001)return false;
  if(q.kind==='treasure' && world.treasure.nearby(probe)?.id!==q.id)return false;
  if(q.kind==='resident' && citizenAt(probe.x,probe.z)?.id!==q.id)return false;
  const endY=world.floor(q.x,q.z)+q.height;
  if(Math.abs(endY-probe.y)>4.5 && q.kind!=='ruin')return false;
  const radius=q.kind==='ruin'?q.reach-8:q.kind==='resident'?.51:1.08;
  for(let t=.22;t<d-radius;t+=.22){
    const f=t/d,x=p.x+(q.x-p.x)*f,z=p.z+(q.z-p.z)*f;
    const y=(p.y+1.55)*(1-f)+endY*f;
    if(y<actor.outdoorFooting(x,z)+.05 || groves.obstacleTop(x,z,.03)>y ||
        !actor.isFree(x,z,null,y,.025))return false;
  }
  return true;
}

// One encounter per physical place on a route, at its nearest reachable
// visible point. A wide activation disc never shortens a measured interval.
function locate(world,row,pin) {
  let nearest=pin.range**2,at;
  for(let i=1;i<row.points.length;i++){
    const a=row.points[i-1], b=row.points[i];
    if(Math.abs(a.x-pin.x)>pin.range+1 || Math.abs(a.z-pin.z)>pin.range+1)continue;
    const dx=b.x-a.x,dz=b.z-a.z,n=dx*dx+dz*dz;
    if(!n)continue;
    const t=Math.min(1,Math.max(0,((pin.x-a.x)*dx+(pin.z-a.z)*dz)/n));
    const x=a.x+t*dx,z=a.z+t*dz,d=(pin.x-x)**2+(pin.z-z)**2;
    if(d<nearest){nearest=d;at={x,z,y:a.y+t*(b.y-a.y),s:a.s+t*(b.s-a.s)};}
  }
  if(!at || !visible(world,at,pin))return;
  return {id:pin.id,kind:pin.kind,s:at.s};
}
function audit(world,rows,list) {
  for(const row of rows){
    const seen=new Set(), hits=[];
    for(const p of list){
      const key=round(p.x)+','+round(p.z);
      if(seen.has(key))continue;
      const hit=locate(world,row,p);
      if(hit){hits.push(hit);seen.add(key);}
    }
    row.hits=hits.sort((a,b)=>a.s-b.s);
  }
}

// Measure across junctions as well as along individual paths. A junction can
// split a segment in two without being a vertex of the longer road (e.g. the
// side pier). Keep alternative compass replays out of the physical road graph.
function joins(rows) {
  const roads=rows.filter(r=>TRAIL_ROUTES.some(t=>r.path===t.path)||r.id.startsWith('deck-')
    || r.id in COURSES || r.id==='rain-bridge' || r.id==='side-pier');
  const knots=new Map();
  function connect(x,z,a,b) {
    const key=round(x)+','+round(z);
    if(!knots.has(key))knots.set(key,{x,z,paths:new Set()});
    const node=knots.get(key);
    node.paths.add(a);node.paths.add(b);
  }
  for(const [k,a] of roads.entries())for(const b of roads.slice(k+1)){
    for(let i=1;i<a.path.length;i++){
      const [x,z]=a.path[i-1],dx=a.path[i][0]-x,dz=a.path[i][1]-z;
      for(let j=1;j<b.path.length;j++){
        const [u,v]=b.path[j-1],du=b.path[j][0]-u,dv=b.path[j][1]-v;
        const det=dx*dv-dz*du;
        if(Math.abs(det)<1e-8){
          // Shared straight sections have no turn until they split.
          if(x===u && z===v && (i===1||j===1))connect(x,z,a,b);
          continue;
        }
        const ta=((u-x)*dv-(v-z)*du)/det,tb=((u-x)*dz-(v-z)*dx)/det;
        if(ta<0||ta>1||tb<0||tb>1)continue;
        connect(x+dx*ta,z+dz*ta,a,b);
      }
    }
  }
  const out=[];
  for(const {x,z,paths} of knots.values()){
    const arms=[];
    for(const row of paths){
      // Split precisely at the crossing to preserve the length of each arm.
      let knot,nearest=Infinity;
      for(let i=1;i<row.points.length;i++){
        const a=row.points[i-1],b=row.points[i],dx=b.x-a.x,dz=b.z-a.z,n=dx*dx+dz*dz;
        if(!n)continue;
        const t=Math.min(1,Math.max(0,((x-a.x)*dx+(z-a.z)*dz)/n));
        const d=(x-a.x-t*dx)**2+(z-a.z-t*dz)**2;
        if(d>=nearest)continue;
        nearest=d;
        knot=a.clone().lerp(b,t);
        knot.s=a.s+t*(b.s-a.s);
      }
      assert.ok(nearest<1e-6,row.id+' missed crossing '+[x,z]);
      for(const sign of [1,-1]){
        const arm=row.points.filter(p=>(p.s-knot.s)*sign>1e-6);
        if(sign<0)arm.reverse();
        arm.unshift(knot);
        if(arm.length<2)continue;
        const q=arm[Math.min(arm.length-1,6)];
        const yaw=Math.atan2(q.x-x,q.z-z);
        if(arms.some(a=>Math.cos(yaw-a.yaw)>.9999))continue;
        arms.push({row,arm,yaw});
      }
    }
    for(let i=0;i<arms.length;i++)for(const b of arms.slice(i+1)){
      const a=arms[i];
      if(a.row===b.row || Math.cos(a.yaw-b.yaw)>.85)continue;
      let length=0, last;
      const points=[...a.arm.slice().reverse(),...b.arm.slice(1)].map(p=>{
        if(last)length+=p.distanceTo(last);
        last=p;
        return {x:p.x,y:p.y,z:p.z,s:length};
      });
      out.push({id:'via-'+out.length,region:a.row.region,points,length,at:points[a.arm.length-1].s,
        join:[a.row.id,b.row.id],knot:[round(x),round(z)]});
    }
  }
  return out;
}

const stopIds=new Set(TRAIL_STOPS.map(s=>s.id));
function validateData() {
  const ids=new Set(TRAIL_VISITS.map(p=>p.id));
  assert.equal(ids.size,TRAIL_VISITS.length);
  for(const v of TRAIL_VISITS) {
    assert(v.action && v.name && v.text && Number.isFinite(v.x+v.z+v.reach),v.id);
    const game=SECRET_SITES.find(s=>s.id===v.nextId && s.y===undefined);
    if(game) {
      const meters=Math.round(distance(v,game));
      assert(v.text.includes(game.name) && v.text.includes('约'+meters+'米'),v.id+' unreliable bearing');
    } else assert(INSTRUMENTS.some(s=>s.id===v.nextId && v.text.includes(s.name)),v.id+' missing activity');
  }
  assert.ok(TRAIL_ROUTES.length>=38 && TRAIL_STOPS.length>0,'incomplete route catalog');
  assert.equal(stopIds.size,TRAIL_STOPS.length);
  const replaced=new Set();
  for(const s of TRAIL_STOPS){
    assert.ok([s.x,s.z,s.yaw,s.distance].every(Number.isFinite),s.id);
    if(s.replaces===undefined)continue;
    const i=s.replaces,m=TRAIL_MARKS[i];
    assert.ok(i>0 && m && !replaced.has(i) && !distance(s,m) && m.yaw===s.yaw,s.id+' invalid replacement');
    const city=marketFloor(m.x,m.z)!==undefined || highCastleFloor(m.x,m.z)!==undefined;
    assert.ok(city ? i%2===1 : i%6===0 || i%6===5,s.id+' replaced a distinct attraction');
    replaced.add(i);
  }
}

// Keep the original strict centre-to-centre scenery check. Separately replay
// actual interaction availability at every walkable sample. Assume all chests,
// herbs and creatures are gone. No line-of-sight or weather luck is credited.
function actionSpacing(world,rows) {
  const floor=(x,z)=>world.actor.sampleVisualGround(x,z);
  const anchors=[
    ...stations.map(p=>({...p,reach:p.radius+9})),
    ...neighbors.map(p=>({...p,reach:8})),
    ...ADVENTURE_GATES.map((p,i)=>({...p,id:'gate-'+i,reach:10})),
    ...SANCTUARIES.map(p=>({x:p.entryX,z:p.entryZ,id:p.id,reach:8.5})),
    ...INSTRUMENTS.map(p=>({...p,reach:4})),
    ...[...WILD_HABITATS,...FIELD_TRIALS].map(p=>({...p,reach:5})),
  ];
  const pin=(p,q)=>(p.x-q.x)**2+(p.z-q.z)**2<=q.reach**2;
  const visits=new Set();
  const played=rows.map(r=>{
    const hits=[];
    for(const p of r.points){
      const other=anchors.find(q=>pin(p,q));
      const visit=other || p.y<waterSurfaceAt(p.x,p.z)-.005 ? undefined : nearbyTrailVisit(p,floor);
      const hit=other??visit;
      if(visit) {
        visits.add(visit.id);
        assert.equal(nearbyTrailVisit(p,floor),visit);
        assert.equal(nearbyTrailVisit({...p,y:p.y+50},floor),undefined);
      }
      if(hit)hits.push({id:hit.id,s:p.s});
    }
    return {...r,hits};
  });
  const gaps=spacing(played);
  const worst=gaps[0],turn=gaps.find(g=>g.join),direct=gaps.find(g=>!g.join);
  assert.ok(worst.metres<=limit,'unplayable road interval '+JSON.stringify(gaps.slice(0,4)));
  return {visits:visits.size,longest:round(worst.metres),longestRoad:round(direct.metres),
    longestTurn:round(turn.metres),worstRoute:worst.route};
}

function spacing(rows) {
  const intervals=[];
  for(const row of rows){
    const all=[{id:'start',s:0},...row.hits,{id:'end',s:row.length}];
    for(let i=1;i<all.length;i++){
      const a=all[i-1],b=all[i];
      if(row.join && !(a.s<row.at && row.at<b.s))continue;
      const mid=row.points.find(p=>p.s>=(a.s+b.s)/2)??row.points.at(-1);
      intervals.push({route:row.id,join:row.join,knot:row.knot,from:a.id,to:b.id,metres:b.s-a.s,
        start:round(a.s),end:round(b.s),midpoint:coords(mid)});
    }
  }
  return intervals.sort((a,b)=>b.metres-a.metres);
}

function checkStops(world,roads) {
  const missing=[];
  let minClearance=Infinity;
  for(const s of TRAIL_STOPS){
    const owner=roads.find(row=>row.id===s.route);
    const hit=owner?.hits.find(h=>h.id===s.id);
    if(!hit || Math.abs(hit.s-s.distance)>2)missing.push(s.id);
    for(const row of roads)for(let i=1;i<row.points.length;i++){
      const a=row.points[i-1],b=row.points[i];
      if(Math.abs(a.x-s.x)>5 || Math.abs(a.z-s.z)>5)continue;
      const dx=b.x-a.x,dz=b.z-a.z,n=dx*dx+dz*dz;
      if(!n)continue;
      const t=Math.max(0,Math.min(1,((s.x-a.x)*dx+(s.z-a.z)*dz)/n));
      const clear=Math.hypot(s.x-a.x-t*dx,s.z-a.z-t*dz)-.85;
      assert.ok(clear>1.2,s.id+' intrudes into '+row.id);
      minClearance=Math.min(minClearance,clear);
    }
    assert.equal(world.groves.obstacleTop(s.x,s.z,.85),-Infinity,s.id+' overlaps grove');
    for(const q of world.obstacles){
      const d=distance(s,q);
      if(d>.001)assert.ok(d>=.85+q.radius,s.id+' overlaps obstacle at '+[q.x,q.z]);
    }
  }
  return {missing,minClearance:round(minClearance)};
}

validateData();
const output=[];
for(const compact of [false,true]){
  const world=scene(compact);
  try {
    const {roads,blocked}=routes(world.actor);
    const junctions=joins(roads),all=[...roads,...junctions];
    const list=fixtures(world);
    audit(world,all,list);
    const {missing,minClearance}=checkStops(world,roads);
    const intervals=spacing(all);
    const gaps=intervals.filter(g=>g.metres>limit);
    // Controlled comparison on the same paths. Disable only the new stop
    // credits so displaced vegetation or a changed camera cannot explain a gap.
    const prior=spacing(all.map(row=>({...row,hits:row.hits.filter(h=>!stopIds.has(h.id))})));
    const previousGaps=prior.filter(g=>g.metres>limit);
    const summary={
      actions:actionSpacing(world,all),
      compact,passed:!blocked.length && !gaps.length && !missing.length,roads:roads.length,
      turns:junctions.length,limit,routeMetres:round(roads.reduce((n,r)=>n+r.length,0)),
      explorationMetres:round(roads.filter(r=>TRAIL_ROUTES.some(t=>t.path===r.path)).reduce((n,r)=>n+r.length,0)),
      distinctStops:new Set(roads.flatMap(r=>r.hits.map(h=>h.id))).size,
      verifiedVignettes:TRAIL_STOPS.length-missing.length,
      minCenterlineClearance:minClearance,minWalkerClearance:round(minClearance-.45),
      longest:intervals[0],longestOnOneRoad:intervals.find(interval=>!interval.join),gaps,blocked,missing,
      withoutNewCredits:{overLimit:previousGaps.length,longest:prior[0]},
    };
    if(process.argv.includes('--json')){
      summary.routes=all.map(({id,region,length,hits,join,knot})=>({
        id,region,join,knot,length:round(length),hits:hits.map(h=>({...h,s:round(h.s)})),
      }));
      summary.withoutNewCredits.intervals=previousGaps.map(gap=>{
        const row=all.find(r=>r.id===gap.route);
        const placements=row.hits.filter(h=>stopIds.has(h.id) && h.s>gap.start && h.s<gap.end);
        return {...gap,placements:placements.map(p=>p.id)};
      });
      summary.placements=TRAIL_STOPS.map(p=>({...p,y:round(world.floor(p.x,p.z))}));
    }
    if(!summary.passed)process.exitCode=1;
    output.push(summary);
  } finally {
    world.dispose();
  }
}
console.log(JSON.stringify(output,null,process.argv.includes('--json')?0:2));
