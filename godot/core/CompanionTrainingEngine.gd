class_name CompanionTrainingEngine
extends RefCounted
## Pure mathematical mini-batch least-squares + L2 classifier training kernel.
## Exact port of src/world/learning/companionTraining.ts (micrograd parity < 1e-12).

const SIGNS: Array[float] = [-1.0, 1.0]
const XORSHIFT_SEED: int = 0x70657473
const MASK_U32: int = 0xFFFFFFFF

class _BatchSampler extends RefCounted:
	var order: Array = []
	var cursor: int = 0
	var state: int = XORSHIFT_SEED

	func _init(samples: Array) -> void:
		order = samples.duplicate()
		cursor = order.size()
		state = XORSHIFT_SEED

	func _reshuffle() -> void:
		for index in range(order.size() - 1, 0, -1):
			state = (state ^ ((state << 13) & MASK_U32)) & MASK_U32
			state = (state ^ (state >> 17)) & MASK_U32
			state = (state ^ ((state << 5) & MASK_U32)) & MASK_U32
			var other: int = state % (index + 1)
			var tmp: Variant = order[index]
			order[index] = order[other]
			order[other] = tmp
		cursor = 0

	func next_sample() -> Dictionary:
		if cursor >= order.size():
			_reshuffle()
		var item: Dictionary = order[cursor] as Dictionary
		cursor += 1
		return item

static var _cached_fallback_config: Dictionary = {}

static func _get_game_data() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null

static func _config() -> Dictionary:
	var gd := _get_game_data()
	if gd != null:
		var ct: Variant = gd.get("companion_training")
		if ct is Dictionary and not (ct as Dictionary).is_empty():
			return ct as Dictionary
	if _cached_fallback_config.is_empty() and FileAccess.file_exists("res://data/companion_training.json"):
		var raw := FileAccess.get_file_as_string("res://data/companion_training.json")
		var parsed: Variant = JSON.parse_string(raw)
		if parsed is Dictionary:
			_cached_fallback_config = parsed as Dictionary
	return _cached_fallback_config

static func _resolve_family(comp_id: String, cfg: Dictionary) -> String:
	var families: Dictionary = cfg.get("families", {}) as Dictionary
	var gd := _get_game_data()
	if gd != null:
		var species_var: Variant = gd.get("companions")
		if species_var is Dictionary and (species_var as Dictionary).has(comp_id):
			var pet_def: Dictionary = (species_var as Dictionary)[comp_id] as Dictionary
			var shape := str(pet_def.get("shape", "foundation"))
			if families.has(shape):
				return shape
	if families.has(comp_id):
		return comp_id
	return "foundation"

static func initial_input() -> Dictionary:
	var cfg := _config()
	var params: Dictionary = cfg.get("parameters", {}) as Dictionary
	var lr_cfg: Dictionary = params.get("learningRate", {}) as Dictionary
	var l2_cfg: Dictionary = params.get("l2", {}) as Dictionary
	return {
		"datasetId": "single-site",
		"learningRate": float(lr_cfg.get("initial", 0.32)),
		"batchSize": int(params.get("defaultBatch", 8)),
		"l2": float(l2_cfg.get("initial", 0.0)),
		"earlyStop": false,
	}

static func training_access(knowledge: Dictionary = {}) -> Dictionary:
	return {
		"train": bool(knowledge.get("data", false)),
		"optimization": bool(knowledge.get("training", false)),
		"evaluation": bool(knowledge.get("evaluation", false)),
		"regularization": bool(knowledge.get("regularization", false)),
	}

static func _normalize_input(input: Dictionary, cfg: Dictionary, enforce_access: bool = false, knowledge: Dictionary = {}) -> Dictionary:
	var init := initial_input()
	var params: Dictionary = cfg.get("parameters", {}) as Dictionary
	var lr_cfg: Dictionary = params.get("learningRate", {}) as Dictionary
	var l2_cfg: Dictionary = params.get("l2", {}) as Dictionary
	var datasets: Array = cfg.get("datasets", []) as Array
	var batch_sizes: Array = params.get("batchSizes", [2, 4, 8, 16]) as Array

	var raw_dataset := str(input.get("datasetId", input.get("dataset_id", init["datasetId"])))
	var dataset_valid := false
	for ds in datasets:
		if ds is Dictionary and str((ds as Dictionary).get("id", "")) == raw_dataset:
			dataset_valid = true
			break

	var raw_lr_var: Variant = input.get("learningRate", input.get("learning_rate", init["learningRate"]))
	var raw_lr := float(raw_lr_var) if (typeof(raw_lr_var) == TYPE_FLOAT or typeof(raw_lr_var) == TYPE_INT) else float(init["learningRate"])
	var lr_finite := not is_nan(raw_lr) and not is_inf(raw_lr)

	var raw_batch_var: Variant = input.get("batchSize", input.get("batch_size", init["batchSize"]))
	var raw_batch := int(raw_batch_var) if (typeof(raw_batch_var) == TYPE_INT or typeof(raw_batch_var) == TYPE_FLOAT) else int(init["batchSize"])
	var batch_valid := false
	for bs in batch_sizes:
		if int(bs) == raw_batch:
			batch_valid = true
			break

	var raw_l2_var: Variant = input.get("l2", init["l2"])
	var raw_l2 := float(raw_l2_var) if (typeof(raw_l2_var) == TYPE_FLOAT or typeof(raw_l2_var) == TYPE_INT) else float(init["l2"])
	var l2_finite := not is_nan(raw_l2) and not is_inf(raw_l2)

	var raw_early := bool(input.get("earlyStop", input.get("early_stop", false)))

	var allow_train := true
	var allow_opt := true
	var allow_eval := true
	var allow_reg := true
	if enforce_access:
		var acc := training_access(knowledge)
		allow_train = bool(acc["train"])
		allow_opt = bool(acc["optimization"])
		allow_eval = bool(acc["evaluation"])
		allow_reg = bool(acc["regularization"])

	var lr_min := float(lr_cfg.get("min", 0.02))
	var lr_max := float(lr_cfg.get("max", 1.6))
	var l2_min := float(l2_cfg.get("min", 0.0))
	var l2_max := float(l2_cfg.get("max", 1.2))

	return {
		"datasetId": raw_dataset if (allow_train and dataset_valid) else str(init["datasetId"]),
		"learningRate": clampf(raw_lr, lr_min, lr_max) if (allow_opt and lr_finite) else float(init["learningRate"]),
		"batchSize": raw_batch if (allow_opt and batch_valid) else int(init["batchSize"]),
		"l2": clampf(raw_l2, l2_min, l2_max) if (allow_reg and l2_finite) else float(init["l2"]),
		"earlyStop": allow_eval and raw_early,
	}

static func normalize_input_with_access(input: Dictionary, knowledge: Dictionary = {}) -> Dictionary:
	return _normalize_input(input, _config(), true, knowledge)

static func _find_dataset(dataset_id: String, cfg: Dictionary) -> Dictionary:
	var datasets: Array = cfg.get("datasets", []) as Array
	for ds in datasets:
		if ds is Dictionary and str((ds as Dictionary).get("id", "")) == dataset_id:
			return ds as Dictionary
	return {"id": "single-site", "repeats": 4, "cue": "shortcut"}

static func _make_samples(dataset_id: String, family_def: Dictionary, cfg: Dictionary) -> Dictionary:
	var dataset := _find_dataset(dataset_id, cfg)
	var repeats := int(dataset.get("repeats", 2))
	var cue_mode := str(dataset.get("cue", "balanced"))
	var family_signal := float(family_def.get("signal", 0.72))
	var family_var := float(family_def.get("variation", 0.24))

	var training: Array = []
	var validation: Array = []
	var validation_stress: Array = []
	var held_out: Array = []
	var stress: Array = []

	for label in SIGNS:
		for terrain in SIGNS:
			for cue in SIGNS:
				for repeat in range(repeats):
					var signal_val: float = label * family_signal + terrain * family_var + (cue * 0.02)
					var source_cue: float = (label * 1.2 + cue * 0.06) if cue_mode == "shortcut" else (cue * 0.7)
					var supplied: float = (-label) if (cue_mode == "conflict" and (repeat % 2) == 0) else label
					training.append({
						"features": [signal_val, source_cue, 1.0],
						"label": supplied,
					})
				validation.append({
					"features": [label * (family_signal - 0.1) + terrain * family_var, cue * 0.84, 1.0],
					"label": label,
				})
				validation_stress.append({
					"features": [label * (family_signal - 0.12) + terrain * family_var * 0.9, cue * 1.18, 1.0],
					"label": label,
				})
				held_out.append({
					"features": [label * (family_signal - 0.13) + terrain * family_var * 0.65 + cue * 0.07, cue * 0.96, 1.0],
					"label": label,
				})
				stress.append({
					"features": [label * (family_signal - 0.18) + terrain * family_var, cue * 1.37, 1.0],
					"label": label,
				})

	return {
		"training": training,
		"validation": validation,
		"validationStress": validation_stress,
		"heldOut": held_out,
		"stress": stress,
	}

static func _dot(weights: Array, features: Array) -> float:
	return float(weights[0]) * float(features[0]) + float(weights[1]) * float(features[1]) + float(weights[2])

static func _measure(weights: Array, data: Array) -> Dictionary:
	var square_error: float = 0.0
	var hits: int = 0
	var count := data.size()
	for sample_var in data:
		var sample: Dictionary = sample_var as Dictionary
		var features: Array = sample["features"] as Array
		var label: float = float(sample["label"])
		var estimate: float = _dot(weights, features)
		var diff: float = estimate - label
		square_error += diff * diff
		var predicted_sign: float = 1.0 if estimate >= 0.0 else -1.0
		if predicted_sign == label:
			hits += 1
	return {
		"loss": square_error / float(count),
		"accuracy": float(hits) / float(count),
	}

static func _train_one_step(
	weights: Array,
	sampler: _BatchSampler,
	settings: Dictionary,
	updates: Array,
	record_updates: bool
) -> void:
	var before: Array = [float(weights[0]), float(weights[1]), float(weights[2])]
	var batch: Array = []
	var gradient: Array = [0.0, 0.0, 0.0]
	var batch_size := int(settings["batchSize"])
	var l2 := float(settings["l2"])
	var lr := float(settings["learningRate"])

	for _i in range(batch_size):
		var sample := sampler.next_sample()
		if record_updates:
			batch.append(sample)
		var features: Array = sample["features"] as Array
		var label := float(sample["label"])
		var residual: float = 2.0 * (_dot(weights, features) - label)
		gradient[0] = float(gradient[0]) + residual * float(features[0])
		gradient[1] = float(gradient[1]) + residual * float(features[1])
		gradient[2] = float(gradient[2]) + residual * float(features[2])

	var inv_batch: float = 1.0 / float(batch_size)
	for feature_idx in range(3):
		var w_val := float(weights[feature_idx])
		# L2 penalty applied strictly to w0, w1; bias w2 is unpenalized.
		var penalty: float = (2.0 * l2 * w_val) if feature_idx < 2 else 0.0
		var grad_val: float = float(gradient[feature_idx]) * inv_batch + penalty
		gradient[feature_idx] = grad_val
		weights[feature_idx] = w_val - lr * grad_val

	if record_updates:
		updates.append({
			"before": before,
			"after": [float(weights[0]), float(weights[1]), float(weights[2])],
			"batch": batch,
			"gradient": gradient,
		})

static func _get_quality(chosen: Dictionary, run_diverged_without_recovery: bool, params: Dictionary) -> String:
	var target_val := float(params.get("targetValidation", 0.34))
	var target_acc := float(params.get("targetAccuracy", 0.8))
	var target_rob := float(params.get("targetRobustness", 0.7))
	var overfit_train := float(params.get("overfitTrain", 0.26))
	var overfit_gap := float(params.get("overfitGap", 0.35))

	if run_diverged_without_recovery:
		return "diverged"
	if float(chosen["validationLoss"]) <= target_val \
		and float(chosen["accuracy"]) >= target_acc \
		and float(chosen["robustness"]) >= target_rob:
		return "converged"
	if float(chosen["trainLoss"]) <= overfit_train \
		and (float(chosen["validationLoss"]) - float(chosen["trainLoss"])) >= overfit_gap:
		return "overfit"
	return "underfit"

static func _report_quality(quality: String, settings: Dictionary, run_diverged: bool) -> Dictionary:
	if quality == "diverged":
		return {"feedback": "损失向上爆开。收小步幅，观察曲线能否稳定。", "recommendation": "training"}
	if run_diverged:
		return {"feedback": "后段训练发散，已保留较好的验证检查点。", "recommendation": "training"}
	if quality == "overfit":
		return {"feedback": "训练分数很高，换地点就失准。换多地素材，观察验证曲线。", "recommendation": "evaluation"}
	if quality == "converged":
		return {"feedback": "验证稳定，换地点仍能辨认。伙伴可带出场检验。", "recommendation": ""}
	if str(settings["datasetId"]) == "unchecked":
		return {"feedback": "重复记录互相否定。先核对标签，再用新素材训练。", "recommendation": "data"}
	if float(settings["l2"]) >= 0.3:
		return {"feedback": "约束压掉了有效信号。调低正则，再对比两条曲线。", "recommendation": "regularization"}
	return {"feedback": "训练与验证都未达标。核对素材和步幅，看看模型学到了什么。", "recommendation": "training"}

static func _interpolate(low: float, high: float, ratio: float) -> float:
	return low + (high - low) * ratio

static func training_appearance(quality: String, generalization_gap: bool = false) -> Dictionary:
	var cfg := _config()
	var appearances: Dictionary = cfg.get("appearance", {}) as Dictionary
	var base: Dictionary = (appearances.get(quality, {}) as Dictionary).duplicate(true)
	if generalization_gap:
		base["label"] = "泛化不足 · 稚形"
	return base

static func run_training(comp_id: String, input: Dictionary, assessment: String = "validation") -> Dictionary:
	var cfg := _config()
	var settings := _normalize_input(input, cfg, false)
	var family := _resolve_family(comp_id, cfg)
	var families: Dictionary = cfg.get("families", {}) as Dictionary
	var family_def: Dictionary = families.get(family, {"signal": 0.72, "variation": 0.24}) as Dictionary

	var splits := _make_samples(str(settings["datasetId"]), family_def, cfg)
	var training: Array = splits["training"] as Array
	var validation: Array = splits["validation"] as Array
	var validation_stress: Array = splits["validationStress"] as Array
	var held_out: Array = splits["heldOut"] as Array
	var stress: Array = splits["stress"] as Array

	var params: Dictionary = cfg.get("parameters", {}) as Dictionary
	var steps := int(params.get("steps", 24))
	var maximum_loss := float(params.get("maximumLoss", 60.0))
	var target_validation := float(params.get("targetValidation", 0.34))
	var target_accuracy := float(params.get("targetAccuracy", 0.8))

	var weights: Array = [0.0, 0.0, 0.0]
	var sampler := _BatchSampler.new(training)
	var checkpoints: Array = []
	var updates: Array = []
	var best_step: int = 0
	var target_step: int = -1
	var run_diverged: bool = false

	for step in range(steps + 1):
		var train_loss: float = float(_measure(weights, training)["loss"])
		var evaluated := _measure(weights, validation)
		var val_loss: float = float(evaluated["loss"])
		var val_acc: float = float(evaluated["accuracy"])

		checkpoints.append({
			"trainLoss": train_loss,
			"validationLoss": val_loss,
			"weights": [float(weights[0]), float(weights[1]), float(weights[2])],
		})

		# Strict '<' selects the earliest step achieving the lowest validation loss.
		if val_loss < float((checkpoints[best_step] as Dictionary)["validationLoss"]):
			best_step = step
		if target_step == -1 and val_loss <= target_validation and val_acc >= target_accuracy:
			target_step = step

		var peak_loss := train_loss if train_loss >= val_loss else val_loss
		if is_nan(peak_loss) or is_inf(peak_loss) or peak_loss > maximum_loss:
			run_diverged = true
			break
		if step < steps:
			_train_one_step(weights, sampler, settings, updates, true)

	var last_step := checkpoints.size() - 1
	var chosen_step := best_step if bool(settings["earlyStop"]) else last_step
	var checkpoint: Dictionary = checkpoints[chosen_step] as Dictionary
	var ckpt_weights: Array = checkpoint["weights"] as Array

	var eval_main: Array = validation if assessment == "validation" else held_out
	var eval_stress: Array = validation_stress if assessment == "validation" else stress
	var chosen_acc: float = float(_measure(ckpt_weights, eval_main)["accuracy"])
	var chosen_rob: float = float(_measure(ckpt_weights, eval_stress)["accuracy"])
	var chosen_train_loss: float = float(checkpoint["trainLoss"])
	var chosen_val_loss: float = float(checkpoint["validationLoss"])

	var chosen := {
		"trainLoss": chosen_train_loss,
		"validationLoss": chosen_val_loss,
		"accuracy": chosen_acc,
		"robustness": chosen_rob,
	}

	var quality := _get_quality(chosen, run_diverged and chosen_step == last_step, params)
	var generalization_gap: bool = (assessment == "independent") \
		and (quality == "underfit") \
		and (chosen_val_loss <= target_validation) \
		and (float(_measure(ckpt_weights, validation)["accuracy"]) >= target_accuracy)

	var report: Dictionary
	if generalization_gap:
		report = {
			"feedback": "验证达标，独立样本的准确率或抗扰不足。检查素材覆盖和新场景差异。",
			"recommendation": "evaluation",
		}
	else:
		report = _report_quality(quality, settings, run_diverged)

	var generalization: float = 0.0 if quality == "diverged" else chosen_acc / (1.0 + chosen_val_loss)
	var convergence: float = (1.0 - float(target_step) / float(steps + 1)) \
		if (target_step != -1 and target_step <= chosen_step and quality != "diverged") else 0.0

	var combat: Dictionary = cfg.get("combat", {}) as Dictionary
	var min_assist := float(combat.get("minimumAssist", 0.65))
	var max_assist := float(combat.get("maximumAssist", 1.24))
	var min_guard := float(combat.get("minimumGuard", 0.72))
	var max_guard := float(combat.get("maximumGuard", 1.18))
	var slowest_cd := float(combat.get("slowestCooldown", 1.18))
	var fastest_cd := float(combat.get("fastestCooldown", 0.86))

	var assist_scale := _interpolate(min_assist, max_assist, generalization)
	var guard_scale := _interpolate(min_guard, max_guard, 0.0 if quality == "diverged" else chosen_rob)
	var cooldown_scale := _interpolate(slowest_cd, fastest_cd, convergence)

	var train_series: Array = []
	var val_series: Array = []
	var steps_view: Array = []
	for cp_idx in range(checkpoints.size()):
		var cp: Dictionary = checkpoints[cp_idx] as Dictionary
		var tl := float(cp["trainLoss"])
		var vl := float(cp["validationLoss"])
		train_series.append(tl)
		val_series.append(vl)
		var g_vec: Array = [0.0, 0.0, 0.0]
		if cp_idx > 0 and (cp_idx - 1) < updates.size():
			g_vec = ((updates[cp_idx - 1] as Dictionary)["gradient"] as Array).duplicate()
		elif cp_idx == 0 and not updates.is_empty():
			g_vec = ((updates[0] as Dictionary)["gradient"] as Array).duplicate()
		steps_view.append({
			"step": cp_idx,
			"train_loss": tl,
			"val_loss": vl,
			"weights": (cp["weights"] as Array).duplicate(),
			"grad": g_vec,
		})

	var rec_str := str(report["recommendation"])
	var summary := {
		"quality": quality,
		"trainLoss": chosen_train_loss,
		"validationLoss": chosen_val_loss,
		"train_loss": chosen_train_loss,
		"val_loss": chosen_val_loss,
		"accuracy": chosen_acc,
		"robustness": chosen_rob,
		"generalization": generalization,
		"convergence": convergence,
		"chosenStep": chosen_step,
		"chosen_step": chosen_step,
		"assistScale": assist_scale,
		"guardScale": guard_scale,
		"cooldownScale": cooldown_scale,
		"recommendation": null if rec_str == "" else rec_str,
	}

	return {
		"input": settings,
		"family": family,
		"assessment": assessment,
		"updates": updates,
		"steps": steps_view,
		"chosen_step": chosen_step,
		"summary": summary,
		"series": [
			{"label": "训练损失", "values": train_series},
			{"label": "验证损失", "values": val_series},
		],
		"feedback": str(report["feedback"]),
		"appearance": training_appearance(quality, generalization_gap),
		"runDiverged": run_diverged,
	}

static func can_submit_competition(result: Dictionary) -> bool:
	var cfg := _config()
	var thresholds: Dictionary = cfg.get("competition", {}) as Dictionary
	var summary: Dictionary = result.get("summary", {}) as Dictionary
	var input_dict: Dictionary = result.get("input", {}) as Dictionary
	return str(summary.get("quality", "")) == "converged" \
		and bool(input_dict.get("earlyStop", false)) \
		and float(summary.get("validationLoss", 999.0)) <= float(thresholds.get("validation", 0.2)) \
		and float(summary.get("accuracy", 0.0)) >= float(thresholds.get("accuracy", 0.875)) \
		and float(summary.get("robustness", 0.0)) >= float(thresholds.get("robustness", 0.875)) \
		and float(summary.get("convergence", 0.0)) >= float(thresholds.get("minConvergence", 0.78))

static func qualifies_for_competition(result: Dictionary) -> bool:
	return str(result.get("assessment", "")) == "independent" and can_submit_competition(result)

static func train_cost(rank: int, comp_id: String = "") -> int:
	var cfg := _config()
	var econ: Dictionary = cfg.get("economy", {}) as Dictionary
	if rank >= 3:
		return int(econ.get("retrain", 12))
	if rank == 1:
		return int(econ.get("firstFoundation", 8)) if comp_id == "foundation" else int(econ.get("rankOne", 20))
	return int(econ.get("rankTwo", 45))

static func probe_companion_update(learning_rate: float, gradient_connected: bool, steps: int) -> Dictionary:
	var cfg := _config()
	var families: Dictionary = cfg.get("families", {}) as Dictionary
	var family_def: Dictionary = families.get("foundation", {"signal": 0.72, "variation": 0.24}) as Dictionary
	var dataset := _find_dataset("verified", cfg)
	var repeats := int(dataset.get("repeats", 2))
	var splits := _make_samples("verified", family_def, cfg)
	var all_training: Array = splits["training"] as Array
	var samples: Array = []
	for i in range(all_training.size()):
		if i % repeats == 0:
			samples.append(all_training[i])
	var settings := {
		"datasetId": "verified",
		"learningRate": learning_rate,
		"batchSize": samples.size(),
		"l2": 0.0,
		"earlyStop": false,
	}
	var weights: Array = [0.0, 0.0, 0.0]
	var sampler := _BatchSampler.new(samples)
	var losses: Array = [float(_measure(weights, samples)["loss"])]
	var dummy_updates: Array = []
	for _s in range(steps):
		if gradient_connected:
			_train_one_step(weights, sampler, settings, dummy_updates, false)
		losses.append(float(_measure(weights, samples)["loss"]))
	var norm := sqrt(
		float(weights[0]) * float(weights[0])
		+ float(weights[1]) * float(weights[1])
		+ float(weights[2]) * float(weights[2])
	)
	return {
		"losses": losses,
		"sampleCount": samples.size(),
		"weightChange": norm,
	}
