// From web/ run node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/secret-sites.mjs
// No browser or server. Assemble both real grounds, obstacles and vegetation.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { PerspectiveCamera, Vector3 } from 'three';

const src=new URL('../../src/',import.meta.url);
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
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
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

const {FORAGE_SITES}=await load('graph/forageSites');
const {sampleContinentHeight,WATER_LEVEL,MacroContinentTerrain,PineAndCrystalGroves,
  BossCombatArenas,SectorWarpGates}=await load('render/macroTerrain');
const {GroundTravelController}=await load('render/GroundTravelController');
const {WORLD_ISLANDS}=await load('graph/worldContent');
const {WORLD_NPCS}=await load('rpg/rpgContent');
const {createLandmark}=await load('nodes/FrontierMonuments');
const {stationApproachView}=await load('render/stationApproach');
const {EXPEDITION_PLACES}=await load('graph/expeditionLayout');
const {ADVENTURE_CAMPS,ADVENTURE_GATES,HARBOR_MEADOW}=await load('render/adventureLocations');
const {AdventureCommons}=await load('render/AdventureCommons');
const {SanctuaryPortals}=await load('render/SanctuaryPortals');
const {ExpeditionVistas}=await load('render/ExpeditionVistas');
const {GorgeRockRims}=await load('render/GorgeRockRims');
const {SANCTUARIES}=await load('rpg/sanctuaries');
const {LODGES,crowdsLodge}=await load('render/lodgeSites');
const {FarRanges}=await load('render/FarRanges');
const {FrontierLandmarks}=await load('render/FrontierLandmarks');
const {citizenObstacles,merchants,courtiers}=await load('render/citizens');
const {springObstacles}=await load('render/springTrail');
const {TreasureWorld}=await load('render/TreasureWorld');
const {TREASURE_SITES}=await load('rpg/treasureSites');
const {FRONTIER_SITES}=await load('graph/outerRanges');
const {computeLook}=await load('render/look');
const {renderedGround}=await load('render/renderedGround');
const {WILD_HABITATS}=await load('rpg/wildHabitats');
const {FIELD_TRIALS}=await load('rpg/fieldTrials');
const {CITY_VISITS}=await load('graph/cityGuide');
const {HALL_STOPS}=await load('graph/hallStops');
const {INSTRUMENTS}=await load('graph/windReach');
const {TRAIL_ROUTES,TRAIL_MARKS}=await load('render/explorationTrails');
const {TRAIL_STOPS}=await load('render/trailStops');
const {SKY_PASSAGES,COLUMN_RADIUS}=await load('render/skyPassages');
const {ROAMING_SPOTS}=await load('render/roamingCatalog');
const {FRIEND_CLEARINGS}=await load('nodes/WanderingFriends');
const {SECRET_SITES,SECRET_POND_WATER}=await load('graph/secretSites');
const {MARKET}=await load('render/marketLayout');
const {CANAL,BRIDGES}=await load('render/townPlan');
const {CASTLE,GARDEN}=await load('render/highCastleLayout');
const {LakeLanding}=await load('render/lakeLanding'),{LakeFalls}=await load('render/lakeFalls');
const {SKY_ISLANDS,SKY_ARRIVAL,skyDeck,blockedInSkyCapital}=await load('graph/skyCapital');
const {gorgePoolSurface,MIRROR_BASIN_LOOKOUT}=await load('graph/riverGorges');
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
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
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
  const obstacles=[...stations,...landing.obstacles,...falls.obstacles,...commons.obstacles,...frontier.obstacles,...farRanges.obstacles,
    ...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,...expedition.obstacles,
    ...rocks.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
  const actor=new GroundTravelController({
    camera:new PerspectiveCamera(49,compact?844/390:16/9,.5,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround:floor,
    portalFloor:(x,z,h)=>landing.heightAt(x,z,portals.floor.standingHeight(x,z,h)),
    groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
    rockSurface:(x,z)=>Math.max(rocks.surface.heightAt(x,z),falls.surface.heightAt(x,z)),
  });
  actor.setExclusions(obstacles);
  actor.setEnabled(true);
  if(compact)actor.usePhoneCamera();
  return {actor,ground,groves,obstacles,dispose(){
    for(const obj of [actor,landing,falls,treasure,groves,...nodes,expedition,farRanges,frontier,commons,gates,arenas,rocks,portals,terrain])obj.dispose();
  }};
}


const regions=['harbor','falls','orchard','dunes','whale','shore','crown','sky'];
const kinds=['prism','beacon','trail','garden','chime','pond'];
const islandFor={prism:'jade',beacon:'relay',trail:'orchard',garden:'tree',chime:'bells',pond:'garden'};
const ids=new Set(),names=new Set(),hints=new Set();
assert.equal(SECRET_SITES.length,regions.length*kinds.length);
assert.deepEqual(Object.keys(SECRET_POND_WATER).sort(),[...regions].sort());
for(const p of SECRET_SITES){
  assert.equal(p.id,'secret-'+p.region+'-'+p.kind);
  assert.ok(regions.includes(p.region)&&kinds.includes(p.kind));
  assert.ok(Number.isFinite(p.x+p.z));
  assert.ok(p.name.trim() && p.hint.trim().length>=12 && !ids.has(p.id) && !names.has(p.name) && !hints.has(p.hint));
  ids.add(p.id);names.add(p.name);hints.add(p.hint);
  if(p.region==='sky'){
    const island=SKY_ISLANDS.find(s=>s.id===islandFor[p.kind]);
    assert.equal(island.y,p.y);
    assert.equal(skyDeck(p.x,p.z,1.2),p.y);
    assert.ok(distance(p,island)<=island.r-1.2 && distance(p,SKY_ARRIVAL)>7);
    assert.ok(!blockedInSkyCapital(p.x,p.z,1.2),p.id);
  }else assert.ok(!('y' in p),p.id);
}
const gap=Math.min(...SECRET_SITES.flatMap((s,i)=>SECRET_SITES.slice(i+1).filter(t=>(s.y===undefined)===(t.y===undefined)).map(t=>distance(s,t))));
assert.ok(gap>7);

const avoiders=[];
function avoid(rows,pad,kind) {
 for(const p of rows)if(Number.isFinite(p.x)&&Number.isFinite(p.z))avoiders.push({x:p.x,z:p.z,id:kind+':'+(p.id??p.name??'anchor'),pad:typeof pad==='function'?pad(p):pad});
}
avoid(FORAGE_SITES,6.25,'forage');
avoid(TREASURE_SITES,6.5,'treasure');
avoid(ROAMING_SPOTS,6.5,'roam');
avoid(FRIEND_CLEARINGS,7,'friend');
avoid(neighbors,8,'npc');
avoid(stations,p=>p.radius+5.75,'station');
avoid([...merchants,...courtiers],6.25,'resident');
avoid([...FIELD_TRIALS,...FIELD_TRIALS.map(p=>({x:p.endX,z:p.endZ})),...EXPEDITION_PLACES,...FRONTIER_SITES,...HALL_STOPS,...CITY_VISITS,...INSTRUMENTS],7,'visit');
avoid(WILD_HABITATS,21,'habitat');
avoid(SANCTUARIES.map(p=>({id:p.id,x:p.entryX,z:p.entryZ})),9,'sanctuary');
avoid(Object.values(ADVENTURE_CAMPS),7,'camp');
avoid(ADVENTURE_GATES,10,'gate');
avoid(LODGES,p=>p.d+5,'lodge');
avoid(TRAIL_MARKS,2,'marker');
avoid(TRAIL_STOPS,6.4,'landmark');
avoid(SKY_PASSAGES,COLUMN_RADIUS+2,'lift');
avoid([HARBOR_MEADOW],6.8,'start');
const polar=(p,r,a)=>({x:p.x+r*Math.cos(a),z:p.z+r*Math.sin(a)});
const waterAt=(x,z)=>Math.max(WATER_LEVEL,gorgePoolSurface(x,z)??-Infinity);

avoid([MIRROR_BASIN_LOOKOUT],6.6,'lookout');
function trailDistance(p) {
 let min=Infinity;
 for(const {path} of TRAIL_ROUTES){
  for(let i=1;i<path.length;i++){
    const [x,z]=path[i-1],dx=path[i][0]-x,dz=path[i][1]-z;
    const t=Math.max(0,Math.min(1,((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz||1)));
    min=Math.min(min,Math.hypot(p.x-x-dx*t,p.z-z-dz*t));
  }
 }
 return min;
}

// Surveyed dry checkpoints, seven metres from the marker. Keys are stable
// even when the journal reorders its entries. Sky walks start at island centres.
const starts={
  harbor:[[-49.5,-23],[-94.521,-6.433],[-63.5,-27.8],[-37.3,-7.8],[-32.8,82.9],[-76.079,14.733]],
  falls:[[205.567,213.979],[197.2,319.2],[196.3,100.5],[223.2,-38.8],[232.9,402.9],[207.567,-44.121]],
  orchard:[[-376.4,351.7],[-307.9,251.8],[-407.8,379.9],[-250.8,120.9],[-296.3,120.7],[-376.8,157.2]],
  dunes:[[463.579,228.667],[511.4,331.7],[439.779,126.467],[861.6,274.3],[895.2,321.2],[358.4,254.6]],
  whale:[[727.6,-551.5],[-55.7,-545.5],[-385.9,-533.9],[256.7,-335.6],[239.6,-538.7],[-147.1,-106.2]],
  shore:[[234.1,540.7],[627.3,548.3],[612,477],[-45.1,535.1],[-60.3,460.5],[220.9,561.2]],
  crown:[[800.2,157.4],[754.479,-55.933],[656.9,74.2],[668.4,-78.4],[761.1,-195.9],[773.8,-63.5]],
};

function support(world,p,report){
  const {actor,groves,obstacles}=world;
  const {x,z,id}=p,h=actor.sampleVisualGround(x,z);
  for(const o of avoiders)assert.ok(distance(p,o)>=o.pad,id+' conflicts with '+o.id);
  const trail=trailDistance(p);
  report.path=Math.min(report.path,trail);
  assert.ok(trail>1.15,id+' on route');
  assert.ok(h>waterAt(x,z)+.32 && actor.isFree(x,z,null,undefined,.92),id+' blocked');
  assert.ok(Math.abs(h-actor.outdoorFooting(x,z))<.2,id+' mismatched ground');
  assert.ok(groves.obstacleTop(x,z,.92)<h-.07,id+' inside trunk');
  for(const o of obstacles){
    const clearance=distance(p,o)-o.radius;
    assert.ok(clearance>1.3,id+' blocked by '+[o.x,o.z]);
    report.solid=Math.min(report.solid,clearance);
  }
  for(let i=0;i<12;i++){
    const q=polar(p,.49,i*Math.PI/6),foot=actor.sampleVisualGround(q.x,q.z);
    assert.ok(foot>=waterAt(q.x,q.z)+.08,id+' wet marker');
    report.rise=Math.max(report.rise,Math.abs(foot-h));
    assert.ok(Math.abs(foot-h)<.235,id+' steep footing');
  }
  return h;
}

function approach(world,p,report) {
  const {actor:a,groves}=world;
  const sky=p.region==='sky';
  let start;
  if(sky)start=SKY_ISLANDS.find(s=>s.id===islandFor[p.kind]);
  else{
    const [x,z]=starts[p.region][kinds.indexOf(p.kind)];
    start={x,z};
  }
  assert.ok(distance(start,p)>6.9,p.id+' starts inside interaction');
  const entry=sky?a.restoreSkyPosition(start.x,start.z,0):a.restoreGroundPosition(start.x,start.z,0);
  assert.ok(entry && distance(a.feet,start)<.01,p.id+' invalid start');
  const h=sky?p.y:support(world,p,report);
  function follow(target,radius) {
    const d=distance(target,a.feet);
    a.setMoveInput((target.x-a.feet.x)/d,(a.feet.z-target.z)/d);
    for(let step=0;distance(target,a.feet)>radius;step++){
      const before=distance(target,a.feet);
      a.updateMovement(1/60);
      assert.ok(!a.jumping && !a.immersion && !a.gliding && step<410,p.id+' lost support');
      assert.ok(before-distance(target,a.feet)>.001,p.id+' stopped at '+a.feet.toArray());
      report.steps++;
    }
  }
  // The garden's south-east tree stands on the straight line to the jet.
  if(sky && p.kind==='pond')follow({x:234,z:-351},.11);
  follow(p,1.85);
  a.setMoveInput(0,0);
  const feet=a.getCheckpointPosition(new Vector3());
  assert.ok(feet.distanceTo(a.feet)<.001 && Math.hypot(distance(p,feet),feet.y-h)<3.1,p.id+' invalid save or reach');
  const eye=feet.clone();eye.y+=1.58;
  const target=new Vector3(p.x,h+.58,p.z);
  const sample=new Vector3();
  for(let j=0;j<=18;j++){
    const {x,y,z}=sample.lerpVectors(eye,target,j/18);
    assert.ok(a.isFree(x,z,null,y,.08) && y>a.sampleVisualGround(x,z)+.18,p.id+' hidden marker');
    if(!sky)assert.ok(groves.obstacleTop(x,z,.08)<y-.08,p.id+' blocked by vegetation');
  }
  report.walks++;
  return h;
}

// Check the splash envelope, not just the centre point. Three elevated
// sheets have mesh-defined heights independent of the terrain water plane.
function splash(world,p,report) {
  const w=SECRET_POND_WATER[p.region];
  const heading=Math.atan2(w.z-p.z,w.x-p.x);
  const sameLevel=y=>assert.ok(Math.abs(w.y-y)<.001,p.id+' water height');
  assert.ok(distance(w,p)>1.6 && distance(w,p)<4.6,p.id+' distant water');
  for(const along of [-.7,0,.7])for(const across of [-.49,0,.49]){
    const {x,z}=polar(polar(w,along,heading),across,heading+Math.PI/2);
    if(p.region==='orchard'){
      sameLevel(MARKET.y-.043);
      assert.ok(x>MARKET.x+CANAL.west+.5 && x<MARKET.x+CANAL.east-.5);
      assert.ok(z>MARKET.z+CANAL.north+.5 && z<MARKET.z+CANAL.south-.5);
      assert.ok(BRIDGES.every(b=>Math.abs(x-MARKET.x-b.x)>b.w*.5+.2));
    }else if(p.region==='crown'){
      sameLevel(CASTLE.y+.81);
      const r=Math.hypot(x-CASTLE.x-GARDEN.x,z-CASTLE.z-GARDEN.z);
      assert.ok(r>2.1 && r<(GARDEN.r-.8)*Math.cos(Math.PI/12),p.id+' rim or column');
    }else if(p.region==='sky'){
      const island=SKY_ISLANDS.find(s=>s.id==='garden');
      const angle=.611,s=Math.sin(angle),c=Math.cos(angle);
      const forward=(x-island.x)*s+(z-island.z)*c;
      const side=(x-island.x)*c-(z-island.z)*s;
      sameLevel(island.y-1.78+.119);
      assert.ok(forward>island.r && forward<island.r+1.56 && Math.abs(side)<1.6,'dry spillway');
    }else{
      sameLevel(waterAt(x,z));
      const depth=w.y-world.ground(x,z);
      assert.ok(depth>.08 && world.actor.isFree(x,z,null,w.y+.5,.4),p.id+' dry or obstructed water');
      report.minDepth=Math.min(report.minDepth,depth);
    }
    report.water++;
  }
}

const bases=new Map();
for(const compact of [true,false]){
  const world=terrainWorld(compact);
  const report={compact,walks:0,steps:0,water:0,minDepth:Infinity,solid:Infinity,path:Infinity,rise:0,spacing:gap,delta:0};
  try{
    for(const region of regions)for(const kind of kinds){
      const p=SECRET_SITES.find(s=>s.region===region&&s.kind===kind);
      assert.ok(p,region+' '+kind);
      const h=approach(world,p,report);
      if(compact)bases.set(p.id,h);
      else{
        const delta=Math.abs(h-bases.get(p.id));
        assert.ok(delta<.32,p.id+' drift between terrain grids');
        report.delta=Math.max(report.delta,delta);
      }
      if(kind==='pond')splash(world,p,report);
    }
    assert.equal(report.walks,48);
    assert.equal(report.water,72);
    console.log('PASS',JSON.stringify(report,(_,x)=>typeof x==='number'?round(x):x));
  }finally{world.dispose();}
}
