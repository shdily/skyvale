class_name HallTrialOverlay
extends Control
## Ported from src/world/ui/HallTrial.tsx (79 lines) — the castle-hall dial
## trial: a 3-stage mechanism panel shown only after explicit interaction.
## No countdown, no involuntary dismissal, no repeated reward on replay.
## Dial state lives in WorldState.turn_hall_dial (moveDial port).

signal closed()
signal option_sent(hall_key: String, side: int, correct: bool, stage_index: int)

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func mechanism_name(hall_key: String) -> String:
	return str((GameData.get_mechanism(hall_key) as Dictionary).get("name", "机关"))


static func mechanism_seal(hall_key: String) -> String:
	return str((GameData.get_mechanism(hall_key) as Dictionary).get("seal", "秘印"))


static func stage_count(hall_key: String) -> int:
	return GameData.hall_stage_count(hall_key)


static func stage_task(hall_key: String, index: int) -> String:
	var mech := GameData.get_mechanism(hall_key)
	var stages: Array = mech.get("stages", []) as Array
	if index < 0 or index >= stages.size():
		return ""
	return str((stages[index] as Dictionary).get("task", ""))


static func stage_options(hall_key: String, index: int) -> Array:
	var mech := GameData.get_mechanism(hall_key)
	var stages: Array = mech.get("stages", []) as Array
	if index < 0 or index >= stages.size():
		return []
	return (stages[index] as Dictionary).get("options", []) as Array


static func stage_clue(hall_key: String, index: int) -> String:
	var mech := GameData.get_mechanism(hall_key)
	var stages: Array = mech.get("stages", []) as Array
	if index < 0 or index >= stages.size():
		return ""
	return str((stages[index] as Dictionary).get("clue", ""))


static func stage_result(hall_key: String, index: int) -> String:
	var mech := GameData.get_mechanism(hall_key)
	var stages: Array = mech.get("stages", []) as Array
	if index < 0 or index >= stages.size():
		return ""
	return str((stages[index] as Dictionary).get("result", ""))


static func cleared_text(hall_key: String, first: bool) -> String:
	var seal := mechanism_seal(hall_key)
	return ("已点亮「%s」" % seal) + ("　+%d 碎片" % GameData.HALL_REWARD if first else "")


static func choice_text(option: String, kbd_index: int) -> String:
	return "[%d] %s" % [kbd_index + 1, option]


# ----------------------------------------------------------------------------
# Instance state & UI
# ----------------------------------------------------------------------------

var _hall_key := "quay"
var _index := 0
var _miss_side := -1
var _first := false
var _confirmed := false
var _saved := 0
var _companion := ""

var _panel: PanelContainer
var _title_lbl: Label
var _pips_row: HBoxContainer
var _count_lbl: Label
var _task_lbl: Label
var _clue_lbl: Label
var _choices_box: HBoxContainer


func _ready() -> void:
	name = "HallTrialOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if event is InputEventKey:
		var ke := event as InputEventKey
		if not ke.pressed or ke.echo or ke.is_command_or_control_pressed():
			return
		if ke.keycode == KEY_ESCAPE:
			close_trial()
			get_viewport().set_input_as_handled()
			return
		var total := stage_count(_hall_key)
		var current := _current_stage()
		if current.is_empty():
			return
		var side := -1
		if ke.keycode == KEY_1 or ke.keycode == KEY_KP_1:
			side = 0
		elif ke.keycode == KEY_2 or ke.keycode == KEY_KP_2:
			side = 1
		if side >= 0 and side < (current.get("options", []) as Array).size():
			_choose(side)
			get_viewport().set_input_as_handled()


func _build_ui() -> void:
	add_child(UiStyleBuilder.make_amber_backdrop())
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(center)

	_panel = PanelContainer.new()
	_panel.custom_minimum_size = Vector2(560.0, 330.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(20, 20, 14))
	center.add_child(_panel)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	_panel.add_child(v)

	# Header: glyph + name + pips + count + close
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	v.add_child(head)
	var glyph := UiStyleBuilder.make_glyph("astrolabe", 26.0, UiStyleBuilder.COL_AMBER_BRIGHT)
	glyph.custom_minimum_size = Vector2(26.0, 26.0)
	glyph.mouse_filter = Control.MOUSE_FILTER_IGNORE
	head.add_child(glyph)
	_title_lbl = UiStyleBuilder.make_title_label("", 17)
	head.add_child(UiStyleBuilder.menu_icon("ruins",40.0))
	head.add_child(_title_lbl)
	var head_spacer := Control.new()
	head_spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(head_spacer)
	_pips_row = HBoxContainer.new()
	_pips_row.add_theme_constant_override("separation", 6)
	head.add_child(_pips_row)
	_count_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_MUTED)
	head.add_child(_count_lbl)
	var close_btn := UiStyleBuilder.make_circle_close_button(32.0)
	close_btn.pressed.connect(close_trial)
	head.add_child(close_btn)
	v.add_child(UiStyleBuilder.make_amber_divider(2))

	# Body: task + clue/hint
	var body := PanelContainer.new()
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 14, 12))
	v.add_child(body)
	var bv := VBoxContainer.new()
	bv.add_theme_constant_override("separation", 8)
	body.add_child(bv)
	_task_lbl = UiStyleBuilder.make_body_label("", 14)
	_task_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	bv.add_child(_task_lbl)
	_clue_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_MUTED)
	_clue_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	bv.add_child(_clue_lbl)

	# Choices
	_choices_box = HBoxContainer.new()
	_choices_box.add_theme_constant_override("separation", 12)
	_choices_box.alignment = BoxContainer.ALIGNMENT_CENTER
	v.add_child(_choices_box)


func open_trial(hall_key: String, companion_name: String = "", saved_override: int = -1) -> void:
	if not GameData.HALL_KEYS.has(hall_key):
		push_warning("HallTrialOverlay: unknown hall '%s'" % hall_key)
		return
	_hall_key = hall_key
	_companion = companion_name
	_saved = saved_override if saved_override >= 0 else int(WorldState.hall_progress.get(hall_key, 0))
	var total := stage_count(hall_key)
	_index = 0 if _saved >= total else _saved
	_miss_side = -1
	_first = false
	_confirmed = false
	visible = true
	WorldState.ui_modal_open = true
	_refresh()


func close_trial() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _current_stage() -> Dictionary:
	var mech := GameData.get_mechanism(_hall_key)
	var stages: Array = mech.get("stages", []) as Array
	if _index < 0 or _index >= stages.size():
		return {}
	return stages[_index] as Dictionary


func _choose(side: int) -> void:
	var current := _current_stage()
	if current.is_empty():
		return
	var res: Dictionary = WorldState.turn_hall_dial(_hall_key, _index, side)
	var correct := not res.is_empty()
	option_sent.emit(_hall_key, side, correct, _index)
	if correct:
		_miss_side = -1
		_confirmed = true
		_first = bool(res.get("first", false))
		_index = int(res.get("stage", _index + 1))
		if _first:
			WorldState.toast_requested.emit("「%s」已点亮 · +%d 碎片" % [mechanism_seal(_hall_key), GameData.HALL_REWARD])
	else:
		_miss_side = side
	_refresh()


func _refresh() -> void:
	var total := stage_count(_hall_key)
	var current := _current_stage()
	_title_lbl.text = mechanism_name(_hall_key)
	_count_lbl.text = "%d / %d" % [mini(_index + 1, total), total] if not current.is_empty() else "%d / %d" % [total, total]

	for ch in _pips_row.get_children():
		ch.queue_free()
	for i in range(total):
		var lit := i < _index
		var pip := PanelContainer.new()
		pip.custom_minimum_size = Vector2(10.0, 10.0)
		var sb := UiStyleBuilder.make_panel_style(
			UiStyleBuilder.COL_AMBER_BRIGHT if lit else UiStyleBuilder.COL_AMBER_SUNKEN,
			UiStyleBuilder.COL_AMBER_BORDER if lit else Color(1.0, 0.8, 0.52, 0.22), 5, 1, 0, 0)
		UiStyleBuilder.strip_inner_shadow(sb)
		pip.add_theme_stylebox_override("panel", sb)
		_pips_row.add_child(pip)

	for ch in _choices_box.get_children():
		ch.queue_free()

	if not current.is_empty():
		_task_lbl.text = str(current.get("task", ""))
		if _miss_side >= 0:
			_clue_lbl.text = str(current.get("clue", ""))
			_clue_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_CORAL)
		elif _confirmed and _index > 0:
			_clue_lbl.text = stage_result(_hall_key, _index - 1)
			_clue_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_EMERALD)
		else:
			var guide := _companion if _companion != "" else "引路星"
			_clue_lbl.text = "%s · 选择一道指令来传送星光" % guide
			_clue_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_MUTED)
		var options: Array = current.get("options", []) as Array
		for i in range(options.size()):
			var btn := UiStyleBuilder.make_amber_pill_button(choice_text(str(options[i]), i), Vector2(200, 46), UiStyleBuilder.COL_CORAL if _miss_side == i else UiStyleBuilder.COL_AMBER_BORDER)
			btn.pressed.connect(_choose.bind(i))
			_choices_box.add_child(btn)
	else:
		_task_lbl.text = cleared_text(_hall_key, _first)
		_clue_lbl.text = "机关已并入大厅星图，可随时再来练习（不重复发放奖励）。"
		_clue_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_MUTED)
		var again := UiStyleBuilder.make_amber_pill_button("再次练习", Vector2(140, 44))
		again.pressed.connect(func() -> void:
			_index = 0
			_confirmed = false
			_first = false
			_miss_side = -1
			_refresh()
		)
		_choices_box.add_child(again)
		var explore := UiStyleBuilder.make_amber_action_button("继续探索", Vector2(140, 44))
		explore.pressed.connect(close_trial)
		_choices_box.add_child(explore)