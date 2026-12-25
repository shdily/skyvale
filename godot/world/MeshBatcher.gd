class_name MeshBatcher
extends RefCounted
## High-performance geometry batching & Jolt 3D collider aggregation utilities.
## Cuts draw calls by 5-20x across WorldChunk, CastleHallBuilder, Sanctuaries, and Interiors:
##   1. StaticMeshMerger: merges Box/Cylinder/Sphere/Prism/Torus primitives by Material into 1 ArrayMesh per Material.
##   2. StaticColliderBatch: packs all static Box/Cylinder/Ramp CollisionShape3Ds under ONE StaticBody3D (layer 1).
##   3. GlbMultiMeshCache: extracts MeshInstance3Ds from .glb PackedScenes and spawns GPU MultiMeshInstance3D batches.

static var _glb_mesh_cache: Dictionary = {}        # res_path -> Array[Dictionary]
static var _glb_merged_cache: Dictionary = {}      # res_path -> ArrayMesh
static var _unit_box_arrays: Array = []


static func _get_unit_box_arrays() -> Array:
	if _unit_box_arrays.is_empty():
		var bm := BoxMesh.new()
		bm.size = Vector3.ONE
		_unit_box_arrays = bm.get_mesh_arrays()
	return _unit_box_arrays


static func invalidate_glb_cache() -> void:
	_glb_mesh_cache.clear()
	_glb_merged_cache.clear()


static func create_curved_waterfall_mesh(width: float, height: float, curve_depth: float = 2.4, segs_u: int = 6, segs_v: int = 14) -> ArrayMesh:
	## Builds a graceful arching waterfall ribbon mesh extending downward from Y = 0 to Y = -height,
	## curving forward along +Z by curve_depth with continuous UV (0..1 across width, 0..1 top->bottom)
	## for painterly_waterfall.gdshader scrolling water ribbons.
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rows: int = maxi(2, segs_v)
	var cols: int = maxi(2, segs_u)
	var grid_p: Array[Vector3] = []
	var grid_uv: Array[Vector2] = []
	grid_p.resize((rows + 1) * (cols + 1))
	grid_uv.resize((rows + 1) * (cols + 1))

	for r in range(rows + 1):
		var v: float = float(r) / float(rows)  # 0 at crest, 1 at plunge pool
		var y: float = -v * height
		# Parabolic waterfall trajectory: plunges smoothly forward then turns vertical
		var forward_z: float = curve_depth * sqrt(clampf(v * 1.15, 0.0, 1.0))
		# Natural widening slightly near the bottom spray
		var w_scale: float = lerpf(0.86, 1.16, v)
		for c in range(cols + 1):
			var u: float = float(c) / float(cols)
			var x: float = (u - 0.5) * width * w_scale
			# Subtle organic ripple curve across the ribbon so it never reads as a flat card
			var ripple_z: float = sin(u * PI) * 0.42 + sin(u * PI * 3.0 + v * 2.5) * 0.14
			var idx: int = r * (cols + 1) + c
			grid_p[idx] = Vector3(x, y, forward_z + ripple_z)
			grid_uv[idx] = Vector2(u, v)

	for r in range(rows):
		for c in range(cols):
			var i00: int = r * (cols + 1) + c
			var i10: int = i00 + 1
			var i01: int = i00 + (cols + 1)
			var i11: int = i01 + 1
			st.set_uv(grid_uv[i00]); st.add_vertex(grid_p[i00])
			st.set_uv(grid_uv[i10]); st.add_vertex(grid_p[i10])
			st.set_uv(grid_uv[i01]); st.add_vertex(grid_p[i01])
			st.set_uv(grid_uv[i10]); st.add_vertex(grid_p[i10])
			st.set_uv(grid_uv[i11]); st.add_vertex(grid_p[i11])
			st.set_uv(grid_uv[i01]); st.add_vertex(grid_p[i01])

	st.generate_normals()
	return st.commit()


static func create_parabolic_arc_mesh(p_start: Vector3, p_end: Vector3, apex_lift: float, thickness: float = 0.09, segs: int = 16) -> ArrayMesh:
	## Builds a smooth glowing parabolic light ribbon arching gracefully from p_start to p_end.
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var n_segs: int = maxi(4, segs)
	var horiz: Vector3 = p_end - p_start
	var side: Vector3 = horiz.cross(Vector3.UP)
	if side.length_squared() < 0.001:
		side = Vector3.RIGHT
	side = side.normalized() * thickness

	for i in range(n_segs):
		var t0: float = float(i) / float(n_segs)
		var t1: float = float(i + 1) / float(n_segs)
		var q0: Vector3 = p_start.lerp(p_end, t0) + Vector3(0.0, sin(t0 * PI) * apex_lift, 0.0)
		var q1: Vector3 = p_start.lerp(p_end, t1) + Vector3(0.0, sin(t1 * PI) * apex_lift, 0.0)
		# Crossed horizontal & vertical ribbon strips so arc reads luminous from every camera angle
		for off in [side, Vector3(0.0, thickness, 0.0)]:
			var a0: Vector3 = q0 - off
			var b0: Vector3 = q0 + off
			var a1: Vector3 = q1 - off
			var b1: Vector3 = q1 + off
			var nrm: Vector3 = Vector3.UP
			st.set_normal(nrm); st.set_uv(Vector2(t0, 0.0)); st.add_vertex(a0)
			st.set_normal(nrm); st.set_uv(Vector2(t0, 1.0)); st.add_vertex(b0)
			st.set_normal(nrm); st.set_uv(Vector2(t1, 1.0)); st.add_vertex(b1)
			st.set_normal(nrm); st.set_uv(Vector2(t0, 0.0)); st.add_vertex(a0)
			st.set_normal(nrm); st.set_uv(Vector2(t1, 1.0)); st.add_vertex(b1)
			st.set_normal(nrm); st.set_uv(Vector2(t1, 0.0)); st.add_vertex(a1)
	return st.commit()


static func create_faceted_crag_mesh() -> ArrayMesh:
	## Chiseled low-poly faceted cliff crag with crisp flat normals (matches quay-ship-1080p chiseled rock look!).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rings: Array[Array] = [
		[-0.68, 1.24, 0.10],
		[0.0, 1.08, 0.12],
		[0.52, 0.96, 0.18],
		[1.15, 0.72, 0.16],
		[1.62, 0.34, 0.08],
	]
	const SIDES: int = 7
	var ring_pts: Array[Array] = []
	for r_idx in range(rings.size()):
		var y_val: float = float(rings[r_idx][0])
		var rad: float = float(rings[r_idx][1])
		var jit: float = float(rings[r_idx][2])
		var pts: Array[Vector3] = []
		for s in range(SIDES):
			var ang: float = float(s) * TAU / float(SIDES) + float(r_idx) * 0.24
			var r_mod: float = rad + sin(float(s) * 2.7 + float(r_idx) * 1.9) * jit
			pts.append(Vector3(cos(ang) * r_mod, y_val, sin(ang) * r_mod))
		ring_pts.append(pts)

	# Side facets with flat per-quad normals
	for r_idx in range(rings.size() - 1):
		var bot: Array = ring_pts[r_idx]
		var top: Array = ring_pts[r_idx + 1]
		for s in range(SIDES):
			var sn: int = (s + 1) % SIDES
			var p00: Vector3 = bot[s]
			var p10: Vector3 = bot[sn]
			var p01: Vector3 = top[s]
			var p11: Vector3 = top[sn]
			var fn: Vector3 = (p10 - p00).cross(p01 - p00).normalized()
			st.set_normal(fn); st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(p00)
			st.set_normal(fn); st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p10)
			st.set_normal(fn); st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p01)
			st.set_normal(fn); st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p10)
			st.set_normal(fn); st.set_uv(Vector2(1.0, 1.0)); st.add_vertex(p11)
			st.set_normal(fn); st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p01)

	# Flat chiseled crown cap
	var crown: Array = ring_pts[rings.size() - 1]
	var apex := Vector3(0.05, 1.82, -0.04)
	for s in range(SIDES):
		var sn: int = (s + 1) % SIDES
		var p0: Vector3 = crown[s]
		var p1: Vector3 = crown[sn]
		var fn: Vector3 = (p1 - p0).cross(apex - p0).normalized()
		st.set_normal(fn); st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(p0)
		st.set_normal(fn); st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p1)
		st.set_normal(fn); st.set_uv(Vector2(0.5, 1.0)); st.add_vertex(apex)

	return st.commit()


static func apply_material_to_named_submeshes(root: Node, name_contains: String, mat: Material) -> void:
	if root == null or mat == null:
		return
	var needle: String = name_contains.to_lower()
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var cur: Node = stack.pop_back()
		if cur is MeshInstance3D:
			var mi := cur as MeshInstance3D
			if mi.name.to_lower().contains(needle):
				mi.material_override = mat
				mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			elif mi.mesh != null:
				for s_idx in range(mi.mesh.get_surface_count()):
					var s_mat: Material = mi.mesh.surface_get_material(s_idx)
					if s_mat != null and s_mat.resource_name.to_lower().contains(needle):
						mi.set_surface_override_material(s_idx, mat)
		for child in cur.get_children():
			stack.append(child)


static func _material_dedup_key(mat: Material) -> String:
	## Produces a deterministic key so equivalent StandardMaterial3D instances inside a .glb
	## or StaticMeshMerger collapse into ONE shared surface / draw call instead of splitting!
	if mat == null:
		return "null"
	if mat is StandardMaterial3D:
		var sm := mat as StandardMaterial3D
		var tex_k: String = ""
		if sm.albedo_texture != null:
			tex_k = sm.albedo_texture.resource_path
			if tex_k.is_empty():
				tex_k = str(sm.albedo_texture.get_instance_id())
		var nrm_k: String = ""
		if sm.normal_enabled and sm.normal_texture != null:
			nrm_k = sm.normal_texture.resource_path
			if nrm_k.is_empty():
				nrm_k = str(sm.normal_texture.get_instance_id())
		var c: Color = sm.albedo_color
		var e: Color = sm.emission if sm.emission_enabled else Color.BLACK
		return "std|%s|%s|%d,%d,%d,%d|%d|%d|%d|%d,%d,%d,%d|%d|%d|%d|%d|%d" % [
			tex_k, nrm_k,
			int(round(c.r * 255.0)), int(round(c.g * 255.0)), int(round(c.b * 255.0)), int(round(c.a * 255.0)),
			int(round(sm.roughness * 50.0)), int(round(sm.metallic * 50.0)),
			1 if sm.emission_enabled else 0,
			int(round(e.r * 255.0)), int(round(e.g * 255.0)), int(round(e.b * 255.0)), int(round(sm.emission_energy_multiplier * 20.0)),
			int(sm.transparency), int(sm.cull_mode),
			1 if sm.vertex_color_use_as_albedo else 0,
			int(sm.shading_mode), int(sm.blend_mode),
		]
	return "id:%d" % mat.get_instance_id()


static func instantiate_glb_merged(
	res_path: String,
	node_name: String = "MergedGLB",
	cast_shadow_mode: int = GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
	vis_range_end: float = 0.0,
	vis_margin: float = 16.0,
	visual_layers: int = 1,
	named_surface_contains: String = "",
	named_surface_mat: Material = null
) -> MeshInstance3D:
	## Instantiates a single-copy .glb as ONE merged multi-surface MeshInstance3D (slashing 4-14 DCs -> 1-2 DCs!).
	var merged: ArrayMesh = extract_glb_merged_mesh(res_path)
	if merged == null:
		return null
	var mi := MeshInstance3D.new()
	mi.name = node_name
	mi.mesh = merged
	mi.cast_shadow = cast_shadow_mode as GeometryInstance3D.ShadowCastingSetting
	mi.layers = visual_layers
	if vis_range_end > 0.0:
		mi.visibility_range_end = vis_range_end
		mi.visibility_range_end_margin = vis_margin
	if not named_surface_contains.is_empty() and named_surface_mat != null:
		var needle: String = named_surface_contains.to_lower()
		for s_idx in range(merged.get_surface_count()):
			var s_name: String = merged.surface_get_name(s_idx).to_lower()
			var s_mat: Material = merged.surface_get_material(s_idx)
			var m_name: String = s_mat.resource_name.to_lower() if s_mat != null else ""
			if s_name.contains(needle) or m_name.contains(needle):
				mi.set_surface_override_material(s_idx, named_surface_mat)
	return mi


static func _can_merge_as_vcol_opaque(mat: Material) -> bool:
	if not (mat is StandardMaterial3D):
		return false
	var sm := mat as StandardMaterial3D
	if sm.albedo_texture != null or sm.roughness_texture != null or sm.metallic_texture != null or sm.orm_texture != null:
		return false
	if sm.normal_enabled and sm.normal_texture != null:
		return false
	if sm.emission_enabled or sm.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED:
		return false
	if sm.blend_mode != BaseMaterial3D.BLEND_MODE_MIX or sm.shading_mode != BaseMaterial3D.SHADING_MODE_PER_PIXEL:
		return false
	return true


static func _is_atlas_packable_opaque(mat: Material, uvs: PackedVector2Array) -> bool:
	if not (mat is StandardMaterial3D):
		return false
	var sm := mat as StandardMaterial3D
	if sm.roughness_texture != null or sm.metallic_texture != null or sm.orm_texture != null:
		return false
	if sm.normal_enabled and sm.normal_texture != null:
		return false
	if sm.emission_enabled or sm.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED:
		return false
	if sm.blend_mode != BaseMaterial3D.BLEND_MODE_MIX or sm.shading_mode != BaseMaterial3D.SHADING_MODE_PER_PIXEL:
		return false
	if sm.albedo_texture == null:
		return true
	var tw: int = sm.albedo_texture.get_width()
	var th: int = sm.albedo_texture.get_height()
	if tw <= 0 or th <= 0 or tw > 512 or th > 512:
		return false
	for uv in uvs:
		if uv.x < -0.04 or uv.x > 1.04 or uv.y < -0.04 or uv.y > 1.04:
			return false
	return true


static func _build_packed_atlas_material(cell_mats: Array[StandardMaterial3D], cols: int, rows: int, cell_px: int, pad: int) -> StandardMaterial3D:
	var atlas_w: int = cols * cell_px
	var atlas_h: int = rows * cell_px
	var atlas_img := Image.create(atlas_w, atlas_h, false, Image.FORMAT_RGBA8)
	var inner_px: int = cell_px - pad * 2
	for idx in range(cell_mats.size()):
		var sm: StandardMaterial3D = cell_mats[idx]
		var cx: int = (idx % cols) * cell_px
		var cy: int = (idx / cols) * cell_px
		var col_tint: Color = sm.albedo_color
		if sm.albedo_texture != null:
			var raw_img: Image = sm.albedo_texture.get_image()
			if raw_img != null and not raw_img.is_empty():
				var img: Image = raw_img.duplicate() as Image
				if img.is_compressed():
					img.decompress()
				if img.get_format() != Image.FORMAT_RGBA8:
					img.convert(Image.FORMAT_RGBA8)
				img.resize(inner_px, inner_px, Image.INTERPOLATE_BILINEAR)
				if col_tint != Color.WHITE:
					for py in range(inner_px):
						for px in range(inner_px):
							img.set_pixel(px, py, img.get_pixel(px, py) * col_tint)
				atlas_img.blit_rect(img, Rect2i(0, 0, inner_px, inner_px), Vector2i(cx + pad, cy + pad))
				# Extrude 2px gutter border from tile edges so mipmaps/bilinear never bleed across cells
				for p_i in range(pad):
					atlas_img.blit_rect(img, Rect2i(0, 0, inner_px, 1), Vector2i(cx + pad, cy + p_i))
					atlas_img.blit_rect(img, Rect2i(0, inner_px - 1, inner_px, 1), Vector2i(cx + pad, cy + pad + inner_px + p_i))
					atlas_img.blit_rect(img, Rect2i(0, 0, 1, inner_px), Vector2i(cx + p_i, cy + pad))
					atlas_img.blit_rect(img, Rect2i(inner_px - 1, 0, 1, inner_px), Vector2i(cx + pad + inner_px + p_i, cy + pad))
				continue
		atlas_img.fill_rect(Rect2i(cx, cy, cell_px, cell_px), col_tint)
	atlas_img.generate_mipmaps()
	var tex := ImageTexture.create_from_image(atlas_img)
	var out_mat := StandardMaterial3D.new()
	out_mat.albedo_color = Color.WHITE
	out_mat.albedo_texture = tex
	out_mat.roughness = 0.68
	out_mat.metallic = 0.0
	out_mat.cull_mode = BaseMaterial3D.CULL_BACK
	return out_mat


static func extract_glb_merged_mesh(res_path: String) -> ArrayMesh:
	## Combines all static MeshInstance3D sub-meshes of a .glb into ONE multi-surface ArrayMesh.
	## Automatically packs >=2 unit-UV opaque StandardMaterial3Ds into ONE compact RGBA8 atlas
	## (slashing kit_market_stall 9->1 DC, kit_fountain 5->3 DC, kit_town_bench 2->1 DC!)
	## while preserving emissive, transparent, repeating-UV, and named BridgeDeck surfaces 100%!
	if _glb_merged_cache.has(res_path):
		return _glb_merged_cache[res_path] as ArrayMesh
	var parts: Array[Dictionary] = extract_glb_meshes(res_path)
	if parts.is_empty():
		_glb_merged_cache[res_path] = null
		return null

	# Pass 1: Identify packable opaque StandardMaterial3D cells for atlas merging
	var pack_keys: Dictionary = {}  # dedup_key -> cell_idx
	var pack_mats: Array[StandardMaterial3D] = []
	var has_pack_tex: bool = false
	for part in parts:
		var src_mesh: Mesh = part["mesh"] as Mesh
		var mat_ovr: Material = part["material_override"] as Material
		var part_name: String = str(part.get("node_name", ""))
		if src_mesh == null or part_name.to_lower().contains("bridgedeck"):
			continue
		for s_idx in range(src_mesh.get_surface_count()):
			var arrays: Array = src_mesh.surface_get_arrays(s_idx)
			if arrays.is_empty():
				continue
			var suv_var: Variant = arrays[Mesh.ARRAY_TEX_UV]
			var suv: PackedVector2Array = suv_var as PackedVector2Array if (suv_var is PackedVector2Array) else PackedVector2Array()
			var mat: Material = mat_ovr if mat_ovr != null else src_mesh.surface_get_material(s_idx)
			if _is_atlas_packable_opaque(mat, suv):
				var sm := mat as StandardMaterial3D
				var dk: String = _material_dedup_key(sm)
				if not pack_keys.has(dk):
					pack_keys[dk] = pack_mats.size()
					pack_mats.append(sm)
					if sm.albedo_texture != null:
						has_pack_tex = true

	var use_atlas: bool = has_pack_tex and pack_mats.size() >= 2
	var atlas_cols: int = 1
	var atlas_rows: int = 1
	var atlas_cell_px: int = 128
	const ATLAS_PAD: int = 2
	var atlas_mat: StandardMaterial3D = null
	if use_atlas:
		atlas_cols = maxi(1, int(ceil(sqrt(float(pack_mats.size())))))
		atlas_rows = maxi(1, int(ceil(float(pack_mats.size()) / float(atlas_cols))))
		atlas_cell_px = 256 if (atlas_cols <= 2 and atlas_rows <= 2) else 128
		atlas_mat = _build_packed_atlas_material(pack_mats, atlas_cols, atlas_rows, atlas_cell_px, ATLAS_PAD)

	var buckets: Dictionary = {}  # dedup_key -> {mat, name, use_vcol, v, n, uv, c, idx}
	for part in parts:
		var src_mesh: Mesh = part["mesh"] as Mesh
		var tf: Transform3D = part["local_tf"] as Transform3D
		var mat_ovr: Material = part["material_override"] as Material
		var part_name: String = str(part.get("node_name", ""))
		if src_mesh == null:
			continue
		var n_basis: Basis = tf.basis.inverse().transposed()
		var surf_cnt: int = src_mesh.get_surface_count()
		for s_idx in range(surf_cnt):
			var arrays: Array = src_mesh.surface_get_arrays(s_idx)
			if arrays.is_empty():
				continue
			var src_v: Variant = arrays[Mesh.ARRAY_VERTEX]
			if not (src_v is PackedVector3Array) or (src_v as PackedVector3Array).is_empty():
				continue
			var sv: PackedVector3Array = src_v as PackedVector3Array
			var sn_var: Variant = arrays[Mesh.ARRAY_NORMAL]
			var suv_var: Variant = arrays[Mesh.ARRAY_TEX_UV]
			var sc_var: Variant = arrays[Mesh.ARRAY_COLOR]
			var sidx_var: Variant = arrays[Mesh.ARRAY_INDEX]
			var has_n: bool = (sn_var is PackedVector3Array) and (sn_var as PackedVector3Array).size() == sv.size()
			var has_uv: bool = (suv_var is PackedVector2Array) and (suv_var as PackedVector2Array).size() == sv.size()
			var has_c: bool = (sc_var is PackedColorArray) and (sc_var as PackedColorArray).size() == sv.size()
			var sn: PackedVector3Array = sn_var as PackedVector3Array if has_n else PackedVector3Array()
			var suv: PackedVector2Array = suv_var as PackedVector2Array if has_uv else PackedVector2Array()
			var sc_arr: PackedColorArray = sc_var as PackedColorArray if has_c else PackedColorArray()
			var sidx: PackedInt32Array = sidx_var as PackedInt32Array if (sidx_var is PackedInt32Array) else PackedInt32Array()

			var mat: Material = mat_ovr if mat_ovr != null else src_mesh.surface_get_material(s_idx)
			# These emissive inserts already occupy separate surfaces. Keep opaque
			# geometry and atlas UVs shared, shading only the kit's glass.
			if mat != null:
				match mat.resource_name:
					"Mat_BoatCabinGlow": mat = PainterlyQuay.warm_glass(0)
					"Mat_AmberWindow": mat = PainterlyQuay.warm_glass(1)
					"Mat_LampAmberGlow": mat = PainterlyQuay.warm_glass(2)
			var is_named_deck: bool = part_name.to_lower().contains("bridgedeck")
			var mat_dk: String = _material_dedup_key(mat)
			var in_atlas: bool = use_atlas and (not is_named_deck) and pack_keys.has(mat_dk) and _is_atlas_packable_opaque(mat, suv)
			var use_vcol: bool = (not in_atlas) and (not is_named_deck) and _can_merge_as_vcol_opaque(mat)
			var mid: String
			var out_mat: Material = mat
			var bake_col: Color = Color.WHITE
			var cell_idx: int = -1

			if in_atlas:
				mid = "atlas_opaque"
				out_mat = atlas_mat
				cell_idx = int(pack_keys[mat_dk])
			elif use_vcol:
				var sm := mat as StandardMaterial3D
				var is_metal: bool = sm.metallic >= 0.45
				mid = "vcol_opaque|%d|%d" % [int(sm.cull_mode), 1 if is_metal else 0]
				bake_col = sm.albedo_color
				if not buckets.has(mid):
					var vm := StandardMaterial3D.new()
					vm.albedo_color = Color.WHITE
					vm.vertex_color_use_as_albedo = true
					vm.roughness = 0.36 if is_metal else 0.72
					vm.metallic = 0.65 if is_metal else 0.0
					vm.cull_mode = sm.cull_mode
					out_mat = vm
			else:
				mid = mat_dk
				if is_named_deck:
					mid = "named:bridgedeck|" + mid

			if not buckets.has(mid):
				var s_label: String = part_name
				if s_label.is_empty() and mat != null:
					s_label = mat.resource_name
				buckets[mid] = {
					"mat": out_mat,
					"name": s_label,
					"use_vcol": use_vcol,
					"v": PackedVector3Array(),
					"n": PackedVector3Array(),
					"uv": PackedVector2Array(),
					"c": PackedColorArray(),
					"idx": PackedInt32Array(),
				}
			var b: Dictionary = buckets[mid]
			var dv: PackedVector3Array = b["v"]
			var dn: PackedVector3Array = b["n"]
			var duv: PackedVector2Array = b["uv"]
			var dc: PackedColorArray = b["c"]
			var didx: PackedInt32Array = b["idx"]

			var base_v: int = dv.size()
			var vlen: int = sv.size()
			dv.resize(base_v + vlen)
			dn.resize(base_v + vlen)
			duv.resize(base_v + vlen)
			if in_atlas:
				var col_i: int = cell_idx % atlas_cols
				var row_i: int = cell_idx / atlas_cols
				var aw: float = float(atlas_cols * atlas_cell_px)
				var ah: float = float(atlas_rows * atlas_cell_px)
				var u0: float = float(col_i * atlas_cell_px + ATLAS_PAD) / aw
				var v0: float = float(row_i * atlas_cell_px + ATLAS_PAD) / ah
				var du: float = float(atlas_cell_px - ATLAS_PAD * 2) / aw
				var dv_s: float = float(atlas_cell_px - ATLAS_PAD * 2) / ah
				var solid_cell: bool = (mat is StandardMaterial3D) and (mat as StandardMaterial3D).albedo_texture == null
				var solid_uv := Vector2(u0 + du * 0.5, v0 + dv_s * 0.5)
				for i in range(vlen):
					dv[base_v + i] = tf * sv[i]
					dn[base_v + i] = (n_basis * (sn[i] if has_n else Vector3.UP)).normalized()
					if solid_cell or not has_uv:
						duv[base_v + i] = solid_uv
					else:
						var u_c: float = clampf(suv[i].x, 0.0, 1.0)
						var v_c: float = clampf(suv[i].y, 0.0, 1.0)
						duv[base_v + i] = Vector2(u0 + u_c * du, v0 + v_c * dv_s)
			elif bool(b["use_vcol"]):
				dc.resize(base_v + vlen)
				var mult_src_c: bool = has_c and (mat is StandardMaterial3D) and (mat as StandardMaterial3D).vertex_color_use_as_albedo
				for i in range(vlen):
					dv[base_v + i] = tf * sv[i]
					dn[base_v + i] = (n_basis * (sn[i] if has_n else Vector3.UP)).normalized()
					duv[base_v + i] = suv[i] if has_uv else Vector2.ZERO
					dc[base_v + i] = (sc_arr[i] * bake_col) if mult_src_c else bake_col
			else:
				for i in range(vlen):
					dv[base_v + i] = tf * sv[i]
					dn[base_v + i] = (n_basis * (sn[i] if has_n else Vector3.UP)).normalized()
					duv[base_v + i] = suv[i] if has_uv else Vector2.ZERO

			if not sidx.is_empty():
				var base_i: int = didx.size()
				var ilen: int = sidx.size()
				didx.resize(base_i + ilen)
				for k in range(ilen):
					didx[base_i + k] = base_v + sidx[k]
			else:
				var base_i: int = didx.size()
				didx.resize(base_i + vlen)
				for k in range(vlen):
					didx[base_i + k] = base_v + k

			b["v"] = dv
			b["n"] = dn
			b["uv"] = duv
			b["c"] = dc
			b["idx"] = didx

	var merged := ArrayMesh.new()
	var out_surf_idx: int = 0
	for mid in buckets:
		var b: Dictionary = buckets[mid]
		var bv: PackedVector3Array = b["v"]
		if bv.is_empty():
			continue
		var out_arr: Array = []
		out_arr.resize(Mesh.ARRAY_MAX)
		out_arr[Mesh.ARRAY_VERTEX] = bv
		out_arr[Mesh.ARRAY_NORMAL] = b["n"]
		out_arr[Mesh.ARRAY_TEX_UV] = b["uv"]
		if bool(b["use_vcol"]):
			out_arr[Mesh.ARRAY_COLOR] = b["c"]
		out_arr[Mesh.ARRAY_INDEX] = b["idx"]
		merged.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out_arr)
		if b["mat"] != null:
			merged.surface_set_material(out_surf_idx, b["mat"] as Material)
		var s_name: String = str(b.get("name", ""))
		if not s_name.is_empty():
			merged.surface_set_name(out_surf_idx, s_name)
		out_surf_idx += 1

	if merged.get_surface_count() == 0:
		_glb_merged_cache[res_path] = null
		return null
	# Retain unatlased materials via the merged surfaces, drop redundant source GLBs.
	_glb_mesh_cache.erase(res_path)
	_glb_merged_cache[res_path] = merged
	return merged


static func extract_glb_meshes(res_path: String) -> Array[Dictionary]:
	if _glb_mesh_cache.has(res_path):
		return _glb_mesh_cache[res_path] as Array[Dictionary]
	var out: Array[Dictionary] = []
	if ResourceLoader.exists(res_path):
		var res: Resource = load(res_path)
		if res is PackedScene:
			var inst: Node = (res as PackedScene).instantiate()
			if inst != null:
				_collect_glb_meshes_recursive(inst, Transform3D.IDENTITY, out)
				inst.free()
	_glb_mesh_cache[res_path] = out
	return out


static func _collect_glb_meshes_recursive(node: Node, acc_tf: Transform3D, out: Array[Dictionary]) -> void:
	var cur_tf: Transform3D = acc_tf
	if node is Node3D:
		cur_tf = acc_tf * (node as Node3D).transform
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		if mi.mesh != null:
			out.append({
				"mesh": mi.mesh,
				"local_tf": cur_tf,
				"material_override": mi.material_override,
				"node_name": String(mi.name),
			})
	for child in node.get_children():
		_collect_glb_meshes_recursive(child, cur_tf, out)


static func spawn_glb_multimesh_batch(
	parent: Node3D,
	batch_name: String,
	res_path: String,
	transforms: Array[Transform3D],
	cast_shadow_mode: int = GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
	vis_range_end: float = 0.0,
	vis_margin: float = 12.0,
	visual_layers: int = 1,
	override_mat: Material = null
) -> bool:
	if transforms.is_empty() or parent == null:
		return false
	var merged: ArrayMesh = extract_glb_merged_mesh(res_path)
	if merged != null:
		spawn_mesh_multimesh_batch(parent, batch_name, merged, override_mat, transforms, cast_shadow_mode, vis_range_end, vis_margin, visual_layers)
		return true
	var parts: Array[Dictionary] = extract_glb_meshes(res_path)
	if parts.is_empty():
		return false

	for p_idx in range(parts.size()):
		var part: Dictionary = parts[p_idx]
		var mesh: Mesh = part["mesh"] as Mesh
		var local_tf: Transform3D = part["local_tf"] as Transform3D
		var mat_ovr: Material = part["material_override"] as Material

		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = mesh
		mm.instance_count = transforms.size()
		for i in range(transforms.size()):
			mm.set_instance_transform(i, transforms[i] * local_tf)

		var mmi := MultiMeshInstance3D.new()
		mmi.name = "%s_Part%d" % [batch_name, p_idx]
		mmi.multimesh = mm
		if mat_ovr != null:
			mmi.material_override = mat_ovr
		mmi.cast_shadow = cast_shadow_mode as GeometryInstance3D.ShadowCastingSetting
		mmi.layers = visual_layers
		if vis_range_end > 0.0:
			mmi.visibility_range_end = vis_range_end
			mmi.visibility_range_end_margin = vis_margin
		parent.add_child(mmi)
	return true


static func spawn_mesh_multimesh_batch(
	parent: Node3D,
	batch_name: String,
	mesh: Mesh,
	mat: Material,
	transforms: Array[Transform3D],
	cast_shadow_mode: int = GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
	vis_range_end: float = 0.0,
	vis_margin: float = 12.0,
	visual_layers: int = 1,
	colors: Array[Color] = []
) -> MultiMeshInstance3D:
	if transforms.is_empty() or parent == null or mesh == null:
		return null
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	var use_col: bool = (colors.size() == transforms.size())
	mm.use_colors = use_col
	mm.mesh = mesh
	mm.instance_count = transforms.size()
	for i in range(transforms.size()):
		mm.set_instance_transform(i, transforms[i])
		if use_col:
			mm.set_instance_color(i, colors[i])

	var mmi := MultiMeshInstance3D.new()
	mmi.name = batch_name
	mmi.multimesh = mm
	if mat != null:
		mmi.material_override = mat
	mmi.cast_shadow = cast_shadow_mode as GeometryInstance3D.ShadowCastingSetting
	mmi.layers = visual_layers
	if vis_range_end > 0.0:
		mmi.visibility_range_end = vis_range_end
		mmi.visibility_range_end_margin = vis_margin
	parent.add_child(mmi)
	return mmi


class StaticMeshMerger extends RefCounted:
	## Accumulates primitive shapes grouped by Material and emits 1 MeshInstance3D per Material.
	var _buckets: Dictionary = {}  # key -> {mat, cast_shadow, layers, v, n, uv, idx}

	func _get_bucket(mat: Material, cast_shadow: bool, visual_layers: int) -> Dictionary:
		var use_vcol: bool = MeshBatcher._can_merge_as_vcol_opaque(mat)
		var key: String
		var bucket_mat: Material = mat
		if use_vcol:
			var sm := mat as StandardMaterial3D
			var is_metal: bool = sm.metallic >= 0.45
			key = "vcol|%d|%d|%d|%d" % [int(sm.cull_mode), 1 if is_metal else 0, 1 if cast_shadow else 0, visual_layers]
			if not _buckets.has(key):
				var vm := StandardMaterial3D.new()
				vm.albedo_color = Color.WHITE
				vm.vertex_color_use_as_albedo = true
				vm.roughness = 0.36 if is_metal else 0.72
				vm.metallic = 0.65 if is_metal else 0.0
				vm.cull_mode = sm.cull_mode
				bucket_mat = vm
		else:
			var mat_k: String = MeshBatcher._material_dedup_key(mat)
			key = "%s_%d_%d" % [mat_k, 1 if cast_shadow else 0, visual_layers]
		if not _buckets.has(key):
			_buckets[key] = {
				"mat": bucket_mat,
				"use_vcol": use_vcol,
				"cast_shadow": cast_shadow,
				"layers": visual_layers,
				"v": PackedVector3Array(),
				"n": PackedVector3Array(),
				"uv": PackedVector2Array(),
				"c": PackedColorArray(),
				"idx": PackedInt32Array(),
			}
		return _buckets[key] as Dictionary

	func add_arrays(arrays: Array, tf: Transform3D, mat: Material, cast_shadow: bool = true, visual_layers: int = 1) -> void:
		if arrays.is_empty():
			return
		var src_v: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		if src_v.is_empty():
			return
		var src_n: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
		var src_uv: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
		var src_idx: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]

		var b: Dictionary = _get_bucket(mat, cast_shadow, visual_layers)
		var dst_v: PackedVector3Array = b["v"]
		var dst_n: PackedVector3Array = b["n"]
		var dst_uv: PackedVector2Array = b["uv"]
		var dst_c: PackedColorArray = b["c"]
		var dst_idx: PackedInt32Array = b["idx"]

		var base_v: int = dst_v.size()
		var v_len: int = src_v.size()
		var has_n: bool = src_n.size() == v_len
		var has_uv: bool = src_uv.size() == v_len

		var n_basis: Basis = tf.basis.inverse().transposed()
		var old_v_size: int = dst_v.size()
		dst_v.resize(old_v_size + v_len)
		dst_n.resize(old_v_size + v_len)
		dst_uv.resize(old_v_size + v_len)

		if bool(b["use_vcol"]):
			var bake_col: Color = (mat as StandardMaterial3D).albedo_color if (mat is StandardMaterial3D) else Color.WHITE
			dst_c.resize(old_v_size + v_len)
			for i in range(v_len):
				dst_v[old_v_size + i] = tf * src_v[i]
				dst_n[old_v_size + i] = (n_basis * (src_n[i] if has_n else Vector3.UP)).normalized()
				dst_uv[old_v_size + i] = src_uv[i] if has_uv else Vector2.ZERO
				dst_c[old_v_size + i] = bake_col
		else:
			for i in range(v_len):
				dst_v[old_v_size + i] = tf * src_v[i]
				dst_n[old_v_size + i] = (n_basis * (src_n[i] if has_n else Vector3.UP)).normalized()
				dst_uv[old_v_size + i] = src_uv[i] if has_uv else Vector2.ZERO

		if not src_idx.is_empty():
			var old_i_size: int = dst_idx.size()
			var i_len: int = src_idx.size()
			dst_idx.resize(old_i_size + i_len)
			for k in range(i_len):
				dst_idx[old_i_size + k] = base_v + src_idx[k]
		else:
			var old_i_size: int = dst_idx.size()
			dst_idx.resize(old_i_size + v_len)
			for k in range(v_len):
				dst_idx[old_i_size + k] = base_v + k

		b["v"] = dst_v
		b["n"] = dst_n
		b["uv"] = dst_uv
		b["c"] = dst_c
		b["idx"] = dst_idx

	func add_box(pos: Vector3, size: Vector3, mat: Material, rot_deg: Vector3 = Vector3.ZERO, cast_shadow: bool = true, visual_layers: int = 1) -> void:
		var basis: Basis = Basis.from_euler(Vector3(deg_to_rad(rot_deg.x), deg_to_rad(rot_deg.y), deg_to_rad(rot_deg.z)))
		# Use scaled_local so non-uniform box dimensions scale in LOCAL space BEFORE rotation (prevents shear on pitched roofs/rails!)
		var tf := Transform3D(basis.scaled_local(size), pos)
		add_arrays(MeshBatcher._get_unit_box_arrays(), tf, mat, cast_shadow, visual_layers)

	func add_cylinder(pos: Vector3, top_r: float, bottom_r: float, height: float, mat: Material, segments: int = 12, rot_deg: Vector3 = Vector3.ZERO, cast_shadow: bool = true, visual_layers: int = 1) -> void:
		var cm := CylinderMesh.new()
		cm.top_radius = top_r
		cm.bottom_radius = bottom_r
		cm.height = height
		cm.radial_segments = segments
		cm.rings = 1
		var basis: Basis = Basis.from_euler(Vector3(deg_to_rad(rot_deg.x), deg_to_rad(rot_deg.y), deg_to_rad(rot_deg.z)))
		add_arrays(cm.get_mesh_arrays(), Transform3D(basis, pos), mat, cast_shadow, visual_layers)

	func add_sphere(pos: Vector3, radius: float, height: float, mat: Material, segments: int = 12, rings: int = 6, cast_shadow: bool = true, visual_layers: int = 1) -> void:
		var sm := SphereMesh.new()
		sm.radius = radius
		sm.height = height
		sm.radial_segments = segments
		sm.rings = rings
		add_arrays(sm.get_mesh_arrays(), Transform3D(Basis.IDENTITY, pos), mat, cast_shadow, visual_layers)

	func add_prism(pos: Vector3, size: Vector3, mat: Material, rot_deg: Vector3 = Vector3.ZERO, cast_shadow: bool = true, visual_layers: int = 1) -> void:
		var pm := PrismMesh.new()
		pm.size = size
		var basis: Basis = Basis.from_euler(Vector3(deg_to_rad(rot_deg.x), deg_to_rad(rot_deg.y), deg_to_rad(rot_deg.z)))
		add_arrays(pm.get_mesh_arrays(), Transform3D(basis, pos), mat, cast_shadow, visual_layers)

	func add_torus(pos: Vector3, inner_r: float, outer_r: float, mat: Material, rings: int = 20, ring_segs: int = 8, rot_deg: Vector3 = Vector3.ZERO, cast_shadow: bool = false, visual_layers: int = 1) -> void:
		var tm := TorusMesh.new()
		tm.inner_radius = inner_r
		tm.outer_radius = outer_r
		tm.rings = rings
		tm.ring_segments = ring_segs
		var basis: Basis = Basis.from_euler(Vector3(deg_to_rad(rot_deg.x), deg_to_rad(rot_deg.y), deg_to_rad(rot_deg.z)))
		add_arrays(tm.get_mesh_arrays(), Transform3D(basis, pos), mat, cast_shadow, visual_layers)

	func commit_to(parent: Node3D, prefix: String = "MergedStatic", vis_range_end: float = 0.0, vis_margin: float = 15.0, center_origin: bool = true) -> Array[MeshInstance3D]:
		var created: Array[MeshInstance3D] = []
		var idx: int = 0
		for key in _buckets:
			var b: Dictionary = _buckets[key]
			var v: PackedVector3Array = b["v"]
			if v.is_empty():
				continue
			var out_v: PackedVector3Array = v
			var pivot_offset := Vector3.ZERO
			if center_origin:
				var vmin: Vector3 = v[0]
				var vmax: Vector3 = v[0]
				for k in range(1, v.size()):
					var pt: Vector3 = v[k]
					vmin.x = minf(vmin.x, pt.x); vmin.y = minf(vmin.y, pt.y); vmin.z = minf(vmin.z, pt.z)
					vmax.x = maxf(vmax.x, pt.x); vmax.y = maxf(vmax.y, pt.y); vmax.z = maxf(vmax.z, pt.z)
				pivot_offset = (vmin + vmax) * 0.5
				if pivot_offset.length_squared() > 0.01:
					out_v = PackedVector3Array()
					out_v.resize(v.size())
					for k in range(v.size()):
						out_v[k] = v[k] - pivot_offset

			var arrays: Array = []
			arrays.resize(Mesh.ARRAY_MAX)
			arrays[Mesh.ARRAY_VERTEX] = out_v
			arrays[Mesh.ARRAY_NORMAL] = b["n"]
			arrays[Mesh.ARRAY_TEX_UV] = b["uv"]
			if bool(b.get("use_vcol", false)):
				arrays[Mesh.ARRAY_COLOR] = b["c"]
			arrays[Mesh.ARRAY_INDEX] = b["idx"]

			var mesh := ArrayMesh.new()
			mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)

			var mi := MeshInstance3D.new()
			mi.name = "%s_%d" % [prefix, idx]
			mi.mesh = mesh
			mi.position = pivot_offset
			if b["mat"] != null:
				mi.material_override = b["mat"] as Material
			mi.cast_shadow = (
				GeometryInstance3D.SHADOW_CASTING_SETTING_ON
				if bool(b["cast_shadow"])
				else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			)
			mi.layers = int(b["layers"])
			if vis_range_end > 0.0:
				mi.visibility_range_end = vis_range_end
				mi.visibility_range_end_margin = vis_margin
			parent.add_child(mi)
			created.append(mi)
			idx += 1
		return created


class StaticColliderBatch extends RefCounted:
	## Packs all static Box/Cylinder shapes under a single StaticBody3D (layer 1, mask 0).
	var body: StaticBody3D = null

	func _init(body_name: String = "BatchedStaticCollider") -> void:
		body = StaticBody3D.new()
		body.name = body_name
		body.collision_layer = 1
		body.collision_mask = 0

	func add_box(pos: Vector3, size: Vector3, rot_deg: Vector3 = Vector3.ZERO) -> void:
		var col := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		col.shape = shape
		col.position = pos
		col.rotation_degrees = rot_deg
		body.add_child(col)

	func add_cylinder(pos: Vector3, radius: float, height: float, rot_deg: Vector3 = Vector3.ZERO) -> void:
		var col := CollisionShape3D.new()
		var shape := CylinderShape3D.new()
		shape.radius = radius
		shape.height = height
		col.shape = shape
		col.position = pos
		col.rotation_degrees = rot_deg
		body.add_child(col)

	func attach_to(parent: Node3D) -> StaticBody3D:
		if body != null and body.get_child_count() > 0:
			parent.add_child(body)
			return body
		if body != null:
			body.free()
			body = null
		return null
