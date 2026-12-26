// Check the terrain as seen by the player, including the lower resolution
// mesh. Use real controller input in both directions along every new trail.
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
const load=path=>vite.ssrLoadModule('/world/'+path+'.ts');
try {
  const {FAR_SITES,FRONTIER_TRAILS,FRONTIER_BOUNDS}=await load('graph/outerRanges');
  const {FarRanges}=await load('render/FarRanges');
  const {FrontierLandmarks}=await load('render/FrontierLandmarks');
  const {GroundTravelController}=await load('render/GroundTravelController');
  const {MacroContinentTerrain,PineAndCrystalGroves,WATER_LEVEL}=await load('render/macroTerrain');
  const {SANCTUARIES}=await load('rpg/sanctuaries');
  const {crowdsLodge}=await load('render/lodgeSites');
  const {computeLook}=await load('render/look');
  const {renderedGround}=await load('render/renderedGround');
  globalThis.window=new EventTarget();
  globalThis.document={createElementNS:()=>new EventTarget(),createElement:()=>({
    getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})
  })};
  assert.equal(FAR_SITES.length,8);
  for(const compact of [true,false]){
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const visibleGround=renderedGround(terrain.group);
    const groves=new PineAndCrystalGroves(compact,[],visibleGround,SANCTUARIES,crowdsLodge);
    const older=new FrontierLandmarks(visibleGround,compact);
    const areas=new FarRanges(visibleGround,compact);
    const camera=new PerspectiveCamera(49,compact?844/390:16/9,.1,1500);
    const domElement=Object.assign(new EventTarget(),{setPointerCapture(){},hasPointerCapture(){return false;}});
    const actor=new GroundTravelController({camera,domElement,reduceMotion:true,
      visibleGround,groveTop:(x,z,pad)=>groves.obstacleTop(x,z,pad)});
    if(compact)actor.usePhoneCamera();
    actor.setExclusions([...older.obstacles,...areas.obstacles]);
    let frames=0,maxDraws=0,maxTriangles=0,distance=0,disposals=0,allocations=0;
    function traverse([x,z],[a,b],ride,label) {
      const dx=a-x,dz=b-z,span=Math.hypot(dx,dz);
      actor.setRiding(false);
      assert.ok(actor.restoreGroundPosition(x,z,Math.atan2(-dx,-dz)),label+' start');
      const dt=ride?1/24:1/60;
      actor.setSpeedMultiplier(ride?1.65:1);
      assert.ok(actor.setRiding(ride));
      actor.setMoveInput(0,1);
      actor.setSprintInput(ride);
      for(let i=0;i<3600;i++){
        actor.update(dt);
        frames++;
        const p=actor.getPlayerPosition();
        assert.ok(Number.isFinite(p.y) && p.y>WATER_LEVEL,label+' submerged '+p.toArray());
        if(Math.hypot(a-p.x,b-p.z)<(ride?1.3:.5)){distance+=span;return;}
      }
      assert.fail(label+' stopped '+actor.getPlayerPosition().toArray());
    }
    for(const s of FAR_SITES){
      const route=FRONTIER_TRAILS.find(line=>line.at(-1)[0]===s.x && line.at(-1)[1]===s.z);
      assert.ok(route,s.id+' not connected');
      assert.ok(s.z>=FRONTIER_BOUNDS.minZ && s.z<=FRONTIER_BOUNDS.maxZ);
      for(let i=1;i<route.length;i++){
        traverse(route[i-1],route[i],false,s.id+' walk '+i);
        traverse(route[i],route[i-1],true,s.id+' sprint '+i);
      }
      actor.setRiding(false);
      assert.ok(actor.placeNear(s.x,s.z,4,s.yaw),s.id);
      actor.frameHallEntrance(s.tilt,s.zoom);
      const feet=actor.getPlayerPosition().clone();
      assert.ok(Math.hypot(feet.x-s.x,feet.z-s.z)<=4 && Math.abs(feet.y-s.y)<.5,s.id+' arrival');
      assert.ok(camera.position.y>visibleGround(camera.position.x,camera.position.z)+.2,s.id+' lens');
      assert.ok(actor.restoreGroundPosition(feet.x,feet.z,s.yaw),s.id+' reload');
      assert.equal(areas.group.children.length,0);
      areas.update(.1,feet);
      const frame=areas.group.getObjectByName(s.name);
      assert.ok(frame?.visible,s.id);
      let draws=0,triangles=0;
      areas.group.traverse(o=>{
        if(!o.isMesh)return;
        allocations++;
        o.geometry.addEventListener('dispose',()=>disposals++);
        if(o.parent!==frame)return;
        draws++;
        triangles+=o.geometry.index.count/3;
        assert.ok(Number.isFinite(o.geometry.boundingSphere.radius),o.name);
      });
      assert.ok(draws>0 && draws<=5,s.id+' draws '+draws);
      assert.ok(triangles<(compact?26000:32000),s.id+' triangles '+triangles);
      maxDraws=Math.max(draws,maxDraws);
      maxTriangles=Math.max(triangles,maxTriangles);
      const pose=()=>{
        frame.updateMatrixWorld(true);
        return frame.children.map(o=>[...o.matrixWorld.elements,o.geometry.attributes.position.version]);
      };
      const before=pose();
      areas.update(0,feet);
      assert.deepEqual(pose(),before,s.id+' reduced motion');
      if(draws>1) {
        areas.update(.7,feet);
        assert.notDeepEqual(pose(),before,s.id+' motion');
      }
      if(s.id==='ice-arch')traverse([s.x,s.z],[s.x,s.z-28],true,'ice passage');
      if(s.id==='lotus-bay')assert.ok(visibleGround(s.x,s.z+16.6)<WATER_LEVEL-.32,'flower in bank');
      areas.update(.1,new Vector3());
      assert.equal(areas.group.children.length,0);
      assert.equal(allocations,disposals);
    }
    for(const b of areas.obstacles)assert.ok(!actor.isFree(b.x,b.z),'walk through '+[b.x,b.z]);
    // A long establishing shot must not jump straight to the 11 m wheel
    // limit on a small pinch. Walking away should recover the saved view.
    const vista=FAR_SITES.find(s=>s.id==='polar-orbit');
    const arrive=()=>{
      assert.ok(actor.placeNear(vista.x,vista.z,4,vista.yaw));
      actor.frameHallEntrance(vista.tilt,vista.zoom);
    };
    const range=()=>camera.position.distanceTo(actor.getPlayerPosition());
    arrive();
    assert.ok(range()>19);
    actor.setMoveInput(0,1);
    actor.setSprintInput(false);
    actor.setSpeedMultiplier(1);
    while(actor.getPlayerPosition().z>vista.z-11){
      const start=actor.getPlayerPosition().z,previous=range();
      actor.update(1/60);
      assert.ok(actor.getPlayerPosition().z<start && Math.abs(previous-range())<.5,'departure');
    }
    assert.ok(range()<11);
    actor.setMoveInput(0,0);
    arrive();
    const touch=(type,pointerId,clientX)=>domElement.dispatchEvent(Object.assign(new Event(type),{
      pointerType:'touch',button:0,pointerId,clientX,clientY:135,
    }));
    const start=range();
    touch('pointerdown',1,200);touch('pointerdown',2,400);
    touch('pointermove',2,403);actor.update(1/60);
    assert.ok(range()<start && range()>start-.6,'pinch jump');
    touch('pointerup',2,403);touch('pointerup',1,200);
    console.log({compact,frames,metres:Math.round(distance),maxDraws,maxTriangles,disposals});
    areas.dispose();older.dispose();groves.dispose();terrain.dispose();actor.dispose();
  }
}finally{await vite.close();}
