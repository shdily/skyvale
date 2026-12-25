// Camera distances here are measured in world units. Use phone-framing.mjs
// for projected model height, real touch events and GPU presentation.
import * as THREE from 'three';
import {createWorldServer} from './world-test-server.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const out=process.argv[2];
assert(out);
const vite=await createWorldServer();
globalThis.window=new EventTarget();
const report=[];
try{
  const {GroundTravelController}=await vite.ssrLoadModule('/world/render/GroundTravelController.ts');
  for(const reduceMotion of [false,true]){
    const captures=new Set();
    const canvas=Object.assign(new EventTarget(),{
      hasPointerCapture:id=>captures.has(id),
      setPointerCapture:id=>captures.add(id),
      releasePointerCapture:id=>captures.delete(id),
    });
    const camera=new THREE.PerspectiveCamera(46,844/390,.5,1500);
    const actor=new GroundTravelController({camera,domElement:canvas,reduceMotion,visibleGround:()=>0});
    const fire=(type,pointerId,clientX=0,clientY=100,pointerType='touch')=>{
      const e=Object.assign(new Event(type),{pointerId,clientX,clientY,pointerType,button:0});
      canvas.dispatchEvent(e);
    };
    assert.equal(actor.zoom,10.1);
    actor.usePhoneCamera();
    const selected=actor.zoom;
    assert(selected<8&&selected>6);
    const origin=actor.orbitYaw;
    for(const end of ['pointerup','pointercancel','lostpointercapture']){
      for(const first of [1,2]){
        actor.setCameraView(.19,selected);
        actor.setMoveInput(0,1);
        fire('pointerdown',1,315);fire('pointerdown',2,515);
        fire('pointermove',2,425);
        assert.equal(actor.zoom,11);
        fire('pointermove',2,726);
        assert(actor.zoom>=5.2&&actor.zoom<selected);
        fire('pointermove',2,515);
        assert(Math.abs(actor.zoom-selected)<1e-6);
        fire(end,first);
        fire('pointermove',3-first,first===1?515:315);
        assert.equal(actor.orbitYaw,origin);
        assert.equal(actor.touchMove.y,1);
        fire('pointerup',3-first);
        assert(!captures.size);
        actor.setMoveInput(0,0);
      }
    }
    fire('pointerdown',10,58);fire('pointerdown',11,253);
    actor.releaseControls();
    assert(!captures.size);
    fire('pointermove',10,90);
    assert.equal(actor.orbitYaw,origin);
    fire('pointerdown',12,518);fire('pointermove',12,435);
    assert(Math.abs(actor.orbitYaw-origin)>.2);
    fire('pointerup',12);
    actor.setCameraView(.32,8.4);
    actor.frameHallEntrance();
    assert.equal(actor.zoom,5.7);
    actor.placeAt(-22.2,7.3);
    assert.equal(actor.zoom,8.4);
    assert.equal(actor.tilt,.32);
    actor.update(.016);
    assert(camera.position.toArray().every(Number.isFinite));
    actor.dispose();
    report.push({reduceMotion,selected,gestures:6,blur:true,restore:true});
  }
  console.log(report);
}finally{
  await vite.close();
  await writeFile(out,JSON.stringify(report,null,2));
}
