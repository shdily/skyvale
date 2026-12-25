class_name ItemBagOverlay
extends Control
## ============================================================================
## ItemBagOverlay — 《晴岚物语》道具背包界面
## ----------------------------------------------------------------------------
## 叶子模块：仅引用 ItemBagSystem（内核）、UiStyleBuilder（样式）与 WorldState
## autoload。不 preload / load 任何其它脚本，保持无循环依赖。
##
## 功能：
##   * 七类标签页（heal/cure/pp/boost/capture/key/field）+ 37 件道具网格
##   * 堆叠数 x N；数量 0 的道具置灰但仍显示（让玩家知道有过什么）
##   * 详情区：完整 desc + effect 解读 + 战斗/场道可用性标注
##   * 战斗内使用入口 use_in_battle_mode()：捕能球 / 进化石只透传
##     delegate_to（PetCaptureSystem / PetGrowthSystem），本模块绝不计算
##     捕获率或进化结果。
##   * 金币 / 容量显示；淡入 + 轻微缩放入场（无弹跳）。
## ============================================================================

signal closed()
signal item_use_resolved(result: Dictionary)

const CONFIG_PATH := "res://data/item_bag_ui.json"

## 分类顺序，与 ItemBagSystem.summarize 保持一致。
const CATEGORIES: Array = ["heal", "cure", "pp", "boost", "capture", "key", "field"]

## 回退配置：item_bag_ui.json 缺失或损坏时使用。
const FALLBACK_CONFIG: Dictionary = {
	"categories": {
		"heal": {"label": "回复", "color": "#8ce8a8"},
		"cure": {"label": "解状态", "color": "#94f0db"},
		"pp": {"label": "PP 恢复", "color": "#ffbf66"},
		"boost": {"label": "强化", "color": "#ff8a75"},
		"capture": {"label": "捕能球", "color": "#d6ace6"},
		"key": {"label": "关键道具", "color": "#ffde9e"},
		"field": {"label": "场道", "color": "#b8e0a0"},
	},
	"stat_names": {
		"attack": "物攻", "defense": "物防", "speed": "速度",
		"accuracy": "命中", "evasion": "闪避", "crit": "会心",
	},
	"status_names": {
		"poison": "中毒", "bad_poison": "剧毒", "paralyze": "麻痹", "sleep": "睡眠",
		"freeze": "冰冻", "burn": "灼伤", "confusion": "混乱", "entropy": "熵蚀",
	},
	"unlock_names": {
		"observatory": "观星台封存层", "dex_fragment": "图鉴记录",
		"sanctuary": "庇护所深层区域", "chapter_pass": "章节封锁",
	},
}

# --- 状态 ---
var _bag: Dictionary = {}
var _current_category: String = "heal"
var _selected_item: String = ""
var _battle_mode: bool = false
var _battle_target: Dictionary = {}
var _status_text: String = ""
var _cat_cfg: Dictionary = {}

# --- 节点 ---
var _entrance_tween: Tween = null
var _panel: PanelContainer = null
var _gold_lbl: Label = null
var _slot_lbl: Label = null
var _mode_lbl: Label = null
var _tab_buttons: Dictionary = {}
var _grid: GridContainer = null
var _detail_v: VBoxContainer = null
var _use_btn: Button = null
var _status_lbl: Label = null


# ============================================================================
# 一、静态纯逻辑（可单测）
# ============================================================================

## 演示背包：七类都有持有项，且每类都留有数量为 0 的道具用于展示置灰态。
static func demo_bag() -> Dictionary:
	var bag: Dictionary = ItemBagSystem.new_bag(ItemBagSystem.DEFAULT_CAPACITY, 1280)
	var demo := {
		"potion_small": 12, "potion_mid": 5, "potion_large": 0,
		"revive_half": 2, "max_elixir": 1,
		"antidote": 6, "pure_herb": 2,
		"ether": 3, "max_ether": 1,
		"x_attack": 4, "x_defense": 2, "x_speed": 3,
		"ball_stone": 8, "ball_copper": 4, "ball_gold": 2, "ball_void": 1,
		"key_observatory": 1, "key_dex_fragment": 1,
		"candy_small": 10, "candy_large": 2, "stone_wind": 2, "stone_tide": 1,
	}
	for k_v in demo.keys():
		var n: int = int(demo[k_v])
		if n > 0:
			ItemBagSystem.add(bag, str(k_v), n)
	return bag


## 道具图标 glyph：先按道具 id 细分，再退回分类默认。
static func item_glyph(item_id: String, category: String) -> String:
	if item_id.begins_with("ball_"):
		return "astrolabe"
	if item_id.begins_with("key_"):
		return "save"
	if item_id.begins_with("x_"):
		return "signature"
	if item_id.begins_with("candy"):
		return "paw"
	if item_id.begins_with("stone_"):
		return "resonance"
	if item_id == "max_elixir" or item_id.begins_with("revive"):
		return "star"
	match category:
		"heal":
			return "pulse"
		"cure":
			return "shelter"
		"pp":
			return "pet_skill"
		"boost":
			return "signature"
		"capture":
			return "astrolabe"
		"key":
			return "save"
		"field":
			return "map"
	return "star"


## effect 字典 → 人话解读。cfg 提供 stat/status/unlock 名称映射。
static func effect_summary(meta: Dictionary, cfg: Dictionary = {}) -> String:
	var eff_v: Variant = meta.get("effect", {})
	var effect: Dictionary = eff_v if (eff_v is Dictionary) else {}
	var kind: String = str(effect.get("kind", ""))
	var stat_names: Dictionary = _sub_dict(cfg, "stat_names")
	var status_names: Dictionary = _sub_dict(cfg, "status_names")
	var unlock_names: Dictionary = _sub_dict(cfg, "unlock_names")
	match kind:
		"heal":
			var pct: int = int(round(float(effect.get("fraction", 1.0)) * 100.0))
			var s: String = "完全回复生命" if pct >= 100 else ("回复 %d%% 最大生命" % pct)
			if bool(effect.get("revive", false)):
				s += "；可唤醒已倒下的伙伴"
			if bool(effect.get("cure_all", false)):
				s += "；并解除全部异常状态"
			return s
		"cure":
			if bool(effect.get("all", false)):
				return "解除全部异常状态"
			var names: Array = []
			var sid: String = str(effect.get("status", ""))
			if sid != "":
				names.append(str(status_names.get(sid, sid)))
			var also_v: Variant = effect.get("also", [])
			if also_v is Array:
				for a_v in also_v as Array:
					var aid: String = str(a_v)
					names.append(str(status_names.get(aid, aid)))
			return "解除%s" % "、".join(names) if not names.is_empty() else "解除异常状态"
		"pp":
			if bool(effect.get("all", false)):
				return "全部技能 PP 回满"
			return "为剩余 PP 最少的技能补 %d 点" % int(effect.get("amount", 10))
		"stage":
			var stat: String = str(effect.get("stat", "attack"))
			return "单项能力 %s 提升 %d 级（战斗内生效，至多 +6）" % [
				str(stat_names.get(stat, stat)), int(effect.get("delta", 1)),
			]
		"capture":
			return "捕能球 · 捕获率修正 ×%.1f（捕获结算由捕能内核负责）" % float(effect.get("rate_mult", 1.0))
		"key":
			var unlock: String = str(effect.get("unlock", ""))
			return "解锁：%s" % str(unlock_names.get(unlock, unlock))
		"exp":
			return "获得 %d 点训练经验" % int(effect.get("amount", 0))
		"evolve":
			var elem: String = str(effect.get("element", ""))
			return "%s系进化石 · 触发进化共鸣" % UiStyleBuilder.get_element_name(elem)
	return ""


static func _sub_dict(cfg: Dictionary, key: String) -> Dictionary:
	var v: Variant = cfg.get(key, {})
	return v if (v is Dictionary) else {}


## 战斗 / 场道可用性标注。battle_usable=false 的明确标「仅野外使用」。
static func usability_text(meta: Dictionary) -> String:
	var b: bool = bool(meta.get("battle_usable", false))
	var f: bool = bool(meta.get("field_usable", false))
	if b and f:
		return "战斗内可用 · 场道可用"
	if b:
		return "仅战斗内使用"
	if f:
		return "仅野外使用"
	return "暂无可用场景"


# ============================================================================
# 二、构建
# ============================================================================

func _ready() -> void:
	name = "ItemBagOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_load_config()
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
		close_bag()
		get_viewport().set_input_as_handled()


func _load_config() -> void:
	_cat_cfg = {}
	var f: FileAccess = FileAccess.open(CONFIG_PATH, FileAccess.READ)
	if f != null:
		var txt: String = f.get_as_text()
		f.close()
		var parsed: Variant = JSON.parse_string(txt)
		if parsed is Dictionary:
			_cat_cfg = parsed as Dictionary
	if _cat_cfg.is_empty():
		_cat_cfg = FALLBACK_CONFIG.duplicate(true)


func _build_ui() -> void:
	add_child(UiStyleBuilder.make_amber_backdrop())
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(center)

	_panel = PanelContainer.new()
	_panel.custom_minimum_size = Vector2(1060.0, 640.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(_panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	_panel.add_child(root_v)

	# --- 头部：标题 / 模式 / 金币 / 容量 / 关闭 ---
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 12)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_v.add_theme_constant_override("separation", 2)
	head.add_child(UiStyleBuilder.menu_icon("bag",46.0))
	head.add_child(head_v)
	head_v.add_child(UiStyleBuilder.make_body_label("晴岚物语 · 旅行囊", 11, UiStyleBuilder.COL_MUTED))
	var title_row := HBoxContainer.new()
	title_row.add_theme_constant_override("separation", 10)
	head_v.add_child(title_row)
	title_row.add_child(UiStyleBuilder.make_title_label("道具背包", 21))
	_mode_lbl = UiStyleBuilder.make_body_label("野外", 11, UiStyleBuilder.COL_SUBTEXT)
	title_row.add_child(_mode_lbl)
	head_v.add_child(UiStyleBuilder.make_body_label("选择道具查看用途，战斗中可使用药剂与捕能球。", 12, UiStyleBuilder.COL_SUBTEXT))

	var wallet_v := VBoxContainer.new()
	wallet_v.add_theme_constant_override("separation", 6)
	wallet_v.alignment = BoxContainer.ALIGNMENT_END
	head.add_child(wallet_v)
	_gold_lbl = UiStyleBuilder.make_body_label("◈ 0 金币", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_gold_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	wallet_v.add_child(_gold_lbl)
	_slot_lbl = UiStyleBuilder.make_body_label("格位 0/32", 11, UiStyleBuilder.COL_MUTED)
	_slot_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	wallet_v.add_child(_slot_lbl)
	var close_btn := UiStyleBuilder.make_circle_close_button(38.0)
	close_btn.pressed.connect(close_bag)
	wallet_v.add_child(close_btn)
	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	# --- 主体：左侧分类栏 + 右侧网格/详情 ---
	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 14)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_v.add_child(body)

	var sidebar := VBoxContainer.new()
	sidebar.custom_minimum_size = Vector2(124.0, 0.0)
	sidebar.add_theme_constant_override("separation", 6)
	body.add_child(sidebar)
	for cat_v in CATEGORIES:
		var cat: String = str(cat_v)
		var accent: Color = _category_color(cat)
		var btn := UiStyleBuilder.make_amber_pill_button(_category_label(cat), Vector2(116.0, 36.0), accent, false)
		btn.pressed.connect(_select_category.bind(cat))
		sidebar.add_child(btn)
		_tab_buttons[cat] = btn
	var tip := UiStyleBuilder.make_body_label("数量 0 的道具置灰显示，仍可查看来历。", 10, UiStyleBuilder.COL_MUTED)
	tip.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	sidebar.add_child(tip)

	var main_v := VBoxContainer.new()
	main_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	main_v.size_flags_vertical = Control.SIZE_EXPAND_FILL
	main_v.add_theme_constant_override("separation", 10)
	body.add_child(main_v)

	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	main_v.add_child(scroll)
	_grid = GridContainer.new()
	_grid.columns = 3
	_grid.add_theme_constant_override("h_separation", 10)
	_grid.add_theme_constant_override("v_separation", 10)
	_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(_grid)

	main_v.add_child(UiStyleBuilder.make_amber_divider(2))

	# --- 详情区：左信息右按钮 ---
	var detail_row := HBoxContainer.new()
	detail_row.add_theme_constant_override("separation", 14)
	main_v.add_child(detail_row)
	_detail_v = VBoxContainer.new()
	_detail_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_detail_v.add_theme_constant_override("separation", 4)
	detail_row.add_child(_detail_v)

	var use_v := VBoxContainer.new()
	use_v.alignment = BoxContainer.ALIGNMENT_CENTER
	detail_row.add_child(use_v)
	_use_btn = UiStyleBuilder.make_amber_action_button("使用", Vector2(132.0, 40.0))
	_use_btn.disabled = true
	_use_btn.pressed.connect(_on_use_pressed)
	use_v.add_child(_use_btn)

	root_v.add_child(UiStyleBuilder.make_amber_divider(2))
	_status_lbl = UiStyleBuilder.make_body_label("选择道具查看详情。", 12, UiStyleBuilder.COL_SUBTEXT)
	root_v.add_child(_status_lbl)


# ============================================================================
# 三、开关与数据注入
# ============================================================================

func open_bag(bag: Dictionary = {}, battle_mode: bool = false) -> void:
	if not bag.is_empty():
		_bag = bag
	elif _bag.is_empty():
		_bag = demo_bag()
	_battle_mode = battle_mode
	visible = true
	WorldState.ui_modal_open = true
	if _selected_item == "" or not ItemBagSystem.has_item(_selected_item):
		var list: Array = ItemBagSystem.items_by_category(_current_category)
		_selected_item = str(list[0]) if not list.is_empty() else ""
	_refresh_all()
	_play_entrance()


func close_bag() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func set_bag(bag: Dictionary) -> void:
	_bag = bag
	_refresh_all()


func get_bag() -> Dictionary:
	return _bag


func set_battle_mode(on: bool) -> void:
	_battle_mode = on
	_set_status("已切换到%s" % ("战斗模式" if on else "野外"))
	_refresh_all()


## 战斗层注入目标状态（整份战斗状态或单个伙伴实体）。UI 内点「使用」时
## 会把它透传给 ItemBagSystem.use_in_battle；不注入则内核如实回报
## 「没有可用的目标」。
func set_battle_target(target_state: Dictionary) -> void:
	_battle_target = target_state


## 对外只读快照：当前分类 / 选中道具 / 战斗模式，供接线方核对状态。
func snapshot() -> Dictionary:
	return {
		"category": _current_category,
		"selected": _selected_item,
		"battle_mode": _battle_mode,
		"gold": int(_bag.get("gold", 0)),
		"used_slots": ItemBagSystem.used_slots(_bag),
		"capacity": int(_bag.get("capacity", ItemBagSystem.DEFAULT_CAPACITY)),
	}


# ============================================================================
# 四、刷新
# ============================================================================

func _refresh_all() -> void:
	_refresh_header()
	_refresh_tabs()
	_refresh_grid()
	_refresh_detail()


func _refresh_header() -> void:
	if _gold_lbl != null and is_instance_valid(_gold_lbl):
		_gold_lbl.text = "◈ %d 金币" % int(_bag.get("gold", 0))
	if _slot_lbl != null and is_instance_valid(_slot_lbl):
		var used: int = ItemBagSystem.used_slots(_bag)
		var cap: int = int(_bag.get("capacity", ItemBagSystem.DEFAULT_CAPACITY))
		_slot_lbl.text = "格位 %d/%d" % [used, cap]
		if used >= cap:
			_slot_lbl.text += "（已满）"
			_slot_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_CORAL)
		else:
			_slot_lbl.remove_theme_color_override("font_color")
	if _mode_lbl != null and is_instance_valid(_mode_lbl):
		if _battle_mode:
			_mode_lbl.text = "战斗模式"
			_mode_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_CORAL)
		else:
			_mode_lbl.text = "野外"
			_mode_lbl.remove_theme_color_override("font_color")


func _refresh_tabs() -> void:
	for cat_v in CATEGORIES:
		var cat: String = str(cat_v)
		var btn_v: Variant = _tab_buttons.get(cat, null)
		if btn_v == null or not (btn_v is Button) or not is_instance_valid(btn_v as Button):
			continue
		var btn: Button = btn_v as Button
		var active: bool = cat == _current_category
		var n: int = ItemBagSystem.items_by_category(cat).size()
		btn.text = "%s %d" % [_category_label(cat), n]
		UiStyleBuilder.apply_button_states(btn, active, _category_color(cat), 12, 10, 6)


func _refresh_grid() -> void:
	if _grid == null or not is_instance_valid(_grid):
		return
	for ch in _grid.get_children():
		ch.queue_free()
	var list: Array = ItemBagSystem.items_by_category(_current_category)
	for it_v in list:
		_grid.add_child(_build_item_card(str(it_v)))


func _refresh_detail() -> void:
	if _detail_v == null or not is_instance_valid(_detail_v):
		return
	for ch in _detail_v.get_children():
		ch.queue_free()
	var meta: Dictionary = ItemBagSystem.item_meta(_selected_item) if _selected_item != "" else {}
	if meta.is_empty():
		_detail_v.add_child(UiStyleBuilder.make_body_label("在左侧选择一件道具查看详情。", 13, UiStyleBuilder.COL_MUTED))
		if _use_btn != null and is_instance_valid(_use_btn):
			_use_btn.disabled = true
			_use_btn.text = "使用"
		return

	var have: int = ItemBagSystem.count(_bag, _selected_item)
	var cat: String = str(meta.get("category", ""))
	var col: Color = _category_color(cat)

	var name_row := HBoxContainer.new()
	name_row.add_theme_constant_override("separation", 10)
	_detail_v.add_child(name_row)
	name_row.add_child(UiStyleBuilder.make_title_label(str(meta.get("name", "")), 17))
	var badge := UiStyleBuilder.make_badge(_category_label(cat), Color(col.r, col.g, col.b, 0.22), col, 11)
	name_row.add_child(badge)
	var cnt_lbl := UiStyleBuilder.make_title_label("x %d" % have, 15, UiStyleBuilder.COL_AMBER_BRIGHT if have > 0 else UiStyleBuilder.COL_MUTED)
	name_row.add_child(cnt_lbl)

	var desc_lbl := UiStyleBuilder.make_body_label(str(meta.get("desc", "")), 13, UiStyleBuilder.COL_CREAM)
	desc_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_detail_v.add_child(desc_lbl)

	var summary: String = effect_summary(meta, _cat_cfg)
	if summary != "":
		var sum_lbl := UiStyleBuilder.make_body_label("效果：%s" % summary, 12, UiStyleBuilder.COL_SUBTEXT)
		sum_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_detail_v.add_child(sum_lbl)

	var use_lbl := UiStyleBuilder.make_body_label(usability_text(meta), 11, UiStyleBuilder.COL_MUTED)
	_detail_v.add_child(use_lbl)

	if _use_btn != null and is_instance_valid(_use_btn):
		var can_use: bool = have > 0 and (_battle_mode if _battle_mode else bool(meta.get("field_usable", false)))
		if _battle_mode:
			_use_btn.text = "战斗中使用"
			can_use = can_use and bool(meta.get("battle_usable", false))
		else:
			_use_btn.text = "野外使用"
		_use_btn.disabled = not can_use


func _build_item_card(item_id: String) -> Control:
	var meta: Dictionary = ItemBagSystem.item_meta(item_id)
	var have: int = ItemBagSystem.count(_bag, item_id)
	var selected: bool = item_id == _selected_item
	var cat: String = str(meta.get("category", ""))
	var col: Color = _category_color(cat)
	var owned: bool = have > 0

	var btn := Button.new()
	btn.custom_minimum_size = Vector2(268.0, 84.0)
	btn.focus_mode = Control.FOCUS_NONE
	var normal_sb: StyleBoxFlat = UiStyleBuilder.make_amber_inlay_style(12, 10, 8)
	if selected:
		normal_sb.bg_color = UiStyleBuilder.COL_AMBER_INLAY.lightened(0.05)
		normal_sb.border_color = UiStyleBuilder.COL_AMBER_BRIGHT
		normal_sb.border_width_bottom = 2
		normal_sb.border_width_top = 2
	elif not owned:
		normal_sb.bg_color = UiStyleBuilder.COL_AMBER_SUNKEN
		normal_sb.border_color = Color(1.0, 0.8, 0.52, 0.16)
	var hover_sb: StyleBoxFlat = UiStyleBuilder.make_amber_inlay_style(12, 10, 8)
	hover_sb.bg_color = UiStyleBuilder.COL_AMBER_INLAY.lightened(0.09)
	hover_sb.border_color = UiStyleBuilder.COL_AMBER_BORDER
	var pressed_sb: StyleBoxFlat = UiStyleBuilder.make_amber_inlay_style(12, 10, 8)
	pressed_sb.bg_color = UiStyleBuilder.COL_AMBER_KEY_PRESSED
	var empty_sb: StyleBox = StyleBoxEmpty.new()
	btn.add_theme_stylebox_override("normal", normal_sb)
	btn.add_theme_stylebox_override("hover", hover_sb)
	btn.add_theme_stylebox_override("pressed", pressed_sb)
	btn.add_theme_stylebox_override("disabled", empty_sb)
	btn.add_theme_stylebox_override("focus", empty_sb)
	btn.pressed.connect(_select_item.bind(item_id))

	var hbox := HBoxContainer.new()
	hbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hbox.add_theme_constant_override("separation", 8)
	btn.add_child(hbox)
	hbox.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	hbox.offset_left = 12
	hbox.offset_right = -12
	hbox.offset_top = 5
	hbox.offset_bottom = -5

	var icon := UiStyleBuilder.make_glyph(item_glyph(item_id, cat), 34.0, col if owned else UiStyleBuilder.COL_MUTED)
	icon.custom_minimum_size = Vector2(34.0, 34.0)
	icon.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hbox.add_child(icon)

	var nv := VBoxContainer.new()
	nv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	nv.mouse_filter = Control.MOUSE_FILTER_IGNORE
	nv.alignment = BoxContainer.ALIGNMENT_CENTER
	nv.add_theme_constant_override("separation", 3)
	hbox.add_child(nv)
	var name_lbl := UiStyleBuilder.make_title_label(str(meta.get("name", "")), 15, UiStyleBuilder.COL_CREAM if owned else UiStyleBuilder.COL_MUTED)
	name_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	nv.add_child(name_lbl)
	var desc_lbl := UiStyleBuilder.make_body_label(str(meta.get("desc", "")), 12, UiStyleBuilder.COL_SUBTEXT if owned else UiStyleBuilder.COL_MUTED)
	desc_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	desc_lbl.max_lines_visible = 2
	desc_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	desc_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	nv.add_child(desc_lbl)

	var cnt_lbl := UiStyleBuilder.make_title_label("x %d" % have, 13, UiStyleBuilder.COL_AMBER if owned else UiStyleBuilder.COL_MUTED)
	cnt_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	cnt_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hbox.add_child(cnt_lbl)

	if not owned:
		btn.modulate = Color(1.0, 1.0, 1.0, 0.55)
	return btn


# ============================================================================
# 五、选择与使用入口
# ============================================================================

func _select_category(cat: String) -> void:
	if not CATEGORIES.has(cat):
		return
	_current_category = cat
	var list: Array = ItemBagSystem.items_by_category(cat)
	var keep: bool = _selected_item != "" and list.has(_selected_item)
	if not keep:
		_selected_item = ""
		for it_v in list:
			var iid: String = str(it_v)
			if ItemBagSystem.count(_bag, iid) > 0:
				_selected_item = iid
				break
		if _selected_item == "" and not list.is_empty():
			_selected_item = str(list[0])
	_refresh_tabs()
	_refresh_grid()
	_refresh_detail()


func _select_item(item_id: String) -> void:
	if not ItemBagSystem.has_item(item_id):
		return
	_selected_item = item_id
	_set_status("已选中「%s」%s" % [str(ItemBagSystem.item_meta(item_id).get("name", "")), _status_suffix()])
	_refresh_grid()
	_refresh_detail()


func _status_suffix() -> String:
	return "（战斗模式）" if _battle_mode else "（野外）"


func _set_status(text: String) -> void:
	_status_text = text
	if _status_lbl != null and is_instance_valid(_status_lbl):
		_status_lbl.text = text


func _on_use_pressed() -> void:
	if _battle_mode:
		use_in_battle_mode({})
	else:
		use_in_field_mode({})


## 战斗内使用入口：使用「当前选中道具」。target_state 传整份战斗状态
## （自动取 active 位）或单个伙伴实体；留空则回退到 set_battle_target()
## 注入的状态。返回 ItemBagSystem.use_in_battle 的原样结果：
## {ok, consumed, effect, message, target_turn_lost, delegate_to?, ...}
## 内核在 consumed=true 时已自行 remove()，此处绝不重复扣减。
func use_in_battle_mode(target_state: Dictionary = {}) -> Dictionary:
	if not _battle_mode:
		return _fail_use("背包当前不在战斗模式")
	if _selected_item == "":
		return _fail_use("请先选择一件道具")
	return use_item_in_battle(_selected_item, target_state)


## 程序化入口：指定 item_id 战斗内使用（供战斗层直接调用）。
func use_item_in_battle(item_id: String, target_state: Dictionary = {}) -> Dictionary:
	if not _battle_mode:
		return _fail_use("背包当前不在战斗模式")
	var target: Dictionary = target_state if not target_state.is_empty() else _battle_target
	var res: Dictionary = ItemBagSystem.use_in_battle(_bag, item_id, target)
	_report_use_result(res)
	return res


## 野外使用入口：使用「当前选中道具」。owner 为可选受益伙伴。
func use_in_field_mode(owner: Dictionary = {}) -> Dictionary:
	if _battle_mode:
		return _fail_use("战斗模式下不能野外使用")
	if _selected_item == "":
		return _fail_use("请先选择一件道具")
	var res: Dictionary = ItemBagSystem.use_in_field(_bag, _selected_item, owner)
	_report_use_result(res)
	return res


## 统一解读使用结果：更新状态栏；delegate 类道具只提示不处理。
func _report_use_result(res: Dictionary) -> void:
	var ok: bool = bool(res.get("ok", false))
	var msg: String = str(res.get("message", ""))
	var delegate: String = str(res.get("delegate_to", ""))
	if ok and delegate == "PetCaptureSystem":
		_set_status("捕能球已投出 · 需要使用捕能装置结算：%s" % msg)
	elif ok and delegate == "PetGrowthSystem":
		_set_status("进化石已响应 · 需要成长内核结算：%s" % msg)
	elif ok:
		_set_status(msg)
	else:
		_set_status("使用失败：%s" % msg)
	item_use_resolved.emit(res)
	_refresh_all()


func _fail_use(msg: String) -> Dictionary:
	_set_status(msg)
	return {"ok": false, "consumed": false, "effect": {}, "message": msg, "target_turn_lost": false}


# ============================================================================
# 六、样式辅助与入场动画
# ============================================================================

func _category_label(cat: String) -> String:
	var cats: Variant = _cat_cfg.get("categories", {})
	if cats is Dictionary and (cats as Dictionary).has(cat):
		var cfg_v: Variant = (cats as Dictionary)[cat]
		if cfg_v is Dictionary:
			var lbl: String = str((cfg_v as Dictionary).get("label", ""))
			if lbl != "":
				return lbl
	return cat


func _category_color(cat: String) -> Color:
	var cats: Variant = _cat_cfg.get("categories", {})
	if cats is Dictionary and (cats as Dictionary).has(cat):
		var cfg_v: Variant = (cats as Dictionary)[cat]
		if cfg_v is Dictionary:
			var hex: String = str((cfg_v as Dictionary).get("color", ""))
			if hex.begins_with("#"):
				return Color.html(hex)
	return UiStyleBuilder.COL_AMBER


func _play_entrance() -> void:
	if _panel == null or not is_instance_valid(_panel):
		return
	if not is_inside_tree():
		return
	if _entrance_tween != null and _entrance_tween.is_valid():
		_entrance_tween.kill()
	_panel.pivot_offset = _panel.size * 0.5
	_panel.scale = Vector2(0.96, 0.96)
	_panel.modulate = Color(1.0, 1.0, 1.0, 0.0)
	_entrance_tween = create_tween().set_parallel(true)
	_entrance_tween.tween_property(_panel, "scale", Vector2.ONE, 0.18).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_entrance_tween.tween_property(_panel, "modulate:a", 1.0, 0.16).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)