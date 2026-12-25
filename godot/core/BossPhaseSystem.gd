class_name BossPhaseSystem
extends RefCounted
## Skyvale multi-phase BOSS battle kernel (pure logic, zero render deps).
##
## WHY THIS EXISTS
## PetBattleEngine's existing `boss_phases` only gates a shield behind a knowledge
## quiz: crossing a HP ratio shows a question, a correct answer breaks the shield.
## There is no battle-mechanic layer underneath — no enrage, no summons, no
## terrain shifts, no phase-locked moves, no retreat drama. This module adds that
## missing layer as a strict additive leaf:
##
##   * It never loads or preloads any other script (hard leaf rule: no load
##     cycles, compiles standalone, unit-testable headlessly).
##   * Move ids are plain string references that mirror PetSkillCatalog.MOVES;
##     terrain ids mirror PetStatusSystem.TERRAINS. The wiring side resolves them.
##   * State is read-only: `advance()` / `apply_summon()` return suggestions and
##     events; the caller (PetBattleEngine / overlay) applies them to battle state.
##
## STATE CONTRACT (keys this module reads from the battle Dictionary):
##   state.foe.id            enemy id (must match a key of PHASES / boss_phases.json)
##   state.foe.hp / .max     current / max HP (drives phase resolution)
##   state.foe.power         base attack stat used for intent power scaling
##   state.boss_phase_index  int, 1-based phase index last applied by the caller
##                           (written by the wiring side after advance(); unset or
##                           1 means "still in phase 1")
##   state.boss_phase_turn   int, battle turn at which the current phase started
##   state.boss_summons      Array of summon records already applied this battle
##
## PHASE CHAIN CONTRACT:
##   phases[0].trigger_ratio == 1.0 (active from full HP); every later phase has
##   a strictly smaller trigger_ratio in (0, 1]. The active phase at a given HP
##   ratio is the highest-index phase whose trigger_ratio >= ratio.

# ============================================================================
# Mechanic / pattern / gate enums
# ============================================================================

const MECH_ENRAGE := "enrage"                ## 狂暴：威力+ 速度+ 防御-
const MECH_SUMMON := "summon"                ## 召唤：加入附加敌人
const MECH_TERRAIN_SHIFT := "terrain_shift"  ## 场地切换（只返回意图，不调 PetStatusSystem）
const MECH_SHIELD_GATE := "shield_gate"      ## 护盾门：知识竞答 / 特定元素 / 累计伤害
const MECH_PHASE_SKILL := "phase_skill"      ## 阶段专属技（引用 PetSkillCatalog move id）
const MECH_RETREAT := "retreat"              ## 撤退：低血量逃跑并带走奖励

const VALID_MECHANICS: Array = [
	MECH_ENRAGE, MECH_SUMMON, MECH_TERRAIN_SHIFT,
	MECH_SHIELD_GATE, MECH_PHASE_SKILL, MECH_RETREAT,
]

## Intent attack patterns. regular = deterministic turn cycle, random = injected
## RNG roll, combo = multi-hit finisher. Later phases use richer patterns.
const PATTERN_REGULAR := "regular"
const PATTERN_RANDOM := "random"
const PATTERN_COMBO := "combo"
const VALID_PATTERNS: Array = [PATTERN_REGULAR, PATTERN_RANDOM, PATTERN_COMBO]

## Shield gate break kinds.
const GATE_QUIZ := "quiz"        ## 答对阶段知识题（题库仍归 PetBattleEngine）
const GATE_ELEMENT := "element"  ## 需要克制元素队友的招式侵蚀
const GATE_DAMAGE := "damage"    ## 累计伤害阈值
const VALID_GATE_KINDS: Array = [GATE_QUIZ, GATE_ELEMENT, GATE_DAMAGE]

# ============================================================================
# Leaf-safe mirror tables (no load of the owning scripts — keep in sync by hand;
# self_check() validates every id below against these mirrors)
# ============================================================================

## Mirrors PetSkillCatalog.MOVES keys (read-only reference, see trap #4).
const CATALOG_MOVE_IDS: Array = [
	"pulse", "signature", "shelter", "resonance",
	"gale_cut", "feather_dive", "updraft", "triple_gust",
	"tide_lash", "spring_mend", "draining_wave", "mirror_veil",
	"stone_fang", "granite_wall", "earth_lock", "sun_fawn_blessing", "boulder_fall",
]

## Display names for the mirrored moves (intent labels).
const MOVE_NAMES: Dictionary = {
	"pulse": "回音弹", "signature": "专属技", "shelter": "守心", "resonance": "群岛共振",
	"gale_cut": "疾风斩", "feather_dive": "俯冲羽击", "updraft": "上升气流", "triple_gust": "三叠风环",
	"tide_lash": "浪击", "spring_mend": "春潮修复", "draining_wave": "汲浪", "mirror_veil": "镜湖障壁",
	"stone_fang": "岩牙", "granite_wall": "磐壁", "earth_lock": "缚地", "sun_fawn_blessing": "晴穗赐福",
	"boulder_fall": "崩岩坠",
}

## Mirrors PetStatusSystem.TERRAINS keys.
const TERRAIN_IDS: Array = ["grassy_terrain", "electric_terrain", "psychic_terrain", "misty_terrain"]

## Moves at or above this base power mark the intent as a telegraphed heavy.
const HEAVY_MOVE_POWER := 55.0

## Repeat-reward decay: scale = clamp(1 - 0.25 * max(1, clear_count), FLOOR, 1).
const REPEAT_STEP := 0.25
const REPEAT_FLOOR := 0.15

## Fixed seed for the internal fallback RNG so default-path behaviour is stable.
const DEFAULT_RNG_SEED := 20261224

const JSON_PATH := "res://data/boss_phases.json"

# ============================================================================
# Phase chains — embedded canonical table (mirrored to data/boss_phases.json;
# self_check() asserts the JSON stays in sync; runtime prefers JSON per boss and
# falls back to this table so the module can never serve empty data).
# ============================================================================

const PHASES: Dictionary = {
	# ---- SECTOR I BOSS · 赤焰三首兽 (divergence hydra, tide) -----------------
	"boss-nan-hydra": {
		"name": "赤焰三首兽",
		"phases": [
			{"trigger_ratio": 1.0, "name": "三首狂澜", "intro": "赤焰三首兽的三颗头颅同时昂起，峡谷里的梯度开始震荡！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["tide_lash", "draining_wave"]},
			{"trigger_ratio": 0.66, "name": "断首重生的低语", "intro": "被镇压的头颅没入火雾——它竟以杂音为食，断首重生！",
				"mechanics": ["summon", "phase_skill"], "intent_pattern": "random", "move_ids": ["tide_lash", "mirror_veil"],
				"summon": {"ids": ["mob-noise-slime", "mob-flat-wraith"], "limit": 1, "hint": "断首落入火雾，化作杂音首级参战"}},
			{"trigger_ratio": 0.33, "name": "梯度爆炸·狂炎", "intro": "三首齐齐吞噬失控的步长，火焰进入不可收敛的狂暴状态！",
				"mechanics": ["enrage", "phase_skill"], "intent_pattern": "combo", "move_ids": ["draining_wave"],
				"combo_hits": 3, "combo_power_mult": 0.62,
				"enrage": {"power_mult": 1.35, "speed_bonus": 4, "defense_mult": 0.8}},
		],
		"rewards": {"xp": 280, "shards": 110, "item": "stone_tide", "unlock_species": "tide"},
	},
	# ---- SECTOR II BOSS · 古木巨像 (blind architect, rock) -------------------
	"boss-blind-titan": {
		"name": "古木巨像",
		"phases": [
			{"trigger_ratio": 1.0, "name": "全连接铁壁", "intro": "古木巨像展开臃肿的全连接铁壁，参数如藤蔓般层层压下！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["stone_fang", "granite_wall"]},
			{"trigger_ratio": 0.66, "name": "磐壁囚笼·潮位之门", "intro": "铁壁合拢成磁场囚笼，唯有潮位之力能从低处侵蚀盾门！",
				"mechanics": ["shield_gate", "terrain_shift"], "intent_pattern": "random", "move_ids": ["stone_fang", "earth_lock"],
				"shield_gate": {"kind": "element", "element": "tide", "desc": "岩壁盾门受潮系招式侵蚀（潮克岩）"},
				"terrain": {"id": "electric_terrain", "note": "磁场铁壁"}},
			{"trigger_ratio": 0.33, "name": "巨像·野蛮生长", "intro": "巨像丢弃了多余的参数层，后场残影增殖——它以过量生长进入狂暴！",
				"mechanics": ["enrage", "summon", "phase_skill"], "intent_pattern": "combo", "move_ids": ["boulder_fall"],
				"combo_hits": 2, "combo_power_mult": 0.7,
				"summon": {"ids": ["mob-anchor-glitch"], "limit": 1, "hint": "巨像抖落重叠残影框，方糖怪般的冗余体入场"},
				"enrage": {"power_mult": 1.4, "speed_bonus": 3, "defense_mult": 0.85}},
		],
		"rewards": {"xp": 360, "shards": 145, "item": "stone_rock", "unlock_species": "shale"},
	},
	# ---- FINAL BOSS · 长夜领主 (entropy overlord, wind) ----------------------
	"boss-entropy-overlord": {
		"name": "长夜领主",
		"phases": [
			{"trigger_ratio": 1.0, "name": "长夜蔽星", "intro": "归潮庭深处的长夜领主睁开眼，积年的错误回响化作夜风！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["gale_cut", "feather_dive"]},
			{"trigger_ratio": 0.66, "name": "熵蚀回响·群影", "intro": "数据泄漏、梯度爆炸、灾难性遗忘——三段旧败亡回响应召成形！",
				"mechanics": ["summon", "terrain_shift"], "intent_pattern": "random", "move_ids": ["updraft", "mirror_veil"],
				"summon": {"ids": ["mob-forget-golem", "mob-vanish-wraith"], "limit": 2, "hint": "旧日败亡的回响实体入场"},
				"terrain": {"id": "psychic_terrain", "note": "扰心场域"}},
			{"trigger_ratio": 0.33, "name": "静默诅咒·终焉", "intro": "代码没报错，Loss 纹丝不动——领主织出静默诅咒，进入终焉狂暴！",
				"mechanics": ["shield_gate", "enrage", "phase_skill"], "intent_pattern": "combo", "move_ids": ["boulder_fall"],
				"combo_hits": 3, "combo_power_mult": 0.6,
				"shield_gate": {"kind": "quiz", "desc": "答对「静默 Bug 黄金定位」阶段题破盾"},
				"enrage": {"power_mult": 1.45, "speed_bonus": 5, "defense_mult": 0.75}},
		],
		"rewards": {"xp": 600, "shards": 240, "item": "max_elixir", "unlock_species": "astral-echo"},
	},
	# ---- 庇护所精英 · 晶背岩熊 (LR-OVERSHOOT, rock) -------------------------
	"sanctuary-elite-cavern": {
		"name": "晶背岩熊",
		"phases": [
			{"trigger_ratio": 1.0, "name": "晶背冲撞", "intro": "晶背岩熊驮着一背晶刺轰然逼近，步幅大得夸张！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["stone_fang"]},
			{"trigger_ratio": 0.5, "name": "过冲·狂性", "intro": "岩熊的冲撞步频彻底过冲，晶刺根根倒竖——它狂暴了！",
				"mechanics": ["enrage", "phase_skill"], "intent_pattern": "combo", "move_ids": ["boulder_fall"],
				"combo_hits": 2, "combo_power_mult": 0.68,
				"enrage": {"power_mult": 1.3, "speed_bonus": 3, "defense_mult": 0.85}},
		],
		"rewards": {"xp": 140, "shards": 55, "item": "potion_mid", "unlock_species": "cavern-spark"},
	},
	# ---- 庇护所精英 · 铃潮飞鳐 (ALIAS-VORTEX, tide) -------------------------
	"sanctuary-elite-grotto": {
		"name": "铃潮飞鳐",
		"phases": [
			{"trigger_ratio": 1.0, "name": "铃潮滑翔", "intro": "铃潮飞鳐拖着铃音尾迹掠进水帘，潮声里藏着假名！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["tide_lash", "draining_wave"]},
			{"trigger_ratio": 0.55, "name": "雾铃·隐身纱", "intro": "飞鳐振翅洒出薄雾，铃音错乱——雾隐场域张开！",
				"mechanics": ["terrain_shift", "phase_skill"], "intent_pattern": "random", "move_ids": ["tide_lash", "spring_mend"],
				"terrain": {"id": "misty_terrain", "note": "雾铃场域"}},
		],
		"rewards": {"xp": 170, "shards": 65, "item": "potion_mid", "unlock_species": "foam-fin"},
	},
	# ---- 庇护所精英 · 月镜灵狐 (CONTEXT-DRIFT, tide/mirror) ------------------
	"sanctuary-elite-illusion": {
		"name": "月镜灵狐",
		"phases": [
			{"trigger_ratio": 1.0, "name": "月镜惑心", "intro": "月镜灵狐踏水而来，镜面里映出的上下文已经开始漂移！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["tide_lash", "mirror_veil"]},
			{"trigger_ratio": 0.6, "name": "幻镜门", "intro": "灵狐身后竖起九面幻镜——答对镜题，方能看到真身！",
				"mechanics": ["shield_gate"], "intent_pattern": "random", "move_ids": ["mirror_veil", "draining_wave"],
				"shield_gate": {"kind": "quiz", "desc": "答对「上下文漂移」阶段题破镜"}},
			{"trigger_ratio": 0.3, "name": "狐火·退影", "intro": "灵狐的倒影开始淡化——它打算带着奖励从镜路溜走！",
				"mechanics": ["retreat", "phase_skill"], "intent_pattern": "regular", "move_ids": ["tide_lash"],
				"retreat": {"hp_threshold": 0.22, "note": "月镜灵狐试图带奖励遁入镜路"}},
		],
		"rewards": {"xp": 190, "shards": 75, "item": "ether", "unlock_species": "mist-kitsune"},
	},
	# ---- 庇护所精英 · 曜冠狮鹫 (ENTROPY-ECHO, wind) --------------------------
	# 注意：PetBattleEngine 已在 hp<=50% 时硬编码施加 sun_crest；本链 P2 触发线
	# 同为 0.5，接线时两者天然同拍，勿重复施加。
	"sanctuary-elite-ruins": {
		"name": "曜冠狮鹫",
		"phases": [
			{"trigger_ratio": 1.0, "name": "曜翼巡天", "intro": "曜冠狮鹫自星盘封印后俯冲，羽尖旋着熵的回声！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["feather_dive", "gale_cut"]},
			{"trigger_ratio": 0.5, "name": "曜冠增辉", "intro": "狮鹫的曜冠燃起赤金日冕——速度与威力同步攀升！",
				"mechanics": ["enrage", "phase_skill"], "intent_pattern": "random", "move_ids": ["feather_dive", "sun_fawn_blessing"],
				"enrage": {"power_mult": 1.25, "speed_bonus": 4, "defense_mult": 0.9}},
			{"trigger_ratio": 0.25, "name": "熵振·坠击", "intro": "狮鹫收翼蓄力，要把所有熵一次坠落！",
				"mechanics": ["phase_skill"], "intent_pattern": "combo", "move_ids": ["boulder_fall"],
				"combo_hits": 2, "combo_power_mult": 0.66},
		],
		"rewards": {"xp": 320, "shards": 130, "item": "pp_up", "unlock_species": "star-griffin"},
	},
	# ---- 庇护所精英 · 琥珀花冠兽 (AUG-DRIFT, tide/plant, isBoss in sanctuaries.json) ---
	"sanctuary-elite-greenhouse": {
		"name": "琥珀花冠兽",
		"phases": [
			{"trigger_ratio": 1.0, "name": "琥珀假寐", "intro": "琥珀花冠兽蜷在玻璃拱顶下假寐，花冠里蜜光流转！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["tide_lash", "sun_fawn_blessing"]},
			{"trigger_ratio": 0.5, "name": "琥珀封印·藤场", "intro": "花冠兽震碎睡意，青草地场与琥珀封印同时展开！",
				"mechanics": ["terrain_shift", "shield_gate"], "intent_pattern": "random", "move_ids": ["tide_lash", "spring_mend"],
				"terrain": {"id": "grassy_terrain", "note": "花冠地场"},
				"shield_gate": {"kind": "damage", "amount": 60, "desc": "琥珀封印需累计 60 伤害方可击碎"}},
		],
		"rewards": {"xp": 150, "shards": 60, "item": "candy_large", "unlock_species": "petal-sprite"},
	},
	# ---- 庇护所精英 · 星冕观测者 (TEMP-ENTROPY, wind, isBoss in sanctuaries.json) -----
	"sanctuary-elite-observatory": {
		"name": "星冕观测者",
		"phases": [
			{"trigger_ratio": 1.0, "name": "星轨均衡", "intro": "星冕观测者拨动黄铜星环，T=0.8 的均衡轨道锁定了你！",
				"mechanics": ["phase_skill"], "intent_pattern": "regular", "move_ids": ["gale_cut", "updraft"]},
			{"trigger_ratio": 0.6, "name": "星环悖论", "intro": "三重星环逆向旋转，镜卫残影自极光中剥离入场！",
				"mechanics": ["summon", "terrain_shift"], "intent_pattern": "random", "move_ids": ["feather_dive", "mirror_veil"],
				"summon": {"ids": ["mob-hallucination-drone"], "limit": 1, "hint": "星环悖论撕出一架错乱镜卫"},
				"terrain": {"id": "electric_terrain", "note": "星环磁轨"}},
			{"trigger_ratio": 0.3, "name": "高温·混沌发散", "intro": "观测者把温度拧到 T=1.8——采样全面发散，进入狂暴！",
				"mechanics": ["enrage", "phase_skill"], "intent_pattern": "combo", "move_ids": ["triple_gust"],
				"combo_hits": 3, "combo_power_mult": 0.58,
				"enrage": {"power_mult": 1.4, "speed_bonus": 5, "defense_mult": 0.75}},
		],
		"rewards": {"xp": 260, "shards": 105, "item": "candy_large", "unlock_species": "comet-owl"},
	},
	# --- END PHASES DATA ---
}

# ============================================================================
# Runtime table (JSON overlay on the embedded const; embedded keeps it total)
# ============================================================================

static var _table: Dictionary = {}
static var _table_loaded: bool = false
static var _fallback_rng: RandomNumberGenerator = null


static func _load_json_table() -> Dictionary:
	if not FileAccess.file_exists(JSON_PATH):
		return {}
	var f: FileAccess = FileAccess.open(JSON_PATH, FileAccess.READ)
	if f == null:
		return {}
	var text: String = f.get_as_text()
	f.close()
	var parsed: Variant = JSON.parse_string(text)
	if parsed is Dictionary:
		return parsed as Dictionary
	return {}


## Merged phase table: embedded PHASES as the safety net, boss_phases.json
## overriding/extending per boss. Never empty while PHASES has entries.
static func table() -> Dictionary:
	if not _table_loaded:
		_table_loaded = true
		var merged: Dictionary = PHASES.duplicate(true)
		var jt: Dictionary = _load_json_table()
		for k: Variant in jt.keys():
			merged[str(k)] = jt[k]
		_table = merged
	return _table


static func _entry(boss_id: String) -> Dictionary:
	var tab: Dictionary = table()
	if tab.has(boss_id):
		var e: Variant = tab[boss_id]
		if e is Dictionary:
			return e as Dictionary
	return {}


static func boss_ids() -> Array:
	var tab: Dictionary = table()
	var out: Array = []
	for k: Variant in tab.keys():
		out.append(str(k))
	out.sort()
	return out


static func has_phases(boss_id: String) -> bool:
	return not phases_for(boss_id).is_empty()


static func phase_count(boss_id: String) -> int:
	return phases_for(boss_id).size()


## The full phase chain for `boss_id` (Array, ordered by trigger_ratio desc),
## or [] for unknown ids so callers can branch without guarding.
static func phases_for(boss_id: String) -> Array:
	var entry: Dictionary = _entry(boss_id)
	if entry.is_empty():
		return []
	var ph: Variant = entry.get("phases", [])
	if ph is Array:
		return ph as Array
	return []


## 0-based phase lookup; {} when out of range.
static func phase_at(boss_id: String, zero_index: int) -> Dictionary:
	var phases: Array = phases_for(boss_id)
	if zero_index < 0 or zero_index >= phases.size():
		return {}
	var p: Variant = phases[zero_index]
	if p is Dictionary:
		return p as Dictionary
	return {}


# ============================================================================
# State readers (defensive: battle state may be partial)
# ============================================================================

static func _foe_id(state: Dictionary) -> String:
	var fv: Variant = state.get("foe", {})
	if fv is Dictionary:
		return str((fv as Dictionary).get("id", ""))
	return ""


static func _foe_power(state: Dictionary) -> float:
	var fv: Variant = state.get("foe", {})
	if fv is Dictionary:
		return float((fv as Dictionary).get("power", 10))
	return 10.0


static func foe_hp_ratio(state: Dictionary) -> float:
	var fv: Variant = state.get("foe", {})
	if not (fv is Dictionary):
		return 1.0
	var foe: Dictionary = fv as Dictionary
	var max_hp: float = maxf(1.0, float(foe.get("max", 1)))
	var hp: float = float(foe.get("hp", max_hp))
	var r: float = clampf(hp / max_hp, 0.0, 1.0)
	return r


static func _rng_or_default(rng: RandomNumberGenerator) -> RandomNumberGenerator:
	if rng != null:
		return rng
	if _fallback_rng == null:
		_fallback_rng = RandomNumberGenerator.new()
		_fallback_rng.seed = DEFAULT_RNG_SEED
	return _fallback_rng


## Deterministic per-(boss, phase, turn, HP-bucket) RNG for the no-injection
## path: replays of the same fight roll the same numbers, and the stream never
## drifts between battles the way a module-global generator would. Tests and the
## battle kernel should still inject their own seeded generator when they need
## cross-system reproducibility.
static func _battle_rng(
	boss_id: String,
	phase_index: int,
	turn: int,
	ratio: float,
	rng: RandomNumberGenerator
) -> RandomNumberGenerator:
	if rng != null:
		return rng
	var out: RandomNumberGenerator = RandomNumberGenerator.new()
	out.seed = hash("%s|%d|%d|%d" % [boss_id, phase_index, turn, int(ratio * 1000.0)])
	return out


# ============================================================================
# Phase resolution & advancement
# ============================================================================

## 1-based index (PetBattleEngine's `phase_index` convention) of the phase active
## at `hp_ratio`: the highest-index phase whose trigger_ratio >= ratio.
## -1 for unknown bosses.
static func current_phase_index(boss_id: String, hp_ratio: float) -> int:
	var phases: Array = phases_for(boss_id)
	if phases.is_empty():
		return -1
	var idx: int = 0
	var r: float = clampf(hp_ratio, 0.0, 1.0)
	for i: int in range(phases.size()):
		var ph: Dictionary = phases[i] as Dictionary
		if r <= float(ph.get("trigger_ratio", 0.0)):
			idx = i
		else:
			break
	return idx + 1


## Phase active at `hp_ratio`, decorated with `phase_index` (1-based, matches
## PetBattleEngine's convention), `zero_index` and `boss_id`. {} if unknown.
static func current_phase(boss_id: String, hp_ratio: float) -> Dictionary:
	var idx1: int = current_phase_index(boss_id, hp_ratio)
	if idx1 < 1:
		return {}
	var out: Dictionary = phase_at(boss_id, idx1 - 1).duplicate(true)
	if out.is_empty():
		return {}
	out["phase_index"] = idx1
	out["zero_index"] = idx1 - 1
	out["boss_id"] = boss_id
	return out


## True when the foe's HP has crossed into a phase newer than the one the caller
## last recorded via `state.boss_phase_index` (1-based; unset/1 = phase 1).
## The foe must be alive; unknown bosses never advance. Pure: mutates nothing.
static func should_advance(state: Dictionary) -> bool:
	var boss_id: String = _foe_id(state)
	if not has_phases(boss_id):
		return false
	var fv: Variant = state.get("foe", {})
	if fv is Dictionary and float((fv as Dictionary).get("hp", 1.0)) <= 0.0:
		return false
	var derived: int = current_phase_index(boss_id, foe_hp_ratio(state))
	var recorded: int = int(state.get("boss_phase_index", 1))
	return derived > recorded


## Resolves a phase transition. Returns:
##   {advanced: bool, from_phase: int, to_phase: int,   # 1-based phase indices
##    events: Array, phase: Dictionary}
## `events` lists what the new phase does (intro/enrage/summon/terrain_shift/
## shield_gate/phase_skill/retreat). Pure: the caller applies the transition by
## writing `state.boss_phase_index = to_phase` and `state.boss_phase_turn = turn`.
static func advance(state: Dictionary) -> Dictionary:
	var boss_id: String = _foe_id(state)
	var from_i: int = int(state.get("boss_phase_index", 1))
	if not has_phases(boss_id):
		return {"advanced": false, "from_phase": from_i, "to_phase": from_i, "events": [], "phase": {}}
	var fv: Variant = state.get("foe", {})
	if fv is Dictionary and float((fv as Dictionary).get("hp", 1.0)) <= 0.0:
		return {"advanced": false, "from_phase": from_i, "to_phase": from_i, "events": [], "phase": {}}
	var derived: int = current_phase_index(boss_id, foe_hp_ratio(state))
	if derived <= from_i:
		return {"advanced": false, "from_phase": from_i, "to_phase": from_i, "events": [], "phase": {}}
	var phase: Dictionary = current_phase(boss_id, foe_hp_ratio(state))
	return {
		"advanced": true,
		"from_phase": from_i,
		"to_phase": derived,
		"events": _events_for_phase(phase),
		"phase": phase,
	}


## Ordered event list describing everything a freshly entered phase kicks off.
static func _events_for_phase(phase: Dictionary) -> Array:
	var events: Array = []
	events.append({
		"type": "intro",
		"phase_index": int(phase.get("phase_index", 0)),
		"phase_name": str(phase.get("name", "")),
		"text": str(phase.get("intro", "")),
	})
	var mechanics: Array = phase.get("mechanics", []) as Array
	if mechanics.has(MECH_ENRAGE):
		var en_ev: Dictionary = {"type": MECH_ENRAGE}
		en_ev.merge(phase.get("enrage", {}) as Dictionary, true)
		events.append(en_ev)
	if mechanics.has(MECH_SUMMON):
		var sm: Dictionary = phase.get("summon", {}) as Dictionary
		events.append({"type": MECH_SUMMON, "ids": sm.get("ids", []), "limit": int(sm.get("limit", 1)), "hint": str(sm.get("hint", ""))})
	if mechanics.has(MECH_TERRAIN_SHIFT):
		var tr: Dictionary = phase.get("terrain", {}) as Dictionary
		events.append({"type": MECH_TERRAIN_SHIFT, "terrain_id": str(tr.get("id", "")), "note": str(tr.get("note", ""))})
	if mechanics.has(MECH_SHIELD_GATE):
		var gate_ev: Dictionary = {"type": MECH_SHIELD_GATE}
		gate_ev.merge(phase.get("shield_gate", {}) as Dictionary, true)
		events.append(gate_ev)
	if mechanics.has(MECH_PHASE_SKILL):
		events.append({"type": MECH_PHASE_SKILL, "move_ids": phase.get("move_ids", [])})
	if mechanics.has(MECH_RETREAT):
		var rt_ev: Dictionary = {"type": MECH_RETREAT}
		rt_ev.merge(phase.get("retreat", {}) as Dictionary, true)
		events.append(rt_ev)
	return events


## What it takes to break/clear this phase, for UI objective display. Always
## non-empty. With `boss_id` + `phase_index` (1-based, as returned by
## current_phase_index) the progression condition names the next trigger line;
## without them a generic damage condition is used.
static func phase_break_conditions(phase: Dictionary, boss_id: String = "", phase_index: int = -1) -> Array:
	var conds: Array = []
	var mechanics: Array = phase.get("mechanics", []) as Array
	if mechanics.has(MECH_SHIELD_GATE):
		var gate: Dictionary = phase.get("shield_gate", {}) as Dictionary
		var kind: String = str(gate.get("kind", GATE_QUIZ))
		if kind == GATE_ELEMENT:
			conds.append({"kind": GATE_ELEMENT, "element": str(gate.get("element", "")), "desc": str(gate.get("desc", "以特定元素招式破盾"))})
		elif kind == GATE_DAMAGE:
			conds.append({"kind": GATE_DAMAGE, "amount": int(gate.get("amount", 50)), "desc": str(gate.get("desc", "累计伤害击碎护盾"))})
		else:
			conds.append({"kind": GATE_QUIZ, "desc": str(gate.get("desc", "答对阶段知识题破盾"))})
	elif mechanics.has(MECH_RETREAT):
		var rt: Dictionary = phase.get("retreat", {}) as Dictionary
		conds.append({"kind": "intercept", "ratio": float(rt.get("hp_threshold", 0.2)), "desc": "在它跌破撤退线前击倒，或先手拦截撤退"})
	if boss_id != "" and phase_index >= 1:
		var phases: Array = phases_for(boss_id)
		if phase_index < phases.size():
			var nxt: Dictionary = phases[phase_index] as Dictionary
			var nr: float = float(nxt.get("trigger_ratio", 0.0))
			conds.append({"kind": "hp_threshold", "ratio": nr, "desc": "将生命压到 %.0f%% 触发下一阶段" % (nr * 100.0)})
		else:
			conds.append({"kind": "defeat", "ratio": 0.0, "desc": "击倒该 BOSS，赢取首杀奖励"})
	else:
		conds.append({"kind": "damage", "amount": 0, "desc": "削减本阶段生命直至破境"})
	return conds


# ============================================================================
# Per-phase enemy intents
# ============================================================================

static func _move_power(move_id: String) -> float:
	# Mirrored power table (PetSkillCatalog.MOVES) — kept local to stay a leaf.
	var powers: Dictionary = {
		"pulse": 24.0, "signature": 34.0, "shelter": 0.0, "resonance": 58.0,
		"gale_cut": 32.0, "feather_dive": 42.0, "updraft": 0.0, "triple_gust": 18.0,
		"tide_lash": 30.0, "spring_mend": 0.0, "draining_wave": 28.0, "mirror_veil": 0.0,
		"stone_fang": 31.0, "granite_wall": 0.0, "earth_lock": 0.0, "sun_fawn_blessing": 0.0,
		"boulder_fall": 62.0,
	}
	return float(powers.get(move_id, 24.0))


static func _move_name(move_id: String) -> String:
	return str(MOVE_NAMES.get(move_id, move_id))


## The enemy's intent for one turn of one phase — strictly richer than the
## legacy `turn % 3` rule:
##   * retreat phases turn into a flee beat below `retreat.hp_threshold`;
##   * terrain_shift phases redraw the field on the phase's first turn;
##   * summon phases call in reinforcements on the phase's second turn;
##   * pattern `regular` cycles moves deterministically, `random` rolls through
##     the injected RNG, `combo` unleashes a telegraphed multi-hit finisher;
##   * enrage phases multiply power and expose speed/defense deltas.
## Returns {name, move_id, move_name, power, mechanic, target, hits, heavy,
##          warning, ...}; `mechanic` is one of VALID_MECHANICS or "attack".
static func phase_intent(
	boss_id: String,
	phase_index: int,
	turn: int,
	state: Dictionary,
	rng: RandomNumberGenerator = null
) -> Dictionary:
	var phases: Array = phases_for(boss_id)
	if phases.is_empty():
		return {"name": "攻击", "move_id": "", "move_name": "", "power": 0.0,
			"mechanic": "attack", "target": "active_pet", "hits": 1, "heavy": false, "warning": ""}
	var idx: int = clampi(phase_index - 1, 0, phases.size() - 1)
	# Duplicate before decorating: `phases` aliases the const table.
	var phase: Dictionary = (phases[idx] as Dictionary).duplicate(true)
	phase["phase_index"] = idx + 1
	var mechanics: Array = phase.get("mechanics", []) as Array
	var ratio: float = foe_hp_ratio(state)
	var rnd: RandomNumberGenerator = _battle_rng(boss_id, phase_index, turn, ratio, rng)
	var phase_start: int = int(state.get("boss_phase_turn", 0))
	var dt: int = maxi(1, turn)
	if phase_start > 0:
		dt = maxi(1, turn - phase_start + 1)

	# 1) Retreat beat: below the threshold the boss tries to flee with the loot.
	if mechanics.has(MECH_RETREAT) and ratio > 0.0:
		var rt: Dictionary = phase.get("retreat", {}) as Dictionary
		if ratio <= float(rt.get("hp_threshold", 0.2)):
			var r_intent: Dictionary = {
				"name": "退影", "move_id": "", "move_name": "", "power": 0.0,
				"mechanic": MECH_RETREAT, "target": "flee", "hits": 0, "heavy": false,
				"hp_ratio": ratio, "boss_id": boss_id, "boss_name": str(_entry(boss_id).get("name", boss_id)),
				"phase_index": idx + 1,
			}
			r_intent["warning"] = warning_for(r_intent)
			return r_intent

	# 2) Terrain shift on the phase's first turn (intent data only — the wiring
	#    side feeds terrain_id into PetStatusSystem.apply_terrain).
	if mechanics.has(MECH_TERRAIN_SHIFT) and dt == 1:
		var tr: Dictionary = phase.get("terrain", {}) as Dictionary
		var t_intent: Dictionary = {
			"name": str(tr.get("note", "场地切换")), "move_id": "", "move_name": "", "power": 0.0,
			"mechanic": MECH_TERRAIN_SHIFT, "target": "field", "hits": 0, "heavy": false,
			"terrain_id": str(tr.get("id", "")), "hp_ratio": ratio,
			"boss_id": boss_id, "boss_name": str(_entry(boss_id).get("name", boss_id)),
			"phase_index": idx + 1,
		}
		t_intent["warning"] = warning_for(t_intent)
		return t_intent

	# 3) Summon beat on the phase's second turn (suggestion only; the caller
	#    writes the returned records into state.boss_summons / the battlefield).
	if mechanics.has(MECH_SUMMON) and dt == 2:
		var s: Dictionary = _summon_for_phase(state, boss_id, phase, rnd)
		if bool(s.get("should_summon", false)):
			var s_intent: Dictionary = {
				"name": "召唤援护", "move_id": "", "move_name": "", "power": 0.0,
				"mechanic": MECH_SUMMON, "target": "field", "hits": 0, "heavy": false,
				"summons": s.get("summons", []), "hp_ratio": ratio,
				"boss_id": boss_id, "boss_name": str(_entry(boss_id).get("name", boss_id)),
				"phase_index": idx + 1,
			}
			s_intent["warning"] = warning_for(s_intent)
			return s_intent

	# 4) Ordinary attack, pattern-driven.
	var move_ids: Array = phase.get("move_ids", []) as Array
	if move_ids.is_empty():
		move_ids = ["pulse"]
	var n: int = move_ids.size()
	var pattern: String = str(phase.get("intent_pattern", PATTERN_REGULAR))
	var pick: int = 0
	var power_mult: float = 1.0
	var hits: int = 1
	var heavy: bool = false
	if pattern == PATTERN_RANDOM:
		pick = int(rnd.randf() * float(n)) % n
		power_mult = rnd.randf_range(0.9, 1.15)
	elif pattern == PATTERN_COMBO:
		pick = n - 1
		hits = maxi(1, int(phase.get("combo_hits", 3)))
		power_mult = float(phase.get("combo_power_mult", 0.6))
		heavy = true
	else:
		pick = (maxi(1, turn) - 1) % n
	var move_id: String = str(move_ids[pick])
	var power: float = _foe_power(state) * power_mult
	if mechanics.has(MECH_ENRAGE):
		power *= float((phase.get("enrage", {}) as Dictionary).get("power_mult", 1.3))
	if _move_power(move_id) >= HEAVY_MOVE_POWER:
		heavy = true
		power *= 1.35
	var mechanic: String = "attack"
	if mechanics.has(MECH_ENRAGE):
		mechanic = MECH_ENRAGE
	elif mechanics.has(MECH_PHASE_SKILL):
		mechanic = MECH_PHASE_SKILL
	var intent: Dictionary = {
		"name": _move_name(move_id), "move_id": move_id, "move_name": _move_name(move_id),
		"power": power, "mechanic": mechanic, "target": "active_pet",
		"hits": hits, "heavy": heavy, "pattern": pattern, "phase_index": idx + 1,
		"hp_ratio": ratio, "boss_id": boss_id,
		"boss_name": str(_entry(boss_id).get("name", boss_id)),
	}
	if mechanics.has(MECH_ENRAGE):
		var en: Dictionary = phase.get("enrage", {}) as Dictionary
		intent["speed_bonus"] = int(en.get("speed_bonus", 0))
		intent["defense_mult"] = float(en.get("defense_mult", 1.0))
	intent["warning"] = warning_for(intent)
	return intent


## Skyvale pre-big-move telegraph, derived from an intent dict.
static func warning_for(intent: Dictionary) -> String:
	var mech: String = str(intent.get("mechanic", "attack"))
	var boss_name: String = str(intent.get("boss_name", ""))
	if boss_name == "":
		boss_name = str(intent.get("name", "它"))
	if mech == MECH_RETREAT:
		return "%s 的倒影开始淡化——它要带着奖励逃走了，快拦下！" % boss_name
	if mech == MECH_SUMMON:
		return "%s 吟唱起召唤密文，援军即将入场！" % boss_name
	if mech == MECH_TERRAIN_SHIFT:
		return "%s 正在改写场地规则，接下来的招式会借场地之力！" % boss_name
	if mech == MECH_ENRAGE:
		return "⚠ %s 进入狂暴状态，攻击威力大涨而防御松动——抓紧破绽！" % boss_name
	if bool(intent.get("heavy", false)):
		return "⚠ %s 蓄力放大招「%s」，准备好迎接重击！" % [boss_name, str(intent.get("name", ""))]
	return ""


# ============================================================================
# Summon &附加敌人 (suggestions only — this module never mutates battle state)
# ============================================================================

## Enemy ids this phase may call in (from its `summon.ids` payload).
static func summoned_ids(phase: Dictionary) -> Array:
	var sm: Dictionary = phase.get("summon", {}) as Dictionary
	var ids: Variant = sm.get("ids", [])
	if ids is Array:
		return ids as Array
	return []


## Maximum number of summons this phase may contribute over the whole battle.
static func summon_limit(phase: Dictionary) -> int:
	var sm: Dictionary = phase.get("summon", {}) as Dictionary
	return maxi(0, int(sm.get("limit", 1)))


## Phase-agnostic summon resolution against an explicit phase dict. Reads the
## caller's `state.boss_summons` list to honour the phase limit; returns
## {should_summon: bool, summons: [{id, hint, source_boss, phase_index}], reason}.
static func _summon_for_phase(
	state: Dictionary,
	boss_id: String,
	phase: Dictionary,
	rnd: RandomNumberGenerator
) -> Dictionary:
	var mechanics: Array = phase.get("mechanics", []) as Array
	if not mechanics.has(MECH_SUMMON):
		return {"should_summon": false, "summons": [], "reason": "phase_no_summon"}
	var limit: int = summon_limit(phase)
	var used_v: Variant = state.get("boss_summons", [])
	var used: Array = []
	if used_v is Array:
		used = used_v as Array
	if used.size() >= limit:
		return {"should_summon": false, "summons": [], "reason": "limit_reached"}
	var ids: Array = summoned_ids(phase)
	if ids.is_empty():
		return {"should_summon": false, "summons": [], "reason": "no_ids"}
	var pick: String = str(ids[0])
	if ids.size() > 1:
		pick = str(ids[int(rnd.randf() * float(ids.size())) % ids.size()])
	var rec: Dictionary = {
		"id": pick,
		"hint": str((phase.get("summon", {}) as Dictionary).get("hint", "")),
		"source_boss": boss_id,
		"phase_index": int(phase.get("phase_index", 0)),
	}
	return {"should_summon": true, "summons": [rec], "reason": "ok"}


## Public summon entry: resolves the phase from the foe's current HP ratio, then
## applies the phase limit. Returns the same shape as `_summon_for_phase`.
static func apply_summon(state: Dictionary, boss_id: String, rng: RandomNumberGenerator = null) -> Dictionary:
	if not has_phases(boss_id):
		return {"should_summon": false, "summons": [], "reason": "no_phases"}
	var idx: int = current_phase_index(boss_id, foe_hp_ratio(state))
	if idx < 1:
		return {"should_summon": false, "summons": [], "reason": "no_phase"}
	var phase: Dictionary = current_phase(boss_id, foe_hp_ratio(state))
	return _summon_for_phase(state, boss_id, phase, _rng_or_default(rng))


# ============================================================================
# Rewards (first clear vs anti-farm repeat decay)
# ============================================================================

## One-time clear payout: {boss, xp, shards, item, unlock_species}.
static func first_clear_reward(boss_id: String) -> Dictionary:
	var entry: Dictionary = _entry(boss_id)
	var rw: Dictionary = entry.get("rewards", {}) as Dictionary
	return {
		"boss": boss_id,
		"xp": int(rw.get("xp", 0)),
		"shards": int(rw.get("shards", 0)),
		"item": str(rw.get("item", "")),
		"unlock_species": str(rw.get("unlock_species", "")),
	}


## Repeat-clear payout, decayed to stop farming:
##   scale = clamp(1 - REPEAT_STEP * max(1, clear_count), REPEAT_FLOOR, 1)
## `clear_count` is how many times this boss was already beaten (0 still pays the
## decayed rate — even the second overall clear is discounted). Items and
## species unlocks are first-clear exclusive and never repeat.
static func repeat_reward(boss_id: String, clear_count: int) -> Dictionary:
	var first: Dictionary = first_clear_reward(boss_id)
	var n: int = maxi(1, clear_count)
	var scale: float = clampf(1.0 - REPEAT_STEP * float(n), REPEAT_FLOOR, 1.0)
	return {
		"boss": boss_id,
		"xp": int(round(float(first.get("xp", 0)) * scale)),
		"shards": int(round(float(first.get("shards", 0)) * scale)),
		"item": "",
		"unlock_species": "",
		"scale": scale,
	}


# ============================================================================
# Self check
# ============================================================================

## Full data + behaviour audit. Covers: >=2 phases per boss, strictly decreasing
## trigger ratios, legal mechanic/pattern/gate/terrain/move enums, non-empty and
## sane payloads for every mechanic, non-empty break conditions, first-clear
## reward strictly above every repeat reward, RNG-injected intent reproducibility
## (two same-seed generators must agree), and JSON/embedded table consistency.
## Returns {passed: bool, checks: int, boss_count: int, phase_total: int,
##          failures: Array[String]}.
static func self_check() -> Dictionary:
	var failures: Array[String] = []
	var checks: int = 0
	var tab: Dictionary = table()
	checks += 1
	if tab.is_empty():
		failures.append("phase table is empty")
	var boss_total: int = 0
	var phase_total: int = 0
	for boss_v: Variant in tab.keys():
		var boss_id: String = str(boss_v)
		var entry: Dictionary = _entry(boss_id)
		boss_total += 1
		var phases: Array = phases_for(boss_id)
		phase_total += phases.size()
		checks += 1
		if phases.size() < 2:
			failures.append("%s: needs at least 2 phases" % boss_id)
		var prev_ratio: float = 1.0
		var pi: int = 0
		for ph_v: Variant in phases:
			pi += 1
			var ph: Dictionary = ph_v as Dictionary
			var ratio: float = float(ph.get("trigger_ratio", 0.0))
			checks += 1
			if pi == 1:
				if absf(ratio - 1.0) > 0.001:
					failures.append("%s P%d: first trigger_ratio must be 1.0" % [boss_id, pi])
			else:
				if ratio >= prev_ratio:
					failures.append("%s P%d: trigger_ratio not strictly decreasing" % [boss_id, pi])
				if ratio <= 0.0 or ratio > 1.0:
					failures.append("%s P%d: trigger_ratio out of (0,1]" % [boss_id, pi])
			prev_ratio = ratio
			var mechs: Array = ph.get("mechanics", []) as Array
			checks += 1
			if mechs.is_empty():
				failures.append("%s P%d: empty mechanics" % [boss_id, pi])
			for m_v: Variant in mechs:
				checks += 1
				if not VALID_MECHANICS.has(str(m_v)):
					failures.append("%s P%d: illegal mechanic %s" % [boss_id, pi, str(m_v)])
			checks += 1
			if not VALID_PATTERNS.has(str(ph.get("intent_pattern", PATTERN_REGULAR))):
				failures.append("%s P%d: illegal intent_pattern" % [boss_id, pi])
			for mv_v: Variant in (ph.get("move_ids", []) as Array):
				checks += 1
				if not CATALOG_MOVE_IDS.has(str(mv_v)):
					failures.append("%s P%d: unknown move id %s" % [boss_id, pi, str(mv_v)])
			if mechs.has(MECH_TERRAIN_SHIFT):
				checks += 1
				var tid: String = str((ph.get("terrain", {}) as Dictionary).get("id", ""))
				if not TERRAIN_IDS.has(tid):
					failures.append("%s P%d: unknown terrain id %s" % [boss_id, pi, tid])
			if mechs.has(MECH_SUMMON):
				checks += 1
				var sm: Dictionary = ph.get("summon", {}) as Dictionary
				var sids: Array = sm.get("ids", []) as Array
				if sids.is_empty() or int(sm.get("limit", 0)) < 1:
					failures.append("%s P%d: bad summon payload" % [boss_id, pi])
			if mechs.has(MECH_RETREAT):
				checks += 1
				var th: float = float((ph.get("retreat", {}) as Dictionary).get("hp_threshold", 0.0))
				if th <= 0.0 or th >= 1.0:
					failures.append("%s P%d: retreat threshold out of (0,1)" % [boss_id, pi])
			if mechs.has(MECH_SHIELD_GATE):
				checks += 1
				if not VALID_GATE_KINDS.has(str((ph.get("shield_gate", {}) as Dictionary).get("kind", ""))):
					failures.append("%s P%d: illegal shield_gate kind" % [boss_id, pi])
			checks += 1
			if phase_break_conditions(ph, boss_id, pi).is_empty():
				failures.append("%s P%d: break conditions empty" % [boss_id, pi])
		var rw: Dictionary = entry.get("rewards", {}) as Dictionary
		checks += 1
		if int(rw.get("xp", 0)) <= 0 or int(rw.get("shards", 0)) <= 0:
			failures.append("%s: rewards missing" % boss_id)
		var first: Dictionary = first_clear_reward(boss_id)
		for cnt: int in range(1, 6):
			checks += 1
			var rep: Dictionary = repeat_reward(boss_id, cnt)
			if int(rep.get("xp", 0)) >= int(first.get("xp", 0)) or int(rep.get("shards", 0)) >= int(first.get("shards", 0)):
				failures.append("%s: repeat reward #%d not lower than first clear" % [boss_id, cnt])
		# Intent reproducibility: two same-seed generators must agree exactly.
		var rng_a: RandomNumberGenerator = RandomNumberGenerator.new()
		rng_a.seed = DEFAULT_RNG_SEED
		var rng_b: RandomNumberGenerator = RandomNumberGenerator.new()
		rng_b.seed = DEFAULT_RNG_SEED
		var st: Dictionary = {"foe": {"id": boss_id, "hp": 100, "max": 200, "power": 12}}
		for pidx: int in range(1, phases.size() + 1):
			for t: int in range(1, 7):
				checks += 1
				var ia: Dictionary = phase_intent(boss_id, pidx, t, st, rng_a)
				var ib: Dictionary = phase_intent(boss_id, pidx, t, st, rng_b)
				if str(ia.get("move_id", "")) != str(ib.get("move_id", "")) \
						or not is_equal_approx(float(ia.get("power", 0.0)), float(ib.get("power", 0.0))):
					failures.append("%s: intent not reproducible (P%d T%d)" % [boss_id, pidx, t])
	# Advancement smoke test on the first boss of the table.
	if not tab.is_empty():
		var probe_boss: String = str(tab.keys()[0])
		var st_mid: Dictionary = {"foe": {"id": probe_boss, "hp": 50, "max": 200, "power": 12}}
		checks += 1
		if not should_advance(st_mid):
			failures.append("%s: should_advance false at 25%% HP" % probe_boss)
		checks += 1
		var adv: Dictionary = advance(st_mid)
		if not bool(adv.get("advanced", false)) or (adv.get("events", []) as Array).is_empty():
			failures.append("%s: advance produced no transition/events" % probe_boss)
	# JSON mirror consistency.
	checks += 1
	var json_tab: Dictionary = _load_json_table()
	if json_tab.is_empty():
		failures.append("boss_phases.json missing or unparsable")
	else:
		checks += 1
		if json_tab.keys().size() != tab.keys().size():
			failures.append("json boss count %d != table %d" % [json_tab.keys().size(), tab.keys().size()])
		for boss_v2: Variant in tab.keys():
			var boss_id2: String = str(boss_v2)
			checks += 1
			if not json_tab.has(boss_id2):
				failures.append("json missing boss %s" % boss_id2)
				continue
			var je: Dictionary = json_tab[boss_id2] as Dictionary
			var jp: Array = je.get("phases", []) as Array
			var tp: Array = phases_for(boss_id2)
			if jp.size() != tp.size():
				failures.append("json phase count mismatch %s" % boss_id2)
				continue
			for i: int in range(tp.size()):
				checks += 1
				var jph: Dictionary = jp[i] as Dictionary
				var tph: Dictionary = tp[i] as Dictionary
				if not is_equal_approx(float(jph.get("trigger_ratio", -1.0)), float(tph.get("trigger_ratio", -2.0))):
					failures.append("json ratio mismatch %s#%d" % [boss_id2, i])
				if str(jph.get("name", "")) != str(tph.get("name", "")):
					failures.append("json name mismatch %s#%d" % [boss_id2, i])
				var jm: Array = jph.get("mechanics", []) as Array
				var tm: Array = tph.get("mechanics", []) as Array
				if jm.size() != tm.size():
					failures.append("json mechanics mismatch %s#%d" % [boss_id2, i])
			checks += 1
			var jr: Dictionary = je.get("rewards", {}) as Dictionary
			var trw: Dictionary = (entry_of(tab, boss_id2)).get("rewards", {}) as Dictionary
			if int(jr.get("xp", -1)) != int(trw.get("xp", -2)) or int(jr.get("shards", -1)) != int(trw.get("shards", -2)):
				failures.append("json rewards mismatch %s" % boss_id2)
	return {
		"passed": failures.is_empty(),
		"checks": checks,
		"boss_count": boss_total,
		"phase_total": phase_total,
		"failures": failures,
	}


static func entry_of(tab: Dictionary, boss_id: String) -> Dictionary:
	if tab.has(boss_id):
		var e: Variant = tab[boss_id]
		if e is Dictionary:
			return e as Dictionary
	return {}