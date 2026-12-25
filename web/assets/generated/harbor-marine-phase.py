"""Bake a finite-sun Mie phase function for hydrated sea-salt particles."""

import json
from pathlib import Path

import numpy as np
from scipy.integrate import trapezoid
from scipy.special import spherical_jn, spherical_yn


def scattering(radius, wavelength, index, cosine):
    size = 2 * np.pi * radius / wavelength
    orders = np.arange(1, int(np.ceil(size + 4 * np.cbrt(size) + 2)) + 1)
    inner = size * index
    psi = size * spherical_jn(orders, size)
    psi_d = spherical_jn(orders, size) + size * spherical_jn(orders, size, derivative=True)
    inner_psi = inner * spherical_jn(orders, inner)
    inner_d = spherical_jn(orders, inner) + inner * spherical_jn(orders, inner, derivative=True)
    xi = psi + 1j * size * spherical_yn(orders, size)
    xi_d = psi_d + 1j * (spherical_yn(orders, size) + size * spherical_yn(orders, size, derivative=True))
    a = (index * inner_psi * psi_d - psi * inner_d) / (index * inner_psi * xi_d - xi * inner_d)
    b = (inner_psi * psi_d - index * psi * inner_d) / (inner_psi * xi_d - index * xi * inner_d)
    perpendicular = np.zeros_like(cosine, dtype=np.complex128)
    parallel = np.zeros_like(perpendicular)
    previous = np.zeros_like(cosine)
    current = np.ones_like(cosine)
    for n, an, bn in zip(orders, a, b):
        tangent = n * cosine * current - (n + 1) * previous
        scale = (2 * n + 1) / (n * (n + 1))
        perpendicular += scale * (an * current + bn * tangent)
        parallel += scale * (an * tangent + bn * current)
        previous, current = current, (2 * n + 1) / n * cosine * current - (n + 1) / n * previous
    intensity = (np.abs(perpendicular) ** 2 + np.abs(parallel) ** 2) / 2
    integral = np.sum((2 * orders + 1) * (np.abs(a) ** 2 + np.abs(b) ** 2)) / 2
    return intensity, integral


def solar_average(angular, phase):
    radius = 1919 * np.pi / (2 * 180 * 3600)
    nodes, weights = np.polynomial.legendre.leggauss(5)
    disk_radius = radius * np.sqrt((nodes + 1) / 2)
    weights *= (1 - 0.56 + 0.56 * np.sqrt((1 - nodes) / 2)) / 2
    weights /= weights.sum()
    mu = 1 - 2 * angular ** 2
    sine = np.sqrt(np.maximum(0.0, 1 - mu ** 2))
    smoothed = np.zeros_like(phase)
    angles = np.linspace(0, 2 * np.pi, 12, endpoint=False)
    for offset, weight in zip(disk_radius, weights):
        for angle in angles:
            cosine = mu * np.cos(offset) + sine * np.sin(offset) * np.cos(angle)
            coordinate = np.sqrt(np.maximum(0.0, 0.5 * (1 - cosine)))
            smoothed += weight * np.interp(coordinate, angular, phase) / len(angles)
    return smoothed


if __name__ == '__main__':
    # Humid marine accumulation and coarse modes at 80% RH from the OPAC model.
    modes = [(0.336, 1.32), (2.82, 0.00021)]
    node, weight = np.polynomial.hermite.hermgauss(48)
    angle = np.linspace(0, 1, 4097)
    cosine = 1 - 2 * angle ** 2
    channels = []
    validation = []
    for wavelength in (0.61, 0.55, 0.46):
        phase = np.zeros_like(cosine)
        coefficient_energy = 0.0
        for median, number in modes:
            radii = median * np.exp(np.sqrt(2) * np.log(2.03) * node)
            for radius, fraction in zip(radii, weight):
                if not 0.04 <= radius <= 20.0:
                    continue
                intensity, energy = scattering(radius, wavelength, 1.373, cosine)
                phase += number * fraction * intensity
                coefficient_energy += number * fraction * energy
        angle_energy = trapezoid(2 * angle * phase, angle)
        validation.append(abs(angle_energy - coefficient_energy) / coefficient_energy)
        averaged = solar_average(angle, phase / coefficient_energy)
        values = np.interp(np.linspace(0, 1, 1024), angle, averaged)
        coordinate = np.linspace(0, 1, len(values))
        channels.append(values / trapezoid(2 * coordinate * values, coordinate))
    assert max(validation) < 0.001, validation
    texture = np.round(np.stack(channels, axis=1), 7)
    output = Path(__file__).with_name('harbor-marine-phase.json')
    output.write_text(json.dumps({'phase': texture.reshape(-1).tolist()}, separators=(',', ':')) + '\n', encoding='utf-8')
    print(json.dumps({'relativeIntegrationErrors': validation, 'peak': texture.max(axis=0).tolist()}))
