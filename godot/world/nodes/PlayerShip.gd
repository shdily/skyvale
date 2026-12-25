class_name PlayerShip
extends RefCounted
## AAA playable sci-fi combat interceptor "VANGUARD-IX 先锋号" — ported from
## src/world/nodes/PlayerShip.ts.
##
## Hard-surface multi-layered design:
##   - Sculpted multi-chine stealth prow, armored cockpit glass with canopy struts,
##     dorsal fusion-reactor spine with 5 machined heat-sink cooling fins
##   - Dual-tier swept interceptor delta wings with forward twin Plasma Railguns
##     (animated recoil & muzzle flash) and canted twin tail fins
##   - Twin deep-recessed ion turbine housings with spinning plasma rings,
##     double-layered thruster cones and ion contrail spark stream
##   - Fresnel hexagonal energy shield bubble that flashes on damage / regen
##   - "火种-Ω" evolving AI core companion orb orbiting the wingtip (4 stages)
##
## update(dt, camera, telemetry) chases the camera like the source flight rig.

const LMB := preload("res://world/nodes/LandmarkNodeBuilder.gd")

## Telemetry contract (ShipTelemetry in the source).
## {speed: float, boosting: bool, flying: bool, strafe: float(-1..1),
##  climb: float(-1..1), yaw_rate: float}


## Creates the starship. Returns handle Dictionary:
##   {root, ship_model, set_companion_stage, trigger_fire, trigger_shield_flash,
##    apply_theme, set_reduce_motion, set_visible, update,
##    get_muzzle_world_positions, get_world_position}
static func create(reduce_motion: bool = false) -> Dictionary:
	var root := Node3D.new()
	root.name = "player-starship"
	var hull_root := Node3D.new()
	root.add_child(hull_root)
	# Geometry faces -Z; rotate PI so the nose leads the camera-forward chase.
	var ship_model := Node3D.new()
	ship_model.rotation.y = PI
	hull_root.add_child(ship_model)

	var state := {
		"clock": 0.0, "reduce_motion": reduce_motion,
		"smooth_roll": 0.0, "smooth_pitch": 0.0, "smooth_thrust": 0.25,
		"gun_recoil": 0.0, "muzzle_timer": 0.0, "shield_flash": 0.0,
		"companion_stage": 0,
	}

	var mats := _build_materials()
	var hull := _build_hull(ship_model, mats)
	state["hull"] = hull
	var turbines := _build_turbines(ship_model, mats, hull)
	var shield := _build_shield(ship_model)
	var companion := _build_companion(ship_model, mats)
	var trail := _build_trail(root)

	var trigger_fire := func() -> void:
		state["gun_recoil"] = 1.0
		state["muzzle_timer"] = 0.09

	var trigger_shield_flash := func(hex: Color = Color("#38e2f0"), strength: float = 1.0) -> void:
		(shield["mat"] as StandardMaterial3D).emission = hex
		state["shield_flash"] = maxf(float(state["shield_flash"]), strength)

	var set_companion_stage := func(stage: int) -> void:
		state["companion_stage"] = clampi(stage, 0, 3)
		var palette := [
			{"col": "#9ceeff", "em": "#38e2f0", "intensity": 1.25},
			{"col": "#ffd68a", "em": "#f2a63b", "intensity": 1.55},
			{"col": "#8ef8ff", "em": "#26d9ec", "intensity": 1.75},
			{"col": "#dcb8ff", "em": "#a78bfa", "intensity": 2.0},
		]
		var p: Dictionary = palette[int(state["companion_stage"])]
		var core_mat: StandardMaterial3D = companion["core_mat"]
		core_mat.albedo_color = Color(str(p["col"]))
		core_mat.emission = Color(str(p["em"]))
		core_mat.emission_energy_multiplier = float(p["intensity"])
		(companion["ring_a"] as Node3D).visible = int(state["companion_stage"]) >= 1
		(companion["ring_b"] as Node3D).visible = int(state["companion_stage"]) >= 2
		(companion["crown"] as Node3D).visible = int(state["companion_stage"]) >= 3

	var apply_theme := func(theme: String) -> void:
		var light := theme == "light"
		(mats["hull"] as StandardMaterial3D).albedo_color = Color("#eef4fb") if light else Color("#dce8f6")
		(mats["armor"] as StandardMaterial3D).albedo_color = Color("#3d516b") if light else Color("#26354d")
		(mats["glow"] as StandardMaterial3D).emission_energy_multiplier = 1.5 if light else 2.5
		(trail["mat"] as StandardMaterial3D).transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		(trail["mat"] as StandardMaterial3D).albedo_color = Color("#6ff6ff", 0.42 if light else 0.7)

	var set_reduce_motion := func(value: bool) -> void:
		state["reduce_motion"] = value

	var set_visible := func(value: bool) -> void:
		root.visible = value

	var update := func(dt: float, camera: Camera3D, telemetry: Dictionary) -> void:
		if not root.visible:
			return
		_update_ship(dt, camera, telemetry, root, hull_root, ship_model, state, mats,
			turbines, shield, companion, trail)

	var get_muzzle_world_positions := func() -> Array:
		# Node3D computes global_transform on access (no updateMatrixWorld needed).
		var xf := ship_model.global_transform
		return [xf * Vector3(-1.38, -0.14, -1.86), xf * Vector3(1.38, -0.14, -1.86)]

	var get_world_position := func() -> Vector3:
		return hull_root.global_position

	return {
		"root": root, "ship_model": ship_model,
		"set_companion_stage": set_companion_stage,
		"trigger_fire": trigger_fire,
		"trigger_shield_flash": trigger_shield_flash,
		"apply_theme": apply_theme,
		"set_reduce_motion": set_reduce_motion,
		"set_visible": set_visible,
		"update": update,
		"get_muzzle_world_positions": get_muzzle_world_positions,
		"get_world_position": get_world_position,
	}


static func _build_materials() -> Dictionary:
	var hull_mat := StandardMaterial3D.new()
	hull_mat.albedo_color = Color("#e2edf9")
	hull_mat.metallic = 0.85
	hull_mat.roughness = 0.3
	var armor_mat := StandardMaterial3D.new()
	armor_mat.albedo_color = Color("#26354d")
	armor_mat.metallic = 0.55
	armor_mat.roughness = 0.5
	var canopy_mat := StandardMaterial3D.new()
	canopy_mat.albedo_color = Color("#6bf2ff")
	canopy_mat.emission_enabled = true
	canopy_mat.emission = Color("#1bcbe0")
	canopy_mat.emission_energy_multiplier = 1.35
	canopy_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	canopy_mat.albedo_color = Color("#6bf2ff", 0.8)
	var glow_mat := StandardMaterial3D.new()
	glow_mat.albedo_color = Color("#b8fcff")
	glow_mat.emission_enabled = true
	glow_mat.emission = Color("#38e2f0")
	glow_mat.emission_energy_multiplier = 2.5
	var gold_mat := StandardMaterial3D.new()
	gold_mat.albedo_color = Color("#ffcf7d")
	gold_mat.emission_enabled = true
	gold_mat.emission = Color("#f2a63b")
	gold_mat.emission_energy_multiplier = 1.6
	return {"hull": hull_mat, "armor": armor_mat, "canopy": canopy_mat,
		"glow": glow_mat, "gold": gold_mat}


## Multi-chine stealth fuselage + cockpit + reactor spine + delta wings + railguns.
## Returns dict with gun barrels / muzzle flashes / strobes for animation.
static func _build_hull(ship_model: Node3D, mats: Dictionary) -> Dictionary:
	var gun_barrels: Array = []
	var muzzle_flashes: Array = []
	var hull_mat: StandardMaterial3D = mats["hull"]
	var armor_mat: StandardMaterial3D = mats["armor"]
	var canopy_mat: StandardMaterial3D = mats["canopy"]
	var glow_mat: StandardMaterial3D = mats["glow"]
	var gold_mat: StandardMaterial3D = mats["gold"]

	# 1. Core fuselage + belly keel.
	var core := BoxMesh.new()
	core.size = Vector3(1.18, 0.46, 2.85)
	LMB._add_mesh(ship_model, core, hull_mat, Vector3.ZERO)
	var belly := BoxMesh.new()
	belly.size = Vector3(0.84, 0.26, 2.4)
	LMB._add_mesh(ship_model, belly, armor_mat, Vector3(0, -0.24, -0.18))

	# Faceted stealth prow (extruded pentagon profile → twin-prism approximation).
	var prow := CylinderMesh.new()
	prow.top_radius = 0.05
	prow.bottom_radius = 0.58
	prow.height = 2.15
	prow.radial_segments = 5
	var prow_mi := LMB._add_mesh(ship_model, prow, hull_mat, Vector3(0, -0.12, -2.3))
	prow_mi.rotation.x = -PI / 2.0

	# Side armored intake cowlings + glow slits.
	for side in [-1.0, 1.0]:
		var intake := BoxMesh.new()
		intake.size = Vector3(0.36, 0.34, 1.45)
		LMB._add_mesh(ship_model, intake, armor_mat, Vector3(side * 0.72, -0.02, -0.52))
		var intake_glow := BoxMesh.new()
		intake_glow.size = Vector3(0.24, 0.14, 0.08)
		LMB._add_mesh(ship_model, intake_glow, glow_mat, Vector3(side * 0.72, -0.02, -1.26))

	# 2. Armored glass cockpit canopy + titanium frame arch.
	var canopy := SphereMesh.new()
	canopy.radius = 0.46
	canopy.height = 0.92
	canopy.radial_segments = 20
	canopy.rings = 14
	var canopy_mi := LMB._add_mesh(ship_model, canopy, canopy_mat, Vector3(0, 0.24, -0.78))
	canopy_mi.scale = Vector3(0.95, 0.56, 2.05)
	var arch := TorusMesh.new()
	arch.inner_radius = 0.385
	arch.outer_radius = 0.495
	arch.rings = 6
	arch.ring_segments = 16
	LMB._add_mesh(ship_model, arch, armor_mat, Vector3(0, 0.22, -0.55))

	# 3. Dorsal fusion-reactor spine + conduit + 5 heat-sink fins.
	var spine := BoxMesh.new()
	spine.size = Vector3(0.46, 0.22, 2.05)
	LMB._add_mesh(ship_model, spine, armor_mat, Vector3(0, 0.28, 0.28))
	var conduit := BoxMesh.new()
	conduit.size = Vector3(0.14, 0.09, 1.85)
	LMB._add_mesh(ship_model, conduit, glow_mat, Vector3(0, 0.41, 0.32))
	for i in range(5):
		var fin := BoxMesh.new()
		fin.size = Vector3(0.58, 0.05, 0.14)
		LMB._add_mesh(ship_model, fin, gold_mat, Vector3(0, 0.38, -0.35 + i * 0.34))

	# 4. Swept delta wings (extruded polygon → tapered box approximation).
	for side in [-1.0, 1.0]:
		var wing := BoxMesh.new()
		wing.size = Vector3(2.65, 0.12, 1.66)
		var wing_mi := LMB._add_mesh(ship_model, wing, hull_mat, Vector3(side * 1.7, 0.02, 0.2))
		wing_mi.rotation.z = side * -0.07
		wing_mi.rotation.y = side * 0.28
		# Armored strake.
		var strake := BoxMesh.new()
		strake.size = Vector3(1.25, 0.16, 0.55)
		var strake_mi := LMB._add_mesh(ship_model, strake, armor_mat, Vector3(side * 1.28, 0.08, 0.35))
		strake_mi.rotation.y = side * -0.32
		# Canted tail stabilizer + glow tip.
		var tail := BoxMesh.new()
		tail.size = Vector3(0.09, 0.84, 1.18)
		var tail_mi := LMB._add_mesh(ship_model, tail, armor_mat, Vector3(side * 1.12, 0.42, 0.96))
		tail_mi.rotation.z = side * -0.3
		var tip := BoxMesh.new()
		tip.size = Vector3(0.11, 0.14, 0.72)
		var tip_mi := LMB._add_mesh(ship_model, tip, glow_mat, Vector3(side * 1.24, 0.78, 1.05))
		tip_mi.rotation.z = side * -0.3
		# Winglet + nav strobe (port amber / starboard cyan).
		var winglet := BoxMesh.new()
		winglet.size = Vector3(0.08, 0.48, 0.78)
		var winglet_mi := LMB._add_mesh(ship_model, winglet, armor_mat, Vector3(side * 2.95, 0.02, 0.88))
		winglet_mi.rotation.z = side * 0.35
		var strobe_mat := StandardMaterial3D.new()
		var strobe_col := Color("#ff9d57") if side < 0.0 else Color("#38e2f0")
		strobe_mat.albedo_color = strobe_col
		strobe_mat.emission_enabled = true
		strobe_mat.emission = strobe_col
		strobe_mat.emission_energy_multiplier = 2.6
		var strobe := BoxMesh.new()
		strobe.size = Vector3(0.1, 0.1, 0.62)
		LMB._add_mesh(ship_model, strobe, strobe_mat, Vector3(side * 3.04, 0.22, 0.88))
		# Forward under-wing plasma railgun (recoil barrel + muzzle flash).
		var mount := BoxMesh.new()
		mount.size = Vector3(0.24, 0.22, 0.85)
		LMB._add_mesh(ship_model, mount, armor_mat, Vector3(side * 1.38, -0.14, -0.25))
		var barrel := CylinderMesh.new()
		barrel.top_radius = 0.065
		barrel.bottom_radius = 0.085
		barrel.height = 1.35
		barrel.radial_segments = 10
		var barrel_mi := LMB._add_mesh(ship_model, barrel, gold_mat, Vector3(side * 1.38, -0.14, -1.08))
		barrel_mi.rotation.x = PI / 2.0
		var flash_mat := StandardMaterial3D.new()
		flash_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		flash_mat.albedo_color = Color("#a8fbff", 0.0)
		flash_mat.emission_enabled = true
		flash_mat.emission = Color("#a8fbff")
		flash_mat.emission_energy_multiplier = 2.0
		flash_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		var flash_mesh := SphereMesh.new()
		flash_mesh.radius = 0.28
		flash_mesh.height = 0.56
		flash_mesh.radial_segments = 10
		flash_mesh.rings = 8
		var flash_mi := LMB._add_mesh(ship_model, flash_mesh, flash_mat, Vector3(side * 1.38, -0.14, -1.82))
		gun_barrels.append(barrel_mi)
		muzzle_flashes.append(flash_mi)

	# Ship under-glow light.
	var light := OmniLight3D.new()
	light.light_color = Color("#38e2f0")
	light.light_energy = 1.4
	light.omni_range = 18.0
	light.position = Vector3(0, -0.4, 1.4)
	ship_model.add_child(light)
	return {"gun_barrels": gun_barrels, "muzzle_flashes": muzzle_flashes}


## Twin deep-recessed ion turbine housings + dual-layer plasma plumes.
static func _build_turbines(ship_model: Node3D, mats: Dictionary, hull: Dictionary) -> Dictionary:
	var armor_mat: StandardMaterial3D = mats["armor"]
	var hull_mat: StandardMaterial3D = mats["hull"]
	var glow_mat: StandardMaterial3D = mats["glow"]
	var turbine_rings: Array[MeshInstance3D] = []
	var plumes: Array[MeshInstance3D] = []
	var core_plumes: Array[MeshInstance3D] = []

	for side in [-1.0, 1.0]:
		# Nacelle + shroud.
		var nacelle := CylinderMesh.new()
		nacelle.top_radius = 0.3
		nacelle.bottom_radius = 0.36
		nacelle.height = 1.65
		nacelle.radial_segments = 16
		var nac_mi := LMB._add_mesh(ship_model, nacelle, armor_mat, Vector3(side * 0.5, -0.02, 1.08))
		nac_mi.rotation.x = PI / 2.0
		var shroud := CylinderMesh.new()
		shroud.top_radius = 0.38
		shroud.bottom_radius = 0.34
		shroud.height = 0.38
		shroud.radial_segments = 16
		var shroud_mi := LMB._add_mesh(ship_model, shroud, hull_mat, Vector3(side * 0.5, -0.02, 1.72))
		shroud_mi.rotation.x = PI / 2.0
		# Nozzle glow ring.
		var ring := TorusMesh.new()
		ring.inner_radius = 0.225
		ring.outer_radius = 0.335
		ring.rings = 8
		ring.ring_segments = 18
		turbine_rings.append(LMB._add_mesh(ship_model, ring, glow_mat, Vector3(side * 0.5, -0.02, 1.88)))
		# Double-layer volumetric plumes (additive cones).
		var outer_mat := _plume_material(Color("#38e2f0"), 0.85)
		var outer := CylinderMesh.new()
		outer.top_radius = 0.32
		outer.bottom_radius = 0.02
		outer.height = 2.5
		outer.radial_segments = 16
		var outer_mi := LMB._add_mesh(ship_model, outer, outer_mat, Vector3(side * 0.5, -0.02, 3.1))
		outer_mi.rotation.x = -PI / 2.0
		plumes.append(outer_mi)
		var inner_mat := _plume_material(Color.WHITE, 0.92)
		var inner := CylinderMesh.new()
		inner.top_radius = 0.17
		inner.bottom_radius = 0.01
		inner.height = 1.65
		inner.radial_segments = 12
		var inner_mi := LMB._add_mesh(ship_model, inner, inner_mat, Vector3(side * 0.5, -0.02, 2.67))
		inner_mi.rotation.x = -PI / 2.0
		core_plumes.append(inner_mi)

	return {"rings": turbine_rings, "plumes": plumes, "core_plumes": core_plumes}


## Fresnel-style hexagonal energy shield bubble (additive unshaded sphere).
static func _build_shield(ship_model: Node3D) -> Dictionary:
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color("#38e2f0", 0.0)
	mat.emission_enabled = true
	mat.emission = Color("#38e2f0")
	mat.emission_energy_multiplier = 1.4
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var mesh := SphereMesh.new()
	mesh.radius = 2.85
	mesh.height = 5.7
	mesh.radial_segments = 24
	mesh.rings = 16
	var mi := LMB._add_mesh(ship_model, mesh, mat, Vector3.ZERO)
	mi.scale = Vector3(1.18, 0.56, 1.05)
	return {"mesh": mi, "mat": mat}


## "火种-Ω" evolving holographic AI core artifact orbiting the right wingtip.
static func _build_companion(ship_model: Node3D, mats: Dictionary) -> Dictionary:
	var comp_root := Node3D.new()
	comp_root.position = Vector3(2.18, 0.48, -1.05)
	ship_model.add_child(comp_root)

	var core_mat := StandardMaterial3D.new()
	core_mat.albedo_color = Color("#9ceeff")
	core_mat.emission_enabled = true
	core_mat.emission = Color("#38e2f0")
	core_mat.emission_energy_multiplier = 1.35
	var core := LMB._add_mesh(comp_root, LMB._make_octahedron(0.145), core_mat, Vector3.ZERO)

	var cage_mat := StandardMaterial3D.new()
	cage_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	cage_mat.albedo_color = Color("#6ff6ff", 0.42)
	cage_mat.emission_enabled = true
	cage_mat.emission = Color("#6ff6ff")
	cage_mat.emission_energy_multiplier = 0.8
	cage_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var cage := SurfaceTool.new()
	cage.begin(Mesh.PRIMITIVE_LINES)
	for i in range(8):
		var meridian := Basis(Vector3.UP, TAU*i/8.0)
		for j in range(6):
			var a := PI*j/6.0
			var b := PI*(j+1)/6.0
			var p := Vector3(sin(a),cos(a),0.0)*0.225
			cage.add_vertex(meridian*p)
			cage.add_vertex(meridian*Vector3(sin(b),cos(b),0.0)*0.225)
			if j > 0:
				cage.add_vertex(meridian*p)
				cage.add_vertex(Basis(Vector3.UP,TAU*(i+1)/8.0)*p)
	LMB._add_mesh(comp_root, cage.commit(), cage_mat, Vector3.ZERO)

	var ring_mat := StandardMaterial3D.new()
	ring_mat.albedo_color = Color("#e6b86a")
	ring_mat.emission_enabled = true
	ring_mat.emission = Color("#d89336")
	ring_mat.emission_energy_multiplier = 0.65

	var seed_halo := TorusMesh.new()
	seed_halo.inner_radius = 0.256
	seed_halo.outer_radius = 0.284
	seed_halo.rings = 6
	seed_halo.ring_segments = 24
	var halo_mi := LMB._add_mesh(comp_root, seed_halo, ring_mat, Vector3.ZERO)
	halo_mi.rotation.x = PI * 0.38

	var ring_a_mesh := TorusMesh.new()
	ring_a_mesh.inner_radius = 0.34
	ring_a_mesh.outer_radius = 0.38
	ring_a_mesh.rings = 8
	ring_a_mesh.ring_segments = 28
	var ring_a := LMB._add_mesh(comp_root, ring_a_mesh, ring_mat, Vector3.ZERO)

	var ring_b_mesh := TorusMesh.new()
	ring_b_mesh.inner_radius = 0.434
	ring_b_mesh.outer_radius = 0.466
	ring_b_mesh.rings = 8
	ring_b_mesh.ring_segments = 28
	var ring_b := LMB._add_mesh(comp_root, ring_b_mesh, core_mat, Vector3.ZERO)
	ring_b.rotation.x = PI * 0.45

	var crown := Node3D.new()
	comp_root.add_child(crown)
	for i in range(3):
		var a := float(i) / 3.0 * TAU
		LMB._add_mesh(crown, LMB._make_octahedron(0.068), ring_mat,
			Vector3(cos(a) * 0.56, 0, sin(a) * 0.56))

	return {"root": comp_root, "core_mat": core_mat, "core": core,
		"ring_a": ring_a, "ring_b": ring_b, "crown": crown}


## World-space ion contrail spark stream (56-point ring buffer).
static func _build_trail(root: Node3D) -> Dictionary:
	var trail_count := 56
	var mm := MultiMeshInstance3D.new()
	var mesh := SphereMesh.new()
	mesh.radius = 0.1
	mesh.height = 0.2
	mesh.radial_segments = 6
	mesh.rings = 4
	mm.multimesh = MultiMesh.new()
	mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	mm.multimesh.mesh = mesh
	mm.multimesh.use_colors = true
	mm.multimesh.instance_count = trail_count
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color("#6ff6ff", 0.7)
	mat.emission_enabled = true
	mat.emission = Color("#6ff6ff")
	mat.emission_energy_multiplier = 1.6
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mm.material_override = mat
	root.add_child(mm)
	# Park all sparks far below the world until emitted.
	for i in range(trail_count):
		mm.multimesh.set_instance_transform(i, Transform3D(Basis.IDENTITY, Vector3(0, -999, 0)))
		mm.multimesh.set_instance_color(i, Color("#6ff6ff"))
	return {"mm": mm, "mat": mat, "count": trail_count, "head": 0}


static func _plume_material(color: Color, opacity: float) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(color, opacity * 0.5)
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 1.2 + opacity * 1.5
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat


## Per-frame flight animation (update in the source): camera chase, smoothed
## roll/pitch, gun recoil, shield decay, companion orbit, plume scaling, trail.
static func _update_ship(dt: float, camera: Camera3D, telemetry: Dictionary,
		root: Node3D, hull_root: Node3D, ship_model: Node3D, state: Dictionary,
		mats: Dictionary, turbines: Dictionary, shield: Dictionary,
		companion: Dictionary, trail: Dictionary) -> void:
	var step := minf(dt, 0.05)
	if not bool(state["reduce_motion"]):
		state["clock"] += step
	var clock := float(state["clock"])

	var forward: Vector3 = -camera.global_transform.basis.z
	var right := forward.cross(camera.global_transform.basis.y).normalized()
	var up := right.cross(forward).normalized()

	var speed := float(telemetry.get("speed", 0.0))
	var boosting := bool(telemetry.get("boosting", false))
	var flying := bool(telemetry.get("flying", false))
	var strafe := float(telemetry.get("strafe", 0.0))
	var climb := float(telemetry.get("climb", 0.0))
	var yaw_rate := float(telemetry.get("yaw_rate", 0.0))

	var speed_ratio := clampf(speed / 42.0, 0.0, 1.6)
	var target_thrust := 1.5 if (boosting or flying) else 0.3 + speed_ratio * 0.68
	state["smooth_thrust"] += (target_thrust - float(state["smooth_thrust"])) * minf(1.0, step * 7.5)
	var smooth_thrust := float(state["smooth_thrust"])

	# Chase position ahead of & below the camera.
	var forward_dist := 11.4 + smooth_thrust * 1.1
	var down_offset := 2.75 + (0.08 * sin(clock * 2.1) if not bool(state["reduce_motion"]) else 0.0)
	var target_pos: Vector3 = camera.global_position + forward * forward_dist - up * down_offset
	hull_root.global_position = target_pos
	var look_at := target_pos + forward * 32.0
	hull_root.look_at(look_at, Vector3.UP)

	# Smoothed banking roll & pitch.
	var target_roll := clampf(-strafe * 0.36 - yaw_rate * 0.44, -0.56, 0.56)
	var target_pitch := clampf(climb * 0.25, -0.3, 0.3)
	state["smooth_roll"] += (target_roll - float(state["smooth_roll"])) * minf(1.0, step * 8.5)
	state["smooth_pitch"] += (target_pitch - float(state["smooth_pitch"])) * minf(1.0, step * 8.5)
	if not bool(state["reduce_motion"]):
		hull_root.rotate_z(float(state["smooth_roll"]))
		hull_root.rotate_x(float(state["smooth_pitch"]))

	# Gun barrel recoil recovery + muzzle flash fade.
	var hull: Dictionary = state.get("hull", {})
	if not hull.is_empty():
		var recoil := float(state["gun_recoil"])
		if recoil > 0.0:
			recoil = maxf(0.0, recoil - step * 8.5)
			state["gun_recoil"] = recoil
			for barrel_v in hull["gun_barrels"] as Array:
				var barrel: MeshInstance3D = barrel_v
				barrel.position.z = -1.08 + recoil * 0.24
		var muzzle_timer := float(state["muzzle_timer"])
		if muzzle_timer > 0.0:
			muzzle_timer = maxf(0.0, muzzle_timer - step)
			state["muzzle_timer"] = muzzle_timer
			var op := muzzle_timer / 0.09
			for flash_v in hull["muzzle_flashes"] as Array:
				var flash: MeshInstance3D = flash_v
				var fm := flash.material_override as StandardMaterial3D
				if fm != null:
					fm.albedo_color = Color("#a8fbff", op * 0.95)
				flash.scale = Vector3.ONE * (0.75 + op * 0.65)

	# Shield decay.
	var shield_flash := float(state["shield_flash"])
	if shield_flash > 0.0:
		state["shield_flash"] = maxf(0.0, shield_flash - step * 2.1)
	var shield_mat: StandardMaterial3D = shield["mat"]
	shield_mat.albedo_color = Color(shield_mat.albedo_color, float(state["shield_flash"]) * 0.5)
	shield_mat.emission_energy_multiplier = 1.4 * float(state["shield_flash"])

	# Companion orbit around the right wingtip.
	if not bool(state["reduce_motion"]):
		var comp_root: Node3D = companion["root"]
		comp_root.position.y = 0.48 + sin(clock * 2.4) * 0.11
		comp_root.position.x = 2.18 + cos(clock * 1.4) * 0.07
		comp_root.rotation.y = clock * 0.75
		var stage := int(state["companion_stage"])
		if stage >= 1:
			(companion["ring_a"] as Node3D).rotation.z = clock * 1.3
		if stage >= 2:
			(companion["ring_b"] as Node3D).rotation.y = -clock * 1.65
		if stage >= 3:
			(companion["crown"] as Node3D).rotation.y = clock * 1.1

	# Turbine rings spin + plumes scale with thrust.
	var flicker := 1.0 if bool(state["reduce_motion"]) else 0.92 + sin(clock * 28.0) * 0.08
	var plume_z := (0.48 + smooth_thrust * 1.15) * flicker
	var plume_w := 0.82 + smooth_thrust * 0.38
	var rings: Array = turbines["rings"]
	var plumes: Array = turbines["plumes"]
	var core_plumes: Array = turbines["core_plumes"]
	for i in range(rings.size()):
		(rings[i] as MeshInstance3D).rotation.z += step * (4.0 + smooth_thrust * 6.0)
		var outer := plumes[i] as MeshInstance3D
		outer.scale = Vector3(plume_w, plume_z, plume_w)
		var om := outer.material_override as StandardMaterial3D
		if om != null:
			om.emission = Color("#8cf8ff") if (boosting or flying) else Color("#38e2f0")
			om.emission_energy_multiplier = minf(0.98, 0.45 + smooth_thrust * 0.45) * 2.0
		(core_plumes[i] as MeshInstance3D).scale = Vector3(plume_w * 0.85, plume_z * 0.95, plume_w * 0.85)

	# Ion contrail sparks behind the nozzles.
	if not bool(state["reduce_motion"]) and (speed > 1.5 or flying):
		var xf := ship_model.global_transform
		var emit_a := xf * Vector3(-0.5, -0.02, 2.2)
		var emit_b := xf * Vector3(0.5, -0.02, 2.2)
		var mm: MultiMeshInstance3D = trail["mm"]
		var n := int(trail["count"])
		var head := int(trail["head"])
		mm.multimesh.set_instance_transform(head % n, Transform3D(Basis.IDENTITY, emit_a))
		mm.multimesh.set_instance_transform((head + 1) % n, Transform3D(Basis.IDENTITY, emit_b))
		trail["head"] = (head + 2) % n
