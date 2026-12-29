// CPU only. node --single-threaded --experimental-transform-types scripts/qa-dual-clip.mjs
// Compare actual submitted ranges with an independent walk through the
// surviving terrain triangles. Neither an image nor a GL context is needed.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import * as T from 'three';
registerHooks({resolve(spec, context, next) {
  if (spec.startsWith('@/') || (spec.startsWith('.') && !spec.endsWith('.js') && context.parentURL?.includes('/src/'))) {
    const url=spec.startsWith('@/') ? new URL('../src/'+spec.slice(2),import.meta.url) : new URL(spec,context.parentURL);
    for(const suffix of ['.ts','/index.ts','']) {
      const file=new URL(url.href+suffix);
      if(existsSync(file)) return next(file.href,context);
    }
  }
  return next(spec,context);
}});
const load=file=>import('../src/world/render/'+file+'.ts');
const {MacroContinentTerrain,PineAndCrystalGroves,sampleContinentHeight}=await load('macroTerrain');
const {computeLook}=await load('look');
const {renderedGround}=await load('renderedGround');
const {axisLookup,terrainSampler}=await load('terrainSampler');
const {bindTerrainHorizon}=await load('terrainHorizon');
const {MirrorPass}=await load('mirrorHorizon');
const {GroveDraws}=await load('groveTiles');
const {setPassWindow,resetPassWindow,passClip}=await load('passClip');
const {painterlyAir}=await load('painterly/air');
const {preparePainterlyGrass}=await load('painterly/grass');
const {GroundTravelController}=await load('GroundTravelController');
const {HARBOR_MEADOW}=await load('adventureLocations');

const terrain=new MacroContinentTerrain(computeLook('light','start','rain'),false,false,false);
globalThis.window=Object.assign(new EventTarget(),{matchMedia:()=>({matches:false}),innerWidth:1920,innerHeight:1080});
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const scene=new T.Scene(), eye=new T.PerspectiveCamera(49,16/9,.5,1500);
eye.layers.enable(1);
scene.add(terrain.group);
const height=renderedGround(terrain.group),grove=new PineAndCrystalGroves(false,[],height);
const move=new GroundTravelController({camera:eye,domElement:new EventTarget(),reduceMotion:false,visibleGround:height,
  trunkLimit:(e,b)=>grove.trunkLimit(e,b),groveTop:(x,z,p)=>grove.obstacleTop(x,z,p)});
const grass=preparePainterlyGrass(painterlyAir(),terrain.group,height);
grass.bake({heightAt:height});
bindTerrainHorizon(eye,terrain.group);
const grid=terrain.group.children[0].geometry, pos=grid.attributes.position, index=grid.index.array;
const {widthSegments:cols,heightSegments:rows}=grid.parameters;
const xs=axisLookup(cols,i=>pos.getX(i)), zs=axisLookup(rows,j=>pos.getZ(j*(cols+1)));
const sample=terrainSampler(grid,sampleContinentHeight), sectors=[], plants=[];
scene.traverseVisible(o=>{
  if (!o.isMesh) return;
  if (o.geometry.attributes.position===pos) sectors.push(o);
  if (o.geometry.userData.rootCount) {
    const shader={uniforms:{},vertexShader:'',fragmentShader:''};
    o.material.onBeforeCompile(shader,{});
    plants.push({mesh:o,u:shader.uniforms});
  }
});
assert.equal(plants.length,4);
const matrix=new T.Matrix4(), visible=new T.Frustum(), full=new T.Frustum();
const ray=new T.Ray(), a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3(), d=new T.Vector3();
const contact=new T.Vector3(), ndc=new T.Vector3(), point=new T.Vector3();
let terrainRays=0, plantRays=0, cropChanges=0;
function blocked(from,to,kept) {
  const dx=to.x-from.x, dz=to.z-from.z;
  const depth=ndc.copy(to).applyMatrix4(matrix).z;
  ray.set(from,ray.direction.subVectors(to,from).normalize());
  function hit(i,j,k) {
    if(!ray.intersectTriangle(i,j,k,true,contact)) return false;
    const z=ndc.copy(contact).applyMatrix4(matrix).z;
    return z>=-1 && z<depth-2/65535;
  }
  let i=xs.cell(from.x), j=zs.cell(from.z);
  while(i>=0 && i<cols && j>=0 && j<rows) {
    const id=j*(cols+1)+i;
    if(kept[id]) {
      a.fromBufferAttribute(pos,id); b.fromBufferAttribute(pos,id+cols+1);
      c.fromBufferAttribute(pos,id+cols+2); d.fromBufferAttribute(pos,id+1);
      if(hit(a,b,d) || hit(b,c,d))return true;
    }
    const x=dx ? (xs.axis[i+Number(dx>0)]-from.x)/dx : Infinity;
    const z=dz ? (zs.axis[j+Number(dz>0)]-from.z)/dz : Infinity;
    if(Math.min(x,z)>1)break;
    if(x<=z)i+=Math.sign(dx);
    if(z<=x)j+=Math.sign(dz);
  }
  return false;
}

function scanGround(renderer, camera, multi) {
  const kept=new Uint8Array(pos.count);
  let tris=0,calls=0;
  const draw=(start,count)=>{
    assert.equal(count%6,0);
    if(!count)return;
    tris+=count/3;
    for(let i=start;i<start+count;i+=6) {
      assert.equal(kept[index[i]],0);
      kept[index[i]]=1;
    }
  };
  const ext={multiDrawElementsWEBGL(_mode,counts,first,_type,offsets,begin,n){
    calls++;
    for(let i=0;i<n;i++)draw(offsets[begin+i]/index.BYTES_PER_ELEMENT,counts[first+i]);
  }};
  renderer.extensions={has:()=>multi,get:()=>ext};
  renderer.renderBufferDirect=(_camera,_scene,g)=>{calls++;draw(g.drawRange.start,g.drawRange.count);};
  for(const o of sectors) {
    if(!full.intersectsObject(o))continue;
    const g=o.geometry, range={...g.drawRange};
    const args=[renderer,scene,camera,g,o.material,null];
    o.onBeforeRender(...args);
    if(g.drawRange.count)calls++;
    draw(g.drawRange.start,g.drawRange.count);
    o.onAfterRender(...args);
    assert.deepEqual(g.drawRange,range);
  }
  return {kept,tris,calls};
}

function scanPlants(renderer,camera) {
  return plants.map(({mesh,u})=>{
    const g=mesh.geometry;
    mesh.onBeforeRender(renderer,scene,camera,g,mesh.material,null);
    const n=g.instanceCount;
    const ids=u.tVisibleBlocks.value.image.data.slice(0,Math.ceil(n/64));
    for(let i=1;i<ids.length;i++)assert.ok(ids[i]>ids[i-1]);
    return {ids,tris:n*g.index.count/3};
  });
}
const total=lists=>lists.reduce((sum,l)=>sum+l.tris,0);

// An independent retained-index check for a narrow reed's whole shadow.
// Work in x sections of the actual grid, with all four corner rays of
// the angular rectangle. A continuous strip starts below every ray,
// after the oblique cut, and ends above every ray, in front of the box.
function stripCovers(eye,x,y,z,rise,radius,base,kept) {
  const front=x-radius-eye.x, back=x+radius-eye.x;
  if (!(front>0 && eye.x>=xs.first && x+radius<xs.end))return false;
  const lower=(lo,hi)=>Math.min(lo/front,lo/back,hi/front,hi/back);
  const upper=(lo,hi)=>Math.max(lo/front,lo/back,hi/front,hi/back);
  const lo=lower(z-radius-eye.z,z+radius-eye.z), hi=upper(z-radius-eye.z,z+radius-eye.z);
  const bottom=lower(y-base-eye.y,y+rise-eye.y),top=upper(y-base-eye.y,y+rise-eye.y);
  const e=matrix.elements;
  const C=e[2]*eye.x+e[6]*eye.y+e[10]*eye.z+e[14];
  if (!(C<0 && Math.abs(e[3]*eye.x+e[7]*eye.y+e[11]*eye.z+e[15])<1e-7))return false;
  let startAt=0,limitW=0;
  for (const u of [lo,hi]) for(const v of [bottom,top]) {
    const W=e[3]+e[7]*v+e[11]*u, Z=e[2]+e[6]*v+e[10]*u;
    if (!(W>0 && Z+W>0))return false;
    startAt=Math.max(startAt,-C/(Z+W));
    limitW=Math.max(limitW,W);
  }
  let previous;
  for(let i=xs.cell(eye.x);i<=cols;i++) {
    const d=xs.axis[i]-eye.x;
    if(d<=startAt+.05)continue;
    if (d>=front || -C*(1/d-1/front)<8*limitW/65535)break;
    const a=eye.z+lo*d-.02,b=eye.z+hi*d+.02;
    if (!(a>=zs.first && b<=zs.end))return false;
    const first=zs.cell(a), last=zs.cell(b);
    if (previous) {
      const end=Math.max(last,previous.last);
      for(let j=Math.min(first,previous.first);j<=end;j++) {
        if(!kept[j*(cols+1)+i-1]) { previous=undefined;break; }
      }
    }
    let under=true,over=true;
    for (let j=first;j<=last+1;j++) {
      const h=pos.getY(j*(cols+1)+i);
      if(!(h<eye.y+bottom*d-.02))under=false;
      if(!(h>eye.y+top*d+.02))over=false;
    }
    if (previous && over)return true;
    if (under || previous)previous={first,last};
  }
  return false;
}

// Independent per-seed separation test for the deliberately oversized
// corner boxes below. No growth map, weather samples, production block bounds,
// or production culling functions enter this proof. A whole ribbon must
// be outside one plane, even at 100% growth and in any wind direction.
function bladeOutside(mesh,u,j,eye,frustum,kept) {
  const size=u.uSize?.value, tile=u.uTile.value.x;
  const points=mesh.geometry.attributes.position, roots=u.tRoots.value.image.data;
  if (!size || !Number.isFinite(tile) || tile<=0 || !points.count) return false;
  const seedZ=roots[4*j+2], seedW=roots[4*j+3];
  // Noise <=1.35 and all remaining height factors are <=1. Deliberately
  // overestimate the full width even at the tapered tip. The 2 cm guards
  // cover float32 world coordinates, lookup rounding and projection.
  const H=1.37*size.y*(.5+.8*seedW*seedW+.25*seedZ);
  const wrap=(v,k)=>tile*(v+Math.floor(k/tile-v+.5));
  const x0=wrap(roots[4*j],eye.x), z0=wrap(roots[4*j+1],eye.z);
  let copies=0;
  for (let ix=-1;ix<=1;ix++) for(let iz=-1;iz<=1;iz++) {
    // At a periodic seam test both possible snapped tiles.
    const x=x0+ix*tile,z=z0+iz*tile;
    if (Math.max(Math.abs(x-eye.x),Math.abs(z-eye.z))>tile/2+.02) continue;
    if (!(x-.02>=xs.first && x+.02<=xs.end && z-.02>=zs.first && z+.02<=zs.end)) return false;
    ++copies;
    const width=size.x*(.7+.6*seedZ)*(1+(Math.hypot(x-eye.x,z-eye.z)+.03)*size.z)+.005;
    // Both base corners are constrained to the root triangle. Bound the
    // two gradients of EVERY cell touching the uncertain root position.
    let slope=0;
    for(let row=zs.cell(z-.02);row<=zs.cell(z+.02);row++) {
      for(let col=xs.cell(x-.02);col<=xs.cell(x+.02);col++) {
        const k=row*(cols+1)+col;
        const h0=pos.getY(k),h1=pos.getY(k+1),h2=pos.getY(k+cols+1),h3=pos.getY(k+cols+2);
        const dx=Math.max(Math.abs(h1-h0),Math.abs(h3-h2))/(xs.axis[col+1]-xs.axis[col]);
        const dz=Math.max(Math.abs(h2-h0),Math.abs(h3-h1))/(zs.axis[row+1]-zs.axis[row]);
        slope=Math.max(slope,Math.hypot(dx,dz));
      }
    }
    const y=sample(x,z);
    let outside=false;
    for (const {normal:n,constant} of frustum.planes) {
      const r=Math.hypot(n.x,n.z), vertical=Math.abs(n.y);
      // The root, including its terrain-aligned base.
      let support=width*slope*vertical;
      for(let v=0;v<points.count;v++) {
        const t=points.getY(v);
        if (!(t>=0 && t<=1 && Math.abs(points.getX(v))<=1)) return false;
        // Continuous intervals, not 32 sampled winds. Bound horizontal
        // travel with the upper endpoint; take the endpoint maximizing
        // signed vertical travel separately. Covers lean 0..1.51 including
        // footsteps and flight wakes. Allow every blade height from 0 to H.
        for(let k=0;k<32;k++) {
          const bend=(k+1)*1.51/32, rise=n.y>0 ? k*1.51/32 : bend;
          support=Math.max(support,H*(r*bend*t*t+n.y*t*(1-.3*rise*rise*t)));
        }
      }
      const upper=n.x*x+n.y*y+n.z*z+constant+support+r*(width+.02)+vertical*(.02+.02*slope);
      if (upper<-.02) { outside=true; break; }
    }

    if (!outside) {
      if (!kept)return false;
      // For terrain only, include the seed's exact distance fade with a
      // 4 cm distance allowance. Do not use near fade or local growth.
      const fade=u.uFade.value;
      const effective=Math.hypot(x-eye.x,z-eye.z)+(seedZ-.5)*fade.z-.04;
      const maxH=H*(1-T.MathUtils.smoothstep(effective,fade.x,fade.y))+.002;
      const reach=1.51*maxH+width+.02;
      const base=.02+(.02+width)*slope;
      if (!stripCovers(eye,x,y,z,maxH+base,reach,base,kept)) return false;
    }
  }
  return copies>0;
}

let looseCorners=0,looseShadow=0,croppedRoots=0,hiddenRoots=0;
let negativeCrop=0,negativeShadow=0;
const removedGrid=new Uint8Array(pos.count);
function proveBladeBlock(mesh,u,id,eye,frustum,kept) {
  const end=Math.min(id+64,mesh.geometry.userData.rootCount);
  for(let j=id;j<end;j++) {
    assert.ok(bladeOutside(mesh,u,j,eye,frustum,kept),'unproven removal of grass seed '+j);
  }
  return end-id;
}

function audit(camera,base,now,uncropped,cropped,drawn) {
  visible.setFromProjectionMatrix(passClip(matrix,camera));
  const eye=camera.position;
  // Both triangles of each removed quad. Anything inside the crop must
  // meet a closer front face in the *remaining* draw ranges.
  for(let i=0;i<index.length;i+=6) {
    const cell=index[i];
    if(!base.kept[cell] || now.kept[cell])continue;
    for(let j=i;j<i+6;j+=3) {
      point.fromBufferAttribute(pos,index[j]).add(a.fromBufferAttribute(pos,index[j+1]))
        .add(b.fromBufferAttribute(pos,index[j+2])).multiplyScalar(1/3);
      if(!visible.containsPoint(point))continue;
      terrainRays++;
      assert.ok(blocked(eye,point,now.kept),'exposed terrain at '+point.toArray());
    }
  }
  for(const [i,{mesh,u}] of plants.entries()) {
    const ids=new Set(drawn[i].ids), before=new Set(cropped[i].ids);
    const all=new Set(uncropped[i].ids);
    for(const id of ids) assert.ok(before.has(id));
    const tile=u.uTile.value.x, roots=u.tRoots.value.image.data;
    const size=u.uSize?.value, fade=u.uFade.value;
    const reach=size ? 1.5*size.y*1.55*1.35+size.x*1.3*(1+(fade.y+fade.z*.5)*size.z)+.01 : .68;
    const wrap=(v,k)=>tile*(v+Math.floor(k/tile-v+.5));
    for(const id of all) {
      if(ids.has(id)) {
        // Inject a missing visible block. At least one seed must have
        // its actual anchor inside the exact (oblique) cropped frustum.
        if (size && !negativeCrop) {
          for (let j=id;j<Math.min(id+64,mesh.geometry.userData.rootCount);j++) {
            const x=wrap(roots[j*4],eye.x),z=wrap(roots[j*4+1],eye.z);
            if (!visible.containsPoint(point.set(x,sample(x,z),z))) continue;
            assert.throws(()=>proveBladeBlock(mesh,u,id,eye,visible),/unproven removal/);
            ++negativeCrop;
            break;
          }
        }
        continue;
      }
      // Check every seed, including those with no loose corner in view.
      // A cropped-out block cannot use terrain to justify its removal.
      const inCrop=before.has(id);
      if (size) {
        if (inCrop) hiddenRoots+=proveBladeBlock(mesh,u,id,eye,visible,now.kept);
        else croppedRoots+=proveBladeBlock(mesh,u,id,eye,visible);
      }
      for(let j=id;j<Math.min(id+64,mesh.geometry.userData.rootCount);j++) {
        const x=wrap(roots[j*4],eye.x), z=wrap(roots[j*4+1],eye.z), y=sample(x,z);
        if (size && !negativeShadow && inCrop && visible.containsPoint(point.set(x,y,z))) {
          assert.throws(()=>proveBladeBlock(mesh,u,id,eye,visible,removedGrid),/unproven removal/);
          ++negativeShadow;
        }
        for(let corner=0;corner<9;corner++) {
          if(corner===8)point.set(x,y+.5,z);
          else point.set(x+(corner&1?reach:-reach),y+(corner&2?1.14:-.16),z+(corner&4?reach:-reach));
          if(!visible.containsPoint(point))continue;
          plantRays++;
          // Preserve every loose-box query. A failed broad test requires
          // independent separation of the entire plant, not just this point.
          const hit=blocked(eye,point,now.kept);
          if (!inCrop) ++looseCorners;
          else if (!hit) ++looseShadow;
          assert.ok(inCrop || (size && bladeOutside(mesh,u,j,eye,visible)),'crop lost a visible plant');
          assert.ok(hit || (size && bladeOutside(mesh,u,j,eye,visible,inCrop?now.kept:undefined)),
            'exposed plant at '+point.toArray());
        }
      }
    }
  }
}

const renderer={
  xr:{enabled:false,isPresenting:false},shadowMap:{autoUpdate:false,needsUpdate:false,type:T.PCFShadowMap},
  state:{buffers:{depth:{setMask(){}}}},autoClear:true,sortObjects:true,
  getContext(){return {};},getDrawingBufferSize(v){v.set(1920,1080);},
  getRenderTarget(){return target;},setRenderTarget(t){target=t;},
  info:{render:{calls:0,triangles:0}},
  render(s,camera) {
    s.onBeforeRender(this,s,camera);
    if (!target) {
      assert.equal(MirrorPass.current(this,s,camera),undefined);
      return;
    }
    lastCamera=camera;
    const inherited=MirrorPass.current(this,s,camera);
    if(!process.argv.includes('--standalone')) assert.ok(inherited,'missing production mirror binding');
    // Exercise the scope directly as well. Popping the nested pass must
    // restore the first proof, even after an interrupted camera switch.
    const pass=new GroveDraws(), nested=new GroveDraws();
    pass.begin();
    try {
      pass.pack(s,camera,eye,false,T.PCFShadowMap,this);
      const proof=MirrorPass.current(this,s,camera);
      assert.ok(proof);
      assert.equal(MirrorPass.current(other,s,camera),undefined);
      assert.equal(MirrorPass.current(this,s,eye),undefined);
      assert.equal(MirrorPass.current(this,new T.Scene(),camera),undefined);
      assert.throws(()=>{
        nested.begin();
        try {
          nested.pack(s,camera,new T.Camera(),false,T.PCFShadowMap,this);
          assert.equal(MirrorPass.current(this,s,camera),undefined);
          throw new Error('injected interruption');
        } finally { nested.restore(s); }
      },/injected interruption/);
      assert.equal(MirrorPass.current(this,s,camera),proof);
      full.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      const base=scanGround(other,camera,true), now=scanGround(this,camera,true);
      const fallback=scanGround(this,camera,false);
      for(let j=0;j<pos.count;j++)if(now.kept[j])assert.ok(base.kept[j] && fallback.kept[j]);
      const {width,height,scissor}=target;
      resetPassWindow(camera);
      const original=scanPlants(other,camera);
      setPassWindow(camera,scissor,width,height);
      const cropped=scanPlants(other,camera), drawn=scanPlants(this,camera);
      audit(camera,base,now,original,cropped,drawn);
      // Pan a narrow scissor while keeping the exact same camera pose.
      const narrow=new T.Vector4(0,0,width/4,height);
      setPassWindow(camera,narrow,width,height);
      const sliver=scanPlants(this,camera);
      if(total(sliver)!==total(drawn))cropChanges++;
      setPassWindow(camera,scissor,width,height);
      assert.deepEqual(scanPlants(this,camera),drawn);
      assert.deepEqual(scanPlants(other,camera),cropped);
      assert.deepEqual(scanPlants(this,camera),drawn);
      assert.equal(total(scanPlants(this,eye)),total(scanPlants(other,eye)));
      assert.deepEqual(scanPlants(this,camera),drawn);
      assert.ok(now.tris<base.tris && total(drawn)<=total(original));
      console.log(JSON.stringify({name,ground:[base.tris,now.tris],calls:[base.calls,now.calls],
        plants:[total(original),total(cropped),total(drawn)]}));
    } finally {
      pass.restore(s);
      nested.dispose();pass.dispose();
    }
    assert.equal(MirrorPass.current(this,s,camera),inherited);
  },
};
const other={...renderer};
let name,target=null,lastCamera;
for (const [key,pose] of [['opening',HARBOR_MEADOW],['sunset',null],
  ['rain-bridge',{x:154.5,z:78,yaw:-Math.PI/2,tilt:.11,zoom:10}],['lake',{x:224,z:-41.5,yaw:-.19,tilt:.11,zoom:10}]]) {
  name=key;
  if (pose) {move.placeAt(pose.x,pose.z,pose.yaw);move.setCameraView(pose.tilt,pose.zoom);}
  else {eye.position.set(-78,2.62,10.62);eye.lookAt(-147,19.5,10);}
  eye.updateMatrixWorld(true);
  terrain.update(1/60,eye.position);
  scene.updateMatrixWorld(true);
  lastCamera=undefined;
  terrain.reflection.renderWorld(renderer,scene,eye,false);
  assert.ok(lastCamera);
  assert.equal(MirrorPass.current(renderer,scene,lastCamera),undefined);
}
assert.ok(terrainRays>0 && plantRays>0 && cropChanges>0);
assert.ok(negativeCrop && negativeShadow);
console.log(JSON.stringify({terrainRays,plantRays,cropChanges,looseCorners,looseShadow,
  croppedRoots,hiddenRoots,negativeCrop,negativeShadow}));
move.dispose();grove.dispose();terrain.dispose();
