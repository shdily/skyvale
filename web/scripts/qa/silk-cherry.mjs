// From web/ run node --single-threaded --experimental-transform-types scripts/qa/silk-cherry.mjs
// CPU only. Test the six tree placements in the branch and blossom batches.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(id.startsWith('@/'))id=new URL(id.slice(2),src).href;
    if(ctx.parentURL?.startsWith(src.href) && (id.startsWith('.')||id.startsWith('file:'))) {
      const path=new URL(id,ctx.parentURL);
      if(!/\.\w+$/.test(path.pathname))return {url:path.href+'.ts',shortCircuit:true};
    }
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if(url.startsWith(src.href)&&url.endsWith('.json'))return {
      format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8'),
    };
    return next(url,ctx);
  },
});
const load=name=>import(new URL('world/render/'+name+'.ts',src));

const {WOOD,marketPaint}=await load('marketCraft');
const {ScenicPlan,ScenicBatch}=await load('farScenery');
const {silkCherry}=await load('painterly/silkCherry');
const {FAR_SITES,PAGODA_OFFSET}=await load('../graph/outerRanges');
const site=FAR_SITES.find(s=>s.id==='silk-pagoda');
const plots=[[-12,-7,2,.97],[11,-12,4,1.11],[-9,-21,1,1.28],
  [12,-30,3,1.41],[16,-42,5,1.03],[-16,-39,6,1.47]];
const ground=(x,z)=>site.y+.042*(x-site.x)-.017*(z-site.z);
const plan=new ScenicPlan(site,ground);
for(const [x,z,phase,size] of plots) {
  silkCherry(plan,x,z,phase,size);
  const t=plan.solids.at(-1),y=ground(t.x,t.z);
  assert.ok(Math.hypot(t.x-site.x+x,t.z-site.z+z)<1e-9);
  assert.deepEqual([t.radius,t.top,t.coping.y,t.coping.radius],[.91*size,y+8.8*size,y+3.8*size,4.08*size]);
}
const point=(p,i)=>new THREE.Vector3().fromBufferAttribute(p,i);

// Orthographic front-pair measurements. The mask uses the nearest cutout
// texel and depth at each sample. Pigment shares precede lighting and fog.
function projection(mesh,tree,view,resolution) {
  const geo=mesh.geometry,{position:p,uv}=geo.attributes,ids=geo.index.array;
  const {data,width}=mesh.material.map.image;
  const count=ids.length/6,first=tree*count;
  const vertices=p.count/6,base=vertices*tree;
  const cos=Math.cos(view),sin=Math.sin(view);
  const X=new Float32Array(vertices),Y=new Float32Array(vertices),Z=new Float32Array(vertices);
  for(let j=0;j<vertices;j++) {X[j]=p.getX(base+j)*cos-p.getZ(base+j)*sin;Y[j]=p.getY(base+j);Z[j]=p.getX(base+j)*sin+p.getZ(base+j)*cos;}
  const x0=Math.min(...X),y0=Math.min(...Y),scale=(resolution-1)/(Math.max(...X)-x0);
  const W=resolution,H=Math.ceil((Math.max(...Y)-y0)*scale)+1;
  const cover=new Uint8Array(W*H),colors=new Uint8Array(W*H),nearest=new Float32Array(W*H).fill(-Infinity);
  for(let j=0;j<vertices;j++){X[j]=(X[j]-x0)*scale;Y[j]=(Y[j]-y0)*scale;}
  for(let h=first;h<first+count;h+=3) {
    const a=ids[h]-base,b=ids[h+1]-base,c=ids[h+2]-base;
    const dx=X[b]-X[a],dy=Y[b]-Y[a],ex=X[c]-X[a],ey=Y[c]-Y[a],det=dx*ey-dy*ex;
    if(Math.abs(det)<.0001)continue;
    const minX=Math.ceil(Math.min(X[a],X[b],X[c])),maxX=Math.floor(Math.max(X[a],X[b],X[c]));
    const minY=Math.ceil(Math.min(Y[a],Y[b],Y[c])),maxY=Math.floor(Math.max(Y[a],Y[b],Y[c]));
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++) {
      const j=y*W+x;
      const u=((x-X[a])*ey-(y-Y[a])*ex)/det,v=((y-Y[a])*dx-(x-X[a])*dy)/det;
      if(u<0||v<0||u+v>1)continue;
      const z=Z[a]*(1-u-v)+Z[b]*u+Z[c]*v;
      if(z<=nearest[j])continue;
      const s=Math.floor((u*uv.getX(b+base)+v*uv.getX(c+base)+(1-u-v)*uv.getX(a+base))*width);
      const t=Math.floor((u*uv.getY(b+base)+v*uv.getY(c+base)+(1-u-v)*uv.getY(a+base))*width);
      const k=(t*width+s)*4;
      if(s<width&&t<width&&data[k+3]>mesh.material.alphaTest*255){cover[j]=1;colors[j]=data[k+1];nearest[j]=z;}
    }
  }
  let covered=0,warm=0,cold=0,interior=0,sky=0,top=[];
  for(let x=0;x<W;x++) {
    let mn=H,mx=-1,fill=0;
    for(let y=0;y<H;y++)if(cover[y*W+x]){
      const color=colors[y*W+x];
      if(color>194)warm++;
      if(color<72)cold++;
      mn=Math.min(mn,y);mx=y;covered++;fill++;
    }
    if(mx>=0){interior+=mx-mn+1;sky+=mx-mn+1-fill;top.push(mx);}
  }
  // Five-column mean of the indentation between neighbouring shoulders.
  const drop=[];
  for(let i=0;i<top.length;i++){
    const span=Math.round(.13*W),hi=Math.max(...top.slice(Math.max(i-span,0),i+1)),lo=Math.max(...top.slice(i,i+span+1));drop.push((Math.min(hi,lo)-top[i])/H);
  }
  const averages=[];
  for(let x=0;x<drop.length-5;x++)averages.push(drop.slice(x,x+5).reduce((a,b)=>a+b,0)/5);
  const bounds=[0,0];
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    if(x<W*.35||x>=W*.65||y<H*.28||y>=H*.78)continue;
    bounds[0]++; if(!cover[y*W+x])bounds[1]++;
  }
  return [covered/(W*H),sky/interior,Math.max(...averages),bounds[1]/bounds[0],cold/covered,warm/covered].map(n=>Math.round(n*100));
}

function checkMaterial(mesh) {
  const color=mesh.material,depth=mesh.customDepthMaterial;
  assert.equal(color.transparent,false);
  assert.equal(color.alphaTest,depth.alphaTest);
  assert.ok(color.alphaTest>.25&&color.alphaTest<.5);
  assert.equal(color.map,depth.map);
  assert.equal(color.map.colorSpace,THREE.SRGBColorSpace);
  assert.ok(color.map.generateMipmaps && color.map.image.data.byteLength<=256*1024);
  // The stock alpha test runs on the same texture in both passes, and the
  // wind field must displace the very same vertices before projection.
  const programs=[color,depth].map((m,j)=>{
    const {vertexShader,fragmentShader}=j?THREE.ShaderLib.depth:THREE.ShaderLib.lambert;
    const shader={vertexShader,fragmentShader,uniforms:{}};
    m.onBeforeCompile(shader);
    assert.match(shader.fragmentShader,/#include <map_fragment>/);
    assert.match(shader.fragmentShader,/#include <alphatest_fragment>/);
    assert.match(shader.vertexShader,/windField\(roseP.xz\)/);
    assert.doesNotMatch(shader.vertexShader,/cameraPosition.*roseP/);
    return shader;
  });
  for(const key of ['uWind','uCloudDrift','uHighland']) {
    assert.ok(programs[0].uniforms[key]);
    assert.equal(programs[0].uniforms[key],programs[1].uniforms[key]);
  }
  const wind=programs.map(s=>s.vertexShader.match(/vec3 roseP=[\s\S]*?normalMatrix;/)[0]);
  assert.equal(wind[0],wind[1]);
}

let cache;
for(const compact of [true,false]) {
  const paint=marketPaint(),batch=new ScenicBatch(plan,compact,paint);
  const flowers=batch.group.getObjectByName('silk-cherry-grove');
  const fixed=batch.group.getObjectByName(site.id);
  assert.equal(batch.group.children.length,2);
  checkMaterial(flowers);
  cache??=flowers.material.map.image.data;
  assert.equal(flowers.material.map.image.data,cache,'reuse the brush pixels');
  assert.equal(fixed.material,paint);
  assert.equal(flowers.receiveShadow,true);
  let triangles=0,branches=0,groundPetals=0,lamp=Infinity,tower=Infinity;
  for(const mesh of [fixed,flowers]) {
    assert.equal(mesh.castShadow,!compact);
    const g=mesh.geometry,idx=g.index.array,{position:p,normal:n,pigment}=g.attributes;
    triangles+=idx.length/3;
    for(let j=0;j<idx.length;j+=3) {
      const ids=Array.from(idx.slice(j,j+3));
      const tri=new THREE.Triangle(...ids.map(i=>point(p,i)));
      assert.ok(tri.getArea()>1e-8);
      const normal=tri.getNormal(new THREE.Vector3()),sum=new THREE.Vector3();
      for(const id of ids) {
        const v=point(n,id);
        assert.ok(Math.abs(v.length()-1)<.015);
        sum.add(v);
      }
      assert.ok(normal.dot(sum)>0,'inverted triangle');
      if(mesh===fixed) {
        const kind=pigment.getW(ids[0])*255;
        if(kind===WOOD)branches++;
        else {
          assert.equal(kind,0,'no opaque crown or floating opaque petals');
          groundPetals++;
          const q=tri.getMidpoint(new THREE.Vector3());
          assert.ok(Math.abs(q.y-plan.ground(q.x,q.z)-.036)<.005);
        }
      }
      const flat=new THREE.Triangle(...[tri.a,tri.b,tri.c].map(({x,z})=>new THREE.Vector3(x,0,z)));
      const probe=new THREE.Vector3(),hit=probe.clone();
      const gap=(x,z)=>flat.closestPointToPoint(probe.set(x,0,z),hit).distanceTo(probe);
      tower=Math.min(tower,gap(0,-PAGODA_OFFSET)-9.86);
      for(let i=0;i<6;i++)lamp=Math.min(lamp,gap(Math.sign(tri.a.x)*(6.2-.4*i),1-5.88*i)-.76);
    }
  }
  assert.equal(groundPetals,compact?210:588);
  assert.ok(branches>=2400 && lamp>.5 && tower>1.75);
  const baseline=compact?7398:9660;
  assert.ok(triangles<=baseline);
  const {position:p,rose}=flowers.geometry.attributes;
  const sprays=p.count/9;
  assert.equal(sprays,6*8*(compact?11:16));
  for(let j=0;j<p.count;j+=9) {
    const a=point(p,j),b=point(p,j+2),c=point(p,j+6);
    const plane=new THREE.Plane().setFromCoplanarPoints(a,b,c);
    const depth=Math.max(...[1,3,4,5,7].map(i=>Math.abs(plane.distanceToPoint(point(p,j+i)))));
    assert.ok(depth>.08,'curved twig');
    assert.ok(rose.getW(j+7)>rose.getW(j+1)*4,'tip moves more than heel');
  }
  const scores=[];
  for(const width of [120,176,235])for(const tree of [0,1]) {
    const [x,z]=plots[tree];
    const values=projection(flowers,tree,Math.atan2(-x,22-z),width);
    const [cover,gaps,notch,middle,shadow,highlights]=values;
    assert.ok(cover>=28 && gaps>=8 && gaps<25);
    assert.ok(notch>=10 && notch<=20,'scalloped crest at '+width);
    assert.ok(middle>=20 && middle<=48,'open branches');
    assert.ok(shadow>=10 && highlights>=14,'plum and cream pigments');
    scores.push(values);
  }
  const stats=scores[0].map((_,j)=>{
    const seq=scores.map(row=>row[j]);
    return [Math.min(...seq),Math.max(...seq)];
  });
  const before=flowers.position.clone();
  batch.update(0,site.y);
  assert.deepEqual(flowers.position,before);
  batch.update(.8,site.y);
  assert.ok(flowers.position.distanceTo(before)>.001);
  const assets=[fixed.geometry,flowers.geometry,flowers.material,flowers.material.map,flowers.customDepthMaterial];
  const releases=assets.map(()=>0);
  assets.forEach((m,i)=>m.addEventListener('dispose',()=>releases[i]++));
  batch.dispose();
  paint.dispose();
  assert.ok(releases.every(n=>n===1));
  console.log({compact,triangles,delta:triangles-baseline,sprays,branches,groundPetals,
    lamp:+lamp.toFixed(3),tower:+tower.toFixed(3),cover:stats[0],gaps:stats[1],notch:stats[2],
    centreSky:stats[3],plum:stats[4],cream:stats[5]});
}
