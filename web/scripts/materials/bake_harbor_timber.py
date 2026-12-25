"""Bake harbor geometry height, residual fiber relief and cavity retention."""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


def bake_groove_film(directory, *, moments_only=False):
    """Estimate the coverage and interface slopes of water retained by the scan."""
    with Image.open(directory / 'harbor-height-2k.webp') as image:
        source = np.asarray(image.convert('L'))
    pad = 64
    wrapped = Image.fromarray(np.pad(source, pad, mode='wrap'))
    local = wrapped.filter(ImageFilter.GaussianBlur(1.3))
    # Close narrow valleys beneath their shoulders, preserving the slow changes
    # in the wood surface. Deeper checks get coverage before exposed fibers.
    closed = local.filter(ImageFilter.MaxFilter(15)).filter(ImageFilter.MinFilter(15))
    roof = np.asarray(closed.filter(ImageFilter.GaussianBlur(2.2)), dtype=np.float32)
    wood = np.asarray(local, dtype=np.float32)
    depth = np.clip(roof - wood, 0, 18)
    coverage = np.clip((depth - 1) / 11, 0, 1)
    coverage *= coverage * (3 - 2 * coverage)
    # Remove the board-scale shape already carried by the mesh. Differentiate
    # the raised interface in scan coordinates, with V pointing up in WebGL.
    baseline = np.asarray(wrapped.filter(ImageFilter.GaussianBlur(20)), dtype=np.float32)
    interface = (wood + depth - baseline) * (0.026 / 255)
    along, across = np.gradient(interface)
    slope_u = np.clip(-across * source.shape[1] * 0.28, -0.5, 0.5)
    slope_v = np.clip(along * source.shape[0] * 0.329, -0.5, 0.5)
    # Filter coverage and coverage-weighted slopes together so dry texels in a
    # mip level do not change the orientation of the wet part of the footprint.
    if moments_only:
        # The shader divides the filtered raw moments by the filtered coverage.
        # Encoding signed UV covariance around 128 keeps dry texels neutral.
        encoded = np.stack((1020 * coverage * slope_u ** 2,
                            1020 * coverage * slope_v ** 2,
                            128 + 508 * coverage * slope_u * slope_v), axis=-1)
        target = 'harbor-groove-film-moments-2k.webp'
    else:
        encoded = np.stack((coverage * 255, 128 + 254 * coverage * slope_u,
                            128 + 254 * coverage * slope_v), axis=-1)
        target = 'harbor-groove-film-2k.webp'
    pixels = np.rint(encoded[pad:-pad, pad:-pad]).astype(np.uint8)
    Image.fromarray(pixels).save(directory / target, lossless=True, method=4)


def bake_slope_moments(directory):
    with Image.open(directory / 'relief-2k.webp') as image:
        encoded = np.asarray(image, dtype=np.float32)[..., :2]
    slope = 2 * encoded / 255 - 1
    # Two bytes encode the second moment. The shader decodes linearly, so
    # mip generation and bilinear filtering average it before subtraction.
    moment = np.rint(np.sum(slope ** 2, axis=-1) * (65535 / 2)).astype(np.uint16)
    pixels = np.stack((moment >> 8, moment & 255, np.zeros_like(moment)), axis=-1).astype(np.uint8)
    Image.fromarray(pixels).save(directory / 'harbor-slope-moments-2k.webp', lossless=True, method=6)


def bake_slope_tensor(directory):
    with Image.open(directory / 'relief-2k.webp') as image:
        gradient = np.asarray(image, dtype=np.float32)[..., :2] * (2 / 255) - 1
    across, along = np.moveaxis(gradient, -1, 0)
    # Each channel is an affine encoding so GPU mipmaps preserve the average
    # second moments. The signed product encodes zero exactly as byte 128.
    moments = np.stack((across ** 2 * 255, along ** 2 * 255, across * along * 127 + 128), axis=-1)
    Image.fromarray(np.rint(moments).astype(np.uint8)).save(
        directory / 'harbor-slope-tensor-2k.webp', lossless=True, method=4,
    )


def bake_board_warp(directory):
    with Image.open(directory / 'harbor-height-2k.webp') as image:
        source = np.asarray(image.convert('L'))
    pad = 64
    wrapped = Image.fromarray(np.pad(source, pad, mode='wrap'))
    broad = np.asarray(wrapped.filter(ImageFilter.GaussianBlur(36)), dtype=np.float32)[pad:-pad, pad:-pad]
    u = 0.094 + np.arange(6) / 7
    across = np.rint((u[:, None] + np.array([-0.0515, 0, 0.0515])) * source.shape[1] - 0.5).astype(int)
    along = np.rint((np.arange(128) + 0.5) * source.shape[0] / 128 - 0.5).astype(int)
    left, center, right = np.moveaxis(broad[along[None, :, None], across[:, None, :]], -1, 0)
    bend = (left + center + right) / 3
    warp = np.stack((center - (left + right) * 0.5, (right - left) * 0.5,
                     bend - bend.mean(axis=1, keepdims=True)), axis=-1)
    # Scale the coarse scan relief into millimeters. The profile is added
    # only to the upper half of the solid; the bearing face stays flat.
    profiles = np.rint(warp * (90 / 255)).astype(int).tolist()
    (directory / 'harbor-board-warp.json').write_text(json.dumps(profiles, separators=(',', ':')), encoding='utf-8')


def bake_curb_profiles(directory):
    with Image.open(directory / 'harbor-height-2k.webp') as image:
        height = np.asarray(image.convert('L').filter(ImageFilter.GaussianBlur(6)), dtype=np.float32)
    rows, cols = height.shape
    strips = []
    # Read the intact wood just inside both edges of each of the six scan strips.
    # The millimetre samples preserve the spacing of valleys along the original scans.
    for index in range(6):
        center = 0.094 + index / 7
        sides = []
        for offset in (-0.035, 0.035):
            column = round((center + offset) * cols)
            line = height[:, column - 9:column + 10].mean(axis=1)
            reference = np.percentile(line, 75)
            # WebGL's texture loader reverses image rows. Group full periods
            # so the profile and material share the beam's longitudinal phase.
            depth = line[::-1].reshape(128, rows // 128).mean(axis=1)
            erosion_mm = (reference - depth) * (49 / 255)
            sides.append(np.clip(np.rint(erosion_mm), 0, 12).astype(int).tolist())
        strips.append(sides)
    (directory / 'harbor-curb-profiles.json').write_text(json.dumps(strips, separators=(',', ':')) + '\n', encoding='utf-8')


def bake_end_grain(directory, fiber):
    size = 1024
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / (size - 1)
    # A sawn area displaced from the pith crosses curved annual rings. The
    # same latewood ridges and radial checks inform reflectance and relief.
    px, py = (x - 0.36) * 1.42, (y + 0.25) * 0.78
    radius = np.hypot(px, py)
    angle = np.arctan2(py, px)
    scan = np.asarray(Image.fromarray(fiber).resize((size, size), Image.Resampling.LANCZOS), dtype=np.float32) / 255
    growth = radius * 48 + 0.66 * np.sin(radius * 18) + 0.63 * np.sin(angle * 5 + radius * 6) + (scan - 0.7) * 0.35
    latewood = np.clip(1 - np.abs((growth % 1) - 0.77) * 7, 0, 1) ** 2
    check = np.clip(1 - np.abs(angle - 0.72) * (70 + radius * 220), 0, 1) * np.clip((radius - 0.48) * 5, 0, 1)
    value = np.clip(0.72 - 0.25 * latewood - 0.37 * check + (scan - 0.7) * 0.13, 0, 1)
    relief = np.clip(0.61 + 0.26 * latewood - 0.52 * check + (scan - 0.7) * 0.14, 0, 1)
    roughness = np.clip(0.70 + 0.12 * latewood + 0.13 * check, 0, 1)
    pixels = np.rint(np.stack((value, relief, roughness), axis=-1) * 255).astype(np.uint8)
    Image.fromarray(pixels).save(directory / 'harbor-endgrain-1k.webp', lossless=True, method=6)


def bake_photographic_end_grain(directory):
    """Rectify three log faces and derive the end-grain relief from local contrast."""
    size = 512
    sites = (
        (1474, 795, ((80, 40), (100, 280), (435, 290), (435, 38))),
        (1121, 90, ((55, 15), (55, 300), (474, 300), (470, 15))),
        (1590, 1791, ((170, 103), (144, 256), (290, 279), (344, 118))),
    )
    atlas = Image.new('RGBA', (4 * size, size))
    with Image.open(directory / 'harbor-endgrain-source.jpg') as image:
        luma = image.convert('L')
        for index, (left, top, corners) in enumerate(sites):
            quad = tuple(c for x, y in corners for c in (left + x, top + y))
            tile = luma.transform((size, size), Image.Transform.QUAD, quad, Image.Resampling.BICUBIC)
            photo = np.asarray(tile, dtype=np.float32) / 255
            illumination = np.asarray(tile.filter(ImageFilter.GaussianBlur(52)), dtype=np.float32) / 255
            leveled = photo - 0.75 * (illumination - np.median(illumination))
            dim, bright = np.percentile(leveled, [3, 97])
            contrast = np.clip((leveled - dim) / max(0.1, bright - dim), 0, 1)
            fine = np.asarray(tile.filter(ImageFilter.GaussianBlur(1.4)), dtype=np.float32) / 255
            broad = np.asarray(tile.filter(ImageFilter.GaussianBlur(9)), dtype=np.float32) / 255
            dy, dx = np.gradient(fine)
            dyy, dyx = np.gradient(dy)
            dxy, dxx = np.gradient(dx)
            curvature = np.hypot(dxx - dyy, dxy + dyx)
            normal_curvature = np.maximum(0, 0.5 * (dxx + dyy + curvature))
            along_curvature = np.abs(0.5 * (dxx + dyy - curvature))
            line_weight = np.clip((normal_curvature - along_curvature) / (normal_curvature + 0.003), 0, 1)
            recess = np.clip((broad - fine - 0.014) * 5, 0, 0.55) * line_weight
            blurred_recess = Image.fromarray(np.rint(recess * 255).astype(np.uint8))
            recess = np.asarray(blurred_recess.filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32) / 255
            albedo = 0.36 + 0.55 * contrast
            height = 0.58 - recess * 1.04
            roughness = np.clip(0.74 + recess * 0.40 + (1 - contrast) * 0.08, 0, 1)
            ao = 1 - recess * 0.5
            pixels = np.rint(np.stack((albedo, height, roughness, ao), axis=-1) * 255).astype(np.uint8)
            atlas.paste(Image.fromarray(pixels), (index * size, 0))
    atlas.paste(atlas.crop((2 * size, 0, 3 * size, size)), (3 * size, 0))
    atlas.save(directory / 'harbor-endgrain-photo-2k.webp', lossless=True, method=6)


def main():
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--groove-film-moments', action='store_true', help='Bake only the film slope moment atlas.')
    args = parser.parse_args()
    directory = Path(__file__).resolve().parents[2] / 'assets/pbr/old_planks_02'
    if args.groove_film_moments:
        bake_groove_film(directory, moments_only=True)
        return
    source = np.asarray(Image.open(directory / 'harbor-height-2k.webp').convert('L'))
    # Pad with the opposite edges so the baked field still wraps at the scan seam.
    pad = 72
    wrapped = Image.fromarray(np.pad(source, pad, mode='wrap'))
    def blur(radius):
        return np.asarray(wrapped.filter(ImageFilter.GaussianBlur(radius)))[pad:-pad, pad:-pad]

    base = blur(22)
    residual = source.astype(np.float32) - base
    fiber = np.clip(np.rint(192 + residual * 2.2), 0, 255).astype(np.uint8)
    # Local concavity and the scanned AO identify grooves where moisture can
    # collect, using two scales to exclude isolated bright scanning speckles.
    cavity = np.clip((blur(16).astype(np.float32) - blur(2) - 1) / 27, 0, 1)
    ao = np.asarray(Image.open(directory / 'relief-2k.webp').getchannel('A'), dtype=np.float32) / 255
    retention = np.clip(cavity * 0.72 + (1 - ao) * 0.82, 0, 1)
    damp = np.rint(retention * 255).astype(np.uint8)
    Image.merge('RGB', (Image.fromarray(base), Image.fromarray(fiber), Image.fromarray(damp))).save(
        directory / 'harbor-fiber-2k.webp', lossless=True, method=6,
    )
    bake_end_grain(directory, fiber)
    bake_photographic_end_grain(directory)
    bake_slope_moments(directory)
    bake_slope_tensor(directory)
    bake_groove_film(directory)
    bake_groove_film(directory, moments_only=True)
    bake_board_warp(directory)
    bake_curb_profiles(directory)


if __name__ == '__main__':
    main()
