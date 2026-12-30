// Vite SSR only. The optional --root <web> runs against a read-only source
// checkout, keeping Vite's cache under the caller's own node_modules.
import assert from 'node:assert/strict';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {PerspectiveCamera, Raycaster, Vector3} from 'three';
import {createWorldServer} from './world-test-server.mjs';

export async function openWorldQA(){
  const option=process.argv.indexOf('--root');
  if(option<0)return createWorldServer();
  assert.ok(process.argv[option+1],'--root needs the web directory');
  const root=resolve(process.argv[option+1],'src');
  const {createServer}=await import('vite');
  return createServer({root,configFile:false,resolve:{alias:{'@':root}},
    cacheDir:fileURLToPath(new URL('../../node_modules/.vite/sky-qa',import.meta.url)),
    server:{middlewareMode:true,hmr:false,watch:null,ws:false},
    publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
}

export function provideCanvasStub(){
  globalThis.window=new EventTarget();
  globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})
  })};
}

// Capture the gap along the path, including a possible blank tail. These are
// viewing radii, not reach overrides for the compass or quest triggers.
function survey(routes,sights){
  const regions={};
  for(const {region,path} of routes){
    const row=regions[region]??={paths:0,length:0,longestGap:0};
    row.paths++;
    let length=0,previous=0,sample=0;
    for(let i=1;i<path.length;i++){
      const [x,z]=path[i-1],dx=path[i][0]-x,dz=path[i][1]-z;
      const d=Math.hypot(dx,dz);
      if(!d)continue;
      for(;sample<length+d;sample++){
        const t=(sample-length)/d,px=x+t*dx,pz=z+t*dz;
        if(sights.some(s=>(s.x-px)**2+(s.z-pz)**2<=s.reach**2)){
          row.longestGap=Math.max(row.longestGap,sample-previous);
          previous=sample;
        }
      }
      length+=d;
    }
    assert.ok(length>0);
    row.longestGap=Math.max(row.longestGap,length-previous);
    row.length+=length;
  }
  return regions;
}

function walkTrails(actor,routes){
  const feet=new Vector3();
  let walks=0,peakRise=0,frames=0;
  for(const [id,{path,region}] of routes.entries()){
    const tag=region+' trail '+id;
    assert.ok(actor.restoreGroundPosition(path[0][0],path[0][1],0),tag+' invalid start');
    // No teleport between segments or before the return journey.
    for(const points of [path,path.slice().reverse()]){
      for(let i=1;i<points.length;i++){
        const [x,z]=points[i-1],[tx,tz]=points[i];
        const n=Math.ceil(Math.hypot(tx-x,tz-z)/.09);
        if(!n)continue;
        actor.setMoveInput((tx-x)/(n*.09),(z-tz)/(n*.09));
        actor.getPlayerPosition(feet);
        for(let j=0;j<n;j++){
          const y=feet.y;
          actor.update(1/60);
          actor.getPlayerPosition(feet);
          peakRise=Math.max(peakRise,Math.abs(y-feet.y));
          frames++;
        }
        assert.ok(Math.hypot(feet.x-tx,feet.z-tz)<.002,
          tag+' segment '+i+' expected '+[tx,tz]+' reached '+feet.toArray());
      }
      walks++;
    }
    actor.setMoveInput(0,0);
  }
  assert.equal(walks,76);
  assert.ok(peakRise<.20,'unexpected vertical step '+peakRise);
  return {walks,frames,peakRise};
}

function testCurrent({SKY_PASSAGES,sampleSkyCurrent,COLUMN_RISE,RING_RADIUS}){
  assert.equal(SKY_PASSAGES.length,8);
  assert.equal(new Set(SKY_PASSAGES.map(p=>p.id)).size,8);
  let rings=0;
  for(const path of SKY_PASSAGES){
    assert.equal(sampleSkyCurrent({},path,.016).floor,path.y+COLUMN_RISE);
    for(const ring of path.rings){
      rings++;
      const point=(d,h=0,u=0)=>({x:ring.x+path.dx*d+path.dz*u,
        y:ring.y-1.4+h,z:ring.z+path.dz*d-path.dx*u});
      const sweep=(a,b,glide={})=>{
        sampleSkyCurrent(glide,a,.05);
        return sampleSkyCurrent(glide,b,.12);
      };
      const glide={};
      const first=sweep(point(-3),point(2),glide);
      assert.equal(first.lastRing,ring);
      assert.equal(first.speed,1.24);
      const before=first.boost;
      const repeated=sampleSkyCurrent(glide,point(-2),.15);
      assert.ok(repeated.boost<before,'ring retriggered on hover');
      assert.equal(sampleSkyCurrent(glide,point(-2),3).speed,1);
      assert.equal(sweep(point(-2,RING_RADIUS),point(2,RING_RADIUS)).speed,1);
      assert.equal(sweep(point(-2,0,RING_RADIUS),point(2,0,RING_RADIUS)).speed,1);
      assert.equal(sweep(point(-28),point(27)).speed,1,'teleport triggered a boost');
    }
  }
  assert.equal(rings,24);
}

function flyPassages(createActor,passages){
  const feet=new Vector3();
  let flights=0,hits=0,maxError=0,landings=0;
  for(const path of passages)for(const fps of [30,60,120])for(const sprint of ['off','after-first','held']){
    const actor=createActor(),tag=path.id+' '+fps+'fps '+sprint;
    try {
      assert.ok(actor.restoreGroundPosition(path.x,path.z,Math.atan2(-path.dx,-path.dz)),tag+' invalid column');
      assert.ok(actor.startGlide(32),tag+' launch blocked');
      flights++;
      let count=0,rose=false;
      for(let frame=0;frame<fps*14 && count<path.rings.length;frame++){
        actor.setSprintInput(sprint==='held'||(sprint==='after-first'&&count>0));
        actor.update(1/fps);
        const current=actor.companionFlight?.glide?.current;
        assert.ok(current,tag+' no active sky current');
        if(current.lane===path && current.floor>path.y+10)rose=true;
        if(!current.lastRing||current.lastRing===path.rings[count-1])continue;
        const expected=path.rings[count];
        assert.equal(current.lastRing,expected,tag+' missing ring '+count);
        assert.equal(current.speed,1.24,tag+' boost');
        actor.getPlayerPosition(feet);
        const error=Math.abs(feet.y+1.4-expected.y);
        assert.ok(error<3,tag+' ring height error '+error);
        maxError=Math.max(maxError,error);
        count++;hits++;
      }
      assert.ok(rose,tag+' no lift');
      assert.equal(count,path.rings.length,tag+' missed a ring');
      const {x,z,y}=actor.getPlayerPosition(feet);
      // Verify contact with the physical surface below the last gate.
      // The high cruise envelope and current floor are not landing surfaces.
      const surface=actor.touchdown(x,z,y);
      assert.ok(surface<y,tag+' no descent clearance');
      assert.ok(actor.landGlide(),tag+' refused landing');
      for(let frame=0;frame<fps*10&&actor.gliding;frame++)actor.update(1/fps);
      actor.getPlayerPosition(feet);
      assert.ok(!actor.gliding&&!actor.jumping&&Number.isFinite(feet.y),tag+' unfinished landing');
      assert.ok(Math.abs(feet.y-surface)<.001,tag+' missed surface '+[surface,feet.y]);
      assert.ok(Math.hypot(feet.x-x,feet.z-z)<.001,tag+' landing drift');
      landings++;
    } finally {actor.dispose();}
  }
  assert.equal(flights,72);
  assert.equal(hits,216);
  assert.equal(landings,72);
  return {flights,hits,maxError,landings};
}

// Follow the journal's northbound approach on foot, launching inside the
// column without releasing the stick. Check the same events the chest sees.
function checkCrownRuns(createActor,{SKY_PASSAGES,COLUMN_RADIUS}){
  const path=SKY_PASSAGES.find(p=>p.id==='crown');
  const feet=new Vector3();
  let runs=0,passes=0,peakSpeed=0,maxError=0;
  for(const hz of [10,12,15,24,30,60,120])for(const side of [-1.25,1.25])for(const sprint of ['off','after-first','held']){
    const actor=createActor(),tag='crown run '+hz+'Hz '+side+' '+sprint;
    try{
      assert.ok(actor.restoreGroundPosition(path.x+side,path.z+4,0),tag+' approach');
      actor.setMoveInput(0,1);
      actor.setSprintInput(sprint==='held');
      for(let i=0;i<hz*3 && actor.getPlayerPosition(feet).z>path.z+.1;i++)actor.update(1/hz);
      actor.getPlayerPosition(feet);
      assert.ok(actor.telemetry.speed>0 && Math.hypot(feet.x-path.x,feet.z-path.z)<COLUMN_RADIUS,tag+' run-up');
      assert.ok(actor.startGlide(24),tag+' launch');
      const crossed=[];
      for(let i=0;i<14*hz && crossed.length<path.rings.length;i++){
        actor.update(1/hz);
        assert.ok(actor.gliding && !actor.landing,tag+' interrupted');
        peakSpeed=Math.max(peakSpeed,actor.telemetry.speed);
        const event=actor.consumeSkyRingPass();
        if(!event)continue;
        assert.equal(event.pathId,path.id,tag);
        assert.equal(event.index,crossed.length,tag+' skipped ring');
        const error=Math.abs(actor.getPlayerPosition(feet).y+1.4-path.rings[event.index].y);
        assert.ok(error<3,tag+' ring height error '+error);
        maxError=Math.max(maxError,error);
        crossed.push(event.index);
        if(sprint==='after-first')actor.setSprintInput(true);
      }
      assert.deepEqual(crossed,[0,1,2],tag);
      runs++;passes+=crossed.length;
    }finally{actor.dispose();}
  }
  assert.ok(peakSpeed<=18.5+1e-7,'flight speed limit');
  return {runs,passes,peakSpeed,maxError};
}

function checkStations(nodes,stations){
  const ray=new Raycaster(),names=new Set(),materials=new Set();
  assert.equal(nodes.length,21);
  for(const [i,node] of nodes.entries()){
    const {group}=node,{id,x,z,coping}=stations[i];
    assert.equal(group.name,id);
    assert.equal(group.children.length,2,id+' draw batches');
    assert.ok(group.position.distanceTo(new Vector3(x,coping.y-1.65,z))<1e-6);
    group.updateMatrixWorld(true);
    const {position,lookAt}=node.approachView();
    ray.set(position,lookAt.clone().sub(position).normalize());
    assert.equal(ray.intersectObject(group,true)[0]?.object.userData.islandId,id,id+' pick');
    const [body,dial]=group.children;
    names.add(body.name);
    assert.notEqual(body.name,dial.name);
    for(const mesh of group.children){
      assert.equal(mesh.userData.islandId,id);
      assert.ok(mesh.isMesh&&!mesh.material.transparent&&!Array.isArray(mesh.material));
      assert.equal(mesh.geometry.groups.length,0);
      for(const key of ['pieceCoord','pieceExtent']){
        assert.equal(mesh.geometry.getAttribute(key)?.count,mesh.geometry.getAttribute('position').count);
      }
    }
    const angle=dial.rotation.z;
    node.update(.13);
    assert.notEqual(dial.rotation.z,angle);
    node.setReduceMotion(true);
    const stopped=dial.rotation.z;
    node.update(.13);
    assert.equal(dial.rotation.z,stopped);
    for(const mastered of [true,false])for(const theme of ['dark','light']){
      node.setCompleted(mastered);
      node.applyTheme(theme);
      assert.equal(node.mastered,mastered);
      assert.equal(body.material,dial.material);
      materials.add(body.material);
    }
  }
  assert.equal(names.size,21);
  assert.equal(materials.size,4);
}

async function main(){
  const vite=await openWorldQA();
  const load=path=>vite.ssrLoadModule('/world/'+path+'.ts');
  try {
    const {GroundTravelController}=await load('render/GroundTravelController');
    const {WORLD_ISLANDS}=await load('graph/worldContent');
    const {createLandmark}=await load('nodes/FrontierMonuments');
    const {stationApproachView}=await load('render/stationApproach');
    const {EXPEDITION_PLACES}=await load('graph/expeditionLayout');
    const {ADVENTURE_CAMPS,ADVENTURE_GATES,HARBOR_MEADOW}=await load('render/adventureLocations');
    const {AdventureCommons}=await load('render/AdventureCommons');
    const {SanctuaryPortals}=await load('render/SanctuaryPortals');
    const {ExpeditionVistas}=await load('render/ExpeditionVistas');
    const {GorgeRockRims}=await load('render/GorgeRockRims');
    const {SANCTUARIES}=await load('rpg/sanctuaries');
    const {crowdsLodge}=await load('render/lodgeSites');
    const {FarRanges}=await load('render/FarRanges');
    const {FrontierLandmarks}=await load('render/FrontierLandmarks');
    const {citizenObstacles}=await load('render/citizens');
    const {springObstacles}=await load('render/springTrail');
    const {TreasureWorld}=await load('render/TreasureWorld');
    const {SETTLEMENTS,FRONTIER_SITES}=await load('graph/outerRanges');
    const {MacroContinentTerrain,PineAndCrystalGroves,BossCombatArenas,SectorWarpGates,sampleContinentHeight}=await load('render/macroTerrain');
    const {computeLook}=await load('render/look');
    const {renderedGround}=await load('render/renderedGround');
    const {WORLD_NPCS,WORLD_ENEMIES}=await load('rpg/rpgContent');
    const {WILD_HABITATS}=await load('rpg/wildHabitats');
    const {FIELD_TRIALS}=await load('rpg/fieldTrials');
    const {RIDGE_HIKE}=await load('rpg/ridgeHike');
    const {CITY_VISITS}=await load('graph/cityGuide');
    const {HALL_STOPS}=await load('graph/hallStops');
    const {PLATFORMS}=await load('graph/windReach');
    const {TRAIL_ROUTES,TRAIL_MARKS,expeditionTrailX}=await load('render/explorationTrails');
    const sky=await load('render/skyPassages');
    provideCanvasStub();
    testCurrent(sky);
    assert.equal(TRAIL_ROUTES.length,38);
    assert.equal(TRAIL_MARKS.length,100);
    for(const [i,id] of [3,8,16].entries())for(const [x,z] of TRAIL_ROUTES[id].path){
      assert.ok(Math.abs(expeditionTrailX(EXPEDITION_PLACES[i],z)-x)<1e-6,'expedition '+i+' drift');
    }
    const stations=WORLD_ISLANDS.map(({id,kind,size,position:[x,,z]})=>({id,x,z,
      radius:kind==='terrain'?size*.85:16,
      coping:{radius:kind==='terrain'?size*.74:13.35,y:sampleContinentHeight(x,z)+1.65}}));
    const neighbors=WORLD_NPCS.map(({position:[x,,z]})=>({x,z,radius:.62}));
    const sights=[
      ...[...WILD_HABITATS,...FIELD_TRIALS,...RIDGE_HIKE].map(({x,z})=>({x,z,reach:5})),
      ...[...CITY_VISITS,...FRONTIER_SITES,...EXPEDITION_PLACES,...ADVENTURE_GATES,
        ...Object.values(ADVENTURE_CAMPS),HARBOR_MEADOW,...HALL_STOPS,
        ...SETTLEMENTS.map(s=>s.landing),...Object.values(PLATFORMS),...neighbors,
        ...WORLD_ENEMIES.map(({patrolCenter:[x,,z]})=>({x,z})),
        ...SANCTUARIES.map(s=>({x:s.entryX,z:s.entryZ}))].map(({x,z})=>({x,z,reach:8})),
      ...stations.map(({x,z,radius})=>({x,z,reach:radius+9})),
    ];
    const surveyBefore=survey(TRAIL_ROUTES,sights);
    const after=survey(TRAIL_ROUTES,[...sights,...TRAIL_MARKS.map(m=>({...m,reach:6}))]);
    const rows=Object.values(after);
    assert.equal(rows.length,7);
    assert.ok(rows.reduce((n,r)=>n+r.length,0)>7700);
    for(const [name,row] of Object.entries(after)){
      assert.ok(row.longestGap<=50,name+' blank path '+row.longestGap);
      console.log(name,{...row,before:surveyBefore[name].longestGap});
    }

    for(const compact of [false,true]){
      const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
      const ground=renderedGround(terrain.group);
      const portals=new SanctuaryPortals(true,compact),rocks=new GorgeRockRims(ground,compact);
      const arenas=new BossCombatArenas(true),gates=new SectorWarpGates(true);
      const commons=new AdventureCommons(ground,compact),frontier=new FrontierLandmarks(ground,compact);
      const farRanges=new FarRanges(ground,compact),expedition=new ExpeditionVistas(EXPEDITION_PLACES,ground);
      const nodes=WORLD_ISLANDS.map(def=>createLandmark({def,reduceMotion:false}));
      const barriers=[...arenas.paving,...rocks.outcrops];
      const views=WORLD_ISLANDS.map((def,i)=>stationApproachView(def,nodes[i].approachView(),barriers));
      const groves=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
      const treasure=new TreasureWorld((x,z)=>commons.lane.heightAt(x,z,
        arenas.standingHeight(x,z,ground(x,z))),true);
      // Match WorldPage's collision layers, including the canopy and arena surfaces.
      const obstacles=[...stations,...commons.obstacles,...frontier.obstacles,...farRanges.obstacles,
        ...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,...expedition.obstacles,...rocks.obstacles,
        ...portals.obstacles,...arenas.obstacles,...gates.obstacles];
      function createActor(){
        const actor=new GroundTravelController({
          camera:new PerspectiveCamera(49,compact?844/390:16/9,.1,1500),
          domElement:new EventTarget(),reduceMotion:true,
          portalFloor:(x,z,h)=>portals.floor.standingHeight(x,z,h),
          visibleGround:(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z))),
          groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
          trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
          rockSurface:(x,z)=>rocks.surface.heightAt(x,z),
        });
        actor.setExclusions(obstacles);
        if(compact)actor.usePhoneCamera();
        return actor;
      }
      const walker=createActor();
      try {
        assert.equal(springObstacles.length,22,'festival lamps');
        assert.equal(treasure.obstacles.length,42,'treasure sites');
        assert.ok(obstacles.length>=541,'missing collision layer');
        checkStations(nodes,stations);
        const air=flyPassages(createActor,sky.SKY_PASSAGES);
        const crownRuns=checkCrownRuns(createActor,sky);
        const walking=walkTrails(walker,TRAIL_ROUTES);
        console.log({compact,obstacles:obstacles.length,stations:nodes.length,...walking,...air,crownRuns});
      } finally {
        for(const part of [walker,treasure,groves,...nodes,expedition,farRanges,frontier,commons,gates,arenas,rocks,portals,terrain]){
          part.dispose();
        }
      }
    }
  } finally {await vite.close();}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
