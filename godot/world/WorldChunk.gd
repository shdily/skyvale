class_name WorldChunk
extends Node3D
## Represents one 128m x 128m streaming open-world chunk (cx, cz).
## Phase 2 Draw-Call-Slashed Architecture:
##   - Active chunks (3x3): 32x32 terrain + Jolt ConcavePolygonShape3D + GPU MultiMesh grass/flowers/trees/rocks
##     + MeshBatcher-merged static landmarks & combined Jolt StaticBody3D colliders!
##   - Grass, wildflowers, and small clutter sit on visual layer 4 (bit 3) so PlanarReflectionRig excludes them.
##   - Static helper build_terrain_mesh_arrays() feeds WorldStreamer's merged Mid & HLOD terrain rings (1 DC each!).

enum LODLevel { LOD_ACTIVE = 0, LOD_MID = 1, LOD_HLOD = 2, LOD_UNLOADED = 3 }

const CHUNK_SIZE: float = 128.0
const ACTIVE_GRID: int = 24
const MID_GRID: int = 8
const HLOD_GRID: int = 4

# Visual layer 4 (1-indexed layer 3 -> bitmask 1<<2 = 4) is rendered by MainCamera and excluded from PlanarReflection!
const CLUTTER_VISUAL_LAYER: int = 4

var chunk_coord: Vector2i = Vector2i.ZERO
var current_lod: int = LODLevel.LOD_UNLOADED
var reflection_rig: PlanarReflectionRig = null
var managed_foliage_ring: bool = false  # True when WorldStreamer aggregates trees/rocks into 1 global ring MultiMesh!
var world_tree_transforms: Dictionary = {"broadleaf": [] as Array[Transform3D], "pine": [] as Array[Transform3D], "cherry": [] as Array[Transform3D]}
var world_rock_transforms: Array[Transform3D] = []

var _terrain_mesh_inst: MeshInstance3D = null
var _surface_points := PackedVector3Array()
var _terrain_body: StaticBody3D = null
var _active_detail_root: Node3D = null
var _silhouette_root: Node3D = null
var _grass_mm: MultiMeshInstance3D = null
var _bellwind_perches := PackedVector3Array()
var _orchard_perches := PackedVector3Array()
var _flower_mm: MultiMeshInstance3D = null
var _bobbing_boats: Array[Dictionary] = []
var _harbor_water_mat: Material = null
var _time: float = 0.0

# Static shared caches across all chunks to minimize draw calls & shader churn
static var _mat_factory_checked: bool = false
static var _mat_factory_script: GDScript = null
static var _mat_factory_methods: Dictionary = {}
static var _shared_terrain_mat: Material = null
static var _shared_grass_mat: Material = null
static var _shared_flower_mat: Material = null
static var _shared_rock_mat: Material = null
static var _shared_grass_mesh: ArrayMesh = null
static var _shared_flower_mesh: ArrayMesh = null
static var _shared_rock_mesh: ArrayMesh = null
static var _shared_fallback_tree_meshes: Dictionary = {}  # kind -> {trunk: Mesh, canopy: Mesh, trunk_mat: Mat, canopy_mat: Mat}
static var _glb_cache: Dictionary = {}
static var _mat_cache: Dictionary = {}


class SanctuaryPortalInteractable extends Node3D:
	var sanctuary_id: String = "dawn-cavern"
	var portal_title: String = "萤晶洞窟入口"
	var portal_subtitle: String = "按 F 踏入山洞秘境"
	var accent_hex: String = "42e3d8"
	var radius: float = 5.2

	func _ready() -> void:
		add_to_group("interactable")
		add_to_group("sanctuary_portal")

	func get_interact_radius() -> float:
		return radius

	func get_interact_position() -> Vector3:
		return global_position + Vector3(0.0, 1.8, 0.0)

	func is_interactable_active() -> bool:
		return visible and is_inside_tree()

	func get_interact_prompt() -> Dictionary:
		return {
			"id": "portal-" + sanctuary_id,
			"title": portal_title,
			"subtitle": portal_subtitle,
			"action": "进入秘境",
			"key": "F",
			"type": "sanctuary_portal",
			"sanctuary_id": sanctuary_id,
			"accent": accent_hex,
		}

	func interact(_actor: Node3D) -> void:
		var tree := Engine.get_main_loop() as SceneTree
		var ws: Node = tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null
		if ws != null:
			ws.emit_signal("sanctuary_transition_requested", sanctuary_id)


class InteriorDoorInteractable extends Node3D:
	var interior_id: String = "town-library"
	var door_title: String = "铃风镇知识书馆"
	var radius: float = 3.6

	func _ready() -> void:
		add_to_group("interactable")
		add_to_group("interior_door")

	func get_interact_radius() -> float:
		return radius

	func get_interact_position() -> Vector3:
		return global_position + Vector3(0.0, 1.3, 0.0)

	func is_interactable_active() -> bool:
		return visible and is_inside_tree()

	func get_interact_prompt() -> Dictionary:
		return {
			"id": "door-" + interior_id,
			"title": door_title,
			"subtitle": "推门进入室内设施与居民对话",
			"action": "进入室内",
			"key": "F",
			"type": "interior_door",
			"interior_id": interior_id,
			"accent": "f5c969",
		}

	func interact(actor: Node3D) -> void:
		var tree := Engine.get_main_loop() as SceneTree
		if tree == null:
			return
		var return_pos: Vector3 = actor.global_position if actor != null else global_position
		for mgr in tree.get_nodes_in_group("interior_cell_manager"):
			if mgr.has_method("enter_interior"):
				mgr.call("enter_interior", interior_id, actor, return_pos)
				return
		var ws: Node = tree.root.get_node_or_null("WorldState") if tree.root != null else null
		if ws != null:
			ws.emit_signal("toast_requested", "「%s」木门轻响，请稍候室内场景载入。" % door_title)


func initialize(coord: Vector2i, rig: PlanarReflectionRig = null) -> void:
	chunk_coord = coord
	reflection_rig = rig
	name = "Chunk_%d_%d" % [coord.x, coord.y]
	position = Vector3(float(coord.x) * CHUNK_SIZE, 0.0, float(coord.y) * CHUNK_SIZE)


func _gm() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("GraphicsManager") if (tree != null and tree.root != null) else null


func _ready() -> void:
	var gm: Node = _gm()
	if gm != null and not gm.is_connected("tier_changed", _on_graphics_tier_changed):
		gm.connect("tier_changed", _on_graphics_tier_changed)


func _exit_tree() -> void:
	if reflection_rig != null and _harbor_water_mat != null:
		reflection_rig.unbind_water_material(_harbor_water_mat)
		_harbor_water_mat = null


var _prepared_field: Dictionary = {}


func set_lod(target_lod: int, build_local_terrain: bool = true, prepared: Dictionary = {}) -> void:
	if target_lod == current_lod:
		return
	var prev_lod: int = current_lod
	current_lod = target_lod

	if build_local_terrain:
		_prepared_field = prepared.get("field",{})
		_rebuild_terrain(target_lod,prepared.get("terrain",{}))
	else:
		_clear_terrain()

	if target_lod == LODLevel.LOD_ACTIVE:
		_clear_silhouette()
		if _active_detail_root == null:
			_build_active_details()
	else:
		if prev_lod == LODLevel.LOD_ACTIVE:
			_clear_active_details()
		if _silhouette_root == null:
			_build_distant_silhouette()


func _process(delta: float) -> void:
	if _bobbing_boats.is_empty():
		return
	_time += delta
	for entry in _bobbing_boats:
		var boat: Node3D = entry["node"]
		if not is_instance_valid(boat):
			continue
		var phase: float = float(entry["phase"])
		var base_y: float = float(entry["base_y"])
		boat.position.y = base_y + sin(_time * 1.65 + phase) * 0.14
		boat.rotation.z = sin(_time * 1.35 + phase) * 0.045
		boat.rotation.x = cos(_time * 1.15 + phase * 0.7) * 0.03


func _on_graphics_tier_changed(_new_tier: int) -> void:
	if current_lod == LODLevel.LOD_ACTIVE and _active_detail_root != null:
		_rebuild_grass_and_flowers()
		_sync_town_shadows(_new_tier)


func _sync_town_shadows(tier: int) -> void:
	var town := _active_detail_root.get_node_or_null("BellwindTown")
	if town == null:
		return
	var mode := GeometryInstance3D.SHADOW_CASTING_SETTING_ON if tier >= 2 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	for child in town.get_children():
		if not child is GeometryInstance3D:
			continue
		var id := str(child.name)
		if id.begins_with("TownPlazaStatic_") or id in ["TownFountainKit", "TownBenches", "TownMarketStalls", "TownLamps"]:
			child.cast_shadow = mode


# ==============================================================================
# Material Factory & glTF Safe Loaders
# ==============================================================================

static func _ensure_material_factory() -> void:
	if _mat_factory_checked:
		return
	_mat_factory_checked = true
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if res is GDScript:
			_mat_factory_script = res as GDScript
			for m in _mat_factory_script.get_script_method_list():
				_mat_factory_methods[str(m.get("name", ""))] = true


static func _call_factory(method_name: String, args: Array) -> Material:
	_ensure_material_factory()
	if _mat_factory_script != null and _mat_factory_methods.has(method_name):
		var out: Variant = _mat_factory_script.callv(method_name, args)
		if out is Material:
			return out as Material
	return null


static func get_shared_terrain_material() -> Material:
	if _shared_terrain_mat != null:
		return _shared_terrain_mat
	var m: Material = _call_factory("create_terrain_material", [])
	if m != null:
		_shared_terrain_mat = m
		return _shared_terrain_mat
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = Color(0.39, 0.65, 0.33)
	fallback.roughness = 0.88
	fallback.metallic = 0.0
	_shared_terrain_mat = fallback
	return _shared_terrain_mat


static func _mat_color_key(c: Color) -> String:
	return "%d_%d_%d_%d" % [int(round(c.r * 255.0)), int(round(c.g * 255.0)), int(round(c.b * 255.0)), int(round(c.a * 255.0))]


static func _get_solid_material(tint: Color, moss: float = 0.12, is_rock: bool = false, scale_uv: float = 1.0) -> Material:
	var key: String = "solid|%s|%d|%d|%d" % [_mat_color_key(tint), int(round(moss * 100.0)), 1 if is_rock else 0, int(round(scale_uv * 100.0))]
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var m: Material = _call_factory("create_solid_material", [tint, moss, is_rock, scale_uv])
	if m == null:
		var fallback := StandardMaterial3D.new()
		fallback.albedo_color = tint
		fallback.roughness = 0.84 if is_rock else 0.68
		m = fallback
	_mat_cache[key] = m
	return m


static func _get_cobble_material(tint: Color, moss: float = 0.08, scale_uv: float = 0.28) -> Material:
	var key: String = "cobble|%s|%d|%d" % [_mat_color_key(tint), int(round(moss * 100.0)), int(round(scale_uv * 100.0))]
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var m: Material = _call_factory("create_cobble_material", [tint, moss, scale_uv])
	var out: Material = m if m != null else _get_solid_material(tint, moss, true, scale_uv)
	_mat_cache[key] = out
	return out


static func _get_wood_material(tint: Color, moss: float = 0.06, scale_uv: float = 0.34) -> Material:
	var key: String = "wood|%s|%d|%d" % [_mat_color_key(tint), int(round(moss * 100.0)), int(round(scale_uv * 100.0))]
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var j: Material = _call_factory("create_joinery_material", [tint, "timber"])
	if j != null:
		_mat_cache[key] = j
		return j
	var m: Material = _call_factory("create_wood_material", [tint, moss, scale_uv])
	var out: Material = m if m != null else _get_solid_material(tint, moss, false, scale_uv)
	_mat_cache[key] = out
	return out


static func _get_joinery_material(tint: Color, kind: String = "timber") -> Material:
	var key: String = "join|%s|%s" % [_mat_color_key(tint), kind]
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var j: Material = _call_factory("create_joinery_material", [tint, kind])
	var out: Material = j if j != null else _get_wood_material(tint, 0.04, 0.34)
	_mat_cache[key] = out
	return out


static func _get_cut_stone_material(tint: Color, surface: String = "wall", waterline: float = -9999.0) -> Material:
	var key: String = "cut|%s|%s|%d" % [_mat_color_key(tint), surface, int(round(waterline))]
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var m: Material = _call_factory("create_cut_stone_material", [tint, surface, waterline])
	var out: Material = m if m != null else _get_cobble_material(tint, 0.06, 0.24)
	_mat_cache[key] = out
	return out


static func _get_gorge_rock_material(tint: Color, layered: bool = true) -> Material:
	var key: String = "gorge|%s|%d" % [_mat_color_key(tint), 1 if layered else 0]
	if _mat_cache.has(key):
		return _mat_cache[key] as Material
	var m: Material = _call_factory("create_gorge_rock_material", [tint, layered])
	var out: Material = m if m != null else _get_solid_material(tint, 0.35, true, 0.55)
	_mat_cache[key] = out
	return out


static func _get_harbor_water_material(is_mirror_pool: bool = false) -> Material:
	# harborWater.ts + harborWaveSpectrum.ts + harborWaveGlints.ts drive the
	# 12-component trochoid swell, capillary crest glints and near-shore depth
	# ramp by default. The plain path is a single-sine approximation, so the open
	# K01 harbor takes the spectrum material; mirror pools keep the calm surface.
	if not is_mirror_pool:
		var spectrum: Material = _call_factory("create_harbor_spectrum_water_material", [])
		if spectrum != null:
			return spectrum
	var m: Material = _call_factory("create_harbor_water_material", [is_mirror_pool])
	if m != null:
		return m
	return _get_water_material(true)


static func _get_cascade_material() -> Material:
	var m: Material = _call_factory("create_cascade_material", [])
	if m != null:
		return m
	return _get_waterfall_material()


static func _get_foliage_material(light_col: Color, shadow_col: Color) -> Material:
	var m: Material = _call_factory("create_foliage_material", [light_col, shadow_col])
	if m != null:
		return m
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = light_col.lerp(shadow_col, 0.25)
	fallback.roughness = 0.78
	fallback.cull_mode = BaseMaterial3D.CULL_DISABLED
	return fallback


static func _get_grass_material() -> Material:
	if _shared_grass_mat != null:
		return _shared_grass_mat
	var m: Material = _call_factory("create_grass_material", [])
	if m != null:
		_shared_grass_mat = m
		return _shared_grass_mat
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = Color(0.50, 0.78, 0.34)
	fallback.vertex_color_use_as_albedo = true
	fallback.roughness = 0.82
	fallback.cull_mode = BaseMaterial3D.CULL_DISABLED
	_shared_grass_mat = fallback
	return _shared_grass_mat


static func _get_flower_material() -> Material:
	if _shared_flower_mat != null:
		return _shared_flower_mat
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = Color.WHITE
	fallback.vertex_color_use_as_albedo = true
	fallback.roughness = 0.65
	fallback.cull_mode = BaseMaterial3D.CULL_DISABLED
	_shared_flower_mat = fallback
	return _shared_flower_mat


static func _get_rock_material() -> Material:
	if _shared_rock_mat != null:
		return _shared_rock_mat
	_shared_rock_mat = _get_solid_material(Color(0.56, 0.58, 0.55), 0.30, true, 0.65)
	return _shared_rock_mat


static func _get_water_material(is_k01_harbor: bool) -> Material:
	var m: Material = _call_factory("create_water_material", [is_k01_harbor])
	if m != null:
		return m
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = Color(0.14, 0.62, 0.74, 0.82) if is_k01_harbor else Color(0.12, 0.46, 0.68, 0.88)
	fallback.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fallback.roughness = 0.12 if is_k01_harbor else 0.22
	fallback.metallic = 0.18
	return fallback


static func _get_waterfall_material() -> Material:
	var m: Material = _call_factory("create_waterfall_material", [])
	if m != null:
		return m
	var fallback := StandardMaterial3D.new()
	fallback.albedo_color = Color(0.32, 0.84, 0.96, 0.78)
	fallback.emission_enabled = true
	fallback.emission = Color(0.24, 0.76, 0.92)
	fallback.emission_energy_multiplier = 0.55
	fallback.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fallback.cull_mode = BaseMaterial3D.CULL_DISABLED
	fallback.roughness = 0.15
	return fallback


static func _make_glow_mat(col: Color, energy: float = 2.6, alpha: float = 1.0) -> StandardMaterial3D:
	var key: String = "glow|%s|%d|%d" % [_mat_color_key(col), int(round(energy * 20.0)), int(round(alpha * 100.0))]
	if _mat_cache.has(key):
		return _mat_cache[key] as StandardMaterial3D
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(col.r, col.g, col.b, alpha)
	mat.emission_enabled = true
	mat.emission = col
	mat.emission_energy_multiplier = energy
	mat.roughness = 0.18
	if alpha < 0.99:
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	_mat_cache[key] = mat
	return mat


static func _instantiate_glb(model_file: String) -> Node3D:
	var path: String = "res://assets/models/" + model_file
	if not _glb_cache.has(path):
		if ResourceLoader.exists(path):
			var res: Resource = load(path)
			_glb_cache[path] = res if res is PackedScene else null
		else:
			_glb_cache[path] = null
	var packed: Variant = _glb_cache[path]
	if packed is PackedScene:
		var inst: Node = (packed as PackedScene).instantiate()
		if inst is Node3D:
			return inst as Node3D
	return null


# ==============================================================================
# Terrain Mesh & Jolt ConcavePolygonShape3D Generation (Shared by WorldStreamer)
# ==============================================================================

static func build_terrain_mesh_arrays(coord: Vector2i, grid_n: int, add_skirts: bool, world_space: bool = false, build_collider_faces: bool = false) -> Dictionary:
	var step: float = CHUNK_SIZE / float(grid_n)
	var ox: float = float(coord.x) * CHUNK_SIZE
	var oz: float = float(coord.y) * CHUNK_SIZE
	var stride: int = grid_n + 1
	var vcount: int = stride * stride

	var positions := PackedVector3Array()
	var normals := PackedVector3Array()
	var colors := PackedColorArray()
	var uvs := PackedVector2Array()
	positions.resize(vcount)
	normals.resize(vcount)
	colors.resize(vcount)
	uvs.resize(vcount)

	for gz in range(stride):
		var lz: float = float(gz) * step
		var wz: float = oz + lz
		for gx in range(stride):
			var lx: float = float(gx) * step
			var wx: float = ox + lx
			var idx: int = gz * stride + gx

			var h: float = WorldHeightfield.sample_height(wx, wz)
			var n: Vector3 = WorldHeightfield.sample_normal(wx, wz)
			var road: float = WorldHeightfield.sample_road_mask(wx, wz)
			var biome: String = WorldHeightfield.sample_biome(wx, wz)
			var biome_a: float = WorldHeightfield.sample_biome_tint(biome)

			var slope: float = 1.0 - clampf(n.y, 0.0, 1.0)
			var cliff_w: float = clampf((slope - 0.14) * 3.8 + maxf(0.0, (h - 26.0) / 30.0), 0.0, 1.0)
			var shore_fade: float = clampf((h - 0.45) / 1.4, 0.0, 1.0)
			var grass_w: float = clampf((1.0 - road) * (1.0 - cliff_w) * shore_fade, 0.0, 1.0)

			positions[idx] = Vector3(wx, h, wz) if world_space else Vector3(lx, h, lz)
			normals[idx] = n
			colors[idx] = Color(road, grass_w, cliff_w, biome_a)
			uvs[idx] = TRAIL_STOPS.ROADS.ground_uv(Vector2(wx,wz))

	# All three LODs meet at the same 24 edge samples. Match the silhouette,
	# including the dips where a downward-only skirt left a strip of sky.
	var stitch := add_skirts and not build_collider_faces and grid_n < ACTIVE_GRID and ACTIVE_GRID % grid_n == 0
	var indices := PackedInt32Array()
	var quad_count: int = grid_n * grid_n
	var collider_faces := PackedVector3Array()
	if not stitch:
		indices.resize(quad_count * 6)
		if build_collider_faces:
			collider_faces.resize(quad_count * 6)

		var ic: int = 0
		for gz in range(grid_n):
			for gx in range(grid_n):
				var i00: int = gz * stride + gx
				var i10: int = i00 + 1
				var i01: int = i00 + stride
				var i11: int = i01 + 1

				indices[ic + 0] = i00
				indices[ic + 1] = i10
				indices[ic + 2] = i01
				indices[ic + 3] = i10
				indices[ic + 4] = i11
				indices[ic + 5] = i01

				if build_collider_faces:
					collider_faces[ic + 0] = positions[i00]
					collider_faces[ic + 1] = positions[i10]
					collider_faces[ic + 2] = positions[i01]
					collider_faces[ic + 3] = positions[i10]
					collider_faces[ic + 4] = positions[i11]
					collider_faces[ic + 5] = positions[i01]
				ic += 6

	else:
		# Only re-triangulate the perimeter quads. Cached interior, active mesh
		# and Jolt collision faces retain their regular topology.
		var parts := ACTIVE_GRID / grid_n
		for gz in grid_n:
			for gx in grid_n:
				var v := gz * stride + gx
				var corners := [v, v + 1, v + 1 + stride, v + stride]
				var outside := [gz == 0, gx == grid_n - 1, gz == grid_n - 1, gx == 0]
				if not outside.has(true):
					indices.append_array(PackedInt32Array([v, v+1, v+stride, v+1, v+1+stride, v+stride]))
					continue
				var center := _insert_ring_vertex(positions, normals, colors, uvs, v, v + stride + 1, 0.5, ox, oz, world_space)
				for edge in 4:
					var a: int = corners[edge]
					var b: int = corners[(edge + 1) % 4]
					var prev := a
					if outside[edge]:
						for j in range(1, parts):
							var next := _insert_ring_vertex(positions, normals, colors, uvs, a, b, float(j) / parts, ox, oz, world_space)
							indices.append_array(PackedInt32Array([center, prev, next]))
							prev = next
					indices.append_array(PackedInt32Array([center, prev, b]))
	if add_skirts and not stitch:
		const SKIRT_DROP: float = 2.8
		_append_indexed_skirt(positions, normals, colors, uvs, indices, 0, 1, grid_n, SKIRT_DROP, false)
		_append_indexed_skirt(positions, normals, colors, uvs, indices, grid_n * stride, 1, grid_n, SKIRT_DROP, true)
		_append_indexed_skirt(positions, normals, colors, uvs, indices, 0, stride, grid_n, SKIRT_DROP, true)
		_append_indexed_skirt(positions, normals, colors, uvs, indices, grid_n, stride, grid_n, SKIRT_DROP, false)

	return {
		"v": positions,
		"n": normals,
		"c": colors,
		"uv": uvs,
		"idx": indices,
		"collider_faces": collider_faces,
	}


static func _insert_ring_vertex(
	positions: PackedVector3Array, normals: PackedVector3Array, colors: PackedColorArray,
	uvs: PackedVector2Array, a: int, b: int, t: float, ox: float, oz: float, world_space: bool
) -> int:
	var point := positions[a].lerp(positions[b], t)
	var wx := point.x if world_space else point.x + ox
	var wz := point.z if world_space else point.z + oz
	point.y = WorldHeightfield.sample_height(wx, wz)
	positions.append(point)
	normals.append(normals[a].lerp(normals[b], t).normalized())
	colors.append(colors[a].lerp(colors[b], t))
	uvs.append(uvs[a].lerp(uvs[b], t))
	return positions.size() - 1


static func _append_indexed_skirt(
	positions: PackedVector3Array,
	normals: PackedVector3Array,
	colors: PackedColorArray,
	uvs: PackedVector2Array,
	indices: PackedInt32Array,
	start_idx: int,
	idx_step: int,
	segs: int,
	drop: float,
	flip: bool
) -> void:
	var base_drop: int = positions.size()
	for s in range(segs + 1):
		var src: int = start_idx + s * idx_step
		positions.append(positions[src] - Vector3(0.0, drop, 0.0))
		normals.append(normals[src])
		colors.append(colors[src])
		uvs.append(uvs[src])
	for s in range(segs):
		var a: int = start_idx + s * idx_step
		var b: int = a + idx_step
		var ad: int = base_drop + s
		var bd: int = base_drop + s + 1
		if flip:
			indices.append(a); indices.append(ad); indices.append(b)
			indices.append(b); indices.append(ad); indices.append(bd)
		else:
			indices.append(a); indices.append(b); indices.append(ad)
			indices.append(b); indices.append(bd); indices.append(ad)


func _clear_terrain() -> void:
	_surface_points = PackedVector3Array()
	if _terrain_mesh_inst != null:
		_terrain_mesh_inst.queue_free()
		_terrain_mesh_inst = null
	if _terrain_body != null:
		_terrain_body.queue_free()
		_terrain_body = null


func _rebuild_terrain(lod: int, prepared: Dictionary = {}) -> void:
	_clear_terrain()

	var grid_n: int = ACTIVE_GRID
	var add_skirts: bool = false
	match lod:
		LODLevel.LOD_ACTIVE:
			grid_n = ACTIVE_GRID
			add_skirts = false
		LODLevel.LOD_MID:
			grid_n = MID_GRID
			add_skirts = true
		_:
			grid_n = HLOD_GRID
			add_skirts = true

	var built: Dictionary = prepared if not prepared.is_empty() else build_terrain_mesh_arrays(chunk_coord, grid_n, add_skirts, false, lod == LODLevel.LOD_ACTIVE)
	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	_surface_points = built["v"]
	arrays[Mesh.ARRAY_VERTEX] = _surface_points
	arrays[Mesh.ARRAY_NORMAL] = built["n"]
	arrays[Mesh.ARRAY_COLOR] = built["c"]
	arrays[Mesh.ARRAY_TEX_UV] = built["uv"]
	arrays[Mesh.ARRAY_INDEX] = built["idx"]

	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)

	_terrain_mesh_inst = MeshInstance3D.new()
	_terrain_mesh_inst.name = "TerrainMesh_LOD%d" % lod
	_terrain_mesh_inst.mesh = mesh
	_terrain_mesh_inst.material_override = get_shared_terrain_material()
	# Rolling stylized terrain receives all tree/castle/hero shadows without wasting 27 CSM shadow draw calls casting onto itself!
	_terrain_mesh_inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_terrain_mesh_inst)

	if lod == LODLevel.LOD_ACTIVE:
		_terrain_body = StaticBody3D.new()
		_terrain_body.name = "TerrainCollider"
		_terrain_body.collision_layer = 1
		_terrain_body.collision_mask = 0
		var col := CollisionShape3D.new()
		var shape := ConcavePolygonShape3D.new()
		shape.set_faces(built["collider_faces"] as PackedVector3Array)
		col.shape = shape
		_terrain_body.add_child(col)
		add_child(_terrain_body)


# ==============================================================================
# Active Chunk Details: GPU MultiMesh Grass, Flowers, Trees, Rocks & Landmarks
# ==============================================================================

const TRAIL_STOPS := preload("res://world/RoadsideStops.gd")
var _stops: Array[Dictionary] = []


func _build_active_details() -> void:
	_stops = TRAIL_STOPS.anchors(chunk_coord)
	_active_detail_root = Node3D.new()
	_active_detail_root.name = "ActiveDetails"
	add_child(_active_detail_root)

	_rebuild_grass_and_flowers()
	_spawn_tree_groves_batched()
	_spawn_biome_rocks_batched()
	_spawn_chunk_landmarks()
	if not _stops.is_empty():
		TRAIL_STOPS.new().build(_active_detail_root, _stops,
			Vector3(chunk_coord.x,0,chunk_coord.y) * CHUNK_SIZE, _trail_height.bind(_terrain_vertices()))
	var gm := _gm()
	_sync_town_shadows(int(gm.get("current_tier")) if gm else 1)


func _clear_active_details() -> void:
	_stops.clear()
	if reflection_rig != null and _harbor_water_mat != null:
		reflection_rig.unbind_water_material(_harbor_water_mat)
		_harbor_water_mat = null
	_bobbing_boats.clear()
	_grass_mm = null
	_flower_mm = null
	if _active_detail_root != null:
		_active_detail_root.queue_free()
		_active_detail_root = null


func _clear_silhouette() -> void:
	if _silhouette_root != null:
		_silhouette_root.queue_free()
		_silhouette_root = null


static func _get_grass_tuft_mesh() -> ArrayMesh:
	if _shared_grass_mesh != null:
		return _shared_grass_mesh
	# Refined natural meadow grass tuft (compact tapered blades -> lush ground carpet, ZERO giant V-polygons!)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var root_col := Color(0.24, 0.52, 0.26)
	var tip_col := Color(0.68, 0.90, 0.42)
	var angles: Array[float] = [0.0, PI / 3.0, 2.0 * PI / 3.0]
	for idx in range(angles.size()):
		var ang: float = angles[idx]
		var dx: float = cos(ang) * 0.22
		var dz: float = sin(ang) * 0.22
		var bend_x: float = -sin(ang) * 0.08
		var bend_z: float = cos(ang) * 0.08
		var h: float = 0.44 + float(idx % 2) * 0.09
		var p_bl := Vector3(-dx, 0.0, -dz)
		var p_br := Vector3(dx, 0.0, dz)
		var p_tip := Vector3(bend_x, h, bend_z)
		var n := Vector3(0.0, 1.0, 0.0)
		st.set_normal(n); st.set_color(root_col); st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p_bl)
		st.set_normal(n); st.set_color(root_col); st.set_uv(Vector2(1.0, 1.0)); st.add_vertex(p_br)
		st.set_normal(n); st.set_color(tip_col);  st.set_uv(Vector2(0.5, 0.0)); st.add_vertex(p_tip)
	_shared_grass_mesh = st.commit()
	return _shared_grass_mesh


static func _get_flower_cluster_mesh() -> ArrayMesh:
	if _shared_flower_mesh != null:
		return _shared_flower_mesh
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var offsets: Array[Vector3] = [
		Vector3(0.0, 0.48, 0.0),
		Vector3(0.18, 0.42, 0.12),
		Vector3(-0.16, 0.44, -0.10),
	]
	for o in offsets:
		var s: float = 0.14
		var n := Vector3.UP
		var p0 := o + Vector3(-s, 0.0, -s)
		var p1 := o + Vector3(s, 0.0, -s)
		var p2 := o + Vector3(s, 0.0, s)
		var p3 := o + Vector3(-s, 0.0, s)
		st.set_normal(n); st.set_color(Color.WHITE); st.set_uv(Vector2(0, 0)); st.add_vertex(p0)
		st.set_normal(n); st.set_color(Color.WHITE); st.set_uv(Vector2(1, 0)); st.add_vertex(p1)
		st.set_normal(n); st.set_color(Color.WHITE); st.set_uv(Vector2(1, 1)); st.add_vertex(p2)
		st.set_normal(n); st.set_color(Color.WHITE); st.set_uv(Vector2(0, 0)); st.add_vertex(p0)
		st.set_normal(n); st.set_color(Color.WHITE); st.set_uv(Vector2(1, 1)); st.add_vertex(p2)
		st.set_normal(n); st.set_color(Color.WHITE); st.set_uv(Vector2(0, 1)); st.add_vertex(p3)
	_shared_flower_mesh = st.commit()
	return _shared_flower_mesh


static func _get_rock_mesh() -> ArrayMesh:
	if _shared_rock_mesh != null:
		return _shared_rock_mesh
	_shared_rock_mesh = MeshBatcher.create_faceted_crag_mesh()
	return _shared_rock_mesh


func _rebuild_grass_and_flowers() -> void:
	if _grass_mm != null:
		_grass_mm.queue_free()
		_grass_mm = null
	if _flower_mm != null:
		_flower_mm.queue_free()
		_flower_mm = null
	if _active_detail_root == null:
		return

	var density_tier: String = "medium"
	var max_dist: float = 68.0
	var gm: Node = _gm()
	if gm != null:
		var tier_val: int = int(gm.get("current_tier"))
		if tier_val == 0:
			density_tier = "low"
		elif tier_val >= 2:
			density_tier = "high"
		else:
			density_tier = "medium"
		var cfg: Dictionary = gm.call("get_config") as Dictionary
		max_dist = float(cfg.get("grass_max_dist", 68.0))

	var field := _prepared_field
	_prepared_field = {}
	if field.is_empty() or field.tier != density_tier:
		field = bake_meadow(chunk_coord,density_tier,max_dist,_terrain_vertices(),_stops)
	var center_biome: String = field.biome
	var effective_dist: float = field.range_m
	var chunk_origin := Vector3(chunk_coord.x,0,chunk_coord.y) * CHUNK_SIZE
	_bellwind_perches = field.bellwind
	_orchard_perches = field.orchard
	if field.grass.count > 0:
		var palette: Dictionary = PainterlyMeadowRestorer.get_biome_grass_palette(center_biome)
		# Keep full tree and flower horizons. Individual blades merge into the turf sooner.
		palette["max_distance"] = minf(effective_dist, 60.0 if density_tier == "high" else 49.0)
		palette["visual_layers"] = CLUTTER_VISUAL_LAYER
		_grass_mm = PainterlyMeadowRestorer.build_meadow_grass_multimesh(chunk_origin, [], palette, density_tier,field.grass)
		_grass_mm.name = "StylizedGrass"
		(_grass_mm as PainterlyMeadowRestorer.FloraMultiMeshInstance3D).ground_vertices = _surface_points
		_grass_mm.call("enable_chunk_culling")
		_active_detail_root.add_child(_grass_mm)

	if field.flowers.count > 0:
		_flower_mm = PainterlyMeadowRestorer.build_wildflower_clusters_multimesh([], center_biome,field.flowers,density_tier)
		_flower_mm.name = "Wildflowers"
		_flower_mm.call("enable_chunk_culling")
		_flower_mm.visibility_range_end = minf(effective_dist * 0.92, 64.0)
		_active_detail_root.add_child(_flower_mm)


# Stateless CPU preparation for both initial loads and worker jobs. No
# scene-tree access, mesh uploads, material cache writes or physics calls.
static func bake_meadow(coord: Vector2i, density_tier: String, max_dist: float, terrain_vertices: PackedVector3Array, stops: Array[Dictionary]) -> Dictionary:
	var bellwind := PackedVector3Array()
	var orchard := PackedVector3Array()
	# Per 128 m chunk, before the 12 m MultiMesh cells cull outlying tufts.
	# Compact eight-triangle tufts leave room to double near/mid coverage.
	var target_grass: int = 3020
	var target_flowers: int = 330
	var effective_dist: float = minf(max_dist, 56.0)
	if density_tier == "low":
		target_grass = 900
		target_flowers = 210
		effective_dist = minf(max_dist, 44.0)
	elif density_tier == "high":
		target_grass = 3360
		target_flowers = 345
		effective_dist = minf(max_dist, 70.0)

	var rng := RandomNumberGenerator.new()
	rng.seed = int(coord.x * 73856093 ^ coord.y * 19349663 ^ 4219)
	var ox: float = float(coord.x) * CHUNK_SIZE
	var oz: float = float(coord.y) * CHUNK_SIZE
	var chunk_origin := Vector3(ox, 0.0, oz)
	var center_biome: String = WorldHeightfield.sample_biome(ox + 64.0, oz + 64.0)

	# Reallocate part of the fixed seed budget to the understory around
	# grounded habitats. Keep paths, approach lanes and the interaction pad clear.
	var understory: Array[Vector3] = []
	if density_tier != "low":
		for habitat in HabitatEcology.get_habitat_registry():
			var center: Vector3 = habitat["pos"]
			if habitat["chunk"] == coord and center.y < 42.0:
				understory.append(center)
	var seeded := mini(understory.size() * 900, int(target_grass * 0.50))
	var grass_samples: Array[Dictionary] = []
	for _i in range(target_grass * 2):
		if grass_samples.size() >= target_grass:
			break
		var lx: float = rng.randf_range(0.8, CHUNK_SIZE - 0.8)
		var lz: float = rng.randf_range(0.8, CHUNK_SIZE - 0.8)
		if _i < seeded:
			var anchor := understory[_i % understory.size()]
			var angle := rng.randf() * TAU
			var radius := sqrt(rng.randf_range(3.6 * 3.6, 12.8 * 12.8))
			lx = anchor.x - ox + radius * cos(angle)
			lz = anchor.z - oz + radius * sin(angle)
			if lx < 0.0 or lz < 0.0 or lx >= CHUNK_SIZE or lz >= CHUNK_SIZE:
				continue
		var wx: float = ox + lx
		var wz: float = oz + lz
		if WorldHeightfield.is_in_building_exclusion(wx, wz):
			continue
		# Keep Bellwind Town stone flagstone plaza interior clean of poking grass blades
		if coord == Vector2i(0, 0):
			var dx_p: float = wx
			var dz_p: float = wz - 16.0
			if dx_p * dx_p + dz_p * dz_p < 12.85 * 12.85:
				continue
		var h: float = WorldHeightfield.sample_height(wx, wz)
		if h < 0.85 or h > 42.0:
			continue
		if WorldHeightfield.sample_road_mask(wx, wz) > 0.24:
			continue
		var n: Vector3 = WorldHeightfield.sample_normal(wx, wz)
		if n.y < 0.78:
			continue
		# Root blades in the same triangle as the rendered ground, including
		# where a coarse slope differs from the analytic heightfield.
		h = _grounded_height(terrain_vertices, lx, lz, h)
		var s: float = rng.randf_range(0.84, 1.24)
		grass_samples.append({
			"local_pos": Vector3(lx, h, lz),
			"world_pos": Vector3(wx, h, wz),
			"normal": n,
			"scale": s,
			"height": rng.randf_range(0.88, 1.18),
			"yaw": rng.randf_range(0.0, TAU),
			"seed": rng.randf(),
		})

	var flower_samples: Array[Dictionary] = []
	for _i in range(target_flowers * 2):
		if flower_samples.size() >= target_flowers:
			break
		var lx: float = rng.randf_range(1.2, CHUNK_SIZE - 1.2)
		var lz: float = rng.randf_range(1.2, CHUNK_SIZE - 1.2)
		var wx: float = ox + lx
		var wz: float = oz + lz
		if WorldHeightfield.is_in_building_exclusion(wx, wz):
			continue
		if coord == Vector2i(0, 0):
			var dx_p: float = wx
			var dz_p: float = wz - 16.0
			if dx_p * dx_p + dz_p * dz_p < 12.80 * 12.80:
				continue
		var h: float = WorldHeightfield.sample_height(wx, wz)
		if h < 1.2 or h > 30.0:
			continue
		if WorldHeightfield.sample_road_mask(wx, wz) > 0.20:
			continue
		var n: Vector3 = WorldHeightfield.sample_normal(wx, wz)
		if n.y < 0.83:
			continue
		flower_samples.append({
			"local_pos": Vector3(lx, h, lz),
			"world_pos": Vector3(wx, h, wz),
			"normal": n,
			"scale": rng.randf_range(0.92, 1.38),
			"yaw": rng.randf_range(0.0, TAU),
			"seed": rng.randf(),
		})

	if coord.x in [-1,0] and coord.y in [-1,0]:
		_sow_north_verge(coord,terrain_vertices,density_tier,grass_samples,flower_samples)
	_scatter_road_flowers(coord,grass_samples, flower_samples, density_tier, terrain_vertices)
	_trail_verges(coord,stops,grass_samples, flower_samples, density_tier, terrain_vertices)
	if coord == Vector2i.ZERO:
		_append_bellwind_banks(bellwind,grass_samples, flower_samples, density_tier)
		_append_south_meadow(grass_samples, flower_samples, density_tier, terrain_vertices)
		_append_wind_pockets(orchard,grass_samples, flower_samples, density_tier, terrain_vertices)

	# Fold Lighthouse Breakwater coastal grass & sea-cliff wildflowers into Chunk (-1,0)'s shared MultiMeshes (-2 DCs!)
	if coord == Vector2i(-1, 0):
		var lh_head := Vector3(-92.5, 1.85, 52.5)
		for gi in range(26):
			var ga: float = deg_to_rad(68.0 + float(gi) * 9.8)
			var gr: float = 6.25 + fmod(float(gi * 7), 3.0) * 0.28
			var wp_lh: Vector3 = lh_head + Vector3(cos(ga) * gr, 0.12, sin(ga) * gr)
			grass_samples.append({
				"local_pos": Vector3(wp_lh.x - ox, wp_lh.y, wp_lh.z - oz),
				"world_pos": wp_lh,
				"normal": Vector3.UP,
				"scale": 0.78 + fmod(float(gi * 5), 4.0) * 0.10,
				"yaw": ga + float(gi) * 0.7,
				"seed": fmod(float(gi) * 0.31, 1.0),
			})
			if gi % 2 == 0:
				var fp_lh: Vector3 = lh_head + Vector3(cos(ga + 0.06) * (gr - 0.22), 0.13, sin(ga + 0.06) * (gr - 0.22))
				flower_samples.append({
					"local_pos": Vector3(fp_lh.x - ox, fp_lh.y, fp_lh.z - oz),
					"world_pos": fp_lh,
					"normal": Vector3.UP,
					"scale": 0.85 + fmod(float(gi * 3), 3.0) * 0.12,
					"yaw": ga,
					"species": gi % 6,
				})

	# Fold Dusk-Tide Sea-Arch coastal cliff grass & poppies into Chunk (-4,-5)'s shared MultiMeshes (-2 DCs!)
	if coord == Vector2i(-4, -5):
		var dt_fc := Vector3(-527.8, 12.0, -504.4)
		for di in range(48):
			var da: float = float(di) * TAU / 48.0 + sin(float(di) * 1.9) * 0.14
			var dr: float = 6.35 + fmod(float(di * 13), 7.0) * 1.05
			var dwx: float = dt_fc.x + cos(da) * dr
			var dwz: float = dt_fc.z + sin(da) * dr
			if Vector2(dwx + 510.0, dwz + 520.0).length() < 18.6 or Vector2(dwx + 524.5, dwz + 508.5).length() < 3.1:
				continue
			var dwy: float = WorldHeightfield.sample_height(dwx, dwz)
			if dwy < 3.5:
				continue
			grass_samples.append({
				"local_pos": Vector3(dwx - ox, dwy, dwz - oz),
				"world_pos": Vector3(dwx, dwy, dwz),
				"normal": WorldHeightfield.sample_normal(dwx, dwz),
				"scale": 0.84 + fmod(float(di * 7), 4.0) * 0.12,
				"yaw": da,
				"seed": fmod(float(di) * 0.43, 1.0),
			})
			if di % 3 == 0:
				flower_samples.append({
					"local_pos": Vector3(dwx + 0.22 - ox, dwy, dwz - 0.18 - oz),
					"world_pos": Vector3(dwx + 0.22, dwy, dwz - 0.18),
					"normal": Vector3.UP,
					"scale": 0.88 + fmod(float(di * 5), 3.0) * 0.12,
					"yaw": da * 1.4,
					"species": di % 6,
				})

	var result := PainterlyMeadowRestorer.prepare_field(chunk_origin,grass_samples,flower_samples,center_biome)
	result.merge({"tier":density_tier,"range_m":effective_dist,"biome":center_biome,"bellwind":bellwind,"orchard":orchard})
	return result


# LCG used by flowers.ts. Explicit low 32 bits preserve the browser sequence.
static func _next_flower_seed(state: int) -> int:
	return (state * 1664525 + 1013904223) & 0xffffffff


static func _grounded_height(terrain_vertices: PackedVector3Array, lx: float, lz: float, h: float) -> float:
	if terrain_vertices.size() == (ACTIVE_GRID + 1) * (ACTIVE_GRID + 1):
		var grid := Vector2(lx, lz) * (float(ACTIVE_GRID) / CHUNK_SIZE)
		var cell := grid.floor()
		var frac := grid - cell
		var row := ACTIVE_GRID + 1
		var a := int(cell.y) * row + int(cell.x)
		var b := terrain_vertices[a+1].y
		var c := terrain_vertices[a+row].y
		if frac.x + frac.y <= 1.0:
			h = terrain_vertices[a].y * (1.0 - frac.x - frac.y) + b * frac.x + c * frac.y
		else:
			h = terrain_vertices[a+row+1].y * (frac.x + frac.y - 1.0) + b * (1.0 - frac.y) + c * (1.0 - frac.x)
	return h


func _trail_height(x: float, z: float, vertices: PackedVector3Array) -> float:
	return _baked_height(chunk_coord,x,z,vertices)


static func _baked_height(coord: Vector2i, x: float, z: float, vertices: PackedVector3Array) -> float:
	if x >= 0.0 and x < CHUNK_SIZE and z >= 0.0 and z < CHUNK_SIZE and vertices.size() == (ACTIVE_GRID+1)*(ACTIVE_GRID+1):
		return _grounded_height(vertices, x, z, 0.0)
	return WorldHeightfield.sample_height(x + coord.x*CHUNK_SIZE, z + coord.y*CHUNK_SIZE)


static func _scatter_road_flowers(coord: Vector2i, grass: Array[Dictionary], flowers: Array[Dictionary], tier: String, vertices: PackedVector3Array) -> void:
	# Scatter small drifts along the entire journey. The same seed owns both
	# sides of a bend so crossing a chunk boundary never reseeds the meadow.
	var origin := Vector3(coord.x,0,coord.y)*CHUNK_SIZE
	var bounds := Rect2(Vector2(origin.x,origin.z),Vector2.ONE*CHUNK_SIZE)
	var rng := RandomNumberGenerator.new()
	var density := 32 if tier == "high" else (21 if tier == "medium" else 6)
	for line in TRAIL_STOPS.ROADS.LINES:
		for k in range(1,line.size()):
			var a: Vector3 = line[k-1]
			var b: Vector3 = line[k]
			if not bounds.intersects(Rect2(Vector2(a.x,a.z),Vector2(b.x-a.x,b.z-a.z)).abs().grow(12.0)):
				continue
			var tangent := Vector3(b.x-a.x,0,b.z-a.z).normalized()
			var across := tangent.cross(Vector3.UP)
			for j in range(18):
				rng.seed = int(a.x*3871 + a.z*769 + j*11587)
				var center := a.lerp(b,(float(j)+rng.randf())/18.0)
				if Vector2(center.x,center.z).length() < 138.0:
					continue
				center += across * (1.0 if j%2 == 0 else -1.0) * rng.randf_range(4.9,7.9)
				if not bounds.grow(5).has_point(Vector2(center.x,center.z)):
					continue
				for tuft in range(density):
					var p := center - origin + tangent*rng.randf_range(-3.8,3.8) + across*rng.randf_range(-1.1,1.1)
					var seed := rng.randf()
					var wp := p+origin
					if not bounds.has_point(Vector2(wp.x,wp.z)) or TRAIL_STOPS.ROADS.mask(Vector2(wp.x,wp.z)) > 0.54:
						continue
					p.y = _baked_height(coord,p.x,p.z,vertices)
					var sample := {"local_pos":p, "world_pos":p+origin, "normal":Vector3.UP,
						"bank":true, "yaw":seed*TAU, "seed":seed, "scale":0.9+0.5*seed}
					if tuft%4 == 0:
						sample["species"] = j%6
						flowers.append(sample)
					else:
						grass.append(sample)


static func _trail_verges(coord: Vector2i, stops: Array[Dictionary], grass: Array[Dictionary], flowers: Array[Dictionary], tier: String, vertices: PackedVector3Array) -> void:
	if stops.is_empty():
		return
	var origin := Vector3(coord.x,0,coord.y) * CHUNK_SIZE
	var rng := RandomNumberGenerator.new()
	rng.seed = 62147 + coord.x * 1051 + coord.y
	for mark in stops:
		var count := 910 if tier == "high" else (620 if tier == "medium" else 180)
		var frame: Basis = mark.axis
		var center: Vector3 = mark.p - origin
		for i in range(count):
			var side := -1.0 if i%2 == 0 else 1.0
			var u := rng.randf_range(-12,12)
			var v := side * (5.5 + sin(u*0.73)*0.73 + rng.randf_range(-1.38,1.71))
			var p := center + frame * Vector3(u, 0, v + 7.3)
			if p.x < 0.0 or p.x >= CHUNK_SIZE or p.z < 0.0 or p.z >= CHUNK_SIZE:
				continue
			if p.distance_squared_to(center) < 8.4 or TRAIL_STOPS.ROADS.mask(Vector2(p.x + origin.x,p.z + origin.z)) > 0.34:
				continue
			p.y = _baked_height(coord,p.x, p.z, vertices)
			var seed := rng.randf()
			var sample := {"local_pos":p,"world_pos":p+origin,"normal":Vector3.UP,
				"bank":true,"yaw":seed*TAU,"seed":seed,"scale":0.84+0.52*seed}
			if i%4 == 0:
				sample["species"] = PainterlyMeadowRestorer.pick_wildflower_species(p.x,p.z,"arch",seed,rng.randf())
				flowers.append(sample)
			else:
				grass.append(sample)


func _trail_trees(by_kind: Dictionary, world_by_kind: Dictionary, colliders: MeshBatcher.StaticColliderBatch) -> void:
	if _stops.is_empty():
		return
	var origin := Vector3(chunk_coord.x,0,chunk_coord.y) * CHUNK_SIZE
	var vertices := _terrain_vertices()
	for mark in _stops:
		if mark.style == "post" or mark.style == "seat":
			continue
		var frame: Basis = mark.axis
		for spec in [[-4.7,-2.8,1.23,"cherry"],[5.5,-4.6,1.62,"broadleaf"],[-8.5,16.5,1.44,"pine"],[9.8,18.2,1.26,"cherry"]]:
			var p: Vector3 = mark.p - origin + frame * Vector3(spec[0],0,spec[1])
			if p.x < 0 or p.x >= CHUNK_SIZE or p.z < 0 or p.z >= CHUNK_SIZE:
				continue
			if TRAIL_STOPS.ROADS.mask(Vector2(p.x + origin.x,p.z + origin.z)) > 0.10:
				continue
			p.y = _trail_height(p.x,p.z,vertices) - 0.10
			var scale_tree: float = spec[2]
			var basis_tree := Basis(Vector3.UP,p.z).scaled(Vector3.ONE * scale_tree)
			by_kind[spec[3]].append(Transform3D(basis_tree,p))
			world_by_kind[spec[3]].append(Transform3D(basis_tree,p+origin))
			colliders.add_cylinder(p + Vector3.UP * (1.8*scale_tree),0.42*scale_tree,3.8*scale_tree)


func _terrain_vertices() -> PackedVector3Array:
	if _terrain_mesh_inst == null or _terrain_mesh_inst.mesh == null:
		return PackedVector3Array()
	return _surface_points


static func _append_south_meadow(grass: Array[Dictionary], flowers: Array[Dictionary], tier: String, vertices: PackedVector3Array) -> void:
	# Irregular ribbons of flowers around the close-cropped combat lawn.
	var rng := RandomNumberGenerator.new()
	rng.seed = 1446
	var count := 1880 if tier == "high" else (1450 if tier == "medium" else 520)
	for i in range(count):
		var a := rng.randf() * TAU
		var r := 0.65 + 11.5 * sqrt(rng.randf())
		var x := 15.9 + cos(a) * r
		var z := 42.7 + sin(a) * r
		var clump := sin(x * 1.32 + cos(z * 1.8)) * cos(z * 0.86)
		var fringe := smoothstep(2.8, 6.1, r + 1.2 * clump)
		var flower := i % 4 == 0 and fringe > 0.5 and clump > -0.29
		var y := _grounded_height(vertices, x, z, 0.0) if vertices.size() == (ACTIVE_GRID + 1) * (ACTIVE_GRID + 1) else WorldHeightfield.sample_height(x, z)
		var wp := Vector3(x, y, z)
		var seed := rng.randf()
		var width := 1.04 + seed * 0.36
		var height := (0.34 + 0.84 * fringe) * (0.81 + 0.38 * seed + 0.23 * clump)
		var sample := {"local_pos": wp, "world_pos": wp, "normal": Vector3.UP, "bank": true,
			"yaw": rng.randf() * TAU, "seed": seed, "tone": rng.randf(), "scale_vec": Vector3(width, height, width)}
		if flower:
			sample["species"] = PainterlyMeadowRestorer.pick_wildflower_species(x, z, "start", seed, clump * 0.45 + 0.5)
			flowers.append(sample)
		else:
			grass.append(sample)


static func _append_wind_pockets(orchard: PackedVector3Array, grass: Array[Dictionary], flowers: Array[Dictionary], tier: String, vertices: PackedVector3Array) -> void:
	# Crescent drifts at the north entrance and along the far edge of the
	# battle lawn. Footpaths and the centre of the arena stay cropped.
	orchard.clear()
	var rng := RandomNumberGenerator.new()
	rng.seed = 93762
	var count := 280 if tier == "high" else (192 if tier == "medium" else 74)
	for j in 5:
		var center: Vector2 = [Vector2(6.8, 1.8), Vector2(9.9, 3.35), Vector2(12.0, 36.2),
			Vector2(19.3, 36.1), Vector2(22.6, 42.9)][j]
		var axis := Vector2.from_angle([0.28,0.61,-0.44,0.34,1.35][j])
		for i in count:
			var radius := sqrt(rng.randf())
			var a := rng.randf() * TAU
			var u := radius * cos(a)
			var v := radius * sin(a)
			var p := center + axis * u * 3.4 + axis.orthogonal() * (v * 1.46 + 0.35 * sin(4.8 * u))
			if p.y <= 0.15 or p.x < 3.25 or p.distance_squared_to(Vector2(0,16)) < 171.61:
				continue
			if p.distance_squared_to(Vector2(15.9,42.7)) < 26.01:
				continue
			var root := Vector3(p.x, _baked_height(Vector2i.ZERO,p.x, p.y, vertices), p.y)
			var seed := rng.randf()
			var tone := rng.randf()
			var tuft := 1.0 - smoothstep(0.38,1.0,radius)
			var height := 0.59 + 0.46 * seed + 0.43 * tuft
			var width := 1.05 + 0.34 * tone
			var sample := {"local_pos":root, "world_pos":root, "bank":true, "yaw":tone*TAU,
				"normal":Vector3.UP, "seed":seed, "tone":tone, "scale_vec":Vector3(width,height,width)}
			if i % 5 == 0:
				var family: int = [5, 2, 4, 5, 3][j] if seed > 0.27 else 2
				sample.species = family
				flowers.append(sample)
				if j >= 2 and tone < 0.46:
					var h := float(PainterlyMeadowRestorer.FLOWER_HEIGHT[family]) * height * (0.75 + 0.50 * seed)
					orchard.append(root + Vector3.UP * h)
			else:
				grass.append(sample)


# The generous town building exclusion also removes the grass under the
# trees north of the plaza. Use the baked triangles here, including across
# x/z zero, to avoid floating roots on the shoulders of the track.
static func _sow_north_verge(coord: Vector2i, vertices: PackedVector3Array, tier: String, grass: Array[Dictionary], flowers: Array[Dictionary]) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 63371 + 79 * coord.x + 17 * coord.y
	var origin := Vector3(coord.x,0,coord.y)*CHUNK_SIZE
	var count := 1560 if tier == "high" else (1130 if tier == "medium" else 365)
	if coord.y == 0:
		count = int(count * 0.14)
	for i in count:
		var x := rng.randf_range(0.04,18.7) * (-1.0 if coord.x < 0 else 1.0)
		var z := rng.randf_range(-23.0,-0.04) if coord.y < 0 else rng.randf_range(0.04,3.05)
		var track := 2.22 + 0.28 * sin(z * 0.76) + 0.16 * sin(2.18*z+x)
		if absf(x - (16.0-z)/15.0) < track or (z > -4.0 and absf(x) > 10.4):
			continue
		# Keep the two lateral paths and the plaza kerb open.
		if Vector2(x,z-16.0).length_squared() < 13.05*13.05 or WorldHeightfield.sample_road_mask(x,z) > 0.44:
			continue
		var group := 0.5 + 0.25 * sin(x * 1.74 + z * 0.64) + 0.25 * cos(z * 2.43 - x * 0.52)
		var seed := rng.randf()
		var p := Vector3(x,0,z) - origin
		p.y = _grounded_height(vertices,p.x,p.z,5.50)
		var rise := (0.61 + group*0.60) * (0.73 + 0.45*seed)
		var sample := {"local_pos":p,"world_pos":p+origin,"seed":seed,"yaw":rng.randf()*TAU,
			"bank":true, "scale_vec":Vector3(1.22,rise,1.22)}
		grass.append(sample)
		if group > 0.54 and seed < 0.24:
			var flower := sample.duplicate()
			flower["scale_vec"] = Vector3(0.94,0.87+0.48*group,0.94)
			flower["species"] = 2 if group > 0.83 else (1 if sin(x+z*0.3)>0.0 else 3)
			flowers.append(flower)


static func _append_bellwind_banks(bellwind: PackedVector3Array, grass: Array[Dictionary], flowers: Array[Dictionary], tier: String) -> void:
	bellwind.clear()
	var state := 37
	var floor_y := WorldHeightfield.sample_height(0.0, 16.0)
	var stems := 1540 if tier == "high" else (1180 if tier == "medium" else 480)
	var tufts := 4950 if tier == "high" else (3660 if tier == "medium" else 1510)
	# Generate the perches first. Additional grass never reshuffles them.
	for i in range(stems + tufts):
		var flower := i < stems
		state = _next_flower_seed(state)
		var u := float(state) / 4294967296.0
		state = _next_flower_seed(state)
		var v := float(state) / 4294967296.0
		state = _next_flower_seed(state)
		var seed := float(state) / 4294967296.0
		state = _next_flower_seed(state)
		var tone := float(state) / 4294967296.0
		var side := -1.0 if i % 2 == 0 else 1.0
		var x: float
		var z: float
		var y: float
		var bed := i % 10
		var height := 1.0
		var width := 1.0
		if bed < 4:
			# Deform the same seeds as the paving mask. The two banks use
			# different phases, with short satellite blooms along the fringe.
			var span := sqrt(v)
			var along := sin(u * TAU) * span
			var across := cos(u * TAU) * span
			var phase := along * 5.4 + side * 1.75
			var center := 3.92 + 0.235 * sin(phase) + 0.098 * sin(phase * 2.45)
			var radius := 1.19 + 0.18 * sin(phase * 1.72 - side)
			var fringe := smoothstep(0.69, 1.0, span)
			var spray := fringe * (tone - 0.45) * 0.38
			if flower and span > 0.72 and tone > 0.81:
				spray += 0.24 + seed * 0.39
			var reach := 1.0 + spray
			x = side * maxf(1.87, center + across * radius * reach)
			z = 21.70 + 2.82 * along * (1.0 + 0.55 * spray)
			var clump := 0.14 * sin(phase * 1.82 + across) + 0.075 * cos(phase * 3.1 - across)
			height = clampf(1.06 + clump + 0.38 * (seed - 0.5) - fringe * (0.20 if flower else 0.37), 0.40, 1.39)
			width = 1.0 - 0.14 * fringe
			y = floor_y + 0.092
		elif bed < 6:
			x = side * (5.75 + cos(u * TAU) * 2.48 * sqrt(v))
			z = 8.12 + sin(u * TAU) * 1.34 * sqrt(v)
			y = floor_y + 0.09
		else:
			# Wrap around the northern verge and down the slope beyond
			# the road. The entire plaza is owned by this one chunk.
			var angle := lerpf(0.21, 1.085, u)
			var radius := 12.88 + 6.85 * v * v
			x = side * sin(angle) * radius
			z = 16.0 - cos(angle) * radius
			if absf(x) > 11.1 and z > 3.8:
				continue
			y = WorldHeightfield.sample_height(x, z)
		var p := Vector3(x, y, z)
		var sample := {"local_pos": p, "world_pos": p, "normal": Vector3.UP,
			"yaw": 18.85 * seed, "seed": seed, "tone": tone, "bank": true,
			"scale_vec": Vector3(width, height, width)}
		if flower:
			var species := PainterlyMeadowRestorer.pick_wildflower_species(x, z, "start", seed, tone)
			sample["species"] = species
			flowers.append(sample)
			if tone < 0.23 and bellwind.size() < 96:
				var top := float(PainterlyMeadowRestorer.FLOWER_HEIGHT[species]) * (0.75 + 0.50 * seed) * height
				bellwind.append(p + Vector3.UP * top)
		else:
			grass.append(sample)


# Deterministic world transforms shared by detailed chunks and the next
# belt of canopy. The second belt builds no bodies, grass or landmark nodes.
static func grove_layout(coord: Vector2i) -> Dictionary:
	var rng := RandomNumberGenerator.new()
	rng.seed = int(coord.x * 92821 ^ coord.y * 68917 ^ 1337)
	var ox: float = float(coord.x) * CHUNK_SIZE
	var oz: float = float(coord.y) * CHUNK_SIZE
	var center_biome: String = WorldHeightfield.sample_biome(ox + 64.0, oz + 64.0)

	var target_trees: int = 12 if center_biome == "sector-arch" else 8
	var placed: Array[Vector2] = []
	var world_by_kind: Dictionary = {
		"broadleaf": [] as Array[Transform3D],
		"pine": [] as Array[Transform3D],
		"cherry": [] as Array[Transform3D],
	}

	for _attempt in range(target_trees * 4):
		if placed.size() >= target_trees:
			break
		var lx: float = rng.randf_range(5.0, CHUNK_SIZE - 5.0)
		var lz: float = rng.randf_range(5.0, CHUNK_SIZE - 5.0)
		var wx: float = ox + lx
		var wz: float = oz + lz
		if WorldHeightfield.is_in_building_exclusion(wx, wz):
			continue
		# Keep Silverleaf Stone Bridge (560, 92) & Sakura Moon-Gate (545.5, 85) sightlines 100% unobstructed!
		if Vector2(wx - 560.0, wz - 92.0).length_squared() < 400.0 or Vector2(wx - 545.5, wz - 85.0).length_squared() < 256.0:
			continue
		var h: float = WorldHeightfield.sample_height(wx, wz)
		if h < 1.8 or h > 48.0:
			continue
		if WorldHeightfield.sample_road_mask(wx, wz) > 0.12:
			continue
		var n: Vector3 = WorldHeightfield.sample_normal(wx, wz)
		if n.y < 0.80:
			continue

		var too_close: bool = false
		var p2 := Vector2(lx, lz)
		for prev in placed:
			if p2.distance_squared_to(prev) < 60.0:
				too_close = true
				break
		if too_close:
			continue
		placed.append(p2)

		var biome: String = WorldHeightfield.sample_biome(wx, wz)
		var tree_kind: String = "broadleaf"
		var roll: float = rng.randf()
		if h > 18.0:
			tree_kind = "pine"
		elif biome == "sector-arch":
			tree_kind = "cherry" if roll < 0.42 else "broadleaf"
		elif biome == "sector-deep":
			tree_kind = "pine" if roll < 0.72 else "broadleaf"
		else:
			if roll < 0.24:
				tree_kind = "cherry"
			elif roll < 0.50:
				tree_kind = "pine"
			else:
				tree_kind = "broadleaf"

		var s_min: float = 1.18 if biome == "sector-arch" else 1.08
		var s_max: float = 1.62 if biome == "sector-arch" else 1.48
		var s: float = rng.randf_range(s_min, s_max)
		var rot_y: float = rng.randf_range(0.0, TAU)
		var b_tf := Basis(Vector3.UP, rot_y).scaled(Vector3(s, s, s))
		(world_by_kind[tree_kind] as Array[Transform3D]).append(Transform3D(b_tf, Vector3(wx, h - 0.12, wz)))


	# The north gate opens on two offset groves. Use the streamed trunk and
	if coord == Vector2i.ZERO:
		for spec in [[-9.4, -3.8, 1.08, "broadleaf"], [11.6, -5.6, 1.14, "broadleaf"],
				[-14.4, -11.7, 1.07, "pine"], [6.9, -16.0, 1.23, "pine"],
				[-6.5, -20.4, 1.36, "pine"], [17.2, -15.2, 1.06, "pine"]]:
			var p := Vector3(spec[0], 0.0, spec[1])
			p.y = WorldHeightfield.sample_height(p.x, p.z) - 0.12
			var sc := float(spec[2])
			var tr := Transform3D(Basis(Vector3.UP, p.x).scaled(Vector3.ONE * sc), p)
			world_by_kind[spec[3]].append(tr)
	return world_by_kind


func _spawn_tree_groves_batched() -> void:
	## Replaces 18-24 individual tree scenes per chunk with <=3 GPU MultiMeshInstance3D batches + 1 combined StaticBody3D!
	if _active_detail_root == null:
		return
	var trees_root := Node3D.new()
	trees_root.name = "BatchedTreeGroves"
	_active_detail_root.add_child(trees_root)

	var world_by_kind := grove_layout(chunk_coord)
	var by_kind := {"broadleaf": [] as Array[Transform3D], "pine": [] as Array[Transform3D], "cherry": [] as Array[Transform3D]}
	var colliders := MeshBatcher.StaticColliderBatch.new("TreeTrunkColliders")
	var origin := Vector3(chunk_coord.x,0,chunk_coord.y) * CHUNK_SIZE
	for kind in world_by_kind:
		for row: Transform3D in world_by_kind[kind]:
			var tr := row
			tr.origin -= origin
			by_kind[kind].append(tr)
			var scale_tree := tr.basis.y.length()
			var lift := 0.0 if chunk_coord == Vector2i.ZERO and row.origin.z < 0.0 else 0.12
			colliders.add_cylinder(tr.origin + Vector3.UP * (1.8*scale_tree+lift),0.42*scale_tree,3.8*scale_tree)
	_trail_trees(by_kind, world_by_kind, colliders)
	world_tree_transforms = world_by_kind
	if not managed_foliage_ring:
		var kind_to_glb: Dictionary = {
			"broadleaf": "res://assets/models/kit_tree_broadleaf.glb",
			"pine": "res://assets/models/kit_tree_pine.glb",
			"cherry": "res://assets/models/kit_tree_cherry.glb",
		}
		for kind in ["broadleaf", "pine", "cherry"]:
			var tfs: Array[Transform3D] = by_kind[kind]
			if tfs.is_empty():
				continue
			var ok: bool = MeshBatcher.spawn_glb_multimesh_batch(
				trees_root,
				"Trees_" + kind,
				str(kind_to_glb[kind]),
				tfs,
				GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
				168.0,
				18.0,
				1
			)
			if not ok:
				_spawn_fallback_tree_multimesh(trees_root, kind, tfs)

	colliders.attach_to(trees_root)


static func _get_fallback_tree_pack(kind: String) -> Dictionary:
	if _shared_fallback_tree_meshes.has(kind):
		return _shared_fallback_tree_meshes[kind] as Dictionary

	var bark_mat: Material = _get_solid_material(Color(0.42, 0.29, 0.19), 0.15, false, 1.0)
	var trunk_cm := CylinderMesh.new()
	trunk_cm.top_radius = 0.24
	trunk_cm.bottom_radius = 0.44
	trunk_cm.height = 3.8
	trunk_cm.radial_segments = 7
	var t_merger := MeshBatcher.StaticMeshMerger.new()
	t_merger.add_cylinder(Vector3(0.0, 1.9, 0.0), 0.24, 0.44, 3.8, bark_mat, 7)

	var c_merger := MeshBatcher.StaticMeshMerger.new()
	var canopy_mat: Material
	if kind == "pine":
		canopy_mat = _get_foliage_material(Color(0.24, 0.56, 0.34), Color(0.11, 0.30, 0.24))
		for tier in range(3):
			c_merger.add_cylinder(Vector3(0.0, 3.2 + float(tier) * 1.45, 0.0), 0.12, 2.4 - float(tier) * 0.55, 2.6 - float(tier) * 0.3, canopy_mat, 7)
	else:
		var light_c: Color = Color(0.98, 0.72, 0.82) if kind == "cherry" else Color(0.42, 0.78, 0.36)
		var dark_c: Color = Color(0.74, 0.44, 0.58) if kind == "cherry" else Color(0.18, 0.44, 0.26)
		canopy_mat = _get_foliage_material(light_c, dark_c)
		for pf in [[Vector3(0.0, 4.6, 0.0), 2.15], [Vector3(1.15, 4.0, 0.65), 1.45], [Vector3(-1.10, 4.1, -0.55), 1.50]]:
			c_merger.add_sphere(pf[0], float(pf[1]), float(pf[1]) * 1.7, canopy_mat, 8, 5)

	var tmp := Node3D.new()
	var t_mis: Array[MeshInstance3D] = t_merger.commit_to(tmp, "T", 0.0, 15.0, false)
	var c_mis: Array[MeshInstance3D] = c_merger.commit_to(tmp, "C", 0.0, 15.0, false)
	var pack: Dictionary = {
		"trunk_mesh": t_mis[0].mesh if not t_mis.is_empty() else null,
		"trunk_mat": bark_mat,
		"canopy_mesh": c_mis[0].mesh if not c_mis.is_empty() else null,
		"canopy_mat": canopy_mat,
	}
	tmp.free()
	_shared_fallback_tree_meshes[kind] = pack
	return pack


func _spawn_fallback_tree_multimesh(parent: Node3D, kind: String, tfs: Array[Transform3D]) -> void:
	var pack: Dictionary = _get_fallback_tree_pack(kind)
	if pack["trunk_mesh"] != null:
		MeshBatcher.spawn_mesh_multimesh_batch(parent, "FallbackTrunk_" + kind, pack["trunk_mesh"], pack["trunk_mat"], tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_ON, 168.0, 18.0, 1)
	if pack["canopy_mesh"] != null:
		MeshBatcher.spawn_mesh_multimesh_batch(parent, "FallbackCanopy_" + kind, pack["canopy_mesh"], pack["canopy_mat"], tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_ON, 168.0, 18.0, 1)


func _spawn_biome_rocks_batched() -> void:
	## Chiseled faceted cliff crags on hillsides + mossy boulders on meadows (1 single MultiMesh via WorldStreamer!).
	if _active_detail_root == null:
		return
	var rng := RandomNumberGenerator.new()
	rng.seed = int(chunk_coord.x * 41231 ^ chunk_coord.y * 83911 ^ 7717)
	var ox: float = float(chunk_coord.x) * CHUNK_SIZE
	var oz: float = float(chunk_coord.y) * CHUNK_SIZE

	var tfs: Array[Transform3D] = []
	var world_tfs: Array[Transform3D] = []
	for _i in range(44):
		if tfs.size() >= 22:
			break
		var lx: float = rng.randf_range(4.0, CHUNK_SIZE - 4.0)
		var lz: float = rng.randf_range(4.0, CHUNK_SIZE - 4.0)
		var wx: float = ox + lx
		var wz: float = oz + lz
		if WorldHeightfield.is_in_building_exclusion(wx, wz):
			continue
		# Leave the rain parasol and the drinking pool free of random boulders
		# when a verge changes the order of accepted rock candidates.
		if Vector2(wx - 197.0, wz - 22.0).length_squared() < 132.25:
			continue
		# Keep Silverleaf Stone Bridge, Sakura Moon-Gate & Waterfall terraced cliff clear of procedural rocks
		if Vector2(wx - 560.0, wz - 92.0).length_squared() < 400.0 or Vector2(wx - 545.5, wz - 85.0).length_squared() < 256.0:
			continue
		if Vector2(wx - 604.0, wz - 122.0).length_squared() < 784.0:
			continue
		if WorldHeightfield.sample_road_mask(wx, wz) > 0.08:
			continue
		var h: float = WorldHeightfield.sample_height(wx, wz)
		if h < 0.8 or h > 24.0:
			continue
		var n: Vector3 = WorldHeightfield.sample_normal(wx, wz)
		# Skip steep mountain ridges where coarse terrain triangles cut below peak height (prevents floating crags!)
		if n.y < 0.78:
			continue
		var is_cliff_crag: bool = (n.y < 0.91) or (h > 12.5)
		var sx: float = rng.randf_range(1.9, 3.5) if is_cliff_crag else rng.randf_range(0.85, 1.95)
		var sy: float = rng.randf_range(1.7, 3.6) if is_cliff_crag else rng.randf_range(0.55, 1.30)
		var sz: float = rng.randf_range(1.9, 3.4) if is_cliff_crag else rng.randf_range(0.85, 1.85)
		# Sample lowest terrain elevation across the rock's footprint so downhill sides never hover above slope
		var foot_r: float = maxf(sx, sz) * 0.95
		var h_min: float = minf(
			h,
			minf(
				minf(WorldHeightfield.sample_height(wx + foot_r, wz), WorldHeightfield.sample_height(wx - foot_r, wz)),
				minf(WorldHeightfield.sample_height(wx, wz + foot_r), WorldHeightfield.sample_height(wx, wz - foot_r))
			)
		)
		var b := Basis(Vector3.UP, rng.randf_range(0.0, TAU)).scaled_local(Vector3(sx, sy, sz))
		var y_embed: float = h_min - (sy * 0.45 if is_cliff_crag else sy * 0.25)
		tfs.append(Transform3D(b, Vector3(lx, y_embed, lz)))
		world_tfs.append(Transform3D(b, Vector3(wx, y_embed, wz)))

	world_rock_transforms = world_tfs
	if not managed_foliage_ring and not tfs.is_empty():
		MeshBatcher.spawn_mesh_multimesh_batch(
			_active_detail_root,
			"BiomeRocks",
			_get_rock_mesh(),
			_get_rock_material(),
			tfs,
			GeometryInstance3D.SHADOW_CASTING_SETTING_OFF,
			95.0,
			14.0,
			CLUTTER_VISUAL_LAYER
		)


# ==============================================================================
# Landmark Spawners Across All 4 Regions (100% Batched / Merged!)
# ==============================================================================

func _world_to_local(wx: float, wy: float, wz: float) -> Vector3:
	return Vector3(wx - float(chunk_coord.x) * CHUNK_SIZE, wy, wz - float(chunk_coord.y) * CHUNK_SIZE)


func _spawn_chunk_landmarks() -> void:
	if _active_detail_root == null:
		return
	var chunk_origin := Vector3(float(chunk_coord.x) * CHUNK_SIZE, 0.0, float(chunk_coord.y) * CHUNK_SIZE)
	match chunk_coord:
		# Region 1: sector-start
		Vector2i(-1, 0):
			_build_harbor_landmark()
		Vector2i(0, 0):
			_build_town_landmark()
		Vector2i(0, -1):
			_build_citadel_and_cavern_landmark()
		Vector2i(0, -2):
			_build_sky_ascent_rings_mid()
		# Region 4: sector-sky (Floating Archipelago + Sky Citadel!)
		Vector2i(0, -3):
			_build_sky_city_landmark()
		# Region 2: sector-arch (Mirror Lake + Arch Citadel + Waterfall Grotto!)
		Vector2i(3, -1):
			_build_mirror_lake_landmark()
		Vector2i(4, -1):
			_build_arch_citadel_landmark()
		Vector2i(4, 0):
			_build_waterfall_grotto_landmark()
		# Region 3: sector-deep (Deep Citadel + Tide Ruins!)
		Vector2i(-4, -4):
			_build_deep_citadel_landmark()
		Vector2i(-4, -5):
			_build_tide_ruins_landmark()
	# Phase 5C: world/render 补全构件（营地聚落 / 盖伦船 / 溶洞码头 / 黎明桥 /
	# 传送封印 / 风城云堤 / 阳光悬崖 / 远征景观 / 旅舍室内）。只追加，不重构。
	WorldLandmarksPhase5B.build_phase5c_world_props(_active_detail_root, chunk_coord, chunk_origin)
	# Phase 5B: Living Wild Pet Habitats (`habitats.json`: seed-hollow, shale-creek, wind-perch, amber-meadow, lantern-grove, astral-cliff)
	var pre_hab_count: int = _active_detail_root.get_child_count()
	HabitatEcology.spawn_habitats_for_chunk(_active_detail_root, chunk_coord, chunk_origin)
	for hi in range(pre_hab_count, _active_detail_root.get_child_count()):
		_apply_actor_mobile_lod(_active_detail_root.get_child(hi), 46.0, false, 30.0)


func _apply_actor_mobile_lod(root_node: Node, max_vis_end: float, allow_shadow: bool, label_vis_end: float = 34.0) -> void:
	## Applies deferred mobile-budget visibility & shadow caps to chunk-spawned actors/stations/habitats
	## so out-of-range NPCs, roaming mobs, stations & habitats never blow Forward Mobile CSM Draw Calls!
	if root_node == null:
		return
	call_deferred("_apply_actor_mobile_lod_now", root_node, max_vis_end, allow_shadow, label_vis_end)


func _apply_actor_mobile_lod_now(root_node: Node, max_vis_end: float, allow_shadow: bool, label_vis_end: float) -> void:
	if not is_instance_valid(root_node):
		return
	var stack: Array[Node] = [root_node]
	while not stack.is_empty():
		var cur: Node = stack.pop_back()
		if cur is Label3D:
			var lbl := cur as Label3D
			if label_vis_end > 0.0 and (lbl.visibility_range_end <= 0.0 or lbl.visibility_range_end > label_vis_end):
				lbl.visibility_range_end = label_vis_end
				lbl.visibility_range_end_margin = 6.0
		elif cur is GeometryInstance3D:
			var gi := cur as GeometryInstance3D
			if not allow_shadow:
				gi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			# Refine over-bright cyan PrismMesh floating beacons on NPCs into delicate faceted jewel stars
			if root_node is WorldNpc and gi is MeshInstance3D:
				var nmi := gi as MeshInstance3D
				var nm_mat: Material = nmi.material_override if nmi.material_override != null else nmi.get_active_material(0)
				if nmi.mesh is PrismMesh:
					nmi.scale = Vector3(0.26, 0.32, 0.26)
					var gem_mat := StandardMaterial3D.new()
					gem_mat.albedo_color = Color.html("#2ca8b8")
					gem_mat.emission_enabled = true
					gem_mat.emission = Color.html("#4cd2e0")
					gem_mat.emission_energy_multiplier = 0.28
					gem_mat.roughness = 0.26
					nmi.material_override = gem_mat
				elif nm_mat is StandardMaterial3D and (nm_mat as StandardMaterial3D).emission_enabled and (nm_mat as StandardMaterial3D).emission_energy_multiplier > 1.1:
					var toned := (nm_mat as StandardMaterial3D).duplicate() as StandardMaterial3D
					toned.albedo_color = toned.albedo_color.darkened(0.28)
					toned.emission_energy_multiplier = 0.45
					toned.roughness = 0.28
					nmi.material_override = toned
			# Do not shrink FloraMultiMeshInstance3D (auto-compensates AABB half-diag)
			var is_flora_mm: bool = (cur is MultiMeshInstance3D) and (String(cur.name).contains("MeadowGrass") or String(cur.name).contains("Wildflowers"))
			if max_vis_end > 0.0 and not is_flora_mm:
				if gi.visibility_range_end <= 0.0 or gi.visibility_range_end > max_vis_end:
					gi.visibility_range_end = max_vis_end
					gi.visibility_range_end_margin = 8.0
		for ch in cur.get_children():
			stack.append(ch)


func _apply_castle_interior_cull(castle_node: Node) -> void:
	if castle_node == null:
		return
	call_deferred("_apply_castle_interior_cull_now", castle_node)


func _apply_castle_interior_cull_now(castle_node: Node) -> void:
	if not is_instance_valid(castle_node):
		return
	var stack: Array[Node] = [castle_node]
	while not stack.is_empty():
		var cur: Node = stack.pop_back()
		if cur is Label3D:
			var lbl := cur as Label3D
			lbl.visibility_range_end = 42.0
			lbl.visibility_range_end_margin = 6.0
		elif cur is GeometryInstance3D:
			var gi := cur as GeometryInstance3D
			var nm: String = String(gi.name).to_lower()
			# Cull hidden interior castle props (astrolabe, banners, carpets, sconces, interior trim) beyond 52m;
			# exterior stone walls & slate roofs (cast_shadow = ON / ShaderMaterial) remain 100% visible!
			var is_interior_std_batch: bool = nm.begins_with("castlebatch") and (gi.material_override is StandardMaterial3D)
			if gi.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_OFF and (not nm.begins_with("castlebatch") or is_interior_std_batch):
				if gi.visibility_range_end <= 0.0 or gi.visibility_range_end > 52.0:
					gi.visibility_range_end = 52.0
					gi.visibility_range_end_margin = 8.0
		for ch in cur.get_children():
			stack.append(ch)


func _spawn_lamps_batched(parent: Node3D, batch_name: String, positions: Array[Vector3], add_warm_lights: bool = true) -> void:
	if positions.is_empty():
		return
	var tfs: Array[Transform3D] = []
	var poles := MeshBatcher.StaticColliderBatch.new(batch_name + "Posts")
	for p in positions:
		tfs.append(Transform3D(Basis.IDENTITY, p))
		poles.add_cylinder(p + Vector3.UP * 1.68,0.16,3.36)
		poles.add_cylinder(p + Vector3.UP * 0.21,0.29,0.42)
	poles.attach_to(parent)
	var ok: bool = MeshBatcher.spawn_glb_multimesh_batch(
		parent,
		batch_name,
		"res://assets/models/kit_harbor_lamp.glb",
		tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF,
		110.0,
		12.0,
		1
	)
	if not ok:
		var iron_mat: Material = _get_solid_material(Color(0.24, 0.27, 0.32), 0.0, false, 1.0)
		var glow_mat: StandardMaterial3D = _make_glow_mat(Color(1.0, 0.84, 0.46), 3.2)
		var m := MeshBatcher.StaticMeshMerger.new()
		for p in positions:
			m.add_cylinder(p + Vector3(0.0, 1.8, 0.0), 0.08, 0.13, 3.6, iron_mat, 7, Vector3.ZERO, false)
			m.add_sphere(p + Vector3(0.0, 3.65, 0.0), 0.26, 0.48, glow_mat, 8, 5, false)
		m.commit_to(parent, batch_name, 110.0)

	# Mobile-cheap warm golden OmniLight3Ds (step by 2 when >2 lamps to halve clustered light cost!)
	if add_warm_lights:
		var light_step: int = 2 if positions.size() > 2 else 1
		for li in range(0, positions.size(), light_step):
			var p: Vector3 = positions[li]
			var l := OmniLight3D.new()
			l.position = p + Vector3(0.0, 3.25, 0.0)
			l.light_color = Color(1.0, 0.75, 0.36)
			l.light_energy = 3.2
			l.omni_range = 17.5
			l.omni_attenuation = 1.05
			l.shadow_enabled = false
			parent.add_child(l)


func _spawn_cottages_batched(parent: Node3D, batch_name: String, specs: Array[Array]) -> void:
	## specs: Array of [local_pos: Vector3, yaw_deg: float, interior_id: String, interior_title: String]
	if specs.is_empty():
		return
	var tfs: Array[Transform3D] = []
	var colliders := MeshBatcher.StaticColliderBatch.new(batch_name + "_Colliders")
	for sp in specs:
		var pos: Vector3 = sp[0]
		var yaw_deg: float = float(sp[1])
		var basis := Basis(Vector3.UP, deg_to_rad(yaw_deg))
		# The imported porch is on local -Z. The authored doorway and
		# collision frame use +Z, facing out into the square.
		tfs.append(Transform3D(basis.rotated(Vector3.UP, PI), pos))
		colliders.add_box(pos + Vector3(0.0, 3.1, 0.0), Vector3(7.6, 6.2, 6.4), Vector3(0.0, yaw_deg, 0.0))

		# Attach clickable exterior doorway trigger on the cottage front doorstep (+Z in local cottage frame)
		if sp.size() >= 4 and str(sp[2]) != "":
			var door := InteriorDoorInteractable.new()
			door.name = "Door_" + str(sp[2])
			door.interior_id = str(sp[2])
			door.door_title = str(sp[3])
			door.position = pos + basis * Vector3(0.0, 0.15, 3.95)
			parent.add_child(door)

	var ok: bool = MeshBatcher.spawn_glb_multimesh_batch(
		parent,
		batch_name,
		"res://assets/models/kit_town_house.glb",
		tfs,
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF,
		180.0,
		20.0,
		1
	)
	if ok:
		_cottage_facades(parent,batch_name,specs)
	else:
		var wall_mat: Material = _get_solid_material(Color(0.95, 0.91, 0.82), 0.05, false, 1.0)
		var roof_mat: Material = _get_solid_material(Color(0.76, 0.34, 0.26), 0.04, false, 1.0)
		var timber_mat: Material = _get_solid_material(Color(0.42, 0.28, 0.18), 0.0, false, 1.0)
		var win_mat: StandardMaterial3D = _make_glow_mat(Color(1.0, 0.84, 0.46), 1.8)
		var m := MeshBatcher.StaticMeshMerger.new()
		for sp in specs:
			var pos: Vector3 = sp[0]
			var ydeg: float = float(sp[1])
			var b := Basis(Vector3.UP, deg_to_rad(ydeg))
			m.add_box(pos + b * Vector3(0.0, 2.3, 0.0), Vector3(7.4, 4.6, 6.2), wall_mat, Vector3(0.0, ydeg, 0.0), true)
			m.add_box(pos + b * Vector3(0.0, 5.65, -1.7), Vector3(8.4, 0.42, 4.6), roof_mat, Vector3(-34.0, ydeg, 0.0), true)
			m.add_box(pos + b * Vector3(0.0, 5.65, 1.7), Vector3(8.4, 0.42, 4.6), roof_mat, Vector3(34.0, ydeg, 0.0), true)
			m.add_box(pos + b * Vector3(0.0, 1.25, 3.15), Vector3(1.5, 2.4, 0.16), timber_mat, Vector3(0.0, ydeg, 0.0), false)
			m.add_box(pos + b * Vector3(-2.1, 2.4, 3.15), Vector3(1.1, 1.1, 0.14), win_mat, Vector3(0.0, ydeg, 0.0), false)
			m.add_box(pos + b * Vector3(2.1, 2.4, 3.15), Vector3(1.1, 1.1, 0.14), win_mat, Vector3(0.0, ydeg, 0.0), false)
		m.commit_to(parent, batch_name)

	colliders.attach_to(parent)


func _cottage_facades(parent: Node3D, batch_name: String, specs: Array[Array]) -> void:
	# Roof, eaves, masonry and porch cast a compact silhouette. Keep small
	# window fittings out of every shadow cascade, even for the distant inns.
	var shade := MeshBatcher.StaticMeshMerger.new()
	var detail := MeshBatcher.StaticMeshMerger.new()
	var palette: Array[StandardMaterial3D] = []
	for hex in ["513136","9b5335","ffc364","255569","317c84","295545","739f37","f67570","fff9bf","4b527d","a14438"]:
		var paint := StandardMaterial3D.new()
		paint.albedo_color = Color(hex)
		palette.append(paint)
	for i in specs.size():
		var p: Vector3 = specs[i][0]
		var turn := Vector3(0,specs[i][1],0)
		var frame := Basis(Vector3.UP, deg_to_rad(turn.y))
		shade.add_box(p+Vector3.UP*1.99,Vector3(7.19,3.96,5.99),palette[0],turn)
		shade.add_prism(p+Vector3.UP*5.32,Vector3(8.67,3.62,7.38),palette[0],turn)
		shade.add_box(p+frame*Vector3(0,3.29,3.84),Vector3(3.63,.22,2.17),palette[0],turn)
		shade.add_box(p+frame*Vector3(-2.23,5.60,.78),Vector3(.81,2.77,.78),palette[0],turn)
		# Repeat the shutters and planted sills at the regional cottages as well.
		var scheme := int({"MirrorLodge":3,"SkyStudyLodge":9,"DuskWatchtower":10,"SilverleafWorkshop":5,"WaterfallApothecary":4}.get(batch_name,[4,10,9,3][i%4]))
		var accent := palette[scheme]
		# Lintel, sill and two brackets under the gable. Same merged batch as the window boxes.
		for side in [-1.,1.]:
			var bracket := p + frame*Vector3(side*.46,4.235,3.16)
			detail.add_box(bracket,Vector3(.119,.28,.26),palette[0],turn,false)
			detail.add_box(p+frame*Vector3(side*.692,4.997,3.09),Vector3(.108,1.24,.137),accent,turn,false)
		detail.add_box(p+frame*Vector3(0,4.41,3.16),Vector3(1.76,.119,.42),palette[1],turn,false)
		detail.add_box(p+frame*Vector3(0,5.65,3.15),Vector3(1.66,.119,.36),palette[0],turn,false)
		detail.add_box(p+frame*Vector3(0,5.76,3.13),Vector3(1.91,.126,.48),accent,turn+Vector3(13,0,0),false)
		detail.add_box(p+frame*Vector3(0,5.983,3.09),Vector3(.279,.279,.14),palette[2],turn+Vector3(0,0,45),false)
		# Slatted shutters, brass hinges, trailing leaves and blooms.
		for side in [-1.,1.]:
			var win := p + frame * Vector3(side*2.25,2.05,3.07)
			for wing in [-1.,1.]:
				var panel := win + frame*Vector3(wing*.77,0,-.061)
				detail.add_box(panel,Vector3(.31,1.31,.088),accent,turn,false)
				for h in [-.52,.52]:
					detail.add_box(panel+frame*Vector3(0,h,.048),Vector3(.31,.066,.03),palette[0],turn,false)
				for h in [-.31,-.147,.016,.18,.345]:
					detail.add_box(panel+frame*Vector3(0,h,.057),Vector3(.258,.059,.03),palette[3],turn+Vector3(16,0,0),false)
			detail.add_box(win+frame*Vector3(0,.716,0),Vector3(1.55,.105,.4),palette[0],turn,false)
			detail.add_box(win+frame*Vector3(0,.815,.018),Vector3(1.68,.113,.48),accent,turn+Vector3(12,0,0),false)
			detail.add_box(win+frame*Vector3(0,-.734,.172),Vector3(1.38,.047,.088),palette[2],turn,false)
			for j in 9:
				var x := -.595+.146*j
				var yy := -.552+.075*sin(j*2.42+i)
				var tuft := win + frame*Vector3(x,yy,.14+.036*cos(j))
				detail.add_sphere(tuft,.101,.225,palette[5+j%2],5,2,false)
				if j%3 != 1:
					detail.add_sphere(tuft+frame*Vector3(.03,.092,.065),.073,.123,palette[7+(j+i)%2],5,2,false)
				else:
					detail.add_box(tuft+frame*Vector3(0,-.155,.084),Vector3(.089,.29,.062),palette[6],turn+Vector3(0,0,side*18.),false)
			# Fan-shaped braces and pendants under the gable.
			for j in 3:
				var hanger := p+frame*Vector3(side*(.81+j*.36),5.03-j*.27,3.01)
				detail.add_box(hanger,Vector3(.073,1.66-j*.37,.099),palette[1],turn,false)
				detail.add_box(hanger+Vector3.DOWN*(.67-j*.17),Vector3(.19,.19,.12),palette[2],turn+Vector3(0,0,45),false)
		var sign_pos := p + frame*Vector3(0,3.525,4.996)
		detail.add_box(sign_pos,Vector3(1.31,.42,.094),palette[0],turn,false)
		detail.add_box(sign_pos+frame*Vector3(0,0,.054),Vector3(1.218,.337,.039),accent,turn,false)
		for j in [-1.,0.,1.]:
			var r := .106 if j != 0.0 else .197
			detail.add_box(sign_pos+frame*Vector3(j*.33,0,.082),Vector3(r,r,.028),palette[2],turn+Vector3(0,0,45),false)
	for mi in shade.commit_to(parent,batch_name+"RoofShadow",182.,20.):
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
	detail.commit_to(parent,batch_name+"Garden",76.,9.)


func _build_sanctuary_archway(parent: Node3D, local_pos: Vector3, sanc_id: String, title: String, subtitle: String, glow_col: Color, yaw_deg: float = 0.0) -> void:
	var portal := SanctuaryPortalInteractable.new()
	portal.name = "SanctuaryArch_" + sanc_id
	portal.sanctuary_id = sanc_id
	portal.portal_title = title
	portal.portal_subtitle = subtitle
	portal.accent_hex = glow_col.to_html(false)
	portal.position = local_pos
	portal.rotation_degrees = Vector3(0.0, yaw_deg, 0.0)
	parent.add_child(portal)

	# Phase 5A #15 Ticket #9: Sculpted dressed stone pointed archway merged into 1 single MeshInstance3D (-1 main + -2..3 shadow DCs!)
	var arch_tint: Color = Color.html("#a46b54") if sanc_id == "tide-echo-ruins" else Color.html("#8c908b")
	var stone_mat: Material = _get_cut_stone_material(arch_tint, "wall", -9999.0)
	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("PortalColliders")
	for sx in [-1.0, 1.0]:
		m.add_box(Vector3(sx * 2.45, 0.35, 0.0), Vector3(1.65, 0.70, 1.85), stone_mat)
		m.add_box(Vector3(sx * 2.45, 2.30, 0.0), Vector3(1.25, 3.25, 1.45), stone_mat)
		m.add_box(Vector3(sx * 2.45, 4.05, 0.0), Vector3(1.55, 0.36, 1.72), stone_mat)
		c.add_box(Vector3(sx * 2.45, 2.30, 0.0), Vector3(1.45, 4.6, 1.70))
	m.add_box(Vector3(0.0, 5.95, 0.0), Vector3(2.2, 0.55, 1.65), stone_mat)
	c.add_box(Vector3(0.0, 5.60, 0.0), Vector3(6.4, 1.2, 1.8))
	var pointed_arch_mesh: ArrayMesh = CutStoneGeometry.build_arch_mesh(2.35, 0.68, 1.38, "pointed", 13)
	if pointed_arch_mesh != null and pointed_arch_mesh.get_surface_count() > 0:
		m.add_arrays(pointed_arch_mesh.surface_get_arrays(0), Transform3D(Basis.IDENTITY, Vector3(0.0, 3.85, 0.0)), stone_mat, true)
	m.commit_to(portal, "SanctuaryArchPiers", 90.0, 12.0)
	c.attach_to(portal)

	# Delicate low-energy recessed translucent portal veil (culled cleanly beyond 68m!)
	var veil_mi := MeshInstance3D.new()
	veil_mi.name = "SanctuaryPortalVeil"
	var veil_cyl := CylinderMesh.new()
	veil_cyl.top_radius = 1.75
	veil_cyl.bottom_radius = 1.85
	veil_cyl.height = 0.10
	veil_cyl.radial_segments = 16
	veil_mi.mesh = veil_cyl
	veil_mi.material_override = _make_glow_mat(glow_col, 0.52, 0.24)
	veil_mi.position = Vector3(0.0, 2.65, 0.0)
	veil_mi.rotation_degrees = Vector3(90.0, 0.0, 0.0)
	veil_mi.scale = Vector3(1.0, 1.0, 1.28)
	veil_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	veil_mi.visibility_range_end = 68.0
	portal.add_child(veil_mi)

	var lbl := Label3D.new()
	lbl.text = "%s\n[按 F 进入秘境]" % title
	lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	lbl.font_size = 40
	lbl.pixel_size = 0.0085
	lbl.outline_size = 8
	lbl.modulate = Color(0.92, 1.0, 0.99)
	lbl.outline_modulate = Color(0.06, 0.16, 0.22, 0.95)
	lbl.position = Vector3(0.0, 6.7, 0.0)
	lbl.visibility_range_end = 52.0
	portal.add_child(lbl)


# --- Region 1 Landmarks ---

func _build_harbor_landmark() -> void:
	# Chunk (-1, 0): Bellwind Harbor pier walkways, pilings, lighthouse cottage (interior #1), lamps, sailboats, and K01 Water!
	var harbor_root := Node3D.new()
	harbor_root.name = "BellwindHarbor"
	_active_detail_root.add_child(harbor_root)

	var wood_deck: Material = _get_joinery_material(Color.html("#936841"), "timber")
	var wood_dark: Material = _get_joinery_material(Color.html("#523622"), "timber")
	var stone_light: Material = _get_cut_stone_material(Color(0.90, 0.88, 0.82), "wall", 0.0)
	var roof_blue: Material = _get_joinery_material(Color.html("#2b5688"), "tile")

	# 1. K01 Harbor Water Plane at y = 0.0 (visual layer 2 -> preserved 100%, Phase 5A high-smooth 48x48 normals!)
	var k01_water := MeshInstance3D.new()
	k01_water.name = "K01HarborWater"
	var water_plane := PlaneMesh.new()
	water_plane.size = Vector2(148.0, 148.0)
	water_plane.subdivide_width = 48
	water_plane.subdivide_depth = 48
	k01_water.mesh = water_plane
	_harbor_water_mat = _get_harbor_water_material(false)
	k01_water.material_override = _harbor_water_mat
	k01_water.position = _world_to_local(-84.0, 0.0, 48.0)
	k01_water.layers = 2
	k01_water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	harbor_root.add_child(k01_water)
	# Seabed apron hull so the player can never fall through the K01 water plane.
	# Pure static builder — emits boxes into one StaticBody3D in harbor_root local
	# space, so it costs zero draw calls and is torn down with the chunk.
	HarborWaterSystem.build_static_hull(
		harbor_root, 0.0, Vector3(-84.0, 0.0, 48.0), Vector2(148.0, 148.0))
	if reflection_rig != null:
		reflection_rig.bind_water_material(_harbor_water_mat)

	# 2. Handcrafted Heavy Oak Timber Pier Walkways (1:1 `harborTimber.ts` planked deck, wheel curbs, submerged pilings & X-braces!)
	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("HarborColliders")
	var rope_mat: Material = _get_joinery_material(Color.html("#c4a36e"), "rope")

	# Individual transverse oak deck boards unified into 1 wood_deck bucket (-1 mesh + -2..3 shadow DCs!)
	c.add_box(_world_to_local(-68.0, 1.45, 38.0), Vector3(28.0, 0.34, 5.2))
	# The cross-pier owns the landing up to x=-77.21. Butt the run into it
	# without overlapping coplanar decks. The original collision hull stays.
	for px_i in range(9, 56):
		var px: float = -77.105 if px_i == 9 else -81.75 + float(px_i) * 0.50
		var y_var: float = sin(float(px_i) * 1.9) * 0.010
		m.add_box(_world_to_local(px, 1.50 + y_var, 38.0), Vector3(0.17 if px_i == 9 else 0.455, 0.20, 5.18), wood_deck, Vector3.ZERO, true)
	# Heavy longitudinal oak stringers + raised HARBOR_CURB wheel-guard beams + under-deck crossbeams
	for sz in [35.38, 40.62]:
		m.add_box(_world_to_local(-68.0, 1.36, sz), Vector3(28.4, 0.42, 0.34), wood_dark, Vector3.ZERO, true)
		m.add_box(_world_to_local(-68.0, 1.72, sz), Vector3(27.8, 0.24, 0.28), wood_deck, Vector3.ZERO, true)
	for bx in [-56.0, -61.4, -66.8, -72.2, -77.6]:
		m.add_box(_world_to_local(bx, 1.06, 38.0), Vector3(0.44, 0.40, 6.1), wood_dark, Vector3.ZERO, true)
		# Diagonal under-pier timber X-braces descending into the water (visible through K01 transparent depth!)
		m.add_box(_world_to_local(bx, -0.35, 38.0), Vector3(0.20, 0.22, 5.4), wood_dark, Vector3(32.0, 0.0, 0.0), true)
		m.add_box(_world_to_local(bx, -0.35, 38.0), Vector3(0.20, 0.22, 5.4), wood_dark, Vector3(-32.0, 0.0, 0.0), true)

	# Cross T-dock planked deck + heavy timber side stringers + crossbeams
	c.add_box(_world_to_local(-80.0, 1.45, 38.0), Vector3(5.6, 0.34, 22.0))
	for pz_i in range(44):
		var pz: float = 27.25 + float(pz_i) * 0.50
		m.add_box(_world_to_local(-80.0, 1.50, pz), Vector3(5.58, 0.20, 0.455), wood_deck, Vector3.ZERO, true)
	for sx in [-82.82, -77.18]:
		m.add_box(_world_to_local(sx, 1.36, 38.0), Vector3(0.34, 0.42, 22.4), wood_dark, Vector3.ZERO, true)
		m.add_box(_world_to_local(sx, 1.72, 38.0), Vector3(0.28, 0.24, 21.8), wood_deck, Vector3.ZERO, true)
	for bz in [28.0, 33.0, 38.0, 43.0, 48.0]:
		m.add_box(_world_to_local(-80.0, 1.06, bz), Vector3(6.4, 0.40, 0.44), wood_dark, Vector3.ZERO, true)

	# Smooth shore ramp
	m.add_box(_world_to_local(-52.2, 1.12, 38.0), Vector3(4.6, 0.30, 5.0), wood_deck, Vector3(0.0, 0.0, -10.5))
	c.add_box(_world_to_local(-52.2, 1.12, 38.0), Vector3(4.6, 0.30, 5.0), Vector3(0.0, 0.0, -10.5))

	# Chunky Timber Support Pilings reaching deep underwater (-3.8m) so K01 water reveals submerged wood + rope bollards above deck!
	var piling_coords: Array[Vector2] = [
		Vector2(-56.0, 35.45), Vector2(-56.0, 40.55),
		Vector2(-61.4, 35.45), Vector2(-61.4, 40.55),
		Vector2(-66.8, 35.45), Vector2(-66.8, 40.55),
		Vector2(-72.2, 35.45), Vector2(-72.2, 40.55),
		Vector2(-77.6, 35.45), Vector2(-77.6, 40.55),
		Vector2(-82.6, 28.0), Vector2(-77.4, 28.0),
		Vector2(-82.6, 33.0), Vector2(-82.6, 43.0),
		Vector2(-82.6, 48.0), Vector2(-77.4, 48.0),
	]
	for pc in piling_coords:
		# Center y = -0.60, height = 6.4 -> extends from y = -3.80 underwater up to y = +2.60 bollard cap!
		m.add_cylinder(_world_to_local(pc.x, -0.60, pc.y), 0.31, 0.37, 6.4, wood_dark, 10, Vector3.ZERO, true)
		m.add_cylinder(_world_to_local(pc.x, 2.38, pc.y), 0.345, 0.345, 0.24, rope_mat, 10, Vector3.ZERO, false)

	# Harbor cargo crates (unified into wood_dark bucket -> 0 extra meshes!)
	for cr in [Vector3(-58.0, 2.02, 36.2), Vector3(-59.1, 2.02, 36.3), Vector3(-79.2, 2.02, 31.0), Vector3(-79.4, 2.02, 44.5)]:
		m.add_box(_world_to_local(cr.x, cr.y, cr.z), Vector3(0.85, 0.85, 0.85), wood_dark, Vector3(0.0, 18.0, 0.0), true)

	# Commit Harbor Pier separately from North Headland Lighthouse so AABB centering culls pier cleanly from Town!
	m.commit_to(harbor_root, "HarborPierStatic", 175.0, 16.0)

	# Scenic Harbor Bell Lighthouse Tower positioned cleanly on north headland (-44, 14) (shadow OFF -> saves 6-9 CSM DCs!)
	var lh_m := MeshBatcher.StaticMeshMerger.new()
	var lh_y: float = WorldHeightfield.sample_height(-44.0, 14.0)
	var lh_p: Vector3 = _world_to_local(-44.0, lh_y, 14.0)
	var warm_amber_glass: StandardMaterial3D = _make_glow_mat(Color(1.0, 0.76, 0.32), 2.4)
	lh_m.add_cylinder(lh_p + Vector3(0.0, 0.8, 0.0), 2.75, 3.0, 1.6, wood_dark, 10, Vector3.ZERO, false)
	lh_m.add_cylinder(lh_p + Vector3(0.0, 6.0, 0.0), 1.95, 2.55, 12.0, stone_light, 10, Vector3.ZERO, false)
	c.add_cylinder(lh_p + Vector3(0.0, 6.0, 0.0), 2.6, 12.0)
	lh_m.add_cylinder(lh_p + Vector3(0.0, 12.35, 0.0), 2.50, 2.20, 0.75, wood_dark, 10, Vector3.ZERO, false)
	lh_m.add_cylinder(lh_p + Vector3(0.0, 12.90, 0.0), 2.38, 2.38, 0.42, stone_light, 10, Vector3.ZERO, false)
	lh_m.add_cylinder(lh_p + Vector3(0.0, 13.75, 0.0), 1.38, 1.42, 1.95, warm_amber_glass, 10, Vector3.ZERO, false)
	for col_i in range(6):
		var c_ang: float = float(col_i) * TAU / 6.0
		var c_off := Vector3(cos(c_ang) * 1.72, 13.75, sin(c_ang) * 1.72)
		lh_m.add_cylinder(lh_p + c_off, 0.14, 0.16, 2.15, wood_dark, 6, Vector3.ZERO, false)
	lh_m.add_cylinder(lh_p + Vector3(0.0, 14.68, 0.0), 2.32, 2.15, 0.36, wood_dark, 10, Vector3.ZERO, false)
	lh_m.add_cylinder(lh_p + Vector3(0.0, 16.15, 0.0), 0.12, 2.55, 2.90, roof_blue, 10, Vector3.ZERO, false)
	lh_m.add_cylinder(lh_p + Vector3(0.0, 17.95, 0.0), 0.04, 0.14, 0.95, warm_amber_glass, 6, Vector3.ZERO, false)

	lh_m.commit_to(harbor_root, "HarborHeadlandTowerStatic", 110.0, 14.0)
	c.attach_to(harbor_root)

	# Heroic Painterly Brush-Dab Shoreline Trees (`PainterlyCrowns.gd` 1:1 port of `crowns.ts` & `cherry.ts`):
	# Includes the iconic Golden Autumn Broadleaf on the right harbor bank reflecting vividly in K01 water (`quay-water-1080p.png`)!
	var shore_autumn: Array[Transform3D] = []
	var shore_broad: Array[Transform3D] = []
	var shore_cherry: Array[Transform3D] = []
	for st_spec in [
		[Vector2(-48.5, 29.0), 1.52, "autumn"],
		[Vector2(-51.5, 21.5), 1.38, "autumn"],
		[Vector2(-43.0, 35.0), 1.42, "broadleaf"],
		[Vector2(-51.5, 50.5), 1.40, "broadleaf"],
		[Vector2(-57.5, 17.5), 1.28, "cherry"],
		[Vector2(-41.0, 44.0), 1.28, "cherry"],
	]:
		var sp2: Vector2 = st_spec[0]
		var sc: float = float(st_spec[1])
		var sy: float = WorldHeightfield.sample_height(sp2.x, sp2.y)
		var stf := Transform3D(Basis(Vector3.UP, sp2.x * 0.4).scaled_local(Vector3(sc, sc, sc)), _world_to_local(sp2.x, sy - 0.12, sp2.y))
		match str(st_spec[2]):
			"autumn":
				shore_autumn.append(stf)
			"cherry":
				shore_cherry.append(stf)
			_:
				shore_broad.append(stf)
	PainterlyCrowns.spawn_tree_multimesh(harbor_root, "HarborShoreAutumn", "autumn", shore_autumn, false, GeometryInstance3D.SHADOW_CASTING_SETTING_ON, 185.0, 16.0, 1)
	PainterlyCrowns.spawn_tree_multimesh(harbor_root, "HarborShoreBroadleafs", "broadleaf", shore_broad, false, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 185.0, 16.0, 1)
	PainterlyCrowns.spawn_tree_multimesh(harbor_root, "HarborShoreCherries", "cherry", shore_cherry, false, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 185.0, 16.0, 1)

	# Enterable Harbor Lighthouse Cottage (Interior #1) seated solidly on flattened (-46, 48) terrace (ZERO floating!)
	var hc_y: float = WorldHeightfield.sample_height(-46.0, 48.0)
	_spawn_cottages_batched(harbor_root, "HarborCottage", [
		[_world_to_local(-46.0, hc_y - 0.10, 48.0), -130.0, "harbor-lighthouse", "铃风港灯塔小屋"],
	])

	# 3. Unified Harbor & Lighthouse Jetty Lantern Posts (all 9 lamps in 1 MultiMesh, -1..2 DCs!)
	_spawn_lamps_batched(harbor_root, "HarborLamps", [
		_world_to_local(-54.5, 1.60, 35.6),
		_world_to_local(-61.5, 1.60, 40.4),
		_world_to_local(-68.5, 1.60, 35.6),
		_world_to_local(-75.5, 1.60, 40.4),
		_world_to_local(-78.5, 1.60, 28.6),
		_world_to_local(-78.5, 1.60, 47.4),
		_world_to_local(-85.0, 1.66, 51.9),
		_world_to_local(-86.9, 1.93, 51.3),
		_world_to_local(-97.7, 1.93, 48.9),
	])

	# Subtle warm twilight bounce light grazing the oak pier timber planks so grain & side stringers read warmly!
	var pier_fill := OmniLight3D.new()
	pier_fill.position = _world_to_local(-69.0, 2.6, 43.2)
	pier_fill.light_color = Color(1.0, 0.80, 0.56)
	pier_fill.light_energy = 1.9
	pier_fill.omni_range = 24.0
	pier_fill.omni_attenuation = 0.85
	pier_fill.shadow_enabled = false
	harbor_root.add_child(pier_fill)

	# 4. Hero Twin-Masted Stylized Sailboats (each merged to 1 MeshInstance3D, preserving K01 reflection & bobbing!)
	var boat_specs: Array[Array] = [
		[Vector3(-64.5, 0.08, 30.0), 32.0, 0.0],
		[Vector3(-88.0, 0.08, 36.0), -18.0, 1.8],
		[Vector3(-84.5, 0.08, 63.0), 115.0, 3.5],
	]
	for spec in boat_specs:
		var wp: Vector3 = spec[0]
		var boat_root := Node3D.new()
		boat_root.position = _world_to_local(wp.x, wp.y, wp.z)
		boat_root.rotation_degrees = Vector3(0.0, float(spec[1]), 0.0)
		harbor_root.add_child(boat_root)

		var glb_mi: MeshInstance3D = MeshBatcher.instantiate_glb_merged(
			"res://assets/models/kit_sailboat.glb",
			"SailboatMerged",
			GeometryInstance3D.SHADOW_CASTING_SETTING_OFF,
			160.0,
			16.0,
			1
		)
		if glb_mi != null:
			boat_root.add_child(glb_mi)
		else:
			var bm := MeshBatcher.StaticMeshMerger.new()
			bm.add_box(Vector3(0.0, 0.32, 0.0), Vector3(2.2, 0.85, 5.4), _get_solid_material(Color(0.58, 0.36, 0.22), 0.0, false, 1.0), Vector3.ZERO, false)
			bm.add_cylinder(Vector3(0.0, 3.0, 0.2), 0.07, 0.10, 5.4, wood_dark, 7, Vector3.ZERO, false)
			bm.add_box(Vector3(0.0, 3.3, -0.55), Vector3(0.12, 3.8, 2.8), _get_solid_material(Color(0.97, 0.94, 0.86), 0.0, false, 1.0), Vector3(0.0, 10.0, 0.0), false)
			bm.commit_to(boat_root, "Boat")
		_bobbing_boats.append({"node": boat_root, "base_y": wp.y, "phase": float(spec[2])})

	# 5. Unified Coastal Sea Swifts (Harbor + Lighthouse orbits merged into 1 single MultiMesh, -1 DC!)
	var harbor_swifts: Node3D = PainterlyButterfliesRestorer.create_sea_swift_multi_orbit([
		[_world_to_local(-62.0, 13.5, 22.0), 15.0, 0.34, 6, 1.15],
		[_world_to_local(-50.0, 16.5, 34.0), 18.0, -0.28, 5, 1.05],
		[_world_to_local(-92.5, 15.8, 52.5), 18.0, 0.30, 8, 1.08],
	], "HarborSeaSwifts")
	harbor_root.add_child(harbor_swifts)
	_apply_actor_mobile_lod(harbor_swifts, 115.0, false, 0.0)

	# 1:1 Harbor Granite Cobblestone Shore Apron (`mode = 4`) where the oak pier meets Bellwind shore (1 DC!)
	var pier_shore_y: float = WorldHeightfield.sample_height(-49.2, 38.0)
	var harbor_apron: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(4.6, 4, 0.0, true, Color.WHITE)
	harbor_apron.name = "HarborCobbleApron"
	harbor_apron.position = _world_to_local(-49.2, pier_shore_y + 0.02, 38.0)
	harbor_apron.visibility_range_end = 88.0
	harbor_apron.visibility_range_end_margin = 10.0
	harbor_root.add_child(harbor_apron)

	# 1:1 Riparian Coastal Reeds lining the Bellwind Harbor sandy water's edge (1 DC!)
	var harbor_reeds: Array[Dictionary] = []
	for hr_spec in [
		Vector2(-52.5, 33.2), Vector2(-51.8, 30.6), Vector2(-53.4, 27.8),
		Vector2(-51.2, 24.5), Vector2(-52.8, 42.6), Vector2(-51.5, 45.4),
		Vector2(-53.6, 48.2), Vector2(-50.4, 51.5), Vector2(-55.2, 20.8),
	]:
		var rh: float = WorldHeightfield.sample_height(hr_spec.x, hr_spec.y)
		if rh > 0.05 and rh < 2.6:
			harbor_reeds.append({
				"local_pos": _world_to_local(hr_spec.x, rh - 0.04, hr_spec.y),
				"world_pos": Vector3(hr_spec.x, rh - 0.04, hr_spec.y),
				"kind": "reed",
				"scale": 0.92 + fmod(absf(hr_spec.x + hr_spec.y), 0.35),
			})
	if not harbor_reeds.is_empty():
		var hr_mm: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(harbor_reeds)
		hr_mm.name = "HarborShoreReeds"
		hr_mm.visibility_range_end = 85.0
		hr_mm.visibility_range_end_margin = 10.0
		harbor_root.add_child(hr_mm)

	# 6. Phase 5B Landmark Cluster 1 — 灯塔商港 (Harbor Lighthouse & Wet-Stone Coastal Jetty Market)
	WorldLandmarksPhase5B.build_bellwind_lighthouse_port(
		harbor_root,
		Vector3(float(chunk_coord.x) * CHUNK_SIZE, 0.0, float(chunk_coord.y) * CHUNK_SIZE)
	)


# A smooth walking surface follows the crowned deck and its sloped apron.
# No collision edges at the joints of individual decorative flagstones.
static func _plaza_floor() -> ConvexPolygonShape3D:
	var points := PackedVector3Array([Vector3(0,0.095,0)])
	for i in 48:
		var a := i * TAU / 48.0
		var radial := Vector3(cos(a),0,sin(a))
		points.append(radial * 12.69 + Vector3.UP * 0.087)
		points.append(radial * 13.08 - Vector3.UP * 0.024)
		points.append(radial * 13.08 - Vector3.UP * 0.23)
	var shape := ConvexPolygonShape3D.new()
	shape.margin = 0.003
	shape.points = points
	return shape


func _build_town_landmark() -> void:
	# Chunk (0, 0): Bellwind Town upgraded plaza, 4 enterable cottages (Interiors #2-#5), market stalls, flower planters, NPC 苔灯, Stations!
	var town_root := Node3D.new()
	town_root.name = "BellwindTown"
	_active_detail_root.add_child(town_root)

	var plaza_y: float = WorldHeightfield.sample_height(0.0, 16.0)
	var stone_mat: Material = _get_cobble_material(Color(0.84, 0.81, 0.75), 0.08, 0.28)
	var timber_mat: Material = _get_wood_material(Color(0.46, 0.30, 0.18), 0.04, 0.34)
	var awning_blue: Material = _get_solid_material(Color(0.24, 0.50, 0.76), 0.0, false, 1.0)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("TownPlazaColliders")
	var plaza_c: Vector3 = _world_to_local(0.0, plaza_y, 16.0)

	# 1. 1:1 `CampPaving.ts` / `wechat-ground.png` Hand-Chiseled Flagstone Fountain Plaza (1 DC: beveled stones, perimeter kerb & feathered grass apron!)
	var town_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(12.6, 0, 2.55, true, Color.WHITE)
	town_plaza.name = "TownFlagstonePlaza"
	(town_plaza.material_override as ShaderMaterial).set_shader_parameter("bellwind_banks", true)
	town_plaza.position = plaza_c + Vector3(0.0, 0.02, 0.0)
	town_root.add_child(town_plaza)
	var floor_shape := CollisionShape3D.new()
	floor_shape.name = "WalkingSurface"
	floor_shape.shape = _plaza_floor()
	floor_shape.position = plaza_c
	c.body.add_child(floor_shape)
	c.add_cylinder(plaza_c + Vector3(0.0, 0.8, 0.0), 2.45, 1.8)

	# South Welcome Timber Archway framing Bellwind Town entrance at (0, 28) (High CSM)
	var arch_p: Vector3 = _world_to_local(0.0, plaza_y, 28.5)
	m.add_box(arch_p + Vector3(-3.6, 2.6, 0.0), Vector3(0.55, 5.2, 0.55), timber_mat, Vector3.ZERO, false)
	c.add_box(arch_p + Vector3(-3.6, 2.6, 0.0), Vector3(0.55, 5.2, 0.55))
	m.add_box(arch_p + Vector3(3.6, 2.6, 0.0), Vector3(0.55, 5.2, 0.55), timber_mat, Vector3.ZERO, false)
	c.add_box(arch_p + Vector3(3.6, 2.6, 0.0), Vector3(0.55, 5.2, 0.55))
	m.add_box(arch_p + Vector3(0.0, 5.3, 0.0), Vector3(8.4, 0.65, 0.85), timber_mat, Vector3.ZERO, false)
	m.add_box(arch_p + Vector3(0.0, 5.9, 0.0), Vector3(9.0, 0.40, 1.35), awning_blue, Vector3.ZERO, false)

	# Market stall colliders (visuals use kit_market_stall.glb below!)
	for stall_c in [[Vector3(-9.8, 0.0, 16.0), -90.0], [Vector3(9.8, 0.0, 16.0), 90.0]]:
		var scp: Vector3 = _world_to_local((stall_c[0] as Vector3).x, plaza_y, (stall_c[0] as Vector3).z)
		c.add_box(scp + Vector3(0.0, 0.75, 0.0), Vector3(3.0, 1.5, 1.7), Vector3(0.0, float(stall_c[1]), 0.0))

	m.commit_to(town_root, "TownPlazaStatic")
	c.attach_to(town_root)

	# 1B. Carved 3-Tier Sandstone Plaza Fountain (`kit_fountain.glb` atlas-merged, High CSM)
	var fountain_glb: MeshInstance3D = MeshBatcher.instantiate_glb_merged(
		"res://assets/models/kit_fountain.glb",
		"TownFountainKit",
		GeometryInstance3D.SHADOW_CASTING_SETTING_OFF,
		140.0,
		14.0,
		1
	)
	if fountain_glb != null:
		fountain_glb.position = plaza_c + Vector3(0.0, 0.08, 0.0)
		# Tone down emissive cyan fountain crystal finial so it exhibits crisp 3D faceted shading
		if fountain_glb.mesh != null:
			for f_si in range(fountain_glb.mesh.get_surface_count()):
				var f_mat: Material = fountain_glb.mesh.surface_get_material(f_si)
				if f_mat is StandardMaterial3D and (f_mat as StandardMaterial3D).emission_enabled and (f_mat as StandardMaterial3D).albedo_texture == null:
					var f_toned := (f_mat as StandardMaterial3D).duplicate() as StandardMaterial3D
					f_toned.albedo_color = Color.html("#2aa8c8")
					f_toned.emission = Color.html("#3ad2e8")
					f_toned.emission_energy_multiplier = 0.72
					f_toned.roughness = 0.24
					fountain_glb.set_surface_override_material(f_si, f_toned)
		town_root.add_child(fountain_glb)
	else:
		var fm := MeshBatcher.StaticMeshMerger.new()
		fm.add_cylinder(plaza_c + Vector3(0.0, 0.45, 0.0), 2.35, 2.55, 0.85, stone_mat, 16, Vector3.ZERO, true)
		fm.add_cylinder(plaza_c + Vector3(0.0, 1.55, 0.0), 0.30, 0.50, 2.4, stone_mat, 12, Vector3.ZERO, true)
		fm.commit_to(town_root, "FallbackFountain")

	var f_pool := MeshInstance3D.new()
	f_pool.name = "TownFountainWater"
	var f_cyl := CylinderMesh.new()
	f_cyl.top_radius = 2.02
	f_cyl.bottom_radius = 2.02
	f_cyl.height = 0.08
	f_cyl.radial_segments = 24
	f_pool.mesh = f_cyl
	f_pool.material_override = _get_harbor_water_material(true)
	f_pool.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	f_pool.visibility_range_end = 95.0
	f_pool.position = plaza_c + Vector3(0.0, 0.54, 0.0)
	town_root.add_child(f_pool)

	var f_rill_specs: Array[Array] = []
	for fi in range(6):
		var fa: float = float(fi) * TAU / 6.0
		var dir2 := Vector3(cos(fa), 0.0, sin(fa))
		# Upper petal bowl (y=2.24) -> mid bowl (y=1.45) -> lower pool (y=0.54)
		f_rill_specs.append([plaza_c + dir2 * 0.42 + Vector3(0.0, 2.30, 0.0), plaza_c + dir2 * 0.92 + Vector3(0.0, 1.50, 0.0), 0.11, float(fi) + 1.0, 0.18])
		f_rill_specs.append([plaza_c + dir2 * 0.96 + Vector3(0.0, 1.50, 0.0), plaza_c + dir2 * 1.58 + Vector3(0.0, 0.54, 0.0), 0.13, float(fi) + 7.0, 0.24])
	var f_casc := MeshInstance3D.new()
	f_casc.name = "TownFountainCascades"
	f_casc.mesh = CutStoneGeometry.build_slender_waterfall_rills_mesh(f_rill_specs)
	f_casc.material_override = _get_cascade_material()
	f_casc.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	f_casc.visibility_range_end = 95.0
	town_root.add_child(f_casc)
	AmbientLifeVFX.spawn_particles(town_root, "TownFountainSpray", "fountain_spray", plaza_c + Vector3(0.0, 2.35, 0.0), Vector3(0.35, 0.15, 0.35), 24)

	# 1C. Warm Oak Carved Town Benches & Striped Market Stalls (High CSM)
	var bench_tfs: Array[Transform3D] = []
	for b_ang in [12.0, 168.0, 230.0, 310.0]:
		var rad: float = deg_to_rad(b_ang)
		var bp: Vector3 = plaza_c + Vector3(cos(rad) * 6.4, 0.08, sin(rad) * 6.4)
		var inward_yaw: float = atan2(cos(rad), sin(rad))
		bench_tfs.append(Transform3D(Basis(Vector3.UP, inward_yaw), bp))
		c.add_box(bp + Vector3(0.0,0.44,0.0),Vector3(1.84,0.91,0.61),Vector3(0,rad_to_deg(inward_yaw),0))
	MeshBatcher.spawn_glb_multimesh_batch(town_root, "TownBenches", "res://assets/models/kit_town_bench.glb", bench_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 95.0, 12.0, 1)

	var stall_tfs: Array[Transform3D] = [
		Transform3D(Basis(Vector3.UP, deg_to_rad(-90.0)), _world_to_local(-9.8, plaza_y + 0.08, 16.0)),
		Transform3D(Basis(Vector3.UP, deg_to_rad(90.0)), _world_to_local(9.8, plaza_y + 0.08, 16.0)),
	]
	MeshBatcher.spawn_glb_multimesh_batch(town_root, "TownMarketStalls", "res://assets/models/kit_market_stall.glb", stall_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 110.0, 14.0, 1)

	# Perches come from the same first flower seeds on every graphics tier.
	var town_bf: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
		plaza_c + Vector3(0.0, 0.35, 0.0), 34, 20.5, _bellwind_perches, "start"
	)
	town_bf.name = "TownButterflies"
	town_root.add_child(town_bf)

	# A small flight of swifts passes over the fountain and veers up when
	# approached. One 16-triangle mesh shared by all four birds.
	var swifts := PainterlyButterfliesRestorer.create_sea_swift_multi_orbit([
		[plaza_c + Vector3(0.0, 4.9, -2.0), 7.2, 0.59, 4, 0.64]
	], "BellwindSwifts")
	town_root.add_child(swifts)
	_apply_actor_mobile_lod(swifts, 68.0, false, 0.0)
	if not _orchard_perches.is_empty():
		var southern := PainterlyButterfliesRestorer.create_butterfly_flock(
			Vector3(16.0, WorldHeightfield.sample_height(16.0,39.0)+0.45,39.0), 12, 11.0, _orchard_perches, "start")
		southern.name = "SouthMeadowWings"
		town_root.add_child(southern)

	# 2. Four Stylized Enterable Town Cottages (Batched MultiMesh! Interiors #2-#5)
	_spawn_cottages_batched(town_root, "BellwindHouses", [
		[_world_to_local(-15.5, WorldHeightfield.sample_height(-15.5, 8.5), 8.5), 35.0, "town-library", "铃风镇知识书馆"],
		[_world_to_local(15.5, WorldHeightfield.sample_height(15.5, 8.5), 8.5), -35.0, "town-shop", "星屑杂货铺"],
		[_world_to_local(-15.0, WorldHeightfield.sample_height(-15.0, 24.5), 24.5), 140.0, "town-teahouse", "晴岚旅人茶室"],
		[_world_to_local(16.0, WorldHeightfield.sample_height(16.0, 24.5), 24.5), -140.0, "town-ranger-lodge", "苔灯守林屋"],
	])

	# 3. Batched Town Plaza Lanterns (1 MultiMesh!)
	_spawn_lamps_batched(town_root, "TownLamps", [
		_world_to_local(-7.5, WorldHeightfield.sample_height(-7.5, 11.5), 11.5),
		_world_to_local(7.5, WorldHeightfield.sample_height(7.5, 11.5), 11.5),
		_world_to_local(-7.5, WorldHeightfield.sample_height(-7.5, 21.5), 21.5),
		_world_to_local(7.5, WorldHeightfield.sample_height(7.5, 21.5), 21.5),
	])

	# 4. Resident NPC: 苔灯 (npc-turing) — positioned cleanly on west plaza clear of left market stall awning!
	var npc := WorldNpc.new()
	npc.configure("npc-turing")
	npc.position = _world_to_local(-5.6, WorldHeightfield.sample_height(-5.6, 20.4), 20.4)
	npc.rotation_degrees = Vector3(0.0, 52.0, 0.0)
	town_root.add_child(npc)
	_apply_actor_mobile_lod(npc, 44.0, false, 32.0)

	# 4b. 道馆/训练师挑战 NPC（青岚式）：交互打开对应挑战面板。
	# 籽铃道馆馆主（gym-sprout）+ 拾种人·禾（trainer-start），置于广场东侧空地。
	var gym_npc := WorldNpc.new()
	gym_npc.configure("npc-turing")
	gym_npc.challenge_target = "gym:gym-sprout"
	gym_npc.display_name = "药语师·芊"
	gym_npc.role_text = "籽铃道馆馆主 · 新芽徽章"
	gym_npc.accent_color = Color.html("#7ee08a")
	gym_npc.position = _world_to_local(12.0, WorldHeightfield.sample_height(12.0, 16.0), 16.0)
	gym_npc.rotation_degrees = Vector3(0.0, -30.0, 0.0)
	town_root.add_child(gym_npc)
	_apply_actor_mobile_lod(gym_npc, 44.0, false, 32.0)

	var trainer_npc := WorldNpc.new()
	trainer_npc.configure("npc-turing")
	trainer_npc.challenge_target = "trainer:trainer-start"
	trainer_npc.display_name = "拾种人·禾"
	trainer_npc.role_text = "原野拾种人 · 岩系同行"
	trainer_npc.accent_color = Color.html("#e6b86a")
	trainer_npc.position = _world_to_local(16.0, WorldHeightfield.sample_height(16.0, 8.0), 8.0)
	trainer_npc.rotation_degrees = Vector3(0.0, 60.0, 0.0)
	town_root.add_child(trainer_npc)
	_apply_actor_mobile_lod(trainer_npc, 44.0, false, 32.0)

	# 5. Knowledge Stations 1.1, 1.2, 1.4
	for st_spec in [
		["station-1-1", "1.1", "1.1 晨环回响台", Vector2(26.0, 2.0)],
		["station-1-2", "1.2", "1.2 回声量损井", Vector2(-28.0, -16.0)],
		["station-1-4", "1.4", "1.4 三重封藏所", Vector2(34.0, 28.0)],
	]:
		var st_pos: Vector2 = st_spec[3]
		var st_node := KnowledgeStation.new()
		st_node.configure(str(st_spec[0]), str(st_spec[1]), str(st_spec[2]))
		st_node.position = _world_to_local(st_pos.x, WorldHeightfield.sample_height(st_pos.x, st_pos.y), st_pos.y)
		town_root.add_child(st_node)
		_apply_actor_mobile_lod(st_node, 32.0, false, 26.0)

	# 6. Roaming 杂音团子 (mob-noise-slime)
	var slime := WorldEnemy.new()
	slime.configure("mob-noise-slime")
	slime.patrol_radius = 6.5
	slime.position = _world_to_local(24.0, WorldHeightfield.sample_height(24.0, 22.0), 22.0)
	town_root.add_child(slime)
	_apply_actor_mobile_lod(slime, 42.0, false, 30.0)

	# 7. New Overworld Sanctuary Stone Arch Portal #1 — 晴岚花房 (`amber-greenhouse`) on sunny SE meadow (24, h, 52)
	var gh_y: float = WorldHeightfield.sample_height(24.0, 52.0)
	_build_sanctuary_archway(
		town_root,
		_world_to_local(24.0, gh_y - 0.12, 52.0),
		"amber-greenhouse",
		"晴岚花房入口",
		"温室秘境 · 晨露花架与晶蕊共振",
		Color.html("#f5b841"),
		155.0
	)

	# 8. Region 1 Frontier Landmark — 向阳坡旋转木翼风车 (Sunlit Rotating Timber-Blade Windmill at (46, h, 48))
	var wm_wx: float = 46.0
	var wm_wz: float = 48.0
	var wm_y: float = minf(
		WorldHeightfield.sample_height(wm_wx, wm_wz),
		minf(
			minf(WorldHeightfield.sample_height(wm_wx + 3.4, wm_wz), WorldHeightfield.sample_height(wm_wx - 3.4, wm_wz)),
			minf(WorldHeightfield.sample_height(wm_wx, wm_wz + 3.4), WorldHeightfield.sample_height(wm_wx, wm_wz - 3.4))
		)
	)
	var wm_p: Vector3 = _world_to_local(wm_wx, wm_y, wm_wz)
	var wm_yaw_deg: float = -38.0
	var wm_b := Basis(Vector3.UP, deg_to_rad(wm_yaw_deg))
	var wm_stone: Material = _get_cut_stone_material(Color.html("#dad3c4"), "wall", -9999.0)
	var wm_roof: Material = _get_joinery_material(Color.html("#b44c38"), "tile")
	var wm_sail: Material = _get_solid_material(Color.html("#f8f1df"), 0.0, false, 1.0)
	var wm_m := MeshBatcher.StaticMeshMerger.new()
	var wm_c := MeshBatcher.StaticColliderBatch.new("SunlitWindmillColliders")
	# Grounded stone foundation (-1.8m) + tapered plaster/stone mill tower + timber balcony + conical tile cap
	wm_m.add_cylinder(wm_p + Vector3(0.0, 0.8, 0.0), 3.45, 3.95, 5.2, wm_stone, 12, Vector3.ZERO, false)
	wm_m.add_cylinder(wm_p + Vector3(0.0, 5.6, 0.0), 2.55, 3.45, 5.6, wm_stone, 12, Vector3.ZERO, false)
	wm_m.add_cylinder(wm_p + Vector3(0.0, 8.65, 0.0), 3.05, 2.75, 0.55, timber_mat, 12, Vector3.ZERO, false)
	wm_m.add_cylinder(wm_p + Vector3(0.0, 10.65, 0.0), 0.25, 3.15, 3.55, wm_roof, 12, Vector3.ZERO, false)
	# Timber miller's doorway & stepped porch facing Bellwind Town (-Z in local mill frame)
	wm_m.add_box(wm_p + wm_b * Vector3(0.0, 1.45, -3.55), Vector3(1.65, 2.65, 0.45), timber_mat, Vector3(0.0, wm_yaw_deg, 0.0), false)
	wm_m.add_box(wm_p + wm_b * Vector3(0.0, 0.25, -4.35), Vector3(2.8, 0.65, 1.85), wm_stone, Vector3(0.0, wm_yaw_deg, 0.0), false)
	wm_c.add_cylinder(wm_p + Vector3(0.0, 5.2, 0.0), 3.65, 10.8)
	wm_c.add_box(wm_p + wm_b * Vector3(0.0, 0.25, -4.35), Vector3(2.8, 0.65, 1.85), Vector3(0.0, wm_yaw_deg, 0.0))
	wm_m.commit_to(town_root, "SunlitWindmillStatic", 185.0, 16.0)
	wm_c.attach_to(town_root)

	# Rotating 4-Blade Timber & Canvas Windmill Rotor (`RotatingSpinnerNode` around local Z!)
	var wm_hub_mount := Node3D.new()
	wm_hub_mount.name = "SunlitWindmillHubMount"
	wm_hub_mount.position = wm_p + wm_b * Vector3(0.0, 8.75, -3.05)
	wm_hub_mount.rotation_degrees = Vector3(0.0, wm_yaw_deg, 0.0)
	town_root.add_child(wm_hub_mount)
	var wm_rotor := WorldLandmarksPhase5B.RotatingSpinnerNode.new()
	wm_rotor.name = "SunlitWindmillRotor"
	wm_rotor.spin_speed_y = 0.0
	wm_rotor.spin_speed_z = 0.65
	wm_hub_mount.add_child(wm_rotor)
	var rot_m := MeshBatcher.StaticMeshMerger.new()
	rot_m.add_cylinder(Vector3(0.0, 0.0, -0.25), 0.36, 0.42, 1.15, timber_mat, 8, Vector3(90.0, 0.0, 0.0), false)
	for bi in range(4):
		var b_deg: float = float(bi) * 90.0
		var bb := Basis(Vector3.FORWARD, deg_to_rad(b_deg))
		rot_m.add_box(bb * Vector3(0.0, 3.15, -0.45), Vector3(0.24, 6.2, 0.16), timber_mat, Vector3(0.0, 0.0, b_deg), false)
		rot_m.add_box(bb * Vector3(0.62, 3.65, -0.42), Vector3(1.18, 4.65, 0.06), wm_sail, Vector3(0.0, 0.0, b_deg), false)
	rot_m.commit_to(wm_rotor, "SunlitWindmillBlades", 185.0, 16.0)


func _build_citadel_and_cavern_landmark() -> void:
	# Chunk (0, -1): Castle #1 晨汐石堡大厅 + Station 1.3 + Dawn Cavern Gate + First Sky Ascent Wind Ring!
	var citadel_root := Node3D.new()
	citadel_root.name = "CitadelAndCavernLandmarks"
	_active_detail_root.add_child(citadel_root)

	var castle := CastleHallBuilder.new()
	castle.name = "BellwindCitadelHall"
	castle.configure_theme("start", "晨汐石堡大厅")
	castle.position = _world_to_local(42.0, 8.2, -32.0)
	citadel_root.add_child(castle)
	_apply_castle_interior_cull(castle)

	var st13 := KnowledgeStation.new()
	st13.configure("station-1-3", "1.3", "1.3 步幅峡谷")
	st13.position = _world_to_local(4.0, WorldHeightfield.sample_height(4.0, -42.0), -42.0)
	citadel_root.add_child(st13)
	_apply_actor_mobile_lod(st13, 32.0, false, 26.0)

	var neumann := WorldNpc.new()
	neumann.configure("npc-neumann")
	neumann.position = _world_to_local(22.0, WorldHeightfield.sample_height(22.0, -20.0), -20.0)
	citadel_root.add_child(neumann)
	_apply_actor_mobile_lod(neumann, 42.0, false, 30.0)

	_build_sanctuary_archway(
		citadel_root,
		_world_to_local(-48.0, WorldHeightfield.sample_height(-48.0, -58.0), -58.0),
		"dawn-cavern",
		"萤晶洞窟入口",
		"山洞秘境 · 梯降晶轨与晶背岩熊",
		Color(0.26, 0.89, 0.85),
		12.0
	)

	# First Sky-Ascent Wind-Updraft Ring launching players northward toward Cloud City!
	var r1 := WindUpdraftRing.new()
	r1.configure(Vector3(6.0, 18.0, -14.0), 3.4, Color(0.32, 0.94, 0.92), "顺风气流升腾！继续穿过云环即可登临「云帆天城」！")
	r1.position = _world_to_local(64.0, WorldHeightfield.sample_height(64.0, -106.0) + 4.5, -106.0)
	citadel_root.add_child(r1)
	_apply_actor_mobile_lod(r1, 95.0, false, 36.0)


func _build_sky_ascent_rings_mid() -> void:
	# Chunk (0, -2): Mid-air glowing wind-updraft boost chain leading up to Windward Sky City (y=115m)!
	var root := Node3D.new()
	root.name = "SkyAscentUpdrafts"
	_active_detail_root.add_child(root)

	for spec in [
		[Vector3(82.0, 46.0, -176.0), Vector3(7.0, 20.0, -15.0)],
		[Vector3(102.0, 82.0, -238.0), Vector3(6.0, 19.0, -14.0)],
	]:
		var ring := WindUpdraftRing.new()
		ring.configure(spec[1], 3.8, Color(0.45, 0.92, 1.0))
		var wp: Vector3 = spec[0]
		ring.position = _world_to_local(wp.x, wp.y, wp.z)
		root.add_child(ring)


# --- Region 4: Windward Sky City (sector-sky, y = 115m) ---

func _build_sky_city_landmark() -> void:
	# Chunk (0, -3): Floating Cloud-Island Archipelago + Golden Observatory + Castle #4 云帆天宫大厅 + Sky Study (Interior #10)!
	var sky_root := Node3D.new()
	sky_root.name = "WindwardSkyCity"
	_active_detail_root.add_child(sky_root)

	var center: Vector3 = _world_to_local(120.0, 115.0, -320.0)
	# Phase 5A #15 Ticket #7: Soft warm cream cut-stone marble (ZERO TV-static noise!) + desaturated sunlit meadow turf!
	var marble_mat: Material = _get_cut_stone_material(Color.html("#ece7dc"), "flags", -9999.0)
	var marble_wall: Material = _get_cut_stone_material(Color.html("#e4dfd4"), "wall", -9999.0)
	var grass_top: Material = PainterlyMaterialFactory.create_island_turf_material()
	var cloud_mat: Material = PainterlyMaterialFactory.create_cloud_bank_material()
	var gold_mat: StandardMaterial3D = _make_glow_mat(Color.html("#f2d282"), 0.55, 0.82)

	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("SkyCityColliders")
	# Defect A fix: chiseled faceted island undersides replace the old 8-12-sided smooth
	# cylinder stacks (blocky low-poly slabs). One merged mesh => +1 DC for the whole region.
	var island_rock_specs: Array = []
	# Deep slate tint: the pale #7e8a9c washed out to flat lavender under the bright
	# sky fill in qa_polish_a shot 21, erasing the chisel detail.
	var island_rock_tint: Color = Color.html("#5c6a82")

	# 1. Central Grand Observatory Floating Island (1:1 `windStone.ts` Carved Ivory Paving Plaza + rocky spire underside!)
	m.add_cylinder(center + Vector3(0.0, -0.35, 0.0), 20.5, 21.2, 1.8, marble_mat, 16, Vector3.ZERO, true)
	c.add_cylinder(center + Vector3(0.0, -0.35, 0.0), 21.0, 1.8)
	island_rock_specs.append({
		"pos": center + Vector3(0.0, -1.0, 0.0), "top_r": 20.2, "depth": 22.0,
		"segs": 20, "seed": 11.3, "tint": island_rock_tint, "moss_amt": 0.75,
	})
	# 1:1 Sky City Carved Ivory Diamond Paving with sky-blue glazed ceramic courtyard ring & gilt fillets (`mode = 3`, 1 DC!)
	var sky_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(20.0, 3, 11.4, true, Color.WHITE)
	sky_plaza.name = "SkyObservatoryIvoryPlaza"
	sky_plaza.position = center + Vector3(0.0, 0.53, 0.0)
	sky_root.add_child(sky_plaza)

	# Observatory Marble Colonnade Ring (8 columns with bases & capitals)
	for i in range(8):
		var ang: float = float(i) * TAU / 8.0
		var cp: Vector3 = center + Vector3(cos(ang) * 14.5, 4.1, sin(ang) * 14.5)
		m.add_cylinder(cp - Vector3(0.0, 3.3, 0.0), 0.92, 1.05, 0.65, marble_wall, 8, Vector3.ZERO, false)
		m.add_cylinder(cp, 0.55, 0.68, 6.8, marble_wall, 8, Vector3.ZERO, false)
		m.add_cylinder(cp + Vector3(0.0, 3.55, 0.0), 1.05, 0.72, 0.55, marble_wall, 8, Vector3.ZERO, false)
		c.add_cylinder(cp, 0.68, 7.2)

	# Organic Rounded Floating Garden Islands (warm meadow turf + carved ivory stone coping rim + 1:1 curved grass & wildflowers!)
	var cherry_tfs: Array[Transform3D] = []
	var sky_grass_samples: Array[Dictionary] = []
	var sky_flower_samples: Array[Dictionary] = []
	var sky_flower_anchors := PackedVector3Array()
	var sky_chunk_origin := Vector3(float(chunk_coord.x) * CHUNK_SIZE, 0.0, float(chunk_coord.y) * CHUNK_SIZE)
	for island_spec in [
		[Vector3(30.0, 1.5, -10.0), 9.5],
		[Vector3(17.0, 2.0, 27.0), 9.0],
		[Vector3(-19.0, 1.2, 25.0), 9.8],
	]:
		var ipos: Vector3 = center + (island_spec[0] as Vector3)
		var irad: float = float(island_spec[1])
		# Beveled cream stone coping rim cradling the meadow garden terrace (ZERO Play-Doh green edge!)
		m.add_cylinder(ipos + Vector3(0.0, 0.36, 0.0), irad * 1.03, irad * 1.07, 0.88, marble_wall, 16, Vector3.ZERO, false)
		m.add_cylinder(ipos + Vector3(0.0, 0.48, 0.0), irad * 0.93, irad * 0.96, 0.82, grass_top, 28, Vector3.ZERO, false)
		c.add_cylinder(ipos + Vector3(0.0, 0.45, 0.0), irad * 1.04, 1.4)
		island_rock_specs.append({
			"pos": ipos + Vector3(0.0, -0.05, 0.0), "top_r": irad * 0.98, "depth": 12.6,
			"segs": 14, "seed": 23.7 + float(island_rock_specs.size()) * 17.1,
			"tint": island_rock_tint, "moss_amt": 0.85,
		})
		# Fluffy cloud cushions framing the underside (pulled outward + shrunk so the
		# chiseled rock spire stays visible instead of being buried, qa shot 21)
		for ca in [0.0, 2.1, 4.2]:
			WindSkyline.add_bank(m, ipos + Vector3(cos(ca) * irad * 0.72, -6.6, sin(ca) * irad * 0.72), 3.8, 2.8, cloud_mat)
		# 1:1 Curved arched meadow grass tufts & 6-species wildflowers carpeting each floating garden island
		# (extends to irad * 0.94 along the outer verge to softly feather the 16-sided marble rim!)
		for gi in range(132):
			var ga: float = float(gi) * 2.39996 + irad
			var gr: float = (irad * lerpf(0.88, 0.95, fmod(float(gi * 7), 5.0) / 4.0)) if gi >= 112 else (sqrt(float(gi + 1) / 113.0) * (irad * 0.87))
			var lp: Vector3 = ipos + Vector3(cos(ga) * gr, 0.88, sin(ga) * gr)
			sky_grass_samples.append({
				"local_pos": lp,
				"world_pos": sky_chunk_origin + lp,
				"normal": Vector3.UP,
				"scale": 0.94 + fmod(float(gi * 13), 5.0) * 0.08,
				"yaw": ga,
				"seed": fmod(float(gi) * 0.37, 1.0),
			})
			if gi < 56 and gi % 3 == 0:
				sky_flower_samples.append({
					"local_pos": lp,
					"world_pos": sky_chunk_origin + lp,
					"normal": Vector3.UP,
					"scale": 1.0 + fmod(float(gi * 7), 5.0) * 0.08,
					"yaw": ga * 1.7,
					"species": (gi / 3) % 6,
				})
				if gi % 9 == 0:
					sky_flower_anchors.append(lp + Vector3(0.0, 0.35, 0.0))
		cherry_tfs.append(Transform3D(Basis.IDENTITY, ipos + Vector3(0.0, 0.88, 0.0)))

	# Unified flora & weeping sakuras for open-sky NE Star-Ring Islet + West Wing 浮空晴花苑 (76, 117, -288) (-5 DCs!)
	var star_islet_p: Vector3 = center + Vector3(34.0, 10.0, -36.0)
	var west_wing_p: Vector3 = center + Vector3(-44.0, 2.0, 32.0)
	for fi in range(18):
		var fa: float = float(fi) * TAU / 18.0 + 0.22
		var lp_s: Vector3 = star_islet_p + Vector3(cos(fa) * 8.9, 0.78, sin(fa) * 8.9)
		sky_flower_samples.append({"local_pos": lp_s, "world_pos": sky_chunk_origin + lp_s, "normal": Vector3.UP, "scale": 1.05, "yaw": fa, "species": fi % 6})
		sky_grass_samples.append({"local_pos": lp_s + Vector3(0.25, -0.02, 0.20), "world_pos": sky_chunk_origin + lp_s, "normal": Vector3.UP, "scale": 0.90, "yaw": fa, "seed": fmod(float(fi) * 0.29, 1.0)})
	for wi in range(48):
		var wa: float = float(wi) * 2.39996 + 1.1
		var wr: float = lerpf(3.2, 9.2, sqrt(float(wi + 1) / 49.0))
		var lp_w: Vector3 = west_wing_p + Vector3(cos(wa) * wr, 0.78, sin(wa) * wr)
		sky_grass_samples.append({"local_pos": lp_w, "world_pos": sky_chunk_origin + lp_w, "normal": Vector3.UP, "scale": 0.94, "yaw": wa, "seed": fmod(float(wi) * 0.33, 1.0)})
		if wi % 2 == 0:
			sky_flower_samples.append({"local_pos": lp_w, "world_pos": sky_chunk_origin + lp_w, "normal": Vector3.UP, "scale": 1.08, "yaw": wa * 1.5, "species": (wi / 2) % 6})
			if wi % 8 == 0:
				sky_flower_anchors.append(lp_w + Vector3(0.0, 0.36, 0.0))
	cherry_tfs.append(Transform3D(Basis(Vector3.UP, 0.9).scaled_local(Vector3(1.18, 1.18, 1.18)), star_islet_p + Vector3(-6.2, 0.72, -4.8)))
	cherry_tfs.append(Transform3D(Basis(Vector3.UP, 3.2).scaled_local(Vector3(1.12, 1.12, 1.12)), star_islet_p + Vector3(6.0, 0.72, 4.4)))
	cherry_tfs.append(Transform3D(Basis(Vector3.UP, 1.8).scaled_local(Vector3(1.22, 1.22, 1.22)), west_wing_p + Vector3(-5.8, 0.76, -4.6)))
	cherry_tfs.append(Transform3D(Basis(Vector3.UP, 4.1).scaled_local(Vector3(1.15, 1.15, 1.15)), west_wing_p + Vector3(5.6, 0.76, -4.2)))

	# Western Castle Terrace Island at (72, 116, -330) — sculpted rounded marble cliff + cloud ring!
	var castle_local: Vector3 = _world_to_local(72.0, 116.0, -330.0)
	m.add_cylinder(castle_local + Vector3(0.0, -1.2, 0.0), 26.5, 25.5, 2.4, marble_mat, 16, Vector3.ZERO, true)
	c.add_box(castle_local + Vector3(0.0, -1.2, 0.0), Vector3(36.0, 2.4, 44.0))
	island_rock_specs.append({
		"pos": castle_local + Vector3(0.0, -2.25, 0.0), "top_r": 24.5, "depth": 22.3,
		"segs": 20, "seed": 41.9, "tint": island_rock_tint, "moss_amt": 0.65,
	})

	# Painterly Floating Cloud Puffs cradling the main archipelago & castle island
	for coff in [
		Vector3(-18.0, -8.5, 12.0), Vector3(19.0, -9.5, 6.0), Vector3(0.0, -10.5, -18.0),
		Vector3(-14.0, -9.0, -14.0), Vector3(14.0, -8.0, -12.0),
		Vector3(-48.0, -11.0, -12.0), Vector3(-34.0, -9.5, 16.0), Vector3(-62.0, -12.0, 4.0),
	]:
		WindSkyline.add_bank(m, center + coff, 11.5, 6.8, cloud_mat)

	m.commit_to(sky_root, "SkyCityArchipelago")
	# Defect A: single merged chiseled-rock mesh for every island underside in this region.
	var underside_mesh: ArrayMesh = FloatingIslandRock.build_underside_mesh(island_rock_specs)
	if underside_mesh != null:
		var underside_mi := MeshInstance3D.new()
		underside_mi.name = "SkyCityCarvedIslandUndersides"
		underside_mi.mesh = underside_mesh
		underside_mi.material_override = FloatingIslandRock.get_material()
		underside_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		sky_root.add_child(underside_mi)
	c.attach_to(sky_root)

	# 1:1 Curved Meadow Grass, 6-Species Wildflowers & Sky Butterflies across all 3 floating garden islands (1 DC each!)
	if not sky_grass_samples.is_empty():
		var sky_pal: Dictionary = PainterlyMeadowRestorer.get_biome_grass_palette("sky")
		sky_pal["max_distance"] = 135.0
		var sg_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_meadow_grass_multimesh(sky_chunk_origin, sky_grass_samples, sky_pal, "medium")
		sg_mmi.name = "SkyIslandMeadowGrass"
		sky_root.add_child(sg_mmi)
	if not sky_flower_samples.is_empty():
		var sf_mmi: MultiMeshInstance3D = PainterlyMeadowRestorer.build_wildflower_clusters_multimesh(sky_flower_samples, "sky")
		sf_mmi.name = "SkyIslandWildflowers"
		sf_mmi.visibility_range_end = 130.0
		sky_root.add_child(sf_mmi)
	var sky_bf: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
		center + Vector3(14.0, 2.2, 12.0), 18, 28.0, sky_flower_anchors, "sky"
	)
	sky_bf.name = "SkyIslandButterflies"
	sky_root.add_child(sky_bf)

	# Phase 5B Landmark Cluster 4 — 天城云桥与浮空星环台 (Sculpted Cloud Bridges, Windvane Chain & Star-Ring Islet!)
	WorldLandmarksPhase5B.build_skycity_cloud_bridges(
		sky_root,
		Vector3(float(chunk_coord.x) * CHUNK_SIZE, 0.0, float(chunk_coord.y) * CHUNK_SIZE)
	)

	# Batched Painterly Sky Weeping Sakura Dabs Trees (`PainterlyCrowns.gd`) + Soft Hanging Sky Waterfalls & Volumetric Cloud Wreath!
	PainterlyCrowns.spawn_tree_multimesh(sky_root, "SkyCherries", "cherry", cherry_tfs, false, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 185.0, 15.0, 1)

	# Delicate hanging sky waterfalls spilling from the Observatory cliff rim into the clouds!
	var sky_wf := MeshInstance3D.new()
	sky_wf.name = "SkyCityCascades"
	sky_wf.mesh = CutStoneGeometry.build_slender_waterfall_rills_mesh([
		[center + Vector3(16.0, -0.5, 11.5), center + Vector3(19.5, -24.0, 14.5), 1.05, 1.2, 1.6],
		[center + Vector3(18.0, -0.5, 9.2),  center + Vector3(21.2, -21.0, 11.8), 0.65, 2.7, 1.3],
		[center + Vector3(-17.5, -0.5, 10.5), center + Vector3(-20.8, -22.5, 13.5), 0.85, 4.1, 1.4],
	])
	sky_wf.material_override = _get_cascade_material()
	sky_wf.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sky_root.add_child(sky_wf)

	# Soft translucent cloud-mist wreath drifting around the floating archipelago + golden sky motes
	AmbientLifeVFX.spawn_particles(sky_root, "SkyCloudMist", "waterfall_mist", center + Vector3(0.0, -5.5, 0.0), Vector3(28.0, 3.0, 28.0), 32)
	AmbientLifeVFX.spawn_particles(sky_root, "SkyGoldMotes", "gold_dust", center + Vector3(0.0, 5.5, 0.0), Vector3(16.0, 5.0, 16.0), 28)

	# Golden Observatory Star Ring
	var ring := MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 5.4
	torus.outer_radius = 5.95
	torus.rings = 28
	torus.ring_segments = 8
	ring.mesh = torus
	ring.material_override = gold_mat
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	ring.position = center + Vector3(0.0, 7.6, 0.0)
	ring.rotation_degrees = Vector3(68.0, 0.0, 18.0)
	sky_root.add_child(ring)

	# Final Ascent Wind Ring right below Observatory southern lip
	var final_ring := WindUpdraftRing.new()
	final_ring.configure(Vector3(0.0, 16.0, -10.0), 3.8, Color(0.98, 0.86, 0.45), "欢迎登临云帆天城观星台！")
	final_ring.position = _world_to_local(114.0, 108.0, -288.0)
	sky_root.add_child(final_ring)

	# Castle #4 — 云帆天宫大厅 (ZERO wall-clipping!)
	var sky_castle := CastleHallBuilder.new()
	sky_castle.name = "SkyCitadelHall"
	sky_castle.configure_theme("sky", "云帆天宫大厅")
	sky_castle.position = castle_local
	sky_root.add_child(sky_castle)

	# Enterable Sky Observatory Study (Interior #10) on south-west floating garden island
	_spawn_cottages_batched(sky_root, "SkyStudyLodge", [
		[center + Vector3(-18.0, 2.2, 24.0), 150.0, "sky-study", "云帆观星书房"],
	])

	# Knowledge Station 3.7 (MoE Sparse Router) at Observatory center
	var st37 := KnowledgeStation.new()
	st37.configure("station-3-7", "3.7", "3.7 稀疏路由星穹台")
	st37.position = center + Vector3(0.0, 0.65, 0.0)
	sky_root.add_child(st37)


# --- Region 2: Silverleaf Forest & Mirror Valley (sector-arch) ---

func _build_mirror_lake_landmark() -> void:
	# Chunk (3, -1): Reflective Mirror Lake Shoreline + Marble Pavilion + Mirror Observatory (Interior #6) + 月镜水廊 Portal!
	var root := Node3D.new()
	root.name = "MirrorLakeLandmark"
	_active_detail_root.add_child(root)

	# Calm reflective Mirror Lake water plane at y = 0.20 (layers = 2)
	var lake_water := MeshInstance3D.new()
	lake_water.name = "MirrorLakeWater"
	var lp := PlaneMesh.new()
	lp.size = Vector2(96.0, 96.0)
	lp.subdivide_width = 24
	lp.subdivide_depth = 24
	lake_water.mesh = lp
	var lw_mat: Material = _get_water_material(true)
	lake_water.material_override = lw_mat
	lake_water.position = _world_to_local(448.0, 0.20, -104.0)
	lake_water.layers = 2
	lake_water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(lake_water)

	var p: Vector3 = _world_to_local(480.0, WorldHeightfield.sample_height(480.0, -90.0), -90.0)
	_build_sanctuary_archway(root, p, "mirror-illusion", "月镜水廊入口", "幻境秘境 · 自注意力折光阵", Color(0.75, 0.52, 0.99), -25.0)

	# Shoreline marble dock & luminous lotus lanterns
	var marble: Material = _get_solid_material(Color(0.90, 0.91, 0.96), 0.08, true, 0.6)
	var lotus: StandardMaterial3D = _make_glow_mat(Color(0.82, 0.64, 1.0), 2.8)
	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("MirrorDockColliders")
	m.add_box(_world_to_local(468.0, 0.65, -96.0), Vector3(14.0, 0.35, 4.4), marble, Vector3(0.0, -24.0, 0.0))
	c.add_box(_world_to_local(468.0, 0.65, -96.0), Vector3(14.0, 0.35, 4.4), Vector3(0.0, -24.0, 0.0))
	for lx in [-6.0, -14.0, -22.0, -10.0, -18.0]:
		var lz: float = sin(lx * 0.4) * 10.0
		m.add_sphere(_world_to_local(462.0 + lx, 0.36, -102.0 + lz), 0.42, 0.32, lotus, 8, 4, false)
	m.commit_to(root, "MirrorLakeProps")
	c.attach_to(root)

	# Enterable Mirror Observatory Lodge (Interior #6)
	var oy: float = WorldHeightfield.sample_height(494.0, -76.0)
	_spawn_cottages_batched(root, "MirrorLodge", [
		[_world_to_local(494.0, oy, -76.0), -145.0, "mirror-observatory", "镜湖观星亭屋"],
	])

	var hebb := WorldNpc.new()
	hebb.configure("npc-hebb")
	hebb.position = _world_to_local(488.0, WorldHeightfield.sample_height(488.0, -84.0), -84.0)
	root.add_child(hebb)


func _build_arch_citadel_landmark() -> void:
	# Chunk (4, -1): Castle #2 — 银叶森堡大厅 (ZERO wall-clipping!) + Silverleaf Workshop (Interior #7)!
	var root := Node3D.new()
	root.name = "ArchCitadelLandmark"
	_active_detail_root.add_child(root)

	var castle := CastleHallBuilder.new()
	castle.name = "ArchCitadelHall"
	castle.configure_theme("arch", "银叶森堡大厅")
	castle.position = _world_to_local(568.0, 10.5, -72.0)
	root.add_child(castle)

	# Enterable Silverleaf Workshop (Interior #7) in castle forecourt
	var wy: float = WorldHeightfield.sample_height(544.0, -48.0)
	_spawn_cottages_batched(root, "SilverleafWorkshop", [
		[_world_to_local(544.0, wy, -48.0), 40.0, "silverleaf-workshop", "银叶林地工坊"],
	])

	_spawn_lamps_batched(root, "ArchCitadelLamps", [
		_world_to_local(562.0, 10.5, -50.0),
		_world_to_local(574.0, 10.5, -50.0),
	])


func _build_waterfall_grotto_landmark() -> void:
	# Chunk (4, 0): Silverleaf Curved Ribbon Waterfall + Deep Mossy Chiseled Cliffs + Sun-Ray Guardian Gate + Apothecary!
	var root := Node3D.new()
	root.name = "WaterfallGrottoLandmark"
	_active_detail_root.add_child(root)

	var p: Vector3 = _world_to_local(590.0, WorldHeightfield.sample_height(590.0, 110.0), 110.0)
	# Use `kit_sun_gate.glb` merged to 1 MeshInstance3D for authentic Sun-Ray Guardian Gate silhouette!
	var sun_gate: MeshInstance3D = MeshBatcher.instantiate_glb_merged(
		"res://assets/models/kit_sun_gate.glb",
		"SunGateMerged",
		GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
		160.0,
		15.0,
		1
	)
	if sun_gate != null:
		var portal := SanctuaryPortalInteractable.new()
		portal.name = "SanctuaryArch_waterfall-grotto"
		portal.sanctuary_id = "waterfall-grotto"
		portal.portal_title = "飞瀑花庭入口"
		portal.portal_subtitle = "瀑后秘境 · 卷积焦散礁池"
		portal.accent_hex = "30d5f2"
		portal.position = p
		portal.rotation_degrees = Vector3(0.0, -40.0, 0.0)
		portal.add_child(sun_gate)
		var lbl := Label3D.new()
		lbl.text = "飞瀑花庭入口\n[按 F 进入秘境]"
		lbl.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		lbl.font_size = 40
		lbl.pixel_size = 0.0085
		lbl.outline_size = 8
		lbl.position = Vector3(0.0, 7.2, 0.0)
		lbl.visibility_range_end = 75.0
		portal.add_child(lbl)
		root.add_child(portal)
	else:
		_build_sanctuary_archway(root, p, "waterfall-grotto", "飞瀑花庭入口", "瀑后秘境 · 卷积焦散礁池", Color(0.19, 0.84, 0.95), -40.0)

	# Phase 5A #15 Ticket #6: Untwisted Arched Silk-Ribbon Waterfall pulled CLEAR of cliff terrain from mossy crest notch!
	# Terrain profile: (615.5,130.5)=45.6m -> (607.2,122.4)=15.5m -> (601.6,117.2)=9.50m; pool sits cleanly at y=9.98m!
	var pool_cx: float = 599.5
	var pool_cz: float = 116.5
	var pool_y: float = maxf(
		WorldHeightfield.sample_height(596.0, 114.0),
		maxf(WorldHeightfield.sample_height(600.0, 117.0), WorldHeightfield.sample_height(592.0, 111.0))
	) + 0.48

	var wf_mat: Material = _get_cascade_material()
	if wf_mat is ShaderMaterial:
		wf_mat.set_shader_parameter("fall_height",48.2-pool_y)
		wf_mat.set_shader_parameter("flow_speed",0.97)
		wf_mat.set_shader_parameter("plunge",true)
	var rill_specs: Array[Array] = [
		[_world_to_local(615.2, 48.2, 130.2), _world_to_local(602.4, pool_y - 0.12, 117.4), 3.05, 1.0, 2.13],
		[_world_to_local(612.9, 47.6, 131.8), _world_to_local(599.85, pool_y - 0.12, 119.17), 1.45, 2.4, 2.8],
		[_world_to_local(617.2, 47.2, 128.0), _world_to_local(604.12, pool_y - 0.12, 115.01), 1.35, 3.9, 2.6],
		[_world_to_local(611.6, 33.5, 126.6), _world_to_local(601.8, pool_y - 0.12, 116.8), 1.72, 5.2, 2.4],
		[_world_to_local(611.8, 42.4, 132.4), _world_to_local(598.1, pool_y-0.12,120.6),0.49,7.0,1.8],
		[_world_to_local(618.7, 45.4,127.4), _world_to_local(605.15,pool_y-0.12,113.65),0.62,8.6,1.7],
	]
	var rills_mi := MeshInstance3D.new()
	rills_mi.name = "SilverleafCascadeRills"
	rills_mi.mesh = CutStoneGeometry.build_slender_waterfall_rills_mesh(rill_specs)
	rills_mi.material_override = wf_mat
	rills_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(rills_mi)

	# Harmonized mossy limestone/granite cliff buttresses (warm-cool painterly value match — ZERO stark charcoal blobs!)
	# The depth/planar water material is untouched. Keep the wakes local to the impact.
	var wake := MeshInstance3D.new()
	wake.name = "SilverleafImpact"
	var patch := PlaneMesh.new()
	patch.size = Vector2(14.0,11.0)
	wake.mesh = patch
	var spray := ShaderMaterial.new()
	spray.shader = preload("res://shaders/silverleaf_impact.gdshader")
	spray.render_priority = 3
	wake.material_override = spray
	wake.position = _world_to_local(602.0,pool_y+0.09,117.16)
	wake.rotation.y = PI*0.25
	wake.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(wake)
	var pool_water_mat: Material = _get_harbor_water_material(false)
	var rock_moss: Material = _get_gorge_rock_material(Color.html("#6a7d7a"), true)
	var pool_bed_mat: Material = _get_gorge_rock_material(Color.html("#2c4c52"), false)

	var crag_tfs: Array[Transform3D] = []
	for b_spec in [
		# Upper mossy cliff-crest notch boulders deeply rooted into cliff wall (ZERO floating bottom!)
		[Vector3(609.9, 34.3, 135.4), Vector3(5.6,6.7,4.2), -16.0],
		[Vector3(604.3, 27.2, 131.6), Vector3(4.8,5.8,4.6), 27.0],
		[Vector3(600.5, 19.1, 130.4), Vector3(3.6,4.3,3.3), 51.0],
		[Vector3(619.5, 29.1, 121.1), Vector3(4.4,7.4,5.0), 69.0],
		[Vector3(615.8, 19.4, 115.7), Vector3(4.9,6.1,3.4), 33.0],
		[Vector3(612.2, 38.5, 132.4), Vector3(6.2, 6.4, 5.8),  18.0],
		[Vector3(620.2, 44.0, 125.0), Vector3(6.2, 5.4, 5.8), -24.0],
		[Vector3(616.8, 46.2, 133.0), Vector3(6.4, 4.2, 5.4),   8.0],
		# Lower flanking gorge shoulders & plunge-pool basin rim rocks (solidly seated at pool level, ZERO mid-cliff overhang!)
		[Vector3(603.8, 8.8, 125.6),  Vector3(4.6, 4.4, 4.4),  25.0],
		[Vector3(616.2, 11.0, 117.0), Vector3(6.0, 10.8, 5.6), -30.0],
		[Vector3(594.5, 9.2, 123.5),  Vector3(4.0, 2.8, 3.8),  55.0],
		[Vector3(609.5, 9.2, 111.5),  Vector3(4.0, 2.8, 3.8), -50.0],
		[Vector3(590.8, 9.0, 117.2),  Vector3(2.8, 1.6, 2.6),  15.0],
		[Vector3(604.2, 9.0, 107.2),  Vector3(3.0, 1.6, 2.8), -20.0],
	]:
		var bp: Vector3 = b_spec[0]
		var bs: Vector3 = b_spec[1]
		crag_tfs.append(Transform3D(Basis(Vector3.UP, deg_to_rad(float(b_spec[2]))).scaled_local(bs), _world_to_local(bp.x, bp.y, bp.z)))
	MeshBatcher.spawn_mesh_multimesh_batch(root, "WaterfallChiseledCliffs", _get_rock_mesh(), rock_moss, crag_tfs, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 185.0, 18.0, 1)

	# Natural mossy-rimmed turquoise plunge basin clearly visible ABOVE valley grass + stepping stones & rock lilies!
	var m := MeshBatcher.StaticMeshMerger.new()
	m.add_cylinder(_world_to_local(pool_cx, pool_y - 0.36, pool_cz), 10.8, 11.6, 0.44, pool_bed_mat, 24, Vector3.ZERO, false)
	for rim_i in range(16):
		var ra: float = float(rim_i) * TAU / 16.0
		var rx: float = pool_cx + cos(ra) * 10.4
		var rz: float = pool_cz + sin(ra) * 10.4
		var rr: float = 1.45 + fmod(float(rim_i * 7), 4.0) * 0.28
		m.add_cylinder(_world_to_local(rx, pool_y - 0.08, rz), rr * 0.85, rr * 1.12, 0.72, rock_moss, 8, Vector3.ZERO, false)
	for i in range(6):
		var t: float = float(i) / 5.0
		var sx: float = 584.5 + t * 14.5
		var sz: float = 105.0 + t * 8.5
		var sy: float = maxf(WorldHeightfield.sample_height(sx, sz) + 0.10, pool_y + 0.06)
		m.add_cylinder(_world_to_local(sx, sy - 0.18, sz), 1.20, 1.40, 0.45, rock_moss, 9, Vector3.ZERO, false)
	# Foreground mossy flat creek stepping stones carpeting the bank approach in front of the plunge pool (0 extra DCs!)
	for fg_st in [
		[588.8, 107.2, 1.35], [590.8, 108.4, 1.22], [592.6, 106.4, 1.42],
		[594.2, 108.8, 1.18], [591.2, 110.4, 1.30], [596.0, 107.5, 1.25],
	]:
		var fgy: float = WorldHeightfield.sample_height(float(fg_st[0]), float(fg_st[1]))
		var fgr: float = float(fg_st[2])
		m.add_cylinder(_world_to_local(float(fg_st[0]), fgy - 0.14, float(fg_st[1])), fgr * 0.92, fgr * 1.08, 0.36, rock_moss, 9, Vector3.ZERO, false)
	m.commit_to(root, "WaterfallPoolBase")

	var plunge_water := MeshInstance3D.new()
	plunge_water.name = "SilverleafPlungeWater"
	var pw_cyl := CylinderMesh.new()
	pw_cyl.top_radius = 10.2
	pw_cyl.bottom_radius = 10.2
	pw_cyl.height = 0.08
	pw_cyl.radial_segments = 32
	pw_cyl.rings = 4
	plunge_water.mesh = pw_cyl
	plunge_water.material_override = pool_water_mat
	plunge_water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	plunge_water.position = _world_to_local(pool_cx, pool_y, pool_cz)
	root.add_child(plunge_water)

	# 1:1 `RiparianDetails.ts` White Gold-Core Rock Lilies, Broad-Leaf Ferns & Bankside Reeds ringing the plunge pool!
	var wf_riparian: Array[Dictionary] = []
	var wf_anchors := PackedVector3Array()
	for rl_i in range(18):
		var ra: float = float(rl_i) * TAU / 18.0 + 0.14
		var rr: float = 10.6 + fmod(float(rl_i * 7), 4.0) * 0.55
		var rx: float = pool_cx + cos(ra) * rr
		var rz: float = pool_cz + sin(ra) * rr
		var ry: float = maxf(WorldHeightfield.sample_height(rx, rz), pool_y - 0.04)
		var lpos: Vector3 = _world_to_local(rx, ry, rz)
		var kind_s: String = "rock_lily" if (rl_i % 3 == 0) else ("fern" if (rl_i % 3 == 1) else "reed")
		wf_riparian.append({
			"local_pos": lpos,
			"world_pos": Vector3(rx, ry, rz),
			"kind": kind_s,
			"scale": 0.96 + fmod(float(rl_i * 11), 5.0) * 0.08,
			"yaw": ra * 1.9,
		})
		if rl_i % 3 == 0:
			wf_anchors.append(lpos + Vector3(0.0, 0.35, 0.0))
	# Extra foreground bankside reeds, ferns & rock lilies carpeting the plunge pool approach (0 extra DCs!)
	for fg_r in [
		[587.8, 106.8, "reed", 1.10], [589.6, 106.2, "fern", 1.15], [591.5, 105.6, "rock_lily", 1.08],
		[593.5, 105.8, "fern", 1.12], [595.4, 106.2, "reed", 1.06], [588.4, 109.2, "fern", 1.08],
		[590.2, 109.6, "rock_lily", 1.05], [592.8, 107.8, "reed", 0.96], [594.8, 109.8, "fern", 1.10],
		[597.2, 108.4, "rock_lily", 1.04],
	]:
		var frx: float = float(fg_r[0]); var frz: float = float(fg_r[1])
		var fry: float = WorldHeightfield.sample_height(frx, frz)
		wf_riparian.append({
			"local_pos": _world_to_local(frx, fry - 0.03, frz),
			"world_pos": Vector3(frx, fry - 0.03, frz),
			"kind": str(fg_r[2]),
			"scale": float(fg_r[3]),
			"yaw": frx * 1.3 + frz,
		})
	var wf_rip_mm: MultiMeshInstance3D = PainterlyMeadowRestorer.build_riparian_flora_multimesh(wf_riparian)
	wf_rip_mm.name = "WaterfallPoolRiparianFlora"
	root.add_child(wf_rip_mm)

	AmbientLifeVFX.spawn_particles(root, "SilverleafWaterfallMist", "waterfall_mist", _world_to_local(602.2, pool_y + 0.55, 117.2), Vector3(4.2, 1.1, 4.2), 28)
	var sl_bf: Node3D = PainterlyButterfliesRestorer.create_butterfly_flock(
		_world_to_local(588.0, pool_y + 0.55, 106.0), 18, 10.5, wf_anchors, "arch"
	)
	sl_bf.name = "SilverleafButterflies"
	root.add_child(sl_bf)
	var falls_swifts := PainterlyButterfliesRestorer.create_sea_swift_multi_orbit([
		[_world_to_local(590.0, pool_y + 4.2, 113.0), 6.4, -0.66, 5, 0.76]
	], "SilverleafSwifts")
	root.add_child(falls_swifts)
	_apply_actor_mobile_lod(falls_swifts, 82.0, false, 0.0)

	# Phase 5B Landmark Cluster 2 — 镜泉石桥与湿石雨桥 (Mirror-Spring Stone Arch Bridge at ~(560, 20.15, 92))
	WorldLandmarksPhase5B.build_silverleaf_stone_bridge(
		root,
		Vector3(float(chunk_coord.x) * CHUNK_SIZE, 0.0, float(chunk_coord.y) * CHUNK_SIZE)
	)

	# Lush silver-green broadleaf & sakura trees framing the waterfall grotto valley!
	var wf_broad: Array[Transform3D] = []
	var wf_cherry: Array[Transform3D] = []
	for t_pos in [
		[Vector2(578.0, 124.0), 1.38, false], [Vector2(586.0, 132.0), 1.48, false],
		[Vector2(616.0, 98.0), 1.35, false],  [Vector2(624.0, 106.0), 1.45, false],
		[Vector2(598.0, 94.0), 1.28, true],   [Vector2(572.0, 114.0), 1.30, true],
	]:
		var tp: Vector2 = t_pos[0]
		var ts: float = float(t_pos[1])
		var ty: float = WorldHeightfield.sample_height(tp.x, tp.y)
		var tf := Transform3D(Basis(Vector3.UP, tp.x * 0.3).scaled(Vector3(ts, ts, ts)), _world_to_local(tp.x, ty - 0.1, tp.y))
		if bool(t_pos[2]):
			wf_cherry.append(tf)
		else:
			wf_broad.append(tf)
	PainterlyCrowns.spawn_tree_multimesh(root, "WaterfallBroadleafs", "broadleaf", wf_broad, false, GeometryInstance3D.SHADOW_CASTING_SETTING_ON, 175.0, 15.0, 1)
	PainterlyCrowns.spawn_tree_multimesh(root, "WaterfallCherries", "cherry", wf_cherry, false, GeometryInstance3D.SHADOW_CASTING_SETTING_OFF, 175.0, 15.0, 1)

	# Enterable Waterfall Apothecary (Interior #8)
	var ay: float = WorldHeightfield.sample_height(574.0, 100.0)
	_spawn_cottages_batched(root, "WaterfallApothecary", [
		[_world_to_local(574.0, ay - 0.10, 100.0), 45.0, "waterfall-apothecary", "叠谷药草舍"],
	])

	var st22 := KnowledgeStation.new()
	st22.configure("station-2-2", "2.2", "2.2 卷积礁池观象台")
	st22.position = _world_to_local(578.0, WorldHeightfield.sample_height(578.0, 118.0), 118.0)
	root.add_child(st22)


# --- Region 3: Dusk Tide Coast & Tide Ruins (sector-deep) ---

func _build_deep_citadel_landmark() -> void:
	# Chunk (-4, -4): Castle #3 — 暮潮赤堡大厅 (ZERO wall-clipping!) + Twilight Lighthouse Tower + Dusk Watchtower (Interior #9)!
	var root := Node3D.new()
	root.name = "DeepCitadelLandmark"
	_active_detail_root.add_child(root)

	var castle := CastleHallBuilder.new()
	castle.name = "DeepCitadelHall"
	castle.configure_theme("deep", "暮潮赤堡大厅")
	castle.position = _world_to_local(-452.0, 13.5, -456.0)
	root.add_child(castle)

	# Towering Twilight Crimson Lighthouse overlooking the western dusk ocean
	var red_stone: Material = _get_solid_material(Color(0.68, 0.36, 0.28), 0.12, true, 0.65)
	var amber_glow: StandardMaterial3D = _make_glow_mat(Color(1.0, 0.68, 0.26), 4.0)
	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("DeepLighthouseColliders")
	var lp: Vector3 = _world_to_local(-478.0, WorldHeightfield.sample_height(-478.0, -448.0), -448.0)
	m.add_cylinder(lp + Vector3(0.0, 10.5, 0.0), 2.4, 3.4, 21.0, red_stone, 10, Vector3.ZERO, true)
	c.add_cylinder(lp + Vector3(0.0, 10.5, 0.0), 3.4, 21.0)
	m.add_sphere(lp + Vector3(0.0, 22.8, 0.0), 1.65, 2.8, amber_glow, 10, 6, false)
	m.commit_to(root, "DeepLighthouse")
	c.attach_to(root)

	# Enterable Dusk Watchtower Room (Interior #9)
	var wy: float = WorldHeightfield.sample_height(-472.0, -432.0)
	_spawn_cottages_batched(root, "DuskWatchtower", [
		[_world_to_local(-472.0, wy, -432.0), 125.0, "dusk-watchtower", "暮潮守望塔室"],
	])

	# New Overworld Sanctuary Stone Arch Portal #2 — 星穹天象台 (`starlight-observatory`) at (-486, h, -472)
	var obs_y: float = WorldHeightfield.sample_height(-486.0, -472.0)
	_build_sanctuary_archway(
		root,
		_world_to_local(-486.0, obs_y - 0.12, -472.0),
		"starlight-observatory",
		"星穹天象台入口",
		"星穹秘境 · 浑仪轨道与天球星阵",
		Color.html("#6ea8ff"),
		42.0
	)


func _build_tide_ruins_landmark() -> void:
	# Chunk (-4, -5): Phase 5A #15 Ticket #8 + Phase 5B Cluster 3 — Refined Sandstone Colonnade, Bronze Compass Dais & Crimson Sea-Arch!
	var root := Node3D.new()
	root.name = "TideRuinsLandmark"
	_active_detail_root.add_child(root)

	var p: Vector3 = _world_to_local(-510.0, WorldHeightfield.sample_height(-510.0, -520.0), -520.0)
	# Orient sculpted pointed sandstone portal facing SW approach toward Sea-Arch & camera!
	_build_sanctuary_archway(root, p, "tide-echo-ruins", "潮汐圣殿入口", "遗迹残响 · 终焉演武", Color(0.96, 0.74, 0.34), -48.0)

	# Dressed warm gilded sandstone + recessed tidal-court compass floor (unified shadow buckets!)
	var red_stone: Material = WorldLandmarksPhase5B._get_tidal_gold_mat(Color.html("#b4725a"), "sandstone")
	var red_trim: Material = _get_cut_stone_material(Color.html("#844b3c"), "wall", -9999.0)
	var bronze_ring: Material = WorldLandmarksPhase5B._get_tidal_gold_mat(Color.html("#987442"), "bronze")
	var m := MeshBatcher.StaticMeshMerger.new()
	var c := MeshBatcher.StaticColliderBatch.new("TideRuinsColliders")

	# 1:1 `PortalPaving.ts` / `tideCourt.ts` Stepped Circular Sandstone Dais + Concentric Bronze & Rune Mosaic (1 DC!)
	m.add_cylinder(p + Vector3(0.0, 0.14, 0.0), 17.5, 18.4, 0.34, red_trim, 24, Vector3.ZERO, true)
	var tide_plaza: MeshInstance3D = PainterlyPavingRestorer.build_flagstone_plaza(15.8, 2, 10.5, true, Color.html("#d8a484"))
	tide_plaza.name = "TideRuinsMosaicPlaza"
	tide_plaza.position = p + Vector3(0.0, 0.44, 0.0)
	root.add_child(tide_plaza)

	# 8 Sculpted Temple Colonnade Pillars (stepped plinth + dressed sandstone shaft + capital + chamfered architrave lintels!)
	var pillar_tops: Array[Vector3] = []
	for i in range(8):
		var ang: float = float(i) * TAU / 8.0
		var wx: float = -510.0 + cos(ang) * 14.5
		var wz: float = -520.0 + sin(ang) * 14.5
		var wy: float = WorldHeightfield.sample_height(wx, wz)
		var col_p: Vector3 = _world_to_local(wx, wy, wz)
		var h_col: float = 7.4 if (i == 2 or i == 5) else 9.0
		m.add_box(col_p + Vector3(0.0, 0.50, 0.0), Vector3(2.25, 1.0, 2.25), red_trim)
		m.add_cylinder(col_p + Vector3(0.0, 1.08, 0.0), 0.94, 1.06, 0.30, bronze_ring, 12, Vector3.ZERO, false)
		m.add_cylinder(col_p + Vector3(0.0, 1.1 + h_col * 0.5, 0.0), 0.70, 0.86, h_col, red_stone, 12, Vector3.ZERO, true)
		c.add_cylinder(col_p + Vector3(0.0, h_col * 0.5, 0.0), 0.95, h_col)
		m.add_box(col_p + Vector3(0.0, 1.1 + h_col + 0.35, 0.0), Vector3(2.30, 0.68, 2.30), red_trim)
		if h_col >= 8.5:
			m.add_cylinder(col_p + Vector3(0.0, 1.1 + h_col + 0.92, 0.0), 0.62, 0.34, 0.52, bronze_ring, 10, Vector3.ZERO, false)
		pillar_tops.append(col_p + Vector3(0.0, 1.1 + h_col + 0.40, 0.0))

	# Connecting dressed stone architrave lintels + bronze cornice moldings
	for pair in [[0, 1], [3, 4], [6, 7], [7, 0]]:
		var pa: Vector3 = pillar_tops[int(pair[0])]
		var pb: Vector3 = pillar_tops[int(pair[1])]
		var mid: Vector3 = (pa + pb) * 0.5
		var dvec: Vector3 = pb - pa
		var span: float = dvec.length()
		var yaw_d: float = rad_to_deg(atan2(dvec.x, dvec.z))
		m.add_box(mid + Vector3(0.0, 0.52, 0.0), Vector3(1.42, 1.05, span + 1.3), red_trim, Vector3(0.0, yaw_d, 0.0), true)
		m.add_box(mid + Vector3(0.0, 1.16, 0.0), Vector3(1.82, 0.28, span + 1.7), red_stone, Vector3(0.0, yaw_d, 0.0), true)
		m.add_box(mid + Vector3(0.0, 0.52, 0.0), Vector3(1.50, 0.14, span + 0.8), bronze_ring, Vector3(0.0, yaw_d, 0.0), false)

	m.commit_to(root, "TideRuinsStatic")
	c.attach_to(root)

	# Frame the eastern temple flank with modular stone castle arch merged to 1 MeshInstance3D!
	var arch_glb: MeshInstance3D = MeshBatcher.instantiate_glb_merged(
		"res://assets/models/kit_castle_arch.glb",
		"CastleArchMerged",
		GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
		180.0,
		16.0,
		1
	)
	if arch_glb != null:
		arch_glb.position = _world_to_local(-496.0, WorldHeightfield.sample_height(-496.0, -504.0), -504.0)
		arch_glb.rotation_degrees = Vector3(0.0, 40.0, 0.0)
		arch_glb.scale = Vector3(1.35, 1.35, 1.35)
		root.add_child(arch_glb)

	# Phase 5B Landmark Cluster 3 — 海崖石拱与潮汐圣殿前庭 (Crimson Sea-Arch, Obelisks, Spruce Pines & Coastal Mist!)
	WorldLandmarksPhase5B.build_dusktide_sea_arch_forecourt(
		root,
		Vector3(float(chunk_coord.x) * CHUNK_SIZE, 0.0, float(chunk_coord.y) * CHUNK_SIZE)
	)

	var ada := WorldNpc.new()
	ada.configure("npc-ada")
	ada.position = _world_to_local(-498.0, WorldHeightfield.sample_height(-498.0, -514.0), -514.0)
	root.add_child(ada)

	var st35 := KnowledgeStation.new()
	st35.configure("station-3-5", "3.5", "3.5 低秩残响祭坛")
	st35.position = _world_to_local(-496.0, WorldHeightfield.sample_height(-496.0, -530.0), -530.0)
	root.add_child(st35)


# ==============================================================================
# Ultra-Lightweight Horizon Silhouettes (1-2 Draw Calls per Major Landmark)
# ==============================================================================

static func has_distant_silhouette(coord: Vector2i) -> bool:
	return (
		coord == Vector2i(0, -1)
		or coord == Vector2i(0, -3)
		or coord == Vector2i(4, -1)
		or coord == Vector2i(-4, -4)
	)


func _build_distant_silhouette() -> void:
	if not has_distant_silhouette(chunk_coord):
		return
	_silhouette_root = Node3D.new()
	_silhouette_root.name = "LandmarkHLODSilhouette"
	add_child(_silhouette_root)

	var m := MeshBatcher.StaticMeshMerger.new()
	if chunk_coord == Vector2i(0, -1):
		var stone: Material = _get_solid_material(Color(0.84, 0.81, 0.74), 0.0, true, 0.5)
		var slate: Material = _get_solid_material(Color(0.22, 0.34, 0.54), 0.0, false, 0.5)
		var c: Vector3 = _world_to_local(42.0, 8.2, -32.0)
		m.add_box(c + Vector3(0.0, 6.0, 0.0), Vector3(28.0, 12.0, 36.0), stone, Vector3.ZERO, false)
		m.add_box(c + Vector3(0.0, 14.0, 0.0), Vector3(24.0, 5.0, 34.0), slate, Vector3.ZERO, false)
	elif chunk_coord == Vector2i(4, -1):
		var stone: Material = _get_solid_material(Color(0.80, 0.86, 0.80), 0.0, true, 0.5)
		var roof: Material = _get_solid_material(Color(0.18, 0.44, 0.38), 0.0, false, 0.5)
		var c: Vector3 = _world_to_local(568.0, 10.5, -72.0)
		m.add_box(c + Vector3(0.0, 6.0, 0.0), Vector3(28.0, 12.0, 36.0), stone, Vector3.ZERO, false)
		m.add_box(c + Vector3(0.0, 14.0, 0.0), Vector3(24.0, 5.0, 34.0), roof, Vector3.ZERO, false)
	elif chunk_coord == Vector2i(-4, -4):
		var stone: Material = _get_solid_material(Color(0.76, 0.54, 0.44), 0.0, true, 0.5)
		var roof: Material = _get_solid_material(Color(0.32, 0.20, 0.34), 0.0, false, 0.5)
		var c: Vector3 = _world_to_local(-452.0, 13.5, -456.0)
		m.add_box(c + Vector3(0.0, 6.0, 0.0), Vector3(28.0, 12.0, 36.0), stone, Vector3.ZERO, false)
		m.add_box(c + Vector3(0.0, 14.0, 0.0), Vector3(24.0, 5.0, 34.0), roof, Vector3.ZERO, false)
	elif chunk_coord == Vector2i(0, -3):
		var marble: Material = _get_solid_material(Color(0.95, 0.92, 0.86), 0.0, true, 0.5)
		var cloud_mat: Material = PainterlyMaterialFactory.create_cloud_bank_material()
		var gold_mat: Material = _get_solid_material(Color(0.95, 0.80, 0.42), 0.0, false, 0.5)
		var c: Vector3 = _world_to_local(120.0, 115.0, -320.0)
		m.add_cylinder(c + Vector3(0.0, -6.5, 0.0), 24.0, 6.0, 14.0, marble, 10, Vector3.ZERO, false)
		m.add_cylinder(c + Vector3(0.0, 12.0, 0.0), 0.8, 5.0, 24.0, gold_mat, 8, Vector3.ZERO, false)
		for offset in [Vector3(-18.0, -10.0, 6.0), Vector3(17.0, -9.0, -5.0), Vector3(0.0, -12.0, 14.0)]:
			WindSkyline.add_bank(m, c + offset, 12.0, 10.0, cloud_mat)
	m.commit_to(_silhouette_root, "HLODSilhouette")
