class_name SkillTreeOverlay
extends Control
## Ported from src/world/ui/SkillTreeModal.tsx (202 lines) — the traveler-kit
## forge modal: 4 upgradeable ship modules (唤灵风铃/轻行靴/石纹护符/引响徽章)
## with LV pips + shard costs, sanctuary relic pills and a derived-stat footer.
## Upgrade economy lives in WorldState.upgrade_ship_module(); this file is view.

signal closed()

const MAX_LEVEL := 5

# ----------------------------------------------------------------------------
# Static pure logic
# ----------------------------------------------------------------------------

static func combat_power(level: int, cannon_damage: int, max_shield: int, upgrade_total: int) -> int:
	return level * 40 + cannon_damage * 3 + max_shield + upgrade_total * 25


static func card_state(key: String, lv: int, shards: int) -> Dictionary:
	var is_max := lv >= MAX_LEVEL
	var cost := 40 + lv * 45
	var can_afford := shards >= cost
	var btn_text := "已满级" if is_max else ("升级 · %d 碎片" % cost)
	return {
		"is_max": is_max,
		"cost": cost,
		"can_afford": can_afford,
		"btn_text": btn_text,
		"disabled": is_max or not can_afford,
		"stat_text": GameData.ship_module_stat(key, lv),
	}


static func relic_pills(owned_relics: Dictionary) -> Array:
	var out: Array = []
	for s in GameData.sanctuaries:
		if not (s is Dictionary):
			continue
		var relic: Dictionary = s.get("relic", {}) as Dictionary
		if relic.is_empty():
			continue
		var rid := str(relic.get("id", ""))
		var owned := bool(owned_relics.get(rid, false))
		out.append({
			"relic_id": rid,
			"name": str(relic.get("name", "")),
			"summary": str(relic.get("summary", "")),
			"sanc_name": str(s.get("name", "")),
			"owned": owned,
			"pill_text": ("✦ %s" if owned else "◇ %s") % str(relic.get("name", "")),
			"sub_text": str(relic.get("summary", "")) if owned else ("%s首通获取" % str(s.get("name", ""))),
		})
	return out


# ----------------------------------------------------------------------------
# Instance
# ----------------------------------------------------------------------------

var _entrance_tween: Tween = null
var _panel: PanelContainer
var _cp_lbl: Label
var _wallet_lbl: Label
var _grid: GridContainer
var _relic_box: VBoxContainer
var _footer_lbl: Label


func _ready() -> void:
	name = "SkillTreeOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()
	WorldState.state_changed.connect(func() -> void:
		if visible:
			_refresh()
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
		close_forge()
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
	_panel.custom_minimum_size = Vector2(760.0, 560.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(_panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	_panel.add_child(root_v)

	# Header
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 12)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_v.add_theme_constant_override("separation", 2)
	head.add_child(UiStyleBuilder.menu_icon("workshop",46.0))
	head.add_child(head_v)
	head_v.add_child(UiStyleBuilder.make_body_label("晴岚物语 · 旅人行装", 11, UiStyleBuilder.COL_MUTED))
	var title_row := HBoxContainer.new()
	title_row.add_theme_constant_override("separation", 8)
	head_v.add_child(title_row)
	title_row.add_child(UiStyleBuilder.make_title_label("行装工坊", 21))
	title_row.add_child(UiStyleBuilder.make_body_label("战力", 12, UiStyleBuilder.COL_MUTED))
	_cp_lbl = UiStyleBuilder.make_title_label("0 CP", 16, UiStyleBuilder.COL_TEAL)
	title_row.add_child(_cp_lbl)
	head_v.add_child(UiStyleBuilder.make_body_label("帮助居民、点亮遗迹或净化异象，都能获得回响碎片以强化行装。", 12, UiStyleBuilder.COL_SUBTEXT))
	var wallet_v := VBoxContainer.new()
	wallet_v.add_theme_constant_override("separation", 6)
	wallet_v.alignment = BoxContainer.ALIGNMENT_END
	head.add_child(wallet_v)
	_wallet_lbl = UiStyleBuilder.make_body_label("✦ 0 回响碎片", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_wallet_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	wallet_v.add_child(_wallet_lbl)
	var close_btn := UiStyleBuilder.make_circle_close_button(38.0)
	close_btn.pressed.connect(close_forge)
	wallet_v.add_child(close_btn)
	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	# Scrollable body
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	root_v.add_child(scroll)
	var body_v := VBoxContainer.new()
	body_v.add_theme_constant_override("separation", 12)
	body_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(body_v)

	_grid = GridContainer.new()
	_grid.columns = 2
	_grid.add_theme_constant_override("h_separation", 12)
	_grid.add_theme_constant_override("v_separation", 12)
	_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body_v.add_child(_grid)

	var relics_title := UiStyleBuilder.make_title_label("秘境专属行装（通关秘境永久生效）", 14)
	body_v.add_child(relics_title)
	_relic_box = VBoxContainer.new()
	_relic_box.add_theme_constant_override("separation", 6)
	body_v.add_child(_relic_box)

	root_v.add_child(UiStyleBuilder.make_amber_divider(2))
	_footer_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	_footer_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	root_v.add_child(_footer_lbl)


func open_forge() -> void:
	visible = true
	WorldState.ui_modal_open = true
	_refresh()
	_play_entrance()


func close_forge() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _refresh() -> void:
	var upgrades: Dictionary = WorldState.ship_upgrades
	var upgrade_total := 0
	for k in upgrades.keys():
		upgrade_total += int(upgrades[k])
	_cp_lbl.text = "%d CP" % combat_power(WorldState.level, WorldState.cannon_damage, WorldState.max_shield, upgrade_total)
	_wallet_lbl.text = "✦ %d 回响碎片" % WorldState.shards

	for ch in _grid.get_children():
		ch.queue_free()
	for mod_v in GameData.SHIP_MODULES:
		_grid.add_child(_build_module_card(mod_v as Dictionary))

	for ch in _relic_box.get_children():
		ch.queue_free()
	var relic_row := HBoxContainer.new()
	relic_row.add_theme_constant_override("separation", 8)
	_relic_box.add_child(relic_row)
	for pill_v in relic_pills(WorldState.unlocked_relics):
		var pill: Dictionary = pill_v as Dictionary
		relic_row.add_child(_build_relic_pill(pill))

	var stats := WorldState.get_ship_derived_stats()
	_footer_lbl.text = "当前总护盾：%d　｜　精灵灵力：%d　｜　移速倍率：%.2f×　｜　感知半径：%dm　｜　已净化异常体：%d" % [
		int(stats["max_shield"]), int(stats["cannon_damage"]), float(stats["speed_multiplier"]),
		int(stats["lock_range"]), int(stats["defeated_count"]),
	]


func _build_module_card(mod: Dictionary) -> Control:
	var key := str(mod.get("key", ""))
	var lv := int(WorldState.ship_upgrades.get(key, 0))
	var cs := card_state(key, lv, WorldState.shards)

	var card := PanelContainer.new()
	card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 14, 12))

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 6)
	card.add_child(v)

	# Top row: glyph + name/tag + LV
	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 10)
	v.add_child(top)
	var glyph := UiStyleBuilder.make_glyph(_module_glyph(key), 30.0, UiStyleBuilder.COL_AMBER_BRIGHT)
	glyph.custom_minimum_size = Vector2(30.0, 30.0)
	top.add_child(glyph)
	var name_v := VBoxContainer.new()
	name_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	name_v.add_theme_constant_override("separation", 3)
	top.add_child(name_v)
	name_v.add_child(UiStyleBuilder.make_title_label(str(mod.get("name", "")), 15))
	var tag := UiStyleBuilder.make_badge(str(mod.get("ml_tag", "")), UiStyleBuilder.COL_AMBER_INLAY, UiStyleBuilder.COL_SUBTEXT, 10)
	name_v.add_child(tag)
	var lv_lbl := UiStyleBuilder.make_title_label("LV.%d/%d" % [lv, MAX_LEVEL], 13, UiStyleBuilder.COL_AMBER if lv < MAX_LEVEL else UiStyleBuilder.COL_TEAL)
	top.add_child(lv_lbl)

	v.add_child(UiStyleBuilder.make_body_label(str(mod.get("desc", "")), 12, UiStyleBuilder.COL_MUTED))

	# Pips row
	var pips := HBoxContainer.new()
	pips.add_theme_constant_override("separation", 5)
	v.add_child(pips)
	for i in range(MAX_LEVEL):
		var pip := PanelContainer.new()
		pip.custom_minimum_size = Vector2(26.0, 8.0)
		var pip_sb := UiStyleBuilder.make_panel_style(
			UiStyleBuilder.COL_AMBER if i < lv else UiStyleBuilder.COL_AMBER_SUNKEN,
			UiStyleBuilder.COL_AMBER_BORDER if i < lv else Color(1.0, 0.8, 0.52, 0.24),
			4, 1, 0, 0)
		UiStyleBuilder.strip_inner_shadow(pip_sb)
		pip.add_theme_stylebox_override("panel", pip_sb)
		pips.add_child(pip)

	# Foot row: stat + upgrade button
	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 10)
	v.add_child(foot)
	var stat_lbl := UiStyleBuilder.make_body_label(str(cs["stat_text"]), 12, UiStyleBuilder.COL_CREAM)
	stat_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	foot.add_child(stat_lbl)
	var btn := UiStyleBuilder.make_amber_pill_button(str(cs["btn_text"]), Vector2(128, 36), UiStyleBuilder.COL_AMBER_BORDER, bool(cs["can_afford"]) and not bool(cs["is_max"]))
	btn.disabled = bool(cs["disabled"])
	btn.pressed.connect(_on_upgrade_pressed.bind(key, str(mod.get("name", ""))))
	foot.add_child(btn)
	return card


func _module_glyph(key: String) -> String:
	match key:
		"cannon":
			return "resonance"
		"thruster":
			return "dash"
		"shield":
			return "shelter"
		"radar":
			return "astrolabe"
	return "star"


func _build_relic_pill(pill: Dictionary) -> Control:
	var bg := UiStyleBuilder.COL_AMBER_KEY_HOVER if bool(pill["owned"]) else UiStyleBuilder.COL_AMBER_SUNKEN
	var fg := UiStyleBuilder.COL_AMBER_BRIGHT if bool(pill["owned"]) else UiStyleBuilder.COL_MUTED
	var pc := UiStyleBuilder.make_badge(str(pill["pill_text"]), bg, fg, 12)
	pc.tooltip_text = str(pill["sub_text"])
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 2)
	v.add_child(pc)
	var sub := UiStyleBuilder.make_body_label(str(pill["sub_text"]), 10, UiStyleBuilder.COL_MUTED)
	v.add_child(sub)
	return v


func _on_upgrade_pressed(key: String, name: String) -> void:
	var res: Dictionary = WorldState.upgrade_ship_module(key)
	if bool(res.get("ok", false)):
		WorldState.toast_requested.emit("⚡「%s」已升级至 LV.%d！战斗力大幅提升 +45 XP" % [name, int(res.get("new_level", 0))])
	else:
		WorldState.toast_requested.emit(str(res.get("reason", "无法升级")))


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