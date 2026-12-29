// node --single-threaded scripts/qa/sky-arrival.mjs
// Numeric visibility and real movement only. No renderer or asset loader.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { Frustum, FrontSide, Matrix4, PerspectiveCamera, Vector3 } from 'three';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (id.startsWith(src.href) && !/\.\w+$/.test(id)) id += existsSync(new URL(id + '/index.ts')) ? '/index.ts' : '.ts';
    return next(id, context);
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { type: 'json' } });
    if (!url.endsWith('.ts')) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});
const { skyArrival } = await import('../../src/world/render/skyArrival.ts');
const { SKY_STOPS } = await import('../../src/world/graph/skyTrail.ts');
const { blockedInSkyCapital } = await import('../../src/world/graph/skyCapital.ts');
const { GroundTravelController } = await import('../../src/world/render/GroundTravelController.ts');
const { renderedGround } = await import('../../src/world/render/renderedGround.ts');
const { SkyCapital } = await import('../../src/world/render/SkyCapital.ts');
hooks.deregister();
globalThis.window = new EventTarget();
globalThis.document = { createElementNS: () => new EventTarget() };

// Count the nearest static surface along a grid of view directions.
// Exclude vapour, moving petals and shader-expanded foliage. The tree test
// measures the trunk and branches, with canopy anchors checked separately.
function coverage(city, camera, stop) {
  const h = 72, w = Math.round(camera.aspect * h);
  const depth = new Float32Array(w*h), owner = new Uint8Array(w*h);
  const pv = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new Frustum().setFromProjectionMatrix(pv);
  city.group.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.material.transparent || !frustum.intersectsObject(mesh)) return;
    const { attributes, index } = mesh.geometry;
    if (attributes.dabCorner || attributes.gardenShape) return;
    const mark = mesh.name === stop.name + ' · 云阙' || (stop.island === 'tree' && mesh.name === 'sky-tree-bark');
    const kind = mark ? 1 : mesh.name === 'sky-island-' + stop.island ? 2 : 0;
    const m = pv.clone().multiply(mesh.matrixWorld).elements;
    const p = attributes.position;
    const X = new Float32Array(p.count), Y = new Float32Array(p.count), inv = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const d = m[3]*x + m[7]*y + m[11]*z + m[15];
      if (d < camera.near || d > camera.far) continue;
      inv[i] = 1/d;
      X[i] = w*.5*(1 + (m[0]*x + m[4]*y + m[8]*z + m[12])/d);
      Y[i] = h*.5*(1 + (m[1]*x + m[5]*y + m[9]*z + m[13])/d);
    }
    for (let t = 0; t < (index?.count ?? p.count); t += 3) {
      const a = index?.getX(t) ?? t, b = index?.getX(t+1) ?? t+1, c = index?.getX(t+2) ?? t+2;
      if (!inv[a] || !inv[b] || !inv[c]) continue;
      const bx = X[b]-X[a], by = Y[b]-Y[a], cx = X[c]-X[a], cy = Y[c]-Y[a];
      const det = bx*cy - by*cx;
      if (!det || (mesh.material.side === FrontSide && det < 0)) continue;
      const x0 = Math.max(0, Math.floor(Math.min(X[a],X[b],X[c])));
      const x1 = Math.min(w-1, Math.floor(Math.max(X[a],X[b],X[c])));
      const y0 = Math.max(0, Math.floor(Math.min(Y[a],Y[b],Y[c])));
      const y1 = Math.min(h-1, Math.floor(Math.max(Y[a],Y[b],Y[c])));
      for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
        const dx = i+.5-X[a], dy = j+.5-Y[a];
        const u = (dx*cy-dy*cx)/det, v = (bx*dy-by*dx)/det;
        if (u < 0 || v < 0 || u+v > 1) continue;
        const at = j*w+i, q = (1-u-v)*inv[a]+u*inv[b]+v*inv[c];
        if (q > depth[at]) { depth[at] = q; owner[at] = kind; }
      }
    }
  });
  const percentage = kind => owner.filter(k => k === kind).length * 100 / owner.length;
  return { landmark: percentage(1), deck: percentage(2) };
}

function exercise(city, camera, g, stop, phone) {
  const label = stop.island + (phone ? ' mobile' : ' desktop');
  const {x,y,z,island} = stop;
  const {yaw,tilt,zoom} = skyArrival(island);
  const arrive = (heading,pitch,reach) => {
    assert.ok(g.restoreSkyPosition(x,z,heading),label);
    g.frameHallEntrance(pitch,reach,true);
    camera.updateMatrixWorld(true);
    assert.ok(g.getPlayerPosition().distanceTo(new Vector3(x,y,z)) < 1e-5,label);
    return coverage(city,camera,stop);
  };
  g.setCameraView(.14,7.12);
  const old = arrive(island === 'capital' ? -Math.PI/2 : island === 'relay' ? -.48 : 0,.13,9);
  const shot = arrive(yaw,tilt,zoom);
  assert.ok(shot.landmark > 5,label+' lost its landmark');
  assert.ok(shot.deck < 39 && old.deck-shot.deck > 8,label+' foreground dominates');
  if (island === 'tree') {
    const crown = city.group.getObjectByName('sky-tree-crowns');
    const p = crown.geometry.attributes.position;
    let count = 0;
    for (let i = 0; i < p.count; i += 4) {
      const q = new Vector3().fromBufferAttribute(p,i).applyMatrix4(crown.matrixWorld).project(camera);
      if (Math.max(Math.abs(q.x),Math.abs(q.y),Math.abs(q.z)) < 1) count++;
    }
    assert.ok(4*count/p.count > .12,label+' missing canopy');
  }

  // Idle respects a drag. Re-enter, walk straight through the entire
  // 11 m handoff and verify the player's original lens is restored.
  g.lookBy(48,20,phone);
  g.update(1/60);
  assert.ok(Math.abs(g.headingYaw-yaw) > .05,label+' orbit locked');
  g.setCameraView(.14,7.12);
  assert.ok(g.restoreSkyPosition(x,z,yaw));
  g.frameHallEntrance(tilt,zoom,true);
  g.setMoveInput(0,1);
  const eye = new Vector3(), q = new Vector3();
  let distance = 0, frames = 0;
  while (distance < 11.1 && frames++ < 240) {
    g.update(1/60);
    const feet = g.getPlayerPosition();
    distance = Math.hypot(feet.x-x,feet.z-z);
    assert.ok(g.inSkyCapital && Math.abs(feet.y-y)<.01,label+' left deck');
    assert.ok(!blockedInSkyCapital(feet.x,feet.z,.45,y+1.58),label+' obstructed walk');
    eye.copy(feet).y += 1.58;
    for (let step=1; step<=40; step++) {
      q.lerpVectors(eye,camera.position,step/40);
      assert.ok(!blockedInSkyCapital(q.x,q.z,.17,q.y),label+' lens intersects masonry');
    }
    camera.updateMatrixWorld(true);
    for (const h of [0,1.84]) {
      q.set(feet.x,feet.y+h,feet.z).project(camera);
      assert.ok(Math.max(Math.abs(q.x),Math.abs(q.y),Math.abs(q.z)) < 1,label+' cropped traveller');
    }
  }
  assert.ok(distance >= 11.1,label+' forward blocked');
  g.setMoveInput(0,0);
  for (let i=0; i<60; i++) g.update(1/60);
  const before = camera.position.clone(), direction = camera.quaternion.clone();
  g.setCameraView(.14,7.12);
  assert.ok(camera.position.distanceTo(before)<.01 && camera.quaternion.angleTo(direction)<.001,label+' lens failed to restore');
  return { landmark: +shot.landmark.toFixed(1), deck: +shot.deck.toFixed(1), frames };
}

assert.equal(SKY_STOPS.length,7);
const visibleGround = renderedGround();
for (const phone of [false,true]) {
  const aspect = phone ? 844/390 : 16/9;
  const fov = Math.max(44,Math.atan(Math.tan(49*Math.PI/360)/(aspect/(16/9))**.35)*360/Math.PI);
  const camera = new PerspectiveCamera(fov,aspect,.5,1500);
  const g = new GroundTravelController({camera,domElement:new EventTarget(),visibleGround,reduceMotion:false});
  const city = new SkyCapital(phone);
  try {
    city.group.updateMatrixWorld(true);
    if (phone) g.usePhoneCamera();
    const report = Object.fromEntries(SKY_STOPS.map(stop => [stop.island,exercise(city,camera,g,stop,phone)]));
    console.log(phone ? 'phone' : 'desktop',JSON.stringify(report));
  } finally {
    city.dispose();
    g.dispose();
  }
}
