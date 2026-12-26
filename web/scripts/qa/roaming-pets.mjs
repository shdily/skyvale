// Validate the encounter catalogue, real landmark landings, both terrain
// meshes and the full lifetime of skinned pets without creating a GPU context.
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
const load=path=>vite.ssrLoadModule('/world/'+path+'.ts');
try {
  const { FRONTIER_SITES }=await load('graph/outerRanges');
  const { ROAMING_SPOTS:spots, RoamingPets }=await load('render/RoamingPets');
  const { regionById, rollEncounter, TIME_SLOTS }=await load('rpg/wildEncounter');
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
  const entries=new Set(spots.map(p=>p.siteId));
  assert.equal(spots.length,36);
  assert.equal(new Set(spots.map(p=>p.id)).size,spots.length);
  assert.equal(entries.size,28);
  assert.equal(species.size,26);
  for(const p of spots) {
    assert.ok(sites.has(p.siteId) && Number.isFinite(p.x+p.z+p.facing),p.id);
    const level=regionById(p.regionId)?.requiredLevel;
    assert.ok(level>=1,p.regionId);
    for(const timeSlot of TIME_SLOTS) {
      const options={playerLevel:level,trackedSpecies:p.speciesId,timeSlot};
      assert.equal(rollEncounter(p.regionId,501,options)?.speciesId,p.speciesId,p.id+' '+timeSlot);
      if(level>1)assert.equal(rollEncounter(p.regionId,501,{...options,playerLevel:level-1}),null);
    }
  }

  globalThis.window=new EventTarget();
  globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})
  })};
  for(const compact of [false,true]) {
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const ground=renderedGround(terrain.group);
    const groves=new PineAndCrystalGroves(compact,[],ground,SANCTUARIES,crowdsLodge);
    const older=new FrontierLandmarks(ground,compact),areas=new FarRanges(ground,compact);
    const actor=new GroundTravelController({
      camera:new PerspectiveCamera(49,compact?844/390:16/9,.1,1500),
      domElement:new EventTarget(),reduceMotion:true,visibleGround:ground,
      groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad),
    });
    actor.setExclusions([...older.obstacles,...areas.obstacles]);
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
      pets.update(1/60,feet,compact);
      assert.equal(pets.nearby(feet),spots.find(p=>p.siteId===id),'arrival '+id);
    }

    for(const p of spots) {
      assert.ok(actor.restoreGroundPosition(p.x,p.z,p.facing),'footing '+p.id);
      const feet=actor.getPlayerPosition();
      assert.ok(feet.y>WATER_LEVEL,p.id);
      pets.update(1/60,feet,compact);
      const mesh=pets.group.getObjectByName(p.id);
      assert.ok(mesh?.visible,p.id);
      assert.equal(pets.nearby(feet),p,p.id);
      assert.equal(pets.nearby(feet.clone().add(new Vector3(0,8,0))),undefined,'above '+p.id);
      assert.ok(Math.hypot(mesh.position.x-p.x,mesh.position.z-p.z)>1.5,'sidestep '+p.id);
      assert.equal(shade.count,pets.group.children.filter(m=>m.isSkinnedMesh&&m.visible).length);
      const g=mesh.geometry;
      for(const attr of Object.values(g.attributes))assert.ok(attr.array.every(Number.isFinite),p.id);
      assert.ok(g.index.count>0 && g.index.array.every(i=>i<g.attributes.position.count),p.id);
      assert.ok(g.attributes.skinIndex.array.every(i=>i<mesh.skeleton.bones.length),p.id);
      maxTriangles=Math.max(maxTriangles,g.index.count/3);
      mesh.updateMatrixWorld(true);
      mesh.skeleton.update();
      assert.ok(mesh.skeleton.boneMatrices.every(Number.isFinite),p.id);
      const count=released;
      pets.retire(p.id);
      assert.equal(released-count,3,'geometry, paint and skeleton texture '+p.id);
      assert.equal(pets.group.getObjectByName(p.id),undefined);
      assert.equal(pets.nearby(feet),undefined);
      const edge=feet.clone().add(new Vector3(0,0,7));
      pets.update(34,edge,compact);
      assert.equal(pets.group.getObjectByName(p.id),undefined,'early return '+p.id);
      pets.update(2,feet,compact);
      assert.equal(pets.group.getObjectByName(p.id),undefined,'respawn on player '+p.id);
      pets.update(.1,edge,compact);
      assert.ok(pets.group.getObjectByName(p.id)?.visible,'respawn '+p.id);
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
    areas.dispose();
    older.dispose();
    groves.dispose();
    terrain.dispose();
    console.log({compact,spots:spots.length,species:species.size,landings:entries.size,maxTriangles,released});
  }
} finally {
  await vite.close();
}
