// node --single-threaded --v8-pool-size=1 scripts/qa/wind-crags.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!id.startsWith('@/') && !(id.startsWith('.') && context.parentURL?.startsWith(src.href))) return next(id, context);
    const url = id.startsWith('@/') ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (!/\.(ts|js|json)$/.test(url.pathname)) url.pathname += '.ts';
    return { url: url.href, shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith(src.href) || !/\.(ts|json)$/.test(url)) return next(url, context);
    const text = readFileSync(new URL(url), 'utf8');
    const source = url.endsWith('.json') ? 'export default ' + text : stripTypeScriptTypes(text, { mode: 'transform' });
    return { format: 'module', shortCircuit: true, source };
  },
});
globalThis.document = { createElement: () => ({
  getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
}) };
const { PineAndCrystalGroves, sampleContinentHeight: ground } = await import('@/world/render/macroTerrain');
const { SANCTUARIES } = await import('@/world/rpg/sanctuaries');
const { crowdsLodge } = await import('@/world/render/lodgeSites');
const { createAaaMaterial } = await import('@/world/render/aaaMaterials');
const { duneCover } = await import('@/world/render/painterly/dunes');
const { GroveDraws } = await import('@/world/render/groveTiles');
const { passClip, setPassWindow, resetPassWindow } = await import('@/world/render/passClip');
const shader = material => {
  const program = { ...THREE.ShaderLib.lambert, uniforms: {} };
  material.onBeforeCompile(program, {});
  return program;
};

// Clip each original or carved rib where it enters the terrain.
function exposed(a, b) {
  if (a.y <= ground(a.x, a.z)) return 0;
  if (b.y >= ground(b.x, b.z)) return a.distanceTo(b);
  const p = new THREE.Vector3();
  let lo = 0, hi = 1;
  for (let i = 0; i < 10; i++) {
    const t = (lo + hi) / 2;
    p.lerpVectors(a, b, t);
    if (p.y > ground(p.x, p.z)) lo = t;
    else hi = t;
  }
  return lo * a.distanceTo(b);
}

// Independently deform every vertex before building reference bounds.
// The test also models bufferSubData, including an interrupted upload.
function auditPasses(grove, source, compact) {
  const scene = new THREE.Scene(), main = new GroveDraws(), mirror = new GroveDraws();
  scene.add(grove.group);
  scene.updateMatrixWorld(true);
  const owner = source.parent, slot = owner.children.indexOf(source);
  const {position, windCut, windOxide} = source.geometry.attributes;
  const p = new THREE.Vector3(), q = new THREE.Vector3(), m = new THREE.Matrix4();
  const boxes = Array.from({length:source.count},(_,i)=>{
    const box = new THREE.Box3();
    source.getMatrixAt(i,m);
    for(let j=0;j<position.count;j++) {
      p.fromBufferAttribute(position,j).lerp(q.fromBufferAttribute(windCut,j),windOxide.getW(i));
      box.expandByPoint(p.applyMatrix4(m));
    }
    return box;
  });
  const storage = new Map(), pages = new Set();
  function upload(a) {
    if(!storage.has(a))storage.set(a,a.array.slice());
    const gpu = storage.get(a);
    assert.ok(a.updateRanges.length<=1);
    for(const {start,count} of a.updateRanges) {
      assert.ok(start>=0 && count>0 && start+count<=gpu.length);
      gpu.set(a.array.subarray(start,start+count),start);
    }
    a.clearUpdateRanges();
    return gpu;
  }
  let removed=0;
  function verify(cam) {
    const visible = new THREE.Frustum().setFromProjectionMatrix(passClip(m,cam));
    const page = owner.children[slot];
    assert.notEqual(page,source);
    assert.equal(page.material,source.material);
    assert.equal(page.boundingSphere,source.boundingSphere);
    assert.equal(page.castShadow,false);
    assert.equal(page.renderOrder,source.renderOrder);
    assert.equal(page.visible,page.count>0);
    assert.equal(page.count%3,0);
    if(!pages.has(page)) {
      pages.add(page);
      assert.deepEqual(page.geometry.index.array,source.geometry.index.array);
      for(const name of ['position','normal','uv','windCut','windTint'])
        assert.deepEqual(page.geometry.attributes[name].array,source.geometry.attributes[name].array);
    }
    const matrices = upload(page.instanceMatrix), oxide = upload(page.geometry.attributes.windOxide);
    let kept=0;
    for(let i=0;i<boxes.length;i++) {
      if(kept===page.count || matrices[kept*16+12]!==source.instanceMatrix.array[i*16+12]) {
        assert.ok(!visible.intersectsBox(boxes[i]),'potentially visible crag removed');
        removed++;
        continue;
      }
      for(let k=0;k<16;k++)assert.equal(matrices[kept*16+k],source.instanceMatrix.array[i*16+k]);
      for(let k=0;k<4;k++)assert.equal(oxide[kept*4+k],windOxide.array[i*4+k]);
      kept++;
    }
    assert.equal(kept,page.count);
    return page;
  }
  const pose = (eye,look) => {
    const cam = new THREE.PerspectiveCamera(49,16/9,.5,1500);
    cam.position.set(...eye); cam.lookAt(...look); cam.updateMatrixWorld();
    return cam;
  };
  const primary=pose([370.868,21.024,86.74],[386.324,20,86]);
  const reflected=pose([162,-6,78],[411,16,103]);
  reflected.projectionMatrix.elements[6]+=.07;
  setPassWindow(reflected,new THREE.Vector4(73,40,653,340),896,504);
  const capture=(pass,cam,from,shadow=THREE.PCFShadowMap)=>{
    pass.begin();pass.collect(source);
    pass.pack(scene,cam,from,false,shadow);
    return owner.children[slot];
  };
  capture(main,primary);
  const first=verify(primary), kept=first.count;
  assert.ok(kept>0 && kept<=source.count/2);
  const versions=()=>[first.instanceMatrix.version, first.geometry.attributes.windOxide.version];
  const stable=versions();
  main.setVisible(false);
  assert.equal(owner.children[slot],source);
  capture(mirror,reflected,primary);
  const alternate=verify(reflected);
  assert.notEqual(alternate.instanceMatrix.array.buffer,first.instanceMatrix.array.buffer);
  assert.notEqual(alternate.geometry.attributes.windOxide.array.buffer,first.geometry.attributes.windOxide.array.buffer);
  mirror.restore(scene);
  main.setVisible(true);
  assert.equal(verify(primary),first);
  main.restore(scene);
  capture(main,primary);
  assert.deepEqual(versions(),stable);
  main.restore(scene);
  const views=Array.from({length:72},(_,i)=>{
    const a=i*Math.PI/36;
    return pose([395,30,120],[395+80*Math.sin(a),15,120+80*Math.cos(a)]);
  });
  for(const [i,cam] of views.entries()) {
    const pass=i%2?mirror:main;
    if(i%2)setPassWindow(cam,new THREE.Vector4(20+i,30,681,404-i),896,504);
    capture(pass,cam,i%2?primary:undefined);
    if(i%7)verify(cam); // abandoned pass, no upload
    pass.restore(scene);
    assert.equal(owner.children[slot],source);
    resetPassWindow(cam);
  }
  resetPassWindow(reflected);
  assert.equal(capture(main,primary,undefined,THREE.VSMShadowMap),source);
  main.restore(scene);
  source.castShadow=true;
  assert.equal(capture(main,primary),source);
  main.restore(scene);
  source.castShadow=false;
  scene.overrideMaterial=source.material;
  assert.equal(capture(main,primary),source);
  main.restore(scene);
  scene.overrideMaterial=null;
  assert.equal(pages.size,2);
  assert.ok(removed>0);
  if(process.argv.includes('--timing')) {
    // Moving 32 m/s past the dune lip, then a fast pan around the basin.
    // Report complete CPU pack/restore cost. Time includes neither the
    // reference oracle above nor actual driver submission.
    const flight=Array.from({length:96},(_,i)=>{
      const x=355+i*32/60;
      return pose([x-15.456,21.024,86.74],[x,20,86]);
    });
    for(const [route,cameras] of [['flight',flight],['pan',views]]) {
      const times=[];
      let uploads=0, bytes=0, triangles=0;
      for(let run=0;run<29;run++) {
        const start=performance.now();
        for(const cam of cameras) {
          const page=capture(main,cam);
          const a=page.instanceMatrix, b=page.geometry.attributes.windOxide;
          if(run===28) {
            triangles+=page.count*page.geometry.index.count/3;
            if(a.updateRanges.length)uploads++;
            bytes+=4*((a.updateRanges[0]?.count??0)+(b.updateRanges[0]?.count??0));
          }
          a.clearUpdateRanges(); b.clearUpdateRanges();
          main.restore(scene);
        }
        if(run>=6)times.push((performance.now()-start)*1000/cameras.length);
      }
      times.sort((a,b)=>a-b);
      console.log({compact,route,medianUs:times[11],p95BlockUs:times[21],uploads,
        frames:cameras.length,meanBytes:Math.round(bytes/cameras.length),
        meanTriangles:Math.round(triangles/cameras.length)});
    }
  }
  windOxide.needsUpdate=true;
  assert.equal(capture(main,primary),source,'edited instance data must use the original mesh');
  main.restore(scene);
  let released=0;
  for(const page of pages)for(const object of [page,page.geometry])
    object.addEventListener('dispose',()=>released++);
  main.dispose(); mirror.dispose();
  console.log({compact,kept,submitted:kept*source.geometry.index.count/3,removed,views:views.length});
  return ()=>assert.equal(released,4);
}

for (const compact of [false, true]) {
  const grove = new PineAndCrystalGroves(compact, [], ground, SANCTUARIES, crowdsLodge);
  const batches = [];
  grove.group.traverse(node => { if (node.geometry?.attributes.windCut) batches.push(node); });
  assert.equal(batches.length, 1);
  const [mesh] = batches, geo = mesh.geometry;
  assert.ok(mesh.isInstancedMesh && !mesh.castShadow);
  const { position, windCut, windTint, windOxide } = geo.attributes;
  const { radialSegments: around, heightSegments: rows } = geo.parameters;
  const faces = compact ? 5 : 7;
  assert.equal(windOxide.count, mesh.count);
  const base = createAaaMaterial({ kind: 'darkBasalt', color: '#6b5c58', mossStrength: .14 });
  const program = shader(mesh.material);
  assert.equal(program.fragmentShader, shader(base).fragmentShader);
  assert.notEqual(base.customProgramCacheKey(), mesh.material.customProgramCacheKey());
  assert.match(program.vertexShader, /mix\(position, windCut, windOxide.a\)/);
  assert.match(program.vertexShader, /mix\(objectTint, windTint \* windOxide.rgb, windOxide.a\)/);
  base.dispose();

  // Convexity protects every intermediate blend at the edge of the basin.
  const point = (i, t) => new THREE.Vector3().fromBufferAttribute(position, i)
    .lerp(new THREE.Vector3().fromBufferAttribute(windCut, i), t);
  const hues = new Set();
  for (let i = 0; i < windCut.count; i++) {
    hues.add(new THREE.Color().fromBufferAttribute(windTint, i).getHex());
    for (const t of [0, 1]) {
      const { x, y, z } = point(i, t);
      assert.ok(Math.abs(y) <= 1.900001);
      const edge = (.18 + .77 * (1.9 - y) / 3.8) * Math.cos(Math.PI / faces);
      for (let j = 0; j < faces; j++) {
        const a = (2 * j + 1) * Math.PI / faces;
        assert.ok(x * Math.sin(a) + z * Math.cos(a) <= edge + 1e-6, 'outside the original crag');
      }
    }
  }
  assert.ok(hues.size >= 40);
  for (const t of [0, .25, .5, .75, 1]) for (let j = 0; j < geo.index.count; j += 3) {
    const [a,b,c] = [0,1,2].map(k => point(geo.index.getX(j+k), t));
    const n = b.sub(a).cross(c.sub(a));
    assert.ok(n.lengthSq() > 1e-9, 'collapsed triangle');
    assert.ok(j < geo.groups[0].count ? n.x*a.x + n.z*a.z > 0 : n.y*a.y > 0, 'inverted face');
  }
  const matrix = new THREE.Matrix4();
  const sites = grove.stoneBounds.slice(-mesh.count / 3);
  let changed = 0, original = 0, carved = 0;
  for (let i = 0; i < mesh.count; i++) {
    const site = sites[Math.floor(i / 3)];
    const weight = windOxide.getW(i);
    assert.ok(Math.abs(weight - duneCover(site.x, site.z, site.y)) < 1e-6);
    mesh.getMatrixAt(i, matrix);
    const center = new THREE.Vector3().setFromMatrixPosition(matrix);
    const scale = (site.radius - .15) / 1.14 * (.95 - (i % 3) * .22);
    assert.ok(Math.abs(center.y - site.y - .72 * scale) < .0001);
    assert.ok(Math.abs(Math.hypot(center.x-site.x, center.z-site.z) - .5 * scale) < .0001);
    assert.ok(grove.obstacleTop(site.x, site.z, 0) >= site.top);
    if (weight <= .15) continue;
    changed++;
    for (let k = 0; k < around; k++) {
      original = Math.max(original, exposed(point(k, 0).applyMatrix4(matrix),
        point(k + rows * (around + 1), 0).applyMatrix4(matrix)));
      for (let j = 0; j < rows; j++) {
        const v = j * (around + 1) + k;
        carved = Math.max(carved, exposed(point(v, weight).applyMatrix4(matrix),
          point(v + around + 1, weight).applyMatrix4(matrix)));
      }
    }
  }
  assert.ok(changed >= 20 && original > 5 && carved < 1.45);
  console.log({ compact, instances: mesh.count, changed, hues: hues.size, original, carved,
    extraTriangles: mesh.count * (geo.index.count / 3 - faces * 4) });
  const released=auditPasses(grove,mesh,compact);
  grove.dispose();
  released();
}
