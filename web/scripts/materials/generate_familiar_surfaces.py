"""Bake the original familiar's wing membrane, gold and enamel surface maps."""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image


ASSETS = Path(__file__).resolve().parents[2] / 'assets' / 'pbr' / 'familiar'
TRANSMISSION_PATHS = np.array([1.0, 1.5])[:, None, None, None]


def channels(rgb):
    return np.uint8(np.clip(rgb, 0, 1) * 255 + .5)


def write_surface(output, name, color, height, roughness, cavity, strength, periodic=False,
                  optical_depth=None, relief=None):
    if periodic:
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * .5
        dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * .5
    else:
        dy, dx = np.gradient(height)
    z = np.ones_like(height)
    normal = np.stack((-dx * strength, dy * strength, z), axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    response = [cavity, roughness, z if optical_depth is None else optical_depth]
    if relief is not None:
        response.append(relief)
    data = np.stack(response, axis=-1)
    for kind, rgb in [('albedo', color), ('normal', normal * .5 + .5), ('ao-roughness', data)]:
        Image.fromarray(channels(rgb)).save(output / f'{name}-{kind}.webp', lossless=True, exact=True, method=6)
    Image.fromarray(np.uint16(np.clip(height, 0, 1) * 65535 + .5)).save(output / f'{name}-height.png')


def scale_centers(size, separation, rng):
    """Sample each layer with a minimum socket-to-socket distance."""
    cell = separation / math.sqrt(2)
    extent = math.ceil(size / cell)
    grid = {}
    active = []

    def insert(x, y):
        i, j = int(x / cell), int(y / cell)
        grid[i, j] = (x, y)
        active.append((x, y))

    insert(*rng.uniform(0, size, 2))
    while active:
        index = int(rng.integers(len(active)))
        root_x, root_y = active[index]
        for _ in range(14):
            angle = rng.uniform(0, math.tau)
            distance = separation * math.sqrt(rng.uniform(1, 4))
            x = root_x + math.cos(angle) * distance
            y = root_y + math.sin(angle) * distance
            if not (0 <= x < size and 0 <= y < size):
                continue
            i, j = int(x / cell), int(y / cell)
            nearby = (grid.get((a, b)) for a in range(max(0, i - 2), min(extent, i + 3))
                      for b in range(max(0, j - 2), min(extent, j + 3)))
            if any((p[0] - x)**2 + (p[1] - y)**2 < separation**2 for p in nearby if p is not None):
                continue
            insert(x, y)
            break
        else:
            active[index] = active[-1]
            active.pop()
    return sorted(grid.values(), key=lambda point: point[1], reverse=True)


def overlapping_scales(n, vein):
    """Bake socket, ground scale and cover scale as separate height layers."""
    rng = np.random.default_rng(8152)
    relief = np.full((n, n), .08)
    pigment = np.full((n, n), .67)
    cavity = np.full((n, n), .91)
    coverage = np.zeros((n, n))
    exposed = np.ones((n, n))
    direction = np.zeros((n, n, 2))
    scale_transmission = np.ones((len(TRANSMISSION_PATHS), n, n, 3))
    scale_scatter = np.zeros_like(scale_transmission)
    scale_extinction = np.array([.59, .96, 1.48])
    for cover, spacing in [(False, 10.0), (True, 10.6)]:
        for cx, cy in scale_centers(n + 48, spacing, rng):
            cx -= 24
            cy -= 24
            u, v = 2 * cx / n - 1, 1 - cy / n
            near_vein = vein[int(np.clip(cy, 0, n - 1)), int(np.clip(cx, 0, n - 1))]
            edge_wear = max(0, (abs(u) - .51) / .49) * (.36 + .64 * max(0, math.sin(17 * v + 2 * u)))
            # Gaps between the veins open into exposed film, with remaining
            # socket clusters following the curve of the nearest scale rows.
            bay = .5 + .5 * math.cos(15 * v + 4 * u + 4 * u * u)
            outer = max(0, min(1, (v - .28) / .62))
            shedding = outer * bay**2 * (1 - near_vein)**2
            loss = .10 + .53 * edge_wear + .81 * shedding if cover else .05 + .74 * shedding
            if rng.random() < min(.95, loss):
                continue
            half_width = rng.uniform(3.6, 7.2) if cover else rng.uniform(1.9, 3.5)
            length = rng.uniform(13, 25) if cover else rng.uniform(9, 17)
            angle = .49 * u * (.35 + .65 * v) + .14 * math.sin(9 * v - 5 * u) + rng.normal(0, .17)
            sine, cosine = math.sin(angle), math.cos(angle)
            left, right = max(0, int(cx - 28)), min(n, int(cx + 29))
            top, bottom = max(0, int(cy - 28)), min(n, int(cy + 29))
            if left >= right or top >= bottom:
                continue
            y, x = np.ogrid[top:bottom, left:right]
            along = ((x - cx) * sine - (y - cy) * cosine) / length
            cross = ((x - cx) * cosine + (y - cy) * sine) / half_width
            width = np.clip(along * 3.5, 0, 1) ** .62 * (1 - .47 * np.clip(along, 0, 1))
            local = cross - rng.uniform(-.24, .24) * along ** 2
            chip = rng.uniform(-.34, .34)
            tip = .95 - .10 * np.cos(5.4 * np.pi * local) - .25 * np.exp(-((local - chip) / .15) ** 2)
            mask = np.clip((width - abs(local)) * half_width, 0, 1) * np.clip((tip - along) * length, 0, 1)
            socket = np.exp(-((along / .065) ** 2 + (local / .18) ** 2))
            arch = np.maximum(0, width - abs(local))
            grooves = (.5 + .5 * np.cos(np.pi * (local * rng.integers(4, 8) + .38 * along))) ** 6
            lift = np.clip(along, 0, 1) ** .78
            height = (.31 if cover else .15) + .36 * lift + .39 * arch + .12 * grooves
            dye = rng.uniform(.64, 1.05) + .11 * arch - .08 * grooves + .07 * lift
            ambient = .74 + .25 * np.clip(arch + .26 * lift, 0, 1)
            patch = np.s_[top:bottom, left:right]
            exposed[patch] *= 1 - mask
            relief[patch] = np.maximum(relief[patch], .08 + .17 * socket)
            for field, value in [(relief, height), (pigment, dye), (cavity, ambient), (coverage, 1 if cover else .42)]:
                field[patch] += (value - field[patch]) * mask
            # The doubled-angle direction remains meaningful when a mip
            # averages axes pointing in opposite directions.
            axis = np.array([-math.cos(2 * angle), math.sin(2 * angle)])
            strength = (.82 if cover else .52) * (.56 + .44 * lift)
            direction[patch] += (strength[..., None] * axis - direction[patch]) * mask[..., None]

            # Coverage blends clear and covered area. Where scales overlap,
            # transmitted light passes through each scale in sequence.
            scale_depth = ((.27 if cover else .17) + .22 * arch + .17 * socket) * (2 - dye)
            depth = TRANSMISSION_PATHS * scale_depth[None, ..., None] * scale_extinction
            attenuation = np.exp(-depth)
            through = 1 + mask[..., None] * (attenuation - 1)
            # Exactly one collision in this layer, followed by clear passage
            # through each of the other layers. Albedo splits scatter and absorption.
            single_scatter_albedo = .49 if cover else .40
            scattered = mask[..., None] * depth * attenuation * single_scatter_albedo
            layers = np.s_[:, top:bottom, left:right]
            scale_scatter[layers] *= through
            scale_scatter[layers] += scale_transmission[layers] * scattered
            scale_transmission[layers] *= through
    return relief, pigment, cavity, coverage, direction, scale_transmission, scale_scatter, exposed


def wing(output):
    n = 1024
    u = np.linspace(-1, 1, n)[None, :]
    v = np.linspace(1, 0, n)[:, None]
    venation = json.loads((Path(__file__).resolve().parents[2] / 'src/world/nodes/wing-venation.json').read_text(encoding='utf-8'))
    shaft = .12 * np.sin(np.pi * v) - .04

    def profile(distance, radius):
        return np.maximum(0, 1 - np.square(distance / radius)) ** 2

    def smoothstep(t):
        t = np.clip(t, 0, 1)
        return t * t * (3 - 2 * t)

    trunk = venation['trunk']
    vein = profile(u - shaft, trunk['radius'] * (1 - v * trunk['taper']))
    for branch in venation['branches']:
        t = np.clip((v - branch['start']) / (branch['end'] - branch['start']), 0, 1)
        center = shaft + branch['reach'] * t * (branch['sweep'] + (1 - branch['sweep']) * t)
        radius = branch['radius'] * (1 - .58 * t)
        height = branch['height'] * smoothstep(t / .12) * (1 - smoothstep((t - .75) / .25))
        vein = np.maximum(vein, height * profile(u - center, radius))
    relief, dyes, cavity, coverage, direction, scale_transmission, scale_scatter, exposed = overlapping_scales(n, vein)
    # Unequal pigment bands across the leading and trailing edges.
    pigment = (.5 + .5 * np.cos(17 * v + 3 * u + 1.3 * np.sin(4 * u))) * .25
    pigment += np.exp(-np.square((u + .76) / .23)) * .47
    warm = np.array([.79, .57, .29])
    gray = np.array([.63, .68, .60])
    color = (gray + (warm - gray) * pigment[..., None]) * dyes[..., None]
    color = color * (1 - vein[..., None] * .64) + np.array([.68, .42, .19]) * vein[..., None] * .64
    thickness = np.sqrt(np.maximum(0, np.cos(np.pi * u / 2) * np.sin(np.pi * v)))
    optical_depth = np.clip(.105 + thickness * (.36 + vein * (.72 - .29 * v)) + .115 * coverage, 0, 1)
    height = .09 + .54 * relief
    strength = 3.5
    write_surface(output, 'wing', color, height,
                  .60 + .13 * (1 - relief) - .16 * coverage - .16 * vein, cavity, strength,
                  optical_depth=optical_depth, relief=relief)
    dy, dx = np.gradient(height)
    square_slope = strength ** 2 * (dx * dx + dy * dy)
    moments = np.dstack((.5 + .5 * direction, square_slope))
    Image.fromarray(channels(moments)).save(output / 'wing-specular-moments.webp', lossless=True, method=6)

    # Shallow fluting follows the strain between supporting veins. The
    # exposed membrane is independently filtered before mixing with the scales.
    tension = (1 - vein) * thickness
    fold = 135 * u + 27 * v + 6 * np.sin(7 * v - 2 * u)
    membrane_height = .08 * vein + .016 * tension * np.sin(fold) + .006 * tension * np.sin(3.17 * fold + 7 * v)
    sheet_dy, sheet_dx = np.gradient(membrane_height)
    sheet_slope = np.stack((-13 * sheet_dx, 13 * sheet_dy), axis=-1)
    square_sheet_slope = np.sum(sheet_slope**2, axis=-1)
    # Store coverage-weighted moments so a filtered texel keeps each lobe's shape.
    # A positive alpha floor keeps RGB intact in browser image decoders that
    # store premultiplied RGBA internally.
    clear_surface = np.dstack((.5 + 2 * sheet_slope * exposed[..., None],
                               exposed, .5 + 8 * square_sheet_slope * exposed))
    assert np.all((clear_surface >= 0) & (clear_surface <= 1))
    Image.fromarray(channels(clear_surface)).save(output / 'wing-clear-surface.webp', lossless=True, exact=True, method=6)

    membrane_depth = .075 + .23 * thickness
    vein_depth = (.88 - .35 * v) * thickness * vein
    membrane_density = membrane_depth[..., None] * np.array([.58, .84, 1.32])
    vein_density = vein_depth[..., None] * np.array([.83, 1.24, 1.86])
    substrate_transmission = np.exp(-TRANSMISSION_PATHS * (membrane_density + vein_density))
    transmission = substrate_transmission * scale_transmission
    substrate_scattering_depth = TRANSMISSION_PATHS * (membrane_density * .25 + vein_density * .13)
    single_scatter = substrate_transmission * scale_scatter + transmission * substrate_scattering_depth
    assert np.all(single_scatter <= .25) and np.all(transmission + single_scatter <= 1 + 1e-12)
    for i, angle in enumerate(('normal', 'oblique')):
        Image.fromarray(channels(transmission[i])).save(output / f'wing-transmission-{angle}.webp', lossless=True, method=6)
        Image.fromarray(channels(4 * single_scatter[i])).save(output / f'wing-scatter-{angle}.webp', lossless=True, method=6)


def solid_surfaces(output):
    n = 512
    u = np.arange(n)[None, :] / n
    v = np.arange(n)[:, None] / n
    rng = np.random.default_rng(901)
    phase = v + .0017 * np.sin(4 * np.pi * u)
    fine = rng.uniform(.92, 1.08, (n, 1))
    tooling = .57 + .23 * np.sin(2 * np.pi * 96 * phase) * fine
    tooling -= .16 * (.5 + .5 * np.cos(2 * np.pi * (37 * v + 3 * u))) ** 14
    patina = (.5 + .5 * np.cos(2 * np.pi * (7 * u - 3 * v) + 1.5 * np.sin(10 * np.pi * v))) ** 7
    oxide = patina * (.41 + .24 * np.sin(46 * np.pi * u + 38 * np.pi * v))
    gold = np.array([.93, .82, .62]) - oxide[..., None] * np.array([.41, .40, .24])
    write_surface(output, 'gilt', gold, tooling, .47 + .34 * oxide + .12 * (1 - tooling),
                  1 - oxide * .28, 2.2, periodic=True)

    # Correlated interference bands under a polished glaze, with localized
    # crystallite edges embedded in the color rather than floating linework.
    strata = 2 * np.pi * (5 * u + 8 * v) + 1.9 * np.sin(6 * np.pi * u) + .9 * np.sin(4 * np.pi * v)
    seam = (.5 + .5 * np.sin(strata)) ** 17
    inclusions = np.maximum(0, np.sin(2 * np.pi * (28 * u - 35 * v)) * np.cos(34 * np.pi * u)) ** 12
    tint = .89 - .32 * seam - .29 * inclusions
    enamel = tint[..., None] * np.array([.98, 1, .95])
    write_surface(output, 'enamel', enamel, .5 - .041 * seam - .052 * inclusions,
                  .53 + .19 * seam + .16 * inclusions, 1 - inclusions * .21, 6, periodic=True)


def iris(output):
    axis = np.linspace(-1, 1, 512)
    x, y = np.meshgrid(axis, axis)
    angle = np.arctan2(y, x)
    radius = np.hypot(x, y)
    fiber = .5 + .5 * np.sin(119 * angle + 1.7 * np.sin(8 * angle + radius * 22) + radius * 14)
    rays = np.maximum(0, np.sin(61 * angle - 3.2 * radius)) ** 6
    collarette = np.exp(-np.square((radius - .48 - .025 * np.cos(13 * angle)) / .09))
    spokes = .37 + .28 * fiber + .17 * rays + .19 * collarette
    pigment = np.clip((radius - .28) / .045, 0, 1) * np.clip((.86 - radius) / .17, 0, 1)
    color = np.array([.045, .055, .048]) + (spokes * pigment)[..., None] * np.array([.69, .49, .24])
    Image.fromarray(channels(color)).save(output / 'iris-albedo.webp', lossless=True, method=6)


if __name__ == '__main__':
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--wing-only', action='store_true')
    parser.add_argument('--output', type=Path, default=ASSETS)
    options = parser.parse_args()
    options.output.mkdir(parents=True, exist_ok=True)
    wing(options.output)
    if not options.wing_only:
        solid_surfaces(options.output)
        iris(options.output)
