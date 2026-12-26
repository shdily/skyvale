class_name WorldSaveControlsPanel
extends Control
## Ported from src/world/ui/WorldSaveControls.tsx (69 lines) — the save backup
## section: export the current snapshot to a user file, pick a candidate save
## from user:// and overwrite the live progress with it. All I/O goes through
## SaveManager so headless tests can exercise the same paths.

signal closed()
signal save_exported(path: String)
signal save_restored(path: String)

const EXPORT_PATH := "user://qinglan_save_export.json"

# ----------------------------------------------------------------------------
# Static pure logic (headless-testable)
# ----------------------------------------------------------------------------

static func list_save_candidates() -> Array[String]:
	## Scan user:// for save-like JSON files (main, backup and exports).
	var out: Array[String] = []
	var dir := DirAccess.open("user://")
	if dir == null:
		return out
	dir.list_dir_begin()
	var entry := dir.get_next()
	while entry != "":
		if not dir.current_is_dir() and entry.get_extension() == "json" and (
			entry.contains("qinglan") or entry.contains("save")
		):
			out.append(entry)
		entry = dir.get_next()
	dir.list_dir_end()
	out.sort()
	return out


static func candidate_display_name(file_name: String) -> String:
	if file_name == SaveManager.SAVE_PATH.get_file():
		return "%s（当前进度）" % file_name
	if file_name.ends_with(".bak.json"):
		return "%s（自动备份）" % file_name.get_basename().trim_suffix(".bak")
	return file_name


static func export_status(ok: bool) -> String:
	return "存档已导出。" if ok else "导出失败，请重试。"


static func restore_status(ok: bool, error_text: String = "") -> String:
	if ok:
		return "存档已恢复，进度已覆盖。"
	return error_text if error_text != "" else "导入失败，请重试。"


# ----------------------------------------------------------------------------
# Instance
# ----------------------------------------------------------------------------

var _candidate := ""
var _status := ""

var _panel: PanelContainer
var _candidate_row: HBoxContainer
var _candidate_option: OptionButton
var _restore_btn: Button
var _cancel_btn: Button
var _status_lbl: Label


func _ready() -> void:
	name = "WorldSaveControlsPanel"
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyleBuilder.build_theme()
	visible = false
	_build_ui()


func _build_ui() -> void:
	add_child(UiStyleBuilder.make_amber_backdrop())
	var anchor := CenterContainer.new()
	anchor.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(anchor)

	_panel = PanelContainer.new()
	_panel.custom_minimum_size = Vector2(380.0, 0.0)
	_panel.add_theme_stylebox_override("panel", UiStyleBuilder.make_panel_style(
		UiStyleBuilder.COL_AMBER_GLASS, UiStyleBuilder.COL_AMBER_BORDER, 16, 1, 16, 12))
	anchor.add_child(_panel)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	_panel.add_child(v)

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 10)
	v.add_child(head)
	head.add_child(UiStyleBuilder.make_title_label("存档备份", 15))
	var hspacer := Control.new()
	hspacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(hspacer)
	var close_btn := UiStyleBuilder.make_circle_close_button(30.0)
	close_btn.pressed.connect(hide_section)
	head.add_child(close_btn)

	var btn_row := HBoxContainer.new()
	btn_row.add_theme_constant_override("separation", 10)
	v.add_child(btn_row)
	var export_btn := UiStyleBuilder.make_amber_pill_button("导出存档", Vector2(110, 38))
	export_btn.pressed.connect(_export_save)
	btn_row.add_child(export_btn)
	var pick_btn := UiStyleBuilder.make_amber_pill_button("选择存档", Vector2(110, 38))
	pick_btn.pressed.connect(_pick_candidate)
	btn_row.add_child(pick_btn)

	_candidate_row = HBoxContainer.new()
	_candidate_row.add_theme_constant_override("separation", 8)
	_candidate_row.visible = false
	v.add_child(_candidate_row)
	_candidate_option = OptionButton.new()
	_candidate_option.custom_minimum_size = Vector2(180.0, 36.0)
	_candidate_option.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_candidate_option.fit_to_longest_item = false
	_candidate_option.item_selected.connect(_select_candidate)
	_candidate_row.add_child(_candidate_option)

	var confirm_row := HBoxContainer.new()
	confirm_row.add_theme_constant_override("separation", 8)
	v.add_child(confirm_row)
	_restore_btn = UiStyleBuilder.make_amber_action_button("覆盖当前进度", Vector2(140, 40))
	_restore_btn.visible = false
	_restore_btn.pressed.connect(_restore_candidate)
	confirm_row.add_child(_restore_btn)
	_cancel_btn = UiStyleBuilder.make_amber_pill_button("取消", Vector2(80, 38))
	_cancel_btn.visible = false
	_cancel_btn.pressed.connect(_clear_selection)
	confirm_row.add_child(_cancel_btn)

	_status_lbl = UiStyleBuilder.make_body_label("", 12, UiStyleBuilder.COL_EMERALD)
	_status_lbl.visible = false
	v.add_child(_status_lbl)


func show_section() -> void:
	visible = true
	WorldState.ui_modal_open = true
	_clear_selection()


func hide_section() -> void:
	if not visible:
		return
	visible = false
	WorldState.ui_modal_open = false
	closed.emit()


func _clear_selection() -> void:
	_candidate = ""
	_candidate_row.visible = false
	_restore_btn.visible = false
	_cancel_btn.visible = false
	_status = ""
	_refresh_status()


func _export_save() -> void:
	_clear_selection()
	var ok := SaveManager.save_game(EXPORT_PATH)
	_status = export_status(ok)
	if ok:
		save_exported.emit(EXPORT_PATH)
	_refresh_status()


func _pick_candidate() -> void:
	_clear_selection()
	var candidates := list_save_candidates()
	if candidates.is_empty():
		_status = "user:// 下未找到存档文件。"
		_refresh_status()
		return
	_candidate_option.clear()
	for file_name in candidates:
		_candidate_option.add_item(candidate_display_name(file_name))
		_candidate_option.set_item_metadata(_candidate_option.item_count - 1, "user://" + file_name)
	_candidate_row.visible = true
	_restore_btn.visible = true
	_cancel_btn.visible = true
	_candidate_option.select(0)
	_select_candidate(0)


func _select_candidate(index: int) -> void:
	_candidate = str(_candidate_option.get_item_metadata(index))
	_status = "恢复将替换当前进度并重新进入世界。"
	_refresh_status()


func _restore_candidate() -> void:
	if _candidate == "":
		return
	var ok := SaveManager.restore_game(_candidate)
	if ok:
		var restored := _candidate
		_clear_selection()
		save_restored.emit(restored)
	_status = restore_status(ok)
	_refresh_status()


func _refresh_status() -> void:
	_status_lbl.visible = _status != ""
	_status_lbl.text = _status
	_status_lbl.add_theme_color_override(
		"font_color",
		UiStyleBuilder.COL_CORAL if _status.contains("失败") or _status.contains("未找到") else UiStyleBuilder.COL_EMERALD
	)
