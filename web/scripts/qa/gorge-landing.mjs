// Vary the release frame across the three canyon lips. Near a ledge one
// additional rendered frame used to select a landing inside the rock.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createWorldServer} from './world-test-server.mjs';
import * as THREE from 'three';
const file=process.argv[2];
assert(file);
const vite=await createWorldServer();
const load=file=>vite.ssrLoadModule('/world/'+file+'.ts');
const result={rows:[],checks:0,rays:0,grids:[],errors:[]};
const check=(ok,...where)=>{result.checks++;if(!ok)result.errors.push(where)};
try{
  const {MacroContinentTerrain}=await load('render/macroTerrain');
  const {computeLook}=await load('render/look');
  const {renderedGround}=await load('render/renderedGround');
  const {GorgeRockRims}=await load('render/GorgeRockRims');
  const {ExpeditionVistas}=await load('render/ExpeditionVistas');
  const {EXPEDITION_PLACES}=await load('graph/expeditionLayout');
  const {GroundTravelController}=await load('render/GroundTravelController');
  globalThis.window=new EventTarget();
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){}
  })})};
  for(const compact of [false,true]){
    const terrain=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const visibleGround=renderedGround(terrain.group);
    const rocks=new GorgeRockRims(visibleGround,compact);
    const views=new ExpeditionVistas(EXPEDITION_PLACES,visibleGround);
    rocks.group.updateMatrixWorld(true);
    const floor=(x,z)=>rocks.surface.heightAt(x,z);
    const ray=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0),0,350);
    const down=(x,z)=>{
      ray.ray.origin.set(x,230,z);
      result.rays++;
      return ray.intersectObject(rocks.group,true)[0]?.point.y??-Infinity;
    };
    const camera=new THREE.PerspectiveCamera(46,844/390,.5,1500);
    const make=()=>{const c=new GroundTravelController({camera,domElement:new EventTarget(),
      reduceMotion:true,visibleGround,rockSurface:floor});
      c.setEnabled(true);c.usePhoneCamera();c.setExclusions([...rocks.obstacles,...views.obstacles]);
      return c;};
    const saved=make();
    const x=-59.55,z=202.21, h=down(x,z),foot=visibleGround(x,z),shelf=floor(x,z);
    check(h>foot+5&&Math.abs(h-shelf)<.65,'ray mismatch',compact,foot,h,shelf);
    check(!saved.restoreGroundPosition(x,z,.28),'accepted buried checkpoint',compact);
    const back=saved.outdoorLanding(x,z,.28);
    check(back && saved.restoreGroundPosition(back.x,back.z,.28),'invalid return',compact);
    result.grids.push({compact,h,foot,shelf,back,bytes:rocks.surface.shelves.reduce((n,s)=>n+s.heights.byteLength,0)});
    const checkpoint=new THREE.Vector3(),boots=new THREE.Vector3();
    for(const place of EXPEDITION_PLACES){
      const {id,x,z,arrivalYaw}=place;
      for(const [fps,seconds] of [
        ...[1.84,2.04,2.2,2.32,2.46,2.56,2.62,2.7,2.79,2.9,3,3.33,3.7,4.3,0].map(s=>[60,s]),
        ...[2.42,2.66,2.85,3.3,0].map(s=>[24,s])
      ]){
        const rider=make();
        assert(rider.placeNear(x,z,4,arrivalYaw),id);
        assert(rider.startGlide(28),id);
        let frame=0,flight=0,priorEnergy=rider.stamina;
        const row={id,compact,fps,seconds};
        while(rider.gliding){
          if(seconds && frame===Math.round(seconds*fps))rider.landGlide();
          if(rider.landing && !row.descent) row.descent=rider.getPlayerPosition().toArray();
          rider.update(1/fps);
          if(!rider.landing)flight++;
          check(rider.stamina<=priorEnergy+.00001,'gained stamina in flight',row);
          priorEnergy=rider.stamina;
          assert(++frame<fps*55,id+' landing timeout');
          if(frame%17===0){
            const p=rider.getVisualPlayerPosition(boots);
            const top=floor(p.x,p.z);
            if(p.y<top-.4)check(false,'under slab',row,frame,p.toArray(),top);
            rider.getCheckpointPosition(checkpoint);
            check(saved.restoreGroundPosition(checkpoint.x,checkpoint.z,arrivalYaw),'airborne save',row);
          }
        }
        camera.updateMatrixWorld(true);
        row.touchdown=frame/fps;row.duration=flight/fps;
        row.stamina=rider.stamina;
        const p=rider.getVisualPlayerPosition(boots);
        row.feet=p.toArray();
        check(row.descent && Math.hypot(p.x-row.descent[0],p.z-row.descent[2])<.001,'drifting during descent',row);
        const bed=down(p.x,p.z);
        row.shelf=Number.isFinite(bed)?bed:null;
        check(p.y>=bed-.08,'buried',row);
        if(!seconds) check(row.stamina===0&&row.duration>=25.4,'stamina',row);
        rider.update(.04);
        check(rider.stamina>=row.stamina,'recovery',row);
        camera.updateMatrixWorld(true);
        const eye=camera.position;
        row.arm=eye.distanceTo(p);
        row.camera=eye.toArray();
        const head=p.clone();head.y+=1.94;
        const headY=head.project(camera).y,footY=p.clone().project(camera).y;
        row.height=(headY-footY)*.5;
        if (row.arm<=4 || row.height<=.22 || row.height>=.42) {
          row.logical=rider.getPlayerPosition().toArray();
          row.orbit=[rider.orbitYaw,rider.tilt,rider.zoom];
          row.immersion=rider.immersion;
          row.profile=Array.from({length:24},(_,i)=>{
            const at=rider.pivot.clone().addScaledVector(rider.cameraOffset,(i+1)/24);
            return [+at.y.toFixed(2),+rider.visibleGround(at.x,at.z).toFixed(2),+rider.cameraFloor(at).toFixed(2),
              rider.isFree(at.x,at.z,null,at.y)?1:0,rider.cameraPathBlocked((i+1)/24)?1:0];
          });
        }
        check(headY<1&&footY> -1 && row.arm>4 && row.height>.22 && row.height<.42,'frame',row);
        check(eye.y>down(eye.x,eye.z),'lens in stone',row);
        result.rows.push(row);
        rider.dispose();
      }
    }
    saved.dispose();views.dispose();rocks.dispose();terrain.dispose();
    console.log(compact,result.rows.length,result.rays,result.errors.length);
  }
  assert.equal(result.errors.length,0);
}finally{
  await writeFile(file,JSON.stringify(result));
  await vite.close();
}
