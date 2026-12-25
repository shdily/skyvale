"""Bake finite curved capillary wave packets and their analytic surface slopes."""

import hashlib
import json
import argparse
from pathlib import Path

import numpy as np
from PIL import Image


SIZE = 4096
SIDE_METERS = 8.192
TEXEL_METERS = SIDE_METERS / SIZE
PACKETS = 3400
SEED = 2026120940
TARGET_SLOPE_RMS = 0.08
HEIGHT_RANGE = 0.004
SLOPE_RANGE = 0.26
ROUGHNESS_MIN = 0.003
ROUGHNESS_MAX = 0.015


def add_packet(fields, rng, crest_faces):
    wavelength_range = (0.048, 0.158) if crest_faces else (0.018, 0.075)
    wavelength = np.exp(rng.uniform(*np.log(wavelength_range)))
    length = wavelength * rng.uniform(2.4, 5.8)
    width = wavelength * rng.uniform(0.8, 2.7)
    # A wind sea and an oblique crossing ripple give distinct crest directions.
    angle = rng.normal(0.54, 0.63) if rng.random() < 0.72 else rng.normal(2.14, 0.57)
    dir_x, dir_z = np.cos(angle), np.sin(angle)
    center_x, center_z = rng.uniform(0, SIDE_METERS, 2)
    bound_x = np.hypot(length * dir_x, width * dir_z)
    bound_z = np.hypot(length * dir_z, width * dir_x)
    columns = np.arange(int((center_x - bound_x) / TEXEL_METERS) - 1,
                        int((center_x + bound_x) / TEXEL_METERS) + 1)
    rows = np.arange(int((center_z - bound_z) / TEXEL_METERS) - 1,
                     int((center_z + bound_z) / TEXEL_METERS) + 1)
    x = (columns[None, :] + 0.5) * TEXEL_METERS - center_x
    z = (rows[:, None] + 0.5) * TEXEL_METERS - center_z
    along = x * dir_x + z * dir_z
    across = z * dir_x - x * dir_z
    u, v = along / length, across / width
    support = np.maximum(0, 1 - u * u - v * v)
    envelope = support ** 3

    k = 2 * np.pi / wavelength
    curvature = rng.uniform(-3.6, 3.6)
    chirp = rng.uniform(-2.0, 2.0)
    phase = k * along + curvature * v * v + chirp * u * u + rng.uniform(0, 2 * np.pi)
    phase_s = k + 2 * chirp * u / length
    phase_t = 2 * curvature * v / width
    sharpen = rng.uniform(0.06, 0.19)
    if crest_faces:
        # Flatten the descending face around pi/2 while steepening the rising
        # face. A flat derivative over a finite interval admits neighboring
        # camera rays to the same specular patch.
        third = (0.5 + 4 * sharpen) / 13.5
        carrier = np.cos(phase) + sharpen * np.sin(2 * phase) + third * np.cos(3 * phase)
        carrier_derivative = -np.sin(phase) + 2 * sharpen * np.cos(2 * phase) - 3 * third * np.sin(3 * phase)
    else:
        carrier = np.cos(phase) + sharpen * np.cos(2 * phase)
        carrier_derivative = -np.sin(phase) - 2 * sharpen * np.sin(2 * phase)
    amplitude = wavelength * rng.uniform(0.006, 0.015)
    height = amplitude * envelope * carrier
    slope_s = amplitude * (envelope * carrier_derivative * phase_s
                           - 6 * u / length * support ** 2 * carrier)
    slope_t = amplitude * (envelope * carrier_derivative * phase_t
                           - 6 * v / width * support ** 2 * carrier)

    # A portion of each packet's short-wave slope power continues below the
    # sampled geometry. Its local variance follows the packet envelope.
    short_wave_fraction = 0.085 * (0.036 / wavelength) ** 0.45
    residual_variance = (short_wave_fraction * amplitude * k * envelope) ** 2 * 0.5
    patch = np.ix_(rows % SIZE, columns % SIZE)
    fields[0][patch] += height
    fields[1][patch] += dir_x * slope_s - dir_z * slope_t
    fields[2][patch] += dir_z * slope_s + dir_x * slope_t
    fields[3][patch] += residual_variance


def rms(values):
    return float(np.sqrt(np.mean(np.square(values), dtype=np.float64)))


def file_sha256(path):
    with path.open('rb') as asset:
        return hashlib.file_digest(asset, 'sha256').hexdigest()


def slope_error(height, slope, axis):
    finite_difference = (np.roll(height, -1, axis) - np.roll(height, 1, axis)) / (2 * TEXEL_METERS)
    return rms(finite_difference - slope)


def seam_ratio(height, axis):
    seam = np.take(height, 0, axis) - np.take(height, -1, axis)
    interior = np.diff(height, axis=axis)
    return rms(seam) / rms(interior)


def bake(output, crest_faces=False):
    rng = np.random.default_rng(SEED)
    fields = [np.zeros((SIZE, SIZE), dtype=np.float32) for _ in range(4)]
    packet_count = 820 if crest_faces else PACKETS
    height_range = 0.012 if crest_faces else HEIGHT_RANGE
    slope_range = 0.39 if crest_faces else SLOPE_RANGE
    stem = 'harbor-crest-faces' if crest_faces else 'harbor-wave-packets'
    for _ in range(packet_count):
        add_packet(fields, rng, crest_faces)
    height, slope_x, slope_z, residual = fields
    height -= np.mean(height, dtype=np.float64)
    scale = TARGET_SLOPE_RMS / np.hypot(rms(slope_x), rms(slope_z))
    for field in (height, slope_x, slope_z):
        field *= scale
    roughness = np.sqrt(ROUGHNESS_MIN ** 2 + residual * scale ** 2)

    height_u16 = np.rint((np.clip(height / height_range, -1, 1) * 0.5 + 0.5) * 65535).astype(np.uint16)
    height_rgb = np.zeros((SIZE, SIZE, 3), dtype=np.uint8)
    height_rgb[:, :, 0] = height_u16 >> 8
    height_rgb[:, :, 1] = height_u16 & 255
    slope_rgb = np.empty_like(height_rgb)
    for channel, slope in enumerate((slope_x, slope_z)):
        slope_rgb[:, :, channel] = np.rint(128 + 127 * np.clip(slope / slope_range, -1, 1))
    slope_rgb[:, :, 2] = np.rint(255 * np.clip(
        (roughness - ROUGHNESS_MIN) / (ROUGHNESS_MAX - ROUGHNESS_MIN), 0, 1))

    height_path = output / f'{stem}-height-4k.png'
    surface_path = output / f'{stem}-normal-roughness-4k.png'
    for path, rgb in ((height_path, height_rgb), (surface_path, slope_rgb)):
        Image.fromarray(rgb).save(path, compress_level=4)

    decoded_height = (height_u16.astype(np.float32) * (2 / 65535) - 1) * height_range
    metadata = {
        'size': SIZE,
        'sideMeters': SIDE_METERS,
        'texelMeters': TEXEL_METERS,
        'heightRangeMeters': height_range,
        'slopeRange': slope_range,
        'roughnessMin': ROUGHNESS_MIN,
        'roughnessMax': ROUGHNESS_MAX,
        'heightRmsMeters': rms(height),
        'slopeRmsXZ': [rms(slope_x), rms(slope_z)],
        'roughnessP05P50P95': np.quantile(roughness[::4, ::4], [0.05, 0.5, 0.95]).tolist(),
        'heightClipped': int(np.count_nonzero(np.abs(height) > height_range)),
        'slopeClippedXZ': [int(np.count_nonzero(np.abs(slope) > slope_range)) for slope in (slope_x, slope_z)],
        'roughnessClipped': int(np.count_nonzero(roughness > ROUGHNESS_MAX)),
        'slopeFiniteDifferenceRmsErrorXZ': [
            slope_error(decoded_height, slope_x, 1), slope_error(decoded_height, slope_z, 0)],
        'heightSeamToInteriorStepRmsXZ': [seam_ratio(decoded_height, 1), seam_ratio(decoded_height, 0)],
        'heightAutocorrelationAtHalfMeterXZ': [
            float(np.mean(height * np.roll(height, 250, axis), dtype=np.float64) / rms(height) ** 2)
            for axis in (1, 0)],
        'seed': SEED,
        'packets': packet_count,
        'sha256': {path.name: file_sha256(path) for path in (height_path, surface_path)},
    }
    (output / f'{stem}.json').write_text(
        json.dumps(metadata, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--crest-faces', action='store_true', help='Bake asymmetric wave faces.')
    bake(Path(__file__).parent, crest_faces=parser.parse_args().crest_faces)
