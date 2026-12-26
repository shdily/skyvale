extends Node
## Global event bus and live gameplay progression snapshot shared across World,
## Core Gameplay, AI Knowledge Labs, and Mobile UI.

signal state_changed()
signal weather_changed(weather_id: String)
signal time_of_day_changed(hour_0_24: float)
signal region_changed(region_id: String, region_name: String)
signal companion_switched(companion_id: String)
signal party_updated(party_ids: Array)
signal interactable_focused(prompt: Dictionary)
signal battle_requested(enemy_id: String, context: Dictionary)
signal battle_finished(result: Dictionary)
signal training_requested(companion_id: String)
signal knowledge_trial_requested(node_id: String)
signal sanctuary_transition_requested(sanctuary_id: String)
signal sanctuary_exited()
signal castle_hall_toggled(inside: bool, castle_name: String)
signal teleport_requested(world_pos: Vector3, label: String)
signal toast_requested(message: String)
signal player_chunk_changed(chunk_coord: Vector2i)
signal relic_unlocked(relic_id: String, relic_data: Dictionary)
signal habitat_discovered(habitat_id: String, info: Variant)
signal habitat_visit_requested(habitat_id: String)
signal habitat_visited(habitat_id: String, tier: int, summary: Dictionary)
signal tidal_echo_act_cleared(act_key: String, summary: Dictionary)
signal lab_requested(scene_id: String)
signal lab_exited(scene_id: String)
# --- UI-PORT 琥珀补全新增信号 (appended, existing signals untouched) ---
signal ship_module_upgraded(module_key: String, new_level: int)
signal hall_trial_cleared(hall_key: String, stage: int, reward_shards: int)
signal scene_passage_requested(destination: String, cancelable: bool)
signal voyage_entry_recorded(entry: Dictionary)
signal world_preferences_changed()
signal wild_capture_succeeded(proof: Dictionary)
signal companion_captured(comp_id: String, tuning: int)
signal habitat_visit_finished(habitat_id: String, tier: int, reward: Dictionary)

const SANCTUARY_RELIC_FALLBACKS: Dictionary = {
	"dawn-cavern": {
		"id": "relic-cavern-core",
		"name": "晶窟共鸣核",
		"summary": "护势上限 +25",
		"bonusShield": 25,
	},
	"waterfall-grotto": {
		"id": "relic-foam-wings",
		"name": "水帘流光翼",
		"summary": "行进速度 +12%",
		"bonusSpeed": 0.12,
	},
	"mirror-illusion": {
		"id": "relic-prism-charm",
		"name": "幻镜折光佩",
		"summary": "伙伴技能冷却 -18%",
		"cooldownReduction": 0.18,
	},
	"tide-echo-ruins": {
		"id": "relic-astrolabe-seal",
		"name": "残响星盘印",
		"summary": "精灵灵力 +10",
		"bonusDamage": 10,
	},
	"amber-greenhouse": {
		"id": "relic-amber-dew",
		"name": "花房暖阳露",
		"summary": "护势上限 +20 · 移速 +6%",
		"bonusShield": 20,
		"bonusSpeed": 0.06,
	},
	"starlight-observatory": {
		"id": "relic-star-orrery",
		"name": "天象星轨仪",
		"summary": "精灵灵力 +12 · 冷却 -10%",
		"bonusDamage": 12,
		"cooldownReduction": 0.10,
	},
}

const SANCTUARY_COMPANION_FALLBACKS: Dictionary = {
	"dawn-cavern": "cavern-spark",
	"waterfall-grotto": "foam-fin",
	"mirror-illusion": "prism-moth",
	"tide-echo-ruins": "astral-echo",
	"amber-greenhouse": "petal-sprite",
	"starlight-observatory": "comet-owl",
}

const HABITAT_META_FALLBACKS: Dictionary = {
	"seed-hollow": {"name": "籽铃坡", "pet_id": "seedbell", "pet_name": "芽铃兽"},
	"shale-creek": {"name": "潮纹溪", "pet_id": "shale", "pet_name": "砾潮龟"},
	"wind-perch": {"name": "风羽台", "pet_id": "swift", "pet_name": "折羽雀"},
	"amber-meadow": {"name": "晴穗花坪", "pet_id": "sun-fawn", "pet_name": "晴穗鹿"},
	"lantern-grove": {"name": "萤灯樱涧", "pet_id": "mist-kitsune", "pet_name": "岚雾狐"},
	"astral-cliff": {"name": "星落风崖", "pet_id": "star-griffin", "pet_name": "星羽鹫"},
}

const HABITAT_DISCOVERY_XP: int = 30
const HABITAT_DISCOVERY_SHARDS: int = 15
const HABITAT_DISCOVERY_BOND: int = 10
const HABITAT_VISIT_XP: int = 20
const HABITAT_VISIT_SHARDS: Array[int] = [8, 12, 16]

# Virtual touch inputs written by Mobile HUD and consumed by PlayerController
var touch_move_vec: Vector2 = Vector2.ZERO
var touch_look_delta: Vector2 = Vector2.ZERO
var touch_sprint: bool = false
var touch_jump_pressed: bool = false
var touch_dodge_pressed := false
var touch_flight_pressed: bool = false
var touch_interact_pressed: bool = false
var touch_skill_pressed: bool = false

# World atmosphere state
var current_weather: String = "clear"
var time_of_day: float = 10.5
var current_region_id: String = "sector-start"
var current_chunk: Vector2i = Vector2i.ZERO
var in_sanctuary_id: String = ""
var in_castle_name: String = ""
var ui_modal_open: bool = false

# Persistent player progression snapshot
var level: int = 3
var xp: int = 120
var shards: int = 180
var max_shield: int = 110
var cannon_damage: int = 24
var active_companion: String = "foundation"
var companions_owned: Dictionary = {
	"foundation": 1,
	"echo": 1,
	"moss": 1,
}
var battle_order: Array = ["foundation", "echo", "moss"]
var companion_training: Dictionary = {}
## Per-companion identity seed. PetGrowthSystem derives IVs and nature from
## (species_id, seed), so persisting the seed is enough to reproduce a pet exactly —
## no need to store 6 IV numbers per creature. Absent for legacy saves; those get a
## deterministic seed on first read via get_companion_seed().
var companion_seeds: Dictionary = {}
## Per-companion experience level, independent of the 1..3 rank (which is a
## training-quality tier). Level drives the stat curve and the evolution gate.
var companion_levels: Dictionary = {}
## Per-companion banked experience toward the next level.
var companion_xp: Dictionary = {}
## The four moves a companion carries into battle, chosen from its learnset.
## Keyed by species id; PartySetupOverlay writes it and PetBattleEngine reads it
## when preparing a fighter, so a loadout survives a scene reload.
var companion_loadouts: Dictionary = {}
var mastered_knowledge: Dictionary = {}
var cleared_sanctuaries: Dictionary = {}
var defeated_enemies: Dictionary = {}
var unlocked_relics: Dictionary = {}
var discovered_habitats: Dictionary = {}
var habitat_visits: Dictionary = {}
var habitat_bond: Dictionary = {}
var tidal_echo_acts: Dictionary = {}
var player_position: Vector3 = Vector3(0.0, 6.2, 26.0)
## 道馆挑战进度：gym_id -> {defeated: bool, attempts: int, wins: int, losses: int, best_turn: int}。
## 徽章归属由 defeated 派生（gym_badges 不单独存，避免双写不一致）。
var gym_progress: Dictionary = {}
## PVP 天梯档案（RankingSystem.default_profile 形状）。
var pvp_profile: Dictionary = {}
## 宠物公园/牧场状态（PetParkSystem.read_state 形状）：
## {pets: {pet_id: {bond, stamina, mood, hygiene, tired, last_*_day}}, daily, food, best_catch, pending_catch}。
## 旧档无此键 → 空字典，PetParkSystem.read_state 安全降级。
var pet_park: Dictionary = {}

# --- UI-PORT 琥珀补全新增状态 (appended) ---
## Traveler-kit upgrade levels per ship module key (cannon/thruster/shield/radar).
var ship_upgrades: Dictionary = {"cannon": 0, "thruster": 0, "shield": 0, "radar": 0}
## Castle-hall dial progress: hall_key -> verified stage count (0..3).
var hall_progress: Dictionary = {}
## Session voyage journal (newest last, hard-capped at 64 entries).
var voyage_journal: Array = []
var _voyage_journal_seq: int = 0
## Audio/controls preferences mirroring worldPreferenceStore.ts defaults.
const DEFAULT_WORLD_PREFERENCES: Dictionary = {
	"volumes": {"master": 0.62, "music": 0.42, "effects": 0.70},
	"sensitivity": 1.0,
	"captions": 1.0,
	"colors": "standard",
	"keys": {
		"forward": "w", "back": "s", "left": "a", "right": "d", "sprint": "shift",
		"strike": " ", "dodge": "q", "jump": "j", "interact": "f", "companion": "e",
		"ride": "r", "photo": "p", "stations": "k", "workshop": "u",
	},
}
var world_preferences: Dictionary = DEFAULT_WORLD_PREFERENCES.duplicate(true)

func consume_look_delta() -> Vector2:
	var d := touch_look_delta
	touch_look_delta = Vector2.ZERO
	return d

func set_weather(weather_id: String) -> void:
	if current_weather == weather_id:
		return
	current_weather = weather_id
	weather_changed.emit(weather_id)

func set_time_of_day(hour_val: float) -> void:
	time_of_day = fposmod(hour_val, 24.0)
	time_of_day_changed.emit(time_of_day)

func switch_companion(comp_id: String) -> void:
	if not companions_owned.has(comp_id):
		return
	active_companion = comp_id
	companion_switched.emit(comp_id)
	state_changed.emit()

## Deterministic identity seed for a companion. Legacy saves have no stored seed;
## deriving one from the species id keeps every existing companion reproducible
## without forcing a migration.
func get_companion_seed(comp_id: String) -> int:
	if companion_seeds.has(comp_id):
		return int(companion_seeds[comp_id])
	# FNV-1a over the species id: stable across sessions and independent of
	# Godot's hash() salt, so a seed written today still resolves tomorrow.
	var h: int = 2166136261
	for i in range(comp_id.length()):
		h = (h ^ int(comp_id.unicode_at(i))) * 16777619 & 0x7FFFFFFF
		if h < 0:
			h = -h
	companion_seeds[comp_id] = h
	return h


## Experience level for a companion, defaulting to 1 for anything untracked.
func get_companion_level(comp_id: String) -> int:
	return maxi(1, int(companion_levels.get(comp_id, 1)))


## Grants experience to a companion and applies any levels it earns. Returns the
## post-grant {level, xp, levels_gained} block so callers can surface a level-up.
func grant_companion_experience(comp_id: String, gained: int) -> Dictionary:
	if not companions_owned.has(comp_id):
		return {"level": 1, "xp": 0, "levels_gained": 0}
	var growth: Variant = load("res://core/PetGrowthSystem.gd")
	if not is_instance_valid(growth):
		return {"level": get_companion_level(comp_id), "xp": 0, "levels_gained": 0}
	var lv := get_companion_level(comp_id)
	var cur_xp := maxi(0, int(companion_xp.get(comp_id, 0)))
	var out: Dictionary = growth.call("add_experience", lv, cur_xp, maxi(0, gained)) as Dictionary
	companion_levels[comp_id] = int(out.get("level", lv))
	companion_xp[comp_id] = int(out.get("xp", 0))
	state_changed.emit()
	return out


## Experience this companion earns from mastering a knowledge node. Chapter weight
## is applied inside PetGrowthSystem via the knowledge graph.
func grant_knowledge_experience(comp_id: String, node_id: String) -> Dictionary:
	var growth: Variant = load("res://core/PetGrowthSystem.gd")
	if not is_instance_valid(growth):
		return {"level": get_companion_level(comp_id), "xp": 0, "levels_gained": 0}
	var amount: int = int(growth.call("xp_for_knowledge", node_id))
	return grant_companion_experience(comp_id, amount)


func add_companion(comp_id: String, rank: int = 1) -> void:
	if not companions_owned.has(comp_id):
		companions_owned[comp_id] = maxi(1, rank)
		# Seed the individual profile and level so a fresh companion is a distinct
		# creature from the moment it joins, not a clone of its species.
		get_companion_seed(comp_id)
		if not companion_levels.has(comp_id):
			companion_levels[comp_id] = 1
		if battle_order.size() < 6 and not battle_order.has(comp_id):
			battle_order.append(comp_id)
		party_updated.emit(battle_order)
	else:
		companions_owned[comp_id] = mini(3, int(companions_owned[comp_id]) + 1)
	state_changed.emit()

func set_battle_order(order: Array) -> void:
	var cleaned: Array = []
	for id in order:
		var s := str(id)
		if companions_owned.has(s) and not cleaned.has(s) and cleaned.size() < 6:
			cleaned.append(s)
	if cleaned.is_empty():
		cleaned.append(active_companion)
	battle_order = cleaned
	party_updated.emit(battle_order)
	state_changed.emit()

func record_knowledge_mastered(node_id: String) -> void:
	var first_time: bool = not mastered_knowledge.get(node_id, false)
	mastered_knowledge[node_id] = true
	if first_time:
		xp += 90
		shards += 45
		_check_level_up()
	state_changed.emit()

func record_training_result(comp_id: String, input_dict: Dictionary, summary_dict: Dictionary, cost: int) -> void:
	shards = maxi(0, shards - cost)
	companion_training[comp_id] = {
		"input": input_dict.duplicate(true),
		"summary": summary_dict.duplicate(true),
	}
	if summary_dict.get("quality", "") == "converged":
		var cur_rank: int = int(companions_owned.get(comp_id, 1))
		if cur_rank < 3:
			companions_owned[comp_id] = cur_rank + 1
	state_changed.emit()

func record_enemy_defeated(enemy_id: String, reward_xp: int, reward_shards: int, capture_comp_id: String = "") -> void:
	defeated_enemies[enemy_id] = int(defeated_enemies.get(enemy_id, 0)) + 1
	xp += reward_xp
	shards += reward_shards
	_check_level_up()
	if capture_comp_id != "":
		add_companion(capture_comp_id, 1)
		record_pet_capture(capture_comp_id)
	state_changed.emit()


## 记录一场道馆挑战的结果。胜利写徽章 + 碎片 + 称号来源；败北只累计场次。
## gym_progress[gym_id] = {defeated, attempts, wins, losses, best_turn}。
## 返回 {first_clear: bool, cores: int, badge: String, title: String}。
func record_gym_result(gym_id: String, won: bool, reward_cores: int = 0,
		badge: String = "", title: String = "", turn: int = 0) -> Dictionary:
	var prog: Dictionary = gym_progress.get(gym_id, {})
	if prog.is_empty():
		prog = {"defeated": false, "attempts": 0, "wins": 0, "losses": 0, "best_turn": 0}
	prog["attempts"] = int(prog.get("attempts", 0)) + 1
	var first_clear := false
	var cores := 0
	if won:
		prog["wins"] = int(prog.get("wins", 0)) + 1
		first_clear = not bool(prog.get("defeated", false))
		prog["defeated"] = true
		# 最佳回合数：只在首通或刷新纪录时记。
		var best := int(prog.get("best_turn", 0))
		if turn > 0 and (best == 0 or turn < best):
			prog["best_turn"] = turn
		if first_clear:
			cores = reward_cores
			shards += cores
			_check_level_up()
	else:
		prog["losses"] = int(prog.get("losses", 0)) + 1
	gym_progress[gym_id] = prog
	state_changed.emit()
	return {"first_clear": first_clear, "cores": cores, "badge": badge, "title": title}


## PVP 天梯：结算一场对战并写回档案。返回 {profile, delta, new_mmr}。
func record_pvp_match(opponent_mmr: int, won: bool) -> Dictionary:
	var rs: Variant = load("res://core/RankingSystem.gd")
	if not is_instance_valid(rs):
		return {"profile": pvp_profile, "delta": 0, "new_mmr": int(pvp_profile.get("mmr", 1200))}
	var profile: Dictionary = pvp_profile if not pvp_profile.is_empty() else rs.call("default_profile")
	var res: Dictionary = rs.call("rate_match", profile, opponent_mmr, won)
	pvp_profile = res["profile"] as Dictionary
	state_changed.emit()
	return res


## 宠物公园互动统一入口：校验归属 → 调 PetParkSystem 纯函数 → 写回 pet_park → 发信号。
## kind: "feed" / "play" / "clean" / "buy_food" / "catch_start" / "catch_finish" / "catch_cancel"。
## payload 可选键：item_id（feed/buy_food）、picks（catch_finish）、day（测试注入，缺省系统日期）。
## 返回 PetParkSystem 的结果字典（含 ok/message/state）。
func record_park_interaction(pet_id: String, kind: String, payload: Dictionary = {}) -> Dictionary:
	if kind == "":
		return {"ok": false, "message": "参数不完整"}
	var park: Variant = load("res://core/PetParkSystem.gd")
	if not is_instance_valid(park):
		return {"ok": false, "message": "宠物公园暂不可用"}
	# 归属校验（buy_food 是背包行为：不要求选中伙伴，也不校验归属）。
	if kind != "buy_food":
		if pet_id == "":
			return {"ok": false, "message": "还没有选中伙伴"}
		if not companions_owned.has(pet_id):
			return {"ok": false, "message": "还没有这位伙伴"}
	var day := str(payload.get("day", ""))
	if day == "":
		day = park.call("today_key")
	var state: Dictionary = park.call("read_state", pet_park)
	var res: Dictionary = {}
	match kind:
		"feed":
			res = park.call("feed", state, pet_id, str(payload.get("item_id", "sweet-berry")), day)
		"play":
			res = park.call("play", state, pet_id, day)
		"clean":
			res = park.call("clean", state, pet_id, day)
		"buy_food":
			var bid := str(payload.get("item_id", ""))
			var fdef: Dictionary = park.call("food_def", bid)
			if fdef.is_empty():
				return {"ok": false, "message": "补给箱里没有这种东西"}
			var cost := int(fdef.get("cost", 0))
			if shards < cost:
				return {"ok": false, "message": "回响碎片不足（需要 %d，当前 %d）" % [cost, shards]}
			res = park.call("buy_food", state, bid)
			if bool(res.get("ok", false)):
				shards = maxi(0, shards - int(res.get("cost", cost)))
		"catch_start":
			res = park.call("start_catch_game", state, pet_id, day)
		"catch_finish":
			var picks: Variant = payload.get("picks", [])
			res = park.call("finish_catch_game", state, picks if picks is Array else [], day)
		"catch_cancel":
			res = park.call("cancel_catch_game", state)
		_:
			return {"ok": false, "message": "未知的互动类型"}
	if bool(res.get("ok", false)):
		pet_park = res.get("state", state) as Dictionary
		state_changed.emit()
	return res


## 某宠当前战斗加成（伤害/暴击/速度），供 PetBattleEngine 消费；只读不写档。
func pet_park_combat_bonus(pet_id: String) -> Dictionary:
	var park: Variant = load("res://core/PetParkSystem.gd")
	if not is_instance_valid(park):
		return {"bond": 0, "damage_bonus": 0.0, "crit_chance": 0.0, "speed_bonus": 0.0}
	var state: Dictionary = park.call("read_state", pet_park)
	return park.call("combat_bonus", state, pet_id)


## 已获得的徽章 id 列表（按 badgeOrder 顺序）。
func gym_badges() -> Array:
	var out: Array = []
	var gd: Variant = get_node_or_null("/root/GameData")
	var order: Array = []
	if gd != null:
		order = gd.get("gym_badge_order") as Array if gd.get("gym_badge_order") is Array else []
	for badge in order:
		var b := str(badge)
		for gym_id in gym_progress.keys():
			var prog: Variant = gym_progress[gym_id]
			if prog is Dictionary and bool(prog.get("defeated", false)):
				# 需要 gym_id → badge 映射；GameData 已按 id 索引。
				var gym: Dictionary = gd.get_gym(str(gym_id)) if gd.has_method("get_gym") else {}
				if str(gym.get("badge", "")) == b:
					out.append(b)
					break
	return out


## Species the player has met but not necessarily caught. The dex needs this
## separately from `companions_owned` because an encounter is what unlocks the
## silhouette, name and habitat — catching is what unlocks the description.
var pet_encounters: Dictionary = {}
## How many times each species has been caught.
var pet_captures: Dictionary = {}


## Records a sighting. Safe to call repeatedly; the dex counts occurrences and the
## capture system turns that count into a familiarity bonus.
func record_pet_encounter(species_id: String) -> void:
	if species_id == "":
		return
	pet_encounters[species_id] = int(pet_encounters.get(species_id, 0)) + 1
	state_changed.emit()


## Records a successful catch alongside the ownership change.
func record_pet_capture(species_id: String) -> void:
	if species_id == "":
		return
	pet_captures[species_id] = int(pet_captures.get(species_id, 0)) + 1
	# A caught species has by definition been encountered at least once.
	if not pet_encounters.has(species_id):
		pet_encounters[species_id] = 1
	state_changed.emit()


## How many times the player has met a species. The capture system reads this for
## the knowledge-familiarity bonus that ties catching back to exploration.
func pet_encounter_count(species_id: String) -> int:
	return int(pet_encounters.get(species_id, 0))

func _get_game_data_node() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree and (loop as SceneTree).root != null:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null

func _resolve_sanctuary_relic(sanctuary_id: String) -> Dictionary:
	var gd := _get_game_data_node()
	if gd != null and gd.has_method("get_sanctuary"):
		var sdef: Variant = gd.call("get_sanctuary", sanctuary_id)
		if sdef is Dictionary and (sdef as Dictionary).get("relic") is Dictionary:
			return ((sdef as Dictionary)["relic"] as Dictionary).duplicate(true)
	if SANCTUARY_RELIC_FALLBACKS.has(sanctuary_id):
		return (SANCTUARY_RELIC_FALLBACKS[sanctuary_id] as Dictionary).duplicate(true)
	return {}

func _resolve_relic_by_id(relic_id: String) -> Dictionary:
	var gd := _get_game_data_node()
	if gd != null and gd.get("sanctuaries") is Array:
		for s_var in gd.get("sanctuaries") as Array:
			if s_var is Dictionary and (s_var as Dictionary).get("relic") is Dictionary:
				var rel: Dictionary = (s_var as Dictionary)["relic"] as Dictionary
				if str(rel.get("id", "")) == relic_id:
					return rel.duplicate(true)
	for s_key in SANCTUARY_RELIC_FALLBACKS.keys():
		var rel: Dictionary = SANCTUARY_RELIC_FALLBACKS[s_key] as Dictionary
		if str(rel.get("id", "")) == relic_id:
			return rel.duplicate(true)
	return {}

func has_relic(relic_id: String) -> bool:
	return bool(unlocked_relics.get(relic_id, false))

func unlock_relic(relic_id: String, relic_data: Dictionary = {}) -> bool:
	if relic_id == "" or bool(unlocked_relics.get(relic_id, false)):
		return false
	var resolved: Dictionary = relic_data.duplicate(true) if not relic_data.is_empty() else _resolve_relic_by_id(relic_id)
	if not resolved.has("id"):
		resolved["id"] = relic_id
	unlocked_relics[relic_id] = true
	var bonus_shield := int(resolved.get("bonusShield", resolved.get("bonus_shield", 0)))
	var bonus_damage := int(resolved.get("bonusDamage", resolved.get("bonus_damage", 0)))
	if bonus_shield > 0:
		max_shield += bonus_shield
	if bonus_damage > 0:
		cannon_damage += bonus_damage
	relic_unlocked.emit(relic_id, resolved)
	state_changed.emit()
	return true

func get_relic_bonuses() -> Dictionary:
	var bonus_shield: int = 0
	var bonus_speed: float = 0.0
	var bonus_damage: int = 0
	var cooldown_reduction: float = 0.0
	var relic_ids: Array[String] = []
	for rid_var in unlocked_relics.keys():
		var rid := str(rid_var)
		if not bool(unlocked_relics[rid]):
			continue
		relic_ids.append(rid)
		var rel := _resolve_relic_by_id(rid)
		bonus_shield += int(rel.get("bonusShield", rel.get("bonus_shield", 0)))
		bonus_speed += float(rel.get("bonusSpeed", rel.get("bonus_speed", 0.0)))
		bonus_damage += int(rel.get("bonusDamage", rel.get("bonus_damage", 0)))
		cooldown_reduction += float(rel.get("cooldownReduction", rel.get("cooldown_reduction", 0.0)))
	return {
		"bonus_shield": bonus_shield,
		"bonus_speed": bonus_speed,
		"bonus_damage": bonus_damage,
		"cooldown_reduction": cooldown_reduction,
		"cooldown_scale": maxf(0.6, 1.0 - cooldown_reduction),
		"speed_multiplier": 1.0 + bonus_speed,
		"relic_ids": relic_ids,
	}

func record_sanctuary_clear(sanctuary_id: String, reward_xp: int, reward_shards: int, exclusive_comp_id: String = "") -> void:
	var count: int = int(cleared_sanctuaries.get(sanctuary_id, 0))
	cleared_sanctuaries[sanctuary_id] = count + 1
	xp += reward_xp
	shards += reward_shards
	_check_level_up()
	var comp_id := exclusive_comp_id
	if comp_id == "" and count == 0:
		var gd := _get_game_data_node()
		if gd != null and gd.has_method("get_sanctuary"):
			var sdef: Variant = gd.call("get_sanctuary", sanctuary_id)
			if sdef is Dictionary:
				comp_id = str((sdef as Dictionary).get("exclusiveCompanionId", ""))
		if comp_id == "":
			comp_id = str(SANCTUARY_COMPANION_FALLBACKS.get(sanctuary_id, ""))
	if comp_id != "":
		add_companion(comp_id, 1)
	var relic := _resolve_sanctuary_relic(sanctuary_id)
	if not relic.is_empty():
		var rid := str(relic.get("id", ""))
		if rid != "":
			unlock_relic(rid, relic)
	state_changed.emit()

func _normalize_habitat_id(raw_id: String) -> String:
	var key := raw_id.strip_edges().to_lower()
	if key == "tide-creek":
		return "shale-creek"
	var gd := _get_game_data_node()
	if gd != null:
		if gd.has_method("get_habitat"):
			var hdef: Variant = gd.call("get_habitat", key)
			if hdef is Dictionary and not (hdef as Dictionary).is_empty():
				return key
		elif gd.get("habitats") is Array:
			for h_var in gd.get("habitats") as Array:
				if h_var is Dictionary and str((h_var as Dictionary).get("id", "")).to_lower() == key:
					return key
	if HABITAT_META_FALLBACKS.has(key):
		return key
	return ""

func _resolve_habitat_meta(norm_id: String) -> Dictionary:
	var gd := _get_game_data_node()
	if gd != null and gd.get("habitats") is Array:
		for h_var in gd.get("habitats") as Array:
			if h_var is Dictionary and str((h_var as Dictionary).get("id", "")).to_lower() == norm_id:
				var h := h_var as Dictionary
				var fb: Dictionary = HABITAT_META_FALLBACKS.get(norm_id, {}) as Dictionary
				var pet_id := str(h.get("petId", h.get("pet_id", fb.get("pet_id", ""))))
				var pet_name := str(fb.get("pet_name", ""))
				if pet_name == "" and pet_id != "" and gd.has_method("get_companion"):
					var cdef: Variant = gd.call("get_companion", pet_id)
					if cdef is Dictionary:
						pet_name = str((cdef as Dictionary).get("name", pet_id))
				return {
					"id": norm_id,
					"name": str(h.get("name", fb.get("name", norm_id))),
					"pet_id": pet_id,
					"pet_name": pet_name if pet_name != "" else pet_id,
				}
	if HABITAT_META_FALLBACKS.has(norm_id):
		var fb: Dictionary = (HABITAT_META_FALLBACKS[norm_id] as Dictionary).duplicate(true)
		fb["id"] = norm_id
		return fb
	return {}

func record_habitat_discovered(habitat_id: String) -> Dictionary:
	var norm := _normalize_habitat_id(habitat_id)
	if norm == "":
		return {"ok": false, "is_new": false, "habitat_id": "", "reward_xp": 0, "reward_shards": 0, "bond": 0}
	var meta := _resolve_habitat_meta(norm)
	if bool(discovered_habitats.get(norm, false)):
		return {
			"ok": true,
			"is_new": false,
			"habitat_id": norm,
			"habitat_name": str(meta.get("name", norm)),
			"reward_xp": 0,
			"reward_shards": 0,
			"bond": int(habitat_bond.get(norm, 0)),
		}
	discovered_habitats[norm] = true
	xp += HABITAT_DISCOVERY_XP
	shards += HABITAT_DISCOVERY_SHARDS
	habitat_bond[norm] = mini(100, int(habitat_bond.get(norm, 0)) + HABITAT_DISCOVERY_BOND)
	_check_level_up()
	var reward := {
		"ok": true,
		"is_new": true,
		"habitat_id": norm,
		"habitat_name": str(meta.get("name", norm)),
		"pet_id": str(meta.get("pet_id", "")),
		"reward_xp": HABITAT_DISCOVERY_XP,
		"reward_shards": HABITAT_DISCOVERY_SHARDS,
		"bond": int(habitat_bond[norm]),
	}
	habitat_discovered.emit(norm, reward)
	toast_requested.emit("发现野生栖地「%s」！（+%d XP · +%d 星屑）" % [str(meta.get("name", norm)), HABITAT_DISCOVERY_XP, HABITAT_DISCOVERY_SHARDS])
	state_changed.emit()
	return reward

func record_habitat_visit(
	habitat_id: String,
	tier: int = 1,
	reward_xp: int = -1,
	reward_shards: int = -1,
	pet_id_override: String = "",
	bond_gain: int = -1
) -> Dictionary:
	var norm := _normalize_habitat_id(habitat_id)
	if norm == "":
		return {"ok": false, "habitat_id": ""}
	var meta := _resolve_habitat_meta(norm)
	var disc := record_habitat_discovered(norm)
	if tier <= 0:
		return disc
	var clamped_tier := clampi(tier, 1, 3)
	var prev_tier := int(habitat_visits.get(norm, 0))
	var xp_gain := reward_xp if reward_xp >= 0 else HABITAT_VISIT_XP
	var shards_gain := reward_shards if reward_shards >= 0 else HABITAT_VISIT_SHARDS[clamped_tier - 1]
	var default_bonds: Array[int] = [30, 35, 45]
	var resolved_bond_gain := bond_gain if bond_gain >= 0 else default_bonds[clamped_tier - 1]
	habitat_visits[norm] = maxi(prev_tier, clamped_tier)
	habitat_bond[norm] = mini(100, int(habitat_bond.get(norm, 0)) + resolved_bond_gain)
	xp += xp_gain
	shards += shards_gain
	_check_level_up()

	var pet_id := pet_id_override if pet_id_override != "" else str(meta.get("pet_id", ""))
	var captured_new := false
	var rank_upgraded := false
	if pet_id != "":
		if not companions_owned.has(pet_id):
			add_companion(pet_id, 1)
			captured_new = true
		elif clamped_tier > prev_tier:
			var prev_rank := int(companions_owned.get(pet_id, 1))
			add_companion(pet_id, 1)
			rank_upgraded = int(companions_owned.get(pet_id, 1)) > prev_rank

	var summary := {
		"ok": true,
		"habitat_id": norm,
		"habitat_name": str(meta.get("name", norm)),
		"tier": clamped_tier,
		"prev_tier": prev_tier,
		"highest_tier": int(habitat_visits[norm]),
		"bond": int(habitat_bond[norm]),
		"reward_xp": xp_gain,
		"reward_shards": shards_gain,
		"discovery_xp": int(disc.get("reward_xp", 0)),
		"discovery_shards": int(disc.get("reward_shards", 0)),
		"pet_id": pet_id,
		"pet_name": str(meta.get("pet_name", pet_id)),
		"captured_new": captured_new,
		"rank_upgraded": rank_upgraded,
		"companion_rank": int(companions_owned.get(pet_id, 0)),
	}
	habitat_visited.emit(norm, clamped_tier, summary)
	state_changed.emit()
	return summary

func get_habitat_status(habitat_id: String) -> Dictionary:
	var norm := _normalize_habitat_id(habitat_id)
	if norm == "":
		return {}
	var meta := _resolve_habitat_meta(norm)
	var pet_id := str(meta.get("pet_id", ""))
	var discovered := bool(discovered_habitats.get(norm, false))
	var tier := int(habitat_visits.get(norm, 0))
	var bond := int(habitat_bond.get(norm, 0))
	var owned := companions_owned.has(pet_id)
	var badge := "未探索"
	if tier >= 3 or bond >= 100:
		badge = "羁绊圆满"
	elif owned or tier >= 1:
		badge = "结伴达成"
	elif discovered:
		badge = "已发现"
	return {
		"habitat_id": norm,
		"name": str(meta.get("name", norm)),
		"pet_id": pet_id,
		"pet_name": str(meta.get("pet_name", pet_id)),
		"discovered": discovered,
		"highest_tier": tier,
		"next_tier": clampi(tier + 1, 1, 3),
		"bond": bond,
		"pet_owned": owned,
		"status_badge": badge,
	}

func record_tidal_echo_act(act_index: int, passed: bool, details: Dictionary = {}) -> Dictionary:
	var idx := clampi(act_index, 1, 3)
	var act_key := "act%d" % idx
	if passed:
		tidal_echo_acts[act_key] = true
	var cleared_cnt := 0
	for k in ["act1", "act2", "act3"]:
		if bool(tidal_echo_acts.get(k, false)):
			cleared_cnt += 1
	var summary := {
		"act_index": idx,
		"act_key": act_key,
		"passed": passed,
		"acts_cleared": cleared_cnt,
		"all_cleared": cleared_cnt == 3,
		"acts": tidal_echo_acts.duplicate(true),
		"details": details.duplicate(true),
	}
	if passed:
		tidal_echo_act_cleared.emit(act_key, summary)
		state_changed.emit()
	return summary

func get_tidal_echo_progress() -> Dictionary:
	var cleared_cnt := 0
	for k in ["act1", "act2", "act3"]:
		if bool(tidal_echo_acts.get(k, false)):
			cleared_cnt += 1
	return {
		"act1": bool(tidal_echo_acts.get("act1", false)),
		"act2": bool(tidal_echo_acts.get("act2", false)),
		"act3": bool(tidal_echo_acts.get("act3", false)),
		"acts_cleared": cleared_cnt,
		"all_cleared": cleared_cnt == 3,
	}

func _check_level_up() -> void:
	while xp >= level * 150:
		xp -= level * 150
		level += 1
		max_shield += 10
		cannon_damage += 3

func to_save_dict() -> Dictionary:
	return {
		"version": 2,
		"level": level,
		"xp": xp,
		"shards": shards,
		"max_shield": max_shield,
		"cannon_damage": cannon_damage,
		"active_companion": active_companion,
		"companions_owned": companions_owned.duplicate(true),
		"battle_order": battle_order.duplicate(),
		"companion_training": companion_training.duplicate(true),
		"companion_seeds": companion_seeds.duplicate(true),
		"companion_levels": companion_levels.duplicate(true),
		"companion_xp": companion_xp.duplicate(true),
		"companion_loadouts": companion_loadouts.duplicate(true),
		"pet_encounters": pet_encounters.duplicate(true),
		"pet_captures": pet_captures.duplicate(true),
		"mastered_knowledge": mastered_knowledge.duplicate(true),
		"cleared_sanctuaries": cleared_sanctuaries.duplicate(true),
		"defeated_enemies": defeated_enemies.duplicate(true),
		"unlocked_relics": unlocked_relics.duplicate(true),
		"discovered_habitats": discovered_habitats.duplicate(true),
		"habitat_visits": habitat_visits.duplicate(true),
		"habitat_bond": habitat_bond.duplicate(true),
		"tidal_echo_acts": tidal_echo_acts.duplicate(true),
		"gym_progress": gym_progress.duplicate(true),
		"pvp_profile": pvp_profile.duplicate(true),
		"pet_park": pet_park.duplicate(true),
		"ship_upgrades": ship_upgrades.duplicate(true),
		"hall_progress": hall_progress.duplicate(true),
		"world_preferences": world_preferences.duplicate(true),
		"weather": current_weather,
		"time_of_day": time_of_day,
		"player_pos": [player_position.x, player_position.y, player_position.z],
	}

func apply_save_dict(d: Dictionary) -> void:
	var previous_companion := active_companion
	level = int(d.get("level", level))
	xp = int(d.get("xp", xp))
	shards = int(d.get("shards", shards))
	max_shield = int(d.get("max_shield", max_shield))
	cannon_damage = int(d.get("cannon_damage", cannon_damage))
	active_companion = str(d.get("active_companion", active_companion))
	if d.get("companions_owned") is Dictionary:
		companions_owned = (d["companions_owned"] as Dictionary).duplicate(true)
	if d.get("battle_order") is Array:
		battle_order = (d["battle_order"] as Array).duplicate()
	if d.get("companion_training") is Dictionary:
		companion_training = (d["companion_training"] as Dictionary).duplicate(true)
	# Mirror every companion identity field written by to_save_dict, so a loadout,
	# level, seed or dex record survives a scene reload.
	for key in ["companion_seeds", "companion_levels", "companion_xp",
			"companion_loadouts", "pet_encounters", "pet_captures"]:
		set(key, (d[key] as Dictionary).duplicate(true) if d.get(key) is Dictionary else {})
	if d.get("mastered_knowledge") is Dictionary:
		mastered_knowledge = (d["mastered_knowledge"] as Dictionary).duplicate(true)
	if d.get("cleared_sanctuaries") is Dictionary:
		cleared_sanctuaries = (d["cleared_sanctuaries"] as Dictionary).duplicate(true)
	if d.get("defeated_enemies") is Dictionary:
		defeated_enemies = (d["defeated_enemies"] as Dictionary).duplicate(true)
	# Backward-compatible Phase 5B progression fields (clean empty dict for legacy v1 saves)
	unlocked_relics = (d["unlocked_relics"] as Dictionary).duplicate(true) if d.get("unlocked_relics") is Dictionary else {}
	discovered_habitats = (d["discovered_habitats"] as Dictionary).duplicate(true) if d.get("discovered_habitats") is Dictionary else {}
	habitat_visits = {}
	if d.get("habitat_visits") is Dictionary:
		for hk in (d["habitat_visits"] as Dictionary).keys():
			habitat_visits[str(hk)] = int((d["habitat_visits"] as Dictionary)[hk])
	habitat_bond = {}
	if d.get("habitat_bond") is Dictionary:
		for hk in (d["habitat_bond"] as Dictionary).keys():
			habitat_bond[str(hk)] = int((d["habitat_bond"] as Dictionary)[hk])
	tidal_echo_acts = (d["tidal_echo_acts"] as Dictionary).duplicate(true) if d.get("tidal_echo_acts") is Dictionary else {}
	# 道馆挑战进度（旧档无此键 → 空字典，安全）。
	gym_progress = (d["gym_progress"] as Dictionary).duplicate(true) if d.get("gym_progress") is Dictionary else {}
	# PVP 天梯档案（旧档无此键 → 空字典，安全）。
	pvp_profile = (d["pvp_profile"] as Dictionary).duplicate(true) if d.get("pvp_profile") is Dictionary else {}
	# 宠物公园状态（旧档无此键 → 空字典，PetParkSystem.read_state 安全降级）。
	pet_park = (d["pet_park"] as Dictionary).duplicate(true) if d.get("pet_park") is Dictionary else {}
	# UI-PORT additions: missing keys fall back to clean defaults (legacy v1/v2 saves load safely)
	ship_upgrades = {"cannon": 0, "thruster": 0, "shield": 0, "radar": 0}
	if d.get("ship_upgrades") is Dictionary:
		for mk in ["cannon", "thruster", "shield", "radar"]:
			ship_upgrades[mk] = clampi(int((d["ship_upgrades"] as Dictionary).get(mk, 0)), 0, 5)
	hall_progress = {}
	if d.get("hall_progress") is Dictionary:
		for hk in (d["hall_progress"] as Dictionary).keys():
			hall_progress[str(hk)] = clampi(int((d["hall_progress"] as Dictionary)[hk]), 0, 3)
	world_preferences = DEFAULT_WORLD_PREFERENCES.duplicate(true)
	if d.get("world_preferences") is Dictionary:
		var wp: Dictionary = (d["world_preferences"] as Dictionary).duplicate(true)
		var base: Dictionary = world_preferences
		if wp.get("volumes") is Dictionary:
			(base["volumes"] as Dictionary).merge(wp["volumes"] as Dictionary, true)
		base["sensitivity"] = clampf(float(wp.get("sensitivity", 1.0)), 0.5, 2.0)
		base["captions"] = clampf(float(wp.get("captions", 1.0)), 1.0, 1.5)
		base["colors"] = "blue-amber" if str(wp.get("colors", "")) == "blue-amber" else "standard"
		base["reduced_motion"] = bool(wp.get("reduced_motion", false))
		if wp.get("keys") is Dictionary:
			(base["keys"] as Dictionary).merge(wp["keys"] as Dictionary, true)
	current_weather = str(d.get("weather", current_weather))
	time_of_day = float(d.get("time_of_day", time_of_day))
	var pos: Variant = d.get("player_pos")
	if pos is Array and pos.size() == 3:
		player_position = Vector3(float(pos[0]), float(pos[1]), float(pos[2]))
	apply_audio_preferences()
	world_preferences_changed.emit()
	if previous_companion != active_companion:
		companion_switched.emit(active_companion)
	party_updated.emit(battle_order)
	state_changed.emit()

# --- 3D Lab scene bus (append-only; lab state is intentionally not persisted) ---

func request_lab(scene_id: String) -> void:
	lab_requested.emit(scene_id)

func exit_lab(scene_id: String) -> void:
	lab_exited.emit(scene_id)


# ==============================================================================
# UI-PORT · 琥珀 UI 补全逻辑内核 (appended, pure-state helpers for the new UI)
# ==============================================================================

const SHIP_MODULE_MAX_LEVEL_LOCAL: int = 5

## Upgrade one traveler-kit ship module. Mirrors upgradeShipModule() from
## src/app/gameState.ts: level cap, shard cost, +45 XP, derived stat bump.
func upgrade_ship_module(module_key: String) -> Dictionary:
	var cur: int = int(ship_upgrades.get(module_key, 0))
	if cur >= SHIP_MODULE_MAX_LEVEL_LOCAL:
		return {"ok": false, "new_level": cur, "reason": "该模块已满级（MAX）"}
	var cost: int = 40 + cur * 45
	if shards < cost:
		return {"ok": false, "new_level": cur, "reason": "回响碎片不足（需要 %d，当前 %d）" % [cost, shards]}
	shards -= cost
	ship_upgrades[module_key] = cur + 1
	xp += 45
	match module_key:
		"cannon":
			cannon_damage += 9
		"shield":
			max_shield += 30
		"thruster", "radar":
			pass
	_check_level_up()
	ship_module_upgraded.emit(module_key, cur + 1)
	state_changed.emit()
	return {"ok": true, "new_level": cur + 1, "reason": ""}


## Derived combat snapshot for the SkillTree footer summary.
func get_ship_derived_stats() -> Dictionary:
	var shield_lv: int = int(ship_upgrades.get("shield", 0))
	var cannon_lv: int = int(ship_upgrades.get("cannon", 0))
	var thruster_lv: int = int(ship_upgrades.get("thruster", 0))
	var radar_lv: int = int(ship_upgrades.get("radar", 0))
	return {
		"max_shield": max_shield,
		"cannon_damage": cannon_damage,
		"speed_multiplier": 1.0 + thruster_lv * 0.14,
		"lock_range": 105 + radar_lv * 22,
		"defeated_count": defeated_enemies.size(),
		"shield_level": shield_lv,
		"cannon_level": cannon_lv,
	}


## Advance a castle-hall dial stage. Mirrors moveDial() from hallStudies.ts:
## only the exact mechanism side advances; first full clear grants HALL_REWARD.
func turn_hall_dial(hall_key: String, stage: int, side: int) -> Dictionary:
	var mech: Dictionary = GameData.get_mechanism(hall_key)
	if mech.is_empty():
		return {}
	var stages: Array = mech.get("stages", []) as Array
	if stage < 0 or stage >= stages.size():
		return {}
	var stage_def: Dictionary = stages[stage] as Dictionary
	if int(stage_def.get("side", -1)) != side:
		return {}
	var count: int = int(hall_progress.get(hall_key, 0))
	if stage > count:
		return {}
	var next_stage: int = stage + 1
	var first: bool = next_stage == stages.size() and count < next_stage
	hall_progress[hall_key] = maxi(count, next_stage)
	var reward := 0
	if first:
		reward = GameData.HALL_REWARD
		shards += reward
		_check_level_up()
		hall_trial_cleared.emit(hall_key, next_stage, reward)
	state_changed.emit()
	return {"stage": next_stage, "progress": maxi(count, next_stage), "first": first, "cleared": next_stage == stages.size(), "reward_shards": reward}


## Session voyage journal (RouteInstruments.VoyageJournal). Newest last, capped.
func record_voyage_entry(tone: String, text: String) -> Dictionary:
	_voyage_journal_seq += 1
	var entry := {"id": _voyage_journal_seq, "tone": tone, "text": text}
	voyage_journal.append(entry)
	if voyage_journal.size() > 64:
		voyage_journal = voyage_journal.slice(voyage_journal.size() - 64)
	voyage_entry_recorded.emit(entry)
	return entry


func get_voyage_unread_count(read_id: int) -> int:
	var n := 0
	for item_v in voyage_journal:
		var item: Dictionary = item_v as Dictionary
		if int(item.get("id", 0)) > read_id:
			n += 1
	return n


## Update audio/controls preferences (WorldPreferences.tsx). Emits once per change.
func update_world_preferences(patch: Dictionary) -> void:
	var changed := false
	if patch.get("volumes") is Dictionary:
		var vols: Dictionary = world_preferences.get("volumes", {}) as Dictionary
		for vk in ["master", "music", "effects"]:
			if (patch["volumes"] as Dictionary).has(vk):
				vols[vk] = clampf(float((patch["volumes"] as Dictionary)[vk]), 0.0, 1.0)
		changed = true
	if patch.has("sensitivity"):
		world_preferences["sensitivity"] = clampf(float(patch["sensitivity"]), 0.5, 2.0)
		changed = true
	if patch.has("captions"):
		world_preferences["captions"] = clampf(float(patch["captions"]), 1.0, 1.5)
		changed = true
	if patch.has("colors"):
		world_preferences["colors"] = "blue-amber" if str(patch["colors"]) == "blue-amber" else "standard"
		changed = true
	if changed:
		world_preferences_changed.emit()
		state_changed.emit()


## Rebind one world key. Mirrors rebindWorldKey(): occupied keys swap with the
## action being rebound so every control stays reachable.
func rebind_world_key(action: String, key: String) -> bool:
	var normalized := key.to_lower()
	if not GameData.world_key_allowed(normalized):
		return false
	var keys: Dictionary = world_preferences.get("keys", {}) as Dictionary
	if not keys.has(action):
		return false
	var current_key: String = str(keys.get(action, ""))
	keys[action] = normalized
	for other_id in keys.keys():
		var oid := str(other_id)
		if oid != action and str(keys[oid]) == normalized:
			keys[oid] = current_key
			break
	world_preferences["keys"] = keys
	world_preferences_changed.emit()
	return true


func reset_world_keys() -> void:
	world_preferences["keys"] = GameData.DEFAULT_WORLD_KEYS.duplicate(true)
	world_preferences_changed.emit()


## Apply current preferences to Godot audio buses (Master/Music/Effects if present).
func apply_audio_preferences() -> void:
	var vols: Dictionary = world_preferences.get("volumes", {}) as Dictionary
	var bus_map := {"master": "Master", "music": "Music", "effects": "Effects"}
	for pk in bus_map.keys():
		var idx := AudioServer.get_bus_index(str(bus_map[pk]))
		if idx >= 0:
			AudioServer.set_bus_volume_db(idx, linear_to_db(clampf(float(vols.get(pk, 0.7)), 0.0, 1.0)))
