class_name PVPPanel
extends Control
## 晴岚物语 · 天梯 PVP 对战面板（青岚式异步 PVP）。
##
## 流程：我的档案卡 → 开始匹配（确定性 AI 镜像对手，RankingSystem.generate_rival）
##       → 对手档案展示 → 进入战斗 → 复用 PetBattleEngine 回合制内核打一场
##       → 结算写 WorldState.pvp_profile（ELO/段位/胜败/连胜）。
##
## 战斗是本面板内嵌的 2D 指令流：对手队伍 = generate_rival 的 team，
## 用 PetBattleEngine.prepare_fighter 构造；引擎为「队伍 vs 单敌」模型，
## 对手 3 宠以「倒下换人」方式接力（数据层 relay，不修改内核）。
##
## 本文件为纯视图叶子：只引用 UiStyleBuilder / RankingSystem / PetBattleEngine
## 与 autoload（WorldState / SaveManager / GameData）；随机全部确定性（无 randf）；
## 事件驱动，零每帧分配。

signal closed()

const FEED_MAX_LINES := 7
const MATCH_STEPS: Array = [
	"连接群岛天梯节点…",
	"同步对手镜像档案…",
	"天梯信号已锁定",
]

# --- 挑战模式（道馆 / 训练师）：与 PVP 共用战斗页与结算卡 ---
const MODE_PVP := "pvp"
const MODE_GYM := "gym"
const MODE_TRAINER := "trainer"

# --- 大厅页节点 ---
var _lobby_page: VBoxContainer
var _season_lbl: Label
var _profile_box: VBoxContainer
var _match_status_lbl: Label
var _rival_card: PanelContainer
var _rival_box: VBoxContainer
var _match_btn: Button
var _fight_btn: Button

# --- 战斗页节点 ---
var _battle_page: VBoxContainer
var _battle_content: VBoxContainer
var _foe_name_lbl: Label
var _foe_tier_lbl: Label
var _foe_hp_bar: ProgressBar
var _foe_hp_lbl: Label
var _turn_lbl: Label
var _team_row: HBoxContainer
var _feed_lbl: Label
var _skill_grid: GridContainer
var _battle_hint_lbl: Label

# --- 结算卡 ---
var _settle_box: VBoxContainer
var _settle_title_lbl: Label
var _settle_body_lbl: Label
var _settle_reward_lbl: Label

# --- 运行时状态 ---
var _matching: bool = false
var _match_seq: int = 0
var _rival: Dictionary = {}
var _battle_active: bool = false
var _settled: bool = false
var _state: Dictionary = {}
var _rival_team: Array = []
var _rival_active: int = 0
var _feed_lines: Array = []

# --- 挑战模式运行时状态 ---
var _mode: String = MODE_PVP
var _gym_id: String = ""
var _gym_def: Dictionary = {}
var _gym_rule: Dictionary = {}
var _leader_name: String = ""
var _trainer_state: Dictionary = {}
var _trainer_def: Dictionary = {}
var _trainer_name: String = ""

# --- 头部/底部动态文案节点引用 ---
var _panel_title_lbl: Label
var _panel_sub_lbl: Label
var _forfeit_btn: Button


func _ready() -> void:
	name = "PVPPanel"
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
		if _battle_active:
			WorldState.toast_requested.emit("对战进行中 — 结算或放弃后才能离开")
		else:
			close_panel()
		get_viewport().set_input_as_handled()


func open_panel() -> void:
	## 打开面板：回到大厅态并重建档案卡。
	_matching = false
	_settled = false
	_rival = {}
	_state = {}
	_rival_team.clear()
	_rival_active = 0
	_battle_active = false
	_feed_lines.clear()
	_reset_challenge_vars()
	_settle_box.visible = false
	_battle_content.visible = true
	_battle_page.visible = false
	_lobby_page.visible = true
	_match_btn.disabled = false
	_fight_btn.visible = false
	_rival_card.visible = false
	_match_status_lbl.text = "天梯信号就绪 — 随时开始匹配"
	_panel_title_lbl.text = "天梯对战"
	_panel_sub_lbl.text = "异步天梯 · 镜像对手 · ELO 结算"
	_rebuild_profile()
	_refresh_season()
	visible = true
	WorldState.ui_modal_open = true


func open_challenge(kind: String, target_id: String) -> bool:
	## 打开道馆 / 训练师挑战战斗（复用本面板战斗页与结算卡）。
	## kind: "gym" | "trainer"。数据缺失返回 false，由调用方 toast 原因。
	_reset_challenge_vars()
	_matching = false
	_settled = false
	_rival = {}
	_state = {}
	_rival_team.clear()
	_rival_active = 0
	_battle_active = false
	_feed_lines.clear()
	_settle_box.visible = false
	_battle_content.visible = true
	_match_btn.disabled = false
	_fight_btn.visible = false
	_rival_card.visible = false
	var ok := false
	match kind:
		MODE_GYM:
			ok = _prepare_gym(target_id)
		MODE_TRAINER:
			ok = _prepare_trainer(target_id)
	if not ok:
		_mode = MODE_PVP
		return false
	visible = true
	WorldState.ui_modal_open = true
	return true


func _reset_challenge_vars() -> void:
	## 清空挑战模式状态（PVP / 道馆 / 训练师互不残留）。
	_mode = MODE_PVP
	_gym_id = ""
	_gym_def = {}
	_gym_rule = {}
	_leader_name = ""
	_trainer_state = {}
	_trainer_def = {}
	_trainer_name = ""


func close_panel() -> void:
	## 关闭面板。对战进行中拒绝关闭（由 Main 的 is_battle_active 守卫兜底）。
	if _battle_active:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func is_battle_active() -> bool:
	## 对战是否进行中（Main 用它抑制 Esc / 其它 modal 抢占）。
	return _battle_active


# ============================================================================
# 挑战模式：道馆 / 训练师（复用战斗页 + 结算卡）
# ============================================================================

func _prepare_gym(gym_id: String) -> bool:
	## 构造道馆战：馆主队伍（GymSystem.build_leader_team）→ 引擎 foe 壳 →
	## begin_battle 同形状状态。数据层可落地的规则（速度缩放 / 禁交换）在此生效；
	## 伤害/回合钩子类规则由战斗内核消费（当前内核未接入），仅展示规则文案。
	var gym: Dictionary = GymSystem.gym_by_id(gym_id)
	if gym.is_empty():
		return false
	var leader_team: Array = GymSystem.build_leader_team(gym_id, WorldState.level)
	if leader_team.is_empty():
		return false
	_mode = MODE_GYM
	_gym_id = gym_id
	_gym_def = gym
	_gym_rule = GymSystem.rule_for_gym(gym_id)
	var leader: Dictionary = gym.get("leader", {}) as Dictionary
	_leader_name = str(leader.get("name", "馆主"))
	# 馆主队伍 → 敌壳（补齐内核读取的全部字段），应用速度缩放等数据层规则。
	var speed_scale := float(_gym_rule.get("foe_speed_scale", 1.0))
	_rival_team.clear()
	_rival_active = 0
	var slot := 0
	for fighter in leader_team:
		if not fighter is Dictionary:
			continue
		_rival_team.append(_make_gym_foe(fighter as Dictionary, speed_scale, slot))
		slot += 1
	if _rival_team.is_empty():
		return false
	_state = _make_engine_state("gym-%s" % gym_id, _build_player_team(), _fnv_seed("gym:" + gym_id))
	_state["foe"] = (_rival_team[0] as Dictionary).duplicate(true)
	_feed_lines.clear()
	var rule_label := str(_gym_rule.get("label", ""))
	_push_feed("道馆战开始 · %s「%s」" % [_leader_name, str(gym.get("name", ""))])
	var pre_battle := str((leader.get("dialogue", {}) as Dictionary).get("preBattle", ""))
	if pre_battle != "":
		_push_feed("「%s」 —— %s" % [pre_battle, _leader_name])
	if rule_label != "":
		_push_feed("规则 · %s" % str(_gym_rule.get("desc", "")))
	_panel_title_lbl.text = "道馆挑战 · %s" % str(gym.get("name", ""))
	_panel_sub_lbl.text = "徽章试炼 · %s" % rule_label
	_season_lbl.text = "徽章 %d / %d" % [WorldState.gym_badges().size(), GymSystem.badge_order().size()]
	_enter_battle_page()
	_refresh_battle_ui()
	return true


func _prepare_trainer(trainer_id: String) -> bool:
	## 构造训练师战：TrainerSystem.begin_trainer_battle 返回 roster 状态；
	## 回合推进走 TrainerSystem.play_trainer_turn（玩家出战宠由系统按 WorldState 重建）。
	var b: Dictionary = TrainerSystem.begin_trainer_battle(trainer_id, WorldState.level)
	if b.is_empty():
		return false
	var def: Dictionary = TrainerSystem.trainer_by_id(trainer_id)
	_mode = MODE_TRAINER
	_trainer_state = b
	_trainer_def = def
	_trainer_name = str(b.get("trainer_name", str(def.get("name", "训练师"))))
	_feed_lines.clear()
	var roster: Array = b.get("roster", []) as Array
	_push_feed("训练师对战开始 · %s 派出 %d 位伙伴" % [_trainer_name, roster.size()])
	var pre_battle := str((def.get("dialogue", {}) as Dictionary).get("preBattle", ""))
	if pre_battle != "":
		_push_feed("「%s」 —— %s" % [pre_battle, _trainer_name])
	_panel_title_lbl.text = "训练师挑战 · %s" % _trainer_name
	_panel_sub_lbl.text = "%s · %s" % [str(def.get("title", "")), str(def.get("regionName", ""))]
	_season_lbl.text = "训练师对战 · 胜利得碎片"
	_enter_battle_page()
	_refresh_trainer_display()
	_refresh_battle_ui()
	return true


func _make_gym_foe(fighter: Dictionary, speed_scale: float, slot: int) -> Dictionary:
	## 馆主队伍成员（prepare_fighter 形状）→ 引擎 foe 壳（与 _make_foe 同字段集）。
	var base_speed := int(fighter.get("speed", 10))
	return {
		"id": "gym-leader-%d" % slot,
		"name": "%s · %s" % [_leader_name, str(fighter.get("name", ""))],
		"archetype": "wraith",
		"element": str(fighter.get("element", "风")),
		"element_key": str(fighter.get("element_key", "wind")),
		"hp": int(fighter.get("hp", 80)),
		"max": int(fighter.get("max", 80)),
		"power": int(fighter.get("power", 20)),
		"speed": maxi(1, int(round(float(base_speed) * speed_scale))),
		"boss": false,
		"guardian": false,
		"shield_active": false,
		"sun_crest_active": false,
		"sun_crest_triggered": false,
		"phase_index": 0,
		"total_phases": 0,
		"statuses": {},
		"level": int(fighter.get("rank", 1)) + 2,
		"reward_xp": 0,
		"reward_cores": 0,
	}


func _fnv_seed(text: String) -> int:
	## 纯整数 FNV-1a 哈希：同挑战 id → 同 status_seed，跨运行可复现（无 randf）。
	var h: int = 2166136261
	for i in text.length():
		h = ((h ^ int(text.unicode_at(i))) * 16777619) & 0x7FFFFFFF
	return h


func _make_engine_state(enemy_id: String, team: Array, seed_val: int) -> Dictionary:
	## begin_battle 同形状的战斗状态（PVPPanel 已验证模式；PVP 与道馆共用）。
	return {
		"enemy_id": enemy_id,
		"team": team,
		"active": 0,
		"turn": 1,
		"result": "choose",
		"bonus": false,
		"relic_bonuses": {
			"bonus_shield": 0, "bonus_speed": 0.0, "bonus_damage": 0,
			"cooldown_reduction": 0.0, "cooldown_scale": 1.0, "speed_multiplier": 1.0,
			"relic_ids": [],
		},
		"boss_phases": [],
		"active_break_phase": {},
		"weather": {},
		"terrain": {},
		"status_seed": seed_val,
		"status_rng_count": 0,
		"battle_log": [],
		"foe": {},
	}


func _build_player_team() -> Array:
	## 我方队伍：WorldState 编队（battle_order 中已拥有伙伴）→ prepare_fighter；
	## 编队为空时兜底 foundation（与引擎 begin_battle 同一降级路径）。
	var player_level := WorldState.level
	var team: Array = []
	var owned: Dictionary = WorldState.companions_owned
	var order: Array = WorldState.battle_order
	for cid in order:
		var id := str(cid)
		if int(owned.get(id, 0)) <= 0:
			continue
		var rank := int(owned.get(id, 1))
		team.append(PetBattleEngine.prepare_fighter(
			id, rank, player_level, WorldState.max_shield, WorldState.cannon_damage, _training_summary(id)))
	if team.is_empty():
		team.append(PetBattleEngine.prepare_fighter(
			"foundation", 1, player_level, WorldState.max_shield, WorldState.cannon_damage))
	return team


func _training_summary(cid: String) -> Dictionary:
	## 某伙伴的训练总结（无记录时为空字典）。
	var rec: Variant = WorldState.companion_training.get(cid, {})
	if rec is Dictionary and (rec as Dictionary).get("summary") is Dictionary:
		return (rec as Dictionary).get("summary", {}) as Dictionary
	return {}


func _enter_battle_page() -> void:
	## 切入战斗页（PVP 与挑战模式共用）。
	_lobby_page.visible = false
	_battle_page.visible = true
	_settle_box.visible = false
	_battle_content.visible = true
	_battle_active = true
	_settled = false
	_forfeit_btn.text = "放弃对战" if _mode == MODE_TRAINER else "放弃（记负场）"


func _refresh_trainer_display() -> void:
	## 训练师战显示层：玩家出战宠每回合由 TrainerSystem 按 WorldState 重建为满血，
	## 队伍行因此恒显一位「出战」伙伴；敌情读当前 roster 成员。
	var active_id := str(WorldState.active_companion)
	var owned: Dictionary = WorldState.companions_owned
	var rank := int(owned.get(active_id, 1))
	var lv := WorldState.get_companion_level(active_id)
	var fighter: Dictionary = PetBattleEngine.prepare_fighter(
		active_id, rank, lv, WorldState.max_shield, WorldState.cannon_damage, _training_summary(active_id))
	var foe: Dictionary = TrainerSystem.active_foe(_trainer_state)
	_state = {
		"team": [fighter],
		"active": 0,
		"turn": int(_trainer_state.get("turn", 1)),
		"result": str(_trainer_state.get("result", "choose")),
		"foe": foe,
	}


func _gym_no_switch() -> bool:
	## 当前道馆规则是否禁止手动交换（仅道馆模式）。
	if _mode != MODE_GYM:
		return false
	var flags: Dictionary = _gym_rule.get("flags", {}) as Dictionary
	return bool(flags.get("no_switch", false))


func _relay_noun() -> String:
	## 接力换人提示里的对方称呼（道馆 = 馆主，其余 = 对手）。
	return "馆主" if _mode == MODE_GYM else "对手"


func _build_ui() -> void:
	add_child(UiStyleBuilder.make_amber_backdrop())
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(center)

	var panel := PanelContainer.new()
	panel.custom_minimum_size = Vector2(880.0, 540.0)
	panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	panel.add_child(root_v)

	# --- 头部：标题 + 赛季 + 关闭 ---
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_v.add_theme_constant_override("separation", 2)
	head.add_child(head_v)
	_panel_sub_lbl = UiStyleBuilder.make_body_label("异步天梯 · 镜像对手 · ELO 结算", 11, UiStyleBuilder.COL_MUTED)
	head_v.add_child(_panel_sub_lbl)
	_panel_title_lbl = UiStyleBuilder.make_title_label("天梯对战", 20)
	head_v.add_child(_panel_title_lbl)
	_season_lbl = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_season_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	head.add_child(_season_lbl)
	var close_btn := UiStyleBuilder.make_close_button("离开 (Esc)", Vector2(96, 36))
	close_btn.pressed.connect(close_panel)
	head.add_child(close_btn)

	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	_build_lobby_page(root_v)
	_build_battle_page(root_v)


func _build_lobby_page(root_v: VBoxContainer) -> void:
	## 大厅页：左 = 我的档案卡，右 = 匹配区（状态 + 对手卡 + 按钮）。
	_lobby_page = VBoxContainer.new()
	_lobby_page.add_theme_constant_override("separation", 8)
	_lobby_page.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_v.add_child(_lobby_page)

	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 12)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_lobby_page.add_child(body)

	# 左列：我的档案（内容在 open_panel 时重建）。
	var left_scroll := ScrollContainer.new()
	left_scroll.custom_minimum_size = Vector2(320.0, 0)
	body.add_child(left_scroll)
	var profile_card := PanelContainer.new()
	profile_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	profile_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 14, 12))
	left_scroll.add_child(profile_card)
	_profile_box = VBoxContainer.new()
	_profile_box.add_theme_constant_override("separation", 6)
	profile_card.add_child(_profile_box)

	# 右列：匹配区。
	var right_v := VBoxContainer.new()
	right_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_v.add_theme_constant_override("separation", 8)
	body.add_child(right_v)

	_match_status_lbl = UiStyleBuilder.make_body_label("天梯信号就绪 — 随时开始匹配", 15, UiStyleBuilder.COL_AMBER_BRIGHT)
	right_v.add_child(_match_status_lbl)
	right_v.add_child(UiStyleBuilder.make_body_label(
		"对手由你的 MMR 确定性生成镜像档案（无需真实联机）。胜利加分、败北扣分，定级赛前 5 场 K 值加倍。",
		11, UiStyleBuilder.COL_MUTED))

	# 对手档案卡（匹配完成后显示）。
	_rival_card = PanelContainer.new()
	_rival_card.visible = false
	_rival_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(14, 12, 10))
	right_v.add_child(_rival_card)
	_rival_box = VBoxContainer.new()
	_rival_box.add_theme_constant_override("separation", 5)
	_rival_card.add_child(_rival_box)

	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_v.add_child(spacer)

	var btn_row := HBoxContainer.new()
	btn_row.add_theme_constant_override("separation", 10)
	right_v.add_child(btn_row)
	_match_btn = UiStyleBuilder.make_amber_pill_button("开始匹配", Vector2(150, 44), UiStyleBuilder.COL_AMBER_BORDER_STRONG)
	_match_btn.pressed.connect(_on_match_pressed)
	btn_row.add_child(_match_btn)
	_fight_btn = UiStyleBuilder.make_amber_action_button("进入战斗", Vector2(150, 44))
	_fight_btn.visible = false
	_fight_btn.pressed.connect(_on_fight_pressed)
	btn_row.add_child(_fight_btn)


func _build_battle_page(root_v: VBoxContainer) -> void:
	## 战斗页：头部敌情 + 我方队伍行 + 战报 + 招式格 + 放弃。结算时整页切换。
	_battle_page = VBoxContainer.new()
	_battle_page.add_theme_constant_override("separation", 8)
	_battle_page.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_battle_page.visible = false
	root_v.add_child(_battle_page)

	_battle_content = VBoxContainer.new()
	_battle_content.add_theme_constant_override("separation", 8)
	_battle_content.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_battle_page.add_child(_battle_content)

	# 头部：对手名 / 段位 / 回合 / 血条。
	var foe_head := HBoxContainer.new()
	foe_head.add_theme_constant_override("separation", 10)
	_battle_content.add_child(foe_head)
	var foe_v := VBoxContainer.new()
	foe_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	foe_v.add_theme_constant_override("separation", 2)
	foe_head.add_child(foe_v)
	_foe_name_lbl = UiStyleBuilder.make_title_label("对手", 16, UiStyleBuilder.COL_CORAL)
	foe_v.add_child(_foe_name_lbl)
	_foe_tier_lbl = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_MUTED)
	foe_v.add_child(_foe_tier_lbl)
	_turn_lbl = UiStyleBuilder.make_body_label("回合 1", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	foe_head.add_child(_turn_lbl)
	var hp_col := VBoxContainer.new()
	hp_col.custom_minimum_size = Vector2(220.0, 0)
	hp_col.add_theme_constant_override("separation", 2)
	foe_head.add_child(hp_col)
	_foe_hp_bar = UiStyleBuilder.make_progress_bar(UiStyleBuilder.COL_CORAL, UiStyleBuilder.COL_AMBER_SUNKEN, 12.0)
	_foe_hp_bar.max_value = 1.0
	_foe_hp_bar.value = 1.0
	hp_col.add_child(_foe_hp_bar)
	_foe_hp_lbl = UiStyleBuilder.make_body_label("", 10, UiStyleBuilder.COL_MUTED)
	_foe_hp_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	hp_col.add_child(_foe_hp_lbl)

	# 我方队伍行（replace 时可点选换宠）。
	var team_title := UiStyleBuilder.make_body_label("我方队伍 — 伙伴力竭时点选存活伙伴上场", 11, UiStyleBuilder.COL_MUTED)
	_battle_content.add_child(team_title)
	var team_scroll := ScrollContainer.new()
	team_scroll.custom_minimum_size = Vector2(0.0, 76.0)
	_battle_content.add_child(team_scroll)
	_team_row = HBoxContainer.new()
	_team_row.add_theme_constant_override("separation", 8)
	team_scroll.add_child(_team_row)

	# 战报。
	var feed_card := PanelContainer.new()
	feed_card.size_flags_vertical = Control.SIZE_EXPAND_FILL
	feed_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(12, 10, 8))
	_battle_content.add_child(feed_card)
	_feed_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	_feed_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_feed_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
	feed_card.add_child(_feed_lbl)

	# 招式格。
	_skill_grid = GridContainer.new()
	_skill_grid.columns = 2
	_skill_grid.add_theme_constant_override("h_separation", 8)
	_skill_grid.add_theme_constant_override("v_separation", 6)
	_battle_content.add_child(_skill_grid)

	# 底部：提示 + 放弃。
	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 10)
	_battle_content.add_child(foot)
	_battle_hint_lbl = UiStyleBuilder.make_body_label("选择招式进攻", 11, UiStyleBuilder.COL_MUTED)
	_battle_hint_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	foot.add_child(_battle_hint_lbl)
	_forfeit_btn = UiStyleBuilder.make_close_button("放弃（记负场）", Vector2(132, 36))
	_forfeit_btn.pressed.connect(_on_forfeit_pressed)
	foot.add_child(_forfeit_btn)

	# --- 结算卡（默认隐藏，覆盖战斗内容）---
	_settle_box = VBoxContainer.new()
	_settle_box.add_theme_constant_override("separation", 8)
	_settle_box.visible = false
	_battle_page.add_child(_settle_box)
	var settle_spacer_top := Control.new()
	settle_spacer_top.custom_minimum_size = Vector2(0.0, 40.0)
	settle_spacer_top.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_settle_box.add_child(settle_spacer_top)
	_settle_title_lbl = UiStyleBuilder.make_title_label("胜利", 24, UiStyleBuilder.COL_AMBER_BRIGHT)
	_settle_title_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_settle_box.add_child(_settle_title_lbl)
	_settle_body_lbl = UiStyleBuilder.make_body_label("", 14, UiStyleBuilder.COL_CREAM)
	_settle_body_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_settle_box.add_child(_settle_body_lbl)
	_settle_reward_lbl = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_TEAL)
	_settle_reward_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_settle_reward_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_settle_box.add_child(_settle_reward_lbl)
	var back_row := HBoxContainer.new()
	back_row.alignment = BoxContainer.ALIGNMENT_CENTER
	_settle_box.add_child(back_row)
	var back_btn := UiStyleBuilder.make_amber_action_button("返回天梯", Vector2(160, 44))
	back_btn.pressed.connect(_back_to_lobby)
	back_row.add_child(back_btn)
	var settle_spacer_bottom := Control.new()
	settle_spacer_bottom.custom_minimum_size = Vector2(0.0, 40.0)
	settle_spacer_bottom.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_settle_box.add_child(settle_spacer_bottom)
# --- 大厅：档案 / 赛季 / 匹配 ---

func _profile() -> Dictionary:
	## 当前天梯档案；pvp_profile 为空时安全降级为默认档案（不写回）。
	var p: Dictionary = WorldState.pvp_profile
	if p.is_empty():
		p = RankingSystem.default_profile()
	return p


func _refresh_season() -> void:
	var s: Dictionary = RankingSystem.season_of()
	_season_lbl.text = "第 %d 赛季 · 剩余 %d 天" % [int(s.get("season", 1)), int(s.get("days_left", 0))]


func _rebuild_profile() -> void:
	for child in _profile_box.get_children():
		child.queue_free()
	var p := _profile()
	var mmr := int(p.get("mmr", RankingSystem.START_MMR))
	var tier: Dictionary = RankingSystem.tier_of(mmr)
	var tier_col := Color(str(tier.get("color", "#cd7f32")))

	var head_row := HBoxContainer.new()
	head_row.add_theme_constant_override("separation", 8)
	_profile_box.add_child(head_row)
	head_row.add_child(UiStyleBuilder.make_title_label(str(p.get("name", "我")), 18, UiStyleBuilder.COL_CREAM))
	head_row.add_child(UiStyleBuilder.make_badge(str(tier.get("name", "")), UiStyleBuilder.COL_AMBER_INLAY, tier_col, 12))

	_profile_box.add_child(UiStyleBuilder.make_body_label("天梯积分 %d" % mmr, 22, tier_col))
	var bar := UiStyleBuilder.make_progress_bar(tier_col, UiStyleBuilder.COL_AMBER_SUNKEN, 12.0)
	bar.max_value = 1.0
	bar.value = RankingSystem.tier_progress(mmr)
	bar.custom_minimum_size = Vector2(0.0, 12.0)
	_profile_box.add_child(bar)
	_profile_box.add_child(UiStyleBuilder.make_body_label(_tier_next_text(mmr, tier), 11, UiStyleBuilder.COL_MUTED))

	_profile_box.add_child(UiStyleBuilder.make_amber_divider(2))

	var wins := int(p.get("wins", 0))
	var losses := int(p.get("losses", 0))
	var games := int(p.get("games", 0))
	var total := wins + losses
	var wr := 0.0 if total <= 0 else float(wins) * 100.0 / float(total)
	_profile_box.add_child(UiStyleBuilder.make_body_label("战绩 %d 胜 %d 负 · 胜率 %.0f%%" % [wins, losses, wr], 13, UiStyleBuilder.COL_CREAM))
	_profile_box.add_child(UiStyleBuilder.make_body_label(
		"连胜 ×%d · 最佳 ×%d · 峰值 MMR %d" % [int(p.get("win_streak", 0)), int(p.get("best_streak", 0)), int(p.get("peak_mmr", mmr))],
		12, UiStyleBuilder.COL_SUBTEXT))
	var s: Dictionary = RankingSystem.season_of()
	if RankingSystem.is_provisional(games):
		_profile_box.add_child(UiStyleBuilder.make_body_label(
			"定级赛 %d / %d（K 值加倍）" % [games, RankingSystem.PLACEMENT_GAMES], 11, UiStyleBuilder.COL_TEAL))
	else:
		_profile_box.add_child(UiStyleBuilder.make_body_label(
			"已赛 %d 场 · 第 %d 赛季" % [games, int(s.get("season", 1))], 11, UiStyleBuilder.COL_MUTED))


func _tier_next_text(mmr: int, tier: Dictionary) -> String:
	var tier_id := str(tier.get("id", "bronze"))
	if tier_id == "king":
		return "巅峰段位 · 守住王座"
	var tiers: Array = RankingSystem.TIERS
	var idx := -1
	for i in tiers.size():
		if str((tiers[i] as Dictionary).get("id", "")) == tier_id:
			idx = i
			break
	if idx < 0 or idx + 1 >= tiers.size():
		return ""
	var next_td := tiers[idx + 1] as Dictionary
	return "距 %s 还差 %d 分" % [str(next_td.get("name", "")), int(next_td.get("min", 0)) - mmr]


func _on_match_pressed() -> void:
	if _matching or _battle_active:
		return
	_matching = true
	_match_btn.disabled = true
	_fight_btn.visible = false
	_rival_card.visible = false
	_run_matchmaking()


func _run_matchmaking() -> void:
	## 确定性匹配演出：固定三步广播（无 randf），随后生成镜像对手。
	for step_text in MATCH_STEPS:
		if not visible or not _matching:
			return
		_match_status_lbl.text = str(step_text)
		await get_tree().create_timer(0.42).timeout
	if not visible or not _matching:
		return
	_match_seq += 1
	var profile := _profile()
	var rival_mmr := int(profile.get("mmr", RankingSystem.START_MMR))
	_rival = RankingSystem.generate_rival(rival_mmr, _deterministic_seed(profile))
	_matching = false
	_match_btn.disabled = false
	_match_status_lbl.text = "匹配完成 — 对手档案已同步"
	_rebuild_rival_card()
	_fight_btn.visible = true


func _deterministic_seed(profile: Dictionary) -> int:
	## 纯整数 FNV 风格哈希：同档案 + 同场次序号 → 同对手，跨运行可复现。
	var name_str := str(profile.get("name", "我"))
	var name_hash: int = 2166136261
	for i in name_str.length():
		name_hash = ((name_hash ^ int(name_str.unicode_at(i))) * 16777619) & 0x7FFFFFFF
	var games := int(profile.get("games", 0))
	return (name_hash + games * 7919 + _match_seq * 104729) & 0x7FFFFFFF


func _rebuild_rival_card() -> void:
	for child in _rival_box.get_children():
		child.queue_free()
	var tier: Dictionary = RankingSystem.tier_of(int(_rival.get("mmr", 0)))
	var tier_col := Color(str(tier.get("color", "#cd7f32")))

	var head_row := HBoxContainer.new()
	head_row.add_theme_constant_override("separation", 8)
	_rival_box.add_child(head_row)
	head_row.add_child(UiStyleBuilder.make_title_label(str(_rival.get("name", "对手")), 16, tier_col))
	head_row.add_child(UiStyleBuilder.make_badge(str(tier.get("name", "")), UiStyleBuilder.COL_AMBER_INLAY, tier_col, 11))
	_rival_box.add_child(UiStyleBuilder.make_body_label(
		"镜像 MMR %d · 异步天梯对手" % int(_rival.get("mmr", 0)), 12, UiStyleBuilder.COL_SUBTEXT))

	var team_row := HBoxContainer.new()
	team_row.add_theme_constant_override("separation", 12)
	_rival_box.add_child(team_row)
	var team: Array = _rival.get("team", []) as Array
	for member in team:
		if not member is Dictionary:
			continue
		var md := member as Dictionary
		var sid := str(md.get("speciesId", ""))
		var cell := VBoxContainer.new()
		cell.add_theme_constant_override("separation", 1)
		team_row.add_child(cell)
		cell.add_child(UiStyleBuilder.make_body_label(_species_name(sid), 12, UiStyleBuilder.get_species_color(sid)))
		cell.add_child(UiStyleBuilder.make_body_label(UiStyleBuilder.get_rank_stars(int(md.get("rank", 1))), 10, UiStyleBuilder.COL_AMBER))
	_rival_card.visible = true
# --- 战斗：构造 / 刷新 ---

func _on_fight_pressed() -> void:
	if _rival.is_empty() or _battle_active:
		return
	_build_battle()
	_enter_battle_page()
	_refresh_battle_ui()


func _build_battle() -> void:
	## 手工构造 begin_battle 同形状的战斗状态：我方队伍来自 WorldState 编队，
	## 对手 foe 来自 generate_rival 队伍（prepare_fighter 构造）。
	var profile := _profile()
	var player_level := WorldState.level
	var team: Array = _build_player_team()

	_rival_team.clear()
	_rival_active = 0
	var rival_team: Array = _rival.get("team", []) as Array
	for member in rival_team:
		if not member is Dictionary:
			continue
		var md := member as Dictionary
		_rival_team.append(_make_foe(str(md.get("speciesId", "")), int(md.get("rank", 1)), player_level))
	if _rival_team.is_empty():
		_rival_team.append(_make_foe("seedbell", 1, player_level))

	var seed_val: int = (_deterministic_seed(profile) ^ 0x5EED) & 0x7FFFFFFF
	_state = _make_engine_state("pvp-rival", team, seed_val)
	_state["foe"] = (_rival_team[0] as Dictionary).duplicate(true)
	_feed_lines.clear()
	_push_feed("对战开始 · %s（%s · MMR %d）" % [
		str(_rival.get("name", "对手")), str(_rival.get("tier_name", "")), int(_rival.get("mmr", 0)),
	])


func _make_foe(species_id: String, rank: int, player_level: int) -> Dictionary:
	## prepare_fighter 造镜像伙伴，再包成引擎 foe 壳（补齐内核读取的全部字段）。
	var fighter: Dictionary = PetBattleEngine.prepare_fighter(
		species_id, rank, player_level, WorldState.max_shield, WorldState.cannon_damage)
	var rival_name := str(_rival.get("name", "对手"))
	return {
		"id": "pvp-rival",
		"name": "%s · %s" % [rival_name, str(fighter.get("name", species_id))],
		"archetype": "wraith",
		"element": str(fighter.get("element", "风")),
		"element_key": str(fighter.get("element_key", "wind")),
		"hp": int(fighter.get("hp", 80)),
		"max": int(fighter.get("max", 80)),
		"power": int(fighter.get("power", 20)),
		"speed": int(fighter.get("speed", 10)),
		"boss": false,
		"guardian": false,
		"shield_active": false,
		"sun_crest_active": false,
		"sun_crest_triggered": false,
		"phase_index": 0,
		"total_phases": 0,
		"statuses": {},
		"level": maxi(1, rank + 2),
		"reward_xp": 0,
		"reward_cores": 0,
	}


func _refresh_battle_ui() -> void:
	if _state.is_empty():
		return
	var foe: Dictionary = _state.get("foe", {}) as Dictionary
	_foe_name_lbl.text = str(foe.get("name", "对手"))
	match _mode:
		MODE_GYM:
			_foe_tier_lbl.text = "道馆规则 · %s" % str(_gym_rule.get("label", ""))
		MODE_TRAINER:
			_foe_tier_lbl.text = "%s · %s" % [str(_trainer_def.get("title", "")), str(_trainer_def.get("regionName", ""))]
		_:
			var tier: Dictionary = RankingSystem.tier_of(int(_rival.get("mmr", 0)))
			_foe_tier_lbl.text = "%s · 镜像 MMR %d" % [str(tier.get("name", "")), int(_rival.get("mmr", 0))]
	var foe_max := maxi(1, int(foe.get("max", 1)))
	var foe_hp := clampi(int(foe.get("hp", 0)), 0, foe_max)
	_foe_hp_bar.max_value = float(foe_max)
	_foe_hp_bar.value = float(foe_hp)
	_foe_hp_lbl.text = "%d / %d" % [foe_hp, foe_max]
	_turn_lbl.text = "回合 %d" % int(_state.get("turn", 1))
	_rebuild_team_row()
	_rebuild_skill_grid()
	var result := str(_state.get("result", "choose"))
	if result == "replace":
		_battle_hint_lbl.text = "伙伴力竭 — 点选下方存活伙伴上场"
	else:
		_battle_hint_lbl.text = "选择招式进攻 · 长按查看不可用原因"
	_feed_lbl.text = _joined_feed()


func _rebuild_team_row() -> void:
	for child in _team_row.get_children():
		child.queue_free()
	var team: Array = _state.get("team", []) as Array
	var active_idx := int(_state.get("active", 0))
	var result := str(_state.get("result", "choose"))
	for i in team.size():
		var member := team[i] as Dictionary
		var hp := int(member.get("hp", 0))
		var mx := maxi(1, int(member.get("max", 1)))
		var is_active := i == active_idx
		var alive := hp > 0
		var btn := Button.new()
		btn.custom_minimum_size = Vector2(122.0, 62.0)
		btn.focus_mode = Control.FOCUS_NONE
		btn.disabled = not (result == "replace" and alive and not is_active) or _gym_no_switch()
		var border: Color = UiStyleBuilder.COL_AMBER_BORDER_STRONG if is_active else UiStyleBuilder.COL_AMBER_DIVIDER
		btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_amber_inlay_style(10, 8, 6, border))
		btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_amber_inlay_style(10, 8, 6, border))
		btn.add_theme_stylebox_override("pressed", UiStyleBuilder.make_amber_inlay_style(10, 8, 6, border))
		btn.add_theme_stylebox_override("disabled", UiStyleBuilder.make_amber_inlay_style(10, 8, 6, UiStyleBuilder.COL_AMBER_DIVIDER))
		var vb := VBoxContainer.new()
		vb.add_theme_constant_override("separation", 2)
		btn.add_child(vb)
		var name_col := UiStyleBuilder.get_species_color(str(member.get("id", ""))) if alive else UiStyleBuilder.COL_MUTED
		vb.add_child(UiStyleBuilder.make_body_label(str(member.get("name", "?")), 11, name_col))
		var bar := UiStyleBuilder.make_progress_bar(
			UiStyleBuilder.COL_EMERALD if alive else UiStyleBuilder.COL_MUTED, UiStyleBuilder.COL_AMBER_SUNKEN, 8.0)
		bar.max_value = float(mx)
		bar.value = float(hp)
		bar.custom_minimum_size = Vector2(100.0, 8.0)
		vb.add_child(bar)
		var tag := " · 出战" if is_active else (" · 已倒下" if not alive else "")
		vb.add_child(UiStyleBuilder.make_body_label("%d/%d%s" % [hp, mx, tag], 9, UiStyleBuilder.COL_MUTED))
		btn.pressed.connect(_on_team_pressed.bind(i))
		_team_row.add_child(btn)


func _rebuild_skill_grid() -> void:
	for child in _skill_grid.get_children():
		child.queue_free()
	var active := _active_pet()
	if active.is_empty():
		return
	var result := str(_state.get("result", "choose"))
	var uses: Dictionary = active.get("uses", {}) as Dictionary
	var charge := int(active.get("charge", 0))
	for def in _skill_defs(active):
		var sid := str(def.get("id", ""))
		var pp := _pp_info(uses.get(sid, 0))
		var usable: bool = bool(pp.get("usable", true))
		if sid == "resonance" and charge < 2:
			usable = false
		var btn := Button.new()
		btn.custom_minimum_size = Vector2(230.0, 50.0)
		btn.focus_mode = Control.FOCUS_NONE
		btn.disabled = result != "choose" or not usable
		btn.tooltip_text = "%s · %s" % [str(def.get("title", sid)), str(def.get("sub", ""))]
		var vb := VBoxContainer.new()
		vb.add_theme_constant_override("separation", 1)
		btn.add_child(vb)
		var title_col := UiStyleBuilder.COL_AMBER_BRIGHT if not btn.disabled else UiStyleBuilder.COL_MUTED
		vb.add_child(UiStyleBuilder.make_body_label("%s · %s" % [str(def.get("title", sid)), str(pp.get("text", ""))], 13, title_col))
		vb.add_child(UiStyleBuilder.make_body_label(str(def.get("sub", "")), 10, UiStyleBuilder.COL_MUTED))
		btn.pressed.connect(_on_skill_pressed.bind(sid))
		_skill_grid.add_child(btn)


func _active_pet() -> Dictionary:
	var team: Array = _state.get("team", []) as Array
	var idx := int(_state.get("active", 0))
	if idx < 0 or idx >= team.size():
		return {}
	return team[idx] as Dictionary


func _skill_defs(active: Dictionary) -> Array:
	## 四legacy + 当前伙伴的图鉴招式（上限 8 个），名称/备注走 move_info 单一来源。
	## 训练师战走 TrainerSystem.play_trainer_turn，只识别四个 legacy 招式，
	## 图鉴招式在那里会被当成普通攻击——为避免误导，训练师模式只展示 legacy 四招。
	var defs: Array = []
	var legacy: Array = ["pulse", "signature", "shelter", "resonance"]
	for sid in legacy:
		var info: Dictionary = PetBattleEngine.move_info(active, str(sid))
		defs.append({"id": str(sid), "title": str(info.get("name", sid)), "sub": str(info.get("note", ""))})
	if _mode == MODE_TRAINER:
		return defs
	var cat: Variant = _skill_catalog()
	if cat == null:
		return defs
	var seen: Dictionary = {"pulse": true, "signature": true, "shelter": true, "resonance": true}
	var known: Array = active.get("moves", []) as Array
	for raw in known:
		if defs.size() >= 8:
			break
		var sid := str(raw)
		if seen.has(sid) or not bool(cat.call("has_move", sid)):
			continue
		seen[sid] = true
		var mv := cat.call("get_move", sid) as Dictionary
		defs.append({"id": sid, "title": str(mv.get("name", sid)), "sub": str(mv.get("note", ""))})
	return defs


func _pp_info(uses_val: Variant) -> Dictionary:
	## PP 展示与可用性（-1 / inf = 无限；0 = 不可用）。
	if typeof(uses_val) == TYPE_FLOAT and is_inf(float(uses_val)):
		return {"text": "PP ∞", "usable": true}
	var n := int(uses_val)
	if n == -1:
		return {"text": "PP ∞", "usable": true}
	if n <= 0:
		return {"text": "PP 0", "usable": false}
	return {"text": "PP %d" % n, "usable": true}
# --- 回合流转 / 结算 ---

func _on_skill_pressed(skill_id: String) -> void:
	if not _battle_active or _settled:
		return
	if _mode == MODE_TRAINER:
		_on_trainer_skill_pressed(skill_id)
		return
	if str(_state.get("result", "choose")) != "choose":
		return
	var beats: Array = PetBattleEngine.play_turn(_state, {"skill": skill_id})
	if beats.is_empty():
		_push_feed("招式不可用（PP 耗尽或条件不满足）")
		_refresh_battle_ui()
		return
	_consume_beats(beats)


func _on_trainer_skill_pressed(skill_id: String) -> void:
	## 训练师战回合：TrainerSystem.play_trainer_turn 返回 beat 序列，回放方式同引擎模式。
	if str(_trainer_state.get("result", "choose")) != "choose":
		return
	var beats: Array = TrainerSystem.play_trainer_turn(_trainer_state, skill_id)
	if beats.is_empty():
		_push_feed("招式没有奏效（对手按 TrainerSystem 规则应招）")
		_refresh_battle_ui()
		return
	_consume_beats(beats)


func _on_team_pressed(index: int) -> void:
	if not _battle_active or _settled:
		return
	if _gym_no_switch():
		_push_feed("道馆规则：战斗中不可交换伙伴")
		_refresh_battle_ui()
		return
	if str(_state.get("result", "choose")) != "replace":
		return
	var beats: Array = PetBattleEngine.play_turn(_state, {"swap": index})
	if beats.is_empty():
		return
	_consume_beats(beats)


func _on_forfeit_pressed() -> void:
	if not _battle_active or _settled:
		return
	_settle(false)


func _consume_beats(beats: Array) -> void:
	## 回放回合节拍：战报入 feed，状态取最后一个节拍快照，然后判定回合结局。
	## 引擎战（PVP/道馆）的节拍 state 是引擎状态；训练师战的节拍 state 是
	## TrainerSystem 状态——分开存放，显示层各自刷新。
	for beat in beats:
		if not beat is Dictionary:
			continue
		var bd := beat as Dictionary
		var text := str(bd.get("text", ""))
		if text != "":
			var source := str(bd.get("source", ""))
			if source == "foe" or source == "trainer":
				_push_feed("▸ " + text)
			elif source == "swap" or source == "switch":
				_push_feed("⇄ " + text)
			elif source == "status":
				_push_feed("· " + text)
			else:
				_push_feed(text)
		var st: Variant = bd.get("state", null)
		if st is Dictionary:
			if _mode == MODE_TRAINER:
				_trainer_state = st as Dictionary
			else:
				_state = st as Dictionary
	if _mode == MODE_TRAINER:
		_refresh_trainer_display()
		_after_trainer_turn()
	else:
		_after_turn()


func _after_turn() -> void:
	var result := str(_state.get("result", "choose"))
	if result == "won":
		if _try_rival_relay():
			_refresh_battle_ui()
			return
		_settle(true)
		return
	if result == "lost":
		_settle(false)
		return
	if result == "replace":
		if _gym_no_switch():
			_auto_swap_next_alive()
			return
		_push_feed("我方伙伴力竭 — 点选下方存活伙伴上场")
	_refresh_battle_ui()


func _after_trainer_turn() -> void:
	## 训练师战回合结局：roster 全灭 = 胜；出战宠当回合倒下 = 负（TrainerSystem 判定）。
	var result := str(_trainer_state.get("result", "choose"))
	if result == "won":
		_settle(true)
		return
	if result == "lost":
		_settle(false)
		return
	_refresh_battle_ui()


func _auto_swap_next_alive() -> void:
	## 道馆 no_switch 规则：伙伴力竭时自动换上下一位存活伙伴（强制接力不算主动交换）；
	## 无人可用则判负。swap 动作走引擎既有路径（result=replace 时立即返回换人节拍）。
	var team: Array = _state.get("team", []) as Array
	var next_idx := -1
	var active_idx := int(_state.get("active", 0))
	for i in team.size():
		if i == active_idx:
			continue
		var member := team[i] as Dictionary
		if int(member.get("hp", 0)) > 0:
			next_idx = i
			break
	if next_idx < 0:
		_settle(false)
		return
	_push_feed("伙伴力竭 · 道馆规则不可交换，自动换上下一位")
	var beats: Array = PetBattleEngine.play_turn(_state, {"swap": next_idx})
	if beats.is_empty():
		_settle(false)
		return
	_consume_beats(beats)


func _try_rival_relay() -> bool:
	## 对手当前伙伴倒下：数据层换上下一只满状态镜像伙伴（内核未改）。
	## 返回 true 表示对战继续；false 表示对手全灭（我方胜利）。
	var next_idx := _rival_active + 1
	while next_idx < _rival_team.size():
		var candidate: Dictionary = _rival_team[next_idx]
		_rival_active = next_idx
		_state["foe"] = candidate.duplicate(true)
		_state["result"] = "choose"
		_push_feed("%s换上了 %s" % [_relay_noun(), str(candidate.get("name", "伙伴"))])
		return true
	return false


func _settle(won: bool) -> void:
	## 结算入口：按模式分流到对应系统的落盘路径，然后展示结算卡。
	if _settled:
		return
	_settled = true
	_battle_active = false
	match _mode:
		MODE_GYM:
			_settle_gym(won)
		MODE_TRAINER:
			_settle_trainer(won)
		_:
			_settle_pvp(won)


func _settle_pvp(won: bool) -> void:
	## PVP 结算：写 WorldState.pvp_profile（ELO/胜败/连胜/峰值）并落盘。
	var opponent_mmr := int(_rival.get("mmr", RankingSystem.START_MMR))
	var res: Dictionary = WorldState.record_pvp_match(opponent_mmr, won)
	var delta := int(res.get("delta", 0))
	var new_mmr := int(res.get("new_mmr", opponent_mmr))
	var profile: Dictionary = res.get("profile", {}) as Dictionary
	var tier: Dictionary = RankingSystem.tier_of(new_mmr)
	SaveManager.save_game()

	var rival_tier: Dictionary = RankingSystem.tier_of(opponent_mmr)
	_settle_title_lbl.text = "胜利 · 天梯凯旋" if won else "败北 · 整备再战"
	_settle_title_lbl.add_theme_color_override(
		"font_color", UiStyleBuilder.COL_AMBER_BRIGHT if won else UiStyleBuilder.COL_CORAL)
	_settle_body_lbl.text = "%s %s（%s · MMR %d）" % [
		"击败了" if won else "不敌",
		str(_rival.get("name", "对手")),
		str(rival_tier.get("name", "")),
		opponent_mmr,
	]
	var sign_txt := "+%d" % delta if delta >= 0 else "%d" % delta
	var streak_txt := "连胜 ×%d" % int(profile.get("win_streak", 0)) if won else "连胜中断"
	_settle_reward_lbl.text = "MMR %d → %d（%s）· %s段位\n%s · 峰值 %d · 战绩 %d 胜 %d 负" % [
		new_mmr - delta, new_mmr, sign_txt, str(tier.get("name", "")),
		streak_txt, int(profile.get("peak_mmr", new_mmr)),
		int(profile.get("wins", 0)), int(profile.get("losses", 0)),
	]
	_battle_content.visible = false
	_settle_box.visible = true
	WorldState.toast_requested.emit("PVP %s · MMR %s → %d（%s）" % [
		"胜利" if won else "败北", sign_txt, new_mmr, str(tier.get("name", "")),
	])


func _settle_gym(won: bool) -> void:
	## 道馆结算：record_gym_result 写徽章/碎片/最佳回合（碎片仅首通发放）；
	## 败北只累计负场。称号/徽章文案取 GymSystem.victory_reward。
	var reward: Dictionary = GymSystem.victory_reward(_gym_id)
	var turn := int(_state.get("turn", 0))
	var res: Dictionary = WorldState.record_gym_result(
		_gym_id, won, int(reward.get("cores", 0)),
		str(reward.get("badge", "")), str(reward.get("title", "")), turn)
	SaveManager.save_game()
	var first_clear := bool(res.get("first_clear", false))
	var cores := int(res.get("cores", 0))
	var gym_name := str(_gym_def.get("name", _gym_id))
	var leader_dialogue: Dictionary = (_gym_def.get("leader", {}) as Dictionary).get("dialogue", {}) as Dictionary

	_settle_title_lbl.text = "胜利 · 徽章到手" if won else "败北 · 整备再战"
	_settle_title_lbl.add_theme_color_override(
		"font_color", UiStyleBuilder.COL_AMBER_BRIGHT if won else UiStyleBuilder.COL_CORAL)
	_settle_body_lbl.text = "%s「%s」%s了馆主 %s" % [
		gym_name, str(_gym_rule.get("label", "")), "击败" if won else "不敌", _leader_name,
	]
	if won:
		if first_clear:
			_settle_reward_lbl.text = "首通奖励 · 回响碎片 +%d · 徽章「%s」· 称号「%s」· %d 回合" % [
				cores, str(reward.get("badge", "")), str(reward.get("title", "")), turn,
			]
		else:
			_settle_reward_lbl.text = "道馆已攻克 · 重复挑战不再发放碎片（%d 回合）" % turn
		var win_line := str(leader_dialogue.get("defeat", ""))
		if win_line != "":
			_settle_reward_lbl.text += "\n%s「%s」" % [_leader_name, win_line]
	else:
		_settle_reward_lbl.text = "败北不计徽章进度 · 提升伙伴等级与训练后再来"
		var lose_line := str(leader_dialogue.get("victory", ""))
		if lose_line != "":
			_settle_reward_lbl.text += "\n%s「%s」" % [_leader_name, lose_line]
	_battle_content.visible = false
	_settle_box.visible = true
	WorldState.toast_requested.emit("道馆挑战%s · %s" % ["胜利" if won else "败北", gym_name])


func _settle_trainer(won: bool) -> void:
	## 训练师结算：胜利发 TrainerSystem.trainer_rewards 的碎片（WorldState.shards
	## 直写 + 落盘，与 record_enemy_defeated 同一碎片通道）；败北只提示。
	var rw: Dictionary = TrainerSystem.trainer_rewards(_trainer_state)
	var cores := int(rw.get("cores", 0))
	if won and cores > 0:
		WorldState.shards += cores
		WorldState.state_changed.emit()
		SaveManager.save_game()
	var trainer_dialogue: Dictionary = (_trainer_def.get("dialogue", {}) as Dictionary) as Dictionary

	_settle_title_lbl.text = "胜利 · 对手心服" if won else "败北 · 整备再战"
	_settle_title_lbl.add_theme_color_override(
		"font_color", UiStyleBuilder.COL_AMBER_BRIGHT if won else UiStyleBuilder.COL_CORAL)
	_settle_body_lbl.text = "%s了训练师 %s" % ["击败" if won else "不敌", _trainer_name]
	if won:
		var reward_bits := "回响碎片 +%d" % cores if cores > 0 else "友谊第一"
		var title := str(rw.get("title", ""))
		if title != "" and title != "null":
			reward_bits += " · 称号「%s」" % title
		_settle_reward_lbl.text = reward_bits
		var win_line := str(trainer_dialogue.get("defeat", ""))
		if win_line != "":
			_settle_reward_lbl.text += "\n%s「%s」" % [_trainer_name, win_line]
	else:
		_settle_reward_lbl.text = "训练师战不计存档进度 · 整备后再来"
		var lose_line := str(trainer_dialogue.get("victory", ""))
		if lose_line != "":
			_settle_reward_lbl.text += "\n%s「%s」" % [_trainer_name, lose_line]
	_battle_content.visible = false
	_settle_box.visible = true
	WorldState.toast_requested.emit("训练师挑战%s · %s%s" % [
		"胜利" if won else "败北", _trainer_name,
		" · 碎片 +%d" % cores if won and cores > 0 else "",
	])


func _back_to_lobby() -> void:
	## 结算卡返回按钮：PVP 回大厅态；道馆/训练师挑战直接关闭面板（回世界）。
	if _mode != MODE_PVP:
		close_panel()
		return
	_settle_box.visible = false
	_battle_content.visible = true
	_battle_page.visible = false
	_lobby_page.visible = true
	_settled = false
	_battle_active = false
	_state = {}
	_rival = {}
	_rival_team.clear()
	_rival_active = 0
	_feed_lines.clear()
	_match_btn.disabled = false
	_fight_btn.visible = false
	_rival_card.visible = false
	_match_status_lbl.text = "天梯信号就绪 — 随时开始匹配"
	_rebuild_profile()


func _push_feed(text: String) -> void:
	_feed_lines.append(text)
	while _feed_lines.size() > FEED_MAX_LINES:
		_feed_lines.pop_front()


func _joined_feed() -> String:
	var out := ""
	for i in _feed_lines.size():
		if i > 0:
			out += "\n"
		out += str(_feed_lines[i])
	return out
# --- 小工具 ---

func _skill_catalog() -> Variant:
	var cat: Variant = load("res://core/PetSkillCatalog.gd")
	return cat if is_instance_valid(cat) else null


func _species_name(species_id: String) -> String:
	var gd: Variant = _game_data()
	if gd != null:
		var comp: Dictionary = gd.call("get_companion", species_id)
		if not comp.is_empty():
			return str(comp.get("name", species_id))
	return species_id


func _game_data() -> Variant:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("GameData") if tree != null else null