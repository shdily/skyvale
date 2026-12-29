// Run with --write when changing the plate. The default checks the committed asset.
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, crc32 } from 'node:zlib';
import assert from 'node:assert/strict';
import { encodeTint } from './raster-plate.mjs';

const file = new URL('../../src/world/ui/art/encounter-halo.png', import.meta.url);
const css = readFileSync(new URL('../../src/world/ui/WildMeet.css', import.meta.url), 'utf8');
const width = 129, height = 89;
const tint = [14,43,67];
// Same falloff as ellipse farthest-corner, #0e2b434d at the centre and clear at 72%.
const opacity = (u,v) => 77 * Math.max(0,1 - Math.hypot(2*u-1,2*v-1) / (.72 * Math.SQRT2));
const value = (x,y) => Math.round(opacity((x+.5)/width,(y+.5)/height));
const plate = encodeTint(width, height, tint, value);
if (process.argv.includes('--write')) writeFileSync(file, plate);

function decode(bytes) {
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
  assert.deepEqual([...header.subarray(8)],[8,3,0,0,0]);
  const pixels=inflateSync(sections.get('IDAT'));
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
console.log(JSON.stringify({ok:true,bytes:asset.length,samples,peak,mean:total/samples}));
