class_name WorldPreferencesOverlay
extends Control
## Ported from src/world/ui/WorldPreferences.tsx (74 lines) + worldPreferenceStore.ts.
## Audio/controls settings modal: master/music/effects volume sliders, camera
## sensitivity, caption size, status color scheme, reduced motion, and a 14-slot
## key rebinding grid with occupied-key swap semantics.

signal closed()

const VOLUME_IDS: Array[String] = ["master", "music", "effects"]
const VOLUME_LABELS: Array[String] = ["总音量", "音乐", "音效"]

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func volume_percent(v01: float) -> int:
	return int(round(clampf(v01, 0.0, 1.0) * 100.0))


static func sensitivity_text(s: float) -> String:
	return "%.1f 倍" % clampf(s, 0.5, 2.0)


static func captions_percent(c: float) -> int:
	return int(round(clampf(c, 1.0, 1.5) * 100.0))


static func binding_label(action: String, current_key: String, binding: bool) -> String:
	var lbl := str(GameData.WORLD_KEY_LABELS.get(action, action))
	return "%s · %s" % [lbl, "请按键" if binding else GameData.format_world_key(current_key)]


static func rebind_status(old_status: String, action: String, ok: bool) -> String:
	if ok:
		return "%s键已更新。" % str(GameData.WORLD_KEY_LABELS.get(action, action))
	return "请选择字母、数字、空格或 Shift。"


# ----------------------------------------------------------------------------
# Instance state & UI
# ----------------------------------------------------------------------------

var _binding_action := ""
var _status := ""

var _panel: PanelContainer
var _sliders: Dictionary = {}
var _slider_outputs: Dictionary = {}
var _sens_slider: HSlider
var _sens_out: Label
var _cap_slider: HSlider
var _cap_out: Label
var _color_option: OptionButton
var _motion_check: CheckBox
var _bind_box: GridContainer
var _status_lbl: Label


func _ready() -> void:
	name = "WorldPreferencesOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()
	WorldState.world_preferences_changed.connect(func() -> void:
		if visible:
			_refresh_from_state()
	)


func _input(event: InputEvent) -> void:
	if not visible:
		return
	# Key capture mode: swallow everything except the rebinding flow.
	if _binding_action != "":
		if event is InputEventKey:
			var ke := event as InputEventKey
			if ke.pressed and not ke.echo:
				if ke.keycode == KEY_ESCAPE:
					_binding_action = ""
					_status = ""
				elif ke.keycode == KEY_TAB:
					pass # Tab never rebinds (TSX ignores it)
				else:
					var key_name := _key_from_event(ke)
					if key_name != "":
						var ok := WorldState.rebind_world_key(_binding_action, key_name)
						_status = rebind_status(_status, _binding_action, ok)
						if ok:
							_binding_action = ""
				_refresh_bindings()
				_refresh_status()
				get_viewport().set_input_as_handled()
		return
	if event.is_action_pressed("ui_cancel") or (
		event is InputEventKey
		and (event as InputEventKey).pressed
		and not (event as InputEventKey).echo
		and (event as InputEventKey).keycode == KEY_ESCAPE
	):
		close_prefs()
		get_viewport().set_input_as_handled()


static func _key_from_event(ke: InputEventKey) -> String:
	## Normalize a key event to the worldPreferenceStore key space.
	if ke.unicode != 0:
		var c := char(ke.unicode)
		var lower := c.to_lower()
		if lower.length() == 1:
			return lower
	# Fallback: physical keycode names for special keys
	match ke.keycode:
		KEY_SPACE:
			return " "
		KEY_SHIFT:
			return "shift"
	return ""


func _build_ui() -> void:
	add_child(UiStyleBuilder.make_amber_backdrop())
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(center)

	_panel = PanelContainer.new()
	_panel.custom_minimum_size = Vector2(640.0, 560.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(_panel)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	_panel.add_child(v)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	v.add_child(head)
	head.add_child(UiStyleBuilder.menu_icon("timing",40.0))
	head.add_child(UiStyleBuilder.make_title_label("音频与操作设置", 19))
	var head_spacer := Control.new()
	head_spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(head_spacer)
	var close_btn := UiStyleBuilder.make_circle_close_button(36.0)
	close_btn.pressed.connect(close_prefs)
	head.add_child(close_btn)
	v.add_child(UiStyleBuilder.make_amber_divider(2))

	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	v.add_child(scroll)
	var sv := VBoxContainer.new()
	sv.add_theme_constant_override("separation", 10)
	sv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(sv)

	# Volume sliders
	for i in range(VOLUME_IDS.size()):
		sv.add_child(_build_slider_row(VOLUME_LABELS[i], VOLUME_IDS[i], 0.0, 100.0, 5.0))
	# Sensitivity
	_sens_slider = null
	var sens_row := _build_slider_row("镜头灵敏度", "sensitivity", 0.5, 2.0, 0.1)
	sv.add_child(sens_row)
	# Captions
	var cap_row := _build_slider_row("字幕大小", "captions", 1.0, 1.5, 0.1)
	sv.add_child(cap_row)

	# Color scheme + reduced motion
	var color_row := HBoxContainer.new()
	color_row.add_theme_constant_override("separation", 10)
	sv.add_child(color_row)
	color_row.add_child(UiStyleBuilder.make_body_label("状态配色", 13))
	_color_option = OptionButton.new()
	_color_option.custom_minimum_size = Vector2(200.0, 36.0)
	_color_option.focus_mode = Control.FOCUS_NONE
	_color_option.add_item("标准", 0)
	_color_option.add_item("蓝橙高对比", 1)
	_color_option.item_selected.connect(func(idx: int) -> void:
		WorldState.update_world_preferences({"colors": "blue-amber" if idx == 1 else "standard"})
		WorldState.apply_audio_preferences()
	)
	color_row.add_child(_color_option)
	var color_spacer := Control.new()
	color_spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	color_row.add_child(color_spacer)

	_motion_check = CheckBox.new()
	_motion_check.text = "减少动态效果"
	_motion_check.focus_mode = Control.FOCUS_NONE
	_motion_check.toggled.connect(func(on: bool) -> void:
		(WorldState.world_preferences as Dictionary)["reduced_motion"] = on
		WorldState.world_preferences_changed.emit()
	)
	sv.add_child(_motion_check)

	sv.add_child(UiStyleBuilder.make_amber_divider(4))
	sv.add_child(UiStyleBuilder.make_title_label("按键重映射", 15))
	_bind_box = GridContainer.new()
	_bind_box.columns = 3
	_bind_box.add_theme_constant_override("h_separation", 8)
	_bind_box.add_theme_constant_override("v_separation", 8)
	sv.add_child(_bind_box)

	var reset_row := HBoxContainer.new()
	reset_row.add_theme_constant_override("separation", 10)
	sv.add_child(reset_row)
	var reset_btn := UiStyleBuilder.make_amber_pill_button("恢复默认", Vector2(120, 38))
	reset_btn.pressed.connect(func() -> void:
		WorldState.reset_world_keys()
		_status = "已恢复默认按键。"
		_binding_action = ""
		_refresh_bindings()
		_refresh_status()
		WorldState.apply_audio_preferences()
	)
	reset_row.add_child(reset_btn)
	_status_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_EMERALD)
	_status_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	reset_row.add_child(_status_lbl)


func _build_slider_row(label_text: String, pref_key: String, min_v: float, max_v: float, step_v: float) -> Control:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	row.add_child(UiStyleBuilder.make_body_label(label_text, 13, UiStyleBuilder.COL_SUBTEXT))
	var slider := HSlider.new()
	slider.min_value = min_v
	slider.max_value = max_v
	slider.step = step_v
	slider.custom_minimum_size = Vector2(240.0, 24.0)
	slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	slider.focus_mode = Control.FOCUS_NONE
	row.add_child(slider)
	var out := UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_AMBER_BRIGHT)
	out.custom_minimum_size = Vector2(64.0, 0.0)
	row.add_child(out)

	if pref_key in VOLUME_IDS:
		_sliders[pref_key] = slider
		_slider_outputs[pref_key] = out
		slider.value_changed.connect(func(val: float) -> void:
			var vols: Dictionary = (WorldState.world_preferences as Dictionary).get("volumes", {}) as Dictionary
			vols[pref_key] = val / 100.0
			WorldState.update_world_preferences({"volumes": vols})
			WorldState.apply_audio_preferences()
			out.text = "%d%%" % int(round(val))
		)
	elif pref_key == "sensitivity":
		_sens_slider = slider
		_sens_out = out
		slider.value_changed.connect(func(val: float) -> void:
			WorldState.update_world_preferences({"sensitivity": val})
			out.text = sensitivity_text(val)
		)
	elif pref_key == "captions":
		_cap_slider = slider
		_cap_out = out
		slider.value_changed.connect(func(val: float) -> void:
			WorldState.update_world_preferences({"captions": val})
			out.text = "%d%%" % captions_percent(val)
		)
	return row


func open_prefs() -> void:
	visible = true
	WorldState.ui_modal_open = true
	_binding_action = ""
	_status = ""
	_refresh_from_state()


func close_prefs() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _refresh_from_state() -> void:
	var prefs: Dictionary = WorldState.world_preferences
	var vols: Dictionary = prefs.get("volumes", {}) as Dictionary
	for vid in VOLUME_IDS:
		var slider: HSlider = _sliders[vid]
		var out: Label = _slider_outputs[vid]
		slider.set_pressed_no_signal(clampf(float(vols.get(vid, 0.7)), 0.0, 1.0) * 100.0)
		out.text = "%d%%" % volume_percent(float(vols.get(vid, 0.7)))
	if _sens_slider != null:
		_sens_slider.set_pressed_no_signal(clampf(float(prefs.get("sensitivity", 1.0)), 0.5, 2.0))
		_sens_out.text = sensitivity_text(float(prefs.get("sensitivity", 1.0)))
	if _cap_slider != null:
		_cap_slider.set_pressed_no_signal(clampf(float(prefs.get("captions", 1.0)), 1.0, 1.5))
		_cap_out.text = "%d%%" % captions_percent(float(prefs.get("captions", 1.0)))
	if _color_option != null:
		_color_option.select(1 if str(prefs.get("colors", "standard")) == "blue-amber" else 0)
	if _motion_check != null:
		_motion_check.set_pressed_no_signal(bool(prefs.get("reduced_motion", false)))
	_refresh_bindings()
	_refresh_status()


func _refresh_bindings() -> void:
	for ch in _bind_box.get_children():
		ch.queue_free()
	var keys: Dictionary = (WorldState.world_preferences as Dictionary).get("keys", {}) as Dictionary
	var actions: Array = GameData.DEFAULT_WORLD_KEYS.keys()
	for action_v in actions:
		var action := str(action_v)
		var btn := UiStyleBuilder.make_amber_pill_button(
			binding_label(action, str(keys.get(action, "")), _binding_action == action),
			Vector2(150, 36),
			UiStyleBuilder.COL_AMBER_BORDER_STRONG if _binding_action == action else UiStyleBuilder.COL_AMBER_BORDER,
			_binding_action == action
		)
		btn.pressed.connect(func() -> void:
			_binding_action = action if _binding_action != action else ""
			_refresh_bindings()
		)
		_bind_box.add_child(btn)


func _refresh_status() -> void:
	_status_lbl.text = _status
	_status_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_CORAL if _status.contains("请选择") else UiStyleBuilder.COL_EMERALD)