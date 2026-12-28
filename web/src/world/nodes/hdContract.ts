/**
 * Public, dependency-free contract shared by the pack builder, Vite and the client.
 * This module must never import a model, a private mapping or a game registry.
 */
export const HD_MANIFEST_NAME = 'pack-manifest.json';
export const HD_MANIFEST_VERSION = 1;
export const HD_KINDS = ['traveller', 'npc', 'pet', 'roaming', 'guardian', 'boss', 'sky', 'enemy'] as const;
export const HD_RIGS = ['humanoid', 'quadruped', 'winged', 'aquatic', 'serpentine', 'biped'] as const;
export type HdKind = (typeof HD_KINDS)[number];
export type HdRig = (typeof HD_RIGS)[number];

export interface HdFile {
  /** Relative to the manifest. UTF-8 path segments separated by /, before URL encoding. */
  url: string;
  bytes: number;
  /** Lowercase hex digest of the exact GLB served, after compression. */
  sha256: string;
}

export interface HdModel {
  entityId: string;
  kind: HdKind;
  rig: HdRig;
  heightM: number;
  lod0: HdFile;
  lod1: HdFile;
  /** Both GLBs expose these same names. Extra implementation joints may remain private to a LOD. */
  bones: string[];
  sockets: string[];
  clips: string[];
}

export interface HdPackManifest {
  version: typeof HD_MANIFEST_VERSION;
  models: HdModel[];
}

interface RigRequirements {
  readonly bones: readonly string[];
  readonly sockets: readonly string[];
  readonly clips: readonly string[];
}

const legs = ['upper_leg_l', 'shin_l', 'ankle_l', 'upper_leg_r', 'shin_r', 'ankle_r'];
const soles = ['socket_sole_l', 'socket_sole_r'];
const mobile = ['idle', 'walk', 'run', 'attack', 'hit'];
const floating = ['idle', 'swim', 'attack', 'hit'];
export const HD_BOSS_CLIPS = ['charge', 'break', 'purify'] as const;
export const HD_RIG_REQUIREMENTS = {
  humanoid: {
    bones: ['root', 'hips', 'chest', 'head', 'upper_arm_l', 'forearm_l', 'hand_l',
      'upper_arm_r', 'forearm_r', 'hand_r', ...legs],
    sockets: ['socket_cape', 'socket_scarf', 'socket_weapon', 'socket_armor',
      'socket_shoulder', 'socket_seat', ...soles],
    clips: [...mobile, 'sprint', 'jump', 'fall', 'land', 'glide', 'dive', 'bank_l', 'bank_r',
      'climb', 'ride', 'interact', 'pet'],
  },
  quadruped: {
    bones: ['root', 'body', 'head', 'leg_fl', 'leg_fr', 'leg_bl', 'leg_br',
      'paw_fl', 'paw_fr', 'paw_bl', 'paw_br'],
    sockets: ['socket_saddle', 'socket_paw_fl', 'socket_paw_fr', 'socket_paw_bl', 'socket_paw_br'],
    clips: [...mobile, 'sit'],
  },
  winged: {
    bones: ['root', 'body', 'head', 'wing_l', 'wing_tip_l', 'wing_r', 'wing_tip_r'],
    sockets: ['socket_wing_tip_l', 'socket_wing_tip_r'],
    clips: ['idle', 'fly', 'glide', 'attack', 'hit'],
  },
  aquatic: {
    bones: ['root', 'body', 'tail'],
    sockets: ['socket_wake'],
    clips: floating,
  },
  serpentine: {
    bones: ['root', 'body', 'head', 'tail'],
    sockets: ['socket_mouth', 'socket_wake'],
    clips: floating,
  },
  biped: {
    bones: ['root', 'hips', 'head', ...legs],
    sockets: soles,
    clips: mobile,
  },
} as const satisfies Record<HdRig, RigRequirements>;

/** Stable, case-sensitive catalog key. Never a display name, spawn ID or save instance UID. */
export function isHdEntityId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(id);
}

// Keep the on-disk representation unambiguous on both Windows and POSIX.
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const forbidden = /[\u0000-\u001f\u007f\\:*?"<>|#%]/;
export function isHdAssetUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url.endsWith('.glb') || forbidden.test(url)) return false;
  return url.split('/').every(part =>
    part.length > 0 && part === part.trim() && !part.endsWith('.') && !reserved.test(part));
}

/** Call only after taking path.relative(packDirectory, file) in the build tool. */
export function toHdAssetUrl(relativePath: string): string {
  const url = relativePath.replace(/\\/g, '/');
  if (!isHdAssetUrl(url)) throw new Error('Invalid HD pack relative path');
  return url;
}

/** Resolve against the *actual manifest URL*, including any deployment subdirectory. */
export function resolveHdAssetUrl(fileUrl: string, absoluteManifestUrl: string | URL): string {
  if (!isHdAssetUrl(fileUrl)) throw new Error('Invalid HD pack relative URL');
  return new URL(fileUrl.split('/').map(encodeURIComponent).join('/'), absoluteManifestUrl).href;
}

function fail(field: string): never {
  throw new Error('Invalid HD pack manifest at ' + field);
}

function objectAt(value: unknown, fields: readonly string[], path: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path);
  for (const field of fields) if (!Object.hasOwn(value, field)) fail(path + '.' + field);
  for (const field of Object.keys(value)) if (!fields.includes(field)) fail(path + '.' + field);
}

function fileAt(value: unknown, path: string): asserts value is HdFile {
  objectAt(value, ['url', 'bytes', 'sha256'], path);
  if (!isHdAssetUrl(value.url)) fail(path + '.url');
  if (typeof value.bytes !== 'number' || !Number.isSafeInteger(value.bytes) || value.bytes <= 0) fail(path + '.bytes');
  if (typeof value.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(value.sha256)) fail(path + '.sha256');
}

function namesAt(value: unknown, required: readonly string[], path: string, sockets = false): Set<string> {
  if (!Array.isArray(value)) fail(path);
  const names = new Set<string>();
  for (const name of value) {
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,95}$/.test(name) ||
        (sockets && !name.startsWith('socket_')) || names.has(name)) fail(path);
    names.add(name);
  }
  for (const name of required) if (!names.has(name)) fail(path + '.' + name);
  return names;
}

/** Validate JSON structure and rig declarations. The loader separately verifies the actual GLBs. */
export function assertHdManifest(value: unknown): asserts value is HdPackManifest {
  objectAt(value, ['version', 'models'], 'manifest');
  if (value.version !== HD_MANIFEST_VERSION) fail('version');
  if (!Array.isArray(value.models) || !value.models.length) fail('models');
  const ids = new Set<string>();
  for (let i = 0; i < value.models.length; i++) {
    const model: unknown = value.models[i];
    const path = 'models[' + i + ']';
    objectAt(model, ['entityId', 'kind', 'rig', 'heightM', 'lod0', 'lod1', 'bones', 'sockets', 'clips'], path);
    if (!isHdEntityId(model.entityId) || ids.has(model.entityId)) fail(path + '.entityId');
    ids.add(model.entityId);
    if (!HD_KINDS.some(kind => kind === model.kind)) fail(path + '.kind');
    if (!HD_RIGS.some(rig => rig === model.rig)) fail(path + '.rig');
    if (typeof model.heightM !== 'number' || !Number.isFinite(model.heightM) || model.heightM <= 0) fail(path + '.heightM');
    fileAt(model.lod0, path + '.lod0');
    fileAt(model.lod1, path + '.lod1');
    if (model.lod0.url.toLowerCase() === model.lod1.url.toLowerCase() || model.lod0.sha256 === model.lod1.sha256) {
      fail(path + '.lod1');
    }
    const spec = HD_RIG_REQUIREMENTS[model.rig as HdRig];
    const bones = namesAt(model.bones, spec.bones, path + '.bones');
    const sockets = namesAt(model.sockets, spec.sockets, path + '.sockets', true);
    for (const name of sockets) if (bones.has(name)) fail(path + '.sockets.' + name);
    const clips = namesAt(model.clips, spec.clips, path + '.clips');
    if (model.kind === 'boss') {
      for (const clip of HD_BOSS_CLIPS) if (!clips.has(clip)) fail(path + '.clips.' + clip);
    }
  }
}
