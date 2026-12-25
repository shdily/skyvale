class_name BpeLabPanel
extends VBoxContainer
## BPE 分词实验台 —— 对应 Three.js 源 src/features/lab/BpeLab.tsx。
## 接通内核：BpeTokenizer.gd ← bpe.ts（rasbt/LLMs-from-scratch ch02 贪心合并语义）。
##
## 知识口径（与内核头注一致）：本台为【经典字符级 BPE】教学实现；
## GPT 系列用 byte-level BPE（GPT-2, Radford et al. 2019），差异在 UI 明确标注。

const DEFAULT_MERGES := 8

var _corpus_result: Dictionary = {}
var _step_cursor := 0
var _merge_slider: HSlider = null
var _step_label: Label = null
var _rule_label: Label = null
var _words_box: HFlowContainer = null
var _merge_list: VBoxContainer = null
var _compression_label: Label = null
var _encode_input: LineEdit = null
var _encode_output: Label = null


func _ready() -> void:
	_build()
	_train()


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 8)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("BPE 分词 · 贪心合并逐步演示", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：BpeTokenizer.gd（bpe.ts 移植 · LLMs-from-scratch ch02 语义）", 11, UiStyleBuilder.COL_MUTED)
	title_row.add_child(provenance)

	var split := HBoxContainer.new()
	split.add_theme_constant_override("separation", 10)
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(split)

	# 左：语料 + 当前步词形
	var left := VBoxContainer.new()
	left.add_theme_constant_override("separation", 6)
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.add_child(left)

	left.add_child(UiStyleBuilder.make_body_label("教学语料（刻意重复，让合并讲出故事）", 12, UiStyleBuilder.COL_MUTED))
	var corpus_label := UiStyleBuilder.make_body_label(BpeTokenizer.DEMO_CORPUS, 14, UiStyleBuilder.COL_SUBTEXT)
	corpus_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var corpus_panel := PanelContainer.new()
	corpus_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style())
	corpus_panel.add_child(corpus_label)
	left.add_child(corpus_panel)

	left.add_child(UiStyleBuilder.make_body_label("当前语料状态（被本次合并触碰的词高亮）", 12, UiStyleBuilder.COL_MUTED))
	var words_panel := PanelContainer.new()
	words_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style())
	words_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	words_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_words_box = HFlowContainer.new()
	_words_box.add_theme_constant_override("separation", 4)
	words_panel.add_child(_words_box)
	left.add_child(words_panel)

	_step_label = UiStyleBuilder.make_body_label("步 0 / —", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	left.add_child(_step_label)
	var nav_row := HBoxContainer.new()
	nav_row.add_theme_constant_override("separation", 6)
	nav_row.add_child(_make_button("◀ 上一步", _prev_step))
	nav_row.add_child(_make_button("下一步 ▶", _next_step))
	left.add_child(nav_row)

	# 右：控制 + 规则 + 编码
	var right := VBoxContainer.new()
	right.add_theme_constant_override("separation", 6)
	right.custom_minimum_size = Vector2(330, 0)
	split.add_child(right)

	_merge_slider = HSlider.new()
	_merge_slider.min_value = 1
	_merge_slider.max_value = 14
	_merge_slider.step = 1
	_merge_slider.value = DEFAULT_MERGES
	_merge_slider.custom_minimum_size = Vector2(180, 18)
	var merge_row := HBoxContainer.new()
	merge_row.add_theme_constant_override("separation", 6)
	var merge_lbl := UiStyleBuilder.make_body_label("合并次数", 12, UiStyleBuilder.COL_MUTED)
	merge_lbl.custom_minimum_size = Vector2(66, 0)
	merge_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	merge_row.add_child(merge_lbl)
	_merge_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	merge_row.add_child(_merge_slider)
	right.add_child(merge_row)

	right.add_child(_make_button("训练 BPE（贪心合并）", _train))

	_rule_label = UiStyleBuilder.make_body_label("本次合并：—", 13, UiStyleBuilder.COL_TEAL)
	_rule_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var rule_panel := PanelContainer.new()
	rule_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style())
	rule_panel.add_child(_rule_label)
	right.add_child(rule_panel)

	right.add_child(UiStyleBuilder.make_body_label("合并规则表（按训练顺序）", 12, UiStyleBuilder.COL_MUTED))
	var merge_scroll := ScrollContainer.new()
	merge_scroll.custom_minimum_size = Vector2(0, 150)
	merge_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	var merge_inlay := PanelContainer.new()
	merge_inlay.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_sunken_style())
	merge_inlay.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	merge_scroll.add_child(merge_inlay)
	_merge_list = VBoxContainer.new()
	_merge_list.add_theme_constant_override("separation", 2)
	merge_inlay.add_child(_merge_list)
	right.add_child(merge_scroll)

	_compression_label = UiStyleBuilder.make_body_label("压缩比：—", 12, UiStyleBuilder.COL_SUBTEXT)
	_compression_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(_compression_label)

	right.add_child(UiStyleBuilder.make_body_label("用学到的合并规则编码新文本", 12, UiStyleBuilder.COL_MUTED))
	_encode_input = LineEdit.new()
	_encode_input.placeholder_text = "输入英文句子，如 the dog sat."
	_encode_input.add_theme_font_size_override("font_size", 13)
	right.add_child(_encode_input)
	right.add_child(_make_button("编码", _on_encode))
	_encode_output = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_AMBER_BRIGHT)
	_encode_output.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(_encode_output)

	var note := UiStyleBuilder.make_body_label(
		"口径说明：经典字符级 BPE（Sennrich et al. 2016）；GPT 系列使用 byte-level 变体（GPT-2, Radford et al. 2019），本台不冒充 GPT-2 分词器。",
		11, UiStyleBuilder.COL_MUTED)
	note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(note)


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


func _train() -> void:
	var merges := int(_merge_slider.value)
	_corpus_result = BpeTokenizer.bpe_train(BpeTokenizer.DEMO_CORPUS, merges)
	_step_cursor = 0
	var steps: Array = _corpus_result["steps"]
	if not steps.is_empty():
		_step_cursor = steps.size() - 1
	_refresh()


func _prev_step() -> void:
	if _step_cursor > 0:
		_step_cursor -= 1
		_refresh()


func _next_step() -> void:
	var steps: Array = _corpus_result.get("steps", [])
	if _step_cursor < steps.size() - 1:
		_step_cursor += 1
		_refresh()


func _words_at(cursor: int) -> Array:
	# cursor=0 → 初始词形；cursor=k → 第 k 次合并后的词形。
	var steps: Array = _corpus_result.get("steps", [])
	if cursor <= 0 or steps.is_empty():
		return _corpus_result.get("initialWords", [])
	return (steps[clampi(cursor - 1, 0, steps.size() - 1)] as Dictionary)["words"]


func _touched_at(cursor: int) -> Array:
	var steps: Array = _corpus_result.get("steps", [])
	if cursor <= 0 or steps.is_empty():
		return []
	return (steps[clampi(cursor - 1, 0, steps.size() - 1)] as Dictionary)["touched"]


func _refresh() -> void:
	var steps: Array = _corpus_result.get("steps", [])
	var words := _words_at(_step_cursor)
	var touched: Dictionary = {}
	for idx_v in _touched_at(_step_cursor):
		touched[int(idx_v)] = true

	for child_v in _words_box.get_children():
		(child_v as Node).free()
	for i in words.size():
		var word: Dictionary = words[i]
		var tokens: Array = word["tokens"]
		var is_touched: bool = touched.has(i)
		var token_label := UiStyleBuilder.make_body_label(
			"·".join(PackedStringArray(tokens)), 14,
			UiStyleBuilder.COL_AMBER_BRIGHT if is_touched else UiStyleBuilder.COL_CREAM)
		var chip := PanelContainer.new()
		chip.add_theme_stylebox_override("panel", UiStyleBuilder.make_amber_inlay_style(8, 8, 3))
		chip.add_child(token_label)
		_words_box.add_child(chip)

	_step_label.text = "步 %d / %d" % [_step_cursor, steps.size()]
	if steps.is_empty():
		_rule_label.text = "没有频次 ≥2 的词对可合并——语料太短或合并次数太多，BPE 提前结束。"
	else:
		var step: Dictionary = steps[clampi(_step_cursor, 0, steps.size() - 1)]
		var pair: Array = step["pair"]
		_rule_label.text = "本次合并：「%s」+「%s」→ 「%s」（频次 ×%d，触碰 %d 个词）" % [
			str(pair[0]), str(pair[1]), str(step["merged"]), int(step["freq"]), (step["touched"] as Array).size()]

	for child_v in _merge_list.get_children():
		(child_v as Node).free()
	for i in steps.size():
		var step: Dictionary = steps[i]
		var pair: Array = step["pair"]
		var is_current := i == _step_cursor
		var item := UiStyleBuilder.make_body_label(
			"%d. %s+%s → %s（×%d）" % [i + 1, str(pair[0]), str(pair[1]), str(step["merged"]), int(step["freq"])],
			12, UiStyleBuilder.COL_AMBER_BRIGHT if is_current else UiStyleBuilder.COL_SUBTEXT)
		_merge_list.add_child(item)

	var ratio := BpeTokenizer.compression_ratio(_corpus_result)
	_compression_label.text = "压缩比：%d token → %d token（词表 %d 项）" % [
		int(ratio["before"]), int(ratio["after"]), (_corpus_result.get("vocab", []) as Array).size()]


func _on_encode() -> void:
	var steps: Array = _corpus_result.get("steps", [])
	if steps.is_empty():
		_encode_output.text = "先训练出至少一条合并规则。"
		return
	var encoded := BpeTokenizer.bpe_encode(_encode_input.text, steps)
	var parts: Array = []
	for tokens_v in encoded:
		parts.append("·".join(PackedStringArray(tokens_v)))
	_encode_output.text = "分词结果：%s" % (" | ".join(PackedStringArray(parts))) if not parts.is_empty() else "（未识别出词）"