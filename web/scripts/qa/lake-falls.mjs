// CPU only. From web/ run node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/lake-falls.mjs [shared-web-directory]
import {registerHooks, stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import * as T from 'three';

const src=new URL('../../src/',import.meta.url);
const shared=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):src;
registerHooks({
  resolve(id,context,next){
    if(!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href)))return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next){
    if(!url.startsWith(src.href))return next(url,context);
    const file=url.endsWith('/render/lakeFalls.ts')?new URL(url):new URL(url.slice(src.href.length),shared);
    const code=readFileSync(file,'utf8');
    const source=url.endsWith('.json')?'export default '+code:stripTypeScriptTypes(code,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
globalThis.document={createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop(){}}),fillRect(){}})})};
const {LakeFalls}=await import('@/world/render/lakeFalls');
const {continentAxes,sampleContinentHeight}=await import('@/world/render/macroTerrain');
const {gridSampler}=await import('@/world/render/terrainSampler');
const {painterlyAir,EVENING}=await import('@/world/render/painterly/air');
const {setWorldWind}=await import('@/world/render/painterly/worldUniforms');
const {patchPainterlyAir,setPainterlyReducedMotion,resetPainterlyScene}=await import('@/world/render/painterly/globalAir');
const {regionalLook}=await import('@/world/render/regionalSky');
const {WATER_LEVEL}=await import('@/world/render/waterLevel');

function checkSpray(sheets,mist) {
  const air=painterlyAir(), material=mist.material, u=material.uniforms;
  assert(mist.isInstancedMesh&&mist.renderOrder>sheets.renderOrder);
  assert.equal(material.side,T.FrontSide);
  assert(material.depthTest&&!material.depthWrite&&material.transparent&&!material.premultipliedAlpha);
  assert.equal(material.defines.GORGE_PLUME,1);
  const fragment=material.fragmentShader;
  assert(fragment.includes(EVENING)&&sheets.material.fragmentShader.includes(EVENING));
  assert.doesNotMatch(fragment,/uDensity|uniform sampler/);
  assert.match(fragment,/noise\(drift\*5\.4/);
  assert.match(fragment,/lowSun\(uSun\)\*beam \+ eveningFill\(uSkyCol\)/);
  assert.match(fragment,/stormLight\(world,/);
  assert.match(fragment,/sharedAir\(droplets\*light,world,vec4\(0\.\),uSunDir,uFog,uHazeSun,uAirK,uTime\)/);
  assert.equal(fragment.match(/gl_FragColor\s*=/g)?.length,1);
  for(const key of ['uCloudDrift','uSkyCol','uHazeSun','uAirK','uValleyMist','uStormArc','uClearDay','uDusk','uSquall','uHighland']){
    assert.equal(u[key],sheets.material.uniforms[key],key);
    assert.equal(u[key],air.uniforms[key],key);
  }
  assert.equal(u.uSunDir,air.uniforms.uSun);
  const drag=Number(fragment.match(/drift\.xz -= ([\d.]+)\*uCloudDrift;/)?.[1]);
  assert(drag>.25&&drag<.4);
  const keys=new Set();
  for(const [time,weather] of [['day','clear'],['dawn','clear'],['dusk','clear'],['night','clear'],
    ['day','rain'],['day','snow'],['day','storm']]){
    const look=regionalLook('light','start',{weather,weight:1},time);
    air.applyLook(look);
    assert(u.uSunDir.value.distanceTo(look.sunDir)<1e-6);
    const key=[...u.uSun.value.toArray(),...u.uSkyCol.value.toArray(),u.uDusk.value,u.uSquall.value];
    assert(key.every(Number.isFinite));
    keys.add(key.join(','));
  }
  assert.equal(keys.size,7);
  // A second eye, a paused frame and an instantaneous turn must all
  // retain the same phase. Subsequent motion follows the new heading.
  resetPainterlyScene();
  air.tick(0);
  setWorldWind(.8,.6,.54);
  air.tick(.2);
  const offset=()=>u.uCloudDrift.value.clone().multiplyScalar(drag);
  const first=offset();
  assert(first.distanceTo(new T.Vector2(.8,.6).multiplyScalar(.2*1.7*.54*drag))<1e-8);
  setWorldWind(-1,0,1.96);
  air.tick(.2);
  setPainterlyReducedMotion(true);
  patchPainterlyAir(mist);
  patchPainterlyAir(mist,true);
  assert.equal(u.uTime.value,.2);
  assert.deepEqual(offset(),first);
  setPainterlyReducedMotion(false);
  air.tick(.4);
  assert(offset().distanceTo(first.addScaledVector(new T.Vector2(-1,0),.2*1.7*1.96*drag))<1e-8);
  resetPainterlyScene();
  assert.equal(offset().length(),0);
}

// Preserve the real terrain grid knots, Float32 elevations and triangle
// diagonal. Only sample a small local window around the receiving basin.
function land(compact) {
  const q=continentAxes(compact),xs=q.xs.filter(x=>x>202&&x<234),zs=q.zs.filter(z=>z>-139&&z<-95);
  const xyz=[];
  for(const z of zs)for(const x of xs)xyz.push(x,sampleContinentHeight(x,z),z);
  return gridSampler(xs.length-1,zs.length-1,new T.Float32BufferAttribute(xyz,3),sampleContinentHeight);
}
const measure=(m)=>m.geometry.index.count/3*(m.isInstancedMesh?m.count:1);
const pos=(a,i)=>new T.Vector3().fromBufferAttribute(a,i);
for(const compact of [false,true]) {
  const ground=land(compact),steps=LakeFalls.assemble(ground);
  let state,slices=0;
  do{state=steps.next();slices++;}while(!state.done);
  const f=state.value;
  f.group.updateMatrixWorld(true);
  const [bed,flowers,sheets,mist]=f.group.children;
  const triangles=f.group.children.map(measure);
  assert.equal(triangles.length,4);
  assert(triangles.reduce((a,b)=>a+b,0)<21000);
  for(const m of f.group.children){
    assert(m.frustumCulled&&m.layers.test(new T.Layers()));
    for(const a of Object.values(m.geometry.attributes))assert(a.array.every(Number.isFinite));
    const count=m.geometry.attributes.position.count;
    assert(m.geometry.index.array.every(i=>i<count));
  }
  const air=painterlyAir().uniforms;
  assert.equal(sheets.material.uniforms.uNow,air.uNow);
  assert.equal(mist.material.uniforms.uTime,air.uNow);
  assert.equal(sheets.material.uniforms.uWind,air.uWind);
  assert(sheets.material.depthTest&&!sheets.material.depthWrite&&sheets.material.transparent);
  assert(bed.castShadow&&bed.receiveShadow&&flowers.castShadow&&flowers.receiveShadow);
  assert.equal(mist.count,6);
  assert.equal(air.uSunCol,mist.material.uniforms.uSun);
  assert.equal(air.uHaze,mist.material.uniforms.uFog);
  assert.equal(air.uStormArc,sheets.material.uniforms.uStormArc);
  checkSpray(sheets,mist);
  for(const m of f.group.children){
    const sphere=m.isInstancedMesh?m.boundingSphere:m.geometry.boundingSphere;
    assert(Number.isFinite(sphere.radius)&&sphere.radius>0);
  }
  const {position,uv,aRill}=sheets.geometry.attributes;
  const impact=new Set(),springs=new Set(),jets=new Map(),lipKnots=new Set();
  let drops=0,submerged=0;
  for(let i=0;i<position.count;i++){
    const k=aRill.getX(i),seed=aRill.getY(i),u=uv.getX(i),v=uv.getY(i);
    const p=pos(position,i);
    if(k===0&&v===0)springs.add(seed.toFixed(2));
    if(k===0&&v===1)lipKnots.add(p.toArray().join(','));
    if(k===2)impact.add(seed);
    if(k===1){
      if(v===0)assert(lipKnots.has(p.toArray().join(',')),'detached curtain at pool lip');
      if(!jets.has(seed))jets.set(seed,[]);
      jets.get(seed).push({p,u,v,drop:aRill.getW(i)});
    }
    if(k===3){
      assert(Math.abs(8*aRill.getW(i)*aRill.getZ(i)**2-9.81)<.00001);
      if(!v&&!u)drops++;
    }
    if(p.y<ground(p.x,p.z)-.02)submerged++;
  }
  assert.equal(submerged,0);
  assert.deepEqual([...springs],['8.35','4.84','1.86']);
  assert.equal(jets.size,14);
  assert.equal(drops,126);
  assert.equal(lipKnots.size,97);
  const faces=[],ray=new T.Raycaster();
  for(const [seed,rows] of jets){
    assert(impact.has(seed));
    const lip=rows[0].p,foot=rows.at(-1).p;
    assert(lip.z<foot.z&&foot.z-lip.z>.55);
    assert(Math.abs(lip.y-foot.y-rows[0].drop-.095)<1e-5);
    assert([4.89,1.91,WATER_LEVEL].some(y=>Math.abs(foot.y+.095-y)<1e-4));
    for(const {p,v,drop} of rows)assert(Math.abs(lip.y-p.y-(drop+.095)*v*v)<.00001);
    faces.push(rows.reduce((a,b)=>Math.hypot(a.u-.5,a.v-.68)<Math.hypot(b.u-.5,b.v-.68)?a:b).p);
  }
  // Verify the view and its reflection against the opaque stone faces.
  const open=[];
  for(const height of [4.45,2*WATER_LEVEL-4.45]){
    const eye=new T.Vector3(229,height,-32);
    const camera=new T.PerspectiveCamera(49,16/9,.5,1500);
    camera.position.copy(eye);camera.lookAt(207,height,-70);camera.updateMatrixWorld();
    let visible=0;
    for(const p of faces){
      const q=p.clone().project(camera);
      if(Math.max(Math.abs(q.x),Math.abs(q.y),Math.abs(q.z))>1)continue;
      // A reflected sightline only begins on the far side of the lake plane.
      const from=height<0?(WATER_LEVEL-height)/(p.y-height):0;
      let hidden=false;
      for(let j=0;j<64;j++){
        const probe=eye.clone().lerp(p,from+(1-from)*j/64);
        if(ground(probe.x,probe.z)>probe.y){hidden=true;break;}
      }
      if(hidden)continue;
      ray.set(eye,p.clone().sub(eye).normalize());ray.far=p.distanceTo(eye)-.005;
      if(!ray.intersectObject(bed,false).length)visible++;
    }
    open.push(visible);
  }
  assert(open[0]>=11&&open[1]>=4);
  ray.far=Infinity;
  const m=new T.Matrix4();
  for(let i=0;i<flowers.count;i++){
    flowers.getMatrixAt(i,m);
    const root=new T.Vector3().setFromMatrixPosition(m);
    ray.set(root.clone().setY(15),new T.Vector3(0,-1,0));
    const hit=ray.intersectObject(bed,false)[0];
    assert(hit&&hit.point.y>=root.y-.003,'unsupported bank vegetation');
  }
  // Compare collision tops against independent vertical rays on the real bed.
  let contacts=0;
  for(let z=-125;z<=-114;z+=.5)for(let x=216.5;x<=219.5;x+=.5){
    ray.set(new T.Vector3(x,14,z),new T.Vector3(0,-1,0));
    const hit=ray.intersectObject(bed,false)[0];
    if(!hit)continue;
    contacts++;
    assert(f.surface.heightAt(x,z)>=hit.point.y-.002,'missed a rendered ledge');
  }
  assert(contacts>120);
  let margin=Infinity,depth=Infinity;
  for(let j=0;j<=32;j++)for(let i=0;i<=24;i++){
    const x=216.8+i*.1,z=-112.55+j*.1;
    assert.equal(f.surface.heightAt(x,z),-Infinity);
    depth=Math.min(depth,WATER_LEVEL-ground(x,z));
    for(const o of f.obstacles)margin=Math.min(margin,Math.hypot(x-o.x,z-o.z)-o.radius);
  }
  assert(margin>.6&&depth>1.25);
  assert.equal(f.surface.heightAt(214,-124),-Infinity);
  assert.equal(f.surface.heightAt(224,-122),-Infinity);
  for(const o of f.obstacles)assert(Number.isFinite(f.surface.heightAt(o.x,o.z)));
  const incoming=new T.Vector3(218,WATER_LEVEL+.86,-109.4);
  const wet=faces.slice(-5);
  for(const stream of wet){
    ray.set(incoming,stream.clone().sub(incoming).normalize());
    ray.far=stream.distanceTo(incoming)-.005;
    assert.equal(ray.intersectObject(bed,false).length,0,'cliff blocks swim approach');
  }
  console.log({compact,slices,triangles,contacts,jets:jets.size,knots:lipKnots.size,drops,open,margin,depth});
  const disposed=[];
  f.group.children.forEach(m=>m.geometry.addEventListener('dispose',()=>disposed.push(m.name)));
  f.dispose();f.dispose();
  assert.equal(disposed.length,4);
  assert.equal(f.group.children.length,0);
}
