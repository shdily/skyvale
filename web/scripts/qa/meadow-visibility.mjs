// Exercise the production block list with independent point projection.
// Include tile seams, negative coordinates, rolled and off-axis views.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import * as THREE from 'three';

const { values } = parseArgs({ options: { root: { type: 'string' } } });
const web = resolve(values.root || fileURLToPath(new URL('../../', import.meta.url)));
async function moduleAt(file) {
  // Resolve relative imports before loading the in-memory module. Share
  // the test's Three instance so all cameras and meshes use the same classes.
  const { outputFiles } = await build({
    absWorkingDir: web, entryPoints: ['src/world/render/painterly/' + file + '.ts'],
    bundle: true, write: false, platform: 'node', format: 'esm',
    plugins: [{ name: 'shared-three', setup(api) {
      api.onResolve({filter:/^three$/}, () => ({path:import.meta.resolve('three'), external:true}));
    }}],
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}
const {groupRoots} = await moduleAt('meadowPlacement');
const {meadowBlocks,GrowthMask} = await moduleAt('meadowBlocks');
const camera = new THREE.PerspectiveCamera(52,2.16,.08,1500);
const vp = new THREE.Matrix4();
const point = new THREE.Vector3();
let seed = 8291;
const random = () => ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
for (const [tile,count] of [[30,150000],[104,250000],[84,110000]]) {
  const roots = groupRoots(Float32Array.from({length:4*count}, random));
  const blocks = meadowBlocks(roots,tile);
  const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry());
  blocks.attach(mesh);
  const seen = new Uint8Array(count);
  let submitted = 0, checked = 0;
  for (let i=0;i<48;i++) {
    camera.position.set((random()-.5)*900,random()*58-3,(random()-.5)*500);
    if (i%5===0) camera.position.x = -tile*.5;
    camera.rotation.set((random()-.5)*2.6,random()*Math.PI*2,(random()-.5)*.35,'YXZ');
    camera.setViewOffset(1920,1080,(random()-.5)*500,0,1920,1080);
    camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    mesh.onBeforeRender(null,null,camera);
    const {instanceCount:n} = mesh.geometry;
    assert.ok(n<=count);
    submitted+=n;
    seen.fill(0);
    const ids=blocks.uniforms.tVisibleBlocks.value.image.data;
    for(let k=0;k<n;k+=64) {
      const start=ids[k>>6];
      assert.ok(k===0 || start>ids[(k>>6)-1]);
      assert.ok(start+Math.min(64,n-k)<=count);
      seen.fill(1,start,start+Math.min(64,n-k));
    }
    for(let k=0;k<count;k++) {
      if(seen[k]) continue;
      const x=roots[k*4]*tile,z=roots[k*4+1]*tile;
      point.set(x+Math.floor((camera.position.x-x)/tile+.5)*tile+(random()-.5)*3,
        random()*90-8,z+Math.floor((camera.position.z-z)/tile+.5)*tile+(random()-.5)*3);
      point.applyMatrix4(vp);
      checked++;
      if(Math.max(Math.abs(point.x),Math.abs(point.y),Math.abs(point.z))<=1) {
        throw Error('Visible root culled at '+[tile,i,k]);
      }
    }
  }
  console.log({tile,count,views:48,submitted:submitted/(48*count),checked});
  assert.ok(checked>count*5);
  blocks.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
}

// A green neighbour can have too little bilinear weight anywhere inside
// the block. Conversely a long block can straddle a peak at a cell boundary
// even when all four of the block's outer corners are bare.
{
  const mask=new GrowthMask(new THREE.Vector4(-4,-4,1/8,8),8);
  const data=new Float32Array(8*8*4);
  data[4*(4*8+4)+1]=1; // centre (.5,.5)
  mask.bake(data);
  assert.equal(mask.empty(0,0,.01,.01),true);
  assert.equal(mask.empty(0,0,.05,.05),false);
  assert.equal(mask.empty(0,0,2,2),false);
  assert.equal(mask.empty(.5,.5,0,0),false);
  for(const x of [0,7]) for(const z of [0,7]){
    data.fill(0);
    data[4*(z*8+x)+1]=.29999;
    mask.bake(data);
    const side=x?1:-1,end=z?1:-1;
    assert.equal(mask.empty(side*4,end*4,0,0),false);
    assert.equal(mask.empty(side*4.5,end*4.5,.5,.5),false);
    assert.equal(mask.empty(side*4.5,end*4.5,.1,.1),true);
  }
}

// A sparse, clamped ground texture, including cells on either side of the
// half-float cutoff. Check retained blocks against an independent sample
// of the four texels and both distances in meadowPlacement.ts.
{
  const n=128, span=192, corner=-span/2;
  const mask=new GrowthMask(new THREE.Vector4(corner,corner,1/span,span),n);
  assert.equal(mask.empty(0,0,1,1),false);
  const ground=new Float32Array(n*n*4);
  mask.bake(ground);
  assert.equal(mask.empty(0,0,1,1),true);
  for(let z=0;z<n;z++) for(let x=0;x<n;x++){
    ground[4*(z*n+x)+1]=x%14<2&&z%7<4?1:x%9===0 ? .29999 : .12;
  }
  mask.bake(ground);
  const g=(x,z)=>ground[4*(Math.min(n-1,Math.max(0,z))*n+Math.min(n-1,Math.max(0,x)))+1];
  const tile=104,count=64097,fade=[32,42,8,13],roots=groupRoots(Float32Array.from({length:count*4},random));
  const view=meadowBlocks(roots,tile,mask,fade);
  const mesh=new THREE.Mesh(new THREE.InstancedBufferGeometry());
  view.attach(mesh);
  let kept=0,omitted=0;
  const seen=new Uint8Array(count);
  for(let i=0;i<48;i++){
    camera.position.set(i%4===0?corner:(random()-.5)*span*1.2,5+random()*9,(random()-.5)*span*1.2);
    camera.rotation.set(-.4,random()*Math.PI*2,0,'YXZ');
    camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    mesh.onBeforeRender(null,null,camera);
    const ids=view.uniforms.tVisibleBlocks.value.image.data;
    seen.fill(0);
    const total=mesh.geometry.instanceCount;
    for(let j=0;j<total;j+=64) seen.fill(1,ids[j>>6],ids[j>>6]+Math.min(64,total-j));
    omitted+=count-total;
    const wrap=(v,c)=>v*tile+Math.floor(c/tile-v+.5)*tile;
    for(let j=0;j<count;j++){
      const x=wrap(roots[4*j],camera.position.x),z=wrap(roots[4*j+1],camera.position.z);
      if(Math.abs(x)>span/2||Math.abs(z)>span/2) continue;
      const r=Math.hypot(x-camera.position.x,z-camera.position.z);
      if(r+(roots[4*j+2]-.5)*fade[2]>=fade[1] || r+(roots[4*j+3]-.5)*3<=fade[3]-2)continue;
      const gx=(x-corner)*n/span-.5,gz=(z-corner)*n/span-.5;
      const a=Math.floor(gx),b=Math.floor(gz);
      const line=t=>g(a,t)*(1-(gx-a))+g(a+1,t)*(gx-a);
      if(line(b)*(1-(gz-b))+line(b+1)*(gz-b)<.2999)continue;
      point.set(x,0,z).applyMatrix4(vp);
      if(Math.max(Math.abs(point.x),Math.abs(point.y),Math.abs(point.z))>1)continue;
      assert.equal(seen[j],1,'Lost root at '+[i,j,x,z]);
      kept++;
    }
  }
  assert.ok(kept>1000&&omitted>count*20);
  console.log({kept,omitted});
  view.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
}
