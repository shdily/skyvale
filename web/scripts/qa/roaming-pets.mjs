// Validate the encounter catalogue, real landmark landings, both terrain
// meshes and the full lifetime of skinned pets without creating a GPU context.
import assert from 'node:assert/strict';
import { BufferGeometry, Color, Group, Mesh, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
const load=path=>vite.ssrLoadModule('/world/'+path+'.ts');
try {
  const { FRONTIER_SITES }=await load('graph/outerRanges');
  const { ROAMING_SPOTS:spots, RoamingPets }=await load('render/RoamingPets');
  const { regionById, rollEncounter, TIME_SLOTS, availableIn, wildSky, speciesSlot, encounterOdds,
    ENCOUNTER_REGIONS, WILD_WEATHER_LABELS, SHINY_DENOMINATOR }=await load('rpg/wildEncounter');
  const { EXPANDED_SPECIES }=await load('rpg/petStats');
  const { weatherAt }=await load('render/regionalSky');
  const { trailSlot, readTrail }=await load('rpg/fieldTrail');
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

  const species=new Set(spots.map(p=>p.speciesId));
  const sites=new Map(FRONTIER_SITES.map(s=>[s.id,s]));
  const entries=new Set(spots.filter(p=>sites.has(p.siteId)).map(p=>p.siteId));
  const climates=['clear','sunset','rain','snow','storm'];
  const skies=new Set(), hours=new Map();
  assert.equal(spots.length,68);
  assert.equal(new Set(spots.map(p=>p.id)).size,spots.length);
  assert.equal(entries.size,28);
  assert.equal(species.size,51);
  assert.deepEqual(species,new Set(EXPANDED_SPECIES.map(s=>s.id)));
  assert.equal(new Set(spots.map(p=>p.biome)).size,7);
  assert.ok(spots.some(p=>p.id==='glow-cap:mist-butterfly'));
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
      }
    }
  }
  assert.deepEqual(skies,new Set(Object.keys(WILD_WEATHER_LABELS)));
  assert.equal(readTrail({speciesId:'mist-butterfly',timeSlot:'dawn',steps:10}).steps,10);
  assert.equal(readTrail({speciesId:'mist-butterfly',timeSlot:'dawn',weather:'unknown',steps:10}),undefined);
  for(const region of ENCOUNTER_REGIONS)for(const time of TIME_SLOTS)for(const weather of climates){
    const odds=encounterOdds(region.id,time,weather);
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
      const one=rollEncounter(region.id,Math.imul(2654435761,i),options);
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
    const pets=new RoamingPets(ground,compact);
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

    for(const id of entries) {
      const site=sites.get(id);
      assert.ok(actor.placeNear(site.x,site.z,4,site.yaw),id);
      const feet=actor.getPlayerPosition();
      pets.update(1/60,feet,compact,'day',weatherAt(feet.x,feet.z).weather);
      assert.equal(pets.nearby(feet),spots.find(p=>p.siteId===id),'arrival '+id);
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
      pets.update(1/60,fromBook,compact,time,sky,level);
      assert.equal(pets.nearby(fromBook),p,'book interaction '+p.id);
      const observation=pets.observe(fromBook,camera);
      assert.equal(observation?.spot,p,'project '+p.id);
      assert.ok(pets.setLock(p.id));
      assert.equal(pets.lockedId,p.id);
      pets.setSneaking(true);
      assert.ok(pets.sneaking);
      const offer=pets.encounterFor(p,level);
      assert.equal(observation.individual,offer);
      assert.equal(offer.speciesId,p.speciesId);
      assert.deepEqual(offer,rollEncounter(p.regionId,offer.seed,{trackedSpecies:p.speciesId,playerLevel:level,timeSlot:time,weather:sky}));
      assert.equal(pets.encounterFor(p,level-1),null);
      pets.setSneaking(false);
      pets.setLock();
      assert.ok(actor.restoreGroundPosition(p.x,p.z,p.facing),'footing '+p.id);
      const feet=actor.getPlayerPosition();
      assert.ok(feet.y>WATER_LEVEL,p.id);
      if(p.speciesId==='mist-butterfly') {
        pets.update(1/60,feet,compact,'day');
        assert.equal(pets.group.getObjectByName(p.id),undefined,'daytime butterfly');
      }
      if(p.skies){
        const excluded=climates.find(key=>!p.skies.includes(wildSky(time,key)));
        assert.ok(excluded);
        pets.update(1/60,feet,compact,time,excluded,level);
        assert.equal(pets.encounterFor(p,level),null);
        assert.equal(pets.group.getObjectByName(p.id),undefined);
      }
      pets.update(1/60,feet,compact,time,weather,level);
      const mesh=pets.group.getObjectByName(p.id);
      assert.ok(mesh?.visible,p.id);
      assert.equal(pets.nearby(feet),p,p.id);
      assert.equal(pets.nearby(feet.clone().add(new Vector3(0,8,0))),undefined,'above '+p.id);
      assert.ok(Math.hypot(mesh.position.x-p.x,mesh.position.z-p.z)>1.5,'sidestep '+p.id);
      assert.equal(shade.count,pets.group.children.filter(m=>m.isSkinnedMesh&&m.visible).length);
      const g=mesh.geometry;
      const normal=createRoamingModel(p.speciesId,compact,ground),variant=createRoamingModel(p.speciesId,compact,ground,true);
      const normal2=createRoamingModel(p.speciesId,compact,ground);
      assert.notEqual(normal.mesh.geometry.attributes.color.array,variant.mesh.geometry.attributes.color.array);
      assert.deepEqual(normal.mesh.geometry.attributes.color.array,normal2.mesh.geometry.attributes.color.array);
      assert.notDeepEqual(normal.mesh.geometry.attributes.color.array,variant.mesh.geometry.attributes.color.array);
      normal.dispose();variant.dispose();normal2.dispose();
      for(const attr of Object.values(g.attributes))assert.ok(attr.array.every(Number.isFinite),p.id);
      assert.ok(g.index.count>0 && g.index.array.every(i=>i<g.attributes.position.count),p.id);
      assert.ok(g.attributes.skinIndex.array.every(i=>i<mesh.skeleton.bones.length),p.id);
      maxTriangles=Math.max(maxTriangles,g.index.count/3);
      mesh.updateMatrixWorld(true);
      mesh.skeleton.update();
      assert.ok(mesh.skeleton.boneMatrices.every(Number.isFinite),p.id);
      const count=released;
      assert.ok(pets.setLock(p.id));
      pets.retire(p.id);
      assert.equal(pets.lockedId,undefined);
      assert.equal(pets.encounterFor(p,level),null);
      assert.equal(released-count,3,'geometry, paint and skeleton texture '+p.id);
      assert.equal(pets.group.getObjectByName(p.id),undefined);
      assert.equal(pets.nearby(feet),undefined);
      const edge=feet.clone().add(new Vector3(0,0,7));
      pets.update(2,feet.clone().add(new Vector3(0,0,100)),compact,time,weather);
      pets.update(32,edge,compact,time,weather);
      assert.equal(pets.group.getObjectByName(p.id),undefined,'early return '+p.id);
      pets.update(2,feet,compact,time,weather);
      assert.equal(pets.group.getObjectByName(p.id),undefined,'respawn on player '+p.id);
      pets.update(.1,edge,compact,time,weather);
      assert.ok(pets.group.getObjectByName(p.id)?.visible,'respawn '+p.id);
      pets.update(.1,feet,compact,time,weather,level);
      assert.notEqual(pets.encounterFor(p,level)?.seed,offer.seed);
    }
    pets.update(1,new Vector3(0,1000,0));
    assert.equal(pets.group.children.length,1);
    assert.equal(shade.visible,false);
    assert.equal(released,created-3);
    pets.update(1/60,actor.getPlayerPosition());
    pets.dispose();
    assert.equal(released,created);
    assert.equal(pets.group.children.length,0);
    actor.dispose();
    commons.dispose();
    areas.dispose();
    older.dispose();
    groves.dispose();
    terrain.dispose();
    console.log({compact,spots:spots.length,species:species.size,landings:spots.length,landmarks:entries.size,maxTriangles,released});
  }
} finally {
  await vite.close();
}
