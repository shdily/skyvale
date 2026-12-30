// CPU traversal against the production traveller, deck geometry and save codec.
// Exercise identical x/z footprints on the two layers and replay real inputs.
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { openWorldQA, provideCanvasStub } from './sky-passages.mjs';

const vite = await openWorldQA();
const load = path => vite.ssrLoadModule('/world/'+path+'.ts');
try {
  const { GroundTravelController, glideSeconds } = await load('render/GroundTravelController');
  const { renderedGround } = await load('render/renderedGround');
  const { SKY_LAUNCH:low, SKY_ARRIVAL:high, SKY_ASCENT_SECONDS:duration, SKY_RINGS, SKY_BRIDGES,
    SKY_ISLANDS, SKY_PLOTS, SKY_TREES, skyAscend, skyDeck, skyRoof, blockedInSkyCapital } = await load('graph/skyCapital');
  const { readExplorationCheckpoint:read, createExplorationCheckpointWriter } = await load('state/explorationCheckpoint');
  const { appSave, writeSaveRecord } = await vite.ssrLoadModule('/app/appSave.ts');
  provideCanvasStub();
  // Keep the real checkpoint reader, writer and app record. Redirect only
  // the downstream scheduled persistence to this process's memory.
  const pending = [];
  appSave.schedule = record => pending.push(structuredClone(record.checkpoint));
  const save = createExplorationCheckpointWriter();
  const near = (a,b,tolerance=1e-6) => assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);
  const same = (a,b,tolerance) => {
    near(a.x,b.x,tolerance);
    near(a.y,b.y,tolerance);
    near(a.z,b.z,tolerance);
  };
  const xyz = p => new Vector3(p.x,p.y,p.z);
  const checkpoint = g => g.getCheckpointPosition(new Vector3());
  const record = g => {
    const { x,z } = checkpoint(g);
    save({ x,z,yaw:g.groundYaw,skyCapital:g.inSkyCapital || undefined });
    return read();
  };
  const ground = renderedGround();
  function actor(phone=false,reduceMotion=true) {
    const camera = new PerspectiveCamera(49,phone ? 844/390 : 16/9,.1,1800);
    const g = new GroundTravelController({ camera,domElement:new EventTarget(),visibleGround:ground,reduceMotion });
    if (phone) g.usePhoneCamera();
    return { g,camera };
  }
  function validFeet(g) {
    const p = g.getPlayerPosition();
    assert.ok(g.inSkyCapital && !g.companionFlying && !g.jumping);
    near(p.y,skyDeck(p.x,p.z,.45));
    assert.ok(!blockedInSkyCapital(p.x,p.z,.45,p.y+1.58));
    near(g.sampleVisualGround(p.x,p.z),p.y);
    assert.equal(g.immersion,0);
    return p;
  }
  function restore(g) {
    const p = read();
    assert.equal(p.visitedWorld,true);
    assert.ok(p.skyCapital ? g.restoreSkyPosition(p.x,p.z,p.yaw) : g.restoreGroundPosition(p.x,p.z,p.yaw));
    near(g.groundYaw,p.yaw);
    assert.equal(g.inSkyCapital,!!p.skyCapital);
    return g.getPlayerPosition();
  }
  assert.equal(duration,19);
  assert.deepEqual([low.y,high.y],[84,720]);
  assert.equal(SKY_ISLANDS.length,7);
  assert.equal(SKY_BRIDGES.length,8);
  assert.equal(SKY_RINGS.length,15);
  const {g:reader} = actor();
  function roundTrip(phone,hz) {
    const {g,camera} = actor(phone,false);
    try {
      assert.ok(!g.startSkyTransit('up'));
      assert.ok(g.restoreGroundPosition(low.x,low.z,.1));
      same(g.getPlayerPosition(),low);
      assert.ok(!g.startSkyTransit('down'));
      for (const up of [true,false]) {
        const start = up ? low : high, end = up ? high : low;
        const direction = up ? 'up' : 'down';
        const walked = g.telemetry.walked;
        const seen = new Set();
        assert.ok(g.startSkyTransit(direction));
        assert.ok(!g.startSkyTransit(direction) && !g.jump() && !g.startGlide(46) && !g.dodge());
        assert.equal(g.companionFlying,true);
        assert.equal(g.gliding,false);
        for (let k=1; k<=hz*duration; k++) {
          const prev = g.getPlayerPosition();
          g.update(1/hz);
          const p = g.getPlayerPosition();
          const phase = k/(hz*duration);
          same(p,skyAscend(up ? phase : 1-phase));
          same(g.getVisualPlayerPosition(new Vector3()),p);
          assert.ok(p.distanceTo(prev)*hz < 55,'discontinuous transfer');
          assert.ok(camera.position.distanceTo(p)<20,'camera lost the traveller');
          assert.ok(!g.skyRingPass && !g.consumeSkyRingPass());
          for (const ring of SKY_RINGS) if (p.distanceTo(xyz(ring))<ring.r) seen.add(ring);
          if (phase === 1) continue;
          assert.equal(g.inSkyCapital,!up);
          assert.equal(g.skyTransit,direction);
          near(g.skyTransitPhase,phase);
          same(checkpoint(g),start);
          if (k===hz*11) {
            g.lockInput({pauseFlight:true});
            g.update(.1);
            same(g.getPlayerPosition(),p);
            g.unlockInput();
            record(g);
            same(restore(reader),start);
          }
        }
        assert.equal(seen.size,15);
        assert.equal(g.skyTransit,null);
        assert.equal(g.inSkyCapital,up);
        assert.ok(!g.companionFlying && !g.telemetry.flying);
        near(g.telemetry.walked,walked);
        same(g.getPlayerPosition(),end);
        record(g);
        same(restore(reader),end);
      }
      // Start away from the centre. A cancellation must restore that point.
      const offset = { ...high,x:high.x+high.r-.05 };
      assert.ok(g.restoreSkyPosition(offset.x,offset.z,.35) && g.startSkyTransit('down'));
      g.update(1/hz);
      assert.ok(g.getPlayerPosition().distanceTo(xyz(offset))<.1);
      for (let i=0;i<hz*9;i++) g.update(1/hz);
      assert.ok(g.cancelCompanionFlight());
      same(validFeet(g),offset);
      assert.equal(g.skyTransit,null);
    } finally { g.dispose(); }
  }

  function walkCity(phone) {
    const {g,camera} = actor(phone);
    try {
      // The old mainland obstacle database must not obstruct the upper road.
      g.setExclusions([{ x:high.x,z:high.z,radius:3 }]);
      let spans = 0, distance = 0;
      for (const s of SKY_BRIDGES) {
        assert.ok(g.restoreSkyPosition(s.a.x,s.a.z,0));
        same(validFeet(g),s.a);
        for (const dest of [s.b,s.a]) {
          const p = validFeet(g);
          const dx = dest.x-p.x, dz = dest.z-p.z;
          const n = Math.ceil(Math.hypot(dx,dz)/.17);
          g.setSprintInput(true);
          g.setMoveInput(dx/(n*.17),-dz/(n*.17));
          for (let k=1;k<=n;k++) {
            const oldY = g.getPlayerPosition().y;
            g.update(1/60);
            const q = validFeet(g);
            near(q.x,p.x+dx*k/n);
            near(q.z,p.z+dz*k/n);
            assert.ok(Math.abs(q.y-oldY)<.16,'bridge step');
            assert.ok(!blockedInSkyCapital(camera.position.x,camera.position.z,.15,camera.position.y));
            if (k===Math.floor(n/2)) {
              assert.equal(record(g).skyCapital,true);
              same(restore(reader),q);
            }
          }
          same(validFeet(g),dest);
          spans++;
          distance += Math.hypot(dx,dz);
        }
      }
      assert.equal(spans,16);
      near(g.telemetry.walked,distance,1e-4);
      for (const site of [...SKY_PLOTS,...SKY_TREES]) {
        const old = g.getPlayerPosition();
        assert.ok(!g.restoreSkyPosition(NaN,site.z,0));
        same(g.getPlayerPosition(),old);
        assert.ok(g.restoreSkyPosition(site.x,site.z,0));
        const p = validFeet(g);
        assert.ok(Math.hypot(p.x-site.x,p.z-site.z) >= site.radius+.45);
        const yaw = Math.atan2(p.x-site.x,p.z-site.z);
        assert.ok(g.restoreSkyPosition(p.x,p.z,yaw));
        g.setMoveInput(0,1);
        for (let k=0;k<30;k++) {
          g.update(1/60);
          validFeet(g);
        }
      }
      assert.ok(g.restoreSkyPosition(high.x,high.z,-Math.PI/2));
      g.setMoveInput(0,1);
      for (let k=0;k<210;k++) g.update(1/60);
      const edge = validFeet(g);
      assert.ok(edge.x>high.x+16 && edge.x<high.x+17);
      assert.ok(g.jump());
      for (let k=0;k<60;k++) {
        g.update(1/60);
        const p = g.getPlayerPosition();
        assert.ok(skyDeck(p.x,p.z,.45)!==undefined,'jump escaped over the edge');
      }
      same(validFeet(g),edge);
      return { spans,metres:Math.round(distance) };
    } finally {g.dispose();}
  }

  function savesAndMap() {
    const {g} = actor();
    const p = SKY_ISLANDS.find(i=>i.id==='capital');
    try {
      const legacy = { x:p.x,z:p.z,yaw:.6,visitedWorld:true,trackId:'east' };
      writeSaveRecord('checkpoint',legacy);
      assert.equal(read().trackId,'east');
      const street = restore(g);
      assert.ok(street.y<100);
      for (const skyCapital of ['true',1,false,null]) {
        writeSaveRecord('checkpoint',{ ...legacy,skyCapital });
        assert.equal(read().skyCapital,undefined);
        same(restore(g),street);
      }
      writeSaveRecord('checkpoint',{ ...legacy,yaw:NaN,skyCapital:true });
      assert.equal(read(),null);
      assert.ok(g.restoreSkyPosition(p.x,p.z,.6));
      same(validFeet(g),p);
      record(g);
      const count = pending.length;
      record(g);
      assert.equal(pending.length,count);
      assert.equal(pending.at(-1).skyCapital,true);
      same(restore(reader),p);
      assert.deepEqual(g.outdoorLanding(street.x,street.z,.6),{x:p.x,z:p.z,yaw:.6});
      assert.ok(!g.restoreSkyPosition(0,0,.6));
      same(validFeet(g),p);
      assert.ok(g.restoreGroundPosition(p.x,p.z,.6));
      same(g.getPlayerPosition(),street);
      record(g);
      assert.equal(pending.at(-1).skyCapital,undefined);
      same(restore(reader),street);
      assert.ok(g.restoreSkyPosition(high.x,high.z,0));
      g.placeAt(low.x,low.z,0);
      same(g.getPlayerPosition(),low);
      assert.equal(g.inSkyCapital,false);
    } finally {g.dispose();}
  }

  function fly(mode,phone,hz) {
    const {g} = actor(phone,false);
    try {
      const jade = SKY_ISLANDS.find(i=>i.id==='jade');
      const palace = SKY_PLOTS.find(i=>i.id==='palace');
      const target = mode==='jade' ? jade : mode==='roof' ? palace : {x:high.x+100,z:high.z};
      const yaw = Math.atan2(high.x-target.x,high.z-target.z);
      assert.ok(g.restoreSkyPosition(high.x,high.z,yaw));
      assert.ok(g.startGlide(mode==='empty' ? 24 : 46));
      assert.ok(!g.startSkyTransit('down'));
      if (mode==='dive') g.setDiving(true);
      let order, recovery = false, lowest = Infinity, speed = 0;
      for (let i=0;g.gliding && i<hz*80;i++) {
        const prev = g.getPlayerPosition();
        g.update(1/hz);
        const p = g.getPlayerPosition();
        assert.ok(g.inSkyCapital);
        assert.ok(!g.consumeSkyRingPass() && !g.skyRingPass);
        assert.ok(p.distanceTo(prev)*hz < 55,'unsafe jump during '+mode);
        assert.ok(p.y>=(skyDeck(p.x,p.z) ?? -Infinity)-1e-6);
        assert.ok(!blockedInSkyCapital(p.x,p.z,.44,p.y),'hit a building during '+mode);
        if (!g.landing) speed = Math.max(speed,g.telemetry.speed);
        lowest = Math.min(lowest,p.y);
        if (!g.gliding) break;
        same(checkpoint(g),high);
        if (g.skyRescuing && !recovery) {
          recovery = true;
          assert.ok(g.landing);
          g.lockInput({pauseFlight:true});
          g.update(.1);
          same(g.getPlayerPosition(),p);
          g.unlockInput();
          record(g);
          same(restore(reader),high);
        }
        if (order || g.landing || mode==='empty' || mode==='dive') continue;
        if (mode==='jade' || mode==='roof') {
          if (Math.hypot(p.x-target.x,p.z-target.z)>.4) continue;
          assert.equal(skyRoof(p.x,p.z) > 0,mode==='roof');
        } else {
          if (p.x<high.x+58) continue;
          assert.equal(skyDeck(p.x,p.z),undefined);
        }
        order = p;
        if (mode==='cancel') assert.ok(g.cancelCompanionFlight());
        else assert.ok(g.landGlide());
      }
      assert.ok(!g.gliding && !g.skyRescuing && !g.companionFlying,mode+' did not finish');
      const p = validFeet(g);
      assert.equal(skyRoof(p.x,p.z,.45),-Infinity);
      same(checkpoint(g),p);
      assert.equal(recovery,!['jade','cancel'].includes(mode));
      if (mode==='jade') {
        near(p.x,order.x);
        near(p.z,order.z);
        near(p.y,jade.y);
        near(speed,13.6);
      }
      if (mode==='empty') near(g.stamina,0);
      if (mode==='dive') {
        // The slower dive reaches the rescue boundary closer to the deck.
        assert.ok(lowest<high.y-7.5 && lowest>high.y-8.5);
        assert.ok(speed>18 && speed<=18.500001);
      }
      return { mode,rescue:recovery,y:p.y };
    } finally {g.dispose();}
  }

  function oldFlight() {
    // Starting from the old east tower a legal climb crosses 600 m. An
    // altitude-only switch would put the traveller on the wrong layer.
    const {g} = actor();
    try {
      assert.ok(g.restoreGroundPosition(low.x,low.z,0));
      near(glideSeconds(48),49.2);
      assert.ok(g.startGlide(48));
      g.setClimbing(true);
      let apex = 0;
      for (let i=0;g.gliding && i<60*75;i++) {
        g.update(1/60);
        assert.ok(!g.skyTransit && !g.inSkyCapital && !g.skyRescuing);
        apex = Math.max(apex,g.getPlayerPosition().y);
      }
      assert.ok(apex>600 && !g.gliding);
      same(g.getPlayerPosition(),low);
      return apex;
    } finally {g.dispose();}
  }

  try {
    savesAndMap();
    const oldPeak = oldFlight();
    for (const [phone,hz] of [[false,60],[true,30]]) {
      roundTrip(phone,hz);
      const walk = walkCity(phone);
      const flights = ['jade','roof','void','empty','dive','cancel'].map(m=>fly(m,phone,hz));
      console.log(JSON.stringify({ phone,hz,oldPeak,duration,ringCount:SKY_RINGS.length,...walk,flights }));
    }
  } finally { reader.dispose(); }
} finally { await vite.close(); }
