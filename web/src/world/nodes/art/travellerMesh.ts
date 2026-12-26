import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { unpackMesh } from './meshpack';
import meshes from './travellers.mesh.json';
import ranger from './ranger.mesh.json';
import navigator from './navigator.mesh.json';
import lunar from './lunar.mesh.json';
import bind from './travellers.bind.json';
import type { TravellerId } from '../../rpg/travellers';

type Joint = keyof typeof bind.joints;
export type AdventurerRig = Record<Joint, THREE.Group>;

// Each shared part is decoded only on first use. Each actor owns its buffers,
// including the common shapes, so a preview or a costume can be disposed alone.
const remodels = {
  reef: { meshes: navigator, leg: 1.112, torso: 1.073, scales: { head: [.373,.314,.346], hips: [.896,1,.948] } },
  dusk: { meshes: lunar, leg: 1.226, torso: 1.125, scales: { head: [.33,.268,.291], hips: [.846,1,.915] } },
  alder: { meshes: ranger, leg: 1.094, torso: 1.087, scales: { head: [.368,.318,.36], hips: [.914,1,.969] } },
};

function costume(style: TravellerId, player: boolean) {
  return player && (style === 'reef' || style === 'dusk' || style === 'alder') ? remodels[style] : undefined;
}
const shared = new Map<string, THREE.BufferGeometry>();

export function releaseResidentMeshCache(): void {
  for (const [key, geo] of shared) {
    if (key.startsWith('town:')) {
      geo.dispose();
      shared.delete(key);
    }
  }
}
export function dollMesh(name: Joint, style: TravellerId, palette: Record<string, string>,
  paint: THREE.MeshLambertMaterial, accessories = true) {
  const parts: THREE.BufferGeometry[] = [];
  const sourceSet: Record<string, Parameters<typeof unpackMesh>[0]> = costume(style, accessories)?.meshes ?? meshes;
  const keys: string[] = [name, style + '_' + name];
  if (name === 'head' && accessories) keys.push(style + '_accessories');
  for (const key of keys) {
    const source = sourceSet[key as keyof typeof sourceSet];
    if (!source) continue;
    const signature = (sourceSet === meshes ? "town:" : "hero:") + key + source.paints.map(ink => palette[ink] ?? ink).join('');
    let shape = shared.get(signature);
    if (!shape) {
      shape = unpackMesh(source, palette);
      shared.set(signature, shape);
    }
    parts.push(shape);
  }
  if (!parts.length) return;
  const geometry = parts.length === 1 ? parts[0].clone() : mergeGeometries(parts);
  if (!geometry) throw new Error('Incompatible traveller geometry on ' + name);
  const node = new THREE.Mesh(geometry, paint);
  node.castShadow = true;
  return node;
}

export function dressTraveller(root: THREE.Group, style: TravellerId, paint: THREE.MeshLambertMaterial,
  resident?: Record<string, string>) {
  const rig = {} as AdventurerRig;
  const suit = costume(style, !resident);
  const scales: Partial<Record<Joint, number[]>> = suit?.scales ?? bind.scales[style];
  for (const name of Object.keys(bind.joints) as Joint[]) {
    const [parent, xyz] = bind.joints[name] as [Joint | null, number[]];
    const joint = rig[name] = new THREE.Group();
    joint.name = name;
    joint.position.fromArray(xyz);
    const scale = scales[name];
    if (scale) joint.scale.fromArray(scale);
    (parent ? rig[parent] : root).add(joint);
    if (resident && (name === 'trail_sabre' || name === 'ponytail')) continue;
    const mesh = dollMesh(name, style, resident ?? bind.palettes[style], paint, !resident);
    // Lengthen the bones in their rest frame. The knee and ankle pivots must
    // follow the new hems, without scaling the boots or the rotation axes.
    if (suit) {
      if (name === 'chest') joint.scale.y = suit.torso;
      if (name.startsWith('shin_') || name.startsWith('ankle_')) joint.position.y *= suit.leg;
      if (mesh && (name.startsWith('upper_leg_') || name.startsWith('shin_'))) mesh.scale.y = suit.leg;
    }
    if (mesh) joint.add(mesh);
  }
  return rig;
}
