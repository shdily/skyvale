class_name LossIslandNode
extends RefCounted
## Sci-Fi Orbital Terrain Proving Ground — ported from src/world/nodes/LossIslandNode.ts.
## Houses the real analytic loss landscape (1.2 bowl / 1.3 canyon / 1.5 basins /
## 2.7 plateau) inside a massive armored octagonal orbital containment ring with:
##   - holographic elevation relief (dark obsidian-basalt & oceanic-slate palette)
##   - 18 sculpted basalt-and-bronze survey buttresses tracking the contour crown
##   - a gleaming hover-rover aligned to the real gradient & surface normal
##   - a luminous plasma trajectory tube from the real descent replay
##   - a pulsing emerald singularity goal gate at the true global minimum
##
## Simulation & terrain math reuse core/ml/LabMath.gd (terrain.ts / simulation.ts
## ports). Foundation plinth comes from OrbitalPlatform.gd (orbitalPlatform.ts).

const LabMathScript := preload("res://core/ml/LabMath.gd")
const OrbitalScript := preload("res://world/nodes/OrbitalPlatform.gd")
const LMB := preload("res://world/nodes/LandmarkNodeBuilder.gd")

const REPLAY_SECONDS := 14.0
const FLOOR_Y := 2.0
const RELIEF_H := 8.8


## Creates the loss island for a world_islands.json def.
## options: {theme: "light"|"dark", reduce_motion: bool}.
## Returns handle Dictionary: {root, id, label_anchor, deck_y, update,
## set_completed, set_reduce_motion, approach_view}.
static func create(def: Dictionary, options: Dictionary = {}) -> Dictionary:
	# State container so lambdas mutate by reference (GDScript captures by value).
	var state := {"reduce_motion": bool(options.get("reduce_motion", false))}
	var theme := str(options.get("theme", "dark"))
	var def_id := str(def.get("id", "island"))
	var terrain_kind := str(def.get("terrain", "canyon")) if def.has("terrain") and str(def.get("terrain", "")) != "" else "canyon"
	var accent := Color(str(def.get("accent", "#38e2f0")))
	var sector_id := str(def.get("sectorId", "sector-start"))
	var size := float(def.get("size", 26))
	var surface_radius := size * 0.58
	var pos: Array = def["position"]
	var ground := Vector3(float(pos[0]), 0.0, float(pos[2]))

	var root := Node3D.new()
	root.name = def_id
	root.position = ground

	var profile := LabMathScript.terrain_profile(terrain_kind)
	var bounds := _compute_height_bounds(terrain_kind, profile)
	var lr := 0.055 if terrain_kind == "canyon" else 0.08
	var replay: Dictionary = LabMathScript.sim_simulate_manual(terrain_kind, lr, 0.82,
		profile["start"] as Vector2)

	# Armored octagonal orbital platform ring cradling the holographic terrain.
	var platform := OrbitalScript.build(surface_radius * 1.16, accent, sector_id, 0.58, 8)
	var deck_y := float(platform["deck_y"])
	root.add_child(platform["root"] as Node3D)

	var ctx := {"root": root, "profile": profile, "bounds": bounds,
		"surface_radius": surface_radius, "deck_y": deck_y, "accent": accent,
		"terrain_kind": terrain_kind}

	_build_terrain(ctx)
	_build_orbital_pylons(ctx)
	var cart := _build_rover(root)
	var goal := _build_goal_gate(ctx, profile)
	_build_trail(ctx, replay, profile)

	# Beacon at the true minimum.
	var beacon := OrbitalScript.build_holo_beacon(24.0, 0.92, accent)
	var min_pos := _param_to_local(ctx, profile["minimum"] as Vector2)
	(beacon["root"] as Node3D).position = min_pos
	root.add_child(beacon["root"] as Node3D)

	var label_anchor := ground + Vector3(0, FLOOR_Y + RELIEF_H + 4.4, 0)

	# Theme + initial rover placement.
	var beacon_gain := 0.45 if theme == "light" else 1.0
	(beacon["set_gain"] as Callable).call(beacon_gain)
	_place_rover(ctx, cart, replay, profile, 0.0)

	var clock := [0.0]
	var update := func(dt: float) -> void:
		if bool(state["reduce_motion"]):
			return
		clock[0] += dt
		(platform["update"] as Callable).call(dt)
		var total := maxi(1, (replay["samples"] as Array).size() - 1)
		var loop_t := fmod(clock[0], REPLAY_SECONDS) / REPLAY_SECONDS
		_place_rover(ctx, cart, replay, profile, loop_t * float(total))
		(beacon["set_pulse"] as Callable).call(0.75 + sin(clock[0] * 1.4) * 0.25)
		for i in range(goal["rings"].size()):
			var ring: MeshInstance3D = goal["rings"][i]
			ring.rotation.y += dt * (0.9 if i == 0 else -0.65)
			ring.rotation.z += dt * 0.35

	var set_completed := func(completed: bool) -> void:
		var hex := LMB.SCI_GREEN if completed else accent
		(beacon["set_color"] as Callable).call(hex)
		(platform["set_accent"] as Callable).call(hex)

	var set_reduce_motion := func(value: bool) -> void:
		state["reduce_motion"] = value
		if value:
			_place_rover(ctx, cart, replay, profile, 0.0)

	var approach_view := func() -> Dictionary:
		var center: Vector3 = root.position
		var min_local := _param_to_local(ctx, profile["minimum"] as Vector2)
		return {
			"position": center + Vector3(24, 19, 28),
			"look_at": center + Vector3(min_local.x * 0.35, FLOOR_Y + 3.0, min_local.z * 0.35),
		}

	return {
		"root": root, "id": def_id, "label_anchor": label_anchor, "deck_y": deck_y,
		"update": update, "set_completed": set_completed,
		"set_reduce_motion": set_reduce_motion, "approach_view": approach_view,
	}


static func _compute_height_bounds(terrain_kind: String, profile: Dictionary) -> Dictionary:
	var range_val := float(profile["range"])
	var lo := INF
	var hi := -INF
	var steps := 40
	for i in range(steps + 1):
		var x := -range_val + (2.0 * range_val * float(i)) / float(steps)
		for j in range(steps + 1):
			var y := -range_val + (2.0 * range_val * float(j)) / float(steps)
			if Vector2(x, y).length() > range_val * 1.04:
				continue
			var h := float(LabMathScript.terrain_height(terrain_kind, x, y))
			lo = minf(lo, h)
			hi = maxf(hi, h)
	return {"lo": lo, "hi": maxf(hi, lo + 0.01)}


static func _loss_to_y(ctx: Dictionary, raw_loss: float) -> float:
	var bounds: Dictionary = ctx["bounds"]
	var t := clampf((raw_loss - float(bounds["lo"])) / maxf(float(bounds["hi"]) - float(bounds["lo"]), 0.01), 0.0, 1.0)
	return FLOOR_Y + pow(t, 0.78) * RELIEF_H


static func _param_to_local(ctx: Dictionary, param: Vector2) -> Vector3:
	var profile: Dictionary = ctx["profile"]
	var radius := float(profile["range"])
	var scale := float(ctx["surface_radius"]) / radius
	var px := clampf(param.x, -radius, radius)
	var py := clampf(param.y, -radius, radius)
	return Vector3(px * scale,
		_loss_to_y(ctx, float(LabMathScript.terrain_height(str(ctx["terrain_kind"]), px, py))),
		py * scale)


static func _surface_normal_at(ctx: Dictionary, param: Vector2) -> Vector3:
	var profile: Dictionary = ctx["profile"]
	var radius := float(profile["range"])
	var eps := 0.08
	var scale := float(ctx["surface_radius"]) / radius
	var kind := str(ctx["terrain_kind"])
	var hx1 := _loss_to_y(ctx, float(LabMathScript.terrain_height(kind, param.x + eps, param.y)))
	var hx0 := _loss_to_y(ctx, float(LabMathScript.terrain_height(kind, param.x - eps, param.y)))
	var hz1 := _loss_to_y(ctx, float(LabMathScript.terrain_height(kind, param.x, param.y + eps)))
	var hz0 := _loss_to_y(ctx, float(LabMathScript.terrain_height(kind, param.x, param.y - eps)))
	return Vector3(-(hx1 - hx0) / (2.0 * eps * scale), 1.0,
		-(hz1 - hz0) / (2.0 * eps * scale)).normalized()


## Contour-shaded relief disc with beveled armored containment wall (buildTerrain).
static func _build_terrain(ctx: Dictionary) -> void:
	var root: Node3D = ctx["root"]
	var mi := MeshInstance3D.new()
	mi.name = "island-terrain"
	mi.mesh = _rebuild_terrain_triangles(ctx)
	# LossIslandNode.ts:227 assigns reliefMaterial(surfaceRadius, def.accent) to the
	# terrain, so the survey-relief shading must actually reach the mesh. A bare
	# StandardMaterial3D here left PainterlyRelief.create_relief_material() with zero
	# call sites and shipped an unrelieved disc.
	var mat: Material = null
	var radius: float = float(ctx.get("surface_radius", 0.0))
	var accent: Color = ctx.get("accent", Color("#f2a63b")) as Color
	if radius > 0.0:
		mat = PainterlyRelief.create_relief_material(radius, accent)
	if mat == null:
		mat = StandardMaterial3D.new()
		mat.vertex_color_use_as_albedo = true
		mat.roughness = 0.6
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	root.add_child(mi)


## Triangle-list rebuild of the relief disc (clean indexed→vertex pass).
static func _rebuild_terrain_triangles(ctx: Dictionary) -> ArrayMesh:
	var kind := str(ctx["terrain_kind"])
	var profile: Dictionary = ctx["profile"]
	var radius := float(profile["range"])
	var surface_radius := float(ctx["surface_radius"])
	var deck_y := float(ctx["deck_y"])
	var segments := 76
	var inner_frac := 0.84
	var outer_r := surface_radius * 1.12
	var bounds: Dictionary = ctx["bounds"]

	var low_col := Color("#09131f")
	var mid_col := Color("#132436")
	var warm_col := Color("#233a52")
	var peak_col := Color("#3b5873")
	var rim_col := Color("#141c28")

	var grid: Array[Dictionary] = []
	var grid_size := segments + 1
	for r in range(grid_size):
		for c in range(grid_size):
			var u := (float(c) / float(segments)) * 2.0 - 1.0
			var v := (float(r) / float(segments)) * 2.0 - 1.0
			var dx := u * sqrt(maxf(0.0, 1.0 - v * v * 0.5))
			var dz := v * sqrt(maxf(0.0, 1.0 - u * u * 0.5))
			var rr := Vector2(dx, dz).length()
			var wx: float
			var wz: float
			if rr <= inner_frac:
				wx = (dx / inner_frac) * surface_radius
				wz = (dz / inner_frac) * surface_radius
			else:
				var outer_scale := surface_radius / inner_frac + (outer_r - surface_radius / inner_frac) \
					* ((rr - inner_frac) / (1.0 - inner_frac))
				wx = dx * outer_scale
				wz = dz * outer_scale
			var param_r := minf(rr / inner_frac, 1.0)
			var dir_x := dx / rr if rr > 1e-5 else 0.0
			var dir_z := dz / rr if rr > 1e-5 else 0.0
			var px := clampf(dir_x * param_r * radius, -radius, radius)
			var pz := clampf(dir_z * param_r * radius, -radius, radius)
			var raw_loss := float(LabMathScript.terrain_height(kind, px, pz))
			var k := clampf((raw_loss - float(bounds["lo"])) / maxf(float(bounds["hi"]) - float(bounds["lo"]), 0.01), 0.0, 1.0)
			var surf_y := _loss_to_y(ctx, raw_loss)
			var y: float
			if rr <= inner_frac:
				y = surf_y
			else:
				var t := (rr - inner_frac) / maxf(1.0 - inner_frac, 0.001)
				y = lerpf(surf_y, deck_y - 0.1, pow(t, 1.3))
			var col: Color
			if rr <= inner_frac * 1.02:
				if k < 0.35:
					col = low_col.lerp(mid_col, k / 0.35)
				elif k < 0.72:
					col = mid_col.lerp(warm_col, (k - 0.35) / 0.37)
				else:
					col = warm_col.lerp(peak_col, (k - 0.72) / 0.28)
			else:
				var edge_t := clampf((rr - inner_frac) / (1.0 - inner_frac), 0.0, 1.0)
				col = warm_col.lerp(rim_col, pow(edge_t, 0.55))
			var ao := 0.72 + 0.28 * clampf((y - 1.2) / (FLOOR_Y + RELIEF_H), 0.0, 1.0)
			grid.append({"pos": Vector3(wx, y, wz), "col": col * ao})

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	# Triangle winding is (i00, i01, i10) / (i01, i11, i10) so generate_normals()
	# yields UP-facing normals. The opposite order makes the relief disc inside-out:
	# painterly_cut_stone.gdshader renders cull_back, so a downward-facing inner plot
	# is discarded and the deck/collar/ground behind it shows through — this is what
	# made the surface_mode 7 survey relief (contour bands + graticule) invisible on
	# island-terrain. Source parity: relief.ts renders FrontSide over an up-facing
	# PlaneGeometry, i.e. the same up-normal orientation this winding produces.
	for r in range(segments):
		for c in range(segments):
			var i00 := r * grid_size + c
			var i01 := i00 + 1
			var i10 := i00 + grid_size
			var i11 := i10 + 1
			for idx in [i00, i01, i10, i01, i11, i10]:
				var cell: Dictionary = grid[idx]
				st.set_color(cell["col"] as Color)
				st.set_normal(Vector3.UP)
				st.set_uv(Vector2.ZERO)
				st.add_vertex(cell["pos"] as Vector3)
	st.generate_normals()
	return st.commit()


## 18 basalt-and-bronze survey buttresses tracking the contour crown (buildOrbitalPylons).
static func _build_orbital_pylons(ctx: Dictionary) -> void:
	var root: Node3D = ctx["root"]
	var kind := str(ctx["terrain_kind"])
	var profile: Dictionary = ctx["profile"]
	var radius := float(profile["range"])
	var surface_radius := float(ctx["surface_radius"])
	var deck_y := float(ctx["deck_y"])
	var outer := surface_radius * 1.12

	var stone_mat := LMB._painterly_solid(Color("#96a4b6"))
	var bronze_mat := LMB._painterly_solid(Color("#cfa870"))
	# ctx["accent"] is already a Color; wrapping it in str() then Color() raised
	# "Invalid color name" at runtime, so every pylon glow fell back to white.
	var accent_col: Color = ctx["accent"] as Color
	var glow_mat := LMB._mat(accent_col, accent_col, 1.8)

	var body := LMB._new_body(root)
	for i in range(18):
		var a := float(i) * PI / 9.0
		var cx := cos(a)
		var cz := sin(a)
		var crown := _loss_to_y(ctx, float(LabMathScript.terrain_height(kind, cx * radius, cz * radius)))
		var hero := i % 3 == 0
		var span := crown - deck_y
		var pos := Vector3(cx * outer, 0, cz * outer)
		if span > 1.4:
			var dr := outer - surface_radius
			var rib_len := sqrt(dr * dr + span * span)
			var rib := CylinderMesh.new()
			rib.top_radius = 0.31
			rib.bottom_radius = 0.31
			rib.height = rib_len
			rib.radial_segments = 6
			var rib_mi := MeshInstance3D.new()
			rib_mi.mesh = rib
			rib_mi.material_override = stone_mat
			rib_mi.position = Vector3(cx * (outer - dr * 0.5 + 0.12), (crown + deck_y) * 0.5 - 0.08, cz * (outer - dr * 0.5 + 0.12))
			var dir := Vector3(-cx * dr, span, -cz * dr).normalized()
			var up_axis := Vector3.UP.cross(dir)
			if up_axis.length_squared() > 1e-6:
				rib_mi.basis = Basis(up_axis.normalized(),
					acos(clampf(Vector3.UP.dot(dir), -1.0, 1.0)))
			root.add_child(rib_mi)
			var cs := CollisionShape3D.new()
			var cshape := CylinderShape3D.new()
			cshape.height = rib_len
			cshape.radius = 0.31
			cs.shape = cshape
			cs.position = rib_mi.position
			cs.rotation = rib_mi.basis.get_euler()
			body.add_child(cs)
			# Bronze crown courses.
			LMB._add_box(root, null, bronze_mat, Vector3(0.84, 0.19, 1.02 if hero else 0.68),
				Vector3(cx * (surface_radius + 0.22), crown - 0.13, cz * (surface_radius + 0.22)))
			LMB._add_box(root, null, stone_mat, Vector3(0.91, 0.33, 1.14 if hero else 0.78),
				Vector3(cx * (surface_radius + 0.29), crown - 0.39, cz * (surface_radius + 0.29)))
		var width := 1.08 if hero else 0.66
		LMB._add_cyl(root, body, stone_mat, width * 0.76, width, 1.25, 8,
			Vector3(pos.x, deck_y + 0.49, pos.z))
		LMB._add_cyl(root, null, bronze_mat, width * 0.86, width * 0.86, 0.15, 8,
			Vector3(pos.x, deck_y + 1.13, pos.z))
		if hero:
			var height := maxf(2.2, span * 0.53)
			LMB._add_cyl(root, body, stone_mat, 0.39, 0.64, height, 8,
				Vector3(pos.x + cx * 0.14, deck_y + 1.2 + height * 0.5, pos.z + cz * 0.14))
			LMB._add_cyl(root, null, bronze_mat, 0.55, 0.43, 0.32, 8,
				Vector3(pos.x + cx * 0.14, deck_y + 1.28 + height, pos.z + cz * 0.14))
			LMB._add_mesh(root, LMB._make_octahedron(0.29), glow_mat,
				Vector3(pos.x + cx * 0.14, deck_y + 1.78 + height, pos.z + cz * 0.14))


## Armored sci-fi hover-rover with plasma thrusters and twin headlights (buildRover).
static func _build_rover(root: Node3D) -> Node3D:
	var cart := Node3D.new()
	cart.name = "island-cart"
	var hull := BoxMesh.new()
	hull.size = Vector3(1.05, 0.36, 1.55)
	var hull_mi := LMB._add_mesh(cart, hull, LMB._mat(Color("#e6eef8")), Vector3(0, 0.48, 0))
	hull_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	var canopy := BoxMesh.new()
	canopy.size = Vector3(0.72, 0.32, 0.75)
	LMB._add_mesh(cart, canopy, LMB._mat(Color("#38e2f0"), Color("#14849c"), 0.85), Vector3(0, 0.72, -0.08))
	var thruster_mat := LMB._mat(Color("#ffdf9e"), Color("#f2a63b"), 2.2)
	for pad in [Vector3(-0.56, 0.32, 0.48), Vector3(0.56, 0.32, 0.48),
			Vector3(-0.56, 0.32, -0.48), Vector3(0.56, 0.32, -0.48)]:
		var pod := CylinderMesh.new()
		pod.top_radius = 0.24
		pod.bottom_radius = 0.28
		pod.height = 0.14
		pod.radial_segments = 12
		LMB._add_mesh(cart, pod, LMB._mat(Color("#1e2736")), pad)
		var glow := CylinderMesh.new()
		glow.top_radius = 0.16
		glow.bottom_radius = 0.2
		glow.height = 0.06
		glow.radial_segments = 10
		LMB._add_mesh(cart, glow, thruster_mat, Vector3(pad.x, 0.23, pad.z))
	var visor := BoxMesh.new()
	visor.size = Vector3(0.66, 0.08, 0.08)
	LMB._add_mesh(cart, visor, thruster_mat, Vector3(0, 0.48, 0.78))
	cart.scale = Vector3.ONE * 1.25
	root.add_child(cart)
	return cart


## Pulsing emerald singularity goal gate (buildGoalGate).
static func _build_goal_gate(ctx: Dictionary, profile: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var goal_group := Node3D.new()
	goal_group.name = "island-flag"
	goal_group.position = _param_to_local(ctx, profile["minimum"] as Vector2)
	root.add_child(goal_group)

	var goal_mat := LMB._mat(Color("#7ef7c4"), Color("#34d399"), 2.2)
	var pad := CylinderMesh.new()
	pad.top_radius = 1.1
	pad.bottom_radius = 1.35
	pad.height = 0.24
	pad.radial_segments = 8
	LMB._add_mesh(goal_group, pad, LMB._mat(Color("#1c2638")), Vector3(0, 0.1, 0))
	LMB._add_mesh(goal_group, LMB._make_octahedron(0.68), goal_mat, Vector3(0, 1.95, 0))

	var rings: Array[MeshInstance3D] = []
	for i in range(2):
		var torus := TorusMesh.new()
		torus.inner_radius = 1.15 + i * 0.32 - 0.055
		torus.outer_radius = 1.15 + i * 0.32 + 0.055
		torus.rings = 8
		torus.ring_segments = 32
		var ring := LMB._add_mesh(goal_group, torus, goal_mat, Vector3(0, 1.95, 0))
		ring.rotation.x = PI / 3.0 if i == 0 else -PI / 3.0
		rings.append(ring)
	return {"group": goal_group, "rings": rings}


## Luminous plasma trajectory tube from the descent replay (buildTrail).
static func _build_trail(ctx: Dictionary, replay: Dictionary, profile: Dictionary) -> void:
	var root: Node3D = ctx["root"]
	var raw_pts: Array[Vector3] = []
	for s_v in replay["samples"] as Array:
		var s: Dictionary = s_v
		if is_nan(float(s["loss"])):
			break
		var p := _param_to_local(ctx, Vector2(float(s["x"]), float(s["y"])))
		p.y += 0.32
		if raw_pts.is_empty() or raw_pts[raw_pts.size() - 1].distance_squared_to(p) > 0.04:
			raw_pts.append(p)
	if raw_pts.size() < 2:
		raw_pts = [Vector3(0, 2.5, 0), Vector3(0.5, 2.5, 0.5)]
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLE_STRIP)
	var segs := mini(120, raw_pts.size() * 3)
	for i in range(segs + 1):
		var t := float(i) / float(segs)
		var p := LMB._catmull_rom(raw_pts, t)
		st.set_normal(Vector3.UP)
		st.add_vertex(p + Vector3(0, 0.14, 0))
		st.add_vertex(p - Vector3(0, 0.14, 0))
	# No generate_normals() here: this ribbon is a PRIMITIVE_TRIANGLE_STRIP, and
	# Godot only supports normal generation on TRIANGLES (it errors otherwise).
	# Every vertex already carries an explicit UP normal above, which is what the
	# trail wants anyway.
	var mi := MeshInstance3D.new()
	mi.name = "island-trail"
	mi.mesh = st.commit()
	mi.material_override = LMB._mat(Color("#ffe29c"), Color("#f2a63b"), 1.85)
	root.add_child(mi)


## Rover placement aligned to gradient & surface normal (placeRoverAt).
static func _place_rover(ctx: Dictionary, cart: Node3D, replay: Dictionary,
		profile: Dictionary, step_float: float) -> void:
	var sample := LabMathScript.sim_sample_at(replay["samples"] as Array, int(step_float))
	var kind := str(ctx["terrain_kind"])
	var radius := float(profile["range"])
	var px := float(sample["x"]) if not is_nan(float(sample["loss"])) else float((profile["start"] as Vector2).x)
	var py := float(sample["y"]) if not is_nan(float(sample["loss"])) else float((profile["start"] as Vector2).y)
	cart.position = _param_to_local(ctx, Vector2(px, py))
	var normal := _surface_normal_at(ctx, Vector2(px, py))
	var grad := LabMathScript.terrain_gradient(kind, px, py)
	var g_len := grad.length()
	var forward := Vector3(-grad.x / g_len, 0, -grad.y / g_len) if g_len > 0.001 else Vector3(0, 0, 1)
	var right := normal.cross(forward).normalized()
	if right.length_squared() < 0.001:
		right = Vector3(1, 0, 0)
	forward = right.cross(normal).normalized()
	cart.basis = Basis(right, normal, forward)