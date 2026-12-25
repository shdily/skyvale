// CPU-only equivalence against the displaced r170 plane and binary search.
import { createServer } from 'vite';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

function reference(plane, fallback) {
  const p = plane.attributes.position;
  const {widthSegments:w,heightSegments:h} = plane.parameters;
  const stride = w+1;
  const X = i => p.getX(i), Z = i => p.getZ(i*stride);
  function find(t, hi, knot) {
    let lo = 0;
    while (hi-lo > 1) {
      const mid = (lo+hi) >> 1;
      if (knot(mid) > t) hi = mid;
      else lo = mid;
    }
    return lo;
  }
  return (x,z) => {
    if (x<X(0) || x>X(w) || z<Z(0) || z>Z(h)) return fallback(x,z);
    const i = find(x,w,X), j = find(z,h,Z), k = i + stride*j;
    const u = (x-X(i))/(X(i+1)-X(i)), v = (z-Z(j))/(Z(j+1)-Z(j));
    const east = p.getY(k+1), south = p.getY(k+stride);
    return u+v<=1 ? east*u+south*v+p.getY(k)*(1-u-v)
      : east*(1-v)+south*(1-u)+p.getY(k+stride+1)*(u+v-1);
  };
}
const vite=await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
const load = name => vite.ssrLoadModule('/src/world/render/'+name+'.ts');
try {
  const {continentAxes,bakeTerrainAtlas} = await load('macroTerrain');
  const {terrainPlane} = await load('terrainPlane');
  const {terrainSampler} = await load('terrainSampler');
  const {TERRAIN_W:w,TERRAIN_D:d} = await load('terrainAtlas');
  const bytes = bakeTerrainAtlas();
  let offset = 8+512*512*4;
  const results = [];
  for (const compact of [false,true]) {
    const {xs,zs} = continentAxes(compact);
    const n = xs.length*zs.length;
    const heights = new Float32Array(bytes.buffer,offset,n);
    offset += 4*n;
    // Force the analytical fallback at both edges and a central sample.
    heights[0] = heights[n-1] = heights[n>>1] = NaN;
    const fallback = (x,z) => .1*x-.2*z;
    const start = performance.now();
    const base = new THREE.PlaneGeometry(w,d,xs.length-1,zs.length-1);
    base.rotateX(-Math.PI/2);
    for (let k=0;k<n;k++) {
      const x = xs[k%xs.length], z = zs[Math.floor(k/xs.length)];
      base.attributes.position.setXYZ(k,x,Number.isFinite(heights[k])?heights[k]:fallback(x,z),z);
    }
    base.computeVertexNormals();
    const middle = performance.now();
    const plane = terrainPlane(w,d,xs,zs,heights,fallback);
    const end = performance.now();
    assert.deepEqual(plane.parameters,base.parameters);
    assert.deepEqual(plane.index.array,base.index.array);
    for (const key of ['position','normal','uv']) {
      assert.ok(Buffer.from(plane.attributes[key].array.buffer).equals(Buffer.from(base.attributes[key].array.buffer)),key);
    }
    const old = reference(base,fallback), sample = terrainSampler(plane,fallback);
    const p = plane.attributes.position;
    const compare = (x,z) => assert.equal(sample(x,z),old(x,z));
    for (let i=0;i<n;i++) compare(p.getX(i),p.getZ(i));
    for (const x of [xs[0]-1,xs[0],xs.at(-1),xs.at(-1)+1])
      for (const z of [zs[0]-1,zs[0],zs.at(-1),zs.at(-1)+1]) compare(x,z);
    const probe = fn => {
      let sum = 0;
      for (let j=0;j<512;j++) for (let i=0;i<512;i++)
        sum += fn(xs[0]+w*(i+.5)/512,zs[0]+d*(j+.5)/512) ?? 0;
      return sum;
    };
    probe(compare);
    const t0 = performance.now(), a = probe(old), t1 = performance.now(), b = probe(sample), t2 = performance.now();
    assert.equal(a,b);
    results.push({compact,vertices:n,triangles:plane.index.count/3,queries:n+16+512*512,
      buildMs:[middle-start,end-middle],sampleMs:[t1-t0,t2-t1]});
    base.dispose();
    plane.dispose();
  }
  console.log(JSON.stringify(results));
  if (process.argv[2]) await writeFile(process.argv[2],JSON.stringify(results,null,2));
} finally {
  await vite.close();
}
