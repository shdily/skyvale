class_name PetParkOverlay
extends Control
## 晴岚物语 · 宠物公园 Overlay — 青岚式牧场界面。
##
## 结构：
## - 左列：已拥有伙伴列表（战斗编队优先），显示亲密度等级与数值。
## - 右列：选中伙伴详情 —— 亲密度进度条（四级刻度）、体力/心情/清洁度、
##   战斗加成展示（伤害/暴击/速度）、互动按钮（喂食/玩耍/清洁，含冷却与
##   每日上限状态）、接球小游戏（确定性题目，逐投选道）。
## - 底部：最近一次互动结果。
##
## 本文件为纯视图叶子：所有写操作经 WorldState.record_park_interaction 落盘，
## 只读展示走 PetParkSystem 纯函数；数据缺失时全部安全降级。
## 事件驱动，零每帧分配；与 GymOverlay 同一套琥珀玻璃样式。

signal closed()

var _pet_list_box: VBoxContainer
var _detail_box: VBoxContainer
var _daily_lbl: Label
var _status_lbl: Label
var _selected_pet_id := ""
var _pet_buttons: Dictionary = {}
## 接球小游戏的会话内选择记录（pending 局由 WorldState.pet_park 持久化）。
var _catch_picks: Array = []


func _ready() -> void:
	name = "PetParkOverlay"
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
		close_park()
		get_viewport().set_input_as_handled()


func _build_ui() -> void:
	add_child(UiStyleBuilder.make_amber_backdrop())
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(center)

	var panel := PanelContainer.new()
	panel.custom_minimum_size = Vector2(860.0, 560.0)
	panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	panel.add_child(root_v)

	# --- 头部：标题 + 每日额度 + 关闭 ---
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_v.add_theme_constant_override("separation", 2)
	head.add_child(head_v)
	head_v.add_child(UiStyleBuilder.make_body_label("喂食 · 玩耍 · 清洁 · 接球，羁绊化作战斗的力量", 11, UiStyleBuilder.COL_MUTED))
	head_v.add_child(UiStyleBuilder.make_title_label("宠物公园", 20))
	_daily_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_AMBER_BRIGHT)
	_daily_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	head.add_child(_daily_lbl)
	var close_btn := UiStyleBuilder.make_close_button("离开 (Esc)", Vector2(96, 36))
	close_btn.pressed.connect(close_park)
	head.add_child(close_btn)

	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	# --- 主体：左列表 + 右详情 ---
	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 12)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_v.add_child(body)

	var list_scroll := ScrollContainer.new()
	list_scroll.custom_minimum_size = Vector2(220.0, 0)
	list_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(list_scroll)
	_pet_list_box = VBoxContainer.new()
	_pet_list_box.add_theme_constant_override("separation", 6)
	_pet_list_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	list_scroll.add_child(_pet_list_box)

	var detail_scroll := ScrollContainer.new()
	detail_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	detail_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(detail_scroll)
	_detail_box = VBoxContainer.new()
	_detail_box.add_theme_constant_override("separation", 8)
	_detail_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	detail_scroll.add_child(_detail_box)

	# --- 底部：最近结果 ---
	var foot := HBoxContainer.new()
	root_v.add_child(foot)
	_status_lbl = UiStyleBuilder.make_body_label("欢迎来到宠物公园", 12, UiStyleBuilder.COL_SUBTEXT)
	_status_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_status_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	foot.add_child(_status_lbl)


func open_park(preselect_pet_id: String = "") -> void:
	_catch_picks.clear()
	_rebuild_list()
	var owned := _owned_pet_ids()
	var target := preselect_pet_id
	if target == "" or not owned.has(target):
		target = str(owned[0]) if not owned.is_empty() else ""
	_select_pet(target)
	visible = true


func close_park() -> void:
	visible = false
	closed.emit()


# ============================================================================
# 左列：伙伴列表
# ============================================================================

## 已拥有伙伴 id：战斗编队优先，其余按 companions_owned 顺序补上。
func _owned_pet_ids() -> Array:
	var owned: Dictionary = WorldState.companions_owned
	var out: Array = []
	for cid in WorldState.battle_order:
		var id := str(cid)
		if int(owned.get(id, 0)) > 0 and not out.has(id):
			out.append(id)
	for cid in owned.keys():
		var id := str(cid)
		if int(owned.get(id, 0)) > 0 and not out.has(id):
			out.append(id)
	return out


func _rebuild_list() -> void:
	for child in _pet_list_box.get_children():
		child.queue_free()
	_pet_buttons.clear()
	var owned := _owned_pet_ids()
	if owned.is_empty():
		_pet_list_box.add_child(UiStyleBuilder.make_body_label("还没有伙伴", 13, UiStyleBuilder.COL_MUTED))
		return
	var park := _park_state()
	for pet_id in owned:
		var btn := _make_pet_button(str(pet_id), park)
		_pet_list_box.add_child(btn)
		_pet_buttons[str(pet_id)] = btn


func _make_pet_button(pet_id: String, park: Dictionary) -> Button:
	var btn := Button.new()
	btn.custom_minimum_size = Vector2(200.0, 50.0)
	btn.toggle_mode = true
	btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_amber_inlay_style(10, 10, 8))
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 1)
	btn.add_child(vb)
	vb.add_child(UiStyleBuilder.make_body_label(_species_name(pet_id), 14, UiStyleBuilder.get_species_color(pet_id)))
	var bond := PetParkSystem.bond_of(park, pet_id)
	var tier := PetParkSystem.bond_tier(bond)
	var sub_lbl := UiStyleBuilder.make_body_label(
		"%s · 亲密 %d/100" % [str(tier.get("label", "")), bond],
		10, UiStyleBuilder.COL_AMBER if bond > 0 else UiStyleBuilder.COL_MUTED)
	vb.add_child(sub_lbl)
	btn.pressed.connect(func() -> void: _select_pet(pet_id))
	return btn


func _select_pet(pet_id: String) -> void:
	_selected_pet_id = pet_id
	_catch_picks.clear()
	for pid in _pet_buttons.keys():
		var btn: Button = _pet_buttons[pid]
		btn.button_pressed = str(pid) == pet_id
	_rebuild_detail()


# ============================================================================
# 数据访问（只读展示；写一律经 WorldState）
# ============================================================================

func _park_state() -> Dictionary:
	var raw: Variant = WorldState.pet_park
	if raw is Dictionary:
		return PetParkSystem.read_state(raw as Dictionary)
	return PetParkSystem.empty_state()


func _species_name(species_id: String) -> String:
	var tree := Engine.get_main_loop() as SceneTree
	var gd: Variant = tree.root.get_node_or_null("GameData") if tree != null else null
	if gd != null:
		var comp: Dictionary = gd.call("get_companion", species_id)
		if not comp.is_empty():
			return str(comp.get("name", species_id))
	return species_id


func _today() -> String:
	return PetParkSystem.today_key()
# ============================================================================
# 右列：详情（亲密度 / 状态 / 战斗加成 / 互动 / 接球）
# ============================================================================

func _rebuild_detail() -> void:
	for child in _detail_box.get_children():
		child.queue_free()
	if _selected_pet_id == "":
		_detail_box.add_child(UiStyleBuilder.make_body_label("还没有伙伴 · 先去捕捉宠物吧！", 14, UiStyleBuilder.COL_MUTED))
		_update_daily_lbl()
		return
	var park := _park_state()
	var today := _today()
	var view := PetParkSystem.status_view(park, _selected_pet_id, today)
	var bond := int(view.get("bond", 0))

	# --- 名字 + 亲密等级 ---
	var name_row := HBoxContainer.new()
	name_row.add_theme_constant_override("separation", 8)
	_detail_box.add_child(name_row)
	name_row.add_child(UiStyleBuilder.make_title_label(_species_name(_selected_pet_id), 17, UiStyleBuilder.get_species_color(_selected_pet_id)))
	var tier := PetParkSystem.bond_tier(bond)
	name_row.add_child(UiStyleBuilder.make_body_label("「%s」· %s" % [str(tier.get("label", "")), str(tier.get("desc", ""))], 12, UiStyleBuilder.COL_MUTED))

	# --- 亲密度进度条 ---
	var prog := PetParkSystem.bond_tier_progress(bond)
	var bond_bar := UiStyleBuilder.make_progress_bar(UiStyleBuilder.COL_AMBER_BRIGHT, UiStyleBuilder.COL_AMBER_SUNKEN, 16.0)
	bond_bar.max_value = 100.0
	bond_bar.value = float(bond)
	_detail_box.add_child(bond_bar)
	var next_tier: Dictionary = prog.get("next", {})
	var prog_lbl := "亲密度 %d / 100" % bond
	if next_tier.is_empty():
		prog_lbl += " · 已达最高等级"
	else:
		prog_lbl += " · 距「%s」还差 %d" % [str(next_tier.get("label", "")), int(prog.get("next_at", 0)) - int(prog.get("into_next", 0))]
	_detail_box.add_child(UiStyleBuilder.make_body_label(prog_lbl, 12, UiStyleBuilder.COL_SUBTEXT))

	# --- 体力 / 心情 / 清洁 ---
	var stat_row := HBoxContainer.new()
	stat_row.add_theme_constant_override("separation", 14)
	_detail_box.add_child(stat_row)
	_stat_segment(stat_row, "体力", int(view.get("stamina", 100)), UiStyleBuilder.COL_EMERALD)
	_stat_segment(stat_row, "心情", int(view.get("mood", 60)), UiStyleBuilder.COL_VIOLET)
	_stat_segment(stat_row, "清洁", int(view.get("hygiene", 100)), UiStyleBuilder.COL_TEAL)

	_detail_box.add_child(UiStyleBuilder.make_amber_divider(2))

	# --- 战斗加成 ---
	var bonus := PetParkSystem.combat_bonus(park, _selected_pet_id, today)
	var bonus_card := _make_inlay_card()
	bonus_card.add_child(UiStyleBuilder.make_body_label("战斗加成", 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	bonus_card.add_child(UiStyleBuilder.make_body_label(
		"伤害 +%.1f%% · 暴击 +%.1f%% · 速度 +%.1f%%" % [
			float(bonus.get("damage_bonus", 0.0)) * 100.0,
			float(bonus.get("crit_chance", 0.0)) * 100.0,
			float(bonus.get("speed_bonus", 0.0)) * 100.0,
		], 13, UiStyleBuilder.COL_CREAM))
	bonus_card.add_child(UiStyleBuilder.make_body_label(str(bonus.get("note", "")), 11, UiStyleBuilder.COL_TEAL))

	# --- 互动 ---
	var daily: Dictionary = park.get("daily", {})
	var inter_card := _make_inlay_card()
	inter_card.add_child(UiStyleBuilder.make_body_label("互动 · 今日额度", 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	var food_row := HBoxContainer.new()
	food_row.add_theme_constant_override("separation", 8)
	inter_card.add_child(food_row)
	var food_stock: Dictionary = park.get("food", {})
	for food_id in PetParkSystem.FOODS.keys():
		var fdef: Dictionary = PetParkSystem.food_def(str(food_id))
		var count := int(food_stock.get(str(food_id), 0))
		var feed_btn := UiStyleBuilder.make_amber_pill_button(
			"%s ×%d" % [str(fdef.get("name", food_id)), count], Vector2(128, 36))
		feed_btn.tooltip_text = "亲密 +%d · 体力 +%d · 心情 +%d（每日 %d/%d）" % [
			int(fdef.get("bond", 0)), int(fdef.get("stamina", 0)), int(fdef.get("mood", 0)),
			int(daily.get("feeds", 0)), PetParkSystem.FEED_DAILY_LIMIT]
		var feed_blocked := count <= 0 \
			or int(daily.get("feeds", 0)) >= PetParkSystem.FEED_DAILY_LIMIT \
			or str(view.get("last_feed_day", "")) == today
		feed_btn.disabled = feed_blocked
		feed_btn.pressed.connect(_on_feed_pressed.bind(str(food_id)))
		food_row.add_child(feed_btn)
		# 补给按钮：花回响碎片补一份食物（WorldState 扣 shards）。
		var cost := int(fdef.get("cost", 0))
		var buy_btn := UiStyleBuilder.make_amber_pill_button(
			"＋%d" % cost, Vector2(56, 36))
		buy_btn.tooltip_text = "购买一份%s（%d 回响碎片 · 背包 %d/%d）" % [
			str(fdef.get("name", food_id)), cost, count, PetParkSystem.FOOD_INV_CAP]
		buy_btn.disabled = count >= PetParkSystem.FOOD_INV_CAP or WorldState.shards < cost
		buy_btn.pressed.connect(_on_buy_pressed.bind(str(food_id)))
		food_row.add_child(buy_btn)
	var act_row := HBoxContainer.new()
	act_row.add_theme_constant_override("separation", 8)
	inter_card.add_child(act_row)
	var play_btn := UiStyleBuilder.make_amber_pill_button(
		"玩耍 (%d/%d)" % [int(daily.get("plays", 0)), PetParkSystem.PLAY_DAILY_LIMIT], Vector2(128, 36))
	play_btn.tooltip_text = "心情 +8 · 亲密 +5 · 体力 -%d" % PetParkSystem.PLAY_STAMINA_COST
	play_btn.disabled = int(daily.get("plays", 0)) >= PetParkSystem.PLAY_DAILY_LIMIT \
		or str(view.get("last_play_day", "")) == today \
		or int(view.get("stamina", 100)) < PetParkSystem.PLAY_STAMINA_COST
	play_btn.pressed.connect(_on_play_pressed)
	act_row.add_child(play_btn)
	var clean_btn := UiStyleBuilder.make_amber_pill_button(
		"清洁 (%d/%d)" % [int(daily.get("cleans", 0)), PetParkSystem.CLEAN_DAILY_LIMIT], Vector2(128, 36))
	clean_btn.tooltip_text = "清洁度回满 · 心情 +4 · 亲密 +2"
	clean_btn.disabled = int(daily.get("cleans", 0)) >= PetParkSystem.CLEAN_DAILY_LIMIT \
		or str(view.get("last_clean_day", "")) == today
	clean_btn.pressed.connect(_on_clean_pressed)
	act_row.add_child(clean_btn)
	var cooldown_lbl := UiStyleBuilder.make_body_label(_cooldown_hint(view, today, daily), 11, UiStyleBuilder.COL_MUTED)
	inter_card.add_child(cooldown_lbl)

	# --- 接球小游戏 ---
	_build_catch_card(park)
	_update_daily_lbl()


func _stat_segment(parent: Container, label_text: String, value: int, fill: Color) -> void:
	var seg := VBoxContainer.new()
	seg.add_theme_constant_override("separation", 2)
	seg.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	parent.add_child(seg)
	seg.add_child(UiStyleBuilder.make_body_label("%s %d/100" % [label_text, value], 11, UiStyleBuilder.COL_SUBTEXT))
	var bar := UiStyleBuilder.make_progress_bar(fill, UiStyleBuilder.COL_AMBER_SUNKEN, 10.0)
	bar.max_value = 100.0
	bar.value = float(value)
	seg.add_child(bar)


func _cooldown_hint(view: Dictionary, today: String, daily: Dictionary) -> String:
	var hints: Array[String] = []
	if str(view.get("last_feed_day", "")) == today:
		hints.append("喂食：今天已喂过")
	if str(view.get("last_play_day", "")) == today:
		hints.append("玩耍：今天已陪玩")
	if str(view.get("last_clean_day", "")) == today:
		hints.append("清洁：今天已洗护")
	if hints.is_empty():
		return "每只宠物每种互动每日一次，跨天恢复"
	return " · ".join(hints) + "，明天再来"


func _make_inlay_card() -> VBoxContainer:
	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(12, 12, 10))
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 4)
	card.add_child(vb)
	_detail_box.add_child(card)
	return vb


# ============================================================================
# 接球小游戏卡片（确定性题目，逐投选道；事件驱动）
# ============================================================================

func _build_catch_card(park: Dictionary) -> void:
	var card := _make_inlay_card()
	var pending: Dictionary = park.get("pending_catch", {})
	var best := int(park.get("best_catch", 0))
	if pending.is_empty():
		card.add_child(UiStyleBuilder.make_body_label(
			"接球小游戏 · 最佳纪录 %d/%d" % [best, PetParkSystem.CATCH_THROWS], 13, UiStyleBuilder.COL_AMBER_BRIGHT))
		var daily: Dictionary = park.get("daily", {})
		var start_btn := UiStyleBuilder.make_amber_pill_button(
			"开始挑战 (今日 %d/%d)" % [int(daily.get("games", 0)), PetParkSystem.CATCH_DAILY_LIMIT], Vector2(180, 38))
		start_btn.disabled = int(daily.get("games", 0)) >= PetParkSystem.CATCH_DAILY_LIMIT
		start_btn.pressed.connect(_on_catch_start_pressed)
		card.add_child(start_btn)
		card.add_child(UiStyleBuilder.make_body_label("看准飞出的玩具选对方向，全对额外奖励碎片与亲密", 11, UiStyleBuilder.COL_MUTED))
		return
	var pending_pet := str(pending.get("pet_id", ""))
	if pending_pet != _selected_pet_id:
		card.add_child(UiStyleBuilder.make_body_label(
			"「%s」有一局未完成的接球挑战" % _species_name(pending_pet), 13, UiStyleBuilder.COL_AMBER_BRIGHT))
		var give_up_btn := UiStyleBuilder.make_amber_pill_button("放弃该局", Vector2(120, 36))
		give_up_btn.pressed.connect(_on_catch_cancel_pressed)
		card.add_child(give_up_btn)
		return
	# 当前选中伙伴就是接球主角：逐投选道。
	card.add_child(UiStyleBuilder.make_body_label(
		"接球挑战 · 第 %d/%d 投 · 选方向" % [_catch_picks.size() + 1, PetParkSystem.CATCH_THROWS],
		13, UiStyleBuilder.COL_AMBER_BRIGHT))
	var lane_row := HBoxContainer.new()
	lane_row.add_theme_constant_override("separation", 8)
	card.add_child(lane_row)
	var lane_names := ["左", "中", "右"]
	for i in range(PetParkSystem.CATCH_LANES):
		var lane_btn := UiStyleBuilder.make_amber_pill_button(lane_names[i], Vector2(88, 40))
		lane_btn.pressed.connect(_on_lane_pressed.bind(i))
		lane_row.add_child(lane_btn)
	var cancel_btn := UiStyleBuilder.make_amber_pill_button("放弃该局", Vector2(110, 36))
	cancel_btn.pressed.connect(_on_catch_cancel_pressed)
	card.add_child(cancel_btn)


# ============================================================================
# 互动处理器（写操作全部经 WorldState.record_park_interaction）
# ============================================================================

func _do_park_action(kind: String, payload: Dictionary = {}) -> void:
	if _selected_pet_id == "" and kind != "catch_cancel" and kind != "buy_food":
		return
	var res: Dictionary = WorldState.record_park_interaction(_selected_pet_id, kind, payload)
	_apply_action_result(res)


func _apply_action_result(res: Dictionary) -> void:
	var msg := str(res.get("message", ""))
	if msg != "":
		_status_lbl.text = msg
		WorldState.toast_requested.emit(msg)
	_rebuild_list()
	if _pet_buttons.has(_selected_pet_id):
		var btn: Button = _pet_buttons[_selected_pet_id]
		btn.button_pressed = true
	_rebuild_detail()


func _on_feed_pressed(item_id: String) -> void:
	_do_park_action("feed", {"item_id": item_id})


func _on_buy_pressed(item_id: String) -> void:
	_do_park_action("buy_food", {"item_id": item_id})


func _on_play_pressed() -> void:
	_do_park_action("play")


func _on_clean_pressed() -> void:
	_do_park_action("clean")


func _on_catch_start_pressed() -> void:
	_do_park_action("catch_start")


func _on_lane_pressed(lane: int) -> void:
	_catch_picks.append(lane)
	if _catch_picks.size() >= PetParkSystem.CATCH_THROWS:
		var picks := _catch_picks.duplicate()
		_catch_picks.clear()
		_do_park_action("catch_finish", {"picks": picks})
	else:
		_rebuild_detail()


func _on_catch_cancel_pressed() -> void:
	_catch_picks.clear()
	_do_park_action("catch_cancel")


func _update_daily_lbl() -> void:
	var daily: Dictionary = _park_state().get("daily", {})
	_daily_lbl.text = "今日 喂 %d/%d · 玩 %d/%d · 洁 %d/%d · 接球 %d/%d" % [
		int(daily.get("feeds", 0)), PetParkSystem.FEED_DAILY_LIMIT,
		int(daily.get("plays", 0)), PetParkSystem.PLAY_DAILY_LIMIT,
		int(daily.get("cleans", 0)), PetParkSystem.CLEAN_DAILY_LIMIT,
		int(daily.get("games", 0)), PetParkSystem.CATCH_DAILY_LIMIT,
	]