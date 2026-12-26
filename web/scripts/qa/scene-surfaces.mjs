// Check the same two displaced meshes used by the game, including the
// compact shoreline. A screenshot alone cannot detect a floating stream.
import assert from 'node:assert/strict';
import { createWorldServer } from './world-test-server.mjs';

const vite = await createWorldServer();
const load = file => vite.ssrLoadModule('/world/render/' + file + '.ts');
try {
  const { MacroContinentTerrain, sampleContinentHeight } = await load('macroTerrain');
  const { renderedGround } = await load('renderedGround');
  const { computeLook } = await load('look');
  const { RiverCascades } = await load('RiverCascades');
  const { BANK_STREAMS } = await load('bankStreams');
  const { WORLD_ISLANDS } = await vite.ssrLoadModule('/world/graph/worldContent.ts');

  for (const compact of [false, true]) {
    const terrain = new MacroContinentTerrain(computeLook('light','start','clear'),true,compact,true);
    const heightAt = renderedGround(terrain.group);
    const springs = new RiverCascades(false,terrain.group);
    for (const stream of BANK_STREAMS) {
      const { position, flow } = springs.group.getObjectByName(stream.name).geometry.attributes;
      assert.equal(position.count, flow.count);
      let previous = Infinity;
      let end = 0;
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i);
        const bed = heightAt(position.getX(i),position.getZ(i));
        const pool = flow.getZ(i);
        const submerged = flow.getW(i);
        if (pool === 0 && submerged === 0) {
          assert.ok(y - bed > .02 && y - bed < .17, stream.name+' depth at '+i);
        }
        if (flow.getX(i) !== 0) continue;
        // Ignore the hidden rows under the rock at the spring.
        if (flow.getY(i) > .28) assert.ok(y <= previous + .001, stream.name+' uphill at '+i);
        if (pool === 1) assert.ok(y > bed && Math.abs(y-previous) < .01);
        previous = y;
        end = stream.pool ? pool : submerged;
      }
      assert.equal(end, 1, stream.name+' outlet');
      console.log(compact,stream.name,position.count);
    }
    springs.dispose();
    assert.equal(springs.group.children.length,0);
    // Check the occupied part of every deck against the displayed terrain,
    // including where neighbouring camps or arena approaches grade the slope.
    for (const {position:[x,,z],chapterId} of WORLD_ISLANDS) {
      const base = sampleContinentHeight(x,z);
      let peak = -Infinity;
      for (let a = 0; a < 120; a++) {
        const dx = Math.cos(a*Math.PI/60), dz = Math.sin(a*Math.PI/60);
        for (let r = 0; r <= 10; r += .5) {
          peak = Math.max(peak,heightAt(x+dx*r,z+dz*r)-base);
        }
      }
      assert.ok(peak < 1.65, chapterId+' terrain pierces deck by '+(peak-1.65)+' m');
    }
    console.log(compact,WORLD_ISLANDS.length,'clear station decks');
    terrain.dispose();
  }
} finally {
  await vite.close();
}
