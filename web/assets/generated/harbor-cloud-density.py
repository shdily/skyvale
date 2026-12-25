"""Bake repeatable linear RGBA8 cloud density detail for a 64³ WebGL volume."""

from pathlib import Path

import numpy as np


SIZE = 64
RNG = np.random.default_rng(110237)
z, y, x = np.meshgrid(*[(np.arange(SIZE, dtype=np.float32) + 0.5) / SIZE] * 3,
                      indexing="ij")
POINTS = np.stack((x, y, z), axis=-1)
NEIGHBORS = tuple(np.ndindex(2, 2, 2))


def gradient_noise(frequency, field=POINTS):
    lattice = RNG.normal(size=(frequency, frequency, frequency, 3)).astype(np.float32)
    lattice /= np.linalg.norm(lattice, axis=-1, keepdims=True)
    grid = field * frequency
    cell = np.floor(grid).astype(np.int32)
    local = grid - cell
    fade = local**3 * (local * (6 * local - 15) + 10)
    result = np.zeros(field.shape[:-1], dtype=np.float32)
    for corner in NEIGHBORS:
        sample = (cell + corner) % frequency
        gradient = lattice[sample[..., 2], sample[..., 1], sample[..., 0]]
        weight = np.prod(np.where(corner, fade, 1 - fade), axis=-1)
        result += np.sum(gradient * (local - corner), axis=-1) * weight
    return result


def cellular_lobes(frequency, field):
    sites = RNG.uniform(0.15, 0.85, (frequency, frequency, frequency, 3))
    grid = field * frequency
    cell = np.floor(grid).astype(np.int32)
    local = grid - cell
    nearest = np.full(grid.shape[:-1], np.inf, dtype=np.float32)
    for corner in np.ndindex(3, 3, 3):
        offset = np.array(corner) - 1
        sample = (cell + offset) % frequency
        site = sites[sample[..., 2], sample[..., 1], sample[..., 0]] + offset
        nearest = np.minimum(nearest, np.sum((site - local)**2, axis=-1))
    return np.clip(1 - np.sqrt(nearest) / 1.11, 0, 1)


warp = np.stack([gradient_noise(4) for _ in range(3)], axis=-1)
flow = POINTS + warp * np.array([0.11, 0.07, 0.11], dtype=np.float32)
roll = 0.65 * cellular_lobes(5, flow) + 0.35 * cellular_lobes(10, flow)
entrainment = 0.55 * cellular_lobes(8, flow) + 0.45 * (0.5 + gradient_noise(12, flow))
filaments = 0.5 + 1.11 * gradient_noise(14, flow) + 0.44 * gradient_noise(23, flow)
core = 0.5 + 0.92 * gradient_noise(3, flow) + 0.35 * gradient_noise(7, flow)
rgba = np.stack((roll, entrainment, filaments, core), axis=-1)
volume = np.rint(np.clip(rgba, 0, 1) * 255).astype(np.uint8)
assert volume.shape == (SIZE, SIZE, SIZE, 4)
assert np.min(volume.std(axis=(0, 1, 2))) > 19
volume.tofile(Path(__file__).with_name("harbor-cloud-density.rgba"))
