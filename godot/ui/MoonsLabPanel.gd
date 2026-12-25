class_name MoonsLabPanel
extends VBoxContainer
## 双月 / 数据集实验台 —— 对应 Three.js 源 src/features/lab/MoonsLab.tsx。
## 接通内核：DataGenerators.gd（datasets.ts + moons.ts + features.ts 移植）。
##
## 五大数据生成器全部确定性 by seed；特征工程表（INPUT_FEATURES）演示
## 「同一份数据换一种描述」——手工特征 vs 自动学特征的课程对照。

const DATASET_ORDER: Array = ["moons", "spiral", "circle", "xor", "gauss"]
const LINEAR_NOTE: Dictionary = {
	"moons": "两条交错双月：线性分类器 visibly fail，决策边界即课程。",
	"spiral": "两条交错螺旋——「线性模型永远做不到」的数据集。",
	"circle": "内圆盘 vs 外圆环——任何线性特征集都无解（平方特征可解）。",
	"xor": "XOR 象限——历史上逼出隐藏层的数据集。",
	"gauss": "两个高斯团——「线性模型够用」的基线。",
}

var _dataset_option: OptionButton = null
var _noise_slider: HSlider = null
var _count_spin: SpinBox = null
var _seed_spin: SpinBox = null
var _canvas: LabKernelCanvas = null
var _feature_checks: Dictionary = {}
var _info_label: Label = null
var _preview_label: Label = null


func _ready() -> void:
	_build()
	_regenerate.call_deferred()


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 8)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("数据集实验台 · 双月与特征工程", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：DataGenerators.gd（datasets.ts / moons.ts / features.ts 移植 · 确定性 by seed）", 11, UiStyleBuilder.COL_MUTED)
	title_row.add_child(provenance)

	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 10)
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(body)

	_canvas = LabKernelCanvas.new()
	_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_canvas.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(_canvas)

	var right := VBoxContainer.new()
	right.add_theme_constant_override("separation", 6)
	right.custom_minimum_size = Vector2(320, 0)
	body.add_child(right)

	var dataset_option := OptionButton.new()
	for i in DATASET_ORDER.size():
		var key := str(DATASET_ORDER[i])
		dataset_option.add_item(str(DataGenerators.DATASET_LABELS.get(key, key)))
	_dataset_option = dataset_option
	_dataset_option.item_selected.connect(func(_idx: int) -> void: _regenerate())
	right.add_child(_make_row("数据集", _dataset_option))

	_noise_slider = HSlider.new()
	_noise_slider.min_value = 0.0
	_noise_slider.max_value = 0.4
	_noise_slider.step = 0.01
	_noise_slider.value = 0.12
	_noise_slider.custom_minimum_size = Vector2(180, 18)
	_noise_slider.value_changed.connect(func(_v: float) -> void: _regenerate())
	right.add_child(_make_row("噪声", _noise_slider))

	_count_spin = SpinBox.new()
	_count_spin.min_value = 200
	_count_spin.max_value = 1200
	_count_spin.step = 100
	_count_spin.value = 600
	_count_spin.value_changed.connect(func(_v: float) -> void: _regenerate())
	right.add_child(_make_row("样本数", _count_spin))

	_seed_spin = SpinBox.new()
	_seed_spin.min_value = 0
	_seed_spin.max_value = 9999
	_seed_spin.value = 7
	_seed_spin.value_changed.connect(func(_v: float) -> void: _regenerate())
	right.add_child(_make_row("随机种子", _seed_spin))

	right.add_child(_make_button("重新生成", _regenerate))

	_info_label = UiStyleBuilder.make_body_label("—", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_info_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(_info_label)

	right.add_child(UiStyleBuilder.make_body_label("输入特征（features.ts 工程表）", 12, UiStyleBuilder.COL_MUTED))
	var feature_grid := HFlowContainer.new()
	feature_grid.add_theme_constant_override("separation", 4)
	for feat_v in DataGenerators.INPUT_FEATURES:
		var feat: Dictionary = feat_v
		var check := CheckButton.new()
		check.text = "%s（%s）" % [str(feat["label"]), str(feat["hint"])]
		check.button_pressed = str(feat["key"]) in ["x1", "x2"]
		check.add_theme_font_size_override("font_size", 12)
		check.toggled.connect(func(_on: bool) -> void: _regenerate())
		_feature_checks[str(feat["key"])] = check
		feature_grid.add_child(check)
	right.add_child(feature_grid)

	_preview_label = UiStyleBuilder.make_body_label("变换预览：—", 12, UiStyleBuilder.COL_TEAL)
	_preview_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(_preview_label)

	var legend := UiStyleBuilder.make_body_label("图例：琥珀点=类1 · 青点=类0", 11, UiStyleBuilder.COL_MUTED)
	right.add_child(legend)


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


func _selected_kind() -> String:
	return str(DATASET_ORDER[clampi(_dataset_option.selected, 0, DATASET_ORDER.size() - 1)])


func _selected_features() -> Array:
	var features: Array = []
	for key_v in _feature_checks.keys():
		var check: CheckButton = _feature_checks[key_v]
		if check.button_pressed:
			features.append(str(key_v))
	return features


func _regenerate() -> void:
	var kind := _selected_kind()
	var dataset := DataGenerators.build_dataset(kind, int(_count_spin.value), float(_noise_slider.value), int(_seed_spin.value))
	var plane: Dictionary = DataGenerators.MOONS_PLANE if kind == "moons" else DataGenerators.plane_for(kind)
	_canvas.set_scatter(dataset["xs"], dataset["labels"], plane)
	_canvas.caption = "%s · %d 样本 · 噪声 %.2f · seed %d" % [
		str(DataGenerators.DATASET_LABELS.get(kind, kind)), int(dataset["labels"].size()),
		float(_noise_slider.value), int(_seed_spin.value)]

	var features := _selected_features()
	var info := str(LINEAR_NOTE.get(kind, ""))
	if kind == "gauss":
		info += "\n判定：线性可分——单层逻辑回归即可。"
	else:
		info += "\n判定：需要非线性特征或隐藏层（平方特征可解圆环，乘积特征可解 XOR）。"
	_info_label.text = info

	if features.is_empty():
		_preview_label.text = "变换预览：至少保留一个输入特征（内核 push_error 口径）。"
		return
	var xs: Array = dataset["xs"]
	if xs.is_empty():
		_preview_label.text = "变换预览：（无样本）"
		return
	var transformed := DataGenerators.transform_points([xs[0]], features)
	var values: Array = []
	for v in transformed[0]:
		values.append("%.3f" % float(v))
	_preview_label.text = "变换预览：第 1 个点 [%.3f, %.3f] → %d 维输入向量 [%s]（同一份数据「换一种描述」，不重建样本）" % [
		float(xs[0][0]), float(xs[0][1]), features.size(), "，".join(PackedStringArray(values))]