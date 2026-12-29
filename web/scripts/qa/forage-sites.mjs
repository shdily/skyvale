// Node 24+, run with --single-threaded --v8-pool-size=1. No GPU or server.
// --terrain exercises both real terrain grids, grove maps and the walk controller.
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

const {FORAGE_SITES,FORAGE_REACH}=await load('graph/forageSites');
const {ForageWorld}=await load('render/ForageWorld');
const {sampleContinentHeight,WATER_LEVEL,MacroContinentTerrain,PineAndCrystalGroves,
  BossCombatArenas,SectorWarpGates}=await load('render/macroTerrain');
const {GroundTravelController}=await load('render/GroundTravelController');
const {WORLD_ISLANDS}=await load('graph/worldContent');
const {WORLD_NPCS,WORLD_ENEMIES}=await load('rpg/rpgContent');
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
const {TreasureWorld,TREASURE_REACH}=await load('render/TreasureWorld');
const {TREASURE_SITES}=await load('rpg/treasureSites');
const {SETTLEMENTS,FRONTIER_SITES}=await load('graph/outerRanges');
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
const stations=WORLD_ISLANDS.map(({id,kind,size,position:[x,,z]})=>({
  id,x,z,radius:kind==='terrain'?size*.85:16,
  coping:{radius:kind==='terrain'?size*.74:13.35,y:sampleContinentHeight(x,z)+1.65},
}));
const neighbors=WORLD_NPCS.map(({id,position:[x,,z]})=>({id,x,z,radius:.62}));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const reach=FORAGE_REACH;
const starters=FORAGE_SITES.filter(p=>distance(p,HARBOR_MEADOW)<=20);
const round=n=>Math.round(n*1000)/1000;

function terrainWorld(compact) {
  const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const ground=renderedGround(terrain.group);
  const portals=new SanctuaryPortals(true,compact),rocks=new GorgeRockRims(ground,compact);
  const arenas=new BossCombatArenas(true),gates=new SectorWarpGates(true);
  const commons=new AdventureCommons(ground,compact),frontier=new FrontierLandmarks(ground,compact);
  const farRanges=new FarRanges(ground,compact),expedition=new ExpeditionVistas(EXPEDITION_PLACES,ground);
  const nodes=WORLD_ISLANDS.map(def=>createLandmark({def,reduceMotion:true}));
  const barriers=[...arenas.paving,...rocks.outcrops];
  const views=WORLD_ISLANDS.map((def,i)=>stationApproachView(def,nodes[i].approachView(),barriers));
  const groves=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const floor=(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z)));
  const treasure=new TreasureWorld(floor,true);
  const obstacles=[...stations,...commons.obstacles,...frontier.obstacles,...farRanges.obstacles,
    ...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,...expedition.obstacles,
    ...rocks.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
  const actor=new GroundTravelController({
    camera:new PerspectiveCamera(49,compact?844/390:16/9,.5,1500),
    domElement:new EventTarget(),reduceMotion:true,visibleGround:floor,
    portalFloor:(x,z,h)=>portals.floor.standingHeight(x,z,h),
    groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
    rockSurface:(x,z)=>rocks.surface.heightAt(x,z),
  });
  actor.setExclusions(obstacles);
  actor.setEnabled(true);
  if(compact)actor.usePhoneCamera();
  return {actor,groves,treasure,obstacles,floor,dispose(){
    for(const obj of [actor,treasure,groves,...nodes,expedition,farRanges,frontier,commons,gates,arenas,rocks,portals,terrain])obj.dispose();
  }};
}

// Every projected patch must be a short walk off a surveyed road. The
// first four are the exception: start those walks at the actual new game pose.
const approach=[
  HARBOR_MEADOW,
  HARBOR_MEADOW,
  HARBOR_MEADOW,
  HARBOR_MEADOW,
  {x:-34.67,z:79.31},
  {x:-53.78,z:324.3},
  {x:-33.69,z:151},
  {x:192,z:107},
  {x:293.97,z:-64.93},
  {x:192,z:90},
  {x:190.92,z:159},
  {x:199.09,z:319.7},
  {x:215.75,z:361.24},
  {x:241.4,z:413.99},
  {x:-207.7,z:124},
  {x:-339.32,z:227.68},
  {x:-344.69,z:260.68},
  {x:-476.03,z:130.86},
  {x:-387.97,z:289.69},
  {x:-428.08,z:387.44},
  {x:-389.84,z:506.23},
  {x:430.62,z:109.54},
  {x:437.01,z:134},
  {x:457.13,z:206},
  {x:463.59,z:311.62},
  {x:508.63,z:325.01},
  {x:853.5,z:252.7},
  {x:890.99,z:328.97},
  {x:-318,z:-217},
  {x:252.37,z:-336.69},
  {x:669.1,z:-286.15},
  {x:-395.07,z:-352.6},
  {x:-397.66,z:-439.05},
  {x:265,z:-468},
  {x:716.84,z:-506.56},
  {x:450.9,z:-69.01},
  {x:-66.27,z:439.99},
  {x:-50.67,z:513.56},
  {x:212,z:447},
  {x:224.79,z:533.04},
  {x:611.91,z:423.4},
  {x:633.09,z:527.29},
  {x:145,z:-60},
  {x:134.63,z:-110.89},
  {x:628.46,z:70.97},
  {x:791.95,z:138.75},
  {x:915.35,z:-64.22},
  {x:905.07,z:30.71},
  {x:845.84,z:85.37},
];

const contact=[];
function avoid(rows,d) {
 for (const p of rows)if(Number.isFinite(p.x)&&Number.isFinite(p.z))contact.push({x:p.x,z:p.z,id:p.id??p.name??'anchor',pad:typeof d==='function'?d(p):d});
}
avoid(TREASURE_SITES,TREASURE_REACH);
avoid(ROAMING_SPOTS,6.25);
avoid(FRIEND_CLEARINGS,7);
avoid(neighbors,9.5);
avoid(stations,p=>p.radius+9);
avoid([...merchants,...courtiers],5);
avoid([...FIELD_TRIALS,...FIELD_TRIALS.map(p=>({x:p.endX,z:p.endZ})),...EXPEDITION_PLACES,...FRONTIER_SITES,...HALL_STOPS,...SETTLEMENTS,...CITY_VISITS,...INSTRUMENTS],6.2);
avoid(WILD_HABITATS,29);
avoid(SANCTUARIES.map(p=>({id:p.id,x:p.entryX,z:p.entryZ})),8);
avoid(Object.values(ADVENTURE_CAMPS),6);
avoid(ADVENTURE_GATES,10);
avoid(LODGES,p=>p.d+4);

avoid([...TRAIL_MARKS,...TRAIL_STOPS],1.45);
avoid([HARBOR_MEADOW],1.6);
const clamp=t=>Math.min(1,Math.max(0,t));
const project=(q,route)=>{
 let best=1e8,u=0,v=0;
 for(let i=1;i<route.length;i++){
  const [x,z]=route[i-1],[x1,z1]=route[i],dx=x1-x,dz=z1-z;
  const t=clamp(((q.x-x)*dx+(q.z-z)*dz)/((dx*dx+dz*dz)||1));
  const m=x+t*dx,n=z+t*dz,d=(q.x-m)**2+(q.z-n)**2;
  if(d<best){best=d;u=m;v=n;}
 }
 return {x:u,z:v,d:Math.sqrt(best)};
};


const ids=new Set(), regions=new Map(), plants=new Map();
let nearestPair=Infinity,minOther=Infinity,nearRoad=Infinity,farRoad=0,minAir=Infinity;
for(const [i,p] of FORAGE_SITES.entries()) {
  assert.ok(!ids.has(p.id) && p.id.startsWith('forage-'+p.region+'-'));
  ids.add(p.id);
  regions.set(p.region,1+(regions.get(p.region)??0));
  plants.set(p.itemId,1+(plants.get(p.itemId)??0));
  assert.ok(p.place && Number.isInteger(p.count) && p.count>=1 && p.count<=3);
  const start=approach[i];
  if(start!==HARBOR_MEADOW) {
    const paths=TRAIL_ROUTES.filter(r=>r.region===p.region);
    assert.ok(paths.some(r=>project(start,r.path).d<.012),p.id+' approach detached');
    nearRoad=Math.min(nearRoad,...TRAIL_ROUTES.map(r=>project(p,r.path).d));
    farRoad=Math.max(farRoad,distance(p,start));
  }
  for(const q of contact) {
    const gap=distance(p,q)-q.pad-reach;
    assert.ok(gap>.05,p.id+' conflicts with '+q.id);
    minOther=Math.min(minOther,gap);
  }
  for(const q of SKY_PASSAGES)minAir=Math.min(minAir,distance(p,q)-COLUMN_RADIUS);
  for(const q of FORAGE_SITES)if(p!==q)nearestPair=Math.min(nearestPair,distance(p,q));
  // Patrollers are moving actors, not fixed interactions. Keep plants
  // clear of their full swept discs. At the opening meadow a quest-only
  // combat prompt may extend past a disc, independently of the mesh.
  for(const e of WORLD_ENEMIES) {
    const [x,,z]=e.patrolCenter;
    const slack=Math.hypot(x-p.x,z-p.z)-e.patrolRadius;
    assert.ok(slack>reach+2.5,p.id+' patrol '+e.id);
    if(!starters.includes(p))assert.ok(slack>reach+(e.isBoss?22:14.5));
  }
}
assert.equal(ids.size,49);
assert.equal(regions.size,7);
assert.ok([...regions.values()].every(n=>n===7));
assert.equal(plants.size,6);
assert.ok([...plants.values()].every(n=>n>=5));
assert.ok(minAir>.7 && nearestPair>2*reach && nearRoad>2.94 && farRoad<5.78);
for(const id of ['mistleaf','sunberry']){
  const early=starters.filter(p=>p.itemId===id);
  assert.ok(early.length>=2 && early.reduce((n,p)=>n+p.count,0)>=5);
}
console.log('Distances',JSON.stringify({pair:round(nearestPair),interactions:round(minOther),
  fromAir:round(minAir),fromTrail:[round(nearRoad),round(farRoad)],items:Object.fromEntries(plants)}));

function walk(world,forage,p,start,report) {
  const {actor,groves,treasure,obstacles,floor}=world;
  const {x,z}=p,y=floor(x,z);
  report.minWater=Math.min(report.minWater,y-WATER_LEVEL);
  assert.ok(y>WATER_LEVEL+.6 && actor.isFree(x,z,null,undefined,.91),p.id+' ground');
  assert.ok(groves.obstacleTop(x,z,1.18)<y-.07,p.id+' trunk');
  for(const q of obstacles) {
    const gap=distance(p,q)-q.radius;
    assert.ok(gap>1.59,p.id+' contact '+[q.x,q.z]);
    report.clearance=Math.min(report.clearance,gap);
  }
  for(let j=0;j<12;j++){
    const a=j*Math.PI/6;
    const step=Math.abs(floor(x+.59*Math.cos(a),z+.59*Math.sin(a))-y);
    assert.ok(step<=.17,p.id+' steep '+step);
    report.rise=Math.max(report.rise,step);
  }
  assert.ok(actor.restoreGroundPosition(start.x,start.z,0),p.id+' trail');
  const focus=y+1.493;
  const eye=floor(start.x,start.z)+1.65;
  for(let j=0;j<=30;j++) {
    const t=j/30,u=start.x+(x-start.x)*t,v=start.z+(z-start.z)*t;
    const h=eye+(focus-eye)*t;
    assert.ok(h>floor(u,v)+.18 && actor.isFree(u,v,null,h,.065),p.id+' hidden glow');
  }
  report.sightlines++;
  const count=Math.ceil(distance(start,p)/.105);
  let received=false;
  for(let i=1;i<=count;i++) {
    assert.ok(actor.walkTo(start.x+(x-start.x)*i/count,start.z+(z-start.z)*i/count),p.id+' blocked');
    assert.ok(!actor.jumping&&!actor.saveOnBank&&actor.immersion===0);
    const feet=actor.getPlayerPosition();
    forage.update(1/60,feet,false,[]);
    const found=forage.nearby(feet);
    if(found===p){
      received=true;
      assert.ok(distance(p,feet)<=reach && !treasure.nearby(feet));
    }
    report.steps++;
  }
  assert.ok(received && forage.nearby(actor.getPlayerPosition())===p,p.id+' arrival');
  report.walks++;
}

const includeTerrain=process.argv.includes('--terrain');
for(const compact of [true,false]) {
  const world=includeTerrain?terrainWorld(compact):null;
  const floor=world?.floor??sampleContinentHeight;
  const forage=new ForageWorld(floor,compact);
  const report={compact,walks:0,sightlines:0,steps:0,minWater:Infinity,rise:0,clearance:Infinity,
    sites:0,peakTriangles:0,batches:forage.group.children.length};
  const body=forage.group.getObjectByName('forage-beds'),lights=forage.group.getObjectByName('forage-wisps');
  let disposed=0;
  for(const item of [body.geometry,body.material,lights.geometry,lights.material])
    item.addEventListener('dispose',()=>disposed++);
  try {
    assert.equal(report.batches,2);
    assert.ok(!body.visible&&!lights.visible);
    if(world) {
      const a=world.actor,spawn=HARBOR_MEADOW;
      assert.ok(a.restoreGroundPosition(spawn.x,spawn.z,spawn.yaw));
      a.frameHallEntrance(spawn.tilt,spawn.zoom,true);
      a.camera.updateMatrixWorld(true);
      const found=new Set();
      for(const p of starters) {
        const v=new Vector3(p.x,floor(p.x,p.z)+1.493,p.z).project(a.camera);
        if(Math.abs(v.x)<.94 && Math.abs(v.y)<.9 && Math.abs(v.z)<1)found.add(p.itemId);
      }
      assert.ok(found.has('mistleaf')&&found.has('sunberry'),'starter plants outside opening view');
    }
    const point=new Vector3(),g=body.geometry;
    const xy=g.attributes.position;
    for(const attribute of Object.values(g.attributes)) {
      assert.equal(attribute.count,xy.count);
      assert.ok(!attribute.array.some(v=>!Number.isFinite(v)));
    }
    for(const [i,p] of FORAGE_SITES.entries()) {
      if(world)walk(world,forage,p,approach[i],report);
      const feet={x:p.x,y:floor(p.x,p.z),z:p.z};
      const state=[];
      forage.update(.02,feet,false,state);
      assert.equal(forage.nearby(feet),p);
      assert.equal(forage.nearby({...feet,y:feet.y+1.52}),undefined);
      assert.equal(forage.nearby({...feet,x:feet.x+reach+.015}),undefined);
      assert.equal(forage.nearby({...feet,x:feet.x+reach-.015}),p);
      const version=g.index.version;
      const ripe=g.drawRange.count;
      const glow=lights.geometry.drawRange.count;
      report.peakTriangles=Math.max(report.peakTriangles,ripe/3);
      assert.ok(ripe%3===0 && glow>0);
      const envelope=()=>{
        let low=Infinity,high=-Infinity,vertices=0;
        for(let k=0;k<g.drawRange.count;k++){
          assert.ok(g.index.array[k]<xy.count);
          point.fromBufferAttribute(xy,g.index.array[k]);
          if(distance(point,p)>.81)continue;
          low=Math.min(low,point.y-feet.y);
          high=Math.max(high,point.y-feet.y);
          vertices++;
        }
        return {low,high,vertices};
      };
      const whole=envelope();
      assert.ok(whole.low<0 && whole.high>.777 && whole.vertices>120,p.id+' unseated crop');
      forage.update(.1,feet,true,state);
      assert.equal(g.index.version,version,'stationary upload');
      assert.equal(lights.material.uniforms.uMotion.value,0);
      const t=lights.material.uniforms.uTime.value;
      state.push(p.id);
      forage.update(.01,feet,true,state);
      assert.equal(lights.material.uniforms.uTime.value,t);
      assert.equal(forage.nearby(feet),undefined);
      assert.equal(lights.geometry.drawRange.count,glow-1);
      assert.ok(g.drawRange.count<ripe);
      const stubble=envelope();
      assert.ok(stubble.low<0 && stubble.high>.122 && stubble.vertices>54 && stubble.vertices<whole.vertices);
      forage.update(.01,feet,true,[]);
      assert.equal(forage.nearby(feet),p);
      assert.equal(g.drawRange.count,ripe);
      assert.equal(lights.geometry.drawRange.count,glow);
      forage.group.visible=false;
      assert.equal(forage.nearby(feet),undefined);
      forage.group.visible=true;
      report.sites++;
    }
    forage.update(.01,{x:5000,y:0,z:5000},false,[]);
    assert.ok(!body.visible&&!lights.visible);
    assert.ok(report.peakTriangles<4200);
    if(world) {
      assert.equal(report.walks,49);
      assert.equal(report.sightlines,49);
    }
    for(const k of ['minWater','rise','clearance'])report[k]=round(report[k]);
  } finally {
    forage.dispose();
    forage.dispose();
    assert.equal(disposed,4);
    assert.equal(forage.group.children.length,0);
    world?.dispose();
  }
  console.log('PASS',JSON.stringify(report));
}
