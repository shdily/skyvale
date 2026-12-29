// node --no-warnings --single-threaded --v8-pool-size=1 scripts/qa/cut-stone-bevel.mjs
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import * as T from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next){
    if(!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href)))return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next){
    if(!url.startsWith(src.href))return next(url,context);
    const text=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const {cutStoneArchGeometry,createCutStone}=await import('@/world/render/painterly/cutStone');

// Reconstruct the pre-bevel intrados, extrados, crown and both applied mouldings.
function* reference(r,width,depth,profile,n=13) {
  const center=profile==='round'?0:r*.35;
  const count=center?Math.max(profile==='vista'?8:5,Math.ceil(r*1.45)):n;
  for(const side of center?[-1,1]:[1])for(let i=0;i<count;i++){
    const seed=((i*37+(center?(side+1)*9:9))%53)/53;
    const key=center?i===count-1:i===Math.floor(count/2);
    const inner=r+center-width*.5,outer=r+center+width*(key?(center?.65:.68):.5);
    const z=depth*(key?.57:.5)+seed*.018;
    function face(lo,hi,d){
      function point(rad,j){
        const angle=(center?Math.acos(center/rad):Math.PI)*j/count;
        return new T.Vector3(side*(rad*Math.cos(angle)-center),rad*Math.sin(angle),d);
      }
      const a=side<0?i:i+1,b=side<0?i+1:i;
      return [point(lo,a),point(lo,b),point(hi,b),point(hi,a)];
    }
    yield [face(inner,outer,z),seed];
    if(profile==='lunar')yield [face(inner-.165,inner,z+.094),.86];
    if(profile==='vista')yield [face(outer,outer+width*(key?.36:.23),z+.095),.91];
  }
}

const cases=[
  [3.8,.66,1.24,'round'],[4.8,.74,1.3,'round',15],[2.5,.8,1.38,'pointed'],
  [4.42,1.12,1.52,'pointed'],[5.72,1.12,1.66,'pointed'],[7.22,.12,.18,'pointed'],
  [7.65,.34,.48,'pointed'],[9.16,.34,1.58,'pointed'],[9.5,1.04,1.30,'pointed'],
  [9.5,1.18,1.36,'lunar'],[3.2,.83,1.29,'vista'],[11,.83,1.29,'vista'],
];
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' != '+b);
let blocks=0,triangles=0,bytes=0,maxError=0,minFacing=1;
for(const args of cases){
  const g=cutStoneArchGeometry(...args),{position,normal,uv,cutSize}=g.attributes;
  const originals=[...reference(...args)];
  assert.ok(g.index && g.index.array instanceof Uint16Array);
  assert.equal(g.index.count,originals.length*84);
  assert.equal(position.count,originals.length*40);
  const at=(attr,i)=>new T.Vector3().fromBufferAttribute(attr,i);
  for(const [block,[f,seed]] of originals.entries()){
    const base=block*40,z=f[0].z,edge=new Map();
    const lengths=f.map((p,j)=>p.distanceTo(f[(j+1)%4]));
    const w=(lengths[0]+lengths[2])*.5,h=(lengths[1]+lengths[3])*.5;
    for(let j=0;j<4;j++){
      const p=at(position,base+8+j*8);
      maxError=Math.max(maxError,Math.hypot(p.x-f[j].x,p.y-f[j].y));
      assert.ok(p.z>z*.75 && p.z<z);
      close(position.getZ(base+2*j),z);
      close(position.getZ(base+2*j+1),-z);
    }
    for(let i=base;i<base+40;i++){
      const p=at(position,i),n=at(normal,i),wall=i>=base+8 && (i-base)%8>=4;
      const size=at(cutSize,i),u=uv.getX(i),v=uv.getY(i);
      assert.ok(u>=0 && u<=1 && v>=0 && v<=1 && Math.abs(p.z)<=z+1e-5);
      close(n.length(),1);
      if(!wall && i>=base+8)assert.ok(Math.abs(n.z)>.1 && Math.abs(n.z)<.8);
      close(size.z,seed);
      close(size.x,wall?lengths[Math.floor((i-base-8)/8)]:w);
      close(size.y,wall?2*z:h);
      // No inward projection into the original playable passage.
      for(let j=0;j<4;j++){
        const a=f[j],b=f[(j+1)%4];
        assert.ok((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)>-1e-5);
      }
    }
    // Weld coincident UV splits. Every triangle edge needs one reverse twin.
    for(let t=block*84;t<(block+1)*84;t+=3){
      const ids=[0,1,2].map(j=>g.index.getX(t+j));
      const p=ids.map(i=>at(position,i)),normalT=T.Triangle.getNormal(...p,new T.Vector3());
      for(const [j,i] of ids.entries()){
        assert.ok(i>=base && i<base+40);
        minFacing=Math.min(minFacing,normalT.dot(at(normal,i)));
        const a=p[j].toArray().join(','),b=p[(j+1)%3].toArray().join(',');
        const id=a<b?a+'/'+b:b+'/'+a;
        const item=edge.get(id)??{count:0,balance:0};
        item.count++;item.balance+=a<b?1:-1;
        edge.set(id,item);
      }
    }
    for(const e of edge.values())assert.ok(e.count===2 && e.balance===0);
  }
  blocks+=originals.length;
  triangles+=g.index.count/3;
  bytes+=Object.values(g.attributes).reduce((s,a)=>s+a.array.byteLength,g.index.array.byteLength);
  const copy=g.clone().translate(3,0,0),batch=mergeGeometries([g,copy]);
  assert.equal(batch.attributes.cutSize.count,2*position.count);
  assert.equal(batch.index.count,2*g.index.count);
  batch.dispose();copy.dispose();g.dispose();
}
assert.ok(minFacing>.2 && maxError<1e-5);
assert.ok(bytes<=1928*blocks);
for(const surface of ['arch','moonArch']){
  const stone=createCutStone('#ad957b',surface),shader={...T.ShaderLib.lambert,uniforms:{}};
  stone.onBeforeCompile(shader,{});
  assert.match(shader.vertexShader,/vCutSize = cutSize/);
  assert.match(shader.fragmentShader,/lampsOnFace\(vWorld,n\)/);
  stone.dispose();
}
console.log({arches:cases.length,blocks,triangles,bytesPerBlock:bytes/blocks,maxError,minFacing});
