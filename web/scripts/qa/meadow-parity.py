"""Compare the two touch profiles and their per-layer control captures."""
from pathlib import Path
import json
import sys
from PIL import Image, ImageChops

root = Path(sys.argv[1])
baseline = Path(sys.argv[2]) if len(sys.argv) > 2 else None
cases = ('02-grass-close', 'world-canyon-dawn')


def difference_histogram(a, b):
    with Image.open(a) as first, Image.open(b) as second:
        assert first.size == second.size == (1920, 1080)
        delta = ImageChops.difference(first.convert('RGB'), second.convert('RGB'))
        r, g, b = delta.split()
        return ImageChops.lighter(ImageChops.lighter(r, g), b).histogram()


def changes(a, b):
    return sum(difference_histogram(a, b)[9:])


def inspect(path):
    out = {}
    for profile in ['standard', 'no-float-linear']:
        folder = path / profile
        report = json.loads((folder / 'report.json').read_text(encoding='utf8'))
        out[profile] = {}
        for case in cases:
            item = report[case]
            perf = item['perf']
            assert not item['errors']
            assert perf['floatLinear'] == (profile == 'standard')
            pic = folder / item['file']
            raw = {layer: changes(pic, folder / 'controls' / f'{case}-{layer}.png')
                   for layer in ('grass', 'heads', 'butterflies', 'repeat')}
            summary = dict(buffer=perf['buffer'], counts=perf['meadow'], changed=raw)
            if path == root:
                assert perf['buffer'] == [1920, 1080]
                assert [entry['total'] for entry in perf['meadow']] == [150000, 250000]
                assert all(0 < entry['drawn'] <= entry['total'] for entry in perf['meadow'])
                assert raw['grass'] > 10000 + raw['repeat']
                assert raw['heads'] > 1000 + raw['repeat']
                if case == 'world-canyon-dawn':
                    assert raw['butterflies'] > 100 + raw['repeat']
                if profile == 'no-float-linear':
                    histogram = difference_histogram(pic, path / 'standard' / item['file'])
                    gap = sum(histogram[9:])
                    # Keep the historical thresholded metric for comparisons.
                    # Exact equality requires pixelsChanged == 0.
                    summary['pixelsChanged'] = sum(histogram[1:])
                    summary['maxChannelDifference'] = max(i for i, n in enumerate(histogram) if n)
                    summary['pixelsOver8'] = gap
                    summary['pixelMismatch'] = gap
                    assert gap < 1920 * 1080 * .005
            out[profile][case] = summary
    return out


result = {'after': inspect(root)}
if baseline:
    result['before'] = inspect(baseline)
(root / 'parity.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps(result['after']['no-float-linear']))
