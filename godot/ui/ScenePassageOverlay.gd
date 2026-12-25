class_name ScenePassageOverlay
extends Control
## Ported from src/world/ui/ScenePassage.tsx (174 lines) — the arrival/crossing
## passage curtain: destination name, staged loading copy, amber progress track
## with a slow-wait notice, lesson tips and an optional cancel action.
## The old scene stays playable until the portal commits (cancelable mode).

signal passage_cancelled()
signal passage_arrived(destination: String)

const SLOW_WAIT_SEC := 14.0
const LAND_TIMEOUT_SEC := 0.46

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable stage/tip/wait copy mappings)
# ----------------------------------------------------------------------------

static func stage_text(percent: float, revealed: bool, cancelable: bool, opening: bool) -> String:
	if revealed:
		return "已抵达"
	if cancelable:
		if percent < 32.0:
			return "铺设秘境小径"
		if percent < 76.0:
			return "绘制岩石与花木"
		if percent < 86.0:
			return "点亮秘境"
		return "入口已开启"
	if not opening:
		return "正在抵达"
	if percent < 15.0:
		return "展开群岛地图"
	if percent < 26.0:
		return "接收地形与植被"
	if percent < 32.0:
		return "准备群岛航线"
	if percent < 58.0:
		return "绘制海岸与山川"
	if percent < 92.0:
		return "唤醒精灵与遗迹"
	return "点亮天空与水面"


static func tip_for(percent: float) -> Dictionary:
	if percent < 58.0:
		return {"title": "探索群岛", "body": "在旅图选地标，传送到遗迹，解开机关收集知识。"}
	return {"title": "伙伴同行", "body": "派精灵出战，或乘飞行伙伴越过山谷。落地恢复体力。"}


static func wait_text(percent: float) -> String:
	if percent < 32.0:
		return "仍在接收场景，请保持页面打开"
	return "首次绘制需要一些时间，请稍候"


static func display_percent(revealed: bool, progress: float) -> float:
	return 100.0 if revealed else clampf(progress, 0.0, 100.0)


# ----------------------------------------------------------------------------
# Instance state
# ----------------------------------------------------------------------------

var _destination := ""
var _percent := 0.0
var _revealed := false
var _cancelable := false
var _opening := true
var _slow := false
var _elapsed := 0.0
var _land_token := 0

var _sky: _PassageSkyControl
var _name_lbl: Label
var _stage_lbl: Label
var _percent_lbl: Label
var _track: ProgressBar
var _tip_box: HBoxContainer
var _tip_title: Label
var _tip_body: Label
var _wait_lbl: Label
var _cancel_btn: Button
var _panel: PanelContainer


func _ready() -> void:
	name = "ScenePassageOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()


func _build_ui() -> void:
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)

	_sky = _PassageSkyControl.new()
	_sky.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_sky.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(_sky)

	# Destination name (top third)
	var name_wrap := VBoxContainer.new()
	name_wrap.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	name_wrap.offset_top = 120.0
	name_wrap.offset_bottom = 210.0
	name_wrap.grow_horizontal = Control.GROW_DIRECTION_BOTH
	name_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_sky.add_child(name_wrap)
	var deco_row := HBoxContainer.new()
	deco_row.alignment = BoxContainer.ALIGNMENT_CENTER
	deco_row.add_theme_constant_override("separation", 12)
	name_wrap.add_child(deco_row)
	for i in range(2):
		var star := UiStyleBuilder.make_glyph("star", 16.0, UiStyleBuilder.COL_AMBER_BRIGHT)
		star.mouse_filter = Control.MOUSE_FILTER_IGNORE
		deco_row.add_child(star)
	_name_lbl = UiStyleBuilder.make_title_label("", 26, UiStyleBuilder.COL_AMBER_BRIGHT)
	_name_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	name_wrap.add_child(_name_lbl)

	# Bottom passage panel
	var panel_wrap := CenterContainer.new()
	panel_wrap.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	panel_wrap.offset_top = -190.0
	panel_wrap.offset_bottom = -34.0
	panel_wrap.grow_horizontal = Control.GROW_DIRECTION_BOTH
	safe.add_child(panel_wrap)

	_panel = PanelContainer.new()
	_panel.custom_minimum_size = Vector2(560.0, 132.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(18, 20, 14))
	panel_wrap.add_child(_panel)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 7)
	_panel.add_child(v)

	_tip_box = HBoxContainer.new()
	_tip_box.add_theme_constant_override("separation", 10)
	v.add_child(_tip_box)
	_tip_title = UiStyleBuilder.make_title_label("", 12, UiStyleBuilder.COL_AMBER)
	_tip_box.add_child(_tip_title)
	_tip_body = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_MUTED)
	_tip_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tip_body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_tip_box.add_child(_tip_body)

	var prog_row := HBoxContainer.new()
	prog_row.add_theme_constant_override("separation", 10)
	v.add_child(prog_row)
	_stage_lbl = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_CREAM)
	_stage_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	prog_row.add_child(_stage_lbl)
	_percent_lbl = UiStyleBuilder.make_title_label("0%", 14, UiStyleBuilder.COL_AMBER_BRIGHT)
	prog_row.add_child(_percent_lbl)

	_track = UiStyleBuilder.make_progress_bar(UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_AMBER_SUNKEN, 12.0)
	_track.min_value = 0.0
	_track.max_value = 100.0
	_track.value = 0.0
	_track.show_percentage = false
	v.add_child(_track)

	var foot_row := HBoxContainer.new()
	foot_row.add_theme_constant_override("separation", 10)
	v.add_child(foot_row)
	_wait_lbl = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_CORAL)
	_wait_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_wait_lbl.visible = false
	foot_row.add_child(_wait_lbl)
	_cancel_btn = UiStyleBuilder.make_amber_pill_button("取消", Vector2(96, 34))
	_cancel_btn.visible = false
	_cancel_btn.pressed.connect(func() -> void:
		passage_cancelled.emit()
		hide_passage()
	)
	foot_row.add_child(_cancel_btn)


func _process(delta: float) -> void:
	if not visible or _revealed or not _opening:
		return
	_elapsed += delta
	if not _slow and _elapsed >= SLOW_WAIT_SEC:
		_slow = true
		_refresh_text()


func show_passage(destination: String, cancelable: bool = false, opening: bool = true) -> void:
	_destination = destination
	_cancelable = cancelable
	_opening = opening
	_percent = 0.0
	_revealed = false
	_slow = false
	_elapsed = 0.0
	_land_token += 1
	visible = true
	_name_lbl.text = destination
	_cancel_btn.visible = cancelable
	_refresh_text()


func set_progress(percent: float) -> void:
	if _revealed:
		return
	_percent = clampf(percent, 0.0, 100.0)
	_refresh_text()


func reveal() -> void:
	if _revealed:
		return
	_revealed = true
	_percent = 100.0
	_refresh_text()
	_land_token += 1
	var token := _land_token
	passage_arrived.emit(_destination)
	# TSX: arrival clears 460ms after the compositor commits (or tab hides it).
	await get_tree().create_timer(LAND_TIMEOUT_SEC).timeout
	if token == _land_token and is_inside_tree():
		hide_passage()


func hide_passage() -> void:
	_land_token += 1
	visible = false
	_revealed = false


func _refresh_text() -> void:
	var percent := display_percent(_revealed, _percent)
	_stage_lbl.text = stage_text(_percent, _revealed, _cancelable, _opening)
	_percent_lbl.text = "%d%%" % int(round(percent))
	_track.value = percent
	var tip := tip_for(_percent)
	_tip_title.text = tip["title"]
	_tip_body.text = str(tip["body"])
	_tip_box.visible = _opening and not _revealed
	var show_wait := _slow and not _revealed and _opening
	_wait_lbl.visible = show_wait
	if show_wait:
		_wait_lbl.text = wait_text(_percent)


## Layered amber dusk sky: horizon bands, sun halo, island silhouettes, stars.
class _PassageSkyControl:
	extends Control

	func _draw() -> void:
		if size.x <= 8.0 or size.y <= 8.0:
			return
		var w := size.x
		var h := size.y
		# Deep umber base
		draw_rect(Rect2(Vector2.ZERO, size), UiStyleBuilder.COL_AMBER_BACKDROP)
		# Horizon glow bands (flat amber layers, no cheap multi-stop gradient)
		var horizon := h * 0.62
		draw_rect(Rect2(0.0, horizon - h * 0.16, w, h * 0.16), Color(UiStyleBuilder.COL_AMBER_DARK.r, UiStyleBuilder.COL_AMBER_DARK.g, UiStyleBuilder.COL_AMBER_DARK.b, 0.16))
		draw_rect(Rect2(0.0, horizon - h * 0.06, w, h * 0.06), Color(UiStyleBuilder.COL_AMBER.r, UiStyleBuilder.COL_AMBER.g, UiStyleBuilder.COL_AMBER.b, 0.14))
		draw_rect(Rect2(0.0, horizon, w, h - horizon), Color(UiStyleBuilder.COL_AMBER_GLASS.r, UiStyleBuilder.COL_AMBER_GLASS.g, UiStyleBuilder.COL_AMBER_GLASS.b, 0.30))
		# Sun disc + halo rings
		var sun := Vector2(w * 0.5, horizon - h * 0.03)
		draw_arc(sun, h * 0.16, 0.0, TAU, 48, Color(UiStyleBuilder.COL_AMBER_BRIGHT.r, UiStyleBuilder.COL_AMBER_BRIGHT.g, UiStyleBuilder.COL_AMBER_BRIGHT.b, 0.16), 3.0, true)
		draw_arc(sun, h * 0.115, 0.0, TAU, 48, Color(UiStyleBuilder.COL_AMBER.r, UiStyleBuilder.COL_AMBER.g, UiStyleBuilder.COL_AMBER.b, 0.22), 2.0, true)
		draw_circle(sun, h * 0.05, Color(UiStyleBuilder.COL_AMBER_BRIGHT.r, UiStyleBuilder.COL_AMBER_BRIGHT.g, UiStyleBuilder.COL_AMBER_BRIGHT.b, 0.85))
		# Scattered warm stars (deterministic pseudo-random placement)
		var seed_val := 20261222
		for i in range(26):
			seed_val = (seed_val * 1103515245 + 12345) & 0x7FFFFFFF
			var sx := float(seed_val % 1000) / 1000.0 * w
			seed_val = (seed_val * 1103515245 + 12345) & 0x7FFFFFFF
			var sy := float(seed_val % 1000) / 1000.0 * horizon * 0.82
			var sr := 1.0 + float(i % 3) * 0.8
			draw_circle(Vector2(sx, sy), sr, Color(UiStyleBuilder.COL_AMBER_BRIGHT.r, UiStyleBuilder.COL_AMBER_BRIGHT.g, UiStyleBuilder.COL_AMBER_BRIGHT.b, 0.30 + float(i % 4) * 0.12))
		# Far island silhouettes (darkened amber ink)
		var ink := UiStyleBuilder.COL_AMBER_MODAL.darkened(0.25)
		_ridge(w, horizon, h, ink, 0.10, 0.30, 0.62, 0.86)
		var ink2 := UiStyleBuilder.COL_AMBER_GLASS.darkened(0.42)
		_ridge(w, horizon, h, ink2, 0.42, 0.66, 0.94, 1.1)
		# Sea glints
		for i in range(5):
			var gy := horizon + h * (0.05 + float(i) * 0.05)
			var gx := w * (0.3 + float(i) * 0.11)
			draw_line(Vector2(gx, gy), Vector2(gx + w * 0.06, gy), Color(UiStyleBuilder.COL_AMBER_BRIGHT.r, UiStyleBuilder.COL_AMBER_BRIGHT.g, UiStyleBuilder.COL_AMBER_BRIGHT.b, 0.18), 2.0, true)

	func _ridge(w: float, horizon: float, h: float, col: Color, x0: float, x1: float, peak: float, trough: float) -> void:
		var pts := PackedVector2Array([Vector2(w * x0, horizon + 2.0)])
		var steps := 7
		for i in range(1, steps):
			var t := float(i) / float(steps)
			var x := w * lerpf(x0, x1, t)
			var y := horizon - h * peak * (0.4 + 0.6 * absf(sin(t * 9.7 + x0 * 31.0))) + h * 0.02 * float(i % 3)
			pts.append(Vector2(x, clampf(y, horizon - h * 0.3, horizon)))
		pts.append(Vector2(w * x1, horizon + 2.0))
		pts.append(Vector2(w * x1, horizon + h * trough * 0.2))
		pts.append(Vector2(w * x0, horizon + h * trough * 0.2))
		var cols := PackedColorArray()
		cols.resize(pts.size())
		for i in range(pts.size()):
			cols[i] = col
		draw_polygon(pts, cols)