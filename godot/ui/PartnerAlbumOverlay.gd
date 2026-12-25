class_name PartnerAlbumOverlay
extends Control
## Ported from src/world/ui/PartnerAlbum.tsx (125 lines) — the partner album
## modal: owned-companion roll, element panorama figure with swipe paging,
## 同行/招式 detail tabs and 设为同行 / 星盘训练 actions. All stats come from
## PetBattleEngine.prepare_fighter + CompanionTrainingEngine.train_cost.

signal closed()
signal open_training_requested(companion_id: String)
signal equip_requested(companion_id: String)

const SKILL_ORDER: Array[String] = ["pulse", "signature", "shelter", "resonance"]

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func quality_label(quality: String) -> String:
	match quality:
		"converged":
			return "星盘收敛 · 属性已固化"
		"underfit":
			return "欠拟合 · 建议补练"
		"overfit":
			return "过拟合 · 需验证集复核"
		"diverged":
			return "发散 · 请降低学习率"
		"oscillating":
			return "震荡 · 学习率偏高"
	return ""


static func unlock_text(ability: String, rank: int, rank_cap: int) -> String:
	if rank >= rank_cap:
		return ""
	match ability:
		"assist":
			return "提高伤害并缩短冷却"
		"flight":
			return "延长飞行距离并抢先行动"
		"guard":
			return "加厚护罩并稳定减伤"
	return ""


static func ordered_owned_ids(owned: Dictionary, battle_order: Array) -> Array[String]:
	var out: Array[String] = []
	for oid in battle_order:
		var s := str(oid)
		if owned.has(s) and not out.has(s):
			out.append(s)
	for cid in HabitatEcologyEngine.ALL_COMPANION_IDS:
		if owned.has(cid) and not out.has(cid):
			out.append(cid)
	for key in owned.keys():
		var s := str(key)
		if not out.has(s):
			out.append(s)
	return out


static func album_entries(
	owned: Dictionary,
	training: Dictionary,
	battle_order: Array,
	player_level: int,
	max_shield: int,
	cannon_damage: int
) -> Array:
	var rank_cap: int = int((GameData.companion_growth as Dictionary).get("maxRank", 3))
	var out: Array = []
	for cid in ordered_owned_ids(owned, battle_order):
		var rank := clampi(int(owned.get(cid, 1)), 1, rank_cap)
		var sp: Dictionary = GameData.get_companion(cid)
		var tr_rec: Variant = training.get(cid, {})
		var tr_summary: Dictionary = {}
		var quality := ""
		if tr_rec is Dictionary and (tr_rec as Dictionary).get("summary") is Dictionary:
			tr_summary = (tr_rec as Dictionary)["summary"] as Dictionary
			quality = str(tr_summary.get("quality", ""))
		var ability := str(sp.get("ability", "assist"))
		var fighter := PetBattleEngine.prepare_fighter(cid, rank, player_level, max_shield, cannon_damage, tr_summary)
		out.append({
			"id": cid,
			"name": str(sp.get("name", cid)),
			"rank": rank,
			"rank_cap": rank_cap,
			"next_cost": CompanionTrainingEngine.train_cost(rank, cid),
			"element_key": str(fighter.get("element_key", "wind")),
			"element_cn": str(fighter.get("element", "风")),
			"beats_cn": PetBattleEngine.beats_element(str(fighter.get("element_key", "wind"))),
			"ability": ability,
			"ability_label": str(GameData.COMPANION_ABILITY_LABELS.get(ability, ability)),
			"role": str(sp.get("role", "")),
			"description": str(sp.get("description", "")),
			"training_label": quality_label(quality),
			"next_unlock": unlock_text(ability, rank, rank_cap),
			"max": int(fighter.get("max", 0)),
			"power": int(fighter.get("power", 0)),
			"speed": int(fighter.get("speed", 0)),
			"signature": str(fighter.get("signature", "专属技")),
			"owned": true,
		})
	return out


static func skill_rows(fighter_elem: String, comp_id: String) -> Array:
	## Move rows for the 招式 tab (PartnerAlbum.tsx skills.map(moveInfo)).
	var rows: Array = []
	var fake_fighter := {"ability": str(GameData.get_companion(comp_id).get("ability", "assist")), "signature": ""}
	var sp_moves: Dictionary = (GameData.pet_battle_meta as Dictionary).get("species_moves", {}) as Dictionary
	var mv: Dictionary = sp_moves.get(comp_id, {}) as Dictionary
	fake_fighter["signature"] = str(mv.get("signature", "专属技"))
	for skill in SKILL_ORDER:
		var info := PetBattleEngine.move_info(fake_fighter, skill)
		rows.append({"skill": skill, "name": str(info.get("name", "")), "note": str(info.get("note", ""))})
	return rows


static func shortfall(shards: int, next_cost: int) -> int:
	return maxi(0, next_cost - shards)


# ----------------------------------------------------------------------------
# Instance state & UI
# ----------------------------------------------------------------------------

var _entries: Array = []
var _index := 0
var _show_combat := false
var _entrance_tween: Tween = null
var _drag_origin := Vector2.ZERO
var _dragging := false

var _panel: PanelContainer
var _roll_box: VBoxContainer
var _figure: _AlbumFigureControl
var _figure_meta: Label
var _title_lbl: Label
var _rank_pips: HBoxContainer
var _tab_follow: Button
var _tab_moves: Button
var _detail_box: VBoxContainer
var _short_lbl: Label
var _btn_equip: Button
var _btn_train: Button


func _ready() -> void:
	name = "PartnerAlbumOverlay"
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
		close_album()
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
	_panel.custom_minimum_size = Vector2(880.0, 560.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 20, 16))
	center.add_child(_panel)

	var hbox := HBoxContainer.new()
	hbox.add_theme_constant_override("separation", 14)
	_panel.add_child(hbox)

	# Left roll of owned companions
	var roll_scroll := ScrollContainer.new()
	roll_scroll.custom_minimum_size = Vector2(158.0, 0.0)
	roll_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	hbox.add_child(roll_scroll)
	_roll_box = VBoxContainer.new()
	_roll_box.add_theme_constant_override("separation", 8)
	_roll_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	roll_scroll.add_child(_roll_box)

	# Right album page
	var page := VBoxContainer.new()
	page.add_theme_constant_override("separation", 8)
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.size_flags_vertical = Control.SIZE_EXPAND_FILL
	hbox.add_child(page)

	_figure = _AlbumFigureControl.new()
	_figure.custom_minimum_size = Vector2(0.0, 210.0)
	_figure.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_figure.step_requested.connect(_step)
	page.add_child(_figure)

	_figure_meta = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	_figure_meta.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	page.add_child(_figure_meta)

	var title_row := HBoxContainer.new()
	title_row.add_theme_constant_override("separation", 10)
	page.add_child(title_row)
	_title_lbl = UiStyleBuilder.make_title_label("", 20)
	title_row.add_child(UiStyleBuilder.menu_icon("kite_portrait",40.0))
	title_row.add_child(_title_lbl)
	_rank_pips = HBoxContainer.new()
	_rank_pips.add_theme_constant_override("separation", 5)
	_rank_pips.alignment = BoxContainer.ALIGNMENT_CENTER
	title_row.add_child(_rank_pips)
	var title_spacer := Control.new()
	title_spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_row.add_child(title_spacer)
	_tab_follow = UiStyleBuilder.make_amber_pill_button("同行", Vector2(72, 32), UiStyleBuilder.COL_AMBER_BORDER, true)
	_tab_follow.pressed.connect(func() -> void: _show_combat = false; _refresh_detail())
	title_row.add_child(_tab_follow)
	_tab_moves = UiStyleBuilder.make_amber_pill_button("招式", Vector2(72, 32))
	_tab_moves.pressed.connect(func() -> void: _show_combat = true; _refresh_detail())
	title_row.add_child(_tab_moves)

	var detail_scroll := ScrollContainer.new()
	detail_scroll.custom_minimum_size = Vector2(0.0, 150.0)
	detail_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	detail_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	page.add_child(detail_scroll)
	_detail_box = VBoxContainer.new()
	_detail_box.add_theme_constant_override("separation", 6)
	_detail_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	detail_scroll.add_child(_detail_box)

	var actions := HBoxContainer.new()
	actions.add_theme_constant_override("separation", 10)
	page.add_child(actions)
	_short_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_CORAL)
	_short_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	actions.add_child(_short_lbl)
	_btn_equip = UiStyleBuilder.make_amber_pill_button("设为同行", Vector2(112, 40))
	_btn_equip.pressed.connect(func() -> void:
		var e := _current()
		if not e.is_empty() and str(e["id"]) != WorldState.active_companion:
			equip_requested.emit(str(e["id"]))
	)
	actions.add_child(_btn_equip)
	_btn_train = UiStyleBuilder.make_amber_action_button("星盘训练", Vector2(170, 44))
	_btn_train.pressed.connect(func() -> void:
		var e := _current()
		if not e.is_empty():
			open_training_requested.emit(str(e["id"]))
	)
	actions.add_child(_btn_train)


func open_album(focus_id: String = "") -> void:
	_reload_entries()
	if focus_id != "":
		for i in range(_entries.size()):
			if str((_entries[i] as Dictionary)["id"]) == focus_id:
				_index = i
				break
	elif _index >= _entries.size():
		_index = maxi(0, _entries.size() - 1)
	_show_combat = false
	visible = true
	WorldState.ui_modal_open = true
	_refresh_all()
	_play_entrance()


func close_album() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _reload_entries() -> void:
	_entries = album_entries(
		WorldState.companions_owned,
		WorldState.companion_training,
		WorldState.battle_order,
		WorldState.level,
		WorldState.max_shield,
		WorldState.cannon_damage
	)


func _current() -> Dictionary:
	if _entries.is_empty():
		return {}
	return _entries[clampi(_index, 0, _entries.size() - 1)] as Dictionary


func _step(delta: int) -> void:
	if _entries.size() <= 1:
		return
	_index = (_index + delta + _entries.size()) % _entries.size()
	_refresh_all()


func _refresh_all() -> void:
	_refresh_roll()
	_refresh_figure()
	_refresh_detail()
	_refresh_actions()


func _refresh_roll() -> void:
	for ch in _roll_box.get_children():
		ch.queue_free()
	var cur_id := str(_current().get("id", ""))
	for i in range(_entries.size()):
		var e := _entries[i] as Dictionary
		var cid := str(e["id"])
		var btn := Button.new()
		btn.custom_minimum_size = Vector2(138.0, 52.0)
		btn.focus_mode = Control.FOCUS_NONE
		var selected := cid == cur_id
		UiStyleBuilder.apply_button_states(btn, selected, UiStyleBuilder.COL_AMBER_BORDER, 12, 8, 6)
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 8)
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		btn.add_child(row)
		var mark := PartnerMarkRig.make_mark(cid, 34.0)
		mark.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(mark)
		var lbl := UiStyleBuilder.make_body_label(str(e["name"]), 13, UiStyleBuilder.COL_CREAM if selected else UiStyleBuilder.COL_SUBTEXT)
		lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(lbl)
		btn.pressed.connect(func() -> void:
			_index = i
			_refresh_all()
		)
		_roll_box.add_child(btn)


func _refresh_figure() -> void:
	var e := _current()
	if e.is_empty():
		return
	_figure.element_cn = str(e["element_cn"])
	_figure.comp_id = str(e["id"])
	_figure.queue_redraw()
	_figure_meta.text = "%s系 · 克制%s系　　%d / %d" % [str(e["element_cn"]), str(e["beats_cn"]), _index + 1, _entries.size()]
	_title_lbl.text = str(e["name"])
	for ch in _rank_pips.get_children():
		ch.queue_free()
	var rank_cap := int(e["rank_cap"])
	var rank := int(e["rank"])
	for i in range(rank_cap):
		var pip := PanelContainer.new()
		pip.custom_minimum_size = Vector2(16.0, 8.0)
		var sb := UiStyleBuilder.make_panel_style(
			UiStyleBuilder.COL_AMBER_BRIGHT if i < rank else UiStyleBuilder.COL_AMBER_SUNKEN,
			UiStyleBuilder.COL_AMBER_BORDER if i < rank else Color(1.0, 0.8, 0.52, 0.22), 4, 1, 0, 0)
		UiStyleBuilder.strip_inner_shadow(sb)
		pip.add_theme_stylebox_override("panel", sb)
		_rank_pips.add_child(pip)


func _refresh_detail() -> void:
	UiStyleBuilder.apply_button_states(_tab_follow, not _show_combat, UiStyleBuilder.COL_AMBER_BORDER, 12, 10, 6)
	UiStyleBuilder.apply_button_states(_tab_moves, _show_combat, UiStyleBuilder.COL_AMBER_BORDER, 12, 10, 6)
	for ch in _detail_box.get_children():
		ch.queue_free()
	var e := _current()
	if e.is_empty():
		return
	if _show_combat:
		var stats := UiStyleBuilder.make_body_label(
			"体力 %d　战力 %d　速度 %d" % [int(e["max"]), int(e["power"]), int(e["speed"])], 14, UiStyleBuilder.COL_CREAM)
		_detail_box.add_child(stats)
		for row_v in skill_rows(str(e["element_key"]), str(e["id"])):
			var row: Dictionary = row_v as Dictionary
			var p := UiStyleBuilder.make_body_label("%s　%s" % [str(row["name"]), str(row["note"])], 13, UiStyleBuilder.COL_SUBTEXT)
			p.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			_detail_box.add_child(p)
	else:
		_detail_box.add_child(UiStyleBuilder.make_title_label(str(e["ability_label"]), 14, UiStyleBuilder.COL_TEAL))
		var role_desc := UiStyleBuilder.make_body_label("%s · %s" % [str(e["role"]), str(e["description"])], 13)
		role_desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_detail_box.add_child(role_desc)
		if str(e["training_label"]) != "":
			_detail_box.add_child(UiStyleBuilder.make_body_label(str(e["training_label"]), 12, UiStyleBuilder.COL_MUTED))
		if str(e["next_unlock"]) != "":
			_detail_box.add_child(UiStyleBuilder.make_body_label("升阶 · %s" % str(e["next_unlock"]), 12, UiStyleBuilder.COL_AMBER_BRIGHT))


func _refresh_actions() -> void:
	var e := _current()
	if e.is_empty():
		return
	var active := str(e["id"]) == WorldState.active_companion
	var short := shortfall(WorldState.shards, int(e["next_cost"]))
	_short_lbl.text = "还差 %d 碎片" % short if short > 0 else ""
	_btn_equip.text = "同行中" if active else "设为同行"
	_btn_equip.disabled = active
	var rank := int(e["rank"])
	var rank_cap := int(e["rank_cap"])
	_btn_train.text = "%s · %d 碎片" % ["复训" if rank >= rank_cap else "星盘训练", int(e["next_cost"])]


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


## Element panorama backdrop (PartnerAlbum.tsx Panorama SVG) with swipe paging.
class _AlbumFigureControl:
	extends Control

	signal step_requested(delta: int)

	var element_cn := "风"
	var comp_id := "foundation"
	var _drag_start := Vector2.ZERO
	var _dragging := false

	func element_color() -> Color:
		match element_cn:
			"岩":
				return Color.html("#e6b86a")
			"潮":
				return Color.html("#63b8ff")
			_:
				return Color.html("#78e3c4")

	func _gui_input(event: InputEvent) -> void:
		if event is InputEventMouseButton:
			var mb := event as InputEventMouseButton
			if mb.button_index == MOUSE_BUTTON_LEFT:
				if mb.pressed:
					_dragging = true
					_drag_start = mb.position
				elif _dragging:
					_dragging = false
					var dx := mb.position.x - _drag_start.x
					var dy := mb.position.y - _drag_start.y
					if absf(dx) > maxf(25.0, absf(dy)):
						step_requested.emit(1 if dx < 0.0 else -1)
		elif event is InputEventScreenTouch:
			var st := event as InputEventScreenTouch
			if st.pressed:
				_dragging = true
				_drag_start = st.position
			elif _dragging:
				_dragging = false
				var dx2 := st.position.x - _drag_start.x
				var dy2 := st.position.y - _drag_start.y
				if absf(dx2) > maxf(25.0, absf(dy2)):
					step_requested.emit(1 if dx2 < 0.0 else -1)

	func _draw() -> void:
		if size.x <= 8.0 or size.y <= 8.0:
			return
		var col := element_color()
		var cx := size.x * 0.5
		# Double warm ring (TSX panorama circles)
		draw_arc(Vector2(cx, size.y * 0.46), size.y * 0.42, 0.0, TAU, 64, Color(1.0, 0.96, 0.82, 0.34), 1.2, true)
		draw_arc(Vector2(cx, size.y * 0.46), size.y * 0.395, 0.0, TAU, 64, Color(1.0, 0.98, 0.85, 0.24), 2.2, true)
		# Element ridge silhouettes (low alpha so the portrait stays brightest)
		var ridge := Color(col.r, col.g, col.b, 0.16)
		var base_y := size.y * 0.72
		if element_cn == "岩":
			draw_polygon(PackedVector2Array([
				Vector2(0, base_y + 30), Vector2(size.x * 0.16, base_y - 34), Vector2(size.x * 0.3, base_y + 4),
				Vector2(size.x * 0.5, base_y - 48), Vector2(size.x * 0.72, base_y + 6), Vector2(size.x * 0.88, base_y - 26),
				Vector2(size.x, base_y + 24), Vector2(size.x, size.y), Vector2(0, size.y),
			]), PackedColorArray([ridge, ridge, ridge, ridge, ridge, ridge, ridge, ridge, ridge]))
		elif element_cn == "潮":
			for i in range(3):
				var y := base_y + 10.0 + float(i) * 14.0
				draw_line(Vector2(size.x * 0.08, y), Vector2(size.x * 0.92, y), Color(col.r, col.g, col.b, 0.22 - float(i) * 0.05), 2.4, true)
		else:
			draw_polygon(PackedVector2Array([
				Vector2(0, base_y + 18), Vector2(size.x * 0.12, base_y - 22), Vector2(size.x * 0.26, base_y + 8),
				Vector2(size.x * 0.42, base_y - 14), Vector2(size.x * 0.58, base_y + 10), Vector2(size.x * 0.76, base_y - 26),
				Vector2(size.x, base_y + 16), Vector2(size.x, size.y), Vector2(0, size.y),
			]), PackedColorArray([ridge, ridge, ridge, ridge, ridge, ridge, ridge, ridge, ridge]))
			draw_line(Vector2(size.x * 0.1, base_y - 40), Vector2(size.x * 0.34, base_y - 46), Color(1.0, 0.95, 0.74, 0.24), 2.0, true)
			draw_line(Vector2(size.x * 0.66, base_y - 52), Vector2(size.x * 0.9, base_y - 44), Color(1.0, 0.95, 0.74, 0.24), 2.0, true)
		# Basin water line
		draw_line(Vector2(0, size.y * 0.86), Vector2(size.x, size.y * 0.86), Color(1.0, 0.93, 0.7, 0.18), 2.0, true)