class_name ReceptiveField
extends RefCounted
## 感受野 / 位置编码 / 通用卷积原语 —— 对应 Three.js 源：
##   src/train/receptiveField.ts（84 行，poloclub/cnn-explainer `generateOutputMappings`，
##     MIT, © 2020 Polo Club of Data Science：感受野/投射野双向 O(1) 查询表）
##   src/train/positional.ts（44 行，poloclub/transformer-explainer `computePositionalEncodings`，
##     MIT, © 2022 Polo Club of Data Science：正弦位置编码）
##   src/train/conv.ts（155 行，cnn-explainer `singleConv`/`singleMaxPooling` 教学卷积内核，
##     补原版 TODO 的零填充 padding；逐格 O(k²) 直译，不做 im2col/FFT 优化）
##
## 与 Godot 现有内核的分工：
##   · BasemapAlgorithms.eval_receptive_field 是「堆叠感受野公式计算器」（rf+(k-1)*jump），
##     本文件的 buildFieldMaps 是 cnn-explainer 的「逐格双向映射表」，语义不同、互不替代；
##   · KnowledgeLabEngine.eval_chapter_2_2_conv 是固定 5×5 教学动画；本文件提供
##     任意 stride/padding/多通道的通用原语（lab-porter 的 CNN 场景可复用交叉验证）。
##
## 可达性说明（lab-pages 2026-12）：源侧 receptiveField.ts 零调用方（team-lead 实证，
## 全仓 grep 仅 train/receptiveField.ts 自身），Godot 侧 CnnLabScene.gd 自带固定 3×3
## 感受野高亮、不依赖本模块——故本文件【不设独立实验 tab】，作为通用原语保留，
## 供 CNN 场景与后续 Transformer 位置编码内容复用；可达性门禁中按「源侧未使用」
## 白名单口径处理（见 tools/verify_reachability.py ORPHAN_ALLOWLIST）。
##
## 知识口径：正弦编码是 Transformer 的**教学基准**；当前主流 LLM（LLaMA/Qwen 等）
## 普遍改用 RoPE，讲到现代模型时必须注明，不要把正弦编码说成「现在就在用的方案」。

# ==============================================================================
# receptiveField.ts —— 双向映射表
# ==============================================================================

static func _field_key(r: int, c: int) -> String:
	return "%d,%d" % [r, c]


## 给定卷积几何参数，构建双向映射表。
## receptive[输出格] = 参与该输出计算的输入格；projective[输入格] = 受该输入影响的输出格。
## 窗口越界（padding 挖空部分）不进映射表——与原版一致。
## 参数非法时返回空表。调用方可接收具体错误，默认走引擎的 push_error。
static func build_field_maps(input_size: int, kernel_size: int, stride: int, padding: int = 0, on_error: Callable = Callable()) -> Dictionary:
	var invalid := kernel_size <= 0 or stride <= 0 or input_size <= 0
	var out_size := 0 if invalid else int(floor(float(input_size + 2 * padding - kernel_size) / float(stride))) + 1
	if out_size <= 0:
		var message := "尺寸/核/步长必须为正" if invalid else "参数下输出为空，检查 kernel/stride/padding"
		if on_error.is_valid():
			on_error.call(message)
		else:
			push_error(message)
		return {}
	var receptive: Dictionary = {}
	var projective: Dictionary = {}
	for orow in out_size:
		for ocol in out_size:
			var cells: Array = []
			for dr in kernel_size:
				for dc in kernel_size:
					var ir := orow * stride - padding + dr
					var ic := ocol * stride - padding + dc
					if ir < 0 or ir >= input_size or ic < 0 or ic >= input_size:
						continue # padding 区不算
					var k := _field_key(ir, ic)
					cells.push_back(k)
					if not projective.has(k):
						projective[k] = []
					(projective[k] as Array).push_back(_field_key(orow, ocol))
			receptive[_field_key(orow, ocol)] = cells
	return {"receptive": receptive, "projective": projective, "outputSize": out_size}


## 感受野：这个输出格「看得见」哪些输入格。
static func receptive_field_of(maps: Dictionary, out_row: int, out_col: int) -> Array:
	var rec: Dictionary = maps.get("receptive", {})
	return rec.get(_field_key(out_row, out_col), [])


## 投射野：这个输入格影响哪些输出格。
static func projective_field_of(maps: Dictionary, in_row: int, in_col: int) -> Array:
	var proj: Dictionary = maps.get("projective", {})
	return proj.get(_field_key(in_row, in_col), [])


## 自检：4×4 输入、3×3 核、stride 1、无 padding → 输出 2×2（与源码自测一致）。
static func receptive_self_test() -> bool:
	var maps := build_field_maps(4, 3, 1, 0)
	var ok_size := int(maps.get("outputSize", 0)) == 2
	var ok_center := (receptive_field_of(maps, 0, 0) as Array).size() == 9 # 角落输出看到 9 个输入
	var corner := (projective_field_of(maps, 0, 0) as Array).size() == 1 # 输入角只影响 1 个输出
	var center := (projective_field_of(maps, 1, 1) as Array).size() == 4 # 中心输入影响全部 4 个输出
	var maps_p := build_field_maps(4, 3, 1, 1) # SAME：输出 4×4
	var ok_pad := int(maps_p.get("outputSize", 0)) == 4 and (projective_field_of(maps_p, 0, 0) as Array).size() == 4
	return ok_size and ok_center and corner and center and ok_pad


# ==============================================================================
# positional.ts —— 正弦位置编码（Vaswani et al., 2017 §3.5）
# ==============================================================================

## 单个 (位置, 维度) 的编码值。偶数维 sin、奇数维 cos，共用同一频率。
## PE(pos, 2i) = sin(pos / 10000^(2⌊i/2⌋/d_model))；dModel 非正 → push_error 返回 NAN。
static func sinusoidal_pe(pos: float, i: int, d_model: int) -> float:
	if d_model <= 0:
		push_error("dModel 必须为正")
		return NAN
	var k := int(floor(float(i) / 2.0))
	var angle := pos / pow(10000.0, float(2 * k) / float(d_model))
	return sin(angle) if i % 2 == 0 else cos(angle)


## 整张编码矩阵 [seqLen][dModel]。seqLen/dModel 非正 → push_error 返回 []。
static func pe_matrix(seq_len: int, d_model: int) -> Array:
	if seq_len <= 0 or d_model <= 0:
		push_error("seqLen/dModel 必须为正")
		return []
	var out: Array = []
	for pos in seq_len:
		var row: Array = []
		for i in d_model:
			row.append(sinusoidal_pe(float(pos), i, d_model))
		out.push_back(row)
	return out


## 自检：PE(0,·) 首维 sin(0)=0、次维 cos(0)=1；偶维对 = sin²+cos²=1。
static func pe_self_test() -> bool:
	var ok0 := sinusoidal_pe(0.0, 0, 4) == 0.0 and absf(sinusoidal_pe(0.0, 1, 4) - 1.0) < 1e-12
	var pos := 3.0
	var even := sinusoidal_pe(pos, 2, 8)
	var odd := sinusoidal_pe(pos, 3, 8)
	var ok_pair := absf(even * even + odd * odd - 1.0) < 1e-9 # 同频率 sin/cos 正交对
	return ok0 and ok_pair


# ==============================================================================
# conv.ts —— 教学级通用卷积原语（cnn-explainer singleConv/singleMaxPooling 移植）
# ==============================================================================

## 零填充：在四周补 padding 圈 0。
static func _pad(mat: Array, padding: int) -> Array:
	if padding == 0:
		return mat
	var n := mat.size()
	var size := n + padding * 2
	var out: Array = []
	for r in size:
		var row: Array = []
		row.resize(size)
		for c in size:
			row[c] = 0.0
		out.push_back(row)
	for r in n:
		var src_row: Array = mat[r]
		for c in n:
			out[r + padding][c + padding] = src_row[c]
	return out


static func _matrix_slice(mat: Array, row_start: int, row_end: int, col_start: int, col_end: int) -> Array:
	var out: Array = []
	for r in range(row_start, row_end):
		var row: Array = []
		var src_row: Array = mat[r]
		for c in range(col_start, col_end):
			row.push_back(src_row[c])
		out.push_back(row)
	return out


static func _matrix_dot(a: Array, b: Array) -> float:
	var sum := 0.0
	for r in a.size():
		var a_row: Array = a[r]
		var b_row: Array = b[r]
		for c in a_row.size():
			sum += float(a_row[c]) * float(b_row[c])
	return sum


static func _matrix_max(mat: Array) -> float:
	var max_v := -INF
	for row_v in mat:
		for v in row_v:
			if float(v) > max_v:
				max_v = float(v)
	return max_v


## 单卷积核 × 单通道：窗口滑动，逐元素点积。
static func single_conv(input: Array, kernel: Array, stride: int = 1, padding: int = 0) -> Array:
	var padded := _pad(input, padding)
	var k := kernel.size()
	var step_size := int(floor(float(padded.size() - k) / float(stride))) + 1
	var result: Array = []
	for r in step_size:
		var row: Array = []
		row.resize(step_size)
		for c in step_size:
			var window := _matrix_slice(padded, r * stride, r * stride + k, c * stride, c * stride + k)
			row[c] = _matrix_dot(window, kernel)
		result.push_back(row)
	return result


## 多通道卷积：每个通道一个核，逐通道卷积后相加，再加标量偏置。
## 通道数与核数不一致 → push_error 返回 []。
static func convolute(channels: Array, kernels: Array, bias: float, stride: int = 1, padding: int = 0) -> Array:
	if channels.size() != kernels.size():
		push_error("通道数 %d 与卷积核数 %d 不一致" % [channels.size(), kernels.size()])
		return []
	var out: Array = []
	for i in channels.size():
		var single := single_conv(channels[i], kernels[i], stride, padding)
		if out.is_empty() and i == 0:
			out = single
		else:
			for r in out.size():
				for c in out[r].size():
					out[r][c] = float(out[r][c]) + float(single[r][c])
	for r in out.size():
		for c in out[r].size():
			out[r][c] = float(out[r][c]) + bias
	return out


static func single_relu(mat: Array) -> Array:
	var out: Array = []
	for row_v in mat:
		var row: Array = []
		for v in row_v:
			row.push_back(maxf(0.0, float(v)))
		out.push_back(row)
	return out


## 2×2 最大池化，stride=2；奇数尺寸按 VALID 丢弃边缘（SAME 先 pad 1）。
static func single_max_pooling(mat: Array, padding_mode: String = "VALID") -> Array:
	var m := mat
	if m.size() % 2 == 1:
		if padding_mode == "SAME":
			m = _pad(m, 1)
		else:
			m = _matrix_slice(m, 0, m.size() - 1, 0, m.size() - 1)
	var step_size := int(floor(float(m.size() - 2) / 2.0)) + 1
	var result: Array = []
	for r in step_size:
		var row: Array = []
		row.resize(step_size)
		for c in step_size:
			row[c] = _matrix_max(_matrix_slice(m, r * 2, r * 2 + 2, c * 2, c * 2 + 2))
		result.push_back(row)
	return result


## 自检：手算样例对拍（4×4 输入 × 3×3 核、stride=1 → 2×2 输出；期望 [[4,7],[7,4]]）。
static func conv_self_test() -> bool:
	var input: Array = [
		[1.0, 2.0, 0.0, 1.0],
		[0.0, 1.0, 3.0, 2.0],
		[2.0, 1.0, 0.0, 0.0],
		[1.0, 0.0, 2.0, 1.0],
	]
	var kernel: Array = [
		[1.0, 0.0, 1.0],
		[0.0, 1.0, 0.0],
		[1.0, 0.0, 1.0],
	]
	# 手算（四个角 + 中心参与点积）：左上窗 1·1+0·1+1·1+2·1+0·1 = 4
	var expected: Array = [[4.0, 7.0], [7.0, 4.0]]
	var got := single_conv(input, kernel, 1, 0)
	var ok := true
	for r in got.size():
		for c in got[r].size():
			if absf(float(got[r][c]) - float(expected[r][c])) >= 1e-9:
				ok = false
	var pooled := single_max_pooling(input)
	var ok_pool := int(pooled[0][0]) == 2 and int(pooled[0][1]) == 3 and int(pooled[1][0]) == 2 and int(pooled[1][1]) == 2
	var padded := single_conv(input, kernel, 1, 1)
	var ok_pad := padded.size() == 4 and int(padded[0][0]) == 2 # (4+2-3)/1+1 = 4
	return ok and ok_pool and ok_pad