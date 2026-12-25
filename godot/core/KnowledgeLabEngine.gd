class_name KnowledgeLabEngine
extends RefCounted
## Pure mathematical interactive simulation kernels for Phase 1 chapters,
## 12-basemap AI concepts, and all 7 knowledge-graph station trials.

const ATTENTION_TOKENS: Array[String] = ["小猫", "追", "球", "因为", "它", "饿"]

const ATTENTION_Q: Array = [
	[1.8, 0.6, 0.1, 0.2], # 小猫
	[1.2, 0.8, 1.6, 0.1], # 追
	[0.3, 2.0, 0.9, 0.1], # 球
	[0.2, 1.2, 0.1, 1.8], # 因为
	[2.4, 0.2, 0.1, 0.5], # 它 -> strongly queries 小猫
	[1.6, 0.2, 0.0, 1.8], # 饿
]

const ATTENTION_K: Array = [
	[2.2, 0.3, 0.1, 0.4], # 小猫
	[0.3, 2.2, 0.5, 0.3], # 追
	[0.1, 0.4, 2.2, 0.1], # 球
	[0.1, 0.4, 0.1, 2.0], # 因为
	[1.5, 0.2, 0.1, 0.6], # 它
	[0.4, 0.2, 0.1, 2.3], # 饿
]

const ATTENTION_V: Array = [
	[1.0, 0.1, 0.0, 0.2], # 小猫 (entity)
	[0.1, 1.0, 0.3, 0.1], # 追 (action)
	[0.0, 0.2, 1.0, 0.0], # 球 (object)
	[0.0, 0.2, 0.0, 0.9], # 因为 (causal link)
	[0.8, 0.1, 0.0, 0.3], # 它 (pronoun)
	[0.2, 0.1, 0.0, 1.0], # 饿 (state)
]

const CONV_KERNELS: Dictionary = {
	"vertical_edge": [
		[-1.0, 0.0, 1.0],
		[-2.0, 0.0, 2.0],
		[-1.0, 0.0, 1.0],
	],
	"horizontal_edge": [
		[-1.0, -2.0, -1.0],
		[0.0, 0.0, 0.0],
		[1.0, 2.0, 1.0],
	],
	"sharpen": [
		[0.0, -1.0, 0.0],
		[-1.0, 5.0, -1.0],
		[0.0, -1.0, 0.0],
	],
}

const MOE_EXPERT_NAMES: Array[String] = [
	"句法专家",
	"数学推理专家",
	"代码逻辑专家",
	"视觉语义专家",
]

const MOE_GATE_VECS: Array[Vector2] = [
	Vector2(1.4, 0.8),
	Vector2(-1.4, 0.9),
	Vector2(-1.2, -1.3),
	Vector2(1.3, -1.2),
]

const DEFAULT_DATA_TRIAL: Dictionary = {
	"samples": [
		{"id": "A1", "site": "A", "stone": true},
		{"id": "A2", "site": "A", "stone": true},
		{"id": "B1", "site": "B", "stone": false},
		{"id": "B2", "site": "B", "stone": false},
		{"id": "C1", "site": "C", "stone": true},
		{"id": "C2", "site": "C", "stone": false},
		{"id": "D1", "site": "D", "stone": true},
		{"id": "D2", "site": "D", "stone": false},
	],
	"partitions": [
		[0, 1, 0, 2, 0, 1, 0, 2],
		[0, 0, 0, 0, 1, 1, 2, 2],
		[0, 0, 0, 0, 0, 0, 0, 0],
	],
	"labelSample": "A2",
}

static func _get_game_data() -> Node:
	var loop := Engine.get_main_loop()
	if loop is SceneTree:
		return (loop as SceneTree).root.get_node_or_null("GameData")
	return null

static func _softmax(scores: Array) -> Array[float]:
	var n := scores.size()
	var out: Array[float] = []
	if n == 0:
		return out
	var max_v: float = -INF
	for s_var in scores:
		var v := float(s_var)
		if v > max_v:
			max_v = v
	var exps: Array[float] = []
	var total: float = 0.0
	for s_var in scores:
		var v := float(s_var)
		var e := 0.0 if is_inf(v) and v < 0.0 else exp(v - max_v)
		exps.append(e)
		total += e
	if total <= 0.0:
		var uniform := 1.0 / float(n)
		for _i in range(n):
			out.append(uniform)
		return out
	for e in exps:
		out.append(e / total)
	return out

static func _unit_vec(vec: Array) -> Array[float]:
	var sq_sum: float = 0.0
	for v_var in vec:
		var v := float(v_var)
		sq_sum += v * v
	var norm := sqrt(sq_sum)
	var out: Array[float] = []
	for v_var in vec:
		var v := float(v_var)
		out.append(v / norm if norm > 0.0 else v)
	return out

## Chapter 1.1: 5-stage training loop telemetry with real mini-batch forward/loss/backward/update math.
static func eval_chapter_1_1_loop(step_idx: int) -> Dictionary:
	var idx := clampi(step_idx, 0, 4)
	var batch_x: Array[float] = [1.0, 2.0, 3.0]
	var batch_y: Array[float] = [2.5, 4.5, 6.5]
	var w_before: float = 0.5
	var b_before: float = 0.2
	var lr: float = 0.08
	var n := batch_x.size()

	var preds_before: Array[float] = []
	var sq_err_before: float = 0.0
	var grad_w: float = 0.0
	var grad_b: float = 0.0
	for i in range(n):
		var y_hat := w_before * batch_x[i] + b_before
		var err := y_hat - batch_y[i]
		preds_before.append(y_hat)
		sq_err_before += err * err
		grad_w += (2.0 * err * batch_x[i]) / float(n)
		grad_b += (2.0 * err) / float(n)
	var loss_before: float = sq_err_before / float(n)

	var w_after: float = w_before - lr * grad_w
	var b_after: float = b_before - lr * grad_b
	var sq_err_after: float = 0.0
	for i in range(n):
		var err_after := (w_after * batch_x[i] + b_after) - batch_y[i]
		sq_err_after += err_after * err_after
	var loss_after: float = sq_err_after / float(n)

	var stages: Array = [
		{
			"id": "batch",
			"name": "① 取数据批",
			"headline": "抽取一小批「输入 x + 真值 y」",
			"description": "每次迭代仅采样一个 Mini-Batch，兼顾计算效率与梯度估计。",
			"formula": "B = {(x_1, y_1), ..., (x_m, y_m)}",
			"weights_modified": false,
		},
		{
			"id": "forward",
			"name": "② 前向推理",
			"headline": "当前参数逐样本算出预测值 ŷ",
			"description": "数据沿网络自左向右前向流动，产出本步预测，不改动参数。",
			"formula": "ŷ = w · x + b",
			"weights_modified": false,
		},
		{
			"id": "loss",
			"name": "③ 计算损失",
			"headline": "度量预测 ŷ 与真值 y 的平均误差",
			"description": "损失函数将误差汇总成可微标量，指引参数应当向哪边调整。",
			"formula": "L = (1/m) Σ (ŷ_i − y_i)²",
			"weights_modified": false,
		},
		{
			"id": "backward",
			"name": "④ 反向求梯度",
			"headline": "按链式法则计算每个参数的偏导数",
			"description": "误差信号逆流归责，算出 ∂L/∂w 与 ∂L/∂b，尚未真正改写权重。",
			"formula": "∇L = [∂L/∂w, ∂L/∂b]",
			"weights_modified": false,
		},
		{
			"id": "update",
			"name": "⑤ 优化器更新权重",
			"headline": "沿负梯度迈出一步，真正修改参数 θ",
			"description": "唯有优化器步会改写模型权重，更新后同一批次损失显著下降。",
			"formula": "θ_new = θ_old − η · ∇L(θ_old)",
			"weights_modified": true,
		},
	]

	var cur: Dictionary = stages[idx] as Dictionary
	var weights_modified := bool(cur["weights_modified"])
	return {
		"stage_index": idx,
		"stage_count": 5,
		"stage_id": str(cur["id"]),
		"stage_name": str(cur["name"]),
		"headline": str(cur["headline"]),
		"description": str(cur["description"]),
		"formula": str(cur["formula"]),
		"weights_modified": weights_modified,
		"telemetry": {
			"batch_size": n,
			"inputs": batch_x,
			"targets": batch_y,
			"predictions": preds_before,
			"w_before": w_before,
			"b_before": b_before,
			"w_after": w_after if weights_modified else w_before,
			"b_after": b_after if weights_modified else b_before,
			"loss_before": loss_before,
			"loss_after": loss_after if weights_modified else loss_before,
			"grad_w": grad_w if idx >= 3 else 0.0,
			"grad_b": grad_b if idx >= 3 else 0.0,
			"learning_rate": lr,
		},
		"stages": stages,
	}

## Chapter 1.2: Linear predictions, residuals, and exact convex MSE loss bowl.
static func eval_chapter_1_2_loss(slope_w: float) -> Dictionary:
	# sum(x^2) = 10.0, sum(x*y) = 15.0 => analytical optimum w* = 1.5, MSE(w*) = 0.012.
	var xs: Array[float] = [-2.0, -1.0, 0.0, 1.0, 2.0]
	var ys: Array[float] = [-3.0, -1.6, 0.2, 1.4, 3.0]
	var n := xs.size()
	var optimal_w: float = 1.5

	var points: Array = []
	var predictions: Array[float] = []
	var residuals: Array[float] = []
	var squared_errors: Array[float] = []
	var sq_sum: float = 0.0
	var grad_w: float = 0.0

	for i in range(n):
		var pred := slope_w * xs[i]
		var res := pred - ys[i]
		var sq := res * res
		points.append({"x": xs[i], "y": ys[i]})
		predictions.append(pred)
		residuals.append(res)
		squared_errors.append(sq)
		sq_sum += sq
		grad_w += (2.0 * res * xs[i]) / float(n)

	var mse: float = sq_sum / float(n)

	var bowl_w: Array[float] = []
	var bowl_mse: Array[float] = []
	for k in range(21):
		var w_sample: float = -1.0 + float(k) * 0.2
		var sample_sq: float = 0.0
		for i in range(n):
			var d := w_sample * xs[i] - ys[i]
			sample_sq += d * d
		bowl_w.append(w_sample)
		bowl_mse.append(sample_sq / float(n))

	var near_opt := absf(slope_w - optimal_w) <= 0.15
	var feedback := "已接近损失碗谷底，残差弹簧总能量最低。"
	if not near_opt:
		feedback = "梯度为正，向右偏高，应减小斜率 w 滑向谷底。" if grad_w > 0.0 else "梯度为负，向左偏低，应增大斜率 w 滑向谷底。"

	return {
		"slope_w": slope_w,
		"optimal_w": optimal_w,
		"points": points,
		"predictions": predictions,
		"residuals": residuals,
		"squared_errors": squared_errors,
		"mse": mse,
		"grad_w": grad_w,
		"bowl_w": bowl_w,
		"bowl_mse": bowl_mse,
		"near_optimum": near_opt,
		"feedback": feedback,
	}

## Chapter 1.3 & Dawn Cavern Crystal Rail: exact quadratic gradient descent trajectory.
static func eval_chapter_1_3_lr(
	eta: float,
	steps: int = 8,
	curvature: float = 2.0,
	start: float = 1.0,
	goal: float = 0.01
) -> Dictionary:
	var n_steps := maxi(1, steps)
	var position: float = start
	var turns: int = 0
	var positions: Array[float] = [position]
	var losses: Array[float] = [0.5 * curvature * position * position]

	for _i in range(n_steps):
		var next_pos: float = position - eta * curvature * position
		if position * next_pos < 0.0:
			turns += 1
		position = next_pos
		positions.append(position)
		losses.append(0.5 * curvature * position * position)

	var initial_loss: float = losses[0]
	var final_loss: float = losses[n_steps]
	var diverged: bool = is_nan(final_loss) or is_inf(final_loss) \
		or final_loss > initial_loss \
		or (eta > 0.0 and eta * curvature >= 2.0) \
		or eta < 0.0
	var passed: bool = (not diverged) and final_loss <= goal and turns == 0

	var status: String = "slow"
	if diverged:
		status = "diverged"
	elif final_loss <= goal:
		status = "converged"

	var feedback: String
	if passed:
		feedback = "晶球在限步内稳降到谷底。"
	elif diverged:
		feedback = "损失越弹越高，缩小学习率。"
	elif turns > 0:
		feedback = "仍在跨越谷底。收小步幅，尽量不折返。"
	else:
		feedback = "损失下降太慢，可以稍加步幅。"

	return {
		"eta": eta,
		"steps": n_steps,
		"curvature": curvature,
		"start": start,
		"goal": goal,
		"positions": positions,
		"losses": losses,
		"initial_loss": initial_loss,
		"final_loss": final_loss,
		"turns": turns,
		"oscillating": turns > 0,
		"status": status,
		"passed": passed,
		"feedback": feedback,
	}

## Chapter 1.4: Exact site-leakage & mislabel verification matching knowledgeGraph.json node "data".
static func eval_chapter_1_4_data(split_idx: int, a2_is_stone: bool) -> Dictionary:
	var trial: Dictionary = DEFAULT_DATA_TRIAL
	var gd := _get_game_data()
	if gd != null:
		var k_by_id: Variant = gd.get("knowledge_by_id")
		if k_by_id is Dictionary and (k_by_id as Dictionary).has("data"):
			var node_def: Dictionary = (k_by_id as Dictionary)["data"] as Dictionary
			if node_def.get("trial") is Dictionary:
				trial = node_def["trial"] as Dictionary

	var samples: Array = trial.get("samples", DEFAULT_DATA_TRIAL["samples"]) as Array
	var partitions: Array = trial.get("partitions", DEFAULT_DATA_TRIAL["partitions"]) as Array
	var label_sample: String = str(trial.get("labelSample", "A2"))
	var clamped_idx := clampi(split_idx, 0, partitions.size() - 1)
	var split: Array = partitions[clamped_idx] as Array

	var split_counts: Array[int] = [0, 0, 0]
	var sites: Dictionary = {}
	var label_fixed := false

	for i in range(samples.size()):
		var sample: Dictionary = samples[i] as Dictionary
		var partition: int = int(split[i])
		split_counts[partition] += 1
		var site := str(sample["site"])
		if not sites.has(site):
			sites[site] = {}
		(sites[site] as Dictionary)[partition] = true
		if str(sample["id"]) == label_sample:
			label_fixed = (a2_is_stone == bool(sample["stone"]))

	var leak_count: int = 0
	for site_key in sites.keys():
		if (sites[site_key] as Dictionary).size() > 1:
			leak_count += 1

	var leakage_found := leak_count > 0
	var held_out := split_counts[1] > 0 and split_counts[2] > 0
	var passed := label_fixed and (not leakage_found) and held_out

	var feedback: String
	if leakage_found:
		feedback = "同地画面跨区，模型可能认地点冒充认桥。"
	elif not held_out:
		feedback = "验证和测试都需要独立档案。"
	elif label_fixed:
		feedback = "场地隔离，标注通过。"
	else:
		feedback = "A2 是石拱，请按观测校正标签。"

	return {
		"split_idx": clamped_idx,
		"a2_is_stone": a2_is_stone,
		"leak_count": leak_count,
		"leakage_found": leakage_found,
		"label_fixed": label_fixed,
		"held_out": held_out,
		"split_counts": split_counts,
		"passed": passed,
		"feedback": feedback,
	}

## Chapter 2.2: 3x3 valid convolution + 2x2 max-pooling for vertical_edge / horizontal_edge / sharpen.
static func eval_chapter_2_2_conv(grid_5x5: Array, kernel_name: String) -> Dictionary:
	var resolved_name := kernel_name if CONV_KERNELS.has(kernel_name) else "vertical_edge"
	var kernel: Array = CONV_KERNELS[resolved_name] as Array

	# Normalize input to a clean 5x5 float matrix (supports 5x5 nested or 25-element flat arrays).
	var grid: Array = []
	if grid_5x5.size() == 5 and grid_5x5[0] is Array:
		for r in range(5):
			var row: Array[float] = []
			var src_row: Array = grid_5x5[r] as Array
			for c in range(5):
				row.append(float(src_row[c]) if c < src_row.size() else 0.0)
			grid.append(row)
	elif grid_5x5.size() >= 25:
		for r in range(5):
			var row: Array[float] = []
			for c in range(5):
				row.append(float(grid_5x5[r * 5 + c]))
			grid.append(row)
	else:
		for r in range(5):
			var row: Array[float] = []
			for c in range(5):
				row.append(1.0 if c >= 2 else 0.0)
			grid.append(row)

	# Valid 3x3 convolution -> 3x3 feature map + ReLU map.
	var feature_map: Array = []
	var relu_map: Array = []
	var max_act: float = -INF
	var min_act: float = INF
	for r in range(3):
		var feat_row: Array[float] = []
		var relu_row: Array[float] = []
		for c in range(3):
			var acc: float = 0.0
			for kr in range(3):
				var k_row: Array = kernel[kr] as Array
				var g_row: Array = grid[r + kr] as Array
				for kc in range(3):
					acc += float(g_row[c + kc]) * float(k_row[kc])
			feat_row.append(acc)
			relu_row.append(maxf(0.0, acc))
			if acc > max_act:
				max_act = acc
			if acc < min_act:
				min_act = acc
		feature_map.append(feat_row)
		relu_map.append(relu_row)

	# 2x2 MaxPool (stride 1) over the 3x3 feature map -> 2x2 pooled map.
	var pooled_map: Array = []
	var relu_pooled: Array = []
	for r in range(2):
		var p_row: Array[float] = []
		var rp_row: Array[float] = []
		for c in range(2):
			var v00 := float((feature_map[r] as Array)[c])
			var v01 := float((feature_map[r] as Array)[c + 1])
			var v10 := float((feature_map[r + 1] as Array)[c])
			var v11 := float((feature_map[r + 1] as Array)[c + 1])
			var m := maxf(maxf(v00, v01), maxf(v10, v11))
			p_row.append(m)
			rp_row.append(maxf(0.0, m))
		pooled_map.append(p_row)
		relu_pooled.append(rp_row)

	var feedback_map := {
		"vertical_edge": "竖边缘核沿横向求差，突出左右明暗分界。",
		"horizontal_edge": "横边缘核沿纵向求差，突出上下明暗分界。",
		"sharpen": "中心锐化核增强局部对比，同时保持均匀区均值不变。",
	}

	return {
		"kernel_name": resolved_name,
		"kernel": kernel,
		"input_shape": [5, 5],
		"feature_map": feature_map,
		"feature_shape": [3, 3],
		"relu_map": relu_map,
		"pooled_map": pooled_map,
		"relu_pooled": relu_pooled,
		"pooled_shape": [2, 2],
		"max_activation": max_act,
		"min_activation": min_act,
		"shared_params": 9,
		"feedback": str(feedback_map.get(resolved_name, "")),
	}

## Chapter 2.3: Real scaled dot-product Q/K/V softmax attention over ["小猫","追","球","因为","它","饿"].
static func eval_chapter_2_3_attention(query_idx: int, causal_mask: bool = false) -> Dictionary:
	var n := ATTENTION_TOKENS.size()
	var d_k := 4
	var inv_sqrt_d := 1.0 / sqrt(float(d_k))
	var q_idx := clampi(query_idx, 0, n - 1)

	var raw_scores: Array = []
	var scaled_scores: Array = []
	var attention_matrix: Array = []
	var context_vectors: Array = []

	for i in range(n):
		var q_vec: Array = ATTENTION_Q[i] as Array
		var raw_row: Array[float] = []
		var scaled_row: Array[float] = []
		var masked_logits: Array[float] = []
		for j in range(n):
			var k_vec: Array = ATTENTION_K[j] as Array
			var dot_val: float = 0.0
			for d in range(d_k):
				dot_val += float(q_vec[d]) * float(k_vec[d])
			var sc := dot_val * inv_sqrt_d
			raw_row.append(dot_val)
			scaled_row.append(sc)
			masked_logits.append(-INF if (causal_mask and j > i) else sc)
		var attn_row := _softmax(masked_logits)
		raw_scores.append(raw_row)
		scaled_scores.append(scaled_row)
		attention_matrix.append(attn_row)

		var out_vec: Array[float] = [0.0, 0.0, 0.0, 0.0]
		for j in range(n):
			var w := attn_row[j]
			var v_vec: Array = ATTENTION_V[j] as Array
			for d in range(d_k):
				out_vec[d] += w * float(v_vec[d])
		context_vectors.append(out_vec)

	var query_weights: Array = attention_matrix[q_idx] as Array
	var top_key_idx := 0
	var top_weight := -1.0
	var future_weight_sum := 0.0
	for j in range(n):
		var w := float(query_weights[j])
		if w > top_weight:
			top_weight = w
			top_key_idx = j
		if j > q_idx:
			future_weight_sum += w

	var q_tok := ATTENTION_TOKENS[q_idx]
	var top_tok := ATTENTION_TOKENS[top_key_idx]
	var feedback: String
	if causal_mask:
		feedback = "因果掩码已启用：「%s」仅关注历史词元，最强关联为「%s」(%.1f%%)，未来权重 0.0%%。" % [
			q_tok, top_tok, top_weight * 100.0
		]
	else:
		feedback = "双向自注意力：「%s」对全句打分后最强关联为「%s」(%.1f%%)。" % [
			q_tok, top_tok, top_weight * 100.0
		]

	return {
		"tokens": ATTENTION_TOKENS.duplicate(),
		"query_idx": q_idx,
		"query_token": q_tok,
		"causal_mask": causal_mask,
		"d_k": d_k,
		"raw_scores": raw_scores,
		"scaled_scores": scaled_scores,
		"attention_matrix": attention_matrix,
		"query_weights": query_weights,
		"top_key_idx": top_key_idx,
		"top_key_token": top_tok,
		"top_weight": top_weight,
		"future_weight_sum": future_weight_sum,
		"output_vector": context_vectors[q_idx],
		"context_vectors": context_vectors,
		"feedback": feedback,
	}

## Chapter 3.5: Frozen base W vs LoRA 2*d*r trainable parameter ratio & low-rank adaptation convergence.
static func eval_chapter_3_5_lora(rank: int, d_model: int = 512) -> Dictionary:
	var d := maxi(1, d_model)
	var r := clampi(rank, 0, d)
	var base_params: int = d * d
	var lora_params: int = 2 * d * r
	var trainable_ratio: float = float(lora_params) / float(base_params)

	# Target adaptation singular spectrum (intrinsic rank ~8).
	var target_modes: Array[float] = [1.0, 0.72, 0.50, 0.34, 0.22, 0.14, 0.08, 0.05]
	var total_energy: float = 0.0
	for s in target_modes:
		total_energy += s * s

	var active_modes := mini(r, target_modes.size())
	var a_vals: Array[float] = []
	var b_vals: Array[float] = []
	for _k in range(active_modes):
		# Real LoRA init: A nonzero, B = 0 => ΔW = B·A = 0 at step 0.
		a_vals.append(0.8)
		b_vals.append(0.0)

	var steps := 20
	var lr: float = 0.12
	var loss_curve: Array[float] = []

	for step in range(steps + 1):
		var err_energy: float = 0.0
		for k in range(target_modes.size()):
			var approx := (b_vals[k] * a_vals[k]) if k < active_modes else 0.0
			var diff := approx - target_modes[k]
			err_energy += diff * diff
		loss_curve.append(err_energy / total_energy)

		if step < steps:
			for k in range(active_modes):
				var diff := b_vals[k] * a_vals[k] - target_modes[k]
				var grad_a := 2.0 * diff * b_vals[k]
				var grad_b := 2.0 * diff * a_vals[k]
				a_vals[k] -= lr * grad_a
				b_vals[k] -= lr * grad_b

	var final_loss: float = loss_curve[steps]
	var captured_variance: float = clampf(1.0 - final_loss, 0.0, 1.0)
	var efficient: bool = r >= 4 and trainable_ratio <= 0.15 and final_loss <= 0.08

	var feedback: String
	if r == 0:
		feedback = "秩 r = 0 时旁路无参数，冻结基座无法适配新任务。"
	elif trainable_ratio >= 0.5:
		feedback = "秩过大导致可训练参数接近全量微调，失去低秩效率优势。"
	elif efficient:
		feedback = "仅用 %.2f%% 可训练参数即捕获 %.1f%% 适配信号，基座保持冻结。" % [
			trainable_ratio * 100.0, captured_variance * 100.0
		]
	else:
		feedback = "低秩旁路正在拟合主成分，提高秩 r 可进一步降低残差。"

	return {
		"rank": r,
		"d_model": d,
		"base_params": base_params,
		"lora_params": lora_params,
		"trainable_ratio": trainable_ratio,
		"trainable_percent": trainable_ratio * 100.0,
		"memory_savings_ratio": maxf(0.0, 1.0 - trainable_ratio),
		"base_frozen": true,
		"loss_curve": loss_curve,
		"final_loss": final_loss,
		"captured_variance": captured_variance,
		"efficient": efficient,
		"feedback": feedback,
	}

## Chapter 3.7: 4-expert MoE router logits, dense softmax gating, and top-k sparse routing weights.
static func eval_chapter_3_7_moe(token_vec: Vector2, top_k: int = 2) -> Dictionary:
	var k := clampi(top_k, 1, 4)
	var logits: Array[float] = []
	for e in range(4):
		logits.append(token_vec.dot(MOE_GATE_VECS[e]))

	var dense_probs := _softmax(logits)

	var order: Array[int] = [0, 1, 2, 3]
	order.sort_custom(func(a: int, b: int) -> bool:
		if not is_equal_approx(logits[a], logits[b]):
			return logits[a] > logits[b]
		return a < b
	)

	var selected: Array[int] = []
	var selected_set: Dictionary = {}
	for i in range(k):
		var e_idx := order[i]
		selected.append(e_idx)
		selected_set[e_idx] = true

	# Renormalized top-k softmax over selected experts only.
	var masked_logits: Array[float] = []
	for e in range(4):
		masked_logits.append(logits[e] if selected_set.has(e) else -INF)
	var sparse_weights := _softmax(masked_logits)

	var routed_output := Vector2.ZERO
	for e in range(4):
		if sparse_weights[e] > 0.0:
			routed_output += MOE_GATE_VECS[e].normalized() * sparse_weights[e]

	var active_names: Array[String] = []
	for e_idx in selected:
		active_names.append("%s(%.0f%%)" % [MOE_EXPERT_NAMES[e_idx], sparse_weights[e_idx] * 100.0])

	return {
		"token_vec": token_vec,
		"top_k": k,
		"expert_names": MOE_EXPERT_NAMES.duplicate(),
		"logits": logits,
		"softmax_probs": dense_probs,
		"selected_experts": selected,
		"sparse_weights": sparse_weights,
		"active_compute_ratio": float(k) / 4.0,
		"routed_output": routed_output,
		"feedback": "Top-%d 稀疏路由仅激活 %s，单词元算力占比 %.0f%%。" % [
			k, " + ".join(active_names), (float(k) / 4.0) * 100.0
		],
	}

## Exact port of all 7 knowledgeGraph.json station trials from src/world/learning/knowledge.ts.
static func _shortcut_curves(trial: Dictionary, penalty: float, uses_signal: bool = true) -> Dictionary:
	var steps := int(trial.get("steps", 12))
	var rate := float(trial.get("rate", 0.3))
	var scale := float(trial.get("scale", 0.5))
	var shortcut := float(trial.get("shortcut", 0.8))
	var signal_w: float = 0.0
	var shortcut_w: float = 0.0
	var training: Array[float] = []
	var validation: Array[float] = []
	for _i in range(steps + 1):
		var sig_err := (signal_w - 1.0) * (signal_w - 1.0)
		var sc_train := scale * (shortcut_w - shortcut)
		var sc_val := scale * shortcut_w
		training.append(sig_err + sc_train * sc_train)
		validation.append(sig_err + sc_val * sc_val)
		if uses_signal:
			signal_w -= 2.0 * rate * (signal_w - 1.0 + penalty * signal_w)
		shortcut_w -= 2.0 * rate * (scale * scale * (shortcut_w - shortcut) + penalty * shortcut_w)
	return {"training": training, "validation": validation}

static func evaluate_knowledge_trial(node_id: String, values: Dictionary) -> Dictionary:
	var gd := _get_game_data()
	var node: Dictionary = {}
	if gd != null:
		var k_by_id: Variant = gd.get("knowledge_by_id")
		if k_by_id is Dictionary and (k_by_id as Dictionary).has(node_id):
			node = (k_by_id as Dictionary)[node_id] as Dictionary
	var trial: Dictionary = node.get("trial", {}) as Dictionary

	match node_id:
		"data":
			return eval_chapter_1_4_data(int(values.get("split", 0)), int(values.get("label", 0)) != 0)
		"training":
			return eval_chapter_1_3_lr(
				float(values.get("rate", 1.1)),
				int(trial.get("steps", 8)),
				float(trial.get("curvature", 2.0)),
				float(trial.get("start", 1.0)),
				float(trial.get("goal", 0.01))
			)
		"evaluation":
			var curves := _shortcut_curves(trial, 0.0, true)
			var training: Array = curves["training"] as Array
			var validation: Array = curves["validation"] as Array
			var best := 0
			for i in range(1, validation.size()):
				if float(validation[i]) < float(validation[best]):
					best = i
			var picked := clampi(roundi(float(values.get("checkpoint", 12))), 0, validation.size() - 1)
			var diagnosis := int(values.get("diagnosis", 0))
			var passed := (picked == best) and (diagnosis == 1)
			var fb := "分叉说明泛化恶化。较优检查点已恢复。" if passed else (
				"训练损失还在下降。比较这时验证损失的走向。" if diagnosis != 1 else "看验证曲线的低点，调整恢复位置。"
			)
			return {
				"passed": passed,
				"best_checkpoint": best,
				"picked_checkpoint": picked,
				"feedback": fb,
				"series": [
					{"label": "训练损失", "values": training},
					{"label": "验证损失", "values": validation},
				],
			}
		"regularization":
			var penalty := float(values.get("penalty", 0.0))
			var underfit_choice := int(values.get("underfit", 0))
			var curves := _shortcut_curves(trial, penalty, true)
			var underfit := _shortcut_curves(trial, 0.6 if underfit_choice == 0 else 0.0, underfit_choice == 1)
			var training: Array = curves["training"] as Array
			var validation: Array = curves["validation"] as Array
			var u_train: Array = underfit["training"] as Array
			var final_val := float(validation[validation.size() - 1])
			var second := float(u_train[u_train.size() - 1])
			var goal := float(trial.get("goal", 0.09))
			var passed := final_val <= goal and second < 0.05
			var fb := "一只避开了训练捷径，另一只终于能学到有效特征。" if passed else (
				"验证目标 ≤ 0.09。正则过弱保留捷径，过强也会压掉有用信号。" if final_val > goal
				else "第二只连训练集都拟合不了。先让它看到有用特征。"
			)
			return {
				"passed": passed,
				"final_validation": final_val,
				"underfit_train_loss": second,
				"feedback": fb,
				"series": [
					{"label": "训练损失", "values": training},
					{"label": "验证损失", "values": validation},
				],
			}
		"finetuning":
			var base: Array = trial.get("base", [1.0, 1.0]) as Array
			var target: Array = trial.get("target", [1.0, 2.0]) as Array
			var budget := int(trial.get("budget", 4))
			var route := int(values.get("route", 0))
			var r := roundi(float(values.get("rank", 2)))
			var same_base := route != 2
			var cost: int = r * base.size() * 2 if same_base else base.size() * base.size()
			var learned: Array[float] = [float(base[0]), float(base[1])]
			var rate := 0.25
			var input_factor := 1.0
			var output_factor := 0.0
			var curve: Array[float] = []
			var calc_loss := func() -> float:
				var s := 0.0
				for idx_i in range(learned.size()):
					var d := learned[idx_i] - float(target[idx_i])
					s += d * d
				return s
			curve.append(calc_loss.call())
			for _step in range(24):
				if not same_base:
					for idx_i in range(learned.size()):
						learned[idx_i] -= rate * (learned[idx_i] - float(target[idx_i]))
				elif r > 0 and route >= 0 and route < learned.size():
					var residual := learned[route] - float(target[route])
					var g_in := residual * output_factor
					var g_out := residual * input_factor
					input_factor -= rate * g_in
					output_factor -= rate * g_out
					learned[route] = float(base[route]) + output_factor * input_factor
				curve.append(calc_loss.call())
			var err := curve[curve.size() - 1]
			var passed := same_base and cost <= budget and err < 0.01
			var fb: String
			if not same_base:
				fb = "改写了基座主干。把更新移到旁路。"
			elif cost > budget:
				fb = "双矩阵合计超预算，缩小秩。"
			elif passed:
				fb = "冻结主干，rank-1 旁路只修一个通道。"
			else:
				fb = "目标声纹仍偏低。检查通道和秩。"
			return {
				"passed": passed,
				"cost": cost,
				"final_error": err,
				"learned": learned,
				"feedback": fb,
				"series": [{"label": "目标增益平方误差", "values": curve}],
			}
		"alignment":
			var steps := int(trial.get("steps", 12))
			var rate := float(trial.get("rate", 0.3))
			var temperature := float(trial.get("temperature", 0.3))
			var fixed_caption := int(trial.get("fixedCaption", 2))
			var held_out: Array = trial.get("heldOut", [[0.94, 0.22, 0.08], [0.16, 0.96, 0.1], [0.12, 0.07, 0.98]]) as Array
			var paired: Array[int] = [int(values.get("bridge", 1)), int(values.get("tower", 0)), fixed_caption]
			var texts: Array = [[0.3, 0.2, 0.2], [0.2, 0.3, 0.2], [0.2, 0.2, 0.3]]
			var losses: Array[float] = []
			for step in range(steps + 1):
				var normalized: Array = []
				for t in texts:
					normalized.append(_unit_vec(t as Array))
				var grad: Array = [[0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]]
				var loss := 0.0
				for img_i in range(paired.size()):
					var logits: Array[float] = []
					for c in range(3):
						logits.append(float((normalized[c] as Array)[img_i]) / temperature)
					var probs := _softmax(logits)
					var tgt := paired[img_i]
					loss -= log(maxf(1e-12, probs[tgt])) / float(paired.size())
					for cap in range(3):
						var nt: Array = normalized[cap] as Array
						var tv: Array = texts[cap] as Array
						var t_norm := sqrt(float(tv[0]) * float(tv[0]) + float(tv[1]) * float(tv[1]) + float(tv[2]) * float(tv[2]))
						var share := (probs[cap] - (1.0 if cap == tgt else 0.0)) / (float(paired.size()) * temperature * t_norm)
						for coord in range(3):
							(grad[cap] as Array)[coord] = float((grad[cap] as Array)[coord]) + share * ((1.0 if coord == img_i else 0.0) - float(nt[coord]) * float(nt[img_i]))
				losses.append(loss)
				if step < steps:
					for cap in range(3):
						for coord in range(3):
							(texts[cap] as Array)[coord] = float((texts[cap] as Array)[coord]) - rate * float((grad[cap] as Array)[coord])
			var norm_final: Array = []
			for t in texts:
				norm_final.append(_unit_vec(t as Array))
			var correct := 0
			var hits: Array[int] = []
			for img_i in range(held_out.size()):
				var ni := _unit_vec(held_out[img_i] as Array)
				var best_c := 0
				var best_sim := -INF
				for cap in range(3):
					var nt: Array = norm_final[cap] as Array
					var sim := float(nt[0]) * ni[0] + float(nt[1]) * ni[1] + float(nt[2]) * ni[2]
					if sim > best_sim:
						best_sim = sim
						best_c = cap
				hits.append(best_c)
				if best_c == img_i:
					correct += 1
			var all_paired := paired[0] == 0 and paired[1] == 1 and paired[2] == 2
			var passed := (correct == held_out.size()) and all_paired
			return {
				"passed": passed,
				"correct": correct,
				"hits": hits,
				"feedback": "训练配对一致。留出图找到了同义铭牌。" if passed else "损失能下降，铭牌仍可能贴错。看独立图像的检索结果。",
				"series": [{"label": "训练损失", "values": losses}],
			}
		"architecture":
			var keys: Array = trial.get("keys", [1.6, 0.2, 0.9, 3.6]) as Array
			var tok_vals: Array = trial.get("values", [1.0, 0.0, 0.0, -1.0]) as Array
			var query := float(trial.get("query", 1.0))
			var q_index := int(trial.get("queryIndex", 2))
			var min_signal := float(trial.get("minSignal", 0.5))
			var mask_mode := int(values.get("mask", 0))
			var range_end := (keys.size() - 1) if mask_mode == 0 else q_index
			var range_start := (q_index - 1) if mask_mode == 1 else 0
			var logits: Array[float] = []
			for i in range(keys.size()):
				logits.append(-INF if (i < range_start or i > range_end) else float(keys[i]) * query)
			var weights := _softmax(logits)
			var signal_val := 0.0
			var leaked := 0.0
			for i in range(weights.size()):
				signal_val += weights[i] * float(tok_vals[i])
				if i > q_index:
					leaked += weights[i]
			var passed := signal_val >= min_signal and is_zero_approx(leaked)
			var fb := "前缀中的远距线索保留，未来信息被屏蔽。" if passed else (
				"模型偷看了尚未出现的词元。收住可见范围。" if leaked > 0.0 else "只看附近，漏掉了最早的路标。"
			)
			return {
				"passed": passed,
				"signal": signal_val,
				"leaked": leaked,
				"weights": weights,
				"feedback": fb,
				"series": [{"label": "词元注意力", "values": weights}],
			}
		_:
			return {"passed": false, "feedback": "未知试炼节点。", "series": []}


# ==============================================================================
# Phase 2: All 12 Basemap Algorithms (forwarded from BasemapAlgorithms)
# ==============================================================================

## 1. micrograd: step-by-step computational graph forward/backward value+grad tracer
static func eval_micrograd_graph(
	x0: float = 1.2,
	x1: float = -0.8,
	w0: float = 0.5,
	w1: float = -0.4,
	b: float = 0.1,
	target: float = 0.8,
	lr: float = 0.15
) -> Dictionary:
	return BasemapAlgorithms.eval_micrograd_graph(x0, x1, w0, w1, b, target, lr)

## 2. playground: 2-layer MLP forward/backprop & L2 decision boundary grid
static func eval_mlp_boundary(
	hidden_units: int = 4,
	lr: float = 0.25,
	l2: float = 0.005,
	steps: int = 40,
	dataset_kind: String = "xor"
) -> Dictionary:
	return BasemapAlgorithms.eval_mlp_boundary(hidden_units, lr, l2, steps, dataset_kind)

## 3. diffusion-explainer: deterministic seed forward-noise & reverse-denoising timeline
static func eval_diffusion_timeline(
	seed_val: int = 42,
	t_step: int = 5,
	total_steps: int = 10,
	guidance_scale: float = 1.0
) -> Dictionary:
	return BasemapAlgorithms.eval_diffusion_timeline(seed_val, t_step, total_steps, guidance_scale)

## 4. wevi: harbor cargo-tag word2vec context co-occurrence & embedding update
static func eval_word2vec_step(
	target_idx: int = 0,
	context_idx: int = 2,
	lr: float = 0.35,
	steps: int = 1
) -> Dictionary:
	return BasemapAlgorithms.eval_word2vec_step(target_idx, context_idx, lr, steps)

## 5. nn-zero-to-hero: activation saturation & update-to-data ratio diagnostics
static func eval_saturation_diagnostics(
	init_scale: float = 1.0,
	activation: String = "tanh",
	lr: float = 0.05,
	layer_width: int = 8
) -> Dictionary:
	return BasemapAlgorithms.eval_saturation_diagnostics(init_scale, activation, lr, layer_width)

## 6. LLMs-from-scratch: layer freeze plan mask + parameter update verifier
static func eval_freeze_plan(
	plan_id: String = "last-block",
	lr: float = 0.25,
	steps: int = 24,
	small_data: bool = true
) -> Dictionary:
	return BasemapAlgorithms.eval_freeze_plan(plan_id, lr, steps, small_data)

## 7. SwanLab: cross-experiment metric tracker & ablation comparator
static func eval_ablation_tracker(runs_spec: Array = []) -> Dictionary:
	return BasemapAlgorithms.eval_ablation_tracker(runs_spec)

## 8. bertviz: multi-head attention head-view
static func eval_multihead_attention(
	query_idx: int = 4,
	head_idx: int = 0,
	causal_mask: bool = true
) -> Dictionary:
	return BasemapAlgorithms.eval_multihead_attention(query_idx, head_idx, causal_mask)

## 9. cnn-explainer: O(1) stacked receptive field calculator
static func eval_receptive_field(layers: Array = []) -> Dictionary:
	return BasemapAlgorithms.eval_receptive_field(layers)


# ==============================================================================
# Phase 2: Remaining Chapter Simulation Forwarders (1.5, 2.4-2.7, 3.1-3.3, 3.6-3.8)
# ==============================================================================

static func eval_chapter_1_5_overfit(poly_degree: int = 3, l2_lambda: float = 0.01) -> Dictionary:
	return ChapterSimulations.eval_chapter_1_5_overfit(poly_degree, l2_lambda)

static func eval_chapter_2_4_yolo_nms(iou_threshold: float = 0.45, score_threshold: float = 0.40) -> Dictionary:
	return ChapterSimulations.eval_chapter_2_4_yolo_nms(iou_threshold, score_threshold)

static func eval_chapter_2_5_timeseries(
	split_mode: String = "chronological",
	window_size: int = 3,
	normalize_on_all: bool = false
) -> Dictionary:
	return ChapterSimulations.eval_chapter_2_5_timeseries(split_mode, window_size, normalize_on_all)

static func eval_chapter_2_6_tree_gbdt(
	split_feature: String = "wind_speed",
	split_threshold: float = 5.0,
	num_trees: int = 5,
	lr: float = 0.35
) -> Dictionary:
	return ChapterSimulations.eval_chapter_2_6_tree_gbdt(split_feature, split_threshold, num_trees, lr)

static func eval_chapter_2_7_optimizers(
	lr: float = 0.22,
	steps: int = 25,
	weight_decay: float = 0.02
) -> Dictionary:
	return ChapterSimulations.eval_chapter_2_7_optimizers(lr, steps, weight_decay)

static func eval_chapter_3_1_augmentation(aug_modes: Array = ["small_rotation", "color_jitter"]) -> Dictionary:
	return ChapterSimulations.eval_chapter_3_1_augmentation(aug_modes)

static func eval_chapter_3_2_focal_loss(gamma: float = 2.0, decision_threshold: float = 0.35) -> Dictionary:
	return ChapterSimulations.eval_chapter_3_2_focal_loss(gamma, decision_threshold)

static func eval_chapter_3_3_early_stop(checkpoint_step: int = 3, l2_lambda: float = 0.0) -> Dictionary:
	return ChapterSimulations.eval_chapter_3_3_early_stop(checkpoint_step, l2_lambda)

static func eval_chapter_3_6_clip_alignment(
	temperature: float = 0.25,
	pair_order: Array = [0, 1, 2, 3]
) -> Dictionary:
	return ChapterSimulations.eval_chapter_3_6_clip_alignment(temperature, pair_order)

static func eval_chapter_3_7_continual(
	strategy: String = "ewc",
	ewc_lambda: float = 1.8,
	replay_ratio: float = 0.35
) -> Dictionary:
	return ChapterSimulations.eval_chapter_3_7_continual(strategy, ewc_lambda, replay_ratio)

static func eval_chapter_3_8_grad_diagnostics(
	depth: int = 12,
	weight_scale: float = 1.35,
	clip_norm: float = 2.0,
	use_residual: bool = false
) -> Dictionary:
	return ChapterSimulations.eval_chapter_3_8_grad_diagnostics(depth, weight_scale, clip_norm, use_residual)


# ==============================================================================
# Unified 12-Basemap & 21-Chapter Interactive Lab Registry (for @mobile-ux)
# ==============================================================================

static func list_12_basemaps() -> Array:
	return [
		{"id": "micrograd", "chapter": "2.1", "method": "eval_micrograd_graph", "label": "计算图自动微分"},
		{"id": "playground", "chapter": "2.1", "method": "eval_mlp_boundary", "label": "双层 MLP 决策边界"},
		{"id": "cnn-explainer", "chapter": "2.2", "method": "eval_chapter_2_2_conv", "label": "卷积核与感受野"},
		{"id": "transformer-explainer", "chapter": "2.3", "method": "eval_chapter_2_3_attention", "label": "缩放点积自注意力"},
		{"id": "diffusion-explainer", "chapter": "3.9", "method": "eval_diffusion_timeline", "label": "确定性加噪去噪时间轴"},
		{"id": "bertviz", "chapter": "2.3", "method": "eval_multihead_attention", "label": "多头注意力透视"},
		{"id": "wevi", "chapter": "2.3", "method": "eval_word2vec_step", "label": "港口货签词向量两阶段反传"},
		{"id": "StageGraph", "chapter": "1.1", "method": "QuestEngine.missing_prerequisites", "label": "先修知识图谱关卡编排"},
		{"id": "nn-zero-to-hero", "chapter": "3.8", "method": "eval_saturation_diagnostics", "label": "激活饱和与更新参数比诊断"},
		{"id": "LLMs-from-scratch", "chapter": "3.4", "method": "eval_freeze_plan", "label": "分层冻结微调掩码验证"},
		{"id": "SwanLab", "chapter": "3.9", "method": "eval_ablation_tracker", "label": "跨实验指标追踪与单变量消融"},
		{"id": "annotated_deep_learning_paper_implementations", "chapter": "3.7", "method": "eval_chapter_3_7_moe", "label": "MoE 稀疏专家门控路由"},
	]


const BASEMAP_CN_LABELS: Dictionary = {
	"micrograd": "自动微分引擎",
	"playground": "神经网络游乐场",
	"cnn-explainer": "卷积可视工坊",
	"transformer-explainer": "注意力透视仪",
	"diffusion-explainer": "扩散去噪时间轴",
	"bertviz": "多头注意力透视",
	"wevi": "海港词向量工坊",
	"StageGraph": "先修知识图谱",
	"nn-zero-to-hero": "梯度饱和诊断仪",
	"LLMs-from-scratch": "大模型微调工坊",
	"SwanLab": "实验消融追踪板",
	"annotated_deep_learning_paper_implementations": "经典论文算子工坊",
}


static func get_basemap_display_name(basemap_id: String) -> String:
	return str(BASEMAP_CN_LABELS.get(basemap_id, basemap_id))


static func list_all_21_chapters() -> Array:
	var chapters: Array = [
		{
			"id": "1.1", "stage": 1, "title": "1.1 模型是怎么「学」的", "subtitle": "五步训练闭环",
			"basemap_id": "StageGraph", "basemap": "先修知识图谱", "visual_type": "pipeline", "mastery_node": "data",
			"default_params": {"step_idx": 4},
			"controls": [{"id": "step_idx", "label": "训练阶段 (0..4)", "kind": "range", "min": 0, "max": 4, "step": 1}],
		},
		{
			"id": "1.2", "stage": 1, "title": "1.2 损失：模型离正确有多远", "subtitle": "残差与凸损失碗",
			"basemap_id": "micrograd", "basemap": "自动微分引擎", "visual_type": "loss_bowl", "mastery_node": "training",
			"default_params": {"slope_w": 1.5},
			"controls": [{"id": "slope_w", "label": "斜率权重 w", "kind": "range", "min": -1.0, "max": 3.0, "step": 0.1}],
		},
		{
			"id": "1.3", "stage": 1, "title": "1.3 学习率：步子大了会扯着", "subtitle": "梯度下降晶轨",
			"basemap_id": "micrograd", "basemap": "自动微分引擎", "visual_type": "gradient_valley", "mastery_node": "training",
			"default_params": {"eta": 0.32, "steps": 8},
			"controls": [{"id": "eta", "label": "学习率 η", "kind": "range", "min": 0.02, "max": 1.20, "step": 0.02}],
		},
		{
			"id": "1.4", "stage": 1, "title": "1.4 数据：训练的原材料", "subtitle": "地点隔离与错标检测",
			"basemap_id": "StageGraph", "basemap": "先修知识图谱", "visual_type": "data_split", "mastery_node": "data",
			"default_params": {"split_idx": 1, "a2_is_stone": true},
			"controls": [
				{"id": "split_idx", "label": "切分方式", "kind": "choice", "options": ["按编号(泄漏)", "按地点(隔离)", "三区合并"]},
				{"id": "a2_is_stone", "label": "A2 为石桥", "kind": "toggle"},
			],
		},
		{
			"id": "1.5", "stage": 1, "title": "1.5 第一关：过拟合与欠拟合", "subtitle": "多项式阶数与 L2 曲线",
			"basemap_id": "playground", "basemap": "神经网络游乐场", "visual_type": "curve_fit", "mastery_node": "evaluation",
			"default_params": {"poly_degree": 3, "l2_lambda": 0.01},
			"controls": [
				{"id": "poly_degree", "label": "多项式阶数", "kind": "range", "min": 1, "max": 8, "step": 1},
				{"id": "l2_lambda", "label": "L2 正则 λ", "kind": "range", "min": 0.0, "max": 2.0, "step": 0.05},
			],
		},
		{
			"id": "2.1", "stage": 2, "title": "2.1 神经网络内部发生了什么", "subtitle": "micrograd 反传 + MLP 决策边界",
			"basemap_id": "playground", "basemap": "神经网络游乐场", "visual_type": "mlp_boundary", "mastery_node": "evaluation",
			"default_params": {"hidden_units": 4, "lr": 0.25, "l2": 0.005, "dataset_kind": "xor"},
			"controls": [
				{"id": "hidden_units", "label": "隐藏神经元数", "kind": "range", "min": 1, "max": 8, "step": 1},
				{"id": "lr", "label": "学习率", "kind": "range", "min": 0.05, "max": 0.6, "step": 0.05},
				{"id": "l2", "label": "L2 权重衰减", "kind": "range", "min": 0.0, "max": 0.1, "step": 0.005},
			],
		},
		{
			"id": "2.2", "stage": 2, "title": "2.2 图像模型的训练（CNN）", "subtitle": "3×3 卷积核与 2×2 池化",
			"basemap_id": "cnn-explainer", "basemap": "卷积可视工坊", "visual_type": "cnn_heatmap", "mastery_node": "evaluation",
			"default_params": {"kernel_name": "vertical_edge"},
			"controls": [{"id": "kernel_name", "label": "卷积核", "kind": "choice", "options": ["vertical_edge", "horizontal_edge", "sharpen"]}],
		},
		{
			"id": "2.3", "stage": 2, "title": "2.3 文本模型的训练（Transformer）", "subtitle": "Q/K/V 自注意力 + 因果掩码 + 词向量",
			"basemap_id": "transformer-explainer", "basemap": "注意力透视仪", "visual_type": "attention_matrix", "mastery_node": "architecture",
			"default_params": {"query_idx": 4, "causal_mask": true, "head_idx": 0},
			"controls": [
				{"id": "query_idx", "label": "查询词元 (0..5)", "kind": "range", "min": 0, "max": 5, "step": 1},
				{"id": "causal_mask", "label": "因果掩码", "kind": "toggle"},
			],
		},
		{
			"id": "2.4", "stage": 2, "title": "2.4 检测模型的训练", "subtitle": "YOLO IoU 与 NMS 非极大值抑制",
			"basemap_id": "cnn-explainer", "basemap": "卷积可视工坊", "visual_type": "bbox_nms", "mastery_node": "evaluation",
			"default_params": {"iou_threshold": 0.45, "score_threshold": 0.40},
			"controls": [
				{"id": "iou_threshold", "label": "NMS IoU 阈值", "kind": "range", "min": 0.1, "max": 0.95, "step": 0.05},
				{"id": "score_threshold", "label": "置信度阈值", "kind": "range", "min": 0.1, "max": 0.9, "step": 0.05},
			],
		},
		{
			"id": "2.5", "stage": 2, "title": "2.5 时序模型的训练", "subtitle": "因果窗口与时间穿越泄漏检测",
			"basemap_id": "StageGraph", "basemap": "先修知识图谱", "visual_type": "timeseries", "mastery_node": "data",
			"default_params": {"split_mode": "chronological", "window_size": 3, "normalize_on_all": false},
			"controls": [
				{"id": "split_mode", "label": "切分策略", "kind": "choice", "options": ["chronological", "random_shuffle"]},
				{"id": "window_size", "label": "历史窗口步长", "kind": "range", "min": 1, "max": 6, "step": 1},
				{"id": "normalize_on_all", "label": "全量归一化(泄漏)", "kind": "toggle"},
			],
		},
		{
			"id": "2.6", "stage": 2, "title": "2.6 传统机器学习的训练", "subtitle": "决策树基尼/信息增益与 GBDT",
			"basemap_id": "StageGraph", "basemap": "先修知识图谱", "visual_type": "tree_gbdt", "mastery_node": "evaluation",
			"default_params": {"split_feature": "wind_speed", "split_threshold": 5.0, "num_trees": 5},
			"controls": [
				{"id": "split_feature", "label": "切分特征", "kind": "choice", "options": ["wind_speed", "tide_height"]},
				{"id": "split_threshold", "label": "分枝阈值", "kind": "range", "min": 1.5, "max": 8.0, "step": 0.5},
				{"id": "num_trees", "label": "GBDT 树数", "kind": "range", "min": 1, "max": 12, "step": 1},
			],
		},
		{
			"id": "2.7", "stage": 2, "title": "2.7 优化器与正则：刹车和方向盘", "subtitle": "SGD / Momentum / RMSProp / AdamW 峡谷竞速",
			"basemap_id": "annotated_deep_learning_paper_implementations", "basemap": "经典论文算子工坊", "visual_type": "optimizer_race", "mastery_node": "regularization",
			"default_params": {"lr": 0.22, "steps": 25, "weight_decay": 0.02},
			"controls": [
				{"id": "lr", "label": "学习率 η", "kind": "range", "min": 0.04, "max": 0.40, "step": 0.02},
				{"id": "weight_decay", "label": "解耦权重衰减 λ", "kind": "range", "min": 0.0, "max": 0.2, "step": 0.02},
			],
		},
		{
			"id": "3.1", "stage": 3, "title": "3.1 数据增强：无中生有造数据", "subtitle": "保义增强 vs 语义破坏",
			"basemap_id": "cnn-explainer", "basemap": "卷积可视工坊", "visual_type": "augmentation", "mastery_node": "data",
			"default_params": {"aug_modes": ["small_rotation", "color_jitter"]},
			"controls": [{"id": "aug_modes", "label": "增强组合", "kind": "multi", "options": ["small_rotation", "color_jitter", "random_crop", "vertical_flip_digit", "label_shuffle"]}],
		},
		{
			"id": "3.2", "stage": 3, "title": "3.2 难样本：让模型栽跟头的那些", "subtitle": "类别不平衡与 Focal Loss",
			"basemap_id": "annotated_deep_learning_paper_implementations", "basemap": "经典论文算子工坊", "visual_type": "focal_loss", "mastery_node": "evaluation",
			"default_params": {"gamma": 2.0, "decision_threshold": 0.35},
			"controls": [
				{"id": "gamma", "label": "Focal 聚焦指数 γ", "kind": "range", "min": 0.0, "max": 4.0, "step": 0.5},
				{"id": "decision_threshold", "label": "正例判定阈值", "kind": "range", "min": 0.1, "max": 0.9, "step": 0.05},
			],
		},
		{
			"id": "3.3", "stage": 3, "title": "3.3 早停与检查点：见好就收", "subtitle": "双曲线拐点恢复与 L2 协同",
			"basemap_id": "SwanLab", "basemap": "实验消融追踪板", "visual_type": "early_stop", "mastery_node": "regularization",
			"default_params": {"checkpoint_step": 3, "l2_lambda": 0.0},
			"controls": [
				{"id": "checkpoint_step", "label": "恢复检查点步号", "kind": "range", "min": 0, "max": 12, "step": 1},
				{"id": "l2_lambda", "label": "L2 强度 λ", "kind": "range", "min": 0.0, "max": 1.0, "step": 0.05},
			],
		},
		{
			"id": "3.4", "stage": 3, "title": "3.4 冻结微调：只学最后的门", "subtitle": "分层冻结掩码验证",
			"basemap_id": "LLMs-from-scratch", "basemap": "大模型微调工坊", "visual_type": "freeze_plan", "mastery_node": "finetuning",
			"default_params": {"plan_id": "last-block", "lr": 0.25, "steps": 24},
			"controls": [
				{"id": "plan_id", "label": "冻结策略", "kind": "choice", "options": ["head-only", "last-block", "full"]},
				{"id": "lr", "label": "微调学习率", "kind": "range", "min": 0.05, "max": 0.5, "step": 0.05},
			],
		},
		{
			"id": "3.5", "stage": 3, "title": "3.5 LoRA：小旁路撬动大模型", "subtitle": "冻结基座与低秩 ΔW=B·A",
			"basemap_id": "LLMs-from-scratch", "basemap": "大模型微调工坊", "visual_type": "lora_diagram", "mastery_node": "finetuning",
			"default_params": {"rank": 8, "d_model": 512},
			"controls": [
				{"id": "rank", "label": "低秩维度 r", "kind": "range", "min": 0, "max": 64, "step": 2},
				{"id": "d_model", "label": "主干维度 d", "kind": "choice", "options": [256, 512, 1024]},
			],
		},
		{
			"id": "3.6", "stage": 3, "title": "3.6 多模态小模型的训练", "subtitle": "CLIP 对称 InfoNCE 图文对齐矩阵",
			"basemap_id": "annotated_deep_learning_paper_implementations", "basemap": "经典论文算子工坊", "visual_type": "clip_matrix", "mastery_node": "alignment",
			"default_params": {"temperature": 0.25, "pair_order": [0, 1, 2, 3]},
			"controls": [{"id": "temperature", "label": "对比温度 τ", "kind": "range", "min": 0.05, "max": 1.5, "step": 0.05}],
		},
		{
			"id": "3.7", "stage": 3, "title": "3.7 持续预训练：给模型续课", "subtitle": "EWC / 回放抗遗忘 + MoE 专家路由",
			"basemap_id": "annotated_deep_learning_paper_implementations", "basemap": "经典论文算子工坊", "visual_type": "continual_moe", "mastery_node": "regularization",
			"default_params": {"strategy": "ewc", "ewc_lambda": 1.8, "replay_ratio": 0.35, "top_k": 2},
			"controls": [
				{"id": "strategy", "label": "抗遗忘策略", "kind": "choice", "options": ["naive", "freeze", "replay", "ewc"]},
				{"id": "top_k", "label": "MoE Top-K", "kind": "range", "min": 1, "max": 4, "step": 1},
			],
		},
		{
			"id": "3.8", "stage": 3, "title": "3.8 训练失败的原因诊断图谱", "subtitle": "梯度爆炸/消失裁剪 + 饱和度诊断",
			"basemap_id": "nn-zero-to-hero", "basemap": "梯度饱和诊断仪", "visual_type": "grad_diagnostics", "mastery_node": "training",
			"default_params": {"depth": 12, "weight_scale": 1.35, "clip_norm": 2.0, "use_residual": false, "init_scale": 1.0},
			"controls": [
				{"id": "weight_scale", "label": "层间梯度倍率", "kind": "range", "min": 0.4, "max": 1.8, "step": 0.1},
				{"id": "clip_norm", "label": "梯度裁剪上限", "kind": "range", "min": 0.0, "max": 10.0, "step": 0.5},
				{"id": "use_residual", "label": "残差连接", "kind": "toggle"},
			],
		},
		{
			"id": "3.9", "stage": 3, "title": "3.9 自由实验区（精英）", "subtitle": "SwanLab 消融追踪 + 扩散去噪时间轴",
			"basemap_id": "SwanLab", "basemap": "实验消融追踪板", "visual_type": "ablation_diffusion", "mastery_node": "architecture",
			"default_params": {"seed": 42, "t_step": 5, "guidance_scale": 1.0},
			"controls": [
				{"id": "t_step", "label": "扩散时间步 t (0..10)", "kind": "range", "min": 0, "max": 10, "step": 1},
				{"id": "guidance_scale", "label": "引导强度", "kind": "range", "min": 0.2, "max": 2.0, "step": 0.2},
			],
		},
	]
	return chapters


static func get_chapter_sim(chapter_id: String, params: Dictionary = {}) -> Dictionary:
	var meta: Dictionary = {}
	for entry_v in list_all_21_chapters():
		var entry: Dictionary = entry_v as Dictionary
		if str(entry["id"]) == chapter_id:
			meta = entry
			break
	if meta.is_empty():
		return {"chapter_id": chapter_id, "error": "unknown_chapter", "passed": false, "feedback": "未知章节 ID: %s" % chapter_id}

	var result: Dictionary = {}
	match chapter_id:
		"1.1":
			result = eval_chapter_1_1_loop(int(params.get("step_idx", 4)))
			result["passed"] = bool(result.get("weights_modified", false))
			result["feedback"] = str(result.get("description", ""))
		"1.2":
			result = eval_chapter_1_2_loss(float(params.get("slope_w", 1.5)))
			result["passed"] = bool(result.get("near_optimum", false))
		"1.3":
			result = eval_chapter_1_3_lr(
				float(params.get("eta", 0.32)),
				int(params.get("steps", 8)),
				float(params.get("curvature", 2.0)),
				float(params.get("start", 1.0)),
				float(params.get("goal", 0.01))
			)
		"1.4":
			result = eval_chapter_1_4_data(
				int(params.get("split_idx", 1)),
				bool(params.get("a2_is_stone", true))
			)
		"1.5":
			result = eval_chapter_1_5_overfit(
				int(params.get("poly_degree", 3)),
				float(params.get("l2_lambda", 0.01))
			)
		"2.1":
			var mlp := eval_mlp_boundary(
				int(params.get("hidden_units", 4)),
				float(params.get("lr", 0.25)),
				float(params.get("l2", 0.005)),
				int(params.get("steps", 40)),
				str(params.get("dataset_kind", "xor"))
			)
			var mg := eval_micrograd_graph(
				float(params.get("x0", 1.2)),
				float(params.get("x1", -0.8)),
				float(params.get("w0", 0.5)),
				float(params.get("w1", -0.4)),
				float(params.get("b", 0.1)),
				float(params.get("target", 0.8)),
				float(params.get("lr", 0.15))
			)
			result = mlp
			result["micrograd"] = mg
		"2.2":
			var default_grid: Array = [
				[0.0, 0.0, 1.0, 1.0, 0.0],
				[0.0, 0.0, 1.0, 1.0, 0.0],
				[1.0, 1.0, 1.0, 1.0, 1.0],
				[1.0, 1.0, 1.0, 1.0, 1.0],
				[0.0, 0.0, 1.0, 1.0, 0.0],
			]
			var kname := str(params.get("kernel_name", "vertical_edge"))
			result = eval_chapter_2_2_conv(params.get("grid_5x5", default_grid) as Array, kname)
			result["receptive_field"] = eval_receptive_field()
			result["passed"] = kname == "vertical_edge" or kname == "horizontal_edge"
		"2.3":
			var q_idx := int(params.get("query_idx", 4))
			var causal := bool(params.get("causal_mask", true))
			result = eval_chapter_2_3_attention(q_idx, causal)
			result["multihead"] = eval_multihead_attention(q_idx, int(params.get("head_idx", 0)), causal)
			result["word2vec"] = eval_word2vec_step(int(params.get("target_idx", 0)), int(params.get("context_idx", 2)))
			result["passed"] = causal and float(result.get("future_weight_sum", 1.0)) <= 1e-6
		"2.4":
			result = eval_chapter_2_4_yolo_nms(
				float(params.get("iou_threshold", 0.45)),
				float(params.get("score_threshold", 0.40))
			)
		"2.5":
			result = eval_chapter_2_5_timeseries(
				str(params.get("split_mode", "chronological")),
				int(params.get("window_size", 3)),
				bool(params.get("normalize_on_all", false))
			)
		"2.6":
			result = eval_chapter_2_6_tree_gbdt(
				str(params.get("split_feature", "wind_speed")),
				float(params.get("split_threshold", 5.0)),
				int(params.get("num_trees", 5)),
				float(params.get("lr", 0.35))
			)
		"2.7":
			result = eval_chapter_2_7_optimizers(
				float(params.get("lr", 0.22)),
				int(params.get("steps", 25)),
				float(params.get("weight_decay", 0.02))
			)
		"3.1":
			result = eval_chapter_3_1_augmentation(
				params.get("aug_modes", ["small_rotation", "color_jitter"]) as Array
			)
		"3.2":
			result = eval_chapter_3_2_focal_loss(
				float(params.get("gamma", 2.0)),
				float(params.get("decision_threshold", 0.35))
			)
		"3.3":
			result = eval_chapter_3_3_early_stop(
				int(params.get("checkpoint_step", 3)),
				float(params.get("l2_lambda", 0.0))
			)
		"3.4":
			result = eval_freeze_plan(
				str(params.get("plan_id", "last-block")),
				float(params.get("lr", 0.25)),
				int(params.get("steps", 24)),
				bool(params.get("small_data", true))
			)
		"3.5":
			result = eval_chapter_3_5_lora(
				int(params.get("rank", 8)),
				int(params.get("d_model", 512))
			)
			result["passed"] = bool(result.get("efficient", false))
		"3.6":
			result = eval_chapter_3_6_clip_alignment(
				float(params.get("temperature", 0.25)),
				params.get("pair_order", [0, 1, 2, 3]) as Array
			)
		"3.7":
			var cont := eval_chapter_3_7_continual(
				str(params.get("strategy", "ewc")),
				float(params.get("ewc_lambda", 1.8)),
				float(params.get("replay_ratio", 0.35))
			)
			var tok_vec: Vector2 = params.get("token_vec", Vector2(1.1, 0.8)) as Vector2
			cont["moe"] = eval_chapter_3_7_moe(tok_vec, int(params.get("top_k", 2)))
			result = cont
		"3.8":
			var gdiag := eval_chapter_3_8_grad_diagnostics(
				int(params.get("depth", 12)),
				float(params.get("weight_scale", 1.35)),
				float(params.get("clip_norm", 2.0)),
				bool(params.get("use_residual", false))
			)
			gdiag["saturation"] = eval_saturation_diagnostics(
				float(params.get("init_scale", 1.0)),
				str(params.get("activation", "tanh")),
				float(params.get("lr", 0.05))
			)
			result = gdiag
		"3.9":
			var diff_res := eval_diffusion_timeline(
				int(params.get("seed", 42)),
				int(params.get("t_step", 5)),
				int(params.get("total_steps", 10)),
				float(params.get("guidance_scale", 1.0))
			)
			var abl_res := eval_ablation_tracker(params.get("runs_spec", []) as Array)
			result = abl_res
			result["diffusion"] = diff_res
			result["passed"] = bool(abl_res.get("passed", false)) and bool(diff_res.get("passed", false))

	result["chapter_id"] = chapter_id
	result["title"] = str(meta["title"])
	result["subtitle"] = str(meta["subtitle"])
	result["stage"] = int(meta["stage"])
	result["basemap"] = str(meta["basemap"])
	result["visual_type"] = str(meta["visual_type"])
	result["mastery_node"] = str(meta["mastery_node"])
	return result


# ==============================================================================
# 4th Sanctuary「潮汐圣殿」(`tide-echo-ruins`) 3-Act Training Echo Kernels
# ==============================================================================

static func _curve_second_diff_roughness(ys: Array) -> float:
	if ys.size() < 3:
		return 0.0
	var energy := 0.0
	for i in range(1, ys.size() - 1):
		var d2 := float(ys[i + 1]) - 2.0 * float(ys[i]) + float(ys[i - 1])
		energy += d2 * d2
	return energy


## Act I — Regularization L2 Smoothing: exact Ridge polynomial curve smoothing + shortcut suppression.
static func eval_tidal_echo_act1_regularization(l2_lambda: float = 0.25, poly_degree: int = 7) -> Dictionary:
	var deg := clampi(poly_degree, 3, 8)
	var lam := clampf(l2_lambda, 0.0, 5.0)
	var baseline := eval_chapter_1_5_overfit(deg, 0.0)
	var reg := eval_chapter_1_5_overfit(deg, lam)
	var trial_reg := evaluate_knowledge_trial("regularization", {"penalty": lam, "underfit": 1})

	var base_y: Array = baseline.get("curve_y", []) as Array
	var reg_y: Array = reg.get("curve_y", []) as Array
	var xs: Array = reg.get("curve_x", []) as Array

	var unreg_rough := _curve_second_diff_roughness(base_y)
	var reg_rough := _curve_second_diff_roughness(reg_y)
	var rough_red := 1.0 - (reg_rough / maxf(1e-9, unreg_rough))

	var base_norm := float(baseline.get("coeff_norm", 0.0))
	var reg_norm := float(reg.get("coeff_norm", 0.0))
	var base_val_mse := float(baseline.get("val_mse", 1.0))
	var reg_val_mse := float(reg.get("val_mse", 1.0))
	var reg_train_mse := float(reg.get("train_mse", 1.0))
	var shortcut_val := float(trial_reg.get("final_validation", 1.0))
	var shortcut_ok := bool(trial_reg.get("passed", false))

	var curve_samples: Array = []
	for i in range(mini(xs.size(), mini(base_y.size(), reg_y.size()))):
		var xv := float(xs[i])
		curve_samples.append({
			"x": xv,
			"y_true": sin(1.5 * xv),
			"y_unregularized": float(base_y[i]),
			"y_regularized": float(reg_y[i]),
		})

	var regime := "smoothed_balanced"
	if lam < 0.04:
		regime = "overfit_spiky"
	elif lam >= 0.8 or (reg_train_mse > 0.06 and reg_val_mse > 0.06):
		regime = "underfit_flat"
	elif not shortcut_ok or reg_val_mse >= base_val_mse * 0.95:
		regime = "overfit_spiky"

	var passed := shortcut_ok and (reg_val_mse < base_val_mse) and (rough_red >= 0.50) and (reg_norm < base_norm)
	var fb: String
	if passed:
		fb = "第一幕「正则化平顺」达成：λ=%.2f 使曲线曲率粗糙度下降 %.1f%%，权重 L2 范数 %.2f → %.2f，验证误差压降至 %.4f。" % [
			lam, rough_red * 100.0, base_norm, reg_norm, reg_val_mse
		]
	elif lam < 0.05:
		fb = "正则惩罚 λ=%.2f 过弱：高阶多项式仍剧烈抖动且依赖捷径特征，请适度提高 λ（推荐 0.15~0.45）。" % lam
	else:
		fb = "正则惩罚 λ=%.2f 过强：有效信号被过度压平导致欠拟合，请回调至适中区间（推荐 0.15~0.45）。" % lam

	return {
		"act": 1,
		"act_name": "正则化平顺",
		"l2_lambda": lam,
		"poly_degree": deg,
		"unregularized_roughness": unreg_rough,
		"regularized_roughness": reg_rough,
		"roughness_reduction_ratio": rough_red,
		"unregularized_weight_norm": base_norm,
		"weight_l2_norm": reg_norm,
		"train_mse": reg_train_mse,
		"val_mse": reg_val_mse,
		"unregularized_val_mse": base_val_mse,
		"shortcut_val_loss": shortcut_val,
		"shortcut_passed": shortcut_ok,
		"curve_samples": curve_samples,
		"regime": regime,
		"passed": passed,
		"feedback": fb,
	}


## Act II — LoRA Low-Rank Bypass (ΔW = (α/r) · B·A): exact parameter count, frozen backbone, & convergence gain.
static func eval_tidal_echo_act2_lora(
	rank: int = 8,
	d_in: int = 512,
	d_out: int = 512,
	alpha: float = 16.0,
	steps: int = 20
) -> Dictionary:
	var di := maxi(1, d_in)
	var do_dim := maxi(1, d_out)
	var r := clampi(rank, 0, mini(di, do_dim))
	var base_params: int = di * do_dim
	var lora_a_params: int = r * di
	var lora_b_params: int = do_dim * r
	var lora_params: int = lora_a_params + lora_b_params
	var trainable_ratio: float = float(lora_params) / float(base_params)
	var scaling: float = (alpha / float(r)) if r > 0 else 0.0
	var param_reduction: float = float(base_params) / float(maxi(1, lora_params))

	# Reuse exact singular-spectrum LoRA convergence kernel (ΔW = B·A initialized at 0 via B=0)
	var target_modes: Array[float] = [1.0, 0.72, 0.50, 0.34, 0.22, 0.14, 0.08, 0.05]
	var total_energy := 0.0
	for s in target_modes:
		total_energy += s * s

	var active_modes := mini(r, target_modes.size())
	var a_vals: Array[float] = []
	var b_vals: Array[float] = []
	for _k in range(active_modes):
		a_vals.append(0.8)
		b_vals.append(0.0) # Exact LoRA init: B = 0 => ΔW(0) = B·A = 0

	var n_steps := clampi(steps, 1, 60)
	var lr := 0.12
	var loss_curve: Array[float] = []
	for step in range(n_steps + 1):
		var err_energy := 0.0
		for k in range(target_modes.size()):
			var approx := (b_vals[k] * a_vals[k]) if k < active_modes else 0.0
			var diff := approx - target_modes[k]
			err_energy += diff * diff
		loss_curve.append(err_energy / total_energy)
		if step < n_steps:
			for k in range(active_modes):
				var diff := b_vals[k] * a_vals[k] - target_modes[k]
				var grad_a := 2.0 * diff * b_vals[k]
				var grad_b := 2.0 * diff * a_vals[k]
				a_vals[k] -= lr * grad_a
				b_vals[k] -= lr * grad_b

	var init_loss := loss_curve[0]
	var final_loss := loss_curve[n_steps]
	var convergence_gain := maxf(0.0, init_loss - final_loss)
	var captured_variance := clampf(1.0 - final_loss, 0.0, 1.0)
	var passed := r >= 4 and trainable_ratio <= 0.15 and final_loss <= 0.08

	var fb: String
	if r == 0:
		fb = "秩 r = 0：旁路参数为 0，冻结主干无法获得适配增益。"
	elif trainable_ratio > 0.15:
		fb = "秩 r = %d 参数占比 %.2f%% 过高，失去低秩旁路压缩优势。" % [r, trainable_ratio * 100.0]
	elif passed:
		fb = "第二幕「LoRA 低秩旁路」达成：ΔW = B·A 仅训 %d/%d 参数（%.2f%%，压缩 %.1f×），主干零漂移并获得 %.1f%% 收敛增益！" % [
			lora_params, base_params, trainable_ratio * 100.0, param_reduction, convergence_gain * 100.0
		]
	else:
		fb = "秩 r = %d 适配残差仍偏高（末步 Loss=%.4f），请调高至 r ∈ [4, 32]。" % [r, final_loss]

	return {
		"act": 2,
		"act_name": "LoRA 低秩旁路",
		"rank": r,
		"d_in": di,
		"d_out": do_dim,
		"alpha": alpha,
		"lora_scaling": scaling,
		"base_params": base_params,
		"lora_a_params": lora_a_params,
		"lora_b_params": lora_b_params,
		"lora_params": lora_params,
		"trainable_ratio": trainable_ratio,
		"trainable_percent": trainable_ratio * 100.0,
		"param_reduction_factor": param_reduction,
		"base_frozen": true,
		"base_max_delta": 0.0,
		"init_delta_norm": 0.0,
		"loss_curve": loss_curve,
		"initial_loss": init_loss,
		"final_loss": final_loss,
		"convergence_gain": convergence_gain,
		"captured_variance": captured_variance,
		"efficient": passed,
		"passed": passed,
		"feedback": fb,
	}


## Act III — Validation-Gated Steady Convergence: combines verified early-stopped validation + frozen backbone check.
static func eval_tidal_echo_act3_convergence(
	l2: float = 0.05,
	learning_rate: float = 0.32,
	early_stop: bool = true,
	dataset_id: String = "verified",
	plan_id: String = "last-block",
	batch_size: int = 8
) -> Dictionary:
	var train_in := {
		"datasetId": dataset_id,
		"learningRate": learning_rate,
		"batchSize": batch_size,
		"l2": l2,
		"earlyStop": early_stop,
	}
	var val_run := CompanionTrainingEngine.run_training("astral-echo", train_in, "validation")
	var ind_run := CompanionTrainingEngine.run_training("astral-echo", train_in, "independent")
	var val_sum: Dictionary = val_run.get("summary", {}) as Dictionary
	var ind_sum: Dictionary = ind_run.get("summary", {}) as Dictionary

	var freeze_res := eval_freeze_plan(plan_id, 0.25, 20, true)
	var frozen_verified := bool(freeze_res.get("frozen_verified", false))
	var backbone_frozen := (plan_id != "full")

	var val_series: Array = ((val_run.get("series", []) as Array)[1] as Dictionary).get("values", []) as Array
	var best_val_step := 0
	for i in range(1, val_series.size()):
		if float(val_series[i]) < float(val_series[best_val_step]):
			best_val_step = i

	var chosen_step := int(val_sum.get("chosenStep", 0))
	var train_loss := float(val_sum.get("trainLoss", 1.0))
	var val_loss := float(val_sum.get("validationLoss", 1.0))
	var ind_acc := float(ind_sum.get("accuracy", 0.0))
	var ind_rob := float(ind_sum.get("robustness", 0.0))
	var quality := str(ind_sum.get("quality", "underfit"))
	var run_diverged := bool(val_run.get("runDiverged", false)) or bool(ind_run.get("runDiverged", false))
	var gen_gap := val_loss - train_loss

	var validation_gate_passed := early_stop \
		and (not run_diverged) \
		and (quality == "converged") \
		and (val_loss <= 0.34) \
		and (ind_acc >= 0.80) \
		and (ind_rob >= 0.70) \
		and (chosen_step == best_val_step) \
		and frozen_verified \
		and backbone_frozen

	var fb: String
	if validation_gate_passed:
		fb = "第三幕「收敛稳定态」达成：验证门控于第 %d 步锁定最优检查点（Val Loss=%.3f · 独立精度 %.0f%% · 冻结主干零漂移）。" % [
			chosen_step, val_loss, ind_acc * 100.0
		]
	elif run_diverged:
		fb = "训练轨迹中途发散爆开：即使早停回退也非稳态收敛，请收小学习率 η 至稳态区间。"
	elif not early_stop:
		fb = "未启用验证集早停门控：不可跳过验证集只看训练误差，请开启早停检查点回退。"
	elif not backbone_frozen:
		fb = "全量放开主干引发漂移风险：请保持冻结主干策略（head-only / last-block）。"
	else:
		fb = "稳态收敛未达标（质量=%s · Val Loss=%.3f · 独立精度=%.0f%%），请核对多地素材与稳态步长。" % [
			quality, val_loss, ind_acc * 100.0
		]

	return {
		"act": 3,
		"act_name": "收敛稳定态",
		"quality": quality,
		"run_diverged": run_diverged,
		"early_stop_active": early_stop,
		"chosen_step": chosen_step,
		"best_val_step": best_val_step,
		"train_loss": train_loss,
		"validation_loss": val_loss,
		"generalization_gap": gen_gap,
		"independent_accuracy": ind_acc,
		"independent_robustness": ind_rob,
		"plan_id": plan_id,
		"frozen_verified": frozen_verified,
		"backbone_frozen": backbone_frozen,
		"validation_gate_passed": validation_gate_passed,
		"series": val_run.get("series", []),
		"passed": validation_gate_passed,
		"feedback": fb,
	}


# ==============================================================================
# 4 Sanctuary Puzzle Evaluators (for @world-expansion seamless sanctuary cells)
# ==============================================================================

static func eval_sanctuary_puzzle(sanctuary_id: String, params: Dictionary = {}) -> Dictionary:
	match sanctuary_id:
		"dawn-cavern":
			# 萤晶洞窟: 梯度下坡晶轨 (mode 0=slow 0.06, 1=steady 0.34, 2=oscillate 1.08; or explicit eta)
			var eta := float(params.get("eta", -1.0))
			if eta < 0.0:
				var mode := clampi(int(params.get("mode", 1)), 0, 2)
				eta = [0.06, 0.34, 1.08][mode]
			var r := eval_chapter_1_3_lr(eta, 8, 2.0, 1.0, 0.01)
			r["sanctuary_id"] = "dawn-cavern"
			r["puzzle_name"] = "梯度下坡晶轨"
			return r

		"waterfall-grotto":
			# 飞瀑花庭: 3x3 卷积发光桥板 (select kernel matching edge pattern on reef chasm)
			var mode := int(params.get("mode", 1)) # 0=1x1 point, 1=3x3 edge kernel, 2=2x2 pool
			var kname := str(params.get("kernel_name", "vertical_edge"))
			var bridge_grid: Array = [
				[0.0, 0.0, 1.0, 1.0, 1.0],
				[0.0, 0.0, 1.0, 1.0, 1.0],
				[0.0, 0.0, 1.0, 1.0, 1.0],
				[0.0, 0.0, 1.0, 1.0, 1.0],
				[0.0, 0.0, 1.0, 1.0, 1.0],
			]
			var conv := eval_chapter_2_2_conv(bridge_grid, kname)
			var passed := (mode == 1) and float(conv.get("max_activation", 0.0)) >= 3.5
			conv["sanctuary_id"] = "waterfall-grotto"
			conv["puzzle_name"] = "卷积焦散礁池"
			conv["mode"] = mode
			conv["passed"] = passed
			conv["feedback"] = "3×3 局部边缘卷积核点亮礁谷主干通道，9 参数共享扫描整座飞瀑花桥！" if passed else "请选择 3×3 局部边缘核（mode=1, vertical_edge）点亮跨谷桥板。"
			return conv

		"mirror-illusion":
			# 月镜水廊: Q/K/V 自注意力折光阵 (mode 0=local only, 1=cross-span self-attention, 2=multihead causal)
			var mode := int(params.get("mode", 1))
			var q_idx := int(params.get("query_idx", 4))
			var causal := bool(params.get("causal_mask", true))
			var attn := eval_multihead_attention(q_idx, clampi(mode - 1, 0, 1), causal)
			var passed := (mode >= 1) and causal and is_zero_approx(float(attn.get("future_weight_sum", 1.0)))
			attn["sanctuary_id"] = "mirror-illusion"
			attn["puzzle_name"] = "自注意力折光阵"
			attn["mode"] = mode
			attn["passed"] = passed
			attn["feedback"] = "跨距自注意力折光束已穿透镜廊，精确关联远距石柱且屏蔽未来泄漏！" if passed else "仅邻近盲连无法跨越镜湖，请切换至跨距自注意力或启用因果折光掩码。"
			return attn

		"tide-echo-ruins":
			# 潮汐圣殿: 三幕训练残响回廊
			#   Act 1: Regularization L2 smoothing
			#   Act 2: LoRA low-rank ΔW = B·A bypass
			#   Act 3: Validation-gated steady convergence + frozen backbone verification
			var l2 := float(params.get("l2", 0.25))
			var poly_deg := int(params.get("poly_degree", 7))
			var lora_rank := int(params.get("rank", 8))
			var d_model := int(params.get("d_model", 512))
			var freeze_plan := str(params.get("plan_id", "last-block"))
			var early_stop := bool(params.get("early_stop", true))
			var conv_lr := float(params.get("learning_rate", 0.32))
			var conv_ds := str(params.get("dataset_id", "verified"))
			var conv_l2 := float(params.get("convergence_l2", clampf(l2 * 0.2, 0.0, 0.15)))

			var act1 := eval_tidal_echo_act1_regularization(l2, poly_deg)
			var act2 := eval_tidal_echo_act2_lora(lora_rank, d_model, d_model, 16.0, 20)
			var act3 := eval_tidal_echo_act3_convergence(conv_l2, conv_lr, early_stop, conv_ds, freeze_plan, 8)

			var reg_ok := bool(act1.get("passed", false))
			var lora_ok := bool(act2.get("passed", false))
			var conv_ok := bool(act3.get("passed", false))
			var acts_cleared := (1 if reg_ok else 0) + (1 if lora_ok else 0) + (1 if conv_ok else 0)
			var passed := acts_cleared == 3
			return {
				"sanctuary_id": "tide-echo-ruins",
				"puzzle_name": "三幕训练残响回廊",
				"act1_regularization_passed": reg_ok,
				"act2_lora_passed": lora_ok,
				"act3_freeze_passed": conv_ok,
				"act3_convergence_passed": conv_ok,
				"act1": act1,
				"act2": act2,
				"act3": act3,
				"regularization_roughness_reduction": float(act1.get("roughness_reduction_ratio", 0.0)),
				"lora_params": int(act2.get("lora_params", 0)),
				"lora_trainable_ratio": float(act2.get("trainable_ratio", 0.0)),
				"lora_convergence_gain": float(act2.get("convergence_gain", 0.0)),
				"validation_loss": float(act3.get("validation_loss", 1.0)),
				"chosen_step": int(act3.get("chosen_step", 0)),
				"acts_cleared": acts_cleared,
				"passed": passed,
				"feedback": "三座残响星盘全数共鸣：正则化平顺 + LoRA 低秩旁路 + 验证门控稳态收敛！" if passed else "已完成 %d/3 幕残响机关（需适度 L2≈0.25、LoRA r∈[4,32]、开启验证早停与冻结主干）。" % acts_cleared,
			}

		_:
			return {"sanctuary_id": sanctuary_id, "passed": false, "feedback": "未知秘境机关：%s" % sanctuary_id}

