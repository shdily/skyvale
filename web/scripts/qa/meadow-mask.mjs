// From web/: node --single-threaded scripts/qa/meadow-mask.mjs [--bench]
// The mask values are synthetic. Placement, seed grouping, seam bounds and
// both growth thresholds come from production. No browser or renderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';
const THREE=createRequire(resolve('package.json'))('three');
const source=name=>readFileSync('src/world/render/painterly/'+name+'.ts','utf8');
const src=readFileSync(new URL('../../src/world/render/painterly/meadowBlocks.ts',import.meta.url),'utf8');
const js=s=>stripTypeScriptTypes(s,{mode:'transform'});
const start=src.indexOf('class GrowthMask'),end=src.indexOf('export function meadowBlocks',start);
assert(start>0&&end>start);
const GrowthMask=Function('THREE','return '+js(src.slice(start,end)))(THREE);

// Reference operation order, including partial edge cells and early exit.
class Reference extends GrowthMask {
  maximum(x,z,w,d,stop) {
    const {data, size:n, scale:k}=this;
    if(!data)return 1;
    x=(x-this.map.x)*k-.5;
    z=(z-this.map.y)*k-.5;
    const left=Math.max(-.5,x-w*k-.01), right=Math.min(n-.5,x+w*k+.01);
    const top=Math.max(-.5,z-d*k-.01), bottom=Math.min(n-.5,z+d*k+.01);
    if(!(left<=right&&top<=bottom))return 0;
    let peak=0;
    for(let v=top;;){
      const j=Math.floor(v), t=v-j, a=Math.max(0,j)*n, b=Math.min(n-1,j+1)*n;
      for(let u=left;;){
        const i=Math.floor(u), s=u-i, l=Math.max(0,i), r=Math.min(n-1,i+1);
        const lo=data[4*(a+l)+1]*(1-s)+data[4*(a+r)+1]*s;
        const hi=data[4*(b+l)+1]*(1-s)+data[4*(b+r)+1]*s;
        peak=Math.max(peak,lo*(1-t)+hi*t);
        if(peak>=stop)return 1;
        if(u>=right)break;
        u=Math.min(i+1,right);
      }
      if(v>=bottom)break;
      v=Math.min(j+1,bottom);
    }
    return peak;
  }
}
function fn(file,name){
  const t=source(file),a=t.indexOf('function '+name+'('),b=t.indexOf('\n}',a);
  assert(a>0&&b>a);
  return Function('return '+js(t.slice(a,b+2)))();
}
const group=fn('meadowPlacement','groupRoots'),grass=fn('grass','seeds'),flowers=fn('flowers','flowerSeeds');
const a=src.indexOf('const bounds = new Float32Array(4 * blocks)'),b=src.indexOf('atlas.needsUpdate',a);
assert(a>0&&b>a);
const block=Number(src.match(/const BLOCK = (\d+)/)[1]);
const bounds=Function('roots','tile','bladeSize','BLOCK',
  'const count=roots.length/4,blocks=Math.ceil(count/BLOCK),offsets=new Float32Array(blocks);'+js(src.slice(a,b))+';return bounds');
const coords=[];
for(const [seeds,tile,blade] of [[flowers(110000,37),84,false],[grass(150000,11),30,true],[grass(250000,23),104,true]]){
  const data=bounds(group(seeds),tile,blade,block);
  for(const [x,z] of [[-22.35,40.5],[154.5,78]]){
    for(let i=0;i<data.length;i+=4){
      coords.push(data[i]+tile*Math.floor((x-data[i])/tile+.5),
        data[i+1]+tile*Math.floor((z-data[i+1])/tile+.5),data[i+2],data[i+3],blade ? .68 : .28);
    }
  }
}
const field=Float64Array.from(coords);
let seed=0x5c90321;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
let samples=0;
function compare(old,next,x,z,w,d) {
  for(const stop of [.28,.68,2]){
    assert.equal(next.maximum(x,z,w,d,stop),old.maximum(x,z,w,d,stop));
    samples++;
  }
  assert.equal(next.empty(x,z,w,d),old.empty(x,z,w,d));
  assert.equal(next.bladeGrowth(x,z,w,d),old.bladeGrowth(x,z,w,d));
}
const map=new THREE.Vector4(-625,-840,1/1680,1680);
const old=new Reference(map,512),next=new GrowthMask(map,512);
compare(old,next,0,0,0,0);
for(const n of [1,2,17,64]) {
  const unit=new THREE.Vector4(0,0,1/n,n),a=new Reference(unit,n),b=new GrowthMask(unit,n);
  const texels=new Float32Array(n*n*4);
  const thresholds=[0,.28-1e-7,.28,.28+1e-7,.68-1e-7,.68,.68+1e-7,1];
  for(let i=1;i<texels.length;i+=4)texels[i]=thresholds[i>>2&7];
  a.bake(texels);b.bake(texels);
  for(const x of [-2,-.5,-.01,0,.49,.5,.51,1,1.49,n-.51,n-.5,n,n+.01,n+1]){
    for(const z of [0,.5,1.5,n-.5,n])for(const w of [0,.01,.49,.99,1,1.99]){
      compare(a,b,x,z,w,w);compare(a,b,z,x,w,0);
    }
  }
}
const data=new Float32Array(512*512*4);
for(let rev=1;rev<=2;rev++){
  for(let i=1;i<data.length;i+=4){
    const x=i>>2&511,z=i>>11;
    data[i]=rev===1 ? rand() : Math.max(0,Math.min(1,.35+.26*Math.sin(x*.49)+.28*Math.cos(z*.38)+.18*(rand()-.5)));
  }
  old.bake(data);next.bake(data);
  assert.equal(next.revision,rev);
  for(let i=0;i<field.length;i+=5)compare(old,next,field[i],field[i+1],field[i+2],field[i+3]);
  for(let i=0;i<12000;i++)compare(old,next,rand()*1800-685,rand()*1800-900,rand()*rand()*16,rand()*rand()*16);
}

const report={samples,placements:field.length/5,revisions:next.revision};
if(process.argv.includes('--bench')){
  function run(mask) {
    let total=0;
    for(let i=0;i<field.length;i+=5){
      total+=mask.maximum(field[i],field[i+1],field[i+2],field[i+3],field[i+4]);
    }
    return total;
  }
  // Alternate order, compare medians. Report timings without making noisy
  // shared-machine latency a condition for mathematical equality.
  for(let i=0;i<8;i++)assert.equal(run(old),run(next));
  function time(mask){
    const t=performance.now();
    let sum=0;
    for(let i=0;i<12;i++)sum+=run(mask);
    return {ms:(performance.now()-t)/12,sum};
  }
  const tests=[];
  for(let i=0;i<11;i++){
    const [x,y]=i%2?[time(old),time(next)]:[time(next),time(old)].reverse();
    assert.equal(x.sum,y.sum);tests.push([x.ms,y.ms]);
  }
  const median=i=>tests.map(x=>x[i]).sort((a,b)=>a-b)[5];
  report.referenceMs=+median(0).toFixed(4);report.currentMs=+median(1).toFixed(4);
  report.changePct=+((median(1)/median(0)-1)*100).toFixed(2);
}
console.log(JSON.stringify(report));
