class_name NnTrainer
extends RefCounted
## 透明内核 Trainer —— 对应 Three.js 源 src/train/nnTrainer.ts（292 行）。
## 把 playground 手写反传内核（TransparentKernel ← nn.ts）包装成可暂停、可逐相位检查的
## 训练器。两阶段单步交互语义移植自 wevi（MIT，Copyright 2015 Xin Rong）：
##
##   阶段 A（step_gradients）：取一小批样本 forwardProp + backProp，
##       梯度累计进 accErrorDer —— 权重纹丝不动，「梯度显形」；
##   阶段 B（apply_gradients）：updateWeights 应用梯度 —— 「权重怎么变」。
##
## 这两个阶段对应 makemore part3 诊断四件套的两个采集窗口。
## 输出层为单节点 sigmoid + SQUARE 损失（playground 分类语义，教学简化）。
## 全程纯 GDScript 数值计算，无张量库依赖，可全部逐步检查。

## 学习率对数档位 —— 移植自 playground index.html（交互思想）。
const LR_LADDER: Array = [0.00001, 0.00003, 0.0001, 0.0003, 0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1.0, 3.0, 10.0]

const ACTIVATION_KEYS: Array = ["tanh", "relu", "sigmoid", "linear"]


static func _activation_for(key: String) -> TransparentKernel.Activation:
	match key:
		"tanh":
			return TransparentKernel.Activation.tanh_act()
		"relu":
			return TransparentKernel.Activation.relu()
		"sigmoid":
			return TransparentKernel.Activation.sigmoid()
		_:
			return TransparentKernel.Activation.linear()


## TransparencyTrainer —— 与源类逐方法对齐。
## config 字段：dataset/noise/lr/regRate/activation/hidden(Array[int])/features(Array[String])/batch/seed
class TransparencyTrainer:
	extends RefCounted

	var config: Dictionary
	var network: Array = []
	## 变换后的输入向量（同一份数据「换一种描述」，不重建样本）。
	var xs: Array = []
	var labels: Array = []
	var plane: Dictionary = {}
	var train_idx: Array = []
	var val_idx: Array = []
	## 当前单步相位：'gradients' = 下一步算梯度；'apply' = 梯度已累计，下一步应用。
	var phase: String = "gradients"
	## 已应用梯度的次数（一个完整优化步）。
	var step: int = 0
	## 未做特征变换的原始二维坐标（画布画样本点用）。
	var points: Array = []

	var _rng: DataGenerators.Mulberry32

	func _init(cfg: Dictionary) -> void:
		config = cfg.duplicate(true)
		_rng = DataGenerators.Mulberry32.new(int(config.get("seed", 0)))
		plane = DataGenerators.plane_for(str(config.get("dataset", "moons")))
		var raw := DataGenerators.build_dataset(
			str(config.get("dataset", "moons")), 600,
			float(config.get("noise", 0.12)), int(config.get("seed", 0)))
		points = raw["xs"]
		xs = DataGenerators.transform_points(points, config.get("features", []))
		labels = raw["labels"]
		_split_train_val()
		network = _build_network()

	## 结构 = 输入特征数 → 隐藏层 → 1 输出；改结构必须 reset（playground 铁律）。
	func _build_network() -> Array:
		var shape: Array = [int((xs[0] as Array).size())]
		for h_v in config.get("hidden", []):
			shape.append(int(h_v))
		shape.append(1)
		var input_ids: Array = []
		var feats: Array = config.get("features", [])
		for i in feats.size():
			input_ids.append("x%d" % (i + 1))
		var net := TransparentKernel.build_network(
			shape,
			NnTrainer._activation_for(str(config.get("activation", "tanh"))),
			TransparentKernel.Activation.sigmoid(),
			TransparentKernel.Regularization.l2(),
			input_ids,
		)
		_seed_weights(net)
		return net

	## 用确定性随机源重掷全部权重（buildNetwork 里是 randf，不可复现）。
	func _seed_weights(net: Array) -> void:
		for layer_idx in range(1, net.size()):
			for node_v in net[layer_idx]:
				var node: TransparentKernel.NNNode = node_v
				node.bias = 0.1
				for link_v in node.input_links:
					var link: TransparentKernel.NNLink = link_v
					link.weight = _rng.next() - 0.5
					link.is_dead = false
					link.acc_error_der = 0.0
					link.num_accumulated_ders = 0

	## 90/10 确定性切分 —— val 曲线是「过拟合预警器」。Fisher–Yates 与源码同序。
	func _split_train_val() -> void:
		var order: Array = []
		for i in xs.size():
			order.push_back(i)
		for i in range(order.size() - 1, 0, -1):
			var j := int(floor(_rng.next() * float(i + 1)))
			var tmp: int = order[i]
			order[i] = order[j]
			order[j] = tmp
		var cut := int(floor(float(order.size()) * 0.9))
		train_idx = order.slice(0, cut)
		val_idx = order.slice(cut)

	## 当前网络输入维度（勾选特征数）。
	func input_dim() -> int:
		return (xs[0] as Array).size()

	## 被 L1/等宽压死的链路数（教学点：正则即剪枝）。
	func dead_link_count() -> int:
		var dead := 0
		for layer_idx in range(1, network.size()):
			for node_v in network[layer_idx]:
				var node: TransparentKernel.NNNode = node_v
				for link_v in node.input_links:
					if (link_v as TransparentKernel.NNLink).is_dead:
						dead += 1
		return dead

	func _sample_batch() -> Array:
		var size := mini(int(config.get("batch", 16)), train_idx.size())
		var idx: Array = []
		for i in size:
			idx.push_back(train_idx[int(floor(_rng.next() * float(train_idx.size())))])
		return idx

	## 阶段 A：取一批样本，forward + backProp。权重不动，梯度累计。
	## 返回批内 loss/acc + 诊断三件套（激活/梯度/grad:data）。
	func step_gradients() -> Dictionary:
		var batch := _sample_batch()
		var loss := 0.0
		var correct := 0
		for i_v in batch:
			var i := int(i_v)
			var output := TransparentKernel.forward_prop(network, xs[i])
			var target := float(labels[i])
			loss += TransparentKernel.ErrorFn.square().error(output, target)
			var pred := 1 if output >= 0.5 else 0
			if pred == int(target):
				correct += 1
			TransparentKernel.back_prop(network, target, TransparentKernel.ErrorFn.square())
		loss /= float(batch.size())
		# 梯度已显形：下一步应当应用它（wevi 两阶段状态机语义）。
		phase = "apply"
		return {
			"loss": loss,
			"acc": float(correct) / float(batch.size()),
			"layers": TrainingDiagnostics.collect_layer_diagnostics(network, str(config.get("activation", "tanh"))),
		}

	## 阶段 B：应用累计梯度（一个 mini-batch 的均值更新）。
	## update:data 比必须在 updateWeights 之前采集（之后累计值被清零）。
	func apply_gradients() -> Dictionary:
		var ratios := TrainingDiagnostics.update_data_ratios(network, float(config.get("lr", 0.01)))
		TransparentKernel.update_weights(network, float(config.get("lr", 0.01)), float(config.get("regRate", 0.0)))
		step += 1
		# 更新已落盘：下一步重新算梯度。
		phase = "gradients"
		return {
			"updateRatios": ratios,
			"meanUpdateRatio": TrainingDiagnostics.mean_update_ratio(ratios),
			"deadLinks": dead_link_count(),
		}

	## 连续训练一整步（阶段 A + 阶段 B），返回面板需要的全部数字。
	func train_step() -> Dictionary:
		var gradients := step_gradients()
		var apply := apply_gradients()
		return {"gradients": gradients, "apply": apply}

	## 全量前向评估（train/val 各自），SQUARE 损失与 0.5 阈值准确率。
	func evaluate(indices: Array) -> Dictionary:
		var loss := 0.0
		var correct := 0
		for i_v in indices:
			var i := int(i_v)
			var output := TransparentKernel.forward_prop(network, xs[i])
			loss += TransparentKernel.ErrorFn.square().error(output, float(labels[i]))
			if (1 if output >= 0.5 else 0) == int(labels[i]):
				correct += 1
		return {"loss": loss / float(indices.size()), "acc": float(correct) / float(indices.size())}

	func evaluate_train() -> Dictionary:
		return evaluate(train_idx)

	func evaluate_val() -> Dictionary:
		return evaluate(val_idx)

	## grid×grid 的类 1 概率网格（决策边界画布数据源）。
	## 与源码一致返回 Float32 精度网格（PackedFloat32Array ↔ TS Float32Array）。
	func boundary(grid: int = 64) -> PackedFloat32Array:
		var out := PackedFloat32Array()
		out.resize(grid * grid)
		var min_x := float(plane["minX"])
		var max_x := float(plane["maxX"])
		var min_y := float(plane["minY"])
		var max_y := float(plane["maxY"])
		for gy in grid:
			for gx in grid:
				var x := min_x + (float(gx) + 0.5) / float(grid) * (max_x - min_x)
				var y := max_y - (float(gy) + 0.5) / float(grid) * (max_y - min_y)
				out[gy * grid + gx] = TransparentKernel.forward_prop(
					network, DataGenerators.transform_point([x, y], config.get("features", [])))
		return out

	## 当前权重下的 grad:data 全网均值（阶段 A 后有意义）。
	func grad_data_mean() -> float:
		return TrainingDiagnostics.mean_grad_data_ratio(
			TrainingDiagnostics.collect_layer_diagnostics(network, str(config.get("activation", "tanh"))))

	## 重置：新配置 → 重建数据与网络（改结构必须 reset）。
	func reset(new_config: Dictionary) -> void:
		for k in new_config.keys():
			config[k] = new_config[k]
		_rng = DataGenerators.Mulberry32.new(int(config.get("seed", 0)))
		var raw := DataGenerators.build_dataset(
			str(config.get("dataset", "moons")), 600,
			float(config.get("noise", 0.12)), int(config.get("seed", 0)))
		points = raw["xs"]
		xs = DataGenerators.transform_points(points, config.get("features", []))
		labels = raw["labels"]
		_split_train_val()
		network = _build_network()
		step = 0
		phase = "gradients"