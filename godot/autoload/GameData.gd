extends Node
## Single source of truth loader for all synced legacy & extended JSON tables.

var companions: Dictionary = {}
var companion_growth: Dictionary = {}
var adversaries: Array = []
var adversaries_by_id: Dictionary = {}
## Open-field encounter zones (Skyvale style wild areas). Distinct from the
## 21 knowledge islands, which are stations rather than hunting grounds.
var wild_zones: Array = []
var wild_zones_by_id: Dictionary = {}
var residents: Array = []
var residents_by_id: Dictionary = {}
var main_quests: Array = []
var sanctuaries: Array = []
var sanctuaries_by_id: Dictionary = {}
var field_trials: Array = []
var field_trials_by_id: Dictionary = {}
var habitats: Array = []
var habitats_by_id: Dictionary = {}
var combat_config: Dictionary = {}
var knowledge_graph: Dictionary = {}
var knowledge_by_id: Dictionary = {}
var companion_training: Dictionary = {}
var field_studies: Dictionary = {}
var entropy_experiment: Dictionary = {}
var hydra_experiment: Dictionary = {}
var pet_battle_meta: Dictionary = {}
var world_manifest: Dictionary = {}
## Echo Isle graph layer (ported from src/world/graph/worldContent.ts WORLD_ISLANDS).
var world_islands: Array = []
var world_islands_by_id: Dictionary = {}
var world_islands_by_chapter: Dictionary = {}
var world_sectors: Array = []
var world_routes: Array = []
var world_cruise: Dictionary = {}
var walking_approaches: Dictionary = {}
var wing_venation: Dictionary = {}
## 道馆挑战数据表（移植自 Three.js gymLeaders.json，锚定四分区世界）。
var gyms: Array = []
var gym_towns: Array = []
var gym_badge_order: Array = []
var gyms_by_id: Dictionary = {}
## 训练师对战数据表（移植自 Three.js trainerContent.json）。
var trainers: Array = []
var trainers_by_id: Dictionary = {}

func _ready() -> void:
	reload_all()

func reload_all() -> void:
	var comp_raw: Dictionary = _load_json_dict("res://data/companions.json")
	companion_growth = comp_raw.get("growth", {})
	companions = comp_raw.get("species", {})

	adversaries = _load_json_array("res://data/adversaries.json")
	adversaries_by_id.clear()
	for entry in adversaries:
		if entry is Dictionary and entry.has("id"):
			adversaries_by_id[entry["id"]] = entry

	wild_zones = _load_json_array("res://data/wild_zones.json")
	wild_zones_by_id.clear()
	for zone in wild_zones:
		if zone is Dictionary and zone.has("id"):
			wild_zones_by_id[zone["id"]] = zone

	residents = _load_json_array("res://data/residents.json")
	residents_by_id.clear()
	for entry in residents:
		if entry is Dictionary and entry.has("id"):
			residents_by_id[entry["id"]] = entry

	main_quests = _load_json_array("res://data/main_quests.json")

	sanctuaries = _load_json_array("res://data/sanctuaries.json")
	sanctuaries_by_id.clear()
	for entry in sanctuaries:
		if entry is Dictionary and entry.has("id"):
			sanctuaries_by_id[entry["id"]] = entry

	field_trials = _load_json_array("res://data/field_trials.json")
	field_trials_by_id.clear()
	for entry in field_trials:
		if entry is Dictionary and entry.has("id"):
			field_trials_by_id[str(entry["id"])] = entry

	habitats = _load_json_array("res://data/habitats.json")
	habitats_by_id.clear()
	for entry in habitats:
		if entry is Dictionary and entry.has("id"):
			habitats_by_id[str(entry["id"])] = entry
	combat_config = _load_json_dict("res://data/combat_config.json")

	knowledge_graph = _load_json_dict("res://data/knowledge_graph.json")
	knowledge_by_id.clear()
	for node_def in knowledge_graph.get("nodes", []):
		if node_def is Dictionary and node_def.has("id"):
			knowledge_by_id[node_def["id"]] = node_def

	companion_training = _load_json_dict("res://data/companion_training.json")
	field_studies = _load_json_dict("res://data/field_studies.json")
	entropy_experiment = _load_json_dict("res://data/entropy_experiment.json")
	hydra_experiment = _load_json_dict("res://data/hydra_experiment.json")
	pet_battle_meta = _load_json_dict("res://data/pet_battle_meta.json")
	world_manifest = _load_json_dict("res://data/world_manifest.json")
	load_world_islands()
	load_gyms()
	load_trainers()

## Loads the six trainer definitions (ported from src/world/rpg/trainerContent.json).
func load_trainers() -> void:
	var payload: Dictionary = _load_json_dict("res://data/trainers.json")
	trainers = payload.get("trainers", [])
	trainers_by_id.clear()
	for entry in trainers:
		if entry is Dictionary and entry.has("id"):
			trainers_by_id[str(entry["id"])] = entry

func get_trainer(id: String) -> Dictionary:
	return trainers_by_id.get(id, {})

## Loads the eight gym definitions (ported from src/world/rpg/gymLeaders.json,
## re-anchored to the four Godot sectors). Safe to call repeatedly.
func load_gyms() -> void:
	var payload: Dictionary = _load_json_dict("res://data/gyms.json")
	gyms = payload.get("gyms", [])
	gym_towns = payload.get("towns", [])
	gym_badge_order = payload.get("badgeOrder", [])
	gyms_by_id.clear()
	for entry in gyms:
		if entry is Dictionary and entry.has("id"):
			gyms_by_id[str(entry["id"])] = entry

func get_gym(id: String) -> Dictionary:
	return gyms_by_id.get(id, {})

## Loads the 21 Echo Isle definitions (one per chapter) ported from
## src/world/graph/worldContent.ts. Safe to call repeatedly.
func load_world_islands() -> void:
	var payload: Dictionary = _load_json_dict("res://data/world_islands.json")
	world_islands = payload.get("islands", [])
	world_sectors = payload.get("sectors", [])
	world_routes = payload.get("routes", [])
	world_cruise = payload.get("cruise", {})
	world_islands_by_id.clear()
	world_islands_by_chapter.clear()
	for entry in world_islands:
		if entry is Dictionary and entry.has("id"):
			world_islands_by_id[str(entry["id"])] = entry
			if entry.has("chapterId"):
				world_islands_by_chapter[str(entry["chapterId"])] = entry
	walking_approaches = _load_json_dict("res://data/walkingApproaches.json")
	wing_venation = _load_json_dict("res://data/wing-venation.json")

func get_world_island(id: String) -> Dictionary:
	return world_islands_by_id.get(id, {})

func get_world_island_by_chapter(chapter_id: String) -> Dictionary:
	return world_islands_by_chapter.get(chapter_id, {})

func get_world_sector(id: String) -> Dictionary:
	for s in world_sectors:
		if s is Dictionary and str(s.get("id", "")) == id:
			return s
	return {}

func get_all_world_island_ids() -> Array[String]:
	var out: Array[String] = []
	for entry in world_islands:
		if entry is Dictionary and entry.has("id"):
			out.append(str(entry["id"]))
	return out

func get_companion(id: String) -> Dictionary:
	return companions.get(id, {})

func get_adversary(id: String) -> Dictionary:
	return adversaries_by_id.get(id, {})

func get_sanctuary(id: String) -> Dictionary:
	return sanctuaries_by_id.get(id, {})

func get_habitat(id: String) -> Dictionary:
	return habitats_by_id.get(id, {})

func get_field_trial(id: String) -> Dictionary:
	return field_trials_by_id.get(id, {})

func get_all_sanctuary_ids() -> Array[String]:
	var out: Array[String] = []
	for entry in sanctuaries:
		if entry is Dictionary and entry.has("id"):
			out.append(str(entry["id"]))
	return out

func get_all_habitat_ids() -> Array[String]:
	var out: Array[String] = []
	for entry in habitats:
		if entry is Dictionary and entry.has("id"):
			out.append(str(entry["id"]))
	return out

func get_all_companion_ids() -> Array[String]:
	var out: Array[String] = []
	for key in companions.keys():
		out.append(str(key))
	return out

func get_knowledge_node(id: String) -> Dictionary:
	return knowledge_by_id.get(id, {})

func get_region(id: String) -> Dictionary:
	for r in world_manifest.get("regions", []):
		if r is Dictionary and r.get("id", "") == id:
			return r
	return {}

func _load_json_raw(path: String) -> Variant:
	if not FileAccess.file_exists(path):
		push_warning("GameData missing file: %s" % path)
		return null
	var text := FileAccess.get_file_as_string(path)
	var parsed: Variant = JSON.parse_string(text)
	if parsed == null:
		push_error("GameData failed to parse JSON: %s" % path)
	return parsed

func _load_json_dict(path: String) -> Dictionary:
	var v: Variant = _load_json_raw(path)
	return v if v is Dictionary else {}

func _load_json_array(path: String) -> Array:
	var v: Variant = _load_json_raw(path)
	return v if v is Array else []


# ==============================================================================
# THEATER-PORT · teaching-instrument layout tables (appended, non-breaking)
# Mirrors `import.meta.glob('./instruments/*.json')` from
# src/world/theater/RegionalLessonRig.ts. Every layout is a raw Array of
# InstrumentPiece dictionaries consumed by actors/StationInstrument.gd.
# ==============================================================================

const INSTRUMENT_DIR := "res://data/instruments/"
const INSTRUMENT_SECTORS: Array[String] = ["sector-start", "sector-arch", "sector-deep"]
const INSTRUMENT_CHAPTERS: Array[String] = [
	"1.1", "1.2", "1.3", "1.4", "1.5",
	"2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7",
	"3.1", "3.2", "3.3", "3.4", "3.5", "3.6", "3.7", "3.8", "3.9",
]

## chapter/sector id -> Array[InstrumentPiece] (lazy, cached on first access).
var instruments: Dictionary = {}
var _instruments_scanned: bool = false


## Scans res://data/instruments/ and caches every layout. Safe to call repeatedly.
func reload_instruments() -> void:
	instruments.clear()
	_instruments_scanned = true
	var dir := DirAccess.open(INSTRUMENT_DIR)
	if dir == null:
		push_warning("GameData: instruments folder missing at %s" % INSTRUMENT_DIR)
		return
	dir.list_dir_begin()
	var entry := dir.get_next()
	while entry != "":
		if not dir.current_is_dir() and entry.get_extension() == "json":
			var id := entry.get_basename()
			var parsed: Variant = _load_json_raw(INSTRUMENT_DIR + entry)
			if parsed is Array:
				instruments[id] = parsed
		entry = dir.get_next()
	dir.list_dir_end()


func _ensure_instruments() -> void:
	if not _instruments_scanned:
		reload_instruments()


## Raw InstrumentPiece array for a chapter ("1.1") or sector ("sector-start").
## Returns an empty Array when the station has no physical instrument layout.
func get_instrument_layout(chapter_id: String) -> Array:
	_ensure_instruments()
	var value: Variant = instruments.get(chapter_id, null)
	return value if value is Array else []


func has_instrument(chapter_id: String) -> bool:
	_ensure_instruments()
	return instruments.has(chapter_id)


## All 24 migrated layouts, sorted (21 chapters + 3 regional sectors).
func get_all_instrument_ids() -> Array[String]:
	_ensure_instruments()
	var out: Array[String] = []
	for key in instruments.keys():
		out.append(str(key))
	out.sort_custom(func(a: String, b: String) -> bool: return a < b)
	return out


func get_instrument_count() -> int:
	_ensure_instruments()
	return instruments.size()


## Total InstrumentPiece entries across every layout — used by the migration test.
func get_instrument_piece_total() -> int:
	_ensure_instruments()
	var total := 0
	for key in instruments.keys():
		total += (instruments[key] as Array).size()
	return total


# ==============================================================================
# WATER-PORT · camp surface profiles (appended, non-breaking)
# Migrated from web/src/world/render/campSurfaceProfiles.json
# (19,895 bytes) into res://data/camp_surface_profiles.json.
# Consumed by world/PainterlyPavingRestorer.gd (beveled flagstone / kerb blocks)
# and world/HarborWaterSystem.gd (quay timber seat offsets).
# ==============================================================================

const CAMP_SURFACE_PROFILES_PATH := "res://data/camp_surface_profiles.json"

## profile id ("timber" | "stone" | "paver") -> {positions, normals, uvs}.
## Lazy: the 19.9 KB blob is only parsed the first time a restorer asks for it.
var camp_surface_profiles: Dictionary = {}
var _camp_surface_loaded: bool = false


## Loads (once) and returns the raw camp surface profile table.
func load_camp_surface_profiles() -> Dictionary:
	if _camp_surface_loaded:
		return camp_surface_profiles
	_camp_surface_loaded = true
	var parsed: Variant = _load_json_raw(CAMP_SURFACE_PROFILES_PATH)
	camp_surface_profiles = parsed if parsed is Dictionary else {}
	return camp_surface_profiles


## Raw profile for one surface kind. Returns {} when the kind is absent, so
## callers can fall back to their built-in procedural geometry.
func get_camp_surface_profile(id: String) -> Dictionary:
	load_camp_surface_profiles()
	var value: Variant = camp_surface_profiles.get(id, null)
	return value if value is Dictionary else {}


## All migrated profile ids, sorted.
func get_camp_surface_profile_ids() -> Array[String]:
	load_camp_surface_profiles()
	var out: Array[String] = []
	for key in camp_surface_profiles.keys():
		out.append(str(key))
	out.sort_custom(func(a: String, b: String) -> bool: return a < b)
	return out


## Vertex count of one profile's position array (0 when the profile is missing).
func get_camp_surface_profile_vertex_count(id: String) -> int:
	var profile := get_camp_surface_profile(id)
	var positions: Variant = profile.get("positions", null)
	return positions.size() / 3 if positions is Array else 0


## True when the profile table parsed and every entry carries positions+normals.
func has_valid_camp_surface_profiles() -> bool:
	load_camp_surface_profiles()
	if camp_surface_profiles.is_empty():
		return false
	for id in camp_surface_profiles.keys():
		var profile: Dictionary = camp_surface_profiles[id]
		if not (profile.get("positions") is Array) or not (profile.get("normals") is Array):
			return false
	return true


# ==============================================================================
# UI-PORT · 琥珀 UI 补全数据表 (appended, non-breaking)
# Mirrors src/world/rpg/hallStudies.ts, src/app/gameState.ts (ship modules),
# src/world/ui/worldPreferenceStore.ts and data/world_islands.json.
# ==============================================================================

## Castle-hall dial mechanisms (4 halls x 3 stages), ported 1:1 from hallStudies.ts.
const HALL_KEYS: Array[String] = ["quay", "summit", "orrery", "tempest"]
const HALL_REWARD: int = 18

const HALL_STUDIES: Dictionary = {
	"quay": {
		"name": "调度罗盘", "seal": "潮汐航印",
		"stages": [
			{
				"task": "先到先装。青、白、金、红四船依次进港，先放行一对。",
				"options": ["青与白", "金与红"], "side": 0,
				"clue": "先进入队列的船先离港。", "result": "青白两船出港，余下金、红。",
			},
			{
				"task": "金、红两船还在等。蓝船刚到，把它编入队列。",
				"options": ["排在金前", "接在红后"], "side": 1,
				"clue": "新船从队尾加入。", "result": "现在依次是金、红、蓝。",
			},
			{
				"task": "每批最多两船，末批可少装。送走金、红、蓝。",
				"options": ["开一批", "开两批"], "side": 1,
				"clue": "两船先走，蓝船仍需一次放行。", "result": "金红同批，蓝船单独出港。",
			},
		],
	},
	"summit": {
		"name": "双曦分光镜", "seal": "双曦棱印",
		"stages": [
			{
				"task": "琥珀厅训练，蓝晶厅留作验证。同一张照片的翻转副本放哪边？",
				"options": ["与原图同组", "与原图分开"], "side": 0,
				"clue": "两份几乎相同的照片会泄露验证信息。", "result": "同源样本一起分组，避免数据泄漏。",
			},
			{
				"task": "两厅的照片都要标准化。用哪一组计算均值？",
				"options": ["合并两厅", "只用训练组"], "side": 1,
				"clue": "验证数据不参与拟合。", "result": "用训练均值处理两组。",
			},
			{
				"task": "琥珀厅负责更新模型。哪一组只用来比较候选模型？",
				"options": ["验证组", "训练组"], "side": 0,
				"clue": "用没参与本轮训练的数据评估泛化。", "result": "选定模型后，再用独立测试组评估。",
			},
		],
	},
	"orrery": {
		"name": "星轨配准仪", "seal": "月轨星印",
		"stages": [
			{
				"task": "两颗星落在数轴 2 和 8 上，把它们的均值标在环上。",
				"options": ["刻度 6", "刻度 5"], "side": 1,
				"clue": "两颗星的位置相加，再除以 2。", "result": "星环中心落在刻度 5。",
			},
			{
				"task": "将 5 移到原点。原来位于 2 的星现在在哪？",
				"options": ["−3", "＋3"], "side": 0,
				"clue": "每个坐标都减去同一个均值。", "result": "两颗星的新坐标是 −3 和 ＋3。",
			},
			{
				"task": "两颗星的坐标都除以 3，再读出它们的间距。",
				"options": ["2 格", "6 格"], "side": 0,
				"clue": "从 −1 到 ＋1 跨过两个单位。", "result": "等比例缩放改变了距离，次序没变。",
			},
		],
	},
	"tempest": {
		"name": "雷芯稳压阵", "seal": "鸣雷晶印",
		"stages": [
			{
				"task": "调节能量 w，让 (w−3)² 最小。现在 w 是 5。",
				"options": ["升高", "降低"], "side": 1,
				"clue": "让能量靠近 3，误差就会变小。", "result": "在 5 处梯度为 4，沿反方向调整。",
			},
			{
				"task": "w 为 5，梯度为 4，学习率为 0.5。做一步梯度下降。",
				"options": ["调至 3", "调至 7"], "side": 0,
				"clue": "从 5 减去 0.5 × 4。", "result": "误差降到了 0。",
			},
			{
				"task": "此时 w 为 3，梯度为 0。再按相同规则调一次。",
				"options": ["调至 1", "保持 3"], "side": 1,
				"clue": "学习率乘以零，改变量也为零。", "result": "雷芯稳定在这个二次函数的最低点。",
			},
		],
	},
}

## Ship-module (traveler kit) upgrade tables, ported from SkillTreeModal.tsx + gameState.ts.
const SHIP_MODULE_MAX_LEVEL: int = 5
const SHIP_MODULES: Array = [
	{"key": "cannon", "name": "唤灵风铃", "ml_tag": "精灵共鸣", "desc": "提高精灵的技能威力，所有出战伙伴共享加成。"},
	{"key": "thruster", "name": "轻行靴", "ml_tag": "动量步法", "desc": "提升步行和奔跑速度，沿山径走得更快。"},
	{"key": "shield", "name": "石纹护符", "ml_tag": "抗过拟合装甲", "desc": "提高护势上限，出战精灵也会获得额外体力。"},
	{"key": "radar", "name": "引响徽章", "ml_tag": "注意力索引", "desc": "扩大感知范围，可以从更远处派出精灵。"},
]

const SHIP_MODULE_STAT_BASELINES: Dictionary = {
	"cannon": 20, "thruster": 1.0, "shield": 0, "radar": 105,
}
const SHIP_MODULE_STAT_STEPS: Dictionary = {
	"cannon": 9, "thruster": 0.14, "shield": 30, "radar": 22,
}

## Companion ability labels (modelCompanions.ts COMPANION_ABILITY_LABELS).
const COMPANION_ABILITY_LABELS: Dictionary = {
	"assist": "协力追击", "flight": "乘风飞行", "guard": "展开护罩",
}

## World preferences defaults (worldPreferenceStore.ts).
const DEFAULT_WORLD_KEYS: Dictionary = {
	"forward": "w", "back": "s", "left": "a", "right": "d", "sprint": "shift",
	"strike": " ", "dodge": "q", "jump": "j", "interact": "f", "companion": "e",
	"ride": "r", "photo": "p", "stations": "k", "workshop": "u",
}
const WORLD_KEY_LABELS: Dictionary = {
	"forward": "前进", "back": "后退", "left": "左移", "right": "右移", "sprint": "疾跑",
	"strike": "出战", "dodge": "闪避", "jump": "跳跃", "interact": "互动",
	"companion": "伙伴能力", "ride": "骑行", "photo": "摄影", "stations": "遗迹", "workshop": "工坊",
}

## Flat-atlas world content (sectors/islands/routes) is owned by the Echo Isle
## graph layer declared above (`world_islands: Array` + `load_world_islands()`),
## which reads the very same data/world_islands.json. The duplicate declaration
## that used to live here shadowed it and broke the whole script's parse, so the
## flat-atlas accessors below now delegate to that single source of truth.


static func get_mechanism(hall_key: String) -> Dictionary:
	return HALL_STUDIES.get(hall_key, {})


static func hall_stage_count(hall_key: String) -> int:
	var mech: Dictionary = get_mechanism(hall_key)
	var stages: Array = mech.get("stages", []) as Array
	return stages.size()


static func ship_upgrade_cost(current_level: int) -> int:
	return 40 + current_level * 45


static func ship_module_stat(key: String, lv: int) -> String:
	match key:
		"cannon":
			return "风铃基础灵力 %d" % (int(SHIP_MODULE_STAT_BASELINES["cannon"]) + lv * int(SHIP_MODULE_STAT_STEPS["cannon"]))
		"thruster":
			return "移速倍率 %.2f×" % (float(SHIP_MODULE_STAT_BASELINES["thruster"]) + lv * float(SHIP_MODULE_STAT_STEPS["thruster"]))
		"shield":
			return "护盾上限 +%d" % (lv * int(SHIP_MODULE_STAT_STEPS["shield"]))
		"radar":
			return "感知距离 %dm" % (int(SHIP_MODULE_STAT_BASELINES["radar"]) + lv * int(SHIP_MODULE_STAT_STEPS["radar"]))
	return ""


static func format_world_key(key: String) -> String:
	if key == " ":
		return "空格"
	if key == "shift":
		return "Shift"
	return key.to_upper()


static func world_key_allowed(key: String) -> bool:
	## Mirrors keyAllowed(): letters, digits, space and shift only.
	var k := key.to_lower()
	if k == "shift" or k == " ":
		return true
	if k.length() != 1:
		return false
	var c := k.unicode_at(0)
	return (c >= 97 and c <= 122) or (c >= 48 and c <= 57)


func get_all_islands() -> Array:
	return world_islands


func get_islands_for_sector(sector_id: String) -> Array:
	var out: Array = []
	for isl in get_all_islands():
		if isl is Dictionary and str(isl.get("sectorId", "")) == sector_id:
			out.append(isl)
	return out


func get_world_sectors() -> Array:
	return world_sectors


func get_island_by_chapter(chapter_id: String) -> Dictionary:
	for isl in get_all_islands():
		if isl is Dictionary and str(isl.get("chapterId", "")) == chapter_id:
			return isl
	return {}


func get_world_routes() -> Array:
	return world_routes
