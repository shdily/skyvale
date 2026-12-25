class_name TrainerSystem
extends RefCounted
## 晴岚物语 · 训练师对战系统（纯函数 + 不可变状态）。
##
## 移植自 Three.js 版 trainerBattle.ts。3 名道馆馆主式训练师（gym，绑定知识主题、
## 掉落徽章碎片）+ 3 名流浪训练师（wanderer，只掉碎片）。
##
## 设计原则（与 Three.js 版一致）：
## · 复用 PetBattleEngine 的回合裁决（prepare_fighter / element_factor），
##   训练师 AI 选 HP 比例最高成员出战 + 技能策略（残血蓄力/低血疾突/高血全力）。
## · 所有随机走确定性骰子，禁止 randf，保证可复现。
## · 纯函数：不读写存档、不 import 场景节点；落盘由调用方（WorldState）完成。


# ============================================================================
# 数据层
# ============================================================================

const _DATA_PATH := "res://data/trainers.json"
static var _cache: Dictionary = {}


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
		_cache = {"trainers": []}
	return _cache


## 全部训练师。
static func trainers() -> Array:
	var t: Variant = _data().get("trainers", [])
	return t if t is Array else []


## 按 id 取训练师。
static func trainer_by_id(trainer_id: String) -> Dictionary:
	for t in trainers():
		if t is Dictionary and str(t.get("id", "")) == trainer_id:
			return t as Dictionary
	return {}


## 按分区取训练师。
static func trainers_by_region(region: String) -> Array:
	var out: Array = []
	for t in trainers():
		if t is Dictionary and str(t.get("region", "")) == region:
			out.append(t)
	return out


## 道馆馆主式训练师（gym）。
static func gym_trainers() -> Array:
	var out: Array = []
	for t in trainers():
		if t is Dictionary and str(t.get("type", "")) == "gym":
			out.append(t)
	return out


# ============================================================================
# 元素相克（与 PetBattleEngine 同口径：风→潮→岩→风）
# ============================================================================

static func _element_key(elem: String) -> String:
	match elem:
		"风", "wind": return "wind"
		"潮", "tide": return "tide"
		"岩", "rock": return "rock"
		_: return "wind"


static func _beats(elem_key: String) -> String:
	match elem_key:
		"wind": return "tide"
		"tide": return "rock"
		_: return "wind"


static func elem_factor(atk_elem: String, def_elem: String) -> float:
	var a := _element_key(atk_elem)
	var b := _element_key(def_elem)
	if a == b:
		return 1.0
	return 1.45 if _beats(a) == b else 0.78


# ============================================================================
# 战斗单位构造
# ============================================================================

## 由训练师成员（speciesId + rank）构造战斗单位。复用 PetBattleEngine.prepare_fighter。
static func _build_unit(member: Dictionary, player_level: int) -> Dictionary:
	if not member is Dictionary:
		return {}
	var sid := str(member.get("speciesId", ""))
	var rank := int(member.get("rank", 1))
	var engine: Variant = load("res://core/PetBattleEngine.gd")
	if not is_instance_valid(engine):
		return {}
	var lv: int = clampi(player_level + 1, 1, 40)
	var fighter: Dictionary = engine.call(
		"prepare_fighter", sid, rank, lv, 100 + lv * 6, 20 + lv * 2, {}
	)
	return fighter


## 开始训练师战：返回初始战斗状态（roster + team + active + result）。
static func begin_trainer_battle(trainer_id: String, player_level: int = 5) -> Dictionary:
	var trainer := trainer_by_id(trainer_id)
	if trainer.is_empty():
		return {}
	var roster: Array = []
	for member in trainer.get("team", []):
		var u := _build_unit(member, player_level)
		if not u.is_empty():
			roster.append(u)
	if roster.is_empty():
		return {}
	return {
		"trainer_id": trainer_id,
		"trainer_name": str(trainer.get("name", "")),
		"roster": roster,
		"active": 0,
		"turn": 1,
		"result": "choose",
	}


## 当前出战敌方成员。
static func active_foe(b: Dictionary) -> Dictionary:
	var roster: Array = b.get("roster", [])
	var idx := int(b.get("active", 0))
	if idx >= 0 and idx < roster.size():
		return roster[idx] as Dictionary
	return {}


# ============================================================================
# 训练师 AI
# ============================================================================

## 训练师 AI：每回合从存活成员中选 HP 比例最高者出战（稳健策略）。
static func _choose_unit(b: Dictionary) -> int:
	var roster: Array = b.get("roster", [])
	var best := -1
	var best_score := -1.0
	for i in roster.size():
		var u := roster[i] as Dictionary
		var hp := int(u.get("hp", 0))
		var max_hp := int(u.get("max", 1))
		if hp <= 0:
			continue
		var score := float(hp) / float(maxi(1, max_hp)) + (0.01 if i == int(b.get("active", -1)) else 0.0)
		if score > best_score:
			best_score = score
			best = i
	return best


## 训练师 AI 技能选择：对方 HP 低用蓄力，自己 HP 低用疾突，否则全力。
## 返回 {kind, scale, name}。kind: attack | swift | shelter。
static func _trainer_skill(b: Dictionary, pet: Dictionary, foe: Dictionary) -> Dictionary:
	var foe_hp := int(foe.get("hp", 0))
	var foe_max := maxi(1, int(foe.get("max", 1)))
	var pet_hp := int(pet.get("hp", 0))
	var pet_max := maxi(1, int(pet.get("max", 1)))
	if float(foe_hp) / float(foe_max) < 0.35:
		return {"kind": "shelter", "scale": 0.0, "name": "蓄力守御"}
	if float(pet_hp) / float(pet_max) < 0.4:
		return {"kind": "swift", "scale": 0.9, "name": "疾突"}
	if float(pet_hp) / float(pet_max) > 0.7:
		return {"kind": "attack", "scale": 1.3, "name": "全力一击"}
	return {"kind": "attack", "scale": 1.0, "name": "挥击"}


# ============================================================================
# 回合结算
# ============================================================================

## 结算一个回合：玩家选技能，训练师 AI 应招。返回不可变 beat 序列供 UI 回放。
## player_skill: pulse | signature | shelter | resonance。
static func play_trainer_turn(initial: Dictionary, player_skill: String) -> Array:
	if str(initial.get("result", "choose")) != "choose":
		return []
	var beats: Array = []
	var b: Dictionary = initial.duplicate(true)
	var roster: Array = b["roster"] as Array
	var team: Array = b.get("team", [])

	# 训练师先决定出战成员。
	var choose := _choose_unit(b)
	if choose >= 0 and choose != int(b.get("active", 0)):
		b["active"] = choose
		var foe_u := roster[choose] as Dictionary
		beats.append({"state": b.duplicate(true), "source": "switch",
			"text": "%s 派出 %s" % [str(b.get("trainer_name", "")), str(foe_u.get("name", ""))], "damage": 0})

	# 玩家宠物 = team[0]（简化：训练师战玩家用单只出战宠物）。
	# 完整编队对战留给后续批次；此处用 prepare_fighter 构造的玩家宠物。
	var pet := _build_player_pet(b)
	if pet.is_empty():
		return beats
	var foe := active_foe(b)
	if foe.is_empty():
		return beats

	var player_scale := 1.0
	var player_guard := 1.0
	match player_skill:
		"resonance": player_scale = 2.0
		"signature": player_scale = 1.3; player_guard = 0.5
		"shelter": player_scale = 0.0; player_guard = 0.2
		_: player_scale = 1.0

	var t_skill := _trainer_skill(b, pet, foe)
	var pet_speed := int(pet.get("speed", 0))
	var foe_speed := int(foe.get("speed", 0))
	var player_first: bool = pet_speed >= foe_speed or player_skill == "shelter"

	var do_player := func() -> void:
		if int(pet.get("hp", 0)) <= 0:
			return
		if player_skill == "shelter":
			var heal: int = mini(int(pet.get("max", 1)) - int(pet.get("hp", 0)), int(round(float(pet.get("max", 1)) * 0.2)))
			pet["hp"] = int(pet.get("hp", 0)) + heal
			beats.append({"state": b.duplicate(true), "source": "player",
				"text": "%s 守心回复 %d" % [str(pet.get("name", "")), heal], "damage": 0})
		else:
			var dmg: int = mini(int(foe.get("hp", 0)), maxi(1, int(round(float(pet.get("power", 1)) * player_scale * elem_factor(str(pet.get("element", "")), str(foe.get("element", "")))))))
			foe["hp"] = int(foe.get("hp", 0)) - dmg
			beats.append({"state": b.duplicate(true), "source": "player",
				"text": "%s 攻击 %s −%d" % [str(pet.get("name", "")), str(foe.get("name", "")), dmg], "damage": dmg})

	var do_trainer := func() -> void:
		if int(foe.get("hp", 0)) <= 0 or int(pet.get("hp", 0)) <= 0:
			return
		if str(t_skill.get("kind", "")) == "shelter":
			beats.append({"state": b.duplicate(true), "source": "trainer",
				"text": "%s 蓄力守御" % str(foe.get("name", "")), "damage": 0})
		else:
			var dmg2: int = mini(int(pet.get("hp", 0)), maxi(1, int(round(float(foe.get("power", 1)) * float(t_skill.get("scale", 1.0)) * elem_factor(str(foe.get("element", "")), str(pet.get("element", ""))) * player_guard))))
			pet["hp"] = int(pet.get("hp", 0)) - dmg2
			beats.append({"state": b.duplicate(true), "source": "trainer",
				"text": "%s %s · %s −%d" % [str(foe.get("name", "")), str(t_skill.get("name", "")), str(pet.get("name", "")), dmg2], "damage": dmg2})

	if player_first:
		do_player.call()
		if int(foe.get("hp", 0)) > 0:
			do_trainer.call()
	else:
		do_trainer.call()
		if int(pet.get("hp", 0)) > 0:
			do_player.call()

	# 胜负判定。
	var foe_down := true
	for u in roster:
		if int((u as Dictionary).get("hp", 0)) > 0:
			foe_down = false
			break
	var result := "choose"
	if foe_down:
		result = "won"
	elif int(pet.get("hp", 0)) <= 0:
		result = "lost"
	b["result"] = result
	b["turn"] = int(b.get("turn", 1)) + 1
	if not beats.is_empty():
		(beats[beats.size() - 1] as Dictionary)["state"] = b.duplicate(true)
	return beats


## 构造玩家出战宠物（单只，取 WorldState 当前出战伙伴）。
static func _build_player_pet(b: Dictionary) -> Dictionary:
	var ws: Variant = _world_state()
	if ws == null:
		return {}
	var owned: Dictionary = ws.get("companions_owned")
	var active := str(ws.get("active_companion"))
	var level := 1
	if ws.has_method("get_companion_level"):
		level = int(ws.call("get_companion_level", active))
	var rank := int(owned.get(active, 1))
	var engine: Variant = load("res://core/PetBattleEngine.gd")
	if not is_instance_valid(engine):
		return {}
	var training: Dictionary = {}
	var rec: Variant = (ws.get("companion_training") as Dictionary).get(active, {})
	if rec is Dictionary and (rec as Dictionary).get("summary") is Dictionary:
		training = (rec as Dictionary)["summary"] as Dictionary
	return engine.call("prepare_fighter", active, rank, level, int(ws.get("max_shield")), int(ws.get("cannon_damage")), training)


static func _world_state() -> Variant:
	var tree := Engine.get_main_loop() as SceneTree
	return tree.root.get_node_or_null("WorldState") if tree else null


# ============================================================================
# 奖励
# ============================================================================

## 训练师战奖励摘要（供 UI 与 WorldState 结算）。
static func trainer_rewards(b: Dictionary) -> Dictionary:
	var trainer := trainer_by_id(str(b.get("trainer_id", "")))
	if trainer.is_empty():
		return {}
	var reward: Dictionary = trainer.get("rewards", {})
	return {
		"cores": int(reward.get("cores", 0)),
		"badge": reward.get("badge", null),
		"title": reward.get("title", null),
		"trainer_id": str(trainer.get("id", "")),
	}


# ============================================================================
# 自检
# ============================================================================

static func self_check() -> Dictionary:
	var passed := 0
	var failed := 0
	var detail: Dictionary = {}

	if trainers().size() == 6:
		passed += 1
	else:
		failed += 1
		detail["trainers.count"] = "expected 6, got %d" % trainers().size()

	if gym_trainers().size() == 3:
		passed += 1
	else:
		failed += 1
		detail["gym_trainers.count"] = "expected 3, got %d" % gym_trainers().size()

	# 元素相克：风克潮、潮克岩、岩克风。
	if elem_factor("风", "潮") > 1.0 and elem_factor("潮", "岩") > 1.0 and elem_factor("岩", "风") > 1.0:
		passed += 1
	else:
		failed += 1
		detail["elem_factor"] = "element triangle wrong"
	if elem_factor("潮", "风") < 1.0:
		passed += 1
	else:
		failed += 1
		detail["elem_factor.reverse"] = "reverse should be < 1"

	# 训练师战可开局（需要 WorldState，headless 下可能为空 → 只验数据）。
	var t := trainer_by_id("trainer-wind")
	if not t.is_empty() and (t.get("team", []) as Array).size() == 3:
		passed += 1
	else:
		failed += 1
		detail["trainer-wind"] = "missing or wrong team size"

	# 奖励摘要。
	var b := {"trainer_id": "trainer-wind"}
	var rw := trainer_rewards(b)
	if int(rw.get("cores", 0)) == 40:
		passed += 1
	else:
		failed += 1
		detail["rewards"] = "cores mismatch"

	return {"ok": failed == 0, "passed": passed, "failed": failed, "detail": detail}
