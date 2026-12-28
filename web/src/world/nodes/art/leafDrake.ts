import * as THREE from 'three';
import { travellerGeometry } from './travellerMesh';

/** A tiny shoulder companion, perched on the seam of the traveller's cape.
 * Share the chest's vertex-colour material, including when a studio preview
 * replaces it. The traveller owns the geometry and its usual disposal path. */
export function attachLeafDrake(chest: THREE.Group): (timeSeconds: number) => void {
  const shirt = chest.children.find(child => child instanceof THREE.Mesh);
  if (!(shirt instanceof THREE.Mesh)) throw new Error('Dress the traveller before fitting the leaf drake');
  const joint = (parent: THREE.Object3D, key: string, x: number, y: number, z: number) => {
    const geometry = travellerGeometry('alder', key);
    if (!geometry) throw new Error('Missing shoulder companion piece ' + key);
    const part = new THREE.Mesh(geometry, shirt.material);
    part.name = key;
    part.position.set(x, y, z);
    part.castShadow = true;
    parent.add(part);
    return part;
  };
  const body = joint(chest, 'leafBody', .249, .219, -.013);
  body.rotation.set(-.055, -.21, -.18, 'YXZ');
  const head = joint(body, 'leafHead', -.004, .182, .095);
  const eyes = joint(head, 'leafGaze', 0, .006, 0);
  const tail = joint(body, 'leafTail', .024, .021, -.085);
  const pose = (t: number) => {
    const breath = Math.sin(t * 3.41);
    const curious = THREE.MathUtils.smoothstep(Math.cos(t * 1.37), .31, 1);
    body.scale.y = 1 + .012 * breath;
    head.rotation.set(.046 + .02 * breath - .19 * curious, -.42 - .31 * curious + .18 * Math.sin(t * 1.73),
      .19 + .13 * curious + .052 * Math.cos(t * 2.21), 'YXZ');
    eyes.scale.y = .046 + .954 * THREE.MathUtils.smoothstep(Math.abs((t % 4.6) - 2.96), .009, .103);
    tail.rotation.set(.59 + .084 * Math.cos(t * 2.6 - .5), -.62 - .09 * Math.sin(t * 3.27), .51 + .17 * Math.sin(t * 2.6));
  };
  pose(0);
  return pose;
}
