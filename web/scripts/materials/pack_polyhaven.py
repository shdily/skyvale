"""Download CC0 Poly Haven maps and pack the runtime PBR textures."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
import math
from pathlib import Path
import random
from urllib.request import Request, urlopen

import numpy as np
from PIL import Image, ImageDraw, ImageOps


PLANTS = {
    'pine_bough': ('pine_tree_01', 'twig_'),
    'broadleaf': ('tree_small_02', 'leaves_'),
    'blossom': ('jacaranda_tree', 'leaves_'),
    'fern': ('fern_02', ''),
    'pine_bark': ('pine_tree_01', 'bark_'),
}
SURFACES = ('grass_ground', 'sand_03', 'snow_03', 'rock_face')


def fetch(url):
    request = Request(url, headers={'User-Agent': 'ModelTrainLab/0.1 (CC0 texture packaging)'})
    with urlopen(request, timeout=60) as response:
        return response.read()


def card_coverage(name, size):
    """Match the project's branch cards to source atlases with opaque UV islands."""
    width, height = size
    mask = Image.new('L', size)
    draw = ImageDraw.Draw(mask)
    randomizer = random.Random(12)
    stalk = [(width * (.5 + .034 * math.sin(i * .28)), height * (.97 - i * .048)) for i in range(20)]
    draw.line(stalk, fill=255, width=max(1, width // 112))
    for i, (x, y) in enumerate(stalk[2:-1], 2):
        t = i / (len(stalk) - 1)
        span = (math.sin(t * math.pi) ** .73) * width * .41
        for side in (-1, 1):
            tip = (x + side * span * randomizer.uniform(.74, 1), y - span * randomizer.uniform(.20, .47))
            draw.line([(x, y), tip], fill=240, width=max(1, width // 225))
            count = 37 if name == 'pine_bough' else 11
            for j in range(1, count):
                u = j / count
                px = x + (tip[0] - x) * u
                py = y + (tip[1] - y) * u
                lift = math.sin(math.pi * u) ** .52 * height
                for offset in (-1, 1):
                    if name == 'pine_bough':
                        reach = lift * randomizer.uniform(.026, .071)
                        draw.line([(px, py), (px + side * reach * .55, py + offset * reach)],
                                  fill=randomizer.randint(194, 255), width=randomizer.randint(max(1, width // 650), max(2, width // 250)))
                    else:
                        length = lift * randomizer.uniform(.024, .062)
                        tip_x, tip_y = px + side * length * .59, py + offset * length
                        draw.polygon([(px, py), (px - length * .20, py + offset * length * .58),
                                      (tip_x, tip_y), (px + length * .31, py + offset * length * .62)], fill=255)
    return mask


def package(name):
    plant = name in PLANTS
    asset, prefix = PLANTS.get(name, (name, ''))
    meta = json.loads(fetch(f'https://api.polyhaven.com/files/{asset}'))
    has_alpha = plant and name != 'pine_bark'
    source_size = '1k' if plant else '2k'
    keys = {'color': prefix + 'diff' if prefix else 'Diffuse', 'normal': prefix + 'nor_gl',
            'arm': prefix + 'arm'}
    if has_alpha:
        keys['alpha'] = prefix + 'alpha' if prefix else 'Alpha'
    height = prefix + 'disp' if prefix else 'Displacement'
    if height in meta:
        keys['height'] = height

    def read(key):
        formats = meta[key][source_size]
        entry = formats['png'] if key == height or key == keys.get('alpha') else formats['jpg']
        with Image.open(BytesIO(fetch(entry['url']))) as image:
            return image.copy()

    with ThreadPoolExecutor() as pool:
        maps = dict(zip(keys, pool.map(read, keys.values())))
    output = Path(__file__).resolve().parents[2] / 'assets' / 'pbr' / name
    output.mkdir(parents=True, exist_ok=True)
    if has_alpha:
        alpha = maps['alpha'].convert('L')
        # Crop shared atlas padding while preserving an empty silhouette border.
        bounds = alpha.point(lambda value: 255 if value > 100 else 0).getbbox()
        if bounds:
            left, top, right, bottom = bounds
            bounds = (max(left - 8, 0), max(top - 8, 0), min(right + 8, alpha.width), min(bottom + 8, alpha.height))
            maps = {key: image.crop(bounds) for key, image in maps.items()}
        alpha = maps['alpha'].convert('L')
        if name in ('pine_bough', 'broadleaf'):
            fitted = card_coverage(name, alpha.size)
            coverage = np.asarray(fitted, dtype=np.float32) * (.76 + .24 * np.asarray(alpha) / 255)
            alpha = Image.fromarray(coverage.astype(np.uint8))
        color = maps['color'].convert('RGB')
        # Use scanned luminance with in-game species and season tints.
        gray = ImageOps.grayscale(color)
        stretch = ImageOps.autocontrast(gray, mask=alpha, cutoff=3).point(lambda value: 105 + value * .55)
        color = Image.blend(color, Image.merge('RGB', (stretch, stretch, stretch)), .95 if name == 'blossom' else .82)
        color.putalpha(alpha)
        maps['color'] = color
    elif name == 'pine_bark':
        gray = ImageOps.autocontrast(ImageOps.grayscale(maps['color']), cutoff=2).point(lambda value: 108 + value * .54)
        maps['color'] = Image.merge('RGB', (gray, gray, gray))

    for size, label in ((1024 if plant else 2048, '1k' if plant else '2k'), (512, '512')):
        def resized(key):
            return maps[key].resize((size, size), Image.Resampling.LANCZOS)

        resized('color').save(output / f'color-{label}.webp', quality=90, exact=True)
        normal = resized('normal').convert('RGB')
        arm = resized('arm').convert('RGB')
        if plant:
            normal.save(output / f'normal-{label}.webp', lossless=True)
            arm.save(output / f'arm-{label}.webp', lossless=True)
        else:
            red, green, _ = normal.split()
            ao, roughness, _ = arm.split()
            Image.merge('RGBA', (red, green, roughness, ao)).save(output / f'relief-{label}.webp', lossless=True, exact=True)
    if 'height' in maps:
        pixels = np.asarray(maps['height'].convert('F').resize((256, 256), Image.Resampling.BILINEAR))
        low, high = np.percentile(pixels, (1, 99))
        height_u8 = np.clip((pixels - low) * 255 / max(1, high - low), 0, 255).astype(np.uint8)
        Image.fromarray(height_u8).save(output / 'displacement-256.webp', lossless=True)
    print(f'Packed {asset} → {name}', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets', nargs='+', choices=tuple(PLANTS) + SURFACES)
    args = parser.parse_args()
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(package, args.assets))
