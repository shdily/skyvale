class_name LabCameraDirector
extends RefCounted
## Camera Director — flies between storyboard shots.
## 1:1 port of src/scene3d/manager/CameraDirector.ts:
##   - any user camera input yields immediately; resuming flies back smoothly
##   - reduced-motion mode cuts instead of flying
##   - narrow viewports keep the authored horizontal composition (fittedFov)
## All shot math lives in LabMath (director_shot_at / director_fitted_fov /
## director_lerp_k) so scene classes never re-implement formulas.

var _camera: Camera3D = null
var _shots: Array = []
var _yielded_flag := false
var _desired_pos := Vector3.ZERO
var _desired_target := Vector3.ZERO
var _desired_fov := 38.0
var _current_shot_id := ""
var _initialized := false
var _reduce_motion := false
var _storyboard_aspect := 1.52
## OrbitControls.target equivalent — the point the camera looks at.
var _orbit_target := Vector3(0.0, 2.2, 0.0)


func setup(camera: Camera3D, reduce_motion: bool, storyboard_aspect: float) -> void:
	_camera = camera
	_reduce_motion = reduce_motion
	_storyboard_aspect = storyboard_aspect


func set_shots(shots: Array) -> void:
	_shots = shots
	_current_shot_id = ""


func set_reduce_motion(value: bool) -> void:
	_reduce_motion = value


func get_yielded() -> bool:
	return _yielded_flag


func yield_to_user() -> void:
	_yielded_flag = true


func resume() -> void:
	_yielded_flag = false
	_current_shot_id = ""


func get_orbit_target() -> Vector3:
	return _orbit_target


func set_orbit_target(value: Vector3) -> void:
	_orbit_target = value


func shot_at(time: float) -> Dictionary:
	return LabMath.director_shot_at(_shots, time)


func update(time: float, dt: float, viewport_aspect: float) -> void:
	if _yielded_flag or _camera == null:
		return
	var shot := shot_at(time)
	if shot.is_empty():
		return

	_desired_target = shot["target"] as Vector3
	_desired_pos = (shot["offset"] as Vector3) + _desired_target
	_desired_fov = LabMath.director_fitted_fov(float(shot["fov"]), viewport_aspect, _storyboard_aspect)

	var first := not _initialized
	_initialized = true
	var changed := str(shot["id"]) != _current_shot_id
	_current_shot_id = str(shot["id"])

	if first or _reduce_motion or (changed and dt <= 0.0):
		_camera.global_position = _desired_pos
		_orbit_target = _desired_target
		_camera.fov = _desired_fov
		_camera.look_at_from_position(_desired_pos, _desired_target, Vector3.UP)
		return

	var k := LabMath.director_lerp_k(dt)
	var next_pos := _camera.global_position.lerp(_desired_pos, k)
	_orbit_target = _orbit_target.lerp(_desired_target, k)
	_camera.global_position = next_pos
	_camera.fov = lerpf(_camera.fov, _desired_fov, k)
	_camera.look_at_from_position(next_pos, _orbit_target, Vector3.UP)


func snap_to(time: float, viewport_aspect: float) -> void:
	if _camera == null:
		return
	var shot := shot_at(time)
	if shot.is_empty():
		return
	_desired_target = shot["target"] as Vector3
	_desired_pos = (shot["offset"] as Vector3) + _desired_target
	_camera.global_position = _desired_pos
	_orbit_target = _desired_target
	_initialized = true
	_camera.fov = LabMath.director_fitted_fov(float(shot["fov"]), viewport_aspect, _storyboard_aspect)
	_camera.look_at_from_position(_desired_pos, _desired_target, Vector3.UP)