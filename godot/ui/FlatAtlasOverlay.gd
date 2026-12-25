class_name FlatAtlasOverlay
extends Control
## Ported from src/world/ui/FlatAtlas.tsx (76 lines) + AtlasMark.tsx (112 lines).
## The 2D fallback atlas: sector tabs, a stretched relief chart with route
## polylines and chapter stop buttons, done counter, and an "enter chapter"
## jump. World geometry comes from GameData.world_islands (sectors/islands/routes).

signal closed()
signal chapter_enter_requested(chapter_id: String)
signal retry_requested()

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func chapter_sort_key(chapter_id: String) -> Array:
	var parts := chapter_id.split(".")
	var out: Array = []
	for p in parts:
		out.append(int(str(p)) if str(p).is_valid_int() else 0)
	while out.size() < 3:
		out.append(0)
	return out


static func sector_stops(islands: Array, sector_id: String) -> Array:
	var out: Array = []
	for isl in islands:
		if isl is Dictionary and str(isl.get("sectorId", "")) == sector_id:
			out.append(isl)
	out.sort_custom(func(a, b) -> bool:
		return chapter_sort_key(str((a as Dictionary).get("chapterId", ""))) < \
			chapter_sort_key(str((b as Dictionary).get("chapterId", "")))
	)
	return out


static func map_point(island: Dictionary, sector: Dictionary) -> Vector2:
	## Mirrors FlatAtlas.tsx: west = 220*(stage-1) - 122; point = [x-west+nudge, z+108]
	## in a 256x256 box, returned as normalized 0..1 chart coordinates.
	var stage := int(sector.get("stage", 1))
	var west := 220.0 * float(stage - 1) - 122.0
	var pos: Array = island.get("position", [0.0, 0.0, 0.0]) as Array
	var chapter := str(island.get("chapterId", ""))
	var nudge := -5.0 if chapter == "2.4" else (5.0 if chapter == "2.6" else 0.0)
	var px := float(pos[0]) - west + nudge
	var py := float(pos[2]) + 108.0
	return Vector2(clampf(px / 256.0, 0.0, 1.0), clampf(py / 256.0, 0.0, 1.0))


static func initial_selection(islands: Array, completed: Dictionary, requested: String, next_chapter: String) -> Dictionary:
	## FlatAtlas.tsx selection cascade: requested -> chapter match -> next -> first incomplete -> first.
	if requested != "":
		for isl in islands:
			if isl is Dictionary and (str(isl.get("id", "")) == requested or str(isl.get("chapterId", "")) == requested):
				return isl
	if next_chapter != "":
		for isl in islands:
			if isl is Dictionary and str(isl.get("chapterId", "")) == next_chapter:
				return isl
	for isl in islands:
		if isl is Dictionary and not bool(completed.get(str(isl.get("chapterId", "")), false)):
			return isl
	return islands[0] if not islands.is_empty() else {}


static func done_count(islands: Array, completed: Dictionary) -> int:
	var n := 0
	for isl in islands:
		if isl is Dictionary and bool(completed.get(str(isl.get("chapterId", "")), false)):
			n += 1
	return n


static func mark_family(kind: String) -> String:
	## AtlasMark.tsx kind families for the lab-specific island kinds.
	match kind:
		"factory":
			return "camp"
		"dome", "crucible-hard":
			return "hall"
		"corridor", "prism-aug", "lora-conduit":
			return "gate"
		"crystal-tree":
			return "wild"
		"terrain", "chrono-wave", "cryo-freeze":
			return "view"
		"beacon-array", "chrono-vault", "abyss":
			return "ruin"
		_:
			return "trial"


# ----------------------------------------------------------------------------
# Instance state & UI
# ----------------------------------------------------------------------------

var _sectors: Array = []
var _islands: Array = []
var _routes: Array = []
var _sector_idx := 0
var _selected: Dictionary = {}
var _stop_btns: Dictionary = {}
var _entrance_tween: Tween = null

var _panel: PanelContainer
var _chart: _AtlasChartControl
var _header_lbl: Label
var _count_lbl: Label
var _sector_row: HBoxContainer
var _stop_title: Label
var _stop_blurb: Label
var _go_btn: Button


func _ready() -> void:
	name = "FlatAtlasOverlay"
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
		close_atlas()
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
	_panel.custom_minimum_size = Vector2(920.0, 560.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 20, 16))
	center.add_child(_panel)

	var hbox := HBoxContainer.new()
	hbox.add_theme_constant_override("separation", 16)
	_panel.add_child(hbox)

	# Left: relief chart with route + stop buttons
	var chart_panel := PanelContainer.new()
	chart_panel.custom_minimum_size = Vector2(430.0, 0.0)
	chart_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	chart_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(16, 10, 10))
	hbox.add_child(chart_panel)
	_chart = _AtlasChartControl.new()
	_chart.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_chart.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_chart.stop_pressed.connect(_on_stop_pressed)
	chart_panel.add_child(_chart)

	# Right: header, sector nav, stop info, actions
	var side := VBoxContainer.new()
	side.add_theme_constant_override("separation", 10)
	side.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	side.custom_minimum_size = Vector2(330.0, 0.0)
	hbox.add_child(side)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 8)
	side.add_child(head)
	_header_lbl = UiStyleBuilder.make_title_label("群岛航路 · 平面星图", 17)
	_header_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(_header_lbl)
	_count_lbl = UiStyleBuilder.make_body_label("0 / 0", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	head.add_child(_count_lbl)
	side.add_child(UiStyleBuilder.make_amber_divider(2))

	_sector_row = HBoxContainer.new()
	_sector_row.add_theme_constant_override("separation", 8)
	side.add_child(_sector_row)

	var stop_panel := PanelContainer.new()
	stop_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	stop_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 14, 12))
	side.add_child(stop_panel)
	var stop_v := VBoxContainer.new()
	stop_v.add_theme_constant_override("separation", 6)
	stop_panel.add_child(stop_v)
	_stop_title = UiStyleBuilder.make_title_label("", 18)
	_stop_title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	stop_v.add_child(_stop_title)
	_stop_blurb = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	_stop_blurb.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_stop_blurb.size_flags_vertical = Control.SIZE_EXPAND_FILL
	stop_v.add_child(_stop_blurb)

	_go_btn = UiStyleBuilder.make_amber_action_button("进入章节　→", Vector2(220, 44))
	_go_btn.pressed.connect(func() -> void:
		if not _selected.is_empty():
			chapter_enter_requested.emit(str(_selected.get("chapterId", "")))
	)
	side.add_child(_go_btn)

	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 10)
	side.add_child(foot)
	var retry_btn := UiStyleBuilder.make_amber_pill_button("重选站点", Vector2(120, 38))
	retry_btn.pressed.connect(func() -> void:
		retry_requested.emit()
		_select_default_in_sector()
	)
	foot.add_child(retry_btn)
	var home_btn := UiStyleBuilder.make_amber_pill_button("返回营地", Vector2(120, 38))
	home_btn.pressed.connect(close_atlas)
	foot.add_child(home_btn)


func open_atlas(requested_chapter: String = "", next_chapter: String = "") -> void:
	_sectors = GameData.get_world_sectors()
	_islands = GameData.get_all_islands()
	_routes = GameData.get_world_routes()
	if _islands.is_empty():
		push_warning("FlatAtlasOverlay: world_islands.json empty")
		return
	_sector_idx = 0
	_selected = initial_selection(_islands, WorldState.mastered_knowledge, requested_chapter, next_chapter)
	if not _selected.is_empty():
		for si in range(_sectors.size()):
			if str((_sectors[si] as Dictionary).get("sectorId", "")) == str(_selected.get("sectorId", "")):
				_sector_idx = si
	visible = true
	WorldState.ui_modal_open = true
	_refresh()
	_play_entrance()


func close_atlas() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _current_sector() -> Dictionary:
	if _sectors.is_empty():
		return {}
	return _sectors[clampi(_sector_idx, 0, _sectors.size() - 1)] as Dictionary


func _select_default_in_sector() -> void:
	var s := _current_sector()
	if s.is_empty():
		return
	var stops := sector_stops(_islands, str(s.get("sectorId", "")))
	for isl in stops:
		if not bool(WorldState.mastered_knowledge.get(str((isl as Dictionary).get("chapterId", "")), false)):
			_selected = isl
			return
	_selected = stops[0] if not stops.is_empty() else {}


func _on_stop_pressed(chapter_id: String) -> void:
	for isl in _islands:
		if isl is Dictionary and str(isl.get("chapterId", "")) == chapter_id:
			_selected = isl
			break
	_refresh()


func _refresh() -> void:
	var s := _current_sector()
	_count_lbl.text = "%d / %d" % [done_count(_islands, WorldState.mastered_knowledge), _islands.size()]

	for ch in _sector_row.get_children():
		ch.queue_free()
	for si in range(_sectors.size()):
		var sec := _sectors[si] as Dictionary
		var btn := UiStyleBuilder.make_amber_pill_button(str(sec.get("name", "")), Vector2(104, 34), UiStyleBuilder.COL_AMBER_BORDER, si == _sector_idx)
		btn.pressed.connect(func() -> void:
			_sector_idx = si
			_select_default_in_sector()
			_refresh()
		)
		_sector_row.add_child(btn)

	_chart.sector = s
	_chart.islands = sector_stops(_islands, str(s.get("sectorId", "")))
	_chart.routes = _routes
	_chart.completed = WorldState.mastered_knowledge
	_chart.selected_chapter = str(_selected.get("chapterId", ""))
	_chart.queue_redraw()
	_chart.relayout_stops()

	_stop_title.text = "%s　%s" % [str(_selected.get("chapterId", "")), str(_selected.get("stationName", ""))]
	_stop_blurb.text = str(_selected.get("title", "")) + "\n" + str(_selected.get("blurb", ""))
	_go_btn.disabled = _selected.is_empty()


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


## Relief chart: sunken parchment with route polylines + chapter stop buttons.
class _AtlasChartControl:
	extends Control

	signal stop_pressed(chapter_id: String)

	var sector: Dictionary = {}
	var islands: Array = []
	var routes: Array = []
	var completed: Dictionary = {}
	var selected_chapter := ""
	var _btns: Dictionary = {}

	func _ready() -> void:
		resized.connect(func() -> void:
			if not _btns.is_empty():
				relayout_stops()
		)

	func _points() -> Array:
		var out: Array = []
		for isl in islands:
			out.append(FlatAtlasOverlay.map_point(isl, sector))
		return out

	func _draw() -> void:
		if size.x <= 8.0 or size.y <= 8.0 or islands.is_empty():
			return
		var pts := _points()
		var screen_pts := PackedVector2Array()
		for p in pts:
			var pp: Vector2 = p
			screen_pts.append(Vector2(pp.x * size.x, pp.y * size.y))
		# Double-stroke route (dark teal base + warm dashed gold overlay), TSX flat-atlas SVG
		if screen_pts.size() >= 2:
			draw_polyline(screen_pts, Color(0.10, 0.28, 0.28, 0.66), 3.0, true)
			var t := 0.0
			var dash := 5.0
			var gap := 5.0
			for i in range(screen_pts.size() - 1):
				var a: Vector2 = screen_pts[i]
				var b: Vector2 = screen_pts[i + 1]
				var seg := b - a
				var seg_len := seg.length()
				if seg_len < 1.0:
					continue
				var dir := seg / seg_len
				t = 0.0
				while t < seg_len:
					var t2 := minf(t + dash, seg_len)
					draw_line(a + dir * t, a + dir * t2, Color(1.0, 0.94, 0.68, 0.85), 1.6, true)
					t = t2 + gap
		# Stop markers (hex ruin medallion + family glyph) under the buttons
		for i in range(screen_pts.size()):
			var isl := islands[i] as Dictionary
			var cid := str(isl.get("chapterId", ""))
			var p: Vector2 = screen_pts[i]
			var done := bool(completed.get(cid, false))
			var accent := Color.html(str(isl.get("accent", "#5b8cff")))
			var is_sel := cid == selected_chapter
			var r := 15.0 if is_sel else 12.0
			var hex := PackedVector2Array()
			for k in range(6):
				var ang := TAU * float(k) / 6.0 - PI * 0.5
				hex.append(p + Vector2(cos(ang), sin(ang)) * r)
			var hcols := PackedColorArray()
			hcols.resize(6)
			var fill_col := Color(accent.r, accent.g, accent.b, 0.85) if done else Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.8)
			for k in range(6):
				hcols[k] = fill_col
			draw_polygon(hex, hcols)
			draw_polyline(hex, UiStyleBuilder.COL_AMBER_BRIGHT if is_sel else Color(1.0, 0.8, 0.5, 0.55), 2.0 if is_sel else 1.4, true)

	func relayout_stops() -> void:
		for key in _btns.keys():
			var b: Button = _btns[key]
			if is_instance_valid(b):
				b.queue_free()
		_btns.clear()
		var pts := _points()
		for i in range(islands.size()):
			var isl := islands[i] as Dictionary
			var cid := str(isl.get("chapterId", ""))
			var btn := Button.new()
			btn.text = cid
			btn.custom_minimum_size = Vector2(44.0, 26.0)
			btn.focus_mode = Control.FOCUS_NONE
			var done := bool(completed.get(cid, false))
			var is_sel := cid == selected_chapter
			UiStyleBuilder.apply_button_states(btn, is_sel, UiStyleBuilder.COL_AMBER_BORDER if not done else UiStyleBuilder.COL_TEAL, 8, 6, 3)
			btn.add_theme_font_size_override("font_size", 11)
			var p: Vector2 = pts[i]
			btn.position = Vector2(p.x * size.x - 22.0, p.y * size.y - 13.0)
			btn.pressed.connect(stop_pressed.emit.bind(cid))
			add_child(btn)
			_btns[cid] = btn