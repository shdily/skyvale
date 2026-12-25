"""Build the original adventurer rig in scene units. Run Blender with -b -P."""

from math import cos, exp, pi, sin
from pathlib import Path

import bpy
from mathutils import Vector


def vec(point):
    x, y, z = point
    return Vector((x, -z, y))


def pbr(name, color, roughness=0.8, metalness=0.0, glow=0.0):
    def linear(channel):
        return channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4

    rgb = tuple(linear(int(color[n:n + 2], 16) / 255) for n in (0, 2, 4))
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat["adventurer_finish"] = "emissive" if glow else "metal" if metalness > 0.10 else "matte"
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metalness
    shader.inputs["Emission Color"].default_value = (*rgb, 1)
    shader.inputs["Emission Strength"].default_value = glow
    return mat


def pivot(name, parent, location):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = vec(location)
    return obj


def sculpt(name, parent, vertices, faces, mat, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([vec(v) for v in vertices], [], faces)
    mesh.materials.append(mat)
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def loft(name, parent, x, rings, mat, sides=12, smooth=True):
    """rings are (height, x radius, z radius, z centre) in parent space."""
    verts = [
        (x + rx * cos(i * 2 * pi / sides), y, z + rz * sin(i * 2 * pi / sides))
        for (y, rx, rz, z) in rings for i in range(sides)
    ]
    faces = [tuple(range(sides))]
    for index in range(len(rings) - 1):
        k = index * sides
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((k + i, k + i + sides, k + j + sides, k + j))
    last = (len(rings) - 1) * sides
    faces.append(tuple(reversed(range(last, last + sides))))
    return sculpt(name, parent, verts, faces, mat, smooth)


def ellipsoid(name, parent, center, scale, mat, sides=12, smooth=True):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=sides, ring_count=8)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = vec(center)
    obj.scale = (scale[0], scale[2], scale[1])
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = smooth
    return obj


def tube(name, parent, a, b, start, end, mat, sides=8):
    direction = vec(b) - vec(a)
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=start, radius2=end, depth=direction.length)
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.location = (vec(a) + vec(b)) / 2
    obj.rotation_euler = direction.to_track_quat("Z", "Y").to_euler()
    obj.data.materials.append(mat)
    return obj


def panel(name, parent, outline, thickness, mat):
    vertices = [(x, y, z + depth) for depth in (-thickness / 2, thickness / 2) for x, y, z in outline]
    count = len(outline)
    faces = [tuple(reversed(range(count))), tuple(range(count, count * 2))]
    for i in range(count):
        j = (i + 1) % count
        faces.append((i, j, j + count, i + count))
    obj = sculpt(name, parent, vertices, faces, mat)
    return obj


def patch(name, parent, center, sx, sy, thickness, mat):
    x, y, z = center
    outline = [
        (x - sx, y - sy * 0.72, z), (x - sx * 0.76, y - sy, z),
        (x + sx * 0.76, y - sy, z), (x + sx, y - sy * 0.72, z),
        (x + sx, y + sy * 0.72, z), (x + sx * 0.76, y + sy, z),
        (x - sx * 0.76, y + sy, z), (x - sx, y + sy * 0.72, z),
    ]
    return panel(name, parent, outline, thickness, mat)


def draped_cloth(name, parent, shape, wool, lining, binding, across=20):
    """Build both sides of a folded cloth and sew the binding into its mesh."""
    rows = (0, 0.12, 0.25, 0.39, 0.54, 0.68, 0.81, 0.90, 0.921, 0.973, 1)
    stride = across + 1
    fabric = [shape(i / across, t) for t in rows for i in range(stride)]
    count = len(fabric)
    vertices = [point[:3] for point in fabric]
    vertices += [(x, y, z + 0.018) for x, y, z, _ in fabric]
    faces = []
    surfaces = []
    for row in range(len(rows) - 1):
        for i in range(across):
            a = row * stride + i
            quad = (a, a + 1, a + stride + 1, a + stride)
            faces.extend((quad, tuple(k + count for k in reversed(quad))))
            surfaces.extend((2 if row == len(rows) - 3 else 0, 1))
    perimeter = list(range(stride))
    perimeter += [row * stride + across for row in range(1, len(rows))]
    perimeter += [count - i - 1 for i in range(1, stride)]
    perimeter += [row * stride for row in range(len(rows) - 2, 0, -1)]
    for a, b in zip(perimeter, perimeter[1:] + perimeter[:1]):
        faces.append((a + count, b + count, b, a))
        surfaces.append(0)

    obj = sculpt(name, parent, vertices, faces, wool, True)
    obj.data.materials.append(lining)
    obj.data.materials.append(binding)
    variation = obj.data.attributes.new('ClothNap', 'FLOAT', 'POINT')
    for idx, (_, _, _, tone) in enumerate(fabric):
        variation.data[idx].value = tone
    for polygon, index in zip(obj.data.polygons, surfaces):
        polygon.material_index = index
        if polygon.index >= 2 * across * (len(rows) - 1):
            polygon.use_smooth = False
    return obj


def coat_drape(side):
    width = 0.193 if side < 0 else 0.159
    length = 0.74 if side < 0 else 0.64

    def shape(u, t):
        w = 2 * u - 1
        hang = length + 0.086 * cos((w - side * 0.20) * pi / 2) - 0.01 * side * w
        x = w * width * (0.89 + 0.15 * t) + side * t * 0.033
        y = -0.033 + 0.028 * side * w - t * hang
        # Folds fan out from the waist. Narrow creases sit between rounded ribs.
        swell = 0.37 + 0.63 * sin(t * pi * 0.59)
        guide = w + side * (0.17 * t * t + 0.065 * sin(t * pi))
        guide += 0.12 * sin(1.34 * pi * w + 1.8 * t + side * 0.55)
        rib = cos((guide + 0.10) * 2.88 * pi) * (0.85 + 0.15 * cos(0.7 + 2.6 * w - t))
        crease = exp(-((guide - 0.19) / 0.17) ** 2)
        turn = 0.016 * exp(-((t - 0.46 - 0.18 * side * w) / 0.09) ** 2)
        z = -0.012 - 0.218 * t + 0.030 * w * w - swell * (0.052 * rib - 0.018 * crease) - turn
        return x, y, z, 0.073 * rib - 0.07 * crease - 0.036 * (1 - t)

    return shape


def scarf_drape(u, t):
    w = 2 * u - 1
    guide = w + 0.22 * sin(t * pi)
    rib = cos((guide + 0.14) * 1.5 * pi)
    x = -0.003 - 0.262 * t + 0.078 * (1 - 0.25 * t) * w + 0.056 * sin(pi * t)
    y = 0.036 - t * (0.55 - 0.037 * w * w) + 0.032 * w
    z = 0.029 - 0.263 * t + 0.042 * t * w - (0.020 + 0.016 * t) * rib
    return x, y, z, 0.078 * rib


def lowered_hood(parent, wool, lining):
    vertices = []
    steps = 24
    # Roll the cloth inward around the opening so it has a lip and a hollow.
    rings = ((1, -0.235), (0.91, -0.293), (0.69, -0.348), (0.48, -0.316), (0.23, -0.294))
    for radius, depth in rings:
        for n in range(steps):
            theta = n * 2 * pi / steps
            x = -0.076 + (1 - radius) * 0.036 + radius * (0.272 * cos(theta) + 0.053 * sin(theta))
            y = 0.256 + radius * ((0.179 + 0.036 * cos(theta)) * sin(theta) - 0.028 * cos(2 * theta))
            z = depth + radius * (0.023 * sin(3 * theta + 0.25) + 0.010 * cos(5 * theta) - 0.014 * cos(theta))
            vertices.append((x, y, z))
    faces = []
    for i in range(len(rings) - 1):
        for j in range(steps):
            a = i * steps + j
            b = i * steps + (j + 1) % steps
            faces.append((a, b, b + steps, a + steps))
    faces.extend((tuple(reversed(range(steps))), tuple(range(len(vertices) - steps, len(vertices)))))
    obj = sculpt('Draped hood with rolled opening', parent, vertices, faces, wool, True)
    obj.data.materials.append(lining)
    for polygon in obj.data.polygons[steps * 3:]:
        if polygon.index != len(faces) - 2:
            polygon.material_index = 1


def expedition_satchel(torso, leather, flap_leather, brass, dial, amber):
    # Flatten the contact side against the coat and let the loaded bag bulge
    # toward the chase camera. The narrow lower section frames the coat tails.
    cx, sides = 0.045, 16
    rings = [(-0.255, 0.19, 0.073), (-0.220, 0.253, 0.108),
             (-0.117, 0.288, 0.132), (0.022, 0.292, 0.131),
             (0.120, 0.265, 0.112), (0.155, 0.220, 0.084)]
    vertices, faces = [], []
    for y, width, depth in rings:
        for i in range(sides):
            angle = 2 * pi * i / sides
            x, z = cos(angle), sin(angle)
            vertices.append((cx + width * x / max(abs(x), 1e-6) ** 0.45,
                             y - 0.012 * x,
                             -0.293 + depth * z / max(abs(z), 1e-6) ** 0.38))
    for row in range(len(rings) - 1):
        for i in range(sides):
            a, b = row * sides + i, row * sides + (i + 1) % sides
            faces.append((a, a + sides, b + sides, b))
    faces.extend([tuple(range(sides)), tuple(reversed(range(len(vertices) - sides, len(vertices))))])
    sculpt("Full grain leather gusset", torso, vertices, faces, leather, True)

    # Follow the top fold out over the curved back, then cut a scalloped hem.
    # A return at its edge exposes the darker cut edge of the hide in profile.
    flap_rows = [(0.265, -0.323, 0.131), (0.266, -0.390, 0.155),
                 (0.266, -0.448, 0.109), (0.255, -0.457, -0.021),
                 (0.239, -0.452, -0.112), (0.237, -0.439, -0.116)]
    vertices, faces = [], []
    for row, (width, depth, height) in enumerate(flap_rows):
        for i in range(9):
            t = (i - 4) / 4
            hem_lift = abs(t) ** 1.5 * 0.085 if row >= 4 else 0
            vertices.append((cx + t * width, height + hem_lift - t * 0.014,
                             depth + t * t * 0.061))
    for row in range(len(flap_rows) - 1):
        for i in range(8):
            a = row * 9 + i
            faces.append((a, a + 1, a + 10, a + 9))
    flap = sculpt("Turned saddle leather flap", torso, vertices, faces, flap_leather, True)
    flap.data.materials.append(leather)
    for face in flap.data.polygons[-8:]:
        face.material_index = 1

    for side in (-1, 1):
        vertices, faces = [], []
        for offset, height, depth in [(0.19, -0.209, -0.390), (0.202, -0.14, -0.425),
                                     (0.203, -0.043, -0.434), (0.208, 0.092, -0.427),
                                     (0.214, 0.160, -0.367), (0.244, 0.232, -0.204),
                                     (0.258, 0.324, -0.108), (0.252, 0.363, 0.014),
                                     (0.242, 0.291, 0.172), (0.188, 0.082, 0.236),
                                     (0.161, -0.161, 0.197)]:
            x = cx + side * offset
            vertices.extend([(x - 0.017, height, depth), (x + 0.017, height, depth)])
        for i in range(0, len(vertices) - 2, 2):
            faces.append((i, i + 1, i + 3, i + 2))
        sculpt("Wrapped pack harness", torso, vertices, faces, leather, True)
        patch("Harness brass keeper", torso, (cx + side * 0.202, -0.130, -0.430),
              0.023, 0.011, 0.010, brass)

    tube("Compass bezel", torso, (cx, -0.021, -0.451), (cx, -0.021, -0.472), 0.081, 0.073, brass, 16)
    tube("Recessed compass dial", torso, (cx, -0.021, -0.470), (cx, -0.021, -0.475), 0.061, 0.059, dial, 16)
    panel("Amber compass needle", torso, [(cx + 0.024, 0.032, -0.478),
          (cx + 0.016, -0.030, -0.478), (cx - 0.024, -0.076, -0.478),
          (cx - 0.017, -0.013, -0.478)], 0.005, amber)


def combine_rigid_parts():
    matte = pbr("Adventurer matte finish", "FFFFFF", 0.83)
    metal = pbr("Adventurer brushed trim", "FFFFFF", 0.50, 0.37)
    emissive = pbr("Adventurer amber inlay", "FFFFFF", 0.35, 0.13, 0.30)
    shader = emissive.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Emission Color"].default_value = (0.86, 0.43, 0.15, 1)
    finishes = {"matte": matte, "metal": metal, "emissive": emissive}

    parents = [obj for obj in bpy.context.scene.objects if obj.type == "EMPTY"]
    for rig in parents:
        parts = [obj for obj in rig.children if obj.type == "MESH"]
        if not parts:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in parts:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        if len(parts) > 1:
            bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = f"{rig.name}_render"
        bpy.ops.object.editmode_toggle()
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.editmode_toggle()

        # Vertex colors keep the full authored palette in three lighting
        # finishes, avoiding another primitive for every tiny colored detail.
        mesh = obj.data
        colors = mesh.color_attributes.new(name="AdventurerColor", type="FLOAT_COLOR", domain="CORNER")
        fabric = mesh.attributes.get('ClothNap')
        palette = list(mesh.materials)
        finish_names = list(dict.fromkeys(material["adventurer_finish"] for material in palette))
        finish_indices = {name: index for index, name in enumerate(finish_names)}
        polygon_finishes = []
        for polygon in mesh.polygons:
            source = palette[polygon.material_index]
            polygon_finishes.append(finish_indices[source["adventurer_finish"]])
            for corner in polygon.loop_indices:
                rgb = source.diffuse_color
                tone = 1 + fabric.data[mesh.loops[corner].vertex_index].value if fabric else 1
                colors.data[corner].color = (*[channel * tone for channel in rgb[:3]], rgb[3])
        mesh.materials.clear()
        for name in finish_names:
            mesh.materials.append(finishes[name])
        for polygon, finish in zip(mesh.polygons, polygon_finishes):
            polygon.material_index = finish


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    cloth = pbr("Petrol blue linen", "27494C")
    seam = pbr("Neck and cuff piping", "4F7976")
    wool = pbr("Red clay wool", "AD4E36", 0.93)
    lining = pbr("Scarlet folds", "743120", 0.9)
    ivory = pbr("Painted ivory guard", "DFBC8D", 0.58, 0.12)
    brass = pbr("Brushed brass", "BD8A50", 0.49, 0.55)
    linen = pbr("Unbleached trim", "E1AE70", 0.9)
    skin = pbr("Chestnut", "C78C63", 0.82)
    shadow_skin = pbr("Warm ochre", "A96347", 0.83)
    glaze = pbr("Amber core", "EEB565", 0.32, 0.2, 0.35)
    hair = pbr("Deep walnut hair", "33221F", 0.77)
    strand = pbr("Chestnut hair edge", "634034", 0.8)
    leather = pbr("Russet leather", "604136", 0.9)
    sole = pbr("Rubber and cast steel", "232D32", 0.72, 0.12)
    pants = pbr("Slate trousers", "303B3E", 0.89)
    eye_white = pbr("Warm ivory iris surround", "DEC4A6", 0.66)
    eye = pbr("Deep green iris", "243D38", 0.47)

    root = pivot("adventurer_asset", None, (0, 0, 0))
    hips = pivot("hips", root, (0, 1.38, 0))
    torso = pivot("chest", hips, (0, 0.45, 0))
    neck = pivot("head", torso, (0, 0.54, 0.015))

    loft("Padded hip trousers", hips, 0, [
        (-0.18, 0.31, 0.19, -0.015), (0.04, 0.34, 0.224, 0), (0.21, 0.252, 0.179, 0),
    ], pants)
    loft("Wrapped utility belt", hips, 0, [
        (0.107, 0.336, 0.231, 0), (0.235, 0.309, 0.216, 0),
    ], leather, 14)
    patch("Square clasp", hips, (0, 0.17, 0.236), 0.111, 0.074, 0.056, brass)
    patch("Clasp enamel", hips, (0, 0.17, 0.271), 0.055, 0.039, 0.02, cloth)
    patch("Pouch", hips, (-0.30, 0.07, -0.12), 0.113, 0.16, 0.114, leather)
    patch("Pouch lid", hips, (-0.3, 0.15, -0.19), 0.115, 0.07, 0.06, brass)

    loft("Woven coat", torso, 0, [
        (-0.36, 0.276, 0.193, 0), (-0.15, 0.313, 0.213, 0.005),
        (0.125, 0.435, 0.25, 0.005), (0.30, 0.424, 0.23, 0.01),
        (0.385, 0.235, 0.156, 0.015),
    ], cloth, 14)
    panel("Slanted chest placket", torso, [
        (-0.26, -0.21, 0.145), (-0.19, -0.24, 0.18), (0.22, 0.28, 0.225),
        (0.15, 0.35, 0.205), (0.02, 0.19, 0.255),
    ], 0.024, seam)
    for i in range(3):
        ellipsoid("Brass coat fastening", torso, (0.16 - i * 0.086, 0.24 - i * 0.12, 0.245), (0.035, 0.038, 0.025), brass, 8)

    # The cowl and pack keep the protagonist recognizable from the chase camera.
    loft("Raised terracotta cowl", torso, 0, [
        (0.29, 0.282, 0.21, -0.025), (0.36, 0.26, 0.213, -0.027),
        (0.48, 0.202, 0.164, 0.007), (0.514, 0.191, 0.151, 0.012),
    ], wool)
    loft("Scarf welt", torso, 0, [
        (0.438, 0.229, 0.182, 0.001), (0.467, 0.221, 0.175, 0.004),
    ], linen, 12)
    lowered_hood(torso, wool, lining)
    expedition_satchel(torso, leather, pbr("Saddle leather", "9B6948"), brass, cloth, glaze)

    for side, suffix in [(-1, "l"), (1, "r")]:
        cloth_joint = pivot(f"coat_{suffix}", hips, (side * 0.175, 0.13, -0.275))
        draped_cloth("Wool coat with weighted folds", cloth_joint, coat_drape(side), wool, lining, linen)

        shoulder = pivot(f"upper_arm_{suffix}", torso, (side * 0.446, 0.255, 0.007))
        elbow = pivot(f"forearm_{suffix}", shoulder, (side * 0.04, -0.446, -0.007))
        wrist = pivot(f"hand_{suffix}", elbow, (side * 0.024, -0.366, 0.013))
        loft("Woven upper sleeve", shoulder, side * 0.013, [
            (-0.447, 0.11, 0.112, -0.006), (-0.33, 0.127, 0.129, -0.005),
            (-0.085, 0.158, 0.145, 0), (0.081, 0.128, 0.111, 0),
        ], cloth)
        ellipsoid("Sculpted shoulder armor", shoulder, (side * 0.059, 0.008, -0.005), (0.199, 0.137, 0.184), ivory, 10, False)
        ellipsoid("Segmented brass shoulder plate", shoulder, (side * 0.137, -0.063, -0.009), (0.105, 0.088, 0.162), brass, 10, False)
        loft("Leather bracer", elbow, side * 0.014, [
            (-0.363, 0.086, 0.082, 0.017), (-0.278, 0.113, 0.111, 0.006),
            (-0.105, 0.129, 0.124, 0.002), (0.03, 0.109, 0.106, 0),
        ], leather)
        loft("Bracer rim", elbow, side * 0.015, [
            (-0.324, 0.105, 0.103, 0.012), (-0.285, 0.114, 0.113, 0.01),
        ], brass, 10, False)
        ellipsoid("Glove", wrist, (side * 0.014, -0.079, 0.004), (0.088, 0.115, 0.085), leather, 10)
        ellipsoid("Glove thumb", wrist, (-side * 0.049, -0.074, 0.067), (0.041, 0.067, 0.035), shadow_skin, 8)

        thigh = pivot(f"upper_leg_{suffix}", hips, (side * 0.204, -0.015, 0))
        shin = pivot(f"shin_{suffix}", thigh, (0, -0.62, 0))
        ankle = pivot(f"ankle_{suffix}", shin, (0, -0.64, 0))
        loft("Tapered trousers", thigh, 0, [
            (-0.63, 0.123, 0.12, -0.008), (-0.42, 0.139, 0.143, 0.006),
            (-0.197, 0.163, 0.177, 0.013), (0.132, 0.162, 0.188, -0.005),
        ], pants)
        patch("Ivory kneepad", shin, (0, -0.056, 0.134), 0.117, 0.166, 0.083, ivory)
        patch("Kneepad marking", shin, (0, -0.063, 0.183), 0.042, 0.081, 0.024, brass)
        loft("Walking boot upper", shin, 0, [
            (-0.66, 0.123, 0.125, 0), (-0.45, 0.126, 0.132, 0),
            (-0.257, 0.146, 0.138, -0.006), (-0.139, 0.139, 0.133, -0.002),
        ], leather)
        for y in (-0.278, -0.397):
            loft("Boot strap", shin, 0, [
                (y - 0.021, 0.151, 0.142, -0.005), (y + 0.019, 0.149, 0.141, -0.005),
            ], sole, 10)
        loft("Chisel toe", ankle, 0, [
            (-0.101, 0.126, 0.207, 0.078), (-0.052, 0.141, 0.225, 0.074),
            (0.016, 0.137, 0.215, 0.058), (0.121, 0.107, 0.112, 0.001),
        ], leather, 12)
        loft("Boot outsole", ankle, 0, [
            (-0.105, 0.131, 0.214, 0.074), (-0.057, 0.147, 0.233, 0.075),
        ], sole, 12, False)
        if side == 1:
            tool = pivot("trail_sabre", wrist, (0.01, -0.087, 0.044))
            tube("Wrapped grip", tool, (0, 0, -0.156), (0, 0, 0.105), 0.044, 0.043, leather, 8)
            tube("Brass pommel", tool, (0, 0, -0.192), (0, 0, -0.139), 0.051, 0.046, brass, 8)
            tube("Brass knuckle guard", tool, (-0.152, -0.004, 0.134), (0.149, -0.004, 0.134), 0.026, 0.035, brass, 8)
            blade = [
                (-0.061, 0.155), (-0.08, 0.34), (-0.063, 0.664),
                (-0.027, 0.849), (0.059, 0.677), (0.073, 0.35), (0.047, 0.155),
            ]
            verts = [(x, y, z) for y in (-0.018, 0.018) for x, z in blade]
            count = len(blade)
            faces = [tuple(range(count)), tuple(reversed(range(count, count * 2)))]
            faces += [(i, i + count, (i + 1) % count + count, (i + 1) % count) for i in range(count)]
            sculpt("Ivory trail sabre", tool, verts, faces, ivory)
            tube("Amber sabre inlay", tool, (0.005, 0.026, 0.185), (-0.008, 0.027, 0.717), 0.012, 0.005, glaze, 5)
            pivot("attack_tip", tool, (0, 0, 0.83))

    loft("Neck", neck, 0, [(-0.12, 0.109, 0.105, 0), (0.09, 0.121, 0.115, 0.011)], skin)
    loft("Shaped face and jaw", neck, 0, [
        (0.012, 0.092, 0.108, 0.046), (0.064, 0.149, 0.148, 0.035),
        (0.155, 0.212, 0.176, 0.02), (0.275, 0.238, 0.206, 0.014),
        (0.388, 0.217, 0.206, -0.003), (0.466, 0.135, 0.149, -0.015),
    ], skin, 16)
    ellipsoid("Nose", neck, (0, 0.205, 0.212), (0.047, 0.065, 0.073), skin, 10)
    ellipsoid("Lip", neck, (0, 0.103, 0.185), (0.067, 0.014, 0.016), shadow_skin, 10)
    for side in (-1, 1):
        ellipsoid("Ear", neck, (side * 0.23, 0.186, 0.013), (0.054, 0.089, 0.053), skin, 10)
        ellipsoid("Ear bowl", neck, (side * 0.252, 0.185, 0.038), (0.026, 0.052, 0.031), shadow_skin, 8)
        ellipsoid("Eye", neck, (side * 0.100, 0.265, 0.202), (0.058, 0.027, 0.018), eye_white, 10)
        ellipsoid("Iris", neck, (side * 0.100, 0.264, 0.22), (0.021, 0.022, 0.010), eye, 8)
        tube("Brow", neck, (side * 0.059, 0.319, 0.205), (side * 0.15, 0.309, 0.193), 0.018, 0.011, hair, 7)
    loft("Swept hair crown", neck, 0, [
        (0.22, 0.225, 0.134, -0.095), (0.32, 0.254, 0.178, -0.08),
        (0.409, 0.254, 0.214, -0.028), (0.488, 0.211, 0.165, -0.022),
        (0.533, 0.114, 0.1, -0.026),
    ], hair, 14)
    panel("Sculpted side swept fringe", neck, [
        (-0.235, 0.403, 0.107), (-0.233, 0.304, 0.164), (-0.108, 0.35, 0.208),
        (0.08, 0.282, 0.234), (0.246, 0.344, 0.157), (0.17, 0.445, 0.161),
        (-0.043, 0.473, 0.168),
    ], 0.043, hair)
    panel("Sunlit hair strand", neck, [
        (-0.195, 0.403, 0.158), (-0.139, 0.384, 0.187), (0.091, 0.313, 0.241),
        (0.019, 0.389, 0.226), (-0.032, 0.432, 0.21),
    ], 0.009, strand)
    ellipsoid("Tied hair knot", neck, (0.067, 0.257, -0.239), (0.13, 0.131, 0.093), hair, 10, False)
    tube("Copper hair tie", neck, (0.068, 0.207, -0.282), (0.072, 0.163, -0.286), 0.065, 0.055, brass, 8)
    ellipsoid("Back hair tail", neck, (0.075, 0.101, -0.288), (0.073, 0.1, 0.056), strand, 10)

    scarf = pivot("scarf", torso, (-0.159, 0.394, -0.266))
    draped_cloth("Loose scarf with folded selvedge", scarf, scarf_drape, wool, lining, linen, 12)

    combine_rigid_parts()
    target = Path(__file__).resolve().parents[2] / "public" / "models" / "adventurer.glb"
    bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", export_animations=False,
                              export_vertex_color="NAME", export_vertex_color_name="AdventurerColor")


if __name__ == "__main__":
    build()
