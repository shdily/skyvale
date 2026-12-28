"""CPU-only integration fixture. Run python -B tools/hd/test_rig_io.py <private-work>."""
from pathlib import Path
import json
import sys

import numpy as np

import rig_io


def _fixture(model, positions):
    assert not positions.flags.writeable
    h = model['heightM']
    z0, z1 = np.min(positions[:, 2]), np.max(positions[:, 2])
    fraction = (positions[:, 2] - z0) / (z1 - z0)
    weights = np.column_stack((np.zeros_like(fraction), fraction, 1 - fraction))
    clips = {}
    for i, name in enumerate(rig_io.requirements('aquatic')['clips']):
        amount = (i + 1) * .09
        clips[name] = {
            'times': [0, .25, .5, .75, 1],
            'rotation': {'tail': [(0, y, 0) for y in (0, amount, 0, -amount, 0)]},
            'translation': {'body': [(0, y, 0) for y in (0, .01*h, 0, -.01*h, 0)]},
            'scale': {'body': [(1, y, 1) for y in (1, 1.015, 1, .985, 1)]},
        }
    return dict(
        bones=[('root', None, (0, 0, 0)), ('body', 'root', (0, h/2, 0)),
               ('tail', 'body', (0, h*.45, z0*.62))],
        sockets=[('socket_wake', 'tail', (0, h*.38, z0))],
        weights=weights, clips=clips,
    )


def _roundtrip(src, dst, record):
    base, original = rig_io._read(src)
    doc, binary = rig_io._read(dst)
    assert binary[:len(original)] == original
    for key in ('materials', 'textures', 'images', 'samplers', 'bufferViews', 'accessors'):
        assert doc[key][:len(base[key])] == base[key]
    assert len(doc['skins']) == len(doc['meshes']) == len(doc['meshes'][0]['primitives']) == 1
    assert len(doc['images']) == 3
    for view in doc['bufferViews']:
        assert view.get('byteOffset', 0) % 4 == 0
        assert view.get('byteOffset', 0) + view['byteLength'] <= len(binary)

    def accessor(index):
        info = doc['accessors'][index]
        view = doc['bufferViews'][info['bufferView']]
        array = np.frombuffer(binary, dtype={5126: '<f4', 5121: 'u1', 5123: '<u2'}[info['componentType']],
                              count=info['count'] * {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[info['type']],
                              offset=view.get('byteOffset', 0) + info.get('byteOffset', 0))
        return array.reshape(info['count'], -1)

    mesh = doc['meshes'][0]['primitives'][0]
    attrs = mesh['attributes']
    reference = base['meshes'][0]['primitives'][0]
    assert mesh['indices'] == reference['indices']
    for k, index in reference['attributes'].items():
        assert attrs[k] == index
    positions = accessor(attrs['POSITION'])
    joints = accessor(attrs['JOINTS_0'])
    weights = accessor(attrs['WEIGHTS_0'])
    assert doc['accessors'][attrs['WEIGHTS_0']]['normalized'] is True
    skin, nodes = doc['skins'][0], doc['nodes']
    assert nodes[0]['skin'] == 0 and nodes[skin['skeleton']]['name'] == 'root'
    assert [nodes[i]['name'] for i in skin['joints']] == record['bones']
    assert joints.shape == weights.shape == (len(positions), 4)
    assert np.max(joints) < len(skin['joints']) and np.all(weights.sum(axis=1) == 65535)
    parents = {child: i for i, node in enumerate(nodes) for child in node.get('children', [])}
    worlds = {}
    for i, node in enumerate(nodes):
        matrix = np.eye(4)
        matrix[:3, 3] = node.get('translation', [0, 0, 0])
        worlds[i] = worlds[parents[i]] @ matrix if i in parents else matrix
    inverse = accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    assert np.allclose(np.linalg.det(inverse), 1)
    bind = np.stack([worlds[i] for i in skin['joints']]) @ inverse
    error = float(np.abs(bind - np.eye(4)).max())
    assert error < 1e-6
    homogeneous = np.column_stack((positions, np.ones(len(positions))))
    restored = np.einsum('vjab,vb,vj->va', bind[joints], homogeneous, weights/65535.)
    vertex_error = float(np.linalg.norm(restored - homogeneous, axis=1).max())
    assert vertex_error < 1e-6
    assert [clip['name'] for clip in doc['animations']] == record['clips']
    for clip in doc['animations']:
        targets = set()
        for channel in clip['channels']:
            spec = channel['target']
            key = spec['node'], spec['path']
            assert key not in targets
            targets.add(key)
            sampler = clip['samplers'][channel['sampler']]
            times = accessor(sampler['input'])[:, 0]
            keys = accessor(sampler['output'])
            assert times[0] == 0 and np.all(np.diff(times) > 0)
            assert len(keys) == len(times) and np.isfinite(keys).all()
            assert np.allclose(keys[0], keys[-1]) and not np.allclose(keys[0], keys[1])
            if spec['path'] == 'rotation':
                assert np.allclose(np.linalg.norm(keys, axis=1), 1)
            elif spec['path'] == 'translation':
                assert np.allclose(keys[0], nodes[spec['node']]['translation'])
            else:
                assert spec['path'] == 'scale' and np.all(keys > 0)
    return {'vertices': len(positions), 'sourceBytesPreserved': len(original), 'maxBindError': error,
            'maxVertexError': vertex_error, 'weightSum': 65535, 'images': len(doc['images']),
            'bones': len(skin['joints']), 'clips': len(doc['animations'])}


def _rejections(src, dst, model):
    changes = [
        lambda r: r['bones'].append(('head', 'missing', (0, 0, 0))),
        lambda r: r['sockets'].clear(),
        lambda r: r['weights'].__setitem__(0, 0),
        lambda r: r['weights'].__setitem__((2, 1), np.nan),
        lambda r: r['clips'].pop('idle'),
        lambda r: r['clips']['idle']['times'].__setitem__(1, 0),
        lambda r: r['clips']['idle']['rotation'].update(tail=np.zeros((5, 4))),
        lambda r: r['clips']['idle']['scale'].update(body=np.zeros((5, 3))),
        lambda r: r['clips']['idle']['translation'].update(unknown=np.zeros((5, 3))),
    ]
    original = dst.read_bytes()
    for change in changes:
        def broken(metadata, positions):
            spec = _fixture(metadata, positions)
            change(spec)
            return spec
        try:
            rig_io.rig_glb(src, dst, model, broken)
        except ValueError:
            continue
        raise AssertionError('Malformed fixture unexpectedly passed')
    assert dst.read_bytes() == original
    return len(changes)


def run(work):
    data = json.loads((work / 'mapping.json').read_text(encoding='utf-8'))
    model = next(m for m in data['models'] if m['rig'] == 'aquatic' and m['kind'] != 'boss')
    src = work / 'painted' / (model['entityId'] + '.glb')
    dst = work / 'rig-tests' / 'fixture.glb'
    record = rig_io.rig_glb(src, dst, model, _fixture)
    metrics = _roundtrip(src, dst, record)
    metrics['rejected'] = _rejections(src, dst, model)
    metrics['bytes'] = dst.stat().st_size
    assert set(rig_io.requirements('biped', 'boss')['clips']) > set(rig_io.requirements('biped')['clips'])
    dense = np.random.default_rng(12).random((10000, 19))
    ids, weights = rig_io._weights(dense, *dense.shape)
    assert np.all(weights.sum(axis=1) == 65535)
    selected = np.take_along_axis(dense, ids, axis=1)
    quantisation_error = float(np.max(np.abs(weights / 65535 - selected / selected.sum(axis=1, keepdims=True))))
    assert quantisation_error < 1 / 65535
    metrics['maxWeightError'] = quantisation_error
    assert np.array_equal(ids, np.argsort(-dense, axis=1)[:, :4])
    assert np.allclose(rig_io._rotation(np.array([[0,0,0,1], [0,0,0,-1]], dtype=float)), [0,0,0,1])
    print(json.dumps({'status': 'PASS', **metrics, 'denseRows': len(dense)}))


if __name__ == '__main__':
    run(Path(sys.argv[1]))
