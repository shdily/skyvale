class_name CompanionAbilityPanel
extends Control
## Ported from src/world/ui/CompanionAbilityControls.tsx (125 lines) — the
## flight/ability control cluster: hold-to-climb button beside the landing
## button, stamina readout meter, ability button with cooldown states and the
## trial-phase hint line. Feedback store mirrors createCompanionAbilityFeedback.

signal closed()
signal ability_activated(restore_focus: bool)
signal climb_changed(down: bool)

const STAGE_READY := "ready"
const STAGE_XROSSED := "crossed"

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func ability_button_label(airborne: bool, landing: bool, label: String) -> String:
	## TSX: landing -> 着陆中, airborne -> 降落, else the ability label.
	if landing:
		return "着陆中"
	if airborne:
		return "降落"
	return label


static func ability_status_text(cooldown_seconds: int, landing: bool) -> String:
	if cooldown_seconds > 0:
		return "%d 秒" % cooldown_seconds
	return "[E]" if not landing else "着陆中"


static func is_cooling_down(cooldown_seconds: int, landing: bool) -> bool:
	return cooldown_seconds > 0 or landing


static func climb_enabled(airborne: bool, landing: bool) -> bool:
	return airborne and not landing


static func trial_hint_text(ability: String, route_hint: String, stage: String, passed_thorns: bool) -> String:
	var label := str(GameData.COMPANION_ABILITY_LABELS.get(ability, ability))
	if stage == STAGE_READY:
		return "在起点使用「%s」 [E]" % label
	if ability == "guard" and passed_thorns:
		return "已穿过棘纹，走到新芽旁"
	return route_hint


static func stamina_percent(stamina01: float) -> int:
	return int(ceil(stamina01 * 100.0))


static func _ability_glyph(ability: String) -> String:
	match ability:
		"flight":
			return "flight"
		"guard":
			return "guard"
		"assist":
			return "assist"
	return "touch"


## UI-PORT: headless-suite factory for the inner feedback store.
static func make_store() -> RefCounted:
	return AbilityFeedbackStore.new()


# ----------------------------------------------------------------------------
# Feedback store (RefCounted, mirrors the TSX closure store)
# ----------------------------------------------------------------------------

class AbilityFeedbackStore:
	extends RefCounted

	signal changed()

	var cooldown_seconds := 0
	var airborne := false
	var landing := false
	var stamina := 100
	var stage := STAGE_READY

	func update_flight(new_airborne: bool, new_landing: bool, stamina01: float) -> void:
		var percent: int = CompanionAbilityPanel.stamina_percent(stamina01)
		if airborne == new_airborne and landing == new_landing and stamina == percent:
			return
		airborne = new_airborne
		landing = new_landing
		stamina = percent
		changed.emit()

	func update(seconds: int, trial_stage: String = "") -> void:
		var st := trial_stage if trial_stage != "" else stage
		if cooldown_seconds == seconds and stage == st:
			return
		cooldown_seconds = seconds
		stage = st
		changed.emit()

	func get_flight() -> Dictionary:
		return {"airborne": airborne, "landing": landing, "stamina": stamina}


# ----------------------------------------------------------------------------
# Instance
# ----------------------------------------------------------------------------

var store := AbilityFeedbackStore.new()
var _trial_ability := "flight"
var _trial_route_hint := ""
var _ability_label := "乘风飞行"
var _airborne := false
var _landing := false

var _hint_lbl: Label
var _ability_btn: Button
var _ability_status_lbl: Label
var _climb_btn: Button
var _stamina_bar: ProgressBar
var _stamina_lbl: Label


func _ready() -> void:
	name = "CompanionAbilityPanel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_ui()
	store.changed.connect(_refresh)


func _build_ui() -> void:
	var safe := UiStyleBuilder.make_safe_area_root("SafeAreaRoot")
	add_child(safe)

	var row := HBoxContainer.new()
	row.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	row.offset_top = -96.0
	row.offset_bottom = -24.0
	row.grow_horizontal = Control.GROW_DIRECTION_BOTH
	row.add_theme_constant_override("separation", 10)
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.add_child(row)

	# Trial phase hint (left)
	_hint_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_SUBTEXT)
	_hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_hint_lbl.custom_minimum_size = Vector2(260.0, 0.0)
	_hint_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_hint_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	row.add_child(_hint_lbl)

	# Ability button (center)
	_ability_btn = Button.new()
	_ability_btn.custom_minimum_size = Vector2(150.0, 52.0)
	_ability_btn.focus_mode = Control.FOCUS_NONE
	UiStyleBuilder.apply_button_states(_ability_btn, false, UiStyleBuilder.COL_AMBER_BORDER, 14, 14, 8)
	var arow := HBoxContainer.new()
	arow.add_theme_constant_override("separation", 8)
	arow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ability_btn.add_child(arow)
	var ability_icon := VoyageIconSet.make_icon("flight", 20.0, UiStyleBuilder.COL_AMBER_BRIGHT)
	ability_icon.name = "AbilityIcon"
	ability_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	arow.add_child(ability_icon)
	_ability_status_lbl = UiStyleBuilder.make_body_label("", 13)
	_ability_status_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	arow.add_child(_ability_status_lbl)
	_ability_btn.pressed.connect(func() -> void:
		if _ability_btn.disabled:
			return
		ability_activated.emit(false)
	)
	row.add_child(_ability_btn)

	# Climb hold button (right, only while airborne)
	_climb_btn = Button.new()
	_climb_btn.custom_minimum_size = Vector2(110.0, 64.0)
	_climb_btn.focus_mode = Control.FOCUS_NONE
	UiStyleBuilder.apply_button_states(_climb_btn, true, UiStyleBuilder.COL_AMBER_BORDER_STRONG, 14, 10, 6)
	var crow := VBoxContainer.new()
	crow.add_theme_constant_override("separation", 2)
	crow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_climb_btn.add_child(crow)
	var climb_lbl := UiStyleBuilder.make_title_label("升空", 14, UiStyleBuilder.COL_INK_DARK)
	climb_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	climb_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	crow.add_child(climb_lbl)
	var kbd := UiStyleBuilder.make_body_label("空格", 10, UiStyleBuilder.COL_INK_DARK)
	kbd.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	kbd.mouse_filter = Control.MOUSE_FILTER_IGNORE
	crow.add_child(kbd)
	_climb_btn.button_down.connect(func() -> void: climb_changed.emit(true))
	_climb_btn.button_up.connect(func() -> void: climb_changed.emit(false))
	row.add_child(_climb_btn)

	# Stamina readout (far right)
	var st_box := VBoxContainer.new()
	st_box.add_theme_constant_override("separation", 3)
	st_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	row.add_child(st_box)
	_stamina_lbl = UiStyleBuilder.make_body_label("", 11, UiStyleBuilder.COL_MUTED)
	_stamina_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	st_box.add_child(_stamina_lbl)
	_stamina_bar = UiStyleBuilder.make_progress_bar(UiStyleBuilder.COL_TEAL, UiStyleBuilder.COL_AMBER_SUNKEN, 8.0)
	_stamina_bar.custom_minimum_size = Vector2(90.0, 8.0)
	_stamina_bar.min_value = 0.0
	_stamina_bar.max_value = 100.0
	_stamina_bar.show_percentage = false
	_stamina_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	st_box.add_child(_stamina_bar)


func show_panel(trial_ability: String = "flight", route_hint: String = "", ability_label: String = "") -> void:
	_trial_ability = trial_ability
	_trial_route_hint = route_hint
	_ability_label = ability_label if ability_label != "" else str(GameData.COMPANION_ABILITY_LABELS.get(trial_ability, "伙伴能力"))
	visible = true
	_refresh()


func hide_panel() -> void:
	visible = false


func set_trial(ability: String, route_hint: String) -> void:
	_trial_ability = ability
	_trial_route_hint = route_hint
	if visible:
		_refresh()


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if event is InputEventKey:
		var ke := event as InputEventKey
		if ke.pressed and not ke.echo and ke.keycode == KEY_E:
			if not is_cooling_down(store.cooldown_seconds, store.landing):
				ability_activated.emit(false)
				get_viewport().set_input_as_handled()
		elif ke.pressed and not ke.echo and ke.keycode == KEY_SPACE:
			if climb_enabled(store.airborne, store.landing):
				climb_changed.emit(true)
				get_viewport().set_input_as_handled()
		elif ke.is_released() and ke.keycode == KEY_SPACE:
			if climb_enabled(store.airborne, store.landing):
				climb_changed.emit(false)
				get_viewport().set_input_as_handled()


func _refresh() -> void:
	var flight := store.get_flight()
	_airborne = bool(flight["airborne"])
	_landing = bool(flight["landing"])
	var stamina: int = int(flight["stamina"])

	_hint_lbl.text = trial_hint_text(_trial_ability, _trial_route_hint, store.stage, store.stage == STAGE_XROSSED and _trial_ability == "guard")
	_ability_status_lbl.text = "%s %s" % [ability_button_label(_airborne, _landing, _ability_label), ability_status_text(store.cooldown_seconds, _landing)]
	var cooling := is_cooling_down(store.cooldown_seconds, _landing)
	_ability_btn.disabled = cooling
	UiStyleBuilder.apply_button_states(_ability_btn, not cooling, UiStyleBuilder.COL_AMBER_BORDER, 14, 14, 8)

	# Ability icon swaps to land glyph while airborne
	var icon := find_child("AbilityIcon", true, false)
	if icon != null and icon.has_method("set_glyph_kind"):
		var want := "land" if _airborne else _ability_glyph(_trial_ability)
		# Voyage names must be mapped to atlas kinds before set_glyph_kind.
		var atlas_kind := str(VoyageIconSet.GLYPH_MAP.get(want, "wing"))
		icon.call("set_glyph_kind", atlas_kind)

	_climb_btn.visible = climb_enabled(_airborne, _landing)

	var show_stamina := _airborne or stamina < 100
	_stamina_lbl.visible = show_stamina
	_stamina_bar.visible = show_stamina
	if show_stamina:
		_stamina_lbl.text = "%s %d%%" % ["飞行体力" if _airborne else "体力恢复", stamina]
		_stamina_bar.value = stamina