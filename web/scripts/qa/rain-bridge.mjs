// CPU-only. Run from the checkout with node scripts/qa/rain-bridge.mjs.
// Load the real terrain, batched geometry and travel code with no WebGL context.
import { strict as assert } from 'node:assert';
import { createServer } from 'vite';
import * as THREE from 'three';

const vite = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
});
const load = file => vite.ssrLoadModule('/src/world/render/' + file + '.ts');

try {
  const { GroundTravelController } = await load('GroundTravelController');
  const { MacroContinentTerrain, WATER_LEVEL } = await load('macroTerrain');
  const { GrandWorldLandmarks } = await load('GrandWorldLandmarks');
  const { computeLook } = await load('look');
  const { renderedGround } = await load('renderedGround');
  const { bridgeFloor, BRIDGE_X, BRIDGE_Z, BOARDS, BOARD_PITCH, HALF_SPAN } = await load('rainBridge');

  // Ignore unrelated image requests and the light sprite's offscreen canvas.
  globalThis.window = new EventTarget();
  globalThis.document = {
    createElementNS: () => new EventTarget(),
    createElement: () => ({ getContext: () => ({
      createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
    }) }),
  };
  const landmarks = new GrandWorldLandmarks(true, false);
  const group = landmarks.group.getObjectByName('landmarks-mirror');
  group.updateMatrixWorld();
  const meshes = group.children.filter(obj => obj.isMesh);
  const oak = meshes.find(obj => obj.material?.customProgramCacheKey() === 'rain-bridge-oak');
  const ray = new THREE.Raycaster(new THREE.Vector3(BRIDGE_X, WATER_LEVEL, BRIDGE_Z), new THREE.Vector3(0,1,0));
  const clearance = ray.intersectObject(oak)[0].distance;
  assert.ok(clearance > 2.8, 'Centre bearer touches stream');
  ray.ray.direction.y = -1;
  let maxError = 0;
  for (let i = -4; i < BOARDS + 4; i++) {
    for (const s of [0.06, 0.50, 0.94]) {
      const x = BRIDGE_X - HALF_SPAN + (i+s)*BOARD_PITCH;
      for (const offset of [-1.04, 0, 1.04]) {
        const z = BRIDGE_Z + offset;
        ray.ray.origin.set(x, 8, z);
        const top = ray.intersectObjects(meshes, false)[0];
        assert.ok(top, 'Missing board or cap at ' + [x,z]);
        maxError = Math.max(maxError, Math.abs(top.point.y - bridgeFloor(x,z)));
      }
    }
  }
  assert.ok(maxError < 0.001, 'Bridge or overhead obstruction disagrees with collision height by ' + maxError);
  console.log({ clearance, maxError });

  for (const compact of [false, true]) {
    const terrain = new MacroContinentTerrain(computeLook('light','arch','rain'), true, compact, compact);
    const visibleGround = renderedGround(terrain.group);
    const depthMap = terrain.group.children.find(o => o.material?.uniforms?.uCreekDepth)
      .material.uniforms.uCreekDepth.value;
    const { data, width, height } = depthMap.image;
    assert.equal(depthMap.format, THREE.RedFormat);
    assert.equal(depthMap.magFilter, THREE.LinearFilter);
    assert.equal(width, (HALF_SPAN + 6) * 8);
    assert.equal(height, 27 * 8);
    let bankSamples = 0, worstError = 0, releases = 0;
    depthMap.addEventListener('dispose', () => releases++);
    // Compare texel centres with the footing that the player sees.
    for (let i = 0; i < data.length; i++) {
      const x = BRIDGE_X + (i % width + .5 - width/2) / 4;
      const z = BRIDGE_Z + (Math.floor(i/width) + .5 - height/2) / 4;
      const depth = WATER_LEVEL - visibleGround(x,z);
      const decoded = data[i] * 5.1 / 255 - 1;
      if (Math.abs(depth) <= .35) bankSamples++;
      worstError = Math.max(worstError, Math.abs(decoded - THREE.MathUtils.clamp(depth,-1,4.1)));
    }
    assert.ok(bankSamples > 0 && worstError <= .010001);
    console.log({compact, texels:data.length, bankSamples, worstError});
    const player = new GroundTravelController({
      camera: new THREE.PerspectiveCamera(), domElement: new EventTarget(), reduceMotion: true, visibleGround,
    });
    const route = [[166,102],[163,97.8],[160,96],[156,94],[154,90],[152.2,84],[152.2,78],[184,78]];
    let frames = 0;
    let largestRise = 0;
    for (const points of [route, [...route].reverse()]) {
      assert.ok(player.restoreGroundPosition(...points[0], 0));
      for (const [x,z] of points.slice(1)) {
        for (let i=0; i<520; i++) {
          const p = player.getPlayerPosition();
          const dx = x-p.x, dz = z-p.z;
          const d = Math.hypot(dx,dz);
          if (d < 0.001) break;
          const from = player.getVisualPlayerPosition(new THREE.Vector3());
          player.setMoveInput(dx/Math.max(d,0.09), -dz/Math.max(d,0.09));
          player.update(1/60);
          frames++;
          const to = player.getVisualPlayerPosition(new THREE.Vector3());
          assert.ok(to.y > WATER_LEVEL && to.distanceToSquared(from) > 1e-8, 'Movement stopped at ' + to.toArray());
          largestRise = Math.max(largestRise, Math.abs(to.y-from.y));
          const floor = bridgeFloor(to.x, to.z);
          if (floor !== undefined) {
            assert.ok(visibleGround(to.x, to.z) <= floor + 0.001, 'Terrain pierces walking surface');
            assert.equal(to.y, floor);
          }
        }
        const p = player.getPlayerPosition();
        assert.ok(Math.hypot(x-p.x,z-p.z) < 0.001, 'Did not reach ' + [x,z]);
      }
    }
    assert.ok(largestRise < 0.12, 'Step at landing: ' + largestRise);
    for (const sign of [-1, 1]) {
      assert.ok(player.restoreGroundPosition(BRIDGE_X, BRIDGE_Z, 0));
      player.setMoveInput(0, sign);
      for (let i=0; i<60; i++) player.update(1/60);
      const { z } = player.getPlayerPosition();
      assert.ok(Math.abs(z-BRIDGE_Z) > 1 && Math.abs(z-BRIDGE_Z) < 1.2);
    }
    console.log({ compact, frames, largestRise, rails: 'blocked both sides' });
    player.dispose();
    terrain.dispose();
    assert.equal(releases, 1);
  }
  landmarks.dispose();
} finally {
  await vite.close();
}
