class_name HabitatVisitOverlay
extends Control
## Ported from src/world/ui/HabitatVisit.tsx (147 lines) — the habitat revisit
## bond-training modal: ready → listen → play → done state machine over the
## HabitatEcologyEngine challenge (bell echo / rain argmax / wind vane), 3 bond
## tiers with shard rewards and per-mechanic ML lessons on completion.

signal closed()
signal trail_requested(habitat_id: String)
signal visit_finished(habitat_id: String, tier: int, reward: Dictionary)

const VISIT_LIMIT := 3
const BELL_LABELS: Array[String] = ["高音", "中音", "低音"]
const LANE_LABELS: Array[String] = ["左", "中", "右"]
const VISIT_TITLES: Dictionary = {
	"seed-hollow": "林间回声",
	"shale-creek": "听雨护苗",
	"wind-perch": "顺风送信",
	"amber-meadow": "晴穗花语",
	"lantern-grove": "萤灯溪语",
	"astral-cliff": "星崖追风",
}
const RULES_BY_MECHANIC: Dictionary = {
	"sequence_melody": "先听籽铃，再按亮起的顺序敲响。可以随时重听。",
	"argmax_rain": "看三处雨量，把叶伞移到雨最多的一处。接住下一阵雨。",
	"wind_angle": "风会改变方向。调整风标，让出发角加上风偏等于落点。",
}
const LESSONS_BY_MECHANIC: Dictionary = {
	"sequence_melody": "顺序也是信息。同一组音符换个顺序，旋律就变了。",
	"argmax_rain": "选出最大值的位置，就是 argmax。雨量会变，选法不变。",
	"wind_angle": "落点减去目标得到带符号的误差。朝相反方向修正，就能靠近目标。",
}

# ----------------------------------------------------------------------------
# Static pure logic
# ----------------------------------------------------------------------------

static func visit_title(habitat_id: String) -> String:
	return str(VISIT_TITLES.get(habitat_id, "栖地合练"))


static func round_rank(best: int) -> int:
	return clampi(best + 1, 1, VISIT_LIMIT)


static func reward_text(reward: int, rank: int) -> String:
	return ("默契升至 %d 阶 · +%d 碎片" % [rank, reward]) if reward > 0 else "合练完成 · 默契已满"


static func ready_reward_hint(best: int, rank: int) -> String:
	if best >= VISIT_LIMIT:
		return "三阶已集齐 · 自由练习"
	var shards: Array = WorldState.HABITAT_VISIT_SHARDS
	return "首次完成可获 %d 碎片 · %d 经验" % [int(shards[clampi(rank - 1, 0, shards.size() - 1)]), int(WorldState.HABITAT_VISIT_XP)]


# ----------------------------------------------------------------------------
# Instance state
# ----------------------------------------------------------------------------

var _habitat_id := ""
var _best := 0
var _rank := 1
var _seed := 12345
var _challenge: Dictionary = {}
var _stage := "ready"
var _hint := ""
var _reward := 0
var _beat := -1
var _angle := 45
var _listen_token := 0
var _entrance_tween: Tween = null

var _panel: PanelContainer
var _title_lbl: Label
var _subtitle_lbl: Label
var _steps_row: HBoxContainer
var _body: VBoxContainer
var _close_btn: Button
var _trail_btn: Button
var _action_btn: Button


func _ready() -> void:
	name = "HabitatVisitOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if event.is_action_pressed("ui_cancel") or (
		event is InputEventKey
		and (event as InputEventKey).pressed
		and not (event as InputEventKey).echo
		and (event as InputEventKey).keycode == KEY_ESCAPE
	):
		close_visit()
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
	_panel.custom_minimum_size = Vector2(620.0, 460.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(_panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	_panel.add_child(root_v)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_v.add_theme_constant_override("separation", 2)
	head.add_child(UiStyleBuilder.menu_icon("cottage",46.0))
	head.add_child(head_v)
	_subtitle_lbl = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_MUTED)
	head_v.add_child(_subtitle_lbl)
	_title_lbl = UiStyleBuilder.make_title_label("", 19)
	head_v.add_child(_title_lbl)
	_close_btn = UiStyleBuilder.make_close_button("离开 (Esc)", Vector2(96, 36))
	_close_btn.pressed.connect(close_visit)
	head.add_child(_close_btn)

	_steps_row = HBoxContainer.new()
	_steps_row.alignment = BoxContainer.ALIGNMENT_CENTER
	_steps_row.add_theme_constant_override("separation", 8)
	root_v.add_child(_steps_row)
	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	_body = VBoxContainer.new()
	_body.add_theme_constant_override("separation", 10)
	_body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_v.add_child(_body)

	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 10)
	root_v.add_child(foot)
	_trail_btn = UiStyleBuilder.make_amber_pill_button("追踪试炼", Vector2(112, 40))
	_trail_btn.pressed.connect(func() -> void: trail_requested.emit(_habitat_id))
	foot.add_child(_trail_btn)
	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	foot.add_child(spacer)
	_action_btn = UiStyleBuilder.make_amber_action_button("", Vector2(150, 44))
	_action_btn.pressed.connect(_on_action_pressed)
	foot.add_child(_action_btn)


func open_visit(habitat_id: String, best_tier: int = -1) -> void:
	var norm := HabitatEcologyEngine.normalize_habitat_id(habitat_id)
	if norm == "":
		push_warning("HabitatVisitOverlay: unknown habitat '%s'" % habitat_id)
		return
	_habitat_id = norm
	_best = best_tier if best_tier >= 0 else int(WorldState.habitat_visits.get(norm, 0))
	_rank = round_rank(_best)
	_seed = randi() % 4294967296
	_challenge = HabitatEcologyEngine.generate_habitat_challenge(norm, _rank, _seed)
	_stage = "ready"
	_hint = ""
	_reward = 0
	_beat = -1
	_angle = 45
	visible = true
	WorldState.ui_modal_open = true
	_refresh()
	_play_entrance()


func close_visit() -> void:
	if not visible:
		return
	_listen_token += 1
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _pet_name() -> String:
	return str(_challenge.get("pet_name", str((HabitatEcologyEngine.get_habitat(_habitat_id) as Dictionary).get("petId", "伙伴"))))


func _refresh() -> void:
	var hdef := HabitatEcologyEngine.get_habitat(_habitat_id)
	_subtitle_lbl.text = "%s　/　默契 %d 阶" % [str(hdef.get("name", _habitat_id)), _rank]
	_title_lbl.text = visit_title(_habitat_id)
	_trail_btn.visible = _stage == "ready" or _stage == "done"
	_refresh_steps()
	for ch in _body.get_children():
		ch.queue_free()
	match _stage:
		"ready":
			_build_ready()
		"listen":
			_build_listen()
		"play":
			_build_play()
		"done":
			_build_done()


func _refresh_steps() -> void:
	for ch in _steps_row.get_children():
		ch.queue_free()
	var total := int(_challenge.get("total_steps", 3))
	var done := int(_challenge.get("current_step", 0))
	for i in range(total):
		var lit := i < done or _stage == "done"
		var is_next := i == done and (_stage == "play" or _stage == "listen")
		var dot := PanelContainer.new()
		dot.custom_minimum_size = Vector2(14.0, 14.0)
		var sb := UiStyleBuilder.make_panel_style(
			UiStyleBuilder.COL_AMBER_BRIGHT if lit else (UiStyleBuilder.COL_AMBER if is_next else UiStyleBuilder.COL_AMBER_SUNKEN),
			UiStyleBuilder.COL_AMBER_BORDER_STRONG if (lit or is_next) else Color(1.0, 0.8, 0.52, 0.22),
			7, 1, 0, 0)
		UiStyleBuilder.strip_inner_shadow(sb)
		dot.add_theme_stylebox_override("panel", sb)
		_steps_row.add_child(dot)


func _build_ready() -> void:
	var mech := str(_challenge.get("mechanic", ""))
	var pet := _pet_name()
	var intro := UiStyleBuilder.make_body_label("%s在等你。%s" % [pet, str(RULES_BY_MECHANIC.get(mech, ""))], 14)
	intro.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_body.add_child(intro)
	var reward_hint := UiStyleBuilder.make_body_label(ready_reward_hint(_best, _rank), 12, UiStyleBuilder.COL_MUTED)
	_body.add_child(reward_hint)
	_action_btn.text = "开始合练"
	_action_btn.disabled = false


func _build_listen() -> void:
	var lbl := UiStyleBuilder.make_title_label("", 16, UiStyleBuilder.COL_AMBER_BRIGHT)
	lbl.name = "ListenLabel"
	lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_body.add_child(lbl)
	var sub := UiStyleBuilder.make_body_label("听第 %d 音…" % (_beat + 1), 12, UiStyleBuilder.COL_MUTED)
	sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_body.add_child(sub)
	_action_btn.text = "…"
	_action_btn.disabled = true
	_listen_sequence()


func _build_play() -> void:
	var hint_lbl := UiStyleBuilder.make_body_label(_hint if _hint != "" else _turn_prompt(), 13,
		UiStyleBuilder.COL_CORAL if _hint != "" else UiStyleBuilder.COL_CREAM)
	hint_lbl.name = "TurnHint"
	hint_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_body.add_child(hint_lbl)

	var mech := str(_challenge.get("mechanic", ""))
	var steps: Array = _challenge.get("steps", []) as Array
	var idx := clampi(int(_challenge.get("current_step", 0)), 0, maxi(0, steps.size() - 1))
	var step_def: Dictionary = steps[idx] as Dictionary if not steps.is_empty() else {}
	match mech:
		"sequence_melody":
			_build_play_bells()
			var replay := UiStyleBuilder.make_amber_pill_button("重听整段", Vector2(120, 36))
			replay.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
			replay.pressed.connect(_begin.bind(false))
			_body.add_child(replay)
		"argmax_rain":
			_build_play_rain(step_def)
		"wind_angle":
			_build_play_wind(step_def)
	_action_btn.text = "…"
	_action_btn.disabled = true


func _build_play_bells() -> void:
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 14)
	_body.add_child(row)
	for tone in range(3):
		var btn := Button.new()
		btn.text = BELL_LABELS[tone]
		btn.custom_minimum_size = Vector2(120.0, 70.0)
		btn.focus_mode = Control.FOCUS_NONE
		UiStyleBuilder.apply_button_states(btn, false, UiStyleBuilder.COL_AMBER_BORDER, 14, 10, 8)
		btn.pressed.connect(_respond.bind(tone))
		row.add_child(btn)


func _build_play_rain(step_def: Dictionary) -> void:
	var cols: Array = step_def.get("rain_columns", [0, 0, 0]) as Array
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 14)
	_body.add_child(row)
	for c in range(3):
		var btn := Button.new()
		btn.text = "%s · %d 滴" % [LANE_LABELS[c], int(cols[c])]
		btn.custom_minimum_size = Vector2(128.0, 74.0)
		btn.focus_mode = Control.FOCUS_NONE
		UiStyleBuilder.apply_button_states(btn, false, UiStyleBuilder.COL_TEAL if int(cols[c]) >= 8 else UiStyleBuilder.COL_AMBER_BORDER, 14, 10, 8)
		btn.pressed.connect(_respond.bind(c))
		row.add_child(btn)


func _build_play_wind(step_def: Dictionary) -> void:
	var vane := _VisitVaneControl.new()
	vane.custom_minimum_size = Vector2(240.0, 120.0)
	vane.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	vane.angle = _angle
	vane.target_angle = int(step_def.get("target_angle_deg", 45))
	_body.add_child(vane)
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 12)
	_body.add_child(row)
	var minus := UiStyleBuilder.make_amber_pill_button("− 15°", Vector2(96, 40))
	minus.disabled = _angle <= 0
	minus.pressed.connect(func() -> void:
		_angle = clampi(_angle - 15, 0, 90)
		_hint = ""
		_refresh()
	)
	row.add_child(minus)
	var angle_lbl := UiStyleBuilder.make_title_label("%d°" % _angle, 18)
	row.add_child(angle_lbl)
	var plus := UiStyleBuilder.make_amber_pill_button("＋ 15°", Vector2(96, 40))
	plus.disabled = _angle >= 90
	plus.pressed.connect(func() -> void:
		_angle = clampi(_angle + 15, 0, 90)
		_hint = ""
		_refresh()
	)
	row.add_child(plus)
	var go := UiStyleBuilder.make_amber_action_button("放飞信羽", Vector2(140, 42))
	go.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	go.pressed.connect(_respond.bind(_angle))
	_body.add_child(go)


func _build_done() -> void:
	var mech := str(_challenge.get("mechanic", ""))
	var status := UiStyleBuilder.make_title_label(reward_text(_reward, _rank), 17, UiStyleBuilder.COL_AMBER_BRIGHT)
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_body.add_child(status)
	var lesson := UiStyleBuilder.make_body_label(str(LESSONS_BY_MECHANIC.get(mech, "")), 13, UiStyleBuilder.COL_SUBTEXT)
	lesson.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lesson.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_body.add_child(lesson)
	_action_btn.text = "挑战下一阶" if _rank < VISIT_LIMIT else "再来一次"
	_action_btn.disabled = false


func _turn_prompt() -> String:
	var mech := str(_challenge.get("mechanic", ""))
	match mech:
		"sequence_melody":
			return "轮到你了，按顺序回奏"
		"argmax_rain":
			return "把叶伞移到雨量最大的地方"
		"wind_angle":
			var steps: Array = _challenge.get("steps", []) as Array
			var idx := clampi(int(_challenge.get("current_step", 0)), 0, maxi(0, steps.size() - 1))
			var sd: Dictionary = steps[idx] as Dictionary if not steps.is_empty() else {}
			return "目标 %d°　风偏 %+d°" % [int(sd.get("target_angle_deg", 45)), int(sd.get("wind_offset_deg", 0))]
	return "与伙伴互动"


func _on_action_pressed() -> void:
	match _stage:
		"ready":
			_begin(false)
		"done":
			_begin(true)


func _begin(fresh: bool) -> void:
	if fresh:
		_best = int(WorldState.habitat_visits.get(_habitat_id, 0))
		_rank = round_rank(_best)
		_seed = randi() % 4294967296
		_challenge = HabitatEcologyEngine.generate_habitat_challenge(_habitat_id, _rank, _seed)
	_hint = ""
	_reward = 0
	_angle = 45
	_beat = -1
	var mech := str(_challenge.get("mechanic", ""))
	_stage = "listen" if mech == "sequence_melody" else "play"
	_refresh()


func _respond(value: int) -> void:
	if _stage != "play" or bool(_challenge.get("completed", false)):
		return
	var res := HabitatEcologyEngine.evaluate_habitat_step(_challenge, value)
	_challenge = res["challenge"] as Dictionary
	if bool(res["correct"]):
		_hint = ""
		if bool(res["completed"]):
			var result := HabitatEcologyEngine.complete_habitat_challenge(_challenge, WorldState)
			_reward = int(result.get("reward_shards", 0))
			_stage = "done"
			_world_visit_signal(result)
	else:
		_hint = str(res["feedback"])
	_refresh()


func _world_visit_signal(result: Dictionary) -> void:
	var hid := str(result.get("habitat_id", _habitat_id))
	var tier := int(result.get("tier", _rank))
	WorldState.habitat_visit_finished.emit(hid, tier, result)
	visit_finished.emit(hid, tier, result)
	if bool(result.get("captured_new", false)):
		WorldState.toast_requested.emit("「%s」愿意结伴同行！（+%d 星屑）" % [str(result.get("pet_id", "伙伴")), _reward])


func _listen_sequence() -> void:
	_listen_token += 1
	var token := _listen_token
	var steps: Array = _challenge.get("steps", []) as Array
	var seq: Array = []
	if not steps.is_empty():
		seq = ((steps[0] as Dictionary).get("sequence_preview", []) as Array)
	if seq.is_empty():
		_stage = "play"
		_refresh()
		return
	for i in range(seq.size()):
		await get_tree().create_timer(0.22 + float(i) * 0.74).timeout
		if token != _listen_token or not is_inside_tree() or not visible:
			return
		_beat = i
		var lbl := find_child("ListenLabel", true, false) as Label
		if lbl != null:
			lbl.text = "听第 %d 音　%s" % [i + 1, BELL_LABELS[clampi(int(seq[i]), 0, 2)]]
		await get_tree().create_timer(0.545).timeout
		if token != _listen_token or not is_inside_tree() or not visible:
			return
		var lbl2 := find_child("ListenLabel", true, false) as Label
		if lbl2 != null:
			lbl2.text = "听第 %d 音　♪" % (i + 1)
	await get_tree().create_timer(0.18).timeout
	if token != _listen_token or not is_inside_tree() or not visible:
		return
	_stage = "play"
	_beat = -1
	_refresh()


func _play_entrance() -> void:
	if _panel == null or not is_inside_tree():
		return
	if _entrance_tween != null and _entrance_tween.is_valid():
		_entrance_tween.kill()
	_panel.pivot_offset = _panel.size * 0.5
	_panel.scale = Vector2(0.96, 0.96)
	_panel.modulate = Color(1.0, 1.0, 1.0, 0.0)
	_entrance_tween = create_tween().set_parallel(true)
	_entrance_tween.tween_property(_panel, "scale", Vector2.ONE, 0.18).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_entrance_tween.tween_property(_panel, "modulate:a", 1.0, 0.16).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)


class _VisitVaneControl:
	extends Control

	var angle := 45
	var target_angle := 45

	func _draw() -> void:
		if size.x <= 4.0 or size.y <= 4.0:
			return
		var u := size.y / 66.0
		var origin := Vector2(15.0, 57.0) * u
		var quad := PackedVector2Array([origin])
		for i in range(19):
			var a := PI * 0.5 * float(i) / 18.0
			quad.append(origin + Vector2(cos(a), -sin(a)) * 51.0 * u)
		var qcols := PackedColorArray()
		qcols.resize(quad.size())
		for i in range(quad.size()):
			qcols[i] = Color(0.48, 0.79, 0.75, 0.10)
		draw_polygon(quad, qcols)
		draw_polyline(quad, Color(0.96, 0.86, 0.60, 0.5), 1.4, true)
		var ta := deg_to_rad(float(target_angle))
		var tdir := Vector2(cos(ta), -sin(ta))
		var t := 0.0
		while t < 55.0 * u:
			var t2 := minf(t + 4.0 * u, 55.0 * u)
			draw_line(origin + tdir * t, origin + tdir * t2, UiStyleBuilder.COL_TEAL, 2.4 * u, true)
			t = t2 + 3.0 * u
		var aa := deg_to_rad(float(angle))
		var dir := Vector2(cos(aa), -sin(aa))
		draw_line(origin, origin + dir * 44.0 * u, UiStyleBuilder.COL_AMBER, 3.0 * u, true)
		var tip := origin + dir * 52.0 * u
		var perp := Vector2(-dir.y, dir.x)
		draw_polygon(PackedVector2Array([tip, tip - dir * 9.0 * u + perp * 5.0 * u, tip - dir * 9.0 * u - perp * 5.0 * u]),
			PackedColorArray([UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_AMBER]))
		draw_string(ThemeDB.fallback_font, Vector2(82.0, 42.0) * u, "%d°" % angle,
			HORIZONTAL_ALIGNMENT_LEFT, -1.0, int(20.0 * u), UiStyleBuilder.COL_CREAM)