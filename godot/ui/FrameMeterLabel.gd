class_name FrameMeterLabel
extends Control
## Ported from src/world/ui/FrameMeter.tsx (72 lines) — local world frame
## diagnostics: a collapsible FPS pill plus an expanded readout with viewport
## size, P95 frame time and worst frame. Samples come from the main loop's own
## delta (never a second rAF loop); one UI update per half second.

signal closed()

const RING_LEN := 240
const UPDATE_INTERVAL := 0.5

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable) — mirrors the TSX ring-buffer maths
# ----------------------------------------------------------------------------

static func ring_stats(samples_ms: Array) -> Dictionary:
	## samples_ms: newest-last frame times in ms. Returns fps / p95 / worst /
	## count exactly like FrameMeter.tsx: the P95 window takes newest samples
	## until 2000 ms accumulate, sorts them and reads ceil(0.95n)-1; worst is
	## the max over the whole ring since the last reset.
	var n := samples_ms.size()
	if n == 0:
		return {"fps": 0, "percentile": 0, "worst": 0, "count": 0}
	var window: Array = []
	var sum := 0.0
	for i in range(n - 1, -1, -1):
		if sum >= 2000.0 and not window.is_empty():
			break
		sum += float(samples_ms[i])
		window.append(float(samples_ms[i]))
	var worst := 0.0
	for v in samples_ms:
		worst = maxf(worst, float(v))
	window.sort()
	var wc := window.size()
	var fps := int(round(1000.0 * float(wc) / sum)) if sum > 0.0 else 0
	var idx := clampi(int(ceil(0.95 * float(wc))) - 1, 0, wc - 1)
	var percentile := int(round(float(window[idx])))
	return {
		"fps": fps,
		"percentile": percentile,
		"worst": int(round(worst)),
		"count": wc,
	}


# ----------------------------------------------------------------------------
# Instance
# ----------------------------------------------------------------------------

var _open := false
var _ring: Array = []
var _ring_cursor := 0
var _last_previous := 0.0
var _shown_accum := 0.0
var _sample: Dictionary = {"fps": 0, "percentile": 0, "worst": 0, "count": 0}

var _pill: Button
var _pill_lbl: Label
var _detail: PanelContainer
var _size_lbl: Label
var _p95_lbl: Label
var _worst_lbl: Label


func _ready() -> void:
	name = "FrameMeterLabel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_ui()


func _build_ui() -> void:
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)

	var anchor := VBoxContainer.new()
	anchor.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
	anchor.alignment = BoxContainer.ALIGNMENT_END
	anchor.add_theme_constant_override("separation", 6)
	anchor.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(anchor)

	_detail = PanelContainer.new()
	_detail.visible = false
	_detail.custom_minimum_size = Vector2(240.0, 0.0)
	_detail.add_theme_stylebox_override("panel", UiStyleBuilder.make_panel_style(
		UiStyleBuilder.COL_AMBER_GLASS, UiStyleBuilder.COL_AMBER_BORDER, 14, 1, 12, 10))
	anchor.add_child(_detail)
	var dv := VBoxContainer.new()
	dv.add_theme_constant_override("separation", 4)
	_detail.add_child(dv)
	var dhead := HBoxContainer.new()
	dhead.add_theme_constant_override("separation", 8)
	dv.add_child(dhead)
	dhead.add_child(UiStyleBuilder.make_title_label("世界画面", 13))
	var dspacer := Control.new()
	dspacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	dhead.add_child(dspacer)
	_size_lbl = UiStyleBuilder.make_body_label("0 × 0", 11, UiStyleBuilder.COL_MUTED)
	dhead.add_child(_size_lbl)
	_p95_lbl = UiStyleBuilder.make_body_label("近两秒 P95 0 ms", 12)
	dv.add_child(_p95_lbl)
	_worst_lbl = UiStyleBuilder.make_body_label("最长一帧 0 ms", 12)
	dv.add_child(_worst_lbl)
	dv.add_child(UiStyleBuilder.make_body_label("按世界画面提交间隔统计，静止时可能主动节电。", 10, UiStyleBuilder.COL_MUTED))
	var dfoot := HBoxContainer.new()
	dfoot.add_theme_constant_override("separation", 8)
	dv.add_child(dfoot)
	var reset_btn := UiStyleBuilder.make_amber_pill_button("重新计时", Vector2(92, 30))
	reset_btn.pressed.connect(reset_meter)
	dfoot.add_child(reset_btn)
	var close_btn := UiStyleBuilder.make_amber_pill_button("关闭读数", Vector2(92, 30))
	close_btn.pressed.connect(func() -> void:
		visible = false
		closed.emit()
	)
	dfoot.add_child(close_btn)

	_pill = Button.new()
	_pill.custom_minimum_size = Vector2(120.0, 32.0)
	_pill.focus_mode = Control.FOCUS_NONE
	UiStyleBuilder.apply_button_states(_pill, false, UiStyleBuilder.COL_AMBER_BORDER, 10, 10, 5)
	var prow := HBoxContainer.new()
	prow.add_theme_constant_override("separation", 6)
	prow.alignment = BoxContainer.ALIGNMENT_CENTER
	prow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_pill.add_child(prow)
	var dot := ColorRect.new()
	dot.custom_minimum_size = Vector2(7.0, 7.0)
	dot.color = UiStyleBuilder.COL_EMERALD
	dot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	prow.add_child(dot)
	_pill_lbl = UiStyleBuilder.make_body_label("… FPS", 12)
	_pill_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	prow.add_child(_pill_lbl)
	_pill.pressed.connect(_toggle_open)
	anchor.add_child(_pill)


func _process(delta: float) -> void:
	if not visible:
		_last_previous = 0.0
		return
	var now := Time.get_ticks_msec() / 1000.0
	if _last_previous <= 0.0:
		_last_previous = now
		return
	var ms := (now - _last_previous) * 1000.0
	_last_previous = now
	if ms <= 0.0:
		return
	_ring.append(ms)
	if _ring.size() > RING_LEN:
		_ring.remove_at(0)
	_shown_accum += delta
	if _shown_accum < UPDATE_INTERVAL or _ring.size() < 2:
		return
	_shown_accum = 0.0
	_sample = ring_stats(_ring)
	_refresh_text()


func show_meter(open_detail: bool = false) -> void:
	visible = true
	_open = open_detail
	_detail.visible = _open
	_reset_state()


func hide_meter() -> void:
	visible = false


func reset_meter() -> void:
	_reset_state()
	_sample = ring_stats([])
	_refresh_text()


func _reset_state() -> void:
	_ring.clear()
	_ring_cursor = 0
	_last_previous = 0.0
	_shown_accum = 0.0


func _toggle_open() -> void:
	_open = not _open
	_detail.visible = _open


func _refresh_text() -> void:
	var fps := int(_sample.get("fps", 0))
	var count := int(_sample.get("count", 0))
	var resting := count == 0
	_pill_lbl.text = "%s FPS%s" % [str(fps) if count > 0 else "…", " · 静止" if resting else ""]
	var vp := get_viewport_rect().size
	_size_lbl.text = "%d × %d" % [int(vp.x), int(vp.y)]
	_p95_lbl.text = "近两秒 P95 %d ms" % int(_sample.get("percentile", 0))
	_worst_lbl.text = "最长一帧 %d ms" % int(_sample.get("worst", 0))