class_name LabKernelCanvas
extends Control
## 实验区内核共享 2D 画布 —— 散点 / 决策边界网格 / 多曲线，琥珀 token 绘制。
## 供 TransparencyLabPanel / MoonsLabPanel / FreezeLabPanel / RunComparePanel /
## ForgettingLabPanel 复用；不拥有任何数据，只画外部喂入的内核输出。
##
## 数据约定（全部来自 game/core/ml/ 内核的真实返回值）：
##   points/labels : DataGenerators.build_dataset 的 xs/labels（点为 [x, y] 数组）
##   plane         : DataGenerators.plane_for / DATASET_PLANE / MOONS_PLANE
##   grid/grid_size: TransparencyTrainer.boundary() 的 PackedFloat32Array + 边长
##   curves        : [{name, pts: Array[Vector2], color: Color}]（损失/准确率曲线）
##   curve_range   : 曲线绘制时的数据域（x/y 轴范围），空则按曲线自适应

const PAD := 10.0

var points: Array = []
var labels: Array = []
var plane: Dictionary = {}
var grid := PackedFloat32Array()
var grid_size := 0
var curves: Array = []
var curve_range := Rect2()
var caption := ""


func clear_all() -> void:
	points = []
	labels = []
	plane = {}
	grid = PackedFloat32Array()
	grid_size = 0
	curves = []
	curve_range = Rect2()
	caption = ""
	queue_redraw()


func set_scatter(new_points: Array, new_labels: Array, new_plane: Dictionary) -> void:
	points = new_points
	labels = new_labels
	plane = new_plane
	queue_redraw()


func set_boundary(new_grid: PackedFloat32Array, new_grid_size: int, new_plane: Dictionary) -> void:
	grid = new_grid
	grid_size = new_grid_size
	plane = new_plane
	queue_redraw()


func set_curves(new_curves: Array, new_range: Rect2 = Rect2()) -> void:
	curves = new_curves
	curve_range = new_range
	queue_redraw()


func _plot_rect() -> Rect2:
	return Rect2(PAD, PAD, size.x - PAD * 2.0, size.y - PAD * 2.0 - (16.0 if caption != "" else 0.0))


func _data_bounds() -> Rect2:
	if curve_range.size != Vector2.ZERO:
		return curve_range
	var min_x := INF
	var max_x := -INF
	var min_y := INF
	var max_y := -INF
	for curve_v in curves:
		for p_v in (curve_v as Dictionary)["pts"]:
			var p: Vector2 = p_v
			min_x = minf(min_x, p.x)
			max_x = maxf(max_x, p.x)
			min_y = minf(min_y, p.y)
			max_y = maxf(max_y, p.y)
	if min_x > max_x:
		return Rect2()
	return Rect2(min_x, min_y, maxf(maxf(max_x - min_x, 1e-6), 1e-6), maxf(maxf(max_y - min_y, 1e-6), 1e-6))


func _to_screen_x(x: float, bounds: Rect2, plot: Rect2) -> float:
	return plot.position.x + (x - bounds.position.x) / bounds.size.x * plot.size.x


func _to_screen_y(y: float, bounds: Rect2, plot: Rect2) -> float:
	# 数据 y 轴向上 → 屏幕 y 轴向下
	return plot.position.y + plot.size.y - (y - bounds.position.y) / bounds.size.y * plot.size.y


func _draw() -> void:
	var plot := _plot_rect()
	if plot.size.x <= 4.0 or plot.size.y <= 4.0:
		return
	# 沉底井 + 边框（复用琥珀 token）
	draw_rect(plot.grow(2.0), UiStyleBuilder.COL_AMBER_SUNKEN)
	draw_rect(plot.grow(2.0), UiStyleBuilder.COL_AMBER_BORDER, false, 1.0)

	# 决策边界网格（transparency）
	if grid_size > 0 and grid.size() >= grid_size * grid_size:
		var min_x := float(plane.get("minX", -3.2))
		var max_x := float(plane.get("maxX", 3.2))
		var min_y := float(plane.get("minY", -3.2))
		var max_y := float(plane.get("maxY", 3.2))
		var cell_w := plot.size.x / float(grid_size)
		var cell_h := plot.size.y / float(grid_size)
		for gy in grid_size:
			for gx in grid_size:
				var p := float(grid[gy * grid_size + gx])
				# 类 1 概率 → 琥珀浓度；0.5 附近留暗色「边界带」
				var alpha := clampf(absf(p - 0.5) * 1.6, 0.0, 0.85)
				var tint := UiStyleBuilder.COL_AMBER if p >= 0.5 else UiStyleBuilder.COL_TEAL
				draw_rect(Rect2(
					plot.position.x + float(gx) * cell_w,
					plot.position.y + float(gy) * cell_h,
					cell_w + 0.5, cell_h + 0.5), Color(tint.r, tint.g, tint.b, alpha))

	# 曲线（freeze / run_compare / forgetting / moons 演示）
	if not curves.is_empty():
		var bounds := _data_bounds()
		if bounds.size != Vector2.ZERO:
			# 中轴网格线
			for i in 5:
				var fy := float(i) / 4.0
				var yy := plot.position.y + plot.size.y * fy
				draw_line(Vector2(plot.position.x, yy), Vector2(plot.end.x, yy), UiStyleBuilder.COL_AMBER_DIVIDER, 1.0)
			for curve_v in curves:
				var curve: Dictionary = curve_v
				var pts: Array = curve["pts"]
				var color: Color = curve.get("color", UiStyleBuilder.COL_AMBER)
				var prev := Vector2.INF
				for p_v in pts:
					var p: Vector2 = p_v
					var sp := Vector2(
						_to_screen_x(p.x, bounds, plot),
						_to_screen_y(p.y, bounds, plot))
					if prev != Vector2.INF:
						draw_line(prev, sp, color, 2.0)
					prev = sp

	# 散点（moons / transparency）
	if not points.is_empty():
		var min_x := float(plane.get("minX", -3.2))
		var max_x := float(plane.get("maxX", 3.2))
		var min_y := float(plane.get("minY", -3.2))
		var max_y := float(plane.get("maxY", 3.2))
		var span_x := maxf(max_x - min_x, 1e-6)
		var span_y := maxf(max_y - min_y, 1e-6)
		for i in points.size():
			var p: Array = points[i]
			var x := float(p[0])
			var y := float(p[1])
			var sx := plot.position.x + (x - min_x) / span_x * plot.size.x
			var sy := plot.position.y + plot.size.y - (y - min_y) / span_y * plot.size.y
			var label := int(labels[i]) if i < labels.size() else 0
			var color := UiStyleBuilder.COL_AMBER if label == 1 else UiStyleBuilder.COL_TEAL
			draw_circle(Vector2(sx, sy), 3.0, color)
			draw_circle(Vector2(sx, sy), 3.0, UiStyleBuilder.COL_AMBER_SHADOW, false, 1.0)

	if caption != "":
		var font := get_theme_font("font", "Label")
		if font == null:
			font = get_theme_font("font")
		if font != null:
			draw_string(font, Vector2(PAD + 2.0, size.y - 4.0), caption, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_MUTED)