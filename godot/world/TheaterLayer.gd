class_name TheaterLayer
extends Node3D
## chain-wire · 教学剧场层主链路接通器（Theater Layer chain-root binder）.
##
## Ports the wiring role that `src/world/theater/` plays inside the Three.js
## chapter-station driver: the theater modules were migrated as pure factories
## but nothing ever instantiated them, so the whole chain
## `KnowledgeStation -> TheaterLayer -> LessonRoom/StationExhibit/RegionalLessonRig`
## was dangling. This node is the missing chain root.
##
## Owned chain (all previously zero-referenced orphans):
##   world/LessonRoom.gd          章节剧场立体展台（chamber dais + subject）
##   world/RegionalLessonRig.gd   区域课程仪器臂（approach framing）
##   actors/StationExhibit.gd     站点实体教具看板（chapter diagram billboard）
##   ui/StationLessonControls.gd  站点课程控制台（stage sliders / challenges）
##   ui/FieldLessonControls.gd    野外课程控制台（topic dock / trial handoff）
##
## Mounting contract mirrors LabOverlay: Main builds the layer once in
## `_build_ui_layer()`, the bus drives it, and Esc unwinds it. Nothing is
## instantiated until `open_for()` fires, so the 23 QA showcase cameras and the
## perf budget see zero extra draw calls during normal play.

signal theater_opened(chapter_id: String, station_id: String)
signal theater_closed()

## World offset that seats the theater diorama in front of the player.
const SEAT_DISTANCE := 11.5
const SEAT_LIFT := 0.0

var _player: Node3D = null
var _camera: Camera3D = null

var _room: LessonRoom = null
var _rig: RegionalLessonRig = null
var _exhibit: StationExhibit = null
var _console: StationLessonControls = null
var _field: FieldLessonControls = null
var _ui_layer: CanvasLayer = null

var _open_chapter: String = ""
var _open_station: String = ""
var _open: bool = false
var _frame_age: float = 0.0
var _reduce_motion: bool = false


func bind(player: Node3D, camera: Camera3D) -> void:
	_player = player
	_camera = camera


func is_open() -> bool:
	return _open


func is_field_open() -> bool:
	return _field != null and _field.visible


func get_chapter() -> String:
	return _open_chapter


## `open_field_lesson(chapter)` — standalone 野外课程控制台 (FieldLessonControls).
## Used when the player has no chamber diorama in play but still wants the
## topic dock / trial handoff.
func open_field_lesson(chapter: String) -> void:
	_ensure_ui_layer()
	if _field == null:
		_build_field()
	_field.visible = true
	_field.set_chapter(chapter if chapter != "" else "1.1")
	_field.set_reduced_motion(_reduce_motion)


## `open_for(chapter, station_def)` — the single entry point. `station_def` is a
## `world_islands.json` entry (id / chapterId / sectorId) when the trigger came
## from a physical knowledge station, or an empty Dictionary for the HUD shortcut.
func open_for(chapter: String, station_def: Dictionary = {}) -> void:
	var chapter_id := chapter if chapter != "" else "1.1"
	if _open and _open_chapter == chapter_id:
		return
	close_theater()
	_open_chapter = chapter_id
	_open_station = str(station_def.get("id", ""))
	_build_stage()
	_build_console(station_def)
	_open = true
	theater_opened.emit(chapter_id, _open_station)


func close_field_lesson() -> void:
	if _field != null:
		_field.visible = false


func close_theater() -> void:
	if not _open:
		return
	_open = false
	_open_chapter = ""
	_open_station = ""
	_tear_down(_room)
	_tear_down(_rig)
	_tear_down(_exhibit)
	_room = null
	_rig = null
	_exhibit = null
	if _console != null:
		_console.queue_free()
		_console = null
	if _field != null:
		_field.queue_free()
		_field = null
	if _ui_layer != null:
		_ui_layer.queue_free()
		_ui_layer = null
	theater_closed.emit()


func _process(delta: float) -> void:
	if not _open:
		return
	if _rig != null and _rig.is_active():
		_rig.update(delta)
	if _exhibit != null:
		var flying := false
		if _player != null and _player.has_method("is_flying"):
			flying = bool(_player.call("is_flying"))
		_exhibit.update(delta, flying, 1.0)
	# The dais must be re-framed whenever the console resizes or the camera moves.
	_frame_age += delta
	if _room != null and _room.is_built() and _camera != null:
		if _room.needs_reframe(_viewport_size()) or _frame_age > 0.35:
			_frame_age = 0.0
			_room.frame(_camera, _viewport_size(), _console_rect(), _console != null)


func _viewport_size() -> Vector2:
	if _camera != null and _camera.get_viewport() != null:
		return _camera.get_viewport().get_visible_rect().size
	return Vector2(1280.0, 720.0)


func _console_rect() -> Rect2:
	if _console == null:
		return Rect2()
	return _console.console_rect()


# ---------------------------------------------------------------- stage build

func _build_stage() -> void:
	var anchor := _seat_position()

	# 1) RegionalLessonRig — instrument arm + approach framing.
	_rig = RegionalLessonRig.new()
	_rig.name = "RegionalLessonRig"
	_rig.mount = _mount_subject
	add_child(_rig)
	var station_def := {
		"id": _open_station if _open_station != "" else "station-" + _open_chapter,
		"chapterId": _open_chapter,
		"sectorId": str(_current_sector()),
	}
	_rig.attach(station_def)

	# 2) LessonRoom — the chamber dais that hosts the rig's instrument.
	_room = LessonRoom.new()
	_room.name = "LessonRoom"
	_room.position = anchor
	add_child(_room)
	var subject: Node3D = _rig.get_instrument() if _rig != null else null
	if subject == null:
		subject = Node3D.new()
		subject.name = "LessonSubjectFallback"
	elif subject.get_parent() != null:
		# The rig owns the instrument; `LessonRoom.setup()` re-parents it onto the
		# dais, so detach it first or Godot rejects the add_child.
		subject.get_parent().remove_child(subject)
	_room.setup(_open_chapter, subject, false)

	# 3) StationExhibit — the physical teaching billboard at the station.
	_exhibit = StationExhibit.new()
	_exhibit.name = "StationExhibit"
	add_child(_exhibit)
	_exhibit.configure(anchor, anchor + Vector3(0.0, 0.0, SEAT_DISTANCE), _open_chapter)
	_exhibit.present(_mount_subject, _open_chapter)


## `mount(chapter, subject, slate)` — parents a subject onto the active dais and
## returns the release Callable the source protocol expects.
func _mount_subject(chapter: String, subject: Node3D, slate: bool) -> Callable:
	if _room == null or subject == null:
		return Callable()
	if not _room.is_built():
		_room.setup(chapter, subject, slate)
		return Callable()
	var previous: Node3D = _room.get_surface()
	if previous != null:
		for child in previous.get_children():
			previous.remove_child(child)
			subject.add_child(child)
	return Callable()


func _seat_position() -> Vector3:
	var origin := Vector3.ZERO
	if _player != null:
		origin = _player.global_position
	var forward := Vector3.FORWARD
	if _player is Node3D:
		var basis := (_player as Node3D).global_transform.basis
		forward = -basis.z
		forward.y = 0.0
		if forward.length_squared() < 1e-6:
			forward = Vector3.FORWARD
		else:
			forward = forward.normalized()
	return origin + forward * SEAT_DISTANCE + Vector3(0.0, SEAT_LIFT, 0.0)


func _current_sector() -> String:
	var island := WorldGraphNavScript.island_by_chapter(_open_chapter)
	if island.is_empty():
		return "sector-start"
	var sector := WorldGraphNavScript.sector_of_island(island)
	return str(sector.get("id", "sector-start"))


const WorldGraphNavScript := preload("res://world/graph/WorldGraphNav.gd")


# ----------------------------------------------------------------- UI console

func _build_console(station_def: Dictionary) -> void:
	_ensure_ui_layer()

	_console = StationLessonControls.new()
	_console.name = "StationLessonControls"
	_console.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	_ui_layer.add_child(_console)
	_console.set_station(station_def if not station_def.is_empty() else {
		"id": "station-" + _open_chapter, "chapterId": _open_chapter,
	}, false)
	_console.set_reduced_motion(_reduce_motion)
	_console.close_requested.connect(close_theater)
	_console.mastery_confirmed.connect(_on_mastery_confirmed)

	_build_field()


func _build_field() -> void:
	if _field != null:
		return
	_ensure_ui_layer()
	_field = FieldLessonControls.new()
	_field.name = "FieldLessonControls"
	_field.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	_field.visible = false
	_ui_layer.add_child(_field)
	_field.set_chapter(_open_chapter if _open_chapter != "" else "1.1")
	_field.set_reduced_motion(_reduce_motion)
	_field.close_requested.connect(close_field_lesson)
	_field.trial_requested.connect(_on_field_trial_requested)


func _ensure_ui_layer() -> void:
	if _ui_layer != null:
		return
	_ui_layer = CanvasLayer.new()
	_ui_layer.name = "TheaterLayerUI"
	_ui_layer.layer = 12
	add_child(_ui_layer)


func _on_mastery_confirmed(_station: Dictionary) -> void:
	WorldState.toast_requested.emit("课程掌握已确认 · " + _open_chapter)


func _on_field_trial_requested(node: Dictionary) -> void:
	var node_id := str(node.get("id", _open_chapter))
	WorldState.knowledge_trial_requested.emit(node_id)


func _reduced_motion() -> bool:
	return _reduce_motion


func set_reduced_motion(value: bool) -> void:
	_reduce_motion = value
	if _rig != null:
		_rig.set_reduced_motion(value)
	if _console != null:
		_console.set_reduced_motion(value)
	if _field != null:
		_field.set_reduced_motion(value)


func _autoload(node_name: String) -> Node:
	return get_node_or_null("/root/" + node_name)


func _tear_down(node: Node) -> void:
	if node != null:
		node.queue_free()