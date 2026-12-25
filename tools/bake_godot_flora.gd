# Skyvale Godot Flora Mesh Baker (Step 2 of 2).
# MIT License — Copyright (c) 2026 The Skyvale Contributors.
# Converts the JSON payload produced by `tools/bake_godot_flora.mjs`
# into `res://assets/flora/{oak,oak_far,spruce,spruce_far,blade_near,blade_far,stem,head}.res`.
#
# Usage:
#   godot --headless --path godot --script ../tools/bake_godot_flora.gd -- [input_json_path]
extends SceneTree

func _initialize() -> void:
	var json_path := ProjectSettings.globalize_path("res://.flora_export_tmp.json")
	var args := OS.get_cmdline_user_args()
	if args.size() > 0 and not str(args[0]).is_empty():
		json_path = str(args[0])
	if not FileAccess.file_exists(json_path):
		printerr("Flora JSON not found: ", json_path)
		quit(1)
		return

	var raw := FileAccess.get_file_as_string(json_path)
	var data: Variant = JSON.parse_string(raw)
	if not (data is Dictionary):
		printerr("Invalid flora JSON payload")
		quit(2)
		return

	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("res://assets/flora"))

	var count := 0
	for tag_var in (data as Dictionary).keys():
		var tag := str(tag_var)
		var source: Dictionary = (data as Dictionary)[tag]
		var arrays := []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = PackedFloat32Array(source["position"]).to_byte_array().to_vector3_array()
		arrays[Mesh.ARRAY_INDEX] = PackedInt32Array(source["index"])
		var format: int = 0
		if source.has("brush"):
			arrays[Mesh.ARRAY_NORMAL] = PackedFloat32Array(source["normal"]).to_byte_array().to_vector3_array()
			arrays[Mesh.ARRAY_TEX_UV] = PackedFloat32Array(source["dabCorner"]).to_byte_array().to_vector2_array()
			arrays[Mesh.ARRAY_TEX_UV2] = PackedFloat32Array(source["dabSize"]).to_byte_array().to_vector2_array()
			arrays[Mesh.ARRAY_CUSTOM0] = PackedFloat32Array(source["brush"])
			arrays[Mesh.ARRAY_CUSTOM1] = PackedFloat32Array(source["dabVariation"])
			arrays[Mesh.ARRAY_CUSTOM2] = PackedFloat32Array(source["dabColour"])
			for shift in [Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT, Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT, Mesh.ARRAY_FORMAT_CUSTOM2_SHIFT]:
				format |= Mesh.ARRAY_CUSTOM_RGBA_FLOAT << int(shift)

		var mesh := ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, format)
		if mesh.get_surface_count() != 1:
			printerr("Failed to construct ArrayMesh surface for ", tag)
			quit(3)
			return

		var out_path := "res://assets/flora/%s.res" % tag
		var err := ResourceSaver.save(mesh, out_path, ResourceSaver.FLAG_COMPRESS)
		if err != OK:
			printerr("Failed to save ", out_path, " err=", err)
			quit(4)
			return
		print("Baked ", out_path, " verts=", mesh.surface_get_array_len(0), " tris=", int(mesh.surface_get_array_index_len(0) / 3.0))
		count += 1

	print("Successfully baked ", count, " flora .res assets.")
	quit(0 if count == 8 else 5)
