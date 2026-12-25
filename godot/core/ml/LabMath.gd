class_name LabMath
extends RefCounted
## Pure static math kernel for the 3D experimental lab scenes (Godot port).
## Source (read-only): web/src/scene3d/
##   - scenes/cnn/featureGrid.ts + CnnScene.ts        -> CNN section
##   - scenes/lossTerrain/terrain.ts                  -> Terrain section
##   - scenes/lossTerrain/simulation.ts               -> Simulation section
##   - scenes/lossTerrain/LossTerrainScene.ts         -> optimizer ghost step + scene constants
##   - scenes/neuralNet/NeuralNetScene.ts             -> NeuralNet section
##   - scenes/pipeline/PipelineScene.ts               -> Pipeline section
##   - manager/CameraDirector.ts                      -> CameraDirector section
##   - manager/Scene3DManager.ts + MobileRenderScale.ts -> render-scale section
## Scene classes must NEVER re-implement these formulas (project rule).

# ==============================================================================
# Shared helpers (shared/utils.ts clamp / smoothstep)
# ==============================================================================

static func clamp01(x: float) -> float:
	return clampf(x, 0.0, 1.0)

static func _smoothstep_range(a: float, b: float, x: float) -> float:
	if is_equal_approx(a, b):
		return 0.0 if x < a else 1.0
	var t := clamp01((x - a) / (b - a))
	return t * t * (3.0 - 2.0 * t)

static func signf_safe(x: float) -> float:
	if x > 0.0:
		return 1.0
	if x < 0.0:
		return -1.0
	return 0.0

# ==============================================================================
# CNN section — port of scenes/cnn/featureGrid.ts + CnnScene.ts timeline
# ==============================================================================

## 8×8 hand-drawn digit "3" (featureGrid.ts DIGIT).
const CNN_DIGIT_8X8: Array = [
	[0, 0, 1, 1, 1, 1, 0, 0],
	[0, 1, 0, 0, 0, 0, 1, 0],
	[0, 0, 0, 0, 0, 0, 1, 0],
	[0, 0, 1, 1, 1, 1, 0, 0],
	[0, 0, 0, 0, 0, 0, 1, 0],
	[0, 1, 0, 0, 0, 0, 1, 0],
	[0, 0, 1, 1, 1, 1, 0, 0],
	[0, 0, 0, 0, 0, 0, 0, 0],
]

## Sobel-Y edge kernel (featureGrid.ts KERNEL).
const CNN_SOBEL_KERNEL: Array = [
	[-1, -2, -1],
	[0, 0, 0],
	[1, 2, 1],
]

# CnnScene.ts layout constants
const CNN_CELL := 0.42
const CNN_GAP := 0.56
const CNN_BASE_Y := 2.45
const CNN_LAYER_X: Array = [-4.5, -0.6, 2.7]
const CNN_OUTPUT_X := 5.6

# CnnScene.ts storyboard timeline (seconds)
const CNN_KERNEL_VISIBLE_T := 3.0
const CNN_SCAN_START_T := 9.0
const CNN_SCAN_SPAN_T := 8.5
const CNN_POOL_SMOOTH_A := 18.0
const CNN_POOL_SMOOTH_B := 25.0
const CNN_OUTPUT_DENSE_A := 25.0
const CNN_OUTPUT_DENSE_B := 29.0
const CNN_LINK_A := 24.0
const CNN_LINK_B := 29.0
const CNN_FLOW_A := 8.6
const CNN_FLOW_B := 10.0
const CNN_FLOW_OUT_A := 29.0
const CNN_FLOW_OUT_B := 31.0
const CNN_OUTPUT_LOGITS: Array = [0.92, 0.18, 0.07]

## Real Sobel convolution response at one 3×3 window (featureGrid.ts convolve).
static func cnn_convolve_at(row: int, col: int) -> float:
	var digit: Array = CNN_DIGIT_8X8
	var kernel: Array = CNN_SOBEL_KERNEL
	var sum := 0.0
	for u in range(3):
		var row_arr: Array = digit[row + u] if row + u < digit.size() else []
		for v in range(3):
			var px: float = float(row_arr[col + v]) if col + v < (row_arr as Array).size() else 0.0
			sum += px * float((kernel[u] as Array)[v])
	return minf(1.0, absf(sum) / 4.0)

## 6×6 Conv feature map (featureGrid.ts `features`).
static func cnn_feature_map() -> Array:
	var out: Array = []
	for r in range(6):
		var row: Array = []
		for c in range(6):
			row.append(cnn_convolve_at(r, c))
		out.append(row)
	return out

## 4×4 adaptive max-pool of the 6×6 map (featureGrid.ts `pooled`).
## Bins cover [floor(6i/4), ceil(6(i+1)/4)) — windows start at 0,1,3,4.
static func cnn_pooled_map() -> Array:
	var feats: Array = cnn_feature_map()
	var out: Array = []
	for r in range(4):
		var row: Array = []
		for c in range(4):
			var y := int(floor(float(r) * 6.0 / 4.0))
			var x := int(floor(float(c) * 6.0 / 4.0))
			var m := maxf(maxf(float(feats[y][x]), float(feats[y][x + 1])),
				maxf(float(feats[y + 1][x]), float(feats[y + 1][x + 1])))
			row.append(m)
		out.append(row)
	return out

## Kernel scan index over the 36 Conv positions (CnnScene.ts scanIndex).
## Returns -1 before the scan starts, otherwise 0..36.
static func cnn_scan_index(t: float) -> int:
	if t < CNN_SCAN_START_T:
		return -1
	var progress := clamp01((t - CNN_SCAN_START_T) / CNN_SCAN_SPAN_T)
	return int(floor(progress * 36.0))

## Scan index -> Conv feature cell (row, col), clamped like CnnScene.updateKernel.
static func cnn_scan_rowcol(index: int) -> Vector2i:
	if index < 0:
		return Vector2i.ZERO
	return Vector2i(mini(5, int(floor(float(index) / 6.0))), mini(5, index % 6))

## World position of a cell inside an `size`×`size` plane (CnnScene.cellPosition).
static func cnn_cell_position(center_x: float, size: int, row: int, col: int) -> Vector3:
	return Vector3(
		center_x + (float(col) - float(size - 1) * 0.5) * CNN_GAP,
		CNN_BASE_Y + (float(size - 1) * 0.5 - float(row)) * CNN_GAP,
		0.02
	)

## Input cell -> Conv feature cell (CnnScene.onPointerDown focus mapping).
static func cnn_feature_cell_for(row: int, col: int) -> Vector2i:
	return Vector2i(clampi(row - 1, 0, 5), clampi(col - 1, 0, 5))

## Feature-cell reveal flag during the scan (CnnScene.updateCells).
static func cnn_feature_reveal(row: int, col: int, scan_index: int) -> float:
	if scan_index < 0:
		return 0.0
	return 1.0 if row * 6 + col <= scan_index else 0.0

# ==============================================================================
# Terrain section — port of scenes/lossTerrain/terrain.ts
# Analytic teaching surfaces on the normalised parameter plane x,y ∈ [-7.2, 7.2].
# ==============================================================================

const TERRAIN_RANGE := 7.2
const TERRAIN_GRAD_EPS := 0.012
const TERRAIN_HEIGHT_SCALE := 0.06
const TERRAIN_ORDER: Array = ["bowl", "basins", "canyon", "plateau"]

static func terrain_ripple(x: float, y: float) -> float:
	return 0.35 * sin(0.85 * x) * cos(0.72 * y) * exp(-0.035 * (x * x + y * y))

static func terrain_bowl(x: float, y: float) -> float:
	return 0.5 * 2.2 * (x * x + y * y) + terrain_ripple(x, y) + 0.6

static func terrain_basins(x: float, y: float) -> float:
	# Soft-min of two quadratic wells → smooth ridge between two local minima.
	var d1 := (x + 2.9) * (x + 2.9) + (y - 1.9) * (y - 1.9)
	var d2 := (x - 3.1) * (x - 3.1) + (y + 2.4) * (y + 2.4)
	var h1 := 1.05 * d1
	var h2 := 1.05 * d2 + 2.6
	var temp := 0.85
	var merged := -temp * log(exp(-h1 / temp) + exp(-h2 / temp))
	return merged + 0.4 + terrain_ripple(x, y) * 0.8

static func terrain_canyon(x: float, y: float) -> float:
	# Meandering steep-walled valley: ill-conditioned curvature along x.
	var u := x - 0.9 * sin(0.5 * y)
	return (
		0.5 * 6.4 * u * u
		+ 0.06 * y * y
		- 0.5 * y
		+ 1.2
		+ 0.25 * sin(0.9 * u) * exp(-0.02 * y * y)
	)

static func terrain_plateau(x: float, y: float) -> float:
	var r2 := x * x + y * y
	return 0.5 * 0.55 * r2 + 2.4 * tanh(0.1 * r2) - 1.4 + 1.6 + terrain_ripple(x, y) * 0.4

static func _terrain_height_fn(kind: String) -> Callable:
	match kind:
		"basins":
			return terrain_basins
		"canyon":
			return terrain_canyon
		"plateau":
			return terrain_plateau
		_:
			return terrain_bowl

## Central-difference gradient (terrain.ts centralGradient) — eps 0.012.
static func terrain_gradient(kind: String, x: float, y: float) -> Vector2:
	var fn := _terrain_height_fn(kind)
	var eps := TERRAIN_GRAD_EPS
	var gx: float = (fn.call(x + eps, y) - fn.call(x - eps, y)) / (2.0 * eps)
	var gy: float = (fn.call(x, y + eps) - fn.call(x, y - eps)) / (2.0 * eps)
	return Vector2(gx, gy)

static func terrain_height(kind: String, x: float, y: float) -> float:
	return _terrain_height_fn(kind).call(x, y)

static var _terrain_minimum_cache: Dictionary = {}

## Coarse 72-step grid scan for the teaching minimum (terrain.ts findMinimum).
static func terrain_find_minimum(kind: String) -> Vector2:
	if _terrain_minimum_cache.has(kind):
		return _terrain_minimum_cache[kind] as Vector2
	var fn := _terrain_height_fn(kind)
	var best := Vector2.ZERO
	var best_value := INF
	var steps := 72
	for i in range(steps + 1):
		var x := -TERRAIN_RANGE + (2.0 * TERRAIN_RANGE * float(i)) / float(steps)
		for j in range(steps + 1):
			var y := -TERRAIN_RANGE + (2.0 * TERRAIN_RANGE * float(j)) / float(steps)
			var value: float = fn.call(x, y)
			if value < best_value:
				best_value = value
				best = Vector2(x, y)
	_terrain_minimum_cache[kind] = best
	return best

static var _terrain_profile_cache: Dictionary = {}

## Full terrain profile dictionary (terrain.ts makeProfile + TERRAINS registry).
static func terrain_profile(kind: String) -> Dictionary:
	var key := "bowl" if not TERRAIN_ORDER.has(kind) else kind
	if _terrain_profile_cache.has(key):
		return _terrain_profile_cache[key] as Dictionary
	var start := Vector2.ZERO
	var meta_name := "光滑碗"
	var caption := "凸问题：只有一个谷底"
	match key:
		"basins":
			start = Vector2(5.4, 4.4)
			meta_name = "多盆地"
			caption = "两个洼地，中间隔着一道山脊"
		"canyon":
			start = Vector2(4.8, -4.2)
			meta_name = "峡谷"
			caption = "两壁很陡，谷底很窄"
		"plateau":
			start = Vector2(5.4, 4.2)
			meta_name = "高原"
			caption = "中间平缓，梯度接近 0"
		_:
			start = Vector2(5.5, 4.2)
	var profile := {
		"kind": key,
		"name": meta_name,
		"caption": caption,
		"range": TERRAIN_RANGE,
		"height_scale": TERRAIN_HEIGHT_SCALE,
		"start": start,
		"minimum": terrain_find_minimum(key),
	}
	_terrain_profile_cache[key] = profile
	return profile

# ==============================================================================
# Simulation section — port of scenes/lossTerrain/simulation.ts
# ==============================================================================

const SIM_STEPS_PER_SECOND := 4
const SIM_CHAPTER_DURATION := 72
const SIM_TOTAL_STEPS := SIM_CHAPTER_DURATION * SIM_STEPS_PER_SECOND

## Chapter 1.3 storyboard (simulation.ts SCRIPT). Each segment restarts from the
## same hillside so one variable at a time stays legible.
const SIM_SCRIPT: Array = [
	{"t": 0.0, "lr": 0.01, "reset": true},
	{"t": 12.0, "lr": 0.0015, "reset": true, "mark": true, "note": "步子调得很小"},
	{"t": 20.0, "lr": 0.86, "reset": true, "mark": true, "note": "步子明显过大"},
	{"t": 28.0, "lr": 1.05, "reset": true, "mark": true, "note": "步子再大一点"},
	{"t": 34.0, "lr": 0.35, "reset": true, "mark": true, "note": "换回合适的步子"},
	{"t": 36.0, "lr": 0.24},
	{"t": 38.0, "lr": 0.16},
	{"t": 40.0, "lr": 0.1},
	{"t": 42.0, "lr": 0.06},
	{"t": 50.0, "lr": 0.24, "terrain": "canyon", "reset": true, "mark": true, "note": "换到峡谷地形"},
	{"t": 60.0, "lr": 0.06, "mark": true, "note": "把步子收小"},
]

## The plotted trace restarts at the most recent scripted reset (traceStartAt).
static func sim_trace_start_at(t: float) -> float:
	var start := 0.0
	for point_v in SIM_SCRIPT:
		var point: Dictionary = point_v as Dictionary
		if float(point["t"]) > t:
			break
		if bool(point.get("reset", false)):
			start = float(point["t"])
	return start

static func sim_lr_at(t: float) -> float:
	var lr := float((SIM_SCRIPT[0] as Dictionary)["lr"])
	for point_v in SIM_SCRIPT:
		var point: Dictionary = point_v as Dictionary
		if float(point["t"]) <= t + 1e-6:
			lr = float(point["lr"])
		else:
			break
	return lr

static func sim_terrain_at(t: float) -> String:
	var terrain := "bowl"
	for point_v in SIM_SCRIPT:
		var point: Dictionary = point_v as Dictionary
		if float(point["t"]) <= t + 1e-6 and point.has("terrain"):
			terrain = str(point["terrain"])
	return terrain

static func sim_script_point_at(t: float) -> Dictionary:
	var current: Dictionary = SIM_SCRIPT[0] as Dictionary
	for point_v in SIM_SCRIPT:
		var point: Dictionary = point_v as Dictionary
		if float(point["t"]) <= t + 1e-6:
			current = point
		else:
			break
	return current

## ≥3 sign flips of the velocity history mark the run as oscillating.
static func sim_status_of_sign_flips(vx_history: Array) -> bool:
	var flips := 0
	for i in range(1, vx_history.size()):
		if float(vx_history[i]) * float(vx_history[i - 1]) < 0.0:
			flips += 1
	return flips >= 3

## Core integrator (simulation.ts integrate). momentum-blended SGD on the
## teaching surface; after a blow-up the run freezes at its last finite point
## until the next scripted reset (it must NOT terminate the storyboard).
## lr_fn(step)->float, terrain_fn(step)->String, reset_steps: Array[int].
static func sim_integrate(
	steps: int,
	lr_fn: Callable,
	terrain_fn: Callable,
	start: Vector2,
	momentum: float,
	reset_steps: Array = []
) -> Dictionary:
	var samples: Array = []
	var profile_kind := str(terrain_fn.call(0))
	var x := start.x
	var y := start.y
	var vx := 0.0
	var vy := 0.0
	var diverged := false
	var last_valid_x := x
	var last_valid_y := y
	var divergence_steps: Array = []
	var vx_history: Array = []
	var reset_set: Dictionary = {}
	for rs in reset_steps:
		reset_set[int(rs)] = true

	for step in range(steps + 1):
		var next_kind := str(terrain_fn.call(step))
		profile_kind = next_kind
		if reset_set.has(step):
			var prof := terrain_profile(profile_kind)
			x = (prof["start"] as Vector2).x
			y = (prof["start"] as Vector2).y
			vx = 0.0
			vy = 0.0
			diverged = false
			last_valid_x = x
			last_valid_y = y
			vx_history.clear()

		var rate := float(lr_fn.call(step))

		if diverged:
			samples.append({
				"step": step,
				"t": float(step) / float(SIM_STEPS_PER_SECOND),
				"x": last_valid_x,
				"y": last_valid_y,
				"loss": NAN,
				"grad_norm": NAN,
				"lr": rate,
				"terrain": profile_kind,
				"status": "diverged",
			})
			continue

		var g := terrain_gradient(profile_kind, x, y)
		var grad_norm := g.length()
		var loss := terrain_height(profile_kind, x, y)
		var range_v := float((terrain_profile(profile_kind)["range"]))

		if not is_finite(loss) or loss > 1500.0 \
				or absf(x) > range_v * 2.6 or absf(y) > range_v * 2.6:
			diverged = true
			divergence_steps.append(step)
			last_valid_x = x
			last_valid_y = y

		var status := "ok"
		if diverged:
			status = "diverged"
		elif sim_status_of_sign_flips(vx_history):
			status = "oscillating"

		samples.append({
			"step": step,
			"t": float(step) / float(SIM_STEPS_PER_SECOND),
			"x": x,
			"y": y,
			"loss": NAN if status == "diverged" else loss,
			"grad_norm": grad_norm if is_finite(grad_norm) else NAN,
			"lr": rate,
			"terrain": profile_kind,
			"status": status,
		})

		if status == "diverged":
			continue

		vx = momentum * vx - rate * g.x
		vy = momentum * vy - rate * g.y
		x += vx
		y += vy
		vx_history.append(vx)
		if vx_history.size() > 12:
			vx_history.pop_front()

	return {
		"samples": samples,
		"divergence_steps": divergence_steps,
		"diverged_at": int(divergence_steps[0]) if not divergence_steps.is_empty() else -1,
	}

## Storyboard run (simulation.ts simulateGuided) with lr-change & NaN bookmarks.
static func sim_simulate_guided() -> Dictionary:
	var reset_steps: Array = []
	var bookmarks: Array = []
	var last_terrain := "bowl"
	for point_v in SIM_SCRIPT:
		var point: Dictionary = point_v as Dictionary
		var step := int(round(float(point["t"]) * float(SIM_STEPS_PER_SECOND)))
		if bool(point.get("reset", false)):
			reset_steps.append(step)
		if bool(point.get("mark", false)):
			bookmarks.append({
				"step": step,
				"kind": "lr-change",
				"note": "%s · lr %.3f" % [str(point.get("note", "调整步子")), float(point["lr"])],
			})
		if point.has("terrain") and str(point["terrain"]) != last_terrain:
			last_terrain = str(point["terrain"])

	var result := sim_integrate(
		SIM_TOTAL_STEPS,
		func(step: int) -> float: return sim_lr_at(float(step) / float(SIM_STEPS_PER_SECOND)),
		func(step: int) -> String: return sim_terrain_at(float(step) / float(SIM_STEPS_PER_SECOND)),
		(terrain_profile("bowl")["start"] as Vector2),
		0.0,
		reset_steps
	)
	var div_steps: Array = result["divergence_steps"] as Array
	for i in range(div_steps.size()):
		bookmarks.append({
			"step": int(div_steps[i]),
			"kind": "nan",
			"note": "第一次 NaN：小车飞出了地图" if i == 0 else "又发散了：步子仍然太大",
		})
	return {
		"samples": result["samples"],
		"bookmarks": bookmarks,
		"diverged_at": int(result["diverged_at"]),
		"terrain": last_terrain,
		"guided": true,
	}

## Free-experiment run (simulation.ts simulateManual).
static func sim_simulate_manual(terrain_kind: String, lr: float, momentum: float, start: Vector2) -> Dictionary:
	var kind := "bowl" if not TERRAIN_ORDER.has(terrain_kind) else terrain_kind
	var profile := terrain_profile(kind)
	var start_point := start if start.length_squared() > 0.0 else (profile["start"] as Vector2)
	var result := sim_integrate(
		SIM_TOTAL_STEPS,
		func(_step: int) -> float: return lr,
		func(_step: int) -> String: return kind,
		start_point,
		momentum
	)
	var bookmarks: Array = []
	var div_steps: Array = result["divergence_steps"] as Array
	for i in range(div_steps.size()):
		bookmarks.append({
			"step": int(div_steps[i]),
			"kind": "nan",
			"note": "第一次 NaN：步子太大，发散了" if i == 0 else "又发散了：再把步子调小",
		})
	return {
		"samples": result["samples"],
		"bookmarks": bookmarks,
		"diverged_at": int(result["diverged_at"]),
		"terrain": kind,
		"guided": false,
	}

## Nearest-sample lookup (simulation.ts sampleAt).
static func sim_sample_at(samples: Array, step: int) -> Dictionary:
	if samples.is_empty():
		return {
			"step": 0, "t": 0.0, "x": 0.0, "y": 0.0,
			"loss": NAN, "grad_norm": NAN, "lr": 0.0,
			"terrain": "bowl", "status": "ok",
		}
	var index := clampi(int(round(float(step))), 0, samples.size() - 1)
	return samples[index] as Dictionary

# ==============================================================================
# Optimizer section — SGD / Momentum / RMSProp / AdamW traces on the teaching
# surface + early-stopping checkpoint (LossTerrainScene experiment layers;
# formulas follow src/train/autograd.ts & the ch2.7 optimizer race).
# ==============================================================================

const OPTIMIZER_ORDER: Array = ["sgd", "momentum", "rmsprop", "adamw"]
const OPTIMIZER_LABELS: Dictionary = {
	"sgd": "SGD",
	"momentum": "Momentum",
	"rmsprop": "RMSProp",
	"adamw": "AdamW",
}
const OPT_BETA1 := 0.9
const OPT_BETA2 := 0.999
const OPT_EPS := 1e-8
const OPT_WEIGHT_DECAY := 0.01
const OPT_GHOST_STEP_INTERVAL := 0.11 # ≈9 SGD steps/s for the ghost-ball layer

## One descent step per optimizer kind. Returns the new (x, y).
static func optimizer_step(
	kind: String,
	x: float,
	y: float,
	grad: Vector2,
	lr: float,
	state: Dictionary,
	momentum: float = 0.0
) -> Vector2:
	match kind:
		"momentum":
			var vx := float(state.get("vx", 0.0)) * momentum - lr * grad.x
			var vy := float(state.get("vy", 0.0)) * momentum - lr * grad.y
			state["vx"] = vx
			state["vy"] = vy
			return Vector2(x + vx, y + vy)
		"rmsprop":
			var sx := float(state.get("sx", 0.0)) * 0.9 + 0.1 * grad.x * grad.x
			var sy := float(state.get("sy", 0.0)) * 0.9 + 0.1 * grad.y * grad.y
			state["sx"] = sx
			state["sy"] = sy
			return Vector2(
				x - lr * grad.x / (sqrt(sx) + OPT_EPS),
				y - lr * grad.y / (sqrt(sy) + OPT_EPS)
			)
		"adamw":
			var k := int(state.get("k", 0)) + 1
			state["k"] = k
			var mx := float(state.get("mx", 0.0)) * OPT_BETA1 + (1.0 - OPT_BETA1) * grad.x
			var my := float(state.get("my", 0.0)) * OPT_BETA1 + (1.0 - OPT_BETA1) * grad.y
			var vxx := float(state.get("vxx", 0.0)) * OPT_BETA2 + (1.0 - OPT_BETA2) * grad.x * grad.x
			var vyy := float(state.get("vyy", 0.0)) * OPT_BETA2 + (1.0 - OPT_BETA2) * grad.y * grad.y
			state["mx"] = mx
			state["my"] = my
			state["vxx"] = vxx
			state["vyy"] = vyy
			var mh_x := mx / (1.0 - pow(OPT_BETA1, float(k)))
			var mh_y := my / (1.0 - pow(OPT_BETA1, float(k)))
			var vh_x := vxx / (1.0 - pow(OPT_BETA2, float(k)))
			var vh_y := vyy / (1.0 - pow(OPT_BETA2, float(k)))
			return Vector2(
				x - lr * (mh_x / (sqrt(vh_x) + OPT_EPS) + OPT_WEIGHT_DECAY * x),
				y - lr * (mh_y / (sqrt(vh_y) + OPT_EPS) + OPT_WEIGHT_DECAY * y)
			)
		_: # plain SGD
			return Vector2(x - lr * grad.x, y - lr * grad.y)

## Full trajectory of one optimizer on one teaching surface.
## Returns {positions, losses, final_loss, diverged, steps_done}.
static func optimizer_trace(
	kind: String,
	terrain_kind: String,
	lr: float,
	steps: int,
	start: Vector2,
	momentum: float = 0.0
) -> Dictionary:
	var key := "bowl" if not TERRAIN_ORDER.has(terrain_kind) else terrain_kind
	var range_v := float((terrain_profile(key)["range"]))
	var positions: Array = []
	var losses: Array = []
	var x := start.x
	var y := start.y
	var state := {}
	var diverged := false
	var steps_done := 0
	for step in range(steps + 1):
		var loss := terrain_height(key, x, y)
		if not is_finite(loss) or loss > 1500.0 \
				or absf(x) > range_v * 2.6 or absf(y) > range_v * 2.6:
			diverged = true
			positions.append(Vector2(x, y))
			losses.append(NAN)
			continue
		positions.append(Vector2(x, y))
		losses.append(loss)
		steps_done = step
		var g := terrain_gradient(key, x, y)
		var nxt := optimizer_step(kind, x, y, g, lr, state, momentum)
		x = nxt.x
		y = nxt.y
	return {
		"kind": kind,
		"terrain": key,
		"positions": positions,
		"losses": losses,
		"final_loss": float(losses[losses.size() - 1]) if not losses.is_empty() else NAN,
		"diverged": diverged,
		"steps_done": steps_done,
	}

## Shape an optimizer_trace into the SimSample schema consumed by the loss
## terrain scene (set_progress / build_trail contract).
static func optimizer_run_samples(trace: Dictionary, lr: float) -> Array:
	var samples: Array = []
	var positions: Array = trace["positions"] as Array
	var losses: Array = trace["losses"] as Array
	var terrain := str(trace["terrain"])
	for i in range(positions.size()):
		var p: Vector2 = positions[i]
		var loss: float = losses[i]
		var diverged := bool(trace["diverged"]) and i == positions.size() - 1
		samples.append({
			"step": i,
			"t": float(i) / float(SIM_STEPS_PER_SECOND),
			"x": p.x,
			"y": p.y,
			"loss": loss,
			"grad_norm": terrain_gradient(terrain, p.x, p.y).length(),
			"lr": lr,
			"terrain": terrain,
			"status": "diverged" if diverged else "ok",
		})
	return samples

## Early-stopping checkpoint: earliest minimum of the validation-loss curve
## (consistent with KnowledgeLabEngine ch3.3 / CompanionTrainingEngine semantics).
static func early_stop_checkpoint(val_losses: Array, _patience: int = 0) -> int:
	var best := 0
	for i in range(1, val_losses.size()):
		if float(val_losses[i]) < float(val_losses[best]):
			best = i
	return best

# ==============================================================================
# CameraDirector section — port of manager/CameraDirector.ts
# ==============================================================================

const DIRECTOR_SHOT_EPS := 0.0001
const DIRECTOR_FOV_MAX := 98.0
const DIRECTOR_LERP_RATE := 3.1
const DIRECTOR_DEFAULT_ASPECT := 1.52

## Last shot whose t <= time + eps (CameraDirector.shotAt). shots: Array[Dictionary].
static func director_shot_at(shots: Array, time: float) -> Dictionary:
	if shots.is_empty():
		return {}
	var active: Dictionary = shots[0] as Dictionary
	for shot_v in shots:
		var shot: Dictionary = shot_v as Dictionary
		if float(shot["t"]) <= time + DIRECTOR_SHOT_EPS:
			active = shot
		else:
			break
	return active

## Preserve the horizontal composition of the authored shot on narrow panels
## (CameraDirector.fittedFov).
static func director_fitted_fov(vertical_fov: float, aspect: float, storyboard_aspect: float) -> float:
	var ratio := maxf(1.0, storyboard_aspect / maxf(0.35, aspect))
	var deg := rad_to_deg(2.0 * atan(ratio * tan(deg_to_rad(vertical_fov) * 0.5)))
	return minf(DIRECTOR_FOV_MAX, deg)

## Exponential smoothing factor (CameraDirector.update k = 1 - exp(-dt * 3.1)).
static func director_lerp_k(dt: float) -> float:
	return 1.0 - exp(-dt * DIRECTOR_LERP_RATE)

# ==============================================================================
# NeuralNet section — port of scenes/neuralNet/NeuralNetScene.ts
# ==============================================================================

const NN_NODE_GAP := 1.06
const NN_BASE_Y := 2.05
const NN_LAYER_NAMES: Array = ["输入层", "隐藏层", "输出层"]

## Layer registry (NeuralNetScene.ts LAYERS).
const NN_LAYERS: Array = [
	{"x": -4.6, "count": 4, "name": "输入层 · 4", "accent": "#5b8cff"},
	{"x": 0.0, "count": 5, "name": "隐藏层 · 5", "accent": "#f2a63b"},
	{"x": 4.6, "count": 3, "name": "输出层 · 3", "accent": "#3dc38a"},
]

## World position of one neuron (NeuralNetScene.nodePosition).
static func nn_node_position(layer: int, index: int) -> Vector3:
	var spec: Dictionary = NN_LAYERS[layer] as Dictionary
	var count := int(spec["count"])
	var y := NN_BASE_Y + (float(index) - float(count - 1) * 0.5) * NN_NODE_GAP
	return Vector3(float(spec["x"]), y, 0.0)

## Deterministic float hash (NeuralNetScene.hash).
static func nn_hash(a: int, b: int, c: int) -> float:
	var v := sin(float(a) * 12.9898 + float(b) * 78.233 + float(c) * 37.719) * 43758.5453
	return v - floor(v)

## Total directed edges of the 4-5-3 topology (4*5 + 5*3 = 35).
static func nn_edge_count() -> int:
	var total := 0
	for li in range(NN_LAYERS.size() - 1):
		total += int((NN_LAYERS[li] as Dictionary)["count"]) * int((NN_LAYERS[li + 1] as Dictionary)["count"])
	return total

## Base / updated weight pair for one edge (NeuralNetScene.buildEdges).
static func nn_edge_weight(layer: int, i: int, j: int) -> Dictionary:
	var base := nn_hash(layer, i, j) * 2.0 - 1.0
	var updated := clampf(
		base + 0.45 * signf_safe(base) * (0.35 + 0.65 * nn_hash(j, i, layer)),
		-1.0, 1.0
	)
	return {"layer": layer, "from": i, "to": j, "base": base, "updated": updated}

## All edges of the topology in build order (layer-major, then from, then to).
static func nn_all_edges() -> Array:
	var edges: Array = []
	for li in range(NN_LAYERS.size() - 1):
		var ca := int((NN_LAYERS[li] as Dictionary)["count"])
		var cb := int((NN_LAYERS[li + 1] as Dictionary)["count"])
		for i in range(ca):
			for j in range(cb):
				edges.append(nn_edge_weight(li, i, j))
	return edges

## Storyboard phase windows (NeuralNetScene.phase).
static func nn_phase(t: float) -> Dictionary:
	return {
		"build": _smoothstep_range(0.0, 4.2, t),
		"forward": _smoothstep_range(8.6, 9.6, t) * (1.0 - _smoothstep_range(17.4, 18.2, t)),
		"backward": _smoothstep_range(17.6, 18.6, t) * (1.0 - _smoothstep_range(26.2, 27.0, t)),
		"update": _smoothstep_range(26.4, 29.5, t),
	}

## Node glow intensity for one neuron (NeuralNetScene.updateNodes).
static func nn_node_glow(layer: int, appear: float, phase: Dictionary, focused: bool) -> float:
	var glow := 0.22 + 0.25 * appear
	var forward := float(phase["forward"])
	var backward := float(phase["backward"])
	var update := float(phase["update"])
	if forward > 0.0:
		glow += forward * 0.85
	if backward > 0.0 and layer == 2:
		glow += backward * 0.95
	if update > 0.0:
		glow += update * 0.42
	if focused:
		glow += 0.75
	return glow

## Node appear fraction for one layer during the build phase.
static func nn_node_appear(layer: int, build: float) -> float:
	return clamp01((build - layer * 0.12) / 0.4)

## Edge wire color from its weight (NeuralNetScene.edgeColor): warm for w>=0,
## cool for w<0, strength by |w|, blended against a theme neutral.
static func nn_edge_color(w: float, light: bool) -> Color:
	var warm := Color(0.761, 0.439, 0.071) if light else Color(0.957, 0.690, 0.298)
	var cool := Color(0.173, 0.424, 0.612) if light else Color(0.388, 0.698, 0.922)
	var target := warm if w >= 0.0 else cool
	var strength := 0.35 + 0.65 * absf(w)
	var neutral := Color(0.604, 0.647, 0.698) if light else Color(0.106, 0.141, 0.188)
	return neutral.lerp(target, strength)

## Edge wire appear fraction during the build phase (NeuralNetScene.updateEdges).
static func nn_edge_appear(layer: int, build: float) -> float:
	return clampf(build * 1.15 - float(layer) * 0.05, 0.15, 1.0)

## Number of edges touching one neuron (NeuralNetScene.onPointerDown connections).
static func nn_connections(layer: int, index: int) -> int:
	var count := 0
	for edge_v in nn_all_edges():
		var e: Dictionary = edge_v as Dictionary
		if (int(e["layer"]) == layer - 1 and int(e["to"]) == index) \
				or (int(e["layer"]) == layer and int(e["from"]) == index):
			count += 1
	return count

## Signal-particle local progress along one edge (NeuralNetScene.updateParticles).
## Returns {local, visible_scale, reversed}.
static func nn_particle_state(edge: Dictionary, t: float, forward: float, backward: float) -> Dictionary:
	var layer := int(edge["layer"])
	var visible := 0.0
	var local := 0.0
	var reversed := false
	if forward > 0.02:
		var delay_f := layer * 4.4
		local = clamp01((t - 9.0 - delay_f) / 4.2)
		visible = forward * (1.0 if (local > 0.0 and local < 1.0) else 0.25)
	elif backward > 0.02:
		var delay_b := (1.0 - float(layer)) * 4.4
		local = clamp01((t - 18.0 - delay_b) / 4.2)
		reversed = true
		visible = backward * (1.0 if (local > 0.0 and local < 1.0) else 0.2)
	return {"local": local, "visible": visible, "reversed": reversed}

# ==============================================================================
# Pipeline section — port of scenes/pipeline/PipelineScene.ts
# ==============================================================================

## Station registry (PipelineScene.ts STATIONS).
const PIPELINE_STATIONS: Array = [
	{"x": -7.0, "name": "数据舱", "color": "#5b8cff", "detail": "一批样本进入。查重复、错标、泄漏、失衡——先修数据。"},
	{"x": -3.5, "name": "特征车间", "color": "#2cd4e0", "detail": "加权组合、激活，把原始输入变成模型能用的表示。"},
	{"x": 0.0, "name": "损失台", "color": "#ff9d57", "detail": "预测与答案比较，得到一个数：这次错得多离谱。"},
	{"x": 3.5, "name": "反传回廊", "color": "#f0595e", "detail": "误差从右往左流回，每站按责任领一份梯度。"},
	{"x": 7.0, "name": "更新站", "color": "#f2a63b", "detail": "按梯度微调参数——只有这一步真正改变模型。"},
]
const PIPELINE_BASE_Y := 2.05
const PIPELINE_BACK_PHASE_A := 16.2
const PIPELINE_BACK_PHASE_B := 26.0

## Per-station glow envelope (PipelineScene.stationGlow).
static func pipeline_station_glow(index: int, t: float) -> float:
	var forward := _smoothstep_range(3.4 + index * 2.6, 5.0 + index * 2.6, t) * (1.0 - _smoothstep_range(16.0, 18.0, t))
	var backward := _smoothstep_range(16.4, 18.0, t) * (1.0 - _smoothstep_range(25.0, 27.0, t)) * (1.0 if index >= 2 else 0.5)
	var update := _smoothstep_range(25.0, 28.0, t) * (1.0 if index == 4 else 0.45)
	return maxf(forward, maxf(backward, update))

## Batch-stream phase envelopes (PipelineScene.updateParticles).
static func pipeline_particle_phases(t: float) -> Dictionary:
	var forward := _smoothstep_range(3.2, 4.6, t) * (1.0 - _smoothstep_range(16.0, 17.6, t))
	var backward := _smoothstep_range(16.2, 17.8, t) * (1.0 - _smoothstep_range(25.0, 27.0, t))
	return {"forward": forward, "backward": backward, "active": maxf(forward, backward)}

## Roller / batch direction flips to "backward" during 16.2s <= t < 26s.
static func pipeline_is_backward_phase(t: float) -> bool:
	return t >= PIPELINE_BACK_PHASE_A and t < PIPELINE_BACK_PHASE_B

## Batch size clamp (PipelineScene.setBatchSize): round + clamp to [6, 64].
static func pipeline_batch_clamp(batch: int) -> int:
	return clampi(int(round(float(batch))), 6, 64)

## Particle flow speed (PipelineScene.updateParticles).
static func pipeline_flow_speed(active: float) -> float:
	return 0.32 if active > 0.05 else 0.11

# ==============================================================================
# Render-scale & registry — port of manager/MobileRenderScale.ts + Scene3DManager.ts
# ==============================================================================

## Bound the requested backing store by pixel & hardware edge limits
## (MobileRenderScale.surfacePixelRatio).
static func surface_pixel_ratio(dpr: float, width: float, height: float, max_pixels: float, max_edge: float) -> float:
	if width <= 0.0 or height <= 0.0:
		return dpr
	return minf(dpr, minf(sqrt(max_pixels / (width * height)), max_edge / maxf(width, height)))

## Lab scene registry — ids, titles, storyboard aspect & dark backdrops
## (Scene3DManager.ts defaults + per-scene applyTheme backdrops).
const SCENE_CATALOG: Array = [
	{
		"id": "pipeline",
		"title": "训练流水线",
		"subtitle": "数据 → 前向 → 损失 → 反传 → 更新",
		"aspect": 1.81,
		"backdrop_dark": "#0b0e14",
		"fog_near": 34.0,
		"fog_far": 96.0,
	},
	{
		"id": "neural_net",
		"title": "神经网络",
		"subtitle": "三层玻璃芯神经元 · 前向琥珀 / 反向红信号流",
		"aspect": 1.57,
		"backdrop_dark": "#0b0e14",
		"fog_near": 30.0,
		"fog_far": 90.0,
	},
	{
		"id": "cnn",
		"title": "CNN 卷积",
		"subtitle": "8×8 数字「3」→ Sobel 卷积 → 池化 → 3 类输出",
		"aspect": 1.67,
		"backdrop_dark": "#0b0e14",
		"fog_near": 28.0,
		"fog_far": 88.0,
	},
	{
		"id": "loss_terrain",
		"title": "损失地形",
		"subtitle": "SGD 小车下坡 · 多优化器幽灵球 · 梯度风场",
		"aspect": 1.04,
		"backdrop_dark": "#0b0e12",
		"fog_near": 48.0,
		"fog_far": 96.0,
	},
]

static func scene_catalog() -> Array:
	return SCENE_CATALOG

static func scene_entry(scene_id: String) -> Dictionary:
	for entry_v in SCENE_CATALOG:
		var entry: Dictionary = entry_v as Dictionary
		if str(entry["id"]) == scene_id:
			return entry
	return {}

## Default storyboard shots per scene (offset relative to target).
## The Three.js side loads shots from external storyboard JSON; the Godot port
## ships these built-in defaults matching each scene's teaching beats.
static func default_shots(scene_id: String) -> Array:
	match scene_id:
		"cnn":
			return [
				{"id": "cnn-establish", "t": 0.0, "offset": Vector3(6.8, 4.6, 13.5), "target": Vector3(0.5, 2.2, 0.0), "fov": 38.0},
				{"id": "cnn-kernel", "t": 9.0, "offset": Vector3(-1.8, 2.2, 8.6), "target": Vector3(-4.5, 2.45, 0.0), "fov": 36.0},
				{"id": "cnn-features", "t": 18.0, "offset": Vector3(2.6, 2.8, 9.2), "target": Vector3(-0.6, 2.45, 0.0), "fov": 36.0},
				{"id": "cnn-output", "t": 26.0, "offset": Vector3(8.8, 2.6, 8.0), "target": Vector3(4.8, 2.45, 0.0), "fov": 42.0},
			]
		"neural_net":
			return [
				{"id": "net-establish", "t": 0.0, "offset": Vector3(0.5, 3.2, 12.8), "target": Vector3(0.0, 2.05, 0.0), "fov": 38.0},
				{"id": "net-forward", "t": 9.0, "offset": Vector3(-3.4, 2.6, 9.6), "target": Vector3(-2.2, 2.05, 0.0), "fov": 36.0},
				{"id": "net-backward", "t": 18.0, "offset": Vector3(3.4, 2.6, 9.6), "target": Vector3(2.2, 2.05, 0.0), "fov": 36.0},
				{"id": "net-update", "t": 27.0, "offset": Vector3(0.5, 3.6, 11.0), "target": Vector3(0.0, 2.05, 0.0), "fov": 40.0},
			]
		"loss_terrain":
			return [
				{"id": "loss-establish", "t": 0.0, "offset": Vector3(14.5, 11.0, 16.5), "target": Vector3(0.0, 0.8, 0.0), "fov": 40.0},
				{"id": "loss-canyon", "t": 50.0, "offset": Vector3(13.0, 10.0, 15.0), "target": Vector3(0.0, 0.8, 0.0), "fov": 40.0},
				{"id": "loss-close", "t": 60.0, "offset": Vector3(9.0, 7.0, 10.5), "target": Vector3(0.0, 0.6, 0.0), "fov": 38.0},
			]
		_: # pipeline
			return [
				{"id": "pipe-establish", "t": 0.0, "offset": Vector3(0.0, 4.2, 14.5), "target": Vector3(0.0, 1.8, 0.0), "fov": 40.0},
				{"id": "pipe-forward", "t": 5.0, "offset": Vector3(-5.5, 3.0, 10.5), "target": Vector3(-3.5, 2.05, 0.0), "fov": 38.0},
				{"id": "pipe-backward", "t": 17.0, "offset": Vector3(5.0, 3.0, 10.5), "target": Vector3(3.5, 2.05, 0.0), "fov": 38.0},
				{"id": "pipe-update", "t": 26.0, "offset": Vector3(7.0, 3.2, 9.5), "target": Vector3(7.0, 2.05, 0.0), "fov": 40.0},
			]

## Deterministic LCG PRNG (studioKit.ts makeSeededRandom): seed*16807 % 2147483647.
static func seeded_sequence(seed_init: int, count: int) -> PackedFloat32Array:
	var seed := absi(int(floor(float(seed_init)))) % 2147483647
	if seed == 0:
		seed = 1337
	var out := PackedFloat32Array()
	out.resize(count)
	for i in range(count):
		seed = (seed * 16807) % 2147483647
		out[i] = float(seed - 1) / 2147483646.0
	return out