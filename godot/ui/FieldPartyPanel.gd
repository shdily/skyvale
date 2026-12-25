class_name FieldPartyPanel
extends Control
## Ported from src/world/ui/FieldParty.tsx (100 lines) + FieldBearing (lines 86-99).
## The旅途小队 field rail: collapsible party buttons with baked medallions,
## lead-member roster jump, switch tips, plus the compass bearing strip button.
## Party maths reuse WorldState.battle_order / companions_owned.

signal closed()
signal roster_requested()
signal member_picked(companion_id: String)
signal show_map_requested()

const DIR_CN: Array[String] = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"]
const STRIP_DIRS: Array[String] = ["东", "南", "西", "北", "东", "南", "西"]

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func build_team(owned: Dictionary, battle_order: Array) -> Array[String]:
	var team: Array[String] = []
	for oid in battle_order:
		var s := str(oid)
		if owned.has(s) and not team.has(s) and team.size() < 6:
			team.append(s)
	return team


static func can_switch(airborne: bool, landing: bool) -> bool:
	## TSX: airborne or landing blocks switching ("落地后再换伙伴").
	return not airborne and not landing


static func direction_cn(yaw_deg: float) -> String:
	## 8-way Chinese compass label for a yaw in degrees (0 = north, clockwise).
	var normalized := fposmod(yaw_deg, 360.0)
	var idx := int(round(normalized / 45.0)) % 8
	return DIR_CN[idx]


static func strip_offset(yaw_deg: float, strip_width_px: float) -> float:
	## Horizontal scroll of the 7-letter bearing strip for a yaw (px offset).
	var per := strip_width_px / 3.0
	return -fposmod(yaw_deg / 360.0, 1.0) * per * 3.0


static func switch_tip(comp_id: String, active: bool) -> String:
	if active:
		return "打开名册"
	var sp: Dictionary = GameData.get_companion(comp_id)
	var ability := str(GameData.COMPANION_ABILITY_LABELS.get(str(sp.get("ability", "")), ""))
	return "%s · %s" % [str(sp.get("name", comp_id)), ability]


# ----------------------------------------------------------------------------
# Instance state & UI
# ----------------------------------------------------------------------------

var _collapsed := false
var _tip := ""
var _tip_timer := 0.0
var _airborne := false
var _landing := false

var _rail: VBoxContainer
var _fold_btn: Button
var _members_box: VBoxContainer
var _tip_lbl: Label
var _bearing_btn: Button
var _bearing_strip: Label
var _bearing_needle: Control
var _bearing_dist: Label


func _ready() -> void:
	name = "FieldPartyPanel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_ui()
	WorldState.party_updated.connect(func(_ord: Array) -> void:
		if visible:
			_refresh()
	)
	WorldState.companion_switched.connect(func(_cid: String) -> void:
		if visible:
			_refresh()
	)


func _build_ui() -> void:
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)

	# Right-side party rail
	_rail = VBoxContainer.new()
	_rail.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT)
	_rail.offset_left = -86.0
	_rail.offset_right = -14.0
	_rail.add_theme_constant_override("separation", 8)
	_rail.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(_rail)

	_fold_btn = Button.new()
	_fold_btn.custom_minimum_size = Vector2(72.0, 44.0)
	_fold_btn.focus_mode = Control.FOCUS_NONE
	UiStyleBuilder.apply_button_states(_fold_btn, false, UiStyleBuilder.COL_AMBER_BORDER, 12, 6, 6)
	_fold_btn.pressed.connect(_toggle_collapse)
	_rail.add_child(_fold_btn)

	_members_box = VBoxContainer.new()
	_members_box.add_theme_constant_override("separation", 8)
	_members_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_rail.add_child(_members_box)

	_tip_lbl = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_AMBER_BRIGHT)
	_tip_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_tip_lbl.visible = false
	_tip_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_rail.add_child(_tip_lbl)

	# Bottom-left bearing compass button
	_bearing_btn = Button.new()
	_bearing_btn.custom_minimum_size = Vector2(190.0, 44.0)
	_bearing_btn.focus_mode = Control.FOCUS_NONE
	UiStyleBuilder.apply_button_states(_bearing_btn, false, UiStyleBuilder.COL_AMBER_BORDER, 12, 10, 6)
	_bearing_btn.tooltip_text = "方向和追踪距离，查看地图"
	var brow := HBoxContainer.new()
	brow.add_theme_constant_override("separation", 8)
	brow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_bearing_btn.add_child(brow)
	var win := PanelContainer.new()
	win.custom_minimum_size = Vector2(96.0, 28.0)
	win.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(8, 4, 2))
	win.mouse_filter = Control.MOUSE_FILTER_IGNORE
	brow.add_child(win)
	_bearing_strip = UiStyleBuilder.make_body_label("东 南 西 北 东 南 西", 11, UiStyleBuilder.COL_SUBTEXT)
	_bearing_strip.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_bearing_strip.mouse_filter = Control.MOUSE_FILTER_IGNORE
	win.add_child(_bearing_strip)
	_bearing_needle = _NeedleControl.new()
	_bearing_needle.custom_minimum_size = Vector2(22.0, 22.0)
	_bearing_needle.mouse_filter = Control.MOUSE_FILTER_IGNORE
	brow.add_child(_bearing_needle)
	_bearing_dist = UiStyleBuilder.make_body_label("-- m", 11, UiStyleBuilder.COL_AMBER_BRIGHT)
	_bearing_dist.mouse_filter = Control.MOUSE_FILTER_IGNORE
	brow.add_child(_bearing_dist)
	_bearing_btn.pressed.connect(func() -> void: show_map_requested.emit())
	safe.add_child(_bearing_btn)
	_bearing_btn.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
	_bearing_btn.offset_left = 14.0
	_bearing_btn.offset_top = -58.0


func show_rail() -> void:
	visible = true
	_refresh()


func hide_rail() -> void:
	visible = false


func _process(delta: float) -> void:
	if _tip_timer > 0.0:
		_tip_timer -= delta
		if _tip_timer <= 0.0:
			_tip_lbl.visible = false


func set_flight_state(airborne: bool, landing: bool) -> void:
	_airborne = airborne
	_landing = landing


## Compass strip driver (FieldBearing.tsx): yaw in degrees, distance in metres.
func set_bearing(yaw_deg: float, distance_m: float) -> void:
	_bearing_strip.text = _bearing_text(yaw_deg)
	_bearing_dist.text = "%d m" % int(round(distance_m))
	if _bearing_needle != null:
		_bearing_needle.rotation_degrees = yaw_deg
		_bearing_needle.queue_redraw()


static func _bearing_text(yaw_deg: float) -> String:
	## Scrolled 7-letter strip centred on the current facing (TSX strip span).
	var center_idx := int(round(fposmod(yaw_deg, 360.0) / 45.0)) % 8
	var base := DIR_CN[center_idx]
	return "%s · %s %s" % [STRIP_DIRS[0], base, direction_cn(yaw_deg + 180.0)]


func _toggle_collapse() -> void:
	_collapsed = not _collapsed
	_refresh()


func _notify(message: String) -> void:
	_tip = message
	_tip_lbl.text = message
	_tip_lbl.visible = true
	_tip_timer = 1.8


func _pick(id: String) -> void:
	if _collapsed:
		_collapsed = false
		_refresh()
		return
	if not can_switch(_airborne, _landing):
		_notify("落地后再换伙伴")
		return
	if id == WorldState.active_companion:
		roster_requested.emit()
		return
	WorldState.switch_companion(id)
	member_picked.emit(id)
	_notify(switch_tip(id, false))
	_refresh()


func _refresh() -> void:
	_fold_btn.text = "▲" if not _collapsed else "▼"
	_fold_btn.tooltip_text = "收起队伍" if not _collapsed else "展开队伍"
	for ch in _members_box.get_children():
		ch.queue_free()
	var team := build_team(WorldState.companions_owned, WorldState.battle_order)
	if team.is_empty():
		return
	var guide := WorldState.active_companion if WorldState.companions_owned.has(WorldState.active_companion) else team[0]
	var shown: Array[String] = [guide] if _collapsed else team
	for id in shown:
		var lead := id == WorldState.active_companion
		var slot := "★" if team.find(id) < 0 else str(team.find(id) + 1)
		var btn := Button.new()
		btn.custom_minimum_size = Vector2(72.0, 60.0)
		btn.focus_mode = Control.FOCUS_NONE
		UiStyleBuilder.apply_button_states(btn, lead, UiStyleBuilder.COL_AMBER_BORDER if not lead else UiStyleBuilder.COL_AMBER_BORDER_STRONG, 12, 4, 4)
		var medallion := PartnerMarkRig.make_party_medallion(id, lead, slot, 44.0)
		medallion.mouse_filter = Control.MOUSE_FILTER_IGNORE
		btn.add_child(medallion)
		btn.tooltip_text = switch_tip(id, lead)
		btn.pressed.connect(_pick.bind(id))
		_members_box.add_child(btn)


class _NeedleControl:
	extends Control

	func _draw() -> void:
		if size.x <= 2.0 or size.y <= 2.0:
			return
		var u := size.y / 24.0
		var c := size * 0.5
		var pts := PackedVector2Array([
			c + Vector2(0.0, -11.0) * u,
			c + Vector2(9.0, 9.0) * u,
			c + Vector2(0.0, 4.0) * u,
			c + Vector2(-9.0, 9.0) * u,
		])
		draw_polygon(pts, PackedColorArray([
			UiStyleBuilder.COL_AMBER_BRIGHT, UiStyleBuilder.COL_AMBER_BRIGHT,
			UiStyleBuilder.COL_AMBER_BRIGHT, UiStyleBuilder.COL_AMBER_BRIGHT]))
		draw_polyline(pts, Color(0.33, 0.22, 0.27, 1.0), 1.6 * u, true)
		var half := PackedVector2Array([
			c + Vector2(0.0, -8.0) * u,
			c + Vector2(6.0, 6.0) * u,
			c + Vector2(0.0, 3.0) * u,
		])
		draw_polygon(half, PackedColorArray([UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_AMBER]))