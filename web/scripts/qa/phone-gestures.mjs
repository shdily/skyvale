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
  const {watchPlayInput}=await vite.ssrLoadModule('/world/ui/playInput.ts');
  const orientation=new EventTarget();
  window.matchMedia=()=>orientation;
  globalThis.document=new EventTarget();
  for(const reduceMotion of [false,true]){
    const captures=new Set();
    let rejected,revoked,silent;
    const canvas=Object.assign(new EventTarget(),{
      hasPointerCapture:id=>captures.has(id),
      setPointerCapture(id){
        if(id===rejected)throw new DOMException('Touch ended','NotFoundError');
        if(id!==silent)captures.add(id);
      },
      releasePointerCapture(id){
        captures.delete(id);
        if(id===revoked)throw new DOMException('Capture revoked','NotFoundError');
      },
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
        if(end==='lostpointercapture')captures.delete(first);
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
    // The browser can lose focus without sending either finger's pointerup.
    for(const event of ['blur','pagehide']){
      for(revoked of [10,11]){
        actor.setMoveInput(.2,.8);
        actor.setSprintInput(true);
        fire('pointerdown',10,58);fire('pointerdown',11,253);
        assert.equal(captures.size,2);
        window.dispatchEvent(new Event(event));
        assert(!captures.size);
        assert.equal(actor.pointer,null);
        assert.equal(actor.pinch,null);
        assert.equal(actor.touchMove.lengthSq(),0);
        assert.equal(actor.touchSprint,false);
        fire('pointermove',10,90);fire('pointermove',11,198);
        assert.equal(actor.orbitYaw,origin);
        assert.equal(actor.zoom,selected);
      }
    }
    revoked=undefined;
    for(rejected of [3,4]){
      fire('pointerdown',3,80);
      if(rejected===4){
        fire('pointerdown',4,370);
        assert.equal(actor.pointer,3);
        assert.equal(actor.pinch,null);
        fire('pointerup',3);
      }
      assert(!captures.size);
      fire('pointerdown',8,210);
      assert.equal(actor.pointer,8);
      assert.equal(actor.pinch,null);
      assert(captures.has(8));
      fire('pointerup',8);
      assert(!captures.size);
    }
    rejected=undefined;
    // Some WebViews silently ignore capture once the finger has left.
    // Without a terminal event, the very next touch must still start a pan.
    for(silent of [3,4]){
      fire('pointerdown',3,80);
      if(silent===4) {
        fire('pointerdown',4,370);
        assert.equal(actor.pointer,3);
        assert.equal(actor.pinch,null);
        fire('pointerup',3);
      }
      assert.equal(actor.pointer,null);
      fire('pointerdown',8,210);
      assert.equal(actor.pointer,8);
      assert.equal(actor.pinch,null);
      assert(captures.has(8));
      fire('pointerup',8);
      assert(!captures.size);
    }
    silent=undefined;
    // The WebView can silently drop a drag, then reuse its id with implicit
    // capture already active. A late loss belongs to the previous gesture.
    actor.setMoveInput(0,1);
    for(const next of [5,6]){
      fire('pointerdown',5,300);
      fire('pointermove',5,200);
      captures.clear();
      const yaw=actor.orbitYaw;
      if(next===5)captures.add(next);
      fire('pointerdown',next,500);
      fire('pointermove',next,450);
      assert.ok(Math.abs(actor.orbitYaw-yaw-.2)<1e-6,'new drag used stale coordinates or became a pinch');
      fire('lostpointercapture',5);
      fire('pointermove',next,400);
      assert.ok(Math.abs(actor.orbitYaw-yaw-.4)<1e-6,'late loss cancelled a new drag');
      assert.equal(actor.zoom,selected);
      assert.equal(actor.touchMove.y,1);
      fire('pointerup',next);
      assert(!captures.size);
    }
    // Either pinch contact can disappear between consecutive move events.
    // Only the surviving finger may turn, starting from its latest point.
    for(const lost of [1,2]){
      fire('pointerdown',1,300);
      fire('pointerdown',2,500);
      fire('pointermove',1,320);
      fire('pointermove',2,520);
      const yaw=actor.orbitYaw,zoom=actor.zoom;
      fire('pointerdown',3,680);
      fire('pointermove',3,390);
      assert(!captures.has(3));
      captures.delete(lost);
      if(lost===1)fire('pointermove',lost,720);
      assert.equal(actor.orbitYaw,yaw);
      assert.equal(actor.zoom,zoom,'revoked touch still changed zoom');
      fire('pointermove',3-lost,lost===1?420:220);
      assert.ok(Math.abs(actor.orbitYaw-yaw-.4)<1e-6);
      assert.equal(actor.zoom,zoom);
      assert.equal(actor.touchMove.y,1);
      fire('pointerup',3-lost);
      assert(!captures.size);
    }
    // WorldPage also sees contacts that end on the HUD or start a new
    // action there. They must not leave a phantom pinch on the canvas.
    const stop=watchPlayInput(()=>actor.releaseControls(),id=>actor.syncPointerCapture(id));
    const outside=(type,pointerId)=>window.dispatchEvent(Object.assign(new Event(type),{pointerId}));
    const begin=(id,x)=>{outside('pointerdown',id);fire('pointerdown',id,x);};
    const end=id=>{fire('pointerup',id);outside('pointerup',id);};
    begin(21,300);
    begin(22,500);
    outside('pointerdown',31);
    outside('pointerup',31);
    assert.equal(actor.pointer,21);
    assert.equal(actor.pinch?.id,22);
    end(21);
    const yaw=actor.orbitYaw;
    fire('pointermove',22,470);
    assert.ok(Math.abs(actor.orbitYaw-yaw-.12)<1e-6,'normal release interrupted the other thumb');
    end(22);
    assert(!captures.size);
    for(const type of ['pointerdown','pointerup','pointercancel']){
      begin(21,300);
      begin(22,500);
      captures.clear();
      outside(type,type==='pointerdown'?31:21);
      assert.equal(actor.pointer,null,'stale camera finger after '+type+' outside canvas');
      assert.equal(actor.pinch,null);
      assert.equal(actor.touchMove.y,1);
    }
    for(const interrupt of ['orientationchange','visibilitychange','change']){
      actor.setMoveInput(0,1);
      begin(21,300);
      begin(22,500);
      document.hidden=interrupt==='visibilitychange';
      const target=document.hidden?document:interrupt==='change'?orientation:window;
      target.dispatchEvent(new Event(interrupt));
      document.hidden=false;
      assert(!captures.size);
      assert.equal(actor.touchMove.lengthSq(),0);
      assert.equal(actor.pointer,null);
      assert.equal(actor.pinch,null);
    }
    stop();
    actor.placeAt(-22.35,40.5,origin);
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
    // Very slow swipes may cross the tap threshold over multiple events.
    actor.placeAt(-22.35,40.5,0);
    fire('pointerdown',13,620);
    fire('pointermove',13,619);
    fire('pointermove',13,618);
    assert.equal(actor.orbitYaw,0);
    fire('pointermove',13,617);
    assert.ok(Math.abs(actor.orbitYaw-.012)<1e-6);
    fire('pointerup',13);
    // A 20 Hz stream of direct touch turns while walking at 60 Hz used to
    // snap the follow spring on every third frame and freeze the next two.
    actor.usePhoneCamera();
    actor.placeAt(-22.35,40.5,0);
    actor.setMoveInput(0,1);
    for(let i=0;i<48;i++)actor.update(1/60);
    const deltas=[];
    fire('pointerdown',14,620);
    for(let i=1;i<=72;i++){
      if(i%3===0)fire('pointermove',14,620-i);
      const previous=camera.position.clone();
      actor.update(1/60);
      deltas.push(previous.distanceTo(camera.position));
      assert.ok(Math.abs(actor.orbitYaw-.012*Math.floor(i/3))<1e-6);
    }
    fire('pointerup',14);
    const stepRange=[Math.min(...deltas),Math.max(...deltas)];
    assert.ok(stepRange[0]>.07 && stepRange[1]<.16,JSON.stringify(stepRange));
    // Starting in portrait should not replace the landscape composition.
    // The first few steps restore walking distance without fighting a drag.
    for(const pan of [false,true]) {
      actor.placeAt(-22.35,40.5,0);
      actor.setCameraView(.14,10.1);
      actor.frameHallEntrance(-.15,9.7,true);
      actor.usePhoneCamera();
      assert.equal(actor.zoom,9.7);
      if(pan)actor.lookBy(0,20);
      const pitch=actor.tilt;
      actor.setMoveInput(0,1);
      for(let i=0;i<160;i++){
        const before=actor.zoom;
        actor.update(1/60);
        assert.ok(actor.zoom<=before+.0001 && before-actor.zoom<.1);
      }
      assert.ok(Math.abs(actor.zoom-selected)<1e-5);
      assert.ok(Math.abs(actor.tilt-(pan?pitch:.14))<1e-5);
    }
    actor.dispose();
    report.push({reduceMotion,selected,gestures:8,blur:true,pagehide:true,captureFailures:4,revocations:4,
      dragRestarts:2,pinchRecoveries:2,outsideReleases:3,displayInterruptions:3,restore:true,stepRange});
  }
  console.log(report);
}finally{
  await vite.close();
  await writeFile(out,JSON.stringify(report,null,2));
}
