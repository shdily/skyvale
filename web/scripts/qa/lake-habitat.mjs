// node --single-threaded --v8-pool-size=1 --no-warnings scripts/qa/lake-habitat.mjs
// No renderer. Sample the actual displaced triangular bed and both rock
// collision surfaces, then sweep the complete path of each moving body.
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import * as T from 'three';

const src=new URL('../../src/',import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if(!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href)))return next(id,context);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,context,next) {
    if(!url.startsWith(src.href))return next(url,context);
    let text=readFileSync(new URL(url),'utf8');
    if(url.endsWith('/macroTerrain.ts'))text+='\nexport {visualContinentHeight}';
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const {LakeHabitat}=await import('@/world/render/lakeHabitat');
const {GorgeRockRims}=await import('@/world/render/GorgeRockRims');
const {LakeFalls}=await import('@/world/render/lakeFalls');
const {RIVER_GORGES,gorgePoolSurface,gorgePoolLevel}=await import('@/world/graph/riverGorges');
const {gridSampler}=await import('@/world/render/terrainSampler');
const {continentAxes,sampleContinentHeight,visualContinentHeight}=await import('@/world/render/macroTerrain');
const {WATER_LEVEL}=await import('@/world/render/waterLevel');
const {painterlyAir}=await import('@/world/render/painterly/air');
const {createPainterlySolid}=await import('@/world/render/painterly/paint');

function groundAt(compact){
  const {xs,zs}=continentAxes(compact),stride=xs.length;
  const heights=new Float32Array(stride*zs.length).fill(NaN);
  return gridSampler(stride-1,zs.length-1,{
    getX:i=>Math.fround(xs[i%stride]),getZ:i=>Math.fround(zs[Math.floor(i/stride)]),
    getY:i=>Number.isNaN(heights[i]) ?
      (heights[i]=visualContinentHeight(xs[i%stride],zs[Math.floor(i/stride)]),heights[i]) : heights[i],
  },sampleContinentHeight);
}
function inject(material) {
  const shader={...T.ShaderLib.lambert,uniforms:{}};
  material.onBeforeCompile(shader,{});
  return shader;
}
const plain=createPainterlySolid(painterlyAir());
assert.doesNotMatch(inject(plain).vertexShader,/edgeY/);
assert.doesNotMatch(inject(plain).fragmentShader,/float spores/);
plain.dispose();

function granite(rims){
  const meshes=rims.group.children;
  assert.equal(new Set(meshes.map(m=>m.material)).size,1);
  const {vertexShader:v,fragmentShader:f}=inject(meshes[1].material);
  const mask=v.match(/poolLevel < (-?[.\d]+) && abs\(vWorld.x - ([.\d]+)\) < ([.\d]+)/);
  assert.ok(mask);
  const [threshold,cx,radius]=mask.slice(1).map(Number);
  const river=RIVER_GORGES.find(g=>g.id==='mirror-falls');
  const lines=[...v.matchAll(/edgeY = mix\(edgeY, ([.\d-]+), smoothstep\(([.\d]+), ([.\d]+), vWorld.z\)/g)];
  assert.equal(lines.length,river.drops.length);
  for(const [i,d] of river.drops.entries()){
    const [level,start,end]=lines[i].slice(1).map(Number);
    assert.ok(Math.abs(level-gorgePoolLevel(river,i))<1e-5 && start<d.lip && end>d.pool);
  }
  // Cost comparison is a branch inventory, not an estimate of GPU time.
  // Layered benches skip both 3x3x3 neighbour searches and generic 3D moss.
  assert.match(v,/vKind\.x = 3\.;/);
  assert.match(f,/float layered = step\(1\.5,rock\.x\)/);
  assert.match(f,/if \(strata < 1\.\)\s*\{\s*cells3\(/);
  assert.match(f,/if \(vKind.w != 0\.\)/);
  const layered=f.slice(f.indexOf('if (layered > .5)'),f.indexOf('vec3 col = paintedSolidLight(vWorld,vRest,vNw,face,stone'));
  assert.match(layered,/if \(rock.x > 2.5\)/);
  assert.match(layered,/rock.w = 0\./);
  assert.doesNotMatch(layered,/texture|aNoise3|cells3|\bfor\s*\(/);
  const noise=layered.match(/\baNoise\(/g)?.length;
  assert.equal(noise,3);
  let banks=0,spill=0,wet=0,dry=0;
  for(const mesh of meshes){
    const {position:p,poolLevel:h}=mesh.geometry.attributes;
    const target=mesh.name==='mirror-falls-beds-and-faults';
    for(let i=0;i<p.count;i++){
      const affected=h.getX(i)<threshold && Math.abs(p.getX(i)-cx)<radius;
      if(!target){assert.ok(!affected);continue;}
      if(h.getX(i)>-90){spill++;assert.ok(!affected);continue;}
      assert.ok(affected);banks++;
      let edge=river.drops[0].crestY;
      for(const [,level,start,end] of lines)edge=T.MathUtils.lerp(edge,+level,T.MathUtils.smoothstep(p.getZ(i),+start,+end));
      const lift=p.getY(i)-edge;
      if(lift>0 && lift<3.1)wet++;
      if(lift>5.8)dry++;
    }
  }
  assert.ok(wet>0 && dry>0 && spill>0 && banks>spill);
  return {banks,wet,dry,spill,layerNoise2D:noise};
}

function verify(compact){
  const ground=groundAt(compact),rims=new GorgeRockRims(ground,compact),spring=new LakeFalls(ground);
  const bank=granite(rims);
  const bed=(x,z)=>Math.max(ground(x,z),rims.surface.heightAt(x,z),spring.surface.heightAt(x,z));
  const habitat=new LakeHabitat(ground,compact),lights=painterlyAir().uniforms;
  const camera=new T.PerspectiveCamera(50,16/9,.15,1000),probe=new T.Vector3();
  const paint=new Set(),routes=new Set();
  let fish=0,glow=0,passes=0,disposed=0,triangles=0;
  let clearance=Infinity,cover=Infinity,lampGap=Infinity;
  const visible=camera=>{
    let n=0;
    habitat.group.traverseVisible(o=>{if(o.isLOD)o.update(camera);if(o.isMesh)n++;});
    return n;
  };
  habitat.group.updateMatrixWorld(true);
  for(const block of habitat.group.children){
    assert.ok(block.isLOD);
    camera.position.copy(block.position);camera.updateMatrixWorld();
    assert.ok(visible(camera)>=2 && visible(camera)<=4);
    const meshes=block.levels[0].object.children;
    assert.equal(meshes.length,2);
    for(const mesh of meshes){
      assert.ok(mesh.matrixWorld.equals(new T.Matrix4()));
      const {geometry:g,material:m}=mesh;
      const {position,home,orbit,pigment}=g.attributes;
      const bug=home.getW(0)<0;
      assert.ok(g.isInstancedBufferGeometry && home.count===g.instanceCount);
      assert.equal(orbit.count,home.count);assert.equal(pigment.count,home.count);
      assert.ok(g.index.array.every(i=>i<position.count));
      triangles+=g.index.count*g.instanceCount/3;
      assert.ok(!mesh.castShadow && m.depthTest && m.transparent && !m.depthWrite);
      assert.ok(bug?mesh.renderOrder>4:mesh.renderOrder>3 && mesh.renderOrder<4);
      g.addEventListener('dispose',()=>disposed++);
      paint.add(m);
      if(bug)glow+=home.count;
      else fish+=home.count;
      for(let i=0;i<home.count;i++){
        const length=home.getW(i),rx=orbit.getX(i),rz=orbit.getY(i);
        assert.ok(Math.abs(orbit.getW(i))>.1 && rx>0 && rz>0);
        if(!bug)routes.add([home.getX(i),home.getZ(i)].join());
        const n=128;
        for(let j=0;j<n;j++){
          const a=orbit.getZ(i)+j*Math.PI*2/n;
          const x=home.getX(i)+rx*Math.cos(a),y=home.getY(i),z=home.getZ(i)+rz*Math.sin(a);
          assert.ok(g.boundingSphere.containsPoint(probe.set(x,y,z)));
          if(bug){
            lampGap=Math.min(lampGap,y-.26-Math.max(bed(x,z),gorgePoolSurface(x,z)??WATER_LEVEL));
          }else{
            // Check the entire silhouette, allowing the independent tail
            // oscillation and maximum heave at every point of the ellipse.
            const top=y+.033+length*.16,bottom=y-.033-length*.13;
            const water=gorgePoolSurface(x,z)??WATER_LEVEL;
            const r=.62*length;
            for(let i=0;i<8;i++){
              const px=x+r*Math.cos(i*Math.PI/4),pz=z+r*Math.sin(i*Math.PI/4);
              assert.equal(gorgePoolSurface(px,pz)??WATER_LEVEL,water);
              clearance=Math.min(clearance,bottom-bed(px,pz));
              cover=Math.min(cover,water-top);
              assert.ok(g.boundingSphere.containsPoint(probe.set(px,bottom,pz)));
            }
          }
          passes++;
        }
      }
    }
  }
  assert.ok(cover>.035 && clearance>.20 && lampGap>.28);
  assert.equal(paint.size,1);assert.equal(routes.size,7);
  assert.equal(fish,compact?40:55);assert.equal(glow,compact?70:126);
  assert.ok(triangles<(compact?3800:7100));
  const [clock]=paint;
  for(const u of ['uNow','uDusk','uSquall','uFrost'])assert.equal(clock.uniforms[u],lights[u]);
  assert.match(clock.vertexShader,/orbit.z\+orbit.w\*t/);
  assert.match(clock.vertexShader,/wave\*tail\*tail/);
  assert.match(clock.vertexShader,/pulse=/);
  camera.position.set(-59,12,2);camera.updateMatrixWorld();
  assert.equal(visible(camera),0);
  clock.addEventListener('dispose',()=>disposed++);
  habitat.dispose();habitat.dispose();
  assert.equal(disposed,9);assert.equal(habitat.group.children.length,0);
  rims.dispose();spring.dispose();
  console.log(JSON.stringify({compact,bank,fish,glow,passes,triangles,
    cover:+cover.toFixed(3),clearance:+clearance.toFixed(3),lampGap:+lampGap.toFixed(3)}));
}
verify(false);
verify(true);
