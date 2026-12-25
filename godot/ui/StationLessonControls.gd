class_name StationLessonControls
extends Control
## 1:1 Godot port of `src/world/theater/StationLessonControls.tsx`.
##
## The in-world console that sits beside a knowledge station: stage picker, the
## two parameter sliders plus optional toggle described by `chapterSimSpecs.ts`,
## and the "验证掌握" challenge panel driven by the station's `challenge`.
##
## All styling comes from `UiStyleBuilder` (琥珀透明悬浮 floating-glass system) so
## the panel matches the rest of the HUD — no new palette is introduced.
##
## `stage_parameters()` is the verbatim port of the exported helper of the same
## name: presets make parameter-driven stages produce an observable change the
## moment the player selects them.

signal state_changed(state: Dictionary)
signal station_selected(chapter_id: String)
signal mastery_confirmed(station: Dictionary)
signal close_requested()

const SPECS_PATH := "res://data/chapter_sim_specs.json"

## ExhibitState result strings — mirrors ExhibitState['result'].
const RESULT_CORRECT := "correct"
const RESULT_RETRY := "retry"

static var _spec_cache: Dictionary = {}

## Current ExhibitState: {chapter_id, stage_idx, param_a, param_b, toggle_on,
## playing, revision, result}
var state: Dictionary = {}
var station: Dictionary = {}
var reduced_motion := false
var mastered := false

var _verifying := false
var _answer := -1
var _stage_buttons: Array = []
var _caption_label: Label = null
var _headline_label: Label = null
var _param_box: VBoxContainer = null
var _stage_box: HBoxContainer = null
var _challenge_box: VBoxContainer = null
var _result_label: Label = null
var _play_button: Button = null
var _verify_button: Button = null
var _chapter_select: OptionButton = null


# ==============================================================================
# chapterSimSpecs.ts accessors
# ==============================================================================


static func all_specs() -> Dictionary:
	if not _spec_cache.is_empty():
		return _spec_cache
	if not FileAccess.file_exists(SPECS_PATH):
		push_warning("StationLessonControls: missing %s" % SPECS_PATH)
		return {}
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(SPECS_PATH))
	if parsed is Dictionary:
		_spec_cache = parsed
	return _spec_cache


## `CHAPTER_SIM_SPECS[chapterId]`
static func spec_for(chapter_id: String) -> Dictionary:
	return all_specs().get(chapter_id, {})


static func spec_title(chapter_id: String) -> String:
	return str(spec_for(chapter_id).get("sim_title", ""))


static func spec_tagline(chapter_id: String) -> String:
	return str(spec_for(chapter_id).get("tagline", ""))


static func stage_count(chapter_id: String) -> int:
	var spec := spec_for(chapter_id)
	return (spec.get("stages", []) as Array).size()


static func stage_label(chapter_id: String, index: int) -> String:
	var stages: Array = spec_for(chapter_id).get("stages", []) as Array
	if index < 0 or index >= stages.size():
		return ""
	return str((stages[index] as Dictionary).get("label", ""))


static func stage_headline(chapter_id: String, index: int) -> String:
	var stages: Array = spec_for(chapter_id).get("stages", []) as Array
	if index < 0 or index >= stages.size():
		return ""
	return str((stages[index] as Dictionary).get("headline", ""))


static func stage_decode(chapter_id: String, index: int) -> String:
	var stages: Array = spec_for(chapter_id).get("stages", []) as Array
	if index < 0 or index >= stages.size():
		return ""
	return str((stages[index] as Dictionary).get("visual_decode", ""))


## `SimControlSpec.format(v)` — options table, fixed decimals or prefix/suffix.
static func format_param(spec: Dictionary, value: float) -> String:
	if spec.is_empty():
		return str(value)
	var options: Array = spec.get("options", []) as Array
	if not options.is_empty():
		return str(options[clampi(int(roundi(value)), 0, options.size() - 1)])
	var literal := str(spec.get("literal", ""))
	if literal != "":
		return literal
	var body := str(value)
	if spec.has("decimals"):
		# Normalize midpoint rounding before formatting for consistent output.
		var decimals := int(spec["decimals"])
		var scale := pow(10.0, decimals)
		body = String.num(round(value * scale) / scale, decimals)
	elif float(spec.get("step", 1.0)) >= 1.0:
		body = str(int(roundi(value)))
	return "%s%s%s" % [str(spec.get("prefix", "")), body, str(spec.get("suffix", ""))]


# ==============================================================================
# stageParameters(chapter, stage) — verbatim port
# ==============================================================================


## Presets make the parameter-driven stages produce an observable change on
## selection. Returns a partial ExhibitState patch.
static func stage_parameters(chapter: String, stage: int) -> Dictionary:
	match chapter:
		"1.2":
			var a12: Array = [0.15, -0.5, 2.4, 0.15]
			return {"param_a": a12[clampi(stage, 0, 3)], "toggle_on": stage == 3}
		"1.3":
			var a13: Array = [0.04, 0.20, 0.86, 1.06]
			return {"param_a": a13[clampi(stage, 0, 3)]}
		"1.4":
			return {"toggle_on": stage == 3}
		"1.5":
			var a15: Array = [1.0, 3.0, 10.0, 10.0]
			return {"param_a": a15[clampi(stage, 0, 3)], "param_b": 0.8 if stage == 3 else 0.1}
		"2.1":
			return {"param_a": 1.0 if stage < 2 else 3.0, "toggle_on": stage == 3}
		"2.3":
			return {"toggle_on": stage == 2}
		"2.4":
			return {"param_a": 0.9 if stage < 2 else 0.45, "toggle_on": stage == 1}
		"2.5":
			return {"param_a": 14.0 if stage == 1 else 8.0, "toggle_on": stage == 3}
		"2.6":
			var a26: Array = [1.0, 2.0, 4.0, 3.0]
			return {"param_a": a26[clampi(stage, 0, 3)], "toggle_on": stage == 3}
		"3.1":
			var a31: Array = [0.1, 0.4, 0.7, 1.0]
			return {"param_a": a31[clampi(stage, 0, 3)], "toggle_on": stage == 3}
		"3.2":
			return {"param_a": 0.0 if stage < 2 else 2.5, "toggle_on": stage == 3}
		"3.3":
			return {"param_a": 2.0 if stage == 2 else 5.0, "toggle_on": stage == 2}
		"3.4":
			var a34: Array = [2.0, 1.0, 4.0, 6.0]
			return {"param_a": a34[clampi(stage, 0, 3)], "param_b": 6100.0 if stage == 2 else 700.0}
		"3.5":
			var a35: Array = [8.0, 4.0, 16.0, 8.0]
			return {"param_a": a35[clampi(stage, 0, 3)], "toggle_on": stage == 3}
		"3.6":
			var a36: Array = [0.0, 50.0, 75.0, 100.0]
			return {"param_a": a36[clampi(stage, 0, 3)], "toggle_on": stage >= 2}
		"3.7":
			var a37: Array = [0.0, 85.0, 85.0, 100.0]
			return {"param_a": a37[clampi(stage, 0, 3)], "toggle_on": stage >= 2}
		"3.8":
			var a38: Array = [1.0, 2.0, 4.0, 3.0]
			return {"param_a": a38[clampi(stage, 0, 3)], "toggle_on": stage == 2}
		"3.9":
			var a39: Array = [0.0, 1.0, 3.0, 4.0]
			return {"param_a": a39[clampi(stage, 0, 3)], "toggle_on": stage >= 2}
	return {}


# ==============================================================================
# Lifecycle
# ==============================================================================


func _ready() -> void:
	custom_minimum_size = Vector2(320, 240)
	_build_ui()
	_apply_state(_initial_state())


func _initial_state() -> Dictionary:
	var chapter := str(station.get("chapterId", station.get("chapter_id", "1.1")))
	var spec := spec_for(chapter)
	var param_a := float((spec.get("param_a", {}) as Dictionary).get("default_val", 0.0))
	var param_b_dict: Dictionary = spec.get("param_b", {}) as Dictionary
	var out := {
		"chapter_id": chapter,
		"stage_idx": 0,
		"param_a": param_a,
		"param_b": float(param_b_dict.get("default_val", 0.0)),
		"toggle_on": false,
		"playing": not reduced_motion,
		"revision": 0,
		"result": "",
	}
	for key_v in stage_parameters(chapter, 0).keys():
		out[key_v] = stage_parameters(chapter, 0)[key_v]
	return out


func set_station(next_station: Dictionary, is_mastered: bool = false) -> void:
	station = next_station
	mastered = is_mastered
	_verifying = false
	_answer = -1
	_apply_state(_initial_state())


func set_reduced_motion(value: bool) -> void:
	reduced_motion = value
	if reduced_motion:
		_patch({"playing": false})


## The console rectangle in viewport pixels, used by `LessonRoom.frame()` to keep
## the 3D subject out from under the panel.
func console_rect() -> Rect2:
	return Rect2(global_position, size)


func _patch(patch: Dictionary) -> void:
	for key_v in patch.keys():
		state[key_v] = patch[key_v]
	state_changed.emit(state.duplicate(true))
	_refresh()


func _select_stage(index: int) -> void:
	var chapter := str(state.get("chapter_id", "1.1"))
	var patch := stage_parameters(chapter, index)
	patch["stage_idx"] = index
	patch["revision"] = int(state.get("revision", 0)) + 1
	_patch(patch)


func _answer_challenge(index: int) -> void:
	if str(state.get("result", "")) == RESULT_CORRECT:
		return
	_answer = index
	var challenge: Dictionary = station.get("challenge", {}) as Dictionary
	var options: Array = challenge.get("options", []) as Array
	var correct_index := int(challenge.get("correct", -1))
	if correct_index < 0 and not options.is_empty():
		correct_index = options.hash() % options.size()
	_patch({"result": RESULT_CORRECT if index == int(challenge.get("correct", index)) else RESULT_RETRY})
	if str(state.get("result", "")) == RESULT_CORRECT:
		mastery_confirmed.emit(station)


# ==============================================================================
# UI construction
# ==============================================================================


func _build_ui() -> void:
	var backdrop := UiStyleBuilder.make_amber_backdrop()
	backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(backdrop)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 18)
	margin.add_theme_constant_override("margin_right", 18)
	margin.add_theme_constant_override("margin_top", 16)
	margin.add_theme_constant_override("margin_bottom", 16)
	add_child(margin)

	var sheet := PanelContainer.new()
	sheet.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style())
	margin.add_child(sheet)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 12)
	sheet.add_child(root)

	# --- header -------------------------------------------------------------
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 12)
	root.add_child(header)

	var titles := VBoxContainer.new()
	titles.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(titles)

	var station_label := UiStyleBuilder.make_body_label(
		str(station.get("stationName", station.get("station_name", ""))), 12, UiStyleBuilder.COL_MUTED)
	titles.add_child(station_label)
	var title_label := UiStyleBuilder.make_title_label(
		str(station.get("title", str(station.get("chapterId", "")))), 20)
	titles.add_child(title_label)

	var chapter_select := OptionButton.new()
	chapter_select.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
	var game_data := _game_data()
	if game_data != null:
		for island_v in (game_data.get("world_islands") as Array):
			var island: Dictionary = island_v as Dictionary
			chapter_select.add_item("%s · %s" % [str(island.get("chapterId", "")), str(island.get("title", ""))])
	chapter_select.item_selected.connect(_on_chapter_picked)
	_chapter_select = chapter_select
	header.add_child(chapter_select)

	var close_button := UiStyleBuilder.make_close_button("返回巡航")
	close_button.pressed.connect(func() -> void: close_requested.emit())
	header.add_child(close_button)

	root.add_child(UiStyleBuilder.make_amber_divider())

	# --- live caption -------------------------------------------------------
	var caption := VBoxContainer.new()
	_caption_label = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_headline_label = UiStyleBuilder.make_body_label("", 15, UiStyleBuilder.COL_CREAM)
	_headline_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	caption.add_child(_caption_label)
	caption.add_child(_headline_label)
	root.add_child(caption)

	# --- toolbar ------------------------------------------------------------
	var toolbar := HBoxContainer.new()
	toolbar.add_theme_constant_override("separation", 8)
	root.add_child(toolbar)

	_play_button = UiStyleBuilder.make_amber_pill_button("暂停", Vector2(0, 38))
	_play_button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_play_button.pressed.connect(_on_play_toggled)
	toolbar.add_child(_play_button)

	var reset_button := UiStyleBuilder.make_amber_pill_button("重置", Vector2(0, 38))
	reset_button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	reset_button.pressed.connect(_on_reset_pressed)
	toolbar.add_child(reset_button)

	_verify_button = UiStyleBuilder.make_amber_pill_button("验证掌握", Vector2(0, 38))
	_verify_button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_verify_button.pressed.connect(_on_verify_toggled)
	toolbar.add_child(_verify_button)

	# --- stages -------------------------------------------------------------
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	root.add_child(scroll)

	var body := VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 12)
	scroll.add_child(body)

	_stage_box = HBoxContainer.new()
	_stage_box.add_theme_constant_override("separation", 6)
	body.add_child(_stage_box)

	_param_box = VBoxContainer.new()
	_param_box.add_theme_constant_override("separation", 8)
	body.add_child(_param_box)

	_challenge_box = VBoxContainer.new()
	_challenge_box.add_theme_constant_override("separation", 8)
	_challenge_box.visible = false
	body.add_child(_challenge_box)

	_result_label = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_EMERALD)
	_challenge_box.add_child(_result_label)


func _game_data() -> Node:
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null and tree.root != null:
		return tree.root.get_node_or_null("GameData")
	return null


func _clear(container: Container) -> void:
	for child in container.get_children():
		container.remove_child(child)
		child.queue_free()


func _apply_state(next: Dictionary) -> void:
	state = next
	_refresh()
	state_changed.emit(state.duplicate(true))


func _refresh() -> void:
	if _stage_box == null:
		return
	var chapter := str(state.get("chapter_id", "1.1"))
	var stage_idx := clampi(int(state.get("stage_idx", 0)), 0, maxi(0, stage_count(chapter) - 1))

	_caption_label.text = "%s · %s" % [spec_title(chapter), strip_stage_glyph(stage_label(chapter, stage_idx))]
	_headline_label.text = stage_headline(chapter, stage_idx)

	var playing := bool(state.get("playing", false))
	_play_button.text = "暂停" if playing else "播放"
	_verify_button.text = "返回演示" if _verifying else ("复习验证" if mastered else "验证掌握")

	_clear(_stage_box)
	for i in range(stage_count(chapter)):
		var button := UiStyleBuilder.make_amber_pill_button(
			strip_stage_glyph(stage_label(chapter, i)), Vector2(0, 36))
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		button.toggle_mode = true
		button.button_pressed = i == stage_idx
		button.pressed.connect(_on_stage_pressed.bind(i))
		_stage_box.add_child(button)

	_clear(_param_box)
	_param_box.visible = not _verifying
	var spec := spec_for(chapter)
	_add_slider(_param_box, spec.get("param_a", {}) as Dictionary, float(state.get("param_a", 0.0)), "param_a")
	var param_b: Dictionary = spec.get("param_b", {}) as Dictionary
	if not param_b.is_empty():
		_add_slider(_param_box, param_b, float(state.get("param_b", 0.0)), "param_b")
	var toggle_label := str(spec.get("toggle_label", ""))
	if toggle_label != "":
		var check := CheckBox.new()
		check.text = toggle_label
		check.button_pressed = bool(state.get("toggle_on", false))
		check.add_theme_font_override("font", UiStyleBuilder.make_cjk_font(500))
		check.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
		check.toggled.connect(_on_toggle_toggled)
		_param_box.add_child(check)

	_challenge_box.visible = _verifying
	_clear(_challenge_box)
	_challenge_box.add_child(_result_label)
	if _verifying:
		var challenge: Dictionary = station.get("challenge", {}) as Dictionary
		var question := UiStyleBuilder.make_body_label(str(challenge.get("question", "")), 15, UiStyleBuilder.COL_CREAM)
		question.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_challenge_box.add_child(question)
		var options: Array = challenge.get("options", []) as Array
		var result := str(state.get("result", ""))
		for i in range(options.size()):
			var option := str(options[i])
			var button := UiStyleBuilder.make_amber_pill_button(option, Vector2(0, 40))
			button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			button.alignment = HORIZONTAL_ALIGNMENT_LEFT
			button.disabled = result == RESULT_CORRECT
			if _answer == i:
				button.add_theme_stylebox_override("normal",
					UiStyleBuilder.make_button_style(UiStyleBuilder.COL_EMERALD if result == RESULT_CORRECT else UiStyleBuilder.COL_CORAL))
			button.pressed.connect(_on_answer_pressed.bind(i))
			_challenge_box.add_child(button)
		_result_label.text = "验证通过 · 遗迹已点亮" if result == RESULT_CORRECT else ("请再试一次" if result == RESULT_RETRY else "")


func _add_slider(parent: Container, spec: Dictionary, value: float, key: String) -> void:
	if spec.is_empty():
		return
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	parent.add_child(row)

	var label := UiStyleBuilder.make_body_label(str(spec.get("label", "")), 13, UiStyleBuilder.COL_SUBTEXT)
	label.custom_minimum_size = Vector2(150, 0)
	row.add_child(label)

	var readout := UiStyleBuilder.make_body_label(format_param(spec, value), 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	readout.custom_minimum_size = Vector2(110, 0)
	readout.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	row.add_child(readout)

	var slider := HSlider.new()
	slider.min_value = float(spec.get("min", 0.0))
	slider.max_value = float(spec.get("max", 1.0))
	slider.step = float(spec.get("step", 0.1))
	slider.value = clampf(value, slider.min_value, slider.max_value)
	slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	slider.focus_mode = Control.FOCUS_NONE
	slider.value_changed.connect(_on_slider_moved.bind(spec, readout, key))
	row.add_child(slider)


# ==============================================================================
# Signal handlers (named so no multi-line lambda is needed)
# ==============================================================================


func _on_chapter_picked(index: int) -> void:
	if _chapter_select == null:
		return
	var meta: Variant = _chapter_select.get_item_metadata(index)
	station_selected.emit(str(meta) if meta != null else str(_chapter_select.get_item_text(index)))


func _on_play_toggled() -> void:
	_patch({"playing": not bool(state.get("playing", false))})


func _on_reset_pressed() -> void:
	_answer = -1
	var playing := bool(state.get("playing", false))
	var next := _initial_state()
	next["playing"] = playing
	next["revision"] = int(state.get("revision", 0)) + 1
	_apply_state(next)


func _on_verify_toggled() -> void:
	_verifying = not _verifying
	_refresh()


func _on_stage_pressed(index: int) -> void:
	_select_stage(index)


func _on_answer_pressed(index: int) -> void:
	_answer_challenge(index)


func _on_toggle_toggled(value: bool) -> void:
	_patch({"toggle_on": value})


func _on_slider_moved(value: float, spec: Dictionary, readout: Label, key: String) -> void:
	readout.text = format_param(spec, value)
	_patch({key: value})


## Strips the leading ①②③④ marker, matching `label.replace(/^[①②③④]\s*/, '')`.
const STAGE_GLYPH_MARKERS := "①②③④"


static func strip_stage_glyph(label: String) -> String:
	if label.is_empty():
		return label
	var first := label.unicode_at(0)
	for marker_v in STAGE_GLYPH_MARKERS:
		if first == str(marker_v).unicode_at(0):
			return label.substr(1).strip_edges()
	return label