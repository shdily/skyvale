class_name WorldStreamer
extends Node3D
## 4-ring open-world Chunk Streaming runtime (2048m x 2048m, scalable to 4km+).
## Phase 2 Draw-Call-Slashed Architecture:
##   - Ring 0 (Active, 3x3): Individual WorldChunk nodes with 32x32 terrain + Jolt ConcavePolygonShape3D
##     + GPU MultiMesh grass/flowers/trees/rocks + merged landmarks.
##   - Ring 1 (Mid): ALL ~16 Mid terrain chunks merged into ONE MidTerrainRing MeshInstance3D (1 DC, no shadow!).
##   - Ring 2 (HLOD): ALL ~56-96 HLOD terrain chunks merged into ONE HlodTerrainRing MeshInstance3D (1 DC, no shadow!).
##   - Automatically hides overworld while inside Sanctuaries or Interiors -> ZERO wasted underground draw calls!

signal floating_origin_shifted(shift_delta: Vector3)

@export var chunk_size: float = 128.0
@export var active_radius: int = 1
@export var mid_radius: int = 2
@export var hlod_radius: int = 5
@export var floating_origin_threshold: float = 2048.0
@export var water_level: float = 0.0

var tracked_target: Node3D = null
var reflection_rig: PlanarReflectionRig = null
var floating_origin_offset: Vector3 = Vector3.ZERO

var _chunks_root: Node3D = null
var _global_ocean: MeshInstance3D = null
var _mid_ring_mesh: MeshInstance3D = null
var _hlod_ring_mesh: MeshInstance3D = null
var _ring_foliage_root: Node3D = null
var _foliage_ring_dirty: bool = false
var _outer_groves: Dictionary = {}
var _overworld_visible: bool = true

var _loaded_chunks: Dictionary = {}        # Vector2i -> WorldChunk (Active + silhouette chunks)
var _chunk_lod_state: Dictionary = {}      # Vector2i -> int (tracks ALL active/mid/hlod chunks for get_stats!)
var _mid_array_cache: Dictionary = {}      # Vector2i -> Dictionary (cached 12x12 world-space terrain arrays)
var _hlod_array_cache: Dictionary = {}     # Vector2i -> Dictionary (cached 6x6 world-space terrain arrays)
var _mid_ring_dirty: bool = false
var _hlod_ring_dirty: bool = false

var _upgrade_queue: Array[Dictionary] = []
var _current_chunk := Vector2i(99999, 99999)
var _current_region_id: String = ""
var _grid_min := Vector2i(-8, -8)
var _grid_max := Vector2i(7, 7)
var _clamp_to_manifest_grid: bool = false


func _ws() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null


func _gm() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("GraphicsManager") if (tree != null and tree.root != null) else null


func _gd() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("GameData") if (tree != null and tree.root != null) else null


func _ready() -> void:
	_load_manifest_settings()
	_chunks_root = Node3D.new()
	_chunks_root.name = "StreamedChunks"
	add_child(_chunks_root)

	_mid_ring_mesh = MeshInstance3D.new()
	_mid_ring_mesh.name = "MergedMidTerrainRing"
	_mid_ring_mesh.material_override = WorldChunk.get_shared_terrain_material()
	_mid_ring_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_chunks_root.add_child(_mid_ring_mesh)

	_hlod_ring_mesh = MeshInstance3D.new()
	_hlod_ring_mesh.name = "MergedHlodTerrainRing"
	_hlod_ring_mesh.material_override = WorldChunk.get_shared_terrain_material()
	_hlod_ring_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_chunks_root.add_child(_hlod_ring_mesh)

	_ring_foliage_root = Node3D.new()
	_ring_foliage_root.name = "MergedActiveRingFoliage"
	_chunks_root.add_child(_ring_foliage_root)

	_build_global_ocean()

	var gm: Node = _gm()
	if gm != null:
		_apply_graphics_radii(gm.call("get_config") as Dictionary)
		if not gm.is_connected("tier_changed", _on_graphics_tier_changed):
			gm.connect("tier_changed", _on_graphics_tier_changed)


func _load_manifest_settings() -> void:
	var gd: Node = _gd()
	if gd == null:
		return
	var wm: Dictionary = gd.get("world_manifest") as Dictionary
	if wm.is_empty():
		return
	chunk_size = float(wm.get("chunk_size", chunk_size))
	active_radius = int(wm.get("active_radius_chunks", active_radius))
	mid_radius = int(wm.get("mid_radius_chunks", mid_radius))
	hlod_radius = int(wm.get("hlod_radius_chunks", hlod_radius))
	floating_origin_threshold = float(wm.get("floating_origin_threshold", floating_origin_threshold))
	water_level = float(wm.get("water_level", water_level))
	var gmin: Variant = wm.get("grid_min")
	if gmin is Array and (gmin as Array).size() == 2:
		_grid_min = Vector2i(int(gmin[0]), int(gmin[1]))
	var gmax: Variant = wm.get("grid_max")
	if gmax is Array and (gmax as Array).size() == 2:
		_grid_max = Vector2i(int(gmax[0]), int(gmax[1]))


func _on_graphics_tier_changed(_tier: int) -> void:
	var gm: Node = _gm()
	if gm != null:
		_apply_graphics_radii(gm.call("get_config") as Dictionary)
		_foliage_ring_dirty = true
		if tracked_target != null:
			_refresh_streaming_plan(_world_to_chunk(tracked_target.global_position))


func _apply_graphics_radii(cfg: Dictionary) -> void:
	var gm := _gm()
	var tier := clampi(int(gm.get("current_tier")),0,2) if gm != null else 2
	var distance_m := float(cfg.get("grass_max_dist",100.0))
	if tier != _stream_tier or not is_equal_approx(distance_m,_stream_grass_distance):
		_ready_tiles.clear()
		_stream_tier = tier
		_stream_grass_distance = distance_m
	active_radius = int(cfg.get("active_chunk_radius", active_radius))
	mid_radius = int(cfg.get("mid_chunk_radius", mid_radius))
	hlod_radius = int(cfg.get("hlod_chunk_radius", hlod_radius))


func set_tracked_target(node: Node3D) -> void:
	tracked_target = node


func set_planar_reflection_rig(rig: PlanarReflectionRig) -> void:
	reflection_rig = rig
	for coord in _loaded_chunks:
		var ch: WorldChunk = _loaded_chunks[coord]
		if is_instance_valid(ch):
			ch.reflection_rig = rig


func set_overworld_visible(vis: bool) -> void:
	if _overworld_visible == vis:
		return
	_overworld_visible = vis
	if _chunks_root != null:
		_chunks_root.visible = vis
	if _global_ocean != null:
		_global_ocean.visible = vis


func _build_global_ocean() -> void:
	_global_ocean = MeshInstance3D.new()
	_global_ocean.name = "GlobalStylizedOcean"
	var plane := PlaneMesh.new()
	plane.size = Vector2(2800.0, 2800.0)
	plane.subdivide_width = 12
	plane.subdivide_depth = 12
	_global_ocean.mesh = plane

	var mat: Material = null
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		var res: Resource = load("res://shaders/PainterlyMaterialFactory.gd")
		if res is GDScript:
			for m in (res as GDScript).get_script_method_list():
				if str(m.get("name", "")) == "create_water_material":
					var out: Variant = res.call("create_water_material", false)
					if out is Material:
						mat = out as Material
					break
	if mat == null:
		var fallback := StandardMaterial3D.new()
		fallback.albedo_color = Color(0.11, 0.44, 0.68, 0.90)
		fallback.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		fallback.roughness = 0.24
		fallback.metallic = 0.14
		mat = fallback

	_global_ocean.material_override = mat
	# Slightly below y = 0.0 (-0.04) so Harbor K01 high-detail plane at y = 0.0 never z-fights!
	_global_ocean.position = Vector3(0.0, water_level - 0.04, 0.0)
	_global_ocean.layers = 2
	_global_ocean.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_global_ocean)


func _world_to_chunk(world_pos: Vector3) -> Vector2i:
	return Vector2i(int(floor(world_pos.x / chunk_size)), int(floor(world_pos.z / chunk_size)))


func _desired_lod_for_dist(chebyshev_dist: int) -> int:
	if chebyshev_dist <= active_radius:
		return WorldChunk.LODLevel.LOD_ACTIVE
	if chebyshev_dist <= mid_radius:
		return WorldChunk.LODLevel.LOD_MID
	if chebyshev_dist <= hlod_radius:
		return WorldChunk.LODLevel.LOD_HLOD
	return WorldChunk.LODLevel.LOD_UNLOADED


func warmup_around(world_pos: Vector3) -> void:
	## Synchronous warm burst on initial spawn or fast-travel teleport:
	## Immediately builds Active Ring (3x3) + Merged Mid Ring + Merged HLOD Ring so frame 1 is 100% crisp!
	var center: Vector2i = _world_to_chunk(world_pos)
	_current_chunk = center
	_sync_ocean_to_chunk(center)
	_update_region_state(world_pos)

	var ws: Node = _ws()
	if ws != null:
		ws.set("current_chunk", center)
		ws.emit_signal("player_chunk_changed", center)

	_refresh_streaming_plan(center)

	for job in _upgrade_queue:
		_execute_chunk_job(job["coord"], int(job["lod"]))
	_upgrade_queue.clear()
	_flush_merged_rings()
	var gm: Node = _gm()
	if gm != null and gm.has_method("reset_drs_for_transition"):
		gm.call("reset_drs_for_transition", 25)


# Only CPU arrays leave the worker. Scene nodes, MultiMesh resources and
# Jolt shapes are owned and committed by the main thread.
class TileBake extends RefCounted:
	var task_id := -1
	var coord: Vector2i
	var lod: int
	var tier: int
	var grass_range: float
	var data := {}

	func run() -> void:
		if lod == WorldChunk.LODLevel.LOD_ACTIVE:
			var terrain := WorldChunk.build_terrain_mesh_arrays(coord,WorldChunk.ACTIVE_GRID,false,false,true)
			var density: String = ["low","medium","high"][tier]
			var stops := WorldChunk.TRAIL_STOPS.anchors(coord)
			data = {"terrain":terrain,"field":WorldChunk.bake_meadow(coord,density,grass_range,terrain.v,stops)}
		else:
			var grid := WorldChunk.MID_GRID if lod == WorldChunk.LODLevel.LOD_MID else WorldChunk.HLOD_GRID
			data = WorldChunk.build_terrain_mesh_arrays(coord,grid,true,true,false)


var _working: Dictionary = {}
var _ready_tiles: Dictionary = {}
var _stream_tier := 2
var _stream_grass_distance := 100.0


func _exit_tree() -> void:
	for ticket: TileBake in _working.values():
		WorkerThreadPool.wait_for_task_completion(ticket.task_id)
	_working.clear()
	_ready_tiles.clear()


func _collect_tiles() -> void:
	for key: Vector3i in _working.keys():
		var ticket: TileBake = _working[key]
		if not WorkerThreadPool.is_task_completed(ticket.task_id):
			continue
		WorkerThreadPool.wait_for_task_completion(ticket.task_id)
		_working.erase(key)
		if ticket.lod == WorldChunk.LODLevel.LOD_ACTIVE:
			if ticket.tier == _stream_tier and is_equal_approx(ticket.grass_range,_stream_grass_distance):
				_ready_tiles[ticket.coord] = ticket.data
				# Bounded return-trip cache. Only immutable CPU rows are shared.
				if _ready_tiles.size() > 10:
					_ready_tiles.erase(_ready_tiles.keys()[0])
		elif ticket.lod == WorldChunk.LODLevel.LOD_MID:
			_mid_array_cache[ticket.coord] = ticket.data
		else:
			_hlod_array_cache[ticket.coord] = ticket.data


func _request_tiles() -> void:
	for job in _upgrade_queue:
		if _working.size() >= 3:
			return
		var c: Vector2i = job.coord
		var lod: int = job.lod
		var key := Vector3i(c.x,c.y,lod)
		if _working.has(key) or _tile_ready(c,lod):
			continue
		var ticket := TileBake.new()
		ticket.coord = c
		ticket.lod = lod
		ticket.tier = _stream_tier
		ticket.grass_range = _stream_grass_distance
		ticket.task_id = WorkerThreadPool.add_task(ticket.run,false,"Overworld terrain and meadow")
		_working[key] = ticket


func _tile_ready(c: Vector2i,lod: int) -> bool:
	if lod == WorldChunk.LODLevel.LOD_ACTIVE:
		return _ready_tiles.has(c)
	return _mid_array_cache.has(c) if lod == WorldChunk.LODLevel.LOD_MID else _hlod_array_cache.has(c)


func _commit_ready_tiles() -> void:
	# Never remove the previous LOD before its replacement is available.
	# Active geometry carries collision, so give it a separate upload frame.
	for i in 4:
		if _upgrade_queue.is_empty():
			break
		var job: Dictionary = _upgrade_queue.front()
		var c: Vector2i = job.coord
		var lod: int = job.lod
		if not _tile_ready(c,lod):
			break
		_upgrade_queue.pop_front()
		if lod == WorldChunk.LODLevel.LOD_ACTIVE:
			_execute_chunk_job(c,lod,_ready_tiles[c])
			break
		_execute_chunk_job(c,lod)


func _process(_delta: float) -> void:
	var ws: Node = _ws()
	var in_sanc: bool = ws != null and str(ws.get("in_sanctuary_id")) != ""
	if in_sanc:
		set_overworld_visible(false)
		return
	elif not _overworld_visible:
		# Check if an InteriorCellManager is currently holding overworld hidden
		var interior_active: bool = false
		for mgr in get_tree().get_nodes_in_group("interior_cell_manager"):
			if mgr.has_method("is_active") and bool(mgr.call("is_active")):
				interior_active = true
				break
		if not interior_active:
			set_overworld_visible(true)

	var focus_pos: Vector3 = Vector3.ZERO
	if tracked_target != null and is_instance_valid(tracked_target):
		focus_pos = tracked_target.global_position
	elif ws != null:
		focus_pos = ws.get("player_position") as Vector3

	var horiz_len: float = Vector2(focus_pos.x, focus_pos.z).length()
	if floating_origin_threshold > 0.0 and horiz_len > floating_origin_threshold:
		_apply_floating_origin_shift(focus_pos)

	var chunk_coord: Vector2i = _world_to_chunk(focus_pos)
	if chunk_coord != _current_chunk:
		_current_chunk = chunk_coord
		_sync_ocean_to_chunk(chunk_coord)
		if ws != null:
			ws.set("current_chunk", chunk_coord)
			ws.emit_signal("player_chunk_changed", chunk_coord)
		_refresh_streaming_plan(chunk_coord)

	_update_region_state(focus_pos)

	if not _working.is_empty():
		_collect_tiles()
	if not _upgrade_queue.is_empty():
		_request_tiles()
		_commit_ready_tiles()
	if _mid_ring_dirty or _hlod_ring_dirty or _foliage_ring_dirty:
		_flush_merged_rings()


func _sync_ocean_to_chunk(center: Vector2i) -> void:
	if _global_ocean != null:
		_global_ocean.position = Vector3(float(center.x) * chunk_size, water_level - 0.04, float(center.y) * chunk_size)


func _update_region_state(world_pos: Vector3) -> void:
	var biome: String = WorldHeightfield.sample_biome_3d(world_pos)
	if biome == _current_region_id:
		return
	_current_region_id = biome
	var region_name: String = biome
	var gd: Node = _gd()
	if gd != null:
		var r_def: Dictionary = gd.call("get_region", biome) as Dictionary
		if not r_def.is_empty():
			region_name = str(r_def.get("name", biome))
	var ws: Node = _ws()
	if ws != null:
		ws.set("current_region_id", biome)
		ws.emit_signal("region_changed", biome, region_name)


func _refresh_streaming_plan(center: Vector2i) -> void:
	var needed: Dictionary = {}
	for dz in range(-hlod_radius, hlod_radius + 1):
		for dx in range(-hlod_radius, hlod_radius + 1):
			var c := Vector2i(center.x + dx, center.y + dz)
			if _clamp_to_manifest_grid:
				if c.x < _grid_min.x or c.x > _grid_max.x or c.y < _grid_min.y or c.y > _grid_max.y:
					continue
			var cheb: int = maxi(absi(dx), absi(dz))
			needed[c] = _desired_lod_for_dist(cheb)

	# 1. Unload chunks outside HLOD ring immediately
	var to_unload: Array[Vector2i] = []
	for coord in _chunk_lod_state:
		if not needed.has(coord):
			to_unload.append(coord)
	for coord in to_unload:
		var old_lod: int = int(_chunk_lod_state[coord])
		_chunk_lod_state.erase(coord)
		if old_lod == WorldChunk.LODLevel.LOD_ACTIVE:
			_foliage_ring_dirty = true
		elif old_lod == WorldChunk.LODLevel.LOD_MID:
			_mid_ring_dirty = true
		elif old_lod == WorldChunk.LODLevel.LOD_HLOD:
			_hlod_ring_dirty = true
		var ch: WorldChunk = _loaded_chunks.get(coord, null)
		if ch != null:
			_loaded_chunks.erase(coord)
			if is_instance_valid(ch):
				ch.queue_free()

	# 2. Build priority-sorted upgrade/downgrade queue (Active chunks first!)
	_upgrade_queue.clear()
	for coord in needed:
		var target_lod: int = int(needed[coord])
		if _chunk_lod_state.has(coord) and int(_chunk_lod_state[coord]) == target_lod:
			continue
		var diff: Vector2i = coord - center
		var dist_sq: int = diff.x * diff.x + diff.y * diff.y
		_upgrade_queue.append({
			"coord": coord,
			"lod": target_lod,
			"dist_sq": dist_sq,
		})

	_upgrade_queue.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		if int(a["lod"]) != int(b["lod"]):
			return int(a["lod"]) < int(b["lod"])
		return int(a["dist_sq"]) < int(b["dist_sq"])
	)


func _execute_chunk_job(coord: Vector2i, target_lod: int, prepared: Dictionary = {}) -> void:
	var prev_lod: int = int(_chunk_lod_state.get(coord, WorldChunk.LODLevel.LOD_UNLOADED))
	_chunk_lod_state[coord] = target_lod

	if prev_lod == WorldChunk.LODLevel.LOD_ACTIVE or target_lod == WorldChunk.LODLevel.LOD_ACTIVE:
		_foliage_ring_dirty = true
	if prev_lod == WorldChunk.LODLevel.LOD_MID or target_lod == WorldChunk.LODLevel.LOD_MID:
		_mid_ring_dirty = true
	if prev_lod == WorldChunk.LODLevel.LOD_HLOD or target_lod == WorldChunk.LODLevel.LOD_HLOD:
		_hlod_ring_dirty = true

	var needs_node: bool = (target_lod == WorldChunk.LODLevel.LOD_ACTIVE) or WorldChunk.has_distant_silhouette(coord)
	var ch: WorldChunk = _loaded_chunks.get(coord, null)

	if needs_node:
		if ch == null or not is_instance_valid(ch):
			ch = WorldChunk.new()
			ch.managed_foliage_ring = true
			ch.initialize(coord, reflection_rig)
			_chunks_root.add_child(ch)
			_loaded_chunks[coord] = ch
		ch.set_lod(target_lod, target_lod == WorldChunk.LODLevel.LOD_ACTIVE,prepared)
	else:
		if ch != null:
			_loaded_chunks.erase(coord)
			if is_instance_valid(ch):
				ch.queue_free()


func _flush_merged_rings() -> void:
	if _mid_ring_dirty:
		_mid_ring_dirty = false
		_rebuild_merged_ring(_mid_ring_mesh, WorldChunk.LODLevel.LOD_MID, WorldChunk.MID_GRID, _mid_array_cache)
	if _hlod_ring_dirty:
		_hlod_ring_dirty = false
		_rebuild_merged_ring(_hlod_ring_mesh, WorldChunk.LODLevel.LOD_HLOD, WorldChunk.HLOD_GRID, _hlod_array_cache)
	if _foliage_ring_dirty:
		# Keep the last complete forest live until all tree-bearing tiles
		# have committed. A turn at the seam can replace the plan mid-load.
		for job in _upgrade_queue:
			if job.lod == WorldChunk.LODLevel.LOD_ACTIVE or _chunk_lod_state.get(job.coord,-1) == WorldChunk.LODLevel.LOD_ACTIVE:
				return
		_foliage_ring_dirty = false
		_rebuild_active_foliage_ring()


func _rebuild_active_foliage_ring() -> void:
	# Persistent camera-culled batches survive streaming. The outer belt
	# supplies the same trees on both sides of every active-ring boundary.
	if _ring_foliage_root == null:
		return
	var previous_rocks := _ring_foliage_root.get_node_or_null("RingBiomeRocks")
	if previous_rocks != null:
		_ring_foliage_root.remove_child(previous_rocks)
		previous_rocks.queue_free()
	var gm := _gm()
	var tier := int(gm.get("current_tier")) if gm != null else 2
	var distance_limit: float = [135.0,175.0,220.0][clampi(tier,0,2)]
	var rock_fade: float = [68.0,92.0,120.0][clampi(tier,0,2)]
	var trees := {"broadleaf": [] as Array[Transform3D], "pine": [] as Array[Transform3D], "cherry": [] as Array[Transform3D]}
	var all_rocks: Array[Transform3D] = []
	var next_outer := {}
	for coord: Vector2i in _chunk_lod_state:
		var diff := (coord - _current_chunk).abs()
		if maxi(diff.x,diff.y) > active_radius + 1:
			continue
		var grove: Dictionary
		if _chunk_lod_state[coord] == WorldChunk.LODLevel.LOD_ACTIVE:
			var ch: WorldChunk = _loaded_chunks[coord]
			grove = ch.world_tree_transforms
			all_rocks.append_array(ch.world_rock_transforms)
		else:
			grove = _outer_groves[coord] if _outer_groves.has(coord) else WorldChunk.grove_layout(coord)
			next_outer[coord] = grove
		for kind in trees:
			trees[kind].append_array(grove[kind])
	_outer_groves = next_outer
	for kind in trees:
		PainterlyCrowns.spawn_crown_ring(_ring_foliage_root,kind,trees[kind],tier>=2,distance_limit)
	if not all_rocks.is_empty():
		MeshBatcher.spawn_mesh_multimesh_batch(
			_ring_foliage_root,
			"RingBiomeRocks",
			WorldChunk._get_rock_mesh(),
			WorldChunk._get_rock_material(),
			all_rocks,
			GeometryInstance3D.SHADOW_CASTING_SETTING_OFF,
			rock_fade,
			15.0,
			WorldChunk.CLUTTER_VISUAL_LAYER
		)


func _rebuild_merged_ring(target_mi: MeshInstance3D, lod_level: int, grid_n: int, cache: Dictionary) -> void:
	if target_mi == null:
		return
	var coords: Array[Vector2i] = []
	for coord in _chunk_lod_state:
		if int(_chunk_lod_state[coord]) == lod_level:
			coords.append(coord)

	if coords.is_empty():
		target_mi.mesh = null
		return

	# A full eviction would rebuild the entire visible ring synchronously.
	# Keep resident tiles and precomputed replacements during long trips.
	if cache.size() > 260:
		for key: Vector2i in cache.keys():
			var offset := (key - _current_chunk).abs()
			if maxi(offset.x, offset.y) > hlod_radius + 1:
				cache.erase(key)

	var total_i: int = 0
	var parts: Array[Dictionary] = []
	for c in coords:
		var part: Dictionary
		if cache.has(c):
			part = cache[c] as Dictionary
		else:
			part = WorldChunk.build_terrain_mesh_arrays(c, grid_n, true, true, false)
			cache[c] = part
		parts.append(part)
		total_i += (part["idx"] as PackedInt32Array).size()

	var merged_v := PackedVector3Array()
	var merged_n := PackedVector3Array()
	var merged_c := PackedColorArray()
	var merged_uv := PackedVector2Array()
	var merged_idx := PackedInt32Array()
	merged_idx.resize(total_i)

	var v_off: int = 0
	var i_off: int = 0
	for part in parts:
		var pv: PackedVector3Array = part["v"]
		var pn: PackedVector3Array = part["n"]
		var pc: PackedColorArray = part["c"]
		var puv: PackedVector2Array = part["uv"]
		var pi: PackedInt32Array = part["idx"]
		var vlen: int = pv.size()
		var ilen: int = pi.size()
		merged_v.append_array(pv)
		merged_n.append_array(pn)
		merged_c.append_array(pc)
		merged_uv.append_array(puv)
		for k in range(ilen):
			merged_idx[i_off + k] = v_off + pi[k]
		v_off += vlen
		i_off += ilen

	var arrays: Array = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = merged_v
	arrays[Mesh.ARRAY_NORMAL] = merged_n
	arrays[Mesh.ARRAY_COLOR] = merged_c
	arrays[Mesh.ARRAY_TEX_UV] = merged_uv
	arrays[Mesh.ARRAY_INDEX] = merged_idx

	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	target_mi.mesh = mesh


func _apply_floating_origin_shift(focus_pos: Vector3) -> void:
	var shift_x: float = floor(focus_pos.x / chunk_size) * chunk_size
	var shift_z: float = floor(focus_pos.z / chunk_size) * chunk_size
	if is_zero_approx(shift_x) and is_zero_approx(shift_z):
		return
	var shift := Vector3(shift_x, 0.0, shift_z)
	floating_origin_offset += shift
	floating_origin_shifted.emit(shift)


func get_stats() -> Dictionary:
	var active_c: int = 0
	var mid_c: int = 0
	var hlod_c: int = 0
	for coord in _chunk_lod_state:
		match int(_chunk_lod_state[coord]):
			WorldChunk.LODLevel.LOD_ACTIVE:
				active_c += 1
			WorldChunk.LODLevel.LOD_MID:
				mid_c += 1
			WorldChunk.LODLevel.LOD_HLOD:
				hlod_c += 1
	return {
		"active_chunks": active_c,
		"mid_chunks": mid_c,
		"hlod_chunks": hlod_c,
		"pending_queue": _upgrade_queue.size(),
		"current_chunk": _current_chunk,
	}
