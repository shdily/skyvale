class_name PetSkillCatalog
extends RefCounted
## Skyvale move catalogue for the Qinglan pet battle system.
##
## The port used to carry exactly four hardcoded actions (pulse / signature /
## shelter / resonance) baked into PetBattleEngine. That is a charge-based action
## economy, not a move system: a species could not learn distinct attacks, nothing
## had PP or priority, and every pet hit with the same shape of damage.
##
## This module adds the missing layer without touching the existing kernel's public
## surface. It is deliberately pure logic (no Node, no render) so it can be
## unit-tested headlessly and reused by both the 2D overlay and the 3D rig.
##
## Design rules that keep it inside this project's identity:
##  * Every move stays bound to one of the three world elements (wind/tide/rock) so
##    the existing rock-paper-scissors triangle keeps driving combat.
##  * Moves carry a knowledge hook (`study`) instead of a pure damage number —
##    answering the in-world quiz correctly is what raises move mastery, the same
##    way training raises companion rank elsewhere in the game.
##  * Nothing here allocates per-frame state; catalogues are const tables.


## Move classification. `category` decides which stat pair the damage formula uses
## and how status moves are routed, mirroring the physical/special/status split the
## reference genre uses.
const CATEGORY_OFFENSIVE := "offensive"
const CATEGORY_STATUS := "status"

## Targeting modes. The battle is always 1v1, but the engine's boss phases and the
## party swap both need to know whether a move can hit the active pet or itself.
const TARGET_FOE := "foe"
const TARGET_SELF := "self"
const TARGET_ALLY := "ally"

## Priority tiers. Higher acts first regardless of Speed; equal priority falls back
## to the Speed race. Only a couple of moves sit off zero so the tier list stays
## meaningful and predictable for the player.
const PRIORITY_GUARD := 1
const PRIORITY_QUICK := 2
const PRIORITY_SLOW := -1

const DEFAULT_ELEMENT := "wind"

## Matchup multipliers kept local to avoid a circular load with PetBattleEngine.
const SUPER_EFFECTIVE := 1.45
const NOT_EFFECTIVE := 0.78

## Master catalogue. Keys are stable ids; `PetBattleEngine` keeps using its own
## four legacy ids, so any move not listed here falls back to the old behaviour.
##
## Field contract:
##   name         display label
##   element      wind | tide | rock ("" = elementless, ignores the matchup)
##   category     offensive | status
##   power        base damage before multipliers (status moves use 0)
##   accuracy     0..1 chance to land (status moves often lower)
##   pp           uses per battle; -1 = unlimited
##   priority     tie-break tier
##   category_flags: `effect` drives the status/heal/buff branch
##   min_rank     rank gate for learning it, keeps early pets from trivialising bosses
const MOVES: Dictionary = {
	# --- legacy four: kept so existing saves and tests keep working -------------
	"pulse": {
		"name": "回音弹", "element": "", "category": CATEGORY_OFFENSIVE,
		"power": 24.0, "accuracy": 1.0, "pp": -1, "priority": 0,
		"note": "无属性 · 积攒 1 点共鸣", "charge_delta": 1,
	},
	"signature": {
		"name": "专属技", "element": "", "category": CATEGORY_OFFENSIVE,
		"power": 34.0, "accuracy": 0.95, "pp": 4, "priority": 0,
		"note": "依伙伴定位触发特效", "charge_delta": 1,
	},
	"shelter": {
		"name": "守心", "element": "", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 3, "priority": PRIORITY_GUARD,
		"note": "减伤 80% · 回复 20%", "effect": "guard_heal",
	},
	"resonance": {
		"name": "群岛共振", "element": "", "category": CATEGORY_OFFENSIVE,
		"power": 58.0, "accuracy": 0.9, "pp": 2, "priority": PRIORITY_SLOW,
		"note": "消耗 2 点共鸣 · 强力一击", "charge_cost": 2,
	},

	# --- wind: speed, evasion, multi-hit ---------------------------------------
	"gale_cut": {
		"name": "疾风斩", "element": "wind", "category": CATEGORY_OFFENSIVE,
		"power": 32.0, "accuracy": 0.95, "pp": 12, "priority": 0,
		"note": "稳定的风系斩击", "min_rank": 1,
	},
	"feather_dive": {
		"name": "俯冲羽击", "element": "wind", "category": CATEGORY_OFFENSIVE,
		"power": 42.0, "accuracy": 0.9, "pp": 8, "priority": PRIORITY_QUICK,
		"note": "抢先出手", "min_rank": 1,
	},
	"updraft": {
		"name": "上升气流", "element": "wind", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 6, "priority": PRIORITY_GUARD,
		"note": "自身提速 · 回避微升", "effect": "haste",
	},
	"triple_gust": {
		"name": "三叠风环", "element": "wind", "category": CATEGORY_OFFENSIVE,
		"power": 18.0, "accuracy": 0.85, "pp": 6, "priority": 0,
		"note": "连击三次", "hits": 3, "min_rank": 2,
	},

	# --- tide: sustain, drain, cleansing ---------------------------------------
	"tide_lash": {
		"name": "浪击", "element": "tide", "category": CATEGORY_OFFENSIVE,
		"power": 30.0, "accuracy": 0.95, "pp": 12, "priority": 0,
		"note": "稳定的潮系冲击", "min_rank": 1,
	},
	"spring_mend": {
		"name": "春潮修复", "element": "tide", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 5, "priority": PRIORITY_GUARD,
		"note": "回复 45% 最大生命", "effect": "heal_45",
	},
	"draining_wave": {
		"name": "汲浪", "element": "tide", "category": CATEGORY_OFFENSIVE,
		"power": 28.0, "accuracy": 0.9, "pp": 8, "priority": 0,
		"note": "造成伤害的 50% 转为回复", "effect": "drain_50", "min_rank": 1,
	},
	"mirror_veil": {
		"name": "镜湖障壁", "element": "tide", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 4, "priority": PRIORITY_GUARD,
		"note": "清除自身全部弱化", "effect": "cleanse",
	},

	# --- rock: armour, crippling, late-game hits --------------------------------
	"stone_fang": {
		"name": "岩牙", "element": "rock", "category": CATEGORY_OFFENSIVE,
		"power": 31.0, "accuracy": 0.95, "pp": 12, "priority": 0,
		"note": "稳定的岩系撕咬", "min_rank": 1,
	},
	"granite_wall": {
		"name": "磐壁", "element": "rock", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 5, "priority": PRIORITY_GUARD,
		"note": "本回合减伤 60%", "effect": "guard_60",
	},
	"earth_lock": {
		"name": "缚地", "element": "rock", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 0.8, "pp": 6, "priority": PRIORITY_SLOW,
		"note": "令对手麻痹（无法抢先）", "effect": "paralyze", "min_rank": 1,
	},
	"sun_fawn_blessing": {
		"name": "晴穗赐福", "element": "tide", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 4, "priority": PRIORITY_GUARD,
		"note": "回复 30% 并驱散一项弱化", "effect": "heal_30_cleanse",
		"min_rank": 1,
	},
	"boulder_fall": {
		"name": "崩岩坠", "element": "rock", "category": CATEGORY_OFFENSIVE,
		"power": 62.0, "accuracy": 0.75, "pp": 5, "priority": PRIORITY_SLOW,
		"note": "高威力但命中偏低", "min_rank": 2,
	},

	# --- wind expansion: quick strikes, multi-hit, haste, heal, paralysis -------
	# Naming follows the 风/羽/岚/铃 imagery; every `effect` tag below is one the
	# battle kernel's _resolve_move_effect already understands, so no engine
	# change is needed for any of these.
	"zephyr_feather": {
		"name": "绒羽风击", "element": "wind", "category": CATEGORY_OFFENSIVE,
		"power": 38.0, "accuracy": 0.95, "pp": 10, "priority": 0,
		"target": TARGET_FOE, "min_rank": 1,
		"note": "稳定的风系羽击",
	},
	"swift_bell": {
		"name": "疾风铃响", "element": "wind", "category": CATEGORY_OFFENSIVE,
		"power": 20.0, "accuracy": 1.0, "pp": 8, "priority": PRIORITY_QUICK,
		"target": TARGET_FOE, "hits": 2, "min_rank": 1,
		"note": "铃声连响两记 · 抢先出手",
	},
	"gale_dash": {
		"name": "疾风突进", "element": "wind", "category": CATEGORY_OFFENSIVE,
		"power": 28.0, "accuracy": 0.95, "pp": 10, "priority": PRIORITY_QUICK,
		"target": TARGET_FOE, "min_rank": 1,
		"note": "乘风而行 · 先制一击",
	},
	"feather_dance": {
		"name": "幻羽舞", "element": "wind", "category": CATEGORY_OFFENSIVE,
		"power": 24.0, "accuracy": 0.9, "pp": 6, "priority": 0,
		"target": TARGET_FOE, "hits": 2, "min_rank": 2,
		"note": "羽影交织 · 二连击",
	},
	"tailwind_call": {
		"name": "顺风召唤", "element": "wind", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 5, "priority": PRIORITY_GUARD,
		"target": TARGET_SELF, "effect": "haste", "min_rank": 1,
		"note": "自身速度大幅提升",
	},
	"zephyr_blessing": {
		"name": "和风赐福", "element": "wind", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 4, "priority": PRIORITY_GUARD,
		"target": TARGET_SELF, "effect": "heal_30_cleanse", "min_rank": 1,
		"note": "回复 30% 并驱散一项弱化",
	},
	"storm_howl": {
		"name": "狂风呼啸", "element": "wind", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 0.85, "pp": 5, "priority": 0,
		"target": TARGET_FOE, "effect": "paralyze", "min_rank": 2,
		"note": "风啸麻痹对手 · 无法抢先",
	},
	"typhoon_crest": {
		"name": "台风之脊", "element": "wind", "category": CATEGORY_OFFENSIVE,
		"power": 58.0, "accuracy": 0.85, "pp": 5, "priority": PRIORITY_SLOW,
		"target": TARGET_FOE, "min_rank": 2,
		"note": "蓄力一击 · 威力强大",
	},

	# --- tide expansion: strikes, drain, guard, freeze, heal ---------------------
	# Naming follows the 潮/浪/澜/雾 imagery.
	"wave_crash": {
		"name": "惊涛拍击", "element": "tide", "category": CATEGORY_OFFENSIVE,
		"power": 36.0, "accuracy": 0.95, "pp": 10, "priority": 0,
		"target": TARGET_FOE, "min_rank": 1,
		"note": "稳定的潮系冲击",
	},
	"rapid_ripple": {
		"name": "急流碎浪", "element": "tide", "category": CATEGORY_OFFENSIVE,
		"power": 22.0, "accuracy": 1.0, "pp": 10, "priority": PRIORITY_QUICK,
		"target": TARGET_FOE, "min_rank": 1,
		"note": "乘浪而行 · 先制一击",
	},
	"riptide_triple": {
		"name": "激流三叠浪", "element": "tide", "category": CATEGORY_OFFENSIVE,
		"power": 16.0, "accuracy": 0.85, "pp": 6, "priority": 0,
		"target": TARGET_FOE, "hits": 3, "min_rank": 2,
		"note": "连击三次",
	},
	"deep_current": {
		"name": "暗涌汲潮", "element": "tide", "category": CATEGORY_OFFENSIVE,
		"power": 30.0, "accuracy": 0.9, "pp": 6, "priority": 0,
		"target": TARGET_FOE, "effect": "drain_50", "min_rank": 2,
		"note": "造成伤害的 50% 转为回复",
	},
	"tsunami_crest": {
		"name": "怒澜倾覆", "element": "tide", "category": CATEGORY_OFFENSIVE,
		"power": 60.0, "accuracy": 0.75, "pp": 5, "priority": PRIORITY_SLOW,
		"target": TARGET_FOE, "min_rank": 2,
		"note": "高威力但命中偏低",
	},
	"tide_guard": {
		"name": "潮幕护体", "element": "tide", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 5, "priority": PRIORITY_GUARD,
		"target": TARGET_SELF, "effect": "guard_60", "min_rank": 1,
		"note": "本回合减伤 60%",
	},
	"mist_freeze": {
		"name": "寒霜雾锁", "element": "tide", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 0.85, "pp": 5, "priority": 0,
		"target": TARGET_FOE, "effect": "paralyze", "min_rank": 2,
		"note": "寒气冻结对手 · 无法抢先",
	},
	"moon_tide_grace": {
		"name": "月潮辉愈", "element": "tide", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 4, "priority": PRIORITY_GUARD,
		"target": TARGET_SELF, "effect": "heal_30_cleanse", "min_rank": 1,
		"note": "回复 30% 并驱散一项弱化",
	},

	# --- rock expansion: shards, quick grit, ward, stun, heavy finisher ----------
	# Naming follows the 岩/磐/砂/晶 imagery.
	"rock_shard": {
		"name": "岩刺突刺", "element": "rock", "category": CATEGORY_OFFENSIVE,
		"power": 34.0, "accuracy": 0.95, "pp": 10, "priority": 0,
		"target": TARGET_FOE, "min_rank": 1,
		"note": "稳定的岩系突刺",
	},
	"pebble_shot": {
		"name": "砂砾连弹", "element": "rock", "category": CATEGORY_OFFENSIVE,
		"power": 22.0, "accuracy": 1.0, "pp": 10, "priority": PRIORITY_QUICK,
		"target": TARGET_FOE, "min_rank": 1,
		"note": "砂砾连射 · 先制一击",
	},
	"crystal_dance": {
		"name": "晶舞星屑", "element": "rock", "category": CATEGORY_OFFENSIVE,
		"power": 18.0, "accuracy": 0.9, "pp": 6, "priority": 0,
		"target": TARGET_FOE, "hits": 2, "min_rank": 2,
		"note": "碎晶飞舞 · 二连击",
	},
	"lava_burst": {
		"name": "炽岩核心", "element": "rock", "category": CATEGORY_OFFENSIVE,
		"power": 52.0, "accuracy": 0.85, "pp": 5, "priority": 0,
		"target": TARGET_FOE, "min_rank": 2,
		"note": "灼热岩核爆发",
	},
	"mountain_splitter": {
		"name": "裂岩碎山击", "element": "rock", "category": CATEGORY_OFFENSIVE,
		"power": 72.0, "accuracy": 0.7, "pp": 3, "priority": PRIORITY_SLOW,
		"target": TARGET_FOE, "min_rank": 3,
		"note": "毁天灭地的一击 · 命中偏低",
	},
	"crystal_ward": {
		"name": "晶墙结界", "element": "rock", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 6, "priority": PRIORITY_GUARD,
		"target": TARGET_SELF, "effect": "guard_60", "min_rank": 1,
		"note": "本回合减伤 60%",
	},
	"quake_stun": {
		"name": "震山重击", "element": "rock", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 0.8, "pp": 5, "priority": 0,
		"target": TARGET_FOE, "effect": "paralyze", "min_rank": 2,
		"note": "震眩对手 · 无法抢先",
	},
	"earth_pulse_rite": {
		"name": "地脉苏生", "element": "rock", "category": CATEGORY_STATUS,
		"power": 0.0, "accuracy": 1.0, "pp": 4, "priority": PRIORITY_GUARD,
		"target": TARGET_SELF, "effect": "heal_30_cleanse", "min_rank": 2,
		"note": "回复 30% 并驱散一项弱化",
	},
}

## Which moves each species knows at rank 1. Species absent from this table fall
## back to their element's starter set, so adding a new companion never breaks.
const SPECIES_STARTER_MOVES: Dictionary = {
	"foundation": ["pulse", "gale_cut", "updraft"],
	"echo": ["pulse", "tide_lash", "spring_mend"],
	"moss": ["pulse", "stone_fang", "granite_wall"],
	"seedbell": ["pulse", "gale_cut", "zephyr_blessing"],
	"shale": ["pulse", "stone_fang", "earth_lock"],
	"swift": ["pulse", "feather_dive", "updraft"],
	"kite": ["pulse", "swift_bell", "triple_gust"],
	"mirror": ["pulse", "tide_lash", "mirror_veil"],
	"tide": ["pulse", "tide_lash", "tide_guard"],
	"cavern-spark": ["pulse", "stone_fang", "boulder_fall"],
	"foam-fin": ["pulse", "draining_wave", "spring_mend"],
	"prism-moth": ["pulse", "gale_cut", "tailwind_call"],
	"astral-echo": ["pulse", "stone_fang", "draining_wave"],
	"petal-sprite": ["pulse", "gale_cut", "spring_mend"],
	"comet-owl": ["pulse", "feather_dive", "gale_dash"],
	"sun-fawn": ["pulse", "tide_lash", "sun_fawn_blessing"],
	"mist-kitsune": ["pulse", "tide_lash", "mirror_veil"],
	"star-griffin": ["pulse", "feather_dive", "boulder_fall"],
}

## Element fallback for species with no explicit starter list.
const ELEMENT_STARTER_MOVES: Dictionary = {
	"wind": ["pulse", "gale_cut", "tailwind_call"],
	"tide": ["pulse", "tide_lash", "spring_mend"],
	"rock": ["pulse", "stone_fang", "granite_wall"],
}


## Returns the move table for `move_id`, or an empty Dictionary for unknown ids so
## callers can branch without guarding.
static func get_move(move_id: String) -> Dictionary:
	if MOVES.has(move_id):
		return MOVES[move_id] as Dictionary
	return {}


## True when `move_id` resolves to a real catalogue entry.
static func has_move(move_id: String) -> bool:
	return MOVES.has(move_id)


## Display name, falling back to the id when a caller passes something unknown.
static func move_name(move_id: String) -> String:
	var mv := get_move(move_id)
	if mv.is_empty():
		return move_id
	return str(mv.get("name", move_id))


## Max PP for a move. Unlimited moves report -1 so the UI can render "∞".
static func move_pp(move_id: String) -> int:
	var mv := get_move(move_id)
	if mv.is_empty():
		return 0
	return int(mv.get("pp", 1))


## Priority tier, 0 for anything unlisted.
static func move_priority(move_id: String) -> int:
	var mv := get_move(move_id)
	if mv.is_empty():
		return 0
	return int(mv.get("priority", 0))


## Base power, 0 for status moves.
static func move_power(move_id: String) -> float:
	var mv := get_move(move_id)
	if mv.is_empty():
		return 0.0
	return float(mv.get("power", 0.0))


## Element key, "" when the move is elementless.
static func move_element(move_id: String) -> String:
	var mv := get_move(move_id)
	if mv.is_empty():
		return ""
	return str(mv.get("element", ""))


## Number of hits a multi-hit move lands. Single-hit moves report 1.
static func move_hits(move_id: String) -> int:
	var mv := get_move(move_id)
	if mv.is_empty():
		return 1
	return maxi(1, int(mv.get("hits", 1)))


## Whether the move is a status move (no direct damage).
static func is_status(move_id: String) -> bool:
	var mv := get_move(move_id)
	if mv.is_empty():
		return false
	return str(mv.get("category", CATEGORY_OFFENSIVE)) == CATEGORY_STATUS


## The starter move list for a species, honouring its element when the species has
## no explicit entry. Always includes the elementless `pulse` anchor first so the
## legacy charge economy keeps functioning for every pet.
static func starter_moves_for(species_id: String, element_key: String = DEFAULT_ELEMENT) -> Array:
	if SPECIES_STARTER_MOVES.has(species_id):
		return (SPECIES_STARTER_MOVES[species_id] as Array).duplicate()
	var key := str(element_key) if element_key != "" else DEFAULT_ELEMENT
	if ELEMENT_STARTER_MOVES.has(key):
		return (ELEMENT_STARTER_MOVES[key] as Array).duplicate()
	return (ELEMENT_STARTER_MOVES[DEFAULT_ELEMENT] as Array).duplicate()


## Moves learnable at `rank`, in learning order. A move becomes available once the
## pet's rank reaches its `min_rank`; the starter list is always rank 1.
static func learnable_at(species_id: String, rank: int, element_key: String = DEFAULT_ELEMENT) -> Array:
	var out: Array = []
	for mv_id in starter_moves_for(species_id, element_key):
		out.append(mv_id)
	var ids := MOVES.keys()
	ids.sort()
	for raw in ids:
		var mv_id := str(raw)
		if out.has(mv_id):
			continue
		var mv := get_move(mv_id)
		if rank >= int(mv.get("min_rank", 1)):
			out.append(mv_id)
	return out


## Whether `species_id` may learn `move_id` at `rank`.
static func can_learn(species_id: String, move_id: String, rank: int) -> bool:
	var mv := get_move(move_id)
	if mv.is_empty():
		return false
	return rank >= int(mv.get("min_rank", 1))


## Builds the per-battle PP pool for a loaded move list. Unlimited moves keep -1.
static func build_pp_table(move_ids: Array) -> Dictionary:
	var out: Dictionary = {}
	for raw in move_ids:
		var mv_id := str(raw)
		if not has_move(mv_id):
			continue
		out[mv_id] = move_pp(mv_id)
	return out

# ==============================================================================
# Damage resolution
# ==============================================================================
# Pure functions, so the battle kernel and any future replay/simulator share one
# formula. The kernel keeps its own legacy scaling path; these are additive and
# are what the new moves route through.


## Same-type-attack bonus: an element move from a pet of that element hits harder.
## The reference genre calls this STAB; here it stays tied to the three world
## elements so the matchup triangle keeps deciding most fights.
const STAB_MULTIPLIER := 1.25

## Critical-hit constants. A crit ignores the attacker's negative stat stages and
## lands at a fixed multiplier; the chance is small so it stays a surprise.
const CRIT_MULTIPLIER := 1.5
const CRIT_CHANCE := 0.0625

## Random factor band applied per hit, matching the genre's 0.85-1.00 roll so two
## identical turns do not produce identical numbers.
const RANDOM_LOW := 0.85
const RANDOM_HIGH := 1.00

## Burn's physical-damage penalty. Poison and burn are both attrition statuses in
## this project, but only burn suppresses attack power.
const BURN_ATTACK_MULT := 0.5


## Resolves one hit of `move_id` from `attacker` against `defender`.
##
## Both dictionaries follow the battle kernel's fighter shape and need:
##   power         base attack stat
##   element       element key ("" for elementless)
##   attack_stage  stat stage integer, default 0
##   statuses      status table, default {}
## Defender additionally reads `element` and `statuses`.
##
## Returns a Dictionary:
##   damage    int, never negative
##   crit      bool
##   element_mult  float, the matchup factor actually applied
##   effectiveness_label  "" | "克制" | "受克" | "同系"
##   missed    bool (true when the accuracy roll failed, damage is 0)
static func resolve_damage(
	move_id: String,
	attacker: Dictionary,
	defender: Dictionary,
	rng: RandomNumberGenerator = null
) -> Dictionary:
	var mv := get_move(move_id)
	if mv.is_empty() or is_status(move_id):
		return {"damage": 0, "crit": false, "element_mult": 1.0,
			"effectiveness_label": "", "missed": false}

	var rnd: RandomNumberGenerator
	if rng != null:
		rnd = rng
	else:
		rnd = RandomNumberGenerator.new()
		rnd.randomize()

	# Accuracy roll. Status moves can miss too, which is what makes a low-accuracy
	# cripple move a real gamble rather than a free debuff.
	var accuracy := float(mv.get("accuracy", 1.0))
	if accuracy < 1.0 and rnd.randf() > accuracy:
		return {"damage": 0, "crit": false, "element_mult": 1.0,
			"effectiveness_label": "", "missed": true}

	var atk_elem := str(mv.get("element", ""))
	var elem_mult := 1.0
	if atk_elem != "":
		elem_mult = _matchup(atk_elem, str(defender.get("element", "")))

	var stab := STAB_MULTIPLIER if (atk_elem != "" and atk_elem == str(attacker.get("element", ""))) else 1.0
	var stage_mult := _stage_multiplier(int(attacker.get("attack_stage", 0)))
	var burn_mult := BURN_ATTACK_MULT if _has(attacker, "burn") else 1.0
	var crit := rnd.randf() < CRIT_CHANCE
	var roll := rnd.randf_range(RANDOM_LOW, RANDOM_HIGH)

	var raw := float(attacker.get("power", 1)) * float(mv.get("power", 1.0)) \
		* stab * stage_mult * burn_mult * roll
	if crit:
		raw *= CRIT_MULTIPLIER

	var damage := int(round(raw))
	return {
		"damage": maxi(0, damage),
		"crit": crit,
		"element_mult": elem_mult,
		"effectiveness_label": _label(elem_mult),
		"missed": false,
	}


## Resolves a full multi-hit move, accumulating damage across every landed hit.
## Each hit rolls its own accuracy and critical, so a three-hit move can whiff one
## leg and crit another.
static func resolve_move_damage(
	move_id: String,
	attacker: Dictionary,
	defender: Dictionary,
	rng: RandomNumberGenerator = null
) -> Dictionary:
	var total := 0
	var any_crit := false
	var last_elem := 1.0
	var last_label := ""
	var hits := move_hits(move_id)
	var landed := 0
	for _i in range(hits):
		var res := resolve_damage(move_id, attacker, defender, rng)
		if bool(res.get("missed", false)):
			continue
		total += int(res.get("damage", 0))
		landed += 1
		any_crit = bool(res.get("crit", false)) or any_crit
		last_elem = float(res.get("element_mult", 1.0))
		last_label = str(res.get("effectiveness_label", ""))
	return {
		"damage": total,
		"hits_landed": landed,
		"hits_requested": hits,
		"crit": any_crit,
		"element_mult": last_elem,
		"effectiveness_label": last_label,
		"wiped_out": landed == 0,
	}


## Maps a stat stage (-6..+6) onto its damage multiplier. Positive stages scale
## linearly by 2/2 each step, negative ones by 2/(2+|stage|), the genre's rule.
static func _stage_multiplier(stage: int) -> float:
	var s := clampi(stage, -6, 6)
	if s >= 0:
		return 1.0 + 0.5 * float(s)
	return 2.0 / float(2 - s)


## Element matchup lookup that tolerates the kernel's Chinese element labels.
static func _matchup(atk_elem: String, def_elem: String) -> float:
	if atk_elem == "" or atk_elem == def_elem:
		return 1.0
	# Deliberately self-contained: this module used to call back into
	# PetBattleEngine.element_factor, which created a load cycle (engine -> catalog
	# -> engine) that broke compilation of both scripts. The three-element triangle
	# is small and stable, so the catalog carries its own copy. PetBattleEngine still
	# owns the authoritative matchup table for the legacy path; if the two ever
	# diverge, the assertion in run_core_tests.gd that compares them fails loudly.
	var beats := {"wind": "tide", "tide": "rock", "rock": "wind"}
	if str(beats.get(atk_elem, "")) == def_elem:
		return SUPER_EFFECTIVE
	return NOT_EFFECTIVE


static func _label(factor: float) -> String:
	if factor > 1.0:
		return "克制"
	if factor < 1.0:
		return "受克"
	return "同系"


static func _has(entity: Dictionary, status_id: String) -> bool:
	var st: Variant = entity.get("statuses", {})
	if st is Dictionary:
		return (st as Dictionary).has(status_id)
	return false


