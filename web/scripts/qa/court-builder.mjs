// CPU only. From web/ run node --single-threaded scripts/qa/court-builder.mjs [--bench]
// Replay real architectural calls through the pre-optimisation builder.
// Keep the reference independent of render code and compare every byte.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && ctx.parentURL?.startsWith(src.href))) return next(id,ctx);
    const url = id.startsWith('@/') ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next) {
    if (!url.startsWith(src.href)) return next(url,ctx);
    const code=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json') ? 'export default '+code : stripTypeScriptTypes(code,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const { CourtBuilder } = await import('@/world/render/painterly/windStone');
const { WindCity } = await import('@/world/render/WindCity');
const { CrownHorizon } = await import('@/world/render/CrownHorizon');
const { HighCastle } = await import('@/world/render/HighCastle');
const { SkyCapital } = await import('@/world/render/SkyCapital');
const { SkyTrailBeacons } = await import('@/world/render/skyTrailBeacons');
const { tempestHeraldry,summitHeraldry } = await import('@/world/render/citadelHeraldry');
const { sampleContinentHeight } = await import('@/world/render/macroTerrain');
const mat = new THREE.MeshBasicMaterial();

const TAU=Math.PI*2;
const tint=new THREE.Color();
const edgeA=new THREE.Vector3(),edgeB=new THREE.Vector3();

class Reference {
  pos=[];
  normal=[];
  color=[];
  uv=[];
  finish=[];
  idx=[];

  quad(a,b,c,d,color,finish,u=0,v=0,w=1,h=1) {
    const start=this.finish.length;
    tint.set(color);
    edgeA.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    edgeB.set(d[0]-a[0],d[1]-a[1],d[2]-a[2]);
    edgeA.cross(edgeB).normalize();
    for(const p of [a,b,c,d]){
      this.pos.push(p[0],p[1],p[2]);
      this.normal.push(edgeA.x,edgeA.y,edgeA.z);
      this.color.push(tint.r,tint.g,tint.b);
      this.finish.push(finish);
    }
    this.uv.push(u,v,u+w,v,u+w,v+h,u,v+h);
    this.idx.push(start,start+1,start+2,start,start+2,start+3);
  }

  // An upward profile faces out. Moving inwards along the profile caps a ledge.
  lathe(x,y,z,profile,color,finish=0,
        count=16,phase=0,rough=0) {
    const step=TAU/count;
    const point=(i,p)=>{
      const a=phase+step*i;
      const r=Math.max(.001,p[0])*(1+rough*(.58*Math.cos(7*a+.7)+.28*Math.sin(11*a-.52)+.14*Math.sin(3*a+p[1]*.8)));
      return [x+Math.sin(a)*r,y+p[1],z+Math.cos(a)*r];
    };
    const span=step*Math.max(...profile.map(p=>p[0]));
    let course=0;
    for(let j=1;j<profile.length;j++){
      const a=profile[j-1],b=profile[j];
      const rise=Math.hypot(b[0]-a[0],b[1]-a[1]);
      for(let i=0;i<count;i++){
        this.quad(point(i,a),point(i+1,a),point(i+1,b),point(i,b),color,finish,span*i,course,span,rise);
      }
      course+=rise;
    }
  }

  band(x,y,z,r,width,h,color,n=24,finish=2){
    this.lathe(x,y,z,[[r-width,0],[r,0],[r,h],[r-width,h],[r-width,0]],color,finish,n);
  }

  mesh(material,name){
    const g=new THREE.BufferGeometry();
    g.setIndex(this.idx);
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.normal,3));
    g.setAttribute('tint',new THREE.Float32BufferAttribute(this.color,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.setAttribute('aBrush',new THREE.Float32BufferAttribute(this.finish,1));
    g.computeBoundingSphere();
    const mesh=new THREE.Mesh(g,material);
    mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=true;
    return mesh;
  }
}

function compare(a,b) {
  assert.equal(a.name,b.name);
  assert.equal(a.material,b.material);
  assert.equal(a.castShadow,b.castShadow);
  assert.equal(a.receiveShadow,b.receiveShadow);
  const left=a.geometry, right=b.geometry;
  assert.deepEqual(left.boundingSphere,right.boundingSphere);
  assert.deepEqual(Object.keys(left.attributes),Object.keys(right.attributes));
  const bytes = a => Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength);
  for (const key of [...Object.keys(left.attributes),'index']) {
    const raw=key==='index'?left.index:left.attributes[key];
    const ref=key==='index'?right.index:right.attributes[key];
    assert.equal(raw.constructor,ref.constructor);
    assert.equal(raw.array.constructor,ref.array.constructor);
    assert.equal(raw.itemSize,ref.itemSize);
    assert.equal(raw.normalized,ref.normalized);
    assert(bytes(raw).equals(bytes(ref)),a.name+' '+key+' differs');
  }
}

function replay(Type,calls) {
  const b=new Type();
  for (const [key,args] of calls) {
    if (key==='lathe') b.lathe(...args);
    else b.quad(...args);
  }
  return b;
}

// Capture the actual construction order. Record a lathe once, before it
// expands into quads, to give both sides the same original profile.
function record(compact) {
  const builders=new Map(), sets=[];
  let quads=0, reads=0, spins=0, inside=false, parsing=false, maxPalette=0, bytes=0;
  const live=CourtBuilder.prototype, {quad,lathe,mesh}=live;
  const {setStyle}=THREE.Color.prototype;
  const get=b=>{
    if(!builders.has(b)) builders.set(b,[]);
    return builders.get(b);
  };
  THREE.Color.prototype.setStyle=function(...args) {
    if (parsing) reads++;
    return setStyle.apply(this,args);
  };
  live.quad=function(...args) {
    if (!inside) get(this).push(['quad',args]);
    else spins++;
    quads++;
    parsing=true;
    try { return quad.apply(this,args); }
    finally { parsing=false; }
  };
  live.lathe=function(...args) {
    get(this).push(['lathe',args]);
    inside=true;
    try { return lathe.apply(this,args); }
    finally { inside=false; }
  };
  live.mesh=function(...args) {
    const calls=get(this), result=mesh.apply(this,args);
    const old=replay(Reference,calls).mesh(...args);
    try {
      compare(result,old);
      maxPalette=Math.max(maxPalette,this.palette.size);
      for(const a of [...Object.values(result.geometry.attributes),result.geometry.index]) bytes+=a.array.byteLength;
      sets.push(calls);
    } finally { old.geometry.dispose(); }
    return result;
  };
  try {
    new WindCity().dispose();
    new CrownHorizon(compact).dispose();
    const castle=new HighCastle(compact,true);
    try {
      // Stop after the final court. The shops use a separate builder.
      while(!castle.group.getObjectByName('王城·双泉庭')) assert(!castle.assembly.next().done);
    } finally { castle.dispose(); }
    for (const f of [tempestHeraldry,summitHeraldry]) f(mat,sampleContinentHeight,compact).geometry.dispose();
    new SkyTrailBeacons(compact).dispose();
  } finally {
    Object.assign(live,{quad,lathe,mesh});
    THREE.Color.prototype.setStyle=setStyle;
  }
  assert.equal(sets.length,builders.size);
  assert(sets.length>=24 && quads>=65000 && spins>=49000);
  assert(maxPalette<=48 && reads>0 && reads<quads*.01,'repeated parsing of literal colours');
  return {stats:{compact,meshes:sets.length,quads,spins,reads,maxPalette,bytes},sets};
}

// Use six-digit dyes across changes of colour management, CSS literals,
// degenerate and sub-float-width faces. Repeated mesh() must not mutate a
// previously returned buffer, or discard the builder's earlier quads.
function boundaries() {
  const old=new Reference(), now=new CourtBuilder();
  const pair=[old,now], enabled=THREE.ColorManagement.enabled;
  const pos=4096.00002;
  const paint=(c,i=0)=>pair.forEach(b=>b.quad([pos,0,0],[pos+1e-5,.001,0],[pos+1e-5,.001,1],[pos,0,1],c,8,i,-i,.61,-.13));
  const check=()=>{
    const a=now.mesh(mat,'corners'),b=old.mesh(mat,'corners');
    try { compare(a,b); }
    finally { a.geometry.dispose();b.geometry.dispose(); }
  };
  check();
  try {
    for(const flag of [enabled,!enabled,enabled]) {
      THREE.ColorManagement.enabled=flag;
      paint('#92bcd6');paint('#92bcd6');
    }
  } finally { THREE.ColorManagement.enabled=enabled; }
  for(const color of ['red','#728','rgb(120, 98, 76)']) paint(color);
  for(const b of pair) b.quad([2,1,1],[2,1,1],[2,1,1],[2,1,1],'#abcdef',3);
  check();
  for(let i=0;i<128;i++) paint('#'+i.toString(16).padStart(6,'0'));
  assert(now.palette.size<=48);
  const first=now.mesh(mat,'first'), prior=old.mesh(mat,'first');
  const fill=count=>{for(let i=now.vertices/4;i<count;i++)paint('#92bcd6',i);check();};
  for(const count of [255,256,257,16383,16384,16385]) fill(count);
  compare(first,prior);
  first.geometry.dispose();prior.geometry.dispose();
  for(const b of pair) b.band(0,2,4,5,.2,.9,'#369adb',64);
  check();
}

// SkyStone uses its own quad() sink. Compare the final buffers from both
// lathe implementations after custom terrain pigments and normals are applied.
function sky(compact) {
  const digest=()=>{
    const city=new SkyCapital(compact), hash=createHash('sha256');
    let meshes=0, bytes=0;
    try {
      city.group.traverse(m=>{
        if (!m.geometry?.attributes.aBrush) return;
        meshes++;
        for (const attr of [...Object.values(m.geometry.attributes),m.geometry.index]) {
          if (!attr) continue;
          bytes+=attr.array.byteLength;
          hash.update(new Uint8Array(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength));
        }
        hash.update(JSON.stringify(m.geometry.boundingSphere));
      });
    } finally { city.dispose(); }
    return {meshes,bytes,sha:hash.digest('hex')};
  };
  const actual=digest(), {lathe}=CourtBuilder.prototype;
  try {
    CourtBuilder.prototype.lathe=Reference.prototype.lathe;
    assert.deepEqual(digest(),actual);
    assert(actual.meshes>=25);
  } finally { CourtBuilder.prototype.lathe=lathe; }
  return {meshes:actual.meshes,bytes:actual.bytes};
}

function bench(sets) {
  const samples=[[],[]], types=[Reference,CourtBuilder];
  for(let i=0;i<9;i++) for(const k of [i%2,1-i%2]) {
    const start=performance.now();
    for(const calls of sets) replay(types[k],calls).mesh(mat,'court').geometry.dispose();
    if(i>=2) samples[k].push(performance.now()-start);
  }
  // Diagnostic only. Timing varies with other work, byte parity is mandatory.
  const [before,after]=samples.map(values=>+values.sort((a,b)=>a-b)[3].toFixed(2));
  return {before,after};
}
boundaries();
for(const compact of [true,false]) {
  const {stats,sets}=record(compact);
  if (process.argv.includes('--bench')) stats.medianMs=bench(sets);
  stats.sky=sky(compact);
  console.log('CourtBuilder PASS',JSON.stringify(stats));
}
mat.dispose();
