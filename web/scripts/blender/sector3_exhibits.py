"""Refined Sector III (3.1–3.9) fine-detail interactive Blender 5.0 station exhibits.

Designed for maximum visual clarity, sculpted mechanical craft, zero geometry clipping,
and instant pedagogical legibility from the docked ship camera on desktop and mobile.
"""

from math import atan2, cos, pi, sin
import numpy as np


def _build_glyph_six(kit, color: str, center, scale: float = 1.0, static: bool = False):
    """Smooth high-segment sculpted asymmetric '6' neon tube glyph so 180-deg flip to '9' is instant."""
    cx, cy, cz = center
    s = scale
    # Smooth upper hook + circular lower bowl (22 points -> silky curve, zero jagged segments)
    hook = [
        (0.28 * s, 0.0, 0.54 * s),
        (0.14 * s, 0.0, 0.62 * s),
        (-0.04 * s, 0.0, 0.60 * s),
        (-0.20 * s, 0.0, 0.46 * s),
        (-0.29 * s, 0.0, 0.24 * s),
        (-0.31 * s, 0.0, 0.00 * s),
    ]
    bowl_r = 0.30 * s
    bowl_cz = -0.18 * s
    bowl = [
        (bowl_r * cos(a), 0.0, bowl_cz + bowl_r * sin(a))
        for a in np.linspace(pi, -pi, 17)
    ]
    pts = hook + bowl
    tube = kit.path("Glyph 6", color, pts, 0.068 * s, False, sides=12)
    tip = kit.bead("Glyph marker", "amber" if color == "cyan" else "white", (0.28 * s, 0.0, 0.54 * s), 0.092 * s, False)
    obj = kit.moving_mesh([tube, tip])
    obj.location = (cx, cy, cz)
    if static:
        kit.static.append(obj)
    return obj


def augmentation(Lesson):
    """3.1 镜像棱镜增殖舱: 原样本 vs 平移旋转 vs 光照裁切 vs 语义翻转(保留外围参照6对比中心9!)."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("Prism augmentation bay", (0, 0.48, 0.14), (8.04, 3.88, 0.28))
    kit.ring("Central prism pedestal", "rail", (0, 0.46, 0.36), 1.06, 0.044, True, major_seg=28, minor_seg=8)
    kit.pedestal_tower("Core plinth", (0, 0.46, 0.30), 0.46, 0.34, "cyan")

    mirror_pos = [(-2.62, -0.26), (-1.40, 1.32), (1.40, 1.32), (2.62, -0.26)]
    for mx, my in mirror_pos:
        kit.pedestal_tower("Prism stand", (mx, my, 0.30), 0.34, 0.32, "rail")
        kit.ring("Prism frame", "slate", (mx, my, 1.24), 0.62, 0.036, True, major_seg=24, minor_seg=8,
                 rot=(pi / 2, 0, atan2(-my + 0.46, -mx)))
        kit.line("Optical ray", "cyan", (0, 0.46, 0.62), (mx, my, 0.62), 0.024)

    center_glyph = _build_glyph_six(kit, "cyan", (0, 0.46, 1.32), scale=1.06, static=False)
    valid_ring = kit.ring("Label valid halo", "mint", (0, 0.46, 1.32), 0.88, 0.046, False, major_seg=28, minor_seg=8, rot=(pi / 2, 0, 0))
    corrupt_ring = kit.ring("Label corrupt alert", "rose", (0, 0.46, 1.32), 0.94, 0.058, False, major_seg=28, minor_seg=8, rot=(pi / 2, 0, 0))

    clones = [
        _build_glyph_six(kit, col, (mx, my, 1.24), scale=0.72, static=False)
        for (mx, my), col in zip(mirror_pos, ("mint", "amber", "cyan", "white"))
    ]
    crop_frames = []
    for (mx, my) in mirror_pos:
        pts = [(-0.46, 0, -0.46), (0.46, 0, -0.46), (0.46, 0, 0.46), (-0.46, 0, 0.46), (-0.46, 0, -0.46)]
        frame = kit.moving_mesh([kit.line("Crop gate", "amber", a, b, 0.036, False, sides=8) for a, b in zip(pts, pts[1:])])
        frame.location = (mx, my - 0.14, 1.24)
        crop_frames.append(frame)

    for mode in range(4):
        if mode == 3:
            kit.key(center_glyph, "rotation_euler", mode, [(0, (0, 0, 0)), (0.45, (0, pi, 0)), (1, (0, pi, 0))])
        elif mode == 1:
            kit.key(center_glyph, "rotation_euler", mode, [(0, (0, -0.22, 0)), (0.5, (0, 0.22, 0)), (1, (0, -0.22, 0))])
        else:
            kit.key(center_glyph, "rotation_euler", mode, [(0, (0, 0, 0)), (1, (0, 0, 0))])
        kit.visibility(valid_ring, mode, mode in (0, 1, 2))
        kit.visibility(corrupt_ring, mode, mode == 3)

        for idx, (clone, (mx, my)) in enumerate(zip(clones, mirror_pos)):
            if mode == 0:
                kit.visibility(clone, mode, False)
                kit.key(clone, "location", mode, [(0, (mx, my, 1.24)), (1, (mx, my, 1.24))])
                kit.key(clone, "rotation_euler", mode, [(0, (0, 0, 0)), (1, (0, 0, 0))])
            elif mode == 1:
                ang = (-0.34, -0.18, 0.20, 0.35)[idx]
                dx = (-0.16, 0.14, -0.14, 0.16)[idx]
                kit.key(clone, "scale", mode, [(0, (0.3, 0.3, 0.3)), (0.42, (1, 1, 1)), (1, (1, 1, 1))])
                kit.key(clone, "location", mode, [(0, (0, 0.46, 1.30)), (0.45, (mx, my, 1.24)), (0.85, (mx + dx, my, 1.32)), (1, (mx + dx, my, 1.32))])
                kit.key(clone, "rotation_euler", mode, [(0, (0, 0, 0)), (0.65, (0, ang, 0)), (1, (0, ang, 0))])
            elif mode == 2:
                sc = (0.78, 1.14, 0.84, 1.12)[idx]
                kit.key(clone, "scale", mode, [(0, (0.65, 0.65, 0.65)), (0.52, (sc, sc, sc)), (1, (sc, sc, sc))])
                kit.key(clone, "location", mode, [(0, (mx, my, 1.24)), (0.52, (mx, my, 1.14 + (idx % 2) * 0.24)), (1, (mx, my, 1.14 + (idx % 2) * 0.24))])
                kit.key(clone, "rotation_euler", mode, [(0, (0, 0, 0)), (1, (0, 0, 0))])
            else:
                # Keep all 4 outer '6' glyphs clearly upright as reference so center 6->9 corruption is unmistakable!
                kit.key(clone, "scale", mode, [(0, (0.88, 0.88, 0.88)), (1, (0.88, 0.88, 0.88))])
                kit.key(clone, "location", mode, [(0, (mx, my, 1.24)), (1, (mx, my, 1.24))])
                kit.key(clone, "rotation_euler", mode, [(0, (0, 0, 0)), (1, (0, 0, 0))])

        for idx, frame in enumerate(crop_frames):
            if mode == 2:
                ox = (-0.16, 0.16, -0.14, 0.14)[idx]
                kit.key(frame, "scale", mode, [(0, (0.001,)*3), (0.35, (0.86, 0.86, 0.86)), (1, (0.86, 0.86, 0.86))])
                kit.key(frame, "location", mode, [(0, (mirror_pos[idx][0] - ox, mirror_pos[idx][1] - 0.14, 1.24)),
                                                  (0.75, (mirror_pos[idx][0] + ox, mirror_pos[idx][1] - 0.14, 1.32)),
                                                  (1, (mirror_pos[idx][0] + ox, mirror_pos[idx][1] - 0.14, 1.32))])
            else:
                kit.visibility(frame, mode, False)
    return kit


def hard_samples(Lesson):
    """3.2 暗物质靶场核心: 放大雕塑化难例靶场 + 易/难样本权重柱对比 + 激光聚焦 + 脏标签隔离笼."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("Hard sample crucible", (0, 0.48, 0.14), (8.06, 3.88, 0.28))

    # Bold overhead twin-rail laser gantry arch
    kit.path("Laser gantry front", "slate", [(-3.45, 1.45, 0.30), (-3.45, 1.45, 2.48), (3.45, 1.45, 2.48), (3.45, 1.45, 0.30)], 0.082)
    kit.line("Gantry bronze spine", "rail", (-3.45, 1.45, 2.58), (3.45, 1.45, 2.58), 0.042)
    emitters = [(-1.85, 1.45, 2.42), (0.0, 1.45, 2.42), (1.85, 1.45, 2.42)]
    for ex, ey, ez in emitters:
        kit.disc("Emitter turret", "rail", (ex, ey, ez), 0.28, 0.22, True, sides=18)
        kit.disc("Emitter lens", "amber", (ex, ey, ez - 0.12), 0.15, 0.08, True, sides=16)

    # Bold easy-sample clusters on left (cyan) and right (amber) with animated weight gauge columns
    easy_pts = [
        (-3.00, -0.58, "cyan"), (-2.68, 0.85, "cyan"),
        (3.00, -0.58, "amber"), (2.68, 0.85, "amber"),
    ]
    easy_bars = []
    for x, y, col in easy_pts:
        kit.disc("Easy socket", "slate", (x, y, 0.34), 0.28, 0.10, True, sides=16)
        kit.bead("Easy sample", col, (x, y, 0.62), 0.22)
        easy_bars.append((kit.box("Easy weight", col, (x, y, 0.9), (0.28, 0.28, 0.6), False), x, y))

    # 3 Bold elevated Hard Boundary Samples along the margin (white cores + large glowing amber weight collars)
    hard_pts = [(-0.56, -0.52, 0.92), (0.48, 0.42, 1.04), (-0.42, 1.15, 0.92)]
    hard_halos = []
    hard_bars = []
    for hx, hy, hz in hard_pts:
        kit.pedestal_tower("Hard sample plinth", (hx, hy, 0.30), 0.26, hz - 0.50, "rail")
        kit.bead("Hard sample", "white", (hx, hy, hz), 0.26)
        hard_halos.append(kit.ring("Hard weight halo", "amber", (hx, hy, hz), 0.44, 0.056, False, major_seg=22, minor_seg=8))
        hard_bars.append((kit.box("Hard weight col", "amber", (hx, hy - 0.36, 0.8), (0.24, 0.24, 0.8), False), hx, hy - 0.36))

    # Prominent Crimson Dirty-Label Outlier Crystal deep inside left cluster
    dirty_pos = (-2.05, 0.12, 0.96)
    kit.disc("Outlier socket", "slate", (-2.05, 0.12, 0.34), 0.32, 0.10, True, sides=16)
    dirty_orb = kit.bead("Dirty label outlier", "rose", dirty_pos, 0.30, False)
    quarantine_cage = kit.moving_mesh([
        kit.ring("Quarantine ring lo", "cyan", (-2.05, 0.12, 0.56), 0.48, 0.044, False, major_seg=20, minor_seg=8),
        kit.ring("Quarantine ring hi", "cyan", (-2.05, 0.12, 1.18), 0.48, 0.044, False, major_seg=20, minor_seg=8),
        kit.line("Cage bar 1", "cyan", (-2.50, 0.12, 0.56), (-2.50, 0.12, 1.18), 0.032, False, sides=8),
        kit.line("Cage bar 2", "cyan", (-1.60, 0.12, 0.56), (-1.60, 0.12, 1.18), 0.032, False, sides=8),
        kit.line("Cage bar 3", "cyan", (-2.05, -0.34, 0.56), (-2.05, -0.34, 1.18), 0.032, False, sides=8),
        kit.line("Cage bar 4", "cyan", (-2.05, 0.58, 0.56), (-2.05, 0.58, 1.18), 0.032, False, sides=8),
    ])

    # Tall Decision Boundary Laser Wall (mint crisp vs crimson warped wedge)
    clean_wall = kit.box("Clean boundary", "mint", (0.0, 0.38, 1.06), (0.10, 3.15, 1.44), False)
    warped_wall = kit.moving_mesh([
        kit.path("Warped boundary", "rose",
                 [(0.05, -1.10, z), (-1.05, -0.45, z), (-2.28, 0.12, z), (-1.00, 0.72, z), (0.05, 1.50, z)],
                 0.068, False, sides=10)
        for z in (0.58, 1.02, 1.46)
    ])

    # Thick unmistakable targeting laser beams
    uniform_beams = kit.moving_mesh([
        kit.line("Uniform beam", "cyan", emitters[i % 3], (p[0], p[1], 0.62), 0.042, False, sides=8)
        for i, p in enumerate(easy_pts)
    ] + [
        kit.line("Uniform hard", "cyan", emitters[i], hp, 0.042, False, sides=8)
        for i, hp in enumerate(hard_pts)
    ])
    hard_beams = kit.moving_mesh([
        kit.line("Hard focus beam", "amber", em, hp, 0.078, False, sides=10)
        for em, hp in zip(emitters, hard_pts)
    ])
    dirty_beams = kit.moving_mesh([
        kit.line("Dirty lock beam", "rose", em, dirty_pos, 0.086, False, sides=10)
        for em in emitters
    ])

    for mode in range(4):
        kit.visibility(uniform_beams, mode, mode == 0)
        kit.visibility(hard_beams, mode, mode in (1, 3))
        kit.visibility(dirty_beams, mode, mode == 2)
        kit.visibility(warped_wall, mode, mode == 2)
        kit.visibility(quarantine_cage, mode, mode == 3)

        # Easy sample weight bars: tall in mode 0 (uniform), suppressed short in modes 1 & 3 (Focal!)
        easy_h = (0.95, 0.18, 0.24, 0.18)[mode]
        for bar, bx, by in easy_bars:
            kit.key(bar, "scale", mode, [(0, (0.28, 0.28, 0.55)), (0.6, (0.28, 0.28, easy_h)), (1, (0.28, 0.28, easy_h))])
            kit.key(bar, "location", mode, [(0, (bx, by, 0.88)), (0.6, (bx, by, 0.72 + easy_h * 0.5)), (1, (bx, by, 0.72 + easy_h * 0.5))])

        # Hard sample weight bars: medium in mode 0, tall glowing towers in modes 1 & 3!
        hard_h = (0.72, 1.38, 0.42, 1.44)[mode]
        for bar, bx, by in hard_bars:
            kit.key(bar, "scale", mode, [(0, (0.24, 0.24, 0.50)), (0.6, (0.24, 0.24, hard_h)), (1, (0.24, 0.24, hard_h))])
            kit.key(bar, "location", mode, [(0, (bx, by, 0.60)), (0.6, (bx, by, 0.34 + hard_h * 0.5)), (1, (bx, by, 0.34 + hard_h * 0.5))])

        if mode == 2:
            kit.visibility(clean_wall, mode, False)
        elif mode == 0:
            kit.key(clean_wall, "scale", mode, [(0, (0.10, 3.15, 1.32)), (1, (0.10, 3.15, 1.32))])
            kit.key(clean_wall, "rotation_euler", mode, [(0, (0, 0, 0.18)), (0.6, (0, 0, 0.12)), (1, (0, 0, 0.12))])
        else:
            kit.key(clean_wall, "scale", mode, [(0, (0.10, 3.15, 1.32)), (0.6, (0.11, 3.20, 1.50)), (1, (0.11, 3.20, 1.50))])
            kit.key(clean_wall, "rotation_euler", mode, [(0, (0, 0, 0.15 if mode == 1 else -0.18)), (0.62, (0, 0, 0.0)), (1, (0, 0, 0.0))])

        for halo in hard_halos:
            sc = (1.28, 1.28, 1.28) if mode in (1, 3) else (0.58, 0.58, 0.58)
            kit.key(halo, "scale", mode, [(0, (0.72, 0.72, 0.72)), (0.6, sc), (1, sc)])

        if mode == 2:
            kit.key(dirty_orb, "scale", mode, [(0, (1, 1, 1)), (0.55, (1.58, 1.58, 1.58)), (1, (1.58, 1.58, 1.58))])
            kit.key(dirty_orb, "location", mode, [(0, dirty_pos), (0.55, (-2.05, 0.12, 1.26)), (1, (-2.05, 0.12, 1.26))])
        elif mode == 3:
            kit.key(dirty_orb, "scale", mode, [(0, (1.1, 1.1, 1.1)), (0.55, (0.62, 0.62, 0.62)), (1, (0.62, 0.62, 0.62))])
            kit.key(dirty_orb, "location", mode, [(0, dirty_pos), (0.55, (-2.05, 0.12, 0.78)), (1, (-2.05, 0.12, 0.78))])
        else:
            kit.key(dirty_orb, "scale", mode, [(0, (0.76, 0.76, 0.76)), (1, (0.76, 0.76, 0.76))])
            kit.key(dirty_orb, "location", mode, [(0, dirty_pos), (1, dirty_pos)])
    return kit


def early_stopping(Lesson):
    """3.3 时空锚点金库: 曲线严格收束于雕塑级坐标系框架内，绝不悬出边界."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("Chrono vault bench", (0, 0.48, 0.14), (8.08, 3.88, 0.28))

    # Sculpted 3D Graph Rack Frame keeping curves 100% bounded inside [-3.08, +3.08]
    for fx in (-3.22, 3.22):
        kit.line("Graph stanchion", "rail", (fx, 0.92, 0.30), (fx, 0.92, 2.38), 0.056)
        kit.disc("Stanchion cap", "chrome", (fx, 0.92, 2.40), 0.11, 0.06, True, sides=14)
    kit.line("Graph top rail", "slate", (-3.22, 0.92, 2.36), (3.22, 0.92, 2.36), 0.036)
    for gz in (0.85, 1.38, 1.90):
        kit.line("Graph grid", "slate", (-3.16, 0.92, gz), (3.16, 0.92, gz), 0.018)
    kit.line("Epoch axis", "chrome", (-3.20, -0.72, 0.36), (3.20, -0.72, 0.36), 0.032)

    # Refined crimson overfit zone trim on right side (strictly inside bench)
    for hy in (-0.68, 0.55, 1.65):
        kit.line("Hazard stripe", "rose", (0.58, hy, 0.35), (3.18, hy, 0.35), 0.022)
    kit.line("Hazard divider", "rose", (0.58, -0.68, 0.35), (0.58, 1.65, 0.35), 0.028)

    xs = np.linspace(-3.04, 3.04, 29)
    t_norm = (xs + 3.04) / 6.08

    def train_z(t):
        return 0.46 + 1.68 * np.exp(-3.4 * t)

    def val_z(t):
        return 0.62 + 1.50 * np.exp(-4.2 * t) + 1.42 * max(0.0, t - 0.44) ** 2 * 3.0

    train_pts = [(float(x), -0.26, float(train_z(t))) for x, t in zip(xs, t_norm)]
    val_pts = [(float(x), 0.52, float(val_z(t))) for x, t in zip(xs, t_norm)]
    kit.path("Train loss curve", "cyan", train_pts, 0.060)
    kit.path("Validation loss curve", "amber", val_pts[:17], 0.066)
    kit.path("Validation overfit curve", "rose", val_pts[16:], 0.066)

    best_t = 0.52
    best_x = -3.04 + best_t * 6.08
    best_vz = float(val_z(best_t))
    kit.pedestal_tower("Checkpoint vault", (best_x, 0.52, 0.30), 0.38, best_vz - 0.34, "mint")
    kit.ring("Best checkpoint halo", "mint", (best_x, 0.52, best_vz), 0.42, 0.048, True, major_seg=24, minor_seg=8)

    train_probe = kit.bead("Train probe", "cyan", train_pts[0], 0.21, False)
    val_probe = kit.bead("Val probe", "amber", val_pts[0], 0.25, False)
    stop_gate = kit.box("Stop barrier", "rose", (best_x, 0.14, 1.30), (0.075, 2.55, 1.82), False)
    vault_crystal = kit.bead("Saved best weights", "mint", (best_x, 0.52, best_vz + 0.38), 0.27, False)
    rollback_arc = kit.path(
        "Rollback arc", "mint",
        [(best_x + 1.15, 0.52, float(val_z(0.71)) + 0.14),
         (best_x + 0.58, 0.52, float(val_z(0.71)) + 0.64),
         (best_x, 0.52, best_vz + 0.26)],
        0.056, False, sides=10,
    )
    gap_rod = kit.moving_mesh([kit.line("Overfit gap", "rose", (2.86, -0.26, float(train_z(0.97))), (2.86, 0.52, float(val_z(0.97))), 0.060, False)])

    targets = (0.22, 0.97, 0.52, 0.71)
    for mode, t_end in enumerate(targets):
        ts = np.linspace(0.04, t_end, 7)
        t_track = [(-3.04 + float(t) * 6.08, -0.26, float(train_z(t)) + 0.16) for t in ts]
        v_track = [(-3.04 + float(t) * 6.08, 0.52, float(val_z(t)) + 0.18) for t in ts]
        if mode == 3:
            v_track.append((best_x, 0.52, best_vz + 0.24))
            t_track.append((best_x, -0.26, float(train_z(best_t)) + 0.16))
        kit.track(train_probe, mode, t_track)
        kit.track(val_probe, mode, v_track)

        gate_x = -3.04 + t_end * 6.08
        kit.key(stop_gate, "location", mode, [(0, (gate_x, 0.14, 1.30)), (1, (gate_x, 0.14, 1.30))])
        if mode in (0, 3):
            kit.key(stop_gate, "scale", mode, [(0, (0.075, 2.55, 0.001)), (0.58, (0.075, 2.55, 0.001)), (0.74, (0.075, 2.55, 1.82)), (1, (0.075, 2.55, 1.82))])
        else:
            kit.visibility(stop_gate, mode, False)

        if mode in (2, 3):
            kit.key(vault_crystal, "scale", mode, [(0, (0.45, 0.45, 0.45)), (0.62, (1.35, 1.35, 1.35)), (1, (1.35, 1.35, 1.35))])
        else:
            kit.visibility(vault_crystal, mode, False)

        kit.visibility(rollback_arc, mode, mode == 3)
        kit.visibility(gap_rod, mode, mode == 1)
    return kit


def freeze_finetune(Lesson):
    """3.4 冰封主干尖塔: 多肋冰晶锁环主干 vs 活跃金琥珀分类头，强化材质与结构对比."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("Cryo transfer bench", (0, 0.48, 0.14), (8.10, 3.88, 0.28))

    xs = (-2.82, -0.94, 0.94, 2.82)
    kit.line("Feature spine", "chrome", (-3.50, 0.45, 1.34), (3.50, 0.45, 1.34), 0.062)
    cores = []
    cryo_cages = []
    for idx, x in enumerate(xs):
        kit.pedestal_tower(f"Stage mount {idx}", (x, 0.45, 0.30), 0.48, 0.56, "cyan" if idx < 3 else "amber")
        core_col = "ice" if idx < 3 else "amber"
        core = kit.disc(f"Layer core {idx}", core_col, (x, 0.45, 1.34), 0.56, 0.92, False, sides=22)
        core.rotation_euler = (0, pi / 2, 0)
        for dx in (-0.46, 0.46):
            kit.ring(f"Core rim {idx}", "rail" if idx == 3 else "slate", (x + dx, 0.45, 1.34), 0.58, 0.040, True, major_seg=22, minor_seg=8, rot=(0, pi / 2, 0))
        cores.append(core)
        if idx < 3:
            # Multi-ribbed crystalline cryo-lock cage (twin glowing cyan rings + 4 axial fins!)
            cage_parts = [
                kit.ring("Cryo ring L", "cyan", (x - 0.24, 0.45, 1.34), 0.72, 0.056, False, major_seg=22, minor_seg=8, rot=(0, pi / 2, 0)),
                kit.ring("Cryo ring R", "cyan", (x + 0.24, 0.45, 1.34), 0.72, 0.056, False, major_seg=22, minor_seg=8, rot=(0, pi / 2, 0)),
            ]
            for ang in (0, pi / 2, pi, 3 * pi / 2):
                fy = 0.45 + 0.72 * cos(ang)
                fz = 1.34 + 0.72 * sin(ang)
                cage_parts.append(kit.line("Cryo fin", "cyan", (x - 0.32, fy, fz), (x + 0.32, fy, fz), 0.036, False, sides=8))
            cryo_cages.append(kit.moving_mesh(cage_parts))
        else:
            # Energized multi-halo golden rotating crown around the trainable Classifier Head
            head_halo = kit.moving_mesh([
                kit.ring("Head energy halo", "amber", (x, 0.45, 1.34), 0.76, 0.044, False, major_seg=24, minor_seg=8, rot=(0, pi / 2, 0)),
                kit.disc("Head crown lug A", "rail", (x, 0.45 + 0.76, 1.34), 0.065, 0.10, False, sides=10, bevel=False),
                kit.disc("Head crown lug B", "rail", (x, 0.45 - 0.76, 1.34), 0.065, 0.10, False, sides=10, bevel=False),
            ])
            head_halo["linearSpin"] = True

    grad_orb = kit.bead("Gradient pulse", "amber", (3.35, -0.42, 1.34), 0.30, False)
    shock_orb = kit.bead("Destructive shock", "rose", (3.35, -0.42, 1.34), 0.40, False)

    for mode in range(4):
        kit.key(head_halo, "rotation_euler", mode, [(0.0, (0.0, 0.0, 0.0)), (1.0, (2.0 * pi, 0.0, 0.0))])
        frozen_mask = ((True, True, True), (True, True, False), (False, False, False), (False, False, False))[mode]
        for idx, cage in enumerate(cryo_cages):
            orig = tuple(cage.location)
            if frozen_mask[idx]:
                kit.key(cage, "scale", mode, [(0, (1.0, 1.0, 1.0)), (1, (1.0, 1.0, 1.0))])
                kit.key(cage, "location", mode, [(0, orig), (1, orig)])
            else:
                kit.key(cage, "scale", mode, [(0, (1.0, 1.0, 1.0)), (0.30, (1.28, 1.28, 1.28)), (0.42, (0.001, 0.001, 0.001)), (1, (0.001, 0.001, 0.001))])
                kit.key(cage, "location", mode, [(0, orig), (0.35, (orig[0], orig[1], orig[2] + 0.65)), (1, (orig[0], orig[1], orig[2] + 0.65))])

        for idx, core in enumerate(cores):
            if mode == 2 and idx < 2:
                kit.key(core, "rotation_euler", mode, [(0, (0, pi / 2, 0)), (0.55, (0.38, pi / 2 + 0.32, 0.25)), (0.85, (-0.34, pi / 2 - 0.28, -0.22)), (1, (0.30, pi / 2 + 0.26, 0.20))])
                kit.key(core, "scale", mode, [(0, (1, 1, 1)), (1, (1, 1, 1))])
            elif (mode == 0 and idx == 3) or (mode == 1 and idx >= 2) or (mode == 3):
                boost = 1.18 if idx == 3 else (1.12 if idx == 2 else 1.06)
                kit.key(core, "rotation_euler", mode, [(0, (0, pi / 2, 0)), (1, (0, pi / 2, 0))])
                kit.key(core, "scale", mode, [(0, (1, 1, 1)), (0.65, (boost, boost, 1.0)), (1, (1, 1, 1))])
            else:
                kit.key(core, "rotation_euler", mode, [(0, (0, pi / 2, 0)), (1, (0, pi / 2, 0))])
                kit.key(core, "scale", mode, [(0, (1, 1, 1)), (1, (1, 1, 1))])

        if mode == 0:
            kit.visibility(grad_orb, mode, True)
            kit.visibility(shock_orb, mode, False)
            kit.track(grad_orb, mode, [(3.45, -0.44, 1.34), (2.82, -0.44, 1.34), (2.05, -0.44, 1.34), (2.82, -0.44, 1.34)])
        elif mode == 1:
            kit.visibility(grad_orb, mode, True)
            kit.visibility(shock_orb, mode, False)
            kit.track(grad_orb, mode, [(3.45, -0.44, 1.34), (2.82, -0.44, 1.34), (0.94, -0.44, 1.34), (0.94, -0.44, 1.34)])
        elif mode == 2:
            kit.visibility(grad_orb, mode, False)
            kit.visibility(shock_orb, mode, True)
            kit.track(shock_orb, mode, [(3.45, -0.44, 1.34), (0.94, -0.44, 1.34), (-0.94, -0.44, 1.34), (-2.82, -0.44, 1.34)])
        else:
            kit.visibility(shock_orb, mode, False)
            kit.track(grad_orb, mode, [(3.45, -0.44, 1.34), (2.82, -0.44, 1.34), (0.94, -0.44, 1.34), (-0.94, -0.44, 1.34), (-2.82, -0.44, 1.34)])
            kit.key(grad_orb, "scale", mode, [(0, (1.15,)*3), (0.25, (1.0,)*3), (0.50, (0.72,)*3), (0.75, (0.46,)*3), (1.0, (0.28,)*3)])
    return kit


def lora_adapter(Lesson):
    """3.5 低秩旁路反应塔: 冰封大矩阵 W + 低秩旁路 A->r->B + 干净无穿模推理合并 W'=W+BA."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("LoRA reactor bench", (0, 0.48, 0.14), (8.10, 3.88, 0.28))

    kit.pedestal_tower("Input bus", (-3.40, 0.45, 0.30), 0.32, 1.15, "cyan")
    kit.bead("Input x", "cyan", (-3.40, 0.45, 1.62), 0.24, True, ringed=True)
    kit.pedestal_tower("Sum node", (3.40, 0.45, 0.30), 0.34, 1.15, "mint")
    kit.bead("Output sum", "mint", (3.40, 0.45, 1.62), 0.28, True, ringed=True)

    # Massive frozen pretrained matrix W (upper monolith) with engraved d x d matrix grid ribs
    kit.box("Frozen W monolith", "ice", (0.0, 0.92, 1.72), (3.45, 1.05, 1.12), True, bevel=0.08)
    for gx in (-1.20, -0.60, 0.0, 0.60, 1.20):
        kit.line("W col rib", "slate", (gx, 0.39, 1.22), (gx, 0.39, 2.22), 0.020)
    for gz in (1.42, 1.72, 2.02):
        kit.line("W row rib", "slate", (-1.62, 0.39, gz), (1.62, 0.39, gz), 0.020)
    for cx in (-1.35, 0.0, 1.35):
        kit.ring("Cryo clamp", "rail", (cx, 0.92, 1.72), 0.72, 0.052, True, major_seg=22, minor_seg=8, rot=(0, pi / 2, 0))
    kit.line("Main trunk in", "cyan", (-3.16, 0.45, 1.62), (-1.75, 0.92, 1.72), 0.052)
    kit.line("Main trunk out", "cyan", (1.75, 0.92, 1.72), (3.14, 0.45, 1.62), 0.052)

    # Dynamic bypass guide conduits + collars (hide cleanly after merge in mode 3!)
    bypass_guides = kit.moving_mesh([
        kit.path("Bypass guide in", "rail", [(-3.16, 0.45, 1.54), (-2.30, -0.58, 0.72), (-1.68, -0.58, 0.72)], 0.036, False, sides=8),
        kit.path("Bypass guide out", "rail", [(1.68, -0.58, 0.72), (2.30, -0.58, 0.72), (3.14, 0.45, 1.54)], 0.036, False, sides=8),
        kit.ring("Joint collar L", "rail", (-0.64, -0.58, 0.72), 0.34, 0.036, False, major_seg=20, minor_seg=8, rot=(0, pi / 2, 0)),
        kit.ring("Joint collar R", "rail", (0.64, -0.58, 0.72), 0.34, 0.036, False, major_seg=20, minor_seg=8, rot=(0, pi / 2, 0)),
    ])

    mat_a = kit.cone("LoRA A", "violet", (-1.18, -0.58, 0.72), 0.48, 0.16, 1.12, False, sides=20)
    mat_a.rotation_euler = (0, pi / 2, 0)
    mat_b = kit.cone("LoRA B", "amber", (1.18, -0.58, 0.72), 0.16, 0.48, 1.12, False, sides=20)
    mat_b.rotation_euler = (0, pi / 2, 0)
    waist_r = kit.disc("LoRA Rank r", "amber", (0.0, -0.58, 0.72), 0.24, 1.24, False, sides=20)
    waist_r.rotation_euler = (0, pi / 2, 0)

    # Clean glowing emerald-gold merged fusion jacket wrapping W (W' = W + BA, zero clipping!)
    merged_jacket = kit.moving_mesh([
        kit.box("Merged band mid", "mint", (0.0, 0.92, 1.72), (3.58, 1.16, 0.22), False, bevel=0.04),
        kit.box("Merged band top", "amber", (0.0, 0.92, 2.08), (3.54, 1.12, 0.10), False, bevel=0.02),
        kit.box("Merged band bot", "amber", (0.0, 0.92, 1.36), (3.54, 1.12, 0.10), False, bevel=0.02),
    ])

    main_pulse = kit.bead("Main pulse", "cyan", (-3.16, 0.45, 1.62), 0.22, False)
    lora_pulse = kit.bead("LoRA delta pulse", "violet", (-3.16, 0.45, 1.54), 0.24, False)

    rank_scales = (0.38, 0.92, 1.78, 0.92)
    for mode, r_sc in enumerate(rank_scales):
        if mode < 3:
            kit.visibility(bypass_guides, mode, True)
            for obj, ox in ((mat_a, -1.18), (mat_b, 1.18)):
                kit.key(obj, "location", mode, [(0, (ox, -0.58, 0.72)), (1, (ox, -0.58, 0.72))])
                kit.key(obj, "scale", mode, [(0, (1, 1, 1)), (1, (1, 1, 1))])
            kit.key(waist_r, "location", mode, [(0, (0.0, -0.58, 0.72)), (1, (0.0, -0.58, 0.72))])
            kit.key(waist_r, "scale", mode, [(0, (r_sc, r_sc, 1.0)), (1, (r_sc, r_sc, 1.0))])
            kit.visibility(merged_jacket, mode, False)
            kit.track(main_pulse, mode, [(-3.16, 0.45, 1.62), (0.0, 0.92, 1.72), (3.14, 0.45, 1.62)])
            kit.visibility(lora_pulse, mode, True)
            kit.key(lora_pulse, "scale", mode, [(0, (0.68 + 0.32 * r_sc,) * 3), (1, (0.68 + 0.32 * r_sc,) * 3)])
            kit.track(lora_pulse, mode, [(-3.16, 0.45, 1.54), (-1.18, -0.58, 0.72), (0.0, -0.58, 0.72), (1.18, -0.58, 0.72), (3.14, 0.45, 1.54)])
        else:
            # Fast crisp collapse & merge (0 -> 0.26) so 0.30..1.00 shows pure clean W'=W+BA monolith with zero overlap!
            kit.key(bypass_guides, "scale", mode, [(0, (1, 1, 1)), (0.24, (1, 1, 1)), (0.30, (0.001,)*3), (1, (0.001,)*3)])
            for obj, ox in ((mat_a, -1.18), (mat_b, 1.18)):
                kit.key(obj, "location", mode, [(0, (ox, -0.58, 0.72)), (0.26, (ox * 0.4, 0.92, 1.72)), (1, (ox * 0.4, 0.92, 1.72))])
                kit.key(obj, "scale", mode, [(0, (1, 1, 1)), (0.22, (0.4, 0.4, 0.4)), (0.28, (0.001,)*3), (1, (0.001,)*3)])
            kit.key(waist_r, "location", mode, [(0, (0.0, -0.58, 0.72)), (0.26, (0.0, 0.92, 1.72)), (1, (0.0, 0.92, 1.72))])
            kit.key(waist_r, "scale", mode, [(0, (0.92, 0.92, 1.0)), (0.22, (0.4, 0.4, 0.4)), (0.28, (0.001,)*3), (1, (0.001,)*3)])
            kit.key(merged_jacket, "scale", mode, [
                (0, (0.001,)*3), (0.24, (0.001,)*3), (0.34, (1.0, 1.0, 1.0)),
                (0.68, (1.032, 1.045, 1.045)), (1.0, (1.0, 1.0, 1.0)),
            ])
            kit.visibility(lora_pulse, mode, False)
            kit.track(main_pulse, mode, [(-3.16, 0.45, 1.62), (-1.4, 0.92, 1.72), (1.4, 0.92, 1.72), (3.14, 0.45, 1.62)])
    return kit


def multimodal_clip(Lesson):
    """3.6 双子星语义对接站: 大尺度面对面倾角语义对齐星环 + 醒目3x3余弦相似度矩阵塔."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("Twin CLIP observatory", (0, 0.48, 0.14), (8.08, 3.88, 0.28))

    # Left Vision Tower (cyan) & Right Text Tower (violet) — cleanly inside bounds
    kit.pedestal_tower("Vision tower", (-3.22, 0.48, 0.30), 0.42, 1.24, "cyan")
    kit.box("Vision crystal", "cyan", (-3.22, 0.48, 1.74), (0.44, 0.44, 0.44), True, bevel=0.06)
    kit.pedestal_tower("Text tower", (3.22, 0.48, 0.30), 0.42, 1.24, "violet")
    kit.bead("Text crystal", "violet", (3.22, 0.48, 1.74), 0.28, True, ringed=True)

    # Large Face-On Tilted Semantic Alignment Dial (centered x=-0.92, tilted 62 deg toward viewer!)
    cx, cy, cz = -0.92, 0.56, 1.44
    tilt = 1.08  # ~62 deg from horizontal so the circle faces the camera unmistakably!
    kit.pedestal_tower("Dial stand", (cx, cy + 0.18, 0.30), 0.38, 0.42, "rail")
    kit.ring("Semantic dial outer", "rail", (cx, cy, cz), 1.18, 0.056, True, major_seg=32, minor_seg=10, rot=(tilt, 0, 0))
    kit.ring("Semantic dial inner", "slate", (cx, cy, cz), 0.62, 0.030, True, major_seg=24, minor_seg=8, rot=(tilt, 0, 0))

    def on_dial(ang, r=1.08):
        lx = r * cos(ang)
        ly = r * sin(ang) * cos(tilt)
        lz = r * sin(ang) * sin(tilt)
        return (cx + lx, cy + ly, cz + lz)

    # 3 Bold Vision Cubes & 3 Bold Text Orbs
    img_objs = [kit.box(f"Img vec {i}", "cyan", (cx, cy, cz), (0.34, 0.34, 0.34), False) for i in range(3)]
    txt_objs = [kit.bead(f"Txt vec {i}", "violet", (cx, cy, cz), 0.22, False) for i in range(3)]

    pair_angles = [pi / 2, pi / 2 + 2 * pi / 3, pi / 2 + 4 * pi / 3]
    pair_pts = [on_dial(a, 1.04) for a in pair_angles]
    mid_pts = [on_dial(a, 0.68) for a in pair_angles]

    scattered_img = [on_dial(2.5, 1.02), on_dial(3.3, 0.96), on_dial(1.9, 0.72)]
    scattered_txt = [on_dial(0.3, 1.02), on_dial(-0.5, 0.96), on_dial(-1.3, 0.76)]
    pull_img = [(p[0] - 0.19, p[1] - 0.04, p[2] + 0.04) for p in pair_pts]
    pull_txt = [(p[0] + 0.19, p[1] + 0.04, p[2] - 0.04) for p in pair_pts]
    mid_img = [(p[0] - 0.18, p[1], p[2]) for p in mid_pts]
    mid_txt = [(p[0] + 0.18, p[1], p[2]) for p in mid_pts]

    attract_beams = kit.moving_mesh([
        kit.line("Positive bond", "amber", a, b, 0.064, False, sides=10)
        for a, b in zip(pull_img, pull_txt)
    ])
    repulse_beams = kit.moving_mesh([
        kit.line("Negative push", "rose", pair_pts[i], pair_pts[(i + 1) % 3], 0.044, False, sides=8)
        for i in range(3)
    ])

    # Bold Raised 3x3 Cosine Similarity Matrix Console (right-center x=+1.58)
    mx0, my0 = 1.58, 0.44
    kit.box("Matrix plinth", "slate", (mx0, my0, 0.36), (2.06, 2.06, 0.12), True, bevel=0.03)
    kit.line("Matrix trim F", "rail", (mx0 - 1.0, my0 - 1.0, 0.43), (mx0 + 1.0, my0 - 1.0, 0.43), 0.028)
    kit.line("Matrix trim B", "rail", (mx0 - 1.0, my0 + 1.0, 0.43), (mx0 + 1.0, my0 + 1.0, 0.43), 0.028)
    diag_bars = []
    off_bars = []
    for r in range(3):
        for c in range(3):
            bx = mx0 + (c - 1) * 0.60
            by = my0 + (r - 1) * 0.60
            bar = kit.box(f"Sim cell {r}_{c}", "mint" if r == c else "slate", (bx, by, 0.6), (0.44, 0.44, 0.24), False)
            (diag_bars if r == c else off_bars).append((bar, bx, by))

    for mode in range(4):
        for i in range(3):
            if mode == 0:
                kit.track(img_objs[i], mode, [scattered_img[i], scattered_img[i]])
                kit.track(txt_objs[i], mode, [scattered_txt[i], scattered_txt[i]])
            elif mode == 1:
                kit.track(img_objs[i], mode, [scattered_img[i], mid_img[i], mid_img[i]])
                kit.track(txt_objs[i], mode, [scattered_txt[i], mid_txt[i], mid_txt[i]])
            else:
                kit.track(img_objs[i], mode, [mid_img[i], pull_img[i], pull_img[i]])
                kit.track(txt_objs[i], mode, [mid_txt[i], pull_txt[i], pull_txt[i]])

        kit.visibility(attract_beams, mode, mode >= 2)
        kit.visibility(repulse_beams, mode, mode == 2)

        for bar, bx, by in diag_bars:
            h = (0.28, 0.88, 1.32, 1.78)[mode]
            kit.key(bar, "scale", mode, [(0, (0.44, 0.44, 0.28)), (0.65, (0.44, 0.44, h)), (1, (0.44, 0.44, h))])
            kit.key(bar, "location", mode, [(0, (bx, by, 0.56)), (0.65, (bx, by, 0.42 + h * 0.5)), (1, (bx, by, 0.42 + h * 0.5))])
        for bar, bx, by in off_bars:
            h = (0.36, 0.26, 0.14, 0.10)[mode]
            kit.key(bar, "scale", mode, [(0, (0.40, 0.40, 0.36)), (0.65, (0.40, 0.40, h)), (1, (0.40, 0.40, h))])
            kit.key(bar, "location", mode, [(0, (bx, by, 0.60)), (0.65, (bx, by, 0.42 + h * 0.5)), (1, (bx, by, 0.42 + h * 0.5))])
    return kit


def continual_ewc(Lesson):
    """3.7 同心环星海档案馆: 机械框式双任务仪表柱 + 抬升双任务Venn盆地 + 精细黄金EWC螺旋弹簧."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("Memory archive bench", (0, 0.48, 0.14), (8.08, 3.88, 0.28))

    # Elevated sculpted Venn task basins sitting cleanly on tripod risers above deck
    vz = 0.62
    for bx, col in ((-0.98, "cyan"), (0.98, "violet")):
        kit.ring("Task basin outer", col, (bx, 0.52, vz), 1.40, 0.062, True, major_seg=34, minor_seg=10)
        kit.ring("Task basin inner", "slate", (bx, 0.52, vz - 0.06), 1.34, 0.032, True, major_seg=32, minor_seg=8)
        for rx in (-0.95, 0.95):
            kit.line("Basin riser", "slate", (bx + rx, 0.52, 0.32), (bx + rx, 0.52, vz - 0.06), 0.036)
    kit.ring("Joint solution lens", "mint", (0.0, 0.52, vz + 0.04), 0.54, 0.054, True, major_seg=26, minor_seg=8)
    kit.pedestal_tower("Task A anchor post", (-1.52, 0.52, 0.30), 0.26, 0.40, "cyan")

    # Sculpted Framed Bar-Meter Towers on outer flanks (Task A left, Task B right)
    for gx, col in ((-3.36, "cyan"), (3.36, "violet")):
        kit.disc("Gauge plinth", "slate", (gx, 0.52, 0.36), 0.44, 0.14, True, sides=20)
        kit.ring("Gauge base ring", col, (gx, 0.52, 0.44), 0.42, 0.038, True, major_seg=20, minor_seg=8)
        kit.ring("Gauge top ring", "rail", (gx, 0.52, 2.38), 0.40, 0.032, True, major_seg=20, minor_seg=8)
        for dx, dy in ((-0.34, -0.34), (0.34, -0.34), (-0.34, 0.34), (0.34, 0.34)):
            kit.line("Gauge frame post", "chrome", (gx + dx, 0.52 + dy, 0.42), (gx + dx, 0.52 + dy, 2.38), 0.022)

    bar_a = kit.box("Task A score", "cyan", (-3.36, 0.52, 1.0), (0.38, 0.38, 1.0), False)
    bar_a_alert = kit.box("Task A crash", "rose", (-3.36, 0.52, 0.6), (0.40, 0.40, 0.42), False)
    bar_b = kit.box("Task B score", "violet", (3.36, 0.52, 1.0), (0.38, 0.38, 1.0), False)

    weights_orb = kit.bead("Model parameters", "amber", (-1.52, 0.52, 1.02), 0.30, False)

    # Smooth high-resolution golden helical EWC Anchor Spring
    spring_pts = [
        (-1.52 + t * 1.52, 0.52 + 0.22 * sin(t * 7 * pi), 0.94 + 0.18 * cos(t * 7 * pi))
        for t in np.linspace(0.0, 1.0, 42)
    ]
    ewc_spring = kit.path("EWC anchor spring", "amber", spring_pts, 0.048, False, sides=10)

    old_replay = kit.bead("Old replay packet", "cyan", (-2.2, -0.6, 1.2), 0.20, False)
    new_stream = kit.bead("New task packet", "violet", (2.2, -0.6, 1.2), 0.20, False)

    scores = ((0.95, 0.18), (0.22, 0.94), (0.87, 0.86), (0.92, 0.91))
    for mode, (sa, sb) in enumerate(scores):
        if mode == 0:
            kit.track(weights_orb, mode, [(-1.52, 0.52, 1.02), (-1.40, 0.62, 1.02), (-1.52, 0.52, 1.02)])
        elif mode == 1:
            kit.track(weights_orb, mode, [(-1.52, 0.52, 1.02), (0.2, 0.52, 1.08), (1.68, 0.52, 1.02), (1.68, 0.52, 1.02)])
        elif mode == 2:
            kit.track(weights_orb, mode, [(-1.52, 0.52, 1.02), (0.45, 0.52, 1.08), (0.0, 0.52, 1.02), (0.0, 0.52, 1.02)])
        else:
            kit.track(weights_orb, mode, [(-0.42, 0.52, 1.02), (0.0, 0.52, 1.08), (0.0, 0.52, 1.02)])

        kit.visibility(ewc_spring, mode, mode == 2)
        kit.visibility(old_replay, mode, mode == 3)
        kit.visibility(new_stream, mode, mode == 3)
        kit.track(old_replay, mode, [(-2.35, -0.62, 1.32), (-1.15, 0.10, 1.18), (0.0, 0.52, 1.04)])
        kit.track(new_stream, mode, [(2.35, -0.62, 1.32), (1.15, 0.10, 1.18), (0.0, 0.52, 1.04)])

        ha, hb = 1.88 * sa, 1.88 * sb
        if mode == 1:
            kit.visibility(bar_a, mode, False)
            kit.key(bar_a_alert, "scale", mode, [(0, (0.38, 0.38, 1.72)), (0.70, (0.40, 0.40, ha)), (1, (0.40, 0.40, ha))])
            kit.key(bar_a_alert, "location", mode, [(0, (-3.36, 0.52, 1.30)), (0.70, (-3.36, 0.52, 0.44 + ha * 0.5)), (1, (-3.36, 0.52, 0.44 + ha * 0.5))])
        else:
            kit.visibility(bar_a_alert, mode, False)
            kit.key(bar_a, "scale", mode, [(0, (0.38, 0.38, 0.45)), (0.68, (0.38, 0.38, ha)), (1, (0.38, 0.38, ha))])
            kit.key(bar_a, "location", mode, [(0, (-3.36, 0.52, 0.66)), (0.68, (-3.36, 0.52, 0.44 + ha * 0.5)), (1, (-3.36, 0.52, 0.44 + ha * 0.5))])

        kit.key(bar_b, "scale", mode, [(0, (0.38, 0.38, 0.25)), (0.68, (0.38, 0.38, hb)), (1, (0.38, 0.38, hb))])
        kit.key(bar_b, "location", mode, [(0, (3.36, 0.52, 0.56)), (0.68, (3.36, 0.52, 0.44 + hb * 0.5)), (1, (3.36, 0.52, 0.44 + hb * 0.5))])
    return kit


def diagnostics(Lesson):
    """3.8 故障隔离深渊站: 左侧机械液压梯度裁剪柱 + 右侧立体带网格示波器屏幕与实时扫描探针."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("Diagnostics console", (0, 0.48, 0.14), (8.08, 3.88, 0.28))

    # Left half: Framed Layer Gradient Norm Meter Bay + Hydraulic Clipping Guide Rails
    kit.box("Meter bay", "slate", (-1.98, 0.50, 0.34), (3.34, 2.76, 0.08), True, bevel=0.02)
    meter_xs = (-3.06, -1.98, -0.90)
    for mx in meter_xs:
        kit.disc("Meter base", "deck", (mx, 0.50, 0.40), 0.36, 0.10, True, sides=18)
        kit.ring("Meter rim", "rail", (mx, 0.50, 0.46), 0.34, 0.032, True, major_seg=20, minor_seg=8)
        for dx in (-0.28, 0.28):
            kit.line("Meter guide rail", "chrome", (mx + dx, 0.50, 0.46), (mx + dx, 0.50, 2.26), 0.020)
    # Side hydraulic stanchions holding the Clip Ceiling Bar
    for sx in (-3.52, -0.44):
        kit.line("Hydraulic post", "rail", (sx, 0.50, 0.38), (sx, 0.50, 2.28), 0.048)

    meter_bars = [kit.box(f"Grad meter {i}", "cyan", (mx, 0.50, 0.8), (0.38, 0.38, 0.8), False) for i, mx in enumerate(meter_xs)]
    explode_bars = [kit.box(f"Explode meter {i}", "rose", (mx, 0.50, 1.4), (0.42, 0.42, 1.9), False) for i, mx in enumerate(meter_xs)]

    # Sculpted Hydraulic Clipping Bar Rig (beveled amber beam + bronze clamp collars + top cap)
    clip_ceiling = kit.moving_mesh([
        kit.box("Clip beam", "amber", (-1.98, 0.50, 1.56), (3.16, 0.62, 0.12), False, bevel=0.03),
        kit.box("Clip collar L", "rail", (-3.52, 0.50, 1.56), (0.24, 0.72, 0.26), False, bevel=0.04),
        kit.box("Clip collar R", "rail", (-0.44, 0.50, 1.56), (0.24, 0.72, 0.26), False, bevel=0.04),
    ])

    # Right half: Sculpted Upright 3D Oscilloscope Display Frame with Engraved Grid
    kit.box("Scope base", "slate", (1.92, 0.50, 0.34), (3.44, 2.76, 0.08), True, bevel=0.02)
    kit.box("Scope back panel", "deck", (1.92, 0.96, 1.40), (3.32, 0.14, 1.96), True, bevel=0.04)
    kit.box("Scope glass face", "glass", (1.92, 0.88, 1.40), (3.06, 0.04, 1.72), True, bevel=0.01)
    # Bronze oscilloscope bezel + grid lines
    kit.line("Scope top bezel", "rail", (0.28, 0.86, 2.34), (3.56, 0.86, 2.34), 0.038)
    kit.line("Scope bot bezel", "rail", (0.28, 0.86, 0.46), (3.56, 0.86, 0.46), 0.038)
    for gz in (0.86, 1.38, 1.90):
        kit.line("Scope grid H", "slate", (0.42, 0.84, gz), (3.42, 0.84, gz), 0.016)
    for gx in (0.92, 1.92, 2.92):
        kit.line("Scope grid V", "slate", (gx, 0.84, 0.56), (gx, 0.84, 2.24), 0.016)

    xs = np.linspace(0.48, 3.36, 19)
    ts = np.linspace(0.0, 1.0, 19)
    pts_probe = [(float(x), 0.68, float(0.60 + 1.52 * np.exp(-4.8 * t))) for x, t in zip(xs, ts)]
    pts_explode = [(float(x), 0.68, float(min(2.22, 0.95 + 0.36 * sin(t * 14) + 1.45 * t * t))) for x, t in zip(xs, ts)]
    pts_vanish = [(float(x), 0.68, float(1.94 - 0.05 * t)) for x, t in zip(xs, ts)]
    pts_healthy = [(float(x), 0.68, float(0.64 + 1.48 * np.exp(-2.8 * t))) for x, t in zip(xs, ts)]
    all_pts = (pts_probe, pts_explode, pts_vanish, pts_healthy)

    traces = (
        kit.path("Overfit 8-sample trace", "mint", pts_probe, 0.074, False, sides=10),
        kit.path("Explode NaN trace", "rose", pts_explode, 0.080, False, sides=10),
        kit.path("Vanish flat trace", "white", pts_vanish, 0.068, False, sides=10),
        kit.path("Clipped healthy trace", "cyan", pts_healthy, 0.076, False, sides=10),
    )
    scan_orb = kit.bead("Scope trace cursor", "amber", pts_probe[0], 0.16, False)

    # Ringed diagnostic status beacon perched on center-front console divider
    kit.pedestal_tower("Status mount", (0.0, -0.58, 0.30), 0.24, 0.32, "rail")
    beacon_ok = kit.bead("Healthy beacon", "mint", (0.0, -0.58, 0.88), 0.24, False)
    beacon_err = kit.bead("NaN alert orb", "rose", (0.0, -0.58, 0.88), 0.32, False)

    heights = (
        (0.95, 1.05, 1.15),
        (1.88, 1.78, 1.70),
        (0.10, 0.16, 0.24),
        (1.04, 1.04, 1.04),
    )
    for mode, hs in enumerate(heights):
        for i, tr in enumerate(traces):
            kit.visibility(tr, mode, i == mode)
        kit.track(scan_orb, mode, all_pts[mode][::2])
        kit.visibility(clip_ceiling, mode, mode == 3)
        kit.visibility(beacon_ok, mode, mode in (0, 3))
        kit.visibility(beacon_err, mode, mode == 1)

        if mode == 1:
            kit.key(beacon_err, "scale", mode, [(0, (0.88,)*3), (0.35, (1.36,)*3), (0.70, (0.95,)*3), (1.0, (1.36,)*3)])
        for i, (mx, h) in enumerate(zip(meter_xs, hs)):
            if mode == 1:
                kit.visibility(meter_bars[i], mode, False)
                kit.key(explode_bars[i], "scale", mode, [(0, (0.38, 0.38, 0.65)), (0.65, (0.42, 0.42, h)), (1, (0.42, 0.42, h))])
                kit.key(explode_bars[i], "location", mode, [(0, (mx, 0.50, 0.78)), (0.65, (mx, 0.50, 0.46 + h * 0.5)), (1, (mx, 0.50, 0.46 + h * 0.5))])
            else:
                kit.visibility(explode_bars[i], mode, False)
                start_h = 1.62 if mode == 3 else 0.45
                kit.key(meter_bars[i], "scale", mode, [(0, (0.38, 0.38, start_h)), (0.68, (0.38, 0.38, h)), (1, (0.38, 0.38, h))])
                kit.key(meter_bars[i], "location", mode, [(0, (mx, 0.50, 0.46 + start_h * 0.5)), (0.68, (mx, 0.50, 0.46 + h * 0.5)), (1, (mx, 0.50, 0.46 + h * 0.5))])
    return kit


def ablation_study(Lesson):
    """3.9 终极星际指挥中枢: 清晰无穿插柱顶误差棒卡尺 + 后置基线参考轨 + 多Run对比曲线."""
    kit = Lesson(4)
    kit.rail(4)
    kit.deck_plate("Ablation command deck", (0, 0.48, 0.14), (8.10, 3.88, 0.28))

    run_xs = (-2.62, -0.87, 0.87, 2.62)
    run_cols = ("cyan", "mint", "amber", "violet")
    run_heights = (0.94, 1.24, 1.54, 1.66)
    run_stds = (0.18, 0.14, 0.11, 0.09)

    for rx, col in zip(run_xs, run_cols):
        kit.disc("Run socket", "slate", (rx, -0.18, 0.34), 0.48, 0.12, True, sides=20)
        kit.ring("Run bezel", col, (rx, -0.18, 0.41), 0.44, 0.034, True, major_seg=22, minor_seg=8)
    # Place baseline reference datum rail cleanly BEHIND the bars (y=+0.56) so it never slices across front faces!
    kit.line("Baseline datum", "cyan", (-3.45, 0.56, 0.42 + run_heights[0]), (3.45, 0.56, 0.42 + run_heights[0]), 0.034)
    for fx in (-3.45, 3.45):
        kit.line("Datum post", "slate", (fx, 0.56, 0.32), (fx, 0.56, 2.25), 0.032)

    bars = [kit.box(f"Run bar {i}", col, (rx, -0.18, 0.8), (0.56, 0.56, 1.0), False)
            for i, (rx, col) in enumerate(zip(run_xs, run_cols))]

    curves = []
    xs = np.linspace(-3.28, 3.28, 19)
    ts = np.linspace(0.0, 1.0, 19)
    rates = (1.6, 2.3, 3.4, 3.9)
    floors = (1.02, 0.82, 0.62, 0.54)
    for col, rate, fl in zip(run_cols, rates, floors):
        pts = [(float(x), 1.46, float(fl + 1.28 * np.exp(-rate * t))) for x, t in zip(xs, ts)]
        curves.append(kit.path("Run curve", col, pts, 0.052, False, sides=10))

    # Floating unclipped Error-Bar Calipers positioned cleanly ABOVE each bar top!
    caliper_pieces = []
    seed_pieces = []
    for rx, h, std in zip(run_xs, run_heights, run_stds):
        bar_top = 0.42 + h
        lo_z = bar_top + 0.08
        mid_z = lo_z + std + 0.08
        hi_z = mid_z + std + 0.08
        # Crisp white stem + top/bottom T-caps + central bronze collar ring
        caliper_pieces.extend([
            kit.line("Err stem", "white", (rx, -0.18, lo_z), (rx, -0.18, hi_z), 0.034, False, sides=10),
            kit.line("Err cap hi", "white", (rx - 0.28, -0.18, hi_z), (rx + 0.28, -0.18, hi_z), 0.036, False, sides=10),
            kit.line("Err cap lo", "white", (rx - 0.28, -0.18, lo_z), (rx + 0.28, -0.18, lo_z), 0.036, False, sides=10),
            kit.ring("Cap collar", "rail", (rx, -0.18, bar_top + 0.02), 0.34, 0.028, False, major_seg=18, minor_seg=8),
        ])
        for dz in (-std * 0.72, 0.0, std * 0.72):
            seed_pieces.append(kit.bead("Seed sample", "amber", (rx, -0.18, mid_z + dz), 0.082, False))
    caliper_rig = kit.moving_mesh(caliper_pieces)
    seed_rig = kit.moving_mesh(seed_pieces)

    for mode in range(4):
        for i, (bar, rx, h) in enumerate(zip(bars, run_xs, run_heights)):
            active = i <= mode
            target_h = h if active else 0.16
            start_h = h if i < mode else 0.16
            kit.key(bar, "scale", mode, [(0, (0.56, 0.56, start_h)), (0.62, (0.56, 0.56, target_h)), (1, (0.56, 0.56, target_h))])
            kit.key(bar, "location", mode, [(0, (rx, -0.18, 0.42 + start_h * 0.5)), (0.62, (rx, -0.18, 0.42 + target_h * 0.5)), (1, (rx, -0.18, 0.42 + target_h * 0.5))])
        for i, curve in enumerate(curves):
            kit.visibility(curve, mode, i <= mode)
        kit.visibility(caliper_rig, mode, mode == 3)
        kit.visibility(seed_rig, mode, mode == 3)
        if mode == 3:
            orig = tuple(seed_rig.location)
            kit.key(seed_rig, "location", mode, [(0, (orig[0], orig[1], orig[2] - 0.16)), (0.55, orig), (1, orig)])
    return kit
