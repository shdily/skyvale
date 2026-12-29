// Exercise the ordinary follow camera and walking input. The regional jumps
// below profile loading only. sanctuary-traversal.mjs checks real portals.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [url, out] = process.argv.slice(2);
assert.ok(url && out, 'world-motion.mjs URL OUT');
// Test all three regions in an isolated profile. Wind seals start unlit.
const target = new URL(url);
target.searchParams.set('playtest', '1');
target.hash = '/world';
const excluded = /tensorflow|tfjs|\/tf-(?:core|cpu|webgl|learning)\b|\/(?:features|train|world\/theater|courses|lessons?)\/|\/(?:study(?:Routes|Actions|Progress)?|(?:Home|Start|Chapter|TrainLab|Atlas|Pipeline|FirstRun|Code)Page|stationModels|chapterSimSpecs|atlasData|learning)(?:[./-]|$)/i;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const viewport = { width: 1920, height: 1080 };
const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1 });
const report = { url: target.href, viewport, phases: {}, materials: {}, requests: [], errors: [] };
page.on('request', req => {
  const path = new URL(req.url()).pathname;
  if (excluded.test(decodeURIComponent(path))) report.errors.push('Unexpected module ' + path);
  if (/\.(?:gltf|glb|bin|obj|fbx|webp|png|jpe?g|ktx2|exr|hdr|r16f|rgba16f|rgba|json)$/i.test(path))
    report.requests.push(decodeURIComponent(path));
});
page.on('pageerror', err => report.errors.push(err.message));
page.on('console', msg => { if (msg.type() === 'error') report.errors.push(msg.text()); });
await page.addInitScript(() => {
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__motion = { times: [] };
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
    if (!renderer.isWebGLRenderer) return;
    const draw = renderer.render;
    let pending;
    renderer.render = function (scene, camera) {
      const rt = this.getRenderTarget();
      const result = draw.apply(this, arguments);
      const canvas = this.domElement;
      if (rt && camera.isPerspectiveCamera && rt.depthTexture && rt.texture.type === 1016
        && rt.width === canvas.width && rt.height === canvas.height) {
        pending = { scene, camera, rt, renderer };
      } else if (!rt && pending && pending.rt.texture === scene.children[0]?.material?.uniforms?.tDrawn?.value
        && canvas.matches('.world__canvas canvas')) {
        window.__motion.current = pending;
        window.__motion.times.push(performance.now());
        pending = undefined;
      }
      return result;
    };
  });
});

// Separate profiling runs keep the official intervals free of CDP sampling.
const profileFrames = process.env.ECHO_PROFILE_MOTION === '1';
const cdp = profileFrames ? await page.context().newCDPSession(page) : null;
const stalls = [];
async function beginProfile() {
  await cdp.send('Performance.enable');
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', {interval: 750});
  await cdp.send('Profiler.start');
  await page.evaluate(() => {
    const {renderer} = window.__motion.current;
    const gl = renderer.getContext();
    const calls = window.__motion.calls = [];
    for (const [target, names] of [
      [renderer, ['render','compile']],
      [gl,['getUniformLocation','getProgramParameter','linkProgram','compileShader',
        'getActiveUniform','bufferData','bufferSubData','texImage2D','texSubImage2D',
        'drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','useProgram']]
    ]) for (const name of names) {
      const original = target[name];
      target[name] = function(...args) {
        const start = performance.now();
        const value = original.apply(this,args);
        const end = performance.now();
        if (end-start>3) calls.push({name,start,end,ms:+(end-start).toFixed(1),programs:renderer.info.programs.length});
        return value;
      };
    }
  });
}
async function finishProfile() {
  const {profile} = await cdp.send('Profiler.stop');
  const {metrics} = await cdp.send('Performance.getMetrics');
  const origin = metrics.find(m=>m.name==='NavigationStart').value * 1000;
  const calls = await page.evaluate(()=>window.__motion.calls);
  const nodes = new Map(profile.nodes.map(n=>[n.id,n]));
  for (const n of nodes.values()) for(const child of n.children ?? []) nodes.get(child).parent = n.id;
  const label = ({callFrame:f}) => (f.functionName || '<anonymous>')+' '+f.url.split('/').at(-1)+':'+f.lineNumber+':'+f.columnNumber;
  let stamp = profile.startTime/1000-origin;
  const samples = profile.samples.map((id,i)=>{
    const dt = profile.timeDeltas[i]/1000;
    stamp+=dt;
    return {id,stamp,dt};
  });
  for (const s of stalls) {
    const weights = new Map();
    for(const {id,stamp,dt} of samples) {
      if(stamp-dt>=s.end || stamp<=s.start) continue;
      const ms=Math.min(stamp,s.end)-Math.max(stamp-dt,s.start);
      weights.set(id,(weights.get(id)??0)+ms);
    }
    s.cpu = [...weights].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([id,ms])=>{
      const stack=[];
      for(let n=nodes.get(id); n && stack.length<8; n=nodes.get(n.parent)) stack.push(label(n));
      return {ms:+ms.toFixed(1),stack};
    });
    s.calls = calls.filter(c=>c.start<s.end && c.end>s.start);
  }
  await writeFile(join(out,'stalls.json'),JSON.stringify(stalls,null,2));
  await cdp.detach();
}

let trace;
const traceFrames = process.env.ECHO_TRACE_EXIT === '1';
async function traceStart() {
  trace = await page.context().newCDPSession(page);
  await trace.send('Tracing.start',{categories:'devtools.timeline,cc,gpu,blink.user_timing,v8,v8.execute,disabled-by-default-gpu.service,toplevel',transferMode:'ReturnAsStream'});
}
async function traceEnd() {
  const done = new Promise(resolve => trace.once('Tracing.tracingComplete', resolve));
  await trace.send('Tracing.end');
  const {stream} = await done;
  let result = '';
  for (;;) {
    const {data,eof} = await trace.send('IO.read',{handle:stream});
    result += data;
    if(eof)break;
  }
  await trace.send('IO.close',{handle:stream});
  await trace.detach();
  const {traceEvents} = JSON.parse(result);
  const threads = new Map(traceEvents.filter(e=>e.name==='thread_name').map(e=>[e.tid,e.args.name]));
  const mark = traceEvents.find(e=>e.name==='exit-start');
  const rows=traceEvents.filter(e=>e.dur>6000 || e.name==='FireAnimationFrame' || e.name==='DrawFrame').map(e=>[
    +((e.ts-mark.ts)/1000).toFixed(2),+(e.dur/1000).toFixed(2),threads.get(e.tid),e.name
  ]).sort((a,b)=>a[0]-b[0]);
  await writeFile(join(out,'trace.json'),JSON.stringify(rows,null,2));
}

async function phase(name, action) {
  const start = await page.evaluate(entering => {
    const m = window.__motion;
    m.times = m.times.slice(-1);
    if (entering) {
      // During boarding, the game deliberately retains the last outdoor
      // image. Keep the original HDR interval AND measure opportunities for
      // the DOM animation to advance. rAF does not prove actual presentation.
      const boarding = m.boarding = { request:performance.now(), ticks:[], raf:0 };
      const tick = () => {
        boarding.ticks.push({
          time:performance.now(),
          cancel:!!document.querySelector('.world__crossing'),
          landed:!!document.querySelector('.sea-passage--landed'),
          room:window.__worldPerf.sanctuaryId
        });
        boarding.raf = requestAnimationFrame(tick);
      };
      tick();
    }
    return { ...window.__worldPerf, view: m.current.camera.getWorldDirection(m.current.camera.position.clone()).toArray() };
  }, name.startsWith('enter-'));
  const success = await action();
  await page.waitForTimeout(420);
  const { times, end, boarding } = await page.evaluate(() => {
    const m = window.__motion;
    const boarding = m.boarding;
    if (boarding) {
      cancelAnimationFrame(boarding.raf);
      delete m.boarding;
    }
    return { times: m.times, boarding, end: { ...window.__worldPerf,
      view: m.current.camera.getWorldDirection(m.current.camera.position.clone()).toArray() } };
  });
  const intervals = times.slice(1).map((t, i) => t - times[i]);
  if (profileFrames) intervals.forEach((dt,i)=>{
    if(dt>40) stalls.push({name,frame:i,ms:+dt.toFixed(1),start:times[i],end:times[i+1]});
  });
  const sorted = intervals.slice().sort((a, b) => a - b);
  assert.ok(sorted.length > 0);
  report.phases[name] = { start, end, success: success !== false, frames: sorted.length,
    maxMs: sorted.at(-1), p95Ms: sorted[Math.ceil(0.95 * sorted.length) - 1],
    over50: intervals.filter(dt => dt > 50), intervals };
  if (boarding) {
    const {request,ticks}=boarding;
    const gaps=ticks.slice(1).map(({time},i)=>time-ticks[i].time);
    const first=predicate=>ticks.find(predicate)?.time;
    const relative=time=>time==null ? null : +(time-request).toFixed(1);
    report.phases[name].passage={
      cancelVisibleMs:relative(first(t=>t.cancel)),
      firstRoomTickMs:relative(first(t=>t.room===end.sanctuaryId)),
      fadeStartMs:relative(first(t=>t.landed)),
      maxCallbackGapMs:+Math.max(0,...gaps).toFixed(1),
      over50:gaps.filter(dt=>dt>50), ticks
    };
  }
  console.log(name, end.x.toFixed(2), end.z.toFixed(2), 'peak', sorted.at(-1).toFixed(1), success !== false);
}

async function inspect(name) {
  await page.screenshot({ path: join(out, name + '.png') });
  report.materials[name] = await page.evaluate(() => {
    const { scene, rt, renderer } = window.__motion.current;
    const assets = new Map();
    const types = {};
    const visible = new Set();
    const pbr = {};
    scene.traverseVisible(o => visible.add(o));
    scene.traverse(o => {
      if (!o.material) return;
      for (const mat of [o.material].flat()) {
        if (!mat) continue;
        const type = mat.type;
        if (!assets.has(mat)) {
          assets.set(mat, true);
          types[type] = (types[type] || 0) + 1;
        }
        if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) continue;
        const names = [];
        for (let parent = o; parent; parent = parent.parent) if (parent.name) names.unshift(parent.name);
        const key = [...names, mat.name || type].join('/');
        const entry = pbr[key] ??= { objects: 0, visible: 0 };
        entry.objects++;
        if (visible.has(o)) entry.visible++;
      }
    });
    // Read the buffer outside the timed windows. A half-float exponent of
    // 31 is nonfinite, including infinities that postprocessing may conceal.
    const values = new Uint16Array(rt.width * rt.height * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, values);
    let nonfinitePixels = 0, litPixels = 0;
    for (let i = 0; i < values.length; i += 4) {
      if ((values[i] & 0x7c00) === 0x7c00 || (values[i + 1] & 0x7c00) === 0x7c00
        || (values[i + 2] & 0x7c00) === 0x7c00) nonfinitePixels++;
      if (values[i] || values[i + 1] || values[i + 2]) litPixels++;
    }
    return { types, pbr, pixels: rt.width * rt.height, litPixels, nonfinitePixels };
  });
  await page.waitForTimeout(300);
}

const place = (x, z, yaw, weather) => page.evaluate(([x, z, yaw, weather]) => {
  window.__worldSetWeather(weather, true);
  window.__worldPlacePlayer(x, z, yaw, 0.12, 6);
}, [x, z, yaw, weather]);
async function walkToX(name, x, direction) {
  await phase(name, async () => {
    await page.keyboard.down('w');
    try {
      return await page.waitForFunction(([x, sign]) => (window.__worldPerf.x - x) * sign >= 0,
        [x, direction], { timeout: 9000 }).then(() => true, () => false);
    } finally {
      await page.keyboard.up('w');
    }
  });
  await inspect(name);
}
try {
  await page.goto(target.href, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worldShaderWarmupDone && window.__motion.current, null, { timeout: 120_000 });
  if (cdp) await beginProfile();
  await phase('to-harbor', () => place(-87, 10, Math.PI / 2, 'sunset'));
  await page.mouse.move(940, 530);
  await phase('first-turn', async () => {
    await page.mouse.down();
    await page.mouse.move(1240, 530, { steps: 20 });
    await page.mouse.up();
  });
  await phase('turn-back', async () => {
    await page.mouse.down();
    await page.mouse.move(940, 530, { steps: 20 });
    await page.mouse.up();
  });
  await walkToX('quay', -111, -1);
  await walkToX('gate', -121, -1);
  await phase('to-rain', () => place(154.5, 78, -Math.PI / 2, 'rain'));
  await walkToX('rain-mid', 166, 1);
  await walkToX('rain-end', 177.5, 1);
  for (const id of ['dawn-cavern', 'waterfall-grotto', 'mirror-illusion', 'tide-echo-ruins']) {
    await phase('enter-' + id, async () => {
      await page.evaluate(id => window.__worldEnterSanctuary(id, true), id);
      await page.waitForFunction(id => window.__worldPerf.sanctuaryId === id, id);
    });
    await page.waitForTimeout(700);
    const tracing = traceFrames && id === 'tide-echo-ruins';
    if (tracing) await traceStart();
    await inspect(id);
    let layers;
    if (tracing && process.env.ECHO_TRACE_HUD === '1') {
      // Diagnostic only. Stagger visibility after intact captures, outside
      // the scored run, to distinguish scene work from browser UI raster.
      layers = await page.addStyleTag({content:'.world > :not(.world__canvas) {opacity:0!important}'});
      await page.waitForTimeout(380);
    }
    if (tracing) await page.evaluate(()=>performance.mark('exit-start'));
    await phase('leave-' + id, async () => {
      await page.evaluate(() => window.__worldExitSanctuary());
      await page.waitForFunction(() => window.__worldPerf.sanctuaryId == null);
    });
    await page.waitForTimeout(850);
    if (layers) {
      const sets = [['hud','.world__radar-dock,.world__pins,.world__quest-box,.world__hud-top'],
        ['top','.world__radar-dock,.world__pins,.world__quest-box'],
        ['quests','.world__radar-dock,.world__pins'],['pins','.world__radar-dock'],['radar','']];
      for(const [label,selector] of sets) {
        await phase('diagnostic-'+label,()=>layers.evaluate((el,s)=>{
          el.textContent = s ? s+' {opacity:0!important}' : '';
        },selector));
        await page.waitForTimeout(210);
      }
      await layers.evaluate(el=>el.remove());
    }
    if (tracing) await traceEnd();
  }
  // Public links, hand-operated seals and return to the follow camera.
  // Keep these after the fixed benchmark to preserve its cold-entry order.
  const timeOrigin = await page.evaluate(() => {
    window.__motion.original = window.__motion.current.renderer;
    return performance.timeOrigin;
  });
  const sameWorld = async () => {
    assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin);
    assert.ok(await page.evaluate(() => {
      const { original, current } = window.__motion;
      return original === current.renderer && original.domElement === document.querySelector('.world__canvas canvas');
    }), 'The outdoor renderer must survive hash navigation');
  };
  for (const hash of ['#/start', '#/chapter/1.4', '#/lab']) {
    await phase('link-' + hash.split('/')[1], async () => {
      await page.goto(new URL(hash, target).href, { waitUntil: 'commit' });
      await page.waitForURL(url => url.hash === hash);
    });
    await sameWorld();
    assert.equal(await page.locator('.station-console, .journey-start').count(), 0);
  }
  for (const [id, name] of [['island-1-4','三色藏珍库'], ['island-2-3','林心引航台'], ['island-3-7','万帆铭廊']]) {
    const card = page.locator('.station-console').filter({ hasText: name });
    const seal = card.getByRole('group', { name: '风印机关' });
    await phase('ruin-enter-' + id, async () => {
      await page.goto(new URL('#/world?node=' + id, target).href, { waitUntil: 'commit' });
      await seal.waitFor({ timeout: 16000 });
      await sameWorld();
      assert.equal(await card.locator('.world__badge').innerText(), '待点亮');
      assert.equal(await seal.getByRole('button', { pressed: false }).count(), 3);
    });
    await phase('ruin-light-' + id, async () => {
      for (let index = 0; index < 3; ++index) {
        const needle = seal.getByRole('button').nth(index);
        const label = await needle.getAttribute('aria-label');
        const heading = /指向([东南西])/.exec(label)?.[1];
        assert.ok(heading, label);
        const turns = 3 - '东南西'.indexOf(heading);
        for (let turn = 0; turn < turns; ++turn) await needle.click();
        // Lighting the last needle replaces the entire group with the lit badge.
        if (index < 2) assert.equal(await needle.getAttribute('aria-pressed'), 'true');
      }
      await card.locator('.world__badge.is-done').waitFor();
      await seal.waitFor({ state: 'hidden' });
      await sameWorld();
    });
    await inspect('ruin-' + id);
    await phase('ruin-return-' + id, async () => {
      await card.getByRole('button', { name: '继续探索', exact: true }).click();
      await card.waitFor({ state: 'hidden' });
      await page.locator('.world[data-phase="cruising"]').waitFor();
      await sameWorld();
    });
  }
  if (cdp) await finishProfile();
  assert.deepEqual(report.errors, []);
  assert.ok(Object.values(report.materials).every(m => m.litPixels > m.pixels / 2 && !m.nonfinitePixels));
  const turn = report.phases['first-turn'];
  assert.ok(Math.abs(turn.start.view[2] - turn.end.view[2]) > 0.15, 'Camera did not turn');
  assert.ok(Object.values(report.phases).every(p => p.success), 'Walk failed');
} finally {
  await writeFile(join(out, 'motion.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
