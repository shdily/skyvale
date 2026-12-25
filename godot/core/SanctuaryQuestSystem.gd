class_name SanctuaryQuestSystem
extends RefCounted
## Pure-logic controller for all 6 Sanctuaries (4 core + 5th「晴岚花房」`amber-greenhouse` + 6th「星穹天象台」`starlight-observatory`):
## - Unlock prerequisite checking (aligned with sanctuaries.ts / sanctuaries.json)
## - Relic bonus computation (all 6 sanctuary relics)
## - 3-Act Training Echo orchestration + Greenhouse Data Augmentation + Observatory Softmax Temperature Sampling
## - End-to-end Sanctuary victory settlement (exclusive companion + relic + XP/shards + WorldState persistence)

const SANCTUARY_IDS: Array[String] = [
	"dawn-cavern",
	"waterfall-grotto",
	"mirror-illusion",
	"tide-echo-ruins",
	"amber-greenhouse",
	"starlight-observatory",
]

const FALLBACK_SANCTUARIES: Dictionary = {
	"dawn-cavern": {
		"id": "dawn-cavern",
		"name": "萤晶洞窟",
		"sectorId": "sector-start",
		"firstClearShards": 65,
		"replayShards": 25,
		"firstClearXp": 180,
		"exclusiveCompanionId": "cavern-spark",
		"requiredAbility": "assist",
		"relic": {
			"id": "relic-cavern-core",
			"name": "晶窟共鸣核",
			"summary": "护势上限 +25",
			"bonusShield": 25,
		},
		"eliteEnemyId": "sanctuary-elite-cavern",
	},
	"waterfall-grotto": {
		"id": "waterfall-grotto",
		"name": "飞瀑花庭",
		"sectorId": "sector-arch",
		"firstClearShards": 80,
		"replayShards": 30,
		"firstClearXp": 230,
		"exclusiveCompanionId": "foam-fin",
		"requiredAbility": "flight",
		"relic": {
			"id": "relic-foam-wings",
			"name": "水帘流光翼",
			"summary": "行进速度 +12%",
			"bonusSpeed": 0.12,
		},
		"eliteEnemyId": "sanctuary-elite-grotto",
	},
	"mirror-illusion": {
		"id": "mirror-illusion",
		"name": "月镜水廊",
		"sectorId": "sector-arch",
		"firstClearShards": 90,
		"replayShards": 35,
		"firstClearXp": 260,
		"exclusiveCompanionId": "prism-moth",
		"requiredAbility": "guard",
		"requiresMirrorRuins": 2,
		"relic": {
			"id": "relic-prism-charm",
			"name": "幻镜折光佩",
			"summary": "伙伴技能冷却 -18%",
			"cooldownReduction": 0.18,
		},
		"eliteEnemyId": "sanctuary-elite-illusion",
	},
	"tide-echo-ruins": {
		"id": "tide-echo-ruins",
		"name": "潮汐圣殿",
		"sectorId": "sector-deep",
		"firstClearShards": 140,
		"replayShards": 50,
		"firstClearXp": 380,
		"exclusiveCompanionId": "astral-echo",
		"requiredAbility": "assist",
		"requiredAbilitiesAll": ["assist", "guard", "flight"],
		"requiresBossId": "boss-entropy-overlord",
		"relic": {
			"id": "relic-astrolabe-seal",
			"name": "残响星盘印",
			"summary": "精灵灵力 +10",
			"bonusDamage": 10,
		},
		"eliteEnemyId": "sanctuary-elite-ruins",
	},
	"amber-greenhouse": {
		"id": "amber-greenhouse",
		"name": "晴岚花房",
		"sectorId": "sector-start",
		"firstClearShards": 75,
		"replayShards": 28,
		"firstClearXp": 210,
		"exclusiveCompanionId": "petal-sprite",
		"requiredAbility": "assist",
		"relic": {
			"id": "relic-amber-dew",
			"name": "花房暖阳露",
			"summary": "护势上限 +20 · 移速 +6%",
			"bonusShield": 20,
			"bonusSpeed": 0.06,
		},
		"eliteEnemyId": "sanctuary-elite-greenhouse",
	},
	"starlight-observatory": {
		"id": "starlight-observatory",
		"name": "星穹天象台",
		"sectorId": "sector-deep",
		"firstClearShards": 120,
		"replayShards": 42,
		"firstClearXp": 320,
		"exclusiveCompanionId": "comet-owl",
		"requiredAbility": "flight",
		"relic": {
			"id": "relic-star-orrery",
			"name": "天象星轨仪",
			"summary": "精灵灵力 +12 · 冷却 -10%",
			"bonusDamage": 12,
			"cooldownReduction": 0.10,
		},
		"eliteEnemyId": "sanctuary-elite-observatory",
	},
}


static func _get_game_data() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree and (loop as SceneTree).root != null:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null


static func _get_world_state() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree and (loop as SceneTree).root != null:
		return (loop as SceneTree).root.get_node_or_null("WorldState")
	return null


static func get_sanctuary_def(sanctuary_id: String) -> Dictionary:
	var gd := _get_game_data()
	if gd != null and gd.has_method("get_sanctuary"):
		var sdef: Variant = gd.call("get_sanctuary", sanctuary_id)
		if sdef is Dictionary and not (sdef as Dictionary).is_empty():
			return (sdef as Dictionary).duplicate(true)
	if FALLBACK_SANCTUARIES.has(sanctuary_id):
		return (FALLBACK_SANCTUARIES[sanctuary_id] as Dictionary).duplicate(true)
	return {}


static func find_sanctuary_for_enemy(enemy_id: String) -> Dictionary:
	if enemy_id == "":
		return {}
	var gd := _get_game_data()
	if gd != null and gd.get("sanctuaries") is Array:
		for s_var in gd.get("sanctuaries") as Array:
			if s_var is Dictionary and (s_var as Dictionary).get("eliteEnemy") is Dictionary:
				var elite: Dictionary = (s_var as Dictionary)["eliteEnemy"] as Dictionary
				if str(elite.get("id", "")) == enemy_id:
					return (s_var as Dictionary).duplicate(true)
	for sid in SANCTUARY_IDS:
		var fb: Dictionary = FALLBACK_SANCTUARIES[sid] as Dictionary
		if str(fb.get("eliteEnemyId", "")) == enemy_id:
			return fb.duplicate(true)
	return {}


static func compute_relic_bonuses(unlocked_relics: Dictionary) -> Dictionary:
	var bonus_shield: int = 0
	var bonus_speed: float = 0.0
	var bonus_damage: int = 0
	var cooldown_reduction: float = 0.0
	var active_ids: Array[String] = []

	for sid in SANCTUARY_IDS:
		var sdef := get_sanctuary_def(sid)
		var relic: Dictionary = sdef.get("relic", {}) as Dictionary if sdef.get("relic") is Dictionary else {}
		var rid := str(relic.get("id", ""))
		if rid == "" or not bool(unlocked_relics.get(rid, false)):
			continue
		active_ids.append(rid)
		bonus_shield += int(relic.get("bonusShield", 0))
		bonus_speed += float(relic.get("bonusSpeed", 0.0))
		bonus_damage += int(relic.get("bonusDamage", 0))
		cooldown_reduction += float(relic.get("cooldownReduction", 0.0))

	return {
		"bonus_shield": bonus_shield,
		"bonus_speed": bonus_speed,
		"bonus_damage": bonus_damage,
		"cooldown_reduction": cooldown_reduction,
		"cooldown_scale": maxf(0.6, 1.0 - cooldown_reduction),
		"speed_multiplier": 1.0 + bonus_speed,
		"relic_ids": active_ids,
	}


static func get_sanctuary_unlock_state(sanctuary_id: String, snapshot: Dictionary = {}) -> Dictionary:
	var sdef := get_sanctuary_def(sanctuary_id)
	if sdef.is_empty():
		return {"unlocked": false, "reason": "未知秘境编号：%s" % sanctuary_id}

	var defeated: Dictionary = {}
	var mastered: Dictionary = {}
	var owned: Dictionary = {}
	if not snapshot.is_empty():
		defeated = snapshot.get("defeated_enemies", {}) as Dictionary if snapshot.get("defeated_enemies") is Dictionary else {}
		mastered = snapshot.get("mastered_knowledge", {}) as Dictionary if snapshot.get("mastered_knowledge") is Dictionary else {}
		owned = snapshot.get("companions_owned", {}) as Dictionary if snapshot.get("companions_owned") is Dictionary else {}
	else:
		var ws := _get_world_state()
		if ws != null:
			defeated = ws.get("defeated_enemies") as Dictionary if ws.get("defeated_enemies") is Dictionary else {}
			mastered = ws.get("mastered_knowledge") as Dictionary if ws.get("mastered_knowledge") is Dictionary else {}
			owned = ws.get("companions_owned") as Dictionary if ws.get("companions_owned") is Dictionary else {}

	var req_boss := str(sdef.get("requiresBossId", ""))
	if req_boss != "" and int(defeated.get(req_boss, 0)) <= 0:
		return {
			"unlocked": false,
			"missing_boss": req_boss,
			"reason": "需先击败暮潮首领「长夜领主」解开残响封印。",
		}

	var req_abilities: Variant = sdef.get("requiredAbilitiesAll", [])
	if req_abilities is Array and not (req_abilities as Array).is_empty():
		var gd := _get_game_data()
		var species_map: Dictionary = gd.get("companions") as Dictionary if (gd != null and gd.get("companions") is Dictionary) else {}
		var owned_abilities: Dictionary = {}
		for cid_v in owned.keys():
			if int(owned[cid_v]) <= 0:
				continue
			var cid := str(cid_v)
			if species_map.has(cid) and species_map[cid] is Dictionary:
				owned_abilities[str((species_map[cid] as Dictionary).get("ability", ""))] = true
			elif HabitatEcologyEngine.CAPTURE_RULES.has(cid):
				owned_abilities[str((HabitatEcologyEngine.CAPTURE_RULES[cid] as Dictionary).get("ability", ""))] = true
		var missing_ab: Array[String] = []
		for ab_v in req_abilities as Array:
			var ab := str(ab_v)
			if not owned_abilities.has(ab):
				missing_ab.append(ab)
		if not missing_ab.is_empty():
			return {
				"unlocked": false,
				"missing_abilities": missing_ab,
				"reason": "需集齐协击/守护/飞行三类伙伴能力（尚缺：%s）。" % ", ".join(missing_ab),
			}

	var req_ruins := int(sdef.get("requiresMirrorRuins", 0))
	if req_ruins > 0:
		var ch2_done := 0
		for k_v in mastered.keys():
			var ks := str(k_v)
			if bool(mastered[k_v]) and (ks.begins_with("2.") or ks == "architecture" or ks == "evaluation"):
				ch2_done += 1
		if ch2_done < req_ruins:
			return {
				"unlocked": false,
				"reason": "需先点亮银叶林海 %d 座遗迹（当前 %d/%d）。" % [req_ruins, ch2_done, req_ruins],
			}

	return {"unlocked": true, "reason": "秘境入口星盘已共鸣开启。"}


## Evaluate all 3 Acts of 4th Sanctuary「潮汐圣殿」(`tide-echo-ruins`) and optionally commit progress to WorldState.
static func evaluate_tidal_temple_three_acts(
	act1_params: Dictionary = {},
	act2_params: Dictionary = {},
	act3_params: Dictionary = {},
	world_state: Node = null
) -> Dictionary:
	var act1 := KnowledgeLabEngine.eval_tidal_echo_act1_regularization(
		float(act1_params.get("l2", act1_params.get("l2_lambda", 0.25))),
		int(act1_params.get("poly_degree", 7))
	)
	var act2 := KnowledgeLabEngine.eval_tidal_echo_act2_lora(
		int(act2_params.get("rank", 8)),
		int(act2_params.get("d_in", act2_params.get("d_model", 512))),
		int(act2_params.get("d_out", act2_params.get("d_model", 512))),
		float(act2_params.get("alpha", 16.0)),
		int(act2_params.get("steps", 20))
	)
	var act3 := KnowledgeLabEngine.eval_tidal_echo_act3_convergence(
		float(act3_params.get("l2", 0.05)),
		float(act3_params.get("learning_rate", 0.32)),
		bool(act3_params.get("early_stop", true)),
		str(act3_params.get("dataset_id", "verified")),
		str(act3_params.get("plan_id", "last-block")),
		int(act3_params.get("batch_size", 8))
	)

	var a1_ok := bool(act1.get("passed", false))
	var a2_ok := bool(act2.get("passed", false))
	var a3_ok := bool(act3.get("passed", false))
	var acts_cleared := (1 if a1_ok else 0) + (1 if a2_ok else 0) + (1 if a3_ok else 0)
	var all_passed := acts_cleared == 3

	var ws := world_state if world_state != null else _get_world_state()
	if ws != null and ws.has_method("record_tidal_echo_act"):
		ws.call("record_tidal_echo_act", 1, a1_ok, {"l2_lambda": act1.get("l2_lambda", 0.25)})
		ws.call("record_tidal_echo_act", 2, a2_ok, {"rank": act2.get("rank", 8), "trainable_ratio": act2.get("trainable_ratio", 0.0)})
		ws.call("record_tidal_echo_act", 3, a3_ok, {"validation_loss": act3.get("validation_loss", 1.0), "chosen_step": act3.get("chosen_step", 0)})

	return {
		"sanctuary_id": "tide-echo-ruins",
		"act1": act1,
		"act2": act2,
		"act3": act3,
		"act1_passed": a1_ok,
		"act2_passed": a2_ok,
		"act3_passed": a3_ok,
		"acts_cleared": acts_cleared,
		"all_acts_cleared": all_passed,
		"passed": all_passed,
		"guardian_id": "sanctuary-elite-ruins",
		"exclusive_companion_id": "astral-echo",
		"relic_id": "relic-astrolabe-seal",
		"feedback": "潮汐圣殿三幕残响全数共振！曜冠狮鹫已现身终焉星盘台，击败即可结缘「星穹残响」并获颁「残响星盘印（灵力 +10）」！" if all_passed else "三幕训练残响进度 %d/3（需依次完成：正则化平顺 → LoRA 低秩旁路 → 验证门控稳态收敛）。" % acts_cleared,
	}


## Evaluate 5th Sanctuary「晴岚花房」(`amber-greenhouse`) 3-mode Data Augmentation Bed mechanism.
static func evaluate_greenhouse_augmentation(mode_idx: int) -> Dictionary:
	var idx: int = posmod(mode_idx, 3)
	var aug_presets: Array[Array] = [
		[],
		["small_rotation", "color_jitter"],
		["small_rotation", "vertical_flip_digit"],
	]
	var mode_labels: Array[String] = [
		"原始单样本 · 过拟合 (多样性不足)",
		"轻量旋转与色温增广 · 稳健泛化 ✓",
		"过度扭曲破坏语义 · 标签漂移",
	]
	var val_acc: float = 0.72 if idx == 0 else (0.93 if idx == 1 else 0.56)
	var semantic_intact: bool = (idx != 2)
	var diversity: float = 0.18 if idx == 0 else (0.86 if idx == 1 else 0.94)
	var passed: bool = (idx == 1)

	if ResourceLoader.exists("res://core/KnowledgeLabEngine.gd"):
		var scr: Resource = load("res://core/KnowledgeLabEngine.gd")
		if scr is GDScript:
			var res_v: Variant = scr.call("eval_chapter_3_1_augmentation", aug_presets[idx])
			if res_v is Dictionary:
				var d: Dictionary = res_v as Dictionary
				val_acc = float(d.get("val_accuracy", d.get("generalization_score", val_acc)))
				semantic_intact = bool(d.get("semantic_intact", semantic_intact))
				passed = bool(d.get("passed", passed))

	return {
		"sanctuary_id": "amber-greenhouse",
		"mode_idx": idx,
		"mode_label": mode_labels[idx],
		"aug_modes": aug_presets[idx],
		"val_accuracy": val_acc,
		"diversity": diversity,
		"semantic_intact": semantic_intact,
		"passed": passed,
		"feedback": "保语义增广激活！花瓣样本在温和旋角与色温扰动下实现稳健泛化。" if passed else ("警告：过度变换破坏样本原本语义，导致标签漂移！" if not semantic_intact else "样本过于单一，温床模型容易过拟合到固定视角。"),
	}


## Evaluate 6th Sanctuary「星穹天象台」(`starlight-observatory`) 3-mode Softmax Temperature Orrery mechanism.
static func evaluate_observatory_temperature(mode_idx: int) -> Dictionary:
	var idx: int = posmod(mode_idx, 3)
	var temps: Array[float] = [0.2, 0.8, 1.8]
	var mode_labels: Array[String] = [
		"T = 0.2 · 低温贪心塌缩",
		"T = 0.8 · 平衡创造分布 ✓",
		"T = 1.8 · 高温混沌发散",
	]
	var temp: float = temps[idx]
	var logits: Array[float] = [3.2, 2.5, 1.8, 1.1, 0.4, -0.3]
	var max_scaled: float = -1e9
	for z in logits:
		max_scaled = maxf(max_scaled, z / temp)
	var exps: Array[float] = []
	var sum_exp: float = 0.0
	for z in logits:
		var ev: float = exp(z / temp - max_scaled)
		exps.append(ev)
		sum_exp += ev
	var probs: Array[float] = []
	var entropy: float = 0.0
	var top1_prob: float = 0.0
	for ev in exps:
		var p: float = ev / maxf(sum_exp, 1e-12)
		probs.append(p)
		top1_prob = maxf(top1_prob, p)
		if p > 1e-9:
			entropy -= p * log(p)
	var max_entropy: float = log(float(logits.size()))
	var norm_entropy: float = clampf(entropy / maxf(max_entropy, 1e-6), 0.0, 1.0)
	var passed: bool = (idx == 1)

	return {
		"sanctuary_id": "starlight-observatory",
		"mode_idx": idx,
		"temperature": temp,
		"mode_label": mode_labels[idx],
		"probs": probs,
		"top1_prob": top1_prob,
		"entropy": entropy,
		"normalized_entropy": norm_entropy,
		"passed": passed,
		"feedback": "星仪达成平衡分布！T=0.8 既守住高概率主航道，又保留优雅创造力。" if passed else ("低温 T=0.2 使星珠塌缩为单一路径，输出趋于单调重复。" if idx == 0 else "高温 T=1.8 使分布趋近均匀噪声，星轨失焦发散！"),
	}


## Complete sanctuary victory settlement: first clear vs replay rewards + exclusive companion + relic bonus.
static func settle_sanctuary_victory(sanctuary_id: String, world_state: Node = null) -> Dictionary:
	var sdef := get_sanctuary_def(sanctuary_id)
	if sdef.is_empty():
		return {"ok": false, "sanctuary_id": sanctuary_id, "reason": "unknown_sanctuary"}

	var ws := world_state if world_state != null else _get_world_state()
	var prev_clears := 0
	if ws != null and ws.get("cleared_sanctuaries") is Dictionary:
		prev_clears = int((ws.get("cleared_sanctuaries") as Dictionary).get(sanctuary_id, 0))
	var first_clear := (prev_clears == 0)

	var reward_xp := int(sdef.get("firstClearXp", 180)) if first_clear else int(round(float(sdef.get("firstClearXp", 180)) * 0.45))
	var reward_shards := int(sdef.get("firstClearShards", 65)) if first_clear else int(sdef.get("replayShards", 25))
	var comp_id := str(sdef.get("exclusiveCompanionId", ""))
	var relic: Dictionary = sdef.get("relic", {}) as Dictionary if sdef.get("relic") is Dictionary else {}
	var relic_id := str(relic.get("id", ""))

	var had_relic := false
	var had_comp := false
	if ws != null:
		if ws.has_method("has_relic") and relic_id != "":
			had_relic = bool(ws.call("has_relic", relic_id))
		if ws.get("companions_owned") is Dictionary and comp_id != "":
			had_comp = (ws.get("companions_owned") as Dictionary).has(comp_id)
		ws.call("record_sanctuary_clear", sanctuary_id, reward_xp, reward_shards, comp_id)

	return {
		"ok": true,
		"sanctuary_id": sanctuary_id,
		"sanctuary_name": str(sdef.get("name", sanctuary_id)),
		"first_clear": first_clear,
		"clears": prev_clears + 1,
		"reward_xp": reward_xp,
		"reward_shards": reward_shards,
		"exclusive_companion_id": comp_id,
		"companion_newly_unlocked": (not had_comp) and comp_id != "",
		"relic": relic.duplicate(true),
		"relic_id": relic_id,
		"relic_newly_unlocked": (not had_relic) and relic_id != "",
		"bonus_damage": int(relic.get("bonusDamage", 0)),
		"bonus_shield": int(relic.get("bonusShield", 0)),
		"bonus_speed": float(relic.get("bonusSpeed", 0.0)),
		"cooldown_reduction": float(relic.get("cooldownReduction", 0.0)),
	}
