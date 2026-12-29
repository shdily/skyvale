// From web/: node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/sanctum-windows.mjs
import assert from 'node:assert/strict';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import * as T from 'three';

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
    const code=readFileSync(new URL(url),'utf8');
    const source=url.endsWith('.json')?'export default '+code:stripTypeScriptTypes(code,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const load=n=>import('@/world/render/'+n);
const {RoyalCity}=await load('RoyalCity');
const {CASTLE,hitsHighCastle,highCastleFloor}=await load('highCastleLayout');
const {SANCTUM,ROYAL_PAVING}=await load('royalParcels');
const {royalClearance}=await load('royalClearance');
const {ceremonialHall}=await load('royalHalls');
const {Craft,LAMP,STONE}=await load('marketCraft');
const rear=SANCTUM.z-SANCTUM.d/2-.65;
const name='\u738b\u90fd\u00b7\u661f\u8f89\u5723\u5802';
const close=(a,b)=>assert(Math.abs(a-b)<1e-4,a+' != '+b);

// Query the actual north alley from both sides of the wall. Broad-phase
// culling is per triangle, including tree leaves in the adjacent plots.
function alley(group,hall){
  const faces=[];
  let nearest=-Infinity,masonry=0,calls=0;
  for(const o of group.children){
    const g=o.geometry,{position:p,pigment:ink}=g.attributes,index=g.index.array;
    const tree=o.name.endsWith('\u6797\u836b');
    if(!tree)calls++;
    const corners=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
    for(let i=0;i<index.length;i+=3){
      const k=index[i]*4,kind=ink.array[k+3];
      if(!tree&&(kind<9||kind>13))masonry++;
      const [a,b,c]=corners;
      for(let j=0;j<3;j++)corners[j].fromBufferAttribute(p,index[i+j]).applyMatrix4(o.matrixWorld);
      if(Math.max(a.x,b.x,c.x)<-19 || Math.min(a.x,b.x,c.x)>19)continue;
      if(Math.min(a.z,b.z,c.z)>rear+2.35 || Math.max(a.z,b.z,c.z)<rear-7.31)continue;
      if(tree){
        nearest=Math.max(nearest,a.z,b.z,c.z);
        if(Math.min(a.z,b.z,c.z)>rear)continue;
      }
      faces.push({o,kind,tint:ink.array.slice(k,k+4).join('/'),v:corners.map(v=>v.clone()),
        loX:Math.min(a.x,b.x,c.x),hiX:Math.max(a.x,b.x,c.x),
        loY:Math.min(a.y,b.y,c.y),hiY:Math.max(a.y,b.y,c.y)});
    }
  }
  const r=new T.Ray(),point=new T.Vector3();
  const ray=(x,y,inside=false,onlyHall=false)=>{
    const sign=inside?-1:1;
    r.origin.set(x,y,rear+(inside?2.34:-4));
    r.direction.set(0,0,sign);
    let hit,z=sign*Infinity;
    for(const f of faces){
      if(!f.o.visible || (onlyHall&&!hall.includes(f.o)))continue;
      if(x<f.loX || x>f.hiX || y<f.loY || y>f.hiY)continue;
      if(r.intersectTriangle(...f.v,false,point) && sign*(point.z-z)<0){
        hit=f; z=point.z;
      }
    }
    assert(hit,'missing facade '+[x,y,inside]);
    return {hit,z};
  };
  // Test from eye height near the north parapet. Two panes lie behind
  // a crown, so also check the sightline from the adjoining window bay.
  const eye=(x,y,z,offset=0)=>{
    const level=ROYAL_PAVING+1.65;
    close(highCastleFloor(CASTLE.x+x+offset,CASTLE.z+rear-7.3),CASTLE.y+ROYAL_PAVING);
    assert(!hitsHighCastle(CASTLE.x+x+offset,CASTLE.z+rear-7.3,.34));
    r.origin.set(x+offset,level,rear-7.3);
    r.direction.set(-offset,y-level,z-r.origin.z).normalize();
    let hit;
    for(const f of faces){
      if(!f.o.visible || Math.max(x,x+offset)<f.loX || Math.min(x,x+offset)>f.hiX || level>f.hiY || y+.01<f.loY)continue;
      if(r.intersectTriangle(...f.v,false,point) && point.z<z+.002 && (!hit||point.z<hit.z)){
        hit={f,z:point.z};
      }
    }
    return hit?.f;
  };
  return {ray,eye,masonry,calls,nearest};
}
function checkNewFaces(compact){
  const w={compact,body:new Craft(compact),detail:new Craft(compact)};
  ceremonialHall(w,SANCTUM);
  // The earlier hall ends with the altar. Verify every new triangle,
  // including the returns hidden behind the original wall plane.
  let extra=0,projection=0;
  for(const [batch,old] of [[w.body,compact?3940:4168],[w.detail,compact?1436:1532]]){
    const g=batch.finish(),{position:p,normal:n}=g.attributes;
    const index=g.index.array;
    assert(index.length>3*old);
    const tri=new T.Triangle(),normal=new T.Vector3();
    for(let i=3*old;i<index.length;i+=3){
      extra++;
      for(const [j,v] of [tri.a,tri.b,tri.c].entries()){
        v.fromBufferAttribute(p,index[i+j]);
        assert(royalClearance(v.x,v.z,0,false,v.y)>=v.y && v.z<=rear+.012);
        projection=Math.max(projection,rear-v.z);
      }
      assert(tri.getArea()>1e-6,'collapsed stone');
      const a=normal.fromBufferAttribute(n,index[i]);
      assert(Math.abs(a.length()-1)<.012 && a.dot(tri.getNormal(new T.Vector3()))>.5,'inverted face');
    }
    g.dispose();
  }
  assert(extra<=1350 && projection<.28 && projection>.25);
  return {extra,projection};
}

for(const compact of [false,true]){
  const city=new RoyalCity(compact),group=new T.Group();
  for(const _ of city.assemble(group,compact))void _;
  try{
    city.update(0,new T.Vector3(CASTLE.x,CASTLE.y+1.65,CASTLE.z+rear-4));
    group.updateMatrixWorld(true);
    const hall=group.children.filter(o=>o.name.startsWith(name));
    assert.equal(hall.length,2);
    const [structure,relief]=hall;
    assert(structure.visible&&relief.visible);
    assert.equal(structure.material,relief.material);
    const shader={...T.ShaderLib.lambert,uniforms:{}};
    structure.material.onBeforeCompile(shader,{});
    assert.equal(structure.material.side,T.DoubleSide);
    assert(/kind==4\.[\s\S]*?spec=c\*\(\.46\+\.71\*uNight\)/.test(shader.fragmentShader));
    const {extra,projection}=checkNewFaces(compact);
    const {ray,eye,masonry,calls,nearest}=alley(group,hall);
    assert(calls<=28 && masonry<=(compact?145000:185000));
    assert(Number.isFinite(nearest) && rear-nearest-projection>.30,'tree within trim');
    const paints=new Map(),turns=new Set();
    let sites=0,covered=0,trees=0,total=0;
    for(let i=-38;i<=38;i++){
      const x=i/2,wx=x+CASTLE.x;
      const passage=CASTLE.z+rear-1.6;
      close(highCastleFloor(wx,passage),CASTLE.y+ROYAL_PAVING);
      assert(!hitsHighCastle(wx,passage,.34),'alley '+x);
      if(hitsHighCastle(wx,CASTLE.z+rear-4,.34))continue;
      sites++;
      for(let y=1.55;y<SANCTUM.h-.9;y+=1.5){
        const {hit,z}=ray(x,y);
        if(!hall.includes(hit.o)){trees++;continue;}
        total++;
        turns.add(hit);
        paints.set(hit.tint,(paints.get(hit.tint)??0)+1);
        if(z<rear-.01)covered++;
      }
    }
    assert(sites>=60 && trees<140 && total>740,'rear occlusion');
    assert(paints.size>=11 && turns.size>=180 && covered>.5*total);
    assert(Math.max(...paints.values())<.5*total,'one pigment covers more than half the wall');

    const lights=[];
    for(let i=0;i<12;i++)lights.push([4.038*Math.sin(i*Math.PI/6),12+4.038*Math.cos(i*Math.PI/6)]);
    for(const x of [-13.22,-9.42,9.42,13.22])for(const y of [4.82,9.61,13.8])lights.push([x+.56,y]);
    let visible=0,sloped=0;
    for(const [x,y] of lights){
      const inside=ray(x,y,true,true),outside=ray(x,y,false,true);
      assert.equal(inside.hit.kind,LAMP,'interior '+[x,y]);
      assert.equal(outside.hit.tint,inside.hit.tint,'same glass '+[x,y]);
      if(ray(x,y).hit===outside.hit)visible++;
      if(eye(x,y,outside.z)?.tint===outside.hit.tint)sloped++;
      else assert.equal(eye(x,y,outside.z,-Math.sign(x)*4.8)?.tint,outside.hit.tint,'unreachable pane '+[x,y]);
    }
    assert(visible>=22 && sloped>=21,'panes behind trees');
    assert.equal(ray(0,.79).hit.kind,STONE);
    assert(rear-ray(0,1.87).z>.18,'low frieze');
    city.update(0,new T.Vector3(CASTLE.x,CASTLE.y+1.65,CASTLE.z+23));
    assert(structure.visible&&!relief.visible);
    for(const [x,y] of lights)assert.equal(ray(x,y,false,true).hit.kind,LAMP,'lost distant glass');
    console.log({compact,sites,trees,total,covered,paints:paints.size,faces:turns.size,visible,sloped,
      checked:lights.length,extra,masonry,calls,treeGap:+(rear-nearest-projection).toFixed(3)});
  } finally {
    for(const o of group.children)o.geometry.dispose();
    city.dispose();
  }
}
