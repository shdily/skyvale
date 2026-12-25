class_name LabOverlay
extends Control
## Lab area entry UI (琥珀透明悬浮风格) — hosts the 3D lab SubViewport and the
## per-scene experiment controls. Port of the Three.js side's scene host UI:
##   - src/scene3d scene switching (Scene3DManager.ts lifecycle)
##   - LossTerrainScene.ts experiment layer controls (terrain / optimizer / lr /
##     gradient field / ghost balls / progress scrubber / early-stop readout)
##   - per-scene focus info panels (CnnScene / NeuralNetScene / PipelineScene)
##
## Visual system reuses UiStyleBuilder amber glass; the 3D content itself is
## rendered by LabSceneManager inside a SubViewport. WorldState integration:
## Main.gd wires WorldState.lab_requested / lab_exited (see autoload bus).

signal closed()

const VIEWPORT_SIZE := Vector2i(960, 540)
## 前 4 项 = scene3d 3D 场景（lab-porter，已正确接入 LabSceneManager）；
## 后 9 项 = 训练内核实验 tab（lab-pages 补齐，承载 game/core/ml/ 的 13 个内核）。
const TAB_ORDER: Array = ["pipeline", "neural_net", "cnn", "loss_terrain",
	"transparency", "bpe", "mnist", "freeze", "run_compare", "script", "moons", "forgetting", "modern"]
const TAB_LABELS: Dictionary = {
	"pipeline": "流水线",
	"neural_net": "神经网络",
	"cnn": "CNN 卷积",
	"loss_terrain": "损失地形",
	"transparency": "训练透明化",
	"bpe": "BPE 分词",
	"mnist": "MNIST 手写",
	"freeze": "冻结微调",
	"run_compare": "运行对比",
	"script": "脚本导出",
	"moons": "数据集实验",
	"forgetting": "遗忘试炼",
	"modern": "现代实践",
}
## 训练内核 tab（非 scene3d）——点击后隐藏 3D SubViewport，显示对应内核面板。
const KERNEL_TAB_ORDER: Array = ["transparency", "bpe", "mnist", "freeze", "run_compare", "script", "moons", "forgetting", "modern"]
const KERNEL_PANEL_CLASSES: Dictionary = {
	"transparency": preload("res://ui/TransparencyLabPanel.gd"),
	"bpe": preload("res://ui/BpeLabPanel.gd"),
	"mnist": preload("res://ui/MnistLabPanel.gd"),
	"freeze": preload("res://ui/FreezeLabPanel.gd"),
	"run_compare": preload("res://ui/RunComparePanel.gd"),
	"script": preload("res://ui/ScriptLabPanel.gd"),
	"moons": preload("res://ui/MoonsLabPanel.gd"),
	"forgetting": preload("res://ui/ForgettingLabPanel.gd"),
	"modern": preload("res://ui/ModernPracticeLabPanel.gd"),
}
const KERNEL_HINTS: Dictionary = {
	"transparency": "透明反传：① 显形梯度（权重不动）→ ② 应用梯度（updateWeights 落盘）；决策边界为真实前向概率。",
	"bpe": "BPE 贪心合并逐步演示：统计词对频次 → 合并最高频对；可编码新文本验证规则。",
	"mnist": "784→hidden→10 手动训练循环：优化器 / 损失 / 样本墙 / 混淆矩阵 / 增强对照。",
	"freeze": "冻结微调三计划对照（ch06 语义）：仅训新头 / 解冻末块 / 全解冻，真实 forward/backward。",
	"run_compare": "多 run 注册表（SwanLab 语义）：真实训练记录指标 → 快照保存 → 同图对比末值。",
	"script": "把本页调好的实验导出为可运行 PyTorch 脚本——「你在实验区调的，就是脚本做的」。",
	"moons": "五大数据集 + 特征工程表：同一份数据「换一种描述」，手工特征 vs 自动学特征。",
	"forgetting": "灾难性遗忘三阶段试炼：预训练 A → 目击遗忘 → 干预（冻结/回放/锚定/对照）。",
	"modern": "现代训练实践：偏好对齐（Bradley–Terry）/ BM25 档案检索 / 分布式梯度同步。",
}
const DEFAULT_HINT := "点击场景中的单元格 / 神经元 / 站点查看讲解；拖拽旋转视角，滚轮缩放。"

var _manager: LabSceneManager = null
var _svp_container: SubViewportContainer = null
var _svp: SubViewport = null
var _tab_buttons: Dictionary = {}
var _scene_description: Label = null
var _loss_panel: VBoxContainer = null
var _focus_label: Label = null
var _theme_button: Button = null

# Kernel-tab state（lab-pages：训练内核实验台）
var _kernel_area: Control = null
var _kernel_panels: Dictionary = {}
var _active_kernel_tab := ""
var _current_tab := "pipeline"
var _side_box: VBoxContainer = null

# Loss-terrain experiment state
var _samples: Array = []
var _bookmarks: Array = []
var _playing := false
var _progress := 0.0
var _mode := "guided"
var _optimizer := "sgd"
var _terrain_kind := "bowl"
var _learning_rate := 0.35
var _momentum := 0.0
var _progress_slider: HSlider = null
var _step_label: Label = null
var _stop_label: Label = null
var _lr_slider: HSlider = null
var _momentum_slider: HSlider = null
var _terrain_option: OptionButton = null
var _optimizer_option: OptionButton = null
var _play_button: Button = null
var _gradient_check: CheckButton = null
var _ghost_check: CheckButton = null


func _ready() -> void:
	name = "LabOverlay"
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	visible = false
	_build_ui()


func _build_ui() -> void:
	var backdrop := ColorRect.new()
	backdrop.color = UiStyleBuilder.COL_AMBER_BACKDROP
	backdrop.set_anchors_preset(Control.PRESET_FULL_RECT)
	backdrop.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(backdrop)

	var center := CenterContainer.new()
	center.set_anchors_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(center)

	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_modal_style(20, 16, 12))
	panel.custom_minimum_size = Vector2(1216, 664)
	center.add_child(panel)

	var root_vbox := VBoxContainer.new()
	root_vbox.add_theme_constant_override("separation", 10)
	panel.add_child(root_vbox)

	root_vbox.add_child(_build_header())
	root_vbox.add_child(_build_kernel_tab_row())

	var content := HBoxContainer.new()
	content.add_theme_constant_override("separation", 12)
	content.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root_vbox.add_child(content)

	_build_viewport(content)
	_build_side_panel(content)
	_build_kernel_area(content)

	root_vbox.add_child(_build_focus_bar())


func _build_header() -> HBoxContainer:
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 8)

	var title := UiStyleBuilder.make_title_label("模型训练实验室 · 3D 实验区", 20, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	header.add_child(UiStyleBuilder.menu_icon("letter",40.0))
	header.add_child(title)

	for scene_id in TAB_ORDER:
		if is_kernel_tab(str(scene_id)):
			continue # 内核 tab 由 _build_kernel_tab_row 渲染；header 保持 4 个 scene3d 入口
		var btn := Button.new()
		btn.text = str(TAB_LABELS[scene_id])
		btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
		btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_HOVER))
		btn.add_theme_stylebox_override("pressed", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_PRESSED))
		btn.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
		btn.add_theme_font_size_override("font_size", 14)
		btn.custom_minimum_size = Vector2(92, 34)
		UiStyleBuilder.attach_button_feedback(btn)
		btn.pressed.connect(_on_tab_pressed.bind(scene_id))
		_tab_buttons[scene_id] = btn
		header.add_child(btn)

	_theme_button = Button.new()
	_theme_button.text = "深色"
	_theme_button.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
	_theme_button.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_HOVER))
	_theme_button.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
	_theme_button.custom_minimum_size = Vector2(64, 34)
	_theme_button.pressed.connect(_on_theme_toggled)
	header.add_child(_theme_button)

	var close_btn := Button.new()
	close_btn.text = "关闭"
	close_btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
	close_btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_HOVER))
	close_btn.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
	close_btn.custom_minimum_size = Vector2(64, 34)
	close_btn.pressed.connect(close_lab)
	header.add_child(close_btn)
	return header


func _build_viewport(parent: Container) -> void:
	_svp_container = SubViewportContainer.new()
	_svp_container.custom_minimum_size = Vector2(VIEWPORT_SIZE)
	_svp_container.stretch = true
	_svp_container.mouse_filter = Control.MOUSE_FILTER_STOP
	_svp_container.gui_input.connect(_on_viewport_gui_input)
	parent.add_child(_svp_container)


func _ensure_lab_viewport() -> void:
	if is_instance_valid(_svp):
		return
	_svp = SubViewport.new()
	_svp.size = VIEWPORT_SIZE
	_svp.own_world_3d = true
	_svp.transparent_bg = false
	_svp_container.add_child(_svp)

	_manager = LabSceneManager.new()
	_svp.add_child(_manager)
	_manager.attach_viewport(_svp)
	_manager.focus_changed.connect(_on_focus_changed)
	_manager.scene_switched.connect(_on_scene_switched)


func _build_side_panel(parent: Container) -> void:
	var side := VBoxContainer.new()
	side.add_theme_constant_override("separation", 8)
	side.custom_minimum_size = Vector2(232, 0)
	parent.add_child(side)
	_side_box = side

	# Scene description (non-terrain scenes).
	_scene_description = UiStyleBuilder.make_body_label(DEFAULT_HINT, 13, UiStyleBuilder.COL_SUBTEXT)
	_scene_description.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_scene_description.custom_minimum_size = Vector2(232, 120)
	_scene_description.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style())
	side.add_child(_scene_description)

	# Loss-terrain experiment panel (hidden unless that scene is active).
	_loss_panel = VBoxContainer.new()
	_loss_panel.add_theme_constant_override("separation", 6)
	_loss_panel.visible = false
	side.add_child(_loss_panel)

	_loss_panel.add_child(_make_panel_label("实验控制台"))

	_terrain_option = OptionButton.new()
	for kind in LabMath.TERRAIN_ORDER:
		var profile := LabMath.terrain_profile(str(kind))
		_terrain_option.add_item("%s · %s" % [str(profile["name"]), str(profile["caption"])])
	_terrain_option.item_selected.connect(func(idx: int) -> void:
		_terrain_kind = str(LabMath.TERRAIN_ORDER[idx])
		_rerun_manual()
	)
	_loss_panel.add_child(_make_control_row("地形", _terrain_option))

	_optimizer_option = OptionButton.new()
	for kind in LabMath.OPTIMIZER_ORDER:
		_optimizer_option.add_item(str(LabMath.OPTIMIZER_LABELS[kind]))
	_optimizer_option.item_selected.connect(func(idx: int) -> void:
		_optimizer = str(LabMath.OPTIMIZER_ORDER[idx])
		_rerun_manual()
	)
	_loss_panel.add_child(_make_control_row("优化器", _optimizer_option))

	_lr_slider = HSlider.new()
	_lr_slider.min_value = 0.001
	_lr_slider.max_value = 1.5
	_lr_slider.step = 0.001
	_lr_slider.value = _learning_rate
	_lr_slider.custom_minimum_size = Vector2(150, 18)
	_lr_slider.value_changed.connect(func(v: float) -> void:
		_learning_rate = v
		_rerun_manual()
	)
	_loss_panel.add_child(_make_control_row("学习率 η", _lr_slider))

	_momentum_slider = HSlider.new()
	_momentum_slider.min_value = 0.0
	_momentum_slider.max_value = 0.95
	_momentum_slider.step = 0.01
	_momentum_slider.value = _momentum
	_momentum_slider.custom_minimum_size = Vector2(150, 18)
	_momentum_slider.value_changed.connect(func(v: float) -> void:
		_momentum = v
		_rerun_manual()
	)
	_loss_panel.add_child(_make_control_row("动量 μ", _momentum_slider))

	_gradient_check = CheckButton.new()
	_gradient_check.text = "梯度风场"
	_gradient_check.toggled.connect(func(on: bool) -> void:
		if _manager != null and _manager.get_active_scene() != null:
			_manager.get_active_scene().call("set_gradient_field", on)
	)
	_loss_panel.add_child(_gradient_check)

	_ghost_check = CheckButton.new()
	_ghost_check.text = "多学习率幽灵球"
	_ghost_check.toggled.connect(func(on: bool) -> void:
		if _manager != null and _manager.get_active_scene() != null:
			_manager.get_active_scene().call("set_ghost_lrs", ghost_default_lrs() if on else [])
	)
	_loss_panel.add_child(_ghost_check)

	var run_row := HBoxContainer.new()
	run_row.add_theme_constant_override("separation", 6)
	_play_button = Button.new()
	_play_button.text = "▶ 回放"
	_play_button.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
	_play_button.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_HOVER))
	_play_button.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
	_play_button.pressed.connect(_toggle_play)
	run_row.add_child(_play_button)
	var guided_btn := Button.new()
	guided_btn.text = "引导剧本"
	guided_btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
	guided_btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_HOVER))
	guided_btn.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
	guided_btn.pressed.connect(_start_guided_run)
	run_row.add_child(guided_btn)
	_loss_panel.add_child(run_row)

	_progress_slider = HSlider.new()
	_progress_slider.min_value = 0.0
	_progress_slider.max_value = float(LabMath.SIM_TOTAL_STEPS)
	_progress_slider.step = 1.0
	_progress_slider.custom_minimum_size = Vector2(200, 18)
	_progress_slider.value_changed.connect(func(v: float) -> void:
		_progress = v
		_playing = false
		_apply_progress()
	)
	_loss_panel.add_child(_progress_slider)

	_step_label = UiStyleBuilder.make_body_label("步 0 / %d" % LabMath.SIM_TOTAL_STEPS, 12, UiStyleBuilder.COL_MUTED)
	_loss_panel.add_child(_step_label)
	_stop_label = UiStyleBuilder.make_body_label("早停检查点：—", 12, UiStyleBuilder.COL_TEAL)
	_stop_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_loss_panel.add_child(_stop_label)


func _build_focus_bar() -> HBoxContainer:
	var bar := HBoxContainer.new()
	var inlay := PanelContainer.new()
	inlay.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(12, 14, 8))
	inlay.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bar.add_child(inlay)
	_focus_label = UiStyleBuilder.make_body_label(DEFAULT_HINT, 13, UiStyleBuilder.COL_SUBTEXT)
	_focus_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	inlay.add_child(_focus_label)
	return bar


func _make_panel_label(text: String) -> Label:
	var label := UiStyleBuilder.make_title_label(text, 14, UiStyleBuilder.COL_AMBER_BRIGHT)
	return label


func _make_control_row(label_text: String, control: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	var label := UiStyleBuilder.make_body_label(label_text, 12, UiStyleBuilder.COL_MUTED)
	label.custom_minimum_size = Vector2(66, 0)
	label.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	row.add_child(label)
	control.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(control)
	return row


# ==============================================================================
# Open / close / scene switching
# ==============================================================================

func open_lab(scene_id: String = "pipeline") -> void:
	visible = true
	if is_kernel_tab(scene_id):
		_show_kernel_tab(scene_id)
		return
	_ensure_lab_viewport()
	var target := scene_id if TAB_ORDER.has(scene_id) else "pipeline"
	if _manager != null:
		_manager.switch_scene(target, {"manager": _manager, "theme": "dark"})
	_on_scene_switched(target)


func close_lab() -> void:
	visible = false
	_playing = false
	# The off-screen lab owns a separate World3D and its render targets.
	if is_instance_valid(_svp):
		_manager.dispose()
		_manager = null
		_svp.queue_free()
		_svp = null
	closed.emit()


func get_scene_id() -> String:
	return _manager.get_scene_id() if _manager != null else ""


func _on_tab_pressed(scene_id: String) -> void:
	if is_kernel_tab(scene_id):
		_playing = false
		_show_kernel_tab(scene_id)
		return
	_ensure_lab_viewport()
	_playing = false
	_manager.switch_scene(scene_id, {"manager": _manager, "theme": _current_theme()})
	_on_scene_switched(scene_id)


func _current_theme() -> String:
	return "light" if (_theme_button != null and _theme_button.text == "浅色") else "dark"


func _on_theme_toggled() -> void:
	if _theme_button == null:
		return
	var next := "light" if _theme_button.text == "深色" else "dark"
	_theme_button.text = "浅色" if next == "light" else "深色"
	if _manager != null:
		_manager.apply_theme(next)


func _on_scene_switched(scene_id: String) -> void:
	_current_tab = scene_id
	_active_kernel_tab = ""
	_set_3d_area_visible(true)
	for key in _tab_buttons.keys():
		var btn: Button = _tab_buttons[key]
		var active := str(key) == scene_id
		btn.add_theme_stylebox_override("normal",
			UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_ACTIVE if active else UiStyleBuilder.COL_AMBER_KEY))
	var is_terrain := scene_id == "loss_terrain"
	_loss_panel.visible = is_terrain
	_scene_description.visible = not is_terrain
	if is_terrain:
		_start_guided_run()
	else:
		var entry := LabMath.scene_entry(scene_id)
		_scene_description.text = "%s\n%s" % [str(entry.get("subtitle", "")), DEFAULT_HINT]
		_set_focus_text({})
		if scene_id == "cnn":
			_set_focus_text({"label": "CNN 卷积实验室", "detail": "t=9s 起 3×3 Sobel 核沿 8×8 输入扫描；点击输入格查看它的 3×3 感受野与特征落点。"})
		elif scene_id == "neural_net":
			_set_focus_text({"label": "神经网络实验室", "detail": "前向琥珀信号 → 损失 → 反向红信号 → 权重更新；点击神经元仅保留其相连权重。"})
		elif scene_id == "pipeline":
			_set_focus_text({"label": "训练流水线", "detail": "数据 → 前向 → 损失 → 反传 → 更新五站流水；点击站点查看该步讲解。"})


func _on_focus_changed(info: Dictionary) -> void:
	_set_focus_text(info)


func _set_focus_text(info: Dictionary) -> void:
	if _focus_label == null:
		return
	if info.is_empty():
		_focus_label.text = DEFAULT_HINT
		_focus_label.add_theme_color_override("font_color", UiStyleBuilder.COL_SUBTEXT)
		return
	var label := str(info.get("label", ""))
	var detail := str(info.get("detail", info.get("connections", "")))
	if info.has("connections"):
		detail = "相连权重 %d 条" % int(info["connections"])
	_focus_label.text = "%s — %s" % [label, detail] if detail != "" else label
	_focus_label.add_theme_color_override("font_color", UiStyleBuilder.COL_AMBER_BRIGHT)


# ==============================================================================
# Loss-terrain run control (guided storyboard / manual optimizer experiments)
# ==============================================================================

func _active_scene() -> Node3D:
	return _manager.get_active_scene() if _manager != null else null


func _start_guided_run() -> void:
	_mode = "guided"
	var run := LabMath.sim_simulate_guided()
	_samples = run["samples"] as Array
	_bookmarks = run["bookmarks"] as Array
	_progress = 0.0
	_playing = false
	var scene := _active_scene()
	if scene != null:
		scene.call("set_run", _samples)
		if scene.has_signal("car_dropped") and not scene.is_connected("car_dropped", Callable(self, "_on_car_dropped")):
			scene.car_dropped.connect(_on_car_dropped)
	_update_run_labels()


func _rerun_manual() -> void:
	if _manager == null or _manager.get_scene_id() != "loss_terrain":
		return
	_mode = "manual"
	var start := (LabMath.terrain_profile(_terrain_kind)["start"] as Vector2)
	var samples: Array
	if _optimizer == "sgd" or _optimizer == "momentum":
		var run := LabMath.sim_simulate_manual(_terrain_kind, _learning_rate, _momentum if _optimizer == "momentum" else 0.0, start)
		samples = run["samples"] as Array
		_bookmarks = run["bookmarks"] as Array
	else:
		var trace := LabMath.optimizer_trace(_optimizer, _terrain_kind, _learning_rate, LabMath.SIM_TOTAL_STEPS, start, _momentum)
		samples = LabMath.optimizer_run_samples(trace, _learning_rate)
		_bookmarks = []
	_samples = samples
	_progress = 0.0
	_playing = false
	var scene := _active_scene()
	if scene != null:
		scene.call("set_run", _samples)
	_update_run_labels()


func _on_car_dropped(point: Vector2) -> void:
	## Drag-and-drop restart: manual run from the dropped parameter point.
	_mode = "manual"
	var samples: Array
	if _optimizer == "sgd" or _optimizer == "momentum":
		var run := LabMath.sim_simulate_manual(_terrain_kind, _learning_rate, _momentum if _optimizer == "momentum" else 0.0, point)
		samples = run["samples"] as Array
		_bookmarks = run["bookmarks"] as Array
	else:
		var trace := LabMath.optimizer_trace(_optimizer, _terrain_kind, _learning_rate, LabMath.SIM_TOTAL_STEPS, point, _momentum)
		samples = LabMath.optimizer_run_samples(trace, _learning_rate)
		_bookmarks = []
	_samples = samples
	_progress = 0.0
	_playing = true
	var scene := _active_scene()
	if scene != null:
		scene.call("set_run", _samples)
	_update_run_labels()


func _toggle_play() -> void:
	if _samples.is_empty():
		return
	if _progress >= float(LabMath.SIM_TOTAL_STEPS):
		_progress = 0.0
	_playing = not _playing
	if _play_button != null:
		_play_button.text = "⏸ 暂停" if _playing else "▶ 回放"


func _apply_progress() -> void:
	var scene := _active_scene()
	if scene != null:
		scene.call("set_progress", _progress)
	_update_run_labels()


func _update_run_labels() -> void:
	if _progress_slider != null and absf(_progress_slider.value - _progress) > 0.5:
		_progress_slider.value = _progress
	if _step_label != null:
		var step := int(round(_progress))
		var sample := LabMath.sim_sample_at(_samples, step)
		var loss := float(sample["loss"])
		var loss_text := "NaN" if not is_finite(loss) else "%.2f" % loss
		_step_label.text = "步 %d / %d · lr %.3f · loss %s · %s" % [
			step, LabMath.SIM_TOTAL_STEPS, float(sample["lr"]), loss_text, str(sample["status"])
		]
	if _stop_label != null:
		var losses: Array = []
		for sample_v in _samples:
			var l := float((sample_v as Dictionary)["loss"])
			if is_finite(l):
				losses.append(l)
		if losses.size() > 1:
			var best := LabMath.early_stop_checkpoint(losses)
			var note := ""
			for bm_v in _bookmarks:
				var bm: Dictionary = bm_v as Dictionary
				if int(bm["step"]) <= int(round(_progress)):
					note = str(bm["note"])
			_stop_label.text = "早停检查点：第 %d 步 · loss %.3f%s" % [best, float(losses[best]), ("· " + note) if note != "" else ""]
		else:
			_stop_label.text = "早停检查点：—"


func _process(delta: float) -> void:
	if not visible or not _playing:
		return
	if _manager == null or _manager.get_scene_id() != "loss_terrain" or _samples.is_empty():
		return
	_progress += delta * float(LabMath.SIM_STEPS_PER_SECOND)
	if _progress >= float(LabMath.SIM_TOTAL_STEPS):
		_progress = float(LabMath.SIM_TOTAL_STEPS)
		_playing = false
		if _play_button != null:
			_play_button.text = "▶ 回放"
	_apply_progress()


# ==============================================================================
# Input forwarding (SubViewport children never receive OS input by themselves)
# ==============================================================================

func _on_viewport_gui_input(event: InputEvent) -> void:
	if _manager == null or not visible:
		return
	var mouse_event := event as InputEventMouse
	if mouse_event == null:
		return
	var local := mouse_event.position
	if _svp_container != null and _svp != null:
		var container_size := _svp_container.size
		if container_size.x > 0 and container_size.y > 0:
			local = Vector2(
				mouse_event.position.x * float(VIEWPORT_SIZE.x) / container_size.x,
				mouse_event.position.y * float(VIEWPORT_SIZE.y) / container_size.y
			)
	_manager.forward_input(event, local)


# ==============================================================================
# Static helpers (test surface — no rendering required)
# ==============================================================================

static func scene_catalog() -> Array:
	return LabMath.scene_catalog()


static func tab_order() -> Array:
	return TAB_ORDER


static func clamp_lr(lr: float) -> float:
	return clampf(lr, 0.001, 1.5)


static func clamp_momentum(m: float) -> float:
	return clampf(m, 0.0, 0.95)


static func clamp_progress(step: float, total_steps: int) -> float:
	return clampf(step, 0.0, float(total_steps))


static func ghost_default_lrs() -> Array:
	return [0.02, 0.15, 0.6]


static func manual_samples_for(optimizer: String, terrain: String, lr: float, momentum: float, start: Vector2) -> Array:
	var clamped_lr := clamp_lr(lr)
	var clamped_m := clamp_momentum(momentum)
	if optimizer == "sgd" or optimizer == "momentum":
		var run := LabMath.sim_simulate_manual(terrain, clamped_lr, clamped_m if optimizer == "momentum" else 0.0, start)
		return run["samples"] as Array
	var trace := LabMath.optimizer_trace(optimizer, terrain, clamped_lr, LabMath.SIM_TOTAL_STEPS, start, clamped_m)
	return LabMath.optimizer_run_samples(trace, clamped_lr)


# ==============================================================================
# Kernel lab tabs（lab-pages：承载 game/core/ml/ 训练内核的实验台）
# 前 4 个 tab 是 scene3d 场景（LabSceneManager）；这 9 个 tab 隐藏 3D SubViewport，
# 显示对应内核面板。面板懒实例化、永久挂载、只切 visible——跨 tab 切换不丢状态，
# _ready 恰好执行一次（自动演示不会重复触发）。
# ==============================================================================

func _build_kernel_tab_row() -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	var row_label := UiStyleBuilder.make_body_label("训练内核", 11, UiStyleBuilder.COL_MUTED)
	row_label.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	row.add_child(row_label)
	for tab_id in KERNEL_TAB_ORDER:
		var btn := Button.new()
		btn.text = str(TAB_LABELS[tab_id])
		btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
		btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_HOVER))
		btn.add_theme_stylebox_override("pressed", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_PRESSED))
		btn.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
		btn.add_theme_font_size_override("font_size", 13)
		btn.custom_minimum_size = Vector2(0, 30)
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		UiStyleBuilder.attach_button_feedback(btn)
		btn.pressed.connect(_on_tab_pressed.bind(str(tab_id)))
		_tab_buttons[tab_id] = btn
		row.add_child(btn)
	return row


func _build_kernel_area(parent: Container) -> void:
	_kernel_area = VBoxContainer.new()
	_kernel_area.add_theme_constant_override("separation", 0)
	_kernel_area.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_kernel_area.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_kernel_area.custom_minimum_size = Vector2(VIEWPORT_SIZE)
	_kernel_area.visible = false
	parent.add_child(_kernel_area)


func _set_3d_area_visible(is_3d: bool) -> void:
	if _svp_container != null:
		_svp_container.visible = is_3d
	if _side_box != null:
		_side_box.visible = is_3d
	if _kernel_area != null:
		_kernel_area.visible = not is_3d


func _show_kernel_tab(tab_id: String) -> void:
	var key := str(tab_id)
	_current_tab = key
	_active_kernel_tab = key
	if not _kernel_panels.has(key):
		var panel_script: Script = KERNEL_PANEL_CLASSES[key]
		var new_panel: Control = panel_script.new() # 显式类型：Script.new() 返回 Variant
		new_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		new_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
		_kernel_area.add_child(new_panel) # _ready 在此触发，且仅触发一次
		_kernel_panels[key] = new_panel
	for panel_key in _kernel_panels.keys():
		var panel_ctl: Control = _kernel_panels[panel_key]
		panel_ctl.visible = str(panel_key) == key
	_set_3d_area_visible(false)
	if _kernel_area != null:
		_kernel_area.visible = true
	for btn_key in _tab_buttons.keys():
		var tab_btn: Button = _tab_buttons[btn_key]
		var active := str(btn_key) == key
		tab_btn.add_theme_stylebox_override("normal",
			UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_ACTIVE if active else UiStyleBuilder.COL_AMBER_KEY))
	_set_focus_text({"label": str(TAB_LABELS[key]), "detail": str(KERNEL_HINTS.get(key, ""))})
	var active_panel: Control = _kernel_panels.get(key)
	if active_panel != null and active_panel.has_method("quick_demo"):
		active_panel.call("quick_demo") # MNIST 台的异步首屏演示（内部有 _auto_demo_done 守卫）


func get_kernel_panel(tab_id: String) -> Control:
	var panel: Control = _kernel_panels.get(str(tab_id))
	return panel


func get_active_tab() -> String:
	return _current_tab


static func kernel_tabs() -> Array:
	return KERNEL_TAB_ORDER


static func is_kernel_tab(tab_id: String) -> bool:
	return KERNEL_TAB_ORDER.has(tab_id)


static func kernel_panel_class(tab_id: String) -> Script:
	var value: Variant = KERNEL_PANEL_CLASSES.get(tab_id)
	return value if value is Script else null