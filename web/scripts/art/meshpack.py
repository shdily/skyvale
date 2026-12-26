"""Bake Blender modifier stacks into small, indexed rigid parts for the world.
Run from scripts in this folder with Blender --background --factory-startup.
Coordinates are relative to the object's parent, in metres, +Y up and +Z forward.
"""
import bpy
from mathutils import Vector
from pathlib import Path
from base64 import b64encode
from struct import pack as binary
import gzip
import json


def ramp_material(paint, materials):
    if paint in materials:
        return materials[paint]
    def linear(colour):
        return tuple((v/255/12.92 if v < 11 else ((v/255+.055)/1.055)**2.4)
                     for v in bytes.fromhex(colour[1:])) + (1.,)
    name = paint if isinstance(paint,str) else 'Ramp '+paint[0]+' to '+paint[-1]
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = linear(paint if isinstance(paint,str) else paint[len(paint)//2])
    if isinstance(paint,tuple):
        mat.use_nodes = True
        tree = mat.node_tree
        attr = tree.nodes.new('ShaderNodeAttribute')
        attr.attribute_name = 'tint'
        ramp = tree.nodes.new('ShaderNodeValToRGB')
        ramp.location.x, attr.location.x = -520,-780
        for i,colour in enumerate(paint):
            if i==0:
                point = ramp.color_ramp.elements[0]
            elif i==len(paint)-1:
                point = ramp.color_ramp.elements[-1]
            else:
                point = ramp.color_ramp.elements.new(i/(len(paint)-1))
            point.color = linear(colour)
        tree.links.new(attr.outputs['Fac'],ramp.inputs['Fac'])
        tree.links.new(ramp.outputs['Color'],tree.nodes['Principled BSDF'].inputs['Base Color'])
    materials[paint] = mat
    return mat


def ambient(meshes, normals, triangles, radius):
    # Integrate visibility in the local hemisphere on the evaluated Blender
    # mesh. Restrict the rays to the current rigid part to avoid baking shadows
    # from moving limbs onto the face or coat.
    from mathutils.bvhtree import BVHTree
    from math import sqrt, cos, sin
    points = [Vector(v[0]) for v in meshes]
    tree = BVHTree.FromPolygons(points, triangles, all_triangles=True)
    rays = []
    for k in range(24):
        z = 1 - (k + .5) / 12
        r = sqrt(1 - z*z)
        rays.append(Vector((r*cos(k*2.399963), z, r*sin(k*2.399963))))
    shades = []
    for point, n in zip(points, normals):
        origin = point + n * (.018 * radius)
        shadow = 0.
        for ray in rays:
            weight = n.dot(ray)
            if weight > 0:
                distance = tree.ray_cast(origin, ray, radius)[3]
                if distance is not None:
                    shadow += weight * (1 - distance/radius)**2
        shades.append(min(1., shadow / 6))
    # Shared edges blur high frequency ray noise without bleeding over seams.
    total = shades.copy()
    counts = [1]*len(shades)
    for a,b,c in triangles:
        total[a] += shades[b]+shades[c]
        total[b] += shades[c]+shades[a]
        total[c] += shades[a]+shades[b]
        counts[a]+=2
        counts[b]+=2
        counts[c]+=2
    return [1 - .57*(a*.34+.66*b/c) for a,b,c in zip(shades,total,counts)]


def pack(path, batches, indirect=False):
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    output = {}
    for key, entries in batches.items():
        if not entries:
            continue
        from reference_materials import painter
        bake_reference = painter(key)
        albedo = bytearray()
        faces, paints = bytearray(), []
        meshes, normals, triangles = [], [], []
        bake = indirect and not key.lower().endswith(('eyes','lids','gaze','mouth'))
        bound = 0
        for obj, paint in entries:
            inst = obj.evaluated_get(graph)
            mat = inst.matrix_local
            mesh = inst.to_mesh()
            try:
                mesh.calc_loop_triangles()
                # A colour ramp uses one interpolated point attribute on the
                # sculpt. Resolve its palette when baking the modifiers so
                # existing runtime decoders can render it in the same pass.
                ramp = isinstance(paint, tuple)
                pigment = mesh.attributes['tint'].data if ramp else None
                slots = []
                for colour in paint if ramp else (paint,):
                    if colour not in paints:
                        paints.append(colour)
                    slots.append(paints.index(colour))
                assert len(paints) <= 256, f'{key} exceeds its byte palette'
                slot = slots[0]
                shade = obj.get('shade', 1.)
                start = len(meshes)
                # Optional baked value on the relief of a painted part.
                amount = obj.get('relief', 0.)
                mirrored = mat.determinant() < 0
                normal_matrix = mat.to_3x3().inverted_safe().transposed()
                for v in mesh.vertices:
                    if pigment is not None:
                        amount_tint = min(1., max(0., pigment[v.index].value))
                        slot = slots[round(amount_tint * (len(slots)-1))]
                    if bake:
                        nx,ny,nz = (normal_matrix @ v.normal).normalized()
                        normals.append(Vector((nx,nz,-ny)))
                    x, y, z = mat @ v.co
                    bound = max(bound, abs(x), abs(y), abs(z))
                    if bake_reference:
                        sampled = bake_reference(obj, paint, (x, z, -y), v.index)
                        if sampled and sampled[1] > .01:
                            rgb, mix = sampled
                            albedo.extend(bytes(min(255,round(max(0.,c)**.5*255)) for c in rgb))
                            albedo.append(round(255*mix))
                        else:
                            albedo.extend(bytes(4))
                    local = 1 + amount * (v.normal.z * .76 - .24)
                    meshes.append(((x, z, -y), slot, min(255, round(local * shade * 128))))
                for tri in mesh.loop_triangles:
                    a, b, c = tri.vertices
                    if mirrored:
                        b, c = c, b
                    if bake:
                        triangles.append((start+a, start+b, start+c))
                    faces.extend(binary('<3H', start + a, start + b, start + c))
            finally:
                inst.to_mesh_clear()
        assert 0 < len(meshes) <= 65535, key
        factors = ambient(meshes, normals, triangles, bound*.223) if bake else None
        vertices = bytearray(8 * len(meshes))
        scale = max(.0001, bound) / 32766
        for i, (pos, slot, shade) in enumerate(meshes):
            if factors:
                shade = round(shade*factors[i])
            vertices[8*i:8*i+8] = binary('<3h2B', *(round(a / scale) for a in pos), slot, shade)
        data = gzip.compress(vertices + faces, compresslevel=7, mtime=0)
        output[key] = dict(count=len(meshes), scale=scale, paints=paints, data=b64encode(data).decode('ascii'))
        if any(albedo):
            output[key]['albedo'] = b64encode(gzip.compress(albedo, compresslevel=7, mtime=0)).decode('ascii')
        print(f'  {key}: {len(meshes)} vertices, {len(faces)//6} triangles, {len(data)} B')
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(output, separators=(',', ':')) + '\n', encoding='utf-8')
