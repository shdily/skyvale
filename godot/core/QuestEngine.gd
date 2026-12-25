class_name QuestEngine
extends RefCounted
## Pure-logic main questline progression, waypoint resolution, and knowledge DAG prerequisite solver.

static func _get_game_data() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null

static func _get_world_state() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree:
		return (loop as SceneTree).root.get_node_or_null("WorldState")
	return null

static func _vec3_from_array(arr: Variant, fallback: Vector3 = Vector3.ZERO) -> Vector3:
	if arr is Array and (arr as Array).size() >= 3:
		var a := arr as Array
		return Vector3(float(a[0]), float(a[1]), float(a[2]))
	return fallback

static func _spawn_waypoint(gd: Node) -> Vector3:
	if gd != null:
		var manifest: Variant = gd.get("world_manifest")
		if manifest is Dictionary:
			return _vec3_from_array((manifest as Dictionary).get("spawn_point"), Vector3(0.0, 6.2, 26.0))
	return Vector3(0.0, 6.2, 26.0)

static func _find_station_waypoint(gd: Node, chapter: String) -> Variant:
	if gd == null or chapter == "":
		return null
	var manifest: Variant = gd.get("world_manifest")
	if not (manifest is Dictionary):
		return null
	var regions: Variant = (manifest as Dictionary).get("regions", [])
	if not (regions is Array):
		return null
	for region_var in regions as Array:
		if not (region_var is Dictionary):
			continue
		var landmarks: Variant = (region_var as Dictionary).get("landmarks", [])
		if not (landmarks is Array):
			continue
		for lm_var in landmarks as Array:
			if lm_var is Dictionary:
				var lm := lm_var as Dictionary
				if str(lm.get("type", "")) == "knowledge_station" and str(lm.get("chapter", "")) == chapter:
					return _vec3_from_array(lm.get("pos"), Vector3.ZERO)
	return null

static func _find_landmark_waypoint(gd: Node, landmark_id: String) -> Variant:
	if gd == null or landmark_id == "":
		return null
	var manifest: Variant = gd.get("world_manifest")
	if not (manifest is Dictionary):
		return null
	var regions: Variant = (manifest as Dictionary).get("regions", [])
	if not (regions is Array):
		return null
	for region_var in regions as Array:
		if not (region_var is Dictionary):
			continue
		var landmarks: Variant = (region_var as Dictionary).get("landmarks", [])
		if not (landmarks is Array):
			continue
		for lm_var in landmarks as Array:
			if lm_var is Dictionary and str((lm_var as Dictionary).get("id", "")) == landmark_id:
				return _vec3_from_array((lm_var as Dictionary).get("pos"), Vector3.ZERO)
	return null

static func quest_waypoint(entry: Dictionary) -> Vector3:
	var gd := _get_game_data()
	var fallback := _spawn_waypoint(gd)
	if gd == null:
		return fallback

	var residents_by_id: Dictionary = gd.get("residents_by_id") as Dictionary if gd.get("residents_by_id") is Dictionary else {}
	var adversaries_by_id: Dictionary = gd.get("adversaries_by_id") as Dictionary if gd.get("adversaries_by_id") is Dictionary else {}
	var knowledge_by_id: Dictionary = gd.get("knowledge_by_id") as Dictionary if gd.get("knowledge_by_id") is Dictionary else {}

	if entry.has("target") and entry["target"] is Dictionary:
		var target: Dictionary = entry["target"] as Dictionary
		var t_type := str(target.get("type", ""))
		var t_id := str(target.get("id", ""))
		match t_type:
			"npc":
				if residents_by_id.has(t_id):
					return _vec3_from_array((residents_by_id[t_id] as Dictionary).get("position"), fallback)
			"enemy":
				if adversaries_by_id.has(t_id):
					return _vec3_from_array((adversaries_by_id[t_id] as Dictionary).get("patrolCenter"), fallback)
			"upgrade":
				var town_pos: Variant = _find_landmark_waypoint(gd, "bellwind-town")
				if town_pos is Vector3:
					return town_pos as Vector3
			"station":
				var st_pos: Variant = _find_station_waypoint(gd, t_id)
				if st_pos is Vector3:
					return st_pos as Vector3

	var chapter := str(entry.get("trialChapter", ""))
	var station_pos: Variant = _find_station_waypoint(gd, chapter)
	if station_pos is Vector3:
		return station_pos as Vector3

	var k_id := str(entry.get("knowledge", entry.get("requiresKnowledge", "")))
	if k_id != "" and knowledge_by_id.has(k_id):
		var mentor_id := str((knowledge_by_id[k_id] as Dictionary).get("mentorId", ""))
		if residents_by_id.has(mentor_id):
			return _vec3_from_array((residents_by_id[mentor_id] as Dictionary).get("position"), fallback)

	return fallback

static func is_quest_completed(entry: Dictionary) -> bool:
	var ws := _get_world_state()
	if ws == null:
		return false

	var mastered: Dictionary = ws.get("mastered_knowledge") as Dictionary if ws.get("mastered_knowledge") is Dictionary else {}
	var defeated: Dictionary = ws.get("defeated_enemies") as Dictionary if ws.get("defeated_enemies") is Dictionary else {}
	var training: Dictionary = ws.get("companion_training") as Dictionary if ws.get("companion_training") is Dictionary else {}
	var sanctuaries: Dictionary = ws.get("cleared_sanctuaries") as Dictionary if ws.get("cleared_sanctuaries") is Dictionary else {}

	if entry.has("knowledge"):
		return bool(mastered.get(str(entry["knowledge"]), false))

	if entry.has("requiresKnowledge"):
		var req_k := str(entry["requiresKnowledge"])
		if not bool(mastered.get(req_k, false)):
			return false

	var target: Dictionary = entry.get("target", {}) as Dictionary if entry.get("target") is Dictionary else {}
	var t_type := str(target.get("type", ""))
	var t_id := str(target.get("id", ""))

	match t_type:
		"enemy":
			return int(defeated.get(t_id, 0)) > 0
		"npc":
			var talked_var: Variant = ws.get("talked_npcs")
			if talked_var is Dictionary and bool((talked_var as Dictionary).get(t_id, false)):
				return true
			if entry.has("requiresKnowledge"):
				return bool(mastered.get(str(entry["requiresKnowledge"]), false))
			if t_id == "npc-hebb":
				return bool(mastered.get("architecture", false)) \
					or int(defeated.get("boss-blind-titan", 0)) > 0 \
					or int(sanctuaries.get("waterfall-grotto", 0)) > 0 \
					or int(sanctuaries.get("mirror-illusion", 0)) > 0
			if t_id == "npc-ada":
				return bool(mastered.get("regularization", false)) \
					or bool(mastered.get("finetuning", false))
			return bool(mastered.get(str(entry.get("theme", "")), false))
		"upgrade":
			return (not training.is_empty()) \
				or int(ws.get("level")) > 3 \
				or int(ws.get("max_shield")) > 110 \
				or int(ws.get("cannon_damage")) > 24
		"station":
			return bool(mastered.get(str(entry.get("theme", "")), false))
		_:
			return false

static func active_quest() -> Dictionary:
	var gd := _get_game_data()
	var quests: Array = []
	if gd != null and gd.get("main_quests") is Array:
		quests = gd.get("main_quests") as Array
	var total := quests.size()

	for i in range(total):
		var entry_var: Variant = quests[i]
		if not (entry_var is Dictionary):
			continue
		var entry := entry_var as Dictionary
		if not is_quest_completed(entry):
			var knowledge_id := str(entry.get("knowledge", entry.get("requiresKnowledge", "")))
			var quest_id := str(entry.get("id", "learn-" + knowledge_id))
			var target_dict: Dictionary
			if entry.has("target") and entry["target"] is Dictionary:
				target_dict = (entry["target"] as Dictionary).duplicate(true)
			else:
				var k_title := str(entry.get("title", knowledge_id))
				if gd != null and gd.get("knowledge_by_id") is Dictionary:
					var k_map := gd.get("knowledge_by_id") as Dictionary
					if k_map.has(knowledge_id):
						k_title = str((k_map[knowledge_id] as Dictionary).get("title", k_title))
				target_dict = {
					"type": "station",
					"id": str(entry.get("trialChapter", "")),
					"label": k_title,
				}
			return {
				"id": quest_id,
				"title": str(entry.get("title", "")),
				"desc": str(entry.get("desc", "")),
				"theme": str(entry.get("theme", "")),
				"trial_chapter": str(entry.get("trialChapter", "")),
				"knowledge": knowledge_id,
				"target": target_dict,
				"index": i,
				"step": i + 1,
				"total": total,
				"waypoint": quest_waypoint(entry),
				"completed_all": false,
			}

	return {
		"id": "all-complete",
		"title": "群岛主线已全部达成",
		"desc": "所有核心试炼与首领挑战均已完成，可自由探索秘境与培养伙伴。",
		"theme": "architecture",
		"trial_chapter": "3.9",
		"knowledge": "",
		"target": {},
		"index": total,
		"step": total,
		"total": total,
		"waypoint": _spawn_waypoint(gd),
		"completed_all": true,
	}

static func completion_ratio() -> float:
	var gd := _get_game_data()
	if gd == null or not (gd.get("main_quests") is Array):
		return 0.0
	var quests := gd.get("main_quests") as Array
	if quests.is_empty():
		return 1.0
	var done_count := 0
	for entry_var in quests:
		if entry_var is Dictionary and is_quest_completed(entry_var as Dictionary):
			done_count += 1
	return float(done_count) / float(quests.size())

static func _collect_missing_prereqs(
	node_id: String,
	knowledge_by_id: Dictionary,
	mastered: Dictionary,
	visited: Dictionary,
	out: Array
) -> void:
	if not knowledge_by_id.has(node_id):
		return
	var node: Dictionary = knowledge_by_id[node_id] as Dictionary
	var prereqs: Variant = node.get("prerequisites", [])
	if not (prereqs is Array):
		return
	for p_var in prereqs as Array:
		var p_id := str(p_var)
		if visited.has(p_id):
			continue
		visited[p_id] = true
		_collect_missing_prereqs(p_id, knowledge_by_id, mastered, visited, out)
		if not bool(mastered.get(p_id, false)):
			out.append(p_id)

static func missing_prerequisites(knowledge_id: String) -> Array:
	var gd := _get_game_data()
	var ws := _get_world_state()
	if gd == null or not (gd.get("knowledge_by_id") is Dictionary):
		return []
	var knowledge_by_id := gd.get("knowledge_by_id") as Dictionary
	var mastered: Dictionary = {}
	if ws != null and ws.get("mastered_knowledge") is Dictionary:
		mastered = ws.get("mastered_knowledge") as Dictionary
	var out: Array = []
	var visited: Dictionary = {knowledge_id: true}
	_collect_missing_prereqs(knowledge_id, knowledge_by_id, mastered, visited, out)
	return out
