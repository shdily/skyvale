class_name TouchControlsHud
extends Control
## Layout is in the web field's 932 × 430 safe canvas. The photo toolbar
## stays in viewport units so captured photos and their crop don't change.
signal inspect_requested(id: String)
signal travel_chart_requested()
signal astrolabe_requested()
signal companion_roster_requested()
signal knowledge_shortcut_requested()
## Skyvale gameplay overlays. The HUD is the only player-facing surface, so an
## overlay without a button here is effectively unshipped.
signal party_setup_requested()
signal pet_dex_requested()
signal item_bag_requested()
signal backup_requested()
signal photo_mode_toggled(active: bool)
signal photo_capture_requested()
signal interact_triggered(prompt: Dictionary)

const SANCTUARY_NAMES := {
	"dawn-cavern": "萤晶洞窟",
	"waterfall-grotto": "飞瀑花庭",
	"mirror-illusion": "月镜水廊",
	"tide-echo-ruins": "潮汐圣殿",
	"amber-greenhouse": "晴岚花房",
	"starlight-observatory": "星穹天象台",
}

const WEATHER_LABELS := {
	"clear": "晴空",
	"golden": "金辉",
	"sunset": "夕照",
	"rain": "细雨",
	"night": "星夜",
	"starlight": "星夜",
	"snow": "霜雪",
}

var _safe_root: Control
var _hud_chrome_root: Control
var _photo_bar_wrap: Control
var _photo_bar: PanelContainer
var _shutter_flash: ColorRect
var _photo_mode_active: bool = false
var _joystick_pad: _VirtualJoystickControl
var _compass: _CompassStripControl
var _buttons: Array[Button] = []
var _members: Array[Button] = []
var _party_ids: Array[String] = []
var _party_expanded := true
var _party_dock: Panel
var _pilot_expanded := true
var _pilot: Button
var _fold: Button
var _region_label: Label
var _gauge: Control
var _stamina: ColorRect
var _energy: Label
var _quest_title_label: Label
var _quest_desc_label: Label
var _weather: Label
var _bag_toggle_btn: Button
var _bag_drawer_panel: Panel
var _bag_drawer_open := false
var _quality_btn: Label
var _perf_panel: PanelContainer
var _perf_label: Label
var _perf_expanded := false
var _perf_accum := 0.0
var _fly_btn: Button
var _sprint_btn: Button
var _is_flying := false
var _last_sprint_visual := -1
var _look_finger := -1
var _look_last_pos := Vector2.ZERO
var _focused_prompt: Dictionary = {}
var _interact_card: PanelContainer
var _interact_btn: Button
var _interact_title_label: Label
var _interact_hint_label: Label
var _target := Vector2.INF

func _ready() -> void:
	name = "TouchControlsHud"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	theme = UiStyleBuilder.build_theme()

	_build_ui()
	_apply_safe_area()
	resized.connect(_apply_safe_area)

	WorldState.state_changed.connect(_refresh_all)
	WorldState.companion_switched.connect(_on_companion_switched)
	WorldState.party_updated.connect(_on_party_updated)
	WorldState.weather_changed.connect(_on_atmosphere_changed)
	WorldState.time_of_day_changed.connect(_on_time_changed)
	WorldState.region_changed.connect(_on_region_changed)
	WorldState.interactable_focused.connect(_on_interactable_focused)
	GraphicsManager.tier_changed.connect(_on_tier_changed)

	_refresh_all()
	_on_interactable_focused({})


func _build_ui() -> void:
	_safe_root = Control.new()
	_safe_root.name = "SafeAreaRoot"
	_safe_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_safe_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_safe_root)

	_hud_chrome_root = Control.new()
	_hud_chrome_root.name = "HudChromeRoot"
	_hud_chrome_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_safe_root.add_child(_hud_chrome_root)


	_build_navigation()
	_build_actions()
	_build_interact_card()
	_build_drawer()
	_build_photo_mode_ui()
	visibility_changed.connect(_release_controls)


func _release_controls() -> void:
	if not is_visible_in_tree() or _photo_mode_active:
		_look_finger = -1
		_joystick_pad._reset_stick()
		WorldState.touch_sprint = false
		set_bag_drawer_open(false)


func _mark(parent: Control, key: String, center: Vector2, side: float) -> TextureRect:
	var art := TextureRect.new()
	art.name = "Art"
	art.texture = FieldArt.icon(key)
	art.z_index = 1
	art.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	art.mouse_filter = MOUSE_FILTER_IGNORE
	art.size = Vector2.ONE * side
	art.position = center - art.size * 0.5
	parent.add_child(art)
	return art


func _text(parent: Control, value: String, rect: Rect2, px: int = 11, outline: int = 3) -> Label:
	var lbl := Label.new()
	lbl.mouse_filter = MOUSE_FILTER_IGNORE
	lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	# Double-resolution glyphs keep the 430 px canvas crisp on stretched viewports.
	var factor := 1 if parent is Container else 2
	lbl.scale = Vector2.ONE / float(factor)
	lbl.add_theme_font_override("font", UiStyleBuilder.make_cjk_font(700))
	lbl.add_theme_color_override("font_shadow_color", Color.TRANSPARENT)
	lbl.add_theme_font_size_override("font_size", px * factor)
	lbl.add_theme_color_override("font_color", Color("fffcf2"))
	lbl.add_theme_color_override("font_outline_color", Color("262036d4"))
	lbl.add_theme_constant_override("outline_size", outline * factor)
	lbl.text = value
	lbl.z_index = 2
	lbl.position = rect.position
	lbl.size = rect.size * factor
	parent.add_child(lbl)
	return lbl


func _button(parent: Control, id: String, center: Vector2, extent: Vector2, action: Callable, anchor := Vector2.ZERO) -> Button:
	var btn := Button.new()
	btn.name = id
	btn.accessibility_name = id
	btn.focus_mode = FOCUS_NONE
	btn.mouse_default_cursor_shape = CURSOR_POINTING_HAND
	var blank := StyleBoxEmpty.new()
	for state in ["normal", "pressed", "hover", "disabled", "focus"]:
		btn.add_theme_stylebox_override(state, blank)
	parent.add_child(btn)
	btn.anchor_left = anchor.x
	btn.anchor_right = anchor.x
	btn.anchor_top = anchor.y
	btn.anchor_bottom = anchor.y
	btn.size = extent
	btn.position = parent.size * anchor + center - extent * 0.5
	btn.pivot_offset = extent * 0.5
	btn.pressed.connect(action)
	btn.button_down.connect(func() -> void: btn.scale = Vector2.ONE * 0.91)
	btn.button_up.connect(func() -> void: btn.scale = Vector2.ONE)
	_buttons.append(btn)
	return btn


func _build_navigation() -> void:
	var root := _hud_chrome_root
	# Skyvale Field Almanac HUD: Top-left telemetry card, top-center astrolabe capsule,
	# top-right segmented instrument bar, and bottom-center horizontal companion dock.
	_pilot = _button(root, "Pilot", Vector2(114, 30), Vector2(204, 44), func() -> void: set_pilot_expanded(not _pilot_expanded))
	var pilot_bg := UiStyleBuilder.make_panel_style(Color("0d2233d8"), Color("7de0ce70"), 12, 1, 0, 0)
	for st in ["normal", "hover", "pressed"]:
		_pilot.add_theme_stylebox_override(st, pilot_bg)
	_mark(_pilot, "star", Vector2(14, 14), 14)
	_region_label = _text(_pilot, "", Rect2(26, 4, 170, 18), 12)
	_region_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	var mode := _text(_pilot, "野考探索", Rect2(26, 23, 56, 15), 10)
	mode.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	mode.add_theme_color_override("font_color", Color("9ce6d9"))
	_gauge = Control.new()
	_gauge.mouse_filter = MOUSE_FILTER_IGNORE
	_pilot.add_child(_gauge)
	_mark(_gauge, "shield", Vector2(88, 25), 15)
	var track := Panel.new()
	track.mouse_filter = MOUSE_FILTER_IGNORE
	track.position = Vector2(99, 21)
	track.size = Vector2(46, 8)
	track.add_theme_stylebox_override("panel", UiStyleBuilder.make_panel_style(Color("081826"), Color("7de0ce88"), 4, 1, 0, 0))
	_gauge.add_child(track)
	_stamina = ColorRect.new()
	_stamina.mouse_filter = MOUSE_FILTER_IGNORE
	_stamina.color = Color("68d9be")
	_stamina.position = Vector2(2, 2)
	_stamina.size = Vector2(42, 4)
	track.add_child(_stamina)
	_energy = _text(_gauge, "100/100", Rect2(148, 17, 50, 16), 10)

	var bearing := _button(root, "Bearing", Vector2(0, 27), Vector2(264, 38), _on_shortcut_map, Vector2(0.5, 0))
	var bearing_bg := UiStyleBuilder.make_panel_style(Color("0d2233cc"), Color("7de0ce66"), 19, 1, 0, 0)
	for st in ["normal", "hover", "pressed"]:
		bearing.add_theme_stylebox_override(st, bearing_bg)
	_compass = _CompassStripControl.new()
	_compass.mouse_filter = MOUSE_FILTER_IGNORE
	_compass.size = bearing.size
	bearing.add_child(_compass)
	_mark(bearing, "pointer", Vector2(132, 16), 17)
	_text(bearing, "", Rect2(93, 21, 78, 16), 11).name = "Range"

	var util_bar := Panel.new()
	util_bar.name = "UtilityBar"
	util_bar.mouse_filter = MOUSE_FILTER_IGNORE
	util_bar.anchor_left = 1.0
	util_bar.anchor_right = 1.0
	util_bar.position = Vector2(-166, 8)
	util_bar.size = Vector2(154, 44)
	util_bar.add_theme_stylebox_override("panel", UiStyleBuilder.make_panel_style(Color("0d2233d8"), Color("7de0ce66"), 12, 1, 0, 0))
	root.add_child(util_bar)
	for spec in [["map", -138, "旅行地图", _on_shortcut_map], ["panels", -89, "伙伴图鉴", _on_shortcut_roster], ["bag", -40, "行囊", _toggle_bag]]:
		var b := _button(root, spec[0], Vector2(spec[1], 30), Vector2(42, 38), spec[3], Vector2.RIGHT)
		_mark(b, spec[0], Vector2(21, 19), 24)
		b.tooltip_text = spec[2]
		b.accessibility_name = spec[2]
		if spec[0] == "bag":
			_bag_toggle_btn = b

	# Bottom-center horizontal Companion Squad Dock (replaces left-edge vertical pet column)
	_party_dock = Panel.new()
	_party_dock.name = "PartyDock"
	_party_dock.mouse_filter = MOUSE_FILTER_IGNORE
	_party_dock.anchor_left = 0.5
	_party_dock.anchor_right = 0.5
	_party_dock.anchor_top = 1.0
	_party_dock.anchor_bottom = 1.0
	_party_dock.position = Vector2(-188, -58)
	_party_dock.size = Vector2(342, 52)
	_party_dock.add_theme_stylebox_override("panel", UiStyleBuilder.make_panel_style(Color("0d2233d8"), Color("7de0ce66"), 13, 1, 0, 0))
	root.add_child(_party_dock)

	_fold = _button(root, "PartyFold", Vector2(-162, -32), Vector2(40, 44), func() -> void: set_party_expanded(not _party_expanded), Vector2(0.5, 1.0))
	_mark(_fold, "fold", Vector2(20, 22), 38)
	for i in range(6):
		var b := _button(root, "Member%d" % (i + 1), Vector2(-114 + 48 * i, -32), Vector2(44, 44), _pick_member.bind(i), Vector2(0.5, 1.0))
		_mark(b, "foundation_face", Vector2(22, 22), 44)
		_text(b, "", Rect2(3, 3, 15, 14), 9, 0).name = "Slot"
		_members.append(b)


func _build_actions() -> void:
	_joystick_pad = _VirtualJoystickControl.new()
	_joystick_pad.name = "Joystick"
	_hud_chrome_root.add_child(_joystick_pad)
	_joystick_pad.set_anchors_preset(PRESET_BOTTOM_LEFT)
	_joystick_pad.size = Vector2(104, 104)
	_joystick_pad.position = Vector2(16, _hud_chrome_root.size.y - 114)

	# Bottom-right 2x3 chamfered action keycap deck (replaces curved radial arc)
	var deck := Panel.new()
	deck.name = "ActionDeck"
	deck.mouse_filter = MOUSE_FILTER_IGNORE
	deck.anchor_left = 1.0
	deck.anchor_right = 1.0
	deck.anchor_top = 1.0
	deck.anchor_bottom = 1.0
	deck.position = Vector2(-228, -118)
	deck.size = Vector2(216, 110)
	deck.add_theme_stylebox_override("panel", UiStyleBuilder.make_panel_style(Color("0d2233d8"), Color("7de0ce66"), 14, 1, 0, 0))
	_hud_chrome_root.add_child(deck)

	_action("jump", "跳跃", -193, -89, func() -> void: WorldState.touch_jump_pressed = true)
	_action("touch", "互动", -131, -89, _on_interact_pressed)
	_fly_btn = _action("flight", "乘风", -54, -89, func() -> void: WorldState.touch_flight_pressed = true)
	_sprint_btn = _action("sprint", "奔跑", -193, -37, _on_sprint_toggled)
	_action("evade", "闪避", -131, -37, func() -> void: WorldState.touch_dodge_pressed = true)
	_action("call", "出战", -54, -37, func() -> void: WorldState.touch_skill_pressed = true)


func _action(id: String, caption: String, x: int, y: int, action: Callable) -> Button:
	var lead := id == "call"
	var wide := lead or id == "flight"
	var extent := Vector2(72 if wide else 56, 46)
	var b := _button(_hud_chrome_root, id, Vector2(x, y), extent, action, Vector2.ONE)
	var c := extent * 0.5
	var key_style := UiStyleBuilder.make_panel_style(
		Color("e8b964") if lead else Color("123042d4"),
		Color("fff1c6") if lead else Color("7de0ce59"),
		10 if lead else 9,
		2 if lead else 1,
		0, 0
	)
	for st in ["normal", "hover", "pressed"]:
		b.add_theme_stylebox_override(st, key_style)
	_mark(b, id, Vector2(c.x, 16), 24 if lead else 22)
	b.accessibility_name = caption
	var lbl := _text(b, caption, Rect2(0, 27, extent.x, 16), 10, 0 if lead else 2)
	lbl.name = "Caption"
	if lead:
		lbl.add_theme_color_override("font_color", Color("0f2433"))
	return b


func _on_shortcut_party() -> void:
	party_setup_requested.emit()


func _on_shortcut_dex() -> void:
	pet_dex_requested.emit()


func _on_shortcut_item_bag() -> void:
	item_bag_requested.emit()


func _toggle_bag() -> void:
	set_bag_drawer_open(not _bag_drawer_open)


func _build_drawer() -> void:
	var panel := Panel.new()
	panel.name = "TravelBag"
	panel.z_index = 5
	_bag_drawer_panel = panel
	_hud_chrome_root.add_child(panel)
	panel.set_anchors_preset(PRESET_TOP_RIGHT)
	panel.size = Vector2(380, 310)
	panel.position = Vector2(_hud_chrome_root.size.x - 399, 66)
	panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(16,0,0))
	_weather = _text(panel, "", Rect2(20, 11, 300, 24), 15)
	_weather.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	var close := _button(panel, "Close", Vector2(351, 24), Vector2(44, 44), _toggle_bag)
	_mark(close, "close", Vector2(22, 22), 22)
	var list := [
		["map", "旅行地图", _on_shortcut_map], ["panels", "伙伴图鉴", _on_shortcut_roster],
		["workshop", "星盘训练", _on_shortcut_astrolabe], ["letter", "知识试炼", _on_shortcut_knowledge],
		["camera", "摄影", _on_shortcut_photo], ["bag", "保存旅途", _on_shortcut_save],
		["clear", "画质", _cycle_quality_tier], ["timing", "性能", _toggle_perf_panel],
		["panels", "编队", _on_shortcut_party], ["panels", "图鉴", _on_shortcut_dex],
		["bag", "道具", _on_shortcut_item_bag], ["guide", "备份恢复", _on_shortcut_backup],
	]
	for i in range(list.size()):
		var spec: Array = list[i]
		var b := UiStyleBuilder.make_amber_pill_button("", Vector2(82, 60))
		panel.add_child(b)
		b.position = Vector2(17 + (i % 4) * 88, 45 + floori(i / 4.0) * 65)
		UiStyleBuilder.apply_button_states(b, false, UiStyleBuilder.COL_AMBER_BORDER, 10, 3, 2)
		b.accessibility_name = spec[1]
		_mark(b, spec[0], Vector2(41, 19), 32)
		var label := _text(b, spec[1], Rect2(0, 34, 82, 22), 14, 0)
		b.add_theme_stylebox_override("normal", StyleBoxEmpty.new())
		b.pressed.connect(spec[2])
		if i == 6:
			_quality_btn = label
	_quest_title_label = _text(panel, "", Rect2(21, 241, 338, 22), 15)
	_quest_title_label.add_theme_color_override("font_color", Color("ffde96"))
	_quest_title_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	_quest_desc_label = _text(panel, "", Rect2(21, 265, 338, 24), 13)
	_quest_desc_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	panel.hide()

	_perf_panel = PanelContainer.new()
	_hud_chrome_root.add_child(_perf_panel)
	_perf_panel.set_anchors_preset(PRESET_CENTER_TOP)
	_perf_panel.position = Vector2(_hud_chrome_root.size.x / 2.0 - 140, 53)
	_perf_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_panel_style(Color("191e2db8"), Color("856f4c"), 9, 1, 7, 2))
	_perf_label = _text(_perf_panel, "", Rect2(), 11)
	_perf_label.custom_minimum_size.x = 266
	_perf_panel.hide()


func set_pilot_expanded(expanded: bool) -> void:
	_pilot_expanded = expanded
	for item in _pilot.get_children():
		item.visible = expanded or item.name == "Art"
	_pilot.size.x = 204 if expanded else 36
	_pilot.pivot_offset.x = _pilot.size.x * 0.5


func is_pilot_expanded() -> bool:
	return _pilot_expanded


func set_party_expanded(expanded: bool) -> void:
	_party_expanded = expanded
	_fold.get_node("Art").texture = FieldArt.icon("fold" if expanded else "unfold")
	_refresh_party_bar()


func is_party_expanded() -> bool:
	return _party_expanded


func set_bag_drawer_open(open: bool) -> void:
	_bag_drawer_open = open
	_bag_drawer_panel.visible = open
	_interact_card.visible = not open and not _focused_prompt.is_empty()
	_bag_toggle_btn.get_node("Art").texture = FieldArt.icon("close" if open else "bag")
	_perf_panel.visible = _perf_expanded and not open
	if open:
		_refresh_top_info()
		_refresh_default_quest()


func is_bag_drawer_open() -> bool:
	return _bag_drawer_open


func _build_interact_card() -> void:
	_interact_card = PanelContainer.new()
	_interact_card.z_index = 4
	_interact_card.name = "InteractPromptCard"
	_interact_card.anchor_left = 1.0
	_interact_card.anchor_right = 1.0
	_interact_card.anchor_top = 0.5
	_interact_card.anchor_bottom = 0.5
	_interact_card.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	_interact_card.offset_left = -360.0
	_interact_card.offset_right = -24.0
	_interact_card.offset_top = -66.0
	_interact_card.offset_bottom = 4.0
	_interact_card.custom_minimum_size = Vector2(300.0, 0.0)
	_interact_card.add_theme_stylebox_override(
		"panel",
		UiStyleBuilder.make_panel_style(UiStyleBuilder.COL_AMBER_GLASS, UiStyleBuilder.COL_AMBER_TOP_GLOW, 18, 2, 12, 8)
	)
	_interact_card.visible = false
	_hud_chrome_root.add_child(_interact_card)

	var hbox := HBoxContainer.new()
	hbox.add_theme_constant_override("separation", 10)
	hbox.alignment = BoxContainer.ALIGNMENT_CENTER
	_interact_card.add_child(hbox)

	var text_col := VBoxContainer.new()
	text_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	text_col.custom_minimum_size = Vector2(180.0, 0.0)
	text_col.add_theme_constant_override("separation", 2)
	hbox.add_child(text_col)

	_interact_title_label = UiStyleBuilder.make_title_label("互动目标", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_interact_title_label.custom_minimum_size = Vector2(180.0, 0.0)
	_interact_title_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	text_col.add_child(_interact_title_label)

	_interact_hint_label = UiStyleBuilder.make_body_label("点击或按 F 键互动", 11, UiStyleBuilder.COL_SUBTEXT)
	_interact_hint_label.custom_minimum_size = Vector2(180.0, 0.0)
	_interact_hint_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	text_col.add_child(_interact_hint_label)

	_interact_btn = UiStyleBuilder.make_amber_action_button("互动 F", Vector2(88, 38))
	_interact_btn.add_theme_font_size_override("font_size", 13)
	_interact_btn.pressed.connect(_on_interact_pressed)
	hbox.add_child(_interact_btn)


func _build_photo_mode_ui() -> void:
	_photo_bar_wrap = Control.new()
	_photo_bar_wrap.name = "PhotoModeWrap"
	_photo_bar_wrap.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_photo_bar_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_photo_bar_wrap.visible = false
	_safe_root.add_child(_photo_bar_wrap)

	var hint_pill := PanelContainer.new()
	hint_pill.anchor_left = 0.5
	hint_pill.anchor_right = 0.5
	hint_pill.anchor_top = 0.0
	hint_pill.offset_left = -200.0
	hint_pill.offset_right = 200.0
	hint_pill.offset_top = 4.0
	hint_pill.offset_bottom = 36.0
	hint_pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hint_pill.add_theme_stylebox_override(
		"panel",
		UiStyleBuilder.make_panel_style(UiStyleBuilder.COL_AMBER_GLASS_LIGHT, UiStyleBuilder.COL_AMBER_BORDER, 999, 1, 14, 4)
	)
	_photo_bar_wrap.add_child(hint_pill)
	var hint_lbl := UiStyleBuilder.make_body_label("摄影模式 · 拖拽旋转镜头 · 滚轮推拉景深 · 隐藏全部 HUD", 12, UiStyleBuilder.COL_CREAM)
	hint_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hint_pill.add_child(hint_lbl)

	_photo_bar = PanelContainer.new()
	_photo_bar.anchor_left = 0.5
	_photo_bar.anchor_right = 0.5
	_photo_bar.anchor_top = 1.0
	_photo_bar.anchor_bottom = 1.0
	_photo_bar.offset_left = -256.0
	_photo_bar.offset_right = 256.0
	_photo_bar.offset_top = -60.0
	_photo_bar.offset_bottom = -6.0
	_photo_bar.add_theme_stylebox_override(
		"panel",
		UiStyleBuilder.make_panel_style(UiStyleBuilder.COL_AMBER_GLASS, UiStyleBuilder.COL_AMBER_BORDER_STRONG, 999, 2, 16, 8)
	)
	_photo_bar_wrap.add_child(_photo_bar)

	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 8)
	_photo_bar.add_child(row)

	var snap_btn := UiStyleBuilder.make_amber_action_button("◉ 拍摄保存 PNG", Vector2(148, 36))
	snap_btn.add_theme_font_size_override("font_size", 13)
	snap_btn.pressed.connect(func() -> void: photo_capture_requested.emit())
	row.add_child(snap_btn)

	var weather_btn := UiStyleBuilder.make_amber_pill_button("切换天象", Vector2(86, 36), UiStyleBuilder.COL_TEAL)
	weather_btn.pressed.connect(_cycle_photo_weather)
	row.add_child(weather_btn)

	var time_btn := UiStyleBuilder.make_amber_pill_button("时刻 +2h", Vector2(86, 36), UiStyleBuilder.COL_AMBER)
	time_btn.pressed.connect(func() -> void: WorldState.set_time_of_day(WorldState.time_of_day + 2.0))
	row.add_child(time_btn)

	var exit_btn := UiStyleBuilder.make_amber_pill_button("✕ 退出", Vector2(84, 36), UiStyleBuilder.COL_CORAL)
	exit_btn.pressed.connect(func() -> void: set_photo_mode(false))
	row.add_child(exit_btn)

	_shutter_flash = ColorRect.new()
	_shutter_flash.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_shutter_flash.color = Color(1.0, 0.99, 0.95, 0.0)
	_shutter_flash.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_shutter_flash.visible = false
	add_child(_shutter_flash)


# =========================================================================
# Photo mode has its own toolbar outside the scaled field canvas.
# =========================================================================
func set_photo_mode(active: bool) -> void:
	if _photo_mode_active == active:
		return
	if active:
		set_bag_drawer_open(false)
	_photo_mode_active = active
	_release_controls()
	if _hud_chrome_root != null:
		_hud_chrome_root.visible = not active
	if _photo_bar_wrap != null:
		_photo_bar_wrap.visible = active
	photo_mode_toggled.emit(active)


func is_photo_mode_active() -> bool:
	return _photo_mode_active


func set_photo_chrome_visible(show_bar: bool) -> void:
	if _photo_bar_wrap != null:
		_photo_bar_wrap.visible = show_bar and _photo_mode_active


func play_shutter_flash() -> void:
	if _shutter_flash == null:
		return
	_shutter_flash.visible = true
	_shutter_flash.color = Color(1.0, 0.99, 0.95, 0.85)
	var tw := create_tween()
	tw.tween_property(_shutter_flash, "color:a", 0.0, 0.28)
	tw.tween_callback(func() -> void: _shutter_flash.visible = false)


func _cycle_photo_weather() -> void:
	var order: Array[String] = ["clear", "golden", "sunset", "rain", "night"]
	var idx := order.find(WorldState.current_weather)
	var next_w: String = order[(idx + 1) % order.size()]
	WorldState.set_weather(next_w)
	WorldState.toast_requested.emit("摄影天象：%s" % str(WEATHER_LABELS.get(next_w, next_w)))


func _apply_safe_area() -> void:
	if _safe_root == null:
		return
	var vp_size := get_viewport_rect().size
	if vp_size.x <= 1.0 or vp_size.y <= 1.0:
		return
	var win_size := Vector2(DisplayServer.window_get_size())
	var safe := DisplayServer.get_display_safe_area()
	var inset_l := 0.0
	var inset_t := 0.0
	var inset_r := 0.0
	var inset_b := 0.0

	if (OS.has_feature("android") or OS.has_feature("ios")) and win_size.x > 0.0 and win_size.y > 0.0 and safe.size.x > 0 and safe.size.y > 0:
		var sx := vp_size.x / win_size.x
		var sy := vp_size.y / win_size.y
		inset_l = maxf(0.0, float(safe.position.x) * sx)
		inset_t = maxf(0.0, float(safe.position.y) * sy)
		var right_px := win_size.x - float(safe.position.x + safe.size.x)
		var bottom_px := win_size.y - float(safe.position.y + safe.size.y)
		inset_r = maxf(0.0, right_px * sx)
		inset_b = maxf(0.0, bottom_px * sy)

	_safe_root.offset_left = inset_l
	_safe_root.offset_top = inset_t
	_safe_root.offset_right = -inset_r
	_safe_root.offset_bottom = -inset_b
	var available := vp_size - Vector2(inset_l + inset_r, inset_t + inset_b)
	var ratio := maxf(0.1, minf(available.x / 932.0, available.y / 430.0))
	_hud_chrome_root.scale = Vector2.ONE * ratio
	_hud_chrome_root.size = available / ratio


func _input(event: InputEvent) -> void:
	if not visible or WorldState.ui_modal_open:
		_look_finger = -1
		if _bag_drawer_open and WorldState.ui_modal_open:
			set_bag_drawer_open(false)
		return

	# Auto-close Travel Bag Drawer on Escape or clicking outside it
	if _bag_drawer_open:
		if event is InputEventKey and (event as InputEventKey).pressed and not (event as InputEventKey).echo:
			if (event as InputEventKey).keycode == KEY_ESCAPE:
				set_bag_drawer_open(false)
				get_viewport().set_input_as_handled()
				return
		elif event is InputEventMouseButton and (event as InputEventMouseButton).pressed:
			var mpos := (event as InputEventMouseButton).position
			var in_drawer := _bag_drawer_panel != null and _bag_drawer_panel.get_global_rect().has_point(mpos)
			var in_toggle := _bag_toggle_btn != null and _bag_toggle_btn.get_global_rect().has_point(mpos)
			if not in_drawer and not in_toggle:
				set_bag_drawer_open(false)
				get_viewport().set_input_as_handled()
				return
		elif event is InputEventScreenTouch and (event as InputEventScreenTouch).pressed:
			var tpos := (event as InputEventScreenTouch).position
			var in_drawer := _bag_drawer_panel != null and _bag_drawer_panel.get_global_rect().has_point(tpos)
			var in_toggle := _bag_toggle_btn != null and _bag_toggle_btn.get_global_rect().has_point(tpos)
			if not in_drawer and not in_toggle:
				set_bag_drawer_open(false)
				get_viewport().set_input_as_handled()
				return

	if event is InputEventScreenTouch:
		var te := event as InputEventScreenTouch
		if te.pressed:
			var vp_w := get_viewport_rect().size.x
			var allow_zone := _photo_mode_active or (te.index != _joystick_pad.active_finger and te.position.x >= vp_w * 0.42)
			if allow_zone:
				if _look_finger == -1 and not _is_point_over_action_buttons(te.position):
					_look_finger = te.index
					_look_last_pos = te.position
		else:
			if te.index == _look_finger:
				_look_finger = -1
	elif event is InputEventScreenDrag:
		var de := event as InputEventScreenDrag
		if de.index == _look_finger:
			var delta := de.position - _look_last_pos
			_look_last_pos = de.position
			WorldState.touch_look_delta += delta * 1.15

func _is_point_over_action_buttons(screen_pos: Vector2) -> bool:
	for b in _buttons:
		if b.is_visible_in_tree() and b.get_global_rect().has_point(screen_pos):
			return true
	for c in [_interact_card, _bag_drawer_panel, _photo_bar]:
		if c.is_visible_in_tree() and c.get_global_rect().has_point(screen_pos):
			return true
	return false


func _process(delta: float) -> void:
	if not visible or _photo_mode_active:
		return
	_perf_accum += delta
	if _perf_accum >= 0.25:
		_perf_accum = 0.0
		_update_perf_monitor()
		var value := ""
		if _target.is_finite() and WorldState.in_sanctuary_id.is_empty():
			var p := WorldState.player_position
			value = "%d m" % roundi(_target.distance_to(Vector2(p.x, p.z)))
		var distance := _compass.get_node("../Range") as Label
		if distance.text != value:
			distance.text = value
	_update_sprint_visual()


func update_player_telemetry(yaw_rad: float, stamina_ratio: float, is_flying: bool) -> void:
	if not visible or _photo_mode_active:
		return
	_compass.set_yaw(yaw_rad)
	var stamina := clampi(roundi(stamina_ratio * 100.0), 0, 100)
	if roundi(_stamina.size.x * 100 / 42) != stamina:
		_stamina.size.x = 0.42 * stamina
		_energy.text = "%d/100" % stamina
	if is_flying != _is_flying:
		_is_flying = is_flying
		_fly_btn.get_node("Art").texture = FieldArt.icon("land" if is_flying else "flight")
		_fly_btn.get_node("Caption").text = "降落" if is_flying else "乘风"


func set_quest_info(title: String, desc: String) -> void:
	if _quest_title_label != null:
		_quest_title_label.text = "◆ 主线 · " + title
	if _quest_desc_label != null:
		_quest_desc_label.text = desc


func _update_perf_monitor() -> void:
	if _perf_label == null or not _perf_panel.visible:
		return
	var m := GraphicsManager.get_metrics()
	var fps := int(round(float(m.get("fps", 0.0))))
	var ms := float(m.get("frame_ms", 0.0))
	var dc := int(m.get("draw_calls", 0))
	var tris_k := float(m.get("primitives", 0)) / 1000.0
	var vram := float(m.get("vram_mb", 0.0))
	_perf_label.text = "%d FPS · %.1fms · DC %d · %.0fk · %.0fMB" % [fps, ms, dc, tris_k, vram]


func _refresh_top_info() -> void:
	var reg: Dictionary = GameData.get_region(WorldState.current_region_id)
	var reg_name: String = str(reg.get("name", "铃风原野与晨汐海港"))
	if WorldState.in_sanctuary_id != "":
		var sanc: Dictionary = GameData.get_sanctuary(WorldState.in_sanctuary_id)
		var fallback_cn: String = str(SANCTUARY_NAMES.get(WorldState.in_sanctuary_id, WorldState.in_sanctuary_id))
		reg_name = "秘境 · " + str(sanc.get("name", fallback_cn))
	elif WorldState.in_castle_name != "":
		reg_name = "室内 · " + WorldState.in_castle_name

	var weather_cn: String = str(WEATHER_LABELS.get(WorldState.current_weather, "晴空"))
	var h := int(floor(WorldState.time_of_day)) % 24
	var m := int(floor((WorldState.time_of_day - floor(WorldState.time_of_day)) * 60.0))
	# A room name includes the prefix and its full title. Fit the stamina
	# gauge on the second line for long names without moving the compass.
	var inside := not WorldState.in_castle_name.is_empty() or not WorldState.in_sanctuary_id.is_empty()
	var title := reg_name if inside else reg_name.get_slice("与", 0)
	if _region_label.text != title:
		_region_label.text = title
		var font := _region_label.get_theme_font("font")
		var px := _region_label.get_theme_font_size("font_size")
		var width := font.get_string_size(title, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x * _region_label.scale.x
		_gauge.position.y = 8.0 if width > 56.0 else 0.0
	_pilot.tooltip_text = reg_name
	_weather.text = "行囊   ·   Lv.%d    %s   %02d:%02d" % [WorldState.level, weather_cn, h, m]


func _refresh_all() -> void:
	_refresh_top_info()
	_refresh_party_bar()
	_refresh_quality_button()
	_refresh_default_quest()


func _pick_member(index: int) -> void:
	var id := _party_ids[index]
	if id == WorldState.active_companion or not WorldState.battle_order.has(id):
		inspect_requested.emit(id)
	elif _is_flying:
		WorldState.toast_requested.emit("落地后再换伙伴")
	else:
		WorldState.switch_companion(id)


func _refresh_party_bar() -> void:
	_party_ids = FieldPartyPanel.build_team(WorldState.companions_owned, WorldState.battle_order)
	var active := WorldState.active_companion
	if not _party_ids.has(active):
		_party_ids.push_front(active)
		_party_ids.resize(mini(6, _party_ids.size()))
	# Empty slots are album previews only. Never grant or equip a preview.
	for id in CompanionRosterOverlay.SPECIES_ORDER:
		if _party_ids.size() >= 6:
			break
		if not _party_ids.has(id):
			_party_ids.append(id)
	if _party_dock != null:
		var dock_w := 342.0 if _party_expanded else 102.0
		_party_dock.size.x = dock_w
		_party_dock.offset_left = -188.0
		_party_dock.offset_right = -188.0 + dock_w
	for i in _members.size():
		var id := _party_ids[i]
		var lead := id == active
		var b := _members[i]
		b.visible = _party_expanded or lead
		var offset_x := (-114.0 + float(i) * 48.0) if _party_expanded else -114.0
		b.offset_left = offset_x - b.size.x * 0.5
		b.offset_right = offset_x + b.size.x * 0.5
		var art := b.get_node("Art") as TextureRect
		var icon_id := id + ("_lead" if lead else "_face")
		art.texture = FieldArt.icon(icon_id)
		var preview := not WorldState.battle_order.has(id) and not lead
		art.modulate.a = 0.9 if preview else 1.0
		var slot := b.get_node("Slot") as Label
		slot.text = str(i + 1)
		slot.modulate = Color("f4c878") if preview else Color.WHITE
		slot.add_theme_color_override("font_color", Color("0e2230") if lead else Color("e8fbf7"))
		b.tooltip_text = ("查看图鉴 · " if preview else "") + str(GameData.get_companion(id).get("name", id))
		b.accessibility_name = b.tooltip_text


func _track_quest(q: Dictionary) -> void:
	_target = Vector2.INF
	var target: Dictionary = q.get("target", {})
	var id := str(target.get("id", ""))
	for table in [GameData.residents_by_id, GameData.adversaries_by_id, GameData.sanctuaries_by_id, GameData.field_trials_by_id]:
		if table.has(id):
			var pos: Variant = table[id].get("position", [])
			if pos is Array and pos.size() >= 3:
				_target = Vector2(float(pos[0]), float(pos[2]))
			return


func _refresh_default_quest() -> void:
	if ResourceLoader.exists("res://core/QuestEngine.gd"):
		var q_script: Variant = load("res://core/QuestEngine.gd")
		if q_script != null:
			var active_q: Variant = q_script.call("active_quest")
			if active_q is Dictionary and not (active_q as Dictionary).is_empty():
				var qd := active_q as Dictionary
				_track_quest(qd)
				var step_txt := ""
				if not bool(qd.get("completed_all", false)):
					step_txt = "(%d/%d) " % [int(qd.get("step", 1)), int(qd.get("total", 14))]
				set_quest_info(step_txt + str(qd.get("title", "")), str(qd.get("desc", "")))
				return
	if GameData.main_quests.is_empty():
		return
	for q_var in GameData.main_quests:
		if not (q_var is Dictionary):
			continue
		var q := q_var as Dictionary
		var req_k := str(q.get("requiresKnowledge", q.get("knowledge", "")))
		var target: Dictionary = q.get("target", {}) if q.get("target") is Dictionary else {}
		var done := false
		if req_k != "" and WorldState.mastered_knowledge.get(req_k, false):
			done = true
		elif target.get("type", "") == "enemy" and int(WorldState.defeated_enemies.get(str(target.get("id", "")), 0)) > 0:
			done = true
		if not done:
			set_quest_info(str(q.get("title", "探索晴岚群岛")), str(q.get("desc", "")))
			return
	set_quest_info("全章星图共鸣完成", "自由探索晴岚群岛、秘境与云帆天城！")

func _refresh_quality_button() -> void:
	if _quality_btn == null:
		return
	match GraphicsManager.current_tier:
		GraphicsManager.Tier.LOW:
			_quality_btn.text = "画质:低"
		GraphicsManager.Tier.MEDIUM:
			_quality_btn.text = "画质:中"
		_:
			_quality_btn.text = "画质:高"


func _cycle_quality_tier() -> void:
	var next_tier := (GraphicsManager.current_tier + 1) % 3
	GraphicsManager.set_tier(next_tier)
	var cfg := GraphicsManager.get_config()
	WorldState.toast_requested.emit("画质已切换：%s" % str(cfg.get("label", "")))


func _on_save_pressed() -> void:
	if SaveManager.save_game():
		WorldState.toast_requested.emit("旅途进度已安全写入晴岚手记")
	else:
		WorldState.toast_requested.emit("保存失败，请检查存储空间")


func _on_shortcut_roster() -> void:
	set_bag_drawer_open(false)
	companion_roster_requested.emit()


func _on_shortcut_map() -> void:
	set_bag_drawer_open(false)
	travel_chart_requested.emit()


func _on_shortcut_astrolabe() -> void:
	set_bag_drawer_open(false)
	astrolabe_requested.emit()


func _on_shortcut_knowledge() -> void:
	set_bag_drawer_open(false)
	knowledge_shortcut_requested.emit()


func _on_shortcut_photo() -> void:
	set_bag_drawer_open(false)
	set_photo_mode(true)


func _on_shortcut_save() -> void:
	set_bag_drawer_open(false)
	_on_save_pressed()


func _on_shortcut_backup() -> void:
	set_bag_drawer_open(false)
	backup_requested.emit()


func _toggle_perf_panel() -> void:
	set_bag_drawer_open(false)
	set_perf_panel_visible(not _perf_expanded)


func set_perf_panel_visible(vis: bool) -> void:
	_perf_expanded = vis
	if _perf_panel != null:
		_perf_panel.visible = _perf_expanded and not _bag_drawer_open
		if _perf_panel.visible:
			_update_perf_monitor()


func _on_sprint_toggled() -> void:
	WorldState.touch_sprint = not WorldState.touch_sprint
	_update_sprint_visual()


func _update_sprint_visual() -> void:
	var enabled := int(WorldState.touch_sprint)
	if enabled != _last_sprint_visual:
		_last_sprint_visual = enabled
		_sprint_btn.modulate = Color("ffd569") if enabled else Color.WHITE
		_sprint_btn.get_node("Caption").text = "步行" if enabled else "奔跑"


func _on_interact_pressed() -> void:
	WorldState.touch_interact_pressed = true
	interact_triggered.emit(_focused_prompt)


func _on_interactable_focused(prompt: Dictionary) -> void:
	_focused_prompt = prompt.duplicate(true)
	if prompt.is_empty():
		_interact_card.visible = false
		return
	_interact_card.visible = not _bag_drawer_open
	_interact_title_label.text = str(prompt.get("title", prompt.get("name", "可互动目标")))
	_interact_hint_label.text = str(prompt.get("subtitle", prompt.get("hint", "点击或按 F 互动")))
	var act := str(prompt.get("action", prompt.get("action_label", "互动")))
	var key := str(prompt.get("key", "F"))
	_interact_btn.text = "%s (%s)" % [act, key]


func _on_companion_switched(_comp_id: String) -> void:
	_refresh_party_bar()


func _on_party_updated(_order: Array) -> void:
	_refresh_party_bar()


func _on_atmosphere_changed(_weather_id: String) -> void:
	_refresh_top_info()


func _on_time_changed(_hour: float) -> void:
	_refresh_top_info()


func _on_region_changed(_region_id: String, _region_name: String) -> void:
	_refresh_top_info()


func _on_tier_changed(_new_tier: int) -> void:
	_refresh_quality_button()


class _VirtualJoystickControl:
	extends Control

	var active_finger: int = -1
	var _base_center: Vector2 = Vector2(54.0, 54.0)
	var _knob_offset: Vector2 = Vector2.ZERO
	var _radius: float = 32.0
	var _mouse_active: bool = false

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_PASS
		_base_center = Vector2(54.0, 54.0)

	func _gui_input(event: InputEvent) -> void:
		if WorldState.ui_modal_open:
			_reset_stick()
			return
		if event is InputEventScreenTouch:
			var te := event as InputEventScreenTouch
			if te.pressed and active_finger == -1:
				active_finger = te.index
				_base_center = te.position.clamp(Vector2(54.0, 54.0), size - Vector2(54.0, 54.0))
				_knob_offset = Vector2.ZERO
				WorldState.touch_move_vec = Vector2.ZERO
				accept_event()
				queue_redraw()
			elif not te.pressed and te.index == active_finger:
				_reset_stick()
				accept_event()
		elif event is InputEventScreenDrag:
			var de := event as InputEventScreenDrag
			if de.index == active_finger:
				_update_knob(de.position)
				accept_event()
		elif event is InputEventMouseButton:
			var mb := event as InputEventMouseButton
			if mb.button_index == MOUSE_BUTTON_LEFT:
				if mb.pressed:
					_mouse_active = true
					_base_center = mb.position.clamp(Vector2(54.0, 54.0), size - Vector2(54.0, 54.0))
					_knob_offset = Vector2.ZERO
					accept_event()
					queue_redraw()
				elif _mouse_active:
					_reset_stick()
					accept_event()
		elif event is InputEventMouseMotion and _mouse_active:
			_update_knob((event as InputEventMouseMotion).position)
			accept_event()

	func _update_knob(local_pos: Vector2) -> void:
		var delta := local_pos - _base_center
		if delta.length() > _radius:
			delta = delta.normalized() * _radius
		_knob_offset = delta
		var vec := delta / _radius
		if vec.length() < 0.08:
			vec = Vector2.ZERO
		WorldState.touch_move_vec = vec
		queue_redraw()

	func _reset_stick() -> void:
		active_finger = -1
		_mouse_active = false
		_knob_offset = Vector2.ZERO
		_base_center = size * 0.5
		WorldState.touch_move_vec = Vector2.ZERO
		queue_redraw()

	func _draw() -> void:
		var engaged := active_finger >= 0 or _mouse_active
		var center := _base_center if engaged else size * 0.5
		draw_circle(center, 49, Color("35273755"))
		draw_arc(center, 48, 0, TAU, 48, Color("fff2d58a"), 1.3, true)
		draw_arc(center, 40, 0, TAU, 48, Color("ffecca66"), 1.0, true)
		for i in 4:
			var dir := Vector2.RIGHT.rotated(i * PI * 0.5)
			draw_line(center + dir * 18, center + dir * 38, Color("fff3d9a9"), 6.0, true)
			var p := center + dir * 42
			var n := dir.orthogonal() * 5
			draw_colored_polygon(PackedVector2Array([p, p - 7 * dir + n, p - 7 * dir - n]), Color("fff3d9ae"))
		var knob := center + _knob_offset
		draw_texture_rect(FieldArt.icon("stick"), Rect2(knob - Vector2.ONE * 19, Vector2.ONE * 38), false, Color(1, 1, 1, 1.0 if engaged else 0.8))
		for d in [Vector2.RIGHT, Vector2.DOWN]:
			draw_line(knob - d * 16, knob + d * 16, Color("fff5daab"), 1, true)


class _CompassStripControl:
	extends Control

	var _yaw := 0.0

	func set_yaw(rad: float) -> void:
		if absf(rad - _yaw) >= 0.004:
			_yaw = rad
			queue_redraw()

	func _draw() -> void:
		var font := UiStyleBuilder.make_cjk_font(700)
		var center := size.x * 0.5
		draw_line(Vector2(6, 21), Vector2(size.x - 6, 21), Color("fffbeccc"), 1, true)
		var directions: Array[Vector2] = []
		var offset := _yaw * 138.0 / PI
		for i in range(-12, 13):
			var x := roundf(center + i * 17.25 + offset)
			if x < 15 or x > size.x - 15:
				continue
			var major := i % 4 == 0
			draw_line(Vector2(x, 21), Vector2(x, 16 if major else 19), Color("fffce7dd"), 1.2, true)
			if major:
				directions.append(Vector2(x, posmod(roundi(i / 4.0), 4)))
		draw_set_transform(Vector2.ZERO, 0, Vector2(0.5, 0.5))
		for pass_id in 2:
			for pair in directions:
				var s: String = ["北", "东", "南", "西"][int(pair.y)]
				var p := Vector2(pair.x * 2.0 - 11, 26)
				if pass_id == 0:
					draw_string_outline(font, p, s, HORIZONTAL_ALIGNMENT_LEFT, -1, 22, 5, Color("251c31bf"))
				else:
					draw_string(font, p, s, HORIZONTAL_ALIGNMENT_LEFT, -1, 22, Color.WHITE)
