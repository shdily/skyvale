// CPU-only, Node 24. Run in web with node --single-threaded scripts/qa/meadow-root-seating.mjs [continent-height.bin].
// Pass the production atlas for faster setup. Without it use the same procedural terrain sampler.
// Measure all candidate seeds, even excluded or frustum-culled plants, with fully open ribbons.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const src = new URL('../../src/',import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) specifier = new URL(specifier.slice(2),src).href;
    if (/^(\.{1,2}\/|file:)/.test(specifier)) {
      const url = new URL(specifier,context.parentURL);
      for (const suffix of ['.ts','/index.ts']) {
        if (existsSync(fileURLToPath(url)+suffix)) return {url:url.href+suffix,shortCircuit:true};
      }
    }
    return next(specifier,context);
  },
  load(url,context,next) {
    if (!url.endsWith('.ts')) return next(url,context);
    let source=readFileSync(new URL(url),'utf8');
    // Expose the renderer's private deck cut for this process only.
    if (url.endsWith('/macroTerrain.ts')) source+='\nexport {visualContinentHeight};';
    return {format:'module',source:stripTypeScriptTypes(source,{mode:'transform'}),shortCircuit:true};
  },
});
const load = file=>import(new URL('world/render/'+file+'.ts',src));
const {terrainPlane}=await load('terrainPlane');
const {terrainSampler,gridSampler,onHarborDeck}=await load('terrainSampler');
const {TERRAIN_W,TERRAIN_D,TERRAIN_CX,GROVE_BYTES}=await load('terrainAtlas');
const {unpackTerrain}=await load('terrainPacket');
const {continentAxes,visualContinentHeight,sampleContinentHeight,WATER_LEVEL}=await load('macroTerrain');
const {preparePainterlyGrass}=await load('painterly/grass');
const {painterlyAir}=await load('painterly/air');
const {paintedGround}=await load('painterly/ground');
const {MEADOW_TURF}=await load('painterly/meadowTurf');
const {worldUniforms,setWorldWind,sampleWorldWind,setGroundMotion}=await load('painterly/worldUniforms');

const f=Math.fround;
const views=[[74,124],[18,54],[183,91],[203,217],[411,-43],[576,-146],[-97,9]];
const atlas=process.argv[2] && unpackTerrain(Uint8Array.from(readFileSync(process.argv[2])).buffer,GROVE_BYTES);
if (process.argv[2]) assert.ok(atlas,'Invalid terrain packet');
function terrain(compact) {
  const {xs,zs}=continentAxes(compact);
  let heights;
  if (atlas) {
    const counts=new Uint32Array(atlas,0,2);
    assert.equal(counts[Number(compact)],xs.length*zs.length);
    heights=new Float32Array(atlas,8+4*512*512+(compact?counts[0]*4:0),xs.length*zs.length);
    for (let k=0;k<heights.length;k+=331) {
      if (Number.isFinite(heights[k])) assert.equal(heights[k],f(visualContinentHeight(xs[k%xs.length],zs[Math.floor(k/xs.length)])),'Outdated atlas');
    }
  }
  return terrainPlane(TERRAIN_W,TERRAIN_D,xs,zs,heights,visualContinentHeight);
}
function assemble(mesh) {
  const shader={...THREE.ShaderLib.lambert,uniforms:{}};
  mesh.material.onBeforeCompile(shader,null);
  return shader;
}
function axis(p,origin,offset,lookup,map) {
  const bin=Math.max(0,Math.min(map.w-1,Math.floor(f(f(p-origin)*f(map.z)))));
  const i=4*(bin+offset);
  const side=Number(p>=lookup[i+2] && lookup[i+3]>lookup[i+2]);
  const span=f(lookup[i+2+side]-lookup[i+1+side]);
  return [lookup[i]+side,Math.max(0,Math.min(1,f(f(p-lookup[i+1+side])/span))),span];
}

// Simulate the shader with Float32 inputs, then independently sample the original
// geometry at five positions across the contact edge. Normal components are
// checked against the mesh, including interpolation across the two grid diagonals.
function seating(geo,surface,cpu) {
  const {tAxes,tCells,tMeadowNormals,uAxisMap}=surface;
  const A=tAxes.value.image.data,H=tCells.value.image.data,N=tMeadowNormals.value.image.data,m=uAxisMap.value;
  const {widthSegments:cols,heightSegments:rows}=geo.parameters;
  const pos=geo.attributes.position, normal=geo.attributes.normal;
  assert.equal(N,normal.array);
  assert.equal(tMeadowNormals.value.internalFormat,'RGB32F');
  assert.equal(tMeadowNormals.value.minFilter,THREE.NearestFilter);
  const channel=['getX','getY','getZ'].map(component=>gridSampler(cols,rows,{
    getX:i=>pos.getX(i),getZ:i=>pos.getZ(i),getY:i=>normal[component](i),
  },()=>NaN));
  const report={roots:0,samples:0,shortened:0,maxMetres:0,maxNormalComponent:0,oldMaxMetres:0};
  const ends=new Float64Array(12);
  function check(x,z,dx,dz,stem) {
    const [i,u,w]=axis(x,m.x,0,A,m),[j,v,d]=axis(z,m.y,m.w,A,m);
    const k=4*(i+j*cols),s=cols+1,p=i+j*s,upper=f(u+v)>1;
    const y=upper
      ? f(f(f(H[k+1]*f(1-v))+f(H[k+2]*f(1-u)))+f(H[k+3]*f(f(u+v)-1)))
      : f(f(f(H[k]*f(f(1-u)-v))+f(H[k+1]*u))+f(H[k+2]*v));
    const du=f(dx/w), dv=f(dz/d);
    const bound=(room,rate)=>f(f(f(.998)*room)/Math.max(1e-8,Math.abs(rate)));
    const limit=Math.min(1,bound(upper?f(1-u):u,du),bound(upper?f(1-v):v,dv),
      bound(Math.abs(f(f(1-u)-v)),f(du+dv)));
    report.roots++;
    if (limit<1) report.shortened++;
    for (let e=0;e<2;e++) {
      const sign=e?1:-1, base=6*e;
      const ex=f(x+sign*f(dx*limit)),ez=f(z+sign*f(dz*limit));
      const a=f(f(ex-x)/w),b=f(f(ez-z)/d);
      const dhx=f(upper?H[k+3]-H[k+2]:H[k+1]-H[k]),dhz=f(upper?H[k+3]-H[k+1]:H[k+2]-H[k]);
      ends[base]=ex;
      ends[base+1]=f(y+f(f(a*dhx)+f(b*dhz)));
      ends[base+2]=ez;
      const east=upper?f(1-f(v+b)):f(u+a),south=upper?f(1-f(u+a)):f(v+b);
      const corner=upper?p+s+1:p;
      for(let c=0;c<3;c++) ends[base+3+c]=f(f(f(N[3*corner+c]*f(f(1-east)-south))
        +f(N[3*(p+1)+c]*east))+f(N[3*(p+s)+c]*south));
      report.oldMaxMetres=Math.max(report.oldMaxMetres,Math.abs(y-(stem?.015:.05)-cpu(f(x+sign*dx),f(z+sign*dz))));
    }
    for (let q=0;q<=4;q++) {
      const mix=i=>(ends[i]*(4-q)+ends[i+6]*q)*.25;
      const X=mix(0),Y=mix(1),Z=mix(2);
      const error=Math.abs(Y-cpu(X,Z));
      if (!(error<.001)) throw Error('Contact error '+error+' at '+[X,Y,Z]);
      report.samples++;
      report.maxMetres=Math.max(report.maxMetres,error);
      for(let c=0;c<3;c++) report.maxNormalComponent=Math.max(report.maxNormalComponent,Math.abs(mix(3+c)-channel[c](X,Z)));
    }
  }
  return {report,check};
}

function checkTile(shader,cx,cz,check) {
  const {tRoots,uRootCount,uTile,uSize}=shader.uniforms, tile=uTile.value.x, seeds=tRoots.value.image.data;
  const wrap=(v,eye)=>{
    const local=f(v*tile);
    return f(local+tile*Math.floor(f(f(f(eye-local)/tile)+.5)));
  };
  for (let k=0;k<4*uRootCount.value;k+=4) {
    const x=wrap(seeds[k],cx),z=wrap(seeds[k+1],cz);
    const seed=seeds[k+2],dist=Math.hypot(cx-x,cz-z);
    const len=Math.hypot(cx-x+.0001,cz-z+.0001);
    const sx=-(cz-z+.0001)/len, sz=(cx-x+.0001)/len;
    let dx=sx,dz=sz,width=.007;
    if (uSize) {
      const ox=-Math.sin(seed*18.85),oz=Math.cos(seed*18.85);
      const sign=Math.sign(ox*sx+oz*sz+.0001);
      dx=.4*ox*sign+.6*sx;
      dz=.4*oz*sign+.6*sz;
      width=uSize.value.x*(.7+.6*seed)*(1+dist*uSize.value.z);
    }
    const r=width/Math.hypot(dx,dz);
    check(x,z,f(dx*r),f(dz*r),!uSize);
  }
}

const air=painterlyAir(),shared=worldUniforms();
const sample=new THREE.Vector3();
setWorldWind(3,4,2,.8);
setGroundMotion(7,2,1.4,.85,74,124);
assert.deepEqual(sampleWorldWind(sample).toArray(),[1.2,0,1.6]);
assert.deepEqual(shared.uGroundMotion.value.toArray(),[7,1.4,2,.85]);
for (const compact of [false,true]) {
  const geo=terrain(compact);
  const cpu=terrainSampler(geo,sampleContinentHeight);
  const heightAt=(x,z)=>onHarborDeck(x,z)?WATER_LEVEL+1.68:cpu(x,z);
  const land=new THREE.Group();
  const ground=new THREE.Mesh(geo,paintedGround(new THREE.DataTexture(),TERRAIN_CX,TERRAIN_W,TERRAIN_D,WATER_LEVEL));
  land.add(ground);
  preparePainterlyGrass(air,land,heightAt).bake({heightAt});
  const field=land.getObjectByName('painterly-grass'), surface=ground.material.userData.painterlyGround.texture.userData.surfaceUniforms;
  const {check,report}=seating(geo,surface,cpu);
  const rootShaders=[],meshes=[];
  assert.ok(assemble(ground).fragmentShader.includes(MEADOW_TURF));
  field.traverse(mesh=>{
    if (!mesh.isMesh) return;
    meshes.push(mesh);
    const shader=assemble(mesh);
    assert.ok(shader.vertexShader.includes('meadowHeight(gW)'));
    if (!shader.uniforms.uRootCount || mesh.name==='flower-heads') return;
    assert.ok(shader.vertexShader.includes('meadowBase(vec3(gW.x,gGround.r,gW.y)'));
    assert.ok(shader.fragmentShader.includes(MEADOW_TURF));
    assert.ok(shader.fragmentShader.includes('litPlant('));
    for(const key of ['uGroundOrigin','uGroundMotion','uWind','uWetnessAmount','uHighland'])
      assert.equal(shader.uniforms[key],shared[key]);
    assert.equal(shader.uniforms.tMeadowNormals,surface.tMeadowNormals);
    rootShaders.push(shader);
  });
  assert.deepEqual(rootShaders.map(s=>s.uniforms.uRootCount.value),[110000,150000,250000]);
  const budget=[];
  const camera=new THREE.PerspectiveCamera(55,16/9,.1,1400);
  for(const [cx,cz] of views) {
    const cy=cpu(cx,cz)+2.2;
    camera.position.set(cx,cy,cz);
    camera.lookAt(cx,cy-1.6,cz-12);
    camera.updateMatrixWorld(true);
    for (const shader of rootShaders) checkTile(shader,cx,cz,check);
    let grass=0,total=0;
    for (const mesh of meshes) {
      mesh.onBeforeRender(null,null,camera);
      const triangles=mesh.geometry.instanceCount*mesh.geometry.index.count/3;
      total+=triangles;
      if (mesh.material.customProgramCacheKey()==='painterly-grass') grass+=triangles;
    }
    assert.ok(grass>0 && grass<=1500000);
    budget.push({cx,cz,grass,total});
  }
  assert.equal(report.roots,510000*views.length);
  assert.equal(report.samples,report.roots*5);
  assert.ok(report.maxNormalComponent<.001);
  assert.ok(report.oldMaxMetres>.05);
  console.log(JSON.stringify({compact,vertices:geo.attributes.position.count,...report,budget}));
  for (const mesh of [...meshes,ground]) {mesh.geometry.dispose();mesh.material.dispose();}
}
