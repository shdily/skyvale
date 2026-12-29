// node --single-threaded scripts/qa/market-bridge.mjs (CPU only, Node 24+)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { Mesh,PerspectiveCamera,Raycaster,Vector3 } from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/')) id=new URL(id.slice(2),src).href;
    if(id.startsWith('.') || id.startsWith('file:')){
      const file=new URL(id,ctx.parentURL??src);
      for(const suffix of ['.ts','/index.ts']){
        const url=new URL(file.href+suffix);
        if(existsSync(url)) return {shortCircuit:true,url:url.href};
      }
    }
    return next(id,ctx);
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const module=source=>({shortCircuit:true,format:'module',source});
    if(url.endsWith('?url'))return module('export default '+JSON.stringify(url));
    if(url.endsWith('.json'))return module('export default '+readFileSync(new URL(url),'utf8'));
    if(!url.endsWith('.ts'))return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env','({DEV:false,MODE:"production"})');
    return module(stripTypeScriptTypes(code,{mode:'transform'}));
  },
});
const load=id=>import(new URL('world/render/'+id,src));
const {marketPaint,Craft,FABRIC,LAMP}=await load('marketCraft');
const {MARKET,marketRoof,marketFloor,hitsMarket}=await load('marketLayout');
const {TOWN_HOUSES,GLASSHOUSE,CANAL,BRIDGES,bridgeMin,bridgeMax,bridgeRise}=await load('townPlan');
const {townhouse}=await load('townRoofs');
const {canal}=await load('townCanal');
const {greenhouse}=await load('townGreenhouse');
const material=marketPaint();
const ray=new Raycaster();
const pt=(x,y,z)=>new Vector3(x,y,z);
const kind=(pigment,i)=>pigment.array[i*4+3];

// Isolate the actual two meshes per quarter. Every raised detail must be
// within the existing flight, lens and walking envelopes.
function build(compact,paint) {
  const art={base:new Craft(compact),near:new Craft(compact)};
  paint(art);
  return Object.values(art).map(c=>{
    const g=c.finish(),{position:p,normal}=g.attributes;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i)+MARKET.x,z=p.getZ(i)+MARKET.z,y=p.getY(i)+MARKET.y;
      const floor=marketFloor(x,z)??MARKET.y;
      assert.ok(Number.isFinite(x+y+z)&&pt(0,0,0).fromBufferAttribute(normal,i).length()>.99);
      if(y<=floor+.07)continue;
      assert.ok(marketRoof(x,z,.1)>=y&&hitsMarket(x,z,.1,y),'flight or camera gap '+[x,y,z]);
      if(y<floor+2.2)assert.ok(hitsMarket(x,z,.1),'pedestrian gap '+[x,y,z]);
    }
    return new Mesh(g,material);
  });
}
const dispose=parts=>parts.forEach(m=>m.geometry.dispose());

// The back elevation of the broad gambrel used to show an uninterrupted
// plaster field below the first floor. Trace from actual reachable streets
// and measure the largest connected patch on the original wall plane.
function plaster(parts,b) {
  const w=96,h=54,seen=new Uint8Array(w*h);
  const cam=new PerspectiveCamera(50,w/h,.18,120);
  cam.position.set(b.x,1.62,b.z-b.face*(b.d/2+9));
  cam.lookAt(b.x,b.h*.5,b.z);
  cam.updateMatrixWorld(true);
  const plane=b.z-b.face*b.d/2;
  ray.near=.18;
  ray.far=120;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    ray.setFromCamera({x:(2*i+1)/w-1,y:(2*j+1)/h-1},cam);
    const hit=ray.intersectObjects(parts,false)[0];
    if(hit&&Math.abs(hit.point.z-plane)<.001)seen[j*w+i]=1;
  }
  let largest=0;
  for(let i=0;i<seen.length;i++){
    if(!seen[i])continue;
    const patch=[i];
    seen[i]=0;
    for(const k of patch){
      for(const j of [k-w,k+w,k-1,k+1]){
        if(seen[j]&&Math.abs(j%w-k%w)<=1){seen[j]=0;patch.push(j);}
      }
    }
    largest=Math.max(largest,patch.length);
  }
  const area=largest/seen.length;
  assert.ok(area>0&&area<.125,'unframed back wall '+area);
  return Math.round(area*1000)/10;
}

function checkBridge(parts) {
  const triangles=parts.reduce((n,m)=>n+m.geometry.index.count/3,0);
  assert.ok(triangles<=7844,'canal source budget');
  let placements=0,lanterns=0,walk=0;
  const {position,pigment}=parts[1].geometry.attributes;
  let from=CANAL.west;
  for(const b of [...BRIDGES,{x:CANAL.east,w:0}]){
    for(const v of [CANAL.north,CANAL.south]){
      for(let u=from+.5;u<b.x-b.w*.5-.42;u+=2.8){
        const leaves=new Set();
        for(let i=0;i<position.count;i++){
          if(kind(pigment,i)!==FABRIC||Math.abs(position.getX(i)-u)>.405||Math.abs(position.getZ(i)-v)>.472)continue;
          assert.ok(position.getY(i)>=.533 && position.getY(i)<.9);
          leaves.add(pigment.array[i*4]*65536+pigment.array[i*4+1]*256+pigment.array[i*4+2]);
        }
        assert.ok(leaves.size>=6,'missing folded leaves or petals at '+[u,v]);
        placements++;
      }
    }
    from=b.x+b.w*.5;
  }
  assert.equal(placements,36);
  const {position:p,pigment:paint}=parts[0].geometry.attributes;
  for(const {x,w} of BRIDGES) {
    for(const side of [-1,1])for(const z of [bridgeMin,bridgeMax]){
      const hues=new Set();
      for(let i=0;i<p.count;i++){
        if(kind(paint,i)!==LAMP||Math.abs(p.getX(i)-x-side*w/2)>.204||Math.abs(p.getZ(i)-z)>.204)continue;
        hues.add(paint.array[4*i+1]);
      }
      assert.equal(hues.size,3,'lamp missing its lit centre or shaded collars');
      lanterns++;
    }
    for(let z=bridgeMin;z<=bridgeMax;z+=.25){
      for(const offset of [-1.23,0,1.23]){
        const y=bridgeRise(z),u=x+offset;
        assert.equal(marketFloor(MARKET.x+u,MARKET.z+z),MARKET.y+y);
        assert.ok(!hitsMarket(MARKET.x+u,MARKET.z+z,.45));
        ray.set(pt(u,y+1,z),pt(0,-1,0));
        const hit=ray.intersectObjects(parts,false)[0];
        assert.ok(hit&&Math.abs(hit.point.y-y)<.025,'deck height '+[u,z]);
        walk++;
      }
    }
  }
  return {triangles,placements,lanterns,walk};
}

for(const compact of [true,false]){
  const backs={};
  for(const [i,b] of TOWN_HOUSES.entries()) {
    const x=b.x+MARKET.x,z=MARKET.z+b.z-b.face*(b.d/2+9);
    if(marketFloor(x,z)===undefined||hitsMarket(x,z,.34,MARKET.y+1.1))continue;
    const parts=build(compact,a=>townhouse(a,b));
    backs[i]=plaster(parts,b);
    dispose(parts);
  }
  assert.ok(backs[18]>0&&Object.keys(backs).length>=5);
  const hall=build(compact,greenhouse);
  const {x,z}=GLASSHOUSE;
  for(const s of [-1,1])for(const d of [-1,1]){
    ray.set(pt(x+11*s,1.65,z+9*d),pt(0,0,d));
    const hit=ray.intersectObjects(hall,false)[0];
    assert.ok(hit&&Math.abs(hit.point.z-z)<15.46,'greenhouse inset missing');
  }
  dispose(hall);
  const bridge=build(compact,canal);
  console.log({compact,backs,...checkBridge(bridge)});
  dispose(bridge);
}
material.dispose();
