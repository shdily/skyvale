class_name PainterlyTonePost
extends Node
## 1:1 Port of Small Magic v2.2.1 tone.ts display post-pass for Godot 4.8 Forward Mobile.
## Attaches a fullscreen QuadMesh(2,2) strictly on visual layer bit 19 (1 << 19) to any
## main or QA Camera3D so PlanarReflectionRig's mirror camera NEVER double-tonemaps!

const TONE_SHADER_PATH := "res://shaders/painterly_tone_post.gdshader"
const TONE_LAYER_BIT: int = 19
const TONE_LAYER_MASK: int = 1 << 19
const NODE_NAME := "PainterlyTonePostQuad"

const DAY_RAY_LINEAR := Vector3(1.0, 0.8714, 0.6445)  # #fff0d2 linear
const DUSK_RAY_LINEAR := Vector3(1.0, 0.5457, 0.2159) # #ffc380 linear

var _cam: Camera3D = null
var _atmo: Node = null
var _mat: ShaderMaterial = null
var _gm: Node = null


static func attach_to_camera(cam: Camera3D, atmosphere: Node = null) -> MeshInstance3D:
	if cam == null or not is_instance_valid(cam):
		return null
	detach_from_camera(cam)

	# Ensure the host camera renders bit 19 (PlanarReflectionRig mirror camera must NOT set bit 19!)
	cam.cull_mask |= TONE_LAYER_MASK

	var quad := MeshInstance3D.new()
	quad.name = NODE_NAME
	var qm := QuadMesh.new()
	qm.size = Vector2(2.0, 2.0)
	qm.flip_faces = true
	quad.mesh = qm
	quad.extra_cull_margin = 16384.0
	quad.ignore_occlusion_culling = true
	quad.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	quad.layers = TONE_LAYER_MASK
	# Render FIRST in the transparent queue (render_priority = -128) so opaque + sky get full tone.ts
	# sun shafts & highlight bleed while water (0), cascades (1), flames (2), and godrays (3) draw cleanly on top!
	quad.sorting_offset = -10000.0

	var mat := ShaderMaterial.new()
	var sh := load(TONE_SHADER_PATH) as Shader
	if sh != null:
		mat.shader = sh
	mat.render_priority = -128
	mat.set_shader_parameter("u_sun_uv", Vector3(0.5, 0.5, 0.0))
	mat.set_shader_parameter("u_sun_ray_col", DAY_RAY_LINEAR)
	mat.set_shader_parameter("u_glow", true)
	quad.material_override = mat

	var driver := PainterlyTonePost.new()
	driver.name = "PainterlyToneDriver"
	driver._cam = cam
	driver._atmo = atmosphere
	driver._mat = mat
	quad.add_child(driver)

	cam.add_child(quad)
	return quad


static func detach_from_camera(cam: Camera3D) -> void:
	if cam == null or not is_instance_valid(cam):
		return
	var existing: Node = cam.get_node_or_null(NODE_NAME)
	if existing != null:
		cam.remove_child(existing)
		existing.queue_free()


func _ready() -> void:
	_gm = get_node_or_null("/root/GraphicsManager")
	_sync_tier()
	if _gm != null and _gm.has_signal("tier_changed") and not _gm.is_connected("tier_changed", _on_tier_changed):
		_gm.connect("tier_changed", _on_tier_changed)


func _exit_tree() -> void:
	if _gm != null and is_instance_valid(_gm) and _gm.has_signal("tier_changed") and _gm.is_connected("tier_changed", _on_tier_changed):
		_gm.disconnect("tier_changed", _on_tier_changed)


func _on_tier_changed(_tier: int) -> void:
	_sync_tier()


func _sync_tier() -> void:
	if _mat == null:
		return
	var tier: int = 2
	if _gm != null and is_instance_valid(_gm):
		tier = int(_gm.get("current_tier"))
	# Disable mipmap glow pass on LOW tier only (MEDIUM & HIGH keep soft tone.ts bleed!)
	_mat.set_shader_parameter("u_glow", tier >= 1)


func _process(_delta: float) -> void:
	if _mat == null or _cam == null or not is_instance_valid(_cam):
		return
	var sun_dir: Vector3 = Vector3(-0.5, 0.56, -0.66).normalized()
	var dusk: float = 0.0
	var night: float = 0.0
	var overcast: float = 0.0
	var outdoor: bool = true

	if _atmo != null and is_instance_valid(_atmo):
		if _atmo.get("current_atmosphere_mode") != null:
			var mode_str: String = str(_atmo.get("current_atmosphere_mode"))
			outdoor = (mode_str == "outdoor" or mode_str == "tidal_temple")
		if _atmo.get("current_sun_dir") is Vector3:
			sun_dir = (_atmo.get("current_sun_dir") as Vector3).normalized()
		if _atmo.get("current_dusk") != null:
			dusk = float(_atmo.get("current_dusk"))
		if _atmo.get("current_night") != null:
			night = float(_atmo.get("current_night"))
		if _atmo.get("current_overcast") != null:
			overcast = float(_atmo.get("current_overcast"))

	if not outdoor:
		_mat.set_shader_parameter("u_sun_uv", Vector3(0.5, 0.5, 0.0))
		return

	var cam_pos: Vector3 = _cam.global_position
	var cam_fwd: Vector3 = -_cam.global_transform.basis.z
	var facing: float = cam_fwd.dot(sun_dir)
	var sun_world: Vector3 = cam_pos + sun_dir * 1000.0
	if facing <= 0.0 or _cam.is_position_behind(sun_world):
		_mat.set_shader_parameter("u_sun_uv", Vector3(0.5, 0.5, 0.0))
		return

	var vp: Viewport = _cam.get_viewport()
	if vp == null:
		return
	var vp_size: Vector2 = vp.get_visible_rect().size
	if vp_size.x <= 1.0 or vp_size.y <= 1.0:
		return
	var screen_pt: Vector2 = _cam.unproject_position(sun_world)
	var uv: Vector2 = Vector2(screen_pt.x / vp_size.x, screen_pt.y / vp_size.y)
	if absf(uv.x - 0.5) > 0.60 or absf(uv.y - 0.5) > 0.60:
		_mat.set_shader_parameter("u_sun_uv", Vector3(0.5, 0.5, 0.0))
		return

	var path: float = 1.0 / maxf(0.08, sun_dir.y) - 1.0
	var sun_vis: float = clampf(1.0 - overcast, 0.0, 1.0) * exp(-0.52 * path * dusk) * (1.0 - night)
	var strength: float = minf(1.0, facing * 1.6) * sun_vis
	var ray_col: Vector3 = DAY_RAY_LINEAR.lerp(DUSK_RAY_LINEAR, dusk)

	_mat.set_shader_parameter("u_sun_uv", Vector3(uv.x, uv.y, strength))
	_mat.set_shader_parameter("u_sun_ray_col", ray_col)
