class_name PetDexSystem
extends RefCounted
## 晴岚图鉴系统（纯逻辑叶子模块）。
##
## 设计要点：
## - 不 preload / load 任何其他脚本；只按需读取数据 JSON
##   （res://data/pet_dex.json / companions.json / pet_battle_meta.json），
##   文件缺失时全部走安全降级，不报错。
## - 维护「已遭遇」「已捕获」两个集合与计数；
##   未捕获物种隐藏关键信息（只给外形与元素），捕获后才解锁描述与技能。
## - 奖励只返回「建议数据」，绝不直接改写 WorldState。

# ============================================================================
# 状态常量
# ============================================================================

const STATE_UNSEEN: String = "unseen"
const STATE_ENCOUNTERED: String = "encountered"
const STATE_CAPTURED: String = "captured"

# ============================================================================
# 图鉴里程碑与奖励（只返回建议，由接线方写入 WorldState）
# ============================================================================

const MILESTONES: Array = [
	{
		"id": "dex_25", "percent": 25, "threshold": 0.25,
		"title": "图鉴新识", "reward": {"xp": 120, "shards": 30, "item": "refined_net"},
	},
	{
		"id": "dex_50", "percent": 50, "threshold": 0.50,
		"title": "图鉴博识", "reward": {"xp": 300, "shards": 80, "item": "astral_ball"},
	},
	{
		"id": "dex_75", "percent": 75, "threshold": 0.75,
		"title": "图鉴通识", "reward": {"xp": 600, "shards": 150, "item": "resonance_ball"},
	},
	{
		"id": "dex_100", "percent": 100, "threshold": 1.00,
		"title": "晴岚全图鉴", "reward": {"xp": 1500, "shards": 400, "item": "golden_record"},
	},
]

# ============================================================================
# 实例状态：已遭遇 / 已捕获 计数
# ============================================================================

var _encounters: Dictionary = {}  ## species_id -> 遭遇次数
var _captures: Dictionary = {}    ## species_id -> 捕获次数


## 记录一次遭遇。返回 {ok, species_id, encounters, first_time}。
func record_encounter(species_id: String) -> Dictionary:
	if species_id == "":
		return {"ok": false, "species_id": "", "encounters": 0, "first_time": false, "reason": "empty species_id"}
	var n: int = int(_encounters.get(species_id, 0)) + 1
	_encounters[species_id] = n
	return {"ok": true, "species_id": species_id, "encounters": n, "first_time": n == 1}


## 记录一次捕获。返回 {ok, species_id, captures, is_new_species}。
func record_capture(species_id: String) -> Dictionary:
	if species_id == "":
		return {"ok": false, "species_id": "", "captures": 0, "is_new_species": false, "reason": "empty species_id"}
	var is_new: bool = not _captures.has(species_id)
	var n: int = int(_captures.get(species_id, 0)) + 1
	_captures[species_id] = n
	return {"ok": true, "species_id": species_id, "captures": n, "is_new_species": is_new}


func encounter_count(species_id: String) -> int:
	return int(_encounters.get(species_id, 0))


func capture_count(species_id: String) -> int:
	return int(_captures.get(species_id, 0))


func is_encountered(species_id: String) -> bool:
	return encounter_count(species_id) > 0


func is_captured(species_id: String) -> bool:
	return capture_count(species_id) > 0


## 已遭遇物种 id 列表。
func encountered_species() -> Array[String]:
	var out: Array[String] = []
	for key: Variant in _encounters.keys():
		out.append(str(key))
	out.sort()
	return out


## 已捕获物种 id 列表。
func captured_species() -> Array[String]:
	var out: Array[String] = []
	for key: Variant in _captures.keys():
		out.append(str(key))
	out.sort()
	return out


## 存档导出（供 SaveManager / WorldState 接线方使用）。
func to_dict() -> Dictionary:
	return {
		"encounters": _encounters.duplicate(true),
		"captures": _captures.duplicate(true),
	}


## 存档载入。传入 to_dict() 的产物或 WorldState 存档中的同构字典。
func load_from(d: Dictionary) -> void:
	_encounters.clear()
	_captures.clear()
	var enc: Variant = d.get("encounters", null)
	if enc is Dictionary:
		for key: Variant in (enc as Dictionary).keys():
			_encounters[str(key)] = int((enc as Dictionary)[key])
	var cap: Variant = d.get("captures", null)
	if cap is Dictionary:
		for key: Variant in (cap as Dictionary).keys():
			_captures[str(key)] = int((cap as Dictionary)[key])

# ============================================================================
# 静态：图鉴状态机 / 完成度 / 里程碑
# ============================================================================

static var _dex_catalog: Dictionary = {}        ## species_id -> {dex_no, category, habitat, rarity}
static var _dex_catalog_loaded: bool = false
static var _companion_species: Dictionary = {}  ## species_id -> companions.json species 条目
static var _companion_loaded: bool = false
static var _species_elements: Dictionary = {}   ## species_id -> {element, signature}
static var _elements_loaded: bool = false


static func _read_json_dict(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {}
	var f: FileAccess = FileAccess.open(path, FileAccess.READ)
	if f == null:
		return {}
	var text: String = f.get_as_text()
	f.close()
	var parsed: Variant = JSON.parse_string(text)
	if parsed is Dictionary:
		return parsed as Dictionary
	return {}


static func _load_dex_catalog() -> Dictionary:
	if _dex_catalog_loaded:
		return _dex_catalog
	_dex_catalog_loaded = true
	var root: Dictionary = _read_json_dict("res://data/pet_dex.json")
	var sp: Variant = root.get("species")
	if sp is Dictionary:
		_dex_catalog = sp as Dictionary
	return _dex_catalog


static func _load_companion_species() -> Dictionary:
	if _companion_loaded:
		return _companion_species
	_companion_loaded = true
	var root: Dictionary = _read_json_dict("res://data/companions.json")
	var sp: Variant = root.get("species")
	if sp is Dictionary:
		_companion_species = sp as Dictionary
	return _companion_species


static func _load_species_elements() -> Dictionary:
	if _elements_loaded:
		return _species_elements
	_elements_loaded = true
	var root: Dictionary = _read_json_dict("res://data/pet_battle_meta.json")
	var sm: Variant = root.get("species_moves")
	if sm is Dictionary:
		_species_elements = sm as Dictionary
	return _species_elements


## 图鉴目录中的全部物种 id（按 dex_no 升序）。文件缺失时返回空数组。
static func catalog_species_ids() -> Array[String]:
	var cat: Dictionary = _load_dex_catalog()
	var pairs: Array = []
	for key: Variant in cat.keys():
		var meta: Dictionary = cat[key] as Dictionary
		pairs.append({"id": str(key), "dex_no": int(meta.get("dex_no", 0))})
	pairs.sort_custom(func(a: Variant, b: Variant) -> bool:
		return int((a as Dictionary)["dex_no"]) < int((b as Dictionary)["dex_no"])
	)
	var out: Array[String] = []
	for p: Variant in pairs:
		out.append(str((p as Dictionary)["id"]))
	return out


## 每物种状态机：owned 含 → captured；encountered 计数 > 0 → encountered；否则 unseen。
## owned      : Dictionary —— WorldState.companions_owned（species_id -> rank）
## encountered: Dictionary —— species_id -> 遭遇次数（或 bool）
## species_ids: 可选，全量物种列表；缺省取图鉴目录，目录缺失时取两字典的并集。
static func dex_state(owned: Dictionary, encountered: Dictionary, species_ids: Array = []) -> Dictionary:
	var ids: Array = species_ids
	if ids.is_empty():
		ids = catalog_species_ids()
	if ids.is_empty():
		ids = owned.keys()
		for key: Variant in encountered.keys():
			if not ids.has(key):
				ids.append(key)
	var out: Dictionary = {}
	for id: Variant in ids:
		var sid: String = str(id)
		if owned.has(sid):
			out[sid] = STATE_CAPTURED
		elif int(encountered.get(sid, 0)) > 0:
			out[sid] = STATE_ENCOUNTERED
		else:
			out[sid] = STATE_UNSEEN
	return out


## 图鉴完成度：已捕获数 / 总数，clamp 到 [0, 1]。
static func completion(owned_count: int, total: int) -> float:
	if total <= 0:
		return 0.0
	return clampf(float(owned_count) / float(total), 0.0, 1.0)


## 全部里程碑（25% / 50% / 75% / 100%）。
static func milestones() -> Array:
	return MILESTONES.duplicate(true)


## 已到达的里程碑 id（按完成度）。
static func milestones_reached(completion_ratio: float) -> Array[String]:
	var out: Array[String] = []
	for m: Variant in MILESTONES:
		if completion_ratio >= float((m as Dictionary).get("threshold", 1.0)):
			out.append(str((m as Dictionary).get("id", "")))
	return out


## 里程碑奖励建议 {milestone_id, title, xp, shards, item}；未知 id 返回全零。
static func reward_for_milestone(milestone_id: String) -> Dictionary:
	for m: Variant in MILESTONES:
		var md: Dictionary = m as Dictionary
		if str(md.get("id", "")) == milestone_id:
			var reward: Dictionary = (md.get("reward", {}) as Dictionary).duplicate()
			reward["milestone_id"] = milestone_id
			reward["title"] = str(md.get("title", ""))
			return reward
	return {"milestone_id": "", "title": "", "xp": 0, "shards": 0, "item": ""}

# ============================================================================
# 物种详情（青岚式信息分层）
# ============================================================================

## 物种详情条目。
## encountered_count: 图鉴遭遇次数；captured: 是否已捕获。
## - unseen（0 次遭遇）   ：只有编号与剪影，名字显示 ???
## - encountered（有遭遇）：解锁名字 / 外形 / 元素 / 分类 / 栖息地，隐藏描述与技能
## - captured（已捕获）   ：解锁描述 / 能力 / 招式 / 调谐 / 战力
static func entry_for(species_id: String, encountered_count: int = 0, captured: bool = false) -> Dictionary:
	var meta: Dictionary = (_load_dex_catalog().get(species_id, {}) as Dictionary)
	var comp: Dictionary = (_load_companion_species().get(species_id, {}) as Dictionary)
	var elem_root: Dictionary = (_load_species_elements().get(species_id, {}) as Dictionary)
	var entry: Dictionary = {
		"species_id": species_id,
		"dex_no": int(meta.get("dex_no", 0)),
		"category": str(meta.get("category", "")),
		"rarity": str(meta.get("rarity", "")),
		"habitat": str(meta.get("habitat", "")),
		"element": str(elem_root.get("element", "")),
		"encounters": maxi(0, encountered_count),
		"captured": captured,
	}
	if not captured:
		if encountered_count <= 0:
			entry["state"] = STATE_UNSEEN
			entry["name"] = "???"
			entry["silhouette"] = str(comp.get("shape", "unknown"))
			entry["locked"] = ["name", "description", "ability", "signature", "tuning"]
			return entry
		entry["state"] = STATE_ENCOUNTERED
		entry["name"] = str(comp.get("name", species_id))
		entry["shape"] = str(comp.get("shape", ""))
		entry["accent"] = str(comp.get("accent", ""))
		entry["role"] = str(comp.get("role", ""))
		entry["locked"] = ["description", "ability", "signature", "tuning"]
		return entry
	entry["state"] = STATE_CAPTURED
	entry["name"] = str(comp.get("name", species_id))
	entry["shape"] = str(comp.get("shape", ""))
	entry["accent"] = str(comp.get("accent", ""))
	entry["role"] = str(comp.get("role", ""))
	entry["description"] = str(comp.get("description", ""))
	entry["ability"] = str(comp.get("ability", ""))
	entry["signature"] = str(elem_root.get("signature", ""))
	var tuning: Variant = comp.get("tuning")
	if tuning != null:
		entry["tuning"] = int(tuning)
	var power: Variant = comp.get("power")
	if power is Dictionary:
		entry["power"] = (power as Dictionary).duplicate()
	entry["locked"] = []
	return entry

# ============================================================================
# 自校验
# ============================================================================

static func self_check() -> Dictionary:
	var checks: Array = []

	# --- 实例：遭遇 / 捕获记录 ---
	var dex := PetDexSystem.new()
	var e1: Dictionary = dex.record_encounter("echo")
	var e2: Dictionary = dex.record_encounter("echo")
	checks.append({"label": "record_encounter 首次", "ok":
		bool(e1["ok"]) and int(e1["encounters"]) == 1 and bool(e1["first_time"])})
	checks.append({"label": "record_encounter 累加", "ok":
		int(e2["encounters"]) == 2 and not bool(e2["first_time"])})
	var e_bad: Dictionary = dex.record_encounter("")
	checks.append({"label": "record_encounter 空 id 失败", "ok": not bool(e_bad["ok"])})
	var c1: Dictionary = dex.record_capture("echo")
	checks.append({"label": "record_capture 标记新物种", "ok":
		bool(c1["ok"]) and bool(c1["is_new_species"]) and int(c1["captures"]) == 1})
	var c2: Dictionary = dex.record_capture("echo")
	checks.append({"label": "record_capture 重复非新", "ok":
		not bool(c2["is_new_species"]) and int(c2["captures"]) == 2})
	checks.append({"label": "encounter_count / capture_count", "ok":
		dex.encounter_count("echo") == 2 and dex.capture_count("echo") == 2
		and dex.encounter_count("moss") == 0})
	checks.append({"label": "is_encountered / is_captured", "ok":
		dex.is_encountered("echo") and dex.is_captured("echo")
		and not dex.is_captured("moss")})

	# --- 存档往返 ---
	var dump: Dictionary = dex.to_dict()
	var dex2 := PetDexSystem.new()
	dex2.load_from(dump)
	checks.append({"label": "to_dict / load_from 往返", "ok":
		dex2.encounter_count("echo") == 2 and dex2.capture_count("echo") == 2
		and dex2.encounter_count("moss") == 0})

	# --- 状态机 ---
	var st: Dictionary = dex_state({"echo": 1, "moss": 1}, {"swift": 3})
	checks.append({"label": "dex_state: owned → captured", "ok": str(st.get("echo", "")) == STATE_CAPTURED})
	checks.append({"label": "dex_state: 遭遇 → encountered", "ok": str(st.get("swift", "")) == STATE_ENCOUNTERED})
	var st_values_ok: bool = true
	for v: Variant in st.values():
		if not [STATE_UNSEEN, STATE_ENCOUNTERED, STATE_CAPTURED].has(str(v)):
			st_values_ok = false
	checks.append({"label": "dex_state 值域合法", "ok": st_values_ok})
	if not catalog_species_ids().is_empty():
		checks.append({"label": "dex_state: 目录内其余物种 → unseen", "ok":
			str(st.get("foundation", "")) == STATE_UNSEEN})

	# --- 完成度 ---
	checks.append({"label": "completion 9/18 = 0.5", "ok": absf(completion(9, 18) - 0.5) < 1e-9})
	checks.append({"label": "completion total=0 → 0", "ok": completion(5, 0) == 0.0})
	checks.append({"label": "completion clamp", "ok": completion(99, 18) == 1.0 and completion(0, 18) == 0.0})

	# --- 里程碑 ---
	var ms: Array = milestones()
	checks.append({"label": "milestones 共 4 档", "ok": ms.size() == 4})
	checks.append({"label": "里程碑阈值 25/50/75/100", "ok":
		float((ms[0] as Dictionary).get("threshold", 0.0)) == 0.25
		and float((ms[1] as Dictionary).get("threshold", 0.0)) == 0.50
		and float((ms[2] as Dictionary).get("threshold", 0.0)) == 0.75
		and float((ms[3] as Dictionary).get("threshold", 0.0)) == 1.00})
	var rw: Dictionary = reward_for_milestone("dex_25")
	checks.append({"label": "reward_for_milestone dex_25", "ok":
		int(rw.get("xp", 0)) == 120 and int(rw.get("shards", 0)) == 30 and str(rw.get("item", "")) == "refined_net"})
	var rw_bad: Dictionary = reward_for_milestone("no_such")
	checks.append({"label": "未知里程碑返回全零", "ok":
		int(rw_bad.get("xp", -1)) == 0 and int(rw_bad.get("shards", -1)) == 0 and str(rw_bad.get("item", "?")) == ""})
	checks.append({"label": "milestones_reached 0.6 → 前两项", "ok":
		milestones_reached(0.6).size() == 2})

	# --- 物种详情分层 ---
	var e_unseen: Dictionary = entry_for("echo", 0, false)
	checks.append({"label": "unseen: 名字为 ??? 且隐藏描述", "ok":
		str(e_unseen.get("state", "")) == STATE_UNSEEN and str(e_unseen.get("name", "")) == "???"
		and not e_unseen.has("description")})
	var e_seen: Dictionary = entry_for("echo", 2, false)
	checks.append({"label": "encountered: 有名无描述", "ok":
		str(e_seen.get("state", "")) == STATE_ENCOUNTERED
		and str(e_seen.get("name", "")) != "???"
		and not e_seen.has("description") and not e_seen.has("ability")})
	var e_cap: Dictionary = entry_for("echo", 2, true)
	checks.append({"label": "captured: 解锁描述与能力", "ok":
		str(e_cap.get("state", "")) == STATE_CAPTURED
		and e_cap.has("description") and e_cap.has("ability")
		and (e_cap["locked"] as Array).is_empty()})

	# --- 目录数据健全性（pet_dex.json 存在时） ---
	var ids: Array[String] = catalog_species_ids()
	if not ids.is_empty():
		var dex_nos: Array = []
		var rarity_ok: bool = true
		for sid: String in ids:
			var m: Dictionary = species_meta_of(sid)
			dex_nos.append(int(m.get("dex_no", 0)))
			var rr: String = str(m.get("rarity", ""))
			if not ["starter", "common", "uncommon", "rare", "epic"].has(rr):
				rarity_ok = false
		var unique: bool = true
		for i: int in range(dex_nos.size()):
			if dex_nos.find(dex_nos[i]) != i:
				unique = false
		checks.append({"label": "目录物种数 = 18", "ok": ids.size() == 18})
		checks.append({"label": "dex_no 唯一", "ok": unique})
		checks.append({"label": "rarity 合法", "ok": rarity_ok})
	else:
		checks.append({"label": "目录缺失时安全降级", "ok": ids.is_empty()})

	var failed: int = 0
	var failures: Array[String] = []
	for c: Variant in checks:
		var cd: Dictionary = c as Dictionary
		if not bool(cd.get("ok", false)):
			failed += 1
			failures.append(str(cd.get("label", "?")))
	return {
		"ok": failed == 0,
		"passed": checks.size() - failed,
		"failed": failed,
		"failures": failures,
	}


## 便捷：单个物种的图鉴元数据（self_check 与接线方共用）。
static func species_meta_of(species_id: String) -> Dictionary:
	var meta: Variant = _load_dex_catalog().get(species_id)
	if meta is Dictionary:
		return meta as Dictionary
	return {}