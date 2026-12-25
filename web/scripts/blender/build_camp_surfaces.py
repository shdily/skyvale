"""Build the camp's dressed-stone and hewn-timber profiles and UV finishes in Blender."""

import json
from math import cos, exp, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Vector, noise


ROOT = Path(__file__).resolve().parents[2]
TEXTURES = ROOT / "public" / "media" / "camp-surfaces"
TAU = 2 * pi


def sample(x, y, frequency, seed):
    return noise.noise_vector(Vector((x * frequency, y * frequency, seed)),
                              noise_basis="PERLIN_ORIGINAL")[0]


def timber(u, v):
    sway = 0.061 * sin(v * TAU * 0.86 + 0.6) + 0.031 * sample(u * 1.8, v, 3, 8)
    grain = u + sway + 0.029 * sin(u * TAU * 2.3 + v * 2.1)
    knot_shade = 0.0
    knot_ridge = 0.0
    for x, y, width, length in ((0.31, 0.35, 0.17, 0.052), (0.69, 0.73, 0.11, 0.038)):
        dx = (u - x + sway * 0.48) / width
        dy = (v - y + 0.016 * (u - x)) / length
        radius = sqrt(dx * dx + dy * dy)
        influence = exp(-0.32 * radius * radius)
        grain += (u - x) * influence * 0.80
        core = exp(-5.3 * radius * radius)
        rings = (0.5 + 0.5 * sin(radius * 10.0 + 0.3)) ** 4 * exp(-0.75 * radius * radius)
        knot_shade += core * 42 + rings * 24
        knot_ridge -= core * 0.065 + rings * 0.032

    band = sin(TAU * (grain * 5.4 + 0.24 * sample(u * 2.8, v * 0.72, 3, 13)))
    fiber = sin(TAU * (grain * 22.0 + 0.32 * sample(u * 2.7, v * 0.8, 5, 7)))
    split = max(0.0, sin(TAU * grain * 4.75 + 0.45)) ** 14
    split *= 0.43 + 0.57 * sin(pi * v) ** 2
    chatter = sample(u * 2.6, v * 0.68, 9, 28)
    weather = sample(u * 1.4, v * 0.52, 4, 37)
    tone = band * (8.5 + 4.3 * weather) + fiber * 3.2 - split * 25 + chatter * 11 + weather * 12 - knot_shade
    raised = band * 0.037 + fiber * 0.009 - split * 0.064 + chatter * 0.022 + knot_ridge
    return (144 + tone, 104 + tone * 0.83, 72 + tone * 0.68), raised


def stone(u, v):
    mottle = sample(u, v, 4.9, 42) * 0.60 + sample(u, v, 12, 22) * 0.29
    grain = sample(u, v, 45, 19)
    vein = v * 3.2 + u * 0.34 + sample(u * 0.7, v, 3, 48) * 0.10
    ledge = (0.5 + 0.5 * sin(TAU * vein)) ** 11
    sediment = sin(TAU * (vein * 1.8 + 0.27))
    pits = max(0.0, sample(u, v, 26, 31) - 0.18) * 3.6
    calcite = max(0.0, sample(u, v, 8, 14))
    shade = mottle * 29 + grain * 9 - ledge * 14 + sediment * 5 - pits * 18
    raised = mottle * 0.075 + grain * 0.012 - ledge * 0.055 + sediment * 0.022 - pits * 0.054
    return (188 + shade + calcite * 9, 185 + shade, 172 + shade - calcite * 5), raised


def save_pixels(name, size, data):
    image = bpy.data.images.new(name, width=size, height=size, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(data)
    image.filepath_raw = str(TEXTURES / f"{name}.png")
    image.file_format = "PNG"
    image.save()
    bpy.data.images.remove(image)


def write_finish(name, surface):
    color_size = 256
    normal_size = 128
    colors = []
    for y in range(color_size):
        for x in range(color_size):
            color, _ = surface((x + 0.5) / color_size, (y + 0.5) / color_size)
            colors.extend([max(0.0, min(1.0, value / 255.0)) for value in color] + [1.0])
    save_pixels(f"{name}-color", color_size, colors)

    step = 1 / normal_size
    heights = [[surface((x + 0.5) * step, (y + 0.5) * step)[1]
                for x in range(-1, normal_size + 1)] for y in range(-1, normal_size + 1)]
    normals = []
    for y in range(1, normal_size + 1):
        for x in range(1, normal_size + 1):
            du = (heights[y][x + 1] - heights[y][x - 1]) / (step * 2)
            dv = (heights[y + 1][x] - heights[y - 1][x]) / (step * 2)
            normal = Vector((-du * 0.145, -dv * 0.145, 1)).normalized()
            normals.extend([(value + 1) * 0.5 for value in normal] + [1.0])
    save_pixels(f"{name}-normal", normal_size, normals)


def profile(name, outline, rings):
    """Use flat Blender face normals so catches of light remain legible at game distance."""
    count = len(outline)
    points = [(x * sx, y * sy, z) for z, sx, sy in rings for x, y in outline]
    faces = [tuple(reversed(range(count)))]
    sides_uv = [(0.06, 0.94), (0.18, 0.32), (0.15, 0.91), (0.30, 0.45),
                (0.07, 0.92), (0.52, 0.67), (0.12, 0.96), (0.68, 0.84)]
    face_uvs = [[(points[index][0] + 0.5, points[index][1] + 0.5) for index in faces[0]]]
    for ring in range(len(rings) - 1):
        for i in range(count):
            j = (i + 1) % count
            faces.append((ring * count + i, ring * count + j, (ring + 1) * count + j,
                          (ring + 1) * count + i))
            left, right = sides_uv[i]
            lower, upper = rings[ring][0] + 0.5, rings[ring + 1][0] + 0.5
            face_uvs.append(((left, lower), (right, lower), (right, upper), (left, upper)))
    faces.append(tuple(range(len(points) - count, len(points))))
    face_uvs.append([(points[index][0] + 0.5, points[index][1] + 0.5) for index in faces[-1]])

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    uv_layer = mesh.uv_layers.new(name="Finish UV").data
    for face, coordinates in zip(mesh.polygons, face_uvs):
        for loop, uv in zip(face.loop_indices, coordinates):
            uv_layer[loop].uv = uv
    mesh.calc_loop_triangles()

    values = {"positions": [], "normals": [], "uvs": []}
    for triangle in mesh.loop_triangles:
        for vertex, loop in zip(triangle.vertices, triangle.loops):
            x, y, z = mesh.vertices[vertex].co
            nx, ny, nz = mesh.polygons[triangle.polygon_index].normal
            values["positions"].extend((x, z, -y))
            values["normals"].extend((nx, nz, -ny))
            values["uvs"].extend(uv_layer[loop].uv)
    return {key: [round(value, 5) for value in channel] for key, channel in values.items()}


def main():
    TEXTURES.mkdir(parents=True, exist_ok=True)
    bpy.context.scene.render.dither_intensity = 0
    noise.seed_set(17267)
    write_finish("hewn-timber", timber)
    write_finish("dressed-stone", stone)
    timber_outline = ((-0.39, -0.50), (0.38, -0.50), (0.50, -0.35), (0.50, 0.41),
                      (0.41, 0.50), (-0.41, 0.50), (-0.50, 0.38), (-0.50, -0.38))
    stone_outline = ((-0.31, -0.50), (0.34, -0.50), (0.50, -0.32), (0.49, 0.33),
                     (0.34, 0.50), (-0.37, 0.49), (-0.50, 0.31), (-0.48, -0.35))
    paver_outline = ((-0.50, -0.50), (0.36, -0.50), (0.50, -0.34), (0.50, 0.50),
                     (-0.32, 0.50), (-0.50, 0.35))
    models = {
        "timber": profile("Hewn timber", timber_outline,
                          ((-0.50, 0.99, 0.98), (-0.46, 1.0, 1.0), (0.46, 0.94, 0.96), (0.50, 0.86, 0.88))),
        "stone": profile("Dressed stone", stone_outline,
                         ((-0.50, 0.95, 0.94), (0.14, 1.0, 1.0), (0.50, 0.92, 0.91))),
        "paver": profile("Clipped paver", paver_outline,
                         ((-0.50, 0.96, 0.97), (0.12, 1.0, 1.0), (0.50, 0.96, 0.95))),
    }
    path = ROOT / "src" / "world" / "render" / "campSurfaceProfiles.json"
    path.write_text(json.dumps(models, separators=(",", ":")) + "\n", encoding="utf-8")
    for name, values in models.items():
        print(f"{name}: {len(values['positions']) // 9} triangles")


if __name__ == "__main__":
    main()
