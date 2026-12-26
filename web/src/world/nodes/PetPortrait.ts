import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { unpackMesh } from './art/meshpack';
import pets from './art/pets.mesh.json';
import { figurePaint } from '../render/painterly/figure';

type Point = [number, number, number];

/** Only combine rigid siblings. Never include a wing, the eyes, or a named interaction anchor. */
export function joinOrnaments(parent: THREE.Group, material: THREE.Material) {
  const meshes = parent.children.filter((o): o is THREE.Mesh =>
    o instanceof THREE.Mesh && !o.name && o.material === material);
  if (meshes.length < 2) return;
  const parts = meshes.map(mesh => {
    mesh.updateMatrix();
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    if (!g.index) g.setIndex(Array.from({length: g.attributes.position.count}, (_, i) => i));
    return g;
  });
  const joined = new THREE.Mesh(mergeGeometries(parts), material);
  parent.add(joined);
  for (const mesh of meshes) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  for (const part of parts) part.dispose();
}

/** One double blink per cycle keeps the eyelids from moving at a fixed cadence. */
export function eyeOpening(time: number) {
  const cycle = time % 11.2;
  const d = Math.min(Math.abs(cycle - 2.76), Math.abs(cycle - 6.65),
    Math.abs(cycle - 6.97), Math.abs(cycle - 9.84));
  return .048 + .952 * THREE.MathUtils.smoothstep(d, .012, .114);
}

// Local origins correspond to the empty objects in scripts/art/pets.py.
// Decode once at assembly. The eyes, paired ear hinges and tail keep their
// independent motion; both ears share one immutable indexed surface.
export function starterPortrait(body: THREE.Group) {
  const head = new THREE.Group();
  head.name = 'starter-head';
  head.position.set(0, 1.425, .954);
  body.add(head);
  const paint = figurePaint('#ffffff', 'story', { vertexColors: true });
  const part = (parent: THREE.Group, geometry: THREE.BufferGeometry, name: string, xyz: Point) => {
    const m = new THREE.Mesh(geometry, paint);
    m.name = name;
    m.position.set(...xyz);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  part(head, unpackMesh(pets.cubHead), 'starter-mask', [0,0,0]);
  const gaze = part(head, unpackMesh(pets.cubGaze,{ iris:'#28dacc' }), 'starter-gaze', [0,.037,0]);
  const pinna = unpackMesh(pets.cubEar);
  const ears = [-1,1].map(side => {
    const ear = part(head, pinna, side < 0 ? 'starter-left-ear' : 'starter-right-ear', [side*.313,.246,-.071]);
    ear.scale.x = side;
    return ear;
  });
  const brush = part(body, unpackMesh(pets.cubTail), 'starter-tail', [0,.731,-.796]);
  return { head, ears, gaze, brush, paint };
}
