// The order may change for grass and flower draws. Membership and the
// original buffer used by the butterflies must stay exactly the same.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  server: { middlewareMode:true, hmr:false, watch:null },
  optimizeDeps: { noDiscovery:true, include:[] },
  appType:'custom',
});
try {
  const { groupRoots } = await server.ssrLoadModule('/src/world/render/painterly/meadowPlacement.ts');
  const { flowerSeeds } = await server.ssrLoadModule('/src/world/render/painterly/flowers.ts');
  for (const count of [60000, 110000, 150000, 250000]) {
    const input = flowerSeeds(count, 37);
    input.set([0,0,0,1, 1,1,1,0, 1,0,1,0, 0,1,1,0]);
    const source = input.slice();
    const grouped = groupRoots(input);
    assert.deepEqual(input, source);
    assert.equal(grouped.length, input.length);
    const bin = (a,i) => Math.min(31, Math.floor(a[i]*32)) + Math.min(31, Math.floor(a[i+1]*32))*32;
    const order = Array.from({length:count}, (_,i) => 4*i);
    order.sort((a,b) => bin(source,a)-bin(source,b));
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 4; j++) assert.equal(grouped[i*4+j], source[order[i]+j]);
    }
    console.log(count, 'roots preserved in stable cell order, input unchanged');
  }
} finally {
  await server.close();
}
