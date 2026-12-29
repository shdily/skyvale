// CPU only. From web run node --single-threaded --v8-pool-size=1 scripts/qa/city-leaf-normals.mjs
// An optional web directory supplies the other sources when testing an isolated cityLindens.ts.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks,stripTypeScriptTypes} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as THREE from 'three';

const local=new URL('../../src/',import.meta.url);
const src=process.argv[2]?pathToFileURL(resolve(process.argv[2],'src')+'/'):local;
registerHooks({
  resolve(id,ctx,next){
    if(!id.startsWith('@/')&&!(id.startsWith('.')&&ctx.parentURL?.startsWith(src.href)))return next(id,ctx);
    const url=id.startsWith('@/')?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(!/\.(ts|js|json)$/.test(url.pathname))url.pathname+='.ts';
    return {url:url.href,shortCircuit:true};
  },
  load(url,ctx,next){
    if(!url.startsWith(src.href))return next(url,ctx);
    const file=url.endsWith('/painterly/cityLindens.ts')?new URL(url.slice(src.href.length),local):new URL(url);
    const text=readFileSync(file,'utf8');
    const source=url.endsWith('.json')?'export default '+text:stripTypeScriptTypes(text,{mode:'transform'});
    return {format:'module',source,shortCircuit:true};
  },
});
const {MarketTown}=await import('@/world/render/MarketTown');
const {HighCastle}=await import('@/world/render/HighCastle');
const {CITY_LEAF}=await import('@/world/render/painterly/cityLeafPaint');
const {PAINTER_SUN_DIRECTION:sun}=await import('@/world/render/painterly/palette');

// Same two harmonics as marketPaint at maximum weather strength. The
// production directional shadow pass uses the resting triangles.
const winds=[[0,0,0],[2,0,.14],[-2,0,.71],[0,2,1.12],[0,-2,2.84],[1.2,-1.6,4.45]];
function sway(out,p,[dx,dz,drift]){
  out.copy(p);
  if(!dx&&!dz)return;
  const front=.055*(.8660254*p.x+.5*p.z)-drift;
  const shift=.006+.016*Math.sin(7.1*front+.93*p.y)+.002*Math.sin(15*front+2.2*p.x);
  out.x+=dx*shift;
  out.z+=dz*shift;
}

const v=()=>new THREE.Vector3(), positions=[v(),v(),v(),v()], normals=[v(),v(),v(),v()];
const displaced=[v(),v(),v(),v()], face=v(), edge=v(), centre=v(), smooth=v(), hit=v(), other=v();
const normalMatrix=new THREE.Matrix3(), ray=new THREE.Ray();
function checkPaint(material) {
  assert.equal(material.side,THREE.DoubleSide);
  assert.equal(material.shadowSide??material.side,THREE.DoubleSide);
  const shader={...THREE.ShaderLib.lambert,uniforms:{},batching:true};
  material.onBeforeCompile(shader);
  assert.match(shader.vertexShader,/kind==13\./);
  assert.match(shader.fragmentShader,/gl_FrontFacing\s*\?\s*1\.\s*:\s*-1\./);
  assert.match(shader.fragmentShader,/sunReach\(\)/);
}

// An index swap may change the material's facing term. It must not change
// either the footprint or the first depth along a directional shadow ray.
function shadow(a,b,c) {
  centre.copy(a).add(b).add(c).multiplyScalar(1/3);
  ray.origin.copy(centre).addScaledVector(sun,5);
  ray.direction.copy(sun).negate();
  assert.ok(ray.intersectTriangle(a,b,c,false,hit));
  assert.ok(ray.intersectTriangle(a,c,b,false,other));
  assert.ok(hit.distanceToSquared(other)<1e-10 && hit.distanceToSquared(centre)<1e-10);
}

function inspect(group,city,compact) {
  const materials=new Set();
  let blades=0,triangles=0,reverse=0,degenerate=0,min=1,blown=1,shadowRays=0;
  const sides=[{sign:1,lit:0,shade:0},{sign:-1,lit:0,shade:0}];
  group.updateMatrixWorld(true);
  group.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const g=mesh.geometry,{position,normal,pigment}=g.attributes;
    if(!pigment)return;
    const ids=g.index.array,kind=pigment.array;
    normalMatrix.getNormalMatrix(mesh.matrixWorld);
    for(let i=0;i<ids.length;i+=3){
      const start=ids[i];
      if(kind[start*4+3]!==CITY_LEAF)continue;
      if(!materials.has(mesh.material)){
        checkPaint(mesh.material);
        materials.add(mesh.material);
      }
      // Check the original midrib split and both possible consistent windings.
      const flipped=ids[i+1]===start+2;
      assert.ok(ids[i+1]===start+(flipped?2:1)&&ids[i+2]===start+(flipped?1:2)
        &&ids[i+3]===start&&ids[i+4]===start+(flipped?3:2)&&ids[i+5]===start+(flipped?2:3));
      for(let j=0;j<4;j++){
        assert.equal(kind[(start+j)*4+3],CITY_LEAF);
        positions[j].fromBufferAttribute(position,start+j).applyMatrix4(mesh.matrixWorld);
        const n=normals[j].fromBufferAttribute(normal,start+j);
        assert.ok(Math.abs(n.length()-1)<.009);
        n.applyNormalMatrix(normalMatrix);
      }
      for(const wind of winds){
        for(let j=0;j<4;j++)sway(displaced[j],positions[j],wind);
        for(let k=i;k<=i+3;k+=3){
          const x=ids[k]-start,y=ids[k+1]-start,z=ids[k+2]-start;
          const a=displaced[x],b=displaced[y],c=displaced[z];
          face.subVectors(b,a).cross(edge.subVectors(c,a));
          if(face.lengthSq()<1e-16)degenerate++;
          face.normalize();
          const corner=Math.min(face.dot(normals[x]),face.dot(normals[y]),face.dot(normals[z]));
          blown=Math.min(blown,corner);
          if(wind!==winds[0])continue;
          min=Math.min(min,corner);
          smooth.copy(normals[x]).add(normals[y]).add(normals[z]).normalize();
          if(smooth.dot(face)<=0)reverse++;
          // A camera on either side of the lamina sees a normal on its own
          // side. Count strong sun and shade on the front and back separately.
          for(const side of sides){
            const key=side.sign*smooth.dot(sun);
            if(key>.55)side.lit++;
            if(key<-.55)side.shade++;
            if((triangles&63)===0){
              centre.copy(a).add(b).add(c).multiplyScalar(1/3);
              ray.origin.copy(centre).addScaledVector(face,side.sign);
              ray.direction.copy(face).multiplyScalar(-side.sign);
              assert.ok(ray.intersectTriangle(a,b,c,false,hit));
              const front=ray.intersectTriangle(a,b,c,true,hit)!==null;
              assert.equal(front,side.sign>0);
              assert.ok(smooth.dot(ray.direction)*(front?1:-1)<-.12);
            }
          }
          if(mesh.castShadow&&Math.abs(sun.dot(face))>.03){
            shadow(a,b,c);
            shadowRays++;
          }
          triangles++;
        }
      }
      blades++;
      i+=3;
    }
  });
  const summary={city,compact,blades,triangles,reverse,degenerate,min:+min.toFixed(4),
    minWind:+blown.toFixed(4),sides,shadowRays};
  console.log(JSON.stringify(summary));
  assert.equal(materials.size,1);
  assert.equal(reverse,0);
  assert.equal(degenerate,0);
  assert.ok(min>.12 && blown>.02,'a packed leaf can light from the wrong side');
  for(const side of sides)assert.ok(side.lit>blades/12 && side.shade>blades/12);
  if(city==='market'||!compact)assert.ok(shadowRays>1000);
  else assert.equal(shadowRays,0,'compact palace should retain its original shadow budget');
  return blades;
}
for(const compact of [true,false]){
  let total=0;
  for(const [city,build] of [['market',MarketTown],['palace',HighCastle]]){
    const district=new build(compact);
    try { total+=inspect(district.group,city,compact); }
    finally { district.dispose(); }
  }
  assert.equal(total,compact?42916:64140,'original city-lindens blade count changed');
}
