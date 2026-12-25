"""Bake the lodge boards' stylized albedo and tangent normals using NumPy and Pillow."""

from pathlib import Path

import numpy as np
from PIL import Image


TILE = 256
PALETTE = np.array([
    [156, 111, 72], [161, 116, 76], [139, 93, 61], [167, 126, 85],
    [128, 91, 65], [145, 107, 77], [162, 123, 82], [140, 90, 56],
])


def noise(kind, scale_x, scale_y):
    values = kind.uniform(-1, 1, (scale_y, scale_x)).astype(np.float32)
    image = Image.fromarray(values)
    return np.asarray(image.resize((TILE, TILE), Image.Resampling.BICUBIC))


def board(index):
    random = np.random.default_rng(4603 + index * 1471)
    v, u = np.mgrid[:TILE, :TILE].astype(np.float32) / (TILE - 1)
    warp = noise(random, 8, 5) * 0.019 + noise(random, 4, 2) * 0.031
    sweep = np.sin(v * (3.7 + index % 3) + index * 1.31) * random.uniform(0.017, 0.096)
    drift = v * random.uniform(-0.19, 0.19)
    # Tangential boards show a cathedral arc; the quarter-sawn boards retain narrow, straighter fibers.
    if index in (0, 3, 5, 6):
        pith = random.choice((-1, 1)) * random.uniform(0.32, 0.58) + 0.50
        grain = np.sqrt((u - pith) ** 2 + ((v + 0.44) * 0.28) ** 2) + warp + sweep * 0.55 + drift
    else:
        grain = u + warp * 0.68 + sweep * 0.65 + drift
    knot = np.zeros_like(u)
    fissure = np.zeros_like(u)
    for number in range(1 + index % 3):
        x, y = random.uniform(0.14, 0.86, 2)
        dx, dy = u - x, v - y
        rx, ry = random.uniform(0.047, 0.112), random.uniform(0.050, 0.135)
        reach = np.sqrt((dx / rx) ** 2 + (dy / ry) ** 2)
        grain += dx * np.exp(-reach * 0.56) * (2.32 + number * 0.39)
        rings = (0.5 + 0.5 * np.cos(reach * 6.7 + noise(random, 8, 6) * 0.4)) ** 4
        knot += (rings * 0.60 + np.exp(-reach * 1.2)) * np.exp(-reach * 0.71)
        if index % 3 != 0:
            end = random.uniform(0.17, 0.36)
            profile = np.clip((dy + 0.03) / 0.05, 0, 1) * np.clip((end - dy) / 0.095, 0, 1)
            twist = dy * 0.060 + np.sin(dy * 49) * 0.005 + warp * 0.25
            fissure += np.exp(-((dx - twist) / (0.0038 + 0.008 * profile)) ** 2) * profile

    variations = noise(random, 10, 5) * 0.18 + noise(random, 49, 7) * 0.17
    ridges = 0.5 + 0.5 * np.cos((grain * (14 + index % 5 * 2) + variations) * np.pi * 2)
    latewood = np.clip((ridges - 0.40) / 0.60, 0, 1) ** 2.3
    fibers = noise(random, 112, 12) * 0.49 + noise(random, 194, 27) * 0.19
    split = np.clip(noise(random, 66, 9) - 0.58 + noise(random, 15, 3) * 0.17, 0, 1) ** 1.4
    bleached = np.clip(noise(random, 7, 5) + noise(random, 13, 7) * 0.32, -1, 1)
    saw = np.maximum(0, np.sin((v * 109 + u * 0.53) * np.pi * 2 + noise(random, 6, 16) * 0.62)) ** 5
    stain = np.clip((noise(random, 11, 3) + bleached * 0.4) - 0.18, 0, 1) ** 1.9
    lift = np.clip(noise(random, 17, 4) * 1.46 - 0.16, 0, 1) * latewood
    grain_shadow = latewood * (10.0 + 15.8 * (0.5 + noise(random, 9, 6) * 0.5))
    shade = (18.0 * bleached + 5.4 * ridges - grain_shadow + fibers * 13.2 - knot * 46.0
             - split * 33.0 - saw * 3.8 - fissure * 49.0 + lift * 14.0 - stain * 21.0)
    albedo = PALETTE[index] + shade[..., None] * np.array([1.00, 0.86, 0.65])

    relief = ridges * 0.17 - latewood * 0.47 + lift * 0.12 + fibers * 0.24 - knot * 0.56 - split * 0.44 - fissure * 0.72
    dy, dx = np.gradient(relief)
    direction = np.stack((-dx * 0.85, dy * 0.85, np.ones_like(dx)), axis=2)
    direction /= np.linalg.norm(direction, axis=2, keepdims=True)
    normals = (direction * 0.5 + 0.5) * 255
    return [np.uint8(np.clip(image, 0, 255)) for image in [albedo, normals]]


def main():
    output = Path(__file__).resolve().parents[2] / 'public/media/camp-surfaces'
    atlas = [np.empty((2 * TILE, 4 * TILE, 3), dtype=np.uint8) for _ in range(2)]
    for index in range(8):
        row, column = divmod(index, 4)
        for image, tile in zip(atlas, board(index)):
            image[row * TILE:(row + 1) * TILE, column * TILE:(column + 1) * TILE] = tile
    for name, image in zip(('color', 'normal'), atlas):
        packed = Image.fromarray(image)
        if name == 'normal':
            gradients = np.array(packed.resize((512, 256), Image.Resampling.LANCZOS))
            gradients[..., :2] &= 254
            gradients[..., 2] = 255
            packed = Image.fromarray(gradients)
        packed.save(output / f'weathered-timber-{name}.webp', format='WEBP', lossless=(name == 'normal'),
                    quality=86, method=6)


if __name__ == '__main__':
    main()
