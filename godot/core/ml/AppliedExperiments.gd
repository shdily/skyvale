class_name AppliedExperiments
extends RefCounted
## 应用实验内核 —— 对应 Three.js 源 src/train/appliedExperiments.ts（155 行）。
## AppliedPractice 章节的四个真实算术实验：
##   · boxIoU / evaluateDetection —— 检测框 IoU 与 AP（降序置信度、每标签至多匹配一次、
##     包络插值 AP）；
##   · seededRandom —— LCG 确定性随机源（imul×1664525 + 1013904223，>>>0）；
##   · fitTide —— 潮汐序列自回归线性模型（90 epoch SGD，窗口外推 MAE）；
##   · compareModels —— 线性 vs 决策树 vs 小网络 三模型同数据对比
##     （table/images/curved 三种数据口径；images 为 10 万样本大数定律口径）。
##
## 与 Godot 现有内核的分工：ChapterSimulations 2.4/2.5/2.6 是港口语境的自研变体
## （固定数据集 + 教学判定），本文件是 AppliedPractice 的忠实移植（含 seededRandom
## 确定性流），两者数值独立、互不替代。

# ==============================================================================
# boxIoU / evaluateDetection
# ==============================================================================

## Box = {x, y, w, h}
static func box_iou(a: Dictionary, b: Dictionary) -> float:
	var width := maxf(0.0, minf(float(a["x"]) + float(a["w"]), float(b["x"]) + float(b["w"])) - maxf(float(a["x"]), float(b["x"])))
	var height := maxf(0.0, minf(float(a["y"]) + float(a["h"]), float(b["y"]) + float(b["h"])) - maxf(float(a["y"]), float(b["y"])))
	var intersection := width * height
	var union := float(a["w"]) * float(a["h"]) + float(b["w"]) * float(b["h"]) - intersection
	return intersection / union if union > 0.0 else 0.0


## 预测按置信度降序；每个真值标签至多匹配一次。返回 {tp, fp, fn, ap}。
static func evaluate_detection(predictions: Array, truth: Array, threshold: float) -> Dictionary:
	var used: Dictionary = {}
	var precision: Array = []
	var recall: Array = []
	for index in predictions.size():
		var prediction: Dictionary = predictions[index]
		var match_label := -1
		var maximum := threshold
		for label in truth.size():
			var actual: Dictionary = truth[label]
			var overlap := box_iou(prediction, actual)
			if not used.has(label) and overlap >= maximum:
				maximum = overlap
				match_label = label
		if match_label >= 0:
			used[match_label] = true
		precision.push_back(float(used.size()) / float(index + 1))
		recall.push_back(float(used.size()) / float(truth.size()))
	var envelope := 0.0
	var ap := 0.0
	for index in range(precision.size() - 1, -1, -1):
		envelope = maxf(envelope, float(precision[index]))
		var prev_recall := 0.0 if index == 0 else float(recall[index - 1])
		ap += envelope * (float(recall[index]) - prev_recall)
	return {
		"tp": used.size(),
		"fp": predictions.size() - used.size(),
		"fn": truth.size() - used.size(),
		"ap": ap,
	}


# ==============================================================================
# seededRandom —— LCG（与 mnistAugmentation 同款算法，源出 appliedExperiments.ts）
# ==============================================================================

class Lcg:
	extends RefCounted
	var _seed: int

	func _init(start: int = 42) -> void:
		_seed = start & 0xFFFFFFFF

	func next() -> float:
		_seed = (_imul(_seed, 1664525) + 1013904223) & 0xFFFFFFFF
		return float(_seed) / 4294967296.0

	static func _imul(x: int, y: int) -> int:
		var r := ((x & 0xFFFFFFFF) * (y & 0xFFFFFFFF)) & 0xFFFFFFFF
		if r & 0x80000000:
			r -= 0x100000000
		return int(r & 0xFFFFFFFF)


## 便捷入口（与 TS `seededRandom(start = 42)` 一致）。
static func seeded_random(start: int = 42) -> Lcg:
	return Lcg.new(start)


# ==============================================================================
# fitTide —— 潮汐自回归预测
# ==============================================================================

## 窗口线性模型 predict(t) = w0 + Σ w_lag·signal[t−lag]；90 epoch、lr=0.024/√window。
## 训练区间 [window, 260)，外推 260..359 报 MAE。
static func fit_tide(window: int) -> Dictionary:
	var random := Lcg.new(42)
	var series: Array = []
	for step in 360:
		var s := float(step)
		var v := 0.92 * sin(s / 5.4) + 0.28 * sin(s / 2.7 + 0.13) + (random.next() - 0.5) * 0.3
		if step > 284:
			v += 0.55
		series.push_back(v)
	var train_end := 260
	var weights := PackedFloat64Array()
	weights.resize(window + 1)
	var predict := func(time: int) -> float:
		var value := float(weights[0])
		for lag in range(1, window + 1):
			value += float(weights[lag]) * series[time - lag]
		return value
	for epoch in 90:
		for time in range(window, train_end):
			var shift: float = (predict.call(time) - series[time]) * 0.024 / sqrt(float(window))
			weights[0] = float(weights[0]) - shift
			for lag in range(1, window + 1):
				weights[lag] = float(weights[lag]) - shift * series[time - lag]
	var observed: Array = []
	for i in range(train_end, 360):
		observed.push_back(series[i])
	var predicted: Array = []
	for index in observed.size():
		predicted.push_back(predict.call(train_end + index))
	var mae := 0.0
	for index in observed.size():
		mae += absf(float(observed[index]) - float(predicted[index]))
	mae /= float(observed.size())
	return {"observed": observed, "predicted": predicted, "mae": mae}


# ==============================================================================
# compareModels —— 线性 vs 树 vs 网络
# ==============================================================================

## samples：x/y 为 Float32 口径（与源码 Float32Array 一致，存取经 float32 舍入）。
static func _samples(kind: String, number: int, random: Lcg) -> Dictionary:
	var x := PackedFloat32Array()
	x.resize(number)
	var y := PackedFloat32Array()
	y.resize(number)
	var labels: Array = []
	labels.resize(number)
	for i in number:
		x[i] = random.next() * 2.0 - 1.0
		y[i] = random.next() * 2.0 - 1.0
		if kind == "images":
			# 微型生成图的空间特征：竖/横笔画占位。
			var vertical: Array = [0.0, 0.0, 0.0, 0.0]
			var horizontal: Array = [0.0, 0.0, 0.0, 0.0]
			var is_vertical := random.next() > 0.5
			var column := int(floor(random.next() * 4.0))
			var row := int(floor(random.next() * 4.0))
			for cell in 16:
				var is_stroke := (cell % 4 == column) if is_vertical else (int(floor(float(cell) / 4.0)) == row)
				var value := (0.76 if is_stroke else 0.0) + random.next() * 0.2
				vertical[cell % 4] = float(vertical[cell % 4]) + value
				horizontal[int(floor(float(cell) / 4.0))] = float(horizontal[int(floor(float(cell) / 4.0))]) + value
			x[i] = _max4(vertical) / 4.0
			y[i] = _max4(horizontal) / 4.0
			labels[i] = 1 if is_vertical else 0
		else:
			var xf := float(x[i])
			var yf := float(y[i])
			if kind == "table":
				labels[i] = 1 if (xf > -0.2 and yf < 0.35) else 0
			else:
				labels[i] = 1 if (xf * xf + yf * yf < 0.48) else 0
	return {"x": x, "y": y, "labels": labels}


static func _max4(values: Array) -> float:
	var m := -INF
	for v in values:
		m = maxf(m, float(v))
	return m


## 决策树以嵌套字典表示：{"leaf": v} 或 {"axis": a, "boundary": b, "left": n, "right": n}。
static func _fit_tree(train: Dictionary, indices: Array, depth: int) -> Dictionary:
	var labels: Array = train["labels"]
	var total := 0
	for index_v in indices:
		total += int(labels[int(index_v)])
	var leaf := float(total) / float(indices.size())
	if depth == 0 or indices.size() < 6 or leaf == 0.0 or leaf == 1.0:
		return {"leaf": leaf}
	var axes: Array = [train["x"], train["y"]]
	var best := {"axis": 0, "boundary": 0.0, "score": _gini(indices.size(), total)}
	for axis in 2:
		var values = axes[axis]
		var cut := -0.875
		while cut < 1.0:
			var left := 0
			var hits := 0
			for index_v in indices:
				var i := int(index_v)
				if float(values[i]) < cut:
					left += 1
					hits += int(labels[i])
			if left >= 3 and indices.size() - left >= 3:
				var score := float(_gini(left, hits)) + float(_gini(indices.size() - left, total - hits))
				if score < float(best["score"]) - 1e-8:
					best = {"axis": axis, "boundary": cut, "score": score}
			cut += 0.125
	if float(best["score"]) == float(_gini(indices.size(), total)):
		return {"leaf": leaf}
	var left_idx: Array = []
	var right_idx: Array = []
	for index_v in indices:
		var i := int(index_v)
		if float(axes[int(best["axis"])][i]) < float(best["boundary"]):
			left_idx.push_back(i)
		else:
			right_idx.push_back(i)
	return {
		"axis": int(best["axis"]),
		"boundary": float(best["boundary"]),
		"left": _fit_tree(train, left_idx, depth - 1),
		"right": _fit_tree(train, right_idx, depth - 1),
	}


static func _gini(count: int, hits: int) -> float:
	if count == 0:
		return 0.0
	return 2.0 * float(hits) * (1.0 - float(hits) / float(count))


static func _predict_tree(node: Dictionary, x: float, y: float) -> float:
	if node.has("leaf"):
		return float(node["leaf"])
	var coord := x if int(node["axis"]) == 0 else y
	var child: Dictionary = node["left"] if coord < float(node["boundary"]) else node["right"]
	return _predict_tree(child, x, y)


## kind ∈ {table, images, curved}。images 为 10 万样本口径（训练步数 = max(5000, count)）。
## 返回 {count, evaluationSize, linear, tree, network}（均为测试集准确率）。
static func compare_models(kind: String) -> Dictionary:
	var random := Lcg.new(42)
	var count := 100000 if kind == "images" else 100
	var train := _samples(kind, count, random)
	var test := _samples(kind, 500, random)
	var linear: Array = [0.0, 0.0, 0.0]
	var hidden: Array = []
	for i in 6:
		hidden.append([random.next() - 0.5, random.next() - 0.5, 0.0, random.next() - 0.5])
	var output_bias := 0.0
	var tx: PackedFloat32Array = test["x"]
	var ty: PackedFloat32Array = test["y"]
	var tlabels: Array = test["labels"]
	var evaluate := func(predict: Callable) -> float:
		var total := 0
		for i in tlabels.size():
			var p := float(predict.call(float(tx[i]), float(ty[i])))
			total += 1 if (1 if p >= 0.5 else 0) == int(tlabels[i]) else 0
		return float(total) / float(tlabels.size())
	var train_x: PackedFloat32Array = train["x"]
	var train_y: PackedFloat32Array = train["y"]
	var train_labels: Array = train["labels"]
	var steps := maxi(5000, count)
	for step in steps:
		var i := step if kind == "images" else int(floor(random.next() * float(count)))
		var x := float(train_x[i])
		var y := float(train_y[i])
		var label := float(train_labels[i])
		var e_linear := (_sigmoid(float(linear[0]) * x + float(linear[1]) * y + float(linear[2])) - label) * 0.08
		linear[0] = float(linear[0]) - e_linear * x
		linear[1] = float(linear[1]) - e_linear * y
		linear[2] = float(linear[2]) - e_linear
		var activations: Array = []
		for unit_v in hidden:
			var unit: Array = unit_v
			activations.append(tanh(float(unit[0]) * x + float(unit[1]) * y + float(unit[2])))
		var out_sum := 0.0
		for index in hidden.size():
			out_sum += float(activations[index]) * float((hidden[index] as Array)[3])
		var output := _sigmoid(output_bias + out_sum)
		var error := (output - label) * 0.07
		output_bias -= error
		for index in hidden.size():
			var unit: Array = hidden[index]
			var activation := float(activations[index])
			var delta := error * float(unit[3]) * (1.0 - activation * activation)
			unit[0] = float(unit[0]) - delta * x
			unit[1] = float(unit[1]) - delta * y
			unit[2] = float(unit[2]) - delta
			unit[3] = float(unit[3]) - error * activation
	var indices: Array = []
	for i in count:
		indices.push_back(i)
	var tree := _fit_tree(train, indices, 3)
	var lin_pred := func(xv: float, yv: float) -> float:
		return _sigmoid(float(linear[0]) * xv + float(linear[1]) * yv + float(linear[2]))
	var tree_pred := func(xv: float, yv: float) -> float:
		return _predict_tree(tree, xv, yv)
	var net_pred := func(xv: float, yv: float) -> float:
		var s := output_bias
		for unit_v in hidden:
			var unit: Array = unit_v
			s += tanh(float(unit[0]) * xv + float(unit[1]) * yv + float(unit[2])) * float(unit[3])
		return _sigmoid(s)
	return {
		"count": count,
		"evaluationSize": tlabels.size(),
		"linear": evaluate.call(lin_pred),
		"tree": evaluate.call(tree_pred),
		"network": evaluate.call(net_pred),
	}


static func _sigmoid(value: float) -> float:
	return 1.0 / (1.0 + exp(-value))