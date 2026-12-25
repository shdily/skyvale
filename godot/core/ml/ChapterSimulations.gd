class_name ChapterSimulations
extends RefCounted
## Pure mathematical interactive simulation kernels for all remaining chapters
## so that ALL 21 chapters (1.1..3.9) have authentic, live, verifiable simulations:
##   - 1.5 Overfitting / Polynomial Ridge regression (exact Gaussian elimination)
##   - 2.4 YOLO Bounding-Box IoU & NMS deduplication
##   - 2.5 Causal Time-Series sliding window & shuffle/scaler leakage detector
##   - 2.6 Decision Tree Gini/Entropy split & GBDT residual boosting
##   - 2.7 Optimizers (SGD vs Momentum vs RMSProp vs AdamW valley race)
##   - 3.1 Data Augmentation (label-preserving vs semantic-breaking transforms)
##   - 3.2 Class Imbalance Accuracy Trap & Focal Loss (gamma=0 vs gamma=2)
##   - 3.3 Early Stopping & Checkpoint Recovery
##   - 3.6 CLIP Multimodal Symmetric InfoNCE Contrastive Alignment matrix
##   - 3.7 Continual Learning Catastrophic Forgetting (Naive / Freeze / Replay / EWC)
##   - 3.8 Gradient Explosion/Vanishing + Norm Clipping & Residual Bypass diagnostics

static func _softmax(scores: Array) -> Array[float]:
	var n := scores.size()
	var out: Array[float] = []
	if n == 0:
		return out
	var max_v := -INF
	for s_v in scores:
		max_v = maxf(max_v, float(s_v))
	var exps: Array[float] = []
	var total := 0.0
	for s_v in scores:
		var e := exp(float(s_v) - max_v)
		exps.append(e)
		total += e
	for e in exps:
		out.append(e / maxf(1e-12, total))
	return out


static func _solve_linear_system(a_in: Array, b_in: Array) -> Array[float]:
	var n := b_in.size()
	var a: Array = []
	var b: Array[float] = []
	for i in range(n):
		a.append((a_in[i] as Array).duplicate())
		b.append(float(b_in[i]))

	for col in range(n):
		var pivot := col
		var best_abs := absf(float((a[col] as Array)[col]))
		for r in range(col + 1, n):
			var v := absf(float((a[r] as Array)[col]))
			if v > best_abs:
				best_abs = v
				pivot = r
		if pivot != col:
			var tmp_r: Variant = a[col]
			a[col] = a[pivot]
			a[pivot] = tmp_r
			var tmp_b := b[col]
			b[col] = b[pivot]
			b[pivot] = tmp_b
		var diag := float((a[col] as Array)[col])
		if absf(diag) < 1e-12:
			diag = 1e-12
		for r in range(col + 1, n):
			var factor := float((a[r] as Array)[col]) / diag
			for c in range(col, n):
				(a[r] as Array)[c] = float((a[r] as Array)[c]) - factor * float((a[col] as Array)[c])
			b[r] -= factor * b[col]

	var x: Array[float] = []
	x.resize(n)
	for i in range(n - 1, -1, -1):
		var sum := b[i]
		for c in range(i + 1, n):
			sum -= float((a[i] as Array)[c]) * x[c]
		var diag := float((a[i] as Array)[i])
		x[i] = sum / (diag if absf(diag) >= 1e-12 else 1e-12)
	return x


# ==============================================================================
# Chapter 1.5: Overfitting & Underfitting — Polynomial degree + Ridge L2
# ==============================================================================
static func eval_chapter_1_5_overfit(poly_degree: int = 3, l2_lambda: float = 0.01) -> Dictionary:
	var deg := clampi(poly_degree, 1, 8)
	var lam := clampf(l2_lambda, 0.0, 5.0)

	# Ground truth y = sin(1.5 * x) with deterministic measurement noise on 9 train points + 8 clean val points
	var train_x: Array[float] = [-1.0, -0.75, -0.5, -0.25, 0.0, 0.25, 0.5, 0.75, 1.0]
	var train_noise: Array[float] = [0.14, -0.18, 0.16, -0.12, 0.20, -0.15, 0.17, -0.19, 0.12]
	var train_y: Array[float] = []
	for i in range(train_x.size()):
		train_y.append(sin(1.5 * train_x[i]) + train_noise[i])

	var val_x: Array[float] = [-0.9, -0.62, -0.37, -0.12, 0.12, 0.37, 0.62, 0.9]
	var val_y: Array[float] = []
	for vx in val_x:
		val_y.append(sin(1.5 * vx))

	var p := deg + 1
	var xtx: Array = []
	var xty: Array[float] = []
	for i in range(p):
		var row: Array[float] = []
		for j in range(p):
			row.append(0.0)
		xtx.append(row)
		xty.append(0.0)

	for s in range(train_x.size()):
		var xv := train_x[s]
		var yv := train_y[s]
		var powers: Array[float] = [1.0]
		for k in range(1, p):
			powers.append(powers[k - 1] * xv)
		for i in range(p):
			xty[i] += powers[i] * yv
			for j in range(p):
				(xtx[i] as Array)[j] = float((xtx[i] as Array)[j]) + powers[i] * powers[j]

	# Apply L2 regularization to non-bias coefficients (i >= 1)
	for i in range(1, p):
		(xtx[i] as Array)[i] = float((xtx[i] as Array)[i]) + lam + 1e-8
	(xtx[0] as Array)[0] = float((xtx[0] as Array)[0]) + 1e-8

	var coeffs := _solve_linear_system(xtx, xty)
	var predict := func(xv: float) -> float:
		var acc := 0.0
		var xp := 1.0
		for k in range(p):
			acc += coeffs[k] * xp
			xp *= xv
		return acc

	var tr_mse := 0.0
	for i in range(train_x.size()):
		var d: float = float(predict.call(train_x[i])) - train_y[i]
		tr_mse += d * d
	tr_mse /= float(train_x.size())

	var va_mse := 0.0
	for i in range(val_x.size()):
		var d: float = float(predict.call(val_x[i])) - val_y[i]
		va_mse += d * d
	va_mse /= float(val_x.size())

	var curve_x: Array[float] = []
	var curve_y: Array[float] = []
	for k in range(21):
		var cx := lerpf(-1.0, 1.0, float(k) / 20.0)
		curve_x.append(cx)
		curve_y.append(float(predict.call(cx)))

	var coeff_norm := 0.0
	for k in range(1, p):
		coeff_norm += coeffs[k] * coeffs[k]
	coeff_norm = sqrt(coeff_norm)

	var gap := va_mse - tr_mse
	var diagnosis := "balanced"
	if tr_mse > 0.06 and va_mse > 0.06:
		diagnosis = "underfit"
	elif va_mse > 0.045 and gap > 0.02:
		diagnosis = "overfit"

	var passed := diagnosis == "balanced" and va_mse <= 0.035
	var fb: String
	match diagnosis:
		"underfit":
			fb = "欠拟合（阶数=%d, λ=%.2f）：表达能力不足或正则过强，训练误差(%.4f)与验证误差(%.4f)同时偏高。" % [deg, lam, tr_mse, va_mse]
		"overfit":
			fb = "过拟合（阶数=%d, λ=%.3f）：模型背下了训练噪声（训练 %.4f），但验证误差飙升至 %.4f！" % [deg, lam, tr_mse, va_mse]
		_:
			fb = "泛化均衡（阶数=%d, λ=%.3f）：训练误差 %.4f，验证误差 %.4f，平滑捕捉真实正弦规律。" % [deg, lam, tr_mse, va_mse]

	return {
		"chapter_id": "1.5",
		"poly_degree": deg,
		"l2_lambda": lam,
		"coefficients": coeffs,
		"coeff_norm": coeff_norm,
		"train_mse": tr_mse,
		"val_mse": va_mse,
		"generalization_gap": gap,
		"diagnosis": diagnosis,
		"curve_x": curve_x,
		"curve_y": curve_y,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 2.4: Object Detection — YOLO Bounding-Box IoU & NMS Deduplication
# ==============================================================================
static func _box_iou(a: Dictionary, b: Dictionary) -> float:
	var ax1 := float(a["x1"])
	var ay1 := float(a["y1"])
	var ax2 := float(a["x2"])
	var ay2 := float(a["y2"])
	var bx1 := float(b["x1"])
	var by1 := float(b["y1"])
	var bx2 := float(b["x2"])
	var by2 := float(b["y2"])
	var ix1 := maxf(ax1, bx1)
	var iy1 := maxf(ay1, by1)
	var ix2 := minf(ax2, bx2)
	var iy2 := minf(ay2, by2)
	var inter := maxf(0.0, ix2 - ix1) * maxf(0.0, iy2 - iy1)
	var area_a := maxf(0.0, ax2 - ax1) * maxf(0.0, ay2 - ay1)
	var area_b := maxf(0.0, bx2 - bx1) * maxf(0.0, by2 - by1)
	var uni := area_a + area_b - inter
	return inter / uni if uni > 1e-12 else 0.0


static func eval_chapter_2_4_yolo_nms(iou_threshold: float = 0.45, score_threshold: float = 0.40) -> Dictionary:
	var iou_thr := clampf(iou_threshold, 0.05, 0.99)
	var score_thr := clampf(score_threshold, 0.05, 0.99)

	# 2 true harbor objects (lighthouse + sailboat), 6 raw detector boxes (overlapping duplicates + 1 low-score false positive)
	var gt_boxes: Array = [
		{"id": "gt_tower", "label": "灯塔", "x1": 10.0, "y1": 10.0, "x2": 50.0, "y2": 80.0},
		{"id": "gt_boat", "label": "帆船", "x1": 58.0, "y1": 35.0, "x2": 94.0, "y2": 82.0},
	]
	var raw_boxes: Array = [
		{"id": "B1", "label": "灯塔", "score": 0.93, "x1": 11.0, "y1": 12.0, "x2": 49.0, "y2": 79.0},
		{"id": "B2", "label": "灯塔", "score": 0.78, "x1": 15.0, "y1": 14.0, "x2": 53.0, "y2": 82.0},
		{"id": "B3", "label": "灯塔", "score": 0.62, "x1": 8.0, "y1": 9.0, "x2": 46.0, "y2": 76.0},
		{"id": "B4", "label": "帆船", "score": 0.89, "x1": 57.0, "y1": 36.0, "x2": 93.0, "y2": 81.0},
		{"id": "B5", "label": "帆船", "score": 0.71, "x1": 61.0, "y1": 38.0, "x2": 96.0, "y2": 84.0},
		{"id": "B6", "label": "杂影", "score": 0.24, "x1": 42.0, "y1": 55.0, "x2": 66.0, "y2": 85.0},
	]

	var filtered: Array = []
	var dropped_low_score: Array = []
	for b_v in raw_boxes:
		var b: Dictionary = b_v as Dictionary
		if float(b["score"]) >= score_thr:
			filtered.append(b)
		else:
			dropped_low_score.append(b)

	filtered.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return float(a["score"]) > float(b["score"])
	)

	var kept: Array = []
	var suppressed: Array = []
	for cand_v in filtered:
		var cand: Dictionary = cand_v as Dictionary
		var is_sup := false
		for k_v in kept:
			var k: Dictionary = k_v as Dictionary
			if _box_iou(cand, k) >= iou_thr:
				is_sup = true
				break
		if is_sup:
			suppressed.append(cand)
		else:
			kept.append(cand)

	# Match kept boxes to ground truth (IoU >= 0.50)
	var tp := 0
	var matched_gt: Dictionary = {}
	for k_v in kept:
		var k: Dictionary = k_v as Dictionary
		for gi in range(gt_boxes.size()):
			if matched_gt.has(gi):
				continue
			if _box_iou(k, gt_boxes[gi] as Dictionary) >= 0.50:
				matched_gt[gi] = true
				tp += 1
				break

	var precision := float(tp) / float(maxi(1, kept.size())) if not kept.is_empty() else 0.0
	var recall := float(tp) / float(gt_boxes.size())
	var f1 := (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0.0 else 0.0
	var passed := kept.size() == gt_boxes.size() and tp == gt_boxes.size()

	var fb: String
	if passed:
		fb = "NMS 精准去重：保留 %d 个高置信度主框（IoU 阈值 %.2f，置信度阈值 %.2f），消除 %d 个重叠残影与 %d 个低分误检。" % [
			kept.size(), iou_thr, score_thr, suppressed.size(), dropped_low_score.size()
		]
	elif kept.size() > gt_boxes.size():
		fb = "仍有 %d 个多余重叠框未被抑制，请降低 IoU 阈值或提高置信度阈值。" % (kept.size() - gt_boxes.size())
	else:
		fb = "阈值过严导致漏检（仅检出 %d/%d 个真实目标），请适度放宽阈值。" % [tp, gt_boxes.size()]

	return {
		"chapter_id": "2.4",
		"iou_threshold": iou_thr,
		"score_threshold": score_thr,
		"gt_boxes": gt_boxes,
		"raw_boxes": raw_boxes,
		"kept_boxes": kept,
		"suppressed_boxes": suppressed,
		"dropped_low_score": dropped_low_score,
		"iou_b1_b2": _box_iou(raw_boxes[0] as Dictionary, raw_boxes[1] as Dictionary),
		"iou_b1_b4": _box_iou(raw_boxes[0] as Dictionary, raw_boxes[3] as Dictionary),
		"true_positives": tp,
		"precision": precision,
		"recall": recall,
		"f1": f1,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 2.5: Time-Series — Causal Sliding Window & Shuffle/Scaler Leakage Detector
# ==============================================================================
static func eval_chapter_2_5_timeseries(
	split_mode: String = "chronological",
	window_size: int = 3,
	normalize_on_all: bool = false
) -> Dictionary:
	var win := clampi(window_size, 1, 6)
	var is_chrono := (split_mode == "chronological")
	# 24-hour harbor tide series with rising trend + tidal sine wave
	var series: Array[float] = []
	for t in range(24):
		var val := 2.0 + 0.16 * float(t) + 0.9 * sin(float(t) * 0.55)
		series.append(val)

	var train_end := 16
	# Compute scaler stats: honest (train only) vs leaked (all 24 steps including future!)
	var stat_len := series.size() if normalize_on_all else train_end
	var mean_v := 0.0
	for i in range(stat_len):
		mean_v += series[i]
	mean_v /= float(stat_len)
	var var_v := 0.0
	for i in range(stat_len):
		var d := series[i] - mean_v
		var_v += d * d
	var std_v := sqrt(maxf(1e-8, var_v / float(stat_len)))

	# Honest future MAE: linear trend extrapolation over last `win` past points
	var honest_mae := 0.0
	var eval_count := 0
	for t in range(train_end, series.size()):
		var slope := (series[t - 1] - series[t - win]) / float(maxi(1, win - 1)) if win > 1 else 0.0
		var pred := series[t - 1] + slope * 0.65
		honest_mae += absf(pred - series[t])
		eval_count += 1
	honest_mae /= float(maxi(1, eval_count))

	# Leaked shuffled MAE: interpolating between t-1 and future t+1 produces unrealistically tiny error!
	var leaked_mae := 0.0
	var leak_cnt := 0
	for t in range(1, series.size() - 1, 3):
		var cheat_pred := 0.5 * (series[t - 1] + series[t + 1])
		leaked_mae += absf(cheat_pred - series[t])
		leak_cnt += 1
	leaked_mae /= float(maxi(1, leak_cnt))

	var shuffle_leak := not is_chrono
	var scaler_leak := normalize_on_all
	var leakage_detected := shuffle_leak or scaler_leak
	var reported_mae := leaked_mae if shuffle_leak else honest_mae
	var passed := (not leakage_detected) and win >= 2

	var fb: String
	if shuffle_leak:
		fb = "严重时间穿越泄漏！随机打乱让模型偷看未来邻点，虚报 MAE=%.3f（真实未来外推 MAE=%.3f）。" % [leaked_mae, honest_mae]
	elif scaler_leak:
		fb = "归一化泄漏！均值(%.2f)与标准差(%.2f)混入了未来测试期数据，必须只用训练集统计！" % [mean_v, std_v]
	elif win < 2:
		fb = "窗口仅 1 步无法估计趋势斜率，建议将历史因果窗口增至 2~4 步。"
	else:
		fb = "严格因果切分 + 仅训练集标准化通过！窗口=%d 步，真实未来预测 MAE=%.3f，零未来泄漏。" % [win, honest_mae]

	return {
		"chapter_id": "2.5",
		"split_mode": split_mode,
		"window_size": win,
		"normalize_on_all": normalize_on_all,
		"series": series,
		"train_end_idx": train_end,
		"scaler_mean": mean_v,
		"scaler_std": std_v,
		"honest_future_mae": honest_mae,
		"leaked_shuffle_mae": leaked_mae,
		"reported_mae": reported_mae,
		"shuffle_leakage": shuffle_leak,
		"scaler_leakage": scaler_leak,
		"leakage_detected": leakage_detected,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 2.6: Classical ML — Decision Tree Gini/Entropy Split & GBDT Residual Boosting
# ==============================================================================
static func _gini_and_entropy(labels: Array) -> Dictionary:
	var n := labels.size()
	if n == 0:
		return {"gini": 0.0, "entropy": 0.0}
	var pos := 0
	for l in labels:
		if int(l) == 1:
			pos += 1
	var p1 := float(pos) / float(n)
	var p0 := 1.0 - p1
	var gini := 1.0 - (p1 * p1 + p0 * p0)
	var ent := 0.0
	if p1 > 1e-12:
		ent -= p1 * (log(p1) / log(2.0))
	if p0 > 1e-12:
		ent -= p0 * (log(p0) / log(2.0))
	return {"gini": gini, "entropy": ent}


static func eval_chapter_2_6_tree_gbdt(
	split_feature: String = "wind_speed",
	split_threshold: float = 5.0,
	num_trees: int = 5,
	lr: float = 0.35
) -> Dictionary:
	var feat := split_feature if split_feature in ["wind_speed", "tide_height"] else "wind_speed"
	var n_trees := clampi(num_trees, 1, 12)
	var eta := clampf(lr, 0.05, 1.0)

	# 8-row tabular harbor sailing dataset (wind_speed >= 5 cleanly separates sailing=1 vs 0!)
	var rows: Array = [
		{"wind_speed": 2.0, "tide_height": 1.2, "label": 0, "y_reg": 1.2},
		{"wind_speed": 3.0, "tide_height": 2.4, "label": 0, "y_reg": 1.8},
		{"wind_speed": 4.0, "tide_height": 1.8, "label": 0, "y_reg": 2.3},
		{"wind_speed": 4.5, "tide_height": 3.1, "label": 0, "y_reg": 2.6},
		{"wind_speed": 5.5, "tide_height": 1.5, "label": 1, "y_reg": 5.4},
		{"wind_speed": 6.5, "tide_height": 2.8, "label": 1, "y_reg": 6.1},
		{"wind_speed": 7.5, "tide_height": 2.0, "label": 1, "y_reg": 6.9},
		{"wind_speed": 8.5, "tide_height": 3.3, "label": 1, "y_reg": 7.5},
	]

	var all_labels: Array = []
	var left_labels: Array = []
	var right_labels: Array = []
	for r_v in rows:
		var r: Dictionary = r_v as Dictionary
		var lbl := int(r["label"])
		all_labels.append(lbl)
		if float(r[feat]) < split_threshold:
			left_labels.append(lbl)
		else:
			right_labels.append(lbl)

	var parent_imp := _gini_and_entropy(all_labels)
	var left_imp := _gini_and_entropy(left_labels)
	var right_imp := _gini_and_entropy(right_labels)
	var n_tot := float(rows.size())
	var w_gini := (float(left_labels.size()) / n_tot) * float(left_imp["gini"]) \
		+ (float(right_labels.size()) / n_tot) * float(right_imp["gini"])
	var w_ent := (float(left_labels.size()) / n_tot) * float(left_imp["entropy"]) \
		+ (float(right_labels.size()) / n_tot) * float(right_imp["entropy"])
	var gini_gain := float(parent_imp["gini"]) - w_gini
	var info_gain := float(parent_imp["entropy"]) - w_ent

	# Real 1D GBDT boosting with depth-1 decision stumps fitting negative residuals r_i = y_i - F_{m-1}(x_i)
	var preds: Array[float] = []
	var y_mean := 0.0
	for r_v in rows:
		y_mean += float((r_v as Dictionary)["y_reg"])
	y_mean /= n_tot
	for _i in range(rows.size()):
		preds.append(y_mean)

	var gbdt_mse_curve: Array[float] = []
	var calc_mse := func() -> float:
		var s := 0.0
		for i in range(rows.size()):
			var d := preds[i] - float((rows[i] as Dictionary)["y_reg"])
			s += d * d
		return s / n_tot

	gbdt_mse_curve.append(float(calc_mse.call()))
	var cand_thresholds: Array[float] = [2.5, 3.5, 4.25, 5.0, 6.0, 7.0, 8.0]
	for _tree in range(n_trees):
		var best_thr := 5.0
		var best_err := INF
		var best_l_val := 0.0
		var best_r_val := 0.0
		for thr in cand_thresholds:
			var l_sum := 0.0
			var l_cnt := 0
			var r_sum := 0.0
			var r_cnt := 0
			for i in range(rows.size()):
				var resid := float((rows[i] as Dictionary)["y_reg"]) - preds[i]
				if float((rows[i] as Dictionary)["wind_speed"]) < thr:
					l_sum += resid
					l_cnt += 1
				else:
					r_sum += resid
					r_cnt += 1
			var lv := l_sum / float(maxi(1, l_cnt))
			var rv := r_sum / float(maxi(1, r_cnt))
			var err := 0.0
			for i in range(rows.size()):
				var resid := float((rows[i] as Dictionary)["y_reg"]) - preds[i]
				var est := lv if float((rows[i] as Dictionary)["wind_speed"]) < thr else rv
				err += (resid - est) * (resid - est)
			if err < best_err:
				best_err = err
				best_thr = thr
				best_l_val = lv
				best_r_val = rv
		for i in range(rows.size()):
			var step_val := best_l_val if float((rows[i] as Dictionary)["wind_speed"]) < best_thr else best_r_val
			preds[i] += eta * step_val
		gbdt_mse_curve.append(float(calc_mse.call()))

	var passed := gini_gain >= 0.45 and gbdt_mse_curve[n_trees] < gbdt_mse_curve[0] * 0.25
	var fb: String
	if passed:
		fb = "最佳分枝（%s < %.1f）使基尼不纯度从 %.3f 降至 %.3f（信息增益 %.3f bit），%d 棵 GBDT 残差树将 MSE 降至 %.3f。" % [
			feat, split_threshold, float(parent_imp["gini"]), w_gini, info_gain, n_trees, gbdt_mse_curve[n_trees]
		]
	else:
		fb = "当前分枝纯度增益 %.3f 偏低，试试沿 wind_speed 在 5.0 附近切分并增加 GBDT 残差树数量。" % gini_gain

	return {
		"chapter_id": "2.6",
		"split_feature": feat,
		"split_threshold": split_threshold,
		"parent_gini": float(parent_imp["gini"]),
		"weighted_gini": w_gini,
		"gini_gain": gini_gain,
		"parent_entropy": float(parent_imp["entropy"]),
		"weighted_entropy": w_ent,
		"info_gain": info_gain,
		"left_count": left_labels.size(),
		"right_count": right_labels.size(),
		"num_trees": n_trees,
		"gbdt_mse_curve": gbdt_mse_curve,
		"gbdt_final_mse": gbdt_mse_curve[n_trees],
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 2.7: Optimizers — SGD vs Momentum vs RMSProp vs AdamW Valley Race
# ==============================================================================
static func eval_chapter_2_7_optimizers(
	lr: float = 0.22,
	steps: int = 25,
	weight_decay: float = 0.02
) -> Dictionary:
	# Anisotropic elongated loss valley: L(x, y) = 0.5 * (0.2 * x^2 + 6.0 * y^2)
	# Condition number = 30 -> SGD zig-zags steeply across y while crawling along x!
	var n_steps := clampi(steps, 5, 60)
	var eta := clampf(lr, 0.01, 0.5)
	var wd := clampf(weight_decay, 0.0, 0.5)
	var x_init := -3.0
	var y_init := 1.2
	var loss_fn := func(x: float, y: float) -> float:
		return 0.5 * (0.2 * x * x + 6.0 * y * y)

	# 1. Plain SGD
	var sgd_x := x_init
	var sgd_y := y_init
	var sgd_path: Array = [[sgd_x, sgd_y]]
	var sgd_loss: Array[float] = [float(loss_fn.call(sgd_x, sgd_y))]

	# 2. SGD + Momentum (beta = 0.8)
	var mom_x := x_init
	var mom_y := y_init
	var vx := 0.0
	var vy := 0.0
	var mom_path: Array = [[mom_x, mom_y]]
	var mom_loss: Array[float] = [float(loss_fn.call(mom_x, mom_y))]

	# 3. RMSProp (rho = 0.9)
	var rms_x := x_init
	var rms_y := y_init
	var sx := 0.0
	var sy := 0.0
	var rms_path: Array = [[rms_x, rms_y]]
	var rms_loss: Array[float] = [float(loss_fn.call(rms_x, rms_y))]

	# 4. AdamW (beta1=0.85, beta2=0.99, decoupled weight decay)
	var aw_x := x_init
	var aw_y := y_init
	var mx := 0.0
	var my := 0.0
	var vax := 0.0
	var vay := 0.0
	var aw_path: Array = [[aw_x, aw_y]]
	var aw_loss: Array[float] = [float(loss_fn.call(aw_x, aw_y))]

	var eps := 1e-8
	for t in range(1, n_steps + 1):
		# SGD
		var gsx := 0.2 * sgd_x
		var gsy := 6.0 * sgd_y
		sgd_x -= eta * gsx
		sgd_y -= eta * gsy
		sgd_path.append([sgd_x, sgd_y])
		sgd_loss.append(float(loss_fn.call(sgd_x, sgd_y)))

		# Momentum
		var gmx := 0.2 * mom_x
		var gmy := 6.0 * mom_y
		vx = 0.8 * vx + gmx
		vy = 0.8 * vy + gmy
		mom_x -= eta * vx
		mom_y -= eta * vy
		mom_path.append([mom_x, mom_y])
		mom_loss.append(float(loss_fn.call(mom_x, mom_y)))

		# RMSProp
		var grx := 0.2 * rms_x
		var gry := 6.0 * rms_y
		sx = 0.9 * sx + 0.1 * grx * grx
		sy = 0.9 * sy + 0.1 * gry * gry
		rms_x -= eta * grx / (sqrt(sx) + eps)
		rms_y -= eta * gry / (sqrt(sy) + eps)
		rms_path.append([rms_x, rms_y])
		rms_loss.append(float(loss_fn.call(rms_x, rms_y)))

		# AdamW (decoupled weight decay applied directly to params)
		var gax := 0.2 * aw_x
		var gay := 6.0 * aw_y
		mx = 0.85 * mx + 0.15 * gax
		my = 0.85 * my + 0.15 * gay
		vax = 0.99 * vax + 0.01 * gax * gax
		vay = 0.99 * vay + 0.01 * gay * gay
		var mxh := mx / (1.0 - pow(0.85, float(t)))
		var myh := my / (1.0 - pow(0.85, float(t)))
		var vxh := vax / (1.0 - pow(0.99, float(t)))
		var vyh := vay / (1.0 - pow(0.99, float(t)))
		aw_x -= eta * (mxh / (sqrt(vxh) + eps) + wd * aw_x)
		aw_y -= eta * (myh / (sqrt(vyh) + eps) + wd * aw_y)
		aw_path.append([aw_x, aw_y])
		aw_loss.append(float(loss_fn.call(aw_x, aw_y)))

	var finals := {
		"sgd": sgd_loss[n_steps],
		"momentum": mom_loss[n_steps],
		"rmsprop": rms_loss[n_steps],
		"adamw": aw_loss[n_steps],
	}
	var display_names := {
		"sgd": "SGD",
		"momentum": "Momentum",
		"rmsprop": "RMSProp",
		"adamw": "AdamW",
	}
	var winner_key := "adamw"
	var best_l := INF
	for k in ["sgd", "momentum", "rmsprop", "adamw"]:
		var lv := float(finals[k])
		if lv < best_l:
			best_l = lv
			winner_key = k
	var winner_label: String = str(display_names[winner_key])

	var passed := float(finals["adamw"]) < float(finals["sgd"]) and best_l < 0.25
	var fb := "狭长峡谷（条件数 30）竞速 %d 步：SGD(%.4f) · Momentum(%.4f) · RMSProp(%.4f) · AdamW(%.4f)，最低损失领先：%s(%.4f)。" % [
		n_steps,
		float(finals["sgd"]),
		float(finals["momentum"]),
		float(finals["rmsprop"]),
		float(finals["adamw"]),
		winner_label,
		best_l,
	]

	return {
		"chapter_id": "2.7",
		"lr": eta,
		"steps": n_steps,
		"weight_decay": wd,
		"winner": winner_label,
		"winner_key": winner_key,
		"winner_loss": best_l,
		"final_losses": finals,
		"curves": {
			"sgd": sgd_loss,
			"momentum": mom_loss,
			"rmsprop": rms_loss,
			"adamw": aw_loss,
		},
		"trajectories": {
			"sgd": sgd_path,
			"momentum": mom_path,
			"rmsprop": rms_path,
			"adamw": aw_path,
		},
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 3.1: Data Augmentation — Label-Preserving vs Semantic-Breaking
# ==============================================================================
static func eval_chapter_3_1_augmentation(aug_modes: Array = ["small_rotation", "color_jitter"]) -> Dictionary:
	var catalog := {
		"small_rotation": {"name": "微幅旋转 (±12°)", "preserves_label": true, "diversity": 1.6, "val_gain": 0.065},
		"color_jitter": {"name": "光照色温抖动", "preserves_label": true, "diversity": 1.5, "val_gain": 0.055},
		"random_crop": {"name": "轻度随机裁剪", "preserves_label": true, "diversity": 1.4, "val_gain": 0.045},
		"vertical_flip_digit": {"name": "数字上下翻转 (6↔9 破坏语义)", "preserves_label": false, "diversity": 1.3, "val_gain": -0.18},
		"label_shuffle": {"name": "随机打乱标签 (破坏监督)", "preserves_label": false, "diversity": 1.0, "val_gain": -0.35},
	}

	var base_val_acc := 0.78
	var effective_multiplier := 1.0
	var val_acc := base_val_acc
	var broken_modes: Array[String] = []
	var valid_modes: Array[String] = []

	for m_v in aug_modes:
		var m := str(m_v)
		if not catalog.has(m):
			continue
		var entry: Dictionary = catalog[m] as Dictionary
		effective_multiplier *= float(entry["diversity"])
		val_acc += float(entry["val_gain"])
		if bool(entry["preserves_label"]):
			valid_modes.append(m)
		else:
			broken_modes.append(str(entry["name"]))

	val_acc = clampf(val_acc, 0.15, 0.98)
	var semantic_intact := broken_modes.is_empty()
	var passed := semantic_intact and valid_modes.size() >= 2 and val_acc >= 0.88
	var fb: String
	if not semantic_intact:
		fb = "警告：选用了破坏标签语义的增强（%s），导致验证准确率反降至 %.1f%%！" % [", ".join(broken_modes), val_acc * 100.0]
	elif passed:
		fb = "保义增强组合生效：等效数据多样性 %.1f×，验证准确率从 %.1f%% 提升至 %.1f%%。" % [
			effective_multiplier, base_val_acc * 100.0, val_acc * 100.0
		]
	else:
		fb = "当前增强多样性 %.1f×（验证准确率 %.1f%%），组合至少两种保义增强以覆盖真实环境变化。" % [effective_multiplier, val_acc * 100.0]

	return {
		"chapter_id": "3.1",
		"selected_modes": aug_modes.duplicate(),
		"valid_modes": valid_modes,
		"broken_modes": broken_modes,
		"semantic_intact": semantic_intact,
		"effective_diversity_multiplier": effective_multiplier,
		"base_val_accuracy": base_val_acc,
		"augmented_val_accuracy": val_acc,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 3.2: Class Imbalance & Focal Loss (gamma=0 vs gamma=2)
# ==============================================================================
static func eval_chapter_3_2_focal_loss(gamma: float = 2.0, decision_threshold: float = 0.35) -> Dictionary:
	var g := clampf(gamma, 0.0, 5.0)
	var thr := clampf(decision_threshold, 0.05, 0.95)

	# Exact Focal Loss FL(p_t) = -(1 - p_t)^gamma * log(p_t)
	var p_easy := 0.95
	var p_hard := 0.20
	var ce_easy := -log(p_easy)
	var ce_hard := -log(p_hard)
	var fl_easy := pow(1.0 - p_easy, g) * ce_easy
	var fl_hard := pow(1.0 - p_hard, g) * ce_hard
	var hard_to_easy_ratio := fl_hard / maxf(1e-12, fl_easy)

	# 100 samples: 99 majority negative + 1 rare positive fault (simulated detector probabilities)
	# Dummy majority classifier: 99% accuracy, 0% recall, 0% F1!
	var dummy_accuracy := 0.99
	var dummy_recall := 0.0
	var dummy_f1 := 0.0

	# Trained model score profile improved by gamma focusing hard positives
	var pos_prob := clampf(0.32 + 0.16 * minf(g, 3.0), 0.1, 0.92)
	var neg_scores: Array[float] = [0.62, 0.44, 0.28, 0.18] # top 4 hardest negatives; remaining 95 are < 0.05
	var tp := 1 if pos_prob >= thr else 0
	var fn := 1 - tp
	var fp := 0
	for ns in neg_scores:
		var adj_ns := ns * (1.0 - 0.12 * minf(g, 2.5))
		if adj_ns >= thr:
			fp += 1
	var tn := 99 - fp

	var precision := float(tp) / float(maxi(1, tp + fp)) if (tp + fp) > 0 else 0.0
	var recall := float(tp) / float(tp + fn)
	var f1 := (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0.0 else 0.0
	var accuracy := float(tp + tn) / 100.0
	var passed := g >= 1.5 and recall >= 0.99 and f1 >= 0.50

	var fb: String
	if g < 0.5:
		fb = "γ=%.1f 退化为标准交叉熵：难/易样本损失比仅 %.1f×，99%% 多数类容易掩盖罕见正例（全猜负类准确率也有 99%% 但 F1=0）。" % [g, hard_to_easy_ratio]
	elif passed:
		fb = "Focal Loss (γ=%.1f) 将难/易样本损失权重比放大至 %.0f×，成功召回罕见故障（Recall=%.0f%%, F1=%.2f）。" % [
			g, hard_to_easy_ratio, recall * 100.0, f1
		]
	else:
		fb = "当前阈值 %.2f 下 Recall=%.0f%%, F1=%.2f，请调节聚焦指数 γ≈2.0 与判定阈值平衡精确率与召回率。" % [thr, recall * 100.0, f1]

	return {
		"chapter_id": "3.2",
		"gamma": g,
		"threshold": thr,
		"ce_easy": ce_easy,
		"ce_hard": ce_hard,
		"focal_easy": fl_easy,
		"focal_hard": fl_hard,
		"hard_to_easy_ratio": hard_to_easy_ratio,
		"dummy_accuracy": dummy_accuracy,
		"dummy_recall": dummy_recall,
		"dummy_f1": dummy_f1,
		"tp": tp,
		"fp": fp,
		"fn": fn,
		"tn": tn,
		"accuracy": accuracy,
		"precision": precision,
		"recall": recall,
		"f1": f1,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 3.3: Early Stopping & Checkpoint Recovery
# ==============================================================================
static func eval_chapter_3_3_early_stop(checkpoint_step: int = 3, l2_lambda: float = 0.0) -> Dictionary:
	var steps := 12
	var rate := 0.3
	var scale := 0.5
	var shortcut := 0.8
	var lam := clampf(l2_lambda, 0.0, 1.5)
	var signal_w := 0.0
	var shortcut_w := 0.0
	var train_curve: Array[float] = []
	var val_curve: Array[float] = []

	for _i in range(steps + 1):
		var sig_err := (signal_w - 1.0) * (signal_w - 1.0)
		var sc_tr := scale * (shortcut_w - shortcut)
		var sc_va := scale * shortcut_w
		train_curve.append(sig_err + sc_tr * sc_tr)
		val_curve.append(sig_err + sc_va * sc_va)
		signal_w -= 2.0 * rate * (signal_w - 1.0 + lam * signal_w)
		shortcut_w -= 2.0 * rate * (scale * scale * (shortcut_w - shortcut) + lam * shortcut_w)

	var best_step := 0
	for i in range(1, val_curve.size()):
		if val_curve[i] < val_curve[best_step]:
			best_step = i
	var picked := clampi(checkpoint_step, 0, steps)
	var picked_val := val_curve[picked]
	var best_val := val_curve[best_step]
	var passed := absf(picked_val - best_val) <= 0.015
	var fb := "最优验证检查点位于第 %d 步（Val Loss=%.4f）；你恢复了第 %d 步（Val Loss=%.4f）。" % [
		best_step, best_val, picked, picked_val
	]
	if passed:
		fb += " 见好就收，避开后段过拟合回升！"
	else:
		fb += " 请拖向验证曲线谷底位置。"

	return {
		"chapter_id": "3.3",
		"checkpoint_step": picked,
		"best_step": best_step,
		"l2_lambda": lam,
		"train_curve": train_curve,
		"val_curve": val_curve,
		"picked_val_loss": picked_val,
		"best_val_loss": best_val,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 3.6: CLIP Multimodal Symmetric Contrastive Alignment Matrix
# ==============================================================================
static func eval_chapter_3_6_clip_alignment(
	temperature: float = 0.25,
	pair_order: Array = [0, 1, 2, 3]
) -> Dictionary:
	var tau := clampf(temperature, 0.05, 2.0)
	var labels: Array[String] = ["雾中拱桥", "海岸灯塔", "银叶古树", "晴岚帆船"]
	# Unit-normalized 4D multimodal embeddings
	var img_embs: Array = [
		[0.95, 0.22, 0.16, 0.14],
		[0.18, 0.96, 0.15, 0.14],
		[0.14, 0.16, 0.96, 0.18],
		[0.16, 0.18, 0.14, 0.96],
	]
	var txt_embs: Array = [
		[0.93, 0.26, 0.18, 0.17],
		[0.20, 0.94, 0.19, 0.18],
		[0.18, 0.17, 0.95, 0.19],
		[0.19, 0.20, 0.16, 0.94],
	]
	var n := 4
	var order: Array[int] = [0, 1, 2, 3]
	if pair_order.size() == 4:
		for i in range(4):
			order[i] = clampi(int(pair_order[i]), 0, 3)

	var sim_matrix: Array = []
	var prob_i2t: Array = []
	var loss_i2t := 0.0
	var top1_hits := 0
	var diag_mean := 0.0
	var off_diag_mean := 0.0

	for i in range(n):
		var iv: Array = img_embs[i] as Array
		var sim_row: Array[float] = []
		var logits: Array[float] = []
		var best_j := 0
		var best_s := -INF
		for j in range(n):
			var tv: Array = txt_embs[order[j]] as Array
			var s := 0.0
			for d in range(4):
				s += float(iv[d]) * float(tv[d])
			sim_row.append(s)
			logits.append(s / tau)
			if s > best_s:
				best_s = s
				best_j = j
			if i == j:
				diag_mean += s / float(n)
			else:
				off_diag_mean += s / float(n * (n - 1))
		sim_matrix.append(sim_row)
		var probs := _softmax(logits)
		prob_i2t.append(probs)
		loss_i2t -= log(maxf(1e-12, probs[i])) / float(n)
		if best_j == i and order[best_j] == i:
			top1_hits += 1

	var loss_t2i := 0.0
	for j in range(n):
		var col_logits: Array[float] = []
		for i in range(n):
			col_logits.append(float((sim_matrix[i] as Array)[j]) / tau)
		var probs := _softmax(col_logits)
		loss_t2i -= log(maxf(1e-12, probs[j])) / float(n)

	var sym_loss := 0.5 * (loss_i2t + loss_t2i)
	var retrieval_acc := float(top1_hits) / float(n)
	var margin := diag_mean - off_diag_mean
	var passed := retrieval_acc >= 0.99 and margin >= 0.50 and sym_loss <= 0.65

	var fb := "对称对比损失 %.3f，正配对对角相似度 %.2f vs 负配对 %.2f，零样本检索 Top-1 准确率 %.0f%%。" % [
		sym_loss, diag_mean, off_diag_mean, retrieval_acc * 100.0
	]
	if not passed:
		fb = "存在图文错配或温度 τ=%.2f 过平（对角均值 %.2f，检索 %.0f%%），请校正图文配对并保持清晰温度。" % [
			tau, diag_mean, retrieval_acc * 100.0
		]

	return {
		"chapter_id": "3.6",
		"labels": labels,
		"temperature": tau,
		"pair_order": order,
		"similarity_matrix": sim_matrix,
		"prob_i2t": prob_i2t,
		"loss_i2t": loss_i2t,
		"loss_t2i": loss_t2i,
		"symmetric_infonce_loss": sym_loss,
		"diag_similarity_mean": diag_mean,
		"off_diag_similarity_mean": off_diag_mean,
		"retrieval_accuracy": retrieval_acc,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 3.7: Continual Learning — EWC / Replay / Freeze Catastrophic Forgetting
# ==============================================================================
static func eval_chapter_3_7_continual(
	strategy: String = "ewc",
	ewc_lambda: float = 1.8,
	replay_ratio: float = 0.35
) -> Dictionary:
	var strat := strategy if strategy in ["naive", "freeze", "replay", "ewc"] else "ewc"
	var lam := clampf(ewc_lambda, 0.0, 10.0)
	var rep := clampf(replay_ratio, 0.0, 1.0)

	# Task A & Task B on a shared 3-parameter classifier w = [w_shared, w_A, w_B]
	# Pretrained on Task A -> w_star_A = [1.0, 1.2, 0.0] with Fisher importance F_A = [1.5, 2.2, 0.1]
	# Task A data requires w0 + w1 > 0 for +1; Task B data shifts w0 slightly & needs w2 > 0
	var task_a: Array = [
		{"x": [0.9, 1.0, 0.0], "y": 1.0},
		{"x": [-0.9, -1.0, 0.0], "y": -1.0},
		{"x": [0.4, 1.1, 0.2], "y": 1.0},
		{"x": [-0.4, -1.1, -0.2], "y": -1.0},
		{"x": [0.8, 0.6, -0.3], "y": 1.0},
		{"x": [-0.8, -0.6, 0.3], "y": -1.0},
	]
	var task_b: Array = [
		{"x": [-0.7, -0.9, 1.1], "y": 1.0},
		{"x": [0.7, 0.9, -1.1], "y": -1.0},
		{"x": [-0.5, -0.8, 1.0], "y": 1.0},
		{"x": [0.5, 0.8, -1.0], "y": -1.0},
		{"x": [-0.2, -0.6, 1.2], "y": 1.0},
		{"x": [0.2, 0.6, -1.2], "y": -1.0},
	]

	var eval_acc := func(w: Array, ds: Array) -> float:
		var hits := 0
		for row_v in ds:
			var row: Dictionary = row_v as Dictionary
			var x: Array = row["x"] as Array
			var sc := float(w[0]) * float(x[0]) + float(w[1]) * float(x[1]) + float(w[2]) * float(x[2])
			var pred := 1.0 if sc >= 0.0 else -1.0
			if pred == float(row["y"]):
				hits += 1
		return float(hits) / float(ds.size())

	var w_star: Array[float] = [0.95, 1.15, 0.0]
	var fisher: Array[float] = [1.4, 2.4, 0.1]
	var w: Array[float] = w_star.duplicate()

	var acc_a_before: float = float(eval_acc.call(w, task_a))
	var acc_b_before: float = float(eval_acc.call(w, task_b))
	var curve_a: Array[float] = [acc_a_before]
	var curve_b: Array[float] = [acc_b_before]

	var lr := 0.22
	var steps := 18
	for _step in range(steps):
		var grad: Array[float] = [0.0, 0.0, 0.0]
		# Gradient on Task B
		for row_v in task_b:
			var row: Dictionary = row_v as Dictionary
			var x: Array = row["x"] as Array
			var sc := w[0] * float(x[0]) + w[1] * float(x[1]) + w[2] * float(x[2])
			var err := 2.0 * (sc - float(row["y"])) / float(task_b.size())
			for k in range(3):
				grad[k] += err * float(x[k])

		# Strategy-specific intervention
		if strat == "replay" and rep > 0.0:
			for row_v in task_a:
				var row: Dictionary = row_v as Dictionary
				var x: Array = row["x"] as Array
				var sc := w[0] * float(x[0]) + w[1] * float(x[1]) + w[2] * float(x[2])
				var err := 2.0 * rep * (sc - float(row["y"])) / float(task_a.size())
				for k in range(3):
					grad[k] += err * float(x[k])
		elif strat == "ewc":
			for k in range(3):
				grad[k] += lam * fisher[k] * (w[k] - w_star[k])

		for k in range(3):
			# Freeze strategy locks backbone dimensions 0 & 1, only updates dimension 2
			if strat == "freeze" and k < 2:
				continue
			w[k] -= lr * grad[k]

		curve_a.append(float(eval_acc.call(w, task_a)))
		curve_b.append(float(eval_acc.call(w, task_b)))

	var acc_a_after := curve_a[steps]
	var acc_b_after := curve_b[steps]
	var forgetting_delta := acc_a_before - acc_a_after
	var avg_acc := 0.5 * (acc_a_after + acc_b_after)
	var passed := acc_a_after >= 0.80 and acc_b_after >= 0.80 and forgetting_delta <= 0.20

	var fb: String
	if strat == "naive":
		fb = "直接续训引发灾难性遗忘：旧任务 A 准确率 %.0f%% → %.0f%%（遗忘 %.0f%%），新任务 B=%.0f%%。" % [
			acc_a_before * 100.0, acc_a_after * 100.0, forgetting_delta * 100.0, acc_b_after * 100.0
		]
	elif passed:
		fb = "策略「%s」成功兼顾新旧记忆：旧任务 A 保持 %.0f%%（遗忘仅 %.0f%%），新任务 B 达 %.0f%%！" % [
			strat.to_upper(), acc_a_after * 100.0, maxf(0.0, forgetting_delta) * 100.0, acc_b_after * 100.0
		]
	else:
		fb = "策略「%s」：旧任务 A=%.0f%%，新任务 B=%.0f%%，可适当调节 EWC 锚定系数 λ 或旧样本回放比例。" % [
			strat.to_upper(), acc_a_after * 100.0, acc_b_after * 100.0
		]

	return {
		"chapter_id": "3.7",
		"strategy": strat,
		"ewc_lambda": lam,
		"replay_ratio": rep,
		"acc_a_before": acc_a_before,
		"acc_a_after": acc_a_after,
		"acc_b_before": acc_b_before,
		"acc_b_after": acc_b_after,
		"forgetting_delta": forgetting_delta,
		"average_accuracy": avg_acc,
		"curve_a": curve_a,
		"curve_b": curve_b,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# Chapter 3.8: Gradient Explosion / Vanishing + Norm Clipping & Residual Bypass
# ==============================================================================
static func eval_chapter_3_8_grad_diagnostics(
	depth: int = 12,
	weight_scale: float = 1.35,
	clip_norm: float = 2.0,
	use_residual: bool = false
) -> Dictionary:
	var d := clampi(depth, 2, 24)
	var ws := clampf(weight_scale, 0.2, 2.5)
	var c_norm := clampf(clip_norm, 0.0, 20.0)

	# Reverse-order per-layer gradient magnitude from output layer down to input layer
	var layer_grads: Array[float] = []
	var cur := 1.0
	for _l in range(d):
		layer_grads.append(cur)
		# Residual connection adds identity Jacobian (+1.0) so gradient does not vanish exponentially
		var step_factor := (0.75 + 0.25 * ws) if use_residual else ws
		cur = minf(1e9, cur * step_factor)

	var raw_total_norm := 0.0
	for g in layer_grads:
		raw_total_norm += g * g
	raw_total_norm = sqrt(raw_total_norm)

	var clipped := c_norm > 0.0 and raw_total_norm > c_norm
	var clip_scale := (c_norm / raw_total_norm) if clipped else 1.0
	var clipped_total_norm := raw_total_norm * clip_scale
	var deepest_grad := layer_grads[d - 1]

	var diagnosis := "healthy"
	if deepest_grad < 1e-3:
		diagnosis = "vanishing"
	elif raw_total_norm > 20.0 and not clipped:
		diagnosis = "exploding"
	elif clipped:
		diagnosis = "clipped_stable"

	var passed := diagnosis == "healthy" or diagnosis == "clipped_stable"
	var fb: String
	match diagnosis:
		"vanishing":
			fb = "梯度消失！经过 %d 层连乘后底层梯度仅 %s，建议开启残差连接或使用 Kaiming/ReLU 初始化。" % [d, String.num_scientific(deepest_grad)]
		"exploding":
			fb = "梯度爆炸！%d 层总范数高达 %.1f 且未启用裁剪，参数更新会直接溢出 NaN！" % [d, raw_total_norm]
		"clipped_stable":
			fb = "梯度裁剪介入成功：总范数由 %.2f 安全封顶至 %.2f（缩放 %.3f），保留方向并阻止步幅失控。" % [raw_total_norm, clipped_total_norm, clip_scale]
		_:
			fb = "%d 层反向梯度流平稳（总范数 %.2f，底层梯度 %.3f），训练稳定。" % [d, raw_total_norm, deepest_grad]

	return {
		"chapter_id": "3.8",
		"depth": d,
		"weight_scale": ws,
		"clip_norm": c_norm,
		"use_residual": use_residual,
		"layer_grads": layer_grads,
		"deepest_grad": deepest_grad,
		"raw_total_norm": raw_total_norm,
		"clipped": clipped,
		"clip_scale": clip_scale,
		"clipped_total_norm": clipped_total_norm,
		"diagnosis": diagnosis,
		"passed": passed,
		"feedback": fb,
	}


# ==============================================================================
# THEATER-PORT · lessonExamples.ts parity kernels (appended, non-breaking)
# Ported from src/world/theater/lessonExamples.ts so the teaching-theater layer
# never re-implements a formula inside the UI/scene layer.
# ==============================================================================

## lessonExamples.ts CANYON_INITIAL_WEIGHT — starting |x| of the LR canyon ball.
const CANYON_INITIAL_WEIGHT := -2.2


## Direct 1:1 port of `canyonWeight(learningRate, step)` from lessonExamples.ts:
## x_s = x_0 · (1 − 2η)^s. Returns the signed distance from the valley floor.
static func canyon_weight(learning_rate: float, steps: int) -> float:
	return CANYON_INITIAL_WEIGHT * pow(1.0 - 2.0 * learning_rate, float(steps))


## Absolute distance travelled by the canyon ball after `steps` updates.
static func canyon_abs_weight(learning_rate: float, steps: int) -> float:
	return absf(canyon_weight(learning_rate, steps))


## Divergence ratio used by chapter 1.3 metric chips ("振幅 ↑ 1.16×").
## Values > 1 mean the oscillation grows every step (η > 1), < 1 means it decays.
static func canyon_amplitude_ratio(learning_rate: float) -> float:
	return absf(1.0 - 2.0 * learning_rate)


## Sample mean plus the *sample* standard deviation (n−1 denominator), matching
## `ABLATION_EXAMPLES` in lessonExamples.ts which uses Bessel correction.
static func sample_mean_stddev(values: Array) -> Dictionary:
	var n: int = values.size()
	if n == 0:
		return {"mean": 0.0, "standard_deviation": 0.0, "count": 0}
	var mean := 0.0
	for v in values:
		mean += float(v)
	mean /= float(n)
	var acc := 0.0
	for v in values:
		var d := float(v) - mean
		acc += d * d
	var variance: float = 0.0 if n < 2 else acc / float(n - 1)
	return {"mean": mean, "standard_deviation": sqrt(variance), "count": n}


## Percent-point delta between an ablation run and the baseline row.
static func ablation_delta_pct(examples: Array, index: int) -> float:
	if examples.is_empty() or index < 0 or index >= examples.size():
		return 0.0
	var baseline := float((examples[0] as Dictionary).get("mean", 0.0))
	return float((examples[index] as Dictionary).get("mean", 0.0)) - baseline
