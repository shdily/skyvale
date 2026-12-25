class_name RegionalLessonRig
extends Node3D
## 1:1 Godot port of `src/world/theater/RegionalLessonRig.ts`.
##
## Owns the life-cycle of the physical instrument currently mounted at a station
## or sector: which layout is loaded, which dial detent is showing, whether the
## demonstration is playing / paused / scrubbed to a step, and which detent a
## cursor ray is pointing at.
##
## The rig never builds geometry itself — it delegates to `StationInstrument`
## and hands the finished group to the injected `mount` callable, which is the
## same `LessonMount` contract as the TypeScript original:
##
##   mount(chapter: String, subject: Node3D, slate: bool) -> Callable  # release()

const MODE_SECONDS := 3.0
const STEP_COUNT := 8
const REDUCED_PHASE := 0.86

## Regional (sector-level) lessons that have no single chapter of their own.
const REGIONAL_LESSONS := {
	"sector-start": {"name": "训练循环"},
	"sector-arch": {"name": "特征传递"},
	"sector-deep": {"name": "参数步幅对照"},
}

## Chapter 1.4 swings its observation arm so the split-data dock stays visible.
const CANYON_ARM_SWING := -PI * 0.58


## Injected `mount(chapter, subject, slate) -> Callable`. Empty Callable = no-op.
var mount: Callable = Callable()
var reduced_motion: bool = false

var _root: Node3D = null
var _instrument: StationInstrument = null
var _interactive := false
var _mode := 0
var _elapsed := 0.0
var _phase := 0.0
var _step: int = -1
var _paused := false
var _station_id := ""
var _chapter_id := ""
var _load_id := 0
var _release: Callable = Callable()


static func regional_lesson_name(sector_id: String) -> String:
	var entry: Variant = REGIONAL_LESSONS.get(sector_id, null)
	return "" if entry == null else str((entry as Dictionary).get("name", ""))


static func has_regional_lesson(sector_id: String) -> bool:
	return REGIONAL_LESSONS.has(sector_id)


## `stationApproachView()` — the observation arm leading into a lesson must stop
## before a neighbouring court or cliff. Keeps the bearing and platform clearance.
## `barriers` is an Array of `{"x":float,"z":float,"radius":float}`.
static func station_approach_view(
	station_position: Vector3,
	look_at: Vector3,
	chapter_id: String,
	barriers: Array = []
) -> Dictionary:
	var arm := station_position - look_at
	if chapter_id == "1.4":
		arm = arm.rotated(Vector3.UP, CANYON_ARM_SWING)
	var length := sqrt(arm.x * arm.x + arm.z * arm.z)
	if length < 1e-6:
		return {"position": station_position, "look_at": look_at, "reach": 1.0}
	var reach := 1.0
	for barrier_v in barriers:
		var barrier: Dictionary = barrier_v as Dictionary
		var bx := float(barrier.get("x", 0.0))
		var bz := float(barrier.get("z", 0.0))
		var radius := float(barrier.get("radius", 0.0))
		var dx := bx - look_at.x
		var dz := bz - look_at.z
		var along := (dx * arm.x + dz * arm.z) / length
		var across := (dx * arm.z - dz * arm.x) / length
		var chord := (radius + 2.4) * (radius + 2.4) - across * across
		if along <= 0.0 or chord <= 0.0 or dx * dx + dz * dz <= radius * radius:
			continue
		reach = minf(reach, maxf(0.52, (along - sqrt(chord)) / length))
	var position := look_at + arm * reach
	position.y = maxf(station_position.y, WorldHeightfield.sample_height(position.x, position.z) + 4.5)
	return {"position": position, "look_at": look_at, "reach": reach}


func is_active() -> bool:
	return _root != null


func get_progress() -> float:
	return _phase


func get_mode() -> int:
	return _mode


func is_interactive() -> bool:
	return _interactive


func get_instrument() -> StationInstrument:
	return _instrument


func get_station_id() -> String:
	return _station_id


func get_chapter_id() -> String:
	return _chapter_id


## `attach(station)` — `station` is a world-island definition Dictionary with at
## least `id`, `chapterId` and `sectorId`.
func attach(station: Dictionary) -> void:
	var station_id := str(station.get("id", ""))
	if station_id == _station_id:
		return
	clear()
	_station_id = station_id
	var chapter := str(station.get("chapterId", ""))
	var sector := str(station.get("sectorId", ""))
	var layout_source := chapter
	var local := StationModelFactory.has_station_model(chapter)
	if not local and not sector.is_empty():
		layout_source = sector
	if layout_source.is_empty():
		return
	var game_data := _game_data()
	if game_data == null or not bool(game_data.call("has_instrument", layout_source)):
		return
	var layout: Array = game_data.call("get_instrument_layout", layout_source) as Array
	_interactive = local
	_mode = StationModelFactory.initial_mode(chapter) if local else 0
	_chapter_id = layout_source

	var instrument := StationInstrument.new()
	instrument.name = "station-instrument"
	_instrument = instrument
	_root = instrument
	add_child(instrument)
	instrument.build(layout)

	if mount.is_valid():
		var released: Variant = mount.call(layout_source, instrument, false)
		_release = released if released is Callable else Callable()
	display_mode(REDUCED_PHASE if reduced_motion else _elapsed / MODE_SECONDS if _step < 0 else float(_step) / float(STEP_COUNT - 1))


func set_reduced_motion(value: bool) -> void:
	reduced_motion = value
	if not value:
		return
	if _interactive:
		display_mode(REDUCED_PHASE if _step < 0 else float(_step) / float(STEP_COUNT - 1))
	else:
		display_mode(0.3)


## `pick(ray)` — which detent the ray hits, or -1.
func pick(ray_origin: Vector3, ray_direction: Vector3) -> int:
	if not _interactive or _instrument == null:
		return -1
	return _instrument.pick_choice(ray_origin, ray_direction)


## `setMode(mode, replay = false)`
func set_mode(mode: int, replay := false) -> void:
	if not _interactive or (_mode == mode and not replay):
		return
	_mode = mode
	_step = -1
	_paused = false
	_elapsed = 0.0
	display_mode(REDUCED_PHASE if reduced_motion else 0.0)


## `togglePause()` — returns the new paused state.
func toggle_pause() -> bool:
	if not _interactive:
		return false
	if _step >= 0:
		_step = -1
		_paused = false
		return false
	_paused = not _paused
	return _paused


func is_paused() -> bool:
	return _paused


## `stepMode()` — advances to the next of the 8 demonstration steps.
func step_mode() -> int:
	return seek_step(((_step if _step >= 0 else -1) + 1) % STEP_COUNT)


## `seekStep(step)` — pins the dial to step `step` (0..7) and returns step+1.
func seek_step(step: int) -> int:
	_step = clampi(roundi(float(step)), 0, STEP_COUNT - 1)
	_paused = true
	_elapsed = (float(_step) / float(STEP_COUNT - 1)) * MODE_SECONDS
	display_mode(float(_step) / float(STEP_COUNT - 1))
	return _step + 1


func display_mode(phase: float) -> void:
	_phase = phase
	if _instrument != null:
		_instrument.display_mode(_mode, phase)


func update(delta: float) -> void:
	if _instrument == null or reduced_motion or _paused or _step >= 0:
		return
	_elapsed = fmod(_elapsed + delta, MODE_SECONDS)
	display_mode(_elapsed / MODE_SECONDS)


## `clear()` — releases the mount, frees the instrument and resets the rig.
func clear() -> void:
	if _release.is_valid():
		_release.call()
	_release = Callable()
	_station_id = ""
	_chapter_id = ""
	_load_id += 1
	_phase = 0.0
	_elapsed = 0.0
	_step = -1
	_paused = false
	_instrument = null
	_interactive = false
	if _root != null:
		if is_inside_tree():
			_root.queue_free()
		else:
			_root.free()
		_root = null


func _game_data() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null and tree.root != null:
		return tree.root.get_node_or_null("GameData")
	return null