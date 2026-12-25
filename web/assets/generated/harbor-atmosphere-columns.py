"""Bake spherical optical columns for the harbor atmosphere, in kilometers."""

import base64
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.special import roots_legendre

RADIUS = 6371.0
TOP = 80.0
MAX_OBSERVER = 48.0
WIDTH, HEIGHT = 256, 64
SCALES = np.array([7.9, 1.18, 0.29])
EXTINCTION = np.array([[0.0061, 0.0135, 0.0316], [0.066, 0.079, 0.097], [0.092, 0.121, 0.151]])


def horizon(height):
    return -np.sqrt(height * (2 * RADIUS + height)) / (RADIUS + height)


def column(height, cosine, samples):
    nodes, weights = roots_legendre(samples)
    radius = RADIUS + height[:, None]
    radial_speed = radius * cosine[:, None]
    shell = (TOP - height[:, None]) * (2 * RADIUS + TOP + height[:, None])
    length = np.sqrt(radial_speed**2 + shell) - radial_speed
    # Square the quadrature coordinate to resolve the shallow marine layer.
    fraction = (nodes + 1) * 0.5
    travel = length * fraction**2
    radial_delta = travel * (2 * radial_speed + travel)
    altitude = height[:, None] + radial_delta / (np.sqrt(radius**2 + radial_delta) + radius)
    density = np.exp(-np.maximum(altitude[..., None], 0) / SCALES)
    return ((length * fraction * weights)[..., None] * density).sum(axis=1)


def bilinear(table, x, y):
    px, py = x * (WIDTH - 1), y * (HEIGHT - 1)
    ix, iy = np.minimum(px.astype(int), WIDTH - 2), np.minimum(py.astype(int), HEIGHT - 2)
    dx, dy = (px - ix)[:, None], (py - iy)[:, None]
    bottom = table[iy, ix] * (1 - dx) + table[iy, ix + 1] * dx
    top = table[iy + 1, ix] * (1 - dx) + table[iy + 1, ix + 1] * dx
    return bottom * (1 - dy) + top * dy


def main():
    uv = np.meshgrid(np.linspace(0, 1, WIDTH), np.linspace(0, 1, HEIGHT))
    height = MAX_OBSERVER * uv[1].ravel() ** 2
    low = horizon(height)
    cosine = low + (1 - low) * uv[0].ravel() ** 2
    values = column(height, cosine, 192).reshape(HEIGHT, WIDTH, 3)
    pixels = np.ones((HEIGHT, WIDTH, 4), dtype='<f2')
    pixels[..., :3] = values
    data = pixels.tobytes()

    rng = np.random.default_rng(61)
    queries = 8192
    x, y = rng.random((2, queries))
    query_height = MAX_OBSERVER * y**2
    low = horizon(query_height)
    query_cosine = low + (1 - low) * x**2
    oracle = column(query_height, query_cosine, 384)
    baked = bilinear(pixels[..., :3].astype(float), x, y)
    previous = np.exp(-query_height[:, None] / SCALES) * SCALES / np.maximum(
        0.004, query_cosine[:, None] + 0.8 * np.sqrt(SCALES / RADIUS),
    )
    truth = np.exp(-oracle @ EXTINCTION)
    error = np.abs(np.exp(-baked @ EXTINCTION) - truth)
    old_error = np.abs(np.exp(-previous @ EXTINCTION) - truth)
    result = {
        'width': WIDTH, 'height': HEIGHT, 'observerHeightKm': MAX_OBSERVER,
        'radiusKm': RADIUS, 'atmosphereTopKm': TOP,
        'scaleKm': SCALES.tolist(), 'extinctionPerKm': EXTINCTION.tolist(),
        'sha256': hashlib.sha256(data).hexdigest(),
        'rgbaHalf': base64.b64encode(data).decode('ascii'),
    }
    Path(__file__).with_suffix('.json').write_text(json.dumps(result, separators=(',', ':')) + '\n', encoding='utf-8')
    print(json.dumps({
        'matrixSize': [WIDTH, HEIGHT], 'queries': queries, 'sha256': result['sha256'],
        'bytes': len(data), 'maxTransmissionError': error.max(),
        'meanTransmissionError': error.mean(), 'p95TransmissionError': np.quantile(error, 0.95),
        'oldMeanTransmissionError': old_error.mean(), 'oldMaxTransmissionError': old_error.max(),
    }, indent=2))


if __name__ == '__main__':
    main()
