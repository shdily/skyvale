"""Bake the short capillary band using the same dispersion as the harbor swell."""

import json
import math
from pathlib import Path
import runpy

import numpy as np


if __name__ == '__main__':
    source = Path(__file__).parent
    bake = runpy.run_path(str(source / 'harbor-wave-slopes.py'))['bake']
    domain, duration, frames = 0.67, 1.17, 40
    wavelength = 0.036
    rms_slope = math.hypot(0.028, 0.046)
    angle = 1.04
    cosine, sine = math.cos(angle), math.sin(angle)
    to_world = np.array([[cosine, -sine], [sine, cosine]])

    slopes, cross, height = bake(domain, duration, frames, wavelength, rms_slope,
                                np.random.default_rng(20261210), directional_strength=0.42)
    asset_path = source / 'harbor-capillary-tail.rgba16f'
    with asset_path.open('wb') as asset:
        for volume in (slopes, cross, height):
            asset.write(volume.tobytes())

    sx, sz, xx, zz = slopes.mean(axis=(0, 1, 2), dtype=np.float64)
    xz = cross.mean(dtype=np.float64)
    local = np.array([[xx, xz], [xz, zz]]) - np.outer([sx, sz], [sx, sz])
    covariance = to_world @ local @ to_world.T
    metadata = {
        'domain': domain, 'duration': duration, 'frames': frames,
        'peakWavelength': wavelength,
        'rotation': [round(x, 9) for x in to_world.flatten(order='F')],
        'covariance': [round(float(x), 9) for x in (covariance[0, 0], covariance[0, 1], covariance[1, 1])],
    }
    (source / 'harbor-capillary-tail.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
