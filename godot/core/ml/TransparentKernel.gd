class_name TransparentKernel
extends RefCounted
## 透明训练内核 —— 对应 Three.js 源 src/train/nn.ts（322 行，tensorflow/playground
## `src/nn.ts` Apache-2.0，Copyright 2016 Google Inc. 的忠实移植）。
##
## 与源文件逐函数对齐：Node / Link / Errors.SQUARE / Activations.{TANH,RELU,SIGMOID,LINEAR} /
## Regularization.{L1,L2} / buildNetwork / forwardProp / backProp / updateWeights /
## forEachNode / getOutputNode。这是 freezePlan.ts（FreezeTrainer）、nnTrainer.ts
## （TransparencyTrainer）与 diagnostics.ts（四件套）的公共数学底座。
##
## 平台适配（不改变数学语义）：
##  1. TS 接口 ActivationFunction/ErrorFunction/RegularizationFunction → 内部类
##     Activation / ErrorFn / Regularization（kind 字段承担原版 `=== Regularization.L1`
##     的引用同一性判断）；
##  2. Link 构造器里的 `Math.random() - 0.5` 在 GDScript 中为 `randf() - 0.5`——
##     所有消费方（FreezeTrainer / TransparencyTrainer）都会用确定性随机源重掷权重，
##     因此该默认值不进入任何可复现路径；
##  3. forwardProp 输入维度不匹配时原版 throw → 此处 push_error 并返回 0.0。
##
## 教学约定：本内核为「透明轨」——输出层单节点 + SQUARE 损失（与原版一致）。

# ==============================================================================
# Activation / ErrorFn / Regularization（对应 nn.ts Activations / Errors / Regularization）
# ==============================================================================

class Activation:
	extends RefCounted
	var kind: String = "linear"

	func output(x: float) -> float:
		match kind:
			"tanh":
				return tanh(x)
			"relu":
				return maxf(0.0, x)
			"sigmoid":
				return 1.0 / (1.0 + exp(-x))
			_:
				return x

	func der(x: float) -> float:
		match kind:
			"tanh":
				var o := tanh(x)
				return 1.0 - o * o
			"relu":
				return 0.0 if x <= 0.0 else 1.0
			"sigmoid":
				var o := 1.0 / (1.0 + exp(-x))
				return o * (1.0 - o)
			_:
				return 1.0

	static func tanh_act() -> Activation:
		var a := Activation.new()
		a.kind = "tanh"
		return a

	static func relu() -> Activation:
		var a := Activation.new()
		a.kind = "relu"
		return a

	static func sigmoid() -> Activation:
		var a := Activation.new()
		a.kind = "sigmoid"
		return a

	static func linear() -> Activation:
		var a := Activation.new()
		a.kind = "linear"
		return a


class ErrorFn:
	extends RefCounted
	var kind: String = "square"

	## Errors.SQUARE.error: 0.5 * (output - target)^2
	func error(output: float, target: float) -> float:
		var d := output - target
		return 0.5 * d * d

	## Errors.SQUARE.der: output - target
	func der(output: float, target: float) -> float:
		return output - target

	static func square() -> ErrorFn:
		var e := ErrorFn.new()
		e.kind = "square"
		return e


class Regularization:
	extends RefCounted
	var kind: String = ""

	func output(w: float) -> float:
		match kind:
			"l1":
				return absf(w)
			"l2":
				return 0.5 * w * w
			_:
				return 0.0

	func der(w: float) -> float:
		match kind:
			"l1":
				return -1.0 if w < 0.0 else (1.0 if w > 0.0 else 0.0)
			"l2":
				return w
			_:
				return 0.0

	static func l1() -> Regularization:
		var r := Regularization.new()
		r.kind = "l1"
		return r

	static func l2() -> Regularization:
		var r := Regularization.new()
		r.kind = "l2"
		return r


# ==============================================================================
# Node（nn.ts Node：显式 totalInput/output/outputDer/inputDer/accInputDer 状态）
# ==============================================================================

class NNNode:
	extends RefCounted
	var id: String
	var input_links: Array = [] # of NNLink
	var bias: float = 0.1
	var outputs: Array = [] # of NNLink
	var total_input: float = 0.0
	var output: float = 0.0
	## Error derivative with respect to this node's output.
	var output_der: float = 0.0
	## Error derivative with respect to this node's total input.
	var input_der: float = 0.0
	## dE/db accumulated since last update.
	var acc_input_der: float = 0.0
	var num_accumulated_ders: int = 0
	var activation: Activation

	func _init(p_id: String, p_activation: Activation, init_zero: bool = false) -> void:
		id = p_id
		activation = p_activation
		if init_zero:
			bias = 0.0

	## Recomputes the node's output and returns it.
	func update_output() -> float:
		total_input = bias
		for link_v in input_links:
			var link: NNLink = link_v
			total_input += link.weight * link.source.output
		output = activation.output(total_input)
		return output


# ==============================================================================
# Link（nn.ts Link）
# ==============================================================================

class NNLink:
	extends RefCounted
	var id: String
	var source: NNNode
	var dest: NNNode
	var weight: float
	## L1 正则把权重压过零后置死——「剪枝」的直观教学点。
	var is_dead: bool = false
	var error_der: float = 0.0
	var acc_error_der: float = 0.0
	var num_accumulated_ders: int = 0
	var regularization: Regularization

	func _init(p_source: NNNode, p_dest: NNNode, p_regularization: Regularization, init_zero: bool = false) -> void:
		id = "%s-%s" % [p_source.id, p_dest.id]
		source = p_source
		dest = p_dest
		weight = 0.0 if init_zero else randf() - 0.5
		regularization = p_regularization


# ==============================================================================
# buildNetwork / forwardProp / backProp / updateWeights / 工具
# ==============================================================================

## Builds a neural network. E.g. shape [2, 8, 8, 1] = 2 输入、两层 8 节点、1 输出。
## 节点 id 编号规则与原版一致：输入层用 inputIds（不消耗自增 id），
## 其余层从 "2" 开始连续编号；link id = `${source.id}-${dest.id}`。
static func build_network(
	network_shape: Array,
	activation: Activation,
	output_activation: Activation,
	regularization: Regularization,
	input_ids: Array,
	init_zero: bool = false
) -> Array:
	var num_layers := network_shape.size()
	var id := 1
	var network: Array = []
	for layer_idx in num_layers:
		var is_output_layer := layer_idx == num_layers - 1
		var is_input_layer := layer_idx == 0
		var current_layer: Array = []
		network.push_back(current_layer)
		var num_nodes: int = network_shape[layer_idx]
		for i in num_nodes:
			# 与源码一致：先取当前 id 作节点名，非输入层再自增（首隐藏节点 = "1"）
			var node_id := str(id)
			if is_input_layer:
				node_id = str(input_ids[i])
			else:
				id += 1
			var node := NNNode.new(node_id, output_activation if is_output_layer else activation, init_zero)
			current_layer.push_back(node)
			if layer_idx >= 1:
				for prev_v in network[layer_idx - 1]:
					var prev_node: NNNode = prev_v
					var link := NNLink.new(prev_node, node, regularization, init_zero)
					prev_node.outputs.push_back(link)
					node.input_links.push_back(link)
	return network


## Runs a forward propagation; modifies each node's total_input/output state.
static func forward_prop(network: Array, inputs: Array) -> float:
	var input_layer: Array = network[0]
	if inputs.size() != input_layer.size():
		push_error("输入数量必须与输入层节点数一致")
		return 0.0
	for i in input_layer.size():
		input_layer[i].output = float(inputs[i])
	for layer_idx in range(1, network.size()):
		for node_v in network[layer_idx]:
			var node: NNNode = node_v
			node.update_output()
	var out_layer: Array = network[network.size() - 1]
	return out_layer[0].output


## Runs a backward propagation; fills each node's and link's error derivatives.
static func back_prop(network: Array, target: float, error_func: ErrorFn) -> void:
	var last_layer: Array = network[network.size() - 1]
	var output_node: NNNode = last_layer[0]
	output_node.output_der = error_func.der(output_node.output, target)

	for layer_idx in range(network.size() - 1, 0, -1):
		var current_layer: Array = network[layer_idx]
		for node_v in current_layer:
			var node: NNNode = node_v
			node.input_der = node.output_der * node.activation.der(node.total_input)
			node.acc_input_der += node.input_der
			node.num_accumulated_ders += 1
		for node_v in current_layer:
			var node2: NNNode = node_v
			for link_v in node2.input_links:
				var link: NNLink = link_v
				if link.is_dead:
					continue
				link.error_der = node2.input_der * link.source.output
				link.acc_error_der += link.error_der
				link.num_accumulated_ders += 1
		if layer_idx == 1:
			continue
		var prev_layer: Array = network[layer_idx - 1]
		for node_v in prev_layer:
			var node3: NNNode = node_v
			node3.output_der = 0.0
			for out_v in node3.outputs:
				var out_link: NNLink = out_v
				node3.output_der += out_link.weight * out_link.dest.input_der


## Updates the weights using the previously accumulated error derivatives.
## L1 压死规则与原版一致：weight * newWeight < 0 → weight=0 且 isDead=true。
static func update_weights(network: Array, learning_rate: float, regularization_rate: float) -> void:
	for layer_idx in range(1, network.size()):
		for node_v in network[layer_idx]:
			var node: NNNode = node_v
			if node.num_accumulated_ders > 0:
				node.bias -= (learning_rate * node.acc_input_der) / float(node.num_accumulated_ders)
				node.acc_input_der = 0.0
				node.num_accumulated_ders = 0
			for link_v in node.input_links:
				var link: NNLink = link_v
				if link.is_dead:
					continue
				var regul_der := 0.0
				if link.regularization != null:
					regul_der = link.regularization.der(link.weight)
				if link.num_accumulated_ders > 0:
					link.weight -= (learning_rate / float(link.num_accumulated_ders)) * link.acc_error_der
					var new_link_weight := link.weight - learning_rate * regularization_rate * regul_der
					if link.regularization != null \
							and link.regularization.kind == "l1" \
							and link.weight * new_link_weight < 0.0:
						link.weight = 0.0
						link.is_dead = true
					else:
						link.weight = new_link_weight
					link.acc_error_der = 0.0
					link.num_accumulated_ders = 0


## Iterates over every node in the network.
static func for_each_node(network: Array, ignore_inputs: bool, accessor: Callable) -> void:
	for layer_idx in range(1 if ignore_inputs else 0, network.size()):
		for node_v in network[layer_idx]:
			accessor.call(node_v)


## Returns the output node in the network.
static func get_output_node(network: Array) -> NNNode:
	var last_layer: Array = network[network.size() - 1]
	return last_layer[0]