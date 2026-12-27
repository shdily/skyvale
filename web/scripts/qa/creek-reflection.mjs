// Follow-camera passes only. Check the actual renderer, including the compact
// profile. No replacing the scene, forcing a mirror draw or freezing weather.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [url, out] = process.argv.slice(2);
await mkdir(out, { recursive:true });
const browser = await chromium.launch({ channel:'chrome' });
const report = { errors:[], views:[] };
const crossingOnly = process.argv.includes('--crossing-only');

async function crossInRain(page) {
  await page.evaluate(() => {
    window.__worldSetWeather('rain', true);
    window.__worldPlacePlayer(154, 78, -Math.PI/2, .11, 10);
  });
  await page.waitForFunction(() => window.__worldPerf.weather === 'rain');
  await page.waitForTimeout(1600);
  const cdp = await page.context().newCDPSession(page);
  const stick = await page.getByRole('button', { name:'移动摇杆' }).boundingBox();
  assert.ok(stick);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const point = { id:1, x:stick.x+stick.width/2, y:stick.y+stick.height/2 };
  await page.evaluate(() => {
    window.framesSeen = [];
    window.moveAt = undefined;
    window.addEventListener('pointermove', () => { window.moveAt = performance.now(); }, { capture:true, once:true });
  });
  await touch('touchStart',[point]);
  try {
    await touch('touchMove',[{...point, y:point.y-stick.height*.36}]);
    await page.waitForFunction(() => window.__worldPerf.x >= 177, null, { timeout:18000 });
  } finally { await touch('touchEnd',[]); }
  const {frames, moveAt} = await page.evaluate(() => ({frames:window.framesSeen, moveAt:window.moveAt}));
  const motion = frames.filter(f => f.t >= moveAt);
  const first = motion.find(f => f.eye[0] > frames[0].eye[0]+.025);
  assert.ok(first && motion.length > 30);
  const gaps = motion.slice(1).map((f,i) => f.t-motion[i].t).sort((a,b) => a-b);
  const mirrored = motion.filter(f => f.eyes.length);
  const percentile = (key,q) => motion.map(f=>f[key]).sort((a,b)=>a-b)[Math.ceil(motion.length*q)-1];
  const result = {
    medianCalls:percentile('calls',.5), medianTriangles:percentile('triangles',.5),
    medianSubmissionMs:percentile('submissionMs',.5), p95SubmissionMs:percentile('submissionMs',.95),
    frames, moveAt, cameraResponseMs:first.t-moveAt, buffer:first.buffer,
    fps:1000*gaps.length/(motion.at(-1).t-motion[0].t),
    p95:gaps[Math.ceil(gaps.length*.95)-1], peak:gaps.at(-1), over50:gaps.filter(ms=>ms>50).length,
    reflected:mirrored.length, active:motion.length,
  };
  report.crossing = result;
  console.log('crossing', JSON.stringify({...result,frames:undefined}));
  assert.ok(mirrored.length > 30 && mirrored.some(f => f.wood && f.wet > .85));
  for (const f of mirrored) {
    const [mx,my,mz] = f.eyes[0], [x,y,z] = f.eye;
    assert.equal(f.eyes.length,1);
    assert.ok(Math.hypot(mx-x,my+y-2*f.level,mz-z) < .0001);
  }
  await page.screenshot({path:join(out,'crossed.png')});
}

async function walkLakeBank(page, compact) {
  await page.evaluate(() => {
    window.__worldPlacePlayer(222,-32,-.19,.135,7);
    window.framesSeen = [];
  });
  await page.waitForFunction(() => window.__worldPerf.z < -31 && window.__worldPerf.z > -33);
  await page.waitForTimeout(600);
  const tag = compact ? 'low' : 'full';
  for (const [key,label] of [['w','arrive'],['s','return']]) {
    await page.evaluate(() => { window.framesSeen = []; });
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(key => key==='w' ? window.__worldPerf.z < -40 : window.__worldPerf.z > -33,
        key, {timeout:6500});
    } finally { await page.keyboard.up(key); }
    const frames = await page.evaluate(() => window.framesSeen);
    report.views.push({compact,name:'lake-'+label,frames});
    await page.screenshot({path:join(out,tag+'-lake-'+label+'.png')});
    assert.ok(frames.length>12);
    for (const f of frames) {
      assert.equal(f.eyes.length,1);
      assert.ok(f.lake>.95 && !f.port && !f.strength);
      const [mx,my,mz] = f.eyes[0], [x,y,z] = f.eye;
      assert.ok(Math.hypot(mx-x,my+y-2*f.level,mz-z)<.0001);
    }
    const ms = frames.at(-1).t-frames[0].t;
    console.log(tag,'lake',label,frames.length,((frames.length-1)*1000/ms).toFixed(2));
  }
}
try {
  for (const compact of crossingOnly ? [true] : [false, true]) {
    const viewport = compact ? { width:844, height:390 } : { width:1920, height:1080 };
    const page = await browser.newPage({ viewport, isMobile:compact, hasTouch:compact,
      deviceScaleFactor:compact ? 3 : 1 });
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' || /GL_INVALID|context lost/i.test(m.text())) report.errors.push(m.text());
    });
    await page.addInitScript(low => {
      if (low) {
        Object.defineProperty(navigator, 'hardwareConcurrency', { get:() => 4 });
        Object.defineProperty(navigator, 'deviceMemory', { get:() => 2 });
      }
      window.framesSeen = [];
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail:r }) => {
        if (!r.isWebGLRenderer) return;
        const render = r.render, autoReset = r.info.autoReset;
        let water, oak, sample;
        // Aggregate the same two passes in either order. The default reset
        // at the start of each render would lose one pass or part of it.
        const begin = () => {
          r.info.reset();
          r.info.autoReset = false;
          return { t:performance.now(), eyes:[], wood:0 };
        };
        r.render = function(scene, camera) {
          const target = r.getRenderTarget();
          if (!target || !camera.isPerspectiveCamera) return render.apply(this, arguments);
          if (!water || !oak) scene.traverse(o => {
            if (o.material?.uniforms?.uCreekVisibility) water = o.material.uniforms;
            if (!oak && o.geometry?.attributes?.pieceExtent && o.material?.customProgramCacheKey?.().includes('rain-bridge-oak')) {
              oak = o;
              const before = o.onBeforeRender;
              o.onBeforeRender = function(...args) {
                if (sample && r.getRenderTarget()?.texture === water.uHarborReflection.value) sample.wood++;
                return before.apply(this, args);
              };
            }
          });
          // A mirror may precede the HDR pass or run inside it when
          // the shadow atlas is refreshed. Pair both with the same eye.
          if (target.texture === water?.uHarborReflection.value) {
            sample ??= begin();
            sample.eyes.push(camera.position.toArray());
            sample.size = [target.width, target.height];
            return render.apply(this, arguments);
          }
          if (target.depthTexture) {
            if (water && !window.grove) {
              const grove = { count:0, approach:[] };
              scene.traverse(o => {
                if (!o.isInstancedMesh || !o.parent?.name.startsWith('groves-')
                    || o.material.customProgramCacheKey() !== 'painterly-crown-v2') return;
                const m = o.matrixWorld.clone();
                for (let i=0; i<o.count; i++) {
                  o.getMatrixAt(i,m);
                  const [x,,z] = camera.position.clone().setFromMatrixPosition(m.premultiply(o.matrixWorld)).toArray();
                  grove.count++;
                  if (x > 130 && x < 202 && Math.abs(z-78)<21) {
                    const scale = Math.hypot(...m.elements.slice(0,3));
                    grove.approach.push({ x,z,scale });
                  }
                }
              });
              if (grove.count) window.grove = grove;
            }
            if (water) {
              sample ??= begin();
              sample.eye = camera.position.toArray();
              sample.buffer = [target.width, target.height];
              const result = render.apply(this, arguments);
              r.info.autoReset = autoReset;
              window.framesSeen.push({ ...sample, submissionMs:performance.now()-sample.t,
                triangles:r.info.render.triangles, calls:r.info.render.calls,
                strength:water.uCreekVisibility.value, wet:water.uWetnessAmount.value,
                level:water.uWaterLevel.value, port:water.uHarborVisibility.value,
                lake:water.uLakeVisibility?.value ?? 0, time:water.uTime.value });
              sample = null;
              return result;
            }
          }
          return render.apply(this, arguments);
        };
      });
    }, compact);
    await page.goto(url + '#/world');
    await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__worldPerf?.active > 0, null, {timeout:90000});
    if (compact) await crossInRain(page);
    if (crossingOnly) { await page.close(); continue; }
    for (const [name,weather,x,z,yaw] of [
      ['rain','rain',166,102,0], ['clear','clear',166,102,0],
      ['return','rain',154,78,-Math.PI/2], ['east','rain',178,78,Math.PI/2],
      // The former creek-negative control is inside the alpine basin.
      // Keep its coordinates and additionally face away from all three surfaces.
      ['lake-center','clear',224,-80,0], ['lake-shore','clear',224,-41.5,-.19],
      ['away','clear',224,-12,Math.PI],
    ]) {
      await page.evaluate(([mode,x,z,yaw]) => {
        window.__worldSetWeather(mode,true);
        window.__worldPlacePlayer(x,z,yaw,0.11,10);
      }, [weather,x,z,yaw]);
      await page.waitForTimeout(1400);
      await page.evaluate(() => { window.framesSeen.length = 0; });
      await page.waitForFunction(() => window.framesSeen.length >= 90);
      const frames = await page.evaluate(() => window.framesSeen);
      const deltas = frames.slice(1).map((f,i) => f.t - frames[i].t).sort((a,b) => a-b);
      const last = frames.at(-1);
      report.views.push({ compact,name,frames });
      console.log(compact,name,frames.length,last.size,last.wood,last.strength,last.wet,'p95',deltas[Math.floor(deltas.length*.95)].toFixed(1));
      if (name !== 'away') await page.screenshot({path:join(out,(compact?'low-':'full-')+name+'.png')});
      for (const f of frames) {
        assert.equal(f.port,0);
        assert.equal(f.eyes.length,name === 'away' ? 0 : 1);
        if (name === 'away') { assert.equal(f.strength,0); assert.equal(f.lake,0); continue; }
        if (name.startsWith('lake-')) {
          assert.equal(f.strength,0);
          assert.ok(f.lake > .95, 'missing reflected lake');
        } else {
          assert.equal(f.lake,0);
          assert.ok(f.wood && f.strength > 0.95, 'missing reflected bridge');
        }
        assert.ok(weather === 'clear' ? f.wet < 0.01 : f.wet > 0.85);
        const [mx,my,mz] = f.eyes[0];
        const [cx,cy,cz] = f.eye;
        assert.ok(Math.hypot(mx-cx,my+cy-2*f.level,mz-cz) < 0.0001);
      }
      assert.ok(last.time > frames[0].time);
    }
    await walkLakeBank(page, compact);
    const grove = await page.evaluate(() => window.grove);
    assert.ok(grove?.count > 0);
    const inRoad = grove.approach.filter(({x,z,scale}) =>
      Math.hypot(Math.max(0,Math.abs(x-166)-23), z-78) < 4.6*scale+1.4);
    report.groves ??= [];
    report.groves.push({ compact,...grove,inRoad });
    console.log('crowns', compact, grove.count, 'in approach', inRoad.length);
    if (!process.argv.includes('--baseline')) assert.equal(inRoad.length,0);
    await page.close();
  }
  assert.deepEqual(report.errors,[]);
} finally {
  await writeFile(join(out,'creek.json'),JSON.stringify(report));
  await browser.close();
}
