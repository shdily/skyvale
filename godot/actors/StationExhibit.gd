class_name StationExhibit
extends Node3D
## 1:1 Godot port of `src/world/theater/StationExhibit.ts`.
##
## One physical teaching surface shared by every station: a framed billboard that
## carries the chapter diagram, four progress markers along the lower rail, and
## two ground-contacting support legs.
##
## Where the TypeScript original paints into a 2D canvas and uploads it as a
## CanvasTexture, this port renders the same chapter diagram with the project's
## existing `KnowledgeLabCanvas` Control inside a `SubViewport` and shows that
## ViewportTexture on the screen quad. All mathematics therefore stays in
## `KnowledgeLabEngine` / `ChapterSimulations` — nothing is re-implemented here,
## and the painterly amber palette comes for free.

const SIM_WIDTH := 760.0
const SIM_HEIGHT := 310.0
const COMPACT_SIM_WIDTH := 480.0
const COMPACT_SIM_HEIGHT := 400.0
const BOARD_WIDTH := 15.8
const BOARD_HEIGHT := BOARD_WIDTH * SIM_HEIGHT / SIM_WIDTH
const UPDATE_INTERVAL := 1.0 / 30.0
const EXPERIMENT_REVEAL_SECONDS := 0.7
const EXPERIMENT_REVEAL_LIMIT := 1.55

const LAYOUT_STATION := "station"
const LAYOUT_FIELD := "field"
const LAYOUT_BOSS := "boss"
const LAYOUT_MENTOR := "mentor"

const FRAME_TINT := Color(0.318, 0.267, 0.216)
const MENTOR_FRAME_TINT := Color(0.396, 0.251, 0.169)
const TRIM_TINT := Color(0.839, 0.678, 0.451)
const MARKER_ACTIVE := Color(0.941, 0.800, 0.576)
const MARKER_INACTIVE := Color(0.325, 0.271, 0.231)
const MARKER_CORRECT := Color(0.329, 0.875, 0.671)
const MARKER_RETRY := Color(1.0, 0.714, 0.408)

## Chapter → KnowledgeLabCanvas viz kind. Mirrors KnowledgeTrialOverlay's
## inference so a station board and the overlay always draw the same diagram.
const CHAPTER_VIZ := {
	"1.1": "loop_1_1", "1.2": "loss_1_2", "1.3": "lr_1_3", "1.4": "data_1_4",
	"1.5": "poly_1_5", "2.1": "mlp_2_1", "2.2": "conv_2_2", "2.3": "attn_2_3",
	"2.4": "nms_2_4", "2.5": "timeseries_2_5", "2.6": "tree_2_6", "2.7": "optimizer_2_7",
	"3.1": "focal_3_1", "3.2": "focal_3_2", "3.3": "diffusion_3_3", "3.4": "diffusion_3_4",
	"3.5": "lora_3_5", "3.6": "clip_3_6", "3.7": "moe_3_7", "3.8": "saturation_3_8",
	"3.9": "ablation_3_9",
}

var chapter_id: String = "1.1"
var layout_kind: String = LAYOUT_STATION

var _face: Node3D = null
var _viewport: SubViewport = null
var _canvas: Control = null
var _screen_material: StandardMaterial3D = null
var _marker_nodes: Array = []
var _supports: Array = []
## World anchor handed to configure(). Read by _build_supports() because that
## runs before the node joins the scene tree, where global_position is invalid.
var _anchor_world := Vector3.ZERO
var _normal := Vector3.FORWARD
var _right := Vector3.RIGHT
var _subject := Vector3.ZERO
var _base_height := 0.0
var _board_scale := 1.0

var _state: Dictionary = {}
var _time := 0.0
var _since_draw := 0.0
var _size_dirty := true
var _dirty := true
var _compact := false
var _release_room: Callable = Callable()


static func has_compact_diagram(chapter: String) -> bool:
	return chapter == "1.1" or chapter == "1.3" or chapter == "1.4"


static func viz_kind_for(chapter: String) -> String:
	return str(CHAPTER_VIZ.get(chapter, "data"))


static func diagram_aspect(compact: bool) -> float:
	if compact:
		return COMPACT_SIM_WIDTH / COMPACT_SIM_HEIGHT
	return SIM_WIDTH / SIM_HEIGHT


## Builds the board. `station` / `approach_position` are world-space positions and
## `arena` is the optional `[x, y, z]` centre used by the roaming-boss layout.
func configure(
	station: Vector3,
	approach_position: Vector3,
	chapter: String,
	kind: String = LAYOUT_STATION,
	arena: Array = []
) -> void:
	chapter_id = chapter
	layout_kind = kind
	# Remember the caller-provided world anchor: `_build_supports()` needs it
	# before the node is in the scene tree, where `global_position` is invalid.
	_anchor_world = station
	_build(station, approach_position, arena)


func _ready() -> void:
	if _face == null:
		_build(Vector3.ZERO, Vector3.FORWARD * 19.0, [])


func get_face() -> Node3D:
	return _face


func get_state() -> Dictionary:
	return _state


## `present(mount, chapter)` — mounts the slate variant of the lesson room.
func present(mount: Callable, chapter: String) -> void:
	if mount.is_valid():
		var released: Variant = mount.call(chapter, _face, true)
		_release_room = released if released is Callable else Callable()


func _build(station: Vector3, approach_position: Vector3, arena: Array) -> void:
	var raw_normal := approach_position - station
	raw_normal.y = 0.0
	if raw_normal.length_squared() < 1e-6:
		_normal = Vector3.FORWARD
	else:
		_normal = raw_normal.normalized()
	# A roaming boss can stop anywhere on the rim. Build the physical board and
	# both supports inward, never on the neighbouring station.
	var forward := 12.5
	var across := 11.5
	if layout_kind == LAYOUT_BOSS and arena.size() >= 3:
		var inward := Vector3(float(arena[0]) - station.x, 0.0, float(arena[2]) - station.z)
		if inward.length_squared() > 1.0:
			_normal = inward.normalized().rotated(Vector3.UP, -atan2(across, forward))
	_right = Vector3.UP.cross(_normal).normalized()

	var field := layout_kind != LAYOUT_STATION
	var boss := layout_kind == LAYOUT_BOSS
	var mentor := layout_kind == LAYOUT_MENTOR
	var guardian := layout_kind == LAYOUT_FIELD
	if mentor:
		_board_scale = 0.38
	elif guardian:
		_board_scale = 0.43
	elif field:
		_board_scale = 0.55
	else:
		_board_scale = 1.0
	scale = Vector3.ONE * _board_scale

	_subject = station
	var offset_forward := 2.4 if mentor else (forward if boss else (3.8 if guardian else 19.0))
	var offset_across := 3.8 if mentor else (across if boss else (4.75 if guardian else 9.0))
	var want_position := station + _normal * offset_forward + _right * offset_across
	# Writing `global_position` before the node joins the tree is a no-op that
	# also logs "!is_inside_tree()". TheaterLayer configures the exhibit first and
	# adds it second, so use the local transform until the node is parented; the
	# parent chain is identity in practice, so the two coincide.
	if is_inside_tree():
		global_position = want_position
	else:
		position = want_position
	var ground := WorldHeightfield.sample_height(want_position.x, want_position.z)
	_base_height = maxf(station.y, ground) + (2.55 if mentor else (4.7 if boss else (3.55 if field else 15.0)))
	if is_inside_tree():
		global_position.y = _base_height
	else:
		position.y = _base_height

	_face = Node3D.new()
	_face.name = "exhibit-face"
	if mentor:
		_face.rotation.x = -PI * 0.5
	add_child(_face)

	_build_screen()
	_build_frame(mentor)
	_build_markers()
	if not guardian:
		_build_supports()


func _build_screen() -> void:
	_viewport = SubViewport.new()
	_viewport.name = "exhibit-viewport"
	_viewport.render_target_update_mode = SubViewport.UPDATE_ONCE
	_viewport.transparent_bg = false
	_viewport.own_world_3d = true
	_apply_viewport_size()
	add_child(_viewport)

	var canvas_script := load("res://ui/KnowledgeLabCanvas.gd") as Script
	if canvas_script != null:
		_canvas = canvas_script.new() as Control
	if _canvas == null:
		_canvas = Control.new()
	_canvas.viz_kind = viz_kind_for(chapter_id)
	_canvas.set_anchors_preset(Control.PRESET_FULL_RECT)
	_viewport.add_child(_canvas)

	_screen_material = StandardMaterial3D.new()
	_screen_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_screen_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	_screen_material.albedo_texture = _viewport.get_texture()

	var screen := MeshInstance3D.new()
	screen.name = "lesson-diagram"
	var quad := QuadMesh.new()
	quad.size = Vector2(BOARD_WIDTH, BOARD_HEIGHT)
	screen.mesh = quad
	screen.position.z = 0.24
	screen.material_override = _screen_material
	screen.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_face.add_child(screen)


func _apply_viewport_size() -> void:
	if _viewport == null:
		return
	if _compact:
		_viewport.size = Vector2i(int(COMPACT_SIM_WIDTH * 2.0), int(COMPACT_SIM_HEIGHT * 2.0))
	else:
		_viewport.size = Vector2i(int(SIM_WIDTH * 2.0), int(SIM_HEIGHT * 2.0))


func _build_frame(mentor: bool) -> void:
	var frame_mat := _solid(MENTOR_FRAME_TINT if mentor else FRAME_TINT)
	var trim_mat := _unlit(TRIM_TINT)
	_add_body(BOARD_WIDTH + 0.5, BOARD_HEIGHT + 0.74, 0.38, 0.0, -0.1, frame_mat, 0.0)
	_add_body(BOARD_WIDTH + 0.5, 0.045, 0.08, 0.0, BOARD_HEIGHT * 0.5 + 0.24, trim_mat, 0.19)
	_add_body(BOARD_WIDTH + 0.5, 0.06, 0.08, 0.0, -BOARD_HEIGHT * 0.5 - 0.43, trim_mat, 0.19)
	for side in [-1.0, 1.0]:
		_add_body(0.33, BOARD_HEIGHT + 0.74, 0.61, side * (BOARD_WIDTH * 0.5 + 0.15), -0.1, frame_mat, -0.12)


func _add_body(width: float, height: float, depth: float, x: float, y: float, mat: Material, z := 0.0) -> MeshInstance3D:
	var mesh_instance := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = Vector3(width, height, depth)
	mesh_instance.mesh = mesh
	mesh_instance.material_override = mat
	mesh_instance.position = Vector3(x, y, z)
	mesh_instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_face.add_child(mesh_instance)
	return mesh_instance


## Four independent markers so each progress pip can be tinted on its own.
func _build_markers() -> void:
	_marker_nodes.clear()
	var unit := BoxMesh.new()
	unit.size = Vector3(0.65, 0.075, 0.045)
	for i in range(4):
		var mat := _unlit(MARKER_INACTIVE)
		var node := MeshInstance3D.new()
		node.name = "marker-%d" % i
		node.mesh = unit
		node.material_override = mat
		node.position = Vector3(
			BOARD_WIDTH * 0.5 - 3.05 + i * 0.83, -BOARD_HEIGHT * 0.5 - 0.22, 0.21)
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_face.add_child(node)
		_marker_nodes.append({"node": node, "material": mat})


func _build_supports() -> void:
	for side_v in [-1.0, 1.0]:
		var side := float(side_v)
		var x := side * BOARD_WIDTH * 0.33
		var beam := _add_body(0.48, 1.0, 0.72, x, 0.0, _solid(FRAME_TINT), -0.4)
		var foot := _add_body(2.0, 0.26, 2.3, x, 0.0, _solid(FRAME_TINT), -0.4)
		# `global_position` returns an empty Transform3D (and logs
		# "Condition !is_inside_tree()") while the exhibit has not been added to
		# the scene tree yet. TheaterLayer._build_stage() calls configure() before
		# add_child(), so read the anchor from the caller-provided pose instead of
		# the not-yet-valid global transform.
		var world_point := _anchor_world + _right * (x * _board_scale) + _normal * (-0.4 * _board_scale)
		_supports.append({
			"beam": beam,
			"foot": foot,
			"ground": WorldHeightfield.sample_height(world_point.x, world_point.z),
		})


func _solid(tint: Color) -> Material:
	if ResourceLoader.exists("res://shaders/PainterlyMaterialFactory.gd"):
		return PainterlyMaterialFactory.create_solid_material(tint, 0.04, false, 0.7)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = tint
	mat.roughness = 0.75
	return mat


func _unlit(tint: Color) -> Material:
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = tint
	return mat


# ==============================================================================
# STATE + FRAMING — ports of StationExhibit.ts `focusView` / `setState` / `update`
# ==============================================================================


## Repositions and rescales the board for the current viewport, returning the
## camera `{position, look_at}` pair the caller should adopt.
func focus_view(camera: Camera3D, width: float, height: float) -> Dictionary:
	if _face == null:
		return {"position": global_position, "look_at": global_position}
	var narrow := width < 650.0
	var compact := narrow and has_compact_diagram(chapter_id)
	if compact != _compact:
		_compact = compact
		_size_dirty = true
		_apply_viewport_size()

	var aspect := diagram_aspect(_compact)
	var display_height := BOARD_WIDTH / aspect
	var field := layout_kind != LAYOUT_STATION
	var guardian := layout_kind == LAYOUT_FIELD
	var stacked_mentor := layout_kind == LAYOUT_MENTOR and narrow and height > 600.0
	var small_guardian := narrow and guardian

	_face.scale.y = display_height / BOARD_HEIGHT
	# Include the lower frame rail. The portrait diagram on a short wide phone is
	# taller than the wide desktop diagram on the same stand.
	_face.set_meta("lowerEdge", (BOARD_HEIGHT * 0.5 + 0.47) * _face.scale.y)

	var compact_lift := 1.15 if layout_kind == LAYOUT_MENTOR else (0.45 if small_guardian else (2.8 if field else 5.0))
	var mobile_separation := 2.8 if small_guardian else (3.6 if stacked_mentor else 0.0)
	if guardian:
		global_position = _subject + _normal * 3.8 + _right * (4.75 if narrow else 9.5)
	var base := _base_height
	if guardian:
		base = maxf(_subject.y, WorldHeightfield.sample_height(global_position.x, global_position.z)) + 3.55
	global_position.y = base + (compact_lift if compact else 0.0) + mobile_separation

	for support_v in _supports:
		var support: Dictionary = support_v as Dictionary
		var beam: MeshInstance3D = support["beam"] as MeshInstance3D
		var foot: MeshInstance3D = support["foot"] as MeshInstance3D
		beam.visible = not stacked_mentor
		foot.visible = not stacked_mentor
		if stacked_mentor:
			continue
		var ground := float(support["ground"])
		var beam_height := maxf(0.1, (global_position.y - ground) / _board_scale - display_height * 0.5)
		beam.scale.y = beam_height
		beam.position.y = -(display_height + beam_height) * 0.5
		foot.position.y = (ground - global_position.y) / _board_scale + 0.13

	var short := height < 550.0
	var tan_fov := tan(deg_to_rad(camera.fov * 0.5))
	var max_height := height * (0.27 if short else (0.34 if field else (0.36 if narrow else 0.40)))
	var field_width := 0.56 if small_guardian else (0.61 if stacked_mentor else (0.82 if narrow else (0.34 if layout_kind == LAYOUT_MENTOR else 0.40)))
	var width_share := field_width if field else (0.88 if narrow else 0.68)
	var screen_pixels := minf(width * width_share, max_height * aspect)
	var depth := BOARD_WIDTH * _board_scale * height / (2.0 * tan_fov * maxf(1.0, screen_pixels))

	var position := global_position + _normal * depth + _right * (depth * 0.085)
	var look_at := global_position
	var tilt := -0.48 if small_guardian else (-0.49 if guardian else (-0.29 if (field or short) else (-0.24 if narrow else -0.13)))
	var shift_y := depth * tan_fov * tilt - mobile_separation
	position.y += shift_y
	look_at.y += shift_y
	if stacked_mentor:
		# Keep the resident and the diagram above the control dock in tall viewports.
		var ground_y := WorldHeightfield.sample_height(position.x, position.z)
		position.y = maxf(_subject.y + 3.55, ground_y + 1.6)
		look_at.y = _subject.y + 0.15
	if not narrow or field:
		var field_shift := -0.34 if small_guardian else (-0.20 if stacked_mentor else (-0.10 if narrow else -0.31))
		var shift_x := depth * tan_fov * (width / maxf(1.0, height)) * (field_shift if field else -0.12)
		position += _right * shift_x
		look_at += _right * shift_x
	if guardian:
		for target in [global_position, _subject]:
			var t: Vector3 = target
			for fraction_v in [0.2, 0.36, 0.52, 0.68, 0.84, 1.0]:
				var fraction := float(fraction_v)
				var x := lerpf(t.x, position.x, fraction)
				var z := lerpf(t.z, position.z, fraction)
				var y := lerpf(t.y, position.y, fraction)
				var obstruction := WorldHeightfield.sample_height(x, z) + 1.55 - y
				if obstruction > 0.0:
					position.y += obstruction / fraction
	return {"position": position, "look_at": look_at}


## `setState(next)` — `next` mirrors `ExhibitState`:
## `{chapter_id, stage_idx, param_a, param_b, toggle_on, playing, revision, result, experiment}`
func set_state(next: Dictionary) -> void:
	if _state.is_empty() or int(_state.get("revision", -1)) != int(next.get("revision", 0)):
		_time = EXPERIMENT_REVEAL_SECONDS
	_state = next
	_dirty = true
	var result := str(next.get("result", ""))
	var stage_idx := int(next.get("stage_idx", 0))
	for i in range(_marker_nodes.size()):
		var entry: Dictionary = _marker_nodes[i] as Dictionary
		var mat: StandardMaterial3D = entry["material"] as StandardMaterial3D
		var color := MARKER_INACTIVE
		if result == "correct":
			color = MARKER_CORRECT
		elif i != stage_idx:
			color = MARKER_INACTIVE
		else:
			color = MARKER_RETRY if result == "retry" else MARKER_ACTIVE
		mat.albedo_color = color


## `update(dt, flying, approach = 1)`
func update(delta: float, flying: bool, approach := 1.0) -> void:
	if layout_kind == LAYOUT_MENTOR and _face != null:
		# Rotate the slate about the trunnions just before the camera settles.
		# Immediate and reduced-motion visits arrive with the board upright.
		_face.rotation.x = (smoothstep(approach, 0.59, 0.95) - 1.0) * PI * 0.5
	if _canvas == null or _state.is_empty():
		return
	if _size_dirty:
		_apply_viewport_size()
		_size_dirty = false
		_dirty = true
	var experiment: Dictionary = _state.get("experiment", {}) as Dictionary
	var moving := not flying and bool(_state.get("playing", false)) \
		and (experiment.is_empty() or _time < EXPERIMENT_REVEAL_LIMIT)
	if moving:
		_time += delta
		_since_draw += delta
	if not _dirty and (not moving or _since_draw < UPDATE_INTERVAL):
		return
	_since_draw = 0.0 if _dirty else fmod(_since_draw, UPDATE_INTERVAL)
	_dirty = false
	_push_to_canvas(moving)
	if _viewport != null:
		_viewport.render_target_update_mode = SubViewport.UPDATE_ONCE


## Feeds the shared KnowledgeLabCanvas and asks it to repaint.
func _push_to_canvas(moving: bool) -> void:
	if _canvas == null:
		return
	_canvas.viz_kind = viz_kind_for(chapter_id)
	_canvas.anim_phase = _time
	var experiment: Dictionary = _state.get("experiment", {}) as Dictionary
	if not experiment.is_empty():
		_canvas.eval_data = experiment
	else:
		_canvas.eval_data = KnowledgeLabEngine.get_chapter_sim(
			chapter_id, params_for_state(_state))
	_canvas.queue_redraw()


## Maps an ExhibitState onto the parameter names `KnowledgeLabEngine` expects.
## Pure plumbing — every number is still produced by the engine.
static func params_for_state(state: Dictionary) -> Dictionary:
	var param_a := float(state.get("param_a", 0.0))
	var param_b := float(state.get("param_b", 0.0))
	var toggle := bool(state.get("toggle_on", false))
	var stage := int(state.get("stage_idx", 0))
	return {
		"step_idx": stage,
		"slope_w": param_a,
		"eta": param_a,
		"split_idx": stage,
		"a2_is_stone": not toggle,
		"poly_degree": int(param_a),
		"l2_lambda": param_b,
		"hidden_units": int(param_a),
		"query_idx": stage,
		"iou_threshold": param_a,
		"window": int(param_a),
		"shuffle": toggle,
		"depth": int(param_a),
		"optimizer": int(param_a),
		"gamma": param_a,
		"checkpoint_step": int(param_a),
		"rank": int(param_a),
		"strategy": int(param_a),
		"mode": int(param_a),
	}


func dispose() -> void:
	if _release_room.is_valid():
		_release_room.call()
	_release_room = Callable()
	if _viewport != null and is_instance_valid(_viewport):
		_viewport.queue_free()
		_viewport = null
	_canvas = null
	if is_inside_tree():
		queue_free()
	else:
		free()