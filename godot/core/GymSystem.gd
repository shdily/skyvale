class_name GymSystem
extends RefCounted
## 晴岚物语 · 道馆挑战系统（纯函数 + 不可变状态）。
##
## 移植自 Three.js 版 gymChallenge.ts / gymRules.ts，适配 Godot 四分区世界与
## 风/潮/岩三元素体系。道馆队伍使用 companions.json 的 18 物种。
##
## 流程状态机：intro → battle → victory/defeat；失败可重试（attempts 累计）。
## 进度持久化：由 WorldState.gym_progress 字段承载（首通/最佳记录/胜败场次），
## 徽章与碎片结算复用 WorldState.record_trainer_victory。
##
## 设计原则（与 Three.js 版一致）：
## · 规则只产出不可变的 GymRuleEffect 声明，由战斗内核消费，不在本模块内结算。
## · 所有随机走确定性骰子（deterministic_roll），禁止 randf，保证可复现。
## · 纯函数：不读写存档、不 import 场景节点；落盘由调用方（WorldState）完成。


# ============================================================================
# 数据层
# ============================================================================

const _DATA_PATH := "res://data/gyms.json"
static var _cache: Dictionary = {}


## 加载道馆数据（懒加载 + 缓存）。返回 {towns, gyms, badgeOrder}。
static func _data() -> Dictionary:
	if not _cache.is_empty():
		return _cache
	var raw: Variant = null
	if FileAccess.file_exists(_DATA_PATH):
		var text := FileAccess.get_file_as_string(_DATA_PATH)
		raw = JSON.parse_string(text)
	if raw is Dictionary:
		_cache = raw as Dictionary
	else:
		_cache = {"towns": [], "gyms": [], "badgeOrder": []}
	return _cache


## 全部道馆（按 badgeOrder 顺序解锁）。
static func gyms() -> Array:
	var g: Variant = _data().get("gyms", [])
	return g if g is Array else []


## 道馆城镇（四分区）。
static func towns() -> Array:
	var t: Variant = _data().get("towns", [])
	return t if t is Array else []


## 徽章解锁顺序。
static func badge_order() -> Array:
	var b: Variant = _data().get("badgeOrder", [])
	return b if b is Array else []


## 按 id 取道馆。
static func gym_by_id(gym_id: String) -> Dictionary:
	for g in gyms():
		if g is Dictionary and str(g.get("id", "")) == gym_id:
			return g as Dictionary
	return {}


## 按徽章 id 取道馆。
static func gym_by_badge(badge: String) -> Dictionary:
	for g in gyms():
		if g is Dictionary and str(g.get("badge", "")) == badge:
			return g as Dictionary
	return {}


## 按分区 id 取该区的道馆列表。
static func gyms_by_sector(sector_id: String) -> Array:
	var out: Array = []
	for g in gyms():
		if g is Dictionary and str(g.get("sectorId", "")) == sector_id:
			out.append(g)
	return out


## 徽章在官方顺序中的序号（-1 表示未知）。
static func badge_index(badge: String) -> int:
	return badge_order().find(badge)


# ============================================================================
# 确定性骰子（与 Three.js deterministicRoll 同口径）
# ============================================================================

## 确定性伪随机：用 (seed, turn, salt) 哈希，保证同输入同输出，不用 randf。
static func deterministic_roll(seed_val: int, turn: int, salt: String) -> float:
	var h: int = (turn * 2654435761) ^ (seed_val * 40503) ^ 0x9e3779b9
	for i in salt.length():
		h = ((h << 5) - h + salt.unicode_at(i)) | 0x7FFFFFFF
	h = int((h ^ (h >> 16)) * 2246822507)
	h = h & 0x7FFFFFFF
	return float(h) / 4294967296.0


# ============================================================================
# 道馆规则（移植自 gymRules.ts，适配三元素）
# ============================================================================

## 元素中文/英文 → 战斗元素键（wind/tide/rock）。gyms.json 用中文，
## pet_battle_meta.json 用英文，两者都要能归一。
static func _element_key(elem: String) -> String:
	match elem:
		"风", "wind": return "wind"
		"潮", "tide": return "tide"
		"岩", "rock": return "rock"
		_: return "wind"


## 物种元素表缓存（species_id → 元素键）。直接读 pet_battle_meta.json，
## 不依赖 GameData 节点——静态方法在 self_check / 无场景上下文里也要稳定。
static var _species_elem_cache: Dictionary = {}

## 物种元素键（经 pet_battle_meta.species_moves）。
static func _species_element_key(species_id: String) -> String:
	if _species_elem_cache.is_empty():
		var raw: Variant = null
		if FileAccess.file_exists("res://data/pet_battle_meta.json"):
			var text := FileAccess.get_file_as_string("res://data/pet_battle_meta.json")
			raw = JSON.parse_string(text)
		if raw is Dictionary:
			var sm: Variant = (raw as Dictionary).get("species_moves", {})
			if sm is Dictionary:
				for sid in (sm as Dictionary).keys():
					var entry: Variant = (sm as Dictionary)[sid]
					var elem: String = str(entry.get("element", "wind")) if entry is Dictionary else "wind"
					_species_elem_cache[str(sid)] = _element_key(elem)
	var cached: Variant = _species_elem_cache.get(species_id, null)
	return str(cached) if cached != null else "wind"


## 规则定义表。键与 gyms.json 的 gyms[].id 一致。
## 每条规则声明：banned_elements（禁用元素）、required_element（必含元素）、
## flags（no_switch/no_items/no_time_limit）、damage_scale（玩家伤害修正）、
## leader_damage_scale（馆主伤害修正）、speed_scale（玩家速度修正）、
## turn_effects（回合钩子，由战斗内核消费）。
static func rule_for_gym(gym_id: String) -> Dictionary:
	match gym_id:
		"gym-sprout":
			return {
				"id": "sprout", "label": "新手试炼",
				"desc": "无特殊场地限制，馆主只派出风系伙伴；挑战者禁用潮系伙伴，战斗中不可交换。",
				"banned_elements": ["潮"], "ban_note": "禁用潮系伙伴",
				"flags": {"no_switch": true},
			}
		"gym-moss":
			return {
				"id": "moss", "label": "磐石试炼",
				"desc": "馆主宠物防御强化（我方伤害降至 2/3）；馆主初始获得护盾。",
				"flags": {"no_switch": true},
				"leader_damage_scale": 1.0, "player_damage_scale": 1.0 / 1.5,
				"foe_start_status": "shield",
			}
		"gym-leaf":
			return {
				"id": "leaf", "label": "花粉试炼",
				"desc": "场地弥漫花粉，每回合开始随机施加轻度状态；战斗中不可交换。",
				"flags": {"no_switch": true},
				"turn_start_random_status": true,
			}
		"gym-tide":
			return {
				"id": "tide", "label": "暗流试炼",
				"desc": "馆主水系伙伴伤害 +20% 且每回合回复；战斗中不可交换。",
				"flags": {"no_switch": true},
				"foe_tide_damage_scale": 1.2, "foe_tide_regen": true,
			}
		"gym-gale":
			return {
				"id": "gale", "label": "疾风试炼",
				"desc": "馆主速度 +30%，先手权几乎总在对面；禁用潮系伙伴。",
				"banned_elements": ["潮"], "ban_note": "禁用潮系伙伴",
				"foe_speed_scale": 1.3,
			}
		"gym-abyss":
			return {
				"id": "abyss", "label": "深海试炼",
				"desc": "场地为深海（潮系增强），馆主每回合恢复状态；战斗中不可交换。",
				"flags": {"no_switch": true},
				"terrain": "deep-sea", "foe_tide_damage_scale": 1.25,
			}
		"gym-ember":
			return {
				"id": "ember", "label": "灼热试炼",
				"desc": "场地为灼热荒原，每回合结束双方出战宠物受 5% 最大体力灼烧；战斗中不可交换。",
				"flags": {"no_switch": true},
				"turn_end_burn_pct": 0.05,
			}
		"gym-aster":
			return {
				"id": "aster", "label": "星穹试炼",
				"desc": "最终试炼：馆主全队 rank +1 且知识加成全开；无交换限制。",
				"leader_rank_bonus": 1, "leader_knowledge_full": true,
			}
		_:
			return {"id": "standard", "label": "标准规则", "desc": "无特殊场地规则。"}


# ============================================================================
# 组队校验
# ============================================================================

## 校验玩家队伍是否满足道馆规则。返回 "" 表示通过，否则返回中文拒绝原因。
static func validate_team(gym_id: String, party: Array) -> String:
	var rule := rule_for_gym(gym_id)
	var gym := gym_by_id(gym_id)
	if gym.is_empty():
		return "未知道馆"

	# 队伍规模。
	var challenge: Dictionary = gym.get("challenge", {})
	var team_size := int(challenge.get("teamSize", 3))
	if party.size() > team_size:
		return "队伍规模超过道馆限制（最多 %d 只）" % team_size

	# 禁用元素。
	var banned: Array = rule.get("banned_elements", [])
	if not banned.is_empty():
		for member in party:
			var sid := str(member.get("speciesId", member.get("id", "")))
			var elem := _species_element_key(sid)
			for b in banned:
				if _element_key(str(b)) == elem:
					return str(rule.get("ban_note", "禁用该元素伙伴"))

	# 必含元素。
	var required: String = str(rule.get("required_element", ""))
	if required != "":
		var has := false
		for member in party:
			var sid2 := str(member.get("speciesId", member.get("id", "")))
			if _element_key(sid2) == _element_key(required):
				has = true
				break
		if not has:
			return str(rule.get("require_note", "队伍必须包含指定元素伙伴"))

	return ""


# ============================================================================
# 等级上限
# ============================================================================

## 玩家队伍是否超过道馆等级上限。返回超限的物种名列表（空 = 通过）。
static func check_level_cap(gym_id: String, party: Array) -> Array:
	var gym := gym_by_id(gym_id)
	if gym.is_empty():
		return []
	var challenge: Dictionary = gym.get("challenge", {})
	var cap := int(challenge.get("levelCap", 40))
	var over: Array = []
	for member in party:
		var sid := str(member.get("speciesId", member.get("id", "")))
		var lv := int(member.get("level", 1))
		if lv > cap:
			over.append(sid)
	return over


# ============================================================================
# 徽章效果聚合
# ============================================================================

## 聚合已拥有徽章的效果。返回 {damage_bonus, speed_bonus, capture_bonus,
## capture_by_element: {elem: bonus}, titles: [title...]}。
static func aggregate_badge_effects(owned_badges: Array) -> Dictionary:
	var out := {
		"damage_bonus": 0.0, "speed_bonus": 0.0, "capture_bonus": 0.0,
		"capture_by_element": {}, "titles": [],
	}
	for badge in owned_badges:
		var gym := gym_by_badge(str(badge))
		if gym.is_empty():
			continue
		var effect: Dictionary = gym.get("badgeEffect", {})
		var value := float(effect.get("value", 0.0))
		var type := str(effect.get("type", ""))
		match type:
			"capture-rate":
				var elem := str(effect.get("element", ""))
				var by_elem: Dictionary = out["capture_by_element"]
				by_elem[elem] = float(by_elem.get(elem, 0.0)) + value
				out["capture_bonus"] = float(out["capture_bonus"]) + value
			"damage":
				var elem2 := str(effect.get("element", ""))
				if elem2 == "":
					out["damage_bonus"] = float(out["damage_bonus"]) + value
				# 元素专属伤害加成暂并入总加成（三元素体系下简化）。
				out["damage_bonus"] = float(out["damage_bonus"]) + value
			"speed":
				out["speed_bonus"] = float(out["speed_bonus"]) + value
			"all":
				out["damage_bonus"] = float(out["damage_bonus"]) + value
				out["capture_bonus"] = float(out["capture_bonus"]) + value
		var title := str(gym.get("reward", {}).get("title", ""))
		if title != "" and not (out["titles"] as Array).has(title):
			(out["titles"] as Array).append(title)
	return out


## 某元素的捕获率加成（0..1）。
static func capture_rate_bonus(owned_badges: Array, element_cn: String) -> float:
	var agg := aggregate_badge_effects(owned_badges)
	var by_elem: Dictionary = agg["capture_by_element"]
	var key := _element_key(element_cn)
	# 键既可能是中文也可能是元素键，双向查。
	var bonus := float(by_elem.get(element_cn, 0.0)) + float(by_elem.get(key, 0.0))
	return minf(bonus + float(agg["capture_bonus"]), 0.5)


# ============================================================================
# 挑战状态机（intro → battle → victory/defeat）
# ============================================================================

## 开始挑战：返回初始挑战状态。调用方负责校验队伍与等级。
static func begin_challenge(gym_id: String) -> Dictionary:
	var gym := gym_by_id(gym_id)
	if gym.is_empty():
		return {}
	return {
		"gym_id": gym_id,
		"phase": "intro",
		"turn": 0,
		"attempts": 0,
		"battle_state": {},
	}


## 进入战斗：用 PetBattleEngine 构造道馆战。馆主队伍按 speciesId+rank 构造。
## 注意：道馆战复用 PetBattleEngine 的回合裁决，但对手是馆主队伍而非单个野怪。
## 这里返回馆主队伍的战斗单位列表，由 UI/调用方驱动逐只对战。
static func build_leader_team(gym_id: String, player_level: int) -> Array:
	var gym := gym_by_id(gym_id)
	if gym.is_empty():
		return []
	var rule := rule_for_gym(gym_id)
	var rank_bonus := int(rule.get("leader_rank_bonus", 0))
	var engine: Variant = load("res://core/PetBattleEngine.gd")
	var team: Array = []
	if not is_instance_valid(engine):
		return team
	for member in gym.get("team", []):
		if not member is Dictionary:
			continue
		var sid := str(member.get("speciesId", ""))
		var rank := int(member.get("rank", 1)) + rank_bonus
		# 馆主等级随玩家等级微涨，保证挑战感（levelCap 内）。
		var lv: int = clampi(player_level + 2, 1, int(gym.get("challenge", {}).get("levelCap", 40)))
		var fighter: Dictionary = engine.call(
			"prepare_fighter", sid, rank, lv, 100 + lv * 6, 20 + lv * 2, {}
		)
		team.append(fighter)
	return team


## 胜利结算：返回奖励字典（碎片/徽章/称号/道具）。
static func victory_reward(gym_id: String) -> Dictionary:
	var gym := gym_by_id(gym_id)
	if gym.is_empty():
		return {}
	var reward: Dictionary = gym.get("reward", {})
	return {
		"cores": int(reward.get("cores", 0)),
		"badge": str(reward.get("badge", "")),
		"title": str(reward.get("title", "")),
		"items": reward.get("items", []),
	}


# ============================================================================
# 自检
# ============================================================================

static func self_check() -> Dictionary:
	var passed := 0
	var failed := 0
	var detail: Dictionary = {}

	var all_gyms := gyms()
	if all_gyms.size() == 8:
		passed += 1
	else:
		failed += 1
		detail["gyms.count"] = "expected 8, got %d" % all_gyms.size()

	if towns().size() == 4:
		passed += 1
	else:
		failed += 1
		detail["towns.count"] = "expected 4, got %d" % towns().size()

	if badge_order().size() == 8:
		passed += 1
	else:
		failed += 1
		detail["badgeOrder.count"] = "expected 8, got %d" % badge_order().size()

	# 每座道馆都有完整结构。
	var complete := true
	for g in all_gyms:
		var gd := g as Dictionary
		if gd.get("leader", {}) == {} or gd.get("challenge", {}) == {} or gd.get("team", []).is_empty():
			complete = false
			break
	if complete:
		passed += 1
	else:
		failed += 1
		detail["gyms.complete"] = "some gym missing leader/challenge/team"

	# 组队校验：禁用元素应被拒。
	var sprout_party := [{"speciesId": "echo"}]  # echo 是潮系
	if validate_team("gym-sprout", sprout_party) != "":
		passed += 1
	else:
		failed += 1
		detail["validate.ban"] = "潮系伙伴应被 gyms-sprout 拒绝"

	# 确定性骰子：同输入同输出。
	var r1 := deterministic_roll(12345, 3, "test")
	var r2 := deterministic_roll(12345, 3, "test")
	if r1 == r2 and r1 >= 0.0 and r1 < 1.0:
		passed += 1
	else:
		failed += 1
		detail["det_roll"] = "not deterministic or out of range"

	# 徽章聚合。
	var agg := aggregate_badge_effects(["sprout", "moss"])
	if float(agg["capture_bonus"]) > 0.0:
		passed += 1
	else:
		failed += 1
		detail["badge.aggregate"] = "capture bonus should be > 0"

	return {"ok": failed == 0, "passed": passed, "failed": failed, "detail": detail}
