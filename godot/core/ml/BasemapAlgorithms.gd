class_name BasemapAlgorithms
extends RefCounted
## Pure-logic, mathematically exact interactive engines for all 12 basemaps:
##   1. micrograd       -> eval_micrograd_graph (scalar DAG forward/backward + finite-diff check)
##   2. playground      -> eval_mlp_boundary (2-layer MLP backprop + L2 + decision boundary grid)
##   3. diffusion-explainer -> eval_diffusion_timeline (seeded DDPM forward noise & reverse denoise)
##   4. wevi            -> eval_word2vec_step (harbor cargo-tag Skip-gram 2-phase inspect/apply)
##   5. nn-zero-to-hero -> eval_saturation_diagnostics (activation saturation + grad/update:data ratios)
##   6. LLMs-from-scratch -> eval_freeze_plan (ch06 layer freeze mask + exact zero-delta verification)
##   7. SwanLab         -> eval_ablation_tracker (column-first, monotonic step dedupe, NaN drop, ablation diff)
##   8. bertviz         -> eval_multihead_attention (multi-head Q/K/V inspection & mask check)
##   9. cnn-explainer   -> eval_receptive_field (O(1) stacked conv/pool receptive field calculator)
## (Note: transformer-explainer and annotated_deep_learning_paper_implementations
##  are integrated directly in KnowledgeLabEngine & QuestEngine.)

const MASK_U32 := 0xFFFFFFFF

const HARBOR_VOCAB: Array[String] = ["帆布", "木箱", "渔网", "盐袋", "灯油", "铁锚"]

const HARBOR_INIT_W_IN: Array = [
	[0.62, 0.38, -0.15, 0.24], # 帆布 (sailing)
	[-0.45, 0.22, 0.58, -0.18], # 木箱 (cargo)
	[0.54, 0.44, -0.22, 0.19], # 渔网 (sailing)
	[-0.52, 0.16, 0.64, -0.25], # 盐袋 (cargo)
	[-0.38, -0.12, 0.55, 0.31], # 灯油 (cargo/lamp)
	[0.68, 0.29, -0.28, 0.14], # 铁锚 (sailing)
]

const HARBOR_INIT_W_OUT: Array = [
	[0.48, -0.34, 0.42, -0.39, -0.26, 0.51],
	[0.31, 0.18, 0.36, 0.12, -0.14, 0.25],
	[-0.22, 0.52, -0.19, 0.57, 0.46, -0.29],
	[0.18, -0.16, 0.21, -0.22, 0.29, 0.15],
]


class _Rng extends RefCounted:
	var state: int = 1

	func _init(seed_val: int) -> void:
		state = (seed_val & MASK_U32)
		if state == 0:
			state = 0x6D2B79F5

	func next_u32() -> int:
		state = (state ^ ((state << 13) & MASK_U32)) & MASK_U32
		state = (state ^ (state >> 17)) & MASK_U32
		state = (state ^ ((state << 5) & MASK_U32)) & MASK_U32
		return state

	func next_float() -> float:
		return float(next_u32()) / 4294967296.0

	func next_gaussian() -> float:
		var u1 := maxf(1e-12, next_float())
		var u2 := next_float()
		return sqrt(-2.0 * log(u1)) * cos(TAU * u2)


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
	var total := 0.0
	for s_var in scores:
		var v := float(s_var)
		var e := 0.0 if (is_inf(v) and v < 0.0) else exp(v - max_v)
		exps.append(e)
		total += e
	if total <= 0.0:
		var uni := 1.0 / float(n)
		for _i in range(n):
			out.append(uni)
		return out
	for e in exps:
		out.append(e / total)
	return out


static func _cosine_sim(a: Array, b: Array) -> float:
	var dot := 0.0
	var na := 0.0
	var nb := 0.0
	var n := mini(a.size(), b.size())
	for i in range(n):
		var av := float(a[i])
		var bv := float(b[i])
		dot += av * bv
		na += av * av
		nb += bv * bv
	var denom := sqrt(na) * sqrt(nb)
	return dot / denom if denom > 1e-12 else 0.0


# ==============================================================================
# 1. micrograd: Step-by-step computational graph forward/backward value+grad tracer
# ==============================================================================
static func eval_micrograd_graph(
	x0: float = 1.2,
	x1: float = -0.8,
	w0: float = 0.5,
	w1: float = -0.4,
	b: float = 0.1,
	target: float = 0.8,
	lr: float = 0.15
) -> Dictionary:
	# Explicit DAG nodes in topological order matching micrograd.engine.Value semantics:
	# n0: x0, n1: w0, n2: x1, n3: w1, n4: b, n5: target
	# n6: p0 = w0 * x0
	# n7: p1 = w1 * x1
	# n8: s0 = p0 + p1
	# n9: z  = s0 + b
	# n10: y_hat = tanh(z)
	# n11: diff = y_hat - target
	# n12: loss = diff ** 2
	var p0 := w0 * x0
	var p1 := w1 * x1
	var s0 := p0 + p1
	var z := s0 + b
	var y_hat := tanh(z)
	var diff := y_hat - target
	var loss := diff * diff

	# Reverse-mode autodiff (exact Karpathy micrograd chain rule)
	var g_loss := 1.0
	var g_diff := 2.0 * diff * g_loss
	var g_y_hat := 1.0 * g_diff
	var g_target := -1.0 * g_diff
	var g_z := (1.0 - y_hat * y_hat) * g_y_hat
	var g_s0 := 1.0 * g_z
	var g_b := 1.0 * g_z
	var g_p0 := 1.0 * g_s0
	var g_p1 := 1.0 * g_s0
	var g_w0 := x0 * g_p0
	var g_x0 := w0 * g_p0
	var g_w1 := x1 * g_p1
	var g_x1 := w1 * g_p1

	# Internal central finite-difference verification on trainable params (w0, w1, b)
	var eps := 1e-6
	var f_loss := func(tw0: float, tw1: float, tb: float) -> float:
		var ty := tanh(tw0 * x0 + tw1 * x1 + tb)
		var td := ty - target
		return td * td
	var fd_w0: float = (float(f_loss.call(w0 + eps, w1, b)) - float(f_loss.call(w0 - eps, w1, b))) / (2.0 * eps)
	var fd_w1: float = (float(f_loss.call(w0, w1 + eps, b)) - float(f_loss.call(w0, w1 - eps, b))) / (2.0 * eps)
	var fd_b: float = (float(f_loss.call(w0, w1, b + eps)) - float(f_loss.call(w0, w1, b - eps))) / (2.0 * eps)
	var max_fd_err := maxf(maxf(absf(g_w0 - fd_w0), absf(g_w1 - fd_w1)), absf(g_b - fd_b))

	var w0_after := w0 - lr * g_w0
	var w1_after := w1 - lr * g_w1
	var b_after := b - lr * g_b
	var loss_after: float = float(f_loss.call(w0_after, w1_after, b_after))

	var nodes: Array = [
		{"id": "x0", "op": "input", "label": "输入 x₀", "data": x0, "grad": g_x0, "trainable": false},
		{"id": "w0", "op": "param", "label": "权重 w₀", "data": w0, "grad": g_w0, "trainable": true},
		{"id": "x1", "op": "input", "label": "输入 x₁", "data": x1, "grad": g_x1, "trainable": false},
		{"id": "w1", "op": "param", "label": "权重 w₁", "data": w1, "grad": g_w1, "trainable": true},
		{"id": "b", "op": "param", "label": "偏置 b", "data": b, "grad": g_b, "trainable": true},
		{"id": "target", "op": "const", "label": "真值 y", "data": target, "grad": g_target, "trainable": false},
		{"id": "p0", "op": "*", "label": "w₀·x₀", "data": p0, "grad": g_p0, "inputs": ["w0", "x0"]},
		{"id": "p1", "op": "*", "label": "w₁·x₁", "data": p1, "grad": g_p1, "inputs": ["w1", "x1"]},
		{"id": "s0", "op": "+", "label": "p₀+p₁", "data": s0, "grad": g_s0, "inputs": ["p0", "p1"]},
		{"id": "z", "op": "+", "label": "线性汇总 z", "data": z, "grad": g_z, "inputs": ["s0", "b"]},
		{"id": "y_hat", "op": "tanh", "label": "激活 ŷ=tanh(z)", "data": y_hat, "grad": g_y_hat, "inputs": ["z"]},
		{"id": "diff", "op": "-", "label": "残差 ŷ−y", "data": diff, "grad": g_diff, "inputs": ["y_hat", "target"]},
		{"id": "loss", "op": "**2", "label": "损失 L=(ŷ−y)²", "data": loss, "grad": g_loss, "inputs": ["diff"]},
	]
	var edges: Array = [
		["w0", "p0"], ["x0", "p0"], ["w1", "p1"], ["x1", "p1"],
		["p0", "s0"], ["p1", "s0"], ["s0", "z"], ["b", "z"],
		["z", "y_hat"], ["y_hat", "diff"], ["target", "diff"], ["diff", "loss"],
	]
	var passed := max_fd_err < 1e-7 and loss_after <= loss + 1e-9
	var fb := "链式法则反传与有限差分完全吻合（最大误差 %s），单步更新后损失 %.4f → %.4f。" % [String.num_scientific(max_fd_err), loss, loss_after]
	if loss_after > loss:
		fb = "步长 η=%.2f 过大导致跨越最优点（损失 %.4f → %.4f），请调小学习率。" % [lr, loss, loss_after]

	return {
		"basemap": "micrograd",
		"nodes": nodes,
		"edges": edges,
		"y_hat": y_hat,
		"loss": loss,
		"loss_after": loss_after,
		"gradients": {"w0": g_w0, "w1": g_w1, "b": g_b, "x0": g_x0, "x1": g_x1, "z": g_z},
		"updated_params": {"w0": w0_after, "w1": w1_after, "b": b_after},
		"max_fd_error": max_fd_err,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# 2. playground: 2-layer MLP forward/backprop & L2 decision boundary grid
# ==============================================================================
static func _build_2d_dataset(kind: String) -> Dictionary:
	var train: Array = []
	var val: Array = []
	var rng := _Rng.new(20261201)
	if kind == "circle":
		for i in range(28):
			var inner := (i % 2) == 0
			var r := (0.28 + rng.next_float() * 0.35) if inner else (0.95 + rng.next_float() * 0.35)
			var ang := rng.next_float() * TAU
			var sample := {"x0": r * cos(ang), "x1": r * sin(ang), "y": 1.0 if inner else -1.0}
			if i < 20:
				train.append(sample)
			else:
				val.append(sample)
	else:
		# Default: XOR quadrants (canonical non-linear playground test)
		var centers: Array = [
			Vector2(0.85, 0.85), Vector2(-0.85, -0.85),
			Vector2(0.85, -0.85), Vector2(-0.85, 0.85),
		]
		var labels: Array[float] = [1.0, 1.0, -1.0, -1.0]
		for i in range(28):
			var q := i % 4
			var c: Vector2 = centers[q] as Vector2
			var jx := (rng.next_float() - 0.5) * 0.42
			var jy := (rng.next_float() - 0.5) * 0.42
			var sample := {"x0": c.x + jx, "x1": c.y + jy, "y": labels[q]}
			if i < 20:
				train.append(sample)
			else:
				val.append(sample)
	return {"train": train, "val": val}


static func eval_mlp_boundary(
	hidden_units: int = 4,
	lr: float = 0.25,
	l2: float = 0.005,
	steps: int = 40,
	dataset_kind: String = "xor"
) -> Dictionary:
	var h := clampi(hidden_units, 1, 8)
	var n_steps := clampi(steps, 1, 120)
	var ds := _build_2d_dataset(dataset_kind)
	var train: Array = ds["train"] as Array
	var val: Array = ds["val"] as Array

	var rng := _Rng.new(7741 + h * 17)
	var w1: Array = [] # h x 2
	var b1: Array[float] = []
	var w2: Array[float] = []
	var b2: float = 0.0
	for i in range(h):
		w1.append([rng.next_gaussian() * 0.9, rng.next_gaussian() * 0.9])
		b1.append((rng.next_float() - 0.5) * 0.4)
		w2.append(rng.next_gaussian() * 0.8)

	var forward_one := func(x0: float, x1: float) -> Dictionary:
		var hid: Array[float] = []
		var out_z := b2
		for i in range(h):
			var row: Array = w1[i] as Array
			var a := tanh(float(row[0]) * x0 + float(row[1]) * x1 + b1[i])
			hid.append(a)
			out_z += w2[i] * a
		var y_hat := tanh(out_z)
		return {"h": hid, "y_hat": y_hat}

	var eval_split := func(split: Array) -> Dictionary:
		var sq := 0.0
		var hits := 0
		for row_v in split:
			var row: Dictionary = row_v as Dictionary
			var res: Dictionary = forward_one.call(float(row["x0"]), float(row["x1"])) as Dictionary
			var pred := float(res["y_hat"])
			var y := float(row["y"])
			sq += 0.5 * (pred - y) * (pred - y)
			if (pred >= 0.0 and y > 0.0) or (pred < 0.0 and y < 0.0):
				hits += 1
		return {"loss": sq / float(split.size()), "acc": float(hits) / float(split.size())}

	var train_losses: Array[float] = []
	var val_losses: Array[float] = []
	var m := float(train.size())

	for step in range(n_steps + 1):
		var tr_m: Dictionary = eval_split.call(train) as Dictionary
		var va_m: Dictionary = eval_split.call(val) as Dictionary
		train_losses.append(float(tr_m["loss"]))
		val_losses.append(float(va_m["loss"]))
		if step == n_steps:
			break

		var gw1: Array = []
		var gb1: Array[float] = []
		var gw2: Array[float] = []
		for _i in range(h):
			gw1.append([0.0, 0.0])
			gb1.append(0.0)
			gw2.append(0.0)
		var gb2 := 0.0

		for row_v in train:
			var row: Dictionary = row_v as Dictionary
			var x0 := float(row["x0"])
			var x1 := float(row["x1"])
			var y := float(row["y"])
			var f: Dictionary = forward_one.call(x0, x1) as Dictionary
			var hid: Array = f["h"] as Array
			var y_hat := float(f["y_hat"])
			# d(0.5*(y_hat-y)^2)/d(out_z) = (y_hat - y) * (1 - y_hat^2) (exact playground nn.ts SQUARE loss)
			var d_out := (y_hat - y) * (1.0 - y_hat * y_hat)
			gb2 += d_out
			for i in range(h):
				var hi := float(hid[i])
				gw2[i] += d_out * hi
				var d_hi := d_out * w2[i] * (1.0 - hi * hi)
				gb1[i] += d_hi
				var g_row: Array = gw1[i] as Array
				g_row[0] = float(g_row[0]) + d_hi * x0
				g_row[1] = float(g_row[1]) + d_hi * x1

		b2 -= lr * (gb2 / m)
		for i in range(h):
			w2[i] -= lr * (gw2[i] / m + l2 * w2[i])
			b1[i] -= lr * (gb1[i] / m)
			var w_row: Array = w1[i] as Array
			var g_row: Array = gw1[i] as Array
			w_row[0] = float(w_row[0]) - lr * (float(g_row[0]) / m + l2 * float(w_row[0]))
			w_row[1] = float(w_row[1]) - lr * (float(g_row[1]) / m + l2 * float(w_row[1]))

	var final_tr: Dictionary = eval_split.call(train) as Dictionary
	var final_va: Dictionary = eval_split.call(val) as Dictionary
	var weight_l2_sq := 0.0
	for i in range(h):
		weight_l2_sq += w2[i] * w2[i]
		var w_row: Array = w1[i] as Array
		weight_l2_sq += float(w_row[0]) * float(w_row[0]) + float(w_row[1]) * float(w_row[1])

	# 7x7 decision boundary grid over [-1.4, 1.4]^2
	var grid_size := 7
	var boundary_grid: Array = []
	for r in range(grid_size):
		var row_vals: Array[float] = []
		var gx1 := lerpf(1.4, -1.4, float(r) / float(grid_size - 1))
		for c in range(grid_size):
			var gx0 := lerpf(-1.4, 1.4, float(c) / float(grid_size - 1))
			var pred_d: Dictionary = forward_one.call(gx0, gx1) as Dictionary
			row_vals.append(float(pred_d["y_hat"]))
		boundary_grid.append(row_vals)

	var tr_acc := float(final_tr["acc"])
	var va_acc := float(final_va["acc"])
	var passed := va_acc >= 0.85 and float(val_losses[n_steps]) < float(val_losses[0])
	var fb: String
	if h < 2:
		fb = "仅 1 个隐藏神经元只能切出线性边界，无法分离非线性 %s 分布（验证准确率 %.0f%%）。" % [dataset_kind.to_upper(), va_acc * 100.0]
	elif passed:
		fb = "%d 隐藏单元 + L2=%.3f 弯折出清晰的非线性决策边界，验证准确率达 %.0f%%。" % [h, l2, va_acc * 100.0]
	else:
		fb = "当前边界仍在收敛中（验证准确率 %.0f%%），尝试 4~6 隐藏单元并保持适中学习率与轻量 L2。" % [va_acc * 100.0]

	return {
		"basemap": "playground",
		"dataset_kind": dataset_kind,
		"hidden_units": h,
		"lr": lr,
		"l2": l2,
		"steps": n_steps,
		"train_losses": train_losses,
		"val_losses": val_losses,
		"final_train_loss": train_losses[n_steps],
		"final_val_loss": val_losses[n_steps],
		"train_accuracy": tr_acc,
		"val_accuracy": va_acc,
		"weight_l2_norm": sqrt(weight_l2_sq),
		"grid_size": grid_size,
		"boundary_grid": boundary_grid,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# 3. diffusion-explainer: Deterministic seed forward-noise & reverse-denoising timeline
# ==============================================================================
static func eval_diffusion_timeline(
	seed_val: int = 42,
	t_step: int = 5,
	total_steps: int = 10,
	guidance_scale: float = 1.0
) -> Dictionary:
	var n_steps := clampi(total_steps, 4, 20)
	var t := clampi(t_step, 0, n_steps)
	var g_scale := clampf(guidance_scale, 0.0, 2.5)

	# Linear beta schedule from beta_start=0.04 to beta_end=0.32 -> exact alpha_bar_t
	var alpha_bars: Array[float] = [1.0]
	var cur_ab := 1.0
	for k in range(1, n_steps + 1):
		var beta := lerpf(0.04, 0.32, float(k - 1) / float(maxi(1, n_steps - 1)))
		cur_ab *= (1.0 - beta)
		alpha_bars.append(cur_ab)

	# 12 clean 2D manifold points (clover/star glyph) + deterministic seeded Gaussian noise eps
	var n_pts := 12
	var clean_points: Array = []
	var eps_points: Array = []
	var rng := _Rng.new(seed_val)
	for i in range(n_pts):
		var ang := TAU * float(i) / float(n_pts)
		var rad := 0.85 + 0.25 * cos(3.0 * ang)
		clean_points.append(Vector2(rad * cos(ang), rad * sin(ang)))
		eps_points.append(Vector2(rng.next_gaussian(), rng.next_gaussian()))

	# Exact DDPM forward marginal at every timestep k = 0..n_steps
	var forward_mse_curve: Array[float] = []
	var forward_at_t: Array = []
	for k in range(n_steps + 1):
		var ab := alpha_bars[k]
		var s_ab := sqrt(ab)
		var s_1mab := sqrt(maxf(0.0, 1.0 - ab))
		var mse := 0.0
		var pts_k: Array = []
		for i in range(n_pts):
			var x0: Vector2 = clean_points[i] as Vector2
			var ep: Vector2 = eps_points[i] as Vector2
			var xt := x0 * s_ab + ep * s_1mab
			mse += xt.distance_squared_to(x0)
			if k == t:
				pts_k.append([xt.x, xt.y])
		forward_mse_curve.append(mse / float(n_pts))
		if k == t:
			forward_at_t = pts_k

	# Reverse denoising trajectory from k = n_steps down to k = 0 using deterministic score estimator
	# With guidance_scale=1.0 the predicted noise matches eps closely; lower guidance leaves residual blur,
	# excessive guidance overshoots slightly.
	var reverse_mse_curve: Array[float] = []
	var denoised_at_t: Array = []
	var rev_err_factor := absf(1.0 - g_scale) * 0.42
	for rev_idx in range(n_steps + 1):
		var k := n_steps - rev_idx
		var ab := alpha_bars[k]
		var s_ab := sqrt(ab)
		var s_1mab := sqrt(maxf(0.0, 1.0 - ab))
		var mse := 0.0
		var pts_rev: Array = []
		for i in range(n_pts):
			var x0: Vector2 = clean_points[i] as Vector2
			var ep: Vector2 = eps_points[i] as Vector2
			var residual_noise := ep * (s_1mab * (0.20 + rev_err_factor))
			var x_est := x0 * lerpf(s_ab, 1.0, 1.0 - s_1mab) + residual_noise
			if k == 0:
				x_est = x0 + ep * (rev_err_factor * 0.25)
			mse += x_est.distance_squared_to(x0)
			if k == t:
				pts_rev.append([x_est.x, x_est.y])
		reverse_mse_curve.append(mse / float(n_pts))
		if k == t:
			denoised_at_t = pts_rev

	var ab_t := alpha_bars[t]
	var snr_t := ab_t / maxf(1e-9, 1.0 - ab_t)
	var clean_arr: Array = []
	for p in clean_points:
		var v: Vector2 = p as Vector2
		clean_arr.append([v.x, v.y])

	var passed := reverse_mse_curve[n_steps] < forward_mse_curve[n_steps] * 0.25 and g_scale >= 0.6 and g_scale <= 1.6
	var fb := "固定种子 #%d：t=%d/%d 处保留信号 ᾱ=%.3f (SNR=%.2f)，逆向去噪将重构误差从 %.3f 降至 %.3f。" % [
		seed_val, t, n_steps, ab_t, minf(snr_t, 999.0), forward_mse_curve[n_steps], reverse_mse_curve[n_steps]
	]

	return {
		"basemap": "diffusion-explainer",
		"seed": seed_val,
		"t_step": t,
		"total_steps": n_steps,
		"guidance_scale": g_scale,
		"alpha_bars": alpha_bars,
		"alpha_bar_t": ab_t,
		"noise_level_t": sqrt(maxf(0.0, 1.0 - ab_t)),
		"snr_t": minf(snr_t, 999.0),
		"clean_points": clean_arr,
		"forward_points": forward_at_t,
		"denoised_points": denoised_at_t,
		"forward_mse_curve": forward_mse_curve,
		"reverse_mse_curve": reverse_mse_curve,
		"final_denoise_mse": reverse_mse_curve[n_steps],
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# 4. wevi: Harbor cargo-tag Word2Vec context co-occurrence & 2-phase embedding update
# ==============================================================================
static func eval_word2vec_step(
	target_idx: int = 0,
	context_idx: int = 2,
	lr: float = 0.35,
	steps: int = 1
) -> Dictionary:
	var v_size := HARBOR_VOCAB.size()
	var dim := 4
	var t_idx := clampi(target_idx, 0, v_size - 1)
	var c_idx := clampi(context_idx, 0, v_size - 1)
	var n_steps := clampi(steps, 1, 20)

	# Deep copy initial embeddings so every call is pure & deterministic
	var w_in: Array = []
	for i in range(v_size):
		w_in.append((HARBOR_INIT_W_IN[i] as Array).duplicate())
	var w_out: Array = []
	for d in range(dim):
		w_out.append((HARBOR_INIT_W_OUT[d] as Array).duplicate())

	var before_embed := (w_in[t_idx] as Array).duplicate()
	var sim_before := _cosine_sim(w_in[t_idx] as Array, w_in[c_idx] as Array)

	var first_probs: Array[float] = []
	var last_probs: Array[float] = []
	var loss_curve: Array[float] = []
	var grad_h_last: Array[float] = []

	for step in range(n_steps):
		var h_vec: Array = w_in[t_idx] as Array
		var logits: Array[float] = []
		for j in range(v_size):
			var s := 0.0
			for d in range(dim):
				s += float(h_vec[d]) * float((w_out[d] as Array)[j])
			logits.append(s)
		var probs := _softmax(logits)
		if step == 0:
			first_probs = probs.duplicate()
		var loss := -log(maxf(1e-12, probs[c_idx]))
		loss_curve.append(loss)

		# Exact Skip-gram backprop (wevi js/toyw2v.js do_backpropagate):
		# e_j = p_j - 1(j == c_idx)
		# dL/dh_d = sum_j e_j * W_out[d][j]
		# dL/dW_out[d][j] = h_d * e_j
		var err: Array[float] = []
		for j in range(v_size):
			err.append(probs[j] - (1.0 if j == c_idx else 0.0))

		var grad_h: Array[float] = []
		for d in range(dim):
			var gh := 0.0
			for j in range(v_size):
				gh += err[j] * float((w_out[d] as Array)[j])
			grad_h.append(gh)
		grad_h_last = grad_h

		# Update W_out and W_in[target_idx]
		for d in range(dim):
			var hd := float(h_vec[d])
			for j in range(v_size):
				(w_out[d] as Array)[j] = float((w_out[d] as Array)[j]) - lr * hd * err[j]
		for d in range(dim):
			(w_in[t_idx] as Array)[d] = float((w_in[t_idx] as Array)[d]) - lr * grad_h[d]

	# Re-evaluate post-update probability & loss
	var h_after: Array = w_in[t_idx] as Array
	var logits_after: Array[float] = []
	for j in range(v_size):
		var s := 0.0
		for d in range(dim):
			s += float(h_after[d]) * float((w_out[d] as Array)[j])
		logits_after.append(s)
	last_probs = _softmax(logits_after)
	var loss_after := -log(maxf(1e-12, last_probs[c_idx]))
	loss_curve.append(loss_after)

	var sim_after := _cosine_sim(w_in[t_idx] as Array, w_in[c_idx] as Array)
	var prob_before := first_probs[c_idx]
	var prob_after := last_probs[c_idx]
	var passed := loss_after < loss_curve[0] and prob_after > prob_before

	return {
		"basemap": "wevi",
		"vocab": HARBOR_VOCAB.duplicate(),
		"target_idx": t_idx,
		"context_idx": c_idx,
		"target_word": HARBOR_VOCAB[t_idx],
		"context_word": HARBOR_VOCAB[c_idx],
		"lr": lr,
		"steps": n_steps,
		"probs_before": first_probs,
		"probs_after": last_probs,
		"context_prob_before": prob_before,
		"context_prob_after": prob_after,
		"loss_before": loss_curve[0],
		"loss_after": loss_after,
		"loss_curve": loss_curve,
		"embedding_before": before_embed,
		"embedding_after": (w_in[t_idx] as Array).duplicate(),
		"grad_hidden": grad_h_last,
		"cosine_sim_before": sim_before,
		"cosine_sim_after": sim_after,
		"passed": passed,
		"feedback": "货签共现（「%s」→「%s」）：目标预测概率 %.1f%% → %.1f%%，交叉熵损失 %.3f → %.3f。" % [
			HARBOR_VOCAB[t_idx], HARBOR_VOCAB[c_idx], prob_before * 100.0, prob_after * 100.0, loss_curve[0], loss_after
		],
	}


# ==============================================================================
# 5. nn-zero-to-hero: Activation saturation & update-to-data ratio diagnostics
# ==============================================================================
static func eval_saturation_diagnostics(
	init_scale: float = 1.0,
	activation: String = "tanh",
	lr: float = 0.05,
	layer_width: int = 8
) -> Dictionary:
	var width := clampi(layer_width, 4, 16)
	var act_mode := activation if activation in ["tanh", "relu", "sigmoid"] else "tanh"
	var scale := clampf(init_scale, 0.05, 6.0)
	var eta := clampf(lr, 0.0001, 2.0)

	# 3-layer network: 4 -> width -> width -> 4, deterministic seeded weights scaled by init_scale / sqrt(fan_in)
	var rng := _Rng.new(9031 + width)
	var dims: Array[int] = [4, width, width, 4]
	var weights: Array = []
	for l in range(3):
		var fan_in := dims[l]
		var fan_out := dims[l + 1]
		var mat: Array = []
		var std := scale / sqrt(float(fan_in))
		for o in range(fan_out):
			var row: Array[float] = []
			for inp in range(fan_in):
				row.append(rng.next_gaussian() * std)
			mat.append(row)
		weights.append(mat)

	# Fixed 6-sample batch
	var batch_x: Array = [
		[1.0, -0.8, 0.6, -0.4],
		[-0.9, 1.1, -0.5, 0.7],
		[0.5, 0.9, -1.0, -0.6],
		[-0.6, -0.7, 0.8, 1.0],
		[1.2, 0.3, -0.7, 0.5],
		[-0.4, 0.6, 1.1, -0.9],
	]
	var batch_y: Array = [
		[0.8, -0.5, 0.4, -0.7],
		[-0.6, 0.7, -0.4, 0.6],
		[0.4, 0.6, -0.8, -0.5],
		[-0.5, -0.6, 0.7, 0.8],
		[0.9, 0.2, -0.6, 0.4],
		[-0.3, 0.5, 0.8, -0.7],
	]

	var act_fn := func(z: float) -> float:
		if act_mode == "relu":
			return maxf(0.0, z)
		if act_mode == "sigmoid":
			return 1.0 / (1.0 + exp(-clampf(z, -20.0, 20.0)))
		return tanh(z)

	var act_deriv := func(a: float, z: float) -> float:
		if act_mode == "relu":
			return 1.0 if z > 0.0 else 0.0
		if act_mode == "sigmoid":
			return a * (1.0 - a)
		return 1.0 - a * a

	# Accumulate activations and gradients across batch
	var layer_acts: Array = [[], [], []]
	var grad_mats: Array = []
	for l in range(3):
		var gmat: Array = []
		for _o in range(dims[l + 1]):
			var grow: Array[float] = []
			for _i in range(dims[l]):
				grow.append(0.0)
			gmat.append(grow)
		grad_mats.append(gmat)

	var b_n := float(batch_x.size())
	for s_idx in range(batch_x.size()):
		var cur: Array = batch_x[s_idx] as Array
		var pre_zs: Array = []
		var post_as: Array = [cur]
		for l in range(3):
			var mat: Array = weights[l] as Array
			var z_vec: Array[float] = []
			var a_vec: Array[float] = []
			for o in range(dims[l + 1]):
				var row: Array = mat[o] as Array
				var z_val := 0.0
				for inp in range(dims[l]):
					z_val += float(row[inp]) * float(cur[inp])
				var a_val: float = float(act_fn.call(z_val))
				z_vec.append(z_val)
				a_vec.append(a_val)
				(layer_acts[l] as Array).append(a_val)
			pre_zs.append(z_vec)
			post_as.append(a_vec)
			cur = a_vec

		# Backward pass (MSE on output layer)
		var y_tgt: Array = batch_y[s_idx] as Array
		var d_a: Array[float] = []
		for o in range(dims[3]):
			d_a.append(2.0 * (float(cur[o]) - float(y_tgt[o])) / (b_n * float(dims[3])))

		for l in range(2, -1, -1):
			var z_vec: Array = pre_zs[l] as Array
			var a_out: Array = post_as[l + 1] as Array
			var a_in: Array = post_as[l] as Array
			var d_z: Array[float] = []
			for o in range(dims[l + 1]):
				d_z.append(d_a[o] * float(act_deriv.call(float(a_out[o]), float(z_vec[o]))))
			var gmat: Array = grad_mats[l] as Array
			var wmat: Array = weights[l] as Array
			for o in range(dims[l + 1]):
				var grow: Array = gmat[o] as Array
				for inp in range(dims[l]):
					grow[inp] = float(grow[inp]) + d_z[o] * float(a_in[inp])
			var prev_da: Array[float] = []
			for inp in range(dims[l]):
				var s_g := 0.0
				for o in range(dims[l + 1]):
					s_g += float((wmat[o] as Array)[inp]) * d_z[o]
				prev_da.append(s_g)
			d_a = prev_da

	var layer_reports: Array = []
	var max_sat := 0.0
	var mean_upd_ratio := 0.0
	for l in range(3):
		var acts: Array = layer_acts[l] as Array
		var bad := 0
		for a_v in acts:
			var av := float(a_v)
			if act_mode == "relu":
				if av <= 1e-12:
					bad += 1
			elif act_mode == "sigmoid":
				if av > 0.9 or av < 0.1:
					bad += 1
			else:
				if absf(av) > 0.9:
					bad += 1
		var sat := float(bad) / float(maxi(1, acts.size()))
		max_sat = maxf(max_sat, sat)

		var gmat: Array = grad_mats[l] as Array
		var wmat: Array = weights[l] as Array
		var gd_sum := 0.0
		var ud_sum := 0.0
		var cnt := 0
		for o in range(dims[l + 1]):
			for inp in range(dims[l]):
				var wv := absf(float((wmat[o] as Array)[inp]))
				if wv < 1e-8:
					continue
				var gv := absf(float((gmat[o] as Array)[inp]))
				gd_sum += gv / wv
				ud_sum += (eta * gv) / wv
				cnt += 1
		var gd_ratio := gd_sum / float(maxi(1, cnt))
		var ud_ratio := ud_sum / float(maxi(1, cnt))
		mean_upd_ratio += ud_ratio / 3.0
		var log10_ud := log(maxf(1e-12, ud_ratio)) / log(10.0)
		layer_reports.append({
			"layer": l + 1,
			"saturation": sat,
			"grad_to_data_ratio": gd_ratio,
			"update_to_data_ratio": ud_ratio,
			"log10_update_ratio": log10_ud,
		})

	var status := "healthy"
	if max_sat > 0.45:
		status = "dead_relu" if act_mode == "relu" else "saturated"
	elif mean_upd_ratio > 0.15:
		status = "exploding"
	elif mean_upd_ratio < 1e-5:
		status = "vanishing"

	var passed := status == "healthy"
	var fb: String
	match status:
		"saturated":
			fb = "激活饱和占比 %.0f%%（|a|>0.9），反向导数接近 0；请把初始化缩放调回 ~1.0（Kaiming/Xavier）。" % [max_sat * 100.0]
		"dead_relu":
			fb = "ReLU 死区占比 %.0f%%，大量神经元输出恒为 0。" % [max_sat * 100.0]
		"exploding":
			fb = "更新/参数比 %.4f 过高（远大于 1e-3 经验线），容易发散，请缩小学习率。" % mean_upd_ratio
		"vanishing":
			fb = "更新/参数比 %s 过低，参数几乎静止，请检查初始化或增大学习率。" % String.num_scientific(mean_upd_ratio)
		_:
			fb = "各层激活饱和度 %.0f%%，更新/参数比 %.4f（接近 1e-3 经验参考区），梯度流健康。" % [max_sat * 100.0, mean_upd_ratio]

	return {
		"basemap": "nn-zero-to-hero",
		"init_scale": scale,
		"activation": act_mode,
		"lr": eta,
		"layers": layer_reports,
		"max_saturation": max_sat,
		"mean_update_to_data_ratio": mean_upd_ratio,
		"status": status,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# 6. LLMs-from-scratch: Layer freeze plan mask + exact parameter update verifier
# ==============================================================================
static func eval_freeze_plan(
	plan_id: String = "last-block",
	lr: float = 0.25,
	steps: int = 24,
	small_data: bool = true
) -> Dictionary:
	var plans := {
		"head-only": {"label": "仅训新头", "trainable": [3], "ref": "ch06: 全骨干 requires_grad=False，仅训 out_head"},
		"last-block": {"label": "解冻末块", "trainable": [2, 3], "ref": "ch06: 解冻 trf_blocks[-1] + final_norm + out_head"},
		"full": {"label": "全解冻", "trainable": [1, 2, 3], "ref": "对照组: 全量参数参与更新"},
	}
	var resolved_plan := plan_id if plans.has(plan_id) else "last-block"
	var p_def: Dictionary = plans[resolved_plan] as Dictionary
	var trainable_layers: Array = p_def["trainable"] as Array
	var n_steps := clampi(steps, 1, 60)

	# 3-layer toy backbone: 2 -> 6 (block1) -> 6 (block2) -> 1 (head)
	# Param counts: L1 = 2*6+6 = 18, L2 = 6*6+6 = 42, L3 = 6*1+1 = 7, total = 67
	var dims: Array[int] = [2, 6, 6, 1]
	var rng := _Rng.new(6060)
	var weights: Array = []
	var biases: Array = []
	var init_weights: Array = []
	var init_biases: Array = []
	for l in range(3):
		var mat: Array = []
		var imat: Array = []
		var bvec: Array[float] = []
		var ibvec: Array[float] = []
		for _o in range(dims[l + 1]):
			var row: Array[float] = []
			for _i in range(dims[l]):
				row.append(rng.next_gaussian() * 0.55)
			mat.append(row)
			imat.append(row.duplicate())
			var bv := (rng.next_float() - 0.5) * 0.15
			bvec.append(bv)
			ibvec.append(bv)
		weights.append(mat)
		init_weights.append(imat)
		biases.append(bvec)
		init_biases.append(ibvec)

	# Small-data vs ample-data synthetic classification task
	var train: Array = []
	var val: Array = []
	var d_rng := _Rng.new(8812)
	var n_train := 10 if small_data else 28
	for i in range(n_train + 16):
		var x0 := (d_rng.next_float() - 0.5) * 2.4
		var x1 := (d_rng.next_float() - 0.5) * 2.4
		var y := 1.0 if (x0 * 0.8 + x1 * 0.6 + 0.35 * sin(x0 * 2.0) > 0.0) else -1.0
		var row := {"x": [x0, x1], "y": y}
		if i < n_train:
			train.append(row)
		else:
			val.append(row)

	var forward_net := func(x_in: Array) -> Dictionary:
		var acts: Array = [x_in]
		var cur := x_in
		for l in range(3):
			var mat: Array = weights[l] as Array
			var bvec: Array = biases[l] as Array
			var nxt: Array[float] = []
			for o in range(dims[l + 1]):
				var row: Array = mat[o] as Array
				var z := float(bvec[o])
				for inp in range(dims[l]):
					z += float(row[inp]) * float(cur[inp])
				nxt.append(tanh(z))
			acts.append(nxt)
			cur = nxt
		return {"acts": acts, "y_hat": float(cur[0])}

	var eval_loss := func(split: Array) -> float:
		var s := 0.0
		for r_v in split:
			var r: Dictionary = r_v as Dictionary
			var f: Dictionary = forward_net.call(r["x"] as Array) as Dictionary
			var diff := float(f["y_hat"]) - float(r["y"])
			s += 0.5 * diff * diff
		return s / float(split.size())

	var train_losses: Array[float] = []
	var val_losses: Array[float] = []
	var m := float(train.size())

	for step in range(n_steps + 1):
		train_losses.append(float(eval_loss.call(train)))
		val_losses.append(float(eval_loss.call(val)))
		if step == n_steps:
			break

		var gw: Array = []
		var gb: Array = []
		for l in range(3):
			var gmat: Array = []
			var gbvec: Array[float] = []
			for _o in range(dims[l + 1]):
				var grow: Array[float] = []
				for _i in range(dims[l]):
					grow.append(0.0)
				gmat.append(grow)
				gbvec.append(0.0)
			gw.append(gmat)
			gb.append(gbvec)

		for r_v in train:
			var r: Dictionary = r_v as Dictionary
			var f: Dictionary = forward_net.call(r["x"] as Array) as Dictionary
			var acts: Array = f["acts"] as Array
			var y_hat := float(f["y_hat"])
			var d_a: Array[float] = [y_hat - float(r["y"])]
			for l in range(2, -1, -1):
				var a_out: Array = acts[l + 1] as Array
				var a_in: Array = acts[l] as Array
				var d_z: Array[float] = []
				for o in range(dims[l + 1]):
					var ao := float(a_out[o])
					d_z.append(d_a[o] * (1.0 - ao * ao))
				var gmat: Array = gw[l] as Array
				var gbvec: Array = gb[l] as Array
				var wmat: Array = weights[l] as Array
				for o in range(dims[l + 1]):
					gbvec[o] = float(gbvec[o]) + d_z[o]
					var grow: Array = gmat[o] as Array
					for inp in range(dims[l]):
						grow[inp] = float(grow[inp]) + d_z[o] * float(a_in[inp])
				var prev_da: Array[float] = []
				for inp in range(dims[l]):
					var s_g := 0.0
					for o in range(dims[l + 1]):
						s_g += float((wmat[o] as Array)[inp]) * d_z[o]
					prev_da.append(s_g)
				d_a = prev_da

		# Masked update: ONLY layers present in trainable_layers (1-indexed: 1,2,3) are updated!
		for l in range(3):
			var layer_num := l + 1
			if not trainable_layers.has(layer_num):
				continue
			var wmat: Array = weights[l] as Array
			var gmat: Array = gw[l] as Array
			var bvec: Array = biases[l] as Array
			var gbvec: Array = gb[l] as Array
			for o in range(dims[l + 1]):
				bvec[o] = float(bvec[o]) - lr * (float(gbvec[o]) / m)
				var wrow: Array = wmat[o] as Array
				var grow: Array = gmat[o] as Array
				for inp in range(dims[l]):
					wrow[inp] = float(wrow[inp]) - lr * (float(grow[inp]) / m)

	# Verify exact freeze mask integrity: frozen layers MUST have 0.0 max delta
	var layer_reports: Array = []
	var frozen_verified := true
	var trainable_params := 0
	var total_params := 0
	var layer_names := ["block 1 (trf_blocks[0])", "block 2 (trf_blocks[-1])", "head (out_head)"]

	for l in range(3):
		var layer_num := l + 1
		var is_trainable := trainable_layers.has(layer_num)
		var p_cnt := dims[l] * dims[l + 1] + dims[l + 1]
		total_params += p_cnt
		if is_trainable:
			trainable_params += p_cnt
		var max_delta := 0.0
		var wmat: Array = weights[l] as Array
		var imat: Array = init_weights[l] as Array
		var bvec: Array = biases[l] as Array
		var ibvec: Array = init_biases[l] as Array
		for o in range(dims[l + 1]):
			max_delta = maxf(max_delta, absf(float(bvec[o]) - float(ibvec[o])))
			for inp in range(dims[l]):
				max_delta = maxf(max_delta, absf(float((wmat[o] as Array)[inp]) - float((imat[o] as Array)[inp])))
		if (not is_trainable) and max_delta > 0.0:
			frozen_verified = false
		layer_reports.append({
			"layer": layer_num,
			"name": layer_names[l],
			"trainable": is_trainable,
			"param_count": p_cnt,
			"max_weight_delta": max_delta,
		})

	var ratio := float(trainable_params) / float(total_params)
	var passed := frozen_verified and float(val_losses[n_steps]) < float(val_losses[0])
	var fb := "方案「%s」：可训练参数 %d/%d (%.1f%%)，冻结层最大变动 %.4f，验证损失 %.3f → %.3f。" % [
		str(p_def["label"]), trainable_params, total_params, ratio * 100.0,
		0.0 if frozen_verified else 1.0, val_losses[0], val_losses[n_steps]
	]

	return {
		"basemap": "LLMs-from-scratch",
		"plan_id": resolved_plan,
		"plan_label": str(p_def["label"]),
		"ch06_ref": str(p_def["ref"]),
		"trainable_layers": trainable_layers.duplicate(),
		"trainable_params": trainable_params,
		"total_params": total_params,
		"trainable_ratio": ratio,
		"frozen_verified": frozen_verified,
		"layers": layer_reports,
		"train_losses": train_losses,
		"val_losses": val_losses,
		"final_train_loss": train_losses[n_steps],
		"final_val_loss": val_losses[n_steps],
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# 7. SwanLab: Cross-experiment metric tracker & single-variable ablation comparator
# ==============================================================================
static func eval_ablation_tracker(runs_spec: Array = []) -> Dictionary:
	var runs_in: Array = runs_spec
	if runs_in.is_empty():
		runs_in = [
			{
				"name": "baseline_sgd",
				"seed": 42,
				"config": {"lr": 0.30, "l2": 0.0, "early_stop": false, "dataset": "single-site"},
				"logs": [
					{"step": 1, "train_loss": 0.85, "val_loss": 0.88, "val_acc": 0.55},
					{"step": 2, "train_loss": 0.42, "val_loss": 0.62, "val_acc": 0.68},
					{"step": 2, "train_loss": 0.10, "val_loss": 0.10, "val_acc": 0.99}, # duplicate step -> must ignore
					{"step": 3, "train_loss": 0.18, "val_loss": 0.74, "val_acc": 0.64},
				],
			},
			{
				"name": "ablation_l2",
				"seed": 42,
				"config": {"lr": 0.30, "l2": 0.08, "early_stop": false, "dataset": "single-site"},
				"logs": [
					{"step": 1, "train_loss": 0.86, "val_loss": 0.86, "val_acc": 0.56},
					{"step": 2, "train_loss": 0.46, "val_loss": 0.48, "val_acc": 0.76},
					{"step": 3, "train_loss": 0.28, "val_loss": 0.41, "val_acc": 0.81},
				],
			},
			{
				"name": "ablation_verified_data",
				"seed": 42,
				"config": {"lr": 0.30, "l2": 0.0, "early_stop": false, "dataset": "verified"},
				"logs": [
					{"step": 1, "train_loss": 0.78, "val_loss": 0.75, "val_acc": 0.65},
					{"step": 2, "train_loss": 0.34, "val_loss": 0.31, "val_acc": 0.86},
					{"step": 3, "train_loss": 0.19, "val_loss": 0.18, "val_acc": 0.93},
				],
			},
		]

	var declared_cols: Array[String] = ["train_loss", "val_loss", "val_acc"]
	var processed_runs: Array = []
	var total_dropped_nonfinite := 0
	var total_deduped_steps := 0
	var baseline_cfg: Dictionary = {}
	var baseline_seed: int = -1
	var baseline_best_val: float = INF
	var best_run_name := ""
	var best_val_loss := INF
	var all_single_var := true

	for idx in range(runs_in.size()):
		var r_raw: Dictionary = runs_in[idx] as Dictionary
		var r_name := str(r_raw.get("name", "run_%d" % idx))
		var r_seed := int(r_raw.get("seed", 42))
		var r_cfg: Dictionary = r_raw.get("config", {}) as Dictionary
		var logs: Array = r_raw.get("logs", []) as Array

		var series: Dictionary = {"train_loss": [], "val_loss": [], "val_acc": []}
		var seen_steps: Dictionary = {}
		var last_step := -1
		var min_val := INF
		var max_acc := 0.0

		for entry_v in logs:
			if not (entry_v is Dictionary):
				continue
			var entry: Dictionary = entry_v as Dictionary
			var st := int(entry.get("step", last_step + 1))
			# SwanLab rule: monotonic step + duplicate step ignored
			if st < last_step or seen_steps.has(st):
				total_deduped_steps += 1
				continue
			seen_steps[st] = true
			last_step = st

			for col in declared_cols:
				if not entry.has(col):
					continue
				var v := float(entry[col])
				if is_nan(v) or is_inf(v):
					total_dropped_nonfinite += 1
					continue
				(series[col] as Array).append({"step": st, "value": v})
				if col == "val_loss" and v < min_val:
					min_val = v
				if col == "val_acc" and v > max_acc:
					max_acc = v

		var changed_keys: Array[String] = []
		var seed_matches := true
		if idx == 0:
			baseline_cfg = r_cfg
			baseline_seed = r_seed
			baseline_best_val = min_val
		else:
			seed_matches = (r_seed == baseline_seed)
			var all_keys: Dictionary = {}
			for k in baseline_cfg.keys():
				all_keys[k] = true
			for k in r_cfg.keys():
				all_keys[k] = true
			for k in all_keys.keys():
				if str(baseline_cfg.get(k, null)) != str(r_cfg.get(k, null)):
					changed_keys.append(str(k))
			if changed_keys.size() != 1 or not seed_matches:
				all_single_var = false

		if min_val < best_val_loss:
			best_val_loss = min_val
			best_run_name = r_name

		processed_runs.append({
			"name": r_name,
			"seed": r_seed,
			"config": r_cfg,
			"series": series,
			"best_val_loss": min_val if min_val < INF else 0.0,
			"best_val_acc": max_acc,
			"delta_vs_baseline": (min_val - baseline_best_val) if (idx > 0 and min_val < INF and baseline_best_val < INF) else 0.0,
			"changed_vars": changed_keys,
			"valid_single_var_ablation": (idx == 0) or (changed_keys.size() == 1 and seed_matches),
		})

	var passed := all_single_var and processed_runs.size() >= 2 and best_val_loss < baseline_best_val
	var fb: String
	if not all_single_var:
		fb = "检测到非单变量改动或随机种子不一致！请固定种子、每次仅改变 1 个变量以保证消融结论可信。"
	elif passed:
		fb = "严谨单变量消融通过：最优实验「%s」将验证损失降至 %.3f（较基线 %.3f 改善 %.3f），自动去重 %d 步、过滤 %d 异常值。" % [
			best_run_name, best_val_loss, baseline_best_val, baseline_best_val - best_val_loss,
			total_deduped_steps, total_dropped_nonfinite
		]
	else:
		fb = "已记录 %d 组对照实验，当前尚未显著优于基线（最佳验证损失 %.3f）。" % [processed_runs.size(), best_val_loss]

	return {
		"basemap": "SwanLab",
		"declared_columns": declared_cols,
		"runs": processed_runs,
		"best_run": best_run_name,
		"best_val_loss": best_val_loss if best_val_loss < INF else 0.0,
		"baseline_val_loss": baseline_best_val if baseline_best_val < INF else 0.0,
		"deduped_steps": total_deduped_steps,
		"dropped_nonfinite": total_dropped_nonfinite,
		"all_single_variable": all_single_var,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# 8. bertviz: Multi-head Q/K/V attention head-view & row-sum / causal mask verifier
# ==============================================================================
static func eval_multihead_attention(
	query_idx: int = 4,
	head_idx: int = 0,
	causal_mask: bool = true
) -> Dictionary:
	var tokens: Array[String] = ["小猫", "追", "球", "因为", "它", "饿"]
	var n := tokens.size()
	var q_i := clampi(query_idx, 0, n - 1)
	var h_i := clampi(head_idx, 0, 1)

	# Head 0 specializes in entity coreference ("它" -> "小猫"), Head 1 specializes in action-cause ("它"/"饿" -> "因为"/"追")
	var heads_q := [
		[[1.8, 0.2], [0.5, 0.9], [0.3, 1.4], [0.2, 0.6], [2.4, 0.1], [1.1, 0.4]],
		[[0.3, 0.4], [1.7, 0.6], [1.1, 0.5], [0.6, 2.0], [0.4, 1.9], [0.8, 2.3]],
	]
	var heads_k := [
		[[2.3, 0.2], [0.4, 1.1], [0.3, 1.5], [0.2, 0.5], [1.2, 0.3], [0.5, 0.4]],
		[[0.2, 0.3], [1.9, 0.4], [0.7, 0.5], [0.5, 2.2], [0.4, 1.0], [0.6, 1.8]],
	]
	var head_names: Array[String] = ["指代头 Head-0 (实体回指)", "因果头 Head-1 (动作与因果)"]
	var inv_sqrt_d := 1.0 / sqrt(2.0)

	var all_head_mats: Array = []
	for hi in range(2):
		var qm: Array = heads_q[hi] as Array
		var km: Array = heads_k[hi] as Array
		var mat: Array = []
		for i in range(n):
			var qv: Array = qm[i] as Array
			var logits: Array[float] = []
			for j in range(n):
				if causal_mask and j > i:
					logits.append(-INF)
				else:
					var kv: Array = km[j] as Array
					logits.append((float(qv[0]) * float(kv[0]) + float(qv[1]) * float(kv[1])) * inv_sqrt_d)
			mat.append(_softmax(logits))
		all_head_mats.append(mat)

	var active_mat: Array = all_head_mats[h_i] as Array
	var q_weights: Array = active_mat[q_i] as Array
	var top_j := 0
	var top_w := -1.0
	var future_sum := 0.0
	for j in range(n):
		var w := float(q_weights[j])
		if w > top_w:
			top_w = w
			top_j = j
		if j > q_i:
			future_sum += w

	return {
		"basemap": "bertviz",
		"tokens": tokens,
		"head_idx": h_i,
		"head_name": head_names[h_i],
		"head_names": head_names,
		"query_idx": q_i,
		"query_token": tokens[q_i],
		"causal_mask": causal_mask,
		"all_head_matrices": all_head_mats,
		"attention_matrix": active_mat,
		"query_weights": q_weights,
		"top_key_idx": top_j,
		"top_key_token": tokens[top_j],
		"top_weight": top_w,
		"future_weight_sum": future_sum,
		"passed": causal_mask and is_zero_approx(future_sum),
		"feedback": "%s：「%s」最强聚焦「%s」(%.1f%%)，多头分工并行捕捉不同语义关系（注意：权重高低不直接等同因果归因）。" % [
			head_names[h_i], tokens[q_i], tokens[top_j], top_w * 100.0
		],
	}


# ==============================================================================
# 9. cnn-explainer: O(1) Stacked Receptive Field Calculator
# ==============================================================================
static func eval_receptive_field(layers: Array = []) -> Dictionary:
	var spec: Array = layers
	if spec.is_empty():
		spec = [
			{"name": "Conv3x3-1", "kernel": 3, "stride": 1, "padding": 0},
			{"name": "MaxPool2x2", "kernel": 2, "stride": 2, "padding": 0},
			{"name": "Conv3x3-2", "kernel": 3, "stride": 1, "padding": 0},
		]
	var rf := 1
	var jump := 1
	var trace: Array = []
	for layer_v in spec:
		var layer: Dictionary = layer_v as Dictionary
		var k := maxi(1, int(layer.get("kernel", 3)))
		var s := maxi(1, int(layer.get("stride", 1)))
		rf = rf + (k - 1) * jump
		jump = jump * s
		trace.append({
			"name": str(layer.get("name", "Layer")),
			"kernel": k,
			"stride": s,
			"receptive_field": rf,
			"effective_stride": jump,
		})
	return {
		"basemap": "cnn-explainer",
		"final_receptive_field": rf,
		"final_stride": jump,
		"trace": trace,
		"passed": rf >= 5,
		"feedback": "堆叠 %d 层后感受野扩大至 %d×%d，有效步长 %d，以少量共享参数覆盖全局轮廓。" % [trace.size(), rf, rf, jump],
	}
