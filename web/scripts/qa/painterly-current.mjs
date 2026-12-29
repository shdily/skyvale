// Current art direction, separate from the strict Small Magic port comparison.
// From web: node --single-threaded scripts/qa/painterly-current.mjs <v2.2.1 src> <report.json>
// Add --cpu-only to check the input contract without launching Chrome or needing a report path.
import {displayPigment} from './regression/display-pigment.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as T from 'three';
import { probe } from './painterly-probe.mjs';

const cpuOnly = process.argv.includes('--cpu-only');
const [ref, file] = process.argv.slice(2).filter(arg => arg !== '--cpu-only');
assert.ok(ref && (cpuOnly || file), 'Pass the Small Magic 2.2.1 src directory and a new report path, or --cpu-only');
const src = new URL('../../src/', import.meta.url);
const reference = pathToFileURL(resolve(ref, 'air.js'));
const three = import.meta.resolve('three');
const modules = new Map();
const report = { suite:'painterly-current-v1', three:T.REVISION, cpuOnly, errors:[] };
const read = url => readFileSync(new URL(url),'utf8');
const hash = s => createHash('sha256').update(s).digest('hex');

// The browser receives the exact imported JS graph, including one shared air
// singleton. No bundler, working tree checkout or external requests are needed.
registerHooks({
  resolve(id,ctx,next) {
    if (id === 'three') return {url:three,shortCircuit:true};
    if (id.startsWith('@/') || (ctx.parentURL?.startsWith(src.href) && id.startsWith('.'))) {
      const u = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
      if (existsSync(new URL(u.href+'.ts'))) u.pathname += '.ts';
      return {url:u.href,shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (url.startsWith(src.href) && url.endsWith('.ts')) {
      const source = stripTypeScriptTypes(read(url),{mode:'transform'});
      modules.set('/src/'+url.slice(src.href.length,-3),source);
      return {source,format:'module',shortCircuit:true};
    }
    if (url === reference.href || url === new URL('sigil.js',reference).href) {
      return {source:read(url),format:'module',shortCircuit:true};
    }
    return next(url,ctx);
  },
});

const inputs = ['uSunCol','uSkyCol','uHaze','uHazeSun','uAirK','uG1','uG2','uG3','uG4'];
const value = v => v.toArray?.() ?? v;
const readAir = u => inputs.map(k=>value(u[k].value));
const colours = (sun,a,sky,b,haze,rim,k=.0044) => [
  new T.Color(sun).multiplyScalar(a), new T.Color(sky).multiplyScalar(b),
  new T.Color(haze),new T.Color(rim),k,
  ...['#56b23a','#8cc63a','#cfd058','#2a8c46'].map(s=>new T.Color(s)),
].map(value);
const base = colours('#fff0d2',1.22,'#7c92ff',.72,'#8fbdf6','#e9e2d2');
const expected = {
  clear: colours('#ffdfb0',1.39,'#628dc8',.80,'#99d3fa','#fff1d8',.00336),
  rain: colours('#d7e5ff',.63,'#83c9da',.73,'#6fb7c8','#c6dfdd'),
  snow: colours('#ffeadd',1.04,'#99bcf9',.73,'#96cbf8','#f2dfe4'),
  sunset: base, storm: base,
};
const weather = Object.keys(expected);
const maxDelta = (x,y) => {
  assert.equal(x.length,y.length);
  return Math.max(...x.map((v,i)=>Math.abs(v-y[i])));
};
const board = [
  ...[0,.015,.18,.5,1,1.45,2,3.1,4.5,6].map(v=>[v,v,v]),
  [.03,.18,.60],[1.45,1.42,1.35],[3.1,2.95,2.8],[.04,2.5,3.3],[3.3,1.15,.02],[.92,.4,.08],
];
const regions = [
  [[0,0],[0,0,0]], [[200,0],[1,0,0]], [[430,0],[0,1,0]],
  [[-250,0],[0,1,0]], [[0,240],[0,0,1]], [[131,0],[.5,0,0]],
];
const exposure = .94;
const bloom = {clear:[1.32,.225], sunset:[1.13-.26*.24,.301+.047*.24], wet:[1.15,.325]};

// Independent CPU evaluation from Three's colour matrices. Use half-float input,
// per-pixel vignette, soft knee and the exact sRGB transfer including its toe.
function matrix(name) {
  const body = T.ShaderChunk.tonemapping_pars_fragment.split('const mat3 '+name+' = mat3(')[1].split(');')[0];
  const xs = [...body.matchAll(/vec3\(([^)]+)\)/g)].flatMap(m=>m[1].split(',').map(x=>Number(x.replaceAll(/\s/g,''))));
  assert.equal(xs.length,9);
  return new T.Matrix3().fromArray(xs);
}
const inset = matrix('AgXInsetMatrix').multiply(matrix('LINEAR_SRGB_TO_LINEAR_REC2020'));
const outset = matrix('AgXOutsetMatrix'), srgb = matrix('LINEAR_REC2020_TO_LINEAR_SRGB');
const half = x => T.DataUtils.fromHalfFloat(T.DataUtils.toHalfFloat(x));
const clamp = x => Math.max(0,Math.min(1,x));
function display(rgb,r2=0,light=null) {
  let c = rgb.map(half);
  if (light) {
    // All taps in the central plateau of each large patch have equal radiance and depth.
    const peak = Math.max(...c), bright = peak-light[0];
    const v = Math.max(bright,Math.min(.64,Math.max(0,bright+.32))**2/1.28);
    c = c.map(x=>x+light[1]*half(x*v/Math.max(.0001,peak)/(1+.12*v)));
  }
  const p = new T.Vector3(...c).multiplyScalar(exposure*(1.28-.36*r2*r2)).applyMatrix3(inset);
  for (const k of ['x','y','z']) {
    const x = clamp((Math.log2(Math.max(p[k],1e-10))+12.47393)/16.499999);
    p[k]=15.5*x**6-40.14*x**5+31.96*x**4-6.868*x**3+.4298*x*x+.1191*x-.00232;
  }
  p.applyMatrix3(outset);
  p.fromArray(p.toArray().map(x=>Math.max(0,x)**2.2)).applyMatrix3(srgb).clampScalar(0,1);
  const linear=displayPigment(p.toArray());
  return new T.Color(...linear).convertLinearToSRGB().toArray().map(x=>Math.round(x*255));
}

async function contracts() {
  const {createAir,GROUND} = await import(reference.href);
  const {computeLook} = await import('@/world/render/look');
  const {createPainterlyAir,MEADOW} = await import('@/world/render/painterly/air');
  const {painterlyPalette} = await import('@/world/render/painterly/palette');
  await import('@/world/render/painterly/sky');
  await import('@/world/render/painterly/tone');
  for (const [path,source] of modules) {
    for (const [,specifier] of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)) {
      if (specifier==='three') continue;
      const target=new URL(specifier.replace(/^@\//,'/src/'),'http://fixture.local'+path);
      assert.ok(modules.has(target.pathname),'unmounted browser dependency '+path+' → '+specifier);
    }
  }
  report.modules=modules.size;
  const mit = readAir(createAir().uniforms);
  const pal = painterlyPalette();
  const actual = ['sun','sky','haze','hazeSun','airK','g1','g2','g3','g4'].map(k=>value(pal[k]));
  assert.deepEqual(actual,mit,'base palette vs Small Magic 2.2.1');
  assert.deepEqual(actual,base,'base palette vs fixed colour specification');
  report.base = {source:hash(read(reference)),keys:inputs,values:actual};
  const air = createPainterlyAir(computeLook('light','start','clear'));
  const u = air.uniforms;
  report.weather = {};
  for (const [i,w] of weather.entries()) {
    const look = computeLook('light','start',w);
    air.applyLook(look);
    const runtime = readAir(u);
    const changes = inputs.filter((k,j)=>JSON.stringify(runtime[j])!==JSON.stringify(mit[j]));
    report.weather[w] = {runtime,changesFromOriginal:changes,mist:value(u.uValleyMist.value)};
    assert.ok(maxDelta(runtime.flat(),expected[w].flat()) < 1e-12,w+' palette');
    assert.deepEqual(changes,inputs.slice(0,[5,4,4,0,0][i]),w+' original deltas');
    assert.deepEqual([u.uClearDay.value,u.uDusk.value,u.uSquall.value,u.uFrost.value,u.uNight.value],
      [[1,0,0,0,0],[0,0,0,0,0],[0,0,0,.94,0],[0,1,0,0,.24],[0,0,1,0,.14]][i],w+' condition');
    assert.ok(Math.abs(u.uValleyMist.value.x-[.103613605,.19,.15,.13,.35][i])<1e-8,w+' mist');
  }
  air.setInterior(new T.DirectionalLight(0xffffff,Math.PI));
  assert.equal(u.uHighland.value,0);
  assert.deepEqual(readAir(u),base);
  air.applyLook(computeLook('light','start','clear'));
  assert.deepEqual(readAir(u),base,'outdoor update while inside');
  air.setInterior(null);
  assert.deepEqual(readAir(u),report.weather.clear.runtime,'restore true outside look');
  report.meadow = {hash:hash(MEADOW),originalMatch:GROUND.includes(MEADOW.trim())};
  // This digest is the regional field in 55cd960, independent of the original MIT meadow.
  assert.equal(report.meadow.hash,'79d2f584890faeb665ec771cf27f291630cf661f821f90cb8cb797647dbaa1d0');
  const film = board.map(rgb=>display(rgb));
  const ramp = film.slice(0,10).map(v=>v[1]);
  assert.ok(ramp.every((x,i)=>!i || x>ramp[i-1]),'compressed highlight detail');
  assert.ok(film[10][2]-film[10][0]>130 && film[12][1]-film[11][1]>=15 && film[12][0]<250);
  assert.ok(film[13][2]-film[13][0]>45 && film[14][0]-film[14][2]>90);
  report.cpu = {exposure,board,film};
}

function checkGPU(g) {
  assert.equal(g.glError,0,'WebGL error');
  assert.equal(g.contextLost,false);
  assert.equal(g.hdr,true,'MSAA-capable half-float + sampled depth');
  assert.equal(g.samples,g.supported,'full desktop MSAA capability');
  assert.deepEqual(g.rayPasses,['Solar transmission','Sun scatter']);
  assert.deepEqual(g.bloomPasses,['Bloom 1/2','Bloom 1/4','Bloom 1/8','Bloom 1/4','Bloom 1/2']);
  for (const [i,row] of g.regions.entries()) {
    assert.ok(maxDelta(row.weights,regions[i][1].map(v=>255*v))<=1,'meadow '+i+' region');
    assert.ok(row.tip[1]>row.root[1] && row.tip[0]>row.root[0],'meadow '+i+' contrast');
  }
  for (const [key,frame] of Object.entries(g.patches)) {
    if (key!=='plain') assert.ok(maxDelta(frame.bloom,bloom[key])<1e-8,key+' knee and intensity');
    frame.expected = board.map((rgb,i)=>display(rgb,g.radius[i],bloom[key]));
    frame.maxDelta = Math.max(...frame.rgb.map((rgb,i)=>maxDelta(rgb,frame.expected[i])));
    assert.ok(frame.maxDelta<=1,key+' display vs CPU RGB8, max delta '+frame.maxDelta);
  }
  const {open,partial,blocked,back,near,far} = g.transmission;
  assert.ok(open[0]>partial[0]+10 && partial[0]>blocked[0]+5,'1 − cloud alpha must gate both sun and path');
  assert.ok(maxDelta(blocked,back)<=1,'total solar cover');
  assert.ok(near[0]<far[0]-8,'depth attenuation before the first surface');
  assert.ok(g.halo.open>3 && g.halo.covered<=1,'Kawase spread and rejection across the depth edge');
  const {clear,sunset,storm,flash} = g.sky;
  assert.ok(clear.mean[2]>clear.mean[0]+8,'clear blue separation');
  assert.ok(clear.alpha.min<32 && clear.alpha.max>140 && clear.alpha.partial>.005,'dome transmission range');
  assert.ok(sunset.mean[0]-sunset.mean[2]>clear.mean[0]-clear.mean[2]+8,'warmer sunset');
  assert.ok(storm.p50<clear.p50 && flash.mean[2]>storm.mean[2]+1,'storm dimming and flash illumination');
  assert.deepEqual(flash.alpha,storm.alpha,'flash must preserve cloud occlusion');
  for (const [name,row] of Object.entries(g.sky)) {
    assert.ok(row.p95>row.p05 && row.white<.1 && row.black<.1,name+' visible range');
  }
}

async function webGL() {
  const {chromium} = await import('playwright');
  modules.set('/three.module.js',read(three));
  if (read(three).includes('./three.core.js')) modules.set('/three.core.js',read(new URL('three.core.js',three)));
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1920,height:1080}});
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error') report.errors.push(m.text().slice(0,1500));});
    await page.route('**/*',route=>{
      const url = new URL(route.request().url());
      if (url.origin!=='http://fixture.local') return route.abort();
      if (url.pathname==='/') return route.fulfill({contentType:'text/html',
        body:'<link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/three.module.js","@/":"/src/"}}</script>'});
      if (modules.has(url.pathname)) return route.fulfill({contentType:'text/javascript',body:modules.get(url.pathname)});
      report.errors.push('Missing '+url.pathname);
      return route.abort();
    });
    await page.goto('http://fixture.local/');
    report.gpu = await page.evaluate(probe,{board,regions,weather,exposure});
    assert.deepEqual(report.errors,[]);
    checkGPU(report.gpu);
  } finally { await browser.close(); }
}

try {
  await contracts();
  if (!cpuOnly) await webGL();
  report.result = cpuOnly ? 'CPU_PASS_WEBGL_UNTESTED' : 'PASS';
  console.log(report.result, {weather:weather.length, film:report.cpu.film, meadow:report.meadow,
    maxDelta:report.gpu && Object.values(report.gpu.patches).map(p=>p.maxDelta), halo:report.gpu?.halo});
} catch (e) {
  report.result = 'FAIL';
  report.errors.push(e.stack);
  throw e;
} finally {
  if (file) writeFileSync(file,JSON.stringify(report,null,2)+'\n');
}
