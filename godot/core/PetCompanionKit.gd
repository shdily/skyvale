class_name PetCompanionKit
extends RefCounted
## Integration facade for the Skyvale gameplay layer.
##
## Four independent leaf modules landed from the gameplay push — PetGrowthSystem
## (IVs / natures / XP / evolution), PetCaptureSystem (balls and catch rates),
## PetDexSystem (encounter + capture tracking) and PetStatusSystem (ailments, stat
## stages, weather and terrain). Each is pure logic and each was reachable only
## from its own self-check, which left them orphaned in the reachability gate.
##
## Rather than sprinkle four separate call sites, this facade gives the rest of the
## game one entry point per gameplay action. Callers stay unaware of which module
## answers, so a future module can be swapped without touching the UI or the
## WorldState bridge.
##
## Design note: this is deliberately a *bridge*, not a fifth system. It holds no
## rules of its own beyond sequencing — every number still comes from the module
## that owns it, so the self-checks in those modules remain the source of truth.


## The four module scripts, resolved lazily. A preload here would create a hard
## load-order dependency for no benefit, and Godot's ResourceCache makes the repeat
## lookup free.
const _MODULES := {
	"growth": "res://core/PetGrowthSystem.gd",
	"capture": "res://core/PetCaptureSystem.gd",
	"dex": "res://core/PetDexSystem.gd",
	"status": "res://core/PetStatusSystem.gd",
}

## How many encounters of a species count as "field familiarity" for the capture
## bonus. The reference game keys this off a regional dex; here it is tied to the
## knowledge the player has already gathered about that habitat, which is the
## project's own twist on the mechanic.
const FAMILIARITY_ENCOUNTERS := 3


static func _module(key: String) -> Variant:
	if not _MODULES.has(key):
		return null
	var sc: Variant = load(_MODULES[key])
	if not is_instance_valid(sc):
		return null
	return sc


# ==============================================================================
# Individual profile & growth
# ==============================================================================


## The full per-pet profile the save system should store: species, seed, IVs and
## nature. Recomputing from (species_id, seed) reproduces it exactly, so the save
## only needs to persist the seed.
static func profile_for(species_id: String, seed: int = 0) -> Dictionary:
	var g: Variant = _module("growth")
	if g == null:
		return {}
	return g.call("individual_for", species_id, seed) as Dictionary


## Final six-stat block for a pet, applying IVs, nature and rank. This is what a
## battle should read instead of the flat rank-derived numbers.
static func stats_for(species_id: String, level: int, rank: int, seed: int = 0) -> Dictionary:
	var g: Variant = _module("growth")
	if g == null:
		return {}
	var ind := g.call("individual_for", species_id, seed) as Dictionary
	if ind.is_empty():
		return {}
	var ivs: Dictionary = ind.get("ivs", {}) as Dictionary
	var nature := str(ind.get("nature", ""))
	return g.call("compute_stats", species_id, level, ivs, nature, rank) as Dictionary


## The species' starting move list, so a newly acquired pet arrives with real
## catalogue moves rather than only the legacy four.
static func starter_moves(species_id: String) -> Array:
	var g: Variant = _module("growth")
	if g == null:
		return []
	var elem := str(g.call("element_of", species_id))
	var cat: Variant = _module("growth")
	# The catalogue is a separate leaf; resolve it directly to keep this facade from
	# depending on the battle engine.
	var sc: Variant = load("res://core/PetSkillCatalog.gd")
	if not is_instance_valid(sc):
		return []
	return sc.call("starter_moves_for", species_id, elem) as Array


## Evolution check. Returns the target species id, or "" when no evolution fires.
## `context` may carry level, rank, chapters mastered and element affinity.
static func evolution_target(species_id: String, level: int, rank: int, context: Dictionary = {}) -> String:
	var g: Variant = _module("growth")
	if g == null:
		return ""
	return str(g.call("check_evolution", species_id, level, rank, context))


# ==============================================================================
# Capture
# ==============================================================================


## Attempts one throw. Returns the shake count for the catch animation plus the
## reason string the overlay shows on failure.
static func attempt_capture(target_state: Dictionary, ball_id: String, context: Dictionary = {}) -> Dictionary:
	var c: Variant = _module("capture")
	if c == null:
		return {"success": false, "shakes": 0, "reason": "捕能系统未就绪"}
	# Fold field familiarity into the context so the capture module can reward a
	# player who has already studied this species without knowing about the dex.
	var ctx := context.duplicate(true)
	if not ctx.has("familiarity") and ctx.has("encounter_count"):
		ctx["familiarity"] = float(clampi(int(ctx["encounter_count"]) / FAMILIARITY_ENCOUNTERS, 0, 1))
	return c.call("throw_ball", target_state, ball_id, ctx) as Dictionary


## Data the WorldState bridge should apply after a successful catch.
static func capture_reward(species_id: String, context: Dictionary = {}) -> Dictionary:
	var c: Variant = _module("capture")
	if c == null:
		return {}
	return c.call("on_capture_success", species_id, context) as Dictionary


## Capture-ball catalogue for the battle item row.
static func capture_balls() -> Array:
	var c: Variant = _module("capture")
	if c == null:
		return []
	return c.call("ball_ids") as Array


# ==============================================================================
# Dex
# ==============================================================================


## Per-species dex state: unseen / encountered / captured. Drives the album UI.
static func dex_overview(owned: Dictionary, encountered: Dictionary) -> Dictionary:
	var d: Variant = _module("dex")
	if d == null:
		return {}
	return d.call("dex_state", owned, encountered) as Dictionary


## Completion fraction plus the milestone thresholds, so the album can show a
## progress bar and the next reward in one call.
static func dex_progress(owned_count: int, total: int) -> Dictionary:
	var d: Variant = _module("dex")
	if d == null:
		return {"completion": 0.0, "milestones": []}
	return {"completion": float(d.call("completion", owned_count, total)),
		"milestones": d.call("milestones")}


## What a species entry reveals. Uncaptured entries hide description and moves, the
## same withholding the reference game uses to make catching feel like progress.
static func dex_entry(species_id: String, encountered_count: int, captured: bool) -> Dictionary:
	var d: Variant = _module("dex")
	if d == null:
		return {}
	return d.call("entry_for", species_id, encountered_count, captured) as Dictionary


# ==============================================================================
# Status, weather and terrain
# ==============================================================================


## Applies an ailment or buff to a fighter. Returns the mutated entity plus any
## immunity or refresh note the overlay should surface.
static func apply_condition(entity: Dictionary, condition_id: String, turns: int = 2,
		rng: RandomNumberGenerator = null, state: Dictionary = {}) -> Dictionary:
	var s: Variant = _module("status")
	if s == null:
		return entity
	return s.call("apply", entity, condition_id, turns, rng, state) as Dictionary


## End-of-turn resolution: attrition damage, sleep countdown, confusion self-hit.
static func tick_conditions(entity: Dictionary, rng: RandomNumberGenerator = null) -> Dictionary:
	var s: Variant = _module("status")
	if s == null:
		return {"damage": 0, "expired": [], "triggered": [], "entity": entity}
	return s.call("tick", entity, rng) as Dictionary


## Clears one ailment, or every ailment when `condition_id` is empty.
static func clear_condition(entity: Dictionary, condition_id: String = "") -> Array:
	var s: Variant = _module("status")
	if s == null:
		return []
	if condition_id == "":
		return s.call("cure_all", entity) as Array
	if bool(s.call("cure", entity, condition_id)):
		return [condition_id]
	return []


## Starts or replaces the battle weather.
static func set_weather(state: Dictionary, weather_id: String) -> Dictionary:
	var s: Variant = _module("status")
	if s == null:
		return state
	return s.call("apply_weather", state, weather_id) as Dictionary


## Starts or replaces the battlefield terrain.
static func set_terrain(state: Dictionary, terrain_id: String) -> Dictionary:
	var s: Variant = _module("status")
	if s == null:
		return state
	return s.call("apply_terrain", state, terrain_id) as Dictionary


## Damage multiplier a move takes from the active weather, used by the battle
## kernel before it resolves the hit.
static func weather_power_multiplier(weather_id: String, move_element: String) -> float:
	var s: Variant = _module("status")
	if s == null:
		return 1.0
	var out: Variant = s.call("weather_damage_multiplier", weather_id, move_element)
	return float(out) if (out is float or out is int) else 1.0


# ==============================================================================
# Self-verification
# ==============================================================================


## Confirms every module resolves and answers a trivial call. Returns a Dictionary
## with `ok`, `passed`, `failed` and the per-module status, so a regression in any
## one module shows up here rather than as a silent no-op in battle.
static func self_check() -> Dictionary:
	var passed := 0
	var failed := 0
	var detail: Dictionary = {}

	for key in _MODULES.keys():
		var m: Variant = _module(str(key))
		if m == null:
			detail[str(key)] = "load failed"
			failed += 1
			continue
		var sc: Variant = m
		if sc.has_method("self_check"):
			var out: Variant = sc.call("self_check")
			var ok := true
			if out is Dictionary:
				var od := out as Dictionary
				ok = bool(od.get("ok", od.get("passed", false)))
			detail[str(key)] = "self_check ok=%s" % str(ok)
			if ok:
				passed += 1
			else:
				failed += 1
		else:
			detail[str(key)] = "no self_check"
			failed += 1

	# Smoke-test the facade's own wiring with deterministic inputs.
	var prof := profile_for("foundation", 7)
	if not prof.is_empty():
		passed += 1
	else:
		failed += 1
		detail["facade.profile_for"] = "empty profile"

	var sm := starter_moves("foundation")
	if sm.has("pulse"):
		passed += 1
	else:
		failed += 1
		detail["facade.starter_moves"] = "missing pulse anchor"

	var balls := capture_balls()
	if not balls.is_empty():
		passed += 1
	else:
		failed += 1
		detail["facade.capture_balls"] = "no balls listed"

	return {"ok": failed == 0, "passed": passed, "failed": failed, "modules": detail}