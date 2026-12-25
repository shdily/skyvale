class_name CruiseController
extends RefCounted
## 1:1 port of `src/world/render/CruiseController.ts` (379 lines).
##
## Sci-Fi Explorer flight controller for 《晴岚物语》 (NEURAL COSMOS cruise):
## kinematic flight with exponential damping, Shift hyper-boost, speed cap,
## pointer-drag free look with a clamped pitch, scroll glide impulse, an
## interruptible auto-pilot warp (`fly_to`) with a 12-deep history stack, and
## zero-allocation live telemetry for the ship HUD / tactical radar.
##
## Kept deliberately free of Camera3D / InputMap so it can be unit-tested
## headlessly: the host binds `press`/`release`/`apply_look`/`add_wheel` and
## writes `position` back onto the camera.
##
## Source lines: constants (ts:21-23), state (ts:25-70), input handlers (ts:74-131),
## fly_to / go_back / cancel_flight (ts:177-231), update (ts:257-355).

const LOOK_SENSITIVITY := 0.0040
const MAX_PITCH := 0.62
const DAMPING := 9.0
const WHEEL_IMPULSE_CLAMP := 4.0
const WHEEL_IMPULSE_SCALE := 7.5
const WHEEL_IMPULSE_DECAY := 5.0
const HISTORY_MAX := 12
const DEFAULT_WARP_DURATION := 1.4
const WARP_DISTANCE_STRETCH := 160.0
const WARP_MAX_DURATION := 3.2
const MIN_STEP := 0.05
## Ground clearance above the higher of the water line and the continent height.
const GROUND_CLEARANCE := 6.5
const PUSH_BELOW_Y := 12.0

## Cruise envelope. Defaults mirror `worldContent.ts CRUISE` (already consumed by
## `world/graph/WorldGraphNav.gd`); the host may override them at construction.
const CRUISE_SPEED := 40.0
const CRUISE_BOOST_MULTIPLIER := 2.25
const CRUISE_MIN_ALTITUDE := 6.0
const CRUISE_MAX_ALTITUDE := 78.0
const CRUISE_MIN_X := -166.0
const CRUISE_MAX_X := 590.0
const CRUISE_MIN_Z := -166.0
const CRUISE_MAX_Z := 124.0
const WATER_LEVEL := 0.0
const DEFAULT_SPAWN := Vector3(74.0, 38.0, 124.0)

var position: Vector3 = DEFAULT_SPAWN
var yaw: float = PI
var pitch: float = -0.14
var velocity: Vector3 = Vector3.ZERO
var prev_yaw: float = PI
var enabled: bool = true
var input_locked: bool = false
var reduce_motion: bool = false
var speed_mult: float = 1.0

var cruise_speed: float = CRUISE_SPEED
var boost_multiplier: float = CRUISE_BOOST_MULTIPLIER
var min_altitude: float = CRUISE_MIN_ALTITUDE
var max_altitude: float = CRUISE_MAX_ALTITUDE
var bounds_min_x: float = CRUISE_MIN_X
var bounds_max_x: float = CRUISE_MAX_X
var bounds_min_z: float = CRUISE_MIN_Z
var bounds_max_z: float = CRUISE_MAX_Z

## {x, z, radius} cylinders the craft may not enter below PUSH_BELOW_Y metres.
var exclusions: Array[Dictionary] = []
## Stack of {position, look_at} visited warps, newest last.
var history: Array[Dictionary] = []

var _keys: Dictionary = {}
var _dragging: bool = false
var _wheel_impulse: float = 0.0
var _flight: Dictionary = {}
## Optional `Callable(x, z) -> float`; falls back to the flat water level.
var ground_sampler: Callable = Callable()

var telemetry: Dictionary = {
	"speed": 0.0,
	"boosting": false,
	"flying": false,
	"strafe": 0,
	"climb": 0,
	"yaw_rate": 0.0,
}


func _init(spawn: Vector3 = DEFAULT_SPAWN) -> void:
	position = spawn
	# Face the world origin, exactly like the TS constructor.
	yaw = atan2(-(0.0 - spawn.x), -(0.0 - spawn.z))
	prev_yaw = yaw
	pitch = -0.14


func set_exclusions(list: Array) -> void:
	exclusions.clear()
	for e_v in list:
		exclusions.append(e_v as Dictionary)


func set_enabled(value: bool) -> void:
	enabled = value
	if not value:
		_keys.clear()
		_dragging = false
		velocity = Vector3.ZERO
		_flight = {}


func set_speed_multiplier(mult: float) -> void:
	speed_mult = maxf(0.5, mult)


func lock_input() -> void:
	input_locked = true
	_keys.clear()
	_dragging = false


func unlock_input() -> void:
	input_locked = false


func press(key: String) -> void:
	if not enabled or input_locked:
		return
	var k := key.strip_edges().to_lower()
	if k == "shift" or ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "q", "e"].has(k):
		_keys[k] = true
		if k != "shift":
			cancel_flight()


func release(key: String) -> void:
	_keys.erase(key.strip_edges().to_lower())


func release_all() -> void:
	_keys.clear()
	_dragging = false


func pointer_down() -> void:
	_dragging = true


func pointer_up() -> void:
	_dragging = false


## ts:108-118 `onPointerMove`.
func apply_look(dx: float, dy: float) -> void:
	if not _dragging or not enabled:
		return
	if absf(dx) + absf(dy) > 1.0:
		cancel_flight()
	yaw -= dx * LOOK_SENSITIVITY
	pitch = clampf(pitch - dy * LOOK_SENSITIVITY, -MAX_PITCH, MAX_PITCH)


## ts:126-131 `onWheel`.
func add_wheel(delta_y: float) -> void:
	if not enabled or input_locked:
		return
	cancel_flight()
	_wheel_impulse += clampf(-delta_y * 0.012, -WHEEL_IMPULSE_CLAMP, WHEEL_IMPULSE_CLAMP)


func direction() -> Vector3:
	return Vector3(
		-sin(yaw) * cos(pitch),
		sin(pitch),
		-cos(yaw) * cos(pitch)
	)


## ts:174-177 `currentLookAt` — a fixed 42 m look anchor keeps the warp target
## stable regardless of the current pitch.
func current_look_at() -> Vector3:
	return position + direction() * 42.0


func can_go_back() -> bool:
	return not history.is_empty()


func is_flying() -> bool:
	return not _flight.is_empty()


## ts:177-199 `flyTo`. Long hops stretch the duration so the eased cubic never
## reads as a teleport; `reduce_motion` snaps instantly.
func fly_to(target: Vector3, look_at: Vector3, duration: float = DEFAULT_WARP_DURATION, record_history: bool = true) -> void:
	velocity = Vector3.ZERO
	_wheel_impulse = 0.0
	var start_look := current_look_at()
	if record_history:
		history.append({"position": position, "look_at": start_look})
		while history.size() > HISTORY_MAX:
			history.pop_front()
	if reduce_motion or duration <= 0.0:
		position = target
		_look_at_point(look_at)
		_flight = {}
		return
	var distance := position.distance_to(target)
	var stretched := duration
	if distance > 120.0:
		stretched = minf(WARP_MAX_DURATION, duration + distance / WARP_DISTANCE_STRETCH)
	_flight = {
		"from": position, "to": target,
		"from_look": start_look, "to_look": look_at,
		"t": 0.0, "duration": maxf(0.2, stretched),
	}


## ts:214-222 `goBack`.
func go_back() -> bool:
	if history.is_empty():
		return false
	var prev: Dictionary = history.pop_back()
	input_locked = false
	_keys.clear()
	_flight = {}
	fly_to(prev["position"] as Vector3, prev["look_at"] as Vector3, 1.15, false)
	return true


## ts:224-231 `cancelFlight` — re-derives yaw/pitch from the current direction so
## an interrupted warp never snaps the view.
func cancel_flight() -> void:
	if _flight.is_empty():
		return
	_flight = {}
	var d := direction()
	yaw = atan2(-d.x, -d.z)
	prev_yaw = yaw
	pitch = asin(clampf(d.y, -1.0, 1.0))


func _look_at_point(point: Vector3) -> void:
	var d := (point - position)
	if d.length_squared() < 1e-8:
		return
	d = d.normalized()
	yaw = atan2(-d.x, -d.z)
	pitch = asin(clampf(d.y, -1.0, 1.0))


func _sample_ground(x: float, z: float) -> float:
	if ground_sampler.is_valid():
		return float(ground_sampler.call(x, z))
	return WATER_LEVEL


## ts:257-355 `update`.
func update(delta: float) -> Dictionary:
	if not enabled:
		return telemetry
	var step: float = minf(delta, MIN_STEP)

	if not _flight.is_empty():
		_flight["t"] = float(_flight["t"]) + step
		var k: float = clampf(float(_flight["t"]) / float(_flight["duration"]), 0.0, 1.0)
		var eased := 4.0 * k * k * k if k < 0.5 else 1.0 - pow(-2.0 * k + 2.0, 3.0) / 2.0
		var prev_pos := position
		position = (_flight["from"] as Vector3).lerp(_flight["to"] as Vector3, eased)
		_look_at_point((_flight["from_look"] as Vector3).lerp(_flight["to_look"] as Vector3, eased))
		var moved := position.distance_to(prev_pos)
		telemetry["speed"] = moved / maxf(step, 0.001)
		telemetry["boosting"] = true
		telemetry["flying"] = true
		telemetry["strafe"] = 0
		telemetry["climb"] = 0
		telemetry["yaw_rate"] = _wrapped_yaw_delta() / maxf(step, 0.001)
		prev_yaw = yaw
		if k >= 1.0:
			_flight = {}
			velocity = Vector3.ZERO
			telemetry["speed"] = 0.0
			telemetry["boosting"] = false
			telemetry["flying"] = false
		return telemetry

	var forward := Vector3(-sin(yaw), 0.0, -cos(yaw))
	var right := Vector3(-forward.z, 0.0, forward.x)
	var wish := Vector3.ZERO
	var strafe := 0
	var climb := 0
	if _keys.has("w") or _keys.has("arrowup"):
		wish += forward
	if _keys.has("s") or _keys.has("arrowdown"):
		wish -= forward
	if _keys.has("d") or _keys.has("arrowright"):
		wish += right
		strafe += 1
	if _keys.has("a") or _keys.has("arrowleft"):
		wish -= right
		strafe -= 1
	if _keys.has("e"):
		wish.y += 1.0
		climb += 1
	if _keys.has("q"):
		wish.y -= 1.0
		climb -= 1

	var boosting: bool = _keys.has("shift") and wish.length_squared() > 0.0
	var speed_cap := cruise_speed * speed_mult * (boost_multiplier if boosting else 1.0)
	if wish.length_squared() > 0.0:
		wish = wish.normalized() * speed_cap

	if absf(_wheel_impulse) > 0.01:
		wish += direction() * (_wheel_impulse * WHEEL_IMPULSE_SCALE)
		_wheel_impulse *= exp(-step * WHEEL_IMPULSE_DECAY)

	var blend := 1.0 - exp(-step * DAMPING)
	velocity = velocity.lerp(wish, blend)
	position += velocity * step

	var ground_clear: float = maxf(min_altitude, maxf(WATER_LEVEL, _sample_ground(position.x, position.z)) + GROUND_CLEARANCE)
	position.y = clampf(position.y, ground_clear, max_altitude)
	position.x = clampf(position.x, bounds_min_x, bounds_max_x)
	position.z = clampf(position.z, bounds_min_z, bounds_max_z)
	for center_v in exclusions:
		var center: Dictionary = center_v
		var dx: float = position.x - float(center["x"])
		var dz: float = position.z - float(center["z"])
		var dist := sqrt(dx * dx + dz * dz)
		var min_dist: float = float(center["radius"])
		if dist < min_dist and position.y < PUSH_BELOW_Y:
			var push := (min_dist - dist) / maxf(dist, 0.001)
			position.x += dx * push
			position.z += dz * push

	var d_yaw := _wrapped_yaw_delta()
	prev_yaw = yaw

	telemetry["speed"] = velocity.length()
	telemetry["boosting"] = boosting
	telemetry["flying"] = false
	telemetry["strafe"] = strafe
	telemetry["climb"] = climb
	telemetry["yaw_rate"] = d_yaw / maxf(step, 0.001)
	return telemetry


func _wrapped_yaw_delta() -> float:
	var d := yaw - prev_yaw
	if d > PI:
		d -= PI * 2.0
	if d < -PI:
		d += PI * 2.0
	return d