"""CPU-only validation of actual emitted humanoid GLBs and their interpolation.

Run python -B tools/hd/test_rig_humanoid.py <private-work> [--entity <id>].
The test reads the painted sources and the matching rigged outputs, never
renders a frame and does not require the asset directory to be writable.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

if __name__ == '__main__':
    for key in ('OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'OPENBLAS_NUM_THREADS',
                'NUMEXPR_NUM_THREADS', 'VECLIB_MAXIMUM_THREADS', 'BLIS_NUM_THREADS'):
        os.environ[key] = '1'

import numpy as np

if __package__:
    from . import rig_io
    from .rig_humanoid import GAITS
else:
    import rig_io
    from rig_humanoid import GAITS


def _expand(track, rotation):
    """Quarter-step samples with glTF LINEAR (slerp on quaternion tracks)."""
    u = np.arange(4)[None, :, None]/4
    a, b = track[:-1, None], track[1:, None]
    lerped = (1-u)*a + u*b
    if rotation:
        dot = (a*b).sum(axis=-1, keepdims=True)
        assert np.min(dot) >= -1.e-6
        angle = np.arccos(np.clip(dot, -1., 1.))
        slerped = (np.sin((1-u)*angle)*a + np.sin(u*angle)*b)/np.maximum(np.sin(angle), 1.e-9)
        lerped = np.where(dot > .99999, lerped, slerped)
        lerped /= np.linalg.norm(lerped, axis=-1, keepdims=True)
    return np.vstack([lerped.reshape(-1, track.shape[1]), track[-1]])


def _matrix(q):
    x, y, z, w = q.T
    return np.array([[1-2*(y*y+z*z), 2*(x*y-w*z), 2*(x*z+w*y)],
                     [2*(x*y+w*z), 1-2*(x*x+z*z), 2*(y*z-w*x)],
                     [2*(x*z-w*y), 2*(y*z+w*x), 1-2*(x*x+y*y)]]).transpose(2, 0, 1)


def _frames(clip, accessor, rest, parents):
    samplers = clip['samplers']
    timeline = accessor(samplers[0]['input'])
    assert timeline[0, 0] == 0 and np.all(np.diff(timeline[:, 0]) > 0.)
    phase = _expand(timeline, False)[:, 0]/timeline[-1, 0]
    matrices = np.broadcast_to(rest, (len(phase), *rest.shape)).copy()
    targeted = set()
    for channel in clip['channels']:
        sampler = samplers[channel['sampler']]
        node, kind = channel['target']['node'], channel['target']['path']
        assert (node, kind) not in targeted
        targeted.add((node, kind))
        assert sampler.get('interpolation', 'LINEAR') == 'LINEAR'
        assert np.array_equal(accessor(sampler['input']), timeline)
        track = accessor(sampler['output'])
        assert np.isfinite(track).all() and len(track) == len(timeline)
        values = _expand(track, kind == 'rotation')
        if kind == 'rotation':
            assert np.max(abs(np.linalg.norm(track, axis=1)-1)) < 1.e-6
            matrices[:, node, :3, :3] = _matrix(values)
        elif kind == 'translation':
            matrices[:, node, :3, 3] = values
        else:
            assert kind == 'scale' and np.all(values > 0)
            matrices[:, node, :3, :3] *= values[:, None, :]
    for child in sorted(parents):
        assert parents[child] < child
        matrices[:, child] = matrices[:, parents[child]] @ matrices[:, child]
    assert np.isfinite(matrices).all()
    assert np.min(np.linalg.det(matrices[:, :, :3, :3])) > 1.e-5
    assert np.max(np.ptp(matrices, axis=0)) > .001
    return phase, matrices


def _gap_to_body(matrices, ids, h, held):
    """Check both a straight +Z weapon and rigid hand-bound mesh details."""
    root = matrices[:, ids['socket_weapon']]
    chest = matrices[:, ids['chest']]
    local = np.linalg.inv(chest) @ root
    ray = local[:, None, :3, 3]/h + local[:, None, :3, 2]*np.linspace(0, .32, 17)[None, :, None]
    def distance(points):
        points[:, :, 1] -= np.clip(points[:, :, 1], -.115, .074)
        return float((np.min(np.linalg.norm(points, axis=-1))-.083)*h)

    clearance = distance(ray)
    for joint, positions in held:
        carried = np.linalg.inv(chest) @ matrices[:, joint]
        relative = (carried[:, :3] @ positions.T).transpose(0, 2, 1)/h
        clearance = min(clearance, distance(relative))
    return clearance


def check(work, model):
    name, height = model['entityId'], model['heightM']
    source, original = rig_io._read(work/'painted'/(name+'.glb'))
    doc, data = rig_io._read(work/'rigged'/(name+'.glb'))
    assert data[:len(original)] == original
    assert doc['images'] == source['images'] and doc['materials'] == source['materials']

    def read(index):
        a = doc['accessors'][index]
        view = doc['bufferViews'][a['bufferView']]
        width = {'VEC3': 3, 'VEC4': 4, 'SCALAR': 1, 'MAT4': 16}[a['type']]
        dtype = np.dtype({5126: '<f4', 5121: 'u1', 5123: '<u2', 5125: '<u4'}[a['componentType']])
        return np.ndarray((a['count'], width), dtype=dtype, buffer=data,
                          offset=view.get('byteOffset', 0)+a.get('byteOffset', 0),
                          strides=(view.get('byteStride', dtype.itemsize*width), dtype.itemsize))

    def accessor(index):
        return read(index).astype(float)

    nodes = doc['nodes']
    skin, = doc['skins']
    ids = {node.get('name'): i for i, node in enumerate(nodes)}
    assert len(nodes) == len(ids)
    parents = {c: i for i, node in enumerate(nodes) for c in node.get('children', [])}
    spec = rig_io.requirements('humanoid', model['kind'])
    names = [nodes[i]['name'] for i in skin['joints']]
    assert set(spec['bones']).issubset(names)
    assert set(spec['sockets']).issubset(ids)
    assert set(spec['clips']).issubset(a['name'] for a in doc['animations'])
    for socket, bone in (('seat', 'hips'), ('weapon', 'hand_r'), ('shoulder', 'chest'),
                         ('scarf', 'chest'), ('cape', 'chest'), ('armor', 'chest'),
                         ('sole_l', 'ankle_l'), ('sole_r', 'ankle_r')):
        assert parents[ids['socket_'+socket]] == ids[bone]

    rest = np.repeat(np.eye(4)[None, :, :], len(nodes), axis=0)
    rest[:, :3, 3] = [n.get('translation', [0, 0, 0]) for n in nodes]
    bind = rest.copy()
    for child in sorted(parents):
        bind[child] = bind[parents[child]] @ bind[child]
    ibm = accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    error = float(np.abs(bind[skin['joints']] @ ibm - np.eye(4)).max())
    assert error < 1.e-6
    attrs = doc['meshes'][0]['primitives'][0]['attributes']
    p = accessor(attrs['POSITION'])
    j = read(attrs['JOINTS_0'])
    quantised = read(attrs['WEIGHTS_0'])
    assert doc['accessors'][attrs['WEIGHTS_0']]['normalized']
    assert j.max() < len(names) and np.all(quantised.sum(1) == np.iinfo(quantised.dtype).max)
    assert set(j[quantised > 0]) == set(range(1, len(names)))
    unique, first, inverse = np.unique(p, axis=0, return_index=True, return_inverse=True)
    assert np.array_equal(quantised[first][inverse.ravel()], quantised)
    assert np.array_equal(j[first][inverse.ravel()], j)
    feet, held = [], []
    local = np.column_stack((unique, np.ones(len(unique))))
    # Sparse blended bind positions packed once for evaluating every vertex
    # against each sampled pose, including hem tips lower than the boot toe.
    weighted = np.zeros((len(unique), len(names), 4))
    dense = quantised[first].astype(float)/np.iinfo(quantised.dtype).max
    weighted[np.arange(len(unique))[:, None], j[first]] = dense[:, :, None]*local[:, None]
    weighted = weighted.reshape(len(unique), -1)
    for side, sign in (('l', 1), ('r', -1)):
        mask = (unique[:, 0]*sign > .003*height) & (unique[:, 1] < .04*height)
        assert np.all(j[first[mask], 0] == names.index('ankle_'+side))
        assert np.all(quantised[first[mask], 1:] == 0)
        feet.append(np.column_stack((unique[mask], np.ones(mask.sum()))))
        hand = names.index('hand_'+side)
        rigid = (j[first, 0] == hand) & (dense[:, 0] == 1.)
        if np.any(rigid):
            held.append((ids['hand_'+side], local[rigid] @ ibm[hand].T))

    frames, planted = 0, 0
    contact, slip, seat, penetration = 0., 0., 0., 0.
    clearance, knee_width = float('inf'), float('inf')
    worst = {}
    for clip in doc['animations']:
        key = clip['name']
        phase, world = _frames(clip, accessor, rest, parents)
        frames += len(phase)
        assert np.max(abs(world[:, ids['root']]-np.eye(4))) < 1.e-7
        gap = _gap_to_body(world, ids, height, held)
        if gap < clearance:
            worst['weapon'] = key
            clearance = gap
        if key == 'idle':
            for side in ('l', 'r'):
                # The ready pose must already have hands well below the shoulders.
                hands = world[:, ids['hand_'+side], 1, 3]
                shoulders = world[:, ids['upper_arm_'+side], 1, 3]
                assert np.all(shoulders-hands > .09*height)
                assert np.min(np.linalg.det(world[:, ids['eyelid_'+side], :3, :3])) < .2
        if key == 'ride':
            seat_frames = world[:, ids['socket_seat']]
            # A moving, tilted saddle, evaluated in world space rather than
            # subtracting only its elevation.
            saddle = np.tile(np.eye(4), (len(phase), 1, 1))
            angles = np.sin(phase*2*np.pi)*.19
            saddle[:, 1, 1] = saddle[:, 2, 2] = np.cos(angles)
            saddle[:, 1, 2], saddle[:, 2, 1] = -np.sin(angles), np.sin(angles)
            saddle[:, :3, 3] = np.column_stack((phase*1.3, 1.45+.11*angles, -.37+phase))
            adjusted = saddle @ np.linalg.inv(seat_frames)
            seat = float(abs(adjusted @ seat_frames - saddle).max())
            for side in ('l', 'r'):
                dx = world[:, ids['shin_'+side], 0, 3] - seat_frames[:, 0, 3]
                knee_width = min(knee_width, float(np.min(abs(dx))))
        if key not in GAITS and key not in ('idle', 'land', 'jump', 'attack', 'hit', 'interact',
                                             'pet', 'look_l', 'look_r', 'greet'):
            continue
        vertex_matrices = world[:, skin['joints']] @ ibm
        ordinates = weighted @ vertex_matrices[:, :, 1].reshape(len(phase), -1).T
        penetration = max(penetration, float(-ordinates.min()))
        for i, side in enumerate(('l', 'r')):
            ankle = names.index('ankle_'+side)
            foot = world[:, ids['ankle_'+side]] @ ibm[ankle]
            low = np.min(foot[:, 1] @ feet[i].T, axis=1)
            penetration = max(penetration, float(-low.min()))
            sole = world[:, ids['socket_sole_'+side], :3, 3]
            if key in GAITS:
                length, stance, _ = GAITS[key]
                cycle = (phase+.5*i+1.e-7) % 1
                active = cycle <= stance+2.e-7
                locked = sole[active].copy()
                locked[:, 2] += cycle[active]*length*height
                drift = float(np.max(np.linalg.norm(locked-locked[0], axis=1)))
                if drift > slip:
                    worst['slip'] = key
                    slip = drift
            elif key == 'jump':
                active = phase <= .20+1.e-7
            else:
                active = np.ones(len(phase), bool)
            planted += int(active.sum())
            gap = float(max(np.max(abs(low[active])), np.max(abs(sole[active, 1]))))
            if gap > contact:
                worst['foot'] = key
                contact = gap
    return dict(entityId=name, vertices=len(p), bones=len(names), clips=len(doc['animations']),
                rigidHandVertices=sum(len(pts) for _, pts in held),
                frames=frames, planted=planted, maxBindError=error, maxSeatError=seat,
                contactMm=round(1000*contact, 5), driftMm=round(1000*slip, 5),
                penetrationMm=round(1000*penetration, 5), weaponGapMm=round(1000*clearance, 3),
                kneeHalfWidthM=round(knee_width, 5), worst=worst)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('work', type=Path)
    cli.add_argument('--entity')
    args = cli.parse_args()
    models = json.loads((args.work/'mapping.json').read_text(encoding='utf-8-sig'))['models']
    reports = []
    for model in models:
        if model['rig'] == 'humanoid' and (args.entity is None or args.entity == model['entityId']):
            result = check(args.work, model)
            print(json.dumps(result), flush=True)
            reports.append(result)
    if not reports:
        cli.error('No matching humanoids')
    for r in reports:
        assert r['maxSeatError'] < .001 and r['kneeHalfWidthM'] > .30, r
        assert max(r['contactMm'], r['driftMm'], r['penetrationMm']) < 1., r
        assert r['weaponGapMm'] > 0, r


if __name__ == '__main__':
    main()
