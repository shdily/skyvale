"""CPU checks over emitted land GLBs, independent of the template pose solver.

Sample local translations and quaternion SLERP at every key and quarter key.
Check world joints, inverse bind matrices, planted paw paths, skinned foot
patches, and saddle contact. Works on uncompressed rigged assets.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

if __package__:
    from .rig_io import _read, requirements
    from .rig_land import models
else:
    from rig_io import _read, requirements
    from rig_land import models


def _access(doc, binary, key):
    info = doc['accessors'][key]
    view = doc['bufferViews'][info['bufferView']]
    kind = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[info['componentType']]
    width = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[info['type']]
    size = np.dtype(kind).itemsize
    a = np.ndarray((info['count'], width), dtype=kind, buffer=binary,
                   offset=info.get('byteOffset', 0)+view.get('byteOffset', 0),
                   strides=(view.get('byteStride', width*size), size))
    if info.get('normalized'):
        return a.astype(float)/np.iinfo(kind).max
    return a.astype(float) if info['componentType'] == 5126 else a.astype(int)


def _slerp(a, b, mix):
    dot = (a*b).sum(1, keepdims=True)
    b = b*np.where(dot < 0, -1., 1.)
    angle = np.arccos(np.clip(np.abs(dot), 0, 1))
    q = np.sin((1-mix)*angle)*a + np.sin(mix*angle)*b
    q = np.where(angle < 1e-6, a*(1-mix)+mix*b, q)
    return q/np.linalg.norm(q, axis=1, keepdims=True)


def _rot(q):
    x, y, z, w = q.T
    return np.stack([1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w),
                     2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w),
                     2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)],
                    axis=1).reshape(-1, 3, 3)


def _frames(doc, get, clip=None):
    """Evaluate the authored animation, including the intervals between keys."""
    times, tracks = np.zeros(1), {}
    if clip:
        for channel in clip['channels']:
            sampler = clip['samplers'][channel['sampler']]
            assert sampler.get('interpolation', 'LINEAR') == 'LINEAR'
            keys = get(sampler['input']).ravel()
            assert np.all(np.diff(keys) > 0) and keys[0] == 0
            if not tracks:
                times = np.interp(np.arange(4*(len(keys)-1)+1)/4, np.arange(len(keys)), keys)
            values = get(sampler['output'])
            i = np.clip(np.searchsorted(keys, times, side='right')-1, 0, len(keys)-2)
            mix = ((times-keys[i])/(keys[i+1]-keys[i]))[:, None]
            a, b = values[i], values[i+1]
            path = channel['target']['path']
            if path == 'rotation':
                assert np.max(np.abs(np.linalg.norm(values, axis=1)-1)) < 1e-5
                samples = _rot(_slerp(a, b, mix))
            else:
                samples = a+(b-a)*mix
            tracks[channel['target']['node'], path] = samples
    parents = {child: i for i, node in enumerate(doc['nodes']) for child in node.get('children', [])}
    transforms = np.tile(np.eye(4), (len(doc['nodes']), len(times), 1, 1))
    for i, node in enumerate(doc['nodes']):
        local = transforms[i]
        local[:, :3, 3] = tracks.get((i, 'translation'), node.get('translation', (0, 0, 0)))
        local[:, :3, :3] = tracks.get((i, 'rotation'), np.eye(3))
        if (i, 'scale') in tracks:
            local[:, :3, :3] *= tracks[i, 'scale'][:, None, :]
        if i in parents:
            assert parents[i] < i
            local[:] = transforms[parents[i]] @ local
    assert np.isfinite(transforms).all()
    assert np.min(np.linalg.det(transforms[:, :, :3, :3])) > 1e-7
    return times / max(times[-1], 1e-9), transforms


def _check(model, path):
    doc, data = _read(path)

    def get(key):
        return _access(doc, data, key)

    spec = requirements(model['rig'], model['kind'])
    nodes = {node['name']: i for i, node in enumerate(doc['nodes']) if 'name' in node}
    assert set(spec['bones']+spec['sockets']).issubset(nodes)
    assert set(spec['clips']).issubset(c['name'] for c in doc['animations'])
    skin = doc['skins'][0]
    joint_ids = skin['joints']
    inv = get(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    attrs = doc['meshes'][0]['primitives'][0]['attributes']
    p, joints, weights = (get(attrs[k]) for k in ('POSITION', 'JOINTS_0', 'WEIGHTS_0'))
    assert np.max(np.abs(weights.sum(axis=1)-1)) < 1e-6 and weights.min() >= 0
    assert 0 <= joints.min() and joints.max() < len(joint_ids)
    rest = _frames(doc, get)[1][:, 0]
    assert np.max(np.abs(rest[joint_ids] @ inv-np.eye(4))) < 1e-5
    assert np.allclose(rest[nodes['root']], np.eye(4))

    # Precompute homogeneous linear-blend skin coefficients for the complete
    # surface, including the supporting patches at all quarter-key times.
    coords = np.column_stack([p, np.ones(len(p))])
    coeff = np.zeros((len(p), len(joint_ids), 4))
    rows = np.arange(len(p))
    for j in range(4):
        coeff[rows, joints[:, j]] += weights[:, j, None]*coords
    coeff = coeff.reshape(len(p), -1)
    soles = {name: nodes[name] for name in spec['sockets'] if name != 'socket_saddle'}
    quad = model['rig'] == 'quadruped'
    compact = not quad and np.ptp([rest[n, 0, 3] for n in soles.values()]) < .10*model['heightM']
    patches = {}
    for name, n in soles.items():
        parent = next(i for i, node in enumerate(doc['nodes']) if n in node.get('children', []))
        idx = joint_ids.index(parent)
        part = np.sum((joints == idx)*weights, axis=1)
        if compact:
            region = (p[:, 0]*rest[n, 0, 3] > 0) & (p[:, 1] <= .045*model['heightM'])
        else:
            region = (part > .999) & (p[:, 1] <= .045*model['heightM'])
        assert region.any(), name
        patches[name] = coeff[region]
    saddle = nodes.get('socket_saddle')
    if saddle is not None:
        location = rest[saddle, :3, 3]
        seat_vertex = np.argmin(np.linalg.norm(p-location, axis=1))
    result = dict(vertices=len(p), clips=len(doc['animations']), soles=len(soles), frames=0,
                  ground=0., slip=0., seat=0., below=0., skin=0., loop=0.)
    problems = []
    for clip in doc['animations']:
        action = clip['name']
        t, poses = _frames(doc, get, clip)
        assert np.allclose(poses[nodes['root']], np.eye(4))
        result['frames'] += len(t)
        bone = poses[joint_ids] @ inv[:, None]
        projection = bone.transpose(1, 2, 0, 3).reshape(len(t), 4, -1)
        below = max(0., max(float(-(coeff @ projection[i:i+64, 1].T).min())
                            for i in range(0, len(t), 64)))
        result['below'] = max(result['below'], below)
        if action not in ('charge', 'break', 'purify'):
            seam = np.max(np.abs(poses[:, 0]-poses[:, -1]))
            result['loop'] = max(result['loop'], float(seam))
        if saddle is not None:
            target = poses[saddle, :, :3, 3]
            skinned = projection[:, :3, :] @ coeff[seat_vertex]
            result['seat'] = max(result['seat'], float(np.linalg.norm(skinned-target, axis=1).max()))
        if action == 'purify':
            if below >= .001:
                problems.append((action, 0., round(1000*below, 4)))
            continue
        error = 0.
        for name, n in soles.items():
            contact = np.ones(len(t), dtype=bool)
            delta = 0*t
            tag = name.rsplit('_', 1)[1]
            if action in ('walk', 'run'):
                run = action == 'run'
                travel = model['heightM']*(.66 if run else .42)
                phase = .5 if tag.endswith('r') else 0.
                if tag.startswith('b'):
                    phase += .5 if run else .25
                duty = .4375 if run else .625
                if compact:
                    phase, duty = 0., (.3125 if run else .4375)
                # Round time at cycle boundaries to remove float32 time noise.
                u = np.round(t+phase, 6) % 1.
                contact = u <= duty
                delta = travel*(.5*duty-u)
            target = poses[n, :, :3, 3]
            slip = np.hypot(target[:, 0]-rest[n, 0, 3], target[:, 2]-rest[n, 2, 3]-delta)
            skin = (patches[name] @ projection[contact, 1, :].T).min(axis=0)
            for metric, measurements in (('skin', skin), ('ground', target[contact, 1]),
                                          ('slip', slip[contact])):
                peak = float(np.max(np.abs(measurements)))
                result[metric] = max(result[metric], peak)
                error = max(error, peak)
        if max(error, below) >= .001:
            problems.append((action, round(1000*error, 4), round(1000*below, 4)))
    if problems:
        result['errors_mm'] = problems
    return result


def _riding(mount, riders):
    """Test actual paired ride tracks under changing heading, grade and position."""
    def attachment(path, name, actions):
        doc, data = _read(path)
        node = next(i for i, n in enumerate(doc['nodes']) if n.get('name') == name)
        clips = {c['name']: c for c in doc['animations']}
        return np.concatenate([_frames(doc, lambda key: _access(doc, data, key), clips[a])[1][node]
                               for a in actions])

    saddle = attachment(mount, 'socket_saddle', ('idle', 'walk', 'run'))
    phase = np.linspace(0., 2*np.pi, len(saddle))
    heading = np.tile(np.eye(4), (len(phase), 1, 1))
    heading[:, 0, 0] = heading[:, 2, 2] = np.cos(phase)
    heading[:, 0, 2], heading[:, 2, 0] = np.sin(phase), -np.sin(phase)
    heading[:, :3, 3] = np.column_stack([280*np.cos(phase), 8*np.sin(3*phase), 420*np.sin(phase)])
    grade = np.tile(np.eye(4), (len(phase), 1, 1))
    slope = .23*np.sin(4*phase)
    grade[:, 1, 1] = grade[:, 2, 2] = np.cos(slope)
    grade[:, 2, 1], grade[:, 1, 2] = np.sin(slope), -np.sin(slope)
    target = heading @ grade @ saddle
    peak = 0.
    for path in riders:
        seat = attachment(path, 'socket_seat', ('ride',))
        local = seat[np.arange(len(saddle)) % len(seat)]
        root = target @ np.linalg.inv(local)
        aligned = root.astype('f') @ local.astype('f')
        drift = aligned[:, :3, 3]-target[:, :3, 3]
        peak = max(peak, float(np.linalg.norm(drift, axis=1).max()))
    assert peak < .001, peak
    return {'riding_samples': len(saddle)*len(riders), 'max_alignment_m': peak}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mapping', type=Path, required=True)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--entity')
    parser.add_argument('--rider', type=Path, action='append', help='Rigged rider GLB for --entity mount')
    args = parser.parse_args()
    if args.rider and not args.entity:
        parser.error('Choose the mount with --entity when supplying riders')
    results = []
    for model in models(args.mapping, args.entity):
        record = _check(model, args.input/(model['entityId']+'.glb'))
        print(model['entityId'], json.dumps(record), flush=True)
        results.append(record)
        if args.rider:
            print(json.dumps(_riding(args.input/(model['entityId']+'.glb'), args.rider)))
    if any(max(r[key] for key in ('ground', 'slip', 'seat', 'below', 'skin', 'loop')) >= .001 for r in results):
        raise SystemExit('Ground rig acceptance failed')


if __name__ == '__main__':
    main()
