import * as THREE from 'three';
import { getHdModel } from '../assetRegistry';
import { prepareResidents, residentGeometry } from './residentMesh';
import type { DecodedOutfit, Outfit } from './travellerDecode';
import bind from './travellers.bind.json';
import type { TravellerId } from '../../rpg/travellers';
export { releaseResidentMeshCache } from './residentMesh';

type Joint = keyof typeof bind.joints;
export type AdventurerRig = Record<Joint, THREE.Group>;

const remodels = {
  reef: { leg: 1.112, torso: 1.073, scales: { head: [.373,.314,.346], hips: [.896,1,.948] } },
  dusk: { leg: 1.226, torso: 1.125, scales: { head: [.33,.268,.291], hips: [.846,1,.915] } },
  alder: { leg: 1.094, torso: 1.087, scales: { head: [.368,.318,.36], hips: [.914,1,.969] } },
};

function costume(style: TravellerId, player: boolean) {
  return player && (style === 'reef' || style === 'dusk' || style === 'alder') ? remodels[style] : undefined;
}

// Keep the imports literal. The asset overlay filters the two classic suits at
// build time and can discard each covered suit, including its shoulder pet.
async function loadOutfit(id: TravellerId): Promise<Outfit> {
  switch (id) {
    case 'rowan': return { id, meshes: (await import('./travellers.mesh.json?style=rowan')).default };
    case 'clover': return { id, meshes: (await import('./travellers.mesh.json?style=clover')).default };
    case 'reef': return { id, meshes: (await import('./navigator.mesh.json')).default };
    case 'dusk': return { id, meshes: (await import('./lunar.mesh.json')).default };
    case 'alder': {
      const [ranger, drake] = await Promise.all([import('./ranger.mesh.json'), import('./leafDrake.mesh.json')]);
      return { id, meshes: ranger.default, drake: drake.default };
    }
  }
}
async function decode(input: Outfit): Promise<DecodedOutfit> {
  // CPU-only QA and the standalone offline portrait baker have no worker URL.
  if (typeof Worker === 'undefined' || !import.meta.url) {
    const { decodeOutfit } = await import('./travellerDecode');
    return decodeOutfit(input);
  }
  const worker = new Worker(new URL('./travellerDecode.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<DecodedOutfit>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = event => reject(new Error(event.message || 'Outfit worker failed'));
      worker.onmessageerror = () => reject(new Error('Invalid decoded outfit'));
      worker.postMessage(input);
    });
  } finally {
    worker.terminate();
  }
}

const outfits = new Map<TravellerId, DecodedOutfit>();
const loading = new Map<TravellerId, Promise<void>>();

/** Await after the registry, before constructing a player or committing a swap.
 * Concurrent requests share the download. A rejected request may be retried. */
async function prepareOutfit(id: TravellerId): Promise<void> {
  if (getHdModel(id) || outfits.has(id)) return;
  const pending = loading.get(id);
  if (pending) return pending;
  const task = loadOutfit(id).then(decode).then(data => { outfits.set(id, data); })
    .finally(() => loading.delete(id));
  loading.set(id, task);
  return task;
}

export async function prepareTraveller(id: TravellerId): Promise<void> {
  await Promise.all([prepareOutfit(id), prepareResidents()]);
}

export function travellerGeometry(id: TravellerId, name: string) {
  const outfit = outfits.get(id);
  if (!outfit) throw new Error('Await prepareTraveller before dressing ' + id);
  const part = outfit[name];
  if (!part) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(part.color, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(part.index, 1));
  return geometry;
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
    const geometry = resident ? residentGeometry(style, name, resident) : travellerGeometry(style, name);
    const mesh = geometry && new THREE.Mesh(geometry, paint);
    // Lengthen the bones in their rest frame. The knee and ankle pivots must
    // follow the new hems, without scaling the boots or the rotation axes.
    if (suit) {
      if (name === 'chest') joint.scale.y = suit.torso;
      if (name.startsWith('shin_') || name.startsWith('ankle_')) joint.position.y *= suit.leg;
      if (mesh && (name.startsWith('upper_leg_') || name.startsWith('shin_'))) mesh.scale.y = suit.leg;
    }
    if (mesh) {
      mesh.castShadow = true;
      joint.add(mesh);
    }
  }
  return rig;
}
