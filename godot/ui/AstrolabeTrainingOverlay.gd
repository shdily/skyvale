class_name AstrolabeTrainingOverlay
extends Control
## Real ML Astrolabe Companion Training Overlay (琥珀透明悬浮风格) wired directly to CompanionTrainingEngine:
## - Companion selector tabs + Dataset selector (单地样本 / 未核对素材 / 多地核对素材)
## - Learning Rate η, Batch Size B, L2 Regularization λ, and Early Stopping controls
## - Custom _draw() live Loss Curve Chart (Training Loss gold vs Validation Loss cyan,
##   early-stop checkpoint dot & replay step cursor)
## - Live accuracy / robustness / quality badges (收敛 / 过拟合 / 欠拟合 / 发散)
## - Replay step scrubber inspecting real gradient vectors [∂L/∂w0, ∂L/∂w1, ∂L/∂b]

signal closed()

var _engine_script: GDScript = null
var _selected_comp_id: String = "foundation"
var _selected_dataset: String = "verified"
var _lr: float = 0.32
var _batch_size: int = 8
var _l2: float = 0.05
var _early_stop: bool = true
var _current_run: Dictionary = {}
var _replay_step: int = 0

var _modal_panel: PanelContainer
var _open_tween: Tween
var _comp_tabs: HBoxContainer
var _dataset_btns: Dictionary = {}
var _dataset_desc_lbl: Label
var _goal_lbl: Label
var _lr_slider: HSlider
var _lr_val_lbl: Label
var _batch_btns: Dictionary = {}
var _l2_slider: HSlider
var _l2_val_lbl: Label
var _early_check: CheckBox

var _chart: _LossCurveChart
var _quality_badge: PanelContainer
var _metrics_lbl: Label
var _feedback_lbl: Label
var _scrubber: HSlider
var _scrubber_lbl: Label
var _grad_lbl: Label
var _apply_btn: Button


func _ready() -> void:
	name = "AstrolabeTrainingOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_engine_script = load("res://core/CompanionTrainingEngine.gd") as GDScript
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
		close_training()
		get_viewport().set_input_as_handled()


func open_training(companion_id: String = "") -> void:
	if _engine_script == null:
		_engine_script = load("res://core/CompanionTrainingEngine.gd") as GDScript
	if companion_id != "" and WorldState.companions_owned.has(companion_id):
		_selected_comp_id = companion_id
	elif not WorldState.companions_owned.has(_selected_comp_id):
		_selected_comp_id = WorldState.active_companion
	visible = true
	WorldState.ui_modal_open = true
	_rebuild_companion_tabs()
	_sync_control_visuals()
	_run_simulation()
	_play_modal_entrance()


func close_training() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _play_modal_entrance() -> void:
	if _modal_panel == null or not is_inside_tree():
		return
	if _open_tween != null and _open_tween.is_valid():
		_open_tween.kill()
	_modal_panel.pivot_offset = _modal_panel.size * 0.5
	_modal_panel.scale = Vector2(0.96, 0.96)
	_modal_panel.modulate = Color(1.0, 1.0, 1.0, 0.0)
	_open_tween = create_tween().set_parallel(true)
	_open_tween.tween_property(_modal_panel, "scale", Vector2.ONE, 0.18).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_open_tween.tween_property(_modal_panel, "modulate:a", 1.0, 0.16).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)


func _attach_tactile_feedback(btn: Button) -> void:
	UiStyleBuilder.attach_button_feedback(btn, 1.03, 0.95)


func _make_circular_close_button(on_close: Callable) -> Button:
	var btn := UiStyleBuilder.make_circle_close_button(40.0)
	btn.tooltip_text = "关闭星盘训练台 (Esc 或点击外部遮罩)"
	btn.mouse_entered.connect(func() -> void:
		if not btn.is_inside_tree():
			return
		btn.pivot_offset = btn.size * 0.5
		var tw := btn.create_tween()
		tw.tween_property(btn, "rotation_degrees", 90.0, 0.18).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	)
	btn.mouse_exited.connect(func() -> void:
		if not btn.is_inside_tree():
			return
		var tw := btn.create_tween()
		tw.tween_property(btn, "rotation_degrees", 0.0, 0.18).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	)
	btn.pressed.connect(on_close)
	return btn


func _build_ui() -> void:
	var backdrop := UiStyleBuilder.make_amber_backdrop()
	backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	backdrop.gui_input.connect(func(ev: InputEvent) -> void:
		if not visible:
			return
		if (ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT) \
				or (ev is InputEventScreenTouch and (ev as InputEventScreenTouch).pressed):
			close_training()
			backdrop.accept_event()
	)
	add_child(backdrop)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	margin.add_theme_constant_override("margin_left", 42)
	margin.add_theme_constant_override("margin_right", 42)
	margin.add_theme_constant_override("margin_top", 26)
	margin.add_theme_constant_override("margin_bottom", 26)
	add_child(margin)

	_modal_panel = PanelContainer.new()
	_modal_panel.mouse_filter = Control.MOUSE_FILTER_STOP
	_modal_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(24,5,5))
	_modal_panel.resized.connect(func() -> void: _modal_panel.pivot_offset = _modal_panel.size * 0.5)
	margin.add_child(_modal_panel)

	var inner_frame := PanelContainer.new()
	inner_frame.mouse_filter = Control.MOUSE_FILTER_PASS
	inner_frame.add_theme_stylebox_override("panel", UiStyleBuilder.menu_padding())
	_modal_panel.add_child(inner_frame)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 10)
	inner_frame.add_child(root)

	# Luminous Amber Header Bar
	var hdr_wrap := PanelContainer.new()
	hdr_wrap.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_header_style(14, 14, 9))
	root.add_child(hdr_wrap)

	var hdr := HBoxContainer.new()
	hdr.add_theme_constant_override("separation", 12)
	hdr.alignment = BoxContainer.ALIGNMENT_CENTER
	hdr_wrap.add_child(hdr)

	var title_col := VBoxContainer.new()
	title_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_col.add_theme_constant_override("separation", 2)
	hdr.add_child(UiStyleBuilder.menu_icon("star",46.0))
	hdr.add_child(title_col)
	title_col.add_child(UiStyleBuilder.make_title_label("星盘训练", 23, UiStyleBuilder.COL_AMBER_BRIGHT))
	_goal_lbl = UiStyleBuilder.make_body_label("选择样本与超参数，观察训练/验证损失曲线收敛并应用到伙伴能力。", 12, UiStyleBuilder.COL_SUBTEXT)
	_goal_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	title_col.add_child(_goal_lbl)

	hdr.add_child(_make_circular_close_button(close_training))

	# Companion selector tabs
	var tabs_scroll := ScrollContainer.new()
	tabs_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	tabs_scroll.custom_minimum_size = Vector2(0.0, 40.0)
	root.add_child(tabs_scroll)

	_comp_tabs = HBoxContainer.new()
	_comp_tabs.add_theme_constant_override("separation", 8)
	tabs_scroll.add_child(_comp_tabs)

	# Main split
	var split := HBoxContainer.new()
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.add_theme_constant_override("separation", 12)
	root.add_child(split)

	# Left controls column
	var left_card := PanelContainer.new()
	left_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_card.size_flags_stretch_ratio = 0.88
	left_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(16, 14, 12))
	split.add_child(left_card)

	var lbox := VBoxContainer.new()
	lbox.add_theme_constant_override("separation", 8)
	left_card.add_child(lbox)

	lbox.add_child(UiStyleBuilder.make_title_label("1. 训练数据集选择", 13, UiStyleBuilder.COL_AMBER_BRIGHT))

	var ds_row := HBoxContainer.new()
	ds_row.add_theme_constant_override("separation", 6)
	lbox.add_child(ds_row)

	var ds_defs := [
		{"id": "single-site", "label": "单地样本"},
		{"id": "unchecked", "label": "未核对素材"},
		{"id": "verified", "label": "多地核对素材"},
	]
	for ds in ds_defs:
		var dsid := str(ds["id"])
		var btn := UiStyleBuilder.make_amber_pill_button(str(ds["label"]), Vector2(0, 34))
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void:
			_selected_dataset = dsid
			_sync_control_visuals()
			_run_simulation()
		)
		ds_row.add_child(btn)
		_dataset_btns[dsid] = btn

	_dataset_desc_lbl = UiStyleBuilder.make_body_label("不同地点都覆盖了两类目标，标记已核对。", 12, UiStyleBuilder.COL_SUBTEXT)
	_dataset_desc_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lbox.add_child(_dataset_desc_lbl)

	lbox.add_child(UiStyleBuilder.make_amber_divider(1))
	lbox.add_child(UiStyleBuilder.make_title_label("2. 超参数调节", 13, UiStyleBuilder.COL_AMBER_BRIGHT))

	var lr_hdr := HBoxContainer.new()
	lbox.add_child(lr_hdr)
	var lr_t := UiStyleBuilder.make_body_label("学习率 η (Learning Rate)", 12, UiStyleBuilder.COL_CREAM)
	lr_t.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lr_hdr.add_child(lr_t)
	_lr_val_lbl = UiStyleBuilder.make_title_label("0.32", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	lr_hdr.add_child(_lr_val_lbl)

	_lr_slider = HSlider.new()
	_lr_slider.min_value = 0.02
	_lr_slider.max_value = 1.60
	_lr_slider.step = 0.02
	_lr_slider.value = _lr
	_lr_slider.value_changed.connect(func(v: float) -> void:
		_lr = v
		_lr_val_lbl.text = "%.2f" % _lr
		_run_simulation()
	)
	lbox.add_child(_lr_slider)

	var b_hdr := HBoxContainer.new()
	b_hdr.add_theme_constant_override("separation", 6)
	lbox.add_child(b_hdr)
	var b_lbl := UiStyleBuilder.make_body_label("批大小 B (Batch Size)", 12, UiStyleBuilder.COL_CREAM)
	b_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	b_hdr.add_child(b_lbl)

	for bs in [2, 4, 8, 16]:
		var b_val: int = bs
		var btn := UiStyleBuilder.make_amber_pill_button(str(b_val), Vector2(44, 30))
		btn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void:
			_batch_size = b_val
			_sync_control_visuals()
			_run_simulation()
		)
		b_hdr.add_child(btn)
		_batch_btns[b_val] = btn

	var l2_hdr := HBoxContainer.new()
	lbox.add_child(l2_hdr)
	var l2_t := UiStyleBuilder.make_body_label("L2 正则强度 λ", 12, UiStyleBuilder.COL_CREAM)
	l2_t.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l2_hdr.add_child(l2_t)
	_l2_val_lbl = UiStyleBuilder.make_title_label("0.05", 13, UiStyleBuilder.COL_TEAL)
	l2_hdr.add_child(_l2_val_lbl)

	_l2_slider = HSlider.new()
	_l2_slider.min_value = 0.0
	_l2_slider.max_value = 1.20
	_l2_slider.step = 0.05
	_l2_slider.value = _l2
	_l2_slider.value_changed.connect(func(v: float) -> void:
		_l2 = v
		_l2_val_lbl.text = "%.2f" % _l2
		_run_simulation()
	)
	lbox.add_child(_l2_slider)

	_early_check = CheckBox.new()
	_early_check.text = "启用验证集早停 (Early Stopping · 保留最优检查点)"
	_early_check.button_pressed = _early_stop
	_early_check.toggled.connect(func(on: bool) -> void:
		_early_stop = on
		_run_simulation()
	)
	lbox.add_child(_early_check)

	var fb_well := PanelContainer.new()
	fb_well.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(12, 10, 8))
	lbox.add_child(fb_well)

	_feedback_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_EMERALD)
	_feedback_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	fb_well.add_child(_feedback_lbl)

	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	lbox.add_child(spacer)

	_apply_btn = UiStyleBuilder.make_amber_action_button("✦ 应用训练 · 强化伙伴属性", Vector2(0, 44))
	_attach_tactile_feedback(_apply_btn)
	_apply_btn.pressed.connect(_on_apply_training)
	lbox.add_child(_apply_btn)

	# Right side: Live Loss Curve Chart + Quality badges + Replay Scrubber
	var right_col := VBoxContainer.new()
	right_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_col.size_flags_stretch_ratio = 1.25
	right_col.add_theme_constant_override("separation", 9)
	split.add_child(right_col)

	var status_card := PanelContainer.new()
	status_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 12, 8))
	right_col.add_child(status_card)

	var st_hbox := HBoxContainer.new()
	st_hbox.add_theme_constant_override("separation", 10)
	st_hbox.alignment = BoxContainer.ALIGNMENT_CENTER
	status_card.add_child(st_hbox)

	_quality_badge = UiStyleBuilder.make_badge("收敛 · 共鸣形", Color(0.18, 0.30, 0.20, 0.88), UiStyleBuilder.COL_EMERALD, 13)
	st_hbox.add_child(_quality_badge)

	_metrics_lbl = UiStyleBuilder.make_body_label("验证准确率 100% · 鲁棒性 100%", 12, UiStyleBuilder.COL_CREAM)
	_metrics_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_metrics_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	st_hbox.add_child(_metrics_lbl)

	var chart_frame := PanelContainer.new()
	chart_frame.size_flags_vertical = Control.SIZE_EXPAND_FILL
	chart_frame.add_theme_stylebox_override(
		"panel",
		UiStyleBuilder.make_panel_style(Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.84), UiStyleBuilder.COL_AMBER_BORDER_STRONG, 16, 2, 10, 10)
	)
	right_col.add_child(chart_frame)

	_chart = _LossCurveChart.new()
	_chart.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_chart.size_flags_vertical = Control.SIZE_EXPAND_FILL
	chart_frame.add_child(_chart)

	var scrub_card := PanelContainer.new()
	scrub_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 12, 9))
	right_col.add_child(scrub_card)

	var sc_vbox := VBoxContainer.new()
	sc_vbox.add_theme_constant_override("separation", 6)
	scrub_card.add_child(sc_vbox)

	var sc_row := HBoxContainer.new()
	sc_row.add_theme_constant_override("separation", 10)
	sc_vbox.add_child(sc_row)

	_scrubber_lbl = UiStyleBuilder.make_title_label("回放步数 Step 24 / 24", 12, UiStyleBuilder.COL_AMBER_BRIGHT)
	_scrubber_lbl.custom_minimum_size = Vector2(154.0, 0.0)
	sc_row.add_child(_scrubber_lbl)

	_scrubber = HSlider.new()
	_scrubber.min_value = 0
	_scrubber.max_value = 24
	_scrubber.step = 1
	_scrubber.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_scrubber.value_changed.connect(_on_scrubber_changed)
	sc_row.add_child(_scrubber)

	_grad_lbl = UiStyleBuilder.make_body_label("梯度 [∂L/∂w0, ∂L/∂w1, ∂L/∂b] = [+0.000, +0.000, +0.000]", 11, UiStyleBuilder.COL_TEAL)
	_grad_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	sc_vbox.add_child(_grad_lbl)


func _rebuild_companion_tabs() -> void:
	for ch in _comp_tabs.get_children():
		ch.queue_free()
	for cid_var in WorldState.companions_owned.keys():
		var cid := str(cid_var)
		var sp := GameData.get_companion(cid)
		var cname := str(sp.get("name", cid))
		var rank := int(WorldState.companions_owned.get(cid, 1))
		var selected := (cid == _selected_comp_id)
		var trec: Variant = WorldState.companion_training.get(cid, null)
		var conv_mark := ""
		if trec is Dictionary and str(((trec as Dictionary).get("summary", {}) as Dictionary).get("quality", "")) == "converged":
			conv_mark = "✦ "
		var btn := UiStyleBuilder.make_amber_pill_button(
			"%s%s %s" % [conv_mark, cname, UiStyleBuilder.get_rank_stars(rank)],
			Vector2(122, 34),
			UiStyleBuilder.COL_AMBER_BRIGHT if selected else UiStyleBuilder.get_species_color(cid),
			selected
		)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void:
			_selected_comp_id = cid
			_rebuild_companion_tabs()
			_run_simulation()
		)
		_comp_tabs.add_child(btn)


func _sync_control_visuals() -> void:
	for dsid in _dataset_btns.keys():
		var btn: Button = _dataset_btns[dsid]
		var on := (str(dsid) == _selected_dataset)
		UiStyleBuilder.apply_button_states(btn, on, UiStyleBuilder.COL_AMBER_BORDER, 11, 8, 5)

	for ds_var in GameData.companion_training.get("datasets", []):
		if ds_var is Dictionary and str((ds_var as Dictionary).get("id", "")) == _selected_dataset:
			_dataset_desc_lbl.text = str((ds_var as Dictionary).get("detail", ""))
			break

	for bs in _batch_btns.keys():
		var btn: Button = _batch_btns[bs]
		var on := (int(bs) == _batch_size)
		UiStyleBuilder.apply_button_states(btn, on, UiStyleBuilder.COL_TEAL if on else UiStyleBuilder.COL_AMBER_BORDER, 10, 6, 4)


func _run_simulation() -> void:
	var sp := GameData.get_companion(_selected_comp_id)
	var shape := str(sp.get("shape", "foundation"))
	var families: Dictionary = GameData.companion_training.get("families", {}) as Dictionary
	var fam: Dictionary = families.get(shape, {}) as Dictionary
	_goal_lbl.text = "当前伙伴「%s」目标：%s" % [str(sp.get("name", _selected_comp_id)), str(fam.get("goal", "稳定收敛并提升泛化鲁棒性。"))]

	var input_dict := {
		"datasetId": _selected_dataset,
		"learningRate": _lr,
		"batchSize": _batch_size,
		"l2": _l2,
		"earlyStop": _early_stop,
	}
	_current_run = _engine_script.call("run_training", _selected_comp_id, input_dict, "validation") as Dictionary

	var series: Array = _current_run.get("series", []) as Array
	var train_vals: Array = (series[0] as Dictionary).get("values", []) as Array if series.size() >= 1 else []
	var max_step := maxi(0, train_vals.size() - 1)
	var summary: Dictionary = _current_run.get("summary", {}) as Dictionary
	var chosen_step := clampi(int(summary.get("chosenStep", max_step)), 0, max_step)
	_replay_step = chosen_step
	_scrubber.max_value = float(max_step)
	_scrubber.set_value_no_signal(float(_replay_step))

	_update_summary_badges()
	_update_scrubber_readout()
	_chart.set_run_data(_current_run, _replay_step)


func _update_summary_badges() -> void:
	var summary: Dictionary = _current_run.get("summary", {}) as Dictionary
	var app_def: Dictionary = _current_run.get("appearance", {}) as Dictionary
	var label := str(app_def.get("label", "收敛 · 共鸣形"))
	var col := Color.html(str(app_def.get("accent", "#91f5c3")))

	var lbl := _quality_badge.get_node_or_null("BadgeLabel") as Label
	if lbl != null:
		lbl.text = label
		lbl.add_theme_color_override("font_color", col)
	var sb := StyleBoxFlat.new()
	sb.bg_color = UiStyleBuilder.COL_AMBER_SUNKEN.lerp(col,0.14)
	sb.border_color = col
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(999)
	sb.content_margin_left = 12.0
	sb.content_margin_right = 12.0
	sb.content_margin_top = 4.0
	sb.content_margin_bottom = 4.0
	sb.anti_aliasing = true
	_quality_badge.add_theme_stylebox_override("panel", sb)

	var acc := float(summary.get("accuracy", 0.0)) * 100.0
	var rob := float(summary.get("robustness", 0.0)) * 100.0
	var t_loss := float(summary.get("trainLoss", 0.0))
	var v_loss := float(summary.get("validationLoss", 0.0))
	var chosen := int(summary.get("chosenStep", 0))
	var assist_s := float(summary.get("assistScale", 1.0))
	var guard_s := float(summary.get("guardScale", 1.0))
	_metrics_lbl.text = "准确率 %.0f%% · 鲁棒 %.0f%% · Train %.3f / Val %.3f · 协击 %.2f× · 护势 %.2f× · #%d" % [
		acc, rob, t_loss, v_loss, assist_s, guard_s, chosen
	]
	_feedback_lbl.text = "诊断：" + str(_current_run.get("feedback", ""))
	_feedback_lbl.add_theme_color_override("font_color", col)

	var rank := int(WorldState.companions_owned.get(_selected_comp_id, 1))
	var cost := int(_engine_script.call("train_cost", rank, _selected_comp_id))
	var cname := str(GameData.get_companion(_selected_comp_id).get("name", _selected_comp_id))
	_apply_btn.text = "✦ 应用训练 · 强化「%s」(消耗 %d 星屑)" % [cname, cost]
	_apply_btn.disabled = WorldState.shards < cost


func _on_scrubber_changed(val: float) -> void:
	_replay_step = int(round(val))
	_update_scrubber_readout()
	_chart.set_run_data(_current_run, _replay_step)


func _update_scrubber_readout() -> void:
	var series: Array = _current_run.get("series", []) as Array
	if series.size() < 2:
		return
	var train_vals: Array = (series[0] as Dictionary).get("values", []) as Array
	var val_vals: Array = (series[1] as Dictionary).get("values", []) as Array
	var updates: Array = _current_run.get("updates", []) as Array
	var max_step := maxi(0, train_vals.size() - 1)
	var idx := clampi(_replay_step, 0, max_step)
	_scrubber_lbl.text = "回放步数 Step %d / %d" % [idx, max_step]

	var tl := float(train_vals[idx]) if idx < train_vals.size() else 0.0
	var vl := float(val_vals[idx]) if idx < val_vals.size() else 0.0
	var g: Array = [0.0, 0.0, 0.0]
	var w: Array = [0.0, 0.0, 0.0]
	if not updates.is_empty():
		var u_idx := clampi(idx - 1 if idx > 0 else 0, 0, updates.size() - 1)
		var upd: Dictionary = updates[u_idx] as Dictionary
		g = upd.get("gradient", [0.0, 0.0, 0.0]) as Array
		w = upd.get("after" if idx > 0 else "before", [0.0, 0.0, 0.0]) as Array

	_grad_lbl.text = "梯度 [∂L/∂w0, ∂L/∂w1, ∂L/∂b] = [%+.3f, %+.3f, %+.3f] | 权重 [%+.2f, %+.2f, %+.2f] | Train %.3f · Val %.3f" % [
		float(g[0]), float(g[1]), float(g[2]),
		float(w[0]), float(w[1]), float(w[2]),
		tl, vl,
	]


func _on_apply_training() -> void:
	var rank := int(WorldState.companions_owned.get(_selected_comp_id, 1))
	var cost := int(_engine_script.call("train_cost", rank, _selected_comp_id))
	if WorldState.shards < cost:
		WorldState.toast_requested.emit("星屑不足，无法写入训练结果！")
		return
	var input_dict: Dictionary = _current_run.get("input", {}) as Dictionary
	var summary: Dictionary = _current_run.get("summary", {}) as Dictionary
	WorldState.record_training_result(_selected_comp_id, input_dict, summary, cost)
	SaveManager.save_game()
	_rebuild_companion_tabs()
	_update_summary_badges()

	var cname := str(GameData.get_companion(_selected_comp_id).get("name", _selected_comp_id))
	var quality := str(summary.get("quality", "converged"))
	if quality == "converged":
		WorldState.toast_requested.emit("「%s」共鸣收敛！阶位与协击/护势系数已应用！" % cname)
	else:
		WorldState.toast_requested.emit("「%s」已写入训练配置（当前状态：%s），可继续微调超参！" % [cname, quality])


## Custom _draw() live Loss Curve Chart (warm amber parchment grid + Training gold vs Validation cyan)
class _LossCurveChart:
	extends Control

	var _run: Dictionary = {}
	var _cursor_step: int = 0

	func _init() -> void:
		clip_contents = true

	func set_run_data(run: Dictionary, cursor_step: int) -> void:
		_run = run
		_cursor_step = cursor_step
		queue_redraw()

	func _draw() -> void:
		var w := size.x
		var h := size.y
		if w < 60.0 or h < 60.0:
			return
		var pad_l := 48.0
		var pad_r := 20.0
		var pad_t := 30.0
		var pad_b := 30.0
		var plot_w := maxf(10.0, w - pad_l - pad_r)
		var plot_h := maxf(10.0, h - pad_t - pad_b)
		var font := UiStyleBuilder.make_cjk_font(500)
		var font_b := UiStyleBuilder.make_cjk_font(700)

		draw_line(Vector2(pad_l, 14.0), Vector2(pad_l + 22.0, 14.0), UiStyleBuilder.COL_AMBER_BRIGHT, 3.0, true)
		draw_string(font_b, Vector2(pad_l + 28.0, 18.0), "训练损失 (Train)", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_AMBER_BRIGHT)
		draw_line(Vector2(pad_l + 150.0, 14.0), Vector2(pad_l + 172.0, 14.0), UiStyleBuilder.COL_TEAL, 3.0, true)
		draw_string(font_b, Vector2(pad_l + 178.0, 18.0), "验证损失 (Val)", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_TEAL)
		draw_circle(Vector2(pad_l + 296.0, 14.0), 5.0, UiStyleBuilder.COL_EMERALD)
		draw_string(font_b, Vector2(pad_l + 306.0, 18.0), "早停检查点", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_EMERALD)

		var series: Array = _run.get("series", []) as Array
		if series.size() < 2:
			return
		var train_vals: Array = (series[0] as Dictionary).get("values", []) as Array
		var val_vals: Array = (series[1] as Dictionary).get("values", []) as Array
		var n := mini(train_vals.size(), val_vals.size())
		if n < 2:
			return

		var y_max := 1.2
		for i in range(n):
			var mv := maxf(float(train_vals[i]), float(val_vals[i]))
			y_max = maxf(y_max, minf(4.5, mv * 1.12))

		# Warm amber-parchment inner plot well
		var well_rect := Rect2(Vector2(pad_l, pad_t), Vector2(plot_w, plot_h))
		draw_rect(well_rect, Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.72), true)
		draw_rect(well_rect, Color(1.0, 0.84, 0.56, 0.24), false, 1.0)

		for i in range(5):
			var frac := float(i) / 4.0
			var gy := pad_t + plot_h * (1.0 - frac)
			draw_line(Vector2(pad_l, gy), Vector2(pad_l + plot_w, gy), Color(1.0, 0.84, 0.56, 0.14), 1.0)
			draw_string(font, Vector2(6.0, gy + 4.0), "%.2f" % (y_max * frac), HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_MUTED)

		var goal_y := pad_t + plot_h * (1.0 - clampf(0.34 / y_max, 0.0, 1.0))
		draw_dashed_line(Vector2(pad_l, goal_y), Vector2(pad_l + plot_w, goal_y), Color(0.52, 0.91, 0.66, 0.52), 1.5, 6.0)
		draw_string(font, Vector2(pad_l + plot_w - 86.0, goal_y - 4.0), "收敛阈值 0.34", HORIZONTAL_ALIGNMENT_LEFT, -1, 10, UiStyleBuilder.COL_EMERALD)

		draw_line(Vector2(pad_l, pad_t), Vector2(pad_l, pad_t + plot_h), Color(1.0, 0.82, 0.52, 0.52), 1.5)
		draw_line(Vector2(pad_l, pad_t + plot_h), Vector2(pad_l + plot_w, pad_t + plot_h), Color(1.0, 0.82, 0.52, 0.52), 1.5)

		var train_pts := PackedVector2Array()
		var val_pts := PackedVector2Array()
		for i in range(n):
			var x := pad_l + plot_w * (float(i) / float(n - 1))
			var ty := pad_t + plot_h * (1.0 - clampf(float(train_vals[i]) / y_max, 0.0, 1.0))
			var vy := pad_t + plot_h * (1.0 - clampf(float(val_vals[i]) / y_max, 0.0, 1.0))
			train_pts.append(Vector2(x, ty))
			val_pts.append(Vector2(x, vy))
			if i % 6 == 0 or i == n - 1:
				draw_string(font, Vector2(x - 6.0, pad_t + plot_h + 18.0), str(i), HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_MUTED)

		# Subtle luminous curve glow + crisp polylines
		draw_polyline(train_pts, Color(UiStyleBuilder.COL_AMBER_BRIGHT.r, UiStyleBuilder.COL_AMBER_BRIGHT.g, UiStyleBuilder.COL_AMBER_BRIGHT.b, 0.24), 7.0, true)
		draw_polyline(val_pts, Color(UiStyleBuilder.COL_TEAL.r, UiStyleBuilder.COL_TEAL.g, UiStyleBuilder.COL_TEAL.b, 0.24), 7.0, true)
		draw_polyline(train_pts, UiStyleBuilder.COL_AMBER_BRIGHT, 3.0, true)
		draw_polyline(val_pts, UiStyleBuilder.COL_TEAL, 3.0, true)

		var summary: Dictionary = _run.get("summary", {}) as Dictionary
		var chosen := clampi(int(summary.get("chosenStep", n - 1)), 0, n - 1)
		var cp := val_pts[chosen]
		draw_dashed_line(Vector2(cp.x, pad_t), Vector2(cp.x, pad_t + plot_h), Color(0.52, 0.91, 0.66, 0.58), 1.6, 5.0)
		draw_circle(cp, 9.5, Color(0.52, 0.91, 0.66, 0.24))
		draw_circle(cp, 7.5, Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.95))
		draw_circle(cp, 5.2, UiStyleBuilder.COL_EMERALD)

		var cur := clampi(_cursor_step, 0, n - 1)
		var cx := val_pts[cur].x
		draw_line(Vector2(cx, pad_t), Vector2(cx, pad_t + plot_h), Color(1.0, 0.96, 0.86, 0.72), 1.8)
		draw_circle(train_pts[cur], 5.2, UiStyleBuilder.COL_AMBER_BRIGHT)
		draw_circle(val_pts[cur], 5.2, UiStyleBuilder.COL_TEAL)

		# Live replay step floating readout pill
		var pill_txt := "Step %d · T %.3f / V %.3f" % [cur, float(train_vals[cur]), float(val_vals[cur])]
		var p_w := font_b.get_string_size(pill_txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x + 14.0
		var p_x := clampf(cx + 8.0 if cx + p_w + 10.0 < pad_l + plot_w else cx - p_w - 8.0, pad_l + 4.0, pad_l + plot_w - p_w - 4.0)
		var p_rect := Rect2(Vector2(p_x, pad_t + 6.0), Vector2(p_w, 20.0))
		draw_rect(p_rect, Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.90), true)
		draw_rect(p_rect, Color(1.0, 0.84, 0.56, 0.65), false, 1.0)
		draw_string(font_b, Vector2(p_rect.position.x + 7.0, p_rect.position.y + 14.0), pill_txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_CREAM)
