"""Build the market gate, tea court and tower lantern in one indexed surface.

blender -b --factory-startup -P web/scripts/blender/build_market_lantern.py
The optional --library path stores an editable scene alongside local art files.
"""
import json
import math
from pathlib import Path
import sys
import bpy
import bmesh

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'src/world/render/marketLantern.ts'
# Z, radius, vertical petal amplitude, alternating relief, angular offset
RINGS = [
    (-.605, .103, .011, .008, .055),  # brass seed above the drop
    (-.461, .344, .029, .011, 0.),    # scalloped gallery
    (-.360, .282, .026, .009, 0.),    # lower silk hem
    (-.004, .372, .009, .007, .038),  # swollen silk ribs
    ( .307, .288, .022, .005, 0.),    # upper silk hem
    ( .412, .365, .032, .014, 0.),    # lacquered canopy
]
# Each pair describes the light and shaded ribs in one tier. The surface
# number is the existing district material, shared by the whole triangle.
BANDS = [
    (0, ('ffce65','ffce65'), ('ffec9b','f79037')),
    (0, ('d47226','ab4831'), ('ffdd8a','f1a943')),
    (3, ('9a3244','81253c'), ('eb6752','d34539')),
    (4, ('ffc56f','f29149'), ('ffe6b0','ffbf71')),
    (4, ('ffe6b0','ffbf71'), ('ffb75d','e57b41')),
    (0, ('b24a2d','a62c36'), ('ffda76','e69c42')),
    (3, ('bd3737','872436'), ('3a7277','3a7277')),
]


def pigment(h):
    def linear(v):
        u = v/255
        return u/12.92 if u <= .04045 else ((u+.055)/1.055)**2.4
    return tuple(round(255*linear(x)) for x in bytes.fromhex(h))


def sculpt(mesh):
    vertices = [(0, 0, -.817)]
    for z, radius, lift, rib, offset in RINGS:
        for j in range(8):
            side = 1 - 2*(j % 2)
            angle = (j+.5)*math.tau/8 + offset
            r = radius + rib*side
            vertices.append((math.cos(angle)*r, math.sin(angle)*r, z+side*lift))
    vertices.append((0, 0, .525))
    faces = []
    for i in range(0, len(RINGS) + 1):
        for j in range(8):
            lo = 1 + (i-1)*8
            t = (j+1) % 8
            if i == 0:
                faces.append([0, 1+t, 1+j])
            elif i == len(RINGS):
                faces.append([lo+j, lo+t, len(vertices)-1])
            else:
                faces.append([lo+j, lo+t, lo+8+t, lo+8+j])
    mesh.from_pydata(vertices, [], faces)
    assert not mesh.validate()
    def band(v):
        return (v+7)//8
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    for edge in mesh.edges:
        a, b = map(band, edge.vertices)
        edge.use_edge_sharp = a == b and a != 4
    mesh.update()
    raw = bmesh.new()
    try:
        raw.from_mesh(mesh)
        assert all(e.is_manifold and e.is_contiguous for e in raw.edges)
        assert raw.calc_volume(signed=True) > .2
    finally:
        raw.free()
    mesh.calc_loop_triangles()
    table = bpy.types.AttributeGroupMesh.bl_rna.functions['new'].parameters
    def choice(k, name):
        return next(v.identifier for v in table[k].enum_items if v.name == name)
    paint = mesh.color_attributes.new(name='Market silk', type=choice('type', 'Color'),
                                      domain=choice('domain', 'Face Corner'))
    # Split only across hard rims and transitions between lit silk, brass and
    # lacquer. Reuse both normals and pigment on the centre ring of silk.
    unique = {}
    ids = []
    for face in mesh.loop_triangles:
        i = face.polygon_index//8
        material, bottom, top = BANDS[i]
        assert face.area > 1e-6
        for loop_id in face.loops:
            loop = mesh.loops[loop_id]
            v = loop.vertex_index
            tone = (bottom if band(v) == i else top)[(v-1)%2]
            rgb = pigment(tone)
            paint.data[loop_id].color = tuple(x/255 for x in rgb) + (1.,)
            p = mesh.vertices[v].co
            n = mesh.corner_normals[loop_id].vector
            pos = tuple(round(x*10000) for x in (p.x, p.z, -p.y))
            normal = tuple(round(x*127) for x in (n.x, n.z, -n.y))
            key = pos + normal + rgb + (material,)
            ids.append(unique.setdefault(key, len(unique)))
    assert len(ids) == 96*3 and len(unique) <= 90
    return list(unique), ids


def build(library=None):
    mesh = bpy.data.meshes.new('Pomegranate ribs')
    obj = bpy.data.objects.new('Lantern', mesh)
    scene = bpy.data.scenes.new('Market lantern')
    scene.collection.objects.link(obj)
    material = bpy.data.materials.new('Painted brass and silk')
    try:
        rows, indices = sculpt(mesh)
        if material.node_tree is None:
            material.use_nodes = True
        tree = material.node_tree
        shade = next(n for n in tree.nodes if isinstance(n, bpy.types.ShaderNodeBsdfPrincipled))
        colors = tree.nodes.new(bpy.types.ShaderNodeVertexColor.bl_rna.identifier)
        colors.layer_name = 'Market silk'
        colors.location = (-360, 220)
        tree.links.new(colors.outputs['Color'], shade.inputs['Base Color'])
        shade.inputs['Roughness'].default_value = .47
        mesh.materials.append(material)
        def array(values):
            return json.dumps(values, separators=(',', ':'))
        lines = [
            '// Generated by web/scripts/blender/build_market_lantern.py. One watertight shell.',
            '// XYZ in 0.1 mm, signed normal, linear RGB and district material.',
            'export const lanternPoints = new Int16Array([',
            *('  '+array(r)[1:-1]+',' for r in rows),
            ']);',
            'export const lanternFaces = new Uint8Array([',
            *('  '+array(indices[j:j+24])[1:-1]+',' for j in range(0, len(indices), 24)),
            ']);', '',
        ]
        OUTPUT.write_text('\n'.join(lines), encoding='utf8', newline='\n')
        if library and not library.exists():
            bpy.data.libraries.write(str(library), {scene}, fake_user=True, compress=True)
        print('Lantern', len(rows), 'render vertices,', len(indices)//3, 'triangles')
    finally:
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.scenes.remove(scene)
        bpy.data.meshes.remove(mesh)
        bpy.data.materials.remove(material)


if __name__ == '__main__':
    build(Path(sys.argv[sys.argv.index('--library')+1]) if '--library' in sys.argv else None)
