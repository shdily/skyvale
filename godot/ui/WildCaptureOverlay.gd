class_name WildCaptureOverlay
extends Control
## Ported from src/world/ui/WildCapture.tsx (135 lines) + CompanionCapture.tsx (33 lines).
## Two capture flows in one amber modal:
##  - habitat wild befriending (籽铃坡 melody / 潮纹溪 rain argmax / 风羽台 wind vane),
##    driven by HabitatEcologyEngine challenges (sequence_melody / argmax_rain / wind_angle)
##  - companion sample capture (tuning slider ±10 stability gate -> 星澜收服印 roll)
## All gameplay maths live in HabitatEcologyEngine / WorldState; this file is view + intent.

signal closed()
signal wild_capture_succeeded(proof: Dictionary)
signal companion_capture_succeeded(comp_id: String, tuning: int)
signal practice_requested(habitat_id: String)

const BELL_LABELS: Array[String] = ["高音", "中音", "低音"]
const LANE_LABELS: Array[String] = ["左", "中", "右"]
const TUNING_TOLERANCE := 10

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable, no scene tree required)
# ----------------------------------------------------------------------------

static func tuning_zone(pet_tuning: int) -> Dictionary:
	return {
		"lo": clampi(pet_tuning - TUNING_TOLERANCE, 0, 100),
		"hi": clampi(pet_tuning + TUNING_TOLERANCE, 0, 100),
	}


static func tuning_stable(tuning: int, pet_tuning: int) -> bool:
	return absi(tuning - pet_tuning) <= TUNING_TOLERANCE


static func tuning_prompt(stable: bool, pet_tuning: int) -> String:
	if stable:
		return "信号稳定，可收服"
	var z := tuning_zone(pet_tuning)
	return "信号未稳定 · %d–%d" % [int(z["lo"]), int(z["hi"])]


static func bell_label(tone: int) -> String:
	return BELL_LABELS[clampi(tone, 0, BELL_LABELS.size() - 1)]


static func sequence_preview_text(challenge: Dictionary) -> String:
	var steps: Array = challenge.get("steps", []) as Array
	if steps.is_empty():
		return ""
	var seq: Array = (steps[0] as Dictionary).get("sequence_preview", []) as Array
	var parts: Array[String] = []
	for tone in seq:
		parts.append(bell_label(int(tone)))
	return "籽铃回响：" + " → ".join(parts)


static func rain_step(challenge: Dictionary) -> Dictionary:
	var steps: Array = challenge.get("steps", []) as Array
	var idx := clampi(int(challenge.get("current_step", 0)), 0, maxi(0, steps.size() - 1))
	return steps[idx] as Dictionary if not steps.is_empty() else {}


static func wind_step(challenge: Dictionary) -> Dictionary:
	var steps: Array = challenge.get("steps", []) as Array
	var idx := clampi(int(challenge.get("current_step", 0)), 0, maxi(0, steps.size() - 1))
	return steps[idx] as Dictionary if not steps.is_empty() else {}


static func wind_hint(step_def: Dictionary) -> String:
	if step_def.is_empty():
		return "把风标转入上升气流"
	return "目标落点 %d° · 风偏 %+d°" % [int(step_def.get("target_angle_deg", 45)), int(step_def.get("wind_offset_deg", 0))]


static func habitat_prompt(challenge: Dictionary, miss: bool) -> String:
	if bool(challenge.get("completed", false)):
		return "它走近了，可以结伴"
	var mech := str(challenge.get("mechanic", ""))
	match mech:
		"sequence_melody":
			var sd := rain_step(challenge)
			var step_def: Dictionary = sd
			var steps: Array = challenge.get("steps", []) as Array
			var idx := clampi(int(challenge.get("current_step", 0)), 0, maxi(0, steps.size() - 1))
			step_def = steps[idx] as Dictionary
			var tone := int(step_def.get("expected_bell", 0))
			return ("听一听，回应" if miss else "回应") + bell_label(tone) + "籽铃"
		"argmax_rain":
			return "雨来了，给它撑伞"
		"wind_angle":
			return "把风标转入上升气流"
	return "与它互动"


static func capture_proof(mode: String, payload: Dictionary) -> Dictionary:
	return {"mode": mode, "payload": payload.duplicate(true)}


# ----------------------------------------------------------------------------
# Instance state & UI
# ----------------------------------------------------------------------------

var _mode := "habitat"
var _habitat_id := ""
var _challenge: Dictionary = {}
var _comp_id := ""
var _capture_context: Dictionary = {}
var _tuning := 10
var _angle := 0
var _miss := false
var _feedback := ""
var _last_shakes: int = 0
var _entrance_tween: Tween = null

var _panel: PanelContainer
var _title_lbl: Label
var _subtitle_lbl: Label
var _body: VBoxContainer
var _prompt_lbl: Label
var _feedback_lbl: Label
var _confirm_btn: Button
var _practice_btn: Button
var _close_btn: Button
var _slider_zone: _SliderZoneControl
var _slider: HSlider
var _vane: _WindVaneControl
var _bell_btns: Array[Button] = []
var _rain_btns: Array[Button] = []


func _ready() -> void:
	name = "WildCaptureOverlay"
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
		close_capture()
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
	_panel.custom_minimum_size = Vector2(600.0, 430.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(_panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	_panel.add_child(root_v)

	# Header row: title + close
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.add_theme_constant_override("separation", 2)
	head_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(UiStyleBuilder.menu_icon("call",46.0))
	head.add_child(head_v)
	_title_lbl = UiStyleBuilder.make_title_label("野外结伴", 19)
	head_v.add_child(_title_lbl)
	_subtitle_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	head_v.add_child(_subtitle_lbl)
	_close_btn = UiStyleBuilder.make_close_button("离开 (Esc)", Vector2(104, 36))
	_close_btn.pressed.connect(close_capture)
	head.add_child(_close_btn)
	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	_body = VBoxContainer.new()
	_body.add_theme_constant_override("separation", 10)
	_body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_v.add_child(_body)

	_feedback_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_MUTED)
	_feedback_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_feedback_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root_v.add_child(_feedback_lbl)

	# Footer row: prompt + practice + confirm
	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 10)
	root_v.add_child(foot)
	_prompt_lbl = UiStyleBuilder.make_body_label("", 14, UiStyleBuilder.COL_AMBER_BRIGHT)
	_prompt_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_prompt_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	foot.add_child(_prompt_lbl)
	_practice_btn = UiStyleBuilder.make_amber_pill_button("默契合练", Vector2(104, 40))
	_practice_btn.pressed.connect(func() -> void: practice_requested.emit(_habitat_id))
	foot.add_child(_practice_btn)
	_confirm_btn = UiStyleBuilder.make_amber_action_button("结伴同行", Vector2(140, 44))
	_confirm_btn.pressed.connect(_on_confirm)
	foot.add_child(_confirm_btn)


func open_wild_capture(habitat_id: String) -> void:
	var norm := HabitatEcologyEngine.normalize_habitat_id(habitat_id)
	if norm == "":
		push_warning("WildCaptureOverlay: unknown habitat '%s'" % habitat_id)
		return
	_mode = "habitat"
	_habitat_id = norm
	var best := int(WorldState.habitat_visits.get(norm, 0))
	var tier := clampi(best + 1, 1, 3)
	_challenge = HabitatEcologyEngine.generate_habitat_challenge(norm, tier, 20261222)
	_comp_id = ""
	_capture_context = {}
	_tuning = 10
	_angle = 0
	_miss = false
	_feedback = ""
	visible = true
	WorldState.ui_modal_open = true
	_refresh()
	_play_entrance()


func open_companion_capture(comp_id: String, context: Dictionary = {}) -> void:
	var sp: Dictionary = GameData.get_companion(comp_id)
	if sp.is_empty():
		push_warning("WildCaptureOverlay: unknown companion '%s'" % comp_id)
		return
	_mode = "companion"
	_comp_id = comp_id
	_habitat_id = ""
	_challenge = {}
	_capture_context = context.duplicate(true)
	_tuning = 10
	_feedback = ""
	visible = true
	WorldState.ui_modal_open = true
	_refresh()
	_play_entrance()


func close_capture() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _pet_def() -> Dictionary:
	if _mode == "habitat":
		var steps_pet := str(_challenge.get("pet_id", ""))
		return GameData.get_companion(steps_pet)
	return GameData.get_companion(_comp_id)


func _refresh() -> void:
	for ch in _body.get_children():
		ch.queue_free()
	_bell_btns.clear()
	_rain_btns.clear()
	_slider_zone = null
	_slider = null
	_vane = null

	var pet := _pet_def()
	var pet_name := str(pet.get("name", _comp_id if _mode == "companion" else _challenge.get("pet_name", "伙伴")))
	if _mode == "habitat":
		var hab_name := str(_challenge.get("habitat_name", _habitat_id))
		_title_lbl.text = "野外结伴 · %s" % pet_name
		_subtitle_lbl.text = "%s · 默契 %d 阶" % [hab_name, int(_challenge.get("tier", 1))]
		_practice_btn.visible = true
		_confirm_btn.text = "结伴同行"
		match str(_challenge.get("mechanic", "")):
			"sequence_melody":
				_build_bells()
			"argmax_rain":
				_build_rain()
			"wind_angle":
				_build_wind()
	else:
		var ability := str(GameData.COMPANION_ABILITY_LABELS.get(str(pet.get("ability", "")), str(pet.get("ability", ""))))
		_title_lbl.text = "收服%s" % pet_name
		_subtitle_lbl.text = "%s · 样本校准" % ability
		_practice_btn.visible = false
		_confirm_btn.text = "收服"
		_build_tuning()
	_refresh_footer()


func _refresh_footer() -> void:
	if _mode == "habitat":
		var ready := bool(_challenge.get("completed", false))
		_prompt_lbl.text = habitat_prompt(_challenge, _miss)
		_confirm_btn.disabled = not ready
	else:
		var pet_tuning := int((_pet_def() as Dictionary).get("tuning", 50))
		var stable := tuning_stable(_tuning, pet_tuning)
		_prompt_lbl.text = tuning_prompt(stable, pet_tuning)
		_confirm_btn.disabled = not stable
	_feedback_lbl.text = _feedback
	_feedback_lbl.visible = _feedback != ""


func _build_bells() -> void:
	var preview := UiStyleBuilder.make_body_label(sequence_preview_text(_challenge), 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	preview.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_body.add_child(preview)

	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 14)
	_body.add_child(row)
	for tone in range(3):
		var btn := Button.new()
		btn.text = "%s籽铃" % bell_label(tone)
		btn.custom_minimum_size = Vector2(128.0, 74.0)
		btn.focus_mode = Control.FOCUS_NONE
		UiStyleBuilder.apply_button_states(btn, false, UiStyleBuilder.COL_AMBER_BORDER, 14, 10, 8)
		btn.pressed.connect(_on_bell_pressed.bind(tone))
		row.add_child(btn)
		_bell_btns.append(btn)

	var steps: Array = _challenge.get("steps", []) as Array
	var prog := UiStyleBuilder.make_body_label(
		"已回应 %d / %d" % [int(_challenge.get("current_step", 0)), steps.size()], 12, UiStyleBuilder.COL_MUTED)
	prog.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_body.add_child(prog)


func _build_rain() -> void:
	var hint_lbl := UiStyleBuilder.make_body_label("看三处雨量，把叶伞移到雨最多的一处（argmax）", 13, UiStyleBuilder.COL_SUBTEXT)
	hint_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_body.add_child(hint_lbl)
	var step_def := rain_step(_challenge)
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
		UiStyleBuilder.apply_button_states(btn, false, UiStyleBuilder.COL_TEAL if c == 1 else UiStyleBuilder.COL_AMBER_BORDER, 14, 10, 8)
		btn.pressed.connect(_on_rain_pressed.bind(c))
		row.add_child(btn)
		_rain_btns.append(btn)


func _build_wind() -> void:
	var step_def := wind_step(_challenge)
	_vane = _WindVaneControl.new()
	_vane.custom_minimum_size = Vector2(220.0, 110.0)
	_vane.target_angle = int(step_def.get("target_angle_deg", 45))
	_vane.angle = _angle
	_vane.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_body.add_child(_vane)

	var hint_lbl := UiStyleBuilder.make_body_label(wind_hint(step_def), 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	hint_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_body.add_child(hint_lbl)

	_slider = HSlider.new()
	_slider.min_value = 0.0
	_slider.max_value = 90.0
	_slider.step = 15.0
	_slider.value = float(_angle)
	_slider.custom_minimum_size = Vector2(320.0, 24.0)
	_slider.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_slider.focus_mode = Control.FOCUS_NONE
	_slider.value_changed.connect(func(v: float) -> void:
		_angle = int(round(v / 15.0)) * 15
		if _vane != null:
			_vane.angle = _angle
		_refresh_footer()
	)
	_body.add_child(_slider)
	var release := UiStyleBuilder.make_amber_pill_button("放飞信羽", Vector2(140, 40))
	release.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	release.pressed.connect(_on_release_feather)
	_body.add_child(release)


func _build_tuning() -> void:
	var pet_tuning := int((_pet_def() as Dictionary).get("tuning", 50))
	var zone := tuning_zone(pet_tuning)
	var cap_lbl := UiStyleBuilder.make_body_label("把校准滑块移入高亮区", 13, UiStyleBuilder.COL_SUBTEXT)
	cap_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_body.add_child(cap_lbl)

	_slider_zone = _SliderZoneControl.new()
	_slider_zone.custom_minimum_size = Vector2(360.0, 46.0)
	_slider_zone.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_slider_zone.zone_lo = int(zone["lo"])
	_slider_zone.zone_hi = int(zone["hi"])
	_slider_zone.value = _tuning
	_slider_zone.max_value = 100.0
	_body.add_child(_slider_zone)

	_slider = HSlider.new()
	_slider.min_value = 0.0
	_slider.max_value = 100.0
	_slider.step = 5.0
	_slider.value = float(_tuning)
	_slider.custom_minimum_size = Vector2(360.0, 24.0)
	_slider.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_slider.focus_mode = Control.FOCUS_NONE
	_slider.value_changed.connect(func(v: float) -> void:
		_tuning = int(round(v / 5.0)) * 5
		if _slider_zone != null:
			_slider_zone.value = _tuning
		_refresh_footer()
	)
	_body.add_child(_slider)


func _on_bell_pressed(tone: int) -> void:
	if bool(_challenge.get("completed", false)):
		return
	var res := HabitatEcologyEngine.evaluate_habitat_step(_challenge, tone)
	_challenge = res["challenge"] as Dictionary
	_miss = not bool(res["correct"])
	_feedback = str(res["feedback"])
	_refresh_mechanism_light()
	_refresh_footer()


func _on_rain_pressed(col: int) -> void:
	if bool(_challenge.get("completed", false)):
		return
	var res := HabitatEcologyEngine.evaluate_habitat_step(_challenge, col)
	_challenge = res["challenge"] as Dictionary
	_miss = not bool(res["correct"])
	_feedback = str(res["feedback"])
	_refresh()
	_refresh_footer()


func _on_release_feather() -> void:
	if bool(_challenge.get("completed", false)):
		return
	var res := HabitatEcologyEngine.evaluate_habitat_step(_challenge, _angle)
	_challenge = res["challenge"] as Dictionary
	_miss = not bool(res["correct"])
	_feedback = str(res["feedback"])
	_refresh()
	_refresh_footer()


func _refresh_mechanism_light() -> void:
	# Bell mode keeps its widget tree; only progress + disabled state change.
	var steps: Array = _challenge.get("steps", []) as Array
	var done := int(_challenge.get("current_step", 0))
	for i in range(_bell_btns.size()):
		_bell_btns[i].disabled = bool(_challenge.get("completed", false))
	var prog := _body.get_child(_body.child_count - 1) as Label
	if prog != null and steps.size() > 0:
		prog.text = "已回应 %d / %d" % [done, steps.size()]


func _on_confirm() -> void:
	if _mode == "habitat":
		var result := HabitatEcologyEngine.complete_habitat_challenge(_challenge, WorldState)
		if not bool(result.get("ok", false)):
			_feedback = str(result.get("feedback", "结伴失败"))
			_refresh_footer()
			return
		var proof := capture_proof("habitat", {
			"habitat_id": str(result.get("habitat_id", "")),
			"tier": int(result.get("tier", 1)),
			"pet_id": str(result.get("pet_id", "")),
			"reward_shards": int(result.get("reward_shards", 0)),
		})
		WorldState.wild_capture_succeeded.emit(proof)
		WorldState.habitat_visit_finished.emit(
			str(result.get("habitat_id", "")), int(result.get("tier", 1)), result)
		WorldState.toast_requested.emit(str(result.get("feedback", "结伴成功！")))
		close_capture()
	else:
		var res := HabitatEcologyEngine.attempt_wild_capture(_comp_id, _capture_context)
		if bool(res.get("captured", false)):
			WorldState.add_companion(_comp_id, 1)
			WorldState.record_pet_capture(_comp_id)
			WorldState.companion_captured.emit(_comp_id, _tuning)
			WorldState.toast_requested.emit(str(res.get("feedback", "收服成功！")))
			close_capture()
		else:
			# Skyvale style ball throw layered on top of the ecology check: the
			# ecology engine decides whether a wild companion is capturable at all,
			# and PetCaptureSystem decides how hard this particular throw is. Failure
			# now reports a shake count and a reason instead of a flat message.
			var throw_res := _throw_capture_ball()
			if bool(throw_res.get("success", false)):
				WorldState.add_companion(_comp_id, 1)
				WorldState.record_pet_capture(_comp_id)
				WorldState.companion_captured.emit(_comp_id, _tuning)
				WorldState.toast_requested.emit(str(throw_res.get("feedback", "收服成功！")))
				close_capture()
			else:
				_feedback = str(throw_res.get("feedback", res.get("feedback", "收服失败")))
				_last_shakes = int(throw_res.get("shakes", 0))
				_refresh_footer()


## Runs one capture-ball throw for the current wild companion.
##
## The ball choice feeds PetCaptureSystem, which folds in HP remaining, level, any
## ailment and the familiarity the player has built up by meeting this species in
## the field. Returns the raw result plus a display string.
func _throw_capture_ball() -> Dictionary:
	var kit: Variant = load("res://core/PetCompanionKit.gd")
	if not is_instance_valid(kit):
		return {"success": false, "shakes": 0, "feedback": "捕能装置未就绪"}
	var balls: Array = kit.call("capture_balls") as Array
	if balls.is_empty():
		return {"success": false, "shakes": 0, "feedback": "捕能装置未就绪"}
	# Pick the strongest ball the player can still afford this attempt; a future
	# inventory pass can replace this with an explicit choice.
	var ball_id := str(balls[balls.size() - 1])
	var ctx := (_capture_context as Dictionary).duplicate(true)
	ctx["encounter_count"] = WorldState.pet_encounter_count(_comp_id)
	var out := kit.call("attempt_capture", ctx, ball_id, ctx) as Dictionary
	var shakes := int(out.get("shakes", 0))
	var ok := bool(out.get("success", false))
	var reason := str(out.get("reason", ""))
	if ok:
		return {"success": true, "shakes": 3, "feedback": "收服成功！"}
	var shake_txt := "它挣脱了" if shakes == 0 else ("差一点（%d 次摇晃）" % shakes)
	return {
		"success": false,
		"shakes": shakes,
		"feedback": (shake_txt + ("· " + reason if reason != "" else "")),
	}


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


## Wind-vane quadrant with launch needle + dashed target ray (HabitatVisit.tsx wind SVG).
class _WindVaneControl:
	extends Control

	var angle := 0
	var target_angle := 45

	func _draw() -> void:
		if size.x <= 4.0 or size.y <= 4.0:
			return
		var u := size.y / 66.0
		var origin := Vector2(15.0, 57.0) * u
		var col := UiStyleBuilder.COL_AMBER
		# Quadrant backdrop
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
		# Dashed target ray
		var ta := deg_to_rad(float(target_angle))
		_dashed_ray(origin, Vector2(cos(ta), -sin(ta)), 55.0 * u, UiStyleBuilder.COL_TEAL, u)
		# Launch needle
		var aa := deg_to_rad(float(angle))
		var dir := Vector2(cos(aa), -sin(aa))
		draw_line(origin, origin + dir * 44.0 * u, col, 3.0 * u, true)
		var tip := origin + dir * 52.0 * u
		var perp := Vector2(-dir.y, dir.x)
		var head := PackedVector2Array([tip, tip - dir * 9.0 * u + perp * 5.0 * u, tip - dir * 9.0 * u - perp * 5.0 * u])
		var hcols := PackedColorArray([col, col, col])
		draw_polygon(head, hcols)
		# Angle readout
		var f := ThemeDB.fallback_font
		draw_string(f, Vector2(82.0, 42.0) * u, "%d°" % angle, HORIZONTAL_ALIGNMENT_LEFT, -1.0, int(20.0 * u), UiStyleBuilder.COL_CREAM)

	func _dashed_ray(origin: Vector2, dir: Vector2, length: float, col: Color, u: float) -> void:
		var dash := 4.0 * u
		var gap := 3.0 * u
		var t := 0.0
		while t < length:
			var t2 := minf(t + dash, length)
			draw_line(origin + dir * t, origin + dir * t2, col, 2.4 * u, true)
			t = t2 + gap


## Tuning slider track with highlighted stability zone (CompanionCapture.tsx zone).
class _SliderZoneControl:
	extends Control

	var zone_lo := 40.0
	var zone_hi := 60.0
	var value := 50.0
	var max_value := 100.0

	func _draw() -> void:
		if size.x <= 4.0 or size.y <= 4.0:
			return
		var track_h := 12.0
		var y := (size.y - track_h) * 0.5
		var track := Rect2(0.0, y, size.x, track_h)
		var sb := UiStyleBuilder.make_amber_sunken_style(6, 0, 0)
		draw_style_box(sb, track)
		var lo_x := zone_lo / max_value * size.x
		var hi_x := zone_hi / max_value * size.x
		var zone_rect := Rect2(lo_x, y - 2.0, hi_x - lo_x, track_h + 4.0)
		draw_style_box(UiStyleBuilder.make_panel_style(
			Color(0.93, 0.68, 0.26, 0.34), UiStyleBuilder.COL_AMBER_BRIGHT, 6, 1, 0, 0), zone_rect)
		var vx := value / max_value * size.x
		draw_circle(Vector2(vx, size.y * 0.5), 8.0, UiStyleBuilder.COL_AMBER_BRIGHT)
		draw_arc(Vector2(vx, size.y * 0.5), 8.0, 0.0, TAU, 24, Color(0.2, 0.1, 0.04, 0.9), 2.0, true)