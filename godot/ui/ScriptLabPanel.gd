class_name ScriptLabPanel
extends VBoxContainer
## 训练脚本导出台 —— 对应 Three.js 源 src/features/lab/ScriptDialog.tsx。
## 接通内核：ScriptExporter.gd（exportScript.ts 移植，输出与 TS 模板逐字符一致）。
##
## 诚实性口径（内核头注）：「你在实验区调的，就是脚本做的」——
## 导出参数即本页控件值，数字→字符串采用 JS String() 语义。

const DATASET_OPTIONS: Array = ["mnist", "moons"]
const DATASET_LABELS_MAP: Dictionary = {"mnist": "MNIST 手写数字", "moons": "双月 2D 玩具数据"}

var _dataset_option: OptionButton = null
var _hidden_spin: SpinBox = null
var _lr_slider: HSlider = null
var _batch_spin: SpinBox = null
var _epochs_spin: SpinBox = null
var _script_view: TextEdit = null
var _status_label: Label = null


func _ready() -> void:
	_build()
	_generate.call_deferred()


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 8)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("脚本导出 · 实验即脚本", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：ScriptExporter.gd（exportScript.ts 移植 · 输出与 TS 模板逐字符一致）", 11, UiStyleBuilder.COL_MUTED)
	title_row.add_child(provenance)

	var controls := HBoxContainer.new()
	controls.add_theme_constant_override("separation", 10)
	add_child(controls)

	_dataset_option = OptionButton.new()
	for key_v in DATASET_OPTIONS:
		_dataset_option.add_item(str(DATASET_LABELS_MAP.get(str(key_v), str(key_v))))
	controls.add_child(_make_row("数据集", _dataset_option))

	_hidden_spin = SpinBox.new()
	_hidden_spin.min_value = 16
	_hidden_spin.max_value = 512
	_hidden_spin.step = 16
	_hidden_spin.value = 128
	controls.add_child(_make_row("隐藏层宽度", _hidden_spin))

	_lr_slider = HSlider.new()
	_lr_slider.min_value = 0.0001
	_lr_slider.max_value = 0.05
	_lr_slider.step = 0.0001
	_lr_slider.value = 0.001
	_lr_slider.custom_minimum_size = Vector2(150, 18)
	controls.add_child(_make_row("学习率 η", _lr_slider))

	_batch_spin = SpinBox.new()
	_batch_spin.min_value = 4
	_batch_spin.max_value = 128
	_batch_spin.value = 16
	controls.add_child(_make_row("批大小", _batch_spin))

	_epochs_spin = SpinBox.new()
	_epochs_spin.min_value = 1
	_epochs_spin.max_value = 10
	_epochs_spin.value = 3
	controls.add_child(_make_row("轮数", _epochs_spin))

	var action_row := HBoxContainer.new()
	action_row.add_theme_constant_override("separation", 10)
	add_child(action_row)
	action_row.add_child(_make_button("生成 PyTorch 脚本", _generate))
	action_row.add_child(_make_button("复制到剪贴板", _copy_to_clipboard))

	var view_panel := PanelContainer.new()
	view_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style())
	view_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(view_panel)
	_script_view = TextEdit.new()
	_script_view.editable = false
	_script_view.scroll_fit_content_height = false
	_script_view.add_theme_font_size_override("font_size", 12)
	_script_view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	view_panel.add_child(_script_view)

	_status_label = UiStyleBuilder.make_body_label(
		"moons 分支自动夹取 lr ≥ 0.01、epochs ≥ 50（与源模板 Math.max 一致）。", 11, UiStyleBuilder.COL_MUTED)
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	add_child(_status_label)


func _make_row(label_text: String, control: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	var lbl := UiStyleBuilder.make_body_label(label_text, 12, UiStyleBuilder.COL_MUTED)
	lbl.custom_minimum_size = Vector2(84, 0)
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
	btn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	UiStyleBuilder.attach_button_feedback(btn)
	btn.pressed.connect(callback)
	return btn


func _config() -> Dictionary:
	return {
		"dataset": str(DATASET_OPTIONS[clampi(_dataset_option.selected, 0, DATASET_OPTIONS.size() - 1)]),
		"hidden": int(_hidden_spin.value),
		"lr": float(_lr_slider.value),
		"batch": int(_batch_spin.value),
		"epochs": int(_epochs_spin.value),
	}


func _generate() -> void:
	var script_text := ScriptExporter.build_pytorch_script(_config())
	_script_view.text = script_text
	var lines := script_text.split("\n").size()
	_status_label.text = "已生成：%d 行 · pip install torch torchvision scikit-learn 后可直接运行。" % lines


func _copy_to_clipboard() -> void:
	if _script_view.text.is_empty():
		_generate()
	DisplayServer.clipboard_set(_script_view.text)
	_status_label.text = "已复制到剪贴板。"