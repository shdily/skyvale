class_name RankingBoard
extends Control
## 晴岚物语 · 天梯排行榜面板。
##
## 结构：
## - 左列：天梯榜单（RankingSystem.ladder_pool 按赛季确定性生成，Top 20）。
## - 右列上：我的位置卡（MMR / 段位 / 估算排名 / 战绩）。
## - 右列中：段位墙（7 段位名称/颜色/分数区间，我的段位高亮 + 进度）。
## - 右列下：赛季奖励（RankingSystem.season_reward 当前段位奖励）。
##
## 本文件为纯视图叶子：只引用 UiStyleBuilder / RankingSystem 与 WorldState autoload；
## 榜单种子 = 赛季号派生（同赛季恒定，跨会话一致）；事件驱动，零每帧分配。

signal closed()

const LADDER_SIZE := 20

var _ladder_box: VBoxContainer
var _me_box: VBoxContainer
var _tier_wall_box: VBoxContainer
var _reward_box: VBoxContainer
var _season_lbl: Label


func _ready() -> void:
	name = "RankingBoard"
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
		close_board()
		get_viewport().set_input_as_handled()


func open_board() -> void:
	_rebuild_all()
	visible = true
	WorldState.ui_modal_open = true


func close_board() -> void:
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _build_ui() -> void:
	add_child(UiStyleBuilder.make_amber_backdrop())
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(center)

	var panel := PanelContainer.new()
	panel.custom_minimum_size = Vector2(820.0, 520.0)
	panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	panel.add_child(root_v)

	# --- 头部 ---
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_v.add_theme_constant_override("separation", 2)
	head.add_child(head_v)
	head_v.add_child(UiStyleBuilder.make_body_label("ELO 天梯 · 赛季结算 · 段位奖励", 11, UiStyleBuilder.COL_MUTED))
	head_v.add_child(UiStyleBuilder.make_title_label("天梯排行", 20))
	_season_lbl = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_season_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	head.add_child(_season_lbl)
	var close_btn := UiStyleBuilder.make_close_button("离开 (Esc)", Vector2(96, 36))
	close_btn.pressed.connect(close_board)
	head.add_child(close_btn)

	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	# --- 主体：左榜单 + 右信息列 ---
	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 12)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_v.add_child(body)

	var left_scroll := ScrollContainer.new()
	left_scroll.custom_minimum_size = Vector2(330.0, 0)
	body.add_child(left_scroll)
	var left_card := PanelContainer.new()
	left_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 12, 10))
	left_scroll.add_child(left_card)
	_ladder_box = VBoxContainer.new()
	_ladder_box.add_theme_constant_override("separation", 4)
	left_card.add_child(_ladder_box)

	var right_scroll := ScrollContainer.new()
	right_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_child(right_scroll)
	var right_v := VBoxContainer.new()
	right_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_v.add_theme_constant_override("separation", 8)
	right_scroll.add_child(right_v)

	_me_box = VBoxContainer.new()
	_me_box.add_theme_constant_override("separation", 5)
	right_v.add_child(_me_box)

	right_v.add_child(UiStyleBuilder.make_amber_divider(2))

	var wall_title := UiStyleBuilder.make_body_label("段位墙", 14, UiStyleBuilder.COL_AMBER_BRIGHT)
	right_v.add_child(wall_title)
	_tier_wall_box = VBoxContainer.new()
	_tier_wall_box.add_theme_constant_override("separation", 4)
	right_v.add_child(_tier_wall_box)

	right_v.add_child(UiStyleBuilder.make_amber_divider(2))
	_reward_box = VBoxContainer.new()
	_reward_box.add_theme_constant_override("separation", 4)
	right_v.add_child(_reward_box)


func _rebuild_all() -> void:
	var s: Dictionary = RankingSystem.season_of()
	_season_lbl.text = "第 %d 赛季 · 剩余 %d 天" % [int(s.get("season", 1)), int(s.get("days_left", 0))]
	_rebuild_ladder()
	_rebuild_me()
	_rebuild_tier_wall()
	_rebuild_reward()


func _profile() -> Dictionary:
	## 当前天梯档案；pvp_profile 为空时安全降级为默认档案（只读展示，不写回）。
	var p: Dictionary = WorldState.pvp_profile
	if p.is_empty():
		p = RankingSystem.default_profile()
	return p


func _ladder_seed() -> int:
	## 榜单种子由赛季号派生：同赛季内榜单恒定，跨会话一致（非 randf）。
	var s: Dictionary = RankingSystem.season_of()
	return (int(s.get("season", 1)) * 7919 + 424242) & 0x7FFFFFFF


func _rebuild_ladder() -> void:
	for child in _ladder_box.get_children():
		child.queue_free()
	var p := _profile()
	var my_mmr := int(p.get("mmr", RankingSystem.START_MMR))
	var my_rank := _estimate_my_rank(my_mmr)
	_ladder_box.add_child(UiStyleBuilder.make_body_label("天梯 Top %d（本赛季镜像榜）" % LADDER_SIZE, 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	var pool: Array = RankingSystem.ladder_pool(LADDER_SIZE, _ladder_seed())
	for entry in pool:
		if not entry is Dictionary:
			continue
		var ed := entry as Dictionary
		var tier: Dictionary = RankingSystem.tier_of(int(ed.get("mmr", 0)))
		var tier_col := Color(str(tier.get("color", "#cd7f32")))
		var row := PanelContainer.new()
		row.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(9, 9, 6))
		_ladder_box.add_child(row)
		var row_h := HBoxContainer.new()
		row_h.add_theme_constant_override("separation", 8)
		row.add_child(row_h)
		var rank_lbl := UiStyleBuilder.make_body_label("#%d" % int(ed.get("rank", 0)), 13, UiStyleBuilder.COL_AMBER if int(ed.get("rank", 0)) <= 3 else UiStyleBuilder.COL_MUTED)
		rank_lbl.custom_minimum_size = Vector2(34.0, 0)
		row_h.add_child(rank_lbl)
		var name_lbl := UiStyleBuilder.make_body_label(str(ed.get("name", "?")), 13, UiStyleBuilder.COL_CREAM)
		name_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row_h.add_child(name_lbl)
		row_h.add_child(UiStyleBuilder.make_badge(str(tier.get("name", "")), UiStyleBuilder.COL_AMBER_INLAY, tier_col, 10))
		row_h.add_child(UiStyleBuilder.make_body_label("%d" % int(ed.get("mmr", 0)), 12, tier_col))
	# 榜单尾部附我的估算名次，方便对照。
	var my_tier: Dictionary = RankingSystem.tier_of(my_mmr)
	var my_tier_col := Color(str(my_tier.get("color", "#cd7f32")))
	var my_row := PanelContainer.new()
	my_row.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(9, 9, 6, UiStyleBuilder.COL_AMBER_BORDER_STRONG))
	_ladder_box.add_child(my_row)
	var my_h := HBoxContainer.new()
	my_h.add_theme_constant_override("separation", 8)
	my_row.add_child(my_h)
	var my_rank_lbl := UiStyleBuilder.make_body_label("#%d" % my_rank, 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	my_rank_lbl.custom_minimum_size = Vector2(34.0, 0)
	my_h.add_child(my_rank_lbl)
	var my_name_lbl := UiStyleBuilder.make_body_label("%s（我）" % str(p.get("name", "我")), 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	my_name_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	my_h.add_child(my_name_lbl)
	my_h.add_child(UiStyleBuilder.make_badge(str(my_tier.get("name", "")), UiStyleBuilder.COL_AMBER_INLAY, my_tier_col, 10))
	my_h.add_child(UiStyleBuilder.make_body_label("%d" % my_mmr, 12, my_tier_col))


func _estimate_my_rank(mmr: int) -> int:
	## 在榜单口径下估算我的名次：榜首 2100、每档 -60，高于榜首即 #1。
	var above := 0
	for i in LADDER_SIZE:
		if 2100 - i * 60 > mmr:
			above += 1
	return above + 1


func _rebuild_me() -> void:
	for child in _me_box.get_children():
		child.queue_free()
	var p := _profile()
	var mmr := int(p.get("mmr", RankingSystem.START_MMR))
	var tier: Dictionary = RankingSystem.tier_of(mmr)
	var tier_col := Color(str(tier.get("color", "#cd7f32")))

	var head_row := HBoxContainer.new()
	head_row.add_theme_constant_override("separation", 8)
	_me_box.add_child(head_row)
	head_row.add_child(UiStyleBuilder.make_title_label("我的位置", 15, UiStyleBuilder.COL_CREAM))
	head_row.add_child(UiStyleBuilder.make_badge(str(tier.get("name", "")), UiStyleBuilder.COL_AMBER_INLAY, tier_col, 11))
	var rank_lbl := UiStyleBuilder.make_body_label("估算 #%d" % _estimate_my_rank(mmr), 14, UiStyleBuilder.COL_AMBER_BRIGHT)
	rank_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	rank_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_row.add_child(rank_lbl)

	_me_box.add_child(UiStyleBuilder.make_body_label("MMR %d · 峰值 %d" % [mmr, int(p.get("peak_mmr", mmr))], 13, tier_col))
	var bar := UiStyleBuilder.make_progress_bar(tier_col, UiStyleBuilder.COL_AMBER_SUNKEN, 10.0)
	bar.max_value = 1.0
	bar.value = RankingSystem.tier_progress(mmr)
	bar.custom_minimum_size = Vector2(0.0, 10.0)
	_me_box.add_child(bar)

	var wins := int(p.get("wins", 0))
	var losses := int(p.get("losses", 0))
	var total := wins + losses
	var wr := 0.0 if total <= 0 else float(wins) * 100.0 / float(total)
	_me_box.add_child(UiStyleBuilder.make_body_label(
		"%d 胜 %d 负 · 胜率 %.0f%% · 连胜 ×%d" % [wins, losses, wr, int(p.get("win_streak", 0))],
		12, UiStyleBuilder.COL_SUBTEXT))
	if RankingSystem.is_provisional(int(p.get("games", 0))):
		_me_box.add_child(UiStyleBuilder.make_body_label(
			"定级赛 %d / %d" % [int(p.get("games", 0)), RankingSystem.PLACEMENT_GAMES], 11, UiStyleBuilder.COL_TEAL))


func _rebuild_tier_wall() -> void:
	for child in _tier_wall_box.get_children():
		child.queue_free()
	var p := _profile()
	var my_tier: Dictionary = RankingSystem.tier_of(int(p.get("mmr", RankingSystem.START_MMR)))
	var my_tier_id := str(my_tier.get("id", "bronze"))
	var tiers: Array = RankingSystem.TIERS
	for t in tiers:
		var td := t as Dictionary
		var tier_col := Color(str(td.get("color", "#cd7f32")))
		var is_me := str(td.get("id", "")) == my_tier_id
		var row := PanelContainer.new()
		row.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(
			9, 9, 6, UiStyleBuilder.COL_AMBER_BORDER_STRONG if is_me else UiStyleBuilder.COL_AMBER_DIVIDER))
		_tier_wall_box.add_child(row)
		var row_v := VBoxContainer.new()
		row_v.add_theme_constant_override("separation", 3)
		row.add_child(row_v)
		var row_h := HBoxContainer.new()
		row_h.add_theme_constant_override("separation", 8)
		row_v.add_child(row_h)
		row_h.add_child(UiStyleBuilder.make_badge(str(td.get("name", "")), UiStyleBuilder.COL_AMBER_INLAY, tier_col, 11))
		var range_lbl := UiStyleBuilder.make_body_label(
			"%d – %d" % [int(td.get("min", 0)), int(td.get("max", 0))], 11, UiStyleBuilder.COL_MUTED)
		range_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row_h.add_child(range_lbl)
		if is_me:
			row_h.add_child(UiStyleBuilder.make_body_label("当前段位", 11, UiStyleBuilder.COL_AMBER_BRIGHT))
			var prog := UiStyleBuilder.make_progress_bar(tier_col, UiStyleBuilder.COL_AMBER_SUNKEN, 7.0)
			prog.max_value = 1.0
			prog.value = RankingSystem.tier_progress(int(p.get("mmr", RankingSystem.START_MMR)))
			prog.custom_minimum_size = Vector2(0.0, 7.0)
			row_v.add_child(prog)


func _rebuild_reward() -> void:
	for child in _reward_box.get_children():
		child.queue_free()
	var p := _profile()
	var tier: Dictionary = RankingSystem.tier_of(int(p.get("mmr", RankingSystem.START_MMR)))
	var reward: Dictionary = RankingSystem.season_reward(str(tier.get("id", "bronze")))
	_reward_box.add_child(UiStyleBuilder.make_body_label("赛季奖励（按当前段位预发）", 14, UiStyleBuilder.COL_AMBER_BRIGHT))
	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(10, 10, 8))
	_reward_box.add_child(card)
	var card_v := VBoxContainer.new()
	card_v.add_theme_constant_override("separation", 3)
	card.add_child(card_v)
	card_v.add_child(UiStyleBuilder.make_body_label("星屑 ×%d" % int(reward.get("cores", 0)), 14, UiStyleBuilder.COL_CREAM))
	card_v.add_child(UiStyleBuilder.make_body_label("「%s」" % str(reward.get("title", "")), 12, UiStyleBuilder.COL_TEAL))
	_reward_box.add_child(UiStyleBuilder.make_body_label(
		"赛季结束按段位结算奖励，高段位 MMR 回落更多。", 10, UiStyleBuilder.COL_MUTED))