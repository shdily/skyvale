class_name PetCaptureSystem
extends RefCounted
## 青岚式捕捉系统（纯逻辑叶子模块）。
##
## 设计要点：
## - 不 preload / load 任何其他脚本；只按需读取 res://data/pet_dex.json（数据，非脚本）。
## - 随机源可注入：throw_ball() 接受 RandomNumberGenerator，测试可用固定 seed；
##   未注入时才退化为本地随机（不使用全局 randf()）。
## - 本模块只产出「建议数据」，绝不直接改写 WorldState。
##
## 捕获率要素（capture_chance）：
##   rarity_base * hp_factor * level_factor
##     + status_bonus + ball_bonus + resonance_bonus
##     + knowledge_bonus + attempt_bonus
##   最终 clamp 到 [0.02, 0.98]——永不保证成功，也不完全不可能。

# ============================================================================
# 1. 捕能球道具表（至少 4 档）
# ============================================================================

const CAPTURE_BALLS: Dictionary = {
	"capture_net": {
		"name": "基础捕能网",
		"desc": "灵织基础捕能网，轻便易得，适合对付已被大幅削弱的野生灵。",
		"multiplier": 1.0,
		"rare_bonus": 0.0,
		"max_per_battle": 5,
	},
	"refined_net": {
		"name": "精炼捕能网",
		"desc": "以凝晶重编的捕能网，对异象护势的束缚更稳定。",
		"multiplier": 1.5,
		"rare_bonus": 0.02,
		"max_per_battle": 4,
	},
	"astral_ball": {
		"name": "星辉捕能球",
		"desc": "在星落之下锻成的捕能球，封存一枚星光，对稀有之灵尤为有效。",
		"multiplier": 2.0,
		"rare_bonus": 0.06,
		"max_per_battle": 3,
	},
	"resonance_ball": {
		"name": "共鸣捕能球",
		"desc": "与训练知识共鸣的捕能球。对「已削弱 + 已异常」的目标会触发额外共鸣加成。",
		"multiplier": 3.0,
		"rare_bonus": 0.10,
		"max_per_battle": 2,
	},
}

## 异常状态加成：仅麻痹 / 睡眠 / 冰冻加权；灼烧 / 中毒不加（0.0）。
const STATUS_BONUS: Dictionary = {
	"paralysis": 0.15,
	"sleep": 0.20,
	"freeze": 0.20,
}

# ============================================================================
# 2. 公式常量
# ============================================================================

## 稀有度 → 基础捕获难度。starter 为初始伙伴（理论满值，实际不入战斗捕获池）。
const RARITY_BASE_CHANCE: Dictionary = {
	"starter": 1.0,
	"common": 0.55,
	"uncommon": 0.45,
	"rare": 0.35,
	"epic": 0.25,
	"legendary": 0.18,
}
const DEFAULT_RARITY: String = "common"

const REF_LEVEL: int = 5                ## 等级压制基准：超过该等级开始压制
const LEVEL_SUPPRESSION_PER: float = 0.03
const MIN_LEVEL_FACTOR: float = 0.40

const HP_WEIGHT: float = 0.7            ## hp_factor = 1 - 0.7 * (cur/max)

const BALL_BONUS_PER_MULT: float = 0.15 ## 每超出 1.0 倍率的加成
const RESONANCE_SPECIAL_BONUS: float = 0.10
const RESONANCE_WEAKEN_HP: float = 0.5  ## 「已削弱」判定：HP 比例 <= 50%

## 知识亲密度（本项目特色）：图鉴遭遇记录 + 栖息地知识 → 捕获率提升。
const KNOWLEDGE_PER_ENCOUNTER: float = 0.02
const KNOWLEDGE_ENCOUNTER_CAP: float = 0.12
const KNOWLEDGE_HABITAT_BONUS: float = 0.08

## 连续失败补偿（防挫败）
const ATTEMPT_COMP_PER_FAIL: float = 0.03
const ATTEMPT_COMP_CAP: float = 0.15
const ATTEMPT_RARE_MULT: float = 1.5    ## 稀有及以上物种补偿倍率

const MIN_CHANCE: float = 0.02
const MAX_CHANCE: float = 0.98
const MAX_RANK: int = 3

# ============================================================================
# 3. 图鉴元数据（pet_dex.json，懒加载；缺文件时全部走默认值）
# ============================================================================

static var _dex_catalog: Dictionary = {}
static var _dex_catalog_loaded: bool = false


static func _load_dex_catalog() -> Dictionary:
	if _dex_catalog_loaded:
		return _dex_catalog
	_dex_catalog_loaded = true
	var path: String = "res://data/pet_dex.json"
	if not FileAccess.file_exists(path):
		return _dex_catalog
	var f: FileAccess = FileAccess.open(path, FileAccess.READ)
	if f == null:
		return _dex_catalog
	var text: String = f.get_as_text()
	f.close()
	var parsed: Variant = JSON.parse_string(text)
	if parsed is Dictionary:
		var sp: Variant = (parsed as Dictionary).get("species")
		if sp is Dictionary:
			_dex_catalog = sp as Dictionary
	return _dex_catalog


## 单个物种的图鉴元数据（dex_no / category / habitat / rarity）。
static func species_meta(species_id: String) -> Dictionary:
	var cat: Dictionary = _load_dex_catalog()
	if cat.has(species_id):
		return (cat[species_id] as Dictionary).duplicate()
	return {}


## 物种稀有度；未知物种回退 common。
static func species_rarity(species_id: String) -> String:
	var meta: Dictionary = species_meta(species_id)
	var r: String = str(meta.get("rarity", DEFAULT_RARITY))
	if RARITY_BASE_CHANCE.has(r):
		return r
	return DEFAULT_RARITY


## 捕能球信息；未知球返回空字典。
static func ball_info(ball_id: String) -> Dictionary:
	if CAPTURE_BALLS.has(ball_id):
		return (CAPTURE_BALLS[ball_id] as Dictionary).duplicate()
	return {}


## 全部合法捕能球 id（按倍率升序）。
static func ball_ids() -> Array[String]:
	var out: Array[String] = []
	for key: Variant in CAPTURE_BALLS.keys():
		out.append(str(key))
	return out

# ============================================================================
# 4. 连续失败补偿
# ============================================================================

## 同一物种连续失败 attempts 次后的捕获率补偿（加法项）。
## 每次失败 +3%，封顶 +15%；稀有及以上物种补偿 x1.5。
static func adjust_for_attempts(species_id: String, attempts: int) -> float:
	if attempts <= 0:
		return 0.0
	var comp: float = float(attempts) * ATTEMPT_COMP_PER_FAIL
	var rarity: String = species_rarity(species_id)
	if rarity == "rare" or rarity == "epic" or rarity == "legendary":
		comp *= ATTEMPT_RARE_MULT
	return minf(ATTEMPT_COMP_CAP, comp)

# ============================================================================
# 5. 捕获率公式
# ============================================================================

## 计算对 target_state 投掷 ball_id 的捕获率。
##
## target_state（Dictionary）：
##   species_id : String   物种 id（决定稀有度基础率）
##   current_hp : float    当前 HP
##   max_hp     : float    HP 上限
##   level      : int      目标等级
##   status     : String   异常状态（paralysis/sleep/freeze 加权；burn/poison 不加）
##   name       : String   可选，显示名（用于失败文案）
##
## context（Dictionary，全部可选）：
##   encounters    : int   图鉴中对该物种的遭遇次数（知识亲密度）
##   habitat_known : bool  是否已掌握其栖息地知识（知识亲密度）
##   attempts      : int   对该物种的连续失败次数（防挫败补偿）
##   balls_used    : Dictionary  本场各球已用次数（引用传入，会被累加）
static func capture_chance(target_state: Dictionary, ball_id: String, context: Dictionary = {}) -> float:
	var species_id: String = str(target_state.get("species_id", ""))
	var rarity: String = species_rarity(species_id)
	var base: float = float(RARITY_BASE_CHANCE.get(rarity, RARITY_BASE_CHANCE[DEFAULT_RARITY]))

	# HP 比例：越残血越好抓
	var max_hp: float = maxf(1.0, float(target_state.get("max_hp", 1.0)))
	var cur_hp: float = clampf(float(target_state.get("current_hp", max_hp)), 0.0, max_hp)
	var hp_ratio: float = cur_hp / max_hp
	var hp_factor: float = 1.0 - HP_WEIGHT * hp_ratio

	# 等级压制：等级越高越难抓
	var level: int = maxi(1, int(target_state.get("level", REF_LEVEL)))
	var level_factor: float = clampf(
		1.0 - LEVEL_SUPPRESSION_PER * float(level - REF_LEVEL),
		MIN_LEVEL_FACTOR, 1.0)

	# 异常状态加成（灼烧/中毒不在表内 → 0）
	var status: String = str(target_state.get("status", ""))
	var status_bonus: float = float(STATUS_BONUS.get(status, 0.0))

	# 球倍率 + 稀有度惩罚（rare_bonus 对稀有目标的额外加成）
	var ball: Dictionary = ball_info(ball_id)
	var ball_bonus: float = (float(ball.get("multiplier", 1.0)) - 1.0) * BALL_BONUS_PER_MULT \
		+ float(ball.get("rare_bonus", 0.0))

	# 共鸣捕能球特色：对「已削弱 + 已异常」目标额外加成
	var resonance_bonus: float = 0.0
	if ball_id == "resonance_ball" and status_bonus > 0.0 and hp_ratio <= RESONANCE_WEAKEN_HP:
		resonance_bonus = RESONANCE_SPECIAL_BONUS

	# 知识亲密度：多次遭遇 + 栖息地知识
	var encounters: int = maxi(0, int(context.get("encounters", 0)))
	var knowledge_bonus: float = minf(KNOWLEDGE_ENCOUNTER_CAP, float(encounters) * KNOWLEDGE_PER_ENCOUNTER)
	if bool(context.get("habitat_known", false)):
		knowledge_bonus += KNOWLEDGE_HABITAT_BONUS

	# 连续失败补偿
	var attempts: int = maxi(0, int(context.get("attempts", 0)))
	var attempt_bonus: float = adjust_for_attempts(species_id, attempts)

	var chance: float = base * hp_factor * level_factor \
		+ status_bonus + ball_bonus + resonance_bonus \
		+ knowledge_bonus + attempt_bonus
	return clampf(chance, MIN_CHANCE, MAX_CHANCE)

# ============================================================================
# 6. 单次投掷结算
# ============================================================================

## 失败摇晃次数：Skyvale经典手感——0=立即逃脱, 1~2=失败, 3=成功。
static func _failure_shakes(chance: float) -> int:
	if chance < 0.18:
		return 0
	if chance < 0.40:
		return 1
	return 2


static func _throw_reason(success: bool, shakes: int, ball_name: String, target_name: String) -> String:
	if success:
		return "捕捉成功！%s 被收服进了%s。" % [target_name, ball_name]
	match shakes:
		0:
			return "「%s」瞬间挣脱了%s！" % [target_name, ball_name]
		1:
			return "%s晃了晃，「%s」还是挣扎了出来……" % [ball_name, target_name]
		_:
			return "就差一点！「%s」在最后一刻共鸣崩解，逃脱了！" % target_name


## 单次投掷结算。
## 返回 {success: bool, shakes: int, chance: float, reason: String, remaining_balls: int}
## rng 必须可注入（测试用固定 seed）；为 null 时退化为本地随机（非全局 randf）。
static func throw_ball(
	target_state: Dictionary,
	ball_id: String,
	context: Dictionary = {},
	rng: RandomNumberGenerator = null
) -> Dictionary:
	var ball: Dictionary = ball_info(ball_id)
	if ball.is_empty():
		return {
			"success": false, "shakes": 0, "chance": 0.0,
			"reason": "未知的捕能球：%s" % ball_id,
			"remaining_balls": 0,
		}

	# 每场限额
	var max_per_battle: int = maxi(1, int(ball.get("max_per_battle", 1)))
	var used: int = 0
	var used_dict: Variant = context.get("balls_used", null)
	var tracked: bool = used_dict is Dictionary
	if tracked:
		used = int((used_dict as Dictionary).get(ball_id, 0))
	var remaining: int = max_per_battle - used
	if remaining <= 0:
		return {
			"success": false, "shakes": 0, "chance": 0.0,
			"reason": "「%s」本场携带数量已用尽。" % str(ball.get("name", ball_id)),
			"remaining_balls": 0,
		}
	if tracked:
		(used_dict as Dictionary)[ball_id] = used + 1
		remaining -= 1

	var chance: float = capture_chance(target_state, ball_id, context)
	var r: float = rng.randf() if rng != null else _local_random()
	var success: bool = r <= chance
	var shakes: int = 3 if success else _failure_shakes(chance)
	var ball_name: String = str(ball.get("name", ball_id))
	var target_name: String = str(target_state.get("name", ""))
	if target_name == "":
		target_name = str(target_state.get("species_id", "野生灵"))

	return {
		"success": success,
		"shakes": shakes,
		"chance": chance,
		"reason": _throw_reason(success, shakes, ball_name, target_name),
		"remaining_balls": maxi(0, remaining),
	}


static func _local_random() -> float:
	var local_rng := RandomNumberGenerator.new()
	local_rng.randomize()
	return local_rng.randf()

# ============================================================================
# 7. 捕获后的归属（只返回建议，不写 WorldState）
# ============================================================================

## 捕获成功后应写入 WorldState 的数据建议。
## context 可携带：
##   owned : Dictionary —— 当前名册 species_id -> rank（WorldState.companions_owned）
## 返回 {comp_id, rank, is_new_species, rank_upgraded, record_capture, suggest_signals}
static func on_capture_success(species_id: String, context: Dictionary = {}) -> Dictionary:
	var owned_val: Variant = context.get("owned", null)
	var owned: Dictionary = owned_val if owned_val is Dictionary else {}
	var is_new: bool = not owned.has(species_id)
	var rank: int = 1
	var rank_upgraded: bool = false
	if not is_new:
		var prev: int = int(owned[species_id])
		rank = clampi(prev + 1, 1, MAX_RANK)
		rank_upgraded = rank > prev
	return {
		"comp_id": species_id,
		"rank": rank,
		"is_new_species": is_new,
		"rank_upgraded": rank_upgraded,
		"record_capture": true,
		"suggest_signals": ["companion_captured", "wild_capture_succeeded"],
	}

# ============================================================================
# 8. 自校验
# ============================================================================

static func self_check() -> Dictionary:
	var checks: Array = []

	# --- 道具表完整性 ---
	checks.append({"label": "捕能球至少 4 档", "ok": CAPTURE_BALLS.size() >= 4})
	for key: Variant in CAPTURE_BALLS.keys():
		var b: Dictionary = CAPTURE_BALLS[key] as Dictionary
		var has_fields: bool = b.has("name") and b.has("desc") \
			and b.has("multiplier") and b.has("rare_bonus") and b.has("max_per_battle")
		checks.append({"label": "球 %s 字段齐全" % str(key), "ok": has_fields})
	checks.append({"label": "倍率递增 1.0/1.5/2.0/3.0", "ok":
		float((CAPTURE_BALLS["capture_net"] as Dictionary)["multiplier"]) == 1.0
		and float((CAPTURE_BALLS["refined_net"] as Dictionary)["multiplier"]) == 1.5
		and float((CAPTURE_BALLS["astral_ball"] as Dictionary)["multiplier"]) == 2.0
		and float((CAPTURE_BALLS["resonance_ball"] as Dictionary)["multiplier"]) == 3.0})

	# --- 捕获率边界 ---
	var worst: Dictionary = {
		"species_id": "tide", "current_hp": 100.0, "max_hp": 100.0, "level": 60, "status": "",
	}
	var best: Dictionary = {
		"species_id": "echo", "current_hp": 1.0, "max_hp": 100.0, "level": 1, "status": "freeze",
	}
	var w_chance: float = capture_chance(worst, "capture_net", {"attempts": 0})
	var b_chance: float = capture_chance(best, "resonance_ball", {
		"encounters": 10, "habitat_known": true, "attempts": 10,
	})
	checks.append({"label": "最难目标 chance >= 0.02", "ok": w_chance >= MIN_CHANCE})
	checks.append({"label": "最易目标 chance <= 0.98", "ok": b_chance <= MAX_CHANCE})

	# --- 单调性：残血更好抓 ---
	var full_hp: Dictionary = {"species_id": "echo", "current_hp": 100.0, "max_hp": 100.0, "level": 5}
	var low_hp: Dictionary = {"species_id": "echo", "current_hp": 10.0, "max_hp": 100.0, "level": 5}
	checks.append({"label": "残血捕获率 > 满血", "ok":
		capture_chance(low_hp, "capture_net") > capture_chance(full_hp, "capture_net")})

	# --- 单调性：高等级更难抓 ---
	var lv5: Dictionary = {"species_id": "echo", "current_hp": 50.0, "max_hp": 100.0, "level": 5}
	var lv30: Dictionary = {"species_id": "echo", "current_hp": 50.0, "max_hp": 100.0, "level": 30}
	checks.append({"label": "低级捕获率 > 高级", "ok":
		capture_chance(lv5, "capture_net") > capture_chance(lv30, "capture_net")})

	# --- 异常状态：麻痹/睡眠/冰冻加权，灼烧/中毒不加 ---
	var no_status: Dictionary = {"species_id": "echo", "current_hp": 50.0, "max_hp": 100.0, "level": 5, "status": ""}
	var frozen: Dictionary = no_status.duplicate()
	frozen["status"] = "freeze"
	var burned: Dictionary = no_status.duplicate()
	burned["status"] = "burn"
	var poisoned: Dictionary = no_status.duplicate()
	poisoned["status"] = "poison"
	checks.append({"label": "冰冻 > 无状态", "ok":
		capture_chance(frozen, "capture_net") > capture_chance(no_status, "capture_net")})
	checks.append({"label": "灼烧不加捕获率", "ok":
		capture_chance(burned, "capture_net") == capture_chance(no_status, "capture_net")})
	checks.append({"label": "中毒不加捕获率", "ok":
		capture_chance(poisoned, "capture_net") == capture_chance(no_status, "capture_net")})

	# --- 球倍率：共鸣球 > 基础网（同目标） ---
	checks.append({"label": "共鸣球捕获率 > 基础网", "ok":
		capture_chance(no_status, "resonance_ball") > capture_chance(no_status, "capture_net")})

	# --- 共鸣球特色：已削弱+已异常 额外加成 ---
	var weak_frozen: Dictionary = {"species_id": "echo", "current_hp": 40.0, "max_hp": 100.0, "level": 5, "status": "freeze"}
	var weak_plain: Dictionary = {"species_id": "echo", "current_hp": 40.0, "max_hp": 100.0, "level": 5, "status": ""}
	checks.append({"label": "共鸣球对削弱+异常有额外加成", "ok":
		capture_chance(weak_frozen, "resonance_ball") - capture_chance(weak_plain, "resonance_ball")
		> RESONANCE_SPECIAL_BONUS + 1e-6})

	# --- 知识亲密度 ---
	var base_k: float = capture_chance(no_status, "capture_net", {})
	var known_k: float = capture_chance(no_status, "capture_net", {
		"encounters": 5, "habitat_known": true,
	})
	checks.append({"label": "知识亲密度提升捕获率", "ok": known_k > base_k})

	# --- 连续失败补偿 ---
	checks.append({"label": "attempts=0 无补偿", "ok": adjust_for_attempts("echo", 0) == 0.0})
	checks.append({"label": "common 1 次失败 +0.03", "ok":
		absf(adjust_for_attempts("echo", 1) - 0.03) < 1e-9})
	checks.append({"label": "common 10 次封顶 0.15", "ok":
		absf(adjust_for_attempts("echo", 10) - ATTEMPT_COMP_CAP) < 1e-9})
	checks.append({"label": "epic 补偿 x1.5", "ok":
		absf(adjust_for_attempts("tide", 2) - 0.09) < 1e-9})
	checks.append({"label": "失败补偿进入捕获率", "ok":
		capture_chance(no_status, "capture_net", {"attempts": 3})
		> capture_chance(no_status, "capture_net", {"attempts": 0})})

	# --- throw_ball：固定 seed 确定性 ---
	var rng := RandomNumberGenerator.new()
	rng.seed = 20261223
	var t: Dictionary = {"species_id": "echo", "current_hp": 30.0, "max_hp": 100.0, "level": 5, "name": "循声团"}
	var saw_success: bool = false
	var saw_fail: bool = false
	var shakes_valid: bool = true
	for i: int in range(60):
		var res: Dictionary = throw_ball(t, "capture_net", {}, rng)
		var sh: int = int(res["shakes"])
		var ok_s: bool = bool(res["success"])
		if ok_s != (sh == 3):
			shakes_valid = false
		if sh < 0 or sh > 3:
			shakes_valid = false
		if ok_s:
			saw_success = true
		else:
			saw_fail = true
	checks.append({"label": "throw_ball 摇晃次数 0..3 且与 success 一致", "ok": shakes_valid})
	checks.append({"label": "固定 seed 下既有成功也有失败", "ok": saw_success and saw_fail})

	# --- throw_ball：限额与用尽 ---
	var used_ctx: Dictionary = {"balls_used": {"capture_net": 4}}
	var r1: Dictionary = throw_ball(t, "capture_net", used_ctx, rng)
	checks.append({"label": "剩余次数递减", "ok": int(r1["remaining_balls"]) == 0
		and int((used_ctx["balls_used"] as Dictionary)["capture_net"]) == 5})
	var used_full: Dictionary = {"balls_used": {"capture_net": 5}}
	var r2: Dictionary = throw_ball(t, "capture_net", used_full, rng)
	checks.append({"label": "用尽后投掷失败且有文案", "ok":
		not bool(r2["success"]) and str(r2["reason"]) != ""})

	# --- throw_ball：未知球 ---
	var r3: Dictionary = throw_ball(t, "no_such_ball", {}, rng)
	checks.append({"label": "未知球返回失败", "ok": not bool(r3["success"]) and int(r3["shakes"]) == 0})

	# --- on_capture_success ---
	var new_sugg: Dictionary = on_capture_success("echo", {})
	checks.append({"label": "新物种 rank=1 且标记 is_new_species", "ok":
		int(new_sugg["rank"]) == 1 and bool(new_sugg["is_new_species"])})
	var dup_sugg: Dictionary = on_capture_success("echo", {"owned": {"echo": 2}})
	checks.append({"label": "重复捕获 rank+1 且非新物种", "ok":
		int(dup_sugg["rank"]) == 3 and not bool(dup_sugg["is_new_species"]) and bool(dup_sugg["rank_upgraded"])})
	var maxed: Dictionary = on_capture_success("echo", {"owned": {"echo": 3}})
	checks.append({"label": "满rank 不再升级", "ok": int(maxed["rank"]) == 3 and not bool(maxed["rank_upgraded"])})
	checks.append({"label": "建议信号包含 companion_captured", "ok":
		(new_sugg["suggest_signals"] as Array).has("companion_captured")})

	# --- 稀有度表 ---
	checks.append({"label": "species_rarity 未知物种回退 common", "ok": species_rarity("no_such") == "common"})
	checks.append({"label": "species_meta 未知物种返回空", "ok": species_meta("no_such").is_empty()})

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