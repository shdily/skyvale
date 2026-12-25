"""
NumPy-powered procedural hand-painted painterly texture generator for Blender 5.3.
Generates authentic Skyvale / painterly storybook albedo textures (soft gradients,
gouache brushwork, anime eye decals, hair highlights, cloth folds, roof shingles,
wood grain, stone masonry trim sheets, foliage dapples, crystal gradients) and packs
them directly into Blender Image datablocks for embedded glTF 2.0 (.glb) export.
"""

import bpy
import numpy as np


# =============================================================================
# Color & Noise Helpers (vectorized NumPy, fast <15ms per 256-512px texture)
# =============================================================================


def hex_rgb(hex_str):
    h = hex_str.lstrip("#")
    return np.array(
        [int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0],
        dtype=np.float32,
    )


def _hash2d(ix, iy, seed=0):
    ux = ix.astype(np.uint64)
    uy = iy.astype(np.uint64)
    us = np.uint64(seed & 0xFFFFFFFF)
    n = (ux * np.uint64(374761393) + uy * np.uint64(668265263) + us * np.uint64(1442695041)) & np.uint64(0xFFFFFFFF)
    n = ((n ^ (n >> np.uint64(13))) * np.uint64(1274126177)) & np.uint64(0xFFFFFFFF)
    n = n ^ (n >> np.uint64(16))
    return (n.astype(np.float32) / np.float32(4294967295.0))


def value_noise_2d(h, w, freq_y, freq_x, seed=0, tileable=True):
    """Smooth bilinear value noise in [0, 1]."""
    fy = max(1, int(freq_y))
    fx = max(1, int(freq_x))
    ys = np.linspace(0.0, fy, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0.0, fx, w, endpoint=False, dtype=np.float32)
    gy, gx = np.meshgrid(ys, xs, indexing="ij")
    iy0 = np.floor(gy).astype(np.int32)
    ix0 = np.floor(gx).astype(np.int32)
    ty = gy - iy0
    tx = gx - ix0
    # Smoothstep
    sy = ty * ty * (3.0 - 2.0 * ty)
    sx = tx * tx * (3.0 - 2.0 * tx)
    if tileable:
        iy1 = (iy0 + 1) % fy
        ix1 = (ix0 + 1) % fx
        iy0 = iy0 % fy
        ix0 = ix0 % fx
    else:
        iy1 = iy0 + 1
        ix1 = ix0 + 1
    v00 = _hash2d(ix0, iy0, seed)
    v10 = _hash2d(ix1, iy0, seed)
    v01 = _hash2d(ix0, iy1, seed)
    v11 = _hash2d(ix1, iy1, seed)
    v0 = v00 * (1.0 - sx) + v10 * sx
    v1 = v01 * (1.0 - sx) + v11 * sx
    return v0 * (1.0 - sy) + v1 * sy


def fbm_2d(h, w, base_fy=4, base_fx=4, octaves=3, seed=0, tileable=True):
    out = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    tot = 0.0
    for oi in range(octaves):
        out += amp * value_noise_2d(
            h, w, base_fy * (1 << oi), base_fx * (1 << oi), seed=seed + oi * 31, tileable=tileable
        )
        tot += amp
        amp *= 0.5
    return out / max(1e-5, tot)


def painterly_brush_field(h, w, scale_y=10, scale_x=6, seed=11):
    """Anisotropic gouache brush dab noise in [-1, 1]."""
    n1 = fbm_2d(h, w, scale_y, scale_x, octaves=3, seed=seed)
    n2 = fbm_2d(h, w, scale_y * 2, max(2, scale_x // 2), octaves=2, seed=seed + 77)
    # Soft posterized painterly dab feel
    blend = 0.65 * n1 + 0.35 * n2
    quant = np.floor(blend * 9.0) / 9.0
    return ((0.65 * blend + 0.35 * quant) - 0.5) * 2.0


def array_to_blender_image(name, rgba_arr):
    """
    Creates a packed Blender Image datablock from an (H, W, 4) float32 array in sRGB [0,1].
    Row 0 = bottom (V=0), Row H-1 = top (V=1) matching Blender/OpenGL UV layout.
    """
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    h, w, _ = rgba_arr.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    clipped = np.clip(rgba_arr, 0.0, 1.0).astype(np.float32)
    img.pixels.foreach_set(clipped.ravel())
    img.pack()
    return img


def _make_rgba(rgb):
    h, w, _ = rgb.shape
    out = np.ones((h, w, 4), dtype=np.float32)
    out[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    return out


# =============================================================================
# 1. Character, Fur, Hair, Cloth & Feather Painterly Textures
# =============================================================================


def make_painterly_gradient_tex(
    name,
    col_bot,
    col_mid,
    col_top,
    brush_strength=0.08,
    warm_shift=0.04,
    fold_freq=0,
    fold_strength=0.0,
    stripe_hex=None,
    stripe_v=(0.0, 0.12),
    spots_hex=None,
    spots_freq=6,
    seed=17,
    size=256,
):
    """
    Hand-painted vertical gradient with gouache brushstrokes, optional soft cloth folds,
    hem trim band, or creature markings/spots. V=0 is bottom/base, V=1 is top/tip.
    """
    c0, c1, c2 = hex_rgb(col_bot), hex_rgb(col_mid), hex_rgb(col_top)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    # Two-segment smooth gradient
    t_lo = np.clip(v * 2.0, 0.0, 1.0)[:, :, None]
    t_hi = np.clip((v - 0.5) * 2.0, 0.0, 1.0)[:, :, None]
    rgb = np.where(
        v[:, :, None] < 0.5,
        c0[None, None, :] * (1.0 - t_lo) + c1[None, None, :] * t_lo,
        c1[None, None, :] * (1.0 - t_hi) + c2[None, None, :] * t_hi,
    )

    # Painterly gouache brushwork + subtle warm/cool color variation
    brush = painterly_brush_field(size, size, 10, 8, seed=seed)
    rgb = rgb * (1.0 + brush[:, :, None] * brush_strength)
    hue_var = fbm_2d(size, size, 5, 5, octaves=2, seed=seed + 53) - 0.5
    rgb[:, :, 0] += hue_var * warm_shift
    rgb[:, :, 2] -= hue_var * warm_shift * 0.7

    # Optional soft pleated cloth folds along U
    if fold_freq > 0 and fold_strength > 0.0:
        folds = np.sin(u * 2.0 * np.pi * fold_freq + brush * 0.6)
        fold_mask = 1.0 - 0.35 * v  # deeper folds near hem
        rgb *= (1.0 + (folds * fold_mask)[:, :, None] * fold_strength)

    # Optional decorative stripe/hem trim band
    if stripe_hex is not None:
        sc = hex_rgb(stripe_hex)
        sv0, sv1 = stripe_v
        smask = ((v >= sv0) & (v <= sv1)).astype(np.float32)
        # Soft painted edge
        edge = np.exp(-(((v - sv1) / 0.015) ** 2)) * 0.5
        gold_line = np.clip(smask + edge * 0.3, 0.0, 1.0)[:, :, None]
        rgb = rgb * (1.0 - gold_line) + sc[None, None, :] * gold_line

    # Optional creature mottling / star speckles
    if spots_hex is not None:
        spc = hex_rgb(spots_hex)
        sp_n = fbm_2d(size, size, spots_freq, spots_freq, octaves=2, seed=seed + 99)
        sp_mask = np.clip((sp_n - 0.62) / 0.14, 0.0, 1.0)[:, :, None] * 0.65
        rgb = rgb * (1.0 - sp_mask) + spc[None, None, :] * sp_mask

    return array_to_blender_image(name, _make_rgba(rgb))


def make_anime_hair_tex(name, dark_hex, mid_hex, hi_hex, seed=29, size=256):
    """Stylized anime hair texture with vertical strand streaks and a crisp angel-ring highlight band."""
    c0, c1, c2 = hex_rgb(dark_hex), hex_rgb(mid_hex), hex_rgb(hi_hex)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    # Base vertical root-to-tip gradient
    t = np.clip(v, 0.0, 1.0)[:, :, None]
    rgb = c0[None, None, :] * (1.0 - t) + c1[None, None, :] * t

    # Vertical silky strand streaks (high frequency in U, low in V)
    strands = fbm_2d(size, size, 3, 28, octaves=3, seed=seed) - 0.5
    rgb = rgb * (1.0 + strands[:, :, None] * 0.28)

    # Signature anime "angel ring" glossy hair highlight arc around V=0.62
    wave = 0.045 * np.sin(u * 2.0 * np.pi * 6.0) + 0.025 * np.cos(u * 2.0 * np.pi * 11.0)
    band = np.exp(-(((v - (0.62 + wave)) / 0.065) ** 2))
    band *= np.clip(0.55 + strands * 1.6, 0.15, 1.0)
    band_m = (band * 0.58)[:, :, None]
    rgb = rgb * (1.0 - band_m) + c2[None, None, :] * band_m

    return array_to_blender_image(name, _make_rgba(rgb))


def make_anime_skin_tex(name, skin_hex="#FFE3CD", shadow_hex="#F2B8A2", blush_hex="#FF8FA3", size=256):
    """Soft warm anime skin texture with peach-to-rosy subsurface shading and subtle cheek/nose warmth."""
    c_main = hex_rgb(skin_hex)
    c_shad = hex_rgb(shadow_hex)
    c_blush = hex_rgb(blush_hex)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    # Subtle vertical warmth (slightly rosier near chin/neck V<0.3, brighter forehead V>0.6)
    t = np.clip((v - 0.15) / 0.65, 0.0, 1.0)[:, :, None]
    rgb = c_shad[None, None, :] * (1.0 - t) * 0.35 + c_main[None, None, :] * (0.65 + 0.35 * t)

    # Very subtle painterly skin brush softness
    n = fbm_2d(size, size, 6, 6, octaves=2, seed=41) - 0.5
    rgb = rgb * (1.0 + n[:, :, None] * 0.035)

    # Soft painted anime cheek blush pads on front face region (UV sphere front = u~0.25, v~0.44)
    # Plus symmetric slight rosy tint so head sphere receives gentle blush even on curved cheeks
    for cu in (0.195, 0.305):
        du = np.minimum(np.abs(u - cu), 1.0 - np.abs(u - cu)) / 0.042
        dv = (v - 0.435) / 0.032
        r2 = du * du + dv * dv
        bm = np.exp(-r2 * 1.6)[:, :, None] * 0.42
        rgb = rgb * (1.0 - bm) + c_blush[None, None, :] * bm

    return array_to_blender_image(name, _make_rgba(rgb))


def make_anime_eye_tex(
    name,
    iris_top_hex="#104978",
    iris_mid_hex="#28B5E8",
    iris_bot_hex="#8CF4FF",
    sclera_hex="#FFFFFF",
    lash_hex="#201726",
    size=256,
):
    """
    Crisp hand-painted Skyvale anime eye texture mapped onto a gently curved eye plate.
    Features shaded sclera, thick dark upper eyelash arch, deep top-to-luminous-bottom iris gradient,
    glossy pupil, inner crescent glow, and dual sparkling white catchlights!
    """
    y = np.linspace(-1.0, 1.0, size, dtype=np.float32)[:, None]  # -1 bottom, +1 top
    x = np.linspace(-1.0, 1.0, size, dtype=np.float32)[None, :]  # -1 left, +1 right

    c_scl = hex_rgb(sclera_hex)
    c_scl_sh = c_scl * np.array([0.84, 0.87, 0.96], dtype=np.float32)
    c_top = hex_rgb(iris_top_hex)
    c_mid = hex_rgb(iris_mid_hex)
    c_bot = hex_rgb(iris_bot_hex)
    c_lash = hex_rgb(lash_hex)
    c_pupil = c_top * 0.25

    # Sclera with soft upper-lid drop shadow
    lid_sh = np.clip((y - 0.25) / 0.65, 0.0, 1.0)[:, :, None]
    rgb = c_scl[None, None, :] * (1.0 - lid_sh * 0.65) + c_scl_sh[None, None, :] * (lid_sh * 0.65)

    # Large expressive anime iris oval
    ir = np.sqrt((x / 0.64) ** 2 + ((y + 0.04) / 0.74) ** 2)
    iris_mask = np.clip((1.0 - ir) / 0.06, 0.0, 1.0)
    iris_rim = np.clip((ir - 0.80) / 0.16, 0.0, 1.0)

    # Rich 3-stop vertical iris gradient (dark upper shadow -> vivid mid -> glowing lower crescent)
    iy = np.clip((y + 0.72) / 1.44, 0.0, 1.0)[:, :, None]
    iris_col = np.where(
        iy < 0.45,
        c_bot[None, None, :] * (1.0 - iy / 0.45) + c_mid[None, None, :] * (iy / 0.45),
        c_mid[None, None, :] * (1.0 - (iy - 0.45) / 0.55) + c_top[None, None, :] * ((iy - 0.45) / 0.55),
    )
    # Subtle radial iris fibers
    ang = np.arctan2(y + 0.04, x)
    fibers = 0.08 * np.sin(ang * 18.0) + 0.05 * np.cos(ang * 11.0)
    iris_col = np.clip(iris_col * (1.0 + fibers[:, :, None]), 0.0, 1.0)
    # Dark outer iris ring
    iris_col = iris_col * (1.0 - iris_rim[:, :, None] * 0.58) + (c_top * 0.35)[None, None, :] * (iris_rim[:, :, None] * 0.58)
    # Glowing lower iris crescent
    cresc = np.exp(-(((x / 0.38) ** 2) + (((y + 0.42) / 0.18) ** 2))) * iris_mask
    iris_col = np.clip(iris_col + c_bot[None, None, :] * cresc[:, :, None] * 0.55, 0.0, 1.0)

    rgb = rgb * (1.0 - iris_mask[:, :, None]) + iris_col * iris_mask[:, :, None]

    # Deep oval pupil
    pr = np.sqrt((x / 0.27) ** 2 + ((y - 0.02) / 0.33) ** 2)
    p_mask = np.clip((1.0 - pr) / 0.10, 0.0, 1.0)[:, :, None]
    rgb = rgb * (1.0 - p_mask) + c_pupil[None, None, :] * p_mask

    # Crisp dark upper eyelash line curving across top of eye
    lash_curve = 0.58 + 0.24 * (1.0 - (x * 0.92) ** 2)
    lash_m = np.clip((y - lash_curve) / 0.07, 0.0, 1.0)[:, :, None]
    rgb = rgb * (1.0 - lash_m) + c_lash[None, None, :] * lash_m

    # Dual bright pure-white catchlight sparkles!
    c1 = np.exp(-((((x - 0.26) / 0.16) ** 2) + (((y - 0.32) / 0.16) ** 2)))
    c2 = np.exp(-((((x + 0.25) / 0.09) ** 2) + (((y + 0.28) / 0.09) ** 2)))
    spark = np.clip((c1 > 0.38).astype(np.float32) * 0.98 + (c2 > 0.42).astype(np.float32) * 0.92, 0.0, 1.0)[:, :, None]
    rgb = rgb * (1.0 - spark) + np.ones((1, 1, 3), dtype=np.float32) * spark

    return array_to_blender_image(name, _make_rgba(rgb))


def make_feather_tex(name, root_hex, mid_hex, tip_hex, size=256):
    """Hand-painted feather/wing texture with diagonal barb strokes & bright luminous tip."""
    c0, c1, c2 = hex_rgb(root_hex), hex_rgb(mid_hex), hex_rgb(tip_hex)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]
    t1 = np.clip(v * 2.0, 0.0, 1.0)[:, :, None]
    t2 = np.clip((v - 0.5) * 2.0, 0.0, 1.0)[:, :, None]
    rgb = np.where(
        v[:, :, None] < 0.5,
        c0[None, None, :] * (1.0 - t1) + c1[None, None, :] * t1,
        c1[None, None, :] * (1.0 - t2) + c2[None, None, :] * t2,
    )
    # Diagonal feather barb lines radiating from center rachis
    dist_c = np.abs(u - 0.5)
    barbs = np.sin((v * 24.0 - dist_c * 14.0) * np.pi) * 0.06
    rachis = np.exp(-((dist_c / 0.03) ** 2)) * 0.14
    brush = painterly_brush_field(size, size, 12, 6, seed=63) * 0.07
    rgb = rgb * (1.0 + barbs[:, :, None] + brush[:, :, None]) + rachis[:, :, None] * 0.15
    return array_to_blender_image(name, _make_rgba(rgb))


# =============================================================================
# 2. Foliage & Bark Painterly Textures (painterly storybook Storybook Canopy)
# =============================================================================


def make_foliage_tex(name, sunlit_hex, mid_hex, deep_hex, blossom_hex=None, seed=71, size=256):
    """
    Hand-painted dappled leaf canopy texture: bright sunlit yellow-green/sakura top,
    vivid mid canopy with brushstroke leaf clusters, deep teal-emerald underside shadow.
    """
    c_hi, c_mid, c_dp = hex_rgb(sunlit_hex), hex_rgb(mid_hex), hex_rgb(deep_hex)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]

    # Vertical canopy gradient (bottom=deep shadow, mid=vivid, top=sunlit warm)
    t_lo = np.clip(v * 2.0, 0.0, 1.0)[:, :, None]
    t_hi = np.clip((v - 0.5) * 2.0, 0.0, 1.0)[:, :, None]
    rgb = np.where(
        v[:, :, None] < 0.5,
        c_dp[None, None, :] * (1.0 - t_lo) + c_mid[None, None, :] * t_lo,
        c_mid[None, None, :] * (1.0 - t_hi) + c_hi[None, None, :] * t_hi,
    )

    # Painterly leaf-cluster dabs (multi-scale soft circular stipples)
    dab1 = fbm_2d(size, size, 10, 10, octaves=3, seed=seed)
    dab2 = value_noise_2d(size, size, 22, 22, seed=seed + 19)
    leaf_pat = (0.6 * dab1 + 0.4 * dab2)
    # Crisp painterly highlight speckles on upper canopy
    hi_dabs = np.clip((leaf_pat - 0.58) / 0.16, 0.0, 1.0) * (0.35 + 0.65 * v)
    lo_dabs = np.clip((0.40 - leaf_pat) / 0.18, 0.0, 1.0) * (0.85 - 0.45 * v)
    rgb = rgb * (1.0 - lo_dabs[:, :, None] * 0.35) + c_hi[None, None, :] * (hi_dabs[:, :, None] * 0.45)

    if blossom_hex is not None:
        bc = hex_rgb(blossom_hex)
        sp = value_noise_2d(size, size, 18, 18, seed=seed + 83)
        bm = np.clip((sp - 0.72) / 0.10, 0.0, 1.0)[:, :, None] * 0.72
        rgb = rgb * (1.0 - bm) + bc[None, None, :] * bm

    return array_to_blender_image(name, _make_rgba(rgb))


def make_bark_tex(name, dark_hex="#4A2F1F", mid_hex="#7A5136", moss_hex="#4F8A4B", seed=83, size=256):
    """Hand-painted furrowed bark texture with mossy base tint (V=0 is tree base)."""
    c0, c1, cm = hex_rgb(dark_hex), hex_rgb(mid_hex), hex_rgb(moss_hex)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]

    # Vertical bark furrows warped softly
    warp = fbm_2d(size, size, 4, 8, octaves=2, seed=seed) * 0.15
    furrows = 0.5 + 0.5 * np.sin((u * 14.0 + warp * 5.0) * 2.0 * np.pi)
    n = fbm_2d(size, size, 8, 16, octaves=3, seed=seed + 13)
    t = np.clip(0.55 * furrows + 0.45 * n, 0.0, 1.0)[:, :, None]
    rgb = c0[None, None, :] * (1.0 - t) + c1[None, None, :] * t

    # Soft mossy roots near base V < 0.25
    moss_m = np.clip((0.28 - v) / 0.24, 0.0, 1.0) * np.clip((n - 0.38) / 0.28, 0.0, 1.0)
    rgb = rgb * (1.0 - moss_m[:, :, None] * 0.65) + cm[None, None, :] * (moss_m[:, :, None] * 0.65)
    return array_to_blender_image(name, _make_rgba(rgb))


def make_leaf_card_alpha_tex(
    name,
    sunlit_hex,
    mid_hex,
    deep_hex,
    accent_hex=None,
    style="broadleaf",
    seed=77,
    size=512,
):
    """
    Generates a crisp 512x512 hand-painted painterly storybook alpha-cutout botanical leaf cluster card!
    RGB is filled continuously across the whole canvas (matching nearby leaf hues) so mipmaps
    NEVER get dark/white edge halos, while Alpha holds crisp individual botanical leaf/blossom shapes.
    """
    rng = np.random.default_rng(seed)
    c_hi, c_mid, c_dp = hex_rgb(sunlit_hex), hex_rgb(mid_hex), hex_rgb(deep_hex)
    c_acc = hex_rgb(accent_hex) if accent_hex else c_hi

    ys = np.linspace(-1.0, 1.0, size, dtype=np.float32)[:, None]
    xs = np.linspace(-1.0, 1.0, size, dtype=np.float32)[None, :]

    # Continuous painterly background RGB (edge-bleed proof for mipmaps!)
    brush = painterly_brush_field(size, size, 10, 10, seed=seed + 19)
    rad_bg = np.clip(np.sqrt(xs * xs + ys * ys), 0.0, 1.0)[:, :, None]
    rgb = (c_dp[None, None, :] * (1.0 - rad_bg * 0.6) + c_mid[None, None, :] * (rad_bg * 0.6)) * (1.0 + brush[:, :, None] * 0.08)
    alpha = np.zeros((size, size), dtype=np.float32)

    if style == "pine":
        # Radiating feathered pine needle sprays (back-to-front layered fronds!)
        n_sprays = 24
        for i in range(n_sprays):
            ang = (2.0 * np.pi * i / n_sprays) + rng.uniform(-0.14, 0.14)
            dist = rng.uniform(0.18, 0.62)
            cx = np.cos(ang) * dist * 0.62
            cy = np.sin(ang) * dist * 0.62
            ca, sa = np.cos(ang), np.sin(ang)
            lx = (xs - cx) * ca + (ys - cy) * sa
            ly = -(xs - cx) * sa + (ys - cy) * ca
            length = rng.uniform(0.28, 0.44)
            width = rng.uniform(0.08, 0.14)
            # Pointed pine-needle cluster silhouette with feathered notch modulation
            u = np.clip((lx + length * 0.35) / max(1e-4, length), 0.0, 1.0)
            env = np.sin(u * np.pi) * (1.0 - 0.25 * u) * width
            feather = 0.72 + 0.28 * np.sin(u * 26.0 + i * 1.7)
            inside = (lx > -length * 0.35) & (lx < length * 0.65) & (np.abs(ly) < env * feather)
            mask = inside.astype(np.float32)
            t_col = np.clip(dist * 1.15 + u * 0.45 + rng.uniform(-0.12, 0.15), 0.0, 1.0)[:, :, None]
            lcol = c_dp[None, None, :] * (1.0 - t_col) + (c_mid[None, None, :] * (1.0 - t_col) + c_hi[None, None, :] * t_col) * t_col
            shade = 0.86 + 0.26 * u
            leaf_rgb = np.clip(lcol * shade[:, :, None], 0.0, 1.0)
            rgb = np.where(mask[:, :, None] > 0.5, leaf_rgb, rgb)
            alpha = np.maximum(alpha, mask)
    elif style == "cherry":
        # Cascading weeping sakura blossom spray (longer lush drooping clusters like mirror-bank-1080p.png!)
        n_blossoms = 30
        for i in range(n_blossoms):
            col_x = rng.uniform(-0.74, 0.74)
            # Heavier dense crown at top (y > 0) trailing into hanging weeping flower tassels downward (y < 0)!
            row_y = rng.uniform(-0.82, 0.76)
            width_env = 0.85 if row_y > 0.0 else (0.85 - 0.35 * (-row_y))
            cx = col_x * width_env
            cy = row_y
            r_b = rng.uniform(0.16, 0.25) * (1.0 - 0.18 * max(0.0, -row_y))
            dx = xs - cx
            dy = ys - cy
            r = np.sqrt(dx * dx + dy * dy)
            th = np.arctan2(dy, dx) + rng.uniform(0.0, 6.28)
            petal_r = r_b * (0.76 + 0.26 * np.cos(th * 5.0))
            mask = np.clip((petal_r - r) / 0.018, 0.0, 1.0)
            t_col = np.clip((row_y + 0.85) / 1.65 + rng.uniform(-0.18, 0.22), 0.0, 1.0)
            base_c = c_dp * (1.0 - t_col) + c_mid * t_col
            if rng.random() > 0.40:
                base_c = base_c * 0.42 + c_hi * 0.58
            center_m = np.clip((r_b * 0.22 - r) / 0.02, 0.0, 1.0)[:, :, None]
            petal_rgb = base_c[None, None, :] * (1.0 - center_m * 0.48) + c_acc[None, None, :] * (center_m * 0.48)
            petal_rgb *= (0.94 + 0.14 * (r / max(1e-4, r_b)))[:, :, None]
            rgb = rgb * (1.0 - mask[:, :, None]) + np.clip(petal_rgb, 0.0, 1.0) * mask[:, :, None]
            alpha = np.maximum(alpha, mask)
    else:
        # Broadleaf / Sunlit painterly storybook cluster: 30 lush fuller overlapping pointed leaves!
        n_leaves = 30
        for i in range(n_leaves):
            layer = i / float(n_leaves)
            ring = 0.14 + 0.60 * (layer ** 0.70)
            ang = i * 2.39996 + rng.uniform(-0.20, 0.20)
            cx = np.cos(ang) * ring * rng.uniform(0.75, 1.04)
            cy = np.sin(ang) * ring * rng.uniform(0.75, 1.04)
            leaf_ang = ang + rng.uniform(-0.50, 0.50)
            ca, sa = np.cos(leaf_ang), np.sin(leaf_ang)
            lx = (xs - cx) * ca + (ys - cy) * sa
            ly = -(xs - cx) * sa + (ys - cy) * ca
            lrx = rng.uniform(0.21, 0.31)
            lry = lrx * rng.uniform(0.58, 0.76)
            nx = lx / lrx
            ny = ly / (lry * np.clip(1.05 - 0.35 * nx, 0.4, 1.25))
            d = np.sqrt(nx * nx + ny * ny)
            mask = np.clip((1.0 - d) / 0.06, 0.0, 1.0)

            if layer < 0.34:
                lc = c_dp * 0.65 + c_mid * 0.35
            elif layer < 0.70:
                lc = c_mid * 0.75 + c_hi * 0.25
            else:
                lc = c_hi * 0.65 + c_acc * 0.35
            lc = lc * rng.uniform(0.92, 1.10)
            vein = np.exp(-((ny / 0.10) ** 2)) * 0.10
            tip_sun = np.clip((nx + 0.3) * 0.6, 0.0, 1.0) * 0.20
            leaf_rgb = np.clip(lc[None, None, :] * (0.94 + tip_sun[:, :, None] + vein[:, :, None]), 0.0, 1.0)
            rgb = rgb * (1.0 - mask[:, :, None]) + leaf_rgb * mask[:, :, None]
            alpha = np.maximum(alpha, mask)

    # Apply subtle painterly brush grain over leaves
    rgb = np.clip(rgb * (1.0 + brush[:, :, None] * 0.06), 0.0, 1.0)
    rgba = np.zeros((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = rgb
    rgba[:, :, 3] = np.clip(alpha, 0.0, 1.0)
    return array_to_blender_image(name, rgba)


# =============================================================================
# 3. Shared Architectural & Prop Hand-Painted Trim Sheets (Low Draw Calls!)
# =============================================================================


def _fill_tile_stucco(h, w, base_hex="#F7F0DF", warm_hex="#EADBC2", seed=101):
    c0, c1 = hex_rgb(base_hex), hex_rgb(warm_hex)
    n = fbm_2d(h, w, 6, 6, octaves=3, seed=seed)
    brush = painterly_brush_field(h, w, 12, 10, seed=seed + 7)
    v = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    # Subtle warm AO near bottom & top eaves
    ao = 0.88 + 0.12 * np.sin(v * np.pi)
    t = np.clip(n, 0.0, 1.0)[:, :, None]
    rgb = (c0[None, None, :] * (1.0 - t * 0.45) + c1[None, None, :] * (t * 0.45)) * ao[:, :, None]
    return np.clip(rgb * (1.0 + brush[:, :, None] * 0.06), 0.0, 1.0)


def _fill_tile_roof(h, w, main_hex="#2F66AD", hi_hex="#5595DC", dk_hex="#1D3E73", seed=103):
    """Layered scalloped storybook roof shingles with per-tile shade variation."""
    c_m, c_h, c_d = hex_rgb(main_hex), hex_rgb(hi_hex), hex_rgb(dk_hex)
    rows, cols = 8, 8
    y = np.linspace(0.0, rows, h, endpoint=False, dtype=np.float32)[:, None]
    x = np.linspace(0.0, cols, w, endpoint=False, dtype=np.float32)[None, :]
    ri = np.floor(y).astype(np.int32)
    # Stagger alternate tile rows
    x_st = x + (ri % 2) * 0.5
    ci = np.floor(x_st).astype(np.int32)
    fy = y - ri
    fx = x_st - ci

    # Per-tile painterly variation
    tile_var = _hash2d(ci % cols, ri % rows, seed)
    rgb = c_m[None, None, :] * (0.86 + 0.28 * tile_var[:, :, None])
    # Sunlit bottom rounded edge + dark overlap shadow under previous row
    scallop = np.sqrt((fx - 0.5) ** 2 + np.maximum(0.0, 0.35 - fy) ** 2)
    edge_hi = np.clip(1.0 - np.abs(fy - 0.14) / 0.14, 0.0, 1.0) * 0.32
    top_sh = np.clip((fy - 0.80) / 0.20, 0.0, 1.0) * 0.45
    seam = np.clip(1.0 - np.minimum(fx, 1.0 - fx) / 0.08, 0.0, 1.0) * 0.30
    rgb = rgb * (1.0 - top_sh[:, :, None] - seam[:, :, None]) + c_h[None, None, :] * edge_hi[:, :, None]
    rgb = np.where(scallop[:, :, None] > 0.52, rgb * 0.88 + c_d[None, None, :] * 0.12, rgb)
    brush = painterly_brush_field(h, w, 12, 12, seed=seed + 17)
    return np.clip(rgb * (1.0 + brush[:, :, None] * 0.06), 0.0, 1.0)


def _fill_tile_wood(h, w, dark_hex="#5A3620", mid_hex="#8B5A38", hi_hex="#B57D4F", planks=5, seed=107):
    """Hand-painted wood planks with grain streaks & subtle plank seams."""
    c0, c1, c2 = hex_rgb(dark_hex), hex_rgb(mid_hex), hex_rgb(hi_hex)
    y = np.linspace(0.0, planks, h, endpoint=False, dtype=np.float32)[:, None]
    pi = np.floor(y).astype(np.int32)
    fy = y - pi
    grain = fbm_2d(h, w, planks * 4, 3, octaves=3, seed=seed)
    pvar = _hash2d(np.zeros_like(pi), pi, seed + 5)
    t = np.clip(0.35 + 0.45 * grain + 0.20 * pvar, 0.0, 1.0)[:, :, None]
    rgb = c0[None, None, :] * (1.0 - t) + c1[None, None, :] * t
    hi_m = np.clip((grain - 0.65) / 0.25, 0.0, 1.0)[:, :, None] * 0.35
    rgb = rgb * (1.0 - hi_m) + c2[None, None, :] * hi_m
    seam = np.clip(1.0 - np.minimum(fy, 1.0 - fy) / 0.07, 0.0, 1.0)[:, :, None] * 0.48
    rgb = rgb * (1.0 - seam) + (c0 * 0.4)[None, None, :] * seam
    return np.clip(rgb, 0.0, 1.0)


def _fill_tile_stone(h, w, stone_hex="#9299A6", mortar_hex="#545A66", moss_hex="#5B9460", rows=6, cols=4, seed=113):
    """Hand-painted dressed ashlar / cobblestone masonry with mortar & gentle moss."""
    cs, cm, cmo = hex_rgb(stone_hex), hex_rgb(mortar_hex), hex_rgb(moss_hex)
    y = np.linspace(0.0, rows, h, endpoint=False, dtype=np.float32)[:, None]
    x = np.linspace(0.0, cols, w, endpoint=False, dtype=np.float32)[None, :]
    ri = np.floor(y).astype(np.int32)
    xs = x + (ri % 2) * 0.5
    ci = np.floor(xs).astype(np.int32)
    fy = y - ri
    fx = xs - ci
    bvar = _hash2d(ci % cols, ri % rows, seed)
    brush = painterly_brush_field(h, w, 10, 10, seed=seed + 11)
    rgb = cs[None, None, :] * (0.82 + 0.34 * bvar[:, :, None]) * (1.0 + brush[:, :, None] * 0.08)
    # Bevel highlight on top edge of each block, dark mortar groove
    top_bevel = np.clip(1.0 - np.abs(fy - 0.86) / 0.10, 0.0, 1.0)[:, :, None] * 0.14
    rgb += top_bevel
    mortar_y = np.clip(1.0 - np.minimum(fy, 1.0 - fy) / 0.08, 0.0, 1.0)
    mortar_x = np.clip(1.0 - np.minimum(fx, 1.0 - fx) / 0.06, 0.0, 1.0)
    mortar = np.maximum(mortar_y, mortar_x)[:, :, None]
    rgb = rgb * (1.0 - mortar * 0.72) + cm[None, None, :] * (mortar * 0.72)
    # Subtle moss in joints
    mn = fbm_2d(h, w, 5, 5, octaves=2, seed=seed + 43)
    mmask = (mortar[:, :, 0] * np.clip((mn - 0.54) / 0.18, 0.0, 1.0))[:, :, None] * 0.65
    rgb = rgb * (1.0 - mmask) + cmo[None, None, :] * mmask
    return np.clip(rgb, 0.0, 1.0)


def _fill_tile_solid_painted(h, w, col_a, col_b, seed=127):
    ca, cb = hex_rgb(col_a), hex_rgb(col_b)
    v = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None, None]
    brush = painterly_brush_field(h, w, 10, 10, seed=seed)[:, :, None]
    rgb = ca[None, None, :] * (1.0 - v) + cb[None, None, :] * v
    return np.clip(rgb * (1.0 + brush * 0.09), 0.0, 1.0)


# UV Atlas Rects for 4x2 Trim Sheets:
# Row 0 (bottom, V=0.0..0.5), Row 1 (top, V=0.5..1.0); Cols 0..3 (U=0..0.25, 0.25..0.5, 0.5..0.75, 0.75..1.0)
# Slight 0.012 inset avoids mipmap bleed across adjacent trim cells!
def atlas_rect(col, row, cols=4, rows=2, pad=0.012):
    u0 = col / float(cols) + pad
    u1 = (col + 1) / float(cols) - pad
    v0 = row / float(rows) + pad
    v1 = (row + 1) / float(rows) - pad
    return (u0, v0, u1, v1)


TOWN_TRIM_UV = {
    "stucco": atlas_rect(0, 1),
    "roof_blue": atlas_rect(1, 1),
    "roof_terra": atlas_rect(2, 1),
    "timber": atlas_rect(3, 1),
    "stone": atlas_rect(0, 0),
    "porch_wood": atlas_rect(1, 0),
    "flower_leaf": atlas_rect(2, 0),
    "brass_door": atlas_rect(3, 0),
}


def make_town_trim_sheet(name="Tex_TownTrim", size=512):
    """4x2 hand-painted architectural trim sheet for Bellwind Town houses & props."""
    h, w = size // 2, size
    ch, cw = h // 2, w // 4  # 128x128 per cell
    canvas = np.zeros((h, w, 3), dtype=np.float32)

    # Top row (row 1: y = ch..h)
    canvas[ch:h, 0:cw] = _fill_tile_stucco(ch, cw, "#FAF3E3", "#E8D7B8", seed=201)
    canvas[ch:h, cw : 2 * cw] = _fill_tile_roof(ch, cw, "#2C63A8", "#5FA1EB", "#1B3B6B", seed=202)
    canvas[ch:h, 2 * cw : 3 * cw] = _fill_tile_roof(ch, cw, "#CC6345", "#F08C68", "#8C3B26", seed=203)
    canvas[ch:h, 3 * cw : w] = _fill_tile_wood(ch, cw, "#4D2E1B", "#73462A", "#9E6642", planks=4, seed=204)

    # Bottom row (row 0: y = 0..ch)
    canvas[0:ch, 0:cw] = _fill_tile_stone(ch, cw, "#9AA1AE", "#5A606D", "#5E9A62", rows=5, cols=4, seed=205)
    canvas[0:ch, cw : 2 * cw] = _fill_tile_wood(ch, cw, "#7D5030", "#AC7548", "#CFA070", planks=6, seed=206)
    # Flower box foliage with bright rose blossoms
    fl = make_foliage_tex("_tmp_fl", "#7AD058", "#42984A", "#246438", blossom_hex="#FF6F91", seed=207, size=ch)
    px = np.array(fl.pixels[:], dtype=np.float32).reshape(ch, ch, 4)[:, :, :3]
    bpy.data.images.remove(fl)
    canvas[0:ch, 2 * cw : 3 * cw] = px
    canvas[0:ch, 3 * cw : w] = _fill_tile_solid_painted(ch, cw, "#B8862D", "#FAD46B", seed=208)

    return array_to_blender_image(name, _make_rgba(canvas))


CASTLE_TRIM_UV = {
    "limestone": atlas_rect(0, 1),
    "roof_slate": atlas_rect(1, 1),
    "arch_trim": atlas_rect(2, 1),
    "banner_crimson": atlas_rect(3, 1),
    "dark_stone": atlas_rect(0, 0),
    "oak_gate": atlas_rect(1, 0),
    "gold_crest": atlas_rect(2, 0),
    "iron_dark": atlas_rect(3, 0),
}


def make_castle_trim_sheet(name="Tex_CastleTrim", size=512):
    """4x2 hand-painted castle masonry, spire shingles, crimson banners & gilded crests."""
    h, w = size // 2, size
    ch, cw = h // 2, w // 4
    canvas = np.zeros((h, w, 3), dtype=np.float32)

    canvas[ch:h, 0:cw] = _fill_tile_stone(ch, cw, "#E2DEC9", "#A8A392", "#78A670", rows=6, cols=4, seed=301)
    canvas[ch:h, cw : 2 * cw] = _fill_tile_roof(ch, cw, "#2A5A9C", "#5B9AE0", "#1A3866", seed=302)
    canvas[ch:h, 2 * cw : 3 * cw] = _fill_tile_stucco(ch, cw, "#F2ECE0", "#D1C8B4", seed=303)
    # Heraldic crimson banner with gold stripe
    ban = _fill_tile_solid_painted(ch, cw, "#8C1D32", "#D9384F", seed=304)
    ban[:, cw // 2 - 6 : cw // 2 + 6] = hex_rgb("#F5C451")
    canvas[ch:h, 3 * cw : w] = ban

    canvas[0:ch, 0:cw] = _fill_tile_stone(ch, cw, "#7D8596", "#484F5E", "#4E825E", rows=5, cols=3, seed=305)
    canvas[0:ch, cw : 2 * cw] = _fill_tile_wood(ch, cw, "#3E2416", "#633B24", "#8A5636", planks=5, seed=306)
    canvas[0:ch, 2 * cw : 3 * cw] = _fill_tile_solid_painted(ch, cw, "#C48E2B", "#FFE078", seed=307)
    canvas[0:ch, 3 * cw : w] = _fill_tile_solid_painted(ch, cw, "#252B36", "#4B5669", seed=308)

    return array_to_blender_image(name, _make_rgba(canvas))


BOAT_TRIM_UV = {
    "hull_wood": atlas_rect(0, 1),
    "hull_teal": atlas_rect(1, 1),
    "sail_emblem": atlas_rect(2, 1),
    "sail_plain": atlas_rect(3, 1),
    "keel_dark": atlas_rect(0, 0),
    "deck_wood": atlas_rect(1, 0),
    "gold_trim": atlas_rect(2, 0),
    "rope_brass": atlas_rect(3, 0),
}


def make_boat_trim_sheet(name="Tex_BoatTrim", size=512):
    """
    4x2 hand-painted Hero Twin-Masted Sailboat atlas matching quay-ship-1080p.png:
      - Row 1: oak hull planks, teal-azure upper sheer planks, cream main sail w/ rising sun & waves emblem + teal/gold border, plain trimmed mizzen sail
      - Row 0: dark keel/mast timber, warm deck boards, brushed gold stripe, rope rigging & bronze
    """
    h, w = size // 2, size
    ch, cw = h // 2, w // 4
    canvas = np.zeros((h, w, 3), dtype=np.float32)

    # Row 1 Col 0: warm oak lower hull planks
    canvas[ch:h, 0:cw] = _fill_tile_wood(ch, cw, "#5C351E", "#8F5432", "#BA7649", planks=6, seed=401)
    # Row 1 Col 1: teal-azure painted upper hull sheer planks (quay-ship-1080p.png!)
    canvas[ch:h, cw : 2 * cw] = _fill_tile_wood(ch, cw, "#124E66", "#1F7894", "#3FA6BE", planks=4, seed=402)

    def _make_trimmed_sail(with_emblem=True):
        sail = _fill_tile_stucco(ch, cw, "#FCF7EA", "#EADBC0", seed=403)
        for ry in range(18, ch, 26):
            sail[ry : ry + 2, :] *= 0.90
        yy = np.linspace(-1.0, 1.0, ch, dtype=np.float32)[:, None]
        xx = np.linspace(-1.0, 1.0, cw, dtype=np.float32)[None, :]
        # Crisp teal outer border + golden inner piping (quay-ship-1080p.png!)
        edge_d = np.maximum(np.abs(xx), np.abs(yy))
        teal_m = (edge_d > 0.84).astype(np.float32)[:, :, None]
        gold_m = ((edge_d > 0.77) & (edge_d <= 0.84)).astype(np.float32)[:, :, None]
        sail = sail * (1.0 - teal_m) + hex_rgb("#1E7B8C")[None, None, :] * teal_m
        sail = sail * (1.0 - gold_m) + hex_rgb("#E8B442")[None, None, :] * gold_m
        if with_emblem:
            # Bold sunset orange rising sun over twin turquoise waves emblem!
            r_sun = np.sqrt(xx * xx + (yy - 0.10) ** 2)
            sun_m = ((r_sun < 0.34) & (yy > -0.02)).astype(np.float32)[:, :, None]
            sail = sail * (1.0 - sun_m * 0.92) + hex_rgb("#E36A2E")[None, None, :] * (sun_m * 0.92)
            # Twin graceful curving turquoise sea wave bands below sun
            w1 = np.abs((yy + 0.14) - 0.06 * np.cos(xx * 5.0)) < 0.055
            w2 = np.abs((yy + 0.30) - 0.05 * np.cos(xx * 5.0 + 0.4)) < 0.050
            w_mask = ((w1 | w2) & (np.abs(xx) < 0.46)).astype(np.float32)[:, :, None]
            sail = sail * (1.0 - w_mask * 0.92) + hex_rgb("#1A8296")[None, None, :] * (w_mask * 0.92)
        return np.clip(sail, 0.0, 1.0)

    canvas[ch:h, 2 * cw : 3 * cw] = _make_trimmed_sail(with_emblem=True)
    canvas[ch:h, 3 * cw : w] = _make_trimmed_sail(with_emblem=False)

    # Row 0
    canvas[0:ch, 0:cw] = _fill_tile_wood(ch, cw, "#3A2112", "#5C351F", "#7D4A2D", planks=4, seed=405)
    canvas[0:ch, cw : 2 * cw] = _fill_tile_wood(ch, cw, "#9E7043", "#CA9B68", "#E3BC8E", planks=8, seed=406)
    canvas[0:ch, 2 * cw : 3 * cw] = _fill_tile_solid_painted(ch, cw, "#C7922E", "#FCDD78", seed=407)
    canvas[0:ch, 3 * cw : w] = _fill_tile_solid_painted(ch, cw, "#9E825A", "#D6BD94", seed=408)

    return array_to_blender_image(name, _make_rgba(canvas))


INTERIOR_TRIM_UV = {
    "walnut": atlas_rect(0, 1),
    "books": atlas_rect(1, 1),
    "rug": atlas_rect(2, 1),
    "hearth_stone": atlas_rect(3, 1),
    "parchment": atlas_rect(0, 0),
    "oak_light": atlas_rect(1, 0),
    "brass": atlas_rect(2, 0),
    "cushion": atlas_rect(3, 0),
}


def make_interior_trim_sheet(name="Tex_InteriorTrim", size=512):
    """4x2 hand-painted cozy interior furniture trim sheet: walnut, book spines, tapestry rug, hearth."""
    h, w = size // 2, size
    ch, cw = h // 2, w // 4
    canvas = np.zeros((h, w, 3), dtype=np.float32)

    canvas[ch:h, 0:cw] = _fill_tile_wood(ch, cw, "#472918", "#6E4126", "#965E3B", planks=5, seed=501)

    # Colorful storybook book spines tile!
    books = np.zeros((ch, cw, 3), dtype=np.float32)
    palette = ["#C93B4B", "#2E6EA6", "#3E8E63", "#D99B38", "#7A4EA6", "#A65233", "#2A8C8C"]
    n_books = 14
    bw = max(1, cw // n_books)
    for bi in range(n_books):
        x0 = bi * bw
        x1 = cw if bi == n_books - 1 else (bi + 1) * bw
        col = hex_rgb(palette[(bi * 3 + 1) % len(palette)])
        books[:, x0:x1] = col[None, None, :] * (0.85 + 0.25 * ((bi * 7 % 5) / 4.0))
        books[:, x0 : min(cw, x0 + 1)] *= 0.45  # spine shadow
        # Gold embossed bands on spines
        books[ch // 4 : ch // 4 + 3, x0 + 1 : max(x0 + 1, x1 - 1)] = hex_rgb("#F5C85B")
        books[(3 * ch) // 4 : (3 * ch) // 4 + 3, x0 + 1 : max(x0 + 1, x1 - 1)] = hex_rgb("#F5C85B")
    canvas[ch:h, cw : 2 * cw] = np.clip(books, 0.0, 1.0)

    # Woven crimson & teal & gold patterned storybook rug
    rug = _fill_tile_solid_painted(ch, cw, "#8F2638", "#BA384C", seed=503)
    yy = np.linspace(-1.0, 1.0, ch, dtype=np.float32)[:, None]
    xx = np.linspace(-1.0, 1.0, cw, dtype=np.float32)[None, :]
    border = (np.maximum(np.abs(xx), np.abs(yy)) > 0.72) & (np.maximum(np.abs(xx), np.abs(yy)) < 0.88)
    diamond = (np.abs(xx) + np.abs(yy)) < 0.48
    rug[border] = hex_rgb("#F0BE52")
    rug[diamond] = hex_rgb("#266D7D")
    inner_d = (np.abs(xx) + np.abs(yy)) < 0.24
    rug[inner_d] = hex_rgb("#F7E6B7")
    canvas[ch:h, 2 * cw : 3 * cw] = rug

    canvas[ch:h, 3 * cw : w] = _fill_tile_stone(ch, cw, "#8C8A86", "#4D4A47", "#6B6860", rows=5, cols=4, seed=504)

    canvas[0:ch, 0:cw] = _fill_tile_stucco(ch, cw, "#FBF2DC", "#E4CFA2", seed=505)
    canvas[0:ch, cw : 2 * cw] = _fill_tile_wood(ch, cw, "#8C5B34", "#BA8250", "#DBA874", planks=5, seed=506)
    canvas[0:ch, 2 * cw : 3 * cw] = _fill_tile_solid_painted(ch, cw, "#C28E2E", "#FAD66E", seed=507)
    canvas[0:ch, 3 * cw : w] = _fill_tile_solid_painted(ch, cw, "#1E7878", "#3AB2A8", seed=508)

    return array_to_blender_image(name, _make_rgba(canvas))


PIER_UV = {
    "deck": atlas_rect(0, 1, cols=2, rows=2),
    "beam": atlas_rect(1, 1, cols=2, rows=2),
    "rope": atlas_rect(0, 0, cols=2, rows=2),
    "iron": atlas_rect(1, 0, cols=2, rows=2),
}


def make_pier_wood_tex(name="Tex_PierWood", size=512):
    """Heavy weathered warm-oak harbor pier timber planks & rope-wrapped bollard trim sheet (2x2)."""
    h, w = size, size
    ch, cw = h // 2, w // 2
    canvas = np.zeros((h, w, 3), dtype=np.float32)
    canvas[ch:h, 0:cw] = _fill_tile_wood(ch, cw, "#4D311E", "#7B5033", "#A6714A", planks=5, seed=601)
    canvas[ch:h, cw:w] = _fill_tile_wood(ch, cw, "#331F13", "#593823", "#784E32", planks=4, seed=602)
    canvas[0:ch, 0:cw] = _fill_tile_wood(ch, cw, "#7D623F", "#B89768", "#DEC292", planks=10, seed=603)
    canvas[0:ch, cw:w] = _fill_tile_solid_painted(ch, cw, "#222730", "#454E5E", seed=604)
    return array_to_blender_image(name, _make_rgba(canvas))


def make_multistop_gradient_tex(name, hex_stops, brush_strength=0.09, seed=711, size=256):
    """Smooth painterly multi-stop vertical gradient texture (v=0 root -> v=1 glowing tip)."""
    stops = [hex_rgb(h) for h in hex_stops]
    n_seg = max(1, len(stops) - 1)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    scaled = np.clip(v * n_seg, 0.0, n_seg - 1e-5)
    idx = np.floor(scaled).astype(np.int32)
    frac = (scaled - idx)[:, :, None]
    rgb = np.zeros((size, size, 3), dtype=np.float32)
    for si in range(n_seg):
        mask = (idx == si)[:, :, None]
        seg_col = stops[si][None, None, :] * (1.0 - frac) + stops[si + 1][None, None, :] * frac
        rgb = np.where(mask, seg_col, rgb)
    strokes = fbm_2d(size, size, 6, 14, octaves=3, seed=seed) - 0.5
    rgb = np.clip(rgb * (1.0 + strokes[:, :, None] * brush_strength * 2.0), 0.0, 1.0)
    return array_to_blender_image(name, _make_rgba(rgb))


def make_flame_card_alpha_tex(name="Tex_BrazierFlameCard", size=256):
    """
    Hand-painted 3-tone leaping anime flame card with clean alpha silhouette.
    Matches glTF-flipped UV so Blender v=1 (bottom) -> v=0 (top) exports Godot UV.y=0 (base) -> 1 (tip)!
    """
    v = np.linspace(1.0, 0.0, size, dtype=np.float32)[:, None]  # row 0 (Blender v=0 top) -> v=1 tip; row H-1 (Blender v=1 bottom) -> v=0 base!
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]  # 0 left -> 1 right

    # Graceful S-curved flame spine & tapered leaping silhouette
    sway = 0.075 * np.sin(v * np.pi * 2.2) * (v ** 0.85)
    turb = (fbm_2d(size, size, 5, 7, octaves=3, seed=819) - 0.5) * 0.14
    dx = np.abs(u - 0.5 + sway + turb * v)
    half_w = (0.42 * (1.0 - v ** 0.92) + 0.03) * np.clip(np.sin(np.clip(v * 1.15, 0.0, 1.0) * np.pi) * 1.25 + 0.15, 0.0, 1.0)
    # Secondary side lick tongues near mid-height
    lick_l = np.exp(-((((u - 0.28) / 0.10) ** 2) + (((v - 0.36) / 0.22) ** 2)))
    lick_r = np.exp(-((((u - 0.72) / 0.10) ** 2) + (((v - 0.42) / 0.24) ** 2)))

    core_mask = np.clip((half_w - dx) / 0.07, 0.0, 1.0)
    top_fade = np.clip((0.96 - v + turb * 0.6) / 0.14, 0.0, 1.0)
    bot_fade = np.clip(v / 0.07, 0.0, 1.0)
    alpha = np.clip(np.maximum(core_mask * top_fade * bot_fade, np.maximum(lick_l, lick_r) * 0.85 * top_fade), 0.0, 1.0)

    c_core = hex_rgb("#FFF9CC")
    c_mid = hex_rgb("#FFAE2B")
    c_tip = hex_rgb("#F23D0F")
    heat = np.clip((1.0 - v * 0.88) * (1.0 - dx * 1.65) + turb * 0.35, 0.0, 1.0)[:, :, None]
    rgb = np.where(
        heat < 0.48,
        c_tip[None, None, :] * (1.0 - heat / 0.48) + c_mid[None, None, :] * (heat / 0.48),
        c_mid[None, None, :] * (1.0 - (heat - 0.48) / 0.52) + c_core[None, None, :] * ((heat - 0.48) / 0.52),
    )
    rgba = np.zeros((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    rgba[:, :, 3] = alpha
    return array_to_blender_image(name, rgba)


def make_awning_stripe_tex(name="Tex_MarketAwning", col_a="#2468AD", col_b="#FBF4E0", stripes=8, seed=901, size=256):
    """Hand-painted storybook striped market awning canvas with subtle cloth weave & sunlit fold shading."""
    ca = hex_rgb(col_a)
    cb = hex_rgb(col_b)
    v = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, dtype=np.float32)[None, :]
    stripe_idx = np.floor(u * stripes).astype(np.int32)
    is_a = ((stripe_idx % 2) == 0)[:, :, None]
    rgb = np.where(is_a, ca[None, None, :], cb[None, None, :])
    # Soft vertical sunlit drape folds + painterly fabric weave
    fold = 0.08 * np.sin(u * stripes * np.pi * 2.0)
    weave = (fbm_2d(size, size, 12, 12, octaves=3, seed=seed) - 0.5) * 0.14
    sun_grad = 0.88 + 0.18 * v
    rgb = np.clip(rgb * (sun_grad[:, :, None] + fold[:, :, None] + weave[:, :, None]), 0.0, 1.0)
    # Subtle warm gold-ochre hem accent along bottom edge (v < 0.08)
    hem = (v < 0.075)[:, :, None]
    rgb = np.where(hem, hex_rgb("#E8B954")[None, None, :] * 0.92 + rgb * 0.08, rgb)
    return array_to_blender_image(name, _make_rgba(rgb))


def make_warm_oak_tex(name="Tex_WarmOak", dark_hex="#694124", mid_hex="#A87040", hi_hex="#D9AA72", seed=902, size=256):
    """Warm sunlit honey-oak timber plank texture with subtle grain & soft beveled board seams."""
    canvas = _fill_tile_wood(size, size, dark_hex, mid_hex, hi_hex, planks=6, seed=seed)
    return array_to_blender_image(name, _make_rgba(canvas))
