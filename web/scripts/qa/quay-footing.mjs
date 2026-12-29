import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) {
      return next(id, context);
    }
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { url: url.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href)) return next(url, context);
    if (url.endsWith('.json')) return {format: 'module', shortCircuit:true, source:'export default '+readFileSync(new URL(url),'utf8')};
    if (!url.endsWith('.ts')) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' });
    return { format: 'module', source, shortCircuit: true };
  },
});

globalThis.window = new EventTarget();
const { GroundTravelController } = await import('@/world/render/GroundTravelController');
const { HARBOR_MAIN_PLANKS: main, HARBOR_SIDE_PLANKS: side, createHarborPlankBuilder } = await import('@/world/render/harborTimber');
const { QUAY_POSTS } = await import('@/world/render/painterly/quay');
const { WATER_LEVEL, sampleContinentHeight, continentAxes } = await import('@/world/render/macroTerrain');
const { cutDeckHeight } = await import('@/world/render/terrainRelief');

const { harborFloor, renderedGround } = await import('@/world/render/renderedGround');
const point = new THREE.Vector3();
const checkY = (y, expected) => assert.ok(Math.abs(y - expected) < 1e-6, y + ' != ' + expected);
const counts = { runs:0, boards:0, checkpoints:0, frames:0, posts:0, underwater:0, peakError:0 };

// Sample only the harbor window on the production terrain knots. Keep the
// depressed seabed separate from the renderedGround walking overlay.
function harborWindow(compact) {
  const grid = continentAxes(compact);
  const xs = grid.xs.filter(x => x > -143 && x < -66);
  const zs = grid.zs.filter(z => z > -27 && z < 22);
  const geo = new THREE.PlaneGeometry(1, 1, xs.length - 1, zs.length - 1);
  let i = 0;
  for (const z of zs) for (const x of xs) {
    geo.attributes.position.setXYZ(i++, x, cutDeckHeight(x, z, sampleContinentHeight(x,z), []), z);
  }
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo));
  return { floor: renderedGround(group), dispose: () => {
    group.children[0].material.dispose();
    geo.dispose();
  } };
}

// Measure both real plank profiles and the compact boxes with CPU rays.
function checkBoards(compact, floor) {
  const builder = createHarborPlankBuilder();
  const ray = new THREE.Raycaster(new THREE.Vector3(0,2,0), new THREE.Vector3(0,-1,0));
  const sizes = [[.414,5.52,.012], [.418,5.66,.014], [.410,5.55,.013]];
  const pier = WATER_LEVEL + 1.55;
  const read = (x,z,geometry,y,limit) => {
    const mesh = new THREE.Mesh(geometry);
    const hit = ray.intersectObject(mesh, false)[0];
    assert.ok(hit);
    const error = Math.abs(y + hit.point.y - floor(x,z));
    assert.ok(error < limit, 'board height drift ' + [x,z,error]);
    counts.peakError = Math.max(counts.peakError, error);
    counts.boards++;
    geometry.dispose();
    mesh.material.dispose();
  };
  for (let i=0; i<main.count; i++) {
    const x = main.start + main.step*i, z = main.centerZ + Math.sin(1.39*i)*.067;
    const [w,l,r] = sizes[(17*i + (i>>2)) % sizes.length];
    const geo = compact ? new THREE.BoxGeometry(w,.215,l) : builder(w,.215,l,r,[x,z],false,true);
    const jitter = ((i*17 + 3)%7 - 3)*.003;
    read(x,z,geo,pier-.065+.215/2+jitter,.055);
  }
  for (let i=0; i<side.count; i++) {
    const x = side.centerX, z = side.start + side.step*i;
    const geo = compact ? new THREE.BoxGeometry(side.width,.198,side.length) :
      builder(side.width,.198,side.length,.013,[x,z],false,true);
    read(x,z,geo,pier-.085+.198/2-.003,.023);
  }
}

function checkFooting(actor, floor) {
  const save = (x,z,y) => {
    assert.ok(actor.restoreGroundPosition(x,z,0), 'restore ' + [x,z]);
    checkY(actor.outdoorFooting(x,z),y);
    checkY(actor.sampleVisualGround(x,z),y);
    checkY(floor(x,z),y);
    checkY(actor.getCheckpointPosition(point).y,y);
    checkY(actor.getVisualPlayerPosition(point).y,y);
    counts.checkpoints++;
  };
  for (let i=0; i<side.count; i++) {
    const z = side.start + i * side.step;
    save(-96,z,.31);
    // Between boards the boot still has support on both sides.
    if (i+1 < side.count) save(-96,z+side.step/2,.31);
  }
  for (const x of [-98.09,-93.91]) save(x,0,.31);
  for (const x of [-111,-112.2,-85.2]) for (const z of [7.76,7.84,12.24]) save(x,z,.33);
  save(-96,7.065,.31);
  save(-96,7.10,.53);
  save(-96,7.24,.53);
  save(-96,7.42,.33);
  for (const [x,z] of [[-98.11,0],[-93.89,0],[-96,-20],[-111,7.06],[-111,12.94],[-99,7]]) {
    assert.equal(harborFloor(x,z), undefined);
    assert.ok(floor(x,z)<WATER_LEVEL);
    assert.equal(actor.restoreGroundPosition(x,z,0),false);
  }
  for (let p=-1; p<QUAY_POSTS.count; p++) for (const sign of [-1,1]) {
    const x = p < 0 ? -77.2 : QUAY_POSTS.first - p*QUAY_POSTS.stride;
    const z = main.centerZ + sign*(p<0 ? 2.60 : p%2 ? 2.66 : 2.50);
    assert.equal(actor.restoreGroundPosition(x,z,0),false);
    assert.equal(actor.isFree(x,main.centerZ+sign*2.58,null,-2),false);
    counts.posts++;
  }
  for (const x of [-97.76,-94.24]) for (let z=6; z>=-19; z-=5) {
    assert.equal(actor.isFree(x,z,null,-2),false);
    save(x,z,.31);
    counts.posts++;
  }
  assert.equal(actor.flightLandingHeight(-96,0),harborFloor(-96,0));
  assert.equal(actor.flightLandingHeight(-96,-19.78),null);
  save(-96,6,.31);
  for (const hover of [false,true]) {
    assert.ok(actor.petPathClear(-96,6,-96,9,hover));
    assert.ok(actor.petPathClear(-96,9,-96,6,hover));
    assert.equal(actor.petPathClear(-96,0,-93.6,0,hover),false);
  }
  assert.ok(actor.jump());
  for (let i=0; i<120 && actor.jumping; i++) actor.update(1/60);
  assert.equal(actor.jumping,false);
  checkY(actor.getPlayerPosition(point).y,.31);
}

function walk(actor, hz) {
  // Enter the main walk at very low speed from both directions.
  for (const [start,dx] of [[-74,-.0125],[-78,.0125]]) {
    assert.ok(actor.restoreGroundPosition(start,10,0));
    for(let n=1; n<=320; n++) assert.ok(actor.walkTo(start+n*dx,10), 'shore step ' + (start+n*dx));
  }

  assert.ok(actor.restoreGroundPosition(-96,10,0));
  for (const direction of [1,-1]) {
    actor.setMoveInput(0,direction);
    for (let frame=0; ; frame++) {
      assert.ok(frame < 10*hz, 'route interrupted ' + actor.getPlayerPosition().toArray());
      actor.update(1/hz);
      const pos = actor.getPlayerPosition(point);
      assert.equal(actor.telemetry.surface,'timber');
      assert.equal(actor.immersion,0);
      assert.equal(actor.jumping,false);
      checkY(pos.y,harborFloor(pos.x,pos.z));
      const seen = actor.getVisualPlayerPosition(point);
      checkY(seen.y,harborFloor(seen.x,seen.z));
      counts.frames++;
      if (direction > 0 ? seen.z < -18.7 : seen.z > 9.7) break;
    }
  }
}

function swim(actor, sprint) {
  // Step off, turn in the water, then swim between all six rows of piles
  // and right under the main deck. The save stays on the last dry board.
  assert.ok(actor.restoreGroundPosition(-96,-19.78,0));
  actor.setMoveInput(0,1);
  for (let i=0; i<60 && !actor.immersion; i++) actor.update(1/30);
  assert.ok(actor.immersion>0);
  assert.equal(actor.telemetry.surface,'water');
  const bank = actor.getCheckpointPosition(new THREE.Vector3());
  checkY(bank.y,.31);
  assert.ok(bank.z>=-19.991 && bank.z<=-19.78);
  actor.setMoveInput(0,-1);
  actor.setSprintInput(sprint);
  const saved = new THREE.Vector3();
  for (let i=0; i<510; i++) {
    actor.update(1/30);
    const pos = actor.getPlayerPosition(point);
    assert.ok(pos.y<WATER_LEVEL, 'projected to deck at ' + pos.toArray());
    assert.equal(actor.telemetry.surface,'water');
    assert.ok(actor.getCheckpointPosition(saved).equals(bank));
    if (harborFloor(pos.x,pos.z)!==undefined) counts.underwater++;
    if (pos.z>14) break;
  }
  assert.ok(actor.getPlayerPosition(point).z>14,'swimmer blocked at ' + point.toArray());
  assert.ok(actor.restoreGroundPosition(bank.x,bank.z,0));
  checkY(actor.getVisualPlayerPosition(point).y,.31);
}

const { worldUniforms } = await import('@/world/render/painterly/worldUniforms');
const wetness = worldUniforms().uWetnessAmount;
for (const compact of [true,false]) {
  window.__worldWaterVariant = compact ? 'fast' : 'review';
  const { floor, dispose } = harborWindow(compact);
  checkBoards(compact, floor);
  for (const wet of [0,1]) {
    wetness.value = wet;
    const actor = new GroundTravelController({
      camera: new THREE.PerspectiveCamera(49,2,.1,1600), domElement: new EventTarget(),
      visibleGround: floor, reduceMotion: !!wet,
    });
    try {
      checkFooting(actor, floor);
      walk(actor, wet ? 144 : 30);
      swim(actor, !!wet);
      counts.runs++;
    } finally { actor.dispose(); }
  }
  dispose();
}
console.log('quay-footing PASS', JSON.stringify(counts));
