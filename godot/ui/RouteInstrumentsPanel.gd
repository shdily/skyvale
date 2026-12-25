class_name RouteInstrumentsPanel
extends Control
## Ported from src/world/ui/RouteInstruments.tsx (155 lines) — the route-side
## instrument cluster: TravelMenu toggle with expandable action rail, reusable
## FoldButton, VoyageJournal (unread-badge travel log dialog) and the
## LandscapePlay portrait curtain that defers play until the phone is turned.

signal closed()
signal travel_menu_toggled(open: bool)
signal travel_action_pressed(action_id: String)
signal journal_opened()
signal journal_closed()

const TONE_LABELS: Dictionary = {"success": "收获", "warning": "提醒", "default": "见闻"}
const JOURNAL_LIMIT := 24

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func tone_label(tone: String) -> String:
	return str(TONE_LABELS.get(tone, "见闻"))


static func journal_entries(journal: Array, limit: int = JOURNAL_LIMIT) -> Array:
	## Newest-first slice for the journal dialog (TSX records.slice().reverse()).
	var out: Array = []
	var start := maxi(0, journal.size() - limit)
	for i in range(journal.size() - 1, start - 1, -1):
		out.append(journal[i])
	return out


static func unread_count(journal: Array, read_id: int) -> int:
	var n := 0
	for item_v in journal:
		var item: Dictionary = item_v as Dictionary
		if int(item.get("id", 0)) > read_id:
			n += 1
	return n


static func latest_id(journal: Array) -> int:
	var newest := 0
	for item_v in journal:
		newest = maxi(newest, int((item_v as Dictionary).get("id", 0)))
	return newest


static func is_portrait_curtain_needed(win_size: Vector2, touch: bool) -> bool:
	## Mirrors the TSX media query: (pointer: coarse) and (orientation: portrait)
	## and (max-width: 700px).
	if not touch:
		return false
	if win_size.x <= 0.0 or win_size.y <= 0.0:
		return false
	return win_size.y > win_size.x * 1.1 and minf(win_size.x, win_size.y) <= 700.0


# ----------------------------------------------------------------------------
# Instance state & UI
# ----------------------------------------------------------------------------

var _menu_open := false
var _read_journal_id := 0
var _started := false

var _root: Control
var _toggle_btn: Button
var _toggle_lbl: Label
var _toggle_icon: Control
var _actions_row: HBoxContainer
var _journal_btn: Button
var _journal_badge: PanelContainer
var _dialog_backdrop: ColorRect
var _dialog_panel: PanelContainer
var _journal_list: VBoxContainer
var _curtain: _PortraitCurtain


func _ready() -> void:
	name = "RouteInstrumentsPanel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_ui()
	get_viewport().size_changed.connect(sync_orientation)


func _build_ui() -> void:
	_root = UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(_root)

	# Top-right travel instrument cluster
	var cluster := VBoxContainer.new()
	cluster.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
	cluster.alignment = BoxContainer.ALIGNMENT_END
	cluster.add_theme_constant_override("separation", 8)
	cluster.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_root.add_child(cluster)

	var toggle_row := HBoxContainer.new()
	toggle_row.add_theme_constant_override("separation", 8)
	toggle_row.alignment = BoxContainer.ALIGNMENT_END
	cluster.add_child(toggle_row)

	_journal_btn = Button.new()
	_journal_btn.custom_minimum_size = Vector2(88.0, 40.0)
	_journal_btn.focus_mode = Control.FOCUS_NONE
	UiStyleBuilder.apply_button_states(_journal_btn, false, UiStyleBuilder.COL_AMBER_BORDER, 12, 10, 6)
	var jrow := HBoxContainer.new()
	jrow.add_theme_constant_override("separation", 6)
	jrow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_journal_btn.add_child(jrow)
	var letter_icon := VoyageIconSet.make_icon("letter", 18.0, UiStyleBuilder.COL_AMBER_BRIGHT)
	letter_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	jrow.add_child(letter_icon)
	var jlbl := UiStyleBuilder.make_body_label("记录", 12)
	jlbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	jrow.add_child(jlbl)
	_journal_badge = UiStyleBuilder.make_badge("0", Color(0.72, 0.30, 0.20, 0.92), UiStyleBuilder.COL_CREAM, 10)
	_journal_badge.visible = false
	_journal_badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	jrow.add_child(_journal_badge)
	_journal_btn.pressed.connect(_open_journal)
	toggle_row.add_child(_journal_btn)

	_toggle_btn = Button.new()
	_toggle_btn.custom_minimum_size = Vector2(96.0, 40.0)
	_toggle_btn.focus_mode = Control.FOCUS_NONE
	UiStyleBuilder.apply_button_states(_toggle_btn, false, UiStyleBuilder.COL_AMBER_BORDER, 12, 10, 6)
	var trow := HBoxContainer.new()
	trow.add_theme_constant_override("separation", 6)
	trow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_toggle_btn.add_child(trow)
	_toggle_icon = VoyageIconSet.make_icon("bag", 18.0, UiStyleBuilder.COL_AMBER_BRIGHT)
	_toggle_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	trow.add_child(_toggle_icon)
	_toggle_lbl = UiStyleBuilder.make_body_label("菜单", 12)
	_toggle_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	trow.add_child(_toggle_lbl)
	_toggle_btn.pressed.connect(_set_menu_open.bind(not _menu_open))
	toggle_row.add_child(_toggle_btn)

	_actions_row = HBoxContainer.new()
	_actions_row.add_theme_constant_override("separation", 8)
	_actions_row.alignment = BoxContainer.ALIGNMENT_END
	_actions_row.visible = false
	cluster.add_child(_actions_row)

	# Journal dialog (hidden until opened)
	_dialog_backdrop = UiStyleBuilder.make_amber_backdrop()
	_dialog_backdrop.visible = false
	_dialog_backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(_dialog_backdrop)
	var dcenter := CenterContainer.new()
	dcenter.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dcenter.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_dialog_backdrop.add_child(dcenter)
	_dialog_panel = PanelContainer.new()
	_dialog_panel.custom_minimum_size = Vector2(520.0, 420.0)
	_dialog_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(20, 18, 14))
	dcenter.add_child(_dialog_panel)
	var dv := VBoxContainer.new()
	dv.add_theme_constant_override("separation", 10)
	_dialog_panel.add_child(dv)
	var dhead := HBoxContainer.new()
	dhead.add_theme_constant_override("separation", 10)
	dv.add_child(dhead)
	var dhead_v := VBoxContainer.new()
	dhead_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	dhead.add_child(dhead_v)
	dhead_v.add_child(UiStyleBuilder.make_title_label("旅途记录", 17))
	dhead_v.add_child(UiStyleBuilder.make_body_label("本次游玩 · 最近 %d 条" % JOURNAL_LIMIT, 11, UiStyleBuilder.COL_MUTED))
	var dclose := UiStyleBuilder.make_circle_close_button(34.0)
	dclose.pressed.connect(_close_journal)
	dhead.add_child(dclose)
	dv.add_child(UiStyleBuilder.make_amber_divider(2))
	var dscroll := ScrollContainer.new()
	dscroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	dscroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	dv.add_child(dscroll)
	_journal_list = VBoxContainer.new()
	_journal_list.add_theme_constant_override("separation", 8)
	_journal_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	dscroll.add_child(_journal_list)

	# Portrait curtain (LandscapePlay)
	_curtain = _PortraitCurtain.new()
	_curtain.visible = false
	add_child(_curtain)


## Register a travel action button in the expandable rail (Main wires ids to
## the existing overlay open functions).
func register_travel_action(action_id: String, label: String, icon_name: String = "map") -> void:
	var btn := UiStyleBuilder.make_amber_pill_button(label, Vector2(96, 38))
	btn.pressed.connect(func() -> void: travel_action_pressed.emit(action_id))
	_actions_row.add_child(btn)


func show_panel() -> void:
	visible = true
	sync_orientation()


func hide_panel() -> void:
	visible = false
	_set_menu_open(false)
	_close_journal()


func _set_menu_open(open: bool) -> void:
	if _menu_open == open:
		return
	_menu_open = open
	_actions_row.visible = open
	_toggle_lbl.text = "收起" if open else "菜单"
	var want_kind := "close" if open else "bag"
	if _toggle_icon != null and is_instance_valid(_toggle_icon) and _toggle_icon.has_method("set_glyph_kind"):
		_toggle_icon.call("set_glyph_kind", want_kind)
	else:
		var new_icon := VoyageIconSet.make_icon(want_kind, 18.0, UiStyleBuilder.COL_AMBER_BRIGHT)
		new_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
		if _toggle_icon != null and is_instance_valid(_toggle_icon):
			_toggle_icon.queue_free()
		var trow := _toggle_btn.get_child(0) as HBoxContainer
		if trow != null:
			trow.add_child(new_icon)
			trow.move_child(new_icon, 0)
		_toggle_icon = new_icon
	UiStyleBuilder.apply_button_states(_toggle_btn, open, UiStyleBuilder.COL_AMBER_BORDER, 12, 10, 6)
	travel_menu_toggled.emit(open)


func _open_journal() -> void:
	var journal: Array = WorldState.voyage_journal
	for ch in _journal_list.get_children():
		ch.queue_free()
	var entries := journal_entries(journal)
	if entries.is_empty():
		_journal_list.add_child(UiStyleBuilder.make_body_label("沿途发现、奖励和操作提示会收在这里。", 13, UiStyleBuilder.COL_MUTED))
	for item_v in entries:
		var item: Dictionary = item_v as Dictionary
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 10)
		var tone := str(item.get("tone", "default"))
		var tone_color := UiStyleBuilder.COL_EMERALD if tone == "success" else (UiStyleBuilder.COL_CORAL if tone == "warning" else UiStyleBuilder.COL_SUBTEXT)
		row.add_child(UiStyleBuilder.make_badge(tone_label(tone), Color(0.24, 0.15, 0.09, 0.85), tone_color, 11))
		var txt := UiStyleBuilder.make_body_label(str(item.get("text", "")), 13)
		txt.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		txt.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		row.add_child(txt)
		_journal_list.add_child(row)
	_dialog_backdrop.visible = true
	WorldState.ui_modal_open = true
	journal_opened.emit()


func _close_journal() -> void:
	if not _dialog_backdrop.visible:
		return
	_dialog_backdrop.visible = false
	WorldState.ui_modal_open = false
	_read_journal_id = latest_id(WorldState.voyage_journal)
	_refresh_badge()
	journal_closed.emit()


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if _curtain.visible:
		return
	if _dialog_backdrop.visible:
		if event.is_action_pressed("ui_cancel") or (
			event is InputEventKey and (event as InputEventKey).pressed
			and not (event as InputEventKey).echo
			and (event as InputEventKey).keycode == KEY_ESCAPE
		):
			_close_journal()
			get_viewport().set_input_as_handled()
		return
	if event.is_action_pressed("ui_cancel") or (
		event is InputEventKey and (event as InputEventKey).pressed
		and not (event as InputEventKey).echo
		and (event as InputEventKey).keycode == KEY_ESCAPE
	):
		if _menu_open:
			_set_menu_open(false)
			get_viewport().set_input_as_handled()


func _refresh_badge() -> void:
	var n := unread_count(WorldState.voyage_journal, _read_journal_id)
	_journal_badge.visible = n > 0
	if n > 0:
		var badge_lbl := _journal_badge.find_child("BadgeLabel", true, false) as Label
		if badge_lbl != null:
			badge_lbl.text = str(n)
	_journal_btn.tooltip_text = "旅途记录，%d 条未读" % n if n > 0 else "旅途记录"


## Reusable fold toggle (FoldButton.tsx): chevron rotates, state exposed via meta.
static func make_fold_button(label_text: String) -> Button:
	var fb := _FoldButton.new()
	fb.fold_label = label_text
	fb.custom_minimum_size = Vector2(0.0, 36.0)
	UiStyleBuilder.apply_button_states(fb, false, UiStyleBuilder.COL_AMBER_BORDER, 10, 10, 5)
	return fb


func sync_orientation() -> void:
	if not visible:
		if _curtain != null:
			_curtain.visible = false
		return
	var win := Vector2(DisplayServer.window_get_size())
	var touch := DisplayServer.is_touchscreen_available()
	var need := is_portrait_curtain_needed(win, touch)
	_curtain.visible = need
	_curtain.started = _started
	if not need:
		_started = true


class _FoldButton:
	extends Button

	signal fold_toggled(open: bool)

	var fold_label := ""
	var fold_open := false

	func _ready() -> void:
		focus_mode = Control.FOCUS_NONE
		text = fold_label
		tooltip_text = ("收起" if fold_open else "展开") + fold_label
		pressed.connect(_on_fold_pressed)

	func _on_fold_pressed() -> void:
		fold_open = not fold_open
		tooltip_text = ("收起" if fold_open else "展开") + fold_label
		fold_toggled.emit(fold_open)


class _PortraitCurtain:
	extends Control

	var started := false

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_STOP
		var v := VBoxContainer.new()
		v.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
		v.grow_horizontal = Control.GROW_DIRECTION_BOTH
		v.alignment = BoxContainer.ALIGNMENT_CENTER
		v.add_theme_constant_override("separation", 10)
		add_child(v)
		var phone := _RotationGlyphControl.new()
		phone.custom_minimum_size = Vector2(120.0, 100.0)
		phone.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		phone.mouse_filter = Control.MOUSE_FILTER_IGNORE
		v.add_child(phone)
		var t := UiStyleBuilder.make_title_label("请横屏游玩", 22, UiStyleBuilder.COL_AMBER_BRIGHT)
		t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(t)
		var b := UiStyleBuilder.make_body_label("将手机横过来，继续这段旅程。", 14)
		b.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(b)
		var s := UiStyleBuilder.make_body_label("若画面没有旋转，请关闭竖屏锁定。", 11, UiStyleBuilder.COL_MUTED)
		s.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(s)

	func _draw() -> void:
		if size.x <= 8.0 or size.y <= 8.0:
			return
		draw_rect(Rect2(Vector2.ZERO, size), Color(0.05, 0.025, 0.012, 0.92))
		var c := size * 0.5
		draw_arc(c, minf(size.x, size.y) * 0.18, 0.0, TAU, 48, Color(UiStyleBuilder.COL_AMBER_BORDER.r, UiStyleBuilder.COL_AMBER_BORDER.g, UiStyleBuilder.COL_AMBER_BORDER.b, 0.24), 2.0, true)


class _RotationGlyphControl:
	extends Control

	func _draw() -> void:
		if size.x <= 8.0 or size.y <= 8.0:
			return
		var u := size.y / 100.0
		var c := size * 0.5
		# Dashed rotation ring
		var r := 42.0 * u
		var a := 0.0
		while a < TAU:
			var a2 := minf(a + 0.16, TAU)
			draw_arc(c, r, a, a2, 6, Color(UiStyleBuilder.COL_AMBER_BORDER.r, UiStyleBuilder.COL_AMBER_BORDER.g, UiStyleBuilder.COL_AMBER_BORDER.b, 0.4), 1.6 * u, true)
			a = a2 + 0.12
		# Phone body (landscape)
		var body := Rect2(c - Vector2(34.0, 20.0) * u, Vector2(68.0, 40.0) * u)
		draw_style_box(UiStyleBuilder.make_button_style(Color(0.075, 0.216, 0.271, 1.0), UiStyleBuilder.COL_AMBER_BRIGHT, int(6.0 * u), 2, 0, 0), body)
		# Wave + sail inside
		draw_line(c + Vector2(-24.0, 8.0) * u, c + Vector2(24.0, 8.0) * u, UiStyleBuilder.COL_TEAL, 2.0 * u, true)
		var sail := PackedVector2Array([c + Vector2(0.0, -14.0) * u, c + Vector2(12.0, 4.0) * u, c + Vector2(-2.0, 4.0) * u])
		draw_polygon(sail, PackedColorArray([UiStyleBuilder.COL_AMBER_BRIGHT, UiStyleBuilder.COL_AMBER_BRIGHT, UiStyleBuilder.COL_AMBER_BRIGHT]))
		# Rotation arrow heads
		draw_polygon(PackedVector2Array([c + Vector2(r * 0.72, -r * 0.72) * 1.0, c + Vector2(r * 0.95, -r * 0.45), c + Vector2(r * 0.5, -r * 0.5)]),
			PackedColorArray([UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_AMBER]))