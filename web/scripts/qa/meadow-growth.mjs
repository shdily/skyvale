// Compare against the old four-neighbour test and re-enable zero-width
// ribbons on the same pose. Include the water camera in both totals.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.argv[2]);
assert(['localhost','127.0.0.1'].includes(url.hostname));
url.searchParams.set('playtest','1');
url.hash = '/world';
const sites = [
  [-22.35,40.5,0], [-22.35,30.5,1.1], [-85,15,0], [-85,15,1.63],
  [-331,124,0], [747,-61,0], [-53,214,0,.12,8], [197,-78,.34],
  [166,102,0,.11,10], [-68,-86,.1],
];
const browser = await chromium.launch({ channel:'chrome' });
try {
  const viewport = {width:932,height:430};
  const page = await browser.newPage({viewport,screen:viewport,hasTouch:true,isMobile:true,deviceScaleFactor:3});
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{
    if (m.type()==='error' || /GL_INVALID|context lost/i.test(m.text())) errors.push(m.text().slice(0,300));
  });
  await page.addInitScript(()=>{
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({detail:r})=>{
      if (!r.isWebGLRenderer || window.meadow) return;
      const snapshot = window.meadow = { r };
      const render = r.render;
      r.render = function(world,camera) {
        const target = r.getRenderTarget();
        if (target?.depthTexture && camera.isPerspectiveCamera && target.width===r.domElement.width) {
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
    window.meadow?.stage && !document.querySelector('.world__loading'),null,{timeout:90000});
  let before=0,after=0;
  for (const coords of sites) {
    await page.evaluate(args=>window.__worldPlacePlayer(...args),coords);
    await page.waitForTimeout(550);
    const result = await page.evaluate(()=>{
      const {r,world,camera,target,stage,flat} = window.meadow;
      const field=world.getObjectByName('painterly-grass');
      const land=field.parent.children.find(o=>o.material?.userData.painterlyGround);
      const {texture,map}=land.material.userData.painterlyGround;
      const mask=texture.userData.growthMask;
      const {data,width:n}=texture.image;
      const gl=r.getContext();
      const {width,height}=target;
      const original = mask.empty, direct=r.renderBufferDirect;
      const grass=[];
      field.traverse(o=>{
        const m=o.material;
        if (m?.customProgramCacheKey()==='painterly-grass')
          grass.push([m,m.onBeforeCompile,m.customProgramCacheKey]);
      });
      if (grass.length!==2) throw Error('Expected the two grass layers');
      let count=0;
      r.renderBufferDirect=function(c,s,g) {
        if (g.userData.rootCount) count+=g.instanceCount*g.index.count/3;
        return direct.apply(this,arguments);
      };
      function draw() {
        count=0;
        r.setRenderTarget(target);
        r.render(world,camera);
        r.setRenderTarget(null);
        r.render(stage,flat);
        const pixels=new Uint8Array(width*height*4);
        gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return {pixels,count};
      }
      try {
        draw();
        const actual=draw();
        // Same set as the previous integral image. Every texel that can
        // influence a root is treated as though it had weight 1.
        mask.empty=(x,z,w,d)=>{
          const k=n/map.w;
          x=(x-map.x)*k-.5;
          z=(z-map.y)*k-.5;
          const l=Math.max(0,Math.floor(x-w*k-.002)), h=Math.min(n,Math.floor(x+w*k+.002)+2);
          const a=Math.max(0,Math.floor(z-d*k-.002)), b=Math.min(n,Math.floor(z+d*k+.002)+2);
          for (let j=a;j<b;j++) for (let i=l;i<h;i++) if (data[4*(j*n+i)+1]>=.298) return false;
          return true;
        };
        mask.revision++;
        for (const [m,compile] of grass) {
          m.customProgramCacheKey=()=>'grass-with-zero-width-ribbons';
          m.onBeforeCompile=function(shader,renderer) {
            compile.call(this,shader,renderer);
            const condition='height * growth * 1.36 < .05';
            if (!shader.vertexShader.includes(condition)) throw Error('Missing ribbon guard');
            shader.vertexShader=shader.vertexShader.replace(condition,'false');
          };
          m.needsUpdate=true;
        }
        const expected=draw();
        let changed=0,lit=0;
        for(let i=0;i<actual.pixels.length;i+=4) {
          const a=actual.pixels,b=expected.pixels;
          if(a[i]!==b[i] || a[i+1]!==b[i+1] || a[i+2]!==b[i+2]) changed++;
          if(b[i]+b[i+1]+b[i+2]>15) lit++;
        }
        return {before:expected.count,after:actual.count,changed,lit:lit/(width*height)};
      } finally {
        for (const [m,compile,key] of grass) {
          m.onBeforeCompile=compile;
          m.customProgramCacheKey=key;
          m.needsUpdate=true;
        }
        r.renderBufferDirect=direct;
        mask.empty=original;
        mask.revision++;
      }
    });
    console.log(coords,result);
    assert.deepEqual(errors,[]);
    assert(result.lit>.5, 'empty frame');
    assert.equal(result.changed,0,'growth culling changed visible pixels at '+coords);
    before+=result.before;
    after+=result.after;
  }
  console.log({before,after});
  assert(after>0 && after<before);
} finally {
  await browser.close();
}
