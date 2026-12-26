import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile('src/scene3d/manager/MobileRenderScale.ts','utf8');
const { code } = await transform(source,{loader:'ts', format:'esm'});
const { surfacePixelRatio, handheldPixelBudget } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const max = 7680 * 4320;
for (const density of [1,1.25,1.5,2,2.75,3,3.5,4]) {
  for (const [w,h] of [[568,320],[844,390],[960,540],[390,844],[1280,720]]) {
    assert.equal(surfacePixelRatio(density,w,h,max,8192),density);
  }
}
assert.equal(surfacePixelRatio(3,1920,1080,max,4096),4096/1920);
assert.equal(surfacePixelRatio(4,3840,2160,max,16384),2);
assert.equal(surfacePixelRatio(1,7680,4320,max,8192),1);
assert.equal(surfacePixelRatio(2,1080,1920,Infinity,4096),2);
for(const [memory,restored,limit] of [
  [undefined,false,1920*1080], [8,false,1920*1080], [4,false,1600*900],
  [2,false,1280*720], [8,true,1280*720]
]) {
  const budget=handheldPixelBudget(memory,restored);
  assert.equal(budget,limit);
  const ratio=surfacePixelRatio(3,844,390,budget,4096);
  assert.ok(Math.floor(844*ratio)*Math.floor(390*ratio)<=limit);
}
const manager=await readFile('src/scene3d/manager/Scene3DManager.ts','utf8');
assert.doesNotMatch(manager,/applyPerfLevel|setRenderPixelRatio|recordPerf\(|mobileScale\?\.sample|shadowMap.enabled = false/);
console.log('40 native DPR combinations, hardware limits and frame-loop policy passed');
