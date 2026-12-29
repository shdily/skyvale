// Node 24. node --single-threaded scripts/qa/meadow-frost.mjs [current-web-root]
// Sample the actual seed lottery on small, atlas-aligned terrain crops.
// The optional root supplies dependencies while testing a staged flowers.ts.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';

const web = process.argv[2] ? pathToFileURL(resolve(process.argv[2])+'/') : new URL('../../',import.meta.url);
const src = new URL('src/',web), render = new URL('world/render/',src);
const local = new URL('../../src/world/render/painterly/flowers.ts',import.meta.url);
const N = 16;
const hooks = registerHooks({
  resolve(spec,ctx,next) {
    if (spec.startsWith('@/')) spec = new URL(spec.slice(2),src).href;
    if (/^(\.{1,2}\/|file:)/.test(spec)) {
      const path = new URL(spec,ctx.parentURL);
      for (const suffix of ['.ts','/index.ts']) {
        const url = path.href+suffix;
        if (existsSync(new URL(url))) return {url,shortCircuit:true};
      }
    }
    return next(spec,ctx);
  },
  load(url,ctx,next) {
    if (!url.endsWith('.ts')) return next(url,ctx);
    let code = readFileSync(url.endsWith('/painterly/flowers.ts') ? local : new URL(url),'utf8');
    if (url.endsWith('/macroTerrain.ts')) code += '\nexport {visualContinentHeight};';
    if (url.endsWith('/meadowField.ts')) code = code.replaceAll(/const N\s*=\s*MEADOW_GRID;/g,'const N='+N+';');
    return {format:'module',source:stripTypeScriptTypes(code,{mode:'transform'}),shortCircuit:true};
  },
});
const load = name=>import(new URL(name+'.ts',render));
const { flowerSeeds, FLOWER } = await load('painterly/flowers');
const { growMeadow, clearPaths } = await load('painterly/meadowField');
const { continentAxes, visualContinentHeight, WATER_LEVEL } = await load('macroTerrain');
const { gridSampler } = await load('terrainSampler');
const { terrainGrid } = await load('terrainGrid');
const { withHarborFloor } = await load('harborFloor');
const { TERRAIN_CX, TERRAIN_W, MEADOW_GRID } = await load('terrainAtlas');
const { HERO_PAVING } = await load('heroSites');
const { WORLD_ISLANDS } = await import('@/world/graph/worldContent');
hooks.deregister();

const code = readFileSync(local,'utf8');
const selection = FLOWER.slice(FLOWER.indexOf('float bloom ='),FLOWER.indexOf('float fThere ='));
assert.ok(selection.includes('float snowKind'));
const select = Function('gW','gGround','seed','fZone','fDrift','frost','uFrost','smoothstep','fract',
  'let fSpike=true;\n'+selection.replace(/\bfloat\b/g,'let')+'return {snowKind,bloom,fSpike};');
assert.match(code,/meadowBase\(vec3\(gW\.x,gGround\.r,gW\.y\),offset,fT,vMeadowNormal\)/);
assert.match(FLOWER,/gLean=vec2\(0\.\);\s*gLL=0\.;/);
assert.match(code,/side\.x\*position\.x\*\.86,position\.y,side\.y\*position\.x\*\.86\)\*fTall/);
assert.equal(code.match(/new THREE\.Mesh\(/g).length,2);
assert.deepEqual([...code.matchAll(/setIndex\(\[([^\]]+)\]/g)].map(m=>m[1].split(',').length),[9,6]);

const smooth=(a,b,x)=>THREE.MathUtils.smoothstep(x,a,b);
const mix=(a,b,t)=>a+(b-a)*t;
const frac=x=>x-Math.floor(x);
const f=Math.fround;
const hash=(x,z)=>frac(f(f(Math.sin(f(f(x*f(127.1))+f(z*f(311.7)))))*f(43758.5453)));
function noise(x,z) {
  const i=Math.floor(x),j=Math.floor(z),u=smooth(0,1,x-i),v=smooth(0,1,z-j);
  return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v);
}
const axes=continentAxes(false), cell=TERRAIN_W/MEADOW_GRID, radius=20;
const seeds=flowerSeeds(110000,37);
const exclusions=WORLD_ISLANDS.map(o=>({x:o.position[0],z:o.position[2],radius:o.kind==='terrain'?o.size*.85:16}));
function sample(cx,cz) {
  const start=(p,origin)=>origin+Math.round((p-origin)/cell-N/2)*cell;
  const map={x:start(cx,TERRAIN_CX-TERRAIN_W/2),y:start(cz,-TERRAIN_W/2),w:N*cell};
  const xs=axes.xs.filter(x=>x>map.x-14&&x<map.x+map.w+14);
  const zs=axes.zs.filter(z=>z>map.y-14&&z<map.y+map.w+14);
  const {xyz}=terrainGrid(xs,zs,undefined,visualContinentHeight);
  const ground=withHarborFloor(gridSampler(xs.length-1,zs.length-1,{
    getX:i=>xyz[i*3],getY:i=>xyz[i*3+1],getZ:i=>xyz[i*3+2],
  },()=>{throw Error('outside crop')}),WATER_LEVEL);
  const data=new Float32Array(N*N*4);
  growMeadow(map,data,ground,undefined,WATER_LEVEL);
  clearPaths(map,data,exclusions,HERO_PAVING);
  for(let i=0;i<data.length;i++)data[i]=THREE.DataUtils.fromHalfFloat(THREE.DataUtils.toHalfFloat(data[i]));
  const wrap=(t,p)=>84*(t+Math.round(p/84-t));
  const counts=[0,0,0];
  let roots=0,before=0,after=0,area=0;
  for(let t=0;t<seeds.length;t+=4) {
    const x=wrap(seeds[t],cx),z=wrap(seeds[t+1],cz);
    if((x-cx)**2+(z-cz)**2>radius*radius)continue;
    const u=(x-map.x)/cell-.5,v=(z-map.y)/cell-.5;
    const i=Math.floor(u),j=Math.floor(v),base=4*(i+j*N);
    const read=channel=>{
      const k=base+channel;
      return mix(mix(data[k],data[k+4],u-i),mix(data[k+4*N],data[k+4*N+4],u-i),v-j);
    };
    const g=read(1),seed={z:seeds[t+2],w:seeds[t+3]};
    if(g<.3||seed.w>Math.min(1,1.15*read(2)))continue;
    roots++;
    const h=ground(x,z),zone=noise(x*.045+70,z*.045+70);
    const drift=noise(x*.24+z*.087+24,z*.19+24);
    const snow=smooth(84,148,-z)*smooth(32,53,h+zone*6);
    const prior=1-smooth(.04,.34,snow-.82*drift);
    const choose=weather=>select({x,y:z},{g,r:h},seed,zone,drift,Math.max(snow,weather),weather,smooth,frac);
    const {snowKind,bloom,fSpike}=choose(0);
    before+=Number(prior>.25);
    after+=Number(bloom>.25);
    if(!snowKind) {
      assert.equal(bloom,prior);
      continue;
    }
    assert.ok(z< -403 && h>53 && g>.61 && !fSpike);
    assert.equal(prior,0,'never replace a live flower');
    assert.ok([14,15,16].includes(snowKind));
    counts[snowKind-14]++;
    const snowed=choose(1);
    assert.equal(snowed.snowKind,snowKind,'weather changes height, not species');
    assert.ok(snowed.bloom>0 && snowed.bloom<bloom);
    // Sum entire head rectangles, including transparent corners. This
    // bounds the footprint and makes no assumptions about raster coverage.
    if(snowKind===14) {
      const height=(.076+.036*seed.z)*bloom*g;
      const baseY=h+height-height;
      assert.ok(Math.abs(baseY-h)<1e-9 && Math.hypot(height,.86*height)<.149);
      area+=4*.86*height*height;
    } else area+=4*(snowKind===15?.092:.079)**2;
  }
  return {roots,before,after,counts,areaPct:+(100*area/(Math.PI*radius**2)).toFixed(3)};
}
const ridge=sample(-299,-521),pass=sample(220,-490),lowland=sample(-70,-27);
assert.ok(ridge.before<ridge.roots*.04 && ridge.after>ridge.before*3);
for(const site of [ridge,pass]) {
  assert.ok(site.counts.every(n=>n>8));
  assert.ok(site.areaPct>0 && site.areaPct<1.5);
}
assert.ok(lowland.roots>0 && lowland.before===lowland.after && lowland.areaPct===0);
console.log(JSON.stringify({ridge,pass,lowland}));
