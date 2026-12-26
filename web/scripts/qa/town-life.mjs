// Run with node scripts/qa/town-life.mjs. No browser profile or real saves.
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
const load=path=>vite.ssrLoadModule('/world/'+path+'.ts');
try {
  const { CITY_STOPS,CITY_VISITS,COURSES,COURSE_SECONDS }=await load('graph/cityGuide');
  const { SETTLEMENTS }=await load('graph/outerRanges');
  const { straightWalk,streetRoute }=await load('graph/streetRoute');
  const { citizenAt,citizenObstacles }=await load('render/citizens');
  const { TownRun }=await load('rpg/townRun');
  const { GroundTravelController }=await load('render/GroundTravelController');
  const { sampleContinentHeight }=await load('render/macroTerrain');
  const { ALL_SEALS,readTownLife,completeCommission,visitRecord }=await load('rpg/townLife');
  const { DYE_PATHS,channels,traceDye,turns,harvest,starOrder,BAKE_STEPS,needleAt }=await load('rpg/townPuzzles');

  assert.equal(CITY_VISITS.length,12);
  for(const spot of CITY_VISITS){
    const entrance=SETTLEMENTS.find(p=>p.id===spot.street).landing;
    const path=streetRoute(spot.street,entrance,spot);
    assert.ok(path.length,spot.name+' street route');
    assert.equal(path.at(-1),spot);
    let from=entrance;
    for(const to of path){
      assert.ok(straightWalk(from,to,.45),spot.name+' corner clearance');
      from=to;
    }
    assert.equal(citizenAt(spot.x,spot.z),spot.npc,spot.name+' arrival');
  }
  // Drive the real controller through the gold gates without warping.
  globalThis.window=new EventTarget();
  const times={};
  for(const job of Object.keys(COURSES)){
    const host=CITY_STOPS[job];
    assert.equal(COURSES[job].length,8);
    for(const riding of [false,true]){
      const player=new GroundTravelController({ camera:new PerspectiveCamera(49,16/9,.1,1500),
        domElement:new EventTarget(),reduceMotion:true,visibleGround:sampleContinentHeight });
      player.setExclusions(citizenObstacles);
      assert.ok(player.restoreGroundPosition(host.x,host.z,host.yaw));
      const run=new TownRun(job,host);
      const dt=1/(riding?20:60);
      if(riding){
        player.setSpeedMultiplier(1.65);
        assert.ok(player.setRiding(true));
      }
      let result,target;
      for(let frames=0;frames<=COURSE_SECONDS[job]/dt;frames++){
        if(target!==run.target) {
          target=run.target;
          player.facePoint(target.x,target.z);
          player.setSprintInput(riding);
          player.setMoveInput(0,1);
        }
        player.update(dt);
        const feet=player.getPlayerPosition();
        result=run.advance(dt,feet,true);
        if(result?.score||result?.message)break;
      }
      assert.ok(result?.score,job+' '+(riding?'ride':'walk')+' failed at '+player.getPlayerPosition().toArray());
      assert.equal(result.next,8);
      times[job+(riding?'Ride':'Walk')]=result.score;
      assert.equal(run.advance(dt,host,true),undefined);
      player.dispose();
    }
    for(const [elapsed,p,grounded] of [[.02,host,false],[.02,CITY_STOPS.guild,true],[COURSE_SECONDS[job],host,true]]){
      const failed=new TownRun(job,host).advance(elapsed,p,grounded);
      assert.ok(failed?.message&&!failed.score,job+' abort guard');
    }
  }

  for(let k=0;k<16;k++) {
    const random=()=>k/16;
    for(const path of DYE_PATHS){
      const {tiles,solved}=channels(path,random);
      assert.equal(traceDye(tiles).complete,false);
      for(let i=0;i<tiles.length;i++){
        for(let n=0;n<4&&tiles[i]!==solved[i];n++)tiles[i]=turns(tiles[i]);
      }
      assert.ok(traceDye(tiles).complete);
    }
    const drops=harvest(random);
    assert.equal(drops.length,12);
    assert.equal(drops.filter(t=>t.cone).length,2);
    for(const n of [3,4,5])assert.equal(new Set(starOrder(n,random)).size,n);
  }
  BAKE_STEPS.forEach(({center,margin},i)=>assert.ok(
    Array.from({length:110},(_,j)=>needleAt(j*16,i)).some(v=>Math.abs(v-center)<margin)));

  const day='2026-12-26',tomorrow='2026-12-27';
  const old=readTownLife();
  const book=readTownLife({pears:-2,sightings:['bad','mist-fox','mist-fox']});
  assert.deepEqual(book.sightings,['mist-fox']);
  assert.equal(book.pears,0);
  const record=visitRecord({defeatedEnemies:{}});
  const finish=(job,score,when=day)=>completeCommission(book,{job,score},when,record);
  for(const job of ['guild','nursery','garden','arena','outpost','sanctum','oven'])assert.ok(!finish(job,3).ok);
  assert.ok(!finish('orchard',5).ok);
  assert.deepEqual({...book,sightings:[]},old);
  assert.ok(finish('orchard',6).reward);
  assert.ok(!finish('orchard',10).reward);
  assert.deepEqual([book.best.orchard,book.pears,book.tickets],[10,5,3]);
  assert.ok(finish('oven',3).ok);
  assert.ok(!finish('oven',4).reward);
  assert.deepEqual([book.pears,book.tarts],[3,3]);
  assert.ok(finish('nursery').ok);
  assert.ok(!finish('nursery',undefined,tomorrow).ok);
  record.catchCount=1;
  assert.ok(finish('garden').ok);
  assert.equal(book.tarts,1);
  book.sightings.push('fluff-sparrow');
  assert.ok(finish('guild').ok);
  assert.ok(finish('courier',times.courierWalk).ok);
  assert.ok(!finish('outpost').ok);
  assert.ok(finish('loom',24).ok);
  assert.ok(finish('outpost').ok);
  assert.equal(book.ribbons,1);
  assert.ok(finish('academy',3).ok);
  assert.ok(finish('falcon',times.falconRide).ok);
  assert.ok(!finish('sanctum').ok);
  record.wins=1;
  assert.ok(finish('arena').ok);
  assert.ok(finish('sanctum').ok);
  assert.ok(!finish('sanctum',undefined,tomorrow).ok);
  assert.equal(book.tickets,41);
  assert.ok(ALL_SEALS.every(job=>book.seals[job]));
  assert.deepEqual(readTownLife(JSON.parse(JSON.stringify(book))),book);
  assert.ok(finish('orchard',6,tomorrow).reward);
  const exchange={job:'exchange',item:'bell-strong'};
  assert.equal(completeCommission(book,exchange,tomorrow,record).reward.item,exchange.item);
  assert.equal(book.tickets,39);
  assert.equal(completeCommission(old,exchange,tomorrow,record).ok,false);
  console.log({stops:CITY_VISITS.length,times,stamps:Object.keys(book.seals).length,channelChecks:DYE_PATHS.length*16});
} finally {
  await vite.close();
}
