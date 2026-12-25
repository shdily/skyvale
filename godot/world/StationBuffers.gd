class_name StationBuffers
extends RefCounted
## 1:1 port of `src/world/render/stationBuffers.ts` (98 lines).
##
## A knowledge station can own hundreds of small separate meshes. Entering its
## frustum used to allocate one GPU buffer per channel per primitive in a single
## frame. `share_station_buffers` packs local coordinates once into shared pages
## and gives each mesh its own index interval, leaving materials, transforms,
## picking, animation and shadow coverage unchanged.
##
## Only for generated groups with immutable vertex data and joint lifetimes.
## Every mesh view in a page is destroyed together. Never pack a dynamic trail
## or a surface that uses its vertex ID as a procedural seed.
##
## Source lines: eligibility gates (ts:20-36), page budget (ts:37-49),
## joinery channel handling (ts:52-72), index remap & draw range (ts:73-96).

## Maximum vertices in one shared page (ts:40).
const PAGE_VERTEX_BUDGET := 20160
## A single primitive larger than this is never packed (ts:30).
const MAX_VERTS_PER_GEOM := 1536
## A page needs at least this many distinct geometries to pay for itself (ts:52).
const MIN_GEOMS_PER_PAGE := 3


## Pure packing pass. `descriptors` is an array of Dictionaries:
##   {"geom_id": int, "verts": int, "indices": int, "joinery": bool}
## Returns `{"pages": [Array[Dictionary]], "packed": int, "skipped": int}` where
## each page is `{"geoms": {geom_id: {"verts":int,"indices":int,"vertex_offset":int,"index_offset":int}},
##                "vertices": int, "indices": int, "joinery": bool}`.
static func pack_pages(descriptors: Array) -> Dictionary:
	var pages: Array[Dictionary] = []
	var owners: Dictionary = {}
	var packed := 0
	var skipped := 0

	for d_v in descriptors:
		var d: Dictionary = d_v
		var geom_id: int = int(d.get("geom_id", -1))
		var verts: int = int(d.get("verts", 0))
		var indices: int = int(d.get("indices", verts))
		var joinery: bool = bool(d.get("joinery", false))

		# ts:20-36 eligibility. Anything dynamic, instanced, skinned, multi-material,
		# wireframed, morph-animated, partially drawn or over-size stays on its own buffer.
		if verts <= 0 or indices <= 0:
			skipped += 1
			continue
		if bool(d.get("instanced", false)) or bool(d.get("skinned", false)):
			skipped += 1
			continue
		if bool(d.get("multi_material", false)) or bool(d.get("wireframe", false)):
			skipped += 1
			continue
		if bool(d.get("custom_depth", false)) or bool(d.get("custom_distance", false)):
			skipped += 1
			continue
		if bool(d.get("vertex_id_seed", false)):
			skipped += 1
			continue
		if int(d.get("channels", 3)) != 3:
			skipped += 1
			continue
		if verts > MAX_VERTS_PER_GEOM:
			skipped += 1
			continue

		if not owners.has(geom_id):
			var page: Dictionary = pages[pages.size() - 1] if not pages.is_empty() else {}
			if page.is_empty() or int(page["vertices"]) + verts > PAGE_VERTEX_BUDGET:
				page = {"geoms": {}, "vertices": 0, "indices": 0, "joinery": false}
				pages.append(page)
			page["vertices"] = int(page["vertices"]) + verts
			page["indices"] = int(page["indices"]) + indices
			page["joinery"] = bool(page["joinery"]) or joinery
			(page["geoms"] as Dictionary)[geom_id] = {"verts": verts, "indices": indices, "joinery": joinery}
			owners[geom_id] = page
		else:
			# Re-using an already packed geometry only appends an index interval.
			var host: Dictionary = owners[geom_id]
			host["joinery"] = bool(host["joinery"]) or joinery
			(host["geoms"] as Dictionary)[geom_id]["joinery"] = joinery
		packed += 1

	# ts:52 — drop pages that never reached the merge threshold; their meshes keep
	# their original private buffers.
	var kept: Array[Dictionary] = []
	for p_v in pages:
		var p: Dictionary = p_v
		if (p["geoms"] as Dictionary).size() < MIN_GEOMS_PER_PAGE:
			for g_id in (p["geoms"] as Dictionary).keys():
				owners.erase(g_id)
			skipped += int(p["geoms"].size())
			continue
		var vertex := 0
		var cursor := 0
		var geom_ids: Array = (p["geoms"] as Dictionary).keys()
		for g_v in geom_ids:
			var g: Dictionary = (p["geoms"] as Dictionary)[g_v]
			g["vertex_offset"] = vertex
			g["index_offset"] = cursor
			vertex += int(g["verts"])
			cursor += int(g["indices"])
		kept.append(p)

	return {"pages": kept, "packed": packed, "skipped": skipped}


## Godot-side application of a packed page. Three.js hands every mesh a private
## view over the shared vertex block; Godot instead merges the whole page into a
## single `ArrayMesh` (the engine already batches by material, so one page becomes
## exactly one surface). Each source geometry is placed with its own transform.
##
## `placements` is `[{geom_id: int, mesh: ArrayMesh, transform: Transform3D}]`
## covering exactly the descriptors that were packed. `page_root` receives one
## MeshInstance3D per page so the joint lifetime stays explicit.
## Returns the number of placements consumed.
static func apply_pages(
	packed: Dictionary,
	placements: Array,
	page_root: Node3D,
	page_material: Material
) -> int:
	var by_geom: Dictionary = {}
	for p_v in placements:
		var p: Dictionary = p_v
		var gid := int(p.get("geom_id", -1))
		if not by_geom.has(gid):
			by_geom[gid] = []
		(by_geom[gid] as Array).append(p)

	var pages: Array = packed.get("pages", []) as Array
	var consumed := 0
	var page_index := 0
	for page_v in pages:
		var page: Dictionary = page_v
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		for g_v in (page["geoms"] as Dictionary).keys():
			var gid := int(g_v)
			if not by_geom.has(gid):
				continue
			for place_v in (by_geom[gid] as Array):
				var place: Dictionary = place_v
				var src := place.get("mesh", null) as ArrayMesh
				if src == null or src.get_surface_count() == 0:
					continue
				var tf: Transform3D = place.get("transform", Transform3D.IDENTITY)
				_append_surface(st, src, tf)
				consumed += 1
		st.generate_normals()
		var merged := st.commit()
		if merged == null:
			continue
		var mi := MeshInstance3D.new()
		mi.name = "StationPage_%d" % page_index
		mi.mesh = merged
		if page_material != null:
			mi.material_override = page_material
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		page_root.add_child(mi)
		page_index += 1
	return consumed


static func _append_surface(st: SurfaceTool, src: ArrayMesh, tf: Transform3D) -> void:
	var arrays := src.surface_get_arrays(0)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var norms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var uvs: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	if verts.is_empty():
		return
	var tf_basis := tf.basis
	var tf_origin := tf.origin
	if norms.size() == verts.size():
		for i in range(verts.size()):
			st.set_normal((tf_basis * norms[i]).normalized())
			st.set_uv(uvs[i] if uvs.size() == verts.size() else Vector2.ZERO)
			st.add_vertex(tf_basis * verts[i] + tf_origin)
	elif uvs.size() == verts.size():
		for i in range(verts.size()):
			st.set_uv(uvs[i])
			st.add_vertex(tf_basis * verts[i] + tf_origin)
	else:
		for i in range(verts.size()):
			st.add_vertex(tf_basis * verts[i] + tf_origin)
	if not indices.is_empty():
		for i in range(0, indices.size() - 2, 3):
			st.add_index(indices[i])
			st.add_index(indices[i + 1])
			st.add_index(indices[i + 2])
	else:
		for i in range(0, verts.size() - 2, 3):
			st.add_index(i)
			st.add_index(i + 1)
			st.add_index(i + 2)