// Node CPU-only test. Pass the current game DIST, never the legacy packet fixture.
// Exercise the unmodified game terrain, its own atlas decoder, and actual Three
// materials without a canvas renderer, a browser, network access, or a rebuild.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {registerHooks, stripTypeScriptTypes} from 'node:module';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const [dist,report] = process.argv.slice(2);
assert.ok(dist && report && process.argv.length===4,
  'Usage from web: node --single-threaded --v8-pool-size=1 scripts/qa/harbor-wave-current.mjs DIST REPORT.json');
const target = resolve(report);
const relativeReport = relative(resolve(dist),target);
assert.ok(isAbsolute(relativeReport) || relativeReport.startsWith('..'+sep),'Write the report outside DIST');
const web = pathToFileURL(resolve('.')+sep);
assert.ok(existsSync(new URL('src/world/render/macroTerrain.ts',web)), 'Run from the web package directory');
const src = new URL('src/',web), shared = new URL('../shared/',web);
const assets = resolve(dist,'assets'), names = readdirSync(assets);
const atlasNames = names.filter(name=>/^continent-height-[\w-]+\.bin$/.test(name));
assert.equal(atlasNames.length,1,'Supply a current build containing exactly one terrain packet');
const retired = /^harbor-(?:wave-(?:packets|slopes|heights)|crest-faces|capillary-tail)/;
assert.deepEqual(names.filter(name=>retired.test(name)),[],'A retired wave asset entered the game build');
const required = new Set(['continent-water','storm-surf','storm-sea-mist','storm-breaking-spray',
  'uSeaTravel','uHarborReflection','uCreekDepth','uBankRelief','oceanWave(','oceanBand(',atlasNames[0]]);
const bundled = {};
for (const file of names.filter(name=>name.endsWith('.js') && !name.includes('.mesh-'))) {
  const js = readFileSync(join(assets,file),'utf8');
  assert.doesNotMatch(js,/harbor-(?:wave-(?:packets|slopes|heights)|crest-faces|capillary-tail)|uHarborWaveSlopes|uHarborGlintHeight/);
  for (const term of required) if (js.includes(term)) {
    (bundled[file] ??= []).push(term);
    required.delete(term);
  }
}
assert.deepEqual([...required],[],'Game bundle does not contain the tested water path');
const packetPath = join(assets,atlasNames[0]);
const packetUrl = pathToFileURL(packetPath).href;
const packet = readFileSync(packetPath);
const hash = data => createHash('sha256').update(data).digest('hex');
const close = (a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<=tol,String(a)+' vs '+b);
const requests = [], imports = new Set();
globalThis.fetch = async url => {
  requests.push(String(url));
  assert.equal(String(url),packetUrl,'Unexpected fetch in terrain, water, weather, or surf');
  return new Response(packet,{status:200,headers:{'content-type':'application/octet-stream'}});
};
registerHooks({
  resolve(id,context,next) {
    const local = context.parentURL?.startsWith(src.href) || context.parentURL?.startsWith(shared.href);
    if (!id.startsWith('@/') && !(id.startsWith('.') && local)) return next(id,context);
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,context.parentURL);
    if (!/\.(ts|json|js)$/.test(url.pathname)) {
      url.pathname += '.ts';
      if (!existsSync(url)) url.pathname = url.pathname.slice(0,-3)+'/index.ts';
    }
    return {url:url.href,shortCircuit:true};
  },
  load(href,context,next) {
    if (!href.startsWith(src.href) && !href.startsWith(shared.href)) return next(href,context);
    const url = new URL(href);
    imports.add(basename(url.pathname));
    const text = readFileSync(url,'utf8');
    const source = url.pathname.endsWith('.json') ? 'export default '+text : stripTypeScriptTypes(
      text.replaceAll('import.meta.env.BASE_URL','"./"').replaceAll('import.meta.env.DEV','false')
        .replaceAll('import.meta.env.PROD','true'), {mode:'transform'});
    return {format:'module',shortCircuit:true,source};
  },
});
// Only non-water UI and device selectors inspect these globals. No texture
// data or request is stubbed, and attempts to fetch other URLs fail this test.
globalThis.window = new EventTarget();
function device(compact,review=false) {
  window.screen = globalThis.screen = compact ? {width:932,height:430} : {width:1920,height:1080};
  if (review) window.screen = globalThis.screen = {width:7680,height:4320};
  window.matchMedia = globalThis.matchMedia = query=>({matches:compact && query==='(pointer: coarse)'});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{
    userAgent:compact?'Android':'Desktop',maxTouchPoints:compact?5:0,deviceMemory:compact?2:8,hardwareConcurrency:4,
  }});
}
device(false);
const THREE = await import(new URL('node_modules/three/build/three.module.js',web));
const load = name=>import(new URL('world/render/'+name+'.ts',src));
const {MacroContinentTerrain,WATER_LEVEL} = await load('macroTerrain');
for (const name of ['stormSea.ts','stormSurf.ts','waterSurface.ts','water.ts','riverbed.ts']) {
  assert.ok(imports.has(name),'Missing live module '+name);
}
for (const name of ['ReflectiveWater.ts','harborWaveSpectrum.ts','harborWaveGlints.ts']) {
  assert.ok(!imports.has(name),'Retired path unexpectedly active '+name);
}
const atlas = await load('terrainAtlas');
const {TERRAIN_CX,TERRAIN_W,TERRAIN_D} = atlas;
const {unpackTerrain} = await load('terrainPacket');
const {setWorldWind,worldUniforms} = await load('painterly/worldUniforms');
const {computeLook} = await load('look');
const {OCEAN_VERTEX,SWELL_BANDS,MAX_SWELL,bayDepth} = await load('stormSea');
const {WATER_SURFACE_GLSL,WATER_SWELL_GLSL} = await load('waterSurface');
const {PAINTED_WATER} = await load('painterly/water');
const {resetPainterlyScene} = await load('painterly/globalAir');
const look = weather=>computeLook('light','start',weather);
const uWorld = worldUniforms();

// Reject a corrupt or partial payload before it could silently trigger the
// fallback. The successful path must share the real unpacked atlas bytes.
const bad = Uint8Array.from(packet);
bad[Math.floor(bad.length/2)] ^= 1;
assert.equal(unpackTerrain(bad.buffer,atlas.GROVE_BYTES),undefined);
assert.equal(unpackTerrain(bad.buffer.slice(0,8),atlas.GROVE_BYTES),undefined);
atlas.primeTerrainAtlas(packetUrl);
atlas.primeTerrainAtlas(packetUrl);
await atlas.settleTerrainAtlas();
const pigments = atlas.terrainPigments();
assert.equal(pigments?.length,512*512*4,'The actual packet was not consumed');
assert.deepEqual(requests,[packetUrl]);
const metadata = {file:atlasNames[0],bytes:packet.length,sha256:hash(packet),pigmentsSha256:hash(pigments)};

// Recover actual GLSL call arguments, including the rounded angular velocity.
// Compare the analytic slope in the shader to independent finite differences.
const bands = [...OCEAN_VERTEX.matchAll(
  /oceanBand\(p, vec2\(([\d.-]+),([\d.-]+)\), ([\d.]+), ([\d.]+), ([\d.]+) - ([\d.]+) \* uTime, wave\);/g
)].map(m=>m.slice(1).map(Number));
assert.equal(bands.length,3);
assert.deepEqual(bands.map(b=>b.slice(0,5)),SWELL_BANDS);
assert.match(OCEAN_VERTEX,/wave\.yz -= amplitude \* sin\(phase\) \* \(1\.\+4\.\*sharp\*c\) \* k;/);
assert.match(OCEAN_VERTEX,/wave\.x \+= amplitude \* \(c \+ sharp\*\(2\.\*c\*c-1\.\)\);/);
assert.equal((WATER_SURFACE_GLSL.match(/waterWave\(p\s*[+-]/g)??[]).length,6);
for (const [kx,kz,,,,omega] of bands) close(omega,.36*Math.sqrt(9.81*Math.hypot(kx,kz)),5.01e-7);
function height(x,z,t) {
  let h = 0;
  for (const [kx,kz,a,s,q,omega] of bands) {
    const p = x*kx+z*kz+q-omega*t;
    h += a*(Math.cos(p)+s*Math.cos(2*p));
  }
  return h;
}
let worstSlope = 0, hMin = Infinity, hMax = -Infinity;
for (let i=0; i<1200; ++i) {
  const x=-272+(i*17)%96, z=-100+(i*11)%143, t=i*.11, step=1e-4;
  let dx=0,dz=0;
  for (const [kx,kz,a,s,q,omega] of bands) {
    const p=x*kx+z*kz+q-omega*t, slope=-a*Math.sin(p)*(1+4*s*Math.cos(p));
    dx+=slope*kx;
    dz+=slope*kz;
  }
  const fdx=(height(x+step,z,t)-height(x-step,z,t))/(2*step);
  const fdz=(height(x,z+step,t)-height(x,z-step,t))/(2*step);
  worstSlope=Math.max(worstSlope,Math.abs(fdx-dx),Math.abs(fdz-dz));
  const h=height(x,z,t);
  hMin=Math.min(hMin,h);
  hMax=Math.max(hMax,h);
}
assert.ok(worstSlope<1e-7 && hMin < -1 && hMax > 1 && hMax < MAX_SWELL);

function verifyAtlasMap(map) {
  assert.ok(map.isDataTexture && map.image.data.buffer===pigments.buffer);
  assert.equal(map.image.data.byteOffset,pigments.byteOffset);
  assert.deepEqual([map.image.width,map.image.height],[512,512]);
  assert.equal(map.minFilter,THREE.LinearFilter);
  assert.equal(map.magFilter,THREE.LinearFilter);
  const depth = bayDepth(map,-10,175);
  // Interior texels and off-centre bilinear samples from the shipped atlas.
  for (let i=0; i<99; ++i) {
    const a=96+i%37,b=213+i%63,s=(i%4)/4,t=(i%5)/5;
    const x=TERRAIN_CX+((a+.5+s)/512-.5)*TERRAIN_W;
    const z=((b+.5+t)/512-.5)*TERRAIN_D;
    let bed = 0;
    for (let q=0;q<4;q++) {
      const offset=4*(a+(q&1)+512*(b+(q>>1)));
      const value=(pigments[offset]<<8)|pigments[offset+1];
      bed+=(value*185/65535-10)*(q&1?s:1-s)*(q>1?t:1-t);
    }
    close(depth(x,z),WATER_LEVEL-bed);
  }
}

function examineDraw(geo) {
  const pos=geo.getAttribute('position'), idx=geo.index.array;
  const {start,count}=geo.drawRange, end=Math.min(idx.length,start+count);
  assert.ok(start>=0 && end>start && (end-start)%3===0);
  let area=0;
  for (let i=start; i<end; i+=3) {
    const a=idx[i], b=idx[i+1], c=idx[i+2];
    assert.ok(a<pos.count && b<pos.count && c<pos.count);
    const ax=pos.getX(a),az=pos.getZ(a);
    const twice=(pos.getZ(b)-az)*(pos.getX(c)-ax)-(pos.getX(b)-ax)*(pos.getZ(c)-az);
    assert.ok(twice>0,'Degenerate or reversed water face at '+i);
    area+=twice*.5;
  }
  close(area,TERRAIN_W*TERRAIN_D,.02);
  return (end-start)/3;
}

function mapAudit(map,width,height,srgb=false) {
  assert.ok(map?.isDataTexture && map.version>0);
  assert.deepEqual([map.image.width,map.image.height],[width,height]);
  assert.equal(map.colorSpace,srgb?THREE.SRGBColorSpace:THREE.NoColorSpace);
  const data=map.image.data;
  assert.ok(data instanceof Uint8Array && data.some(x=>x!==data[0]));
  if (width===256 && height===256) {
    assert.ok(map.generateMipmaps && map.anisotropy===8);
    assert.equal(map.wrapS,THREE.RepeatWrapping);
    assert.equal(map.wrapT,THREE.RepeatWrapping);
    assert.equal(map.minFilter,THREE.LinearMipmapLinearFilter);
    assert.equal(data.length,4*256*256);
  } else {
    assert.equal(map.format,THREE.RedFormat);
    assert.equal(map.minFilter,THREE.LinearFilter);
    assert.equal(data.length,width*height);
  }
  return {width,height,bytes:data.byteLength,sha256:hash(data)};
}

function runScene(compact,software,review=false) {
  device(compact,review);
  resetPainterlyScene();
  const scene=new MacroContinentTerrain(look('clear'),false,compact,software);
  const water=scene.group.getObjectByName('continent-water');
  assert.ok(water?.isMesh && water.material.isShaderMaterial);
  const mat=water.material, geo=water.geometry, u=mat.uniforms;
  const surf=water.getObjectByName('storm-surf');
  const mist=water.getObjectByName('storm-sea-mist'), spray=water.getObjectByName('storm-breaking-spray');
  assert.equal(spray.material.uniforms,u);
  assert.equal(mist.material.uniforms,u);
  assert.ok(mist.geometry.instanceCount>=4 && spray.geometry.instanceCount>0);
  const anchors=spray.geometry.getAttribute('aAnchor');
  assert.equal(anchors.count,spray.geometry.instanceCount);
  assert.equal(anchors.count%7,0);
  for (let i=0;i<anchors.count;++i) {
    close(Math.hypot(anchors.getZ(i),anchors.getW(i)),1,2e-7);
    assert.ok(anchors.getX(i)<=-157 || Math.abs(anchors.getY(i)-10)>=6,'Spray on sheltered deck');
  }
  assert.ok(mat.vertexShader.includes(OCEAN_VERTEX) && spray.material.vertexShader.includes(OCEAN_VERTEX));
  assert.ok(mat.vertexShader.includes(WATER_SWELL_GLSL));
  assert.ok(mat.fragmentShader.includes(PAINTED_WATER) && mat.fragmentShader.includes(WATER_SURFACE_GLSL));
  assert.equal(mat.vertexShader.includes('vOcean = oceanWave(wp.xz)'),!software);
  assert.equal(mat.fragmentShader.includes('#define REVIEW_WASH'),review);
  assert.equal(mat.fragmentShader.includes('waterSlope(p, uTime, 0.92)'),!software);
  assert.match(mat.fragmentShader,/reflection \*= 1\.-white;/);
  assert.match(mat.fragmentShader,/airWithReflection\(surface,vWorldPos,reflection\)/);
  assert.match(mat.fragmentShader,/col = air\(col,vWorldPos\)/);
  assert.doesNotMatch(mat.vertexShader+mat.fragmentShader,/uHarborWave|uHarborGlint|sampler2DArray/);
  for (const key of ['uWind','uSquall','uStormArc','uCloudDrift','uWetnessAmount']) assert.equal(u[key],uWorld[key]);
  verifyAtlasMap(u.uDataTex.value);
  const creek=u.uCreekDepth.value;
  const maps={creek:mapAudit(creek,creek.image.width,216)};
  const expectedWidth=compact||software?384:review?1280:896;
  assert.ok(u.uHarborReflection.value.isRenderTargetTexture);
  assert.deepEqual([u.uHarborReflection.value.image.width,u.uHarborReflection.value.image.height],
    [expectedWidth,Math.round(expectedWidth*9/16)]);
  const tracked=[creek,geo,mat,spray.geometry,spray.material,mist.geometry,mist.material];
  assert.equal(u.uBankReady.value,Number(!compact&&!software));
  if (!compact&&!software) {
    maps.gravel=mapAudit(u.uBankBed.value,256,256,true);
    maps.relief=mapAudit(u.uBankRelief.value,256,256);
    assert.notEqual(maps.gravel.sha256,maps.relief.sha256);
    tracked.push(u.uBankBed.value,u.uBankRelief.value);
  } else {
    assert.equal(u.uBankBed.value,undefined);
    assert.equal(u.uBankRelief.value,undefined);
  }
  scene.update(0);
  assert.equal(surf.visible,false);
  const calm=examineDraw(geo), originalIndex=geo.index, originalPosition=geo.getAttribute('position');
  setWorldWind(3,4,1.8,.7);
  scene.applyLook(look('storm'));
  scene.update(.125);
  const storm=examineDraw(geo);
  assert.equal(surf.visible,true);
  assert.equal(u.uSquall.value,1);
  close(u.uTime.value,.125);
  const travel=u.uSeaTravel.value;
  close(travel.x,.6*2.7*1.8*.125);
  close(travel.y,.8*2.7*1.8*.125);
  let deep=0,shallow=0;
  if (!software) {
    assert.ok(storm>calm);
    const shoal=geo.getAttribute('aShoal');
    assert.equal(shoal.count,originalPosition.count);
    for (const value of shoal.array) {
      assert.ok(value>=0 && value<=1);
      if (value===1) ++deep;
      else if (value>0) ++shallow;
    }
    assert.ok(deep>0 && shallow>0);
  } else assert.equal(storm,calm);
  const paused=travel.clone();
  scene.setReduceMotion(true);
  setWorldWind(-1,0,.5,.2);
  scene.update(90);
  close(travel.distanceTo(paused),0);
  close(u.uTime.value,.125);
  scene.setReduceMotion(false);
  scene.update(.125);
  close(travel.x,paused.x-2.7*.5*.125);
  close(travel.y,paused.y);
  close(u.uTime.value,.25);
  for (const weather of ['snow','rain','sunset','storm','clear']) {
    scene.applyLook(look(weather));
    scene.update(0);
    assert.equal(surf.visible,weather==='storm');
    assert.equal(geo.index,originalIndex);
    assert.equal(geo.getAttribute('position'),originalPosition);
    assert.equal(Math.min(geo.drawRange.count,geo.index.count)/3,weather==='storm'?storm:calm);
  }
  const released=new Map(tracked.map(object=>[object,0]));
  for (const object of tracked) object.addEventListener('dispose',()=>released.set(object,released.get(object)+1));
  scene.dispose();
  for (const [object,count] of released) assert.equal(count,1,'Dispose '+object.type+' '+object.name);
  assert.deepEqual(requests,[packetUrl]);
  return {compact,software,review,calm,storm,deep,shallow,mist:mist.geometry.instanceCount,
    spray:anchors.count,reflectionWidth:expectedWidth,maps,released:released.size};
}

const scenes=[runScene(false,false),runScene(true,false),runScene(false,true),runScene(false,false,true)];
assert.equal(scenes[0].storm,scenes[1].storm);
assert.equal(scenes[0].calm,scenes[1].calm);
assert.equal(scenes[0].maps.creek.sha256,scenes[2].maps.creek.sha256);
assert.deepEqual(scenes[0].maps,scenes[3].maps);
assert.equal(scenes[0].storm,scenes[3].storm);
assert.deepEqual(requests,[packetUrl]);
resetPainterlyScene();
const result = {dist:basename(dist),bundled,atlas:metadata,requests:requests.length,extraWaveRequests:0,
  bands:bands.length,samples:1200,worstSlope,hMin,hMax,scenes};
mkdirSync(dirname(target),{recursive:true});
writeFileSync(target,JSON.stringify(result,null,2)+'\n','utf8');
console.log(JSON.stringify({dist:result.dist,scenes:scenes.length,requests:result.requests,
  extraWaveRequests:result.extraWaveRequests,worstSlope,report:target}));
