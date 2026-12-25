class_name ForgettingTrial
extends RefCounted
## 灾难性遗忘试炼 + 训练诊断练习 —— 对应 Three.js 源：
##   src/train/forgettingTrial.ts（141 行，MNIST 数字 A/B 持续学习三阶段试炼：
##     pretrain-A → witness-B → intervene(freeze/replay/anchor/control)）
##   src/train/diagnosticPractice.ts（116 行，六种训练故障的诊断曲线对照练习）
##
## 与 Godot 现有 ChapterSimulations.eval_chapter_3_7_continual 的分工：后者是
## 3.7 章的自研 EWC/Replay/Freeze 合成任务模拟；本文件是 MNIST 真实数据上的
## 遗忘试炼会话状态机 + 诊断曲线内核，语义独立、互不替代。

const DIGITS_A: Array = [0, 1, 2, 3, 4]
const DIGITS_B: Array = [5, 6, 7, 8, 9]
const BATCH_SIZE := 48
const PRETRAIN_STEPS := 120
const PRETRAIN_RATE := 0.003
const CONTINUATION_RATE := 0.0015
const CONTINUATION_EPOCHS := 20


## ForgettingTrialSession —— 三阶段遗忘试炼会话（与源类逐方法对齐）。
## phase: 'pretrain-A' | 'witness-B' | 'intervene'
class ForgettingTrialSession:
	extends RefCounted

	var phase: String = "pretrain-A"
	var history: Array = [] # of {step, accA, accB, phase}
	var results: Array = [] # of ForgettingReport
	var trainer: MnistPipeline.MnistTrainer
	var train_a: Dictionary
	var train_b: Dictionary
	var steps_per_epoch: int
	var seed: int = 42
	var base: Array = [] # snapshot weights
	var base_accuracy := 0.0
	var first_b := 0.0
	var count := 0
	var strategy: String = "control"
	var lambda := 0.0

	## hidden：平台追加的可选网络宽度（默认 0 = 源码缺省 128），供测试/低配设备缩小网络。
	func _init(data: Dictionary, p_seed: int = 42, hidden: int = 0) -> void:
		seed = p_seed
		train_a = MnistPipeline.filter_digits(data["train"], DIGITS_A)
		train_b = MnistPipeline.filter_digits(data["train"], DIGITS_B)
		steps_per_epoch = int(ceil(float(train_b["count"]) / float(BATCH_SIZE)))
		var options := {
			"train_override": train_a,
			"test_splits": [
				{"name": "A", "split": MnistPipeline.filter_digits(data["test"], DIGITS_A)},
				{"name": "B", "split": MnistPipeline.filter_digits(data["test"], DIGITS_B)},
			],
			"seed": seed, "lr": PRETRAIN_RATE, "batch": BATCH_SIZE, "categorical_loss": true,
		}
		if hidden > 0:
			options["hidden"] = hidden
		trainer = MnistPipeline.MnistTrainer.new(data, options)
		_sample()

	func limit() -> int:
		return PRETRAIN_STEPS if phase == "pretrain-A" else steps_per_epoch * CONTINUATION_EPOCHS

	func progress() -> float:
		return float(count) / float(limit())

	func done() -> bool:
		return count >= limit()

	func advance(max_steps: int = 4) -> void:
		var end := mini(limit(), count + max_steps)
		while count < end:
			trainer.train_batch()
			count += 1
			var interval := 20 if phase == "pretrain-A" else steps_per_epoch
			if count % interval == 0 or done():
				_sample()
			if not done():
				continue
			if phase == "pretrain-A":
				base = trainer.snapshot()
				var point: Dictionary = history[history.size() - 1]
				first_b = float(point["accB"])
				base_accuracy = float(point["accA"])
			else:
				var rep: Variant = report()
				if rep != null:
					results.append(rep)

	func start_witness() -> void:
		if phase != "pretrain-A" or not done() or base.is_empty():
			return
		trainer.set_train_split(train_b)
		phase = "witness-B"
		_prepare_continuation()

	func start_strategy(p_strategy: String, p_lambda: float = 0.3) -> void:
		if phase == "pretrain-A" or not done() or base.is_empty():
			return
		phase = "intervene"
		strategy = p_strategy
		lambda = clampf(p_lambda, 0.0, 1.0) if p_strategy == "anchor" else 0.0
		_prepare_continuation()
		if p_strategy == "freeze":
			trainer.set_frozen_layers(1)
		if p_strategy == "replay":
			trainer.set_replay_split(train_a, 0.2)
		if p_strategy == "anchor":
			trainer.set_anchor(base, lambda)

	func report() -> Variant:
		if phase == "pretrain-A" or not done():
			return null
		var point: Dictionary = history[history.size() - 1]
		return {
			"strategy": strategy,
			"lambda": lambda,
			"accBefore": base_accuracy,
			"accAfter": float(point["accA"]),
			"accB": float(point["accB"]),
			"delta": base_accuracy - float(point["accA"]),
		}

	func _prepare_continuation() -> void:
		trainer.set_anchor([], 0.0)
		trainer.set_replay(PackedFloat64Array(), [], 0.0)
		trainer.set_frozen_layers(0)
		trainer.set_learning_rate(CONTINUATION_RATE)
		trainer.restore_weights(base)
		trainer.set_seed(seed ^ 0x6d2b79f5)
		count = 0
		var previous_strategy := -1
		for index in history.size():
			if str((history[index] as Dictionary)["phase"]) == "intervene":
				previous_strategy = index
				break
		if previous_strategy >= 0:
			history = history.slice(0, previous_strategy)
		history.append({"step": 0, "accA": base_accuracy, "accB": first_b, "phase": phase})

	func _sample() -> void:
		var all := trainer.evaluate_all()
		var a: Dictionary = all[0]
		var b: Dictionary = all[1]
		history.append({"step": count, "accA": a["acc"], "accB": b["acc"], "phase": phase})


# ==============================================================================
# diagnosticPractice.ts —— 六种训练故障的诊断曲线
# ==============================================================================

const DIAGNOSES: Array = [
	{"id": "rate", "name": "学习率造成发散", "remedy": "降低学习率"},
	{"id": "overfit", "name": "训练与验证分叉", "remedy": "约束高阶特征"},
	{"id": "underfit", "name": "训练与验证共同停滞", "remedy": "加入平方特征"},
	{"id": "scaled-batch", "name": "批量扩大后步长缩放过头", "remedy": "保留大批量并减小学习率"},
	{"id": "leak", "name": "验证集泄漏", "remedy": "按来源重做验证切分"},
	{"id": "vanish", "name": "前层梯度消失", "remedy": "缩短梯度经过的层数"},
]


## JS Number 字符串化（整数无小数点）。
static func _num(value: float) -> String:
	if value == floor(value) and absf(value) < 9.0e15:
		return str(int(value))
	return str(value)


## JS toFixed(3)。
static func _to_fixed3(value: float) -> String:
	return "%.3f" % value


## JS toExponential(2)：尾数 [1,10) 保留 2 位小数，指数带符号。
static func _to_exponential(value: float) -> String:
	if value == 0.0:
		return "0.00e+0"
	var sign := ""
	var v := value
	if v < 0.0:
		sign = "-"
		v = -v
	var exp10 := int(floor(log(v) / log(10.0)))
	var mant := v / pow(10.0, float(exp10))
	if mant >= 10.0:
		exp10 += 1
		mant /= 10.0
	elif mant < 1.0:
		exp10 -= 1
		mant *= 10.0
	var mant_str := "%.2f" % mant
	if mant_str.begins_with("10.00"):
		mant = v / pow(10.0, float(exp10 + 1))
		exp10 += 1
		mant_str = "%.2f" % mant
	var exp_sign := "+" if exp10 >= 0 else "-"
	# JS toExponential(2)：尾数 2 位小数 + 字面 'e' + 显式符号 + 不补零指数（3.68e-9）
	return "%s%se%s%d" % [sign, mant_str, exp_sign, absi(exp10)]


## 二次损失：学习率发散 / 大批量步长缩放（shard 均值梯度）。
static func _quadratic(rate: float, scaled: bool) -> Dictionary:
	var parameter := 1.6
	var train: Array = []
	var validation: Array = []
	var shard: Array = []
	if scaled:
		for index in 64:
			shard.push_back((float(index % 8) - 3.5) * 0.045)
	else:
		shard.push_back(0.0)
	for i in 24:
		var train_loss := 0.0
		var grad_sum := 0.0
		for label_v in shard:
			var label := float(label_v)
			train_loss += 0.5 * (parameter - label) * (parameter - label)
			grad_sum += parameter - label
		train.push_back(train_loss / float(shard.size()))
		validation.push_back(0.5 * (parameter - 0.04) * (parameter - 0.04))
		var mean_gradient := grad_sum / float(shard.size())
		parameter -= mean_gradient * rate
	var evidence := "批量从 8 增到 64，梯度取均值，当前学习率 %s。步长随批量盲目放大时，变化来自步长。" % _num(rate) if scaled \
		else "本轮学习率 %s，损失的曲率为 1。" % _num(rate)
	return {"train": train, "validation": validation, "title": "二次损失", "evidence": evidence}


## 过拟合：12 个带噪训练点 vs 100 个干净验证点，12 基函数梯度下降（可约束 k>0）。
static func _overfit(restrict: bool) -> Dictionary:
	var random := AppliedExperiments.Lcg.new(87)
	var train: Array = []
	for i in 12:
		var x := (float(i) + 0.5) / 12.0
		train.push_back({"x": x, "y": sin(x * 6.28) + (random.next() - 0.5) * 1.2})
	var validation: Array = []
	for i in 100:
		var x := (float(i) + 0.13) / 100.0
		validation.push_back({"x": x, "y": sin(x * 6.28)})
	var weights := PackedFloat64Array()
	weights.resize(12)
	var predict := func(x: float) -> float:
		var sum := 0.0
		for k in 12:
			sum += float(weights[k]) * sin(6.28 * x * float(k + 1))
		return sum
	var mse := func(samples: Array) -> float:
		var sum := 0.0
		for row_v in samples:
			var row: Dictionary = row_v
			var d: float = predict.call(float(row["x"])) - float(row["y"])
			sum += d * d
		return sum / float(samples.size())
	var train_readings: Array = []
	var val_readings: Array = []
	for step in 90:
		for row_v in train:
			var row: Dictionary = row_v
			var x := float(row["x"])
			var residual: float = predict.call(x) - float(row["y"])
			for k in 12:
				var basis := sin(6.28 * x * float(k + 1))
				var penalty := 0.9 * float(weights[k]) if (restrict and k > 0) else 0.0
				weights[k] = float(weights[k]) - 0.012 * (residual * basis + penalty)
		if step % 4 == 0:
			train_readings.push_back(mse.call(train))
			val_readings.push_back(mse.call(validation))
	return {
		"train": train_readings, "validation": val_readings,
		"title": "小样本周期模型均方误差",
		"evidence": "训练水位带噪声，独立验证水位无噪声。检查两条曲线的走势。",
	}


## 验证集泄漏：重复记录 + 来源捷径特征（hint），fixed=按来源重切验证集。
static func _leakage(fixed: bool) -> Dictionary:
	var rng := AppliedExperiments.Lcg.new(42)
	var points := func(repeated: bool) -> Array:
		var out: Array = []
		for i in 160:
			var y := i % 2
			var x := (float(2 * y) - 1.0) * 0.38 + (rng.next() - 0.5) * 1.5
			var hint := float(2 * y - 1) if repeated else rng.next() * 2.0 - 1.0
			out.append({"x": x, "hint": hint, "y": y})
		return out
	var train: Array = points.call(true)
	var duplicate_sources: Array = train.slice(20, 100)
	var new_sources: Array = points.call(false)
	# GDScript lambda 按值捕获局部变量——real/shortcut 放进数组（引用语义）
	# 才能让 estimate/loss 闭包看到更新后的权重。
	var params := [0.0, 0.0] # [real, shortcut]
	var estimate := func(x: float, hint: float) -> float:
		return 1.0 / (1.0 + exp(-(float(params[0]) * x + float(params[1]) * hint)))
	var loss := func(group: Array) -> float:
		var sum := 0.0
		for row_v in group:
			var row: Dictionary = row_v
			var score: float = estimate.call(float(row["x"]), float(row["hint"]))
			var target := float(row["y"])
			var p: float = score if target != 0.0 else 1.0 - score
			sum += -log(maxf(1e-8, p))
		return sum / float(group.size())
	var train_readings: Array = []
	var val_readings: Array = []
	for i in 24:
		for row_v in train:
			var row: Dictionary = row_v
			var error: float = 0.02 * (estimate.call(float(row["x"]), float(row["hint"])) - float(row["y"]))
			params[0] = float(params[0]) - error * float(row["x"])
			params[1] = float(params[1]) - error * float(row["hint"])
		train_readings.push_back(loss.call(train))
		val_readings.push_back(loss.call(new_sources if fixed else duplicate_sources))
	return {
		"train": train_readings, "validation": val_readings,
		"title": "验证交叉熵",
		"evidence": "旧切分含重复训练记录和来源捷径。独立来源评估损失为 %s，重划分不会改变已训练的权重。" % _to_fixed3(loss.call(new_sources)),
	}


## 欠拟合 / 梯度消失：circle 数据 + 平方特征（或原始特征），浅层 vs 10 层 sigmoid。
static func _shadowed_network(kind: String, fixed: bool) -> Dictionary:
	var simple := kind == "underfit"
	var hidden: Array = []
	if not simple:
		for i in (1 if fixed else 10):
			hidden.push_back(6)
	var config := {
		"dataset": "circle", "noise": 0.08, "lr": 0.15, "regRate": 0.0, "batch": 20, "seed": 71,
		"activation": "tanh" if simple else "sigmoid",
		"hidden": hidden,
		# TS 源码：!simple || fixed ? ['x1sq','x2sq'] : ['x1','x2']
		"features": ["x1sq", "x2sq"] if (not simple or fixed) else ["x1", "x2"],
	}
	var model := NnTrainer.TransparencyTrainer.new(config)
	var train_readings: Array = []
	var val_readings: Array = []
	var gradient := 0.0
	var steps := 120 if simple else 240
	for step in range(0, steps + 1):
		if step % 5 == 0:
			train_readings.push_back(model.evaluate_train()["loss"])
			val_readings.push_back(model.evaluate_val()["loss"])
		if step == steps:
			break
		var output := model.train_step()
		if step == 0:
			var layers: Array = (output["gradients"] as Dictionary)["layers"]
			if not layers.is_empty():
				gradient = float((layers[0] as Dictionary).get("gradDataRatio", 0.0))
	var evidence := "圆环标签依赖到圆心的距离，与原始坐标的线性组合存在表达差异。" if simple \
		else "%d 层 sigmoid 隐藏层，第一层初次更新的梯度／权重量级为 %s。对照组使用同一批平方坐标特征。" % [hidden.size(), _to_exponential(gradient)]
	return {"train": train_readings, "validation": val_readings, "title": "训练与验证平方损失", "evidence": evidence}


## 诊断入口：kind ∈ DIAGNOSES.id；treat=false 病征曲线 / true 对照曲线。
static func diagnose_training(kind: String, treat: bool) -> Dictionary:
	if kind == "rate":
		return _quadratic(0.35 if treat else 2.4, false)
	if kind == "scaled-batch":
		return _quadratic(0.52 if treat else 2.08, true)
	if kind == "overfit":
		return _overfit(treat)
	if kind == "leak":
		return _leakage(treat)
	return _shadowed_network(kind, treat)