class_name CompanionRosterOverlay
extends Control
## Mobile-first 6-Pet Battle Party & 18-Companion Compendium Overlay (琥珀透明悬浮风格):
## - Displays all 18 original companions (owned/locked, element, rank stars, source category, training badge)
## - Source category filter tabs: 全部 / 秘境 / 栖地 / 首领 with live owned/total counts
## - Top 6-slot interactive Battle Party bar with one-tap swap / reorder / remove
## - Separate "设为同行伙伴" active field follower selection + Astrolabe Training jump
## - Full 4-piece Skyvale Amber Modal kit: double-gold frame, backdrop click-outside close (blocks click-through),
##   Escape key close, top-right circular gold rotating × close button, entrance & button tactile scale tweens

signal closed()
signal open_training_requested(companion_id: String)

const ABILITY_LABELS := {
	"flight": "御风载飞",
	"assist": "协击破障",
	"guard": "护势屏障",
}

const SOURCE_FILTERS := [
	{"id": "all", "label": "全部"},
	{"id": "sanctuary", "label": "秘境"},
	{"id": "habitat", "label": "栖地"},
	{"id": "boss", "label": "首领·初始"},
]

const SOURCE_HINTS := {
	"foundation": "初始结缘 · 预训练基座伙伴",
	"mob-noise-slime": "击败铃风原野「杂音团子」收服",
	"mob-overfit-mimic": "击败林缘「过拟合拟态兽」收服",
	"boss-nan-hydra": "击败首领「梯度爆裂多头蛇」收服",
	"boss-blind-titan": "击败首领「盲视巨像」收服",
	"boss-entropy-overlord": "击败暮潮首领「长夜领主」收服",
	"seed-hollow": "在「籽铃坡」野生栖地友善结缘",
	"shale-creek": "在「潮纹溪」野生栖地友善结缘",
	"wind-perch": "在「风羽台」野生栖地友善结缘",
	"amber-meadow": "在「晴穗花坪」野生栖地友善结缘",
	"lantern-grove": "在「萤灯樱涧」野生栖地友善结缘",
	"astral-cliff": "在「星落风崖」野生栖地友善结缘",
	"sanctuary:dawn-cavern": "通关秘境「萤晶洞窟」专属结缘",
	"sanctuary:waterfall-grotto": "通关秘境「飞瀑花庭」专属结缘",
	"sanctuary:mirror-illusion": "通关秘境「月镜水廊」专属结缘",
	"sanctuary:tide-echo-ruins": "通关秘境「潮汐圣殿」专属结缘",
	"sanctuary:amber-greenhouse": "通关秘境「晴岚花房」专属结缘",
	"sanctuary:starlight-observatory": "通关秘境「星穹天象台」专属结缘",
}

const SPECIES_ORDER := [
	"foundation", "echo", "moss",
	"kite", "mirror", "tide",
	"seedbell", "shale", "swift",
	"sun-fawn", "mist-kitsune", "star-griffin",
	"cavern-spark", "foam-fin", "prism-moth", "astral-echo",
	"petal-sprite", "comet-owl",
]

## Safe fallbacks for the 5 expanded companions so the 18-pet compendium works seamlessly
## before & after companions.json lands in parallel.
const COMPANION_FALLBACKS := {
	"petal-sprite": {
		"source": "sanctuary:amber-greenhouse",
		"name": "晴花灵",
		"role": "秘境·守护",
		"accent": "#9cf29b",
		"shape": "sprout",
		"ability": "guard",
		"element": "wind",
		"signature": "花穹沐露",
		"description": "晴岚花房晨露凝结的花冠精灵，展开晴花暖幕治愈并稳固护势。",
	},
	"comet-owl": {
		"source": "sanctuary:starlight-observatory",
		"name": "星轨鸮",
		"role": "秘境·飞行",
		"accent": "#c8b2ff",
		"shape": "bird",
		"ability": "flight",
		"element": "wind",
		"signature": "星轨俯冲",
		"description": "栖于星穹天象台金环之巅的星羽夜鸮，循星轨滑翔并精准引星破势。",
	},
	"sun-fawn": {
		"source": "amber-meadow",
		"name": "晴穗鹿",
		"role": "栖地·协击",
		"accent": "#ffd166",
		"shape": "sprout",
		"ability": "assist",
		"element": "rock",
		"signature": "麦穗晨跃",
		"description": "奔跑在晴穗花坪的金角幼鹿，踏过花海时激起暖阳麦浪追击异象。",
	},
	"mist-kitsune": {
		"source": "lantern-grove",
		"name": "岚雾狐",
		"role": "栖地·守护",
		"accent": "#7ee8db",
		"shape": "shell",
		"ability": "guard",
		"element": "tide",
		"signature": "萤灯迷岚",
		"description": "常在萤灯樱涧提灯漫步的翠尾灵狐，织起萤雾轻障化解重击。",
	},
	"star-griffin": {
		"source": "astral-cliff",
		"name": "星羽鹫",
		"role": "栖地·飞行",
		"accent": "#a5d8ff",
		"shape": "bird",
		"ability": "flight",
		"element": "wind",
		"signature": "星落裂风",
		"description": "盘旋于星落风崖的苍羽幼鹫，展开星辉羽翼载你御风远渡高空。",
	},
}

var _selected_comp_id: String = "foundation"
var _selected_party_slot: int = -1
var _active_source_filter: String = "all"
var _modal_panel: PanelContainer
var _open_tween: Tween

var _summary_lbl: Label
var _party_slots_row: HBoxContainer
var _party_hint_lbl: Label
var _filter_btns: Dictionary = {}
var _roster_grid: GridContainer

# Detail panel nodes
var _portrait := TextureRect.new()
var _detail_name_lbl: Label
var _detail_meta_lbl: Label
var _detail_elem_badge: PanelContainer
var _detail_role_badge: PanelContainer
var _detail_source_badge: PanelContainer
var _detail_train_badge: PanelContainer
var _detail_desc_lbl: Label
var _detail_source_lbl: Label
var _detail_stats_lbl: Label
var _detail_growth_lbl: Label
var _btn_set_follower: Button
var _btn_toggle_party: Button
var _btn_move_left: Button
var _btn_move_right: Button
var _btn_train: Button


func _ready() -> void:
	name = "CompanionRosterOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()
	WorldState.state_changed.connect(_on_world_state_changed)
	WorldState.party_updated.connect(func(_ord: Array) -> void:
		if visible:
			_refresh_all()
	)
	WorldState.companion_switched.connect(func(_cid: String) -> void:
		if visible:
			_refresh_all()
	)


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if event.is_action_pressed("ui_cancel") or (
		event is InputEventKey
		and (event as InputEventKey).pressed
		and not (event as InputEventKey).echo
		and (event as InputEventKey).keycode == KEY_ESCAPE
	):
		close_roster()
		get_viewport().set_input_as_handled()


func open_roster(focus_companion_id: String = "") -> void:
	var all_keys := _ordered_species_keys()
	if focus_companion_id != "" and all_keys.has(focus_companion_id):
		_selected_comp_id = focus_companion_id
	elif not all_keys.has(_selected_comp_id):
		_selected_comp_id = WorldState.active_companion
	_selected_party_slot = -1
	_active_source_filter = "all"
	visible = true
	WorldState.ui_modal_open = true
	_refresh_all()
	_play_modal_entrance()


func close_roster() -> void:
	if not visible:
		return
	visible = false
	_selected_party_slot = -1
	WorldState.ui_modal_open = false
	closed.emit()


func _on_world_state_changed() -> void:
	if visible:
		_refresh_all()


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
	btn.tooltip_text = "关闭弹窗 (Esc 或点击外部遮罩)"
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


func _build_ui() -> void:
	var backdrop := UiStyleBuilder.make_amber_backdrop()
	backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	backdrop.gui_input.connect(func(ev: InputEvent) -> void:
		if not visible:
			return
		if (ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT) \
				or (ev is InputEventScreenTouch and (ev as InputEventScreenTouch).pressed):
			close_roster()
			backdrop.accept_event()
	)
	add_child(backdrop)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	margin.add_theme_constant_override("margin_left", 42)
	margin.add_theme_constant_override("margin_right", 42)
	margin.add_theme_constant_override("margin_top", 26)
	margin.add_theme_constant_override("margin_bottom", 26)
	add_child(margin)

	_modal_panel = PanelContainer.new()
	_modal_panel.mouse_filter = Control.MOUSE_FILTER_STOP
	_modal_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(24,5,5))
	_modal_panel.resized.connect(func() -> void: _modal_panel.pivot_offset = _modal_panel.size * 0.5)
	margin.add_child(_modal_panel)

	var inner_frame := PanelContainer.new()
	inner_frame.mouse_filter = Control.MOUSE_FILTER_PASS
	inner_frame.add_theme_stylebox_override("panel", UiStyleBuilder.menu_padding())
	_modal_panel.add_child(inner_frame)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 10)
	inner_frame.add_child(root)

	# Luminous Amber Header Bar
	var hdr_wrap := PanelContainer.new()
	hdr_wrap.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_header_style(14, 14, 9))
	root.add_child(hdr_wrap)

	var hdr := HBoxContainer.new()
	hdr.add_theme_constant_override("separation", 12)
	hdr.alignment = BoxContainer.ALIGNMENT_CENTER
	hdr_wrap.add_child(hdr)

	var title_col := VBoxContainer.new()
	title_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_col.add_theme_constant_override("separation", 2)
	hdr.add_child(UiStyleBuilder.menu_icon("foundation_portrait",46.0))
	hdr.add_child(title_col)

	title_col.add_child(UiStyleBuilder.make_title_label("伙伴图鉴", 23, UiStyleBuilder.COL_AMBER_BRIGHT))
	_summary_lbl = UiStyleBuilder.make_body_label("已结缘 3 / 18  ·  当前同行：小岚兽  ·  出战队列：3 / 6", 12, UiStyleBuilder.COL_SUBTEXT)
	title_col.add_child(_summary_lbl)

	hdr.add_child(_make_circular_close_button(close_roster))

	# Top 6-pet battle party bar
	var party_card := PanelContainer.new()
	party_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(15, 12, 9))
	root.add_child(party_card)

	var party_vbox := VBoxContainer.new()
	party_vbox.add_theme_constant_override("separation", 7)
	party_card.add_child(party_vbox)

	var party_hdr := HBoxContainer.new()
	party_hdr.add_theme_constant_override("separation", 10)
	party_vbox.add_child(party_hdr)

	party_hdr.add_child(UiStyleBuilder.make_title_label("出战队伍", 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	_party_hint_lbl = UiStyleBuilder.make_body_label("轻触两名伙伴交换位置，首位为出战伙伴", 12, UiStyleBuilder.COL_TEAL)
	_party_hint_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_party_hint_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	party_hdr.add_child(_party_hint_lbl)

	_party_slots_row = HBoxContainer.new()
	_party_slots_row.add_theme_constant_override("separation", 8)
	party_vbox.add_child(_party_slots_row)

	# Main split: Left source-filtered 18-companion scrollable grid, Right companion detail & actions
	var split := HBoxContainer.new()
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.add_theme_constant_override("separation", 12)
	root.add_child(split)

	var left_panel := PanelContainer.new()
	left_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_panel.size_flags_stretch_ratio = 1.40
	left_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(15, 10, 10))
	split.add_child(left_panel)

	var left_vbox := VBoxContainer.new()
	left_vbox.add_theme_constant_override("separation", 8)
	left_panel.add_child(left_vbox)

	# Source category filter bar (全部 / 秘境 / 栖地 / 首领)
	var filter_row := HBoxContainer.new()
	filter_row.add_theme_constant_override("separation", 6)
	left_vbox.add_child(filter_row)
	for sf in SOURCE_FILTERS:
		var fid := str(sf["id"])
		var fbtn := UiStyleBuilder.make_amber_pill_button(str(sf["label"]), Vector2(0, 31))
		fbtn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		fbtn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(fbtn)
		fbtn.pressed.connect(func() -> void:
			_active_source_filter = fid
			_refresh_filter_buttons()
			_rebuild_roster_grid()
		)
		filter_row.add_child(fbtn)
		_filter_btns[fid] = fbtn

	var scroll := ScrollContainer.new()
	scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	left_vbox.add_child(scroll)

	_roster_grid = GridContainer.new()
	_roster_grid.columns = 3
	_roster_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_roster_grid.add_theme_constant_override("h_separation", 8)
	_roster_grid.add_theme_constant_override("v_separation", 6)
	scroll.add_child(_roster_grid)

	# Right detail card
	var right_panel := PanelContainer.new()
	right_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_panel.size_flags_stretch_ratio = 0.94
	right_panel.add_theme_stylebox_override(
		"panel",
		UiStyleBuilder.make_panel_style(Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.78), UiStyleBuilder.COL_AMBER_BORDER_STRONG, 16, 2, 16, 13)
	)
	split.add_child(right_panel)

	var dbox := VBoxContainer.new()
	dbox.add_theme_constant_override("separation", 8)
	right_panel.add_child(dbox)

	var d_hdr := HBoxContainer.new()
	d_hdr.add_theme_constant_override("separation", 8)
	dbox.add_child(d_hdr)

	_portrait.custom_minimum_size = Vector2(94, 94)
	_portrait.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_portrait.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	d_hdr.add_child(_portrait)
	_detail_name_lbl = UiStyleBuilder.make_title_label("小岚兽", 21, UiStyleBuilder.COL_AMBER_BRIGHT)
	_detail_name_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	d_hdr.add_child(_detail_name_lbl)

	_detail_elem_badge = UiStyleBuilder.make_badge("风系", Color(0.20, 0.30, 0.24, 0.85), UiStyleBuilder.COL_TEAL, 12)
	d_hdr.add_child(_detail_elem_badge)

	var badge_row := HBoxContainer.new()
	badge_row.add_theme_constant_override("separation", 6)
	dbox.add_child(badge_row)

	_detail_source_badge = UiStyleBuilder.make_badge("首领", UiStyleBuilder.COL_AMBER_KEY, UiStyleBuilder.COL_AMBER_BRIGHT, 11)
	badge_row.add_child(_detail_source_badge)

	_detail_role_badge = UiStyleBuilder.make_badge("御风载飞", UiStyleBuilder.COL_AMBER_KEY, UiStyleBuilder.COL_CREAM, 11)
	badge_row.add_child(_detail_role_badge)

	_detail_train_badge = UiStyleBuilder.make_badge("未训练", UiStyleBuilder.COL_AMBER_KEY, UiStyleBuilder.COL_MUTED, 11)
	badge_row.add_child(_detail_train_badge)

	dbox.add_child(UiStyleBuilder.make_amber_divider(1))

	_detail_meta_lbl = UiStyleBuilder.make_title_label("阶位 ★☆☆  ·  专属技：风羽回旋", 13, UiStyleBuilder.COL_AMBER)
	dbox.add_child(_detail_meta_lbl)

	_detail_desc_lbl = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_CREAM)
	_detail_desc_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	dbox.add_child(_detail_desc_lbl)

	var stats_well := PanelContainer.new()
	stats_well.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(12, 10, 8))
	dbox.add_child(stats_well)

	_detail_stats_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_TEAL)
	_detail_stats_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var stats_col := VBoxContainer.new()
	stats_well.add_child(stats_col)
	stats_col.add_child(_detail_stats_lbl)

	# Individual profile line: nature, IV spread, learnable moves and the next
	# evolution. This is what makes a companion read as a creature with a build
	# rather than a rank number.
	_detail_growth_lbl = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_AMBER_BRIGHT)
	_detail_growth_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	stats_col.add_child(_detail_growth_lbl)

	_detail_source_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	_detail_source_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	dbox.add_child(_detail_source_lbl)

	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	dbox.add_child(spacer)

	# Action buttons
	_btn_set_follower = UiStyleBuilder.make_amber_pill_button("设为同行", Vector2(0, 38), UiStyleBuilder.COL_TEAL)
	_attach_tactile_feedback(_btn_set_follower)
	_btn_set_follower.pressed.connect(_on_set_follower_pressed)
	dbox.add_child(_btn_set_follower)

	var party_ops := HBoxContainer.new()
	party_ops.add_theme_constant_override("separation", 6)
	dbox.add_child(party_ops)

	_btn_toggle_party = UiStyleBuilder.make_amber_pill_button("加入出战编队", Vector2(0, 38), UiStyleBuilder.COL_EMERALD)
	_btn_toggle_party.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_attach_tactile_feedback(_btn_toggle_party)
	_btn_toggle_party.pressed.connect(_on_toggle_party_pressed)
	party_ops.add_child(_btn_toggle_party)

	_btn_move_left = UiStyleBuilder.make_amber_pill_button("← 前移", Vector2(74, 38))
	_attach_tactile_feedback(_btn_move_left)
	_btn_move_left.pressed.connect(func() -> void: _shift_selected_in_party(-1))
	party_ops.add_child(_btn_move_left)

	_btn_move_right = UiStyleBuilder.make_amber_pill_button("后移 →", Vector2(74, 38))
	_attach_tactile_feedback(_btn_move_right)
	_btn_move_right.pressed.connect(func() -> void: _shift_selected_in_party(1))
	party_ops.add_child(_btn_move_right)

	_btn_train = UiStyleBuilder.make_amber_action_button("✦ 前往星盘训练台", Vector2(0, 42))
	_attach_tactile_feedback(_btn_train)
	_btn_train.pressed.connect(_on_train_pressed)
	dbox.add_child(_btn_train)


func _get_species_def(cid: String) -> Dictionary:
	var sp := GameData.get_companion(cid)
	if not sp.is_empty():
		return sp
	if COMPANION_FALLBACKS.has(cid):
		return COMPANION_FALLBACKS[cid] as Dictionary
	return {}


func _ordered_species_keys() -> Array[String]:
	var keys: Array[String] = []
	for k in SPECIES_ORDER:
		if GameData.companions.has(k) or COMPANION_FALLBACKS.has(k):
			keys.append(k)
	for k_var in GameData.companions.keys():
		var ks := str(k_var)
		if not keys.has(ks):
			keys.append(ks)
	return keys


static func _source_category(src: String) -> String:
	if src.begins_with("sanctuary:"):
		return "sanctuary"
	if src.begins_with("habitat:") or src in [
		"seed-hollow", "shale-creek", "wind-perch",
		"amber-meadow", "lantern-grove", "astral-cliff",
	]:
		return "habitat"
	return "boss"


static func _source_category_label(cat: String) -> String:
	match cat:
		"sanctuary":
			return "秘境"
		"habitat":
			return "栖地"
		_:
			return "首领"


static func _source_detail_label(src: String) -> String:
	if src == "foundation":
		return "初始结缘"
	if src.begins_with("mob-"):
		return "异象收服"
	if src.begins_with("boss-"):
		return "首领征讨"
	if src.begins_with("sanctuary:"):
		return "秘境结缘"
	return "栖地结缘"


static func _source_card_tag(src: String) -> String:
	if src == "foundation":
		return "初始"
	if src.begins_with("mob-"):
		return "异象"
	if src.begins_with("boss-"):
		return "首领"
	if src.begins_with("sanctuary:"):
		return "秘境"
	return "栖地"


static func _source_category_color(cat: String) -> Color:
	match cat:
		"sanctuary":
			return UiStyleBuilder.COL_TEAL
		"habitat":
			return UiStyleBuilder.COL_EMERALD
		_:
			return UiStyleBuilder.COL_AMBER_BRIGHT


func _refresh_all() -> void:
	var follower_def := _get_species_def(WorldState.active_companion)
	var follower_name := str(follower_def.get("name", WorldState.active_companion))
	var all_keys := _ordered_species_keys()
	var total_species := maxi(18, all_keys.size())
	_summary_lbl.text = "已结缘 %d / %d  ·  当前同行：%s  ·  出战队列：%d / 6" % [
		WorldState.companions_owned.size(),
		total_species,
		follower_name,
		WorldState.battle_order.size(),
	]
	_refresh_filter_buttons()
	_rebuild_party_slots()
	_rebuild_roster_grid()
	_refresh_detail()


func _refresh_filter_buttons() -> void:
	var all_keys := _ordered_species_keys()
	var counts_total := {"all": 0, "sanctuary": 0, "habitat": 0, "boss": 0}
	var counts_owned := {"all": 0, "sanctuary": 0, "habitat": 0, "boss": 0}
	for cid in all_keys:
		var sp := _get_species_def(cid)
		var cat := _source_category(str(sp.get("source", "")))
		var owned := WorldState.companions_owned.has(cid)
		counts_total["all"] = int(counts_total["all"]) + 1
		counts_total[cat] = int(counts_total.get(cat, 0)) + 1
		if owned:
			counts_owned["all"] = int(counts_owned["all"]) + 1
			counts_owned[cat] = int(counts_owned.get(cat, 0)) + 1

	for sf in SOURCE_FILTERS:
		var fid := str(sf["id"])
		if not _filter_btns.has(fid):
			continue
		var btn: Button = _filter_btns[fid]
		btn.text = "%s (%d/%d)" % [str(sf["label"]), int(counts_owned.get(fid, 0)), int(counts_total.get(fid, 0))]
		var active := (fid == _active_source_filter)
		var accent := _source_category_color(fid) if fid != "all" else UiStyleBuilder.COL_AMBER_BORDER_STRONG
		UiStyleBuilder.apply_button_states(btn, active, accent, 10, 6, 4)


func _decorate_card(btn: Button, id: String, party: bool, owned: bool) -> void:
	# Batch the portraits together and the names together, above the hit areas.
	var side := 38 if party else 42
	var face := TextureRect.new()
	face.texture = FieldArt.icon(id + "_portrait")
	face.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	face.mouse_filter = MOUSE_FILTER_IGNORE
	face.z_index = 1
	face.modulate.a = 1.0 if owned else 0.72
	btn.add_child(face)
	face.set_anchors_preset(PRESET_CENTER_LEFT)
	face.size = Vector2.ONE * side
	face.position = Vector2(6, (btn.size.y - side) * 0.5)
	var title := Label.new()
	title.text = btn.text
	btn.accessibility_name = btn.text.replace("\n", " ")
	btn.text = ""
	btn.add_child(title)
	title.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	title.offset_left = side + 11
	title.offset_right = -4
	title.mouse_filter = MOUSE_FILTER_IGNORE
	title.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	title.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	title.add_theme_font_override("font", UiStyleBuilder.make_cjk_font(700))
	title.add_theme_font_size_override("font_size", 13 if party else 14)
	title.add_theme_color_override("font_shadow_color", Color.TRANSPARENT)
	title.add_theme_color_override("font_color", btn.get_theme_color("font_color"))
	title.z_index = 2


func _rebuild_party_slots() -> void:
	for ch in _party_slots_row.get_children():
		ch.queue_free()

	var species_moves: Dictionary = GameData.pet_battle_meta.get("species_moves", {})
	for i in range(6):
		var slot_idx := i
		var has_pet := slot_idx < WorldState.battle_order.size()
		var cid := str(WorldState.battle_order[slot_idx]) if has_pet else ""
		var btn := Button.new()
		btn.focus_mode = Control.FOCUS_NONE
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.custom_minimum_size = Vector2(0.0, 48.0)
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND

		var is_swap_src := (_selected_party_slot == slot_idx)
		if has_pet:
			var sp := _get_species_def(cid)
			var cname := str(sp.get("name", cid))
			var rank := int(WorldState.companions_owned.get(cid, 1))
			var elem := str((species_moves.get(cid, {}) as Dictionary).get("element", sp.get("element", "wind")))
			var ecol := UiStyleBuilder.get_element_color(elem)
			var lead_tag := "★首发 " if slot_idx == 0 else "#%d " % (slot_idx + 1)
			btn.text = "%s%s\n%s · %s" % [lead_tag, cname, UiStyleBuilder.get_element_name(elem), UiStyleBuilder.get_rank_stars(rank)]
			var is_lit := is_swap_src or (cid == _selected_comp_id)
			UiStyleBuilder.apply_button_states(btn, is_lit, ecol, 12, 8, 4)
		else:
			btn.text = "#%d 空槽\n点击伙伴加入" % (slot_idx + 1)
			btn.add_theme_stylebox_override(
				"normal",
				UiStyleBuilder.make_button_style(Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.50), Color(1.0, 0.80, 0.50, 0.24), 12, 1, 8, 4)
			)
			btn.add_theme_stylebox_override(
				"hover",
				UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY, UiStyleBuilder.COL_AMBER_BORDER, 12, 1, 8, 4)
			)
			btn.add_theme_stylebox_override(
				"pressed",
				UiStyleBuilder.make_button_style(Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.82), UiStyleBuilder.COL_AMBER_BRIGHT, 12, 1, 8, 4)
			)
			btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
			btn.add_theme_color_override("font_color", UiStyleBuilder.COL_MUTED)
			btn.add_theme_color_override("font_hover_color", UiStyleBuilder.COL_CREAM)
			btn.add_theme_color_override("font_pressed_color", UiStyleBuilder.COL_AMBER_BRIGHT)

		btn.add_theme_font_override("font", UiStyleBuilder.make_cjk_font(700))
		btn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void: _on_party_slot_pressed(slot_idx))
		_party_slots_row.add_child(btn)
		if has_pet:
			_decorate_card(btn, cid, true, true)


func _on_party_slot_pressed(slot_idx: int) -> void:
	if slot_idx >= WorldState.battle_order.size():
		if WorldState.companions_owned.has(_selected_comp_id) and not WorldState.battle_order.has(_selected_comp_id):
			var next_order := WorldState.battle_order.duplicate()
			next_order.append(_selected_comp_id)
			WorldState.set_battle_order(next_order)
			SaveManager.save_game()
			_selected_party_slot = -1
			_refresh_all()
		return

	if _selected_party_slot == -1:
		_selected_party_slot = slot_idx
		_selected_comp_id = str(WorldState.battle_order[slot_idx])
		_party_hint_lbl.text = "已选中 #%d 槽位，再点击另一槽位即可互换位置！" % (slot_idx + 1)
		_refresh_all()
	elif _selected_party_slot == slot_idx:
		_selected_party_slot = -1
		_party_hint_lbl.text = "轻触两名伙伴交换位置，首位为出战伙伴"
		_refresh_all()
	else:
		var next_order := WorldState.battle_order.duplicate()
		var tmp: Variant = next_order[_selected_party_slot]
		next_order[_selected_party_slot] = next_order[slot_idx]
		next_order[slot_idx] = tmp
		_selected_party_slot = -1
		_party_hint_lbl.text = "已互换出战槽位顺序！"
		WorldState.set_battle_order(next_order)
		SaveManager.save_game()
		_refresh_all()


func _rebuild_roster_grid() -> void:
	for ch in _roster_grid.get_children():
		ch.queue_free()

	var species_moves: Dictionary = GameData.pet_battle_meta.get("species_moves", {})
	var keys := _ordered_species_keys()

	for cid in keys:
		var sp := _get_species_def(cid)
		var src_cat := _source_category(str(sp.get("source", "")))
		if _active_source_filter != "all" and src_cat != _active_source_filter:
			continue

		var owned := WorldState.companions_owned.has(cid)
		var rank := int(WorldState.companions_owned.get(cid, 0))
		var cname := str(sp.get("name", cid))
		var elem := str((species_moves.get(cid, {}) as Dictionary).get("element", sp.get("element", "wind")))
		var ecol := UiStyleBuilder.get_element_color(elem)
		var is_sel := (cid == _selected_comp_id)
		var is_follower := (cid == WorldState.active_companion)
		var party_pos := WorldState.battle_order.find(cid)

		var status_tags: PackedStringArray = []
		if is_follower:
			status_tags.append("同行")
		if party_pos >= 0:
			status_tags.append("#%d" % (party_pos + 1))
		if not owned:
			status_tags.append(_source_card_tag(str(sp.get("source", ""))))

		var train_rec: Variant = WorldState.companion_training.get(cid, null)
		var train_tag := ""
		if train_rec is Dictionary:
			var q := str(((train_rec as Dictionary).get("summary", {}) as Dictionary).get("quality", ""))
			if q == "converged":
				train_tag = " · 收敛"
			elif q != "":
				train_tag = " · 已训"

		var btn := Button.new()
		btn.focus_mode = Control.FOCUS_NONE
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.custom_minimum_size = Vector2(0.0, 56.0)
		btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND

		var line1 := "%s [%s]" % [cname, "·".join(status_tags)] if not status_tags.is_empty() else cname
		var ab_cn := str(ABILITY_LABELS.get(str(sp.get("ability", "assist")), "协战"))
		var line2 := "%s · %s%s · %s" % [
			UiStyleBuilder.get_element_name(elem).left(1),
			UiStyleBuilder.get_rank_stars(rank) if owned else "待结缘",
			train_tag,
			ab_cn.left(2),
		]
		btn.text = "%s\n%s" % [line1, line2]

		if is_sel:
			UiStyleBuilder.apply_button_states(btn, true, UiStyleBuilder.COL_AMBER_TOP_GLOW, 13, 10, 5)
		elif owned:
			UiStyleBuilder.apply_button_states(btn, false, ecol, 13, 10, 5)
		else:
			btn.add_theme_stylebox_override(
				"normal",
				UiStyleBuilder.make_button_style(Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.52), Color(0.86, 0.70, 0.50, 0.24), 13, 1, 10, 5)
			)
			btn.add_theme_stylebox_override(
				"hover",
				UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY, UiStyleBuilder.COL_AMBER_BORDER, 13, 1, 10, 5)
			)
			btn.add_theme_stylebox_override(
				"pressed",
				UiStyleBuilder.make_button_style(Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.86), UiStyleBuilder.COL_AMBER_BRIGHT, 13, 1, 10, 5)
			)
			btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
			btn.add_theme_color_override("font_color", UiStyleBuilder.COL_MUTED)
			btn.add_theme_color_override("font_hover_color", UiStyleBuilder.COL_CREAM)
			btn.add_theme_color_override("font_pressed_color", UiStyleBuilder.COL_AMBER_BRIGHT)

		btn.add_theme_font_override("font", UiStyleBuilder.make_cjk_font(700 if (owned or is_sel) else 500))
		btn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(btn)

		var target_cid := cid
		btn.pressed.connect(func() -> void:
			_selected_comp_id = target_cid
			_refresh_all()
		)
		_roster_grid.add_child(btn)
		_decorate_card(btn, cid, false, owned)


func _refresh_detail() -> void:
	_portrait.texture = FieldArt.icon(_selected_comp_id + "_portrait")
	var sp := _get_species_def(_selected_comp_id)
	var owned := WorldState.companions_owned.has(_selected_comp_id)
	var rank := int(WorldState.companions_owned.get(_selected_comp_id, 1))
	var species_moves: Dictionary = GameData.pet_battle_meta.get("species_moves", {})
	var move_info: Dictionary = species_moves.get(_selected_comp_id, {}) as Dictionary
	var elem := str(move_info.get("element", sp.get("element", "wind")))
	var sig := str(move_info.get("signature", sp.get("signature", "专属技")))
	var ecol := UiStyleBuilder.get_element_color(elem)
	var ability := str(sp.get("ability", "assist"))
	var src := str(sp.get("source", ""))
	var src_cat := _source_category(src)

	_detail_name_lbl.text = str(sp.get("name", _selected_comp_id)) + (" (未结缘)" if not owned else "")
	_set_badge(_detail_elem_badge, UiStyleBuilder.get_element_name(elem), ecol)
	_set_badge(_detail_source_badge, _source_detail_label(src), _source_category_color(src_cat))
	_set_badge(_detail_role_badge, "%s · %s" % [str(sp.get("role", "")), str(ABILITY_LABELS.get(ability, ability))], UiStyleBuilder.COL_AMBER_BRIGHT)

	var train_rec: Variant = WorldState.companion_training.get(_selected_comp_id, null)
	var train_summary: Dictionary = {}
	if train_rec is Dictionary and (train_rec as Dictionary).get("summary") is Dictionary:
		train_summary = (train_rec as Dictionary)["summary"] as Dictionary

	if not owned:
		_set_badge(_detail_train_badge, "尚未结缘", UiStyleBuilder.COL_MUTED)
	elif train_summary.is_empty():
		_set_badge(_detail_train_badge, "待星盘训练", UiStyleBuilder.COL_AMBER)
	else:
		var q := str(train_summary.get("quality", "converged"))
		var q_cn := "共鸣收敛" if q == "converged" else ("过拟合" if q == "overfit" else ("欠拟合" if q == "underfit" else "待调优"))
		_set_badge(_detail_train_badge, "训练: " + q_cn, UiStyleBuilder.COL_EMERALD if q == "converged" else UiStyleBuilder.COL_CORAL)

	_detail_meta_lbl.text = "阶位 %s  ·  专属技：%s" % [UiStyleBuilder.get_rank_stars(rank) if owned else "☆☆☆", sig]
	_detail_desc_lbl.text = str(sp.get("description", "晴岚群岛的可爱伙伴。"))

	var battle_script := load("res://core/PetBattleEngine.gd") as GDScript
	if battle_script != null:
		var stats: Dictionary = battle_script.call("companion_power", _selected_comp_id, rank, train_summary, WorldState.mastered_knowledge.size()) as Dictionary
		_detail_stats_lbl.text = "协击伤害 %d · 护盾时长 %.1fs · 御风续航 %.0fm · 冷却 %.1fs" % [
			int(stats.get("damage", 28)),
			float(stats.get("guardMs", 3800)) / 1000.0,
			float(stats.get("flightDistance", 28.0)),
			float(stats.get("cooldownMs", 7600)) / 1000.0,
		]
	else:
		_detail_stats_lbl.text = ""

	_detail_source_lbl.text = "结缘途径：" + str(SOURCE_HINTS.get(src, src))
	_refresh_growth_line(owned)


## Fills the individual-profile line from PetGrowthSystem.
##
## Every companion now carries a nature and a private-variation spread derived from
## its (species, seed) pair, so two "小岚兽" are no longer identical. The seed lives
## in WorldState.companion_seeds and is created on first sight, which keeps existing
## saves valid: a companion without a stored seed simply gets a deterministic one.
func _refresh_growth_line(owned: bool) -> void:
	if _detail_growth_lbl == null:
		return
	var growth: Variant = load("res://core/PetGrowthSystem.gd")
	if not is_instance_valid(growth):
		_detail_growth_lbl.text = ""
		return
	var seed_val: int = WorldState.get_companion_seed(_selected_comp_id)
	var profile: Dictionary = growth.call("individual_for", _selected_comp_id, seed_val) as Dictionary
	if profile.is_empty():
		_detail_growth_lbl.text = ""
		return
	var rank := int(WorldState.companions_owned.get(_selected_comp_id, 1))
	var level := int(WorldState.companion_levels.get(_selected_comp_id, 1))
	var nature_id := str(profile.get("nature", ""))
	var nature_cn := str(growth.call("nature_name", nature_id))
	var ivs: Dictionary = profile.get("ivs", {}) as Dictionary
	var iv_sum := 0
	for k in ivs.keys():
		iv_sum += int(ivs[k])
	var moves: Array = growth.call("learnset_for", _selected_comp_id, level, rank) as Array
	var evo: String = str(growth.call("check_evolution", _selected_comp_id, level, rank,
		{"level": level, "rank": rank, "ivs": ivs}))
	var evo_name := ""
	if evo != "":
		var sp_def := _get_species_def(evo)
		evo_name = str(sp_def.get("name", evo))
	var parts: PackedStringArray = []
	parts.append("性格 %s" % (nature_cn if nature_cn != "" else "—"))
	parts.append("个体 %d/186" % iv_sum)
	parts.append("可学 %d 技" % moves.size())
	if evo_name != "":
		parts.append("可进化 → %s" % evo_name)
	_detail_growth_lbl.text = ("  ·  ".join(parts)) if owned else "尚未结缘，个体特征未显现"

	var is_follower := (_selected_comp_id == WorldState.active_companion)
	_btn_set_follower.disabled = (not owned) or is_follower
	_btn_set_follower.text = "正在同行" if is_follower else "设为同行"

	var party_idx := WorldState.battle_order.find(_selected_comp_id)
	var in_party := (party_idx >= 0)
	_btn_toggle_party.disabled = (not owned) or (in_party and WorldState.battle_order.size() <= 1) or ((not in_party) and WorldState.battle_order.size() >= 6)
	if in_party:
		_btn_toggle_party.text = "移出出战编队 (#%d)" % (party_idx + 1)
	elif WorldState.battle_order.size() >= 6:
		_btn_toggle_party.text = "出战编队已满 (6/6)"
	else:
		_btn_toggle_party.text = "加入出战编队 (%d/6)" % WorldState.battle_order.size()

	_btn_move_left.disabled = (not in_party) or party_idx <= 0
	_btn_move_right.disabled = (not in_party) or party_idx >= WorldState.battle_order.size() - 1
	_btn_train.disabled = not owned


func _set_badge(badge: PanelContainer, text: String, col: Color) -> void:
	var lbl := badge.get_node_or_null("BadgeLabel") as Label
	if lbl != null:
		lbl.text = text
		lbl.add_theme_color_override("font_color", col)
	var sb := StyleBoxFlat.new()
	sb.bg_color = UiStyleBuilder.COL_AMBER_SUNKEN.lerp(col,0.15)
	sb.border_color = Color(col.r, col.g, col.b, 0.72)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(999)
	sb.content_margin_left = 10.0
	sb.content_margin_right = 10.0
	sb.content_margin_top = 3.0
	sb.content_margin_bottom = 3.0
	sb.anti_aliasing = true
	badge.add_theme_stylebox_override("panel", sb)


func _on_set_follower_pressed() -> void:
	if not WorldState.companions_owned.has(_selected_comp_id):
		return
	WorldState.switch_companion(_selected_comp_id)
	SaveManager.save_game()
	var cname := str(_get_species_def(_selected_comp_id).get("name", _selected_comp_id))
	WorldState.toast_requested.emit("已切换同行跟随伙伴为「%s」" % cname)
	_refresh_all()


func _on_toggle_party_pressed() -> void:
	if not WorldState.companions_owned.has(_selected_comp_id):
		return
	var next_order := WorldState.battle_order.duplicate()
	var idx := next_order.find(_selected_comp_id)
	if idx >= 0:
		if next_order.size() <= 1:
			return
		next_order.remove_at(idx)
	else:
		if next_order.size() >= 6:
			return
		next_order.append(_selected_comp_id)
	WorldState.set_battle_order(next_order)
	SaveManager.save_game()
	_refresh_all()


func _shift_selected_in_party(delta: int) -> void:
	var idx := WorldState.battle_order.find(_selected_comp_id)
	if idx < 0:
		return
	var target := idx + delta
	if target < 0 or target >= WorldState.battle_order.size():
		return
	var next_order := WorldState.battle_order.duplicate()
	var tmp: Variant = next_order[idx]
	next_order[idx] = next_order[target]
	next_order[target] = tmp
	WorldState.set_battle_order(next_order)
	SaveManager.save_game()
	_refresh_all()


func _on_train_pressed() -> void:
	if not WorldState.companions_owned.has(_selected_comp_id):
		return
	var cid := _selected_comp_id
	close_roster()
	open_training_requested.emit(cid)
