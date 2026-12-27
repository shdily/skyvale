// CPU routing audit. Search proposals use the controller's own landing test.
// The proof is a separate forward and reverse replay with only analogue input,
// starting once at the camp. This cannot establish quest permission or HUD state.
import {createWorldServer} from './world-test-server.mjs';
import * as THREE from 'three';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const out = process.argv[2];
assert.ok(out, 'node scripts/qa/world-connectivity.mjs REPORT.json');
const vite=await createWorldServer();
const load = file => vite.ssrLoadModule('/world/' + file + '.ts');
const content = async file => JSON.parse(await readFile('src/world/rpg/' + file + '.json','utf8'));
const report = { step: 1.5, fps: 60, routes: [], patrols: [], structures: [] };

// Keep route existence separate from what a traveller following the live HUD
// would do. No search path or relocation is supplied to walkingWaypoint.
const {windBearing}=await load('graph/windReach');
function followCompass(actor, origin, destination, reach, route) {
  if (!actor.restoreGroundPosition(origin.x,origin.z,0)) return {passed:false,invalidOrigin:true};
  const samples = [];
  const feet = new THREE.Vector3();
  for (let frame=0;frame<4800;frame++) {
    actor.getPlayerPosition(feet);
    const range = Math.hypot(destination.x-feet.x,destination.z-feet.z);
    if (range <= reach) return {passed:true, frames:frame, samples, arrival:{ x:feet.x, z:feet.z }};
    const connected = destination.id==='sky-windward' ? windBearing(feet.x,feet.z,0) : undefined;
    const guide = connected ?? actor.walkingWaypoint(destination,reach,destination.id,route) ?? destination;
    if (frame%8 === 0) {
      const dx = guide.x-feet.x, dz = guide.z-feet.z;
      const d = Math.hypot(dx,dz) || 1;
      actor.setMoveInput(dx/d,-dz/d);
    }
    if (frame%60 === 0) {
      samples.push({x:feet.x,z:feet.z,dx:guide.x,dz:guide.z,range});
      if (samples.length>6 && samples.slice(-5).every(s => Math.hypot(s.x-feet.x,s.z-feet.z)<0.5)) break;
    }
    actor.update(1/60);
  }
  return {passed:false, samples};
}

function routeFromCamp(player, start, goal, blocked, cache) {
  const step = report.step;
  const h = (x,z) => Math.hypot(goal.x-x, goal.z-z);
  const open = [{ ...start, id: 0, cost: 0, score: 0 }];
  const best = new Map([[0,0]]);
  while (open.length) {
    const p = open.pop();
    if (p.cost > best.get(p.id)) continue;
    if (h(p.x,p.z) <= goal.reach) {
      const path = [];
      for (let node = p; node; node = node.from) path.push(node);
      return path.reverse();
    }
    for (const dx of [-1,0,1]) for (const dz of [-1,0,1]) {
      if (!dx && !dz) continue;
      const id = p.id + dx + dz*2048;
      const cost = p.cost + step * Math.hypot(dx,dz);
      if (cost >= (best.get(id) ?? Infinity) || blocked.has(p.id + '/' + id)) continue;
      const x = p.x + dx*step, z = p.z + dz*step;
      if (!cache.has(id)) {
        const v = new THREE.Vector3();
        cache.set(id,player.tryPlace(x,z,null,v) ? v.y : null);
      }
      const y = cache.get(id);
      if (y === null || Math.abs(y-p.y) > (cost-p.cost)*1.65) continue;
      best.set(id,cost);
      const score = cost + h(x,z)*1.08;
      let lo = 0, hi = open.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (open[mid].score > score) lo = mid + 1;
        else hi = mid;
      }
      open.splice(lo,0,{ x,y,z,id,from:p,cost,score });
    }
  }
}

function testPath(planner, actor, origin, goal, cache) {
  const blocked = new Set();
  assert.ok(planner.restoreGroundPosition(origin.x,origin.z,0));
  const start = planner.getPlayerPosition();
  for (let attempt=0; attempt<60; attempt++) {
    const path = routeFromCamp(planner,start,goal,blocked,cache);
    if (!path) break;
    // Reject any edge where the normal movement rules disallow a small step.
    let rejected = false;
    for (let i=1; i<path.length && !rejected; i++) {
      const a = path[i-1], b = path[i];
      // Each proposal starts on dry ground. A rejected edge can leave the
      // previous probe in free fall and poison every subsequent route.
      if (planner.jumping || planner.elevated || planner.saveOnBank) {
        assert.ok(planner.restoreGroundPosition(a.x,a.z,0));
      } else planner.feet.copy(a);
      const count = Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/0.09);
      for (let n=1; n<=count; n++) {
        if (planner.walkTo(a.x+(b.x-a.x)*n/count,a.z+(b.z-a.z)*n/count)) continue;
        blocked.add(a.id + '/' + b.id);
        rejected = true;
        break;
      }
    }
    if (rejected) continue;
    assert.ok(actor.restoreGroundPosition(origin.x,origin.z,0));
    let frames = 0, peakRise = 0;
    for (const nodes of [path, path.slice().reverse()]) {
      for (let i=1; i<nodes.length; i++) {
        const b = nodes[i], a = nodes[i-1];
        const count = Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/0.09);
        actor.setMoveInput((b.x-a.x)/(count*0.09),(a.z-b.z)/(count*0.09));
        for (let j=0; j<count; j++) {
          const y = actor.getPlayerPosition().y;
          actor.update(1/60);
          frames++;
          peakRise = Math.max(peakRise,Math.abs(y-actor.getPlayerPosition().y));
        }
        const p = actor.getPlayerPosition();
        if (Math.hypot(p.x-b.x,p.z-b.z) > 0.002) {
          blocked.add(a.id + '/' + b.id);
          blocked.add(b.id + '/' + a.id);
          rejected = true;
          break;
        }
      }
      if (rejected) break;
    }
    if (rejected) continue;
    return { ...goal, passed:true, frames, peakRise, distance:path.at(-1).cost,
      path:path.map(p => [+p.x.toFixed(3),+p.z.toFixed(3)]) };
  }
  return { ...goal, passed:false, rejectedEdges:blocked.size };
}

try {
  const { GroundTravelController, glideSeconds } = await load('render/GroundTravelController');
  const { WORLD_ISLANDS, WORLD_ROUTES } = await load('graph/worldContent');
  const { EXPEDITION_PLACES } = await load('graph/expeditionLayout');
  const { ADVENTURE_CAMPS, ADVENTURE_GATES } = await load('render/adventureLocations');
  const { SUMMIT, ECHO_TREE_GROVES } = await load('render/heroSites');
  const { AdventureCommons } = await load('render/AdventureCommons');
  const { SanctuaryPortals } = await load('render/SanctuaryPortals');
  const { ExpeditionVistas } = await load('render/ExpeditionVistas');
  const { GorgeRockRims } = await load('render/GorgeRockRims');
  const { SANCTUARIES } = await load('rpg/sanctuaries');
  const { crowdsLodge } = await load('render/lodgeSites');
  const { FarRanges } = await load('render/FarRanges');
  const { FrontierLandmarks } = await load('render/FrontierLandmarks');
  const { citizenObstacles } = await load('render/citizens');
  const { SETTLEMENTS } = await load('graph/outerRanges');
  const { MacroContinentTerrain, PineAndCrystalGroves, BossCombatArenas, SectorWarpGates } = await load('render/macroTerrain');
  const { computeLook } = await load('render/look');
  const { renderedGround } = await load('render/renderedGround');
  const { WORLD_NPCS, WORLD_ENEMIES } = await load('rpg/rpgContent');
  globalThis.window = new EventTarget();
  globalThis.document = { createElementNS: () => new EventTarget(), createElement: () => ({
    getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
  }) };
  const stations = WORLD_ISLANDS.map(def => ({ id:def.id, sectorId:def.sectorId,
    x:def.position[0],z:def.position[2],radius:def.kind === 'terrain' ? def.size*0.85 : 16 }));
  const neighbors = WORLD_NPCS.map(n => ({id:n.id,sectorId:n.sectorId,x:n.position[0],z:n.position[2],radius:0.62}));
  const goals = [];
  const add = (p, reach) => goals.push({ id:p.id,sectorId:p.sectorId,x:p.x,z:p.z,reach });
  stations.forEach(s => add(s,s.radius+6));
  neighbors.forEach(n => add(n,5));
  WORLD_ENEMIES.forEach(n => add({...n,x:n.patrolCenter[0],z:n.patrolCenter[2]},6));
  for (const s of await content('sanctuaryContent')) add({...s,x:s.entryX,z:s.entryZ},6);
  for (const file of ['fieldTrialContent','habitatContent']) for (const s of await content(file)) add(s,4.5);
  EXPEDITION_PLACES.forEach(s => add(s,4));
  ADVENTURE_GATES.forEach((g,i) => {
    for (const sectorId of [g.from,g.to]) add({...g,id:'gate-'+(i+1)+'-'+sectorId,sectorId},7);
  });
  // End inside each chamber, past the door, never at the facade.
  const {CITY_WARP}=await load('graph/windReach');
  add(CITY_WARP,5);
  for (const site of SETTLEMENTS) add({...site,...site.landing},2.5);
  const {HALL_STOPS,HALL_REACH} = await load('graph/hallStops');
  HALL_STOPS.forEach(p=>add(p,HALL_REACH));
  add({id:'hall-summit-west',sectorId:'sector-start',x:5,z:-92},1.5);
  add({id:'harbor-gate',sectorId:'sector-start',x:-121,z:10},1.6);
  add({id:'rain-bridge',sectorId:'sector-arch',x:166,z:78},1.35);
  add({id:'summit-citadel',sectorId:'sector-start',x:12,z:-96},16);
  add({id:'western-grove',sectorId:'sector-start',x:-55,z:7},9);
  add({id:'eastern-grove',sectorId:'sector-arch',x:194,z:-14},9);
  for (const compact of [false,true]) {
    const terrain = new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const visibleGround = renderedGround(terrain.group);
    const portals = new SanctuaryPortals(true,compact);
    const rocks = new GorgeRockRims(visibleGround,compact);
    const groves = new PineAndCrystalGroves(compact,[],visibleGround,SANCTUARIES,crowdsLodge);
    const frontier = new FrontierLandmarks(visibleGround,compact);
    const farRanges = new FarRanges(visibleGround,compact);
    const obstacles = [...frontier.obstacles,...farRanges.obstacles,...citizenObstacles,...stations,...new AdventureCommons(visibleGround,compact).obstacles,...neighbors,
      ...new ExpeditionVistas(EXPEDITION_PLACES,visibleGround).obstacles,
      ...rocks.obstacles,...portals.obstacles,
      ...new BossCombatArenas(true).obstacles,...new SectorWarpGates(true).obstacles];
    const create = () => {
      const controller = new GroundTravelController({camera:new THREE.PerspectiveCamera(),
        domElement:new EventTarget(),reduceMotion:true,visibleGround,
        groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
        rockSurface:(x,z)=>rocks.surface.heightAt(x,z),
        portalFloor:(x,z,h)=>portals.floor.standingHeight(x,z,h)});
      controller.setExclusions(obstacles);
      return controller;
    };
    const planner = create(), actor = create();
    if (process.argv.includes('--glide')) {
      report.glides ??= [];
      for (const [x,z,range,dryRun] of [[-53,227,28,true],[-53,227,46,true],[222,-36,28,false]]) {
        const rider = create();
        rider.placeAt(x,z,0);
        assert.ok(rider.startGlide(range), 'No takeoff at '+[x,z]);
        let elapsed=0, zeroAt, farthest=0, turns=0;
        const save = new THREE.Vector3();
        while (rider.gliding) {
          assert.ok(elapsed<glideSeconds(range)+10,'Failed to land');
          if (dryRun && elapsed>=1.4 && elapsed<2.4) {
            rider.setMoveInput(1,0);
            turns++;
          } else rider.setMoveInput(0,0);
          if (!dryRun && elapsed>1.9) rider.landGlide();
          const last = rider.stamina;
          rider.update(1/60);
          elapsed+=1/60;
          const pos=rider.getPlayerPosition();
          assert.ok(Number.isFinite(pos.y) && rider.stamina<=last && rider.stamina>=0);
          if (rider.stamina===0 && !zeroAt) zeroAt=elapsed;
          farthest=Math.max(farthest,Math.hypot(pos.x-x,pos.z-z));
          if (Math.floor(elapsed*60)%18===0) {
            rider.getCheckpointPosition(save);
            assert.ok(planner.restoreGroundPosition(save.x,save.z,0),'Airborne checkpoint');
          }
        }
        const landed=rider.getPlayerPosition();
        // X/Z are fixed on landing, including the intentional lake approach.
        // Swimming retains the last dry checkpoint for a later reload.
        if (dryRun) {
          assert.equal(rider.immersion,0);
          assert.ok(planner.restoreGroundPosition(landed.x,landed.z,0));
        } else {
          assert.ok(rider.immersion>1 && rider.immersion<=1.31);
          assert.ok(!planner.restoreGroundPosition(landed.x,landed.z,0));
          rider.getCheckpointPosition(save);
          assert.ok(Math.hypot(save.x-x,save.z-z)<.001 && planner.restoreGroundPosition(save.x,save.z,0));
        }
        if (dryRun) {
          assert.ok(turns>0 && Math.abs(zeroAt-glideSeconds(range))<.02);
          assert.ok(!rider.startGlide(range),'Exhausted rider immediately relaunched');
        } else assert.ok(!zeroAt && farthest>11 && rider.stamina>.8);
        const spent=rider.stamina;
        for (let i=0;i<241;i++) rider.update(1/60);
        assert.equal(rider.stamina,1);
        assert.ok(rider.startGlide(range),'Unable to launch after recovery');
        rider.cancelCompanionFlight();
        report.glides.push({compact,x,z,range,elapsed,zeroAt,farthest,landed,spent,recovered:rider.stamina});
      }
    }
    // Approach all three shores using normal analogue movement. Saves,
    // flight and riding must never treat the floating pose as a landing.
    report.lake ??= [];
    const { LAKE_ROCKS, OBSERVATORY } = await load('render/mirrorBasin');
    for (const p of [OBSERVATORY,...LAKE_ROCKS]) {
      assert.ok(!planner.restoreGroundPosition(p.x,p.z,0),'Landing inside lake structure');
    }
    for (const [x,z] of [[222,-36],[195,-52],[258,-56]]) {
      assert.ok(actor.restoreGroundPosition(x,z,0));
      actor.setMoveInput(0,1);
      const p = new THREE.Vector3();
      let frames = 0;
      for (; frames<720; frames++) {
        actor.update(1/60);
        actor.getPlayerPosition(p);
        if (actor.immersion>1.28 && p.z<z-13) break;
      }
      assert.ok(frames<720,'Cannot swim from '+JSON.stringify({x,z,p}));
      const entry=actor.getCheckpointPosition(new THREE.Vector3());
      assert.ok(entry.y>=-1.31 && planner.restoreGroundPosition(entry.x,entry.z,0));
      assert.ok(!planner.restoreGroundPosition(p.x,p.z,0));
      assert.ok(!actor.dodge() && !actor.setRiding(true) && !actor.startCompanionFlight() && !actor.startBattleLift());
      // An outdoor glide can take off from water. Unlike a trial arc, it
      // preserves the dry bank instead of adopting the submerged coordinates.
      assert.ok(actor.startGlide(28));
      assert.ok(actor.getCheckpointPosition(new THREE.Vector3()).distanceTo(entry)<.001);
      assert.ok(actor.cancelCompanionFlight() && actor.immersion>1);
      actor.setMoveInput(0,-1);
      for(let i=0;i<frames;i++) actor.update(1/60);
      const back=actor.getPlayerPosition();
      assert.ok(actor.immersion===0 && Math.hypot(back.x-x,back.z-z)<.25,'Return to bank '+JSON.stringify({x,z,back}));
      report.lake.push({compact,x,z,frames,entry,deep:p,back});
      actor.setMoveInput(0,0);
    }
    // Reach the ring of rocks on a bearing through the tower centre.
    assert.ok(actor.restoreGroundPosition(222,-36,Math.atan2(222-OBSERVATORY.x,-36-OBSERVATORY.z)));
    actor.setMoveInput(0,1);
    let closest=Infinity;
    for (let i=0;i<1200;++i) {
      actor.update(1/60);
      const p=actor.getPlayerPosition();
      closest=Math.min(closest,Math.hypot(p.x-OBSERVATORY.x,p.z-OBSERVATORY.z));
    }
    assert.ok(closest>11.9 && closest<19,'Observatory approach '+closest);
    report.lake.push({compact,closest});
    actor.setMoveInput(0,0);
    if (process.argv.includes('--lake-only')) {
      planner.dispose();
      actor.dispose();
      continue;
    }
    // Reopen saves from the dry face before the new spurs existed.
    // Include both the central overlap and the narrower seaward feet.
    report.headwall ??= [];
    for (const [x,z] of [[-99.1,136.8],[-91.1,137.8],[-83.5,136.4],[-78.7,138.5],
      [-71.2,137.7],[-62.2,136.8],[-92.5,134.5],[-82.4,134.7],[-73.8,133.1],[-66.5,135.4]]) {
      assert.ok(!actor.restoreGroundPosition(x,z,0),'Walkable inside headwall');
      const landing = actor.outdoorLanding(x,z,0);
      assert.ok(landing && actor.restoreGroundPosition(landing.x,landing.z,landing.yaw));
      report.headwall.push({compact,x,z,landing,distance:Math.hypot(x-landing.x,z-landing.z)});
    }
    // An entrance can pass the proximity test while its forecourt is blocked.
    const { sanctuaryApproach } = await load('rpg/sanctuaries');
    report.forecourts ??= [];
    for (const def of await content('sanctuaryContent')) {
      const route = [];
      for (const distance of [.32,1.8,3.5,5.2,7]) {
        const p = sanctuaryApproach(def,distance);
        const actual = actor.outdoorLanding(p.x,p.z,p.yaw);
        assert.ok(actual && Math.hypot(actual.x-p.x, actual.z-p.z)<.01,def.id+' obstructed at '+distance);
        assert.ok(actor.restoreGroundPosition(actual.x,actual.z,actual.yaw));
        route.push({distance,...actual});
      }
      report.forecourts.push({compact,id:def.id,route});
    }
    const axis = new THREE.Vector3(Math.sin(SUMMIT.yaw),0,Math.cos(SUMMIT.yaw));
    const cx = SUMMIT.x, cz = SUMMIT.z;
    const start = new THREE.Vector3(cx,0,cz).addScaledVector(axis,22.5);
    assert.ok(actor.restoreGroundPosition(start.x,start.z,SUMMIT.yaw));
    let highestStep = 0;
    for (const direction of [1,-1]) {
      actor.setMoveInput(0,direction);
      for (let i=0;i<500;i++) {
        const p = actor.getPlayerPosition();
        actor.update(1/60);
        highestStep = Math.max(highestStep, Math.abs(p.y-actor.getPlayerPosition().y));
      }
      const end = actor.getPlayerPosition();
      assert.ok(Math.hypot(end.x-cx+direction*22.5*axis.x,end.z-cz+direction*22.5*axis.z)<0.01,
        'Through passage blocked at '+end.toArray());
    }
    for (const side of [-1,1]) {
      assert.ok(actor.restoreGroundPosition(cx,cz,0));
      actor.setMoveInput(side,0);
      for (let i=0; i<80; i++) actor.update(1/60);
      assert.ok(Math.abs(actor.getPlayerPosition().x-cx)<2.4,'Wall collision missed');
    }
    for (const [x,z] of ECHO_TREE_GROVES) {
      assert.ok(actor.restoreGroundPosition(x,z+8,0));
      actor.setMoveInput(0,1);
      for (let i=0; i<120; i++) actor.update(1/60);
      const gap = actor.getPlayerPosition().z-z;
      assert.ok(gap>2 && gap<3,'Unexpected stem distance '+gap);
    }
    // Walk into a diagonal that was outside the former round foundation.
    // The steps, the approach and a recovered save must all stay usable.
    const lodge = obstacles.find(p => p.lodge && Math.hypot(p.x-208,p.z-25.3)<0.01);
    assert.ok(lodge, 'Second gate lodge missing');
    const corner = { x:lodge.x+lodge.lodge.half, z:lodge.z+lodge.lodge.depth/2 };
    assert.ok(!actor.restoreGroundPosition(corner.x,corner.z,0), 'Plinth corner missed');
    const landing = actor.outdoorLanding(corner.x,corner.z,0);
    assert.ok(landing && Math.hypot(landing.x-corner.x,landing.z-corner.z)<=1.51);
    assert.ok(actor.restoreGroundPosition(landing.x,landing.z,landing.yaw));
    assert.ok(actor.restoreGroundPosition(lodge.x,corner.z+1.2,0), 'Door approach blocked');
    assert.ok(actor.restoreGroundPosition(corner.x+2,corner.z+2,0));
    actor.setMoveInput(-Math.SQRT1_2,Math.SQRT1_2);
    for(let i=0;i<60;i++) actor.update(1/60);
    const stop = actor.getPlayerPosition();
    const gap = Math.hypot(Math.max(0,stop.x-corner.x-.22),Math.max(0,stop.z-corner.z-.22));
    assert.ok(gap>=.45 && gap<.65, 'Unexpected corner clearance '+gap);
    report.structures.push({compact,highestStep,passageFrames:1000,piers:2,trunks:2,
      lodge:{corner,landing,gap,door:true}});

    if (process.argv.includes('--compass') || process.argv.includes('--destinations')) {
      report.compass ??= [];
      const paths = JSON.parse(await readFile('src/world/graph/walkingApproaches.json','utf8'));
      const indexed = new Map(goals.map(g => [g.id,g]));
      const runs = [
        [{x:-34.782560316244094,z:-51.36370397476069},'dawn-cavern'],
        [{x:-32.099060444274485,z:-44.97196375272432},'dawn-cavern'],
        [{x:-22.2,z:7.3},'dawn-cavern'],
        [{x:193.65,z:35.3},'npc-hebb','boss-blind-titan'],
        [{x:304,z:58},'island-2-3','island-2-4','island-2-1','waterfall-grotto'],
        [{x:194,z:193.2},'gate-2-sector-arch'],
        [{x:412.65,z:26.5},'npc-ada','island-3-3','island-3-5','island-3-6','island-2-3','gate-2-sector-arch'],
        [{x:264.9,z:-24.43},'waterfall-grotto'],
        [{x:412.65,z:26.5},'gate-2-sector-deep'],
        [{x:193.65,z:35.3},'island-2-3'],
        [{x:412.65,z:26.5},'boss-entropy-overlord'],
      ];
      // An independent departure for each chapter and sanctuary. Do not
      // let one failed leg suppress coverage of the next destination.
      if (process.argv.includes('--destinations')) {
        runs.push([{x:193.65,z:35.3},CITY_WARP.id],[{x:120,z:-112},CITY_WARP.id]);
        for(const stop of HALL_STOPS){
          const camp=ADVENTURE_CAMPS[stop.sectorId];
          runs.push([{x:camp.x+1.65,z:camp.z+camp.arrivalOffsetZ},stop.id],[stop.landing,stop.id]);
        }
        const rooms = new Set((await content('sanctuaryContent')).map(s => s.id));
        for (const goal of goals) {
          if (!goal.id.startsWith('island-') && !rooms.has(goal.id)) continue;
          const camp = ADVENTURE_CAMPS[goal.sectorId];
          runs.push([{ x: camp.x + 1.65, z: camp.z + camp.arrivalOffsetZ }, goal.id]);
        }
      }
      for (const [origin,...targets] of runs) {
        let from = origin;
        for (const id of targets) {
          const goal = indexed.get(id);
          const key = id.startsWith('island-') ? id.slice(7).replace('-','.')
            : id.startsWith('gate-') ? 'gate-'+(Number(id.split('-')[1])-1) : id.startsWith('hall-')||id===CITY_WARP.id ? id : 'sanctuary-'+id;
          const route = paths[key]?.map(([x,z]) => ({x,z}));
          const reach = id.startsWith('island') ? goal.reach+3 : id.startsWith('gate') ? 10
            : id.startsWith('boss') ? 20 : id.startsWith('hall-') ? HALL_REACH : id===CITY_WARP.id ? 5 : 8;
          const result = followCompass(actor,from,goal,reach,route);
          console.log('HUD',compact,id,result.passed,result.samples?.at(-1)?.range);
          report.compass.push({compact,from,id,...result});
          if (!result.passed) break;
          from = result.arrival;
        }
      }
    }
    // A patrol may visit a reachable edge even when its initial centre
    // overlaps a building. Probe actual engageEnemy/placeNear reach separately.
    for (const enemy of WORLD_ENEMIES) {
      const [cx,,cz] = enemy.patrolCenter;
      const reach = enemy.isBoss ? 16 : 8.5;
      const misses = [];
      for (let i=-1; i<72; i++) {
        const a = i*Math.PI/36, r = i < 0 ? 0 : enemy.patrolRadius;
        const x = cx + r*Math.cos(a), z = cz + r*Math.sin(a);
        const camp = ADVENTURE_CAMPS[enemy.sectorId];
        planner.placeAt(camp.x + 1.65,camp.z + camp.arrivalOffsetZ,0);
        if (!planner.placeNear(x,z,reach)) misses.push(i);
      }
      report.patrols.push({ id:enemy.id,compact,misses });
      if (misses.length) console.log('unreachable patrol samples',enemy.id,misses.join(','));
    }
    for (const [sectorId,camp] of Object.entries(ADVENTURE_CAMPS)) {
      const cache = new Map();
      for (const goal of goals.filter(g => g.sectorId === sectorId)) {
        const result = testPath(planner,actor,{x:camp.x+1.65,z:camp.z+camp.arrivalOffsetZ},goal,cache);
        console.log(compact,goal.id,result.passed,result.frames ?? result.rejectedEdges);
        report.routes.push({ compact,...result });
      }
      await writeFile(out,JSON.stringify(report));
    }
    // Chain each leg to the preceding arrival. Do not re-seed its start
    // from the next camp or reposition at an island's blocked centre.
    report.connections ??= [];
    const first = report.routes.find(r => r.compact===compact && r.id===WORLD_ROUTES[0].from);
    let last = first;
    for (const {from,to} of WORLD_ROUTES) {
      assert.equal(last.id,from);
      if (!last.passed) break;
      const [x,z] = last.path.at(-1);
      const goal = goals.find(g => g.id===to);
      last = testPath(planner,actor,{x,z},goal,new Map());
      report.connections.push({compact,from,to,...last});
      console.log('link',compact,from,to,last.passed,last.frames ?? last.rejectedEdges);
    }
    await writeFile(out,JSON.stringify(report));
    planner.dispose();
    actor.dispose();
    farRanges.dispose();
    frontier.dispose();
    groves.dispose();
  }
  if (process.argv.includes('--lake-only')) {
    await writeFile(out,JSON.stringify(report));
  } else {
    assert.equal(report.routes.length,goals.length*2);
    assert.equal(report.connections.length,WORLD_ROUTES.length*2);
    assert.ok(report.connections.every(c => c.passed));
    assert.ok(report.routes.every(route => route.passed));
    assert.ok(report.patrols.every(p => !p.misses.length));
    if (report.compass) assert.ok(report.compass.every(p => p.passed));
  }
} finally {
  await vite.close();
}
