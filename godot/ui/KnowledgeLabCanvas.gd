class_name KnowledgeLabCanvas
extends Control
## Custom 2D vector visualization canvas for all 21 AI Chapters & 12 Basemap interactive labs (琥珀透明悬浮风格).
## Zero texture dependencies, crisp CJK rendering via UiStyleBuilder, 60 FPS animated _draw().

const CONV_INPUT_5X5 := [
	[0.0, 0.0, 1.0, 1.0, 0.0],
	[0.0, 0.0, 1.0, 1.0, 0.0],
	[1.0, 1.0, 1.0, 1.0, 1.0],
	[1.0, 1.0, 1.0, 1.0, 1.0],
	[0.0, 0.0, 1.0, 1.0, 0.0],
]

const COL_WELL_BG := Color(0.18, 0.11, 0.065, 0.88)
const COL_CARD_BG := Color(0.24, 0.15, 0.09, 0.90)
const COL_GRID_LINE := Color(1.0, 0.83, 0.54, 0.18)

var viz_kind: String = "data"
var eval_data: Dictionary = {}
var anim_phase: float = 0.0


func _init() -> void:
	clip_contents = true


func _draw() -> void:
	if size.x < 48.0 or size.y < 48.0:
		return
	# Subtle warm amber-parchment inner hairline frame + top header glow band
	draw_rect(Rect2(Vector2(2.0, 2.0), size - Vector2(4.0, 4.0)), Color(1.0, 0.86, 0.58, 0.16), false, 1.0)
	draw_rect(Rect2(Vector2(3.0, 3.0), Vector2(size.x - 6.0, 32.0)), Color(0.32, 0.19, 0.10, 0.34), true)
	draw_line(Vector2(14.0, 35.0), Vector2(size.x - 14.0, 35.0), Color(1.0, 0.84, 0.56, 0.24), 1.0)
	match viz_kind:
		"loop_1_1":
			_draw_loop_1_1()
		"loss_1_2":
			_draw_loss_1_2()
		"training", "lr_1_3":
			_draw_gradient_valley()
		"data", "data_1_4":
			_draw_data_split()
		"poly_1_5":
			_draw_poly_overfit()
		"mlp_2_1":
			_draw_mlp_boundary()
		"cnn", "conv_2_2":
			_draw_cnn_heatmap()
		"architecture", "attn_2_3":
			_draw_attention_matrix()
		"nms_2_4":
			_draw_yolo_nms()
		"timeseries_2_5":
			_draw_timeseries()
		"tree_2_6":
			_draw_decision_tree()
		"optimizer_2_7":
			_draw_optimizer_race()
		"focal_3_1", "focal_3_2":
			_draw_focal_loss()
		"diffusion_3_3", "diffusion_3_4":
			_draw_diffusion_denoising()
		"finetuning", "lora_3_5", "freeze_llm":
			_draw_lora_and_freeze()
		"clip_3_6":
			_draw_clip_matrix()
		"moe", "moe_3_7":
			_draw_moe_router()
		"saturation_3_8":
			_draw_saturation_diag()
		"ablation_3_9":
			_draw_ablation_tracker()
		"micrograd":
			_draw_micrograd_dag()
		"wevi":
			_draw_word2vec_harbor()
		"competition":
			_draw_competition_trophy()
		"tidal_echo":
			_draw_tidal_echo_3acts()
		_:
			_draw_generic_curve()


func _draw_loop_1_1() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var idx := int(eval_data.get("stage_index", 0))
	var tele: Dictionary = eval_data.get("telemetry", {}) as Dictionary
	var labels := ["① 取批", "② 前向", "③ 算损", "④ 反传", "⑤ 更新"]
	draw_string(font_b, Vector2(18.0, 26.0), "1.1 训练五步闭环 · 当前阶段：%s" % str(eval_data.get("stage_name", labels[clampi(idx, 0, 4)])), HORIZONTAL_ALIGNMENT_LEFT, -1, 14, UiStyleBuilder.COL_AMBER_BRIGHT)

	var box_w := (size.x - 76.0) / 5.0
	var y_top := 56.0
	for i in range(5):
		var bx := 18.0 + float(i) * (box_w + 10.0)
		var is_cur := (i == idx)
		var is_done := (i < idx)
		var rect := Rect2(Vector2(bx, y_top), Vector2(box_w, 68.0))
		var bg := Color(0.46, 0.27, 0.12, 0.94) if is_cur else (Color(0.18, 0.28, 0.20, 0.90) if is_done else COL_CARD_BG)
		var bdr := UiStyleBuilder.COL_AMBER_BRIGHT if is_cur else (UiStyleBuilder.COL_EMERALD if is_done else UiStyleBuilder.COL_AMBER_BORDER)
		draw_rect(rect, bg, true)
		draw_rect(rect, bdr, false, 2.2 if is_cur else 1.2)
		draw_string(font_b, Vector2(bx + 10.0, y_top + 30.0), labels[i], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT if is_cur else UiStyleBuilder.COL_CREAM)
		draw_string(font, Vector2(bx + 10.0, y_top + 52.0), "改权重" if i == 4 else "只读θ", HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_EMERALD if i == 4 else UiStyleBuilder.COL_SUBTEXT)
		if i < 4:
			draw_line(Vector2(bx + box_w + 1.0, y_top + 34.0), Vector2(bx + box_w + 9.0, y_top + 34.0), UiStyleBuilder.COL_AMBER, 2.0)

	var card := Rect2(Vector2(18.0, 146.0), Vector2(size.x - 36.0, size.y - 166.0))
	draw_rect(card, COL_WELL_BG, true)
	draw_rect(card, UiStyleBuilder.COL_AMBER_BORDER, false, 1.5)
	draw_string(font_b, Vector2(32.0, 174.0), "公式：" + str(eval_data.get("formula", "θ_new = θ_old − η · ∇L")), HORIZONTAL_ALIGNMENT_LEFT, -1, 15, UiStyleBuilder.COL_TEAL)
	draw_string(font, Vector2(32.0, 204.0), "权重 w：%.3f → %.3f    偏置 b：%.3f → %.3f" % [
		float(tele.get("w_before", 0.5)), float(tele.get("w_after", 0.5)),
		float(tele.get("b_before", 0.2)), float(tele.get("b_after", 0.2)),
	], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_CREAM)
	draw_string(font, Vector2(32.0, 232.0), "批次梯度：[∂L/∂w = %.3f, ∂L/∂b = %.3f]    Loss：%.4f → %.4f" % [
		float(tele.get("grad_w", 0.0)), float(tele.get("grad_b", 0.0)),
		float(tele.get("loss_before", 0.0)), float(tele.get("loss_after", 0.0)),
	], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	draw_string(font, Vector2(32.0, 264.0), str(eval_data.get("description", "")), HORIZONTAL_ALIGNMENT_LEFT, int(size.x - 68.0), 12, UiStyleBuilder.COL_SUBTEXT)


func _draw_loss_1_2() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var w_val := float(eval_data.get("slope_w", 1.5))
	var mse := float(eval_data.get("mse", 0.0))
	var grad := float(eval_data.get("grad_w", 0.0))
	draw_string(font_b, Vector2(18.0, 26.0), "1.2 线性拟合残差弹簧 & 凸 MSE 损失碗 · w=%.2f · MSE=%.4f · ∂L/∂w=%+.2f" % [w_val, mse, grad], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var half_w := (size.x - 54.0) * 0.5
	var plot_h := size.y - 78.0
	var r1 := Rect2(Vector2(18.0, 46.0), Vector2(half_w, plot_h))
	draw_rect(r1, COL_WELL_BG, true)
	draw_rect(r1, UiStyleBuilder.COL_AMBER_BORDER, false, 1.5)
	var cx := r1.position.x + r1.size.x * 0.5
	var cy := r1.position.y + r1.size.y * 0.5
	draw_line(Vector2(r1.position.x + 12.0, cy), Vector2(r1.position.x + r1.size.x - 12.0, cy), COL_GRID_LINE, 1.0)
	draw_line(Vector2(cx, r1.position.y + 12.0), Vector2(cx, r1.position.y + r1.size.y - 12.0), COL_GRID_LINE, 1.0)

	var sx := (r1.size.x * 0.42) / 2.2
	var sy := (r1.size.y * 0.42) / 3.8
	var p_left := Vector2(cx - 2.2 * sx, cy - clampf((-2.2 * w_val), -3.8, 3.8) * sy)
	var p_right := Vector2(cx + 2.2 * sx, cy - clampf((2.2 * w_val), -3.8, 3.8) * sy)
	draw_line(p_left, p_right, UiStyleBuilder.COL_AMBER_BRIGHT, 2.8, true)

	var pts: Array = eval_data.get("points", []) as Array
	for pt_var in pts:
		var pt: Dictionary = pt_var as Dictionary
		var px := float(pt.get("x", 0.0))
		var py := float(pt.get("y", 0.0))
		var yhat := w_val * px
		var sp := Vector2(cx + px * sx, cy - py * sy)
		var sh := Vector2(cx + px * sx, cy - clampf(yhat, -3.8, 3.8) * sy)
		draw_line(sp, sh, UiStyleBuilder.COL_CORAL, 2.0, true)
		draw_circle(sp, 5.5, UiStyleBuilder.COL_TEAL)

	var r2 := Rect2(Vector2(36.0 + half_w, 46.0), Vector2(half_w, plot_h))
	draw_rect(r2, COL_WELL_BG, true)
	draw_rect(r2, UiStyleBuilder.COL_AMBER_BORDER, false, 1.5)
	var bowl_w: Array = eval_data.get("bowl_w", []) as Array
	var bowl_m: Array = eval_data.get("bowl_mse", []) as Array
	if bowl_w.size() >= 2:
		var curve := PackedVector2Array()
		for i in range(bowl_w.size()):
			var bw := float(bowl_w[i])
			var bm := float(bowl_m[i])
			var nx := clampf((bw + 1.0) / 4.0, 0.0, 1.0)
			var ny := clampf(bm / 14.0, 0.0, 1.0)
			curve.append(Vector2(r2.position.x + 14.0 + nx * (r2.size.x - 28.0), r2.position.y + r2.size.y - 18.0 - ny * (r2.size.y - 36.0)))
		draw_polyline(curve, UiStyleBuilder.COL_TEAL, 2.6, true)
		var cur_nx := clampf((w_val + 1.0) / 4.0, 0.0, 1.0)
		var cur_ny := clampf(mse / 14.0, 0.0, 1.0)
		var dot := Vector2(r2.position.x + 14.0 + cur_nx * (r2.size.x - 28.0), r2.position.y + r2.size.y - 18.0 - cur_ny * (r2.size.y - 36.0))
		draw_circle(dot, 8.0, UiStyleBuilder.COL_AMBER_BRIGHT)
		draw_string(font, Vector2(r2.position.x + 14.0, r2.position.y + 22.0), "MSE 损失碗 (最优 w*=1.5)", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_EMERALD)


func _draw_data_split() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var split_mode := int(eval_data.get("split_mode", eval_data.get("split_idx", 0)))
	var a2_ok := bool(eval_data.get("a2_stone", eval_data.get("a2_is_stone", false)))
	var samples := [
		{"id": "A1", "site": "A", "lbl": "石桥"},
		{"id": "A2", "site": "A", "lbl": "石桥" if a2_ok else "木桥(错!)"},
		{"id": "B1", "site": "B", "lbl": "木桥"},
		{"id": "B2", "site": "B", "lbl": "木桥"},
		{"id": "C1", "site": "C", "lbl": "石桥"},
		{"id": "C2", "site": "C", "lbl": "木桥"},
		{"id": "D1", "site": "D", "lbl": "石桥"},
		{"id": "D2", "site": "D", "lbl": "木桥"},
	]
	var partitions := [
		[0, 1, 0, 2, 0, 1, 0, 2],
		[0, 0, 0, 0, 1, 1, 2, 2],
		[0, 0, 0, 0, 0, 0, 0, 0],
	]
	var buckets := ["训练集 Train", "验证集 Val", "封存测试集 Test"]
	var cols := [UiStyleBuilder.COL_AMBER, UiStyleBuilder.COL_TEAL, UiStyleBuilder.COL_EMERALD]
	var col_w := (size.x - 48.0) / 3.0
	var leaks := int(eval_data.get("leak_count", 0))

	draw_string(font_b, Vector2(18.0, 26.0), "1.4 档案切分与地点隔离（跨区泄漏地点数：%d）" % leaks, HORIZONTAL_ALIGNMENT_LEFT, -1, 14, UiStyleBuilder.COL_CORAL if leaks > 0 else UiStyleBuilder.COL_EMERALD)

	for b in range(3):
		var bx := 16.0 + float(b) * (col_w + 8.0)
		var rect := Rect2(Vector2(bx, 44.0), Vector2(col_w, size.y - 58.0))
		draw_rect(rect, COL_WELL_BG, true)
		draw_rect(rect, cols[b], false, 1.8)
		draw_string(font_b, Vector2(bx + 10.0, 66.0), buckets[b], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, cols[b])

		var row_y := 82.0
		for i in range(samples.size()):
			if partitions[clampi(split_mode, 0, 2)][i] != b:
				continue
			var s: Dictionary = samples[i]
			var is_bad: bool = (str(s["id"]) == "A2" and not a2_ok)
			var card_rect := Rect2(Vector2(bx + 8.0, row_y), Vector2(col_w - 16.0, 38.0))
			draw_rect(card_rect, Color(0.40, 0.14, 0.12, 0.90) if is_bad else COL_CARD_BG, true)
			draw_rect(card_rect, UiStyleBuilder.COL_CORAL if is_bad else UiStyleBuilder.COL_AMBER_BORDER, false, 1.3)
			draw_string(font_b, Vector2(bx + 14.0, row_y + 16.0), "%s · 地点 %s" % [s["id"], s["site"]], HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)
			draw_string(font, Vector2(bx + 14.0, row_y + 32.0), "标签：%s" % s["lbl"], HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_CORAL if is_bad else UiStyleBuilder.COL_EMERALD)
			row_y += 44.0


func _draw_gradient_valley() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var pad := 40.0
	var pw := size.x - pad * 2.0
	var ph := size.y - 82.0
	var origin_x := size.x * 0.5
	var base_y := size.y - 34.0

	var final_l := float(eval_data.get("final_loss", 0.0))
	var turns := int(eval_data.get("turns", 0))
	draw_string(font_b, Vector2(18.0, 26.0), "1.3 梯度下降山谷 L(θ)=θ² · 末步 Loss = %.5f · 跨谷折返 = %d 次" % [final_l, turns], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var pts := PackedVector2Array()
	var max_x := 1.8
	var max_l := 3.4
	for i in range(65):
		var th := lerpf(-max_x, max_x, float(i) / 64.0)
		var l := th * th
		pts.append(Vector2(origin_x + (th / max_x) * (pw * 0.48), base_y - clampf(l / max_l, 0.0, 1.0) * ph))
	draw_polyline(pts, UiStyleBuilder.COL_TEAL, 3.0, true)

	draw_dashed_line(Vector2(origin_x, 42.0), Vector2(origin_x, base_y), Color(0.52, 0.91, 0.66, 0.45), 1.5, 5.0)
	draw_string(font, Vector2(origin_x - 30.0, base_y + 18.0), "谷底 θ*=0", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_EMERALD)

	var positions: Array = eval_data.get("positions", [1.0]) as Array
	var losses: Array = eval_data.get("losses", [1.0]) as Array
	var screen_pts: Array[Vector2] = []
	for i in range(positions.size()):
		var th := clampf(float(positions[i]), -max_x, max_x)
		var l := clampf(float(losses[i]) if i < losses.size() else th * th, 0.0, max_l)
		screen_pts.append(Vector2(origin_x + (th / max_x) * (pw * 0.48), base_y - (l / max_l) * ph))

	for i in range(screen_pts.size() - 1):
		draw_line(screen_pts[i], screen_pts[i + 1], UiStyleBuilder.COL_AMBER, 2.2, true)
		draw_circle(screen_pts[i], 4.5, UiStyleBuilder.COL_AMBER_BRIGHT)

	if screen_pts.size() >= 2:
		var seg_f := clampf(anim_phase, 0.0, float(screen_pts.size() - 1))
		var idx0 := mini(int(floor(seg_f)), screen_pts.size() - 2)
		var frac := seg_f - float(idx0)
		var ball_p := screen_pts[idx0].lerp(screen_pts[idx0 + 1], frac)
		draw_circle(ball_p, 15.0, Color(1.0, 0.80, 0.44, 0.28))
		draw_circle(ball_p, 9.0, UiStyleBuilder.COL_AMBER_BRIGHT)
		draw_circle(ball_p, 4.5, Color(1.0, 0.99, 0.92, 1.0))


func _draw_poly_overfit() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var deg := int(eval_data.get("degree", 3))
	var l2 := float(eval_data.get("l2", 0.05))
	var tr_err := float(eval_data.get("train_mse", 0.05))
	var va_err := float(eval_data.get("val_mse", 0.08))
	draw_string(font_b, Vector2(18.0, 26.0), "1.5 过拟合与 L2 正则 · 多项式阶数 d=%d · λ=%.2f · Train %.3f / Val %.3f" % [deg, l2, tr_err, va_err], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var r := Rect2(Vector2(28.0, 48.0), Vector2(size.x - 56.0, size.y - 78.0))
	draw_rect(r, COL_WELL_BG, true)
	draw_rect(r, UiStyleBuilder.COL_AMBER_BORDER, false, 1.5)

	var true_pts := PackedVector2Array()
	var fit_pts := PackedVector2Array()
	var wiggle := maxf(0.0, float(deg - 3)) * 0.08 / (1.0 + l2 * 14.0)
	for i in range(60):
		var t := float(i) / 59.0
		var x := r.position.x + 16.0 + t * (r.size.x - 32.0)
		var y_true := sin(t * PI * 1.45) * 0.55
		var y_fit := y_true
		if deg <= 1:
			y_fit = lerpf(-0.25, 0.25, t)
		else:
			y_fit = y_true + sin(t * PI * float(deg) * 1.6) * wiggle
		true_pts.append(Vector2(x, r.position.y + r.size.y * 0.5 - y_true * r.size.y * 0.36))
		fit_pts.append(Vector2(x, r.position.y + r.size.y * 0.5 - clampf(y_fit, -1.1, 1.1) * r.size.y * 0.36))

	draw_polyline(true_pts, Color(0.52, 0.91, 0.66, 0.72), 2.0, true)
	draw_polyline(fit_pts, UiStyleBuilder.COL_AMBER_BRIGHT if va_err <= 0.12 else UiStyleBuilder.COL_CORAL, 3.0, true)
	draw_string(font, Vector2(r.position.x + 16.0, r.position.y + 22.0), "绿线：真实规律    金/红线：模型拟合曲线", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)


func _draw_mlp_boundary() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var hidden := int(eval_data.get("hidden_units", 4))
	var acc := float(eval_data.get("accuracy", 0.92)) * 100.0
	draw_string(font_b, Vector2(18.0, 26.0), "2.1 两层 MLP 决策边界热图 · 隐层神经元=%d · 准确率=%.1f%%" % [hidden, acc], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var grid_var: Variant = eval_data.get("boundary_grid", [])
	var dim := 12
	var box_s := minf(size.x - 160.0, size.y - 76.0)
	var ox := (size.x - box_s) * 0.5
	var oy := 48.0
	var cs := box_s / float(dim)

	for r in range(dim):
		for c in range(dim):
			var p_val := 0.5
			if grid_var is Array and r < (grid_var as Array).size():
				var row_var: Variant = (grid_var as Array)[r]
				if row_var is Array and c < (row_var as Array).size():
					p_val = clampf(float((row_var as Array)[c]), 0.0, 1.0)
			else:
				var nx := (float(c) + 0.5) / float(dim) * 2.0 - 1.0
				var ny := (float(r) + 0.5) / float(dim) * 2.0 - 1.0
				var score := (nx * ny * (3.5 if hidden >= 3 else 0.4))
				p_val = 1.0 / (1.0 + exp(-score))
			var col := Color(0.18, 0.52, 0.62, 0.92).lerp(Color(0.92, 0.62, 0.24, 0.94), p_val)
			draw_rect(Rect2(Vector2(ox + c * cs, oy + r * cs), Vector2(cs - 1.0, cs - 1.0)), col, true)

	var xor_pts: Array[Vector2] = [Vector2(-0.55, -0.55), Vector2(0.55, 0.55), Vector2(-0.55, 0.55), Vector2(0.55, -0.55)]
	for pt in xor_pts:
		var cls: bool = (pt.x * pt.y) > 0.0
		var sp := Vector2(ox + (pt.x + 1.0) * 0.5 * box_s, oy + (pt.y + 1.0) * 0.5 * box_s)
		draw_circle(sp, 8.0, Color(0.16, 0.09, 0.05, 0.95))
		draw_circle(sp, 5.5, UiStyleBuilder.COL_AMBER_BRIGHT if cls else UiStyleBuilder.COL_TEAL)


func _draw_cnn_heatmap() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var slide := clampi(int(eval_data.get("slide_pos", 0)), 0, 8)
	var sr := slide / 3
	var sc := slide % 3
	var kernel: Array = eval_data.get("kernel", [[0,0,0],[0,1,0],[0,0,0]]) as Array
	var relu_map: Array = eval_data.get("relu_map", []) as Array
	var pooled: Array = eval_data.get("relu_pooled", []) as Array

	draw_string(font_b, Vector2(18.0, 26.0), "2.2 5×5 输入 * 3×3 卷积核(9参数共享) → 3×3 ReLU → 2×2 池化", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var cell := minf(38.0, (size.x - 110.0) / 14.5)
	var x0 := 18.0
	var y0 := 68.0

	draw_string(font_b, Vector2(x0, y0 - 10.0), "5×5 输入", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)
	for r in range(5):
		for c in range(5):
			var v := float(CONV_INPUT_5X5[r][c])
			var rect := Rect2(Vector2(x0 + c * cell, y0 + r * cell), Vector2(cell - 2.0, cell - 2.0))
			draw_rect(rect, Color(0.24 + v * 0.44, 0.16 + v * 0.34, 0.10 + v * 0.16, 0.94), true)
			draw_string(font, rect.position + Vector2(cell * 0.30, cell * 0.65), str(int(v)), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)
	draw_rect(Rect2(Vector2(x0 + sc * cell, y0 + sr * cell), Vector2(cell * 3.0 - 2.0, cell * 3.0 - 2.0)), UiStyleBuilder.COL_AMBER_BRIGHT, false, 3.0)

	var kx := x0 + 5.5 * cell
	var ky := y0 + cell
	draw_string(font_b, Vector2(kx, ky - 10.0), "3×3 核", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_TEAL)
	for r in range(3):
		var krow: Array = kernel[r] as Array
		for c in range(3):
			var kv := int(round(float(krow[c])))
			var rect := Rect2(Vector2(kx + c * cell, ky + r * cell), Vector2(cell - 2.0, cell - 2.0))
			var bg := Color(0.20, 0.46, 0.32, 0.94) if kv > 0 else (Color(0.48, 0.20, 0.18, 0.94) if kv < 0 else COL_CARD_BG)
			draw_rect(rect, bg, true)
			draw_string(font_b, rect.position + Vector2(cell * 0.25, cell * 0.65), str(kv), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)

	var ox := kx + 3.5 * cell
	var oy := y0 + cell
	draw_string(font_b, Vector2(ox, oy - 10.0), "3×3 ReLU", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_EMERALD)
	for r in range(mini(3, relu_map.size())):
		var row: Array = relu_map[r] as Array
		for c in range(mini(3, row.size())):
			var act := float(row[c])
			var norm := clampf(act / 4.0, 0.0, 1.0)
			var rect := Rect2(Vector2(ox + c * cell, oy + r * cell), Vector2(cell - 2.0, cell - 2.0))
			draw_rect(rect, Color(0.22 + norm * 0.72, 0.15 + norm * 0.56, 0.10 + norm * 0.18, 0.95), true)
			if r == sr and c == sc:
				draw_rect(rect, UiStyleBuilder.COL_AMBER_BRIGHT, false, 3.0)
			draw_string(font_b, rect.position + Vector2(cell * 0.22, cell * 0.65), "%.0f" % act, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)

	var px := ox + 3.5 * cell
	var py := y0 + 1.5 * cell
	draw_string(font_b, Vector2(px, py - 10.0), "2×2 池化", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_AMBER)
	for r in range(mini(2, pooled.size())):
		var prow: Array = pooled[r] as Array
		for c in range(mini(2, prow.size())):
			var pv := float(prow[c])
			var norm := clampf(pv / 4.0, 0.0, 1.0)
			var rect := Rect2(Vector2(px + c * cell, py + r * cell), Vector2(cell - 2.0, cell - 2.0))
			draw_rect(rect, Color(0.26 + norm * 0.68, 0.18 + norm * 0.56, 0.12 + norm * 0.16, 0.95), true)
			draw_string(font_b, rect.position + Vector2(cell * 0.22, cell * 0.65), "%.0f" % pv, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)


func _draw_attention_matrix() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var tokens: Array = eval_data.get("tokens", []) as Array
	var mat: Array = eval_data.get("attention_matrix", []) as Array
	var q_idx := int(eval_data.get("query_idx", 4))
	var causal := bool(eval_data.get("causal_mask", false))
	var n := tokens.size()
	if n == 0 or mat.size() < n:
		return

	draw_string(font_b, Vector2(18.0, 26.0), "2.3 6×6 Q/K/V 自注意力权重矩阵 · %s" % ("因果掩码已启用" if causal else "双向可见"), HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var cell := minf(48.0, (size.y - 96.0) / float(n))
	var sx := 88.0
	var sy := 64.0
	for j in range(n):
		draw_string(font_b, Vector2(sx + j * cell + 8.0, sy - 10.0), str(tokens[j]), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_TEAL)
	for i in range(n):
		var row: Array = mat[i] as Array
		draw_string(font_b, Vector2(18.0, sy + i * cell + cell * 0.58), str(tokens[i]), HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT if i == q_idx else UiStyleBuilder.COL_CREAM)
		for j in range(n):
			var w_val := float(row[j])
			var rect := Rect2(Vector2(sx + j * cell, sy + i * cell), Vector2(cell - 3.0, cell - 3.0))
			var masked_cell := causal and j > i
			var bg := Color(0.15, 0.10, 0.07, 0.68) if masked_cell else Color(0.22 + w_val * 0.74, 0.16 + w_val * 0.58, 0.10 + w_val * 0.24, 0.96)
			draw_rect(rect, bg, true)
			if i == q_idx:
				draw_rect(rect, UiStyleBuilder.COL_AMBER_BRIGHT, false, 2.0)
			draw_string(font_b, rect.position + Vector2(7.0, cell * 0.58), "×" if masked_cell else "%.2f" % w_val, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_MUTED if masked_cell else UiStyleBuilder.COL_CREAM)


func _draw_yolo_nms() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var iou_th := float(eval_data.get("iou_threshold", 0.5))
	var kept_n := int(eval_data.get("kept_count", 2))
	draw_string(font_b, Vector2(18.0, 26.0), "2.4 YOLO 非极大值抑制 (NMS) · IoU 阈值=%.2f · 保留框=%d" % [iou_th, kept_n], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var frame := Rect2(Vector2(24.0, 48.0), Vector2(size.x - 48.0, size.y - 68.0))
	draw_rect(frame, COL_WELL_BG, true)
	draw_rect(frame, UiStyleBuilder.COL_AMBER_BORDER, false, 1.5)

	var boxes: Array = eval_data.get("boxes", [
		{"x": 0.16, "y": 0.22, "w": 0.34, "h": 0.52, "score": 0.94, "kept": true, "label": "小岚兽 0.94"},
		{"x": 0.20, "y": 0.26, "w": 0.33, "h": 0.50, "score": 0.78, "kept": iou_th > 0.72, "label": "重复框 0.78"},
		{"x": 0.56, "y": 0.30, "w": 0.28, "h": 0.44, "score": 0.89, "kept": true, "label": "岩熊 0.89"},
	]) as Array
	for b_var in boxes:
		var b: Dictionary = b_var as Dictionary
		var br := Rect2(
			Vector2(frame.position.x + float(b.get("x", 0.1)) * frame.size.x, frame.position.y + float(b.get("y", 0.1)) * frame.size.y),
			Vector2(float(b.get("w", 0.25)) * frame.size.x, float(b.get("h", 0.35)) * frame.size.y)
		)
		var kept := bool(b.get("kept", true))
		var col := UiStyleBuilder.COL_EMERALD if kept else Color(1.0, 0.52, 0.46, 0.50)
		draw_rect(br, Color(col.r, col.g, col.b, 0.16 if kept else 0.06), true)
		draw_rect(br, col, false, 2.8 if kept else 1.5)
		draw_string(font_b, br.position + Vector2(6.0, 18.0), str(b.get("label", "框")) + (" ✓" if kept else " [抑制]"), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, col)


func _draw_timeseries() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var causal := bool(eval_data.get("causal", true))
	draw_string(font_b, Vector2(18.0, 26.0), "2.5 因果时间窗切分 · %s" % ("严格按时间先训练后预测 ✓" if causal else "⚠ 随机打乱发生未来数据泄漏!"), HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_EMERALD if causal else UiStyleBuilder.COL_CORAL)

	var y := 76.0
	var bw := (size.x - 64.0) / 10.0
	for t in range(10):
		var bx := 24.0 + float(t) * (bw + 2.0)
		var is_test := (t >= 7) if causal else ((t % 3) == 1)
		var rect := Rect2(Vector2(bx, y), Vector2(bw - 2.0, 62.0))
		var col := UiStyleBuilder.COL_TEAL if is_test else UiStyleBuilder.COL_AMBER
		draw_rect(rect, Color(0.20 + col.r * 0.14, 0.13 + col.g * 0.12, 0.08 + col.b * 0.10, 0.90), true)
		draw_rect(rect, col, false, 1.8)
		draw_string(font_b, Vector2(bx + 8.0, y + 24.0), "T+%d" % t, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)
		draw_string(font, Vector2(bx + 8.0, y + 46.0), "预测" if is_test else "训练", HORIZONTAL_ALIGNMENT_LEFT, -1, 11, col)

	var pts := PackedVector2Array()
	for i in range(40):
		var frac := float(i) / 39.0
		var px := 24.0 + frac * (size.x - 48.0)
		var py := size.y - 54.0 - (0.35 + 0.35 * sin(frac * TAU * 1.3) + frac * 0.25) * 90.0
		pts.append(Vector2(px, py))
	draw_polyline(pts, UiStyleBuilder.COL_EMERALD if causal else UiStyleBuilder.COL_CORAL, 2.6, true)


func _draw_decision_tree() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var gain := float(eval_data.get("info_gain", 0.38))
	var metric := str(eval_data.get("criterion", "gini"))
	draw_string(font_b, Vector2(18.0, 26.0), "2.6 决策树不纯度分裂 (%s) · 信息增益 Δ=%.3f" % [metric.to_upper(), gain], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var cx := size.x * 0.5
	var root_r := Rect2(Vector2(cx - 88.0, 52.0), Vector2(176.0, 50.0))
	var left_r := Rect2(Vector2(cx - 190.0, 152.0), Vector2(150.0, 58.0))
	var right_r := Rect2(Vector2(cx + 40.0, 152.0), Vector2(150.0, 58.0))

	draw_line(Vector2(cx, 102.0), Vector2(cx - 115.0, 152.0), UiStyleBuilder.COL_AMBER, 2.2)
	draw_line(Vector2(cx, 102.0), Vector2(cx + 115.0, 152.0), UiStyleBuilder.COL_TEAL, 2.2)

	for item in [
		{"r": root_r, "col": UiStyleBuilder.COL_AMBER_BRIGHT, "t": "根节点 (全部样本)", "s": "不纯度 = %.2f" % float(eval_data.get("parent_impurity", 0.50))},
		{"r": left_r, "col": UiStyleBuilder.COL_EMERALD, "t": "左叶 · 纯度提升", "s": "不纯度 = %.2f" % float(eval_data.get("left_impurity", 0.12))},
		{"r": right_r, "col": UiStyleBuilder.COL_TEAL, "t": "右叶 · 清晰分离", "s": "不纯度 = %.2f" % float(eval_data.get("right_impurity", 0.10))},
	]:
		var rr: Rect2 = item["r"]
		var cc: Color = item["col"]
		draw_rect(rr, COL_CARD_BG, true)
		draw_rect(rr, cc, false, 1.8)
		draw_string(font_b, rr.position + Vector2(10.0, 22.0), str(item["t"]), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, cc)
		draw_string(font, rr.position + Vector2(10.0, 42.0), str(item["s"]), HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_CREAM)


func _draw_optimizer_race() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var finals: Dictionary = eval_data.get("final_losses", {}) as Dictionary if eval_data.get("final_losses") is Dictionary else {}
	var trajectories: Dictionary = eval_data.get("trajectories", {}) as Dictionary if eval_data.get("trajectories") is Dictionary else {}

	var name_map := {"sgd": "SGD", "momentum": "Momentum", "rmsprop": "RMSProp", "adamw": "AdamW"}
	var winner := str(eval_data.get("winner", "AdamW"))
	if not finals.is_empty():
		var best_k := "adamw"
		var best_v := INF
		for k in ["sgd", "momentum", "rmsprop", "adamw"]:
			if finals.has(k) and float(finals[k]) < best_v:
				best_v = float(finals[k])
				best_k = k
		winner = str(name_map.get(best_k, best_k))

	draw_string(font_b, Vector2(16.0, 24.0), "2.7 优化器峡谷竞速 · 最低损失领先：%s" % winner, HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var cx := size.x * 0.50
	var cy := size.y * 0.49
	var scale_x := (size.x * 0.43) / 4.75
	var scale_y := (size.y * 0.28) / 0.90

	# Warm golden elliptical valley contours matching L(x,y) = 0.5*(0.2*x^2 + 6.0*y^2)
	for ring in range(1, 6):
		var level := float(ring) * 0.42
		var rx := sqrt(2.0 * level / 0.2) * scale_x
		var ry := sqrt(2.0 * level / 6.0) * scale_y
		var pts := PackedVector2Array()
		for s in range(41):
			var a := float(s) / 40.0 * TAU
			pts.append(Vector2(cx + cos(a) * rx, cy - sin(a) * ry))
		draw_polyline(pts, Color(1.0, 0.82, 0.52, 0.16 + float(6 - ring) * 0.045), 1.4, true)
	draw_circle(Vector2(cx, cy), 4.5, UiStyleBuilder.COL_EMERALD)

	var racers := [
		{"key": "sgd", "name": "SGD", "col": UiStyleBuilder.COL_CORAL},
		{"key": "momentum", "name": "Momentum", "col": UiStyleBuilder.COL_AMBER_BRIGHT},
		{"key": "rmsprop", "name": "RMSProp", "col": UiStyleBuilder.COL_TEAL},
		{"key": "adamw", "name": "AdamW", "col": UiStyleBuilder.COL_EMERALD},
	]
	var progress := clampf(fmod(0.92 + anim_phase * 0.10, 1.0), 0.25, 1.0)

	# Bottom amber legend strip (2x2 clean grid so text never clips or collides)
	var leg_y0 := size.y - 46.0
	draw_rect(Rect2(Vector2(12.0, leg_y0 - 6.0), Vector2(size.x - 24.0, 44.0)), Color(0.22, 0.13, 0.075, 0.84), true)
	draw_rect(Rect2(Vector2(12.0, leg_y0 - 6.0), Vector2(size.x - 24.0, 44.0)), UiStyleBuilder.COL_AMBER_BORDER, false, 1.0)

	for idx in range(racers.size()):
		var rc: Dictionary = racers[idx]
		var rkey := str(rc["key"])
		var col: Color = rc["col"]
		var raw_path: Array = trajectories.get(rkey, []) as Array if trajectories.get(rkey) is Array else []

		var full_pts := PackedVector2Array()
		if raw_path.size() >= 2:
			for pt_v in raw_path:
				var pt: Array = pt_v as Array
				var px := clampf(float(pt[0]), -4.4, 4.4)
				var py := clampf(float(pt[1]), -1.1, 1.1)
				full_pts.append(Vector2(cx + px * scale_x, cy - py * scale_y))
		else:
			var y0 := cy - 54.0 + float(idx) * 26.0
			for s in range(26):
				var t_f := float(s) / 25.0
				full_pts.append(Vector2(lerpf(56.0, cx, t_f), lerpf(y0, cy, t_f)))

		draw_polyline(full_pts, Color(col.r, col.g, col.b, 0.28), 1.6, true)

		var active_cnt := maxi(2, int(ceil(float(full_pts.size()) * progress)))
		var active_pts := PackedVector2Array()
		for s in range(mini(active_cnt, full_pts.size())):
			active_pts.append(full_pts[s])
		draw_polyline(active_pts, col, 2.8, true)

		if active_pts.size() > 0:
			var tip := active_pts[active_pts.size() - 1]
			draw_circle(tip, 8.0, Color(col.r, col.g, col.b, 0.28))
			draw_circle(tip, 4.8, col)

		var loss_str := " %.4f" % float(finals[rkey]) if finals.has(rkey) else ""
		var is_win := (str(rc["name"]) == winner)
		var col_idx := idx % 2
		var row_idx := idx / 2
		var lx := 22.0 + float(col_idx) * ((size.x - 44.0) * 0.5)
		var ly := leg_y0 + float(row_idx) * 19.0
		draw_rect(Rect2(Vector2(lx, ly), Vector2(10.0, 10.0)), col, true)
		draw_string(font_b if is_win else font, Vector2(lx + 15.0, ly + 10.0), "%s%s%s" % [str(rc["name"]), loss_str, " ★领先" if is_win else ""], HORIZONTAL_ALIGNMENT_LEFT, -1, 11, col)

	# Draw minimum label pill on top of trajectories, cleanly offset below-right so dots never occlude text
	var v_txt := "谷底 (0,0)"
	var v_w := font_b.get_string_size(v_txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 10).x + 10.0
	var v_rect := Rect2(Vector2(cx + 12.0, cy + 12.0), Vector2(v_w, 16.0))
	draw_line(Vector2(cx, cy), v_rect.position + Vector2(2.0, 4.0), Color(0.52, 0.91, 0.66, 0.65), 1.0, true)
	draw_rect(v_rect, Color(0.16, 0.10, 0.06, 0.90), true)
	draw_rect(v_rect, Color(0.52, 0.91, 0.66, 0.65), false, 1.0)
	draw_string(font_b, Vector2(v_rect.position.x + 5.0, v_rect.position.y + 12.0), v_txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 10, UiStyleBuilder.COL_EMERALD)


func _draw_focal_loss() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var gamma := float(eval_data.get("gamma", 2.0))
	draw_string(font_b, Vector2(18.0, 26.0), "3.1/3.2 类别不平衡与 Focal Loss · FL(p_t) = −(1−p_t)^γ log(p_t) (γ=%.1f)" % gamma, HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var r := Rect2(Vector2(42.0, 48.0), Vector2(size.x - 66.0, size.y - 84.0))
	draw_rect(r, COL_WELL_BG, true)
	draw_line(Vector2(r.position.x, r.position.y + r.size.y), Vector2(r.position.x + r.size.x, r.position.y + r.size.y), UiStyleBuilder.COL_AMBER_BORDER, 1.5)
	draw_line(r.position, Vector2(r.position.x, r.position.y + r.size.y), UiStyleBuilder.COL_AMBER_BORDER, 1.5)

	var ce_pts := PackedVector2Array()
	var fl_pts := PackedVector2Array()
	for i in range(1, 50):
		var pt := float(i) / 50.0
		var ce := -log(pt)
		var fl := pow(1.0 - pt, gamma) * ce
		var px := r.position.x + pt * r.size.x
		ce_pts.append(Vector2(px, r.position.y + r.size.y - clampf(ce / 4.2, 0.0, 1.0) * r.size.y))
		fl_pts.append(Vector2(px, r.position.y + r.size.y - clampf(fl / 4.2, 0.0, 1.0) * r.size.y))

	draw_polyline(ce_pts, UiStyleBuilder.COL_CORAL, 2.2, true)
	draw_polyline(fl_pts, UiStyleBuilder.COL_EMERALD, 3.0, true)
	draw_string(font, Vector2(r.position.x + 14.0, r.position.y + 22.0), "红线：标准交叉熵 (γ=0)    绿线：Focal Loss (γ=%.1f，压低易分样本权重)" % gamma, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)


func _draw_diffusion_denoising() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var t_step := int(eval_data.get("timestep", 20))
	var alpha_bar := float(eval_data.get("alpha_bar", clampf(1.0 - float(t_step) / 100.0, 0.02, 0.99)))
	draw_string(font_b, Vector2(18.0, 26.0), "3.3/3.4 扩散去噪时间轴 · t=%d/100 · 信噪保留 ᾱ=%.2f" % [t_step, alpha_bar], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var pattern := [
		[0,0,0,1,1,0,0,0],
		[0,0,1,1,1,1,0,0],
		[0,1,1,0,0,1,1,0],
		[1,1,0,1,1,0,1,1],
		[1,1,0,1,1,0,1,1],
		[0,1,1,0,0,1,1,0],
		[0,0,1,1,1,1,0,0],
		[0,0,0,1,1,0,0,0],
	]
	var cs := minf(28.0, (size.y - 108.0) / 8.0)
	var gx := 36.0
	var gy := 58.0
	var sig_w := sqrt(clampf(alpha_bar, 0.0, 1.0))
	var noi_w := sqrt(clampf(1.0 - alpha_bar, 0.0, 1.0))

	for r in range(8):
		for c in range(8):
			var clean := float(pattern[r][c])
			var pseudo_n := fposmod(sin(float(r * 13 + c * 31 + 7)) * 43758.5453, 1.0)
			var v := clampf(sig_w * clean + noi_w * pseudo_n, 0.0, 1.0)
			var col := Color(0.22, 0.14, 0.08).lerp(UiStyleBuilder.COL_AMBER_BRIGHT, v)
			draw_rect(Rect2(Vector2(gx + c * cs, gy + r * cs), Vector2(cs - 2.0, cs - 2.0)), col, true)

	var rx := gx + cs * 8.0 + 28.0
	draw_string(font_b, Vector2(rx, 86.0), "前向加噪：x_t = √ᾱ · x_0 + √(1−ᾱ) · ε", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_TEAL)
	draw_string(font, Vector2(rx, 118.0), "信号比例：%.0f%%" % (sig_w * 100.0), HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_EMERALD)
	draw_string(font, Vector2(rx, 144.0), "高斯噪声：%.0f%%" % (noi_w * 100.0), HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_CORAL)
	draw_string(font, Vector2(rx, 180.0), "向左侧拖动时间步 t → 0，观察噪声逐步收敛为晴岚星纹！", HORIZONTAL_ALIGNMENT_LEFT, int(maxf(120.0, size.x - rx - 18.0)), 12, UiStyleBuilder.COL_SUBTEXT)


func _draw_lora_and_freeze() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var r := int(eval_data.get("rank", 8))
	var d := int(eval_data.get("d_model", 512))
	var base_p := int(eval_data.get("base_params", d * d))
	var lora_p := int(eval_data.get("lora_params", 2 * d * r))
	var pct := float(eval_data.get("trainable_percent", 0.0))
	var var_cap := float(eval_data.get("captured_variance", 0.0)) * 100.0
	var curve: Array = eval_data.get("loss_curve", []) as Array

	draw_string(font_b, Vector2(18.0, 26.0), "3.5 LoRA 冻结环 W (%d×%d) + 低秩旁路 B·A (r=%d)" % [d, d, r], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var ring_c := Vector2(118.0, 132.0)
	draw_arc(ring_c, 64.0, 0.0, TAU, 36, UiStyleBuilder.COL_TEAL, 8.0, true)
	draw_circle(ring_c, 50.0, Color(0.16, 0.24, 0.26, 0.92))
	draw_string(font_b, ring_c + Vector2(-40.0, -4.0), "✦ 冻结主干 W", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_CREAM)
	draw_string(font, ring_c + Vector2(-34.0, 16.0), "%d 参数" % base_p, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_TEAL)

	var bx := 214.0
	var a_rect := Rect2(Vector2(bx, 62.0), Vector2(172.0, 56.0))
	var b_rect := Rect2(Vector2(bx, 138.0), Vector2(172.0, 56.0))
	draw_rect(a_rect, Color(0.32, 0.20, 0.11, 0.94), true)
	draw_rect(a_rect, UiStyleBuilder.COL_AMBER_BRIGHT, false, 2.0)
	draw_string(font_b, a_rect.position + Vector2(12.0, 24.0), "矩阵 A (%d × %d)" % [d, r], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	draw_string(font, a_rect.position + Vector2(12.0, 44.0), "可训练降维旁路", HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_CREAM)

	draw_rect(b_rect, Color(0.32, 0.20, 0.11, 0.94), true)
	draw_rect(b_rect, UiStyleBuilder.COL_AMBER_BRIGHT, false, 2.0)
	draw_string(font_b, b_rect.position + Vector2(12.0, 24.0), "矩阵 B (%d × %d)" % [r, d], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)
	draw_string(font, b_rect.position + Vector2(12.0, 44.0), "零初始化 ΔW=0", HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_CREAM)

	draw_string(font_b, Vector2(24.0, 224.0), "可训练参数：%d / %d (%.2f%%)  ·  已捕获信号：%.1f%%" % [lora_p, base_p, pct, var_cap], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_EMERALD if pct <= 15.0 else UiStyleBuilder.COL_CORAL)

	if curve.size() >= 2:
		var gx := 24.0
		var gy := 242.0
		var gw := size.x - 48.0
		var gh := maxf(36.0, size.y - 260.0)
		draw_rect(Rect2(Vector2(gx, gy), Vector2(gw, gh)), COL_WELL_BG, true)
		var pts := PackedVector2Array()
		for i in range(curve.size()):
			pts.append(Vector2(gx + gw * (float(i) / float(curve.size() - 1)), gy + gh * (1.0 - clampf(float(curve[i]), 0.0, 1.0))))
		draw_polyline(pts, UiStyleBuilder.COL_TEAL, 2.5, true)


func _draw_clip_matrix() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var temp := float(eval_data.get("temperature", 0.07))
	var diag := float(eval_data.get("diag_prob", 0.88)) * 100.0
	draw_string(font_b, Vector2(18.0, 26.0), "3.6 CLIP 图文对比对齐矩阵 · 温度 τ=%.2f · 对角正样本概率=%.1f%%" % [temp, diag], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var labels := ["海港夕照", "萤晶洞窟", "浮空天城", "小岚兽"]
	var cs := minf(56.0, (size.y - 96.0) / 4.0)
	var sx := 104.0
	var sy := 66.0
	for i in range(4):
		draw_string(font_b, Vector2(sx + i * cs + 4.0, sy - 10.0), labels[i].left(2), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_TEAL)
		draw_string(font_b, Vector2(20.0, sy + i * cs + cs * 0.56), labels[i], HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)
		for j in range(4):
			var v := (diag / 100.0) if i == j else ((1.0 - diag / 100.0) / 3.0)
			var rect := Rect2(Vector2(sx + j * cs, sy + i * cs), Vector2(cs - 3.0, cs - 3.0))
			var col := Color(0.24 + v * 0.72, 0.16 + v * 0.58, 0.10 + v * 0.20, 0.96)
			draw_rect(rect, col, true)
			if i == j:
				draw_rect(rect, UiStyleBuilder.COL_AMBER_BRIGHT, false, 2.0)
			draw_string(font_b, rect.position + Vector2(10.0, cs * 0.58), "%.2f" % v, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)


func _draw_moe_router() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var topk := int(eval_data.get("top_k", 2))
	var tok_name := str(eval_data.get("token_name", "输入词元"))
	var names: Array = eval_data.get("expert_names", ["句法专家", "数学专家", "代码专家", "视觉专家"]) as Array
	var dense: Array = eval_data.get("softmax_probs", [0.25, 0.25, 0.25, 0.25]) as Array
	var sparse: Array = eval_data.get("sparse_weights", [0.5, 0.5, 0.0, 0.0]) as Array
	var selected: Array = eval_data.get("selected_experts", [0, 1]) as Array

	draw_string(font_b, Vector2(18.0, 26.0), "3.7 MoE 稀疏路由门控 · Top-%d 激活（算力占比 %.0f%%）" % [topk, float(topk) * 25.0], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var src := Vector2(82.0, size.y * 0.52)
	var tok_rect := Rect2(src - Vector2(60.0, 32.0), Vector2(120.0, 64.0))
	draw_rect(tok_rect, COL_CARD_BG, true)
	draw_rect(tok_rect, UiStyleBuilder.COL_AMBER_BRIGHT, false, 2.2)
	draw_string(font_b, tok_rect.position + Vector2(14.0, 24.0), "门控输入", HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_SUBTEXT)
	draw_string(font_b, tok_rect.position + Vector2(14.0, 46.0), tok_name, HORIZONTAL_ALIGNMENT_LEFT, -1, 14, UiStyleBuilder.COL_AMBER_BRIGHT)

	var ex_x := size.x - 216.0
	var gap_y := (size.y - 92.0) / 4.0
	for i in range(mini(4, names.size())):
		var ey := 58.0 + float(i) * gap_y
		var dst := Vector2(ex_x, ey + 24.0)
		var is_on := selected.has(i)
		var sp_w := float(sparse[i]) if i < sparse.size() else 0.0
		var dn_w := float(dense[i]) if i < dense.size() else 0.0
		draw_line(src + Vector2(60.0, 0.0), dst, UiStyleBuilder.COL_EMERALD if is_on else Color(0.85, 0.72, 0.55, 0.24), 2.5 + sp_w * 7.0 if is_on else 1.5, true)
		var er := Rect2(Vector2(ex_x, ey), Vector2(196.0, 46.0))
		draw_rect(er, Color(0.18, 0.30, 0.22, 0.94) if is_on else COL_WELL_BG, true)
		draw_rect(er, UiStyleBuilder.COL_EMERALD if is_on else Color(0.85, 0.72, 0.55, 0.30), false, 2.0 if is_on else 1.0)
		draw_string(font_b, er.position + Vector2(10.0, 19.0), str(names[i]), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM if is_on else UiStyleBuilder.COL_MUTED)
		draw_string(font_b, er.position + Vector2(10.0, 38.0), "路由 %.0f%% (原 %.0f%%)" % [sp_w * 100.0, dn_w * 100.0], HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_EMERALD if is_on else UiStyleBuilder.COL_MUTED)


func _draw_saturation_diag() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var sat := float(eval_data.get("saturated_ratio", 0.08)) * 100.0
	var grad_norm := float(eval_data.get("grad_norm", 0.95))
	draw_string(font_b, Vector2(18.0, 26.0), "3.8 激活饱和与梯度裁剪诊断 · 饱和率=%.1f%% · ‖g‖=%.2f" % [sat, grad_norm], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_EMERALD if sat <= 15.0 else UiStyleBuilder.COL_CORAL)

	var bins := 11
	var bw := (size.x - 64.0) / float(bins)
	var base_y := size.y - 46.0
	var max_h := size.y - 110.0
	for i in range(bins):
		var x_n := (float(i) / float(bins - 1)) * 2.0 - 1.0
		var edge := absf(x_n) > 0.78
		var h_frac := (0.85 if edge else 0.18) if sat > 35.0 else exp(-x_n * x_n * 2.8)
		var bh := clampf(h_frac, 0.08, 1.0) * max_h
		var rect := Rect2(Vector2(28.0 + float(i) * bw, base_y - bh), Vector2(bw - 4.0, bh))
		var col := UiStyleBuilder.COL_CORAL if (edge and sat > 25.0) else UiStyleBuilder.COL_TEAL
		draw_rect(rect, col, true)
	draw_string(font, Vector2(28.0, size.y - 18.0), "-1.0 (负饱和区)                        0.0 (健康线性区)                        +1.0 (正饱和区)", HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_SUBTEXT)


func _draw_ablation_tracker() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	draw_string(font_b, Vector2(18.0, 26.0), "3.9 跨实验消融对比看板 · 验证集指标追踪", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var runs: Array = eval_data.get("runs", [
		{"name": "基线模型 (无正则)", "val_acc": 0.72, "col": UiStyleBuilder.COL_CORAL},
		{"name": "+L2 正则", "val_acc": 0.84, "col": UiStyleBuilder.COL_AMBER},
		{"name": "+早停 +LoRA", "val_acc": 0.94, "col": UiStyleBuilder.COL_EMERALD},
	]) as Array
	var y := 66.0
	var max_w := size.x - 190.0
	for r_var in runs:
		var r: Dictionary = r_var as Dictionary
		var acc := clampf(float(r.get("val_acc", 0.75)), 0.0, 1.0)
		var col: Color = r.get("col", UiStyleBuilder.COL_TEAL)
		draw_string(font_b, Vector2(22.0, y + 22.0), str(r.get("name", "实验")), HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_CREAM)
		draw_rect(Rect2(Vector2(160.0, y + 6.0), Vector2(max_w, 26.0)), COL_WELL_BG, true)
		draw_rect(Rect2(Vector2(160.0, y + 6.0), Vector2(max_w, 26.0)), Color(1.0, 0.84, 0.56, 0.24), false, 1.0)
		draw_rect(Rect2(Vector2(160.0, y + 6.0), Vector2(max_w * acc, 26.0)), col, true)
		draw_string(font, Vector2(168.0 + max_w * acc, y + 24.0), "%.1f%%" % (acc * 100.0), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, col)
		y += 56.0


func _draw_micrograd_dag() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	draw_string(font_b, Vector2(18.0, 26.0), "自动微分计算图 · 前向值 & 反向链式梯度 ∂L/∂v 追踪", HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var nodes: Array = eval_data.get("nodes", [
		{"name": "x", "val": float(eval_data.get("x", 2.0)), "grad": float(eval_data.get("grad_x", -1.5)), "p": Vector2(0.14, 0.34)},
		{"name": "w", "val": float(eval_data.get("w", -1.5)), "grad": float(eval_data.get("grad_w", 2.0)), "p": Vector2(0.14, 0.72)},
		{"name": "x·w", "val": float(eval_data.get("xw", -3.0)), "grad": float(eval_data.get("grad_xw", 1.0)), "p": Vector2(0.46, 0.52)},
		{"name": "tanh(L)", "val": float(eval_data.get("out", -0.99)), "grad": 1.0, "p": Vector2(0.80, 0.52)},
	]) as Array
	var pts: Array[Vector2] = []
	for nv in nodes:
		var n: Dictionary = nv as Dictionary
		var pn: Vector2 = n.get("p", Vector2(0.5, 0.5))
		pts.append(Vector2(pn.x * size.x, pn.y * size.y))
	if pts.size() >= 4:
		draw_line(pts[0], pts[2], UiStyleBuilder.COL_TEAL, 2.4)
		draw_line(pts[1], pts[2], UiStyleBuilder.COL_TEAL, 2.4)
		draw_line(pts[2], pts[3], UiStyleBuilder.COL_AMBER_BRIGHT, 2.8)
	for i in range(nodes.size()):
		var n: Dictionary = nodes[i] as Dictionary
		var p := pts[i]
		var r := Rect2(p - Vector2(54.0, 28.0), Vector2(108.0, 56.0))
		draw_rect(r, COL_CARD_BG, true)
		draw_rect(r, UiStyleBuilder.COL_AMBER_BRIGHT if i == nodes.size() - 1 else UiStyleBuilder.COL_TEAL, false, 2.0)
		draw_string(font_b, r.position + Vector2(8.0, 18.0), "%s = %.2f" % [str(n.get("name", "v")), float(n.get("val", 0.0))], HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_CREAM)
		draw_string(font, r.position + Vector2(8.0, 40.0), "grad = %+.2f" % float(n.get("grad", 0.0)), HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_EMERALD)


func _draw_word2vec_harbor() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var sim := float(eval_data.get("cosine_sim", 0.86))
	draw_string(font_b, Vector2(18.0, 26.0), "海港词向量嵌入空间 · 同上下文余弦相似度 = %.2f" % sim, HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_AMBER_BRIGHT)

	var cx := size.x * 0.5
	var cy := size.y * 0.54
	draw_arc(Vector2(cx, cy), minf(size.x, size.y) * 0.34, 0.0, TAU, 36, Color(1.0, 0.82, 0.52, 0.28), 1.5)
	var pull := clampf(sim, 0.0, 1.0)
	var words := [
		{"w": "货船", "ang": -0.7, "col": UiStyleBuilder.COL_AMBER_BRIGHT},
		{"w": "栈桥", "ang": -0.7 + (1.0 - pull) * 1.4, "col": UiStyleBuilder.COL_AMBER},
		{"w": "海风", "ang": 1.7, "col": UiStyleBuilder.COL_TEAL},
		{"w": "星屑", "ang": 2.4, "col": UiStyleBuilder.COL_VIOLET},
	]
	var rad := minf(size.x, size.y) * 0.30
	for item in words:
		var ang := float(item["ang"])
		var col: Color = item["col"]
		var dst := Vector2(cx + cos(ang) * rad, cy + sin(ang) * rad)
		draw_line(Vector2(cx, cy), dst, col, 2.6, true)
		draw_circle(dst, 7.0, col)
		draw_string(font_b, dst + Vector2(10.0, 4.0), str(item["w"]), HORIZONTAL_ALIGNMENT_LEFT, -1, 13, col)


func _draw_competition_trophy() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var score := int(eval_data.get("score", 0))
	var streak := int(eval_data.get("streak", 0))
	var answered := int(eval_data.get("answered", 0))
	var correct := int(eval_data.get("correct_count", 0))
	var acc := (float(correct) / float(maxi(1, answered))) * 100.0 if answered > 0 else 100.0

	draw_string(font_b, Vector2(18.0, 26.0), "✦ 晴岚知识大赛 · 实时积分与连胜勋章", HORIZONTAL_ALIGNMENT_LEFT, -1, 14, UiStyleBuilder.COL_AMBER_BRIGHT)

	var cx := size.x * 0.5
	var cy := size.y * 0.54
	var rad := minf(size.x, size.y) * 0.28
	draw_arc(Vector2(cx, cy), rad, 0.0, TAU, 48, Color(0.36, 0.24, 0.14, 0.8), 10.0, true)
	draw_arc(Vector2(cx, cy), rad, -PI * 0.5, -PI * 0.5 + TAU * clampf(acc / 100.0, 0.05, 1.0), 48, UiStyleBuilder.COL_AMBER_BRIGHT, 10.0, true)
	draw_string(font_b, Vector2(cx - 46.0, cy - 4.0), "%d 分" % score, HORIZONTAL_ALIGNMENT_LEFT, -1, 24, UiStyleBuilder.COL_AMBER_BRIGHT)
	draw_string(font_b, Vector2(cx - 64.0, cy + 26.0), "连胜 %d · 正确率 %.0f%%" % [streak, acc], HORIZONTAL_ALIGNMENT_LEFT, -1, 13, UiStyleBuilder.COL_EMERALD)


func _draw_tidal_echo_3acts() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	var font := UiStyleBuilder.make_cjk_font(500)
	var acts_cleared := int(eval_data.get("acts_cleared", 0))
	draw_string(font_b, Vector2(18.0, 26.0), "潮汐圣殿 · 三幕训练残响回廊（共鸣进度 %d / 3）" % acts_cleared, HORIZONTAL_ALIGNMENT_LEFT, -1, 14, UiStyleBuilder.COL_AMBER_BRIGHT)

	var col_w := (size.x - 56.0) / 3.0
	var card_h := size.y - 68.0
	var act1: Dictionary = eval_data.get("act1", {}) as Dictionary if eval_data.get("act1") is Dictionary else {}
	var act2: Dictionary = eval_data.get("act2", {}) as Dictionary if eval_data.get("act2") is Dictionary else {}
	var act3: Dictionary = eval_data.get("act3", {}) as Dictionary if eval_data.get("act3") is Dictionary else {}

	var specs := [
		{"title": "第一幕 · 正则化平顺", "ok": bool(act1.get("passed", eval_data.get("act1_regularization_passed", false))), "metric": "曲率降噪 %.0f%%" % (float(act1.get("roughness_reduction_ratio", 0.0)) * 100.0)},
		{"title": "第二幕 · LoRA 旁路", "ok": bool(act2.get("passed", eval_data.get("act2_lora_passed", false))), "metric": "参数占比 %.2f%%" % (float(act2.get("trainable_ratio", 0.0)) * 100.0)},
		{"title": "第三幕 · 收敛稳定态", "ok": bool(act3.get("passed", eval_data.get("act3_convergence_passed", false))), "metric": "Val Loss %.3f" % float(act3.get("validation_loss", 0.0))},
	]
	for i in range(3):
		var sp: Dictionary = specs[i]
		var ok := bool(sp["ok"])
		var bx := 18.0 + float(i) * (col_w + 10.0)
		var rect := Rect2(Vector2(bx, 46.0), Vector2(col_w, card_h))
		draw_rect(rect, COL_CARD_BG, true)
		draw_rect(rect, UiStyleBuilder.COL_EMERALD if ok else UiStyleBuilder.COL_AMBER_BORDER, false, 1.8)
		draw_string(font_b, Vector2(bx + 10.0, 70.0), str(sp["title"]), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, UiStyleBuilder.COL_EMERALD if ok else UiStyleBuilder.COL_AMBER_BRIGHT)
		draw_string(font, Vector2(bx + 10.0, 92.0), "%s · %s" % [str(sp["metric"]), "✓ 共鸣" if ok else "待调谐"], HORIZONTAL_ALIGNMENT_LEFT, -1, 11, UiStyleBuilder.COL_CREAM)


func _draw_generic_curve() -> void:
	var font_b := UiStyleBuilder.make_cjk_font(700)
	draw_string(font_b, Vector2(18.0, 26.0), str(eval_data.get("title", "交互式 AI 算子实验")), HORIZONTAL_ALIGNMENT_LEFT, -1, 14, UiStyleBuilder.COL_AMBER_BRIGHT)
	draw_string(font_b, Vector2(18.0, 64.0), str(eval_data.get("feedback", "调节左侧参数实时观察结果。")), HORIZONTAL_ALIGNMENT_LEFT, int(size.x - 36.0), 13, UiStyleBuilder.COL_TEAL)
