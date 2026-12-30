// Validate the encounter catalogue, real landmark landings, both terrain
// meshes and the full lifetime of skinned pets without creating a GPU context.
import assert from 'node:assert/strict';
import { BufferGeometry, Color, Group, Mesh, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

// Vite SSR defaults to preview rules. Select the same URL override as the
// game before any imports, with a separate module cache for each save mode.
async function rules(server,preview) {
  const previous=globalThis.location;
  try {
    globalThis.location={search:preview?'?playtest=1':'?playtest=0'};
    assert.equal((await server.ssrLoadModule('/app/playtest.ts')).playtest,preview);
    return {
      encounters:await server.ssrLoadModule('/world/rpg/wildEncounter.ts'),
      trail:await server.ssrLoadModule('/world/rpg/fieldTrail.ts'),
    };
  } finally {
    if(previous===undefined)delete globalThis.location;
    else globalThis.location=previous;
  }
}
const trialServer=await createWorldServer();
const trial=await rules(trialServer,true).finally(()=>trialServer.close());
const vite=await createWorldServer();
const load=path=>vite.ssrLoadModule('/world/'+path+'.ts');
try {
  const release=await rules(vite,false);
  const { FRONTIER_SITES }=await load('graph/outerRanges');
  const { ROAMING_SPOTS:spots, RoamingPets }=await load('render/RoamingPets');
  const { regionById, rollEncounter, TIME_SLOTS, availableIn, wildSky, speciesSlot, encounterOdds,
    ENCOUNTER_REGIONS, FIELD_REGIONS, rollFieldEncounter, fieldEncounterPool, requiresWater, WILD_WEATHER_LABELS, SHINY_DENOMINATOR }=release.encounters;
  const { EXPANDED_SPECIES }=await load('rpg/petStats');
  const { weatherAt }=await load('render/regionalSky');
  const { trailSlot, readTrail }=release.trail;
  const { createRoamingModel, tintWildActor }=await load('render/roamingModel');
  const { AdventureCommons }=await load('render/AdventureCommons');
  const { WORLD_NPCS }=await load('rpg/rpgContent');
  const { GroundTravelController }=await load('render/GroundTravelController');
  const { MacroContinentTerrain, PineAndCrystalGroves, WATER_LEVEL }=await load('render/macroTerrain');
  const { FarRanges }=await load('render/FarRanges');
  const { FrontierLandmarks }=await load('render/FrontierLandmarks');
  const { SANCTUARIES }=await load('rpg/sanctuaries');
  const { crowdsLodge }=await load('render/lodgeSites');
  const { computeLook }=await load('render/look');
  const { renderedGround }=await load('render/renderedGround');

  const { beginCaptureFlow, advanceCaptureFlow, captureOutcomeFrom, resolveCapture,
    captureChanceForSpecies, BARE_HAND_ID }=await load('rpg/petCapture');
  const { seedFromString }=await load('rpg/petIV');
  const { gorgePoolSurface }=await load('graph/riverGorges');
  const byId=new Map(EXPANDED_SPECIES.map(s=>[s.id,s]));
  const allSpecies=new Set(byId.keys());
  const aquatic=new Set(EXPANDED_SPECIES.filter(s=>['fish','shark'].includes(s.shape)).map(s=>s.id));
  const authored=structuredClone(spots);

  // Resolve the same bare-hand throw and shake phases as the capture panel.
  // A failed throw keeps the current target. A catch or flight retires it.
  function capture(pets,target,hit,level,results) {
    const {speciesId,seed}=hit;
    const chance=captureChanceForSpecies(speciesId,{hp:1,maxHp:1,level:hit.level,itemId:BARE_HAND_ID});
    assert.ok(chance>0 && chance<1,speciesId);
    for(let attempt=0;attempt<128;attempt++) {
      const roll=resolveCapture(chance,seedFromString(seed+'|throw|'+attempt),
        {rarity:byId.get(speciesId).rarity,level:hit.level});
      let flow=beginCaptureFlow();
      for(let tick=0;tick<6;tick++)flow=advanceCaptureFlow(flow,roll);
      assert.equal(advanceCaptureFlow(flow,roll),flow);
      const outcome=captureOutcomeFrom(flow,speciesId,hit.level,BARE_HAND_ID);
      assert.equal(outcome?.speciesId,target.speciesId);
      assert.equal(outcome.level,hit.level);
      results[outcome.result]++;
      if(outcome.result==='failed') {
        assert.equal(pets.encounterFor(target,level),hit);
        continue;
      }
      pets.retire(target.id);
      return;
    }
    assert.fail('capture never resolved '+target.id);
  }

  function inspectRig(mesh,id) {
    assert.ok(mesh?.isSkinnedMesh && mesh.visible,id);
    assert.equal(mesh.userData.speciesId,id);
    const g=mesh.geometry;
    for(const attr of Object.values(g.attributes))assert.ok(attr.array.every(Number.isFinite),id);
    assert.ok(g.index.count>0 && g.index.array.every(i=>i<g.attributes.position.count),id);
    assert.ok(g.attributes.skinIndex.array.every(i=>i<mesh.skeleton.bones.length),id);
    mesh.updateMatrixWorld(true);
    mesh.skeleton.update();
    assert.ok(mesh.skeleton.boneMatrices.every(Number.isFinite),id);
    return g.index.count/3;
  }

  function verifyGround(mesh,ground) {
    const {x,y,z}=mesh.position, id=mesh.userData.speciesId;
    if(aquatic.has(id)) {
      assert.ok(Math.abs(y-(gorgePoolSurface(x,z)??WATER_LEVEL))<.001,'water surface '+id);
      assert.ok(ground(x,z)<y-.115,'submerged bed '+id);
    } else {
      assert.ok(Math.abs(y-ground(x,z))<.001,'footing '+id);
      assert.ok(y>=(gorgePoolSurface(x,z)??WATER_LEVEL),'submerged '+id);
    }
  }

  function sampleSwim(pets,p,feet,ground,time,weather) {
    const edge=feet.clone().add(new Vector3(0,0,10));
    const mesh=pets.group.getObjectByName(p.id);
    const start=mesh.position.clone();
    let spread=0;
    for(let i=0;i<96;i++) {
      pets.update(.18,edge,false,time,weather,10);
      assert.equal(pets.group.getObjectByName(p.id),mesh);
      verifyGround(mesh,ground);
      spread=Math.max(spread,mesh.position.distanceTo(start));
    }
    assert.ok(spread>.05 && spread<.48,'swimming arc '+p.id);
  }

  const species=new Set(spots.map(p=>p.speciesId));
  const sites=new Map(FRONTIER_SITES.map(s=>[s.id,s]));
  const entries=new Set(spots.filter(p=>sites.has(p.siteId)).map(p=>p.siteId));
  const climates=['clear','sunset','rain','snow','storm'];
  const skies=new Set(), hours=new Map();
  assert.equal(spots.length,68);
  assert.equal(new Set(spots.map(p=>p.id)).size,spots.length);
  assert.equal(entries.size,28);
  assert.equal(species.size,51);
  assert.deepEqual(species,new Set(ENCOUNTER_REGIONS.flatMap(r=>r.slots.map(s=>s.speciesId))));
  assert.equal(allSpecies.size,87);
  assert.equal(aquatic.size,6);
  assert.deepEqual(new Set(FIELD_REGIONS.flatMap(r=>r.slots.map(s=>s.speciesId))),allSpecies);
  assert.deepEqual(new Set(EXPANDED_SPECIES.filter(s=>requiresWater(s.id)).map(s=>s.id)),aquatic);
  assert.equal(new Set(spots.map(p=>p.biome)).size,7);
  const glow=spots.find(p=>p.id==='glow-cap:mist-butterfly');
  assert.deepEqual(glow?.slots,['dawn']);
  assert.ok(ENCOUNTER_REGIONS.some(r=>r.requiredLevel>1));
  assert.ok(trial.encounters.FIELD_REGIONS.every(r=>r.requiredLevel===1));
  for(const p of spots) {
    assert.ok(p.placeName && p.hint && p.sectorId && Number.isFinite(p.x+p.z+p.facing),p.id);
    const level=regionById(p.regionId)?.requiredLevel;
    assert.ok(level>=1,p.regionId);
    const sky=weatherAt(p.x,p.z).weather;
    const localTime=['day','dawn','dusk','night'].find(t=>availableIn(speciesSlot(p.speciesId),t,sky));
    assert.ok(localTime,'no local window '+p.id);
    hours.set(p.id,localTime);
    skies.add(wildSky(localTime,sky));
    for(const timeSlot of TIME_SLOTS) {
      const options={playerLevel:level,trackedSpecies:p.speciesId,timeSlot};
      const expected=p.slots&&!p.slots.includes(timeSlot)?undefined:p.speciesId;
      assert.equal(rollEncounter(p.regionId,501,options)?.speciesId,expected,p.id+' '+timeSlot);
      if(level>1)assert.equal(rollEncounter(p.regionId,501,{...options,playerLevel:level-1}),null);
      for(const weather of climates){
        const eligible=!!expected&&(!p.skies||p.skies.includes(wildSky(timeSlot,weather)));
        const encounter=rollEncounter(p.regionId,501,{...options,weather});
        assert.equal(encounter?.speciesId,eligible?p.speciesId:undefined,p.id+' '+timeSlot+' '+weather);
        assert.equal(!!trailSlot(p.speciesId,timeSlot,level,weather),eligible);
        const saved=readTrail({speciesId:p.speciesId,timeSlot,weather,steps:8});
        assert.equal(saved?.weather,eligible?weather:undefined);
        // Only a chosen trail gains out-of-season access in preview.
        const request={...options,playerLevel:1,weather};
        assert.equal(trial.encounters.rollEncounter(p.regionId,501,request)?.speciesId,p.speciesId);
        assert.equal(trial.trail.trailSlot(p.speciesId,timeSlot,1,weather)?.speciesId,p.speciesId);
        assert.equal(trial.trail.readTrail({speciesId:p.speciesId,timeSlot,weather,steps:8})?.steps,8);
      }
    }
  }
  assert.deepEqual(skies,new Set(Object.keys(WILD_WEATHER_LABELS)));
  assert.equal(readTrail({speciesId:'mist-butterfly',timeSlot:'dawn',steps:10}).steps,10);
  assert.equal(readTrail({speciesId:'mist-butterfly',timeSlot:'dawn',weather:'unknown',steps:10}),undefined);
  for(const region of FIELD_REGIONS)for(const time of TIME_SLOTS)for(const weather of climates){
    const odds=encounterOdds(region.id,time,weather);
    assert.deepEqual(trial.encounters.encounterOdds(region.id,time,weather),odds);
    assert.ok(Math.abs(odds.reduce((a,b)=>a+b.chance,0)-1)<1e-12);
    assert.equal(odds.reduce((a,b)=>a+b.count,0),region.slots.filter(s=>availableIn(s,time,weather)).length);
  }
  // Enumerate a stratified first draw across the CDF. The empirical species
  // frequencies must match the same weights exposed by the survey UI.
  let shiny=0, ordinary=0;
  const region=ENCOUNTER_REGIONS[0];
  for(const weather of climates){
    const n=8192,counts=new Map();
    for(let i=0;i<n;i++){
      const options={timeSlot:'day',playerLevel:1,weather};
      const seed=Math.imul(2654435761,i);
      const one=rollEncounter(region.id,seed,options);
      assert.notEqual(one.speciesId,glow.speciesId,'daytime regional survey');
      assert.deepEqual(trial.encounters.rollEncounter(region.id,seed,options),one);
      const def=EXPANDED_SPECIES.find(s=>s.id===one.speciesId);
      counts.set(def.rarity,(counts.get(def.rarity)??0)+1);
      if(one.shiny)shiny++;else ordinary++;
    }
    for(const {rarity,chance} of encounterOdds(region.id,'day',weather))
      assert.ok(Math.abs((counts.get(rarity)??0)/n-chance)<.02,'weight '+weather+' '+rarity);
  }
  assert.ok(Math.abs(shiny/(shiny+ordinary)-1/SHINY_DENOMINATOR)<.003);
  const source=new Color(.5,.5,.5);
  const material=()=>new ShaderMaterial({uniforms:{diffuse:{value:source},emissive:{value:new Color(0)}}});
  const a=material(),b=material(),peer=material(),geometry=new BufferGeometry(),actorRoot=new Group();
  actorRoot.add(new Mesh(geometry,[a,b,a]),new Mesh(geometry,b));
  tintWildActor(actorRoot);
  assert.equal(a.uniforms.diffuse.value.r,.72);
  assert.equal(b.uniforms.diffuse.value.r,.72);
  assert.equal(peer.uniforms.diffuse.value.r,.5);
  assert.equal(source.r,.5);
  for(const part of [a,b,peer,geometry])part.dispose();
  console.log({shiny,ordinary,skies:[...skies]});

  globalThis.window=new EventTarget();
  globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})
  })};
  for(const compact of [false,true]) {
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const ground=renderedGround(terrain.group);
    const groves=new PineAndCrystalGroves(compact,[],ground,SANCTUARIES,crowdsLodge);
    const older=new FrontierLandmarks(ground,compact),areas=new FarRanges(ground,compact);
    const commons=new AdventureCommons(ground,compact);
    const camera=new PerspectiveCamera(49,compact?844/390:16/9,.1,1500);
    const actor=new GroundTravelController({
      camera,
      domElement:new EventTarget(),reduceMotion:true,visibleGround:ground,
      groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    });
    actor.setExclusions([...older.obstacles,...areas.obstacles,...commons.obstacles,
      ...WORLD_NPCS.map(({position})=>({x:position[0],z:position[2],radius:.62}))]);
    if(compact)actor.usePhoneCamera();
    const pets=new RoamingPets(ground,compact,seedFromString('field regression'));
    const results={caught:0,fled:0,failed:0};
    const far=new Vector3(0,1000,0);
    const shores=new Set(), elevated=new Set(), centers=new Map();
    const nextSeed=(p,seed)=>seedFromString(p.id+'|'+seed);
    const initialSeed=(p,journey)=>seedFromString(journey+'|'+p.id);
    const roll=(p,seed,timeSlot,weather,playerLevel=10,trackedSpecies,shore=shores.has(p.id))=>
      rollFieldEncounter(p.regionId,seed,{playerLevel,timeSlot,weather,biome:p.biome,shore,trackedSpecies});
    const shade=pets.group.children[0];
    assert.ok(shade.isInstancedMesh);
    let created=0,released=0,maxTriangles=0;
    function watch(resource) {
      created++;
      resource.addEventListener('dispose',()=>released++);
    }
    watch(shade);
    watch(shade.geometry);
    watch(shade.material);
    pets.group.addEventListener('childadded',({child:mesh})=>{
      assert.ok(mesh.isSkinnedMesh);
      watch(mesh.geometry);
      watch(mesh.material);
      mesh.skeleton.computeBoneTexture();
      watch(mesh.skeleton.boneTexture);
    });

    // The same banks must support small walkers, hovering species and the
    // tallest land visitor without submerging or snapping across the player.
    const tallest=EXPANDED_SPECIES.filter(s=>!aquatic.has(s.id)).reduce((a,b)=>a.height>b.height?a:b);
    const hovering=new Set(['bird','bug','sprout','wisp','jelly']);
    function dryBank(p,fromBook) {
      const feet=new Vector3(),prior=new Vector3();
      const floor=ground(p.x,p.z);
      for(const kind of ['tall','walker','hover']) {
        const tracked=kind==='tall'?tallest.id:undefined;
        let journey=0;
        for(;journey<4096;journey++) {
          const hit=roll(p,initialSeed(p,journey),'day','clear',10,tracked);
          const species=byId.get(hit.speciesId);
          if(aquatic.has(hit.speciesId))continue;
          if(kind==='tall'?species.id===tracked:kind==='hover'?hovering.has(species.shape)
            :!hovering.has(species.shape) && species.height<1)break;
        }
        assert.ok(journey<4096,kind+' '+p.id);
        const visit=new RoamingPets(ground,compact,journey);
        const step=(dt,at)=>visit.update(dt,at,false,'day','clear',10,tracked);
        step(.5,fromBook);
        const target=visit.nearby(fromBook);
        assert.equal(target?.id,p.id,kind+' bank landing '+p.id);
        assert.equal(visit.observe(fromBook,camera)?.spot,target);
        assert.deepEqual(visit.encounterFor(target,10),roll(p,initialSeed(p,journey),'day','clear',10,tracked));
        const mesh=visit.group.getObjectByName(p.id);
        verifyGround(mesh,ground);
        // Cross the same address on four headings at walking speed.
        for(let i=0;i<4;i++)for(let k=-40;k<=40;k++) {
          const yaw=i*Math.PI/4;
          feet.set(p.x+.1*k*Math.sin(yaw),floor,p.z+.1*k*Math.cos(yaw));
          step(.05,feet);
          const {x,y,z}=mesh.position;
          assert.ok(ground(x,z)>=(gorgePoolSurface(x,z)??WATER_LEVEL),'wet step '+p.id+' '+kind);
          assert.ok(y>=ground(x,z)-.001 && y<=ground(x,z)+.161,'ground or hop '+p.id);
          assert.ok(Math.hypot(x-feet.x,z-feet.z)>1.5,'clearance '+p.id+' '+kind);
          if(k!==-40)assert.ok(prior.distanceTo(mesh.position)<.8,'sudden jump '+p.id+' '+kind);
          prior.copy(mesh.position);
        }
        feet.set(p.x,floor,p.z+8);
        for(let i=0;i<64;i++) {
          step(.2,feet);
          verifyGround(mesh,ground);
        }
        visit.dispose();
      }
    }

    // Probe every address through the real class, without reading its private
    // water cache. For a seed that rolls a fish on water, a dry stop must
    // reproduce the land draw instead. Test the chart's reachable bank too.
    function probeBank(p,fromBook,time,weather) {
      let journey=0;
      for(;journey<4096;journey++) {
        const possible=roll(p,initialSeed(p,journey),time,weather,10,undefined,true);
        if(aquatic.has(possible.speciesId))break;
      }
      assert.ok(journey<4096,'water probe seed '+p.id);
      const probe=new RoamingPets(ground,compact,journey);
      probe.update(1/60,fromBook,compact,time,weather,10);
      const target=probe.nearby(fromBook);
      assert.equal(target?.id,p.id,'book bank '+p.id);
      const sight=probe.observe(fromBook,camera);
      assert.equal(sight?.spot,target,'book label '+p.id);
      const offer=probe.encounterFor(target,10);
      assert.equal(offer,sight.individual);
      assert.equal(offer.speciesId,target.speciesId);
      if(aquatic.has(offer.speciesId)) {
        shores.add(p.id);
        dryBank(p,fromBook);
        const mesh=probe.group.getObjectByName(p.id);
        const {x,z}=mesh.position;
        if(gorgePoolSurface(x,z)!==null)elevated.add(p.id);
        verifyGround(mesh,ground);
        assert.ok(Math.hypot(x-p.x,z-p.z)<=3.10,p.id);
        assert.equal(probe.nearby(fromBook.clone().add(new Vector3(0,8,0))),undefined);
        sampleSwim(probe,p,fromBook,ground,time,weather);
        assert.equal(probe.encounterFor(target,10),null,'distant bank '+p.id);
      }
      assert.deepEqual(offer,roll(p,initialSeed(p,journey),time,weather));
      probe.dispose();
    }

    for(const id of entries) {
      const site=sites.get(id);
      assert.ok(actor.placeNear(site.x,site.z,4,site.yaw),id);
      const feet=actor.getPlayerPosition();
      pets.update(1/60,feet,compact,'day',weatherAt(feet.x,feet.z).weather);
      assert.equal(pets.nearby(feet)?.id,spots.find(p=>p.siteId===id)?.id,'arrival '+id);
    }

    for(const p of spots) {
      const level=regionById(p.regionId).requiredLevel,time=hours.get(p.id),weather=weatherAt(p.x,p.z).weather;
      const landing=actor.outdoorApproach(p.x,p.z,3,p.facing);
      assert.ok(landing,'book landing '+p.id);
      actor.placeAt(landing.x,landing.z,Math.atan2(landing.x-p.x,landing.z-p.z));
      actor.frameHallEntrance(.075,6);
      camera.updateMatrixWorld();
      const fromBook=actor.getPlayerPosition();
      const sky=weatherAt(fromBook.x,fromBook.z).weather;
      probeBank(p,fromBook,time,sky);
      pets.update(52,far,true,time,sky,level);
      pets.update(1/60,fromBook,compact,time,sky,level,p.speciesId);
      const current=pets.nearby(fromBook);
      assert.equal(current?.id,p.id,'book interaction '+p.id);
      assert.notEqual(current,p,'the static address is not a live target');
      assert.equal(current.regionId,p.regionId);
      assert.equal(pets.encounterFor(p,level),null);
      const observation=pets.observe(fromBook,camera);
      assert.equal(observation?.spot,current,'project '+p.id);
      assert.equal(observation.requiredLevel,level);
      assert.ok(pets.setLock(p.id));
      assert.equal(pets.lockedId,p.id);
      pets.setSneaking(true);
      assert.ok(pets.sneaking);
      const offer=pets.encounterFor(current,level);
      assert.equal(observation.individual,offer);
      assert.equal(offer.speciesId,current.speciesId);
      assert.deepEqual(offer,roll(p,offer.seed,time,sky,level,p.speciesId));
      assert.equal(pets.encounterFor(current,level-1),null);
      assert.equal(pets.encounterFor(current,NaN),null);
      const mesh=pets.group.getObjectByName(p.id);
      const initial=structuredClone(offer);
      // Daybreak, a weather front or cancelling a trail cannot change the
      // creature under the reticle. Recheck even the old exclusive windows.
      for(const hour of TIME_SLOTS)for(const climate of climates) {
        pets.update(.025,fromBook,compact,hour,climate,10);
        assert.equal(pets.group.getObjectByName(p.id),mesh);
        assert.equal(pets.lockedId,p.id);
        assert.equal(pets.nearby(fromBook),current);
        assert.equal(pets.encounterFor(current,level),offer);
      }
      assert.deepEqual(offer,initial);
      pets.setSneaking(false);
      pets.setLock();
      assert.ok(actor.restoreGroundPosition(p.x,p.z,p.facing),'footing '+p.id);
      const feet=actor.getPlayerPosition();
      centers.set(p.id,feet.clone());
      assert.ok(feet.y>WATER_LEVEL,p.id);
      pets.update(.4,feet,compact,time,weather,level);
      assert.ok(mesh?.visible,p.id);
      assert.equal(pets.nearby(feet),current,p.id);
      assert.equal(pets.nearby(feet.clone().add(new Vector3(0,8,0))),undefined,'above '+p.id);
      assert.ok(Math.hypot(mesh.position.x-p.x,mesh.position.z-p.z)>1.5,'sidestep '+p.id);
      assert.equal(shade.count,pets.group.children.filter(m=>m.isSkinnedMesh&&m.visible).length);
      verifyGround(mesh,ground);
      maxTriangles=Math.max(maxTriangles,inspectRig(mesh,offer.speciesId));

      // A short trip evicts only the mesh. A full absence rolls once, using
      // the time, climate and trail on return. Stale actions must fail.
      const nextTime=time==='night'?'day':'night';
      const nextSky=weather==='storm'?'clear':'storm';
      assert.ok(pets.setLock(p.id));
      const distant=feet.clone().add(new Vector3(0,0,18));
      pets.update(.1,distant,compact,time,weather,level);
      assert.equal(pets.lockedId,undefined);
      assert.equal(pets.setLock(p.id),false);
      assert.ok(mesh.visible);
      assert.equal(pets.encounterFor(current,level),null);
      pets.update(.1,feet,compact,time,weather,level);
      assert.ok(pets.setLock(p.id));
      pets.update(51,far,true,time,weather,level);
      assert.equal(pets.lockedId,undefined);
      assert.equal(pets.encounterFor(current,level),null);
      assert.equal(pets.setLock(p.id),false);
      pets.update(.1,feet,compact,nextTime,nextSky,level);
      assert.equal(pets.nearby(feet),current);
      assert.equal(pets.encounterFor(current,level),offer);
      pets.update(52,far,true,time,weather,level);
      pets.update(.1,feet,compact,nextTime,nextSky,level);
      const visitor=pets.nearby(feet);
      assert.equal(visitor?.id,p.id);
      assert.notEqual(visitor,current);
      assert.equal(pets.encounterFor(current,level),null);
      const second=pets.encounterFor(visitor,level);
      assert.deepEqual(second,roll(p,nextSeed(p,offer.seed),nextTime,nextSky,level));
      assert.equal(second.speciesId,visitor.speciesId);
      const count=released;
      assert.ok(pets.setLock(p.id));
      capture(pets,visitor,second,level,results);
      assert.equal(pets.lockedId,undefined);
      assert.equal(pets.encounterFor(visitor,level),null);
      assert.equal(released-count,3,'geometry, paint and skeleton texture '+p.id);
      assert.equal(pets.group.getObjectByName(p.id),undefined);
      assert.equal(pets.nearby(feet),undefined);
      const edge=feet.clone().add(new Vector3(0,0,7));
      pets.update(2,far,compact,time,weather,level);
      pets.update(32,edge,compact,time,weather,level);
      assert.equal(pets.group.getObjectByName(p.id),undefined,'early return '+p.id);
      pets.update(2,feet,compact,time,weather,level);
      assert.equal(pets.group.getObjectByName(p.id),undefined,'respawn on player '+p.id);
      pets.update(.1,edge,compact,time,weather,level);
      assert.ok(pets.group.getObjectByName(p.id)?.visible,'respawn '+p.id);
      pets.update(.1,feet,compact,time,weather,level);
      const returned=pets.nearby(feet);
      assert.equal(returned?.id,p.id);
      assert.notEqual(returned,visitor);
      assert.equal(pets.encounterFor(visitor,level),null);
      const fresh=pets.encounterFor(returned,level);
      assert.notEqual(fresh.seed,second.seed);
      assert.deepEqual(fresh,roll(p,nextSeed(p,second.seed),time,weather,level));
    }
    assert.ok(shores.size>=10 && elevated.size>=3 && shores.size-elevated.size>=7);
    for(const p of spots)if(aquatic.has(p.speciesId))assert.ok(shores.has(p.id),p.id);
    assert.ok(results.caught>0 && results.fled>0 && results.failed>0);
    assert.equal(results.caught+results.fled,spots.length);
    pets.update(1,new Vector3(0,1000,0));
    assert.equal(pets.group.children.length,1);
    assert.equal(shade.visible,false);
    assert.equal(released,created-3);
    pets.update(1/60,actor.getPlayerPosition());
    pets.dispose();
    assert.equal(released,created);
    assert.equal(pets.group.children.length,0);
    // Discover replay seeds from real anchors, weather and measured water.
    // Replay one sighting of each species through the renderer and capture
    // API, plus a shiny and two successive visitors of the very same species.
    const witnesses=new Map(),swimmers=new Set();
    const throws={caught:0,fled:0,failed:0};
    let shinyWitness,sameSpecies;
    for(let journey=0;journey<512;journey++) {
      const time=TIME_SLOTS[journey%TIME_SLOTS.length];
      for(const p of spots) {
        const weather=weatherAt(p.x,p.z).weather;
        const hit=roll(p,initialSeed(p,journey),time,weather);
        const sample={p,journey,time,weather,hit};
        if(!witnesses.has(hit.speciesId))witnesses.set(hit.speciesId,sample);
        if(hit.shiny)shinyWitness??=sample;
        if(!sameSpecies && roll(p,nextSeed(p,hit.seed),time,weather).speciesId===hit.speciesId)sameSpecies=sample;
      }
      if(witnesses.size===allSpecies.size && sameSpecies && shinyWitness)break;
    }
    assert.deepEqual(new Set(witnesses.keys()),allSpecies);
    assert.ok(shinyWitness && sameSpecies);
    // The world lottery is distinct from a regional survey or a completed
    // trail. Replay a natural daytime butterfly and a different visitor even
    // with the butterfly's dawn trail still active, on the same actual patch.
    const local=weatherAt(glow.x,glow.z).weather;
    const weight=(timeSlot,trackedSpecies)=>fieldEncounterPool(glow.regionId,{
      playerLevel:10,biome:glow.biome,shore:shores.has(glow.id),timeSlot,weather:local,trackedSpecies,
    }).find(entry=>entry.speciesId===glow.speciesId).weight;
    assert.ok(weight('day')>0 && weight('dawn')>weight('day'));
    assert.equal(weight('day',glow.speciesId),4*weight('day'));
    const visitors=[];
    for(const [tracked,wantButterfly] of [[undefined,true],[glow.speciesId,false]]) {
      for(let journey=0;journey<4096;journey++) {
        const hit=roll(glow,initialSeed(glow,journey),'day',local,10,tracked);
        if((hit.speciesId===glow.speciesId)!==wantButterfly)continue;
        visitors.push({p:glow,journey,time:'day',weather:local,tracked,hit});
        break;
      }
    }
    assert.equal(visitors.length,2);
    console.log({compact,glowDay:visitors.map(({journey,tracked,hit})=>({journey,tracked:!!tracked,visitor:hit.speciesId}))});
    for(const sample of new Set([...witnesses.values(),shinyWitness,sameSpecies,...visitors])) {
      const {p,journey,time,weather,hit,tracked}=sample;
      const id=hit.speciesId, feet=centers.get(p.id);
      const visit=new RoamingPets(ground,compact,journey);
      visit.update(.4,feet,compact,time,weather,10,tracked);
      const current=visit.nearby(feet);
      assert.equal(current?.id,p.id,id);
      assert.equal(current.speciesId,id);
      const actual=visit.encounterFor(current,10);
      assert.deepEqual(actual,hit);
      const mesh=visit.group.getObjectByName(p.id);
      maxTriangles=Math.max(maxTriangles,inspectRig(mesh,id));
      verifyGround(mesh,ground);
      const normal=createRoamingModel(id,compact,ground),variant=createRoamingModel(id,compact,ground,true);
      const normal2=createRoamingModel(id,compact,ground);
      const rgb=model=>model.mesh.geometry.attributes.color.array;
      assert.notEqual(rgb(normal),rgb(variant));
      assert.deepEqual(rgb(normal),rgb(normal2));
      assert.notDeepEqual(rgb(normal),rgb(variant));
      assert.deepEqual(mesh.geometry.attributes.color.array,rgb(hit.shiny?variant:normal));
      assert.equal(normal.aquatic,aquatic.has(id));
      normal.dispose();variant.dispose();normal2.dispose();
      if(aquatic.has(id)) {
        assert.ok(shores.has(p.id),p.id);
        sampleSwim(visit,p,feet,ground,time,weather);
        swimmers.add(id);
        visit.update(.4,feet,compact,time,weather,10);
      }
      if(sample===sameSpecies) {
        visit.update(52,far,true,time,weather,10);
        visit.update(.4,feet,compact,time,weather,10);
        const returned=visit.nearby(feet);
        assert.equal(returned?.speciesId,id);
        assert.equal(returned.id,current.id);
        assert.notEqual(returned,current);
        assert.equal(visit.encounterFor(current,10),null);
        assert.deepEqual(visit.encounterFor(returned,10),roll(p,nextSeed(p,hit.seed),time,weather));
      }
      const last=visit.nearby(feet);
      assert.equal(last?.speciesId,id);
      capture(visit,last,visit.encounterFor(last,10),10,throws);
      assert.equal(visit.encounterFor(last,10),null);
      assert.equal(visit.group.getObjectByName(p.id),undefined);
      visit.dispose();
      assert.equal(visit.group.children.length,0);
    }
    assert.ok(throws.caught+throws.fled>=allSpecies.size);
    assert.deepEqual(swimmers,aquatic);
    assert.deepEqual(spots,authored);
    actor.dispose();
    commons.dispose();
    areas.dispose();
    older.dispose();
    groves.dispose();
    terrain.dispose();
    console.log({compact,spots:spots.length,species:witnesses.size,swimmers:swimmers.size,shores:shores.size,elevated:elevated.size,results,landings:spots.length,landmarks:entries.size,maxTriangles,released});
  }
} finally {
  await vite.close();
}
