"""Measure local detail, repeated texture and registered A/B RGB change."""
import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from world_review_images import CROP, NATIVE, native_image, ordered_captures

COLS, ROWS = 16, 15
WINDOW = (NATIVE[0] // COLS, NATIVE[1] // ROWS)
SAMPLE = 4
CHANGE_PIXEL = 12
LIMITS = {'repeatCorrelation': .48, 'repeatHarmonic': .30, 'repeatHalfLagMax': .20,
          'changeMean': 12, 'changeShare': .35, 'flatVariance': 15, 'flatEntropy': 1.5}


def luma_statistics(pixels):
    hist = np.bincount(pixels.ravel() >> 3, minlength=32)
    probabilities = hist[hist > 0] / pixels.size
    return float(pixels.var()), float(-np.sum(probabilities * np.log2(probabilities)))


def repeat_peak(pixels):
    # Area sampling suppresses subpixel aliasing. The Laplacian removes gradients.
    h, w = pixels.shape
    coarse = pixels.reshape(h // SAMPLE, SAMPLE, w // SAMPLE, SAMPLE).mean(axis=(1, 3))
    interior = coarse[1:-1, 1:-1]
    detail = 4 * interior - coarse[:-2, 1:-1] - coarse[2:, 1:-1] - coarse[1:-1, :-2] - coarse[1:-1, 2:]
    detail -= detail.mean()
    if detail.std() < 2:
        return 0., 0., (0, 0)
    h, w = detail.shape
    fft_size = (2 * h, 2 * w)
    spectrum = np.fft.rfft2(detail, s=fft_size, axes=(0, 1))
    products = np.fft.irfft2(np.abs(spectrum) ** 2, s=fft_size, axes=(0, 1))
    # Use the variance of the two overlapping regions at each lag.
    dy, dx = np.mgrid[-h // 2:h // 2 + 1, -w // 2:w // 2 + 1]
    energy = np.pad((detail ** 2).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    y0, x0 = np.maximum(-dy, 0), np.maximum(-dx, 0)
    y1, x1 = h - np.maximum(dy, 0), w - np.maximum(dx, 0)

    def rectangle(ya, xa, yb, xb):
        return energy[yb, xb] - energy[ya, xb] - energy[yb, xa] + energy[ya, xa]

    norm = np.sqrt(np.maximum(1e-8, rectangle(y0, x0, y1, x1) * rectangle(y0 + dy, x0 + dx, y1 + dy, x1 + dx)))
    corr = np.clip(products[dy, dx] / norm, -1., 1.)
    # Two periods must fit inside the sampled overlap. Keep one sign of each lag.
    ys, xs = np.where((dx ** 2 + dy ** 2 >= 4 ** 2) & (abs(dy) <= h // 4) & (abs(dx) <= w // 4)
                      & ((dy > 0) | ((dy == 0) & (dx > 0))))
    lags_y, lags_x = dy[ys, xs], dx[ys, xs]
    first = corr[ys, xs]
    second = corr[2 * lags_y + h // 2, 2 * lags_x + w // 2]
    half = corr[np.rint(lags_y / 2).astype(int) + h // 2, np.rint(lags_x / 2).astype(int) + w // 2]
    periodic = half <= LIMITS['repeatHalfLagMax']
    if not periodic.any():
        return 0., 0., (0, 0)
    index = int(np.argmax(np.where(periodic, np.minimum(first, second), -np.inf)))
    return float(first[index]), float(second[index]), (int(lags_x[index] * SAMPLE), int(lags_y[index] * SAMPLE))


def rgb_change(a, b):
    delta = np.abs(a.astype(np.int16) - b).mean(axis=2)
    return float(delta.mean()), float(np.mean(delta >= CHANGE_PIXEL))


def analyze(candidate, baseline):
    with native_image(candidate) as picture:
        luma = np.asarray(picture.convert('L'))
        rgb = np.asarray(picture.convert('RGB'))
    with native_image(baseline) as picture:
        before = np.asarray(picture.convert('RGB'))
    windows = []
    width, height = WINDOW
    for row in range(ROWS):
        for column in range(COLS):
            x, y = column * width, row * height
            region = np.s_[y:y + height, x:x + width]
            pixels = luma[region]
            variance, entropy = luma_statistics(pixels)
            repeat, harmonic, lag = repeat_peak(pixels)
            delta, share = rgb_change(before[region], rgb[region])
            windows.append({'center': [x + width // 2, y + height // 2],
                            'variance': round(variance, 2), 'entropy': round(entropy, 3),
                            'repeat': round(repeat, 3), 'harmonic': round(harmonic, 3), 'lag': lag,
                            'delta': round(delta, 3), 'changedShare': round(share, 4)})
    flags = {'repeat': [], 'largeChange': [], 'flatAmidDetail': []}
    for index, window in enumerate(windows):
        row, column = divmod(index, COLS)
        neighbors = [windows[r * COLS + c] for r, c in ((row - 1, column), (row + 1, column),
                     (row, column - 1), (row, column + 1)) if 0 <= r < ROWS and 0 <= c < COLS]
        if window['repeat'] >= LIMITS['repeatCorrelation'] and window['harmonic'] >= LIMITS['repeatHarmonic']:
            flags['repeat'].append(index)
        if window['delta'] >= LIMITS['changeMean'] and window['changedShare'] >= LIMITS['changeShare']:
            flags['largeChange'].append(index)
        if (window['variance'] <= LIMITS['flatVariance'] and window['entropy'] <= LIMITS['flatEntropy']
                and sum(neighbor['entropy'] >= 2.75 for neighbor in neighbors) >= 3):
            flags['flatAmidDetail'].append(index)
    return {'windows': windows, 'flags': flags, 'meanRgbDelta': round(float(np.mean([w['delta'] for w in windows])), 3),
            'changedPixelShare': round(float(np.mean([w['changedShare'] for w in windows])), 4)}


def heat_color(value):
    value = max(0., min(1., value))
    return (round(18 + 237 * value), round(27 + 185 * value ** 2), round(68 + 20 * value))


def write_summary(results, output):
    width, height = 576, 138
    sheet = Image.new('RGB', (width * 4, height * 4 + 54), '#101620')
    draw = ImageDraw.Draw(sheet)
    title = ImageFont.load_default(size=17)
    label = ImageFont.load_default(size=12)
    draw.text((12, 8), 'Native A/B QA | B local detail and repeats | same-coordinate RGB change', font=title)
    draw.text((12, 31), 'Maps use fixed scales. White boxes mark flagged cells. RGB change can include motion or lighting.', font=label)
    maps = (
        ('Log variance', lambda item: math.log1p(item['variance']) / math.log1p(4096), 'flatAmidDetail'),
        ('Entropy 0-5 bits', lambda item: item['entropy'] / 5, 'flatAmidDetail'),
        ('Repeat 0-1', lambda item: min(item['repeat'], item['harmonic']), 'repeat'),
        ('A/B mean 0-32', lambda item: item['delta'] / 32, 'largeChange'),
    )
    for index, (camera, scene) in enumerate(results.items()):
        x, y = index % 4 * width + 10, index // 4 * height + 55
        counts = '/'.join(str(len(scene['flags'][key])) for key in ('flatAmidDetail', 'repeat', 'largeChange'))
        draw.text((x, y), f'{index + 1:02d}  {camera}   flat/repeat/delta: {counts}', font=title)
        for m, (name, value, flag) in enumerate(maps):
            ox, oy = x + m * 141, y + 25
            draw.text((ox, oy), name, font=label)
            marked = set(scene['flags'][flag])
            for cell, window in enumerate(scene['windows']):
                row, column = divmod(cell, COLS)
                px, py = ox + column * 8, oy + 17 + row * 5
                draw.rectangle((px, py, px + 7, py + 4), fill=heat_color(value(window)),
                               outline='white' if cell in marked else None)
    sheet.save(output)


def image_token_estimate():
    def patches(width, height):
        return math.ceil(width / 32) * math.ceil(height / 32)

    crop = patches(*CROP)
    old = 32 * patches(*NATIVE) + 70 * crop
    new = patches(2480, 1432) + (8 + 4) * crop
    return {'method': '32x32 patches without model resizing, caps or service multipliers',
            'oldRound': old, 'newRoundMax': new, 'contactSheetOnly': patches(2480, 1432)}


def self_test():
    rng = np.random.default_rng(20261208)
    tile = rng.integers(0, 256, (32, 40), dtype=np.uint8)
    repeated = np.tile(tile, (9, 12))
    repeat, harmonic, lag = repeat_peak(repeated)
    assert min(repeat, harmonic) > .95 and lag[0] % 40 == 0 and lag[1] % 32 == 0
    noise = rng.integers(0, 256, repeated.shape, dtype=np.uint8)
    assert min(repeat_peak(noise)[:2]) < .30
    assert luma_statistics(np.full_like(noise, 80)) == (0., 0.)
    assert luma_statistics(noise)[1] > 4.99
    before = np.zeros((8, 8, 3), dtype=np.uint8)
    after = before.copy()
    after[:, :4, :] = 32
    assert rgb_change(before, before) == (0., 0.)
    assert rgb_change(before, after) == (16., .5)
    print('Material QA self-test passed: flat, random, periodic, identical and changed windows')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', nargs='?', type=Path)
    parser.add_argument('candidate', nargs='?', type=Path)
    parser.add_argument('output', nargs='?', type=Path)
    parser.add_argument('--self-test', action='store_true')
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    if None in (args.baseline, args.candidate, args.output):
        parser.error('Provide baseline, candidate and output directories, or use --self-test')
    baseline, a_meta = ordered_captures(args.baseline)
    candidate, b_meta = ordered_captures(args.candidate)
    if baseline.keys() != candidate.keys():
        parser.error('Camera IDs differ between baseline and candidate')
    mismatched = [name for name in candidate if name in a_meta and name in b_meta
                  and (a_meta[name].get('shot') != b_meta[name].get('shot')
                       or a_meta[name].get('freezeMotion') != b_meta[name].get('freezeMotion')
                       or a_meta[name].get('compact', False) != b_meta[name].get('compact', False))]
    if mismatched:
        parser.error(f'A/B camera, motion or compact settings differ: {", ".join(mismatched)}')
    results = {}
    for name, path in candidate.items():
        results[name] = analyze(path, baseline[name])
        print(f'{name}: mean RGB change {results[name]["meanRgbDelta"]:.3f}', flush=True)
    suspicious = [name for name, scene in results.items() if any(scene['flags'].values())]
    args.output.mkdir(parents=True, exist_ok=True)
    data = {'nativeSize': NATIVE, 'grid': [COLS, ROWS], 'windowSize': WINDOW,
            'thresholds': {**LIMITS, 'changedPixelRgbDelta': CHANGE_PIXEL},
            'baseline': str(args.baseline), 'candidate': str(args.candidate),
            'cameraMetadataChecked': bool(a_meta and b_meta),
            'suspiciousViewCount': len(suspicious), 'suspiciousViews': suspicious,
            'imageTokenEstimate': image_token_estimate(), 'views': results}
    (args.output / 'material-stats.json').write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8')
    write_summary(results, args.output / 'material-summary.png')
    print(f'Flagged cameras: {len(suspicious)} / {len(results)}')


if __name__ == '__main__':
    main()
