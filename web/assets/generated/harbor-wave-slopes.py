"""Bake directional wave heights, slopes and the three raw second moments to FP16."""

import json
from pathlib import Path

import numpy as np


SIZE = 128
SEED = 20261209
CASCADE = [
    # Domain (m), loop (s), frames, peak wavelength (m), RMS slope.
    (10.3, 4.8, 40, 0.57, 0.142),
    (2.57, 3.1, 48, 0.12, 0.086),
]
ROTATIONS = [
    [[0.91, 0.414608], [-0.414608, 0.91]],
    [[0.995004, -0.099833], [0.099833, 0.995004]],
]


def bake(domain, duration, frames, peak_wavelength, rms, rng, directional_strength=1.0):
    axis = 2 * np.pi * np.fft.fftfreq(SIZE, d=domain / SIZE)
    kx, kz = np.meshgrid(axis, axis, indexing='xy')
    k = np.hypot(kx, kz)
    safe_k = np.maximum(k, 1e-5)
    along = kx / safe_k
    directionality = 0.19 + 0.81 * np.maximum(along, 0) ** 2.6
    if directional_strength < 1.0:
        directionality = 1.0 + directional_strength * (directionality - 1.0)
    peak = 2 * np.pi / peak_wavelength
    envelope = np.exp(-0.5 * (np.log(safe_k / peak) / 0.52) ** 2)
    # Taper the spatial and temporal Nyquist bands before sampling the volume.
    spatial = np.clip((0.92 - k / (np.pi * SIZE / domain)) / 0.22, 0, 1)
    omega = np.sqrt(9.81 * k + 0.000074 * k ** 3)
    harmonic = np.rint(omega * duration / (2 * np.pi))
    temporal = np.clip((0.42 - harmonic / frames) / 0.12, 0, 1)
    power = directionality * envelope * (spatial * temporal) ** 2 / safe_k ** 4
    power[0, 0] = 0
    initial = (rng.standard_normal(k.shape) + 1j * rng.standard_normal(k.shape)) * np.sqrt(power)
    slopes = []
    heights = []
    for t in range(frames):
        field = initial * np.exp(-2j * np.pi * harmonic * t / frames)
        heights.append(np.fft.ifft2(field).real)
        sx = np.fft.ifft2(1j * kx * field).real
        sz = np.fft.ifft2(1j * kz * field).real
        slopes.append(np.stack((sx, sz), axis=-1))
    slopes = np.asarray(slopes)
    scale = rms / np.sqrt(np.mean(np.sum(slopes ** 2, axis=-1)))
    slopes *= scale
    moments = np.concatenate((slopes, slopes ** 2), axis=-1)
    cross = slopes[..., 0] * slopes[..., 1]
    return moments.astype('<f2'), cross.astype('<f2'), (np.asarray(heights) * scale).astype('<f2')


if __name__ == '__main__':
    generator = np.random.default_rng(SEED)
    layers = [bake(*spec, generator) for spec in CASCADE]
    output = Path(__file__).with_name('harbor-wave-slopes.rgba16f')
    with output.open('wb') as asset:
        for moments, _, _ in layers:
            asset.write(moments.tobytes())
        for _, cross, _ in layers:
            asset.write(cross.tobytes())
    print(f'{output.name}: {output.stat().st_size:,} bytes')
    height_output = output.with_name('harbor-wave-heights.r16f')
    with height_output.open('wb') as asset:
        for _, _, height in layers:
            asset.write(height.tobytes())
    print(f'{height_output.name}: {height_output.stat().st_size:,} bytes')

    covariance = np.zeros((2, 2))
    for (moments, cross, _), rotation in zip(layers, ROTATIONS):
        sx, sz, xx, zz = moments.astype(np.float64).mean(axis=(0, 1, 2))
        xz = cross.mean(dtype=np.float64)
        local = np.array([[xx, xz], [xz, zz]]) - np.outer([sx, sz], [sx, sz])
        rotation = np.asarray(rotation)
        covariance += rotation @ local @ rotation.T
    moments = [covariance[0, 0], covariance[0, 1], covariance[1, 1]]
    metadata = {'covariance': [round(float(value), 9) for value in moments]}
    output.with_name('harbor-wave-covariance.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
