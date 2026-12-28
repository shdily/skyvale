"""Headless UV fallback. Receives geometry only, never imports or renders the source scene."""
import math
import sys

import bpy
import numpy as np


def unwrap(src, dst):
    with np.load(src, allow_pickle=False) as arrays:
        vertices, faces = arrays["vertices"], arrays["faces"]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new("atlas")
    mesh.from_pydata(vertices.tolist(), [], faces.tolist())
    mesh.update()
    obj = bpy.data.objects.new("atlas", mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=.005,
                             correct_aspect=False, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    loops = np.asarray([loop.vertex_index for loop in mesh.loops])
    if not np.array_equal(loops, faces.ravel()):
        raise ValueError("Unexpected topology change in UV unwrap")
    uv = np.empty((len(loops), 2), dtype=np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv.ravel())
    uv[:, 1] = 1 - uv[:, 1]  # Blender bottom-left -> glTF top-left.
    np.save(dst, np.clip(uv, 0, 1), allow_pickle=False)


if __name__ == "__main__":
    unwrap(*sys.argv[sys.argv.index("--") + 1:])
