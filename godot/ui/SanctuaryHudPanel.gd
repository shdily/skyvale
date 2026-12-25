class_name SanctuaryHudPanel
extends Control
## Ported from src/world/ui/SanctuaryHUD.tsx (124 lines) — the in-place sanctuary
## status ledger: crest + name + gravity tag, 3-diamond mechanism/elite progress,
## live hint line, knowledge-mode dropdown and the retry / leave / travel kit.
## Keeps the middle of the path free; compact mode strips [E]/[F] key tags.

signal closed()
signal mode_selected(mode_index: int)
signal retry_requested()
signal leave_requested()
signal travel_menu_requested()

const CREST_GLYPHS: Dictionary = {
	"dawn-cavern": "pulse",
	"waterfall-grotto": "wing",
	"mirror-illusion": "knowledge",
	"tide-echo-ruins": "ruins",
	"amber-greenhouse": "shelter",
	"starlight-observatory": "astrolabe",
}
const GRAVITY_LABELS: Dictionary = {
	"cavern": "地下轻重力 · 晶尘浮动",
	"grotto": "高湿地形 · 青苔湿滑",
	"mirror": "镜像重力 · 谨步",
	"temple": "潮汐重力 · 进退其足",
	"ruins": "潮汐重力 · 残柱倾斜",
}

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func build_hud_snapshot(sanctuary_id: String) -> Dictionary:
	var sdef: Dictionary = GameData.get_sanctuary(sanctuary_id)
	if sdef.is_empty():
		return {}
	var form := str(sdef.get("form", ""))
	var gravity := str(GRAVITY_LABELS.get(form, "标准重力"))
	var modes: Array = sdef.get("knowledgeModes", []) as Array
	if modes.is_empty():
		modes = ["常规试炼"]
	return {
		"id": sanctuary_id,
		"name": str(sdef.get("name", sanctuary_id)),
		"subtitle": str(sdef.get("subtitle", "")),
		"gravity_label": gravity,
		"knowledge_label": str(sdef.get("knowledgeLabel", "知识试炼")),
		"knowledge_modes": modes,
		"active_mode": 0,
		"accent": str(sdef.get("accent", "#42e3d8")),
	}


static func compact_hint(hint: String, compact: bool) -> String:
	if not compact:
		return hint
	# TSX: hud.currentHint.replace(/ ?\[[EF]\]/g, "")
	var out := hint
	for tag in [" [E]", " [F]", "[E]", "[F]"]:
		out = out.replace(tag, "")
	return out


static func progress_text(mechanism_ready: bool, elite_defeated: bool) -> String:
	var m := "机关已备" if mechanism_ready else "机关未动"
	var e := "精英已洁" if elite_defeated else "精英未洁"
	return "%s · %s" % [m, e]


static func crest_glyph(sanctuary_id: String) -> String:
	if CREST_GLYPHS.has(sanctuary_id):
		return str(CREST_GLYPHS[sanctuary_id])
	var vname := str(CREST_GLYPHS.keys()[absi(sanctuary_id.hash()) % CREST_GLYPHS.size()])
	return vname


# ----------------------------------------------------------------------------
# Instance state & UI
# ----------------------------------------------------------------------------

var _snapshot: Dictionary = {}
var _sanctuary_id := ""
var _active_mode := 0
var _mechanism_ready := false
var _elite_defeated := false
var _hint := ""
var _compact := false
var _menu_open := false

var _ledger: PanelContainer
var _name_lbl: Label
var _gravity_badge: PanelContainer
var _step_dots: HBoxContainer
var _hint_lbl: Label
var _mode_btn: Button
var _mode_lbl: Label
var _mode_panel: PanelContainer
var _mode_list: VBoxContainer
var _kit: HBoxContainer


func _ready() -> void:
	name = "SanctuaryHudPanel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_ui()


func _build_ui() -> void:
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)

	# Top-left ledger
	_ledger = PanelContainer.new()
	_ledger.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	_ledger.offset_left = 14.0
	_ledger.offset_top = 12.0
	_ledger.custom_minimum_size = Vector2(330.0, 0.0)
	_ledger.add_theme_stylebox_override("panel", UiStyleBuilder.make_panel_style(
		UiStyleBuilder.COL_AMBER_GLASS, UiStyleBuilder.COL_AMBER_BORDER, 16, 1, 14, 10))
	safe.add_child(_ledger)
	var lv := VBoxContainer.new()
	lv.add_theme_constant_override("separation", 6)
	_ledger.add_child(lv)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	lv.add_child(head)
	var crest := UiStyleBuilder.make_glyph("star", 30.0, UiStyleBuilder.COL_AMBER_BRIGHT)
	crest.name = "CrestGlyph"
	crest.custom_minimum_size = Vector2(30.0, 30.0)
	crest.mouse_filter = Control.MOUSE_FILTER_IGNORE
	head.add_child(crest)
	var name_v := VBoxContainer.new()
	name_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	name_v.add_theme_constant_override("separation", 2)
	head.add_child(name_v)
	_name_lbl = UiStyleBuilder.make_title_label("", 16)
	_name_lbl.tooltip_text = ""
	name_v.add_child(_name_lbl)
	_gravity_badge = UiStyleBuilder.make_badge("", Color(0.24, 0.15, 0.09, 0.8), UiStyleBuilder.COL_SUBTEXT, 10)
	name_v.add_child(_gravity_badge)
	_step_dots = HBoxContainer.new()
	_step_dots.add_theme_constant_override("separation", 6)
	_step_dots.alignment = BoxContainer.ALIGNMENT_CENTER
	head.add_child(_step_dots)

	_hint_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_CREAM)
	_hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lv.add_child(_hint_lbl)

	# Knowledge mode selector
	var mode_row := HBoxContainer.new()
	mode_row.add_theme_constant_override("separation", 8)
	lv.add_child(mode_row)
	_mode_btn = Button.new()
	_mode_btn.custom_minimum_size = Vector2(0.0, 40.0)
	_mode_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mode_btn.focus_mode = Control.FOCUS_NONE
	UiStyleBuilder.apply_button_states(_mode_btn, false, UiStyleBuilder.COL_AMBER_BORDER, 12, 12, 6)
	var mrow := HBoxContainer.new()
	mrow.add_theme_constant_override("separation", 8)
	mrow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_mode_btn.add_child(mrow)
	var guide_icon := VoyageIconSet.make_icon("guide", 18.0, UiStyleBuilder.COL_AMBER_BRIGHT)
	guide_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mrow.add_child(guide_icon)
	_mode_lbl = UiStyleBuilder.make_body_label("", 12)
	_mode_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mode_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mrow.add_child(_mode_lbl)
	var arrow := UiStyleBuilder.make_glyph("chevron_down", 14.0, UiStyleBuilder.COL_AMBER_BRIGHT)
	arrow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mrow.add_child(arrow)
	_mode_btn.pressed.connect(_toggle_menu)
	mode_row.add_child(_mode_btn)

	_mode_panel = PanelContainer.new()
	_mode_panel.visible = false
	_mode_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(12, 10, 8))
	lv.add_child(_mode_panel)
	var mv := VBoxContainer.new()
	mv.add_theme_constant_override("separation", 6)
	_mode_panel.add_child(mv)
	_mode_list = mv

	# Bottom-right kit
	_kit = HBoxContainer.new()
	_kit.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
	_kit.add_theme_constant_override("separation", 8)
	_kit.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(_kit)
	var retry_btn := UiStyleBuilder.make_amber_pill_button("入口重试", Vector2(96, 38))
	retry_btn.pressed.connect(func() -> void:
		_toggle_menu(false)
		retry_requested.emit()
	)
	_kit.add_child(retry_btn)
	var leave_btn := UiStyleBuilder.make_amber_pill_button("返回群岛", Vector2(96, 38))
	leave_btn.pressed.connect(func() -> void:
		leave_requested.emit()
	)
	_kit.add_child(leave_btn)
	var travel_btn := UiStyleBuilder.make_amber_pill_button("旅行操作", Vector2(96, 38))
	travel_btn.pressed.connect(func() -> void:
		travel_menu_requested.emit()
	)
	_kit.add_child(travel_btn)


func show_hud(sanctuary_id: String, compact: bool = false) -> void:
	var snap := build_hud_snapshot(sanctuary_id)
	if snap.is_empty():
		push_warning("SanctuaryHudPanel: unknown sanctuary '%s'" % sanctuary_id)
		return
	_sanctuary_id = sanctuary_id
	_snapshot = snap
	_active_mode = 0
	_compact = compact
	_mechanism_ready = false
	_elite_defeated = false
	_hint = ""
	visible = true
	_refresh()


func hide_hud() -> void:
	visible = false
	_toggle_menu(false)


func set_hint(text: String) -> void:
	_hint = text
	_refresh_hint()


func set_progress(mechanism_ready: bool, elite_defeated: bool) -> void:
	_mechanism_ready = mechanism_ready
	_elite_defeated = elite_defeated
	_refresh_steps()


func set_active_mode(index: int) -> void:
	_active_mode = clampi(index, 0, maxi(0, (_snapshot.get("knowledge_modes", []) as Array).size() - 1))
	_refresh_mode()


func _refresh() -> void:
	_name_lbl.text = str(_snapshot.get("name", ""))
	_name_lbl.tooltip_text = str(_snapshot.get("subtitle", ""))
	var accent := Color.html(str(_snapshot.get("accent", "#42e3d8")))
	var grav_lbl := _gravity_badge.find_child("BadgeLabel", true, false) as Label
	if grav_lbl != null:
		grav_lbl.text = str(_snapshot.get("gravity_label", ""))
	var crest := find_child("CrestGlyph", true, false)
	if crest != null and crest.has_method("set_glyph_kind"):
		crest.call("set_glyph_kind", crest_glyph(_sanctuary_id))
		crest.call("set_glyph_color", accent)
	_refresh_steps()
	_refresh_hint()
	_refresh_mode()
	_refresh_kit_position()


func _refresh_steps() -> void:
	for ch in _step_dots.get_children():
		ch.queue_free()
	var states: Array = [true, _mechanism_ready, _elite_defeated]
	for i in range(3):
		var lit := bool(states[i]) or _elite_defeated
		var diamond := _DiamondMark.new()
		diamond.lit = lit
		diamond.custom_minimum_size = Vector2(16.0, 16.0)
		diamond.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_step_dots.add_child(diamond)


func _refresh_hint() -> void:
	_hint_lbl.text = compact_hint(_hint, _compact) if _hint != "" else str(_snapshot.get("subtitle", ""))


func _refresh_mode() -> void:
	var modes: Array = _snapshot.get("knowledge_modes", []) as Array
	if modes.is_empty():
		_mode_btn.visible = false
		return
	_mode_lbl.text = "%s · %s" % [str(_snapshot.get("knowledge_label", "")), str(modes[clampi(_active_mode, 0, modes.size() - 1)])]
	for ch in _mode_list.get_children():
		ch.queue_free()
	var sub := UiStyleBuilder.make_body_label(str(_snapshot.get("subtitle", "")), 11, UiStyleBuilder.COL_MUTED)
	_mode_list.add_child(sub)
	if _compact:
		_mode_list.add_child(UiStyleBuilder.make_body_label(str(_snapshot.get("knowledge_label", "")), 10, UiStyleBuilder.COL_MUTED))
	for i in range(modes.size()):
		var btn := UiStyleBuilder.make_amber_pill_button(str(modes[i]), Vector2(240, 34), UiStyleBuilder.COL_AMBER_BORDER, i == _active_mode)
		btn.pressed.connect(func() -> void:
			_toggle_menu(false)
			set_active_mode(i)
			mode_selected.emit(i)
		)
		_mode_list.add_child(btn)


func _refresh_kit_position() -> void:
	# Kit sits bottom-right inside the safe root; nothing extra to compute.
	pass


func _toggle_menu(open: bool = false) -> void:
	_menu_open = open if open else not _menu_open
	_mode_panel.visible = _menu_open


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if _menu_open and (event.is_action_pressed("ui_cancel") or (
		event is InputEventKey and (event as InputEventKey).pressed
		and not (event as InputEventKey).echo
		and (event as InputEventKey).keycode == KEY_ESCAPE
	)):
		_toggle_menu(false)
		get_viewport().set_input_as_handled()


class _DiamondMark:
	extends Control

	var lit := false

	func _draw() -> void:
		if size.x <= 2.0 or size.y <= 2.0:
			return
		var c := size * 0.5
		var r := minf(size.x, size.y) * 0.42
		var pts := PackedVector2Array([
			c + Vector2(0.0, -r), c + Vector2(r, 0.0), c + Vector2(0.0, r), c + Vector2(-r, 0.0),
		])
		if lit:
			draw_polygon(pts, PackedColorArray([
				UiStyleBuilder.COL_AMBER_BRIGHT, UiStyleBuilder.COL_AMBER_BRIGHT,
				UiStyleBuilder.COL_AMBER_BRIGHT, UiStyleBuilder.COL_AMBER_BRIGHT]))
			draw_polyline(pts, UiStyleBuilder.COL_AMBER_BORDER_STRONG, 1.4, true)
		else:
			draw_polyline(pts, Color(1.0, 0.8, 0.52, 0.4), 1.3, true)
			var inner := r * 0.55
			var pts2 := PackedVector2Array([
				c + Vector2(0.0, -inner), c + Vector2(inner, 0.0), c + Vector2(0.0, inner), c + Vector2(-inner, 0.0),
			])
			draw_polygon(pts2, PackedColorArray([
				Color(1.0, 0.82, 0.54, 0.3), Color(1.0, 0.82, 0.54, 0.3),
				Color(1.0, 0.82, 0.54, 0.3), Color(1.0, 0.82, 0.54, 0.3)]))