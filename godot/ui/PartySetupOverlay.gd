class_name PartySetupOverlay
extends Control
## 出战队伍与技能配置 overlay（青岚式「组队」环节）：
## - 6 个出战槽位：顺序即 battle_order，#1 为首发；点击/拖拽填入、互换、前移后移、移出
## - 每只宠物选 4 个携带技能：learnset_for 列表 + 技能卡（元素色/类别/威力/PP/先制度）
## - 性格（中文名 + up/down）、个体六维条（0..31 · /186）、等级与经验条、阶位星
## - 六维预览：雷达 + 条形，性格提升/弱化以颜色区分，个体影响可见
## - 进化预告（只提示不执行）；确认时写 WorldState.set_battle_order 并通过 party_saved
##   信号返回携带技能 Dictionary（WorldState 暂无承载字段，见报告）
##
## 设计规则：本文件是叶子——只引用 class_name 全局（UiStyleBuilder / PetGrowthSystem /
## PetSkillCatalog / PetCompanionKit）与 autoload 单例名（WorldState / GameData / SaveManager，
## 全部只在实例方法内引用），不 preload/load 任何其它 UI 脚本，引用图无环。

signal closed()
signal party_saved(result: Dictionary)

const CONFIG_PATH := "res://data/party_setup_ui.json"
const FALLBACK_MAX_SLOTS := 6
const FALLBACK_MAX_CARRY := 4


static var _cfg: Dictionary = {}
static var _cfg_loaded: bool = false


## 读取 party_setup_ui.json（缺失时整体回退到内置常量，headless/坏路径安全）。
static func _ensure_cfg() -> void:
	if _cfg_loaded:
		return
	_cfg_loaded = true
	var text: String = FileAccess.get_file_as_string(CONFIG_PATH)
	if text.is_empty():
		return
	var parsed: Variant = JSON.parse_string(text)
	if parsed is Dictionary:
		_cfg = parsed as Dictionary


## 点号路径取配置值，如 "titles.title"；缺失返回 fallback。
static func cfg_get(path: String, fallback: Variant) -> Variant:
	_ensure_cfg()
	var cur: Variant = _cfg
	for seg in path.split("."):
		if cur is Dictionary and (cur as Dictionary).has(str(seg)):
			cur = (cur as Dictionary).get(str(seg))
		else:
			return fallback
	return cur


static func cfg_text(path: String, fallback: String) -> String:
	var v: Variant = cfg_get(path, fallback)
	return str(v) if typeof(v) == TYPE_STRING else fallback


static func cfg_int(path: String, fallback: int) -> int:
	var v: Variant = cfg_get(path, fallback)
	if typeof(v) == TYPE_INT:
		return int(v)
	if typeof(v) == TYPE_FLOAT:
		return int(v)
	return fallback


static func max_slots() -> int:
	return clampi(cfg_int("max_slots", FALLBACK_MAX_SLOTS), 1, FALLBACK_MAX_SLOTS)


static func max_carry() -> int:
	return clampi(cfg_int("max_carry_moves", FALLBACK_MAX_CARRY), 1, FALLBACK_MAX_CARRY)


# ==============================================================================
# 静态纯逻辑（headless 可单测，不触碰 autoload）
# ==============================================================================


## 把任意原始顺序清洗成定长 6 槽数组：只保留已拥有、去重、截断，空位补 ""。
static func sanitize_slots(raw: Array, owned: Dictionary) -> Array:
	var cap: int = max_slots()
	var out: Array = []
	for v in raw:
		var s: String = str(v)
		if owned.has(s) and not out.has(s) and out.size() < cap:
			out.append(s)
	while out.size() < cap:
		out.append("")
	return out


## 候补列表：已拥有但不在槽位里的物种（保持 owned 的插入序）。
static func bench_ids(slots: Array, owned: Dictionary) -> Array:
	var out: Array = []
	for k in owned.keys():
		var s: String = str(k)
		if not slots.has(s):
			out.append(s)
	return out


## 携带技能开关（纯函数）：已选→移除；未满→追加；已满→拒绝。
static func toggle_move(selected: Array, move_id: String, max_carry_n: int) -> Dictionary:
	var next: Array = selected.duplicate()
	if next.has(move_id):
		next.erase(move_id)
		return {"ok": true, "selected": next, "removed": true, "reason": ""}
	if next.size() >= max_carry_n:
		return {"ok": false, "selected": next, "removed": false,
			"reason": "携带位已满（%d/%d），先取消一个技能" % [next.size(), max_carry_n]}
	next.append(move_id)
	return {"ok": true, "selected": next, "removed": false, "reason": ""}


## 性格说明行：「性格 固执 · 攻击↑ 特攻↓」。
static func nature_line(nature_id: String) -> String:
	if nature_id == "":
		return "性格 未显灵"
	var m: Dictionary = PetGrowthSystem.nature_multipliers(nature_id)
	var up_label: String = str(PetGrowthSystem.STAT_LABELS.get(str(m.get("up", "")), ""))
	var down_label: String = str(PetGrowthSystem.STAT_LABELS.get(str(m.get("down", "")), ""))
	var parts: PackedStringArray = []
	if up_label != "":
		parts.append("%s↑" % up_label)
	if down_label != "":
		parts.append("%s↓" % down_label)
	var tail: String = (" · ".join(parts)) if not parts.is_empty() else "均衡"
	return "性格 %s · %s" % [PetGrowthSystem.nature_name(nature_id), tail]


## 六维条颜色：性格提升=翡翠、弱化=珊瑚、其余=琥珀。
static func stat_color(stat_key: String, up_stat: String, down_stat: String) -> Color:
	if stat_key != "" and stat_key == up_stat:
		return UiStyleBuilder.COL_EMERALD
	if stat_key != "" and stat_key == down_stat:
		return UiStyleBuilder.COL_CORAL
	return UiStyleBuilder.COL_AMBER


## 技能卡第二行文本：类别 · 威力/效果 · PP · 先制/命中。
static func skill_info_text(move_id: String) -> String:
	var mv: Dictionary = PetSkillCatalog.get_move(move_id)
	var parts: PackedStringArray = []
	if PetSkillCatalog.is_status(move_id):
		parts.append("变化")
		var note: String = str(mv.get("note", ""))
		if note != "":
			parts.append(note)
	else:
		parts.append("进攻")
		var power: int = int(round(float(mv.get("power", 0.0))))
		var hits: int = PetSkillCatalog.move_hits(move_id)
		if hits > 1:
			parts.append("威力 %d×%d" % [power, hits])
		else:
			parts.append("威力 %d" % power)
	var pp: int = PetSkillCatalog.move_pp(move_id)
	parts.append("PP∞" if pp < 0 else "PP %d" % pp)
	var prio: int = PetSkillCatalog.move_priority(move_id)
	if prio != 0:
		parts.append("先制%+d" % prio)
	else:
		var acc: float = float(mv.get("accuracy", 1.0))
		if acc < 1.0:
			parts.append("命中 %d%%" % int(round(acc * 100.0)))
	return " · ".join(parts)


# ==============================================================================
# 内部控件：拖拽源按钮 / 槽位投放按钮 / 六维雷达
# ==============================================================================


## 候补条目按钮：拖拽源，payload 为物种 id。
class _BenchButton extends Button:
	var payload_id: String = ""

	func _get_drag_data(_at_position: Vector2) -> Variant:
		if payload_id == "":
			return null
		var preview := Label.new()
		preview.text = payload_id
		preview.add_theme_font_size_override("font_size", 13)
		set_drag_preview(preview)
		return {"kind": "party_pet", "species_id": payload_id, "from_slot": -1}


## 槽位按钮：既是投放目标（接住拖拽）， filled 时也是拖拽源（槽位互换）。
class _SlotButton extends Button:
	var slot_index: int = 0
	var payload_id: String = ""
	var payload_from_slot: int = -1
	var drop_handler: Callable = Callable()

	func _get_drag_data(_at_position: Vector2) -> Variant:
		if payload_id == "":
			return null
		var preview := Label.new()
		preview.text = payload_id
		preview.add_theme_font_size_override("font_size", 13)
		set_drag_preview(preview)
		return {"kind": "party_pet", "species_id": payload_id, "from_slot": payload_from_slot}

	func _can_drop_data(_at_position: Vector2, data: Variant) -> bool:
		return data is Dictionary and str((data as Dictionary).get("kind", "")) == "party_pet"

	func _drop_data(_at_position: Vector2, data: Variant) -> void:
		if drop_handler.is_valid() and data is Dictionary:
			drop_handler.call(slot_index, data as Dictionary)


## 六维雷达：hex 网格 + 数据多边形，颜色随 UiStyleBuilder 琥珀体系。
class _StatRadar extends Control:
	var stat_values: Dictionary = {}
	var stat_scales: Dictionary = {}

	func _hex_points(c: Vector2, r: float) -> PackedVector2Array:
		var pts := PackedVector2Array()
		for i in range(6):
			var ang: float = -PI * 0.5 + TAU * float(i) / 6.0
			pts.append(c + Vector2(cos(ang), sin(ang)) * r)
		return pts

	func _draw() -> void:
		var w: float = size.x
		var h: float = size.y
		if w < 12.0 or h < 12.0:
			return
		var c := Vector2(w * 0.5, h * 0.5)
		var radius: float = minf(w, h) * 0.32
		var amber: Color = UiStyleBuilder.COL_AMBER
		var bright: Color = UiStyleBuilder.COL_AMBER_BRIGHT
		for ring in range(1, 4):
			var ring_pts := _hex_points(c, radius * float(ring) / 3.0)
			draw_polyline(ring_pts, Color(amber.r, amber.g, amber.b, 0.20), 1.0, true)
		var axes := _hex_points(c, radius)
		for i in range(6):
			draw_line(c, axes[i], Color(amber.r, amber.g, amber.b, 0.16), 1.0)
		var data_pts := PackedVector2Array()
		for i in range(6):
			var key: String = str(PetGrowthSystem.STAT_KEYS[i])
			var v: float = float(stat_values.get(key, 0.0))
			var m: float = maxf(float(stat_scales.get(key, 1.0)), 1.0)
			var t: float = clampf(v / m, 0.0, 1.0)
			var ang: float = -PI * 0.5 + TAU * float(i) / 6.0
			data_pts.append(c + Vector2(cos(ang), sin(ang)) * radius * maxf(t, 0.05))
		draw_polygon(data_pts, PackedColorArray([Color(bright.r, bright.g, bright.b, 0.28)]))
		draw_polyline(data_pts, bright, 2.0, true)
		for p in data_pts:
			draw_circle(p, 2.5, bright)
		var font: Font = get_theme_default_font()
		var fs: int = 10
		var muted: Color = UiStyleBuilder.COL_MUTED
		for i in range(6):
			var key6: String = str(PetGrowthSystem.STAT_KEYS[i])
			var tag: String = str(PetGrowthSystem.STAT_TAGS.get(key6, key6))
			var dir: Vector2 = (axes[i] - c).normalized()
			var pos: Vector2 = c + dir * (radius + 15.0)
			var sz := font.get_string_size(tag, HORIZONTAL_ALIGNMENT_LEFT, -1, fs)
			draw_string(font, pos - sz * 0.5, tag, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, muted)


# ==============================================================================
# 实例状态
# ==============================================================================

var _slots: Array = ["", "", "", "", "", ""]
var _loadouts: Dictionary = {}
var _selected_slot: int = 0

var _entrance_tween: Tween = null
var _backdrop: ColorRect
var _modal_panel: PanelContainer
var _summary_lbl: Label
var _party_hint_lbl: Label
var _party_slots_row: HBoxContainer
var _bench_box: VBoxContainer
var _detail_host: VBoxContainer
var _hint_lbl: Label


func _ready() -> void:
	name = "PartySetupOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()
	WorldState.state_changed.connect(func() -> void:
		if visible:
			_refresh_all()
	)
	WorldState.party_updated.connect(func(_ord: Array) -> void:
		if visible:
			_refresh_slots()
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
		close_setup()
		get_viewport().set_input_as_handled()


# ==============================================================================
# 打开 / 关闭 / 结果
# ==============================================================================


## 打开编队界面。focus_species_id 非空且已入队时优先选中其槽位；
## initial_loadouts 可携带既有配置 {species_id: [move_id, ...]}；为空时默认
## 从 WorldState.companion_loadouts（存档字段）恢复。恢复值一律按当前可学
## 技能表校验，缺省为每只已入队宠物自动预填可学技能前 4 个。
func open_setup(focus_species_id: String = "", initial_loadouts: Dictionary = {}) -> void:
	var source_loadouts: Dictionary = initial_loadouts
	if source_loadouts.is_empty():
		var saved: Variant = WorldState.get("companion_loadouts")
		if saved is Dictionary:
			source_loadouts = saved as Dictionary
	_slots = sanitize_slots(WorldState.battle_order, WorldState.companions_owned)
	_loadouts = {}
	for v in _slots:
		var sid: String = str(v)
		if sid == "":
			continue
		var rank: int = maxi(1, int(WorldState.companions_owned.get(sid, 1)))
		var allowed: Array = PetGrowthSystem.learnset_for(sid, WorldState.get_companion_level(sid), rank)
		var keep: Array = []
		if source_loadouts.has(sid) and (source_loadouts[sid] is Array):
			for mv_v in (source_loadouts[sid] as Array):
				var m: String = str(mv_v)
				if allowed.has(m) and not keep.has(m) and keep.size() < max_carry():
					keep.append(m)
		if keep.is_empty():
			for mv2_v in allowed:
				if keep.size() >= max_carry():
					break
				keep.append(str(mv2_v))
		if not keep.is_empty():
			_loadouts[sid] = keep
	_selected_slot = 0
	for i in range(_slots.size()):
		if str(_slots[i]) != "":
			_selected_slot = i
			break
	if focus_species_id != "" and _slots.has(focus_species_id):
		_selected_slot = _slots.find(focus_species_id)
	visible = true
	WorldState.ui_modal_open = true
	_flash_hint(cfg_text("hints.idle", "点击槽位查看详情并配置携带技能；左侧点击或拖拽伙伴加入编队"))
	_refresh_all()
	_play_entrance()


func close_setup() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


## 当前配置结果：order（出战顺序）+ loadouts（每只携带技能）+ carry_counts。
## WorldState 暂无携带技能字段，调用方经 party_saved 信号或本方法取回并自行落库。
func get_result() -> Dictionary:
	var order: Array = []
	for v in _slots:
		var s: String = str(v)
		if s != "" and not order.has(s):
			order.append(s)
	var loadouts: Dictionary = {}
	for k in _loadouts.keys():
		var sid: String = str(k)
		var v: Variant = _loadouts.get(k)
		loadouts[sid] = (v as Array).duplicate() if (v is Array) else []
	var carry_counts: Dictionary = {}
	for sid in order:
		var lst: Array = loadouts.get(str(sid), []) as Array
		carry_counts[str(sid)] = lst.size()
	return {"order": order, "loadouts": loadouts, "carry_counts": carry_counts}


# ==============================================================================
# 数据收集
# ==============================================================================


## 单只宠物的完整档案：等级/经验/阶位/个体/性格/六维/可学技能/进化预告。
func _collect_pet_info(species_id: String) -> Dictionary:
	var seed_val: int = WorldState.get_companion_seed(species_id)
	var level: int = WorldState.get_companion_level(species_id)
	var rank: int = maxi(1, int(WorldState.companions_owned.get(species_id, 1)))
	var xp: int = maxi(0, int(WorldState.companion_xp.get(species_id, 0)))
	var individual: Dictionary = PetGrowthSystem.individual_for(species_id, seed_val)
	var ivs: Dictionary = {}
	var ind_ivs: Variant = individual.get("ivs", null)
	if ind_ivs is Dictionary:
		ivs = ind_ivs as Dictionary
	var nature: String = str(individual.get("nature", ""))
	var stats: Dictionary = PetGrowthSystem.compute_stats(species_id, level, ivs, nature, rank)
	var learnset: Array = PetGrowthSystem.learnset_for(species_id, level, rank)
	var evo: String = PetCompanionKit.evolution_target(species_id, level, rank,
		{"level": level, "rank": rank, "ivs": ivs})
	var sp_def: Dictionary = GameData.get_companion(species_id)
	return {
		"species_id": species_id,
		"name": str(sp_def.get("name", species_id)),
		"seed": seed_val,
		"level": level,
		"rank": rank,
		"xp": xp,
		"ivs": ivs,
		"nature": nature,
		"stats": stats,
		"learnset": learnset,
		"element": PetGrowthSystem.element_of(species_id),
		"evolution_target": evo,
	}


func _species_name(species_id: String) -> String:
	var sp: Dictionary = GameData.get_companion(species_id)
	return str(sp.get("name", species_id))


func _selected_species() -> String:
	if _selected_slot < 0 or _selected_slot >= _slots.size():
		return ""
	var sid: String = str(_slots[_selected_slot])
	return "" if sid == "" else sid


func _selected_moves(species_id: String) -> Array:
	var v: Variant = _loadouts.get(species_id, null)
	if v is Array:
		return (v as Array).duplicate()
	return []


## 全体在队宠物的六维逐维最大值（雷达与条形共用标尺，跨宠物可比）。
func _stat_scales() -> Dictionary:
	var scales: Dictionary = {}
	for k in PetGrowthSystem.STAT_KEYS:
		scales[str(k)] = 1.0
	for v in _slots:
		var sid: String = str(v)
		if sid == "":
			continue
		var stats: Dictionary = _collect_pet_info(sid).get("stats", {}) as Dictionary
		for k in PetGrowthSystem.STAT_KEYS:
			var key: String = str(k)
			var val: float = float(stats.get(key, 0.0))
			if val > float(scales.get(key, 1.0)):
				scales[key] = val
	return scales


# ==============================================================================
# UI 构建（琥珀透明悬浮风格，对齐 CompanionRosterOverlay / SkillTreeOverlay）
# ==============================================================================


func _build_ui() -> void:
	_backdrop = UiStyleBuilder.make_amber_backdrop()
	_backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	_backdrop.gui_input.connect(_on_backdrop_input)
	add_child(_backdrop)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	margin.add_theme_constant_override("margin_left", 34)
	margin.add_theme_constant_override("margin_right", 34)
	margin.add_theme_constant_override("margin_top", 18)
	margin.add_theme_constant_override("margin_bottom", 18)
	add_child(margin)

	_modal_panel = PanelContainer.new()
	_modal_panel.mouse_filter = Control.MOUSE_FILTER_STOP
	_modal_panel.custom_minimum_size = Vector2(1120.0, 560.0)
	var outer_sb := UiStyleBuilder.make_amber_modal_style(24, 16, 12)
	_modal_panel.add_theme_stylebox_override("panel", outer_sb)
	_modal_panel.resized.connect(func() -> void:
		if _modal_panel != null:
			_modal_panel.pivot_offset = _modal_panel.size * 0.5)
	margin.add_child(_modal_panel)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 9)
	_modal_panel.add_child(root)

	# --- Header ---
	var hdr_wrap := PanelContainer.new()
	hdr_wrap.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_header_style(14, 14, 8))
	root.add_child(hdr_wrap)
	var hdr := HBoxContainer.new()
	hdr.add_theme_constant_override("separation", 12)
	hdr_wrap.add_child(hdr)
	var title_col := VBoxContainer.new()
	title_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_col.add_theme_constant_override("separation", 1)
	hdr.add_child(UiStyleBuilder.menu_icon("swap",46.0))
	hdr.add_child(title_col)
	title_col.add_child(UiStyleBuilder.make_body_label(
		cfg_text("titles.kicker", "晴岚物语 · 战前准备"), 11, UiStyleBuilder.COL_MUTED))
	title_col.add_child(UiStyleBuilder.make_title_label(
		cfg_text("titles.title", "出战编队与技能配置"), 19, UiStyleBuilder.COL_AMBER_BRIGHT))
	_summary_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	title_col.add_child(_summary_lbl)
	var close_btn := UiStyleBuilder.make_circle_close_button(38.0)
	close_btn.tooltip_text = "取消并关闭（Esc 或点击遮罩）"
	close_btn.pressed.connect(close_setup)
	hdr.add_child(close_btn)
	root.add_child(UiStyleBuilder.make_amber_divider(1))

	# --- 6 槽出战编队条 ---
	var party_card := PanelContainer.new()
	party_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(15, 12, 8))
	root.add_child(party_card)
	var party_v := VBoxContainer.new()
	party_v.add_theme_constant_override("separation", 6)
	party_card.add_child(party_v)
	var party_hdr := HBoxContainer.new()
	party_hdr.add_theme_constant_override("separation", 10)
	party_v.add_child(party_hdr)
	party_hdr.add_child(UiStyleBuilder.make_title_label(
		cfg_text("titles.party_bar", "出战 6 槽（顺序即出战顺序，#1 为首发）"), 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	_party_hint_lbl = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_TEAL)
	_party_hint_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_party_hint_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_party_hint_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	party_hdr.add_child(_party_hint_lbl)
	_party_slots_row = HBoxContainer.new()
	_party_slots_row.add_theme_constant_override("separation", 8)
	party_v.add_child(_party_slots_row)

	# --- 主体：左候补 / 右详情 ---
	var split := HBoxContainer.new()
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.add_theme_constant_override("separation", 12)
	root.add_child(split)

	var bench_card := PanelContainer.new()
	bench_card.custom_minimum_size = Vector2(230.0, 0.0)
	bench_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(15, 10, 9))
	split.add_child(bench_card)
	var bench_v := VBoxContainer.new()
	bench_v.add_theme_constant_override("separation", 6)
	bench_card.add_child(bench_v)
	var bench_hdr := VBoxContainer.new()
	bench_hdr.add_theme_constant_override("separation", 1)
	bench_v.add_child(bench_hdr)
	bench_hdr.add_child(UiStyleBuilder.make_title_label(
		cfg_text("titles.bench", "候补伙伴"), 13, UiStyleBuilder.COL_AMBER_BRIGHT))
	bench_hdr.add_child(UiStyleBuilder.make_body_label("点击或拖拽徽章入槽", 10, UiStyleBuilder.COL_MUTED))
	var bench_scroll := ScrollContainer.new()
	bench_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bench_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	bench_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	bench_v.add_child(bench_scroll)
	_bench_box = VBoxContainer.new()
	_bench_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_bench_box.add_theme_constant_override("separation", 6)
	bench_scroll.add_child(_bench_box)

	var detail_card := PanelContainer.new()
	detail_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	detail_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(16, 14, 11))
	split.add_child(detail_card)
	var detail_scroll := ScrollContainer.new()
	detail_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	detail_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	detail_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	detail_card.add_child(detail_scroll)
	_detail_host = VBoxContainer.new()
	_detail_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_detail_host.add_theme_constant_override("separation", 8)
	detail_scroll.add_child(_detail_host)

	# --- Footer ---
	root.add_child(UiStyleBuilder.make_amber_divider(1))
	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 10)
	root.add_child(foot)
	_hint_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	_hint_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	foot.add_child(_hint_lbl)
	var btn_auto := UiStyleBuilder.make_amber_pill_button(
		cfg_text("auto.button", "✦ 自动推荐"), Vector2(110.0, 38.0), UiStyleBuilder.COL_EMERALD)
	btn_auto.tooltip_text = cfg_text("auto.note", "")
	UiStyleBuilder.attach_button_feedback(btn_auto)
	btn_auto.pressed.connect(_auto_recommend)
	foot.add_child(btn_auto)
	var btn_clear := UiStyleBuilder.make_amber_pill_button(
		cfg_text("clear.button", "清空编队"), Vector2(96.0, 38.0))
	UiStyleBuilder.attach_button_feedback(btn_clear)
	btn_clear.pressed.connect(_clear_party)
	foot.add_child(btn_clear)
	var btn_cancel := UiStyleBuilder.make_amber_pill_button(
		cfg_text("cancel.button", "取消"), Vector2(72.0, 38.0))
	UiStyleBuilder.attach_button_feedback(btn_cancel)
	btn_cancel.pressed.connect(close_setup)
	foot.add_child(btn_cancel)
	var btn_confirm := UiStyleBuilder.make_amber_action_button(
		cfg_text("confirm.button", "确认出战"), Vector2(150.0, 42.0))
	UiStyleBuilder.attach_button_feedback(btn_confirm)
	btn_confirm.pressed.connect(_on_confirm)
	foot.add_child(btn_confirm)


func _on_backdrop_input(ev: InputEvent) -> void:
	if not visible:
		return
	if (ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed
			and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT) \
			or (ev is InputEventScreenTouch and (ev as InputEventScreenTouch).pressed):
		close_setup()
		if _backdrop != null and is_instance_valid(_backdrop):
			_backdrop.accept_event()


## 让子控件填满父 Button 的客户区（子控件必须 IGNORE 鼠标，点击才落到 Button）。
func _fill_button_area(btn: Button, child: Control,
		pad_left: float, pad_top: float, pad_right: float, pad_bottom: float) -> void:
	child.mouse_filter = Control.MOUSE_FILTER_IGNORE
	child.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	child.offset_left = pad_left
	child.offset_top = pad_top
	child.offset_right = -pad_right
	child.offset_bottom = -pad_bottom
	btn.add_child(child)


func _play_entrance() -> void:
	if _modal_panel == null or not is_inside_tree():
		return
	if _entrance_tween != null and _entrance_tween.is_valid():
		_entrance_tween.kill()
	_modal_panel.pivot_offset = _modal_panel.size * 0.5
	_modal_panel.scale = Vector2(0.96, 0.96)
	_modal_panel.modulate = Color(1.0, 1.0, 1.0, 0.0)
	_entrance_tween = create_tween().set_parallel(true)
	_entrance_tween.tween_property(_modal_panel, "scale", Vector2.ONE, 0.18) \
		.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_entrance_tween.tween_property(_modal_panel, "modulate:a", 1.0, 0.16) \
		.set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)


# ==============================================================================
# 刷新
# ==============================================================================


func _refresh_all() -> void:
	_refresh_summary()
	_refresh_slots()
	_refresh_bench()
	_refresh_detail()


func _refresh_summary() -> void:
	if _summary_lbl == null:
		return
	var placed: int = 0
	for v in _slots:
		if str(v) != "":
			placed += 1
	var carry_total: int = 0
	for v in _loadouts.values():
		if v is Array:
			carry_total += (v as Array).size()
	_summary_lbl.text = "已结缘 %d 种 · 编队 %d/%d · 携带技能合计 %d" % [
		WorldState.companions_owned.size(), placed, max_slots(), carry_total]


func _refresh_slots() -> void:
	if _party_slots_row == null:
		return
	for ch in _party_slots_row.get_children():
		ch.queue_free()
	var cap: int = max_slots()
	for i in range(cap):
		var sid: String = str(_slots[i]) if i < _slots.size() else ""
		var btn := _SlotButton.new()
		btn.slot_index = i
		btn.drop_handler = _on_slot_dropped
		btn.focus_mode = Control.FOCUS_NONE
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.custom_minimum_size = Vector2(0.0, 128.0)
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		UiStyleBuilder.attach_button_feedback(btn, 1.02, 0.97)
		btn.pressed.connect(_on_slot_pressed.bind(i))
		_party_slots_row.add_child(btn)
		if sid == "":
			_decorate_empty_slot(btn, i)
		else:
			_decorate_pet_slot(btn, i, sid)


func _decorate_empty_slot(btn: _SlotButton, i: int) -> void:
	var vb := VBoxContainer.new()
	vb.alignment = BoxContainer.ALIGNMENT_CENTER
	vb.add_theme_constant_override("separation", 3)
	_fill_button_area(btn, vb, 6.0, 8.0, 6.0, 8.0)
	var num := UiStyleBuilder.make_title_label("#%d" % (i + 1), 15, UiStyleBuilder.COL_MUTED)
	num.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	vb.add_child(num)
	var hint := UiStyleBuilder.make_body_label("空位", 12, UiStyleBuilder.COL_MUTED)
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	vb.add_child(hint)
	var sub := UiStyleBuilder.make_body_label("点击填入 / 拖入", 10, Color(UiStyleBuilder.COL_MUTED.r, UiStyleBuilder.COL_MUTED.g, UiStyleBuilder.COL_MUTED.b, 0.7))
	sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	vb.add_child(sub)
	btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style(
		Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.50), Color(1.0, 0.80, 0.50, 0.24), 12, 1, 8, 4))
	btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(
		UiStyleBuilder.COL_AMBER_KEY_HOVER, UiStyleBuilder.COL_AMBER_BORDER, 12, 1, 8, 4))
	btn.add_theme_stylebox_override("pressed", UiStyleBuilder.make_button_style(
		Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.82), UiStyleBuilder.COL_AMBER_BRIGHT, 12, 1, 8, 4))
	btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	btn.add_theme_color_override("font_color", UiStyleBuilder.COL_MUTED)


func _decorate_pet_slot(btn: _SlotButton, i: int, sid: String) -> void:
	var info: Dictionary = _collect_pet_info(sid)
	var elem: String = str(info.get("element", ""))
	var ecol: Color = UiStyleBuilder.get_element_color(elem)
	var rank: int = int(info.get("rank", 1))
	var level: int = int(info.get("level", 1))
	var carry_n: int = _selected_moves(sid).size()
	btn.payload_id = sid
	btn.payload_from_slot = i
	btn.tooltip_text = "%s · Lv.%d · %s" % [_species_name(sid), level, nature_line(str(info.get("nature", "")))]

	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 3)
	_fill_button_area(btn, vb, 8.0, 7.0, 8.0, 6.0)

	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 6)
	vb.add_child(top)
	var emblem := UiStyleBuilder.menu_icon(sid+"_portrait", 70.0)
	emblem.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top.add_child(emblem)
	var tv := VBoxContainer.new()
	tv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tv.add_theme_constant_override("separation", 1)
	top.add_child(tv)
	tv.alignment = BoxContainer.ALIGNMENT_CENTER
	var name_lbl := UiStyleBuilder.make_title_label(_species_name(sid), 15, UiStyleBuilder.COL_CREAM)
	name_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	tv.add_child(name_lbl)
	var meta := UiStyleBuilder.make_body_label("Lv.%d · %s" % [level, UiStyleBuilder.get_rank_stars(rank)], 10, UiStyleBuilder.COL_SUBTEXT)
	meta.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	tv.add_child(meta)

	var mid := HBoxContainer.new()
	mid.add_theme_constant_override("separation", 6)
	vb.add_child(mid)
	var elem_lbl := UiStyleBuilder.make_body_label(UiStyleBuilder.get_element_name(elem), 13, ecol)
	mid.add_child(elem_lbl)
	var carry_lbl := UiStyleBuilder.make_body_label(
		"携带 %d/%d" % [carry_n, max_carry()], 13,
		UiStyleBuilder.COL_EMERALD if carry_n >= max_carry() else UiStyleBuilder.COL_CORAL)
	carry_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	carry_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	mid.add_child(carry_lbl)

	var selected: bool = (_selected_slot == i)
	UiStyleBuilder.apply_button_states(btn, false, ecol, 12, 8, 4)
	if selected:
		btn.add_theme_stylebox_override("normal",UiStyleBuilder.make_button_style(Color("255a78"),UiStyleBuilder.COL_AMBER_BRIGHT,12,2,8,4))


func _refresh_bench() -> void:
	if _bench_box == null:
		return
	for ch in _bench_box.get_children():
		ch.queue_free()
	var owned: Dictionary = WorldState.companions_owned
	var ids: Array = bench_ids(_slots, owned)
	if ids.is_empty():
		var empty_lbl := UiStyleBuilder.make_body_label("暂无候补：前往栖地/秘境结缘新伙伴", 11, UiStyleBuilder.COL_MUTED)
		empty_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_bench_box.add_child(empty_lbl)
		return
	for v in ids:
		var sid: String = str(v)
		var info: Dictionary = _collect_pet_info(sid)
		var elem: String = str(info.get("element", ""))
		var btn := _BenchButton.new()
		btn.payload_id = sid
		btn.focus_mode = Control.FOCUS_NONE
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.custom_minimum_size = Vector2(0.0, 52.0)
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		UiStyleBuilder.attach_button_feedback(btn, 1.03, 0.96)
		btn.pressed.connect(_on_bench_pressed.bind(sid))

		var vb := HBoxContainer.new()
		vb.add_theme_constant_override("separation", 7)
		_fill_button_area(btn, vb, 7.0, 5.0, 7.0, 5.0)
		var emblem := UiStyleBuilder.menu_icon(sid+"_portrait", 42.0)
		emblem.mouse_filter = Control.MOUSE_FILTER_IGNORE
		vb.add_child(emblem)
		var tv := VBoxContainer.new()
		tv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tv.add_theme_constant_override("separation", 1)
		vb.add_child(tv)
		var name_lbl := UiStyleBuilder.make_body_label(_species_name(sid), 12, UiStyleBuilder.COL_CREAM)
		name_lbl.add_theme_font_override("font", UiStyleBuilder.make_cjk_font(700))
		tv.add_child(name_lbl)
		var meta := UiStyleBuilder.make_body_label(
			"Lv.%d · %s" % [int(info.get("level", 1)), UiStyleBuilder.get_rank_stars(int(info.get("rank", 1)))],
			10, UiStyleBuilder.COL_SUBTEXT)
		tv.add_child(meta)
		UiStyleBuilder.apply_button_states(btn, false, UiStyleBuilder.COL_AMBER_BORDER, 12, 7, 4)
		_bench_box.add_child(btn)


func _refresh_detail() -> void:
	if _detail_host == null:
		return
	for ch in _detail_host.get_children():
		ch.queue_free()
	var sid: String = _selected_species()
	if sid == "":
		_build_detail_placeholder()
		return
	if not WorldState.companions_owned.has(sid):
		_build_detail_placeholder()
		return
	var info: Dictionary = _collect_pet_info(sid)
	_build_detail_body(sid, info)


func _build_detail_placeholder() -> void:
	var spacer_top := Control.new()
	spacer_top.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_detail_host.add_child(spacer_top)
	var hint := UiStyleBuilder.make_title_label(cfg_text("titles.detail_empty", "空槽位"), 15, UiStyleBuilder.COL_MUTED)
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_detail_host.add_child(hint)
	var sub := UiStyleBuilder.make_body_label(cfg_text("hints.no_pet_in_slot", "此槽位为空：从左侧候补点击或拖入伙伴"), 12, UiStyleBuilder.COL_MUTED)
	sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_detail_host.add_child(sub)
	var spacer_bot := Control.new()
	spacer_bot.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_detail_host.add_child(spacer_bot)


## 槽位操作按钮行：前移 / 后移 / 移出编队。
func _build_detail_ops(sid: String) -> void:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	_detail_host.add_child(row)
	var idx: int = _slots.find(sid)
	var btn_left := UiStyleBuilder.make_amber_pill_button("← 前移", Vector2(70.0, 30.0))
	btn_left.disabled = idx <= 0
	btn_left.pressed.connect(_move_selected.bind(-1))
	row.add_child(btn_left)
	var btn_right := UiStyleBuilder.make_amber_pill_button("后移 →", Vector2(70.0, 30.0))
	btn_right.disabled = idx < 0 or idx >= _slots.size() - 1
	btn_right.pressed.connect(_move_selected.bind(1))
	row.add_child(btn_right)
	var btn_remove := UiStyleBuilder.make_amber_pill_button("移出编队", Vector2(84.0, 30.0), UiStyleBuilder.COL_CORAL)
	btn_remove.pressed.connect(_remove_selected)
	row.add_child(btn_remove)


## 个体值区：六维细条（0..31）+ 总和 /186。
func _build_iv_section(info: Dictionary) -> void:
	_detail_host.add_child(UiStyleBuilder.make_title_label(
		cfg_text("titles.ivs_header", "个体值（0..31）"), 12, UiStyleBuilder.COL_AMBER))
	var ivs: Dictionary = info.get("ivs", {}) as Dictionary
	var iv_max: int = cfg_int("iv_max", 31)
	var iv_sum: int = 0
	for k in PetGrowthSystem.STAT_KEYS:
		var key: String = str(k)
		var v: int = clampi(int(ivs.get(key, 0)), 0, iv_max)
		iv_sum += v
		_detail_host.add_child(_stat_row(
			str(PetGrowthSystem.STAT_LABELS.get(key, key)), float(v), float(iv_max),
			UiStyleBuilder.COL_TEAL, "%d" % v))
	var total_max: int = cfg_int("iv_total_max", 186)
	var total_lbl := UiStyleBuilder.make_body_label("个体总和 %d / %d" % [iv_sum, total_max], 11, UiStyleBuilder.COL_AMBER_BRIGHT)
	_detail_host.add_child(total_lbl)


## 六维预览区：雷达 + 条形（性格 up/down 以颜色区分）。
func _build_stats_section(info: Dictionary) -> void:
	_detail_host.add_child(UiStyleBuilder.make_title_label(
		cfg_text("titles.stats_header", "六维预览（性格与个体的影响）"), 12, UiStyleBuilder.COL_AMBER))
	var nature: String = str(info.get("nature", ""))
	var m: Dictionary = PetGrowthSystem.nature_multipliers(nature)
	var up_stat: String = str(m.get("up", ""))
	var down_stat: String = str(m.get("down", ""))
	var stats: Dictionary = info.get("stats", {}) as Dictionary
	var scales: Dictionary = _stat_scales()

	var hbox := HBoxContainer.new()
	hbox.add_theme_constant_override("separation", 14)
	_detail_host.add_child(hbox)

	var radar := _StatRadar.new()
	radar.custom_minimum_size = Vector2(170.0, 170.0)
	radar.stat_values = stats.duplicate(true)
	radar.stat_scales = scales.duplicate(true)
	radar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hbox.add_child(radar)

	var bars := VBoxContainer.new()
	bars.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bars.add_theme_constant_override("separation", 5)
	hbox.add_child(bars)
	for k in PetGrowthSystem.STAT_KEYS:
		var key: String = str(k)
		var v: float = float(stats.get(key, 0.0))
		var scale_v: float = maxf(float(scales.get(key, 1.0)), 1.0)
		var fill: Color = stat_color(key, up_stat, down_stat)
		bars.add_child(_stat_row(
			str(PetGrowthSystem.STAT_LABELS.get(key, key)), v, scale_v, fill, "%d" % int(round(v))))
	var legend := UiStyleBuilder.make_body_label("■ 提升　■ 弱化　（标尺=队伍内同维最大值）", 10, UiStyleBuilder.COL_MUTED)
	bars.add_child(legend)


## 一行「标签 + 细条 + 数值」。
func _stat_row(label_text: String, value: float, max_v: float, fill: Color, value_text: String) -> Control:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	var lbl := UiStyleBuilder.make_body_label(label_text, 11, UiStyleBuilder.COL_SUBTEXT)
	lbl.custom_minimum_size = Vector2(34.0, 0.0)
	row.add_child(lbl)
	var bar := UiStyleBuilder.make_progress_bar(fill, UiStyleBuilder.COL_AMBER_SUNKEN, 9.0)
	bar.max_value = maxf(max_v, 1.0)
	bar.value = value
	bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bar.show_percentage = false
	row.add_child(bar)
	var val := UiStyleBuilder.make_body_label(value_text, 11, UiStyleBuilder.COL_CREAM)
	val.custom_minimum_size = Vector2(36.0, 0.0)
	val.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	row.add_child(val)
	return row


## 技能携带区：计数器 + 双列技能卡网格。
func _build_skills_section(sid: String, info: Dictionary) -> void:
	var carry_n: int = _selected_moves(sid).size()
	var mc: int = max_carry()
	var hdr := HBoxContainer.new()
	hdr.add_theme_constant_override("separation", 8)
	_detail_host.add_child(hdr)
	hdr.add_child(UiStyleBuilder.make_title_label(
		cfg_text("titles.skills_header", "携带技能（选 4 个）").replace("4", str(mc)), 12, UiStyleBuilder.COL_AMBER))
	var counter := UiStyleBuilder.make_body_label(
		"%d/%d · %s" % [carry_n, mc, cfg_text("hints.carry_full", "点击已携带可取消") if carry_n >= mc
			else cfg_text("hints.carry_pick", "还可再选 {n} 个").replace("{n}", str(mc - carry_n))],
		11, UiStyleBuilder.COL_EMERALD if carry_n >= mc else UiStyleBuilder.COL_TEAL)
	counter.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	counter.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	hdr.add_child(counter)

	var learnset: Array = info.get("learnset", []) as Array
	if learnset.is_empty():
		var none := UiStyleBuilder.make_body_label("该等级暂无可学技能", 11, UiStyleBuilder.COL_MUTED)
		_detail_host.add_child(none)
		return
	var selected: Array = _selected_moves(sid)
	var grid := GridContainer.new()
	grid.columns = 2
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", 8)
	grid.add_theme_constant_override("v_separation", 6)
	_detail_host.add_child(grid)
	var carry_full: bool = selected.size() >= mc
	for mv in learnset:
		var mid: String = str(mv)
		if not PetSkillCatalog.has_move(mid):
			continue
		grid.add_child(_build_skill_card(mid, selected.has(mid), carry_full))


func _build_skill_card(move_id: String, selected: bool, carry_full: bool) -> Button:
	var card := Button.new()
	card.text = ""
	card.focus_mode = Control.FOCUS_NONE
	card.custom_minimum_size = Vector2(0.0, 56.0)
	card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 2)
	_fill_button_area(card, vb, 9.0, 6.0, 9.0, 5.0)
	var l1 := HBoxContainer.new()
	l1.add_theme_constant_override("separation", 6)
	vb.add_child(l1)
	var dot_color: Color = UiStyleBuilder.get_element_color(PetSkillCatalog.move_element(move_id))
	var dot := UiStyleBuilder.make_body_label("●", 11, dot_color)
	l1.add_child(dot)
	# 选中态是亮金底，子标签自带显式颜色不会跟随按钮字体色 → 选中时换深墨色。
	var name_lbl := UiStyleBuilder.make_title_label(
		("✓ " if selected else "") + PetSkillCatalog.move_name(move_id), 12,
		UiStyleBuilder.COL_INK_DARK if selected else UiStyleBuilder.COL_CREAM)
	name_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	name_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	l1.add_child(name_lbl)
	var l2 := UiStyleBuilder.make_body_label(skill_info_text(move_id), 10,
		Color(0.30, 0.18, 0.09, 0.95) if selected else UiStyleBuilder.COL_SUBTEXT)
	l2.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	vb.add_child(l2)
	if selected:
		UiStyleBuilder.apply_button_states(card, true, UiStyleBuilder.COL_AMBER_TOP_GLOW, 12, 8, 4)
	else:
		UiStyleBuilder.apply_button_states(card, false, UiStyleBuilder.COL_AMBER_BORDER, 12, 8, 4)
		card.disabled = carry_full
		# disabled 字体色不影响显式颜色的子标签 → 手动压暗整卡表示不可选。
		if carry_full:
			card.modulate = Color(1.0, 1.0, 1.0, 0.45)
	UiStyleBuilder.attach_button_feedback(card, 1.03, 0.96)
	card.pressed.connect(_on_skill_pressed.bind(move_id))
	return card


## 详情主体：头像/徽章 → 经验条 → 性格 → 槽位操作 → 个体 → 六维 → 进化预告 → 技能。
func _build_detail_body(sid: String, info: Dictionary) -> void:
	var elem: String = str(info.get("element", ""))
	var ecol: Color = UiStyleBuilder.get_element_color(elem)
	var rank: int = int(info.get("rank", 1))
	var level: int = int(info.get("level", 1))
	var xp: int = int(info.get("xp", 0))

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 12)
	_detail_host.add_child(head)
	var emblem := UiStyleBuilder.menu_icon(sid+"_portrait", 60.0)
	head.add_child(emblem)
	var hv := VBoxContainer.new()
	hv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hv.add_theme_constant_override("separation", 3)
	head.add_child(hv)
	hv.add_child(UiStyleBuilder.make_title_label(_species_name(sid), 18, UiStyleBuilder.COL_AMBER_BRIGHT))
	var badges := HBoxContainer.new()
	badges.add_theme_constant_override("separation", 6)
	hv.add_child(badges)
	badges.add_child(UiStyleBuilder.make_badge(
		UiStyleBuilder.get_element_name(elem), Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.85), ecol, 11))
	badges.add_child(UiStyleBuilder.make_badge(
		"阶位 %s" % UiStyleBuilder.get_rank_stars(rank), UiStyleBuilder.COL_AMBER_KEY, UiStyleBuilder.COL_AMBER_BRIGHT, 11))
	badges.add_child(UiStyleBuilder.make_badge(
		"Lv.%d" % level, Color(0.20, 0.26, 0.22, 0.85), UiStyleBuilder.COL_TEAL, 11))

	var xp_row := HBoxContainer.new()
	xp_row.add_theme_constant_override("separation", 8)
	_detail_host.add_child(xp_row)
	var xp_lbl := UiStyleBuilder.make_body_label("经验", 11, UiStyleBuilder.COL_SUBTEXT)
	xp_row.add_child(xp_lbl)
	var xp_bar := UiStyleBuilder.make_progress_bar(UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_AMBER_SUNKEN, 10.0)
	xp_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	xp_bar.show_percentage = false
	var need: int = 0
	if level < PetGrowthSystem.max_level():
		need = PetGrowthSystem.xp_to_level(level)
	if need <= 0:
		xp_bar.max_value = 1.0
		xp_bar.value = 1.0
		xp_row.add_child(xp_bar)
		var max_lbl := UiStyleBuilder.make_body_label("MAX", 11, UiStyleBuilder.COL_AMBER_BRIGHT)
		xp_row.add_child(max_lbl)
	else:
		xp_bar.max_value = float(need)
		xp_bar.value = float(clampi(xp, 0, need))
		xp_row.add_child(xp_bar)
		var xp_val := UiStyleBuilder.make_body_label("%d/%d" % [clampi(xp, 0, need), need], 11, UiStyleBuilder.COL_CREAM)
		xp_row.add_child(xp_val)

	var nature_lbl := UiStyleBuilder.make_body_label(nature_line(str(info.get("nature", ""))), 12, UiStyleBuilder.COL_AMBER_BRIGHT)
	_detail_host.add_child(nature_lbl)

	_build_detail_ops(sid)
	_detail_host.add_child(UiStyleBuilder.make_amber_divider(0))
	_build_iv_section(info)
	_detail_host.add_child(UiStyleBuilder.make_amber_divider(0))
	_build_stats_section(info)

	var evo: String = str(info.get("evolution_target", ""))
	if evo != "":
		var evo_lbl := UiStyleBuilder.make_body_label(
			"✦ %s%s%s" % [
				cfg_text("evolution_prefix", "可进化 → "),
				_species_name(evo),
				cfg_text("evolution_suffix", "（满足条件后可在图鉴中进化，此处不执行）"),
			], 12, UiStyleBuilder.COL_VIOLET)
		evo_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_detail_host.add_child(evo_lbl)
		_detail_host.add_child(UiStyleBuilder.make_amber_divider(0))

	_build_skills_section(sid, info)


# ==============================================================================
# 交互
# ==============================================================================


func _flash_hint(text: String) -> void:
	if _hint_lbl != null:
		_hint_lbl.text = text


func _on_slot_pressed(slot_idx: int) -> void:
	_selected_slot = slot_idx
	var sid: String = str(_slots[slot_idx]) if slot_idx < _slots.size() else ""
	if sid == "":
		_flash_hint(cfg_text("hints.no_pet_in_slot", "此槽位为空：从左侧候补点击或拖入伙伴"))
	else:
		_flash_hint(cfg_text("hints.slot_selected", "已选中 #{slot} 号槽位").replace("{slot}", str(slot_idx + 1)))
	_refresh_all()


func _on_bench_pressed(sid: String) -> void:
	if not WorldState.companions_owned.has(sid):
		return
	var target: int = _slots.find("")
	if target >= 0:
		# 优先填入第一个空槽（候补点击的确定语义）。
		_slots[target] = sid
		_selected_slot = target
		_flash_hint("「%s」已填入 #%d 号槽位（满编时改为与选中槽位互换）" % [_species_name(sid), target + 1])
	else:
		# 满编：与当前选中槽位互换，被替下的伙伴回到候补。
		var sel: int = _selected_slot
		if sel < 0 or sel >= _slots.size():
			_flash_hint("编队已满（%d/%d）：先选中一个槽位，再点候补即可互换" % [max_slots(), max_slots()])
			return
		var displaced: String = str(_slots[sel])
		_slots[sel] = sid
		_flash_hint("「%s」与 #%d 号槽位互换（「%s」回到候补）" % [_species_name(sid), sel + 1, _species_name(displaced)])
	_refresh_all()


func _on_slot_dropped(slot_idx: int, data: Dictionary) -> void:
	var sid: String = str(data.get("species_id", ""))
	var from_slot: int = int(data.get("from_slot", -1))
	if sid == "" or not WorldState.companions_owned.has(sid):
		return
	if slot_idx < 0 or slot_idx >= _slots.size():
		return
	if from_slot >= 0 and from_slot < _slots.size() and from_slot != slot_idx:
		var tmp: String = str(_slots[from_slot])
		_slots[from_slot] = _slots[slot_idx]
		_slots[slot_idx] = tmp
		_selected_slot = slot_idx
		_flash_hint("已互换 #%d 与 #%d 号槽位" % [from_slot + 1, slot_idx + 1])
	else:
		if from_slot < 0:
			var prev: int = _slots.find(sid)
			if prev >= 0:
				_slots[prev] = ""
		var displaced: String = str(_slots[slot_idx])
		_slots[slot_idx] = sid
		_selected_slot = slot_idx
		if displaced != "":
			_flash_hint("「%s」与 #%d 号槽位互换" % [_species_name(sid), slot_idx + 1])
		else:
			_flash_hint("「%s」已拖入 #%d 号槽位" % [_species_name(sid), slot_idx + 1])
	_refresh_all()


func _on_skill_pressed(move_id: String) -> void:
	var sid: String = _selected_species()
	if sid == "":
		return
	var sel: Array = _selected_moves(sid)
	var res: Dictionary = toggle_move(sel, move_id, max_carry())
	if not bool(res.get("ok", true)):
		_flash_hint(str(res.get("reason", "")))
		return
	_loadouts[sid] = res.get("selected", sel)
	_refresh_slots()
	_refresh_detail()


func _move_selected(delta: int) -> void:
	var sid: String = _selected_species()
	if sid == "":
		return
	var idx: int = _slots.find(sid)
	var target: int = idx + delta
	if idx < 0 or target < 0 or target >= _slots.size():
		return
	var tmp: String = str(_slots[idx])
	_slots[idx] = str(_slots[target])
	_slots[target] = tmp
	_selected_slot = target
	_flash_hint("「%s」移至 #%d 号槽位" % [_species_name(sid), target + 1])
	_refresh_all()


func _remove_selected() -> void:
	var sid: String = _selected_species()
	if sid == "":
		return
	_slots[_selected_slot] = ""
	_flash_hint("「%s」已移出编队，回到候补" % _species_name(sid))
	_refresh_all()


func _auto_recommend() -> void:
	var owned: Dictionary = WorldState.companions_owned
	if owned.is_empty():
		_flash_hint("尚未结缘任何伙伴，无法自动推荐")
		return
	var scored: Array = []
	for k in owned.keys():
		var sid: String = str(k)
		var info: Dictionary = _collect_pet_info(sid)
		var stats: Dictionary = info.get("stats", {}) as Dictionary
		scored.append({"id": sid, "total": int(stats.get("total", 0))})
	scored.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var ta: int = int(a.get("total", 0))
		var tb: int = int(b.get("total", 0))
		if ta != tb:
			return ta > tb
		return str(a.get("id", "")) < str(b.get("id", "")))
	var cap: int = max_slots()
	var mc: int = max_carry()
	var new_slots: Array = []
	var new_loadouts: Dictionary = {}
	for i in range(mini(cap, scored.size())):
		var sid: String = str((scored[i] as Dictionary).get("id", ""))
		new_slots.append(sid)
		var info: Dictionary = _collect_pet_info(sid)
		var ls: Array = info.get("learnset", []) as Array
		var pick: Array = []
		for mv in ls:
			if pick.size() >= mc:
				break
			pick.append(str(mv))
		new_loadouts[sid] = pick
	while new_slots.size() < cap:
		new_slots.append("")
	_slots = new_slots
	_loadouts = new_loadouts
	_selected_slot = 0
	_flash_hint("已按六维总和自动编成最强队伍，并携带各自可学技能的前 %d 个" % mc)
	_refresh_all()


func _clear_party() -> void:
	var cap: int = max_slots()
	var blank: Array = []
	for _i in range(cap):
		blank.append("")
	_slots = blank
	_loadouts = {}
	_selected_slot = -1
	_flash_hint("编队已清空：点击槽位后从左侧选择伙伴")
	_refresh_all()


func _on_confirm() -> void:
	var order: Array = []
	for v in _slots:
		var s: String = str(v)
		if s != "" and not order.has(s):
			order.append(s)
	if order.is_empty():
		_flash_hint(cfg_text("hints.confirm_need_pet", "编队为空：至少放入 1 只伙伴才能出战"))
		return
	# 方案 A（team-lead 拍板）：携带技能直接写回 WorldState.companion_loadouts
	# （species_id -> Array[String]，≤4）。字段尚未落地时静默跳过，party_saved
	# 信号仍携带完整 result，宿主可二选一接管。
	var loadouts_field: Variant = WorldState.get("companion_loadouts")
	if loadouts_field is Dictionary:
		var store: Dictionary = loadouts_field as Dictionary
		for k in _loadouts.keys():
			var sid_k: String = str(k)
			var mv_k: Variant = _loadouts.get(k)
			store[sid_k] = (mv_k as Array).duplicate() if mv_k is Array else []
	WorldState.set_battle_order(order)
	var result: Dictionary = get_result()
	party_saved.emit(result)
	SaveManager.save_game()
	WorldState.toast_requested.emit(cfg_text("hints.confirm_ok", "出战编队已保存 · {n} 只伙伴就绪").replace("{n}", str(order.size())))
	var mc: int = max_carry()
	for sid in order:
		var sid_str: String = str(sid)
		var lst: Array = _loadouts.get(sid_str, []) as Array
		if lst.size() < mc:
			WorldState.toast_requested.emit(cfg_text("hints.carry_short", "「{name}」仅携带 {n}/4 个技能，出战时将自动补足")
				.replace("{name}", _species_name(sid_str)).replace("{n}", str(lst.size())))
			break
	close_setup()