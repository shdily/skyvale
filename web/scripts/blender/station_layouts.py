from math import atan2,cos,pi,radians,sin
import numpy as np
import sector3_exhibits as s3


def stations(Lesson):
    def training():
        kit = Lesson(5)
        kit.ring_deck("Exchange astrolabe", (0, 0, 0.16), 3.48, 0.28)
        angles = [(-132 + i * 72) * pi / 180 for i in range(5)]
        nodes = [(2.62 * cos(a), 2.62 * sin(a), 0.96) for a in angles]
        colors = ("cyan", "amber", "white", "rose", "mint")
        for i, (x, y, z) in enumerate(nodes):
            kit.pedestal_tower("Phase tower", (x, y, 0.30), 0.42, 0.60, colors[i])
            kit.pick(i, (x, y, z), 0.34, colors[i])
            next_angle = angles[i] + 2 * pi / 5
            arc = [(2.62 * cos(a), 2.62 * sin(a), 0.58) for a in np.linspace(angles[i], next_angle, 9)]
            kit.path("Data bus", colors[i], arc, 0.044)
            # Radial precision waveguide to core
            kit.line("Core bus", "slate", (x * 0.32, y * 0.32, 0.48), (x * 0.86, y * 0.86, 0.56), 0.036)
        kit.pedestal_tower("Weight core base", (0, 0, 0.30), 0.74, 0.44, "rail")
        weight_halo = kit.ring("Weight halo", "cyan", (0, 0, 0.88), 0.82, 0.032, False, major_seg=28, minor_seg=8)
        weight_halo["linearSpin"] = True
        packet = kit.bead("Data packet", "cyan", nodes[0], 0.25, False)
        error = kit.bead("Error signal", "rose", nodes[2], 0.25, False)
        weights = kit.disc("Weights", "mint", (0, 0, 0.92), 0.48, 0.32, False, sides=20)
        center = (0, 0, 1.06)
        for mode, node in enumerate(nodes):
            path = [(node[0], node[1], 1.20), center, (nodes[(mode + 1) % 5][0], nodes[(mode + 1) % 5][1], 1.20)]
            kit.key(packet, "location", mode, [(0, path[0]), (0.45, path[1]), (0.84, path[2]), (1, path[2])])
            p_vis = (1, 1, 1) if mode not in (3, 4) else (0.001, 0.001, 0.001)
            kit.key(packet, "scale", mode, [(0, p_vis), (1, p_vis)])
            kit.key(error, "location", mode, [(0, (*nodes[2][:2], 1.22)), (0.45, center), (0.9, (*nodes[1][:2], 1.22)), (1, (*nodes[1][:2], 1.22))])
            e_vis = (1, 1, 1) if mode == 3 else (0.001, 0.001, 0.001)
            kit.key(error, "scale", mode, [(0, e_vis), (1, e_vis)])
            final = (1.48, 1.48, 1.72) if mode == 4 else (1, 1, 1)
            kit.key(weights, "scale", mode, [(0, (1, 1, 1)), (0.76, final), (1, final)])
            kit.key(weights, "rotation_euler", mode, [(0, (0, 0, 0)), (1, (0, 0, pi if mode == 4 else pi * 0.5))])
            kit.key(weight_halo, "rotation_euler", mode, [(0, (0.18, 0, 0)), (0.5, (-0.18, 0, pi)), (1, (0.18, 0, 2 * pi))])
        return kit


    def loss():
        choices = (-0.6, 0.15, 0.9, 1.6)
        kit = Lesson(len(choices))
        kit.rail(len(choices))
        for x, acc in ((-2.12, "cyan"), (2.12, "amber")):
            kit.deck_plate("Plot deck", (x, 0.52, 0.14), (3.92, 3.88, 0.26), accent="rail")
            kit.line("Baseline", "chrome", (x - 1.68, -1.20, 0.38), (x + 1.68, -1.20, 0.38), 0.032)
            kit.line("Vertical axis", "slate", (x - 1.68, -1.20, 0.38), (x - 1.68, -1.20, 2.38), 0.032)
        kit.box("Bench coupler", "slate", (0, 0.52, 0.14), (0.42, 2.6, 0.20), True, bevel=0.03)
        sample_x = (-1.42, -0.72, 0, 0.72, 1.42)
        samples = [(-2.12 + x, -0.20, 1.44 + 0.88 * x / 1.42) for x in sample_x]
        stems = []
        for point in samples:
            kit.line("Sample pin", "slate", (point[0], point[1], 0.32), point, 0.024)
            kit.bead("Observed sample", "white", point, 0.13)
            stems.append(kit.box("Residual", "rose", point, (1, 1, 1), False))
        fit = kit.box("Prediction", "cyan", (-2.12, -0.32, 1.44), (1, 1, 1), False)
        marker = kit.bead("Loss probe", "amber", (2.12, -0.36, 0.8), 0.25, False)
        to_plot = lambda w: (2.12 + (w - 0.55) * 1.45, -0.34, 0.46 + 0.86 * (w - 0.9) ** 2)
        kit.path("Loss bowl", "cyan", [to_plot(w) for w in np.linspace(-0.62, 1.72, 29)], 0.056)
        minimum = to_plot(0.9)
        kit.ring("Minimum target", "mint", (minimum[0], minimum[1], minimum[2]), 0.24, 0.036, True, major_seg=20, minor_seg=8, rot=(pi / 2, 0, 0))
        kit.line("Minimum loss level", "mint", (minimum[0] - 0.46, -0.56, minimum[2]),
                 (minimum[0] + 0.46, -0.56, minimum[2]), 0.042)
        for mode, chosen in enumerate(choices):
            start = 0.15 if mode != 1 else -0.6
            for phase, w in ((0, start), (0.66, chosen), (1, chosen)):
                kit.key(fit, "rotation_euler", mode, [(phase, (0, -np.arctan(w / 1.42), 0))])
                kit.key(fit, "scale", mode, [(phase, ((8.4 + 3.8 * w * w) ** 0.5, 0.11, 0.11))])
                kx, ky, kz = to_plot(w)
                kit.key(marker, "location", mode, [(phase, (kx, ky - 0.08, kz + 0.16))])
                for stem, (x, y, observed), raw_x in zip(stems, samples, sample_x):
                    estimated = 1.44 + w * raw_x / 1.42
                    kit.key(stem, "location", mode, [(phase, (x, y - 0.13, (estimated + observed) / 2))])
                    kit.key(stem, "scale", mode, [(phase, (0.068, 0.068, max(0.025, abs(estimated - observed))))])
        return kit


    def learning_rate():
        modes = (0.04, 0.28, 0.86, 1.08)
        kit = Lesson(len(modes))
        kit.rail(len(modes))
        kit.deck_plate("Canyon dock", (0, 0.52, 0.14), (8.06, 3.88, 0.28))

        # Gentler parabolic canyon (max z=2.36) so top edge stays well clear of top-left HUD
        def height(x):
            return 0.42 + 0.165 * x * x

        for y, col, rad in ((-0.65, "rail", 0.056), (0.25, "cyan", 0.064), (1.15, "rail", 0.056)):
            kit.path("Parabolic canyon", col, [(x, y, height(x)) for x in np.linspace(-3.45, 3.45, 29)], rad)
        # Transverse precision cradle ribs tying the 3 rails together cleanly
        for x in (-3.2, -2.0, -1.0, 0.0, 1.0, 2.0, 3.2):
            hz = height(x)
            kit.line("Canyon cross rib", "slate", (x, -0.68, hz - 0.04), (x, 1.18, hz - 0.04), 0.032)
            if abs(x) > 0.5:
                kit.line("Canyon pylon", "slate", (x, -0.65, 0.30), (x, -0.65, hz - 0.05), 0.036)
                kit.line("Canyon pylon back", "slate", (x, 1.15, 0.30), (x, 1.15, hz - 0.05), 0.036)
        kit.line("Minimum gate", "mint", (0, -1.10, 0.42), (0, 1.65, 0.42), 0.058)
        min_beacon = kit.moving_mesh([
            kit.ring("Minimum beacon", "mint", (0, 0.25, 0.44), 0.34, 0.036, False, major_seg=22, minor_seg=8),
            kit.disc("Beacon notch A", "chrome", (0.34, 0.25, 0.44), 0.048, 0.06, False, sides=8, bevel=False),
            kit.disc("Beacon notch B", "chrome", (-0.34, 0.25, 0.44), 0.048, 0.06, False, sides=8, bevel=False),
        ])
        min_beacon["linearSpin"] = True
        probe = kit.bead("Parameter probe", "amber", (-2.15, -0.58, height(-2.15)), 0.28, False)
        trails = [kit.bead("Previous update", "cyan", (0, 0, 0), 0.15, False) for _ in range(2)]
        for mode, eta in enumerate(modes):
            kit.key(min_beacon, "rotation_euler", mode, [(0.0, (0, 0, 0)), (1.0, (0, 0, 2 * pi))])
            updates = [-1.55 * (1 - 2 * eta) ** n for n in range(8)]
            updates = [max(-3.42, min(3.42, x)) for x in updates]
            for step, x in enumerate(updates):
                phase = step / 7
                probe_pose = (x, -0.65, height(x) + 0.23)
                hold = min(1, phase + 0.057)
                kit.key(probe, "location", mode, [(phase, probe_pose), (hold, probe_pose)])
                for lag, trail in enumerate(trails):
                    past = updates[max(0, step - lag - 1)]
                    trail_pose = (past, -0.60 + (lag + 1) * 0.28, height(past) + 0.18)
                    kit.key(trail, "location", mode, [(phase, trail_pose), (hold, trail_pose)])
        return kit


    def data_split():
        kit = Lesson(4)
        kit.rail(4)
        bays = (-2.76, 0.0, 2.76)
        inks = ("cyan", "mint", "amber")
        loads = []
        kit.box("Vault spine", "slate", (0, 0.58, 0.08), (7.95, 2.9, 0.14), True, bevel=0.03)
        for x, ink in zip(bays, inks):
            kit.deck_plate("Data chamber", (x, 0.62, 0.16), (2.36, 3.66, 0.28), accent=ink)
            crate = kit.box("Data allocation", ink, (x, 0.85, 0.66), (1, 1, 1), False)
            loads.append(crate)
            for row in range(3):
                kit.line("Sample channel", "slate", (x - 0.82, -0.92 + row * 0.22, 0.34),
                         (x + 0.82, -0.92 + row * 0.22, 0.34), 0.026)
        # Stanchion posts flanking holdout laser gate
        for gy in (-0.98, 2.26):
            kit.pedestal_tower("Gate stanchion", (1.38, gy, 0.28), 0.16, 1.24, "amber")
        gate = kit.box("Holdout gate", "amber", (1.38, 0.64, 0.90), (0.075, 3.15, 1.05), False)
        packet = kit.bead("Leaked test sample", "rose", (2.76, 0, 1.12), 0.23, False)
        leak_route = kit.moving_mesh([
            kit.line("Leak direction", "rose", a, b, 0.052, False)
            for a, b in zip(
                [(2.76, -0.78, 1.44), (0, -0.78, 1.44), (-2.76, -0.78, 1.44), (-2.34, -0.52, 1.44), (-2.76, -0.78, 1.44)],
                [(0, -0.78, 1.44), (-2.76, -0.78, 1.44), (-2.34, -0.52, 1.44), (-2.76, -0.78, 1.44), (-2.34, -1.04, 1.44)],
            )
        ])
        for sx in (-3.72, 3.72):
            kit.disc("Gauge socket", "slate", (sx, -1.66, 0.34), 0.28, 0.14, True, sides=16)
            kit.ring("Gauge rim", "rail", (sx, -1.66, 0.42), 0.25, 0.028, True, major_seg=18, minor_seg=8)
        bars = [kit.box("Score", c, (-1, -1.5, 1.4), (1, 1, 1), False) for c in ("amber", "mint")]
        for mode, train in enumerate((60, 70, 80, 70)):
            leak = mode == 3
            for x, portion, crate in zip(bays, (train, (100 - train) / 2, (100 - train) / 2), loads):
                depth = portion / 24.0
                kit.key(crate, "scale", mode, [(0, (1.48, 0.25, 0.58)), (0.73, (1.48, depth, 0.58)), (1, (1.48, depth, 0.58))])
                kit.key(crate, "location", mode, [(0, (x, -0.62, 0.66)), (0.73, (x, -0.74 + depth / 2, 0.66)), (1, (x, -0.74 + depth / 2, 0.66))])
            kit.key(gate, "location", mode, [(0, (1.38, 0.64, 0.92)), (0.36, (1.38, 0.64, -0.42 if leak else 0.92)), (1, (1.38, 0.64, -0.42 if leak else 0.92))])
            route_scale = (1, 1, 1) if leak else (0.001, 0.001, 0.001)
            kit.key(leak_route, "scale", mode, [(0, (0.001,)*3), (0.37, (0.001,)*3), (0.50, route_scale), (1, route_scale)])
            kit.key(packet, "scale", mode, [(0, (0.001,)*3), (0.32, (0.001,)*3), (0.46, (1,)*3 if leak else (0.001,)*3), (1, (1,)*3 if leak else (0.001,)*3)])
            kit.key(packet, "location", mode, [(0, (2.76, 0.1, 1.12)), (0.44, (2.76, 0.1, 1.12)), (0.83, (-2.76, 0.1, 1.12)), (1, (-2.76, 0.1, 1.12))])
            for i, (bar, score) in enumerate(zip(bars, (0.98, 0.63) if leak else (0.89, 0.88))):
                height = 1.98 * score
                x = -3.72 + i * 7.44
                kit.key(bar, "scale", mode, [(0, (0.28, 0.28, 0.18)), (0.81, (0.28, 0.28, height)), (1, (0.28, 0.28, height))])
                kit.key(bar, "location", mode, [(0, (x, -1.66, 0.5)), (0.81, (x, -1.66, 0.42 + height / 2)), (1, (x, -1.66, 0.42 + height / 2))])
        return kit


    def fit():
        kit = Lesson(4)
        kit.rail(4)
        kit.deck_plate("Fit laboratory", (0, 0.54, 0.14), (8.06, 3.88, 0.26))
        # Rear framed coordinate screen rails
        for gz in (0.62, 1.56, 2.50):
            kit.line("Grid h-bar", "slate", (-3.65, 0.65, gz), (3.65, 0.65, gz), 0.022)
        for gx in (-3.65, 0.0, 3.65):
            kit.line("Grid v-bar", "rail", (gx, 0.65, 0.30), (gx, 0.65, 2.75), 0.034)
        x = np.linspace(-1, 1, 9)
        clean = lambda n: 1.72 + 0.78 * np.sin(n * 2.75)
        samples = clean(x) + np.array([0.21, -0.22, 0.18, -0.22, 0.28, -0.20, 0.24, -0.22, 0.17])
        xs = np.linspace(-1, 1, 35)
        holdout = (x[:-1] + x[1:]) / 2
        for sample, y in zip(x, samples):
            kit.line("Sample stem", "slate", (sample * 3.42, -0.24, 0.30), (sample * 3.42, -0.24, y), 0.02)
            kit.bead("Training observation", "amber", (sample * 3.42, -0.24, y), 0.135)
        for sample in holdout:
            diamond = kit.box("Holdout observation", "cyan", (sample * 3.42, -0.54, clean(sample)), (0.20, 0.18, 0.20))
            diamond.rotation_euler = (0, pi/4, 0)
        curves = []
        for degree, penalty in ((1, 0), (3, 0), (8, 0), (8, 0.08)):
            design = np.vander(x, degree + 1, increasing=True)
            regularizer = np.diag([0] + [penalty] * degree)
            beta = np.linalg.solve(design.T @ design + regularizer, design.T @ samples)
            fitted = np.clip(np.vander(xs, degree + 1, increasing=True) @ beta, 0.56, 2.78)
            points = [(px * 3.42, -0.44, py) for px, py in zip(xs, fitted)]
            pieces = [kit.path("Fit waveguide", "white", points, 0.064, False, sides=10)]
            prediction = np.clip(np.vander(holdout, degree + 1, increasing=True) @ beta, 0.56, 2.78)
            for sample, predicted in zip(holdout, prediction):
                if abs(predicted - clean(sample)) < 0.11:
                    continue
                x_plot = sample * 3.42
                pieces.append(kit.line("Holdout residual", "cyan", (x_plot, -0.52, predicted),
                                       (x_plot, -0.52, clean(sample)), 0.030, False, sides=8))
            merged = kit.moving_mesh(pieces, origin=(0,0,0))
            merged.name = f"Polynomial {degree} regularization {penalty}"
            curves.append(merged)
        for mode in range(len(curves)):
            for i, curve in enumerate(curves):
                final = (1, 1, 1) if mode == i else (0.001, 0.001, 0.001)
                start = (1, 1, 0.45) if mode == i else final
                kit.key(curve, "scale", mode, [(0, start), (0.65, final), (1, final)])
        return kit


    # =====================================================================
    # SECTOR II · 2.1 – 2.7 (Refined Precision Blender Builds)
    # =====================================================================

    def neural_layers():
        kit = Lesson(4)
        kit.rail(4)
        kit.deck_plate("Neural bench", (0, 0.54, 0.14), (8.16, 3.88, 0.26))
        layers = [[(x, y, z) for y, z in ((-0.54, 0.84), (0.14, 1.62), (0.80, 2.36))]
                  for x in (-3.06, -1.02, 1.02, 3.06)]
        for li, nodes in enumerate(layers):
            # Machined vertical gantry frame per layer
            lx = nodes[0][0]
            kit.line("Layer rail", "rail", (lx, -0.78, 0.30), (lx, 1.02, 0.30), 0.042)
            for point in nodes:
                x, y, z = point
                kit.disc("Neuron socket", "slate", (x, y, 0.32), 0.14, 0.08, True, sides=14)
                kit.line("Neuron support", "slate", (x, y, 0.34), (x, y, z - 0.18), 0.032, True, sides=8)
                kit.bead("Neuron", "cyan" if li in (0, 3) else "white", point, 0.22, True, ringed=(li in (0, 3)))
        for a, b in zip(layers, layers[1:]):
            for left in a:
                for right in b:
                    kit.line("Weighted connection", "chrome", left, right, 0.020, True, sides=6)
        forward = kit.bead("Activation", "amber", layers[0][1], 0.25, False)
        clipped = kit.bead("Negative activation", "rose", layers[0][2], 0.22, False)
        backward = kit.bead("Gradient", "rose", layers[-1][1], 0.29, False)
        y = [nodes[1] for nodes in layers]
        traces = []
        for widths in ((0.072, 0.072, 0.088), (0.020, 0.044, 0.086)):
            traces.append(kit.moving_mesh([
                kit.line("Gradient guide", "rose", (a[0], -0.84, 1.62), (b[0], -0.84, 1.62), width, False, sides=10)
                for a, b, width in zip(y, y[1:], widths)
            ]))
        for mode in range(4):
            kit.visibility(forward, mode, mode < 2)
            kit.track(forward, mode, y)
            kit.track(clipped, mode, [layers[0][2], layers[1][2], layers[1][2], layers[1][2]])
            clipped_sizes = (1, 0.9, 0.001, 0.001) if mode == 1 else (0.001,) * 4
            kit.key(clipped, "scale", mode, [(i / 3, (size,) * 3) for i, size in enumerate(clipped_sizes)])
            kit.track(backward, mode, list(reversed(y)))
            sizes = [0.001] * 4 if mode < 2 else [1, 0.82, 0.66, 0.55] if mode == 2 else [1, 0.42, 0.16, 0.06]
            kit.key(backward, "scale", mode, [(i / 3, (size,) * 3) for i, size in enumerate(sizes)])
            for i, trace in enumerate(traces):
                kit.visibility(trace, mode, mode == 2 + i)
        return kit


    def convolution():
        kit = Lesson(4)
        kit.rail(4)
        kit.deck_plate("Convolution bed", (0, 0.34, 0.14), (8.04, 4.06, 0.28))
        # Subtle framed trays separating input matrix (left) and feature map (right)
        kit.box("Input tray", "slate", (-2.26, 0.08, 0.30), (3.18, 3.18, 0.06), True, bevel=0.02)
        kit.box("Output tray", "slate", (1.60, -0.04, 0.30), (2.94, 2.94, 0.06), True, bevel=0.02)
        kit.line("Optical bridge", "rail", (-0.60, 0.05, 0.36), (0.06, 0.05, 0.36), 0.045)
        image = np.zeros((7, 7))
        image[1:6, 2:4] = 1
        image[4:6, 4:6] = 1
        for row, col in np.ndindex(image.shape):
            kit.box("Input pixel", "white" if image[row, col] else "slate",
                    (-3.55 + col * 0.43, -1.21 + row * 0.43, 0.42), (0.36, 0.36, 0.16), True, bevel=0.024)
        rect = [(-0.65, -0.65, 0), (0.65, -0.65, 0), (0.65, 0.65, 0), (-0.65, 0.65, 0), (-0.65, -0.65, 0)]
        window = kit.moving_mesh([kit.line("Convolution window", "cyan", a, b, 0.062, False, sides=10)
                                  for a, b in zip(rect, rect[1:])])
        maps = []
        vertical = np.array([[-1, 0, 1]] * 3)
        for mode, kernel in enumerate((vertical, vertical.T, np.array([[0, -1, 0], [-1, 5, -1], [0, -1, 0]]), vertical)):
            result = np.array([[np.sum(image[r:r + 3, c:c + 3] * kernel) for c in range(5)] for r in range(5)])
            if mode == 3:
                result = np.array([[abs(result[r:r + 2, c:c + 2]).max() for c in (0, 2)] for r in (0, 2)])
            pitch = 0.54 if mode != 3 else 1.14
            maps.append(kit.moving_mesh([
                kit.box("Feature response", "mint" if v > 0 else "rose" if v < 0 else "slate",
                        (0.51 + c * pitch, -1.13 + r * pitch, 0.40 + min(abs(v), 5) * 0.105),
                        (pitch * 0.80, pitch * 0.80, 0.15 + min(abs(v), 5) * 0.21), False, bevel=0.05)
                for (r, c), v in np.ndenumerate(result)
            ]))
        for mode in range(4):
            kit.track(window, mode, [(-3.55 + col * 0.43, -1.86 + row * 0.43, 0.68)
                                     for row, col in ((1, 1), (1, 3), (1, 5), (3, 5), (3, 3), (3, 1), (5, 1), (5, 3), (5, 5))])
            for index, obj in enumerate(maps):
                kit.visibility(obj, mode, index == mode)
        return kit


    def attention():
        logits = np.array([
            [1.5, 3.6, 1.2, 1, 0.8, 1.1], [4.4, 1.4, 1.2, 0.9, 0.9, 1.3],
            [2.9, 2.1, 1.3, 4, 0.7, 0.9], [1.2, 1.0, 4.2, 1.4, 0.6, 0.7],
            [0.9, 1.3, 1.0, 0.8, 1.5, 4.4], [1.3, 1.6, 0.9, 0.7, 4.1, 1.6],
        ])
        kit = Lesson(6)
        kit.ring_deck("Attention astrolabe", (0, 0, 0.16), 3.48, 0.28)
        points = [(2.66 * cos(angle), 2.66 * sin(angle), 0.84)
                  for angle in np.linspace(-2.6, -2.6 + 2 * pi, 6, endpoint=False)]
        for index, (x, y, z) in enumerate(points):
            kit.pedestal_tower("Value tower", (x, y, 0.30), 0.38, 0.48, "rail")
            kit.pick(index, (x, y, z), 0.34, "cyan")
        kit.pedestal_tower("Fusion hub", (0, 0, 0.30), 0.56, 0.56, "mint")
        fusion_core = kit.moving_mesh([
            kit.bead("Mixed value", "mint", (0, 0, 1.18), 0.34, False),
            kit.ring("Mixed collar", "rail", (0, 0, 1.18), 0.48, 0.036, False, major_seg=24, minor_seg=8, rot=(0.45, 0.25, 0)),
        ])
        beams = []
        for index, row in enumerate(logits):
            weights = np.exp(row - row.max())
            weights /= weights.sum()
            beams.append(kit.moving_mesh([
                kit.line("Normalized attention weight", "amber" if w == max(weights) else "cyan",
                         points[index] if target != index else (0, 0, 1.18), points[target], 0.022 + w * 0.21, False, sides=10)
                for target, w in enumerate(weights)
            ]))
        pulse = kit.bead("Highest relevance", "amber", points[0], 0.24, False)
        for mode in range(6):
            target = points[int(logits[mode].argmax())]
            kit.track(pulse, mode, [points[mode], target, (0, 0, 1.32), (0, 0, 1.32)])
            kit.key(fusion_core, "rotation_euler", mode, [(0.0, (0, 0, 0)), (1.0, (0, 0, pi))])
            kit.key(fusion_core, "scale", mode, [(0.0, (1, 1, 1)), (0.68, (1.16, 1.16, 1.16)), (1.0, (1.0, 1.0, 1.0))])
            for index, beam in enumerate(beams):
                kit.visibility(beam, mode, mode == index)
        return kit


    def detection():
        kit = Lesson(4)
        kit.rail(4)
        kit.deck_plate("Detection radar surface", (0, 0.44, 0.16), (8.04, 3.96, 0.28))
        # Subtle engraved radar sweeps on the glass deck
        for r in (0.75, 1.48):
            kit.ring("Radar ring", "slate", (0, 0.44, 0.34), r, 0.022, True, major_seg=28, minor_seg=6)
        for x, z, c in ((-2.0, 1.22, "cyan"), (0.03, 2.16, "white"), (2.0, 1.08, "mint")):
            kit.line("Target stem", "slate", (x, 0.45, 0.34), (x, 0.45, z - 0.26), 0.028)
            kit.bead("Radar target", c, (x, 0.45, z), 0.31, True, ringed=True)
        boxes = []
        references = []
        for x, z in ((-2.0, 1.22), (0.03, 2.16), (2.0, 1.08)):
            points = [(x - 0.56, 0.53, z - 0.41), (x + 0.56, 0.53, z - 0.41), (x + 0.56, 0.53, z + 0.41),
                      (x - 0.56, 0.53, z + 0.41), (x - 0.56, 0.53, z - 0.41)]
            references.append(kit.moving_mesh([kit.line("Ground truth", "mint", a, b, 0.044, False, sides=8)
                                               for a, b in zip(points, points[1:])]))
            for offset, color in ((0, "amber"), (0.34, "cyan"), (-0.16, "rose")):
                a, b = x + offset - 0.66, x + offset + 0.66
                y = 0.24 - abs(offset) * 0.78
                rect = [(a, y, z - 0.48), (b, y, z - 0.48), (b, y, z + 0.48), (a, y, z + 0.48), (a, y, z - 0.48)]
                boxes.append(kit.moving_mesh([kit.line("Prediction box", color, k, l, 0.040, False, sides=8)
                                              for k, l in zip(rect, rect[1:])]))
        for mode in range(4):
            for reference in references:
                kit.visibility(reference, mode, mode == 3)
            for i, box in enumerate(boxes):
                rank = i % 3
                keep = mode == 0 or rank == 0 or mode == 2 and rank == 1
                kit.visibility(box, mode, keep)
                if keep:
                    original = tuple(box.location)
                    raised = (original[0], original[1], original[2] + 0.26)
                    kit.key(box, "location", mode, [(0, raised), (0.5, original), (1, original)])
        return kit


    def timeseries():
        kit = Lesson(4)
        kit.rail(4)
        kit.deck_plate("Timeline deck", (0, 0.49, 0.14), (8.04, 3.88, 0.28))
        points = [(x, 0.25, 1.24 + 0.52 * sin(x * 2) + x * 0.085) for x in np.linspace(-3.60, 3.60, 19)]
        kit.path("Time series", "rail", points, 0.052)
        for index, p in enumerate(points):
            kit.line("Tick stem", "slate", (p[0], p[1], 0.32), (p[0], p[1], p[2] - 0.08), 0.018)
            kit.bead("Observation", "cyan" if index < 13 else "amber", p, 0.105)
        # Framed causal boundary laser gate
        kit.pedestal_tower("Causal gate base", (1.62, 0.10, 0.30), 0.16, 0.24, "rose")
        kit.line("Future boundary", "rose", (1.62, 0.10, 0.44), (1.62, 0.10, 2.48), 0.064)
        kit.ring("Boundary crown", "rose", (1.62, 0.10, 2.48), 0.16, 0.028, True, major_seg=16, minor_seg=8)
        window = kit.box("History window", "cyan", (0, 0, 0), (1, 1, 1), False)
        sample = kit.bead("Selected observation", "rose", points[-2], 0.22, False)
        route = kit.moving_mesh([
            kit.line("Future leakage", "rose", a, b, 0.038, False, sides=8)
            for a, b in zip((points[-2], (1.35, -0.12, 2.18), points[6]), ((1.35, -0.12, 2.18), points[6]))
        ])
        for mode, past in enumerate((4, 8, 12, 8)):
            width = past * 0.45
            kit.key(window, "scale", mode, [(0, (width, 0.26, 0.18)), (1, (width, 0.26, 0.18))])
            rest = 1.48 - width / 2
            kit.track(window, mode, [(rest - 1.15, 0.22, 0.48), (rest, 0.22, 0.48), (rest, 0.22, 0.48)])
            kit.visibility(sample, mode, mode == 3)
            kit.visibility(route, mode, mode == 3)
            kit.track(sample, mode, [points[-2], (1.35, 0.25, 2.18), points[6], points[6]])
        return kit


    def tree():
        kit = Lesson(4)
        kit.rail(4)
        kit.deck_plate("Classification field", (0, 0.50, 0.14), (8.04, 3.88, 0.28))
        kit.line("Split divider", "rail", (-0.02, -1.24, 0.34), (-0.02, 2.24, 0.34), 0.036)
        for i in range(23):
            xx = ((i * 19) % 23) / 23
            yy = ((i * 7) % 23) / 23
            kit.bead("Class observation", "cyan" if (xx > 0.5) ^ (yy > 0.78) else "amber",
                     (-3.55 + xx * 3.32, -1.16 + yy * 3.22, 0.44), 0.102)
        partitions = [
            ((-1.88, -1.32, 0.48), (-1.88, 2.08, 0.48)),
            ((-3.56, 1.28, 0.48), (-1.88, 1.28, 0.48)),
            ((-1.88, 1.28, 0.48), (-0.16, 1.28, 0.48)),
            ((-2.76, -1.32, 0.48), (-2.76, 1.28, 0.48)),
            ((-0.74, 1.28, 0.48), (-0.74, 2.08, 0.48)),
        ]
        cuts = [kit.line("Feature threshold", "mint", a, b, 0.044, False, sides=8) for a, b in partitions]
        cut_sizes = [tuple(cut.scale) for cut in cuts]
        levels = [[(1.92, 0.48, 2.52)], [(0.92, 0.48, 1.78), (2.90, 0.48, 1.78)],
                  [(0.46, 0.48, 0.96), (1.38, 0.48, 0.96), (2.44, 0.48, 0.96), (3.40, 0.48, 0.96)]]
        branches = []
        for depth, (parents, children) in enumerate(zip(levels, levels[1:])):
            for i, child in enumerate(children):
                branch = kit.line("Tree branch", "rail", parents[i // 2], child, 0.048, False, sides=8)
                branches.append((branch, depth, tuple(branch.scale)))
        for i, nodes in enumerate(levels):
            for x, y, z in nodes:
                if i == 2:
                    kit.line("Leaf stand", "slate", (x, y, 0.32), (x, y, z - 0.14), 0.026)
                kit.bead("Decision node", "amber" if i < 2 else "cyan", (x, y, z), 0.165, True, ringed=(i == 0))
        for mode in range(4):
            for index, (cut, size) in enumerate(zip(cuts, cut_sizes)):
                final = size if index < (1, 3, 5, 3)[mode] else (0.001,) * 3
                kit.key(cut, "scale", mode, [(0, (0.001,) * 3), (0.78, final), (1, final)])
            for branch, depth, size in branches:
                final = size if depth < min(mode + 1, 2) else (0.001,) * 3
                kit.key(branch, "scale", mode, [(0, (0.001,) * 3), (0.58, final), (1, final)])
        token = kit.bead("Sample being routed", "white", levels[0][0], 0.20, False)
        for mode in range(4):
            result = levels[1][int(mode != 0)] if mode == 0 else levels[2][mode - 1]
            kit.track(token, mode, [levels[0][0], levels[1][int(mode > 1)], result, result])
        return kit


    def optimizers():
        kit = Lesson(4)
        kit.rail(4)
        kit.deck_plate("Optimizer terrain", (0, 0.48, 0.14), (8.10, 3.88, 0.28))
        surface = lambda x, y: (x, y, 0.44 + 0.038 * x * x + 0.62 * y * y)
        for y in (-1.18, -0.78, -0.39, 0.0, 0.39, 0.78, 1.18):
            kit.path("Loss contours", "slate" if abs(y) > 0.1 else "rail",
                     [surface(x, y) for x in np.linspace(-3.38, 3.38, 17)], 0.032)
        for x in (-3.0, -1.5, 0.0, 1.5, 3.0):
            kit.path("Valley cross", "slate", [surface(x, y) for y in np.linspace(-1.18, 1.18, 11)], 0.024)
        kit.line("Valley axis", "mint", (-3.38, 0, 0.86), (3.38, 0, 0.86), 0.048)
        kit.ring("Valley goal", "mint", (0.0, 0.0, 0.48), 0.32, 0.034, True, major_seg=22, minor_seg=8)
        probe = kit.bead("Optimizer probe", "amber", surface(-3.2, 1.12), 0.25, False)
        trail = kit.bead("Previous position", "cyan", surface(-3.2, 1.12), 0.15, False)
        routes = []
        for mode in range(4):
            v, m, x = np.zeros(2), np.zeros(2), np.array([-3.2, 1.12])
            path = [surface(*x)]
            for i in range(1, 13):
                grad = np.array([0.076, 1.32]) * x
                if mode in (1, 3):
                    m = 0.78 * m + 0.22 * grad
                if mode in (2, 3):
                    v = 0.87 * v + 0.13 * grad ** 2
                if mode == 0:
                    x -= 1.25 * grad
                elif mode == 1:
                    x -= 1.58 * m
                elif mode == 2:
                    x -= 0.26 * grad / (np.sqrt(v) + 0.05)
                else:
                    x = x * 0.987 - 0.31 * (m / (1 - 0.78 ** i)) / (np.sqrt(v / (1 - 0.87 ** i)) + 0.05)
                path.append(surface(*x))
            positions = [(px, py, pz + 0.20) for px, py, pz in path]
            routes.append(kit.path("Optimizer trajectory", "amber", positions, 0.042, False, sides=8))
            kit.track(probe, mode, positions)
            kit.track(trail, mode, positions[:1] + positions[:-1])
        for mode in range(4):
            for i, route in enumerate(routes):
                kit.visibility(route, mode, i == mode)
        return kit


    # =====================================================================
    # SECTOR III · 3.1 – 3.9 (Imported from modular sector3_exhibits.py)
    # =====================================================================

    return {
        "1.1": training, "1.2": loss, "1.3": learning_rate, "1.4": data_split, "1.5": fit,
        "2.1": neural_layers, "2.2": convolution, "2.3": attention, "2.4": detection,
        "2.5": timeseries, "2.6": tree, "2.7": optimizers,
        "3.1": lambda: s3.augmentation(Lesson),
        "3.2": lambda: s3.hard_samples(Lesson),
        "3.3": lambda: s3.early_stopping(Lesson),
        "3.4": lambda: s3.freeze_finetune(Lesson),
        "3.5": lambda: s3.lora_adapter(Lesson),
        "3.6": lambda: s3.multimodal_clip(Lesson),
        "3.7": lambda: s3.continual_ewc(Lesson),
        "3.8": lambda: s3.diagnostics(Lesson),
        "3.9": lambda: s3.ablation_study(Lesson),
    }


def regional(kit, name):
    """The three free-running exhibits at islands without chapter controls."""
    ring, segment = kit.ring, kit.line

    def cylinder(label, color, radius, height, point, sides):
        return kit.disc(label, color, point, radius, height, sides=sides)

    def signal(label, color, points, size=0.21):
        obj = kit.bead(label, color, points[0], size, static=False)
        kit.track(obj, 0, points)

    def start(rail, warm, blue):
        points = [(2.35 * cos(i * 2 * pi / 28), 2.35 * sin(i * 2 * pi / 28), 0.72) for i in range(29)]
        ring("Loop track", rail, (0, 0, 0.72), 2.35, 0.048, major_seg=36, minor_seg=10)
        for i in range(5):
            angle = i * 2 * pi / 5
            x, y = 2.35 * cos(angle), 2.35 * sin(angle)
            cylinder("Training stage", warm, 0.25, 0.72, (x, y, 0.46), 18)
            ring("Stage collar", rail, (x, y, 0.80), 0.28, 0.032, 18, 8)
        signal("Data batch", blue, points)
        signal("Return packet", warm, points[14:-1] + points[:15], 0.18)


    def architecture(rail, warm, blue):
        layers = [[(x, y, 0.62 + row * 0.40) for row, y in enumerate((-1.28, 0, 1.28))]
                  for x in (-2.25, 0, 2.25)]
        for layer in layers:
            for point in layer:
                cylinder("Feature node", warm, 0.24, point[2], (point[0], point[1], point[2] / 2), 18)
                ring("Node rim", rail, (point[0], point[1], point[2]), 0.26, 0.028, 18, 8)
        for left, right in zip(layers, layers[1:]):
            for a in left:
                for b in right:
                    if abs(a[1] - b[1]) < 1.4:
                        segment("Connection", rail, a, b, 0.034)
        for row in range(3):
            signal("Activation", blue, [layer[row] for layer in layers], 0.18)


    def tuning(rail, warm, blue):
        red = "rose"
        for y, track in zip((-1.32, 0, 1.32), (
            [-2.45, -2.05, -1.75, -1.52, -1.28, -1.10],
            [-2.45, -1.08, -0.42, -0.13, -0.035, 0],
            [-1.20, 1.42, -1.65, 1.92, -2.22, 2.46],
        )):
            height = lambda x: 0.28 + 0.19 * x * x
            points = [(-2.60 + i * 5.2 / 24, y, height(-2.60 + i * 5.2 / 24)) for i in range(25)]
            for a, b in zip(points, points[1:]):
                segment("Loss surface section", rail, a, b, 0.044)
            color = blue if y < 0 else warm if y == 0 else red
            signal("Update step", color, [(x, y, height(x) + 0.18) for x in track])

    cylinder("Grounded plinth", "deck", 3.16, 0.24, (0, 0, 0.10), 36)
    cylinder("Glass deck", "glass", 2.82, 0.05, (0, 0, 0.23), 36)
    ring("Outer bronze rim", "rail", (0, 0, 0.24), 3, 0.055, 36, 10)
    {"sector-start": start, "sector-arch": architecture, "sector-deep": tuning}[name]("rail", "amber", "cyan")
