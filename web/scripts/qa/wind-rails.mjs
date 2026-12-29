// CPU only, from web: node --single-threaded --v8-pool-size=1 scripts/qa/wind-rails.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) return next(id, context);
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { url:url.href, shortCircuit:true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href) || !/\.(ts|json)$/.test(url)) return next(url, context);
    const text = readFileSync(new URL(url), 'utf8');
    const code = url.endsWith('.json') ? 'export default ' + text : stripTypeScriptTypes(text, { mode:'transform' });
    return { format:'module', shortCircuit:true, source:code.replaceAll('import.meta.env','({DEV:false,MODE:"production"})') };
  },
});
globalThis.window = new EventTarget();
globalThis.document = { createElement:()=>({
  getContext:()=>({ createRadialGradient:()=>({ addColorStop() {} }), fillRect() {} }),
}) };
const { GroundTravelController } = await import('@/world/render/GroundTravelController');
const { SPANS, deckHeight, windDeck, blockedInWindCity } = await import('@/world/graph/windReach');
const { MacroContinentTerrain } = await import('@/world/render/macroTerrain');
const { renderedGround } = await import('@/world/render/renderedGround');
const { computeLook } = await import('@/world/render/look');
const { WindCity } = await import('@/world/render/WindCity');

assert.equal(SPANS.length, 6);
const city = new WindCity();
city.group.updateMatrixWorld(true);
const down = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0,-1,0), 0, 1.4);
const point = (s,d,side=0) => ({
  x:s.a.x+s.ux*d+s.uz*side, z:s.a.z+s.uz*d-s.ux*side, y:deckHeight(s,d),
});
const offset = (s,p) => (p.x-s.a.x)*s.uz-(p.z-s.a.z)*s.ux;

for (const compact of [false,true]) {
  const terrain = new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,false);
  const actor = new GroundTravelController({
    camera:new THREE.PerspectiveCamera(49,compact?844/390:16/9,.1,1600),
    domElement:new EventTarget(), reduceMotion:compact, visibleGround:renderedGround(terrain.group),
  });
  actor.setEnabled(true);
  if (compact) actor.usePhoneCamera();
  const p = new THREE.Vector3();
  const dt = compact ? 1/24 : 1/60;
  let probes=0, crossings=0, stops=0, flights=0, nearestEdge=Infinity;
  const start = (q,yaw=0) => {
    actor.releaseControls();
    actor.setRiding(false);
    assert.ok(actor.restoreGroundPosition(q.x,q.z,yaw), 'spawn '+JSON.stringify(q));
    assert.ok(Math.abs(actor.getPlayerPosition(p).y-q.y)<.001);
  };
  try {
    for (const s of SPANS) for (const sign of [-1,1]) {
      const id = [s.from,s.to,sign].join('/');
      const length=s.end-s.start, mid=(s.start+s.end)/2, side=sign*(s.half-.21);
      const bays=Math.ceil(length/3.3);
      // The guard exists in the shipped mesh. Probe a lamp, an unlit post
      // and a clear panel, not a synthetic obstacle passed to the controller.
      for (const [bay,top] of [[0,1.99],[1,1.31],[.5,1.12]]) {
        const q=point(s,s.start+length*bay/bays,side);
        down.ray.origin.set(q.x,q.y+2.3,q.z);
        const hit=down.intersectObject(city.group,true)[0];
        assert.ok(hit && Math.abs(hit.point.y-q.y-top)<.04, id+' rail mesh '+bay);
        assert.ok(blockedInWindCity(q.x,q.z,.02,q.y+top-.01),id+' cap');
        assert.ok(!blockedInWindCity(q.x,q.z,.02,q.y+top+.08),id+' finite cap');
      }
      const n=Math.ceil(length/.1);
      for (let i=0;i<=n;i++) {
        const q=point(s,s.start+length*i/n,side);
        assert.ok(!actor.isFree(q.x,q.z),id+' rail '+i);
        assert.ok(!actor.isFree(q.x,q.z,null,q.y+1.06,.17),id+' camera '+i);
        assert.ok(!actor.restoreGroundPosition(q.x,q.z,0),id+' illegal checkpoint');
        assert.ok(actor.isFree(q.x,q.z,null,q.y+2.6),id+' air');
        assert.ok(actor.isFree(q.x,q.z,null,q.y-4),id+' valley');
        probes++;
      }
      // The landing must stay open across each end, not merely on its axis.
      for (const d of [s.start-1.15,s.end+1.15]) {
        const q=point(s,d,side);
        assert.ok(actor.isFree(q.x,q.z) && windDeck(q.x,q.z)!==undefined,id+' apron');
      }
      for (const lane of [-.5,0,.5]) {
        const from=point(s,sign>0?s.start-1.15:s.end+1.15,lane*s.half);
        const goal=point(s,sign>0?s.end+1.15:s.start-1.15,lane*s.half);
        start(from);
        for (let i=0;i<Math.ceil((length+6)/4/dt);i++) {
          actor.getPlayerPosition(p);
          const distance=Math.hypot(goal.x-p.x,goal.z-p.z);
          if (distance<.14) break;
          actor.setMoveInput((goal.x-p.x)/distance,(p.z-goal.z)/distance);
          actor.update(dt);
        }
        assert.ok(Math.hypot(goal.x-p.x,goal.z-p.z)<.14,id+' passage '+lane);
        crossings++;
      }
      // Push outward with live inputs, including a fast dodge at low FPS.
      for (const [mode,d] of [['walk',mid],['sprint',s.start+.2],['ride',s.end-.2],
                              ['dodge',mid],['jump',s.start+length*.31]]) {
        start(point(s,d));
        if (mode==='ride') assert.ok(actor.setRiding(true));
        actor.setMoveInput(sign*s.uz,sign*s.ux);
        actor.setSprintInput(mode==='sprint'||mode==='ride');
        if (mode==='dodge') assert.ok(actor.dodge());
        if (mode==='jump') assert.ok(actor.jump());
        let reach=0;
        for (let i=0;i<Math.ceil(1.15/dt);i++) {
          actor.update(dt);
          actor.getPlayerPosition(p);
          const cross=sign*offset(s,p);
          const floor=windDeck(p.x,p.z);
          reach=Math.max(reach,cross);
          assert.ok(floor!==undefined && p.y>=floor-.025,id+' fall '+mode);
          assert.ok(cross<=s.half-.45,id+' penetration '+mode);
          nearestEdge=Math.min(nearestEdge,s.half-cross);
        }
        assert.ok(reach>s.half-1.4 && !actor.jumping,id+' no contact '+mode);
        assert.ok(actor.isFree(p.x,p.z),id+' wedged '+mode);
        actor.setMoveInput(-sign*s.uz,-sign*s.ux);
        for (let i=0;i<Math.ceil(.24/dt);i++) actor.update(dt);
        assert.ok(sign*offset(s,actor.getPlayerPosition(p))<reach-.5,id+' retreat '+mode);
        stops++;
      }
      // A real takeoff must clear the same rail with no infinite wall.
      start(point(s,mid),Math.atan2(-sign*s.uz,sign*s.ux));
      assert.ok(actor.startGlide(24),id+' takeoff');
      for (let i=0;i<Math.ceil(2/dt);i++) {
        actor.update(dt);
        actor.getPlayerPosition(p);
        assert.ok(actor.gliding && actor.isFree(p.x,p.z,null,p.y),id+' flight');
        if (sign*offset(s,p)>s.half+1) break;
      }
      assert.ok(sign*offset(s,p)>s.half+1,id+' stalled');
      actor.cancelCompanionFlight();
      flights++;
    }
    console.log({compact,probes,crossings,stops,flights,nearestEdge:+nearestEdge.toFixed(4)});
  } finally {
    actor.dispose();
    terrain.dispose();
  }
}
city.dispose();
