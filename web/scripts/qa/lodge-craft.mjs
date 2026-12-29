// From web, run node --single-threaded scripts/qa/lodge-craft.mjs
// Use the real terrain, collisions and assembled meshes without a renderer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const src = new URL('../../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) id = new URL(id.slice(2), src).href;
    if (id.startsWith('.') && context.parentURL?.startsWith(src.href)) id = new URL(id, context.parentURL).href;
    if (!id.startsWith(src.href)) return next(id, context);
    if (id.endsWith('.json')) return { ...next(id, context), importAttributes: { type: 'json' } };
    return next(id.endsWith('.ts') ? id : id + '.ts', context);
  },
  load(url, context, next) {
    if (!url.startsWith(src.href) || !url.endsWith('.ts')) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform', sourceUrl: url });
    return { format: 'module', source, shortCircuit: true };
  },
});
const { LODGES, deskAt, hitsLodge, lodgeFloor } = await import('@/world/render/lodgeSites');
const { dressLodge, turning } = await import('@/world/render/lodgeJoinery');
const { furnishLodge } = await import('@/world/render/lodgeRoom');
const { SURFACE } = await import('@/world/render/painterly/lodgePaint');
const { AdventureCommons } = await import('@/world/render/AdventureCommons');
const { hillsideCraft } = await import('@/world/render/hillsideCraft');
hooks.deregister();

// Compare the smooth side, rim directions and both closures to the former
// lathe. Only the duplicate centres and seam are allowed to disappear.
for (const n of [4, 6, 8, 9, 10, 12, 16]) {
  const old = new THREE.CylinderGeometry(.09, .36, .2, n);
  const cut = turning(.09, .36, .2, n);
  for (const name of ['position', 'normal']) {
    const before = old.attributes[name], after = cut.attributes[name];
    for (let i = 0; i < n; i++) {
      for (const [a, b] of [[0, 0], [n + 1, n], [3*n + 2, 2*n], [5*n + 3, 3*n]]) {
        const p = new THREE.Vector3().fromBufferAttribute(before, i + a);
        assert.ok(p.distanceTo(new THREE.Vector3().fromBufferAttribute(after, i + b)) < 1e-6);
      }
    }
  }
  assert.equal(cut.index.count, old.index.count - 12);
  old.dispose();
  cut.dispose();
}

const report = { rooms: 0, vertices: 0, triangles: 0, oldVertices: 0, oldTriangles: 0,
  addedTriangles: 0, collisionSamples: 0, walkSamples: 0, sightLines: 0, batches: [] };
for (const a of LODGES) {
  const { d, half: w, counter: k } = a;
  const g = furnishLodge(a), mesh = new THREE.Mesh(g);
  const { position, room, normal, ink } = g.attributes;
  const vertices = position.count, triangles = g.index.count / 3;
  // Before the joinery pass, including 3 tread stones per additional step.
  const [oldVertices, oldTriangles] = a.lake ? [13612, 7964] : {
    companions: [13075, 7536], forge: [10852, 6008], routes: [11608, 6932],
  }[a.use];
  const extra = a.steps - (a.lake ? 13 : 3);
  assert.ok(vertices <= oldVertices + extra * 72 && triangles <= oldTriangles + extra * 36, a.id);
  assert.ok(g.index.array instanceof Uint16Array);
  assert.equal(g.groups.length, 0);
  report.rooms++;
  report.vertices += vertices;
  report.triangles += triangles;
  report.oldVertices += oldVertices + extra * 72;
  report.oldTriangles += oldTriangles + extra * 36;

  // Every new triangle must sit in solid wall, cupboard or counter space.
  // Check the baked vertices and normals, including the rotated lake house.
  const additions = [];
  for (const _ of dressLodge(a, ([kind], points) => {
    for (const point of points) additions.push([kind, point]);
  })) { /* drain incremental geometry */ }
  const start = vertices - additions.length;
  const world = ([u, y, v]) => {
    const [x, z] = a.at(u, v);
    return new THREE.Vector3(x, a.floor + y, z);
  };
  const solid = ([u, y, v]) => {
    assert.ok(hitsLodge(...a.at(u, v), 0, a.floor + y), a.id + ' outside solid ' + [u,y,v]);
    report.collisionSamples++;
  };
  for (const [offset, [kind, point]] of additions.entries()) {
    const idx = start + offset;
    solid(point);
    assert.equal(kind, ink.getW(idx));
    assert.ok(world(point).distanceTo(new THREE.Vector3().fromBufferAttribute(position, idx)) < .00004);
  }
  const local = i => new THREE.Vector3().fromBufferAttribute(room, i);
  let added = 0;
  for (let j = 0; j < g.index.count; j += 3) {
    const i = g.index.getX(j);
    if (i < start) continue;
    const facet = new THREE.Triangle(local(i), local(g.index.getX(j+1)), local(g.index.getX(j+2)));
    solid(facet.getMidpoint(new THREE.Vector3()).toArray());
    const n = facet.getNormal(new THREE.Vector3()).applyAxisAngle(new THREE.Vector3(0,1,0), a.yaw);
    assert.ok(facet.getArea() > .00001 && n.dot(new THREE.Vector3().fromBufferAttribute(normal, i)) > .96, a.id);
    added++;
  }
  assert.ok(added > 0);
  report.addedTriangles += added;
  for (const u of [-.36, 0, .36]) {
    for (let i = 0; i <= 70; i++) {
      const v = THREE.MathUtils.lerp(a.foot - .01, k + 1.04, i / 70);
      const [x,z] = a.at(u,v);
      assert.ok(!hitsLodge(x,z,.45) && Number.isFinite(lodgeFloor(x,z)), a.id + ' blocked');
      if (i === 70) assert.equal(deskAt(x,z), a);
      report.walkSamples++;
    }
  }

  // First visible triangle from reachable eye positions. Check retained
  // features too so a new insert cannot hide the interaction emblem.
  function visible(name, from, to, materials, fresh = true) {
    assert.ok(!hitsLodge(...a.at(from[0], from[2]), .45), a.id + ' viewpoint ' + name);
    const origin = world(from), target = world(to);
    const ray = new THREE.Raycaster(origin, target.clone().sub(origin).normalize());
    const hit = ray.intersectObject(mesh, false)[0];
    const index = hit?.face?.a;
    assert.ok(hit && hit.point.distanceTo(target) < .19 && (index >= start) === fresh &&
      materials.includes(ink.getW(index)), a.id + ' hidden ' + name);
    report.sightLines++;
  }
  const eye = [0,1.62,0], door = [.35,1.63,d-.68], desk = [-.63,1.62,k+1.4];
  const { brass, paper, bronze, fabric, clay, stone } = SURFACE;
  visible('fan', door, [.773,2.73,-d+.23], [fabric,bronze,clay,paper]);
  visible('seal', door, [0,1.58,-d+.45], [brass,fabric], false);
  for (const s of [-1,1]) {
    visible('lamp', door, [1.92*s,1.74,-d+.58], [paper], false);
    visible('pane', eye, [s*(w-.23),2.28,-.12], [paper]);
    visible('sash', eye, [s*(w-.23),2.035+Math.min(1.69,a.top-a.floor-2.545)*.357,.973*s-.12], [brass]);
    for (const wing of [-1,1]) visible('shutter', [s*1.35,1.62,0], [s*a.windowX+wing*.675,1.968,d-.245], [brass]);
  }
  visible('roll', desk, [-1.33,1.129,k+.254], [stone]);
  visible('fruit', desk, [-1.184,1.134,k+.266], [stone]);
  visible('linen', eye, [-w+.532,1.034,.17], [fabric]);
  visible('flask', eye, [w-.48,.998,.38], [clay]);
  visible('tea', eye, [w-.47,.909,-.281], [clay]);
  mesh.material.dispose();
  g.dispose();
}

for (const compact of [false, true]) {
  const camp = new AdventureCommons(undefined, compact);
  let batches = 0, vertices = 0, triangles = 0;
  const materials = new Set();
  camp.group.traverse(node => {
    if (!node.geometry?.attributes.room) return;
    const g = node.geometry;
    assert.ok(g.index.array instanceof Uint16Array && !g.groups.length);
    vertices += g.attributes.room.count;
    triangles += g.index.count / 3;
    batches++;
    materials.add(node.material);
  });
  // Wall details now share the four room batches. Account for their exact
  // indices independently, keeping the furniture budgets unchanged.
  let trimVertices=0, trimTriangles=0;
  for (const site of LODGES) {
    const generator=hillsideCraft(site,compact);
    let step=generator.next();
    while (!step.done) step=generator.next();
    const trim=step.value;
    trimVertices+=trim.attributes.position.count;
    trimTriangles+=trim.index.count/3;
    trim.dispose();
  }
  assert.deepEqual([batches,materials.size,vertices,triangles],
    [4,1,report.vertices+trimVertices,report.triangles+trimTriangles]);
  report.batches.push({compact, batches, vertices, triangles});
  camp.dispose();
}
assert.equal(report.rooms, 10);
console.log(JSON.stringify({ status: 'PASS', ...report }));
