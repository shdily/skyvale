class_name CockpitNode
extends RefCounted
## Training Observatory Cockpit (架构文档 §7.3) — ported from
## src/world/nodes/CockpitNode.ts.
##
## Curved panoramic glass-canopy research bridge with:
##   - Sweeping arched canopy ribs framing the live ocean & NaN storm
##   - Octagonal holographic projection table with volumetric emitter cone,
##     contour-shaded translucent loss terrain, glowing tube trail & live rover
##   - Wrap-around instrument console with rotating LR throttle knob and
##     3 telemetry displays driven by real LabMath.sim_simulate_manual samples
##
## Simulation reuses core/ml/LabMath.gd (simulateManual / sampleAt ports).

const LabMathScript := preload("res://core/ml/LabMath.gd")

const LR_PRESETS: Array[float] = [0.012, 0.03, 0.055, 0.09, 0.16, 0.3, 0.9]
const REPLAY_SECONDS := 12.0
const HOLO_SIZE := 4.2
const HOLO_Y := 2.05
const HOLO_Z := -0.8


## Creates the cockpit node. options: {reduce_motion: bool, terrain: String,
## on_diverge: Callable, on_goal: Callable}. Returns handle Dictionary:
##   {root: Node3D, lr: float, lr_index: int, lr_presets: Array,
##    set_lr_index: Callable, update: Callable, set_reduce_motion: Callable}
static func create(options: Dictionary = {}) -> Dictionary:
	var reduce_motion: bool = bool(options.get("reduce_motion", false))
	var terrain_kind := str(options.get("terrain", "canyon"))
	var on_diverge: Callable = options.get("on_diverge", Callable())
	var on_goal: Callable = options.get("on_goal", Callable())

	var root := Node3D.new()
	root.name = "cockpit"

	var state := {
		"lr_index": 2,
		"clock": 0.0,
		"goal_fired": false,
		"diverge_fired": false,
		"dial_paint": 0.0,
		"reduce_motion": reduce_motion,
	}
	var profile := LabMathScript.terrain_profile(terrain_kind)
	# replay lives inside state (reference container) so set_lr_index can
	# rebind it and update() always observes the latest run.
	state["replay"] = _run_replay(terrain_kind, float(LR_PRESETS[2]), profile)

	_build_bridge(root)
	var holo := _build_hologram(root, terrain_kind, profile)
	var console := _build_console(root)

	# Throttle knob sync.
	_sync_throttle(console["knob"] as Node3D, 2)

	var set_lr_index := func(index: int) -> void:
		var next := clampi(index, 0, LR_PRESETS.size() - 1)
		if next == int(state["lr_index"]):
			return
		state["lr_index"] = next
		_sync_throttle(console["knob"] as Node3D, next)
		var cur: Dictionary = state["replay"]
		var was_diverged := int(cur["diverged_at"]) >= 0
		var fresh: Dictionary = _run_replay(terrain_kind, float(LR_PRESETS[next]), profile)
		state["replay"] = fresh
		state["clock"] = 0.0
		state["goal_fired"] = false
		state["diverge_fired"] = false
		if was_diverged and int(fresh["diverged_at"]) < 0:
			_emit_event("train-recovered", {"step": 0})
		_place_cart(holo, fresh, profile, 0.0)

	var update := func(dt: float) -> void:
		if not bool(state["reduce_motion"]):
			state["clock"] += dt
			(holo["ring"] as Node3D).rotation.z += dt * 0.45
		var replay: Dictionary = state["replay"]
		var total_steps := maxi(1, (replay["samples"] as Array).size() - 1)
		var loop_t := fmod(float(state["clock"]), REPLAY_SECONDS) / REPLAY_SECONDS
		var step_float := loop_t * float(total_steps)
		_place_cart(holo, replay, profile, step_float)
		var sample := LabMathScript.sim_sample_at(replay["samples"] as Array, int(step_float))
		var diverged := is_nan(float(sample["loss"]))
		if diverged and not bool(state["diverge_fired"]):
			state["diverge_fired"] = true
			_emit_event("train-diverged", {"step": int(sample["step"])})
			if on_diverge.is_valid():
				on_diverge.call()
		if not diverged and bool(state["diverge_fired"]) and loop_t < 0.05:
			state["diverge_fired"] = false
		if not diverged and not bool(state["goal_fired"]):
			var minimum: Vector2 = profile["minimum"]
			if Vector2(float(sample["x"]), float(sample["y"])).distance_to(minimum) < 0.5:
				state["goal_fired"] = true
				_emit_event("terrain-goal", {"terrain": terrain_kind, "steps": int(sample["step"])})
				if on_goal.is_valid():
					on_goal.call(int(sample["step"]))
		state["dial_paint"] += dt
		if float(state["dial_paint"]) > 0.16:
			state["dial_paint"] = 0.0
			_paint_displays(console, holo, replay, profile, step_float, diverged)

	var set_reduce_motion := func(value: bool) -> void:
		state["reduce_motion"] = value
		if value:
			_place_cart(holo, state["replay"], profile, 0.0)

	# Dynamic getters — the plain "lr"/"lr_index" fields below are creation-time
	# snapshots; callers that mutate via set_lr_index must read these Callables.
	var get_lr := func() -> float:
		return float(LR_PRESETS[int(state["lr_index"])])
	var get_lr_index := func() -> int:
		return int(state["lr_index"])

	return {
		"root": root,
		"lr": float(LR_PRESETS[int(state["lr_index"])]),
		"lr_index": int(state["lr_index"]),
		"lr_presets": LR_PRESETS.duplicate(),
		"get_lr": get_lr,
		"get_lr_index": get_lr_index,
		"set_lr_index": set_lr_index,
		"update": update,
		"set_reduce_motion": set_reduce_motion,
	}


static func _run_replay(terrain_kind: String, lr: float, profile: Dictionary) -> Dictionary:
	return LabMathScript.sim_simulate_manual(
		terrain_kind, lr, 0.82, profile["start"] as Vector2)


static func _emit_event(event_type: String, payload: Dictionary) -> void:
	## Mirrors emitWorldEvent from world/state/quests.ts — broadcast via the
	## main loop group so quest/UI listeners can react without hard wiring.
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null:
		return
	var bus := tree.root.get_node_or_null("WorldEventBus")
	if bus != null and bus.has_signal("world_event"):
		bus.emit_signal("world_event", {"type": event_type}.merged(payload))


# ============================================================================
# Bridge (buildBridge)
# ============================================================================
static func _build_bridge(root: Node3D) -> void:
	var deck_mat := _solid(Color("#141922"))
	var frame_mat := _solid(Color("#242c38"))
	var brass_mat := _solid(Color("#c89a56"))
	var glow_mat := _emissive(Color("#ffe0a6"), Color("#f2a63b"), 1.5)

	# Multi-tiered octagonal observatory deck.
	var deck := CylinderMesh.new()
	deck.top_radius = 8.8
	deck.bottom_radius = 9.4
	deck.height = 0.5
	deck.radial_segments = 32
	_add(root, deck, deck_mat, Vector3(0, -0.25, 0))
	var rim := TorusMesh.new()
	rim.inner_radius = 8.51
	rim.outer_radius = 8.79
	rim.rings = 10
	rim.ring_segments = 48
	var rim_mi := _add(root, rim, frame_mat, Vector3(0, 0.04, 0))
	rim_mi.rotation.x = PI / 2.0
	var floor_glow := TorusMesh.new()
	floor_glow.inner_radius = 7.86
	floor_glow.outer_radius = 7.94
	floor_glow.rings = 8
	floor_glow.ring_segments = 48
	var fg := _add(root, floor_glow, glow_mat, Vector3(0, 0.02, 0))
	fg.rotation.x = PI / 2.0

	# Continuous sweeping panoramic canopy arches.
	var canopy_r := 8.4
	for z_off in [-2.4, 0.8]:
		var arch := TorusMesh.new()
		arch.inner_radius = canopy_r - 0.16
		arch.outer_radius = canopy_r + 0.16
		arch.rings = 10
		arch.ring_segments = 48
		var arch_mi := _add(root, arch, frame_mat, Vector3(0, 0.0, z_off))
		# Half torus: keep full ring but sink lower half below deck (reads as arch).
		arch_mi.scale = Vector3(1, 1, 1)
		var trim := TorusMesh.new()
		trim.inner_radius = canopy_r - 0.22
		trim.outer_radius = canopy_r - 0.14
		trim.rings = 8
		trim.ring_segments = 48
		var trim_mi := _add(root, trim, brass_mat, Vector3(0, 0.0, z_off + 0.05))

	# Two slender angled side mullions framing the panoramic window.
	for sx in [-1.0, 1.0]:
		var mullion := CylinderMesh.new()
		mullion.top_radius = 0.08
		mullion.bottom_radius = 0.1
		mullion.height = 7.6
		mullion.radial_segments = 10
		var mi := _add(root, mullion, frame_mat, Vector3(sx * 5.8, 3.6, -1.6))
		mi.rotation.z = sx * 0.32

	# Warm overhead reading light.
	var light := OmniLight3D.new()
	light.light_color = Color("#ffdfad")
	light.light_energy = 2.2
	light.omni_range = 16.0
	light.position = Vector3(0, 5.2, 2.5)
	root.add_child(light)


# ============================================================================
# Hologram (buildHologram)
# ============================================================================
static func _build_hologram(root: Node3D, terrain_kind: String, profile: Dictionary) -> Dictionary:
	var ped_mat := _solid(Color("#1e2632"))
	var pedestal := CylinderMesh.new()
	pedestal.top_radius = 2.55
	pedestal.bottom_radius = 2.95
	pedestal.height = 1.35
	pedestal.radial_segments = 8
	_add(root, pedestal, ped_mat, Vector3(0, 0.68, HOLO_Z))
	var collar := TorusMesh.new()
	collar.inner_radius = 2.5
	collar.outer_radius = 2.66
	collar.rings = 10
	collar.ring_segments = 32
	var collar_mi := _add(root, collar, _solid(Color("#d49f54")), Vector3(0, 1.38, HOLO_Z))
	collar_mi.rotation.x = PI / 2.0

	# Rotating luminous emitter ring.
	var ring := TorusMesh.new()
	ring.inner_radius = HOLO_SIZE * 0.56 - 0.045
	ring.outer_radius = HOLO_SIZE * 0.56 + 0.045
	ring.rings = 10
	ring.ring_segments = 48
	var ring_mi := _add(root, ring, _emissive(Color("#88f2ff"), Color("#2cd4e0"), 1.8),
		Vector3(0, HOLO_Y - 0.15, HOLO_Z))
	ring_mi.rotation.x = PI / 2.0

	# Upward volumetric projection cone (translucent additive).
	var cone_mat := _emissive(Color("#4de2f0"), Color("#4de2f0"), 0.8)
	cone_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	cone_mat.albedo_color = Color("#4de2f0", 0.18)
	cone_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var cone := CylinderMesh.new()
	cone.top_radius = HOLO_SIZE * 0.58
	cone.bottom_radius = 1.7
	cone.height = 0.9
	cone.radial_segments = 24
	_add(root, cone, cone_mat, Vector3(0, HOLO_Y - 0.55, HOLO_Z))

	# Contour-shaded translucent hologram of the live loss terrain.
	var range_val := float(profile["range"])
	var scale := HOLO_SIZE / (2.0 * range_val)
	var bounds := _compute_bounds(terrain_kind, range_val)
	var terrain_mesh := _build_holo_terrain(terrain_kind, profile, range_val, scale, bounds)
	var terrain_mi := _add(root, terrain_mesh, _holo_terrain_material(), Vector3(0, HOLO_Y, HOLO_Z))

	# Goal spire at the true minimum.
	var minimum: Vector2 = profile["minimum"]
	var goal_y := _holo_y(float(LabMathScript.terrain_height(terrain_kind, minimum.x, minimum.y)), bounds)
	var spire := CylinderMesh.new()
	spire.top_radius = 0.015
	spire.bottom_radius = 0.03
	spire.height = 0.65
	spire.radial_segments = 8
	_add(root, spire, _emissive(Color("#78f2bc"), Color("#3dc38a"), 2.0),
		Vector3(minimum.x * scale, goal_y + 0.32, HOLO_Z + minimum.y * scale))

	# Mini glowing rover beacon.
	var holo_cart := Node3D.new()
	root.add_child(holo_cart)
	var cart_core := BoxMesh.new()
	cart_core.size = Vector3(0.24, 0.14, 0.32)
	_add(holo_cart, cart_core, _emissive(Color("#fff3d6"), Color("#f2a63b"), 2.0), Vector3.ZERO)
	var halo := TorusMesh.new()
	halo.inner_radius = 0.18
	halo.outer_radius = 0.24
	halo.rings = 4
	halo.ring_segments = 24
	var halo_mi := _add(holo_cart, halo, _unshaded(Color("#ffe082", 0.85)), Vector3(0, -0.05, 0))
	halo_mi.rotation.x = -PI / 2.0

	return {"ring": ring_mi, "cart": holo_cart, "terrain": terrain_mi,
		"scale": scale, "bounds": bounds}


static func _build_holo_terrain(terrain_kind: String, profile: Dictionary,
		range_val: float, scale: float, bounds: Dictionary) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var segs := 48
	var low_col := Color("#2cd4e0")
	var mid_col := Color("#e8a33d")
	var hi_col := Color("#ff705c")
	var lo := float(bounds["lo"])
	var hi := float(bounds["hi"])
	for r in range(segs):
		for c in range(segs):
			for dc in [[0, 0], [1, 0], [0, 1], [1, 0], [0, 1], [1, 1]]:
				var gx := float(c + int(dc[0]))
				var gz := float(r + int(dc[1]))
				var px := -range_val + (2.0 * range_val * gx) / float(segs)
				var pz := -range_val + (2.0 * range_val * gz) / float(segs)
				var raw := float(LabMathScript.terrain_height(terrain_kind, px, pz))
				var t := clampf((raw - lo) / maxf(hi - lo, 0.01), 0.0, 1.0)
				var y := pow(t, 0.78) * 1.35
				var col: Color = low_col.lerp(mid_col, t * 2.0) if t < 0.5 else mid_col.lerp(hi_col, (t - 0.5) * 2.0)
				st.set_color(col)
				st.set_normal(Vector3.UP)
				st.set_uv(Vector2(gx / float(segs), gz / float(segs)))
				st.add_vertex(Vector3(px * scale, y, pz * scale))
	st.generate_normals()
	return st.commit()


static func _compute_bounds(terrain_kind: String, range_val: float) -> Dictionary:
	var lo := INF
	var hi := -INF
	for i in range(33):
		var x := -range_val + (2.0 * range_val * float(i)) / 32.0
		for j in range(33):
			var y := -range_val + (2.0 * range_val * float(j)) / 32.0
			var h := float(LabMathScript.terrain_height(terrain_kind, x, y))
			lo = minf(lo, h)
			hi = maxf(hi, h)
	return {"lo": lo, "hi": maxf(hi, lo + 0.01)}


static func _holo_y(raw_h: float, bounds: Dictionary) -> float:
	var t := clampf((raw_h - float(bounds["lo"])) / maxf(float(bounds["hi"]) - float(bounds["lo"]), 0.01), 0.0, 1.0)
	return HOLO_Y + pow(t, 0.78) * 1.35


# ============================================================================
# Console & instruments (buildConsoleAndGauges)
# ============================================================================
static func _build_console(root: Node3D) -> Dictionary:
	var housing_mat := _solid(Color("#1a202b"))
	var accent_mat := _emissive(Color("#ffdf9e"), Color("#f2a63b"), 1.3)

	# Beveled wrap-around control desk + accent rail.
	var desk := BoxMesh.new()
	desk.size = Vector3(6.8, 1.15, 1.85)
	_add(root, desk, housing_mat, Vector3(0, 0.65, 3.85))
	var rail := BoxMesh.new()
	rail.size = Vector3(6.5, 0.06, 0.08)
	_add(root, rail, accent_mat, Vector3(0, 1.25, 2.95))

	# Physically rotating rotary LR knob.
	var knob := Node3D.new()
	knob.position = Vector3(0, 1.34, 3.6)
	knob.rotation.x = 0.28
	root.add_child(knob)
	var dial_base := CylinderMesh.new()
	dial_base.top_radius = 0.42
	dial_base.bottom_radius = 0.48
	dial_base.height = 0.16
	dial_base.radial_segments = 20
	_add(knob, dial_base, _solid(Color("#2b3442")), Vector3.ZERO)
	_add(knob, BoxMesh.new(), accent_mat, Vector3(0, 0.02, -0.14), Vector3(0.06, 0.19, 0.32))

	# 3 instrument panels angled toward the seat (emissive screens; live
	# telemetry is repainted via ImageTexture in _paint_displays).
	var panels := {}
	panels["loss"] = _make_panel(root, housing_mat, Vector3(-2.05, 1.72, 3.35), Vector2(1.35, 1.35), 0.22)
	panels["curve"] = _make_panel(root, housing_mat, Vector3(0, 1.88, 3.05), Vector2(1.85, 0.92), 0.0)
	panels["step"] = _make_panel(root, housing_mat, Vector3(2.05, 1.72, 3.35), Vector2(1.35, 1.35), -0.22)
	return {"knob": knob, "panels": panels}


static func _make_panel(root: Node3D, housing_mat: StandardMaterial3D,
		pos: Vector3, size: Vector2, rot_y: float) -> Dictionary:
	var bezel := BoxMesh.new()
	bezel.size = Vector3(size.x + 0.12, size.y + 0.12, 0.08)
	var bezel_mi := _add(root, bezel, housing_mat, pos)
	bezel_mi.rotation = Vector3(-0.34, rot_y, 0)
	var img := Image.create(160, int(160.0 * size.y / size.x), false, Image.FORMAT_RGB8)
	img.fill(Color("#0d1219"))
	var tex := ImageTexture.create_from_image(img)
	var screen_mat := StandardMaterial3D.new()
	screen_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	screen_mat.albedo_texture = tex
	screen_mat.emission_enabled = true
	screen_mat.emission_texture = tex
	screen_mat.emission = Color.WHITE
	screen_mat.emission_energy_multiplier = 0.9
	screen_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var screen := BoxMesh.new()
	screen.size = Vector3(size.x, size.y, 0.02)
	var screen_mi := _add(bezel_mi, screen, screen_mat, Vector3(0, 0, 0.045))
	return {"mesh": screen_mi, "texture": tex, "image": img}


static func _sync_throttle(knob: Node3D, lr_index: int) -> void:
	var t := float(lr_index) / maxf(float(LR_PRESETS.size() - 1), 1.0)
	knob.rotation.y = (0.5 - t) * PI * 1.35


static func _place_cart(holo: Dictionary, replay: Dictionary, profile: Dictionary, step_float: float) -> void:
	var sample := LabMathScript.sim_sample_at(replay["samples"] as Array, int(step_float))
	var terrain_kind := str(profile["kind"])
	var range_val := float(profile["range"])
	var scale := float(holo["scale"])
	var px := float(sample["x"]) if not is_nan(float(sample["loss"])) else float((profile["start"] as Vector2).x)
	var py := float(sample["y"]) if not is_nan(float(sample["loss"])) else float((profile["start"] as Vector2).y)
	var bounds: Dictionary = holo["bounds"]
	var raw := float(LabMathScript.terrain_height(terrain_kind, px, py))
	var cart: Node3D = holo["cart"]
	cart.position = Vector3(px * scale, _holo_y(raw, bounds) + 0.1, HOLO_Z + py * scale)


static func _paint_displays(console: Dictionary, holo: Dictionary, replay: Dictionary,
		profile: Dictionary, step_float: float, diverged: bool) -> void:
	var samples := replay["samples"] as Array
	var total := maxi(1, samples.size() - 1)
	var sample := LabMathScript.sim_sample_at(samples, int(step_float))
	var panels: Dictionary = console["panels"]
	# LOSS dial.
	var loss_img: Image = panels["loss"]["image"]
	loss_img.fill(Color("#0d1219"))
	_draw_dial(loss_img, "NaN" if diverged else "%.1f" % float(sample["loss"]), "LOSS",
		1.0 if diverged else clampf(float(sample["loss"]) / 60.0, 0.0, 1.0),
		Color("#f0595e") if diverged else Color("#ff9d57"))
	(panels["loss"]["texture"] as ImageTexture).update(loss_img)
	# STEP dial.
	var step_img: Image = panels["step"]["image"]
	step_img.fill(Color("#0d1219"))
	_draw_dial(step_img, str(int(step_float)), "STEP", clampf(step_float / float(total), 0.0, 1.0), Color("#5b8cff"))
	(panels["step"]["texture"] as ImageTexture).update(step_img)
	# Live loss sparkline.
	var curve_img: Image = panels["curve"]["image"]
	curve_img.fill(Color("#0d1219"))
	_draw_sparkline(curve_img, samples, int(step_float), diverged)
	(panels["curve"]["texture"] as ImageTexture).update(curve_img)


static func _draw_dial(img: Image, readout: String, label: String, value01: float, color: Color) -> void:
	# Simplified vector dial: arc track + value arc + needle (pixel-plotted).
	var w := img.get_width()
	var h := img.get_height()
	var cx := w / 2.0
	var cy := h / 2.0
	var r := minf(w, h) * 0.37
	var start := PI * 0.78
	var end := PI * 2.22
	var track := Color(0.86, 0.91, 0.96, 0.14)
	var steps := 64
	for i in range(steps + 1):
		var a := lerpf(start, end, float(i) / float(steps))
		_plot_disc(img, cx + cos(a) * r, cy + sin(a) * r, 2.0, track)
	var clamped := clampf(value01, 0.0, 1.0)
	for i in range(int(steps * clamped) + 1):
		var a2 := lerpf(start, end, float(i) / float(steps))
		_plot_disc(img, cx + cos(a2) * r, cy + sin(a2) * r, 2.0, color)
	var angle := start + (end - start) * clamped
	for i in range(int(r * 0.76)):
		var t := float(i) / (r * 0.76)
		_plot_disc(img, cx + cos(angle) * r * 0.76 * t, cy + sin(angle) * r * 0.76 * t, 1.0, Color("#f4f6f9"))
	# Readout bar (text rendering omitted in headless parity — block glyph).
	_plot_disc(img, cx, cy + h * 0.18, 4.0, color)


static func _draw_sparkline(img: Image, samples: Array, upto: int, diverged: bool) -> void:
	var w := img.get_width()
	var h := img.get_height()
	var stroke := Color("#f0595e") if diverged else Color("#f2a63b")
	var max_step := maxi(1, samples.size() - 1)
	var prev: Vector2i = Vector2i(-1, -1)
	for i in range(mini(upto, samples.size() - 1) + 1):
		var s := samples[i] as Dictionary
		if is_nan(float(s["loss"])):
			break
		var x := int(2.0 + float(i) / float(max_step) * float(w - 4))
		var y_norm := clampf(float(s["loss"]) / 65.0, 0.0, 1.0)
		var y := int(h - 3.0 - y_norm * float(h - 6))
		if prev.x >= 0:
			_plot_line(img, prev, Vector2i(x, y), stroke)
		prev = Vector2i(x, y)


static func _plot_disc(img: Image, cx: float, cy: float, radius: float, color: Color) -> void:
	var w := img.get_width()
	var h := img.get_height()
	var r := int(ceil(radius))
	for dy in range(-r, r + 1):
		for dx in range(-r, r + 1):
			var px := int(cx) + dx
			var py := int(cy) + dy
			if px < 0 or py < 0 or px >= w or py >= h:
				continue
			if Vector2(float(dx), float(dy)).length_squared() <= radius * radius:
				img.set_pixel(px, py, color)


static func _plot_line(img: Image, a: Vector2i, b: Vector2i, color: Color) -> void:
	var steps := maxi(absi(b.x - a.x), absi(b.y - a.y))
	if steps == 0:
		_plot_disc(img, float(a.x), float(a.y), 1.0, color)
		return
	for i in range(steps + 1):
		var t := float(i) / float(steps)
		_plot_disc(img, lerpf(float(a.x), float(b.x), t), lerpf(float(a.y), float(b.y), t), 1.0, color)


# ============================================================================
# Primitive helpers
# ============================================================================
static func _solid(color: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = 0.8
	return mat


static func _emissive(color: Color, emission: Color, energy: float) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.emission_enabled = true
	mat.emission = emission
	mat.emission_energy_multiplier = energy
	return mat


static func _unshaded(color: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = color
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	return mat


static func _holo_terrain_material() -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(1, 1, 1, 0.86)
	mat.emission_enabled = true
	mat.emission = Color("#3a6a78")
	mat.emission_energy_multiplier = 0.45
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat


static func _add(parent: Node3D, mesh: Mesh, mat: Material, pos: Vector3,
		size: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	if size != Vector3.ZERO and mesh is BoxMesh:
		(mesh as BoxMesh).size = size
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	return mi