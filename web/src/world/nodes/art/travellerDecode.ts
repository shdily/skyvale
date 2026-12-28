import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { unpackMesh } from './meshpack';
import bind from './travellers.bind.json';
import type { TravellerId } from '../../rpg/travellers';

type Pack = Record<string, Parameters<typeof unpackMesh>[0]>;
export type Outfit = { id: TravellerId; meshes: Pack; drake?: Pack };
export type JointBuffers = {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  uv: Float32Array;
  index: Uint16Array | Uint32Array;
};
export type DecodedOutfit = Record<string, JointBuffers>;

/** Decode and combine rigid pieces once. Only the typed arrays cross the worker
 * boundary. Every actor creates its own disposable WebGL attribute wrappers. */
export function decodeOutfit({ id, meshes, drake }: Outfit): DecodedOutfit {
  const result: DecodedOutfit = {};
  function bake(name: string, pack: Pack, keys: string[], palette: Record<string, string>) {
    const pieces = keys.filter(key => pack[key]).map(key => unpackMesh(pack[key], palette));
    if (!pieces.length) return;
    const geometry = pieces.length === 1 ? pieces[0] : mergeGeometries(pieces);
    if (!geometry?.index) throw new Error('Incompatible outfit piece ' + name);
    const { position, normal, color, uv } = geometry.attributes;
    result[name] = {
      position: position.array as Float32Array, normal: normal.array as Float32Array,
      color: color.array as Float32Array, uv: uv.array as Float32Array,
      index: geometry.index.array as Uint16Array | Uint32Array,
    };
  }
  for (const joint of Object.keys(bind.joints)) {
    const keys = [joint, id + '_' + joint];
    if (joint === 'head') keys.push(id + '_accessories');
    bake(joint, meshes, keys, bind.palettes[id]);
  }
  for (const name of ['hips', 'chest', 'head', 'eyes', 'lids', 'mouth', 'trail_sabre',
      'upper_arm_l', 'forearm_l', 'hand_l', 'upper_arm_r', 'forearm_r', 'hand_r',
      'upper_leg_l', 'shin_l', 'ankle_l', 'upper_leg_r', 'shin_r', 'ankle_r']) {
    if (!result[name]) throw new Error('Missing ' + id + ' outfit piece ' + name);
  }
  if (id === 'alder') {
    for (const key of ['leafBody', 'leafHead', 'leafGaze', 'leafTail']) {
      if (!drake?.[key]) throw new Error('Missing shoulder companion piece ' + key);
      bake(key, drake, [key], {});
    }
  }
  return result;
}
