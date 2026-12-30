// Run from web/ with node --single-threaded scripts/qa/festival-jump.mjs.
// Exercise the production controller without WebGL or a browser.
import assert from 'node:assert/strict';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { createWorldServer } from './world-test-server.mjs';

const vite = await createWorldServer();
globalThis.window = new EventTarget();
const bounds = { minX:-59, maxX:59, minZ:-26, maxZ:99 };
const room = {
  bounds, heightAt:()=>0,
  // Low tops may clear a camera. Jumping must still respect the footprint.
  exclusions:[
    { x:-12, z:32, radius:4, footing:{ halfX:3, halfZ:.6 }, top:.1 },
    { x:0, z:32, radius:1.2, top:.1 },
  ],
  isWalkable:(x,z)=>Math.abs(x-12)>=2 || Math.abs(z-32)>=1,
};
const castle = { ...room, allowJump:true };
const report = [];
try {
  const { GroundTravelController } = await vite.ssrLoadModule('/world/render/GroundTravelController.ts');
  const { pinkTravel } = await vite.ssrLoadModule('/world/festival/pinkTravel.ts');
  const { pinkHallTravel } = await vite.ssrLoadModule('/world/festival/pinkHallTravel.ts');
  const { createPinkGallery } = await vite.ssrLoadModule('/world/festival/pinkGallery.ts');
  const { sites,shops,nearestSite,DRUM,DANCE,PRINCE,FOUNTAIN,GATE,CANAL,POST,CAROUSEL,MOON,
    PALACE,HALL_GATE,BALL,THRONE,WEST,EAST } =
    await vite.ssrLoadModule('/world/festival/pinkRules.ts');
  assert.deepEqual(pinkTravel.bounds,bounds);
  assert.deepEqual(pinkHallTravel.bounds,{minX:-21,maxX:21,minZ:-30,maxZ:24});
  assert.equal(shops.length,8);
  assert.equal(sites.length,23);
  // Check both mirrored meshes, independently of the movement simulation.
  const ray = new Raycaster(new Vector3(),new Vector3(0,-1,0));
  for (const compact of [false,true]) {
    const gallery=createPinkGallery(compact);
    gallery.updateMatrixWorld(true);
    const surface = (x,z,expected) => {
      ray.ray.origin.set(x,8,z);
      const hit=ray.intersectObject(gallery,true)[0];
      assert.ok(hit && Math.abs(hit.point.y-expected)<1e-5,'missing gallery surface at '+[x,z]);
      assert.equal(pinkHallTravel.heightAt(x,z),expected);
    };
    for (const side of [-1,1]) {
      for (let n=0;n<30;n++) surface(side*16,-7-(n+.5)/3,(n+1)*.15);
      surface(side*13.6,-24,4.5);
    }
    gallery.children[0].traverse(obj=>{obj.geometry?.dispose();obj.material?.dispose();});
  }
  for (const reduceMotion of [false,true]) for (const hz of [30,60,120]) {
    const camera = new PerspectiveCamera(49,844/390,.1,1800);
    const captures = new Set();
    const canvas = Object.assign(new EventTarget(), {
      setPointerCapture:id=>captures.add(id), hasPointerCapture:id=>captures.has(id),
      releasePointerCapture:id=>captures.delete(id),
    });
    const touch = (type,clientX) => canvas.dispatchEvent(Object.assign(new Event(type),
      {pointerType:'touch',button:0,pointerId:4,clientX,clientY:120}));
    let outsideReads = 0;
    const actor = new GroundTravelController({camera,domElement:canvas,reduceMotion,
      visibleGround:()=>{ outsideReads++; return 80; }});
    const feet = new Vector3(), visual = new Vector3();
    const tick = () => {
      actor.update(1/hz);
      actor.getPlayerPosition(feet);
      actor.getVisualPlayerPosition(visual);
      assert.equal(actor.immersion,0);
      assert.equal(actor.telemetry.surface,'stone');
      assert.equal(visual.y,feet.y,'visible rig must follow the airborne feet');
      assert.ok(camera.position.toArray().every(Number.isFinite));
    };
    actor.usePhoneCamera();
    actor.enterSanctuaryMode(room,0,80);
    assert.equal(actor.jump(),false,'ordinary sanctuaries must remain unchanged');
    actor.enterSanctuaryMode({...castle,ceilingY:2.5},0,80);
    assert.equal(actor.jump(),false,'not enough headroom');
    actor.enterSanctuaryMode(castle,0,80);
    outsideReads = 0;
    actor.lockInput();
    assert.equal(actor.jump(),false);
    actor.unlockInput();
    assert.equal(actor.jump(),true,'the festival must allow jumping');
    assert.equal(actor.jump(),false,'no double jump');
    let peak = 0;
    for (let n=0;n<hz;n++) { tick(); peak=Math.max(peak,feet.y); }
    assert.ok(peak>1.3 && peak<1.4);
    assert.equal(actor.jumping,false);
    assert.equal(feet.y,0);
    assert.equal(actor.telemetry.climb,0);

    actor.setMoveInput(0,1);
    for (let n=0;n<hz;n++) tick();
    const walk = actor.telemetry.speed;
    actor.setSprintInput(true);
    assert.ok(actor.jump());
    for (let n=0;n<hz/3;n++) tick();
    assert.ok(feet.y>1.3 && actor.telemetry.boosting);
    const sprint = actor.telemetry.speed;
    assert.ok(sprint>walk*1.5);
    touch('pointerdown',600);
    touch('pointermove',500);
    touch('pointerup',500);
    assert.ok(Math.abs(actor.headingYaw-.4)<1e-6);
    for (let n=0;n<hz;n++) tick();
    assert.ok(feet.x < -2 && feet.z < 65 && feet.y===0);
    assert.ok(!captures.size && !actor.jumping);

    // Meet each blocker near the apex, then keep pushing past touchdown.
    for (const [x,stop] of [[-12,33.05],[0,33.65],[12,33]]) {
      actor.placeAt(x,36.4,0);
      actor.setMoveInput(0,1);
      actor.setSprintInput(true);
      assert.ok(actor.jump());
      for (let n=0;n<hz;n++) {
        tick();
        assert.ok(feet.z>=stop-1e-6,'crossed obstacle at x='+x);
      }
      assert.ok(feet.z<stop+.2 && feet.y===0);
    }
    for (const [x,z,dx,dz] of [[bounds.maxX-2,0,1,0],[bounds.minX+2,0,-1,0],
      [0,bounds.minZ+2,0,1],[0,bounds.maxZ-2,0,-1]]) {
      actor.placeAt(x,z,0);
      actor.setMoveInput(dx,dz);
      actor.setSprintInput(true);
      assert.ok(actor.jump());
      for (let n=0;n<hz;n++) tick();
      assert.ok(feet.x>=bounds.minX && feet.x<=bounds.maxX && feet.z>=bounds.minZ && feet.z<=bounds.maxZ);
      assert.ok(Math.hypot(feet.x-x,feet.z-z)>1.8);
    }
    // The festival floor is dry at zero. Force an even lower test floor
    // to distinguish room support from coincident outdoor water.
    actor.enterSanctuaryMode({...castle,heightAt:()=>-8},0,80);
    assert.ok(actor.jump());
    for (let n=0;n<hz;n++) tick();
    assert.equal(feet.y,-8);
    assert.equal(actor.battleSwimming(feet.x,feet.z),false);
    assert.equal(outsideReads,0,'indoor jumps sampled the outdoor terrain');

    // Use the actual festival collision map. Walk between stops without
    // warping or writing the traveller's internal pose.
    actor.enterSanctuaryMode(pinkTravel,0,86);
    actor.setSprintInput(true);
    actor.getPlayerPosition(feet);
    const visited = new Set();
    let hall=false,risers=0;
    const checkLens = () => {
      const {x,y,z}=camera.position;
      const end=Math.min(20.62-Math.abs(x),23.64-z,z+29.64,9.85-y);
      assert.ok(end>.1,'camera clipped the hall at '+camera.position.toArray());
      const column=8*Math.min(2,Math.max(-2,Math.round(z/8)));
      assert.ok(Math.hypot(Math.abs(x)-11,z-column)>1.05,'camera entered a column at '+camera.position.toArray());
      assert.ok(Math.abs(x)>5.5 || z> -22,'camera entered the throne');
    };
    const step = () => {
      tick();
      const floor=hall?pinkHallTravel.heightAt(feet.x,feet.z):0;
      assert.equal(actor.battleContact(feet.x,feet.z),floor,'crossed an obstacle or lost the floor');
      if (hall) {
        if (!actor.jumping) assert.equal(feet.y,floor);
        checkLens();
      }
    };
    // Sprint and jump straight at each attraction, then walk away from
    // contact. The player's 45 cm radius must clear it throughout the arc.
    const jumpAt = (right,forward,gap) => {
      actor.setMoveInput(right,forward);
      assert.ok(actor.jump());
      for (let n=0;n<hz;n++) {
        step();
        assert.ok(gap()>=.45-1e-6,'entered attraction at '+feet.toArray());
      }
      assert.ok(gap()<.65 && !actor.jumping,'did not reach the attraction edge');
    };
    const go = (x,z,inspect) => {
      for (let n=0;n<hz*10;n++) {
        const dx=x-feet.x, forward=feet.z-z, d=Math.hypot(dx,forward);
        if (d<.04 && actor.telemetry.speed<.1) return;
        const gain=d<.04?0:Math.min(1,Math.max(.055,d*.48))/d;
        const c=Math.cos(actor.headingYaw),s=Math.sin(actor.headingYaw);
        actor.setMoveInput((dx*c+forward*s)*gain,(forward*c-dx*s)*gain);
        step();
        inspect?.();
      }
      assert.fail('blocked route to '+[x,z]+' at '+feet.toArray());
    };
    const visit = (id,z=sites[id].z) => {
      go(sites[id].x,z);
      assert.equal(nearestSite(feet.x,feet.z,hall),id,sites[id].name);
      visited.add(id);
    };
    assert.ok(actor.jump());
    // Approach both ends of each coach's travel lane as well as its side.
    for (const side of [-1,1]) {
      go(side*11,87);
      jumpAt(0,1,()=>feet.z-83);
      go(side*11,87);
    }
    go(0,86);
    for (const side of [-1,1]) {
      go(side*4.5,72.5);
      jumpAt(side,0,()=>11-2.6-side*feet.x);
    }
    go(0,72.5); go(0,58.5);
    for (const side of [-1,1]) {
      go(side*11,58.5);
      jumpAt(0,-1,()=>62-feet.z);
      go(side*11,58.5);
    }
    go(0,58.5);
    visit(GATE);
    go(0,30);
    visit(0); visit(1); visit(DRUM);
    go(16,23);
    // Cross the market through the open lane between the two stall rows.
    visit(3);
    go(17,7.5); go(36,7.5);
    visit(POST); visit(MOON);
    go(41,23); go(39,-7);
    // Walk a full lap, including the passage behind the carousel.
    const carouselGap=()=>Math.hypot(feet.x-48,feet.z+7)-5.15;
    jumpAt(1,0,carouselGap);
    visit(CAROUSEL);
    go(41,-14); go(48,-16);
    jumpAt(0,-1,carouselGap);
    go(48,-15); go(56,-15); go(57,-7);
    jumpAt(-1,0,carouselGap);
    go(56,-7); go(56,1); go(48,2);
    jumpAt(0,1,carouselGap);
    go(48,2);
    go(40,7.5); go(17,7.5); go(17,15);
    visit(2);
    go(-17,7.5); go(-36,7.5);
    visit(CANAL);
    go(-36,7.5); go(-17,7.5); go(-17,15);
    visit(DANCE);
    go(-16,15);
    visit(4);
    go(-6,6);
    visit(FOUNTAIN,4.5);
    go(6,6);
    visit(5); visit(7);
    go(-3,-13); go(-10,-13);
    visit(6);
    go(-12,-20);
    visit(PRINCE,-19.95);
    // Walk around the prince before reaching the actual door threshold.
    go(2,-20); go(2,-24.5);
    visit(PALACE);
    hall=true;
    actor.enterSanctuaryMode(pinkHallTravel,0,18,0);
    actor.setCameraView(.06,8.32);
    actor.getPlayerPosition(feet);
    assert.deepEqual(feet.toArray(),[0,.01,18]);
    assert.equal(actor.headingYaw,0);
    actor.setSprintInput(true);
    const sweep = () => {
      // Turn at full zoom at the normal tilt and both touch pitch limits.
      actor.setMoveInput(0,0);
      for (const drag of [0,-1000,1000]) {
        actor.setCameraView(.14,11);
        checkLens();
        actor.lookBy(0,drag,true);
        for (let i=0;i<24;i++) {
          actor.lookBy(Math.PI/(12*.004),0,true);
          for(let frame=0;frame<hz/10;frame++)step();
        }
        assert.ok(Math.abs(actor.headingYaw)<1e-6);
      }
      actor.setCameraView(.06,8.32);
    };
    const stairs = (side,up) => {
      let last=feet.y,count=0;
      actor.setSprintInput(false);
      go(side*16,up?-19:-5,()=>{
        const delta=(feet.y-last)*(up?1:-1);
        assert.ok(delta>=0 && delta<=.150001,'skipped a tread or moved against the stair');
        if (delta>0) count++;
        last=feet.y;
      });
      assert.equal(count,30);
      risers+=count;
      actor.setSprintInput(true);
    };
    visit(BALL);
    for(let i=0;i<16;i++)go(8*Math.sin(i*Math.PI/8),8*Math.cos(i*Math.PI/8));
    visit(BALL);
    visit(THRONE);
    jumpAt(0,1,()=>feet.z+22);
    sweep();
    go(0,-4);
    for(const side of [-1,1]) {
      for(const z of [-16,-8,0,8,16]) {
        assert.equal(actor.battleContact(side*11,z),-Infinity);
        assert.equal(actor.battleContact(side*9.51,z),-Infinity);
        assert.equal(actor.battleContact(side*9.49,z),.01);
      }
      // At 11 m zoom the normal minimum arm used to cross a pillar even
      // though the traveller stood just outside its collision circle.
      go(side*7,0); go(side*9.45,0); sweep();
      go(side*7,0); go(side*7,-4);
      go(side*17,-4);
      jumpAt(side,0,()=>20.5-Math.abs(feet.x));
      sweep(); go(side*7,-4);
      // Neither the stair side nor the balcony can be entered from below.
      go(side*7,-4); go(side*7,-12);
      jumpAt(side,0,()=>13-Math.abs(feet.x));
      go(side*7,-12); go(side*7,-24);
      jumpAt(side,0,()=>12-Math.abs(feet.x));
      go(side*7,-24); go(side*7,-4);
      go(side*16,-4);
      stairs(side,true);
      go(side*16,-24);
      visit(side<0?WEST:EAST);
      assert.equal(feet.y,4.5);
      jumpAt(-side,0,()=>Math.abs(feet.x)-12.36);
      go(side*16,-24);
      jumpAt(0,1,()=>feet.z+29.5);
      go(side*20,-29);
      sweep();
      go(side*16,-19);
      stairs(side,false);
      // Sprint back onto the stairs and try to jump over each handrail.
      go(side*16,-12); sweep();
      jumpAt(-side,0,()=>Math.abs(feet.x)-13.36);
      jumpAt(side,0,()=>18.64-Math.abs(feet.x));
      go(side*16,-12); go(side*16,-4); go(0,-4);
    }
    assert.equal(risers,120);
    visit(HALL_GATE);
    jumpAt(0,-1,()=>23.5-feet.z);
    sweep();
    visit(HALL_GATE);
    hall=false;
    actor.enterSanctuaryMode(pinkTravel,1.73,-24,Math.PI);
    actor.setCameraView(.13,8);
    actor.getPlayerPosition(feet);
    assert.deepEqual(feet.toArray(),[1.73,0,-24]);
    actor.setSprintInput(true);
    go(2,-24.5); go(2,-19);
    assert.equal(visited.size,sites.length);
    touch('pointerdown',300);
    touch('pointermove',520);
    touch('pointerup',520);
    go(6,-7); go(6,7); go(0,30);
    visit(GATE);
    go(0,86);
    assert.equal(outsideReads,0);
    assert.ok(actor.jump());
    for (let n=0;n<hz/6;n++) tick();
    assert.ok(actor.telemetry.climb>0);
    actor.exitSanctuaryMode(-22.35,40.5,0);
    assert.ok(!actor.inSanctuary && !actor.jumping && outsideReads>0);
    assert.equal(actor.telemetry.climb,0);
    assert.ok(actor.jump(),'outdoor jumping still works');
    for (let n=0;n<hz;n++) actor.update(1/hz);
    assert.ok(!actor.jumping);
    assert.ok(actor.setRiding(true));
    actor.enterSanctuaryMode(castle,0,80);
    assert.ok(!actor.riding && actor.jump());
    actor.dispose();
    report.push({reduceMotion,hz,sites:visited.size,risers,peak:+peak.toFixed(3),walk:+walk.toFixed(3),sprint:+sprint.toFixed(3)});
  }
  console.log(JSON.stringify({ok:true,report}));
} finally {
  await vite.close();
}
