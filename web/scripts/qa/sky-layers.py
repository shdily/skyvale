"""Read back fixed player views without assigning a quality score.

Run with two frozen capture-painterly-review output directories. The optional
third directory supplies a rejected sunset candidate for the meridian check.
"""
import json
import sys
from pathlib import Path
from statistics import mean, median

from PIL import Image

HARBOR = 'showcase-harbor-sunset'
HALL = 'sanctuary-illusion-ocean'
ARROW = (315, 36, 675, 228)
TREES = ((145, 217, 360, 318), (1598, 159, 1805, 294))


def read(root, scene, expected):
    row = json.loads((root / 'report.json').read_text(encoding='utf-8'))[scene]
    assert row['freezeMotion'] and not row['errors'], (root, scene)
    assert row['shot'] == expected, (root, scene, 'camera or weather differs')
    with Image.open(root / row['file']) as source:
        assert source.size == (1920, 1080), source.size
        return source.convert('RGB')


def delta(a, b):
    return max(abs(i - j) for i, j in zip(a, b))


def sky(im):
    # The negative X meridian runs just left of the tower axis. Scan
    # neighbouring columns too, to include a seam shifted by a pixel.
    p = im.load()
    x0, y0, x1, y1 = ARROW
    vertical = [delta(p[x, y - 1], p[x, y]) for y in range(y0, y1) for x in range(x0, x1)]
    columns = {x: mean(delta(p[x - 1, y], p[x, y]) for y in range(20, 136)) for x in range(937, 960)}
    return {
        'arrowMeanVerticalDelta': round(mean(vertical), 3),
        'meridianColumn': max(columns, key=columns.get),
        'maxColumnMeanDelta': round(max(columns.values()), 3),
        'medianColumnMeanDelta': round(median(columns.values()), 3),
    }


def flower(im, box):
    area = im.crop(box)
    pixels = [area.getpixel((x, y)) for y in range(area.height) for x in range(area.width)]
    # sRGB bytes, unchanged by the audit. Includes gaps, twigs and shaded petals.
    return {
        'medianRGB': [int(median(c)) for c in zip(*pixels)],
        'lightPinkFraction': round(mean(r > 178 and b > 155 and r > g + 16 and b > g + 14
                                        for r, g, b in pixels), 4),
    }


def main(before, after, *variants):
    camera = json.loads((before / 'report.json').read_text(encoding='utf-8'))
    data = {'arrow': ARROW, 'trees': TREES, 'samples': {}}
    for root in (before, *variants, after):
        row = sky(read(root, HARBOR, camera[HARBOR]['shot']))
        if root in (before, after):
            hall = read(root, HALL, camera[HALL]['shot'])
            row['blossoms'] = [flower(hall, box) for box in TREES]
        data['samples'][root.name] = row
    result = json.dumps(data, indent=2)
    (after / 'sky-layers.json').write_text(result + '\n', encoding='utf-8')
    print(result)
    final = data['samples'][after.name]
    # Persistent vertical discontinuity, not a general contrast limit.
    assert final['maxColumnMeanDelta'] < 5 + 3 * final['medianColumnMeanDelta'], 'Check cloud seam'


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
