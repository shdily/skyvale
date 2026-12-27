// CPU-only. Verify ridge decisions with ray intersections against the actual
// rendered triangles, independent of the horizon's grid-edge calculations.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({server:{middlewareMode:true, hmr:false, watch:null},
  publicDir:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}});
const load = name => vite.ssrLoadModule('/src/world/render/'+name+'.ts');
try {
  const { terrainPlane } = await load('terrainPlane');
  const { sectorTerrain } = await load('terrainSectors');
  const { bindTerrainHorizon, horizonFor } = await load('terrainHorizon');
  const { clipStaticRanges } = await load('clipStaticRanges');
  const xs = Array.from({length:43}, (_,i) => (i-21)*2.25*(1+.002*(i-21)));
  const zs = Array.from({length:47}, (_,i) => (i-23)*2.1*(1+.001*(i-23)));
  const camera = new THREE.PerspectiveCamera(49, 16/9, .5, 1500);
  const caster = new THREE.Raycaster(), forward = new THREE.Vector3();
  let hidden = 0, rays = 0;

  for (const alongX of [true, false]) for (const sign of [-1, 1]) {
    const point = (d, y, offset = 0) => alongX
      ? new THREE.Vector3(sign*d, y, offset) : new THREE.Vector3(offset, y, sign*d);
    const scene = new THREE.Scene();
    const terrain = new THREE.Group();
    const target = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4));
    scene.add(terrain, target);
    target.geometry.translate(...point(20,4).toArray());
    target.geometry.computeBoundingBox();
    const box = target.geometry.boundingBox;
    const count = target.geometry.index.count;
    const original = {...target.geometry.drawRange};
    clipStaticRanges(target, [{box, start:0, end:count}]);

    function ground(gap) {
      terrain.clear();
      const grid = terrainPlane(95, 97, xs, zs, undefined, (x,z) => {
        const along = alongX ? x : z, across = alongX ? z : x;
        if (gap && across === 0) return 0; // one low vertex per ridge edge
        return Math.abs(along) < 4 ? 11 : 0;
      });
      sectorTerrain(terrain, new THREE.Mesh(grid), 16);
      scene.updateMatrixWorld(true);
      bindTerrainHorizon(camera, terrain);
    }
    function view(from, to = point(20,4)) {
      camera.position.copy(from);
      camera.lookAt(to);
      camera.updateMatrixWorld();
      camera.getWorldDirection(forward);
      return horizonFor(camera, target);
    }
    function blocked(destination) {
      const towards = destination.clone().sub(camera.position);
      const distance = towards.length();
      towards.normalize();
      caster.set(camera.position, towards);
      caster.near = camera.near / forward.dot(towards);
      caster.far = distance - 1e-5;
      return caster.intersectObjects(terrain.children, false).length > 0;
    }
    function draw(viewCamera, expected) {
      const args = [{}, scene, viewCamera, target.geometry, target.material, null];
      target.onBeforeRender(...args);
      assert.equal(target.geometry.drawRange.count, expected);
      target.onAfterRender(...args);
      assert.deepEqual(target.geometry.drawRange, original);
    }

    ground(false);
    const eye = point(-20.25,5);
    assert(view(eye).hides(box));
    draw(camera, 0);
    // The same mesh must immediately render for the unbound mirror camera.
    const mirror = camera.clone();
    assert.equal(horizonFor(mirror, target), undefined);
    assert.equal(horizonFor(new THREE.OrthographicCamera(), target), undefined);
    draw(mirror, count);

    for (const offset of [-13,0,11]) for (const height of [4,11,23]) {
      const horizon = view(point(-20.25,height,offset));
      for (const cross of [-6,0,7]) for (const y of [3,8,21]) {
        const bounds = box.clone().translate(point(0,y-4,cross));
        if (!horizon.hides(bounds)) continue;
        hidden++;
        // Corners, edge midpoints, face centres and the centre of the box.
        for (const x of [0,.5,1]) for (const y of [0,.5,1]) for (const z of [0,.5,1]) {
          const p = bounds.min.clone().lerp(bounds.max,x);
          p.y = THREE.MathUtils.lerp(bounds.min.y,bounds.max.y,y);
          p.z = THREE.MathUtils.lerp(bounds.min.z,bounds.max.z,z);
          assert(blocked(p), 'a hidden box has an unobstructed ray');
          rays++;
        }
      }
    }

    assert(!view(point(-20,31)).hides(box), 'above the ridge');
    assert(!view(eye).hides(box.clone().translate(point(0,32))), 'visible summit');
    assert(!view(eye).hides(box.clone().translate(point(0,0,125))), 'outside grid');
    assert.equal(view(point(-20,-2)), undefined, 'below the ground');
    assert.equal(view(point(-20,.25)), undefined, 'near plane touches ground');
    const edge = alongX ? zs[0] : xs[0];
    assert.equal(view(point(-20,5,edge),point(20,5,edge)), undefined, 'grid edge');

    view(eye);
    camera.near = 30;
    camera.updateProjectionMatrix();
    assert(!horizonFor(camera, target)?.hides(box), 'crest before near clip');
    draw(camera, count);
    camera.near = .5;
    camera.updateProjectionMatrix();
    draw(camera, 0);

    const material = terrain.children[0].material;
    for (const flag of ['visible', 'depthWrite', 'transparent']) {
      material[flag] = !material[flag];
      assert.equal(horizonFor(camera, target), undefined);
      material[flag] = !material[flag];
    }
    for (const object of [target, terrain]) {
      object.position.y = .1;
      scene.updateMatrixWorld(true);
      assert.equal(horizonFor(camera, target), undefined);
      draw(camera, count);
      object.position.y = 0;
      scene.updateMatrixWorld(true);
    }
    terrain.visible = false;
    draw(camera, count);
    terrain.visible = true;
    camera.layers.set(1);
    assert.equal(horizonFor(camera, target), undefined);
    camera.layers.set(0);
    draw(camera, 0);

    ground(true);
    assert(!view(eye).hides(box), 'a slit in the ridge must keep the box');
    assert(!blocked(point(20,4)), 'the centre is visible through the slit');
    draw(camera, count);
    const shifted = box.clone().translate(point(0,0,6));
    const offCentre = view(point(-20.25,5,-3), point(20,4,6));
    assert(blocked(point(20,4,6)), 'the centre is behind the ridge');
    assert(!blocked(point(22,6,4)), 'an edge still looks through the slit');
    assert(!offCentre.hides(shifted), 'partially exposed box');
  }
  assert(hidden > 20);

  // The third probe is at 12.3776. On this asymmetric grid it tests +12
  // eastwards and -14 westwards. Both the probe AND the sampled edge must
  // stay in front of the target, even when sharing a scan between boxes.
  const scene = new THREE.Scene(), terrain = new THREE.Group();
  const ridges = new THREE.Mesh(terrainPlane(120, 40,
    [-60, -15, -14, -10, -5, -2, 0, 2, 5, 12, 15, 20, 60], [-20, 0, 20],
    undefined, x => x === 12 || x === -14 ? 10 : 0));
  terrain.add(ridges);
  scene.add(terrain);
  scene.updateMatrixWorld(true);
  bindTerrainHorizon(camera, terrain);
  function scan(x) {
    camera.position.set(x, 5, 0);
    camera.lookAt(x + 1, 5, 0);
    camera.updateMatrixWorld();
    return horizonFor(camera, ridges);
  }
  const targetAt = x => new THREE.Box3(
    new THREE.Vector3(Math.min(x, x + Math.sign(x)), 1, -1),
    new THREE.Vector3(Math.max(x, x + Math.sign(x)), 4, 1));
  const horizon = scan(0);
  assert(horizon.hides(targetAt(12.5)));
  assert(!horizon.hides(targetAt(12.25)), 'probe behind front face');
  assert(horizon.hides(targetAt(-14.3)));
  assert(!horizon.hides(targetAt(-14.1)), 'snapped edge within safety margin');
  assert(!scan(16).hides(targetAt(100)), 'discard stale edges after moving past a ridge');
  assert(!scan(-16).hides(targetAt(-100)), 'clamp scans beyond the first knot');
  assert(scan(0).hides(targetAt(12.5)), 'restore edges when returning');
  console.log({hidden, rays});
} finally {
  await vite.close();
}
