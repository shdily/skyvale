import * as THREE from 'three';
import type { TravellerId } from '../../rpg/travellers';
import { sculptWardrobe, type Cut, type Wardrobe } from './residentSculpt';

// Existing resident callers use the old wardrobe names as palette selectors.
// These selectors are deliberately independent of player model coverage.
const cuts: Record<TravellerId, Cut> = {
  rowan: 'bob', reef: 'crop', dusk: 'waves', clover: 'braids', alder: 'crop',
};
let patterns: Wardrobe | undefined;
let preparing: Promise<void> | undefined;
let dyes = new WeakMap<Record<string, string>, Map<string, THREE.Color>>();

/** Build all reusable forms once during the loading screen. An isolated CPU
 * scene may also construct a resident directly, before there is any player. */
export function prepareResidents(): Promise<void> {
  if (patterns) return Promise.resolve();
  if (preparing) return preparing;
  if (typeof Worker === 'undefined' || !import.meta.url) {
    patterns = sculptWardrobe();
    return Promise.resolve();
  }
  const worker = new Worker(new URL('./residentSculpt.worker.ts', import.meta.url), { type: 'module' });
  preparing = new Promise<void>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<Wardrobe>) => {
      patterns = data;
      resolve();
    };
    worker.onerror = event => reject(new Error(event.message || 'Resident assembly failed'));
    worker.onmessageerror = () => reject(new Error('Invalid resident assembly'));
    worker.postMessage(null);
  }).finally(() => {
    worker.terminate();
    preparing = undefined;
  });
  return preparing;
}

function ink(palette: Record<string, string>, key: string) {
  let cache = dyes.get(palette);
  if (!cache) dyes.set(palette, cache = new Map());
  let color = cache.get(key);
  if (!color) {
    if (key === 'cheek') color = new THREE.Color(palette.skin).lerp(new THREE.Color('#ff987f'), .32);
    else if (key === 'streak') color = new THREE.Color(palette.hair).lerp(new THREE.Color(palette.streak), .34);
    else color = new THREE.Color(palette[key] ?? key);
    cache.set(key, color);
  }
  return color;
}

export function residentGeometry(style: TravellerId, joint: string, palette: Record<string, string>) {
  const wardrobe = patterns ??= sculptWardrobe();
  const pattern = wardrobe[joint] ?? wardrobe[cuts[style] + '_' + joint];
  if (!pattern) return;
  const { position, normal, uv, slots, shade, index } = pattern;
  const colors = pattern.inks.map(key => ink(palette, key));
  const rgb = new Float32Array(position.length);
  for (let i = 0; i < slots.length; i++) {
    const c = colors[slots[i]], weight = shade[i];
    rgb[3*i] = c.r * weight;
    rgb[3*i+1] = c.g * weight;
    rgb[3*i+2] = c.b * weight;
  }
  // Separate attribute wrappers let the scene dispose an NPC independently.
  // Positions, seam normals and triangle indices are immutable across dyes.
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/** Drop prepared swatches after the town bake. Live NPCs still reference the
 * shared immutable patterns, so reopening the picker must not rebuild them. */
export function releaseResidentMeshCache(): void {
  dyes = new WeakMap();
}
