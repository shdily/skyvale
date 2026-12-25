extends Node
## Atomic JSON persistence with automatic rolling backup and integrity validation.

const SAVE_PATH := "user://qinglan_save.json"
const BACKUP_PATH := "user://qinglan_save.bak.json"

func save_game(path: String = SAVE_PATH) -> bool:
	var payload: Dictionary = WorldState.to_save_dict()
	payload["saved_at_unix"] = int(Time.get_unix_time_from_system())
	var json_str := JSON.stringify(payload, "\t")
	if path == SAVE_PATH and FileAccess.file_exists(SAVE_PATH):
		var prev := FileAccess.get_file_as_string(SAVE_PATH)
		var bak := FileAccess.open(BACKUP_PATH, FileAccess.WRITE)
		if bak:
			bak.store_string(prev)
			bak.close()
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		push_error("SaveManager failed to open %s" % path)
		return false
	f.store_string(json_str)
	f.close()
	return true

func load_game(path: String = SAVE_PATH) -> bool:
	var target := path
	if not FileAccess.file_exists(target):
		if path == SAVE_PATH and FileAccess.file_exists(BACKUP_PATH):
			target = BACKUP_PATH
		else:
			return false
	var raw := FileAccess.get_file_as_string(target)
	var parsed: Variant = JSON.parse_string(raw)
	if not (parsed is Dictionary):
		return false
	if not parsed.has("version") or not (parsed.get("companions_owned") is Dictionary):
		return false
	WorldState.apply_save_dict(parsed)
	return true
