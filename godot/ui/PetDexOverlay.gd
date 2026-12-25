class_name PetDexOverlay
extends Control
## 晴岚图鉴（宠物图鉴）Overlay — 青岚式图鉴界面。
##
## 结构：
## - 18 物种网格（按 dex_no 排序，默认 6 列），三态渲染：
##   unseen（剪影 + ???）/ encountered（外形 + 名字 + 元素 + 分类 + 栖息地）/
##   captured（解锁描述、能力、招式、调谐、战力全详情）。
## - 顶部完成度进度条 + 「已捕获 X / 18」+ 百分比。
## - 底部 4 档里程碑（25/50/75/100%），达成未领取高亮可点，
##   领取写入 WorldState.xp / shards，并以 user://pet_dex_claims.json 防重复领取。
## - 筛选（元素 / 分类 / 捕获状态）与排序（编号 / 稀有度 / 状态）。
##
## 本文件为纯视图叶子：只引用 UiStyleBuilder / PetDexSystem / WorldState autoload，
## 不 preload 其它 UI 脚本；数据缺失时全部安全降级。

signal closed()

const CLAIMS_PATH := "user://pet_dex_claims.json"
const UI_CONFIG_PATH := "res://data/pet_dex_ui.json"
const RARITY_ORDER: Array = ["starter", "common", "uncommon", "rare", "epic"]
const LOCKED_LABELS: Dictionary = {
	"name": "名字", "description": "描述", "ability": "能力",
	"signature": "招式", "tuning": "调谐",
}
const POWER_KEY_LABELS: Dictionary = {
	"flightDistance": "飞行距离", "damage": "冲击威力", "guardMs": "护盾维持(ms)",
}

# --- UI 配置（pet_dex_ui.json，可缺省） ---
var _grid_columns: int = 6
var _cell_w: float = 96.0
var _cell_h: float = 100.0
var _cell_sep: int = 8
var _status_labels: Dictionary = {"captured": "已捕获", "encountered": "已遭遇", "unseen": "未遇"}
var _category_labels: Dictionary = {
	"starter": "初始伙伴", "habitat": "栖息伙伴", "wild": "旷野游灵",
	"boss": "异象首领", "secret": "秘境守护灵",
}
var _rarity_labels: Dictionary = {
	"starter": "初始", "common": "常见", "uncommon": "少见", "rare": "稀有", "epic": "史诗",
}
var _reward_item_names: Dictionary = {
	"refined_net": "精炼捕能网", "astral_ball": "星辉捕能球",
	"resonance_ball": "共鸣捕能球", "golden_record": "金谱图鉴纪念",
}
var _color_unseen_border: Color = Color(0.38, 0.29, 0.21, 0.85)
var _color_seen_border: Color = UiStyleBuilder.COL_AMBER
var _color_cap_border: Color = UiStyleBuilder.COL_AMBER_BRIGHT
var _silhouette_tint: Color = Color(0.13, 0.085, 0.06, 1.0)

# --- 筛选 / 排序 ---
var _filter_element: String = "all"
var _filter_category: String = "all"
var _filter_status: String = "all"
var _sort_mode: String = "dex_no"

# --- 运行时状态 ---
var _claimed: Dictionary = {}
var _selected_id: String = ""
var _entries: Dictionary = {}
var _states: Dictionary = {}
var _habitat_names: Dictionary = {}
var _entrance_tween: Tween = null

# --- 节点引用 ---
var _panel: PanelContainer
var _progress: ProgressBar
var _progress_lbl: Label
var _count_lbl: Label
var _grid: GridContainer
var _detail_box: VBoxContainer
var _milestone_box: HBoxContainer
var _pill_element: Array = []
var _pill_category: Array = []
var _pill_status: Array = []
var _pill_sort: Array = []


func _ready() -> void:
	name = "PetDexOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_load_ui_config()
	_load_habitat_names()
	_load_claims()
	_build_ui()
	WorldState.state_changed.connect(func() -> void:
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
		close_dex()
		get_viewport().set_input_as_handled()


func open_dex(focus_id: String = "") -> void:
	_load_claims()
	if focus_id != "":
		_selected_id = focus_id
	visible = true
	WorldState.ui_modal_open = true
	_refresh_all()
	_play_entrance()


func close_dex() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()

# ----------------------------------------------------------------------------
# 配置 / 存档持久化
# ----------------------------------------------------------------------------

func _load_ui_config() -> void:
	if not FileAccess.file_exists(UI_CONFIG_PATH):
		return
	var f: FileAccess = FileAccess.open(UI_CONFIG_PATH, FileAccess.READ)
	if f == null:
		return
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	f.close()
	if not (parsed is Dictionary):
		return
	var cfg: Dictionary = parsed as Dictionary
	var g: Variant = cfg.get("grid")
	if g is Dictionary:
		_grid_columns = maxi(3, int((g as Dictionary).get("columns", 6)))
		_cell_w = float((g as Dictionary).get("cell_width", 104.0))
		_cell_h = float((g as Dictionary).get("cell_height", 118.0))
		_cell_sep = int((g as Dictionary).get("separation", 8))
	var v_sl: Variant = cfg.get("status_labels")
	if v_sl is Dictionary:
		_status_labels.merge(v_sl as Dictionary)
	var v_cl: Variant = cfg.get("category_labels")
	if v_cl is Dictionary:
		_category_labels.merge(v_cl as Dictionary)
	var v_rl: Variant = cfg.get("rarity_labels")
	if v_rl is Dictionary:
		_rarity_labels.merge(v_rl as Dictionary)
	var v_ri: Variant = cfg.get("reward_item_names")
	if v_ri is Dictionary:
		_reward_item_names.merge(v_ri as Dictionary)
	var co: Variant = cfg.get("color_overrides")
	if co is Dictionary:
		var cod: Dictionary = co as Dictionary
		if cod.get("state_unseen_border") is String:
			_color_unseen_border = Color.html(str(cod["state_unseen_border"]))
		if cod.get("state_encountered_border") is String:
			_color_seen_border = Color.html(str(cod["state_encountered_border"]))
		if cod.get("state_captured_border") is String:
			_color_cap_border = Color.html(str(cod["state_captured_border"]))
		if cod.get("silhouette_tint") is String:
			_silhouette_tint = Color.html(str(cod["silhouette_tint"]))


func _load_habitat_names() -> void:
	# habitats.json 是 [{id, name}, ...] 或 {habitats: [...]}；只读引用，用于栖息地中文名。
	if not FileAccess.file_exists("res://data/habitats.json"):
		return
	var f: FileAccess = FileAccess.open("res://data/habitats.json", FileAccess.READ)
	if f == null:
		return
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	f.close()
	var list: Variant = parsed
	if parsed is Dictionary and (parsed as Dictionary).get("habitats") is Array:
		list = (parsed as Dictionary)["habitats"]
	if list is Array:
		for item: Variant in (list as Array):
			if item is Dictionary:
				_habitat_names[str((item as Dictionary).get("id", ""))] = str((item as Dictionary).get("name", ""))


func _load_claims() -> void:
	_claimed.clear()
	if not FileAccess.file_exists(CLAIMS_PATH):
		return
	var f: FileAccess = FileAccess.open(CLAIMS_PATH, FileAccess.READ)
	if f == null:
		return
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	f.close()
	if parsed is Dictionary:
		var ids: Variant = (parsed as Dictionary).get("claimed", null)
		if ids is Array:
			for id: Variant in (ids as Array):
				_claimed[str(id)] = true


func _save_claims() -> void:
	var ids: Array = []
	for key: Variant in _claimed.keys():
		if bool(_claimed[key]):
			ids.append(str(key))
	var f: FileAccess = FileAccess.open(CLAIMS_PATH, FileAccess.WRITE)
	if f == null:
		return
	f.store_string(JSON.stringify({"version": 1, "claimed": ids}, "  "))
	f.close()

# ----------------------------------------------------------------------------
# 静态纯逻辑（headless 可测）：筛选 / 排序 / 里程碑档位状态
# ----------------------------------------------------------------------------

static func rarity_rank(rarity: String) -> int:
	var idx: int = RARITY_ORDER.find(rarity)
	return idx if idx >= 0 else -1


static func status_rank(state: String) -> int:
	match state:
		PetDexSystem.STATE_CAPTURED:
			return 0
		PetDexSystem.STATE_ENCOUNTERED:
			return 1
		_:
			return 2


static func passes_filters(entry: Dictionary, state: String, fe: String, fc: String, fs: String) -> bool:
	if fe != "all" and str(entry.get("element", "")) != fe:
		return false
	if fc != "all" and str(entry.get("category", "")) != fc:
		return false
	if fs != "all" and state != fs:
		return false
	return true


static func sort_ids(ids: Array, states: Dictionary, entries: Dictionary, mode: String) -> Array[String]:
	var pairs: Array = []
	for id: Variant in ids:
		var sid: String = str(id)
		var st: String = str(states.get(sid, ""))
		var e: Dictionary = entries.get(sid, {}) as Dictionary
		pairs.append({
			"id": sid,
			"dex_no": int(e.get("dex_no", 0)),
			"rarity": rarity_rank(str(e.get("rarity", ""))),
			"status": status_rank(st),
		})
	match mode:
		"rarity":
			pairs.sort_custom(func(a: Variant, b: Variant) -> bool:
				var ra: int = int((a as Dictionary)["rarity"])
				var rb: int = int((b as Dictionary)["rarity"])
				if ra != rb:
					return ra > rb  # 史诗在前
				return int((a as Dictionary)["dex_no"]) < int((b as Dictionary)["dex_no"])
			)
		"status":
			pairs.sort_custom(func(a: Variant, b: Variant) -> bool:
				var sa: int = int((a as Dictionary)["status"])
				var sb: int = int((b as Dictionary)["status"])
				if sa != sb:
					return sa < sb  # 已捕获在前
				return int((a as Dictionary)["dex_no"]) < int((b as Dictionary)["dex_no"])
			)
		_:
			pairs.sort_custom(func(a: Variant, b: Variant) -> bool:
				return int((a as Dictionary)["dex_no"]) < int((b as Dictionary)["dex_no"])
			)
	var out: Array[String] = []
	for p: Variant in pairs:
		out.append(str((p as Dictionary)["id"]))
	return out


## 里程碑档位展示状态：claimed / claimable / locked。
static func milestone_state(mid: String, ratio: float, threshold: float, claimed: Dictionary) -> String:
	if claimed.has(mid):
		return "claimed"
	if ratio >= threshold:
		return "claimable"
	return "locked"


# ----------------------------------------------------------------------------
# UI 构建
# ----------------------------------------------------------------------------

func _build_ui() -> void:
	add_child(UiStyleBuilder.make_amber_backdrop())
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(center)

	_panel = PanelContainer.new()
	_panel.custom_minimum_size = Vector2(1100.0, 690.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 16))
	center.add_child(_panel)

	var root_v := VBoxContainer.new()
	root_v.add_theme_constant_override("separation", 10)
	_panel.add_child(root_v)

	# --- Header：标题 + 完成度 + 关闭 ---
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 14)
	root_v.add_child(head)
	var head_v := VBoxContainer.new()
	head_v.add_theme_constant_override("separation", 2)
	head.add_child(UiStyleBuilder.menu_icon("panels",46.0))
	head.add_child(head_v)
	head_v.add_child(UiStyleBuilder.make_body_label("晴岚物语 · 伙伴档案", 11, UiStyleBuilder.COL_MUTED))
	var title_row := HBoxContainer.new()
	title_row.add_theme_constant_override("separation", 10)
	head_v.add_child(title_row)
	title_row.add_child(UiStyleBuilder.make_title_label("晴岚图鉴", 21))
	_count_lbl = UiStyleBuilder.make_title_label("已捕获 0 / 0", 14, UiStyleBuilder.COL_TEAL)
	title_row.add_child(_count_lbl)

	var prog_v := VBoxContainer.new()
	prog_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	prog_v.add_theme_constant_override("separation", 3)
	prog_v.alignment = BoxContainer.ALIGNMENT_CENTER
	head.add_child(prog_v)
	_progress = UiStyleBuilder.make_progress_bar(UiStyleBuilder.COL_EMERALD, UiStyleBuilder.COL_AMBER_SUNKEN, 14.0)
	_progress.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	prog_v.add_child(_progress)
	_progress_lbl = UiStyleBuilder.make_body_label("完成度 0.0%", 11, UiStyleBuilder.COL_SUBTEXT)
	_progress_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	prog_v.add_child(_progress_lbl)

	var close_btn := UiStyleBuilder.make_circle_close_button(38.0)
	close_btn.pressed.connect(close_dex)
	head.add_child(close_btn)
	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	# --- 筛选行 ---
	var filter_rows := VBoxContainer.new()
	filter_rows.add_theme_constant_override("separation", 6)
	root_v.add_child(filter_rows)
	filter_rows.add_child(_build_filter_row("元素", _pill_element, ["all", "wind", "tide", "rock"], _element_pill_label, "all", "element"))
	filter_rows.add_child(_build_filter_row("分类", _pill_category, _category_filter_values(), _category_pill_label, "all", "category"))
	var row3 := HBoxContainer.new()
	row3.add_theme_constant_override("separation", 8)
	filter_rows.add_child(row3)
	row3.add_child(_build_filter_row("状态", _pill_status, ["all", "captured", "encountered", "unseen"], _status_pill_label, "all", "status"))
	var sort_spacer := Control.new()
	sort_spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row3.add_child(sort_spacer)
	row3.add_child(_build_filter_row("排序", _pill_sort, ["dex_no", "rarity", "status"], _sort_pill_label, "dex_no", "sort"))

	# --- 主体：左网格 + 右详情 ---
	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 14)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_v.add_child(body)

	var grid_scroll := ScrollContainer.new()
	grid_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	grid_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	body.add_child(grid_scroll)
	_grid = GridContainer.new()
	_grid.columns = _grid_columns
	_grid.add_theme_constant_override("h_separation", _cell_sep)
	_grid.add_theme_constant_override("v_separation", mini(6,_cell_sep))
	_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid_scroll.add_child(_grid)

	var detail_panel := PanelContainer.new()
	detail_panel.custom_minimum_size = Vector2(330.0, 0.0)
	detail_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(16, 14, 12))
	body.add_child(detail_panel)
	var detail_scroll := ScrollContainer.new()
	detail_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	detail_panel.add_child(detail_scroll)
	_detail_box = VBoxContainer.new()
	_detail_box.add_theme_constant_override("separation", 8)
	_detail_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	detail_scroll.add_child(_detail_box)

	root_v.add_child(UiStyleBuilder.make_amber_divider(2))

	# --- 里程碑行 ---
	var ms_title := UiStyleBuilder.make_title_label("图鉴里程碑", 14)
	root_v.add_child(ms_title)
	_milestone_box = HBoxContainer.new()
	_milestone_box.add_theme_constant_override("separation", 10)
	root_v.add_child(_milestone_box)

func _category_filter_values() -> Array[String]:
	var out: Array[String] = ["all"]
	for key: String in _category_labels.keys():
		out.append(key)
	return out


func _build_filter_row(caption: String, pill_store: Array, values: Array, label_fn: Callable, default_val: String, field_name: String) -> Control:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	pill_store.clear()
	row.add_child(UiStyleBuilder.make_body_label(caption, 12, UiStyleBuilder.COL_MUTED))
	for v: Variant in values:
		var val: String = str(v)
		var is_active: bool = val == default_val
		var btn := UiStyleBuilder.make_amber_pill_button(str(label_fn.call(val)), Vector2(76, 30), UiStyleBuilder.COL_AMBER_BORDER, is_active)
		btn.add_theme_font_size_override("font_size", 12)
		pill_store.append({"btn": btn, "value": val, "active": is_active, "field": field_name})
		btn.pressed.connect(func() -> void:
			_set_filter_value(pill_store, val)
		)
		row.add_child(btn)
	return row


func _set_filter_value(store: Array, val: String) -> void:
	for item: Variant in store:
		var d: Dictionary = item as Dictionary
		var btn := d.get("btn") as Button
		var is_active: bool = str(d.get("value", "")) == val
		d["active"] = is_active
		if btn != null and is_instance_valid(btn):
			UiStyleBuilder.apply_button_states(btn, is_active, UiStyleBuilder.COL_AMBER_BORDER, 12, 10, 5)
			btn.add_theme_font_size_override("font_size", 12)
		var field: String = str(d.get("field", ""))
		match field:
			"element":
				_filter_element = val
			"category":
				_filter_category = val
			"status":
				_filter_status = val
			"sort":
				_sort_mode = val
	_refresh_all()


func _element_pill_label(val: String) -> String:
	if val == "all":
		return "全部"
	return UiStyleBuilder.get_element_name(val).trim_suffix("系")


func _category_pill_label(val: String) -> String:
	if val == "all":
		return "全部"
	return str(_category_labels.get(val, val))


func _status_pill_label(val: String) -> String:
	if val == "all":
		return "全部"
	return str(_status_labels.get(val, val))


func _sort_pill_label(val: String) -> String:
	match val:
		"rarity":
			return "稀有度"
		"status":
			return "状态"
	return "编号"

# ----------------------------------------------------------------------------
# 刷新
# ----------------------------------------------------------------------------

func _refresh_all() -> void:
	var ids: Array[String] = PetDexSystem.catalog_species_ids()
	var owned: Dictionary = WorldState.companions_owned
	var enc: Dictionary = WorldState.pet_encounters
	_states = PetDexSystem.dex_state(owned, enc, ids)
	_entries.clear()
	for sid: String in ids:
		var captured: bool = str(_states.get(sid, "")) == PetDexSystem.STATE_CAPTURED
		_entries[sid] = PetDexSystem.entry_for(sid, WorldState.pet_encounter_count(sid), captured)
	var owned_count: int = 0
	for sid: String in ids:
		if owned.has(sid):
			owned_count += 1
	var ratio: float = PetDexSystem.completion(owned_count, ids.size())
	if _progress != null and is_instance_valid(_progress):
		_progress.value = ratio * 100.0
		_progress.max_value = 100.0
	if _progress_lbl != null and is_instance_valid(_progress_lbl):
		_progress_lbl.text = "完成度 %.1f%%" % (ratio * 100.0)
	if _count_lbl != null and is_instance_valid(_count_lbl):
		_count_lbl.text = "已捕获 %d / %d" % [owned_count, ids.size()]
	_refresh_grid()
	_refresh_detail()
	_refresh_milestones(ratio)


func _refresh_grid() -> void:
	if _grid == null or not is_instance_valid(_grid):
		return
	for ch in _grid.get_children():
		ch.queue_free()
	var ids: Array = []
	for key: Variant in _entries.keys():
		ids.append(str(key))
	var filtered: Array[String] = []
	for sid: String in ids:
		var st: String = str(_states.get(sid, ""))
		var e: Dictionary = _entries.get(sid, {}) as Dictionary
		if passes_filters(e, st, _filter_element, _filter_category, _filter_status):
			filtered.append(sid)
	var ordered: Array[String] = sort_ids(filtered, _states, _entries, _sort_mode)
	for sid: String in ordered:
		_grid.add_child(_make_cell(sid))


func _state_border_color(state: String) -> Color:
	match state:
		PetDexSystem.STATE_CAPTURED:
			return _color_cap_border
		PetDexSystem.STATE_ENCOUNTERED:
			return _color_seen_border
		_:
			return _color_unseen_border


func _make_cell(sid: String) -> Control:
	var st: String = str(_states.get(sid, ""))
	var e: Dictionary = _entries.get(sid, {}) as Dictionary
	var unseen: bool = st == PetDexSystem.STATE_UNSEEN
	var selected: bool = sid == _selected_id

	var btn := Button.new()
	btn.custom_minimum_size = Vector2(_cell_w, _cell_h)
	btn.focus_mode = Control.FOCUS_NONE
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	var bg: Color = UiStyleBuilder.COL_AMBER_KEY_ACTIVE if selected else UiStyleBuilder.COL_AMBER_SUNKEN
	var bdr: Color = UiStyleBuilder.COL_AMBER_BRIGHT if selected else _state_border_color(st)
	btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style(bg, bdr, 12, 2 if selected else 1, 6, 6))
	btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_BRIGHT if selected else UiStyleBuilder.COL_AMBER_KEY_HOVER, UiStyleBuilder.COL_AMBER_TOP_GLOW, 12, 2, 6, 6))
	btn.add_theme_stylebox_override("pressed", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER if selected else UiStyleBuilder.COL_AMBER_KEY_PRESSED, UiStyleBuilder.COL_AMBER_BRIGHT, 12, 2, 6, 6))
	btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 0)
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	btn.add_child(v)
	v.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)

	var emblem := UiStyleBuilder.menu_icon(sid+"_portrait", 44.0)
	emblem.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if unseen:
		emblem.modulate = _silhouette_tint.lerp(Color("55708c"),0.7)
	var emblem_wrap := CenterContainer.new()
	emblem_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	emblem_wrap.add_child(emblem)
	v.add_child(emblem_wrap)

	var dex_col: Color = UiStyleBuilder.COL_INK_DARK if selected else UiStyleBuilder.COL_MUTED
	var dex_lbl := UiStyleBuilder.make_body_label("No.%02d" % int(e.get("dex_no", 0)), 10, dex_col)
	dex_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	dex_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.add_child(dex_lbl)

	var name_text: String = str(e.get("name", "???")) if not unseen else "???"
	var name_col := UiStyleBuilder.COL_INK_DARK if selected else (UiStyleBuilder.COL_MUTED if unseen else UiStyleBuilder.COL_CREAM)
	var name_lbl := UiStyleBuilder.make_body_label(name_text, 12, name_col)
	name_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	name_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.add_child(name_lbl)

	if st == PetDexSystem.STATE_CAPTURED:
		var star_lbl := UiStyleBuilder.make_body_label(UiStyleBuilder.get_rank_stars(int(WorldState.companions_owned.get(sid, 1))), 10, UiStyleBuilder.COL_INK_DARK if selected else UiStyleBuilder.COL_AMBER_BRIGHT)
		star_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		star_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		v.add_child(star_lbl)

	btn.pressed.connect(func() -> void:
		_selected_id = sid
		_refresh_grid()
		_refresh_detail()
	)
	return btn


func _refresh_detail() -> void:
	if _detail_box == null or not is_instance_valid(_detail_box):
		return
	for ch in _detail_box.get_children():
		ch.queue_free()
	if _selected_id == "" or not _entries.has(_selected_id):
		var hint := UiStyleBuilder.make_body_label("点击左侧物种格子查看详情。\n\n未遭遇的物种只显示剪影；\n遭遇后解锁名字与栖息地；\n捕获后解锁完整档案。", 13, UiStyleBuilder.COL_SUBTEXT)
		hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_detail_box.add_child(hint)
		return
	var sid: String = _selected_id
	var st: String = str(_states.get(sid, ""))
	var e: Dictionary = _entries.get(sid, {}) as Dictionary
	var unseen: bool = st == PetDexSystem.STATE_UNSEEN

	# 顶部：大徽记 + 名字
	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 12)
	_detail_box.add_child(top)
	var emblem := UiStyleBuilder.menu_icon(sid+"_portrait", 78.0)
	emblem.modulate = _silhouette_tint.lerp(Color("55708c"),0.7) if unseen else Color.WHITE
	emblem.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top.add_child(emblem)
	var name_v := VBoxContainer.new()
	name_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	name_v.add_theme_constant_override("separation", 3)
	top.add_child(name_v)
	var head_text: String = "???" if unseen else str(e.get("name", sid))
	name_v.add_child(UiStyleBuilder.make_title_label(head_text, 19))
	name_v.add_child(UiStyleBuilder.make_body_label("No.%02d · %s" % [int(e.get("dex_no", 0)), str(_rarity_labels.get(str(e.get("rarity", "")), str(e.get("rarity", ""))))], 12, UiStyleBuilder.COL_MUTED))
	if st == PetDexSystem.STATE_CAPTURED:
		name_v.add_child(UiStyleBuilder.make_body_label(UiStyleBuilder.get_rank_stars(int(WorldState.companions_owned.get(sid, 1))), 13, UiStyleBuilder.COL_AMBER_BRIGHT))

	_detail_box.add_child(UiStyleBuilder.make_amber_divider(2))

	if unseen:
		var lock_lbl := UiStyleBuilder.make_body_label("尚未遭遇该物种。\n前往栖息地探索，或观看野生灵出没，即可在图鉴中留下记录。", 13, UiStyleBuilder.COL_SUBTEXT)
		lock_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_detail_box.add_child(lock_lbl)
		return

	# 通用信息行（encountered / captured 共用）
	var elem_text: String = UiStyleBuilder.get_element_name(str(e.get("element", "")))
	_detail_box.add_child(_info_row("元素", elem_text, UiStyleBuilder.get_element_color(str(e.get("element", "")))))
	_detail_box.add_child(_info_row("分类", str(_category_labels.get(str(e.get("category", "")), str(e.get("category", "—"))))))
	var hab_id: String = str(e.get("habitat", ""))
	if hab_id != "":
		_detail_box.add_child(_info_row("栖息地", str(_habitat_names.get(hab_id, hab_id))))
	_detail_box.add_child(_info_row("遭遇次数", "%d 次" % int(e.get("encounters", 0))))
	if str(e.get("role", "")) != "":
		_detail_box.add_child(_info_row("定位", str(e.get("role", ""))))

	if st == PetDexSystem.STATE_ENCOUNTERED:
		_detail_box.add_child(UiStyleBuilder.make_amber_divider(2))
		var cap_badge := UiStyleBuilder.make_badge("未捕获 · 仅记录外形", UiStyleBuilder.COL_AMBER_KEY, UiStyleBuilder.COL_CORAL, 12)
		_detail_box.add_child(cap_badge)
		var locked_names: Array = []
		for lk: Variant in (e.get("locked", []) as Array):
			locked_names.append(str(LOCKED_LABELS.get(str(lk), str(lk))))
		var lock_lbl2 := UiStyleBuilder.make_body_label("捕获后解锁：%s" % "、".join(locked_names), 12, UiStyleBuilder.COL_MUTED)
		lock_lbl2.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_detail_box.add_child(lock_lbl2)
		return

	# captured：完整档案
	_detail_box.add_child(UiStyleBuilder.make_amber_divider(2))
	var desc_lbl := UiStyleBuilder.make_body_label(str(e.get("description", "")), 13)
	desc_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_detail_box.add_child(desc_lbl)
	if str(e.get("ability", "")) != "":
		var ab_label: String = str(GameData.COMPANION_ABILITY_LABELS.get(str(e.get("ability", "")), str(e.get("ability", ""))))
		_detail_box.add_child(UiStyleBuilder.make_title_label("能力 · %s" % ab_label, 14, UiStyleBuilder.COL_TEAL))
	if str(e.get("signature", "")) != "":
		_detail_box.add_child(_info_row("专属招式", str(e.get("signature", "")), UiStyleBuilder.COL_AMBER_BRIGHT))
	if e.has("tuning"):
		_detail_box.add_child(_info_row("调谐度", "%d" % int(e.get("tuning", 0))))
	var power: Variant = e.get("power")
	if power is Dictionary:
		for pk: Variant in (power as Dictionary).keys():
			var label: String = str(POWER_KEY_LABELS.get(str(pk), str(pk)))
			_detail_box.add_child(_info_row(label, str((power as Dictionary)[pk])))


func _info_row(caption: String, value: String, value_color: Color = UiStyleBuilder.COL_CREAM) -> Control:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	var k := UiStyleBuilder.make_body_label(caption, 12, UiStyleBuilder.COL_MUTED)
	k.custom_minimum_size = Vector2(72.0, 0.0)
	row.add_child(k)
	var vlbl := UiStyleBuilder.make_body_label(value, 13, value_color)
	vlbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vlbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	row.add_child(vlbl)
	return row


func _refresh_milestones(ratio: float) -> void:
	if _milestone_box == null or not is_instance_valid(_milestone_box):
		return
	for ch in _milestone_box.get_children():
		ch.queue_free()
	for m: Variant in PetDexSystem.milestones():
		_milestone_box.add_child(_build_milestone_card(m as Dictionary, ratio))


func _build_milestone_card(m: Dictionary, ratio: float) -> Control:
	var mid: String = str(m.get("id", ""))
	var percent: int = int(m.get("percent", 0))
	var title: String = str(m.get("title", ""))
	var threshold: float = float(m.get("threshold", 1.0))
	var reward: Dictionary = (m.get("reward", {}) as Dictionary).duplicate()
	var st: String = milestone_state(mid, ratio, threshold, _claimed)

	var card := PanelContainer.new()
	card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 12, 10))
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 5)
	card.add_child(v)

	var head_row := HBoxContainer.new()
	head_row.add_theme_constant_override("separation", 6)
	v.add_child(head_row)
	head_row.add_child(UiStyleBuilder.make_title_label("%d%%" % percent, 15, UiStyleBuilder.COL_AMBER_BRIGHT if st != "locked" else UiStyleBuilder.COL_MUTED))
	var head_spacer := Control.new()
	head_spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_row.add_child(head_spacer)
	match st:
		"claimed":
			head_row.add_child(UiStyleBuilder.make_badge("已领取", Color(0.16, 0.34, 0.24, 0.9), UiStyleBuilder.COL_EMERALD, 11))
		"claimable":
			head_row.add_child(UiStyleBuilder.make_badge("可领取", Color(0.52, 0.34, 0.10, 0.95), UiStyleBuilder.COL_INK_DARK, 11))
		_:
			head_row.add_child(UiStyleBuilder.make_badge("未达成", UiStyleBuilder.COL_AMBER_KEY, UiStyleBuilder.COL_MUTED, 11))
	v.add_child(UiStyleBuilder.make_title_label(title, 13))

	var item_name: String = str(_reward_item_names.get(str(reward.get("item", "")), str(reward.get("item", ""))))
	var reward_lbl := UiStyleBuilder.make_body_label("XP %d · 碎片 %d · %s" % [int(reward.get("xp", 0)), int(reward.get("shards", 0)), item_name], 11, UiStyleBuilder.COL_SUBTEXT)
	reward_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(reward_lbl)

	if st == "claimable":
		var btn := UiStyleBuilder.make_amber_action_button("领取奖励", Vector2(0.0, 34.0))
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.pressed.connect(func() -> void:
			_try_claim(mid)
		)
		v.add_child(btn)
	else:
		var status_lbl := UiStyleBuilder.make_body_label("已收录档案奖励" if st == "claimed" else "继续收集伙伴以达成", 11, UiStyleBuilder.COL_MUTED)
		v.add_child(status_lbl)
	return card


func _try_claim(mid: String) -> void:
	if _claimed.has(mid):
		WorldState.toast_requested.emit("该档位奖励已领取过啦")
		return
	var reached_ids: Array[String] = PetDexSystem.milestones_reached(_current_ratio())
	if not reached_ids.has(mid):
		WorldState.toast_requested.emit("图鉴完成度尚未达到该档位")
		return
	var reward: Dictionary = PetDexSystem.reward_for_milestone(mid)
	var gain_xp: int = int(reward.get("xp", 0))
	var gain_shards: int = int(reward.get("shards", 0))
	WorldState.xp += gain_xp
	WorldState.shards += gain_shards
	_claimed[mid] = true
	_save_claims()
	var item_name: String = str(_reward_item_names.get(str(reward.get("item", "")), str(reward.get("item", ""))))
	WorldState.toast_requested.emit("🏆「%s」图鉴奖励已领取：+%d XP · +%d 碎片 · %s" % [str(reward.get("title", "")), gain_xp, gain_shards, item_name])
	WorldState.state_changed.emit()
	_refresh_all()


func _current_ratio() -> float:
	var ids: Array[String] = PetDexSystem.catalog_species_ids()
	var owned: Dictionary = WorldState.companions_owned
	var owned_count: int = 0
	for sid: String in ids:
		if owned.has(sid):
			owned_count += 1
	return PetDexSystem.completion(owned_count, ids.size())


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
