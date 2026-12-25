class_name OrbitalPlatform
extends RefCounted
## Grounded continental sanctuary & monument foundation builder — ported from
## src/world/nodes/orbitalPlatform.ts (buildOrbitalPlatform + buildHoloBeacon).
##
## Replaces floating space-station coasters with heavy, terrain-anchored
## gothic-sci-fi foundations across all 21 knowledge landmarks:
##   - Flared weathered basalt-stone retaining plinth plunging into the earth
##     (zero floating gaps on sloped mountain terraces — Jolt static collision)
##   - Stepped chamfered stone/titanium collar, antique-bronze trim, hex deck
##   - Carved ceremonial approach staircase descending toward the golden road
##   - 4 sculpted sloped stone-and-steel buttress pylons with telemetry screens
##
## Palette follows the amber + warm wood + lapis accent rule via
## PainterlyMaterialFactory (cut-stone / solid shaders).

const RUIN_STONE: Dictionary = {
	"sector-start": {"wall": Color("#f2ddbd"), "molding": Color("#d7c0a0"), "coping": Color("#ffedcc"), "inset": Color("#cbac84")},
	"sector-arch": {"wall": Color("#e4ddd0"), "molding": Color("#aeb6a2"), "coping": Color("#f7eed5"), "inset": Color("#afae91")},
	"sector-deep": {"wall": Color("#ded3cd"), "molding": Color("#b6a1a0"), "coping": Color("#f2dbbd"), "inset": Color("#988da0")},
}

const DECK_Y := 1.65


## Builds the continental plinth. Returns a handle Dictionary:
##   {root: Node3D, deck_y: float, ring_mat: ShaderMaterial,
##    set_accent: Callable(hex: Color), update: Callable(dt: float)}
## edge_ground: optional Callable(x, z) -> float giving local terrain height.
static func build(radius: float, accent: Color, sector_id: String,
		dock_angle: float = 0.65, sides: int = 8,
		edge_ground: Callable = Callable()) -> Dictionary:
	var root := Node3D.new()
	root.name = "continental-plinth"

	var stone_def: Dictionary = RUIN_STONE.get(sector_id, RUIN_STONE["sector-start"])
	var stone_mat: ShaderMaterial = PainterlyMaterialFactory.create_cut_stone_material(stone_def["wall"], "wall")
	var molding_mat: ShaderMaterial = PainterlyMaterialFactory.create_cut_stone_material(stone_def["molding"], "wall")
	var coping_mat: ShaderMaterial = PainterlyMaterialFactory.create_cut_stone_material(stone_def["coping"], "wall")
	var bronze_mat: ShaderMaterial = PainterlyMaterialFactory.create_solid_material(Color("#d9b37e"), 0.1, false, 0.12)
	var deck_mat: ShaderMaterial = PainterlyMaterialFactory.create_cut_stone_material(stone_def["inset"], "floor")
	var ring_mat := _make_emissive(accent)

	# Collision body for the whole plinth (Jolt static).
	var body := StaticBody3D.new()
	body.name = "plinth-collision"
	body.collision_layer = 1
	body.collision_mask = 0
	root.add_child(body)

	var deck_y := DECK_Y

	# 1. Retaining basalt plinth — extends down to bedrock on cut banks.
	var shoulder := deck_y - 0.85
	var base_y := shoulder - 5.6
	var footing := radius * 1.38
	if edge_ground.is_valid():
		for i in range(sides * 4):
			var angle := TAU * float(i) / float(sides * 4)
			var gx: float = footing * sin(angle)
			var gz: float = footing * cos(angle)
			base_y = minf(base_y, float(edge_ground.call(gx, gz)) - 0.6)
	# Footing is 1:1 with orbitalPlatform.ts:101-108 — a solid cylinder of
	# top_r = radius*1.06 whose flat top cap sits at `shoulder = deckY - 0.85`. The
	# loss-terrain disc (surface_radius 15.08, y >= FLOOR_Y = 2) lies entirely inside
	# that radius and entirely ABOVE the cap, so the ring cradles the terrain without
	# occluding it (LossIslandNode.ts:85). NOTE: an earlier round sank this by -14 to
	# "fix" an invisible relief — a misdiagnosis. The real cause was the terrain mesh
	# being inside-out (its inner plot culled by the relief shader's cull_back), fixed
	# by the triangle-winding correction in LossIslandNode._rebuild_terrain_triangles.
	_add_cylinder(root, body, stone_mat, radius * 1.06, footing, shoulder - base_y, sides,
		Vector3(0, (shoulder + base_y) * 0.5, 0))

	# 2. Upper beveled dark-titanium bastion collar.
	_add_cylinder(root, body, molding_mat, radius * 0.98, radius * 1.08, 1.28, sides,
		Vector3(0, deck_y - 0.64, 0))

	# 3. Recessed hexagonal armored courtyard deck. 1:1 with
	# orbitalPlatform.ts:121-127 — a thin (0.16) plate at deckY, top_r = radius*0.9.
	# The loss-terrain disc rises above this plate, so the deck cradles the terrain
	# instead of covering it. (An earlier -12 sink here was the same misdiagnosis as
	# the footing — the invisible relief was an inside-out terrain mesh, not deck
	# occlusion; see LossIslandNode._rebuild_terrain_triangles.)
	_add_cylinder(root, body, deck_mat, radius * 0.9, radius * 0.92, 0.16, sides,
		Vector3(0, deck_y + 0.04, 0))

	# 4. Antique-bronze curb + recessed hairline energy seam.
	_add_torus(root, bronze_mat, radius * 0.96, 0.18, sides * 4, Vector3(0, deck_y + 0.10, 0))
	_add_torus(root, ring_mat, radius * 0.91, 0.045, sides * 4, Vector3(0, deck_y + 0.14, 0))

	# 5. Four sculpted sloped buttress pylons + floating telemetry screens.
	var holo_screens: Array[MeshInstance3D] = []
	for i in range(4):
		var a := float(i) / 4.0 * TAU + PI / 4.0
		var px := cos(a) * radius * 1.06
		var pz := sin(a) * radius * 1.06
		var pylon := Node3D.new()
		pylon.position = Vector3(px, deck_y - 0.12, pz)
		pylon.rotation.y = -a
		root.add_child(pylon)
		_add_cylinder(pylon, body, stone_mat, 0.68, 1.12, 3.6, 6, Vector3(0, -0.35, 0))
		_add_cylinder(pylon, body, bronze_mat, 0.55, 0.72, 0.55, 6, Vector3(0, 1.65, 0))
		_add_box(pylon, null, ring_mat, Vector3(0.14, 1.55, 0.18), Vector3(-0.58, 0.65, 0))
		_add_cylinder(pylon, body, coping_mat, 0.06, 0.34, 0.95, 6, Vector3(0, 2.35, 0))
		if i % 2 == 0:
			var screen_mat := _make_holo_screen(accent)
			var screen := MeshInstance3D.new()
			var plane := PlaneMesh.new()
			plane.size = Vector2(1.9, 1.2)
			screen.mesh = plane
			screen.material_override = screen_mat
			screen.position = Vector3(0, 3.45, 0)
			screen.rotation.y = PI / 2.0
			pylon.add_child(screen)
			holo_screens.append(screen)

	# 6. Ceremonial carved approach staircase descending to terrain.
	var dock := Node3D.new()
	dock.rotation.y = -dock_angle
	root.add_child(dock)
	var stair_start := radius * 0.96
	for st in range(5):
		var step_mat: ShaderMaterial = coping_mat if st % 2 == 0 else stone_mat
		_add_box(dock, body, step_mat, Vector3(1.05, 0.42 + st * 0.25, 3.6 + st * 0.28),
			Vector3(stair_start + 0.55 + st * 0.88, deck_y - 0.22 - st * 0.48, 0))
	for lz in [-1.85, 1.85]:
		var balustrade := _add_box(dock, body, bronze_mat, Vector3(4.4, 0.52, 0.28),
			Vector3(stair_start + 2.35, deck_y - 0.72, lz))
		if balustrade is MeshInstance3D:
			(balustrade as MeshInstance3D).rotation.z = -0.38

	var clock := [0.0]
	var set_accent := func(hex: Color) -> void:
		_set_emissive_color(ring_mat, hex)
		for s in holo_screens:
			var screen_mat := s.material_override as StandardMaterial3D
			if screen_mat != null:
				screen_mat.albedo_color = Color(hex, 0.65)
				screen_mat.emission = hex

	var update := func(dt: float) -> void:
		clock[0] += dt
		for i in range(holo_screens.size()):
			holo_screens[i].position.y = 3.45 + sin(clock[0] * 1.9 + i * 2.0) * 0.14

	return {
		"root": root,
		"deck_y": deck_y + 0.14,
		"ring_mat": ring_mat,
		"set_accent": set_accent,
		"update": update,
	}


## Refined subtle holographic atmospheric spire beacon (slender energy filament).
## Returns {root: Node3D, set_color: Callable, set_pulse: Callable, set_gain: Callable}.
static func build_holo_beacon(height: float = 22.0, beacon_radius: float = 0.72, color: Color = Color("#38e2f0")) -> Dictionary:
	var root := Node3D.new()
	root.name = "holo-beacon"
	var scaled_h := height * 0.58
	var scaled_r := beacon_radius * 0.62

	var core_mat := _make_beam_material(color, 0.26, 2.3, 1.85, 0.12)
	var aura_mat := _make_beam_material(color, 0.08, 2.8, 2.0, 0.18)

	var core := MeshInstance3D.new()
	var core_mesh := CylinderMesh.new()
	core_mesh.top_radius = scaled_r * 0.14
	core_mesh.bottom_radius = scaled_r * 0.36
	core_mesh.height = scaled_h
	core_mesh.radial_segments = 12
	core.mesh = core_mesh
	core.material_override = core_mat
	core.position.y = scaled_h * 0.5
	core.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	root.add_child(core)

	var aura := MeshInstance3D.new()
	var aura_mesh := CylinderMesh.new()
	aura_mesh.top_radius = scaled_r * 0.45
	aura_mesh.bottom_radius = scaled_r * 1.1
	aura_mesh.height = scaled_h * 0.85
	aura_mesh.radial_segments = 12
	aura.mesh = aura_mesh
	aura.material_override = aura_mat
	aura.position.y = scaled_h * 0.42
	aura.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	root.add_child(aura)

	# Native StandardMaterial3D emission handles color/pulse/gain (no shader params).
	var state := {"gain": 1.0, "pulse": 0.75, "core_base": core_mat.emission_energy_multiplier,
		"aura_base": aura_mat.emission_energy_multiplier}
	var _apply := func() -> void:
		var k := float(state["pulse"]) * float(state["gain"])
		core_mat.emission_energy_multiplier = float(state["core_base"]) * k
		aura_mat.emission_energy_multiplier = float(state["aura_base"]) * k
	var set_color := func(hex: Color) -> void:
		core_mat.albedo_color = Color(hex, core_mat.albedo_color.a)
		core_mat.emission = hex
		aura_mat.albedo_color = Color(hex, aura_mat.albedo_color.a)
		aura_mat.emission = hex
	var set_pulse := func(value: float) -> void:
		state["pulse"] = value
		_apply.call()
	var set_gain := func(g: float) -> void:
		state["gain"] = g
		_apply.call()

	return {"root": root, "set_color": set_color, "set_pulse": set_pulse, "set_gain": set_gain}


# ============================================================================
# Internal helpers
# ============================================================================

static func _add_cylinder(parent: Node, body: StaticBody3D, mat: Material,
		top_r: float, bottom_r: float, height: float, sides: int, pos: Vector3) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var mesh := CylinderMesh.new()
	mesh.top_radius = top_r
	mesh.bottom_radius = bottom_r
	mesh.height = height
	mesh.radial_segments = maxi(sides, 3)
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	parent.add_child(mi)
	if body != null:
		var cs := CollisionShape3D.new()
		var shape := CylinderShape3D.new()
		shape.height = height
		shape.radius = maxf(top_r, bottom_r)
		cs.shape = shape
		cs.position = pos
		body.add_child(cs)
	return mi


static func _add_box(parent: Node, body: StaticBody3D, mat: Material,
		size: Vector3, pos: Vector3) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	if body != null:
		var cs := CollisionShape3D.new()
		var shape := BoxShape3D.new()
		shape.size = size
		cs.shape = shape
		cs.position = pos
		body.add_child(cs)
	return mi


static func _add_torus(parent: Node, mat: Material, major_r: float, minor_r: float,
		ring_sides: int, pos: Vector3) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var mesh := TorusMesh.new()
	mesh.inner_radius = major_r - minor_r
	mesh.outer_radius = major_r + minor_r
	mesh.rings = maxi(6, ring_sides / 4)
	mesh.ring_segments = ring_sides
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	mi.rotation.x = PI / 2.0
	parent.add_child(mi)
	return mi


static func _make_emissive(color: Color) -> StandardMaterial3D:
	## Native emissive material for accent rings / seams (keeps the medium-tier
	## shader budget intact — no extra shader compiles beyond painterly core).
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 0.92
	mat.roughness = 0.4
	return mat


static func _set_emissive_color(mat: StandardMaterial3D, color: Color) -> void:
	mat.albedo_color = color
	mat.emission = color


static func _make_holo_screen(color: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(color, 0.65)
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 0.8
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat


static func _make_beam_material(color: Color, opacity: float, edge_power: float,
		top_fade: float, bottom_fade: float) -> StandardMaterial3D:
	## Lightweight additive volumetric filament (unshaded emissive cylinder).
	## edge_power/top_fade/bottom_fade are kept for source parity; the native
	## approximation scales emission by opacity to stay within DC budget.
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(color, opacity * 0.5)
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 1.2 + opacity * 2.0
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	return mat