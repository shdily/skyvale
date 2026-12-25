class_name LandmarkNodeBuilder
extends RefCounted
## Procedural knowledge-monument builder — ported from
## src/world/nodes/LandmarkNodes.ts (base LandmarkNode + Stage 1 & 2 classes:
## FactoryNode / SplitFlatsNode / DomeNode / CorridorNode / AttentionArrayNode /
## RadarYoloNode / ChronoWaveNode / CrystalTreeNode).
##
## Stage 3 frontier monuments live in FrontierMonuments.gd (FrontierMonuments.ts).
## "terrain" kind islands (1.2 / 1.3 / 1.5 / 2.7) are built by LossIslandNode.gd.
##
## Every monument:
##   - sits on an OrbitalPlatform continental plinth with Jolt static collision
##   - carries a holographic spire beacon tinted by the island accent
##   - exposes update(dt) / set_completed() / approach_view() handles

const SCI_UP := Vector3.UP
const SCI_GREEN := Color("#34d399")
const OrbitalScript := preload("res://world/nodes/OrbitalPlatform.gd")

## 18 LandmarkKind values (worldContent.ts). "terrain" is delegated.
const STAGE12_KINDS := ["factory", "split", "dome", "corridor", "beacon-array",
	"radar-yolo", "chrono-wave", "crystal-tree"]
const STAGE3_KINDS := ["prism-aug", "crucible-hard", "chrono-vault", "cryo-freeze",
	"lora-conduit", "twin-fusion", "memory-rings", "abyss", "command-hub"]


## Factory mirroring FrontierMonuments.ts createLandmark().
## def: a world_islands.json entry. Returns handle Dictionary:
##   {root: Node3D, kind: String, deck_y: float, label_anchor: Vector3,
##    update: Callable, set_completed: Callable, approach_view: Callable}
static func create_landmark(def: Dictionary) -> Dictionary:
	var kind := str(def.get("kind", "command-hub"))
	if kind == "terrain":
		return _terrain_placeholder(def)
	var root := Node3D.new()
	root.name = str(def.get("id", "island"))
	var pos: Array = def["position"]
	root.position = Vector3(float(pos[0]), 0.0, float(pos[2]))

	var accent := Color(str(def.get("accent", "#38e2f0")))
	var sector_id := str(def.get("sectorId", "sector-start"))
	var chapter_id := str(def.get("chapterId", "3.9"))

	# Per-kind deck sizing (matches LandmarkNodes.ts / FrontierMonuments.ts buildDeck calls).
	var deck_spec := _deck_spec_for(kind)
	var platform := OrbitalScript.build(float(deck_spec[0]), accent, sector_id,
		float(deck_spec[1]), int(deck_spec[2]))
	var deck_y := float(platform["deck_y"])
	root.add_child(platform["root"] as Node3D)

	var ctx := {
		"root": root, "def": def, "accent": accent, "deck_y": deck_y,
		"seed": _chapter_seed(chapter_id),
		"animated": [], "accent_mats": [], "platform": platform,
	}

	# Beacon placement per kind (buildBeacon(height, radius, baseY) calls).
	var beacon_spec := _beacon_spec_for(kind)
	var beacon := OrbitalScript.build_holo_beacon(float(beacon_spec[0]), float(beacon_spec[1]), accent)
	(beacon["root"] as Node3D).position.y = deck_y + float(beacon_spec[2])
	root.add_child(beacon["root"] as Node3D)
	ctx["beacon"] = beacon

	var anim: Dictionary = {}
	match kind:
		"factory": anim = _build_factory(ctx)
		"split": anim = _build_split(ctx)
		"dome": anim = _build_dome(ctx)
		"corridor": anim = _build_corridor(ctx)
		"beacon-array": anim = _build_beacon_array(ctx)
		"radar-yolo": anim = _build_radar_yolo(ctx)
		"chrono-wave": anim = _build_chrono_wave(ctx)
		"crystal-tree": anim = _build_crystal_tree(ctx)
		"general-plateau": anim = _build_general_plateau(ctx)
		"reg-funnel": anim = _build_reg_funnel(ctx)
		"shift-lighthouse": anim = _build_shift_lighthouse(ctx)
		_:
			# Stage 3 kinds delegate to FrontierMonuments.gd (lazy load avoids a
			# parse-time circular reference since it reuses our primitive helpers).
			var fm: Script = load("res://world/nodes/FrontierMonuments.gd")
			anim = fm.call("build_kind", kind, ctx)
	ctx["anim"] = anim

	var anchor_height := float(deck_spec[3])
	var label_anchor := root.position + Vector3(0.0, anchor_height, 0.0)

	var clock := [0.0]
	var update := func(dt: float) -> void:
		clock[0] += dt
		(beacon["set_pulse"] as Callable).call(0.75 + sin(clock[0] * 1.2) * 0.25)
		var up: Callable = platform["update"]
		up.call(dt)
		var tick: Callable = anim.get("tick", Callable())
		if tick.is_valid():
			tick.call(dt, clock[0])

	var set_completed := func(completed: bool) -> void:
		var hex := SCI_GREEN if completed else accent
		(beacon["set_color"] as Callable).call(hex)
		(platform["set_accent"] as Callable).call(hex)

	var approach_view := func() -> Dictionary:
		var center: Vector3 = root.position
		return {
			"position": center + Vector3(19, 13.5, 23),
			"look_at": center + Vector3(0, 5.5, 0),
		}

	return {
		"root": root, "kind": kind, "deck_y": deck_y,
		"label_anchor": label_anchor,
		"update": update, "set_completed": set_completed, "approach_view": approach_view,
	}


static func _terrain_placeholder(def: Dictionary) -> Dictionary:
	## Terrain-kind islands are built by LossIslandNode; this keeps the factory
	## total without creating a circular dependency.
	return {
		"root": null, "kind": "terrain", "deck_y": 0.0,
		"label_anchor": Vector3.ZERO,
		"update": func(_dt: float) -> void: pass,
		"set_completed": func(_c: bool) -> void: pass,
		"approach_view": func() -> Dictionary: return {},
		"delegated_to": "LossIslandNode",
		"def": def,
	}


static func _chapter_seed(chapter_id: String) -> int:
	var seed := 29
	for c in chapter_id:
		seed = seed * 31 + c.unicode_at(0)
	return seed


## buildDeck(radius, sides, dockAngle) per kind. 4th element = label anchor height.
static func _deck_spec_for(kind: String) -> Array:
	match kind:
		"factory": return [11.6, 0.65, 8, 22.0]
		"split": return [11.6, 0.72, 8, 21.0]
		"dome": return [11.4, 0.85, 12, 24.0]
		"corridor": return [11.4, 1.0, 8, 21.0]
		"beacon-array": return [11.4, 0.5, 6, 24.0]
		"radar-yolo": return [11.2, 0.55, 8, 22.0]
		"chrono-wave": return [11.4, 0.8, 8, 21.0]
		"crystal-tree": return [11.2, 0.65, 6, 25.0]
		"prism-aug": return [11.2, 0.55, 8, 12.4]
		"crucible-hard": return [11.2, 0.6, 8, 12.6]
		"chrono-vault": return [11.2, 0.7, 8, 13.0]
		"cryo-freeze": return [11.2, 0.72, 6, 15.2]
		"lora-conduit": return [11.2, 0.72, 8, 14.0]
		"twin-fusion": return [11.4, 0.55, 8, 14.0]
		"memory-rings": return [11.4, 0.65, 12, 13.4]
		"abyss": return [11.4, 0.85, 8, 12.6]
		"command-hub": return [12.2, 0.65, 12, 15.2]
		# Ashen reach: a low broad deck suits the plateau, the funnel and the
		# lighthouse all read better on a wide base than a tall stage-3 plinth.
		"general-plateau": return [12.6, 0.55, 12, 13.0]
		"reg-funnel": return [11.8, 0.6, 12, 15.5]
		"shift-lighthouse": return [11.6, 0.6, 10, 18.0]
		_: return [11.4, 0.65, 8, 22.0]


## buildBeacon(height, radius, baseYOffset) per kind.
static func _beacon_spec_for(kind: String) -> Array:
	match kind:
		"factory": return [22.0, 0.85, 3.4]
		"split": return [20.0, 0.85, 2.4]
		"dome": return [20.0, 0.85, 8.7]
		"corridor": return [20.0, 0.82, 6.0]
		"beacon-array": return [20.0, 0.85, 8.7]
		"radar-yolo": return [20.0, 0.8, 5.2]
		"chrono-wave": return [20.0, 0.8, 4.8]
		"crystal-tree": return [20.0, 0.82, 9.4]
		"prism-aug": return [20.0, 0.82, 6.0]
		"crucible-hard": return [20.0, 0.82, 6.4]
		"chrono-vault": return [20.0, 0.85, 6.8]
		"cryo-freeze": return [20.0, 0.85, 10.2]
		"lora-conduit": return [20.0, 0.85, 8.8]
		"twin-fusion": return [20.0, 0.85, 8.4]
		"memory-rings": return [20.0, 0.85, 7.4]
		"abyss": return [20.0, 0.9, 5.2]
		"command-hub": return [26.0, 1.0, 9.2]
		"general-plateau": return [20.0, 0.85, 4.2]
		"reg-funnel": return [20.0, 0.85, 9.0]
		"shift-lighthouse": return [22.0, 0.9, 11.4]
		_: return [20.0, 0.85, 6.0]


# ============================================================================
# Shared primitive helpers (collision-aware)
# ============================================================================

static func _mat(color: Color, emissive: Color = Color.BLACK, emissive_energy: float = 0.0) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	if emissive_energy > 0.0:
		mat.emission_enabled = true
		mat.emission = emissive
		mat.emission_energy_multiplier = emissive_energy
	mat.roughness = 0.75
	return mat


static func _painterly_solid(color: Color) -> ShaderMaterial:
	return PainterlyMaterialFactory.create_solid_material(color, 0.15, false, 0.16)


static func _add_mesh(parent: Node3D, mesh: Mesh, mat: Material, pos: Vector3,
		body: StaticBody3D = null, collision_shape: Shape3D = null,
		shape_pos: Vector3 = Vector3.INF) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	parent.add_child(mi)
	if body != null and collision_shape != null:
		var cs := CollisionShape3D.new()
		cs.shape = collision_shape
		cs.position = pos if shape_pos == Vector3.INF else shape_pos
		body.add_child(cs)
	return mi


static func _add_cyl(parent: Node3D, body: StaticBody3D, mat: Material,
		top_r: float, bottom_r: float, height: float, sides: int, pos: Vector3) -> MeshInstance3D:
	var mesh := CylinderMesh.new()
	mesh.top_radius = top_r
	mesh.bottom_radius = bottom_r
	mesh.height = height
	mesh.radial_segments = maxi(sides, 3)
	var shape: CylinderShape3D = null
	if body != null:
		shape = CylinderShape3D.new()
		shape.height = height
		shape.radius = maxf(top_r, bottom_r)
	return _add_mesh(parent, mesh, mat, pos, body, shape)


# Explicit line primitives keep guide edges visible on Mobile, where the
# former SpatialMaterial wireframe property is no longer available.
static func _box_outline(size: Vector3) -> ArrayMesh:
	var lines := SurfaceTool.new()
	lines.begin(Mesh.PRIMITIVE_LINES)
	for axis in range(3):
		for side in [-0.5, 0.5]:
			for end in [-0.5, 0.5]:
				var point := Vector3.ZERO
				point[(axis+1)%3] = side
				point[(axis+2)%3] = end
				for edge in [-0.5, 0.5]:
					point[axis] = edge
					lines.add_vertex(point * size)
	return lines.commit()


static func _add_box(parent: Node3D, body: StaticBody3D, mat: Material,
		size: Vector3, pos: Vector3) -> MeshInstance3D:
	var mesh := BoxMesh.new()
	mesh.size = size
	var shape: BoxShape3D = null
	if body != null:
		shape = BoxShape3D.new()
		shape.size = size
	return _add_mesh(parent, mesh, mat, pos, body, shape)


static func _add_sphere(parent: Node3D, mat: Material, radius: float, pos: Vector3,
		rings: int = 12, segments: int = 16) -> MeshInstance3D:
	var mesh := SphereMesh.new()
	mesh.radius = radius
	mesh.height = radius * 2.0
	mesh.radial_segments = segments
	mesh.rings = rings
	return _add_mesh(parent, mesh, mat, pos)


static func _add_torus(parent: Node3D, mat: Material, major_r: float, minor_r: float,
		pos: Vector3, ring_sides: int = 24) -> MeshInstance3D:
	var mesh := TorusMesh.new()
	mesh.inner_radius = major_r - minor_r
	mesh.outer_radius = major_r + minor_r
	mesh.rings = 8
	mesh.ring_segments = ring_sides
	var mi := _add_mesh(parent, mesh, mat, pos)
	mi.rotation.x = PI / 2.0
	return mi


## Shared monument collision body (zero-clipping standard: every solid plinth,
## tower and pylon gets a native Jolt shape; holo/glow elements stay non-solid).
static func _new_body(parent: Node3D) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.name = "monument-collision"
	body.collision_layer = 1
	body.collision_mask = 0
	parent.add_child(body)
	return body


## Godot has no OctahedronMesh primitive — build one with SurfaceTool
## (6 vertices, 8 triangular faces, flat normals) for the sci-fi emblem gems.
static func _make_octahedron(radius: float) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var top := Vector3(0, radius, 0)
	var bottom := Vector3(0, -radius, 0)
	var ring := [Vector3(radius, 0, 0), Vector3(0, 0, radius), Vector3(-radius, 0, 0), Vector3(0, 0, -radius)]
	for i in range(4):
		var a: Vector3 = ring[i]
		var b: Vector3 = ring[(i + 1) % 4]
		st.set_normal((a + b + top).normalized()); st.add_vertex(top)
		st.set_normal((a + b + top).normalized()); st.add_vertex(a)
		st.set_normal((a + b + top).normalized()); st.add_vertex(b)
		st.set_normal((a + b + bottom).normalized()); st.add_vertex(bottom)
		st.set_normal((a + b + bottom).normalized()); st.add_vertex(b)
		st.set_normal((a + b + bottom).normalized()); st.add_vertex(a)
	return st.commit()


# ============================================================================
# 1.1 FactoryNode — 轨道循环反应炉
# ============================================================================
static func _build_factory(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var hull_mat := _painterly_solid(Color("#dcc7a5"))
	var dark_metal := _mat(Color("#172030"))
	var colors := [Color("#5b8cff"), Color("#38e2f0"), Color("#ff9d57"), Color("#f0595e"), Color("#f2a63b")]

	# Central plasma reactor core + dual orbiting gyro rings.
	_add_cyl(root, body, dark_metal, 2.1, 2.6, 1.3, 8, Vector3(0, y0 + 0.65, 0))
	var core_mat := _mat(Color("#ffe6b0"), Color("#f2a63b"), 2.0)
	(ctx["accent_mats"] as Array).append(core_mat)
	var core_mesh := _make_octahedron(1.25)
	_add_mesh(root, core_mesh, core_mat, Vector3(0, y0 + 3.0, 0))

	var rings: Array[MeshInstance3D] = []
	for i in range(2):
		var torus := TorusMesh.new()
		torus.inner_radius = 1.9 + i * 0.45 - 0.065
		torus.outer_radius = 1.9 + i * 0.45 + 0.065
		torus.rings = 10
		torus.ring_segments = 36
		var r := _add_mesh(root, torus, _mat(Color("#9ab4d4"), Color("#38e2f0"), 0.7), Vector3(0, y0 + 3.0, 0))
		r.rotation.x = PI / 3.0 if i == 0 else -PI / 3.0
		rings.append(r)

	# 5 training-stage pavilions around the ring road.
	var ring_r := 7.0
	for i in range(5):
		var a := float(i) / 5.0 * TAU - PI / 2.0
		var pav := Node3D.new()
		pav.position = Vector3(cos(a) * ring_r, y0, sin(a) * ring_r)
		pav.rotation.y = -a
		root.add_child(pav)
		var glow_mat := _mat(colors[i], colors[i], 1.8)
		var h := 2.6 + float(i % 2) * 0.65
		_add_cyl(pav, body, hull_mat, 1.45, 1.7, h, 6, Vector3(0, h * 0.5, 0))
		_add_cyl(pav, null, glow_mat, 1.52, 1.56, 0.24, 6, Vector3(0, h - 0.4, 0))
		var emblem: Mesh
		match i:
			0:
				var b := BoxMesh.new(); b.size = Vector3.ONE; emblem = b
			1:
				emblem = _make_octahedron(0.76)
			2:
				var c := CylinderMesh.new(); c.top_radius = 0.0; c.bottom_radius = 0.7; c.height = 1.4; c.radial_segments = 6; emblem = c
			3:
				var t := TorusMesh.new(); t.inner_radius = 0.51; t.outer_radius = 0.85; t.rings = 10; t.ring_segments = 24; emblem = t
			_:
				var ico := SphereMesh.new(); ico.radius = 0.72; ico.height = 1.44; emblem = ico
		_add_mesh(pav, emblem, glow_mat, Vector3(0, h + 1.15, 0))

	# Ring track + glowing rail (simplified as a flat annulus of boxes → one torus).
	_add_torus(root, dark_metal, ring_r, 0.22, Vector3(0, y0 + 0.9, 0), 32)
	var rail := _add_torus(root, _mat(Color("#8ef6ff"), Color("#38e2f0"), 2.0), ring_r, 0.065, Vector3(0, y0 + 1.1, 0), 32)

	# 30 orbiting sample crates (MultiMeshInstance3D — 1 draw call).
	var crate_count := 30
	var mm := MultiMeshInstance3D.new()
	var crate_mesh := _make_octahedron(0.32)
	mm.multimesh = MultiMesh.new()
	mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	mm.multimesh.mesh = crate_mesh
	# Godot rejects `use_colors` once instance_count is non-zero ("Instance count
	# must be 0"), so every flag has to be set before the count is assigned.
	mm.multimesh.use_colors = false
	mm.multimesh.instance_count = crate_count
	root.add_child(mm)

	var tick := func(dt: float, t: float) -> void:
		for i in range(crate_count):
			var ca := fmod(float(i) / float(crate_count) + t * 0.06, 1.0) * TAU
			var xform := Transform3D(Basis(Vector3.UP, -ca),
				Vector3(cos(ca) * ring_r, y0 + 1.32, sin(ca) * ring_r))
			mm.multimesh.set_instance_transform(i, xform)
		for ri in range(rings.size()):
			rings[ri].rotation.y = t * (0.75 if ri == 0 else -0.5)
	return {"tick": tick}


# ============================================================================
# 1.4 SplitFlatsNode — 三区隔离数据坞
# ============================================================================
static func _build_split(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var armor_mat := _painterly_solid(Color("#c4d0df"))
	var stone_mat := _painterly_solid(Color("#96a4b6"))
	var bronze_mat := _painterly_solid(Color("#d4b47c"))
	var glass_mat := _mat(Color("#38e2f0"), Color("#38e2f0"), 0.4)
	glass_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass_mat.albedo_color = Color("#38e2f0", 0.35)

	# 3 heavy dark-armored data-vault containment bays (train | val | test).
	var bays := [
		{"accent": "#3b82f6", "cx": -4.7, "w": 4.6, "racks": 4, "h": 2.35},
		{"accent": "#10b981", "cx": 0.9, "w": 3.1, "racks": 3, "h": 2.85},
		{"accent": "#f59e0b", "cx": 5.5, "w": 2.7, "racks": 2, "h": 3.35},
	]
	for b_v in bays:
		var b: Dictionary = b_v
		var bw := float(b["w"])
		var bh := float(b["h"])
		var bcx := float(b["cx"])
		_add_box(root, body, stone_mat, Vector3(bw, 0.42, 8.2), Vector3(bcx, y0 + 0.21, 0))
		var led_mat := _mat(Color(str(b["accent"])), Color(str(b["accent"])), 1.9)
		var racks := int(b["racks"])
		for i in range(racks):
			var rz := -2.85 + (float(i) / maxf(float(racks - 1), 1.0)) * 5.7
			_add_box(root, body, armor_mat, Vector3(bw - 0.85, bh, 1.15), Vector3(bcx, y0 + 0.42 + bh * 0.5, rz))
			_add_box(root, null, glass_mat, Vector3(bw - 0.72, bh * 0.76, 0.85), Vector3(bcx, y0 + 0.42 + bh * 0.5, rz))
			_add_box(root, null, led_mat, Vector3(bw - 0.78, 0.10, 0.92), Vector3(bcx, y0 + 0.42 + bh + 0.05, rz))
			_add_box(root, null, bronze_mat, Vector3(bw - 0.65, 0.18, 1.25), Vector3(bcx, y0 + 0.42 + bh + 0.16, rz))

	# Armored bulkhead gantry arches + laser quarantine curtains.
	var laser_mat := _mat(Color("#ff4852"), Color("#ff4852"), 0.5)
	laser_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	laser_mat.albedo_color = Color("#ff4852", 0.18)
	laser_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	laser_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var warn_mat := _mat(Color("#ff7078"), Color("#ff3844"), 2.1)
	for wx in [-1.5, 3.35]:
		var wall := _add_box(root, null, laser_mat, Vector3(0.05, 3.2, 8.6), Vector3(wx, y0 + 1.8, 0))
		wall.name = "quarantine-curtain"
		_add_box(root, body, bronze_mat, Vector3(0.45, 0.48, 9.2), Vector3(wx, y0 + 3.65, 0))
		for wz in [-4.4, 4.4]:
			_add_cyl(root, body, stone_mat, 0.32, 0.48, 3.8, 6, Vector3(wx, y0 + 1.9, wz))
			var octa := _make_octahedron(0.24)
			_add_mesh(root, octa, warn_mat, Vector3(wx, y0 + 4.05, wz))

	# Articulated overhead bridge scanner gliding over the validation vault.
	var scanner := Node3D.new()
	scanner.position = Vector3(0.9, y0 + 4.15, 0)
	root.add_child(scanner)
	_add_box(scanner, null, _painterly_solid(Color("#c4d2e0")), Vector3(3.2, 0.24, 0.42), Vector3.ZERO)
	_add_box(scanner, null, _mat(Color("#6ef2c4"), Color("#22c58b"), 2.1), Vector3(2.8, 0.08, 0.12), Vector3(0, -0.14, 0))

	var tick := func(_dt: float, t: float) -> void:
		scanner.position.z = sin(t * 1.15) * 3.4
	return {"tick": tick}


# ============================================================================
# 2.1 DomeNode — 神经穹顶主脑
# ============================================================================
static func _build_dome(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var steel_mat := _painterly_solid(Color("#4d607a"))
	var brass_mat := _painterly_solid(Color("#d4a358"))

	var dome_r := 8.0
	# Translucent glass shell (no collision — walkable interior).
	var shell_mat := _mat(Color("#88d6f0"), Color.WHITE, 0.0)
	shell_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	shell_mat.albedo_color = Color("#88d6f0", 0.14)
	shell_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var shell := SphereMesh.new()
	shell.radius = dome_r
	shell.height = dome_r * 2.0
	shell.radial_segments = 32
	shell.rings = 16
	var shell_mi := _add_mesh(root, shell, shell_mat, Vector3(0, y0 + 0.6, 0))
	# Upper hemisphere only: clip via a cylinder mask is overkill; keep full sphere
	# at low alpha — visually reads as a dome from outside.
	shell_mi.position.y = y0 + 0.6

	# 6 meridian arch ribs + brass oculus.
	for i in range(6):
		var torus := TorusMesh.new()
		torus.inner_radius = dome_r + 0.05 - 0.11
		torus.outer_radius = dome_r + 0.05 + 0.11
		torus.rings = 8
		torus.ring_segments = 36
		var arch := _add_mesh(root, torus, steel_mat, Vector3(0, y0 + 0.6, 0))
		arch.rotation.y = float(i) / 6.0 * PI
		var oc_torus := TorusMesh.new()
		oc_torus.inner_radius = 1.09
		oc_torus.outer_radius = 1.41
		oc_torus.rings = 10
		oc_torus.ring_segments = 28
		if i == 0:
			var oculus := _add_mesh(root, oc_torus, brass_mat, Vector3(0, y0 + 0.6 + dome_r, 0))
			oculus.rotation.x = PI / 2.0

	# 4-layer neural lattice (counts 4/6/6/3) as instanced neurons.
	var counts := [4, 6, 6, 3]
	var node_positions: Array[Vector3] = []
	for layer in range(counts.size()):
		var count := int(counts[layer])
		for i in range(count):
			var x := (float(layer) - 1.5) * 3.2
			var y := y0 + 3.4 + (float(i) - float(count - 1) / 2.0) * 1.15
			var z := 0.85 if i % 2 == 1 else -0.85
			node_positions.append(Vector3(x, maxf(y, y0 + 1.3), z))

	var neuron_mat := _mat(Color("#ffe09e"), Color("#f2a63b"), 1.8)
	(ctx["accent_mats"] as Array).append(neuron_mat)
	var mm := MultiMeshInstance3D.new()
	var neuron_mesh := SphereMesh.new()
	neuron_mesh.radius = 0.36
	neuron_mesh.height = 0.72
	neuron_mesh.radial_segments = 14
	neuron_mesh.rings = 10
	mm.multimesh = MultiMesh.new()
	mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	mm.multimesh.mesh = neuron_mesh
	mm.multimesh.instance_count = node_positions.size()
	root.add_child(mm)
	for i in range(node_positions.size()):
		mm.multimesh.set_instance_transform(i, Transform3D(Basis.IDENTITY, node_positions[i]))

	# Signal pairs between consecutive layers (drives forward/backward pulses).
	var signal_pairs: Array[Array] = []
	var layer_ranges := []
	var start := 0
	for c_v in counts:
		layer_ranges.append([start, start + int(c_v)])
		start += int(c_v)
	for l in range(layer_ranges.size() - 1):
		for a in range(layer_ranges[l][0], layer_ranges[l][1]):
			for b in range(layer_ranges[l + 1][0], layer_ranges[l + 1][1]):
				signal_pairs.append([node_positions[a], node_positions[b]])

	# Edge lines (single MeshInstance3D with line primitive via ImmediateMesh alternative:
	# use a thin-array of cylinders would be too many DCs — use one ArrayMesh).
	var edge_st := SurfaceTool.new()
	edge_st.begin(Mesh.PRIMITIVE_LINES)
	for pair in signal_pairs:
		edge_st.set_color(Color(1.0, 0.82, 0.5, 0.42))
		edge_st.add_vertex(pair[0])
		edge_st.add_vertex(pair[1])
	# No generate_normals(): Godot only supports it on PRIMITIVE_TRIANGLES and this
	# ribbon is PRIMITIVE_LINES, so the call errored at runtime every time a
	# landmark with signal edges was built. Lines have no shaded surface anyway.
	var edge_mi := MeshInstance3D.new()
	edge_mi.mesh = edge_st.commit()
	edge_mi.material_override = _mat(Color("#ffd280"), Color("#ffd280"), 0.42)
	root.add_child(edge_mi)

	# 72 signal particles riding the edges (forward cycle then backward cycle).
	var signal_count := 72
	var sig_mm := MultiMeshInstance3D.new()
	var sig_mesh := SphereMesh.new()
	sig_mesh.radius = 0.14
	sig_mesh.height = 0.28
	sig_mesh.radial_segments = 8
	sig_mesh.rings = 6
	sig_mm.multimesh = MultiMesh.new()
	sig_mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	sig_mm.multimesh.mesh = sig_mesh
	sig_mm.multimesh.use_colors = true
	sig_mm.multimesh.instance_count = signal_count
	root.add_child(sig_mm)

	var tick := func(_dt: float, t: float) -> void:
		var cycle := fmod(t * 0.28, 2.0)
		var backward := cycle >= 1.0
		var tt := 2.0 - cycle if backward else cycle
		for i in range(signal_count):
			var pair: Array = signal_pairs[i % signal_pairs.size()]
			var k := fmod(float(i) / float(signal_count) + tt, 1.0)
			var from: Vector3 = pair[1] if backward else pair[0]
			var to: Vector3 = pair[0] if backward else pair[1]
			var p: Vector3 = from.lerp(to, k)
			sig_mm.multimesh.set_instance_transform(i, Transform3D(Basis.IDENTITY, p))
			sig_mm.multimesh.set_instance_color(i, Color("#ff5e66") if backward else Color("#ffd278"))
		neuron_mat.emission_energy_multiplier = 1.45 + sin(t * 2.2) * 0.45
	return {"tick": tick}


# ============================================================================
# 2.2 CorridorNode — 全息光学卷积阵列
# ============================================================================
static func _build_corridor(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var frame_mat := _painterly_solid(Color("#1c2638"))
	var trim_mat := _mat(Color("#38e2f0"), Color("#1ea0b4"), 0.9)
	var cells := [6, 5, 4, 2]
	var xs := [-5.4, -1.6, 1.9, 4.9]
	var panel_sizes := [5.0, 3.8, 2.8, 2.0]
	var rand := RandomNumberGenerator.new()
	rand.seed = int(ctx["seed"]) + 51

	var panel_pos: Array[Vector3] = []
	for idx in range(panel_sizes.size()):
		var size := float(panel_sizes[idx])
		var cx := float(xs[idx])
		var cy := y0 + size * 0.5 + 1.1
		panel_pos.append(Vector3(cx, cy, 0))

		_add_box(root, body, frame_mat, Vector3(0.3, size + 0.4, size + 0.4), Vector3(cx, cy, 0))
		var half := size * 0.5 + 0.2
		for s in [-1.0, 1.0]:
			_add_box(root, null, trim_mat, Vector3(0.36, 0.08, size + 0.46), Vector3(cx, cy + s * half, 0))
			_add_box(root, null, trim_mat, Vector3(0.36, size + 0.46, 0.08), Vector3(cx, cy, s * half))

		# Instanced activation tiles (n×n grid) with seeded heat colors.
		var n := int(cells[idx])
		var step := size / float(n)
		var is_output := idx == 3
		var tile_mat := _mat(Color.WHITE, Color("#f2a63b") if is_output else Color("#26a0b4"),
			1.1 if is_output else 0.65)
		if is_output:
			(ctx["accent_mats"] as Array).append(tile_mat)
		var mm := MultiMeshInstance3D.new()
		var tile_mesh := BoxMesh.new()
		tile_mesh.size = Vector3(0.4, step * 0.76, step * 0.76)
		mm.multimesh = MultiMesh.new()
		mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
		mm.multimesh.mesh = tile_mesh
		mm.multimesh.use_colors = true
		mm.multimesh.instance_count = n * n
		root.add_child(mm)
		var lo := Color("#162a3d")
		var hi := Color("#ffd278") if is_output else Color("#64f0fa")
		var k := 0
		for r in range(n):
			for col in range(n):
				var p := Vector3(cx, cy + (float(r) - float(n - 1) / 2.0) * step,
					(float(col) - float(n - 1) / 2.0) * step)
				mm.multimesh.set_instance_transform(k, Transform3D(Basis.IDENTITY, p))
				mm.multimesh.set_instance_color(k, lo.lerp(hi, pow(rand.randf(), 1.3)))
				k += 1

	# Sliding 3×3 kernel frame.
	var kernel := Node3D.new()
	root.add_child(kernel)
	var k_span := (float(panel_sizes[0]) / 6.0) * 2.8
	var k_mat := _mat(Color("#94f8ff"), Color("#38e2f0"), 2.4)
	var half_k := k_span * 0.5
	for s in [-1.0, 1.0]:
		_add_box(kernel, null, k_mat, Vector3(0.54, 0.1, k_span + 0.1), Vector3(0, s * half_k, 0))
		_add_box(kernel, null, k_mat, Vector3(0.54, k_span + 0.1, 0.1), Vector3(0, 0, s * half_k))

	# Static optical-path frustum: a translucent cone spanning panel0 → panel1
	# (ArrayMesh has no in-place vertex update in Godot 4, so the frustum is a
	# fixed decoration while the kernel frame slides over it each tick).
	var fp0: Vector3 = panel_pos[0]
	var fp1: Vector3 = panel_pos[1]
	var frustum_dir := fp1 - fp0
	var frustum_mat := _mat(Color("#5ef2ff"), Color("#5ef2ff"), 0.78)
	frustum_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	frustum_mat.albedo_color = Color("#5ef2ff", 0.16)
	frustum_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	frustum_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var frustum := CylinderMesh.new()
	frustum.top_radius = (float(panel_sizes[0]) / 6.0) * 1.4
	frustum.bottom_radius = 0.12
	frustum.height = frustum_dir.length()
	frustum.radial_segments = 4
	var frustum_mi := MeshInstance3D.new()
	frustum_mi.mesh = frustum
	frustum_mi.material_override = frustum_mat
	frustum_mi.position = (fp0 + fp1) * 0.5
	var f_up := Vector3.UP.cross(frustum_dir)
	if f_up.length_squared() > 1e-6:
		frustum_mi.basis = Basis(f_up.normalized(),
			acos(clampf(Vector3.UP.dot(frustum_dir.normalized()), -1.0, 1.0)))
	root.add_child(frustum_mi)

	var tick := func(_dt: float, t: float) -> void:
		var p0: Vector3 = panel_pos[0]
		var span0 := float(panel_sizes[0]) * 0.52
		var cycle := fmod(t * 0.35, 1.0)
		var row_f := cycle * 3.0
		var row := int(row_f)
		var col_t := row_f - float(row) if row % 2 == 0 else 1.0 - (row_f - float(row))
		var ny := 1.0 - (float(row) + 0.5) / 3.0 * 2.0
		var nz := (col_t - 0.5) * 2.0 * 0.66
		var ky := p0.y + ny * span0 * 0.5
		var kz := nz * span0 * 0.5
		kernel.position = Vector3(p0.x, ky, kz)
	return {"tick": tick}


# ============================================================================
# 2.3 AttentionArrayNode — 量子注意力星盘阵
# ============================================================================
static func _build_beacon_array(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var hull_mat := _painterly_solid(Color("#bfc1b1"))
	var brass_mat := _painterly_solid(Color("#dca858"))

	# Quantum core pedestal + floating octahedral core.
	_add_cyl(root, body, hull_mat, 1.1, 1.7, 6.2, 6, Vector3(0, y0 + 3.1, 0))
	var q_core_y := y0 + 7.2
	var core_mat := _mat(Color("#94f8ff"), Color("#38e2f0"), 2.4)
	(ctx["accent_mats"] as Array).append(core_mat)
	_add_mesh(root, _make_octahedron(0.88), core_mat, Vector3(0, q_core_y, 0))

	# Dual gimbal rings.
	var gimbals: Array[MeshInstance3D] = []
	for g in range(2):
		var torus := TorusMesh.new()
		torus.inner_radius = 1.4 + g * 0.38 - 0.07
		torus.outer_radius = 1.4 + g * 0.38 + 0.07
		torus.rings = 10
		torus.ring_segments = 36
		var ring := _add_mesh(root, torus, brass_mat, Vector3(0, q_core_y, 0))
		ring.rotation.x = PI / 3.0 if g == 0 else -PI / 4.0
		gimbals.append(ring)

	# 6 key towers with amber heads (softmax-weighted attention beams).
	var head_mat := _mat(Color("#ffdf9e"), Color("#f2a63b"), 1.4)
	(ctx["accent_mats"] as Array).append(head_mat)
	var heads: Array[MeshInstance3D] = []
	var key_positions: Array[Vector3] = []
	for i in range(6):
		var a := float(i) / 6.0 * TAU
		var tx := cos(a) * 6.9
		var tz := sin(a) * 6.9
		_add_cyl(root, body, hull_mat, 0.52, 0.9, 4.4, 6, Vector3(tx, y0 + 2.2, tz))
		var head_y := y0 + 5.0
		var head := _add_sphere(root, head_mat, 0.56, Vector3(tx, head_y, tz), 10, 12)
		heads.append(head)
		key_positions.append(Vector3(tx, head_y, tz))

	# Volumetric attention beams core → each key head (cylinders oriented by basis).
	var from := Vector3(0, q_core_y, 0)
	var beams: Array[MeshInstance3D] = []
	for to in key_positions:
		var dir := to - from
		var beam_mat := _mat(Color("#ffd072"), Color("#ffd072"), 1.6)
		beam_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		beam_mat.albedo_color = Color("#ffd072", 0.4)
		beam_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		var beam := CylinderMesh.new()
		beam.top_radius = 0.24
		beam.bottom_radius = 0.16
		beam.height = dir.length()
		beam.radial_segments = 10
		var mi := _add_mesh(root, beam, beam_mat, (from + to) * 0.5)
		mi.look_at_from_position((from + to) * 0.5, to, Vector3.UP)
		mi.rotate_x(PI / 2.0)
		beams.append(mi)

	var tick := func(dt: float, t: float) -> void:
		for gi in range(gimbals.size()):
			gimbals[gi].rotation.y += dt * (0.75 if gi == 0 else -0.45)
			gimbals[gi].rotation.z += dt * (0.25 if gi == 0 else -0.3)
		# Softmax attention weights across the 6 beams.
		var phase := t * 0.6
		var sum := 0.0
		var scores: Array[float] = []
		for i in range(beams.size()):
			var e := exp(cos(phase - float(i) / float(beams.size()) * TAU) * 2.5)
			sum += e
			scores.append(e)
		for i in range(beams.size()):
			var w := scores[i] / sum
			var thick := 0.5 + w * 2.5
			beams[i].scale = Vector3(thick, 1, thick)
			var hm := heads[i].material_override as StandardMaterial3D
			if hm != null:
				hm.emission_energy_multiplier = 0.5 + w * 4.2
	return {"tick": tick}


# ============================================================================
# 2.4 RadarYoloNode — 雷达锁定扫描站
# ============================================================================
static func _build_radar_yolo(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var hull_mat := _painterly_solid(Color("#d8cfb5"))
	var orange_mat := _mat(Color("#ffb878"), Color("#ff8a3d"), 2.0)
	(ctx["accent_mats"] as Array).append(orange_mat)

	# Central radar pedestal + rotating dish pivot with sweep beam.
	_add_cyl(root, body, hull_mat, 1.5, 2.2, 3.2, 8, Vector3(0, y0 + 1.6, 0))
	var dish_pivot := Node3D.new()
	dish_pivot.position = Vector3(0, y0 + 3.6, 0)
	root.add_child(dish_pivot)
	var dish := SphereMesh.new()
	dish.radius = 2.0
	dish.height = 4.0
	dish.radial_segments = 18
	dish.rings = 10
	var dish_mi := _add_mesh(dish_pivot, dish, hull_mat, Vector3.ZERO)
	dish_mi.rotation.x = PI * 0.65
	_add_mesh(dish_pivot, _make_octahedron(0.42), orange_mat, Vector3(0, 0.6, 1.3))
	var sweep := CylinderMesh.new()
	sweep.top_radius = 4.2
	sweep.bottom_radius = 0.4
	sweep.height = 11.5
	sweep.radial_segments = 16
	var sweep_mat := _mat(Color("#ff9d57"), Color("#ff9d57"), 0.6)
	sweep_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	sweep_mat.albedo_color = Color("#ff9d57", 0.22)
	sweep_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var sweep_mi := _add_mesh(dish_pivot, sweep, sweep_mat, Vector3(0, 5.75, 0))
	sweep_mi.rotation.x = PI / 2.0

	# 3 floating target drones with glowing 3D bounding boxes.
	var specs := [
		{"pos": Vector3(-5.6, y0 + 5.2, -2.5), "col": "#38e2f0", "box": 2.1},
		{"pos": Vector3(5.8, y0 + 6.4, -1.8), "col": "#ff9d57", "box": 2.4},
		{"pos": Vector3(0.8, y0 + 5.6, 5.6), "col": "#34d399", "box": 1.9},
	]
	var drones: Array[MeshInstance3D] = []
	var bboxes: Array[MeshInstance3D] = []
	var wires: Array[MeshInstance3D] = []
	var base_positions: Array[Vector3] = []
	for spec_v in specs:
		var spec: Dictionary = spec_v
		var col := Color(str(spec["col"]))
		var bp: Vector3 = spec["pos"]
		base_positions.append(bp)
		var drone := _add_mesh(root, _make_octahedron(0.62), _mat(col, col, 1.6), bp)
		drones.append(drone)
		# Translucent detection shell + unshaded wireframe edge highlight (2 DC each).
		var bb_mat := _mat(col, col, 0.9)
		bb_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		bb_mat.albedo_color = Color(col, 0.12)
		var box_size := float(spec["box"])
		var bb := _add_box(root, null, bb_mat, Vector3(box_size, box_size, box_size), bp)
		bboxes.append(bb)
		var wf_mat := _mat(col, col, 1.2)
		wf_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		wires.append(_add_mesh(root, _box_outline(Vector3.ONE * box_size), wf_mat, bp))

	var tick := func(dt: float, t: float) -> void:
		dish_pivot.rotation.y += dt * 1.1
		for i in range(drones.size()):
			var bob := sin(t * 1.6 + i * 2.1) * 0.55
			drones[i].position.y = base_positions[i].y + bob
			drones[i].rotation.y += dt * 0.9
			bboxes[i].position.y = base_positions[i].y + bob
			wires[i].position.y = base_positions[i].y + bob
			var lock := 1.0 + sin(t * 3.2 + float(i)) * 0.06
			bboxes[i].scale = Vector3.ONE * lock
			wires[i].scale = Vector3.ONE * lock
	return {"tick": tick}


# ============================================================================
# 2.5 ChronoWaveNode — 时间晶格滑窗轨
# ============================================================================
static func _build_chrono_wave(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var count := 24
	var bar_mat := _mat(Color("#78b0ff"), Color("#3b78f2"), 0.95)
	(ctx["accent_mats"] as Array).append(bar_mat)

	# 24 time pillars along a sinusoidal timeline (instanced, 1 DC).
	var mm := MultiMeshInstance3D.new()
	var bar_mesh := BoxMesh.new()
	bar_mesh.size = Vector3(0.48, 1.0, 0.85)
	mm.multimesh = MultiMesh.new()
	mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	mm.multimesh.mesh = bar_mesh
	mm.multimesh.instance_count = count
	root.add_child(mm)
	var wave_points: Array[Vector3] = []
	for i in range(count):
		var u := float(i) / float(count - 1)
		var x := -7.6 + u * 15.2
		var z := sin(u * TAU) * 2.2
		var h := 2.4 + sin(u * PI * 3.2) * 1.45 + cos(u * PI * 5.8) * 0.65
		mm.multimesh.set_instance_transform(i, Transform3D(Basis.IDENTITY.scaled(Vector3(1, h, 1)),
			Vector3(x, y0 + h * 0.5, z)))
		wave_points.append(Vector3(x, y0 + h + 0.35, z))

	# Glowing prediction spline riding atop the pillars (polyline tube approximation
	# via a smooth ArrayMesh ribbon — keeps it to 1 DC).
	var curve_st := SurfaceTool.new()
	curve_st.begin(Mesh.PRIMITIVE_TRIANGLE_STRIP)
	var segs := 48
	for s in range(segs + 1):
		var t0 := float(s) / float(segs)
		var p := _catmull_rom(wave_points, t0)
		curve_st.set_normal(Vector3.UP)
		curve_st.add_vertex(p + Vector3(0, 0.12, 0))
		curve_st.add_vertex(p - Vector3(0, 0.12, 0))
	# No generate_normals(): PRIMITIVE_TRIANGLE_STRIP is not supported by Godot's
	# normal generation (TRIANGLES only) and every vertex already carries UP.
	_add_mesh(root, curve_st.commit(), _mat(Color("#9ef6ff"), Color("#38e2f0"), 2.0), Vector3.ZERO)

	# Translucent causal sliding-window gate travelling along the timeline.
	var window_gate := Node3D.new()
	window_gate.position = Vector3(-2, y0 + 2.8, 0)
	root.add_child(window_gate)
	var gate_mat := _mat(Color("#38e2f0"), Color("#38e2f0"), 0.5)
	gate_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	gate_mat.albedo_color = Color("#38e2f0", 0.12)
	_add_box(window_gate, null, gate_mat, Vector3(3.35, 5.3, 5.3), Vector3.ZERO)
	var frame_mat := _mat(Color("#38e2f0"), Color("#38e2f0"), 1.0)
	frame_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_add_mesh(window_gate, _box_outline(Vector3(3.4, 5.4, 5.4)), frame_mat, Vector3.ZERO)

	# Red "NO FUTURE LEAK" laser curtain at the window's leading edge.
	var wall_mat := _mat(Color("#ff4852"), Color("#ff4852"), 0.6)
	wall_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	wall_mat.albedo_color = Color("#ff4852", 0.32)
	wall_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	wall_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var future_wall := _add_box(root, null, wall_mat, Vector3(0.05, 5.6, 5.6), Vector3(-0.25, y0 + 2.8, 0))

	var tick := func(_dt: float, t: float) -> void:
		var scan := fmod(t * 0.14, 1.0) * 10.6 - 5.3
		window_gate.position.x = scan
		future_wall.position.x = scan + 1.75
	return {"tick": tick}


## Catmull-Rom sampling over a polyline (used for the prediction spline).
static func _catmull_rom(points: Array, t: float) -> Vector3:
	if points.size() < 2:
		return Vector3.ZERO
	var f := clampf(t, 0.0, 1.0) * float(points.size() - 1)
	var i := int(f)
	var k := f - float(i)
	var p0: Vector3 = points[maxi(i - 1, 0)]
	var p1: Vector3 = points[i]
	var p2: Vector3 = points[mini(i + 1, points.size() - 1)]
	var p3: Vector3 = points[mini(i + 2, points.size() - 1)]
	# Standard Catmull-Rom basis.
	return 0.5 * ((2.0 * p1) + (-p0 + p2) * k + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * k * k
		+ (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * k * k * k)


# ============================================================================
# 2.6 CrystalTreeNode — 晶体决策树圣殿
# ============================================================================
static func _build_crystal_tree(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var node_mat := _mat(Color("#9cf7d2"), Color("#34d399"), 1.7)
	(ctx["accent_mats"] as Array).append(node_mat)
	var branch_mat := _painterly_solid(Color("#3b4e68"))

	var root_pos := Vector3(0, y0 + 8.6, 0)
	var mid_l := Vector3(-3.4, y0 + 5.2, -1.2)
	var mid_r := Vector3(3.4, y0 + 5.2, 1.2)
	var leaves := [
		{"pos": Vector3(-5.8, y0 + 1.8, -2.6), "parent": mid_l, "col": "#5b8cff"},
		{"pos": Vector3(-1.6, y0 + 1.8, 1.4), "parent": mid_l, "col": "#34d399"},
		{"pos": Vector3(1.8, y0 + 1.8, -1.5), "parent": mid_r, "col": "#f2a63b"},
		{"pos": Vector3(5.8, y0 + 1.8, 2.5), "parent": mid_r, "col": "#34d399"},
	]

	# Root split diamond + 2 mid split gates.
	_add_mesh(root, _make_octahedron(1.1), node_mat, root_pos)
	for mid in [mid_l, mid_r]:
		_connect_branch(root, body, branch_mat, root_pos, mid, 0.22)
		_add_mesh(root, _make_octahedron(0.78), node_mat, mid)

	# 4 colored leaf chambers + branch connectors.
	var paths: Array[Array] = []
	for leaf_v in leaves:
		var leaf: Dictionary = leaf_v
		var lp: Vector3 = leaf["pos"]
		var parent: Vector3 = leaf["parent"]
		_connect_branch(root, body, branch_mat, parent, lp, 0.16)
		var leaf_mat := _mat(Color(str(leaf["col"])), Color(str(leaf["col"])), 1.6)
		_add_cyl(root, body, leaf_mat, 1.1, 1.3, 1.5, 6, Vector3(lp.x, y0 + 0.75, lp.z))
		paths.append([root_pos, parent, lp])

	# 24 cascading sample orbs sorted down the branches (instanced).
	var orb_count := 24
	var orb_mm := MultiMeshInstance3D.new()
	var orb_mesh := SphereMesh.new()
	orb_mesh.radius = 0.16
	orb_mesh.height = 0.32
	orb_mesh.radial_segments = 8
	orb_mesh.rings = 6
	orb_mm.multimesh = MultiMesh.new()
	orb_mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	orb_mm.multimesh.mesh = orb_mesh
	orb_mm.multimesh.use_colors = true
	orb_mm.multimesh.instance_count = orb_count
	root.add_child(orb_mm)

	var tick := func(_dt: float, t: float) -> void:
		for i in range(orb_count):
			var path: Array = paths[i % paths.size()]
			var u := fmod(t * 0.28 + float(i) / float(orb_count), 1.0)
			var seg := 0 if u < 0.5 else 1
			var k := u * 2.0 if seg == 0 else (u - 0.5) * 2.0
			var a: Vector3 = path[seg]
			var b: Vector3 = path[seg + 1]
			orb_mm.multimesh.set_instance_transform(i, Transform3D(Basis.IDENTITY, a.lerp(b, k)))
			orb_mm.multimesh.set_instance_color(i, Color("#ffe28a"))
	return {"tick": tick}


## Oriented cylinder connector between two points (with collision when body given).
static func _connect_branch(root: Node3D, body: StaticBody3D, mat: Material,
		a: Vector3, b: Vector3, radius: float) -> void:
	var dir := b - a
	var mesh := CylinderMesh.new()
	mesh.top_radius = radius
	mesh.bottom_radius = radius * 1.15
	mesh.height = dir.length()
	mesh.radial_segments = 8
	var mid := (a + b) * 0.5
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = mid
	root.add_child(mi)
	# Orient +Y along dir.
	var basis := Basis.IDENTITY
	var up_axis := Vector3.UP.cross(dir)
	if up_axis.length_squared() > 1e-6:
		var angle := acos(clampf(Vector3.UP.dot(dir.normalized()), -1.0, 1.0))
		basis = Basis(up_axis.normalized(), angle)
	mi.basis = basis
	if body != null:
		var cs := CollisionShape3D.new()
		var shape := CylinderShape3D.new()
		shape.height = dir.length()
		shape.radius = radius * 1.15
		cs.shape = shape
		cs.position = mid
		cs.rotation = basis.get_euler()
		body.add_child(cs)


# ==============================================================================
# Ashen-reach landmarks (sector-ashen, chapters 4.1-4.3)
# ==============================================================================
# The world expansion added three islands but initially reused the existing kind
# branches, which gave them no visual identity. Each now has a structure that reads
# as its own concept, built from the same primitives the stage-3 kinds use.


## island-4-1 泛化 — a plateau split in two: the fitted side and the unseen side.
## Two terraces at slightly different heights carry the same specimen row, so the
## player sees the fit degrade across the seam instead of being told about it.
static func _build_general_plateau(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var rock := _painterly_solid(Color("#8d7660"))
	var ash := _painterly_solid(Color("#6d5b4c"))
	var fitted := _mat(Color("#5b8cff"), Color("#3b82f6"), 1.2)
	var unseen := _mat(Color("#e6a15b"), Color("#d97706"), 1.2)
	(ctx["accent_mats"] as Array).append(fitted)
	(ctx["accent_mats"] as Array).append(unseen)

	# Two terraces, the unseen side sunk slightly so the seam is visible from above.
	_add_cyl(root, body, rock, 6.4, 7.2, 1.1, 12, Vector3(-3.6, y0 + 0.55, 0.0))
	_add_cyl(root, body, ash, 6.0, 6.8, 0.7, 12, Vector3(3.8, y0 + 0.35, 0.0))

	# Identical specimen rows on both sides; only their height and tint differ.
	var fitted_row: Array = []
	var unseen_row: Array = []
	for i in range(5):
		var x := -6.0 + float(i) * 1.2
		fitted_row.append(_add_box(root, body, fitted,
			Vector3(0.5, 0.5 + float(i % 3) * 0.22, 0.5), Vector3(x, y0 + 1.35, -1.6)))
		unseen_row.append(_add_box(root, body, unseen,
			Vector3(0.5, 0.5 + float((i + 2) % 3) * 0.22, 0.5), Vector3(x + 7.4, y0 + 0.95, -1.6)))

	# The seam marker: a thin ridge the eye can follow across the plateau.
	_add_box(root, body, _painterly_solid(Color("#3f342b")),
		Vector3(0.1, 0.16, 9.0), Vector3(0.1, y0 + 0.92, 0.0))

	# Specimen rows rise and fall out of phase: the fitted side keeps its shape while
	# the unseen side drifts, which is the whole lesson rendered as motion.
	var fitted_base: Array = []
	var unseen_base: Array = []
	for fb in fitted_row:
		fitted_base.append(fb.position.y)
	for ub in unseen_row:
		unseen_base.append(ub.position.y)

	var tick_plateau := func(dt: float, t: float) -> void:
		for i in range(fitted_row.size()):
			fitted_row[i].position.y = fitted_base[i] + sin(t * 1.3 + float(i) * 0.5) * 0.10
			# The unseen side wanders further and out of step.
			unseen_row[i].position.y = unseen_base[i] + sin(t * 1.9 + float(i) * 1.4) * 0.34
	return {"tick": tick_plateau}


## island-4-2 正则 — a funnel that narrows toward the floor. The wide mouth is the
## unconstrained parameter space; the throat is what a penalty term leaves behind.
static func _build_reg_funnel(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var stone := _painterly_solid(Color("#9a8874"))
	var band := _mat(Color("#c98f5a"), Color("#a8703c"), 1.0)
	(ctx["accent_mats"] as Array).append(band)

	# Stacked rings shrinking upward read as a funnel from any angle.
	var radii := [5.6, 4.5, 3.4, 2.3, 1.3]
	for i in range(radii.size()):
		var r: float = float(radii[i])
		var y := y0 + 0.7 + float(i) * 1.15
		_add_cyl(root, body, stone, r, r + 0.35, 0.9, 16, Vector3(0.0, y, 0.0))
		# A glowing keyline on every course marks the constraint tightening.
		_add_torus(root, band, r + 0.1, 0.07, Vector3(0.0, y + 0.5, 0.0))

	# The throat: what survives the penalty.
	var throat := _add_sphere(root, band, 0.55, Vector3(0.0, y0 + 6.6, 0.0), 10, 14)

	# Capture the ring meshes so the funnel can visibly tighten. _add_cyl parents the
	# mesh under the StaticBody3D rather than the root, so this has to walk the whole
	# subtree — a direct get_children() pass finds nothing and the funnel stays still.
	var rings: Array = []
	var ring_base: Array = []
	var funnel_walk: Array = [root]
	while not funnel_walk.is_empty():
		var fnode: Node = funnel_walk.pop_back()
		for fchild in fnode.get_children():
			funnel_walk.append(fchild)
			if fchild is MeshInstance3D and (fchild as MeshInstance3D).mesh is CylinderMesh:
				var fmi := fchild as MeshInstance3D
				# Only the five stacked courses belong here. Their y is already absolute
				# (deck_y + 0.7 + i*1.15), and the platform, beacon and plinth cylinders
				# all sit outside that band, so a range test is more reliable than a
				# parent test — the helpers parent under the root either way.
				if fmi.position.y >= y0 + 0.5 and fmi.position.y <= y0 + 7.6:
					rings.append(fmi)
					ring_base.append(fmi.scale)

	var tick_funnel := func(dt: float, t: float) -> void:
		# Each course squeezes a little more than the one below it, so the narrowing
		# reads as a gradient rather than a uniform pulse.
		for i in range(rings.size()):
			var squeeze := 1.0 - 0.06 * sin(t * 1.1 - float(i) * 0.45)
			var base: Vector3 = ring_base[i]
			rings[i].scale = Vector3(base.x * squeeze, base.y, base.z * squeeze)
		# The throat brightens and dims with the constraint.
		throat.scale = Vector3.ONE * (1.0 + sin(t * 2.3) * 0.12)
	return {"tick": tick_funnel}


## island-4-3 分布偏移 — a lighthouse whose beam samples a shifted distribution.
## The mast leans and the beam ring is off-axis, so the structure itself says the
## sample it collects is not centred on the world.
static func _build_shift_lighthouse(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := _new_body(root)
	var ash := _painterly_solid(Color("#7a6a5c"))
	var trim := _painterly_solid(Color("#4a4038"))
	var beam := _mat(Color("#d9b06a"), Color("#f2c877"), 2.0)
	(ctx["accent_mats"] as Array).append(beam)

	# Tapered mast with a deliberate lean toward +X — the shifted sampling direction.
	_add_cyl(root, body, ash, 1.5, 2.6, 7.4, 12, Vector3(0.0, y0 + 3.7, 0.0))
	_add_cyl(root, body, trim, 1.9, 1.9, 0.5, 12, Vector3(0.35, y0 + 7.5, 0.0))

	# Lantern room and its off-axis beam ring.
	_add_sphere(root, beam, 0.95, Vector3(0.55, y0 + 8.3, 0.0), 10, 14)
	_add_torus(root, beam, 2.4, 0.09, Vector3(1.5, y0 + 8.3, 0.0))
	_add_torus(root, beam, 3.8, 0.07, Vector3(2.9, y0 + 8.3, 0.0))

	# A leaning brace makes the tilt read as intentional rather than a mistake.
	_add_box(root, body, trim, Vector3(0.3, 4.2, 0.3), Vector3(1.5, y0 + 2.1, 0.0))

	# Gather the beam rings and lantern so they can sweep together. Recursive for the
	# same reason as the funnel: the helpers parent under the collider body.
	var beam_parts: Array = []
	var beam_base: Array = []
	var beam_walk: Array = [root]
	while not beam_walk.is_empty():
		var bnode: Node = beam_walk.pop_back()
		for bchild in bnode.get_children():
			beam_walk.append(bchild)
			if bchild is MeshInstance3D:
				var mi2 := bchild as MeshInstance3D
				if mi2.mesh is TorusMesh or (mi2.mesh is SphereMesh and mi2.position.y > y0 + 7.5):
					beam_parts.append(mi2)
					beam_base.append(mi2.position)

	var tick_lighthouse := func(dt: float, t: float) -> void:
		# The whole beam assembly rotates about the mast, which is what makes the
		# sampling direction read as sweeping rather than static.
		for i in range(beam_parts.size()):
			var bp: Vector3 = beam_base[i]
			var ang := t * 0.9
			var rx := bp.x - 0.55
			beam_parts[i].position = Vector3(0.55 + rx * cos(ang), bp.y, rx * sin(ang))
			beam_parts[i].rotation.y = ang
	return {"tick": tick_lighthouse}
