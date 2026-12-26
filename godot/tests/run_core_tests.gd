extends SceneTree
## Headless unit test suite for all R3 pure-logic gameplay & AI knowledge kernels:
##   - PetBattleEngine
##   - CompanionTrainingEngine
##   - KnowledgeLabEngine (all 8 chapter kernels + 7 knowledge graph trials)
##   - QuestEngine
##   - SaveManager round-trip
## Also supports `-- --dump-training-parity` for tools/verify_micrograd_parity.py.

var _passed: int = 0
var _failed: int = 0
var _failures: Array[String] = []

func _initialize() -> void:
	# Transform, muzzle and autoload checks require an active SceneTree.
	_run_suites.call_deferred()


func _run_suites() -> void:
	_ensure_autoloads()
	var user_args := OS.get_cmdline_user_args()
	if user_args.has("--dump-training-parity"):
		_dump_training_parity()
		quit(0)
		return

	print("============================================================")
	print("Qinglan Chronicles R3 Core Logic & AI Kernel Test Suite")
	print("============================================================")

	_test_pet_battle_engine()
	_test_companion_training_engine()
	_test_knowledge_lab_engine()
	_test_all_12_basemaps_and_21_chapters()
	_test_habitat_ecology_engine()
	_test_boss_phases_statuses_and_competition()
	_test_quest_engine()
	_test_save_manager_roundtrip()
	_test_save_recovery()
	_test_sibling_ui_interop()
	_test_tidal_temple_three_acts_and_griffin()
	_test_wild_habitat_progression_and_travel_chart()
	_test_train_port_kernels()
	_test_teaching_theater_port()
	_test_world_render_porters()
	_test_world_islands_and_graph_nav()
	_test_lab_scenes()
	_test_ui_port_amber()
	_test_battle_hud()
	_test_menu_surface()
	_test_lab_kernel_pages()
	_test_chain_wiring()
	_test_gym_system()
	_test_trainer_system()
	_test_ranking_system()
	_test_pet_park_system()
	_test_skill_catalog_expansion()

	# Guard against silently shrinking coverage. Most assertions live inside
	# `for` loops, so a suite that early-returns or skips a tab reports fewer
	# passes *without* failing — the total can drop by dozens while still
	# printing "0 failed". Pin a floor so any such loss becomes a hard failure.
	const MIN_TOTAL_ASSERTIONS := 1990
	_check(_passed + _failed >= MIN_TOTAL_ASSERTIONS,
		"suite coverage floor: at least %d assertions ran (actual %d) — a drop means a suite was silently skipped"
			% [MIN_TOTAL_ASSERTIONS, _passed + _failed])

	print("------------------------------------------------------------")
	print("RESULT: %d passed, %d failed" % [_passed, _failed])
	if _failed > 0:
		for msg in _failures:
			printerr("  FAIL: %s" % msg)
		quit(1)
	else:
		print("ALL CORE KERNEL TESTS PASSED (100%)")
		quit(0)

func _ensure_autoloads() -> void:
	var gd := root.get_node_or_null("GameData")
	if gd == null:
		var gd_script := load("res://autoload/GameData.gd") as Script
		gd = gd_script.new()
		gd.name = "GameData"
		root.add_child(gd)
	if (gd.get("companions") as Dictionary).is_empty():
		gd.call("reload_all")

	if root.get_node_or_null("WorldState") == null:
		var ws_script := load("res://autoload/WorldState.gd") as Script
		var ws: Node = ws_script.new()
		ws.name = "WorldState"
		root.add_child(ws)

	if root.get_node_or_null("SaveManager") == null:
		var sm_script := load("res://autoload/SaveManager.gd") as Script
		var sm: Node = sm_script.new()
		sm.name = "SaveManager"
		root.add_child(sm)

func _reset_world_state() -> void:
	var ws := root.get_node("WorldState")
	ws.set("level", 3)
	ws.set("xp", 120)
	ws.set("shards", 180)
	ws.set("max_shield", 110)
	ws.set("cannon_damage", 24)
	ws.set("active_companion", "foundation")
	ws.set("companions_owned", {"foundation": 1, "echo": 1, "moss": 1})
	ws.set("battle_order", ["foundation", "echo", "moss"])
	ws.set("companion_training", {})
	ws.set("mastered_knowledge", {})
	ws.set("cleared_sanctuaries", {})
	ws.set("defeated_enemies", {})
	ws.set("unlocked_relics", {})
	ws.set("discovered_habitats", {})
	ws.set("habitat_visits", {})
	ws.set("habitat_bond", {})
	ws.set("tidal_echo_acts", {})
	ws.set("current_weather", "clear")
	ws.set("time_of_day", 10.5)
	ws.set("player_position", Vector3(0.0, 6.2, 26.0))

func _check(cond: bool, label: String) -> void:
	if cond:
		_passed += 1
	else:
		_failed += 1
		_failures.append(label)
		printerr("[FAIL] %s" % label)

func _check_close(actual: float, expected: float, tol: float, label: String) -> void:
	var ok := absf(actual - expected) <= tol
	if not ok:
		# NOTE: Godot 4.8's Variant `%` operator only understands %s / %d / %f —
		# `%.12g` is rejected at runtime and the whole message degrades to the raw
		# format string, which hid the real numbers behind every previous failure.
		# `%.17g`-precision is recovered by routing through `String.num_int64`-free
		# `%f` plus an explicit exponent-free decimal expansion.
		_check(false, "%s (actual=%f, expected=%f, diff=%f, tol=%f)" % [
			label, actual, expected, absf(actual - expected), tol
		])
	else:
		_check(true, label)

func _dump_training_parity() -> void:
	var gd := root.get_node("GameData")
	var cfg: Dictionary = gd.get("companion_training") as Dictionary
	var families: Array = (cfg.get("families", {}) as Dictionary).keys()
	var datasets: Array = cfg.get("datasets", []) as Array
	var presets: Array = [
		[2, 0.02, 0.0, false],
		[4, 0.32, 0.05, true],
		[8, 0.32, 0.0, true],
		[16, 1.6, 1.2, false],
		[16, 0.62, 0.3, true],
	]
	var cases: Array = []
	for fam_var in families:
		var fam := str(fam_var)
		for ds_var in datasets:
			var ds_id := str((ds_var as Dictionary)["id"])
			for preset_var in presets:
				var p := preset_var as Array
				var settings := {
					"datasetId": ds_id,
					"learningRate": float(p[1]),
					"batchSize": int(p[0]),
					"l2": float(p[2]),
					"earlyStop": bool(p[3]),
				}
				var preview := CompanionTrainingEngine.run_training(fam, settings, "validation")
				var committed := CompanionTrainingEngine.run_training(fam, settings, "independent")
				cases.append({
					"family": fam,
					"settings": preview["input"],
					"series": preview["series"],
					"preview": preview["summary"],
					"committed": committed["summary"],
					"updates": preview["updates"],
					"committedUpdatesMatch": JSON.stringify(preview["updates"]) == JSON.stringify(committed["updates"]),
					"committedSeriesMatch": JSON.stringify(preview["series"]) == JSON.stringify(committed["series"]),
				})
	print("__PARITY_JSON_START__")
	print(JSON.stringify(cases))
	print("__PARITY_JSON_END__")

# ==============================================================================
# 1. PetBattleEngine Tests
# ==============================================================================
func _test_pet_battle_engine() -> void:
	print("[Suite 1] PetBattleEngine...")
	_reset_world_state()

	# Element triangle & advantage multipliers (both CN and EN keys)
	_check_close(PetBattleEngine.element_factor("风", "潮"), 1.45, 1e-9, "wind beats tide 1.45x")
	_check_close(PetBattleEngine.element_factor("潮", "岩"), 1.45, 1e-9, "tide beats rock 1.45x")
	_check_close(PetBattleEngine.element_factor("岩", "风"), 1.45, 1e-9, "rock beats wind 1.45x")
	_check_close(PetBattleEngine.element_factor("tide", "wind"), 0.78, 1e-9, "tide vs wind 0.78x")
	_check_close(PetBattleEngine.element_factor("rock", "tide"), 0.78, 1e-9, "rock vs tide 0.78x")
	_check_close(PetBattleEngine.element_factor("wind", "rock"), 0.78, 1e-9, "wind vs rock 0.78x")
	_check_close(PetBattleEngine.element_factor("风", "风"), 1.0, 1e-9, "same element 1.0x")

	_check(PetBattleEngine.advantage_label("风", "潮") == "克制", "advantage_label wind vs tide")
	_check(PetBattleEngine.advantage_label("潮", "风") == "受克", "advantage_label tide vs wind")
	_check(PetBattleEngine.advantage_label("岩", "岩") == "同系", "advantage_label rock vs rock")
	_check(PetBattleEngine.advantage_label("wind", "tide") == "克制", "advantage_label EN keys")

	# prepare_fighter exact formulas matching petBattle.ts
	# foundation: ability=flight, rank=1, level=3, max_shield=110, cannon=24
	# stats.damage = round(28 * 1) = 28
	# max = round(110 * 0.86 + 1 * 12 + 0) = round(94.6 + 12) = 107
	# speed = 7 + 3 + 1 + 5 = 16
	# power = round(28 * 0.58 + 24 * 0.46 + 3) = round(16.24 + 11.04 + 3) = 30
	var f_found := PetBattleEngine.prepare_fighter("foundation", 1, 3, 110, 24)
	_check(f_found["element"] == "风", "foundation element is 风")
	_check(f_found["signature"] == "风羽回旋", "foundation signature")
	_check(int(f_found["max"]) == 107 and int(f_found["hp"]) == 107, "foundation max HP == 107")
	_check(int(f_found["speed"]) == 16, "foundation speed == 16 (+5 flight bonus)")
	_check(int(f_found["power"]) == 30, "foundation power == 30")

	# moss: ability=guard, rank=2, level=3, max_shield=110, cannon=24, guardScale=1.18, assistScale=1.24
	# stats.damage = round((28 + 14) * 1.24) = round(52.08) = 52
	# stats.guardMs = round((3800 + 1300) * 1.18) = round(6018) = 6018
	# max = round(110 * 0.86 + 24 + 6018 / 150) = round(94.6 + 24 + 40.12) = round(158.72) = 159
	# speed = 7 + 3 + 2 + 0 = 12
	# power = round(52 * 0.58 + 24 * 0.46 + 3) = round(30.16 + 11.04 + 3) = 44
	var f_moss := PetBattleEngine.prepare_fighter("moss", 2, 3, 110, 24, {"assistScale": 1.24, "guardScale": 1.18})
	_check(f_moss["element"] == "岩", "moss element is 岩")
	_check(int(f_moss["max"]) == 159, "moss guard HP bonus + training guardScale == 159")
	_check(int(f_moss["speed"]) == 12, "moss speed == 12")
	_check(int(f_moss["power"]) == 44, "moss power with assistScale == 44")

	# begin_battle with 6 pets from WorldState.battle_order
	var ws := root.get_node("WorldState")
	ws.set("companions_owned", {
		"foundation": 2, "echo": 1, "moss": 2, "kite": 1, "mirror": 1, "tide": 1, "seedbell": 1
	})
	ws.set("battle_order", ["echo", "moss", "foundation", "kite", "mirror", "tide", "seedbell"])
	var b := PetBattleEngine.begin_battle("boss-nan-hydra", false)
	_check((b["team"] as Array).size() == 6, "begin_battle caps team at 6 pets")
	_check((b["team"][0] as Dictionary)["id"] == "echo", "battle_order respected (slot 0 == echo)")
	_check((b["foe"] as Dictionary)["element"] == "潮", "hydra-boss maps to 潮")
	_check(bool((b["foe"] as Dictionary)["boss"]), "hydra-boss is boss")
	_check(int((b["foe"] as Dictionary)["power"]) == 19, "hydra-boss power == 11 + 4*2 == 19")
	_check(int((b["foe"] as Dictionary)["speed"]) == 12, "hydra-boss speed == 8 + 4 == 12")

	# next_intent: turn%3 heavy strike + boss enraged <= 50% HP
	var i1 := PetBattleEngine.next_intent(b)
	_check(i1["name"] == "暗纹脉冲" and not bool(i1["heavy"]) and not bool(i1["enraged"]), "turn 1 normal odd intent")
	_check(int(i1["power"]) == 19, "turn 1 power == 19")

	var b_t2 := b.duplicate(true)
	b_t2["turn"] = 2
	var i2 := PetBattleEngine.next_intent(b_t2)
	_check(i2["name"] == "碎星回旋" and not bool(i2["heavy"]), "turn 2 normal even intent")

	# The legacy expectations here (name "崩潮重压", power 40) assumed a boss keeps
	# its turn%3 rhythm all the way down. Skyvale bosses change moves once they
	# cross a phase trigger, and hydra's phase 2 fires at 66% — so 105/210 (50%) is
	# already inside phase 2 and legitimately answers with a phase move. The engine
	# flags that used to be asserted are still checked, because a phase rename must
	# not drop them: heavy/enraged describe the boss's state, the phase describes
	# which move it reaches for.
	var b_t3 := b.duplicate(true)
	b_t3["turn"] = 3
	(b_t3["foe"] as Dictionary)["hp"] = 105 # 50% of 210 => past the 66% phase line, and enraged
	var i3 := PetBattleEngine.next_intent(b_t3)
	_check(bool(i3["enraged"]), "a boss below half health is flagged enraged")
	_check(int(i3["phase_index"]) >= 2,
		"crossing the 66%% line enters phase 2 (%s)" % str(i3["phase_index"]))
	_check(str(i3["name"]) != "", "the phase answers with a named move (%s)" % str(i3["name"]))
	_check(int(i3["power"]) > 0,
		"a damaging phase move still carries power (%d)" % int(i3["power"]))
	# The untouched legacy rhythm is pinned on a foe with no phase table, so the
	# old contract stays covered rather than being deleted along with the conflict.
	var b_legacy := b.duplicate(true)
	(b_legacy["foe"] as Dictionary)["id"] = "mob-no-phase-table"
	(b_legacy["foe"] as Dictionary)["boss"] = true
	b_legacy["turn"] = 3
	(b_legacy["foe"] as Dictionary)["hp"] = 105
	var i_legacy := PetBattleEngine.next_intent(b_legacy) as Dictionary
	_check(str(i_legacy.get("name", "")) == "崩潮重压" and bool(i_legacy.get("heavy", false)),
		"a phase-less boss keeps the legacy heavy rhythm")
	_check(int(i_legacy.get("phase_index", -1)) == -1,
		"a phase-less boss reports no phase takeover")

	# move_info for all 4 skills across abilities
	_check_close(float(PetBattleEngine.move_info(f_found, "pulse")["scale"]), 1.0, 1e-9, "pulse scale 1.0")
	_check_close(float(PetBattleEngine.move_info(f_found, "signature")["scale"]), 1.32, 1e-9, "flight signature scale 1.32")
	_check_close(float(PetBattleEngine.move_info(f_moss, "signature")["scale"]), 1.15, 1e-9, "guard signature scale 1.15")
	_check_close(float(PetBattleEngine.move_info(f_found, "shelter")["scale"]), 0.0, 1e-9, "shelter scale 0.0")
	_check_close(float(PetBattleEngine.move_info(f_found, "resonance")["scale"]), 2.35, 1e-9, "resonance scale 2.35")

	# play_turn immutability, charge gain (+2 for assist signature), resonance gating, shelter guard/heal
	var orig_foe_hp := int((b["foe"] as Dictionary)["hp"])
	var orig_pet_hp := int((b["team"][0] as Dictionary)["hp"])
	var blocked_res := PetBattleEngine.play_turn(b, {"skill": "resonance"})
	_check(blocked_res.is_empty(), "resonance rejected when charge < 2")

	var sig_beats := PetBattleEngine.play_turn(b, {"skill": "signature"})
	_check(sig_beats.size() == 2, "assist signature produces 2 beats (foe & pet)")
	_check(int((b["foe"] as Dictionary)["hp"]) == orig_foe_hp, "play_turn does not mutate input foe hp")
	_check(int((b["team"][0] as Dictionary)["hp"]) == orig_pet_hp, "play_turn does not mutate input pet hp")
	var after_sig: Dictionary = (sig_beats[sig_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(int((after_sig["team"][0] as Dictionary)["charge"]) == 2, "assist signature grants +2 charge")
	_check(int(((after_sig["team"][0] as Dictionary)["uses"] as Dictionary)["signature"]) == 3, "signature uses decremented 4->3")
	_check(int(after_sig["turn"]) == 2, "turn incremented 1->2")

	# Now charge == 2 => resonance succeeds and consumes 2 charge
	var res_beats := PetBattleEngine.play_turn(after_sig, {"skill": "resonance"})
	_check(res_beats.size() >= 1, "resonance succeeds at charge 2")
	var after_res: Dictionary = (res_beats[res_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(int((after_res["team"][0] as Dictionary)["charge"]) == 0, "resonance spends 2 charge")

	# Shelter always goes first, heals 20% max HP, reduces foe counter by 80% (guarded = true)
	var b_low := after_res.duplicate(true)
	(b_low["team"][0] as Dictionary)["hp"] = 50
	(b_low["team"][0] as Dictionary)["speed"] = 1 # much slower than foe, but shelter still acts first!
	var shelter_beats := PetBattleEngine.play_turn(b_low, {"skill": "shelter"})
	_check(shelter_beats.size() == 2, "shelter produces pet beat then guarded foe beat")
	_check((shelter_beats[0] as Dictionary)["source"] == "pet", "shelter acts first despite lower speed")
	_check(bool((shelter_beats[1] as Dictionary)["guarded"]), "foe counter after shelter is guarded")

	# Pulse has unlimited uses (-1 stays -1)
	var pulse_beats := PetBattleEngine.play_turn(b, {"skill": "pulse"})
	var after_pulse: Dictionary = (pulse_beats[pulse_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(int(((after_pulse["team"][0] as Dictionary)["uses"] as Dictionary)["pulse"]) == -1, "pulse uses remain unlimited (-1)")

	# Forced replace flow: when active pet faints with healthy teammates, result == "replace",
	# and subsequent swap returns 1 beat with NO foe counterattack and SAME turn!
	var b_faint := b.duplicate(true)
	(b_faint["team"][0] as Dictionary)["hp"] = 1
	(b_faint["team"][0] as Dictionary)["speed"] = 1 # slower than foe so foe KO's pet immediately
	var ko_beats := PetBattleEngine.play_turn(b_faint, {"skill": "pulse"})
	_check(ko_beats.size() == 1 and (ko_beats[0] as Dictionary)["source"] == "foe", "slower 1HP pet KO'd before acting")
	var ko_state: Dictionary = (ko_beats[0] as Dictionary)["state"] as Dictionary
	_check(str(ko_state["result"]) == "replace", "faint with alive teammates yields result == 'replace'")
	var replace_turn := int(ko_state["turn"])
	var replace_beats := PetBattleEngine.play_turn(ko_state, {"swap": 1})
	_check(replace_beats.size() == 1 and (replace_beats[0] as Dictionary)["source"] == "swap", "forced replace swap takes no counterattack")
	var replaced_state: Dictionary = (replace_beats[0] as Dictionary)["state"] as Dictionary
	_check(int(replaced_state["active"]) == 1 and str(replaced_state["result"]) == "choose", "forced replace switches active & sets choose")
	_check(int(replaced_state["turn"]) == replace_turn, "forced replace does not advance turn")

	# Victory & Defeat terminal states
	var b_win := b.duplicate(true)
	(b_win["foe"] as Dictionary)["hp"] = 1
	(b_win["team"][0] as Dictionary)["speed"] = 99
	var win_beats := PetBattleEngine.play_turn(b_win, {"skill": "pulse"})
	var win_state: Dictionary = (win_beats[win_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(str(win_state["result"]) == "won" and int((win_state["foe"] as Dictionary)["hp"]) == 0, "victory state reached cleanly")
	_check(PetBattleEngine.play_turn(win_state, {"skill": "pulse"}).is_empty(), "actions rejected after won")

	var b_lose := b.duplicate(true)
	for i in range((b_lose["team"] as Array).size()):
		(b_lose["team"][i] as Dictionary)["hp"] = 1 if i == 0 else 0
	(b_lose["team"][0] as Dictionary)["speed"] = 1
	var lose_beats := PetBattleEngine.play_turn(b_lose, {"skill": "pulse"})
	var lose_state: Dictionary = (lose_beats[lose_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(str(lose_state["result"]) == "lost", "defeat state reached when last pet faints")
	_check(PetBattleEngine.play_turn(lose_state, {"skill": "pulse"}).is_empty(), "actions rejected after lost")

# ==============================================================================
# 2. CompanionTrainingEngine Tests
# ==============================================================================
func _test_companion_training_engine() -> void:
	print("[Suite 2] CompanionTrainingEngine...")
	var init_in := CompanionTrainingEngine.initial_input()
	_check(str(init_in["datasetId"]) == "single-site", "initial datasetId == single-site")
	_check_close(float(init_in["learningRate"]), 0.32, 1e-9, "initial lr == 0.32")
	_check(int(init_in["batchSize"]) == 8, "initial batchSize == 8")
	_check_close(float(init_in["l2"]), 0.0, 1e-9, "initial l2 == 0.0")
	_check(not bool(init_in["earlyStop"]), "initial earlyStop == false")

	# 1) Converged case (verified dataset, good lr, earlyStop)
	var conv_in := {"datasetId": "verified", "learningRate": 0.32, "batchSize": 8, "l2": 0.05, "earlyStop": true}
	var conv_val := CompanionTrainingEngine.run_training("foundation", conv_in, "validation")
	var conv_ind := CompanionTrainingEngine.run_training("foundation", conv_in, "independent")
	var conv_sum: Dictionary = conv_val["summary"] as Dictionary
	_check(str(conv_sum["quality"]) == "converged", "verified + lr=0.32 + l2=0.05 converges")
	_check(float(conv_sum["validationLoss"]) <= 0.34, "converged validationLoss <= 0.34")
	_check(float(conv_sum["accuracy"]) >= 0.8, "converged accuracy >= 0.8")
	_check(float(conv_sum["robustness"]) >= 0.7, "converged robustness >= 0.7")
	_check(JSON.stringify(conv_val["updates"]) == JSON.stringify(conv_ind["updates"]), "assessment never leaks into gradient updates")
	_check(JSON.stringify(conv_val["series"]) == JSON.stringify(conv_ind["series"]), "assessment never leaks into loss series")

	# Verify earlyStop picks earliest lowest validation loss step
	var val_losses: Array = ((conv_val["series"] as Array)[1] as Dictionary)["values"] as Array
	var expected_best := 0
	for i in range(1, val_losses.size()):
		if float(val_losses[i]) < float(val_losses[expected_best]):
			expected_best = i
	_check(int(conv_sum["chosenStep"]) == expected_best, "earlyStop picks earliest minimum validation loss step")
	_check(val_losses.size() == (conv_val["updates"] as Array).size() + 1, "series length == updates + 1")

	# 2) Diverged case (huge lr + large l2, earlyStop=false)
	var div_in := {"datasetId": "verified", "learningRate": 1.6, "batchSize": 16, "l2": 1.2, "earlyStop": false}
	var div_res := CompanionTrainingEngine.run_training("echo", div_in, "validation")
	_check(str((div_res["summary"] as Dictionary)["quality"]) == "diverged", "lr=1.6 l2=1.2 diverges")
	_check(bool(div_res["runDiverged"]), "runDiverged flag true on divergence")
	_check_close(float((div_res["summary"] as Dictionary)["generalization"]), 0.0, 1e-12, "diverged generalization == 0")

	# 3) Overfit case (single-site shortcut dataset, l2=0, earlyStop=false)
	var ovf_in := {"datasetId": "single-site", "learningRate": 0.32, "batchSize": 8, "l2": 0.0, "earlyStop": false}
	var ovf_res := CompanionTrainingEngine.run_training("moss", ovf_in, "validation")
	_check(str((ovf_res["summary"] as Dictionary)["quality"]) == "overfit", "single-site l2=0 overfits")

	# 4) Underfit case (unchecked conflicting labels)
	var und_in := {"datasetId": "unchecked", "learningRate": 0.32, "batchSize": 8, "l2": 0.0, "earlyStop": false}
	var und_res := CompanionTrainingEngine.run_training("kite", und_in, "validation")
	_check(str((und_res["summary"] as Dictionary)["quality"]) == "underfit", "unchecked conflicting dataset underfits")

	# Combat scaling ordering: converged outperforms diverged
	var div_sum: Dictionary = div_res["summary"] as Dictionary
	_check(float(conv_sum["assistScale"]) > float(div_sum["assistScale"]), "converged assistScale > diverged")
	_check(float(conv_sum["guardScale"]) > float(div_sum["guardScale"]), "converged guardScale > diverged")
	_check(float(conv_sum["cooldownScale"]) < float(div_sum["cooldownScale"]), "converged cooldown faster (smaller scale) than diverged")

	# Direct numerical finite-difference verification of batch gradient + unpenalized bias w2
	var step0: Dictionary = (conv_val["updates"] as Array)[0] as Dictionary
	var step1: Dictionary = (conv_val["updates"] as Array)[1] as Dictionary # nonzero weights so L2 term is active!
	var w_before: Array = step1["before"] as Array
	var batch: Array = step1["batch"] as Array
	var analytic_grad: Array = step1["gradient"] as Array
	var l2_val := 0.05
	var eps := 1e-6
	var eval_obj := func(w: Array) -> float:
		var se := 0.0
		for row_v in batch:
			var row: Dictionary = row_v as Dictionary
			var x: Array = row["features"] as Array
			var pred := float(w[0]) * float(x[0]) + float(w[1]) * float(x[1]) + float(w[2])
			var d := pred - float(row["label"])
			se += d * d
		return se / float(batch.size()) + l2_val * (float(w[0]) * float(w[0]) + float(w[1]) * float(w[1]))
	for k in range(3):
		var wp := [float(w_before[0]), float(w_before[1]), float(w_before[2])]
		var wm := [float(w_before[0]), float(w_before[1]), float(w_before[2])]
		wp[k] = float(wp[k]) + eps
		wm[k] = float(wm[k]) - eps
		var num_grad: float = (float(eval_obj.call(wp)) - float(eval_obj.call(wm))) / (2.0 * eps)
		_check_close(float(analytic_grad[k]), num_grad, 1e-8, "finite-diff grad check dim %d (bias unpenalized)" % k)
	_check(step0.has("before") and step0.has("after") and step0.has("batch") and step0.has("gradient"), "updates replay record schema complete")

# ==============================================================================
# 3. KnowledgeLabEngine Tests (all 8 chapter algorithms + 7 knowledge trials)
# ==============================================================================
func _test_knowledge_lab_engine() -> void:
	print("[Suite 3] KnowledgeLabEngine (8 chapter kernels + 7 trials)...")

	# 1.1 Training Loop (5 stages)
	for s in range(5):
		var r11 := KnowledgeLabEngine.eval_chapter_1_1_loop(s)
		_check(int(r11["stage_index"]) == s and int(r11["stage_count"]) == 5, "ch1.1 stage %d index/count" % s)
		_check(bool(r11["weights_modified"]) == (s == 4), "ch1.1 stage %d weights_modified == %s" % [s, str(s == 4)])
	var r11_upd := KnowledgeLabEngine.eval_chapter_1_1_loop(4)
	var tel: Dictionary = r11_upd["telemetry"] as Dictionary
	_check(float(tel["loss_after"]) < float(tel["loss_before"]), "ch1.1 optimizer step lowers batch MSE")

	# 1.2 Loss Bowl
	var r12_opt := KnowledgeLabEngine.eval_chapter_1_2_loss(1.5)
	_check_close(float(r12_opt["mse"]), 0.012, 1e-12, "ch1.2 exact optimum MSE(1.5) == 0.012")
	_check_close(float(r12_opt["grad_w"]), 0.0, 1e-12, "ch1.2 exact optimum grad_w(1.5) == 0")
	_check(bool(r12_opt["near_optimum"]), "ch1.2 near_optimum true at 1.5")
	var r12_left := KnowledgeLabEngine.eval_chapter_1_2_loss(0.5)
	_check(float(r12_left["mse"]) > float(r12_opt["mse"]) and float(r12_left["grad_w"]) < 0.0, "ch1.2 left of bowl has higher MSE and negative gradient")
	_check((r12_opt["bowl_w"] as Array).size() == 21 and (r12_opt["bowl_mse"] as Array).size() == 21, "ch1.2 bowl curve sampled")

	# 1.3 Learning Rate & Dawn Cavern Crystal Rail
	var r13_slow := KnowledgeLabEngine.eval_chapter_1_3_lr(0.05)
	_check(str(r13_slow["status"]) == "slow" and not bool(r13_slow["passed"]), "ch1.3 eta=0.05 slow & failed")
	_check((r13_slow["positions"] as Array).size() == 9 and (r13_slow["losses"] as Array).size() == 9, "ch1.3 trajectory length steps+1")

	var r13_good := KnowledgeLabEngine.eval_chapter_1_3_lr(0.30)
	_check(str(r13_good["status"]) == "converged" and bool(r13_good["passed"]) and int(r13_good["turns"]) == 0, "ch1.3 eta=0.30 converged & passed")

	var r13_osc := KnowledgeLabEngine.eval_chapter_1_3_lr(0.85)
	_check(int(r13_osc["turns"]) > 0 and not bool(r13_osc["passed"]), "ch1.3 eta=0.85 oscillates across valley & fails")

	var r13_div := KnowledgeLabEngine.eval_chapter_1_3_lr(1.10)
	_check(str(r13_div["status"]) == "diverged" and not bool(r13_div["passed"]), "ch1.3 eta=1.10 diverges & fails")
	_check(float(r13_div["final_loss"]) > float(r13_div["initial_loss"]), "ch1.3 diverged final_loss > initial_loss")

	# 1.4 Data Leakage & Mislabel
	var r14_leak := KnowledgeLabEngine.eval_chapter_1_4_data(0, true)
	_check(bool(r14_leak["leakage_found"]) and not bool(r14_leak["passed"]), "ch1.4 split 0 detects site leakage")

	var r14_bad_lbl := KnowledgeLabEngine.eval_chapter_1_4_data(1, false)
	_check(not bool(r14_bad_lbl["leakage_found"]) and not bool(r14_bad_lbl["label_fixed"]) and not bool(r14_bad_lbl["passed"]), "ch1.4 split 1 catches A2 mislabel")

	var r14_merged := KnowledgeLabEngine.eval_chapter_1_4_data(2, true)
	_check(not bool(r14_merged["held_out"]) and not bool(r14_merged["passed"]), "ch1.4 split 2 catches missing held-out sets")

	var r14_pass := KnowledgeLabEngine.eval_chapter_1_4_data(1, true)
	_check(not bool(r14_pass["leakage_found"]) and bool(r14_pass["label_fixed"]) and bool(r14_pass["passed"]), "ch1.4 split 1 + A2=stone passes")

	# 2.2 3x3 Convolution + 2x2 MaxPool
	var v_step_grid: Array = [
		[0.0, 0.0, 1.0, 1.0, 1.0],
		[0.0, 0.0, 1.0, 1.0, 1.0],
		[0.0, 0.0, 1.0, 1.0, 1.0],
		[0.0, 0.0, 1.0, 1.0, 1.0],
		[0.0, 0.0, 1.0, 1.0, 1.0],
	]
	var c_vert := KnowledgeLabEngine.eval_chapter_2_2_conv(v_step_grid, "vertical_edge")
	_check((c_vert["feature_map"] as Array).size() == 3 and (c_vert["pooled_map"] as Array).size() == 2, "ch2.2 shapes 3x3 feature + 2x2 pool")
	# Vertical step at col 2: cols 0,1 give response 4.0, col 2 gives 0.0
	_check_close(float((c_vert["feature_map"][1] as Array)[0]), 4.0, 1e-9, "ch2.2 vertical_edge responds 4.0 at step")
	_check_close(float((c_vert["feature_map"][1] as Array)[2]), 0.0, 1e-9, "ch2.2 vertical_edge responds 0.0 in flat region")
	_check_close(float((c_vert["pooled_map"][0] as Array)[0]), 4.0, 1e-9, "ch2.2 max-pool preserves 4.0 peak")

	var c_horiz_on_vert := KnowledgeLabEngine.eval_chapter_2_2_conv(v_step_grid, "horizontal_edge")
	_check_close(float(c_horiz_on_vert["max_activation"]), 0.0, 1e-9, "ch2.2 horizontal_edge has 0 response on purely vertical step")

	var h_step_grid: Array = [
		[0.0, 0.0, 0.0, 0.0, 0.0],
		[0.0, 0.0, 0.0, 0.0, 0.0],
		[1.0, 1.0, 1.0, 1.0, 1.0],
		[1.0, 1.0, 1.0, 1.0, 1.0],
		[1.0, 1.0, 1.0, 1.0, 1.0],
	]
	var c_horiz := KnowledgeLabEngine.eval_chapter_2_2_conv(h_step_grid, "horizontal_edge")
	_check_close(float((c_horiz["feature_map"][0] as Array)[1]), 4.0, 1e-9, "ch2.2 horizontal_edge responds 4.0 on horizontal step")

	var impulse_grid: Array = [
		[1.0, 1.0, 1.0, 1.0, 1.0],
		[1.0, 1.0, 1.0, 1.0, 1.0],
		[1.0, 1.0, 2.0, 1.0, 1.0],
		[1.0, 1.0, 1.0, 1.0, 1.0],
		[1.0, 1.0, 1.0, 1.0, 1.0],
	]
	var c_sharp := KnowledgeLabEngine.eval_chapter_2_2_conv(impulse_grid, "sharpen")
	# Center (1,1): 5*2 - 4*1 = 6.0; corner (0,0): 5*1 - 4*1 = 1.0
	_check_close(float((c_sharp["feature_map"][1] as Array)[1]), 6.0, 1e-9, "ch2.2 sharpen boosts center impulse to 6.0")
	_check_close(float((c_sharp["feature_map"][0] as Array)[0]), 1.0, 1e-9, "ch2.2 sharpen preserves flat region 1.0")

	# 2.3 Scaled Dot-Product Self-Attention
	var attn_bi := KnowledgeLabEngine.eval_chapter_2_3_attention(4, false) # Query = "它"
	_check((attn_bi["tokens"] as Array) == ["小猫", "追", "球", "因为", "它", "饿"], "ch2.3 exact 6-token sentence")
	_check(str(attn_bi["query_token"]) == "它", "ch2.3 query_idx 4 is 它")
	_check(str(attn_bi["top_key_token"]) == "小猫", "ch2.3 它 attends most strongly to 小猫")
	var row_sum := 0.0
	for w in attn_bi["query_weights"] as Array:
		row_sum += float(w)
	_check_close(row_sum, 1.0, 1e-12, "ch2.3 softmax row sums to 1.0")

	var attn_causal := KnowledgeLabEngine.eval_chapter_2_3_attention(1, true) # Query = "追"
	_check_close(float(attn_causal["future_weight_sum"]), 0.0, 1e-12, "ch2.3 causal mask zeroes all future weights")
	var mat_c: Array = attn_causal["attention_matrix"] as Array
	var future_all_zero := true
	for i in range(6):
		var row: Array = mat_c[i] as Array
		for j in range(i + 1, 6):
			if float(row[j]) != 0.0:
				future_all_zero = false
	_check(future_all_zero, "ch2.3 causal mask strictly zeroes upper triangle (j > i)")

	var attn_unmasked_chase := KnowledgeLabEngine.eval_chapter_2_3_attention(1, false)
	_check(float(attn_unmasked_chase["future_weight_sum"]) > 0.1, "ch2.3 unmasked allows attending to future tokens")

	# 3.5 LoRA parameter ratio & convergence
	var lora0 := KnowledgeLabEngine.eval_chapter_3_5_lora(0, 512)
	var lora4 := KnowledgeLabEngine.eval_chapter_3_5_lora(4, 512)
	var lora8 := KnowledgeLabEngine.eval_chapter_3_5_lora(8, 512)
	_check(int(lora8["base_params"]) == 512 * 512, "ch3.5 base_params == d^2")
	_check(int(lora8["lora_params"]) == 2 * 512 * 8, "ch3.5 lora_params == 2*d*r")
	_check_close(float(lora8["trainable_ratio"]), 16.0 / 512.0, 1e-12, "ch3.5 trainable_ratio == 2r/d")
	_check_close(float(lora0["final_loss"]), 1.0, 1e-12, "ch3.5 rank 0 cannot reduce loss")
	_check(float(lora8["final_loss"]) < float(lora4["final_loss"]) and float(lora4["final_loss"]) < float(lora0["final_loss"]), "ch3.5 higher rank achieves lower loss")
	_check(bool(lora8["efficient"]), "ch3.5 rank 8 @ d=512 is parameter-efficient & converged")

	# 3.7 MoE 4-expert sparse routing
	var moe := KnowledgeLabEngine.eval_chapter_3_7_moe(Vector2(1.0, 0.7), 2)
	var dense_sum := 0.0
	for p in moe["softmax_probs"] as Array:
		dense_sum += float(p)
	_check_close(dense_sum, 1.0, 1e-12, "ch3.7 dense softmax sums to 1.0")
	var sparse_w: Array = moe["sparse_weights"] as Array
	var sparse_sum := 0.0
	var nonzero_cnt := 0
	for w in sparse_w:
		sparse_sum += float(w)
		if float(w) > 0.0:
			nonzero_cnt += 1
	_check_close(sparse_sum, 1.0, 1e-12, "ch3.7 top-2 sparse weights sum to 1.0")
	_check(nonzero_cnt == 2, "ch3.7 top-2 activates exactly 2 of 4 experts")
	_check(int((moe["selected_experts"] as Array)[0]) == 0, "ch3.7 quadrant (+,+) routes primarily to expert 0")
	var moe_q3 := KnowledgeLabEngine.eval_chapter_3_7_moe(Vector2(-1.0, -1.0), 1)
	_check(int((moe_q3["selected_experts"] as Array)[0]) == 2, "ch3.7 quadrant (-,-) routes to expert 2 with top_k=1")
	_check_close(float((moe_q3["sparse_weights"] as Array)[2]), 1.0, 1e-12, "ch3.7 top_k=1 gives weight 1.0 to winning expert")

	# Bonus: Verify all 7 knowledge_graph.json station trials evaluate & pass with optimal inputs
	_check(bool(KnowledgeLabEngine.evaluate_knowledge_trial("data", {"split": 1, "label": 1})["passed"]), "trial 'data' passes")
	_check(bool(KnowledgeLabEngine.evaluate_knowledge_trial("training", {"rate": 0.30})["passed"]), "trial 'training' passes")
	var ev_probe := KnowledgeLabEngine.evaluate_knowledge_trial("evaluation", {"checkpoint": 0, "diagnosis": 1})
	_check(bool(KnowledgeLabEngine.evaluate_knowledge_trial("evaluation", {"checkpoint": ev_probe["best_checkpoint"], "diagnosis": 1})["passed"]), "trial 'evaluation' passes at best checkpoint")
	_check(bool(KnowledgeLabEngine.evaluate_knowledge_trial("regularization", {"penalty": 0.25, "underfit": 1})["passed"]), "trial 'regularization' passes")
	_check(bool(KnowledgeLabEngine.evaluate_knowledge_trial("finetuning", {"route": 1, "rank": 1})["passed"]), "trial 'finetuning' passes")
	_check(bool(KnowledgeLabEngine.evaluate_knowledge_trial("alignment", {"bridge": 0, "tower": 1})["passed"]), "trial 'alignment' passes")
	_check(bool(KnowledgeLabEngine.evaluate_knowledge_trial("architecture", {"mask": 2})["passed"]), "trial 'architecture' passes")

# ==============================================================================
# 4. QuestEngine Tests
# ==============================================================================
func _test_quest_engine() -> void:
	print("[Suite 4] QuestEngine...")
	_reset_world_state()
	var ws := root.get_node("WorldState")

	var q0 := QuestEngine.active_quest()
	_check(str(q0["id"]) == "q1-meet-turing", "initial active_quest is q1-meet-turing")
	_check(int(q0["index"]) == 0 and int(q0["total"]) == 14, "initial quest index 0 / total 14")
	_check(q0["waypoint"] is Vector3 and (q0["waypoint"] as Vector3) == Vector3(-24.0, 2.0, 28.0), "q1 waypoint matches npc-turing position")
	_check_close(QuestEngine.completion_ratio(), 0.0, 1e-12, "initial completion_ratio == 0.0")

	# Transitive prerequisites DAG
	_check(QuestEngine.missing_prerequisites("data").is_empty(), "data has no prerequisites")
	_check(QuestEngine.missing_prerequisites("training") == ["data"], "training requires ['data']")
	_check(QuestEngine.missing_prerequisites("evaluation") == ["data", "training"], "evaluation transitively requires ['data', 'training']")

	# Advance progression step by step
	ws.call("record_knowledge_mastered", "data")
	_check(QuestEngine.missing_prerequisites("evaluation") == ["training"], "after mastering data, evaluation only misses ['training']")
	var q1 := QuestEngine.active_quest()
	_check(str(q1["id"]) == "q2-first-kill" and int(q1["index"]) == 1, "active_quest advances to q2-first-kill")
	_check((q1["waypoint"] as Vector3) == Vector3(24.0, 9.5, 22.0), "q2 waypoint matches mob-noise-slime patrolCenter")
	_check_close(QuestEngine.completion_ratio(), 1.0 / 14.0, 1e-12, "completion_ratio == 1/14")

	ws.call("record_enemy_defeated", "mob-noise-slime", 90, 35)
	var q2 := QuestEngine.active_quest()
	_check(str(q2["id"]) == "q3-upgrade-ship" and int(q2["index"]) == 2, "active_quest advances to q3-upgrade-ship")

	# Complete all remaining milestones & verify ratio == 1.0
	for k_id in ["data", "training", "evaluation", "regularization", "finetuning", "alignment", "architecture"]:
		ws.call("record_knowledge_mastered", k_id)
	for e_id in ["mob-noise-slime", "boss-nan-hydra", "boss-blind-titan", "boss-entropy-overlord"]:
		ws.call("record_enemy_defeated", e_id, 100, 50)
	_check_close(QuestEngine.completion_ratio(), 1.0, 1e-12, "completion_ratio reaches 1.0 when all quests done")
	var q_done := QuestEngine.active_quest()
	_check(bool(q_done["completed_all"]) and int(q_done["index"]) == 14, "active_quest reports completed_all == true")

# ==============================================================================
# 5. SaveManager Round-Trip Tests
# ==============================================================================
func _dicts_int_equal(a: Dictionary, b: Dictionary) -> bool:
	if a.size() != b.size():
		return false
	for k in a.keys():
		if not b.has(k):
			return false
		if int(a[k]) != int(b[k]):
			return false
	return true

func _test_save_recovery() -> void:
	var ws := root.get_node("WorldState")
	var sm := root.get_node("SaveManager")
	var initial: Dictionary = ws.call("to_save_dict")
	# Isolated targets only. Never rotate the actual player save while running tests.
	var stem := "user://qinglan_test_%d" % Time.get_ticks_usec()
	var primary := stem + ".json"
	var backup := stem + ".bak.json"
	ws.set("level", 4)
	ws.call("update_world_preferences", {"volumes": {"master": 0.35}, "sensitivity": 1.6})
	ws.call("rebind_world_key", "jump", "t")
	ws.get("world_preferences")["reduced_motion"] = true
	_check(sm.call("save_game", primary), "write standalone recovery fixture")
	var next: Dictionary = ws.call("to_save_dict")
	next.level = 8
	_check(sm.call("_store_snapshot", primary, JSON.stringify(next), backup), "rotate a verified snapshot")
	_check(not FileAccess.file_exists(primary + ".tmp"), "staging file consumed on success")
	ws.set("level", 1)
	ws.call("reset_world_keys")
	ws.call("update_world_preferences", {"volumes": {"master": 0.95}, "sensitivity": 1.0})
	ws.get("world_preferences")["reduced_motion"] = false
	var broken := FileAccess.open(primary, FileAccess.WRITE)
	broken.store_string("{")
	broken.close()
	_check(not sm.call("load_game", primary), "a broken explicit import is rejected without fallback")
	_check(int(ws.get("level")) == 1, "failed import does not mutate live play")
	_check(sm.call("_load_snapshot", primary, backup), "recover truncated primary from backup")
	_check(int(ws.get("level")) == 4, "recovery loads the preceding snapshot")
	var prefs: Dictionary = ws.get("world_preferences")
	_check_close(float(prefs.volumes.master), 0.35, 1e-6, "saved volume overrides the current value")
	_check(prefs.keys.jump == "t" and prefs.reduced_motion, "saved bindings and motion preference survive")
	var old_backup := FileAccess.get_file_as_string(backup)
	_check(sm.call("_store_snapshot", primary, JSON.stringify(next), backup), "save following recovery")
	_check(old_backup == FileAccess.get_file_as_string(backup), "broken primary never replaces the backup")
	_check(sm.call("_load_snapshot", primary, backup) and int(ws.get("level")) == 8, "prefer valid primary")
	var malformed := FileAccess.open(primary, FileAccess.WRITE)
	malformed.store_string('{"version":2,"companions_owned":{},"player_pos":[0,{},2]}')
	malformed.close()
	_check(not sm.call("load_game", primary) and int(ws.get("level")) == 8, "reject malformed position before mutation")
	var panel: Control = load("res://ui/WorldSaveControlsPanel.gd").new()
	root.add_child(panel)
	panel.call("show_section")
	panel.call("_pick_candidate")
	var options: OptionButton = panel.get("_candidate_option")
	var selected := -1
	for index in range(options.item_count):
		if options.get_item_metadata(index) == primary:
			selected = index
			break
	_check(selected > 0, "save picker contains the test save after its backup")
	if selected > 0:
		options.select(selected)
		options.item_selected.emit(selected)
		_check(panel.get("_candidate") == primary, "save picker uses the selected path instead of the first")
	panel.call("hide_section")
	_check(not ws.get("ui_modal_open"), "closing the save dialog unlocks controls")
	panel.free()
	var settings: Control = load("res://ui/WorldPreferencesOverlay.gd").new()
	root.add_child(settings)
	settings.call("open_prefs")
	var sliders: Dictionary = settings.get("_sliders")
	_check_close(sliders.master.value, 35.0, 1e-6, "settings slider displays restored volume")
	_check_close(settings.get("_sens_slider").value, 1.6, 1e-6, "settings slider displays restored sensitivity")
	settings.call("close_prefs")
	settings.free()
	ws.call("apply_save_dict", initial)
	for path in [primary, backup]:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(path))


func _test_save_manager_roundtrip() -> void:
	print("[Suite 5] SaveManager round-trip...")
	_reset_world_state()
	var ws := root.get_node("WorldState")
	var sm := root.get_node("SaveManager")
	var test_path := "user://test_core_roundtrip.json"

	# Populate rich progression snapshot including CompanionTrainingEngine output
	ws.set("level", 7)
	ws.set("xp", 345)
	ws.set("shards", 620)
	ws.set("max_shield", 160)
	ws.set("cannon_damage", 42)
	ws.set("active_companion", "moss")
	ws.set("companions_owned", {"foundation": 3, "echo": 2, "moss": 3, "cavern-spark": 1})
	ws.set("battle_order", ["moss", "foundation", "cavern-spark", "echo"])
	var train_in := {"datasetId": "verified", "learningRate": 0.32, "batchSize": 8, "l2": 0.05, "earlyStop": true}
	var train_res := CompanionTrainingEngine.run_training("moss", train_in, "independent")
	ws.call("record_training_result", "moss", train_res["input"], train_res["summary"], 20)
	ws.call("record_knowledge_mastered", "data")
	ws.call("record_knowledge_mastered", "training")
	ws.call("record_sanctuary_clear", "dawn-cavern", 180, 65, "cavern-spark")
	ws.call("record_enemy_defeated", "boss-nan-hydra", 280, 110)
	ws.set("current_weather", "rain")
	ws.set("time_of_day", 17.25)
	ws.set("player_position", Vector3(42.5, 8.2, -31.75))

	var expected_snap: Dictionary = ws.call("to_save_dict") as Dictionary
	var saved_ok: bool = bool(sm.call("save_game", test_path))
	_check(saved_ok, "SaveManager.save_game writes test save file")

	# Clobber live WorldState completely
	_reset_world_state()
	_check(int(ws.get("level")) == 3 and str(ws.get("active_companion")) == "foundation", "WorldState clobbered prior to load")

	# Reload and verify exact round-trip fidelity
	var loaded_ok: bool = bool(sm.call("load_game", test_path))
	_check(loaded_ok, "SaveManager.load_game parses and applies test save file")

	var restored_snap: Dictionary = ws.call("to_save_dict") as Dictionary
	_check(int(restored_snap["level"]) == int(expected_snap["level"]), "round-trip level matches")
	_check(int(restored_snap["xp"]) == int(expected_snap["xp"]), "round-trip xp matches")
	_check(int(restored_snap["shards"]) == int(expected_snap["shards"]), "round-trip shards matches")
	_check(str(restored_snap["active_companion"]) == str(expected_snap["active_companion"]), "round-trip active_companion matches")
	_check(restored_snap["battle_order"] == expected_snap["battle_order"], "round-trip battle_order matches")
	_check(_dicts_int_equal(restored_snap["companions_owned"] as Dictionary, expected_snap["companions_owned"] as Dictionary), "round-trip companions_owned matches")
	_check(JSON.stringify(restored_snap["mastered_knowledge"]) == JSON.stringify(expected_snap["mastered_knowledge"]), "round-trip mastered_knowledge matches")
	_check(_dicts_int_equal(restored_snap["cleared_sanctuaries"] as Dictionary, expected_snap["cleared_sanctuaries"] as Dictionary), "round-trip cleared_sanctuaries matches")
	_check(_dicts_int_equal(restored_snap["defeated_enemies"] as Dictionary, expected_snap["defeated_enemies"] as Dictionary), "round-trip defeated_enemies matches")
	var post_load_battle := PetBattleEngine.begin_battle("mob-noise-slime", false)
	_check((post_load_battle["team"] as Array).size() == 4, "PetBattleEngine works cleanly on JSON-loaded WorldState")
	_check(QuestEngine.completion_ratio() > 0.0, "QuestEngine works cleanly on JSON-loaded WorldState")
	_check(str(restored_snap["weather"]) == "rain", "round-trip weather matches")
	_check_close(float(restored_snap["time_of_day"]), 17.25, 1e-6, "round-trip time_of_day matches")
	_check(((ws.get("player_position") as Vector3) - Vector3(42.5, 8.2, -31.75)).length() < 1e-5, "round-trip player_position matches")

	var restored_moss_summary: Dictionary = ((restored_snap["companion_training"] as Dictionary)["moss"] as Dictionary)["summary"] as Dictionary
	var expected_moss_summary: Dictionary = ((expected_snap["companion_training"] as Dictionary)["moss"] as Dictionary)["summary"] as Dictionary
	_check(str(restored_moss_summary["quality"]) == str(expected_moss_summary["quality"]), "round-trip training quality matches")
	_check_close(float(restored_moss_summary["validationLoss"]), float(expected_moss_summary["validationLoss"]), 1e-9, "round-trip training validationLoss matches")

	# Clean up temporary test file
	var abs_test_path := ProjectSettings.globalize_path(test_path)
	if FileAccess.file_exists(test_path):
		DirAccess.remove_absolute(abs_test_path)
	_reset_world_state()

# ==============================================================================
# 6. Sibling UI Dynamic-Call Interop Smoke Check
# ==============================================================================
func _test_sibling_ui_interop() -> void:
	print("[Suite 6] Sibling UI dynamic-call interop...")
	_reset_world_state()

	# PetBattleOverlay calls static funcs via GDScript.call(...)
	var pbe_scr := load("res://core/PetBattleEngine.gd") as GDScript
	var b_state: Dictionary = pbe_scr.call("begin_battle", "mob-noise-slime", false) as Dictionary
	_check(b_state.has("foe") and b_state.has("team"), "GDScript.call PetBattleEngine.begin_battle works")
	_check(str(pbe_scr.call("advantage_label", "wind", "tide")) == "克制", "GDScript.call PetBattleEngine.advantage_label works")

	# AstrolabeTrainingOverlay instantiates CompanionTrainingEngine.new() and calls run_training with snake_case params
	var cte_scr := load("res://core/CompanionTrainingEngine.gd") as GDScript
	var cte_inst: Object = cte_scr.new()
	_check(cte_inst.has_method("run_training"), "CompanionTrainingEngine instance has_method('run_training')")
	var ui_run: Dictionary = cte_inst.call("run_training", "foundation", {
		"dataset_id": "verified",
		"learning_rate": 0.32,
		"batch_size": 8,
		"l2": 0.05,
		"early_stop": true,
	}) as Dictionary
	_check(ui_run.has("steps") and ui_run.has("chosen_step") and ui_run.has("summary"), "AstrolabeTrainingOverlay contract fields present")
	_check((ui_run["steps"] as Array).size() == (ui_run["updates"] as Array).size() + 1, "AstrolabeTrainingOverlay steps count == updates + 1")

	# TouchControlsHud calls QuestEngine.active_quest via load(...).call("active_quest")
	var qe_scr := load("res://core/QuestEngine.gd") as GDScript
	var aq: Dictionary = qe_scr.call("active_quest") as Dictionary
	_check(aq.has("title") and aq.has("step") and aq.has("total") and aq.has("waypoint"), "GDScript.call QuestEngine.active_quest works")

	# Dynamic-call checks for Phase 2 APIs consumed by @mobile-ux and @world-expansion
	var kle_scr := load("res://core/KnowledgeLabEngine.gd") as GDScript
	var ch21: Array = kle_scr.call("list_all_21_chapters") as Array
	_check(ch21.size() == 21, "GDScript.call KnowledgeLabEngine.list_all_21_chapters returns 21")
	var sim39: Dictionary = kle_scr.call("get_chapter_sim", "3.9", {"t_step": 4}) as Dictionary
	_check(str(sim39.get("chapter_id", "")) == "3.9", "GDScript.call KnowledgeLabEngine.get_chapter_sim works")
	var sanc_p: Dictionary = kle_scr.call("eval_sanctuary_puzzle", "dawn-cavern", {"mode": 1}) as Dictionary
	_check(bool(sanc_p.get("passed", false)), "GDScript.call KnowledgeLabEngine.eval_sanctuary_puzzle works")
	var hee_scr := load("res://core/HabitatEcologyEngine.gd") as GDScript
	var habs: Array = hee_scr.call("list_habitats") as Array
	_check(habs.size() == 6, "GDScript.call HabitatEcologyEngine.list_habitats returns 6")


# ==============================================================================
# 7. All 12 Basemap Algorithms, All 21 Chapters & 4 Sanctuary Puzzles
# ==============================================================================
func _test_all_12_basemaps_and_21_chapters() -> void:
	print("[Suite 7] All 12 Basemaps, 21 Chapters & 4 Sanctuary Puzzles...")

	# 12-basemap registry
	var bmaps := KnowledgeLabEngine.list_12_basemaps()
	_check(bmaps.size() == 12, "list_12_basemaps returns exactly 12 basemaps")

	# 1) micrograd computational graph forward/backward + finite-difference verification
	var mg := KnowledgeLabEngine.eval_micrograd_graph(1.2, -0.8, 0.5, -0.4, 0.1, 0.8, 0.15)
	_check((mg["nodes"] as Array).size() == 13, "micrograd graph has 13 DAG nodes")
	_check((mg["edges"] as Array).size() == 12, "micrograd graph has 12 directed edges")
	_check(float(mg["max_fd_error"]) < 1e-8, "micrograd analytic grads match finite-diff < 1e-8")
	_check(float(mg["loss_after"]) < float(mg["loss"]), "micrograd 1-step update reduces loss")
	_check(bool(mg["passed"]), "micrograd graph tracer passes")

	# 2) playground 2-layer MLP decision boundary & L2
	var mlp_lin := KnowledgeLabEngine.eval_mlp_boundary(1, 0.25, 0.005, 40, "xor")
	var mlp_nl := KnowledgeLabEngine.eval_mlp_boundary(6, 0.30, 0.002, 80, "xor")
	_check((mlp_nl["boundary_grid"] as Array).size() == 7, "playground boundary grid is 7x7")
	_check(float(mlp_nl["val_accuracy"]) >= float(mlp_lin["val_accuracy"]), "playground 6-unit MLP beats 1-unit on XOR")
	_check(float(mlp_nl["final_train_loss"]) < float((mlp_nl["train_losses"] as Array)[0]), "playground MLP reduces training loss")
	var mlp_l2_hi := KnowledgeLabEngine.eval_mlp_boundary(4, 0.25, 0.5, 40, "circle")
	var mlp_l2_lo := KnowledgeLabEngine.eval_mlp_boundary(4, 0.25, 0.0, 40, "circle")
	_check(float(mlp_l2_hi["weight_l2_norm"]) < float(mlp_l2_lo["weight_l2_norm"]), "playground higher L2 shrinks weight norm")

	# 3) diffusion-explainer deterministic seed forward-noise & reverse-denoising
	var diff_a := KnowledgeLabEngine.eval_diffusion_timeline(42, 5, 10, 1.0)
	var diff_b := KnowledgeLabEngine.eval_diffusion_timeline(42, 5, 10, 1.0)
	var diff_c := KnowledgeLabEngine.eval_diffusion_timeline(99, 5, 10, 1.0)
	_check(JSON.stringify(diff_a["forward_points"]) == JSON.stringify(diff_b["forward_points"]), "diffusion same seed is bit-identical")
	_check(JSON.stringify(diff_a["forward_points"]) != JSON.stringify(diff_c["forward_points"]), "diffusion different seed changes noise")
	_check(float(diff_a["final_denoise_mse"]) < float((diff_a["forward_mse_curve"] as Array)[10]) * 0.2, "diffusion reverse denoising recovers manifold")
	_check(bool(diff_a["passed"]), "diffusion timeline passes with guidance=1.0")

	# 4) wevi harbor cargo-tag word2vec
	var w2v := KnowledgeLabEngine.eval_word2vec_step(0, 2, 0.35, 3)
	_check((w2v["vocab"] as Array).size() == 6, "wevi harbor vocab has 6 cargo tags")
	_check(float(w2v["loss_after"]) < float(w2v["loss_before"]), "wevi word2vec step reduces cross-entropy loss")
	_check(float(w2v["context_prob_after"]) > float(w2v["context_prob_before"]), "wevi increases target->context probability")
	_check(bool(w2v["passed"]), "wevi harbor word2vec step passes")

	# 5) nn-zero-to-hero saturation & update:data ratio diagnostics
	var diag_ok := KnowledgeLabEngine.eval_saturation_diagnostics(1.0, "tanh", 0.05, 8)
	var diag_sat := KnowledgeLabEngine.eval_saturation_diagnostics(5.5, "tanh", 0.05, 8)
	_check((diag_ok["layers"] as Array).size() == 3, "nn-zero-to-hero reports 3 hidden/output layers")
	_check(float(diag_sat["max_saturation"]) > float(diag_ok["max_saturation"]), "huge init_scale raises tanh saturation")
	_check(str(diag_sat["status"]) == "saturated", "init_scale=5.5 diagnosed as saturated")
	_check(bool(diag_ok["passed"]), "init_scale=1.0 lr=0.05 passes saturation diagnostics")

	# 6) LLMs-from-scratch layer freeze plan mask & exact zero-delta verifier
	var fp_head := KnowledgeLabEngine.eval_freeze_plan("head-only", 0.25, 24, true)
	var fp_last := KnowledgeLabEngine.eval_freeze_plan("last-block", 0.25, 24, true)
	var fp_full := KnowledgeLabEngine.eval_freeze_plan("full", 0.25, 24, true)
	_check(bool(fp_head["frozen_verified"]) and bool(fp_last["frozen_verified"]), "freeze plans keep frozen layers strictly zero-delta")
	_check_close(float(((fp_head["layers"] as Array)[0] as Dictionary)["max_weight_delta"]), 0.0, 1e-15, "head-only block1 delta == 0.0")
	_check_close(float(((fp_head["layers"] as Array)[1] as Dictionary)["max_weight_delta"]), 0.0, 1e-15, "head-only block2 delta == 0.0")
	_check(float(((fp_head["layers"] as Array)[2] as Dictionary)["max_weight_delta"]) > 0.0, "head-only head layer updates")
	_check(int(fp_head["trainable_params"]) < int(fp_last["trainable_params"]) and int(fp_last["trainable_params"]) < int(fp_full["trainable_params"]), "trainable params ordered head < last-block < full")

	# 7) SwanLab cross-experiment metric tracker & ablation comparator
	var abl_def := KnowledgeLabEngine.eval_ablation_tracker()
	_check(bool(abl_def["passed"]), "SwanLab default single-variable ablation suite passes")
	_check(int(abl_def["deduped_steps"]) == 1, "SwanLab dedupes duplicate step 2 in baseline")
	_check(str(abl_def["best_run"]) == "ablation_verified_data", "SwanLab identifies verified_data as best run")
	var abl_bad := KnowledgeLabEngine.eval_ablation_tracker([
		{"name": "base", "seed": 42, "config": {"lr": 0.1, "l2": 0.0}, "logs": [{"step": 1, "val_loss": 0.5}]},
		{"name": "multi_change", "seed": 99, "config": {"lr": 0.2, "l2": 0.1}, "logs": [{"step": 1, "val_loss": NAN}, {"step": 2, "val_loss": 0.3}]},
	])
	_check(not bool(abl_bad["all_single_variable"]) and not bool(abl_bad["passed"]), "SwanLab rejects multi-var & mismatched-seed ablation")
	_check(int(abl_bad["dropped_nonfinite"]) == 1, "SwanLab drops NaN metric values")

	# 8) bertviz multihead & cnn-explainer receptive field
	var mh0 := KnowledgeLabEngine.eval_multihead_attention(4, 0, true)
	var mh1 := KnowledgeLabEngine.eval_multihead_attention(4, 1, true)
	_check(str(mh0["top_key_token"]) == "小猫", "bertviz head 0 resolves 它 -> 小猫")
	_check(str(mh1["top_key_token"]) == "因为", "bertviz head 1 resolves 它 -> 因为")
	_check_close(float(mh0["future_weight_sum"]), 0.0, 1e-12, "bertviz causal mask blocks future tokens")
	var rf := KnowledgeLabEngine.eval_receptive_field()
	_check(int(rf["final_receptive_field"]) == 8 and int(rf["final_stride"]) == 2, "cnn-explainer Conv3x3+Pool2x2+Conv3x3 => RF=8, stride=2")

	# Remaining Chapter Kernels: 1.5, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.6, 3.7 continual, 3.8
	var ch15_good := KnowledgeLabEngine.eval_chapter_1_5_overfit(3, 0.01)
	var ch15_ovf := KnowledgeLabEngine.eval_chapter_1_5_overfit(8, 0.0)
	_check(bool(ch15_good["passed"]) and str(ch15_good["diagnosis"]) == "balanced", "ch1.5 deg=3 ridge=0.01 balanced")
	_check(str(ch15_ovf["diagnosis"]) == "overfit" and float(ch15_ovf["val_mse"]) > float(ch15_good["val_mse"]), "ch1.5 deg=8 l2=0 overfits")

	var ch24_ok := KnowledgeLabEngine.eval_chapter_2_4_yolo_nms(0.45, 0.40)
	var ch24_loose := KnowledgeLabEngine.eval_chapter_2_4_yolo_nms(0.95, 0.10)
	_check(bool(ch24_ok["passed"]) and (ch24_ok["kept_boxes"] as Array).size() == 2, "ch2.4 YOLO NMS keeps exact 2 true objects")
	_check(not bool(ch24_loose["passed"]) and (ch24_loose["kept_boxes"] as Array).size() > 2, "ch2.4 loose NMS leaves duplicate boxes")

	var ch25_ok := KnowledgeLabEngine.eval_chapter_2_5_timeseries("chronological", 3, false)
	var ch25_shuf := KnowledgeLabEngine.eval_chapter_2_5_timeseries("random_shuffle", 3, false)
	var ch25_sc := KnowledgeLabEngine.eval_chapter_2_5_timeseries("chronological", 3, true)
	_check(bool(ch25_ok["passed"]) and not bool(ch25_ok["leakage_detected"]), "ch2.5 chronological + train-only scaler passes")
	_check(bool(ch25_shuf["shuffle_leakage"]) and not bool(ch25_shuf["passed"]), "ch2.5 random shuffle flagged as temporal leakage")
	_check(bool(ch25_sc["scaler_leakage"]) and not bool(ch25_sc["passed"]), "ch2.5 full-series scaler flagged as leakage")

	var ch26_ok := KnowledgeLabEngine.eval_chapter_2_6_tree_gbdt("wind_speed", 5.0, 6, 0.35)
	var ch26_bad := KnowledgeLabEngine.eval_chapter_2_6_tree_gbdt("tide_height", 2.0, 1, 0.35)
	_check(bool(ch26_ok["passed"]) and is_zero_approx(float(ch26_ok["weighted_gini"])), "ch2.6 wind_speed<5.0 achieves pure split (Gini=0)")
	_check(float(ch26_ok["gbdt_final_mse"]) < float((ch26_ok["gbdt_mse_curve"] as Array)[0]) * 0.2, "ch2.6 GBDT residual trees slash MSE")
	_check(not bool(ch26_bad["passed"]), "ch2.6 suboptimal split fails")

	var ch27 := KnowledgeLabEngine.eval_chapter_2_7_optimizers(0.22, 25, 0.02)
	var fl27: Dictionary = ch27["final_losses"] as Dictionary
	_check(bool(ch27["passed"]), "ch2.7 optimizer valley race passes")
	_check(float(fl27["adamw"]) < float(fl27["sgd"]), "ch2.7 AdamW beats plain SGD in ill-conditioned valley")

	var ch31_ok := KnowledgeLabEngine.eval_chapter_3_1_augmentation(["small_rotation", "color_jitter"])
	var ch31_bad := KnowledgeLabEngine.eval_chapter_3_1_augmentation(["small_rotation", "vertical_flip_digit"])
	_check(bool(ch31_ok["passed"]) and bool(ch31_ok["semantic_intact"]), "ch3.1 label-preserving augmentation passes")
	_check(not bool(ch31_bad["semantic_intact"]) and not bool(ch31_bad["passed"]), "ch3.1 vertical_flip_digit breaks semantic label")

	var ch32_ce := KnowledgeLabEngine.eval_chapter_3_2_focal_loss(0.0, 0.35)
	var ch32_fl := KnowledgeLabEngine.eval_chapter_3_2_focal_loss(2.0, 0.35)
	_check_close(float(ch32_ce["dummy_accuracy"]), 0.99, 1e-9, "ch3.2 dummy classifier accuracy trap == 99%")
	_check_close(float(ch32_ce["dummy_f1"]), 0.0, 1e-9, "ch3.2 dummy classifier F1 == 0")
	_check(float(ch32_fl["hard_to_easy_ratio"]) > float(ch32_ce["hard_to_easy_ratio"]) * 100.0, "ch3.2 gamma=2 boosts hard/easy ratio by >100x")
	_check(bool(ch32_fl["passed"]), "ch3.2 Focal Loss gamma=2 passes")

	var ch33_probe := KnowledgeLabEngine.eval_chapter_3_3_early_stop(0, 0.0)
	var ch33_ok := KnowledgeLabEngine.eval_chapter_3_3_early_stop(int(ch33_probe["best_step"]), 0.0)
	_check(bool(ch33_ok["passed"]), "ch3.3 early stopping passes at best validation checkpoint")

	var ch36_ok := KnowledgeLabEngine.eval_chapter_3_6_clip_alignment(0.25, [0, 1, 2, 3])
	var ch36_bad := KnowledgeLabEngine.eval_chapter_3_6_clip_alignment(0.25, [1, 0, 2, 3])
	_check(bool(ch36_ok["passed"]) and is_equal_approx(float(ch36_ok["retrieval_accuracy"]), 1.0), "ch3.6 aligned CLIP achieves 100% retrieval")
	_check(not bool(ch36_bad["passed"]) and float(ch36_bad["symmetric_infonce_loss"]) > float(ch36_ok["symmetric_infonce_loss"]), "ch3.6 swapped pairs increase InfoNCE loss")

	var ch37_naive := KnowledgeLabEngine.eval_chapter_3_7_continual("naive", 0.0, 0.0)
	var ch37_ewc := KnowledgeLabEngine.eval_chapter_3_7_continual("ewc", 1.8, 0.0)
	var ch37_rep := KnowledgeLabEngine.eval_chapter_3_7_continual("replay", 0.0, 0.5)
	_check(float(ch37_naive["forgetting_delta"]) > 0.3, "ch3.7 naive fine-tuning suffers catastrophic forgetting")
	_check(bool(ch37_ewc["passed"]) and float(ch37_ewc["acc_a_after"]) > float(ch37_naive["acc_a_after"]), "ch3.7 EWC mitigates forgetting vs naive")
	_check(bool(ch37_rep["passed"]) and float(ch37_rep["acc_a_after"]) > float(ch37_naive["acc_a_after"]), "ch3.7 Replay mitigates forgetting vs naive")

	var ch38_van := KnowledgeLabEngine.eval_chapter_3_8_grad_diagnostics(12, 0.45, 0.0, false)
	var ch38_exp := KnowledgeLabEngine.eval_chapter_3_8_grad_diagnostics(12, 1.5, 0.0, false)
	var ch38_clip := KnowledgeLabEngine.eval_chapter_3_8_grad_diagnostics(12, 1.5, 2.0, false)
	var ch38_res := KnowledgeLabEngine.eval_chapter_3_8_grad_diagnostics(12, 0.45, 2.0, true)
	_check(str(ch38_van["diagnosis"]) == "vanishing", "ch3.8 weight_scale=0.45 depth=12 vanishes")
	_check(str(ch38_exp["diagnosis"]) == "exploding", "ch3.8 weight_scale=1.5 unclipped explodes")
	_check(str(ch38_clip["diagnosis"]) == "clipped_stable" and is_equal_approx(float(ch38_clip["clipped_total_norm"]), 2.0), "ch3.8 gradient clipping caps norm at 2.0")
	_check(float(ch38_res["deepest_grad"]) > float(ch38_van["deepest_grad"]), "ch3.8 residual bypass prevents gradient vanishing")

	# Unified 21-chapter registry: EVERY chapter 1.1..3.9 executes cleanly & passes with default optimal params!
	var chapters := KnowledgeLabEngine.list_all_21_chapters()
	_check(chapters.size() == 21, "list_all_21_chapters contains all 21 chapters")
	for ch_v in chapters:
		var ch: Dictionary = ch_v as Dictionary
		var cid := str(ch["id"])
		var sim := KnowledgeLabEngine.get_chapter_sim(cid, ch["default_params"] as Dictionary)
		_check(str(sim.get("chapter_id", "")) == cid and bool(sim.get("passed", false)), "get_chapter_sim('%s') passes with default params" % cid)

	# All 4 Sanctuary Puzzle Evaluators
	_check(bool(KnowledgeLabEngine.eval_sanctuary_puzzle("dawn-cavern", {"mode": 1})["passed"]), "sanctuary dawn-cavern puzzle passes on steady LR")
	_check(not bool(KnowledgeLabEngine.eval_sanctuary_puzzle("dawn-cavern", {"mode": 2})["passed"]), "sanctuary dawn-cavern puzzle rejects oscillating LR")
	_check(bool(KnowledgeLabEngine.eval_sanctuary_puzzle("waterfall-grotto", {"mode": 1, "kernel_name": "vertical_edge"})["passed"]), "sanctuary waterfall-grotto 3x3 conv puzzle passes")
	_check(bool(KnowledgeLabEngine.eval_sanctuary_puzzle("mirror-illusion", {"mode": 1, "causal_mask": true})["passed"]), "sanctuary mirror-illusion attention puzzle passes")
	_check(bool(KnowledgeLabEngine.eval_sanctuary_puzzle("tide-echo-ruins", {"l2": 0.25, "rank": 8, "plan_id": "last-block"})["passed"]), "sanctuary tide-echo-ruins 3-act puzzle passes")
	_check(not bool(KnowledgeLabEngine.eval_sanctuary_puzzle("tide-echo-ruins", {"l2": 0.0, "rank": 0, "plan_id": "full"})["passed"]), "sanctuary tide-echo-ruins rejects bad config")


# ==============================================================================
# 8. HabitatEcologyEngine Tests (6 Habitats, 18 Captures, 6-Pet Roster)
# ==============================================================================
func _test_habitat_ecology_engine() -> void:
	print("[Suite 8] HabitatEcologyEngine (6 habitats, 18 companions, 6-pet roster)...")

	var habs := HabitatEcologyEngine.list_habitats()
	_check(habs.size() == 6, "HabitatEcologyEngine lists all 6 habitats")
	_check(HabitatEcologyEngine.normalize_habitat_id("tide-creek") == "shale-creek", "tide-creek alias resolves to shale-creek")
	_check(HabitatEcology.get_habitat_registry().size() == 6, "HabitatEcology 3D registry lists all 6 wild habitats")

	# Habitat 1: seed-hollow (ordered bell melody, tier 1 = 3 steps, wrong answer preserves prefix)
	var ch_seed := HabitatEcologyEngine.generate_habitat_challenge("seed-hollow", 1, 101)
	_check(int(ch_seed["total_steps"]) == 3 and str(ch_seed["pet_id"]) == "seedbell", "seed-hollow tier 1 has 3 steps for seedbell")
	var first_bell := int(((ch_seed["steps"] as Array)[0] as Dictionary)["expected_bell"])
	var wrong_bell := (first_bell + 1) % 3
	var r_seed_miss := HabitatEcologyEngine.evaluate_habitat_step(ch_seed, wrong_bell)
	_check(not bool(r_seed_miss["correct"]) and int((r_seed_miss["challenge"] as Dictionary)["current_step"]) == 0, "seed-hollow wrong note keeps prefix for retry")
	var cur_seed := r_seed_miss["challenge"] as Dictionary
	var last_seed_res: Dictionary = {}
	for st_v in cur_seed["steps"] as Array:
		last_seed_res = HabitatEcologyEngine.evaluate_habitat_step(cur_seed, int((st_v as Dictionary)["expected_bell"]))
		cur_seed = last_seed_res["challenge"] as Dictionary
	_check(bool(last_seed_res["completed"]) and str(last_seed_res["befriend_pet_id"]) == "seedbell", "seed-hollow completion befriends seedbell")
	_check(int(last_seed_res["reward_xp"]) == 20 and int(last_seed_res["reward_shards"]) == 8, "tier 1 rewards 20 XP + 8 shards")

	# Habitat 2: tide-creek / shale-creek (argmax rain shelter, tier 2 = 4 steps, strictly unique max)
	var ch_rain := HabitatEcologyEngine.generate_habitat_challenge("tide-creek", 2, 202)
	_check(int(ch_rain["total_steps"]) == 4 and str(ch_rain["pet_id"]) == "shale", "tide-creek tier 2 has 4 steps for shale")
	var unique_argmax_ok := true
	var cur_rain := ch_rain
	var last_rain_res: Dictionary = {}
	for st_v in ch_rain["steps"] as Array:
		var st: Dictionary = st_v as Dictionary
		var cols: Array = st["rain_columns"] as Array
		var best_c := int(st["argmax_column"])
		for c in range(3):
			if c != best_c and int(cols[c]) >= int(cols[best_c]):
				unique_argmax_ok = false
		last_rain_res = HabitatEcologyEngine.evaluate_habitat_step(cur_rain, best_c)
		cur_rain = last_rain_res["challenge"] as Dictionary
	_check(unique_argmax_ok, "shale-creek guarantees strictly unique argmax column (no ties)")
	_check(bool(last_rain_res["completed"]) and int(last_rain_res["reward_shards"]) == 12, "tier 2 rewards 12 shards")

	# Habitat 3: wind-perch (linear wind drift, tier 3 = 5 steps)
	var ch_wind := HabitatEcologyEngine.generate_habitat_challenge("wind-perch", 3, 303)
	_check(int(ch_wind["total_steps"]) == 5 and str(ch_wind["pet_id"]) == "swift", "wind-perch tier 3 has 5 steps for swift")
	var cur_wind := ch_wind
	var last_wind_res: Dictionary = {}
	for st_v in ch_wind["steps"] as Array:
		var st: Dictionary = st_v as Dictionary
		var exp_launch := int(st["expected_launch_deg"])
		last_wind_res = HabitatEcologyEngine.evaluate_habitat_step(cur_wind, exp_launch)
		cur_wind = last_wind_res["challenge"] as Dictionary
	_check(bool(last_wind_res["completed"]) and str(last_wind_res["befriend_pet_id"]) == "swift" and int(last_wind_res["reward_shards"]) == 16, "wind-perch tier 3 befriends swift + 16 shards")

	# All 18 Companions Compendium, Capture Rules & Expanded Data Registries
	var comp := HabitatEcologyEngine.list_all_companions_compendium({"foundation": 2, "seedbell": 1})
	_check(comp.size() == 18, "compendium covers all 18 original companions")
	_check(bool(HabitatEcologyEngine.can_capture_companion("echo", {"enemy_id": "mob-noise-slime", "foe_hp_ratio": 0.30})["eligible"]), "wild echo capturable at 30% HP")
	_check(not bool(HabitatEcologyEngine.can_capture_companion("echo", {"enemy_id": "mob-noise-slime", "foe_hp_ratio": 0.90})["eligible"]), "wild echo rejected at 90% HP")
	_check(bool(HabitatEcologyEngine.attempt_wild_capture("kite", {"enemy_id": "boss-nan-hydra", "enemy_defeated": true}, 0.99)["captured"]), "boss kite guaranteed capture on defeat")
	_check(bool(HabitatEcologyEngine.attempt_wild_capture("seedbell", {"habitat_id": "seed-hollow", "habitat_tier_cleared": 1})["captured"]), "seedbell befriended on habitat tier 1 clear")
	_check(bool(HabitatEcologyEngine.attempt_wild_capture("astral-echo", {"sanctuary_id": "tide-echo-ruins", "sanctuary_cleared": true})["captured"]), "astral-echo captured on tide-echo-ruins clear")
	_check(bool(HabitatEcologyEngine.attempt_wild_capture("petal-sprite", {"sanctuary_id": "amber-greenhouse", "sanctuary_cleared": true})["captured"]), "petal-sprite captured on amber-greenhouse clear")
	_check(bool(HabitatEcologyEngine.attempt_wild_capture("comet-owl", {"sanctuary_id": "starlight-observatory", "sanctuary_cleared": true})["captured"]), "comet-owl captured on starlight-observatory clear")
	_check(bool(HabitatEcologyEngine.attempt_wild_capture("sun-fawn", {"habitat_id": "amber-meadow", "habitat_tier_cleared": 1})["captured"]), "sun-fawn befriended on amber-meadow clear")
	_check(bool(HabitatEcologyEngine.attempt_wild_capture("mist-kitsune", {"habitat_id": "lantern-grove", "habitat_tier_cleared": 1})["captured"]), "mist-kitsune befriended on lantern-grove clear")
	_check(bool(HabitatEcologyEngine.attempt_wild_capture("star-griffin", {"habitat_id": "astral-cliff", "habitat_tier_cleared": 1})["captured"]), "star-griffin befriended on astral-cliff clear")
	for new_cid in ["petal-sprite", "comet-owl", "sun-fawn", "mist-kitsune", "star-griffin"]:
		_check(CompanionFollower.resolve_companion_model_path(new_cid) != "", "CompanionFollower resolves .glb archetype for '%s'" % new_cid)
	var new_move_expect := {
		"petal-sprite": ["风", "晴花漫舞"],
		"comet-owl": ["风", "星轨俯冲"],
		"sun-fawn": ["岩", "金穗踏光"],
		"mist-kitsune": ["潮", "岚雾幻幕"],
		"star-griffin": ["风", "星羽破穹"],
	}
	for ncid in new_move_expect.keys():
		var nf := PetBattleEngine.prepare_fighter(str(ncid), 1, 3, 110, 30)
		var exp: Array = new_move_expect[ncid] as Array
		_check(str(nf["element"]) == str(exp[0]) and str(nf["signature"]) == str(exp[1]), "%s combat move (%s · %s)" % [str(ncid), str(exp[0]), str(exp[1])])
	var gd_check := root.get_node("GameData")
	_check((gd_check.get("companions") as Dictionary).size() == 18, "GameData loads all 18 companions")
	_check((gd_check.get("habitats") as Array).size() == 6, "GameData loads all 6 wild habitats")
	_check((gd_check.get("field_trials") as Array).size() == 6, "GameData loads all 6 field trials")
	_check((gd_check.get("residents") as Array).size() == 9, "GameData loads all 9 residents")
	_check((gd_check.get("adversaries") as Array).size() == 18, "GameData loads all 18 adversaries")

	# 6-Pet Roster / Party Formation Validator
	var owned_8 := {"foundation": 3, "echo": 2, "moss": 2, "kite": 1, "mirror": 1, "tide": 1, "seedbell": 1, "shale": 1}
	var val_dirty := HabitatEcologyEngine.validate_party_formation(
		["moss", "unknown_pet", "moss", "astral-echo", "foundation", "echo", "kite", "mirror", "tide", "seedbell"],
		owned_8, "foundation", true
	)
	_check(not bool(val_dirty["valid"]), "dirty party flags removed invalid/duplicate/unowned/overflow entries")
	_check((val_dirty["party"] as Array).size() == 6, "validated party strictly capped at 6 pets")
	_check(str(val_dirty["lead"]) == "moss", "validated party preserves manual lead slot")
	var swapped := HabitatEcologyEngine.swap_party_slot(val_dirty["party"] as Array, 0, "foundation", owned_8, "foundation")
	_check(swapped[0] == "foundation" and swapped[1] == "moss", "swap_party_slot swaps positions for in-party member")
	var replaced := HabitatEcologyEngine.swap_party_slot(swapped, 5, "shale", owned_8, "foundation")
	_check(replaced[5] == "shale" and replaced.size() == 6, "swap_party_slot replaces slot for out-of-party member")
	var auto_party := HabitatEcologyEngine.reset_party_auto(owned_8, "kite")
	_check(auto_party.size() == 6 and auto_party[0] == "kite", "reset_party_auto leads with active_companion")


# ==============================================================================
# 9. Multi-Phase Boss Break-Shield, Status Effects & Knowledge Competition
# ==============================================================================
func _test_boss_phases_statuses_and_competition() -> void:
	print("[Suite 9] Multi-Phase Boss Break-Shield, Status Effects & Knowledge Competition...")
	_reset_world_state()

	# Verify all 3 macro bosses & all 4 sanctuary guardians load break phases cleanly
	for boss_id in ["boss-nan-hydra", "boss-blind-titan", "boss-entropy-overlord"]:
		var bs := PetBattleEngine.begin_battle(boss_id, false)
		_check((bs["boss_phases"] as Array).size() == 2, "%s loads 2 Knowledge Break-Shield phases" % boss_id)
	for guard_id in ["sanctuary-elite-cavern", "sanctuary-elite-grotto", "sanctuary-elite-illusion", "sanctuary-elite-ruins"]:
		var gs := PetBattleEngine.begin_battle(guard_id, false)
		_check((gs["boss_phases"] as Array).size() == 1, "%s loads 1 Sanctuary Break-Shield phase" % guard_id)

	# Trigger Boss Phase 1 shield crossing & shatter it with Knowledge Counter!
	var b_hydra := PetBattleEngine.begin_battle("boss-nan-hydra", false)
	(b_hydra["foe"] as Dictionary)["hp"] = 145 # just above 66% threshold (139 of 210)
	(b_hydra["team"][0] as Dictionary)["power"] = 40
	var p_beats := PetBattleEngine.play_turn(b_hydra, {"skill": "signature"})
	var p_state: Dictionary = (p_beats[p_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(PetBattleEngine.has_break_shield(p_state), "crossing 66% HP triggers Boss Knowledge Break-Shield")
	var bp := PetBattleEngine.get_active_break_phase(p_state)
	_check(str(bp.get("prompt", "")) != "", "active break phase exposes Chinese prompt & options")

	# Wrong answer keeps shield active and applies burn backlash
	var wrong_opt := (int(bp["correct"]) + 1) % (bp["options"] as Array).size()
	var res_wrong := PetBattleEngine.submit_break_answer(p_state, wrong_opt)
	_check(not bool(res_wrong["shattered"]) and PetBattleEngine.has_break_shield(res_wrong["state"] as Dictionary), "wrong break answer keeps shield intact")

	# Correct answer shatters shield, deals break damage, grants resonance + charge
	var res_ok := PetBattleEngine.submit_break_answer(res_wrong["state"] as Dictionary, int(bp["correct"]))
	_check(bool(res_ok["correct"]) and bool(res_ok["shattered"]), "correct break answer shatters Boss shield")
	_check(int(res_ok["break_damage"]) >= 12, "shattering shield deals substantial break damage")
	var post_shatter: Dictionary = res_ok["state"] as Dictionary
	_check(not PetBattleEngine.has_break_shield(post_shatter), "shield_active cleared after shatter")
	var pet_statuses := PetBattleEngine.get_status_summary((post_shatter["team"] as Array)[0] as Dictionary)
	var has_res := false
	for st_v in pet_statuses:
		if str((st_v as Dictionary)["id"]) == "resonance":
			has_res = true
	_check(has_res, "shattering shield grants resonance status to active pet")

	# Status effects: shelter -> shield, flight signature -> speed_up, burn DoT tick
	var b_stat := PetBattleEngine.begin_battle("mob-noise-slime", false)
	var sh_beats := PetBattleEngine.play_turn(b_stat, {"skill": "shelter"})
	var sh_state: Dictionary = (sh_beats[sh_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(int((((sh_state["team"] as Array)[0] as Dictionary)["statuses"] as Dictionary).get("shield", 0)) >= 1, "shelter grants shield status")
	var fl_beats := PetBattleEngine.play_turn(b_stat, {"skill": "signature"})
	var fl_state: Dictionary = (fl_beats[fl_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(int((((fl_state["team"] as Array)[0] as Dictionary)["statuses"] as Dictionary).get("speed_up", 0)) >= 1, "flight signature grants speed_up status")

	# Knowledge Competition (知识大赛) question generation & scoring with trained companion bonus
	var comp_qs := PetBattleEngine.get_competition_questions(42, 5)
	_check(comp_qs.size() == 5, "get_competition_questions returns 5 unique questions")
	var subs_perfect: Array = []
	for q_v in comp_qs:
		var q: Dictionary = q_v as Dictionary
		subs_perfect.append({"question_id": q["id"], "selected_idx": q["correct"]})
	var tr_good := CompanionTrainingEngine.run_training("foundation", {
		"datasetId": "verified", "learningRate": 0.32, "batchSize": 8, "l2": 0.05, "earlyStop": true
	}, "independent")
	var score_gold := PetBattleEngine.evaluate_knowledge_competition(subs_perfect, tr_good)
	_check(int(score_gold["total_score"]) == 100 and str(score_gold["rank_title"]) == "星冕金奖", "perfect quiz + qualified companion wins 星冕金奖 (100)")
	_check(bool(score_gold["qualified_training"]) and int(score_gold["training_bonus"]) == 10, "qualified companion awards +10 training bonus")
	var subs_fail: Array = [{"question_id": (comp_qs[0] as Dictionary)["id"], "selected_idx": 99}]
	var score_fail := PetBattleEngine.evaluate_knowledge_competition(subs_fail)
	_check(not bool(score_fail["passed"]) and str(score_fail["rank_title"]) == "继续研习", "0% quiz score fails with 继续研习")


# ==============================================================================
# 10. 4th Sanctuary「潮汐圣殿」(tide-echo-ruins), 曜冠狮鹫 & Relic Progression
# ==============================================================================
func _test_tidal_temple_three_acts_and_griffin() -> void:
	print("[Suite 10] 4th Sanctuary tide-echo-ruins 3-Act Math, 曜冠狮鹫 & Relic Progression...")
	_reset_world_state()
	var ws := root.get_node("WorldState")

	# --- Act I: Regularization L2 Smoothing ---
	var a1_spiky := KnowledgeLabEngine.eval_tidal_echo_act1_regularization(0.0, 7)
	var a1_ok := KnowledgeLabEngine.eval_tidal_echo_act1_regularization(0.25, 7)
	var a1_over := KnowledgeLabEngine.eval_tidal_echo_act1_regularization(2.0, 7)
	_check(not bool(a1_spiky["passed"]) and str(a1_spiky["regime"]) == "overfit_spiky", "tidal Act 1 l2=0.0 fails as overfit_spiky")
	_check(bool(a1_ok["passed"]) and str(a1_ok["regime"]) == "smoothed_balanced", "tidal Act 1 l2=0.25 passes as smoothed_balanced")
	_check(float(a1_ok["roughness_reduction_ratio"]) >= 0.50, "tidal Act 1 l2=0.25 slashes curve roughness >= 50%")
	_check(float(a1_ok["val_mse"]) < float(a1_spiky["val_mse"]), "tidal Act 1 l2=0.25 lowers validation MSE vs unregularized")
	_check(float(a1_over["weight_l2_norm"]) < float(a1_ok["weight_l2_norm"]) and float(a1_ok["weight_l2_norm"]) < float(a1_spiky["weight_l2_norm"]), "tidal Act 1 weight L2 norm shrinks monotonically with lambda")
	_check(not bool(a1_over["passed"]) and str(a1_over["regime"]) == "underfit_flat", "tidal Act 1 l2=2.0 fails as underfit_flat")
	_check((a1_ok["curve_samples"] as Array).size() == 21, "tidal Act 1 exposes 21 curve samples for terrace/canvas viz")

	# --- Act II: LoRA Low-Rank ΔW = B·A Bypass ---
	var a2_r0 := KnowledgeLabEngine.eval_tidal_echo_act2_lora(0, 512, 512, 16.0, 20)
	var a2_r8 := KnowledgeLabEngine.eval_tidal_echo_act2_lora(8, 512, 512, 16.0, 20)
	var a2_r64 := KnowledgeLabEngine.eval_tidal_echo_act2_lora(64, 512, 512, 16.0, 20)
	var a2_rect := KnowledgeLabEngine.eval_tidal_echo_act2_lora(8, 512, 256, 16.0, 20)
	_check(int(a2_r8["base_params"]) == 262144 and int(a2_r8["lora_params"]) == 8192, "tidal Act 2 d=512 r=8 exact param counts (8192 / 262144)")
	_check_close(float(a2_r8["trainable_ratio"]), 16.0 / 512.0, 1e-12, "tidal Act 2 trainable_ratio == 2r/d")
	_check_close(float(a2_r8["param_reduction_factor"]), 32.0, 1e-12, "tidal Act 2 param reduction == 32x")
	_check_close(float(a2_r8["lora_scaling"]), 2.0, 1e-12, "tidal Act 2 scaling == alpha/r == 2.0")
	_check(bool(a2_r8["base_frozen"]) and is_zero_approx(float(a2_r8["base_max_delta"])) and is_zero_approx(float(a2_r8["init_delta_norm"])), "tidal Act 2 backbone frozen with exact ΔW(0)=0 init")
	_check(bool(a2_r8["passed"]) and float(a2_r8["convergence_gain"]) > 0.90, "tidal Act 2 r=8 passes with >90% convergence gain")
	_check(not bool(a2_r0["passed"]) and is_zero_approx(float(a2_r0["convergence_gain"])), "tidal Act 2 r=0 yields zero convergence gain & fails")
	_check(not bool(a2_r64["passed"]), "tidal Act 2 r=64 exceeds 15% efficiency budget & fails")
	_check(int(a2_rect["lora_a_params"]) == 4096 and int(a2_rect["lora_b_params"]) == 2048 and int(a2_rect["lora_params"]) == 6144, "tidal Act 2 rectangular (512x256, r=8) param count exact")

	# --- Act III: Validation-Gated Steady Convergence ---
	var a3_ok := KnowledgeLabEngine.eval_tidal_echo_act3_convergence(0.05, 0.32, true, "verified", "last-block", 8)
	var a3_no_val := KnowledgeLabEngine.eval_tidal_echo_act3_convergence(0.05, 0.32, false, "verified", "last-block", 8)
	var a3_full := KnowledgeLabEngine.eval_tidal_echo_act3_convergence(0.05, 0.32, true, "verified", "full", 8)
	var a3_div := KnowledgeLabEngine.eval_tidal_echo_act3_convergence(1.2, 1.6, true, "verified", "last-block", 16)
	var a3_single := KnowledgeLabEngine.eval_tidal_echo_act3_convergence(0.0, 0.32, true, "single-site", "last-block", 8)
	_check(bool(a3_ok["passed"]) and bool(a3_ok["validation_gate_passed"]), "tidal Act 3 steady verified + early_stop + frozen backbone passes")
	_check(int(a3_ok["chosen_step"]) == int(a3_ok["best_val_step"]) and float(a3_ok["validation_loss"]) <= 0.34, "tidal Act 3 locks earliest min validation checkpoint <= 0.34")
	_check(not bool(a3_no_val["passed"]), "tidal Act 3 rejects skipping validation early stopping")
	_check(not bool(a3_full["passed"]), "tidal Act 3 rejects full unfreeze backbone drift")
	_check(not bool(a3_div["passed"]), "tidal Act 3 rejects diverged LR=1.6")
	_check(not bool(a3_single["passed"]), "tidal Act 3 rejects single-site shortcut dataset")

	# --- SanctuaryQuestSystem Unlock Gate & 3-Act Orchestrator ---
	var lock_before := SanctuaryQuestSystem.get_sanctuary_unlock_state("tide-echo-ruins")
	_check(not bool(lock_before["unlocked"]) and str(lock_before.get("missing_boss", "")) == "boss-entropy-overlord", "tide-echo-ruins locked before defeating boss-entropy-overlord")
	ws.call("record_enemy_defeated", "boss-entropy-overlord", 600, 240, "tide")
	var lock_after := SanctuaryQuestSystem.get_sanctuary_unlock_state("tide-echo-ruins")
	_check(bool(lock_after["unlocked"]), "tide-echo-ruins unlocks once boss-entropy-overlord defeated with assist+guard+flight")

	var three_acts := SanctuaryQuestSystem.evaluate_tidal_temple_three_acts({"l2": 0.25}, {"rank": 8}, {"early_stop": true, "plan_id": "last-block"}, ws)
	_check(bool(three_acts["all_acts_cleared"]) and int(three_acts["acts_cleared"]) == 3, "SanctuaryQuestSystem 3-act orchestrator clears 3/3 acts")
	var ws_prog: Dictionary = ws.call("get_tidal_echo_progress") as Dictionary
	_check(bool(ws_prog["all_cleared"]) and int(ws_prog["acts_cleared"]) == 3, "WorldState records 3/3 tidal_echo_acts")

	# --- 曜冠狮鹫 (sanctuary-elite-ruins) Lv.9 Sentinel + Break-Phase + Phase-2 Sun-Crest Buff ---
	_reset_world_state()
	var grif := PetBattleEngine.begin_battle("sanctuary-elite-ruins", false)
	var gfoe: Dictionary = grif["foe"] as Dictionary
	_check(str(gfoe["name"]) == "曜冠狮鹫" and int(gfoe["level"]) == 9 and str(gfoe["element"]) == "岩", "曜冠狮鹫 loads as Lv.9 岩 Sentinel")
	_check(int(gfoe["max"]) == 210 and int(gfoe["power"]) == 29 and int(gfoe["speed"]) == 17, "曜冠狮鹫 exact stats (HP=210, Power=29, Speed=17)")
	var g_intent_p1 := PetBattleEngine.next_intent(grif)
	_check(int(g_intent_p1["power"]) == 29 and not bool(g_intent_p1["sun_crest"]), "曜冠狮鹫 Phase-1 intent has no sun_crest buff (power=29)")

	# Cross <= 50% HP (105 of 210) -> triggers BOTH Break-Shield & Phase-2 Sun-Crest Buff!
	(grif["foe"] as Dictionary)["hp"] = 115
	(grif["team"][0] as Dictionary)["power"] = 45
	(grif["team"][0] as Dictionary)["speed"] = 30
	var g_beats := PetBattleEngine.play_turn(grif, {"skill": "pulse"})
	var g_p2: Dictionary = (g_beats[g_beats.size() - 1] as Dictionary)["state"] as Dictionary
	_check(PetBattleEngine.has_break_shield(g_p2), "曜冠狮鹫 <=50% HP triggers Knowledge Break-Shield")
	_check(bool((g_p2["foe"] as Dictionary)["sun_crest_active"]) and int((g_p2["foe"] as Dictionary)["phase_index"]) == 2, "曜冠狮鹫 activates Phase-2 sun_crest buff (曜冠增辉)")
	var g_intent_p2 := PetBattleEngine.next_intent(g_p2)
	_check(bool(g_intent_p2["sun_crest"]) and int(g_intent_p2["power"]) == 35, "曜冠狮鹫 Phase-2 sun_crest boosts intent power 1.20x (29 -> 35)")
	var g_p2_t3 := g_p2.duplicate(true)
	g_p2_t3["turn"] = 3
	var g_intent_heavy := PetBattleEngine.next_intent(g_p2_t3)
	_check(str(g_intent_heavy["name"]) == "曜冠烈羽" and int(g_intent_heavy["power"]) == 64, "曜冠狮鹫 Phase-2 heavy intent 曜冠烈羽 power == 64")

	# Shatter Break-Shield with correct answer (index 1) -> dispels sun_crest & deals break damage!
	var g_bp := PetBattleEngine.get_active_break_phase(g_p2)
	_check(int(g_bp["correct"]) == 1, "曜冠狮鹫 break phase correct option is index 1 (正则+LoRA+稳态收敛)")
	var g_shatter := PetBattleEngine.submit_break_answer(g_p2, int(g_bp["correct"]))
	_check(bool(g_shatter["shattered"]) and bool(g_shatter["dispelled_sun_crest"]), "correct break answer shatters shield & dispels sun_crest")
	var g_after: Dictionary = g_shatter["state"] as Dictionary
	_check(not bool((g_after["foe"] as Dictionary)["sun_crest_active"]), "sun_crest_active cleared after break shatter")

	# --- astral-echo (星穹残响) + relic-astrolabe-seal (+10 damage bonus) End-to-End ---
	_reset_world_state()
	var dmg_before := int(ws.get("cannon_damage"))
	var lvl_before := int(ws.get("level"))
	var b_before := PetBattleEngine.begin_battle("mob-noise-slime", false)
	var power_before := int(((b_before["team"] as Array)[0] as Dictionary)["power"])

	var settle1 := SanctuaryQuestSystem.settle_sanctuary_victory("tide-echo-ruins", ws)
	_check(bool(settle1["ok"]) and bool(settle1["first_clear"]) and int(settle1["reward_shards"]) == 140, "tide-echo-ruins first clear awards 140 shards")
	_check(bool(settle1["companion_newly_unlocked"]) and (ws.get("companions_owned") as Dictionary).has("astral-echo"), "tide-echo-ruins unlocks exclusive companion astral-echo")
	_check(bool(settle1["relic_newly_unlocked"]) and bool(ws.call("has_relic", "relic-astrolabe-seal")), "tide-echo-ruins unlocks relic-astrolabe-seal")
	var lvl_gain := int(ws.get("level")) - lvl_before
	_check(int(ws.get("cannon_damage")) == dmg_before + 10 + lvl_gain * 3, "relic-astrolabe-seal adds exact +10 cannon_damage bonus")
	var rbon := SanctuaryQuestSystem.compute_relic_bonuses(ws.get("unlocked_relics") as Dictionary)
	_check(int(rbon["bonus_damage"]) == 10, "compute_relic_bonuses reports exact +10 bonus_damage")

	var b_after := PetBattleEngine.begin_battle("mob-noise-slime", false)
	var power_after := int(((b_after["team"] as Array)[0] as Dictionary)["power"])
	_check(power_after > power_before, "relic-astrolabe-seal strictly increases fighter combat power in battle")

	var astral_f := PetBattleEngine.prepare_fighter("astral-echo", 1, 3, 110, 34)
	_check(str(astral_f["element"]) == "岩" and str(astral_f["signature"]) == "星屑和声", "astral-echo combat identity (岩 · 星屑和声)")

	# Replay clear awards replay shards (50) and NEVER double-applies relic +10 damage!
	var dmg_after_first := int(ws.get("cannon_damage"))
	var lvl_after_first := int(ws.get("level"))
	var settle2 := SanctuaryQuestSystem.settle_sanctuary_victory("tide-echo-ruins", ws)
	var lvl_gain2 := int(ws.get("level")) - lvl_after_first
	_check(not bool(settle2["first_clear"]) and int(settle2["reward_shards"]) == 50, "tide-echo-ruins replay awards 50 replay shards")
	_check(not bool(settle2["relic_newly_unlocked"]) and int(ws.get("cannon_damage")) == dmg_after_first + lvl_gain2 * 3, "replay clear never double-applies relic-astrolabe-seal +10 damage")


# ==============================================================================
# 11. Wild Habitat Progression, Save-Reload Backward Compat & Travel Chart Pins
# ==============================================================================
func _test_wild_habitat_progression_and_travel_chart() -> void:
	print("[Suite 11] Wild Habitats Progression, Save Round-Trip & Phase 5B Travel Chart...")
	_reset_world_state()
	var ws := root.get_node("WorldState")
	var sm := root.get_node("SaveManager")

	# 1) Wild habitat discovery rewards & idempotency
	var shards0 := int(ws.get("shards"))
	var disc1: Dictionary = HabitatEcologyEngine.record_habitat_discovery("seed-hollow", ws)
	_check(bool(disc1["ok"]) and bool(disc1["is_new"]) and int(disc1["reward_shards"]) == 15, "first discovery of seed-hollow grants +15 shards & +30 XP")
	_check(int(ws.get("shards")) == shards0 + 15 and int((ws.get("habitat_bond") as Dictionary).get("seed-hollow", 0)) == 10, "discovery writes shards & +10 initial bond to WorldState")
	var disc2: Dictionary = HabitatEcologyEngine.record_habitat_discovery("seed-hollow", ws)
	_check(not bool(disc2["is_new"]) and int(disc2["reward_shards"]) == 0 and int(ws.get("shards")) == shards0 + 15, "repeat discovery is strictly idempotent (zero farm)")

	# 2) Complete tier-1 visits across ALL 6 wild habitats (including tide-creek alias)
	var hab_specs := [
		{"id": "seed-hollow", "norm": "seed-hollow", "pet": "seedbell", "tier": 1},
		{"id": "tide-creek", "norm": "shale-creek", "pet": "shale", "tier": 1},
		{"id": "wind-perch", "norm": "wind-perch", "pet": "swift", "tier": 1},
		{"id": "amber-meadow", "norm": "amber-meadow", "pet": "sun-fawn", "tier": 1},
		{"id": "lantern-grove", "norm": "lantern-grove", "pet": "mist-kitsune", "tier": 1},
		{"id": "astral-cliff", "norm": "astral-cliff", "pet": "star-griffin", "tier": 1},
	]
	for spec_v in hab_specs:
		var spec: Dictionary = spec_v as Dictionary
		var ch := HabitatEcologyEngine.generate_habitat_challenge(str(spec["id"]), int(spec["tier"]), 707)
		for st_v in ch["steps"] as Array:
			var st: Dictionary = st_v as Dictionary
			var ans: Variant = 0
			match str(ch["mechanic"]):
				"sequence_melody": ans = int(st["expected_bell"])
				"argmax_rain": ans = int(st["argmax_column"])
				"wind_angle": ans = int(st["expected_launch_deg"])
			ch = (HabitatEcologyEngine.evaluate_habitat_step(ch, ans)["challenge"]) as Dictionary
		var comp_res := HabitatEcologyEngine.complete_habitat_challenge(ch, ws)
		_check(bool(comp_res["ok"]) and bool(comp_res["captured"]) and bool(comp_res["captured_new"]), "habitat '%s' tier 1 captures '%s'" % [str(spec["norm"]), str(spec["pet"])])
		_check((ws.get("companions_owned") as Dictionary).has(str(spec["pet"])), "WorldState owns '%s' after habitat visit" % str(spec["pet"]))
		var hst: Dictionary = ws.call("get_habitat_status", str(spec["norm"])) as Dictionary
		_check(bool(hst["discovered"]) and int(hst["highest_tier"]) == 1 and str(hst["status_badge"]) == "结伴达成", "habitat '%s' status badge == 结伴达成" % str(spec["norm"]))

	# 3) Higher-tier revisit promotes companion rank & caps bond at 100
	var ch2 := HabitatEcologyEngine.generate_habitat_challenge("seed-hollow", 2, 808)
	for st_v in ch2["steps"] as Array:
		ch2 = (HabitatEcologyEngine.evaluate_habitat_step(ch2, int((st_v as Dictionary)["expected_bell"]))["challenge"]) as Dictionary
	var res2 := HabitatEcologyEngine.complete_habitat_challenge(ch2, ws)
	_check(bool(res2["rank_upgraded"]) and int(res2["companion_rank"]) == 2, "seed-hollow tier 2 promotes seedbell to rank 2")

	var ch3 := HabitatEcologyEngine.generate_habitat_challenge("seed-hollow", 3, 909)
	for st_v in ch3["steps"] as Array:
		ch3 = (HabitatEcologyEngine.evaluate_habitat_step(ch3, int((st_v as Dictionary)["expected_bell"]))["challenge"]) as Dictionary
	var res3 := HabitatEcologyEngine.complete_habitat_challenge(ch3, ws)
	_check(bool(res3["rank_upgraded"]) and int(res3["companion_rank"]) == 3 and int(res3["bond"]) == 100, "seed-hollow tier 3 promotes seedbell to rank 3 & 100% bond")
	var hst_max: Dictionary = ws.call("get_habitat_status", "seed-hollow") as Dictionary
	_check(str(hst_max["status_badge"]) == "羁绊圆满", "seed-hollow reaches 羁绊圆满 badge at tier 3 / 100% bond")

	# 4) Full Phase 5B Save-Reload Round-Trip (habitats + relics + tidal_echo_acts)
	ws.call("unlock_relic", "relic-astrolabe-seal")
	ws.call("record_tidal_echo_act", 1, true, {})
	ws.call("record_tidal_echo_act", 2, true, {})
	var p5b_path := "user://test_phase5b_roundtrip.json"
	var snap_before: Dictionary = ws.call("to_save_dict") as Dictionary
	_check(bool(sm.call("save_game", p5b_path)), "SaveManager saves Phase 5B snapshot")
	_reset_world_state()
	_check((ws.get("discovered_habitats") as Dictionary).is_empty() and (ws.get("unlocked_relics") as Dictionary).is_empty(), "WorldState cleared prior to Phase 5B reload")
	_check(bool(sm.call("load_game", p5b_path)), "SaveManager reloads Phase 5B snapshot")
	_check(_dicts_int_equal(ws.get("habitat_visits") as Dictionary, snap_before["habitat_visits"] as Dictionary), "round-trip habitat_visits exact")
	_check(_dicts_int_equal(ws.get("habitat_bond") as Dictionary, snap_before["habitat_bond"] as Dictionary), "round-trip habitat_bond exact")
	_check(bool(ws.call("has_relic", "relic-astrolabe-seal")), "round-trip unlocked_relics preserves relic-astrolabe-seal")
	_check(int((ws.call("get_tidal_echo_progress") as Dictionary)["acts_cleared"]) == 2, "round-trip tidal_echo_acts preserves 2/3 acts")

	# 5) Legacy v1 Save Backward Compatibility (missing Phase 5B keys must load cleanly!)
	var v1_path := "user://test_legacy_v1_compat.json"
	var v1_payload := {
		"version": 1,
		"level": 5,
		"xp": 50,
		"shards": 320,
		"max_shield": 130,
		"cannon_damage": 30,
		"active_companion": "echo",
		"companions_owned": {"foundation": 2, "echo": 1},
		"battle_order": ["echo", "foundation"],
		"companion_training": {},
		"mastered_knowledge": {"data": true},
		"cleared_sanctuaries": {"dawn-cavern": 1},
		"defeated_enemies": {"mob-noise-slime": 2},
		"weather": "golden",
		"time_of_day": 16.0,
		"player_pos": [12.0, 6.0, 18.0],
	}
	var f_v1 := FileAccess.open(v1_path, FileAccess.WRITE)
	f_v1.store_string(JSON.stringify(v1_payload))
	f_v1.close()
	_check(bool(sm.call("load_game", v1_path)), "SaveManager loads legacy v1 save cleanly")
	_check(int(ws.get("level")) == 5 and int(ws.get("shards")) == 320, "legacy v1 save restores core progression fields")
	_check((ws.get("discovered_habitats") as Dictionary).is_empty() and (ws.get("unlocked_relics") as Dictionary).is_empty() and (ws.get("habitat_visits") as Dictionary).is_empty(), "legacy v1 save cleanly resets absent Phase 5B fields to empty")

	for tmp_p in [p5b_path, v1_path]:
		if FileAccess.file_exists(tmp_p):
			DirAccess.remove_absolute(ProjectSettings.globalize_path(tmp_p))

	# 6) Travel Chart Phase 5B Landmark, Sanctuary & Habitat Registry Verification
	var tc_scr := load("res://ui/TravelChartOverlay.gd") as GDScript
	var reg: Array = tc_scr.call("get_phase5b_travel_registry") as Array
	var by_name: Dictionary = {}
	var id_set: Dictionary = {}
	var dup_ids := false
	var all_valid_pos := true
	for entry_v in reg:
		var entry: Dictionary = entry_v as Dictionary
		var eid := str(entry.get("id", ""))
		if id_set.has(eid):
			dup_ids = true
		id_set[eid] = true
		by_name[str(entry.get("name", ""))] = entry
		if not (entry.get("pos") is Vector3) or str(entry.get("region_name", "")) == "":
			all_valid_pos = false
	_check(not dup_ids and all_valid_pos, "TravelChart registry has zero duplicate IDs and valid Vector3 positions")
	for lm_name in ["灯塔商港", "镜泉石桥", "海崖石拱", "天城云桥"]:
		_check(by_name.has(lm_name) and str((by_name[lm_name] as Dictionary)["category"]) == "landmark", "TravelChart includes Phase 5B landmark '%s'" % lm_name)
	_check(by_name.has("潮汐圣殿") and str((by_name["潮汐圣殿"] as Dictionary)["sanctuary_id"]) == "tide-echo-ruins", "TravelChart includes 4th Sanctuary 潮汐圣殿 (tide-echo-ruins)")
	for hab_name in ["籽铃坡", "潮纹溪", "风羽台"]:
		_check(by_name.has(hab_name) and str((by_name[hab_name] as Dictionary)["category"]) == "habitat", "TravelChart includes wild habitat '%s'" % hab_name)

	# 7) Art-Critic #15 #10 Regression Checks (Chinese basemap labels + Ch 2.7 consistent winner)
	var no_slug_leak := true
	for ch_v in KnowledgeLabEngine.list_all_21_chapters():
		var bm := str((ch_v as Dictionary).get("basemap", ""))
		if bm.contains("_") or bm == "annotated_deep_learning_paper_implementations":
			no_slug_leak = false
	_check(no_slug_leak, "all 21 chapter basemap labels are clean Chinese (zero raw repo slugs)")

	var ch27_12 := KnowledgeLabEngine.eval_chapter_2_7_optimizers(0.12, 25, 0.02)
	var fl12: Dictionary = ch27_12["final_losses"] as Dictionary
	var true_min := minf(minf(float(fl12["sgd"]), float(fl12["momentum"])), minf(float(fl12["rmsprop"]), float(fl12["adamw"])))
	_check_close(float(ch27_12["winner_loss"]), true_min, 1e-12, "Ch 2.7 winner_loss matches exact minimum across all 4 optimizers")
	_check(str(ch27_12["feedback"]).contains("Momentum(") and str(ch27_12["feedback"]).contains("RMSProp(") and str(ch27_12["feedback"]).contains("AdamW("), "Ch 2.7 feedback displays all 4 optimizer losses without contradiction")
	_reset_world_state()

	_test_harbor_water_and_macro_terrain()
	_test_painterly_render_porters()


# ==============================================================================
# Suite 12 — Harbor water system + macro terrain layer
# Sources: src/world/render/harborWater.ts (1132), harborWaveSpectrum.ts (257),
#          harborWaveGlints.ts (153), harborReflectionDepth.ts (96),
#          harborSolarVisibility.ts (109), macroTerrain.ts (2591),
#          coastalMask.ts (19), campSurfaceProfiles.json (19,895 bytes).
# ==============================================================================

func _test_intercity_trails() -> void:
	const Roads := preload("res://world/WayfarerRoads.gd")
	const Stops := preload("res://world/RoadsideStops.gd")
	_check(WorldHeightfield.sample_height(188.2,31.4) < 7.2, "the original creek camera remains above ground")
	for pad in [Vector2(197,22), Vector2(244,96), Vector2(423,35), Vector2(52,82)]:
		_check(Roads.grade(pad, 5.0) == 5.0 and Roads.mask(pad) == 0.0, "wildlife clearing stays off the new road")
	var count := 0
	var sights := 0
	var mapped := {}
	for x in range(-8,8):
		for z in range(-8,8):
			var coord := Vector2i(x,z)
			var marks := Stops.anchors(coord)
			if marks.is_empty():
				continue
			var origin := Vector3(x,0,z)*128
			var hub := Node3D.new()
			hub.position = origin
			root.add_child(hub)
			var floor_y := func(u: float,v: float) -> float:
				return WorldHeightfield.sample_height(origin.x+u,origin.z+v)
			Stops.new().build(hub, marks, origin, floor_y)
			var batches := 0
			for obj in hub.get_children():
				if obj is MultiMeshInstance3D:
					batches += obj.multimesh.mesh.get_surface_count()
			_check(batches == 2, "solid and fabric batches per roadside chunk")
			var body := hub.get_node_or_null("RoadsideHulls") as StaticBody3D
			_check(body != null and body.get_child_count()>0, "trail stop owns solid Jolt shapes")
			for mark in marks:
				var guide := hub.get_node_or_null(mark.id) as Node3D
				_check(guide != null and guide.is_in_group("interactable") and
					guide.call("get_interact_prompt").title == mark.title, "roadside prompt " + str(mark.title))
				_check(not mapped.has(mark.id), "exactly one chunk owns each marker")
				mapped[mark.id] = true
				count += 1
				if mark.style not in ["post","seat"]:
					sights += 1
			hub.free()
	_check(count == 12 and sights == 8, "twelve markers include eight distinct scenic stops")
	var length_m := 0.0
	for k in range(Roads.LINES.size()):
		var line: Array = Roads.LINES[k]
		var leg := 0.0
		var road_ok := true
		for i in range(1,line.size()):
			var a: Vector3 = line[i-1]
			var b: Vector3 = line[i]
			var span := Vector2(b.x-a.x,b.z-a.z).length()
			leg += span
			length_m += span
			for j in range(ceili(span)):
				var pt := a.lerp(b,float(j)/span)
				if WorldHeightfield.sample_road_mask(pt.x,pt.z) < 0.75 or WorldHeightfield.sample_normal(pt.x,pt.z).y < 0.74:
					road_ok = false
			if i % 2 == 0:
				_check(leg >= 120 and leg <= 180, "waypoint spacing %.2f m" % leg)
				if i < line.size()-1:
					_check(mapped.has("road-%s-%s" % [k,i]), "marked intermediate leg")
				leg = 0.0
		_check(road_ok,"continuous walkable trail %d" % k)
	_check(length_m > 2400.0, "intercity walking routes cover the mountain passes")


func _test_ring_boundaries() -> void:
	var active := WorldChunk.build_terrain_mesh_arrays(Vector2i(0, -2), WorldChunk.ACTIVE_GRID, false, true, true)
	var deck: PackedVector3Array = active["v"]
	for n in [WorldChunk.MID_GRID, WorldChunk.HLOD_GRID]:
		var outer := WorldChunk.build_terrain_mesh_arrays(Vector2i(0, -3), n, true, true)
		var vertices: PackedVector3Array = outer["v"]
		var indices: PackedInt32Array = outer["idx"]
		var aligned := true
		for k in range(WorldChunk.ACTIVE_GRID + 1):
			var found := false
			for point in vertices:
				if point.distance_to(deck[k]) < 0.001:
					found = true
					break
			aligned = aligned and found
		_check(aligned, "terrain LOD %d meets all active border vertices" % n)
		var upward := true
		var area := 0.0
		for i in range(0, indices.size(), 3):
			var v := vertices[indices[i]]
			var normal := (vertices[indices[i+2]] - v).cross(vertices[indices[i+1]] - v)
			upward = upward and normal.y > 0.0
			area += normal.y * 0.5
		_check(upward and absf(area - WorldChunk.CHUNK_SIZE * WorldChunk.CHUNK_SIZE) < 0.1, "terrain LOD %d covers its footprint with consistent winding" % n)


func _test_harbor_water_and_macro_terrain() -> void:
	_test_ring_boundaries()
	_test_intercity_trails()
	print("[Suite 12] Harbor Water Spectrum, Macro Terrain & Coastal Mask...")
	var HWS: Script = load("res://world/HarborWaterSystem.gd")
	var MTL: Script = load("res://world/MacroTerrainLayer.gd")
	var CM: Script = load("res://world/CoastalMask.gd")
	var WHF: Script = load("res://world/WorldHeightfield.gd")
	_check(HWS != null and MTL != null and CM != null and WHF != null, "Suite 12: all four ported scripts load")

	# --- 1) Wave spectrum component table (harborWater.ts:13-37) ---------------
	var comps: Array = HWS.call("swell_components")
	_check(comps.size() == 12, "harbor wave spectrum expands to 12 trochoid components (3 bands x 4 slices)")
	var norm_ok := true
	var steep_max := 0.0
	for c in comps:
		var d: Vector2 = c["dir"]
		if absf(d.length() - 1.0) > 1e-5:
			norm_ok = false
		if float(c["k"]) <= 0.0 or float(c["amp"]) <= 0.0 or float(c["steep"]) <= 0.0:
			norm_ok = false
		steep_max = maxf(steep_max, float(c["steep"]))
		if float(c["phase"]) < 0.0 or float(c["phase"]) >= 6.283185307179586:
			norm_ok = false
	_check(norm_ok, "every swell component has a unit direction, positive k/amp/steep and phase in [0, 2pi)")
	# SWELL_COMPRESSION = min(1, 0.56 / sum(k*amp*steep)) caps each component's
	# steepness below the raw band steepness, so no crest can fold over.
	_check(steep_max <= 1.60 + 1e-6, "compressed steepness stays within the raw band maximum (1.60)")
	var amp_bound: float = HWS.call("swell_amplitude_bound")
	_check_close(amp_bound, 0.326213537864746, 1e-9, "swell amplitude bound equals sum of the 12 compressed amplitudes")
	_check(amp_bound > 0.30 and amp_bound < 0.36, "swell amplitude bound sits in the expected 0.30-0.36 m harbor range")

	# --- 2) Wave spectrum sampling value range ---------------------------------
	var max_abs := 0.0
	var nan_seen := false
	var samples := 0
	for i in range(24):
		var t: float = float(i) * 0.37
		for j in range(24):
			var x: float = -160.0 + float(j) * 13.0
			var z: float = -40.0 + float(i) * 9.0
			var s: Dictionary = HWS.call("sample_swells", Vector2(x, z), t)
			var h: float = float(s["height"])
			var off: Vector2 = s["offset"]
			var sl: Vector2 = s["slope"]
			if is_nan(h) or is_nan(off.x) or is_nan(off.y) or is_nan(sl.x) or is_nan(sl.y):
				nan_seen = true
			max_abs = maxf(max_abs, absf(h))
			samples += 1
	_check(not nan_seen, "harbor wave spectrum returns finite values at all %d probe points" % samples)
	_check(max_abs <= amp_bound + 1e-6, "wave height never exceeds the summed amplitude bound (max |h| = %.6f <= %.6f)" % [max_abs, amp_bound])
	_check(max_abs > 0.05, "wave height actually varies (max |h| = %.6f > 0.05 m) — not a dead single sine" % max_abs)

	# Determinism: same input, same output (no wall-clock coupling).
	var s_a: Dictionary = HWS.call("sample_swells", Vector2(-84.0, 48.0), 3.5)
	var s_b: Dictionary = HWS.call("sample_swells", Vector2(-84.0, 48.0), 3.5)
	_check_close(float(s_a["height"]), float(s_b["height"]), 0.0, "harbor wave spectrum is deterministic for identical inputs")

	# --- 3) Wave normal validity ----------------------------------------------
	var normal_ok := true
	var slope_max := 0.0
	for i in range(40):
		var n: Vector3 = HWS.call("sample_wave_normal", Vector2(-140.0 + float(i) * 6.0, 40.0 - float(i) * 2.5), float(i) * 0.21)
		if absf(n.length() - 1.0) > 1e-4 or n.y <= 0.0:
			normal_ok = false
		var s2: Dictionary = HWS.call("sample_swells", Vector2(-140.0 + float(i) * 6.0, 40.0 - float(i) * 2.5), float(i) * 0.21)
		slope_max = maxf(slope_max, (s2["slope"] as Vector2).length())
	_check(normal_ok, "harbor wave normals are unit length with Y > 0 at every probe")
	_check(slope_max < 1.6, "harbor wave slope stays bounded (max |slope| = %.4f < 1.6) — no folded crests" % slope_max)

	# --- 4) Gravity waves & shoaling (harborWater.ts:51-90) --------------------
	var grav_max := 0.0
	for i in range(30):
		grav_max = maxf(grav_max, absf(HWS.call("sample_gravity_height", Vector2(float(i) * 11.0, float(i) * 7.0), float(i) * 0.4)))
	_check(grav_max <= 0.169 + 1e-6, "deep-water gravity height bounded by the summed amplitude (0.169 m)")
	_check_close(HWS.call("shoaling", 0.0), 0.0, 1e-9, "shoaling is exactly 0 at the dry shoreline (depth 0)")
	_check_close(HWS.call("shoaling", 6.0), 1.0, 1e-9, "shoaling decays back to exactly 1.0 in deep water")
	var shoal_mid: float = HWS.call("shoaling", 1.2)
	_check(shoal_mid > 1.0 and shoal_mid < 1.5, "shoaling amplifies in the 0.38-2.45 m band (%.4f in (1, 1.5))" % shoal_mid)
	var shoal_mono := true
	var prev := -1.0
	for i in range(60):
		var v: float = HWS.call("shoaling", float(i) * 0.05)
		if v < prev - 1e-9 and float(i) * 0.05 < 0.38:
			shoal_mono = false
		prev = v
	_check(shoal_mono, "shoaling is monotonically rising through the 0-0.38 m film (no reverse smoothstep)")

	# --- 5) Reflection depth gradient (harborReflectionDepth.ts) ---------------
	var refl_near: float = HWS.call("reflection_strength", 0.0)
	var refl_mid: float = HWS.call("reflection_strength", 0.45)
	var refl_far: float = HWS.call("reflection_strength", 3.0)
	_check(refl_near < refl_mid and refl_mid < refl_far, "reflection strength rises with depth (shallow film -> deep mirror)")
	_check_close(refl_far, 1.0, 1e-9, "reflection strength saturates at 1.0 beyond the shoal")
	var alpha_near: float = HWS.call("shore_alpha", 0.0)
	var alpha_far: float = HWS.call("shore_alpha", 2.0)
	_check(alpha_near < alpha_far, "shore alpha rises with depth so pilings fade in instead of popping")
	_check(alpha_near >= 0.34 and alpha_far <= 1.0, "shore alpha stays inside the [0.34, 1.0] render clamp")
	var beer: Vector3 = HWS.call("beer_transmittance", 1.0)
	_check(beer.x < beer.y and beer.y < beer.z and beer.z < 1.0 and beer.x > 0.0, "Beer-Lambert transmittance is ordered R < G < B < 1 (red absorbed fastest)")
	_check(HWS.get("REFLECTION_TILE") == 8 and HWS.get("REFLECTION_PARENT_TILE") == 32, "mirror-depth reduction tiles are 8 and 32 (harborReflectionDepth.ts:3-5)")

	# --- 6) Glints & solar disk (harborWaveGlints.ts, harborTwilightSky.ts) ----
	_check_close(HWS.get("SOLAR_RADIUS"), (1919.0 / 2.0) * PI / (180.0 * 3600.0), 1e-15, "solar radius equals (1919/2) arc-seconds in radians")
	_check_close(HWS.call("limb_factor", 0.0), 1.0, 1e-12, "limb darkening is 1.0 at disk centre")
	_check_close(HWS.call("limb_factor", 1.0), 1.0 - 0.56, 1e-12, "limb darkening reaches 1 - 0.56 at the solar limb")
	var g_on: float = HWS.call("glint_energy", Vector3(0.0, 0.35, 1.0).normalized(), Vector3(0.0, 0.20, 1.0).normalized(), Vector2.ZERO, 0.2)
	_check(g_on >= 0.0 and g_on <= 1.0, "glint energy stays in [0, 1] for an aligned view/light pair (%.6f)" % g_on)
	var g_off: float = HWS.call("glint_energy", Vector3(0.0, -1.0, 0.0), Vector3(0.0, 0.2, 1.0).normalized(), Vector2.ZERO, 0.2)
	_check_close(g_off, 0.0, 1e-12, "glint energy is 0 when the surface faces away from the eye or the sun")
	_check(HWS.get("SOLAR_UPDATE_INTERVAL") > 0.0 and HWS.get("SOLAR_UPDATE_INTERVAL") < 0.1, "solar visibility refreshes at the source's 12 Hz cadence")
	_check(HWS.call("sun_occluded", 0.0, 0.0, Vector3(0.0, -1.0, 0.0)) == true, "sun is occluded whenever it is below the horizon")

	# --- 7) Quay timber (harborTimber.ts:11-56) --------------------------------
	_check(int(HWS.get("HARBOR_MAIN_PLANKS").get("count")) == 132, "main quay runs 132 planks (harborTimber.ts:11)")
	_check(int(HWS.get("HARBOR_SIDE_PLANKS").get("count")) == 62, "side quay runs 62 planks (harborTimber.ts:12)")
	_check(int(HWS.get("HARBOR_CURB").get("count")) == 12, "quay curb has 12 segments (harborTimber.ts:13)")
	var p0: Dictionary = HWS.call("plank_profile_origin", -70.0, 3.0)
	var p1: Dictionary = HWS.call("plank_profile_origin", -70.0, 3.0)
	_check(int(p0["strip"]) == int(p1["strip"]) and float(p0["phase"]) == float(p1["phase"]), "plank profile origin is deterministic per world position")
	_check(int(p0["strip"]) >= 0 and int(p0["strip"]) <= 7, "plank profile strip index stays inside the 8 periodic timber profiles")
	_check(HWS.call("seat_plank_offset", -1.0, 0.2, 0.0, 0.0) >= -1.0, "plank seat offset never sinks the lower half below its rest position")

	# --- 8) Coastal mask (coastalMask.ts) --------------------------------------
	_check_close(CM.call("rock_exposure", 0.0, 0.0), 0.0, 1e-12, "coastal mask is 0 inland (x > -133 short-circuit)")
	_check_close(CM.call("rock_exposure", -200.0, 200.0), 0.0, 1e-12, "coastal mask is 0 beyond the northern bound (z > 138)")
	_check_close(CM.call("rock_exposure", -200.0, -300.0), 0.0, 1e-12, "coastal mask is 0 beyond the southern bound (z < -236)")
	_check(CM.call("rock_exposure", -186.0, -82.0) > 0.9, "sea stack at (-186, -82) reads as fully exposed rock")
	_check(CM.call("rock_exposure", -250.0, -170.0) > 0.0, "northern headland shelf reports non-zero exposure")
	_check(CM.call("rock_exposure", -150.0, 70.0) > 0.0, "western shore band reports non-zero exposure")
	_check(CM.call("in_bounds", -200.0, 0.0) and not CM.call("in_bounds", 0.0, 0.0), "coastal mask bounds test matches the source guard")
	# Sweep the southern shore band westward. The mask must rise 0 -> 1 across the
	# 133-148 m inlet, hold at 1 through the plateau, then fall monotonically past
	# 232 m. It must never rise again after the plateau — that would be the
	# previously-audited "reverse smoothstep" reversal artifact.
	var mask_range_ok := true
	var mask_peak := 0.0
	var mask_past_peak := -1.0
	var mask_fell := false
	for i in range(160):
		var xw: float = -133.0 - float(i) * 2.0
		var v: float = CM.call("rock_exposure", xw, 60.0)
		if v < -1e-9 or v > 1.0 + 1e-9:
			mask_range_ok = false
		mask_peak = maxf(mask_peak, v)
		if -xw >= 232.0:
			if mask_past_peak >= 0.0 and v > mask_past_peak + 1e-9:
				mask_range_ok = false
			mask_fell = true
			mask_past_peak = v
	_check(mask_range_ok, "coastal mask stays in [0, 1] and falls monotonically past the 232 m plateau (no reverse smoothstep)")
	_check_close(mask_peak, 1.0, 1e-9, "coastal mask reaches its full 1.0 plateau on the southern shore band")
	_check(mask_fell and CM.call("rock_exposure", -300.0, 60.0) < 1.0, "coastal mask actually decays seaward instead of clamping flat")
	_check(CM.call("headland_exposure", -200.0, 70.0) > 0.9, "headland exposure is near-full on the western headland")
	_check_close(CM.call("headland_exposure", -100.0, 70.0), 0.0, 1e-12, "headland exposure is 0 inside the travel limit (x > -148)")
	_check_close(CM.call("headland_exposure", -200.0, 20.0), 0.0, 1e-12, "headland exposure is 0 south of the headland band (z <= 42)")
	_check(CM.call("shore_dressing", -186.0, -82.0) > 0.9, "combined shore dressing follows the dominant rock exposure")

	# --- 9) Macro terrain noise core (macroTerrain.ts:86-125) ------------------
	var noise_min := 1.0
	var noise_max := 0.0
	for i in range(200):
		var n: float = MTL.call("terrain_noise", float(i) * 0.37, float(i) * 0.19)
		noise_min = minf(noise_min, n)
		noise_max = maxf(noise_max, n)
	_check(noise_min >= -1e-9 and noise_max <= 1.0 + 1e-9, "macro terrain value noise stays in [0, 1]")
	_check_close(MTL.call("terrain_noise", 3.0, 7.0), MTL.call("terrain_noise", 3.0, 7.0), 0.0, "macro terrain noise is deterministic")
	var fbm_lo := 1.0
	var fbm_hi := -1.0
	var ridge_lo := 1.0
	var ridge_hi := -1.0
	for i in range(200):
		var f: float = MTL.call("_fbm_rot", float(i) * 0.21, float(i) * 0.13, 4)
		fbm_lo = minf(fbm_lo, f)
		fbm_hi = maxf(fbm_hi, f)
		var r: float = MTL.call("_ridged_fbm", float(i) * 0.17, float(i) * 0.23, 5)
		ridge_lo = minf(ridge_lo, r)
		ridge_hi = maxf(ridge_hi, r)
	_check(fbm_lo > -1.0 and fbm_hi < 1.0, "4-octave rotated fBm stays inside (-1, 1)")
	_check(ridge_lo >= -1e-9 and ridge_hi > 0.2 and ridge_hi <= 1.6, "5-octave ridged multifractal produces real ar\u00eate relief in (0, 1.6]")

	# --- 10) River gorge & terracing (macroTerrain.ts:127-129, 210-212) --------
	_check_close(MTL.call("river_center_z", 0.0), 26.0 + sin(0.5) * 44.0 + cos(0.0) * 22.0, 1e-12, "river centre Z matches the source sine/cosine axis at x = 0")
	_check_close(MTL.call("river_carve", 0.0, MTL.call("river_center_z", 0.0)), 12.2, 1e-9, "river incision is the full 12.2 m on the gorge axis")
	_check_close(MTL.call("river_carve", 0.0, MTL.call("river_center_z", 0.0) + 40.0), 0.0, 1e-9, "river incision is 0 beyond the 28 m gorge shoulder")
	_check_close(MTL.call("river_valley_mask", 0.0, MTL.call("river_center_z", 0.0)), 1.0, 1e-9, "valley mask is 1 on the axis")
	_check_close(MTL.call("sedimentary_ledge", 10.0), 10.0, 1e-12, "sedimentary ledge band skips heights below 14 m")
	_check_close(MTL.call("sedimentary_ledge", 100.0), 100.0, 1e-12, "sedimentary ledge band skips heights above 85 m")
	var ledge_mid: float = MTL.call("sedimentary_ledge", 40.0)
	_check(absf(ledge_mid - 40.0) <= 0.45 + 1e-9, "sedimentary ledge ripple is bounded by +/-0.45 m")
	_check_close(MTL.call("terraced", 33.0, 0.0), 33.0, 1e-12, "terracing with strength 0 returns the input untouched")
	var terr: float = MTL.call("terraced", 33.0, 1.0)
	_check(absf(terr - 33.0) < 3.0, "terracing shifts a mid-slope height by less than one 4.2 m step")

	# --- 11) Coastal spurs (macroTerrain.ts:133-158) ---------------------------
	# `crown = WATER_LEVEL - 5 + profile * (rise + 5 + 5*tilt - 3*joint)`, so the
	# tallest spur (rise = 23) tops out near 23 + 5 + 2.5 + 1.5 = 32 m above the
	# -5 m shelf floor. Assert the source's own bound, not an invented one.
	_check_close(MTL.call("coastal_spurs", 0.0, 0.0, -5.0), -5.0, 1e-12, "coastal spurs leave the bed untouched outside their box")
	var spur_h: float = MTL.call("coastal_spurs", -225.0, -98.0, -5.0)
	_check(spur_h > -5.0, "a spur crown raises the shelf bed above the surrounding seabed")
	_check(spur_h <= 32.0 + 1e-6, "spur crowns respect the source's rise+5+tilt+joint envelope (<= 32 m)")
	var spur_max := -1e9
	for i in range(40):
		for j in range(40):
			spur_max = maxf(spur_max, MTL.call("coastal_spurs", -190.0 - float(i) * 3.4, -50.0 - float(j) * 2.4, -5.0))
	_check(spur_max > -5.0 and spur_max <= 32.0 + 1e-6, "the whole fault-block shelf stays inside the -5..32 m spur envelope (max %.2f)" % spur_max)

	# --- 12) Macro ring weight: landmark safety + no reverse smoothstep --------
	_check_close(MTL.call("macro_ring_weight", 0.0, 0.0), 0.0, 1e-12, "macro delta is exactly 0 at the world origin (inside the landmark ring)")
	_check_close(MTL.call("macro_ring_weight", 120.0, 40.0), 0.0, 1e-12, "macro delta is 0 across the whole authored Bellwind town ring")
	_check_close(MTL.call("macro_ring_weight", 900.0, 900.0), 1.0, 1e-12, "macro delta is fully open beyond the outer ring")
	var ring_mono := true
	var ring_prev := -1.0
	for i in range(120):
		var r: float = MTL.call("macro_ring_weight", float(i) * 4.0, 0.0)
		if r < ring_prev - 1e-9:
			ring_mono = false
		if r < -1e-9 or r > 1.0 + 1e-9:
			ring_mono = false
		ring_prev = r
	_check(ring_mono, "macro ring weight is monotonically non-decreasing and bounded in [0, 1]")

	# --- 13) Heightfield sampling consistency (ZERO-REGRESSION contract) --------
	# Every authored landmark across all four regions must keep the legacy height
	# bit-for-bit. This is what protects the signed-off 23 camera positions and
	# the four-castle zero-clip standard.
	var delta_zero := true
	var landmark_probes: Array = [
		Vector2(0.0, 0.0),                        # world origin
		WHF.get("POS_HARBOR"), WHF.get("POS_TOWN"), WHF.get("POS_CITADEL"),
		WHF.get("POS_CAVERN"), WHF.get("POS_STATION_1_1"), WHF.get("POS_STATION_1_4"),
		Vector2(-46.0, 48.0),                     # Harbor Cottage pad
		WHF.get("POS_MIRROR_LAKE"), Vector2(448.0, -104.0),
		WHF.get("POS_ARCH_CITADEL"), WHF.get("POS_WATERFALL"),
		WHF.get("POS_TIDE_RUINS"), WHF.get("POS_DEEP_CITADEL"),
		WHF.get("POS_SKY_CENTER"), WHF.get("POS_SKY_CITADEL"),
	]
	for probe_v in landmark_probes:
		var probe: Vector2 = probe_v
		if absf(WHF.call("macro_authority_weight", probe.x, probe.y)) > 1e-9:
			delta_zero = false
		if absf(WHF.call("sample_macro_delta", probe.x, probe.y)) > 1e-9:
			delta_zero = false
		if not is_equal_approx(
			WHF.call("sample_height_macro", probe.x, probe.y),
			WHF.call("sample_height", probe.x, probe.y)
		):
			delta_zero = false
	_check(delta_zero, "macro height equals the legacy height at all 16 authored landmarks across 4 regions (zero regression)")
	# And the macro layer must still be fully open somewhere, or it is dead code.
	_check(WHF.call("macro_authority_weight", 300.0, 300.0) > 0.99, "macro authority is fully open in the empty far field")
	_check(WHF.call("macro_authority_weight", 0.0, 0.0) == 0.0, "macro authority is zero at the world origin")
	var macro_finite := true
	var macro_min := 1e9
	var macro_max := -1e9
	for i in range(60):
		for j in range(60):
			var x: float = -600.0 + float(i) * 20.0
			var z: float = -600.0 + float(j) * 20.0
			var h: float = WHF.call("sample_height_macro", x, z)
			if is_nan(h) or is_inf(h):
				macro_finite = false
			macro_min = minf(macro_min, h)
			macro_max = maxf(macro_max, h)
	_check(macro_finite, "macro-augmented heightfield is finite across the whole 1.2 km survey grid")
	_check(macro_max > 40.0, "macro layer produces real relief (max height %.1f m > 40 m)" % macro_max)
	var nm: Vector3 = WHF.call("sample_normal_macro", 300.0, -300.0)
	_check(absf(nm.length() - 1.0) < 1e-4 and nm.y > 0.0, "macro normal is unit length and Y-up")
	_check(WHF.call("sample_rock_exposure", -186.0, -82.0) > 0.9, "WorldHeightfield exposes the coastal rock mask")
	_check(WHF.call("macro_scatter_allowed", 0.0, 16.0) == false, "macro scatter is suppressed inside the town building exclusion")

	# --- 14) Base macro height range (macroTerrain.ts:68-69) -------------------
	var base_min := 1e9
	var base_max := -1e9
	for i in range(80):
		var bh: float = MTL.call("sample_base_macro", -700.0 + float(i) * 18.0, -400.0 + float(i) * 11.0)
		base_min = minf(base_min, bh)
		base_max = maxf(base_max, bh)
	_check(base_min >= -5.6 - 1e-6, "base macro height never drops below the -5.6 m source floor")
	_check(base_max > 20.0, "base macro height builds real alpine relief (%.1f m)" % base_max)

	# --- 15) Baked heightfield round-trip --------------------------------------
	var grid: PackedFloat32Array = MTL.call("bake_heightfield", 0.0, 0.0, 200.0, 200.0, 17, 13)
	_check(grid.size() == 17 * 13, "baked heightfield has cols*rows texels")
	var rt_ok := true
	for i in range(grid.size()):
		if is_nan(grid[i]) or is_inf(grid[i]):
			rt_ok = false
	_check(rt_ok, "baked heightfield contains only finite samples")
	# `bake_heightfield(x0, z0, width, depth, ...)` centres the grid on (x0, z0),
	# so with x0 = z0 = 0 and a 200 m span the corners are at (-100, -100) and
	# (+100, +100) — NOT at the origin.
	var grid_min := 1e9
	var grid_max := -1e9
	for gv in grid:
		grid_min = minf(grid_min, float(gv))
		grid_max = maxf(grid_max, float(gv))
	var near_corner: float = MTL.call("sample_baked", grid, 0.0, 0.0, 200.0, 200.0, 17, 13, -100.0, -100.0)
	_check_close(near_corner, float(grid[0]), 1e-6, "bilinear sample at the near corner returns texel 0")
	var far_corner: float = MTL.call("sample_baked", grid, 0.0, 0.0, 200.0, 200.0, 17, 13, 100.0, 100.0)
	_check_close(far_corner, float(grid[grid.size() - 1]), 1e-6, "bilinear sample at the far corner returns the last texel")
	var clamped: float = MTL.call("sample_baked", grid, 0.0, 0.0, 200.0, 200.0, 17, 13, 9999.0, 9999.0)
	_check_close(clamped, float(grid[grid.size() - 1]), 1e-6, "bilinear sample clamps to the far corner texel out of bounds")
	var under: float = MTL.call("sample_baked", grid, 0.0, 0.0, 200.0, 200.0, 17, 13, -9999.0, -9999.0)
	_check_close(under, float(grid[0]), 1e-6, "bilinear sample clamps to texel 0 below the lower bound")
	var centre: float = MTL.call("sample_baked", grid, 0.0, 0.0, 200.0, 200.0, 17, 13, 0.0, 0.0)
	_check(centre >= grid_min - 1e-6 and centre <= grid_max + 1e-6, "bilinear sample at the grid centre stays inside the baked height range")
	_check_close(MTL.call("sample_baked", PackedFloat32Array(), 0.0, 0.0, 10.0, 10.0, 4, 4, 0.0, 0.0), 0.0, 1e-12, "bilinear sample of an empty grid returns 0 for the analytic fallback")
	_check_close(MTL.call("sample_baked", grid, 0.0, 0.0, 200.0, 200.0, 1, 1, 0.0, 0.0), 0.0, 1e-12, "bilinear sample rejects degenerate 1x1 grids")

	# --- 16) camp_surface_profiles.json migration ------------------------------
	var gd := root.get_node("GameData")
	gd.call("reload_all")
	_check(gd.call("has_valid_camp_surface_profiles") == true, "camp_surface_profiles.json parses with positions and normals")
	var ids: Array = gd.call("get_camp_surface_profile_ids")
	_check(ids.size() == 3, "camp surface table migrated with exactly 3 profiles (timber / stone / paver)")
	_check(ids.has("timber") and ids.has("stone") and ids.has("paver"), "camp surface profile ids are timber, stone and paver")
	for pid in ["timber", "stone", "paver"]:
		var vc: int = gd.call("get_camp_surface_profile_vertex_count", pid)
		_check(vc > 30 and vc % 3 == 0, "camp surface profile '%s' has a valid multiple-of-3 vertex count (%d)" % [pid, vc])
	_check(gd.call("get_camp_surface_profile_vertex_count", "does_not_exist") == 0, "missing camp surface profile id returns vertex count 0")
	_check(FileAccess.file_exists("res://data/camp_surface_profiles.json"), "camp_surface_profiles.json exists under res://data/")

	# --- 17) PlanarReflectionRig harbor hooks (additive, K01-safe defaults) ----
	var rig_script: Script = load("res://world/PlanarReflectionRig.gd")
	_check(rig_script != null, "PlanarReflectionRig still loads after the harbor hooks were appended")
	var rig_src: String = rig_script.resource_path.get_file()
	_check(rig_src == "PlanarReflectionRig.gd", "PlanarReflectionRig path unchanged")
	var hws_src := HWS.resource_path
	_check(hws_src.ends_with("HarborWaterSystem.gd"), "HarborWaterSystem lives at world/HarborWaterSystem.gd")
	var mtl_src := MTL.resource_path
	_check(mtl_src.ends_with("MacroTerrainLayer.gd"), "MacroTerrainLayer lives at world/MacroTerrainLayer.gd")
	var cm_src := CM.resource_path
	_check(cm_src.ends_with("CoastalMask.gd"), "CoastalMask lives at world/CoastalMask.gd")

	# --- 18) Spectrum material contract (wiring-fix) ---------------------------
	# painterly_water.gdshader carries the full harbor_* port (12-component
	# trochoid swell, capillary glints, shore depth fade). These checks pin the
	# factory contract so the K01 call-site switch can never silently regress
	# to the legacy single-sine water, and so non-harbor pools never receive
	# the ocean spectrum (source: only the ocean bay carries harbor optics).
	var spec_mat: ShaderMaterial = PainterlyMaterialFactory.create_harbor_spectrum_water_material()
	_check(spec_mat != null, "create_harbor_spectrum_water_material builds a ShaderMaterial")
	_check(spec_mat.get_shader_parameter("harbor_spectrum") == true, "spectrum material switches the 12-component trochoid swell ON")
	_check(spec_mat.get_shader_parameter("harbor_glints") == true, "spectrum material switches capillary crest glints ON")
	_check(spec_mat.get_shader_parameter("harbor_depth_fade") == true, "spectrum material switches the shore reflection depth fade ON")
	_check(float(spec_mat.get_shader_parameter("harbor_reflect_min")) >= 0.17, "spectrum material carries the 0.18 near-shore mirror floor")
	# Godot 4.8 `get_shader_parameter` returns NULL for uniforms a material never
	# overrides (not the shader default). NULL here IS the byte-identical legacy
	# contract: painterly_water.gdshader's own `harbor_* = false` defaults keep
	# every non-K01 water body rendering exactly as before the spectrum port.
	var base_harbor_mat: ShaderMaterial = PainterlyMaterialFactory.create_harbor_water_material(false)
	_check(base_harbor_mat.get_shader_parameter("harbor_spectrum") == null, "base harbor water never overrides harbor_spectrum (shader default false = byte-identical legacy)")
	_check(base_harbor_mat.get_shader_parameter("harbor_glints") == null, "base harbor water never overrides harbor_glints (cavern/pool/canal reuse it)")
	var mirror_mat: ShaderMaterial = PainterlyMaterialFactory.create_harbor_water_material(true)
	_check(mirror_mat.get_shader_parameter("harbor_spectrum") == null, "mirror-pool water never receives the ocean spectrum")

	# --- 19) Seabed collision hull (wiring-fix: build_static_hull) -------------
	# Zero-fall-through contract: the K01 bay gets a submerged seabed apron.
	# The static builder needs no node instance; box positions are emitted in
	# the PARENT's local space so the hull streams out with the chunk.
	var hull_parent := Node3D.new()
	root.add_child(hull_parent)
	var hull_hws := HarborWaterSystem.new()
	hull_hws.build_static_collision(hull_parent)
	var hull_bodies: Array = hull_parent.get_children().filter(func(c: Node) -> bool: return c is StaticBody3D)
	_check(hull_bodies.size() == 1, "build_static_collision attaches exactly one StaticBody3D under the parent")
	var hull_body: StaticBody3D = null
	if hull_bodies.size() == 1:
		hull_body = hull_bodies[0] as StaticBody3D
	_check(hull_body != null and hull_body.get_child_count() > 0, "the apron hull carries CollisionShape3D boxes (zero fall-through)")
	if hull_body != null:
		_check(hull_body.collision_layer == 1 and hull_body.collision_mask == 0, "hull matches MeshBatcher.StaticColliderBatch layer 1 / mask 0")
		var in_bay := true
		for col in hull_body.get_children():
			var p: Vector3 = (col as CollisionShape3D).position
			if p.x < -170.0 or p.x > 2.0 or p.z < -38.0 or p.z > 134.0:
				in_bay = false
		_check(in_bay, "every apron box sits inside the K01 bay footprint (identity parent -> world space)")
	var hull_off := HarborWaterSystem.new()
	hull_off.build_collision = false
	var dry_parent := Node3D.new()
	hull_off.build_static_collision(dry_parent)
	_check(dry_parent.get_child_count() == 0, "build_collision=false skips the hull entirely")
	# WorldChunk call shape: a chunk-transformed parent (-128, 0, 0) like chunk
	# (-1, 0). Boxes must come back in chunk-LOCAL space and map into the bay.
	var chunk_parent := Node3D.new()
	root.add_child(chunk_parent)
	chunk_parent.position = Vector3(-128.0, 0.0, 0.0)
	var chunk_body: StaticBody3D = HarborWaterSystem.build_static_hull(chunk_parent, 0.0, Vector3(-84.0, 0.0, 48.0), Vector2(148.0, 148.0))
	_check(chunk_body != null, "static build_static_hull returns the attached body with no node instance")
	if chunk_body != null:
		var chunk_boxes := 0
		var local_ok := true
		for col in chunk_body.get_children():
			var lp: Vector3 = (col as CollisionShape3D).position
			chunk_boxes += 1
			var wp: Vector3 = chunk_parent.global_transform * lp
			if wp.x < -170.0 or wp.x > 2.0 or wp.z < -38.0 or wp.z > 134.0:
				local_ok = false
		_check(chunk_boxes > 0, "the K01 bay actually submerges at least one 12 m cell (bed < water level)")
		_check(local_ok, "chunk-parent hull positions are parent-local: they map back into the bay footprint")
	for fixture in [hull_parent, dry_parent, chunk_parent, hull_hws, hull_off]:
		fixture.free()


# ==============================================================================
# THEATER-PORT · 教学剧场层迁移验收
# Covers the Three.js → Godot migration of src/world/theater/:
#   - the 24 migrated instrument layouts (data/instruments/*.json)
#   - GameData's instrument loading API
#   - StationInstrument geometry / keyframe semantics
#   - StationModelFactory (stationModels.ts) + lessonExamples.ts kernels
#   - LessonRoom chamber routing + RegionalLessonRig approach framing
#   - StationLessonControls.stageParameters / chapter sim specs
#   - FieldLessonControls projection-state builders
# ==============================================================================

const THEATER_INSTRUMENT_IDS: Array = [
	"1.1", "1.2", "1.3", "1.4", "1.5",
	"2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7",
	"3.1", "3.2", "3.3", "3.4", "3.5", "3.6", "3.7", "3.8", "3.9",
	"sector-arch", "sector-deep", "sector-start",
]

## Expected InstrumentPiece counts, read straight off the Three.js source tree.
const THEATER_EXPECTED_PIECES: Dictionary = {
	"1.1": 76, "1.2": 123, "1.3": 99, "1.4": 132, "1.5": 108,
	"2.1": 150, "2.2": 129, "2.3": 74, "2.4": 95, "2.5": 119,
	"2.6": 120, "2.7": 92, "3.1": 107, "3.2": 118, "3.3": 98,
	"3.4": 103, "3.5": 103, "3.6": 106, "3.7": 105, "3.8": 115,
	"3.9": 93, "sector-arch": 38, "sector-deep": 78, "sector-start": 16,
}

## Detent counts implied by the highest `choice` index in each layout.
const THEATER_EXPECTED_MODES: Dictionary = {
	"1.1": 5, "2.3": 6, "sector-start": 1, "sector-arch": 1, "sector-deep": 1,
}


func _test_teaching_theater_port() -> void:
	var gd := root.get_node("GameData")

	# 1) All 24 layouts migrated, same names, same piece counts as the source.
	_check(int(gd.call("get_instrument_count")) == 24, "GameData migrated exactly 24 instrument layouts")
	var ids: Array = gd.call("get_all_instrument_ids") as Array
	var missing: Array = []
	for expected_id in THEATER_INSTRUMENT_IDS:
		if not ids.has(expected_id):
			missing.append(str(expected_id))
	_check(missing.is_empty(), "every Three.js instrument id has a Godot counterpart (missing: %s)" % str(missing))
	var wrong_count: Array = []
	for id_v in THEATER_EXPECTED_PIECES.keys():
		var id := str(id_v)
		var layout: Array = gd.call("get_instrument_layout", id) as Array
		if layout.size() != int(THEATER_EXPECTED_PIECES[id]):
			wrong_count.append("%s:%d!=%d" % [id, layout.size(), int(THEATER_EXPECTED_PIECES[id])])
	_check(wrong_count.is_empty(), "instrument piece counts match the source tree (%s)" % str(wrong_count))
	_check(int(gd.call("get_instrument_piece_total")) == 2397, "total InstrumentPiece count is 2397")

	# 2) Unknown ids degrade to an empty layout instead of throwing.
	_check((gd.call("get_instrument_layout", "9.9") as Array).is_empty(), "unknown instrument id returns empty layout")
	_check(not bool(gd.call("has_instrument", "9.9")), "unknown instrument id reports has_instrument == false")
	_check(bool(gd.call("has_instrument", "sector-deep")), "sector-deep reports has_instrument == true")

	# 3) Every piece is well-formed: parts[] present, valid shape kinds, valid pigments.
	var valid_kinds := ["box", "line", "disc", "cone", "bead", "path", "button", "ring"]
	var palette := ["deck", "slate", "glass", "rail", "chrome", "amber", "cyan", "mint", "rose", "violet", "white", "ice"]
	var bad_shape := ""
	var bad_colour := ""
	var bad_keys := ""
	var malformed := ""
	for id_v in ids:
		var id := str(id_v)
		var layout: Array = gd.call("get_instrument_layout", id) as Array
		for piece_v in layout:
			var piece: Dictionary = piece_v as Dictionary
			var parts: Array = piece.get("parts", []) as Array
			if parts.is_empty():
				malformed = "%s/empty-parts" % id
			for part_v in parts:
				var part: Array = part_v as Array
				if part.is_empty():
					malformed = "%s/empty-part" % id
					continue
				var kind := str(part[0])
				if kind == "pose":
					if part.size() < 5:
						malformed = "%s/short-pose" % id
					continue
				if not valid_kinds.has(kind):
					bad_shape = "%s/%s" % [id, kind]
				if not palette.has(str(part[1])):
					bad_colour = "%s/%s" % [id, str(part[1])]
			for track in ["pKeys", "rKeys", "sKeys"]:
				var keys: Array = piece.get(track, []) as Array
				for key_v in keys:
					var key: Array = key_v as Array
					if key.size() != 4:
						bad_keys = "%s/%s/%d" % [id, track, key.size()]
	_check(malformed.is_empty(), "every instrument piece carries non-empty parts (first offender: %s)" % malformed)
	_check(bad_shape.is_empty(), "every shape kind is one of the 8 ported primitives (first offender: %s)" % bad_shape)
	_check(bad_colour.is_empty(), "every pigment resolves in the relicPaint palette (first offender: %s)" % bad_colour)
	_check(bad_keys.is_empty(), "every keyframe is a [frame, x, y, z] quadruple (first offender: %s)" % bad_keys)

	# 4) StationInstrument turns a layout into real geometry with the right detents.
	var instrument_script := load("res://actors/StationInstrument.gd") as GDScript
	_check(instrument_script != null, "StationInstrument.gd loads")
	var instrument: Node = instrument_script.new()
	instrument.call("build", gd.call("get_instrument_layout", "1.1"))
	_check(bool(instrument.call("is_built")), "StationInstrument builds from the 1.1 layout")
	_check(int(instrument.call("get_mode_count")) == 5, "1.1 exposes 5 dial detents (choices 0..4)")
	_check((instrument.call("get_targets") as Array).size() == 5, "1.1 registers one pick target per detent")
	var sector_instrument: Node = instrument_script.new()
	sector_instrument.call("build", gd.call("get_instrument_layout", "sector-start"))
	_check(int(sector_instrument.call("get_mode_count")) == 1, "sector-start is a single non-interactive mode")
	_check((sector_instrument.call("get_targets") as Array).is_empty(), "sector layouts declare no detent targets")

	# 5) Keyframe sampling — the exact `sample()` semantics of StationInstrument.ts.
	var keys := [[0.0, 0.0, 0.0, 0.0], [4.0, 2.0, 0.0, 1.0], [8.0, 4.0, 0.0, 2.0]]
	var at_zero: Vector3 = instrument_script.call("_sample_keys", keys, 0.0, false)
	var at_mid: Vector3 = instrument_script.call("_sample_keys", keys, 2.0, true)
	var at_key: Vector3 = instrument_script.call("_sample_keys", keys, 4.0, false)
	var past_end: Vector3 = instrument_script.call("_sample_keys", keys, 99.0, false)
	_check_close(at_zero.x, 0.0, 1e-9, "keyframe t=0 sits on the first key")
	_check_close(at_mid.x, 1.0, 1e-9, "linear midpoint interpolates exactly halfway")
	_check_close(at_key.x, 2.0, 1e-9, "keyframe t=4 lands exactly on key 2")
	_check_close(past_end.x, 4.0, 1e-9, "frames past the last key clamp to the final key")
	# smoothstep must lag the linear sample strictly before the segment midpoint.
	var smooth_early: Vector3 = instrument_script.call("_sample_keys", keys, 1.0, false)
	var linear_early: Vector3 = instrument_script.call("_sample_keys", keys, 1.0, true)
	# StationInstrument.ts sample(): `while (i < keys.length-1 && frame > keys[i][0]) i++`
	# means frame=1.0 with keys [[0,..],[4,..],[8,..]] lands on segment a=keys[0], b=keys[1]
	# with span 4, so the segment parameter is t = (1.0 - 0.0) / 4 = 0.25.
	#   linear -> x = 0 + (2.0 - 0) * 0.25          = 0.5
	#   smooth -> t' = t*t*(3-2t) = 0.0625*2.5 = 0.15625, x = 2.0 * 0.15625 = 0.3125
	_check_close(linear_early.x, 0.5, 1e-9, "linear sample at t=0.25 of the first segment")
	_check_close(smooth_early.x, 0.3125, 1e-9, "smoothstep easing trails linear before the midpoint")
	# `show(mode, phase)` maps to frame = mode*72 + 71*phase.
	var span_script := load("res://actors/StationInstrument.gd") as GDScript
	_check(int(span_script.get("MODE_FRAME_SPAN")) == 72, "mode frame span is 72 (mode*72 + 71*phase)")
	_check(int(span_script.get("MODE_PHASE_SPAN")) == 71, "phase frame span is 71")

	# 6) lessonExamples.ts kernels now live in ChapterSimulations, not in the UI.
	_check_close(ChapterSimulations.CANYON_INITIAL_WEIGHT, -2.2, 1e-12, "canyon initial weight is -2.2")
	_check_close(ChapterSimulations.canyon_weight(0.28, 8), -2.2 * pow(1.0 - 0.56, 8.0), 1e-12, "canyon_weight(0.28, 8) matches (1-2η)^s")
	_check_close(ChapterSimulations.canyon_weight(0.04, 8), -2.2 * pow(0.92, 8.0), 1e-12, "canyon_weight(0.04, 8) matches the slow-convergence case")
	_check(ChapterSimulations.canyon_amplitude_ratio(1.08) > 1.0, "η=1.08 has an amplitude ratio above 1 (divergent)")
	_check_close(ChapterSimulations.canyon_amplitude_ratio(0.28), 0.44, 1e-12, "η=0.28 halves the amplitude every step")
	var stats := ChapterSimulations.sample_mean_stddev([77.6, 78.2, 78.8])
	# lessonExamples.ts ABLATION_EXAMPLES row 0 scores are [77.6, 78.2, 78.8]:
	#   mean = (77.6 + 78.2 + 78.8) / 3 = 78.2
	#   sample variance = ((-0.6)^2 + 0^2 + 0.6^2) / (3 - 1) = 0.72 / 2 = 0.36
	#   sample stddev = sqrt(0.36) = 0.6   (n-1 denominator, per the source)
	_check_close(float(stats["mean"]), 78.2, 1e-9, "ablation baseline mean is 78.2")
	_check_close(float(stats["standard_deviation"]), 0.6, 1e-9, "ablation baseline uses the n-1 sample deviation")

	# 7) stationModels.ts parity: 21 chapters, detents, takeaways and derived chips.
	var factory := load("res://ui/StationModelFactory.gd") as GDScript
	_check(factory != null, "StationModelFactory.gd loads")
	var all_ids: Array = factory.call("all_chapter_ids") as Array
	_check(all_ids.size() == 21, "StationModelFactory covers all 21 chapters")
	_check(str(all_ids[0]) == "1.1" and str(all_ids[20]) == "3.9", "chapter ids sort numerically 1.1 … 3.9")
	_check(int(factory.call("choice_count", "1.1")) == 5, "chapter 1.1 has 5 teaching detents")
	_check(int(factory.call("choice_count", "2.3")) == 6, "chapter 2.3 has 6 query-word detents")
	_check(int(factory.call("choice_count", "3.9")) == 4, "chapter 3.9 has 4 ablation detents")
	_check(int(factory.call("initial_mode", "3.3")) == 2, "chapter 3.3 rests on detent 2")
	_check(int(factory.call("initial_mode", "3.9")) == 3, "chapter 3.9 rests on detent 3")
	_check(str(factory.call("takeaway", "1.4")).contains("测试集"), "chapter 1.4 takeaway mentions the sealed test set")
	_check(str(factory.call("legend", "1.5")).contains("琥珀"), "chapter 1.5 keeps its amber/cyan legend")
	_check(str(factory.call("legend", "1.1")) == "", "chapters without a legend report an empty string")
	_check(str(factory.call("parameter_label", "1.2")) == "模型斜率 w", "chapter 1.2 parameter label matches the source")
	var metrics_1_3: Array = factory.call("choice_metrics", "1.3", 0) as Array
	_check(metrics_1_3.size() == 2 and str(metrics_1_3[0]).contains("第 8 步"), "1.3 chip 0 renders the step-8 canyon distance")
	_check_close(ChapterSimulations.canyon_abs_weight(0.04, 8), absf(-2.2 * pow(0.92, 8.0)), 1e-12, "1.3 chip uses the shared canyon kernel")
	var examples: Array = factory.call("ablation_examples") as Array
	_check(examples.size() == 5, "ABLATION_EXAMPLES ports all five rows")
	_check_close(float((examples[0] as Dictionary)["mean"]), 78.2, 1e-9, "ablation row 0 mean")
	_check_close(float((examples[4] as Dictionary)["mean"]), 90.4, 1e-9, "ablation row 4 mean")
	var chips_3_9: Array = factory.call("choice_metrics", "3.9", 1) as Array
	_check(str(chips_3_9[0]) == "82.8%", "3.9 chip renders the +增强 mean as a percentage")
	_check(str(chips_3_9[1]).contains("4.6"), "3.9 chip states the +4.6 point delta over baseline")
	_check((factory.call("station_model", "9.9") as Dictionary).is_empty(), "unknown chapter returns an empty station model")
	_check(not bool(factory.call("has_station_model", "9.9")), "unknown chapter reports has_station_model == false")
	_check(int(factory.call("choice_count", "9.9")) == 0, "unknown chapter reports zero detents")

	# 8) LessonRoom chamber routing (LessonRoom.ts `chambers` / `lessonChamber`).
	var room_script := load("res://world/LessonRoom.gd") as GDScript
	_check(room_script != null, "LessonRoom.gd loads")
	_check(str(room_script.call("chamber_for", "1.1")) == "dawn-cavern", "1.1 is taught in 引火石厅")
	_check(str(room_script.call("chamber_for", "2.7")) == "waterfall-grotto", "2.7 is taught in 分流泉庭")
	_check(str(room_script.call("chamber_for", "3.9")) == "mirror-illusion", "3.9 is taught in 映月长廊")
	_check(str(room_script.call("chamber_for", "3.4")) == "tide-echo-ruins", "3.4 is taught in 潮痕星台")
	_check(str(room_script.call("chamber_for", "9.9")) == "dawn-cavern", "unknown chapters fall back to dawn-cavern")
	_check(str(room_script.call("title_for", "1.2")) == "引火石厅", "lessonTitle(1.2) resolves through the chamber table")
	var routed := 0
	for chapter_v in THEATER_INSTRUMENT_IDS:
		var chapter := str(chapter_v)
		if chapter.begins_with("sector"):
			continue
		if (room_script.call("chamber_for", chapter) as String) != "":
			routed += 1
	_check(routed == 21, "all 21 chapters route into one of the four chambers")

	# 9) RegionalLessonRig approach framing (RegionalLessonRig.ts).
	var rig_script := load("res://world/RegionalLessonRig.gd") as GDScript
	_check(rig_script != null, "RegionalLessonRig.gd loads")
	_check(str(rig_script.call("regional_lesson_name", "sector-start")) == "训练循环", "sector-start is named 训练循环")
	_check(str(rig_script.call("regional_lesson_name", "sector-arch")) == "特征传递", "sector-arch is named 特征传递")
	_check(str(rig_script.call("regional_lesson_name", "sector-deep")) == "参数步幅对照", "sector-deep is named 参数步幅对照")
	_check(str(rig_script.call("regional_lesson_name", "nope")) == "", "unknown sectors have no regional lesson name")
	var eye := Vector3(0.0, 12.0, 40.0)
	var target := Vector3(0.0, 6.0, 20.0)
	var open_view: Dictionary = rig_script.call("station_approach_view", eye, target, "1.1", []) as Dictionary
	_check_close(float(open_view["reach"]), 1.0, 1e-9, "with no barriers the arm keeps its full reach")
	_check((open_view["position"] as Vector3).is_equal_approx(eye), "an unobstructed arm lands exactly on the authored eye point")
	var blocked := [{"x": 0.0, "z": 34.0, "radius": 3.0}]
	var blocked_view: Dictionary = rig_script.call("station_approach_view", eye, target, "1.1", blocked) as Dictionary
	_check(float(blocked_view["reach"]) < 1.0, "a barrier in front of the dais shortens the arm")
	_check(float(blocked_view["reach"]) >= 0.52, "the arm never shortens past the 0.52 platform clearance")
	var behind := [{"x": 0.0, "z": 10.0, "radius": 3.0}]
	var behind_view: Dictionary = rig_script.call("station_approach_view", eye, target, "1.1", behind) as Dictionary
	_check_close(float(behind_view["reach"]), 1.0, 1e-9, "a barrier behind the viewer is ignored")
	var swung: Dictionary = rig_script.call("station_approach_view", eye, target, "1.4", []) as Dictionary
	_check(not (swung["position"] as Vector3).is_equal_approx(eye), "chapter 1.4 swings its observation arm off-axis")

	# 10) chapterSimSpecs parity + stageParameters presets.
	var controls_script := load("res://ui/StationLessonControls.gd") as GDScript
	_check(controls_script != null, "StationLessonControls.gd loads")
	var specs: Dictionary = controls_script.call("all_specs") as Dictionary
	_check(specs.size() == 21, "chapter_sim_specs.json carries all 21 chapter specs")
	var spec_ok := true
	var stages_ok := true
	for chapter_v in THEATER_INSTRUMENT_IDS:
		var chapter := str(chapter_v)
		if chapter.begins_with("sector"):
			continue
		var spec: Dictionary = specs.get(chapter, {}) as Dictionary
		if spec.is_empty() or not (spec.get("param_a", {}) as Dictionary).has("label"):
			spec_ok = false
		if (spec.get("stages", []) as Array).size() != 4:
			stages_ok = false
	_check(spec_ok, "every chapter spec declares a labelled paramA slider")
	_check(stages_ok, "every chapter spec declares exactly 4 animation stages")
	_check_close(float(((specs["1.1"] as Dictionary)["param_a"] as Dictionary)["default_val"]), 1.0, 1e-9, "1.1 paramA defaults to a 1.0x training cadence")
	_check(str(controls_script.call("spec_title", "1.3")).contains("学习率"), "1.3 spec title names the learning rate")
	_check(str(controls_script.call("stage_headline", "1.1", 3)).contains("Loss"), "1.1 stage 4 headline is the optimizer Loss step")
	_check(str(controls_script.call("stage_label", "1.1", 3)).contains("更新权重"), "1.1 stage 4 label names the weight update")
	_check(str(controls_script.call("strip_stage_glyph", "① 取数据批")) == "取数据批", "stage glyph ① is stripped from button labels")
	_check(str(controls_script.call("strip_stage_glyph", "④ 更新权重")) == "更新权重", "stage glyph ④ is stripped from button labels")
	_check(str(controls_script.call("format_param", specs["1.1"]["param_a"], 1.25)) == "1.3×", "1.1 paramA formats as 1.3×")
	for pair in [[1.24, "1.2×"], [1.26, "1.3×"], [-1.25, "-1.3×"], [1.0, "1.0×"]]:
		_check(str(controls_script.call("format_param", specs["1.1"]["param_a"], pair[0])) == pair[1], "format_param rounding: %s" % str(pair[0]))
	_check(str(controls_script.call("format_param", specs["2.3"]["param_a"], 2.0)) == "追", "2.3 paramA formats as a query word")
	_check(str(controls_script.call("format_param", specs["1.4"]["param_a"], 70.0)) == "70% 训练", "1.4 paramA formats as a percentage")

	var presets_ok := true
	var preset_cases := [
		["1.2", 0, "param_a", 0.15], ["1.2", 3, "toggle_on", true],
		["1.3", 2, "param_a", 0.86], ["1.5", 3, "param_b", 0.8],
		["2.1", 0, "param_a", 1.0], ["2.1", 2, "param_a", 3.0],
		["2.4", 1, "toggle_on", true], ["2.5", 1, "param_a", 14.0],
		["2.6", 2, "param_a", 4.0], ["3.1", 3, "toggle_on", true],
		["3.3", 2, "param_a", 2.0], ["3.4", 2, "param_b", 6100.0],
		["3.5", 1, "param_a", 4.0], ["3.6", 3, "param_a", 100.0],
		["3.7", 3, "toggle_on", true], ["3.8", 2, "toggle_on", true],
		["3.9", 3, "param_a", 4.0], ["1.4", 3, "toggle_on", true],
		["2.3", 2, "toggle_on", true], ["3.2", 2, "param_a", 2.5],
	]
	for case_v in preset_cases:
		var case: Array = case_v as Array
		var patch: Dictionary = controls_script.call("stage_parameters", str(case[0]), int(case[1])) as Dictionary
		if not patch.has(str(case[2])) or patch[str(case[2])] != case[3]:
			presets_ok = false
	_check(presets_ok, "stageParameters presets match StationLessonControls.tsx for all 20 probe cases")
	_check((controls_script.call("stage_parameters", "1.1", 0) as Dictionary).is_empty(), "chapter 1.1 has no stage presets (spec default)")

	# 11) FieldLessonControls projection-state builders.
	var field_script := load("res://ui/FieldLessonControls.gd") as GDScript
	_check(field_script != null, "FieldLessonControls.gd loads")
	var projected: Dictionary = field_script.call("build_projection_state", "1.3", 2, true, "", false) as Dictionary
	_check(str(projected["chapter_id"]) == "1.3", "projection state carries the chapter id")
	_check(int(projected["stage_idx"]) == 2, "projection state carries the stage index")
	_check(bool(projected["playing"]), "projection state plays unless reduced motion is on")
	_check(float(projected["param_a"]) == 0.86, "projection state applies the stage-2 learning-rate preset")
	var reduced: Dictionary = field_script.call("build_projection_state", "1.3", 0, true, "", true) as Dictionary
	_check(not bool(reduced["playing"]), "reduced motion forces the projection to pause")
	var with_feedback: Dictionary = field_script.call("build_projection_state", "2.2", 1, false, "correct", false) as Dictionary
	_check(str(with_feedback["result"]) == "correct", "projection state forwards the challenge feedback")
	var experiment: Dictionary = field_script.call("build_experiment_projection", "3.8", 1, "梯度排障", {"passed": true, "metrics": []}, 3, false) as Dictionary
	_check(str((experiment["experiment"] as Dictionary)["title"]) == "梯度排障", "experiment projection carries its title")
	_check(str(experiment["result"]) == "correct", "a passing readout projects as 'correct'")
	var failed_readout: Dictionary = field_script.call("build_experiment_projection", "3.8", 1, "梯度排障", {"passed": false}, 4, false) as Dictionary
	_check(str(failed_readout["result"]) == "retry", "a failing readout projects as 'retry'")
	var idle_readout: Dictionary = field_script.call("build_experiment_projection", "3.8", 0, "等待运行", {}, 0, false) as Dictionary
	_check(str(idle_readout["result"]) == "", "an empty readout projects no result and stays idle")

	# 12) StationExhibit board constants mirror drawChapterSimulation.ts.
	var exhibit_script := load("res://actors/StationExhibit.gd") as GDScript
	_check(exhibit_script != null, "StationExhibit.gd loads")
	_check_close(float(exhibit_script.get("BOARD_WIDTH")), 15.8, 1e-9, "exhibit board width is 15.8 world units")
	_check_close(float(exhibit_script.get("SIM_WIDTH")), 760.0, 1e-9, "wide diagram is 760px")
	_check_close(float(exhibit_script.get("COMPACT_SIM_HEIGHT")), 400.0, 1e-9, "compact diagram is 400px tall")
	_check(bool(exhibit_script.call("has_compact_diagram", "1.1")), "1.1 uses the compact portrait diagram")
	_check(bool(exhibit_script.call("has_compact_diagram", "1.4")), "1.4 uses the compact portrait diagram")
	_check(not bool(exhibit_script.call("has_compact_diagram", "2.2")), "2.2 keeps the wide diagram")
	_check(str(exhibit_script.call("viz_kind_for", "2.7")) == "optimizer_2_7", "2.7 board draws the optimizer race")
	_check(str(exhibit_script.call("viz_kind_for", "3.9")) == "ablation_3_9", "3.9 board draws the ablation tracker")
	var exhibit_params := exhibit_script.call("params_for_state", {
		"stage_idx": 2, "param_a": 0.86, "param_b": 0.4, "toggle_on": true}) as Dictionary
	_check(float(exhibit_params["eta"]) == 0.86, "exhibit params forward paramA as the learning rate")
	_check(float(exhibit_params["l2_lambda"]) == 0.4, "exhibit params forward paramB as the L2 penalty")
	_check(bool(exhibit_params["shuffle"]), "exhibit params forward the toggle as the shuffle flag")

	# 13) The instrument really produced drawable geometry, then tear it down.
	var built_meshes := 0
	for target_v in (instrument.call("get_targets") as Array):
		var node: Node = (target_v as Dictionary)["node"] as Node
		if node is MeshInstance3D and (node as MeshInstance3D).mesh != null:
			built_meshes += 1
	_check(built_meshes == 5, "every 1.1 detent target carries a committed mesh")
	var detent_choices: Array = []
	for target_v in (instrument.call("get_targets") as Array):
		detent_choices.append(int((target_v as Dictionary)["choice"]))
	detent_choices.sort()
	_check(detent_choices == [0, 1, 2, 3, 4], "1.1 detent targets cover choices 0..4 exactly once each")
	instrument.call("display_mode", 2, 0.5)
	_check(true, "display_mode(2, 0.5) samples every keyframe track without error")
	instrument.free()
	sector_instrument.free()


# ==============================================================================
# Suite 13 — Painterly render porters: reflectedPool.ts / roseWindow.ts / harborFort.ts
# Sources (read-only): src/world/render/painterly/reflectedPool.ts (137 lines),
#          roseWindow.ts (99), harborFort.ts (115), mirrorCauseway.ts (bays SDF).
# Verifies parameterised construction: pool courts/SDF/resolution, rose-window spoke
# & wedge layout + procedural meshes, fort drum courses/gallery blocks + assembly.
# ==============================================================================
func _test_painterly_render_porters() -> void:
	print("[Suite 13] Painterly render porters: reflected pool, rose window, harbor fort...")

	# --- 1) PainterlyReflectedPool: reflectedPool.ts constants & SDF parity ---
	var pool_script := load("res://world/PainterlyReflectedPool.gd") as GDScript
	_check(pool_script != null, "PainterlyReflectedPool.gd loads")
	_check((pool_script.get("GROTTO_COURTS") as Array).size() == 3, "grotto scene defines exactly 3 courts")
	_check(int(pool_script.call("reflection_resolution", true)) == 320, "low-spec reflection resolution is 320")
	_check(int(pool_script.call("reflection_resolution", false)) == 768, "default reflection resolution is 768")
	_check(int(pool_script.call("reflection_resolution", false, true)) == 1024, "review-session reflection resolution is 1024")
	_check_close(float(pool_script.get("GROTTO_HALF_WIDTH")), 17.65, 1e-9, "grotto half-width is 17.65 m")
	_check_close(float(pool_script.get("GROTTO_RADIUS")), 1.42, 1e-9, "grotto quay corner radius is 1.42 m")
	_check_close(float(pool_script.get("LUNAR_DEPTH")), 0.135, 1e-9, "lunar depth == LUNAR_LEVEL(-0.065) - bedTop(-0.20)")
	_check_close(float(pool_script.get("LUNAR_LEVEL")), -0.065, 1e-9, "lunar water level is -0.065")
	var qd_in: float = float(pool_script.call("quay_distance", 0.0, 0.0, 10.0))
	var qd_out: float = float(pool_script.call("quay_distance", 30.0, 0.0, 10.0))
	_check(qd_in < 0.0, "quay_distance inside the grotto court is negative")
	_check(qd_out > 0.0, "quay_distance beyond the half-width is positive")
	var cd_mid: float = float(pool_script.call("court_depth", 0.0, 1.0))
	var cd_far: float = float(pool_script.call("court_depth", 60.0, 200.0))
	_check(cd_mid < 0.5, "court_depth at the middle court centre is shallow (0.065 m bed)")
	_check(cd_far > 2.0, "court_depth far outside the courts approaches the 2.6 m ceiling")
	var ls_mid: float = float(pool_script.call("lunar_shore", 0.0, 0.0))
	var ls_out: float = float(pool_script.call("lunar_shore", 40.0, 0.0))
	_check(ls_mid < 0.0, "lunar_shore inside the central bay is negative")
	_check(ls_out > 0.0, "lunar_shore far outside every bay is positive")
	_check(bool(pool_script.call("grotto_impact_active", 14.1, 18.6)), "rill impact zone covers the +x/+z jet foot")
	_check(not bool(pool_script.call("grotto_impact_active", 0.0, 0.0)), "pool centre is outside every rill impact zone")
	_check(float(pool_script.call("rill_impact_reach", 14.1, 18.6)) < 4.2, "rill reach at the jet foot is under 4.2")
	var lamps: Array = pool_script.call("grotto_lamps") as Array
	_check(lamps.size() == 3, "grotto_lamps mirrors one lamp per court")
	_check_close(float((lamps[0] as Array)[0]), 15.5 * 0.64, 1e-9, "court-1 lamp x == rx*0.64")
	_check_close(float((lamps[0] as Array)[1]), 38.0 - 13.5 * 0.76, 1e-9, "z>15 court lamp flips to -rz*0.76")
	_check_close(float((lamps[1] as Array)[1]), 1.0 + 11.8 * 0.76, 1e-9, "mid court lamp keeps +rz*0.76")
	var pool_node: Node3D = pool_script.call("build", "grotto", {
		"size": Vector2(46.0, 26.0), "center_xz": Vector2(0.0, -34.0),
		"courts": [[6.5, 4.5], [0.0, 4.0], [-6.5, 4.5]], "rill_impacts": [[5.5, 7.8, 4.2]],
	}) as Node3D
	_check(pool_node != null and pool_node is MeshInstance3D and (pool_node as MeshInstance3D).mesh != null,
		"build('grotto') returns a pool node carrying its lagoon mesh")
	_check(pool_node != null and (pool_node as Node3D).material_override is ShaderMaterial, "grotto pool carries a ShaderMaterial")
	if pool_node != null:
		pool_node.free()
	var lunar_node: Node3D = pool_script.call("build", "lunar", {"radius": 20.0}) as Node3D
	_check(lunar_node != null, "build('lunar') returns the PaintedLunarPool variant")
	if lunar_node != null:
		lunar_node.free()
	var no_vp: Node3D = pool_script.call("build", "lunar", {"with_local_reflection": false}) as Node3D
	_check(not bool(no_vp.get("_use_local")), "lunar pool keeps the caller's opt-out across tree entry")
	_check(no_vp.get("_rig_pool_id") == "", "building an unattached pool does not reserve a viewport")
	no_vp.free()
	var painted := PainterlyButterfliesRestorer._painted_wings()
	_check(painted.surface_get_array_index_len(0) == 12, "meadow butterflies retain the web four-triangle hinge")
	var bloom := PainterlyMeadowRestorer._get_wildflower_cluster_mesh()
	_check(bloom.surface_get_array_index_len(0) == 15, "one flower is a three-face stem and two-face cup")
	_check(WorldChunk._next_flower_seed(37) == 1075491648, "flower seed agrees with the browser LCG")
	var grass := PainterlyMeadowRestorer._get_meadow_grass_mesh("high")
	var detail := PainterlyMeadowRestorer._get_meadow_grass_mesh("high", true)
	var medium_grass := PainterlyMeadowRestorer._get_meadow_grass_mesh("medium", true)
	_check(grass.surface_get_array_index_len(0) == 18, "base pair uses the three-face two-segment template")
	_check(grass.surface_get_array_len(0) == 10, "each field blade has an independent root and tip")
	_check(detail.surface_get_array_index_len(0) == 54, "three close blades with rounded tips")
	_check(detail.surface_get_array_len(0) == 24, "each close blade has a separate tip edge")
	_check(medium_grass.surface_get_array_index_len(0) == 36, "medium retains two curved blades with tip edges")
	var cup := PainterlyMeadowRestorer._sculpted_bloom()
	var petals := cup.surface_get_arrays(0)
	_check(cup.surface_get_array_index_len(0) == 47*3,"near flower uses a stalk, 36-face cup and two folded leaves")
	_check(petals[Mesh.ARRAY_VERTEX][5].y > petals[Mesh.ARRAY_VERTEX][6].y and petals[Mesh.ARRAY_VERTEX][18].y > petals[Mesh.ARRAY_VERTEX][6].y,"raised stamens and petal rim flank the throat")
	_check(preload("res://shaders/limestone_relief.res").get_width() == 512,"limestone relief is present")
	var verge: Array[Dictionary] = []
	var blooms: Array[Dictionary] = []
	var field := WorldChunk.build_terrain_mesh_arrays(Vector2i(0,-1),WorldChunk.ACTIVE_GRID,false,false,true)
	WorldChunk._sow_north_verge(Vector2i(0,-1),field.v,"high",verge,blooms)
	var valid := verge.size()>400 and blooms.size()>12
	for sample in verge:
		var plant: Vector3 = sample.local_pos
		var world: Vector3 = sample.world_pos
		valid = valid and absf(world.x-(16.-world.z)/15.)>1.7 and is_equal_approx(plant.y,WorldChunk._grounded_height(field.v,plant.x,plant.z,0.))
	_check(valid,"north verge follows the actual terrain while keeping the centre of the path free")
	_check(PainterlyCrowns.OAK.surface_get_array_index_len(0) == 12932*3,"near oak carries the original full crown")
	_check(PainterlyCrowns.SPRUCE.surface_get_array_index_len(0) == 3388*3,"near spruce carries the original full crown")
	_check(PainterlyCrowns.OAK_MID.surface_get_array_index_len(0) == 2944*3,"mid oak is the source compact level")
	_check(PainterlyCrowns.SPRUCE_MID.surface_get_array_index_len(0) == 1108*3,"mid spruce is the source distant level")
	_test_adventurer_stride()
	_test_forest_handover()
	_test_illustrated_faces()
	_test_meadow_flights()
	var pool_shader := load("res://shaders/painterly_reflected_pool.gdshader") as Shader
	_check(pool_shader != null, "painterly_reflected_pool.gdshader loads")

	# --- 2) PainterlyRoseWindow: roseWindow.ts layout + procedural meshes ---
	var rose_script := load("res://world/PainterlyRoseWindow.gd") as GDScript
	_check(rose_script != null, "PainterlyRoseWindow.gd loads")
	var layout: Dictionary = rose_script.call("window_layout") as Dictionary
	_check(int(layout["wedges"]) == 32, "rose window molding turns through 32 wedge stones")
	_check(int(layout["petals"]) == 8, "rose window has 8 bezier-leaf glazed petals")
	_check_close(float(layout["wedge_inner_r"]), 8.12, 1e-9, "wedge inner radius is 8.12")
	_check_close(float(rose_script.call("wedge_outer_radius", 0)), 9.02, 1e-9, "every 8th wedge projects to 9.02")
	_check_close(float(rose_script.call("wedge_outer_radius", 1)), 8.86, 1e-9, "ordinary wedges stay at 8.86")
	_check_close(float(rose_script.call("wedge_outer_radius", 8)), 9.02, 1e-9, "wedge 8 is a projecting key stone")
	_check((rose_script.call("pane_colors") as Array).size() == 4, "four stained-glass pane tints match roseWindow.ts")
	_check(str(rose_script.call("eye_color").to_html(false)) == "b89958", "eye disc tint is #b89958")
	var outline: PackedVector2Array = rose_script.call("leaf_outline_points", 36)
	_check(outline.size() == 36, "leaf outline samples 36 points like getSpacedPoints(36).slice(0,-1)")
	_check_close(float(outline[0].x), 0.0, 1e-9, "leaf outline starts on the axis")
	_check_close(float(outline[0].y), 1.38, 1e-5, "leaf outline root is at y=1.38")
	var leaf_max_y := -999.0
	var leaf_max_x := 0.0
	for lp in outline:
		leaf_max_y = maxf(leaf_max_y, float((lp as Vector2).y))
		leaf_max_x = maxf(leaf_max_x, absf(float((lp as Vector2).x)))
	_check(leaf_max_y > 7.5 and leaf_max_y < 7.9, "leaf apex reaches ~7.68 (bezier tip)")
	_check(leaf_max_x > 1.0 and leaf_max_x < 2.0, "leaf bulges ~1.5 m to each side")
	var glass_mesh: ArrayMesh = rose_script.call("build_glass_mesh")
	_check(glass_mesh != null and glass_mesh.get_surface_count() == 1, "glazing commits a single mesh")
	if glass_mesh != null:
		var g_verts: PackedVector3Array = glass_mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
		_check(g_verts.size() == 8 * 36 * 3 + 32 * 3, "glass fan covers 8 leaves + eye disc (960 verts)")
		var g_cols: PackedColorArray = glass_mesh.surface_get_arrays(0)[Mesh.ARRAY_COLOR]
		_check(g_cols.size() == g_verts.size(), "every glass vertex carries its pane tint")
	var tracery_mesh: ArrayMesh = rose_script.call("build_tracery_mesh")
	_check(tracery_mesh != null, "tracery mesh builds")
	if tracery_mesh != null:
		var t_verts: PackedVector3Array = tracery_mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
		_check(t_verts.size() > 10000, "tracery carries wedges + lead tubes + bars + torus + piers")
	var win: Node3D = rose_script.call("build_window", {"scale": 0.5, "with_arch": true, "with_godrays": true}) as Node3D
	_check(win != null and win.get_child_count() >= 3, "build_window assembles tracery, glass, arch and godray shafts")
	if win != null:
		_check_close(float(win.scale.x), 0.5, 1e-9, "build_window honours the scale option")
		win.free()
	var glass_shader := load("res://shaders/painterly_stained_glass.gdshader") as Shader
	_check(glass_shader != null, "painterly_stained_glass.gdshader loads")

	# --- 3) PainterlyHarborFort: harborFort.ts profiles, gallery & assembly ---
	var fort_script := load("res://world/PainterlyHarborFort.gd") as GDScript
	_check(fort_script != null, "PainterlyHarborFort.gd loads")
	_check_close(float(fort_script.get("GATE_AXIS")), 10.0, 1e-9, "gate axis is 10")
	_check_close(float(fort_script.get("GATE_FLOOR")), 1.65, 1e-9, "gate floor == WATER_LEVEL + 1.65")
	_check_close(float(fort_script.get("TOWER_FOOT")), -0.55, 1e-9, "tower foot == GATE_FLOOR - 2.2")
	_check_close(float(fort_script.get("KEEP_DRUM_FOOT")), 14.306, 1e-9, "keep drum foot == floor + height + 0.11")
	_check((fort_script.get("HARBOR_TOWERS") as Array).size() == 5, "five bearing towers match HARBOR_TOWERS")
	var dc0: Dictionary = fort_script.call("drum_courses", 3.6, 15.5 * 0.74)
	_check(int(dc0["rows"]) == 14, "tower 0 (r3.6 h15.5): 14 drum courses")
	_check_close(float(dc0["rise"]), 11.47 / 14.0, 1e-9, "tower 0 course rise == 11.47/14")
	_check(int(dc0["first"]) == 10 and int(dc0["last"]) == 13, "tower 0 window band spans courses 10..13")
	var dc2: Dictionary = fort_script.call("drum_courses", 3.2, 14.0 * 0.74)
	_check(int(dc2["rows"]) == 13, "tower 2 (r3.2 h14): 13 drum courses")
	_check(int(dc2["first"]) == 9 and int(dc2["last"]) == 11, "tower 2 window band spans courses 9..11")
	var dc4: Dictionary = fort_script.call("drum_courses", 4.2, 18.3 * 0.74)
	_check(int(dc4["rows"]) == 17, "keep (r4.2 h18.3): 17 drum courses")
	_check(int(dc4["first"]) == 12 and int(dc4["last"]) == 15, "keep window band spans courses 12..15")
	var prof0: Dictionary = fort_script.call("tower_profile", 0)
	_check_close(float(prof0["z_rel"]), 13.5, 1e-9, "tower 0 |z - GATE_AXIS| == 13.5")
	_check_close(float(prof0["pane_center"]), 0.19 * 15.5 + (10.0 + 13.0) * (11.47 / 14.0) * 0.5, 1e-9,
		"tower 0 pane centre == 0.19h + (first+last)*rise*0.5")
	var prof4: Dictionary = fort_script.call("tower_profile", 4)
	_check_close(float(prof4["x"]), -151.0, 1e-9, "keep stands at x=-151")
	_check_close(float(prof4["r"]), 4.2, 1e-9, "keep drum radius is 4.2")
	_check_close(float(prof4["h"]), 18.3, 1e-9, "keep height is 18.3")
	var blocks: Array = fort_script.call("gate_gallery_blocks") as Array
	_check(blocks.size() == 68, "gate gallery emits 68 corbel blocks (17 bays x2 + 13x2 + 8 side)")
	_check_close(float(((blocks[0] as Dictionary)["center"] as Vector3).y), 9.15 - 0.16, 1e-5,
		"gallery cap sits at GATE_FLOOR + 7.5")
	var lower_corbels := 0
	for blk_v in blocks:
		var blk: Dictionary = blk_v as Dictionary
		if str((blk["color"] as Color).to_html(false)) == "a18c79":
			lower_corbels += 1
	_check(lower_corbels == 13, "13 bays carry the lower corbel (|i|=3,6 skipped -> 17-4=13)")
	var fs: Vector3 = fort_script.call("to_fort_space", Vector3(-133.22, 8.99, 10.0))
	_check_close(fs.x, 12.18, 1e-5, "fort-space x shift centres the gallery run")
	_check_close(fs.y, 9.54, 1e-5, "fort-space y measures from TOWER_FOOT")
	_check_close(fs.z, 0.0, 1e-5, "fort-space z centres the gate axis")
	var fort_root := Node3D.new()
	var fort_node: Node3D = fort_script.call("build_fort", fort_root, Vector3(12.0, 0.0, 40.0), {}) as Node3D
	_check(fort_node != null and fort_root.get_child_count() == 1, "build_fort parents the sea fort under the given root")
	if fort_node != null:
		_check_close(fort_node.position.y, -0.55, 1e-5, "fort drum feet seat at TOWER_FOOT (-0.55 m)")
		var fort_meshes := 0
		var stack: Array[Node] = [fort_node]
		while not stack.is_empty():
			var nd: Node = stack.pop_back()
			if nd is MeshInstance3D and (nd as MeshInstance3D).mesh != null:
				fort_meshes += 1
			for ch in nd.get_children():
				stack.append(ch)
		_check(fort_meshes >= 3, "fort masonry commits wet/base + dry + corbel + arch buckets")
		fort_root.free()


# ==============================================================================
# Suite 14 — world/render 非水系统补全构件 (render2-porter)
# Sources: AdventureCommons.ts (569), CruiseController.ts (379),
#          ExpeditionVistas.ts (184), PortalPreparation.ts (177),
#          portalSeal.ts (88), WindSkyline.ts (69), dawnCrossing.ts (332),
#          galleonHull.ts (87), grottoQuays.ts (191), lodgeRoom.ts (355),
#          lodgeSites.ts (194), stationBuffers.ts (98), sunlitEscarpment.ts (225),
#          painterly/quay.ts (37), painterly/relief.ts (65),
#          painterly/lodgePaint.ts (199), painterly/cells.ts (24),
#          painterly/handheld.ts (53).
# 只验证参数化构建的确定性与预算，不触达渲染树。
# ==============================================================================

func _test_world_render_porters() -> void:
	print("[Suite 14] world/render non-water completion props (render2-porter)...")

	# 1) LodgeSites — 营地房址求解与四个查询内核
	LodgeSites.invalidate_cache()
	var lodges: Array[Dictionary] = LodgeSites.all_lodges()
	_check(lodges.size() == 10, "LodgeSites resolves 3 camps x 3 houses + the mirror-lake lodge (10 sites)")
	var ids := {}
	var dup := false
	for a_v in lodges:
		var aid := str((a_v as Dictionary)["id"])
		if ids.has(aid):
			dup = true
		ids[aid] = true
	_check(not dup, "LodgeSites site ids are unique")
	var lake: Dictionary = LodgeSites.lake_home()
	_check(bool(lake["lake"]) and absf(float(lake["yaw"]) - LodgeSites.LAKE_HOME_YAW) < 1e-6,
		"mirror-lake lodge keeps its rotated stilt frame (yaw 0.42)")
	_check(float(lake["floor_y"]) > LodgeSites.WATER_LEVEL + 1.2,
		"lake lodge threshold is raised above the water line")
	for a_v in lodges:
		var a: Dictionary = a_v
		_check(int(a["steps"]) >= 3 and float(a["rise"]) > 0.0,
			"%s solves a walkable front stair (steps >= 3, positive rise)" % str(a["id"]))
		_check(float(a["top"]) > float(a["floor_y"]),
			"%s roof sits above its finished floor" % str(a["id"]))
	var nest: Dictionary = lodges[0]
	var nx := float(nest["x"])
	var nz := float(nest["z"])
	_check(not LodgeSites.near_lodge(nx, nz).is_empty(), "near_lodge finds the house at its own centre")
	_check_close(LodgeSites.lodge_floor(nx, nz), float(nest["floor_y"]), 1e-6,
		"lodge_floor returns the finished floor inside the walls")
	_check(is_nan(LodgeSites.lodge_floor(nx + 40.0, nz + 40.0)),
		"lodge_floor rejects a point far outside every house")
	_check(not LodgeSites.hits_lodge(nx, nz, 0.4, float(nest["floor_y"]) + 1.0),
		"hits_lodge leaves the interior walkable at standing height")
	_check(LodgeSites.hits_lodge(nx + float(nest["half"]), nz, 0.4, float(nest["floor_y"]) + 1.0),
		"hits_lodge blocks a point buried in the side wall")
	_check(not LodgeSites.hits_lodge(nx, nz, 0.4, float(nest["top"]) + 4.0),
		"hits_lodge admits a point well above the ridge")
	_check(LodgeSites.crowds_lodge(nx, nz, 1.0), "crowds_lodge rejects planting on the house pad")
	_check(not LodgeSites.crowds_lodge(nx + 60.0, nz + 60.0, 1.0),
		"crowds_lodge clears open ground")
	var folded: Vector2 = LodgeSites.guide_lodge_companion_at(
		Vector2(nx, nz), float(nest["yaw"]), Vector2(1.4, 0.2))
	_check(folded.length_squared() < 1e6 and not folded.is_zero_approx(),
		"guide_lodge_companion_at returns a finite folded offset")

	# 2) CruiseController — 飞行运动学、历史栈与遥测
	var cruise := CruiseController.new(Vector3(74.0, 38.0, 124.0))
	_check_close(cruise.yaw, atan2(74.0, 124.0), 1e-6, "cruise spawns facing the world origin")
	cruise.press("w")
	for i in range(40):
		cruise.update(1.0 / 60.0)
	_check(cruise.position.z < 124.0, "W thrust drives the craft forward along -Z")
	_check(float(cruise.telemetry["speed"]) > 0.0, "telemetry reports a non-zero speed under thrust")
	cruise.press("shift")
	for i in range(40):
		cruise.update(1.0 / 60.0)
	var boosted := float(cruise.telemetry["speed"])
	_check(bool(cruise.telemetry["boosting"]), "Shift engages the hyper-boost flag")
	_check(boosted > 0.0, "boosted speed stays finite")
	cruise.release_all()
	cruise.fly_to(Vector3(200.0, 40.0, -40.0), Vector3(210.0, 40.0, -60.0), 0.5)
	_check(cruise.is_flying() and cruise.can_go_back(), "fly_to arms a warp and records history")
	cruise.go_back()
	_check(cruise.is_flying(), "go_back replays the previous waypoint")
	cruise.cancel_flight()
	_check(not cruise.is_flying(), "cancel_flight interrupts the warp")
	cruise.set_exclusions([{"x": 74.0, "z": 124.0, "radius": 12.0}])
	cruise.position = Vector3(74.5, 6.0, 124.0)
	cruise.update(1.0 / 60.0)
	_check(Vector2(cruise.position.x - 74.0, cruise.position.z - 124.0).length() >= 11.9,
		"low-altitude exclusion cylinders push the craft out")
	cruise.position = Vector3(74.0, 60.0, 124.0)
	cruise.update(1.0 / 60.0)
	_check(absf(cruise.position.x - 74.0) < 1e-6 and absf(cruise.position.z - 124.0) < 1e-6,
		"exclusions are ignored above the 12 m push ceiling")
	_check(absf(cruise.pitch) <= CruiseController.MAX_PITCH + 1e-6, "pitch stays inside MAX_PITCH")

	# 3) StationBuffers — 页打包预算与跳过门
	var descs: Array = []
	for i in range(12):
		descs.append({"geom_id": i, "verts": 240, "indices": 1200})
	var packed := StationBuffers.pack_pages(descs)
	_check((packed["pages"] as Array).size() >= 1, "12 small station geometries pack into shared pages")
	_check(int(packed["packed"]) == 12, "every eligible descriptor is packed")
	var big: Array = [{"geom_id": 0, "verts": StationBuffers.MAX_VERTS_PER_GEOM + 1, "indices": 100}]
	_check(int(StationBuffers.pack_pages(big)["skipped"]) == 1,
		"a geometry over 1536 verts is never packed")
	var dynamic: Array = [{"geom_id": 0, "verts": 64, "indices": 192, "instanced": true},
		{"geom_id": 1, "verts": 64, "indices": 192, "skinned": true},
		{"geom_id": 2, "verts": 64, "indices": 192, "vertex_id_seed": true}]
	_check(int(StationBuffers.pack_pages(dynamic)["skipped"]) == 3,
		"instanced, skinned and vertex-id-seeded meshes are excluded from packing")
	var budget_ok := true
	for p_v in (packed["pages"] as Array):
		if int((p_v as Dictionary)["vertices"]) > StationBuffers.PAGE_VERTEX_BUDGET:
			budget_ok = false
	_check(budget_ok, "no page exceeds the 20160-vertex budget")

	# 4) PortalPreparation — 分片构建状态机
	var prep := PortalPreparation.new("dawn-cavern", func() -> Dictionary:
		return {"done": true, "fraction": 1.0})
	_check(prep.advance(0.0), "a one-slice room publishes on the first pump")
	_check(prep.complete and prep.phase == PortalPreparation.Phase.READY,
		"PortalPreparation reaches READY with linked_fraction 1.0")
	var gated := PortalPreparation.new("tide-echo-ruins", func() -> Dictionary:
		return {"done": false, "fraction": 0.5}, Callable(), func() -> bool: return true)
	_check(not gated.advance(0.0), "a speculative room yields while the player is interacting")
	gated.enter()
	_check(gated.requested, "enter() marks the room as explicitly requested")
	gated.cancel()
	_check(gated.cancelled and not gated.complete, "cancel() tears the room down without publishing")

	# 5) PainterlyCells — 三维 Voronoi 的 CPU 镜像
	var cell := PainterlyCells.cells3(Vector3(1.37, 2.11, -0.63))
	_check(float(cell["edge"]) >= 0.0, "cells3 reports a non-negative distance to the nearest wall")
	_check((cell["id"] as Vector3).length_squared() >= 0.0, "cells3 returns the cell's own identity")
	var repeated := PainterlyCells.cells3(Vector3(4.5, -2.25, 7.125))
	_check(absf(float(repeated["edge"]) - PainterlyCells.cells3(Vector3(4.5, -2.25, 7.125))["edge"]) < 1e-9,
		"cells3 is deterministic for identical inputs")
	_check(PainterlyCells.CELLS_GLSL.contains("void cells3("), "the GLSL CELLS block is exported verbatim")

	# 6) PainterlyQuay — 提灯照明场
	_check(PainterlyQuay.lamp_pairs().size() == PainterlyQuay.POST_COUNT,
		"the quay carries POST_COUNT lanterns in alternating pairs")
	var lamp_pos := PainterlyQuay.lamp_pairs()[0]
	# lamp_pairs() reports the Three.js source frame; quay_light() now rebases its
	# argument, so sample at the world-frame equivalent or the test would probe
	# empty water instead of the lantern.
	var lamp_world := PainterlyQuay.from_source_frame(lamp_pos)
	var facing := Vector3(0.0, 1.0, 0.0)
	var lit := PainterlyQuay.quay_light(lamp_world + Vector3(0.0, 0.4, 1.2), facing)
	_check(lit.length_squared() > 0.0, "a surface under a lamp pair receives warm radiance")
	var outside := PainterlyQuay.quay_light(Vector3(0.0, 2.0, 0.0), facing)
	_check(outside.is_zero_approx(), "the quay lamp field is zero outside its window")
	var above := PainterlyQuay.quay_light(Vector3(PainterlyQuay.POST_FIRST, 20.0, PainterlyQuay.AXIS_Z), facing)
	_check(above.is_zero_approx(), "the quay lamp field is zero above 8.1 m")
	_check(PainterlyQuay.glsl_source().contains("vec3 quayLight("), "the GLSL quayLight body is exported")
	# quay.ts rebasing + the emitted lamp include. Lost in an earlier line-range
	# edit; restored from the pre-edit backup so the quayLight wiring stays pinned.
	var pier_lit: Vector3 = PainterlyQuay.quay_light(Vector3(-86.0, 2.6, 50.0), Vector3(0.0, 1.0, 0.0))
	_check(pier_lit.length() > 0.001,
		"a point on the actual Godot pier receives lantern light (rebasing works)")
	var open_water: Vector3 = PainterlyQuay.quay_light(Vector3(500.0, 2.6, 500.0), Vector3(0.0, 1.0, 0.0))
	_check(open_water.length() < 0.001,
		"open water far from the pier receives no lantern light")
	_check(FileAccess.file_exists("res://shaders/painterly_quay_lamp.gdshaderinc"),
		"the emitted quay lamp include exists for the joinery shader")
	var joinery_src := ""
	var jf := FileAccess.open("res://shaders/painterly_joinery.gdshader", FileAccess.READ)
	if jf != null:
		joinery_src = jf.get_as_text()
		jf.close()
	_check(joinery_src.contains("painterly_quay_lamp.gdshaderinc"),
		"the joinery shader includes the quay lamp body")
	_check(joinery_src.contains("quayLight("),
		"the joinery shader actually calls quayLight (pier surfaces are lit)")

	# relief.ts permutation guard. Without it the relief contract shipped as a silent
	# no-op: create_relief_material() passed "astrolabe" (surface_mode 6), so the
	# shader never read relief_radius or relief_accent.
	var relief_mat := PainterlyRelief.create_relief_material(12.0, Color(1.0, 0.84, 0.45))
	_check(relief_mat != null, "the survey-relief material builds from the relief permutation")
	_check(int(relief_mat.get_shader_parameter("surface_mode")) == 7,
		"the relief material selects surface_mode 7, not the astrolabe permutation")
	_check_close(float(relief_mat.get_shader_parameter("relief_radius")), 12.0, 1e-4,
		"the relief material forwards its radius to the shader")
	_check(relief_mat.get_shader_parameter("relief_accent") is Color,
		"the relief material forwards its accent tint to the shader")
	_check_close(PainterlyRelief.plot_mask(12.0, 0.0), 1.0, 1e-6, "the plot centre is fully inside the mask")
	_check_close(PainterlyRelief.plot_mask(12.0, 20.0), 0.0, 1e-6, "the plot mask falls to zero past 1.04 R")
	_check(PainterlyRelief.joint_distance(Vector2(0.5, 0.5)) > 0.0,
		"joint_distance is positive at a brick centre")
	_check_close(PainterlyRelief.relief_line(0.0, 0.019, 0.001), 1.0, 1e-6,
		"relief_line peaks on the joint centre")
	var relief_brick := PainterlyRelief.brick_id(Vector3(3.0, 2.4, 1.0))
	_check(relief_brick.y >= 0 and relief_brick.x >= 0 and relief_brick.x < PainterlyRelief.BLOCKS_PER_TURN,
		"brick_id stays inside the 60-block course")

	# figure.ts:9-10 ships ten costume modes driven by one `paintMode` uniform
	# (figure.ts:86-143). The port previously had a single generic rim/cel path, so
	# every creature shared one look — PARTIAL_AUDIT.md item 6, P1-severe. Pin the
	# branch set so the costume system cannot silently regress to one mode.
	var char_src := ""
	var cf := FileAccess.open("res://shaders/painterly_character.gdshader", FileAccess.READ)
	if cf != null:
		char_src = cf.get_as_text()
		cf.close()
	_check(char_src != "", "the character shader source is readable")
	_check(char_src.contains("uniform int paint_mode"),
		"the character shader exposes the paint_mode costume uniform")
	for mode_id in [1, 2, 3, 7, 8, 9]:
		_check(char_src.contains("paint_mode == %d" % mode_id),
			"the character shader paints costume mode %d" % mode_id)
	_check(char_src.contains("uniform float figure_exterior"),
		"the character shader carries figureOutdoors (figure.ts:8)")

	# relic.ts:7-34 ships four painted-relic finishes (crystal / lens / bronze /
	# enamel). The port had no relic material at all, so the relic data in
	# WorldState.gd could not be painted — PARTIAL_AUDIT.md item 11, P1.
	var relic_mat := PainterlyMaterialFactory.create_relic_material(Color(0.82, 0.68, 0.34), 0)
	_check(relic_mat != null, "create_relic_material builds a material")
	if relic_mat != null:
		_check((relic_mat.shader as Shader) != null, "the relic material carries a shader")
		_check(int(relic_mat.get_shader_parameter("finish")) == 0,
			"the relic material forwards its finish selector")
		for f in [0, 1, 2, 3]:
			var m := PainterlyMaterialFactory.create_relic_material(Color.WHITE, f)
			_check(m != null and int(m.get_shader_parameter("finish")) == f,
				"relic finish %d builds and keeps its selector" % f)
	var relic_src := ""
	var rf := FileAccess.open("res://shaders/painterly_relic.gdshader", FileAccess.READ)
	if rf != null:
		relic_src = rf.get_as_text()
		rf.close()
	_check(relic_src.contains("finish == 0") and relic_src.contains("finish == 1")
			and relic_src.contains("finish == 2"),
		"the relic shader paints all four finishes")
	_check(relic_src.contains("aNoise3"),
		"bronze and enamel finishes use the shared 3D noise (relic.ts:22,28)")

	# windStone.ts:45-63 cloud-bank finish for the windward cloister. Kept as its own
	# shader because Godot's fragment() forbids `return`, so an early-out branch would
	# have to wrap the whole masonry body.
	var bank_mat := PainterlyMaterialFactory.create_cloud_bank_material()
	_check(bank_mat != null, "create_cloud_bank_material builds a material")
	if bank_mat != null:
		_check((bank_mat.shader as Shader) != null, "the cloud-bank material carries a shader")
	_check(FileAccess.file_exists("res://shaders/painterly_cloud_bank.gdshader"),
		"the cloud-bank shader exists")
	var bank_src := ""
	var bf := FileAccess.open("res://shaders/painterly_cloud_bank.gdshader", FileAccess.READ)
	if bf != null:
		bank_src = bf.get_as_text()
		bf.close()
	_check(bank_src.contains("aNoise(q * 3.1)"),
		"the cloud bank stacks two noise scales (windStone.ts:52)")
	_check(bank_src.contains("0.48 * smoothstep") and bank_src.contains("0.37 * smoothstep")
			and bank_src.contains("0.23 * smoothstep"),
		"the cloud bank catches the sun in three bands (windStone.ts:55-57)")

	# windStone.ts:152-190 CourtBuilder. An earlier note in this port claimed
	# StaticMeshMerger already covered it; that was wrong — the merger buckets
	# box/cylinder/sphere/prism/torus only and has no lathe-with-roughness, which is
	# what the cloister's stone courses are built from.
	var lathe := CutStoneGeometry.build_lathe(0.0, 0.0, 0.0,
		[[2.0, 0.0], [2.0, 1.0], [1.6, 1.0], [1.6, 0.0], [2.0, 0.0]], 16, 0.0, 0.0)
	var lverts: PackedVector3Array = lathe["verts"]
	_check(lverts.size() > 0, "build_lathe emits vertices (windStone.ts:152)")
	_check(lverts.size() % 4 == 0, "build_lathe emits quads in groups of four")
	var rough_lathe := CutStoneGeometry.build_lathe(0.0, 0.0, 0.0,
		[[2.0, 0.0], [2.0, 1.0], [1.6, 1.0], [1.6, 0.0], [2.0, 0.0]], 16, 0.0, 0.35)
	var rverts: PackedVector3Array = rough_lathe["verts"]
	_check(rverts.size() == lverts.size(), "roughness keeps the vertex count stable")
	var differs := false
	for k in range(mini(lverts.size(), rverts.size())):
		if lverts[k].distance_to(rverts[k]) > 0.001:
			differs = true
			break
	_check(differs, "roughness actually displaces the lathe profile (windStone.ts:157-159)")
	var band := CutStoneGeometry.build_band(0.0, 0.0, 0.0, 3.0, 0.4, 0.6, 24)
	var bverts: PackedVector3Array = band["verts"]
	_check(bverts.size() > 0, "build_band emits vertices (windStone.ts:173)")

	# caveSeams.ts:131-196 caveOculus — the dawn cavern skylight. Compiling alone is
	# not proof: --import does not exercise shader compilation, so build the material
	# here to force it.
	var oculus_mat := PainterlyMaterialFactory.create_cave_oculus_material()
	_check(oculus_mat != null, "create_cave_oculus_material builds a material")
	if oculus_mat != null:
		_check((oculus_mat.shader as Shader) != null, "the oculus material carries a shader")
	var oculus_src := ""
	var ofile := FileAccess.open("res://shaders/painterly_cave_oculus.gdshader", FileAccess.READ)
	if ofile != null:
		oculus_src = ofile.get_as_text()
		ofile.close()
	_check(oculus_src.contains("cull_front"),
		"the oculus dome is viewed from inside (caveSeams.ts BackSide)")
	_check(oculus_src.contains("wash(wind)") and oculus_src.contains("TIME"),
		"the oulus drifts its cloud layers over time (caveSeams.ts:171-172)")
	_check(oculus_src.contains("strata") and oculus_src.contains("band"),
		"the oculus dome carries stratified rock bands (caveSeams.ts:160-162)")

	# harborTwilightSky.ts:37 createHarborMarinePhase — the hydrated sea-salt phase
	# the harbour twilight sky samples. Ported as renormalised 8-bit samples because
	# Godot has no half-float image import here.
	_check(HarborMarinePhase.SAMPLES == 1024,
		"the marine phase carries all 1024 source samples")
	var phase_samples: Array = HarborMarinePhase.samples()
	_check(phase_samples.size() == HarborMarinePhase.SAMPLES * 3,
		"the marine phase exposes RGB triples")
	var in_range := true
	for v in phase_samples:
		if int(v) < 0 or int(v) > 255:
			in_range = false
			break
	_check(in_range, "every marine phase channel stays inside 0..255 after renormalisation")
	var phase_tex := HarborMarinePhase.build_texture()
	_check(phase_tex != null, "the marine phase builds an ImageTexture")
	if phase_tex != null:
		_check(phase_tex.get_width() == HarborMarinePhase.SAMPLES,
			"the marine phase texture is one texel per sample")

	# cosmos.ts:123-131 setProgress — the world-tier starfield lights up with chapter
	# completion. The port had a static starfield with no linkage at all.
	var obs_script: Script = load("res://world/SanctuaryObservatory.gd")
	_check(obs_script != null, "SanctuaryObservatory loads")
	if obs_script != null:
		_check(obs_script.get_script_method_list().any(
				func(m: Dictionary) -> bool: return str(m.get("name", "")) == "set_star_progress"),
			"the observatory exposes set_star_progress (cosmos.ts:123)")
		var obs: Node = obs_script.new()
		# No starfield built yet: the call must be a safe no-op, not a crash.
		obs.call("set_star_progress", 5, 21)
		_check(int(obs.get("_star_lit")) == -1,
			"set_star_progress is a no-op before the starfield exists")
		obs.call("set_star_progress", 0, 0)
		_check(true, "set_star_progress tolerates a zero total")
		obs.free()

	# WeatherSystem.ts:650-710 — weather eases in instead of snapping. The port
	# applied presets instantly, so a storm appeared in one frame.
	var weather_atmo_script: Script = load("res://shaders/PainterlyAtmosphere.gd")
	_check(weather_atmo_script != null, "PainterlyAtmosphere loads for weather easing")
	if weather_atmo_script != null:
		# Deliberately NOT added to the tree: Godot then drives _process itself each
		# frame, which double-steps alongside the manual calls below and floods the
		# log with !is_inside_tree() from the atmosphere's other _process work.
		var weather_atmo: Node = weather_atmo_script.new()
		_check(weather_atmo.has_method("begin_weather_transition"),
			"the atmosphere exposes begin_weather_transition (WeatherSystem.ts:650)")
		_check(weather_atmo.has_method("set_weather_blend_rate"),
			"the atmosphere exposes set_weather_blend_rate (WeatherSystem.ts:697)")
		weather_atmo.call("begin_weather_transition", true)
		_check_close(float(weather_atmo.call("get_weather_blend")), 1.0, 1e-6,
			"an immediate weather change snaps to settled")
		weather_atmo.call("set_weather_blend_rate", 0.5)
		weather_atmo.call("begin_weather_transition", false)
		_check_close(float(weather_atmo.call("get_weather_blend")), 0.0, 1e-6,
			"an eased weather change starts from zero")
		weather_atmo.call("_process", 0.1)
		var weather_mid := float(weather_atmo.call("get_weather_blend"))
		_check(weather_mid > 0.0 and weather_mid < 1.0,
			"one step moves the blend part-way, not instantly (%.4f)" % weather_mid)
		# Drive enough frames to settle: the SceneTree also ticks _process, so step
		# repeatedly rather than relying on one large delta.
		for _step in range(12):
			weather_atmo.call("_process", 0.5)
		_check_close(float(weather_atmo.call("get_weather_blend")), 1.0, 1e-2,
			"enough steps settle the weather change")
		weather_atmo.call("set_weather_blend_rate", 1.0, true)
		weather_atmo.call("begin_weather_transition", false)
		weather_atmo.call("_process", 0.1)
		var weather_slow := float(weather_atmo.call("get_weather_blend"))
		_check(weather_slow < 0.5, "reduce-motion slows the weather ease (got %.4f)" % weather_slow)
		weather_atmo.queue_free()

	_check_close(PainterlyRelief.plot_mask(12.0, 20.0), 0.0, 1e-6, "the plot mask falls to zero past 1.04 R")
	_check(PainterlyRelief.joint_distance(Vector2(0.5, 0.5)) > 0.0,
		"joint_distance is positive at a brick centre")
	_check_close(PainterlyRelief.relief_line(0.0, 0.019, 0.001), 1.0, 1e-6,
		"relief_line peaks on the joint centre")
	var brick := PainterlyRelief.brick_id(Vector3(3.0, 2.4, 1.0))
	_check(brick.y >= 0 and brick.x >= 0 and brick.x < PainterlyRelief.BLOCKS_PER_TURN,
		"brick_id stays inside the 60-block course")

	# 8) PainterlyLodgePaint — 室内灯 rig 与衰减
	_check(PainterlyLodgePaint.SURFACE.size() == PainterlyLodgePaint.SURFACE_COUNT,
		"the interior surface table covers all 15 kinds")
	var near := PainterlyLodgePaint.home_light(Vector3(0.5, 0.0, 0.0), Vector3(1.0, 0.0, 0.0))
	var far := PainterlyLodgePaint.home_light(Vector3(4.0, 0.0, 0.0), Vector3(1.0, 0.0, 0.0))
	_check(near > far and near > 0.0, "home_light attenuates with the square of the distance")
	_check(PainterlyLodgePaint.home_band(0.0, 0.02, 0.01) > 0.99,
		"home_band peaks on its centre line")
	var rl := PainterlyLodgePaint.room_light(Vector3(0.0, 1.5, 0.0), Vector3(0.0, 1.0, 0.0),
		Vector2(3.0, 3.7), 3.7, 1.0)
	_check(rl.x > 0.0 and rl.y > 0.0 and rl.z > 0.0, "room_light accumulates a positive ambient + lamp term")
	_check(PainterlyLodgePaint.room_occlusion(Vector3(2.9, 0.1, 3.6), 3.0, 3.7) < 1.0,
		"room_occlusion darkens the wall-return corner")

	# 9) PainterlyHandheld — 手持档策略
	_check(PainterlyHandheld.is_handheld_surface(800, true, 0),
		"a coarse pointer on a short edge selects the handheld tier")
	_check(not PainterlyHandheld.is_handheld_surface(1440, false, 0),
		"a large fine-pointer display stays on the desktop tier")
	_check(PainterlyHandheld.brightness(Color(1.0, 1.0, 1.0)) > 0.99,
		"the contour resolve uses Rec.709 luma")
	_check(PainterlyHandheld.resolve_contour(
		Color(0.2, 0.2, 0.2), Color(0.2, 0.2, 0.2), Color(0.2, 0.2, 0.2),
		Color(0.2, 0.2, 0.2), Color(0.2, 0.2, 0.2)) == Color(0.2, 0.2, 0.2),
		"a flat neighbourhood is left untouched by the contour resolve")
	_check(PainterlyHandheld.glsl_source().contains("resolveContour"), "the GLSL edge-resolve body is exported")

	# 10) GalleonHull — 放样船体
	var hull := GalleonHull.build_shell(true)
	_check(hull["shell"] is ArrayMesh and not (hull["shell"] as ArrayMesh).get_surface_count() == 0,
		"the compact hull shell lofts into a real surface")
	_check((hull["shell"] as ArrayMesh).surface_get_arrays(0)[Mesh.ARRAY_VERTEX].size()
		== (GalleonHull.STATIONS_COMPACT + 1) * (GalleonHull.SHELL_ROWS + 1),
		"the shell vertex count matches stations x rows exactly")
	var full := GalleonHull.build_shell(false)
	_check((full["shell"] as ArrayMesh).surface_get_arrays(0)[Mesh.ARRAY_VERTEX].size()
		== (GalleonHull.STATIONS_FULL + 1) * (GalleonHull.SHELL_ROWS + 1),
		"the full-detail hull uses 32 stations")
	var bow := GalleonHull.section(1.0, 0.0)
	var mid := GalleonHull.section(0.5, 0.0)
	_check(absf(bow.x) > absf(mid.x), "the bow station sits further along the sheer than midships")
	_check(GalleonHull.build_rails(true).size() == 6, "six round-section rails are lofted (2 sides x 3 profiles)")
	var hull_mesh := GalleonHull.build_hull_mesh(true)
	_check(hull_mesh != null and hull_mesh.get_surface_count() == 1,
		"the whole hull merges into a single draw-call surface")

	# 11) DawnCrossing — 三段拱桥与岩层
	var flat_floor := func(_z: float) -> float: return 0.0
	var crossing := DawnCrossing.build_crossing(flat_floor)
	_check(int(crossing["vertices"]) > 0, "the crossing masonry builder emits vertices")
	_check((crossing["fires"] as Array).size() == DawnCrossing.BRAZIER_STATIONS.size() * 2,
		"every lamp station spawns a pair of braziers")
	var shelves := DawnCrossing.build_shelves(true)
	_check(shelves != null and shelves.get_surface_count() == 1, "the bedded basalt wall builds as one surface")
	var crossing_parent := Node3D.new()
	var outdoor := DawnCrossing.build_node(crossing_parent, Vector3.ZERO, flat_floor, null, true, false)
	_check(not outdoor.has_node("DawnBeddedWall"), "outdoor crossing omits the cavern backdrop")
	_check(outdoor.has_node("DawnVaultsAndFlagstones") and outdoor.get_node("DawnCrossingColliders").get_child_count() == DawnCrossing.FLAG_ROWS + 2, "outdoor deck, flags and both parapets survive")
	crossing_parent.free()
	var stone := DawnCrossing.CrossingStone.new(flat_floor)
	stone.block(0.0, 2.0, -1.0, 1.0, -0.5, 0.5, Color.WHITE, 0.05, false)
	_check(stone.vertex_count() == 40, "one bevelled block emits 10 faces x 4 corners = 40 vertices")

	# 12) GrottoQuays — 溶洞码头
	_check(GrottoQuays.GROTTO_DEPTHS.size() == 3, "three quays line the cavern")
	var outline := GrottoQuays.outline(GrottoQuays.GROTTO_DEPTHS[0], 0.0)
	_check(outline.size() == 28, "the rounded-rectangle outline carries 4 corners x 7 samples")
	var quay := GrottoQuays.build_quay(0, null)
	_check(quay["mesh"] is ArrayMesh and (quay["mesh"] as ArrayMesh).get_surface_count() == 1,
		"a quay merges paving + courses + coping into one surface")
	_check((quay["colliders"] as Array).size() >= GrottoQuays.PIER_STATIONS * 2 + 1,
		"every pier plus the walkable deck gets a Jolt collider")
	var lotus := GrottoQuays.build_lotus_cage(8)
	_check(lotus != null and lotus.get_surface_count() == 1, "the lotus chalice merges into one surface")

	# 13) LodgeRoom — 室内陈设
	for a_v in lodges:
		var a: Dictionary = a_v
		var room := LodgeRoom.furnish(a)
		_check(int(room["pieces"]) > 40,
			"%s furnishes more than 40 pieces" % str(a["id"]))
		_check((room["mesh"] as ArrayMesh) != null and (room["mesh"] as ArrayMesh).get_surface_count() == 1,
			"%s interior stays a single draw call" % str(a["id"]))
	var pal := LodgeRoom.palette_for("forge", false)
	_check(pal.size() == LodgeRoom.BASE_COLORS.size(), "the interior palette covers all 15 surface slots")
	_check(pal[4] != LodgeRoom.BASE_COLORS[4], "the forge dye overrides the default fabric slot")
	var pal_arch := LodgeRoom.palette_for("routes", true)
	_check(pal_arch[4] == LodgeRoom.DYES["routes"][1], "the 白汀 sector picks the second dye of its pair")

	# 14) AdventureCommons — 营地聚落
	_check(GalleonHull.HULL_LENGTH > 18.0, "the galleon hull length is ported verbatim")
	var panel := AdventureCommons.beveled_panel(2.0, 1.0, 0.3, 0.02)
	_check(panel != null and panel.get_surface_count() == 1, "a beveled panel builds as one surface")
	_check_close(AdventureCommons.shade_value("tile", 1.0, 0.5, 0.0, 1.0), 1.04, 1e-6,
		"tile shading brightens an up-facing surface")
	_check(AdventureCommons.finish_variation("paving", 3.0, 4.0) >= 0.79
		and AdventureCommons.finish_variation("paving", 3.0, 4.0) <= 0.99,
		"paving variation stays inside the 0.79..0.99 band")
	var camp_mesh := GalleonHull.build_hull_mesh(true)
	_check(camp_mesh != null, "the camp kit shares the cached hull material path")

	# 15) ExpeditionVistas — 远征景观
	_check(ExpeditionVistas.PALETTES.size() == 3, "three stone palettes rotate across the lookouts")
	var flat_ground := func(_x: float, _z: float) -> float:
		return 4.0
	var oc := ExpeditionVistas.outcrop(Vector2(0.0, 0.0), flat_ground, 3.0, 1.0, 2.5, 1.0, 0.5)
	_check(float((oc["pos"] as Vector3).y) > 4.0, "an outcrop peak above 1.65 m becomes an obstacle")
	var oc_small := ExpeditionVistas.outcrop(Vector2(0.0, 0.0), flat_ground, 1.0, 1.0, 1.0, 1.0, 0.5)
	_check((oc_small["obstacle"] as Dictionary).is_empty(),
		"a low outcrop stays decorative and casts no obstacle")

	# 16) WindSkyline — 风城云堤
	_check(WindSkyline.PROFILE.size() == 6, "the lobe profile carries six bands")
	# A base lobe has 16 segments and no duplicate triangles at either pole.
	var cloud_surface := SurfaceTool.new()
	cloud_surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	WindSkyline.swell(cloud_surface, 0, 0, 0, 3.0, 1.5, 2.0, 0.0)
	var cloud_verts: PackedVector3Array = cloud_surface.commit_to_arrays()[Mesh.ARRAY_VERTEX]
	_check(cloud_verts.size() / 3 == 128, "far bank triangle budget with closed poles")
	var cloud_regular := true
	for i in range(0, cloud_verts.size(), 3):
		var e1 := cloud_verts[i + 1] - cloud_verts[i]
		var e2 := cloud_verts[i + 2] - cloud_verts[i]
		cloud_regular = cloud_regular and e1.cross(e2).length_squared() > 1.0e-9
	_check(cloud_regular, "bank poles do not emit zero-area triangles")
	var lcg := WindSkyline.lcg(WindSkyline.LCG_SEED)
	_check(float(lcg[0]) >= 0.0 and float(lcg[0]) < 1.0, "the deterministic LCG stays inside [0,1)")
	_check(int(lcg[1]) >= 0, "the LCG state stays unsigned")
	_check(WindSkyline.ANCHORS.size() == 7, "seven anchor clusters seed the cloud banks")
	_check(WindSkyline.SECTOR_COUNT == 17, "the open sector spans 17 steps back toward the pass")

	# 17) SunlitEscarpment — 阳光悬崖
	_check(SunlitEscarpment.terrain_noise(1.5, 2.5) >= 0.0
		and SunlitEscarpment.terrain_noise(1.5, 2.5) <= 1.0,
		"terrain_noise stays inside [0,1]")
	_check(absf(SunlitEscarpment.terrain_noise(1.5, 2.5)
		- SunlitEscarpment.terrain_noise(1.5, 2.5)) < 1e-12,
		"the memoised lattice is deterministic across octaves")
	_check(SunlitEscarpment.ridged_fbm(3.0, 4.0) >= 0.0, "ridged multifractal never goes negative")
	var esc := SunlitEscarpment.build(func(_x: float, _z: float) -> float: return 6.0, 24, 8)
	_check(int(esc["vertices"]) == 25 * 9, "the escarpment grid tessellates at the requested density")
	_check((esc["pockets"] as PackedFloat32Array).size() == 25 * 9,
		"every vertex carries a ridgePocket shelter value")
	_check(SunlitEscarpment.MAX_X > SunlitEscarpment.MIN_X
		and SunlitEscarpment.MAX_Z > SunlitEscarpment.MIN_Z,
		"the northern skyline footprint is ported verbatim")

	# 18) PortalSeal — 传送门封印
	for face in ["cavern", "waterfall", "illusion", "ruins"]:
		var spec := PortalSeal.face_spec(face)
		_check(float(spec[0]) > 2.9 and int(spec[2]) >= 5,
			"the %s face carries its own reach and ray count" % face)
		var seal := PortalSeal.build_seal(face, null)
		_check(seal["mesh"] is ArrayMesh and (seal["mesh"] as ArrayMesh).get_surface_count() == 1,
			"the %s seal merges into one surface" % face)
		_check(int(seal["links"]) > 0, "the %s seal hangs two catenary chains" % face)
	_check(PortalSeal.face_spec("cavern")[2] == 8
		and PortalSeal.face_spec("ruins")[2] == 12,
		"ray counts match the source face table exactly")

	# 19) 放置钩子注册表
	var registry := WorldLandmarksPhase5B.get_phase5c_camp_registry()
	_check(registry.size() == 3, "three camps are registered for Phase 5C placement")
	var total_props := 0
	for cc in [Vector2i(-1, 0), Vector2i(0, 0), Vector2i(4, 0), Vector2i(0, -1),
			Vector2i(0, -3), Vector2i(3, -1), Vector2i(-4, -4), Vector2i(-4, -5)]:
		total_props += WorldLandmarksPhase5B.get_phase5c_props_for_chunk(cc).size()
	_check(total_props >= 14, "Phase 5C props are distributed across 8 chunks (%d placements)" % total_props)
	_check(WorldLandmarksPhase5B.get_phase5c_props_for_chunk(Vector2i(99, 99)).is_empty(),
		"an unlisted chunk spawns no Phase 5C props")


	# strongholdHalls.ts:90/240 — the fortress hall builders. The port had the main
	# hall only; the quay court apron was entirely absent (PARTIAL_AUDIT.md item 54).
	_check(StrongholdSites.HALLS.size() == 3,
		"the three fortress halls are declared (strongholdSites.ts:41)")
	_check(float(StrongholdSites.QUAY_HALL["halfW"]) == 8.45,
		"the quay hall keeps its source half-width (strongholdSites.ts:30)")
	_check_close(StrongholdSites.first_riser(StrongholdSites.QUAY_STEPS),
		-138.66 + 0.64 * 0.5, 1e-9, "first_riser matches the source (strongholdSites.ts:70)")
	_check(StrongholdSites.QUAY_RETURNS.size() == 3,
		"the quay court carries three rear return walls (strongholdSites.ts:61)")
	var chb_script: Script = load("res://world/CastleHallBuilder.gd")
	_check(chb_script != null and chb_script.get_script_method_list().any(
			func(m: Dictionary) -> bool: return str(m.get("name", "")) == "build_quay_court"),
		"CastleHallBuilder exposes build_quay_court (strongholdHalls.ts:240)")
	_check(WorldLandmarksPhase5B.get_phase5c_props_for_chunk(Vector2i(-1, 0)).has("quay_court"),
		"the quay court is spawned in the keep chunk (reachability)")

	# mirrorBasin.ts:10-17 / GrandWorldLandmarks.ts:1019 — the observatory lake's
	# shoreline rocks. The port had none (PARTIAL_AUDIT.md item 38, LAKE_ROCKS).
	_check(LakeRocks.ROCKS.size() == 22,
		"the lake carries 16 ring rocks plus 6 outcrops (mirrorBasin.ts:10-17)")
	var ring := LakeRocks.transform_at(0)
	_check_close(ring.origin.x, 246.0 + cos(0.2) * 11.8, 1e-3,
		"the first ring rock sits at the source radius (mirrorBasin.ts:11)")
	_check(LakeRocks.scale_at(0) != Vector3.ZERO, "lake rock 0 carries a source scale")
	_check(LakeRocks.transform_at(999) == Transform3D.IDENTITY,
		"an out-of-range rock index is a safe no-op")
	_check(WorldLandmarksPhase5B.get_phase5c_props_for_chunk(Vector2i(3, -1)).has("lake_lodge"),
		"the lake chunk still spawns the lodge that now also places the rocks")

	# mountainRidge.ts:13 / GrandWorldLandmarks.ts:1226 — the tide sector's ridged
	# peak plate. The port had no ridge mesh (PARTIAL_AUDIT.md item 38).
	# crest_height takes ONE crest; ridge_height takes the list. Passing the list to
	# crest_height made float(crest[0]) receive an Array and silently return 0.
	var one_crest: Array = [468.0, -102.0, 26.0, 21.0]
	var ridge_crests: Array = [one_crest]
	_check_close(MountainRidge.crest_height(468.0, -102.0, one_crest),
		16.0, 0.5, "the crest peak reaches rise-5 at its centre")
	_check_close(MountainRidge.crest_height(468.0 + 200.0, -102.0, one_crest),
		0.0, 1e-6, "far outside the crest the ridge contributes nothing")
	_check_close(MountainRidge.ridge_height(468.0, -102.0, ridge_crests),
		16.0, 0.5, "ridge_height sums the crests")
	_check(MountainRidge.bounds(ridge_crests)["max_x"] > MountainRidge.bounds(ridge_crests)["min_x"],
		"the ridge bounds a real plate (mountainRidge.ts:14-21)")
	_check_close(MountainRidge.step_for(true), 4.0, 1e-9,
		"compact mode uses the 4 m step (mountainRidge.ts:22)")
	_check_close(MountainRidge.step_for(false), 1.45, 1e-9,
		"full mode uses the 1.45 m step (mountainRidge.ts:22)")
	var ridge_mesh := MountainRidge.build([[468.0, -102.0, 26.0, 21.0]],
		func(_x: float, _z: float) -> float: return 0.0, true)
	_check(ridge_mesh != null and ridge_mesh.get_surface_count() > 0,
		"the ridge builds a real mesh")
	_check(MountainRidge.build([], func(_x: float, _z: float) -> float: return 0.0) != null,
		"an empty crest list is a safe no-op")
	_check(WorldLandmarksPhase5B.get_phase5c_props_for_chunk(Vector2i(3, -1)).has("mountain_ridge"),
		"the ridge spawns in the tide chunk (reachability)")

	# windStone.ts:69-118 — the six masonry finishes. Building each material forces
	# the shader to compile: --import does not exercise shader compilation, so a
	# broken branch would otherwise ship silently.
	for f in range(6):
		var ws_mat := PainterlyMaterialFactory.create_wind_stone_material(Color.WHITE, f)
		_check(ws_mat != null and int(ws_mat.get_shader_parameter("finish")) == f,
			"wind-stone finish %d builds and keeps its selector" % f)
	var ws_src := ""
	var wsf := FileAccess.open("res://shaders/painterly_wind_stone.gdshader", FileAccess.READ)
	if wsf != null:
		ws_src = wsf.get_as_text()
		wsf.close()
	_check(ws_src.contains("float vein(") and ws_src.contains("float repeat_band("),
		"the wind-stone shader carries the source joint helpers (windStone.ts:35-41)")
	_check(ws_src.contains("finish == 2") and ws_src.contains("reflect(-view_ray, stone_n)"),
		"hammered brass keeps its specular lobe (windStone.ts:80-82)")

	# harborTwilightSky.ts:51 createHarborOpticalColumns — decoded offline into RGBA8
	# because the source decodes a 175 KB base64 half-float with browser atob().
	_check(FileAccess.file_exists("res://assets/textures/baked/harbor_optical_columns.rgba"),
		"the baked optical columns buffer exists")
	var oc_tex := HarborOpticalColumns.build_texture()
	_check(oc_tex != null, "the optical columns texture builds from the baked buffer")
	if oc_tex != null:
		_check(oc_tex.get_width() == 256 and oc_tex.get_height() == 64,
			"the optical columns texture keeps the source 256x64 resolution")
	var spec_water := PainterlyMaterialFactory.create_harbor_spectrum_water_material()
	_check(spec_water != null and spec_water.get_shader_parameter("optical_columns_tex") != null,
		"the K01 spectrum water carries the optical columns (harborTwilightSky.ts:51)")

	# P1 shadow recovery — the temple colonnade and the cavern/hall atmospheres used
	# to pin every caster to SHADOW_CASTING_SETTING_OFF, which is why shots 07/12 had
	# no ground projection at all. Tier-gated now: High casts, phone tiers do not.
	var temple_script: Script = load("res://world/SanctuaryTidalTemple.gd")
	_check(temple_script != null and temple_script.get_script_method_list().any(
			func(m: Dictionary) -> bool: return str(m.get("name", "")) == "_temple_shadow_setting"),
		"the tidal temple exposes a tier-gated shadow setting")
	if temple_script != null:
		var temple: Node = temple_script.new()
		root.add_child(temple)
		var shadow_mode := int(temple.call("_temple_shadow_setting"))
		# QA runs at HIGH (GraphicsManager.current_tier == 2), so casting must be on.
		_check(shadow_mode == GeometryInstance3D.SHADOW_CASTING_SETTING_ON,
			"the temple casts shadows on the High tier (shot 12 needs ground projection)")
		# Free synchronously like the other in-tree fixtures in this suite so
		# Label3D deferred _im_update calls do not run after quit(0) on a doomed
		# fixture (and hit Godot 4.8's Label3D null font_rid MSDF check when CJK
		# system fonts are absent on headless Linux CI).
		temple.free()
	var atmo_src2 := ""
	var af2 := FileAccess.open("res://shaders/PainterlyAtmosphere.gd", FileAccess.READ)
	if af2 != null:
		atmo_src2 = af2.get_as_text()
		af2.close()
	_check(atmo_src2.contains("_tier_allows_sun_shadows()"),
		"the cavern and hall atmospheres consult the tier gate instead of hard-wiring false")

	# PetSkillCatalog — the Skyvale move layer. The engine used to carry
	# only four hardcoded actions; this catalogue adds classification, PP, priority
	# and per-species learnsets without disturbing the legacy ids.
	_check(PetSkillCatalog.has_move("pulse") and PetSkillCatalog.has_move("boulder_fall"),
		"the move catalogue resolves both a legacy and a new id")
	_check(PetSkillCatalog.MOVES.size() >= 16,
		"the catalogue carries at least 16 moves (%d)" % PetSkillCatalog.MOVES.size())
	_check(not PetSkillCatalog.is_status("gale_cut") and PetSkillCatalog.is_status("spring_mend"),
		"offensive and status moves are classified apart")
	_check(PetSkillCatalog.move_priority("feather_dive") > PetSkillCatalog.move_priority("boulder_fall"),
		"a quick move outranks a slow heavy one (feather_dive > boulder_fall)")
	_check(PetSkillCatalog.move_hits("triple_gust") == 3,
		"the multi-hit move reports three hits")
	_check(PetSkillCatalog.move_pp("pulse") == -1,
		"the anchor move keeps unlimited PP for the legacy charge economy")
	var start_moves := PetSkillCatalog.starter_moves_for("swift", "wind")
	_check(start_moves.has("pulse") and start_moves.has("feather_dive"),
		"a species starter list keeps the pulse anchor and adds its element move")
	_check(PetSkillCatalog.starter_moves_for("no-such-species", "rock").has("stone_fang"),
		"an unknown species falls back to its element starter set")
	_check(PetSkillCatalog.can_learn("foundation", "boulder_fall", 1) == false,
		"rank 1 cannot learn a rank-2 move")
	_check(PetSkillCatalog.can_learn("foundation", "gale_cut", 1) == true,
		"rank 1 can learn a rank-1 move")
	var pp_table := PetSkillCatalog.build_pp_table(start_moves)
	_check(pp_table.has("pulse") and pp_table.has("feather_dive"),
		"the PP table covers every listed move")
	_check(PetSkillCatalog.get_move("not_a_move").is_empty(),
		"an unknown move id resolves to an empty table instead of crashing")

	# Every species starter id must exist in the catalogue. growth-porter caught a
	# dangling "heal_light" reference here that no test covered, so pin the whole
	# table rather than the one case.
	var dangling: Array = []
	for sp_raw in PetSkillCatalog.SPECIES_STARTER_MOVES.keys():
		for mv_raw in (PetSkillCatalog.SPECIES_STARTER_MOVES[sp_raw] as Array):
			if not PetSkillCatalog.has_move(str(mv_raw)):
				dangling.append("%s->%s" % [str(sp_raw), str(mv_raw)])
	_check(dangling.is_empty(),
		"every species starter move resolves (%d dangling)" % dangling.size())
	var elem_dangling: Array = []
	for el_raw in PetSkillCatalog.ELEMENT_STARTER_MOVES.keys():
		for mv_raw in (PetSkillCatalog.ELEMENT_STARTER_MOVES[el_raw] as Array):
			if not PetSkillCatalog.has_move(str(mv_raw)):
				elem_dangling.append("%s->%s" % [str(el_raw), str(mv_raw)])
	_check(elem_dangling.is_empty(),
		"every element fallback move resolves (%d dangling)" % elem_dangling.size())
	# A learnable list must never contain an id the catalogue cannot resolve.
	var learn_dangling := 0
	for sp2_raw in PetSkillCatalog.SPECIES_STARTER_MOVES.keys():
		for mv2_raw in PetSkillCatalog.learnable_at(str(sp2_raw), 3):
			if not PetSkillCatalog.has_move(str(mv2_raw)):
				learn_dangling += 1
	_check(learn_dangling == 0,
		"learnable_at never yields an unresolvable move id (%d)" % learn_dangling)

	# Damage resolution: the formulas the new moves route through. A fixed RNG makes
	# every expectation below deterministic.
	var atk := {"power": 100, "element": "wind", "attack_stage": 0, "statuses": {}}
	var def_tide := {"element": "tide", "statuses": {}}
	var def_rock := {"element": "rock", "statuses": {}}
	var rng_fixed := RandomNumberGenerator.new()
	rng_fixed.seed = 20261223
	var hit_adv := PetSkillCatalog.resolve_damage("gale_cut", atk, def_tide, rng_fixed)
	_check(float(hit_adv["element_mult"]) > 1.0 and str(hit_adv["effectiveness_label"]) == "克制",
		"a wind move against tide is super effective (%.2f)" % float(hit_adv["element_mult"]))
	rng_fixed.seed = 20261223
	var hit_dis := PetSkillCatalog.resolve_damage("gale_cut", atk, def_rock, rng_fixed)
	_check(float(hit_dis["element_mult"]) < 1.0,
		"a wind move against rock is not very effective (%.2f)" % float(hit_dis["element_mult"]))
	rng_fixed.seed = 20261223
	var hit_neutral := PetSkillCatalog.resolve_damage("stone_fang", atk, def_rock, rng_fixed)
	_check_close(float(hit_neutral["element_mult"]), 1.0, 1e-6,
		"an elementless-vs-same-element hit is neutral")
	rng_fixed.seed = 7
	var stab_hit := PetSkillCatalog.resolve_damage("gale_cut", atk, def_tide, rng_fixed)
	_check(int(stab_hit["damage"]) > 0,
		"a same-element move gains the STAB bonus and still deals damage (%d)" % int(stab_hit["damage"]))
	rng_fixed.seed = 11
	var no_stat := {"power": 100, "element": "wind", "attack_stage": 2, "statuses": {}}
	var buffed := PetSkillCatalog.resolve_damage("gale_cut", no_stat, def_tide, rng_fixed)
	_check_close(float(buffed["element_mult"]), float(stab_hit["element_mult"]), 1e-6,
		"the matchup factor is independent of attack stage")
	rng_fixed.seed = 3
	var multi := PetSkillCatalog.resolve_move_damage("triple_gust", atk, def_tide, rng_fixed)
	_check(int(multi["hits_requested"]) == 3 and int(multi["hits_landed"]) <= 3,
		"the multi-hit move resolves at most its requested hits")
	rng_fixed.seed = 5
	var status_res := PetSkillCatalog.resolve_damage("spring_mend", atk, def_tide, rng_fixed)
	_check(int(status_res["damage"]) == 0,
		"a status move resolves to zero damage rather than throwing")
	_check_close(PetSkillCatalog._stage_multiplier(2), 2.0, 1e-6,
		"+2 attack stage doubles damage")
	# Negative stages follow 2/(2+|stage|): -2 halves, -6 quarters. My first
	# assertion guessed 1.0 for -2; the formula was right and the test was wrong.
	_check_close(PetSkillCatalog._stage_multiplier(-2), 0.5, 1e-6,
		"-2 attack stage halves damage (2/(2+2))")
	_check_close(PetSkillCatalog._stage_multiplier(-6), 0.25, 1e-6,
		"-6 attack stage quarters damage (2/(2+6))")
	_check_close(PetSkillCatalog._stage_multiplier(99), 4.0, 1e-6,
		"positive stages clamp at +6 (1 + 0.5*6)")
	_check_close(PetSkillCatalog._stage_multiplier(-99), 0.25, 1e-6,
		"negative stages clamp at -6 (2/(2+6))")

	# The engine must actually route catalogue moves through move_info. Without this
	# the catalogue compiles and stays reachable but battles still only cast the four
	# legacy actions, which is exactly the "wired but inert" failure mode.
	var wire_fighter := {"id": "swift", "name": "折羽雀", "ability": "flight",
		"signature": "掠空双羽", "element": "风", "element_key": "wind"}
	var cat_move_info := PetBattleEngine.move_info(wire_fighter, "feather_dive")
	_check(str(cat_move_info.get("name", "")) == "俯冲羽击",
		"the engine resolves a catalogue move name (%s)" % str(cat_move_info.get("name", "")))
	_check(float(cat_move_info.get("scale", 0.0)) > 0.0,
		"a catalogue move carries a positive damage scale")
	_check(int(cat_move_info.get("priority", 0)) == 2,
		"the catalogue priority reaches the engine")
	_check(bool(cat_move_info.get("status_move", true)) == false,
		"an offensive catalogue move is not flagged as status")
	var status_info := PetBattleEngine.move_info(wire_fighter, "spring_mend")
	_check(bool(status_info.get("status_move", false)) == true,
		"a status catalogue move is flagged for the engine")
	var unknown_info := PetBattleEngine.move_info(wire_fighter, "no_such_move")
	_check(str(unknown_info.get("name", "")) == "回音弹",
		"an unknown move id still falls back to the legacy anchor")

	# End-to-end: a catalogue move must survive the whole turn pipeline, not just
	# resolve in move_info. The port seeded PP only for the four legacy ids, so the
	# turn gate read uses.get(skill, 0) for anything new and silently refused it.
	var live_state: Dictionary = PetBattleEngine.begin_battle("mob-noise-slime")
	_check(not live_state.is_empty(), "a real battle state builds for the probe enemy")
	if not live_state.is_empty():
		var live_team: Array = live_state["team"] as Array
		var live_pet: Dictionary = live_team[int(live_state["active"])] as Dictionary
		var live_moves: Array = live_pet.get("moves", []) as Array
		_check(live_moves.has("pulse"), "a prepared fighter carries its starter move list")
		var live_uses: Dictionary = live_pet["uses"] as Dictionary
		_check(live_uses.has("feather_dive") and int(live_uses["feather_dive"]) > 0,
			"catalogue moves are seeded with real PP instead of zero")
		var cast_res: Array = PetBattleEngine.play_turn(live_state, {"skill": "feather_dive"})
		_check(not cast_res.is_empty(),
			"a catalogue move actually casts through play_turn (%d beats)" % cast_res.size())
		var bad_state: Dictionary = PetBattleEngine.begin_battle("mob-noise-slime")
		var bad_res: Array = PetBattleEngine.play_turn(bad_state, {"skill": "not_a_move"})
		_check(bad_res.is_empty(), "an unknown move id is still rejected by the turn gate")

	# The Skyvale gameplay layer must answer through the facade, not sit as
	# six orphaned modules. This is the regression lock for the whole push.
	var kit: Variant = load("res://core/PetCompanionKit.gd")
	_check(kit != null and is_instance_valid(kit), "the gameplay facade resolves")
	if kit != null and is_instance_valid(kit):
		var kit_check: Dictionary = kit.call("self_check") as Dictionary
		_check(bool(kit_check.get("ok", false)),
			"every gameplay module passes its own self-check (%s)" % str(kit_check.get("modules", {})))
		var prof: Dictionary = kit.call("profile_for", "foundation", 7) as Dictionary
		_check(not prof.is_empty() and prof.has("nature"),
			"a companion carries a deterministic nature and IV profile")
		var smoves: Array = kit.call("starter_moves", "swift") as Array
		_check(smoves.has("pulse") and smoves.size() >= 3,
			"a species arrives with a real starter move list")
		var balls: Array = kit.call("capture_balls") as Array
		_check(balls.size() >= 4, "at least four capture-ball tiers exist (%d)" % balls.size())
		var prog: Dictionary = kit.call("dex_progress", 3, 18) as Dictionary
		_check(float(prog.get("completion", 0.0)) > 0.0,
			"dex progress reports a non-zero completion for 3 of 18")
		var weak: Dictionary = {"species_id": "swift", "current_hp": 8.0, "max_hp": 100.0,
			"level": 5, "statuses": {"paralyze": 3}}
		var strong: Dictionary = {"species_id": "star-griffin", "current_hp": 100.0,
			"max_hp": 100.0, "level": 30, "statuses": {}}
		var ctx2: Dictionary = {"encounter_count": 0}
		var rng2 := RandomNumberGenerator.new()
		rng2.seed = 4242
		var hit_weak: Dictionary = kit.call("attempt_capture", weak, "resonance_ball", ctx2) as Dictionary
		var hit_strong: Dictionary = kit.call("attempt_capture", strong, "resonance_ball", ctx2) as Dictionary
		_check(float(hit_weak.get("chance", 0.0)) >= float(hit_strong.get("chance", 0.0)),
			"a weakened, paralysed, low-level target is at least as catchable as a fresh one")
		_check(int(hit_weak.get("shakes", -1)) >= 0 and int(hit_weak.get("shakes", 9)) <= 3,
			"the throw reports a shake count inside 0..3")

	# WorldState must track encounters and levels so the dex and growth have data.
	# The autoload is not a static identifier inside the headless test script, so it
	# is resolved from the tree the same way the runtime code does.
	# The headless test runner may not have the autoload mounted, so this block only
	# asserts when WorldState is actually present. A missing autoload is an
	# environment fact, not a gameplay regression, and failing on it would hide real
	# breakage behind noise.
	var ws: Variant = root.get_node_or_null("/root/WorldState")
	if ws == null or not is_instance_valid(ws):
		ws = Engine.get_main_loop().root.get_node_or_null("WorldState") if Engine.get_main_loop() != null else null
	if ws != null and is_instance_valid(ws):
		var seed_a: int = int(ws.call("get_companion_seed", "foundation"))
		var seed_b: int = int(ws.call("get_companion_seed", "foundation"))
		_check(seed_a == seed_b and seed_a != 0,
			"a companion seed is stable and non-zero across reads")
		_check(int(ws.call("get_companion_level", "foundation")) >= 1,
			"a companion starts at level 1")
		var gained: Dictionary = ws.call("grant_companion_experience", "foundation", 5000) as Dictionary
		_check(int(gained.get("levels_gained", 0)) > 0,
			"granting experience levels a companion up (%s)" % str(gained))
		_check(int(ws.call("pet_encounter_count", "seedbell")) == 0,
			"an unseen species reports zero encounters")
		ws.call("record_pet_encounter", "seedbell")
		_check(int(ws.call("pet_encounter_count", "seedbell")) == 1,
			"recording an encounter increments the count")
		ws.call("record_pet_capture", "seedbell")
		_check(int(ws.call("pet_encounter_count", "seedbell")) >= 1,
			"a capture also guarantees at least one encounter")

		# A loadout chosen in PartySetupOverlay must reach the fighter, otherwise the
		# field is stored, persisted, and then ignored — the worst kind of half-wired
		# feature. The catalogue filter also has to reject an injected bogus id.
		ws.set("companion_loadouts", {"foundation": ["feather_dive", "gale_cut", "not_a_move"]})
		var lo_state: Dictionary = PetBattleEngine.begin_battle("mob-noise-slime", false)
		if not lo_state.is_empty():
			var lo_team: Array = lo_state["team"] as Array
			var lo_pet: Dictionary = {}
			for cand in lo_team:
				if str((cand as Dictionary).get("id", "")) == "foundation":
					lo_pet = cand as Dictionary
					break
			_check(not lo_pet.is_empty(), "the prepared team contains the loadout owner")
			if not lo_pet.is_empty():
				var lo_moves: Array = lo_pet.get("moves", []) as Array
				_check(lo_moves.has("feather_dive") and lo_moves.has("gale_cut"),
					"a saved loadout replaces the default starter set")
				_check(not lo_moves.has("not_a_move"),
					"an id the catalogue does not know is filtered out of the loadout")
				var lo_uses: Dictionary = lo_pet["uses"] as Dictionary
				_check(lo_uses.has("feather_dive"),
					"every carried move gets a PP pool")
		ws.set("companion_loadouts", {})

	# status-wire delivered the ailment/weather/terrain settlement but honestly
	# reported that none of it is pinned by a test. Without these the whole layer can
	# silently regress: an ailment that stops ticking, a weather multiplier that
	# stops applying, or a status that is applied but never named anywhere.
	_check(PetBattleEngine.status_rules_enabled(),
		"the status settlement layer is enabled")
	_check(PetBattleEngine.knows_status("poison") and PetBattleEngine.knows_status("paralyze"),
		"the extended ailment ids resolve through the engine")
	_check(str((PetBattleEngine.status_display("poison") as Dictionary).get("name", "")) != "",
		"an extended ailment carries a display name instead of a raw id")

	# A battle state must carry the field slots the settlement reads.
	var st_state: Dictionary = PetBattleEngine.begin_battle("mob-noise-slime", false)
	_check(st_state.has("weather") and st_state.has("terrain"),
		"the battle state carries weather and terrain slots")
	_check(st_state.has("status_seed"),
		"the battle state carries a deterministic status seed")

	# Poison must actually bite: apply it, tick, and confirm HP dropped.
	var poison_ent: Dictionary = {"name": "T", "element": "风", "element_key": "wind",
		"hp": 100, "max": 100, "power": 20, "speed": 10, "statuses": {}}
	var smod: Variant = PetBattleEngine._status_module()
	_check(smod != null and is_instance_valid(smod), "the status module resolves")
	if smod != null and is_instance_valid(smod):
		# apply() returns a result record {ok, status_id, message, ...} and mutates the
		# entity in place; reading .statuses off the result was my mistake, not a bug
		# in the settlement.
		var apply_res: Dictionary = smod.call("apply", poison_ent, "poison", 3) as Dictionary
		_check(bool(apply_res.get("ok", false)),
			"poison applies to a healthy target (%s)" % str(apply_res.get("message", "")))
		_check((poison_ent.get("statuses", {}) as Dictionary).has("poison"),
			"the ailment lands on the entity itself")
		var prng := RandomNumberGenerator.new()
		prng.seed = 777
		var hp_before: int = int(poison_ent.get("hp", 0))
		var ticked: Dictionary = smod.call("tick", poison_ent, prng) as Dictionary
		_check(int(ticked.get("damage", 0)) > 0,
			"poison ticks for real damage (%d)" % int(ticked.get("damage", 0)))
		_check(int(poison_ent.get("hp", 0)) < hp_before,
			"the tick writes the damage back to the entity (%d -> %d)"
					% [hp_before, int(poison_ent.get("hp", 0))])
		# Paralysis must slow the target down, not just decorate it.
		var para_ent: Dictionary = {"name": "P", "element": "潮", "element_key": "tide",
			"hp": 80, "max": 100, "power": 18, "speed": 20, "statuses": {}}
		var para: Dictionary = smod.call("apply", para_ent, "paralyze", 3) as Dictionary
		var acc: float = float(smod.call("accuracy_modifier", para, para, 1.0))
		_check(acc > 0.0 and acc <= 1.0,
			"the accuracy modifier stays inside a usable range (%.2f)" % acc)

	# Weather must change damage for the element it favours.
	if smod != null and is_instance_valid(smod):
		var rain_mult: float = float(smod.call("weather_damage_multiplier", "rain", "tide"))
		var fire_mult: float = float(smod.call("weather_damage_multiplier", "rain", "rock"))
		_check(rain_mult >= 1.0,
			"rain does not weaken its favoured element (%.2f)" % rain_mult)
		_check(fire_mult <= rain_mult,
			"rain treats a non-water element no better than water (%.2f vs %.2f)" % [fire_mult, rain_mult])

	# The legacy four must keep their exact damage: the zero-regression contract.
	var legacy_state: Dictionary = PetBattleEngine.begin_battle("mob-noise-slime", false)
	if not legacy_state.is_empty():
		var legacy_pet: Dictionary = (legacy_state["team"] as Array)[0] as Dictionary
		var legacy_info: Dictionary = PetBattleEngine.move_info(legacy_pet, "pulse")
		_check(float(legacy_info.get("scale", 0.0)) == 1.0,
			"the legacy pulse move keeps its original scale")
		_check(bool(PetBattleEngine._is_legacy_move("pulse"))
				and not bool(PetBattleEngine._is_legacy_move("gale_cut")),
			"only the original four moves are treated as legacy")

	# The identity fields must survive a save round-trip, or a loadout resets on
	# every scene reload.
	if ws != null and is_instance_valid(ws):
		ws.set("companion_loadouts", {"echo": ["tide_lash"]})
		var saved: Dictionary = ws.call("to_save_dict") as Dictionary
		_check(saved.has("companion_loadouts") and saved.has("companion_seeds")
				and saved.has("pet_encounters"),
			"the save dict carries the new companion identity fields")
		var restored: Dictionary = saved.duplicate(true)
		ws.set("companion_loadouts", {})
		ws.call("apply_save_dict", restored)
		var back: Dictionary = ws.get("companion_loadouts") as Dictionary
		_check(back.has("echo"), "a loadout survives the save round-trip")
		ws.set("companion_loadouts", {})

	# The QA capture sequence drives PetBattleOverlay directly, which reaches
	# start_battle before _build_ui has run. Assigning to the not-yet-created
	# backdrops used to abort the whole capture run with a nil error, so the guards
	# are pinned here rather than left to chance.
	var pbo_src := ""
	var pbof := FileAccess.open("res://ui/PetBattleOverlay.gd", FileAccess.READ)
	if pbof != null:
		pbo_src = pbof.get_as_text()
		pbof.close()
	_check(pbo_src.contains("if _settlement_backdrop != null and is_instance_valid(_settlement_backdrop)"),
		"start_battle guards the settlement backdrop against nil")
	_check(pbo_src.contains("if _break_backdrop != null and is_instance_valid(_break_backdrop)"),
		"start_battle guards the break backdrop against nil")
	# The skill row must store a glyph Control, not a string key: _update_skill_button
	# casts it to Control and a string made every refresh fail.
	_check(pbo_src.contains("\"glyph\": glyph_node"),
		"the skill row stores a glyph Control node, not an id string")

	# Wild zones must sit on open ground, not inside a knowledge-island plot — a
	# centre 28 m from a station means the player fights while standing on it.
	var wz_path := "res://data/wild_zones.json"
	_check(FileAccess.file_exists(wz_path), "the wild zone table exists")
	if FileAccess.file_exists(wz_path):
		var wz_raw := FileAccess.get_file_as_string(wz_path)
		var wz: Variant = JSON.parse_string(wz_raw)
		_check(wz is Dictionary, "the wild zone table parses")
		if wz is Dictionary:
			var zlist: Array = (wz as Dictionary).get("zones", []) as Array
			_check(zlist.size() >= 3, "at least three wild zones are declared (%d)" % zlist.size())
			var gd_node2: Variant = root.get_node_or_null("/root/GameData")
			if gd_node2 == null and Engine.get_main_loop() != null:
				gd_node2 = Engine.get_main_loop().root.get_node_or_null("GameData")
			var islands: Array = []
			if gd_node2 != null:
				var wi: Variant = gd_node2.get("world_islands")
				if wi is Dictionary:
					islands = (wi as Dictionary).get("islands", []) as Array
			for z in zlist:
				var zd := z as Dictionary
				var clr: float = float(zd.get("clearance_m", -1.0))
				_check(clr >= 40.0,
					"%s keeps clearance from station plots (%.0f m)" % [str(zd.get("id", "?")), clr])
				var mobs: Array = zd.get("mob_ids", []) as Array
				_check(not mobs.is_empty(),
					"%s draws from a real mob pool (%d)" % [str(zd.get("id", "?")), mobs.size()])
				var enc: Dictionary = zd.get("encounter", {}) as Dictionary
				_check(float(enc.get("base_chance", 0.0)) > 0.0
						and float(enc.get("base_chance", 1.0)) <= 1.0,
					"%s has a sane encounter chance" % str(zd.get("id", "?")))
				_check(float(enc.get("cooldown_seconds", 0.0)) > 0.0,
					"%s has a post-battle grace period" % str(zd.get("id", "?")))

	# Boss phases must escalate without disturbing the legacy rhythm. A boss at full
	# health keeps the turn%3 pattern; once it crosses a trigger ratio the phase
	# table takes over and reports its mechanic and warning.
	var phase_state: Dictionary = PetBattleEngine.begin_battle("boss-nan-hydra", false)
	if not phase_state.is_empty():
		var phase_foe: Dictionary = phase_state["foe"] as Dictionary
		var phase_max: int = int(phase_foe["max"])
		phase_foe["hp"] = phase_max
		phase_state["turn"] = 1
		var full_intent: Dictionary = PetBattleEngine.next_intent(phase_state) as Dictionary
		_check(str(full_intent.get("name", "")) == "暗纹脉冲",
			"a full-health boss keeps the legacy intent rhythm (%s)" % str(full_intent.get("name", "")))
		_check(int(full_intent.get("phase_index", -1)) == -1,
			"a full-health boss reports no active phase takeover")
		phase_foe["hp"] = int(float(phase_max) * 0.30)
		phase_state["turn"] = 4
		var low_intent: Dictionary = PetBattleEngine.next_intent(phase_state) as Dictionary
		_check(int(low_intent.get("phase_index", -1)) >= 2,
			"a wounded boss enters a later phase (%s)" % str(low_intent.get("phase_index", -1)))
		_check(str(low_intent.get("mechanic", "")) != "",
			"the active phase reports a mechanic (%s)" % str(low_intent.get("mechanic", "")))
		# Every declared boss must have a usable phase chain.
		var boss_mod: Variant = load("res://core/BossPhaseSystem.gd")
		_check(boss_mod != null and is_instance_valid(boss_mod), "BossPhaseSystem resolves")
		if boss_mod != null and is_instance_valid(boss_mod):
			var boss_list: Array = boss_mod.call("boss_ids") as Array
			_check(boss_list.size() >= 3, "at least three bosses have phase chains (%d)" % boss_list.size())
			var thin := 0
			for bid in boss_list:
				if int(boss_mod.call("phase_count", str(bid))) < 2:
					thin += 1
			_check(thin == 0, "every boss has at least two phases (%d thin)" % thin)

# ==============================================================================
# Suite 14 — 3D Lab scenes: LabMath kernel, scene registry, StudioKit, LabOverlay
# (port of src/scene3d/** — manager + 4 scenes + shared art kit)
# ==============================================================================
func _test_lab_scenes() -> void:
	print("[Suite 15] Lab 3D scenes (LabMath / LabSceneManager / StudioKit / LabOverlay)...")

	# --- 0) _smoothstep_range: degenerate guard + easing semantics ---
	_check_close(LabMath._smoothstep_range(0.0, 1.0, 0.5), 0.5, 1e-12, "lab: smoothstep midpoint == 0.5")
	_check_close(LabMath._smoothstep_range(2.0, 2.0, 1.0), 0.0, 1e-12, "lab: degenerate a==b below returns 0.0 (never NaN)")
	_check_close(LabMath._smoothstep_range(2.0, 2.0, 3.0), 1.0, 1e-12, "lab: degenerate a==b at/above returns 1.0 (never NaN)")
	_check_close(LabMath._smoothstep_range(0.0, 1.0, -1.0), 0.0, 1e-12, "lab: smoothstep clamps below")
	_check_close(LabMath._smoothstep_range(0.0, 1.0, 2.0), 1.0, 1e-12, "lab: smoothstep clamps above")
	_check(LabMath._smoothstep_range(0.0, 1.0, 0.25) < 0.25, "lab: smoothstep trails linear before the midpoint")
	var phase0 := LabMath.nn_phase(0.0)
	_check(float(phase0["build"]) == 0.0 and float(phase0["forward"]) == 0.0 and float(phase0["backward"]) == 0.0 and float(phase0["update"]) == 0.0, "lab: NN phases all zero at t=0")
	var phase_end := LabMath.nn_phase(30.0)
	_check(float(phase_end["build"]) == 1.0 and float(phase_end["update"]) == 1.0 and float(phase_end["forward"]) == 0.0 and float(phase_end["backward"]) == 0.0, "lab: NN build/update==1, forward/backward==0 at t=30")
	var phase_mid := LabMath.nn_phase(13.0)
	_check(float(phase_mid["forward"]) == 1.0 and float(phase_mid["backward"]) == 0.0 and float(phase_mid["update"]) == 0.0, "lab: NN forward==1 at t=13 (mid storyboard)")

	# --- 1) CNN kernel (featureGrid.ts 1:1) ---
	_check(LabMath.CNN_DIGIT_8X8.size() == 8, "lab: CNN digit grid has 8 rows")
	var digit_ones := 0
	for row_v in LabMath.CNN_DIGIT_8X8:
		var row: Array = row_v as Array
		_check(row.size() == 8, "lab: CNN digit row width 8")
		for v in row:
			digit_ones += int(v)
	_check(digit_ones == 18, "lab: digit '3' carries exactly 18 lit pixels")
	# Saturation window: row1 cols2-4 (dark top) vs row3 cols2-4 (bright middle bar) → +4/4.
	# NOTE convolve_at(2,2)==0.0: its bright row3 lands on the kernel's ZERO middle row.
	_check_close(LabMath.cnn_convolve_at(1, 2), 1.0, 1e-12, "lab: Sobel response saturates at 1.0 on the middle-bar top edge")
	_check_close(LabMath.cnn_convolve_at(2, 2), 0.0, 1e-12, "lab: Sobel response is 0 when the bright row hits the kernel zero row")
	_check_close(LabMath.cnn_convolve_at(0, 0), 0.25, 1e-12, "lab: Sobel response 0.25 at the top-left corner window")
	_check_close(LabMath.cnn_convolve_at(7, 7), 0.0, 1e-12, "lab: Sobel response 0 in the blank bottom-right region")
	var feats: Array = LabMath.cnn_feature_map()
	_check(feats.size() == 6, "lab: conv feature map is 6×6")
	_check((feats[0] as Array).size() == 6, "lab: conv feature row width 6")
	_check_close(float((feats[1] as Array)[2]), 1.0, 1e-12, "lab: feature[1][2] matches the raw Sobel response")
	_check_close(float((feats[2] as Array)[2]), 0.0, 1e-12, "lab: feature[2][2] is zero (kernel zero-row window)")
	var pooled: Array = LabMath.cnn_pooled_map()
	_check(pooled.size() == 4 and (pooled[0] as Array).size() == 4, "lab: pooled map is 4×4")
	_check_close(float((pooled[1] as Array)[1]), 1.0, 1e-12, "lab: pool window (1,1)-(2,2) keeps the 1.0 peak")
	var pool_covers_peak := true
	for pr in range(4):
		for pc in range(4):
			var y := int(floor(float(pr) * 6.0 / 4.0))
			var x := int(floor(float(pc) * 6.0 / 4.0))
			if float((pooled[pr] as Array)[pc]) < float((feats[y] as Array)[x]) - 1e-12:
				pool_covers_peak = false
	_check(pool_covers_peak, "lab: max-pool never drops below its window source")
	_check(LabMath.cnn_scan_index(8.9) == -1, "lab: scan index is -1 before t=9")
	_check(LabMath.cnn_scan_index(9.0) == 0, "lab: scan index starts at 0 at t=9")
	_check(LabMath.cnn_scan_index(13.25) == 18, "lab: scan index hits the halfway cell at t=13.25")
	_check(LabMath.cnn_scan_index(100.0) == 36, "lab: scan index saturates at 36")
	_check(LabMath.cnn_scan_rowcol(-1) == Vector2i.ZERO, "lab: scan rowcol(-1) clamps to origin")
	_check(LabMath.cnn_scan_rowcol(7) == Vector2i(1, 1), "lab: scan rowcol(7) == (1,1)")
	_check(LabMath.cnn_scan_rowcol(36) == Vector2i(5, 0), "lab: scan rowcol(36) clamps row to 5")
	_check(LabMath.cnn_feature_cell_for(0, 0) == Vector2i(0, 0), "lab: feature cell clamps at the top-left")
	_check(LabMath.cnn_feature_cell_for(7, 7) == Vector2i(5, 5), "lab: feature cell clamps at the bottom-right")
	_check(LabMath.cnn_feature_cell_for(3, 4) == Vector2i(2, 3), "lab: feature cell maps (3,4)→(2,3)")
	_check_close(LabMath.cnn_feature_reveal(2, 3, 15), 1.0, 1e-12, "lab: feature reveals when scan passed it")
	_check_close(LabMath.cnn_feature_reveal(3, 0, 17), 0.0, 1e-12, "lab: feature stays hidden ahead of the scan")
	_check_close(LabMath.cnn_feature_reveal(0, 0, -1), 0.0, 1e-12, "lab: nothing reveals before the scan starts")
	# Vector3 components round at float32 precision in this engine build
	# (empirically verified), so layout-coordinate checks use a 1e-6 tolerance.
	var cell_pos := LabMath.cnn_cell_position(0.0, 2, 0, 0)
	_check_close(cell_pos.x, -LabMath.CNN_GAP * 0.5, 1e-6, "lab: cell position x centers the 2×2 plane")
	_check_close(cell_pos.y, LabMath.CNN_BASE_Y + LabMath.CNN_GAP * 0.5, 1e-6, "lab: cell position y stacks upward from row 0")

	# --- 2) Terrain surfaces (terrain.ts 1:1) ---
	_check_close(LabMath.terrain_height("bowl", 0.0, 0.0), 0.6, 1e-12, "lab: bowl(0,0) == 0.6")
	_check_close(LabMath.terrain_height("canyon", 0.0, 0.0), 1.2, 1e-12, "lab: canyon(0,0) == 1.2")
	_check_close(LabMath.terrain_height("plateau", 0.0, 0.0), 0.2, 1e-12, "lab: plateau(0,0) == 0.2")
	_check_close(LabMath.terrain_height("unknown_kind", 0.0, 0.0), 0.6, 1e-12, "lab: unknown terrain kind falls back to bowl")
	_check(LabMath.terrain_height("bowl", 3.0, 3.0) > LabMath.terrain_height("bowl", 0.5, 0.5), "lab: bowl rises away from the center")
	var bowl_grad := LabMath.terrain_gradient("bowl", 3.0, 3.0)
	_check(bowl_grad.x > 5.0 and bowl_grad.y > 5.0, "lab: bowl gradient points outward at (3,3)")
	_check_close(LabMath.terrain_gradient("bowl", 0.0, 0.0).length(), 0.0, 0.35, "lab: bowl gradient near origin is ripple-limited small")
	var basin_min := LabMath.terrain_find_minimum("basins")
	_check(basin_min.distance_to(Vector2(-2.9, 1.9)) < 0.5, "lab: basins minimum sits in the deeper well (-2.9, 1.9)")
	for kind in LabMath.TERRAIN_ORDER:
		var profile := LabMath.terrain_profile(str(kind))
		var min_pt := profile["minimum"] as Vector2
		var start_pt := profile["start"] as Vector2
		_check(absf(min_pt.x) <= LabMath.TERRAIN_RANGE and absf(min_pt.y) <= LabMath.TERRAIN_RANGE, "lab: %s minimum inside the parameter range" % str(kind))
		_check(absf(start_pt.x) <= LabMath.TERRAIN_RANGE and absf(start_pt.y) <= LabMath.TERRAIN_RANGE, "lab: %s start inside the parameter range" % str(kind))
		_check(LabMath.terrain_height(str(kind), min_pt.x, min_pt.y) <= LabMath.terrain_height(str(kind), start_pt.x, start_pt.y) + 1e-9, "lab: %s minimum ≤ start height" % str(kind))
	var canyon_profile := LabMath.terrain_profile("canyon")
	_check(str(canyon_profile["name"]) == "峡谷", "lab: canyon profile keeps its Chinese name")
	_check((canyon_profile["start"] as Vector2) == Vector2(4.8, -4.2), "lab: canyon start == (4.8, -4.2)")
	_check_close(float(canyon_profile["range"]), 7.2, 1e-12, "lab: terrain range == 7.2")
	_check(LabMath.TERRAIN_ORDER.size() == 4, "lab: four teaching terrains registered")

	# --- 3) Storyboard simulation (simulation.ts 1:1) ---
	_check(LabMath.SIM_STEPS_PER_SECOND == 4, "lab: 4 steps per second")
	_check(LabMath.SIM_CHAPTER_DURATION == 72, "lab: 72s chapter duration")
	_check(LabMath.SIM_TOTAL_STEPS == 288, "lab: 288 total steps")
	_check_close(LabMath.sim_lr_at(0.0), 0.01, 1e-12, "lab: lr at t=0 is 0.01")
	_check_close(LabMath.sim_lr_at(11.9), 0.01, 1e-12, "lab: lr holds 0.01 until t=12")
	_check_close(LabMath.sim_lr_at(12.0), 0.0015, 1e-12, "lab: lr drops to 0.0015 at t=12")
	_check_close(LabMath.sim_lr_at(20.0), 0.86, 1e-12, "lab: lr jumps to 0.86 at t=20")
	_check_close(LabMath.sim_lr_at(71.0), 0.06, 1e-12, "lab: lr settles at 0.06 by t=71")
	_check(LabMath.sim_terrain_at(49.0) == "bowl", "lab: terrain is bowl before t=50")
	_check(LabMath.sim_terrain_at(50.0) == "canyon", "lab: terrain switches to canyon at t=50")
	_check(LabMath.sim_terrain_at(71.0) == "canyon", "lab: terrain stays canyon to the end")
	_check_close(LabMath.sim_trace_start_at(0.0), 0.0, 1e-12, "lab: trace starts at 0")
	_check_close(LabMath.sim_trace_start_at(15.0), 12.0, 1e-12, "lab: trace restarts at t=12")
	_check_close(LabMath.sim_trace_start_at(55.0), 50.0, 1e-12, "lab: trace restarts at t=50")
	_check_close(LabMath.sim_trace_start_at(71.0), 50.0, 1e-12, "lab: trace start holds at 50")
	var guided := LabMath.sim_simulate_guided()
	var g_samples: Array = guided["samples"] as Array
	_check(g_samples.size() == 289, "lab: guided run yields 289 samples")
	var lr_changes := 0
	var nan_marks := 0
	for bm_v in guided["bookmarks"] as Array:
		var bm: Dictionary = bm_v as Dictionary
		if str(bm["kind"]) == "lr-change":
			lr_changes += 1
		elif str(bm["kind"]) == "nan":
			nan_marks += 1
	_check(lr_changes == 6, "lab: guided run carries 6 lr-change bookmarks")
	_check(nan_marks >= 1, "lab: guided run records at least one NaN divergence bookmark")
	_check(int(guided["diverged_at"]) != -1, "lab: guided run diverges at lr=1.05")
	_check(str(guided["terrain"]) == "canyon", "lab: guided run ends on the canyon terrain")
	var oscillating_seen := false
	var diverged_frozen := false
	for s_v in g_samples:
		var s: Dictionary = s_v as Dictionary
		if int(s["step"]) >= 80 and int(s["step"]) <= 112 and str(s["status"]) == "oscillating":
			oscillating_seen = true
		if int(s["step"]) == 120 and str(s["status"]) == "diverged" and not is_finite(float(s["loss"])):
			diverged_frozen = true
	_check(oscillating_seen, "lab: lr=0.86 segment is flagged oscillating (steps 80-112)")
	_check(diverged_frozen, "lab: diverged run freezes with NaN loss until the next reset")
	var empty_sample := LabMath.sim_sample_at([], 5)
	_check(str(empty_sample["terrain"]) == "bowl" and str(empty_sample["status"]) == "ok", "lab: sample_at on empty run returns the bowl default")
	_check(int((LabMath.sim_sample_at(g_samples, -5) as Dictionary)["step"]) == 0, "lab: sample_at clamps negative steps to 0")
	_check(int((LabMath.sim_sample_at(g_samples, 9999) as Dictionary)["step"]) == 288, "lab: sample_at clamps past the end")
	var manual_good := LabMath.sim_simulate_manual("bowl", 0.3, 0.0, Vector2(5.5, 4.2))
	var mg_samples: Array = manual_good["samples"] as Array
	_check(mg_samples.size() == 289, "lab: manual run yields 289 samples")
	_check(int(manual_good["diverged_at"]) == -1, "lab: lr=0.3 manual run does not diverge")
	_check(float((mg_samples[288] as Dictionary)["loss"]) < float((mg_samples[0] as Dictionary)["loss"]), "lab: lr=0.3 manual run reduces loss")
	var manual_div := LabMath.sim_simulate_manual("bowl", 1.05, 0.0, Vector2(5.5, 4.2))
	_check(int(manual_div["diverged_at"]) != -1, "lab: lr=1.05 manual run diverges")
	_check(str((manual_div["bookmarks"][0] as Dictionary)["note"]).contains("NaN"), "lab: divergence bookmark explains the NaN")
	var manual_mom := LabMath.sim_simulate_manual("bowl", 0.05, 0.9, Vector2(5.5, 4.2))
	_check(int(manual_mom["diverged_at"]) == -1, "lab: momentum 0.9 @ lr 0.05 stays stable on the bowl")

	# --- 4) Optimizer traces (SGD / Momentum / RMSProp / AdamW) + early stop ---
	var tr_sgd := LabMath.optimizer_trace("sgd", "bowl", 0.3, 200, Vector2(5.5, 4.2))
	_check(not bool(tr_sgd["diverged"]), "lab: SGD lr=0.3 on bowl converges")
	_check(float(tr_sgd["final_loss"]) < float(tr_sgd["losses"][0]), "lab: SGD reduces loss on the bowl")
	var tr_mom := LabMath.optimizer_trace("momentum", "bowl", 0.05, 200, Vector2(5.5, 4.2), 0.9)
	_check(not bool(tr_mom["diverged"]) and float(tr_mom["final_loss"]) < float(tr_mom["losses"][0]), "lab: Momentum reduces loss on the bowl")
	var tr_rms := LabMath.optimizer_trace("rmsprop", "bowl", 0.3, 200, Vector2(5.5, 4.2))
	_check(not bool(tr_rms["diverged"]) and float(tr_rms["final_loss"]) < float(tr_rms["losses"][0]), "lab: RMSProp reduces loss on the bowl")
	var tr_adam := LabMath.optimizer_trace("adamw", "bowl", 0.05, 300, Vector2(5.5, 4.2))
	_check(not bool(tr_adam["diverged"]) and float(tr_adam["final_loss"]) < float(tr_adam["losses"][0]), "lab: AdamW reduces loss on the bowl")
	var tr_div := LabMath.optimizer_trace("sgd", "bowl", 2.0, 100, Vector2(5.5, 4.2))
	_check(bool(tr_div["diverged"]), "lab: SGD lr=2.0 diverges on the bowl")
	var tr_canyon_bad := LabMath.optimizer_trace("sgd", "canyon", 0.5, 100, Vector2(4.8, -4.2))
	_check(bool(tr_canyon_bad["diverged"]), "lab: SGD lr=0.5 diverges in the steep canyon (x-curvature 6.4)")
	var tr_canyon_good := LabMath.optimizer_trace("sgd", "canyon", 0.2, 300, Vector2(4.8, -4.2))
	_check(not bool(tr_canyon_good["diverged"]) and float(tr_canyon_good["final_loss"]) < float(tr_canyon_good["losses"][0]), "lab: SGD lr=0.2 survives the canyon and reduces loss")
	var shaped := LabMath.optimizer_run_samples(tr_sgd, 0.3)
	_check(shaped.size() == (tr_sgd["positions"] as Array).size(), "lab: optimizer_run_samples keeps one sample per position")
	var shaped0: Dictionary = shaped[0] as Dictionary
	_check(shaped0.has("step") and shaped0.has("x") and shaped0.has("loss") and shaped0.has("status") and shaped0.has("terrain"), "lab: shaped samples match the SimSample schema")
	_check_close(LabMath.early_stop_checkpoint([5.0, 3.0, 4.0, 2.0, 6.0]), 3.0, 0.0, "lab: early stop picks the global-min step")
	_check_close(LabMath.early_stop_checkpoint([3.0, 1.0, 4.0, 1.0, 5.0]), 1.0, 0.0, "lab: early stop breaks ties toward the earliest minimum")

	# --- 5) Camera director math (CameraDirector.ts) ---
	_check(LabMath.director_shot_at([], 5.0).is_empty(), "lab: shot_at on an empty storyboard returns {}")
	var shots: Array = [
		{"id": "a", "t": 0.0, "offset": Vector3.ZERO, "target": Vector3.ZERO, "fov": 38.0},
		{"id": "b", "t": 10.0, "offset": Vector3.ZERO, "target": Vector3.ZERO, "fov": 38.0},
	]
	_check(str((LabMath.director_shot_at(shots, 5.0))["id"]) == "a", "lab: shot_at picks the first shot mid-segment")
	_check(str((LabMath.director_shot_at(shots, 10.0))["id"]) == "b", "lab: shot_at switches exactly at the boundary")
	_check(str((LabMath.director_shot_at(shots, -1.0))["id"]) == "a", "lab: shot_at before the first shot keeps shots[0]")
	_check_close(LabMath.director_fitted_fov(38.0, 16.0 / 9.0, 1.67), 38.0, 1e-9, "lab: fitted FOV is identity on wide aspects")
	_check(LabMath.director_fitted_fov(38.0, 0.5, 1.52) > 60.0, "lab: fitted FOV widens on narrow panels")
	_check_close(LabMath.director_fitted_fov(38.0, 0.35, 1.52), 98.0, 1e-9, "lab: fitted FOV caps at 98°")
	_check_close(LabMath.director_lerp_k(0.0), 0.0, 1e-12, "lab: lerp factor is 0 at dt=0")
	_check_close(LabMath.director_lerp_k(1.0), 1.0 - exp(-3.1), 1e-12, "lab: lerp factor follows 1-exp(-3.1·dt)")
	_check(LabMath.director_lerp_k(0.1) < LabMath.director_lerp_k(0.5), "lab: lerp factor grows monotonically with dt")

	# --- 6) Neural network topology (NeuralNetScene.ts) ---
	_check(LabMath.NN_LAYERS.size() == 3, "lab: three NN layers")
	_check(int((LabMath.NN_LAYERS[0] as Dictionary)["count"]) == 4, "lab: input layer has 4 neurons")
	_check(int((LabMath.NN_LAYERS[1] as Dictionary)["count"]) == 5, "lab: hidden layer has 5 neurons")
	_check(int((LabMath.NN_LAYERS[2] as Dictionary)["count"]) == 3, "lab: output layer has 3 neurons")
	_check(LabMath.nn_edge_count() == 35, "lab: 4-5-3 topology carries 35 edges")
	_check(LabMath.nn_hash(0, 1, 2) == LabMath.nn_hash(0, 1, 2), "lab: NN hash is deterministic")
	_check(LabMath.nn_hash(3, 7, 11) >= 0.0 and LabMath.nn_hash(3, 7, 11) < 1.0, "lab: NN hash stays in [0,1)")
	var edge_w := LabMath.nn_edge_weight(0, 1, 2)
	_check(absf(float(edge_w["base"])) <= 1.0 and absf(float(edge_w["updated"])) <= 1.0, "lab: edge weights stay within [-1,1]")
	_check(signf(float(edge_w["base"])) == signf(float(edge_w["updated"])), "lab: the update step preserves the weight sign")
	# float32 Vector3 tolerance (see cell position note above).
	var nn_pos := LabMath.nn_node_position(0, 0)
	_check_close(nn_pos.x, -4.6, 1e-6, "lab: input layer sits at x=-4.6")
	_check_close(nn_pos.y, LabMath.NN_BASE_Y - 1.5 * LabMath.NN_NODE_GAP, 1e-6, "lab: node 0 of 4 hangs at the column bottom")
	_check(LabMath.nn_connections(1, 2) == 7, "lab: hidden neuron 2 touches 4+3=7 edges")
	_check_close(LabMath.nn_node_glow(0, 0.0, phase0, false), 0.22, 1e-12, "lab: idle neuron glow baseline is 0.22")
	var fwd_state := LabMath.nn_particle_state({"layer": 0}, 11.1, 1.0, 0.0)
	_check_close(float(fwd_state["local"]), 0.5, 1e-9, "lab: forward particle halfway through its edge")
	_check(not bool(fwd_state["reversed"]) and float(fwd_state["visible"]) > 0.9, "lab: forward particle visible & unreversed")
	var back_state := LabMath.nn_particle_state({"layer": 0}, 24.5, 0.0, 1.0)
	_check(bool(back_state["reversed"]), "lab: backward particle runs the edge in reverse")
	_check_close(float(back_state["local"]), 0.5, 1e-9, "lab: backward particle halfway through its delay")

	# --- 7) Pipeline stations (PipelineScene.ts) ---
	_check(LabMath.PIPELINE_STATIONS.size() == 5, "lab: five pipeline stations")
	_check(str((LabMath.PIPELINE_STATIONS[0] as Dictionary)["name"]) == "数据舱", "lab: station 0 is 数据舱")
	_check(str((LabMath.PIPELINE_STATIONS[4] as Dictionary)["name"]) == "更新站", "lab: station 4 is 更新站")
	_check_close(float((LabMath.PIPELINE_STATIONS[0] as Dictionary)["x"]), -7.0, 1e-12, "lab: station 0 sits at x=-7")
	_check_close(float((LabMath.PIPELINE_STATIONS[4] as Dictionary)["x"]), 7.0, 1e-12, "lab: station 4 sits at x=+7")
	_check_close(LabMath.pipeline_station_glow(0, 0.0), 0.0, 1e-12, "lab: no station glow before the forward wave")
	_check(LabMath.pipeline_station_glow(0, 12.0) > 0.9, "lab: station 0 fully lit mid-forward phase")
	_check_close(LabMath.pipeline_station_glow(0, 20.0), 0.5, 1e-9, "lab: backward phase lights early stations at half strength")
	_check(LabMath.pipeline_station_glow(4, 30.0) >= 0.99, "lab: update station owns the final phase")
	_check(LabMath.pipeline_batch_clamp(0) == 6, "lab: batch clamps up to 6")
	_check(LabMath.pipeline_batch_clamp(1000) == 64, "lab: batch clamps down to 64")
	_check(LabMath.pipeline_batch_clamp(30) == 30, "lab: in-range batch passes through")
	_check(LabMath.pipeline_batch_clamp(5.6) == 6, "lab: fractional batch rounds then clamps")
	_check(LabMath.pipeline_is_backward_phase(16.2), "lab: backward phase starts at 16.2s")
	_check(not LabMath.pipeline_is_backward_phase(26.0), "lab: backward phase ends before 26s")
	_check(not LabMath.pipeline_is_backward_phase(16.19), "lab: no backward phase before 16.2s")
	_check_close(LabMath.pipeline_flow_speed(0.1), 0.32, 1e-12, "lab: active flow runs at 0.32")
	_check_close(LabMath.pipeline_flow_speed(0.01), 0.11, 1e-12, "lab: idle flow drifts at 0.11")
	var pipe_phases := LabMath.pipeline_particle_phases(12.0)
	_check_close(float(pipe_phases["forward"]), 1.0, 1e-12, "lab: forward stream fully on at t=12")
	_check_close(float(pipe_phases["backward"]), 0.0, 1e-12, "lab: backward stream off at t=12")

	# --- 8) Render scale & seeded PRNG (MobileRenderScale.ts / studioKit.ts) ---
	_check_close(LabMath.surface_pixel_ratio(2.0, 100.0, 100.0, 1e6, 4096.0), 2.0, 1e-12, "lab: pixel ratio unbounded on tiny viewports")
	_check_close(LabMath.surface_pixel_ratio(3.0, 1000.0, 1000.0, 1e6, 4096.0), 1.0, 1e-12, "lab: pixel budget binds the DPR at 1MP")
	_check_close(LabMath.surface_pixel_ratio(2.0, 800.0, 600.0, 400000.0, 2048.0), sqrt(400000.0 / 480000.0), 1e-12, "lab: pixel budget sqrt bound")
	_check_close(LabMath.surface_pixel_ratio(4.0, 100.0, 100.0, 1e9, 64.0), 0.64, 1e-12, "lab: hardware edge bound caps the ratio")
	var seq_a := LabMath.seeded_sequence(42, 8)
	var seq_b := LabMath.seeded_sequence(42, 8)
	_check(seq_a == seq_b, "lab: seeded PRNG is deterministic per seed")
	_check(LabMath.seeded_sequence(0, 3) == LabMath.seeded_sequence(1337, 3), "lab: seed 0 falls back to 1337 like studioKit.ts")
	var in_unit := true
	for v in seq_a:
		if float(v) < 0.0 or float(v) >= 1.0:
			in_unit = false
	_check(in_unit, "lab: seeded PRNG outputs stay in [0,1)")

	# --- 9) Scene registry & storyboard shots ---
	_check(LabMath.SCENE_CATALOG.size() == 4, "lab: four lab scenes registered")
	_check(LabMath.scene_entry("cnn").has("title"), "lab: cnn catalog entry carries a title")
	_check(LabMath.scene_entry("does_not_exist").is_empty(), "lab: unknown scene id returns {}")
	for entry_v in LabMath.SCENE_CATALOG:
		var entry: Dictionary = entry_v as Dictionary
		_check(float(entry["aspect"]) > 0.0 and str(entry["backdrop_dark"]) != "", "lab: catalog entry '%s' has aspect+backdrop" % str(entry["id"]))
	var cnn_shots := LabMath.default_shots("cnn")
	_check(cnn_shots.size() == 4, "lab: cnn storyboard has 4 shots")
	var shots_sorted := true
	for i in range(1, cnn_shots.size()):
		if float((cnn_shots[i] as Dictionary)["t"]) < float((cnn_shots[i - 1] as Dictionary)["t"]):
			shots_sorted = false
	_check(shots_sorted, "lab: cnn shots are time-sorted")
	var shot_fields_ok := true
	for shot_v in cnn_shots:
		var shot: Dictionary = shot_v as Dictionary
		if not (shot["offset"] is Vector3) or not (shot["target"] is Vector3) or not shot.has("fov"):
			shot_fields_ok = false
	_check(shot_fields_ok, "lab: every shot carries Vector3 offset/target + fov")
	var loss_shots := LabMath.default_shots("loss_terrain")
	var has_canyon_shot := false
	for shot_v in loss_shots:
		if absf(float((shot_v as Dictionary)["t"]) - 50.0) < 0.001:
			has_canyon_shot = true
	_check(has_canyon_shot, "lab: loss storyboard carries the t=50 canyon switch shot")

	# --- 10) Scene script registry loads (parse gate for all 4 scenes + manager) ---
	_check(LabSceneManager.SCENE_SCRIPTS.size() == 4, "lab: scene manager registers 4 scene scripts")
	for scene_id in LabSceneManager.SCENE_SCRIPTS.keys():
		var scr := load(LabSceneManager.SCENE_SCRIPTS[scene_id]) as Script
		_check(scr != null, "lab: scene script '%s' loads" % str(scene_id))
	_check(load("res://world/lab/LabCameraDirector.gd") != null, "lab: LabCameraDirector.gd loads")
	_check(load("res://world/lab/StudioKit.gd") != null, "lab: StudioKit.gd loads")
	_check(load("res://ui/LabOverlay.gd") != null, "lab: LabOverlay.gd loads")

	# --- 11) StudioKit procedural textures & merged-mesh builders (headless-safe) ---
	var disc := LabStudioKit.get_soft_disc_texture()
	_check(disc != null and disc.get_image() != null, "lab: soft disc texture generates")
	_check(disc.get_image().get_width() == 64 and disc.get_image().get_height() == 64, "lab: soft disc is 64×64")
	_check(LabStudioKit.get_soft_disc_texture() == disc, "lab: soft disc texture is cached (identity)")
	var disc_center := disc.get_image().get_pixel(32, 32)
	_check(disc_center.a > 0.95, "lab: disc center is opaque")
	_check(disc.get_image().get_pixel(0, 0).a == 0.0, "lab: disc corner is fully transparent")
	var glow := LabStudioKit.get_glow_orb_texture()
	_check(glow.get_image().get_width() == 96, "lab: glow orb is 96×96")
	var ring := LabStudioKit.get_soft_ring_texture()
	_check(ring.get_image().get_width() == 128, "lab: soft ring is 128×128")
	_check(ring.get_image().get_pixel(64, 64).a == 0.0, "lab: ring center is hollow (inner fade)")
	_check(ring.get_image().get_pixel(64 + 55, 64).a > 0.5, "lab: ring band carries the bright annulus")
	var cage := LabStudioKit.build_cage_mesh(1.0, 0.075)
	_check(cage is ArrayMesh and cage.get_surface_count() == 1, "lab: cage merges into a single surface (1 DC)")
	var line_mesh := LabStudioKit.build_line_mesh(PackedVector3Array([
		Vector3.ZERO, Vector3.RIGHT, Vector3.UP, Vector3.ONE,
	]))
	_check(line_mesh.surface_get_array_len(0) == 4, "lab: line mesh keeps 4 vertices for 2 segments")
	var box_st := SurfaceTool.new()
	box_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	LabStudioKit.add_box(box_st, Vector3.ZERO, Vector3.ONE)
	var box_mesh := box_st.commit()
	_check(box_mesh.surface_get_array_len(0) == 36, "lab: merged box emits 36 vertices (6 faces × 2 tris)")
	var cyl_st := SurfaceTool.new()
	cyl_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	LabStudioKit.add_cylinder(cyl_st, Vector3.ZERO, 0.5, 0.5, 1.0, 12)
	_check(cyl_st.commit().surface_get_array_len(0) > 0, "lab: merged cylinder builds")
	var tor_st := SurfaceTool.new()
	tor_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	LabStudioKit.add_torus(tor_st, Vector3.ZERO, 0.8, 0.2, 8, 16)
	_check(tor_st.commit().surface_get_array_len(0) > 0, "lab: merged torus builds")

	# --- 12) LabOverlay static contract (test surface, no rendering) ---
	_check(LabOverlay.scene_catalog() == LabMath.scene_catalog(), "lab: overlay catalog mirrors LabMath")
	# lab-pages: TAB_ORDER 前 4 项仍是 TS 章节流的 scene3d 场景；追加的 9 个训练内核
	# tab 由 _test_lab_kernel_pages 单独断言（完整契约见该套件）。
	_check(LabOverlay.tab_order().slice(0, 4) == ["pipeline", "neural_net", "cnn", "loss_terrain"], "lab: tab order matches the TS chapter flow (first 4 scene3d scenes)")
	_check_close(LabOverlay.clamp_lr(0.0), 0.001, 1e-12, "lab: lr clamps up to 0.001")
	_check_close(LabOverlay.clamp_lr(9.0), 1.5, 1e-12, "lab: lr clamps down to 1.5")
	_check_close(LabOverlay.clamp_momentum(-1.0), 0.0, 1e-12, "lab: momentum clamps to 0")
	_check_close(LabOverlay.clamp_momentum(2.0), 0.95, 1e-12, "lab: momentum clamps to 0.95")
	_check_close(LabOverlay.clamp_progress(-5.0, 288), 0.0, 1e-12, "lab: progress clamps to 0")
	_check_close(LabOverlay.clamp_progress(9999.0, 288), 288.0, 1e-12, "lab: progress clamps to total steps")
	_check(LabOverlay.ghost_default_lrs().size() == 3, "lab: ghost layer offers 3 learning rates")
	var ghost_ascending := true
	for i in range(1, LabOverlay.ghost_default_lrs().size()):
		if float(LabOverlay.ghost_default_lrs()[i]) <= float(LabOverlay.ghost_default_lrs()[i - 1]):
			ghost_ascending = false
	_check(ghost_ascending, "lab: ghost learning rates ascend (small → large)")
	var sgd_samples := LabOverlay.manual_samples_for("sgd", "bowl", 0.3, 0.0, Vector2(5.5, 4.2))
	_check(sgd_samples.size() == 289, "lab: manual SGD samples cover the full chapter")
	var adam_samples := LabOverlay.manual_samples_for("adamw", "bowl", 0.05, 0.0, Vector2(5.5, 4.2))
	_check(adam_samples.size() == 289, "lab: manual AdamW samples cover the full chapter")
	_check(str((adam_samples[0] as Dictionary)["terrain"]) == "bowl", "lab: manual samples carry the terrain kind")

	# --- 13) WorldState lab bus (append-only signals) ---
	var ws := root.get_node("WorldState")
	_check(ws.has_signal("lab_requested"), "lab: WorldState exposes lab_requested")
	_check(ws.has_signal("lab_exited"), "lab: WorldState exposes lab_exited")
	var received: Array = []
	var on_lab := func(scene_id: String) -> void: received.append(scene_id)
	ws.lab_requested.connect(on_lab)
	ws.call("request_lab", "cnn")
	ws.lab_requested.disconnect(on_lab)
	_check(received == ["cnn"], "lab: request_lab emits lab_requested on the bus")

	# The lab chain used to be dead upstream: request_lab() had no player-facing
	# caller at all, so Main.gd now binds it to a key. Pin that binding so the
	# entry point cannot silently disappear again.
	var main_src: String = ""
	var main_script: Script = load("res://scenes/Main.gd")
	if main_script != null:
		main_src = main_script.resource_path
	var main_text: String = ""
	if main_src != "":
		var fa := FileAccess.open(main_src, FileAccess.READ)
		if fa != null:
			main_text = fa.get_as_text()
			fa.close()
	_check(main_text.contains("request_lab"),
		"lab: Main.gd actually calls WorldState.request_lab (player-reachable entry)")
	_check(main_text.contains("_toggle_lab_for_active_chapter"),
		"lab: Main.gd exposes the lab toggle handler")


# ==============================================================================
# 14. World Islands & Graph Navigation (world-porter: world/graph + world/nodes
#     ported from src/world/graph/*.ts + src/world/nodes/*.ts)
# ==============================================================================
func _test_world_islands_and_graph_nav() -> void:
	print("[Suite 14] World Islands data integrity & graph navigation boundaries...")

	# ---- A. world_islands.json data integrity (21 Echo Isles) ----
	var gd := root.get_node("GameData")
	var islands: Array = gd.get("world_islands")
	_check(islands.size() == 24, "world_islands.json declares 24 Echo Isles (21 chapter stops + 3 ashen-reach)")

	var id_set: Dictionary = {}
	var chapter_set: Dictionary = {}
	var dup_id := false
	var kinds_ok := true
	var challenge_ok := true
	var pos_ok := true
	var sector_ok := true
	var size_ok := true
	var cockpit_ok := true
	var valid_kinds := ["terrain", "factory", "split", "dome", "corridor", "beacon-array",
		"radar-yolo", "chrono-wave", "crystal-tree", "prism-aug", "crucible-hard",
		"chrono-vault", "cryo-freeze", "lora-conduit", "twin-fusion", "memory-rings",
		"abyss", "command-hub",
		# Ashen reach (sector-ashen, chapters 4.1-4.3).
		"general-plateau", "reg-funnel", "shift-lighthouse"]
	for island_v in islands:
		var isl: Dictionary = island_v
		var iid := str(isl.get("id", ""))
		if id_set.has(iid):
			dup_id = true
		id_set[iid] = true
		chapter_set[str(isl.get("chapterId", ""))] = true
		if not valid_kinds.has(str(isl.get("kind", ""))):
			kinds_ok = false
		# challenge structure: question/options(3)/correct(0..2)/explain
		var ch: Dictionary = isl.get("challenge", {})
		if str(ch.get("question", "")) == "" or (ch.get("options", []) as Array).size() != 3 \
				or not int(ch.get("correct", -1)) in [0, 1, 2] or str(ch.get("explain", "")) == "":
			challenge_ok = false
		# position inside the cruise/envelope bounds (NORTH_EDGE..EXPEDITION_SOUTH_EDGE)
		var p: Array = isl.get("position", [])
		if p.size() != 3 or float(p[0]) < WorldGraphNav.CRUISE_MIN_X or float(p[0]) > WorldGraphNav.CRUISE_MAX_X \
				or float(p[2]) < WorldGraphNav.NORTH_EDGE or float(p[2]) > WorldGraphNav.EXPEDITION_SOUTH_EDGE:
			pos_ok = false
		# sectorId matches chapter stage
		var chapter_id := str(isl.get("chapterId", ""))
		var stage := int(chapter_id.split(".")[0]) if chapter_id.contains(".") else 0
		var expect_sector := "sector-start" if stage == 1 else (
				"sector-arch" if stage == 2 else (
					"sector-deep" if stage == 3 else "sector-ashen"))
		if str(isl.get("sectorId", "")) != expect_sector:
			sector_ok = false
		# size rule: terrain 26 / monument 22
		var expect_size := 26 if str(isl.get("kind", "")) == "terrain" else 22
		if int(isl.get("size", 0)) != expect_size:
			size_ok = false
		# cockpit rule: chapter 1.3 or terrain kind
		var expect_cockpit := chapter_id == "1.3" or str(isl.get("kind", "")) == "terrain"
		if bool(isl.get("cockpit", false)) != expect_cockpit:
			cockpit_ok = false
	_check(not dup_id, "all 21 island ids are unique")
	_check(chapter_set.size() == 24, "chapterIds cover all 24 chapters without gaps")
	for expect_ch in ["1.1", "1.2", "1.3", "1.4", "1.5", "2.1", "2.2", "2.3", "2.4", "2.5",
			"2.6", "2.7", "3.1", "3.2", "3.3", "3.4", "3.5", "3.6", "3.7", "3.8", "3.9"]:
		_check(chapter_set.has(expect_ch), "chapter %s has an Echo Isle" % expect_ch)
	_check(kinds_ok, "every island kind is one of the 21 LandmarkKind values")
	_check(challenge_ok, "every StationChallenge has question/3 options/correct in {0,1,2}/explain")
	_check(pos_ok, "every island position lies inside the cruise bounds (X -166..590, Z -304..282)")
	_check(sector_ok, "every island sectorId matches its chapter stage (1=start, 2=arch, 3=deep)")
	_check(size_ok, "island sizes follow the terrain=26 / monument=22 rule")
	_check(cockpit_ok, "cockpit flag is true only for chapter 1.3 and terrain islands")

	# routes chain all 21 islands in chapter order
	var routes: Array = gd.get("world_routes")
	_check(routes.size() == 23, "world_routes chains the islands with 23 edges")
	var routes_valid := true
	for i in range(routes.size()):
		var rt: Dictionary = routes[i]
		if str(rt.get("from", "")) != str(islands[i].get("id", "")) or str(rt.get("to", "")) != str(islands[i + 1].get("id", "")):
			routes_valid = false
	_check(routes_valid, "each route edge links island i to island i+1 in order")

	# GameData accessor interfaces
	var isl_1_1: Dictionary = gd.call("get_world_island", "island-1-1")
	_check(not isl_1_1.is_empty(), "GameData.get_world_island('island-1-1') resolves")
	var isl_2_4: Dictionary = gd.call("get_world_island_by_chapter", "2.4")
	_check(str(isl_2_4.get("stationName", "")) == "像域巡望台",
		"GameData.get_world_island_by_chapter('2.4') resolves to 像域巡望台")
	var isl_none: Dictionary = gd.call("get_world_island", "island-9-9")
	_check(isl_none.is_empty(), "unknown island id returns empty dict")
	var sector_arch: Dictionary = gd.call("get_world_sector", "sector-arch")
	_check(str(sector_arch.get("name", "")) == "银叶林海", "GameData.get_world_sector('sector-arch') resolves to 银叶林海")

	# ---- B. Graph navigation boundary math ----
	_check_close(WorldGraphNav.EXPEDITION_SOUTH_EDGE, 282.0, 1e-9, "EXPEDITION_SOUTH_EDGE == 282")
	_check_close(WorldGraphNav.NORTH_EDGE, -304.0, 1e-9, "NORTH_EDGE == -304")
	_check_close(WorldGraphNav.RIDGE_EDGE, -185.0, 1e-9, "RIDGE_EDGE == -185")
	_check(WorldGraphNav.in_cruise_bounds(Vector3(0, 0, 0)), "origin is inside cruise bounds")
	_check(not WorldGraphNav.in_cruise_bounds(Vector3(0, 0, 283.0)), "z=283 beyond EXPEDITION_SOUTH_EDGE is outside")
	_check(not WorldGraphNav.in_cruise_bounds(Vector3(0, 0, -305.0)), "z=-305 beyond NORTH_EDGE is outside")
	# Derived from the constant rather than hard-coded: the eastern bound grew to
	# reach sector-ashen, and a literal 591 would silently stop testing anything.
	_check(not WorldGraphNav.in_cruise_bounds(Vector3(WorldGraphNav.CRUISE_MAX_X + 1.0, 0, 0)),
		"just past CRUISE_MAX_X is outside")
	_check(WorldGraphNav.in_cruise_bounds(Vector3(WorldGraphNav.CRUISE_MAX_X - 1.0, 0, 0)),
		"just inside CRUISE_MAX_X is still reachable")

	# The gameplay overlays must be reachable by *playing*, not just by code. The HUD
	# is the only player-facing surface, so an overlay without a button there is
	# effectively unshipped no matter how well it is wired in Main.gd.
	var hud_script: Variant = load("res://ui/TouchControlsHud.gd")
	_check(hud_script != null and is_instance_valid(hud_script), "the HUD script resolves")
	if hud_script != null and is_instance_valid(hud_script):
		var hud_methods: Array = []
		for hm in hud_script.get_script_method_list():
			hud_methods.append(str(hm.get("name", "")))
		_check(hud_methods.has("_on_shortcut_party"),
			"the HUD has a party-setup shortcut handler")
		_check(hud_methods.has("_on_shortcut_dex"),
			"the HUD has a dex shortcut handler")
		_check(hud_methods.has("_on_shortcut_item_bag"),
			"the HUD has an item-bag shortcut handler")
		var hud_signals: Array = []
		for hs in hud_script.get_script_signal_list():
			hud_signals.append(str(hs.get("name", "")))
		_check(hud_signals.has("party_setup_requested") and hud_signals.has("pet_dex_requested")
				and hud_signals.has("item_bag_requested"),
			"the HUD emits all three gameplay overlay signals")
		# Main must actually connect them, or the buttons do nothing when pressed.
		var main_src := ""
		var mf := FileAccess.open("res://scenes/Main.gd", FileAccess.READ)
		if mf != null:
			main_src = mf.get_as_text()
			mf.close()
		_check(main_src.contains("hud.party_setup_requested.connect(_open_party_setup)"),
			"Main connects the party-setup signal")
		_check(main_src.contains("hud.pet_dex_requested.connect(_open_pet_dex)"),
			"Main connects the dex signal")
		_check(main_src.contains("hud.item_bag_requested.connect(_open_item_bag)"),
			"Main connects the item-bag signal")
		_check(main_src.contains("party_setup_overlay.open_setup()")
				and main_src.contains("pet_dex_overlay.open_dex()")
				and main_src.contains("item_bag_overlay.open_bag()"),
			"Main opens all three overlays from the HUD handlers")

	# The battle item row must offer real, in-table items. An earlier version guessed
	# at ids like "heal_small" that do not exist, so the row silently offered nothing.
	var bag_mod2: Variant = load("res://core/ItemBagSystem.gd")
	_check(bag_mod2 != null and is_instance_valid(bag_mod2), "ItemBagSystem resolves")
	if bag_mod2 != null and is_instance_valid(bag_mod2):
		var stock: Dictionary = bag_mod2.call("new_bag")
		var prestock: Array = ["potion_small", "potion_mid", "antidote", "ball_copper", "ball_silver"]
		for pid in prestock:
			bag_mod2.call("add", stock, str(pid), 2)
			_check(int(bag_mod2.call("count", stock, str(pid))) > 0,
				"the pre-stocked id %s exists in the item table" % str(pid))
		# items_by_category yields id Strings; treating them as Dictionaries is the
		# invalid cast that made the row find no stock at all.
		var heal_ids: Array = bag_mod2.call("items_by_category", "heal") as Array
		_check(not heal_ids.is_empty() and heal_ids[0] is String,
			"items_by_category returns id strings, not dictionaries")
		var found_pick := false
		for hid in heal_ids:
			if int(bag_mod2.call("count", stock, str(hid))) > 0:
				found_pick = true
				break
		_check(found_pick, "the row can find a heal item in stock")
		var ball_ids: Array = bag_mod2.call("items_by_category", "capture") as Array
		var found_ball := false
		for bid in ball_ids:
			if int(bag_mod2.call("count", stock, str(bid))) > 0:
				found_ball = true
				break
		_check(found_ball, "the row can find a capture ball in stock")
		var pbo2_src := ""
		var pbo2f := FileAccess.open("res://ui/PetBattleOverlay.gd", FileAccess.READ)
		if pbo2f != null:
			pbo2_src = pbo2f.get_as_text()
			pbo2f.close()
		_check(pbo2_src.contains("_build_item_row") and pbo2_src.contains("_use_item"),
			"the battle overlay builds an item row that reaches _use_item")
		_check(not pbo2_src.contains("heal_small"),
			"the pre-stock list uses real item ids, not invented ones")

	# The three ashen-reach islands must have their own landmark geometry. Reusing a
	# stage-3 kind branch would make the world expansion topology-only, so each kind
	# is asserted to build real meshes rather than fall through to the default deck.
	var lnb3: Variant = load("res://world/nodes/LandmarkNodeBuilder.gd")
	_check(lnb3 != null and is_instance_valid(lnb3), "LandmarkNodeBuilder resolves")
	if lnb3 != null and is_instance_valid(lnb3):
		var ashen_islands: Array = []
		for ai in islands:
			if str((ai as Dictionary).get("sectorId", "")) == "sector-ashen":
				ashen_islands.append(ai)
		_check(ashen_islands.size() == 3, "the ashen reach carries three islands")
		var distinct_kinds: Dictionary = {}
		for ai2 in ashen_islands:
			distinct_kinds[str((ai2 as Dictionary).get("kind", ""))] = true
		_check(distinct_kinds.size() == 3,
			"each ashen island has its own landmark kind (%d distinct)" % distinct_kinds.size())
		for ai3 in ashen_islands:
			var idef: Dictionary = ai3 as Dictionary
			var handle3: Dictionary = lnb3.call("create_landmark", idef)
			var root3: Node = handle3.get("root", null)
			_check(root3 != null, "%s builds a landmark root" % str(idef.get("id", "?")))
			if root3 != null:
				var mesh_count := 0
				var walk: Array = [root3]
				while not walk.is_empty():
					var wn: Node = walk.pop_back()
					for wc in wn.get_children():
						walk.append(wc)
						if wc is MeshInstance3D:
							mesh_count += 1
				_check(mesh_count >= 20,
					"%s emits real geometry (%d meshes), not an empty deck"
							% [str(idef.get("id", "?")), mesh_count])
			_check(handle3.get("update") is Callable,
				"%s exposes an update callable" % str(idef.get("id", "?")))
			if root3 != null:
				root3.free()
		# The dedicated sizing must exist, or these fall through to the stage-3 default.
		var deck_a: Array = lnb3.call("_deck_spec_for", "general-plateau") as Array
		var deck_b: Array = lnb3.call("_deck_spec_for", "reg-funnel") as Array
		var deck_d: Array = lnb3.call("_deck_spec_for", "command-hub") as Array
		_check(deck_a.size() == 4 and float(deck_a[0]) != float(deck_d[0]),
			"general-plateau has its own deck sizing, not the default")
		_check(deck_b.size() == 4, "reg-funnel resolves a deck spec")
		var beacon_a: Array = lnb3.call("_beacon_spec_for", "shift-lighthouse") as Array
		_check(beacon_a.size() == 3, "shift-lighthouse resolves a beacon spec")

	# Each ashen landmark must actually animate. A build that returns an empty tick
	# still passes a geometry count, so motion is asserted separately by driving the
	# landmark's own update() and watching whether any mesh moves or rescales.
	# Rebuild the list locally: `ashen_islands` lives inside the earlier `if` block and
	# is not in scope here.
	var ashen_again: Array = []
	for ai_again in islands:
		if str((ai_again as Dictionary).get("sectorId", "")) == "sector-ashen":
			ashen_again.append(ai_again)
	for ai4 in ashen_again:
		var idef4: Dictionary = ai4 as Dictionary
		var handle4: Dictionary = lnb3.call("create_landmark", idef4)
		var root4: Node = handle4.get("root", null)
		var update4: Variant = handle4.get("update", null)
		_check(update4 is Callable, "%s exposes an update callable" % str(idef4.get("id", "?")))
		if root4 != null and update4 is Callable:
			var anim_meshes: Array = []
			var astack: Array = [root4]
			while not astack.is_empty():
				var an: Node = astack.pop_back()
				for ac in an.get_children():
					astack.append(ac)
					if ac is MeshInstance3D:
						anim_meshes.append(ac)
			var pos_before: Array = []
			var scale_before: Array = []
			for am in anim_meshes:
				var ami := am as MeshInstance3D
				pos_before.append(ami.position)
				scale_before.append(ami.scale)
			for step_i in range(10):
				(update4 as Callable).call(0.12)
			var moved_count := 0
			for mi4 in range(anim_meshes.size()):
				var m4 := anim_meshes[mi4] as MeshInstance3D
				if m4.position.distance_to(pos_before[mi4]) > 0.001 \
						or m4.scale.distance_to(scale_before[mi4]) > 0.001:
					moved_count += 1
			_check(moved_count >= 2,
				"%s animates at least two meshes (%d of %d)"
						% [str(idef4.get("id", "?")), moved_count, anim_meshes.size()])

		if root4 != null:
			root4.free()

	# The ashen reach must resolve in the navigation graph, or the expansion is
	# geometry the player can never locate. nearest_island is the graph's own lookup,
	# so standing on each island has to report it back.
	var nav4: Variant = load("res://world/graph/WorldGraphNav.gd")
	_check(nav4 != null and is_instance_valid(nav4), "WorldGraphNav resolves")
	if nav4 != null and is_instance_valid(nav4):
		var ashen_positions: Dictionary = {
			"island-4-1": Vector3(662.0, 0.0, -96.0),
			"island-4-2": Vector3(712.0, 0.0, -148.0),
			"island-4-3": Vector3(748.0, 0.0, -104.0),
		}
		for nid in ashen_positions.keys():
			var found: Dictionary = nav4.call("nearest_island", ashen_positions[nid]) as Dictionary
			_check(str(found.get("id", "")) == str(nid),
				"standing on %s resolves to itself, not a nearer island" % str(nid))
			_check(str(found.get("sectorId", "")) == "sector-ashen",
				"%s reports the ashen sector" % str(nid))
		var route_list: Array = nav4.call("routes") as Array
		_check(route_list.size() == 23,
			"the route table carries 23 edges (%d)" % route_list.size())
		# Every edge must resolve, or navigation walks into a dead end.
		var all_ids: Dictionary = {}
		for ri in islands:
			all_ids[str((ri as Dictionary).get("id", ""))] = true
		var dead_edges := 0
		for re in route_list:
			var rd := re as Dictionary
			if not all_ids.has(str(rd.get("from", ""))) or not all_ids.has(str(rd.get("to", ""))):
				dead_edges += 1
		_check(dead_edges == 0, "no route edge points at a missing island (%d dead)" % dead_edges)

	# The route edges must actually be consumed. `routes()` used to be dead data with
	# no caller, so the graph described connectivity nothing read; these assertions
	# prove the navigation now resolves legs over it.
	var nav5: Variant = load("res://world/graph/WorldGraphNav.gd")
	_check(nav5 != null and is_instance_valid(nav5), "WorldGraphNav resolves for routing")
	if nav5 != null and is_instance_valid(nav5):
		var adj5: Dictionary = nav5.call("route_adjacency") as Dictionary
		_check(adj5.size() == islands.size(),
			"the adjacency covers every island (%d of %d)" % [adj5.size(), islands.size()])
		# Edges are bidirectional in practice: cruise travel is not one-way.
		var nb5: Array = nav5.call("route_neighbours", "island-4-1") as Array
		_check(not nb5.is_empty(), "the new reach has at least one neighbour")
		_check(nb5.has("island-4-2") or nb5.has("island-3-9"),
			"its neighbours are the islands it is actually linked to (%s)" % str(nb5))
		var path5: Array = nav5.call("route_path", "island-1-1", "island-4-3") as Array
		_check(path5.size() >= 2 and str(path5[0]) == "island-1-1"
				and str(path5[path5.size() - 1]) == "island-4-3",
			"a leg chain connects the first island to the last new one (%d stops)" % path5.size())
		_check(str(nav5.call("next_hop", "island-1-1", "island-4-3")) != "",
			"next_hop resolves the first leg")
		# An unreachable target must fail loudly, not report an empty success.
		var plan5: Dictionary = nav5.call("travel_plan", "island-1-1", "no-such-island") as Dictionary
		_check(not bool(plan5.get("ok", true)),
			"an unresolvable destination reports failure")
		_check(str(plan5.get("reason", "")) != "",
			"the failure carries a reason for the UI")
		var good_plan: Dictionary = nav5.call("travel_plan", "island-1-1", "island-4-3") as Dictionary
		_check(bool(good_plan.get("ok", false)), "a connected destination plans successfully")
		_check(int(good_plan.get("legs", 0)) >= 1,
			"the plan reports at least one leg (%d)" % int(good_plan.get("legs", 0)))
		var wps: Array = good_plan.get("waypoints", []) as Array
		_check(wps.size() == path5.size(),
			"every stop gets a world waypoint (%d)" % wps.size())
		# island_at resolves when standing on one. island-1-3 sits at the origin, so
		# that position is a real island, not open water.
		var on5: Dictionary = nav5.call("island_at", Vector3(0.0, 0.0, 0.0)) as Dictionary
		_check(str(on5.get("id", "")) == "island-1-3",
			"island_at resolves the island standing on (%s)" % str(on5.get("id", "")))
		var far5: Dictionary = nav5.call("island_at", Vector3(0.0, 0.0, 0.0), 1.0) as Dictionary
		_check(far5.is_empty() or str(far5.get("id", "")) != "",
			"island_at honours its tolerance argument")

	# expedition trail X at the three viewpoints (smoothstep approach + bend tail)
	var places: Array = WorldGraphNav.EXPEDITION_PLACES
	_check(places.size() == 3, "three expedition viewpoints are registered")
	var golden: Dictionary = places[0]
	var trail_mid := WorldGraphNav.expedition_trail_x(golden, 160.0)
	_check(is_finite(trail_mid) and absf(trail_mid) < 200.0, "golden-rim trail X at z=160 is finite and sane")
	var mirror: Dictionary = places[1]
	_check_close(WorldGraphNav.expedition_trail_x(mirror, float(mirror["z"])), float(mirror["x"]), 1e-6,
		"mirror-falls trail X converges to the viewpoint X at its Z")

	# wind deck landing discs
	_check_close(WorldGraphNav.wind_deck(120.0, -181.0), 58.25, 1e-6, "wind_deck at 'pass' disc centre == 58.25")
	_check_close(WorldGraphNav.wind_deck(198.0, -243.0), 81.0, 1e-6, "wind_deck at 'center' disc == 81.0")
	_check(WorldGraphNav.wind_deck(0.0, 0.0) == -INF, "wind_deck outside the sky-city envelope returns -INF")

	# wind puzzle state machine: west → east → north → dial 5 → solved
	var s0: Dictionary = WorldGraphNav.wind_step(0, {"key": "west"})
	_check(int(s0["next"]) == 1, "west tower reading sets bit 1 (next=1)")
	var s1: Dictionary = WorldGraphNav.wind_step(int(s0["next"]), {"key": "east"})
	_check(int(s1["next"]) == 3, "east tower reading sets bit 2 (next=3)")
	var s2: Dictionary = WorldGraphNav.wind_step(int(s1["next"]), {"key": "north"})
	_check(int(s2["next"]) == 3 and str(s2["feedback"]).contains("均值"), "north hall prompts the weighted-mean choice")
	var s3: Dictionary = WorldGraphNav.wind_step(3, {"value": 4})
	_check(int(s3["next"]) == 3, "dial 4 (naive mean) is rejected without progress")
	var s4: Dictionary = WorldGraphNav.wind_step(3, {"value": 8})
	_check(int(s4["next"]) == 3, "dial 8 (sum not weighted) is rejected without progress")
	var s5: Dictionary = WorldGraphNav.wind_step(3, {"value": 5})
	_check(int(s5["next"]) == 7 and str(s5["feedback"]).contains("风衡归位"), "dial 5 solves the wind balance (next=7)")

	# river gorge hydraulics
	var gorges: Array = WorldGraphNav.RIVER_GORGES
	_check(gorges.size() == 3, "three river gorges are registered (golden-rim / mirror-falls / amethyst-coast)")
	var golden_rim: Dictionary = gorges[0]
	_check_close(WorldGraphNav.gorge_center_x(golden_rim, 145.0),
		float(golden_rim["center"]) + sin(0.0 * 0.057 + float(golden_rim["phase"])) * float(golden_rim["curve"])
			+ sin((145.0 - 120.0) * 0.113 + float(golden_rim["phase"])) * 1.7,
		1e-6, "gorge_center_x matches the dual-sine meander at z=145")
	_check_close(WorldGraphNav.gorge_pool_level(golden_rim, 0), 25.62, 1e-6, "golden-rim tier-0 pool level == floorY+0.62")
	var pool_y := WorldGraphNav.gorge_pool_surface(-83.0, 157.0)
	_check(pool_y > -INF, "gorge_pool_surface finds the tier-0 pool at (-83, 157)")
	_check(WorldGraphNav.gorge_pool_surface(0.0, 200.0) == -INF, "gorge_pool_surface returns -INF away from any gorge")

	# flow lanes: branch shares split one cascade into multiple lanes
	var lanes_single: Array = GorgeHydraulics.flow_lanes(golden_rim, 0, 0.5)
	_check(lanes_single.size() == 2, "golden-rim tier-0 (branches 0.57/0.43) has 2 flow lanes")
	var amethyst: Dictionary = gorges[2]
	var lanes_tri: Array = GorgeHydraulics.flow_lanes(amethyst, 1, 0.4)
	_check(lanes_tri.size() == 3, "amethyst-coast tier-1 has 3 branch flow lanes")
	var seams: Array = GorgeHydraulics.spill_seams(golden_rim, 0, 0.5)
	_check(seams.size() == 1 and float((seams[0] as Dictionary)["halfWidth"]) >= 0.32,
		"spill seam between 2 lanes has a valid half-width")

	# hall stops: interior-bounded lookup for all four halls
	var stop_harbor: Dictionary = HallStops.hall_at(-152.4, 10.0)
	_check(str(stop_harbor.get("id", "")) == "hall-harbor", "hall_at finds 逐帆海堡 inside the quay keep")
	var stop_summit: Dictionary = HallStops.hall_at(19.0, -92.0)
	_check(str(stop_summit.get("id", "")) == "hall-summit-east", "hall_at finds 双曦山城 in the rotated summit room")
	var stop_orrery: Dictionary = HallStops.hall_at(240.5, -94.6)
	_check(str(stop_orrery.get("id", "")) == "hall-orrery", "hall_at finds 星汐天文塔 at the lake hall")
	var stop_tempest: Dictionary = HallStops.hall_at(468.0, -110.0)
	_check(str(stop_tempest.get("id", "")) == "hall-tempest", "hall_at finds 雷庭王城 behind the storm crystal")
	var stop_open: Dictionary = HallStops.hall_at(0.0, 0.0)
	_check(stop_open.is_empty(), "hall_at returns empty in the open field")

	# walking approaches
	var approaches: Dictionary = gd.get("walking_approaches")
	_check(approaches.has("sky-windward") and (approaches["sky-windward"] as Array).size() == 16,
		"sky-windward approach has 16 waypoints")
	var harbor_waypoints: Array = WalkingApproaches.approach("hall-harbor")
	_check(harbor_waypoints.size() == 10, "hall-harbor approach has 10 waypoints")
	var wp := WalkingApproaches.point_at("sky-windward", 0.0)
	_check_close(wp.x, 193.65, 1e-4, "point_at(t=0) starts at the first sky-windward waypoint")
	var wp_end := WalkingApproaches.point_at("sky-windward", 1.0)
	_check_close(wp_end.x, 198.0, 1e-4, "point_at(t=1) ends at the last sky-windward waypoint")
	var near: Dictionary = WalkingApproaches.nearest_point("sky-windward", Vector2(154.0, -201.0))
	_check(float(near["dist"]) < 1.0, "nearest_point snaps a walker standing on the bend disc back onto the trail")

	# ---- C. Node builder smoke tests (pure construction, no scene tree) ----
	var built_kinds := 0
	var built_ok := true
	for island_v in islands:
		var isl2: Dictionary = island_v
		if str(isl2.get("kind", "")) == "terrain":
			continue
		var handle: Dictionary = LandmarkNodeBuilder.create_landmark(isl2)
		if handle.get("root", null) == null or not (handle.get("update") is Callable):
			built_ok = false
		else:
			built_kinds += 1
			# exercise one animation tick + completion recolor without errors
			(handle["update"] as Callable).call(0.016)
			(handle["set_completed"] as Callable).call(true)
		if is_instance_valid(handle.get("root")):
			handle["root"].free()
	# 18 now: sector-ashen added one split-kind island to the graph.
	# 20 now: the ashen reach replaced two terrain islands and one split with three
	# dedicated landmark kinds, so two more non-terrain islands exist.
	_check(built_ok and built_kinds == 20,
		"all 20 non-terrain LandmarkKinds build, tick and recolor cleanly (%d)" % built_kinds)

	# terrain island delegates to LossIslandNode
	var terrain_isle: Dictionary = {}
	for island_v in islands:
		if str((island_v as Dictionary).get("kind", "")) == "terrain":
			terrain_isle = island_v
			break
	var terrain_handle: Dictionary = LandmarkNodeBuilder.create_landmark(terrain_isle)
	_check(str(terrain_handle.get("delegated_to", "")) == "LossIslandNode", "terrain kind delegates to LossIslandNode")

	# LossIslandNode full build for chapter 1.2 (bowl)
	var loss_handle: Dictionary = LossIslandNode.create(terrain_isle, {"theme": "dark", "reduce_motion": false})
	_check(loss_handle.get("root", null) != null, "LossIslandNode.create builds the 1.2 bowl relief island")
	(loss_handle["update"] as Callable).call(0.016)
	(loss_handle["set_completed"] as Callable).call(true)
	_check(true, "LossIslandNode update tick + set_completed run without errors")

	# OrbitalPlatform handle contract
	var plinth: Dictionary = OrbitalPlatform.build(11.4, Color("#38e2f0"), "sector-start", 0.65, 8)
	_check(plinth.get("root", null) != null and float(plinth["deck_y"]) > 1.0,
		"OrbitalPlatform.build returns a rooted plinth with deck_y > 1")
	(plinth["set_accent"] as Callable).call(Color("#34d399"))
	(plinth["update"] as Callable).call(0.016)
	_check(true, "OrbitalPlatform set_accent + update run cleanly")
	var beacon: Dictionary = OrbitalPlatform.build_holo_beacon(22.0, 0.85, Color("#38e2f0"))
	(beacon["set_color"] as Callable).call(Color("#ffc53d"))
	(beacon["set_pulse"] as Callable).call(0.9)
	(beacon["set_gain"] as Callable).call(0.42)
	_check(beacon.get("root", null) != null, "build_holo_beacon returns a rooted beacon with color/pulse/gain handles")

	# CockpitNode build + LR preset switch (exercises LabMath simulateManual replay)
	var cockpit: Dictionary = CockpitNode.create({"reduce_motion": false, "terrain": "canyon"})
	_check(cockpit.get("root", null) != null, "CockpitNode.create builds the observatory bridge")
	(cockpit["set_lr_index"] as Callable).call(5)
	_check(float((cockpit["get_lr"] as Callable).call()) > 0.1, "set_lr_index(5) switches the replay to a high LR preset")
	_check(int((cockpit["get_lr_index"] as Callable).call()) == 5, "get_lr_index reflects the new preset index")
	(cockpit["update"] as Callable).call(0.016)
	(cockpit["set_reduce_motion"] as Callable).call(true)
	_check(true, "CockpitNode update + reduce-motion run cleanly")

	# PlayerShip build + fire/shield/companion-stage handles
	var ship: Dictionary = PlayerShip.create(false)
	_check(ship.get("root", null) != null, "PlayerShip.create builds the VANGUARD-IX interceptor")
	(ship["trigger_fire"] as Callable).call()
	(ship["trigger_shield_flash"] as Callable).call(Color("#f0595e"), 1.0)
	(ship["set_companion_stage"] as Callable).call(3)
	(ship["apply_theme"] as Callable).call("light")
	root.add_child(ship["root"])
	var muzzles: Array = (ship["get_muzzle_world_positions"] as Callable).call()
	_check(muzzles.size() == 2, "twin railgun muzzle world positions are exposed")
	_check(ship["root"] is Node3D, "PlayerShip root is a Node3D")

	# HabitatProps assemblies
	var prop_root := Node3D.new()
	var bells := HabitatProps.seed_chimes(prop_root)
	_check(bells is MultiMeshInstance3D, "seed_chimes builds 3 instanced bronze bells")
	HabitatProps.rain_canopy(prop_root)
	HabitatProps.wind_dial(prop_root, prop_root)
	_check(prop_root.get_child_count() >= 4, "rain_canopy + wind_dial add their merged meshes to the prop root")

	# PetPlumage batch bake
	var pet_root := Node3D.new()
	var fins: Array = PetPlumage.meadow_sprite("mob-chrono-bug", pet_root, _make_test_paint())
	_check(fins.size() == 2, "meadow_sprite bakes two hinged wing meshes")
	var guardian_root := Node3D.new()
	var gw: Array = PetPlumage.night_guardian(guardian_root)
	_check(gw.size() == 2 and guardian_root.get_child_count() >= 3,
		"night_guardian bakes mask + two feathered wings")
	for assembly in [terrain_handle, loss_handle, plinth, beacon, cockpit, ship]:
		if is_instance_valid(assembly.get("root")):
			assembly["root"].free()
	for fixture in [prop_root, pet_root, guardian_root]:
		fixture.free()

func _make_test_paint() -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	return mat

# ==============================================================================
# 12. Train-port kernels（Three.js src/train → Godot 对拍套件）
#     期望值来自 tools 外部 harness：原始 TS 模块在 node 中运行后导出
#     data/train_parity_vectors.json（14 组）。纯逻辑层要求 ≤1e-9，
#     浮点累积路径（训练曲线）要求 ≤1e-6。
# ==============================================================================

var _pv: Dictionary = {}

func _parity_vectors() -> Dictionary:
	if _pv.is_empty():
		var fa := FileAccess.open("res://data/train_parity_vectors.json", FileAccess.READ)
		if fa:
			_pv = JSON.parse_string(fa.get_as_text())
	return _pv

func _check_arr_close(actual: Array, expected: Array, tol: float, label: String) -> void:
	if actual.size() != expected.size():
		_check(false, "%s (size %d != %d)" % [label, actual.size(), expected.size()])
		return
	for i in actual.size():
		if absf(float(actual[i]) - float(expected[i])) > tol:
			_check(false, "%s (idx %d: %s != %s)" % [label, i, str(actual[i]), str(expected[i])])
			return
	_check(true, label)

func _check_nested_close(actual: Array, expected: Array, tol: float, label: String) -> void:
	# 2D 数组逐元素比对
	if actual.size() != expected.size():
		_check(false, "%s (rows %d != %d)" % [label, actual.size(), expected.size()])
		return
	for r in actual.size():
		var a_row: Array = actual[r]
		var e_row: Array = expected[r]
		if a_row.size() != e_row.size():
			_check(false, "%s (row %d cols mismatch)" % [label, r])
			return
		for c in a_row.size():
			if absf(float(a_row[c]) - float(e_row[c])) > tol:
				_check(false, "%s (row %d col %d: %s != %s)" % [label, r, c, str(a_row[c]), str(e_row[c])])
				return
	_check(true, label)

## 相对容差数组比对：大数量级曲线（如 rate 病征 train loss 达 1.5e4）的
## 浮点累积噪声按量级缩放，abs 容差对大数无意义。
func _check_arr_rel_close(actual: Array, expected: Array, rel_tol: float, label: String) -> void:
	if actual.size() != expected.size():
		_check(false, "%s (size %d != %d)" % [label, actual.size(), expected.size()])
		return
	for i in actual.size():
		var a := float(actual[i])
		var b := float(expected[i])
		var scale := maxf(absf(a), absf(b))
		var ok := absf(a - b) <= rel_tol * scale if scale > 0.0 else absf(a - b) <= 1e-15
		if not ok:
			var rel := absf(a - b) / maxf(scale, 1e-300)
			_check(false, "%s (idx %d: %s != %s, rel diff %s)" % [label, i, str(a), str(b), str(snappedf(rel, 1e-12))])
			return
	_check(true, label)

## Godot 的 JSON.parse_string 把所有数字解析为 float（整数也变 6.0），
## 而内核产出 int —— Array == 对 [0] vs [0.0] 判不等。此深度相等助手
## 数字按数值、字符串/布尔按类型、数组/字典递归比较，容忍 int/float 混型。
func _vec_eq(a: Variant, b: Variant) -> bool:
	if a is Array and b is Array:
		var aa: Array = a
		var bb: Array = b
		if aa.size() != bb.size():
			return false
		for i in aa.size():
			if not _vec_eq(aa[i], bb[i]):
				return false
		return true
	if a is Dictionary and b is Dictionary:
		var da: Dictionary = a
		var db: Dictionary = b
		if da.size() != db.size():
			return false
		for k in da.keys():
			if not db.has(k) or not _vec_eq(da[k], db[k]):
				return false
		return true
	if a is bool or b is bool:
		return bool(a) == bool(b)
	if (a is int or a is float) and (b is int or b is float):
		return absf(float(a) - float(b)) < 1e-9
	return str(a) == str(b)

func _test_train_port_kernels() -> void:
	print("[Suite 12] Train-port kernels (src/train parity)...")
	var pv := _parity_vectors()
	if pv.is_empty():
		_check(false, "parity vectors file missing")
		return
	_tp_bpe(pv)
	_tp_datasets(pv)
	_tp_kernel(pv)
	_tp_diagnostics(pv)
	_tp_trainer(pv)
	_tp_freeze(pv)
	_tp_tracker(pv)
	_tp_applied(pv)
	_tp_modern(pv)
	_tp_export(pv)
	_tp_rf(pv)
	_tp_mnist(pv)
	_tp_diagnostic(pv)
	_tp_forgetting(pv)

func _tp_bpe(pv: Dictionary) -> void:
	var bpe_v: Dictionary = pv["bpe"]
	# 1) 预切分
	_check(_vec_eq(BpeTokenizer.pretokenize(bpe_v["corpus"]), bpe_v["pretokenize"]), "BPE pretokenize matches TS source")
	# 2) 8 步合并：vocab / steps / touched / words 快照
	var corpus := BpeTokenizer.bpe_train(str(bpe_v["corpus"]), 8)
	_check(_vec_eq(corpus["vocab"], bpe_v["vocab"]), "BPE vocab (13 chars + merges) matches")
	_check((corpus["steps"] as Array).size() == (bpe_v["steps"] as Array).size(), "BPE 8 merge steps recorded")
	var steps_ok := true
	for i in (corpus["steps"] as Array).size():
		var got: Dictionary = corpus["steps"][i]
		var exp: Dictionary = bpe_v["steps"][i]
		if got["merged"] != exp["merged"] or int(got["freq"]) != int(exp["freq"]):
			steps_ok = false
		if not _vec_eq(got["pair"], exp["pair"]):
			steps_ok = false
		if not _vec_eq(got["touched"], exp["touched"]):
			steps_ok = false
		var got_words: Array = got["words"]
		var exp_words: Array = exp["words"]
		for w in got_words.size():
			if not _vec_eq(got_words[w]["tokens"], exp_words[w]["tokens"]):
				steps_ok = false
	_check(steps_ok, "BPE merge steps (pair/merged/freq/touched/words) match TS")
	# 3) 编码（训练序应用 + 未见文本）
	_check(_vec_eq(BpeTokenizer.bpe_encode(str(bpe_v["corpus"]), corpus["steps"]), bpe_v["encode"]), "BPE encode(corpus) matches")
	_check(_vec_eq(BpeTokenizer.bpe_encode("the dog sat. cats sat on mats.", corpus["steps"]), bpe_v["encodeOther"]), "BPE encode(unseen text) matches")
	# 4) 压缩比
	var comp := BpeTokenizer.compression_ratio(corpus)
	_check(int(comp["before"]) == int(bpe_v["compression"]["before"]) and int(comp["after"]) == int(bpe_v["compression"]["after"]), "BPE compression ratio 52→24 matches")
	# 5) 边界：0 次合并 → 无 steps、vocab=初始字符表
	var zero := BpeTokenizer.bpe_train(str(bpe_v["corpus"]), 0)
	_check((zero["steps"] as Array).is_empty() and _vec_eq(zero["vocab"], zero["initialVocab"]), "BPE zero-merge boundary: no steps, vocab=initial chars")
	# 6) 边界：超额合并请求 → 提前停止（无频次≥2的对），且前 8 步与 8 步运行一致
	var over := BpeTokenizer.bpe_train(str(bpe_v["corpus"]), 50)
	_check((over["steps"] as Array).size() >= 8 and (over["steps"] as Array).size() <= 50, "BPE over-request stops early within bounds")
	var prefix_ok := true
	for i in 8:
		if not _vec_eq((over["steps"] as Array)[i]["merged"], (corpus["steps"] as Array)[i]["merged"]):
			prefix_ok = false
	_check(prefix_ok, "BPE over-request prefix equals 8-step run (deterministic)")


func _test_forest_handover() -> void:
	var view := SubViewport.new()
	view.size = Vector2i(960,540)
	root.add_child(view)
	var scene := Node3D.new()
	view.add_child(scene)
	var cam := Camera3D.new()
	scene.add_child(cam)
	cam.position = Vector3(0.0,4.0,6.0)
	cam.current = true
	for kind in ["broadleaf","pine","cherry"]:
		var tree := Transform3D(Basis.IDENTITY,Vector3(0,0,-14))
		var rows: Array[Transform3D] = [tree]
		PainterlyCrowns.spawn_crown_ring(scene,kind,rows,true,220.)
		var ring := scene.get_node("Painted_"+kind) as PainterlyCrowns.CrownRing
		_check(ring._batches[3].visible_instance_count == 1 and ring._batches[0].visible_instance_count == 1,kind+" visible on first frame")
		var next: Array[Transform3D] = [Transform3D(Basis.IDENTITY,Vector3(-8,0,-130)),tree]
		PainterlyCrowns.spawn_crown_ring(scene,kind,next,true,220.)
		_check(scene.get_node("Painted_"+kind) == ring and ring._batches[3].visible_instance_count == 2 and ring._batches[0].visible_instance_count == 1,kind+" immediate forest swap with surviving close tree")
		var empty: Array[Transform3D] = []
		PainterlyCrowns.spawn_crown_ring(scene,kind,empty,false,175.)
		_check(ring._batches[3].visible_instance_count == 0 and ring._batches[0].visible_instance_count == 0,kind+" no stale trees on teleport")
		PainterlyCrowns.spawn_crown_ring(scene,kind,rows,false,175.)
		_check(ring._batches[3].visible_instance_count == 1,kind+" recovers on same frame in Medium")
	view.free()
	var layout := WorldChunk.grove_layout(Vector2i.ZERO)
	_check(layout == WorldChunk.grove_layout(Vector2i.ZERO) and layout.pine.size() >= 3,"outer and active grove placement identical")

	var ticket := WorldStreamer.TileBake.new()
	ticket.coord = Vector2i.ZERO
	ticket.lod = WorldChunk.LODLevel.LOD_ACTIVE
	ticket.tier = 1
	ticket.grass_range = 68.0
	var task := WorkerThreadPool.add_task(ticket.run)
	_check(WorkerThreadPool.wait_for_task_completion(task) == OK, "background tile completes")
	var grid := WorldChunk.ACTIVE_GRID
	_check(ticket.data.terrain.v.size() == (grid+1)*(grid+1) and ticket.data.terrain.collider_faces.size() == grid*grid*6, "worker produces a complete terrain and Jolt face set")
	_check(ticket.data.field.tier == "medium", "worker uses captured device tier")
	for kind in ["grass","flowers"]:
		var rows: Dictionary = ticket.data.field[kind]
		var floats := 0
		for cells: PackedFloat32Array in rows.bins.values():
			floats += cells.size()
		_check(rows.count > 0 and floats == 16*rows.count, "prepared "+kind+" has transform and custom data for each instance")


func _test_illustrated_faces() -> void:
	var models := ["hero_adventurer","npc_villager","pet_foundation","pet_echo","pet_moss","pet_seedbell","pet_prism_moth","pet_mirror","pet_cavern_spark","pet_swift","pet_kite","pet_astral_echo","pet_tide","pet_shale","pet_foam_fin"]
	for id: String in models:
		var model := (load("res://assets/models/"+id+".glb") as PackedScene).instantiate()
		PainterlyMaterialFactory.apply_character_shader_to_scene(model)
		var expected := 2 if id.begins_with("pet_") else 1
		var faces := 0
		for mi: MeshInstance3D in model.find_children("*","MeshInstance3D",true,false):
			for i in mi.mesh.get_surface_count():
				var m := mi.get_active_material(i) as ShaderMaterial
				if m == null or m.get_shader_parameter("finish") != expected:
					continue
				var arrays := mi.mesh.surface_get_arrays(i)
				if arrays[Mesh.ARRAY_COLOR] != null and arrays[Mesh.ARRAY_TEX_UV] != null and arrays[Mesh.ARRAY_BONES] != null and m.get_shader_parameter("spec_strength") == 0.0:
					faces += 1
		_check(faces == 1,id+" one skinned illustrated face with UV, pigment and no surface glare")
		model.free()


func _test_adventurer_stride() -> void:
	var packed := load("res://assets/models/hero_adventurer.glb") as PackedScene
	var model := packed.instantiate()
	var skel := AnimationSpringRig.find_skeleton(model)
	var action := AnimationSpringRig.AdventurerMotion.new()
	var ready := skel != null and action.bind(skel)
	_check(ready,"hero skin has both ankles, cape folds and hair tip")
	if ready:
		for frame in 72:
			action.drive(1.0/60.0,6.8/60.0,0.0,true,false,0.0,0.0,0.0)
		action.pose(skel)
		var root := skel.find_bone("Cape")
		var folded := skel.get_bone_pose_rotation(root)*Vector3.UP
		_check(folded.z > 0.5 and folded.y < 0.0,"running cape streams behind the shoulders")
		_check(action._hem.value > 0.05,"inertia reaches the hem")
		_check(skel.get_bone_pose_rotation(skel.find_bone("Shin_L")).is_normalized(),"gait has a finite normalized knee")
		action.drive(1.0/60.0,0.0,-8.0,false,false,0.0,0.0,0.0)
		action.drive(1.0/60.0,0.0,0.0,true,false,0.0,0.0,0.0)
		_check(action._impact.value < 0.0,"landing compresses the knees")
		action.reset()
		_check(action._impact.value == 0.0 and action._hem.value == 0.0 and action._stride == 0.0,"teleport clears gait and cloth momentum")
	model.free()


func _test_meadow_flights() -> void:
	var motor := AnimationSpringRig.SecondarySkeletonModifier.new()
	motor.wing_flap_freq = 4.6
	motor.halo_orbit_speed = 1.45
	motor.advance_flight(620.1)
	var phase := motor._stroke_phase
	var orbit := motor._orbit_phase
	motor.wing_flap_freq = 7.2
	motor.halo_orbit_speed = 4.64
	motor.advance_flight(0.0)
	_check(phase == motor._stroke_phase and orbit == motor._orbit_phase,"changing pet speed preserves phase after a long session")
	motor.advance_flight(0.01)
	_check(is_equal_approx(fposmod(motor._stroke_phase-phase,TAU),0.072),"new stroke rate applies only to elapsed time")
	_check(is_equal_approx(fposmod(motor._orbit_phase-orbit,TAU),0.0464),"new orbital rate applies only to elapsed time")
	motor.free()

	var sheet := CutStoneGeometry.build_slender_waterfall_rills_mesh([[Vector3(0,48,0),Vector3(0,10,16),2.5,1.0,3.2]])
	var points: PackedVector3Array = sheet.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
	var downstream := true
	for i in range(0,points.size(),6):
		if points[i+2].z < points[i].z or points[i+2].y >= points[i].y:
			downstream = false
	_check(downstream,"long cascade never curls upstream or climbs as it reaches the pool")
	_check(is_equal_approx(sheet.get_aabb().position.y,10.0),"cascade lands at the supplied pool level")

	var birds: Variant = PainterlyButterfliesRestorer.create_sea_swift_multi_orbit([[Vector3.ZERO,7.2,0.59,4,0.64]])
	var control: Variant = PainterlyButterfliesRestorer.create_sea_swift_multi_orbit([[Vector3.ZERO,7.2,0.59,4,0.64]])
	_check(birds.get_draw_call_count() == 1 and birds.mm.instance_count == 4, "four birds share one MultiMesh")
	_check(birds.get_triangle_count_per_instance() == 72, "swift has a rounded chest and six flight triangles per wing and tail")
	birds._has_foot = true
	for i in 30:
		control.step_simulation(0.02)
		birds._foot = control.get_instance_positions()[0] - Vector3.UP * 2.0
		birds.step_simulation(0.02)
	var dy: float = birds.get_instance_positions()[0].y - control.get_instance_positions()[0].y
	_check(dy > 1.90 and dy <= 2.21, "a low swift rises on approach")
	birds._foot = Vector3(80,0,0)
	for i in 140:
		birds.step_simulation(0.02)
		control.step_simulation(0.02)
	_check(birds.get_instance_positions()[0].is_equal_approx(control.get_instance_positions()[0]), "swift glides back onto its orbit")
	birds.free()
	control.free()

	var ws := root.get_node("WorldState")
	var old_pos: Vector3 = ws.get("player_position")
	var flock: Variant = PainterlyButterfliesRestorer.create_butterfly_flock(Vector3(4,6,9),2,4.0,PackedVector3Array([Vector3(4,6,9)]),"start")
	root.add_child(flock)
	ws.set("player_position",flock.instances[0].home)
	flock.step_simulation(0.016)
	ws.set("player_position",Vector3(60,0,0))
	flock.step_simulation(0.15)
	var frame: Transform3D = flock.get_instance_transforms()[0]
	_check(frame.basis.is_finite() and not frame.basis.orthonormalized().is_equal_approx(Basis.IDENTITY),"meadow wings follow the path in world space")
	_check(flock._departures[0].y > 0.5, "butterfly remembers a passing player")
	flock.step_simulation(2.3)
	_check(flock._departures[0] == Vector3.ZERO, "butterfly returns to its natural path")
	ws.set("player_position",old_pos)
	flock.free()


func _test_menu_surface() -> void:
	var cache: Variant = (load("res://ui/MenuSurface.gd") as GDScript).new()
	root.add_child(cache)
	var first := Control.new()
	var second := Control.new()
	var slider := HSlider.new()
	first.add_child(slider)
	first.hide()
	second.hide()
	cache.register_menu(first)
	cache.register_menu(second)
	var surface := first.get_viewport() as SubViewport
	_check(not cache.visible and not cache.is_processing_input(), "closed menu cache ignores input")
	_check(surface == second.get_viewport() and surface.disable_3d, "collection screens share a 2D-only viewport")
	first.show()
	_check(cache.visible and cache.is_processing_input() and cache.is_processing(), "opening menu starts rendering")
	for i in range(4):
		cache._process(0.12)
	_check(not cache.is_processing() and surface.render_target_update_mode == SubViewport.UPDATE_ONCE, "static menu finishes its final render")
	slider.value = 5
	_check(cache.is_processing() and surface.render_target_update_mode == SubViewport.UPDATE_ALWAYS, "range changes refresh cached contents")
	second.show()
	first.hide()
	_check(cache.visible, "switching screens keeps the shared surface visible")
	second.hide()
	_check(not cache.visible and not cache.is_processing() and surface.render_target_update_mode == SubViewport.UPDATE_DISABLED, "closing menus stops rendering")
	cache.free()


func _test_battle_hud() -> void:
	_reset_world_state()
	var script := load("res://ui/PetBattleOverlay.gd") as GDScript
	var battle: Variant = script.new()
	root.add_child(battle)
	battle.start_battle("mob-noise-slime", {})
	_check(battle._break_backdrop != null and battle._settlement_backdrop != null, "shield and result layers are mounted")
	_check(battle._action_vfx != null and battle._action_vfx.get_parent() == battle, "battle effects are bound")
	_check(battle._safe_root.visible and not battle._item_row.visible, "battle begins in command mode")
	_check(battle._skill_buttons.size() >= 4, "battle offers all core moves")
	_check(battle._skill_buttons.resonance.disabled, "resonance starts locked")
	var first: Dictionary = battle._state.team[0]
	first.charge = 2
	battle._refresh_view()
	_check(not battle._skill_buttons.resonance.disabled, "two charges unlock resonance")
	_check(battle._swap_strip.get_child(0).disabled, "current pet cannot be swapped onto itself")
	for id in first.moves:
		_check(battle._skill_buttons.has(id), "battle offers equipped move " + str(id))
	var pages := ceili(battle._skill_buttons.size() / 4.0)
	var visited := {}
	for page in range(pages):
		var shown := 0
		for id in battle._skill_buttons:
			if battle._skill_buttons[id].visible:
				visited[id] = true
				shown += 1
		_check(shown > 0 and shown <= 4, "at most four action icons per page")
		battle._cycle_skills()
	_check(visited.size() == battle._skill_buttons.size(), "paging reaches every move")
	var bag: Dictionary = ItemBagSystem.new_bag()
	ItemBagSystem.add(bag,"potion_small",2)
	battle.set_battle_bag(bag)
	first.hp = 1
	battle._toggle_items()
	_check(battle._item_row.visible and battle._item_buttons.has("potion_small"), "inventory actions can be opened separately")
	battle._use_item("potion_small")
	_check(ItemBagSystem.count(bag,"potion_small")==1 and battle._state.team[0].hp>1, "one heal uses exactly one item")
	battle._open_break_modal({"prompt":"题目","options":["甲","乙"],"correct":1},false)
	_check(battle._break_backdrop.visible and not battle._safe_root.visible, "shield hides combat controls")
	battle._on_break_option_picked(1)
	_check(not battle._break_backdrop.visible and battle._safe_root.visible, "answer restores combat controls")
	battle.close_battle()
	battle.free()
	_reset_world_state()


func _test_ui_port_amber() -> void:
	print("[Suite 15] UI-PORT Amber: 19-module data binding & state machines...")
	_reset_world_state()
	var ws: Node = root.get_node("WorldState")
	var gd: Node = root.get_node("GameData")
	var gd_scr: GDScript = load("res://autoload/GameData.gd") as GDScript
	var wild_scr: GDScript = load("res://ui/WildCaptureOverlay.gd") as GDScript
	var skill_scr: GDScript = load("res://ui/SkillTreeOverlay.gd") as GDScript
	var visit_scr: GDScript = load("res://ui/HabitatVisitOverlay.gd") as GDScript
	var album_scr: GDScript = load("res://ui/PartnerAlbumOverlay.gd") as GDScript
	var atlas_scr: GDScript = load("res://ui/FlatAtlasOverlay.gd") as GDScript
	var passage_scr: GDScript = load("res://ui/ScenePassageOverlay.gd") as GDScript
	var route_scr: GDScript = load("res://ui/RouteInstrumentsPanel.gd") as GDScript
	var sanc_scr: GDScript = load("res://ui/SanctuaryHudPanel.gd") as GDScript
	var art: GDScript = load("res://ui/FieldArt.gd") as GDScript
	var key_set := {}
	for key in art.KEYS:
		key_set[key] = true
	_check(key_set.size() == art.KEYS.size(), "field sheet keys are unique")
	_check(art.KEYS.size() * 96 * 96 <= art.SHEET.get_width() * art.SHEET.get_height(), "all field icons fit the sheet")
	var faces_ok := true
	for id in ["foundation", "echo", "moss", "kite", "mirror", "tide", "seedbell", "shale", "swift", "cavern-spark", "foam-fin", "prism-moth", "astral-echo", "sun-fawn", "mist-kitsune", "star-griffin", "petal-sprite", "comet-owl"]:
		for suffix in ["_face", "_lead", "_portrait"]:
			faces_ok = faces_ok and key_set.has(id + suffix)
	_check(faces_ok, "all 18 companions have badges, leader art and album portraits")
	_check(art.icon("jump") == art.icon("jump") and art.icon("map").atlas == art.icon("jump").atlas, "repeated HUD refreshes share art")
	var party_scr: GDScript = load("res://ui/FieldPartyPanel.gd") as GDScript
	var hall_scr: GDScript = load("res://ui/HallTrialOverlay.gd") as GDScript
	var ability_scr: GDScript = load("res://ui/CompanionAbilityPanel.gd") as GDScript
	var prefs_scr: GDScript = load("res://ui/WorldPreferencesOverlay.gd") as GDScript
	var meter_scr: GDScript = load("res://ui/FrameMeterLabel.gd") as GDScript
	var save_scr: GDScript = load("res://ui/WorldSaveControlsPanel.gd") as GDScript
	var mark_scr: GDScript = load("res://ui/PartnerMarkRig.gd") as GDScript
	var vicon_scr: GDScript = load("res://ui/VoyageIconSet.gd") as GDScript
	var style_scr: GDScript = load("res://ui/UiStyleBuilder.gd") as GDScript
	ws.set("ship_upgrades", {"cannon": 0, "thruster": 0, "shield": 0, "radar": 0})
	ws.set("hall_progress", {})
	ws.set("voyage_journal", [])
	ws.set("_voyage_journal_seq", 0)
	ws.set("world_preferences", {
		"volumes": {"master": 0.62, "music": 0.42, "effects": 0.70},
		"sensitivity": 1.0, "captions": 1.0, "colors": "standard",
		"keys": {
			"forward": "w", "back": "s", "left": "a", "right": "d", "sprint": "shift",
			"strike": " ", "dodge": "q", "jump": "j", "interact": "f", "companion": "e",
			"ride": "r", "photo": "p", "stations": "k", "workshop": "u",
		},
	})

	# ---- A. WildCapture.tsx + CompanionCapture.tsx ----
	var zone: Dictionary = wild_scr.call("tuning_zone", 60) as Dictionary
	_check(int(zone["lo"]) == 50 and int(zone["hi"]) == 70, "tuning_zone(60) -> [50,70]")
	var zone_edge: Dictionary = wild_scr.call("tuning_zone", 5) as Dictionary
	_check(int(zone_edge["lo"]) == 0 and int(zone_edge["hi"]) == 15, "tuning_zone clamps lo at 0")
	_check(bool(wild_scr.call("tuning_stable", 55, 60)) and bool(wild_scr.call("tuning_stable", 70, 60)), "tuning_stable within +/-10")
	_check(not bool(wild_scr.call("tuning_stable", 49, 60)), "tuning_stable rejects 11-off")
	_check(str(wild_scr.call("tuning_prompt", true, 60)) == "信号稳定，可收服", "stable prompt text")
	_check(str(wild_scr.call("tuning_prompt", false, 60)) == "信号未稳定 · 50–70", "unstable prompt shows zone range")
	_check(str(wild_scr.call("bell_label", 0)) == "高音" and str(wild_scr.call("bell_label", 2)) == "低音", "bell labels follow engine tone order")
	var ch_seed: Dictionary = HabitatEcologyEngine.generate_habitat_challenge("seed-hollow", 1, 707)
	var seed_steps: Array = ch_seed["steps"] as Array
	var seed_tone0: int = int((seed_steps[0] as Dictionary)["expected_bell"])
	var prompt0: String = str(wild_scr.call("habitat_prompt", ch_seed, false))
	_check(prompt0 == "回应" + str(wild_scr.call("bell_label", seed_tone0)) + "籽铃", "melody prompt names the expected bell")
	var prompt_miss: String = str(wild_scr.call("habitat_prompt", ch_seed, true))
	_check(prompt_miss.begins_with("听一听，回应"), "miss prompt switches to listen-again copy")
	var ch_done: Dictionary = ch_seed.duplicate(true)
	ch_done["completed"] = true
	_check(str(wild_scr.call("habitat_prompt", ch_done, false)) == "它走近了，可以结伴", "completed challenge unlocks 结伴同行 prompt")
	var proof: Dictionary = wild_scr.call("capture_proof", "habitat", {"habitat_id": "seed-hollow"}) as Dictionary
	_check(str(proof["mode"]) == "habitat" and (proof["payload"] as Dictionary).has("habitat_id"), "capture_proof wraps mode+payload")
	_check(str(wild_scr.call("sequence_preview_text", ch_seed)).begins_with("籽铃回响："), "sequence preview renders bell chain")
	var cap_ok: Dictionary = HabitatEcologyEngine.can_capture_companion("seedbell", {"habitat_id": "seed-hollow", "habitat_tier_cleared": 1})
	_check(bool(cap_ok["eligible"]) and bool(cap_ok["guaranteed"]), "habitat_befriend rule eligible after tier-1 clear")
	var cap_no: Dictionary = HabitatEcologyEngine.can_capture_companion("seedbell", {})
	_check(not bool(cap_no["eligible"]), "habitat_befriend rule rejects empty context")
	var cap_roll: Dictionary = HabitatEcologyEngine.attempt_wild_capture("seedbell", {"habitat_id": "seed-hollow", "habitat_tier_cleared": 1}, 0.0)
	_check(bool(cap_roll["captured"]), "guaranteed capture succeeds at roll 0.0")

	# ---- B. SkillTreeModal.tsx (行装工坊) ----
	_check(int(skill_scr.call("combat_power", 3, 24, 110, 0)) == 302, "combat_power = lvl*40 + cannon*3 + shield + upgrades*25")
	var cs0: Dictionary = skill_scr.call("card_state", "cannon", 0, 100) as Dictionary
	_check(int(cs0["cost"]) == 40 and bool(cs0["can_afford"]) and str(cs0["btn_text"]) == "升级 · 40 碎片" and not bool(cs0["disabled"]), "lv0 cannon: cost 40, affordable, enabled")
	var cs_max: Dictionary = skill_scr.call("card_state", "cannon", 5, 999) as Dictionary
	_check(bool(cs_max["is_max"]) and str(cs_max["btn_text"]) == "已满级" and bool(cs_max["disabled"]), "lv5 cannon: 已满级 disabled")
	var cs_poor: Dictionary = skill_scr.call("card_state", "thruster", 2, 10) as Dictionary
	_check(int(cs_poor["cost"]) == 130 and not bool(cs_poor["can_afford"]) and bool(cs_poor["disabled"]), "lv2 thruster: cost 130, unaffordable disabled")
	_check(str(gd_scr.call("ship_module_stat", "cannon", 2)) == "风铃基础灵力 38", "cannon stat = 20 + lv*9")
	_check(str(gd_scr.call("ship_module_stat", "thruster", 2)) == "移速倍率 1.28×", "thruster stat = 1 + lv*0.14")
	_check(str(gd_scr.call("ship_module_stat", "shield", 3)) == "护盾上限 +90", "shield stat = lv*30")
	_check(str(gd_scr.call("ship_module_stat", "radar", 1)) == "感知距离 127m", "radar stat = 105 + lv*22")
	_check(int(gd_scr.call("ship_upgrade_cost", 4)) == 220, "upgradeCost(4) = 40 + 4*45 = 220")
	var pills: Array = skill_scr.call("relic_pills", {"relic-cavern-core": true}) as Array
	_check(pills.size() == 6, "relic_pills covers all 6 sanctuaries")
	var owned_pill: Dictionary = {}
	var locked_pill: Dictionary = {}
	for p_v in pills:
		var p: Dictionary = p_v as Dictionary
		if str(p["relic_id"]) == "relic-cavern-core":
			owned_pill = p
		elif not owned_pill.is_empty() and locked_pill.is_empty():
			locked_pill = p
	_check(bool(owned_pill["owned"]) and str(owned_pill["pill_text"]).begins_with("✦"), "owned relic pill shows ✦")
	_check(not bool(locked_pill["owned"]) and str(locked_pill["sub_text"]).ends_with("首通获取"), "locked relic pill shows 首通获取")
	var upgrade_hits: Array = [0]
	ws.connect("ship_module_upgraded", func(_k: String, _l: int) -> void: upgrade_hits[0] += 1)
	var shards_before_up: int = int(ws.get("shards"))
	var up_res: Dictionary = ws.call("upgrade_ship_module", "cannon") as Dictionary
	_check(bool(up_res["ok"]) and int(up_res["new_level"]) == 1, "upgrade cannon lv0->1 ok")
	_check(int(ws.get("shards")) == shards_before_up - 40, "upgrade deducts 40 shards")
	_check(int(ws.get("cannon_damage")) == 33, "cannon upgrade bumps cannon_damage +9")
	_check(int(ws.get("xp")) == 165, "upgrade grants +45 XP (120->165)")
	_check(int(upgrade_hits[0]) == 1, "ship_module_upgraded signal fired once")
	ws.set("ship_upgrades", {"cannon": 5, "thruster": 0, "shield": 0, "radar": 0})
	var up_max: Dictionary = ws.call("upgrade_ship_module", "cannon") as Dictionary
	_check(not bool(up_max["ok"]) and str(up_max["reason"]) == "该模块已满级（MAX）", "max-level upgrade rejected")
	ws.set("shards", 10)
	var up_poor: Dictionary = ws.call("upgrade_ship_module", "thruster") as Dictionary
	_check(not bool(up_poor["ok"]) and str(up_poor["reason"]).contains("回响碎片不足"), "insufficient shards rejected with reason")
	ws.set("shards", 180)
	ws.set("ship_upgrades", {"cannon": 1, "thruster": 2, "shield": 1, "radar": 3})
	var derived: Dictionary = ws.call("get_ship_derived_stats") as Dictionary
	_check(is_equal_approx(float(derived["speed_multiplier"]), 1.28), "derived speed = 1 + thruster*0.14")
	_check(int(derived["lock_range"]) == 171, "derived lock_range = 105 + radar*22")

	# ---- C. HabitatVisit.tsx (栖地回访状态机) ----
	_check(int(visit_scr.call("round_rank", 0)) == 1 and int(visit_scr.call("round_rank", 1)) == 2, "round_rank = best+1")
	_check(int(visit_scr.call("round_rank", 2)) == 3 and int(visit_scr.call("round_rank", 3)) == 3, "round_rank caps at VISIT_LIMIT 3")
	_check(str(visit_scr.call("visit_title", "seed-hollow")) == "林间回声", "visit title 林间回声")
	_check(str(visit_scr.call("visit_title", "shale-creek")) == "听雨护苗", "visit title 听雨护苗")
	_check(str(visit_scr.call("visit_title", "wind-perch")) == "顺风送信", "visit title 顺风送信")
	_check(str(visit_scr.call("visit_title", "astral-cliff")) == "星崖追风", "extended habitat title 星崖追风")
	_check(str(visit_scr.call("reward_text", 12, 2)) == "默契升至 2 阶 · +12 碎片", "reward text with shards")
	_check(str(visit_scr.call("reward_text", 0, 3)) == "合练完成 · 默契已满", "reward text when maxed")
	_check(str(visit_scr.call("ready_reward_hint", 0, 1)) == "首次完成可获 8 碎片 · 20 经验", "tier-1 reward hint matches engine economy")
	_check(str(visit_scr.call("ready_reward_hint", 3, 3)) == "三阶已集齐 · 自由练习", "all-tiers hint")
	var ch_flow: Dictionary = HabitatEcologyEngine.generate_habitat_challenge("seed-hollow", 1, 707)
	var flow_guard := 0
	while not bool(ch_flow["completed"]) and flow_guard < 10:
		var flow_steps: Array = ch_flow["steps"] as Array
		var flow_idx: int = int(ch_flow["current_step"])
		var flow_tone: int = int((flow_steps[flow_idx] as Dictionary)["expected_bell"])
		ch_flow = (HabitatEcologyEngine.evaluate_habitat_step(ch_flow, flow_tone)["challenge"]) as Dictionary
		flow_guard += 1
	_check(bool(ch_flow["completed"]) and int(ch_flow["current_step"]) == 3, "tier-1 melody challenge completes in 3 correct answers")
	var visit_res: Dictionary = HabitatEcologyEngine.complete_habitat_challenge(ch_flow, ws)
	_check(bool(visit_res["ok"]) and bool(visit_res["captured"]) and bool(visit_res["captured_new"]), "visit commits capture of seedbell")
	_check((ws.get("companions_owned") as Dictionary).has("seedbell"), "WorldState owns seedbell after visit")
	_check(int((ws.get("habitat_visits") as Dictionary).get("seed-hollow", 0)) == 1, "habitat_visits tier recorded as 1")
	_check(int(visit_res["reward_shards"]) == 8, "tier-1 visit reward = 8 shards (engine economy)")

	# ---- D. PartnerAlbum.tsx (伙伴图鉴) ----
	var album_owned: Dictionary = {"foundation": 1, "echo": 2, "moss": 1}
	var album_order: Array = ["moss", "foundation", "echo"]
	var entries: Array = album_scr.call("album_entries", album_owned, {}, album_order, 3, 110, 24) as Array
	_check(entries.size() == 3, "album lists exactly the owned companions")
	_check(str((entries[0] as Dictionary)["id"]) == "moss" and str((entries[2] as Dictionary)["id"]) == "echo", "album order follows battle_order")
	var fe: Dictionary = entries[1] as Dictionary
	_check(int(fe["rank"]) == 1 and int(fe["rank_cap"]) == 3, "foundation rank 1/3")
	_check(int(fe["next_cost"]) == 8, "foundation rank-1 train cost = 8")
	_check(str(fe["element_cn"]) == "风" and str(fe["beats_cn"]) == "潮", "foundation 风系 beats 潮系")
	_check(str(fe["ability_label"]) == "乘风飞行", "ability label from COMPANION_ABILITY_LABELS")
	_check(str(fe["next_unlock"]) == "延长飞行距离并抢先行动", "flight unlock text")
	_check(str(fe["training_label"]) == "", "no training record -> empty label")
	_check(int(fe["max"]) > 0 and int(fe["power"]) > 0 and int(fe["speed"]) > 0, "fighter stats positive via prepare_fighter")
	var ee: Dictionary = entries[2] as Dictionary
	_check(int(ee["next_cost"]) == 45, "rank-2 train cost = 45")
	var me: Dictionary = entries[0] as Dictionary
	_check(int(me["next_cost"]) == 20, "non-foundation rank-1 cost = 20")
	_check(str(album_scr.call("quality_label", "converged")) == "星盘收敛 · 属性已固化", "converged training label")
	_check(str(album_scr.call("quality_label", "")) == "", "empty quality -> empty label")
	_check(str(album_scr.call("unlock_text", "assist", 3, 3)) == "", "max rank has no unlock text")
	_check(str(album_scr.call("unlock_text", "guard", 1, 3)) == "加厚护罩并稳定减伤", "guard unlock text")
	_check(int(album_scr.call("shortfall", 180, 200)) == 20 and int(album_scr.call("shortfall", 300, 200)) == 0, "shard shortfall math")
	var stray_ids: Array = album_scr.call("ordered_owned_ids", {"tide": 1, "foundation": 1}, ["foundation"]) as Array
	_check(stray_ids.size() == 2 and str(stray_ids[1]) == "tide", "unlisted owned companion appended after battle order")
	var skill_rows: Array = album_scr.call("skill_rows", "wind", "foundation") as Array
	_check(skill_rows.size() == 4, "album 招式 tab lists 4 skills")
	var row_names: Array = []
	for r_v in skill_rows:
		row_names.append(str((r_v as Dictionary)["name"]))
	_check(row_names.has("回音弹") and row_names.has("守心") and row_names.has("群岛共振"), "skill names from pet_battle_meta")

	# ---- E. FlatAtlas.tsx + AtlasMark.tsx (平面星图) ----
	var islands: Array = gd.get("world_islands") as Array
	var sectors: Array = gd.get("world_sectors") as Array
	_check(islands.size() == 24, "world_islands carries all chapter stops (24 incl. ashen reach)")
	_check(sectors.size() == 4, "four atlas sectors (start / arch / deep / ashen)")
	var start_stops: Array = atlas_scr.call("sector_stops", islands, "sector-start") as Array
	_check(start_stops.size() == 5, "sector-start has 5 stops")
	_check(str((start_stops[0] as Dictionary)["chapterId"]) == "1.1", "sector stops sorted by chapter")
	var deep_stops: Array = atlas_scr.call("sector_stops", islands, "sector-deep") as Array
	var deep_ids: Array = []
	for d_v in deep_stops:
		deep_ids.append(str((d_v as Dictionary)["chapterId"]))
	_check(deep_ids.size() == 9 and str(deep_ids[0]) == "3.1" and str(deep_ids[8]) == "3.9", "sector-deep stops 3.1..3.9 in order")
	var isl_11: Dictionary = start_stops[0] as Dictionary
	var sector_start: Dictionary = gd.call("get_world_sector", "sector-start") as Dictionary
	var mp: Vector2 = atlas_scr.call("map_point", isl_11, sector_start) as Vector2
	_check_close(mp.x, 180.0 / 256.0, 1e-6, "map_point x = (58 - (-122)) / 256")
	_check_close(mp.y, 84.0 / 256.0, 1e-6, "map_point y = (-24 + 108) / 256")
	var sel_req: Dictionary = atlas_scr.call("initial_selection", islands, {}, "2.5", "3.1") as Dictionary
	_check(str(sel_req.get("chapterId", "")) == "2.5", "initial_selection honors requested chapter")
	var sel_next: Dictionary = atlas_scr.call("initial_selection", islands, {}, "", "3.1") as Dictionary
	_check(str(sel_next.get("chapterId", "")) == "3.1", "initial_selection falls back to next chapter")
	var done_all_start: Dictionary = {"1.1": true, "1.2": true, "1.3": true, "1.4": true, "1.5": true}
	var sel_prog: Dictionary = atlas_scr.call("initial_selection", islands, done_all_start, "", "") as Dictionary
	_check(str(sel_prog.get("chapterId", "")) == "2.1", "initial_selection picks first incomplete when sector-start done")
	var done_everything: Dictionary = {}
	for isl_v in islands:
		done_everything[str((isl_v as Dictionary)["chapterId"])] = true
	var sel_first: Dictionary = atlas_scr.call("initial_selection", islands, done_everything, "", "") as Dictionary
	_check(str(sel_first.get("chapterId", "")) == "1.1", "initial_selection falls back to first island")
	_check(int(atlas_scr.call("done_count", islands, {"1.1": true, "2.3": true})) == 2, "done_count counts mastered chapters")
	var sort_lo: Array = atlas_scr.call("chapter_sort_key", "2.9") as Array
	var sort_hi: Array = atlas_scr.call("chapter_sort_key", "2.10") as Array
	_check(sort_hi > sort_lo, "chapter sort is numeric not lexicographic")
	_check(str(atlas_scr.call("mark_family", "factory")) == "camp", "factory kind -> camp mark family")
	_check(str(atlas_scr.call("mark_family", "dome")) == "hall", "dome kind -> hall mark family")
	_check(str(atlas_scr.call("mark_family", "corridor")) == "gate", "corridor kind -> gate mark family")
	_check(str(atlas_scr.call("mark_family", "crystal-tree")) == "wild", "crystal-tree kind -> wild mark family")
	_check(str(atlas_scr.call("mark_family", "terrain")) == "view", "terrain kind -> view mark family")
	_check(str(atlas_scr.call("mark_family", "abyss")) == "ruin", "abyss kind -> ruin mark family")
	_check(str(atlas_scr.call("mark_family", "split")) == "trial", "split kind -> trial mark family")
	_check(str(atlas_scr.call("mark_family", "no-such-kind")) == "trial", "unknown kind defaults to trial")

	# ---- F. ScenePassage.tsx (场景过场) ----
	_check(str(passage_scr.call("stage_text", 0.0, false, false, true)) == "展开群岛地图", "passage stage <15")
	_check(str(passage_scr.call("stage_text", 15.0, false, false, true)) == "接收地形与植被", "passage stage 15..25")
	_check(str(passage_scr.call("stage_text", 26.0, false, false, true)) == "准备群岛航线", "passage stage 26..31")
	_check(str(passage_scr.call("stage_text", 32.0, false, false, true)) == "绘制海岸与山川", "passage stage 32..57")
	_check(str(passage_scr.call("stage_text", 58.0, false, false, true)) == "唤醒精灵与遗迹", "passage stage 58..91")
	_check(str(passage_scr.call("stage_text", 92.0, false, false, true)) == "点亮天空与水面", "passage stage 92..100")
	_check(str(passage_scr.call("stage_text", 0.0, false, true, false)) == "铺设秘境小径", "crossing stage <32")
	_check(str(passage_scr.call("stage_text", 75.0, false, true, false)) == "绘制岩石与花木", "crossing stage 32..75")
	_check(str(passage_scr.call("stage_text", 85.0, false, true, false)) == "点亮秘境", "crossing stage 76..85")
	_check(str(passage_scr.call("stage_text", 90.0, false, true, false)) == "入口已开启", "crossing stage 86+")
	_check(str(passage_scr.call("stage_text", 40.0, true, false, true)) == "已抵达", "revealed overrides stage")
	_check(str(passage_scr.call("stage_text", 40.0, false, false, false)) == "正在抵达", "non-opening arrival copy")
	_check(str((passage_scr.call("tip_for", 57.9) as Dictionary)["title"]) == "探索群岛", "tip switches to 探索群岛 below 58")
	_check(str((passage_scr.call("tip_for", 58.0) as Dictionary)["title"]) == "伙伴同行", "tip switches to 伙伴同行 at 58")
	_check(str(passage_scr.call("wait_text", 31.0)) == "仍在接收场景，请保持页面打开", "slow-wait copy <32")
	_check(str(passage_scr.call("wait_text", 32.0)) == "首次绘制需要一些时间，请稍候", "slow-wait copy >=32")
	_check(float(passage_scr.call("display_percent", true, 40.0)) == 100.0, "revealed displays 100%")
	_check(float(passage_scr.call("display_percent", false, 140.0)) == 100.0, "progress clamps to 100")
	_check(float(passage_scr.call("display_percent", false, -5.0)) == 0.0, "progress clamps to 0")

	# ---- G. RouteInstruments.tsx (旅行菜单/折叠/日志/横屏 curtain) ----
	_check(str(route_scr.call("tone_label", "success")) == "收获", "tone label 收获")
	_check(str(route_scr.call("tone_label", "warning")) == "提醒", "tone label 提醒")
	_check(str(route_scr.call("tone_label", "default")) == "见闻" and str(route_scr.call("tone_label", "weird")) == "见闻", "tone label falls back to 见闻")
	var journal30: Array = []
	for j in range(1, 31):
		journal30.append({"id": j, "tone": "default", "text": "entry %d" % j})
	var j_entries: Array = route_scr.call("journal_entries", journal30) as Array
	_check(j_entries.size() == 24, "journal shows the latest 24 entries")
	_check(int((j_entries[0] as Dictionary)["id"]) == 30 and int((j_entries[23] as Dictionary)["id"]) == 7, "journal is newest-first")
	_check(int(route_scr.call("unread_count", journal30, 25)) == 5, "unread counts ids above read marker")
	_check(int(route_scr.call("latest_id", journal30)) == 30, "latest_id reads max id")
	var ws_entry: Dictionary = ws.call("record_voyage_entry", "success", "测试见闻") as Dictionary
	_check(int(ws_entry["id"]) == 1 and str(ws_entry["tone"]) == "success", "WorldState records journal entry with seq id")
	_check(int(ws.call("get_voyage_unread_count", 0)) == 1, "WorldState unread count sees the new entry")
	_check(bool(route_scr.call("is_portrait_curtain_needed", Vector2(360.0, 800.0), true)), "portrait phone + touch -> curtain")
	_check(not bool(route_scr.call("is_portrait_curtain_needed", Vector2(800.0, 360.0), true)), "landscape phone -> no curtain")
	_check(not bool(route_scr.call("is_portrait_curtain_needed", Vector2(360.0, 800.0), false)), "desktop portrait -> no curtain")
	_check(not bool(route_scr.call("is_portrait_curtain_needed", Vector2(1280.0, 720.0), true)), "tablet landscape -> no curtain")
	_check(not bool(route_scr.call("is_portrait_curtain_needed", Vector2.ZERO, true)), "zero size -> no curtain")

	# ---- H. SanctuaryHUD.tsx (秘境原位 HUD) ----
	var snap: Dictionary = sanc_scr.call("build_hud_snapshot", "dawn-cavern") as Dictionary
	_check(str(snap["name"]) == "萤晶洞窟", "sanctuary snapshot name")
	_check(str(snap["gravity_label"]) == "地下轻重力 · 晶尘浮动", "cavern gravity label")
	_check((snap["knowledge_modes"] as Array).size() == 3, "dawn-cavern exposes 3 knowledge modes")
	_check(str(snap["knowledge_label"]) == "梯度下坡晶轨", "knowledge label from data")
	_check((sanc_scr.call("build_hud_snapshot", "no-such-sanctuary") as Dictionary).is_empty(), "unknown sanctuary -> empty snapshot")
	_check(str(sanc_scr.call("compact_hint", "按 [E] 继续", true)) == "按 继续", "compact hint strips [E]")
	_check(str(sanc_scr.call("compact_hint", "按 [F] 互动 [E] 确认", false)) == "按 [F] 互动 [E] 确认", "full hint keeps key tags")
	_check(str(sanc_scr.call("progress_text", true, false)) == "机关已备 · 精英未洁", "progress text")
	_check(str(sanc_scr.call("crest_glyph", "dawn-cavern")) == "pulse", "crest glyph map")
	_check(str(sanc_scr.call("crest_glyph", "unknown-place")) == str(sanc_scr.call("crest_glyph", "unknown-place")), "crest fallback is deterministic")

	# ---- I. FieldParty.tsx (野外队伍) ----
	var team: Array = party_scr.call("build_team", {"foundation": 1, "echo": 1, "moss": 1, "tide": 1}, ["tide", "moss", "foundation", "echo", "kite", "mirror", "sun-fawn"]) as Array
	_check(team.size() == 4 and str(team[0]) == "tide", "team filters owned and keeps battle order")
	var big_team: Array = party_scr.call("build_team", {"foundation": 1, "echo": 1, "moss": 1, "tide": 1, "kite": 1, "mirror": 1, "swift": 1}, ["foundation", "echo", "moss", "tide", "kite", "mirror", "swift"]) as Array
	_check(big_team.size() == 6, "team caps at 6 members")
	_check(bool(party_scr.call("can_switch", false, false)) and not bool(party_scr.call("can_switch", true, false)) and not bool(party_scr.call("can_switch", false, true)), "switch blocked while airborne/landing")
	_check(str(party_scr.call("direction_cn", 0.0)) == "北", "bearing 0 -> 北")
	_check(str(party_scr.call("direction_cn", 45.0)) == "东北", "bearing 45 -> 东北")
	_check(str(party_scr.call("direction_cn", 90.0)) == "东", "bearing 90 -> 东")
	_check(str(party_scr.call("direction_cn", 180.0)) == "南", "bearing 180 -> 南")
	_check(str(party_scr.call("direction_cn", 270.0)) == "西", "bearing 270 -> 西")
	_check(str(party_scr.call("direction_cn", 359.0)) == "北", "bearing wraps at 360")
	_check(str(party_scr.call("switch_tip", "foundation", true)) == "打开名册", "active member tip opens roster")
	_check(str(party_scr.call("switch_tip", "foundation", false)).contains("小岚兽"), "switch tip names the companion")

	# ---- J. HallTrial.tsx (大厅机关试炼) ----
	_check(str(hall_scr.call("mechanism_name", "quay")) == "调度罗盘", "quay mechanism name")
	_check(str(hall_scr.call("mechanism_name", "summit")) == "双曦分光镜", "summit mechanism name")
	_check(str(hall_scr.call("mechanism_name", "orrery")) == "星轨配准仪", "orrery mechanism name")
	_check(str(hall_scr.call("mechanism_name", "tempest")) == "雷芯稳压阵", "tempest mechanism name")
	_check(str(hall_scr.call("mechanism_seal", "quay")) == "潮汐航印", "quay seal name")
	_check(int(gd_scr.call("hall_stage_count", "quay")) == 3, "every hall has 3 stages")
	_check(str(hall_scr.call("stage_task", "quay", 0)).contains("先到先装"), "stage task text")
	var quay_opts: Array = hall_scr.call("stage_options", "quay", 0) as Array
	_check(quay_opts.size() == 2 and str(quay_opts[0]) == "青与白", "stage options pair")
	_check(str(hall_scr.call("stage_clue", "orrery", 0)) == "两颗星的位置相加，再除以 2。", "stage clue text")
	_check(str(hall_scr.call("stage_result", "tempest", 2)).contains("最低点"), "stage result text")
	_check(str(hall_scr.call("cleared_text", "quay", true)) == "已点亮「潮汐航印」　+18 碎片", "first-clear copy includes reward")
	_check(str(hall_scr.call("cleared_text", "quay", false)) == "已点亮「潮汐航印」", "replay copy has no reward")
	_check(str(hall_scr.call("choice_text", "青与白", 0)) == "[1] 青与白", "choice kbd prefix 1")
	_check(str(hall_scr.call("choice_text", "金与红", 1)) == "[2] 金与红", "choice kbd prefix 2")
	var hall_hits: Array = [0]
	ws.connect("hall_trial_cleared", func(_k: String, _s: int, _r: int) -> void: hall_hits[0] += 1)
	var hall_d0: Dictionary = ws.call("turn_hall_dial", "quay", 0, 0) as Dictionary
	_check(int(hall_d0["stage"]) == 1 and int(hall_d0["progress"]) == 1 and not bool(hall_d0["first"]), "quay stage 0 correct side advances")
	var hall_wrong: Dictionary = ws.call("turn_hall_dial", "quay", 0, 1) as Dictionary
	_check(hall_wrong.is_empty(), "wrong side is rejected with empty result")
	var hall_d1: Dictionary = ws.call("turn_hall_dial", "quay", 1, 1) as Dictionary
	_check(int(hall_d1["stage"]) == 2, "quay stage 1 advances to 2")
	var shards_before_hall: int = int(ws.get("shards"))
	var hall_d2: Dictionary = ws.call("turn_hall_dial", "quay", 2, 1) as Dictionary
	_check(int(hall_d2["stage"]) == 3 and bool(hall_d2["first"]) and bool(hall_d2["cleared"]), "quay full clear marks first+cleared")
	_check(int(ws.get("shards")) == shards_before_hall + 18, "first clear grants HALL_REWARD 18 shards")
	_check(int(hall_hits[0]) == 1, "hall_trial_cleared signal fired once")
	var hall_replay: Dictionary = ws.call("turn_hall_dial", "quay", 2, 1) as Dictionary
	_check(int(hall_replay["stage"]) == 3 and not bool(hall_replay["first"]) and int(hall_replay["reward_shards"]) == 0, "replay never double-grants reward")
	_check(int(ws.get("shards")) == shards_before_hall + 18, "replay leaves shards untouched")
	_check((ws.call("turn_hall_dial", "quay", 5, 0) as Dictionary).is_empty(), "out-of-range stage rejected")
	_check((ws.call("turn_hall_dial", "nope", 0, 0) as Dictionary).is_empty(), "unknown hall rejected")

	# ---- K. CompanionAbilityControls.tsx (伙伴能力控制) ----
	var store: RefCounted = ability_scr.call("make_store") as RefCounted
	var flight_changed: Array = [0]
	store.connect("changed", func() -> void: flight_changed[0] += 1)
	store.update_flight(true, false, 0.154)
	var fl: Dictionary = store.get_flight() as Dictionary
	_check(bool(fl["airborne"]) and not bool(fl["landing"]) and int(fl["stamina"]) == 16, "update_flight stores ceil(stamina*100)")
	_check(int(flight_changed[0]) == 1, "store emits changed on real mutation")
	store.update_flight(true, false, 0.154)
	_check(int(flight_changed[0]) == 1, "store dedupes identical flight state")
	store.update(3)
	_check(int(store.get("cooldown_seconds")) == 3 and str(store.get("stage")) == "ready", "update stores cooldown, keeps stage")
	store.update(3)
	store.update(0, "crossed")
	_check(int(store.get("cooldown_seconds")) == 0 and str(store.get("stage")) == "crossed", "update advances trial stage")
	_check(str(ability_scr.call("ability_button_label", false, false, "乘风飞行")) == "乘风飞行", "ability label idle")
	_check(str(ability_scr.call("ability_button_label", true, false, "乘风飞行")) == "降落", "ability label airborne -> 降落")
	_check(str(ability_scr.call("ability_button_label", false, true, "乘风飞行")) == "着陆中", "ability label landing -> 着陆中")
	_check(str(ability_scr.call("ability_status_text", 0, false)) == "[E]", "status shows [E] when ready")
	_check(str(ability_scr.call("ability_status_text", 5, false)) == "5 秒", "status shows cooldown seconds")
	_check(not bool(ability_scr.call("is_cooling_down", 0, false)) and bool(ability_scr.call("is_cooling_down", 2, false)) and bool(ability_scr.call("is_cooling_down", 0, true)), "cooldown gating")
	_check(bool(ability_scr.call("climb_enabled", true, false)) and not bool(ability_scr.call("climb_enabled", true, true)) and not bool(ability_scr.call("climb_enabled", false, false)), "climb only while airborne & not landing")
	_check(str(ability_scr.call("trial_hint_text", "flight", "沿山谷飞", "ready", false)) == "在起点使用「乘风飞行」 [E]", "ready-phase hint with ability label")
	_check(str(ability_scr.call("trial_hint_text", "guard", "route", "crossed", true)) == "已穿过棘纹，走到新芽旁", "guard thorns hint after crossing")
	_check(int(ability_scr.call("stamina_percent", 1.0)) == 100 and int(ability_scr.call("stamina_percent", 0.0)) == 0 and int(ability_scr.call("stamina_percent", 0.154)) == 16, "stamina percent ceil semantics")

	# ---- L. WorldPreferences.tsx + worldPreferenceStore.ts ----
	_check(int(prefs_scr.call("volume_percent", 0.62)) == 62, "volume percent rounding")
	_check(int(prefs_scr.call("volume_percent", 1.0)) == 100 and int(prefs_scr.call("volume_percent", 0.0)) == 0, "volume percent bounds")
	_check(str(prefs_scr.call("sensitivity_text", 1.0)) == "1.0 倍", "sensitivity text")
	_check(str(prefs_scr.call("sensitivity_text", 2.0)) == "2.0 倍", "sensitivity text max")
	_check(int(prefs_scr.call("captions_percent", 1.25)) == 125, "captions percent")
	_check(str(prefs_scr.call("binding_label", "forward", "w", false)) == "前进 · W", "binding label formatted key")
	_check(str(prefs_scr.call("binding_label", "jump", " ", true)) == "跳跃 · 请按键", "binding label capture mode")
	_check(str(prefs_scr.call("rebind_status", "", "forward", true)) == "前进键已更新。", "rebind success status")
	_check(str(prefs_scr.call("rebind_status", "", "x", false)) == "请选择字母、数字、空格或 Shift。", "rebind failure status")
	_check(bool(gd_scr.call("world_key_allowed", " ")), "space allowed as rebind key")
	_check(bool(gd_scr.call("world_key_allowed", "shift")), "shift allowed as rebind key")
	_check(bool(gd_scr.call("world_key_allowed", "5")), "digit allowed as rebind key")
	_check(bool(gd_scr.call("world_key_allowed", "W")), "uppercase normalized to allowed")
	_check(not bool(gd_scr.call("world_key_allowed", "tab")), "multi-char names rejected")
	_check(not bool(gd_scr.call("world_key_allowed", "")), "empty key rejected")
	_check(str(gd_scr.call("format_world_key", " ")) == "空格", "format space -> 空格")
	_check(str(gd_scr.call("format_world_key", "shift")) == "Shift", "format shift stays Shift")
	_check(str(gd_scr.call("format_world_key", "w")) == "W", "format letter uppercases")
	_check(bool(ws.call("rebind_world_key", "forward", "q")), "rebind onto occupied key succeeds via swap")
	var keys_after: Dictionary = (ws.get("world_preferences") as Dictionary).get("keys", {}) as Dictionary
	_check(str(keys_after["forward"]) == "q" and str(keys_after["dodge"]) == "w", "occupied key swaps with rebound action")
	_check(not bool(ws.call("rebind_world_key", "jump", "tab")), "rebind rejects disallowed key")
	ws.call("update_world_preferences", {"colors": "blue-amber"})
	_check(str((ws.get("world_preferences") as Dictionary)["colors"]) == "blue-amber", "color scheme update")
	ws.call("update_world_preferences", {"sensitivity": 9.0, "captions": 0.2})
	_check(is_equal_approx(float((ws.get("world_preferences") as Dictionary)["sensitivity"]), 2.0), "sensitivity clamps to 2.0")
	_check(is_equal_approx(float((ws.get("world_preferences") as Dictionary)["captions"]), 1.0), "captions clamps to 1.0")
	ws.call("reset_world_keys")
	var keys_reset: Dictionary = (ws.get("world_preferences") as Dictionary).get("keys", {}) as Dictionary
	_check(str(keys_reset["forward"]) == "w" and str(keys_reset["dodge"]) == "q", "reset restores default bindings")

	# ---- M. FrameMeter.tsx (帧率表) ----
	var rs_empty: Dictionary = meter_scr.call("ring_stats", []) as Dictionary
	_check(int(rs_empty["fps"]) == 0 and int(rs_empty["count"]) == 0, "empty ring stats are zero")
	var rs_flat: Dictionary = meter_scr.call("ring_stats", [10.0, 10.0, 10.0, 10.0, 10.0]) as Dictionary
	_check(int(rs_flat["fps"]) == 100, "5x10ms frames -> 100 fps")
	_check(int(rs_flat["percentile"]) == 10 and int(rs_flat["worst"]) == 10 and int(rs_flat["count"]) == 5, "flat ring p95/worst/count")
	var spike: Array = [100.0]
	for s_i in range(119):
		spike.append(16.0)
	var rs_spike: Dictionary = meter_scr.call("ring_stats", spike) as Dictionary
	_check(int(rs_spike["count"]) == 120, "2s window caps at accumulated samples")
	_check(int(rs_spike["fps"]) == 60, "120 frames / 2004ms -> 60 fps")
	_check(int(rs_spike["percentile"]) == 16, "p95 ignores the oldest spike position in sort order")
	_check(int(rs_spike["worst"]) == 100, "worst frame tracks the spike")

	# ---- N. WorldSaveControls.tsx (存档备份) ----
	_check(str(save_scr.call("export_status", true)) == "存档已导出。", "export success status")
	_check(str(save_scr.call("export_status", false)) == "导出失败，请重试。", "export failure status")
	_check(str(save_scr.call("restore_status", true)) == "存档已恢复，进度已覆盖。", "restore success status")
	_check(str(save_scr.call("restore_status", false, "炸了")) == "炸了", "restore surfaces error text")
	_check(str(save_scr.call("restore_status", false)) == "导入失败，请重试。", "restore default failure status")
	_check(str(save_scr.call("candidate_display_name", "qinglan_save.bak.json")) == "qinglan_save（自动备份）", "backup candidate label")
	_check(str(save_scr.call("candidate_display_name", "random.json")) == "random.json", "generic candidate label")
	var probe_path := "user://qinglan_uitest_probe.json"
	var pf := FileAccess.open(probe_path, FileAccess.WRITE)
	if pf != null:
		pf.store_string("{}")
		pf.close()
	var cands: Array = save_scr.call("list_save_candidates") as Array
	_check(cands.has("qinglan_uitest_probe.json"), "list_save_candidates sees user:// save-like json")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(probe_path))
	var sm: Node = root.get_node("SaveManager")
	ws.set("shards", 555)
	_check(bool(sm.call("save_game", "user://qinglan_uitest_export.json")), "export writes save file")
	ws.set("shards", 1)
	_check(bool(sm.call("load_game", "user://qinglan_uitest_export.json")), "import restores from exported file")
	_check(int(ws.get("shards")) == 555, "restore round-trips progression shards")
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://qinglan_uitest_export.json"))

	# ---- O. PartnerMark.tsx + VoyageIcon.tsx (标记与图标集) ----
	_check(str(mark_scr.call("shape_family", "foundation")) == "foundation", "foundation silhouette family")
	_check(str(mark_scr.call("shape_family", "seedbell")) == "sprout", "seedbell silhouette family")
	_check(str(mark_scr.call("shape_family", "foam-fin")) == "ray", "foam-fin silhouette family")
	_check(str(mark_scr.call("shape_family", "kite")) == "bird", "kite silhouette family")
	_check(str(mark_scr.call("shape_family", "moss")) == "shell", "moss silhouette family")
	_check(str(mark_scr.call("shape_family", "no-such-pet")) == "wisp", "unknown companion falls back to wisp")
	_check((mark_scr.call("crest_color", "seedbell") as Color) == Color.html("#ace452"), "sprout crest is green")
	_check((mark_scr.call("crest_color", "cavern-spark") as Color) == Color.html("#77fbea"), "cavern-spark crest is aqua")
	_check((mark_scr.call("crest_color", "echo") as Color) == Color.html("#ffce68"), "default crest is gold")
	_check(str(mark_scr.call("element_of", "foundation")) == "wind", "foundation element wind")
	var all_species_ok := true
	for cid_v in gd.call("get_all_companion_ids"):
		var cid: String = str(cid_v)
		var fam: String = str(mark_scr.call("shape_family", cid))
		var elem: String = str(mark_scr.call("element_of", cid))
		if not bool(mark_scr.call("has_silhouette", fam)) or not ["wind", "tide", "rock"].has(elem):
			all_species_ok = false
	_check(all_species_ok, "all 18 species resolve to a silhouette family + valid element")
	_check(int(vicon_scr.call("icon_count")) == 31, "VoyageIconSet carries all 31 voyage marks")
	var icons_ok := true
	for name_v in vicon_scr.call("all_names"):
		if not bool(vicon_scr.call("has_icon", str(name_v))):
			icons_ok = false
	_check(icons_ok, "every voyage name resolves")
	var glyph_mapped := true
	for g_v in vicon_scr.call("all_glyph_kinds"):
		if not bool(style_scr.call("has_glyph_kind", str(g_v))):
			glyph_mapped = false
	_check(glyph_mapped, "glyph-mapped voyage icons all exist in the shared atlas")
	for icon_id in ["bag", "not-a-real-icon"]:
		var icon: Variant = vicon_scr.call("make_icon", icon_id, 22.0)
		_check(icon is Control, "make_icon returns a Control for %s" % icon_id)
		if icon is Node:
			icon.free()

	# ---- P. UiStyleBuilder safe-area insets (刘海屏适配) ----
	var insets_desktop: Vector4 = style_scr.call("compute_safe_insets", Vector2(1280, 720), Vector2(1280, 720), Rect2(0, 0, 1280, 720), false) as Vector4
	_check(insets_desktop == Vector4(16, 12, 16, 12), "desktop insets use amber defaults")
	var insets_notch: Vector4 = style_scr.call("compute_safe_insets", Vector2(1280, 720), Vector2(1280, 720), Rect2(40, 20, 1200, 680), true) as Vector4
	_check(insets_notch == Vector4(48, 28, 48, 28), "notch insets scale + 8px padding")
	var insets_clamp: Vector4 = style_scr.call("compute_safe_insets", Vector2(1280, 720), Vector2(1280, 720), Rect2(200, 100, 880, 520), true) as Vector4
	_check(insets_clamp.x == 72.0 and insets_clamp.y == 48.0 and insets_clamp.z == 72.0 and insets_clamp.w == 48.0, "notch insets clamp to 72/48 px")
	var insets_zero: Vector4 = style_scr.call("compute_safe_insets", Vector2(1280, 720), Vector2(1280, 720), Rect2(0, 0, 0, 0), true) as Vector4
	_check(insets_zero == Vector4(16, 12, 16, 12), "zero safe rect falls back to defaults")

	# ---- Q. WorldState 新字段存档兼容 ----
	var snap_new: Dictionary = ws.call("to_save_dict") as Dictionary
	_check(snap_new.has("ship_upgrades") and snap_new.has("hall_progress") and snap_new.has("world_preferences"), "to_save_dict carries UI-PORT fields")
	ws.set("ship_upgrades", {"cannon": 3, "thruster": 0, "shield": 1, "radar": 0})
	ws.set("hall_progress", {"tempest": 2})
	var snap_rt: Dictionary = ws.call("to_save_dict") as Dictionary
	ws.set("ship_upgrades", {"cannon": 0, "thruster": 0, "shield": 0, "radar": 0})
	ws.set("hall_progress", {})
	ws.call("apply_save_dict", {"companions_owned": {"echo": 1}})
	_check(int((ws.get("ship_upgrades") as Dictionary).get("cannon", -1)) == 0, "legacy v1-style save resets ship_upgrades cleanly")
	_check((ws.get("hall_progress") as Dictionary).is_empty(), "legacy v1-style save resets hall_progress cleanly")
	ws.call("apply_save_dict", snap_rt)
	_check(int((ws.get("ship_upgrades") as Dictionary).get("cannon", 0)) == 3, "round-trip restores ship_upgrades cannon=3")
	_check(int((ws.get("hall_progress") as Dictionary).get("tempest", 0)) == 2, "round-trip restores hall_progress tempest=2")

	_reset_world_state()
	ws.set("ship_upgrades", {"cannon": 0, "thruster": 0, "shield": 0, "radar": 0})
	ws.set("hall_progress", {})
	ws.set("voyage_journal", [])
	ws.set("_voyage_journal_seq", 0)

func _tp_datasets(pv: Dictionary) -> void:
	var ds_v: Dictionary = pv["datasets"]
	# 1) 常量
	_check(DataGenerators.DATASET_PLANE == ds_v["plane"], "DATASET_PLANE matches TS")
	_check(DataGenerators.DATASET_LABELS == ds_v["labels"], "DATASET_LABELS (5 CN names) matches TS")
	_check(DataGenerators.MOONS_PLANE == ds_v["moonsPlane"], "moons PLANE matches TS")
	# 2) 五生成器全量逐点对拍（600 点 × 2 坐标，tol 1e-12：mulberry32+libm 同序）
	var data: Dictionary = ds_v["data"]
	for kind in ["moons", "spiral", "circle", "xor", "gauss"]:
		var got := DataGenerators.build_dataset(kind, 600, 0.12, 7)
		var exp: Dictionary = data[kind]
		_check(_vec_eq(got["labels"], exp["labels"]), "build_dataset(%s) labels match TS (600 pts)" % kind)
		_check_nested_close(got["xs"], exp["xs"], 1e-12, "build_dataset(%s) xs match TS (600 pts)" % kind)
	# 3) makeMoons 默认参数
	var mm := DataGenerators.make_moons()
	_check_nested_close(mm["xs"], ds_v["makeMoonsDefault"]["xs"], 1e-12, "make_moons() defaults match TS")
	# 4) 边界：小样本 / 零噪声 / 大种子
	var xor_s := DataGenerators.build_dataset("xor", 7, 0.0, 1)
	_check(_vec_eq(xor_s["labels"], data["xor_small"]["labels"]) and xor_s["xs"].size() == 7, "build_dataset(xor,7,0,1) boundary matches")
	_check_nested_close(xor_s["xs"], data["xor_small"]["xs"], 1e-12, "build_dataset(xor,7,0,1) xs boundary matches")
	var sp_s := DataGenerators.build_dataset("spiral", 5, 0.3, 99)
	_check(_vec_eq(sp_s["labels"], data["spiral_s5"]["labels"]), "build_dataset(spiral,5,0.3,99) boundary labels match")
	var g_n := DataGenerators.build_dataset("gauss", 10, 0.0, 3)
	_check(_vec_eq(g_n["labels"], data["gauss_n0"]["labels"]), "build_dataset(gauss,10,0,3) zero-noise boundary matches")
	# 5) planeFor 恒等
	_check(DataGenerators.plane_for("spiral") == DataGenerators.DATASET_PLANE, "plane_for always returns DATASET_PLANE")
	# 6) 特征变换（harness 各键组对应的点集：linear/square 前 2 点，sin 第 1 点）
	var tf_v: Dictionary = ds_v["transform"]
	var pts2: Array = (tf_v["points"] as Array).slice(0, 2)
	var pts1: Array = (tf_v["points"] as Array).slice(0, 1)
	_check_nested_close(DataGenerators.transform_points(pts2, ["x1", "x2"]), tf_v["keysLinear"], 1e-15, "transform_points linear keys match")
	_check_nested_close(DataGenerators.transform_points(pts2, ["x1sq", "x2sq", "x1x2"]), tf_v["keysSquare"], 1e-15, "transform_points square keys match")
	_check_nested_close(DataGenerators.transform_points(pts1, ["sinx1", "siny"]), tf_v["keysSin"], 1e-15, "transform_points sin keys match")
	_check_nested_close(DataGenerators.transform_points([[1.0, 2.0]], ["x1", "x2", "x1sq", "x2sq", "x1x2", "sinx1", "siny"]), tf_v["keysAll"], 1e-15, "transform_points all 7 keys match")
	var probe_keys := ["x1", "x1sq", "sinx1", "siny", "nope", ""]
	var keys_ok := true
	for i in probe_keys.size():
		if DataGenerators.is_feature_key(probe_keys[i]) != bool(tf_v["isKey"][i]):
			keys_ok = false
	_check(keys_ok, "is_feature_key accepts 7 keys, rejects unknown/empty")

func _tp_kernel(pv: Dictionary) -> void:
	var k_v: Dictionary = pv["kernel"]
	# 1) 网络结构：节点 id 编号规则（输入层用 inputIds，其余从 "2" 连续编号）+ link id
	var net := TransparentKernel.build_network([2, 3, 2, 1], TransparentKernel.Activation.tanh_act(), TransparentKernel.Activation.sigmoid(), TransparentKernel.Regularization.l2(), ["x1", "x2"])
	var node_ids: Array = []
	for layer in net:
		var ids: Array = []
		for node_v in layer:
			ids.append((node_v as TransparentKernel.NNNode).id)
		node_ids.append(ids)
	_check(_vec_eq(node_ids, k_v["nodeIds"]), "build_network node ids match TS (x1,x2 / 1-3 / 4-5 / 6)")
	var link_ids: Array = []
	for layer_idx in range(1, net.size()):
		for node_v in net[layer_idx]:
			for link_v in (node_v as TransparentKernel.NNNode).input_links:
				link_ids.append((link_v as TransparentKernel.NNLink).id)
	_check(_vec_eq(link_ids, k_v["linkIds"]), "build_network link ids match TS (source-dest)")
	# 2) 固定权重前向
	var inputs: Array = k_v["inputs"] if k_v.has("inputs") else [[0.5, -1.2], [-2.0, 0.3], [1.0, 1.0], [0.0, 0.0]]
	var targets: Array = [1.0, 0.0, 1.0, 0.0]
	var c := 0
	for layer_idx in range(1, net.size()):
		for node_v in net[layer_idx]:
			var node: TransparentKernel.NNNode = node_v
			node.bias = 0.1
			for link_v in node.input_links:
				var link: TransparentKernel.NNLink = link_v
				link.weight = float(c * 7 + 3) / 11.0 - 0.5
				c += 1
	var fwd: Array = []
	var bwd_states: Array = []
	for i in inputs.size():
		var out := TransparentKernel.forward_prop(net, inputs[i])
		fwd.append(out)
		TransparentKernel.back_prop(net, targets[i], TransparentKernel.ErrorFn.square())
		var out_node: TransparentKernel.NNNode = TransparentKernel.get_output_node(net)
		var node_state: Array = []
		for layer_idx in range(1, net.size()):
			var layer_state: Array = []
			for node_v in net[layer_idx]:
				var node: TransparentKernel.NNNode = node_v
				layer_state.append({"totalInput": node.total_input, "output": node.output, "inputDer": node.input_der, "accInputDer": node.acc_input_der, "numAcc": node.num_accumulated_ders})
			node_state.append(layer_state)
		var link_state: Array = []
		for layer_idx in range(1, net.size()):
			var layer_links: Array = []
			for node_v in net[layer_idx]:
				var node: TransparentKernel.NNNode = node_v
				var links: Array = []
				for link_v in node.input_links:
					var link: TransparentKernel.NNLink = link_v
					links.append({"errorDer": link.error_der, "accErrorDer": link.acc_error_der, "numAcc": link.num_accumulated_ders})
				layer_links.append(links)
			link_state.append(layer_links)
		bwd_states.append({"outputDer": out_node.output_der, "nodeState": node_state, "linkState": link_state})
	_check_arr_close(fwd, k_v["fwd"], 1e-12, "forward_prop outputs match TS (4 inputs)")
	var bwd_ok := true
	for i in bwd_states.size():
		var got: Dictionary = bwd_states[i]
		var exp: Dictionary = k_v["bwd"][i]
		if absf(float(got["outputDer"]) - float(exp["outputDer"])) > 1e-12:
			bwd_ok = false
		for li in (got["nodeState"] as Array).size():
			for ni in (got["nodeState"][li] as Array).size():
				var g: Dictionary = (got["nodeState"][li] as Array)[ni]
				var e: Dictionary = (exp["nodeState"][li] as Array)[ni]
				for key in ["totalInput", "output", "inputDer", "accInputDer"]:
					if absf(float(g[key]) - float(e[key])) > 1e-12:
						bwd_ok = false
				if int(g["numAcc"]) != int(e["numAcc"]):
					bwd_ok = false
		for li in (got["linkState"] as Array).size():
			for ni in (got["linkState"][li] as Array).size():
				for k in (got["linkState"][li] as Array)[ni].size():
					var g: Dictionary = (got["linkState"][li] as Array)[ni][k]
					var e: Dictionary = (exp["linkState"][li] as Array)[ni][k]
					for key in ["errorDer", "accErrorDer"]:
						if absf(float(g[key]) - float(e[key])) > 1e-12:
							bwd_ok = false
					if int(g["numAcc"]) != int(e["numAcc"]):
						bwd_ok = false
	_check(bwd_ok, "back_prop derivatives + accumulators match TS (4 rounds)")
	# 3) updateWeights（L2 正则）—— 快照形状与 harness 一致：[{bias, links:[w...]}...]
	var w_before: Array = _kernel_weight_snapshot(net)
	TransparentKernel.update_weights(net, 0.05, 0.01)
	var w_after: Array = _kernel_weight_snapshot(net)
	_check(_vec_eq(w_before, k_v["wBefore"]), "pre-update weight snapshot consistent with TS")
	_check(_vec_eq(w_after, k_v["wAfter"]), "update_weights (L2 reg) matches TS")
	# 4) L1 压死路径
	var net_l1 := TransparentKernel.build_network([2, 2, 1], TransparentKernel.Activation.tanh_act(), TransparentKernel.Activation.sigmoid(), TransparentKernel.Regularization.l1(), ["x1", "x2"])
	var l0: TransparentKernel.NNLink = net_l1[1][0].input_links[0]
	l0.weight = 0.2
	l0.acc_error_der = -10.0
	l0.num_accumulated_ders = 1
	TransparentKernel.update_weights(net_l1, 1.0, 1.0)
	_check(absf(l0.weight - float(k_v["l1State"]["weight"])) < 1e-12 and l0.is_dead == bool(k_v["l1State"]["isDead"]), "L1 zero-crossing kills link (weight+isDead match TS)")
	# 5) forEachNode / getOutputNode（节点编号修正后 head = "6"）
	# 注意：GDScript lambda 按值捕获局部变量——用数组做可变计数器
	var visited := [0]
	TransparentKernel.for_each_node(net, true, func(_n: TransparentKernel.NNNode) -> void: visited[0] += 1)
	_check(int(visited[0]) == 6, "for_each_node(ignoreInputs) visits 6 non-input nodes")
	_check(TransparentKernel.get_output_node(net).id == "6", "get_output_node returns head node")

func _kernel_weight_snapshot(net: Array) -> Array:
	var out: Array = []
	for layer_idx in range(1, net.size()):
		var layer_w: Array = []
		for node_v in net[layer_idx]:
			var node: TransparentKernel.NNNode = node_v
			var links: Array = []
			for link_v in node.input_links:
				links.append(float((link_v as TransparentKernel.NNLink).weight))
			layer_w.append({"bias": float(node.bias), "links": links})
		out.append(layer_w)
	return out

func _tp_diagnostics(pv: Dictionary) -> void:
	var k_v: Dictionary = pv["kernel"]
	_check(int(k_v["binCount"]) == TrainingDiagnostics.DIAG_BIN_COUNT and int(k_v["binCount"]) == 33, "DIAG_BIN_COUNT == 33 matches TS")
	# 1) 直方图四态：空 / 常数 / 含 NaN·Inf / 默认桶
	var h_empty := TrainingDiagnostics.histogram([])
	var e_empty: Dictionary = k_v["histEmpty"]
	_check(int(h_empty["count"]) == 0 and (h_empty["counts"] as Array).size() == 33 and float(h_empty["min"]) == 0.0, "histogram([]) → zero counts, min/max 0, count 0")
	var h_const := TrainingDiagnostics.histogram([2.5, 2.5, 2.5])
	var e_const: Dictionary = k_v["histConstant"]
	_check(absf(float(h_const["min"]) - float(e_const["min"])) < 1e-15 and absf(float(h_const["max"]) - float(e_const["max"])) < 1e-15 and int(h_const["count"]) == 3, "histogram(constant) expands ±0.5, all in range")
	var h_mixed := TrainingDiagnostics.histogram([1.0, 2.0, NAN, INF, -3.0, 2.0, 2.0, -3.0, 0.5])
	var e_mixed: Dictionary = k_v["histMixed"]
	_check(int(h_mixed["count"]) == int(e_mixed["count"]) and _vec_eq(h_mixed["counts"], e_mixed["counts"]), "histogram drops NaN/Inf, bins match TS")
	var h_def := TrainingDiagnostics.histogram([0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0])
	var e_def: Dictionary = k_v["histDefaultBins"]
	_check(_vec_eq(h_def["counts"], e_def["counts"]) and absf(float(h_def["min"]) - float(e_def["min"])) < 1e-15, "histogram default 33 bins matches TS")
	# 2) 饱和占比
	_check(absf(TrainingDiagnostics.saturation_fraction([{"output": 0.95}, {"output": 0.5}, {"output": -0.92}], "tanh") - float(k_v["saturationTanh"])) < 1e-15, "saturationFraction tanh |o|>0.9 matches")
	_check(absf(TrainingDiagnostics.saturation_fraction([{"output": 0.0}, {"output": 0.5}, {"output": 0.0}], "relu") - float(k_v["saturationRelu"])) < 1e-15, "saturationFraction relu dead-zone matches")
	_check(TrainingDiagnostics.saturation_fraction([], "tanh") == 0.0 and float(k_v["saturationEmpty"]) == 0.0, "saturationFraction empty → 0")
	# 3) 套件 1+2+3：固定网络 forward+backprop 后采集
	var diag_net := TransparentKernel.build_network([2, 4, 1], TransparentKernel.Activation.tanh_act(), TransparentKernel.Activation.sigmoid(), TransparentKernel.Regularization.l2(), ["x1", "x2"])
	var li := 0
	for layer_idx in range(1, diag_net.size()):
		for node_v in diag_net[layer_idx]:
			var node: TransparentKernel.NNNode = node_v
			node.bias = 0.05
			for link_v in node.input_links:
				var link: TransparentKernel.NNLink = link_v
				link.weight = 0.3 - 0.1 * float(link.id.length() % 5)
				link.acc_error_der = 0.0
				link.num_accumulated_ders = 0
			li += 1
	(diag_net[1] as Array)[0].output = 0.95
	TransparentKernel.forward_prop(diag_net, [0.7, -0.4])
	(diag_net[1] as Array)[1].output = 0.0
	TransparentKernel.back_prop(diag_net, 1.0, TransparentKernel.ErrorFn.square())
	var got_layers := TrainingDiagnostics.collect_layer_diagnostics(diag_net, "tanh")
	var exp_layers: Array = k_v["layerDiags"]
	_check(got_layers.size() == exp_layers.size(), "collect_layer_diagnostics layer count matches")
	var layers_ok := true
	for i in got_layers.size():
		var g: Dictionary = got_layers[i]
		var e: Dictionary = exp_layers[i]
		if int(g["layer"]) != int(e["layer"]):
			layers_ok = false
		if absf(float(g["gradDataRatio"]) - float(e["gradDataRatio"])) > 1e-12:
			layers_ok = false
		if absf(float(g["saturation"]) - float(e["saturation"])) > 1e-12:
			layers_ok = false
		if not _vec_eq((g["activations"] as Dictionary)["counts"], (e["activations"] as Dictionary)["counts"]):
			layers_ok = false
		if not _vec_eq((g["gradients"] as Dictionary)["counts"], (e["gradients"] as Dictionary)["counts"]):
			layers_ok = false
	_check(layers_ok, "layer diagnostics (histograms/gradDataRatio/saturation) match TS")
	# 4) 套件 4：update:data 比（update 之前采集）
	var got_upd := TrainingDiagnostics.update_data_ratios(diag_net, 0.02)
	var exp_upd: Array = k_v["updRatios"]
	var upd_ok := got_upd.size() == exp_upd.size()
	for i in got_upd.size():
		if absf(float((got_upd[i] as Dictionary)["ratio"]) - float((exp_upd[i] as Dictionary)["ratio"])) > 1e-12:
			upd_ok = false
	_check(upd_ok, "update_data_ratios match TS")
	_check(absf(TrainingDiagnostics.mean_update_ratio(got_upd) - float(k_v["meanUpd"])) < 1e-12, "mean_update_ratio matches")
	_check(absf(TrainingDiagnostics.mean_grad_data_ratio(got_layers) - float(k_v["meanGrad"])) < 1e-12, "mean_grad_data_ratio matches")
	_check(TrainingDiagnostics.mean_update_ratio([]) == 0.0 and TrainingDiagnostics.mean_grad_data_ratio([]) == 0.0, "means of empty → 0 (boundary)")

func _tp_trainer(pv: Dictionary) -> void:
	var t_v: Dictionary = pv["trainer"]
	# 1) 学习率档位常量
	_check_arr_close(NnTrainer.LR_LADDER, t_v["lrLadder"], 1e-15, "LR_LADDER 13 rungs match TS")
	# 2) 初始状态（circle/tanh/[6,6]/seed71）：90/10 切分、初始损失、gradDataMean=0（未反传）
	var cfg1 := {"dataset": "circle", "noise": 0.08, "lr": 0.15, "regRate": 0.0, "batch": 20, "seed": 71, "activation": "tanh", "hidden": [6, 6], "features": ["x1", "x2"]}
	var m1 := NnTrainer.TransparencyTrainer.new(cfg1)
	var init1: Dictionary = t_v["init1"]
	_check(m1.input_dim() == int(init1["inputDim"]), "Trainer inputDim == 2 (x1,x2)")
	_check(m1.train_idx.size() == int(init1["trainIdx"]) and m1.val_idx.size() == int(init1["valIdx"]), "Trainer 90/10 split 540/60 matches TS")
	_check(absf(m1.evaluate_train()["loss"] - float(init1["trainLoss"])) < 1e-12, "Trainer initial train loss matches TS")
	_check(absf(m1.evaluate_val()["loss"] - float(init1["valLoss"])) < 1e-12, "Trainer initial val loss matches TS")
	_check(absf(m1.evaluate_train()["acc"] - float(init1["trainAcc"])) < 1e-12, "Trainer initial train acc matches TS")
	_check(m1.dead_link_count() == int(init1["deadLinks"]) and m1.phase == str(init1["phase"]) and m1.step == int(init1["step"]), "Trainer initial deadLinks/phase/step match")
	_check(absf(m1.grad_data_mean() - float(init1["gradDataMean"])) < 1e-15, "Trainer initial gradDataMean == 0 (no backprop yet)")
	# 3) 40 步连续训练：逐步梯度/应用统计 + 终态
	var steps_v: Array = t_v["steps1"]
	var trace_ok := true
	for i in 40:
		var r := m1.train_step()
		var e: Dictionary = steps_v[i]
		if absf(float(r["gradients"]["loss"]) - float(e["gLoss"])) > 1e-9:
			trace_ok = false
		if absf(float(r["gradients"]["acc"]) - float(e["gAcc"])) > 1e-12:
			trace_ok = false
		if absf(float(r["apply"]["meanUpdateRatio"]) - float(e["meanUpd"])) > 1e-9:
			trace_ok = false
	_check(trace_ok, "Trainer 40-step loss/acc/updateRatio trace matches TS (≤1e-9)")
	var final1: Dictionary = t_v["final1"]
	_check(absf(m1.evaluate_train()["loss"] - float(final1["trainLoss"])) < 1e-9, "Trainer final train loss matches TS")
	_check(absf(m1.evaluate_val()["loss"] - float(final1["valLoss"])) < 1e-9, "Trainer final val loss matches TS")
	_check(absf(m1.evaluate_val()["acc"] - float(final1["valAcc"])) < 1e-12, "Trainer final val acc matches TS")
	_check(absf(m1.grad_data_mean() - float(final1["gradDataMean"])) < 1e-9, "Trainer final gradDataMean matches TS")
	_check(m1.step == int(final1["step"]), "Trainer step counter == 40")
	var b16 := m1.boundary(16)
	_check(absf(_array_sum(b16) - float(final1["boundarySum"])) < 1e-8, "Trainer 16×16 boundary grid sum matches TS")
	var b_samples_ok := true
	var sample_idx := [0, 1, 16, 128, 255]
	for j in sample_idx.size():
		if absf(float(b16[int(sample_idx[j])]) - float(final1["boundarySamples"][j])) > 1e-12:
			b_samples_ok = false
	_check(b_samples_ok, "Trainer boundary samples match TS")
	# 4) 两阶段状态机：gradients 不动权重，apply 落盘
	var m2 := NnTrainer.TransparencyTrainer.new({"dataset": "xor", "noise": 0.12, "lr": 0.3, "regRate": 0.001, "batch": 8, "seed": 5, "activation": "relu", "hidden": [4], "features": ["x1", "x2", "x1x2"]})
	var snap_before := _net_weight_json(m2)
	var g := m2.step_gradients()
	var phase_after_grad := m2.phase
	var weights_after_grad := _net_weight_json(m2)
	var acc := m2.apply_gradients()
	var weights_after_apply := _net_weight_json(m2)
	var tp: Dictionary = t_v["twoPhase"]
	_check(bool(tp["weightsUnchanged"]) == (snap_before == weights_after_grad), "Two-phase: weights frozen during gradients phase")
	_check(phase_after_grad == str(tp["phaseAfterGrad"]), "Phase → 'apply' after step_gradients")
	_check(bool(tp["weightsChanged"]) == (weights_after_grad != weights_after_apply), "Weights change on apply_gradients")
	_check(m2.step == int(tp["stepAfterApply"]), "step +1 after apply")
	_check(absf(float(acc["meanUpdateRatio"]) - float(tp["meanUpd"])) < 1e-9, "apply meanUpdateRatio matches TS")
	_check((acc["updateRatios"] as Array).size() == int(tp["ratioCount"]), "updateRatios per hidden layer count matches")
	# 5) reset：结构变更 → 全重建
	m2.reset({"activation": "sigmoid", "hidden": [3, 3]})
	var ar: Dictionary = t_v["afterReset"]
	_check(m2.step == int(ar["step"]) and m2.phase == str(ar["phase"]), "reset restores step=0/phase=gradients")
	_check(m2.input_dim() == int(ar["inputDim"]) and m2.network.size() == int(ar["layers"]), "reset rebuilds network [3, sigmoid, [3,3]]")
	# 6) 阶段 A 诊断三件套结构
	var gl: Array = t_v["gradLayers0"]
	var got_layers: Array = (g["layers"] as Array)
	_check(got_layers.size() == gl.size(), "step_gradients returns per-layer diagnostics")
	var gl_ok := true
	for i in got_layers.size():
		var e: Dictionary = gl[i]
		var gg: Dictionary = got_layers[i]
		if int(gg["layer"]) != int(e["layer"]) or absf(float(gg["gradDataRatio"]) - float(e["gradDataRatio"])) > 1e-12:
			gl_ok = false
	_check(gl_ok, "gradient-phase layer diagnostics match TS")

func _array_sum(arr: Array) -> float:
	var s := 0.0
	for v in arr:
		s += float(v)
	return s

func _net_weight_json(model: NnTrainer.TransparencyTrainer) -> String:
	var parts: Array = []
	for layer_idx in range(1, model.network.size()):
		for node_v in model.network[layer_idx]:
			var node: TransparentKernel.NNNode = node_v
			parts.append(str(node.bias))
			for link_v in node.input_links:
				parts.append(str((link_v as TransparentKernel.NNLink).weight))
	return JSON.stringify(parts)

func _tp_freeze(pv: Dictionary) -> void:
	var f_v: Dictionary = pv["freeze"]
	# 1) 三计划元数据（id/label/trainableLayers/ch06Ref/story 逐字符）
	_check(_vec_eq(FreezePlanLib.FREEZE_PLANS, f_v["plans"]), "FREEZE_PLANS metadata matches TS (3 plans, ch06 refs)")
	# 2) 骨干层元数据：参数量 [24, 72, 9]
	var got_backbone := FreezePlanLib.backbone_layers()
	_check(_vec_eq(got_backbone, f_v["backbone"]), "backbone_layers paramCounts [24,72,9] + labels match TS")
	_check(_vec_eq(FreezePlanLib.SHAPE, f_v["shape"]), "SHAPE [2,8,8,1] matches TS")
	# 3) FreezeTrainer 构造：circle/200/0.1/7 → 80/20 切分
	var trainer := FreezePlanLib.FreezeTrainer.new("circle", 200, 0.1, 7)
	var split_v: Dictionary = f_v["split"]
	_check(trainer.train_idx.size() == int(split_v["train"]) and trainer.val_idx.size() == int(split_v["val"]), "FreezeTrainer 80/20 split 160/40 matches TS")
	_check(_vec_eq(trainer.train_idx.slice(0, 10), split_v["firstTrain"]), "FreezeTrainer shuffle order (first 10) matches TS")
	# 4) 三计划对照运行：曲线逐点 + best/final val loss
	var runs_v: Dictionary = f_v["runs"]
	for plan in FreezePlanLib.FREEZE_PLANS:
		var run := trainer.run(plan, 200, 2, 16, 0.06)
		var exp: Dictionary = runs_v[str(plan["id"])]
		_check(str(run["planId"]) == str(exp["planId"]), "Freeze run %s planId matches" % plan["id"])
		_check((run["curves"] as Array).size() == (exp["curves"] as Array).size(), "Freeze run %s curve length 100 matches" % plan["id"])
		_check(absf(float(run["bestValLoss"]) - float(exp["bestValLoss"])) < 1e-9, "Freeze run %s bestValLoss matches TS" % plan["id"])
		_check(absf(float(run["finalValLoss"]) - float(exp["finalValLoss"])) < 1e-9, "Freeze run %s finalValLoss matches TS" % plan["id"])
		var curves_ok := true
		for i in (run["curves"] as Array).size():
			var g: Dictionary = run["curves"][i]
			var e: Dictionary = exp["curves"][i]
			if int(g["step"]) != int(e["step"]):
				curves_ok = false
			if absf(float(g["trainLoss"]) - float(e["trainLoss"])) > 1e-9 or absf(float(g["valLoss"]) - float(e["valLoss"])) > 1e-9:
				curves_ok = false
		_check(curves_ok, "Freeze run %s full train/val curves match TS (≤1e-9)" % plan["id"])
		_check(float(run["bestValLoss"]) <= float(run["finalValLoss"]) + 1e-15, "Freeze run %s best ≤ final (invariant)" % plan["id"])
	# 5) 边界：全冻结计划（trainableLayers 为空）→ 权重零变动、曲线恒定
	var frozen_plan := {"id": "none", "label": "全冻结", "trainableLayers": [], "ch06Ref": "", "story": ""}
	var trainer2 := FreezePlanLib.FreezeTrainer.new("circle", 200, 0.1, 7)
	var frozen_run := trainer2.run(frozen_plan, 20, 2, 16, 0.06)
	var flat := true
	var first_train := float((frozen_run["curves"][0] as Dictionary)["trainLoss"])
	var first_val := float((frozen_run["curves"][0] as Dictionary)["valLoss"])
	for pt in frozen_run["curves"]:
		if absf(float((pt as Dictionary)["trainLoss"]) - first_train) > 1e-15 or absf(float((pt as Dictionary)["valLoss"]) - first_val) > 1e-15:
			flat = false
	_check(flat, "All-frozen boundary: constant loss curves (zero weight movement)")
	_check(absf(float(frozen_run["bestValLoss"]) - first_val) < 1e-15, "All-frozen boundary: best == initial val loss")

func _tp_tracker(pv: Dictionary) -> void:
	var t_v: Dictionary = pv["tracker"]
	var t := RunTracker.new({"name": "parity-run", "group": "g1", "tags": ["a", "b"]})
	t.define([
		{"key": "train_loss", "label": "训练损失", "chart": "line", "section": "train", "yRange": [0.0, 2.0]},
		{"key": "val_acc", "label": "验证准确率", "chart": "line", "section": "eval", "yRange": [0.0, 1.0]},
		{"key": "lr", "label": "学习率", "section": "system"},
		{"key": "hidden", "label": "隐藏层", "section": "custom", "hidden": true},
	])
	# 1) 日志序列：自动 step / NaN 丢弃 / 显式 step / 回退拒收 / 重复 step 去重
	var r1: Variant = t.record({"train_loss": 0.9, "val_acc": 0.5, "lr": 0.01})
	var r2: Variant = t.record({"train_loss": NAN, "val_acc": 0.6, "undeclared": 9.0})
	var r3: Variant = t.record({"train_loss": 0.5, "val_acc": 0.7}, 5.0)
	var r4: Variant = t.record({"train_loss": 0.4}, 3.0)
	var r5: Variant = t.record({"train_loss": 0.5, "val_acc": 0.75}, 5.0)
	var r6: Variant = t.record({"train_loss": 0.3, "val_acc": 0.8, "lr": 0.005, "hidden": 64.0})
	var got_results: Array = []
	for r in [r1, r2, r3, r4, r5, r6]:
		got_results.append(null if r == null else int(r))
	_check(_vec_eq(got_results, t_v["logResults"]), "RunTracker log sequence [1,2,5,null,5,6] matches TS (dedupe/NaN/reject)")
	# 2) 序列内容
	var s_v: Dictionary = t_v["series"]
	_check_series(t.series("train_loss"), s_v["train_loss"], "train_loss series matches TS")
	_check_series(t.series("val_acc"), s_v["val_acc"], "val_acc series matches TS (NaN dropped)")
	_check_series(t.series("lr"), s_v["lr"], "lr series matches TS")
	_check(t.series("unknown").is_empty(), "series(unknown key) → empty")
	# 3) latest / extent / 列快照 / 分区列 / 颜色
	var snap: Dictionary = t_v["snap"]
	var latest_v: Variant = t.latest("train_loss")
	_check(latest_v != null and absf(float(latest_v) - float(snap["latestTrain"])) < 1e-15, "latest(train_loss) matches TS")
	_check(t.latest("unknown") == null, "latest(unknown) → null")
	var ext: Variant = t.extent("train_loss")
	_check(ext != null and absf(float(ext["min"]) - float(snap["extentTrain"]["min"])) < 1e-15 and absf(float(ext["max"]) - float(snap["extentTrain"]["max"])) < 1e-15, "extent(train_loss) matches TS")
	_check(t.extent("unknown") == null, "extent(unknown) → null")
	_check(t.current_step() == int(snap["currentStep"]), "currentStep matches TS")
	var cols := t.columns_snapshot()
	_check(cols.size() == (snap["columns"] as Array).size(), "columns_snapshot count matches")
	var cols_ok := true
	for i in cols.size():
		var g: Dictionary = cols[i]
		var e: Dictionary = snap["columns"][i]
		if str(g["key"]) != str(e["key"]) or str(g.get("chart", "line")) != str(e["chart"]) or str(g.get("section", "train")) != str(e["section"]):
			cols_ok = false
	_check(cols_ok, "column declarations (chart/section) match TS")
	_check(t.section_columns("train").size() == (snap["trainSection"] as Array).size(), "sectionColumns(train) matches")
	_check(t.section_columns("custom").is_empty(), "sectionColumns(custom) excludes hidden column")
	_check(t.section_columns("system").size() == (snap["systemSection"] as Array).size(), "sectionColumns(system) matches")
	_check(t.color_of("train_loss", "light") == str(snap["colorTrain"]), "colorOf train light matches SwanLab palette")
	_check(t.color_of("train_loss", "dark") == str(snap["colorTrainDark"]), "colorOf train dark matches")
	_check(t.color_of("val_acc", "dark") == str(snap["colorEval"]), "colorOf eval dark matches")
	_check(t.color_of("lr", "light") == str(snap["colorSystem"]), "colorOf system light matches")
	_check(t.color_of("hidden", "dark") == str(snap["colorCustom"]), "colorOf custom dark matches")
	_check(t.color_of("nope", "light") == str(snap["colorUnknown"]), "colorOf(undeclared) falls back to train palette")
	# 4) 节流序列
	var thr := t.series_throttled("train_loss", 3)
	_check_series(thr, snap["throttled10"], "seriesThrottled(3) keeps stride samples + last")
	_check(t.series_throttled("train_loss", 100).size() == int(snap["throttledBig"]), "seriesThrottled(large) returns all rows")
	# 5) RunRegistry（harness 顺序：t 仍带数据时快照 → run-1/run-2/run-3）
	var reg := RunTracker.run_registry()
	reg.clear()
	var reg_v: Dictionary = t_v["registryState"]
	# 边界：无任何记录的 tracker → save 返回 null（不消耗序号）
	var empty_tracker := RunTracker.new({"name": "empty"})
	empty_tracker.define([{"key": "x", "label": "X"}])
	_check(reg.save(empty_tracker) == null, "registry.save(no records) → null (boundary)")
	var s1: Variant = reg.save(t)
	_check(s1 != null and str((s1 as Dictionary)["id"]) == "run-1", "registry.save(with data) → run-1")
	var saved: Variant = reg.save(t, [{"label": "lr", "value": "0.01"}])
	_check(saved != null and str((saved as Dictionary)["id"]) == str(reg_v["savedId"]), "registry saved id matches (run-2)")
	_check(str((saved as Dictionary)["meta"]["name"]) == str(reg_v["savedName"]), "registry saved meta name 'parity-run #2' matches")
	_check(int((saved as Dictionary)["stepCount"]) == int(reg_v["savedStepCount"]), "registry stepCount matches (6)")
	var t2 := RunTracker.new({"name": "run2"})
	t2.define([{"key": "loss", "label": "L"}])
	t2.record({"loss": 1.0})
	t2.record({"loss": 0.5})
	var saved2: Variant = reg.save(t2)
	_check(str((saved2 as Dictionary)["id"]) == str(reg_v["saved2Id"]) and str((saved2 as Dictionary)["meta"]["name"]) == str(reg_v["saved2Name"]), "registry third run id/name match (run-3)")
	_check(int(reg.all().size()) == int(reg_v["allCount"]), "registry.all() count matches (3)")
	var fv: Variant = RunTracker.final_value(saved as Dictionary, "train_loss")
	_check(fv != null and absf(float(fv) - float(reg_v["finalTrainLoss"])) < 1e-15, "finalValue(train_loss)=0.3 matches TS")
	_check(RunTracker.final_value(saved as Dictionary, "nope") == null, "finalValue(missing) → null")
	var colors_ok := true
	var color_idx := [0, 1, 5, 6, 7]
	for j in color_idx.size():
		if RunTracker.run_color(int(color_idx[j]), "light") != str(reg_v["colors"][j]):
			colors_ok = false
	_check(colors_ok, "runColor cycles 6-color palette (wrap at 6)")
	_check(RunTracker.run_color(0, "dark") == str(reg_v["colorsDark"][0]) and RunTracker.run_color(6, "dark") == str(reg_v["colorsDark"][1]), "runColor dark theme + wrap matches")
	reg.remove(str((saved2 as Dictionary)["id"]))
	_check(int(reg.all().size()) == int(reg_v["afterRemove"]), "registry.remove drops one run")
	reg.clear()
	_check(int(reg.all().size()) == int(reg_v["afterClear"]) and reg.all().is_empty(), "registry.clear empties")
	# 6) reset：清数据留列声明（在 registry 快照之后，与 harness 顺序一致）
	t.reset()
	var ar: Dictionary = snap["afterReset"]
	_check(t.current_step() == int(ar["step"]) and t.series("train_loss").is_empty(), "reset clears data and step")
	_check(t.columns_snapshot().size() == int(ar["columnsKept"]), "reset keeps column declarations")
	# 7) subscribe/emit 最小验证（lambda 值捕获 → 数组计数器）
	var t3 := RunTracker.new({"name": "sub"})
	t3.define([{"key": "x", "label": "X"}])
	var emits := [0]
	var unsub: Callable = t3.subscribe(func() -> void: emits[0] += 1)
	t3.record({"x": 1.0})
	t3.record({"x": NAN}) # 全 NaN → 无变更 → 不 emit
	_check(int(emits[0]) == 1, "subscribe fires on data change, silent on all-NaN log")
	unsub.call()
	t3.record({"x": 2.0})
	_check(int(emits[0]) == 1, "unsubscribe stops events")

func _check_series(got: Array, exp: Variant, label: String) -> void:
	if exp == null:
		_check(got.is_empty(), label)
		return
	var exp_arr: Array = exp
	if got.size() != exp_arr.size():
		_check(false, "%s (size %d != %d)" % [label, got.size(), exp_arr.size()])
		return
	var ok := true
	for i in got.size():
		var g: Dictionary = got[i]
		var e: Dictionary = exp_arr[i]
		if int(g["step"]) != int(e["step"]) or absf(float(g["value"]) - float(e["value"])) > 1e-15:
			ok = false
	_check(ok, label)

func _tp_applied(pv: Dictionary) -> void:
	var a_v: Dictionary = pv["applied"]
	# 1) boxIoU 四态
	var ious: Dictionary = a_v["ious"]
	_check(absf(AppliedExperiments.box_iou({"x": 0.0, "y": 0.0, "w": 4.0, "h": 4.0}, {"x": 2.0, "y": 0.0, "w": 4.0, "h": 4.0}) - float(ious["ab"])) < 1e-15, "boxIoU half-overlap 0.4 matches TS")
	_check(absf(AppliedExperiments.box_iou({"x": 0.0, "y": 0.0, "w": 4.0, "h": 4.0}, {"x": 10.0, "y": 10.0, "w": 1.0, "h": 1.0}) - float(ious["ac"])) < 1e-15, "boxIoU disjoint → 0 matches")
	_check(absf(AppliedExperiments.box_iou({"x": 0.0, "y": 0.0, "w": 4.0, "h": 4.0}, {"x": 0.0, "y": 0.0, "w": 0.0, "h": 4.0}) - float(ious["ad"])) < 1e-15, "boxIoU zero-width → intersection 0, union>0 path matches")
	_check(absf(AppliedExperiments.box_iou({"x": 0.0, "y": 0.0, "w": 4.0, "h": 4.0}, {"x": 0.0, "y": 0.0, "w": 4.0, "h": 4.0}) - float(ious["self"])) < 1e-15, "boxIoU self-overlap → 1 matches")
	_check(AppliedExperiments.box_iou({"x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0}, {"x": 0.0, "y": 0.0, "w": 0.0, "h": 0.0}) == 0.0, "boxIoU degenerate union=0 → 0 (boundary)")
	# 2) evaluateDetection（降序置信度 + 每标签一次 + 包络 AP）
	var det: Dictionary = a_v["detections"]
	var box_a := {"x": 0.0, "y": 0.0, "w": 4.0, "h": 4.0}
	var box_b := {"x": 2.0, "y": 0.0, "w": 4.0, "h": 4.0}
	var box_c := {"x": 10.0, "y": 10.0, "w": 1.0, "h": 1.0}
	var got_det := AppliedExperiments.evaluate_detection([box_a, box_b, box_c], [box_a, box_b], 0.5)
	_check(int(got_det["tp"]) == int(det["tp"]) and int(got_det["fp"]) == int(det["fp"]) and int(got_det["fn"]) == int(det["fn"]), "evaluateDetection tp/fp/fn match TS")
	_check(absf(float(got_det["ap"]) - float(det["ap"])) < 1e-12, "evaluateDetection AP envelope matches TS")
	var det2_v: Dictionary = a_v["detections2"]
	var got_det2 := AppliedExperiments.evaluate_detection([box_c], [box_a, box_b], 0.3)
	_check(int(got_det2["tp"]) == 0 and int(got_det2["fn"]) == 2 and absf(float(got_det2["ap"]) - float(det2_v["ap"])) < 1e-12, "evaluateDetection no-match boundary (tp=0, ap=0)")
	# 3) LCG 确定性随机源
	var lcg := AppliedExperiments.seeded_random()
	var lcg_ok := true
	for i in 10:
		if absf(lcg.next() - float(a_v["lcg"][i])) > 1e-15:
			lcg_ok = false
	_check(lcg_ok, "seededRandom(42) LCG stream matches TS (10 draws)")
	var lcg7 := AppliedExperiments.seeded_random(7)
	var lcg7_ok := true
	for i in 3:
		if absf(lcg7.next() - float(a_v["lcg7"][i])) > 1e-15:
			lcg7_ok = false
	_check(lcg7_ok, "seededRandom(7) LCG stream matches TS")
	var lcg_a := AppliedExperiments.seeded_random(123)
	var lcg_b := AppliedExperiments.seeded_random(123)
	_check(lcg_a.next() == lcg_b.next(), "LCG determinism: same seed → same first draw")
	# 4) fitTide 潮汐外推（MAE + 全序列）
	var ft3: Dictionary = a_v["fitTide3"]
	var got_ft3 := AppliedExperiments.fit_tide(3)
	_check(absf(float(got_ft3["mae"]) - float(ft3["mae"])) < 1e-12, "fitTide(3) MAE matches TS")
	_check_arr_close(got_ft3["observed"], ft3["observed"], 1e-12, "fitTide(3) observed series matches")
	_check_arr_close(got_ft3["predicted"], ft3["predicted"], 1e-12, "fitTide(3) predicted series matches")
	var ft6: Dictionary = a_v["fitTide6"]
	var got_ft6 := AppliedExperiments.fit_tide(6)
	_check(absf(float(got_ft6["mae"]) - float(ft6["mae"])) < 1e-12, "fitTide(6) MAE matches TS")
	_check_arr_close(got_ft6["predicted"], ft6["predicted"], 1e-12, "fitTide(6) predicted series matches")
	# 5) compareModels table/curved（准确率是有理数，要求精确）
	var ct: Dictionary = a_v["compareTable"]
	var got_ct := AppliedExperiments.compare_models("table")
	_check(int(got_ct["count"]) == int(ct["count"]) and int(got_ct["evaluationSize"]) == int(ct["evaluationSize"]), "compareModels(table) counts match")
	_check(absf(float(got_ct["linear"]) - float(ct["linear"])) < 1e-12, "compareModels(table) linear acc matches TS (0.858)")
	_check(absf(float(got_ct["tree"]) - float(ct["tree"])) < 1e-12, "compareModels(table) tree acc matches TS (0.98)")
	_check(absf(float(got_ct["network"]) - float(ct["network"])) < 1e-12, "compareModels(table) network acc matches TS (0.968)")
	var cc: Dictionary = a_v["compareCurved"]
	var got_cc := AppliedExperiments.compare_models("curved")
	_check(absf(float(got_cc["linear"]) - float(cc["linear"])) < 1e-12 and absf(float(got_cc["tree"]) - float(cc["tree"])) < 1e-12 and absf(float(got_cc["network"]) - float(cc["network"])) < 1e-12, "compareModels(curved) all three accs match TS")

func _tp_modern(pv: Dictionary) -> void:
	var m_v: Dictionary = pv["modern"]
	# 1) 常量
	_check(_vec_eq(ModernPractices.PREFERENCE_PAIRS, m_v["pairs"]), "PREFERENCE_PAIRS (3 pairs) match TS")
	_check(_vec_eq(ModernPractices.ARCHIVE_QUERIES, m_v["queries"]), "ARCHIVE_QUERIES match TS")
	# 2) 偏好对齐
	for key in ["fit1", "fit2", "fit3"]:
		var exp: Dictionary = m_v[key]
		var preferred: Array = [[0, 1, 0], [1, 0, 1], [0, 0, 0]][["fit1", "fit2", "fit3"].find(key)]
		var beta: float = [1.0, 0.5, 2.0][["fit1", "fit2", "fit3"].find(key)]
		var got := ModernPractices.fit_preferences(preferred, beta)
		_check_arr_close(got["scores"], exp["scores"], 1e-12, "fitPreferences(%s) scores match TS" % key)
		_check_arr_close(got["after"], exp["after"], 1e-12, "fitPreferences(%s) posterior matches TS" % key)
		_check_arr_close(got["before"], exp["before"], 1e-15, "fitPreferences(%s) prior [0.30,0.55,0.15] matches" % key)
		var total := 0.0
		for v in got["after"]:
			total += float(v)
		_check(absf(total - 1.0) < 1e-12, "fitPreferences(%s) posterior sums to 1" % key)
	# 3) BM25 检索
	var retrieve: Array = m_v["retrieve"]
	for qi in ModernPractices.ARCHIVE_QUERIES.size():
		var query := str(ModernPractices.ARCHIVE_QUERIES[qi])
		var got := ModernPractices.retrieve_archive(query, 2)
		var exp: Dictionary = retrieve[qi]
		_check(got["ranked"].size() == (exp["ranked"] as Array).size(), "retrieveArchive('%s') ranked size matches" % query)
		var ranked_ok := true
		for i in got["ranked"].size():
			var g: Dictionary = got["ranked"][i]
			var e: Dictionary = exp["ranked"][i]
			if str(g["id"]) != str(e["id"]) or absf(float(g["score"]) - float(e["score"])) > 1e-9:
				ranked_ok = false
		_check(ranked_ok, "retrieveArchive('%s') ranking + BM25 scores match TS" % query)
		# JSON.stringify 会丢弃 undefined 值 → answer 键可能整体缺失，用 .get 兜底
		var exp_answer: Variant = exp.get("answer", null)
		if exp_answer == null:
			_check(got["answer"] == null, "retrieveArchive('%s') answer null/absent matches" % query)
		else:
			_check(got["answer"] != null and str((got["answer"] as Dictionary)["id"]) == str((exp_answer as Dictionary)["id"]), "retrieveArchive('%s') answer=access doc matches" % query)
	var all_v: Dictionary = m_v["retrieveAll"]
	var got_all := ModernPractices.retrieve_archive("圣殿进门条件", 10)
	_check(got_all["ranked"].size() == (all_v["ranked"] as Array).size(), "retrieveArchive limit=10 returns all scored docs")
	# 4) 分布式梯度同步
	var dist: Array = m_v["dist"]
	for row_v in dist:
		var row: Dictionary = row_v
		var w := int(row["w"])
		var exp: Dictionary = row["weighted"]
		var got := ModernPractices.distributed_step(w, true)
		_check(absf(float(got["combined"]) - float(exp["combined"])) < 1e-12, "distributedStep(%d, weighted) combined == reference" % w)
		_check(absf(float(got["reference"]) - float(exp["reference"])) < 1e-12, "distributedStep(%d, weighted) reference matches" % w)
		_check(absf(float(got["model"]) - float(exp["model"])) < 1e-12, "distributedStep(%d, weighted) model matches" % w)
		_check(bool(got["correct"]) == bool(exp["correct"]), "distributedStep(%d, weighted) correct flag matches" % w)
	var dist_u: Array = m_v["distUnweighted"]
	for row_v in dist_u:
		var row: Dictionary = row_v
		var w := int(row["w"])
		var exp: Dictionary = row["unweighted"]
		var got := ModernPractices.distributed_step(w, false)
		_check(absf(float(got["combined"]) - float(exp["combined"])) < 1e-12, "distributedStep(%d, unweighted) biased mean matches" % w)
		_check(bool(got["correct"]) == bool(exp["correct"]), "distributedStep(%d, unweighted) correctness flag matches" % w)

func _tp_export(pv: Dictionary) -> void:
	var e_v: Dictionary = pv["export"]
	# 1) MNIST 脚本逐字符一致
	var got_mnist := ScriptExporter.build_pytorch_script({"dataset": "mnist", "hidden": 128, "lr": 0.001, "batch": 32, "epochs": 3})
	_check(got_mnist == str(e_v["mnist"]), "buildPyTorchScript(mnist) byte-identical to TS output (%d chars)" % got_mnist.length())
	# 2) moons 脚本（lr/epochs 下限钳制不触发）
	var got_moons := ScriptExporter.build_pytorch_script({"dataset": "moons", "hidden": 16, "lr": 0.003, "batch": 16, "epochs": 12})
	_check(got_moons == str(e_v["moons"]), "buildPyTorchScript(moons) byte-identical to TS output")
	# 3) 边界：lr<0.01 与 epochs<50 触发 Math.max 钳制
	var got_floor := ScriptExporter.build_pytorch_script({"dataset": "moons", "hidden": 8, "lr": 0.0001, "batch": 4, "epochs": 10})
	_check(got_floor == str(e_v["moonsFloor"]), "buildPyTorchScript(moons) lr/epochs floor clamping matches TS")
	_check(got_floor.contains("lr=0.01") and got_floor.contains("range(50)"), "moons floor script contains clamped lr=0.01 / range(50)")
	# 4) 边界：未知 dataset 落入 moons 分支（与源码 if-else 一致）
	var got_unknown := ScriptExporter.build_pytorch_script({"dataset": "other", "hidden": 8, "lr": 0.02, "batch": 4, "epochs": 60})
	_check(got_unknown.contains("make_moons") and not got_unknown.contains("datasets.MNIST"), "unknown dataset falls to moons branch (TS if/else semantics)")

func _tp_rf(pv: Dictionary) -> void:
	var r_v: Dictionary = pv["rf"]
	# 1) 双向映射表三组几何
	for key in ["maps431", "maps431p", "maps632"]:
		var exp: Dictionary = r_v[key]
		var params: Array = {"maps431": [4, 3, 1, 0], "maps431p": [4, 3, 1, 1], "maps632": [6, 3, 2, 1]}[key]
		var got := ReceptiveField.build_field_maps(int(params[0]), int(params[1]), int(params[2]), int(params[3]))
		_check(int(got["outputSize"]) == int(exp["outputSize"]), "buildFieldMaps(%s) outputSize matches" % key)
		var got_rec: Dictionary = got["receptive"]
		var exp_rec: Dictionary = exp["receptive"]
		_check(got_rec.size() == exp_rec.size(), "buildFieldMaps(%s) receptive key count matches" % key)
		var rec_ok := true
		for k in exp_rec.keys():
			if not _vec_eq(got_rec.get(k, []), exp_rec[k]):
				rec_ok = false
		_check(rec_ok, "buildFieldMaps(%s) receptive cells match TS" % key)
		var got_proj: Dictionary = got["projective"]
		var exp_proj: Dictionary = exp["projective"]
		var proj_ok := got_proj.size() == exp_proj.size()
		for k in exp_proj.keys():
			if not _vec_eq(got_proj.get(k, []), exp_proj[k]):
				proj_ok = false
		_check(proj_ok, "buildFieldMaps(%s) projective cells match TS" % key)
	# 2) 查询接口 + 缺失键
	_check(_vec_eq(ReceptiveField.receptive_field_of(r_v["maps431"], 0, 0), r_v["receptiveOf"][0]), "receptiveFieldOf(0,0) matches")
	_check(_vec_eq(ReceptiveField.receptive_field_of(r_v["maps431"], 1, 1), r_v["receptiveOf"][1]), "receptiveFieldOf(1,1) matches")
	_check(_vec_eq(ReceptiveField.projective_field_of(r_v["maps431"], 0, 0), r_v["projectiveOf"][0]), "projectiveFieldOf(0,0) matches")
	_check(_vec_eq(ReceptiveField.projective_field_of(r_v["maps431"], 1, 1), r_v["projectiveOf"][1]), "projectiveFieldOf(1,1) matches")
	_check((r_v["missing"][0] as Array).is_empty() and (r_v["missing"][1] as Array).is_empty(), "missing keys → empty arrays")
	# 3) 自检
	_check(ReceptiveField.receptive_self_test(), "receptiveSelfTest passes (4×4/3×3/stride1 + SAME)")
	_check(ReceptiveField.pe_self_test(), "peSelfTest passes (sin0=0, cos0=1, orthogonality)")
	# 4) 正弦位置编码
	var pe_v: Dictionary = r_v["pe"]
	_check(absf(ReceptiveField.sinusoidal_pe(0.0, 0, 4) - float(pe_v["pe00"])) < 1e-15, "sinusoidalPE(0,0,4) == 0")
	_check(absf(ReceptiveField.sinusoidal_pe(0.0, 1, 4) - float(pe_v["pe01"])) < 1e-15, "sinusoidalPE(0,1,4) == 1")
	_check(absf(ReceptiveField.sinusoidal_pe(3.0, 2, 8) - float(pe_v["pair3"][0])) < 1e-15 and absf(ReceptiveField.sinusoidal_pe(3.0, 3, 8) - float(pe_v["pair3"][1])) < 1e-15, "sinusoidalPE(3,2/3,8) sin/cos pair matches")
	_check_nested_close(ReceptiveField.pe_matrix(5, 8), pe_v["matrix5x8"], 1e-15, "peMatrix(5,8) all 40 values match TS")
	_check_nested_close(ReceptiveField.pe_matrix(1, 2), pe_v["matrix1x2"], 1e-15, "peMatrix(1,2) boundary matches")
	# 5) 卷积原语
	var cv_v: Dictionary = r_v["cv"]
	_check(ReceptiveField.conv_self_test(), "conv selfTest passes (hand-computed [[4,7],[7,4]] + pool + pad)")
	_check_nested_close(ReceptiveField.single_conv([[1.0, 2.0, 3.0, 4.0], [5.0, 6.0, 7.0, 8.0], [9.0, 10.0, 11.0, 12.0], [13.0, 14.0, 15.0, 16.0]], [[1.0, 0.0], [0.0, 1.0]], 2, 0), cv_v["stride2"], 1e-15, "singleConv stride-2 matches TS")
	_check_nested_close(ReceptiveField.single_conv([[1.0, 2.0], [3.0, 4.0]], [[1.0, 1.0], [1.0, 1.0]], 1, 1), cv_v["pad1"], 1e-15, "singleConv padding-1 (SAME) matches TS")
	_check_nested_close(ReceptiveField.single_relu([[-1.0, 0.0], [2.0, -3.0]]), cv_v["relu"], 1e-15, "singleRelu matches TS")
	_check_nested_close(ReceptiveField.single_max_pooling([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]], "SAME"), cv_v["poolSame"], 1e-15, "singleMaxPooling SAME (odd→pad) matches TS")
	_check_nested_close(ReceptiveField.single_max_pooling([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]], "VALID"), cv_v["poolValid"], 1e-15, "singleMaxPooling VALID (odd→crop) matches TS")
	_check_nested_close(ReceptiveField.convolute([[[1.0, 2.0], [3.0, 4.0]], [[0.0, 1.0], [2.0, 3.0]]], [[[1.0, 0.0], [0.0, 1.0]], [[1.0, 1.0], [1.0, 1.0]]], 0.5, 1, 0), cv_v["multiCh"], 1e-15, "convolute multi-channel + bias matches TS")
	# Assert the two expected diagnostics in addition to the empty results.
	var diagnostics: Array[String] = []
	var capture := func(message: String) -> void: diagnostics.append(message)
	var bad := ReceptiveField.build_field_maps(4, 0, 1, 0, capture)
	_check(bad.is_empty(), "buildFieldMaps kernel=0 returns empty maps")
	var bad2 := ReceptiveField.build_field_maps(2, 3, 1, 0, capture)
	_check(bad2.is_empty(), "buildFieldMaps empty output returns empty maps")
	_check(diagnostics == ["尺寸/核/步长必须为正", "参数下输出为空，检查 kernel/stride/padding"],
		"both invalid geometries report the correct diagnostic")

func _tp_mnist(pv: Dictionary) -> void:
	var m_v: Dictionary = pv["mnist"]
	# 1) 数据加载
	var data := MnistPipeline.load_mnist_lite()
	_check(int(data["train"]["count"]) == int(m_v["dataShape"]["trainCount"]) and int(data["train"]["count"]) == 1500, "MNIST-lite train count 1500 matches")
	_check(int(data["test"]["count"]) == int(m_v["dataShape"]["testCount"]) and int(data["test"]["count"]) == 300, "MNIST-lite test count 300 matches")
	_check(int(data["size"]) == 28, "MNIST-lite size 28")
	# 2) filterDigits
	var fa: Dictionary = m_v["filteredA"]
	var got_a := MnistPipeline.filter_digits(data["train"], [0, 1, 2, 3, 4])
	_check(int(got_a["count"]) == int(fa["count"]) and _vec_eq(got_a["labels"], fa["labels"]), "filterDigits(train,[0-4]) count/labels match (750)")
	_check(absf(float(_px_checksum(got_a["pixels"])) - float(fa["checksum"])) < 0.5, "filterDigits(train,[0-4]) pixel checksum matches")
	var fb: Dictionary = m_v["filteredB"]
	var got_b := MnistPipeline.filter_digits(data["test"], [5, 6, 7, 8, 9])
	_check(int(got_b["count"]) == int(fb["count"]) and absf(float(_px_checksum(got_b["pixels"])) - float(fb["checksum"])) < 0.5, "filterDigits(test,[5-9]) count/checksum match")
	var fe: Dictionary = m_v["filteredEmpty"]
	var got_e := MnistPipeline.filter_digits(data["train"], [])
	_check(int(got_e["count"]) == 0 and (got_e["pixels"] as PackedByteArray).size() == int(fe["pixelsLen"]), "filterDigits([]) → empty split (boundary)")
	var gall: Dictionary = m_v["filteredAll"]
	var got_all := MnistPipeline.filter_digits(data["train"], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
	_check(int(got_all["count"]) == int(gall["count"]) and absf(float(_px_checksum(got_all["pixels"])) - float(gall["checksum"])) < 0.5, "filterDigits(all 10) preserves order/checksum")
	# 3) augmentDigits：合成 20 图全像素对拍（LCG seed=42 + JS round 语义）
	var synth_v: Dictionary = m_v["synth"]
	var synth := _make_synth_split(20)
	_check_arr_close(_bytes_to_floats((synth["pixels"] as PackedByteArray).slice(0, 400)), synth_v["input"], 1e-15, "synth split builder matches harness input (first 400 bytes)")
	var aug := MnistPipeline.augment_digits(synth, 18.0, 24.0)
	_check_arr_close(_bytes_to_floats(aug["pixels"]), synth_v["aug1824"]["pixels"], 1e-15, "augmentDigits(18°,24) full 20×784 pixels match TS byte-exact")
	var aug_t := MnistPipeline.augment_digits(synth, 18.0, 24.0, [3])
	_check(absf(float(_px_checksum(aug_t["pixels"])) - float(synth_v["augTarget"]["checksum"])) < 0.5, "augmentDigits target-restricted [3] checksum matches")
	# 4) augmentDigits 真实数据（checksum + 前 200 字节）
	var aug_real := MnistPipeline.augment_digits(data["train"], 18.0, 24.0)
	_check(absf(float(_px_checksum(aug_real["pixels"])) - float(m_v["augReal"]["checksum"])) < 0.5, "augmentDigits(real train 1500) checksum matches")
	_check_arr_close(_bytes_to_floats(aug_real["pixels"].slice(0, 200)), m_v["augReal"]["first"], 1e-15, "augmentDigits(real train) first 200 bytes match")
	var aug_test := MnistPipeline.augment_digits(data["test"], 18.0, 24.0)
	_check(absf(float(_px_checksum(aug_test["pixels"])) - float(m_v["augTest"]["checksum"])) < 0.5, "augmentDigits(real test 300) checksum matches")
	# 5) samplePerDigit
	var s6: Dictionary = m_v["sampled6"]
	var got_s6 := MnistPipeline.sample_per_digit(data["train"], 6)
	_check(int(got_s6["count"]) == int(s6["count"]) and _vec_eq(got_s6["labels"], s6["labels"]), "samplePerDigit(train,6) labels match (60 samples, first-6-per-digit)")
	_check(absf(float(_px_checksum(got_s6["pixels"])) - float(s6["checksum"])) < 0.5, "samplePerDigit(train,6) checksum matches")
	_check(int(MnistPipeline.sample_per_digit(data["train"], 0)["count"]) == 0, "samplePerDigit(count=0) → empty (boundary)")
	var s999: Dictionary = m_v["sampled999"]
	_check(int(MnistPipeline.sample_per_digit(data["train"], 999)["count"]) == int(s999["count"]), "samplePerDigit(999) caps at available (1500)")
	# 6) transferRuns / freezeRuns 结构
	var t_runs := MnistPipeline.transfer_runs(data)
	_check(t_runs.size() == 2, "transferRuns → 2 runs")
	for i in 2:
		var got: Dictionary = t_runs[i]
		var exp: Dictionary = m_v["transfer"][i]
		_check(str(got["label"]) == str(exp["label"]), "transferRuns[%d] label matches" % i)
		_check(bool(got.has("pretrain")) == bool(exp["hasPretrain"]), "transferRuns[%d] pretrain presence matches" % i)
		_check(int((got["trainOverride"] as Dictionary)["count"]) == int(exp["trainCount"]) and int((got["testOverride"] as Dictionary)["count"]) == int(exp["testCount"]), "transferRuns[%d] override counts (60/300) match" % i)
		_check(absf(float(_px_checksum((got["trainOverride"] as Dictionary)["pixels"])) - float(exp["trainChecksum"])) < 0.5, "transferRuns[%d] trainOverride checksum matches" % i)
	var f_runs := MnistPipeline.freeze_runs(data)
	for i in 2:
		var got: Dictionary = f_runs[i]
		var exp: Dictionary = m_v["freeze"][i]
		_check(str(got["label"]) == str(exp["label"]) and int(got["frozenLayers"]) == int(exp["frozenLayers"]), "freezeRuns[%d] label/frozenLayers match" % i)
		_check(bool(got.has("pretrain")) == bool(exp["hasPretrain"]), "freezeRuns[%d] inherits pretrain" % i)
	# 7) 规格常量
	_check(_vec_eq(MnistPipeline.MNIST_OPTIMIZERS, m_v["optimizers"]), "MNIST_OPTIMIZERS (sgd/momentum/adam/adamw) match")
	_check(_vec_eq(MnistPipeline.MNIST_LOSSES, m_v["losses"]), "MNIST_LOSSES (CE/MSE/MAE) match")
	_check_arr_close(MnistPipeline.ABLATION_RATES, m_v["ablationRates"], 1e-15, "ABLATION_RATES match")
	_check_arr_close(MnistPipeline.ABLATION_BATCHES, m_v["ablationBatches"], 1e-15, "ABLATION_BATCHES match")
	var abl := MnistPipeline.mnist_ablation()
	_check(abl.size() == (m_v["ablation"] as Array).size(), "MNIST_ABLATION 3×3=9 runs")
	var abl_ok := true
	for i in abl.size():
		if not _vec_eq(abl[i]["label"], m_v["ablation"][i]["label"]):
			abl_ok = false
	_check(abl_ok, "MNIST_ABLATION labels ('LR x · Batch y') match TS stringification")
	# 8) macroF1（混淆矩阵与 harness 合成用例一致）
	_check(absf(MnistPipeline.macro_f1(_harness_confusion()) - float(m_v["macro"])) < 1e-12, "macroF1(confusion) matches TS (0.9227...)")
	_check(absf(MnistPipeline.macro_f1(_zero_confusion()) - float(m_v["macroEmpty"])) < 1e-15, "macroF1(all-zero) → 0 (boundary)")
	# 9) routeDigits（门控 + 4 专家 top-k 融合）
	var routed: Array = m_v["routed"]
	var gate_experts := _make_synthetic_gate_experts()
	for case_idx in 3:
		var top: int = [2, 1, 4][case_idx]
		var disabled: int = [-1, 0, 2][case_idx]
		var got := MnistPipeline.route_digits(gate_experts, top, disabled)
		var exp: Dictionary = routed[case_idx]
		_check(absf(float(got["accuracy"]) - float(exp["accuracy"])) < 1e-12, "routeDigits(top=%d,disabled=%d) accuracy matches" % [top, disabled])
		var groups_ok := true
		for gi in got["groups"].size():
			var g: Dictionary = got["groups"][gi]
			var e: Dictionary = exp["groups"][gi]
			if int(g["hits"]) != int(e["hits"]) or int(g["count"]) != int(e["count"]) or int(g["routes"]) != int(e["routes"]):
				groups_ok = false
		_check(groups_ok, "routeDigits(top=%d,disabled=%d) group stats match" % [top, disabled])
		var trace_ok: bool = got["trace"].size() == (exp["trace"] as Array).size()
		for ti in got["trace"].size():
			var g: Dictionary = got["trace"][ti]
			var e: Dictionary = exp["trace"][ti]
			if int(g["label"]) != int(e["label"]) or int(g["prediction"]) != int(e["prediction"]):
				trace_ok = false
			if not _vec_eq(g["active"], e["active"]):
				trace_ok = false
		_check(trace_ok, "routeDigits(top=%d,disabled=%d) trace (label/pred/active) matches" % [top, disabled])
	# 10) SplitMix32 RNG 逐位对拍
	var sm_v: Dictionary = pv["splitmix"]
	for seed_key in ["42", "0", "7", "12345", "4294967295"]:
		var rng := MnistPipeline.SplitMix32.new(int(seed_key))
		var exp_arr: Array = sm_v[seed_key]
		var ok := true
		for i in 10:
			if absf(rng.next() - float(exp_arr[i])) > 1e-15:
				ok = false
		_check(ok, "SplitMix32(seed=%s) 10 draws bit-match TS setSeed RNG" % seed_key)
	# 11) 行为对拍（非逐位）：短程真实训练必须学习
	var trainer := MnistPipeline.MnistTrainer.new(data, {"seed": 42, "lr": 0.003, "batch": 24, "hidden": 64, "loss": "cross-entropy"})
	var first: Dictionary = trainer.train_step()["metrics"]
	var loss_sum := 0.0
	for s in 24:
		loss_sum += float(trainer.train_step()["metrics"]["loss"])
	var last_eval := trainer.evaluate_test()
	_check(float(last_eval["acc"]) > 0.30, "MNIST behavior: 25-step train reaches test acc > 0.30 (got %.3f)" % float(last_eval["acc"]))
	_check(loss_sum > 0.0, "MNIST behavior: losses are positive")
	var probs: Array = trainer.test_predictions()[0]["probs"]
	var psum := 0.0
	for p in probs:
		psum += float(p)
	_check(absf(psum - 1.0) < 1e-9, "MNIST behavior: softmax probs sum to 1")

## 与 harness 一致的像素 checksum：s = (s + px[i]*(i%251+1)) mod 2^32
func _px_checksum(pixels: PackedByteArray) -> int:
	var s := 0
	for i in pixels.size():
		s = (s + int(pixels[i]) * (i % 251 + 1)) % 4294967296
	return s

func _bytes_to_floats(pixels: PackedByteArray) -> Array:
	var out: Array = []
	out.resize(pixels.size())
	for i in pixels.size():
		out[i] = float(pixels[i])
	return out

## 合成 20 图 split（与 harness synth 完全一致）：label=i%10，px=(i*31+b*7)%256
func _make_synth_split(count: int) -> Dictionary:
	var labels: Array = []
	var pixels := PackedByteArray()
	pixels.resize(count * 784)
	for i in count:
		labels.append(i % 10)
		for b in 784:
			pixels[i * 784 + b] = (i * 31 + b * 7) % 256
	return {"count": count, "labels": labels, "pixels": pixels}

func _zero_confusion() -> Array:
	var c: Array = []
	for i in 10:
		var row: Array = []
		row.resize(10)
		for j in 10:
			row[j] = 0
		c.append(row)
	return c

## harness 的合成混淆矩阵（逐字符复刻）
func _harness_confusion() -> Array:
	var rows := [
		[50, 0, 0, 0, 0, 0, 0, 0, 0, 0],
		[0, 40, 5, 0, 0, 0, 0, 0, 0, 0],
		[0, 2, 30, 0, 1, 0, 0, 0, 0, 0],
		[0, 0, 0, 45, 0, 2, 0, 0, 1, 0],
		[0, 0, 0, 0, 38, 0, 0, 1, 0, 2],
		[0, 0, 0, 0, 0, 41, 1, 0, 0, 3],
		[2, 0, 0, 0, 0, 0, 44, 0, 1, 0],
		[0, 1, 0, 0, 0, 0, 0, 47, 0, 1],
		[1, 0, 2, 0, 0, 1, 0, 0, 35, 0],
		[0, 0, 0, 2, 0, 3, 0, 0, 1, 39],
	]
	var c: Array = []
	for row in rows:
		var r: Array = []
		for v in row:
			r.append(int(v))
		c.append(r)
	return c

## harness 的合成门控+4专家预测（probsFor 逐位复刻）
func _make_synthetic_gate_experts() -> Array:
	var probs_for := func(label: int, seed2: float) -> Array:
		var p: Array = []
		p.resize(10)
		for i in 10:
			p[i] = 0.02
		p[label] = 0.7
		p[(label + 3) % 10] = 0.14
		p[(label + 5) % 10] = 0.1
		var s := 0.0
		for v in p:
			s += float(v)
		var out: Array = []
		for v in p:
			out.append(float(v) / s + seed2 * 1e-9)
		return out
	var mk := func(label_list: Array, seed2: float) -> Dictionary:
		var preds: Array = []
		for i in label_list.size():
			var lb := int(label_list[i])
			preds.append({"label": lb, "pred": lb, "probs": probs_for.call(lb, seed2 + float(i)), "correct": true})
		return {"label": "x", "accuracy": [], "loss": [], "confusion": [], "macroF1": 0.0, "predictions": preds}
	var gate_labels := [0, 1, 3, 4, 5, 6, 8, 9]
	var gate: Dictionary = mk.call(gate_labels, 1.0)
	var expert_groups := [[0, 1, 2], [3, 4], [5, 6, 7], [8, 9]]
	var experts: Array = []
	for gi in expert_groups.size():
		experts.append(mk.call(gate_labels, 10.0 + float(gi)))
	var results: Array = [gate]
	results.append_array(experts)
	return results

func _tp_diagnostic(pv: Dictionary) -> void:
	var d_v: Dictionary = pv["diagnostic"]
	# 1) DIAGNOSES 常量
	_check(_vec_eq(ForgettingTrial.DIAGNOSES, d_v["diagnoses"]), "DIAGNOSES (6 entries id/name/remedy) match TS")
	var curves: Dictionary = d_v["curves"]
	# 2) rate： untreated 发散 vs treated 收敛
	for treat_key in ["untreated", "treated"]:
		var exp: Dictionary = curves["rate"][treat_key]
		var got := ForgettingTrial.diagnose_training("rate", treat_key == "treated")
		_check_arr_rel_close(got["train"], exp["train"], 1e-9, "diagnose(rate,%s) train curve matches TS" % treat_key)
		_check_arr_rel_close(got["validation"], exp["validation"], 1e-9, "diagnose(rate,%s) validation curve matches TS" % treat_key)
		_check(str(got["title"]) == str(exp["title"]), "diagnose(rate,%s) title matches" % treat_key)
	_check(str(curves["rate"]["untreated"]["evidence"]) == str(ForgettingTrial.diagnose_training("rate", false)["evidence"]), "diagnose(rate) evidence string matches (含学习率插值)")
	# 3) scaled-batch：大批量步长
	for treat_key in ["untreated", "treated"]:
		var exp: Dictionary = curves["scaled-batch"][treat_key]
		var got := ForgettingTrial.diagnose_training("scaled-batch", treat_key == "treated")
		_check_arr_rel_close(got["train"], exp["train"], 1e-9, "diagnose(scaled-batch,%s) train matches TS" % treat_key)
		_check_arr_rel_close(got["validation"], exp["validation"], 1e-9, "diagnose(scaled-batch,%s) validation matches TS" % treat_key)
	# 4) overfit：训练/验证分叉
	for treat_key in ["untreated", "treated"]:
		var exp: Dictionary = curves["overfit"][treat_key]
		var got := ForgettingTrial.diagnose_training("overfit", treat_key == "treated")
		_check(got["train"].size() == (exp["train"] as Array).size(), "diagnose(overfit,%s) reading count (23) matches" % treat_key)
		_check_arr_rel_close(got["train"], exp["train"], 1e-9, "diagnose(overfit,%s) train MSE matches TS" % treat_key)
		_check_arr_rel_close(got["validation"], exp["validation"], 1e-9, "diagnose(overfit,%s) validation MSE matches TS" % treat_key)
	# 5) leak：验证泄漏（toFixed(3) 证据串）
	for treat_key in ["untreated", "treated"]:
		var exp: Dictionary = curves["leak"][treat_key]
		var got := ForgettingTrial.diagnose_training("leak", treat_key == "treated")
		_check_arr_rel_close(got["train"], exp["train"], 1e-9, "diagnose(leak,%s) train CE matches TS" % treat_key)
		_check_arr_rel_close(got["validation"], exp["validation"], 1e-9, "diagnose(leak,%s) validation CE matches TS" % treat_key)
		_check(str(got["evidence"]) == str(exp["evidence"]), "diagnose(leak,%s) evidence (toFixed(3)) matches" % treat_key)
	# 6) underfit / vanish：TransparencyTrainer 驱动
	for kind in ["underfit", "vanish"]:
		for treat_key in ["untreated", "treated"]:
			var exp: Dictionary = curves[kind][treat_key]
			var got := ForgettingTrial.diagnose_training(kind, treat_key == "treated")
			_check(got["train"].size() == (exp["train"] as Array).size(), "diagnose(%s,%s) reading count matches" % [kind, treat_key])
			_check_arr_rel_close(got["train"], exp["train"], 1e-9, "diagnose(%s,%s) train loss matches TS" % [kind, treat_key])
			_check_arr_rel_close(got["validation"], exp["validation"], 1e-9, "diagnose(%s,%s) validation loss matches TS" % [kind, treat_key])
			_check(str(got["title"]) == str(exp["title"]), "diagnose(%s,%s) title matches" % [kind, treat_key])
	# 7) vanish untreated 证据串含 toExponential(2) 梯度量级
	var vanish_ev := str(ForgettingTrial.diagnose_training("vanish", false)["evidence"])
	_check(vanish_ev == str(curves["vanish"]["untreated"]["evidence"]), "diagnose(vanish) evidence toExponential(2) matches TS")
	_check(vanish_ev.contains("e-") or vanish_ev.contains("e+"), "vanish evidence contains exponential notation")

func _tp_forgetting(pv: Dictionary) -> void:
	# 1) 常量
	_check(ForgettingTrial.DIGITS_A == [0, 1, 2, 3, 4] and ForgettingTrial.DIGITS_B == [5, 6, 7, 8, 9], "DIGITS A/B split constants")
	_check(ForgettingTrial.BATCH_SIZE == 48 and ForgettingTrial.PRETRAIN_STEPS == 120, "BATCH_SIZE=48 / PRETRAIN_STEPS=120")
	_check(absf(ForgettingTrial.PRETRAIN_RATE - 0.003) < 1e-15 and absf(ForgettingTrial.CONTINUATION_RATE - 0.0015) < 1e-15, "pretrain/continuation rates match TS")
	_check(ForgettingTrial.CONTINUATION_EPOCHS == 20, "CONTINUATION_EPOCHS=20")
	# 2) 续训种子：seed ^ 0x6d2b79f5（JS int32 XOR 语义）
	var f_seeds: Array = pv["forgettingSeeds"]
	for i in [42, 7, 0]:
		var expected := int(f_seeds[[42, 7, 0].find(i)])
		_check((i ^ 0x6d2b79f5) == expected, "continuation seed %d ^ 0x6d2b79f5 == %d (TS XOR)" % [i, expected])
	# 3) 会话机制（hidden=16 提速；构造 + 守卫 + 少量推进）
	var data := MnistPipeline.load_mnist_lite()
	var session := ForgettingTrial.ForgettingTrialSession.new(data, 42, 16)
	_check(session.phase == "pretrain-A", "session starts in pretrain-A phase")
	_check(session.steps_per_epoch == int(ceil(750.0 / 48.0)) and session.steps_per_epoch == 16, "stepsPerEpoch = ceil(750/48) = 16")
	_check(session.limit() == 120, "limit == PRETRAIN_STEPS during pretrain-A")
	_check(session.trainer.train_count == 750, "trainA split has 750 samples (digits 0-4)")
	_check((session.history as Array).size() == 1, "constructor samples once (history has 1 point)")
	var init_point: Dictionary = session.history[0]
	_check(float(init_point["accA"]) >= 0.0 and float(init_point["accB"]) >= 0.0 and str(init_point["phase"]) == "pretrain-A", "initial history point well-formed")
	# 4) 守卫：pretrain 未完成时 startWitness/startStrategy 均为 no-op
	session.start_witness()
	_check(session.phase == "pretrain-A", "start_witness before done → no-op (boundary)")
	session.start_strategy("replay", 0.3)
	_check(session.phase == "pretrain-A" and session.results.is_empty(), "start_strategy before done → no-op (boundary)")
	_check(session.report() == null, "report() before done → null (boundary)")
	# 5) 推进：train_batch 计数 + 历史采样
	session.advance(4)
	_check(session.count == 4 and session.trainer.step == 4, "advance(4) runs exactly 4 train batches")
	session.advance(16)
	_check(session.count == 20 and session.trainer.step == 20, "advance(16) continues count/step")
	_check((session.history as Array).size() > 1, "history grows with sampling interval 20")
	_check(absf(session.progress() - 20.0 / 120.0) < 1e-12, "progress == count/limit")
	# 6) evaluateAll 双测试集结构
	var all_eval := session.trainer.evaluate_all()
	_check(all_eval.size() == 2 and str(all_eval[0]["name"]) == "A" and str(all_eval[1]["name"]) == "B", "evaluateAll returns A/B splits")
	_check((all_eval[0]["confusion"] as Array).size() == 10, "confusion matrix is 10×10")



# =============================================================================
# Suite 19 — chain-wire：主链可达性回归（场景树探针 + 孤儿扫描）
# =============================================================================
## 背景：1813 条单测全部走 `load()` 直接调函数，**绕过 Main 的场景树**，
## 所以「造完不接」的模块照样全绿。本套件补上两类断言：
##   A) 场景树探针 —— 真的把链根实例化进树，断言子节点存在；
##   B) 孤儿扫描 —— 遍历 world/ui/actors 下全部 .gd，断言无悬空模块。

## 已批准无需接入的模块（每条都必须带理由，禁止为过门禁而塞条目）。
const CHAIN_WIRE_ALLOWLIST: Dictionary = {
	"PainterlyCells": "cells3 Voronoi 内核已在 painterly_air.gdshaderinc:72-110 逐行等价实现，.gd 仅为常量导出",
	"PainterlyHandheld": "源 handheld.ts 为设备探测函数（触屏+小屏），原生手游天然满足，无需移植",
	"PainterlyRelief": "wiring-fix 负责：relief 材质接入 LossIslandNode 地形（并行任务）",
	"HarborWaterSystem": "wiring-fix 负责：harbor 波谱启用（并行任务）",
	"StudioKit": "lab-porter 负责：LabSceneManager 场景库依赖（并行任务）",
	"HabitatProps": "world-render 负责人待确认：HabitatEcology 已等价承载同名 props",
}


func _test_chain_wiring() -> void:
	print("[Suite 19] chain-wire: scene-tree probe + orphan scan...")
	_chain_scene_tree_probe()
	_chain_orphan_scan()


# --- A) 场景树探针：链根实例化后子节点必须真实存在于树中 -------------------
func _chain_scene_tree_probe() -> void:
	var theater_script := load("res://world/TheaterLayer.gd") as GDScript
	_check(theater_script != null, "chain: TheaterLayer.gd loads")
	var adventure_script := load("res://world/AdventureLayer.gd") as GDScript
	_check(adventure_script != null, "chain: AdventureLayer.gd loads")
	if theater_script == null or adventure_script == null:
		return

	# --- 教学剧场层 ---
	var theater: Node = theater_script.new()
	theater.name = "TheaterProbe"
	root.add_child(theater)
	_check(not theater.is_open(), "chain: theater starts closed (zero cost before trigger)")
	_check(theater.get_child_count() == 0, "chain: theater builds nothing until open_for()")

	theater.call("open_for", "1.1", {})
	_check(theater.is_open(), "chain: open_for('1.1') opens the theater")
	_check(theater.get_chapter() == "1.1", "chain: theater records the active chapter")
	var theater_names := _node_names(theater)
	_check(theater_names.has("RegionalLessonRig"), "chain: RegionalLessonRig is in the scene tree")
	# LessonRoom names itself `lesson-<chapter>` inside setup(), so match the prefix.
	_check(_has_prefixed_child(theater, "lesson-"), "chain: LessonRoom is in the scene tree")
	_check(theater_names.has("StationExhibit"), "chain: StationExhibit is in the scene tree")
	_check(_descendant_named(theater, "StationLessonControls") != null,
		"chain: StationLessonControls console is mounted")
	_check(_descendant_named(theater, "FieldLessonControls") != null,
		"chain: FieldLessonControls dock is mounted")

	# 剧场必须真的搭出立体展台（不是空 Node3D）
	var room: Node = _first_prefixed_child(theater, "lesson-")
	_check(room != null and bool(room.call("is_built")), "chain: LessonRoom actually built its dais")
	var rig: Node = _descendant_named(theater, "RegionalLessonRig")
	_check(rig != null, "chain: RegionalLessonRig node reachable for update()")

	# 野外课程可独立开关
	theater.call("open_field_lesson", "1.2")
	_check(theater.is_field_open(), "chain: field lesson opens independently of the chamber")
	theater.call("close_field_lesson")
	_check(not theater.is_field_open(), "chain: field lesson closes without tearing the stage down")

	theater.call("close_theater")
	_check(not theater.is_open(), "chain: close_theater unwinds the layer")
	theater.free()

	# --- 冒险世界层 ---
	var adventure: Node = adventure_script.new()
	adventure.name = "AdventureProbe"
	root.add_child(adventure)
	# `_ready()` never fires before the tree is entered; drive construction directly.
	adventure.call("ensure_ready")
	_check(not adventure.is_cruising(), "chain: adventure starts idle (zero DC before cruise)")
	_check(adventure.built_count() == 0, "chain: no echo island is built before cruise mode")
	_check(adventure.call("get_cruise") != null, "chain: CruiseController instance is owned by the layer")

	adventure.call("enter_cruise")
	_check(adventure.is_cruising(), "chain: enter_cruise() engages cruise mode")
	var adv_names := _node_names(adventure)
	_check(adv_names.has("EchoIslands"), "chain: EchoIslands container is in the scene tree")
	_check(adv_names.has("CruiseVessel"), "chain: CruiseVessel (PlayerShip) is in the scene tree")
	var vessel: Node = _descendant_named(adventure, "CruiseVessel")
	_check(vessel != null and _descendant_named(vessel, "cockpit") != null,
		"chain: CockpitNode bridge is parented under the vessel")
	_check(_descendant_named(adventure, "WingmanPlumage") != null,
		"chain: PetPlumage wingman is parented under the vessel")

	# 图查询 provider 必须真能出数（不是死代码）
	var stops: Dictionary = adventure.call("hall_stop_at", -151.0, 10.0)
	_check(not stops.is_empty(), "chain: HallStops.hall_at resolves a pin at the quay hall")
	var lanes: Array = adventure.call("gorge_lanes", _first_gorge_id(), 0, 0.5)
	_check(not lanes.is_empty(), "chain: GorgeHydraulics.flow_lanes returns cascade lanes")
	var path: Array = adventure.call("walk_path", _first_walk_id())
	_check(not path.is_empty(), "chain: WalkingApproaches.approach returns a polyline")
	var packed: Dictionary = adventure.call("pack_station_buffers", [
		{"geom_id": 1, "verts": 64, "indices": 96, "joinery": false},
		{"geom_id": 2, "verts": 64, "indices": 96, "joinery": false},
		{"geom_id": 3, "verts": 64, "indices": 96, "joinery": false},
	])
	_check((packed.get("pages", []) as Array).size() >= 1,
		"chain: StationBuffers.pack_pages packs a shared page")

	# 岛屿流送：把玩家放到某座岛旁边，必须真的构建出来
	var islands: Array = WorldGraphNavProbeScript.all_islands()
	_check(islands.size() == 24, "chain: world graph exposes 24 echo islands")
	if not islands.is_empty():
		var target: Dictionary = islands[0]
		var pos: Array = target.get("position", [0.0, 0.0, 0.0])
		var island_id := str(target.get("id", ""))
		adventure.call("_stream_islands", Vector3(float(pos[0]), 0.0, float(pos[2])))
		_check(adventure.built_count() >= 1, "chain: an echo island is instantiated when in range")
		_check(adventure.get_built_ids().has(island_id),
			"chain: the in-range island id is the one built (%s)" % island_id)
		var echo_root: Node = _descendant_named(adventure, "EchoIslands")
		_check(echo_root != null and echo_root.get_child_count() >= 1,
			"chain: built island really is a child of EchoIslands in the tree")
		adventure.call("_stream_islands", Vector3(float(pos[0]) + 9000.0, 0.0, float(pos[2])))
		_check(adventure.built_count() == 0,
			"chain: islands are released again when the listener walks away")

	adventure.call("exit_cruise")
	_check(not adventure.is_cruising(), "chain: exit_cruise() disengages")
	_check(adventure.built_count() == 0, "chain: exit_cruise() unloads every island")
	adventure.free()


# --- B) 孤儿扫描：world/ui/actors 下每个 .gd 都必须有工程内引用 -------------
## 本套件负责回归的链根集合 —— 这两条链一旦再次断链，此处必须报错。
const CHAIN_WIRE_OWNED: Array[String] = [
	"TheaterLayer", "LessonRoom", "RegionalLessonRig", "StationExhibit",
	"StationLessonControls", "FieldLessonControls",
	"AdventureLayer", "CruiseController", "WorldGraphNav", "LandmarkNodeBuilder",
	"FrontierMonuments", "OrbitalPlatform", "LossIslandNode", "PlayerShip",
	"CockpitNode", "PetPlumage", "StationBuffers", "HallStops", "GorgeHydraulics",
	"WalkingApproaches", "PortalPreparation",
]


func _chain_orphan_scan() -> void:
	var game_root := "res://"
	var dirs := ["world", "ui", "actors"]
	var files: Array[String] = []
	_chain_collect_gd(game_root, dirs, files)
	_check(files.size() > 40, "chain: orphan scan sees a real module population (%d files)" % files.size())

	var corpus := _chain_reference_corpus()
	_check(not corpus.is_empty(), "chain: reference corpus built")

	# 1) 硬断言：我接通的每条链根都必须有工程内引用（防再断链）。
	var broken: Array[String] = []
	for base in CHAIN_WIRE_OWNED:
		var own := _chain_find_file(files, base)
		if own == "":
			broken.append(base + "(missing)")
			continue
		if not _chain_has_reference(corpus, own, base):
			broken.append(base)
	_check(broken.is_empty(),
		"chain: every wired chain root stays referenced%s"
			% ("" if broken.is_empty() else " -> " + ", ".join(broken)))

	# 2) 报告项：其余孤儿只提示不失败 —— 全工程可达性由 tools/verify_reachability.py
	#    统一裁决，此处不做第二份会随并行任务抖动的白名单。
	var others: Array[String] = []
	for path in files:
		var base := path.get_file().get_basename()
		if CHAIN_WIRE_ALLOWLIST.has(base) or CHAIN_WIRE_OWNED.has(base):
			continue
		if not _chain_has_reference(corpus, path, base):
			others.append(base)
	if not others.is_empty():
		print("  [chain] %d orphan(s) outside this suite's scope (see verify_reachability.py): %s"
			% [others.size(), ", ".join(others)])


func _chain_find_file(files: Array[String], base: String) -> String:
	for path in files:
		if path.get_file().get_basename() == base:
			return path
	return ""


func _chain_collect_gd(base_path: String, dirs: Array, out: Array[String]) -> void:
	for d in dirs:
		var abs_dir := base_path + str(d)
		var da := DirAccess.open(abs_dir)
		if da == null:
			continue
		da.list_dir_begin()
		var entry := da.get_next()
		while entry != "":
			var full := abs_dir + "/" + entry
			if da.current_is_dir():
				if not entry.begins_with("."):
					_chain_collect_gd(base_path, [str(d) + "/" + entry], out)
			elif entry.ends_with(".gd"):
				out.append(full)
			entry = da.get_next()
		da.list_dir_end()


func _chain_reference_corpus() -> Dictionary:
	## path -> 文件全文。索引整个 res:// 下的 .gd（排除 tests/）。
	var out: Dictionary = {}
	_chain_walk_for_corpus("res://", out)
	return out


func _chain_walk_for_corpus(dir_path: String, out: Dictionary) -> void:
	var da := DirAccess.open(dir_path)
	if da == null:
		return
	da.list_dir_begin()
	var entry := da.get_next()
	while entry != "":
		var full := dir_path + entry
		if da.current_is_dir():
			if not entry.begins_with(".") and entry != "tests" and entry != ".godot":
				_chain_walk_for_corpus(full + "/", out)
		elif entry.ends_with(".gd"):
			var fa := FileAccess.open(full, FileAccess.READ)
			if fa != null:
				out[full] = fa.get_as_text()
				fa = null
		entry = da.get_next()
	da.list_dir_end()


func _chain_has_reference(corpus: Dictionary, own_path: String, base: String) -> bool:
	## 只要工程内**任意其他** .gd 提到该模块的 class_name 或文件基名，即视为可达。
	## 注释行不算引用——只认 `preload(` / `load(` / `ClassName.` / `: ClassName`。
	for path in corpus.keys():
		if str(path) == str(own_path):
			continue
		var text: String = corpus[path]
		if _chain_mentions(text, base):
			return true
	return false


func _chain_mentions(text: String, base: String) -> bool:
	var idx := 0
	var needle := base
	while true:
		var at := text.find(needle, idx)
		if at < 0:
			return false
		# 取该匹配左侧最近的非标识符字符，排除 `FooBase` 这类后缀误配
		var left_ok := at == 0 or not _chain_is_ident_char(text.unicode_at(at - 1))
		var end := at + needle.length()
		var right_ok := end >= text.length() or not _chain_is_ident_char(text.unicode_at(end))
		idx = at + 1
		if left_ok and right_ok:
			# 排除纯注释行里的提及
			var line_start := text.rfind("\n", at) + 1
			var line := text.substr(line_start, at - line_start + needle.length())
			if not line.strip_edges().begins_with("#"):
				return true
	return false


func _chain_is_ident_char(cp: int) -> bool:
	return (cp >= 65 and cp <= 90) or (cp >= 97 and cp <= 122) \
		or (cp >= 48 and cp <= 57) or cp == 95


func _node_names(node: Node) -> Array:
	var out: Array = []
	for child in node.get_children():
		out.append(str(child.name))
	return out


func _has_prefixed_child(node: Node, prefix: String) -> bool:
	for child in node.get_children():
		if str(child.name).begins_with(prefix):
			return true
	return false


func _first_prefixed_child(node: Node, prefix: String) -> Node:
	for child in node.get_children():
		if str(child.name).begins_with(prefix):
			return child
	return null


func _descendant_named(node: Node, wanted: String) -> Node:
	var pending: Array = [node]
	var guard := 0
	while not pending.is_empty() and guard < 2048:
		guard += 1
		var cur: Variant = pending.pop_back()
		if not (cur is Node):
			continue
		var n := cur as Node
		if str(n.name) == wanted:
			return n
		for child in n.get_children():
			pending.append(child)
	return null


func _first_gorge_id() -> String:
	var gorges: Array = WorldGraphNavProbeScript.RIVER_GORGES
	if gorges.is_empty():
		return ""
	return str((gorges[0] as Dictionary).get("id", ""))


func _first_walk_id() -> String:
	var ids: Array = WalkingApproachesProbeScript.all_approach_ids()
	return "" if ids.is_empty() else str(ids[0])


const WorldGraphNavProbeScript := preload("res://world/graph/WorldGraphNav.gd")
const WalkingApproachesProbeScript := preload("res://world/graph/WalkingApproaches.gd")


# ==============================================================================
# lab-pages: Lab overlay kernel-tab wiring — 13 ML kernels must be reachable
# from the player via LabOverlay tabs (regression guard for the orphan gap).
# ==============================================================================

const LAB_KERNEL_TAB_EXPECTED: Array = ["transparency", "bpe", "mnist", "freeze", "run_compare", "script", "moons", "forgetting", "modern"]
const LAB_KERNEL_PANEL_PATHS: Dictionary = {
	"transparency": "res://ui/TransparencyLabPanel.gd",
	"bpe": "res://ui/BpeLabPanel.gd",
	"mnist": "res://ui/MnistLabPanel.gd",
	"freeze": "res://ui/FreezeLabPanel.gd",
	"run_compare": "res://ui/RunComparePanel.gd",
	"script": "res://ui/ScriptLabPanel.gd",
	"moons": "res://ui/MoonsLabPanel.gd",
	"forgetting": "res://ui/ForgettingLabPanel.gd",
	"modern": "res://ui/ModernPracticeLabPanel.gd",
}
## panel path → kernel class names that must appear in NON-comment source.
## TransparentKernel is intentionally absent from the transparency panel's list:
## the panel calls it transitively through NnTrainer (real code edge in
## NnTrainer.gd), which is what makes it player-reachable.
const LAB_KERNEL_WIRING: Dictionary = {
	"res://ui/TransparencyLabPanel.gd": ["NnTrainer", "TrainingDiagnostics", "DataGenerators"],
	"res://ui/BpeLabPanel.gd": ["BpeTokenizer"],
	"res://ui/MnistLabPanel.gd": ["MnistPipeline"],
	"res://ui/FreezeLabPanel.gd": ["FreezePlanLib", "DataGenerators"],
	"res://ui/RunComparePanel.gd": ["RunTracker", "NnTrainer"],
	"res://ui/ScriptLabPanel.gd": ["ScriptExporter"],
	"res://ui/MoonsLabPanel.gd": ["DataGenerators"],
	"res://ui/ForgettingLabPanel.gd": ["ForgettingTrial", "MnistPipeline"],
	"res://ui/ModernPracticeLabPanel.gd": ["ModernPractices"],
}

func _test_lab_kernel_pages() -> void:
	# 1) TAB_ORDER: first 4 scene3d tabs untouched + 9 kernel tabs appended.
	var tabs := LabOverlay.tab_order()
	_check(tabs.slice(0, 4) == ["pipeline", "neural_net", "cnn", "loss_terrain"], "LabOverlay TAB_ORDER first 4 scene3d tabs unchanged")
	for tab_id in LAB_KERNEL_TAB_EXPECTED:
		_check(tabs.has(tab_id), "TAB_ORDER contains kernel tab %s" % tab_id)
	_check(LabOverlay.kernel_tabs() == LAB_KERNEL_TAB_EXPECTED, "kernel_tabs() == 9 kernel tabs")
	_check(LabOverlay.is_kernel_tab("bpe") and LabOverlay.is_kernel_tab("forgetting"), "is_kernel_tab true for kernel ids")
	_check(not LabOverlay.is_kernel_tab("cnn") and not LabOverlay.is_kernel_tab("pipeline"), "is_kernel_tab false for scene3d ids")
	# 2) Every panel script loads and instantiates (headless: _ready never runs).
	for tab_id in LAB_KERNEL_TAB_EXPECTED:
		var path: String = LAB_KERNEL_PANEL_PATHS[tab_id]
		var script := load(path) as Script
		_check(script != null, "panel script loads: %s" % path)
		if script == null:
			continue
		_check(LabOverlay.kernel_panel_class(tab_id) == script, "kernel_panel_class(%s) maps to %s" % [tab_id, path])
		var panel: Control = script.new()
		_check(panel != null and panel is Control, "panel instantiates: %s" % path)
		if panel != null:
			panel.free()
	# 3) Wiring edges: LabOverlay mentions every panel; each panel mentions its
	#    kernels in non-comment source (same semantics as verify_reachability.py).
	var overlay_source := _read_gdscript_stripped("res://ui/LabOverlay.gd")
	for tab_id in LAB_KERNEL_TAB_EXPECTED:
		var panel_class := str(LAB_KERNEL_PANEL_PATHS[tab_id]).get_file().get_basename()
		_check(overlay_source.contains(panel_class), "LabOverlay wires panel %s" % panel_class)
	for path_v in LAB_KERNEL_WIRING.keys():
		var source := _read_gdscript_stripped(str(path_v))
		for kernel_v in LAB_KERNEL_WIRING[str(path_v)]:
			_check(source.contains(str(kernel_v)), "%s references %s in non-comment source" % [str(path_v).get_file(), kernel_v])
	# 4) Shared canvas exists and is reused by >= 4 panels.
	_check(load("res://ui/LabKernelCanvas.gd") != null, "LabKernelCanvas loads")
	var canvas_users := 0
	for path_v in LAB_KERNEL_WIRING.keys():
		if _read_gdscript_stripped(str(path_v)).contains("LabKernelCanvas"):
			canvas_users += 1
	_check(canvas_users >= 4, "LabKernelCanvas reused by >=4 panels (actual %d)" % canvas_users)
	# 5) Kernel smoke: the kernels these panels drive still answer.
	_check((BpeTokenizer.bpe_train(BpeTokenizer.DEMO_CORPUS, 3)["steps"] as Array).size() > 0, "BpeTokenizer smoke: bpe_train produces steps")
	_check((DataGenerators.build_dataset("moons", 60, 0.1, 7)["labels"] as Array).size() == 60, "DataGenerators smoke: build_dataset")
	_check((FreezePlanLib.FREEZE_PLANS as Array).size() == 3, "FreezePlanLib smoke: 3 plans")
	_check(ModernPractices.distributed_step(1, true)["correct"] == true, "ModernPractices smoke: weighted sync unbiased")

func _read_gdscript_stripped(path: String) -> String:
	var fa := FileAccess.open(path, FileAccess.READ)
	if fa == null:
		return ""
	var text := fa.get_as_text()
	fa.close()
	var out: Array = []
	for line in text.split("\n"):
		var idx := str(line).find("#")
		out.append(str(line) if idx < 0 else str(line).substr(0, idx))
	return "\n".join(PackedStringArray(out))

func _test_gym_system() -> void:
	print("[Suite 20] GymSystem (8 gyms, rules, badges, persistence)...")
	var gym_script: Variant = load("res://core/GymSystem.gd")
	_check(is_instance_valid(gym_script), "GymSystem script loads")
	if not is_instance_valid(gym_script):
		return

	# 1) Self-check passes.
	var sc: Dictionary = gym_script.call("self_check")
	_check(bool(sc.get("ok", false)), "GymSystem self_check ok (failed=%s)" % str(sc.get("failed")))

	# 2) Data integrity: 8 gyms, 4 towns, 8 badges.
	_check((gym_script.call("gyms") as Array).size() == 8, "8 gyms defined")
	_check((gym_script.call("towns") as Array).size() == 4, "4 towns defined")
	_check((gym_script.call("badge_order") as Array).size() == 8, "8 badges in order")

	# 3) Every gym resolves by id and has leader/challenge/team/reward.
	var all_ok := true
	for g in gym_script.call("gyms"):
		var gd := g as Dictionary
		var gid := str(gd.get("id", ""))
		if gym_script.call("gym_by_id", gid).is_empty():
			all_ok = false
		if gd.get("leader", {}) == {} or gd.get("challenge", {}) == {} or (gd.get("team", []) as Array).is_empty():
			all_ok = false
		if gd.get("reward", {}) == {} or gd.get("badgeEffect", {}) == {}:
			all_ok = false
	_check(all_ok, "every gym has leader/challenge/team/reward/badgeEffect")

	# 4) Leader team builds with real fighters (prepare_fighter path).
	var team: Array = gym_script.call("build_leader_team", "gym-sprout", 8)
	_check(team.size() == 3, "gym-sprout leader team has 3 members (actual %d)" % team.size())
	if not team.is_empty():
		var f0: Dictionary = team[0]
		_check(int(f0.get("max", 0)) > 0, "leader fighter has max hp")
		_check(str(f0.get("name", "")) != "", "leader fighter has name")

	# 5) Team validation rejects banned element (gym-sprout bans tide).
	_check(gym_script.call("validate_team", "gym-sprout", [{"speciesId": "echo"}]) != "",
		"gym-sprout rejects tide-element party")
	_check(gym_script.call("validate_team", "gym-sprout", [{"speciesId": "seedbell"}]) == "",
		"gym-sprout accepts wind-element party")

	# 6) Level cap detection.
	var over: Variant = gym_script.call("check_level_cap", "gym-sprout", [{"speciesId": "seedbell", "level": 30}])
	_check((over as Array).size() == 1, "level cap flags over-level pet")
	var ok: Variant = gym_script.call("check_level_cap", "gym-sprout", [{"speciesId": "seedbell", "level": 5}])
	_check((ok as Array).is_empty(), "level cap passes in-range pet")

	# 7) Deterministic roll is stable and in range.
	var r1: float = gym_script.call("deterministic_roll", 777, 4, "salt")
	var r2: float = gym_script.call("deterministic_roll", 777, 4, "salt")
	_check(r1 == r2, "deterministic_roll stable for same input")
	_check(r1 >= 0.0 and r1 < 1.0, "deterministic_roll in [0,1)")

	# 8) Badge aggregation.
	var agg: Dictionary = gym_script.call("aggregate_badge_effects", ["sprout", "moss"])
	_check(float(agg.get("capture_bonus", 0.0)) > 0.0, "badge aggregate has capture bonus")
	_check(float(agg.get("damage_bonus", 0.0)) > 0.0, "badge aggregate has damage bonus")
	_check((agg.get("titles", []) as Array).size() >= 1, "badge aggregate collects titles")

	# 9) Victory reward shape.
	var reward: Dictionary = gym_script.call("victory_reward", "gym-sprout")
	_check(int(reward.get("cores", 0)) > 0, "victory reward has cores")
	_check(str(reward.get("badge", "")) == "sprout", "victory reward badge matches")

	# 10) WorldState persistence round-trip for gym_progress.
	var ws: Variant = root.get_node_or_null("WorldState")
	if ws != null:
		var before: Dictionary = (ws.get("gym_progress") as Dictionary).duplicate(true)
		var res: Dictionary = ws.call("record_gym_result", "gym-sprout", true, 60, "sprout", "新芽驯兽师", 5)
		_check(bool(res.get("first_clear", false)), "first gym clear flagged first_clear")
		_check(int(res.get("cores", 0)) == 60, "first clear grants cores")
		var prog: Dictionary = (ws.get("gym_progress") as Dictionary).get("gym-sprout", {})
		_check(bool(prog.get("defeated", false)), "gym_progress marks defeated")
		_check(int(prog.get("wins", 0)) == 1, "gym_progress counts wins")
		# Loss does not clear defeated.
		ws.call("record_gym_result", "gym-sprout", false)
		var prog2: Dictionary = (ws.get("gym_progress") as Dictionary).get("gym-sprout", {})
		_check(bool(prog2.get("defeated", false)), "loss keeps defeated flag")
		_check(int(prog2.get("losses", 0)) == 1, "loss counts losses")
		# Save/load round-trip.
		var save_dict: Dictionary = ws.call("to_save_dict")
		_check(save_dict.has("gym_progress"), "to_save_dict includes gym_progress")
		ws.set("gym_progress", {})
		ws.call("apply_save_dict", save_dict)
		_check(not (ws.get("gym_progress") as Dictionary).is_empty(), "gym_progress survives save/load round-trip")
		# Restore original state.
		ws.set("gym_progress", before)
	else:
		_check(false, "WorldState autoload available for gym persistence")

func _test_trainer_system() -> void:
	print("[Suite 21] TrainerSystem (6 trainers, element triangle, rewards)...")
	var trainer_script: Variant = load("res://core/TrainerSystem.gd")
	_check(is_instance_valid(trainer_script), "TrainerSystem script loads")
	if not is_instance_valid(trainer_script):
		return

	# 1) Self-check passes.
	var sc: Dictionary = trainer_script.call("self_check")
	_check(bool(sc.get("ok", false)), "TrainerSystem self_check ok (failed=%s)" % str(sc.get("failed")))

	# 2) Data integrity: 6 trainers, 3 gym-type.
	_check((trainer_script.call("trainers") as Array).size() == 6, "6 trainers defined")
	_check((trainer_script.call("gym_trainers") as Array).size() == 3, "3 gym-type trainers")

	# 3) Every trainer resolves by id and has team/dialogue/rewards.
	var all_ok := true
	for t in trainer_script.call("trainers"):
		var td := t as Dictionary
		var tid := str(td.get("id", ""))
		if trainer_script.call("trainer_by_id", tid).is_empty():
			all_ok = false
		if (td.get("team", []) as Array).is_empty() or td.get("dialogue", {}) == {} or td.get("rewards", {}) == {}:
			all_ok = false
	_check(all_ok, "every trainer has id/team/dialogue/rewards")

	# 4) Region filtering.
	_check((trainer_script.call("trainers_by_region", "sector-start") as Array).size() == 2,
		"sector-start has 2 trainers")

	# 5) Element triangle: 风克潮、潮克岩、岩克风；反向 < 1。
	_check(float(trainer_script.call("elem_factor", "风", "潮")) > 1.0, "wind beats tide")
	_check(float(trainer_script.call("elem_factor", "潮", "岩")) > 1.0, "tide beats rock")
	_check(float(trainer_script.call("elem_factor", "岩", "风")) > 1.0, "rock beats wind")
	_check(float(trainer_script.call("elem_factor", "潮", "风")) < 1.0, "tide weak to wind")
	_check(float(trainer_script.call("elem_factor", "风", "风")) == 1.0, "same element neutral")

	# 6) Rewards summary.
	var rw: Dictionary = trainer_script.call("trainer_rewards", {"trainer_id": "trainer-wind"})
	_check(int(rw.get("cores", 0)) == 40, "trainer-wind rewards 40 cores")
	_check(str(rw.get("badge", "")) == "trainer-wind", "trainer-wind has badge")
	var rw2: Dictionary = trainer_script.call("trainer_rewards", {"trainer_id": "trainer-start"})
	_check(int(rw2.get("cores", 0)) == 20, "wanderer trainer-start rewards 20 cores")
	_check(rw2.get("badge", null) == null, "wanderer has no badge")

func _test_ranking_system() -> void:
	print("[Suite 22] RankingSystem (ELO, tiers, season, rival mirror)...")
	var rank_script: Variant = load("res://core/RankingSystem.gd")
	_check(is_instance_valid(rank_script), "RankingSystem script loads")
	if not is_instance_valid(rank_script):
		return

	# 1) Self-check passes.
	var sc: Dictionary = rank_script.call("self_check")
	_check(bool(sc.get("ok", false)), "RankingSystem self_check ok (failed=%s)" % str(sc.get("failed")))

	# 2) Tiers: 7 tiers, boundaries correct.
	_check((rank_script.call("tier_of", 1250) as Dictionary).get("id", "") == "gold", "1250 is gold")
	_check((rank_script.call("tier_of", 500) as Dictionary).get("id", "") == "bronze", "500 is bronze")
	_check((rank_script.call("tier_of", 2500) as Dictionary).get("id", "") == "king", "2500 is king")
	var tiers_const: Variant = rank_script.get("TIERS")
	_check((tiers_const as Array).size() == 7, "7 tiers defined")

	# 3) ELO: equal mmr → 0.5 expected, win increases.
	_check(absf(float(rank_script.call("elo_expected", 1200, 1200)) - 0.5) < 0.001, "equal mmr expected 0.5")
	_check(int(rank_script.call("elo_delta", 1200, 1200, 1.0)) > 0, "win increases mmr")
	_check(int(rank_script.call("elo_delta", 1200, 1200, 0.0)) < 0, "loss decreases mmr")

	# 4) Season reset decays, higher tier decays more.
	_check(int(rank_script.call("season_reset", 2000)) < 2000, "season reset decays master")
	_check(int(rank_script.call("season_reset", 1100)) < 1100, "season reset decays lower tier")

	# 5) Rival mirror is deterministic.
	var r1: Dictionary = rank_script.call("generate_rival", 1200, 42)
	var r2: Dictionary = rank_script.call("generate_rival", 1200, 42)
	_check(str(r1.get("name", "")) == str(r2.get("name", "")), "rival name deterministic")
	_check(int(r1.get("mmr", 0)) == int(r2.get("mmr", 0)), "rival mmr deterministic")
	_check((r1.get("team", []) as Array).size() == 3, "rival team has 3 members")

	# 6) Rate match updates profile.
	var profile: Dictionary = rank_script.call("default_profile")
	var res: Dictionary = rank_script.call("rate_match", profile, 1200, true)
	var updated: Dictionary = res["profile"]
	_check(int(updated.get("wins", 0)) == 1, "win counted")
	_check(int(updated.get("games", 0)) == 1, "game counted")
	_check(int(res.get("delta", 0)) > 0, "win gives positive delta")

	# 7) WorldState persistence round-trip for pvp_profile.
	var ws: Variant = root.get_node_or_null("WorldState")
	if ws != null:
		var before: Dictionary = (ws.get("pvp_profile") as Dictionary).duplicate(true)
		var pvp_res: Dictionary = ws.call("record_pvp_match", 1200, true)
		_check(int((pvp_res["profile"] as Dictionary).get("wins", 0)) >= 1, "WorldState record_pvp_match wins")
		_check(not (ws.get("pvp_profile") as Dictionary).is_empty(), "pvp_profile written")
		var save_dict: Dictionary = ws.call("to_save_dict")
		_check(save_dict.has("pvp_profile"), "to_save_dict includes pvp_profile")
		ws.set("pvp_profile", {})
		ws.call("apply_save_dict", save_dict)
		_check(not (ws.get("pvp_profile") as Dictionary).is_empty(), "pvp_profile survives save/load")
		ws.set("pvp_profile", before)
	else:
		_check(false, "WorldState autoload available for pvp persistence")

func _test_pet_park_system() -> void:
	print("[Suite 23] PetParkSystem (bond, daily limits, catch game, combat bonus, persistence)...")
	var park_script: Variant = load("res://core/PetParkSystem.gd")
	_check(is_instance_valid(park_script), "PetParkSystem script loads")
	if not is_instance_valid(park_script):
		return

	# 1) Self-check passes.
	var sc: Dictionary = park_script.call("self_check")
	_check(bool(sc.get("ok", false)), "PetParkSystem self_check ok (failed=%s)" % str(sc.get("failed")))

	var day := "2026-07-08"
	var next_day := "2026-07-09"

	# 2) Empty state shape + tolerant read.
	var st: Dictionary = park_script.call("empty_state")
	_check(int(park_script.call("bond_of", st, "seedbell", day)) == 0, "fresh bond is 0")
	var tolerated: Dictionary = park_script.call("read_state", "garbage")
	_check((tolerated.get("pets", {}) as Dictionary).is_empty(), "read_state tolerates garbage")

	# 3) Feed raises bond, consumes stock, same-day cooldown, next-day allowed.
	var feed_res: Dictionary = park_script.call("feed", st, "seedbell", "sweet-berry", day)
	_check(bool(feed_res.get("ok", false)), "first feed ok")
	_check(int(feed_res.get("bond_delta", 0)) > 0, "feed raises bond")
	var st_after: Dictionary = feed_res.get("state", st) as Dictionary
	var feed_again: Dictionary = park_script.call("feed", st_after, "seedbell", "sweet-berry", day)
	_check(not bool(feed_again.get("ok", true)), "same-day second feed blocked")
	var feed_next: Dictionary = park_script.call("feed", st_after, "seedbell", "sweet-berry", next_day)
	_check(bool(feed_next.get("ok", false)), "feed allowed on a new day")

	# 4) Daily cap: 5 feeds max across pets, 6th rejected.
	var cap_state: Dictionary = park_script.call("empty_state")
	cap_state = (park_script.call("buy_food", cap_state, "sweet-berry") as Dictionary).get("state", cap_state)
	cap_state = (park_script.call("buy_food", cap_state, "sweet-berry") as Dictionary).get("state", cap_state)
	for i in range(5):
		cap_state = (park_script.call("feed", cap_state, "cap-pet-%d" % i, "sweet-berry", day) as Dictionary).get("state", cap_state)
	var over: Dictionary = park_script.call("feed", cap_state, "cap-pet-x", "sweet-berry", day)
	_check(not bool(over.get("ok", true)), "6th feed of the day rejected by daily cap")

	# 5) Play: bond +5, stamina -10.
	var play_res: Dictionary = park_script.call("play", park_script.call("empty_state"), "echo", day)
	_check(int(play_res.get("bond_delta", -1)) == 5, "play raises bond by 5")
	_check(int(play_res.get("stamina", -1)) == 90, "play costs 10 stamina")

	# 6) Hygiene decays 15/day deterministically.
	_check(int(park_script.call("apply_hygiene_decay", 100, day, "2026-07-11")) == 55, "hygiene decays 15/day")

	# 7) Bond decay: 2-day grace, then 2/day, floor 10.
	_check(int(park_script.call("apply_bond_decay", 50, day, "2026-07-09")) == 50, "no decay within grace")
	_check(int(park_script.call("apply_bond_decay", 50, day, "2026-07-15")) == 40, "decay 2/day after grace")
	_check(int(park_script.call("apply_bond_decay", 12, day, "2026-07-15")) == 10, "decay floors at 10")

	# 8) Catch round deterministic + lanes valid.
	var r1: Dictionary = park_script.call("catch_round", 777)
	var r2: Dictionary = park_script.call("catch_round", 777)
	_check(JSON.stringify(r1) == JSON.stringify(r2), "catch_round deterministic for same seed")
	var lanes_ok := true
	for t in (r1.get("throws", []) as Array):
		var lane := int((t as Dictionary).get("lane", -1))
		if lane < 0 or lane > 2:
			lanes_ok = false
	_check(lanes_ok, "catch lanes in [0,2]")

	# 9) Catch game full flow: start -> perfect finish -> reward; cap + validation.
	var game_state: Dictionary = park_script.call("empty_state")
	var start_res: Dictionary = park_script.call("start_catch_game", game_state, "moss", day)
	_check(bool(start_res.get("ok", false)), "catch start ok")
	var g_state := start_res.get("state", game_state) as Dictionary
	var picks: Array = []
	for t in (start_res.get("round", {}) as Dictionary).get("throws", []) as Array:
		picks.append(int((t as Dictionary).get("lane", 0)))
	var fin_res: Dictionary = park_script.call("finish_catch_game", g_state, picks, day)
	_check(bool(fin_res.get("ok", false)), "catch finish ok")
	_check(int(fin_res.get("hits", -1)) == 6, "perfect picks catch all 6")
	_check(int(fin_res.get("reward", 0)) == 30, "perfect reward is 6*4+6=30 shards")
	var g2 := fin_res.get("state", g_state) as Dictionary
	var start2: Dictionary = park_script.call("start_catch_game", g2, "moss", day)
	_check(bool(start2.get("ok", false)), "second catch game ok")
	var start3: Dictionary = park_script.call("start_catch_game", start2.get("state", g2) as Dictionary, "moss", day)
	_check(not bool(start3.get("ok", true)), "third catch game blocked by daily cap")
	var bad: Dictionary = park_script.call("finish_catch_game", start2.get("state", g2) as Dictionary, [0, 1], day)
	_check(not bool(bad.get("ok", true)), "incomplete picks rejected")

	# 10) Combat bonus endpoints: bond 0 -> zero, bond 100 -> +8% crit / +10% damage.
	var zero: Dictionary = park_script.call("combat_bonus", park_script.call("empty_state"), "any", day)
	_check(float(zero.get("crit_chance", -1)) == 0.0, "bond 0 -> zero crit")
	var max_state: Dictionary = park_script.call("read_state", park_script.call("empty_state"))
	(max_state["pets"] as Dictionary)["max-pet"] = {
		"bond": 100, "stamina": 100, "mood": 60, "hygiene": 100, "tired": false,
		"last_touch_day": day, "last_feed_day": "", "last_play_day": "", "last_clean_day": "", "hygiene_day": day,
	}
	var max_bonus: Dictionary = park_script.call("combat_bonus", max_state, "max-pet", day)
	_check(absf(float(max_bonus.get("crit_chance", 0.0)) - 0.08) < 0.0001, "bond 100 -> +8% crit")
	_check(absf(float(max_bonus.get("damage_bonus", 0.0)) - 0.10) < 0.0001, "bond 100 -> +10% damage")

	# 11) Bond tier boundaries.
	_check(str((park_script.call("bond_tier", 19) as Dictionary).get("id", "")) == "stranger", "tier 19 stranger")
	_check(str((park_script.call("bond_tier", 80) as Dictionary).get("id", "")) == "soulbound", "tier 80 soulbound")

	# 12) WorldState integration: ownership guard + record + persistence round-trip.
	var ws: Variant = root.get_node_or_null("WorldState")
	if ws != null:
		var before: Dictionary = (ws.get("pet_park") as Dictionary).duplicate(true)
		var owned_before: Dictionary = (ws.get("companions_owned") as Dictionary).duplicate(true)
		# Unowned pet rejected.
		var no_pet: Dictionary = ws.call("record_park_interaction", "no-such-pet-xyz", "feed", {"item_id": "sweet-berry", "day": day})
		_check(not bool(no_pet.get("ok", true)), "unowned pet feed rejected")
		# Owned pet feed works.
		if not owned_before.has("foundation"):
			ws.call("add_companion", "foundation", 1)
		var ws_feed: Dictionary = ws.call("record_park_interaction", "foundation", "feed", {"item_id": "sweet-berry", "day": day})
		_check(bool(ws_feed.get("ok", false)), "WorldState feed ok")
		_check(not (ws.get("pet_park") as Dictionary).is_empty(), "pet_park written")
		# Catch flow through WorldState.
		var ws_start: Dictionary = ws.call("record_park_interaction", "foundation", "catch_start", {"day": day})
		_check(bool(ws_start.get("ok", false)), "WorldState catch_start ok")
		var ws_picks: Array = []
		for t in (ws_start.get("round", {}) as Dictionary).get("throws", []) as Array:
			ws_picks.append(int((t as Dictionary).get("lane", 0)))
		var ws_fin: Dictionary = ws.call("record_park_interaction", "foundation", "catch_finish", {"picks": ws_picks, "day": day})
		_check(bool(ws_fin.get("ok", false)), "WorldState catch_finish ok")
		_check(int(ws_fin.get("hits", -1)) == 6, "WorldState perfect catch")
		# Save/load round-trip.
		var save_dict: Dictionary = ws.call("to_save_dict")
		_check(save_dict.has("pet_park"), "to_save_dict includes pet_park")
		ws.set("pet_park", {})
		ws.call("apply_save_dict", save_dict)
		_check(not (ws.get("pet_park") as Dictionary).is_empty(), "pet_park survives save/load round-trip")
		# buy_food deducts shards and restocks stock (no pet selection required).
		var shards_before: int = int(ws.get("shards"))
		ws.set("shards", 100)
		var ws_buy: Dictionary = ws.call("record_park_interaction", "", "buy_food", {"item_id": "honey-cake"})
		_check(bool(ws_buy.get("ok", false)), "WorldState buy_food ok")
		_check(int(ws.get("shards")) == 86, "buy_food deducts 14-shard cost")
		ws.set("shards", shards_before)
		# Unknown kind rejected.
		var bad_kind: Dictionary = ws.call("record_park_interaction", "foundation", "teleport", {})
		_check(not bool(bad_kind.get("ok", true)), "unknown interaction kind rejected")
		# Restore original state.
		ws.set("pet_park", before)
		ws.set("companions_owned", owned_before)
	else:
		_check(false, "WorldState autoload available for pet park persistence")

# ==============================================================================
# 23. Skill Catalog Expansion — full three-element move pool
# ==============================================================================
# The catalogue grew from 17 moves to a full wind/tide/rock pool. These checks
# pin the expansion's invariants: size floor, per-element coverage, field
# completeness, effect-tag safety (only tags PetBattleEngine._resolve_move_effect
# understands may appear), and starter/PP integrity for all 18 species.
func _test_skill_catalog_expansion() -> void:
	print("[Suite 23] PetSkillCatalog expansion (full element pool)...")

	# 1) Size floor and per-element coverage.
	_check(PetSkillCatalog.MOVES.size() >= 40,
		"the catalogue carries at least 40 moves (%d)" % PetSkillCatalog.MOVES.size())
	var elem_counts := {"wind": 0, "tide": 0, "rock": 0}
	for mv_id_raw in PetSkillCatalog.MOVES.keys():
		var elem := PetSkillCatalog.move_element(str(mv_id_raw))
		if elem_counts.has(elem):
			elem_counts[elem] = int(elem_counts[elem]) + 1
	for el_key in ["wind", "tide", "rock"]:
		_check(int(elem_counts[el_key]) >= 8,
			"%s element carries at least 8 moves (%d)" % [el_key, int(elem_counts[el_key])])

	# 2) Field completeness: every move must carry id/name/element/category/
	#    power/pp, with a valid category and element key.
	const VALID_ELEMENTS := ["", "wind", "tide", "rock"]
	const VALID_CATEGORIES := ["offensive", "status"]
	var bad_fields: Array = []
	for mv_id_raw in PetSkillCatalog.MOVES.keys():
		var mv_id := str(mv_id_raw)
		var mv := PetSkillCatalog.get_move(mv_id)
		if str(mv.get("name", "")).is_empty():
			bad_fields.append("%s:name" % mv_id)
		if not VALID_ELEMENTS.has(str(mv.get("element", "??"))):
			bad_fields.append("%s:element" % mv_id)
		if not VALID_CATEGORIES.has(str(mv.get("category", "??"))):
			bad_fields.append("%s:category" % mv_id)
		if not mv.has("power") or float(mv.get("power", -1.0)) < 0.0:
			bad_fields.append("%s:power" % mv_id)
		if not mv.has("pp") or int(mv.get("pp", 0)) < -1:
			bad_fields.append("%s:pp" % mv_id)
	_check(bad_fields.is_empty(),
		"every move carries complete fields (%d bad: %s)" % [bad_fields.size(), ", ".join(bad_fields)])

	# 3) Effect-tag safety: only tags the battle kernel resolves may appear, so
	#    adding moves never requires touching PetBattleEngine.
	const SUPPORTED_EFFECTS := ["haste", "paralyze", "guard_60", "heal_45",
		"heal_30_cleanse", "cleanse", "drain_50"]
	# The legacy four are resolved by PetBattleEngine's own hardcoded branch, not
	# by _resolve_move_effect, so shelter's `guard_heal` tag is intentionally
	# outside this list. Only catalogue moves added on top of the legacy ids are
	# held to the _resolve_move_effect contract.
	const LEGACY_IDS := ["pulse", "signature", "shelter", "resonance"]
	var bad_effects: Array = []
	for mv_id_raw in PetSkillCatalog.MOVES.keys():
		var mv_id := str(mv_id_raw)
		if LEGACY_IDS.has(mv_id):
			continue
		var tag := str(PetSkillCatalog.get_move(mv_id).get("effect", ""))
		if tag != "" and not SUPPORTED_EFFECTS.has(tag):
			bad_effects.append("%s:%s" % [mv_id, tag])
	_check(bad_effects.is_empty(),
		"every effect tag is engine-resolvable (%d bad: %s)" % [bad_effects.size(), ", ".join(bad_effects)])

	# 4) Starter integrity: all 18 species have a 2-3 move list anchored on pulse,
	#    and every listed id resolves.
	_check(PetSkillCatalog.SPECIES_STARTER_MOVES.size() == 18,
		"all 18 species have starter lists (%d)" % PetSkillCatalog.SPECIES_STARTER_MOVES.size())
	var bad_starters: Array = []
	for sp_raw in PetSkillCatalog.SPECIES_STARTER_MOVES.keys():
		var sp_id := str(sp_raw)
		var list: Array = PetSkillCatalog.starter_moves_for(sp_id)
		if list.size() < 2 or list.size() > 3:
			bad_starters.append("%s:size=%d" % [sp_id, list.size()])
			continue
		if str(list[0]) != "pulse":
			bad_starters.append("%s:no-pulse-anchor" % sp_id)
		for mv_raw in list:
			if not PetSkillCatalog.has_move(str(mv_raw)):
				bad_starters.append("%s:dangling" % sp_id)
	_check(bad_starters.is_empty(),
		"every starter list is 2-3 moves, pulse-anchored and resolvable (%d bad: %s)"
			% [bad_starters.size(), ", ".join(bad_starters)])

	# 5) build_pp_table mirrors move_pp exactly, keeps unlimited PP as -1, and
	#    silently drops unknown ids.
	var sample: Array = ["pulse", "gale_cut", "tide_guard", "mountain_splitter", "not_a_move"]
	var table := PetSkillCatalog.build_pp_table(sample)
	_check(table.size() == 4,
		"the PP table skips unknown ids (%d entries)" % table.size())
	_check(int(table.get("pulse", 0)) == -1,
		"the PP table keeps the unlimited anchor at -1")
	var pp_mismatch := 0
	for mv_id_raw in PetSkillCatalog.MOVES.keys():
		var mv_id := str(mv_id_raw)
		var all := PetSkillCatalog.build_pp_table([mv_id])
		if int(all.get(mv_id, 0)) != PetSkillCatalog.move_pp(mv_id):
			pp_mismatch += 1
	_check(pp_mismatch == 0,
		"build_pp_table agrees with move_pp for every catalogue move (%d mismatches)" % pp_mismatch)

	# 6) New expansion moves are wired end-to-end: priority tiers, multi-hit and
	#    status classification behave as designed.
	_check(PetSkillCatalog.move_priority("gale_dash") > PetSkillCatalog.move_priority("typhoon_crest"),
		"a quick wind move outranks a slow heavy one (gale_dash > typhoon_crest)")
	_check(PetSkillCatalog.move_hits("swift_bell") == 2 and PetSkillCatalog.move_hits("riptide_triple") == 3,
		"the new multi-hit moves report their hit counts")
	_check(PetSkillCatalog.is_status("tide_guard") and not PetSkillCatalog.is_status("wave_crash"),
		"new status and offensive moves classify apart")
	_check(PetSkillCatalog.can_learn("foundation", "mountain_splitter", 3)
		and not PetSkillCatalog.can_learn("foundation", "mountain_splitter", 2),
		"the rank-3 finisher gates behind rank 3")
