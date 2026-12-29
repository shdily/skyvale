// CPU only. Run node --single-threaded --v8-pool-size=1 scripts/qa/dune-light.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) return next(id, context);
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { url: url.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href) || !/\.(ts|json)$/.test(url)) return next(url, context);
    const text = readFileSync(new URL(url), 'utf8');
    const source = url.endsWith('.json') ? 'export default ' + text : stripTypeScriptTypes(text, { mode: 'transform' });
    return { format: 'module', shortCircuit: true, source };
  },
});
const { sampleContinentHeight: height, WATER_LEVEL } = await import('@/world/render/macroTerrain');
const { paintedGround } = await import('@/world/render/painterly/ground');
const { painterlyAir } = await import('@/world/render/painterly/air');
const { duneCover, DUNE_PAINT } = await import('@/world/render/painterly/dunes');
const { computeLook } = await import('@/world/render/look');
const texture = new THREE.DataTexture(), material = paintedGround(texture, 0, 1, 1, WATER_LEVEL);
const shader = { ...THREE.ShaderLib.lambert, uniforms: {} };
material.onBeforeCompile(shader, {});
assert.ok(shader.fragmentShader.includes(DUNE_PAINT));
assert.match(shader.fragmentShader, /sun \*= mix\(1\.,sand\.a,mantle\*\(1\.-coverage\)\)/);
assert.doesNotMatch(DUNE_PAINT, /texture\w*\(|fwidth\(|dFd[xy]\(|sunReach\(|uNow|\bdiscard\b/);
assert.equal(DUNE_PAINT.match(/aNoise\(/g).length, 2);
assert.equal(shader.fragmentShader.match(/float reach = sunReach\(\);/g).length, 1);

// Evaluate the production scalar GLSL directly. The surrounding vector
// operations below use doubles and the real world height field.
const { clamp, lerp } = THREE.MathUtils;
const smoothstep = (a,b,x) => THREE.MathUtils.smoothstep(x,a,b);
function scalar(name) {
  const [,args,body] = DUNE_PAINT.match(new RegExp('float ' + name + '\\(([^)]*)\\)\\s*\\{([^}]*)\\}'));
  return new Function('smoothstep', 'clamp', 'return (' + args.replaceAll('float ', '') + ') => {' +
    body.replaceAll('float ', 'const ') + '}')(smoothstep, clamp);
}
const filter = scalar('duneFilter'), sun = scalar('duneSun');
let maxFilterStep = 0;
for (let i = 0; i < 4096; i++) {
  const a = i / 1024, change = filter(a) - filter(a + 1/1024);
  assert.ok(change >= 0 && change < .001);
  if (a >= Math.PI) assert.equal(filter(a), 0);
  if (a >= Math.PI/2) assert.equal(filter(2*a), 0);
  maxFilterStep = Math.max(change, maxFilterStep);
}
assert.equal(filter(.4), 1);
assert.equal(filter(2.42), 0);
const { uSun, uClearDay, uDusk, uValleyMist } = shader.uniforms;
const air = painterlyAir();
function weather(preset, moonlight = 0) {
  air.applyLook({ ...computeLook('light', 'deep', preset), moonlight });
  return Math.min(1, uClearDay.value + uDusk.value * (1-uValleyMist.value.y));
}
for (const preset of ['rain','storm','snow']) assert.equal(weather(preset), 0);
assert.equal(weather('clear', 1), 0);
assert.equal(weather('clear'), 1);
assert.equal(weather('sunset'), 1);
const west = uSun.value.clone();
assert.ok(west.y > 0 && west.y < .3);
const fract = x => x - Math.floor(x);
const hash = (x,y) => fract(Math.sin(127.1*x+311.7*y)*43758.5453);
function noise(x,y) {
  const u = Math.floor(x), v = Math.floor(y), f = smoothstep(0,1,x-u);
  return lerp(lerp(hash(u,v),hash(u+1,v),f),lerp(hash(u,v+1),hash(u+1,v+1),f),smoothstep(0,1,y-v));
}
const stats = { samples:0, uniformBefore:0, uniformAfter:0, brighterEast:0, brighterWest:0 };
let low = 1, high = 1;
for (let z = 44; z < 196; z++) for (let x = 337; x < 453; x++) {
  const h = height(x,z);
  if (duneCover(x,z,h) < .9) continue;
  const n = new THREE.Vector3(height(x-.5,z)-height(x+.5,z),1,height(x,z-.5)-height(x,z+.5)).normalize();
  const u = .832*(x-395)+.555*(z-120), v = .832*(z-120)-.555*(x-395);
  const a = v*.143+h*.6, b = v*.277+u*.092;
  const w = noise(u*.063,v*.109);
  const cross = u+1.45*(Math.sin(a)+.53*Math.sin(b))+.54*h;
  const p = 1+.0707*Math.cos(b), q = .2074*Math.cos(a)+.2129*Math.cos(b);
  const grade = (.54+.87*Math.cos(a))/Math.max(.5,n.y);
  const gx = .832*p-.555*q-n.x*grade, gz = .555*p+.832*q-n.z*grade;
  const phase = .53*cross+1.37*w, lines = cross*12.8+.86*Math.sin(v*1.12+w)+6*w;
  const slope = (.28+.05*Math.sin(phase))*Math.cos(phase)+.11*Math.cos(lines)*(.42+.58*w);
  const alignment = (.832*gx+.555*gz)/Math.SQRT2;
  const normal = .832*n.x+.555*n.z;
  const before = sign => smoothstep(-.05,.5,(n.y + sign*normal)/Math.SQRT2);
  const after = sign => before(sign)*sun(sign*alignment,slope,Math.SQRT1_2,1);
  stats.samples++;
  if (Math.abs(before(1)-before(-1)) < .01) stats.uniformBefore++;
  if (Math.abs(after(1)-after(-1)) < .01) stats.uniformAfter++;
  const atDusk = west.x*gx + west.z*gz;
  const sunset = sun(atDusk,slope,west.y,1), sunrise = sun(-atDusk,slope,west.y,1);
  assert.equal(sun(atDusk,slope,west.y,0), 1);
  assert.equal(sun(0,slope,1,1), 1);
  if (sunrise - sunset > .1) stats.brighterEast++;
  if (sunset - sunrise > .1) stats.brighterWest++;
  low = Math.min(low, sunrise, sunset);
  high = Math.max(high, sunrise, sunset);
}
assert.ok(stats.samples > 8000 && stats.uniformBefore > stats.samples*.8);
assert.ok(stats.uniformAfter < stats.samples*.1);
assert.ok(Math.min(stats.brighterEast,stats.brighterWest) > stats.samples*.3);
assert.ok(low > .42 && high < 1.4);
console.log('Dune direct light PASS', { ...stats, low, high, maxFilterStep });
material.dispose();
texture.dispose();
