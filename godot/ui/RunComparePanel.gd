class_name RunComparePanel
extends VBoxContainer
## 多 run 对比实验台 —— 对应 Three.js 源 src/features/lab/RunCompareView.tsx。
## 接通内核：RunTracker.gd（tracker.ts 指标模型 + runRegistry.ts 会话级注册表）。
##
## SwanLab 三条正确性规则在本台的体现：
##   · 列先于数据声明（define 之后才 record，未声明 key 一律被内核忽略）；
##   · run 的 step 单调（record 拒收回退 step）；
##   · 非有限值丢弃、同 step 去重。
## 训练数据由 NnTrainer.TransparencyTrainer 真实产生——「记录新 run」不是假数据。

const RUN_TOKENS: Array = [
	UiStyleBuilder.COL_AMBER,
	UiStyleBuilder.COL_TEAL,
	UiStyleBuilder.COL_VIOLET,
	UiStyleBuilder.COL_CORAL,
	UiStyleBuilder.COL_EMERALD,
	UiStyleBuilder.COL_AMBER_BRIGHT,
]

const DATASET_KEYS: Array = ["moons", "spiral", "circle", "xor", "gauss"]

var _run_list: ItemList = null
var _canvas: LabKernelCanvas = null
var _dataset_option: OptionButton = null
var _lr_option: OptionButton = null
var _steps_slider: HSlider = null
var _seed_spin: SpinBox = null
var _status_label: Label = null
var _table_label: Label = null
var _record_button: Button = null


func _ready() -> void:
	_build()
	_refresh_list()
	_record_run.call_deferred() # 首屏自动记录一条演示 run（注册表会话级）


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 8)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("运行对比 · 多 run 注册表", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：RunTracker.gd（tracker.ts + runRegistry.ts 移植 · SwanLab 语义）", 11, UiStyleBuilder.COL_MUTED)
	title_row.add_child(provenance)

	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 10)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(body)

	var left := VBoxContainer.new()
	left.add_theme_constant_override("separation", 6)
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(left)

	_canvas = LabKernelCanvas.new()
	_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_canvas.size_flags_vertical = Control.SIZE_EXPAND_FILL
	left.add_child(_canvas)

	_table_label = UiStyleBuilder.make_body_label("选中 run 的末值对照：—", 12, UiStyleBuilder.COL_SUBTEXT)
	_table_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	left.add_child(_table_label)

	var right := VBoxContainer.new()
	right.add_theme_constant_override("separation", 6)
	right.custom_minimum_size = Vector2(320, 0)
	body.add_child(right)

	var dataset_option := OptionButton.new()
	for i in DATASET_KEYS.size():
		var key := str(DATASET_KEYS[i])
		dataset_option.add_item(str(DataGenerators.DATASET_LABELS.get(key, key)))
	_dataset_option = dataset_option
	right.add_child(_make_row("数据集", _dataset_option))

	var lr_option := OptionButton.new()
	for i in NnTrainer.LR_LADDER.size():
		lr_option.add_item("η = %s" % TransparencyLabPanel.lr_label(float(NnTrainer.LR_LADDER[i])))
	lr_option.select(5) # 0.003
	_lr_option = lr_option
	right.add_child(_make_row("学习率", _lr_option))

	_steps_slider = HSlider.new()
	_steps_slider.min_value = 10
	_steps_slider.max_value = 120
	_steps_slider.step = 5
	_steps_slider.value = 40
	_steps_slider.custom_minimum_size = Vector2(180, 18)
	right.add_child(_make_row("训练步数", _steps_slider))

	_seed_spin = SpinBox.new()
	_seed_spin.min_value = 0
	_seed_spin.max_value = 9999
	_seed_spin.value = 11
	right.add_child(_make_row("随机种子", _seed_spin))

	_record_button = _make_button("记录新 run（真实训练）", _record_run)
	right.add_child(_record_button)

	right.add_child(UiStyleBuilder.make_body_label("已保存 run（多选 = 同图对比）", 12, UiStyleBuilder.COL_MUTED))
	var list_panel := PanelContainer.new()
	list_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style())
	list_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_run_list = ItemList.new()
	_run_list.select_mode = ItemList.SELECT_MULTI
	_run_list.add_theme_font_size_override("font_size", 13)
	_run_list.item_selected.connect(func(_idx: int) -> void: _refresh_compare())
	list_panel.add_child(_run_list)
	right.add_child(list_panel)

	var btn_row := HBoxContainer.new()
	btn_row.add_theme_constant_override("separation", 6)
	btn_row.add_child(_make_button("删除选中", _remove_selected))
	btn_row.add_child(_make_button("清空注册表", _clear_registry))
	right.add_child(btn_row)

	_status_label = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_TEAL)
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(_status_label)


func _make_row(label_text: String, control: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	var lbl := UiStyleBuilder.make_body_label(label_text, 12, UiStyleBuilder.COL_MUTED)
	lbl.custom_minimum_size = Vector2(66, 0)
	lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	row.add_child(lbl)
	control.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(control)
	return row


func _make_button(text: String, callback: Callable) -> Button:
	var btn := Button.new()
	btn.text = text
	btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
	btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_HOVER))
	btn.add_theme_stylebox_override("pressed", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_PRESSED))
	btn.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
	btn.add_theme_font_size_override("font_size", 13)
	btn.custom_minimum_size = Vector2(0, 32)
	btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	UiStyleBuilder.attach_button_feedback(btn)
	btn.pressed.connect(callback)
	return btn


## 真实训练一段 TransparencyTrainer，按 SwanLab 规则记录并快照进注册表。
func _record_run() -> void:
	var dataset := str(DATASET_KEYS[clampi(_dataset_option.selected, 0, DATASET_KEYS.size() - 1)])
	var lr := float(NnTrainer.LR_LADDER[clampi(_lr_option.selected, 0, NnTrainer.LR_LADDER.size() - 1)])
	var steps := int(_steps_slider.value)
	var seed := int(_seed_spin.value)

	var tracker := RunTracker.new({"name": "%s-lab" % dataset, "group": "lab", "tags": ["run-compare"]})
	# 规则 1：列先于数据声明。
	tracker.define([
		{"key": "train/loss", "section": "train"},
		{"key": "val/loss", "section": "eval"},
		{"key": "train/acc", "section": "train"},
		{"key": "val/acc", "section": "eval"},
	])
	var trainer := NnTrainer.TransparencyTrainer.new({
		"dataset": dataset, "noise": 0.12, "lr": lr, "regRate": 0.0,
		"activation": "tanh", "hidden": [8], "features": ["x1", "x2"],
		"batch": 16, "seed": seed,
	})
	for step in range(1, steps + 1):
		trainer.train_step()
		if step % 4 == 0 or step == steps:
			var train_eval := trainer.evaluate_train()
			var val_eval := trainer.evaluate_val()
			tracker.record({
				"train/loss": float(train_eval["loss"]),
				"val/loss": float(val_eval["loss"]),
				"train/acc": float(train_eval["acc"]),
				"val/acc": float(val_eval["acc"]),
			})
	var saved: Variant = RunTracker.run_registry().save(tracker, [
		"dataset=%s" % dataset, "lr=%s" % TransparencyLabPanel.lr_label(lr), "steps=%d" % steps, "seed=%d" % seed,
	])
	if saved == null:
		_status_label.text = "记录被内核拒收（空 run 不入注册表）。"
	else:
		_status_label.text = "已保存「%s」：%d 步 · %d 条指标列。" % [
			str((saved as Dictionary)["meta"]["name"]), int((saved as Dictionary)["stepCount"]),
			((saved as Dictionary)["series"] as Dictionary).size()]
	_refresh_list()


func _remove_selected() -> void:
	for idx in _run_list.get_selected_items():
		var run: Dictionary = RunTracker.run_registry().all()[_list_index_to_run(idx)]
		RunTracker.run_registry().remove(str(run["id"]))
	_refresh_list()


func _clear_registry() -> void:
	RunTracker.run_registry().clear()
	_refresh_list()


func _refresh_list() -> void:
	_run_list.clear()
	var runs: Array = RunTracker.run_registry().all()
	for i in runs.size():
		var run: Dictionary = runs[i]
		var meta: Dictionary = run["meta"]
		_run_list.add_item("%s · %d 步 · 末值 val/loss %s" % [
			str(meta["name"]), int(run["stepCount"]), _format_final(run, "val/loss")])
	_refresh_compare()


func _list_index_to_run(list_idx: int) -> int:
	# ItemList 顺序 = 注册表顺序（remove/clear 后同步刷新）。
	return clampi(list_idx, 0, maxi(RunTracker.run_registry().all().size() - 1, 0))


func _format_final(run: Dictionary, key: String) -> String:
	var value: Variant = RunTracker.final_value(run, key)
	return "—" if value == null else "%.4f" % float(value)


func _refresh_compare() -> void:
	var runs: Array = RunTracker.run_registry().all()
	var selected := _run_list.get_selected_items()
	if selected.is_empty():
		selected = range(runs.size()) # 未选中 → 全部对比
	var curves: Array = []
	var lines: Array = []
	for slot in selected.size():
		var run: Dictionary = runs[int(selected[slot])]
		var color: Color = RUN_TOKENS[slot % RUN_TOKENS.size()]
		var series: Variant = (run["series"] as Dictionary).get("val/loss")
		if series != null:
			var pts: Array = []
			for row_v in series:
				var row: Dictionary = row_v
				pts.append(Vector2(float(row["step"]), float(row["value"])))
			curves.append({"name": str(run["meta"]["name"]), "pts": pts, "color": color})
		lines.append("%s：末值 train/loss %s · val/loss %s · val/acc %s" % [
			str(run["meta"]["name"]),
			_format_final(run, "train/loss"), _format_final(run, "val/loss"), _format_final(run, "val/acc")])
	_canvas.set_curves(curves, Rect2())
	_canvas.caption = "val/loss 曲线（横轴 = 步数）· 多选 run 同图对比"
	_table_label.text = "选中 run 的末值对照：\n" + ("\n".join(PackedStringArray(lines)) if not lines.is_empty() else "（注册表为空）")