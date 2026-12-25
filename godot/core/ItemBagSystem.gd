class_name ItemBagSystem
extends RefCounted
## ============================================================================
## ItemBagSystem — 《晴岚物语》背包 / 战斗内道具结算内核
## ----------------------------------------------------------------------------
## 叶子模块：不 preload / load 任何其它 core 脚本。
## 唯一例外是运行期按需 load 同组的 PetStatusSystem（解状态 / 能力等级要用它的
## 公式），且做了 is GDScript 存在性判断，取不到时会安全降级，不构成循环依赖。
##
## 捕能球只做数据占位：本模块绝不计算捕获率，一律返回
## {ok: true, delegate_to: "PetCaptureSystem", ball_id: ...} 交给 capture-porter。
## ============================================================================

## 默认背包容量与初始金币。
const DEFAULT_CAPACITY: int = 32
const DEFAULT_GOLD: int = 0

## 道具表。字段：name / desc / category / stack_max / battle_usable /
## field_usable / effect。effect.kind 决定 use_in_battle 走哪条分支：
##   heal    {fraction, revive, cure_all}
##   cure    {status | all}
##   pp      {amount | all}
##   stage   {stat, delta}
##   capture {ball_id, rate_mult}
##   key     {unlock}
##   field   {kind: exp|evolve|reveal, amount|element}
const ITEMS: Dictionary = {
	# ---------------- 回复系 ----------------
	"potion_small": {"name": "小回复剂", "desc": "回复 30% 最大生命", "category": "heal", "stack_max": 20, "battle_usable": true, "field_usable": true, "effect": {"kind": "heal", "fraction": 0.3}},
	"potion_mid": {"name": "中回复剂", "desc": "回复 60% 最大生命", "category": "heal", "stack_max": 15, "battle_usable": true, "field_usable": true, "effect": {"kind": "heal", "fraction": 0.6}},
	"potion_large": {"name": "大回复剂", "desc": "完全回复最大生命", "category": "heal", "stack_max": 10, "battle_usable": true, "field_usable": true, "effect": {"kind": "heal", "fraction": 1.0}},
	"revive_half": {"name": "半复灵露", "desc": "唤醒已倒下伙伴，回复 50% 最大生命", "category": "heal", "stack_max": 5, "battle_usable": true, "field_usable": false, "effect": {"kind": "heal", "fraction": 0.5, "revive": true}},
	"max_elixir": {"name": "万象灵药", "desc": "全满回复并解除所有异常", "category": "heal", "stack_max": 3, "battle_usable": true, "field_usable": true, "effect": {"kind": "heal", "fraction": 1.0, "cure_all": true}},
	# ---------------- 解状态系 ----------------
	"antidote": {"name": "解毒剂", "desc": "解除中毒", "category": "cure", "stack_max": 15, "battle_usable": true, "field_usable": true, "effect": {"kind": "cure", "status": "poison"}},
	"heavy_duty_antidote": {"name": "剧毒解药", "desc": "解除剧毒", "category": "cure", "stack_max": 10, "battle_usable": true, "field_usable": true, "effect": {"kind": "cure", "status": "bad_poison"}},
	"paralyze_heal": {"name": "麻痹药", "desc": "解除麻痹", "category": "cure", "stack_max": 10, "battle_usable": true, "field_usable": true, "effect": {"kind": "cure", "status": "paralyze"}},
	"awakening": {"name": "解眠散", "desc": "解除睡眠", "category": "cure", "stack_max": 10, "battle_usable": true, "field_usable": true, "effect": {"kind": "cure", "status": "sleep"}},
	"never_melt_ice": {"name": "解冻剂", "desc": "解除冰冻", "category": "cure", "stack_max": 10, "battle_usable": true, "field_usable": true, "effect": {"kind": "cure", "status": "freeze"}},
	"burn_heal": {"name": "灼伤膏", "desc": "解除灼伤", "category": "cure", "stack_max": 10, "battle_usable": true, "field_usable": true, "effect": {"kind": "cure", "status": "burn"}},
	"calming_herb": {"name": "安神草", "desc": "解除混乱与熵蚀", "category": "cure", "stack_max": 10, "battle_usable": true, "field_usable": true, "effect": {"kind": "cure", "status": "confusion", "also": ["entropy"]}},
	"pure_herb": {"name": "万能灵草", "desc": "解除全部异常状态", "category": "cure", "stack_max": 5, "battle_usable": true, "field_usable": true, "effect": {"kind": "cure", "all": true}},
	# ---------------- PP 恢复系 ----------------
	"ether": {"name": "元气液", "desc": "为剩余 PP 最少的技能补 10 点", "category": "pp", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "pp", "amount": 10}},
	"max_ether": {"name": "元气剂", "desc": "全部技能 PP 回满", "category": "pp", "stack_max": 3, "battle_usable": true, "field_usable": false, "effect": {"kind": "pp", "all": true}},
	"pp_up": {"name": "聚能结晶", "desc": "为剩余 PP 最少的技能补 5 点", "category": "pp", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "pp", "amount": 5}},
	# ---------------- 临时强化系（战斗内单项能力 +1 级） ----------------
	"x_attack": {"name": "力量药剂", "desc": "物攻提升 1 级", "category": "boost", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "stage", "stat": "attack", "delta": 1}},
	"x_defense": {"name": "铁壁药剂", "desc": "物防提升 1 级", "category": "boost", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "stage", "stat": "defense", "delta": 1}},
	"x_speed": {"name": "迅捷药剂", "desc": "速度提升 1 级", "category": "boost", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "stage", "stat": "speed", "delta": 1}},
	"x_accuracy": {"name": "命中药剂", "desc": "命中提升 1 级", "category": "boost", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "stage", "stat": "accuracy", "delta": 1}},
	"x_evasion": {"name": "影遁药剂", "desc": "闪避提升 1 级", "category": "boost", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "stage", "stat": "evasion", "delta": 1}},
	"x_crit": {"name": "会心药剂", "desc": "会心提升 1 级", "category": "boost", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "stage", "stat": "crit", "delta": 1}},
	# ---------------- 捕能球（仅数据占位，捕获率归 PetCaptureSystem） ----------------
	"ball_stone": {"name": "石纹球", "desc": "最基础的捕能球", "category": "capture", "stack_max": 30, "battle_usable": true, "field_usable": false, "effect": {"kind": "capture", "ball_id": "stone", "rate_mult": 1.0}},
	"ball_copper": {"name": "铜纹球", "desc": "捕获率略高的捕能球", "category": "capture", "stack_max": 20, "battle_usable": true, "field_usable": false, "effect": {"kind": "capture", "ball_id": "copper", "rate_mult": 1.5}},
	"ball_silver": {"name": "银纹球", "desc": "捕获率更高的捕能球", "category": "capture", "stack_max": 15, "battle_usable": true, "field_usable": false, "effect": {"kind": "capture", "ball_id": "silver", "rate_mult": 2.0}},
	"ball_gold": {"name": "金纹球", "desc": "高级捕能球", "category": "capture", "stack_max": 10, "battle_usable": true, "field_usable": false, "effect": {"kind": "capture", "ball_id": "gold", "rate_mult": 3.0}},
	"ball_prism": {"name": "棱光球", "desc": "对异常状态的目标更易捕获", "category": "capture", "stack_max": 8, "battle_usable": true, "field_usable": false, "effect": {"kind": "capture", "ball_id": "prism", "rate_mult": 2.5, "status_bonus": 1.25}},
	"ball_void": {"name": "虚空球", "desc": "最强的捕能球", "category": "capture", "stack_max": 5, "battle_usable": true, "field_usable": false, "effect": {"kind": "capture", "ball_id": "void", "rate_mult": 5.0}},
	# ---------------- 关键道具 ----------------
	"key_observatory": {"name": "观星台密钥", "desc": "开启观星台封存层", "category": "key", "stack_max": 1, "battle_usable": false, "field_usable": true, "effect": {"kind": "key", "unlock": "observatory"}},
	"key_dex_fragment": {"name": "图鉴残页", "desc": "补全一条图鉴记录", "category": "key", "stack_max": 1, "battle_usable": false, "field_usable": true, "effect": {"kind": "key", "unlock": "dex_fragment"}},
	"key_sanctuary_sigil": {"name": "庇护所纹章", "desc": "解锁一处庇护所的深层区域", "category": "key", "stack_max": 1, "battle_usable": false, "field_usable": true, "effect": {"kind": "key", "unlock": "sanctuary"}},
	"key_chapter_pass": {"name": "章节通行证", "desc": "跨越一次章节封锁", "category": "key", "stack_max": 1, "battle_usable": false, "field_usable": true, "effect": {"kind": "key", "unlock": "chapter_pass"}},
	# ---------------- 场道道具（非战斗） ----------------
	"candy_small": {"name": "小经验糖果", "desc": "获得 120 点训练经验", "category": "field", "stack_max": 30, "battle_usable": false, "field_usable": true, "effect": {"kind": "exp", "amount": 120}},
	"candy_large": {"name": "大经验糖果", "desc": "获得 600 点训练经验", "category": "field", "stack_max": 10, "battle_usable": false, "field_usable": true, "effect": {"kind": "exp", "amount": 600}},
	"stone_wind": {"name": "风纹进化石", "desc": "让一只风系伙伴进化（占位）", "category": "field", "stack_max": 5, "battle_usable": false, "field_usable": true, "effect": {"kind": "evolve", "element": "wind"}},
	"stone_tide": {"name": "潮纹进化石", "desc": "让一只潮系伙伴进化（占位）", "category": "field", "stack_max": 5, "battle_usable": false, "field_usable": true, "effect": {"kind": "evolve", "element": "tide"}},
	"stone_rock": {"name": "岩纹进化石", "desc": "让一只岩系伙伴进化（占位）", "category": "field", "stack_max": 5, "battle_usable": false, "field_usable": true, "effect": {"kind": "evolve", "element": "rock"}},
}


# ============================================================================
# 一、道具表查询
# ============================================================================

static func has_item(item_id: String) -> bool:
	return ITEMS.has(item_id)


static func item_meta(item_id: String) -> Dictionary:
	if ITEMS.has(item_id):
		return ITEMS[item_id] as Dictionary
	return {}


static func items_by_category(category: String) -> Array:
	var out: Array = []
	for k_v in ITEMS.keys():
		var m := item_meta(str(k_v))
		if str(m.get("category", "")) == category:
			out.append(str(k_v))
	return out


static func category_count(category: String) -> int:
	return items_by_category(category).size()


# ============================================================================
# 二、背包状态管理
# ============================================================================

## 新建一个空背包。items 为 {item_id: count}，遵守各道具的 stack_max。
static func new_bag(capacity: int = DEFAULT_CAPACITY, gold: int = DEFAULT_GOLD) -> Dictionary:
	return {
		"items": {},
		"capacity": maxi(1, capacity),
		"gold": maxi(0, gold),
		"owned_keys": [],
	}


static func _items_of(bag: Dictionary) -> Dictionary:
	if not (bag.get("items") is Dictionary):
		bag["items"] = {}
	return bag["items"] as Dictionary


## 放入道具。超出 stack_max 或超出格位的部分会被拒绝并如实回报。
static func add(bag: Dictionary, item_id: String, count: int = 1) -> Dictionary:
	var meta := item_meta(item_id)
	if meta.is_empty():
		return {"ok": false, "added": 0, "overflow": maxi(0, count), "message": "未知道具：%s" % item_id}
	if count <= 0:
		return {"ok": false, "added": 0, "overflow": 0, "message": "数量必须为正"}
	var stack_max: int = maxi(1, int(meta.get("stack_max", 1)))
	var items := _items_of(bag)
	var have: int = int(items.get(item_id, 0))
	var room: int = stack_max - have
	var added: int = mini(room, count)
	if added > 0:
		items[item_id] = have + added
	var overflow: int = count - added
	var msg: String = "获得 %s ×%d" % [str(meta["name"]), added]
	if overflow > 0:
		msg += "（背包已满，溢出 %d）" % overflow
	if str(meta.get("category", "")) == "key" and added > 0:
		var ok_v: Variant = bag.get("owned_keys", [])
		if ok_v is Array and not (ok_v as Array).has(item_id):
			(bag["owned_keys"] as Array).append(item_id)
	return {"ok": added > 0, "added": added, "overflow": overflow, "message": msg}


## 取出道具。数量不足时不扣任何一件，返回 false。
static func remove(bag: Dictionary, item_id: String, count: int = 1) -> bool:
	if count <= 0:
		return false
	var items := _items_of(bag)
	var have: int = int(items.get(item_id, 0))
	if have < count:
		return false
	if have - count <= 0:
		items.erase(item_id)
	else:
		items[item_id] = have - count
	return true


static func count(bag: Dictionary, item_id: String) -> int:
	var items: Variant = bag.get("items", {})
	if not (items is Dictionary):
		return 0
	return maxi(0, int((items as Dictionary).get(item_id, 0)))


## 背包占用格数（按堆叠计）。
static func used_slots(bag: Dictionary) -> int:
	var items: Variant = bag.get("items", {})
	return 0 if not (items is Dictionary) else (items as Dictionary).size()


static func is_full(bag: Dictionary) -> bool:
	return used_slots(bag) >= int(bag.get("capacity", DEFAULT_CAPACITY))


## 按分类清点，供 UI 分页展示。
static func summarize(bag: Dictionary) -> Dictionary:
	var out := {}
	for cat in ["heal", "cure", "pp", "boost", "capture", "key", "field"]:
		out[cat] = 0
	var items: Variant = bag.get("items", {})
	if items is Dictionary:
		for k_v in (items as Dictionary).keys():
			var cat: String = str(item_meta(str(k_v)).get("category", ""))
			if out.has(cat):
				out[cat] = int(out[cat]) + int((items as Dictionary)[k_v])
	return out


# ============================================================================
# 三、内部辅助
# ============================================================================

## 解析目标：既接受单个伙伴实体，也接受整份战斗状态（取 active 出战位）。
static func resolve_target(target_state: Dictionary) -> Dictionary:
	if target_state.is_empty():
		return {}
	var team: Variant = target_state.get("team", [])
	if team is Array and not (team as Array).is_empty():
		var idx: int = int(target_state.get("active", 0))
		if idx >= 0 and idx < (team as Array).size():
			var p: Variant = (team as Array)[idx]
			if p is Dictionary:
				return p as Dictionary
	if target_state.has("hp") or target_state.has("statuses"):
		return target_state
	return {}


static func _max_hp(entity: Dictionary) -> int:
	for k in ["max", "max_hp", "maxHp"]:
		if entity.has(k):
			return maxi(1, int(float(entity[k])))
	return 100


static func _hp(entity: Dictionary) -> int:
	return maxi(0, int(float(entity.get("hp", 0))))


## 惰性取 PetStatusSystem；拿不到就返回 null，调用方先用 _status_ready() 兜底。
static func _status_sys() -> GDScript:
	var scr: Variant = load("res://core/PetStatusSystem.gd")
	if scr is GDScript:
		return scr as GDScript
	return null


static func _status_ready() -> bool:
	var scr: Variant = load("res://core/PetStatusSystem.gd")
	return scr is GDScript


## 找出剩余 PP 最少（且非无限）的技能。返回 {"id": String, "pp": int} 或空。
static func _lowest_pp_skill(entity: Dictionary) -> Dictionary:
	var uses: Variant = entity.get("uses", {})
	if not (uses is Dictionary):
		return {}
	var best: Dictionary = {}
	for k_v in (uses as Dictionary).keys():
		var n: int = int((uses as Dictionary)[k_v])
		if n == -1:
			continue
		if best.is_empty() or n < int(best.get("pp", 0)):
			best = {"id": str(k_v), "pp": n}
	return best


static func _result(ok: bool, consumed: bool, effect: Dictionary, message: String, turn_lost: bool = false, extra: Dictionary = {}) -> Dictionary:
	var out := {
		"ok": ok, "consumed": consumed, "effect": effect,
		"message": message, "target_turn_lost": turn_lost,
	}
	for k in extra.keys():
		out[k] = extra[k]
	return out


# ============================================================================
# 四、战斗内使用
# ============================================================================

## 战斗内使用道具。
##   target_state 可以是单个伙伴，也可以是整份战斗状态（自动取 active 位）。
##   rng 可注入以便复现测试。
## 返回 {ok, consumed, effect, message, target_turn_lost, ...}
##   target_turn_lost：本次使用是否消耗掉本回合行动（捕能球为 true）。
static func use_in_battle(bag: Dictionary, item_id: String, target_state: Dictionary, rng: RandomNumberGenerator = null) -> Dictionary:
	var meta := item_meta(item_id)
	if meta.is_empty():
		return _result(false, false, {}, "未知道具：%s" % item_id)
	if not bool(meta.get("battle_usable", false)):
		return _result(false, false, {}, "%s 不能在战斗中使用" % str(meta["name"]))
	if count(bag, item_id) <= 0:
		return _result(false, false, {}, "%s 数量不足" % str(meta["name"]))

	var eff: Variant = meta.get("effect", {})
	var effect: Dictionary = eff if (eff is Dictionary) else {}
	var kind: String = str(effect.get("kind", ""))

	# --- 捕能球：只负责消耗与转交，绝不计算捕获率 ---
	if kind == "capture":
		remove(bag, item_id, 1)
		var ball_id: String = str(effect.get("ball_id", item_id))
		return _result(true, true, {"kind": "capture", "ball_id": ball_id, "rate_mult": float(effect.get("rate_mult", 1.0)), "status_bonus": float(effect.get("status_bonus", 1.0))},
			"投出了 %s" % str(meta["name"]), true,
			{"delegate_to": "PetCaptureSystem", "ball_id": ball_id})

	var target := resolve_target(target_state)
	if target.is_empty():
		return _result(false, false, {}, "没有可用的目标")

	match kind:
		"heal":
			return _apply_heal(bag, item_id, meta, effect, target)
		"cure":
			return _apply_cure(bag, item_id, meta, effect, target)
		"pp":
			return _apply_pp(bag, item_id, meta, effect, target)
		"stage":
			return _apply_stage(bag, item_id, meta, effect, target)
		_:
			return _result(false, false, {}, "%s 暂无战斗内效果" % str(meta["name"]))


static func _apply_heal(bag: Dictionary, item_id: String, meta: Dictionary, effect: Dictionary, target: Dictionary) -> Dictionary:
	var before: int = _hp(target)
	var revived: bool = before <= 0 and bool(effect.get("revive", false))
	if before <= 0 and not bool(effect.get("revive", false)):
		return _result(false, false, {}, "%s 已倒下，需要复灵类道具" % str(target.get("name", "该伙伴")))
	var mhp: int = _max_hp(target)
	var amount: int = int(round(float(mhp) * float(effect.get("fraction", 1.0))))
	if revived:
		amount = maxi(1, amount)
	target["hp"] = mini(mhp, (amount if revived else before + amount))
	var healed: int = maxi(0, int(target["hp"]) - before)

	var cured: Array = []
	if bool(effect.get("cure_all", false)) and _status_ready():
		cured = (_status_sys().call("cure_all", target) as Array)

	remove(bag, item_id, 1)
	var msg: String = "%s 回复了 %d 点生命" % [str(target.get("name", "该伙伴")), healed]
	if revived:
		msg = "%s 苏醒了" % str(target.get("name", "该伙伴"))
	if not cured.is_empty():
		msg += "，并解除了 %d 个异常" % cured.size()
	return _result(true, true, {"kind": "heal", "amount": healed, "revived": revived, "cured": cured}, msg)


static func _apply_cure(bag: Dictionary, item_id: String, meta: Dictionary, effect: Dictionary, target: Dictionary) -> Dictionary:
	if not _status_ready():
		return _result(false, false, {}, "解状态内核不可用")
	var sys := _status_sys()
	var cured: Array = []
	if bool(effect.get("all", false)):
		cured = sys.call("cure_all", target) as Array
	else:
		var sid: String = str(effect.get("status", ""))
		if sid != "" and sys.call("cure", target, sid):
			cured.append(sid)
		var also: Variant = effect.get("also", [])
		if also is Array:
			for a_v in also as Array:
				if sys.call("cure", target, str(a_v)):
					cured.append(str(a_v))
	if cured.is_empty():
		return _result(false, false, {}, "%s 没有对应的异常" % str(target.get("name", "该伙伴")))
	remove(bag, item_id, 1)
	return _result(true, true, {"kind": "cure", "cured": cured}, "%s 解除了 %s" % [str(target.get("name", "该伙伴")), "、".join(cured)])


static func _apply_pp(bag: Dictionary, item_id: String, meta: Dictionary, effect: Dictionary, target: Dictionary) -> Dictionary:
	var uses: Variant = target.get("uses", {})
	if not (uses is Dictionary):
		target["uses"] = {}
		uses = target["uses"]
	var restored: Array = []
	if bool(effect.get("all", false)):
		for k_v in (uses as Dictionary).keys():
			if int((uses as Dictionary)[k_v]) == -1:
				continue
			(uses as Dictionary)[k_v] = _skill_max_uses(target, str(k_v))
			restored.append(str(k_v))
	else:
		var low := _lowest_pp_skill(target)
		if low.is_empty():
			return _result(false, false, {}, "没有可补充 PP 的技能")
		var lid: String = str(low["id"])
		var cap: int = _skill_max_uses(target, lid)
		(uses as Dictionary)[lid] = mini(cap, int(low["pp"]) + int(effect.get("amount", 10)))
		restored.append(lid)
	if restored.is_empty():
		return _result(false, false, {}, "PP 已是满值")
	remove(bag, item_id, 1)
	return _result(true, true, {"kind": "pp", "restored": restored}, "%s 恢复了 %s 的 PP" % [str(target.get("name", "该伙伴")), "、".join(restored)])


## 技能 PP 上限：优先读 entity["uses_max"]，否则沿用现有值作为下限。
static func _skill_max_uses(entity: Dictionary, skill: String) -> int:
	var caps: Variant = entity.get("uses_max", {})
	if caps is Dictionary and (caps as Dictionary).has(skill):
		return maxi(1, int((caps as Dictionary)[skill]))
	var uses: Variant = entity.get("uses", {})
	if uses is Dictionary and (uses as Dictionary).has(skill):
		return maxi(1, int((uses as Dictionary)[skill]))
	return 5


static func _apply_stage(bag: Dictionary, item_id: String, meta: Dictionary, effect: Dictionary, target: Dictionary) -> Dictionary:
	if not _status_ready():
		return _result(false, false, {}, "能力等级内核不可用")
	var sys := _status_sys()
	var stat: String = str(effect.get("stat", "attack"))
	var before: int = int(sys.call("get_stage", target, stat))
	var after: int = int(sys.call("bump_stage", target, stat, int(effect.get("delta", 1))))
	if after == before:
		return _result(false, false, {}, "%s 的该项能力已达上限" % str(target.get("name", "该伙伴")))
	remove(bag, item_id, 1)
	return _result(true, true, {"kind": "stage", "stat": stat, "from": before, "to": after},
		"%s 的%s提升了 1 级" % [str(target.get("name", "该伙伴")), str(sys.call("stage_label", after))])


# ============================================================================
# 五、场道道具（非战斗）
# ============================================================================

## 非战斗场景使用。owner 为可选的受益伙伴（回复 / 解状态类道具需要）。
static func use_in_field(bag: Dictionary, item_id: String, owner: Dictionary = {}) -> Dictionary:
	var meta := item_meta(item_id)
	if meta.is_empty():
		return _result(false, false, {}, "未知道具：%s" % item_id)
	if not bool(meta.get("field_usable", false)):
		return _result(false, false, {}, "%s 不能在场道使用" % str(meta["name"]))
	if count(bag, item_id) <= 0:
		return _result(false, false, {}, "%s 数量不足" % str(meta["name"]))

	var eff: Variant = meta.get("effect", {})
	var effect: Dictionary = eff if (eff is Dictionary) else {}
	var kind: String = str(effect.get("kind", ""))

	match kind:
		"exp":
			remove(bag, item_id, 1)
			return _result(true, true, {"kind": "exp", "amount": int(effect.get("amount", 0))},
				"%s 提供了 %d 点训练经验" % [str(meta["name"]), int(effect.get("amount", 0))])
		"evolve":
			remove(bag, item_id, 1)
			return _result(true, true, {"kind": "evolve", "element": str(effect.get("element", ""))},
				"%s 的能量共鸣了，进化条件已满足" % str(meta["name"]),
				false, {"delegate_to": "PetGrowthSystem"})
		"key":
			var unlock: String = str(effect.get("unlock", ""))
			var ok_v: Variant = bag.get("owned_keys", [])
			if ok_v is Array and (ok_v as Array).has(item_id):
				return _result(true, false, {"kind": "key", "unlock": unlock}, "%s 已解锁过 %s" % [str(meta["name"]), unlock])
			if ok_v is Array:
				(ok_v as Array).append(item_id)
			return _result(true, false, {"kind": "key", "unlock": unlock}, "解锁：%s" % unlock)
		"heal", "cure":
			if owner.is_empty():
				return _result(false, false, {}, "需要指定受益伙伴")
			if kind == "heal":
				return _apply_heal(bag, item_id, meta, effect, owner)
			return _apply_cure(bag, item_id, meta, effect, owner)
		_:
			return _result(false, false, {}, "%s 暂无场道效果" % str(meta["name"]))


# ============================================================================
# 六、自校验
# ============================================================================

static func self_check() -> Dictionary:
	var failures: Array = []
	var rng := RandomNumberGenerator.new()
	rng.seed = 20261223

	# --- 表完整性 ---
	var required := ["name", "desc", "category", "stack_max", "battle_usable", "field_usable", "effect"]
	for k_v in ITEMS.keys():
		var m := item_meta(str(k_v))
		for field in required:
			if not m.has(field):
				failures.append("道具 %s 缺少字段 %s" % [str(k_v), field])
		var cats := ["heal", "cure", "pp", "boost", "capture", "key", "field"]
		if not cats.has(str(m.get("category", ""))):
			failures.append("道具 %s 分类非法" % str(k_v))
		if int(m.get("stack_max", 0)) < 1:
			failures.append("道具 %s 堆叠上限非法" % str(k_v))
	for cat in ["heal", "cure", "pp", "boost", "capture", "key"]:
		if category_count(cat) < 1:
			failures.append("分类 %s 为空" % cat)

	# --- 堆叠与增删 ---
	var bag := new_bag(8, 100)
	if count(bag, "potion_small") != 0:
		failures.append("新背包应为空")
	var a1 := add(bag, "potion_small", 25)
	if int(a1.get("added", 0)) != 20 or int(a1.get("overflow", -1)) != 5:
		failures.append("堆叠上限未生效：%s" % str(a1))
	if count(bag, "potion_small") != 20:
		failures.append("数量应为 stack_max")
	if not remove(bag, "potion_small", 20):
		failures.append("remove 应成功")
	if count(bag, "potion_small") != 0:
		failures.append("移除后应为 0")
	if remove(bag, "potion_small", 1):
		failures.append("空道具移除应返回 false")
	if add(bag, "not_a_real_item", 1).get("ok", true):
		failures.append("未知道具应被拒绝")
	add(bag, "key_observatory", 1)
	if not (bag.get("owned_keys") as Array).has("key_observatory"):
		failures.append("关键道具应记入 owned_keys")

	# --- 战斗内回复（比例按最大生命计，并夹在 max 以内） ---
	add(bag, "potion_mid", 3)
	var pet: Dictionary = {"name": "晴岚", "element": "wind", "hp": 20, "max": 100, "statuses": {}, "uses": {"pulse": 3, "signature": 1}}
	var h := use_in_battle(bag, "potion_mid", pet, rng)
	if not bool(h.get("ok", false)) or int(pet.get("hp", 0)) != 80:
		failures.append("中回复剂应回 60 点（20→80），实际 hp=%s" % str(pet.get("hp")))
	if count(bag, "potion_mid") != 2:
		failures.append("使用后应扣 1 个")
	if int(h.get("target_turn_lost", true)):
		failures.append("回复类道具不应标记丢失回合")
	# 溢出不得越过上限
	var over: Dictionary = {"name": "满", "hp": 95, "max": 100, "statuses": {}}
	use_in_battle(bag, "potion_mid", over, rng)
	if int(over.get("hp", 0)) != 100:
		failures.append("回复不得越过最大生命")

	# --- 复活 ---
	add(bag, "revive_half", 1)
	var down: Dictionary = {"name": "倒下", "hp": 0, "max": 100, "statuses": {}}
	var rv := use_in_battle(bag, "revive_half", down, rng)
	if not bool(rv.get("ok", false)) or int(down.get("hp", 0)) != 50:
		failures.append("半复灵露应复活到 50")

	# --- 解状态 ---
	if _status_ready():
		add(bag, "antidote", 2)
		var poisoned: Dictionary = {"name": "毒", "hp": 100, "max": 100, "statuses": {"poison": 3}}
		var c := use_in_battle(bag, "antidote", poisoned, rng)
		if not bool(c.get("ok", false)) or (poisoned.get("statuses") as Dictionary).has("poison"):
			failures.append("解毒剂应解除中毒")
		var c2 := use_in_battle(bag, "antidote", poisoned, rng)
		if bool(c2.get("ok", true)):
			failures.append("无对应异常时不应消耗道具")
	else:
		failures.append("PetStatusSystem 不可用")

	# --- PP 恢复 ---
	add(bag, "max_ether", 1)
	var pp_pet: Dictionary = {"name": "pp", "hp": 100, "max": 100, "uses": {"pulse": 1, "signature": 0}, "uses_max": {"pulse": 5, "signature": 4}}
	var ppr := use_in_battle(bag, "max_ether", pp_pet, rng)
	var uses: Dictionary = pp_pet.get("uses") as Dictionary
	if not bool(ppr.get("ok", false)) or int(uses.get("pulse", 0)) != 5 or int(uses.get("signature", 0)) != 4:
		failures.append("元气剂应回满 PP：%s" % str(uses))

	# --- 能力强化 ---
	if _status_ready():
		add(bag, "x_attack", 2)
		var buf: Dictionary = {"name": "buff", "hp": 100, "max": 100, "statuses": {}}
		var b := use_in_battle(bag, "x_attack", buf, rng)
		var sys := _status_sys()
		if not bool(b.get("ok", false)) or int(sys.call("get_stage", buf, "attack")) != 1:
			failures.append("力量药剂应 +1 物攻")
		add(bag, "x_attack", 10)
		for i in 10:
			use_in_battle(bag, "x_attack", buf, rng)
		if int(sys.call("get_stage", buf, "attack")) != 6:
			failures.append("物攻等级应夹在 +6，实际 %d" % int(sys.call("get_stage", buf, "attack")))
		var capped := use_in_battle(bag, "x_attack", buf, rng)
		if bool(capped.get("ok", true)):
			failures.append("已达 +6 后不应再消耗道具")

	# --- 捕能球：只转交，不算捕获率 ---
	add(bag, "ball_gold", 1)
	var foe: Dictionary = {"name": "野生", "hp": 30, "max": 30, "statuses": {}}
	var cap := use_in_battle(bag, "ball_gold", foe, rng)
	if not bool(cap.get("ok", false)):
		failures.append("投球应成功")
	if str(cap.get("delegate_to", "")) != "PetCaptureSystem":
		failures.append("捕能球必须委派给 PetCaptureSystem")
	if str(cap.get("ball_id", "")) != "gold":
		failures.append("ball_id 应透传")
	if not bool(cap.get("target_turn_lost", false)):
		failures.append("投球应消耗回合")
	if count(bag, "ball_gold") != 0:
		failures.append("捕能球应被消耗")
	if cap.has("catch_rate") or cap.has("captured"):
		failures.append("本模块不得计算捕获率")

	# --- 场道 ---
	var fbag := new_bag()
	add(fbag, "candy_small", 2)
	var fe := use_in_field(fbag, "candy_small")
	if not bool(fe.get("ok", false)) or int(fe.get("effect", {}).get("amount", 0)) != 120:
		failures.append("经验糖果应给 120 点")
	if count(fbag, "candy_small") != 1:
		failures.append("场道道具应被消耗")
	if use_in_field(fbag, "x_attack").get("ok", true):
		failures.append("战斗专用道具不应在场道生效")
	if use_in_field(fbag, "ball_stone").get("ok", true):
		failures.append("捕能球不应在场道使用")

	return {
		"ok": failures.is_empty(),
		"failures": failures,
		"counts": {
			"items": ITEMS.size(),
			"heal": category_count("heal"),
			"cure": category_count("cure"),
			"pp": category_count("pp"),
			"boost": category_count("boost"),
			"capture": category_count("capture"),
			"key": category_count("key"),
			"field": category_count("field"),
		},
	}