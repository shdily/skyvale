"""Compare two frozen ECHO_REVIEW_GORGE runs, each saved as gorge-probes.json.

Run python scripts/qa/gorge-compare.py BEFORE AFTER from the repository root.
The fixed crop quantifies the divider artifact, not overall picture quality.
"""
import json
import math
import sys
from pathlib import Path

from PIL import Image


def measure_edge(file):
    # A horizontal derivative catches the two oblique borders of the blue wedge.
    with Image.open(file) as frame:
        strip = frame.crop((305, 828, 666, 859)).convert('RGB')
    pixels = strip.load()
    differences = sorted(math.dist(pixels[x, y], pixels[x + 1, y])
                         for y in range(strip.height) for x in range(strip.width - 1))
    return dict(over13=sum(value > 13 for value in differences),
                maximum=round(differences[-1], 1),
                p99=round(differences[int(.99 * len(differences))], 1))


def compare(before, after):
    previous, current = [
        json.loads((p / 'gorge-probes.json').read_text(encoding='utf-8')) for p in (before, after)
    ]
    assert set(previous) == set(current), 'Camera list changed'
    water = {}
    for name, a in previous.items():
        b = current[name]
        assert a['shot'] == b['shot'] and a['freezeMotion'] and b['freezeMotion'], name
        assert not a['errors'] and not b['errors'], name
        hashes = a['gorge']['water']
        assert hashes and hashes == b['gorge']['water'], f'Water mesh mismatch at {name}'
        for key, value in hashes.items():
            assert len(value) == 64 and water.setdefault(key, value) == value, name
        for base, item in [(before, a), (after, b)]:
            with Image.open(base / item['file']) as image:
                assert image.size == (1920, 1080), name
                image.verify()
    for gorge in ['golden-rim', 'mirror-falls', 'amethyst-coast']:
        assert gorge + '-cascade-pools' in water, gorge
    focus = 'gorge-foam'
    result = dict(cameras=list(current), water=water,
                  before=measure_edge(before / previous[focus]['file']),
                  after=measure_edge(after / current[focus]['file']))
    (after / 'gorge-comparison.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(f'{len(current)} views, {len(water)} water meshes', result['before'], result['after'])


if __name__ == '__main__':
    compare(*map(Path, sys.argv[1:]))
