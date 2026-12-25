class_name TravelChartOverlay
extends Control
## Interactive stylized archipelago travel map (琥珀透明悬浮风格) reading GameData.world_manifest,
## Phase 5B Biome Landmarks (`WorldLandmarksPhase5B`) + Windward Sky City Twin Floating Islands,
## 6 Sanctuaries (incl. `tide-echo-ruins`, `amber-greenhouse`, `starlight-observatory`),
## and 6 Wild Pet Habitats (`HabitatEcology` / `habitats.json`).
## Features Skyvale 「群岛探索度」总览进度条 and full 4-piece amber floating modal interaction kit.

signal closed()

const WEATHER_BUTTONS := [
	{"id": "clear", "label": "晴空"},
	{"id": "golden", "label": "金辉"},
	{"id": "sunset", "label": "夕照"},
	{"id": "rain", "label": "细雨"},
	{"id": "night", "label": "星夜"},
]

const TIME_PRESETS := [
	{"hour": 7.0, "label": "清晨 07:00"},
	{"hour": 11.5, "label": "正午 11:30"},
	{"hour": 16.0, "label": "金辉 16:00"},
	{"hour": 18.25, "label": "夕阳 18:15"},
	{"hour": 22.5, "label": "星夜 22:30"},
]

const FILTER_TABS := [
	{"id": "all", "label": "全部"},
	{"id": "landmark", "label": "奇观地标"},
	{"id": "sanctuary", "label": "六大秘境"},
	{"id": "habitat", "label": "野生栖地"},
]

const PHASE5B_LANDMARK_FALLBACKS := [
	{
		"id": "bellwind-lighthouse-port",
		"name": "灯塔商港",
		"region_id": "sector-start",
		"pos": Vector3(-86.0, 2.0, 50.0),
		"type": "landmark_phase5b",
		"category": "landmark",
		"badge": "地标",
		"tag": "海港灯塔 · 湿石防波堤商集",
	},
	{
		"id": "silverleaf-stone-bridge",
		"name": "镜泉石桥",
		"region_id": "sector-arch",
		"pos": Vector3(560.0, 22.1, 92.0),
		"type": "landmark_phase5b",
		"category": "landmark",
		"badge": "地标",
		"tag": "湿石拱桥 · 樱花垂枝镜泉溪",
	},
	{
		"id": "dusktide-sea-arch",
		"name": "海崖石拱",
		"region_id": "sector-deep",
		"pos": Vector3(-520.0, 12.6, -512.0),
		"type": "landmark_phase5b",
		"category": "landmark",
		"badge": "地标",
		"tag": "赤崖石拱 · 潮汐圣殿前庭",
	},
	{
		"id": "skycity-cloud-bridges",
		"name": "天城云桥",
		"region_id": "sector-sky",
		"pos": Vector3(136.0, 117.2, -330.0),
		"type": "landmark_phase5b",
		"category": "landmark",
		"badge": "地标",
		"tag": "浮空云桥 · 星环观象岛链",
	},
]

const SKYCITY_TWIN_ISLANDS := [
	{
		"id": "skycity-west-flower-isle",
		"name": "浮空晴花苑",
		"region_id": "sector-sky",
		"pos": Vector3(76.0, 117.6, -288.0),
		"type": "landmark_phase5b",
		"category": "landmark",
		"badge": "浮岛",
		"tag": "云帆天城西翼浮岛 · 金桥花苑",
	},
	{
		"id": "skycity-east-star-isle",
		"name": "云巅观星台",
		"region_id": "sector-sky",
		"pos": Vector3(178.0, 122.6, -362.0),
		"type": "landmark_phase5b",
		"category": "landmark",
		"badge": "浮岛",
		"tag": "云帆天城东翼浮岛 · 浑仪星台",
	},
]

const SANCTUARY_FALLBACKS := [
	{
		"id": "dawn-cavern-gate",
		"sanctuary_id": "dawn-cavern",
		"name": "萤晶洞窟",
		"region_id": "sector-start",
		"pos": Vector3(-48.0, 7.0, -58.0),
		"tag": "山洞秘境 · 梯度晶轨试炼",
	},
	{
		"id": "waterfall-grotto-gate",
		"sanctuary_id": "waterfall-grotto",
		"name": "飞瀑花庭",
		"region_id": "sector-arch",
		"pos": Vector3(590.0, 9.5, 110.0),
		"tag": "飞瀑花庭 · 卷积礁谷秘境",
	},
	{
		"id": "mirror-lake",
		"sanctuary_id": "mirror-illusion",
		"name": "月镜水廊",
		"region_id": "sector-arch",
		"pos": Vector3(480.0, 1.0, -90.0),
		"tag": "月镜水廊 · 自注意力秘境",
	},
	{
		"id": "tide-ruins-gate",
		"sanctuary_id": "tide-echo-ruins",
		"name": "潮汐圣殿",
		"region_id": "sector-deep",
		"pos": Vector3(-510.0, 12.0, -520.0),
		"tag": "潮汐圣殿 · 三幕残响与曜冠狮鹫",
	},
	{
		"id": "amber-greenhouse-gate",
		"sanctuary_id": "amber-greenhouse",
		"name": "晴岚花房",
		"region_id": "sector-start",
		"pos": Vector3(24.0, 7.5, 56.0),
		"tag": "玻璃花海秘境 · 特征花房与晴花灵",
	},
	{
		"id": "starlight-observatory-gate",
		"sanctuary_id": "starlight-observatory",
		"name": "星穹天象台",
		"region_id": "sector-deep",
		"pos": Vector3(-486.0, 14.0, -467.0),
		"tag": "星空穹顶秘境 · 星轨浑仪与星轨鸮",
	},
]

const WILD_HABITAT_FALLBACKS := [
	{
		"id": "seed-hollow",
		"name": "籽铃坡",
		"region_id": "sector-start",
		"pos": Vector3(-10.0, 5.5, 32.0),
		"pet_id": "seedbell",
		"pet_name": "芽铃兽",
		"type": "wild_habitat",
		"category": "habitat",
		"badge": "栖地",
		"tag": "芽铃兽 · 籽铃音律野生栖地",
	},
	{
		"id": "shale-creek",
		"name": "潮纹溪",
		"region_id": "sector-arch",
		"pos": Vector3(197.0, 4.6, 22.0),
		"pet_id": "shale",
		"pet_name": "砾潮龟",
		"type": "wild_habitat",
		"category": "habitat",
		"badge": "栖地",
		"tag": "砾潮龟 · 镜泉听雨野生栖地",
	},
	{
		"id": "wind-perch",
		"name": "风羽台",
		"region_id": "sector-deep",
		"pos": Vector3(423.0, 56.2, 35.0),
		"pet_id": "swift",
		"pet_name": "折羽雀",
		"type": "wild_habitat",
		"category": "habitat",
		"badge": "栖地",
		"tag": "折羽雀 · 高崖乘风野生栖地",
	},
	{
		"id": "amber-meadow",
		"name": "晴穗花坪",
		"region_id": "sector-start",
		"pos": Vector3(84.0, 6.8, -24.0),
		"pet_id": "sun-fawn",
		"pet_name": "晴穗鹿",
		"type": "wild_habitat",
		"category": "habitat",
		"badge": "栖地",
		"tag": "晴穗鹿 · 暖阳麦穗花海栖地",
	},
	{
		"id": "lantern-grove",
		"name": "萤灯樱涧",
		"region_id": "sector-arch",
		"pos": Vector3(536.0, 16.0, -172.0),
		"pet_id": "mist-kitsune",
		"pet_name": "岚雾狐",
		"type": "wild_habitat",
		"category": "habitat",
		"badge": "栖地",
		"tag": "岚雾狐 · 萤灯樱林溪涧栖地",
	},
	{
		"id": "astral-cliff",
		"name": "星落风崖",
		"region_id": "sector-deep",
		"pos": Vector3(-436.0, 22.0, -424.0),
		"pet_id": "star-griffin",
		"pet_name": "星羽鹫",
		"type": "wild_habitat",
		"category": "habitat",
		"badge": "栖地",
		"tag": "星羽鹫 · 星辉海崖顺风栖地",
	},
]

var _safe_margin: MarginContainer
var _modal_panel: PanelContainer
var _open_tween: Tween
var _map_canvas: _ArchipelagoMapCanvas
var _map_area := Control.new()
var _quick := VBoxContainer.new()
var _zoom := false
var _zoom_btn: Button
var _drawer_btn: Button
var _route_label := Label.new()
var _go: Button
var _destination: Dictionary = {}
var _teleport_list: VBoxContainer
var _filter_btns: Dictionary = {}
var _active_filter: String = "all"
var _weather_btns: Dictionary = {}
var _time_slider: HSlider
var _time_value_label: Label
var _selected_region_label: Label

# Exploration overview widgets
var _explore_pct_lbl: Label
var _explore_bar: ProgressBar
var _explore_detail_lbl: Label


func _ready() -> void:
	name = "TravelChartOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()
	_apply_safe_area()
	resized.connect(_apply_safe_area)
	WorldState.weather_changed.connect(_on_weather_changed)
	WorldState.time_of_day_changed.connect(_on_time_changed)
	WorldState.state_changed.connect(_on_world_state_changed)


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if event.is_action_pressed("ui_cancel") or (
		event is InputEventKey
		and (event as InputEventKey).pressed
		and not (event as InputEventKey).echo
		and (event as InputEventKey).keycode == KEY_ESCAPE
	):
		close_chart()
		get_viewport().set_input_as_handled()


func open_chart() -> void:
	visible = true
	WorldState.ui_modal_open = true
	_apply_safe_area()
	_refresh_exploration_overview()
	_quick.hide()
	_drawer_btn.text = "列表 · 天气"
	_zoom = false
	_zoom_btn.text = "放大"
	_active_filter = "all"
	_show_layer()
	_sync_atmosphere_controls()
	_place_chart.call_deferred(false)
	_play_modal_entrance()


func close_chart() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _on_world_state_changed() -> void:
	if visible:
		_refresh_exploration_overview()
		if _quick.visible:
			_rebuild_teleport_cards()
		_select_point(_destination)


func _play_modal_entrance() -> void:
	if _modal_panel == null or not is_inside_tree():
		return
	if _open_tween != null and _open_tween.is_valid():
		_open_tween.kill()
	_modal_panel.pivot_offset = _modal_panel.size * 0.5
	_modal_panel.scale = Vector2(0.96, 0.96)
	_modal_panel.modulate = Color(1.0, 1.0, 1.0, 0.0)
	_open_tween = create_tween().set_parallel(true)
	_open_tween.tween_property(_modal_panel, "scale", Vector2.ONE, 0.18).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_open_tween.tween_property(_modal_panel, "modulate:a", 1.0, 0.16).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)


func _attach_tactile_feedback(btn: Button) -> void:
	UiStyleBuilder.attach_button_feedback(btn, 1.03, 0.95)


func _make_circular_close_button(on_close: Callable) -> Button:
	var btn := UiStyleBuilder.make_circle_close_button(40.0)
	btn.tooltip_text = "关闭旅图 (Esc 或点击外部遮罩)"
	btn.mouse_entered.connect(func() -> void:
		if not btn.is_inside_tree():
			return
		btn.pivot_offset = btn.size * 0.5
		var tw := btn.create_tween()
		tw.tween_property(btn, "rotation_degrees", 90.0, 0.18).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	)
	btn.mouse_exited.connect(func() -> void:
		if not btn.is_inside_tree():
			return
		var tw := btn.create_tween()
		tw.tween_property(btn, "rotation_degrees", 0.0, 0.18).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	)
	btn.pressed.connect(on_close)
	return btn


func _apply_safe_area() -> void:
	if _safe_margin == null:
		return
	var vp_size := get_viewport_rect().size
	if vp_size.x <= 1.0 or vp_size.y <= 1.0:
		return
	var win_size := Vector2(DisplayServer.window_get_size())
	var safe := DisplayServer.get_display_safe_area()
	var inset_l := 40.0
	var inset_t := 24.0
	var inset_r := 40.0
	var inset_b := 24.0
	if (OS.has_feature("android") or OS.has_feature("ios")) and win_size.x > 0.0 and win_size.y > 0.0 and safe.size.x > 0 and safe.size.y > 0:
		var sx := vp_size.x / win_size.x
		var sy := vp_size.y / win_size.y
		inset_l = clampf(float(safe.position.x) * sx + 22.0, 28.0, 82.0)
		inset_t = clampf(float(safe.position.y) * sy + 16.0, 18.0, 56.0)
		inset_r = clampf((win_size.x - float(safe.position.x + safe.size.x)) * sx + 22.0, 28.0, 82.0)
		inset_b = clampf((win_size.y - float(safe.position.y + safe.size.y)) * sy + 16.0, 18.0, 56.0)
	_safe_margin.add_theme_constant_override("margin_left", int(round(inset_l)))
	_safe_margin.add_theme_constant_override("margin_right", int(round(inset_r)))
	_safe_margin.add_theme_constant_override("margin_top", int(round(inset_t)))
	_safe_margin.add_theme_constant_override("margin_bottom", int(round(inset_b)))


func _build_ui() -> void:
	var backdrop := UiStyleBuilder.make_amber_backdrop()
	backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	backdrop.gui_input.connect(func(ev: InputEvent) -> void:
		if not visible:
			return
		if (ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT) \
				or (ev is InputEventScreenTouch and (ev as InputEventScreenTouch).pressed):
			close_chart()
			backdrop.accept_event()
	)
	add_child(backdrop)

	_safe_margin = MarginContainer.new()
	_safe_margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_safe_margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_safe_margin.add_theme_constant_override("margin_left", 40)
	_safe_margin.add_theme_constant_override("margin_right", 40)
	_safe_margin.add_theme_constant_override("margin_top", 24)
	_safe_margin.add_theme_constant_override("margin_bottom", 24)
	add_child(_safe_margin)

	_modal_panel = PanelContainer.new()
	_modal_panel.mouse_filter = Control.MOUSE_FILTER_STOP
	_modal_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(24,5,5))
	_modal_panel.resized.connect(func() -> void: _modal_panel.pivot_offset = _modal_panel.size * 0.5)
	_safe_margin.add_child(_modal_panel)

	var inner_frame := PanelContainer.new()
	inner_frame.mouse_filter = Control.MOUSE_FILTER_PASS
	inner_frame.add_theme_stylebox_override("panel", UiStyleBuilder.menu_padding())
	_modal_panel.add_child(inner_frame)

	var root_vbox := VBoxContainer.new()
	root_vbox.add_theme_constant_override("separation", 8)
	inner_frame.add_child(root_vbox)

	# Luminous Amber Header Bar
	var hdr_wrap := PanelContainer.new()
	hdr_wrap.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_header_style(14, 14, 8))
	root_vbox.add_child(hdr_wrap)

	var hdr := HBoxContainer.new()
	hdr.add_theme_constant_override("separation", 12)
	hdr.alignment = BoxContainer.ALIGNMENT_CENTER
	hdr_wrap.add_child(hdr)

	var title_box := VBoxContainer.new()
	title_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_box.add_theme_constant_override("separation", 2)
	hdr.add_child(UiStyleBuilder.menu_icon("map",46.0))
	hdr.add_child(title_box)

	var world_title := str(GameData.world_manifest.get("world_name", "晴岚群岛 · 余响大陆"))
	title_box.add_child(UiStyleBuilder.make_title_label("晴岚旅图   ·   " + world_title, 21, UiStyleBuilder.COL_AMBER_BRIGHT))
	_selected_region_label = UiStyleBuilder.make_body_label("拖动旅图，点选标记查看目的地与探索进度", 12, UiStyleBuilder.COL_SUBTEXT)
	_selected_region_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	title_box.add_child(_selected_region_label)

	hdr.add_child(_make_circular_close_button(close_chart))

	# Skyvale 「群岛探索度」总览进度条
	var explore_card := PanelContainer.new()
	explore_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(13, 12, 7))
	root_vbox.add_child(explore_card)

	var ex_row := HBoxContainer.new()
	ex_row.add_theme_constant_override("separation", 12)
	ex_row.alignment = BoxContainer.ALIGNMENT_CENTER
	explore_card.add_child(ex_row)

	_explore_pct_lbl = UiStyleBuilder.make_title_label("✦ 群岛探索度 12%", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_explore_pct_lbl.custom_minimum_size = Vector2(138.0, 0.0)
	ex_row.add_child(_explore_pct_lbl)

	_explore_bar = ProgressBar.new()
	_explore_bar.min_value = 0.0
	_explore_bar.max_value = 100.0
	_explore_bar.value = 12.0
	_explore_bar.show_percentage = false
	_explore_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_explore_bar.custom_minimum_size = Vector2(140.0, 14.0)
	var bar_bg := StyleBoxFlat.new()
	bar_bg.bg_color = Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.90)
	bar_bg.border_color = Color(1.0, 0.84, 0.54, 0.52)
	bar_bg.set_border_width_all(1)
	bar_bg.set_corner_radius_all(999)
	bar_bg.anti_aliasing = true
	var bar_fill := StyleBoxFlat.new()
	bar_fill.bg_color = Color(0.46, 0.88, 0.66, 0.96)
	bar_fill.border_color = UiStyleBuilder.COL_AMBER_TOP_GLOW
	bar_fill.border_width_top = 1
	bar_fill.set_corner_radius_all(999)
	bar_fill.anti_aliasing = true
	_explore_bar.add_theme_stylebox_override("background", bar_bg)
	_explore_bar.add_theme_stylebox_override("fill", bar_fill)
	ex_row.add_child(_explore_bar)

	_explore_detail_lbl = UiStyleBuilder.make_body_label("奇观 6 · 秘境 0/6 · 栖地 0/6 · 星图 0/21 · 伙伴 3/18", 12, UiStyleBuilder.COL_CREAM)
	_explore_detail_lbl.text_overrun_behavior = TextServer.OVERRUN_NO_TRIMMING
	ex_row.add_child(_explore_detail_lbl)

	# Main split: Left stylized archipelago map, Right quick-teleports + atmosphere
	var filter_row := HBoxContainer.new()
	filter_row.add_theme_constant_override("separation", 8)
	root_vbox.add_child(filter_row)
	var split := HBoxContainer.new()
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.add_theme_constant_override("separation", 12)
	root_vbox.add_child(split)

	# Left map frame (deep maritime nautical chart framed in warm amber glass)
	var map_frame := PanelContainer.new()
	map_frame.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	map_frame.size_flags_stretch_ratio = 1.40
	map_frame.add_theme_stylebox_override(
		"panel",
		UiStyleBuilder.make_panel_style(Color(0.11, 0.25, 0.31, 0.94), UiStyleBuilder.COL_AMBER_BORDER_STRONG, 16, 2, 8, 8)
	)
	split.add_child(map_frame)

	_map_canvas = _ArchipelagoMapCanvas.new()
	_map_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_map_canvas.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_map_canvas.landmark_selected.connect(_select_point)
	_map_area.clip_contents = true
	_map_area.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_map_area.size_flags_vertical = Control.SIZE_EXPAND_FILL
	map_frame.add_child(_map_area)
	_map_area.add_child(_map_canvas)
	var north := TextureRect.new()
	north.texture = FieldArt.icon("ring")
	north.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	north.mouse_filter = MOUSE_FILTER_IGNORE
	_map_area.add_child(north)
	north.set_anchors_preset(PRESET_BOTTOM_LEFT)
	north.size = Vector2(54, 54)
	north.position = Vector2(10, _map_area.size.y - 64)
	var letter := UiStyleBuilder.make_title_label("北", 18, Color("532d25"))
	north.add_child(letter)
	letter.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	letter.mouse_filter = MOUSE_FILTER_IGNORE
	letter.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	letter.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_map_area.resized.connect(_place_chart.bind(false))

	var footer := HBoxContainer.new()
	root_vbox.add_child(footer)
	_route_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_route_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_route_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_route_label.add_theme_color_override("font_color", UiStyleBuilder.COL_AMBER_TOP_GLOW)
	_route_label.add_theme_font_size_override("font_size", 16)
	footer.add_child(_route_label)
	_go = UiStyleBuilder.make_amber_action_button("前往这里", Vector2(128, 42))
	_go.name = "TravelToSelection"
	footer.add_child(_go)
	_go.pressed.connect(func() -> void:
		if not _destination.is_empty():
			_on_landmark_action(_destination)
	)


	# Right panel: Category filter + Teleport cards + weather/time switcher
	var right_col := _quick
	right_col.hide()
	right_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_col.size_flags_stretch_ratio = 1.0
	right_col.add_theme_constant_override("separation", 8)
	split.add_child(right_col)


	for ft in FILTER_TABS:
		var fid := str(ft["id"])
		var btn := UiStyleBuilder.make_amber_pill_button(str(ft["label"]), Vector2(0, 32))
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void:
			_active_filter = fid
			_show_layer()
		)
		filter_row.add_child(btn)
		_filter_btns[fid] = btn

	_zoom_btn = UiStyleBuilder.make_amber_pill_button("放大", Vector2(85, 36))
	_zoom_btn.name = "ChartZoom"
	_zoom_btn.pressed.connect(func() -> void:
		_zoom = not _zoom
		_place_chart(true)
	)
	filter_row.add_child(_zoom_btn)
	var locate := UiStyleBuilder.make_amber_pill_button("定位", Vector2(85, 36))
	locate.name = "ChartLocate"
	locate.pressed.connect(func() -> void:
		_zoom = true
		_place_chart(true)
	)
	filter_row.add_child(locate)
	_drawer_btn = UiStyleBuilder.make_amber_pill_button("列表 · 天气", Vector2(128, 36))
	_drawer_btn.name = "ChartDrawer"
	_drawer_btn.pressed.connect(func() -> void:
		_quick.visible = not _quick.visible
		_drawer_btn.text = "收起列表" if _quick.visible else "列表 · 天气"
		if _quick.visible:
			_rebuild_teleport_cards()
	)
	filter_row.add_child(_drawer_btn)

	var list_shell := PanelContainer.new()
	list_shell.size_flags_vertical = Control.SIZE_EXPAND_FILL
	list_shell.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(14, 8, 8))
	right_col.add_child(list_shell)

	var scroll := ScrollContainer.new()
	scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	list_shell.add_child(scroll)

	_teleport_list = VBoxContainer.new()
	_teleport_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_teleport_list.add_theme_constant_override("separation", 6)
	scroll.add_child(_teleport_list)

	# Weather & Time card
	var atmo_card := PanelContainer.new()
	atmo_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 12, 8))
	right_col.add_child(atmo_card)

	var atmo_vbox := VBoxContainer.new()
	atmo_vbox.add_theme_constant_override("separation", 5)
	atmo_card.add_child(atmo_vbox)

	atmo_vbox.add_child(UiStyleBuilder.make_title_label("✦ 天时气象仪", 13, UiStyleBuilder.COL_AMBER_BRIGHT))

	var w_row := HBoxContainer.new()
	w_row.add_theme_constant_override("separation", 5)
	atmo_vbox.add_child(w_row)
	for wb in WEATHER_BUTTONS:
		var wid := str(wb["id"])
		var wlabel := str(wb["label"])
		var btn := UiStyleBuilder.make_amber_pill_button(wlabel, Vector2(0, 30))
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void:
			WorldState.set_weather(wid)
			WorldState.toast_requested.emit("天象已切换为「%s」" % wlabel)
		)
		w_row.add_child(btn)
		_caption(btn)
		_weather_btns[wid] = btn

	var t_row := HBoxContainer.new()
	t_row.add_theme_constant_override("separation", 4)
	atmo_vbox.add_child(t_row)
	for tp in TIME_PRESETS:
		var hr := float(tp["hour"])
		var btn := UiStyleBuilder.make_amber_pill_button(str(tp["label"]).split(" ")[0], Vector2(0, 28), UiStyleBuilder.COL_TEAL)
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.add_theme_font_size_override("font_size", 11)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void: WorldState.set_time_of_day(hr))
		t_row.add_child(btn)
		_caption(btn)

	var slider_row := HBoxContainer.new()
	slider_row.add_theme_constant_override("separation", 8)
	atmo_vbox.add_child(slider_row)

	_time_value_label = UiStyleBuilder.make_body_label("时刻 10:30", 12, UiStyleBuilder.COL_CREAM)
	_time_value_label.custom_minimum_size = Vector2(78.0, 0.0)
	slider_row.add_child(_time_value_label)

	_time_slider = HSlider.new()
	_time_slider.min_value = 0.0
	_time_slider.max_value = 23.95
	_time_slider.step = 0.25
	_time_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_time_slider.value_changed.connect(func(v: float) -> void: WorldState.set_time_of_day(v))
	slider_row.add_child(_time_slider)


func _select_point(dest: Dictionary) -> void:
	_destination = dest
	_go.disabled = dest.is_empty()
	if dest.is_empty():
		_route_label.text = "选择地图上的目的地"
		return
	_route_label.text = "◆ %s　　%s　　%s" % [dest["name"], dest.get("tag", ""), _live_status_badge(dest)]
	_map_canvas.selected_id = str(dest["id"])
	_map_canvas.refresh_map()


func _show_layer() -> void:
	_refresh_filter_tabs()
	var pins: Array[Dictionary] = []
	var nearest: Dictionary = {}
	var best := INF
	for point in get_phase5b_travel_registry():
		if _active_filter != "all" and point.get("category") != _active_filter:
			continue
		if not point.get("show_on_map", true):
			continue
		pins.append(point)
		var pos: Vector3 = point["pos"]
		var distance := WorldState.player_position.distance_squared_to(pos)
		if distance < best:
			nearest = point
			best = distance
	_map_canvas.set_destinations(pins)
	_select_point(nearest)
	_place_chart(false)
	if _quick.visible:
		_rebuild_teleport_cards()


func _place_chart(player_centered: bool) -> void:
	if not visible or _map_area.size.x <= 1:
		return
	_zoom_btn.text = "缩小" if _zoom else "放大"
	# Match the relief aspect ratio. A long phone pans vertically while a
	# narrow list view can pan horizontally, never stretching the islands.
	var width := maxf(_map_area.size.x, _map_area.size.y * 960.0 / 610.0)
	_map_canvas.expanded = _zoom
	_map_canvas.size = Vector2(width, width * 610.0 / 960.0) * (1.75 if _zoom else 1.0)
	var p := WorldState.player_position
	if not player_centered and not _destination.is_empty():
		p = _destination["pos"]
	_map_canvas.pan_to(_map_area.size * 0.5 - _map_canvas._world_to_canvas(p.x, p.z))
	_map_canvas.refresh_map()


func _caption(btn: Button) -> void:
	var caption := UiStyleBuilder.make_title_label(btn.text, 13, UiStyleBuilder.COL_CREAM)
	btn.accessibility_name = btn.text
	btn.text = ""
	btn.add_child(caption)
	caption.mouse_filter = MOUSE_FILTER_IGNORE
	caption.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	caption.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	caption.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	caption.add_theme_color_override("font_shadow_color", Color.TRANSPARENT)
	caption.z_index = 1
	caption.name = "WeatherCaption"


func _refresh_exploration_overview() -> void:
	if _explore_pct_lbl == null or _explore_bar == null or _explore_detail_lbl == null:
		return
	var dests := get_phase5b_travel_registry()
	var sanct_ids: Dictionary = {}
	var hab_ids: Dictionary = {}
	var lm_count := 0
	for d in dests:
		var sid := str(d.get("sanctuary_id", ""))
		if sid != "":
			sanct_ids[sid] = true
		var hid := str(d.get("habitat_id", ""))
		if hid != "":
			hab_ids[hid] = true
		if str(d.get("category", "")) == "landmark":
			lm_count += 1

	var sanct_total := maxi(6, sanct_ids.size())
	var sanct_cleared := 0
	for sid_v in sanct_ids.keys():
		if int(WorldState.cleared_sanctuaries.get(str(sid_v), 0)) > 0:
			sanct_cleared += 1

	var hab_total := maxi(6, hab_ids.size())
	var hab_found := 0
	for hid_v in hab_ids.keys():
		var hk := str(hid_v)
		if bool(WorldState.discovered_habitats.get(hk, false)) or int(WorldState.habitat_visits.get(hk, 0)) > 0:
			hab_found += 1

	var ch_total := 21
	var ch_done := mini(ch_total, WorldState.mastered_knowledge.size())
	var comp_total := maxi(18, GameData.companions.size())
	var comp_owned := mini(comp_total, WorldState.companions_owned.size())

	var done_units := sanct_cleared + hab_found + ch_done + comp_owned
	var total_units := sanct_total + hab_total + ch_total + comp_total
	var pct := clampf(float(done_units) / float(maxi(1, total_units)) * 100.0, 0.0, 100.0)
	_explore_pct_lbl.text = "✦ 群岛探索度 %d%%" % int(round(pct))
	_explore_bar.value = pct
	_explore_detail_lbl.text = "奇观 %d · 秘境 %d/%d · 栖地 %d/%d · 星图 %d/%d · 伙伴 %d/%d" % [
		lm_count, sanct_cleared, sanct_total, hab_found, hab_total, ch_done, ch_total, comp_owned, comp_total
	]
	if _selected_region_label != null:
		_selected_region_label.text = "点击岛屿徽标或右侧卡片极速传送 · 已收录 %d 座奇观与浮空双岛、%d 座秘境与 %d 处野生栖地" % [
			lm_count, sanct_total, hab_total
		]


func _refresh_filter_tabs() -> void:
	for fid_v in _filter_btns.keys():
		var fid := str(fid_v)
		var btn: Button = _filter_btns[fid]
		var active := (fid == _active_filter)
		UiStyleBuilder.apply_button_states(btn, active, UiStyleBuilder.COL_AMBER_BORDER, 10, 6, 4)


func _rebuild_teleport_cards() -> void:
	if _teleport_list == null:
		return
	for ch in _teleport_list.get_children():
		ch.queue_free()

	var destinations := _collect_featured_destinations()
	for dest in destinations:
		var cat := str(dest.get("category", "hub"))
		if _active_filter != "all" and cat != _active_filter:
			continue

		var border_col := _category_color(cat)
		var card := PanelContainer.new()
		card.add_theme_stylebox_override(
			"panel",
			UiStyleBuilder.make_amber_inlay_style(12, 10, 7, Color(border_col.r, border_col.g, border_col.b, 0.46))
		)
		_teleport_list.add_child(card)

		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 8)
		row.alignment = BoxContainer.ALIGNMENT_CENTER
		card.add_child(row)

		var info := VBoxContainer.new()
		info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		info.add_theme_constant_override("separation", 3)
		row.add_child(info)

		var name_row := HBoxContainer.new()
		name_row.add_theme_constant_override("separation", 6)
		info.add_child(name_row)
		name_row.z_index = 1

		var category := str(dest.get("badge", "驿站"))
		var name_lbl := UiStyleBuilder.make_title_label(category + "   " + str(dest["name"]), 15, UiStyleBuilder.COL_CREAM)
		name_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		name_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		name_row.add_child(name_lbl)

		var status_text := _live_status_badge(dest)
		if status_text != "":
			name_lbl.text += " · " + status_text

		var sub_lbl := UiStyleBuilder.make_body_label(str(dest["region_name"]) + " · " + str(dest["tag"]), 13, UiStyleBuilder.COL_SUBTEXT)
		sub_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		info.add_child(sub_lbl)
		sub_lbl.z_index = 2

		var d_copy: Dictionary = dest
		if str(dest.get("sanctuary_id", "")) != "":
			var enter_btn := UiStyleBuilder.make_amber_pill_button("进秘境", Vector2(66, 32), UiStyleBuilder.COL_TEAL)
			enter_btn.add_theme_font_size_override("font_size", 12)
			_attach_tactile_feedback(enter_btn)
			enter_btn.pressed.connect(func() -> void:
				var sid := str(d_copy["sanctuary_id"])
				close_chart()
				WorldState.sanctuary_transition_requested.emit(sid)
			)
			row.add_child(enter_btn)
			enter_btn.z_index = 3

		var go_btn := UiStyleBuilder.make_amber_action_button("传送", Vector2(58, 32))
		go_btn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(go_btn)
		go_btn.pressed.connect(func() -> void: _on_landmark_action(d_copy))
		row.add_child(go_btn)
		go_btn.z_index = 3


func _live_status_badge(dest: Dictionary) -> String:
	var sid := str(dest.get("sanctuary_id", ""))
	if sid != "":
		var clears := int(WorldState.cleared_sanctuaries.get(sid, 0))
		if clears > 0:
			return "已通关 · 星盘印" if sid == "tide-echo-ruins" else "已通关"
		if sid == "tide-echo-ruins" and WorldState.has_method("get_tidal_echo_progress"):
			var prog: Dictionary = WorldState.call("get_tidal_echo_progress") as Dictionary
			return "残响 %d/3" % int(prog.get("acts_cleared", 0))
		return "待试炼"
	var hid := str(dest.get("habitat_id", ""))
	if hid != "":
		if WorldState.has_method("get_habitat_status"):
			var hst: Dictionary = WorldState.call("get_habitat_status", hid) as Dictionary
			if not hst.is_empty():
				var badge := str(hst.get("status_badge", "未探索"))
				var bond := int(hst.get("bond", 0))
				return "%s · 羁绊%d%%" % [badge, bond] if bond > 0 else badge
		var disc := bool(WorldState.discovered_habitats.get(hid, false))
		var tier := int(WorldState.habitat_visits.get(hid, 0))
		if tier >= 3:
			return "羁绊圆满"
		elif tier >= 1:
			return "结伴达成"
		return "已发现" if disc else "未探索"
	return ""


static func _category_color(cat: String) -> Color:
	match cat:
		"landmark":
			return UiStyleBuilder.COL_AMBER_BRIGHT
		"sanctuary":
			return UiStyleBuilder.COL_TEAL
		"habitat":
			return UiStyleBuilder.COL_EMERALD
		"castle":
			return UiStyleBuilder.COL_VIOLET
		_:
			return UiStyleBuilder.COL_AMBER


static func _sanctuary_pin_color(sid: String) -> Color:
	match sid:
		"tide-echo-ruins":
			return UiStyleBuilder.COL_AMBER_BRIGHT
		"amber-greenhouse":
			return Color(0.60, 0.96, 0.62, 1.0)
		"starlight-observatory":
			return Color(0.80, 0.68, 1.0, 1.0)
		"mirror-illusion":
			return UiStyleBuilder.COL_VIOLET
		_:
			return UiStyleBuilder.COL_TEAL


static func _get_game_data_static() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree and (loop as SceneTree).root != null:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null


static func _region_name_for(gd: Node, reg_id: String) -> String:
	if gd != null and gd.has_method("get_region"):
		var r: Variant = gd.call("get_region", reg_id)
		if r is Dictionary and str((r as Dictionary).get("name", "")) != "":
			return str((r as Dictionary)["name"])
	match reg_id:
		"sector-start":
			return "铃风原野与晨汐海港"
		"sector-arch":
			return "银叶林海与镜泉叠谷"
		"sector-deep":
			return "暮潮海岸与潮汐遗境"
		"sector-sky":
			return "云帆天城"
		_:
			return reg_id


## Single source of truth for all Travel Chart pins & cards (6 landmarks + 6 sanctuaries + 6 habitats + hubs):
static func get_phase5b_travel_registry() -> Array[Dictionary]:
	var gd := _get_game_data_static()
	var result: Array[Dictionary] = []
	var seen_ids: Dictionary = {}
	var seen_sanctuaries: Dictionary = {}
	var seen_habitats: Dictionary = {}

	# 1) Biome Landmark Clusters + Windward Sky City Twin Floating Islands
	var lm_entries: Array = []
	if ResourceLoader.exists("res://world/WorldLandmarksPhase5B.gd"):
		var lm_scr := load("res://world/WorldLandmarksPhase5B.gd") as GDScript
		if lm_scr != null:
			for m in lm_scr.get_script_method_list():
				if str(m.get("name", "")) == "get_landmark_registry":
					var reg_v: Variant = lm_scr.call("get_landmark_registry")
					if reg_v is Array:
						lm_entries = (reg_v as Array).duplicate(true)
					break
	if lm_entries.is_empty():
		lm_entries = PHASE5B_LANDMARK_FALLBACKS.duplicate(true)
	for twin in SKYCITY_TWIN_ISLANDS:
		lm_entries.append((twin as Dictionary).duplicate(true))

	for lm_v in lm_entries:
		if not (lm_v is Dictionary):
			continue
		var lm := lm_v as Dictionary
		var lmid := str(lm.get("id", ""))
		if lmid == "" or seen_ids.has(lmid):
			continue
		seen_ids[lmid] = true
		var reg_id := str(lm.get("region_id", "sector-start"))
		var wp: Vector3 = lm.get("pos", Vector3.ZERO) if lm.get("pos") is Vector3 else Vector3.ZERO
		result.append({
			"id": lmid,
			"name": str(lm.get("name", lmid)),
			"region_id": reg_id,
			"region_name": _region_name_for(gd, reg_id),
			"pos": wp,
			"type": "landmark_phase5b",
			"category": "landmark",
			"badge": str(lm.get("badge", "地标")),
			"sanctuary_id": "",
			"habitat_id": "",
			"show_on_map": true,
			"tag": str(lm.get("tag", "宏观奇观地标")),
		})

	# 2) Core World Manifest Destinations & All 6 Sanctuaries
	var wanted_ids := [
		"tide-ruins-gate",
		"dawn-cavern-gate",
		"waterfall-grotto-gate",
		"mirror-lake",
		"amber-greenhouse-gate",
		"starlight-observatory-gate",
		"bellwind-harbor",
		"bellwind-town",
		"bellwind-citadel",
		"windward-plaza",
	]
	var tag_map := {
		"tide-ruins-gate": "潮汐圣殿 · 三幕残响与曜冠狮鹫",
		"dawn-cavern-gate": "山洞秘境 · 梯度晶轨试炼",
		"waterfall-grotto-gate": "飞瀑花庭 · 卷积礁谷秘境",
		"mirror-lake": "月镜水廊 · 自注意力秘境",
		"amber-greenhouse-gate": "玻璃花海秘境 · 特征花房与晴花灵",
		"starlight-observatory-gate": "星空穹顶秘境 · 星轨浑仪与星轨鸮",
		"bellwind-harbor": "海港栈桥 · 夕照水镜",
		"bellwind-town": "城镇中心 · 伙伴启程",
		"bellwind-citadel": "可进入石堡 · 星盘厅",
		"windward-plaza": "浮空群岛 · 乘风登临",
	}

	var manifest_by_id: Dictionary = {}
	var manifest: Dictionary = gd.get("world_manifest") as Dictionary if (gd != null and gd.get("world_manifest") is Dictionary) else {}
	for reg_var in manifest.get("regions", []):
		if not (reg_var is Dictionary):
			continue
		var reg := reg_var as Dictionary
		var reg_name := str(reg.get("name", ""))
		var reg_id := str(reg.get("id", ""))
		for lm_var in reg.get("landmarks", []):
			if not (lm_var is Dictionary):
				continue
			var lm := lm_var as Dictionary
			var lmid := str(lm.get("id", ""))
			var pos_arr: Array = lm.get("pos", [0, 6, 0])
			var wp := Vector3(float(pos_arr[0]), float(pos_arr[1]), float(pos_arr[2])) if pos_arr.size() >= 3 else Vector3.ZERO
			var ltype := str(lm.get("type", "landmark"))
			var sid := str(lm.get("sanctuary_id", ""))
			var cat := "sanctuary" if sid != "" else ("castle" if ltype == "castle_interior" else "hub")
			var badge := "秘境" if cat == "sanctuary" else ("石堡" if cat == "castle" else "驿站")
			manifest_by_id[lmid] = {
				"id": lmid,
				"name": str(lm.get("name", lmid)),
				"region_id": reg_id,
				"region_name": reg_name,
				"pos": wp,
				"type": ltype,
				"category": cat,
				"badge": badge,
				"sanctuary_id": sid,
				"habitat_id": "",
				"show_on_map": true,
				"tag": str(tag_map.get(lmid, ltype)),
			}

	for wid in wanted_ids:
		if manifest_by_id.has(wid) and not seen_ids.has(wid):
			var item: Dictionary = manifest_by_id[wid]
			var sid := str(item.get("sanctuary_id", ""))
			if sid != "":
				if seen_sanctuaries.has(sid):
					continue
				seen_sanctuaries[sid] = true
			seen_ids[wid] = true
			result.append(item)

	# Dynamically pull any remaining sanctuaries from GameData.sanctuaries (e.g. newly added by peers)
	if gd != null and gd.get("sanctuaries") is Array:
		for s_var in gd.get("sanctuaries") as Array:
			if not (s_var is Dictionary):
				continue
			var sdef := s_var as Dictionary
			var sid := str(sdef.get("id", ""))
			if sid == "" or seen_sanctuaries.has(sid):
				continue
			var eid := sid + "-gate"
			if seen_ids.has(eid):
				eid = "sanctuary-" + sid
			seen_ids[eid] = true
			seen_sanctuaries[sid] = true
			var reg_id := str(sdef.get("sectorId", "sector-start"))
			var ex_v := float(sdef.get("entryX", 0.0))
			var ez_v := float(sdef.get("entryZ", 0.0))
			var s_pos := Vector3(ex_v, 122.0 if reg_id == "sector-sky" else 10.0, ez_v)
			# Align newly added sanctuary portals to actual 3D stone-arch world coordinates if JSON still holds legacy stub coords
			if sid == "amber-greenhouse" and absf(ex_v - 64.0) < 1.0 and absf(ez_v + 48.0) < 1.0:
				reg_id = "sector-start"
				s_pos = Vector3(24.0, 7.5, 56.0)
			elif sid == "starlight-observatory" and absf(ex_v - 356.0) < 1.0 and absf(ez_v - 78.0) < 1.0:
				reg_id = "sector-deep"
				s_pos = Vector3(-486.0, 14.0, -467.0)
			else:
				for fb in SANCTUARY_FALLBACKS:
					if str((fb as Dictionary).get("sanctuary_id", "")) == sid:
						if is_zero_approx(s_pos.x) and is_zero_approx(s_pos.z):
							s_pos = (fb as Dictionary)["pos"]
						break
			var sub_txt := str(sdef.get("subtitle", ""))
			var know_txt := str(sdef.get("knowledgeLabel", ""))
			var tag_txt := ("%s · %s" % [sub_txt, know_txt]).strip_edges()
			if tag_txt == "·" or tag_txt == "":
				tag_txt = "奇幻探索秘境"
			result.append({
				"id": eid,
				"name": str(sdef.get("name", sid)),
				"region_id": reg_id,
				"region_name": _region_name_for(gd, reg_id),
				"pos": s_pos,
				"type": "sanctuary_portal",
				"category": "sanctuary",
				"badge": "秘境",
				"sanctuary_id": sid,
				"habitat_id": "",
				"show_on_map": true,
				"tag": tag_txt,
			})

	# Ensure all 6 sanctuaries are always present even before sanctuaries.json expands
	for fb_v in SANCTUARY_FALLBACKS:
		var fb := fb_v as Dictionary
		var sid := str(fb["sanctuary_id"])
		var eid := str(fb["id"])
		if seen_sanctuaries.has(sid) or seen_ids.has(eid):
			continue
		seen_sanctuaries[sid] = true
		seen_ids[eid] = true
		var reg_id := str(fb["region_id"])
		result.append({
			"id": eid,
			"name": str(fb["name"]),
			"region_id": reg_id,
			"region_name": _region_name_for(gd, reg_id),
			"pos": fb["pos"],
			"type": "sanctuary_portal",
			"category": "sanctuary",
			"badge": "秘境",
			"sanctuary_id": sid,
			"habitat_id": "",
			"show_on_map": true,
			"tag": str(fb["tag"]),
		})

	# 3) All 6 Living Wild Pet Habitats (dynamic from HabitatEcology + GameData.habitats + fallbacks)
	var hab_entries: Array = []
	if ResourceLoader.exists("res://world/HabitatEcology.gd"):
		var hab_scr := load("res://world/HabitatEcology.gd") as GDScript
		if hab_scr != null:
			for m in hab_scr.get_script_method_list():
				if str(m.get("name", "")) == "get_habitat_registry":
					var h_v: Variant = hab_scr.call("get_habitat_registry")
					if h_v is Array:
						hab_entries = (h_v as Array).duplicate(true)
					break
	if gd != null and gd.get("habitats") is Array:
		for gh_v in gd.get("habitats") as Array:
			if gh_v is Dictionary:
				var gh := gh_v as Dictionary
				var ghid := str(gh.get("id", ""))
				if ghid != "":
					hab_entries.append({
						"id": ghid,
						"name": str(gh.get("name", ghid)),
						"region_id": str(gh.get("sectorId", "sector-start")),
						"pos": Vector3(float(gh.get("x", 0.0)), 14.0 if str(gh.get("sectorId", "")) == "sector-deep" else 6.0, float(gh.get("z", 0.0))),
						"pet_id": str(gh.get("petId", "")),
						"pet_name": str(gh.get("petName", str(gh.get("petId", "")))),
						"subtitle": str(gh.get("cue", "野生伙伴栖息地")),
					})
	for fb_h in WILD_HABITAT_FALLBACKS:
		hab_entries.append((fb_h as Dictionary).duplicate(true))

	for hb_v in hab_entries:
		if not (hb_v is Dictionary):
			continue
		var hb := hb_v as Dictionary
		var hid := str(hb.get("id", ""))
		if hid == "" or seen_habitats.has(hid) or seen_ids.has("habitat-" + hid):
			continue
		seen_habitats[hid] = true
		seen_ids["habitat-" + hid] = true
		var reg_id := str(hb.get("region_id", "sector-start"))
		var wp: Vector3 = hb.get("pos", Vector3.ZERO) if hb.get("pos") is Vector3 else Vector3.ZERO
		var pname := str(hb.get("pet_name", str(hb.get("pet_id", ""))))
		var sub := str(hb.get("subtitle", hb.get("tag", "%s 野生栖息地" % pname)))
		result.append({
			"id": "habitat-" + hid,
			"name": str(hb.get("name", hid)),
			"region_id": reg_id,
			"region_name": _region_name_for(gd, reg_id),
			"pos": wp,
			"type": "wild_habitat",
			"category": "habitat",
			"badge": "栖地",
			"sanctuary_id": "",
			"habitat_id": hid,
			"pet_id": str(hb.get("pet_id", "")),
			"pet_name": pname,
			"show_on_map": true,
			"tag": sub,
		})

	# 4) Regional Enterable Castles
	if ResourceLoader.exists("res://world/CastleHallBuilder.gd"):
		var cb_script := load("res://world/CastleHallBuilder.gd") as GDScript
		if cb_script != null:
			for m in cb_script.get_script_method_list():
				if str(m.get("name", "")) == "get_castle_registry":
					var castles: Variant = cb_script.call("get_castle_registry")
					if castles is Array:
						for c_var in castles as Array:
							if not (c_var is Dictionary):
								continue
							var c := c_var as Dictionary
							var cid := str(c.get("id", ""))
							if cid == "bellwind-citadel" or seen_ids.has(cid):
								continue
							seen_ids[cid] = true
							var reg_id := str(c.get("region_id", "sector-start"))
							result.append({
								"id": cid,
								"name": str(c.get("name", cid)),
								"region_id": reg_id,
								"region_name": _region_name_for(gd, reg_id),
								"pos": c.get("entry_pos", c.get("world_pos", Vector3.ZERO)),
								"type": "castle_interior",
								"category": "castle",
								"badge": "石堡",
								"sanctuary_id": "",
								"habitat_id": "",
								"show_on_map": false,
								"tag": "可进入区域石堡 · 零穿模星盘厅",
							})
					break

	return result


func _collect_featured_destinations() -> Array[Dictionary]:
	return get_phase5b_travel_registry()


func _on_landmark_action(dest: Dictionary) -> void:
	var wp: Vector3 = dest.get("pos", Vector3(0.0, 6.2, 26.0))
	var label := str(dest.get("name", "目的地"))
	var reg_id := str(dest.get("region_id", ""))
	if reg_id != "":
		WorldState.current_region_id = reg_id
		WorldState.region_changed.emit(reg_id, str(dest.get("region_name", label)))
	close_chart()
	WorldState.teleport_requested.emit(wp, label)


func _sync_atmosphere_controls() -> void:
	_on_weather_changed(WorldState.current_weather)
	_on_time_changed(WorldState.time_of_day)


func _on_weather_changed(weather_id: String) -> void:
	for wid in _weather_btns.keys():
		var btn: Button = _weather_btns[wid]
		var active := (str(wid) == weather_id)
		btn.get_node("WeatherCaption").add_theme_color_override("font_color", Color("45291e") if active else UiStyleBuilder.COL_CREAM)
		UiStyleBuilder.apply_button_states(btn, active, UiStyleBuilder.COL_AMBER_BORDER, 10, 6, 4)


func _on_time_changed(hour_val: float) -> void:
	if _time_slider != null and absf(_time_slider.value - hour_val) > 0.05:
		_time_slider.set_value_no_signal(hour_val)
	if _time_value_label != null:
		var h := int(floor(hour_val)) % 24
		var m := int(floor((hour_val - floor(hour_val)) * 60.0))
		_time_value_label.text = "时刻 %02d:%02d" % [h, m]


## Custom _draw() hand-painted maritime archipelago chart with Windward Sky City twin floating islands,
## 6 Sanctuaries, 6 Wild Habitats, interactive hover rings & non-overlapping warm amber labels.
class _ArchipelagoMapCanvas:
	extends Control

	signal landmark_selected(dest: Dictionary)

	var _destinations: Array[Dictionary] = []
	var _pins: Array[Dictionary] = []
	var _hovered_pin_idx: int = -1
	var _pressed := false
	var _dragging := false
	var _start := Vector2.ZERO
	var _initial := Vector2.ZERO
	var selected_id := ""
	var expanded := false

	# Only spread the six adjacent town destinations. These are visual offsets
	# from the plaza. The travel coordinates and navigation target stay exact.
	const TOWN_SLOTS := {
		"籽铃坡": Vector2(-38, -38),
		"铃风海港": Vector2(-52, 0),
		"晴岚花房": Vector2(-32, 40),
		"铃风镇广场": Vector2(32, -38),
		"晴穗花坪": Vector2(52, 0),
		"向阳坡风车": Vector2(38, 40),
	}


	func pan_to(offset: Vector2) -> void:
		position = offset.clamp(((get_parent() as Control).size - size).min(Vector2.ZERO), Vector2.ZERO)

	func _init() -> void:
		clip_contents = true

	func set_destinations(dests: Array[Dictionary]) -> void:
		_destinations = dests
		_hovered_pin_idx = -1
		_pressed = false
		queue_redraw()

	func refresh_map() -> void:
		queue_redraw()

	func _world_to_canvas(wx: float, wz: float) -> Vector2:
		var nx := clampf((wx + 720.0) / 1480.0, 0.08, 0.92)
		var nz := clampf((wz + 680.0) / 940.0, 0.09, 0.87)
		return Vector2(nx * size.x, nz * size.y)

	func _find_pin_at(pos: Vector2) -> int:
		var best_idx := -1
		# Label hits take precedence over another marker's touch halo.
		for i in range(_pins.size()):
			if (_pins[i]["label_rect"] as Rect2).has_point(pos):
				return i
		var best_dist := 21.0
		for i in range(_pins.size()):
			var pin := _pins[i]
			var p: Vector2 = pin["screen_pos"]
			var d := p.distance_to(pos)
			if d < best_dist:
				best_dist = d
				best_idx = i
			var badge: Rect2 = pin["label_rect"]
			var badge_dist := pos.distance_to(pos.clamp(badge.position, badge.end))
			if badge_dist < 6.0 and badge_dist < best_dist:
				best_dist = badge_dist
				best_idx = i
		return best_idx

	func _gui_input(event: InputEvent) -> void:
		if event is InputEventMouseMotion:
			var mm := event as InputEventMouseMotion
			if _pressed:
				var offset := mm.position + position - _start
				_dragging = _dragging or offset.length() > 6.0
				if _dragging:
					pan_to(_initial + offset)
				return
			var idx := _find_pin_at(mm.position)
			if idx != _hovered_pin_idx:
				_hovered_pin_idx = idx
				mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND if idx >= 0 else Control.CURSOR_ARROW
				queue_redraw()
			return
		if event is InputEventMouseButton:
			var mb := event as InputEventMouseButton
			if mb.button_index != MOUSE_BUTTON_LEFT:
				return
			if mb.pressed:
				_pressed = true
				_dragging = false
				_start = mb.position + position
				_initial = position
			elif _pressed:
				_pressed = false
				if not _dragging:
					var idx := _find_pin_at(mb.position)
					if idx >= 0:
						landmark_selected.emit(_pins[idx]["dest"])
			accept_event()

	func _map_pin_label(dest: Dictionary) -> String:
		var lname := str(dest.get("name", ""))
		match lname:
			"云帆天城观星台":
				return "天城观星台"
			"铃风海港栈桥":
				return "铃风海港"
			"晨汐石堡大厅":
				return "晨汐石堡"
		if lname.ends_with("入口"):
			lname = lname.substr(0, lname.length() - 2)
		return lname

	func _place_label_non_overlapping(
		anchor: Vector2,
		text_w: float,
		text_h: float,
		placed: Array[Rect2],
		bounds: Rect2,
		side: float = 0.0
	) -> Rect2:
		var pad_x := 5.0
		var pad_y := 2.0
		var bw := text_w + pad_x * 2.0
		var bh := text_h + pad_y * 2.0
		var candidates: Array[Vector2] = []
		var radii: Array[float] = [14.0, 28.0, 44.0, 62.0, 82.0, 102.0]
		var dirs: Array[Vector2] = [
			Vector2(1.0, 0.0), Vector2(-1.0, 0.0),
			Vector2(0.0, -1.0), Vector2(0.0, 1.0),
			Vector2(0.75, -0.66), Vector2(-0.75, -0.66),
			Vector2(0.75, 0.66), Vector2(-0.75, 0.66),
		]
		if side != 0.0:
			# The two columns read outwards, keeping the pointer unobstructed.
			candidates.append(Vector2(anchor.x + (22.0 if side > 0 else -bw - 22.0), anchor.y - bh * 0.5))
		for rad in radii:
			for dir in dirs:
				var cx := anchor.x + dir.x * rad
				var cy := anchor.y + dir.y * rad
				var px := cx if dir.x > 0.2 else (cx - bw if dir.x < -0.2 else cx - bw * 0.5)
				var py := cy if dir.y > 0.2 else (cy - bh if dir.y < -0.2 else cy - bh * 0.5)
				candidates.append(Vector2(px, py))

		var best_rect := Rect2(
			Vector2(clampf(anchor.x + 12.0, bounds.position.x, bounds.end.x - bw), clampf(anchor.y - bh * 0.5, bounds.position.y, bounds.end.y - bh)),
			Vector2(bw, bh)
		)
		var best_cost := INF
		for cand_pos in candidates:
			var clamped_pos := Vector2(
				clampf(cand_pos.x, bounds.position.x, bounds.end.x - bw),
				clampf(cand_pos.y, bounds.position.y, bounds.end.y - bh)
			)
			var rect := Rect2(clamped_pos, Vector2(bw, bh))
			var overlap_area := 0.0
			for existing in placed:
				var padded := existing.grow(2.5)
				if padded.intersects(rect):
					var inter := padded.intersection(rect)
					overlap_area += inter.size.x * inter.size.y
			if overlap_area <= 0.001:
				placed.append(rect)
				return rect
			var dist_pen := anchor.distance_to(rect.get_center()) * 0.35
			var cost := overlap_area * 100.0 + dist_pen
			if cost < best_cost:
				best_cost = cost
				best_rect = rect
		placed.append(best_rect)
		return best_rect

	func _draw() -> void:
		_pins.clear()
		var w := size.x
		var h := size.y
		if w <= 10.0 or h <= 10.0:
			return
		var font_bold := UiStyleBuilder.make_cjk_font(700)

		# chartPaint.ts relief baked once against WorldHeightfield's coordinates.
		# Only the pins, player and live labels are dynamic.
		draw_texture_rect(preload("res://ui/chart_relief.png"), Rect2(Vector2.ZERO, size), false)
		var c_sky := _world_to_canvas(120.0, -320.0)
		var c_sky_west_vis := c_sky + Vector2(-48.0, 14.0)
		var c_sky_east_vis := c_sky + Vector2(52.0, -18.0)
		var placed_rects: Array[Rect2] = [
			Rect2(Vector2(8.0, h - 88.0), Vector2(92.0, 84.0)),
			Rect2(Vector2(w - 294.0, h - 34.0), Vector2(290.0, 32.0)),
		]
		var safe_bounds := Rect2(Vector2(10.0, 10.0), Vector2(maxf(40.0, w - 20.0), maxf(40.0, h - 46.0)))

		# Collect visible pins & apply gentle deterministic radial repulsion for dense clusters so dots never stack
		var dest_list := _destinations
		var vis_dests: Array[Dictionary] = []
		var raw_pts: Array[Vector2] = []
		var draw_pts: Array[Vector2] = []
		for dest in dest_list:
			if not bool(dest.get("show_on_map", true)):
				continue
			var wp: Vector3 = dest.get("pos", Vector3.ZERO) if dest.get("pos") is Vector3 else Vector3.ZERO
			var lp := _world_to_canvas(wp.x, wp.z)
			if str(dest.get("id", "")) == "skycity-west-flower-isle":
				lp = c_sky_west_vis
			elif str(dest.get("id", "")) == "skycity-east-star-isle":
				lp = c_sky_east_vis
			vis_dests.append(dest)
			raw_pts.append(lp)
			draw_pts.append(lp)

		var plaza := _world_to_canvas(0.0, 16.0)
		var sides: Array[float] = []
		for i in range(draw_pts.size()):
			var slot: Vector2 = TOWN_SLOTS.get(_map_pin_label(vis_dests[i]), Vector2.ZERO)
			if slot != Vector2.ZERO and vis_dests.size() >= 6:
				# Ease towards geography as the map opens up at 1.75x.
				var offset := slot * (1.32 if expanded else 1.0)
				var goal := plaza + offset
				if expanded:
					goal = goal.lerp(raw_pts[i], 0.28)
				draw_pts[i] = goal
				raw_pts[i] = goal
				sides.append(signf(slot.x))
			else:
				sides.append(0.0)

		for _iter in range(8):
			for i in range(draw_pts.size()):
				for j in range(i + 1, draw_pts.size()):
					var delta := draw_pts[j] - draw_pts[i]
					var dist := delta.length()
					var gap := 39.0 if sides[i] != 0.0 or sides[j] != 0.0 else 30.0
					if dist < gap:
						var push_dir := delta.normalized() if dist > 0.01 else Vector2(cos(float(i * 1.7 + j)), sin(float(i * 1.7 + j)))
						var shift := push_dir * ((gap - dist) * 0.52)
						draw_pts[i] -= shift
						draw_pts[j] += shift
			for i in range(draw_pts.size()):
				var off := draw_pts[i] - raw_pts[i]
				if off.length() > 25.0:
					draw_pts[i] = raw_pts[i] + off.normalized() * 25.0
				draw_pts[i] = Vector2(
					clampf(draw_pts[i].x, safe_bounds.position.x + 12.0, safe_bounds.end.x - 12.0),
					clampf(draw_pts[i].y, safe_bounds.position.y + 12.0, safe_bounds.end.y - 12.0)
				)

		# Reserve every pin marker circle + player marker BEFORE placing any label
		var pp := _world_to_canvas(WorldState.player_position.x, WorldState.player_position.z)
		placed_rects.append(Rect2(pp - Vector2(12.0, 12.0), Vector2(24.0, 24.0)))
		for dp in draw_pts:
			placed_rects.append(Rect2(dp - Vector2(14.0, 14.0), Vector2(28.0, 28.0)))

		# Pass 1: compute non-overlapping label rects & draw leader lines + pin markers
		var label_entries: Array[Dictionary] = []
		# Reserve the compact town labels before surrounding low-density names.
		var badges: Dictionary = {}
		for i in range(vis_dests.size()):
			if sides[i] != 0.0:
				var name_text := _map_pin_label(vis_dests[i])
				var px := 14 if not expanded and str(vis_dests[i].get("category", "")) != "hub" else 15
				var width := font_bold.get_string_size(name_text, HORIZONTAL_ALIGNMENT_LEFT, -1, px).x
				badges[i] = _place_label_non_overlapping(draw_pts[i], width, 18.0, placed_rects, safe_bounds, sides[i])
		for idx in range(vis_dests.size()):
			var dest := vis_dests[idx]
			var lp := draw_pts[idx]
			var cat := str(dest.get("category", "hub"))
			var is_hov := (idx == _hovered_pin_idx or str(dest["id"]) == selected_id)

			var lname := _map_pin_label(dest)
			var badge_txt := lname
			var font_px := 14 if not expanded and sides[idx] != 0.0 and cat != "hub" else 15
			var tsz := font_bold.get_string_size(badge_txt, HORIZONTAL_ALIGNMENT_LEFT, -1, font_px)
			var lrect: Rect2 = badges[idx] if badges.has(idx) else _place_label_non_overlapping(lp, tsz.x, 18.0, placed_rects, safe_bounds)
			draw_line(lp, lrect.get_center(), Color("5a3a2c"), 1.5)

			label_entries.append({
				"rect": lrect,
				"center": lp,
				"art": "ruins" if cat == "sanctuary" else ("cottage" if cat == "landmark" else ("fold" if cat == "habitat" else "star")),
				"text": badge_txt,
				"px": font_px,
					"hov": is_hov,
			})
			_pins.append({
				"screen_pos": lp,
				"label_rect": lrect,
				"dest": dest,
			})

		# Group all sprites before the labels, avoiding a texture change per POI.
		for le in label_entries:
			var radius := 21.0 if le["hov"] else 14.0
			var spot: Vector2 = le["center"]
			if le["hov"]:
				draw_texture_rect(FieldArt.icon("ring"), Rect2(spot - Vector2.ONE * 23, Vector2.ONE * 46), false)
			draw_texture_rect(FieldArt.icon(le["art"]), Rect2(spot - Vector2.ONE * radius, Vector2.ONE * radius * 2.0), false)
		for le in label_entries:
			var r: Rect2 = le["rect"]
			draw_rect(r, Color("116178fa") if le["hov"] else Color("14253ee8"))
		for le in label_entries:
			var r: Rect2 = le["rect"]
			draw_string(font_bold, r.position + Vector2(5, 15), le["text"], HORIZONTAL_ALIGNMENT_LEFT, -1, int(le["px"]), UiStyleBuilder.COL_AMBER_TOP_GLOW if le["hov"] else UiStyleBuilder.COL_CREAM)

		draw_texture_rect(FieldArt.icon("pointer"), Rect2(pp - Vector2.ONE * 13, Vector2.ONE * 26), false)
