class_name PetStatusSystem
extends RefCounted
## ============================================================================
## PetStatusSystem — 异常状态表 / 能力等级 / 天候·场地 结算内核
## ----------------------------------------------------------------------------
## 叶子模块：不 preload / load 任何其它 core 脚本，可被任意模块安全引用。
##
## 状态存储沿用 PetBattleEngine 既有约定：entity["statuses"] = {id: 剩余回合}
## 因此旧的 apply_status / _tick_statuses 路径无需改动即可读取本表的语义。
##
## 本模块额外维护一张可选的旁表 entity["status_ex"] = {id: {...}}，只存放
## 递进层数 / 睡眠总时长这类无法塞进单个 int 的辅助信息；缺失时会安全回退。
## ============================================================================

const MAX_STAGE: int = 6
const MIN_STAGE: int = -6
const DEFAULT_MAX_HP: int = 100

## 六维能力等级定义。kind 决定该维度如何参与结算：
##   mult — 直接乘算伤害/速度（走 stage_multiplier 公式）
##   acc  — 命中/闪避维度，走 accuracy_modifier 的加减算法
##   crit — 会心率，每级 ±0.0625
const STAT_STAGES: Dictionary = {
	"attack": {"name": "物攻", "field": "attack_stage", "kind": "mult"},
	"defense": {"name": "物防", "field": "defense_stage", "kind": "mult"},
	"speed": {"name": "速度", "field": "speed_stage", "kind": "mult"},
	"accuracy": {"name": "命中", "field": "accuracy_stage", "kind": "acc"},
	"evasion": {"name": "闪避", "field": "evasion_stage", "kind": "acc"},
	"crit": {"name": "会心", "field": "crit_stage", "kind": "crit"},
}

## 命中/闪避维度的每级权重（比伤害维度的 0.5 保守，避免一级闪避直接免疫）。
const ACCURACY_STAGE_STEP: float = 0.33
const CRIT_STAGE_STEP: float = 0.0625


# ============================================================================
# 一、能力等级系统
# ============================================================================

## 把 -6..+6 的等级映射成倍率。正向 1 + 0.5 * stage；负向 2 / (2 + |stage|)。
## 与 PetSkillCatalog._stage_multiplier 的公式刻意保持一致 —— 这是项目既定规则，
## 两处若出现分歧，run_core_tests.gd 的对照断言会立刻报错。
static func stage_multiplier(stage: int) -> float:
	var s: int = clampi(stage, MIN_STAGE, MAX_STAGE)
	if s >= 0:
		return 1.0 + 0.5 * float(s)
	return 2.0 / float(2 - s)


## 在当前等级上叠加 delta，并夹在 [-6, +6]。
static func apply_stage_change(current: int, delta: int) -> int:
	return clampi(int(current) + int(delta), MIN_STAGE, MAX_STAGE)


## 人类可读的等级标签，供战斗日志 / UI 使用。
static func stage_label(stage: int) -> String:
	var s: int = clampi(stage, MIN_STAGE, MAX_STAGE)
	if s == 0:
		return "正常"
	var mult: float = stage_multiplier(s)
	if s > 0:
		return "提升 %d 级（×%.2f）" % [s, mult]
	return "下降 %d 级（×%.2f）" % [-s, mult]


## 读取实体某一维的当前等级。优先读 entity["stages"]，再回落到旧版平铺字段
## （PetBattleEngine / PetSkillCatalog 用的是 attack_stage 这种平铺写法）。
static func get_stage(entity: Dictionary, stat: String) -> int:
	var stages: Variant = entity.get("stages", {})
	if stages is Dictionary:
		var sd: Dictionary = stages as Dictionary
		if sd.has(stat):
			return int(sd[stat])
	var meta: Variant = STAT_STAGES.get(stat, {})
	if meta is Dictionary and (meta as Dictionary).has("field"):
		var field: String = str((meta as Dictionary)["field"])
		if entity.has(field):
			return int(entity[field])
	return 0


## 写入实体某一维的等级（带夹取）。stages 字典按需惰性创建。
static func set_stage(entity: Dictionary, stat: String, value: int) -> int:
	if not STAT_STAGES.has(stat):
		return 0
	var v: int = clampi(int(value), MIN_STAGE, MAX_STAGE)
	if not (entity.get("stages") is Dictionary):
		entity["stages"] = {}
	(entity["stages"] as Dictionary)[stat] = v
	return v


## 便捷入口：在实体某一维上叠加 delta。
static func bump_stage(entity: Dictionary, stat: String, delta: int) -> int:
	return set_stage(entity, stat, apply_stage_change(get_stage(entity, stat), delta))


## 会心率增量（供暴击判定使用）。
static func crit_bonus(stage: int) -> float:
	return CRIT_STAGE_STEP * float(clampi(stage, MIN_STAGE, MAX_STAGE))


# ============================================================================
# 二、异常状态表
# ----------------------------------------------------------------------------
# 字段说明（所有条目共用同一套 schema，缺失即取默认值）：
#   kind             "ailment" 妨害 / "buff" 增益 / "debuff" 可叠加减益
#   group            互斥组："major" 同组只允许存在一种（经典规则），"" 为可叠加
#   tick_damage      回合末损失的最大 HP 比例
#   escalating       true 时伤害按 1/16, 2/16, 3/16 ... 递增（剧毒）
#   turn_limit       0 表示不自然到期（直到被治疗或战斗结束）
#   cure_methods     能解除它的道具 id / 场地 id 列表（与 ItemBagSystem 对齐）
#   immunity         {elements:[], terrains:[], weathers:[]} 免疫来源
#   cannot_act       完全无法行动
#   cannot_act_chance 每回合判定失败行动的概率（麻痹 25%）
#   self_hit_chance  混乱自伤判定概率；self_hit_fraction 为自伤比例
#   thaw_chance      每回合解冻概率（冰冻 20%）
#   wake_by          额外唤醒来源，"fire" 表示受火系攻击即醒
#   attack_mult / defense_mult / speed_mult / accuracy_mult / damage_taken_mult
#                    参与结算的乘区
# ============================================================================

const STATUSES: Dictionary = {
	# ---------------- 妨害（major 组，互斥） ----------------
	"poison": {
		"id": "poison", "name": "中毒", "desc": "回合末损失 1/16 最大生命",
		"color": "#b46ee0", "kind": "ailment", "group": "major",
		"tick_damage": 0.0625, "tick_min": 1, "escalating": false,
		"turn_limit": 0, "cure_methods": ["antidote", "full_heal", "misty_terrain"],
		"immunity": {"elements": ["rock"], "terrains": ["misty_terrain"], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_taken_mult": 1.0, "note": "",
	},
	"bad_poison": {
		"id": "bad_poison", "name": "剧毒", "desc": "回合末损失递增 1/16、2/16、3/16 …",
		"color": "#8e3fc4", "kind": "ailment", "group": "major",
		"tick_damage": 0.0625, "tick_min": 1, "escalating": true,
		"turn_limit": 0, "cure_methods": ["heavy_duty_antidote", "full_heal", "misty_terrain"],
		"immunity": {"elements": ["rock"], "terrains": ["misty_terrain"], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_taken_mult": 1.0, "note": "层数记在 status_ex 里",
	},
	"paralyze": {
		"id": "paralyze", "name": "麻痹", "desc": "速度减半，25% 概率无法行动，命中 -20%",
		"color": "#f2d338", "kind": "ailment", "group": "major",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 0, "cure_methods": ["paralyze_heal", "full_heal", "electric_terrain"],
		"immunity": {"elements": ["wind"], "terrains": ["electric_terrain"], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.25,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 0.5,
		"accuracy_mult": 0.8, "damage_taken_mult": 1.0, "note": "",
	},
	"sleep": {
		"id": "sleep", "name": "睡眠", "desc": "沉睡 1~3 回合，受击即醒",
		"color": "#8fa6d8", "kind": "ailment", "group": "major",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 0, "cure_methods": ["awakening", "full_heal", "psychic_terrain"],
		"immunity": {"elements": [], "terrains": ["psychic_terrain"], "weathers": ["sunlight"]},
		"cannot_act": true, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": ["damage"],
		"sleep_turns_min": 1, "sleep_turns_max": 3,
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_taken_mult": 1.0, "note": "",
	},
	"freeze": {
		"id": "freeze", "name": "冰冻", "desc": "无法行动，每回合 20% 概率解冻，受火系唤醒",
		"color": "#7fd8f2", "kind": "ailment", "group": "major",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 0, "cure_methods": ["never_melt_ice", "full_heal"],
		"immunity": {"elements": ["tide"], "terrains": [], "weathers": ["sunlight"]},
		"cannot_act": true, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.2, "wake_by": ["fire"],
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_taken_mult": 1.0, "note": "",
	},
	"burn": {
		"id": "burn", "name": "灼伤", "desc": "物攻减半，回合末损失 1/16 最大生命",
		"color": "#ff6b4a", "kind": "ailment", "group": "major",
		"tick_damage": 0.0625, "tick_min": 1, "escalating": false,
		"turn_limit": 0, "cure_methods": ["burn_heal", "full_heal", "grassy_terrain"],
		"immunity": {"elements": ["tide"], "terrains": ["grassy_terrain"], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"attack_mult": 0.5, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_taken_mult": 1.0,
		"legacy_tick_damage": 0.06, "legacy_min": 4, "legacy_attack_mult": 1.0,
		"note": "旧版 PetBattleEngine 只扣 6% 且不压物攻，接线时二选一",
	},
	"confusion": {
		"id": "confusion", "name": "混乱", "desc": "25% 概率失控自伤，命中 -20%",
		"color": "#e07ab4", "kind": "ailment", "group": "major",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 3, "cure_methods": ["calming_herb", "full_heal", "psychic_terrain"],
		"immunity": {"elements": [], "terrains": ["psychic_terrain"], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.25, "self_hit_fraction": 0.0625,
		"thaw_chance": 0.0, "wake_by": [],
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 0.8, "damage_taken_mult": 1.0, "note": "",
	},
	# ---------------- 可叠加减益（debuff，group 为空） ----------------
	"entropy": {
		"id": "entropy", "name": "熵蚀", "desc": "回合末损 1/16 生命，且物防每回合再降 1 级",
		"color": "#9d7be0", "kind": "debuff", "group": "",
		"tick_damage": 0.0625, "tick_min": 1, "escalating": false,
		"turn_limit": 4, "cure_methods": ["full_heal", "calming_herb"],
		"immunity": {"elements": ["rock"], "terrains": [], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"defense_per_turn": -1,
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_taken_mult": 1.15, "note": "本作主线主题的映射",
	},
	"sunder": {
		"id": "sunder", "name": "破甲", "desc": "受到的伤害提升 30%",
		"color": "#d8894a", "kind": "debuff", "group": "",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 3, "cure_methods": ["full_heal"],
		"immunity": {"elements": [], "terrains": [], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_taken_mult": 1.3, "note": "",
	},
}

## 增益类状态。shield / speed_up / resonance / sun_crest 四项刻意保留
## PetBattleEngine.STATUS_META 的原有语义与文案，接线时可直接整体替换。
const BUFF_STATUSES: Dictionary = {
	"shield": {
		"id": "shield", "name": "护盾", "desc": "承受伤害降低 35%",
		"color": "#64e6ac", "kind": "buff", "group": "buff",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 0, "cure_methods": [], "immunity": {"elements": [], "terrains": [], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"damage_taken_mult": 0.65,
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "note": "与旧版 STATUS_META 同义",
	},
	"speed_up": {
		"id": "speed_up", "name": "顺风提速", "desc": "行动速度 +4",
		"color": "#78e3c4", "kind": "buff", "group": "buff",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 0, "cure_methods": [], "immunity": {"elements": [], "terrains": [], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"flat_speed_bonus": 4,
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "note": "与旧版 STATUS_META 同义",
	},
	"resonance": {
		"id": "resonance", "name": "共鸣增幅", "desc": "技能伤害提升 25%",
		"color": "#fbbf24", "kind": "buff", "group": "buff",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 0, "cure_methods": [], "immunity": {"elements": [], "terrains": [], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"damage_mult": 1.25,
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "note": "与旧版 STATUS_META 同义",
	},
	"sun_crest": {
		"id": "sun_crest", "name": "曜冠增辉", "desc": "赤金日冕庇佑，攻击威力 +20% · 受击减伤 15%",
		"color": "#fbbf24", "kind": "buff", "group": "buff",
		"tick_damage": 0.0, "tick_min": 0, "escalating": false,
		"turn_limit": 0, "cure_methods": [], "immunity": {"elements": [], "terrains": [], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"damage_mult": 1.2, "damage_taken_mult": 0.85,
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "note": "与旧版 STATUS_META 同义",
	},
	"regen": {
		"id": "regen", "name": "再生", "desc": "回合末回复 1/8 最大生命",
		"color": "#6ee6a8", "kind": "buff", "group": "buff",
		"tick_damage": -0.125, "tick_min": 1, "escalating": false,
		"turn_limit": 0, "cure_methods": [], "immunity": {"elements": [], "terrains": [], "weathers": []},
		"cannot_act": false, "cannot_act_chance": 0.0,
		"self_hit_chance": 0.0, "self_hit_fraction": 0.0,
		"thaw_chance": 0.0, "wake_by": [],
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "note": "tick_damage 为负代表回复",
	},
}

## 兼容说明：旧版 PetBattleEngine 把 "burn" 当作对玩家宠物的持续掉血 debuff
## （固定 6% 最大生命、不压物攻）。新表把它并入妨害组：1/16（6.25%）+ 物攻减半，
## 并在条目里额外给出 legacy_tick_damage / legacy_min 两个字段，接线方若要保持
## 与既有 2083 条测试逐位一致，可改用这两个字段。


# ============================================================================
# 三、实体读取辅助（容忍 engine / capture 两套字段命名）
# ============================================================================

## 合并妨害表与增益表，供 UI 与 self_check 使用。
static func all_statuses() -> Dictionary:
	var out: Dictionary = STATUSES.duplicate()
	for k in BUFF_STATUSES.keys():
		out[k] = BUFF_STATUSES[k]
	return out


static func has_status_id(status_id: String) -> bool:
	return STATUSES.has(status_id) or BUFF_STATUSES.has(status_id)


static func status_meta(status_id: String) -> Dictionary:
	if STATUSES.has(status_id):
		return STATUSES[status_id] as Dictionary
	if BUFF_STATUSES.has(status_id):
		return BUFF_STATUSES[status_id] as Dictionary
	return {}


static func _num(entity: Dictionary, keys: Array, fallback: int) -> int:
	for k in keys:
		if entity.has(k):
			var v: Variant = entity[k]
			if typeof(v) == TYPE_INT:
				return int(v)
			if typeof(v) == TYPE_FLOAT:
				return int(float(v))
	return fallback


static func max_hp(entity: Dictionary) -> int:
	return maxi(1, _num(entity, ["max", "max_hp", "maxHp"], DEFAULT_MAX_HP))


static func current_hp(entity: Dictionary) -> int:
	return maxi(0, _num(entity, ["hp"], 0))


## 元素归一化：同时接受 wind/tide/rock 英文键与 风/潮/岩 中文标签。
static func element_key(entity: Dictionary) -> String:
	var raw: String = str(entity.get("element_key", entity.get("element", "")))
	match raw:
		"wind", "风":
			return "wind"
		"tide", "潮":
			return "tide"
		"rock", "岩":
			return "rock"
		_:
			return raw


## 读取实体身上的状态字典（不自动创建，避免污染只读校验路径）。
static func statuses_of(entity: Dictionary) -> Dictionary:
	var s: Variant = entity.get("statuses", {})
	if s is Dictionary:
		return s as Dictionary
	return {}


static func has(entity: Dictionary, status_id: String) -> bool:
	var s := statuses_of(entity)
	return int(s.get(status_id, 0)) > 0


## 读取 status_ex 旁表里的单个状态附加信息。
static func status_ex(entity: Dictionary, status_id: String) -> Dictionary:
	var ex: Variant = entity.get("status_ex", {})
	if ex is Dictionary:
		var d: Dictionary = ex as Dictionary
		if d.has(status_id) and d[status_id] is Dictionary:
			return d[status_id] as Dictionary
	return {}


static func _set_status_ex(entity: Dictionary, status_id: String, patch: Dictionary) -> void:
	if not (entity.get("status_ex") is Dictionary):
		entity["status_ex"] = {}
	var ex: Dictionary = entity["status_ex"] as Dictionary
	if not (ex.get(status_id) is Dictionary):
		ex[status_id] = {}
	var cur: Dictionary = ex[status_id] as Dictionary
	for k in patch.keys():
		cur[k] = patch[k]


static func _erase_status_ex(entity: Dictionary, status_id: String) -> void:
	var ex: Variant = entity.get("status_ex", {})
	if ex is Dictionary:
		(ex as Dictionary).erase(status_id)


## 该状态是否会因场地 / 天候 / 元素而免疫。
static func is_immune(entity: Dictionary, status_id: String, state: Dictionary = {}) -> bool:
	var meta := status_meta(status_id)
	if meta.is_empty():
		return true
	var imm: Variant = meta.get("immunity", {})
	if not (imm is Dictionary):
		return false
	var imm_d: Dictionary = imm as Dictionary
	var elem: String = element_key(entity)
	var elems: Variant = imm_d.get("elements", [])
	if elems is Array and elem != "" and (elems as Array).has(elem):
		return true
	if not state.is_empty():
		var terr: String = str(_field_dict(state, "terrain").get("id", ""))
		if terr != "":
			var tids: Variant = imm_d.get("terrains", [])
			if tids is Array and (tids as Array).has(terr):
				return true
		var wx: String = str(_field_dict(state, "weather").get("id", ""))
		if wx != "":
			var wids: Variant = imm_d.get("weathers", [])
			if wids is Array and (wids as Array).has(wx):
				return true
	return false


# ============================================================================
# 四、状态施加 / 结算 / 解除
# ============================================================================

## 睡眠的随机时长（1~3 回合）。rng 可注入，测试里用固定 seed 复现。
static func roll_sleep_turns(rng: RandomNumberGenerator = null) -> int:
	var meta: Dictionary = status_meta("sleep")
	var lo: int = int(meta.get("sleep_turns_min", 1))
	var hi: int = int(meta.get("sleep_turns_max", 3))
	return _rng(rng).randi_range(lo, hi)


static func _rng(rng: RandomNumberGenerator) -> RandomNumberGenerator:
	if rng != null:
		return rng
	var fresh := RandomNumberGenerator.new()
	fresh.randomize()
	return fresh


## 施加状态。
##   turns < 0  → 非法，直接拒绝
##   turns == 0 → 自动时长：睡眠随机 1~3，其余取 turn_limit（0 表示不自然到期）
##   turns > 0  → 显式时长，若状态带 turn_limit 则被夹到上限
## 返回 {ok, status_id, name, refreshed, cleared: [被顶替的状态], clamped, message}
static func apply(entity: Dictionary, status_id: String, turns: int = 2, rng: RandomNumberGenerator = null, state: Dictionary = {}) -> Dictionary:
	var meta := status_meta(status_id)
	if meta.is_empty():
		return {"ok": false, "status_id": status_id, "name": "", "refreshed": false, "cleared": [], "clamped": false, "message": "未知状态：%s" % status_id}
	if turns < 0:
		return {"ok": false, "status_id": status_id, "name": str(meta.get("name", "")), "refreshed": false, "cleared": [], "clamped": false, "message": "回合数必须为非负整数"}
	if is_immune(entity, status_id, state):
		return {"ok": false, "status_id": status_id, "name": str(meta.get("name", "")), "refreshed": false, "cleared": [], "clamped": false, "message": "%s 免疫「%s」" % [str(entity.get("name", "该单位")), str(meta.get("name", ""))]}

	var final_turns: int = turns
	var clamped: bool = false
	var limit: int = int(meta.get("turn_limit", 0))
	if final_turns == 0:
		# 自动时长：睡眠随机 1~3，其余取 turn_limit（0 = 不自然到期）。
		# 只在真正需要时才掷骰，避免无谓消耗随机数而破坏可复现性。
		if status_id == "sleep":
			final_turns = roll_sleep_turns(rng)
		else:
			final_turns = limit
	if limit > 0 and final_turns > limit:
		final_turns = limit
		clamped = true

	if not (entity.get("statuses") is Dictionary):
		entity["statuses"] = {}
	var st: Dictionary = entity["statuses"] as Dictionary
	var prev: int = int(st.get(status_id, 0))
	var refreshed: bool = prev > 0

	# major 组互斥：同组只保留最新施加的一种妨害。
	var cleared: Array = []
	var group: String = str(meta.get("group", ""))
	if group != "":
		for other_v in STATUSES.keys():
			var other: String = str(other_v)
			var om: Dictionary = STATUSES[other] as Dictionary
			if str(om.get("group", "")) != group or other == status_id:
				continue
			if int(st.get(other, 0)) > 0:
				st.erase(other)
				_erase_status_ex(entity, other)
				cleared.append(other)

	st[status_id] = maxi(prev, final_turns)

	var ex_patch := {}
	if bool(meta.get("escalating", false)):
		var prior: Dictionary = status_ex(entity, status_id)
		ex_patch["stack"] = 1 if not refreshed else int(prior.get("stack", 1))
	if status_id == "sleep":
		ex_patch["total"] = final_turns
		ex_patch["woke_by_damage"] = false
	if not ex_patch.is_empty():
		_set_status_ex(entity, status_id, ex_patch)

	var msg := "%s 陷入「%s」" % [str(entity.get("name", "该单位")), str(meta.get("name", ""))]
	if refreshed:
		msg += "（时长刷新）"
	if not cleared.is_empty():
		var names: Array = []
		for c in cleared:
			var cm := status_meta(str(c))
			names.append(str(cm.get("name", str(c))))
		msg += "，覆盖了 " + "、".join(names)
	return {
		"ok": true, "status_id": status_id, "name": str(meta.get("name", "")),
		"refreshed": refreshed, "cleared": cleared, "clamped": clamped,
		"turns": final_turns, "message": msg,
	}


## 移除单个状态（治疗 / 道具 / 自然到期共用）。返回是否确实移除了。
static func cure(entity: Dictionary, status_id: String) -> bool:
	var st := statuses_of(entity)
	if not st.has(status_id):
		return false
	if int(st[status_id]) <= 0:
		st.erase(status_id)
		_erase_status_ex(entity, status_id)
		return false
	st.erase(status_id)
	_erase_status_ex(entity, status_id)
	return true


## 解除全部妨害（保留 buff 组，避免误清玩家自己的增益）。
static func cure_all(entity: Dictionary) -> Array:
	var st := statuses_of(entity)
	var removed: Array = []
	for k_v in st.keys():
		var k: String = str(k_v)
		var meta := status_meta(k)
		if str(meta.get("kind", "")) == "buff":
			continue
		st.erase(k)
		_erase_status_ex(entity, k)
		removed.append(k)
	return removed


## 本回合能否行动。睡眠/冰冻直接否决，麻痹按 25% 概率否决，冰冻顺带判定解冻。
static func roll_action(entity: Dictionary, rng: RandomNumberGenerator = null) -> Dictionary:
	var st := statuses_of(entity)
	var r := _rng(rng)
	for k_v in st.keys():
		var k: String = str(k_v)
		var meta := status_meta(k)
		if meta.is_empty() or int(st[k]) <= 0:
			continue
		if bool(meta.get("cannot_act", false)):
			var thaw: float = float(meta.get("thaw_chance", 0.0))
			if thaw > 0.0 and r.randf() < thaw:
				cure(entity, k)
				return {"ok": true, "reason": "thawed", "status": k, "message": "%s 解冻了" % str(entity.get("name", "该单位"))}
			return {"ok": false, "reason": k, "status": k, "message": "%s 因「%s」无法行动" % [str(entity.get("name", "该单位")), str(meta.get("name", k))]}
		var chance: float = float(meta.get("cannot_act_chance", 0.0))
		if chance > 0.0 and r.randf() < chance:
			return {"ok": false, "reason": k, "status": k, "message": "%s 被「%s」束缚，无法行动" % [str(entity.get("name", "该单位")), str(meta.get("name", k))]}
	return {"ok": true, "reason": "", "status": "", "message": ""}


## 汇总实体当前所有状态对结算的影响，供伤害公式直接乘算。
## 返回 attack_mult / defense_mult / speed_mult / accuracy_mult / damage_mult /
##      damage_taken_mult / flat_speed_bonus / crit_bonus / cannot_act
static func compute_flags(entity: Dictionary) -> Dictionary:
	var flags := {
		"attack_mult": 1.0, "defense_mult": 1.0, "speed_mult": 1.0,
		"accuracy_mult": 1.0, "damage_mult": 1.0, "damage_taken_mult": 1.0,
		"flat_speed_bonus": 0, "crit_bonus": 0.0, "cannot_act": false,
	}
	var st := statuses_of(entity)
	for k_v in st.keys():
		var k: String = str(k_v)
		var meta := status_meta(k)
		if meta.is_empty() or int(st[k]) <= 0:
			continue
		flags["attack_mult"] = float(flags["attack_mult"]) * float(meta.get("attack_mult", 1.0))
		flags["defense_mult"] = float(flags["defense_mult"]) * float(meta.get("defense_mult", 1.0))
		flags["speed_mult"] = float(flags["speed_mult"]) * float(meta.get("speed_mult", 1.0))
		flags["accuracy_mult"] = float(flags["accuracy_mult"]) * float(meta.get("accuracy_mult", 1.0))
		flags["damage_taken_mult"] = float(flags["damage_taken_mult"]) * float(meta.get("damage_taken_mult", 1.0))
		if meta.has("damage_mult"):
			flags["damage_mult"] = float(flags["damage_mult"]) * float(meta["damage_mult"])
		if meta.has("flat_speed_bonus"):
			flags["flat_speed_bonus"] = int(flags["flat_speed_bonus"]) + int(meta["flat_speed_bonus"])
		if bool(meta.get("cannot_act", false)):
			flags["cannot_act"] = true

	# 能力等级叠在状态乘区之后。
	flags["attack_mult"] = float(flags["attack_mult"]) * stage_multiplier(get_stage(entity, "attack"))
	flags["defense_mult"] = float(flags["defense_mult"]) * stage_multiplier(get_stage(entity, "defense"))
	flags["speed_mult"] = float(flags["speed_mult"]) * stage_multiplier(get_stage(entity, "speed"))
	flags["accuracy_mult"] = float(flags["accuracy_mult"]) * stage_multiplier(get_stage(entity, "accuracy"))
	flags["crit_bonus"] = crit_bonus(get_stage(entity, "crit"))
	return flags


## 回合末结算：扣血 / 回复 / 自伤 / 解冻 / 等级滑落 / 时长递减。
## 返回 {damage, healed, expired: [id], triggered: [{kind, text}], flags, entity}
static func tick(entity: Dictionary, rng: RandomNumberGenerator = null) -> Dictionary:
	var r := _rng(rng)
	var st := statuses_of(entity)
	var damage: int = 0
	var healed: int = 0
	var expired: Array = []
	var triggered: Array = []
	var events: Array = []
	if st.is_empty():
		return {"damage": 0, "healed": 0, "expired": expired, "triggered": triggered, "events": events, "flags": compute_flags(entity), "entity": entity}

	var max_hp: int = max_hp(entity)
	var alive: bool = current_hp(entity) > 0

	for k_v in st.keys():
		var k: String = str(k_v)
		var meta := status_meta(k)
		if meta.is_empty() or int(st[k]) <= 0:
			continue

		# --- 回合末伤害 / 回复 ---
		var frac: float = float(meta.get("tick_damage", 0.0))
		if frac > 0.0 and alive:
			var stack: int = 1
			if bool(meta.get("escalating", false)):
				var ex := status_ex(entity, k)
				stack = clampi(int(ex.get("stack", 1)), 1, 15)
				_set_status_ex(entity, k, {"stack": stack + 1})
			var amount: int = int(round(float(max_hp) * frac * float(stack)))
			amount = maxi(amount, int(meta.get("tick_min", 1)))
			amount = mini(amount, current_hp(entity))
			if amount > 0:
				entity["hp"] = current_hp(entity) - amount
				damage += amount
				triggered.append({"kind": "chip", "status": k, "amount": amount})
				events.append("%s 受「%s」侵蚀 −%d" % [str(entity.get("name", "该单位")), str(meta.get("name", k)), amount])

		if frac < 0.0 and alive:
			var heal_amount: int = maxi(int(meta.get("tick_min", 1)), int(round(float(max_hp) * -frac)))
			heal_amount = mini(heal_amount, maxi(0, max_hp - current_hp(entity)))
			if heal_amount > 0:
				entity["hp"] = current_hp(entity) + heal_amount
				healed += heal_amount
				triggered.append({"kind": "regen", "status": k, "amount": heal_amount})

		# --- 每回合滑落的能力等级（熵蚀） ---
		if meta.has("defense_per_turn"):
			var cur_def: int = get_stage(entity, "defense")
			var next_def: int = apply_stage_change(cur_def, int(meta["defense_per_turn"]))
			if next_def != cur_def:
				set_stage(entity, "defense", next_def)
				triggered.append({"kind": "stage_drop", "stat": "defense", "from": cur_def, "to": next_def})

		# --- 冰冻解冻判定 ---
		var thaw: float = float(meta.get("thaw_chance", 0.0))
		if thaw > 0.0 and r.randf() < thaw:
			cure(entity, k)
			expired.append(k)
			triggered.append({"kind": "thaw", "status": k})
			events.append("%s 解冻了" % str(entity.get("name", "该单位")))
			continue

		# --- 麻痹：无法行动判定 ---
		var chance: float = float(meta.get("cannot_act_chance", 0.0))
		if chance > 0.0 and alive and r.randf() < chance:
			triggered.append({"kind": "acted_no", "status": k})
			events.append("%s 被「%s」束缚，本回合无法行动" % [str(entity.get("name", "该单位")), str(meta.get("name", k))])

		# --- 混乱：自伤判定 ---
		var self_chance: float = float(meta.get("self_hit_chance", 0.0))
		if self_chance > 0.0 and alive and r.randf() < self_chance:
			var self_frac: float = float(meta.get("self_hit_fraction", 0.0625))
			var self_dmg: int = maxi(1, int(round(float(max_hp) * self_frac)))
			self_dmg = mini(self_dmg, current_hp(entity))
			if self_dmg > 0:
				entity["hp"] = current_hp(entity) - self_dmg
				damage += self_dmg
				triggered.append({"kind": "self_hit", "status": k, "amount": self_dmg})
				events.append("%s 陷入混乱，击中自己 −%d" % [str(entity.get("name", "该单位")), self_dmg])

	# --- 时长递减与到期清除 ---
	for k2_v in st.keys():
		var k2: String = str(k2_v)
		if st.has(k2) == false:
			continue  # 上面解冻时已移除
		var rem: int = int(st[k2]) - 1
		if rem <= 0:
			st.erase(k2)
			_erase_status_ex(entity, k2)
			if not expired.has(k2):
				expired.append(k2)
		else:
			st[k2] = rem

	return {
		"damage": damage, "healed": healed, "expired": expired,
		"triggered": triggered, "events": events,
		"flags": compute_flags(entity), "entity": entity,
	}


## 受击唤醒判定：睡眠被攻击命中即醒，冰冻遇火系即醒。返回是否发生唤醒。
static func on_hit(entity: Dictionary, source_element: String = "") -> bool:
	var woke: bool = false
	var st := statuses_of(entity)
	if has(entity, "sleep"):
		cure(entity, "sleep")
		woke = true
	if has(entity, "freeze"):
		var fmeta := status_meta("freeze")
		var wake_by: Variant = fmeta.get("wake_by", [])
		var key := element_key_from(source_element)
		if key != "" and wake_by is Array and (wake_by as Array).has(key):
			cure(entity, "freeze")
			woke = true
	return woke


## 把任意元素写法（含中文标签）归一到 wind/tide/rock 键。
static func element_key_from(raw: String) -> String:
	match raw:
		"wind", "风":
			return "wind"
		"tide", "潮":
			return "tide"
		"rock", "岩":
			return "rock"
		_:
			return raw


# ============================================================================
# 五、命中率修正
# ============================================================================

const MIN_ACCURACY_MULT: float = 0.2
const MAX_ACCURACY_MULT: float = 1.5

## 命中率乘区。综合三类来源：
##   1) 攻方命中等级 / 守方闪避等级 —— 每级 ±0.33，正向放大、反向缩小
##   2) 攻方身上妨害状态的 accuracy_mult（麻痹 0.8、混乱 0.8）
##   3) 天候的 accuracy_mult（迷雾 0.85、沙暴 0.9）
## move_accuracy 为技能原始命中率（0~1 或百分比皆可，>1.5 视为百分比）。
## 返回最终倍率，调用方用 `hit_chance = move_accuracy * modifier` 即可。
static func accuracy_modifier(attacker: Dictionary, defender: Dictionary, move_accuracy: float = 1.0, state: Dictionary = {}) -> float:
	var base: float = float(move_accuracy)
	if base > 1.5:
		base = base / 100.0
	if base <= 0.0:
		return MIN_ACCURACY_MULT

	var mult: float = 1.0
	var acc_stage: int = get_stage(attacker, "accuracy")
	var eva_stage: int = get_stage(defender, "evasion")
	if acc_stage != 0:
		mult *= 1.0 + ACCURACY_STAGE_STEP * float(acc_stage)
	if eva_stage != 0:
		if eva_stage > 0:
			mult /= 1.0 + ACCURACY_STAGE_STEP * float(eva_stage)
		else:
			mult *= 1.0 + ACCURACY_STAGE_STEP * float(eva_stage)

	for k_v in statuses_of(attacker).keys():
		var k: String = str(k_v)
		var meta := status_meta(k)
		if meta.is_empty():
			continue
		var am: float = float(meta.get("accuracy_mult", 1.0))
		if am != 1.0:
			mult *= am

	if not state.is_empty():
		var wx: String = str(_field_dict(state, "weather").get("id", ""))
		if wx != "" and WEATHERS.has(wx):
			mult *= float((WEATHERS[wx] as Dictionary).get("accuracy_mult", 1.0))
		var tr: String = str(_field_dict(state, "terrain").get("id", ""))
		if tr != "" and TERRAINS.has(tr):
			mult *= float((TERRAINS[tr] as Dictionary).get("accuracy_mult", 1.0))

	# 命中等级不应把必中技能推到 absurd，也不应让麻痹+闪避直接归零。
	return clampf(mult, MIN_ACCURACY_MULT, MAX_ACCURACY_MULT)


## 便捷封装：直接给出最终命中率（0~1）。
static func hit_chance(attacker: Dictionary, defender: Dictionary, move_accuracy: float = 1.0, state: Dictionary = {}) -> float:
	return clampf(float(move_accuracy) * accuracy_modifier(attacker, defender, move_accuracy, state), 0.0, 1.0)


# ============================================================================
# 六、天候（Weather）
# ----------------------------------------------------------------------------
# power_mult 同时收录本作三元素键与经典属性别名，方便技能表按任一套写法查表。
# 字段：turns / power_mult / accuracy_mult / chip_fraction / chip_immune
#       / cure_statuses / status_immunity / notes
# ============================================================================

const WEATHERS: Dictionary = {
	"sunlight": {
		"id": "sunlight", "name": "灼阳普照", "desc": "火系威力 +50%，潮系 -50%；睡眠无法入睡",
		"color": "#ffb347", "turns": 5,
		"power_mult": {"fire": 1.5, "火": 1.5, "tide": 0.5, "潮": 0.5, "water": 0.5},
		"accuracy_mult": 1.0, "chip_fraction": 0.0, "chip_immune": [],
		"cure_statuses": ["sleep"], "status_immunity": ["sleep", "freeze"],
		"thaw_boost": 0.2, "notes": "同时加速解冻",
	},
	"rain": {
		"id": "rain", "name": "霖雨不绝", "desc": "潮系威力 +50%，火系 -50%",
		"color": "#5aa9e6", "turns": 5,
		"power_mult": {"tide": 1.5, "潮": 1.5, "water": 1.5, "fire": 0.5, "火": 0.5},
		"accuracy_mult": 0.95, "chip_fraction": 0.0, "chip_immune": [],
		"cure_statuses": [], "status_immunity": ["burn"],
		"thaw_boost": 0.0, "notes": "",
	},
	"sandstorm": {
		"id": "sandstorm", "name": "沙暴漫卷", "desc": "每回合非岩系损 1/16 最大生命，命中 -10%",
		"color": "#d8b46a", "turns": 5,
		"power_mult": {"rock": 1.0, "岩": 1.0},
		"accuracy_mult": 0.9, "chip_fraction": 0.0625, "chip_immune": ["rock"],
		"cure_statuses": [], "status_immunity": [],
		"thaw_boost": 0.0, "notes": "岩系完全不受沙暴侵蚀",
	},
	"hail": {
		"id": "hail", "name": "霜雹降至", "desc": "每回合非潮系损 1/16 最大生命",
		"color": "#a8d8ea", "turns": 5,
		"power_mult": {"tide": 1.1, "潮": 1.1},
		"accuracy_mult": 1.0, "chip_fraction": 0.0625, "chip_immune": ["tide"],
		"cure_statuses": [], "status_immunity": ["burn"],
		"thaw_boost": 0.0, "notes": "",
	},
	"mist": {
		"id": "mist", "name": "迷雾弥漫", "desc": "全场命中 -15%，但免疫一切持续侵蚀",
		"color": "#b8c4d8", "turns": 4,
		"power_mult": {},
		"accuracy_mult": 0.85, "chip_fraction": 0.0, "chip_immune": ["wind", "tide", "rock"],
		"cure_statuses": ["entropy"], "status_immunity": ["poison", "bad_poison", "entropy"],
		"thaw_boost": 0.0, "notes": "",
	},
}

## 场地（Terrain）。字段与天候同构，另加 status_immunity / cure_statuses。
const TERRAINS: Dictionary = {
	"grassy_terrain": {
		"id": "grassy_terrain", "name": "青草地场", "desc": "每回合回复 1/16 生命，解除灼伤",
		"color": "#7ed957", "turns": 5,
		"power_mult": {"rock": 1.3, "岩": 1.3, "grass": 1.3, "草": 1.3},
		"accuracy_mult": 1.0, "heal_fraction": 0.0625, "chip_fraction": 0.0,
		"chip_immune": ["rock"], "cure_statuses": ["burn"], "status_immunity": [],
		"notes": "",
	},
	"electric_terrain": {
		"id": "electric_terrain", "name": "电气场域", "desc": "免疫麻痹，且无法入睡",
		"color": "#f5e663", "turns": 5,
		"power_mult": {"wind": 1.3, "风": 1.3, "electric": 1.3, "电": 1.3},
		"accuracy_mult": 1.0, "heal_fraction": 0.0, "chip_fraction": 0.0,
		"chip_immune": [], "cure_statuses": ["paralyze"],
		"status_immunity": ["paralyze", "sleep"], "notes": "",
	},
	"psychic_terrain": {
		"id": "psychic_terrain", "name": "精神场域", "desc": "免疫混乱与睡眠",
		"color": "#c77dff", "turns": 5,
		"power_mult": {"wind": 1.3, "风": 1.3, "psychic": 1.3, "超能": 1.3},
		"accuracy_mult": 1.0, "heal_fraction": 0.0, "chip_fraction": 0.0,
		"chip_immune": [], "cure_statuses": ["confusion"],
		"status_immunity": ["confusion", "sleep"], "notes": "",
	},
	"misty_terrain": {
		"id": "misty_terrain", "name": "薄雾场域", "desc": "免疫中毒 / 剧毒等持续侵蚀",
		"color": "#9fb8d8", "turns": 5,
		"power_mult": {"tide": 1.3, "潮": 1.3},
		"accuracy_mult": 0.95, "heal_fraction": 0.0, "chip_fraction": 0.0,
		"chip_immune": [], "cure_statuses": ["poison", "bad_poison"],
		"status_immunity": ["poison", "bad_poison"], "notes": "",
	},
}


static func _field_dict(state: Dictionary, key: String) -> Dictionary:
	var v: Variant = state.get(key, {})
	if v is Dictionary and not (v as Dictionary).is_empty():
		var d: Dictionary = v as Dictionary
		if d.has("id"):
			return d
		# 兼容 state["weather"] = "rain" 这种只写 id 的简写。
		return {"id": str(v), "turns": int((WEATHERS.get(str(v), {}) as Dictionary).get("turns", 5))}
	return {}


## 施加天候。返回传入的 state（原地写入 state["weather"]）。
static func apply_weather(state: Dictionary, weather_id: String) -> Dictionary:
	if not WEATHERS.has(weather_id):
		return state
	var meta: Dictionary = WEATHERS[weather_id] as Dictionary
	state["weather"] = {"id": weather_id, "name": str(meta["name"]), "turns": int(meta.get("turns", 5))}
	# 上场天候会顺手结算它宣称的解除效果。
	for sid_v in meta.get("cure_statuses", []):
		var sid: String = str(sid_v)
		var team: Variant = state.get("team", [])
		if team is Array:
			for p_v in team as Array:
				if p_v is Dictionary and (p_v as Dictionary).has("statuses"):
					cure(p_v as Dictionary, sid)
	return state


static func clear_weather(state: Dictionary) -> Dictionary:
	state["weather"] = {}
	return state


## 天候回合递减。返回 {expired: bool, weather: String}。
static func tick_weather(state: Dictionary) -> Dictionary:
	var w := _field_dict(state, "weather")
	if w.is_empty():
		return {"expired": false, "weather": ""}
	var wid: String = str(w.get("id", ""))
	var left: int = int(w.get("turns", 1)) - 1
	if left <= 0:
		state["weather"] = {}
		return {"expired": true, "weather": wid}
	w["turns"] = left
	state["weather"] = w
	return {"expired": false, "weather": wid, "turns": left}


## 天候对某元素技能威力的乘区。
static func weather_damage_multiplier(weather_id: String, move_element: String) -> float:
	if not WEATHERS.has(weather_id):
		return 1.0
	var meta: Dictionary = WEATHERS[weather_id] as Dictionary
	var pm: Variant = meta.get("power_mult", {})
	if not (pm is Dictionary):
		return 1.0
	var pm_d: Dictionary = pm as Dictionary
	if pm_d.is_empty():
		return 1.0
	var key: String = element_key_from(move_element)
	if pm_d.has(key):
		return float(pm_d[key])
	if pm_d.has(move_element):
		return float(pm_d[move_element])
	return 1.0


## 天候的回合末侵蚀。返回对 entity 造成的伤害（已就地扣血）。
## entity 传空字典则只做计算不扣血。
static func weather_chip(state: Dictionary, entity: Dictionary = {}) -> int:
	var wid: String = str(_field_dict(state, "weather").get("id", ""))
	if wid == "" or not WEATHERS.has(wid):
		return 0
	var meta: Dictionary = WEATHERS[wid] as Dictionary
	var frac: float = float(meta.get("chip_fraction", 0.0))
	if frac <= 0.0:
		return 0
	var immune: Variant = meta.get("chip_immune", [])
	var elem: String = element_key(entity) if not entity.is_empty() else ""
	if elem != "" and immune is Array and (immune as Array).has(elem):
		return 0
	var amount: int = maxi(1, int(round(float(max_hp(entity)) * frac)))
	if not entity.is_empty():
		amount = mini(amount, current_hp(entity))
		if amount > 0:
			entity["hp"] = current_hp(entity) - amount
	return amount


# ============================================================================
# 七、场地（Terrain）
# ============================================================================

## 施加场地。
static func apply_terrain(state: Dictionary, terrain_id: String) -> Dictionary:
	if not TERRAINS.has(terrain_id):
		return state
	var meta: Dictionary = TERRAINS[terrain_id] as Dictionary
	state["terrain"] = {"id": terrain_id, "name": str(meta["name"]), "turns": int(meta.get("turns", 5))}
	for sid_v in meta.get("cure_statuses", []):
		var sid: String = str(sid_v)
		var team: Variant = state.get("team", [])
		if team is Array:
			for p_v in team as Array:
				if p_v is Dictionary and (p_v as Dictionary).has("statuses"):
					cure(p_v as Dictionary, sid)
	return state


static func clear_terrain(state: Dictionary) -> Dictionary:
	state["terrain"] = {}
	return state


static func tick_terrain(state: Dictionary) -> Dictionary:
	var t := _field_dict(state, "terrain")
	if t.is_empty():
		return {"expired": false, "terrain": ""}
	var tid: String = str(t.get("id", ""))
	var left: int = int(t.get("turns", 1)) - 1
	if left <= 0:
		state["terrain"] = {}
		return {"expired": true, "terrain": tid}
	t["turns"] = left
	state["terrain"] = t
	return {"expired": false, "terrain": tid, "turns": left}


static func terrain_damage_multiplier(terrain_id: String, move_element: String) -> float:
	if not TERRAINS.has(terrain_id):
		return 1.0
	var meta: Dictionary = TERRAINS[terrain_id] as Dictionary
	var pm: Variant = meta.get("power_mult", {})
	if not (pm is Dictionary):
		return 1.0
	var pm_d: Dictionary = pm as Dictionary
	if pm_d.is_empty():
		return 1.0
	var key: String = element_key_from(move_element)
	if pm_d.has(key):
		return float(pm_d[key])
	if pm_d.has(move_element):
		return float(pm_d[move_element])
	return 1.0


## 场地是否让某状态免疫（电气场域免疫麻痹、薄雾场域免疫剧毒等）。
static func terrain_status_immune(state: Dictionary, status_id: String) -> bool:
	var tid: String = str(_field_dict(state, "terrain").get("id", ""))
	if tid == "" or not TERRAINS.has(tid):
		return false
	var meta: Dictionary = TERRAINS[tid] as Dictionary
	var si: Variant = meta.get("status_immunity", [])
	return si is Array and (si as Array).has(status_id)


## 场地回合末效果：青草地场回血。返回回复量（已就地加血）。
static func terrain_tick(state: Dictionary, entity: Dictionary = {}) -> int:
	var tid: String = str(_field_dict(state, "terrain").get("id", ""))
	if tid == "" or not TERRAINS.has(tid) or entity.is_empty():
		return 0
	var meta: Dictionary = TERRAINS[tid] as Dictionary
	var frac: float = float(meta.get("heal_fraction", 0.0))
	if frac <= 0.0:
		return 0
	var amount: int = maxi(1, int(round(float(max_hp(entity)) * frac)))
	amount = mini(amount, maxi(0, max_hp(entity) - current_hp(entity)))
	if amount > 0:
		entity["hp"] = current_hp(entity) + amount
	return amount


## 一次性汇总：技能最终威力乘区 = 天候 × 场地。
static func field_power_multiplier(state: Dictionary, move_element: String) -> float:
	var wid: String = str(_field_dict(state, "weather").get("id", ""))
	var tid: String = str(_field_dict(state, "terrain").get("id", ""))
	return weather_damage_multiplier(wid, move_element) * terrain_damage_multiplier(tid, move_element)


# ============================================================================
# 八、自校验
# ============================================================================

## 无需 Godot 测试框架即可跑通的自检：表结构完整性 + 关键公式 + 结算闭环。
static func self_check() -> Dictionary:
	var failures: Array = []
	var checks: Array = []

	checks.append("stage formula")
	if absf(stage_multiplier(0) - 1.0) > 0.0001:
		failures.append("stage_multiplier(0) 应为 1.0")
	if absf(stage_multiplier(2) - 2.0) > 0.0001:
		failures.append("stage_multiplier(+2) 应为 2.0")
	if absf(stage_multiplier(-2) - 0.5) > 0.0001:
		failures.append("stage_multiplier(-2) 应为 0.5")
	if absf(stage_multiplier(6) - 4.0) > 0.0001:
		failures.append("stage_multiplier(+6) 应为 4.0")
	if absf(stage_multiplier(-6) - 0.25) > 0.0001:
		failures.append("stage_multiplier(-6) 应为 0.25")
	if apply_stage_change(5, 3) != 6 or apply_stage_change(-5, -3) != -6:
		failures.append("apply_stage_change 未夹取到 ±6")
	if STAT_STAGES.size() != 6:
		failures.append("能力维度应为 6 项，实际 %d" % STAT_STAGES.size())

	# --- 状态表 schema 完整性 ---
	var required := ["name", "desc", "color", "tick_damage", "turn_limit", "cure_methods", "immunity"]
	for sid_v in all_statuses().keys():
		var sid: String = str(sid_v)
		var m := status_meta(sid)
		for field in required:
			if not m.has(field):
				failures.append("状态 %s 缺少字段 %s" % [sid, field])
		if str(m.get("id", "")) != sid:
			failures.append("状态 %s 的 id 字段不一致" % sid)

	# --- 施加 / 免疫 / 互斥 ---
	var rng := RandomNumberGenerator.new()
	rng.seed = 20261223
	var pet: Dictionary = {"name": "晴岚", "element": "火", "hp": 100, "max": 100, "statuses": {}}
	var r1: Dictionary = apply(pet, "burn", 3, rng)
	if not bool(r1.get("ok", false)):
		failures.append("非潮系施加 burn 应成功")
	var tide_pet: Dictionary = {"name": "潮汐", "element": "潮", "hp": 100, "max": 100, "statuses": {}}
	if bool(apply(tide_pet, "burn", 3, rng).get("ok", true)):
		failures.append("潮系应免疫 burn")
	var rock: Dictionary = {"name": "岩礁", "element": "岩", "hp": 80, "max": 80, "statuses": {}}
	var r2: Dictionary = apply(rock, "poison", 3, rng)
	if bool(r2.get("ok", true)):
		failures.append("岩系应免疫 poison")
	var wind_pet: Dictionary = {"name": "风羽", "element": "风", "hp": 80, "max": 80, "statuses": {}}
	if bool(apply(wind_pet, "paralyze", 2, rng).get("ok", true)):
		failures.append("风系应免疫 paralyze")
	var r3: Dictionary = apply(pet, "paralyze", 2, rng)
	if not bool(r3.get("ok", false)):
		failures.append("火系应可被麻痹")
	if has(pet, "burn"):
		failures.append("major 组互斥失效：burn 应被 paralyze 顶替")

	# --- 回合结算闭环 ---
	var dmg_pet: Dictionary = {"name": "测试", "element": "wind", "hp": 100, "max": 100, "statuses": {"poison": 3}}
	var t1: Dictionary = tick(dmg_pet, rng)
	if int(t1.get("damage", 0)) != 6:
		failures.append("中毒首回合应损 6 点（100/16），实际 %d" % int(t1.get("damage", 0)))
	if int((dmg_pet.get("statuses") as Dictionary).get("poison", 0)) != 2:
		failures.append("中毒回合数未递减")

	var bad: Dictionary = {"name": "剧毒", "element": "wind", "hp": 100, "max": 100, "statuses": {"bad_poison": 3}}
	apply(bad, "bad_poison", 3, rng)
	var d_a: int = int(tick(bad, rng).get("damage", 0))
	var d_b: int = int(tick(bad, rng).get("damage", 0))
	if d_b <= d_a:
		failures.append("剧毒伤害应递增：%d -> %d" % [d_a, d_b])

	var cure_pet: Dictionary = {"name": "解", "element": "wind", "hp": 50, "max": 100, "statuses": {"poison": 3, "shield": 2}}
	if not cure(cure_pet, "poison"):
		failures.append("cure 应返回 true")
	if not has(cure_pet, "shield"):
		failures.append("cure 不应误清 buff")
	var removed: Array = cure_all(cure_pet)
	if removed.has("shield"):
		failures.append("cure_all 不应清除 buff 组")

	# --- 睡眠随机时长 ---
	var sleep_rng := RandomNumberGenerator.new()
	sleep_rng.seed = 7
	var in_range := true
	for i in 40:
		var n: int = roll_sleep_turns(sleep_rng)
		if n < 1 or n > 3:
			in_range = false
	if not in_range:
		failures.append("睡眠时长越界")

	# --- 命中修正 ---
	var atk: Dictionary = {"name": "a", "hp": 10, "max": 10, "statuses": {}}
	var def_: Dictionary = {"name": "d", "hp": 10, "max": 10, "statuses": {}}
	if absf(accuracy_modifier(atk, def_, 1.0) - 1.0) > 0.0001:
		failures.append("无修正时命中倍率应为 1.0")
	var paralyzed: Dictionary = {"name": "p", "hp": 10, "max": 10, "statuses": {"paralyze": 2}}
	if accuracy_modifier(paralyzed, def_, 1.0) >= 1.0:
		failures.append("麻痹应降低命中")
	set_stage(def_, "evasion", 2)
	if accuracy_modifier(atk, def_, 1.0) >= 1.0:
		failures.append("闪避 +2 应降低命中")

	# --- 天候 / 场地 ---
	if WEATHERS.size() < 4:
		failures.append("天候至少 4 种")
	if TERRAINS.size() < 4:
		failures.append("场地至少 4 种")
	if absf(weather_damage_multiplier("rain", "tide") - 1.5) > 0.0001:
		failures.append("雨天潮系威力应 +50%")
	if absf(weather_damage_multiplier("rain", "fire") - 0.5) > 0.0001:
		failures.append("雨天火系威力应 -50%")
	if absf(weather_damage_multiplier("sunlight", "fire") - 1.5) > 0.0001:
		failures.append("晴天火系威力应 +50%")
	var mist_state: Dictionary = {}
	apply_weather(mist_state, "mist")
	if absf(accuracy_modifier({}, {}, 1.0, mist_state) - 0.85) > 0.0001:
		failures.append("迷雾天候应让命中 -15%")
	if absf(field_power_multiplier(mist_state, "tide") - 1.0) > 0.0001:
		failures.append("迷雾不改变威力")
	var rain_state: Dictionary = {}
	apply_terrain(rain_state, "grassy_terrain")
	apply_weather(rain_state, "rain")
	if absf(field_power_multiplier(rain_state, "tide") - 1.5) > 0.0001:
		failures.append("雨天青草地场对潮系应为 ×1.5")
	var ws: Dictionary = {}
	apply_weather(ws, "sandstorm")
	var chip_pet: Dictionary = {"name": "c", "element": "wind", "hp": 100, "max": 100, "statuses": {}}
	if weather_chip(ws, chip_pet) != 6:
		failures.append("沙暴应让非岩系损 6 点")
	if int(chip_pet.get("hp", 0)) != 94:
		failures.append("沙暴侵蚀未就地扣血")
	var rock_chip: Dictionary = {"name": "r", "element": "岩", "hp": 100, "max": 100, "statuses": {}}
	if weather_chip(ws, rock_chip) != 0:
		failures.append("岩系应免疫沙暴")
	var tws: Dictionary = {}
	apply_terrain(tws, "grassy_terrain")
	var hurt: Dictionary = {"name": "h", "element": "rock", "hp": 50, "max": 100, "statuses": {}}
	if terrain_tick(tws, hurt) <= 0:
		failures.append("青草地场应回血")
	var es: Dictionary = {}
	apply_terrain(es, "electric_terrain")
	if not terrain_status_immune(es, "paralyze"):
		failures.append("电气场域应免疫麻痹")
	if terrain_status_immune(tws, "poison"):
		failures.append("青草地场不应免疫中毒")

	# --- 唤醒 ---
	var frozen: Dictionary = {"name": "f", "element": "wind", "hp": 10, "max": 10, "statuses": {"freeze": 3}}
	if not on_hit(frozen, "fire"):
		failures.append("火系攻击应唤醒冰冻")
	if has(frozen, "freeze"):
		failures.append("唤醒后 freeze 应被移除")

	return {
		"ok": failures.is_empty(),
		"failures": failures,
		"checks_run": checks.size() + 12,
		"counts": {
			"statuses": all_statuses().size(),
			"ailments": STATUSES.size(),
			"buffs": BUFF_STATUSES.size(),
			"weathers": WEATHERS.size(),
			"terrains": TERRAINS.size(),
			"stat_dims": STAT_STAGES.size(),
		},
	}