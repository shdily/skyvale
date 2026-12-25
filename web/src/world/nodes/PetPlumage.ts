import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { figurePaint } from '../render/painterly/figure';

type V = [number, number, number];

/** One batch per moving part. Narrow the tips in local Y before rotating each plume. */
export class PetPlumage {
  protected readonly parts: THREE.BufferGeometry[] = [];

  constructor(private readonly slices = 16, private readonly rings = 12) {}

  add(color: string, at: V, size: V, rotation: V = [0, 0, 0], taper = 0) {
    const geo = new THREE.SphereGeometry(1, this.slices, this.rings);
    const p = geo.attributes.position;
    const base = new THREE.Color(color);
    const colors = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
    for (let i = 0; i < p.count; i++) {
      const h = p.getY(i);
      const width = 1 - taper * h;
      p.setXYZ(i, p.getX(i) * width, h, p.getZ(i) * width);
      const shade = .88 + .22 * h;
      colors.setXYZ(i, base.r * shade, base.g * shade, base.b * shade);
    }
    geo.setAttribute('color', colors);
    geo.computeVertexNormals();
    geo.scale(...size).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)));
    geo.translate(...at);
    this.parts.push(geo);
  }

  bake(parent: THREE.Object3D, paint = figurePaint('#ffffff', 'plain', { vertexColors: true })) {
    const mesh = new THREE.Mesh(mergeGeometries(this.parts), paint);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    for (const geo of this.parts) geo.dispose();
    this.parts.length = 0;
    return mesh;
  }
}

export function meadowSprite(id: string, root: THREE.Group, paint: THREE.MeshLambertMaterial) {
  const bug = id === 'mob-chrono-bug';
  const bee = id === 'mob-imbalance-swarm';
  const back = bug ? '#297aaa' : bee ? '#613851' : '#bd456d';
  const coat = bug ? '#65e0dc' : bee ? '#ffb638' : '#ff8370';
  const milk = '#fff1cb', ink = '#271f41', honey = '#ffca57';
  const fur = new PetPlumage();
  fur.add(back, [0, -.1, -.18], [1.74, 1.41, 1.52], [0, 0, 0], .11);
  fur.add(coat, [0, .05, .27], [1.7, 1.39, 1.38], [0, 0, 0], .16);
  fur.add(milk, [0, -.49, .74], [1.38, .97, 1.07]);
  const fins = [];
  for (const s of [-1, 1]) {
    const fin = new PetPlumage();
    if (bee || bug) {
      fin.add('#bcf6ff', [s * .62, .62, -.14], [.49, 1.19, .16], [0, 0, -s * .76], -.26);
      fin.add('#67bcca', [s * .72, -.04, -.13], [.76, .35, .14], [0, 0, s * .16]);
      fur.add(ink, [s * .61, 1.39, .27], [.057, .57, .06], [0, 0, -s * .51]);
      fur.add(honey, [s * .88, 1.91, .27], [.17, .17, .17]);
      fur.add(ink, [s * 1.47, -.08, -.07], [.32, .92, .94]);
    } else {
      for (let i = 0; i < 3; i++) {
        fin.add([back, coat, honey][i], [s * (.52 - i * .08), .29 - .31 * i, 0],
          [.27, .94 - i * .14, .18], [0, 0, -s * (.83 + i * .41)], .5);
      }
      fur.add(back, [s * .66, 1.16, .11], [.42, .81, .34], [-.4, 0, -s * .49], .44);
      fur.add(honey, [s * .68, 1.22, .32], [.26, .52, .18], [-.4, 0, -s * .49], .4);
    }
    const wing = fin.bake(root, paint);
    wing.position.set(s * 1.39, .05, -.12);
    fins.push(wing);
    fur.add(back, [s * .67, -1.26, .21], [.46, .32, .75], [.15, s * .31, 0]);
    fur.add(milk, [s * .69, -.04, 1.02], [.82, .77, .67]);
    fur.add(ink, [s * .73, .075, 1.59], [.27, .36, .16], [0, s * .29, 0]);
    fur.add('#558698', [s * .74, -.085, 1.69], [.17, .11, .052]);
    fur.add('#ffffff', [s * .73 - .07, .19, 1.736], [.09, .096, .046]);
    fur.add('#ff927b', [s * 1.08, -.25, 1.54], [.21, .089, .06], [0, s * .48, 0]);
    fur.add(ink, [s * .083, -.27, 1.795], [.11, .036, .033], [0, 0, s * .26]);
    fur.add(honey, [s * .28, .89, 1.37], [.09, .18, .068], [.59, 0, -s * .44]);
  }
  fur.add(milk, [0, .97, 1.32], [.135, .27, .11], [-.67, 0, 0], .46);
  fur.bake(root, paint);
  return fins;
}

/** The guardian of the last tide carries the violet core in its breast.
 * Its feathered mantle faces the active partner while the orrery keeps time. */
export function nightGuardian(parent: THREE.Group) {
  const midnight = '#33234e', amethyst = '#71478f', iris = '#a878d1';
  const cream = '#fff0c3', gilt = '#e7a449', ink = '#211537';
  const mask = new PetPlumage();
  mask.add(midnight, [0, .86, -.45], [4.14, 5.29, 3.13], [0, 0, 0], -.16);
  mask.add(amethyst, [0, 3.36, .94], [4.66, 3.54, 3.72]);
  mask.add(gilt, [0, 3.61, 4.99], [.66, 1.19, .73], [.17, 0, 0], -.53);
  mask.add('#fbe392', [0, 6.3, 3.1], [.62, 1.26, .52], [.07, 0, 0], .4);
  const wings = [];
  for (const s of [-1, 1]) {
    // Crown, facial disc, dark eye socket, iris, pupil, catchlight.
    mask.add(midnight, [s*3.46, 5.43, .9], [1.32, 3.08, 1.45], [-.28, 0, -s*.66], .55);
    mask.add(gilt, [s*3.6, 6.1, 1.9], [.61, 2.26, .72], [-.27, 0, -s*.65], .49);
    mask.add(cream, [s*1.98, 3.48, 3.43], [2.33, 2.12, 1.47], [0, s*.32, -s*.22]);
    mask.add(ink, [s*1.86, 3.68, 4.51], [1.49, 1.38, .82], [0, s*.27, 0]);
    mask.add('#ffb736', [s*1.84, 3.61, 5.00], [1.06, 1.11, .55]);
    mask.add(ink, [s*1.69, 3.72, 5.44], [.46, .78, .23]);
    mask.add('#fffceb', [s*1.9, 4.07, 5.6], [.23, .24, .14]);
    mask.add(midnight, [s*2.1, 4.98, 4.63], [2.5, .43, .71], [0, s*.29, s*.35]);
    mask.add(gilt, [s*2.1, 5.35, 4.44], [2.37, .24, .56], [0, s*.32, s*.36]);
    for (let j=0;j<3;j++) {
      mask.add(j === 1 ? iris : amethyst, [s*(2.3+.44*j), .37-.83*j, 2.22-.34*j],
        [.93, 2.45, .86], [-.2, 0, s*.68], -.65);
    }
    const wing = new PetPlumage();
    // Tips sweep back beyond the short coverts. Rotate about the shoulder.
    for (let i=0;i<6;i++) {
      const x = s*(1.08+.87*i);
      const y = .2*i - .88;
      wing.add(i%2 ? midnight : '#493572', [x, y, -i*.53],
        [1.0, 3.47-.17*i, 1.32], [.58, 0, s*(.11+.17*i)], -.72);
      wing.add(i%2 ? amethyst : iris, [x, y+.88, .77-i*.53],
        [1.07, 1.92-.08*i, 1.21], [.48, 0, s*(.16+.17*i)], -.39);
      wing.add(gilt, [x, y+1.7, 1.32-i*.53], [.76,.38,.66]);
    }
    const feathers = wing.bake(parent);
    feathers.position.set(s*2.65, 1.4, -.47);
    wings.push(feathers);
  }
  mask.bake(parent);
  return wings;
}
