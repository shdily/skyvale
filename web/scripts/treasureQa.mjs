import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import { registerHooks,stripTypeScriptTypes } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Line3,Matrix4,PerspectiveCamera,Raycaster,Vector3 } from 'three';
import ts from 'typescript';

// Node 24+. The real TS sources execute in memory. The main terrain grid
// is sparse: query only the exact float32 vertices used by each probe.
const src = new URL('../src/',import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if (id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if (id.startsWith('.') || id.startsWith('file:')) {
      const base = new URL(id,context.parentURL ?? src);
      for(const suffix of ['.ts','.tsx','/index.ts']) {
        const url=new URL(base.href+suffix);
        if (existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,context);
  },
  load(url,context,next) {
    if (url.endsWith('.css')) return {shortCircuit:true,format:'module',source:'export {}'};
    if (url.endsWith('.json')) {
      if (url.endsWith('/travellers.bind.json')) {
        return {shortCircuit:true,format:'module',source:'export const palettes='+JSON.stringify(JSON.parse(readFileSync(new URL(url),'utf8')).palettes)};
      }
      return next(url,{...context,importAttributes:{type:'json'}});
    }
    if (!/\.tsx?$/.test(url)) return next(url,context);
    let source=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    if (url.endsWith('/macroTerrain.ts')) source+='\nexport {visualContinentHeight};';
    source=url.endsWith('.tsx') ? ts.transpileModule(source,{compilerOptions:{
      module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,
    }}).outputText : stripTypeScriptTypes(source,{mode:'transform'});
    return {shortCircuit:true,format:'module',source};
  },
});
const load=path=>import(new URL('world/'+path,src).href);
const t=await load('rpg/treasure');
const {TreasureWorld}=await load('render/TreasureWorld');
const {TreasurePages}=await load('ui/TreasureJournal');
const {SKY_PASSAGES}=await load('render/skyPassages');
const {TREASURE_SITES:sites,TREASURE_REGION_IDS:regions,readTreasure,applyTreasure}=t;
const {isItemId}=await load('state/items');

function proveRules(){
  assert.equal(sites.length,42);
  assert.equal(new Set(sites.map(s=>s.id)).size,42);
  assert.equal(regions.length,7);
  assert.equal(SKY_PASSAGES.length,8);
  assert.equal(SKY_PASSAGES.reduce((n,l)=>n+l.rings.length,0),24);
  assert.deepEqual(readTreasure({sites:{'chart-harbor':'true',unlisted:true},flights:{shore:1},regions:['harbor']}),readTreasure());
  let progress=readTreasure(),paid=0,denied=0,cores=0,xp=0,items=0;
  function reject(action) {
    const before=JSON.stringify(progress), result=applyTreasure(progress,action);
    assert.equal(result.ok,false,JSON.stringify(action));
    assert.deepEqual(result.reward,{cores:0,xp:0});
    assert.equal(JSON.stringify(result.progress),before);
    assert.equal(JSON.stringify(progress),before);
    denied++;
  }
  function claim(action) {
    const before=JSON.stringify(progress), result=applyTreasure(progress,action);
    assert.ok(result.ok,JSON.stringify(action));
    assert.equal(JSON.stringify(progress),before);
    assert.ok(result.reward.xp>0 && result.reward.cores>0);
    if(result.reward.item) {assert.ok(isItemId(result.reward.item));items++;}
    paid++;
    cores+=result.reward.cores; xp+=result.reward.xp;
    progress=readTreasure(JSON.parse(JSON.stringify(result.progress)));
    assert.deepEqual(progress,result.progress);
    reject(action);
  }
  reject({kind:'site',id:'__proto__'});
  reject({kind:'region',region:'not-listed'});
  reject({kind:'flight',passes:[]});
  let serial=0,solutions=0;
  for(const region of regions){
    const route=t.treasureStatus(progress,region);
    assert.equal(route.sites.filter(s=>s.fragment).length,3);
    const vault=route.sites.find(s=>s.kind==='grand');
    reject({kind:'site',id:vault.id});
    reject({kind:'region',region});
    for(const site of route.sites) {
      const action={kind:'site',id:site.id};
      if(site.kind==='rune') {
        for(const moves of [undefined,[],[0,0],[8,42],['2'],[4.5],[-1],new Array(2)])reject({...action,moves});
        action.moves=[];
        for(let k=0;k<10 && t.treasureBoard(region,action.moves)!==t.TREASURE_LIT;k++) {
          reject({...action,moves:[...action.moves]});
          const move=t.treasureHint(region,action.moves);
          assert.ok(move>=0 && move<9);
          action.moves.push(move);
        }
        assert.equal(t.treasureBoard(region,action.moves),t.TREASURE_LIT);
        solutions++;
      }
      if(site.kind==='fine')reject({kind:'site',id:vault.id});
      claim(action);
    }
    assert.equal(t.treasureStatus(progress,region).fragments,3);
    reject({kind:'region',region});
    for(const path of route.flights) {
      const passes=path.rings.map((_,index)=>({serial:++serial,flight:4,pathId:path.id,index,total:path.rings.length}));
      reject({kind:'flight',passes:passes.slice(1)});
      reject({kind:'flight',passes:passes.slice().reverse()});
      for(const attr of [{flight:2},{index:0},{serial:passes[0].serial},{pathId:'x'},{total:0}]){
        const altered=structuredClone(passes);Object.assign(altered[1],attr);reject({kind:'flight',passes:altered});
      }
      claim({kind:'flight',passes});
    }
    assert.ok(t.treasureStatus(progress,region).complete);
    claim({kind:'region',region});
  }
  assert.equal(paid,57);
  assert.equal(solutions,7);
  assert.equal(Object.keys(progress.regions).length,7);
  console.log('Progress', {paid,denied,solutions,cores,xp,items});
  return progress;
}
const full=proveRules();

function proveUI(){
  let buttons=0;
  const render=(site,progress)=>renderToStaticMarkup(createElement(TreasurePages,{site,progress,onClose(){},onAction:action=>applyTreasure(progress,action)}));
  for(const site of sites) {
    const empty=render(site,readTreasure()),restored=render(site,full);
    assert.ok(restored.includes(site.name));
    assert.ok(restored.includes('纪念礼已领取'));
    assert.ok(!restored.includes('class="treasure-claim"'));
    if (site.kind==='grand'){
      assert.ok(!empty.includes('<strong>'+site.name+'</strong>'),site.id);
      assert.ok(!empty.includes(site.hint));
      assert.ok(empty.includes('失落的藏宝图'));
    } else if (site.kind==='rune'){
      assert.equal((empty.match(/第\d行第\d列/g)||[]).length,9);
      assert.ok(empty.includes('提示一步'));
    } else {
      assert.ok(empty.includes(site.name));
      assert.ok(empty.includes(site.kind==='vista'?'留下风景印记':site.fragment?'开箱取图':'打开宝箱'),site.id);
    }
    const ready=structuredClone(full);
    delete ready.regions[site.region];
    assert.ok(render(site,ready).includes('领取纪念礼'));
    buttons+=(empty.match(/<button/g)||[]).length;
  }
  console.log('Rendered journal states',{pages:sites.length*3,buttons});
}
proveUI();

globalThis.window=new EventTarget();
globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
  getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}}),
})};
const {GroundTravelController}=await load('render/GroundTravelController');
const {WORLD_ISLANDS}=await load('graph/worldContent');
const {createLandmark}=await load('nodes/FrontierMonuments');
const {stationApproachView}=await load('render/stationApproach');
const {EXPEDITION_PLACES}=await load('graph/expeditionLayout');
const {HARBOR_MEADOW}=await load('render/adventureLocations');
const {AdventureCommons}=await load('render/AdventureCommons');
const {SanctuaryPortals}=await load('render/SanctuaryPortals');
const {ExpeditionVistas}=await load('render/ExpeditionVistas');
const {GorgeRockRims}=await load('render/GorgeRockRims');
const {SANCTUARIES}=await load('rpg/sanctuaries');
const {crowdsLodge}=await load('render/lodgeSites');
const {FarRanges}=await load('render/FarRanges');
const {FrontierLandmarks}=await load('render/FrontierLandmarks');
const {citizenObstacles,citizenAt,merchants,courtiers}=await load('render/citizens');
const {PineAndCrystalGroves,BossCombatArenas,SectorWarpGates,sampleContinentHeight,
  visualContinentHeight,continentAxes,WATER_LEVEL}=await load('render/macroTerrain');
const {WORLD_NPCS,WORLD_ENEMIES}=await load('rpg/rpgContent');
const {gridSampler,onHarborDeck}=await load('render/terrainSampler');
const {TRAIL_ROUTES}=await load('render/explorationTrails');
const {WILD_HABITATS}=await load('rpg/wildHabitats');
const {FIELD_TRIALS}=await load('rpg/fieldTrials');
const {ROAMING_SPOTS}=await load('render/roamingCatalog');
const {ADVENTURE_GATES}=await load('render/adventureLocations');
const {springObstacles}=await load('render/springTrail');
const {windInstrument}=await load('graph/windReach');
const {deskAt}=await load('render/lodgeSites');
const {hallAt}=await load('graph/hallStops');
const {StreetCrowd}=await load('render/streetCrowd');
const {default:questPath}=await load('rpg/mainQuestPath.json');

// Match the release radius of a retained prompt, including the 29 m trail
// hint before a spirit has joined. A roaming animal may drift past its anchor.
const treasureReach=3.8;
const questEnemies=new Set(questPath.filter(q=>q.target?.type==='enemy').map(q=>q.target.id));
const prompts=[
  ...WORLD_ISLANDS.map(({chapterId:id,position:[x,,z],kind,size})=>({x,z,id,r:(kind==='terrain'?size*.85:16)+9})),
  ...WORLD_NPCS.map(({position:[x,,z],id})=>({x,z,id,r:9.5})),
  ...SANCTUARIES.map(({entryX:x,entryZ:z,id})=>({x,z,id,r:8.5})),
  ...SANCTUARIES.filter(s=>s.hiddenTrigger).map(({hiddenTrigger:p,id})=>({x:p.x,z:p.z,id,r:p.radius})),
  ...FIELD_TRIALS.map(p=>({...p,r:6})),
  ...WILD_HABITATS.map(p=>({...p,r:29})),
  ...ADVENTURE_GATES.map((p,i)=>({...p,id:'gate-'+i,r:10})),
  ...ROAMING_SPOTS.map(p=>({...p,r:3.55+1.6})),
  ...WORLD_ENEMIES.filter(e=>questEnemies.has(e.id)).map(({id,isBoss,patrolCenter:[x,,z],patrolRadius})=>
    ({id,x,z,r:patrolRadius+(isBoss?16:8.5)+6})),
];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function checkPrompts(){
  const crowds=[new StreetCrowd(merchants),new StreetCrowd(courtiers)];
  const people=crowds.flatMap(c=>c.people);
  const line=new Line3(),point=new Vector3(),near=new Vector3();
  let minimum=Infinity,pairs=0;
  function test(site,id,d,r) {
    const gap=d-r-treasureReach;
    assert.ok(gap>0,site.id+' and '+id+' overlap by '+(-gap).toFixed(3)+' m');
    minimum=Math.min(minimum,gap);
    pairs++;
  }
  for (const [i,site] of sites.entries()){
    for(const marker of prompts)test(site,marker.id,distance(site,marker),marker.r);
    for(const other of sites.slice(i+1))test(site,other.id,distance(site,other),treasureReach);
    // Cover entire moving patrol segments, including their return journeys.
    for(const {person,route} of people) {
      point.set(site.x,0,site.z);
      let d=distance(site,person);
      for (let j=1;j<route.length;j++){
        const a=route[j-1],b=route[j];
        line.start.set(a.x,0,a.z);line.end.set(b.x,0,b.z);
        d=Math.min(d,line.closestPointToPoint(point,true,near).distanceTo(point));
      }
      test(site,person.id,d,3.65);
    }
  }
  for(const crowd of crowds)crowd.dispose();
  const first=sites.find(s=>s.id==='chart-harbor'),well=prompts.find(p=>p.id==='1.2');
  console.log('Interaction clearances',{pairs,people:people.length,minimum:+minimum.toFixed(3),
    firstChestToWell:+(distance(first,well)-well.r-treasureReach).toFixed(3)});
}

// Crown centres and extents are in the same instance space as crowns.ts.
// The full circumscribed sphere covers all orientations of a leaf card,
// conservatively ignoring the shader's near-camera thinning and alpha cut.
function indexLeaves(groves) {
  const m=new Matrix4(), trees=[];
  groves.group.updateMatrixWorld(true);
  groves.group.traverse(obj=>{
    if (!obj.isInstancedMesh || !obj.geometry.attributes.dabSize)return;
    const {position,dabSize}=obj.geometry.attributes;
    for(let i=0;i<obj.count;i++){
      obj.getMatrixAt(i,m);m.premultiply(obj.matrixWorld);
      const scale=new Vector3().setFromMatrixScale(m);
      trees.push({x:m.elements[12],z:m.elements[14],m:m.clone(),scale,position,dabSize});
    }
  });
  assert.ok(trees.length>0,'missing leaf geometry');
  return trees;
}
function cardsNear(origin,trees) {
  const cards=[],v=new Vector3();
  for(const {x,z,m,scale,position,dabSize} of trees){
    if(Math.abs(x-origin.x)>23||Math.abs(z-origin.z)>23)continue;
    for(let i=0;i<position.count;i+=4){
      v.fromBufferAttribute(position,i).applyMatrix4(m);
      const r=Math.hypot(dabSize.getX(i)*scale.x,dabSize.getY(i)*scale.y);
      if(Math.abs(v.x-origin.x)>7.5+r||Math.abs(v.z-origin.z)>7.5+r||Math.abs(v.y-origin.y)>5.5+r)continue;
      cards.push({p:v.clone(),r2:r*r});
    }
  }
  return cards;
}

function checkApproaches({world,groves,actor},compact){
  const trees=indexLeaves(groves);
  const feet=new Vector3(),eye=new Vector3(),boom=new Vector3(),hit=new Vector3();
  const line=new Line3();
  let minEye=16,minFollow=16,tested=0,angles=0,dunes;
  for(const [i,site] of sites.entries()) {
    const frame=world.group.getObjectByName(site.id),origin=frame.position;
    const focus=origin.clone().add(new Vector3(0,.98,0)),cards=cardsNear(origin,trees);
    const clear=from=>{
      line.set(from,focus);
      return !cards.some(({p,r2})=>line.closestPointToPoint(p,true,hit).distanceToSquared(p)<r2);
    };
    assert.equal(groves.obstacleTop(site.x,site.z,world.obstacles[i].radius),-Infinity,site.id+' intersects tree or rock');
    let eyes=0,views=0;
    for(let j=0;j<32;j++){
      const a=j*Math.PI/16,dx=Math.sin(a),dz=Math.cos(a);
      const at=d=>({x:site.x+dx*d,y:origin.y,z:site.z+dz*d});
      assert.equal(world.nearby(at(treasureReach-.001)),site);
      assert.equal(world.nearby(at(treasureReach+.001)),null);
      for(const radius of [1.45,2.55,3.3,3.799]) {
        const {x,z}=at(radius);
        if (!actor.tryPlace(x,z,null,feet)||world.nearby(feet)!==site)continue;
        tested++;
        assert.ok(!(citizenAt(x,z)||deskAt(x,z)||hallAt(x,z)||windInstrument(x,z)),site.id+' competing prompt');
        if(radius!==2.55 || j%2!==0)continue;
        angles++;
        eye.set(x,feet.y+1.61,z);
        boom.set(x+dx*4.35,eye.y+.93,z+dz*4.35);
        if(clear(eye))eyes++;
        if(clear(boom))views++;
      }
    }
    assert.ok(eyes>=8&&views>=8,site.id+' obstructed angles, clear eye '+eyes+' / follow '+views);
    if(site.id==='glyph-dunes'){
      assert.ok(eyes>=14&&views>=10,'dune tablet under canopy');
      dunes={eyes,views};
    }
    minEye=Math.min(minEye,eyes);minFollow=Math.min(minFollow,views);
  }
  assert.ok(dunes);
  assert.equal(world.nearby({x:-70.6,y:actor.sampleVisualGround(-70.6,-25.94),z:-25.94}),null,'old shared well prompt');
  console.log('Treasure views',{compact,trees:trees.length,tested,angles,minEye,minFollow,dunes});
}
checkPrompts();

function sparseGrid(compact) {
  const {xs,zs}=continentAxes(compact), stride=xs.length, heights=new Map();
  const mesh=gridSampler(stride-1,zs.length-1,{
    getX:i=>Math.fround(xs[i%stride]),getZ:i=>Math.fround(zs[Math.floor(i/stride)]),
    getY:i=>{
      if(!heights.has(i))heights.set(i,Math.fround(visualContinentHeight(xs[i%stride],zs[Math.floor(i/stride)])));
      return heights.get(i);
    },
  },sampleContinentHeight);
  return (x,z)=>onHarborDeck(x,z) ? WATER_LEVEL+1.68 : mesh(x,z);
}
function makeScene(compact) {
  const ground=sparseGrid(compact);
  const portals=new SanctuaryPortals(true,compact), rocks=new GorgeRockRims(ground,compact);
  const arenas=new BossCombatArenas(true), gates=new SectorWarpGates(true);
  const commons=new AdventureCommons(ground,compact), frontier=new FrontierLandmarks(ground,compact);
  const far=new FarRanges(ground,compact), vistas=new ExpeditionVistas(EXPEDITION_PLACES,ground);
  const nodes=WORLD_ISLANDS.map(def=>createLandmark({def,reduceMotion:false}));
  const barriers=[...arenas.paving,...rocks.outcrops];
  const views=nodes.map((node,i)=>stationApproachView(WORLD_ISLANDS[i],node.approachView(),barriers));
  const groves=new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
  const stations=WORLD_ISLANDS.map(({kind,size,position:[x,,z]})=>({x,z,
    radius:kind==='terrain'?size*.85:16,
    coping:{radius:kind==='terrain'?size*.74:13.35,y:sampleContinentHeight(x,z)+1.65},
  }));
  const obstacles=[...stations,...commons.obstacles,...frontier.obstacles,...far.obstacles,
    ...citizenObstacles,...springObstacles,...WORLD_NPCS.map(({position:[x,,z]})=>({x,z,radius:.62})),
    ...vistas.obstacles,...rocks.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
  const camera=new PerspectiveCamera(49,compact?844/390:16/9,.1,1500);
  const actor=new GroundTravelController({
    camera, domElement:new EventTarget(), reduceMotion:true,
    portalFloor:(x,z,h)=>portals.floor.standingHeight(x,z,h),
    visibleGround:(x,z)=>commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z))),
    groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
    rockSurface:(x,z)=>rocks.surface.heightAt(x,z),
  });
  if(compact) actor.usePhoneCamera();
  const world=new TreasureWorld((x,z)=>actor.sampleVisualGround(x,z));
  actor.setExclusions([...obstacles,...world.obstacles]);
  world.sync(readTreasure());
  return {actor,world,camera,groves,obstacles,
    dispose(){for(const obj of [world,actor,groves,...nodes,vistas,far,frontier,commons,gates,arenas,rocks,portals])obj.dispose();}};
}
function minimumTrailClearance(obstacle){
  let best=Infinity;
  for (const {path} of TRAIL_ROUTES)for(let i=1;i<path.length;i++){
    const [x,z]=path[i-1],dx=path[i][0]-x,dz=path[i][1]-z;
    const t=Math.min(1,Math.max(0,((obstacle.x-x)*dx+(obstacle.z-z)*dz)/(dx*dx+dz*dz||1)));
    best=Math.min(best,Math.hypot(x+t*dx-obstacle.x,z+t*dz-obstacle.z)-obstacle.radius);
  }
  return best;
}
function checkSites({actor,world,camera,groves,obstacles},compact){
  const feet=new Vector3(),ray=new Raycaster();
  let reachable=0,angles=0,minClearance=Infinity,bottom=Infinity,checks=0;
  world.group.updateMatrixWorld(true);
  for(const [i,site] of sites.entries()){
    const frame=world.group.getObjectByName(site.id),solid=world.obstacles[i];
    const clearance=minimumTrailClearance(solid);
    assert.ok(clearance>.8,site.id+' blocks path '+clearance);
    minClearance=Math.min(minClearance,clearance);
    const footprint=frame.children[0].geometry.getAttribute('position');
    let hasToe=false;
    for(let k=0;k<footprint.count;k++) {
      if(footprint.getY(k)>-.5)continue;
      feet.fromBufferAttribute(footprint,k).applyMatrix4(frame.matrixWorld);
      const depth=actor.sampleVisualGround(feet.x,feet.z)-feet.y;
      assert.ok(depth>0,site.id+' floating plinth '+depth);
      bottom=Math.min(bottom,depth);hasToe=true;checks++;
    }
    assert.ok(hasToe);
    const {x,z}=site;
    let n=0;
    for(let j=0;j<24;j++) {
      const a=j*Math.PI/12;
      if(!actor.tryPlace(x+2.4*Math.sin(a),z+2.4*Math.cos(a),null,feet))continue;
      if(world.nearby(feet)===site)n++;
      assert.equal(world.nearby({x:feet.x,z:feet.z,y:feet.y+6}),null,site.id+' cross-floor reach');
    }
    assert.ok(n>=12,site.id+' only '+n+' approaches');
    angles+=n;reachable++;
  }
  const p=HARBOR_MEADOW;
  assert.ok(actor.restoreGroundPosition(p.x,p.z,p.yaw));
  actor.frameHallEntrance(p.tilt,p.zoom,true);
  camera.updateMatrixWorld(true);
  world.update(0,camera.position,null);
  const chest=world.group.getObjectByName('chart-harbor'),target=chest.position.clone();
  target.y+=.75;
  const projection=target.clone().project(camera);
  assert.ok(Math.abs(projection.x)<1 && Math.abs(projection.y)<1 && Math.abs(projection.z)<1);
  assert.equal(groves.canopyInView(camera.position,target,.15),false);
  ray.set(camera.position,target.clone().sub(camera.position).normalize());
  assert.equal(ray.intersectObject(chest,true)[0]?.object.userData.treasureId,'chart-harbor');
  const lid=chest.getObjectByName('hinged-lid');
  assert.equal(lid.rotation.x,0);
  const paid=applyTreasure(readTreasure(),{kind:'site',id:chest.name});
  world.sync(paid.progress);
  world.update(.25,camera.position,null);
  assert.ok(lid.rotation.x<0 && lid.rotation.x>-1.86);
  world.update(.5,camera.position,null);
  assert.equal(lid.rotation.x,-1.86);
  world.sync(full);
  assert.equal(world.group.getObjectByName('treasure-glints').visible,false);
  assert.equal(lid.material.emissiveIntensity,.16);
  for(const item of world.displays) assert.equal(item.opening,undefined);
  world.sync(readTreasure());
  assert.equal(Math.abs(lid.rotation.x),0);
  assert.equal(world.group.getObjectByName('treasure-glints').visible,true);
  world.group.visible=false;
  assert.equal(world.nearby(chest.position),null);
  world.group.visible=true;
  console.log('Outdoor contacts',{compact,obstacles:obstacles.length,reachable,angles,checks,
    minClearance:+minClearance.toFixed(3),minBuriedDepth:+bottom.toFixed(3),
    firstChestProjection:projection.toArray().map(n=>+n.toFixed(3))});
}

function checkFlights({world,actor},compact) {
  const signal=typeof actor.consumeSkyRingPass==='function';
  let serial=0,flight=0,total=0,rewards=0;
  let progress=readTreasure();
  const feet=new Vector3();
  // In the isolated pre-integration snapshot, derive the event from the
  // existing swept-ring state. Integrated clients take the controller event.
  for(const path of SKY_PASSAGES) {
    assert.ok(actor.restoreGroundPosition(path.x,path.z,Math.atan2(-path.dx,-path.dz)),path.id+' column blocked');
    assert.ok(actor.startGlide(32),path.id+' launch');
    flight++;
    let index=0,held=null;
    for(let frame=0;frame<1200 && index<path.rings.length;frame++) {
      actor.update(1/60);
      const ring=actor.companionFlight?.glide?.current?.lastRing;
      const crossed=ring && ring===path.rings[index];
      if(crossed)held={pathId:path.id,flight,index,serial:++serial,total:path.rings.length};
      const pass=signal ? actor.consumeSkyRingPass() ?? actor.skyRingPass : held;
      actor.getPlayerPosition(feet);
      const notice=world.update(1/60,feet,pass);
      if(!crossed) {assert.equal(notice,null,path.id+' hover');continue;}
      index++;total++;
      assert.ok(notice,path.id+' missing notice');
      assert.equal(world.update(1/60,feet,pass),null,'repeated pass');
      if(index===1) {
        world.update(0,feet,null);
        world.update(1/60,feet,undefined);
        world.group.visible=false;world.update(.1,feet,null);world.group.visible=true;
      }
      if(index===path.rings.length){
        assert.equal(notice.action?.kind,'flight',path.id+' missed last ring');
        const result=applyTreasure(progress,notice.action);
        assert.ok(result.ok);
        progress=result.progress;
        world.sync(progress);
        rewards++;
      } else assert.equal(notice.action,undefined);
    }
    assert.equal(index,path.rings.length,path.id);
    actor.landGlide();
    for(let frame=0;frame<600 && actor.gliding;frame++)actor.update(1/60);
    assert.equal(actor.gliding,false);
    world.update(1/60,feet,null);
    for (let frame=0;frame<300 && actor.stamina<1;frame++) actor.update(1/60);
    assert.equal(actor.stamina,1,'stamina should refill while resting');
  }
  assert.equal(total,24);
  assert.equal(rewards,8);
  const path=SKY_PASSAGES[0];
  const chain=path.rings.map((_,index)=>({pathId:path.id,flight:1,index,serial:index+1,total:path.rings.length}));
  world.resetFlight();
  world.update(.1,feet,chain[0]);
  world.update(.1,feet,null);
  for(const pass of chain.slice(1)) assert.equal(world.update(.1,feet,pass)?.action,undefined,'interrupted flight');
  world.resetFlight();
  for(const pass of chain) assert.equal(world.update(.1,feet,pass)?.action,undefined,'duplicate flight reward');
  world.sync(readTreasure());world.resetFlight();
  let last;
  for(const pass of chain)last=world.update(.1,feet,pass);
  assert.equal(last?.action?.kind,'flight','fresh controller');
  console.log('Sky lanes',{compact,signal,total,rewards});
}
for(const compact of [false,true]){
  const scene=makeScene(compact);
  try {
    checkSites(scene,compact);
    checkApproaches(scene,compact);
    checkFlights(scene,compact);
  } finally {scene.dispose();}
}
