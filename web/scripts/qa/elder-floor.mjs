// CPU only. From web/ run node --single-threaded --v8-pool-size=1 scripts/qa/elder-floor.mjs [shared-web-directory]
import assert from 'node:assert/strict';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as THREE from 'three';

const src=new URL('../../src/',import.meta.url);
const shared=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):src;
registerHooks({
  resolve(id,ctx,next){
    if(!id.startsWith('@/')&&!(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href)))return next(id,ctx);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const file=url.endsWith('/painterly/heroLandmarks.ts')?new URL(url):new URL(url.slice(src.href.length),shared);
    const code=readFileSync(file,'utf8');
    const source=url.endsWith('.json')?'export default '+code:stripTypeScriptTypes(code,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
globalThis.window=new EventTarget();
const {buildMeadowElder}=await import('@/world/render/painterly/heroLandmarks');
const {ECHO_TREE_GROVES,GroveSurface}=await import('@/world/render/heroSites');
const {continentAxes,sampleContinentHeight}=await import('@/world/render/macroTerrain');
const {gridSampler}=await import('@/world/render/terrainSampler');
const {painterlyAir}=await import('@/world/render/painterly/air');

function test(compact){
  const {xs,zs}=continentAxes(compact),memo=new Map();
  const getX=i=>Math.fround(xs[i%xs.length]),getZ=i=>Math.fround(zs[Math.floor(i/xs.length)]);
  const ground=gridSampler(xs.length-1,zs.length-1,{getX,getZ,getY(i){
    if(!memo.has(i))memo.set(i,Math.fround(sampleContinentHeight(getX(i),getZ(i))));
    return memo.get(i);
  }},sampleContinentHeight);
  const surface=new GroveSurface(ground);
  let triangles=0,blades=0,leaves=0,buds=0,litter=0,rays=0;
  let min=Infinity,max=0,clearance=Infinity;
  for(const [cx,cz,s] of ECHO_TREE_GROVES){
    const y=ground(cx,cz)-.35;
    const tree=buildMeadowElder(cx,y,cz,s,ground,surface);
    tree.position.set(cx,y,cz);tree.scale.setScalar(s);tree.updateMatrixWorld(true);
    assert.equal(tree.children.length,3);
    const [floor,bole]=tree.children,g=floor.geometry;
    assert.equal(g.userData.walkCount,4114*3);
    // A raised root may hide the base of a leaf. Test the actual treads
    // independently of that second collision mesh.
    const stairs=new GroveSurface(ground);
    stairs.add(g,cx,y,cz,s,g.userData.walkCount);
    assert.equal(bole.geometry.userData.walkCount,2244*3);
    for(const mesh of tree.children)triangles+=mesh.geometry.index.count/3;
    const shader={...THREE.ShaderLib.lambert,uniforms:{}};
    floor.material.onBeforeCompile(shader,{});
    for(const key of ['uWind','uCloudDrift','uFrost','uStormArc'])
      assert.equal(shader.uniforms[key],painterlyAir().uniforms[key]);
    assert.match(shader.vertexShader,/windPhase\(windField\(site\)\)/);
    assert.match(shader.fragmentShader,/paintedSolidLight\(vWorld,/);
    const {position:p,kind,tint,normal}=g.attributes;
    const colours=new Set(),tiles=new Map();
    let topCount=0,bladeCount=0,curves=0;
    for(let i=0;i<p.count;i++){
      const type=kind.getX(i),t=kind.getZ(i);
      if(type>0)continue;
      const x=cx+s*p.getX(i),z=cz+s*p.getZ(i);
      const h=y+s*p.getY(i)-ground(x,z);
      assert(h<.301&&Number.isFinite(h));
      assert(normal.getX(i)**2+normal.getY(i)**2+normal.getZ(i)**2>.98);
      if(t===0){
        assert(h<=.002 && h>-.04,'detached plant or litter');
        assert.equal(kind.getW(i),0);
        if(type===-4)litter++;
      }
      if(t!==1)continue;
      if(type===-2)leaves++;
      if(type===-3)buds++;
      if(type!==-1)continue;
      assert(h>=.100&&h<=.3);
      min=Math.min(min,h);max=Math.max(max,h);
      // Include the maximum deflection in the strongest supported wind.
      clearance=Math.min(clearance,Math.hypot(x+59,z-2)-s*kind.getW(i)*2*(.082+.045+.017));
      assert(stairs.heightAt(x,z)-ground(x,z)<.035,'a tall shoot crosses the walk');
      const key=Math.floor(x*2)+','+Math.floor(z*2);
      tiles.set(key,1+(tiles.get(key)||0));
      colours.add([tint.getX(i),tint.getY(i),tint.getZ(i)].map(v=>Math.round(v*200)).join(','));
      if(kind.getZ(i-1)>.7)curves++;
      if(Math.hypot(x-cx,z-cz)>8.5)topCount++;
      bladeCount++;
    }
    assert(tiles.size>160&&Math.max(...tiles.values())>8&&topCount>160,'missing clustered outer verge');
    assert(curves>300&&colours.size>180&&bladeCount>1200);
    blades+=bladeCount;

    // Sweep the clear sightlines to a low companion and a raised palm
    // from both sides of the actual meadow meeting point.
    if(cx<0){
      const ray=new THREE.Raycaster(),eye=new THREE.Vector3(),aim=new THREE.Vector3();
      for(const sign of [-1,1])for(const side of [-1,0,1])for(const height of [.27,.6,1.18]){
        aim.set(-59+side*.9,ground(-59+side*.9,2)+height,2);
        eye.set(-59+side*.45,ground(-59,2)+1.53,2+sign*3.8);
        ray.set(eye,aim.clone().sub(eye).normalize());ray.far=eye.distanceTo(aim)-.001;
        assert.equal(ray.intersectObject(floor,false).length,0,'gesture or companion hidden by the verge');
        rays++;
      }
    }
    for(const mesh of tree.children){mesh.geometry.dispose();mesh.material.dispose();}
  }
  assert(triangles<=45000&&clearance>.69);
  assert(leaves>=160&&buds>=34&&litter>=64);
  return {compact,triangles,blades,leaves,buds,litter,min,max,clearance,rays};
}
console.log(JSON.stringify([test(false),test(true)]));
