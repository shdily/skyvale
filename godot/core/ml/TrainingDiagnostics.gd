class_name TrainingDiagnostics
extends RefCounted
## 训练诊断四件套 —— 对应 Three.js 源 src/train/diagnostics.ts（160 行）。
## 统计定义移植自 karpathy/nn-zero-to-hero `makemore_part3_bn.ipynb` cells 15-18
## （MIT，Copyright 2022 Andrej Karpathy）。直方图记录类型派生自 SwanLab HistogramRecord。
##
## 四件套（均为纯统计函数，输入是 TransparentKernel（nn.ts）的显式网络状态）：
##   1. 激活值直方图      —— 逐层 node.output，看 tanh 饱和 / relu 死区；
##   2. 梯度直方图        —— 逐层 link 梯度（累计均值），看梯度是否爆/消失；
##   3. grad:data 比      —— mean(|grad| / |w|)，量级应远小于 1 且层间均匀；
##   4. update:data 比    —— mean(|Δw| / |w|)，经验参考线 1e-3（SGD 透明内核下直接成立）。

const DIAG_BIN_COUNT := 33


## 等宽直方图；非有限值一律剔除（SwanLab「NaN/Inf 丢弃」语义）。
## 全部剔除 → 零桶 + min/max=0 + count=0；min==max → 各外扩 0.5。
static func histogram(values: Array, bin_count: int = DIAG_BIN_COUNT) -> Dictionary:
	var finite: Array = []
	for v_v in values:
		var v := float(v_v)
		if is_finite(v):
			finite.push_back(v)
	if finite.is_empty():
		var zero_counts: Array = []
		zero_counts.resize(bin_count)
		for i in bin_count:
			zero_counts[i] = 0
		return {"counts": zero_counts, "min": 0.0, "max": 0.0, "binCount": bin_count, "count": 0}
	var min_v := INF
	var max_v := -INF
	for v in finite:
		if v < min_v:
			min_v = v
		if v > max_v:
			max_v = v
	if min_v == max_v:
		min_v -= 0.5
		max_v += 0.5
	var counts: Array = []
	counts.resize(bin_count)
	for i in bin_count:
		counts[i] = 0
	var width := (max_v - min_v) / float(bin_count)
	for v in finite:
		var bin := int(floor((v - min_v) / width))
		if bin >= bin_count:
			bin = bin_count - 1 # max 落进最后一桶
		if bin < 0:
			bin = 0
		counts[bin] = int(counts[bin]) + 1
	return {"counts": counts, "min": min_v, "max": max_v, "binCount": bin_count, "count": finite.size()}


## 节点输出读取：同时接受 NNNode 实例与 {output: float} 字典（测试/工具友好）。
static func _node_output(node_v: Variant) -> float:
	if node_v is TransparentKernel.NNNode:
		return (node_v as TransparentKernel.NNNode).output
	if node_v is Dictionary:
		return float((node_v as Dictionary).get("output", 0.0))
	push_error("saturation_fraction: 期望 NNNode 或 {output} 字典")
	return 0.0


## 激活「危险区」占比：tanh/sigmoid 看 |output|>0.9（饱和），relu 看 output==0（死区）。
static func saturation_fraction(layer_nodes: Array, activation: String) -> float:
	if layer_nodes.is_empty():
		return 0.0
	var bad := 0
	for node_v in layer_nodes:
		var output := _node_output(node_v)
		if activation == "relu":
			if output == 0.0:
				bad += 1
		elif absf(output) > 0.9:
			bad += 1
	return float(bad) / float(layer_nodes.size())


static func _layer_mean_grad_data_ratio(layer_nodes: Array) -> float:
	var sum := 0.0
	var n := 0
	for node_v in layer_nodes:
		var node: TransparentKernel.NNNode = node_v
		for link_v in node.input_links:
			var link: TransparentKernel.NNLink = link_v
			if link.num_accumulated_ders == 0 or absf(link.weight) < 1e-8:
				continue
			var grad := link.acc_error_der / float(link.num_accumulated_ders)
			sum += absf(grad / link.weight)
			n += 1
	return 0.0 if n == 0 else sum / float(n)


## 套件 1+2+3：在「反向传播已跑完、权重尚未更新」的窗口调用——两阶段单步的『阶段 A』落点。
## network 为 TransparentKernel.build_network 产物（Node[][]）。
static func collect_layer_diagnostics(network: Array, activation: String) -> Array:
	var out: Array = []
	for layer_idx in range(1, network.size()):
		var nodes: Array = network[layer_idx]
		var grads: Array = []
		for node_v in nodes:
			var node: TransparentKernel.NNNode = node_v
			for link_v in node.input_links:
				var link: TransparentKernel.NNLink = link_v
				if link.num_accumulated_ders > 0:
					grads.push_back(link.acc_error_der / float(link.num_accumulated_ders))
		var outputs: Array = []
		for node_v in nodes:
			outputs.push_back((node_v as TransparentKernel.NNNode).output)
		out.push_back({
			"layer": layer_idx,
			"activations": histogram(outputs),
			"gradients": histogram(grads),
			"gradDataRatio": _layer_mean_grad_data_ratio(nodes),
			"saturation": saturation_fraction(nodes, activation),
		})
	return out


## 套件 4：在 update_weights **之前**调用（之后累计梯度即被清零）。
## Δw = lr · mean(grad)，ratio = |Δw| / |w|。
static func update_data_ratios(network: Array, learning_rate: float) -> Array:
	var out: Array = []
	for layer_idx in range(1, network.size()):
		var sum := 0.0
		var n := 0
		for node_v in network[layer_idx]:
			var node: TransparentKernel.NNNode = node_v
			for link_v in node.input_links:
				var link: TransparentKernel.NNLink = link_v
				if link.is_dead or link.num_accumulated_ders == 0 or absf(link.weight) < 1e-8:
					continue
				var grad := link.acc_error_der / float(link.num_accumulated_ders)
				sum += absf((learning_rate * grad) / link.weight)
				n += 1
		out.push_back({"layer": layer_idx, "ratio": 0.0 if n == 0 else sum / float(n)})
	return out


## 全网 update:data 比的算术平均（曲线用的单值）。
static func mean_update_ratio(samples: Array) -> float:
	if samples.is_empty():
		return 0.0
	var acc := 0.0
	for s_v in samples:
		acc += float((s_v as Dictionary)["ratio"])
	return acc / float(samples.size())


## 全网 grad:data 比的算术平均（曲线用的单值）。
static func mean_grad_data_ratio(layers: Array) -> float:
	if layers.is_empty():
		return 0.0
	var acc := 0.0
	for l_v in layers:
		acc += float((l_v as Dictionary)["gradDataRatio"])
	return acc / float(layers.size())