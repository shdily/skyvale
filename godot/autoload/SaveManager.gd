extends Node
## A staged write keeps the last complete save readable if writing is interrupted.

const SAVE_PATH := "user://qinglan_save.json"
const BACKUP_PATH := "user://qinglan_save.bak.json"
var recovered_from_backup := false


func save_game(path: String = SAVE_PATH) -> bool:
	var payload: Dictionary = WorldState.to_save_dict()
	payload["saved_at_unix"] = int(Time.get_unix_time_from_system())
	return _store_snapshot(path, JSON.stringify(payload, "\t"), BACKUP_PATH if path == SAVE_PATH else "")


func load_game(path: String = SAVE_PATH) -> bool:
	return _load_snapshot(path, BACKUP_PATH if path == SAVE_PATH else "")


## Explicit imports must use exactly the selected file and survive a restart.
func restore_game(path: String) -> bool:
	var snapshot := _read_snapshot(path)
	if snapshot.is_empty():
		return false
	if path != SAVE_PATH and not _store_snapshot(SAVE_PATH, JSON.stringify(snapshot, "\t"), BACKUP_PATH):
		return false
	WorldState.apply_save_dict(snapshot)
	return true


func _load_snapshot(path: String, backup: String) -> bool:
	recovered_from_backup = false
	var snapshot := _read_snapshot(path)
	if snapshot.is_empty() and not backup.is_empty():
		snapshot = _read_snapshot(backup)
		recovered_from_backup = not snapshot.is_empty()
	if snapshot.is_empty():
		return false
	WorldState.apply_save_dict(snapshot)
	return true


func _read_snapshot(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {}
	var json := JSON.new()
	if json.parse(FileAccess.get_file_as_string(path)) != OK or not (json.data is Dictionary):
		return {}
	var data: Dictionary = json.data
	if not _valid_number(data.get("version")) or float(data.version) not in [1.0, 2.0]:
		return {}
	if not (data.get("companions_owned") is Dictionary):
		return {}
	for key in ["level", "xp", "shards", "max_shield", "cannon_damage", "time_of_day"]:
		if data.has(key) and not _valid_number(data[key]):
			return {}
	for key in ["companions_owned", "habitat_visits", "habitat_bond", "ship_upgrades", "hall_progress"]:
		if not (data.get(key, {}) is Dictionary):
			return {}
		for value in data.get(key, {}).values():
			if not _valid_number(value):
				return {}
	if data.has("player_pos"):
		var pos: Variant = data.player_pos
		if not (pos is Array) or pos.size() != 3 or not pos.all(_valid_number):
			return {}
	if data.has("world_preferences"):
		var prefs: Variant = data.world_preferences
		if not (prefs is Dictionary) or not (prefs.get("volumes", {}) is Dictionary):
			return {}
		for value in prefs.get("volumes", {}).values():
			if not _valid_number(value):
				return {}
		for key in ["sensitivity", "captions"]:
			if prefs.has(key) and not _valid_number(prefs[key]):
				return {}
	return data


func _valid_number(value: Variant) -> bool:
	return (value is int or value is float) and is_finite(float(value))


func _store_snapshot(path: String, contents: String, backup: String) -> bool:
	# Stage beside the destination so the rename stays on the same filesystem.
	var staged := path + ".tmp"
	var file := FileAccess.open(staged, FileAccess.WRITE)
	if file == null:
		return false
	var written := file.store_string(contents)
	file.flush()
	var ok := written and file.get_error() == OK
	file.close()
	# Never rotate a truncated or otherwise unreadable primary over the good backup.
	if ok and not backup.is_empty():
		var previous := _read_snapshot(path)
		if not previous.is_empty():
			ok = _store_snapshot(backup, JSON.stringify(previous, "\t"), "")
	var source := ProjectSettings.globalize_path(staged)
	if ok and DirAccess.rename_absolute(source, ProjectSettings.globalize_path(path)) == OK:
		return true
	DirAccess.remove_absolute(source)
	return false
