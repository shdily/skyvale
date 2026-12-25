class_name PetParkSystem
extends RefCounted
## 晴岚物语 · 宠物公园/牧场逻辑层（纯函数 + 不可变状态）。
##
## 移植自 Three.js 版 petPark.ts / bondSystem.ts，适配本项目的确定性数值体系：
## · 互动：喂食（恢复体力/心情、加亲密）、玩耍（耗体力换心情/亲密）、清洁（恢复清洁度）。
## · 亲密度 bond 0..100：离线缓慢衰减（宽限 2 天，之后每天 -2，下限 10），
##   亲密度驱动战斗加成 combat_bonus（暴击/伤害/速度），供 PetBattleEngine 消费。
## · 接球小游戏：确定性 LCG 题目（种子 = FNV(pet_id|day|局数)，禁止 randf），
##   全对额外奖励；每日局数上限防刷。
## · 防刷：每日全局上限（喂 5 / 玩 3 / 清洁 3 / 接球 2）+ 每宠每日每类一次冷却
##   （last_*_day 日期串比较，确定性），超过上限不再加亲密度。
##
## 设计原则（与 GymSystem 一致）：
## · 纯函数：不读写存档、不 import 场景节点；落盘由调用方（WorldState）完成。
## · 所有函数接收 state 字典、返回结果字典（含更新后的 "state"），不原地修改入参。
## · 日期一律用 "YYYY-MM-DD" 字符串显式传入（缺省取系统日期），保证测试可复现。
## · 伙伴归属校验（companions_owned）由调用方 WorldState 负责，本模块只认 state。


# ============================================================================
# 常量
# ============================================================================

const BOND_MAX: int = 100
## 亲密度离线衰减：宽限天数 / 每天衰减 / 衰减下限（参照 bondSystem.ts）。
const BOND_DECAY_GRACE_DAYS: int = 2
const BOND_DECAY_PER_DAY: int = 2
const BOND_DECAY_FLOOR: int = 10
## 清洁度每天自然衰减量（确定性，按距上次清洁的天数结算）。
const HYGIENE_DECAY_PER_DAY: int = 15
## 每日互动上限（防刷）。
const FEED_DAILY_LIMIT: int = 5
const PLAY_DAILY_LIMIT: int = 3
const CLEAN_DAILY_LIMIT: int = 3
const CATCH_DAILY_LIMIT: int = 2
## 玩耍消耗的体力。
const PLAY_STAMINA_COST: int = 10
## 食物背包单格上限。
const FOOD_INV_CAP: int = 9
## 接球小游戏：投掷数 / 赛道数。
const CATCH_THROWS: int = 6
const CATCH_LANES: int = 3

## 公园食物目录（参照 petPark.ts FOODS；cost 为回响碎片售价）。
const FOODS: Dictionary = {
	"sweet-berry": {"name": "甜浆果", "cost": 6, "bond": 4, "stamina": 16, "mood": 2},
	"honey-cake": {"name": "蜂蜜蛋糕", "cost": 14, "bond": 8, "stamina": 10, "mood": 8},
	"star-jelly": {"name": "星屿果冻", "cost": 26, "bond": 14, "stamina": 26, "mood": 12},
}

## 四级亲密等级（与 bondSystem.ts BOND_TIERS 刻度一致：20/50/80）。
const BOND_TIERS: Array = [
	{"id": "stranger", "label": "陌生", "min": 0, "desc": "刚刚认识的伙伴，还在小心观察你"},
	{"id": "familiar", "label": "熟悉", "min": 20, "desc": "记得你的气味和声音，愿意靠近了"},
	{"id": "intimate", "label": "亲密", "min": 50, "desc": "无话不谈的挚友，战斗中彼此照应"},
	{"id": "soulbound", "label": "心有灵犀", "min": 80, "desc": "一个眼神就懂彼此，羁绊化作了力量"},
]


# ============================================================================
# 确定性基础件：日期 / 哈希 / 骰子
# ============================================================================

## 今天的日期键 "YYYY-MM-DD"（系统本地日期）。
static func today_key() -> String:
	return Time.get_datetime_string_from_system().substr(0, 10)


## 向下取整除法（避免 GDScript 整除对负数的截断歧义；入参规模小，float 精度足够）。
static func _idiv(a: int, b: int) -> int:
	return int(floor(float(a) / float(b)))


## "YYYY-MM-DD" → 距历元天数（Howard Hinnant days_from_civil，纯整数精确）。
## 非法/早于 1970 的日期返回 0，仅用于差值计算，不参与渲染。
static func _day_number(day: String) -> int:
	var parts := day.split("-")
	if parts.size() != 3:
		return 0
	var y := int(parts[0])
	var m := int(parts[1])
	var d := int(parts[2])
	if y < 1970 or m < 1 or m > 12 or d < 1 or d > 31:
		return 0
	y -= 1 if m <= 2 else 0
	var era := _idiv(y, 400)
	var yoe := y - era * 400
	var doy := _idiv(153 * (m + (3 if m > 2 else -9)) + 2, 5) + d - 1
	var doe := yoe * 365 + _idiv(yoe, 4) - _idiv(yoe, 100) + doy
	return era * 146097 + doe - 719468


## FNV-1a 字符串哈希（与 WorldState.get_companion_seed 同族，稳定跨会话）。
static func _hash_str(text: String) -> int:
	var h: int = 2166136261
	for i in range(text.length()):
		h = (h ^ int(text.unicode_at(i))) * 16777619 & 0x7FFFFFFF
		if h < 0:
			h = -h
	return h


## 确定性骰子（与 GymSystem.deterministic_roll 同公式，保持全项目一致）。
static func deterministic_roll(seed_val: int, turn: int, salt: String) -> float:
	var h: int = (turn * 2654435761) ^ (seed_val * 40503) ^ 0x9e3779b9
	for i in salt.length():
		h = ((h << 5) - h + salt.unicode_at(i)) | 0x7FFFFFFF
	h = int((h ^ (h >> 16)) * 2246822507)
	h = h & 0x7FFFFFFF
	return float(h) / 4294967296.0


# ============================================================================
# 状态容器：空状态 / 容错读取 / 每日结算
# ============================================================================

## 公园初始状态。开园礼物：甜浆果 ×3（参照 petPark.ts unlockPark 的开场补给）。
static func empty_state() -> Dictionary:
	return {
		"pets": {},
		"daily": {"day": today_key(), "feeds": 0, "plays": 0, "cleans": 0, "games": 0},
		"food": {"sweet-berry": 3, "honey-cake": 0, "star-jelly": 0},
		"best_catch": 0,
		"pending_catch": {},
	}


## 单只宠物的默认条目（缺省字段全部回落，旧档/脏数据无感升级）。
static func _default_entry() -> Dictionary:
	return {
		"bond": 0,
		"stamina": BOND_MAX,
		"mood": 60,
		"hygiene": BOND_MAX,
		"tired": false,
		"last_touch_day": "",
		"last_feed_day": "",
		"last_play_day": "",
		"last_clean_day": "",
		"hygiene_day": "",
	}


## 迁移/容错读取：任何缺省或非法字段都回落默认值；未知宠物 id 丢弃。
static func read_state(raw: Variant) -> Dictionary:
	var state := empty_state()
	if not (raw is Dictionary):
		return state
	var source := raw as Dictionary
	# --- pets ---
	var pets_out: Dictionary = {}
	if source.get("pets") is Dictionary:
		for pk in (source["pets"] as Dictionary).keys():
			var pid := str(pk)
			if pid == "":
				continue
			var pv: Variant = (source["pets"] as Dictionary)[pk]
			if not (pv is Dictionary):
				continue
			var pet_in := pv as Dictionary
			var entry := _default_entry()
			entry["bond"] = clampi(int(pet_in.get("bond", 0)), 0, BOND_MAX)
			entry["stamina"] = clampi(int(pet_in.get("stamina", BOND_MAX)), 0, BOND_MAX)
			entry["mood"] = clampi(int(pet_in.get("mood", 60)), 0, BOND_MAX)
			entry["hygiene"] = clampi(int(pet_in.get("hygiene", BOND_MAX)), 0, BOND_MAX)
			entry["tired"] = bool(pet_in.get("tired", false))
			entry["last_touch_day"] = str(pet_in.get("last_touch_day", ""))
			entry["last_feed_day"] = str(pet_in.get("last_feed_day", ""))
			entry["last_play_day"] = str(pet_in.get("last_play_day", ""))
			entry["last_clean_day"] = str(pet_in.get("last_clean_day", ""))
			entry["hygiene_day"] = str(pet_in.get("hygiene_day", ""))
			pets_out[pid] = entry
	state["pets"] = pets_out
	# --- daily ---
	# 按存储原样保留（哪怕是过去的日期）；跨天清零由 _ensure_daily 在互动时结算，
	# 这样固定日期的调用（测试/回合同步）不会意外丢失计数。
	if source.get("daily") is Dictionary:
		var d_in := source["daily"] as Dictionary
		state["daily"] = {
			"day": str(d_in.get("day", "")),
			"feeds": clampi(int(d_in.get("feeds", 0)), 0, FEED_DAILY_LIMIT),
			"plays": clampi(int(d_in.get("plays", 0)), 0, PLAY_DAILY_LIMIT),
			"cleans": clampi(int(d_in.get("cleans", 0)), 0, CLEAN_DAILY_LIMIT),
			"games": clampi(int(d_in.get("games", 0)), 0, CATCH_DAILY_LIMIT),
		}
	# --- food ---
	if source.get("food") is Dictionary:
		var food_in := source["food"] as Dictionary
		for fk in FOODS.keys():
			state["food"][fk] = clampi(int(food_in.get(fk, 0)), 0, FOOD_INV_CAP)
	# --- misc ---
	state["best_catch"] = clampi(int(source.get("best_catch", 0)), 0, CATCH_THROWS)
	var pc: Variant = source.get("pending_catch")
	if pc is Dictionary:
		var pc_in := pc as Dictionary
		var pc_pet := str(pc_in.get("pet_id", ""))
		var pc_seed: Variant = pc_in.get("seed")
		# JSON 存档往返后数字会变 float，int/float 都要接受。
		var seed_ok := (pc_seed is int) or (pc_seed is float and is_finite(float(pc_seed)))
		# 不要求 pets_out.has(pc_pet)：start_catch_game 会补建条目，finish 也容忍缺省。
		if pc_pet != "" and seed_ok and int(pc_seed) >= 0:
			state["pending_catch"] = {
				"pet_id": pc_pet,
				"seed": int(pc_seed),
				"day": str(pc_in.get("day", "")),
			}
	return state


## 每日计数翻转：daily.day 不等于当前 day 时清零（原地修改传入的已复制 state）。
static func _ensure_daily(state: Dictionary, day: String) -> void:
	var daily: Dictionary = state.get("daily", {})
	if str(daily.get("day", "")) != day:
		state["daily"] = {"day": day, "feeds": 0, "plays": 0, "cleans": 0, "games": 0}


## 取某宠条目副本（不存在则返回默认条目；不改 state）。
static func _pet_entry(state: Dictionary, pet_id: String) -> Dictionary:
	var pets: Dictionary = state.get("pets", {})
	if pets.get(pet_id) is Dictionary:
		return (pets[pet_id] as Dictionary).duplicate(true)
	return _default_entry()


## 食物定义（未知 id 返回空字典）。
static func food_def(item_id: String) -> Dictionary:
	if FOODS.has(item_id):
		return FOODS[item_id] as Dictionary
	return {}
# ============================================================================
# 亲密度 / 清洁度：衰减与读取（全部是存储值 + day 的纯函数）
# ============================================================================

## 亲密度离线缓慢衰减（参照 bondSystem.ts：宽限 2 天，之后每天 -2，下限 10）。
## last_touch_day 为空（从未互动）时不衰减。
static func apply_bond_decay(bond: int, last_touch_day: String, day: String) -> int:
	var clamped := clampi(bond, 0, BOND_MAX)
	if last_touch_day == "" or day == "":
		return clamped
	var idle_days := _day_number(day) - _day_number(last_touch_day)
	if idle_days <= BOND_DECAY_GRACE_DAYS:
		return clamped
	var decay := (idle_days - BOND_DECAY_GRACE_DAYS) * BOND_DECAY_PER_DAY
	return maxi(BOND_DECAY_FLOOR, clamped - decay)


## 清洁度自然衰减：距 hygiene_day 每过一天 -HYGIENE_DECAY_PER_DAY，下限 0。
static func apply_hygiene_decay(hygiene: int, hygiene_day: String, day: String) -> int:
	var clamped := clampi(hygiene, 0, BOND_MAX)
	if hygiene_day == "" or day == "":
		return clamped
	var idle_days := _day_number(day) - _day_number(hygiene_day)
	if idle_days <= 0:
		return clamped
	return clampi(clamped - idle_days * HYGIENE_DECAY_PER_DAY, 0, BOND_MAX)


## 某宠当前亲密度（含衰减，0..100）。day 缺省取系统日期。
static func bond_of(state: Dictionary, pet_id: String, day: String = "") -> int:
	var resolved := day if day != "" else today_key()
	var entry := _pet_entry(state, pet_id)
	return apply_bond_decay(int(entry.get("bond", 0)), str(entry.get("last_touch_day", "")), resolved)


## 某宠当前清洁度（含自然衰减，0..100）。
static func hygiene_of(state: Dictionary, pet_id: String, day: String = "") -> int:
	var resolved := day if day != "" else today_key()
	var entry := _pet_entry(state, pet_id)
	return apply_hygiene_decay(int(entry.get("hygiene", BOND_MAX)), str(entry.get("hygiene_day", "")), resolved)


## UI 展示用的完整状态视图（含衰减结算与冷却日期），只读不改 state。
static func status_view(state: Dictionary, pet_id: String, day: String = "") -> Dictionary:
	var resolved := day if day != "" else today_key()
	var entry := _pet_entry(state, pet_id)
	return {
		"bond": apply_bond_decay(int(entry.get("bond", 0)), str(entry.get("last_touch_day", "")), resolved),
		"stamina": clampi(int(entry.get("stamina", BOND_MAX)), 0, BOND_MAX),
		"mood": clampi(int(entry.get("mood", 60)), 0, BOND_MAX),
		"hygiene": apply_hygiene_decay(int(entry.get("hygiene", BOND_MAX)), str(entry.get("hygiene_day", "")), resolved),
		"tired": bool(entry.get("tired", false)),
		"last_feed_day": str(entry.get("last_feed_day", "")),
		"last_play_day": str(entry.get("last_play_day", "")),
		"last_clean_day": str(entry.get("last_clean_day", "")),
	}


## 亲密等级（四级刻度 0/20/50/80）。
static func bond_tier(bond: int) -> Dictionary:
	var value := clampi(bond, 0, BOND_MAX)
	var tier: Dictionary = BOND_TIERS[0]
	for candidate in BOND_TIERS:
		var cd := candidate as Dictionary
		if value >= int(cd.get("min", 0)):
			tier = cd
	return tier


## 等级进度（UI 进度条用）：{tier, next, into_next, next_at, percent}。
static func bond_tier_progress(bond: int) -> Dictionary:
	var value := clampi(bond, 0, BOND_MAX)
	var tier := bond_tier(value)
	var next: Dictionary = {}
	for candidate in BOND_TIERS:
		var cd := candidate as Dictionary
		if int(cd.get("min", 0)) > int(tier.get("min", 0)):
			next = cd
			break
	if next.is_empty():
		return {"tier": tier, "next": {}, "into_next": 0, "next_at": 0, "percent": 100}
	var into := value - int(tier.get("min", 0))
	var span := int(next.get("min", 0)) - int(tier.get("min", 0))
	return {
		"tier": tier,
		"next": next,
		"into_next": into,
		"next_at": span,
		"percent": int(round(100.0 * float(into) / float(maxi(1, span)))),
	}


# ============================================================================
# 互动：喂食 / 玩耍 / 清洁 / 购买食物
# ============================================================================

## 互动公共前置校验。返回 "" 表示通过，否则返回拒绝文案。
## kind: "feed" / "play" / "clean"；cooldown_key 为对应的 last_*_day 字段。
static func _interaction_guard(state: Dictionary, pet_id: String, kind: String,
		daily_key: String, daily_limit: int, cooldown_key: String, day: String) -> String:
	if pet_id == "":
		return "还没有选中伙伴"
	_ensure_daily(state, day)
	var daily: Dictionary = state.get("daily", {})
	if int(daily.get(daily_key, 0)) >= daily_limit:
		match kind:
			"feed":
				return "今天已经喂得很饱了，明天再来吧"
			"play":
				return "今天玩得够多了，明天再来吧"
			_:
				return "今天清洁得够多了，明天再来吧"
	var entry := _pet_entry(state, pet_id)
	if str(entry.get(cooldown_key, "")) == day:
		match kind:
			"feed":
				return "今天已经喂过它了，明天再来吧"
			"play":
				return "今天已经陪它玩过了，明天再来吧"
			_:
				return "它今天已经洗得干干净净啦"
	return ""


## 喂食：消耗一份食物，提升亲密度/体力/心情。每日全局限 FEED_DAILY_LIMIT 次，
## 每宠每日限一次（last_feed_day 冷却）。超过上限直接拒绝、不加亲密度。
static func feed(state: Dictionary, pet_id: String, item_id: String, day: String = "") -> Dictionary:
	var resolved := day if day != "" else today_key()
	var st := read_state(state)
	var food := food_def(item_id)
	if food.is_empty():
		return {"ok": false, "message": "不知道这种东西", "state": st}
	var guard := _interaction_guard(st, pet_id, "feed", "feeds", FEED_DAILY_LIMIT, "last_feed_day", resolved)
	if guard != "":
		return {"ok": false, "message": guard, "state": st}
	var stock: Dictionary = st.get("food", {})
	if int(stock.get(item_id, 0)) <= 0:
		return {"ok": false, "message": "没有%s了，先去补给箱补充吧" % str(food.get("name", item_id)), "state": st}
	# --- 通过校验，落地状态变更 ---
	var entry := _pet_entry(st, pet_id)
	var old_bond := apply_bond_decay(int(entry.get("bond", 0)), str(entry.get("last_touch_day", "")), resolved)
	stock[item_id] = int(stock.get(item_id, 0)) - 1
	var daily: Dictionary = st.get("daily", {})
	daily["feeds"] = int(daily.get("feeds", 0)) + 1
	entry["bond"] = clampi(old_bond + int(food.get("bond", 0)), 0, BOND_MAX)
	entry["stamina"] = clampi(int(entry.get("stamina", BOND_MAX)) + int(food.get("stamina", 0)), 0, BOND_MAX)
	entry["mood"] = clampi(int(entry.get("mood", 60)) + int(food.get("mood", 0)), 0, BOND_MAX)
	entry["hygiene"] = apply_hygiene_decay(int(entry.get("hygiene", BOND_MAX)), str(entry.get("hygiene_day", "")), resolved)
	entry["hygiene_day"] = resolved
	entry["last_feed_day"] = resolved
	entry["last_touch_day"] = resolved
	var pets: Dictionary = st.get("pets", {})
	pets[pet_id] = entry
	st["food"] = stock
	st["daily"] = daily
	st["pets"] = pets
	return {
		"ok": true,
		"message": "吃掉了%s，亲密度 +%d" % [str(food.get("name", item_id)), int(entry["bond"]) - old_bond],
		"bond": int(entry["bond"]),
		"bond_delta": int(entry["bond"]) - old_bond,
		"stamina": int(entry["stamina"]),
		"mood": int(entry["mood"]),
		"state": st,
	}


## 玩耍：消耗体力换心情与亲密度。每日全局限 PLAY_DAILY_LIMIT 次，每宠每日一次。
static func play(state: Dictionary, pet_id: String, day: String = "") -> Dictionary:
	var resolved := day if day != "" else today_key()
	var st := read_state(state)
	var guard := _interaction_guard(st, pet_id, "play", "plays", PLAY_DAILY_LIMIT, "last_play_day", resolved)
	if guard != "":
		return {"ok": false, "message": guard, "state": st}
	var entry := _pet_entry(st, pet_id)
	var old_bond := apply_bond_decay(int(entry.get("bond", 0)), str(entry.get("last_touch_day", "")), resolved)
	if int(entry.get("stamina", BOND_MAX)) < PLAY_STAMINA_COST:
		return {"ok": false, "message": "累得跑不动了，先休息一下吧", "state": st}
	# --- 通过校验，落地状态变更 ---
	var daily: Dictionary = st.get("daily", {})
	daily["plays"] = int(daily.get("plays", 0)) + 1
	entry["bond"] = clampi(old_bond + 5, 0, BOND_MAX)
	entry["mood"] = clampi(int(entry.get("mood", 60)) + 8, 0, BOND_MAX)
	entry["stamina"] = clampi(int(entry.get("stamina", BOND_MAX)) - PLAY_STAMINA_COST, 0, BOND_MAX)
	entry["tired"] = int(entry["stamina"]) < 35
	entry["hygiene"] = apply_hygiene_decay(int(entry.get("hygiene", BOND_MAX)), str(entry.get("hygiene_day", "")), resolved)
	entry["hygiene_day"] = resolved
	entry["last_play_day"] = resolved
	entry["last_touch_day"] = resolved
	var pets: Dictionary = st.get("pets", {})
	pets[pet_id] = entry
	st["daily"] = daily
	st["pets"] = pets
	return {
		"ok": true,
		"message": "一起玩得很开心，心情 +8 · 亲密度 +%d" % (int(entry["bond"]) - old_bond),
		"bond": int(entry["bond"]),
		"bond_delta": int(entry["bond"]) - old_bond,
		"mood": int(entry["mood"]),
		"stamina": int(entry["stamina"]),
		"state": st,
	}


## 清洁：恢复清洁度至满，附带少量心情与亲密度。每日全局限 CLEAN_DAILY_LIMIT 次，
## 每宠每日一次。清洁度按距上次清洁的天数自然衰减（确定性）。
static func clean(state: Dictionary, pet_id: String, day: String = "") -> Dictionary:
	var resolved := day if day != "" else today_key()
	var st := read_state(state)
	var guard := _interaction_guard(st, pet_id, "clean", "cleans", CLEAN_DAILY_LIMIT, "last_clean_day", resolved)
	if guard != "":
		return {"ok": false, "message": guard, "state": st}
	var entry := _pet_entry(st, pet_id)
	var old_bond := apply_bond_decay(int(entry.get("bond", 0)), str(entry.get("last_touch_day", "")), resolved)
	var old_hygiene := apply_hygiene_decay(int(entry.get("hygiene", BOND_MAX)), str(entry.get("hygiene_day", "")), resolved)
	# --- 通过校验，落地状态变更 ---
	var daily: Dictionary = st.get("daily", {})
	daily["cleans"] = int(daily.get("cleans", 0)) + 1
	entry["bond"] = clampi(old_bond + 2, 0, BOND_MAX)
	entry["mood"] = clampi(int(entry.get("mood", 60)) + 4, 0, BOND_MAX)
	entry["hygiene"] = BOND_MAX
	entry["hygiene_day"] = resolved
	entry["last_clean_day"] = resolved
	entry["last_touch_day"] = resolved
	var pets: Dictionary = st.get("pets", {})
	pets[pet_id] = entry
	st["daily"] = daily
	st["pets"] = pets
	return {
		"ok": true,
		"message": "洗得干干净净（清洁度 %d → %d）" % [old_hygiene, BOND_MAX],
		"bond": int(entry["bond"]),
		"bond_delta": int(entry["bond"]) - old_bond,
		"hygiene": BOND_MAX,
		"state": st,
	}


## 购买食物：占用一格背包（上限 FOOD_INV_CAP），返回碎片售价由调用方（WorldState）扣除。
static func buy_food(state: Dictionary, item_id: String) -> Dictionary:
	var st := read_state(state)
	var food := food_def(item_id)
	if food.is_empty():
		return {"ok": false, "message": "补给箱里没有这种东西", "state": st}
	var stock: Dictionary = st.get("food", {})
	if int(stock.get(item_id, 0)) >= FOOD_INV_CAP:
		return {"ok": false, "message": "%s已经带够啦" % str(food.get("name", item_id)), "state": st}
	stock[item_id] = int(stock.get(item_id, 0)) + 1
	st["food"] = stock
	return {
		"ok": true,
		"message": "购买了%s ×1" % str(food.get("name", item_id)),
		"cost": int(food.get("cost", 0)),
		"state": st,
	}
# ============================================================================
# 接球小游戏（确定性种子逻辑，3D 表现预留接口）
# ============================================================================

## 由种子生成一局题目：count 次投掷，每次 {lane: 0..2, swing: ±1}。
## LCG 与 Three.js 版一致（state*1664525+1013904223 mod 2^32），同种子可完整重建；
## 避免连续三次同赛道，保证读档可玩性。
static func catch_round(seed_val: int, count: int = CATCH_THROWS) -> Dictionary:
	var lcg: int = seed_val & 0xFFFFFFFF
	var throws: Array = []
	var last_lane := -1
	var prev_lane := -1
	for _i in range(count):
		var lane := 0
		if last_lane >= 0 and prev_lane == last_lane:
			lcg = (lcg * 1664525 + 1013904223) & 0xFFFFFFFF
			lane = (last_lane + 1 + int(float(lcg) / 4294967296.0 * float(CATCH_LANES - 1))) % CATCH_LANES
		else:
			lcg = (lcg * 1664525 + 1013904223) & 0xFFFFFFFF
			lane = int(float(lcg) / 4294967296.0 * float(CATCH_LANES))
		lcg = (lcg * 1664525 + 1013904223) & 0xFFFFFFFF
		var swing := 1 if (lcg & 1) == 1 else -1
		throws.append({"lane": lane, "swing": swing})
		prev_lane = last_lane
		last_lane = lane
	return {"seed": seed_val, "throws": throws}


## 开始一局接球：占用一次玩耍额度与小游戏次数。种子 = FNV(pet_id|day|局数)，
## 完全确定性（禁止 randf/时间戳）。返回 {ok, round, state}。
static func start_catch_game(state: Dictionary, pet_id: String, day: String = "") -> Dictionary:
	var resolved := day if day != "" else today_key()
	var st := read_state(state)
	if pet_id == "":
		return {"ok": false, "message": "还没有选中伙伴", "state": st}
	if not (st.get("pending_catch", {}) as Dictionary).is_empty():
		return {"ok": false, "message": "上一局还没结束呢", "state": st}
	_ensure_daily(st, resolved)
	var daily: Dictionary = st.get("daily", {})
	if int(daily.get("games", 0)) >= CATCH_DAILY_LIMIT:
		return {"ok": false, "message": "今天的接球挑战结束啦", "state": st}
	if int(daily.get("plays", 0)) >= PLAY_DAILY_LIMIT:
		return {"ok": false, "message": "今天玩得够多了，明天再来吧", "state": st}
	var seed_val := _hash_str("%s|%s|%d" % [pet_id, resolved, int(daily.get("games", 0))])
	daily["games"] = int(daily.get("games", 0)) + 1
	daily["plays"] = int(daily.get("plays", 0)) + 1
	st["daily"] = daily
	# 首次互动即建档（UI 列表与 finish 结算都依赖条目存在）。
	var pets: Dictionary = st.get("pets", {})
	if not pets.has(pet_id):
		var fresh := _default_entry()
		fresh["hygiene_day"] = resolved
		pets[pet_id] = fresh
	st["pets"] = pets
	st["pending_catch"] = {"pet_id": pet_id, "seed": seed_val, "day": resolved}
	return {"ok": true, "message": "盯着飞出的玩具，准备接球！", "round": catch_round(seed_val), "state": st}


## 提交接球选择（每题一个 0..2 的赛道）。奖励回响碎片并涨亲密度。
## picks 长度必须等于 CATCH_THROWS，否则拒绝。
static func finish_catch_game(state: Dictionary, picks: Array, day: String = "") -> Dictionary:
	var resolved := day if day != "" else today_key()
	var st := read_state(state)
	var pending: Dictionary = st.get("pending_catch", {})
	if pending.is_empty():
		return {"ok": false, "message": "没有进行中的接球游戏", "state": st}
	if str(pending.get("day", "")) != resolved:
		st["pending_catch"] = {}
		return {"ok": false, "message": "这一局已经过期了", "state": st}
	if picks.size() != CATCH_THROWS:
		return {"ok": false, "message": "接球记录不完整", "state": st}
	for p in picks:
		if not (p is int) or int(p) < 0 or int(p) >= CATCH_LANES:
			return {"ok": false, "message": "接球记录不完整", "state": st}
	var pet_id := str(pending.get("pet_id", ""))
	var rnd := catch_round(int(pending.get("seed", 0)))
	var throws: Array = rnd.get("throws", [])
	var hits := 0
	for i in range(CATCH_THROWS):
		if int(picks[i]) == int((throws[i] as Dictionary).get("lane", -1)):
			hits += 1
	var perfect := hits == CATCH_THROWS
	var reward := hits * 4 + (6 if perfect else 0)
	# --- 通过校验，落地状态变更 ---
	var entry := _pet_entry(st, pet_id)
	var old_bond := apply_bond_decay(int(entry.get("bond", 0)), str(entry.get("last_touch_day", "")), resolved)
	entry["bond"] = clampi(old_bond + 2 + (2 if perfect else 0), 0, BOND_MAX)
	entry["mood"] = clampi(int(entry.get("mood", 60)) + 4, 0, BOND_MAX)
	entry["stamina"] = clampi(int(entry.get("stamina", BOND_MAX)) - 6, 0, BOND_MAX)
	entry["hygiene"] = apply_hygiene_decay(int(entry.get("hygiene", BOND_MAX)), str(entry.get("hygiene_day", "")), resolved)
	entry["hygiene_day"] = resolved
	entry["last_touch_day"] = resolved
	var pets: Dictionary = st.get("pets", {})
	pets[pet_id] = entry
	st["pets"] = pets
	st["best_catch"] = maxi(int(st.get("best_catch", 0)), hits)
	st["pending_catch"] = {}
	return {
		"ok": true,
		"message": "接住了 %d/%d 个玩具%s，获得 %d 枚回响碎片" % [hits, CATCH_THROWS, "，完美！" if perfect else "，", reward],
		"hits": hits,
		"total": CATCH_THROWS,
		"perfect": perfect,
		"reward": reward,
		"bond": int(entry["bond"]),
		"bond_delta": int(entry["bond"]) - old_bond,
		"state": st,
	}


## 取消进行中的局（不返还次数）。
static func cancel_catch_game(state: Dictionary) -> Dictionary:
	var st := read_state(state)
	if (st.get("pending_catch", {}) as Dictionary).is_empty():
		return {"ok": false, "message": "没有进行中的接球游戏", "state": st}
	st["pending_catch"] = {}
	return {"ok": true, "message": "放下了玩具，休息了一会儿", "state": st}


# ============================================================================
# 战斗加成（供 PetBattleEngine 消费；参照 bondSystem.ts bondBattleBonus）
# ============================================================================

## 亲密度 → 战斗加成：暴击 = bond*0.0008（满值 +8%），伤害 = bond*0.001（满值 +10%），
## 速度 = bond*0.0005（满值 +5%，本项目加映）。返回百分比小数（0.08 = +8%）。
static func combat_bonus(state: Dictionary, pet_id: String, day: String = "") -> Dictionary:
	var bond := bond_of(state, pet_id, day)
	var tier := bond_tier(bond)
	var note := "%s：暴击 +%.1f%%、伤害 +%.1f%%" % [
		str(tier.get("label", "")), bond * 0.08, bond * 0.1,
	]
	if str(tier.get("id", "")) == "soulbound":
		note = "心有灵犀：暴击 +8%%、伤害 +10%%，并解锁羁绊技"
	return {
		"bond": bond,
		"damage_bonus": float(bond) * 0.001,
		"crit_chance": float(bond) * 0.0008,
		"speed_bonus": float(bond) * 0.0005,
		"tier_label": str(tier.get("label", "")),
		"note": note,
	}


# ============================================================================
# 自检
# ============================================================================

static func self_check() -> Dictionary:
	var passed := 0
	var failed := 0
	var detail: Dictionary = {}

	# 内联断言（GDScript 无嵌套函数，逐条计数）。
	var day_a := "2026-01-05"
	var day_b := "2026-01-06"
	var day_far := "2026-01-15"

	# 1) 空状态形状。
	var st := empty_state()
	if st.get("pets", {}) == {} and (st.get("daily", {}) as Dictionary).get("feeds", -1) == 0 \
			and int((st.get("food", {}) as Dictionary).get("sweet-berry", -1)) == 3:
		passed += 1
	else:
		failed += 1
		detail["empty_state"] = "shape wrong"

	# 2) read_state 容错。
	var tolerated := read_state("garbage")
	if tolerated.get("pets", {}) == {} and not tolerated.is_empty():
		passed += 1
	else:
		failed += 1
		detail["read_state"] = "garbage not tolerated"

	# 3) 喂食：加亲密、扣食物；同日同宠冷却；次日可再喂。
	var feed_res := feed(st, "sc-pet", "sweet-berry", day_a)
	if bool(feed_res.get("ok", false)) and int(feed_res.get("bond", 0)) > 0:
		passed += 1
	else:
		failed += 1
		detail["feed.basic"] = "first feed should raise bond"
	var st_after := feed_res.get("state", st) as Dictionary
	var feed_again := feed(st_after, "sc-pet", "sweet-berry", day_a)
	if not bool(feed_again.get("ok", true)):
		passed += 1
	else:
		failed += 1
		detail["feed.cooldown"] = "same-day second feed must be blocked"
	var feed_next := feed(st_after, "sc-pet", "sweet-berry", day_b)
	if bool(feed_next.get("ok", false)):
		passed += 1
	else:
		failed += 1
		detail["feed.next_day"] = "next-day feed should pass"

	# 4) 每日上限：喂满 5 次后第 6 次被拒；前 5 次每次都真实加亲密。
	var cap_state := empty_state()
	for i in range(2):
		cap_state = (buy_food(cap_state, "sweet-berry") as Dictionary).get("state", cap_state)
	var cap_ok := true
	var cap_bond_ok := true
	for i in range(FEED_DAILY_LIMIT):
		var r := feed(cap_state, "cap-pet-%d" % i, "sweet-berry", day_a)
		if not bool(r.get("ok", false)):
			cap_ok = false
		if int(r.get("bond_delta", 0)) <= 0:
			cap_bond_ok = false
		cap_state = r.get("state", cap_state) as Dictionary
	var over := feed(cap_state, "cap-pet-x", "sweet-berry", day_a)
	if cap_ok and cap_bond_ok and not bool(over.get("ok", true)):
		passed += 1
	else:
		failed += 1
		detail["feed.daily_cap"] = "6th feed must be rejected; first 5 must each raise bond"

	# 5) 玩耍：加亲密/心情、扣体力；体力不足被拒。
	var play_state := empty_state()
	var play_res := play(play_state, "play-pet", day_a)
	if bool(play_res.get("ok", false)) and int(play_res.get("bond_delta", 0)) == 5 \
			and int(play_res.get("stamina", 100)) == BOND_MAX - PLAY_STAMINA_COST:
		passed += 1
	else:
		failed += 1
		detail["play.basic"] = "play should raise bond/mood and cost stamina"
	var tired_state := read_state(play_state)
	var tp: Dictionary = (tired_state["pets"] as Dictionary)
	tp["play-pet"] = {"bond": 10, "stamina": 5, "mood": 50, "hygiene": 100, "tired": false,
		"last_touch_day": day_a, "last_feed_day": "", "last_play_day": "", "last_clean_day": "", "hygiene_day": day_a}
	var tired_res := play(tired_state, "play-pet", day_a)
	if not bool(tired_res.get("ok", true)):
		passed += 1
	else:
		failed += 1
		detail["play.tired"] = "play with low stamina must be blocked"

	# 6) 清洁：清洁度回满；自然衰减按天数结算。
	var dirty_state := read_state(empty_state())
	var dp: Dictionary = (dirty_state["pets"] as Dictionary)
	dp["clean-pet"] = {"bond": 10, "stamina": 100, "mood": 50, "hygiene": 80, "tired": false,
		"last_touch_day": day_a, "last_feed_day": "", "last_play_day": "", "last_clean_day": "", "hygiene_day": day_a}
	var clean_res := clean(dirty_state, "clean-pet", day_a)
	if bool(clean_res.get("ok", false)) and int(clean_res.get("hygiene", -1)) == BOND_MAX:
		passed += 1
	else:
		failed += 1
		detail["clean.basic"] = "clean should restore hygiene"
	if apply_hygiene_decay(100, day_a, "2026-01-08") == 100 - 3 * HYGIENE_DECAY_PER_DAY:
		passed += 1
	else:
		failed += 1
		detail["hygiene.decay"] = "hygiene should decay 15/day"

	# 7) 亲密度衰减：宽限期内不衰减，之后每天 -2，下限 10。
	if apply_bond_decay(50, day_a, "2026-01-06") == 50:
		passed += 1
	else:
		failed += 1
		detail["decay.grace"] = "no decay within grace days"
	if apply_bond_decay(50, day_a, day_far) == 50 - 8 * BOND_DECAY_PER_DAY:
		passed += 1
	else:
		failed += 1
		detail["decay.rate"] = "decay 2/day after grace"
	if apply_bond_decay(12, day_a, day_far) == BOND_DECAY_FLOOR:
		passed += 1
	else:
		failed += 1
		detail["decay.floor"] = "decay must floor at 10"

	# 8) 接球题目确定性 + 赛道合法 + 无三连同赛道。
	var r1 := catch_round(12345)
	var r2 := catch_round(12345)
	if JSON.stringify(r1) == JSON.stringify(r2):
		passed += 1
	else:
		failed += 1
		detail["catch.determinism"] = "same seed must give same round"
	var lanes_ok := true
	var t1: Array = r1.get("throws", [])
	for i in range(t1.size()):
		var lane_i := int((t1[i] as Dictionary).get("lane", -1))
		if lane_i < 0 or lane_i >= CATCH_LANES:
			lanes_ok = false
		if i >= 2 and int((t1[i - 1] as Dictionary).get("lane", -2)) == lane_i \
				and int((t1[i - 2] as Dictionary).get("lane", -3)) == lane_i:
			lanes_ok = false
	if lanes_ok and t1.size() == CATCH_THROWS:
		passed += 1
	else:
		failed += 1
		detail["catch.lanes"] = "lanes in range, no triple repeat"

	# 9) 接球对局：开始占用次数；全对拿满奖励；局数上限拦截第三局。
	var game_state := empty_state()
	var start_res := start_catch_game(game_state, "game-pet", day_a)
	if bool(start_res.get("ok", false)) and not (start_res.get("state", {}) as Dictionary).get("pending_catch", {}).is_empty():
		passed += 1
	else:
		failed += 1
		detail["catch.start"] = "start should set pending"
	var g_state := start_res.get("state", game_state) as Dictionary
	var g_round: Dictionary = start_res.get("round", {})
	var g_throws: Array = g_round.get("throws", [])
	var perfect_picks: Array = []
	for t in g_throws:
		perfect_picks.append(int((t as Dictionary).get("lane", 0)))
	var fin_res := finish_catch_game(g_state, perfect_picks, day_a)
	if bool(fin_res.get("ok", false)) and int(fin_res.get("hits", -1)) == CATCH_THROWS \
			and int(fin_res.get("reward", 0)) == CATCH_THROWS * 4 + 6:
		passed += 1
	else:
		failed += 1
		detail["catch.perfect"] = "perfect picks must give full reward"
	var g2 := (fin_res.get("state", g_state) as Dictionary)
	var start2 := start_catch_game(g2, "game-pet", day_a)
	var g3 := start2.get("state", g2) as Dictionary
	var start3 := start_catch_game(g3, "game-pet", day_a)
	if bool(start2.get("ok", false)) and not bool(start3.get("ok", true)):
		passed += 1
	else:
		failed += 1
		detail["catch.daily_cap"] = "third game of the day must be blocked"
	var bad_picks := finish_catch_game(start2.get("state", g2) as Dictionary, [0, 1], day_a)
	if not bool(bad_picks.get("ok", true)):
		passed += 1
	else:
		failed += 1
		detail["catch.validate"] = "incomplete picks must be rejected"

	# 10) 战斗加成：bond 0 → 全零；bond 100 → 暴击 +8% / 伤害 +10%。
	var zero_bonus := combat_bonus(empty_state(), "any-pet", day_a)
	if float(zero_bonus.get("crit_chance", -1)) == 0.0 and float(zero_bonus.get("damage_bonus", -1)) == 0.0:
		passed += 1
	else:
		failed += 1
		detail["bonus.zero"] = "bond 0 must give zero bonus"
	var max_state := read_state(empty_state())
	var mp: Dictionary = (max_state["pets"] as Dictionary)
	mp["max-pet"] = {"bond": 100, "stamina": 100, "mood": 60, "hygiene": 100, "tired": false,
		"last_touch_day": day_a, "last_feed_day": "", "last_play_day": "", "last_clean_day": "", "hygiene_day": day_a}
	var max_bonus := combat_bonus(max_state, "max-pet", day_a)
	if absf(float(max_bonus.get("crit_chance", 0.0)) - 0.08) < 0.0001 \
			and absf(float(max_bonus.get("damage_bonus", 0.0)) - 0.10) < 0.0001:
		passed += 1
	else:
		failed += 1
		detail["bonus.max"] = "bond 100 must give +8% crit / +10% damage"

	# 11) 亲密等级边界。
	if str((bond_tier(19) as Dictionary).get("id", "")) == "stranger" \
			and str((bond_tier(20) as Dictionary).get("id", "")) == "familiar" \
			and str((bond_tier(80) as Dictionary).get("id", "")) == "soulbound":
		passed += 1
	else:
		failed += 1
		detail["bond.tiers"] = "tier boundaries wrong"

	return {"ok": failed == 0, "passed": passed, "failed": failed, "detail": detail}