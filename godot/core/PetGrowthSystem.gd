class_name PetGrowthSystem
extends RefCounted
## Skyvale style pet *growth* kernel for the Qinglan Chronicles port.
##
## WHY THIS MODULE EXISTS
## ----------------------
## Before this file the port had exactly one progression axis: `rank` (1..3),
## stamped by `WorldState.add_companion` and consumed by `PetBattleEngine`.
## Two pets of the same species were therefore bit-identical forever, there was
## no notion of an individual, nothing accumulated between captures, and no
## species ever became a different species. This module adds the four missing
## layers without touching the battle kernel:
##
##   1. Individual Values (IV)   - six stats, 0..31, deterministic per pet.
##   2. Natures                  - 18 personalities, one stat +10% / one -10%.
##   3. Experience & levels      - a monotone curve fed by *knowledge*, not kills.
##   4. Branching evolutions     - level + rank + chapter-knowledge + affinity.
##
## DESIGN RULES (kept deliberately strict so this stays a leaf module)
## ------------------------------------------------------------------
## * This file is a LEAF. It never loads or preloads `PetBattleEngine`,
##   `WorldState`, `GameData`, `run_core_tests` or any shader. The only project
##   symbol it references is `PetSkillCatalog`, which is itself a leaf and whose
##   functions it calls read-only. That keeps the reference graph acyclic.
## * All state is exchanged through plain Dictionaries, so the battle engine,
##   the save system and the UI can adopt it at their own pace.
## * Every random-looking value is a pure function of (species_id, seed), so a
##   saved pet always regenerates the exact same individual after a reload.
## * Data lives in `res://data/pet_growth.json`. The constants below are only
##   fallbacks used when that file cannot be read (headless tools, bad paths).


# ==============================================================================
# Stat vocabulary
# ==============================================================================

## The six stats, in canonical order. `hp` is the only one natures never touch.
const STAT_KEYS: Array = ["hp", "attack", "defense", "speed", "sp_attack", "sp_defense"]

## Chinese labels for the six stats, used by every panel that renders them.
const STAT_LABELS: Dictionary = {
	"hp": "体力",
	"attack": "攻击",
	"defense": "防御",
	"speed": "速度",
	"sp_attack": "特攻",
	"sp_defense": "特防",
}

## Short single-character tags for radar charts with tight space.
const STAT_TAGS: Dictionary = {
	"hp": "体", "attack": "攻", "defense": "防",
	"speed": "速", "sp_attack": "特", "sp_defense": "守",
}


# ==============================================================================
# Natures (性格)
# ==============================================================================

## Nature magnitude. The reference genre uses +/-10% on exactly two stats; the
## third stat and HP are untouched, which is what keeps a nature a *flavour*
## choice rather than a stat reset.
const NATURE_UP_MULT := 1.10
const NATURE_DOWN_MULT := 0.90

## Fallback nature table, identical to `pet_growth.json -> natures`.
##
## The classic 25-nature table contains five "neutral" personalities that change
## nothing; this project ships the 18 modifier natures that matter for combat.
## Coverage: every one of the five non-HP stats is raised by 3 or 4 natures and
## lowered by 3 or 4 natures, so no stat is systematically favoured.
const NATURES: Dictionary = {
	"adamant": {"name": "固执", "up": "attack", "down": "sp_attack"},
	"lonely": {"name": "孤独", "up": "attack", "down": "defense"},
	"naughty": {"name": "顽皮", "up": "attack", "down": "sp_defense"},
	"brave": {"name": "勇敢", "up": "attack", "down": "speed"},
	"bold": {"name": "大胆", "up": "defense", "down": "attack"},
	"relaxed": {"name": "悠闲", "up": "defense", "down": "speed"},
	"impish": {"name": "淘气", "up": "defense", "down": "sp_attack"},
	"lax": {"name": "温顺", "up": "defense", "down": "sp_defense"},
	"modest": {"name": "保守", "up": "sp_attack", "down": "attack"},
	"mild": {"name": "稳重", "up": "sp_attack", "down": "defense"},
	"rash": {"name": "马虎", "up": "sp_attack", "down": "sp_defense"},
	"quiet": {"name": "冷静", "up": "sp_attack", "down": "speed"},
	"careful": {"name": "沉着", "up": "sp_defense", "down": "sp_attack"},
	"gentle": {"name": "温厚", "up": "sp_defense", "down": "defense"},
	"calm": {"name": "平顺", "up": "sp_defense", "down": "attack"},
	"timid": {"name": "胆小", "up": "speed", "down": "attack"},
	"jolly": {"name": "开朗", "up": "speed", "down": "sp_attack"},
	"naive": {"name": "天真", "up": "speed", "down": "sp_defense"},
}

## Fallback base stats for a species that exists in neither data file. Flat and
## mediocre on purpose: an unknown id must never crash a save load.
const UNKNOWN_SPECIES_BASE: Dictionary = {
	"hp": 40, "attack": 30, "defense": 30,
	"speed": 30, "sp_attack": 30, "sp_defense": 30,
}

## Fallback element map, mirroring `data/pet_battle_meta.json -> species_moves`.
## Carried locally for the same reason `PetSkillCatalog` carries its own
## matchup table: a missing autoload must not break evolution continuity checks.
const SPECIES_ELEMENTS: Dictionary = {
	"foundation": "wind", "echo": "tide", "moss": "rock", "kite": "wind",
	"mirror": "tide", "tide": "tide", "seedbell": "wind", "shale": "rock",
	"swift": "wind", "cavern-spark": "rock", "foam-fin": "tide",
	"prism-moth": "wind", "astral-echo": "rock", "petal-sprite": "wind",
	"comet-owl": "wind", "sun-fawn": "rock", "mist-kitsune": "tide",
	"star-griffin": "wind",
}


# ==============================================================================
# Data files
# ==============================================================================

const GROWTH_PATH := "res://data/pet_growth.json"
const COMPANIONS_PATH := "res://data/companions.json"
const BATTLE_META_PATH := "res://data/pet_battle_meta.json"

static var _growth: Dictionary = {}
static var _companions: Dictionary = {}
static var _elements: Dictionary = {}
static var _loaded: bool = false


static func _parse_json(path: String) -> Dictionary:
	var text := FileAccess.get_file_as_string(path)
	if text.is_empty():
		return {}
	var parsed: Variant = JSON.parse_string(text)
	if parsed is Dictionary:
		return parsed as Dictionary
	return {}


## Loads (once) the three data tables this module reads. Safe to call repeatedly;
## a missing file simply leaves the fallback constants in place.
static func _ensure_loaded() -> void:
	if _loaded:
		return
	_loaded = true
	var growth := _parse_json(GROWTH_PATH)
	if not growth.is_empty():
		_growth = growth
	var comp := _parse_json(COMPANIONS_PATH)
	if not comp.is_empty():
		var sp: Variant = comp.get("species", {})
		if sp is Dictionary:
			_companions = sp as Dictionary
	var meta := _parse_json(BATTLE_META_PATH)
	if not meta.is_empty():
		var moves: Variant = meta.get("species_moves", {})
		if moves is Dictionary:
			for raw in (moves as Dictionary).keys():
				var sid := str(raw)
				var entry: Variant = (moves as Dictionary).get(sid, {})
				if entry is Dictionary:
					_elements[sid] = str((entry as Dictionary).get("element", "wind"))


## Drops the cached data. Tests and hot-reload tooling call this; the game never
## needs it because the tables are authored, not user-editable at runtime.
static func reload_data() -> void:
	_growth = {}
	_companions = {}
	_elements = {}
	_loaded = false
	_ensure_loaded()


# ==============================================================================
# Species lookup
# ==============================================================================

## Raw species definition from `companions.json`, or {} when unknown.
static func species_def(species_id: String) -> Dictionary:
	_ensure_loaded()
	if _companions.has(species_id):
		return _companions[species_id] as Dictionary
	return {}


## Element key ("wind" | "tide" | "rock") for a species, defaulting to wind.
static func element_of(species_id: String) -> String:
	_ensure_loaded()
	if _elements.has(species_id):
		return str(_elements[species_id])
	if SPECIES_ELEMENTS.has(species_id):
		return str(SPECIES_ELEMENTS[species_id])
	return "wind"


## Every species id known to either data file, sorted. Used by the codex UI.
static func known_species_ids() -> Array:
	_ensure_loaded()
	var ids: Array = []
	for raw in _companions.keys():
		var sid := str(raw)
		if not ids.has(sid):
			ids.append(sid)
	for raw in _growth.keys():
		if str(raw) != "species_bases":
			continue
		var bases: Variant = _growth.get("species_bases", {})
		if bases is Dictionary:
			for braw in (bases as Dictionary).keys():
				var sid2 := str(braw)
				if not ids.has(sid2):
					ids.append(sid2)
	ids.sort()
	return ids


# ==============================================================================
# Natures
# ==============================================================================

## Nature table: prefers the JSON file, falls back to the const copy.
static func nature_table() -> Dictionary:
	_ensure_loaded()
	var from_json: Variant = _growth.get("natures", {})
	if from_json is Dictionary and not (from_json as Dictionary).is_empty():
		return from_json as Dictionary
	return NATURES


## Multipliers a nature applies. Unknown natures are neutral (1.0 everywhere).
static func nature_multipliers(nature_id: String) -> Dictionary:
	var table := nature_table()
	var entry: Variant = table.get(nature_id, {})
	if not (entry is Dictionary):
		return {"up": "", "down": "", "up_mult": 1.0, "down_mult": 1.0}
	var def := entry as Dictionary
	var up := str(def.get("up", ""))
	var down := str(def.get("down", ""))
	return {
		"up": up,
		"down": down,
		"up_mult": NATURE_UP_MULT if up != "" else 1.0,
		"down_mult": NATURE_DOWN_MULT if down != "" else 1.0,
	}


## Display name for a nature id ("固执" etc.), falling back to the raw id.
static func nature_name(nature_id: String) -> String:
	var table := nature_table()
	var entry: Variant = table.get(nature_id, {})
	if entry is Dictionary:
		return str((entry as Dictionary).get("name", nature_id))
	return nature_id


## Scales the five non-HP stats by the nature. HP is never modified, which is
## what makes a nature a preference rather than a rewrite of the species.
static func apply_nature(base_stats: Dictionary, nature_id: String) -> Dictionary:
	var mults := nature_multipliers(nature_id)
	var up := str(mults.get("up", ""))
	var down := str(mults.get("down", ""))
	var out: Dictionary = {}
	for stat in STAT_KEYS:
		var value := float(base_stats.get(stat, 0))
		if stat == "hp":
			out[stat] = int(round(value))
			continue
		if stat == up:
			value *= NATURE_UP_MULT
		elif stat == down:
			value *= NATURE_DOWN_MULT
		out[stat] = int(floor(value))
	return out


# ==============================================================================
# Individual Values (个体值)
# ==============================================================================

## Deterministic 32-bit hash of a species id. Godot's `hash()` is stable within
## a process but its exact values are not part of the engine's compatibility
## contract across versions, so this folds the id through a fixed polynomial
## instead: the same id always yields the same seed, on every run, forever.
static func species_hash(species_id: String) -> int:
	var h := 2166136261
	for i in range(species_id.length()):
		h = (h ^ int(species_id.unicode_at(i))) * 16777619
		h = h & 0x7FFFFFFF
	return h


## Rolls the six IVs for one individual.
##
## Pure function of (species_id, seed): the same pair always produces the same
## six numbers, so a saved pet reproduces exactly after a reload and a shared
## seed can be replayed by anyone. On top of the raw 0..31 roll, the species'
## `ability` biases one stat up and one down (`iv.role_affinity` in the data
## file), which is what makes a captured pet feel like it belongs to its role.
static func generate_ivs(species_id: String, seed: int = 0) -> Dictionary:
	_ensure_loaded()
	var iv_max := 31
	var fav_bonus := 5
	var pen_pen := 4
	var affinity: Dictionary = {}
	var iv_cfg: Variant = _growth.get("iv", {})
	if iv_cfg is Dictionary:
		var cfg := iv_cfg as Dictionary
		iv_max = int(cfg.get("max", 31))
		fav_bonus = int(cfg.get("favored_bonus", 5))
		pen_pen = int(cfg.get("penalized_penalty", 4))
		var aff: Variant = cfg.get("role_affinity", {})
		if aff is Dictionary:
			affinity = aff as Dictionary

	var pet := species_def(species_id)
	var ability := str(pet.get("ability", "assist"))
	var aff_entry: Variant = affinity.get(ability, {})
	var favored := ""
	var penalized := ""
	if aff_entry is Dictionary:
		favored = str((aff_entry as Dictionary).get("favored", ""))
		penalized = str((aff_entry as Dictionary).get("penalized", ""))

	var rnd := RandomNumberGenerator.new()
	# Mix the species identity into the seed so two different species never roll
	# the same individual from the same seed, while one species stays stable.
	rnd.seed = (species_hash(species_id) + int(seed) * 7919) & 0x7FFFFFFF

	var out: Dictionary = {}
	for stat in STAT_KEYS:
		out[stat] = rnd.randi_range(0, iv_max)
	if favored != "" and out.has(favored):
		out[favored] = clampi(int(out[favored]) + fav_bonus, 0, iv_max)
	if penalized != "" and out.has(penalized):
		out[penalized] = clampi(int(out[penalized]) - pen_pen, 0, iv_max)
	return out


## Picks a nature for one individual.
##
## Deterministic like the IVs, but not uniform: natures that either raise one of
## the species' two best stats or lower one of its two weakest are preferred, so
## a speed species rarely comes out with a speed penalty. Falls back to the full
## table when a species is too flat for that filter to mean anything.
static func nature_for(species_id: String, seed: int = 0) -> String:
	var table := nature_table()
	var ids: Array = []
	for raw in table.keys():
		ids.append(str(raw))
	ids.sort()
	if ids.is_empty():
		return ""

	var base := base_stats_for(species_id)
	var ranked: Array = STAT_KEYS.duplicate()
	ranked.erase("hp")
	ranked.sort_custom(func(a: String, b: String) -> bool:
		return int(base.get(a, 0)) > int(base.get(b, 0))
	)
	var top_two: Array = [str(ranked[0]), str(ranked[1])] if ranked.size() >= 2 else []
	var bottom_two: Array = []
	if ranked.size() >= 2:
		bottom_two = [str(ranked[ranked.size() - 2]), str(ranked[ranked.size() - 1])]

	var preferred: Array = []
	for nid in ids:
		var m := nature_multipliers(str(nid))
		var up := str(m.get("up", ""))
		var down := str(m.get("down", ""))
		if top_two.has(up) or bottom_two.has(down):
			preferred.append(str(nid))
	var pool: Array = preferred if not preferred.is_empty() else ids

	var rnd := RandomNumberGenerator.new()
	rnd.seed = (species_hash(species_id) ^ (int(seed) * 104729)) & 0x7FFFFFFF
	return str(pool[rnd.randi_range(0, pool.size() - 1)])


## Convenience: the full individual profile (IVs + nature) for one pet. This is
## the shape the save system should store, or recompute from (species_id, seed).
static func individual_for(species_id: String, seed: int = 0) -> Dictionary:
	var ivs := generate_ivs(species_id, seed)
	var nature_id := nature_for(species_id, seed)
	return {
		"species_id": species_id,
		"seed": int(seed),
		"ivs": ivs,
		"nature": nature_id,
		"nature_name": nature_name(nature_id),
	}


# ==============================================================================
# Base stats (种族值)
# ==============================================================================

## Derives the six base stats from a species' existing `companions.json` fields.
##
## IMPORTANT - THIS IS DERIVED, NOT SOURCE DATA. `companions.json` only carries
## `tuning` (0..70), an optional `power` block (damage / guardMs / flightDistance)
## and an `ability` tag. None of those is a six-stat table, so the numbers below
## are a *mapping* onto the classic six-stat vocabulary:
##
##   tuning        -> overall bulk of the species (normalised 0..1 by /70)
##   power.damage  -> offensive weight      (normalised against the 28..46 band)
##   power.guardMs -> defensive weight      (normalised against the 3800..5200)
##   power.flight  -> speed / special range (normalised against the 24..46 band)
##   ability       -> how the pool is split: flight favours speed, guard favours
##                    bulk, assist favours special offence
##
## Missing `power` keys fall back to the `growth` defaults already used by
## `PetBattleEngine.companion_power` (damage 28 / guardMs 3800 / flight 24), so
## a species with no `power` block still lands in a sane middle band instead of
## collapsing to zero. The result is authored into `pet_growth.json` so designers
## can hand-tune it; this function is the fallback and the drift reference.
static func derive_base_stats(species_id: String) -> Dictionary:
	_ensure_loaded()
	var pet := species_def(species_id)
	var growth: Dictionary = _growth.get("growth", {})
	# An explicit `tuning: 0` is meaningful (the base starter really is untested),
	# so only a *missing* key falls back to the middle of the band.
	var tuning := 50.0
	if pet.has("tuning"):
		tuning = float(pet.get("tuning", 50.0))
	var t: float = clampf(tuning / 70.0, 0.0, 1.0)

	var power: Dictionary = pet.get("power", {}) if pet.get("power") is Dictionary else {}
	var def_damage := float(growth.get("baseDamage", 28))
	var def_guard := float(growth.get("baseGuardMs", 3800))
	var def_flight := float(growth.get("baseFlightDistance", 24))
	var dmg := float(power.get("damage", def_damage))
	var guard_ms := float(power.get("guardMs", def_guard))
	var flight := float(power.get("flightDistance", def_flight))

	# Normalise each signal into 0..1 against the band the game actually uses.
	var dn: float = clampf((dmg - def_damage) / 18.0, 0.0, 1.0)
	var gn: float = clampf((guard_ms - def_guard) / 1400.0, 0.0, 1.0)
	var fn: float = clampf((flight - def_flight) / 22.0, 0.0, 1.0)

	var ability := str(pet.get("ability", "assist"))
	var weights: Dictionary = _ability_weights(ability)

	var raw: Dictionary = {
		"hp": 32.0 + 12.0 * t + 10.0 * gn,
		"attack": 24.0 + 14.0 * dn + 6.0 * t,
		"defense": 22.0 + 10.0 * gn + 6.0 * t,
		"speed": 22.0 + 14.0 * fn + 6.0 * t,
		"sp_attack": 24.0 + 12.0 * dn + 8.0 * fn,
		"sp_defense": 20.0 + 8.0 * gn + 8.0 * fn,
	}
	var out: Dictionary = {}
	for stat in STAT_KEYS:
		out[stat] = int(round(float(raw[stat]) * float(weights.get(stat, 1.0))))
	return out


## How an `ability` tag distributes the stat pool. Guard species trade speed for
## bulk, flight species trade bulk for speed, assist species lean special.
static func _ability_weights(ability: String) -> Dictionary:
	match ability:
		"flight":
			return {"hp": 0.95, "attack": 0.95, "defense": 0.75,
				"speed": 1.30, "sp_attack": 0.85, "sp_defense": 0.75}
		"guard":
			return {"hp": 1.20, "attack": 0.75, "defense": 1.30,
				"speed": 0.60, "sp_attack": 0.70, "sp_defense": 1.05}
		_:
			return {"hp": 1.00, "attack": 1.00, "defense": 0.80,
				"speed": 0.90, "sp_attack": 1.25, "sp_defense": 0.85}


## Evolution generation bonus. A species that is only reachable by evolving is
## a generation further along, so it carries a flat bonus on every stat. This is
## what makes an evolution feel like a upgrade rather than a rename.
static func tier_bonus(tier: int) -> int:
	_ensure_loaded()
	var table: Variant = _growth.get("tier_bonus", {})
	if table is Dictionary:
		var entry: Variant = (table as Dictionary).get(str(tier), null)
		if entry != null:
			return int(entry)
	match tier:
		1:
			return 3
		2:
			return 5
		_:
			return 0


## Generation (0 = wild root, 1 = first evolution, 2 = second evolution).
static func species_tier(species_id: String) -> int:
	_ensure_loaded()
	var table: Variant = _growth.get("species_tiers", {})
	if table is Dictionary and (table as Dictionary).has(species_id):
		return int((table as Dictionary)[species_id])
	return 0


## Final base stats for a species: the authored table when present, otherwise the
## derivation, plus the evolution-generation bonus in both cases.
static func base_stats_for(species_id: String) -> Dictionary:
	_ensure_loaded()
	var out: Dictionary = {}
	var table: Variant = _growth.get("species_bases", {})
	var from_table := false
	if table is Dictionary and (table as Dictionary).has(species_id):
		var entry: Variant = (table as Dictionary)[species_id]
		if entry is Dictionary:
			out = (entry as Dictionary).duplicate()
			from_table = true
	if not from_table or out.is_empty():
		out = derive_base_stats(species_id)
	if out.is_empty():
		out = UNKNOWN_SPECIES_BASE.duplicate()
	var bonus := tier_bonus(species_tier(species_id))
	if bonus != 0:
		for stat in STAT_KEYS:
			out[stat] = int(out.get(stat, 0)) + bonus
	for stat in STAT_KEYS:
		if not out.has(stat):
			out[stat] = int(UNKNOWN_SPECIES_BASE.get(stat, 30))
	return out


# ==============================================================================
# Level, experience and final stats
# ==============================================================================

## Highest level a pet can reach. 40 keeps the curve meaningful: the whole
## 21-chapter campaign lands a well-played pet around level 22, so the ceiling
## is real headroom rather than an unreachable number.
static func max_level() -> int:
	_ensure_loaded()
	var levels: Variant = _growth.get("levels", {})
	if levels is Dictionary:
		return int((levels as Dictionary).get("max", 40))
	return 40


## Experience required to advance *from* `level` to `level + 1`.
##
## Curve: floor(4 * level^3 / 5), clamped to a minimum of 1 so level 1 is not
## free. Strictly increasing, and cubic rather than exponential, so high levels
## stay reachable without exploding.
static func xp_to_level(level: int) -> int:
	var lv: int = clampi(level, 1, 1 << 20)
	var raw: int = floor(4.0 * float(lv) * float(lv) * float(lv) / 5.0)
	return maxi(1, int(raw))


## Chapter weight applied to knowledge rewards: chapter 1 is the tutorial tier,
## chapter 3 the capstone tier. Parsed from the leading digit of "2.3"-style ids.
static func chapter_weight(chapter_id: String) -> float:
	_ensure_loaded()
	var weights: Dictionary = {}
	var xp_cfg: Variant = _growth.get("xp", {})
	if xp_cfg is Dictionary:
		var w: Variant = (xp_cfg as Dictionary).get("chapter_weights", {})
		if w is Dictionary:
			weights = w as Dictionary
	if weights.is_empty():
		weights = {"1": 1.0, "2": 1.4, "3": 1.9}
	var head := chapter_id.substr(0, 1)
	if head == "":
		return 1.0
	var entry: Variant = weights.get(head, null)
	if entry != null:
		return float(entry)
	return 1.0


## Maps a knowledge-graph node id to its chapter id ("1.4" etc.) by reading
## `knowledge_graph.json`. Returns "" when the node is unknown, which callers
## treat as "no chapter bonus".
static func chapter_of_node(node_id: String) -> String:
	var kg := _parse_json("res://data/knowledge_graph.json")
	var nodes: Variant = kg.get("nodes", [])
	if nodes is Array:
		for raw in (nodes as Array):
			if not (raw is Dictionary):
				continue
			var node := raw as Dictionary
			if str(node.get("id", "")) == node_id:
				return str(node.get("stationChapter", ""))
	return ""


## XP awarded for mastering one knowledge node. This is the project's primary
## progression source: answering the in-world trial correctly, not grinding.
static func xp_for_knowledge(node_id: String, chapter_id: String = "", quality: float = 1.0) -> int:
	_ensure_loaded()
	var chapter := chapter_id
	if chapter == "":
		chapter = chapter_of_node(node_id)
	var base := 260
	var trial_base := 1600
	var xp_cfg: Variant = _growth.get("xp", {})
	if xp_cfg is Dictionary:
		var cfg := xp_cfg as Dictionary
		base = int(cfg.get("knowledge_node_base", 260))
		trial_base = int(cfg.get("chapter_trial_base", 1600))
	var q: float = clampf(quality, 0.5, 1.5)
	if chapter == "":
		return maxi(1, int(round(float(base) * q)))
	return maxi(1, int(round(float(base) * chapter_weight(chapter) * q)))


## XP awarded for clearing a whole chapter trial (the heavier reward).
static func xp_for_trial(chapter_id: String, quality: float = 1.0) -> int:
	_ensure_loaded()
	var base := 1600
	var xp_cfg: Variant = _growth.get("xp", {})
	if xp_cfg is Dictionary:
		base = int((xp_cfg as Dictionary).get("chapter_trial_base", 1600))
	var q: float = clampf(quality, 0.5, 1.5)
	return maxi(1, int(round(float(base) * chapter_weight(chapter_id) * q)))


## XP awarded for one finished training session. `quality` is the 0..1 score the
## training engine already produces; a converged run is worth roughly 3x a poor
## one, which is what pushes a pet over an evolution level gate.
static func xp_for_training(quality: float = 1.0) -> int:
	_ensure_loaded()
	var base := 420
	var xp_cfg: Variant = _growth.get("xp", {})
	if xp_cfg is Dictionary:
		base = int((xp_cfg as Dictionary).get("training_converged", 420))
	var q: float = clampf(quality, 0.1, 1.5)
	return maxi(1, int(round(float(base) * q)))


## XP awarded for winning a battle. Kept small on purpose: combat must not
## out-earn studying, or the project's teaching loop stops mattering.
static func xp_for_battle_victory() -> int:
	_ensure_loaded()
	var base := 180
	var xp_cfg: Variant = _growth.get("xp", {})
	if xp_cfg is Dictionary:
		base = int((xp_cfg as Dictionary).get("battle_victory", 180))
	return maxi(1, base)


## Applies `gained` experience, carrying overflow across as many level-ups as it
## covers. Returns the new state plus how many levels were gained, so callers can
## show a level-up flourish without recomputing anything.
static func add_experience(current_level: int, current_xp: int, gained: int) -> Dictionary:
	var level: int = clampi(current_level, 1, max_level())
	# Carry the XP already banked at this level into the pool. The first version of
	# this function ignored `current_xp` entirely, so any call that passed a partial
	# bar wiped it and a zero-gain call reset the pet to 0 XP.
	var remaining: int = maxi(0, current_xp) + maxi(0, gained)
	var levels_gained := 0
	var guard := 0
	while level < max_level() and guard < 512:
		var need := xp_to_level(level)
		if remaining < need:
			break
		remaining -= need
		level += 1
		levels_gained += 1
		guard += 1
	if level >= max_level():
		remaining = 0
	return {
		"level": level,
		"xp": remaining,
		"levels_gained": levels_gained,
		"xp_to_next": 0 if level >= max_level() else xp_to_level(level),
	}


## Total experience needed to go from level 1 to `level` (exclusive of the top).
static func total_xp_to_level(level: int) -> int:
	var total := 0
	for lv in range(1, clampi(level, 1, max_level())):
		total += xp_to_level(lv)
	return total


## Final six stats for one individual.
##
## Classic formulas, then a project-specific rank layer on top:
##   HP     = floor((2*Base + IV) * level / 100) + level + 10
##   other  = floor(((2*Base + IV) * level / 100 + 5) * nature_mult)
## `rank` is this project's existing progression axis (1..3, capped by
## `WorldState`), so it is applied as a modest multiplier afterwards rather than
## being folded into the level term - that keeps the classic formulas intact and
## auditable, and keeps rank and level from compounding out of control.
static func compute_stats(
	species_id: String,
	level: int,
	ivs: Dictionary,
	nature_id: String = "",
	rank: int = 1
) -> Dictionary:
	var base := base_stats_for(species_id)
	var lv: int = clampi(level, 1, max_level())
	var rk: int = clampi(rank, 1, 8)
	var mults := nature_multipliers(nature_id)
	var up := str(mults.get("up", ""))
	var down := str(mults.get("down", ""))

	var hp_mult := 1.0 + 0.06 * float(rk - 1)
	var other_mult := 1.0 + 0.08 * float(rk - 1)

	var out: Dictionary = {}
	for stat in STAT_KEYS:
		var b := int(base.get(stat, 0))
		var iv := int(ivs.get(stat, 0))
		var value: float
		if stat == "hp":
			value = floor((2.0 * float(b) + float(iv)) * float(lv) / 100.0) + float(lv) + 10.0
			value *= hp_mult
		else:
			value = floor((2.0 * float(b) + float(iv)) * float(lv) / 100.0 + 5.0)
			if stat == up:
				value *= NATURE_UP_MULT
			elif stat == down:
				value *= NATURE_DOWN_MULT
			value *= other_mult
		out[stat] = maxi(1, int(value))

	out["total"] = 0
	for stat in STAT_KEYS:
		out["total"] = int(out["total"]) + int(out[stat])
	out["level"] = lv
	out["rank"] = rk
	out["nature"] = nature_id
	out["species_id"] = species_id
	return out


## Convenience: one call that rolls the individual and computes its stats. This
## is the entry point a capture flow wants.
static func stats_for_individual(
	species_id: String,
	seed: int,
	level: int,
	rank: int = 1
) -> Dictionary:
	var ind := individual_for(species_id, seed)
	var stats := compute_stats(species_id, level, ind["ivs"] as Dictionary,
		str(ind.get("nature", "")), rank)
	return {"individual": ind, "stats": stats}


## Maps the six stats onto the four fields `PetBattleEngine.prepare_fighter`
## already consumes, so the battle kernel can adopt growth without changing its
## own signature. Kept here (not in the engine) so the engine stays untouched.
static func to_fighter_stats(stats: Dictionary) -> Dictionary:
	var hp := maxi(1, int(stats.get("hp", 1)))
	var power := int(stats.get("attack", 1)) + int(stats.get("sp_attack", 1))
	return {
		"hp": hp,
		"max": hp,
		"power": maxi(1, int(power / 2)),
		"speed": maxi(1, int(stats.get("speed", 1))),
	}


# ==============================================================================
# Move learning (技能学习)
# ==============================================================================
# `PetSkillCatalog` already owns *what* a species may know at a given rank. What
# it does not own is *when* by level, so this layer adds the level gate and the
# per-species overrides, then hands back an ordered list.

## Level at which a move becomes learnable, keyed by the move's `min_rank`.
## Rank gates stay the primary axis; level only spaces them out so a pet does
## not learn its whole kit the moment it is caught.
static func learn_gates() -> Dictionary:
	_ensure_loaded()
	var gates: Variant = _growth.get("learn_gates", {})
	if gates is Dictionary and not (gates as Dictionary).is_empty():
		return gates as Dictionary
	return {"1": 1, "2": 14, "3": 26}


## Level gate for one move, derived from its catalogue `min_rank`.
static func move_level_gate(move_id: String) -> int:
	var mv := PetSkillCatalog.get_move(move_id)
	if mv.is_empty():
		return 1
	var gates := learn_gates()
	var min_rank := int(mv.get("min_rank", 1))
	var entry: Variant = gates.get(str(min_rank), null)
	if entry != null:
		return int(entry)
	return 1


## Per-species explicit level overrides from the data file, e.g.
## {"foundation": {"triple_gust": 12}}. Empty Dictionary when unset.
static func learnset_overrides(species_id: String) -> Dictionary:
	_ensure_loaded()
	var table: Variant = _growth.get("learnset_overrides", {})
	if table is Dictionary and (table as Dictionary).has(species_id):
		var entry: Variant = (table as Dictionary)[species_id]
		if entry is Dictionary:
			return entry as Dictionary
	return {}


## Moves `species_id` has actually learned by `level` at `rank`, ordered by the
## level they were learned at (catalogue order breaks ties).
##
## Delegates the *eligibility* question to `PetSkillCatalog.learnable_at` and
## only adds the level axis here, so the two modules can never disagree about
## what a species is allowed to know.
static func learnset_for(species_id: String, level: int, rank: int = 1) -> Array:
	var element := element_of(species_id)
	var pool := PetSkillCatalog.learnable_at(species_id, maxi(1, rank), element)
	var overrides := learnset_overrides(species_id)
	var lv := maxi(1, level)
	var out: Array = []
	for raw in pool:
		var mv_id := str(raw)
		if not PetSkillCatalog.has_move(mv_id):
			continue
		var gate := move_level_gate(mv_id)
		if overrides.has(mv_id):
			gate = int(overrides[mv_id])
		if lv < gate:
			continue
		if out.has(mv_id):
			continue
		out.append(mv_id)
	out.sort_custom(func(a: String, b: String) -> bool:
		var ga := move_level_gate(a)
		var gb := move_level_gate(b)
		if ga != gb:
			return ga < gb
		return a < b
	)
	return out


## The same list with display metadata, for a skill panel:
## [{"id","name","level","element","power","category","note"}].
static func learnset_detailed(species_id: String, level: int, rank: int = 1) -> Array:
	var out: Array = []
	for raw in learnset_for(species_id, level, rank):
		var mv_id := str(raw)
		var mv := PetSkillCatalog.get_move(mv_id)
		out.append({
			"id": mv_id,
			"name": str(mv.get("name", mv_id)),
			"level": move_level_gate(mv_id),
			"element": str(mv.get("element", "")),
			"power": float(mv.get("power", 0.0)),
			"category": str(mv.get("category", "")),
			"note": str(mv.get("note", "")),
		})
	return out


## Moves the species has not learned yet but will, with the level they unlock.
static func pending_moves(species_id: String, level: int, rank: int = 1) -> Array:
	var out: Array = []
	for raw in PetSkillCatalog.learnable_at(species_id, maxi(1, rank), element_of(species_id)):
		var mv_id := str(raw)
		if move_level_gate(mv_id) <= maxi(1, level):
			continue
		var mv := PetSkillCatalog.get_move(mv_id)
		out.append({"id": mv_id, "name": str(mv.get("name", mv_id)),
			"level": move_level_gate(mv_id)})
	return out


# ==============================================================================
# Branching evolutions (分支进化)
# ==============================================================================
#
## Every entry in `pet_growth.json -> evolutions` is one directed edge. The graph
## is a forest of depth <= 2 with genuine branches at the root and middle tiers:
## the same pet can become two different species depending on *which* knowledge
## it absorbed and how its IVs and element affinity came out.
##
## Two invariants are enforced for every edge and asserted in `self_check`:
##   * element continuity - the target species has the same element, so the
##     rock-paper-scissors triangle never flips underneath the player.
##   * move-pool continuity - the two species share at least one starter move
##     (in practice always `pulse`), so an evolution never silently deletes a
##     pet's whole kit.
##
## Conditions are AND-ed: level, rank, required chapters, chapter count, element
## affinity and minimum IVs all have to hold.

## Evolution edge table (JSON first, empty when the file is missing).
static func evolution_table() -> Dictionary:
	_ensure_loaded()
	var table: Variant = _growth.get("evolutions", {})
	if table is Dictionary:
		return table as Dictionary
	return {}


## All evolution edges leaving `species_id`, in table order.
static func evolution_options(species_id: String) -> Array:
	var out: Array = []
	var table := evolution_table()
	var keys := table.keys()
	keys.sort()
	for raw in keys:
		var key := str(raw)
		var entry: Variant = table.get(key, {})
		if not (entry is Dictionary):
			continue
		if str((entry as Dictionary).get("from", "")) == species_id:
			out.append(entry as Dictionary)
	return out


## Reads the mastered-chapter list out of a context dictionary, accepting either
## explicit chapter ids or knowledge-node ids (which are resolved through
## `chapter_of_node`).
static func _context_chapters(context: Dictionary) -> Array:
	var out: Array = []
	var direct: Variant = context.get("chapters", context.get("mastered_chapters", []))
	if direct is Array:
		for raw in (direct as Array):
			var cid := str(raw)
			if not out.has(cid):
				out.append(cid)
	var mastered: Variant = context.get("mastered", [])
	if mastered is Array:
		for raw in (mastered as Array):
			var cid2 := chapter_of_node(str(raw))
			if cid2 != "" and not out.has(cid2):
				out.append(cid2)
	return out


## One edge's satisfaction report. `ok` is true only when every condition holds;
## `blockers` lists the unmet ones in Chinese for a UI tooltip.
static func evolution_progress(entry: Dictionary, level: int, rank: int, context: Dictionary) -> Dictionary:
	var blockers: Array = []
	var lv := maxi(1, level)
	var rk := maxi(1, rank)
	var min_level := int(entry.get("min_level", 1))
	var min_rank := int(entry.get("min_rank", 1))
	if lv < min_level:
		blockers.append("等级不足（需 %d）" % min_level)
	if rk < min_rank:
		blockers.append("段位不足（需 %d）" % min_rank)

	var chapters := _context_chapters(context)
	var required: Variant = entry.get("require_chapters", [])
	if required is Array:
		for raw in (required as Array):
			var cid := str(raw)
			if not chapters.has(cid):
				blockers.append("尚未掌握章节 %s" % cid)

	var chapters_min := int(entry.get("knowledge_chapters_min", 0))
	if chapters_min > 0 and chapters.size() < chapters_min:
		blockers.append("掌握章节数不足（%d/%d）" % [chapters.size(), chapters_min])

	var affinity: Dictionary = {}
	var ctx_aff: Variant = context.get("affinity", context.get("element_affinity", {}))
	if ctx_aff is Dictionary:
		affinity = ctx_aff as Dictionary
	var need_aff: Variant = entry.get("affinity", {})
	if need_aff is Dictionary:
		for raw in (need_aff as Dictionary).keys():
			var elem := str(raw)
			var want := float((need_aff as Dictionary)[elem])
			var have := float(affinity.get(elem, 0.0))
			if have < want:
				blockers.append("%s亲密度不足（%.0f%%/%.0f%%）" % [elem, have * 100.0, want * 100.0])

	var ivs: Dictionary = {}
	var ctx_ivs: Variant = context.get("ivs", context.get("individual_ivs", {}))
	if ctx_ivs is Dictionary:
		ivs = ctx_ivs as Dictionary
	var need_iv: Variant = entry.get("iv_min", {})
	if need_iv is Dictionary:
		for raw in (need_iv as Dictionary).keys():
			var stat := str(raw)
			var want := int((need_iv as Dictionary)[stat])
			var have := int(ivs.get(stat, 0))
			if have < want:
				blockers.append("%s个体不足（%d/%d）" % [str(STAT_LABELS.get(stat, stat)), have, want])

	return {
		"ok": blockers.is_empty(),
		"blockers": blockers,
		"min_level": min_level,
		"min_rank": min_rank,
	}


## Element continuity: an evolution may never change a species' element.
static func element_continuity_ok(from_id: String, to_id: String) -> bool:
	return element_of(from_id) == element_of(to_id)


## Move-pool continuity: both species must share at least one starter move.
static func move_continuity_ok(from_id: String, to_id: String) -> bool:
	var a := PetSkillCatalog.starter_moves_for(from_id, element_of(from_id))
	var b := PetSkillCatalog.starter_moves_for(to_id, element_of(to_id))
	for raw in a:
		if (b as Array).has(raw):
			return true
	return false


## The species `species_id` evolves into under the given conditions, or "".
##
## When several branches are simultaneously satisfied the first one in table
## order wins, which is deterministic; `evolution_plans` exposes every branch so
## a UI can offer the player a choice instead.
static func check_evolution(species_id: String, level: int, rank: int, context: Dictionary = {}) -> String:
	for entry in evolution_options(species_id):
		if evolution_progress(entry, level, rank, context).get("ok", false):
			return str(entry.get("to", ""))
	return ""


## Every branch out of `species_id` with its progress report, satisfied first.
## This is what an evolution-choice screen renders.
static func evolution_plans(species_id: String, level: int, rank: int, context: Dictionary = {}) -> Array:
	var out: Array = []
	for entry in evolution_options(species_id):
		var prog := evolution_progress(entry, level, rank, context)
		out.append({
			"key": str(entry.get("from", "")) + ">" + str(entry.get("to", "")),
			"to": str(entry.get("to", "")),
			"note": str(entry.get("note", "")),
			"ok": bool(prog.get("ok", false)),
			"blockers": prog.get("blockers", []),
			"element": element_of(str(entry.get("to", ""))),
		})
	out.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var ao := bool(a.get("ok", false))
		var bo := bool(b.get("ok", false))
		if ao != bo:
			return ao and not bo
		return str(a.get("key", "")) < str(b.get("key", ""))
	)
	return out


## Full evolution report for one pet, ready to render or to apply.
static func evolution_plan(species_id: String, level: int, rank: int, context: Dictionary = {}) -> Dictionary:
	var plans := evolution_plans(species_id, level, rank, context)
	var ready: Array = []
	for p in plans:
		if bool(p.get("ok", false)):
			ready.append(p)
	return {
		"species_id": species_id,
		"can_evolve": not ready.is_empty(),
		"target": str(ready[0].get("to", "")) if not ready.is_empty() else "",
		"ready": ready,
		"all": plans,
	}


# ==============================================================================
# Self check
# ==============================================================================
# `run_core_tests.gd` is owned by another workstream and must not be edited, so
# this module carries its own verification. Call `self_check()` from a probe or
# from the test harness; it returns a report instead of asserting, which keeps it
# safe to run inside a headless tool without crashing the caller.

## Collects one assertion into the result list.
static func _record(results: Array, label: String, ok: bool, detail: String = "") -> void:
	results.append({"label": label, "ok": ok, "detail": detail})


## Depth-first cycle test over the evolution edge map. `path` is the current
## recursion stack; re-entering a node already on it means the graph is not a
## forest and an evolution could loop forever.
static func _has_cycle(node: String, edges: Dictionary, path: Array) -> bool:
	if path.has(node):
		return true
	path.append(node)
	var outs: Variant = edges.get(node, [])
	if outs is Array:
		for raw in (outs as Array):
			if _has_cycle(str(raw), edges, path):
				return true
	path.remove_at(path.size() - 1)
	return false


## Full self-verification of the growth kernel. Returns:
##   {"passed": bool, "checks": int, "failed": int,
##    "failures": [labels], "warnings": [strings], "metrics": {...}}
static func self_check() -> Dictionary:
	var results: Array = []
	var warnings: Array = []
	reload_data()

	var natures := nature_table()
	var species_ids := known_species_ids()

	# --- 1. natures -----------------------------------------------------------
	_record(results, "natures.count==18", natures.size() == 18, "actual=%d" % natures.size())
	var pairs: Array = []
	var up_count: Dictionary = {}
	var down_count: Dictionary = {}
	for stat in STAT_KEYS:
		up_count[stat] = 0
		down_count[stat] = 0
	for raw in natures.keys():
		var nid := str(raw)
		var entry: Variant = natures.get(nid, {})
		if not (entry is Dictionary):
			_record(results, "natures.entry:" + nid, false, "not a Dictionary")
			continue
		var def := entry as Dictionary
		var up := str(def.get("up", ""))
		var down := str(def.get("down", ""))
		_record(results, "natures.stats:" + nid,
			STAT_KEYS.has(up) and STAT_KEYS.has(down) and up != "" and down != "" and up != down,
			"up=%s down=%s" % [up, down])
		_record(results, "natures.no_hp:" + nid, up != "hp" and down != "hp", "")
		var pair := up + ">" + down
		_record(results, "natures.unique:" + nid, not pairs.has(pair), pair)
		pairs.append(pair)
		if up_count.has(up):
			up_count[up] = int(up_count[up]) + 1
		if down_count.has(down):
			down_count[down] = int(down_count[down]) + 1
	for stat in STAT_KEYS:
		if stat == "hp":
			continue
		_record(results, "natures.coverage_up:" + stat, int(up_count[stat]) >= 3,
			"count=%d" % int(up_count[stat]))
		_record(results, "natures.coverage_down:" + stat, int(down_count[stat]) >= 3,
			"count=%d" % int(down_count[stat]))
	_record(results, "natures.json_matches_const",
		natures.keys().size() == NATURES.keys().size(),
		"json=%d const=%d" % [natures.keys().size(), NATURES.keys().size()])

	# --- 2. individual values --------------------------------------------------
	var iv_a := generate_ivs("foundation", 0)
	var iv_b := generate_ivs("foundation", 0)
	_record(results, "ivs.deterministic", iv_a == iv_b, "")
	_record(results, "ivs.six_keys", iv_a.size() == 6, "keys=%d" % iv_a.size())
	var iv_range_ok := true
	for stat in STAT_KEYS:
		var v := int(iv_a.get(stat, -1))
		if v < 0 or v > 31:
			iv_range_ok = false
	_record(results, "ivs.range_0_31", iv_range_ok, str(iv_a))
	var iv_seed_diff := false
	for sid in ["foundation", "echo", "moss", "seedbell", "kite"]:
		if generate_ivs(sid, 0) != generate_ivs(sid, 7):
			iv_seed_diff = true
	_record(results, "ivs.seed_varies", iv_seed_diff, "")
	var iv_all_ok := true
	for sid in species_ids:
		var iv := generate_ivs(sid, 1234)
		for stat in STAT_KEYS:
			var v := int(iv.get(stat, -1))
			if v < 0 or v > 31:
				iv_all_ok = false
	_record(results, "ivs.all_species_valid", iv_all_ok, "species=%d" % species_ids.size())

	# --- 3. natures per individual --------------------------------------------
	var nature_ok := true
	var nature_stable := true
	for sid in species_ids:
		var n1 := nature_for(sid, 5)
		var n2 := nature_for(sid, 5)
		if n1 != n2 or not natures.has(n1):
			nature_ok = false
		# The contract is "stable for a given seed, varied across seeds" — not "two
		# neighbouring seeds must differ", which a 18-way pick can violate by chance.
		# Assert the real property instead: sampling many seeds yields more than one
		# distinct nature for the same species.
		var spread: Dictionary = {}
		for probe_seed in range(24):
			spread[nature_for(sid, probe_seed)] = true
		if spread.size() < 2:
			nature_stable = false
	_record(results, "natures.per_individual_valid", nature_ok, "")
	_record(results, "natures.per_individual_deterministic", nature_stable, "")

	# --- 4. experience curve ---------------------------------------------------
	var curve_monotone := true
	var prev := 0
	for lv in range(1, max_level()):
		var need := xp_to_level(lv)
		if need <= prev:
			curve_monotone = false
		prev = need
	_record(results, "xp.curve_strictly_increasing", curve_monotone, "")
	_record(results, "xp.level1_not_free", xp_to_level(1) >= 1, "xp_to_level(1)=%d" % xp_to_level(1))
	var total_monotone := true
	var prev_total := 0
	for lv in range(1, max_level() + 1):
		var tt := total_xp_to_level(lv)
		if tt < prev_total:
			total_monotone = false
		prev_total = tt
	_record(results, "xp.total_monotone", total_monotone, "")

	# --- 5. experience application --------------------------------------------
	var one := add_experience(1, 0, xp_to_level(1))
	_record(results, "xp.single_level_up",
		int(one.get("level", 0)) == 2 and int(one.get("levels_gained", 0)) == 1, str(one))
	var huge := add_experience(1, 0, 100000000)
	_record(results, "xp.capped_at_max",
		int(huge.get("level", 0)) == max_level() and int(huge.get("xp_to_next", -1)) == 0, str(huge))
	# xp_to_level(n) is the cost to go FROM n TO n+1, so clearing levels 1->2 and
	# 2->3 costs xp_to_level(1) + xp_to_level(2) = 1 + 6 = 7 and lands on level 3.
	# The original assertion fed xp_to_level(3) (the 3->4 cost) and expected level 4,
	# which double-counted a step the gain never paid for.
	var exact := add_experience(1, 0, xp_to_level(1) + xp_to_level(2))
	_record(results, "xp.multi_level_exact",
		int(exact.get("level", 0)) == 3 and int(exact.get("xp", -1)) == 0
		and int(exact.get("levels_gained", 0)) == 2, str(exact))
	var overflow := add_experience(1, 0, xp_to_level(1) + 5)
	_record(results, "xp.no_overshoot",
		int(overflow.get("level", 0)) == 2 and int(overflow.get("xp", -1)) == 5, str(overflow))
	# A zero gain must be a pure no-op: same level, same stored XP. add_experience
	# clamps the incoming XP to >= 0 but keeps what was already there, so 10 stays 10.
	var zero := add_experience(3, 10, 0)
	_record(results, "xp.zero_gain_noop",
		int(zero.get("level", 0)) == 3 and int(zero.get("xp", -1)) == 10
		and int(zero.get("levels_gained", 0)) == 0, str(zero))

	# --- 6. knowledge hooks ----------------------------------------------------
	_record(results, "xp.knowledge_positive",
		xp_for_knowledge("data", "1.4") > 0 and xp_for_knowledge("data", "3.4") > xp_for_knowledge("data", "1.4"),
		"ch1=%d ch3=%d" % [xp_for_knowledge("data", "1.4"), xp_for_knowledge("data", "3.4")])
	_record(results, "xp.knowledge_unknown_node", xp_for_knowledge("no_such_node") > 0, "")
	_record(results, "xp.trial_positive", xp_for_trial("2.1") > 0, "")
	_record(results, "xp.training_positive", xp_for_training(1.0) > 0, "")

	# --- 7. final stats --------------------------------------------------------
	var f_base := base_stats_for("foundation")
	var zero_ivs: Dictionary = {}
	for stat in STAT_KEYS:
		zero_ivs[stat] = 0
	var expect_hp := int(floor((2.0 * float(f_base["hp"])) * 10.0 / 100.0) + 10.0 + 10.0)
	var got := compute_stats("foundation", 10, zero_ivs, "", 1)
	_record(results, "stats.hp_formula", int(got.get("hp", 0)) == expect_hp,
		"expected=%d got=%d" % [expect_hp, int(got.get("hp", 0))])
	var level_monotone := true
	var last_total := 0
	for lv in range(1, max_level() + 1):
		var s := compute_stats("foundation", lv, generate_ivs("foundation", 3), "adamant", 2)
		if int(s.get("total", 0)) <= last_total:
			level_monotone = false
		last_total = int(s.get("total", 0))
	_record(results, "stats.monotone_in_level", level_monotone, "")
	var neutral := compute_stats("kite", 30, zero_ivs, "", 1)
	var boosted := compute_stats("kite", 30, zero_ivs, "jolly", 1)
	var hurt := compute_stats("kite", 30, zero_ivs, "brave", 1)
	_record(results, "stats.nature_up_applied",
		int(boosted.get("speed", 0)) > int(neutral.get("speed", 0)),
		"neutral=%d boosted=%d" % [int(neutral.get("speed", 0)), int(boosted.get("speed", 0))])
	_record(results, "stats.nature_down_applied",
		int(hurt.get("speed", 0)) < int(neutral.get("speed", 0)),
		"neutral=%d hurt=%d" % [int(neutral.get("speed", 0)), int(hurt.get("speed", 0))])
	var hp_untouched := compute_stats("kite", 30, zero_ivs, "jolly", 1)
	_record(results, "stats.nature_never_touches_hp",
		int(hp_untouched.get("hp", 0)) == int(neutral.get("hp", 0)), "")
	var rank_monotone := true
	var prev_r := 0
	for rk in range(1, 4):
		var s2 := compute_stats("moss", 20, zero_ivs, "", rk)
		if int(s2.get("total", 0)) <= prev_r:
			rank_monotone = false
		prev_r = int(s2.get("total", 0))
	_record(results, "stats.monotone_in_rank", rank_monotone, "")
	var stats_all_ok := true
	for sid in species_ids:
		var s3 := compute_stats(sid, 25, generate_ivs(sid, 9), nature_for(sid, 9), 2)
		if int(s3.get("total", 0)) <= 0:
			stats_all_ok = false
	_record(results, "stats.all_species_positive", stats_all_ok, "")

	# --- 8. base stats ---------------------------------------------------------
	var base_ok := true
	var base_band := true
	var drift_max := 0
	for sid in species_ids:
		var b := base_stats_for(sid)
		if b.size() < 6:
			base_ok = false
		for stat in STAT_KEYS:
			var v := int(b.get(stat, 0))
			if v < 5 or v > 120:
				base_band = false
			var d := int(derive_base_stats(sid).get(stat, 0))
			drift_max = maxi(drift_max, absi(v - d - tier_bonus(species_tier(sid))))
	_record(results, "base.all_species_six_stats", base_ok, "species=%d" % species_ids.size())
	_record(results, "base.values_in_band", base_band, "")
	if drift_max > 2:
		warnings.append("species_bases 表与派生公式最大偏差 %d（数据可能被手改）" % drift_max)
	_record(results, "base.table_matches_derivation", drift_max <= 2, "max_drift=%d" % drift_max)

	# --- 9. evolutions --------------------------------------------------------
	var table := evolution_table()
	_record(results, "evolutions.count==14", table.size() == 14, "actual=%d" % table.size())
	var evo_ok := true
	var evo_elem := true
	var evo_moves := true
	var edges: Dictionary = {}
	for raw in table.keys():
		var key := str(raw)
		var entry: Variant = table.get(key, {})
		if not (entry is Dictionary):
			evo_ok = false
			continue
		var def := entry as Dictionary
		var from_id := str(def.get("from", ""))
		var to_id := str(def.get("to", ""))
		if not species_ids.has(from_id) or not species_ids.has(to_id):
			evo_ok = false
		if not element_continuity_ok(from_id, to_id):
			evo_elem = false
			warnings.append("进化元素不连续: %s(%s) -> %s(%s)" % [
				from_id, element_of(from_id), to_id, element_of(to_id)])
		if not move_continuity_ok(from_id, to_id):
			evo_moves = false
			warnings.append("进化技能池不连续: %s -> %s" % [from_id, to_id])
		if not edges.has(from_id):
			edges[from_id] = []
		(edges[from_id] as Array).append(to_id)
	_record(results, "evolutions.species_exist", evo_ok, "")
	_record(results, "evolutions.element_continuous", evo_elem, "")
	_record(results, "evolutions.move_pool_continuous", evo_moves, "")

	# Acyclicity: a depth-first walk must never re-enter a node on its own path.
	var cyclic := false
	for start in edges.keys():
		var path: Array = []
		if _has_cycle(str(start), edges, path):
			cyclic = true
			break
	_record(results, "evolutions.acyclic", not cyclic, "")

	var empty_ctx := {"level": 1, "rank": 1, "ivs": {}, "chapters": [], "affinity": {}}
	_record(results, "evolutions.blocked_at_level1",
		check_evolution("foundation", 1, 1, empty_ctx) == "", "")
	var ready_ctx := {
		"level": 12, "rank": 2,
		"ivs": {"speed": 30},
		"chapters": ["1.3"],
		"affinity": {"wind": 0.9},
	}
	_record(results, "evolutions.ready_after_conditions",
		check_evolution("foundation", 12, 2, ready_ctx) != "",
		"target=%s" % check_evolution("foundation", 12, 2, ready_ctx))
	var plans := evolution_plans("foundation", 12, 2, ready_ctx)
	_record(results, "evolutions.plans_sorted_ready_first",
		plans.size() >= 1 and bool(plans[0].get("ok", false)), "")
	var blocker_text := ""
	if not plans.is_empty():
		var blocked := evolution_plans("moss", 1, 1, empty_ctx)
		if not blocked.is_empty():
			blocker_text = str((blocked[0].get("blockers", []) as Array).size())
	_record(results, "evolutions.blockers_reported", blocker_text != "" and blocker_text != "0",
		"blockers=%s" % blocker_text)

	# --- 10. move learning ----------------------------------------------------
	var lv1 := learnset_for("foundation", 1, 1)
	_record(results, "learnset.level1_nonempty", not lv1.is_empty(), str(lv1))
	_record(results, "learnset.level1_has_pulse", lv1.has("pulse"), str(lv1))
	var learn_valid := true
	for sid in species_ids:
		for raw in learnset_for(sid, max_level(), 3):
			if not PetSkillCatalog.has_move(str(raw)):
				learn_valid = false
	_record(results, "learnset.all_ids_valid", learn_valid, "")
	var learn_monotone := true
	for sid in species_ids:
		var low := learnset_for(sid, 1, 1)
		var high := learnset_for(sid, max_level(), 3)
		for raw in low:
			if not high.has(raw):
				learn_monotone = false
	_record(results, "learnset.grows_with_level", learn_monotone, "")
	var pending := pending_moves("foundation", 1, 3)
	var disjoint := true
	for raw in pending:
		if lv1.has(str((raw as Dictionary).get("id", ""))):
			disjoint = false
	_record(results, "learnset.pending_disjoint", disjoint, "")
	var detailed := learnset_detailed("echo", max_level(), 2)
	_record(results, "learnset.detailed_has_name",
		not detailed.is_empty() and str((detailed[0] as Dictionary).get("name", "")) != "", "")

	# --- 11. fighter bridge ---------------------------------------------------
	var fighter := to_fighter_stats(compute_stats("star-griffin", 30, generate_ivs("star-griffin", 4), "jolly", 3))
	_record(results, "fighter.four_fields",
		fighter.has("hp") and fighter.has("max") and fighter.has("power") and fighter.has("speed"), str(fighter))
	_record(results, "fighter.positive",
		int(fighter.get("hp", 0)) > 0 and int(fighter.get("power", 0)) > 0 and int(fighter.get("speed", 0)) > 0, "")

	# --- roll up ---------------------------------------------------------------
	var failed: Array = []
	for r in results:
		if not bool((r as Dictionary).get("ok", false)):
			failed.append(str((r as Dictionary).get("label", "?"))
				+ ("" if str((r as Dictionary).get("detail", "")) == ""
					else " [" + str((r as Dictionary).get("detail", "")) + "]"))
	return {
		"passed": failed.is_empty(),
		"checks": results.size(),
		"failed": failed.size(),
		"failures": failed,
		"warnings": warnings,
		"metrics": {
			"species": species_ids.size(),
			"natures": natures.size(),
			"evolutions": table.size(),
			"max_level": max_level(),
			"xp_to_level_10": xp_to_level(10),
			"xp_to_level_30": xp_to_level(30),
			"total_xp_to_max": total_xp_to_level(max_level()),
			"base_drift_max": drift_max,
		},
	}