"""Write the shared resident cloth and leather atlas using Blender Python."""

from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector, noise


SIZE = 128
ROOT = Path(__file__).resolve().parents[2]


def tile_noise(u, v, scale, seed):
    """Blend four shifted noise fields to keep the UV seams quiet."""
    def at(x, y):
        return noise.noise(Vector((x * scale, y * scale, seed)), noise_basis='PERLIN_ORIGINAL')

    return (at(u, v) * (1.0 - u) + at(u - 1.0, v) * u) * (1.0 - v) + (
        at(u, v - 1.0) * (1.0 - u) + at(u - 1.0, v - 1.0) * u
    ) * v


def wool(u, v):
    folds = 0.048 * cos(tau * (4 * u + 0.13 * sin(tau * v)))
    weave = 0.036 * cos(tau * (24 * u + 24 * v)) + 0.025 * cos(tau * (24 * u - 24 * v + 0.25))
    slubs = tile_noise(u, v, 12, 13) * 0.14
    return 0.89 + folds + weave + slubs


def leather(u, v):
    pores = abs(tile_noise(u, v, 39, 31)) ** 1.4
    creasing = 0.064 * tile_noise(u, v, 9, 19) + 0.031 * sin(tau * (3 * v + 0.12 * cos(2 * pi * u)))
    return 0.92 - pores * 0.15 + creasing


def main():
    image = bpy.data.images.new('Residents · woven wool and leather', width=2 * SIZE, height=SIZE, alpha=False)
    image.colorspace_settings.name = 'sRGB'
    pixels = []
    for y in range(SIZE):
        v = (y + 0.5) / SIZE
        for finish in (wool, leather):
            for x in range(SIZE):
                # An eight-pixel repeat margin prevents bleed between fabrics in mipmaps.
                u = ((x - 8 + 0.5) / (SIZE - 16)) % 1.0
                tone = min(1.0, max(0.0, finish(u, v)))
                pixels.extend((tone, tone, tone, 1.0))

    output = ROOT / 'public' / 'models' / 'resident-finishes.png'
    image.pixels.foreach_set(pixels)
    image.filepath_raw = str(output)
    image.file_format = 'PNG'
    image.save()
    print(f'{output.name}: {2 * SIZE} × {SIZE}, {output.stat().st_size} bytes')


if __name__ == '__main__':
    main()
