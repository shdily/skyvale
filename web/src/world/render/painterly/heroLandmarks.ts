import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painterlyAir } from './air';
import { broadleafCrown, createCrownMaterial } from './crowns';
import { createCutStone, pointedArch } from './cutStone';
import { createPieceMaterial, MasonryBatch } from './masonry';
import { createPainterlySolid, paintSolid } from './paint';
import { SUN_DIAL } from '../heroSites';
import { relicPaint } from './relic';

type Parts = THREE.BufferGeometry[];
const turn = Math.PI / 4;

/** One draw per pigment. Keep the roof instances and brush centres in their native layouts. */
function assemble(parent: THREE.Group, name: string, parts: Parts, material: THREE.Material) {
  const geometry = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];
  if (parts.length > 1) for (const part of parts) part.dispose();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

// The octagonal shafts and roofs have a flat face towards the entrance.
function drum(x: number, z: number, base: number, top: number, r: number, upper = r, sides = 8) {
  return new THREE.CylinderGeometry(upper, r, top - base, sides, 1, false, -Math.PI / sides)
    .translate(x, (base + top) / 2, z);
}

export function buildSummitCitadel() {
  const root = new THREE.Group();
  root.name = 'summit-tide-observatory';
  const stone: Parts = [], bronze: Parts = [], windows: Parts = [], warm:Parts=[], cool:Parts=[];
  const tiles = new MasonryBatch();
  stone.push(drum(0, 0, 0, 1.24, 13.8, 13.55, 16), drum(0, 0, 1.2, 1.49, 13.25, 13.25, 16));
  for (let step = 0; step < 3; step++) {
    tiles.box(0, 0.74 + step * 0.1, 13.89 - step * 0.53, 6.6 - step * 0.32, 1.1, 0.57, 0, '#af9b85');
  }

  // A through gate with a springing ledge under the first wedge on each jamb.
  const archStone = createCutStone('#d9c4a0', 'arch');
  const arch = pointedArch(2.5, 0.8, 1.38, archStone).geometry;
  assemble(root, 'twin-gate-orders', [arch.clone().translate(0, 6, -5.38), arch.translate(0, 6, 5.38)], archStone);
  for (const side of [-1, 1]) {
    // Two side chapels branch off the main passage. A structural pier
    // carries the central drum, leaving room on either side for the player.
    const x=side*2.50;
    tiles.box(x,1.68,0,1.24,.4,1.25,0,'#8d7765');
    stone.push(drum(x,0,1.85,7.13,.54,.42));
    tiles.box(x,7.24,0,1.15,.27,1.15,0,'#dcc5a2');
    tiles.box(x,8.35,0,.93,2.01,10.33,0,'#bfa990');
    for(const sign of [-1,1]) {
      tiles.wall(5.77*side,1.4,5.45*sign,6.73,8.15,1.24,0,'#beae94');
      tiles.wall(8.71*side,1.4,3.31*sign,3.7,8.15,.78,Math.PI/2,'#bfb498');
      tiles.box(8.71*side,5.08,1.44*sign,.98,5.24,.2,0,'#e1c593');
      tiles.box(8.69*side,5.08,.52*sign,.28,5.24,.08,0,'#705541');
    }
    tiles.wall(8.71*side,1.4,0,3,1.15,.78,Math.PI/2,'#a09088');
    tiles.wall(8.71*side,7.67,0,3,1.88,.78,Math.PI/2,'#b3a48a');
    tiles.pane(8.71*side,5.10,0,2.91,5.18,.11,Math.PI/2,side<0?'#85ccec':'#ffc76f');
    tiles.inlay(5.2*side,1.50,0,5.27,.029,6.45,0,'#556679');
    tiles.inlay(5.2*side,1.52,0,2.93,.012,2.93,Math.PI/4,'#b79856');
    tiles.inlay(5.2*side,1.534,0,2.56,.015,2.56,Math.PI/4,'#3b5372');
    // These are two matching instruments fed from opposite windows. The
    // shadow line on the gilt face is reflected in the cool chapel.
    const u=SUN_DIAL.x*side, v=SUN_DIAL.z;
    stone.push(drum(u,v,1.45,1.68,SUN_DIAL.radius,.81,12),
      drum(u,v,1.66,2.29,.58,.47,12),drum(u,v,2.29,2.42,.72,.77,12));
    bronze.push(drum(u,v,1.68,1.76,.66,.62,12),drum(u,v,2.4,2.47,.77,.73,12),
      drum(u,v,2.45,2.59,.24,.19),drum(u,v,3.78,3.88,.14,.07),
      new THREE.TorusGeometry(.70,.044,6,36).translate(u,3.13,v),
      new THREE.TorusGeometry(.59,.021,5,32).rotateY(side*.67).translate(u,3.13,v));
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      bronze.push(new THREE.BoxGeometry(.035,i%3?.079:.15,.07).rotateZ(a)
        .translate(u-.65*Math.sin(a),3.13+.65*Math.cos(a),v+.041));
    }
    // A half rose, its vertical reeds echoing the twin lanterns overhead.
    for(let i=-3;i<=3;i++){
      const rise=1.35+Math.sqrt(9-i*i)*.53;
      tiles.box(u+i*.47,3.02+rise*.5,-4.79,.47,rise+.19,.15,0,'#705338');
      tiles.pane(u+i*.47,3.02+rise*.5,-4.68,.36,rise,.095,0,side<0?'#72bddb':'#ffd18a');
    }
    tiles.box(u,2.91,-4.64,3.7,.26,.52,0,'#e3bf8a');
    const facet = new THREE.OctahedronGeometry(.365).scale(.95,1.47,.95).rotateY(.38).translate(u,3.13,v);
    if(side<0)cool.push(facet);else warm.push(facet);
    for(let i=-2;i<=2;i++)tiles.box(side*5.5,9.13,i*1.95,6.61,.42,.23,0,'#83705b');
    for (const end of [-1, 1]) {
      const x = 2.5 * side, z = 5.4 * end;
      tiles.box(x, 3.63, z, 0.88, 4.42, 1.37, 0, '#c6b099');
      tiles.box(x, 5.84, z, 1.26, 0.32, 1.64, 0, '#ebd4af');
      tiles.box(x, 1.94, z, 1.32, 0.94, 1.65, 0, '#91827e');
    }
  }
  stone.push(new THREE.BoxGeometry(18.73, 0.76, 11.84).translate(0, 9.86, 0));

  function lantern(x: number, z: number, base: number, top: number, radius: number) {
    stone.push(drum(x, z, base, top, radius),
      drum(x, z, base - 0.06, base + 1.5, radius + 0.58, radius + 0.22),
      drum(x, z, top - 0.86, top - 0.18, radius - 0.02, radius + 0.47));
    bronze.push(drum(x, z, top - 0.2, top + 0.04, radius + 0.5),
      drum(x, z, top - 5.05, top - 4.84, radius + 0.17));
    const wall = radius * Math.cos(turn / 2);
    for (let i = 0; i < 8; i++) {
      const a = i * turn;
      const face = (w: number, h: number, d: number, offset: number) =>
        new THREE.BoxGeometry(w, h, d).rotateY(a)
          .translate(x + Math.sin(a) * (wall + offset), top - 2.97, z + Math.cos(a) * (wall + offset));
      bronze.push(face(0.93, 3.39, 0.22, 0.04), face(0.09, 3.18, 0.1, 0.23));
      windows.push(face(0.69, 3.04, 0.08, 0.17));
      const corner = a + turn / 2;
      tiles.box(x + radius * Math.sin(corner), (base + top - 0.59) / 2, z + radius * Math.cos(corner),
        0.46, top - base - 0.65, 0.53, corner, '#dbbf98');
    }
  }
  for (const x of [-7.4, 7.4]) for (const z of [-6.6, 6.6]) {
    const eave = z > 0 ? 13.7 : 16.8;
    lantern(x, z, 1.46, eave, 2.35);
    tiles.roof(x, eave, z, 3.16, 5.25, '#395771');
    bronze.push(drum(x, z, eave + 5, eave + 6.31, 0.22, 0.04, 6));
  }

  // The two tide rings meet at the bearing above and below the hanging prism.
  lantern(0, 0, 10.15, 20.34, 5.14);
  stone.push(drum(0, 0, 20.36, 20.89, 5.33, 4.42), drum(0, 0, 27.4, 28.12, 3.84, 4.35));
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * turn;
    const x = 3.54 * Math.sin(a), z = 3.54 * Math.cos(a);
    stone.push(drum(x, z, 20.82, 27.48, 0.33, 0.25, 6));
    bronze.push(drum(x, z, 20.87, 21.29, 0.52, 0.43, 6), drum(x, z, 27, 27.45, 0.4, 0.54, 6));
  }
  for (const angle of [-0.27, 1.3]) {
    bronze.push(new THREE.TorusGeometry(2.92, 0.105, 5, 24).rotateY(angle).translate(0, 24.14, 0));
  }
  bronze.push(drum(0, 0, 20.84, 21.59, 0.68, 0.38), drum(0, 0, 26.69, 27.52, 0.38, 0.68),
    drum(0, 0, 35.77, 38, 0.36, 0.02));
  const prism = new THREE.OctahedronGeometry(1).scale(1.14, 2.76, 1.14).translate(0, 24.14, 0);
  tiles.roof(0, 28.06, 0, 4.72, 8.06, '#304b70');
  tiles.build(root, createPieceMaterial(), true);
  assemble(root, 'limestone-towers', stone, createCutStone('#c6b397', 'wall'));
  assemble(root, 'tide-rings-and-mullions', bronze, relicPaint('bronze', '#c18a4b'));
  assemble(root, 'lantern-panes', windows, relicPaint('enamel', '#f6d593', '#f2a55b', 0.48));
  assemble(root, 'sun-prism', warm, relicPaint('lens','#ffac38','#ffd273',.59));
  assemble(root, 'tide-prism', [...cool,prism], relicPaint('crystal', '#36b8c0', '#40dacf', 0.38));
  return root;
}

export function buildKnowledgeTree() {
  const root = new THREE.Group();
  root.name = 'golden-book-tree';
  // The western terrace dips along the outer rim. Keep the walkable apron low
  // and extend its skirt down through the lowest point rather than raising it.
  assemble(root, 'library-dais', [
    drum(0, 0, -0.94, 0.39, 6.8, 6.67, 16), drum(0, 0, 0.38, 0.63, 4.26, 4.18, 16),
    drum(0, 0, 0.62, 0.96, 3.26, 3.2, 16),
  ], createCutStone('#bbae91', 'flags'));
  const wood: Parts = [], bronze: Parts = [], vellum: Parts = [];
  const point = new THREE.Vector3(), centre = new THREE.Vector3();
  const radial = (a: number, r: number, y: number) => new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a));

  // Use the same arclength parameter for the taper, forks and pendant anchors.
  function bough(points: THREE.Vector3[], base: number, tip: number, rows: number, sides = 6) {
    const path = new THREE.CatmullRomCurve3(points);
    const branch = new THREE.TubeGeometry(path, rows, 1, sides, false);
    const position = branch.attributes.position;
    for (let j = 0; j <= rows; j++) {
      path.getPointAt(j / rows, centre);
      const r = THREE.MathUtils.lerp(base, tip, j / rows);
      for (let i = 0; i <= sides; i++) {
        const k = j * (sides + 1) + i;
        point.fromBufferAttribute(position, k).sub(centre).multiplyScalar(r).add(centre);
        position.setXYZ(k, point.x, point.y, point.z);
      }
    }
    branch.computeVertexNormals();
    paintSolid(branch, '#895439', { bark: true, scale: 3.6, moss: 0.24, seed: wood.length * 0.87 });
    wood.push(branch);
    return path;
  }

  function hangingBook(anchor: THREE.Vector3, yaw: number, drop: number) {
    const { x, y, z } = anchor;
    const spine = y - drop;
    bronze.push(drum(x, z, spine + 0.42, y, 0.032, 0.032, 5),
      drum(x, z, spine - 0.55, spine + 0.56, 0.092));
    for (const side of [-1, 1]) {
      // Turn each leaf around the binding, then rotate the open book outwards.
      const leaf = (w: number, h: number, depth: number, front: number, up = 0) =>
        new THREE.BoxGeometry(w, h, depth).translate(0.355 * side, 0, front)
          .rotateY(yaw - side * 0.38).translate(x, spine + up, z);
      bronze.push(leaf(0.72, 1.04, 0.08, -0.04));
      vellum.push(leaf(0.604, 0.91, 0.08, 0.035));
      for (const offset of [0.19, 0.02, -0.15]) {
        bronze.push(leaf(offset < 0 ? 0.24 : 0.4, 0.035, 0.018, 0.078, offset));
      }
    }
  }

  const tips = [new THREE.Vector3(-0.23, 11.78, 0.16)];
  const inner: THREE.Vector3[] = [];
  const trunk = bough([
    new THREE.Vector3(0, 0.45, 0), new THREE.Vector3(-0.52, 3.46, 0.37),
    new THREE.Vector3(0.57, 6.25, -0.21), new THREE.Vector3(0.19, 9.1, 0.51), tips[0],
  ], 1.48, 0.22, 13, 10);
  for (let i = 0; i < 8; i++) {
    const a = i * turn + 0.095 * Math.sin(i * 7.2);
    const outer = i % 2 === 0;
    bough([trunk.getPointAt(0.19), radial(a - 0.23, 1.97, 1.32), radial(a, 3.71, 0.72),
      radial(a + 0.11, outer ? 5.79 : 4.84, 0.24)], 0.67, 0.07, 4, 5);
    const end = radial(a, outer ? 6.78 : 5.51, 10.79 + 0.89 * Math.sin(2.25 * i));
    const limb = bough([trunk.getPointAt(outer ? 0.33 : 0.48),
      radial(a - 0.24, 2.23, outer ? 6.35 : 7.92), radial(a + 0.1, 4.16, 8.38 + 0.35 * Math.cos(i)),
      radial(a - 0.04, outer ? 6.19 : 5.02, end.y - 1.42), end], 0.63, 0.09, 8);
    tips.push(end);
    if (outer) {
      const fork = radial(a + 0.23, 3.46, 12.48 + 0.46 * Math.cos(i));
      bough([limb.getPointAt(0.43), radial(a + 0.19, 3.22, 9.47), fork], 0.37, 0.08, 5, 5);
      inner.push(fork);
      hangingBook(limb.getPointAt(0.66), a, 2.16 + 0.48 * Math.sin(i));
    }
  }

  // Retain the crown shader's wind, snow and brush coverage. Pigment varies
  // from olive under the canopy to bright ochre at the tips of sunlit sprays.
  const crown = broadleafCrown([...tips, ...inner], true);
  const { dabColour, dabVariation } = crown.attributes;
  const shade = new THREE.Color('#665022'), gold = new THREE.Color('#f8bc39');
  const light = new THREE.Color('#fff39a'), ink = new THREE.Color();
  for (let i = 0; i < dabColour.count; i += 4) {
    const t = dabColour.getY(i);
    ink.copy(shade).lerp(gold, Math.min(1, t * 2.12)).lerp(light, THREE.MathUtils.smoothstep(t, 0.46, 0.91));
    for (let j = i; j < i + 4; j++) {
      dabVariation.setX(j, 0);
      dabColour.setXYZ(j, ink.r, ink.g, ink.b);
    }
  }
  assemble(root, 'reading-boughs', wood, createPainterlySolid(painterlyAir()));
  assemble(root, 'bindings-and-script', bronze, relicPaint('bronze', '#955c30'));
  assemble(root, 'lit-pages', vellum, relicPaint('enamel', '#f8d991', '#fadb77', 0.4));
  assemble(root, 'golden-canopy', [crown], createCrownMaterial('#ffffff', true));
  return root;
}
