class_name DataGenerators
extends RefCounted
## 教学数据集生成器 —— 对应 Three.js 源：
##   src/train/datasets.ts（149 行，tensorflow/playground `src/dataset.ts` Apache-2.0 移植）
##   src/train/moons.ts（61 行，双月内置数据集）
##   src/train/features.ts（54 行，playground INPUTS 特征工程表）
##
## 六大数据生成器（moons / spiral / circle / xor / gauss + planeFor）全部确定性 by seed、
## 完全离线。mulberry32 与 Box–Muller 正态分布按源文件逐位对齐（含随机数消耗顺序——
## 每个生成器内 rand() 的调用次序与 TS 源码一致，保证同 seed 同输出）。
##
## features.ts 一并收编于此（playground 数据侧配套：特征变换不重建数据，
## 只把 2D 点「换一种描述」），供 FreezePlan / NnTrainer 使用。

const DATASET_PLANE: Dictionary = {"minX": -3.2, "maxX": 3.2, "minY": -3.2, "maxY": 3.2}

## 双月专属坐标窗（moons.ts PLANE，模型网格与画布 painter 共用）。
const MOONS_PLANE: Dictionary = {"minX": -1.8, "maxX": 2.6, "minY": -1.7, "maxY": 1.7}

const DATASET_LABELS: Dictionary = {
	"moons": "双月",
	"spiral": "螺旋",
	"circle": "圆环",
	"xor": "异或",
	"gauss": "双高斯",
}

# ==============================================================================
# 确定性随机源（mulberry32，与 datasets.ts / moons.ts / nnTrainer.ts / freezePlan.ts 同款）
# ==============================================================================

class Mulberry32:
	extends RefCounted
	var _a: int

	func _init(seed: int) -> void:
		_a = seed & 0xFFFFFFFF

	## JS: a += 0x6d2b79f5; t = imul(t ^ (t>>>15), t|1); t ^= t + imul(t ^ (t>>>7), t|61);
	## return ((t ^ (t>>>14)) >>> 0) / 4294967296
	## 所有中间量保持 uint32（[0, 2^32)）——JS 的 >>> 是逻辑右移，GDScript 的 >>
	## 对负数是算术右移，故绝不带着符号中间量做移位。
	func next() -> float:
		_a = (_a + 0x6d2b79f5) & 0xFFFFFFFF
		var t := _a
		t = _imul_u32(t ^ (t >> 15), t | 1)
		t = t ^ ((t + _imul_u32(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF)
		return float((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

	## Math.imul 的无掩码等价：返回低 32 位（uint32 语义）。
	static func _imul_u32(x: int, y: int) -> int:
		return ((x & 0xFFFFFFFF) * (y & 0xFFFFFFFF)) & 0xFFFFFFFF


## Box–Muller 正态（datasets.ts gaussian / moons.ts gaussian 同款）。
## u = max(rand(), 1e-9); v = rand(); sqrt(-2 ln u) * cos(2π v)。每次消耗 2 个随机数。
static func gaussian(rand_fn: Mulberry32) -> float:
	var u := maxf(rand_fn.next(), 1e-9)
	var v := rand_fn.next()
	return sqrt(-2.0 * log(u)) * cos(2.0 * PI * v)


static func uniform(rand_fn: Mulberry32, min_v: float, max_v: float) -> float:
	return min_v + rand_fn.next() * (max_v - min_v)


# ==============================================================================
# moons.ts —— makeMoons
# ==============================================================================

## 两条交错双月：线性分类器 visibly fail，决策边界即课程。
## 随机消耗顺序与源码一致：每点 theta=rand()，随后 x/y 各一个 gaussian。
static func make_moons(count: int = 600, noise: float = 0.12, seed: int = 7) -> Dictionary:
	var rand_fn := Mulberry32.new(seed)
	var xs: Array = []
	var labels: Array = []
	for i in count:
		var half := i % 2
		var theta := rand_fn.next() * PI
		var r := 1.15
		var x: float
		var y: float
		if half == 0:
			x = cos(theta) * r
			y = sin(theta) * r
		else:
			x = 1.0 - cos(theta) * r
			y = 0.45 - sin(theta) * r
		xs.push_back([x + gaussian(rand_fn) * noise, y + gaussian(rand_fn) * noise])
		labels.push_back(half)
	return {"xs": xs, "labels": labels}


# ==============================================================================
# datasets.ts —— spiral / circle / xor / gauss
# ==============================================================================

## 两条交错螺旋——「线性模型永远做不到」的数据集。
## 每点消耗顺序：t 的 gaussian → x 噪声 gaussian → y 噪声 gaussian（与 TS 数组字面量求值次序一致）。
static func _classify_spiral_data(count: int, noise: float, rand_fn: Mulberry32) -> Dictionary:
	var n := int(floor(float(count) / 2.0))
	var xs: Array = []
	var labels: Array = []
	for i in n:
		var r := (float(i) / float(n)) * 3.0
		var base := 1.75 * (float(i) / float(n)) * 2.0 * PI
		for side in 2:
			var t := base + (PI if side == 1 else 0.0) + gaussian(rand_fn) * noise * 1.6
			var gx := gaussian(rand_fn)
			var gy := gaussian(rand_fn)
			xs.push_back([r * sin(t) + gx * noise * 0.35, r * cos(t) + gy * noise * 0.35])
			labels.push_back(side)
	return {"xs": xs, "labels": labels}


## 内圆盘 vs 外圆环——任何线性特征集都无解。
static func _classify_circle_data(count: int, noise: float, rand_fn: Mulberry32) -> Dictionary:
	var n := int(floor(float(count) / 2.0))
	var xs: Array = []
	var labels: Array = []
	var inner := 1.1
	var outer := 2.3
	for i in n:
		var angle := rand_fn.next() * 2.0 * PI
		var r_inner := uniform(rand_fn, 0.0, inner * (1.0 - noise * 0.35))
		var g1 := gaussian(rand_fn)
		var g2 := gaussian(rand_fn)
		xs.push_back([r_inner * cos(angle) + g1 * noise * 0.2, r_inner * sin(angle) + g2 * noise * 0.2])
		labels.push_back(0)
	for i in n:
		var angle := rand_fn.next() * 2.0 * PI
		var r_outer := uniform(rand_fn, outer * (1.0 - noise * 0.12), outer * (1.0 + noise * 0.18))
		var g1 := gaussian(rand_fn)
		var g2 := gaussian(rand_fn)
		xs.push_back([r_outer * cos(angle) + g1 * noise * 0.2, r_outer * sin(angle) + g2 * noise * 0.2])
		labels.push_back(1)
	return {"xs": xs, "labels": labels}


## XOR 象限——历史上逼出隐藏层的数据集。标签用含噪后的 x*y 判定（与源码一致）。
static func _classify_xor_data(count: int, noise: float, rand_fn: Mulberry32) -> Dictionary:
	var xs: Array = []
	var labels: Array = []
	var pad := 0.35
	for i in count:
		var x := uniform(rand_fn, -3.0 + pad, 3.0 - pad) + gaussian(rand_fn) * noise * 0.12
		var y := uniform(rand_fn, -3.0 + pad, 3.0 - pad) + gaussian(rand_fn) * noise * 0.12
		xs.push_back([x, y])
		labels.push_back(1 if x * y >= 0.0 else 0)
	return {"xs": xs, "labels": labels}


## 两个高斯团——「线性模型够用」的基线。
static func _classify_two_gauss_data(count: int, noise: float, rand_fn: Mulberry32) -> Dictionary:
	var n := int(floor(float(count) / 2.0))
	var xs: Array = []
	var labels: Array = []
	var sigma := 0.85 + noise * 2.4
	var centers: Array = [[-1.6, -1.6], [1.6, 1.6]]
	for i in n:
		for c in 2:
			var center: Array = centers[c]
			var g1 := gaussian(rand_fn)
			var g2 := gaussian(rand_fn)
			xs.push_back([float(center[0]) + g1 * sigma, float(center[1]) + g2 * sigma])
			labels.push_back(c)
	return {"xs": xs, "labels": labels}


## 统一入口：kind ∈ {moons, spiral, circle, xor, gauss}。
## 注意 moons 分支与源码一致——makeMoons 内部自建 mulberry32(seed)，不复用外层 rand。
static func build_dataset(kind: String, count: int = 600, noise: float = 0.12, seed: int = 7) -> Dictionary:
	var rand_fn := Mulberry32.new(seed)
	match kind:
		"spiral":
			return _classify_spiral_data(count, noise, rand_fn)
		"circle":
			return _classify_circle_data(count, noise, rand_fn)
		"xor":
			return _classify_xor_data(count, noise, rand_fn)
		"gauss":
			return _classify_two_gauss_data(count, noise, rand_fn)
		_:
			return make_moons(count, noise, seed)


static func plane_for(_kind: String) -> Dictionary:
	return DATASET_PLANE


# ==============================================================================
# features.ts —— INPUT_FEATURES 特征工程表（手工特征 vs 自动学特征实验台）
# ==============================================================================

## key → {label, hint, f(x, y)}。下标风格显示名与 playground 一致。
const INPUT_FEATURES: Array = [
	{"key": "x1", "label": "X₁", "hint": "横坐标本身：线性特征"},
	{"key": "x2", "label": "X₂", "hint": "纵坐标本身：线性特征"},
	{"key": "x1sq", "label": "X₁²", "hint": "到 y 轴距离的度量，解圆环的关键"},
	{"key": "x2sq", "label": "X₂²", "hint": "到 x 轴距离的度量，解圆环的关键"},
	{"key": "x1x2", "label": "X₁X₂", "hint": "象限符号，解 XOR 的关键"},
	{"key": "sinx1", "label": "sin(X₁)", "hint": "周期特征"},
	{"key": "siny", "label": "sin(X₂)", "hint": "周期特征"},
]


static func _feature_value(key: String, x: float, y: float) -> float:
	match key:
		"x1":
			return x
		"x2":
			return y
		"x1sq":
			return x * x
		"x2sq":
			return y * y
		"x1x2":
			return x * y
		"sinx1":
			return sin(x)
		"siny":
			return sin(y)
		_:
			return 0.0


## 把一个 2D 点按勾选特征变换成网络输入向量（未知 key → 0，与源码 feature ? f : 0 一致）。
static func transform_point(point: Array, keys: Array) -> Array:
	var x := float(point[0])
	var y := float(point[1])
	var out: Array = []
	for key_v in keys:
		out.push_back(_feature_value(str(key_v), x, y))
	return out


## 批量变换（训练集 / 边界网格共用同一实现）。keys 为空时原版 throw → push_error 返回 []。
static func transform_points(points: Array, keys: Array) -> Array:
	if keys.is_empty():
		push_error("至少保留一个输入特征")
		return []
	var out: Array = []
	for point_v in points:
		out.push_back(transform_point(point_v as Array, keys))
	return out


static func is_feature_key(value: String) -> bool:
	for feat_v in INPUT_FEATURES:
		if str((feat_v as Dictionary)["key"]) == value:
			return true
	return false