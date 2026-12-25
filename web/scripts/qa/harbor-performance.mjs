import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const [url, reportFile, only, location = 'harbor'] = process.argv.slice(2);
assert.ok(url && reportFile, 'Usage: node scripts/qa/harbor-performance.mjs URL REPORT.json [1080p|1440p|4k|8k] [harbor|portal|ocean|ruins]');
const profiles = [
  { name: '1080p', width: 1920, height: 1080 },
  { name: '1440p', width: 2560, height: 1440 },
];
const selectedProfiles = only ? profiles.concat([
  { name: '4k', width: 3840, height: 2160 },
  { name: '8k', width: 7680, height: 4320 },
]).filter(profile => profile.name === only) : profiles;
assert.ok(selectedProfiles.length, `Unknown profile ${only}`);
const shots = {
  harbor: { x: -87, z: 10, yaw: Math.PI / 2, eye: [-78, 6.4, 29], target: [-147, 1, 14], weather: 'sunset' },
  ocean: { sanctuary: 'mirror-illusion', x: 0, z: 34, yaw: 0, tilt: 0.08, zoom: 10, weather: 'clear' },
  ruins: { sanctuary: 'tide-echo-ruins', x: 0, z: 42, yaw: 0, tilt: 0.16, zoom: 10, weather: 'clear' },
  portal: { x: -60, z: -77, yaw: 0.04, eye: [-59.3, 7.1, -68.4], target: [-59, 7.7, -100], weather: 'clear' },
};
assert.ok(Object.hasOwn(shots, location), `Unknown camera ${location}`);
const shot = shots[location];
const browserOptions = { channel: 'chrome', args: ['--enable-unsafe-swiftshader'] };

async function sampleDedicatedMemory(gpuPid) {
  assert.ok(Number.isInteger(gpuPid) && gpuPid > 0, 'Chromium GPU process PID');
  const command = `$ProgressPreference = 'SilentlyContinue'
  $ErrorActionPreference = 'Stop'
  $counterPath = [string][char]92 + 'GPU Process Memory(*)' + [char]92 + 'Dedicated Usage'
  while ($true) {
    try {
      Get-Counter $counterPath -Continuous -ErrorAction Continue | ForEach-Object {
        $rows = @($_.CounterSamples | Where-Object InstanceName -Like 'pid_${gpuPid}_*')
        if ($rows.Count -and !($rows | Where-Object { $_.Status -notin 0,1 })) {
          $sum = [long](($rows | Measure-Object CookedValue -Sum).Sum)
          [Console]::WriteLine(([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString() + ' ' + $sum))
        }
      }
    } catch {
      [Console]::Error.WriteLine($_.Exception.Message)
    }
    Start-Sleep -Milliseconds 200
  }`;
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  const requestedAt = Date.now();
  const process = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-EncodedCommand', encoded], { windowsHide: true });
  let output = '';
  let errors = '';
  process.stdout.on('data', chunk => { output += chunk; });
  process.stderr.on('data', chunk => { errors += chunk; });
  // Establish a reading on the blank tab before starting cold navigation.
  // PowerShell counter initialization can itself exceed the sample gap limit.
  while (!/^\d+ \d+\r?\n/m.test(output)) {
    if (process.exitCode !== null || Date.now()-requestedAt>15000) {
      process.kill();
      throw new Error('GPU memory counter unavailable before navigation: '+errors.slice(-256));
    }
    await delay(30);
  }
  const startedAt = Number(output.match(/^\d+/m)[0]);
  return () => {
    const endedAt = Date.now();
    process.kill();
    const readings = [...output.matchAll(/^(\d+) (\d+)\r?\n/gm)];
    const sampleAt = readings.map(m => Number(m[1]));
    const samples = readings.map(m => Number(m[2]));
    // A wildcard counter may fail if another process exits. Never accept a
    // startup-only peak, or a long gap that could span a scene transition.
    const gaps = [...sampleAt, endedAt].map((t,i) => t - (i ? sampleAt[i-1] : startedAt));
    const complete = samples.length >= 3 && gaps.every(gap => gap >= 0 && gap <= 2200);
    return { gpuPid, peakDedicatedBytes: complete ? Math.max(...samples) : null,
      requestedAt, startedAt, endedAt, sampleAt, samples, complete, maxGapMs:Math.max(...gaps), errors };
  };
}

async function measure(profile) {
  const browser = await chromium.launch(browserOptions);
  let stopSampling;
  try {
    console.log(`Opening ${profile.name} in a fresh Chromium profile`);
    const viewport = { width: profile.width, height: profile.height };
    const page = await browser.newPage({ viewport, screen: viewport, deviceScaleFactor: 1,
      reducedMotion: 'no-preference' });
    const browserSession = await browser.newBrowserCDPSession();
    const { processInfo } = await browserSession.send('SystemInfo.getProcessInfo');
    if (process.platform === 'win32') stopSampling = await sampleDedicatedMemory(processInfo.find(p => p.type === 'GPU')?.id);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(2048);
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__harborPerfSubmissions = [];
      window.__harborTransitions = [];
      window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail: renderer }) => {
        if (!renderer.isWebGLRenderer) return;
        const original = renderer.render;
        let pendingHdr, lastWorld;
        renderer.render = function (...args) {
          const target = this.getRenderTarget();
          const result = original.apply(this, args);
          if (!this.domElement.matches('.world__canvas canvas')) return result;
          // Only count a perspective world draw into the full half-float
          // target followed by its own tone pass. Ignore mirror and UI draws.
          if (target && args[1]?.isPerspectiveCamera && target.depthTexture && target.texture.type === 1016
            && target.width === this.domElement.width && target.height === this.domElement.height) {
            pendingHdr = target.texture;
          } else if (!target) {
            window.__harborFirstSubmitMs ??= performance.now();
            const world = window.__worldPerf;
            if (!pendingHdr || args[0]?.children?.[0]?.material?.uniforms?.tDrawn?.value !== pendingHdr
              || !(world?.active + world?.dormant > 0)) return result;
            pendingHdr = undefined;
            const now = performance.now();
            window.__harborFirstWorldSubmitMs ??= now;
            window.__harborProgramCount = this.info.programs.length;
            if (window.__harborTracking && lastWorld !== undefined)
              window.__harborTransitions.push({ ms: now - lastWorld, end: now, region: world.sanctuaryId });
            lastWorld = now;
            const frames = window.__harborPerfSubmissions;
            const time = document.timeline.currentTime;
            if (frames.at(-1) !== time) {
              frames.push(time);
              if (frames.length > 2048) frames.shift();
            }
          }
          return result;
        };
      });
    });
    await page.goto(new URL('#/world', url).href, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__worldPerf?.active + window.__worldPerf?.dormant > 0
      && typeof window.__worldFrameCamera === 'function', null, { timeout: 240_000 });
    // The renderer holds drawing until the parallel shader warmup reports ready.
    await page.waitForFunction(() => window.__worldShaderWarmupDone === true, null, { timeout: 240_000 })
      .catch(() => console.log('Shader warmup flag not observed; continuing'));
    console.log(`Framing ${location} at ${profile.name}`);
    const interactive = await Promise.race([page.evaluate(async shot => {
      window.__harborTracking = true;
      window.__worldSetWeather(shot.weather, true);
      if (shot.sanctuary) {
        await window.__worldEnterSanctuary(shot.sanctuary, true);
        while (window.__worldPerf.sanctuaryId !== shot.sanctuary) await new Promise(requestAnimationFrame);
      }
      window.__worldPlacePlayer(shot.x, shot.z, shot.yaw, shot.tilt, shot.zoom);
      if (shot.eye) window.__worldFrameCamera(shot.eye, shot.target);
      let attempts = 0;
      do {
        await new Promise(requestAnimationFrame);
        if (++attempts > 120) throw new Error('World placement did not take effect');
      } while (Math.hypot(window.__worldPerf.x - shot.x, window.__worldPerf.z - shot.z) > 2
        || window.__worldPerf.weather !== shot.weather);
      await new Promise(requestAnimationFrame);
      window.__harborTracking = false;
      return performance.now();
    }, shot), delay(180_000, undefined, { ref: false }).then(() => {
      throw new Error(`Harbor placement exceeded 180 seconds at ${profile.name}`);
    })]);
    console.log(`Sampling frame times at ${profile.name}`);
    await page.waitForTimeout(5000);
    const frameData = await Promise.race([page.evaluate(async interactive => {
      const canvas = document.querySelector('.world__canvas canvas');
      const gl = canvas.getContext('webgl2');
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
      window.__harborPerfSubmissions.length = 0;
      const rafMs = [];
      let last = await new Promise(requestAnimationFrame);
      for (let index = 0; index < 120; index++) {
        const next = await new Promise(requestAnimationFrame);
        rafMs.push(next - last);
        last = next;
      }
      const textures = performance.getEntriesByType('resource')
        .filter(entry => /\.(png|webp|jpe?g|ktx2|rgba16f|r16f|rgba)(?:\?|$)/i.test(entry.name))
        .map(entry => ({ file: new URL(entry.name).pathname.split('/').pop(), bytes: entry.encodedBodySize,
          startMs: entry.startTime, endMs: entry.responseEnd }));
      const submitted = window.__harborPerfSubmissions;
      const frameMs = submitted.slice(1).map((time, index) => time - submitted[index]);
      return {
        renderer, buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], frameMs, rafMs, textures,
        firstCanvasSubmitMs: window.__harborFirstSubmitMs ?? null,
        firstWorldSubmitMs: window.__harborFirstWorldSubmitMs ?? null,
        placementFrames: window.__harborTransitions,
        programCount: window.__harborProgramCount ?? null,
        bytesRequestedBeforeInteractive: textures.reduce((sum, item) => sum + (item.startMs <= interactive ? item.bytes : 0), 0),
        bytesCompletedBeforeInteractive: textures.reduce((sum, item) => sum + (item.endMs <= interactive ? item.bytes : 0), 0),
        bytesThroughFrameSample: textures.reduce((sum, item) => sum + item.bytes, 0),
      };
    }, interactive), delay(120_000, undefined, { ref: false }).then(() => {
      throw new Error(`Frame sampling exceeded 120 seconds at ${profile.name}`);
    })]);
    assert.deepEqual(frameData.buffer, [profile.width, profile.height]);
    assert.ok(frameData.firstWorldSubmitMs > 0 && frameData.firstWorldSubmitMs <= interactive, 'Missing world HDR resolve');
    assert.ok(frameData.frameMs.length > 4, 'Too few frames were submitted to the default framebuffer');
    const sorted = [...frameData.frameMs].sort((a, b) => a - b);
    const percentile = p => sorted[Math.ceil(p * sorted.length) - 1];
    const memory = stopSampling?.();
    stopSampling = undefined;
    return { ...profile, quality: 'default', interactiveMs: interactive, ...frameData,
      p50Ms: percentile(0.5), p95Ms: percentile(0.95),
      fps: sorted.length * 1000 / sorted.reduce((sum, ms) => sum + ms, 0), memory, errors };
  } finally {
    stopSampling?.();
    await browser.close();
  }
}

const results = [];
await mkdir(dirname(reportFile), { recursive: true });
for (const profile of selectedProfiles) {
  const result = await measure(profile);
  results.push(result);
  await writeFile(reportFile, JSON.stringify({ url, shot, results }, null, 2));
  const { name, renderer, interactiveMs, fps, p50Ms, p95Ms, bytesThroughFrameSample, memory, errors } = result;
  console.log(JSON.stringify({ name, renderer, interactiveMs, fps, p50Ms, p95Ms, bytesThroughFrameSample,
    peakDedicatedBytes: memory?.peakDedicatedBytes, errors }));
  assert.deepEqual(errors, []);
  if (memory) assert.ok(memory.complete,
    `Incomplete dedicated memory for ${profile.name}: ${memory.samples.length} samples, longest gap ${memory.maxGapMs} ms`);
}
