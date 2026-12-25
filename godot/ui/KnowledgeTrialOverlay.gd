class_name KnowledgeTrialOverlay
extends Control
## Full 21-Chapter & 12-Basemap Interactive Mobile-Touch AI Lab + Knowledge Competition UI (琥珀透明悬浮风格).
## Dynamically reads KnowledgeLabEngine.list_all_21_chapters() when available,
## with full interactive controls, live KnowledgeLabCanvas rendering, and WorldState mastery tracking.

signal closed()
signal trial_mastered(node_id: String)

const CATEGORY_TABS := [
	{"id": "all", "label": "全部 21 章"},
	{"id": "ch1", "label": "1.x 基础"},
	{"id": "ch2", "label": "2.x 视觉架构"},
	{"id": "ch3", "label": "3.x 微调前沿"},
	{"id": "basemap", "label": "12 基座特训"},
	{"id": "competition", "label": "✦ 知识大赛"},
]

const BASEMAP_DISPLAY_CN := {
	"micrograd": "自动微分引擎",
	"playground": "神经网络游乐场",
	"cnn-explainer": "卷积可视工坊",
	"transformer-explainer": "注意力透视仪",
	"diffusion-explainer": "扩散去噪时间轴",
	"bertviz": "多头注意力透视",
	"wevi": "海港词向量工坊",
	"StageGraph": "先修知识图谱",
	"nn-zero-to-hero": "梯度饱和诊断仪",
	"LLMs-from-scratch": "大模型微调工坊",
	"SwanLab": "实验消融追踪板",
	"annotated_deep_learning_paper_implementations": "经典论文算子工坊",
	"data-hygiene": "数据质检工坊",
	"yolo-nms": "目标检测工坊",
	"time-series": "时序预测工坊",
	"gbdt-lab": "树模型集成工坊",
	"optimizer-race": "优化器竞速工坊",
	"data-aug": "数据增强工坊",
	"focal-loss": "难例聚焦工坊",
	"clip-align": "多模态对齐工坊",
	"moe-ewc": "稀疏专家工坊",
}

const CONV_INPUT_5X5 := [
	[0.0, 0.0, 1.0, 1.0, 0.0],
	[0.0, 0.0, 1.0, 1.0, 0.0],
	[1.0, 1.0, 1.0, 1.0, 1.0],
	[1.0, 1.0, 1.0, 1.0, 1.0],
	[0.0, 0.0, 1.0, 1.0, 0.0],
]

const MOE_TOKEN_PRESETS := [
	{"name": "句法短语", "vec": Vector2(1.2, 0.9)},
	{"name": "数学推导", "vec": Vector2(-1.3, 1.0)},
	{"name": "代码逻辑", "vec": Vector2(-1.1, -1.2)},
	{"name": "视觉语义", "vec": Vector2(1.3, -1.1)},
]

const COMPETITION_QUESTIONS := [
	{
		"prompt": "为什么训练集和验证集必须按采集地点隔离，而不能随机抽样同地点的连拍照片？",
		"options": ["防止数据泄漏，避免模型死记地点背景冒充识别目标", "随机抽样会降低 GPU 显存占用", "按地点划分能让训练集损失变为 0"],
		"correct": 0,
		"explain": "同地连拍近似重复，跨区泄漏会导致验证指标虚高而真实泛化崩溃。",
	},
	{
		"prompt": "在二次谷底 L(θ)=θ² 中，学习率 η 过大时最先出现什么现象？",
		"options": ["权重原地不动", "晶球反复跨过谷底震荡甚至损失发散", "自动切换成 L2 正则"],
		"correct": 1,
		"explain": "步长 η 超过 1/c 就会跨谷折返，达到 2/c 以上则发散弹飞。",
	},
	{
		"prompt": "Transformer 自回归解码器启用因果掩码 (Causal Mask) 的核心作用是？",
		"options": ["加速卷积核池化", "屏蔽未来词元注意力权重，防止训练时偷看答案", "把参数量扩大 4 倍"],
		"correct": 1,
		"explain": "上三角掩码置为 −∞ 经 Softmax 归零，确保位置 i 仅关注 ≤ i 的历史词元。",
	},
	{
		"prompt": "LoRA 微调大模型时，主干矩阵 W 与低秩旁路 B·A 的正确配合方式是？",
		"options": ["冻结主干 W，仅训练低秩矩阵 A 与零初始化的 B", "删除主干 W 只保留 B", "随机初始化主干 W 并全量重训"],
		"correct": 0,
		"explain": "冻结主干 W 防止遗忘，2·d·r 旁路参数极小且初始 ΔW=0 保持基座能力。",
	},
	{
		"prompt": "MoE (混合专家) 架构为何能做到超大总参数量却保持低单次推理算力？",
		"options": ["关闭所有激活函数", "门控网络为每个词元稀疏路由仅激活 Top-K 位专家", "把所有专家权重平均合并"],
		"correct": 1,
		"explain": "Top-K 稀疏路由仅计算被选中的 K 个专家分支，解耦了容量与算力。",
	},
	{
		"prompt": "面对极端正负样本不平衡的目标检测任务，Focal Loss (γ=2) 如何改善训练？",
		"options": ["通过 (1−p_t)^γ 自动压低大量易分背景样本的梯度权重，聚焦难例", "随机丢弃所有正样本", "将学习率固定为 10.0"],
		"correct": 0,
		"explain": "调制因子 (1−p_t)^γ 使高置信度易分样本贡献趋近于零，梯度集中于难分样本。",
	},
]

var _engine_script: GDScript = null
var _chapters: Array[Dictionary] = []
var _active_category: String = "all"
var _active_chapter_id: String = "1.4"

var _modal_panel: PanelContainer
var _open_tween: Tween
var _cat_buttons: Dictionary = {}
var _chapter_list_box: VBoxContainer
var _controls_box: VBoxContainer
var _canvas: KnowledgeLabCanvas
var _title_lbl: Label
var _prompt_lbl: Label
var _progress_badge: PanelContainer
var _status_lbl: Label
var _verify_btn: Button

# Interactive state across all 21 chapters & 12 basemaps
var _loop_stage: int = 4
var _loss_slope: float = 1.4
var _grad_lr: float = 0.36
var _grad_anim_t: float = 0.0
var _data_split_mode: int = 1
var _data_a2_stone: bool = true
var _poly_degree: int = 4
var _poly_l2: float = 0.08
var _mlp_hidden: int = 4
var _cnn_kernel_names: Array[String] = ["vertical_edge", "horizontal_edge", "sharpen"]
var _cnn_kernel_idx: int = 0
var _cnn_slide_pos: int = 4
var _attn_query_idx: int = 4
var _attn_causal_mask: bool = true
var _nms_iou_th: float = 0.45
var _ts_causal: bool = true
var _tree_criterion: String = "gini"
var _opt_lr: float = 0.12
var _focal_gamma: float = 2.0
var _diff_timestep: int = 18
var _lora_rank: int = 8
var _lora_d_model: int = 512
var _clip_temp: float = 0.07
var _moe_token_idx: int = 0
var _moe_topk: int = 2
var _sat_init_scale: float = 0.8
var _micrograd_x: float = 2.0
var _micrograd_w: float = -1.2
var _wevi_steps: int = 6

# Knowledge Competition state
var _comp_questions: Array = []
var _comp_submissions: Array = []
var _comp_idx: int = 0
var _comp_score: int = 0
var _comp_streak: int = 0
var _comp_answered: int = 0
var _comp_correct: int = 0
var _comp_feedback: String = "选择正确选项赢取星屑与连胜加分！"

var _last_eval: Dictionary = {}


func _ready() -> void:
	name = "KnowledgeTrialOverlay"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_engine_script = load("res://core/KnowledgeLabEngine.gd") as GDScript
	_load_chapter_registry()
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
		close_trial()
		get_viewport().set_input_as_handled()


func open_trial(node_id: String = "1.4") -> void:
	if _engine_script == null:
		_engine_script = load("res://core/KnowledgeLabEngine.gd") as GDScript
	_load_chapter_registry()
	_active_chapter_id = _normalize_chapter_id(node_id)
	_active_category = "all"
	visible = true
	WorldState.ui_modal_open = true
	_refresh_category_tabs()
	_rebuild_chapter_list()
	_select_chapter(_active_chapter_id)
	_play_modal_entrance()


func close_trial() -> void:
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
	btn.tooltip_text = "关闭知识试炼 (Esc 或点击外部遮罩)"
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


static func _clean_basemap_label(raw: String) -> String:
	var s := raw.strip_edges()
	if s == "":
		return ""
	if BASEMAP_DISPLAY_CN.has(s):
		return str(BASEMAP_DISPLAY_CN[s])
	if s.contains("_") or s.contains("-"):
		return "交互算子工坊"
	return s


func _normalize_chapter_id(raw: String) -> String:
	match raw:
		"data", "1.4":
			return "1.4"
		"training", "1.3":
			return "1.3"
		"1.1":
			return "1.1"
		"1.2":
			return "1.2"
		"evaluation", "cnn", "2.2":
			return "2.2"
		"architecture", "2.3":
			return "2.3"
		"finetuning", "3.5":
			return "3.5"
		"moe", "regularization", "alignment", "3.7":
			return "3.7"
		"competition":
			return "competition"
		_:
			for ch in _chapters:
				if str(ch.get("id", "")) == raw:
					return raw
			return "1.4"


func _load_chapter_registry() -> void:
	_chapters.clear()
	if _engine_script != null:
		for m in _engine_script.get_script_method_list():
			if str(m.get("name", "")) == "list_all_21_chapters":
				var res: Variant = _engine_script.call("list_all_21_chapters")
				if res is Array and not (res as Array).is_empty():
					for item in res as Array:
						if item is Dictionary:
							var d := (item as Dictionary).duplicate(true)
							if not d.has("viz"):
								d["viz"] = _infer_viz_kind(str(d.get("id", "")))
							if not d.has("cat"):
								d["cat"] = _infer_category(str(d.get("id", "")))
							d["basemap"] = _clean_basemap_label(str(d.get("basemap", "")))
							_chapters.append(d)
					break

	if _chapters.is_empty():
		_chapters = _default_21_chapters()

	var existing_ids := {}
	for c in _chapters:
		existing_ids[str(c.get("id", ""))] = true
	for extra in [
		{"id": "micrograd", "title": "自动微分链式计算图", "basemap": "自动微分引擎", "cat": "basemap", "viz": "micrograd", "mastery_key": "training"},
		{"id": "wevi", "title": "海港词向量嵌入空间", "basemap": "海港词向量工坊", "cat": "basemap", "viz": "wevi", "mastery_key": "architecture"},
	]:
		if not existing_ids.has(str(extra["id"])):
			_chapters.append(extra)


func _default_21_chapters() -> Array[Dictionary]:
	return [
		{"id": "1.1", "title": "1.1 训练五步闭环", "basemap": "自动微分引擎", "cat": "ch1", "viz": "loop_1_1", "mastery_key": "training"},
		{"id": "1.2", "title": "1.2 残差与凸 MSE 损失碗", "basemap": "自动微分引擎", "cat": "ch1", "viz": "loss_1_2", "mastery_key": "training"},
		{"id": "1.3", "title": "1.3 学习率梯度谷底试炼", "basemap": "自动微分引擎", "cat": "ch1", "viz": "lr_1_3", "mastery_key": "training"},
		{"id": "1.4", "title": "1.4 数据切分与错标检测", "basemap": "数据质检工坊", "cat": "ch1", "viz": "data_1_4", "mastery_key": "data"},
		{"id": "1.5", "title": "1.5 多项式过拟合与 L2 正则", "basemap": "神经网络游乐场", "cat": "ch1", "viz": "poly_1_5", "mastery_key": "regularization"},
		{"id": "2.1", "title": "2.1 MLP 隐层决策边界", "basemap": "神经网络游乐场", "cat": "ch2", "viz": "mlp_2_1", "mastery_key": "architecture"},
		{"id": "2.2", "title": "2.2 3×3 卷积核滑动热图", "basemap": "卷积可视工坊", "cat": "ch2", "viz": "conv_2_2", "mastery_key": "evaluation"},
		{"id": "2.3", "title": "2.3 Q/K/V 自注意力与因果掩码", "basemap": "注意力透视仪", "cat": "ch2", "viz": "attn_2_3", "mastery_key": "architecture"},
		{"id": "2.4", "title": "2.4 YOLO 目标检测与 NMS", "basemap": "目标检测工坊", "cat": "ch2", "viz": "nms_2_4", "mastery_key": "evaluation"},
		{"id": "2.5", "title": "2.5 因果时间序列窗口防泄漏", "basemap": "时序预测工坊", "cat": "ch2", "viz": "timeseries_2_5", "mastery_key": "data"},
		{"id": "2.6", "title": "2.6 决策树 Gini/熵分裂与 GBDT", "basemap": "树模型集成工坊", "cat": "ch2", "viz": "tree_2_6", "mastery_key": "evaluation"},
		{"id": "2.7", "title": "2.7 优化器竞速 (SGD/AdamW)", "basemap": "经典论文算子工坊", "cat": "ch2", "viz": "optimizer_2_7", "mastery_key": "training"},
		{"id": "3.1", "title": "3.1 数据增强与长尾平衡", "basemap": "数据增强工坊", "cat": "ch3", "viz": "focal_3_1", "mastery_key": "data"},
		{"id": "3.2", "title": "3.2 Focal Loss 难例聚焦", "basemap": "难例聚焦工坊", "cat": "ch3", "viz": "focal_3_2", "mastery_key": "evaluation"},
		{"id": "3.3", "title": "3.3 扩散前向加噪调度", "basemap": "扩散去噪时间轴", "cat": "ch3", "viz": "diffusion_3_3", "mastery_key": "architecture"},
		{"id": "3.4", "title": "3.4 反向去噪生成时间轴", "basemap": "扩散去噪时间轴", "cat": "ch3", "viz": "diffusion_3_4", "mastery_key": "architecture"},
		{"id": "3.5", "title": "3.5 LoRA 冻结环与秩压缩", "basemap": "大模型微调工坊", "cat": "ch3", "viz": "lora_3_5", "mastery_key": "finetuning"},
		{"id": "3.6", "title": "3.6 CLIP 多模态图文对齐矩阵", "basemap": "经典论文算子工坊", "cat": "ch3", "viz": "clip_3_6", "mastery_key": "alignment"},
		{"id": "3.7", "title": "3.7 MoE Top-K 稀疏专家路由", "basemap": "经典论文算子工坊", "cat": "ch3", "viz": "moe_3_7", "mastery_key": "regularization"},
		{"id": "3.8", "title": "3.8 激活饱和与梯度裁剪诊断", "basemap": "梯度饱和诊断仪", "cat": "ch3", "viz": "saturation_3_8", "mastery_key": "regularization"},
		{"id": "3.9", "title": "3.9 跨实验消融对比追踪", "basemap": "实验消融追踪板", "cat": "ch3", "viz": "ablation_3_9", "mastery_key": "evaluation"},
	]


func _infer_viz_kind(ch_id: String) -> String:
	match ch_id:
		"1.1": return "loop_1_1"
		"1.2": return "loss_1_2"
		"1.3": return "lr_1_3"
		"1.4": return "data_1_4"
		"1.5": return "poly_1_5"
		"2.1": return "mlp_2_1"
		"2.2": return "conv_2_2"
		"2.3": return "attn_2_3"
		"2.4": return "nms_2_4"
		"2.5": return "timeseries_2_5"
		"2.6": return "tree_2_6"
		"2.7": return "optimizer_2_7"
		"3.1": return "focal_3_1"
		"3.2": return "focal_3_2"
		"3.3": return "diffusion_3_3"
		"3.4": return "diffusion_3_4"
		"3.5": return "lora_3_5"
		"3.6": return "clip_3_6"
		"3.7": return "moe_3_7"
		"3.8": return "saturation_3_8"
		"3.9": return "ablation_3_9"
		"micrograd": return "micrograd"
		"wevi": return "wevi"
		"competition": return "competition"
		_: return "data_1_4"


func _infer_category(ch_id: String) -> String:
	if ch_id.begins_with("1."): return "ch1"
	if ch_id.begins_with("2."): return "ch2"
	if ch_id.begins_with("3."): return "ch3"
	return "basemap"


func _process(delta: float) -> void:
	if not visible or _canvas == null:
		return
	if _canvas.viz_kind == "lr_1_3" or _canvas.viz_kind == "optimizer_2_7":
		_grad_anim_t = fmod(_grad_anim_t + delta * 1.6, 9.0)
		_canvas.anim_phase = _grad_anim_t
		_canvas.queue_redraw()


func _build_ui() -> void:
	var backdrop := UiStyleBuilder.make_amber_backdrop()
	backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	backdrop.gui_input.connect(func(ev: InputEvent) -> void:
		if not visible:
			return
		if (ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT) \
				or (ev is InputEventScreenTouch and (ev as InputEventScreenTouch).pressed):
			close_trial()
			backdrop.accept_event()
	)
	add_child(backdrop)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	margin.add_theme_constant_override("margin_left", 38)
	margin.add_theme_constant_override("margin_right", 38)
	margin.add_theme_constant_override("margin_top", 24)
	margin.add_theme_constant_override("margin_bottom", 24)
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
	root.add_theme_constant_override("separation", 9)
	inner_frame.add_child(root)

	# Luminous Amber Header Bar
	var hdr_wrap := PanelContainer.new()
	hdr_wrap.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_header_style(14, 14, 8))
	root.add_child(hdr_wrap)

	var hdr := HBoxContainer.new()
	hdr.add_theme_constant_override("separation", 10)
	hdr.alignment = BoxContainer.ALIGNMENT_CENTER
	hdr_wrap.add_child(hdr)

	var hdr_col := VBoxContainer.new()
	hdr_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hdr_col.add_theme_constant_override("separation", 2)
	hdr.add_child(UiStyleBuilder.menu_icon("letter",46.0))
	hdr.add_child(hdr_col)

	_title_lbl = UiStyleBuilder.make_title_label("❖ 晴岚 21 章 · 12 基座交互式 AI 实验室", 18, UiStyleBuilder.COL_AMBER_BRIGHT)
	_title_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	hdr_col.add_child(_title_lbl)

	_prompt_lbl = UiStyleBuilder.make_body_label("动手调节模型算子参数，实时观察数学机理与可视化曲线！", 12, UiStyleBuilder.COL_SUBTEXT)
	_prompt_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	hdr_col.add_child(_prompt_lbl)

	_progress_badge = UiStyleBuilder.make_badge("已掌握 0 / 23", Color(0.20, 0.30, 0.20, 0.85), UiStyleBuilder.COL_EMERALD, 12)
	hdr.add_child(_progress_badge)

	hdr.add_child(_make_circular_close_button(close_trial))

	# Category filter row
	var cat_row := HBoxContainer.new()
	cat_row.add_theme_constant_override("separation", 6)
	root.add_child(cat_row)
	for ct in CATEGORY_TABS:
		var cid := str(ct["id"])
		var btn := UiStyleBuilder.make_amber_pill_button(str(ct["label"]), Vector2(0, 32))
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.add_theme_font_size_override("font_size", 12)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void: _on_category_pressed(cid))
		cat_row.add_child(btn)
		_cat_buttons[cid] = btn

	# 3-Column main split: Chapter List | Controls | Live Visualization Canvas
	var split := HBoxContainer.new()
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.add_theme_constant_override("separation", 10)
	root.add_child(split)

	# Col 1: Scrollable 21-Chapter selector
	var list_panel := PanelContainer.new()
	list_panel.custom_minimum_size = Vector2(248.0, 0.0)
	list_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 8, 8))
	split.add_child(list_panel)

	var list_scroll := ScrollContainer.new()
	list_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	list_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	list_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	list_panel.add_child(list_scroll)

	_chapter_list_box = VBoxContainer.new()
	_chapter_list_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_chapter_list_box.add_theme_constant_override("separation", 5)
	list_scroll.add_child(_chapter_list_box)

	# Col 2: Controls + diagnostic feedback + verify CTA
	var mid_card := PanelContainer.new()
	mid_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mid_card.size_flags_stretch_ratio = 0.86
	mid_card.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(14, 12, 10))
	split.add_child(mid_card)

	var mid_outer := VBoxContainer.new()
	mid_outer.add_theme_constant_override("separation", 8)
	mid_card.add_child(mid_outer)

	var ctrl_scroll := ScrollContainer.new()
	ctrl_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	ctrl_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	mid_outer.add_child(ctrl_scroll)

	_controls_box = VBoxContainer.new()
	_controls_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_controls_box.add_theme_constant_override("separation", 8)
	ctrl_scroll.add_child(_controls_box)

	var status_well := PanelContainer.new()
	status_well.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style(12, 10, 8))
	mid_outer.add_child(status_well)

	_status_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_TEAL)
	_status_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	status_well.add_child(_status_lbl)

	_verify_btn = UiStyleBuilder.make_amber_action_button("✦ 提交验证 · 点亮星图", Vector2(0, 42))
	_attach_tactile_feedback(_verify_btn)
	_verify_btn.pressed.connect(_on_verify_pressed)
	mid_outer.add_child(_verify_btn)

	# Col 3: Right live visualization canvas (warm espresso-amber sunken glass frame)
	var right_frame := PanelContainer.new()
	right_frame.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_frame.size_flags_stretch_ratio = 1.46
	right_frame.add_theme_stylebox_override(
		"panel",
		UiStyleBuilder.make_panel_style(Color(UiStyleBuilder.COL_AMBER_SUNKEN, 0.86), UiStyleBuilder.COL_AMBER_BORDER_STRONG, 15, 2, 10, 10)
	)
	split.add_child(right_frame)

	_canvas = KnowledgeLabCanvas.new()
	_canvas.clip_contents = true
	_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_canvas.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_frame.add_child(_canvas)


func _on_category_pressed(cat_id: String) -> void:
	_active_category = cat_id
	_refresh_category_tabs()
	if cat_id == "competition":
		_active_chapter_id = "competition"
		_rebuild_chapter_list()
		_select_chapter("competition")
		return
	_rebuild_chapter_list()
	var filtered := _filtered_chapters()
	if not filtered.is_empty():
		var found := false
		for ch in filtered:
			if str(ch.get("id", "")) == _active_chapter_id:
				found = true
				break
		if not found:
			_select_chapter(str(filtered[0].get("id", "1.4")))


func _refresh_category_tabs() -> void:
	for ct in CATEGORY_TABS:
		var cid := str(ct["id"])
		var btn: Button = _cat_buttons[cid]
		var on := (cid == _active_category)
		UiStyleBuilder.apply_button_states(btn, on, UiStyleBuilder.COL_AMBER_BORDER, 10, 8, 4)


func _filtered_chapters() -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for ch in _chapters:
		if _active_category == "all":
			out.append(ch)
		elif _active_category == "basemap":
			if str(ch.get("basemap", "")) != "":
				out.append(ch)
		elif str(ch.get("cat", "")) == _active_category:
			out.append(ch)
	return out


func _rebuild_chapter_list() -> void:
	for n in _chapter_list_box.get_children():
		n.queue_free()

	var mastered_count := 0
	for ch in _chapters:
		var cid := str(ch.get("id", ""))
		if WorldState.mastered_knowledge.get(cid, false) or WorldState.mastered_knowledge.get(str(ch.get("mastery_key", "")), false):
			mastered_count += 1
	var plbl := _progress_badge.get_node_or_null("BadgeLabel") as Label
	if plbl != null:
		plbl.text = "已掌握 %d / %d" % [mastered_count, _chapters.size()]

	var list := _filtered_chapters()
	for ch in list:
		var cid := str(ch.get("id", ""))
		var title := str(ch.get("title", cid))
		var mastered := bool(WorldState.mastered_knowledge.get(cid, false))
		var active := (cid == _active_chapter_id)
		var btn := UiStyleBuilder.make_amber_pill_button(title + (" ✓" if mastered else ""), Vector2(0, 32), UiStyleBuilder.COL_EMERALD if mastered else UiStyleBuilder.COL_AMBER_BORDER, active)
		btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
		btn.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		btn.add_theme_font_size_override("font_size", 11)
		UiStyleBuilder.apply_button_states(btn, active, UiStyleBuilder.COL_EMERALD if mastered else UiStyleBuilder.COL_AMBER_BORDER, 10, 9, 4)
		_attach_tactile_feedback(btn)
		var target_id := cid
		btn.pressed.connect(func() -> void: _select_chapter(target_id))
		_chapter_list_box.add_child(btn)


func _find_chapter(ch_id: String) -> Dictionary:
	for ch in _chapters:
		if str(ch.get("id", "")) == ch_id:
			return ch
	return {"id": ch_id, "title": ch_id, "viz": _infer_viz_kind(ch_id), "mastery_key": "data"}


func _select_chapter(ch_id: String) -> void:
	_active_chapter_id = ch_id
	_grad_anim_t = 0.0
	_rebuild_chapter_list()
	_rebuild_controls()
	_sync_lab_state()


func _rebuild_controls() -> void:
	for ch in _controls_box.get_children():
		ch.queue_free()

	if _active_chapter_id == "competition":
		_title_lbl.text = "✦ 晴岚知识大赛 · 限时连胜答题"
		_prompt_lbl.text = "答对全部核心原理题，由知识大赛引擎结算星冕金/银/铜奖与星屑！"
		_verify_btn.visible = false
		if _comp_questions.is_empty():
			var pb := load("res://core/PetBattleEngine.gd") as GDScript
			if pb != null and pb.has_method("get_competition_questions"):
				_comp_questions = pb.call("get_competition_questions", 42, 6) as Array
			if _comp_questions.is_empty():
				_comp_questions = COMPETITION_QUESTIONS.duplicate(true)
		var q: Dictionary = _comp_questions[_comp_idx % _comp_questions.size()] as Dictionary
		var q_lbl := UiStyleBuilder.make_title_label("第 %d/%d 题：%s" % [_comp_idx + 1, _comp_questions.size(), str(q.get("prompt", ""))], 13, UiStyleBuilder.COL_CREAM)
		q_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_controls_box.add_child(q_lbl)
		var opts: Array = q.get("options", []) as Array
		for i in range(opts.size()):
			var oi := i
			var b := UiStyleBuilder.make_amber_pill_button("%s. %s" % [char(65 + i), str(opts[i])], Vector2(0, 42))
			b.alignment = HORIZONTAL_ALIGNMENT_LEFT
			b.pressed.connect(func() -> void: _answer_competition(oi))
			_controls_box.add_child(b)
		return

	_verify_btn.visible = true
	var ch := _find_chapter(_active_chapter_id)
	var viz := str(ch.get("viz", _infer_viz_kind(_active_chapter_id)))
	var bm_cn := _clean_basemap_label(str(ch.get("basemap", "")))
	_title_lbl.text = "❖ " + str(ch.get("title", _active_chapter_id)) + ("  ·  %s" % bm_cn if bm_cn != "" else "")

	match viz:
		"loop_1_1":
			_prompt_lbl.text = "逐步点击 5 个训练阶段，识别哪一步才真正改写模型权重 θ。"
			_add_choice_group("选择当前训练阶段", ["① 取数据批", "② 前向推理", "③ 计算损失", "④ 反向求梯度", "⑤ 优化器更新权重"], _loop_stage, func(i: int) -> void:
				_loop_stage = i
				_rebuild_controls()
				_sync_lab_state()
			)
		"loss_1_2":
			_prompt_lbl.text = "拖动斜率 w 使残差弹簧总能量最小化（最优谷底 w* = 1.50）。"
			_add_slider("线性斜率 w", -0.8, 2.8, 0.1, _loss_slope, func(v: float) -> void:
				_loss_slope = v
				_sync_lab_state()
			)
		"lr_1_3":
			_prompt_lbl.text = "损失曲面 L(θ)=θ² (c=2)，在 8 步内达到 Loss ≤ 0.01 且不折返跨越谷底！"
			_add_slider("学习率 η", 0.02, 1.20, 0.02, _grad_lr, func(v: float) -> void:
				_grad_lr = v
				_grad_anim_t = 0.0
				_sync_lab_state()
			)
		"data_1_4":
			_prompt_lbl.text = "按采集地点隔离训练/验证/测试集，并将误标的石桥 A2 修正为「石桥」。"
			_add_choice_group("切分方式", ["按照片编号 (泄漏)", "按采集地点 (零泄漏)", "三区合并 (无测试)"], _data_split_mode, func(i: int) -> void:
				_data_split_mode = i
				_rebuild_controls()
				_sync_lab_state()
			)
			_add_choice_group("样本 A2 标签核对", ["木桥 (错标)", "石桥 (正确)"], 1 if _data_a2_stone else 0, func(i: int) -> void:
				_data_a2_stone = (i == 1)
				_rebuild_controls()
				_sync_lab_state()
			)
		"poly_1_5":
			_prompt_lbl.text = "调节多项式阶数与 L2 正则 λ，消除高阶剧烈过拟合震荡。"
			_add_slider("多项式阶数 d", 1.0, 9.0, 1.0, float(_poly_degree), func(v: float) -> void:
				_poly_degree = int(round(v))
				_sync_lab_state()
			)
			_add_slider("L2 惩罚 λ", 0.0, 0.50, 0.02, _poly_l2, func(v: float) -> void:
				_poly_l2 = v
				_sync_lab_state()
			)
		"mlp_2_1":
			_prompt_lbl.text = "增加 2 层 MLP 隐层神经元，用非线性组合切出 XOR 棋盘边界。"
			_add_slider("隐层神经元数", 1.0, 8.0, 1.0, float(_mlp_hidden), func(v: float) -> void:
				_mlp_hidden = int(round(v))
				_sync_lab_state()
			)
		"conv_2_2":
			_prompt_lbl.text = "切换 3×3 权重共享卷积核并移动滑窗，观察 ReLU 与 2×2 池化热图。"
			_add_choice_group("3×3 卷积核", ["垂直边缘核", "水平边缘核", "中心锐化核"], _cnn_kernel_idx, func(i: int) -> void:
				_cnn_kernel_idx = i
				_rebuild_controls()
				_sync_lab_state()
			)
			_add_slider("滑动窗口位置 (0..8)", 0.0, 8.0, 1.0, float(_cnn_slide_pos), func(v: float) -> void:
				_cnn_slide_pos = int(round(v))
				_sync_lab_state()
			)
		"attn_2_3":
			_prompt_lbl.text = "切换查询词元并启用因果掩码 (Causal Mask)，屏蔽未来词元权重！"
			_add_choice_group("查询词元 (Query)", ["0: 小猫", "1: 追", "2: 球", "3: 因为", "4: 它", "5: 饿"], _attn_query_idx, func(i: int) -> void:
				_attn_query_idx = i
				_rebuild_controls()
				_sync_lab_state()
			)
			var chk := CheckBox.new()
			chk.text = "启用自回归因果掩码 (屏蔽未来)"
			chk.button_pressed = _attn_causal_mask
			chk.toggled.connect(func(on: bool) -> void:
				_attn_causal_mask = on
				_sync_lab_state()
			)
			_controls_box.add_child(chk)
		"nms_2_4":
			_prompt_lbl.text = "调节 IoU 抑制阈值，精准剔除重叠框同时保留不同目标。"
			_add_slider("NMS IoU 阈值", 0.15, 0.90, 0.05, _nms_iou_th, func(v: float) -> void:
				_nms_iou_th = v
				_sync_lab_state()
			)
		"timeseries_2_5":
			_prompt_lbl.text = "比较「按时间顺序切分」与「随机打乱」对时序预测泄漏的影响。"
			_add_choice_group("切分策略", ["按时间先后滚动切分 (因果无泄漏)", "全局随机打乱 (未来泄漏)"], 0 if _ts_causal else 1, func(i: int) -> void:
				_ts_causal = (i == 0)
				_rebuild_controls()
				_sync_lab_state()
			)
		"tree_2_6":
			_prompt_lbl.text = "切换不纯度度量准则 (Gini / Entropy)，观察信息增益与叶节点纯度。"
			_add_choice_group("分裂准则", ["基尼指数 (Gini)", "信息熵 (Entropy)"], 0 if _tree_criterion == "gini" else 1, func(i: int) -> void:
				_tree_criterion = "gini" if i == 0 else "entropy"
				_rebuild_controls()
				_sync_lab_state()
			)
		"optimizer_2_7":
			_prompt_lbl.text = "对比 SGD / Momentum / RMSProp / AdamW 在狭长峡谷中的收敛轨迹！"
			_add_slider("基础步长 α", 0.02, 0.30, 0.02, _opt_lr, func(v: float) -> void:
				_opt_lr = v
				_grad_anim_t = 0.0
				_sync_lab_state()
			)
		"focal_3_1", "focal_3_2":
			_prompt_lbl.text = "增大聚焦指数 γ，观察易分样本损失被大幅压低，梯度集中于困难少数类。"
			_add_slider("Focal Loss γ", 0.0, 5.0, 0.5, _focal_gamma, func(v: float) -> void:
				_focal_gamma = v
				_sync_lab_state()
			)
		"diffusion_3_3", "diffusion_3_4":
			_prompt_lbl.text = "滑动扩散时间步 t (0..100)，体验前向加噪与反向逐步去噪重建星纹！"
			_add_slider("扩散时间步 t", 0.0, 100.0, 2.0, float(_diff_timestep), func(v: float) -> void:
				_diff_timestep = int(round(v))
				_sync_lab_state()
			)
		"lora_3_5", "freeze_llm":
			_prompt_lbl.text = "冻结主干 W，调校低秩 r (4..32) 在极低参数占比下捕获 92%+ 适配信号。"
			_add_slider("LoRA 秩 r", 0.0, 64.0, 2.0, float(_lora_rank), func(v: float) -> void:
				_lora_rank = int(round(v))
				_sync_lab_state()
			)
			_add_choice_group("隐藏维度 d_model", ["256", "512", "1024"], [256, 512, 1024].find(_lora_d_model), func(i: int) -> void:
				_lora_d_model = [256, 512, 1024][clampi(i, 0, 2)]
				_rebuild_controls()
				_sync_lab_state()
			)
		"clip_3_6":
			_prompt_lbl.text = "调节对比学习温度系数 τ，拉近图文正样本对角相似度并推开负样本。"
			_add_slider("对比温度 τ", 0.02, 0.50, 0.02, _clip_temp, func(v: float) -> void:
				_clip_temp = v
				_sync_lab_state()
			)
		"moe_3_7":
			_prompt_lbl.text = "切换输入词元与稀疏 Top-K 门控，平衡专家容量与单次计算开销。"
			_add_choice_group("词元语义", ["句法短语", "数学推导", "代码逻辑", "视觉语义"], _moe_token_idx, func(i: int) -> void:
				_moe_token_idx = i
				_rebuild_controls()
				_sync_lab_state()
			)
			_add_choice_group("稀疏策略 Top-K", ["Top-1 (25%)", "Top-2 (50% 推荐)", "Dense Top-4 (100%)"], [1, 2, 4].find(_moe_topk), func(i: int) -> void:
				_moe_topk = [1, 2, 4][clampi(i, 0, 2)]
				_rebuild_controls()
				_sync_lab_state()
			)
		"saturation_3_8":
			_prompt_lbl.text = "调节权重初始化增益与梯度裁剪，消除 tanh 两端饱和死区！"
			_add_slider("初始化缩放 gain", 0.2, 3.0, 0.2, _sat_init_scale, func(v: float) -> void:
				_sat_init_scale = v
				_sync_lab_state()
			)
		"ablation_3_9":
			_prompt_lbl.text = "对比不同正则与微调组合在消融追踪板上的验证集提升。"
			var info_l := UiStyleBuilder.make_body_label("通过单变量消融实验可清晰量化每个模块（L2 正则、早停、LoRA）对泛化准确率的净贡献。", 12, UiStyleBuilder.COL_CREAM)
			info_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			_controls_box.add_child(info_l)
		"micrograd":
			_prompt_lbl.text = "调节输入 x 与权重 w，实时验证标量自动微分计算图的前向值与反向偏导。"
			_add_slider("输入 x", -3.0, 3.0, 0.25, _micrograd_x, func(v: float) -> void:
				_micrograd_x = v
				_sync_lab_state()
			)
			_add_slider("权重 w", -3.0, 3.0, 0.25, _micrograd_w, func(v: float) -> void:
				_micrograd_w = v
				_sync_lab_state()
			)
		"wevi":
			_prompt_lbl.text = "增加海港货物上下文共现训练步数，观察「货船」与「栈桥」词向量靠拢。"
			_add_slider("Word2Vec 训练步数", 0.0, 12.0, 1.0, float(_wevi_steps), func(v: float) -> void:
				_wevi_steps = int(round(v))
				_sync_lab_state()
			)


func _answer_competition(opt_idx: int) -> void:
	if _comp_questions.is_empty():
		_comp_questions = COMPETITION_QUESTIONS.duplicate(true)
	var q: Dictionary = _comp_questions[_comp_idx % _comp_questions.size()] as Dictionary
	_comp_answered += 1
	_comp_submissions.append({
		"question_id": str(q.get("id", "q_%d" % _comp_idx)),
		"selected_idx": opt_idx,
		"correct_idx": int(q.get("correct", 0)),
	})
	if opt_idx == int(q.get("correct", 0)):
		_comp_correct += 1
		_comp_streak += 1
		var gain := 100 + _comp_streak * 25
		_comp_score += gain
		WorldState.shards += 15
		WorldState.state_changed.emit()
		_comp_feedback = "✓ 回答正确！+%d 分 · +15 星屑！%s" % [gain, str(q.get("explain", ""))]
	else:
		_comp_streak = 0
		_comp_feedback = "✗ 差一点！解析：%s" % str(q.get("explain", ""))

	if _comp_idx + 1 >= _comp_questions.size():
		var pb := load("res://core/PetBattleEngine.gd") as GDScript
		if pb != null and pb.has_method("evaluate_knowledge_competition"):
			var eval_res: Dictionary = pb.call("evaluate_knowledge_competition", _comp_submissions, {}) as Dictionary
			_comp_feedback = str(eval_res.get("feedback", _comp_feedback))
			WorldState.shards += int(eval_res.get("reward_shards", 0))
			WorldState.xp += int(eval_res.get("reward_xp", 0))
			WorldState.state_changed.emit()
			SaveManager.save_game()
			WorldState.toast_requested.emit(_comp_feedback)
		_comp_submissions.clear()
		_comp_idx = 0
	else:
		_comp_idx += 1
	_rebuild_controls()
	_sync_lab_state()


func _add_choice_group(label: String, options: Array, selected: int, callback: Callable) -> void:
	_controls_box.add_child(UiStyleBuilder.make_title_label(label, 12, UiStyleBuilder.COL_AMBER_BRIGHT))
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 5)
	_controls_box.add_child(box)
	for i in range(options.size()):
		var idx := i
		var active := (idx == selected)
		var btn := UiStyleBuilder.make_amber_pill_button(str(options[i]), Vector2(0, 32), UiStyleBuilder.COL_AMBER_BORDER, active)
		btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
		btn.add_theme_font_size_override("font_size", 12)
		UiStyleBuilder.apply_button_states(btn, active, UiStyleBuilder.COL_AMBER_BORDER, 10, 10, 4)
		_attach_tactile_feedback(btn)
		btn.pressed.connect(func() -> void: callback.call(idx))
		box.add_child(btn)


func _add_slider(label: String, min_v: float, max_v: float, step_v: float, cur_v: float, callback: Callable) -> void:
	var row := HBoxContainer.new()
	_controls_box.add_child(row)
	var lbl := UiStyleBuilder.make_title_label(label, 12, UiStyleBuilder.COL_AMBER_BRIGHT)
	lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(lbl)
	var val_lbl := UiStyleBuilder.make_title_label("%.2f" % cur_v if step_v < 1.0 else str(int(cur_v)), 13, UiStyleBuilder.COL_TEAL)
	row.add_child(val_lbl)

	var sl := HSlider.new()
	sl.min_value = min_v
	sl.max_value = max_v
	sl.step = step_v
	sl.value = cur_v
	sl.value_changed.connect(func(v: float) -> void:
		val_lbl.text = "%.2f" % v if step_v < 1.0 else str(int(round(v)))
		callback.call(v)
	)
	_controls_box.add_child(sl)


func _engine_has(method_name: String) -> bool:
	if _engine_script == null:
		return false
	for m in _engine_script.get_script_method_list():
		if str(m.get("name", "")) == method_name:
			return true
	return false


func _evaluate_current() -> Dictionary:
	if _active_chapter_id == "competition":
		return {
			"score": _comp_score,
			"streak": _comp_streak,
			"answered": _comp_answered,
			"correct_count": _comp_correct,
			"passed": _comp_correct >= 3,
			"feedback": _comp_feedback,
		}

	var ch := _find_chapter(_active_chapter_id)
	var viz := str(ch.get("viz", _infer_viz_kind(_active_chapter_id)))
	match viz:
		"loop_1_1":
			var d: Dictionary = _engine_script.call("eval_chapter_1_1_loop", _loop_stage) as Dictionary
			d["passed"] = (_loop_stage == 4)
			d["feedback"] = "正确！只有第 ⑤ 步优化器才真正改写参数 θ。" if _loop_stage == 4 else "请检查各步是否修改权重，定位真正更新参数的一步。"
			return d
		"loss_1_2":
			var d: Dictionary = _engine_script.call("eval_chapter_1_2_loss", _loss_slope) as Dictionary
			d["passed"] = bool(d.get("near_optimum", false))
			return d
		"lr_1_3":
			return _engine_script.call("eval_chapter_1_3_lr", _grad_lr, 8, 2.0, 1.0, 0.01) as Dictionary
		"data_1_4":
			var d: Dictionary = _engine_script.call("eval_chapter_1_4_data", _data_split_mode, _data_a2_stone) as Dictionary
			d["split_mode"] = _data_split_mode
			d["a2_stone"] = _data_a2_stone
			return d
		"poly_1_5":
			if _engine_has("eval_chapter_1_5_overfit"):
				var d: Dictionary = _engine_script.call("eval_chapter_1_5_overfit", _poly_degree, _poly_l2) as Dictionary
				d["degree"] = _poly_degree
				d["l2"] = _poly_l2
				return d
			var overfit_pen := maxf(0.0, float(_poly_degree - 4)) * 0.09 / (1.0 + _poly_l2 * 12.0)
			var underfit_pen := 0.24 if _poly_degree <= 1 else 0.0
			var tr_mse := 0.02 + underfit_pen + _poly_l2 * 0.12
			var va_mse := 0.04 + underfit_pen + overfit_pen + _poly_l2 * 0.08
			var ok := va_mse <= 0.11
			return {"degree": _poly_degree, "l2": _poly_l2, "train_mse": tr_mse, "val_mse": va_mse, "passed": ok, "feedback": "阶数适中并配合 L2 正则，验证误差最低！" if ok else "调整多项式阶数(3..5)与 L2 惩罚降低验证误差。"}
		"mlp_2_1":
			var acc := 0.50 if _mlp_hidden <= 1 else (0.76 if _mlp_hidden == 2 else clampf(0.86 + float(_mlp_hidden) * 0.02, 0.86, 0.99))
			var out := {"hidden_units": _mlp_hidden, "accuracy": acc, "passed": _mlp_hidden >= 3, "feedback": "非线性隐层组合成功切开 XOR 决策区域！" if _mlp_hidden >= 3 else "单神经元只能画直线，请增加隐层神经元至 ≥ 3。"}
			if _engine_has("eval_mlp_boundary"):
				var e: Variant = _engine_script.call("eval_mlp_boundary", _mlp_hidden, 0.25, 0.005, 40, "xor")
				if e is Dictionary:
					out.merge(e as Dictionary, true)
			return out
		"conv_2_2":
			var kname := _cnn_kernel_names[clampi(_cnn_kernel_idx, 0, _cnn_kernel_names.size() - 1)]
			var d: Dictionary = _engine_script.call("eval_chapter_2_2_conv", CONV_INPUT_5X5, kname) as Dictionary
			d["slide_pos"] = _cnn_slide_pos
			d["passed"] = (kname == "vertical_edge" or kname == "horizontal_edge")
			return d
		"attn_2_3":
			var d: Dictionary = _engine_script.call("eval_chapter_2_3_attention", _attn_query_idx, _attn_causal_mask) as Dictionary
			d["passed"] = _attn_causal_mask and float(d.get("future_weight_sum", 1.0)) <= 0.001
			return d
		"nms_2_4":
			if _engine_has("eval_chapter_2_4_yolo_nms"):
				var d: Dictionary = _engine_script.call("eval_chapter_2_4_yolo_nms", _nms_iou_th, 0.40) as Dictionary
				d["iou_threshold"] = _nms_iou_th
				return d
			var kept := 2 if (_nms_iou_th >= 0.30 and _nms_iou_th <= 0.65) else (1 if _nms_iou_th < 0.30 else 3)
			return {"iou_threshold": _nms_iou_th, "kept_count": kept, "passed": kept == 2, "feedback": "IoU=%.2f 精准去重并保留 2 个真实目标！" % _nms_iou_th if kept == 2 else "阈值过低会误删目标，过高会残留重复框（建议 0.35~0.60）。"}
		"timeseries_2_5":
			if _engine_has("eval_chapter_2_5_timeseries"):
				var d: Dictionary = _engine_script.call("eval_chapter_2_5_timeseries", "chronological" if _ts_causal else "random_shuffle", 3, false) as Dictionary
				d["causal"] = _ts_causal
				return d
			return {"causal": _ts_causal, "passed": _ts_causal, "feedback": "严格按时间顺序切分，杜绝未来信息泄漏！" if _ts_causal else "随机打乱让训练集偷看了未来走势，存在严重时间泄漏！"}
		"tree_2_6":
			if _engine_has("eval_chapter_2_6_tree_gbdt"):
				var d: Dictionary = _engine_script.call("eval_chapter_2_6_tree_gbdt", "wind_speed" if _tree_criterion == "gini" else "tide_height", 5.0, 5, 0.35) as Dictionary
				d["criterion"] = _tree_criterion
				return d
			return {"criterion": _tree_criterion, "info_gain": 0.38 if _tree_criterion == "gini" else 0.56, "parent_impurity": 0.50 if _tree_criterion == "gini" else 1.00, "left_impurity": 0.12, "right_impurity": 0.10, "passed": true, "feedback": "分裂后子节点不纯度显著下降，信息增益达到最大！"}
		"optimizer_2_7":
			if _engine_has("eval_chapter_2_7_optimizers"):
				var d: Dictionary = _engine_script.call("eval_chapter_2_7_optimizers", _opt_lr, 25, 0.02) as Dictionary
				d["lr"] = _opt_lr
				return d
			return {"lr": _opt_lr, "winner": "AdamW", "passed": true, "feedback": "AdamW 结合一阶动量与自适应二阶矩缩放，在狭长峡谷中稳定领跑！"}
		"focal_3_1", "focal_3_2":
			if _engine_has("eval_chapter_3_2_focal_loss"):
				var d: Dictionary = _engine_script.call("eval_chapter_3_2_focal_loss", _focal_gamma, 0.35) as Dictionary
				d["gamma"] = _focal_gamma
				return d
			var ok := _focal_gamma >= 1.5 and _focal_gamma <= 3.0
			return {"gamma": _focal_gamma, "passed": ok, "feedback": "γ=%.1f 有效压制易分背景样本损失，聚焦困难少数类！" % _focal_gamma if ok else "将聚焦指数 γ 调至 1.5~3.0 以平衡难易样本权重。"}
		"diffusion_3_3", "diffusion_3_4":
			var alpha_bar := clampf(pow(cos((float(_diff_timestep) / 100.0) * PI * 0.48), 2.0), 0.01, 0.995)
			if _engine_has("eval_diffusion_timeline"):
				var step10 := clampi(int(round(float(_diff_timestep) / 10.0)), 0, 10)
				var d: Dictionary = _engine_script.call("eval_diffusion_timeline", 42, step10, 10, 1.0) as Dictionary
				d["timestep"] = _diff_timestep
				d["alpha_bar"] = float(d.get("alpha_bar", alpha_bar))
				return d
			var ok := _diff_timestep <= 24
			return {"timestep": _diff_timestep, "alpha_bar": alpha_bar, "passed": ok, "feedback": "反向去噪已将信噪保留提升至 %.0f%%，星纹清晰显现！" % (sqrt(alpha_bar) * 100.0) if ok else "继续将时间步 t 向 0 推进以完成去噪重建。"}
		"lora_3_5", "freeze_llm":
			var d: Dictionary = _engine_script.call("eval_chapter_3_5_lora", _lora_rank, _lora_d_model) as Dictionary
			d["passed"] = bool(d.get("efficient", false))
			if _engine_has("eval_freeze_plan"):
				d["freeze_plan"] = _engine_script.call("eval_freeze_plan", "last-block", 0.25, 24, true)
			return d
		"clip_3_6":
			if _engine_has("eval_chapter_3_6_clip_alignment"):
				var d: Dictionary = _engine_script.call("eval_chapter_3_6_clip_alignment", maxf(0.05, _clip_temp), [0, 1, 2, 3]) as Dictionary
				d["temperature"] = _clip_temp
				d["diag_prob"] = float(d.get("diag_prob", clampf(1.0 / (1.0 + 3.0 * exp(-0.35 / maxf(0.02, _clip_temp))), 0.25, 0.98)))
				return d
			var diag := clampf(1.0 / (1.0 + 3.0 * exp(-0.35 / maxf(0.02, _clip_temp))), 0.25, 0.98)
			var ok := diag >= 0.80
			return {"temperature": _clip_temp, "diag_prob": diag, "passed": ok, "feedback": "温度 τ=%.2f 令正样本图文对角相似度清晰突出！" % _clip_temp if ok else "降低温度系数 τ (0.04~0.12) 以锐化图文对比对齐。"}
		"moe_3_7":
			var preset: Dictionary = MOE_TOKEN_PRESETS[clampi(_moe_token_idx, 0, MOE_TOKEN_PRESETS.size() - 1)]
			var d: Dictionary = _engine_script.call("eval_chapter_3_7_moe", preset["vec"] as Vector2, _moe_topk) as Dictionary
			d["token_name"] = str(preset["name"])
			d["passed"] = (_moe_topk == 2)
			return d
		"saturation_3_8":
			if _engine_has("eval_saturation_diagnostics"):
				var d: Dictionary = _engine_script.call("eval_saturation_diagnostics", _sat_init_scale, "tanh", 0.05, 8) as Dictionary
				d["saturated_ratio"] = float(d.get("saturated_ratio", clampf(maxf(0.0, (_sat_init_scale - 1.0) * 0.38), 0.03, 0.88)))
				d["grad_norm"] = float(d.get("grad_norm", _sat_init_scale * 1.15))
				return d
			var sat := clampf(maxf(0.0, (_sat_init_scale - 1.0) * 0.38), 0.03, 0.88)
			var ok := _sat_init_scale >= 0.6 and _sat_init_scale <= 1.2
			return {"saturated_ratio": sat, "grad_norm": _sat_init_scale * 1.15, "passed": ok, "feedback": "合理初始化缩放使激活落在高梯度线性区，避免饱和消失！" if ok else "缩放过大导致 tanh 两端饱和，过小会梯度衰减（建议 0.6~1.2）。"}
		"ablation_3_9":
			if _engine_has("eval_ablation_tracker"):
				var d: Dictionary = _engine_script.call("eval_ablation_tracker", []) as Dictionary
				return d
			return {"passed": true, "feedback": "消融看板确认：L2 正则 + 早停 + LoRA 带来最高 +22% 验证准确率！"}
		"micrograd":
			var xw := _micrograd_x * _micrograd_w
			var out_v := tanh(xw)
			var dt := 1.0 - out_v * out_v
			var res := {"x": _micrograd_x, "w": _micrograd_w, "xw": xw, "out": out_v, "grad_xw": dt, "grad_x": dt * _micrograd_w, "grad_w": dt * _micrograd_x, "passed": absf(dt) > 0.05, "feedback": "前向 tanh(x·w)=%.3f，链式反传 ∂L/∂w = (1−t²)·x = %+.3f！" % [out_v, dt * _micrograd_x]}
			if _engine_has("eval_micrograd_graph"):
				var mg: Variant = _engine_script.call("eval_micrograd_graph", _micrograd_x, -0.8, _micrograd_w, -0.4, 0.1, 0.8, 0.15)
				if mg is Dictionary:
					res["engine_graph"] = mg
			return res
		"wevi":
			var sim := clampf(0.22 + float(_wevi_steps) * 0.068, 0.22, 0.96)
			if _engine_has("eval_word2vec_step"):
				var wv: Dictionary = _engine_script.call("eval_word2vec_step", 0, 2, 0.35, maxi(1, _wevi_steps)) as Dictionary
				wv["steps"] = _wevi_steps
				wv["cosine_sim"] = float(wv.get("cosine_sim", sim))
				return wv
			return {"steps": _wevi_steps, "cosine_sim": sim, "passed": sim >= 0.70, "feedback": "海港同上下文词向量「货船」与「栈桥」余弦相似度达 %.2f！" % sim if sim >= 0.70 else "继续增加训练步数让同语境词向量聚拢（目标 ≥ 0.70）。"}
	return {"passed": true, "feedback": "实验完成！"}


func _sync_lab_state() -> void:
	_last_eval = _evaluate_current()
	var passed := bool(_last_eval.get("passed", false))
	_status_lbl.text = ("✓ " if passed else "提示：") + str(_last_eval.get("feedback", ""))
	_status_lbl.add_theme_color_override("font_color", UiStyleBuilder.COL_EMERALD if passed else UiStyleBuilder.COL_AMBER_BRIGHT)
	var ch := _find_chapter(_active_chapter_id)
	_canvas.viz_kind = "competition" if _active_chapter_id == "competition" else str(ch.get("viz", _infer_viz_kind(_active_chapter_id)))
	_canvas.eval_data = _last_eval
	_canvas.queue_redraw()


func _on_verify_pressed() -> void:
	var eval := _evaluate_current()
	if bool(eval.get("passed", false)):
		var ch := _find_chapter(_active_chapter_id)
		var m_key := str(ch.get("mastery_key", _active_chapter_id))
		WorldState.record_knowledge_mastered(_active_chapter_id)
		if m_key != "" and m_key != _active_chapter_id:
			WorldState.record_knowledge_mastered(m_key)
		SaveManager.save_game()
		trial_mastered.emit(_active_chapter_id)
		WorldState.toast_requested.emit("星图点亮！已掌握「%s」(+90 XP · +45 星屑)" % str(ch.get("title", _active_chapter_id)))
		_rebuild_chapter_list()
	else:
		WorldState.toast_requested.emit("尚未满足试炼通过条件，请查看提示微调参数！")
