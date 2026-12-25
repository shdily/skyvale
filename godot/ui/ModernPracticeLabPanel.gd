class_name ModernPracticeLabPanel
extends VBoxContainer
## 现代训练实践台 —— 对应 Three.js 源 src/features/chapter/ModernPractice.tsx。
## 接通内核：ModernPractices.gd（modernPractices.ts 移植 · 平台原创三内核）：
##   · fit_preferences：成对偏好 → Bradley–Terry 风格奖励拟合 → 先验+奖励 logit 重归一；
##   · retrieve_archive：中文 bigram BM25 档案检索（k1=2.2, b=0.75 平台口径）；
##   · distributed_step：数据并行 worker 简单均值（有偏）vs 样本数加权均值（=全局）。

const CANDIDATE_LABELS: Array = ["候选 1（有据）", "候选 2（武断）", "候选 3（含糊）"]

var _pair_choices: Array = [0, 0, 0] # 每对选 0（陈述A）或 1（陈述B）
var _pair_buttons: Array = [] # [row][0]=A按钮 [row][1]=B按钮
var _beta_slider: HSlider = null
var _pref_label: Label = null
var _pref_bars: Array = []
var _query_input: LineEdit = null
var _query_result: Label = null
var _worker_spin: SpinBox = null
var _weighted_check: CheckButton = null
var _dist_label: Label = null


func _ready() -> void:
	_build()
	_fit_and_show()
	_run_query()
	_run_dist()


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 8)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("现代训练实践 · 对齐 / 检索 / 分布式", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：ModernPractices.gd（modernPractices.ts 移植 · 纯函数逐位对齐）", 11, UiStyleBuilder.COL_MUTED)
	title_row.add_child(provenance)

	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	add_child(scroll)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 10)
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(box)

	# --- A. 偏好对齐 ---
	box.add_child(_section_label("A · 偏好对齐（Bradley–Terry 风格奖励拟合）"))
	for i in ModernPractices.PREFERENCE_PAIRS.size():
		var pair: Array = ModernPractices.PREFERENCE_PAIRS[i]
		var row_panel := PanelContainer.new()
		row_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style())
		box.add_child(row_panel)
		var row_box := VBoxContainer.new()
		row_box.add_theme_constant_override("separation", 3)
		row_panel.add_child(row_box)
		row_box.add_child(UiStyleBuilder.make_body_label("偏好对 %d —— 你更信哪一句？" % (i + 1), 12, UiStyleBuilder.COL_MUTED))
		var stmt_a := UiStyleBuilder.make_body_label("A. %s" % str(pair[0]), 13, UiStyleBuilder.COL_SUBTEXT)
		stmt_a.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		row_box.add_child(stmt_a)
		var stmt_b := UiStyleBuilder.make_body_label("B. %s" % str(pair[1]), 13, UiStyleBuilder.COL_SUBTEXT)
		stmt_b.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		row_box.add_child(stmt_b)
		var pick_row := HBoxContainer.new()
		pick_row.add_theme_constant_override("separation", 6)
		var btn_a := _make_small_button("选 A")
		var btn_b := _make_small_button("选 B")
		btn_a.pressed.connect(_on_pair_picked.bind(i, 0))
		btn_b.pressed.connect(_on_pair_picked.bind(i, 1))
		pick_row.add_child(btn_a)
		pick_row.add_child(btn_b)
		row_box.add_child(pick_row)
		_pair_buttons.append([btn_a, btn_b])
	_on_pair_picked(0, 0)
	_on_pair_picked(1, 0)
	_on_pair_picked(2, 0)

	_beta_slider = HSlider.new()
	_beta_slider.min_value = 0.2
	_beta_slider.max_value = 3.0
	_beta_slider.step = 0.1
	_beta_slider.value = 1.0
	_beta_slider.custom_minimum_size = Vector2(200, 18)
	_beta_slider.value_changed.connect(func(_v: float) -> void: _fit_and_show())
	box.add_child(_make_row("温度 β（越小后验越尖锐）", _beta_slider))
	box.add_child(_make_button("重新拟合偏好", _fit_and_show))

	_pref_label = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_SUBTEXT)
	_pref_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(_pref_label)
	for i in CANDIDATE_LABELS.size():
		var bar_row := HBoxContainer.new()
		bar_row.add_theme_constant_override("separation", 8)
		var name_label := UiStyleBuilder.make_body_label(str(CANDIDATE_LABELS[i]), 12, UiStyleBuilder.COL_MUTED)
		name_label.custom_minimum_size = Vector2(120, 0)
		name_label.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		bar_row.add_child(name_label)
		var bar := ProgressBar.new()
		bar.min_value = 0.0
		bar.max_value = 1.0
		bar.step = 0.01
		bar.show_percentage = false
		bar.custom_minimum_size = Vector2(0, 12)
		bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		bar.add_theme_stylebox_override("background", UiStyleBuilder.make_amber_sunken_style())
		bar.add_theme_stylebox_override("fill", UiStyleBuilder.make_amber_inlay_style(4, 4, 2))
		bar_row.add_child(bar)
		var value_label := UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_AMBER_BRIGHT)
		value_label.custom_minimum_size = Vector2(110, 0)
		bar_row.add_child(value_label)
		_pref_bars.append({"bar": bar, "label": value_label})
		box.add_child(bar_row)

	# --- B. BM25 档案检索 ---
	box.add_child(UiStyleBuilder.make_amber_divider())
	box.add_child(_section_label("B · 档案检索（中文 bigram BM25）"))
	var query_row := HBoxContainer.new()
	query_row.add_theme_constant_override("separation", 6)
	_query_input = LineEdit.new()
	_query_input.placeholder_text = "输入查询，如：圣殿进门条件"
	_query_input.add_theme_font_size_override("font_size", 13)
	_query_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	query_row.add_child(_query_input)
	query_row.add_child(_make_button("检索", _run_query))
	box.add_child(query_row)
	var quick_row := HBoxContainer.new()
	quick_row.add_theme_constant_override("separation", 6)
	for query_v in ModernPractices.ARCHIVE_QUERIES:
		var quick := _make_small_button(str(query_v))
		quick.pressed.connect(_on_quick_query.bind(str(query_v)))
		quick_row.add_child(quick)
	box.add_child(quick_row)
	_query_result = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_SUBTEXT)
	_query_result.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(_query_result)

	# --- C. 分布式梯度同步 ---
	box.add_child(UiStyleBuilder.make_amber_divider())
	box.add_child(_section_label("C · 数据并行梯度同步（简单均值 vs 样本数加权）"))
	var dist_row := HBoxContainer.new()
	dist_row.add_theme_constant_override("separation", 6)
	_worker_spin = SpinBox.new()
	_worker_spin.min_value = 0
	_worker_spin.max_value = ModernPractices._OBSERVATIONS.size()
	_worker_spin.value = 1
	dist_row.add_child(_make_row_inline("worker-0 分到前几个观测", _worker_spin))
	_weighted_check = CheckButton.new()
	_weighted_check.text = "按样本数加权（关闭 = 简单平均，有偏）"
	_weighted_check.button_pressed = true
	_weighted_check.add_theme_font_size_override("font_size", 12)
	_weighted_check.toggled.connect(func(_on: bool) -> void: _run_dist())
	dist_row.add_child(_weighted_check)
	dist_row.add_child(_make_button("跑一步同步", _run_dist))
	box.add_child(dist_row)
	_dist_label = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_SUBTEXT)
	_dist_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(_dist_label)


func _section_label(text: String) -> Label:
	return UiStyleBuilder.make_title_label(text, 14, UiStyleBuilder.COL_AMBER_BRIGHT)


func _make_row(label_text: String, control: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	var lbl := UiStyleBuilder.make_body_label(label_text, 12, UiStyleBuilder.COL_MUTED)
	lbl.custom_minimum_size = Vector2(150, 0)
	lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	row.add_child(lbl)
	control.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(control)
	return row


func _make_row_inline(label_text: String, control: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 4)
	var lbl := UiStyleBuilder.make_body_label(label_text, 12, UiStyleBuilder.COL_MUTED)
	lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	row.add_child(lbl)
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


func _make_small_button(text: String) -> Button:
	var btn := Button.new()
	btn.text = text
	btn.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style())
	btn.add_theme_stylebox_override("hover", UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_HOVER))
	btn.add_theme_color_override("font_color", UiStyleBuilder.COL_CREAM)
	btn.add_theme_font_size_override("font_size", 12)
	btn.custom_minimum_size = Vector2(0, 26)
	UiStyleBuilder.attach_button_feedback(btn)
	return btn


func _on_pair_picked(row: int, choice: int) -> void:
	_pair_choices[row] = choice
	var buttons: Array = _pair_buttons[row]
	var btn_a: Button = buttons[0]
	var btn_b: Button = buttons[1]
	btn_a.add_theme_stylebox_override("normal",
		UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_ACTIVE if choice == 0 else UiStyleBuilder.COL_AMBER_KEY))
	btn_b.add_theme_stylebox_override("normal",
		UiStyleBuilder.make_button_style(UiStyleBuilder.COL_AMBER_KEY_ACTIVE if choice == 1 else UiStyleBuilder.COL_AMBER_KEY))


func _fit_and_show() -> void:
	var result := ModernPractices.fit_preferences(_pair_choices, float(_beta_slider.value))
	var after: Array = result["after"]
	var before: Array = result["before"]
	var scores: Array = result["scores"]
	for i in _pref_bars.size():
		var entry: Dictionary = _pref_bars[i]
		var bar: ProgressBar = entry["bar"]
		var label: Label = entry["label"]
		bar.value = clampf(float(after[i]), 0.0, 1.0)
		label.text = "%.0f%% → %.0f%%（score %.3f）" % [float(before[i]) * 100.0, float(after[i]) * 100.0, float(scores[i])]
	_pref_label.text = "拟合口径：60 epoch 成对奖励（0.01 L2 漂移）→ log(先验) + score/β → softmax 重归一。β 越小，越确信「有据」的候选。"


func _on_quick_query(query: String) -> void:
	_query_input.text = query
	_run_query()


func _run_query() -> void:
	var query := _query_input.text.strip_edges()
	if query == "":
		_query_result.text = "输入一个查询（或点快捷查询）。"
		return
	var result := ModernPractices.retrieve_archive(query, 3)
	var ranked: Array = result["ranked"]
	if ranked.is_empty():
		_query_result.text = "「%s」：没有 bigram 命中的档案（BM25 score > 0 才入榜）。" % query
		return
	var lines: Array = []
	for i in ranked.size():
		var entry: Dictionary = ranked[i]
		var is_answer: bool = result["answer"] != null and str(entry["id"]) == str((result["answer"] as Dictionary)["id"])
		lines.append("%d. 【%s】%s（score %.3f）%s\n   %s" % [
			i + 1, str(entry["title"]), str(entry["id"]), float(entry["score"]),
			" ← 进门条件答案" if is_answer else "", str(entry["contents"])])
	_query_result.text = "「%s」检索结果：\n%s" % [query, "\n".join(lines)]


func _run_dist() -> void:
	var first_worker := int(_worker_spin.value)
	var weighted := _weighted_check.button_pressed
	var result := ModernPractices.distributed_step(first_worker, weighted)
	var workers: Array = result["workers"]
	var w0: Dictionary = workers[0]
	var w1: Dictionary = workers[1]
	var correct := bool(result["correct"])
	_dist_label.text = "worker-0：%d 观测 · 均值 %.4f\nworker-1：%d 观测 · 均值 %.4f\n合并梯度：%s（%s）\n全局参考均值：%.4f · 更新后模型 w = %.4f\n判定：%s" % [
		int(w0["count"]), float(w0["mean"]),
		int(w1["count"]), float(w1["mean"]),
		"%.4f" % float(result["combined"]), "样本数加权 = 全局均值" if weighted else "简单平均（两 worker 等权）",
		float(result["reference"]), float(result["model"]),
		"✓ 与全局参考一致（无偏）" if correct else "✗ 与全局参考有偏差（分片不均衡时简单平均有偏）"]