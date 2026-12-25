class_name PetBattleOverlay
extends Control
## Edge-anchored battle HUD. Keep the arena clear of persistent text panels.
const Crest := preload("res://ui/BattleCrest.gd")
const Medal := preload("res://ui/BattleMedal.gd")

signal battle_closed(result: Dictionary)
signal battle_vfx_event(kind: String, payload: Dictionary)

var _engine_script: GDScript = null
var _stage_rig: Node = null
var _enemy_id: String = ""
var _enemy_def: Dictionary = {}
var _context: Dictionary = {}
var _state: Dictionary = {}
var _busy: bool = false
var _settled: bool = false
var _last_result: Dictionary = {}
var _triggered_break_indices: Dictionary = {}
var _turn_count: int = 1

var _safe_root: Control
var _fx_layer: Control
var _flash_rect: ColorRect
var _crest: Crest
var _feed_lbl: Label
var _feed_fade: Tween
var _swap_strip: HBoxContainer
var _skill_buttons: Dictionary = {}
var _skill_meta: Dictionary = {}
var _skill_grid: GridContainer
var _skill_cat_cache: Variant = null
# Inventory items and the capture engine have separate identifiers.
const CAPTURE_TOOLS := {"ball_stone":"capture_net","ball_copper":"refined_net",
	"ball_silver":"astral_ball","ball_gold":"resonance_ball"}
var _throws: Dictionary = {}
var _bag: Dictionary = {}
var _item_row: HBoxContainer
var _item_buttons: Dictionary = {}
var _bag_button: Button
var _flee: Button
var _more: Button
var _page := 0
var _active_id := ""
var _held := ""
var _inspected := ""
var _hold_timer: Tween
var _generation := 0

# Boss Knowledge Break-Shield modal
var _break_backdrop: Control
var _break_card: PanelContainer
var _break_title_lbl: Label
var _break_prompt_lbl: Label
var _break_options_box: VBoxContainer
var _break_feedback_lbl: Label
var _active_break_phase: Dictionary = {}

# Victory / Defeat settlement modal
var _settlement_backdrop: Control
var _settlement_card: PanelContainer
var _settlement_title: Label
var _seal: TextureRect
var _settlement_body: Label
var _settlement_reward: Label
var _settlement_btn: Button


func _ready() -> void:
	name = "PetBattleOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_engine_script = load("res://core/PetBattleEngine.gd") as GDScript
	_build_ui()
	_apply_safe_area()
	resized.connect(_apply_safe_area)


func _apply_safe_area() -> void:
	if _safe_root == null:
		return
	var vp_size := get_viewport_rect().size
	if vp_size.x <= 1.0 or vp_size.y <= 1.0:
		return
	var win_size := Vector2(DisplayServer.window_get_size())
	var safe := DisplayServer.get_display_safe_area()
	var inset_l := 0.0
	var inset_t := 0.0
	var inset_r := 0.0
	var inset_b := 0.0
	if (OS.has_feature("android") or OS.has_feature("ios")) and win_size.x > 0.0 and win_size.y > 0.0 and safe.size.x > 0 and safe.size.y > 0:
		var sx := vp_size.x / win_size.x
		var sy := vp_size.y / win_size.y
		inset_l = clampf(float(safe.position.x) * sx, 0.0, 64.0)
		inset_t = clampf(float(safe.position.y) * sy, 0.0, 40.0)
		inset_r = clampf((win_size.x - float(safe.position.x + safe.size.x)) * sx, 0.0, 64.0)
		inset_b = clampf((win_size.y - float(safe.position.y + safe.size.y)) * sy, 0.0, 40.0)
	_safe_root.offset_left = inset_l
	_safe_root.offset_top = inset_t
	_safe_root.offset_right = -inset_r
	_safe_root.offset_bottom = -inset_b


func set_stage_rig(rig: Node) -> void:
	_stage_rig = rig


func start_battle(enemy_id: String, context: Dictionary = {}) -> void:
	if _engine_script == null:
		_engine_script = load("res://core/PetBattleEngine.gd") as GDScript
	_enemy_id = enemy_id
	_enemy_def = _lookup_enemy_def(enemy_id)
	_context = context.duplicate(true)
	_generation += 1
	_active_id = ""
	_held = ""
	_safe_root.show()
	_fx_layer.show()
	_busy = false
	_settled = false
	_turn_count = 1
	_last_result = {}
	_triggered_break_indices.clear()
	_throws.clear()
	_active_break_phase = {}
	# Both backdrops are created in _build_ui. A caller that opens the battle before
	# the overlay has entered the tree (the QA capture sequence does exactly this)
	# would otherwise assign to nil and abort the whole capture run.
	if _settlement_backdrop != null and is_instance_valid(_settlement_backdrop):
		_settlement_backdrop.visible = false
	if _break_backdrop != null and is_instance_valid(_break_backdrop):
		_break_backdrop.visible = false
	visible = true
	WorldState.ui_modal_open = true

	var bonus := bool(context.get("bonus", false))
	_state = _engine_script.call("begin_battle", enemy_id, bonus) as Dictionary
	_refresh_view()

	var foe: Dictionary = _state.get("foe", {}) as Dictionary
	var team: Array = _state.get("team", []) as Array
	var active_pet: Dictionary = team[0] as Dictionary if not team.is_empty() else {}
	battle_vfx_event.emit("enter", {
		"enemy_id": enemy_id,
		"enemy_def": _enemy_def,
		"foe": foe,
		"pet": active_pet,
		"context": _context,
	})
	_push_feed("轻触出招  ·  长按查看招式  ·  点头像换宠")


func close_battle() -> void:
	_generation += 1
	_held = ""
	# Clear any in-flight effect immediately. They would otherwise drain back to the
	# pool over the next second or two, which is harmless but leaves numbers hanging
	# over the world for a moment after the battle is gone.
	if _action_vfx != null and is_instance_valid(_action_vfx) and _action_vfx.has_method("cancel_all"):
		_action_vfx.call("cancel_all")
	visible = false
	if _break_backdrop != null and is_instance_valid(_break_backdrop):
		_break_backdrop.visible = false
	if _settlement_backdrop != null and is_instance_valid(_settlement_backdrop):
		_settlement_backdrop.visible = false
	WorldState.ui_modal_open = false
	battle_vfx_event.emit("exit", {"result": _last_result})
	battle_closed.emit(_last_result)


func trigger_qa_fx_showcase() -> void:
	## Deterministic visual showcase hook for automated QA screenshot 09_pet_battle_3d_fx.png
	if not visible or _state.is_empty():
		return
	var team: Array = _state.get("team", []) as Array
	var active_idx := clampi(int(_state.get("active", 0)), 0, maxi(0, team.size() - 1))
	var pet: Dictionary = team[active_idx] as Dictionary if not team.is_empty() else {}
	var elem_key := str(pet.get("element_key", "wind"))
	var sig_name := str(pet.get("signature", "风羽回旋"))
	_push_feed("✦   %s   ✦" % sig_name)
	_spawn_floating_number("-64 克制!", UiStyleBuilder.COL_AMBER_BRIGHT, true, true)
	_spawn_floating_number("风系共鸣 +1", UiStyleBuilder.get_element_color(elem_key), false, false)
	_play_screen_flash(UiStyleBuilder.get_element_color(elem_key), 0.16)
	battle_vfx_event.emit("pet_cast", {
		"skill": "signature",
		"element_key": elem_key,
		"damage": 64,
		"advantage": true,
		"pet_id": str(pet.get("id", "foundation")),
	})


func _lookup_enemy_def(enemy_id: String) -> Dictionary:
	var adv := GameData.get_adversary(enemy_id)
	if not adv.is_empty():
		return adv
	for s_var in GameData.sanctuaries:
		if s_var is Dictionary and (s_var as Dictionary).get("eliteEnemy") is Dictionary:
			var elite: Dictionary = (s_var as Dictionary)["eliteEnemy"] as Dictionary
			if str(elite.get("id", "")) == enemy_id:
				return elite
	return {}


func _build_ui() -> void:
	_flash_rect = ColorRect.new()
	_flash_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_flash_rect.color = Color(1.0, 0.92, 0.65, 0.0)
	_flash_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_flash_rect)

	_fx_layer = Control.new()
	_fx_layer.name = "FloatingNumbersLayer"
	_fx_layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_fx_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_fx_layer)

	_safe_root = Control.new()
	_safe_root.name = "BattleSafeAreaRoot"
	_safe_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_safe_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_safe_root)

	_crest = Crest.new()
	_safe_root.add_child(_crest)
	_feed_lbl = _floating_label(19)
	_feed_lbl.set_anchors_and_offsets_preset(PRESET_CENTER_TOP)
	_feed_lbl.offset_left = -340
	_feed_lbl.offset_right = 340
	_feed_lbl.offset_top = 118
	_feed_lbl.offset_bottom = 152
	_feed_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_safe_root.add_child(_feed_lbl)

	var dock := HBoxContainer.new()
	dock.set_anchors_and_offsets_preset(PRESET_BOTTOM_LEFT)
	dock.offset_left = 18
	dock.offset_top = -116
	dock.offset_bottom = -15
	dock.grow_vertical = GROW_DIRECTION_BEGIN
	dock.add_theme_constant_override("separation",6)
	_safe_root.add_child(dock)
	_flee = _utility(dock,"撤离",8,"",_on_flee_pressed)
	_bag_button = _utility(dock,"道具",-1,"bag",_toggle_items)
	_swap_strip = HBoxContainer.new()
	_swap_strip.add_theme_constant_override("separation",4)
	_swap_strip.size_flags_vertical = SIZE_SHRINK_END
	dock.add_child(_swap_strip)
	_build_item_row(_safe_root)
	_item_row.set_anchors_and_offsets_preset(PRESET_BOTTOM_LEFT)
	_item_row.offset_left = 22
	_item_row.offset_top = -188
	_item_row.offset_bottom = -134
	_item_row.visible = false

	var commands := HBoxContainer.new()
	commands.set_anchors_and_offsets_preset(PRESET_BOTTOM_RIGHT)
	commands.offset_right = -20
	commands.offset_bottom = -15
	commands.offset_top = -158
	commands.grow_horizontal = GROW_DIRECTION_BEGIN
	commands.add_theme_constant_override("separation",10)
	_safe_root.add_child(commands)
	_more = _utility(commands,"换招",7,"",_cycle_skills)
	_skill_grid = GridContainer.new()
	_skill_grid.columns = 4
	_skill_grid.size_flags_vertical = SIZE_SHRINK_END
	_skill_grid.add_theme_constant_override("h_separation",7)
	commands.add_child(_skill_grid)
	_build_break_shield_modal()
	_build_settlement_modal()
	_mount_action_vfx()


func _floating_label(px: int) -> Label:
	var label := UiStyleBuilder.make_title_label("",px,Crest.PAPER)
	label.add_theme_color_override("font_outline_color",Crest.INK)
	label.add_theme_constant_override("outline_size",5)
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	label.mouse_filter = MOUSE_FILTER_IGNORE
	return label


func _action_button(bounds: Vector2) -> Button:
	var b := Button.new()
	b.focus_mode = FOCUS_NONE
	b.size_flags_vertical = SIZE_SHRINK_END
	b.custom_minimum_size = bounds
	for state in ["normal","hover","pressed","disabled","focus","hover_pressed"]:
		b.add_theme_stylebox_override(state,StyleBoxEmpty.new())
	UiStyleBuilder.attach_button_feedback(b,1.04,0.92)
	return b


func _utility(parent: Control, caption: String, tile: int, symbol: String, action: Callable) -> Button:
	var b := _action_button(Vector2(68,85))
	var icon := Medal.new()
	icon.tile = tile
	icon.field_icon = symbol
	icon.caption = caption
	b.add_child(icon)
	b.accessibility_name = caption
	b.pressed.connect(action)
	parent.add_child(b)
	return b


func _toggle_items() -> void:
	if _busy or _settled:
		return
	_item_row.visible = not _item_row.visible
	if _item_row.visible:
		_refresh_item_row()


func _cycle_skills() -> void:
	if _busy or _settled:
		return
	_page = (_page+1) % ceili(_skill_buttons.size()/4.0)
	_show_page()


func _show_page() -> void:
	_more.visible = _skill_buttons.size()>4
	var icon := _more.get_child(0) as Medal
	icon.caption = "换招" if _page==0 else "返回"
	icon.refresh()
	for i in _skill_grid.get_child_count():
		_skill_grid.get_child(i).visible = i >= _page*4 and i < (_page+1)*4


func _rebuild_skill_row(grid: GridContainer) -> void:
	for ch in grid.get_children():
		grid.remove_child(ch)
		ch.queue_free()
	_skill_buttons.clear()
	_skill_meta.clear()
	_page = 0
	var images := {"pulse":0,"signature":1,"shelter":2,"resonance":3,"tide":4,"rock":5,"wind":6}
	for sd in _skill_button_defs():
		var sid := str(sd["id"])
		var btn := _action_button(Vector2(122,143) if sid=="resonance" else Vector2(103,120))
		var glyph_node := Medal.new()
		glyph_node.tile = images.get(sd["glyph"],0)
		btn.add_child(glyph_node)
		btn.button_down.connect(_begin_inspect.bind(sid))
		btn.button_up.connect(_end_inspect.bind(sid))
		btn.pressed.connect(_cast_if_tapped.bind(sid))
		grid.add_child(btn)
		_skill_buttons[sid] = btn
		_skill_meta[sid] = {"glyph": glyph_node, "hint":""}
	_show_page()


func _begin_inspect(sid: String) -> void:
	_inspected = ""
	_held = sid
	if _hold_timer != null and _hold_timer.is_valid():
		_hold_timer.kill()
	_hold_timer = create_tween()
	_hold_timer.tween_interval(0.38)
	_hold_timer.tween_callback(func() -> void:
		if _held==sid and _skill_meta.has(sid):
			_inspected = sid
			_push_feed(_skill_meta[sid].hint)
	)


func _end_inspect(sid: String) -> void:
	if _held==sid:
		_held = ""


func _cast_if_tapped(sid: String) -> void:
	if _inspected != sid and _skill_buttons.has(sid):
		_on_skill_pressed(sid)
	_inspected = ""


func _skill_button_defs() -> Array:
	var defs: Array = [
		{"id": "pulse", "glyph": "pulse", "title": "回音弹", "sub": "无属性 · 积攒 1 点", "accent": UiStyleBuilder.COL_AMBER_BRIGHT},
		{"id": "signature", "glyph": "signature", "title": "专属技", "sub": "依伙伴定位触发特效", "accent": UiStyleBuilder.COL_TEAL},
		{"id": "shelter", "glyph": "shelter", "title": "守心", "sub": "减伤 80% · 回复 20%", "accent": UiStyleBuilder.COL_EMERALD},
		{"id": "resonance", "glyph": "resonance", "title": "群岛共振", "sub": "消耗 2 点 · 强力一击", "accent": UiStyleBuilder.COL_AMBER},
	]
	var seen: Dictionary = {}
	for d in defs:
		seen[str((d as Dictionary)["id"])] = true

	var cat: Variant = _skill_catalog()
	if cat == null:
		return defs

	# The active pet's known moves come from its fighter dict when present, otherwise
	# from the species starter list. Both paths are read-only against the catalogue.
	var known: Array = []
	var team: Array = _state.get("team", []) as Array
	var active_idx: int = int(_state.get("active", 0))
	if active_idx >= 0 and active_idx < team.size():
		var pet: Dictionary = team[active_idx] as Dictionary
		var pet_moves: Variant = pet.get("moves", null)
		if pet_moves is Array:
			known = pet_moves as Array
		else:
			known = cat.call("starter_moves_for", str(pet.get("id", "")), str(pet.get("element_key", "wind")))
	for raw in known:
		var sid := str(raw)
		if seen.has(sid) or not bool(cat.call("has_move", sid)):
			continue
		seen[sid] = true
		var mv := cat.call("get_move", sid) as Dictionary
		defs.append({
			"id": sid,
			"glyph": str(mv.get("element", "wind")),
			"title": str(mv.get("name", sid)),
			"sub": str(mv.get("note", "")),
			"accent": _element_accent(str(mv.get("element", ""))),
		})
	return defs


## Element-tinted accent so a move's allegiance reads at a glance.
func _element_accent(element_key: String) -> Color:
	match element_key:
		"tide":
			return UiStyleBuilder.COL_TEAL
		"rock":
			return UiStyleBuilder.COL_AMBER
		"wind":
			return UiStyleBuilder.COL_EMERALD
		_:
			return UiStyleBuilder.COL_AMBER_BRIGHT


## Resolves the move catalogue lazily; it is a leaf module so a plain load is safe.
func _skill_catalog() -> Variant:
	if _skill_cat_cache != null and is_instance_valid(_skill_cat_cache):
		return _skill_cat_cache
	_skill_cat_cache = load("res://core/PetSkillCatalog.gd")
	return _skill_cat_cache


func _build_break_shield_modal() -> void:
	_break_backdrop = UiStyleBuilder.make_amber_backdrop()
	_break_backdrop.visible = false
	add_child(_break_backdrop)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_break_backdrop.add_child(center)

	_break_card = PanelContainer.new()
	_break_card.custom_minimum_size = Vector2(640.0, 290.0)
	_break_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(22, 22, 18, UiStyleBuilder.COL_TEAL))
	center.add_child(_break_card)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 12)
	_break_card.add_child(vbox)

	_break_title_lbl = UiStyleBuilder.make_title_label("✦ 首领护盾共鸣 · 知识破势问答！", 19, UiStyleBuilder.COL_AMBER_BRIGHT)
	_break_title_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	vbox.add_child(_break_title_lbl)

	vbox.add_child(UiStyleBuilder.make_amber_divider(0))

	_break_prompt_lbl = UiStyleBuilder.make_body_label("", 14, UiStyleBuilder.COL_CREAM)
	_break_prompt_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_break_prompt_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vbox.add_child(_break_prompt_lbl)

	_break_options_box = VBoxContainer.new()
	_break_options_box.add_theme_constant_override("separation", 8)
	vbox.add_child(_break_options_box)

	_break_feedback_lbl = UiStyleBuilder.make_body_label("答对即可瞬间击碎首领护盾，触发 1.5× 破势增伤与眩晕！", 12, UiStyleBuilder.COL_TEAL)
	_break_feedback_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_break_feedback_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vbox.add_child(_break_feedback_lbl)


func _input(event: InputEvent) -> void:
	if not visible:
		return
	if _settlement_backdrop != null and _settlement_backdrop.visible:
		if event is InputEventKey and (event as InputEventKey).pressed and not (event as InputEventKey).echo:
			if (event as InputEventKey).keycode == KEY_ESCAPE:
				close_battle()
				get_viewport().set_input_as_handled()


func _build_settlement_modal() -> void:
	_settlement_backdrop = UiStyleBuilder.make_amber_backdrop()
	_settlement_backdrop.visible = false
	_settlement_backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	_settlement_backdrop.gui_input.connect(_on_settlement_backdrop_input)
	add_child(_settlement_backdrop)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_settlement_backdrop.add_child(center)

	_settlement_card = PanelContainer.new()
	_settlement_card.custom_minimum_size = Vector2(610,340)
	_settlement_card.mouse_filter = Control.MOUSE_FILTER_STOP
	_settlement_card.add_theme_stylebox_override("panel", StyleBoxEmpty.new())
	_settlement_card.draw.connect(_paint_victory_banner)
	center.add_child(_settlement_card)

	var vbox := VBoxContainer.new()
	vbox.alignment = BoxContainer.ALIGNMENT_CENTER
	vbox.add_theme_constant_override("separation", 12)
	_settlement_card.add_child(vbox)

	_seal = UiStyleBuilder.menu_icon("star",96)
	vbox.add_child(_seal)
	_settlement_title = _floating_label(42)
	_settlement_title.add_theme_color_override("font_color",Crest.GOLD)
	vbox.add_child(_settlement_title)
	vbox.add_child(UiStyleBuilder.make_amber_divider(0))

	_settlement_body = UiStyleBuilder.make_body_label("", 18, UiStyleBuilder.COL_CREAM)
	_settlement_body.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_settlement_body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vbox.add_child(_settlement_body)

	_settlement_reward = UiStyleBuilder.make_title_label("", 20, UiStyleBuilder.COL_EMERALD)
	_settlement_reward.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_settlement_reward.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	vbox.add_child(_settlement_reward)

	var btn_row := HBoxContainer.new()
	btn_row.alignment = BoxContainer.ALIGNMENT_CENTER
	vbox.add_child(btn_row)

	_settlement_btn = UiStyleBuilder.make_amber_action_button("✦ 收下奖励并返回冒险", Vector2(238, 56))
	_settlement_btn.pressed.connect(close_battle)
	btn_row.add_child(_settlement_btn)


func _paint_victory_banner() -> void:
	var w := _settlement_card.size.x
	var h := _settlement_card.size.y
	var middle := Vector2(w*0.5,h*0.5)
	var ink := Color("0f203bee")
	var clear := Color("13274700")
	for side in [-1,1]:
		var line := Vector2(side*(w*0.5+300),0)
		var up := Vector2(0,-h*0.5-24)
		_settlement_card.draw_polygon(PackedVector2Array([middle+up,middle+up+line,middle-up+line,middle-up]),PackedColorArray([ink,clear,clear,ink]))
		var anchor := Vector2(middle.x+42*side,52)
		for i in range(3):
			var a := anchor+Vector2(0,i*11)
			var far := a+Vector2((144-32*i)*side,-17)
			_settlement_card.draw_colored_polygon(PackedVector2Array([a,far,far+Vector2(-24*side,10),a+Vector2(0,8)]),Crest.GOLD if i!=1 else Crest.PAPER)


func _on_settlement_backdrop_input(event: InputEvent) -> void:
	if not _settlement_backdrop.visible:
		return
	var clicked := false
	var gpos := Vector2.ZERO
	if event is InputEventMouseButton and (event as InputEventMouseButton).pressed and (event as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
		clicked = true
		gpos = (event as InputEventMouseButton).global_position
	elif event is InputEventScreenTouch and (event as InputEventScreenTouch).pressed:
		clicked = true
		gpos = (event as InputEventScreenTouch).position
	if clicked and (_settlement_card == null or not _settlement_card.get_global_rect().has_point(gpos)):
		_settlement_backdrop.accept_event()
		close_battle()


func _animate_modal_in(card: Control) -> void:
	if card == null or not is_inside_tree():
		return
	card.pivot_offset = card.size * 0.5
	card.scale = Vector2(0.93, 0.93)
	card.modulate.a = 0.0
	var tw := create_tween().set_parallel(true).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(card, "scale", Vector2.ONE, 0.22)
	tw.tween_property(card, "modulate:a", 1.0, 0.16)


## Quick-use actions draw from the inventory shared with the field menu.
##
## ItemBagSystem owns the effect rules; this only wires the click to a turn and
## feeds the result back through the same beat pipeline a skill uses, so animations
## and the settlement flow stay identical. Capture balls are delegated: the item
## table marks them and the overlay hands them to PetCaptureSystem.
## Builds the mid-battle item row.
##
## Shows the three most useful consumables for the current situation rather than a
## full inventory: a heal, a cure and a capture ball. The full bag lives in
## ItemBagOverlay, reachable from the HUD; this row exists so a fight never has to
## be abandoned to use something.
func _build_item_row(parent: Control) -> void:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	parent.add_child(row)
	_item_row = row
	_refresh_item_row()


## Rebuilds the item row from the bag and the battle state.
func _refresh_item_row() -> void:
	if _item_row == null or not is_instance_valid(_item_row):
		return
	for ch in _item_row.get_children():
		_item_row.remove_child(ch)
		ch.queue_free()
	_item_buttons.clear()

	var bag_mod: Variant = load("res://core/ItemBagSystem.gd")
	if not is_instance_valid(bag_mod):
		return
	if _bag.is_empty():
		_bag = bag_mod.call("new_bag")

	# Prefer what the fight actually needs right now: heal when hurt, cure when
	# ailment-ed, otherwise a capture ball.
	var wants: Array = []
	var team: Array = _state.get("team", []) as Array
	var active_idx := clampi(int(_state.get("active", 0)), 0, maxi(0, team.size() - 1))
	var pet: Dictionary = team[active_idx] if not team.is_empty() else {}
	var hp_ratio := 1.0
	if not pet.is_empty():
		hp_ratio = float(pet.get("hp", 1)) / float(maxi(1, int(pet.get("max", 1))))
	# items_by_category yields an Array of id Strings — not Dictionaries.
	var heals: Array = bag_mod.call("items_by_category", "heal") as Array
	for h in heals:
		var hid := str(h)
		if int(bag_mod.call("count", _bag, hid)) > 0:
			wants.append(hid)
			break
	if hp_ratio < 0.5 or not pet.get("statuses",{}).is_empty():
		var cures: Array = bag_mod.call("items_by_category", "cure") as Array
		for c in cures:
			var cid := str(c)
			if int(bag_mod.call("count", _bag, cid)) > 0:
				wants.append(cid)
				break
	var balls: Array = bag_mod.call("items_by_category", "capture") as Array if _find_capture_species(_enemy_id) != "" else []
	for b in balls:
		var bid := str(b)
		if not CAPTURE_TOOLS.has(bid):
			continue
		var tool_id := str(CAPTURE_TOOLS[bid])
		var ball := PetCaptureSystem.ball_info(tool_id)
		if int(_throws.get(tool_id,0)) >= int(ball.get("max_per_battle",0)):
			continue
		if int(bag_mod.call("count", _bag, bid)) > 0:
			wants.append(bid)
			break

	if wants.is_empty():
		var empty := _floating_label(17)
		empty.text = "行囊已空"
		_item_row.add_child(empty)
		return

	for item_id in wants:
		var iid := str(item_id)
		var meta: Dictionary = bag_mod.call("item_meta", iid) as Dictionary
		var label := str(meta.get("name", iid))
		var btn := UiStyleBuilder.make_amber_pill_button(label+" ×"+str(bag_mod.call("count",_bag,iid)), Vector2(136, 54), UiStyleBuilder.COL_AMBER)
		btn.add_theme_font_size_override("font_size", 16)
		btn.pressed.connect(func() -> void: _use_item(iid))
		_item_row.add_child(btn)
		_item_buttons[iid] = btn


func set_battle_bag(bag: Dictionary) -> void:
	_bag = bag


func _use_item(item_id: String) -> void:
	if _busy or _settled or _break_backdrop.visible or not visible:
		return
	if _bag.is_empty() or not _item_buttons.has(item_id) or not _item_row.visible:
		return
	var bag_mod: Variant = load("res://core/ItemBagSystem.gd")
	if not is_instance_valid(bag_mod):
		return
	var team: Array = _state.get("team", []) as Array
	var active_idx: int = int(_state.get("active", 0))
	if active_idx < 0 or active_idx >= team.size():
		return
	var res: Dictionary = bag_mod.call("use_in_battle", _bag, item_id, _state) as Dictionary
	if not bool(res.get("ok", false)):
		_push_feed(str(res.get("message","暂时无法使用")))
		return
	var delegate := str(res.get("delegate_to", ""))
	if delegate == "PetCaptureSystem":
		# The item only names the ball; the actual catch is a capture-system call.
		_world_apply_capture_delegate(item_id)
		_turn_count += 1
		_refresh_view()
		return
	# ItemBagSystem already removes the item on success.
	_turn_count += 1
	_play_beats([{"state": _state.duplicate(true), "source": "item",
		"text": str(res.get("message", "使用了道具")), "damage": 0,
		"skill": "", "guarded": false, "cast": item_id}])


## Hands a capture-ball item to PetCaptureSystem and resolves the catch.
func _world_apply_capture_delegate(item_id: String) -> void:
	var kit: Variant = load("res://core/PetCompanionKit.gd")
	if not is_instance_valid(kit):
		return
	var ball_id := str(CAPTURE_TOOLS.get(item_id,""))
	var species := _find_capture_species(_enemy_id)
	if species.is_empty() or ball_id.is_empty():
		return
	var foe: Dictionary = _state.get("foe",{})
	var target := {"species_id":species, "name":foe.get("name",""), "level":foe.get("level",1),
		"current_hp":foe.get("hp",1), "max_hp":foe.get("max",1)}
	for key in ["sleep","freeze","paralyze"]:
		if int(foe.get("statuses",{}).get(key,0)) > 0:
			target["status"] = "paralysis" if key=="paralyze" else key
			break
	var res: Dictionary = kit.call("attempt_capture",target,ball_id,{"foe_id":_enemy_id}) as Dictionary
	_throws[ball_id] = int(_throws.get(ball_id,0))+1
	_push_feed(str(res.get("reason","")))
	if bool(res.get("success",false)) and not WorldState.companions_owned.has(species):
		WorldState.add_companion(species,1)
		WorldState.record_pet_capture(species)


func _on_skill_pressed(skill_id: String) -> void:
	if _busy or _settled or _break_backdrop.visible or not visible:
		return
	var beats: Array = _engine_script.call("play_turn", _state, {"skill": skill_id}) as Array
	if beats.is_empty():
		return
	_turn_count += 1
	_play_beats(beats)


func _on_swap_pressed(index: int) -> void:
	if _busy or _settled or _break_backdrop.visible or not visible:
		return
	var beats: Array = _engine_script.call("play_turn", _state, {"swap": index}) as Array
	if beats.is_empty():
		return
	_play_beats(beats)


## Creates the battle action-VFX driver.
##
## BattleActionVfx is a pure presentation layer: it consumes the same beat
## dictionaries the settlement loop already uses and never touches battle state, so
## mounting it here cannot change fight outcomes.
var _action_vfx: Variant = null


func _mount_action_vfx() -> void:
	if _action_vfx != null and is_instance_valid(_action_vfx):
		return
	var mod: Variant = load("res://ui/BattleActionVfx.gd")
	if not is_instance_valid(mod):
		return
	_action_vfx = mod.new()
	if _action_vfx is Node:
		add_child(_action_vfx as Node)


## Feeds one beat batch to the VFX driver, guarded so a missing or half-built layer
## degrades to the plain log instead of aborting the battle.
func _schedule_action_vfx(beats: Array) -> void:
	if _action_vfx == null or not is_instance_valid(_action_vfx):
		_mount_action_vfx()
	if _action_vfx == null or not is_instance_valid(_action_vfx):
		return
	if not _action_vfx.has_method("schedule"):
		return
	if _fx_layer == null or not is_instance_valid(_fx_layer):
		return
	_action_vfx.call("schedule", beats, _fx_layer)


func _play_beats(beats: Array) -> void:
	_busy = true
	var generation := _generation
	# Hand the same beat stream to the action VFX driver. It reads source/damage/
	# skill/cast/guarded — exactly the fields _play_beats below consumes — so the
	# two stay in sync without a second event channel.
	_schedule_action_vfx(beats)
	for i in range(beats.size()):
		var beat: Dictionary = beats[i] as Dictionary
		_state = beat.get("state", _state) as Dictionary
		var src := str(beat.get("source", ""))
		var dmg := int(beat.get("damage", 0))
		var skill := str(beat.get("skill", ""))
		_push_feed(str(beat.get("text","")))
		_dispatch_beat_fx(src, skill, dmg, beat)
		_refresh_view()
		if i < beats.size() - 1 and is_inside_tree():
			await get_tree().create_timer(0.36).timeout
			if generation != _generation or not visible:
				return
	_busy = false
	if _maybe_open_break_shield_prompt():
		return
	_check_battle_end()


func _dispatch_beat_fx(source: String, skill: String, damage: int, beat: Dictionary) -> void:
	var team: Array = _state.get("team", []) as Array
	var active_idx := clampi(int(_state.get("active", 0)), 0, maxi(0, team.size() - 1))
	var pet: Dictionary = team[active_idx] as Dictionary if not team.is_empty() else {}
	var foe: Dictionary = _state.get("foe", {}) as Dictionary
	var pet_elem := str(pet.get("element_key", "wind"))
	var foe_elem := str(foe.get("element_key", "tide"))

	match source:
		# The 2D floating numbers and screen flashes used to live here. They moved to
		# BattleActionVfx, which _play_beats already schedules for the same beat —
		# keeping both drew every number twice. The battle_vfx_event signals stay
		# because the 3D battle stage listens for them.
		"pet":
			if skill == "shelter":
				battle_vfx_event.emit("shield", {"element_key": pet_elem, "pet_id": str(pet.get("id", ""))})
			else:
				var mult := 1.0 if skill == "pulse" else float(_engine_script.call("element_factor", pet_elem, foe_elem))
				var is_adv := mult > 1.05
				battle_vfx_event.emit("pet_cast", {
					"skill": skill,
					"element_key": pet_elem,
					"damage": damage,
					"advantage": is_adv,
					"pet_id": str(pet.get("id", "")),
				})
		"foe":
			var guarded := bool(beat.get("guarded", false))
			battle_vfx_event.emit("foe_attack", {
				"element_key": foe_elem,
				"damage": damage,
				"guarded": guarded,
				"cast": str(beat.get("cast", "")),
			})
		"swap":
			_spawn_floating_number("%s 出战!" % str(pet.get("name", "伙伴")), UiStyleBuilder.COL_AMBER_BRIGHT, false, false)
			battle_vfx_event.emit("swap", {"pet": pet, "element_key": pet_elem})
		"break", "break_shield":
			_spawn_floating_number("✦ 知识破势！", UiStyleBuilder.COL_AMBER_BRIGHT, true, true)
			_play_screen_flash(UiStyleBuilder.COL_AMBER_BRIGHT, 0.24)
			battle_vfx_event.emit("break_shield", {"element_key": pet_elem})


func _maybe_open_break_shield_prompt() -> bool:
	var foe: Dictionary = _state.get("foe", {}) as Dictionary
	var hp := int(foe.get("hp", 0))
	if hp <= 0 or _state.get("result","") in ["lost","won"]:
		return false

	if _engine_script != null:
		var has_api := false
		for m in _engine_script.get_script_method_list():
			if str(m.get("name", "")) == "has_break_shield":
				has_api = true
				break
		if has_api and bool(_engine_script.call("has_break_shield", _state)):
			var bp: Dictionary = _engine_script.call("get_active_break_phase", _state) as Dictionary
			if not bp.is_empty():
				_triggered_break_indices[maxi(0,int(bp.get("phase_index",1))-1)] = true
				_open_break_modal(bp, true)
				return true

	if not _state.get("boss_phases",[]).is_empty():
		return false
	var phases_var: Variant = _enemy_def.get("breakPhases", [])
	if not (phases_var is Array) or (phases_var as Array).is_empty():
		return false
	var phases := phases_var as Array
	var max_hp := maxi(1, int(foe.get("max", 100)))
	var hp_ratio := float(hp) / float(max_hp)
	for i in range(phases.size()):
		if _triggered_break_indices.has(i):
			continue
		var threshold := 0.65 - float(i) * 0.28
		if hp_ratio <= threshold:
			_triggered_break_indices[i] = true
			var phase_def: Dictionary = (phases[i] as Dictionary).duplicate(true)
			phase_def["_phase_index"] = i
			_open_break_modal(phase_def, false)
			return true
	return false


func _open_break_modal(phase_def: Dictionary, engine_managed: bool) -> void:
	_active_break_phase = phase_def.duplicate(true)
	_active_break_phase["_engine_managed"] = engine_managed
	var foe: Dictionary = _state.get("foe", {}) as Dictionary
	_break_title_lbl.text = "✦  知识破盾   ·   %s" % str(foe.get("name", _enemy_id))
	_break_prompt_lbl.text = str(phase_def.get("prompt", "选择正确的模型训练原理以击碎首领护盾："))
	_break_feedback_lbl.text = "答对击碎护盾，造成破防伤害并获得 1 点充能" if engine_managed else "答对击碎护盾，造成破防伤害并充满共振"
	_break_feedback_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_TEAL)

	for ch in _break_options_box.get_children():
		_break_options_box.remove_child(ch)
		ch.queue_free()

	var options: Array = phase_def.get("options", []) as Array
	for i in range(options.size()):
		var opt_idx := i
		var btn := UiStyleBuilder.make_amber_pill_button("%s. %s" % [char(65 + i), str(options[i])], Vector2(0, 44), UiStyleBuilder.COL_AMBER_BORDER)
		btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
		btn.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		btn.pressed.connect(func() -> void: _on_break_option_picked(opt_idx))
		_break_options_box.add_child(btn)

	_safe_root.hide()
	_fx_layer.hide()
	_break_backdrop.visible = true
	_animate_modal_in(_break_card)


func _on_break_option_picked(opt_idx: int) -> void:
	var engine_managed := bool(_active_break_phase.get("_engine_managed", false))
	var correct_idx := int(_active_break_phase.get("correct", 0))
	var explain := str(_active_break_phase.get("explain", "精准运用机器学习原理成功破势！"))
	var correct := (opt_idx == correct_idx)

	if engine_managed and _engine_script != null:
		for m in _engine_script.get_script_method_list():
			if str(m.get("name", "")) == "submit_break_answer":
				var res_var: Variant = _engine_script.call("submit_break_answer", _state, opt_idx)
				if res_var is Dictionary:
					var rd := res_var as Dictionary
					_state = rd.get("state", _state) as Dictionary
					if bool(rd.get("correct", false)):
						var bdmg := int(rd.get("break_damage", 18))
						_break_backdrop.visible = false
						_push_feed(str(rd.get("text", "✦ 知识破势成功！")))
						_spawn_floating_number("✦ 破势 -%d!" % bdmg, UiStyleBuilder.COL_AMBER_BRIGHT, true, true)
						_play_screen_flash(UiStyleBuilder.COL_AMBER_BRIGHT, 0.28)
						battle_vfx_event.emit("break_shield", {"damage": bdmg})
						_refresh_view()
						_check_battle_end()
						return
					else:
						_break_feedback_lbl.text = str(rd.get("text", "护势反震！")) + "（%s）" % str(rd.get("explain", explain))
						_break_feedback_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_CORAL)
						_play_screen_flash(UiStyleBuilder.COL_CORAL, 0.14)
						_refresh_view()
						return
				break

	if correct:
		var foe: Dictionary = _state.get("foe", {}) as Dictionary
		var break_dmg := maxi(14, int(round(float(foe.get("max", 100)) * 0.18)))
		foe["hp"] = maxi(1, int(foe.get("hp", 1)) - break_dmg)
		var team: Array = _state.get("team", []) as Array
		var active_idx := clampi(int(_state.get("active", 0)), 0, maxi(0, team.size() - 1))
		if not team.is_empty():
			(team[active_idx] as Dictionary)["charge"] = 2
		_state["bonus"] = true
		_state["result"] = "choose"
		_break_backdrop.visible = false
		_push_feed("✦ 知识破势成功！%s（首领 -%d · 伙伴共振充能拉满！）" % [explain, break_dmg])
		_spawn_floating_number("✦ 破势 -%d!" % break_dmg, UiStyleBuilder.COL_AMBER_BRIGHT, true, true)
		_play_screen_flash(UiStyleBuilder.COL_AMBER_BRIGHT, 0.28)
		battle_vfx_event.emit("break_shield", {"damage": break_dmg})
		_refresh_view()
		_check_battle_end()
	else:
		_break_feedback_lbl.text = "未能破除护盾！再对照原理思考一下（%s）" % explain
		_break_feedback_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_CORAL)
		_play_screen_flash(UiStyleBuilder.COL_CORAL, 0.12)


func _on_flee_pressed() -> void:
	_last_result = {"victory": false, "won": false, "fled": true, "enemy_id": _enemy_id}
	WorldState.battle_finished.emit(_last_result)
	close_battle()


func _check_battle_end() -> void:
	var res := str(_state.get("result", "choose"))
	if res == "replace":
		_push_feed("伙伴力竭，点选左下角的头像换宠")
		return
	if res == "won":
		_settled = true
		var foe: Dictionary = _state.get("foe", {}) as Dictionary
		var reward_xp := int(foe.get("reward_xp", 90))
		var reward_shards := int(foe.get("reward_cores", 35))
		var capture_id := _find_capture_species(_enemy_id)
		var sanctuary_def := SanctuaryQuestSystem.find_sanctuary_for_enemy(_enemy_id)
		var sanc_id := str(sanctuary_def.get("id", ""))
		var prev_sanc_clears := int(WorldState.cleared_sanctuaries.get(sanc_id, 0)) if sanc_id != "" else 0

		WorldState.record_enemy_defeated(_enemy_id, reward_xp, reward_shards, capture_id)

		_last_result = {
			"victory": true,
			"won": true,
			"enemy_id": _enemy_id,
			"sanctuary_id": sanc_id,
			"reward_xp": reward_xp,
			"reward_shards": reward_shards,
			"captured": capture_id,
		}
		WorldState.battle_finished.emit(_last_result)

		var unlocked_sanc_comp := ""
		var unlocked_relic_name := ""
		var unlocked_relic_summary := ""
		if sanc_id != "":
			var cur_sanc_clears := int(WorldState.cleared_sanctuaries.get(sanc_id, 0))
			if cur_sanc_clears == prev_sanc_clears:
				SanctuaryQuestSystem.settle_sanctuary_victory(sanc_id, WorldState)
			unlocked_sanc_comp = str(sanctuary_def.get("exclusiveCompanionId", ""))
			var relic: Dictionary = sanctuary_def.get("relic", {}) as Dictionary if sanctuary_def.get("relic") is Dictionary else {}
			unlocked_relic_name = str(relic.get("name", ""))
			unlocked_relic_summary = str(relic.get("summary", ""))
			_last_result["exclusive_companion_id"] = unlocked_sanc_comp
			_last_result["relic_id"] = str(relic.get("id", ""))

		SaveManager.save_game()

		var celebrated_comp := capture_id if capture_id != "" else unlocked_sanc_comp
		battle_vfx_event.emit("capture" if celebrated_comp != "" else "victory", _last_result)
		_play_screen_flash(UiStyleBuilder.COL_AMBER_BRIGHT, 0.25)

		_settlement_title.text = "秘境凯旋" if sanc_id != "" else "战斗胜利"
		_settlement_btn.text = "收下奖励"
		_seal.texture = FieldArt.icon("star")
		_settlement_body.text = "击败  %s" % str(foe.get("name", _enemy_id))
		var reward_line := "+%d 经验  ·  +%d 星屑" % [reward_xp, reward_shards]
		if celebrated_comp != "":
			var sp := GameData.get_companion(celebrated_comp)
			reward_line += "\n结缘新伙伴：%s！" % str(sp.get("name", celebrated_comp))
		if unlocked_relic_name != "":
			reward_line += "\n获颁圣物：【%s】（%s）" % [unlocked_relic_name, unlocked_relic_summary]
		_settlement_reward.text = reward_line
		_safe_root.hide()
		_fx_layer.hide()
		_settlement_backdrop.visible = true
		_animate_modal_in(_settlement_card)
	elif res == "lost":
		_settled = true
		_last_result = {"victory": false, "won": false, "enemy_id": _enemy_id}
		WorldState.battle_finished.emit(_last_result)
		_settlement_title.text = "伙伴力竭"
		_settlement_btn.text = "返回冒险"
		_seal.texture = FieldArt.icon("shield")
		_settlement_body.text = "可前往星盘训练台优化伙伴权重，或调整克制阵容再战！"
		_settlement_reward.text = "所有伙伴已休整完毕"
		_safe_root.hide()
		_fx_layer.hide()
		_settlement_backdrop.visible = true
		_animate_modal_in(_settlement_card)


func _find_capture_species(enemy_id: String) -> String:
	for comp_id in GameData.companions.keys():
		var sp: Dictionary = GameData.companions[comp_id] as Dictionary
		if str(sp.get("source", "")) == enemy_id:
			return str(comp_id)
	return ""


func _refresh_view() -> void:
	var team: Array = _state.get("team",[])
	if team.is_empty():
		return
	if not _break_backdrop.visible and not _settled:
		_safe_root.show()
		_fx_layer.show()
	var index := clampi(int(_state.get("active",0)),0,team.size()-1)
	var pet: Dictionary = team[index]
	var foe: Dictionary = _state.get("foe",{})
	var p_key := str(pet.get("element_key","wind"))
	var e_key := str(foe.get("element_key","tide"))
	_crest.pet = pet
	_crest.foe = foe
	_crest.foe_id = _enemy_id
	_crest.intent = _engine_script.call("next_intent",_state)
	_crest.turn = maxi(1,int(_state.get("turn",_turn_count)))
	_crest.factor = float(_engine_script.call("element_factor",p_key,e_key))
	_crest.advantage = str(_engine_script.call("advantage_label",p_key,e_key))
	_crest.queue_redraw()
	_item_row.hide()
	var can_act := str(_state.get("result","choose"))=="choose" and int(pet.get("hp",0))>0
	_bag_button.disabled = not can_act
	var charge := clampi(int(pet.get("charge",0)),0,2)
	var uses: Dictionary = pet.get("uses",{})
	var current := str(pet.get("id","foundation"))
	if current != _active_id or _skill_buttons.is_empty():
		_active_id = current
		_rebuild_skill_row(_skill_grid)
	for sid in _skill_buttons:
		var move: Dictionary = _engine_script.call("move_info",pet,sid)
		var left := int(uses.get(sid,-1))
		var resonance: bool = sid=="resonance"
		var locked := resonance and charge<2
		var blocked := not can_act or left==0 or locked
		var b: Button = _skill_buttons[sid]
		var icon: Medal = _skill_meta[sid].glyph
		b.disabled = blocked
		icon.muted = blocked
		icon.ready_glow = resonance and not blocked
		icon.caption = str(move.get("name",sid))
		icon.count = ("%d/2" % charge) if locked and left!=0 else ("∞" if left<0 else str(left))
		var note := "还需 %d 点共振" % (2-charge) if locked else str(move.get("note",""))
		var hint := icon.caption+"   ·   "+note
		_skill_meta[sid].hint = hint
		b.accessibility_name = hint
		if blocked:
			b.tooltip_text = hint
		else:
			b.tooltip_text = ""
		icon.refresh()

	# Preserve touch targets during a beat. Replace a button only if party size changes.
	while _swap_strip.get_child_count()>team.size():
		var old := _swap_strip.get_child(-1)
		_swap_strip.remove_child(old)
		old.queue_free()
	for i in team.size():
		var member: Dictionary = team[i]
		if i>=_swap_strip.get_child_count():
			var slot := _action_button(Vector2(76,94))
			slot.add_child(Medal.new())
			slot.pressed.connect(_on_swap_pressed.bind(i))
			_swap_strip.add_child(slot)
		var btn := _swap_strip.get_child(i) as Button
		var face := btn.get_child(0) as Medal
		face.hp = clampf(float(member.get("hp",0))/maxf(1,float(member.get("max",1))),0,1)
		face.active = i==index
		face.muted = face.hp<=0
		face.field_icon = str(member.get("id","foundation"))+"_portrait"
		face.caption = str(member.get("name","伙伴")) if not face.muted else "力竭"
		btn.disabled = face.active or face.muted
		btn.accessibility_name = ("出战中 " if face.active else "换上 ")+face.caption
		face.refresh()


func _spawn_floating_number(text: String, col: Color, enemy_side: bool, is_big: bool) -> void:
	if _fx_layer == null:
		return
	var vp := get_viewport_rect().size
	if vp.x <= 10.0:
		vp = Vector2(1280.0, 720.0)
	var lbl := UiStyleBuilder.make_title_label(text, 30 if is_big else 22, col)
	lbl.add_theme_color_override("font_outline_color", Color(0.14, 0.06, 0.02, 0.96))
	lbl.add_theme_constant_override("outline_size", 6)
	lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_fx_layer.add_child(lbl)

	var base_x := vp.x * (0.31 if enemy_side else 0.62) + randf_range(-18.0, 18.0)
	var base_y := vp.y * (0.36 if enemy_side else 0.34) + randf_range(-10.0, 10.0)
	if _stage_rig != null and is_instance_valid(_stage_rig) and _stage_rig.has_method("get_actor_screen_position"):
		var proj: Variant = _stage_rig.call("get_actor_screen_position", enemy_side)
		if proj is Vector2 and (proj as Vector2).x > 0.0:
			var p2 := proj as Vector2
			base_x = clampf(p2.x - (76.0 if is_big else 54.0), vp.x * 0.10, vp.x * 0.78)
			base_y = clampf(p2.y - (32.0 if is_big else 20.0), vp.y * 0.20, vp.y * 0.58)
	lbl.position = Vector2(base_x, base_y)
	lbl.scale = Vector2(0.65, 0.65)
	var tw := create_tween()
	tw.set_parallel(true)
	tw.tween_property(lbl, "position:y", base_y - (74.0 if is_big else 52.0), 0.95).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(lbl, "scale", Vector2(1.18, 1.18) if is_big else Vector2.ONE, 0.18).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(lbl, "modulate:a", 0.0, 0.45).set_delay(0.55)
	tw.chain().tween_callback(lbl.queue_free)


func _play_screen_flash(col: Color, peak_alpha: float = 0.18) -> void:
	if _flash_rect == null:
		return
	_flash_rect.color = Color(col.r, col.g, col.b, peak_alpha)
	var tw := create_tween()
	tw.tween_property(_flash_rect, "color:a", 0.0, 0.28)


func _push_feed(msg: String) -> void:
	if not is_instance_valid(_feed_lbl):
		return
	if _feed_fade != null and _feed_fade.is_valid():
		_feed_fade.kill()
	_feed_lbl.text = msg
	_feed_lbl.modulate.a = 1
	_feed_fade = create_tween()
	_feed_fade.tween_interval(2.6)
	_feed_fade.tween_property(_feed_lbl,"modulate:a",0.0,0.32)
