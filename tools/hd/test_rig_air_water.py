"""Single-threaded CPU replay of exported glTF, with no rendering or file writes.

Run python -B tools/hd/test_rig_air_water.py PRIVATE_WORK
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

for variable in ('OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'OMP_NUM_THREADS'):
    os.environ[variable] = '1'

import numpy as np

if __package__:
    from . import rig_io, rig_air_water
else:
    import rig_io
    import rig_air_water


def _rotations(q):
    assert np.allclose(np.linalg.norm(q, axis=-1), 1, atol=2e-6)
    x, y, z, w = np.moveaxis(q, -1, 0)
    entries = [1-2*y*y-2*z*z, 2*(x*y-w*z), 2*(x*z+w*y),
               2*(x*y+w*z), 1-2*x*x-2*z*z, 2*(y*z-w*x),
               2*(x*z-w*y), 2*(y*z+w*x), 1-2*x*x-2*y*y]
    return np.stack(entries, axis=-1).reshape(*q.shape[:-1], 3, 3)


def _interpolate(keys, path):
    # For half-steps the normalized mean of same-hemisphere unit quaternions
    # is exactly the spherical midpoint.
    out = np.empty((len(keys)*2-1, keys.shape[1]))
    out[::2] = keys
    mid = .5 * (keys[:-1] + keys[1:])
    if path == 'rotation':
        assert np.min(np.sum(keys[:-1]*keys[1:], axis=1)) >= 0
        mid /= np.linalg.norm(mid, axis=1, keepdims=True)
    out[1::2] = mid
    return out


class _Replay:
    def __init__(self, work, model):
        self.model = model
        filename = model['entityId'] + '.glb'
        source, original = rig_io._read(work / 'painted' / filename)
        self.doc, self.binary = rig_io._read(work / 'rigged' / filename)
        assert self.binary[:len(original)] == original
        for key in ('materials', 'images', 'textures'):
            assert source[key] == self.doc[key]
        self.nodes = self.doc['nodes']
        self.ids = {n['name']: i for i, n in enumerate(self.nodes) if 'name' in n}
        self.parents = {c: i for i, n in enumerate(self.nodes) for c in n.get('children', [])}
        skin = self.doc['skins'][0]
        self.bones = skin['joints']
        self.inverse = self.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        self.names = [self.nodes[i]['name'] for i in self.bones]
        self.sockets = {key: i for key, i in self.ids.items() if key.startswith('socket_')}
        clips = [v['name'] for v in self.doc['animations']]
        required = rig_io.requirements(model['rig'], model['kind'])
        for field, names in [('bones', self.names), ('sockets', self.sockets), ('clips', clips)]:
            assert set(required[field]) <= set(names) and len(names) == len(set(names))
        assert self.ids['root'] == skin['skeleton']
        assert self.nodes[self.ids['root']]['translation'] == [0, 0, 0]
        assert np.allclose(np.linalg.det(self.inverse), 1)
        self.rest = np.array([n.get('translation', [0, 0, 0]) for n in self.nodes], dtype=float)
        self.shortest = np.min(np.linalg.norm(self.rest[self.bones[1:]], axis=1))
        assert self.shortest > 1e-5
        mesh = self.doc['meshes'][0]['primitives'][0]
        attrs = mesh['attributes']
        self.p = self.accessor(attrs['POSITION'])
        joints = self.accessor(attrs['JOINTS_0']).astype(int)
        packed = self.accessor(attrs['WEIGHTS_0'])
        assert np.max(joints) < len(self.bones)
        assert self.doc['accessors'][attrs['WEIGHTS_0']]['normalized']
        assert np.all(packed.sum(axis=1) == 65535)
        dense = np.zeros((len(self.p), len(self.bones)))
        np.add.at(dense, (np.arange(len(self.p))[:, None], joints), packed / 65535)
        assert np.all(dense[:, 1:].sum(axis=0) > 0)
        self.weights = dense
        self.faces = self.accessor(mesh['indices']).astype(int).reshape(-1, 3)
        triangles = self.p[self.faces]
        normal = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
        area = np.linalg.norm(normal, axis=1)
        assert area.min() > 0
        reference = normal / area[:, None]**2
        # Transport each geometric normal by the mean skin at the face
        # centroid. Negative projection identifies a local fold, even if
        # all of the individual joint matrices remain nonsingular.
        self.reference = (dense[self.faces].mean(axis=1)[:, :, None]
                          * reference[:, None, :]).reshape(len(normal), -1)
        pos = np.column_stack([self.p, np.ones(len(self.p))])
        self.weighted = (pos[:, None, :] * dense[:, :, None]).reshape(len(pos), -1)
        bind = self.worlds(None)[0]
        rebuilt = bind[self.bones] @ self.inverse
        self.bind_error = float(np.abs(rebuilt - np.eye(4)).max())
        assert self.bind_error < 1e-6
        self.anchors = {}
        for name, node in self.sockets.items():
            rigid = dense[:, self.bones.index(self.parents[node])] == 1
            delta = np.linalg.norm(self.p - bind[node, :3, 3], axis=1)
            idx = np.flatnonzero((delta < 1e-6) & rigid)
            assert len(idx), (name, delta.min())
            self.anchors[node] = idx[0]

    def accessor(self, index):
        acc = self.doc['accessors'][index]
        view = self.doc['bufferViews'][acc['bufferView']]
        dtype = np.dtype({5126: '<f4', 5121: 'u1', 5123: '<u2', 5125: '<u4'}[acc['componentType']])
        width = {'VEC3': 3, 'VEC4': 4, 'SCALAR': 1, 'MAT4': 16}[acc['type']]
        start = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
        stride = view.get('byteStride', width * dtype.itemsize)
        return np.ndarray((acc['count'], width), dtype=dtype, buffer=self.binary, offset=start,
                          strides=(stride, dtype.itemsize)).astype(float)

    def worlds(self, clip):
        self.tracks = {}
        timeline = None
        count = 1
        if clip is not None:
            for channel in clip['channels']:
                sampler = clip['samplers'][channel['sampler']]
                assert sampler.get('interpolation', 'LINEAR') == 'LINEAR'
                times = self.accessor(sampler['input'])[:, 0]
                assert times[0] == 0 and np.min(np.diff(times)) > 0
                assert timeline is None or np.array_equal(timeline, times)
                timeline = times
                target = channel['target']
                node, path = target['node'], target['path']
                assert (node, path) not in self.tracks and node != self.ids['root']
                keys = self.accessor(sampler['output'])
                assert np.isfinite(keys).all() and len(keys) == len(times)
                if clip['name'] not in ('break', 'purify'):
                    assert np.allclose(keys[0], keys[-1], atol=1e-6)
                self.tracks[node, path] = _interpolate(keys, path)
                count = 2 * len(times) - 1
        worlds = np.tile(np.eye(4), (count, len(self.nodes), 1, 1))
        worlds[:, :, :3, 3] = self.rest
        for node in range(len(self.nodes)):
            local = worlds[:, node]
            rotation = self.tracks.get((node, 'rotation'))
            if rotation is not None:
                local[:, :3, :3] = _rotations(rotation)
            if (node, 'scale') in self.tracks:
                local[:, :3, :3] *= self.tracks[node, 'scale'][:, None, :]
            if (node, 'translation') in self.tracks:
                local[:, :3, 3] = self.tracks[node, 'translation']
            if node in self.parents:
                local[:] = worlds[:, self.parents[node]] @ local
        return worlds

    def run(self):
        result = dict(entity=self.model['entityId'], vertices=len(self.p), bones=len(self.bones),
                      sockets=len(self.sockets), clips=len(self.doc['animations']), samples=0,
                      bind=self.bind_error, shortest=float(self.shortest), det=1., socket=0., floor=0.,
                      faces=len(self.faces), minOrientation=1.)
        for clip in self.doc['animations']:
            action = clip['name']
            worlds = self.worlds(clip)
            count = len(worlds)
            result['samples'] += count
            mats = worlds[:, self.bones] @ self.inverse
            assert np.isfinite(worlds).all()
            result['det'] = min(result['det'], float(np.linalg.det(mats).min()))
            assert result['det'] > 1e-4
            # Replay every vertex at every key and midpoint, including duplicate
            # seam vertices. A single-threaded dense multiply avoids large gathers.
            rows = mats[:, :, :3, :].transpose(0, 2, 1, 3).reshape(count * 3, -1)
            skin = (rows @ self.weighted.T).reshape(count, 3, -1).transpose(0, 2, 1)
            assert np.isfinite(skin).all()
            rows_normal = mats[:, :, :3, :3].transpose(0, 2, 1, 3).reshape(count * 3, -1)
            normal = (rows_normal @ self.reference.T).reshape(count, 3, -1).transpose(0, 2, 1)
            for pose, reference in zip(skin, normal):
                triangles = pose[self.faces]
                actual = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
                projection = np.einsum('ij,ij->i', actual, reference)
                assert np.min(projection) > 0, (result['entity'], action, int((projection <= 0).sum()))
                result['minOrientation'] = min(result['minOrientation'], float(projection.min()))
            extent = np.ptp(skin, axis=1)
            assert extent.min() > 1e-5 and extent.max() < 2 * np.ptp(self.p, axis=0).max()
            assert np.ptp(skin, axis=0).max() > self.model['heightM'] * .001, action
            for node, anchor in self.anchors.items():
                distance = np.linalg.norm(skin[:, anchor] - worlds[:, node, :3, 3], axis=1)
                result['socket'] = max(result['socket'], float(distance.max()))
            assert result['socket'] < 1e-5
            if action == 'idle':
                result['idleBase'] = abs(float(skin[0, :, 1].min()))
                assert result['idleBase'] < .001
            if action not in ('fly', 'swim', 'glide', 'roam', 'pulse', 'purify', 'startle') or (
                    action in ('swim', 'roam') and self.model.get('shape') in ('snail', 'slug', 'hydra')):
                floor = float(np.abs(skin[:, :, 1].min(axis=1)).max())
                result['floor'] = max(result['floor'], floor)
                if floor >= .001:
                    result.setdefault('groundClips', {})[action] = floor
            if action in ('fly', 'glide'):
                for side, sign in rig_air_water.SIDES:
                    base = self.ids['wing' + side]
                    tip = self.ids['wing_tip' + side]
                    def angle(node):
                        return sign * self.tracks[node, 'rotation'][:-1, 2]
                    if action == 'fly':
                        # Measure phase in the exported, interpolated quaternions.
                        a, b = (np.fft.rfft(angle(i))[1] for i in (base, tip))
                        lag = float(np.degrees(np.angle(a / b)))
                        assert 42 < lag < 89
                        result['phase' + side] = lag
                        assert np.ptp(angle(base)) > .23
                        assert np.ptp(angle(tip)) > .14
                    else:
                        assert .01 < np.ptp(angle(base)) < .065
            if action == 'swim':
                wake = worlds[:, self.ids['socket_wake'], :3, 3]
                result['wake'] = np.round(np.ptp(wake, axis=0), 6).tolist()
                assert np.ptp(wake, axis=0).max() > .01 * self.model['heightM']
            if action == 'attack' and 'socket_mouth_l' in self.ids:
                ids = [self.ids['socket_mouth' + s] for s in ('_r', '', '_l')]
                mouths = worlds[:, ids][:, :, :3, 3]
                peaks = np.argmax(mouths[:, :, 2], axis=0)
                result['strikePeaks'] = peaks.tolist()
                assert np.diff(peaks).min() > 0 and np.diff(mouths[:, :, 0], axis=1).min() > 0
            if action == 'purify':
                assert extent[-1, 1] < extent[0, 1] * .5
        return result


def _test_bell():
    # Synthetic dome and hanging strands exercise the optional vertical
    # template without requiring an external fixture or an asset mapping.
    a, t = np.meshgrid(np.linspace(0, 2*np.pi, 32), np.linspace(0, np.pi/2, 12))
    dome = np.column_stack([(np.cos(a)*np.sin(t)).ravel(), (1+.75*np.cos(t)).ravel(),
                            (np.sin(a)*np.sin(t)).ravel()])
    x, y = np.meshgrid([-.65, -.42, -.02, .02, .42, .65], np.linspace(0, 1, 24))
    strands = np.column_stack([x.ravel(), y.ravel(), (.15*np.sin(5*y+x)).ravel()])
    positions = np.vstack([dome, strands])
    model = dict(rig='aquatic', kind='pet', shape='jellyfish')
    data = rig_air_water.build_rig(model, positions)
    assert np.allclose(data['weights'].sum(axis=1), 1)
    pulse = data['clips']['pulse']
    xy = pulse['scale']['bell'][:, :2]
    assert np.ptp(xy[:, 0]) > .15 and np.corrcoef(xy.T)[0, 1] < -.99
    for side, _ in rig_air_water.SIDES:
        a = pulse['rotation']['tentacle' + side][:, 0]
        b = pulse['rotation']['tentacle_tip' + side][:, 0]
        assert 0 < np.argmax(b) - np.argmax(a) < len(a) / 3


def run(work):
    _test_bell()
    models = json.loads((work / 'mapping.json').read_text(encoding='utf-8'))['models']
    results = []
    for model in models:
        if model['rig'] not in rig_air_water.RIGS:
            continue
        metric = _Replay(work, model).run()
        results.append(metric)
        print(json.dumps(metric), flush=True)
    assert results
    assert max(m['floor'] for m in results) < .001
    counts = {field: sum(m[field] for m in results)
              for field in ('vertices', 'faces', 'bones', 'clips', 'sockets', 'samples')}
    counts['faceSamples'] = sum(m['faces'] * m['samples'] for m in results)
    print(json.dumps(dict(status='PASS', count=len(results), **counts)))


if __name__ == '__main__':
    run(Path(sys.argv[1]))
