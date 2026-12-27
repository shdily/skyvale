// Usage: node scripts/qa/world-culling.mjs http://127.0.0.1:4287/
// Freeze each pose and render it with and without static draw culling.
// readPixels is deliberately isolated from the frame-budget benchmark.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const url = new URL(process.argv[2]);
assert(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash = '/world';
const sites = [
  [-22.35,40.5,0], [-22.35,30.5,1.1], [-85,15,0], [-85,15,1.63],
  [-331,124,0], [747,-61,0], [-53,214,0,.12,8], [197,-78,.34], [-68,-86,.1],
];

const browser = await chromium.launch({channel:'chrome'});
try {
  for (const touch of [false,true]) {
    const viewport = touch ? {width:932,height:430} : {width:1920,height:1080};
    const page = await browser.newPage({viewport,screen:viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?3:1});
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console', m=>{
      if (m.type()==='error' || /GL_INVALID|context lost/i.test(m.text())) errors.push(m.text().slice(0,300));
    });
    await page.addInitScript(()=>{
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe', ({detail:renderer})=>{
        if (!renderer.isWebGLRenderer || window.capture) return;
        const snapshot = window.capture = { renderer };
        const render = renderer.render;
        renderer.render = function(world,camera) {
          const target = renderer.getRenderTarget();
          if (target?.depthTexture && camera.isPerspectiveCamera && target.width===renderer.domElement.width) {
            Object.assign(snapshot,{world,camera,target});
          }
          if (!target && world.children[0]?.material?.uniforms?.tDrawn) {
            Object.assign(snapshot,{stage:world,flat:camera});
          }
          return render.apply(this,arguments);
        };
      });
    });
    await page.goto(url.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__worldShaderWarmupDone && window.__worldPerf?.active>0 &&
      window.capture?.stage && !document.querySelector('.world__loading'),null,{timeout:90000});
    for (const coords of sites) {
      await page.evaluate(args=>window.__worldPlacePlayer(...args),coords);
      await page.waitForTimeout(850);
      const result = await page.evaluate(()=>{
        const {renderer,world,camera,target,stage,flat} = window.capture;
        const gl = renderer.getContext();
        const {width,height} = target;
        function draw() {
          renderer.setRenderTarget(target);
          renderer.render(world,camera);
          renderer.setRenderTarget(null);
          renderer.render(stage,flat);
          const pixels = new Uint8Array(width*height*4);
          gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
          return pixels;
        }
        draw();
        const actual = draw();
        const saved = [];
        let expected;
        try {
          world.traverseVisible(mesh=>{
            if (!mesh.geometry) return;
            const kind = mesh.material?.customProgramCacheKey?.();
            if (kind==='painted-continent' || mesh.name==='landmark-harborDeck' ||
                (mesh.isInstancedMesh && mesh.boundingBox && /botanical-leaf|painterly-crown/.test(kind))) {
              const {frustumCulled,onBeforeRender,onAfterRender} = mesh;
              saved.push([mesh,{frustumCulled,onBeforeRender,onAfterRender}]);
              mesh.frustumCulled = false;
              mesh.onBeforeRender = mesh.onAfterRender = ()=>{};
            }
          });
          expected = draw();
        } finally {
          for (const [mesh,state] of saved) Object.assign(mesh,state);
        }
        let changed=0, peak=0, lit=0;
        for (let i=0; i<actual.length; i+=4) {
          const d = Math.max(Math.abs(actual[i]-expected[i]), Math.abs(actual[i+1]-expected[i+1]),
            Math.abs(actual[i+2]-expected[i+2]));
          if (d) changed++;
          if (expected[i]+expected[i+1]+expected[i+2]>15) lit++;
          peak=Math.max(peak,d);
        }
        return {meshes:saved.length,changed,peak,lit,pixels:width*height};
      });
      console.log(touch?'touch':'desktop',coords,result);
      assert.deepEqual(errors,[]);
      assert(result.meshes>10 && result.lit>result.pixels/2, 'empty frame or missing world');
      assert.equal(result.changed,0,'culling changed visible pixels at '+coords);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
