// Check the visible terrain triangles in both detail levels, including
// animation after WorldPage has frozen the settlement's static transforms.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite=await createWorldServer();
const load=id=>vite.ssrLoadModule('/world/render/'+id+'.ts');
const shops=['听风花车','风车花坛','白汀画架','草木茶摊','暮岩造船台','潮汐晶箱'];
const boats=['晨汐帆船','收网渔船'];
const animated=['纸风车',...boats,'镜湖天鹅'];
const names=[...shops,...animated,'镜湖睡莲','白汀藤桥'];
const all={isSphereVisible:()=>true};
const point=new THREE.Vector3();
function vertices(mesh,inspect,stride=1) {
  const pos=mesh.geometry.attributes.position;
  for(let i=0;i<pos.count;i+=stride)inspect(point.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld));
}

try {
  const {AdventureCommons}=await load('AdventureCommons');
  const {GroundTravelController}=await load('GroundTravelController');
  const {MacroContinentTerrain,WATER_LEVEL}=await load('macroTerrain');
  const {renderedGround}=await load('renderedGround');
  const {ADVENTURE_CAMPS}=await load('adventureLocations');
  const {BRIDGE_Z,RAIL_OFFSET}=await load('rainBridge');
  const {computeLook}=await load('look');
  globalThis.window=new EventTarget();
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){}
  })})};
  for(const compact of [false,true]){
    const land=new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
    const floor=renderedGround(land.group);
    const camp=new AdventureCommons(floor,compact);
    const camera=new THREE.PerspectiveCamera(49,2,.1,1600);
    const actor=new GroundTravelController({camera,domElement:new EventTarget(),reduceMotion:true,
      visibleGround:(x,z)=>camp.lane.heightAt(x,z,floor(x,z))});
    actor.setExclusions(camp.obstacles);
    camp.group.updateMatrixWorld(true);
    camp.group.traverse(obj=>{if(!obj.userData.dynamicMatrix)obj.matrixAutoUpdate=false;});
    const mesh=name=>camp.group.getObjectByName(name);
    const props=names.map(mesh);
    const footings=camp.obstacles.filter(o=>o.footing);
    assert.equal(footings.length,12);
    let triangles=0,released=0,paints=0;
    for(const [i,m] of props.entries()){
      assert.ok(m?.isMesh,names[i]);
      assert.equal(m.matrixAutoUpdate,animated.includes(m.name),m.name);
      assert.equal(m.castShadow,!compact,m.name);
      assert.equal(m.material,props[0].material);
      assert.ok(m.geometry.index.count>60);
      triangles+=m.geometry.index.count/3;
      m.geometry.addEventListener('dispose',()=>released++);
    }
    assert.ok(triangles<=(compact?17500:25000));
    props[0].material.addEventListener('dispose',()=>paints++);
    for(const id of shops) {
      const m=mesh(id);
      let lowest=Infinity;
      vertices(m,({x,y,z})=>{
        lowest=Math.min(lowest,y-floor(x,z));
        assert.ok(!actor.isFree(x,z,null,y,.005),id+' unblocked geometry');
      });
      assert.ok(lowest<=0 && lowest>-.095,id+' footing '+lowest);
    }
    for(const {x,z} of Object.values(ADVENTURE_CAMPS)){
      for(let d=0;d<=9;d+=.25)assert.ok(actor.isFree(x,z-d),'camp lane '+[x,z-d]);
    }
    vertices(mesh('白汀藤桥'),({z})=>assert.ok(Math.abs(z-BRIDGE_Z)>RAIL_OFFSET));
    vertices(mesh('镜湖睡莲'),({x,y,z})=>assert.ok(floor(x,z)<WATER_LEVEL && y>WATER_LEVEL));
    const initial=props.map(m=>m.matrixWorld.clone());
    // Sample a complete circuit of the swimming pair and several turns of the wheel.
    for(let frame=0;frame<130;frame++){
      camp.update(all,compact,.5);
      camp.group.updateMatrixWorld();
      vertices(mesh('镜湖天鹅'),({x,z})=>assert.ok(floor(x,z)<WATER_LEVEL-.4),20);
      vertices(mesh('纸风车'),({x,y,z})=>assert.ok(!actor.isFree(x,z,null,y,.01),'blade'));
      for(const id of boats){
        const m=mesh(id),{x,y,z}=m.position;
        assert.ok(Math.abs(y-WATER_LEVEL)<.05);
        assert.ok(floor(x,z)<WATER_LEVEL-1);
        assert.ok(!actor.isFree(x,z,null,y+1,.01));
        assert.ok(actor.isFree(x,z,null,y+11,.01));
      }
    }
    for(const [i,m] of props.entries())assert.equal(!m.matrixWorld.equals(initial[i]),animated.includes(m.name),m.name);
    const still=props.map(m=>m.matrixWorld.clone());
    camp.update(all,compact,0);
    camp.group.updateMatrixWorld();
    props.forEach((m,i)=>assert.ok(still[i].equals(m.matrixWorld)));
    camp.update({isSphereVisible:()=>false},compact,.01);
    assert.ok(props.every(m=>!m.visible));
    camp.dispose();
    camp.dispose();
    assert.equal(released,props.length);
    assert.equal(paints,1);
    assert.equal(camp.group.children.length,0);
    actor.dispose();
    land.dispose();
    console.log({compact,triangles,draws:props.length,footings:footings.length,released});
  }
} finally {await vite.close();}
