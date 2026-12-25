class_name TransparencyLabPanel
extends VBoxContainer
## 训练透明化实验台 —— 对应 Three.js 源 src/features/lab/TransparencyLab.tsx。
## 接通内核：NnTrainer.gd（TransparencyTrainer 两阶段单步）← nnTrainer.ts；
## 底座 TransparentKernel.gd ← nn.ts；诊断 TrainingDiagnostics.gd ← diagnostics.ts；
## 数据 DataGenerators.gd ← datasets.ts / moons.ts / features.ts。
##
## 交互语义（wevi 两阶段，移植自源侧）：
##   阶段 A「显形梯度」= step_gradients：权重不动，梯度累计进 accErrorDer；
##   阶段 B「应用梯度」= apply_gradients：updateWeights 落盘，step+1。
## 决策边界画布 = TransparencyTrainer.boundary() 的真实前向概率网格。

const DATASET_KEYS: Array = ["moons", "spiral", "circle", "xor", "gauss"]
const ACTIVATION_LABELS: Dictionary = {
	"tanh": "tanh", "relu": "ReLU", "sigmoid": "sigmoid", "linear": "线性",
}
const HIDDEN_OPTIONS: Array = [[], [8], [8, 8]]
const HIDDEN_LABELS: Array = ["无隐藏层", "单层 8", "双层 8·8"]


## 学习率档位显示名（Godot 4.8 的 % 运算符不支持 %g，故手工格式化 + 去尾零）。
static func lr_label(v: float) -> String:
	if v >= 1.0:
		return "%d" % int(v)
	var s := "%.5f" % v
	while s.ends_with("0"):
		s = s.substr(0, s.length() - 1)
	if s.ends_with("."):
		s = s.substr(0, s.length() - 1)
	return s

var _trainer: NnTrainer.TransparencyTrainer = null
var _canvas: LabKernelCanvas = null
var _dataset_option: OptionButton = null
var _activation_option: OptionButton = null
var _hidden_option: OptionButton = null
var _lr_option: OptionButton = null
var _noise_slider: HSlider = null
var _seed_spin: SpinBox = null
var _batch_spin: SpinBox = null
var _feature_checks: Dictionary = {}
var _status_label: Label = null
var _metrics_label: Label = null
var _diag_label: Label = null
var _last_diag_layers: Array = []


func _ready() -> void:
	_build()
	_reset_trainer()


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 8)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("训练透明化 · 手写反传逐步检查", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：TransparentKernel.gd · NnTrainer.gd · TrainingDiagnostics.gd（nn.ts / nnTrainer.ts / diagnostics.ts 移植）",
		11, UiStyleBuilder.COL_MUTED)
	provenance.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	# autowrap Label 在 HBox 里最小宽度可塌成 1px（CJK 逐字换行）→ 必须给宽度下限
	provenance.custom_minimum_size = Vector2(430, 0)
	provenance.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(provenance)

	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 10)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(body)

	_canvas = LabKernelCanvas.new()
	_canvas.custom_minimum_size = Vector2(430, 430)
	_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_canvas.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(_canvas)

	var side := ScrollContainer.new()
	side.custom_minimum_size = Vector2(308, 0)
	side.size_flags_vertical = Control.SIZE_EXPAND_FILL
	side.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	body.add_child(side)
	var side_box := VBoxContainer.new()
	side_box.add_theme_constant_override("separation", 6)
	side_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	side.add_child(side_box)

	_dataset_option = _option_from_keys(DATASET_KEYS, DataGenerators.DATASET_LABELS)
	_dataset_option.item_selected.connect(func(_idx: int) -> void: _reset_trainer())
	side_box.add_child(_make_row("数据集", _dataset_option))

	_activation_option = OptionButton.new()
	for key_v in NnTrainer.ACTIVATION_KEYS:
		_activation_option.add_item(str(ACTIVATION_LABELS.get(str(key_v), str(key_v))))
	_activation_option.item_selected.connect(func(_idx: int) -> void: _reset_trainer())
	side_box.add_child(_make_row("激活函数", _activation_option))

	_hidden_option = OptionButton.new()
	for label_v in HIDDEN_LABELS:
		_hidden_option.add_item(str(label_v))
	_hidden_option.item_selected.connect(func(_idx: int) -> void: _reset_trainer())
	side_box.add_child(_make_row("隐藏层", _hidden_option))

	_lr_option = OptionButton.new()
	for i in NnTrainer.LR_LADDER.size():
		_lr_option.add_item("η = %s" % lr_label(float(NnTrainer.LR_LADDER[i])))
	_lr_option.select(4) # 0.001
	_lr_option.item_selected.connect(func(_idx: int) -> void: _sync_live_config())
	side_box.add_child(_make_row("学习率", _lr_option))

	_noise_slider = HSlider.new()
	_noise_slider.min_value = 0.0
	_noise_slider.max_value = 0.4
	_noise_slider.step = 0.01
	_noise_slider.value = 0.12
	_noise_slider.custom_minimum_size = Vector2(150, 18)
	_noise_slider.value_changed.connect(func(_v: float) -> void: _reset_trainer())
	side_box.add_child(_make_row("噪声", _noise_slider))

	_seed_spin = SpinBox.new()
	_seed_spin.min_value = 0
	_seed_spin.max_value = 9999
	_seed_spin.value = 7
	_seed_spin.value_changed.connect(func(_v: float) -> void: _reset_trainer())
	side_box.add_child(_make_row("随机种子", _seed_spin))

	_batch_spin = SpinBox.new()
	_batch_spin.min_value = 4
	_batch_spin.max_value = 64
	_batch_spin.value = 16
	_batch_spin.value_changed.connect(func(_v: float) -> void: _sync_live_config())
	side_box.add_child(_make_row("批大小", _batch_spin))

	var feature_row := HBoxContainer.new()
	feature_row.add_theme_constant_override("separation", 4)
	var feature_label := UiStyleBuilder.make_body_label("输入特征", 12, UiStyleBuilder.COL_MUTED)
	feature_label.custom_minimum_size = Vector2(66, 0)
	feature_label.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	feature_row.add_child(feature_label)
	var feature_grid := HFlowContainer.new()
	feature_grid.add_theme_constant_override("separation", 4)
	for feat_v in DataGenerators.INPUT_FEATURES:
		var feat: Dictionary = feat_v
		var check := CheckButton.new()
		check.text = str(feat["label"])
		check.button_pressed = str(feat["key"]) in ["x1", "x2"]
		check.add_theme_font_size_override("font_size", 12)
		check.toggled.connect(func(_on: bool) -> void: _reset_trainer())
		_feature_checks[str(feat["key"])] = check
		feature_grid.add_child(check)
	feature_row.add_child(feature_grid)
	side_box.add_child(feature_row)

	var btn_row := HBoxContainer.new()
	btn_row.add_theme_constant_override("separation", 6)
	btn_row.add_child(_make_button("① 显形梯度", _on_step_gradients))
	btn_row.add_child(_make_button("② 应用梯度", _on_apply_gradients))
	side_box.add_child(btn_row)
	var btn_row2 := HBoxContainer.new()
	btn_row2.add_theme_constant_override("separation", 6)
	btn_row2.add_child(_make_button("连续 ×10 步", _on_train_batch_steps))
	btn_row2.add_child(_make_button("重置网络", _reset_trainer))
	side_box.add_child(btn_row2)

	_status_label = UiStyleBuilder.make_body_label("相位：—", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	side_box.add_child(_status_label)

	_metrics_label = UiStyleBuilder.make_body_label("train / val：—", 12, UiStyleBuilder.COL_SUBTEXT)
	_metrics_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	side_box.add_child(_metrics_label)

	_diag_label = UiStyleBuilder.make_body_label("诊断：先点「① 显形梯度」查看 grad:data 与饱和度", 12, UiStyleBuilder.COL_TEAL)
	_diag_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	side_box.add_child(_diag_label)

	var legend := UiStyleBuilder.make_body_label(
		"图例：琥珀点=类1 · 青点=类0 · 边界网格=类1概率（暖色越浓越确信）", 11, UiStyleBuilder.COL_MUTED)
	legend.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	side_box.add_child(legend)


func _option_from_keys(keys: Array, label_map: Dictionary) -> OptionButton:
	var option := OptionButton.new()
	for i in keys.size():
		var key := str(keys[i])
		option.add_item(str(label_map.get(key, key)))
	return option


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


func _current_config() -> Dictionary:
	var features: Array = []
	for key_v in _feature_checks.keys():
		var check: CheckButton = _feature_checks[key_v]
		if check.button_pressed:
			features.append(str(key_v))
	if features.is_empty():
		features = ["x1", "x2"]
	var hidden: Array = HIDDEN_OPTIONS[clampi(_hidden_option.selected, 0, HIDDEN_OPTIONS.size() - 1)]
	return {
		"dataset": str(DATASET_KEYS[clampi(_dataset_option.selected, 0, DATASET_KEYS.size() - 1)]),
		"noise": float(_noise_slider.value),
		"lr": float(NnTrainer.LR_LADDER[clampi(_lr_option.selected, 0, NnTrainer.LR_LADDER.size() - 1)]),
		"regRate": 0.0,
		"activation": str(NnTrainer.ACTIVATION_KEYS[clampi(_activation_option.selected, 0, NnTrainer.ACTIVATION_KEYS.size() - 1)]),
		"hidden": hidden.duplicate(),
		"features": features,
		"batch": int(_batch_spin.value),
		"seed": int(_seed_spin.value),
	}


func _reset_trainer() -> void:
	_trainer = NnTrainer.TransparencyTrainer.new(_current_config())
	_last_diag_layers = []
	_refresh_canvas()
	_refresh_readouts()


func _sync_live_config() -> void:
	# lr / batch 不需重建网络：直接写进 trainer.config（apply_gradients 时读取）。
	if _trainer == null:
		return
	_trainer.config["lr"] = float(NnTrainer.LR_LADDER[clampi(_lr_option.selected, 0, NnTrainer.LR_LADDER.size() - 1)])
	_trainer.config["batch"] = int(_batch_spin.value)


func _refresh_canvas() -> void:
	if _trainer == null or _canvas == null:
		return
	_canvas.set_scatter(_trainer.points, _trainer.labels, DataGenerators.plane_for(str(_trainer.config.get("dataset", "moons"))))
	_canvas.set_boundary(_trainer.boundary(48), 48, DataGenerators.plane_for(str(_trainer.config.get("dataset", "moons"))))
	_canvas.caption = "决策边界 = 当前权重对 48×48 网格的真实前向概率"


func _refresh_readouts() -> void:
	if _trainer == null:
		return
	var train_eval := _trainer.evaluate_train()
	var val_eval := _trainer.evaluate_val()
	var phase_text := "下一步：① 算梯度（权重不动，梯度显形）" if _trainer.phase == "gradients" \
		else "下一步：② 应用梯度（updateWeights 落盘）"
	_status_label.text = "第 %d 步 · %s" % [_trainer.step, phase_text]
	_metrics_label.text = "train loss %.4f · acc %.1f%%　|　val loss %.4f · acc %.1f%%　|　死链路 %d" % [
		float(train_eval["loss"]), float(train_eval["acc"]) * 100.0,
		float(val_eval["loss"]), float(val_eval["acc"]) * 100.0,
		_trainer.dead_link_count(),
	]
	if not _last_diag_layers.is_empty():
		var mean_ratio := TrainingDiagnostics.mean_grad_data_ratio(_last_diag_layers)
		var lines: Array = ["诊断（阶段 A 窗口）：grad:data 全网均值 %.4f" % mean_ratio]
		for layer_v in _last_diag_layers:
			var layer: Dictionary = layer_v
			lines.append("  层 %s：饱和度 %.0f%% · grad:data %.4f" % [
				str(layer["layer"]), float(layer["saturation"]) * 100.0, float(layer["gradDataRatio"])])
		_diag_label.text = "\n".join(lines)


func _on_step_gradients() -> void:
	if _trainer == null:
		return
	var result := _trainer.step_gradients()
	_last_diag_layers = result["layers"]
	_refresh_readouts()


func _on_apply_gradients() -> void:
	if _trainer == null or _trainer.phase != "apply":
		if _trainer != null:
			_status_label.text = "先点「① 显形梯度」累计梯度，再应用（wevi 两阶段语义）"
		return
	var result := _trainer.apply_gradients()
	_status_label.text = "已应用梯度 · update:data 全网均值 %.4f" % float(result["meanUpdateRatio"])
	_refresh_canvas()
	_refresh_readouts()


func _on_train_batch_steps() -> void:
	if _trainer == null:
		return
	for _i in 10:
		_trainer.train_step()
	_last_diag_layers = []
	_refresh_canvas()
	_refresh_readouts()