import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile('src/scene3d/manager/MobileRenderScale.ts','utf8');
const { code } = await transform(source,{loader:'ts', format:'esm'});
const { surfacePixelRatio, handheldPixelBudget, WorldFrameBudget } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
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
const budget = new WorldFrameBudget();
const feed = (n,ms,cost) => {
  let changes=0;
  for(let i=0;i<n;i++) if(budget.advance(ms,cost)) changes++;
  return changes;
};
assert.equal(feed(240, 1000/60),0);
for(let i=0;i<6;i++) {
  assert.equal(feed(1,110)+feed(58,1000/60),0,'single long frame');
}
assert.equal(feed(8,42),0);
budget.resetWindow();
assert.equal(feed(15,42),0,'partial windows around a pause must not combine');
assert.equal(feed(1,3500),0);
assert.equal(feed(30,1000/30),1,'sustained missed frames');
const reduced=budget.ratio(2);
assert.ok(reduced<2 && reduced>1);
assert.equal(feed(160,1000/60),0,'cooldown');
assert.equal(feed(300,1000/60),1,'recover when stable');
assert.equal(budget.ratio(2),2);
assert.equal(feed(400,35),1,'do not chase an unchanged browser or CPU cap');
assert.equal(feed(100,29),1,'GPU improvement but still slow');
assert.equal(feed(100,24),1,'lower bound');
assert.equal(budget.ratio(1.2),1);
assert.equal(budget.ratio(.88),.88);
assert.equal(feed(360,1000/60),0,'failed recovery increases backoff');
for(const mode of ['quality','smooth']) {
  budget.select(mode);
  assert.equal(feed(500,35)+feed(500,16),0);
  assert.equal(budget.ratio(2),mode==='quality'?2:1.36);
}
budget.select('auto');
assert.equal(budget.ratio(2),2);
assert.equal(feed(80,23,21),0,'do not allocate a new target on a CPU-bound pan');
assert.equal(feed(70,32,30),1,'allow a probe on a severely blocked driver');
assert.equal(feed(100,21,19),0,'main-thread fluctuations should not trigger another resize');
assert.equal(feed(200,33,29),0,'do not compound a main-thread slowdown with more resizes');
assert.equal(feed(200,26,10),1,'new pressure outside the render loop can still adapt');
console.log('40 DPR combinations, memory limits, sustained load, recovery, cooldown and manual overrides passed');
