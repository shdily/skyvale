// From web/ run node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/arrival-camera.mjs [--web <web>] [--compact] [--details] [--strict] [--local-views] [--motion]
// Inspect real chart callbacks, terrain, camera constraints and opaque arrival geometry.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera, Vector3 } from 'three';

import * as T from 'three';
import { pathToFileURL } from 'node:url';
import { resolve,sep } from 'node:path';
const arg=process.argv.indexOf('--web');
const src=arg<0?new URL('../../src/',import.meta.url):pathToFileURL(resolve(process.argv[arg+1],'src')+sep);
const details=process.argv.includes('--details');
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('travellers.bind.json')) return module('const bind='+readFileSync(new URL(url),'utf8')+'; export default bind; export const {palettes}=bind;');
    if(new URL(url).pathname.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const load=id=>import(new URL('world/'+id+'.ts',src));

const {sampleContinentHeight,MacroHeroLandmarks,MacroContinentTerrain,PineAndCrystalGroves,
  BossCombatArenas,SectorWarpGates}=await load('render/macroTerrain');
const {GroundTravelController}=await load('render/GroundTravelController');
const {WORLD_ISLANDS,WORLD_SECTORS}=await load('graph/worldContent');
const {WORLD_NPCS}=await load('rpg/rpgContent');
const {createLandmark}=await load('nodes/FrontierMonuments');
const {stationApproachView}=await load('render/stationApproach');
const {EXPEDITION_PLACES}=await load('graph/expeditionLayout');
const {ADVENTURE_CAMPS,ADVENTURE_GATES,HARBOR_MEADOW}=await load('render/adventureLocations');
const {AdventureCommons}=await load('render/AdventureCommons');
const {SanctuaryPortals}=await load('render/SanctuaryPortals');
const {ExpeditionVistas}=await load('render/ExpeditionVistas');
const {GorgeRockRims}=await load('render/GorgeRockRims');
const {SANCTUARIES,sanctuaryApproach}=await load('rpg/sanctuaries');
const {deskAt,crowdsLodge}=await load('render/lodgeSites');
const {FarRanges}=await load('render/FarRanges');
const {FrontierLandmarks}=await load('render/FrontierLandmarks');
const {citizenObstacles}=await load('render/citizens');
const {springObstacles}=await load('render/springTrail');
const {TreasureWorld}=await load('render/TreasureWorld');
const {FRONTIER_SITES,FAR_SITES,SETTLEMENTS}=await load('graph/outerRanges');
const {computeLook}=await load('render/look');
const {renderedGround}=await load('render/renderedGround');
const {WILD_HABITATS}=await load('rpg/wildHabitats');
const {FIELD_TRIALS}=await load('rpg/fieldTrials');
const {CITY_VISITS}=await load('graph/cityGuide');
const {HALL_STOPS}=await load('graph/hallStops');
const {CITY_WARP,windObjective}=await load('graph/windReach');
const {ROAMING_SPOTS}=await load('render/roamingCatalog');
const {LakeLanding}=await load('render/lakeLanding'),{LakeFalls}=await load('render/lakeFalls');
const {SKY_PLOTS,SKY_TREES}=await load('graph/skyCapital');
const {SKY_STOPS,SKY_ALL,skyHint}=await load('graph/skyTrail');
const {skyArrival}=await load('render/skyArrival');
const localViews=process.argv.includes('--local-views');
const {arrivalView}=localViews?
  await import(new URL('../../src/world/graph/arrivalViews.ts',import.meta.url)):
  await load('graph/arrivalViews');
const {MarketTown}=await load('render/MarketTown');
const {HighCastle}=await load('render/HighCastle');
const {SkyCapital}=await load('render/SkyCapital');
const {WindCity}=await load('render/WindCity');
const {CompanionFieldSites}=await load('nodes/CompanionFieldSites');
const {RIDGE_HIKE,HIKE_REWARD}=await load('rpg/ridgeHike');
const {prepareTraveller}=await load('nodes/art/travellerMesh');
const {PlayerAdventurer}=await load('nodes/PlayerAdventurer');
await prepareTraveller('rowan');
const {MECHANISMS}=await load('rpg/hallStudies');
function finish(it){
  for(;;){
    const step=it.next();
    if(step.done)return step.value;
  }
}

const stations=WORLD_ISLANDS.map(({id,kind,size,position:[x,,z]})=>({
  id,x,z,radius:kind==='terrain'?size*.85:16,
  coping:{radius:kind==='terrain'?size*.74:13.35,y:sampleContinentHeight(x,z)+1.65},
}));
const neighbors=WORLD_NPCS.map(({id,position:[x,,z]})=>({id,x,z,radius:.62}));
const round=n=>Math.round(n*1000)/1000;

function terrainWorld(compact) {
  const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const ground=renderedGround(terrain.group);
  const portals=new SanctuaryPortals(true,compact),rocks=new GorgeRockRims(ground,compact);
  const arenas=new BossCombatArenas(true),gates=new SectorWarpGates(true);
  const commons=new AdventureCommons(ground,compact),frontier=new FrontierLandmarks(ground,compact);
  const farRanges=new FarRanges(ground,compact),expedition=new ExpeditionVistas(EXPEDITION_PLACES,ground);
  const nodes=WORLD_ISLANDS.map(def=>createLandmark({def,reduceMotion:true}));
  const landing=finish(LakeLanding.assemble(ground,compact)),falls=new LakeFalls(ground);
  const barriers=[...arenas.paving,...rocks.outcrops];
  const views=WORLD_ISLANDS.map((def,i)=>stationApproachView(def,nodes[i].approachView(),barriers));
  const groves=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const floor=(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z)));
  const treasure=new TreasureWorld(floor,true);
  const hero=new MacroHeroLandmarks(ground);
  const city=new WindCity(),sky=new SkyCapital(compact),field=new CompanionFieldSites(ground);
  const groups={hero,city,sky,field,commons,frontier,farRanges,expedition,treasure,landing,falls,rocks,portals,gates,
    ...Object.fromEntries(nodes.map(n=>[n.id,n]))};
  const aspect=compact?844/390:16/9;
  const fov=Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/(aspect/(16/9))**.35)*360/Math.PI);
  const camera=new PerspectiveCamera(fov,aspect,.5,1500);
  const obstacles=[...stations,...landing.obstacles,...falls.obstacles,...commons.obstacles,...frontier.obstacles,...farRanges.obstacles,
    ...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,...expedition.obstacles,
    ...rocks.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
  const captures = new Set();
  const actor=new GroundTravelController({
    camera,
    domElement:Object.assign(new EventTarget(),{
      setPointerCapture(id){ captures.add(id); },
      hasPointerCapture(id){ return captures.has(id); },
      releasePointerCapture(id){ captures.delete(id); },
    }),reduceMotion:!motion,visibleGround:floor,
    portalFloor:(x,z,h)=>landing.heightAt(x,z,portals.floor.standingHeight(x,z,hero.surface.standingHeight(x,z,h))),
    groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
    rockSurface:(x,z)=>Math.max(rocks.surface.heightAt(x,z),falls.surface.heightAt(x,z)),
  });
  actor.setExclusions(obstacles);
  actor.setEnabled(true);
  if(compact)actor.usePhoneCamera();
  const stationViews=new Map(WORLD_ISLANDS.map((s,i)=>[s.id,views[i]]));
  return {actor,camera,groups,ground,groves,obstacles,stationViews,dispose(){
    for(const obj of [actor,hero,city,sky,field,landing,falls,treasure,groves,...nodes,expedition,farRanges,frontier,commons,gates,arenas,rocks,portals,terrain])obj.dispose();
  }};
}



// Pull the actual selectors so the test follows any changes in map targeting,
// exact landings, lens calls, saved stamp routes, and camp-specific handling.
const page=readFileSync(new URL('world/WorldPage.tsx',src),'utf8');
function pick(pattern) {
  const text=page.match(pattern)?.[0];
  assert(text,'WorldPage source missing '+pattern);
  return text;
}
function chart(world) {
  const quiet=()=>{};
  const game={completed:{},defeatedEnemies:{},hallSeals:{},windSignals:0,skyStamps:SKY_ALL};
  const env={WORLD_ISLANDS,WORLD_SECTORS,WORLD_NPCS,ADVENTURE_CAMPS,ADVENTURE_GATES,HARBOR_MEADOW,
    MECHANISMS,SKY_STOPS,CITY_WARP,windObjective,skyHint,skyArrival,arrivalView,CITY_VISITS,ROAMING_SPOTS,
    SETTLEMENTS,FRONTIER_SITES,FAR_SITES,HALL_STOPS,SANCTUARIES,EXPEDITION_PLACES,
    WILD_HABITATS,FIELD_TRIALS,RIDGE_HIKE,HIKE_REWARD,deskAt,sanctuaryApproach,
    game,skyHigh:false,playtest:false,getGameSnapshot:()=>game,
    worldRef:{current:{cruise:world.actor,stationViews:world.stationViews,trial:{},gate1Unlocked:true,gate2Unlocked:true,saveCheckpoint:quiet}},
    phaseRef:{current:'cruising'},transfer:{},duelView:{},travelToggle:{},containerRef:{},trackedFieldRef:{},
    stamps:RIDGE_HIKE.length,hikeTarget:undefined,adventureFlow:{gate1Unlocked:true,gate2Unlocked:true},
    getSanctuaryUnlockState:()=>({unlocked:true}),COMPANION_ABILITY_LABELS:{},
    allowArrival:()=>true,regionOpen:()=>true,expandedSpeciesById:quiet,companionById:quiet,
    setLogOpen:quiet,resetEncounter:quiet,dispatch:quiet,setRiding:quiet,switchSector:quiet,
    setTrackedField:quiet,setNearbyInteraction:quiet,arrive:quiet,toast:s=>{throw Error(s)}};
  const definitions=[
    pick(/^const FIELD_PLACES = .*;/m),pick(/^const GATE_PLACES = [\s\S]*?^\}\)\);/m),
    pick(/^const SANCTUARY_PLACES:[\s\S]*?^\}\)\);/m),
    ...['FIELD_REACH','NPC_PROMPT_RELEASE_REACH','HABITAT_TRAIL_REACH'].map(key=>pick(new RegExp('^const '+key+' = .*;','m'))),
    ...['nearestFieldPlace','stationExclusionRadius','placeAtCamp','nearbyGateIndex','nearestSanctuaryPortal',
      'nearestStation','canUseChart','stationLanding'].map(key=>pick(new RegExp('^function '+key+'\\([\\s\\S]*?^\\}','m'))),
    pick(/^  const travelToCamp = useCallback\([\s\S]*?^  \}, \[/m).replace('useCallback(','').replace(/, \[$/,';'),
    pick(/^  function warpToSite\([\s\S]*?^  \}/m),pick(/^  function chartSites\([\s\S]*?^  \}/m),
  ];
  const code=stripTypeScriptTypes(definitions.join('\n'),{mode:'transform'});
  const sites=Function(...Object.keys(env),code+';return chartSites();')(...Object.values(env));
  assert.equal(sites.length,89);
  assert.equal(new Set(sites.map(s=>s.id)).size,89);
  return sites;
}

const plotNames={relay:'relayGate',jade:'jadeHall',garden:'gardenCourt',capital:'palace',
  bells:'belfry',tree:'greatTree',orchard:'orchardHouse'};
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z);
const deg=a=>a*180/Math.PI;
const near=(a,b)=>assert(Math.abs(Math.sin((a-b)/2))<1e-5,'arrival heading '+a+' vs '+b);
const ray=new T.Raycaster(), hits=[], dir=v();
const sphere=new T.Sphere(),box=new T.Box3();
function nearby(groups,feet) {
  const list=[];
  for (const [owner,source] of Object.entries(groups)) {
    const group=source.group;
    group.updateMatrixWorld(true);
    group.traverseVisible(m=>{
      if (!m.isMesh || !m.material?.visible || m.material.transparent || m.material.opacity<.6) return;
      // Instanced architecture owns its bounds on the object, not the
      // shared unit primitive at the origin.
      const geometry=m.isInstancedMesh?m:m.geometry;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      sphere.copy(geometry.boundingSphere).applyMatrix4(m.matrixWorld);
      if (sphere.distanceToPoint(feet)>48) return;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      box.copy(geometry.boundingBox).applyMatrix4(m.matrixWorld);
      if (box.distanceToPoint(feet)>48) return;
      list.push({owner,m});
    });
  }
  return list;
}

function obstacle(scene,from,to,margin=.12) {
  dir.subVectors(to,from);
  ray.near=.5;
  ray.far=dir.length()-margin;
  if (ray.far<ray.near) return null;
  ray.set(from,dir.normalize());
  hits.length=0;
  let source=null;
  for (const {owner,m} of scene) {
    m.raycast(ray,hits);
    for (const hit of hits) {
      if (hit.distance<ray.far) {
        source=owner+'/'+(m.name||m.parent.name||m.type);
        ray.far=hit.distance;
      }
    }
    hits.length=0;
  }
  return source?{source,range:round(ray.far)}:null;
}

function stage(w,site) {
  const {actor:g,groups,camera}=w;
  (site.warp??site.select)();
  camera.updateMatrixWorld(true);
  const p=g.getVisualPlayerPosition(v());
  assert(Number.isFinite(p.y));
  groups.frontier.update(0,p);
  groups.farRanges.update(0,p);
  groups.treasure.update(0,p);
  groups.sky.update(0,p,true);
  groups.field.update(0,p.x,p.z,true);
  return p;
}


// The marker may sit several metres in front of its subject. Inspect the
// actual star dial vertices and sample named scenic batches above ground.
// Pixel visibility remains outside the scope of this CPU check.
function projection(subject, camera, elevation=-Infinity, exact=false) {
  if (!subject) return null;
  const pos=v(), local=v();
  let total=0, front=0, inside=0,top=-Infinity,bottom=Infinity;
  subject.traverseVisible(m=>{
    if (!m.isMesh || !m.material.visible || m.material.transparent || m.isInstancedMesh) return;
    const p=m.geometry.attributes.position;
    const stride=exact?1:Math.max(1,Math.floor(p.count/500));
    for(let i=0;i<p.count;i+=stride) {
      pos.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld);
      if(pos.y<elevation) continue;
      total++;
      local.copy(pos).applyMatrix4(camera.matrixWorldInverse);
      if (local.z>=-camera.near) continue;
      front++;
      pos.project(camera);
      top=Math.max(top,pos.y);
      bottom=Math.min(bottom,pos.y);
      if(Math.abs(pos.x)<1 && Math.abs(pos.y)<1 && Math.abs(pos.z)<1) inside++;
    }
  });
  return total?{total,front,inside,top:round(top),bottom:round(bottom)}:null;
}

function district(site,compact) {
  if(site.id==='bell-market') return new MarketTown(compact);
  if(site.id==='cloud-crown') return new HighCastle(compact);
  return null;
}

function examine(w,s,hero) {
  const p=stage(w,s);
  const {actor:g,camera,groups}=w;
  const meshes=nearby(groups,p);
  const eye=camera.position.clone(), axis=camera.getWorldDirection(v());
  hero.updateGround(1/60,p,g.playerYaw+Math.PI,g.telemetry);
  hero.group.updateMatrixWorld(true);
  const eyes=hero.eyePosition(v());
  const cuts=[],covered=[];
  const sample=v();
  for (const y of [.14,.56,1.05,1.47,eyes.y-p.y]) {
    const q=y>1.7?eyes.clone():p.clone().add(v(0,y,0));
    const screen=q.clone().project(camera);
    if (Math.abs(screen.y)>=.98 || Math.abs(screen.z)>=1) cuts.push(round(y));
    const hit=obstacle(meshes,eye,q);
    if (hit) covered.push({...hit,y:round(y)});
    else if (!g.inSkyCapital) {
      // Sample the same float grid used for placing the character. Do not
      // count objects beyond the target or grazing a boot at contact.
      for (let i=1;i<24;i++) {
        sample.lerpVectors(eye,q,i/24);
        if (sample.y+.03<g.sampleVisualGround(sample.x,sample.z)) {
          covered.push({source:'terrain',range:round(eye.distanceTo(sample)),y:round(y)});
          break;
        }
      }
    }
  }
  let focal;
  if (s.kind==='ruin') focal=groups[s.id].group.getObjectByName('星盘').getWorldPosition(v());
  else if (s.high) {
    const plot=[...SKY_PLOTS,...SKY_TREES].find(p=>p.id===plotNames[s.island]);
    focal=v(plot.x,s.y+4,plot.z);
  } else if (s.id==='harbor-meadow') focal=p.clone().add(v(-26,2,0));
  else if (s.id==='sky-windward') focal=v(198,83,-243);
  else if (s.kind==='hall') focal=v(s.x,g.sampleVisualGround(s.x,s.z)+4,s.z);
  else if (s.kind==='gate') focal=v(s.x,p.y+3.6,s.z);
  else if(s.kind==='view' && !s.hike && FRONTIER_SITES.some(spot=>spot.id===s.id)) {
    const a=FRONTIER_SITES.find(spot=>spot.id===s.id);
    focal=v(s.x-12*Math.sin(a.yaw),s.y+3.5,s.z-12*Math.cos(a.yaw));
  } else focal=v(s.x,g.sampleVisualGround(s.x,s.z)+1.7,s.z);
  const offset=focal.clone().sub(p);
  const yawError=deg(Math.acos(T.MathUtils.clamp((offset.x*axis.x+offset.z*axis.z)/
    (Math.hypot(offset.x,offset.z)*Math.hypot(axis.x,axis.z)),-1,1)));
  // Separate behind-player headings, off-screen landmarks and a near opaque
  // object. A hit on the target building itself is not foreground occlusion.
  const q=focal.clone().project(camera);
  const angle=round(yawError);
  const crop=Math.max(Math.abs(q.x),Math.abs(q.y));
  const reach=eye.distanceTo(p);
  const key=obstacle(meshes,eye,focal,.28);
  const footprint=p.clone().project(camera),face=eyes.clone().project(camera);
  const edges=[];
  for(const dx of [-.14,0,.14])for(const dy of [-.12,0,.12]){
    const aim=v(dx,dy,-1).unproject(camera).sub(eye).normalize().multiplyScalar(reach).add(eye);
    const hit=obstacle(meshes,eye,aim,.25);
    if (hit) edges.push(hit);
  }
  const dial=s.kind==='ruin'?groups[s.id].group.getObjectByName('星盘'):undefined;
  const feature=groups.frontier.group.getObjectByName(s.name)??groups.farRanges.group.getObjectByName(s.name);
  const shape=dial?projection(dial,camera,-Infinity,true):projection(feature,camera,p.y+.7);
  const selected=arrivalView(s.id,compact);
  if (selected) {
    near(g.headingYaw,Math.atan2(p.x-s.x,p.z-s.z)+(selected.turn??0));
  }
  const hold={};
  for(let i=0;i<12;i++) g.update(1/60);
  camera.updateMatrixWorld(true);
  hold.foot=round(p.clone().project(camera).y);
  hold.eye=round(eyes.clone().project(camera).y);
  hold.target=round(focal.clone().project(camera).y);
  hold.shift=round(camera.position.distanceTo(eye));
  return {id:s.id,kind:s.kind,name:s.name,shape,hold,selected,yaw:round(g.headingYaw),tilt:round(Math.asin(axis.y)),
    range:round(reach),feet:p.toArray().map(round),eye:eye.toArray().map(round),aim:focal.toArray().map(round),
    angle,framing:[q.x,q.y].map(round),crop:round(crop),feetY:round(footprint.y),faceY:round(face.y),
    cuts,covered,key,wall:edges.length,first:edges[0]};
}


// Walk out of each adjusted shot using the production joystick, not a
// synthetic teleport. Walls may require a lateral exit. A new chart visit
// must also preserve the player's framing when a previous shot is interrupted.
function departure(g,site,selected) {
  const savedZoom=compact?6.43:9.43,savedTilt=.178;
  let farthest=0;
  for (const [x,z] of [[0,-1],[1,0],[-1,0],[0,1],[.71,-.71],[-.71,-.71]]) {
    g.setCameraView(savedTilt,savedZoom);
    site.warp();
    assert(g.arrivalView?.departure?.chart,site.id+' did not request chart mode');
    near(g.tilt,selected.tilt);
    assert(Math.abs(g.framedZoom-selected.zoom)<1e-5);
    const start=g.getPlayerPosition().clone();
    g.setMoveInput(x,z);
    g.setSprintInput(true);
    let distance=0,largestStep=0,prior=0;
    for (let i=0;i<144;i++) {
      const zoom=g.framedZoom;
      g.update(1/60);
      const p=g.getPlayerPosition();
      distance=Math.hypot(p.x-start.x,p.z-start.z);
      farthest=Math.max(farthest,distance);
      const progress=g.arrivalView?.departure?.progress??1;
      assert(progress>=prior-1e-6 && progress-prior<.07,site.id+' discontinuous departure');
      largestStep=Math.max(largestStep,Math.abs(zoom-g.framedZoom));
      prior=progress;
      if (distance>=11.07 || (i>35 && distance<.12)) break;
    }
    g.setMoveInput(0,0);
    g.setSprintInput(false);
    if (distance<11) continue;
    assert.equal(g.arrivalView,null);
    assert(Math.abs(g.framedZoom-savedZoom)<1e-5);
    near(g.tilt,savedTilt);
    return {direction:[x,z],distance:round(distance),maxZoomStep:round(largestStep)};
  }
  throw new Error(site.id+' could not walk out of arrival, best '+round(farthest));
}

// Interrupt the longest lens with another visit, then take over from the
// actual displayed distance, including the first wheel step or touch pinch.
function manual(g,sites) {
  const tall=sites.find(s=>s.id==='west-light'),next=sites.find(s=>s.id==='glass-hill');
  const initial=compact?6.4:9.4;
  g.setCameraView(.157,initial);
  tall.warp();
  next.warp();
  assert(Math.abs(g.arrivalView.zoom-initial)<1e-5,'second warp lost saved zoom');
  near(g.arrivalView.tilt,.157);
  tall.warp();
  const before=g.framedZoom;
  const oldPitch=g.tilt;
  g.lookBy(11,8,compact);
  const pitch=g.tilt;
  assert(Math.abs(oldPitch-pitch)>.005,'camera drag had no effect');
  g.update(1/60);
  near(g.tilt,pitch);
  let expected;
  if (compact) {
    const touch=(pointerId,clientX)=>({pointerType:'touch',button:0,pointerId,clientX,clientY:70});
    g.onPointerDown(touch(1,80));
    g.onPointerDown(touch(2,280));
    g.onPointerMove(touch(2,290));
    g.onPointerEnd(touch(2,290));
    g.onPointerEnd(touch(1,80));
    expected=before*200/210;
  } else {
    globalThis.WheelEvent={DOM_DELTA_LINE:1,DOM_DELTA_PAGE:2};
    g.onWheel({deltaMode:0,deltaY:-25,preventDefault(){}});
    expected=before*Math.exp(-.05);
  }
  assert.equal(g.arrivalView,null);
  for(let i=0;i<20;i++)g.update(1/60);
  near(g.tilt,pitch);
  assert(Math.abs(g.framedZoom-expected)<1e-5,'first manual zoom snapped to default limit');
  return {input:compact?'pinch':'wheel',before,zoom:round(g.framedZoom),pitch:round(pitch)};
}

// Use one quality at a time to keep the CPU and memory budget predictable.
// Only real subjects gate framing. A scenic path's heading is a direction
// reference, not proof that its marker coincides with a building's centre.
const compact=process.argv.includes('--compact');
const motion=process.argv.includes('--motion');
const world=terrainWorld(compact);
const hero=new PlayerAdventurer(false,'rowan');
try {
  assert.equal(world.actor.usesPhoneCamera,compact,'arrival and controller camera mode');
  const sites=chart(world);
  const rows=sites.map(site=>{
    const town=district(site,compact);
    if (town) world.groups.town=town;
    let row;
    try { row=examine(world,site,hero); }
    finally {
      if (town) { delete world.groups.town; town.dispose(); }
    }
    assert([row.range,row.feetY,row.faceY,row.yaw,...row.feet].every(Number.isFinite),site.id);
    const risks=[];
    if (row.cuts.length || Math.abs(row.hold.eye)>=1 || Math.abs(row.hold.foot)>=1)
      risks.push('traveller cropped');
    if (row.covered.length) risks.push('opaque foreground');
    if (row.wall>=5) risks.push('blocked centre');
    if (row.angle>90) risks.push('facing away');
    if ((site.kind==='ruin'||site.high) && Math.max(row.crop,Math.abs(row.hold.target))>1) risks.push('landmark outside');
    if (row.shape && !row.shape.front) risks.push('feature behind lens');
    if (site.kind==='ruin' && row.shape?.inside!==row.shape?.total) risks.push('cropped dial');
    if (site.kind==='view' && row.shape && row.shape.inside<row.shape.total*.5)
      risks.push('less than half of scenic samples in frame');
    return {...row,risks};
  });
  const flagged=rows.filter(r=>r.risks.length);
  const exits=rows.filter(r=>r.selected).map(row=>{
    const site=sites.find(s=>s.id===row.id);
    return {id:site.id,...departure(world.actor,site,row.selected)};
  });
  const report={ok:flagged.length===0,compact,motion,manual:manual(world.actor,sites),count:rows.length,exits,
    cropped:rows.filter(r=>r.risks.includes('traveller cropped')).length,
    hidden:rows.filter(r=>r.covered.length).length,
    blocked:rows.filter(r=>r.wall>=5).length,
    reversed:rows.filter(r=>r.angle>90).length,
    flags:flagged.map(r=>r.id),rows:details?rows:flagged};
  console.log(JSON.stringify(report));
  if (process.argv.includes('--strict') && !report.ok) process.exitCode=1;
} finally {
  hero.dispose();
  world.dispose();
}
