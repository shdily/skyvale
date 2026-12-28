// Compare all stock profiles and per-plank deformations against the pre-cache implementation.
// The optional output is a CPU microbenchmark, not a measurement of game frame time.
// --current compares published stock, a freshly cut blank per board and the live cache.
import {build,buildSync} from 'esbuild';
import {publishedSource} from './regression/published-source.mjs';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const current=process.argv.includes('--current');
if(current)process.env.GOMAXPROCS='1';
const [out]=process.argv.slice(2).filter(arg=>arg!=='--current');
const reference=current?publishedSource('harbor'):null;
const entry='src/world/render/harborTimber.ts';
function load(source) {
 const mod={exports:{}};
 const out=buildSync({stdin:{contents:source,loader:'ts',resolveDir:dirname(resolve(entry))},platform:'node',format:'cjs',bundle:true,external:['three'],write:false});
 new Function('module','exports','require',out.outputFiles[0].text)(mod,mod.exports,require);
 return mod.exports
}

async function released() {
 const mod={exports:{}};
 const input=await build({entryPoints:[entry],plugins:[reference.plugin],platform:'node',format:'cjs',
  bundle:true,external:['three'],write:false});
 new Function('module','exports','require',input.outputFiles[0].text)(mod,mod.exports,require);
 return mod.exports;
}
const base=current?await released():load(execFileSync('git',['show','feb1442:'+entry],{encoding:'utf8'}));
const opt=load(readFileSync(entry,'utf8'));
if(current)for(const key of ['HARBOR_MAIN_PLANKS','HARBOR_SIDE_PLANKS','HARBOR_CURB'])assert.deepEqual(opt[key],base[key],key);
const variants=[[.414,5.52,.012],[.418,5.66,.014],[.410,5.55,.013]];
const main=base.HARBOR_MAIN_PLANKS,side=base.HARBOR_SIDE_PLANKS,curb=base.HARBOR_CURB;
const args=[];
for(let i=0;i<main.count;i++){
 const [width,length,radius]=variants[(i*17+(i>>2))%variants.length],roll=Math.sin(i*2.41+.73)*.005,jitter=(((i*17+3)%7)-3)*.003;
 const h=-1.35+1.55-.065;
 args.push([width,.215,length,radius,[main.start+i*main.step,main.centerZ+Math.sin(i*1.39)*.067],false,true,{roll,bearingOffset:h-(h+.215*.5+jitter)-.003}]);
}
for(let side of [-1,1])for(let i=0;i<curb.count;i++)args.push([curb.width,curb.height,curb.length,.036,[curb.firstX-i*curb.step,main.centerZ+side*curb.offsetZ],true]);
for(let i=0;i<side.count;i++)args.push([side.width,.198,side.length,.013,[side.centerX,side.start+i*side.step],false,true]);
for(const dims of [[.38,.28,Math.abs(main.step)*(main.count-1)+.42],[.46,.26,5.85],[.36,.28,side.step*(side.count-1)+side.width],[.42,.26,4.1]])args.push([...dims,.014,undefined,true]);
function pass(lib,check,fresh=false){
 const gen=fresh?(...args)=>lib.createHarborPlankBuilder()(...args):lib.createHarborPlankBuilder?.()??lib.harborPlankGeometry;
 const hash=crypto.createHash('sha256');
 let n=0,tris=0;
 const start=performance.now();
 for(const a of args){
   const g=gen(...a);
   if(check) {
     for(const attr of [g.index,...['position','normal','uv','harborBoard'].map(k=>g.attributes[k])])hash.update(Buffer.from(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength));
     n+=g.attributes.position.count;
     tris+=g.index.count/3
   }
   g.dispose();
 }
 const ms=performance.now()-start;
 return check?{items:args.length,vertices:n,tris,hash:hash.digest('hex')}:Math.round(ms*10)/10
}
const r=current?{baseline:reference.evidence(),cold:{},passed:false}:{};
for(const mode of ['fast','review']){
 global.window={__worldWaterVariant:mode};
 const a=pass(base,true),b=pass(opt,true); assert.deepEqual(a,b);r[mode]=a;
 if(current){
  // Independently cut each stock blank once. This also detects mutation
  // introduced by sharing cached geometry among differently seated boards.
  r.cold[mode]=pass(base,true,true);
  assert.deepEqual(r.cold[mode],b);
  assert.deepEqual(pass(opt,true,true),b);
  assert.equal(b.items,222);
 }
 if(mode==='fast') {r.pairs=[];for(let i=0;i<5;i++)r.pairs.push(i%2?[pass(opt),pass(base)].reverse():[pass(base),pass(opt)])}
}
if(current)r.passed=true;
console.log(JSON.stringify(r));if(out)writeFileSync(out,JSON.stringify(r,null,2)+'\n');
