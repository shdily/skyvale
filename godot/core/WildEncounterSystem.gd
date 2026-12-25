class_name WildEncounterSystem
extends RefCounted
## 晴岚物语 · 野外明雷遭遇系统（纯逻辑叶子模块）。
##
## 青岚式「明雷遇敌」：玩家在大世界里直接撞上可见的野怪才进入战斗，
## 而不是从菜单挑敌人。本模块只产出判定与情报，不改写 WorldState、
## 不发起战斗——接线方拿 roll_encounter() 的结果调
## PetBattleOverlay.start_battle(enemy_id, context)，并把
## decide_initiative() 的产物塞进 context["initiative"] 传给战斗内核。
##
## 设计铁律：
## - 不 preload/load 任何其他脚本（叶子）；只按需只读数据 JSON：
##   res://data/adversaries.json / wild_encounters.json / habitats.json /
##   companions.json。文件缺失时全部安全降级，不报错。
## - 所有随机都走注入的 RandomNumberGenerator，固定 seed 可复现。
## - 冷却状态挂在实例上（_cooldown_until），时间源取 context["now"]，
##   测试可任意推进时间。

# ============================================================================
# 数据路径与默认值
# ============================================================================

const ADVERSARIES_PATH: String = "res://data/adversaries.json"
const ENCOUNTERS_PATH: String = "res://data/wild_encounters.json"
const HABITATS_PATH: String = "res://data/habitats.json"
const COMPANIONS_PATH: String = "res://data/companions.json"

const DEFAULT_BASE_CHANCE: float = 0.34
const DEFAULT_COOLDOWN_SECONDS: float = 12.0
const DEFAULT_SPEED_REFERENCE: float = 8.0
const DEFAULT_SPEED_GAIN: float = 0.055
const DEFAULT_MIN_SPEED_FACTOR: float = 0.55
const DEFAULT_MAX_SPEED_FACTOR: float = 1.6
const DEFAULT_DANGER_GAIN: float = 0.3
const DEFAULT_SUPPRESSION_PER_LEVEL: float = 0.06
const DEFAULT_MIN_SUPPRESSION: float = 0.35
const DEFAULT_BOSS_WEIGHT: float = 0.2
const DEFAULT_MOB_WEIGHT: float = 1.0
const DEFAULT_DETECTION_RADIUS: float = 42.0
const DEFAULT_REGION_SLACK: float = 24.0

# ============================================================================
# 静态数据缓存（只读 JSON，首次访问时构建）
# ============================================================================

static var _adversaries: Array = []
static var _adv_loaded: bool = false
static var _enc_cfg: Dictionary = {}
static var _enc_loaded: bool = false
static var _companion_species: Dictionary = {}
static var _comp_loaded: bool = false
static var _sectors: Dictionary = {}
static var _sector_loaded: bool = false


static func _read_json(path: String) -> Variant:
	if not FileAccess.file_exists(path):
		return null
	var f: FileAccess = FileAccess.open(path, FileAccess.READ)
	if f == null:
		return null
	var text: String = f.get_as_text()
	f.close()
	return JSON.parse_string(text)


static func _load_adversaries() -> void:
	if _adv_loaded:
		return
	_adv_loaded = true
	var parsed: Variant = _read_json(ADVERSARIES_PATH)
	if parsed is Array:
		_adversaries = parsed as Array


static func _enc_root() -> Dictionary:
	if not _enc_loaded:
		_enc_loaded = true
		var parsed: Variant = _read_json(ENCOUNTERS_PATH)
		if parsed is Dictionary:
			_enc_cfg = parsed as Dictionary
	return _enc_cfg


static func _enc_defaults() -> Dictionary:
	var out: Dictionary = {
		"base_chance": DEFAULT_BASE_CHANCE,
		"cooldown_seconds": DEFAULT_COOLDOWN_SECONDS,
		"speed_reference": DEFAULT_SPEED_REFERENCE,
		"speed_gain_per_unit": DEFAULT_SPEED_GAIN,
		"min_speed_factor": DEFAULT_MIN_SPEED_FACTOR,
		"max_speed_factor": DEFAULT_MAX_SPEED_FACTOR,
		"danger_chance_gain": DEFAULT_DANGER_GAIN,
		"suppression_per_level": DEFAULT_SUPPRESSION_PER_LEVEL,
		"min_suppression": DEFAULT_MIN_SUPPRESSION,
		"boss_weight": DEFAULT_BOSS_WEIGHT,
		"mob_weight": DEFAULT_MOB_WEIGHT,
		"detection_radius": DEFAULT_DETECTION_RADIUS,
		"region_slack": DEFAULT_REGION_SLACK,
	}
	var node: Variant = _enc_root().get("defaults", null)
	if node is Dictionary:
		out.merge(node as Dictionary)
	return out


static func _region_config(region_id: String) -> Dictionary:
	var regions: Variant = _enc_root().get("regions", null)
	if regions is Dictionary:
		var node: Variant = (regions as Dictionary).get(region_id, null)
		if node is Dictionary:
			return node as Dictionary
	return {}


static func _load_companion_species() -> Dictionary:
	if not _comp_loaded:
		_comp_loaded = true
		var root: Variant = _read_json(COMPANIONS_PATH)
		if root is Dictionary:
			var sp: Variant = (root as Dictionary).get("species", null)
			if sp is Dictionary:
				_companion_species = sp as Dictionary
	return _companion_species


## sectorId -> {ids, centers, radii, levels, has_boss, centroid}
static func _sector_index() -> Dictionary:
	if _sector_loaded:
		return _sectors
	_sector_loaded = true
	_load_adversaries()
	var by_sector: Dictionary = {}
	for item: Variant in _adversaries:
		if not (item is Dictionary):
			continue
		var d: Dictionary = item as Dictionary
		var sec: String = str(d.get("sectorId", ""))
		if sec == "":
			continue
		if not by_sector.has(sec):
			by_sector[sec] = {
				"ids": [], "centers": [], "radii": [], "levels": [],
				"has_boss": false, "centroid": Vector3.ZERO,
			}
		var rec: Dictionary = by_sector[sec]
		(rec["ids"] as Array).append(str(d.get("id", "")))
		var pc: Variant = d.get("patrolCenter", null)
		var center: Vector3 = Vector3.ZERO
		if pc is Array and (pc as Array).size() == 3:
			var arr: Array = pc as Array
			center = Vector3(float(arr[0]), float(arr[1]), float(arr[2]))
		(rec["centers"] as Array).append(center)
		(rec["radii"] as Array).append(float(d.get("patrolRadius", 12.0)))
		(rec["levels"] as Array).append(int(d.get("level", 1)))
		if bool(d.get("isBoss", false)):
			rec["has_boss"] = true
	for key: Variant in by_sector.keys():
		var rec: Dictionary = by_sector[key]
		var centers: Array = rec["centers"]
		if not centers.is_empty():
			var sum: Vector3 = Vector3.ZERO
			for c: Variant in centers:
				sum += c as Vector3
			rec["centroid"] = sum / float(centers.size())
	_sectors = by_sector
	return _sectors
# ============================================================================
# 区域怪池与归属判定
# ============================================================================

## 全部有野外数据的区域 id（sectorId），升序。
static func region_ids() -> Array[String]:
	var out: Array[String] = []
	for key: Variant in _sector_index().keys():
		out.append(str(key))
	out.sort()
	return out


## 区域怪池。region_id 可为 sectorId（如 "sector-start"）或 chapterId
## （如 "1.1"，此时返回该章节的敌人）。未知区域或数据缺失返回空数组。
static func region_pools(region_id: String) -> Array:
	if region_id == "":
		return []
	var idx: Dictionary = _sector_index()
	if idx.has(region_id):
		var rec: Dictionary = idx[region_id] as Dictionary
		var ids: Array = (rec.get("ids", [])) as Array
		return ids.duplicate()
	var out: Array = []
	for item: Variant in _adversaries:
		if not (item is Dictionary):
			continue
		var d: Dictionary = item as Dictionary
		if str(d.get("chapterId", "")) == region_id:
			out.append(str(d.get("id", "")))
	return out


## 用 patrolCenter 距离判定归属区域：先找包含该点的巡逻区
## （patrolRadius + region_slack 容差），找不到就回退到质心最近的 sector。
## 完全无数据时返回 ""。
static func region_for_position(pos: Vector3) -> String:
	var idx: Dictionary = _sector_index()
	if idx.is_empty():
		return ""
	var slack: float = float(_enc_defaults().get("region_slack", DEFAULT_REGION_SLACK))
	var best_direct: String = ""
	var best_direct_dist: float = INF
	var best_fallback: String = ""
	var best_centroid_dist: float = INF
	for key: Variant in idx.keys():
		var rec: Dictionary = idx[key] as Dictionary
		var centers: Array = (rec.get("centers", [])) as Array
		var radii: Array = (rec.get("radii", [])) as Array
		for i: int in range(centers.size()):
			var d: float = pos.distance_to(centers[i] as Vector3)
			var reach: float = slack
			if i < radii.size():
				reach = float(radii[i]) + slack
			if d <= reach and d < best_direct_dist:
				best_direct_dist = d
				best_direct = str(key)
		var cd: float = pos.distance_to((rec.get("centroid", Vector3.ZERO)) as Vector3)
		if cd < best_centroid_dist:
			best_centroid_dist = cd
			best_fallback = str(key)
	if best_direct != "":
		return best_direct
	return best_fallback


## 区域危险度 [0,1]：优先取 wild_encounters.json 的显式 danger；
## 缺失时按敌人平均等级 + 是否镇守 BOSS 推导。
static func region_danger(region_id: String) -> float:
	var node: Variant = _region_config(region_id).get("danger", null)
	if node is float or node is int:
		return clampf(float(node), 0.0, 1.0)
	var idx: Dictionary = _sector_index()
	if not idx.has(region_id):
		return 0.0
	var rec: Dictionary = idx[region_id] as Dictionary
	var levels: Array = (rec.get("levels", [])) as Array
	if levels.is_empty():
		return 0.0
	var avg: float = _region_avg_level(region_id)
	var boss_bonus: float = 0.0
	if bool(rec.get("has_boss", false)):
		boss_bonus = 0.15
	return clampf(avg / 12.0 + boss_bonus, 0.0, 1.0)


static func _region_avg_level(region_id: String) -> float:
	var idx: Dictionary = _sector_index()
	if not idx.has(region_id):
		return 0.0
	var rec: Dictionary = idx[region_id] as Dictionary
	var levels: Array = (rec.get("levels", [])) as Array
	if levels.is_empty():
		return 0.0
	var sum: int = 0
	for lv: Variant in levels:
		sum += int(lv)
	return float(sum) / float(levels.size())


## 区域元素倾向 {elements, label, note}；缺省返回空结构。
static func region_theme(region_id: String) -> Dictionary:
	var node: Variant = _region_config(region_id).get("theme", null)
	if node is Dictionary:
		return (node as Dictionary).duplicate(true)
	return {"elements": [], "label": "", "note": ""}


## 区域显示名（配置缺失时回退为 id）。
static func region_name(region_id: String) -> String:
	var node: Variant = _region_config(region_id).get("name", null)
	if node != null:
		return str(node)
	return region_id


## 区域常见物种：读 habitats.json 的栖息地条目（sectorId 匹配）并配对
## companions.json 的物种名。注意：companions.json 目前没有 habitats 段
## （只有 growth/species），栖息地表实际落在 data/habitats.json，故读它。
static func species_for_region(region_id: String) -> Array:
	var out: Array = []
	var parsed: Variant = _read_json(HABITATS_PATH)
	if not (parsed is Array):
		return out
	for item: Variant in parsed:
		if not (item is Dictionary):
			continue
		var h: Dictionary = item as Dictionary
		if str(h.get("sectorId", "")) != region_id:
			continue
		var pet_id: String = str(h.get("petId", ""))
		var comp_name: String = pet_id
		var comp: Variant = _load_companion_species().get(pet_id, null)
		if comp is Dictionary:
			comp_name = str((comp as Dictionary).get("name", pet_id))
		out.append({
			"pet_id": pet_id,
			"name": comp_name,
			"habitat_id": str(h.get("id", "")),
			"habitat_name": str(h.get("name", "")),
			"position": [float(h.get("x", 0.0)), float(h.get("z", 0.0))],
		})
	return out


static func _is_boss(enemy_id: String) -> bool:
	for item: Variant in _adversaries:
		if not (item is Dictionary):
			continue
		var d: Dictionary = item as Dictionary
		if str(d.get("id", "")) == enemy_id:
			return bool(d.get("isBoss", false))
	return false


static func _enemy_name(enemy_id: String) -> String:
	for item: Variant in _adversaries:
		if not (item is Dictionary):
			continue
		var d: Dictionary = item as Dictionary
		if str(d.get("id", "")) == enemy_id:
			return str(d.get("name", enemy_id))
	return enemy_id
# ============================================================================
# 实例状态：遇敌冷却（时间源 context["now"]，可注入）
# ============================================================================

var _cooldown_until: Dictionary = {}  ## region_id -> 冷却结束时刻（秒）


static func _ctx_position(context: Dictionary) -> Vector3:
	var p: Variant = context.get("position", null)
	if p is Vector3:
		return p as Vector3
	if p is Array and (p as Array).size() == 3:
		var arr: Array = p as Array
		return Vector3(float(arr[0]), float(arr[1]), float(arr[2]))
	return Vector3.ZERO


func _effective_region(context: Dictionary) -> String:
	var region: String = str(context.get("region", ""))
	if region != "":
		return region
	return region_for_position(_ctx_position(context))


## 剩余冷却秒数。未开启冷却返回 0。
func cooldown_remaining(context: Dictionary) -> float:
	var region: String = _effective_region(context)
	if region == "" or not _cooldown_until.has(region):
		return 0.0
	var now: float = float(context.get("now", 0.0))
	var until: float = float(_cooldown_until[region])
	return maxf(0.0, until - now)


## 开启冷却（战斗结束后调用）。时长按区域配置，缺省用全局默认。
func start_cooldown(context: Dictionary) -> void:
	var region: String = _effective_region(context)
	if region == "":
		return
	var now: float = float(context.get("now", 0.0))
	var node: Variant = _region_config(region).get("cooldown_seconds", null)
	var seconds: float = DEFAULT_COOLDOWN_SECONDS
	if node is float or node is int:
		seconds = float(node)
	else:
		var def_node: Variant = _enc_defaults().get("cooldown_seconds", DEFAULT_COOLDOWN_SECONDS)
		if def_node is float or def_node is int:
			seconds = float(def_node)
	_cooldown_until[region] = now + seconds


## 显式清除某区域冷却（调试 / 使用道具时）。
func clear_cooldown(context: Dictionary) -> void:
	var region: String = _effective_region(context)
	if region != "":
		_cooldown_until.erase(region)


# ============================================================================
# 遇敌率与遭遇投掷
# ============================================================================

## 遇敌率 [0,1]。要素：
## - 区域基准 base_chance（wild_encounters.json，缺省 0.34）
## - 玩家移动速度：跑得越快越容易撞上（speed_factor 钳制 [0.55, 1.6]）
## - 区域危险度：越危险怪越密（lerp ±danger_chance_gain/2）
## - 队伍等级压制：强队压低遇敌率，减少重复刷弱怪（每高 1 级 -6%，下限 0.35）
## - 冷却：刚战斗完（cooldown_remaining > 0）直接返回 0。
func encounter_chance(context: Dictionary) -> float:
	var region: String = _effective_region(context)
	if region == "":
		return 0.0
	if cooldown_remaining(context) > 0.0:
		return 0.0
	var defaults: Dictionary = _enc_defaults()
	var base_node: Variant = _region_config(region).get("base_chance", null)
	var base: float = DEFAULT_BASE_CHANCE
	if base_node is float or base_node is int:
		base = float(base_node)
	else:
		var def_node: Variant = defaults.get("base_chance", DEFAULT_BASE_CHANCE)
		if def_node is float or def_node is int:
			base = float(def_node)
	# 移动速度因子
	var speed: float = float(context.get("speed", 0.0))
	var ref: float = float(defaults.get("speed_reference", DEFAULT_SPEED_REFERENCE))
	var gain: float = float(defaults.get("speed_gain_per_unit", DEFAULT_SPEED_GAIN))
	var speed_factor: float = clampf(1.0 + (speed - ref) * gain,
		float(defaults.get("min_speed_factor", DEFAULT_MIN_SPEED_FACTOR)),
		float(defaults.get("max_speed_factor", DEFAULT_MAX_SPEED_FACTOR)))
	base *= speed_factor
	# 区域危险度
	var danger_gain: float = float(defaults.get("danger_chance_gain", DEFAULT_DANGER_GAIN))
	base *= lerpf(1.0 - danger_gain * 0.5, 1.0 + danger_gain * 0.5, region_danger(region))
	# 队伍等级压制
	var party_level: int = int(context.get("party_level", 0))
	if party_level <= 0:
		var levels: Variant = context.get("party_levels", null)
		if levels is Array:
			for lv: Variant in (levels as Array):
				party_level = maxi(party_level, int(lv))
	if party_level > 0:
		var avg: float = _region_avg_level(region)
		if avg > 0.0:
			var per: float = float(defaults.get("suppression_per_level", DEFAULT_SUPPRESSION_PER_LEVEL))
			var sup: float = clampf(1.0 - per * float(party_level - int(round(avg))),
				float(defaults.get("min_suppression", DEFAULT_MIN_SUPPRESSION)), 1.0)
			base *= sup
	return clampf(base, 0.0, 1.0)


func _weighted_pool(region: String, context: Dictionary) -> Array:
	var defaults: Dictionary = _enc_defaults()
	var ids: Array = region_pools(region)
	var include_boss: bool = bool(context.get("include_boss", true))
	var boss_weight: float = float(defaults.get("boss_weight", DEFAULT_BOSS_WEIGHT))
	var mob_weight: float = float(defaults.get("mob_weight", DEFAULT_MOB_WEIGHT))
	var out: Array = []
	for item: Variant in ids:
		var enemy_id: String = str(item)
		var is_boss: bool = _is_boss(enemy_id)
		if is_boss and not include_boss:
			continue
		var weight: float = mob_weight
		if is_boss:
			weight = boss_weight
		out.append({"id": enemy_id, "weight": weight, "is_boss": is_boss})
	return out


## 投掷一次遭遇。返回撞上的敌人 id，未触发返回 ""。
## rng 必须注入（测试用固定 seed）。要素同 encounter_chance + 加权怪池
## （BOSS 权重低，context["include_boss"]=false 可彻底排除 BOSS）。
func roll_encounter(context: Dictionary, rng: RandomNumberGenerator) -> String:
	if rng == null:
		return ""
	var region: String = _effective_region(context)
	if region == "":
		return ""
	if cooldown_remaining(context) > 0.0:
		return ""
	var pool: Array = _weighted_pool(region, context)
	if pool.is_empty():
		return ""
	var chance: float = encounter_chance(context)
	if chance <= 0.0 or rng.randf() >= chance:
		return ""
	var total: float = 0.0
	for entry: Variant in pool:
		total += float((entry as Dictionary).get("weight", 1.0))
	if total <= 0.0:
		return ""
	var pick: float = rng.randf() * total
	var acc: float = 0.0
	for entry: Variant in pool:
		acc += float((entry as Dictionary).get("weight", 1.0))
		if pick <= acc:
			return str((entry as Dictionary).get("id", ""))
	var last: Dictionary = pool[pool.size() - 1]
	return str(last.get("id", ""))
# ============================================================================
# 先手判定（Skyvale关键手感）
# ============================================================================

## 敌人速度基准：随等级线性增长（4 + level）。
static func foe_speed_for_level(foe_level: int) -> int:
	return 4 + maxi(0, foe_level)


## 先手判定。要素：
## - 速度对比：margin = player_speed - foe_speed_for_level(foe_level)
## - 玩家已掌握该物种知识（opts.known）：+2，熟悉对手抢先一步
## - 敌人潜伏（opts.ambush）：-2，伏击方抢先
## - 小随机抖动 ±1.5，速度相当时拼反应
## 返回 {player_first, margin, reason, foe_speed}。只产出数据，不改战斗内核；
## 接线方把它放进 start_battle 的 context["initiative"]。
static func decide_initiative(player_speed: int, foe_level: int, rng: RandomNumberGenerator, opts: Dictionary = {}) -> Dictionary:
	var foe_speed: int = foe_speed_for_level(foe_level)
	var margin: int = player_speed - foe_speed
	var reason: String = "速度相当，拼反应"
	if player_speed > foe_speed:
		reason = "速度占优"
	elif player_speed < foe_speed:
		reason = "对方速度更快"
	var known: bool = bool(opts.get("known", false))
	var ambush: bool = bool(opts.get("ambush", false))
	if known:
		margin += 2
		reason = "熟悉对手，抢先一步"
	elif ambush:
		margin -= 2
		reason = "对手潜伏伏击"
	var jitter: float = 0.0
	if rng != null:
		jitter = rng.randf_range(-1.5, 1.5)
	var player_first: bool = (float(margin) + jitter) > 0.0
	return {
		"player_first": player_first,
		"margin": margin,
		"reason": reason,
		"foe_speed": foe_speed,
	}


## 威胁分级： foe_level - player_level。
static func threat_label(foe_level: int, player_level: int) -> String:
	var diff: int = foe_level - player_level
	if diff >= 4:
		return "极强"
	if diff >= 2:
		return "危险"
	if diff <= -2:
		return "轻松"
	return "势均力敌"


# ============================================================================
# 遭遇预览（HUD 情报）
# ============================================================================

## 返回「前方约 N 米可能有 X 级 Y（分级）」情报。
## context 可选键：position / facing（前向锥过滤，约 ±75°）/ party_level /
## party_levels / region / now。
func preview(context: Dictionary) -> Dictionary:
	var pos: Vector3 = _ctx_position(context)
	var region: String = _effective_region(context)
	var defaults: Dictionary = _enc_defaults()
	var detection: float = float(defaults.get("detection_radius", DEFAULT_DETECTION_RADIUS))
	var facing: Variant = context.get("facing", null)
	var facing_vec: Vector3 = Vector3.ZERO
	var has_facing: bool = false
	if facing is Vector3:
		facing_vec = facing as Vector3
		has_facing = true
	elif facing is Array and (facing as Array).size() == 3:
		var arr: Array = facing as Array
		facing_vec = Vector3(float(arr[0]), float(arr[1]), float(arr[2]))
		has_facing = true
	if has_facing and facing_vec.length_squared() < 0.0001:
		has_facing = false
	var party_level: int = int(context.get("party_level", 0))
	if party_level <= 0:
		var levels: Variant = context.get("party_levels", null)
		if levels is Array:
			for lv: Variant in (levels as Array):
				party_level = maxi(party_level, int(lv))
	var near: Array = []
	var idx: Dictionary = _sector_index()
	if idx.has(region):
		var rec: Dictionary = idx[region] as Dictionary
		var ids: Array = (rec.get("ids", [])) as Array
		var centers: Array = (rec.get("centers", [])) as Array
		var lvls: Array = (rec.get("levels", [])) as Array
		for i: int in range(centers.size()):
			var center: Vector3 = centers[i] as Vector3
			var dist: float = pos.distance_to(center)
			if dist > detection:
				continue
			if has_facing:
				var to_foe: Vector3 = center - pos
				if to_foe.length_squared() > 0.0001:
					var dot: float = facing_vec.normalized().dot(to_foe.normalized())
					if dot < 0.25:
						continue
			var enemy_id: String = ""
			if i < ids.size():
				enemy_id = str(ids[i])
			var foe_level: int = 1
			if i < lvls.size():
				foe_level = int(lvls[i])
			var threat: String = "未知"
			if party_level > 0:
				threat = threat_label(foe_level, party_level)
			near.append({
				"id": enemy_id,
				"name": _enemy_name(enemy_id),
				"level": foe_level,
				"distance_m": snappedf(dist, 0.1),
				"threat": threat,
				"is_boss": _is_boss(enemy_id),
			})
	near.sort_custom(func(a: Variant, b: Variant) -> bool:
		return float((a as Dictionary).get("distance_m", 0.0)) < float((b as Dictionary).get("distance_m", 0.0))
	)
	var message: String = "四周暂无野生畸变体活动迹象"
	if not near.is_empty():
		var top: Dictionary = near[0]
		var dist_m: int = int(round(float(top.get("distance_m", 0.0))))
		message = "前方约 %d 米可能有 %d 级「%s」（%s）" % [
			dist_m, int(top.get("level", 0)), str(top.get("name", "?")), str(top.get("threat", "未知"))
		]
	var cd_left: float = cooldown_remaining(context)
	return {
		"region": region,
		"region_name": region_name(region),
		"danger": region_danger(region),
		"theme": region_theme(region),
		"detection_radius": detection,
		"count": near.size(),
		"nearest": near[0] if not near.is_empty() else {},
		"list": near,
		"message": message,
		"cooldown_remaining": cd_left,
		"can_encounter": cd_left <= 0.0,
	}
# ============================================================================
# 自校验
# ============================================================================

static func self_check() -> Dictionary:
	var checks: Array = []
	var ids: Array[String] = region_ids()

	# --- 区域怪池 ---
	if not ids.is_empty():
		var pools_ok: bool = true
		for rid: String in ids:
			if region_pools(rid).is_empty():
				pools_ok = false
		checks.append({"label": "各区域怪池非空", "ok": pools_ok})
		var chap_pool: Array = region_pools("1.1")
		checks.append({"label": "chapterId 怪池（1.1）", "ok": chap_pool.size() >= 1})
		checks.append({"label": "未知区域怪池为空", "ok": region_pools("sector-nope").is_empty()})
		if not _adversaries.is_empty():
			var adv0: Dictionary = _adversaries[0] as Dictionary
			var pc0: Variant = adv0.get("patrolCenter", null)
			if pc0 is Array and (pc0 as Array).size() == 3:
				var arr0: Array = pc0 as Array
				var pos0: Vector3 = Vector3(float(arr0[0]), float(arr0[1]), float(arr0[2]))
				checks.append({"label": "region_for_position 巡逻区命中",
					"ok": region_for_position(pos0) == str(adv0.get("sectorId", ""))})
		checks.append({"label": "region_for_position 远处回退仍返回区域",
			"ok": region_for_position(Vector3(99999.0, 0.0, 99999.0)) != ""})
	else:
		checks.append({"label": "adversaries.json 缺失时安全降级",
			"ok": region_pools("sector-start").is_empty() and region_for_position(Vector3.ZERO) == ""})

	# --- 遇敌率值域与要素 ---
	if not ids.is_empty():
		var sys_a: WildEncounterSystem = WildEncounterSystem.new()
		var in_range: bool = true
		var samples: Array = [
			{"region": ids[0], "speed": 0.0, "party_level": 1, "now": 0.0},
			{"region": ids[0], "speed": 16.0, "party_level": 12, "now": 0.0},
			{"region": ids[ids.size() - 1], "speed": 8.0, "party_level": 5, "now": 0.0},
			{"region": "sector-nope", "speed": 8.0, "now": 0.0},
		]
		for ctx: Variant in samples:
			var c: float = sys_a.encounter_chance(ctx as Dictionary)
			if c < 0.0 or c > 1.0:
				in_range = false
		checks.append({"label": "encounter_chance ∈ [0,1]", "ok": in_range})
		var weak_ctx: Dictionary = {"region": ids[0], "speed": 8.0, "party_level": 1, "now": 0.0}
		var strong_ctx: Dictionary = {"region": ids[0], "speed": 8.0, "party_level": 12, "now": 0.0}
		checks.append({"label": "等级压制：强队遇敌率更低",
			"ok": sys_a.encounter_chance(strong_ctx) < sys_a.encounter_chance(weak_ctx)})
		var slow_ctx: Dictionary = {"region": ids[0], "speed": 0.0, "party_level": 3, "now": 0.0}
		var fast_ctx: Dictionary = {"region": ids[0], "speed": 18.0, "party_level": 3, "now": 0.0}
		checks.append({"label": "速度要素：跑得快遇敌率更高",
			"ok": sys_a.encounter_chance(fast_ctx) > sys_a.encounter_chance(slow_ctx)})

		# --- 固定 seed 可复现 ---
		var sys_b: WildEncounterSystem = WildEncounterSystem.new()
		var ctx_roll: Dictionary = {"region": ids[ids.size() - 1], "speed": 14.0, "party_level": 1, "now": 0.0}
		var rng1: RandomNumberGenerator = RandomNumberGenerator.new()
		rng1.seed = 20261224
		var rng2: RandomNumberGenerator = RandomNumberGenerator.new()
		rng2.seed = 20261224
		var seq1: Array = []
		var seq2: Array = []
		for i: int in range(60):
			seq1.append(sys_b.roll_encounter(ctx_roll, rng1))
			seq2.append(sys_b.roll_encounter(ctx_roll, rng2))
		var same: bool = true
		for i: int in range(seq1.size()):
			if str(seq1[i]) != str(seq2[i]):
				same = false
		var any_hit: bool = false
		for s: Variant in seq1:
			if str(s) != "":
				any_hit = true
		checks.append({"label": "固定 seed 遭遇序列可复现", "ok": same})
		checks.append({"label": "60 投至少命中一次", "ok": any_hit})
		var rng3: RandomNumberGenerator = RandomNumberGenerator.new()
		rng3.seed = 20261224
		checks.append({"label": "未知区域 roll 返回空串",
			"ok": sys_b.roll_encounter({"region": "nope", "now": 0.0}, rng3) == ""})
		checks.append({"label": "rng 为 null 安全返回空串",
			"ok": sys_b.roll_encounter(ctx_roll, null) == ""})

		# --- 冷却 ---
		var sys_c: WildEncounterSystem = WildEncounterSystem.new()
		var ctx_cd: Dictionary = {"region": ids[0], "speed": 8.0, "party_level": 1, "now": 100.0}
		sys_c.start_cooldown(ctx_cd)
		var cd_node: Variant = _region_config(ids[0]).get("cooldown_seconds", null)
		var cd_secs: float = DEFAULT_COOLDOWN_SECONDS
		if cd_node is float or cd_node is int:
			cd_secs = float(cd_node)
		checks.append({"label": "start_cooldown 后冷却计时正确",
			"ok": absf(sys_c.cooldown_remaining(ctx_cd) - cd_secs) < 1e-6})
		checks.append({"label": "冷却中遇敌率为 0", "ok": sys_c.encounter_chance(ctx_cd) == 0.0})
		var ctx_after: Dictionary = ctx_cd.duplicate()
		ctx_after["now"] = 100.0 + cd_secs + 1.0
		checks.append({"label": "冷却到期后恢复",
			"ok": sys_c.cooldown_remaining(ctx_after) == 0.0 and sys_c.encounter_chance(ctx_after) > 0.0})
		sys_c.clear_cooldown(ctx_cd)
		checks.append({"label": "clear_cooldown 生效", "ok": sys_c.cooldown_remaining(ctx_cd) == 0.0})

	# --- 先手判定 ---
	var fast_wins: int = 0
	var slow_wins: int = 0
	var trials: int = 200
	for i: int in range(trials):
		var rf: RandomNumberGenerator = RandomNumberGenerator.new()
		rf.seed = 7
		var rs: RandomNumberGenerator = RandomNumberGenerator.new()
		rs.seed = 7
		var df: Dictionary = decide_initiative(12, 3, rf)
		var ds: Dictionary = decide_initiative(6, 3, rs)
		if bool(df.get("player_first", false)):
			fast_wins += 1
		if bool(ds.get("player_first", false)):
			slow_wins += 1
	checks.append({"label": "先手单调：速度高者更易抢先",
		"ok": fast_wins == trials and fast_wins > slow_wins})
	var dn: Dictionary = decide_initiative(10, 3, null)
	checks.append({"label": "decide_initiative 容忍 null rng",
		"ok": dn.has("player_first") and int(dn.get("margin", 0)) == 3})
	var rk1: RandomNumberGenerator = RandomNumberGenerator.new()
	rk1.seed = 99
	var dk: Dictionary = decide_initiative(6, 3, rk1, {"known": true})
	var ra1: RandomNumberGenerator = RandomNumberGenerator.new()
	ra1.seed = 99
	var da: Dictionary = decide_initiative(6, 3, ra1, {"ambush": true})
	checks.append({"label": "知识 +2 / 伏击 -2 修正",
		"ok": int(dk.get("margin", 0)) == 1 and int(da.get("margin", 0)) == -3})

	# --- 威胁分级 ---
	checks.append({"label": "threat_label 四档",
		"ok": threat_label(10, 5) == "极强" and threat_label(7, 5) == "危险"
			and threat_label(5, 5) == "势均力敌" and threat_label(3, 5) == "轻松"})

	# --- 区域生态 ---
	if not ids.is_empty():
		var danger_ok: bool = true
		var theme_ok: bool = true
		for rid: String in ids:
			var dg: float = region_danger(rid)
			if dg < 0.0 or dg > 1.0:
				danger_ok = false
			var th: Dictionary = region_theme(rid)
			if not ((th.get("elements", null)) is Array):
				theme_ok = false
		checks.append({"label": "region_danger ∈ [0,1]", "ok": danger_ok})
		checks.append({"label": "region_theme 结构合法", "ok": theme_ok})
		checks.append({"label": "species_for_region 非空（habitats.json）",
			"ok": not species_for_region(ids[0]).is_empty()})
		var sys_e: WildEncounterSystem = WildEncounterSystem.new()
		if not _adversaries.is_empty():
			var adv1: Dictionary = _adversaries[0] as Dictionary
			var pc1: Variant = adv1.get("patrolCenter", null)
			if pc1 is Array and (pc1 as Array).size() == 3:
				var arr1: Array = pc1 as Array
				var pos1: Vector3 = Vector3(float(arr1[0]), float(arr1[1]), float(arr1[2]))
				var pv: Dictionary = sys_e.preview({"position": pos1, "party_level": 2, "now": 0.0})
				checks.append({"label": "preview 命中附近野怪并给出提示",
					"ok": int(pv.get("count", 0)) >= 1 and str(pv.get("message", "")) != ""})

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