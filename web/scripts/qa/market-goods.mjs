// node --single-threaded scripts/qa/market-goods.mjs (Node 24+, CPU only)
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { Box3,Mesh,Raycaster,Vector3 } from 'three';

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
const {marketPaint,FABRIC,LAMP}=await load('marketCraft');
const {MarketShell}=await load('marketShell');
const {STALLS,MARKET,marketRoof,hitsMarket}=await load('marketLayout');
const {stall}=await load('marketStalls');
const material=marketPaint();
const kind=(pigment,i)=>pigment.array[i*4+3];
const mm=value=>Math.round(value*1000);

// Use the indexed connected components of the actual filtered batch. No
// authored radius or nominal centre is used to infer the contact height.
function checkFood(cart,mesh,stats) {
  if(cart.stock!=='fruit' && cart.stock!=='loaves')return;
  const {geometry:g}=mesh,{position,pigment}=g.attributes;
  const ids=g.index.array,neighbours=new Map();
  for(let j=0;j<ids.length;j+=3) {
    for(let k=0;k<3;k++){
      const a=ids[j+k],b=ids[j+(k+1)%3];
      if(!neighbours.has(a))neighbours.set(a,new Set());
      neighbours.get(a).add(b);
      if(!neighbours.has(b))neighbours.set(b,new Set());
      neighbours.get(b).add(a);
    }
  }
  const bread=cart.stock==='loaves',f=-Math.sign(cart.z),covered=new Set(),foods=[];
  const ray=new Raycaster(),down=new Vector3(0,-1,0);
  for(const key of neighbours.keys()){
    if(covered.has(key))continue;
    const box=new Box3(),component=new Set([key]);
    for(const i of component){
      covered.add(i);
      box.expandByPoint(new Vector3().fromBufferAttribute(position,i));
      for(const k of neighbours.get(i))component.add(k);
    }
    const p=box.getCenter(new Vector3()),span=box.getSize(new Vector3());
    const u=Math.abs(p.x-cart.x);
    if(u<.92 || u>2.24 || Math.abs((p.z-cart.z)*f-1.16)>.31 || p.y<1.25 || p.y>1.75)continue;
    if(component.size<10)continue;
    assert.ok(span.x>.12 && span.x<.21 && span.y>.12 && span.y<.18);
    assert.ok(bread ? span.z>.31 && span.z<.36 : span.z>.12 && span.z<.16);
    for(const other of foods)assert.ok(!box.intersectsBox(other),'overlapping produce');
    foods.push(box);
    ray.set(p,down);
    const bed=ray.intersectObject(mesh,false).find(h=>kind(pigment,h.face.a)===FABRIC);
    assert.ok(bed,'missing tray');
    const gap=Math.abs(bed.point.y-box.min.y);
    assert.ok(gap<.001,'unsupported goods');
    stats.gap=Math.max(stats.gap,gap);
    const name=bread?'loaf':'fruit';
    stats[name]=Math.max(stats[name],mm(span.z));
  }
  assert.equal(foods.length,bread?6:stats.compact?12:16);
  stats.items+=foods.length;
}

function inspect(cart,mesh,stats) {
  const g=mesh.geometry,{position:p,normal,pigment}=g.attributes;
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),n=new Vector3();
  for(let i=0;i<g.index.count;i+=3){
    a.fromBufferAttribute(p,g.index.getX(i));
    b.fromBufferAttribute(p,g.index.getX(i+1));
    c.fromBufferAttribute(p,g.index.getX(i+2));
    n.fromBufferAttribute(normal,g.index.getX(i));
    assert.ok(n.length()>.99 && b.sub(a).cross(c.sub(a)).lengthSq()>1e-12,'degenerate surface');
  }
  const f=-Math.sign(cart.z),cloth=new Set(),fold=new Set(),lamps=[new Map(),new Map()];
  for(let i=0;i<p.count;i++){
    const u=p.getX(i)-cart.x,y=p.getY(i),d=(p.getZ(i)-cart.z)*f;
    const x=p.getX(i)+MARKET.x,z=p.getZ(i)+MARKET.z;
    if(y>1.115 && y<2.2 && Math.abs(u)<2.5 && Math.abs(d-1.16)<.63) {
      assert.ok(hitsMarket(x,z,.01) && marketRoof(x,z,.01)>=y+MARKET.y-.001,'counter clearance');
    }
    if(kind(pigment,i)===FABRIC && y>3.61 && Math.abs(d)<2.68 && Math.abs(u)<3.431){
      cloth.add(pigment.array[4*i]*65536+pigment.array[4*i+1]*256+pigment.array[4*i+2]);
      if(Math.abs(d-1.54)<.002)fold.add(mm(y));
    }
    if(kind(pigment,i)!==LAMP || Math.abs(Math.abs(u)-2.36)>.25 || Math.abs(d-1.875)>.25)continue;
    const lamp=lamps[u>0?1:0],lum=mm(.2126*pigment.getX(i)+.7152*pigment.getY(i)+.0722*pigment.getZ(i));
    const row=lamp.get(lum)??[];
    assert.ok(pigment.getX(i)>pigment.getY(i)&&pigment.getY(i)>pigment.getZ(i));
    row.push(y);
    lamp.set(lum,row);
  }
  assert.ok(cloth.size>=5 && fold.size>=4,'flat awning');
  for(const [i,lamp] of lamps.entries()){
    const gradient=[...lamp].sort(([a],[b])=>a-b);
    assert.equal(gradient.length,3);
    assert.ok(gradient[2][0]>gradient[0][0]*3);
    for(let j=1;j<3;j++){
      assert.ok(Math.min(...gradient[j][1])>Math.min(...gradient[j-1][1]));
      assert.ok(Math.max(...gradient[j][1])<Math.max(...gradient[j-1][1]));
    }
    const x=cart.x+(i?2.36:-2.36);
    const from=new Vector3(x,1.61,cart.z+f*4.66);
    const aim=new Vector3(x,3,cart.z+f*1.875);
    const ray=new Raycaster(from,aim.clone().sub(from).normalize(),0,from.distanceTo(aim));
    const hit=ray.intersectObject(mesh,false)[0];
    assert.ok(hit&&kind(pigment,hit.face.a)===LAMP,'hidden shade');
    stats.lamps++;
  }
  checkFood(cart,mesh,stats);
}

for(const compact of [true,false]) {
  const stats={compact,items:0,fruit:0,loaf:0,gap:0,lamps:0,triangles:0,vertices:0};
  for(const cart of STALLS) {
    const shell=new MarketShell(compact);
    stall(shell,cart);
    const mesh=new Mesh(shell.finish(),material);
    inspect(cart,mesh,stats);
    stats.triangles+=mesh.geometry.index.count/3;
    stats.vertices+=mesh.geometry.attributes.position.count;
    mesh.geometry.dispose();
  }
  assert.equal(stats.lamps,28);
  assert.ok(stats.triangles<=(compact?16952:19232));
  assert.ok(stats.vertices<=(compact?35844:41204));
  console.log({...stats,gap:mm(stats.gap),units:'mm'});
}
material.dispose();
