class_name PlanarReflectionRig
extends Node3D
## Mobile-safe K01 water planar reflection SubViewport + mirrored Camera3D.
## Automatically runs at 0.5x resolution in GraphicsManager.Tier.HIGH and disables
## completely (UPDATE_DISABLED, zero GPU cost) in Tier.LOW & Tier.MEDIUM.

@export var water_level: float = 0.0
@export var water_visual_layer_bit: int = 2  # Visual layer bit excluded from reflection camera (1-indexed -> bitmask 1<<1)
@export var clutter_visual_layer_bit: int = 3  # Tiny grass/flowers/pebbles layer excluded from reflection pass for mobile perf!

var _reflection_viewport: SubViewport = null
var _reflection_camera: Camera3D = null
var _main_camera: Camera3D = null
var _bound_materials: Array[ShaderMaterial] = []
var _enabled: bool = false
var _reflection_scale: float = 0.5
var _override_water_level: float = NAN
var _lunar_pool := false

# --- LOCAL POOL REFLECTION (PainterlyReflectedPool) -----------------------------
# Additive subsystem: dedicated half-resolution mirrored SubViewports for small inland
# pools (grotto lagoon etc.). The K01 main harbor reflection path above is NEVER touched;
# each local pool renders on a reduced cadence and only while the camera is in range,
# releasing the whole render target on cell exit.
var _local_pools: Array[Dictionary] = []
var _local_frame: int = 0
var _local_enabled: bool = false

# --- HarborWaterSystem hooks (appended; all defaults preserve the K01 path) ---
## Seconds between reflection refreshes. 0.0 = every frame (legacy K01 behaviour).
## HarborWaterSystem raises this to 1/12 s to honour the mobile reflection budget.
var _refresh_interval: float = 0.0
var _refresh_accum: float = 0.0
## Local (windowed) reflection: when > 0.0 the mirror camera renders only when the
## main camera is within this many metres of `local_center`, and the viewport drops
## to `local_scale` of the screen. 0.0 = disabled (legacy K01 behaviour).
var _local_radius: float = 0.0
var _local_scale: float = 0.35
var _local_center: Vector3 = Vector3.ZERO
## Optional conservative mirror-depth bound (HarborReflectionDepth equivalent):
## ray-walk steps available to the water shader for shallow-water depth fading.
var _depth_tile_size: int = 8


func _gm() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("GraphicsManager") if (tree != null and tree.root != null) else null


func _ws() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("WorldState") if (tree != null and tree.root != null) else null


func _ready() -> void:
	_setup_subviewport()
	var gm: Node = _gm()
	if gm != null:
		if not gm.is_connected("tier_changed", _on_tier_changed):
			gm.connect("tier_changed", _on_tier_changed)
		_apply_tier_config(gm.call("get_config") as Dictionary)
	else:
		_set_reflection_enabled(false, 0.5)


func _setup_subviewport() -> void:
	_reflection_viewport = SubViewport.new()
	_reflection_viewport.name = "K01PlanarReflectionViewport"
	_reflection_viewport.own_world_3d = false
	_reflection_viewport.size = Vector2i(640, 360)
	_reflection_viewport.msaa_3d = Viewport.MSAA_DISABLED
	_reflection_viewport.use_debanding = false
	_reflection_viewport.transparent_bg = false
	_reflection_viewport.handle_input_locally = false
	_reflection_viewport.gui_disable_input = true
	_reflection_viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED
	add_child(_reflection_viewport)

	_reflection_camera = Camera3D.new()
	_reflection_camera.name = "MirroredReflectionCamera"
	_reflection_camera.current = true
	# Exclude water layer (bit 2), tiny clutter (bit 3), and bit 19 (layer 20 = PainterlyTonePost fullscreen quad)
	# so PlanarReflectionRig NEVER double-tonemaps or gets occluded by post-process quads!
	var exclude_mask: int = (1 << (water_visual_layer_bit - 1)) | (1 << (clutter_visual_layer_bit - 1)) | (1 << 19)
	_reflection_camera.cull_mask = 0xFFFFF & ~exclude_mask
	_reflection_viewport.add_child(_reflection_camera)


func set_main_camera(cam: Camera3D) -> void:
	_main_camera = cam


func get_reflection_texture() -> ViewportTexture:
	if _reflection_viewport != null:
		return _reflection_viewport.get_texture()
	return null


func is_reflection_enabled() -> bool:
	return _enabled


func set_water_level_override(level_y: float, lunar := false) -> void:
	_override_water_level = level_y
	if _lunar_pool != lunar:
		_lunar_pool = lunar
		var gm := _gm()
		if gm:
			_apply_tier_config(gm.call("get_config") as Dictionary)


func clear_water_level_override() -> void:
	set_water_level_override(NAN)


func bind_water_material(mat: Material) -> void:
	if not (mat is ShaderMaterial):
		return
	var sm: ShaderMaterial = mat as ShaderMaterial
	if not _bound_materials.has(sm):
		_bound_materials.append(sm)
	_sync_material_uniforms(sm)


func unbind_water_material(mat: Material) -> void:
	if mat is ShaderMaterial:
		_bound_materials.erase(mat as ShaderMaterial)


func _on_tier_changed(_new_tier: int) -> void:
	var gm: Node = _gm()
	if gm != null:
		_apply_tier_config(gm.call("get_config") as Dictionary)


func _apply_tier_config(cfg: Dictionary) -> void:
	var allow_refl: bool = bool(cfg.get("planar_reflection", false))
	var scale_val: float = float(cfg.get("reflection_scale", 0.5))
	# Medium borrows the same target at 0.35 scale only while in the lunar cell.
	var gm := _gm()
	var lunar_medium := _lunar_pool and gm != null and int(gm.get("current_tier")) == 1
	_set_reflection_enabled(allow_refl or lunar_medium, scale_val)
	# Local pool reflections follow the same tier gate (additive; main path untouched).
	_local_enabled = allow_refl


func _set_reflection_enabled(enable: bool, scale_val: float) -> void:
	_enabled = enable
	_reflection_scale = clampf(scale_val, 0.25, 0.75)
	if _reflection_viewport != null:
		_reflection_viewport.render_target_update_mode = (
			SubViewport.UPDATE_ALWAYS if _enabled else SubViewport.UPDATE_DISABLED
		)
	# UPDATE_DISABLED alone retains the last full-resolution color/depth targets.
	# Keep the texture RID bound, restore its normal size before High renders again.
	if not _enabled and _reflection_viewport != null:
		_reflection_viewport.size = Vector2i(2, 2)
	_update_viewport_size()
	for sm in _bound_materials:
		if is_instance_valid(sm):
			_sync_material_uniforms(sm)


func _sync_material_uniforms(sm: ShaderMaterial) -> void:
	if _reflection_viewport != null:
		sm.set_shader_parameter("reflection_tex", _reflection_viewport.get_texture())
	sm.set_shader_parameter("use_planar_reflection", _enabled)
	# Matches exact right-handed mirrored camera basis (X', Y', Z') -> SCREEN_UV.y aligned, X flipped!
	sm.set_shader_parameter("reflection_flip_x", true)


func _update_viewport_size() -> void:
	if _reflection_viewport == null or not _enabled:
		return
	var root_vp: Viewport = get_viewport()
	if root_vp == null:
		return
	var vp_size: Vector2i = root_vp.get_visible_rect().size
	if vp_size.x <= 0 or vp_size.y <= 0:
		return
	# Local windowed mode shrinks the mirror target further (HarborWaterSystem).
	var scale_used: float = _reflection_scale
	if _local_radius > 0.0 and not _lunar_pool:
		scale_used = minf(_reflection_scale, _local_scale)
	var target_w: int = clampi(int(round(float(vp_size.x) * scale_used)), 160, 960)
	var target_h: int = clampi(int(round(float(vp_size.y) * scale_used)), 90, 540)
	if _reflection_viewport.size.x != target_w or _reflection_viewport.size.y != target_h:
		_reflection_viewport.size = Vector2i(target_w, target_h)


# ==============================================================================
# HarborWaterSystem integration (appended, non-breaking)
# ==============================================================================

## Sets the reflection refresh interval in seconds. 0.0 keeps the legacy
## every-frame behaviour that K01 currently relies on. Values >= 1/12 s cut the
## mirror pass to the harbor's 12 Hz cadence (harborSolarVisibility.ts:8).
func set_refresh_interval(seconds: float) -> void:
	_refresh_interval = maxf(0.0, seconds)
	_refresh_accum = 0.0


func get_refresh_interval() -> float:
	return _refresh_interval


## Enables local (windowed) reflection around `center` within `radius` metres.
## Pass radius <= 0 to restore the global full-screen mirror used by K01.
func set_local_reflection(radius: float, center: Vector3, scale_val: float = 0.35) -> void:
	_local_radius = maxf(0.0, radius)
	_local_center = center
	_local_scale = clampf(scale_val, 0.25, 0.75)
	_update_viewport_size()


func is_local_reflection_active() -> bool:
	if _local_radius <= 0.0 or _main_camera == null or not is_instance_valid(_main_camera):
		return false
	return _main_camera.global_transform.origin.distance_to(_local_center) <= _local_radius


func get_depth_tile_size() -> int:
	## Conservative mirror-depth reduction tile (harborReflectionDepth.ts:3-5).
	return _depth_tile_size


func _local_reflection_in_range() -> bool:
	if _local_radius <= 0.0:
		return true
	if _main_camera == null or not is_instance_valid(_main_camera):
		return true
	return _main_camera.global_transform.origin.distance_to(_local_center) <= _local_radius


func _process(delta: float) -> void:
	# Local pool reflections (PainterlyReflectedPool) run independently of the
	# K01 main-path gates and refresh cadence below.
	_process_local_pools()
	if not _enabled or _reflection_camera == null:
		return

	# Low-refresh cadence (HarborWaterSystem). Skipped frames reuse the last
	# mirror texture — the K01 default interval is 0.0, so nothing changes.
	if _refresh_interval > 0.0:
		_refresh_accum += delta
		if _refresh_accum < _refresh_interval:
			return
		_refresh_accum = fmod(_refresh_accum, _refresh_interval)

	var cam: Camera3D = _main_camera
	if cam == null or not is_instance_valid(cam):
		var vp: Viewport = get_viewport()
		if vp != null:
			cam = vp.get_camera_3d()
	if cam == null:
		return

	# Disable reflection pass automatically in dark underground sanctuaries,
	# while KEEPING planar reflection active inside open-air Mirror Illusion & Tidal Temple!
	var ws: Node = _ws()
	var sanc_id: String = str(ws.get("in_sanctuary_id")) if ws != null else ""
	if sanc_id != "" and sanc_id != "mirror-illusion" and sanc_id != "tide-echo-ruins":
		if _reflection_viewport.render_target_update_mode != SubViewport.UPDATE_DISABLED:
			_reflection_viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED
		return
	elif _reflection_viewport.render_target_update_mode != SubViewport.UPDATE_ALWAYS:
		_reflection_viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS

	# Local windowed reflection (HarborWaterSystem): idle outside the radius so
	# the mirror pass costs nothing while the player walks inland. Default radius
	# is 0.0, which keeps K01's global mirror fully active.
	if not _lunar_pool and not _local_reflection_in_range():
		if _reflection_viewport.render_target_update_mode != SubViewport.UPDATE_DISABLED:
			_reflection_viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED
		return
	elif _reflection_viewport.render_target_update_mode != SubViewport.UPDATE_ALWAYS:
		_reflection_viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS

	_update_viewport_size()

	# Exact right-handed (det = +1) planar reflection basis aligned to painterly_water.gdshader
	# SCREEN_UV.y matches directly without vertical UV flip; reflection_flip_x = true aligns X pixel-for-pixel!
	var active_water_y: float = _override_water_level if not is_nan(_override_water_level) else water_level
	var main_tf: Transform3D = cam.global_transform
	var p: Vector3 = main_tf.origin
	var mirrored_origin := Vector3(p.x, 2.0 * active_water_y - p.y, p.z)

	var bx: Vector3 = main_tf.basis.x
	var by: Vector3 = main_tf.basis.y
	var bz: Vector3 = main_tf.basis.z
	var m_x := Vector3(-bx.x, bx.y, -bx.z).normalized()
	var m_y := Vector3(by.x, -by.y, by.z).normalized()
	var m_z := Vector3(bz.x, -bz.y, bz.z).normalized()

	_reflection_camera.global_transform = Transform3D(Basis(m_x, m_y, m_z).orthonormalized(), mirrored_origin)
	_reflection_camera.fov = cam.fov
	_reflection_camera.near = maxf(0.15, cam.near)
	_reflection_camera.far = minf(360.0, cam.far)


# ==============================================================================
# LOCAL POOL REFLECTION (PainterlyReflectedPool) — additive subsystem.
# Dedicated half-resolution mirrored SubViewports for small inland pools whose
# water plane sits at a different height than K01 (e.g. the grotto lagoon in an
# underground sanctuary where the main rig is gated off). The K01 path above is
# never modified: each pool updates on a reduced frame cadence and only while
# the main camera is within range, and are released on cell exit.
# ==============================================================================

func create_local_pool_reflection(
	pool_id: String,
	_initial_water_y: float,
	viewport_size: Vector2i = Vector2i(384, 216),
	update_interval: int = 2,
	far: float = 110.0,
	max_distance: float = 160.0,
	pool_material: Material = null
) -> ViewportTexture:
	## Idempotent: re-calling with the same `pool_id` returns the existing texture.
	for entry in _local_pools:
		if str(entry["id"]) == pool_id:
			return (entry["vp"] as SubViewport).get_texture()
	var vp := SubViewport.new()
	vp.name = "LocalPoolReflection_%s" % pool_id
	vp.own_world_3d = false
	vp.size = viewport_size
	vp.msaa_3d = Viewport.MSAA_DISABLED
	vp.use_debanding = false
	vp.transparent_bg = false
	vp.handle_input_locally = false
	vp.gui_disable_input = true
	vp.render_target_update_mode = SubViewport.UPDATE_DISABLED
	add_child(vp)
	var rc := Camera3D.new()
	rc.name = "LocalPoolMirrorCamera_%s" % pool_id
	rc.current = true
	# Same exclusions as the K01 mirror: water surface, tiny clutter, tone-post quad.
	var exclude_mask: int = (1 << (water_visual_layer_bit - 1)) | (1 << (clutter_visual_layer_bit - 1)) | (1 << 19)
	rc.cull_mask = 0xFFFFF & ~exclude_mask
	vp.add_child(rc)
	_local_pools.append({
		"id": pool_id,
		"vp": vp,
		"cam": rc,
		"origin": Vector3.ZERO,
		"water_y": _initial_water_y,
		"interval": maxi(1, update_interval),
		"far": far,
		"max_dist": max_distance,
		"mat": pool_material,
	})
	if pool_material is ShaderMaterial:
		var sm := pool_material as ShaderMaterial
		sm.set_shader_parameter("reflection_tex", vp.get_texture())
		sm.set_shader_parameter("reflection_flip_x", true)
		sm.set_shader_parameter("use_planar_reflection", false)
	return vp.get_texture()


func release_local_pool(pool_id: String, owner_material: Material) -> void:
	for index in range(_local_pools.size() - 1, -1, -1):
		var entry := _local_pools[index]
		if entry.id != pool_id or entry.mat != owner_material:
			continue
		_local_pools.remove_at(index)
		var vp := entry.vp as SubViewport
		if is_instance_valid(vp):
			vp.render_target_update_mode = SubViewport.UPDATE_DISABLED
			vp.queue_free()


func set_local_pool_world_origin(pool_id: String, world_pos: Vector3) -> void:
	## Pools report their live world position every frame; the water plane for the
	## mirrored camera is `world_pos.y` and the range gate measures from there.
	for entry in _local_pools:
		if str(entry["id"]) == pool_id:
			entry["origin"] = world_pos
			entry["water_y"] = world_pos.y
			return


func get_local_pool_count() -> int:
	return _local_pools.size()


func _process_local_pools() -> void:
	if _local_pools.is_empty():
		return
	_local_frame += 1
	var cam: Camera3D = _main_camera
	if cam == null or not is_instance_valid(cam):
		var root_vp: Viewport = get_viewport()
		if root_vp != null:
			cam = root_vp.get_camera_3d()
	for entry in _local_pools:
		var vp := entry["vp"] as SubViewport
		var rc := entry["cam"] as Camera3D
		var wpos: Vector3 = entry["origin"]
		var in_range: bool = (
			_local_enabled
			and cam != null
			and cam.global_transform.origin.distance_to(wpos) <= float(entry["max_dist"])
		)
		if in_range and cam != null:
			# Identical right-handed mirrored basis as the K01 main path, but around
			# this pool's own water plane and a tighter far plane.
			var water_y: float = float(entry["water_y"])
			var main_tf: Transform3D = cam.global_transform
			var p: Vector3 = main_tf.origin
			var mirrored_origin := Vector3(p.x, 2.0 * water_y - p.y, p.z)
			var bx: Vector3 = main_tf.basis.x
			var by: Vector3 = main_tf.basis.y
			var bz: Vector3 = main_tf.basis.z
			var m_x := Vector3(-bx.x, bx.y, -bx.z).normalized()
			var m_y := Vector3(by.x, -by.y, by.z).normalized()
			var m_z := Vector3(bz.x, -bz.y, bz.z).normalized()
			rc.global_transform = Transform3D(Basis(m_x, m_y, m_z).orthonormalized(), mirrored_origin)
			rc.fov = cam.fov
			# Near-plane margin: everything at/above the pool plane sits >= h from the
			# mirrored camera, so 0.85*h clips submerged beds (lagoon slabs) out of the
			# reflection while keeping 100% of the above-water architecture.
			var h_above: float = p.y - water_y
			rc.near = maxf(0.15, h_above * 0.85) if h_above > 0.2 else 0.15
			rc.far = float(entry["far"])
			vp.render_target_update_mode = (
				SubViewport.UPDATE_ALWAYS
				if (_local_frame % int(entry["interval"])) == 0
				else SubViewport.UPDATE_DISABLED
			)
		else:
			if vp.render_target_update_mode != SubViewport.UPDATE_DISABLED:
				vp.render_target_update_mode = SubViewport.UPDATE_DISABLED
		var mat := entry["mat"] as ShaderMaterial
		if mat != null and is_instance_valid(mat):
			mat.set_shader_parameter("use_planar_reflection", in_range)
