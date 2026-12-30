// Run from web with node --single-threaded scripts/qa/chart-preparation.mjs.
// In-memory numerical probe only. No browser, renderer, image files or network.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root=new URL('../../',import.meta.url);
registerHooks({
 resolve(id,ctx,next) {
  if(id.startsWith('.') && ctx.parentURL?.startsWith(root.href)){
   const path = new URL(id,ctx.parentURL);
   if(existsSync(fileURLToPath(path)+'.ts'))return {url:path.href+'.ts',shortCircuit:true};
  }
  return next(id,ctx);
 },
 load(url,ctx,next) {
  if (url.startsWith(root.href) && url.endsWith('.ts')) {
   let code=readFileSync(fileURLToPath(url),'utf8').replaceAll('import.meta.env.BASE_URL',"'/'");
   if(url.endsWith('/painterly/ground.ts'))code='export const continentSurface=globalThis.surface';
   if(url.endsWith('/waterSurface.ts'))code='export const WATER_LEVEL=1';
   return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(code,{mode:'transform'})};
  }
  return next(url,ctx);
 }
});
const {W,H,CHART_BAND_ROWS}=await import(new URL('src/world/ui/chartPaint.ts',root));
const {writeBands}=await import(new URL('src/world/ui/chartLayers.ts',root));
const {paintChartArtSteps}=await import(new URL('src/world/ui/chartLandmarks.ts',root));
const input={cols:512,rows:512,origin:215,width:1600,depth:1340,water:1,data:new Uint8Array(512*512*4)};
for(let i=0;i<512*512;i++) {
 const x=i&511,y=i>>9,word=((x>>4)+(y>>4))%4;
 const h=[900,7800,14225,36000][word]+((x*59+y*101)&1023);
 input.data[4*i]=h>>8; input.data[4*i+1]=h&255;
}
globalThis.Path2D=class {constructor(d){this.d=d;}};
globalThis.ImageData=class {constructor(data,width,height){Object.assign(this,{data,width,height});}};

function penProbe(){
 let depth=0,rows=0,brushes=0,bands=0,sites=0,peak=0;
 const pixels=createHash('sha256'), strokes=createHash('sha256');
 function trace(...args) {
   strokes.update(JSON.stringify(args));
   brushes++;
 }
 const ctx={
   putImageData(image,x,y) {
     assert.equal(x,0);
     assert.equal(y,rows);
     assert.equal(image.width,W);
     assert.equal(image.data.length,image.width*image.height*4);
     rows+=image.height; bands++;
     pixels.update(image.data);
   },
   createImageData(w,h){return new ImageData(new Uint8ClampedArray(4*w*h),w,h)},
   save(){depth++},restore(){depth--;assert(depth>=0)},
   drawImage(sheet,...args){sites++;trace('drawImage',sheet.id,...args)},
 };
 for (const method of ['createRadialGradient','createLinearGradient'])ctx[method]=(...args)=>{
   trace(method,...args);
   return {addColorStop(...args){trace('stop',...args)}};
 };
 for (const method of ['beginPath','moveTo','lineTo','stroke','fill','arc','fillRect','strokeRect','quadraticCurveTo','translate','scale','setLineDash'])ctx[method]=(...args)=>trace(method,...args);
 for (const key of ['fillStyle','strokeStyle','lineWidth','lineJoin','lineCap','imageSmoothingEnabled','imageSmoothingQuality'])Object.defineProperty(ctx,key,{set(v){trace(key,v)}});
 let count=0;
 return {ctx, tick(){peak=Math.max(peak,brushes-count);count=brushes},report(){return {W,H,rows,bands,depth,sites,brushes,peak,pixels:pixels.digest('hex'),strokes:strokes.digest('hex')}}};
}
const sheets=['ports','ranges','capitals'].map(id=>({id,width:960,height:640}));


// Hash all terrain bytes and ordered brush commands captured from the
// original renderer on mixed ocean, meadow, upland and alpine cells.
const expected=[
  '36f2a4087bb93aa7d1040494e46ea9e15265ac67dbac5aed10687fd06e5b2165',
  '587a1e5bbac73496c88057e0690af13520558e7f67d052bab3df0b6586fd4a99',
];
const probe=penProbe(),turns=[];
let clock=0,openPorts=0,workerBands,reads=0,readY=0;
globalThis.performance={now(){probe.tick();return clock+=.1;}};
globalThis.MessageChannel=class {
  constructor() {
    openPorts+=2;
    this.port1={close(){openPorts--}};
    this.port2={postMessage:()=>turns.push(this.port1.onmessage),close(){openPorts--}};
  }
};
function assertContext(type,settings) {
  assert.equal(type,'2d');
  assert.equal(settings.willReadFrequently,true);
}
globalThis.OffscreenCanvas=class {
  constructor(w,h){assert.equal(w,W);assert.equal(h,H)}
  getContext(type,settings){assertContext(type,settings);return probe.ctx;}
};
probe.ctx.getImageData=(x,y,w,h)=>{
  assert.equal(x,0);assert.equal(w,W);assert.equal(y,readY);
  assert.equal(h,Math.min(CHART_BAND_ROWS,H-y));
  reads++;readY+=h;
  const data=new Uint8ClampedArray(w*h*4);
  data[0]=y&255;
  if (y<=H>>1 && y+h>H>>1) data[4*(((H>>1)-y)*W+(W>>1))+3]=255;
  return {data};
};
globalThis.self={postMessage(bands,{transfer}){
  assert.equal(workerBands,undefined);
  assert.equal(transfer.length,Math.ceil(H/48));
  workerBands=structuredClone(bands,{transfer});
  assert.ok(transfer.every(buffer=>buffer.byteLength===0));
}};
await import(new URL('src/world/ui/chartPaint.worker.ts',root));
self.onmessage({data:input});
let slices=1;
while (turns.length) {
  const start=clock;
  turns.shift()();
  assert(clock-start<7.3);
  assert(++slices<1000);
}
assert(slices>20);
assert.equal(openPorts,0);
assert.equal(readY,H);
assert.equal(reads,Math.ceil(H/48));
assert.equal(workerBands.reduce((n,b)=>n+b.byteLength,0),W*H*4);
for(const _ of paintChartArtSteps(probe.ctx,sheets))probe.tick();
const result=probe.report();
assert.deepEqual([result.pixels,result.strokes],expected);
assert.equal(result.depth,0);
assert.equal(result.sites,52);
assert(result.peak<1024);
assert.equal(result.rows,H);
let writes=0;
const bad=workerBands.slice();
bad[bad.length-1]=bad.at(-1).subarray(4);
assert.throws(()=>[...writeBands({putImageData(){writes++}},bad)],/Invalid relief/);
assert.equal(writes,0);
console.log('chart baseline',result,{reads,slices});


// Exercise the real FrameStream and cached preparation under a synthetic
// task clock. Fake browser objects only model transport and lifecycle.
const frames=new Map(),timers=new Set(),workers=[],canvases=[],decodes=[];
let serial=0,stopped=0,blocked=false,delayed=false,removed=0,mode='';
globalThis.requestAnimationFrame=fn=>{frames.set(++serial,fn);return serial;};
globalThis.cancelAnimationFrame=id=>frames.delete(id);
globalThis.setTimeout=(fn,ms)=>{assert.equal(ms,12000);timers.add(fn);return fn;};
globalThis.clearTimeout=fn=>timers.delete(fn);
globalThis.surface={landData:{value:null},landMap:{value:{x:input.origin,y:input.width,z:input.depth}}};
globalThis.Image=class {
  width=960;height=640;
  decode(){
    this.id=this.src.split('/').pop().split('.')[0];
    return delayed?new Promise(resolve=>decodes.push(resolve)):Promise.resolve();
  }
  removeAttribute(key){assert.equal(key,'src');removed++;}
};
globalThis.Worker=class {
  constructor(url,options) {
    assert.equal(options.type,'module');assert(url.href.endsWith('chartPaint.worker.ts'));
    if(mode==='unsupported')throw new Error('No module worker');
    workers.push(this);
  }
  postMessage(value,transfer){
    if(value.data===input.data) assert.equal(transfer,undefined);
    else {
      const message=structuredClone(value,{transfer});
      this.bytes=message.data.buffer.byteLength;
      this.transferred=value.data.byteLength===0;
      this.matched=message.data.every((v,i)=>v===input.data[i]);
    }
    if(mode==='post-error')throw new Error('Cannot clone');
  }
  terminate(){assert(!this.stopped);this.stopped=true;stopped++;}
};
globalThis.document={
  baseURI:'https://atlas.invalid/',
  createElement(name) {
    assert.equal(name,'canvas');
    const d={dataset:{},rows:0,stamps:0};
    let ctx;
    if(mode==='fallback') {d.probe=penProbe();ctx=d.probe.ctx;}
    else ctx={
      putImageData({data,width,height},x,y) {
        assert.equal(x,0);assert.equal(y,d.rows);assert.equal(width,W);
        assert.equal(data,workerBands[y/CHART_BAND_ROWS]);
        d.rows+=height;
      },
      save(){},restore(){},drawImage(){d.stamps++;},
    };
    d.getContext=(type,settings)=>{assertContext(type,settings);return blocked?null:ctx;};
    canvases.push(d);return d;
  },
};
const {prepareTravelChart:prepare,cancelTravelChart:cancel,drawTravelChart:copy}=
  await import(new URL('src/world/ui/travelRelief.ts',root));
const flush=async()=>{for(let i=0;i<14;i++)await Promise.resolve();};
const frame=()=>{const list=[...frames.values()];frames.clear();for(const fn of list)fn(clock);};
async function drain() {
  await flush();
  for(let i=0;frames.size;i++){assert(i<2500);frame();await flush();}
}
function clean() {
  assert.equal(frames.size,0);assert.equal(timers.size,0);
  assert.equal(stopped,workers.length);
}
function deliver(value=workerBands){workers.at(-1).onmessage({data:value});}
assert.equal(prepare(),undefined);
surface.landData.value={image:{data:input.data,width:input.cols,height:input.rows}};
delayed=true;
const old=prepare();
assert.equal(prepare(input),old);
const stale=workers.at(-1).onmessage;
delayed=false;
const fresh=prepare({...input,water:2});
await assert.rejects(old,{name:'AbortError'});
assert.equal(removed,3);
stale({data:bad});
deliver();await drain();
const cached=await fresh;
assert.equal(cached.rows,H);assert.equal(cached.stamps,52);
assert.equal(prepare({...input,water:2}),fresh);
assert.equal(workers.length,2);
assert.equal(input.data.byteLength,512*512*4);
await copy({isConnected:false},{...input,water:2});
cancel();clean();assert.equal(cached.width,0);assert.equal(cached.height,0);

// terrainPigments() returns a fresh 512² RGBA view into the same packed
// archive on each call. Neither the live world nor its other grids may move.
const atlas=new Uint8Array(8+input.data.byteLength*2);
atlas.set(input.data,8);
const archive=(offset=8)=>({...input,data:new Uint8Array(atlas.buffer,offset,input.data.length)});
const beforeArchive=workers.length;
const archived=prepare(archive());
const transport=workers.at(-1);
for(let i=0;i<32;i++) assert.equal(prepare(archive()),archived,'reuse an equivalent terrain view');
assert.equal(workers.length,beforeArchive+1);
assert.equal(transport.bytes,input.data.byteLength);
assert(transport.transferred&&transport.matched);
assert.equal(atlas.byteLength,8+input.data.byteLength*2);
deliver();await drain();
const shared=await archived;
assert.equal(prepare(archive()),archived);
assert.equal(shared.stamps,52);
const shifted=prepare(archive(12));
assert.notEqual(shifted,archived,'a changed byte offset is a new terrain');
assert.equal(shared.width,0);
cancel();await assert.rejects(shifted,{name:'AbortError'});clean();

const partial=prepare();
deliver();await flush();frame();
const midway=canvases.at(-1);
assert(midway.rows>0&&midway.rows<H);
cancel();await assert.rejects(partial,{name:'AbortError'});
assert.equal(midway.width,0);clean();

// No sheet can hold up the terrain. Late art cannot cause a second upload.
delayed=true;
decodes.length=0;
const late=prepare();
deliver();await drain();
const held=await late;
assert.equal(held.rows,H);assert.equal(held.stamps,0);
const mirror=document.createElement('canvas');
mirror.isConnected=true;
await Promise.all(Array.from({length:12},()=>copy(mirror)));
assert.equal(mirror.dataset.painted,'true');
assert.equal(mirror.stamps,1,'repeat visits to one canvas copy its base once');
const closed=document.createElement('canvas');
closed.isConnected=true;
await copy(closed);
closed.isConnected=false;
for(const decode of decodes)decode();
await flush();frame();
const during=document.createElement('canvas');
during.isConnected=true;
const copied=copy(during);
await drain();await copied;
assert.equal(held.rows,H);assert.equal(held.stamps,52);
assert.equal(mirror.stamps,53,'one terrain copy and all deferred stamps');
assert.equal(closed.stamps,1,'no stamps on a closed atlas');
closed.isConnected=true;
await copy(closed);
assert.equal(closed.stamps,2,'reopening a detached atlas picks up the completed art');
assert.equal(during.stamps,1,'a copy during stamping must wait for the full layer');
assert.equal(prepare(),late);
cancel();clean();

// Keep a successful sheet after its two siblings time out.
decodes.length=0;
const slow=prepare();
deliver();await drain();
const retained=await slow;
decodes[0]();await flush();
for(const expire of [...timers])expire();
await drain();
assert(retained.stamps>0&&retained.stamps<52);
cancel();clean();delayed=false;

// Losing the context cannot poison the next chart request.
blocked=true;
const failed=prepare();
deliver();await assert.rejects(failed,/No chart canvas/);clean();blocked=false;
for(mode of ['unsupported','post-error','timeout','script-error','message-error']) {
  const job=prepare();
  if(mode==='timeout')for(const expire of [...timers])expire();
  if(mode==='script-error')workers.at(-1).onerror({preventDefault(){}});
  if(mode==='message-error')workers.at(-1).onmessageerror();
  await flush();
  assert.equal(frames.size,1,mode+' starts cooperative fallback');
  cancel();await assert.rejects(job,{name:'AbortError'});clean();
}
mode='fallback';
const fallback=prepare();
deliver(bad);await drain();
const alternate=(await fallback).probe.report();
assert.deepEqual([alternate.pixels,alternate.strokes],expected);
assert.equal(alternate.depth,0);
assert.equal(alternate.rows,H);
cancel();clean();
// Run the real module worker without an OffscreenCanvas, as on WebKit.
for (const capability of ['absent','no-context','throws']) {
  if (capability==='absent') delete globalThis.OffscreenCanvas;
  else globalThis.OffscreenCanvas=class {
    getContext() {if(capability==='throws')throw new Error('No canvas');return null;}
  };
  let pass;
  self.postMessage=(payload,{transfer})=>{
    assert.equal(transfer.length,Math.ceil(H/CHART_BAND_ROWS)+1);
    pass=structuredClone(payload,{transfer});
    assert(transfer.every(buffer=>buffer.byteLength===0));
  };
  self.onmessage({data:input});
  while(turns.length) turns.shift()();
  assert.equal(openPorts,0);
  assert.equal(pass.bands.reduce((bytes,b)=>bytes+b.byteLength,0),4*W*H);
  assert.equal(pass.texture.length,512*512);
  const before=workers.length;
  const pending=prepare();
  assert.equal(workers.length,before+1);
  deliver(pass);await flush();
  for(let i=0;i<40 && pass.bands.length && frames.size;i++) {frame();await flush();}
  assert.equal(pass.bands.length,0,'drop transferred terrain while still inking');
  assert(frames.size>0,'paths still in progress');
  await drain();
  const ink=(await pending).probe.report();
  assert.deepEqual([ink.pixels,ink.strokes],expected,capability);
  assert.equal(ink.depth,0);
  assert.equal(ink.rows,H);
  assert.equal(ink.sites,52);
  cancel();clean();
}
console.log('chart cache, cancellation, late sheets, canvas-free workers and fallback OK',{stopped,removed,frames:frames.size,timers:timers.size});
