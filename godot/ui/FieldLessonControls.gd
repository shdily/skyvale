class_name FieldLessonControls
extends Control
## 1:1 Godot port of `src/world/theater/FieldLessonControls.tsx`.
##
## The in-the-wild lesson dock used by mentors, field bosses and enemy
## encounters. It reuses the exact same chapter-spec table as `StationLessonControls`
## (`res://data/chapter_sim_specs.json`) so a field demonstration and a station
## demonstration always narrate the same four stages.
##
## Ports included:
##   FieldDock            → the titled shell with an 退出演示 button
##   ProjectionControls   → stage picker + play/pause that emits ExhibitState
##   MentorFieldLesson    → topic picker, takeaway line and guided trials
##   ExperimentReadings   → metric read-out list for a live experiment
##   EnemyQuestionLesson  → question, options, feedback and explanation
##
## The Hydra / Entropy probes (`runEntropyProbe`, `testHydraStepSize`, …) live in
## `src/world/learning/*`, outside the theater layer, so their numeric read-outs
## are injected through `set_readout()` rather than recomputed here.

const RESULT_CORRECT := "correct"
const RESULT_RETRY := "retry"

signal projection_state(state: Dictionary)
signal topic_selected(index: int)
signal close_requested()
signal trial_requested(node: Dictionary)
signal lesson_completed()
signal victory_claimed()

var dock_label: String = "原位演示"
var dock_title: String = ""
var dock_subtitle: String = ""
var experiment_mode := false
var reduced_motion := false

var chapter_id := ""
var stage := 0
var playing := true
var feedback := ""
var topics: Array = []
var topic_titles: Dictionary = {}
var active_topic := 0
var visited: Dictionary = {0: true}
var readout: Dictionary = {}
var question: Dictionary = {}
var pick := -1
var solved_explain := ""

var _title_label: Label = null
var _subtitle_label: Label = null
var _headline_label: Label = null
var _stage_box: HBoxContainer = null
var _topic_box: HBoxContainer = null
var _takeaway_label: Label = null
var _trial_box: VBoxContainer = null
var _readout_box: VBoxContainer = null
var _question_box: VBoxContainer = null
var _status_label: Label = null
var _play_button: Button = null
var _action_label: Label = null


func _ready() -> void:
	playing = not reduced_motion
	custom_minimum_size = Vector2(320, 200)
	_build_dock()
	_refresh()


# ==============================================================================
# Static state builders — ports of the two projection hooks
# ==============================================================================


## `useEffect` in `ProjectionControls` — pushes the current stage as ExhibitState.
static func build_projection_state(
	target_chapter: String,
	target_stage: int,
	is_playing: bool,
	current_feedback: String,
	is_reduced: bool
) -> Dictionary:
	var spec := StationLessonControls.spec_for(target_chapter)
	var param_a := float((spec.get("param_a", {}) as Dictionary).get("default_val", 0.0))
	var param_b_dict: Dictionary = spec.get("param_b", {}) as Dictionary
	var state := {
		"chapter_id": target_chapter,
		"stage_idx": target_stage,
		"param_a": param_a,
		"param_b": float(param_b_dict.get("default_val", 0.0)),
		"toggle_on": false,
		"playing": is_playing and not is_reduced,
		"revision": target_stage,
		"result": current_feedback,
	}
	for key_v in StationLessonControls.stage_parameters(target_chapter, target_stage).keys():
		state[key_v] = StationLessonControls.stage_parameters(target_chapter, target_stage)[key_v]
	return state


## `useExperimentProjection` — the experiment variant carries a live read-out.
static func build_experiment_projection(
	target_chapter: String,
	target_stage: int,
	title: String,
	current_readout: Dictionary,
	revision: int,
	is_reduced: bool
) -> Dictionary:
	var has_readout := not current_readout.is_empty()
	var result := ""
	if has_readout:
		result = RESULT_CORRECT if bool(current_readout.get("passed", false)) else RESULT_RETRY
	return {
		"chapter_id": target_chapter,
		"stage_idx": target_stage,
		"param_a": 0.0,
		"param_b": 0.0,
		"toggle_on": false,
		"playing": has_readout and not is_reduced,
		"revision": revision,
		"result": result,
		"experiment": {"title": title, "readout": current_readout},
	}


static func stage_headline(chapter: String, index: int) -> String:
	return StationLessonControls.stage_headline(chapter, index)


static func stage_count(chapter: String) -> int:
	return StationLessonControls.stage_count(chapter)


# ==============================================================================
# Public control surface
# ==============================================================================


func set_dock(title: String, subtitle: String, label: String, is_experiment := false) -> void:
	dock_title = title
	dock_subtitle = subtitle
	dock_label = label
	experiment_mode = is_experiment
	if _title_label != null:
		_title_label.text = title
		_subtitle_label.text = subtitle
		_subtitle_label.visible = not subtitle.is_empty()


func set_chapter(next_chapter: String) -> void:
	chapter_id = next_chapter
	stage = 0
	_refresh()


func set_topics(chapters: Array, titles: Dictionary) -> void:
	topics = chapters
	topic_titles = titles
	active_topic = 0
	visited = {0: true}
	_refresh()


## `selectTopic(index)` — returns the newly active topic index.
func select_topic(index: int) -> int:
	if index < 0 or index >= topics.size():
		return active_topic
	active_topic = index
	visited[index] = true
	topic_selected.emit(index)
	_refresh()
	return active_topic


## `nextTopic` — first chapter not yet visited, or -1 when all were seen.
func next_topic() -> int:
	for i in range(topics.size()):
		if not visited.has(i):
			return i
	return -1


func all_topics_visited() -> bool:
	return next_topic() < 0


func set_takeaway(text: String) -> void:
	if _takeaway_label != null:
		_takeaway_label.text = text
		_takeaway_label.visible = not text.is_empty()


func set_readout(next_readout: Dictionary) -> void:
	readout = next_readout
	_refresh()


func set_trial_nodes(nodes: Array) -> void:
	if _trial_box == null:
		return
	for child in _trial_box.get_children():
		_trial_box.remove_child(child)
		child.queue_free()
	for node_v in nodes:
		var node: Dictionary = node_v as Dictionary
		var locked := bool(node.get("locked", false))
		var button := UiStyleBuilder.make_amber_pill_button(
			"%s%s" % [str(node.get("title", "")), " · 待完成前置" if locked else ""], Vector2(0, 36))
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		button.alignment = HORIZONTAL_ALIGNMENT_LEFT
		button.disabled = locked
		button.pressed.connect(_on_trial_pressed.bind(node))
		_trial_box.add_child(button)


## `EnemyQuestionLesson` payload: `{question, options, correct, explanation}`.
func set_question(next_question: Dictionary) -> void:
	question = next_question
	pick = -1
	solved_explain = ""
	feedback = ""
	_refresh()


func answer(index: int) -> void:
	if not question.is_empty() and str(feedback) == RESULT_CORRECT:
		return
	pick = index
	var correct := index == int(question.get("correct", -1))
	feedback = RESULT_CORRECT if correct else RESULT_RETRY
	if correct:
		solved_explain = str(question.get("explanation", ""))
		victory_claimed.emit()
	_refresh()


## `advance()` — close when done, complete when every topic was seen, else move on.
func advance(completed: bool) -> void:
	if completed:
		close_requested.emit()
	elif all_topics_visited():
		lesson_completed.emit()
	else:
		select_topic(next_topic())


func set_reduced_motion(value: bool) -> void:
	reduced_motion = value
	if reduced_motion:
		playing = false
	_refresh()


# ==============================================================================
# UI
# ==============================================================================


func _build_dock() -> void:
	var backdrop := UiStyleBuilder.make_amber_backdrop()
	backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(backdrop)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 16)
	margin.add_theme_constant_override("margin_right", 16)
	margin.add_theme_constant_override("margin_top", 14)
	margin.add_theme_constant_override("margin_bottom", 14)
	add_child(margin)

	var sheet := PanelContainer.new()
	sheet.add_theme_stylebox_override("panel",
		UiStyleBuilder.make_amber_modal_style() if experiment_mode else UiStyleBuilder.make_amber_inlay_style())
	margin.add_child(sheet)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 10)
	sheet.add_child(root)

	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 10)
	root.add_child(header)

	var titles := VBoxContainer.new()
	titles.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header.add_child(titles)
	_title_label = UiStyleBuilder.make_title_label(dock_title, 19)
	titles.add_child(_title_label)
	_subtitle_label = UiStyleBuilder.make_body_label(dock_subtitle, 12, UiStyleBuilder.COL_MUTED)
	_subtitle_label.visible = not dock_subtitle.is_empty()
	titles.add_child(_subtitle_label)

	var close_button := UiStyleBuilder.make_close_button("退出演示")
	close_button.pressed.connect(func() -> void: close_requested.emit())
	header.add_child(close_button)

	root.add_child(UiStyleBuilder.make_amber_divider())

	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	root.add_child(scroll)

	var body := VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 10)
	scroll.add_child(body)

	# ProjectionControls
	_headline_label = UiStyleBuilder.make_body_label("", 14, UiStyleBuilder.COL_CREAM)
	_headline_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	body.add_child(_headline_label)

	_stage_box = HBoxContainer.new()
	_stage_box.add_theme_constant_override("separation", 6)
	body.add_child(_stage_box)

	# MentorFieldLesson topics
	_topic_box = HBoxContainer.new()
	_topic_box.add_theme_constant_override("separation", 6)
	body.add_child(_topic_box)

	_takeaway_label = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	_takeaway_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_takeaway_label.visible = false
	body.add_child(_takeaway_label)

	_trial_box = VBoxContainer.new()
	_trial_box.add_theme_constant_override("separation", 6)
	body.add_child(_trial_box)

	_readout_box = VBoxContainer.new()
	_readout_box.add_theme_constant_override("separation", 4)
	body.add_child(_readout_box)

	_question_box = VBoxContainer.new()
	_question_box.add_theme_constant_override("separation", 6)
	_question_box.visible = false
	body.add_child(_question_box)

	_status_label = UiStyleBuilder.make_body_label("", 13, UiStyleBuilder.COL_EMERALD)
	_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	body.add_child(_status_label)

	_action_label = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_MUTED)
	body.add_child(_action_label)


func _clear(container: Container) -> void:
	for child in container.get_children():
		container.remove_child(child)
		child.queue_free()


func _refresh() -> void:
	if _stage_box == null:
		return
	stage = clampi(stage, 0, maxi(0, stage_count(chapter_id) - 1))
	_headline_label.text = StationLessonControls.stage_headline(chapter_id, stage)

	_clear(_stage_box)
	for i in range(stage_count(chapter_id)):
		var button := UiStyleBuilder.make_amber_pill_button(
			StationLessonControls.strip_stage_glyph(
				StationLessonControls.stage_label(chapter_id, i)), Vector2(0, 34))
		button.toggle_mode = true
		button.button_pressed = i == stage
		button.pressed.connect(_on_stage_pressed.bind(i))
		_stage_box.add_child(button)
	_play_button = UiStyleBuilder.make_amber_pill_button("暂停" if playing else "播放", Vector2(0, 34))
	_play_button.pressed.connect(_on_play_pressed)
	_stage_box.add_child(_play_button)

	_clear(_topic_box)
	for i in range(topics.size()):
		var chapter := str(topics[i])
		var button := UiStyleBuilder.make_amber_pill_button(
			"%s · %s" % [chapter, str(topic_titles.get(chapter, chapter))], Vector2(0, 34))
		button.toggle_mode = true
		button.button_pressed = i == active_topic
		button.pressed.connect(_on_topic_pressed.bind(i))
		_topic_box.add_child(button)
	_topic_box.visible = not topics.is_empty()

	_refresh_readout()
	_refresh_question()

	if not topics.is_empty():
		_action_label.text = "授业已完成 · 可重看 %d 个主题" % topics.size() \
			if visited.size() >= topics.size() \
			else "还有 %d 个主题未讲" % (topics.size() - visited.size())
	else:
		_action_label.text = ""


func _refresh_readout() -> void:
	_clear(_readout_box)
	if readout.is_empty():
		_readout_box.visible = false
		return
	_readout_box.visible = true
	var metrics: Array = readout.get("metrics", []) as Array
	for metric_v in metrics:
		var metric: Dictionary = metric_v as Dictionary
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 8)
		_readout_box.add_child(row)
		var key := UiStyleBuilder.make_body_label(str(metric.get("label", "")), 12, UiStyleBuilder.COL_SUBTEXT)
		key.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(key)
		var value := UiStyleBuilder.make_body_label(str(metric.get("value", "")), 12, UiStyleBuilder.COL_AMBER_BRIGHT)
		row.add_child(value)


func _refresh_question() -> void:
	_clear(_question_box)
	_question_box.visible = not question.is_empty()
	if question.is_empty():
		return
	var prompt := UiStyleBuilder.make_body_label(str(question.get("question", "")), 14, UiStyleBuilder.COL_CREAM)
	prompt.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_question_box.add_child(prompt)
	var options: Array = question.get("options", []) as Array
	for i in range(options.size()):
		var button := UiStyleBuilder.make_amber_pill_button(str(options[i]), Vector2(0, 38))
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		button.alignment = HORIZONTAL_ALIGNMENT_LEFT
		button.disabled = str(feedback) == RESULT_CORRECT
		if pick == i:
			button.add_theme_stylebox_override("normal", UiStyleBuilder.make_button_style(
				UiStyleBuilder.COL_EMERALD if str(feedback) == RESULT_CORRECT else UiStyleBuilder.COL_CORAL))
		button.pressed.connect(_on_answer_pressed.bind(i))
		_question_box.add_child(button)
	if str(feedback) == RESULT_CORRECT:
		_status_label.text = "✓ " + solved_explain
		_status_label.add_theme_color_override("font_color", UiStyleBuilder.COL_EMERALD)
	elif str(feedback) == RESULT_RETRY:
		_status_label.text = "请再试一次"
		_status_label.add_theme_color_override("font_color", UiStyleBuilder.COL_CORAL)
	else:
		_status_label.text = ""


func _on_stage_pressed(index: int) -> void:
	stage = index
	_emit_projection()
	_refresh()


func _on_topic_pressed(index: int) -> void:
	select_topic(index)


func _on_play_pressed() -> void:
	playing = not playing
	_emit_projection()
	_refresh()


func _on_answer_pressed(index: int) -> void:
	answer(index)


func _emit_projection() -> void:
	projection_state.emit(current_projection_state())


func _on_trial_pressed(node: Dictionary) -> void:
	trial_requested.emit(node)


## The ExhibitState currently described by this dock (public for the renderer).
func current_projection_state() -> Dictionary:
	return build_projection_state(chapter_id, stage, playing, feedback, reduced_motion)