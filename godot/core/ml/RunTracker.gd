class_name RunTracker
extends RefCounted
## RunTracker + RunRegistry —— 对应 Three.js 源：
##   src/train/tracker.ts（211 行，SwanLab 指标模型：ColumnRecord/ScalarRecord）
##   src/train/runRegistry.ts（122 行，多 run 注册表，会话级内存单例）
##
## SwanLab（Apache-2.0, © 2024-2025 Emotion Machine）三条正确性规则逐字保留：
##   · 列先于数据声明（define 之后才能 log，未声明 key 一律忽略）；
##   · run 的 step 单调（显式 step 小于当前 step → 拒收返回 null）；
##   · 非有限值（NaN/±Inf）丢弃、同 key 重复 step 忽略（resume-safe 去重）。
##
## 与 Godot 现有 BasemapAlgorithms.eval_ablation_tracker 的分工：后者是「批量日志
## → 消融对照」纯函数（3.9 章），本类是「实时训练会话」的活体追踪器（MNIST lab /
## moons lab / 拖拽管线共用的数据模型），两者语义不同、互不替代。
##
## 平台适配：JS 的 subscribe(listener) 返回退订闭包 → GDScript 返回等价 Callable；
## Date.now() → Time.get_ticks_msec()；log 的 explicitStep 用 NAN 哨兵表示「未显式传入」
## （合法显式 step 必为有限数，与 JS `!isFiniteNumber → null` 语义一致）。

const DEFAULT_COLORS: Dictionary = {
	"train": {"light": "#a9660f", "dark": "#f2b75b"},
	"eval": {"light": "#157a52", "dark": "#3dc38a"},
	"system": {"light": "#565f6b", "dark": "#a2abb8"},
	"custom": {"light": "#2f6bff", "dark": "#5b8cff"},
}

const RUN_COLORS: Array = [
	{"light": "#a9660f", "dark": "#f2b75b"},
	{"light": "#2f6bff", "dark": "#5b8cff"},
	{"light": "#157a52", "dark": "#3dc38a"},
	{"light": "#6f42d4", "dark": "#a78bfa"},
	{"light": "#cb2f36", "dark": "#f0595e"},
	{"light": "#0b8792", "dark": "#2cd4e0"},
]

var meta: Dictionary
var _columns: Dictionary = {} # key → MetricColumn(dict)，插入序 = 声明序
var _records: Dictionary = {} # key → Array[ScalarRecord]
var _seen_steps: Dictionary = {} # key → Dictionary(step→true)
var _step: int = 0
var _listeners: Array = []
var _started_at: int = 0


func _init(p_meta: Dictionary) -> void:
	meta = p_meta
	_started_at = Time.get_ticks_msec()


## Declare (or re-declare) metric columns. Must be called before `log`.
## 已存在的 key 不覆盖（与源码 `if (!this.columns.has(column.key))` 一致）。
func define(columns: Array) -> void:
	for col_v in columns:
		var column: Dictionary = col_v
		var key := str(column.get("key", ""))
		if not _columns.has(key):
			var stored := {"chart": "line", "section": "train"}.duplicate()
			for k in column.keys():
				stored[k] = column[k]
			_columns[key] = stored
			_records[key] = []
			_seen_steps[key] = {}
	_emit()


func current_step() -> int:
	return _step


func elapsed_seconds() -> float:
	return float(Time.get_ticks_msec() - _started_at) / 1000.0


## Record a batch of values. Keys without a declared column are ignored —
## declare first, then record（SwanLab「column before data」规则）。
## 返回实际使用的 step；调用被拒（显式 step 非有限或小于当前 step）时返回 null。
##
## 命名说明：对应 TS 源 tracker.ts 的 `log()`，但 GDScript 中 `log` 与引擎全局
## 自然对数函数同名会被静默覆盖（团队已实证的失败模式），故更名 `record`。
func record(data: Dictionary, explicit_step: float = NAN) -> Variant:
	var step: int
	if not is_nan(explicit_step):
		if not is_finite(explicit_step) or explicit_step < float(_step):
			return null
		step = int(floor(explicit_step))
		_step = step
	else:
		_step += 1
		step = _step

	var ts := Time.get_ticks_msec()
	var changed := false

	for key_v in data.keys():
		var key := str(key_v)
		var raw: Variant = data[key_v]
		if not (raw is float) and not (raw is int):
			continue
		var value := float(raw)
		if not is_finite(value):
			continue # NaN / ±Inf are dropped, never plotted
		if not _columns.has(key):
			continue
		var seen: Dictionary = _seen_steps[key]
		if seen.has(step):
			continue # monotonic dedupe (resume-safe)
		seen[step] = true
		_records[key].append({"key": key, "step": step, "ts": ts, "value": value})
		changed = true

	if changed:
		_emit()
	return step


func series(key: String) -> Array:
	var rows: Variant = _records.get(key)
	if rows == null:
		return []
	var out: Array = []
	for row_v in rows:
		var row: Dictionary = row_v
		out.append({"step": row["step"], "value": row["value"]})
	return out


## Downsampled series for dense charts（保留首桶采样 + 末点必含）。
func series_throttled(key: String, max_points: int) -> Array:
	var rows := series(key)
	if rows.size() <= max_points:
		return rows
	var stride := float(rows.size()) / float(max_points)
	var out: Array = []
	for i in max_points:
		out.append(rows[int(floor(float(i) * stride))])
	var last: Dictionary = rows[rows.size() - 1]
	var out_last: Dictionary = out[out.size() - 1]
	if int(out_last["step"]) != int(last["step"]) or float(out_last["value"]) != float(last["value"]):
		out.append(last)
	return out


func latest(key: String) -> Variant:
	var rows: Variant = _records.get(key)
	if rows == null or rows.is_empty():
		return null
	return (rows[rows.size() - 1] as Dictionary)["value"]


func extent(key: String) -> Variant:
	var rows: Variant = _records.get(key)
	if rows == null or rows.is_empty():
		return null
	var min_v := INF
	var max_v := -INF
	for row_v in rows:
		var v := float((row_v as Dictionary)["value"])
		if v < min_v:
			min_v = v
		if v > max_v:
			max_v = v
	return {"min": min_v, "max": max_v}


func columns_snapshot() -> Array:
	var out: Array = []
	for key_v in _columns.keys():
		out.append(_columns[key_v])
	return out


func section_columns(section: String) -> Array:
	var out: Array = []
	for key_v in _columns.keys():
		var column: Dictionary = _columns[key_v]
		if str(column.get("section", "train")) == section and not bool(column.get("hidden", false)):
			out.append(column)
	return out


func color_of(key: String, theme: String) -> String:
	var colors: Variant = null
	if _columns.has(key):
		colors = (_columns[key] as Dictionary).get("colors")
	if colors == null:
		var section := "train"
		if _columns.has(key):
			section = str((_columns[key] as Dictionary).get("section", "train"))
		colors = DEFAULT_COLORS.get(section, DEFAULT_COLORS["train"])
	var pair: Dictionary = colors
	return str(pair.get(theme, pair["light"]))


## Clear all data but keep the column declarations (re-run the same config).
func reset() -> void:
	for key_v in _records.keys():
		(_records[key_v] as Array).clear()
		(_seen_steps[key_v] as Dictionary).clear()
	_step = 0
	_started_at = Time.get_ticks_msec()
	_emit()


func subscribe(listener: Callable) -> Callable:
	_listeners.append(listener)
	return func() -> void: _listeners.erase(listener)


func _emit() -> void:
	for listener_v in _listeners.duplicate():
		var listener: Callable = listener_v
		if listener.is_valid():
			listener.call()


## ==============================================================================
## RunRegistry（runRegistry.ts）—— 命名快照注册表，会话级内存、永不上传。
## ==============================================================================

class RunRegistry:
	extends RefCounted

	var runs: Array = [] # of StoredRun(Dictionary)
	var _listeners: Array = []
	var _seq: int = 0

	func all() -> Array:
		return runs

	## Snapshot a live tracker into an immutable stored run.
	## 没有任何记录时返回 null（空 run 只会添噪）。
	func save(tracker: RunTracker, config: Array = []) -> Variant:
		var series_map: Dictionary = {}
		var step_count := 0
		for column_v in tracker.columns_snapshot():
			var column: Dictionary = column_v
			var rows := tracker.series(str(column["key"]))
			if not rows.is_empty():
				series_map[str(column["key"])] = rows
				step_count = maxi(step_count, int((rows[rows.size() - 1] as Dictionary)["step"]))
		if step_count == 0:
			return null

		_seq += 1
		var run := {
			"id": "run-%d" % _seq,
			"meta": {
				"name": "%s #%d" % [str(tracker.meta.get("name", "")), _seq],
				"group": tracker.meta.get("group"),
				"tags": tracker.meta.get("tags"),
			},
			"columns": tracker.columns_snapshot(),
			"series": series_map,
			"createdAt": Time.get_ticks_msec(),
			"config": config,
			"stepCount": step_count,
		}
		runs = runs + [run]
		_emit()
		return run

	func remove(id: String) -> void:
		var kept: Array = []
		for run_v in runs:
			if str((run_v as Dictionary)["id"]) != id:
				kept.append(run_v)
		runs = kept
		_emit()

	func clear() -> void:
		runs = []
		_emit()

	func subscribe(listener: Callable) -> Callable:
		_listeners.append(listener)
		return func() -> void: _listeners.erase(listener)

	func _emit() -> void:
		for listener_v in _listeners.duplicate():
			var listener: Callable = listener_v
			if listener.is_valid():
				listener.call()


## 会话级单例（内存态，对应 TS `export const runRegistry`）。
static var _registry_singleton: RunRegistry = null


static func run_registry() -> RunRegistry:
	if _registry_singleton == null:
		_registry_singleton = RunRegistry.new()
	return _registry_singleton


## run 调色板（index 环绕，与 TS runColor 一致）。
static func run_color(index: int, theme: String) -> String:
	var pair: Dictionary = RUN_COLORS[((index % RUN_COLORS.size()) + RUN_COLORS.size()) % RUN_COLORS.size()]
	return str(pair.get(theme, pair["light"]))


## Stored run 中某指标的末值（缺失时 null）。
static func final_value(run: Dictionary, key: String) -> Variant:
	var rows: Variant = (run.get("series", {}) as Dictionary).get(key)
	if rows == null or (rows as Array).is_empty():
		return null
	return float((rows as Array)[(rows as Array).size() - 1]["value"])