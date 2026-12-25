class_name MnistLabPanel
extends VBoxContainer
## MNIST 手写数字训练台 —— 对应 Three.js 源 src/features/lab/MnistLab.tsx。
## 接通内核：MnistPipeline.gd（mnist.ts / mnistTrainer.ts / mnistAugmentation.ts /
## mnistPracticeSpecs.ts / mnistComparison.ts / expertRouting.ts 移植）。
##
## 784 → hidden(relu) → 10(softmax) 手动训练循环；优化器 / 损失 / 冻结 / 回放 /
## 锚定语义与源一致（行为级对拍，非逐位——TFJS float32 GPU kernel 不可移植）。
## 训练为异步分帧执行，避免阻塞 UI；数据来自 res://data/mnist_lite.json。

signal demo_finished()

const HIDDEN_OPTIONS: Array = [32, 64, 128]
const LR_KEYS: Array = [0.0001, 0.0003, 0.001, 0.003, 0.01]

var _data: Dictionary = {}
var _trainer: MnistPipeline.MnistTrainer = null
var _training := false
var _auto_demo_done := false

var _optimizer_option: OptionButton = null
var _loss_option: OptionButton = null
var _lr_option: OptionButton = null
var _batch_spin: SpinBox = null
var _hidden_option: OptionButton = null
var _seed_spin: SpinBox = null
var _steps_slider: HSlider = null
var _train_button: Button = null
var _metrics_label: Label = null
var _canvas: LabKernelCanvas = null
var _confusion_box: GridContainer = null
var _wall_box: HFlowContainer = null
var _augment_box: HBoxContainer = null
var _ablation_label: Label = null
var _status_label: Label = null
var _loss_history: Array = []


func _ready() -> void:
	_build()
	_data = MnistPipeline.load_mnist_lite()
	if int(_data.get("train", {}).get("count", 0)) == 0:
		_status_label.text = "数据文件缺失或为空：res://data/mnist_lite.json"
		_train_button.disabled = true
		return
	_status_label.text = "数据就绪：train %d · test %d（28×28 · base64 uint8）" % [
		int(_data["train"]["count"]), int(_data["test"]["count"])]


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 6)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("MNIST 手写数字 · 训练管线", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：MnistPipeline.gd（mnistTrainer.ts 等 6 文件移植 · 手动反传）", 11, UiStyleBuilder.COL_MUTED)
	title_row.add_child(provenance)

	var controls := HFlowContainer.new()
	controls.add_theme_constant_override("separation", 8)
	add_child(controls)

	_optimizer_option = _option_from_pairs(MnistPipeline.MNIST_OPTIMIZERS, "label")
	controls.add_child(_make_row("优化器", _optimizer_option))
	_loss_option = _option_from_pairs(MnistPipeline.MNIST_LOSSES, "label")
	controls.add_child(_make_row("损失", _loss_option))

	_lr_option = OptionButton.new()
	for v in LR_KEYS:
		_lr_option.add_item("η = %s" % TransparencyLabPanel.lr_label(float(v)))
	_lr_option.select(3) # 0.003
	controls.add_child(_make_row("学习率", _lr_option))

	_batch_spin = SpinBox.new()
	_batch_spin.min_value = 8
	_batch_spin.max_value = 64
	_batch_spin.value = 24
	controls.add_child(_make_row("批大小", _batch_spin))

	_hidden_option = OptionButton.new()
	for v in HIDDEN_OPTIONS:
		_hidden_option.add_item("%d" % int(v))
	_hidden_option.select(0) # 32（教学速度优先；128 为源缺省）
	controls.add_child(_make_row("隐藏层", _hidden_option))

	_seed_spin = SpinBox.new()
	_seed_spin.min_value = 0
	_seed_spin.max_value = 9999
	_seed_spin.value = 42
	controls.add_child(_make_row("种子", _seed_spin))

	_steps_slider = HSlider.new()
	_steps_slider.min_value = 5
	_steps_slider.max_value = 60
	_steps_slider.step = 5
	_steps_slider.value = 20
	_steps_slider.custom_minimum_size = Vector2(120, 18)
	controls.add_child(_make_row("步数", _steps_slider))

	_train_button = _make_button("开始训练", _on_train_pressed)
	controls.add_child(_train_button)
	controls.add_child(_make_button("评估测试集", _on_evaluate))
	controls.add_child(_make_button("测试样本墙", _on_sample_wall))
	controls.add_child(_make_button("增强对照（旋转18°+噪声24）", _on_augment_demo))
	controls.add_child(_make_button("消融规格速查", _on_ablation_specs))

	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 10)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(body)

	var left := VBoxContainer.new()
	left.add_theme_constant_override("separation", 6)
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(left)

	_metrics_label = UiStyleBuilder.make_body_label("尚未训练。点「开始训练」跑一个 mini-batch 循环。", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_metrics_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	left.add_child(_metrics_label)

	_canvas = LabKernelCanvas.new()
	_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_canvas.size_flags_vertical = Control.SIZE_EXPAND_FILL
	left.add_child(_canvas)

	left.add_child(UiStyleBuilder.make_body_label("数据增强对照（mnistAugmentation.ts · LCG seed=42 确定性）", 12, UiStyleBuilder.COL_MUTED))
	_augment_box = HBoxContainer.new()
	_augment_box.add_theme_constant_override("separation", 12)
	left.add_child(_augment_box)

	var right := ScrollContainer.new()
	right.custom_minimum_size = Vector2(300, 0)
	right.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	body.add_child(right)
	var right_box := VBoxContainer.new()
	right_box.add_theme_constant_override("separation", 6)
	right_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right.add_child(right_box)

	right_box.add_child(UiStyleBuilder.make_body_label("混淆矩阵（行=真值 · 列=预测 · 对角=命中）", 12, UiStyleBuilder.COL_MUTED))
	var confusion_panel := PanelContainer.new()
	confusion_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style())
	confusion_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	confusion_panel.add_child(_build_confusion_grid())
	right_box.add_child(confusion_panel)

	_ablation_label = UiStyleBuilder.make_body_label("—", 11, UiStyleBuilder.COL_SUBTEXT)
	_ablation_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right_box.add_child(_ablation_label)

	right_box.add_child(UiStyleBuilder.make_body_label("测试样本墙（当前权重的真实预测）", 12, UiStyleBuilder.COL_MUTED))
	_wall_box = HFlowContainer.new()
	_wall_box.add_theme_constant_override("separation", 8)
	right_box.add_child(_wall_box)

	_status_label = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_TEAL)
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	add_child(_status_label)


func _option_from_pairs(pairs: Array, label_key: String) -> OptionButton:
	var option := OptionButton.new()
	for pair_v in pairs:
		option.add_item(str((pair_v as Dictionary)[label_key]))
	return option


func _build_confusion_grid() -> GridContainer:
	_confusion_box = GridContainer.new()
	_confusion_box.columns = 11
	_confusion_box.add_theme_constant_override("separation", 2)
	for row in 11:
		for col in 11:
			var cell := UiStyleBuilder.make_body_label("", 10, UiStyleBuilder.COL_MUTED)
			cell.custom_minimum_size = Vector2(24, 16)
			cell.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			_confusion_box.add_child(cell)
	return _confusion_box


func _make_row(label_text: String, control: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 4)
	var lbl := UiStyleBuilder.make_body_label(label_text, 12, UiStyleBuilder.COL_MUTED)
	lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	row.add_child(lbl)
	control.size_flags_vertical = Control.SIZE_SHRINK_CENTER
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
	btn.custom_minimum_size = Vector2(0, 30)
	UiStyleBuilder.attach_button_feedback(btn)
	btn.pressed.connect(callback)
	return btn


func _create_trainer() -> MnistPipeline.MnistTrainer:
	return MnistPipeline.MnistTrainer.new(_data, {
		"lr": float(LR_KEYS[clampi(_lr_option.selected, 0, LR_KEYS.size() - 1)]),
		"batch": int(_batch_spin.value),
		"hidden": int(HIDDEN_OPTIONS[clampi(_hidden_option.selected, 0, HIDDEN_OPTIONS.size() - 1)]),
		"optimizer": str((MnistPipeline.MNIST_OPTIMIZERS[clampi(_optimizer_option.selected, 0, MnistPipeline.MNIST_OPTIMIZERS.size() - 1)] as Dictionary)["optimizer"]),
		"loss": str((MnistPipeline.MNIST_LOSSES[clampi(_loss_option.selected, 0, MnistPipeline.MNIST_LOSSES.size() - 1)] as Dictionary)["loss"]),
		"seed": int(_seed_spin.value),
	})


func _on_train_pressed() -> void:
	if _training:
		return
	_loss_history = []
	await _run_training(int(_steps_slider.value), false)


## 异步分帧训练：每步让出一帧，UI 不冻结。
func _run_training(steps: int, is_demo: bool) -> void:
	if _data.is_empty() or _training:
		return
	_training = true
	_train_button.disabled = true
	_trainer = _create_trainer()
	_status_label.text = "训练中…（%s · hidden %d）" % [
		str((MnistPipeline.MNIST_OPTIMIZERS[_optimizer_option.selected] as Dictionary)["label"]),
		int(HIDDEN_OPTIONS[_hidden_option.selected])]
	for _step in steps:
		if not is_inside_tree():
			_training = false
			return
		var result := _trainer.train_step()
		var metrics: Dictionary = result["metrics"]
		_loss_history.append({"step": float(metrics["step"]), "loss": float(metrics["loss"])})
		_metrics_label.text = "步 %d · epoch %d · loss %.4f · 批内 acc %.1f%%" % [
			int(metrics["step"]), int(metrics["epoch"]), float(metrics["loss"]), float(metrics["acc"]) * 100.0]
		var pts: Array = []
		for row_v in _loss_history:
			var row: Dictionary = row_v
			pts.append(Vector2(float(row["step"]), float(row["loss"])))
		_canvas.set_curves([{"name": "loss", "pts": pts, "color": UiStyleBuilder.COL_AMBER}], Rect2())
		_canvas.caption = "训练 loss 曲线（横轴 = step）"
		await get_tree().process_frame
	_training = false
	_train_button.disabled = false
	_status_label.text = "训练完成 %d 步。点「评估测试集」看准确率与混淆矩阵。" % steps
	if is_demo:
		demo_finished.emit()


## QA / 首屏演示：小网络快跑 10 步（异步），完成后发 demo_finished。
func quick_demo() -> void:
	if _auto_demo_done or _training or _data.is_empty():
		return
	_auto_demo_done = true
	_run_training(10, true)


## 探针 / QA 用：训练（含演示）是否仍在进行。
func is_demo_running() -> bool:
	return _training


func _on_evaluate() -> void:
	if _trainer == null:
		_status_label.text = "先训练几步再评估。"
		return
	var evaluation := _trainer.evaluate_test()
	_render_confusion(evaluation["confusion"])
	_metrics_label.text += "\n测试集 acc %.1f%%（macroF1 %.4f）" % [
		float(evaluation["acc"]) * 100.0, MnistPipeline.macro_f1(evaluation["confusion"])]
	_status_label.text = "评估完成：%d 张测试图。" % int(_data["test"]["count"])


func _render_confusion(confusion: Array) -> void:
	# 首行 = 列头（0..9），随后 10 行。
	var idx := 0
	for col in 10:
		_set_confusion_cell(idx, str(col), UiStyleBuilder.COL_MUTED)
		idx += 1
	for row in 10:
		_set_confusion_cell(idx, str(row), UiStyleBuilder.COL_MUTED)
		idx += 1
		for col in 10:
			var count := int((confusion[row] as Array)[col])
			var color := UiStyleBuilder.COL_EMERALD if row == col else (UiStyleBuilder.COL_CORAL if count > 0 else UiStyleBuilder.COL_MUTED)
			_set_confusion_cell(idx, str(count) if count > 0 else "·", color)
			idx += 1


func _set_confusion_cell(idx: int, text: String, color: Color) -> void:
	var cell: Label = _confusion_box.get_child(idx)
	cell.text = text
	cell.add_theme_color_override("font_color", color)


func _image_texture_from(split: Dictionary, index: int) -> ImageTexture:
	var rgba := MnistPipeline.image_to_rgba(split, index, 28)
	var img := Image.create_from_data(28, 28, false, Image.FORMAT_RGBA8, rgba)
	var texture := ImageTexture.create_from_image(img)
	return texture


func _on_sample_wall() -> void:
	if _trainer == null:
		_status_label.text = "先训练几步再开样本墙。"
		return
	for child_v in _wall_box.get_children():
		(child_v as Node).free()
	var predictions := _trainer.test_predictions()
	var test_split: Dictionary = _data["test"]
	for i in mini(6, predictions.size()):
		var pred: Dictionary = predictions[i]
		var column := VBoxContainer.new()
		column.add_theme_constant_override("separation", 2)
		var rect := TextureRect.new()
		rect.texture = _image_texture_from(test_split, i)
		rect.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		rect.custom_minimum_size = Vector2(56, 56)
		rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		rect.stretch_mode = TextureRect.STRETCH_SCALE
		column.add_child(rect)
		var ok := bool(pred["correct"])
		var caption := UiStyleBuilder.make_body_label(
			"%d→%d %s" % [int(pred["label"]), int(pred["pred"]), "✓" if ok else "✗"],
			12, UiStyleBuilder.COL_EMERALD if ok else UiStyleBuilder.COL_CORAL)
		caption.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		column.add_child(caption)
		_wall_box.add_child(column)
	_status_label.text = "样本墙：前 %d 张测试图的当前预测。" % mini(6, predictions.size())


func _on_augment_demo() -> void:
	for child_v in _augment_box.get_children():
		(child_v as Node).free()
	var single := MnistPipeline.sample_per_digit(_data["test"], 1)
	var augmented := MnistPipeline.augment_digits(single, 18.0, 24.0)
	_augment_box.add_child(_make_image_pair("原图", single, 0))
	_augment_box.add_child(_make_image_pair("增强后", augmented, 0))
	_status_label.text = "增强对照：±18° 旋转 + 灰度噪声（LCG 确定性，同 seed 同输出）。"


func _make_image_pair(title: String, split: Dictionary, index: int) -> VBoxContainer:
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 2)
	var rect := TextureRect.new()
	rect.texture = _image_texture_from(split, index)
	rect.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	rect.custom_minimum_size = Vector2(56, 56)
	rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	rect.stretch_mode = TextureRect.STRETCH_SCALE
	column.add_child(rect)
	var caption := UiStyleBuilder.make_body_label(title, 11, UiStyleBuilder.COL_MUTED)
	caption.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	column.add_child(caption)
	return column


func _on_ablation_specs() -> void:
	var lines: Array = ["9 格消融规格（LR × Batch，与源码 flatMap 顺序一致）："]
	for spec_v in MnistPipeline.mnist_ablation():
		lines.append("  · " + str((spec_v as Dictionary)["label"]))
	_ablation_label.text = "\n".join(lines)
	_status_label.text = "消融规格来自 mnistPracticeSpecs.ts（源侧消融练习的数据规格）。"