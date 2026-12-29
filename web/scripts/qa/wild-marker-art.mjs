// Run with --write to regenerate the two fixed fills. The default checks both assets.
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, crc32 } from 'node:zlib';
import assert from 'node:assert/strict';
import { encodeTint, encodeRgb } from './raster-plate.mjs';

const file = new URL('../../src/world/ui/art/encounter-halo.png', import.meta.url);
const css = readFileSync(new URL('../../src/world/ui/WildMeet.css', import.meta.url), 'utf8');
const width = 129, height = 89;
const tint = [14,43,67];
// Same falloff as ellipse farthest-corner, #0e2b434d at the centre and clear at 72%.
const opacity = (u,v) => 77 * Math.max(0,1 - Math.hypot(2*u-1,2*v-1) / (.72 * Math.SQRT2));
const value = (x,y) => Math.round(opacity((x+.5)/width,(y+.5)/height));
const plate = encodeTint(width, height, tint, value);
if (process.argv.includes('--write')) writeFileSync(file, plate);

function unpack(bytes,width,height,type) {
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const sections = new Map();
  for (let i=8; i<bytes.length;) {
    const len=bytes.readUInt32BE(i), end=i+len+8;
    assert.equal(crc32(bytes.subarray(i+4,end)),bytes.readUInt32BE(end));
    sections.set(bytes.subarray(i+4,i+8).toString('ascii'),bytes.subarray(i+8,end));
    i=end+4;
  }
  const header=sections.get('IHDR');
  assert.equal(header.readUInt32BE(),width);
  assert.equal(header.readUInt32BE(4),height);
  assert.deepEqual([...header.subarray(8)],[8,type,0,0,0]);
  return {pixels:inflateSync(sections.get('IDAT')),sections};
}
function decode(bytes) {
  const {pixels,sections}=unpack(bytes,width,height,3);
  assert.equal(pixels.length,(width+1)*height);
  const palette=sections.get('PLTE'), alphas=sections.get('tRNS');
  for (let y=0;y<height;y++) {
    assert.equal(pixels[(width+1)*y],0);
    for (let x=0;x<width;x++) {
      const i=pixels[(width+1)*y+1+x];
      assert.deepEqual([...palette.subarray(3*i,3*i+3)],tint);
      assert.equal(alphas[i],value(x,y));
    }
  }
  return pixels;
}
decode(plate);
const asset=readFileSync(file);
assert(asset.length < 4096);
const pixels=decode(asset);
const pixel=(x,y)=>pixels[Math.min(height-1,Math.max(0,y))*(width+1)+1+Math.min(width-1,Math.max(0,x))];
let samples=0, peak=0, total=0;
for (const [w,h] of [[44,40],[48,44],[112,40],[178,44]]) for (const dpr of [1,1.5,2,3]) {
  for(let y=0;y<h*dpr;y++)for(let x=0;x<w*dpr;x++) {
    const u=(x+.5)/(w*dpr),v=(y+.5)/(h*dpr),px=u*width-.5,py=v*height-.5;
    const a=Math.floor(px), b=Math.floor(py);
    const line=k=>pixel(a,k)*(1-(px-a))+pixel(a+1,k)*(px-a);
    const err=Math.abs(line(b)*(1-(py-b))+line(b+1)*(py-b)-opacity(u,v));
    peak=Math.max(peak,err);total+=err;samples++;
  }
}
assert(peak<1.4 && total/samples<.25, `alpha error ${peak} / ${total/samples}`);
assert.match(css,/\.wild-meet-hud button\s*\{[^}]*url\(['"]?\.\/art\/encounter-halo\.png['"]?\) center\s*\/\s*100% 100% no-repeat/);

// Original 135 degree leaf gradient. CSS projects x+y onto the 9x12 box.
// Retain its sRGB stops #8fe6a7 45%, #1e4955 47% 51%, #d8fabe 55%.
function checkLeaf() {
  const leaf = new URL('../../src/world/ui/art/encounter-leaf.png',import.meta.url);
  const width=9*24, height=12*24;
  const start=[143,230,167], vein=[30,73,85], end=[216,250,190];
  const clamp=v=>Math.min(1,Math.max(0,v));
  const rgb=(t,c)=>start[c]+(vein[c]-start[c])*clamp((t-.45)/.02)
    +(end[c]-vein[c])*clamp((t-.51)/.04);
  const sample=(x,y)=>[0,1,2].map(c=>Math.round(rgb((x+y+1)/(width+height),c)));
  const encoded=encodeRgb(width,height,sample);
  if (process.argv.includes('--write')) writeFileSync(leaf,encoded);
  const bytes=readFileSync(leaf);
  assert(bytes.length<4096);
  const {pixels}=unpack(bytes,width,height,2);
  assert(pixels.equals(unpack(encoded,width,height,2).pixels));
  const stride=3*width+1;
  assert.equal(pixels.length,stride*height);
  for(let y=0;y<height;y++)assert.equal(pixels[y*stride],0);
  const at=(x,y,c)=>pixels[y*stride+1+3*x+c];
  let samples=0,peak=0,total=0;
  for(const dpr of [1,1.25,1.5,2,2.5,3,4]) {
    const w=Math.round(9*dpr),h=Math.round(12*dpr);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=(x+.5)/w,v=(y+.5)/h,px=u*width-.5,py=v*height-.5;
      const a=Math.floor(px),b=Math.floor(py),dx=px-a,dy=py-b;
      for(let c=0;c<3;c++) {
        const line=j=>at(a,j,c)*(1-dx)+at(a+1,j,c)*dx;
        const err=Math.abs(line(b)*(1-dy)+line(b+1)*dy-rgb((9*u+12*v)/21,c));
        peak=Math.max(peak,err);total+=err;samples++;
      }
    }
  }
  assert(peak<4.2 && total/samples<.03);
  const leafCss=css.match(/\.wild-meet-hud__quiet::before\s*\{([^}]+)\}/)?.[1]??'';
  assert.match(leafCss,/url\(['"]?\.\/art\/encounter-leaf\.png['"]?\) center\s*\/\s*100% 100% no-repeat/);
  assert.match(leafCss,/width:\s*9px/);
  assert.match(leafCss,/height:\s*12px/);
  assert.match(leafCss,/border-radius:\s*9px 0 9px 0/);
  assert.match(leafCss,/box-shadow:\s*0 0 2px #042334/);
  return {bytes:bytes.length,samples,peak,mean:total/samples};
}

// Four wedges through the centre clip the same 25 degree arcs of the CSS ring.
// Check both edges and the midpoint of the 1.6 px border at 0.01 degree intervals.
function checkReticle() {
  const rule=css.match(/\.wild-meet-hud__aim::after\s*\{([^}]+)\}/)?.[1]??'';
  assert.match(rule,/border:\s*1\.6px solid var\(--glow\)/);
  assert.match(rule,/border-radius:\s*50%/);
  assert.match(rule,/inset:\s*4px/);
  assert.doesNotMatch(rule,/conic-gradient/);
  const shape=rule.match(/clip-path:\s*polygon\(([^)]+)\)/)?.[1]??'';
  const points=shape.split(',').map(s=>s.trim().split(/\s+/).map(t=>{
    assert.match(t,/^(?:0|[0-9.]+%)$/);
    return parseFloat(t);
  }));
  assert.equal(points.length,12);
  const cross=(a,b,x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
  const inside=(x,y)=>{
    for(let i=0;i<12;i+=3) {
      const a=points[i],b=points[i+1],c=points[i+2];
      if(Math.min(cross(a,b,x,y),cross(b,c,x,y),cross(c,a,x,y))>=0)return true;
    }
    return false;
  };
  for(let i=0;i<12;i+=3)assert.deepEqual(points[i],[50,50]);
  let count=0;
  for(let i=0;i<36000;i++) {
    const deg=(i+.5)/100,rad=deg*Math.PI/180;
    for(const radius of [16.4,17.2,18]) {
      const r=radius*50/18;
      assert.equal(inside(50+r*Math.sin(rad),50-r*Math.cos(rad)),deg%90<25||deg%90>65);
      count++;
    }
  }
  return count;
}

const leaf=checkLeaf(),reticleSamples=checkReticle();
console.log(JSON.stringify({ok:true,bytes:asset.length,samples,peak,mean:total/samples,leaf,reticleSamples}));
