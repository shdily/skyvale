// node --single-threaded scripts/qa/cliff-routes.mjs
// Replay the real traveller against terrain and flock positions, without a renderer.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { Box3, PerspectiveCamera, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (id.startsWith(src.href) && !/\.\w+$/.test(id)) id += existsSync(new URL(id + '/index.ts')) ? '/index.ts' : '.ts';
    return next(id, context);
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { type: 'json' } });
    if (!url.endsWith('.ts')) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});
const load = path => import(new URL('world/'+path+'.ts',src).href);
globalThis.window = new EventTarget();
globalThis.document = {
  createElementNS: () => new EventTarget(),
  createElement: () => ({ getContext: () => ({createRadialGradient: () => ({addColorStop() {}}),fillRect() {}}) }),
};
try {
  const { CLIFF_ANCHORS, CLIFF_ROUTES } = await load('render/cliffRoutes');
  const { CliffFlocks } = await load('render/CliffFlocks');
  const { GrandWorldLandmarks } = await load('render/GrandWorldLandmarks');
  const { GroundTravelController, glideSeconds } = await load('render/GroundTravelController');
  const { WORLD_ISLANDS } = await load('graph/worldContent');
  const { WORLD_NPCS } = await load('rpg/rpgContent');
  const { EXPEDITION_PLACES } = await load('graph/expeditionLayout');
  const { createLandmark } = await load('nodes/FrontierMonuments');
  const { stationApproachView } = await load('render/stationApproach');
  const { AdventureCommons } = await load('render/AdventureCommons');
  const { SanctuaryPortals } = await load('render/SanctuaryPortals');
  const { ExpeditionVistas } = await load('render/ExpeditionVistas');
  const { GorgeRockRims } = await load('render/GorgeRockRims');
  const { LakeFalls } = await load('render/lakeFalls');
  const { LakeLanding } = await load('render/lakeLanding');
  const { SANCTUARIES } = await load('rpg/sanctuaries');
  const { crowdsLodge } = await load('render/lodgeSites');
  const { FarRanges } = await load('render/FarRanges');
  const { FrontierLandmarks } = await load('render/FrontierLandmarks');
  const { citizenObstacles } = await load('render/citizens');
  const { springObstacles } = await load('render/springTrail');
  const { TreasureWorld } = await load('render/TreasureWorld');
  const { continentAxes, sampleContinentHeight, PineAndCrystalGroves, BossCombatArenas,
    MacroHeroLandmarks, SectorWarpGates } = await load('render/macroTerrain');
  const { gridSampler } = await load('render/terrainSampler');
  const { createMountainRidge } = await load('render/mountainRidge');
  const { strongholdFloor, STORM_WALLS, STORM_GATE } = await load('render/strongholdSites');
  const { withHarborFloor } = await load('render/harborFloor');
  const { cutDeckHeight } = await load('render/terrainRelief');
  const { MARKET, marketRoof } = await load('render/marketLayout');
  const { addTownSolids } = await load('render/townSolids');
  const town = [];
  addTownSolids((x,z,w,d,top,bottom=0) => {
    town.push(new Box3(
      new Vector3(MARKET.x+x-w/2,MARKET.y+bottom,MARKET.z+z-d/2),
      new Vector3(MARKET.x+x+w/2,MARKET.y+top,MARKET.z+z+d/2)));
  });
  const { BALLOON } = await load('render/townPlan');

  const stations = WORLD_ISLANDS.map(({kind,size,position:[x,,z]}) => ({
    x,z,radius:kind==='terrain' ? size*.85 : 16,
    coping:{ y:sampleContinentHeight(x,z)+1.65, radius:kind==='terrain' ? size*.74 : 13.35 },
  }));
  const neighbors = WORLD_NPCS.map(({position:[x,,z]}) => ({x,z,radius:.62}));
  const cuts = WORLD_ISLANDS.filter(s => s.kind !== 'terrain').map(({position:[x,,z]}) =>
    ({ x,z,ceiling:sampleContinentHeight(x,z)+.32 }));
  // Resolve the original float32 grid lazily, as in defaultGroveGround.
  function terrain(compact) {
    const { xs,zs } = continentAxes(compact);
    const x = i => xs[i%xs.length], z = i => zs[Math.floor(i/xs.length)];
    const cache = new Map();
    return withHarborFloor(gridSampler(xs.length-1,zs.length-1,{
      getX:i => Math.fround(x(i)), getZ:i => Math.fround(z(i)),
      getY:i => {
        if (!cache.has(i)) {
          const h = sampleContinentHeight(x(i),z(i));
          cache.set(i,Math.fround(cutDeckHeight(x(i),z(i),h,cuts)));
        }
        return cache.get(i);
      },
    },sampleContinentHeight));
  }

  function field(compact) {
    const ground = terrain(compact);
    const portals = new SanctuaryPortals(true,compact), rocks = new GorgeRockRims(ground,compact);
    const arenas = new BossCombatArenas(true), gates = new SectorWarpGates(true);
    const commons = new AdventureCommons(ground,compact), frontier = new FrontierLandmarks(ground,compact);
    const far = new FarRanges(ground,compact), expedition = new ExpeditionVistas(EXPEDITION_PLACES,ground);
    const hero = new MacroHeroLandmarks(ground), lake = new LakeFalls(ground);
    const assembly = LakeLanding.assemble(ground,compact);
    let step = assembly.next();
    while (!step.done) step=assembly.next();
    const landing = step.value;
    const nodes = WORLD_ISLANDS.map(def => createLandmark({def,reduceMotion:true}));
    const barriers = [...arenas.paving,...rocks.outcrops];
    const views = WORLD_ISLANDS.map((def,i)=>stationApproachView(def,nodes[i].approachView(),barriers));
    const groves = new PineAndCrystalGroves(compact,views,ground,SANCTUARIES,crowdsLodge);
    const visibleGround = (x,z) => commons.lane.heightAt(x,z,arenas.standingHeight(x,z,ground(x,z)));
    const treasure = new TreasureWorld(visibleGround,true);
    const obstacles = [...stations,...commons.obstacles,...landing.obstacles,...frontier.obstacles,
      ...far.obstacles,...citizenObstacles,...springObstacles,...treasure.obstacles,...neighbors,
      ...expedition.obstacles,...rocks.obstacles,...lake.obstacles,...portals.obstacles,...arenas.obstacles,...gates.obstacles];
    // The galleons' lines are visual meshes without controller colliders.
    // Include their spars and stays, plus one metre for the ship's motion.
    const harbor = new GrandWorldLandmarks(true,compact);
    harbor.group.updateMatrixWorld(true);
    const ropes = [];
    harbor.group.traverse(o => {
      if (o.name==='landmark-rope') ropes.push(new Box3().setFromObject(o,true).expandByScalar(1));
    });
    assert.ok(ropes.length >= 2);
    function create() {
      const actor = new GroundTravelController({
        camera:new PerspectiveCamera(49,compact?844/390:16/9,.5,1500),
        domElement:new EventTarget(),reduceMotion:compact,visibleGround,
        portalFloor:(x,z,h)=>landing.heightAt(x,z,portals.floor.standingHeight(x,z,hero.surface.standingHeight(x,z,h))),
        groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
        trunkLimit:(eye,boom)=>groves.trunkLimit(eye,boom),
        rockSurface:(x,z)=>Math.max(rocks.surface.heightAt(x,z),lake.surface.heightAt(x,z),harbor.ridgeHeightAt(x,z)),
      });
      actor.setExclusions(obstacles);
      if (compact) actor.usePhoneCamera();
      return actor;
    }
    function dispose() {
      for (const part of [harbor,treasure,groves,...nodes,landing,lake,hero,expedition,far,frontier,commons,gates,arenas,rocks,portals]) part.dispose();
    }
    return { create,dispose,obstacles,ropes,harbor };
  }

  function verifyVolcano(world, compact) {
    // Compare the sampler with the actual indexed faces, independently of
    // any assumptions about the plane diagonal or which strips are drawn.
    let ridge;
    world.harbor.group.traverse(o => {
      if (o.geometry?.type==='PlaneGeometry' && o.geometry.parameters.width>130) {
        assert.ok(!ridge);
        ridge=o.geometry;
      }
    });
    assert.ok(ridge);
    const sample=(x,z)=>world.harbor.ridgeHeightAt(x,z);
    const p=ridge.attributes.position, ids=ridge.index.array;
    assert.equal(sample(0,0),-Infinity);
    for (let i=0;i<ids.length;i+=3) {
      const a=ids[i], b=ids[i+1], c=ids[i+2];
      const x=(p.getX(a)+p.getX(b)+p.getX(c))/3;
      const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
      assert.ok(Math.abs(sample(x,z)-(p.getY(a)+p.getY(b)+p.getY(c))/3)<1e-6);
    }
    const old=createMountainRidge([[416,-124,24,34],[448,-148,28,42],[488,-142,26,38],
      [522,-126,24,34],[468,-166,32,46]],sampleContinentHeight,compact);
    let changed=0, minGap=Infinity, steepest=0;
    try {
      const q=old.geometry.attributes.position, stride=ridge.parameters.widthSegments+1;
      const [,,north,west,east]=STORM_WALLS;
      assert.equal(p.count,q.count);
      for (let i=0;i<p.count;i++) {
        const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
        assert.equal(x,q.getX(i));
        assert.equal(z,q.getZ(i));
        if (y===q.getY(i)) continue;
        changed++;
        const dx=Math.max(0,west[0]-x,x-east[0]), dz=Math.max(0,north[1]-z,z-STORM_GATE.z);
        assert.ok(y<q.getY(i) && dx*dx+dz*dz<49,'crest moved outside storm court apron');
        for (const j of [i-1,i+1,i-stride,i+stride]) {
          const slope=Math.abs(p.getY(j)-y)/Math.hypot(p.getX(j)-x,p.getZ(j)-z);
          steepest=Math.max(steepest,slope);
        }
      }
      assert.ok(changed>0 && steepest<6);
    } finally { old.material.dispose(); old.geometry.dispose(); }
    for (let x=441.81;x<494.2;x+=.1) for (let z=-119.099;z<=-90;z+=.1)
      minGap=Math.min(minGap,strongholdFloor(x,z)-sample(x,z));
    assert.ok(minGap>.10,'ridge visible through pavement');

    // Check the whole perimeter, including shoulders beside the passage.
    const probe=world.create(), feet=new Vector3();
    let rejected=0, walkable=0, shoulder=-Infinity;
    try {
      for (let x=390;x<=548;x+=1.25) for (let z=-196;z<=-95;z+=1.25) {
        const diff=sample(x,z)-probe.outdoorFooting(x,z);
        if (diff>.38) {
          assert.ok(!probe.isFree(x,z));
          assert.equal(probe.flightLandingHeight(x,z),null);
          rejected++;
        } else if (diff>=-1 && probe.isFree(x,z)) {
          walkable++;
          const ground=probe.sampleVisualGround(x,z);
          for (let k=0;k<12;k++) {
            const angle=k*Math.PI/6;
            shoulder=Math.max(shoulder,sample(x+.45*Math.cos(angle),z+.45*Math.sin(angle))-ground);
          }
        }
      }
      assert.ok(rejected>1000 && walkable>100 && shoulder<1.58);
    } finally { probe.dispose(); }

    let frames=0;
    function tick(actor) {
      actor.update(1/60);
      actor.getVisualPlayerPosition(feet);
      frames++;
      assert.ok(sample(feet.x,feet.z)<=feet.y+.02,'feet inside volcanic rock');
      const lens=actor.camera.position, eye=feet.y+1.58;
      for (let i=1;i<=15;i++) {
        const t=i/15;
        const h=sample(feet.x+(lens.x-feet.x)*t,feet.z+(lens.z-feet.z)*t);
        assert.ok(h<eye+(lens.y-eye)*t,'rock between camera and player');
      }
    }
    for (const [x,z,reach] of [[522,-95,-100],[416,-99,-100],[488,-107,-116],[468,-90,-111.5]]) {
      const actor=world.create();
      try {
        assert.ok(actor.restoreGroundPosition(x,z,0));
        actor.setCameraView(.14,compact?7.12:10.1);
        actor.setMoveInput(0,1);
        for (let i=0;i<490;i++) tick(actor);
        assert.ok(feet.z<reach,'approach or palace passage blocked');
      } finally { actor.dispose(); }
    }
    const pilot=world.create();
    try {
      assert.ok(pilot.restoreGroundPosition(522,-95,0));
      pilot.setCameraView(.14,compact?7.12:10.1);
      assert.ok(pilot.startGlide(24));
      pilot.setClimbing(true);
      const altitude=sample(522,-126)+16;
      for (let i=0;i<400 && pilot.getPlayerPosition().y<altitude;i++) tick(pilot);
      pilot.setClimbing(false);
      pilot.setMoveInput(0,1);
      for (let i=0;i<500 && pilot.getPlayerPosition().z>-158;i++) tick(pilot);
      assert.ok(pilot.gliding && pilot.getPlayerPosition().z<=-158,'crossing blocked');
      pilot.setMoveInput(0,0);
      assert.ok(pilot.landGlide());
      for (let i=0;i<360 && pilot.gliding;i++) tick(pilot);
      assert.ok(!pilot.gliding && !pilot.inWater && feet.z<-157,'missed far slope');
    } finally { pilot.dispose(); }
    console.log(JSON.stringify({volcano:compact?'mobile':'desktop',frames,changed,vertices:p.count,
      faces:ids.length/3,minGap,steepest,rejected,walkable,shoulder}));
  }

  // Inspect geometry outside the traveller's body too. No position, heading,
  // flight duration or steering overrides are used during the replay.
  function replay(world,route,compact,hz,boost) {
    const actor = world.create(), dt = 1/hz;
    const flocks = new CliffFlocks((x,z)=>actor.sampleVisualGround(x,z),compact);
    const { region,launch,approach,anchors,exit,landing,moveAtY } = route;
    const path = [approach,...anchors,...exit,landing];
    const label = [region,compact?'mobile':'desktop',hz,boost?'boost':'cruise'].join('/');
    const flight = region==='polar' ? 'polar' : 'coast';
    let groundGap = Infinity, rigGap = Infinity, wingGap = Infinity, roofGap = Infinity;
    let highest = -Infinity, seen = 0, seconds = 0;
    const events = [], closest = anchors.map(()=>Infinity);
    const p = new Vector3();
    const h = (x,z) => Math.max(actor.flightFloor(x,z),actor.sampleVisualGround(x,z),actor.flightRoof(x,z,1.2));
    function obstacles(x,y,z) {
      // Same envelope as the upper fabric and paired ropes on the airship.
      const balloon = Math.hypot(x-MARKET.x-BALLOON.x,z-MARKET.z-BALLOON.z)-11;
      rigGap = Math.min(rigGap,balloon);
      p.set(x,y,z);
      for (const line of world.ropes) rigGap = Math.min(rigGap,line.distanceToPoint(p));
      roofGap = Math.min(roofGap,y-marketRoof(x,z,2));
      for (const box of town) roofGap = Math.min(roofGap,box.distanceToPoint(p));
      for (const o of world.obstacles) {
        const margin = Math.max(o.radius,o.coping?.radius??0)+1.25;
        if (Math.abs(o.x-x)>margin || Math.abs(o.z-z)>margin) continue;
        if (Math.hypot(o.x-x,o.z-z)<margin)
          roofGap = Math.min(roofGap,y-actor.obstacleCrown(o));
      }
    }
    function checkBirds() {
      const geometry = flocks.group.children[0].geometry;
      const pos = geometry.getAttribute('birdAt');
      for (let i=0; i<geometry.instanceCount; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        obstacles(x,y,z);
        const r = Math.abs(pos.getW(i))*1.15;
        const high = Math.max(h(x,z),h(x-r,z-r),h(x+r,z-r),h(x-r,z+r),h(x+r,z+r));
        wingGap = Math.min(wingGap,y-high-r);
        seen++;
      }
    }
    function tick() {
      actor.update(dt);
      const feet = actor.getPlayerPosition();
      const event = flocks.update(dt,feet,actor.gliding&&!actor.landing,compact);
      if (event) {
        assert.equal(event,flight,label);
        const nearest = anchors.find(a => Math.hypot(feet.x-a.x,feet.z-a.z)<34);
        assert.ok(nearest,label+' event outside flock');
        events.push(nearest.id);
      }
      for (let i=0; i<anchors.length; i++) closest[i]=Math.min(closest[i],feet.distanceTo(anchors[i]));
      obstacles(feet.x,feet.y,feet.z);
      if (Math.floor(seconds*5)!==Math.floor((seconds+dt)*5)) checkBirds();
      if (actor.gliding && !actor.landing) {
        highest = Math.max(highest,feet.y);
        if (Math.hypot(feet.x-launch.x,feet.z-launch.z)>3) {
          const gap = feet.y-h(feet.x,feet.z);
          groundGap = Math.min(groundGap,gap);
        }
      }
      seconds += dt;
    }

    try {
      for (const {x,y,z,yaw} of anchors) {
        // A landward slope backs the flock. Check the whole resting orbit,
        // including outstretched wingtips, against both terrain surfaces.
        const side = Math.cos(yaw);
        const lip = h(x,z+side*(region==='polar'?65:22));
        assert.ok(lip>y+5,label+' above skyline');
        for (let dx=-13; dx<=13; dx++) for (let dz=-7; dz<=7; dz++) {
          const gap = y-h(x+dx,z+dz);
          assert.ok(gap>2,label+' resting orbit clipped at '+[x+dx,z+dz,gap]);
        }
      }
      const heading = Math.atan2(launch.x-approach.x,launch.z-approach.z);
      assert.ok(actor.restoreGroundPosition(launch.x,launch.z,heading),label+' cannot launch');
      assert.equal(actor.immersion,0);
      actor.setCameraView(.16,7.12);
      assert.ok(actor.startGlide(24),label+' takeoff refused');
      const altitude = anchors[0].y;
      for (const target of path) {
        const reach = target===landing ? .62 : 2.1;
        while (true) {
          assert.ok(actor.gliding && !actor.landing && seconds < glideSeconds(24),label+' exhausted');
          const feet=actor.getPlayerPosition(),dx=feet.x-target.x,dz=feet.z-target.z;
          if (Math.hypot(dx,dz)<=reach) break;
          const angle = actor.headingYaw-Math.atan2(dx,dz);
          actor.setClimbing(feet.y<altitude);
          actor.setSprintInput(boost && feet.y>=altitude && target!==landing);
          if (feet.y < moveAtY) actor.setMoveInput(0,0);
          else actor.setMoveInput(Math.sin(angle),Math.cos(angle));
          tick();
        }
      }
      actor.setMoveInput(0,0);
      actor.setSprintInput(false);
      actor.setClimbing(false);
      assert.ok(actor.landGlide());
      const elapsed = seconds;
      while (actor.gliding && seconds < elapsed+6) tick();
      const end = actor.getPlayerPosition();
      const result = {label,elapsed,groundGap,rigGap,wingGap,roofGap,closest,highest,seen,events,
        landing:Math.hypot(end.x-landing.x,end.z-landing.z),water:actor.immersion};
      console.log(JSON.stringify(result,(_,v)=>typeof v==='number'?+v.toFixed(2):v));
      assert.ok(!actor.gliding && !actor.inSkyCapital && !actor.inWater && !actor.immersion,label+' wet landing');
      assert.ok(result.landing<.65,label+' missed shore');
      assert.ok(Math.max(...closest)<1,label+' missed anchor');
      assert.ok(highest<altitude+1,label+' exceeded target altitude');
      assert.ok(groundGap>6 && rigGap>12 && roofGap>2 && wingGap>5 && seen>0,label+' clearance');
      assert.deepEqual(events,anchors.map(a=>a.id),label+' join count');
    } finally {
      flocks.dispose();
      actor.dispose();
    }
  }

  assert.equal(CLIFF_ROUTES.length,2);
  assert.equal(CLIFF_ANCHORS.length,6);
  assert.equal(new Set(CLIFF_ANCHORS.map(a=>a.id)).size,6);
  for (const compact of [false,true]) {
    const world = field(compact);
    try {
      verifyVolcano(world,compact);
      for (const route of CLIFF_ROUTES) {
        assert.equal(route.anchors.length,3);
        for (const a of route.anchors) assert.equal(a.region,route.region);
        for (const [hz,boost] of [[30,false],[30,true],[60,false],[60,true]]) replay(world,route,compact,hz,boost);
      }
    } finally { world.dispose(); }
    assert.equal(world.harbor.ridgeHeightAt(522,-126),-Infinity);
  }
} finally { hooks.deregister(); }
