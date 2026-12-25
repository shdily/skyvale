class_name GymOverlay
extends Control
## 晴岚物语 · 道馆挑战 Overlay — 青岚式道馆界面。
##
## 结构：
## - 左列：八大道馆列表（按 badgeOrder 解锁顺序），显示徽章/名称/元素/分区/首通状态。
## - 右列：选中道馆详情 —— 馆主（名字/称号/背景/对话）、规则、队伍预览、
##   奖励（碎片/徽章/称号）、徽章效果、等级上限与组队限制。
## - 底部：「发起挑战」按钮 —— 校验队伍规模/禁用元素/等级上限，通过后
##   发射 challenge_requested(gym_id) 信号，由 Main 接线进入战斗。
## - 顶部：徽章收集进度（X / 8）+ 称号墙。
##
## 本文件为纯视图叶子：只引用 UiStyleBuilder / GymSystem / WorldState / GameData
## autoload，不 preload 其它 UI 脚本；数据缺失时全部安全降级。

signal closed()
signal challenge_requested(gym_id: String)

const UI_CONFIG_PATH := "res://data/gyms.json"

var _gym_list_box: VBoxContainer
var _detail_box: VBoxContainer
var _badge_progress_lbl: Label
var _title_lbl: Label
var _subtitle_lbl: Label
var _challenge_btn: Button
var _selected_gym_id := ""
var _gym_buttons: Dictionary = {}

func _ready() -> void:
	name = "GymOverlay"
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
		close_gym()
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
	panel.custom_minimum_size = Vector2(760.0, 500.0)
	panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	panel.add_child(root_v)

	# --- 头部：标题 + 徽章进度 + 关闭 ---
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_v.add_theme_constant_override("separation", 2)
	head.add_child(head_v)
	_subtitle_lbl = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_MUTED)
	head_v.add_child(_subtitle_lbl)
	_title_lbl = UiStyleBuilder.make_title_label("道馆挑战", 20)
	head_v.add_child(_title_lbl)
	_badge_progress_lbl = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_badge_progress_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	head.add_child(_badge_progress_lbl)
	var close_btn := UiStyleBuilder.make_close_button("离开 (Esc)", Vector2(96, 36))
	close_btn.pressed.connect(close_gym)
	head.add_child(close_btn)

	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	# --- 主体：左列表 + 右详情 ---
	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 12)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_v.add_child(body)

	var list_scroll := ScrollContainer.new()
	list_scroll.custom_minimum_size = Vector2(240.0, 0)
	list_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(list_scroll)
	_gym_list_box = VBoxContainer.new()
	_gym_list_box.add_theme_constant_override("separation", 6)
	_gym_list_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	list_scroll.add_child(_gym_list_box)

	var detail_scroll := ScrollContainer.new()
	detail_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	detail_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(detail_scroll)
	_detail_box = VBoxContainer.new()
	_detail_box.add_theme_constant_override("separation", 8)
	_detail_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	detail_scroll.add_child(_detail_box)

	# --- 底部：发起挑战 ---
	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 10)
	root_v.add_child(foot)
	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	foot.add_child(spacer)
	_challenge_btn = UiStyleBuilder.make_amber_action_button("发起挑战", Vector2(160, 44))
	_challenge_btn.pressed.connect(_on_challenge_pressed)
	foot.add_child(_challenge_btn)

func open_gym(preselect_gym_id: String = "") -> void:
	_rebuild_list()
	var gyms: Array = GymSystem.gyms()
	var target := preselect_gym_id
	if target == "" and not gyms.is_empty():
		# 默认选中第一座未击败的道馆。
		for g in gyms:
			var gd := g as Dictionary
			if not _is_defeated(str(gd.get("id", ""))):
				target = str(gd.get("id", ""))
				break
		if target == "":
			target = str((gyms[0] as Dictionary).get("id", ""))
	_select_gym(target)
	visible = true

func close_gym() -> void:
	visible = false
	closed.emit()

func _is_defeated(gym_id: String) -> bool:
	var prog: Variant = WorldState.gym_progress.get(gym_id, {})
	return prog is Dictionary and bool(prog.get("defeated", false))

func _rebuild_list() -> void:
	for child in _gym_list_box.get_children():
		child.queue_free()
	_gym_buttons.clear()
	var order: Array = GymSystem.badge_order()
	var gyms: Array = GymSystem.gyms()
	# 按 badgeOrder 排序。
	var sorted: Array = []
	for badge in order:
		for g in gyms:
			var gd := g as Dictionary
			if str(gd.get("badge", "")) == str(badge):
				sorted.append(gd)
				break
	for g in sorted:
		var gd := g as Dictionary
		var btn := _make_gym_button(gd)
		_gym_list_box.add_child(btn)
		_gym_buttons[str(gd.get("id", ""))] = btn

func _make_gym_button(gd: Dictionary) -> Button:
	var gym_id := str(gd.get("id", ""))
	var badge := str(gd.get("badge", ""))
	var defeated := _is_defeated(gym_id)
	var btn := Button.new()
	btn.custom_minimum_size = Vector2(220.0, 52.0)
	btn.toggle_mode = true
	btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_amber_inlay_style(10, 10, 8))
	var accent: Color = UiStyleBuilder.get_element_color(str(gd.get("element", "风")))
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 1)
	btn.add_child(vb)
	var name_lbl := UiStyleBuilder.make_body_label(str(gd.get("name", "")), 14, UiStyleBuilder.COL_CREAM)
	vb.add_child(name_lbl)
	var sub := "%s · %s" % [str(gd.get("badgeName", "")), _sector_name(str(gd.get("sectorId", "")))]
	var sub_lbl := UiStyleBuilder.make_body_label(sub, 10, accent if not defeated else UiStyleBuilder.COL_MUTED)
	vb.add_child(sub_lbl)
	if defeated:
		var done_lbl := UiStyleBuilder.make_body_label("✓ 已击败", 10, UiStyleBuilder.COL_EMERALD)
		vb.add_child(done_lbl)
	btn.pressed.connect(func() -> void: _select_gym(gym_id))
	return btn

func _sector_name(sector_id: String) -> String:
	var gd: Variant = _game_data()
	if gd != null:
		var s: Dictionary = gd.call("get_world_sector", sector_id)
		if not s.is_empty():
			return str(s.get("name", sector_id))
	return sector_id

func _game_data() -> Variant:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("GameData") if tree else null

func _select_gym(gym_id: String) -> void:
	_selected_gym_id = gym_id
	# 更新列表选中态。
	for gid in _gym_buttons.keys():
		var btn: Button = _gym_buttons[gid]
		btn.button_pressed = str(gid) == gym_id
	_rebuild_detail(gym_id)

func _rebuild_detail(gym_id: String) -> void:
	for child in _detail_box.get_children():
		child.queue_free()
	var gd := GymSystem.gym_by_id(gym_id)
	if gd.is_empty():
		_detail_box.add_child(UiStyleBuilder.make_body_label("未知道馆", 14, UiStyleBuilder.COL_MUTED))
		_challenge_btn.disabled = true
		return
	_challenge_btn.disabled = false

	var leader: Dictionary = gd.get("leader", {})
	var challenge: Dictionary = gd.get("challenge", {})
	var reward: Dictionary = gd.get("reward", {})
	var effect: Dictionary = gd.get("badgeEffect", {})
	var elem := str(gd.get("element", "风"))
	var accent: Color = UiStyleBuilder.get_element_color(elem)

	# 馆主名 + 称号。
	var leader_name := str(leader.get("name", ""))
	var leader_title := str(leader.get("title", ""))
	var title_row := HBoxContainer.new()
	title_row.add_theme_constant_override("separation", 8)
	_detail_box.add_child(title_row)
	title_row.add_child(UiStyleBuilder.make_title_label(leader_name, 17, accent))
	title_row.add_child(UiStyleBuilder.make_body_label(leader_title, 12, UiStyleBuilder.COL_MUTED))

	# 背景故事。
	var backstory := str(leader.get("backstory", ""))
	if backstory != "":
		var bs_lbl := UiStyleBuilder.make_body_label(backstory, 12, UiStyleBuilder.COL_SUBTEXT)
		bs_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		bs_lbl.custom_minimum_size = Vector2(0, 0)
		_detail_box.add_child(bs_lbl)

	_detail_box.add_child(UiStyleBuilder.make_amber_divider(2))

	# 规则。
	var rule := GymSystem.rule_for_gym(gym_id)
	var rule_card := _make_inlay_card()
	rule_card.add_child(UiStyleBuilder.make_body_label("【%s】" % str(rule.get("label", "")), 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	var rule_desc := str(rule.get("desc", ""))
	var rd_lbl := UiStyleBuilder.make_body_label(rule_desc, 12, UiStyleBuilder.COL_CREAM)
	rd_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	rule_card.add_child(rd_lbl)
	var restrictions: Array = challenge.get("restrictions", [])
	for r in restrictions:
		var r_lbl := UiStyleBuilder.make_body_label("· " + str(r), 11, UiStyleBuilder.COL_MUTED)
		rule_card.add_child(r_lbl)
	_detail_box.add_child(rule_card)

	# 馆主队伍预览。
	var team: Array = gd.get("team", [])
	var team_card := _make_inlay_card()
	team_card.add_child(UiStyleBuilder.make_body_label("馆主队伍", 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	var team_row := HBoxContainer.new()
	team_row.add_theme_constant_override("separation", 8)
	team_card.add_child(team_row)
	for member in team:
		if not member is Dictionary:
			continue
		var sid := str(member.get("speciesId", ""))
		var rank := int(member.get("rank", 1))
		var sp_name := _species_name(sid)
		var sp_card := VBoxContainer.new()
		sp_card.add_theme_constant_override("separation", 1)
		team_row.add_child(sp_card)
		sp_card.add_child(UiStyleBuilder.make_body_label(sp_name, 12, UiStyleBuilder.get_species_color(sid)))
		sp_card.add_child(UiStyleBuilder.make_body_label(UiStyleBuilder.get_rank_stars(rank), 10, UiStyleBuilder.COL_AMBER))
	_detail_box.add_child(team_card)

	# 奖励 + 徽章效果。
	var reward_card := _make_inlay_card()
	reward_card.add_child(UiStyleBuilder.make_body_label("挑战奖励", 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	reward_card.add_child(UiStyleBuilder.make_body_label(
		"星屑 ×%d · %s · 「%s」" % [int(reward.get("cores", 0)), str(reward.get("badgeName", reward.get("badge", ""))), str(reward.get("title", ""))],
		12, UiStyleBuilder.COL_CREAM))
	var effect_desc := str(effect.get("desc", ""))
	if effect_desc != "":
		reward_card.add_child(UiStyleBuilder.make_body_label("徽章效果：" + effect_desc, 11, UiStyleBuilder.COL_TEAL))
	_detail_box.add_child(reward_card)

	# 等级上限提示。
	var level_cap := int(challenge.get("levelCap", 40))
	_detail_box.add_child(UiStyleBuilder.make_body_label(
		"等级上限 Lv.%d · 队伍最多 %d 只" % [level_cap, int(challenge.get("teamSize", 3))],
		11, UiStyleBuilder.COL_MUTED))

func _make_inlay_card() -> VBoxContainer:
	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(12, 12, 10))
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 4)
	card.add_child(vb)
	_detail_box.add_child(card)
	return vb

func _species_name(species_id: String) -> String:
	var gd: Variant = _game_data()
	if gd != null:
		var comp: Dictionary = gd.call("get_companion", species_id)
		if not comp.is_empty():
			return str(comp.get("name", species_id))
	return species_id

func _on_challenge_pressed() -> void:
	if _selected_gym_id == "":
		return
	# 组队校验：规模 + 禁用元素 + 等级上限。
	var party := _current_party()
	var err := GymSystem.validate_team(_selected_gym_id, party)
	if err != "":
		_show_toast(err)
		return
	var over := GymSystem.check_level_cap(_selected_gym_id, party)
	if not (over as Array).is_empty():
		_show_toast("队伍中有伙伴超过等级上限 Lv.%d" % int(GymSystem.gym_by_id(_selected_gym_id).get("challenge", {}).get("levelCap", 40)))
		return
	challenge_requested.emit(_selected_gym_id)
	close_gym()

func _current_party() -> Array:
	# 用 WorldState 的出战编队（battle_order 中已拥有的伙伴）。
	var owned: Dictionary = WorldState.companions_owned
	var order: Array = WorldState.battle_order
	var party: Array = []
	for cid in order:
		var id := str(cid)
		if int(owned.get(id, 0)) > 0:
			var lv := 1
			if WorldState.companion_levels.has(id):
				lv = int(WorldState.companion_levels[id])
			party.append({"speciesId": id, "level": lv})
	return party

func _show_toast(msg: String) -> void:
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null:
		return
	var toast := tree.root.get_node_or_null("UI/ToastAnchor")
	if toast == null:
		return
	# 复用现有 Toast（若 Main 暴露了 toast 方法）。
	var main := tree.root.get_node_or_null("Main")
	if main != null and main.has_method("show_toast"):
		main.call("show_toast", msg)

func _update_badge_progress() -> void:
	# NOTIFICATION_VISIBILITY_CHANGED 可能在 _ready()/_build_ui() 之前触发（节点入树时），
	# 此时 _badge_progress_lbl 尚未构建。Nil 守卫避免 QA 捕获序列里的崩溃。
	if _badge_progress_lbl == null:
		return
	var badges: Array = WorldState.gym_badges()
	var total := GymSystem.badge_order().size()
	_badge_progress_lbl.text = "徽章 %d / %d" % [badges.size(), total]

func _notification(what: int) -> void:
	if what == NOTIFICATION_VISIBILITY_CHANGED and visible:
		_update_badge_progress()
