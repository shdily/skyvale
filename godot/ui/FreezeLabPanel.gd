class_name FreezeLabPanel
extends VBoxContainer
## 冻结 / 解冻微调实验台 —— 对应 Three.js 源 src/features/lab/FreezeLab.tsx。
## 接通内核：FreezePlanLib（FreezePlan.gd · freezePlan.ts 移植 · ch06 freeze-unfreeze 语义）。
##
## 玩具骨干 [2→8→8→1]，「块」= 隐藏层；三计划（仅训新头 / 解冻末块 / 全解冻）
## 由 FreezeTrainer.run 真实 forward/backward/update 产生对照曲线。
## 量级结论与 ch06 一致：小数据 + 全解冻 → 过拟合（验证损失回升）。

const PLAN_TOKENS: Dictionary = {
	"head-only": UiStyleBuilder.COL_AMBER,
	"last-block": UiStyleBuilder.COL_TEAL,
	"full": UiStyleBuilder.COL_CORAL,
}

const DATASET_KEYS: Array = ["moons", "spiral", "circle", "xor", "gauss"]

var _dataset_option: OptionButton = null
var _steps_slider: HSlider = null
var _noise_slider: HSlider = null
var _seed_spin: SpinBox = null
var _layers_box: VBoxContainer = null
var _plans_box: VBoxContainer = null
var _canvas: LabKernelCanvas = null
var _result_label: Label = null
var _status_label: Label = null
var _run_button: Button = null


func _ready() -> void:
	_build()
	_refresh_statics()
	_run_comparison.call_deferred() # 首屏自动跑一次三计划对照


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 8)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("冻结微调 · 三计划对照", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：FreezePlanLib（FreezePlan.gd · freezePlan.ts 移植 · LLMs-from-scratch ch06 语义）", 11, UiStyleBuilder.COL_MUTED)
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

	_result_label = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_SUBTEXT)
	_result_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	left.add_child(_result_label)

	var right := ScrollContainer.new()
	right.custom_minimum_size = Vector2(330, 0)
	right.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	body.add_child(right)
	var right_box := VBoxContainer.new()
	right_box.add_theme_constant_override("separation", 6)
	right_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right.add_child(right_box)

	var dataset_option := OptionButton.new()
	for i in DATASET_KEYS.size():
		var key := str(DATASET_KEYS[i])
		dataset_option.add_item(str(DataGenerators.DATASET_LABELS.get(key, key)))
	_dataset_option = dataset_option
	right_box.add_child(_make_row("数据集", _dataset_option))

	_steps_slider = HSlider.new()
	_steps_slider.min_value = 60
	_steps_slider.max_value = 240
	_steps_slider.step = 20
	_steps_slider.value = 120
	_steps_slider.custom_minimum_size = Vector2(180, 18)
	right_box.add_child(_make_row("优化步数", _steps_slider))

	_noise_slider = HSlider.new()
	_noise_slider.min_value = 0.0
	_noise_slider.max_value = 0.35
	_noise_slider.step = 0.01
	_noise_slider.value = 0.12
	_noise_slider.custom_minimum_size = Vector2(180, 18)
	right_box.add_child(_make_row("数据噪声", _noise_slider))

	_seed_spin = SpinBox.new()
	_seed_spin.min_value = 0
	_seed_spin.max_value = 9999
	_seed_spin.value = 7
	right_box.add_child(_make_row("随机种子", _seed_spin))

	_run_button = _make_button("运行三计划对照", _run_comparison)
	right_box.add_child(_run_button)

	_status_label = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_TEAL)
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right_box.add_child(_status_label)

	right_box.add_child(UiStyleBuilder.make_body_label("玩具骨干 %s（块 = 隐藏层）" % str(FreezePlanLib.SHAPE), 12, UiStyleBuilder.COL_MUTED))
	_layers_box = VBoxContainer.new()
	_layers_box.add_theme_constant_override("separation", 3)
	right_box.add_child(_layers_box)

	right_box.add_child(UiStyleBuilder.make_body_label("三个冻结计划（ch06 映射）", 12, UiStyleBuilder.COL_MUTED))
	_plans_box = VBoxContainer.new()
	_plans_box.add_theme_constant_override("separation", 6)
	right_box.add_child(_plans_box)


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


func _refresh_statics() -> void:
	for child_v in _layers_box.get_children():
		(child_v as Node).free()
	for layer_v in FreezePlanLib.backbone_layers():
		var layer: Dictionary = layer_v
		var row := UiStyleBuilder.make_body_label(
			"层 %d · %s —— %s · 参数 %d" % [
				int(layer["index"]), str(layer["label"]), str(layer["analog"]), int(layer["paramCount"])],
			12, UiStyleBuilder.COL_SUBTEXT)
		row.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_layers_box.add_child(row)

	for child_v in _plans_box.get_children():
		(child_v as Node).free()
	for plan_v in FreezePlanLib.FREEZE_PLANS:
		var plan: Dictionary = plan_v
		var color: Color = PLAN_TOKENS.get(str(plan["id"]), UiStyleBuilder.COL_AMBER)
		var layers_text: Array = []
		for l_v in plan["trainableLayers"]:
			layers_text.append(str(l_v))
		var head := UiStyleBuilder.make_body_label(
			"■ %s（可训练层：%s）" % [str(plan["label"]), "、".join(PackedStringArray(layers_text))],
			13, color)
		_plans_box.add_child(head)
		var story := UiStyleBuilder.make_body_label("%s\n%s" % [str(plan["ch06Ref"]), str(plan["story"])], 11, UiStyleBuilder.COL_MUTED)
		story.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_plans_box.add_child(story)


func _run_comparison() -> void:
	var kind := str(DATASET_KEYS[clampi(_dataset_option.selected, 0, DATASET_KEYS.size() - 1)])
	var steps := int(_steps_slider.value)
	var noise := float(_noise_slider.value)
	var seed := int(_seed_spin.value)
	_status_label.text = "训练中：三计划 × %d 步（真实 forward/backward/update）…" % steps

	var trainer := FreezePlanLib.FreezeTrainer.new(kind, 480, noise, seed)
	var curves: Array = []
	var lines: Array = []
	var full_result: Dictionary = {}
	for plan_v in FreezePlanLib.FREEZE_PLANS:
		var plan: Dictionary = plan_v
		var result := trainer.run(plan, steps)
		var plan_id := str(result["planId"])
		var color: Color = PLAN_TOKENS.get(plan_id, UiStyleBuilder.COL_AMBER)
		var pts: Array = []
		for row_v in result["curves"]:
			var row: Dictionary = row_v
			pts.append(Vector2(float(row["step"]), float(row["valLoss"])))
		curves.append({"name": plan_id, "pts": pts, "color": color})
		lines.append("%s：bestVal %.4f · finalVal %.4f" % [str(plan["label"]), float(result["bestValLoss"]), float(result["finalValLoss"])])
		if plan_id == "full":
			full_result = result

	_canvas.set_curves(curves, Rect2())
	_canvas.caption = "验证损失曲线（横轴 = 优化步数）· 琥珀=仅训新头 青=解冻末块 珊瑚=全解冻"

	var verdict := ""
	if not full_result.is_empty():
		var best_full := float(full_result["bestValLoss"])
		var final_full := float(full_result["finalValLoss"])
		if best_full > 0.0 and final_full > best_full * 1.15:
			verdict = "\n⚠ 过拟合预警：全解冻的验证损失从最低点回升——小数据下把预训练知识「抖丢」了（ch06 结论）。"
		else:
			verdict = "\n本轮全解冻未见明显过拟合——可加大噪声或步数再观察。"
	_result_label.text = "、".join(PackedStringArray(lines)) + verdict
	_status_label.text = "完成：%s · %d 步 · 80/20 确定性切分。" % [str(DataGenerators.DATASET_LABELS.get(kind, kind)), steps]