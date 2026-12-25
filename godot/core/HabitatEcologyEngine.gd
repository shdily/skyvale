class_name HabitatEcologyEngine
extends RefCounted
## Pure-logic habitat ecology, wild companion befriending/capture rules (all 18 species),
## and 6-pet battle party formation validator (aligned with docs/basemap/16 & 17).

const PARTY_MAX_SIZE := 6
const TIER_STEP_COUNTS: Array[int] = [3, 4, 5]
const TIER_REWARD_XP: int = 20
const TIER_REWARD_SHARDS: Array[int] = [8, 12, 16]

const ALL_COMPANION_IDS: Array[String] = [
	"foundation", "echo", "moss", "kite", "mirror", "tide",
	"seedbell", "shale", "swift",
	"cavern-spark", "foam-fin", "prism-moth", "astral-echo",
	"petal-sprite", "comet-owl", "sun-fawn", "mist-kitsune", "star-griffin",
]

const ALL_13_COMPANION_IDS: Array[String] = ALL_COMPANION_IDS

const HABITAT_DEFS: Dictionary = {
	"seed-hollow": {
		"id": "seed-hollow",
		"aliases": ["seed-hollow"],
		"sector_id": "sector-start",
		"name": "籽铃坡",
		"pet_id": "seedbell",
		"pet_name": "芽铃兽",
		"ability": "assist",
		"mechanic": "sequence_melody",
		"cue": "跟着亮起的籽铃顺序回应它（有序序列输入）",
		"pos": Vector3(-10.0, 2.0, 32.0),
	},
	"shale-creek": {
		"id": "shale-creek",
		"aliases": ["shale-creek", "tide-creek"],
		"sector_id": "sector-arch",
		"name": "潮纹溪",
		"pet_id": "shale",
		"pet_name": "砾潮龟",
		"ability": "guard",
		"mechanic": "argmax_rain",
		"cue": "撑开叶伞对准雨量最多的一列（唯一最大值 argmax）",
		"pos": Vector3(197.0, 2.0, 22.0),
	},
	"wind-perch": {
		"id": "wind-perch",
		"aliases": ["wind-perch"],
		"sector_id": "sector-deep",
		"name": "风羽台",
		"pet_id": "swift",
		"pet_name": "折羽雀",
		"ability": "flight",
		"mechanic": "wind_angle",
		"cue": "调节羽箭起飞角抵消风偏，精准命中目标角（线性偏移预测）",
		"pos": Vector3(423.0, 2.0, 35.0),
	},
	"amber-meadow": {
		"id": "amber-meadow",
		"aliases": ["amber-meadow"],
		"sector_id": "sector-start",
		"name": "晴穗花坪",
		"pet_id": "sun-fawn",
		"pet_name": "晴穗鹿",
		"ability": "assist",
		"mechanic": "sequence_melody",
		"cue": "跟着暖金花铃的节拍依次回应晴穗鹿群（有序序列输入）",
		"pos": Vector3(52.0, 2.0, 82.0),
	},
	"lantern-grove": {
		"id": "lantern-grove",
		"aliases": ["lantern-grove"],
		"sector_id": "sector-arch",
		"name": "萤灯樱涧",
		"pet_id": "mist-kitsune",
		"pet_name": "岚雾狐",
		"ability": "guard",
		"mechanic": "argmax_rain",
		"cue": "辨明最密樱雨落点，撑开雾灯护罩守护岚雾狐（唯一最大值 argmax）",
		"pos": Vector3(244.0, 2.0, 96.0),
	},
	"astral-cliff": {
		"id": "astral-cliff",
		"aliases": ["astral-cliff"],
		"sector_id": "sector-deep",
		"name": "星落风崖",
		"pet_id": "star-griffin",
		"pet_name": "星羽鹫",
		"ability": "flight",
		"mechanic": "wind_angle",
		"cue": "读懂高崖侧风漂移，校准星羽鹫迎风起飞角（线性偏移预测）",
		"pos": Vector3(548.0, 2.0, -64.0),
	},
}

const CAPTURE_RULES: Dictionary = {
	"foundation": {
		"comp_id": "foundation", "name": "小岚兽", "element": "wind", "ability": "flight",
		"source_type": "starter", "source_id": "foundation", "source_label": "初始预训练基座伙伴",
		"capture_hint": "冒险初始自动同行，掌握新知识节点后点亮纹路。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"echo": {
		"comp_id": "echo", "name": "循声团", "element": "tide", "ability": "assist",
		"source_type": "battle_capture", "source_id": "mob-noise-slime", "source_label": "铃风原野 · 杂音团子",
		"capture_hint": "在铃风原野击败或削弱杂音团子（HP ≤ 40%）后结伴收服。",
		"base_rate": 0.72, "guaranteed": false,
	},
	"moss": {
		"comp_id": "moss", "name": "苔甲", "element": "rock", "ability": "guard",
		"source_type": "battle_capture", "source_id": "mob-overfit-mimic", "source_label": "铃风原野 · 拟形狸",
		"capture_hint": "击败拟形狸或在残血状态（HP ≤ 40%）触发收服。",
		"base_rate": 0.70, "guaranteed": false,
	},
	"kite": {
		"comp_id": "kite", "name": "山岚翎", "element": "wind", "ability": "flight",
		"source_type": "boss_capture", "source_id": "boss-nan-hydra", "source_label": "第一域首领 · 赤焰三首兽",
		"capture_hint": "击破赤焰三首兽知识护势并获胜后必定结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"mirror": {
		"comp_id": "mirror", "name": "银叶铃", "element": "tide", "ability": "assist",
		"source_type": "boss_capture", "source_id": "boss-blind-titan", "source_label": "第二域首领 · 古木巨像",
		"capture_hint": "击破古木巨像知识护势并获胜后必定结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"tide": {
		"comp_id": "tide", "name": "暮潮鳞", "element": "tide", "ability": "guard",
		"source_type": "boss_capture", "source_id": "boss-entropy-overlord", "source_label": "终章首领 · 长夜领主",
		"capture_hint": "击破长夜领主双阶段护势并获胜后必定结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"seedbell": {
		"comp_id": "seedbell", "name": "芽铃兽", "element": "wind", "ability": "assist",
		"source_type": "habitat_befriend", "source_id": "seed-hollow", "source_label": "栖地结伴 · 籽铃坡",
		"capture_hint": "在籽铃坡完成第 1 阶（3 步）有序籽铃音律合练即可结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"shale": {
		"comp_id": "shale", "name": "砾潮龟", "element": "rock", "ability": "guard",
		"source_type": "habitat_befriend", "source_id": "shale-creek", "source_label": "栖地结伴 · 潮纹溪",
		"capture_hint": "在潮纹溪完成第 1 阶（3 步）argmax 叶伞挡雨合练即可结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"swift": {
		"comp_id": "swift", "name": "折羽雀", "element": "wind", "ability": "flight",
		"source_type": "habitat_befriend", "source_id": "wind-perch", "source_label": "栖地结伴 · 风羽台",
		"capture_hint": "在风羽台完成第 1 阶（3 步）风偏放飞预测合练即可结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"cavern-spark": {
		"comp_id": "cavern-spark", "name": "晶响灵", "element": "rock", "ability": "assist",
		"source_type": "sanctuary_clear", "source_id": "dawn-cavern", "source_label": "秘境通关 · 萤晶洞窟",
		"capture_hint": "通过萤晶洞窟梯度晶轨机关并击败晶背岩熊后结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"foam-fin": {
		"comp_id": "foam-fin", "name": "瀑影鳐", "element": "tide", "ability": "flight",
		"source_type": "sanctuary_clear", "source_id": "waterfall-grotto", "source_label": "秘境通关 · 飞瀑花庭",
		"capture_hint": "通过飞瀑花庭 3×3 卷积桥板并击败铃潮飞鳐后结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"prism-moth": {
		"comp_id": "prism-moth", "name": "镜纱蛾", "element": "wind", "ability": "guard",
		"source_type": "sanctuary_clear", "source_id": "mirror-illusion", "source_label": "秘境通关 · 月镜水廊",
		"capture_hint": "通过月镜水廊 Q/K/V 折光阵并击败月镜灵狐后结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"astral-echo": {
		"comp_id": "astral-echo", "name": "星穹残响", "element": "rock", "ability": "assist",
		"source_type": "sanctuary_clear", "source_id": "tide-echo-ruins", "source_label": "秘境通关 · 潮汐圣殿",
		"capture_hint": "通过潮汐圣殿三幕残响星盘并击败曜冠狮鹫后结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"petal-sprite": {
		"comp_id": "petal-sprite", "name": "晴花灵", "element": "wind", "ability": "assist",
		"source_type": "sanctuary_clear", "source_id": "amber-greenhouse", "source_label": "秘境通关 · 晴岚花房",
		"capture_hint": "通过晴岚花房数据增强机关并击败琥珀花冠兽后结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"comet-owl": {
		"comp_id": "comet-owl", "name": "星轨鸮", "element": "wind", "ability": "flight",
		"source_type": "sanctuary_clear", "source_id": "starlight-observatory", "source_label": "秘境通关 · 星穹天象台",
		"capture_hint": "通过星穹天象台星轨校准机关并击败星冕观测者后结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"sun-fawn": {
		"comp_id": "sun-fawn", "name": "晴穗鹿", "element": "rock", "ability": "assist",
		"source_type": "habitat_befriend", "source_id": "amber-meadow", "source_label": "栖地结伴 · 晴穗花坪",
		"capture_hint": "在晴穗花坪完成第 1 阶（3 步）暖金花铃节拍合练即可结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"mist-kitsune": {
		"comp_id": "mist-kitsune", "name": "岚雾狐", "element": "tide", "ability": "guard",
		"source_type": "habitat_befriend", "source_id": "lantern-grove", "source_label": "栖地结伴 · 萤灯樱涧",
		"capture_hint": "在萤灯樱涧完成第 1 阶（3 步）argmax 樱雨护灯合练即可结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
	"star-griffin": {
		"comp_id": "star-griffin", "name": "星羽鹫", "element": "wind", "ability": "flight",
		"source_type": "habitat_befriend", "source_id": "astral-cliff", "source_label": "栖地结伴 · 星落风崖",
		"capture_hint": "在星落风崖完成第 1 阶（3 步）高崖风偏放飞合练即可结伴。",
		"base_rate": 1.0, "guaranteed": true,
	},
}


static func _get_game_data() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null


static func normalize_habitat_id(raw_id: String) -> String:
	var key := raw_id.strip_edges().to_lower()
	if key == "tide-creek":
		return "shale-creek"
	if HABITAT_DEFS.has(key):
		return key
	return ""


static func list_habitats() -> Array:
	return [
		(HABITAT_DEFS["seed-hollow"] as Dictionary).duplicate(true),
		(HABITAT_DEFS["shale-creek"] as Dictionary).duplicate(true),
		(HABITAT_DEFS["wind-perch"] as Dictionary).duplicate(true),
		(HABITAT_DEFS["amber-meadow"] as Dictionary).duplicate(true),
		(HABITAT_DEFS["lantern-grove"] as Dictionary).duplicate(true),
		(HABITAT_DEFS["astral-cliff"] as Dictionary).duplicate(true),
	]


static func get_habitat(habitat_id: String) -> Dictionary:
	var norm := normalize_habitat_id(habitat_id)
	if norm == "":
		return {}
	return (HABITAT_DEFS[norm] as Dictionary).duplicate(true)


static func _next_rng(state: int) -> int:
	var s := state & 0xFFFFFFFF
	if s == 0:
		s = 0x517CC1B7
	s = (s ^ ((s << 13) & 0xFFFFFFFF)) & 0xFFFFFFFF
	s = (s ^ (s >> 17)) & 0xFFFFFFFF
	s = (s ^ ((s << 5) & 0xFFFFFFFF)) & 0xFFFFFFFF
	return s


## Generate deterministic befriending/revisit challenge for any of the 6 habitats at tier 1..3 (3/4/5 steps).
static func generate_habitat_challenge(habitat_id: String, tier: int = 1, seed_val: int = 101) -> Dictionary:
	var norm := normalize_habitat_id(habitat_id)
	if norm == "":
		return {"error": "unknown_habitat", "habitat_id": habitat_id}

	var def: Dictionary = HABITAT_DEFS[norm] as Dictionary
	var clamped_tier := clampi(tier, 1, 3)
	var step_count := TIER_STEP_COUNTS[clamped_tier - 1]
	var rng := _next_rng(seed_val ^ (clamped_tier * 9973) ^ norm.hash())

	var steps: Array = []
	match str(def["mechanic"]):
		"sequence_melody":
			# Ordered bell tones (0=高音铜铃, 1=中音铜铃, 2=低音铜铃) ensuring non-trivial order
			var seq: Array[int] = []
			for i in range(step_count):
				rng = _next_rng(rng)
				var tone := rng % 3
				if i > 0 and tone == seq[i - 1]:
					tone = (tone + 1) % 3
				seq.append(tone)
			for i in range(step_count):
				steps.append({
					"step_index": i,
					"expected_bell": seq[i],
					"sequence_preview": seq.duplicate(),
				})
		"argmax_rain":
			# 3-column rainfall counts with STRICT unique argmax (no ties allowed!)
			for i in range(step_count):
				rng = _next_rng(rng)
				var max_col := rng % 3
				rng = _next_rng(rng)
				var peak := 6 + (rng % 5) # 6..10
				var cols: Array[int] = [0, 0, 0]
				for c in range(3):
					if c == max_col:
						cols[c] = peak
					else:
						rng = _next_rng(rng)
						cols[c] = 1 + (rng % (peak - 1)) # strictly < peak
				steps.append({
					"step_index": i,
					"rain_columns": cols,
					"argmax_column": max_col,
				})
		"wind_angle":
			# Linear wind drift: landing = launch_angle + wind_offset in [0, 90] step 15 deg
			var offsets: Array[int] = [-30, -15, 15, 30]
			for i in range(step_count):
				rng = _next_rng(rng)
				var wind_off := offsets[rng % offsets.size()]
				rng = _next_rng(rng)
				var target_slot := 2 + (rng % 3) # 30, 45, 60 deg -> always solvable in [0..90]!
				var target_angle := target_slot * 15
				var expected_launch := clampi(target_angle - wind_off, 0, 90)
				steps.append({
					"step_index": i,
					"wind_offset_deg": wind_off,
					"target_angle_deg": target_angle,
					"expected_launch_deg": expected_launch,
				})

	return {
		"habitat_id": norm,
		"habitat_name": str(def["name"]),
		"pet_id": str(def["pet_id"]),
		"pet_name": str(def["pet_name"]),
		"mechanic": str(def["mechanic"]),
		"tier": clamped_tier,
		"total_steps": step_count,
		"current_step": 0,
		"wrong_attempts": 0,
		"completed": false,
		"steps": steps,
		"reward_xp": TIER_REWARD_XP,
		"reward_shards": TIER_REWARD_SHARDS[clamped_tier - 1],
		"feedback": str(def["cue"]),
	}


## Pure immutable single-step evaluator for habitat befriending/revisit challenges.
static func evaluate_habitat_step(challenge: Dictionary, answer: Variant) -> Dictionary:
	var ch: Dictionary = challenge.duplicate(true)
	if bool(ch.get("completed", false)):
		return {
			"correct": true,
			"completed": true,
			"challenge": ch,
			"feedback": "本阶合练已完成！",
			"reward_xp": 0,
			"reward_shards": 0,
			"befriend_pet_id": "",
		}

	var steps: Array = ch.get("steps", []) as Array
	var cur := int(ch.get("current_step", 0))
	if cur < 0 or cur >= steps.size():
		return {"correct": false, "completed": false, "challenge": ch, "feedback": "无效合练步骤。"}

	var step_def: Dictionary = steps[cur] as Dictionary
	var mech := str(ch.get("mechanic", ""))
	var pet_label := str(ch.get("pet_name", "伙伴"))
	var is_correct := false
	var fb := ""

	match mech:
		"sequence_melody":
			var picked := int(answer)
			var expected := int(step_def["expected_bell"])
			is_correct = (picked == expected)
			fb = "%s欢快地回应了第 %d 声铜铃！" % [pet_label, cur + 1] if is_correct else "音序偏了！保留已完成前缀，再听一次并重试当前声。"
		"argmax_rain":
			var picked_col := int(answer)
			var expected_col := int(step_def["argmax_column"])
			var cols: Array = step_def["rain_columns"] as Array
			is_correct = (picked_col == expected_col)
			fb = "护罩精准挡住最大雨列（%d 滴）！%s安心探出了头。" % [int(cols[expected_col]), pet_label] if is_correct else "这一列并非雨量最大值（argmax），请对比三列雨滴数再移伞！"
		"wind_angle":
			var launch := int(answer)
			var wind_off := int(step_def["wind_offset_deg"])
			var target := int(step_def["target_angle_deg"])
			var landing := launch + wind_off
			var err := landing - target
			is_correct = (err == 0)
			if is_correct:
				fb = "起飞角 %d° + 风偏 %+d° = %d°，%s稳稳乘风掠过！" % [launch, wind_off, landing, pet_label]
			elif err > 0:
				fb = "落点 %d° 比目标 %d° 偏大 %d°，请调小起飞角重试。" % [landing, target, err]
			else:
				fb = "落点 %d° 比目标 %d° 偏小 %d°，请调大起飞角重试。" % [landing, target, -err]
		_:
			return {"correct": false, "completed": false, "challenge": ch, "feedback": "未知栖地玩法机制。"}

	if is_correct:
		cur += 1
		ch["current_step"] = cur
		if cur >= steps.size():
			ch["completed"] = true
			fb = "第 %d 阶合练圆满完成！「%s」与你的默契提升（+%d XP · +%d 星屑）。" % [
				int(ch["tier"]), str(ch["pet_name"]), int(ch["reward_xp"]), int(ch["reward_shards"])
			]
	else:
		ch["wrong_attempts"] = int(ch.get("wrong_attempts", 0)) + 1

	ch["feedback"] = fb
	var just_completed := bool(ch["completed"])
	return {
		"correct": is_correct,
		"completed": just_completed,
		"challenge": ch,
		"feedback": fb,
		"reward_xp": int(ch["reward_xp"]) if just_completed else 0,
		"reward_shards": int(ch["reward_shards"]) if just_completed else 0,
		"befriend_pet_id": str(ch["pet_id"]) if just_completed else "",
	}


# ==============================================================================
# Wild Capture Rules & Compendium for All 13 Companions
# ==============================================================================

static func get_capture_rule(comp_id: String) -> Dictionary:
	if CAPTURE_RULES.has(comp_id):
		return (CAPTURE_RULES[comp_id] as Dictionary).duplicate(true)
	return {}


static func list_all_companions_compendium(owned: Dictionary = {}, training: Dictionary = {}) -> Array:
	var gd := _get_game_data()
	var species_map: Dictionary = {}
	if gd != null and gd.get("companions") is Dictionary:
		species_map = gd.get("companions") as Dictionary

	var out: Array = []
	for cid in ALL_13_COMPANION_IDS:
		var rule: Dictionary = CAPTURE_RULES[cid] as Dictionary
		var sp: Dictionary = species_map.get(cid, {}) as Dictionary
		var rank := int(owned.get(cid, 0))
		var tr_rec: Variant = training.get(cid, {})
		var tr_quality := ""
		if tr_rec is Dictionary and tr_rec.get("summary") is Dictionary:
			tr_quality = str((tr_rec["summary"] as Dictionary).get("quality", ""))
		out.append({
			"id": cid,
			"name": str(sp.get("name", rule["name"])),
			"role": str(sp.get("role", "")),
			"accent": str(sp.get("accent", "#65cfe1")),
			"element": str(rule["element"]),
			"ability": str(sp.get("ability", rule["ability"])),
			"description": str(sp.get("description", "")),
			"owned": rank > 0,
			"rank": rank,
			"training_quality": tr_quality,
			"source_type": str(rule["source_type"]),
			"source_id": str(rule["source_id"]),
			"source_label": str(rule["source_label"]),
			"capture_hint": str(rule["capture_hint"]),
			"guaranteed": bool(rule["guaranteed"]),
		})
	return out


## Evaluate whether a companion can be captured/befriended in the given context and compute exact chance.
## Context keys (all optional depending on source_type):
##   - enemy_id: String, foe_hp_ratio: float (0..1), enemy_defeated: bool, break_shield_shattered: bool
##   - habitat_id: String, habitat_tier_cleared: int
##   - sanctuary_id: String, sanctuary_cleared: bool
##   - resonance_bonus: bool (adds +0.18 capture chance for wild battles)
static func can_capture_companion(comp_id: String, context: Dictionary = {}) -> Dictionary:
	var rule := get_capture_rule(comp_id)
	if rule.is_empty():
		return {"eligible": false, "guaranteed": false, "chance": 0.0, "reason": "未知伙伴图鉴编号。", "source_type": ""}

	var stype := str(rule["source_type"])
	var src_id := str(rule["source_id"])

	match stype:
		"starter":
			return {"eligible": true, "guaranteed": true, "chance": 1.0, "reason": "初始基座伙伴默认同行。", "source_type": stype}
		"battle_capture":
			var eid := str(context.get("enemy_id", ""))
			var defeated := bool(context.get("enemy_defeated", false))
			var hp_ratio := float(context.get("foe_hp_ratio", 1.0))
			if eid != src_id:
				return {"eligible": false, "guaranteed": false, "chance": 0.0, "reason": "需遭遇目标「%s」。" % str(rule["source_label"]), "source_type": stype}
			if defeated:
				return {"eligible": true, "guaranteed": true, "chance": 1.0, "reason": "击败异象后净化结伴！", "source_type": stype}
			if hp_ratio > 0.45:
				return {"eligible": false, "guaranteed": false, "chance": 0.0, "reason": "对手护势尚高（HP %.0f%%），请削弱至 45%% 以下再尝试收服。" % [hp_ratio * 100.0], "source_type": stype}
			var chance := float(rule["base_rate"]) + (0.45 - hp_ratio) * 0.65 + (0.18 if bool(context.get("resonance_bonus", false)) else 0.0)
			chance = clampf(chance, 0.25, 0.98)
			return {"eligible": true, "guaranteed": false, "chance": chance, "reason": "异象已虚弱，可投出星澜收服印（成功率 %.0f%%）。" % [chance * 100.0], "source_type": stype}
		"boss_capture":
			var eid := str(context.get("enemy_id", ""))
			var defeated := bool(context.get("enemy_defeated", false))
			var ok := (eid == src_id) and defeated
			return {
				"eligible": ok,
				"guaranteed": ok,
				"chance": 1.0 if ok else 0.0,
				"reason": "首领已净化，伙伴必定结伴！" if ok else "需击败首领「%s」后方可结伴。" % str(rule["source_label"]),
				"source_type": stype,
			}
		"habitat_befriend":
			var hid := normalize_habitat_id(str(context.get("habitat_id", "")))
			var cleared_tier := int(context.get("habitat_tier_cleared", 0))
			var ok := (hid == src_id) and cleared_tier >= 1
			return {
				"eligible": ok,
				"guaranteed": ok,
				"chance": 1.0 if ok else 0.0,
				"reason": "栖地合练默契达成，伙伴愿意同行！" if ok else "需在「%s」完成至少 1 阶栖地合练。" % str(rule["source_label"]),
				"source_type": stype,
			}
		"sanctuary_clear":
			var sid := str(context.get("sanctuary_id", ""))
			var cleared := bool(context.get("sanctuary_cleared", false))
			var ok := (sid == src_id) and cleared
			return {
				"eligible": ok,
				"guaranteed": ok,
				"chance": 1.0 if ok else 0.0,
				"reason": "秘境试炼通关，专属守护灵加入队伍！" if ok else "需通关秘境「%s」方可结伴。" % str(rule["source_label"]),
				"source_type": stype,
			}
		_:
			return {"eligible": false, "guaranteed": false, "chance": 0.0, "reason": "未知收服类型。", "source_type": stype}


static func attempt_wild_capture(comp_id: String, context: Dictionary, roll: float = -1.0) -> Dictionary:
	var eval := can_capture_companion(comp_id, context)
	if not bool(eval["eligible"]):
		return {"captured": false, "comp_id": comp_id, "chance": 0.0, "feedback": str(eval["reason"])}
	var chance := float(eval["chance"])
	var r := clampf(roll, 0.0, 1.0) if roll >= 0.0 else randf()
	var captured := bool(eval["guaranteed"]) or (r <= chance)
	var rule := get_capture_rule(comp_id)
	var pname := str(rule.get("name", comp_id))
	return {
		"captured": captured,
		"comp_id": comp_id,
		"pet_name": pname,
		"chance": chance,
		"roll": r,
		"feedback": "收服成功！「%s」已加入晴岚伙伴名册！" % pname if captured else "「%s」挣脱了星澜印，继续削弱护势或触发知识共鸣后再试！" % pname,
	}


# ==============================================================================
# 6-Pet Roster / Party Formation Validator (aligned with docs/basemap/17-出战编队.md)
# ==============================================================================

static func reset_party_auto(owned: Dictionary, active_companion: String = "foundation") -> Array[String]:
	var candidates: Array[String] = []
	for cid in ALL_13_COMPANION_IDS:
		if int(owned.get(cid, 0)) > 0:
			candidates.append(cid)
	candidates.sort_custom(func(a: String, b: String) -> bool:
		var a_act := 1 if a == active_companion else 0
		var b_act := 1 if b == active_companion else 0
		if a_act != b_act:
			return a_act > b_act
		var ra := int(owned.get(a, 0))
		var rb := int(owned.get(b, 0))
		if ra != rb:
			return ra > rb
		return ALL_13_COMPANION_IDS.find(a) < ALL_13_COMPANION_IDS.find(b)
	)
	var party: Array[String] = []
	for cid in candidates:
		if party.size() >= PARTY_MAX_SIZE:
			break
		party.append(cid)
	return party


static func validate_party_formation(
	order: Array,
	owned: Dictionary,
	active_companion: String = "foundation",
	auto_fill: bool = true
) -> Dictionary:
	var party: Array[String] = []
	var removed: Array = []
	var auto_filled: Array[String] = []
	var warnings: Array[String] = []

	for item in order:
		var cid := str(item)
		if not CAPTURE_RULES.has(cid):
			removed.append({"id": cid, "reason": "unknown_species"})
			continue
		if int(owned.get(cid, 0)) <= 0:
			removed.append({"id": cid, "reason": "not_owned"})
			continue
		if party.has(cid):
			removed.append({"id": cid, "reason": "duplicate"})
			continue
		if party.size() >= PARTY_MAX_SIZE:
			removed.append({"id": cid, "reason": "over_capacity"})
			continue
		party.append(cid)

	if auto_fill and party.size() < PARTY_MAX_SIZE:
		var auto_list := reset_party_auto(owned, active_companion)
		for cid in auto_list:
			if party.size() >= PARTY_MAX_SIZE:
				break
			if not party.has(cid):
				party.append(cid)
				auto_filled.append(cid)

	var elem_cov: Dictionary = {"wind": 0, "tide": 0, "rock": 0}
	var abil_cov: Dictionary = {"assist": 0, "guard": 0, "flight": 0}
	for cid in party:
		var rule: Dictionary = CAPTURE_RULES[cid] as Dictionary
		var ek := str(rule["element"])
		var ab := str(rule["ability"])
		elem_cov[ek] = int(elem_cov.get(ek, 0)) + 1
		abil_cov[ab] = int(abil_cov.get(ab, 0)) + 1

	if party.is_empty():
		warnings.append("编队为空，至少需要 1 只已结伴伙伴。")
	if int(elem_cov["wind"]) == 0 or int(elem_cov["tide"]) == 0 or int(elem_cov["rock"]) == 0:
		warnings.append("三系属性（风/潮/岩）尚未齐备，遇到受克对手时建议搭配补齐。")

	return {
		"valid": (not party.is_empty()) and removed.is_empty() and party.size() <= PARTY_MAX_SIZE,
		"party": party,
		"lead": party[0] if not party.is_empty() else "",
		"size": party.size(),
		"max_size": PARTY_MAX_SIZE,
		"removed": removed,
		"auto_filled": auto_filled,
		"element_coverage": elem_cov,
		"ability_coverage": abil_cov,
		"warnings": warnings,
	}


## Tap-to-reorder 6-pet battle party per docs/basemap/17-出战编队.md:
## If target_comp_id is already in party, swap positions; otherwise replace slot_idx!
static func swap_party_slot(
	order: Array,
	slot_idx: int,
	target_comp_id: String,
	owned: Dictionary,
	active_companion: String = "foundation"
) -> Array[String]:
	var validated := validate_party_formation(order, owned, active_companion, true)
	var party: Array[String] = (validated["party"] as Array).duplicate()
	if int(owned.get(target_comp_id, 0)) <= 0 or not CAPTURE_RULES.has(target_comp_id):
		return party
	if party.is_empty():
		return [target_comp_id]
	var clamped_slot := clampi(slot_idx, 0, mini(PARTY_MAX_SIZE - 1, party.size()))
	var existing_idx := party.find(target_comp_id)
	if existing_idx >= 0:
		if clamped_slot < party.size() and existing_idx != clamped_slot:
			var tmp := party[clamped_slot]
			party[clamped_slot] = party[existing_idx]
			party[existing_idx] = tmp
		return party
	if clamped_slot < party.size():
		party[clamped_slot] = target_comp_id
	elif party.size() < PARTY_MAX_SIZE:
		party.append(target_comp_id)
	return party


# ==============================================================================
# Phase 5B Wild Habitat Discovery, Visit, Bond & Capture Progression Bridge
# ==============================================================================

const DISCOVERY_REWARD_XP: int = 30
const DISCOVERY_REWARD_SHARDS: int = 15
const DISCOVERY_BOND_GAIN: int = 10
const VISIT_BOND_GAIN_BY_TIER: Array[int] = [30, 35, 45]


static func _get_world_state() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree and (loop as SceneTree).root != null:
		return (loop as SceneTree).root.get_node_or_null("WorldState")
	return null


static func get_discovery_reward(habitat_id: String) -> Dictionary:
	var norm := normalize_habitat_id(habitat_id)
	if norm == "":
		return {"ok": false, "habitat_id": "", "reward_xp": 0, "reward_shards": 0, "bond_gain": 0}
	var def: Dictionary = HABITAT_DEFS[norm] as Dictionary
	return {
		"ok": true,
		"habitat_id": norm,
		"habitat_name": str(def["name"]),
		"pet_id": str(def["pet_id"]),
		"pet_name": str(def["pet_name"]),
		"reward_xp": DISCOVERY_REWARD_XP,
		"reward_shards": DISCOVERY_REWARD_SHARDS,
		"bond_gain": DISCOVERY_BOND_GAIN,
	}


static func record_habitat_discovery(habitat_id: String, world_state: Node = null) -> Dictionary:
	var norm := normalize_habitat_id(habitat_id)
	if norm == "":
		return {"ok": false, "is_new": false, "habitat_id": ""}
	var ws := world_state if world_state != null else _get_world_state()
	if ws != null and ws.has_method("record_habitat_discovered"):
		return ws.call("record_habitat_discovered", norm) as Dictionary
	return get_discovery_reward(norm)


## Commit a completed habitat challenge (visit + bond + companion befriending/capture) into WorldState.
static func complete_habitat_challenge(challenge: Dictionary, world_state: Node = null) -> Dictionary:
	var norm := normalize_habitat_id(str(challenge.get("habitat_id", "")))
	if norm == "" or not bool(challenge.get("completed", false)):
		return {
			"ok": false,
			"habitat_id": norm,
			"captured": false,
			"feedback": "栖地合练尚未完成，完成后方可记录默契与结伴。",
		}
	var tier := clampi(int(challenge.get("tier", 1)), 1, 3)
	var pet_id := str(challenge.get("pet_id", (HABITAT_DEFS[norm] as Dictionary)["pet_id"]))
	var cap_res := attempt_wild_capture(pet_id, {"habitat_id": norm, "habitat_tier_cleared": tier}, 0.0)
	var bond_gain := VISIT_BOND_GAIN_BY_TIER[tier - 1]
	var reward_xp := int(challenge.get("reward_xp", TIER_REWARD_XP))
	var reward_shards := int(challenge.get("reward_shards", TIER_REWARD_SHARDS[tier - 1]))

	var ws := world_state if world_state != null else _get_world_state()
	var visit_summary: Dictionary = {}
	if ws != null and ws.has_method("record_habitat_visit"):
		visit_summary = ws.call("record_habitat_visit", norm, tier, reward_xp, reward_shards, pet_id, bond_gain) as Dictionary

	return {
		"ok": true,
		"habitat_id": norm,
		"tier": tier,
		"pet_id": pet_id,
		"captured": bool(cap_res.get("captured", false)),
		"captured_new": bool(visit_summary.get("captured_new", false)),
		"rank_upgraded": bool(visit_summary.get("rank_upgraded", false)),
		"companion_rank": int(visit_summary.get("companion_rank", 1)),
		"bond": int(visit_summary.get("bond", bond_gain)),
		"reward_xp": reward_xp,
		"reward_shards": reward_shards,
		"visit_summary": visit_summary,
		"feedback": str(cap_res.get("feedback", "栖地结伴成功！")),
	}


static func get_habitat_progress(
	habitat_id: String,
	discovered: Dictionary = {},
	visits: Dictionary = {},
	bond: Dictionary = {},
	owned: Dictionary = {}
) -> Dictionary:
	var norm := normalize_habitat_id(habitat_id)
	if norm == "":
		return {}
	var def: Dictionary = HABITAT_DEFS[norm] as Dictionary
	var pet_id := str(def["pet_id"])
	var is_disc := bool(discovered.get(norm, false))
	var highest_tier := clampi(int(visits.get(norm, 0)), 0, 3)
	var cur_bond := clampi(int(bond.get(norm, 0)), 0, 100)
	var pet_owned := int(owned.get(pet_id, 0)) > 0
	var badge := "未探索"
	if highest_tier >= 3 or cur_bond >= 100:
		badge = "羁绊圆满"
	elif pet_owned or highest_tier >= 1:
		badge = "结伴达成"
	elif is_disc:
		badge = "已发现"
	return {
		"habitat_id": norm,
		"name": str(def["name"]),
		"sector_id": str(def["sector_id"]),
		"pet_id": pet_id,
		"pet_name": str(def["pet_name"]),
		"ability": str(def["ability"]),
		"discovered": is_disc,
		"highest_tier": highest_tier,
		"next_tier": clampi(highest_tier + 1, 1, 3),
		"bond": cur_bond,
		"pet_owned": pet_owned,
		"status_badge": badge,
	}
