class_name MnistPipeline
extends RefCounted
## MNIST 手写数字识别训练管线 —— 对应 Three.js 源：
##   src/train/mnist.ts（70 行，MNIST-lite 数据：150/类训练 + 30/类测试，base64 uint8）
##   src/train/mnistAugmentation.ts（22 行，旋转+噪声增强，LCG seed=42 确定性）
##   src/train/mnistPracticeSpecs.ts（48 行，优化器/损失/消融/迁移/冻结运行规格）
##   src/train/mnistTrainer.ts（415 行，784→128(relu)→10(softmax) 手动训练循环）
##   src/train/mnistComparison.ts（92 行，多模型对比 + macroF1）
##   src/train/expertRouting.ts（38 行，数字分组 MoE 专家路由——依赖 mnistComparison，
##     故与 MNIST 管线同文件收编，而非 modernPractices 侧）
##
## 与 TFJS 原版的差异（均为平台适配，不改变算法语义）：
##  1. tf.Tensor/tf.Sequential → 手写矩阵前向/反向（PackedFloat64Array，float64）；
##     TFJS 为 float32 GPU/CPU kernel，逐位不可复现——本实现保证【算法与语义一致】：
##     相同的损失/优化器/采样/冻结/回放/锚定规则，行为级对拍（损失下降、准确率、
##     混淆矩阵、macroF1 精确值）而非逐位对拍；
##  2. heNormal/glorotNormal 初始化用移植的 splitmix32 RNG（同分布、确定性）；
##     TFJS 种子化初始化流不可移植（其 RNG 实现不同）；
##  3. Adam 采用标准偏差校正形式（beta1=0.9, beta2=0.999, eps=1e-8，
##     与 tf.train.adam 默认超参一致；TFJS epsilon 取 backend.epsilon()，float32 下
##     即使同公式也有 ulp 级差异）；momentum 与 tfjs 一致：acc=0.9*acc+g; w-=lr*acc；
##  4. IndexedDB checkpoint（save/load/hasCheckpoint/clearCheckpoint）为浏览器专属，
##     不移植；snapshot/restoreWeights 保留（遗忘试炼依赖）；
##  5. 数据文件：public/datasets/mnist-lite.json → res://data/mnist_lite.json（同一份数据）。

const DATA_PATH := "res://data/mnist_lite.json"

const MNIST_OPTIMIZERS: Array = [
	{"label": "SGD", "optimizer": "sgd"},
	{"label": "SGD + 动量", "optimizer": "momentum"},
	{"label": "Adam", "optimizer": "adam"},
	{"label": "AdamW", "optimizer": "adamw"},
]

const MNIST_LOSSES: Array = [
	{"label": "交叉熵", "loss": "cross-entropy"},
	{"label": "均方误差", "loss": "mse"},
	{"label": "绝对误差", "loss": "mae"},
]

const ABLATION_RATES: Array = [0.0004, 0.004, 0.025]
const ABLATION_BATCHES: Array = [12, 24, 48]

const TRANSFER_LABELS: Array = ["已预训练", "从随机初始化开始"]
const FREEZE_LABELS: Array = ["只更新分类头", "更新全部参数"]

const EXPERT_DIGITS: Array = [[0, 1, 2], [3, 4], [5, 6, 7], [8, 9]]

static var _mnist_cache: Dictionary = {}


## 9 格消融规格：LR × Batch 笛卡尔积（与源码 flatMap 顺序一致：外层 lr、内层 batch）。
static func mnist_ablation() -> Array:
	var out: Array = []
	for lr_v in ABLATION_RATES:
		for batch_v in ABLATION_BATCHES:
			out.append({"label": "LR %s · Batch %s" % [str(lr_v), str(batch_v)], "lr": lr_v, "batch": batch_v})
	return out


# ==============================================================================
# mnist.ts —— 数据加载 / filterDigits / imageToRgba
# ==============================================================================

## 加载 MNIST-lite（缓存；结构 {size, train:{count,labels,pixels}, test:{...}}，
## pixels 为 base64 uint8）。文件缺失时 push_error 并返回空 split。
static func load_mnist_lite() -> Dictionary:
	if not _mnist_cache.is_empty():
		return _mnist_cache
	if not FileAccess.file_exists(DATA_PATH):
		push_error("MNIST-lite 数据文件缺失：%s" % DATA_PATH)
		return {"size": 28, "train": _empty_split(), "test": _empty_split()}
	var fa := FileAccess.open(DATA_PATH, FileAccess.READ)
	var text := fa.get_as_text()
	fa.close()
	var parsed: Variant = JSON.parse_string(text)
	if not (parsed is Dictionary):
		push_error("MNIST-lite JSON 解析失败")
		return {"size": 28, "train": _empty_split(), "test": _empty_split()}
	var raw: Dictionary = parsed
	_mnist_cache = {
		"size": int(raw.get("size", 28)),
		"train": _decode_split(raw.get("train", {})),
		"test": _decode_split(raw.get("test", {})),
	}
	return _mnist_cache


static func _empty_split() -> Dictionary:
	return {"count": 0, "labels": [], "pixels": PackedByteArray()}


static func _decode_split(raw: Dictionary) -> Dictionary:
	var labels: Array = []
	for v_v in raw.get("labels", []):
		labels.append(int(v_v))
	var pixels: PackedByteArray = Marshalls.base64_to_raw(str(raw.get("pixels", "")))
	return {"count": int(raw.get("count", 0)), "labels": labels, "pixels": pixels}


## 按允许数字过滤 split（保持原顺序）。
static func filter_digits(split: Dictionary, allowed: Array) -> Dictionary:
	var digits: Dictionary = {}
	for a_v in allowed:
		digits[int(a_v)] = true
	var labels: Array = []
	for label_v in split["labels"]:
		if digits.has(int(label_v)):
			labels.append(int(label_v))
	var pixels := PackedByteArray()
	pixels.resize(labels.size() * 784)
	var source_pixels: PackedByteArray = split["pixels"]
	var target := 0
	for source in int(split["count"]):
		if not digits.has(int(split["labels"][source])):
			continue
		for b in range(784):
			pixels[target * 784 + b] = source_pixels[source * 784 + b]
		target += 1
	return {"count": labels.size(), "labels": labels, "pixels": pixels}


## 把一张 28×28 图复制为 RGBA 缓冲（canvas 友好；UI 渲染用）。
static func image_to_rgba(split: Dictionary, index: int, size: int = 28) -> PackedByteArray:
	var out := PackedByteArray()
	out.resize(size * size * 4)
	var source_pixels: PackedByteArray = split["pixels"]
	var base := index * 784
	for i in 784:
		var v := source_pixels[base + i]
		out[i * 4] = v
		out[i * 4 + 1] = v
		out[i * 4 + 2] = v
		out[i * 4 + 3] = 255
	return out


# ==============================================================================
# mnistAugmentation.ts —— augmentDigits（旋转 + 噪声，LCG 确定性）
# ==============================================================================

## JS Math.round：向 +∞ 取整（floor(x+0.5)），与 Godot round()（远离零）不同。
static func _js_round(x: float) -> int:
	return int(floor(x + 0.5))


## 数据增强：对 50% 的图做 ±angle 度旋转 + ±noise 灰度噪声。
## LCG：seed = (imul(seed,1664525)+1013904223)>>>0，初值 42，跨图持续消耗。
## target 非空时只增强其中数字。像素写回经 clamp[0,255] + 向零截断（Uint8Array 语义）。
static func augment_digits(source: Dictionary, angle: float, noise: float, target: Array = []) -> Dictionary:
	var pixels: PackedByteArray = (source["pixels"] as PackedByteArray).duplicate()
	var seed_state := 42
	var source_pixels: PackedByteArray = source["pixels"]
	var target_set: Dictionary = {}
	var use_target := not target.is_empty()
	for t_v in target:
		target_set[int(t_v)] = true
	for image in int(source["count"]):
		if use_target and not target_set.has(int(source["labels"][image])):
			continue
		# LCG next()
		seed_state = (_imul(seed_state, 1664525) + 1013904223) & 0xFFFFFFFF
		var r0 := float(seed_state) / 4294967296.0
		if r0 >= 0.5:
			continue
		seed_state = (_imul(seed_state, 1664525) + 1013904223) & 0xFFFFFFFF
		var r1 := float(seed_state) / 4294967296.0
		var radians := (r1 * 2.0 - 1.0) * angle * PI / 180.0
		var sin_a := sin(radians)
		var cos_a := cos(radians)
		var offset := image * 784
		for y in 28:
			for x in 28:
				var sx := _js_round(13.5 + float(x - 13.5) * cos_a - float(y - 13.5) * sin_a)
				var sy := _js_round(13.5 + float(x - 13.5) * sin_a + float(y - 13.5) * cos_a)
				var value: float
				if sx < 0 or sx > 27 or sy < 0 or sy > 27:
					value = 0.0
				else:
					value = float(source_pixels[offset + sy * 28 + sx])
				seed_state = (_imul(seed_state, 1664525) + 1013904223) & 0xFFFFFFFF
				var r2 := float(seed_state) / 4294967296.0
				var noisy := clampf(value + (r2 * 2.0 - 1.0) * noise, 0.0, 255.0)
				pixels[offset + y * 28 + x] = int(noisy) # 向零截断（noisy≥0，同 ToUint8）
	return {"count": source["count"], "labels": source["labels"], "pixels": pixels}


static func _imul(x: int, y: int) -> int:
	var r := ((x & 0xFFFFFFFF) * (y & 0xFFFFFFFF)) & 0xFFFFFFFF
	if r & 0x80000000:
		r -= 0x100000000
	return r


# ==============================================================================
# mnistPracticeSpecs.ts —— samplePerDigit / transferRuns / freezeRuns
# ==============================================================================

## 每数字取前 count 张（按原顺序扫描）。
static func sample_per_digit(split: Dictionary, count: int) -> Dictionary:
	var seen: Dictionary = {}
	for i in 10:
		seen[i] = 0
	var labels: Array = []
	var pixels := PackedByteArray()
	pixels.resize(count * 10 * 784)
	var source_pixels: PackedByteArray = split["pixels"]
	for index in int(split["count"]):
		var label := int(split["labels"][index])
		if int(seen[label]) >= count:
			continue
		seen[label] = int(seen[label]) + 1
		for b in range(784):
			pixels[labels.size() * 784 + b] = source_pixels[index * 784 + b]
		labels.push_back(label)
	var out := PackedByteArray()
	out.resize(labels.size() * 784)
	for b in out.size():
		out[b] = pixels[b]
	return {"count": labels.size(), "labels": labels, "pixels": out}


## 迁移学习对照：同一份「6/类 + 旋转18° + 噪声24」目标集上，
## 已预训练 vs 随机初始化。
static func transfer_runs(data: Dictionary) -> Array:
	var target := augment_digits(sample_per_digit(data["train"], 6), 18.0, 24.0)
	var validation := augment_digits(data["test"], 18.0, 24.0)
	var out: Array = []
	for index in TRANSFER_LABELS.size():
		var run := {
			"label": TRANSFER_LABELS[index],
			"trainOverride": target,
			"testOverride": validation,
		}
		if index == 0:
			run["pretrain"] = data["train"]
		out.append(run)
	return out


## 冻结对照：在已预训练权重上，只更新分类头 vs 更新全部。
static func freeze_runs(data: Dictionary) -> Array:
	var pretrained: Dictionary = transfer_runs(data)[0]
	var out: Array = []
	for index in FREEZE_LABELS.size():
		var run := pretrained.duplicate(true)
		run["label"] = FREEZE_LABELS[index]
		run["frozenLayers"] = 1 if index == 0 else 0
		out.append(run)
	return out


# ==============================================================================
# MnistTrainer 的确定性 RNG（mnistTrainer.ts setSeed 的 splitmix 变体，逐位模拟）
# ==============================================================================

class SplitMix32:
	extends RefCounted
	var _state: int

	func _init(seed: int) -> void:
		_state = seed & 0xFFFFFFFF

	func next() -> float:
		_state = (_state + 0x6d2b79f5) & 0xFFFFFFFF
		var s := _state
		var mixed := _imul_u32(s ^ (s >> 15), s | 1)
		var d := _imul_u32(mixed ^ (mixed >> 7), mixed | 61)
		mixed = mixed ^ ((mixed + d) & 0xFFFFFFFF)
		return float((mixed ^ (mixed >> 14)) & 0xFFFFFFFF) / 4294967296.0

	static func _imul_u32(x: int, y: int) -> int:
		return ((x & 0xFFFFFFFF) * (y & 0xFFFFFFFF)) & 0xFFFFFFFF


# ==============================================================================
# mnistTrainer.ts —— MnistTrainer：784 → hidden(relu) → 10(softmax) 手动训练循环
# ==============================================================================

class MnistTrainer:
	extends RefCounted

	var data: Dictionary
	var lr: float
	var batch: int
	var step: int = 0
	var hidden: int = 128
	var loss_kind: String = "legacy"
	var optimizer_kind: String = "adam"
	var weight_decay: float = 0.02
	var train_count: int = 0
	var frozen_layers: int = 0
	## 扁平权重：w1[hidden*784] b1[hidden] w2[10*hidden] b2[10]
	var w1: PackedFloat64Array
	var b1: PackedFloat64Array
	var w2: PackedFloat64Array
	var b2: PackedFloat64Array
	## 训练集（像素已 /255）与标签
	var xs: PackedFloat64Array
	var ys: Array = []
	## 测试集（可多个）：[{name, xs, labels}]
	var test_sets: Array = []
	## 锚定（EWC 风格 L2 漂移惩罚）与回放
	var anchor: Array = []
	var anchor_lambda: float = 0.0
	var replay_xs: PackedFloat64Array
	var replay_ys: Array = []
	var replay_count: int = 0
	var replay_ratio: float = 0.0
	var _rng: SplitMix32
	## 优化器状态（set_learning_rate 会整体重置——与源码重建 optimizer 一致）
	var _mom: Array = []
	var _m_adam: Array = []
	var _v_adam: Array = []
	var _adam_t: int = 0

	func _init(p_data: Dictionary, options: Dictionary) -> void:
		data = p_data
		lr = float(options.get("lr", 0.001))
		batch = int(options.get("batch", 16))
		var loss_opt: Variant = options.get("loss", null)
		if loss_opt != null:
			loss_kind = str(loss_opt)
		elif bool(options.get("categorical_loss", false)):
			loss_kind = "cross-entropy"
		else:
			loss_kind = "legacy"
		var opt_opt: Variant = options.get("optimizer", null)
		optimizer_kind = "adam" if opt_opt == null else str(opt_opt)
		var wd: Variant = options.get("weight_decay", null)
		weight_decay = 0.02 if wd == null else float(wd)
		hidden = 128 if options.get("hidden", null) == null else int(options.get("hidden"))

		var train: Dictionary = options.get("train_override", null) if options.get("train_override", null) != null else data["train"]
		var tests: Array
		if options.get("test_splits", null) != null:
			tests = options["test_splits"]
		else:
			tests = [{"name": "test", "split": data["test"]}]
		if int(train.get("count", 0)) == 0 or tests.is_empty():
			push_error("MNIST 训练集与测试集必须包含样本。")
			return
		for t_v in tests:
			if int((t_v as Dictionary)["split"].get("count", 0)) == 0:
				push_error("MNIST 训练集与测试集必须包含样本。")
				return
		train_count = int(train["count"])
		xs = _pixel_tensor(train)
		ys = train["labels"]
		test_sets = []
		for t_v in tests:
			var t: Dictionary = t_v
			test_sets.append({"name": str(t["name"]), "xs": _pixel_tensor(t["split"]), "labels": t["split"]["labels"]})

		var seed_v: Variant = options.get("seed", null)
		if seed_v != null:
			set_seed(int(seed_v))
		else:
			set_seed(Time.get_ticks_usec() & 0x7FFFFFFF)
		_build_initial_weights()
		_create_optimizer()

	func _build_initial_weights() -> void:
		w1 = PackedFloat64Array()
		w1.resize(hidden * 784)
		b1 = PackedFloat64Array()
		b1.resize(hidden)
		w2 = PackedFloat64Array()
		w2.resize(10 * hidden)
		b2 = PackedFloat64Array()
		b2.resize(10)
		# heNormal({seed})：std = sqrt(2/fan_in)；glorotNormal({seed+1})：std = sqrt(2/(fan_in+fan_out))。
		# bias 初始化与 tf.layers.dense 默认一致：全零。
		var rng1 := SplitMix32.new(_seed)
		var he_std := sqrt(2.0 / 784.0)
		for i in w1.size():
			w1[i] = _box_muller(rng1) * he_std
		var rng2 := SplitMix32.new(_seed + 1)
		var gl_std := sqrt(2.0 / float(hidden + 10))
		for i in w2.size():
			w2[i] = _box_muller(rng2) * gl_std

	var _seed: int = 0

	func _box_muller(rng: SplitMix32) -> float:
		var u := maxf(rng.next(), 1e-9)
		var v := rng.next()
		return sqrt(-2.0 * log(u)) * cos(2.0 * PI * v)

	func _pixel_tensor(split: Dictionary) -> PackedFloat64Array:
		var src: PackedByteArray = split["pixels"]
		var out := PackedFloat64Array()
		out.resize(int(split["count"]) * 784)
		for i in out.size():
			out[i] = float(src[i]) / 255.0
		return out

	func set_seed(seed: int) -> void:
		_seed = seed & 0xFFFFFFFF
		_rng = SplitMix32.new(_seed)

	func _create_optimizer() -> void:
		# 与源码一致：改学习率 = 重建 optimizer（动量/Adam 状态清零）。
		# 状态数组必须按各变量尺寸分配（tfjs 的 zeros_like 语义）。
		var sizes := [w1.size(), b1.size(), w2.size(), b2.size()]
		_mom = []
		_m_adam = []
		_v_adam = []
		for s in sizes:
			var mom := PackedFloat64Array()
			mom.resize(int(s))
			_mom.append(mom)
			var m := PackedFloat64Array()
			m.resize(int(s))
			_m_adam.append(m)
			var v := PackedFloat64Array()
			v.resize(int(s))
			_v_adam.append(v)
		_adam_t = 0

	func set_learning_rate(new_lr: float) -> void:
		lr = new_lr
		_create_optimizer()

	func set_batch(new_batch: int) -> void:
		batch = new_batch

	func set_frozen_layers(count: int) -> void:
		frozen_layers = count
		set_learning_rate(lr)

	func set_anchor(weights: Array, lambda: float = 0.0) -> void:
		if weights != null and not (weights as Array).is_empty() and lambda > 0.0:
			anchor = []
			for w_v in weights:
				anchor.append((w_v as PackedFloat64Array).duplicate())
			anchor_lambda = lambda
		else:
			anchor = []
			anchor_lambda = 0.0

	func set_replay(r_xs: PackedFloat64Array, r_ys: Array, ratio: float = 0.0) -> void:
		if r_xs != null and r_ys != null:
			var n := r_xs.size() / 784
			if n == 0 or n != r_ys.size():
				push_error("回放图片和标签必须一一对应。")
				replay_xs = PackedFloat64Array()
				replay_count = 0
				replay_ratio = 0.0
				return
		if r_xs != null and r_ys != null and ratio > 0.0:
			replay_xs = r_xs.duplicate()
			replay_ys = r_ys.duplicate()
			replay_count = r_xs.size() / 784
			replay_ratio = minf(1.0, ratio)
		else:
			replay_xs = PackedFloat64Array()
			replay_count = 0
			replay_ratio = 0.0

	func set_replay_split(split: Dictionary, ratio: float) -> void:
		if ratio <= 0.0:
			set_replay(PackedFloat64Array(), [], 0.0)
			return
		set_replay(_pixel_tensor(split), split["labels"], ratio)

	func set_train_split(split: Dictionary) -> void:
		if int(split.get("count", 0)) == 0:
			push_error("MNIST 训练集必须包含样本。")
			return
		xs = _pixel_tensor(split)
		ys = split["labels"]
		train_count = int(split["count"])

	# --- 前向 ------------------------------------------------------------------

	func _forward_row(x: PackedFloat64Array, base: int, cache: Dictionary) -> Array:
		# z1 = W1 x + b1 → relu → a1；z2 = W2 a1 + b2 → softmax → p
		var z1 := PackedFloat64Array()
		z1.resize(hidden)
		for o in hidden:
			var z := float(b1[o])
			var wbase := o * 784
			for i in 784:
				z += float(w1[wbase + i]) * float(x[base + i])
			z1[o] = z
		var a1 := PackedFloat64Array()
		a1.resize(hidden)
		for o in hidden:
			a1[o] = maxf(0.0, z1[o])
		var logits := PackedFloat64Array()
		logits.resize(10)
		for k in 10:
			var z2 := float(b2[k])
			var wbase2 := k * hidden
			for o in hidden:
				z2 += float(w2[wbase2 + o]) * float(a1[o])
			logits[k] = z2
		var max_logit := -INF
		for k in 10:
			max_logit = maxf(max_logit, float(logits[k]))
		var p := PackedFloat64Array()
		p.resize(10)
		var sum := 0.0
		for k in 10:
			p[k] = exp(float(logits[k]) - max_logit)
			sum += p[k]
		for k in 10:
			p[k] /= sum
		cache["z1"] = z1
		cache["a1"] = a1
		cache["p"] = p
		return p

	# --- 批采样（replay 混采，rng 消耗顺序与源码一致） --------------------------

	func _sample_batch(size: int) -> Dictionary:
		var current_indices: Array = []
		var replay_indices: Array = []
		for i in size:
			if replay_count > 0 and _rng.next() < replay_ratio:
				replay_indices.append(int(floor(_rng.next() * float(replay_count))))
			else:
				current_indices.append(int(floor(_rng.next() * float(train_count))))
		var xb := PackedFloat64Array()
		var yb: Array = []
		for idx_v in current_indices:
			var idx := int(idx_v)
			for b in range(784):
				xb.push_back(xs[idx * 784 + b])
			yb.append(ys[idx])
		if replay_count > 0:
			for idx_v in replay_indices:
				var ridx := int(idx_v)
				for b in range(784):
					xb.push_back(replay_xs[ridx * 784 + b])
				yb.append(replay_ys[ridx])
		return {"xb": xb, "yb": yb}

	# --- 损失 + 梯度 + 更新 ----------------------------------------------------

	func _loss_and_grads(xb: PackedFloat64Array, yb: Array) -> Dictionary:
		var n := yb.size()
		var caches: Array = []
		var dps: Array = [] # dL/dp per sample
		var base_loss := 0.0
		# 前向 + 按损失类型计算 dL/dp（每样本损失先累加，循环外统一归一）
		for s in n:
			var cache: Dictionary = {}
			var p := _forward_row(xb, s * 784, cache)
			caches.push_back(cache)
			var label := int(yb[s])
			var d := PackedFloat64Array()
			d.resize(10)
			match loss_kind:
				"cross-entropy":
					# -mean( Σ y·log(clip(p, 1e-7, 1)) )；clip 区梯度为 0
					for k in 10:
						var yk := 1.0 if k == label else 0.0
						var pk := float(p[k])
						if pk < 1e-7:
							d[k] = 0.0
						else:
							d[k] = -yk / pk
							base_loss += -yk * log(pk) / float(n)
				"mse":
					for k in 10:
						var yk2 := 1.0 if k == label else 0.0
						var diff := float(p[k]) - yk2
						d[k] = 2.0 * diff / 10.0
						base_loss += diff * diff / (float(n) * 10.0)
				"mae":
					for k in 10:
						var yk3 := 1.0 if k == label else 0.0
						var diff2 := float(p[k]) - yk3
						d[k] = (1.0 if diff2 > 0.0 else (-1.0 if diff2 < 0.0 else 0.0)) / 10.0
						base_loss += absf(diff2) / (float(n) * 10.0)
				_:
					# legacy：tf.losses.softmaxCrossEntropy(yb, probabilities) —— 对概率再做一次
					# softmax 后取 CE（源码原样保留的双重 softmax 语义）。
					var q := PackedFloat64Array()
					q.resize(10)
					var qmax := -INF
					for k in 10:
						qmax = maxf(qmax, float(p[k]))
					var qsum := 0.0
					for k in 10:
						q[k] = exp(float(p[k]) - qmax)
						qsum += q[k]
					for k in 10:
						q[k] /= qsum
					var l2 := 0.0
					var dq := PackedFloat64Array()
					dq.resize(10)
					for k in 10:
						var yk4 := 1.0 if k == label else 0.0
						dq[k] = -yk4 / (float(n) * q[k])
						l2 += -yk4 * log(q[k])
					# 链式：dq → dp（softmax q 的 Jacobian）→ dz2（softmax p 的 Jacobian）
					var dot_q := 0.0
					for k in 10:
						dot_q += float(q[k]) * dq[k]
					var dp := PackedFloat64Array()
					dp.resize(10)
					for k in 10:
						dp[k] = float(q[k]) * (dq[k] - dot_q)
					var dot_p := 0.0
					for k in 10:
						dot_p += float(p[k]) * dp[k]
					for k in 10:
						d[k] = float(p[k]) * (dp[k] - dot_p)
					base_loss += l2
					base_loss /= float(n)
			dps.push_back(d)

		# softmax Jacobian：dz2_j = p_j · (d_j − Σ_k p_k d_k)（legacy 已链到 dz2，跳过）
		var dz2s: Array = []
		if loss_kind != "legacy":
			for s in n:
				var p2: PackedFloat64Array = caches[s]["p"]
				var d2: PackedFloat64Array = dps[s]
				var dot := 0.0
				for k in 10:
					dot += float(p2[k]) * d2[k]
				var dz2 := PackedFloat64Array()
				dz2.resize(10)
				for k in 10:
					dz2[k] = float(p2[k]) * (d2[k] - dot)
				dz2s.push_back(dz2)
		else:
			dz2s = dps

		# 权重梯度
		var gw1 := PackedFloat64Array()
		gw1.resize(hidden * 784)
		var gb1 := PackedFloat64Array()
		gb1.resize(hidden)
		var gw2 := PackedFloat64Array()
		gw2.resize(10 * hidden)
		var gb2 := PackedFloat64Array()
		gb2.resize(10)
		for s in n:
			var xbase := s * 784
			var a1s: PackedFloat64Array = caches[s]["a1"]
			var dz2s_row: PackedFloat64Array = dz2s[s]
			for k in 10:
				var dz := float(dz2s_row[k])
				gb2[k] += dz
				var wbase := k * hidden
				for o in hidden:
					gw2[wbase + o] += dz * float(a1s[o])
			# da1 = W2ᵀ dz2；relu' = (z1 > 0)
			for o in hidden:
				var da := 0.0
				for k in 10:
					da += float(w2[k * hidden + o]) * float(dz2s_row[k])
				var dz1 := da if float(a1s[o]) > 0.0 else 0.0
				if dz1 == 0.0:
					continue
				gb1[o] += dz1
				var w1base := o * 784
				for i in 784:
					gw1[w1base + i] += dz1 * float(xb[xbase + i])

		# 锚定漂移惩罚：loss += λ·Σ(w−anchor)²，grad += 2λ(w−anchor)（全部权重）
		var drift := 0.0
		if not anchor.is_empty():
			for vi in 4:
				var cur: PackedFloat64Array = _var_at(vi)
				var anch: PackedFloat64Array = anchor[vi]
				var g: PackedFloat64Array = _grad_at(vi, gw1, gb1, gw2, gb2)
				for i in cur.size():
					var diff := float(cur[i]) - float(anch[i])
					drift += diff * diff
					g[i] += 2.0 * anchor_lambda * diff
			base_loss += anchor_lambda * drift

		return {"loss": base_loss, "grads": [gw1, gb1, gw2, gb2]}

	func _var_at(vi: int) -> PackedFloat64Array:
		match vi:
			0:
				return w1
			1:
				return b1
			2:
				return w2
			_:
				return b2

	func _grad_at(vi: int, gw1: PackedFloat64Array, gb1: PackedFloat64Array, gw2: PackedFloat64Array, gb2: PackedFloat64Array) -> PackedFloat64Array:
		match vi:
			0:
				return gw1
			1:
				return gb1
			2:
				return gw2
			_:
				return gb2

	func _layer_trainable(vi: int) -> bool:
		# setFrozenLayers(count)：layer.trainable = index >= count；层 0 = w1/b1，层 1 = w2/b2
		return vi >= 2 or frozen_layers == 0

	func _optimize(xb: PackedFloat64Array, yb: Array, report_loss: bool) -> float:
		var result := _loss_and_grads(xb, yb)
		var grads: Array = result["grads"]
		var loss := float(result["loss"])
		# AdamW：decoupled weight decay 作用于 rank>1 的 kernel（更新前权重）
		if optimizer_kind == "adamw":
			for vi in [0, 2]:
				if not _layer_trainable(vi):
					continue
				var cur := _var_at(vi)
				var factor := 1.0 - lr * weight_decay
				for i in cur.size():
					cur[i] = float(cur[i]) * factor
		# 按优化器类型更新可训练变量
		for vi in 4:
			if not _layer_trainable(vi):
				continue
			var cur2 := _var_at(vi)
			var g2: PackedFloat64Array = grads[vi]
			match optimizer_kind:
				"sgd":
					for i in cur2.size():
						cur2[i] = float(cur2[i]) - lr * float(g2[i])
				"momentum":
					var acc: PackedFloat64Array = _mom[vi]
					for i in cur2.size():
						var new_acc := 0.9 * float(acc[i]) + float(g2[i])
						acc[i] = new_acc
						cur2[i] = float(cur2[i]) - lr * new_acc
				_:
					# adam / adamw：标准偏差校正 Adam（beta1=0.9, beta2=0.999, eps=1e-8）
					_adam_t += 1
					var m: PackedFloat64Array = _m_adam[vi]
					var v: PackedFloat64Array = _v_adam[vi]
					var bc1 := 1.0 - pow(0.9, float(_adam_t))
					var bc2 := 1.0 - pow(0.999, float(_adam_t))
					for i in cur2.size():
						var gi := float(g2[i])
						var m_new := 0.9 * float(m[i]) + 0.1 * gi
						var v_new := 0.999 * float(v[i]) + 0.001 * gi * gi
						m[i] = m_new
						v[i] = v_new
						var m_hat := m_new / bc1
						var v_hat := v_new / bc2
						cur2[i] = float(cur2[i]) - lr * m_hat / (sqrt(v_hat) + 1e-8)
		return loss if report_loss else -1.0

	func train_batch() -> void:
		var size := mini(batch, train_count)
		var sampled := _sample_batch(size)
		_optimize(sampled["xb"], sampled["yb"], false)
		step += 1

	func train_step() -> Dictionary:
		var size := mini(batch, train_count)
		var sampled := _sample_batch(size)
		var xb: PackedFloat64Array = sampled["xb"]
		var yb: Array = sampled["yb"]
		var loss := _optimize(xb, yb, true)
		# 预测用更新后的权重（与源码顺序一致：先 optimize 再 predict）
		var batch_preds: Array = []
		var correct := 0
		for s in yb.size():
			var cache: Dictionary = {}
			var p := _forward_row(xb, s * 784, cache)
			var pred := 0
			var best := -INF
			for k in 10:
				if float(p[k]) > best:
					best = float(p[k])
					pred = k
			var truth := int(yb[s])
			var probs: Array = []
			for k in 10:
				probs.append(float(p[k]))
			var ok := pred == truth
			if ok:
				correct += 1
			batch_preds.append({"label": truth, "pred": pred, "probs": probs, "correct": ok})
		step += 1
		var metrics := {
			"step": step,
			"epoch": int(floor(float(step) * float(size) / float(train_count))) + 1,
			"loss": loss if loss >= 0.0 else 0.0,
			"acc": float(correct) / float(yb.size()),
			"testAcc": null,
		}
		return {"metrics": metrics, "batch": batch_preds}

	# --- 评估 ------------------------------------------------------------------

	func _evaluate_split(pset: Dictionary) -> Dictionary:
		var s_xs: PackedFloat64Array = pset["xs"]
		var labels: Array = pset["labels"]
		var confusion: Array = []
		for i in 10:
			var row: Array = []
			row.resize(10)
			for j in 10:
				row[j] = 0
			confusion.append(row)
		var correct := 0
		var cache: Dictionary = {}
		for i in labels.size():
			var p := _forward_row(s_xs, i * 784, cache)
			var pred := 0
			var best := -INF
			for k in 10:
				if float(p[k]) > best:
					best = float(p[k])
					pred = k
			var truth := int(labels[i])
			confusion[truth][pred] = int(confusion[truth][pred]) + 1
			if pred == truth:
				correct += 1
		return {"acc": float(correct) / float(labels.size()), "confusion": confusion}

	func evaluate_test() -> Dictionary:
		return _evaluate_split(test_sets[0])

	func evaluate_all() -> Array:
		var out: Array = []
		for pset_v in test_sets:
			var pset: Dictionary = pset_v
			var res := _evaluate_split(pset)
			out.append({"name": pset["name"], "acc": res["acc"], "confusion": res["confusion"]})
		return out

	## 全部测试图的当前预测（样本墙 + 追踪）。pred = 首个最大值下标（indexOf 语义）。
	func test_predictions() -> Array:
		var pset: Dictionary = test_sets[0]
		var s_xs: PackedFloat64Array = pset["xs"]
		var labels: Array = pset["labels"]
		var out: Array = []
		var cache: Dictionary = {}
		for i in labels.size():
			var p := _forward_row(s_xs, i * 784, cache)
			var pred := 0
			var best := -INF
			for k in 10:
				if float(p[k]) > best:
					best = float(p[k])
					pred = k
			var probs: Array = []
			for k in 10:
				probs.append(float(p[k]))
			out.append({"label": int(labels[i]), "pred": pred, "probs": probs, "correct": pred == int(labels[i])})
		return out

	## 预测单张 28×28 图（值 0–1）。
	func predict_one(image: Array) -> Array:
		var row := PackedFloat64Array()
		row.resize(784)
		for i in 784:
			row[i] = float(image[i])
		var cache: Dictionary = {}
		var p := _forward_row(row, 0, cache)
		var out: Array = []
		for k in 10:
			out.append(float(p[k]))
		return out

	## 在线教学单步：把模型朝一个已标注样本轻推（4 份拷贝 × steps 步，
	## softmax CE 逐样本求和语义；刻意微小——一个样本移动概率，不重训世界）。
	func fine_tune(image: Array, label: int, steps: int = 6) -> void:
		var copies := 4
		var batch_data := PackedFloat64Array()
		batch_data.resize(784 * copies)
		for c in copies:
			for i in 784:
				batch_data[c * 784 + i] = float(image[i])
		for s in steps:
			var grads: Array = [PackedFloat64Array(), PackedFloat64Array(), PackedFloat64Array(), PackedFloat64Array()]
			var gw1: PackedFloat64Array = grads[0]
			gw1.resize(hidden * 784)
			var gb1: PackedFloat64Array = grads[1]
			gb1.resize(hidden)
			var gw2: PackedFloat64Array = grads[2]
			gw2.resize(10 * hidden)
			var gb2: PackedFloat64Array = grads[3]
			gb2.resize(10)
			for c in copies:
				var cache: Dictionary = {}
				var p := _forward_row(batch_data, c * 784, cache)
				var a1: PackedFloat64Array = cache["a1"]
				# dL/dz2 = (p − y)（逐样本 CE 求和）
				var dz2 := PackedFloat64Array()
				dz2.resize(10)
				for k in 10:
					dz2[k] = float(p[k]) - (1.0 if k == label else 0.0)
				for k in 10:
					gb2[k] += dz2[k]
					var wbase := k * hidden
					for o in hidden:
						gw2[wbase + o] += dz2[k] * float(a1[o])
				for o in hidden:
					var da := 0.0
					for k in 10:
						da += float(w2[k * hidden + o]) * float(dz2[k])
					var dz1 := da if float(a1[o]) > 0.0 else 0.0
					if dz1 == 0.0:
						continue
					gb1[o] += dz1
					var w1base := o * 784
					for i in 784:
						gw1[w1base + i] += dz1 * float(batch_data[c * 784 + i])
			_apply_optimizer_update(grads)

	func _apply_optimizer_update(grads: Array) -> void:
		if optimizer_kind == "adamw":
			for vi in [0, 2]:
				if not _layer_trainable(vi):
					continue
				var cur := _var_at(vi)
				var factor := 1.0 - lr * weight_decay
				for i in cur.size():
					cur[i] = float(cur[i]) * factor
		for vi in 4:
			if not _layer_trainable(vi):
				continue
			var cur2 := _var_at(vi)
			var g2: PackedFloat64Array = grads[vi]
			match optimizer_kind:
				"sgd":
					for i in cur2.size():
						cur2[i] = float(cur2[i]) - lr * float(g2[i])
				"momentum":
					var acc: PackedFloat64Array = _mom[vi]
					for i in cur2.size():
						var new_acc := 0.9 * float(acc[i]) + float(g2[i])
						acc[i] = new_acc
						cur2[i] = float(cur2[i]) - lr * new_acc
				_:
					_adam_t += 1
					var m: PackedFloat64Array = _m_adam[vi]
					var v: PackedFloat64Array = _v_adam[vi]
					var bc1 := 1.0 - pow(0.9, float(_adam_t))
					var bc2 := 1.0 - pow(0.999, float(_adam_t))
					for i in cur2.size():
						var gi := float(g2[i])
						var m_new := 0.9 * float(m[i]) + 0.1 * gi
						var v_new := 0.999 * float(v[i]) + 0.001 * gi * gi
						m[i] = m_new
						v[i] = v_new
						cur2[i] = float(cur2[i]) - lr * (m_new / bc1) / (sqrt(v_new / bc2) + 1e-8)

	# --- 快照 / 恢复 ----------------------------------------------------------

	func snapshot() -> Array:
		return [w1.duplicate(), b1.duplicate(), w2.duplicate(), b2.duplicate()]

	func restore_weights(snap: Array) -> void:
		w1 = (snap[0] as PackedFloat64Array).duplicate()
		b1 = (snap[1] as PackedFloat64Array).duplicate()
		w2 = (snap[2] as PackedFloat64Array).duplicate()
		b2 = (snap[3] as PackedFloat64Array).duplicate()
		set_learning_rate(lr) # 源码副作用：重建 optimizer（状态清零）

# ==============================================================================
# mnistComparison.ts —— macroF1 + runMnistComparison（同步移植）
# ==============================================================================

## macroF1：每类 F1 的算术平均（actual+predicted==0 → 0，与源码一致）。
static func macro_f1(confusion: Array) -> float:
	var total := 0.0
	for digit in confusion.size():
		var row: Array = confusion[digit]
		var actual := 0
		for v in row:
			actual += int(v)
		var predicted := 0
		for other_v in confusion:
			predicted += int((other_v as Array)[digit])
		total += 0.0 if actual + predicted == 0 else 2.0 * float(row[digit]) / float(actual + predicted)
	return total / float(confusion.size())


## 多模型对比训练（源 async + AbortSignal + onSample → 同步 + 可选采样回调）。
## runs：[{label, optimizer?, loss?, train_override?, test_override?, replay?, pretrain?, frozen_layers?, lr?, batch?}]
## settings：{lr, batch, seed?, steps?}；on_sample 每 10 步与最后一步回调（镜像 publish）。
static func run_comparison(runs: Array, settings: Dictionary, on_sample: Callable = Callable()) -> Array:
	var data := load_mnist_lite()
	var steps := 120 if settings.get("steps", null) == null else int(settings["steps"])
	var seed := 42 if settings.get("seed", null) == null else int(settings["seed"])
	var results: Array = []
	var trainers: Array = []
	for run_v in runs:
		var run: Dictionary = run_v
		var opts := {
			"seed": seed,
			"lr": run.get("lr", settings.get("lr", 0.001)),
			"batch": run.get("batch", settings.get("batch", 24)),
			"optimizer": run.get("optimizer", null),
			"train_override": run.get("pretrain", null) if run.get("pretrain", null) != null else run.get("train_override", null),
			"loss": run.get("loss", "cross-entropy"),
		}
		if run.get("test_override", null) != null:
			opts["test_splits"] = [{"name": "test", "split": run["test_override"]}]
		var trainer := MnistTrainer.new(data, opts)
		trainers.push_back(trainer)
		if run.get("pretrain", null) != null and run.get("train_override", null) != null:
			for step in 100:
				trainer.train_batch()
			trainer.set_train_split(run["train_override"])
			trainer.set_seed(seed)
		if run.get("frozen_layers", null) != null:
			trainer.set_frozen_layers(int(run["frozen_layers"]))
		elif run.get("pretrain", null) != null and run.get("train_override", null) != null:
			trainer.set_learning_rate(trainer.lr)
		if run.get("replay", null) != null:
			trainer.set_replay_split(run["replay"], 0.25)
		var init_eval := trainer.evaluate_test()
		results.append({
			"label": run["label"],
			"accuracy": [init_eval["acc"]],
			"loss": [],
			"confusion": [],
			"macroF1": 0.0,
			"predictions": [],
		})
	if on_sample.is_valid():
		on_sample.call(results.duplicate(true))
	for step in range(1, steps + 1):
		var sample := step % 10 == 0 or step == steps
		for index in trainers.size():
			var trainer: MnistTrainer = trainers[index]
			if not sample:
				trainer.train_batch()
				continue
			var stepped := trainer.train_step()
			var evaluation := trainer.evaluate_test()
			var result: Dictionary = results[index]
			(result["accuracy"] as Array).append(evaluation["acc"])
			(result["loss"] as Array).append(stepped["metrics"]["loss"])
			result["confusion"] = evaluation["confusion"]
			result["macroF1"] = macro_f1(evaluation["confusion"])
			if step == steps:
				result["predictions"] = trainer.test_predictions()
		if on_sample.is_valid() and (sample):
			on_sample.call(results.duplicate(true))
	return results


# ==============================================================================
# expertRouting.ts —— 数字分组 MoE 专家路由（门控 + 4 专家 top-k 加权融合）
# ==============================================================================

## 训练「门控 + 4 专家」（专家各自只训一组数字），返回全部 run 结果。
static func train_experts() -> Array:
	var runs: Array = [{"label": "门控"}]
	for index in EXPERT_DIGITS.size():
		runs.append({"label": "专家 %d" % (index + 1), "train_override": filter_digits(load_mnist_lite()["train"], EXPERT_DIGITS[index])})
	var final_results: Array = []
	final_results = run_comparison(runs, {"lr": 0.003, "batch": 24, "steps": 90})
	return final_results


## 路由：门控概率 → 各专家组权重 → 过滤禁用专家 → top-k → 组内数字概率加权融合。
## results = [gate_result, ...4 expert_results]（顺序与 EXPERT_DIGITS 对应）。
static func route_digits(results: Array, top: int, disabled: int) -> Dictionary:
	var gate: Dictionary = results[0]
	var experts: Array = results.slice(1)
	var groups: Array = []
	for i in EXPERT_DIGITS.size():
		groups.append({"hits": 0, "count": 0, "routes": 0})
	var trace: Array = []
	var gate_preds: Array = gate["predictions"]
	for index in gate_preds.size():
		var gp: Dictionary = gate_preds[index]
		var label := int(gp["label"])
		var probs: Array = gp["probs"]
		var weights: Array = []
		for digits_v in EXPERT_DIGITS:
			var sum := 0.0
			for d_v in digits_v:
				sum += float(probs[int(d_v)])
			weights.append(sum)
		# shortlist：过滤禁用专家 → 按权重降序（稳定）→ top-k
		var shortlist: Array = []
		for e in weights.size():
			if e == disabled:
				continue
			shortlist.append({"weight": weights[e], "expert": e})
		shortlist.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a["weight"]) > float(b["weight"]))
		if shortlist.size() > top:
			shortlist = shortlist.slice(0, top)
		var total := 0.0
		for row_v in shortlist:
			total += float((row_v as Dictionary)["weight"])
		var prediction := -1
		var score := -1.0
		for row_v in shortlist:
			var row: Dictionary = row_v
			var expert_idx := int(row["expert"])
			groups[expert_idx]["routes"] = int(groups[expert_idx]["routes"]) + 1
			var expert_probs: Array = (experts[expert_idx]["predictions"][index] as Dictionary)["probs"]
			for d_v in EXPERT_DIGITS[expert_idx]:
				var digit := int(d_v)
				var weighted := float(expert_probs[digit]) * float(row["weight"]) / maxf(total, 1e-9)
				if weighted > score:
					score = weighted
					prediction = digit
		var owner := -1
		for e in EXPERT_DIGITS.size():
			if (EXPERT_DIGITS[e] as Array).has(label):
				owner = e
				break
		groups[owner]["count"] = int(groups[owner]["count"]) + 1
		if label == prediction:
			groups[owner]["hits"] = int(groups[owner]["hits"]) + 1
		var active: Array = []
		for row_v in shortlist:
			active.append(int((row_v as Dictionary)["expert"]))
		trace.append({"label": label, "prediction": prediction, "weights": weights, "active": active})
	var hits := 0
	for g_v in groups:
		hits += int((g_v as Dictionary)["hits"])
	return {"groups": groups, "trace": trace, "accuracy": float(hits) / float(trace.size())}