class_name FreezePlanLib
extends RefCounted
## 冻结/解冻微调计划 —— 对应 Three.js 源 src/train/freezePlan.ts（249 行）。
##
## 策略语义移植自 rasbt/LLMs-from-scratch ch06 `prepare_dataset` /
## `calc_loss_batch` 的 freeze-unfreeze 流程（Apache-2.0, © Sebastian Raschka）。
##
## ch06 策略忠实映射（Transformer → 本平台玩具 MLP）：
##   1. 加载预训练骨干、替换分类头（num_classes → new out_head）→ "head-only" 计划；
##   2. 冻结一切（requires_grad=False）——只有新头实际接收更新 → 仍是 "head-only"；
##   3. 解冻最后一个 Transformer block + final norm → "last-block" 计划；
##      "full" 全解冻——对照基线。
##
## 玩具网络 [2 → 8 → 8 → 1]（TransparentKernel ← nn.ts 透明内核），「块」映射到隐藏层，
## 曲线由真实 forward/backward/update 产生——模拟训练，真实算术。
## 本模块为原理模拟演示，非真实训练；量级结论（小数据 + 全解冻 → 过拟合）与 ch06 一致。
##
## 与 Godot 现有 BasemapAlgorithms.eval_freeze_plan 的分工：后者是 3.9 章的
## 「冻结掩码完整性验证器」（2→6→6→1 自研数据，验证冻结层零变动）；本文件是
## ch06 语义的忠实 FreezeTrainer（2→8→8→1 + 六大数据集 + 三计划对照曲线），互不替代。

## 一个冻结计划 = 哪些层接收梯度更新。
const FREEZE_PLANS: Array = [
	{
		"id": "head-only",
		"label": "仅训新头",
		"trainableLayers": [3],
		"ch06Ref": "ch06：换分类头 + 全骨干 requires_grad=False",
		"story": "把预训练特征提取器当「冻住的感官」，只教新分类头读数。小数据首选。",
	},
	{
		"id": "last-block",
		"label": "解冻末块",
		"trainableLayers": [2, 3],
		"ch06Ref": "ch06：解冻 trf_blocks[-1] + final_norm",
		"story": "让离任务最近的「末块」也跟着调一调——适配更深的任务特征，参数开销很小。",
	},
	{
		"id": "full",
		"label": "全解冻",
		"trainableLayers": [1, 2, 3],
		"ch06Ref": "对照组：全部参数参与更新（全微调）",
		"story": "所有层一起动。数据充足时上限最高；数据少时容易把预训练知识「抖丢」（过拟合）。",
	},
]

## 玩具骨干：2 输入 → 8 → 8 → 1 头（块 = 隐藏层）。
const SHAPE: Array = [2, 8, 8, 1]


## 层元数据（UI 用）。参数量 = weights + biases。
static func backbone_layers() -> Array:
	var counts: Array = []
	for i in range(1, SHAPE.size()):
		counts.append(int(SHAPE[i - 1]) * int(SHAPE[i]) + int(SHAPE[i]))
	return [
		{"index": 1, "label": "block 1（8）", "analog": "trf_blocks[0] · 靠近输入的特征", "paramCount": counts[0]},
		{"index": 2, "label": "block 2（8）", "analog": "trf_blocks[-1] · 靠近输出的特征", "paramCount": counts[1]},
		{"index": 3, "label": "head（1）", "analog": "out_head · 新换的分类头", "paramCount": counts[2]},
	]


## nn.ts updateWeights 的「仅可训练层」版本——其余层保留累计梯度不动
## （requires_grad=False 的语义）。L2 在此省略：让计划间可比、曲线干净。
static func update_weights_partial(network: Array, learning_rate: float, trainable: Dictionary) -> void:
	for layer_idx in range(1, network.size()):
		if not trainable.has(layer_idx):
			continue
		for node_v in network[layer_idx]:
			var node: TransparentKernel.NNNode = node_v
			if node.num_accumulated_ders > 0:
				node.bias -= (learning_rate * node.acc_input_der) / float(node.num_accumulated_ders)
				node.acc_input_der = 0.0
				node.num_accumulated_ders = 0
			for link_v in node.input_links:
				var link: TransparentKernel.NNLink = link_v
				if link.is_dead:
					continue
				if link.num_accumulated_ders > 0:
					link.weight -= (learning_rate / float(link.num_accumulated_ders)) * link.acc_error_der
					link.acc_error_der = 0.0
					link.num_accumulated_ders = 0


## FreezeTrainer —— 固定玩具骨干、计划驱动的部分更新、每步真实算术。
class FreezeTrainer:
	extends RefCounted

	var xs: Array = []
	var labels: Array = []
	var train_idx: Array = []
	var val_idx: Array = []
	var points: Array = []
	var kind: String

	var _network: Array = []
	var _rng: DataGenerators.Mulberry32

	func _init(p_kind: String, samples: int, noise: float, seed: int) -> void:
		kind = p_kind
		_rng = DataGenerators.Mulberry32.new(seed)
		var raw := DataGenerators.build_dataset(p_kind, samples, noise, seed)
		points = raw["xs"]
		xs = DataGenerators.transform_points(points, ["x1", "x2"])
		labels = raw["labels"]
		# 确定性 80/20 切分（Fisher–Yates 与源码同序）。
		var order: Array = []
		for i in xs.size():
			order.push_back(i)
		for i in range(order.size() - 1, 0, -1):
			var j := int(floor(_rng.next() * float(i + 1)))
			var tmp: int = order[i]
			order[i] = order[j]
			order[j] = tmp
		var cut := int(floor(float(order.size()) * 0.8))
		train_idx = order.slice(0, cut)
		val_idx = order.slice(cut)
		_network = _build_net()

	func _build_net() -> Array:
		var net := TransparentKernel.build_network(
			SHAPE,
			TransparentKernel.Activation.tanh_act(),
			TransparentKernel.Activation.sigmoid(),
			TransparentKernel.Regularization.l2(),
			["x1", "x2"],
		)
		for li in range(1, net.size()):
			for node_v in net[li]:
				var node: TransparentKernel.NNNode = node_v
				node.bias = 0.1
				for link_v in node.input_links:
					var link: TransparentKernel.NNLink = link_v
					link.weight = _rng.next() - 0.5
					link.acc_error_der = 0.0
					link.num_accumulated_ders = 0
		return net

	func _sample_batch(size: int) -> Array:
		var idx: Array = []
		for i in size:
			idx.push_back(train_idx[int(floor(_rng.next() * float(train_idx.size())))])
		return idx

	func _evaluate(indices: Array) -> float:
		var loss := 0.0
		for i_v in indices:
			var out := TransparentKernel.forward_prop(_network, xs[int(i_v)])
			loss += TransparentKernel.ErrorFn.square().error(out, float(labels[int(i_v)]))
		return loss / float(indices.size())

	## 跑一个计划 `steps` 个优化步；每 `recordEvery` 步记录 train/val loss
	## （LLMs-from-scratch `train_model_simple` 语义：双损失同轴、采样不刷屏）。
	func run(plan: Dictionary, steps: int = 200, record_every: int = 2, batch: int = 16, lr: float = 0.06) -> Dictionary:
		# 每个计划全新权重——相同初始化，公平对照。
		_network = _build_net()
		var trainable: Dictionary = {}
		for l_v in plan["trainableLayers"]:
			trainable[int(l_v)] = true
		var curves: Array = []
		var best_val_loss := INF
		for s in range(1, steps + 1):
			var batch_idx := _sample_batch(batch)
			for i_v in batch_idx:
				var i := int(i_v)
				TransparentKernel.forward_prop(_network, xs[i])
				TransparentKernel.back_prop(_network, float(labels[i]), TransparentKernel.ErrorFn.square())
			FreezePlanLib.update_weights_partial(_network, lr, trainable)
			if s % record_every == 0 or s == steps:
				var train_loss := _evaluate(train_idx)
				var val_loss := _evaluate(val_idx)
				curves.push_back({"step": s, "trainLoss": train_loss, "valLoss": val_loss})
				if val_loss < best_val_loss:
					best_val_loss = val_loss
		return {
			"planId": str(plan["id"]),
			"curves": curves,
			"bestValLoss": best_val_loss if best_val_loss < INF else 0.0,
			"finalValLoss": float((curves[curves.size() - 1] as Dictionary)["valLoss"]),
		}