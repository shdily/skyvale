class_name ForgettingLabPanel
extends VBoxContainer
## 灾难性遗忘试炼台 —— 对应 Three.js 源 src/world/learning/ForgettingTrialView.tsx
## 与 src/train/diagnosticPractice.ts（经 train/forgettingTrial.ts 收编）。
## 接通内核：ForgettingTrial.gd（forgettingTrial.ts 三阶段会话状态机 +
## diagnose_training 六种训练故障诊断曲线；内部调用 MnistPipeline 与
## NnTrainer.TransparencyTrainer、AppliedExperiments.Lcg）。
##
## 三阶段：pretrain-A（数字 0-4）→ witness-B（只学 5-9，目击遗忘）→
## intervene（control / freeze / replay / anchor 四种干预对照）。
## 会话为同步状态机，本台用异步分帧 advance 驱动，避免阻塞 UI。

const TRIAL_HIDDEN := 16 # 内核平台追加点：缩小网络宽度以提速（缺省 128）
const STRATEGY_KEYS: Array = ["control", "freeze", "replay", "anchor"]
const STRATEGY_LABELS: Dictionary = {
	"control": "对照（不干预）", "freeze": "冻结骨干", "replay": "回放 A", "anchor": "锚定（EWC）",
}

var _data: Dictionary = {}
var _session: ForgettingTrial.ForgettingTrialSession = null
var _busy := false

var _phase_label: Label = null
var _progress_bar: ProgressBar = null
var _pretrain_button: Button = null
var _witness_button: Button = null
var _strategy_option: OptionButton = null
var _lambda_slider: HSlider = null
var _intervene_button: Button = null
var _results_label: Label = null
var _canvas: LabKernelCanvas = null
var _diagnosis_option: OptionButton = null
var _treat_check: CheckButton = null
var _evidence_label: Label = null
var _status_label: Label = null


func _ready() -> void:
	_build()
	_data = MnistPipeline.load_mnist_lite()
	if int(_data.get("train", {}).get("count", 0)) == 0:
		_status_label.text = "数据文件缺失：res://data/mnist_lite.json"
		_pretrain_button.disabled = true
		_witness_button.disabled = true
		_intervene_button.disabled = true
		return
	_show_diagnosis() # 首屏先展示一条便宜的诊断曲线（rate）


func _build() -> void:
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 8)

	var title_row := HBoxContainer.new()
	add_child(title_row)
	var title := UiStyleBuilder.make_title_label("遗忘试炼 · 持续学习三阶段", 17, UiStyleBuilder.COL_CREAM)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_row.add_child(title)
	var provenance := UiStyleBuilder.make_body_label(
		"内核：ForgettingTrial.gd（forgettingTrial.ts + diagnosticPractice.ts 移植）", 11, UiStyleBuilder.COL_MUTED)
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

	_results_label = UiStyleBuilder.make_body_label("干预对照表：—", 12, UiStyleBuilder.COL_SUBTEXT)
	_results_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	left.add_child(_results_label)

	var right := VBoxContainer.new()
	right.add_theme_constant_override("separation", 6)
	right.custom_minimum_size = Vector2(320, 0)
	body.add_child(right)

	_phase_label = UiStyleBuilder.make_body_label("阶段：pretrain-A（尚未开始）", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_phase_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(_phase_label)

	_progress_bar = ProgressBar.new()
	_progress_bar.min_value = 0.0
	_progress_bar.max_value = 1.0
	_progress_bar.step = 0.01
	_progress_bar.show_percentage = false
	_progress_bar.custom_minimum_size = Vector2(0, 14)
	_progress_bar.add_theme_stylebox_override("background", UiStyleBuilder.make_amber_sunken_style())
	var fill := UiStyleBuilder.make_amber_inlay_style(6, 6, 2)
	_progress_bar.add_theme_stylebox_override("fill", fill)
	right.add_child(_progress_bar)

	_pretrain_button = _make_button("① 预训练 A（数字 0-4）", _on_pretrain)
	right.add_child(_pretrain_button)
	_witness_button = _make_button("② 目击遗忘（只学 5-9，不干预）", _on_witness)
	_witness_button.disabled = true
	right.add_child(_witness_button)

	_strategy_option = OptionButton.new()
	for key_v in STRATEGY_KEYS:
		_strategy_option.add_item(str(STRATEGY_LABELS.get(str(key_v), str(key_v))))
	_strategy_option.select(3) # anchor
	right.add_child(_make_row("③ 干预策略", _strategy_option))

	_lambda_slider = HSlider.new()
	_lambda_slider.min_value = 0.05
	_lambda_slider.max_value = 1.0
	_lambda_slider.step = 0.05
	_lambda_slider.value = 0.3
	_lambda_slider.custom_minimum_size = Vector2(180, 18)
	right.add_child(_make_row("锚定 λ", _lambda_slider))

	_intervene_button = _make_button("开始干预续训", _on_intervene)
	_intervene_button.disabled = true
	right.add_child(_intervene_button)

	_status_label = UiStyleBuilder.make_body_label("—", 12, UiStyleBuilder.COL_TEAL)
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(_status_label)

	right.add_child(UiStyleBuilder.make_body_label("诊断练习（diagnosticPractice.ts · 六种训练故障）", 12, UiStyleBuilder.COL_MUTED))
	_diagnosis_option = OptionButton.new()
	for diag_v in ForgettingTrial.DIAGNOSES:
		_diagnosis_option.add_item(str((diag_v as Dictionary)["name"]))
	right.add_child(_make_row("故障类型", _diagnosis_option))
	_treat_check = CheckButton.new()
	_treat_check.text = "显示对照（已治疗）曲线"
	_treat_check.button_pressed = true # 未治疗曲线（如 lr 发散）指数爆炸会压平画布，默认先看可收敛的对照
	_treat_check.add_theme_font_size_override("font_size", 12)
	right.add_child(_treat_check)
	right.add_child(_make_button("生成诊断曲线", _show_diagnosis))
	_evidence_label = UiStyleBuilder.make_body_label("—", 11, UiStyleBuilder.COL_SUBTEXT)
	_evidence_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	right.add_child(_evidence_label)


func _make_row(label_text: String, control: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	var lbl := UiStyleBuilder.make_body_label(label_text, 12, UiStyleBuilder.COL_MUTED)
	lbl.custom_minimum_size = Vector2(72, 0)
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


func _ensure_session() -> bool:
	if _session != null:
		return true
	if int(_data.get("train", {}).get("count", 0)) == 0:
		return false
	_session = ForgettingTrial.ForgettingTrialSession.new(_data, 42, TRIAL_HIDDEN)
	_status_label.text = "会话已建立：hidden=%d · batch=%d · A/B 各 5 个数字。" % [TRIAL_HIDDEN, ForgettingTrial.BATCH_SIZE]
	_refresh_session_ui()
	return true


func _on_pretrain() -> void:
	if _busy or not _ensure_session():
		return
	await _advance_to_done("预训练 A：120 步（每 20 步采样 accA/accB）…")


func _on_witness() -> void:
	if _busy or _session == null:
		return
	_session.start_witness()
	if _session.phase != "witness-B":
		_status_label.text = "内核守卫：须先完成预训练 A 才能目击。"
		return
	await _advance_to_done("目击遗忘：只学数字 5-9（每 epoch 采样）…")


func _on_intervene() -> void:
	if _busy or _session == null:
		return
	var strategy := str(STRATEGY_KEYS[clampi(_strategy_option.selected, 0, STRATEGY_KEYS.size() - 1)])
	_session.start_strategy(strategy, float(_lambda_slider.value))
	if _session.phase != "intervene":
		_status_label.text = "内核守卫：须先完成预训练 A 才能干预。"
		return
	await _advance_to_done("干预续训（%s）…" % str(STRATEGY_LABELS.get(strategy, strategy)))


func _advance_to_done(message: String) -> void:
	_busy = true
	_pretrain_button.disabled = true
	_witness_button.disabled = true
	_intervene_button.disabled = true
	_status_label.text = message
	while _session != null and not _session.done():
		if not is_inside_tree():
			break
		_session.advance(6)
		_refresh_session_ui()
		await get_tree().process_frame
	_refresh_session_ui()
	_busy = false
	_pretrain_button.disabled = false
	_witness_button.disabled = _session == null or _session.phase != "pretrain-A"
	_intervene_button.disabled = _session == null or _session.phase == "pretrain-A" or not _session.done()
	if _session != null and _session.phase != "pretrain-A":
		_witness_button.disabled = true # 目击只能一次（内核守卫 phase == pretrain-A）
	_status_label.text = "阶段完成：%s · 查看对照表与曲线。" % str(_session.phase) if _session != null else "—"


func _refresh_session_ui() -> void:
	if _session == null:
		return
	var phase_names: Dictionary = {"pretrain-A": "① 预训练 A", "witness-B": "② 目击遗忘", "intervene": "③ 干预续训"}
	_phase_label.text = "阶段：%s · 步 %d / %d（%d%%）" % [
		str(phase_names.get(_session.phase, _session.phase)), _session.count, _session.limit(),
		int(round(_session.progress() * 100.0))]
	_progress_bar.value = clampf(_session.progress(), 0.0, 1.0)

	var pts_a: Array = []
	var pts_b: Array = []
	var max_x := 1.0
	for i in _session.history.size():
		var point: Dictionary = _session.history[i]
		pts_a.append(Vector2(float(i), float(point["accA"])))
		pts_b.append(Vector2(float(i), float(point["accB"])))
		max_x = maxi(max_x, float(i))
	_canvas.set_curves([
		{"name": "accA", "pts": pts_a, "color": UiStyleBuilder.COL_AMBER},
		{"name": "accB", "pts": pts_b, "color": UiStyleBuilder.COL_TEAL},
	], Rect2(0.0, 0.0, max_x, 1.0))
	_canvas.caption = "accA（琥珀）/ accB（青）随采样序列 · 横轴 = 采样序号（跨阶段重置）"

	var lines: Array = ["干预对照表（遗忘量 Δ = 干预前 accA − 干预后 accA）："]
	if (_session.results as Array).is_empty():
		lines.append("  （完成一次续训后生成）")
	for rep_v in _session.results:
		var rep: Dictionary = rep_v
		lines.append("  %s：accA %.1f%% → %.1f%%（Δ %.1f%%）· accB %.1f%%" % [
			str(STRATEGY_LABELS.get(str(rep["strategy"]), str(rep["strategy"]))),
			float(rep["accBefore"]) * 100.0, float(rep["accAfter"]) * 100.0,
			float(rep["delta"]) * 100.0, float(rep["accB"]) * 100.0])
	_results_label.text = "\n".join(lines)


func _show_diagnosis() -> void:
	var kind := str((ForgettingTrial.DIAGNOSES[clampi(_diagnosis_option.selected, 0, ForgettingTrial.DIAGNOSES.size() - 1)] as Dictionary)["id"])
	var treat := _treat_check.button_pressed
	var result := ForgettingTrial.diagnose_training(kind, treat)
	var train_pts: Array = []
	var val_pts: Array = []
	var max_x := 1.0
	for i in (result["train"] as Array).size():
		train_pts.append(Vector2(float(i), float((result["train"] as Array)[i])))
		max_x = maxi(max_x, float(i))
	for i in (result["validation"] as Array).size():
		val_pts.append(Vector2(float(i), float((result["validation"] as Array)[i])))
	_canvas.set_curves([
		{"name": "train", "pts": train_pts, "color": UiStyleBuilder.COL_AMBER},
		{"name": "validation", "pts": val_pts, "color": UiStyleBuilder.COL_TEAL},
	], Rect2(0.0, 0.0, max_x, 1.0))
	_canvas.caption = "%s · %s（琥珀=训练 青=验证）" % [str(result["title"]), "对照" if treat else "病征"]
	_evidence_label.text = str(result["evidence"])
	_status_label.text = "诊断曲线：%s。" % str((ForgettingTrial.DIAGNOSES[clampi(_diagnosis_option.selected, 0, ForgettingTrial.DIAGNOSES.size() - 1)] as Dictionary)["remedy"])