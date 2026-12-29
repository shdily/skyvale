import * as THREE from 'three';
import { unpackMesh } from './art/meshpack';
import pets from './art/pets.mesh.json';
import { figurePaint } from '../render/painterly/figure';

type Point = [number, number, number];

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
  const mask = part(head, unpackMesh(pets.cubHead), 'starter-mask', [0,0,0]);
  const gaze = part(head, unpackMesh(pets.cubGaze,{ iris:'#28dacc' }), 'starter-gaze', [0,.037,0]);
  const pinna = unpackMesh(pets.cubEar);
  const ears = [-1,1].map(side => {
    const ear = part(head, pinna, side < 0 ? 'starter-left-ear' : 'starter-right-ear', [side*.313,.246,-.071]);
    ear.scale.x = side;
    return ear;
  });
  const brush = part(body, unpackMesh(pets.cubTail), 'starter-tail', [0,.731,-.796]);
  return { head, mask, ears, gaze, brush, paint };
}
