"""Append glTF 2 skinning to a single painted mesh without rewriting source bytes.

rig_glb(src, dst, model, build_rig) calls build_rig(model, positions) once.
positions is a read-only float32 [vertices, 3] array in model-space metres.
Return a dict with the following fields (numpy arrays or nested lists):

    bones:   [('root', None, (0,0,0)), ('body', 'root', xyz), ...]
    sockets: [('socket_wake', 'body', xyz), ...]
    weights: [vertices, bones] nonnegative weights in bone-list order
    clips:   {'idle': {'times': [0, .5, 1],
                       'rotation': {'body': [[0,0,0], [.1,0,0], [0,0,0]]}}, ...}

Bind positions are absolute, parents first. Channels use local coordinates:
rotation = intrinsic XYZ radians (Three.js Euler) or xyzw quaternions,
translation = offsets from bind translation, scale = absolute positive XYZ.
Each track has one row per time in seconds. Use requirements(rig, kind) to
query the public contract. The returned model record still needs both LODs.
"""
from __future__ import annotations

import functools
import json
import re
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np


@functools.lru_cache(maxsize=1)
def _contract():
    # Use the same constants as the client, without copying private entity data.
    script = """
      const src = require('fs').readFileSync('src/world/nodes/hdContract.ts', 'utf8');
      const { code } = require('esbuild').transformSync(src, { loader: 'ts', format: 'esm' });
      import('data:text/javascript;base64,' + Buffer.from(code).toString('base64')).then(m =>
        console.log(JSON.stringify([m.HD_RIG_REQUIREMENTS, m.HD_BOSS_CLIPS, m.HD_KINDS])));
    """
    web = Path(__file__).resolve().parents[2] / 'web'
    return json.loads(subprocess.check_output(['node', '-e', script], cwd=web))


def requirements(rig: str, kind: str = 'pet') -> dict:
    rigs, boss_clips, kinds = _contract()
    if rig not in rigs or kind not in kinds:
        raise ValueError(f'Unknown HD rig or kind: {rig}, {kind}')
    spec = {key: list(values) for key, values in rigs[rig].items()}
    if kind == 'boss':
        spec['clips'].extend(boss_clips)
    return spec


def _read(path):
    data = Path(path).read_bytes()
    if len(data) < 28:
        raise ValueError('Truncated GLB')
    tag, version, total, size, chunk = struct.unpack_from('<4sIII4s', data)
    if (tag, version, total, chunk) != (b'glTF', 2, len(data), b'JSON') or size % 4 or 28 + size > total:
        raise ValueError('Invalid GLB 2 header')
    doc = json.loads(data[20:20 + size])
    length, chunk = struct.unpack_from('<I4s', data, 20 + size)
    if chunk != b'BIN\0' or length % 4 or length + size + 28 != total:
        raise ValueError('Invalid GLB binary chunk')
    buffers = doc['buffers']
    if len(buffers) != 1 or 'uri' in buffers[0] or not 0 <= length - buffers[0]['byteLength'] <= 3:
        raise ValueError('Expected one embedded binary buffer')
    return doc, memoryview(data)[28 + size:]


def _surface(path):
    doc, binary = _read(path)
    if (len(doc['nodes']) != 1 or doc['nodes'][0].get('mesh') != 0
            or set(doc['nodes'][0]) - {'mesh', 'name', 'extras'}
            or len(doc['scenes']) != 1 or doc['scenes'][0]['nodes'] != [0]
            or len(doc['meshes']) != 1 or len(doc['meshes'][0]['primitives']) != 1
            or doc.get('skins') or doc.get('animations')):
        raise ValueError('Expected one untransformed, unrigged mesh in one scene')
    primitive = doc['meshes'][0]['primitives'][0]
    attrs = primitive['attributes']
    if (set(attrs) != {'POSITION', 'NORMAL', 'TEXCOORD_0'} or primitive.get('mode', 4) != 4
            or len(doc.get('images', [])) != 3
            or any('bufferView' not in image or 'uri' in image for image in doc['images'])):
        raise ValueError('Expected painted triangles, normals, UVs and three embedded maps')
    for view in doc['bufferViews']:
        start = view.get('byteOffset', 0)
        if (view['buffer'] != 0 or start < 0 or view['byteLength'] <= 0
                or start + view['byteLength'] > doc['buffers'][0]['byteLength']
                or 'EXT_meshopt_compression' in view.get('extensions', {})):
            raise ValueError('Invalid or compressed source buffer view')
    pos = doc['accessors'][attrs['POSITION']]
    view = doc['bufferViews'][pos['bufferView']]
    stride, offset, count = view.get('byteStride', 12), pos.get('byteOffset', 0), pos['count']
    if (pos['componentType'] != 5126 or pos['type'] != 'VEC3' or 'sparse' in pos
            or count < 3 or stride < 12 or offset < 0 or offset + stride * (count - 1) + 12 > view['byteLength']
            or any(doc['accessors'][idx]['count'] != count for idx in attrs.values())):
        raise ValueError('Invalid source vertex layout')
    positions = np.ndarray((count, 3), dtype='<f4', buffer=binary,
                           offset=view.get('byteOffset', 0) + offset, strides=(stride, 4))
    if not np.isfinite(positions).all():
        raise ValueError('Nonfinite vertex positions')
    return doc, binary, positions


def read_positions(src):
    return _surface(src)[2]


def _weights(weights, count, joints):
    """Keep the strongest four influences, with an exact UNORM16 sum per vertex."""
    if not 1 <= joints <= 256:
        raise ValueError('Expected 1 to 256 bones')
    dense = np.asarray(weights, dtype=np.float64)
    if dense.shape != (count, joints) or not np.isfinite(dense).all() or np.any(dense < 0):
        raise ValueError(f'Expected finite nonnegative weights of shape {(count, joints)}')
    selected = np.argsort(-dense, axis=1, kind='stable')[:, :4]
    values = np.take_along_axis(dense, selected, axis=1)
    total = values.sum(axis=1, keepdims=True)
    if not np.isfinite(total).all() or np.any(total <= 0):
        raise ValueError('Each vertex needs a positive finite skin weight sum')
    scaled = values / total * 65535
    packed = np.floor(scaled).astype('<u2')
    # Largest remainder quantisation keeps ties deterministic and never leaves a gap.
    order = np.argsort(packed - scaled, axis=1, kind='stable')
    missing = 65535 - packed.sum(axis=1, dtype=np.int32)
    rows = np.arange(count)
    for i in range(order.shape[1]):
        packed[rows, order[:, i]] += missing > i
    indices = np.zeros((count, 4), dtype=np.uint8)
    weights = np.zeros_like(indices, dtype='<u2')
    indices[:, :selected.shape[1]] = selected
    weights[:, :packed.shape[1]] = packed
    indices[weights == 0] = 0
    if np.any(weights.sum(axis=1) != 65535):
        raise ValueError('Invalid quantised weights')
    return indices, weights


def _rotation(track):
    if track.shape[1] == 3:
        cx, cy, cz = np.cos(.5 * track).T
        sx, sy, sz = np.sin(.5 * track).T
        track = np.column_stack((sx*cy*cz + cx*sy*sz, cx*sy*cz - sx*cy*sz,
                                 cx*cy*sz + sx*sy*cz, cx*cy*cz - sx*sy*sz))
    lengths = np.linalg.norm(track, axis=1, keepdims=True)
    if np.any(lengths < 1e-10) or not np.isfinite(lengths).all():
        raise ValueError('Invalid quaternion')
    q = track / lengths
    # Keep successive keys on the same hemisphere for shortest-arc interpolation.
    flips = np.sum(q[:-1] * q[1:], axis=1) < 0
    q[1:] *= np.cumprod(np.where(flips, -1, 1))[:, None]
    return q


class _Writer:
    def __init__(self, doc, binary):
        self.doc = doc
        self.binary = bytearray(binary)
        self.timelines = {}

    def append(self, array, kind, *, attribute=False, normalized=False):
        dtype, component = ('<f4', 5126)
        if attribute:
            dtype, component = ('<u2', 5123) if normalized else ('u1', 5121)
        data = np.ascontiguousarray(array, dtype=dtype)
        if not np.isfinite(data).all():
            raise ValueError('Accessor values exceed float32 range')
        view = {'buffer': 0, 'byteOffset': len(self.binary), 'byteLength': data.nbytes}
        accessor = {'bufferView': len(self.doc['bufferViews']), 'componentType': component,
                    'count': len(data), 'type': kind}
        if attribute:
            view['target'] = 34962
        if normalized:
            accessor['normalized'] = True
        if kind == 'SCALAR':
            accessor.update(min=[float(data[0])], max=[float(data[-1])])
        self.doc['bufferViews'].append(view)
        self.doc['accessors'].append(accessor)
        self.binary.extend(data.tobytes())
        self.binary.extend(b'\0' * (-data.nbytes % 4))
        return len(self.doc['accessors']) - 1

    def skin(self, bones, sockets, weights, count):
        nodes = self.doc['nodes']
        ids, absolute = {}, {}
        for socket, entries in ((False, bones), (True, sockets)):
            for name, parent, xyz in entries:
                if (not re.fullmatch('[a-z][a-z0-9_]{0,95}', name) or name.startswith('socket_') != socket
                        or name in ids or name == nodes[0].get('name')):
                    raise ValueError(f'Invalid or duplicate rig node: {name}')
                point = np.asarray(xyz, dtype=np.float64)
                if point.shape != (3,) or not np.isfinite(point).all():
                    raise ValueError(f'Invalid bind position: {name}')
                if not ids:
                    if name != 'root' or parent is not None or np.any(point != 0):
                        raise ValueError('First bone must be root at the origin')
                    self.doc['scenes'][0]['nodes'].append(len(nodes))
                    local = point
                else:
                    if parent not in ids or parent.startswith('socket_'):
                        raise ValueError(f'Parent must be an earlier bone: {name}')
                    local = point - absolute[parent]
                    nodes[ids[parent]].setdefault('children', []).append(len(nodes))
                absolute[name], ids[name] = point, len(nodes)
                nodes.append({'name': name, 'translation': local.tolist()})
        matrices = np.repeat(np.eye(4, dtype='<f4')[None], len(bones), axis=0)
        # glTF stores MAT4 values in column-major order. The bind rotations are identity.
        matrices[:, 3, :3] = -np.stack([absolute[b[0]] for b in bones])
        self.doc['skins'] = [{'joints': [ids[b[0]] for b in bones], 'skeleton': ids['root'],
                              'inverseBindMatrices': self.append(matrices, 'MAT4')}]
        nodes[0]['skin'] = 0
        attrs = self.doc['meshes'][0]['primitives'][0]['attributes']
        indices, packed = _weights(weights, count, len(bones))
        attrs['JOINTS_0'] = self.append(indices, 'VEC4', attribute=True)
        attrs['WEIGHTS_0'] = self.append(packed, 'VEC4', attribute=True, normalized=True)
        return ids

    def animate(self, clips, ids):
        animations = self.doc['animations'] = []
        for name, clip in clips.items():
            if (not re.fullmatch('[a-z][a-z0-9_]{0,95}', name)
                    or set(clip) - {'times', 'translation', 'rotation', 'scale'}):
                raise ValueError(f'Invalid clip or track name: {name}')
            times = np.asarray(clip['times'], dtype='<f4')
            if (times.ndim != 1 or len(times) < 2 or times[0] != 0 or not np.isfinite(times).all()
                    or np.any(np.diff(times) <= 0)):
                raise ValueError(f'Expected strictly increasing times starting at zero: {name}')
            key = times.tobytes()
            if key not in self.timelines:
                self.timelines[key] = self.append(times, 'SCALAR')
            channels, samplers = [], []
            for path in ('rotation', 'translation', 'scale'):
                for target, values in clip.get(path, {}).items():
                    if target not in ids:
                        raise ValueError(f'Unknown animation target: {target}')
                    track = np.asarray(values, dtype=np.float64)
                    if (track.ndim != 2 or len(track) != len(times) or not np.isfinite(track).all()
                            or track.shape[1] not in ((3, 4) if path == 'rotation' else (3,))):
                        raise ValueError(f'Invalid {path} keys: {name}/{target}')
                    node = ids[target]
                    if path == 'rotation':
                        track = _rotation(track)
                    elif path == 'translation':
                        track = track + self.doc['nodes'][node]['translation']
                    elif np.any(track <= 1e-6):
                        raise ValueError(f'Degenerate scale: {name}/{target}')
                    output = self.append(track, 'VEC4' if path == 'rotation' else 'VEC3')
                    channels.append({'sampler': len(samplers), 'target': {'node': node, 'path': path}})
                    samplers.append({'input': self.timelines[key], 'output': output, 'interpolation': 'LINEAR'})
            if not channels:
                raise ValueError(f'Empty animation: {name}')
            animations.append({'name': name, 'samplers': samplers, 'channels': channels})

    def save(self, dst):
        self.doc['buffers'][0]['byteLength'] = len(self.binary)
        header = json.dumps(self.doc, allow_nan=False, separators=(',', ':')).encode()
        header += b' ' * (-len(header) % 4)
        length = 28 + len(header) + len(self.binary)
        dst.parent.mkdir(parents=True, exist_ok=True)
        temp = tempfile.NamedTemporaryFile(dir=dst.parent, delete=False, suffix='.tmp')
        try:
            with temp as stream:
                stream.write(struct.pack('<4sIII4s', b'glTF', 2, length, len(header), b'JSON'))
                stream.write(header)
                stream.write(struct.pack('<I4s', len(self.binary), b'BIN\0'))
                stream.write(self.binary)
            Path(temp.name).replace(dst)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def rig_glb(src, dst, model, build_rig) -> dict:
    """Apply a template, check contract names and emit one uncompressed skinned GLB."""
    src, dst = Path(src), Path(dst)
    if src.resolve() == dst.resolve():
        raise ValueError('Refusing to overwrite the painted source')
    spec = requirements(model['rig'], model['kind'])
    if not re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}', model['entityId']):
        raise ValueError('Invalid entity ID')
    doc, binary, positions = _surface(src)
    height = float(model['heightM'])
    if (not np.isfinite(height) or height <= 0 or abs(positions[:, 1].min()) >= .001
            or abs(float(positions[:, 1].max()) - height) >= .001):
        raise ValueError('Expected metre-scaled painted mesh with a grounded rest pose')
    rig = build_rig(model, positions)
    record = {key: model[key] for key in ('entityId', 'kind', 'rig', 'heightM')}
    for key in ('bones', 'sockets', 'clips'):
        names = list(rig[key]) if key == 'clips' else [entry[0] for entry in rig[key]]
        missing = set(spec[key]).difference(names)
        if missing:
            raise ValueError(f'Missing {key} for {model["rig"]}: {sorted(missing)}')
        record[key] = names
    writer = _Writer(doc, binary)
    ids = writer.skin(rig['bones'], rig['sockets'], rig['weights'], len(positions))
    writer.animate(rig['clips'], ids)
    writer.save(dst)
    return record
