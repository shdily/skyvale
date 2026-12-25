class_name LabSceneManager
extends Node3D
## Owns environment / camera / orbit controls / resize / scene lifecycle for
## every 3D lab scene — scenes get a stable context and never touch rendering
## state directly. Port of src/scene3d/manager/Scene3DManager.ts (+ MobileRenderScale.ts).
##
## Godot adaptations (documented deviations):
##   - OrbitControls is replaced by a compact spherical-orbit handler with the
##     same limits (damping 0.065, rotate 0.55, zoom 0.7, dist 11..46,
##     maxPolar 0.485π, target (0, 2.2, 0)).
##   - The WebGL frame loop / idle-render pacing / shader warmup are engine-
##     managed in Godot; set_paused/set_covered keep the same semantics.
##   - capturePng() maps to SubViewport texture readback.

signal scene_switched(scene_id: String)
signal focus_changed(info: Dictionary)
signal camera_yielded(yielded: bool)
signal lab_frame(dt: float, time: float)

const SCENE_SCRIPTS: Dictionary = {
	"pipeline": "res://world/lab/PipelineScene.gd",
	"neural_net": "res://world/lab/NeuralNetScene.gd",
	"cnn": "res://world/lab/CnnLabScene.gd",
	"loss_terrain": "res://world/lab/LossTerrainScene.gd",
}

# OrbitControls.ts constants
const ORBIT_DAMPING := 0.065
const ORBIT_ROTATE_SPEED := 0.55
const ORBIT_ZOOM_SPEED := 0.7
const ORBIT_MIN_DIST := 11.0
const ORBIT_MAX_DIST := 46.0
const ORBIT_MAX_POLAR := PI * 0.485
const ORBIT_MIN_ELEVATION := PI * 0.5 - ORBIT_MAX_POLAR

# Scene3DManager.ts camera defaults
const CAM_FOV := 36.0
const CAM_NEAR := 0.1
const CAM_FAR := 240.0
const CAM_START_POS := Vector3(15.0, 14.0, 19.0)
const CAM_TARGET := Vector3(0.0, 2.2, 0.0)

var scene_root: Node3D = null
var camera: Camera3D = null
var director: LabCameraDirector = null

var _scene_id := ""
var _active_scene: Node3D = null
var _time := 0.0
var _paused := false
var _covered := false
var _disposed := false
var _viewport: SubViewport = null

# Orbit spherical state (current + damped targets)
var _yaw := 0.0
var _pitch := 0.0
var _dist := 27.0
var _yaw_t := 0.0
var _pitch_t := 0.0
var _dist_t := 27.0
var _orbit_target := CAM_TARGET
var _dragging := false
var _last_mouse := Vector2.ZERO


func _ready() -> void:
	name = "LabSceneManager"
	scene_root = Node3D.new()
	scene_root.name = "LabSceneRoot"
	add_child(scene_root)

	camera = Camera3D.new()
	camera.name = "LabCamera"
	camera.fov = CAM_FOV
	camera.near = CAM_NEAR
	camera.far = CAM_FAR
	camera.current = true
	camera.position = CAM_START_POS
	add_child(camera)

	director = LabCameraDirector.new()
	director.setup(camera, false, 1.52)
	director.set_orbit_target(CAM_TARGET)

	# Initial spherical coords from the TS default camera pose.
	var offset := CAM_START_POS - CAM_TARGET
	_dist = offset.length()
	_dist_t = _dist
	_pitch = asin(clampf(offset.y / _dist, -1.0, 1.0))
	_yaw = atan2(offset.x, offset.z)
	_pitch_t = _pitch
	_yaw_t = _yaw
	_apply_orbit()


func attach_viewport(vp: SubViewport) -> void:
	_viewport = vp


# ==============================================================================
# Scene lifecycle (Scene3DManager scene graph ownership)
# ==============================================================================

func get_scene_id() -> String:
	return _scene_id


func get_active_scene() -> Node3D:
	return _active_scene


func switch_scene(scene_id: String, params: Dictionary = {}) -> bool:
	if _disposed or not SCENE_SCRIPTS.has(scene_id):
		return false
	var force := bool(params.get("force", false))
	if scene_id == _scene_id and _active_scene != null and is_instance_valid(_active_scene) and not force:
		return true
	_clear_active_scene()
	_scene_id = scene_id
	var script := load(SCENE_SCRIPTS[scene_id]) as Script
	if script == null:
		return false
	_active_scene = script.new() as Node3D
	if _active_scene == null:
		return false
	scene_root.add_child(_active_scene)
	if _active_scene.has_signal("focus_changed"):
		_active_scene.focus_changed.connect(_on_scene_focus)
	var entry := LabMath.scene_entry(scene_id)
	if not entry.is_empty():
		set_backdrop(
			Color.html(str(entry.get("backdrop_dark", "#0b0e14"))),
			float(entry.get("fog_near", 48.0)),
			float(entry.get("fog_far", 96.0))
		)
		director.setup(camera, false, float(entry.get("aspect", 1.52)))
	director.set_shots(LabMath.default_shots(scene_id))
	director.resume()
	camera_yielded.emit(false)
	_time = 0.0
	if _active_scene.has_method("setup"):
		_active_scene.call("setup", params)
	scene_switched.emit(scene_id)
	return true


func _clear_active_scene() -> void:
	if _active_scene != null and is_instance_valid(_active_scene):
		if _active_scene.has_method("dispose"):
			_active_scene.call("dispose")
		LabStudioKit.dispose_subtree(_active_scene)
		_active_scene.queue_free()
	_active_scene = null


func _on_scene_focus(info: Dictionary) -> void:
	focus_changed.emit(info)


func apply_theme(theme: String) -> void:
	if _active_scene != null and is_instance_valid(_active_scene) and _active_scene.has_method("apply_theme"):
		_active_scene.call("apply_theme", theme)


# ==============================================================================
# Backdrop & fog (Scene3DManager.setBackdrop / setExpFog)
# ==============================================================================

var _environment: Environment = null


func ensure_environment(bg_color: Color = Color.html("#0b0e12"), fog_near := 48.0, fog_far := 96.0) -> void:
	if _environment != null:
		return
	var we := LabStudioKit.build_study_environment(bg_color, fog_near, fog_far)
	add_child(we)
	_environment = we.environment


func set_backdrop(color: Color, fog_near: float = 48.0, fog_far: float = 96.0) -> void:
	ensure_environment(color, fog_near, fog_far)
	if _environment == null:
		return
	_environment.background_color = color
	_environment.fog_light_color = color
	_environment.fog_mode = Environment.FOG_MODE_DEPTH
	_environment.fog_depth_begin = fog_near
	_environment.fog_depth_end = fog_far


func set_exp_fog(color: Color, density: float) -> void:
	ensure_environment(color)
	if _environment == null:
		return
	_environment.background_color = color
	_environment.fog_light_color = color
	_environment.fog_mode = Environment.FOG_MODE_EXPONENTIAL
	_environment.fog_density = density


# ==============================================================================
# Pause / cover / capture (Scene3DManager semantics)
# ==============================================================================

func set_paused(paused: bool) -> void:
	if _paused == paused or _disposed:
		return
	_paused = paused


func is_paused() -> bool:
	return _paused


func set_covered(covered: bool) -> void:
	_covered = covered


func is_covered() -> bool:
	return _covered


func capture_png(path: String) -> bool:
	if _viewport == null:
		return false
	var img: Image = _viewport.get_texture().get_image()
	if img == null:
		return false
	return img.save_png(path) == OK


func get_time() -> float:
	return _time


# ==============================================================================
# Orbit controls (OrbitControls.ts replacement)
# ==============================================================================

func resume_camera() -> void:
	if director != null:
		director.resume()
	camera_yielded.emit(false)


func _yield_camera() -> void:
	if director != null and not director.get_yielded():
		director.yield_to_user()
		camera_yielded.emit(true)


func _apply_orbit() -> void:
	if camera == null:
		return
	var cp := cos(_pitch)
	var dir := Vector3(sin(_yaw) * cp, sin(_pitch), cos(_yaw) * cp)
	camera.global_position = _orbit_target + dir * _dist
	camera.look_at_from_position(camera.global_position, _orbit_target, Vector3.UP)


func _sync_orbit_from_camera() -> void:
	## Handoff: when the director drives the camera, keep the orbit spherical
	## coords in sync so a user grab continues from the current pose.
	if camera == null or director == null:
		return
	_orbit_target = director.get_orbit_target()
	var offset := camera.global_position - _orbit_target
	var d := offset.length()
	if d < 0.001:
		return
	_dist = clampf(d, ORBIT_MIN_DIST, ORBIT_MAX_DIST)
	_dist_t = _dist
	_pitch = asin(clampf(offset.y / d, -1.0, 1.0))
	_yaw = atan2(offset.x, offset.z)
	_pitch_t = _pitch
	_yaw_t = _yaw


## Explicit input forwarding: SubViewport children do NOT receive OS input
## automatically, so LabOverlay (the Control showing the viewport texture)
## forwards every mouse event here together with the position relative to the
## SubViewport. A scene may "consume" the press (e.g. dragging the loss-terrain
## car); while consumed, orbit rotation is suppressed.
var _scene_dragging := false
var _press_pos := Vector2.ZERO
var _press_moved := false


func forward_input(event: InputEvent, local_pos: Vector2) -> void:
	if _disposed or _paused or _covered:
		return
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_WHEEL_UP and mb.pressed:
			_yield_camera()
			_dist_t = clampf(_dist_t * (1.0 - 0.1 * ORBIT_ZOOM_SPEED), ORBIT_MIN_DIST, ORBIT_MAX_DIST)
		elif mb.button_index == MOUSE_BUTTON_WHEEL_DOWN and mb.pressed:
			_yield_camera()
			_dist_t = clampf(_dist_t * (1.0 + 0.1 * ORBIT_ZOOM_SPEED), ORBIT_MIN_DIST, ORBIT_MAX_DIST)
		elif mb.button_index == MOUSE_BUTTON_LEFT:
			if mb.pressed:
				_press_pos = local_pos
				_press_moved = false
				_scene_dragging = _scene_handles_press(local_pos)
				if not _scene_dragging:
					_dragging = true
					_last_mouse = local_pos
					_yield_camera()
			else:
				if _scene_dragging:
					_scene_handles_release(local_pos)
					_scene_dragging = false
				elif _dragging and not _press_moved:
					_scene_handles_pick(local_pos)
				_dragging = false
	elif event is InputEventMouseMotion:
		var mm := event as InputEventMouseMotion
		if _scene_dragging:
			_scene_handles_drag(local_pos)
		elif _dragging:
			var delta := mm.position - _last_mouse
			if delta.length() > 2.0:
				_press_moved = true
			_last_mouse = mm.position
			var sens := 0.0042 * ORBIT_ROTATE_SPEED
			_yaw_t -= delta.x * sens
			_pitch_t = clampf(_pitch_t + delta.y * sens, ORBIT_MIN_ELEVATION, PI * 0.49)


func _scene_handles_press(local_pos: Vector2) -> bool:
	if _active_scene != null and is_instance_valid(_active_scene) and _active_scene.has_method("handle_press"):
		return bool(_active_scene.call("handle_press", local_pos))
	return false


func _scene_handles_drag(local_pos: Vector2) -> void:
	if _active_scene != null and is_instance_valid(_active_scene) and _active_scene.has_method("handle_drag"):
		_active_scene.call("handle_drag", local_pos)


func _scene_handles_release(local_pos: Vector2) -> void:
	if _active_scene != null and is_instance_valid(_active_scene) and _active_scene.has_method("handle_release"):
		_active_scene.call("handle_release", local_pos)


func _scene_handles_pick(local_pos: Vector2) -> void:
	if _active_scene != null and is_instance_valid(_active_scene) and _active_scene.has_method("handle_pick"):
		_active_scene.call("handle_pick", local_pos)


# ==============================================================================
# Frame loop (Scene3DManager.loop)
# ==============================================================================

func _process(delta: float) -> void:
	if _disposed or _paused or _covered:
		return
	var dt := minf(0.05, delta)
	_time += dt

	if director != null and not director.get_yielded() and not director.shot_at(_time).is_empty():
		director.update(_time, dt, _viewport_aspect())
		_sync_orbit_from_camera()
	else:
		# Damped orbit integration (dampingFactor 0.065 @60fps ≈ dt*60*0.065).
		var k := clampf(dt * 60.0 * ORBIT_DAMPING * 4.0, 0.0, 1.0)
		_yaw = lerpf(_yaw, _yaw_t, k)
		_pitch = lerpf(_pitch, _pitch_t, k)
		_dist = lerpf(_dist, _dist_t, k)
		_apply_orbit()

	if _active_scene != null and is_instance_valid(_active_scene):
		if _active_scene.has_method("update"):
			_active_scene.call("update", dt, _time)
	lab_frame.emit(dt, _time)




func _viewport_aspect() -> float:
	if _viewport != null:
		var sz := _viewport.size
		if sz.x > 0 and sz.y > 0:
			return float(sz.x) / float(sz.y)
	var vp := get_viewport()
	if vp != null:
		var vs := vp.get_visible_rect().size
		if vs.x > 0 and vs.y > 0:
			return float(vs.x) / float(vs.y)
	return 16.0 / 9.0


# ==============================================================================
# Dispose (Scene3DManager.dispose + disposeSceneGraph)
# ==============================================================================

func dispose() -> void:
	if _disposed:
		return
	_disposed = true
	_clear_active_scene()
	if director != null:
		director.set_shots([])
		director = null
	if is_inside_tree():
		queue_free()