class_name FrontierMonuments
extends RefCounted
## Stage 3 frontier deep-space sci-fi monuments — ported from
## src/world/nodes/FrontierMonuments.ts (9 unique 3D architectures):
##   3.1 prism-aug      镜像棱镜增殖舱   (PrismAugNode)
##   3.2 crucible-hard  暗物质靶场核心   (HardCrucibleNode)
##   3.3 chrono-vault   时空锚点金库     (ChronoVaultNode)
##   3.4 cryo-freeze    冰封主干尖塔     (CryoFreezeNode)
##   3.5 lora-conduit   低秩旁路反应塔   (LoraConduitNode)
##   3.6 twin-fusion    双子星语义对接站 (TwinFusionNode)
##   3.7 memory-rings   同心环星海档案馆 (MemoryRingsNode)
##   3.8 abyss          故障隔离深渊站   (AbyssNode)
##   3.9 command-hub    终极星际指挥中枢 (CommandHubNode)
##
## Reuses the primitive helpers from LandmarkNodeBuilder.gd (one-way dependency;
## the builder reaches us through a lazy load() to avoid a parse cycle).

const LMB := preload("res://world/nodes/LandmarkNodeBuilder.gd")


static func build_kind(kind: String, ctx: Dictionary) -> Dictionary:
	match kind:
		"prism-aug": return _build_prism_aug(ctx)
		"crucible-hard": return _build_crucible_hard(ctx)
		"chrono-vault": return _build_chrono_vault(ctx)
		"cryo-freeze": return _build_cryo_freeze(ctx)
		"lora-conduit": return _build_lora_conduit(ctx)
		"twin-fusion": return _build_twin_fusion(ctx)
		"memory-rings": return _build_memory_rings(ctx)
		"abyss": return _build_abyss(ctx)
		_: return _build_command_hub(ctx)


# ============================================================================
# 3.1 PrismAugNode — 镜像棱镜增殖舱
# ============================================================================
static func _build_prism_aug(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := LMB._new_body(root)

	var core_mat := LMB._mat(Color("#9cf6ff"), Color("#38e2f0"), 2.0)
	(ctx["accent_mats"] as Array).append(core_mat)
	var core := LMB._add_mesh(root, LMB._make_octahedron(1.45), core_mat, Vector3(0, y0 + 4.4, 0))

	# Rotating ring of 5 mirror prisms + augmented clone miniatures.
	var ring := Node3D.new()
	ring.position = Vector3(0, y0 + 4.4, 0)
	root.add_child(ring)
	var prism_colors := ["#38e2f0", "#5b8cff", "#34d399", "#f2a63b", "#a78bfa"]
	for i in range(5):
		var a := float(i) / 5.0 * TAU
		var px := cos(a) * 6.0
		var pz := sin(a) * 6.0
		var prism_mat := LMB._mat(Color(prism_colors[i]), Color(prism_colors[i]), 0.85)
		prism_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		prism_mat.albedo_color = Color(prism_colors[i], 0.58)
		LMB._add_box(ring, body, prism_mat, Vector3(0.28, 3.8, 2.2), Vector3(px, 0, pz))
		var clone_mat := LMB._mat(Color(prism_colors[i]), Color(prism_colors[i]), 1.5)
		var clone := LMB._add_mesh(ring, LMB._make_octahedron(0.68), clone_mat,
			Vector3(px * 0.68, 0.5 if i % 2 == 1 else -0.4, pz * 0.68))
		clone.rotation = Vector3(i * 0.6, i * 1.1, i * 0.4)

	var tick := func(dt: float, t: float) -> void:
		ring.rotation.y += dt * 0.38
		core.rotation.y -= dt * 0.9
		core.rotation.x = sin(t * 1.3) * 0.35
	return {"tick": tick}


# ============================================================================
# 3.2 HardCrucibleNode — 暗物质靶场核心
# ============================================================================
static func _build_crucible_hard(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := LMB._new_body(root)
	var hull_mat := LMB._painterly_solid(Color("#cdb6ad"))

	# Central high-loss crimson hard-example anomaly crystal.
	var anomaly := LMB._add_mesh(root, LMB._make_octahedron(1.5),
		LMB._mat(Color("#ff7078"), Color("#f03e48"), 2.3), Vector3(0, y0 + 4.8, 0))

	# 3 converging orange targeting laser towers locking onto the hard sample.
	var target := Vector3(0, y0 + 4.8, 0)
	var laser_mat := LMB._mat(Color("#ff9d57"), Color("#ff9d57"), 1.4)
	laser_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	laser_mat.albedo_color = Color("#ff9d57", 0.4)
	laser_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	for i in range(3):
		var a := float(i) / 3.0 * TAU
		var tx := cos(a) * 6.8
		var tz := sin(a) * 6.8
		LMB._add_cyl(root, body, hull_mat, 0.45, 0.95, 5.2, 6, Vector3(tx, y0 + 2.6, tz))
		var from := Vector3(tx, y0 + 5.1, tz)
		var dir := target - from
		var beam := CylinderMesh.new()
		beam.top_radius = 0.18
		beam.bottom_radius = 0.12
		beam.height = dir.length()
		beam.radial_segments = 8
		var mi := LMB._add_mesh(root, beam, laser_mat, (from + target) * 0.5)
		var up_axis := Vector3.UP.cross(dir)
		if up_axis.length_squared() > 1e-6:
			mi.basis = Basis(up_axis.normalized(),
				acos(clampf(Vector3.UP.dot(dir.normalized()), -1.0, 1.0)))

	# Easy green examples calmly orbiting the outer track.
	var orbit := Node3D.new()
	orbit.position = Vector3(0, y0 + 2.6, 0)
	root.add_child(orbit)
	var easy_mat := LMB._mat(Color("#78f2bc"), Color("#34d399"), 1.4)
	var orb_mm := MultiMeshInstance3D.new()
	var orb_mesh := SphereMesh.new()
	orb_mesh.radius = 0.36
	orb_mesh.height = 0.72
	orb_mesh.radial_segments = 10
	orb_mesh.rings = 8
	orb_mm.multimesh = MultiMesh.new()
	orb_mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	orb_mm.multimesh.mesh = orb_mesh
	orb_mm.multimesh.instance_count = 8
	orbit.add_child(orb_mm)
	for i in range(8):
		var a2 := float(i) / 8.0 * TAU
		orb_mm.multimesh.set_instance_transform(i, Transform3D(Basis.IDENTITY,
			Vector3(cos(a2) * 8.2, sin(float(i) * 1.4) * 0.6, sin(a2) * 8.2)))

	var tick := func(dt: float, t: float) -> void:
		anomaly.rotation.y += dt * 1.1
		anomaly.scale = Vector3.ONE * (1.0 + sin(t * 3.4) * 0.08)
		orbit.rotation.y += dt * 0.45
	return {"tick": tick}


# ============================================================================
# 3.3 ChronoVaultNode — 时空锚点金库
# ============================================================================
static func _build_chrono_vault(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := LMB._new_body(root)
	var stone_mat := LMB._painterly_solid(Color("#96a4b6"))
	var armor_mat := LMB._painterly_solid(Color("#bcc8d8"))
	var bronze_mat := LMB._painterly_solid(Color("#d8b67e"))

	# Industrial-gothic parabolic basalt-and-steel viaduct (validation curve).
	var count := 16
	for i in range(count):
		var u := float(i) / float(count - 1)
		var x := -7.1 + u * 14.2
		var trough := pow((u - 0.56) * 2.2, 2.0)
		var h := 1.65 + trough * 4.9
		var col := "#ef4444" if u > 0.64 else ("#f59e0b" if u > 0.46 else "#10b981")
		var pier_mat: ShaderMaterial = stone_mat if i % 2 == 0 else armor_mat
		LMB._add_box(root, body, pier_mat, Vector3(0.62, h, 1.45), Vector3(x, y0 + h * 0.5, 0))
		LMB._add_box(root, null, bronze_mat, Vector3(0.76, 0.18, 1.62), Vector3(x, y0 + h + 0.08, 0))
		LMB._add_box(root, null, LMB._mat(Color(col), Color(col), 1.9), Vector3(0.46, 0.12, 1.56), Vector3(x, y0 + h + 0.20, 0))

	# Bronze chronometer shrine arch cradling the best-checkpoint crystal.
	var anchor_x := -7.1 + 0.56 * 14.2
	var arch := TorusMesh.new()
	arch.inner_radius = 2.13
	arch.outer_radius = 2.57
	arch.rings = 10
	arch.ring_segments = 32
	var shrine := LMB._add_mesh(root, arch, bronze_mat, Vector3(anchor_x, y0 + 3.6, 0))
	shrine.rotation.z = 0.0

	var gold_mat := LMB._mat(Color("#ffeaad"), Color("#f5b038"), 2.2)
	(ctx["accent_mats"] as Array).append(gold_mat)
	var anchor_crystal := LMB._add_mesh(root, LMB._make_octahedron(1.05), gold_mat, Vector3(anchor_x, y0 + 5.5, 0))
	var ring_mesh := TorusMesh.new()
	ring_mesh.inner_radius = 1.67
	ring_mesh.outer_radius = 1.83
	ring_mesh.rings = 10
	ring_mesh.ring_segments = 36
	var anchor_ring := LMB._add_mesh(root, ring_mesh, bronze_mat, Vector3(anchor_x, y0 + 5.5, 0))

	var tick := func(dt: float, t: float) -> void:
		anchor_crystal.rotation.y += dt * 1.0
		anchor_crystal.position.y = y0 + 5.6 + sin(t * 2.0) * 0.32
		anchor_ring.rotation.x += dt * 0.65
		anchor_ring.rotation.y -= dt * 0.5
		anchor_ring.position.y = anchor_crystal.position.y
	return {"tick": tick}


# ============================================================================
# 3.4 CryoFreezeNode — 冰封主干尖塔
# ============================================================================
static func _build_cryo_freeze(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := LMB._new_body(root)

	var ice_mat := LMB._mat(Color("#a8e0f8"), Color("#287296"), 0.45)
	var clamp_mat := LMB._painterly_solid(Color("#243044"))

	# Frozen pre-trained crystalline backbone spire in 3 cryogenic rings.
	LMB._add_cyl(root, body, ice_mat, 1.75, 2.8, 7.6, 6, Vector3(0, y0 + 3.8, 0))
	for cy in [y0 + 1.8, y0 + 4.0, y0 + 6.2]:
		var clamp_ring := TorusMesh.new()
		clamp_ring.inner_radius = 2.41
		clamp_ring.outer_radius = 2.89
		clamp_ring.rings = 8
		clamp_ring.ring_segments = 6
		var cr := LMB._add_mesh(root, clamp_ring, clamp_mat, Vector3(0, cy, 0))
		cr.rotation.x = PI / 2.0

	# Glowing trainable top classification head spinning above the frozen trunk.
	var head_mat := LMB._mat(Color("#ffe29c"), Color("#f2a63b"), 2.3)
	(ctx["accent_mats"] as Array).append(head_mat)
	var head_crown := Node3D.new()
	head_crown.position = Vector3(0, y0 + 9.2, 0)
	root.add_child(head_crown)
	LMB._add_mesh(head_crown, LMB._make_octahedron(1.3), head_mat, Vector3.ZERO)
	var crown_ring := TorusMesh.new()
	crown_ring.inner_radius = 1.91
	crown_ring.outer_radius = 2.09
	crown_ring.rings = 10
	crown_ring.ring_segments = 32
	var hr := LMB._add_mesh(head_crown, crown_ring, head_mat, Vector3.ZERO)
	hr.rotation.x = PI / 2.0

	var tick := func(dt: float, t: float) -> void:
		head_crown.rotation.y += dt * 1.1
		head_crown.position.y = y0 + 9.2 + sin(t * 2.2) * 0.28
	return {"tick": tick}


# ============================================================================
# 3.5 LoraConduitNode — 低秩旁路反应塔
# ============================================================================
static func _build_lora_conduit(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := LMB._new_body(root)
	var titan_mat := LMB._painterly_solid(Color("#243146"))

	# Frozen monolith (the big pretrained weight matrix W).
	LMB._add_cyl(root, body, titan_mat, 2.3, 3.1, 8.8, 6, Vector3(-1.2, y0 + 4.4, 0))

	# Sleek violet-gold LoRA low-rank bypass (A → tiny r bottleneck → B).
	var lora_mat := LMB._mat(Color("#d8b4fe"), Color("#a78bfa"), 2.0)
	(ctx["accent_mats"] as Array).append(lora_mat)
	var curve_points := [
		Vector3(1.2, y0 + 1.0, 0),
		Vector3(4.8, y0 + 2.4, 0.4),
		Vector3(5.2, y0 + 4.8, 0.5),
		Vector3(4.6, y0 + 7.2, 0.3),
		Vector3(0.8, y0 + 8.4, 0),
	]
	# Tube ribbon along the bypass curve (1 DC).
	var tube_st := SurfaceTool.new()
	tube_st.begin(Mesh.PRIMITIVE_TRIANGLE_STRIP)
	var segs := 40
	for s in range(segs + 1):
		var p := LMB._catmull_rom(curve_points, float(s) / float(segs))
		tube_st.set_normal(Vector3.UP)
		tube_st.add_vertex(p + Vector3(0, 0.2, 0))
		tube_st.add_vertex(p - Vector3(0, 0.2, 0))
	# No generate_normals(): this is a PRIMITIVE_TRIANGLE_STRIP and Godot only
	# supports normal generation on PRIMITIVE_TRIANGLES. Every vertex already
	# carries an explicit UP normal, which is what the ribbon needs.
	LMB._add_mesh(root, tube_st.commit(), lora_mat, Vector3.ZERO)

	var bottleneck := LMB._add_mesh(root, LMB._make_octahedron(0.95),
		LMB._mat(Color("#ffeaad"), Color("#f2a63b"), 2.4), Vector3(5.2, y0 + 4.8, 0.5))
	var halo := TorusMesh.new()
	halo.inner_radius = 1.33
	halo.outer_radius = 1.47
	halo.rings = 8
	halo.ring_segments = 28
	LMB._add_mesh(root, halo, lora_mat, Vector3(5.2, y0 + 4.8, 0.5))

	# 14 gradient-flow beads streaming along the bypass (instanced).
	var bead_count := 14
	var bead_mm := MultiMeshInstance3D.new()
	var bead_mesh := SphereMesh.new()
	bead_mesh.radius = 0.28
	bead_mesh.height = 0.56
	bead_mesh.radial_segments = 10
	bead_mesh.rings = 8
	bead_mm.multimesh = MultiMesh.new()
	bead_mm.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	bead_mm.multimesh.mesh = bead_mesh
	bead_mm.multimesh.instance_count = bead_count
	root.add_child(bead_mm)

	var tick := func(dt: float, t: float) -> void:
		for i in range(bead_count):
			var p := LMB._catmull_rom(curve_points, fmod(float(i) / float(bead_count) + t * 0.26, 1.0))
			bead_mm.multimesh.set_instance_transform(i, Transform3D(Basis.IDENTITY, p))
		bottleneck.rotation.y += dt * 1.4
	return {"tick": tick}


# ============================================================================
# 3.6 TwinFusionNode — 双子星语义对接站
# ============================================================================
static func _build_twin_fusion(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := LMB._new_body(root)
	var hull_mat := LMB._painterly_solid(Color("#d7cbbb"))

	# Left: cyan vision optical tower.
	LMB._add_box(root, body, hull_mat, Vector3(2.4, 6.2, 2.4), Vector3(-5.8, y0 + 3.1, 0))
	LMB._add_mesh(root, LMB._make_octahedron(0.95),
		LMB._mat(Color("#94f8ff"), Color("#38e2f0"), 2.2), Vector3(-5.8, y0 + 6.9, 0))
	# Right: violet text token tower.
	LMB._add_cyl(root, body, hull_mat, 1.1, 1.4, 6.2, 6, Vector3(5.8, y0 + 3.1, 0))
	LMB._add_mesh(root, LMB._make_octahedron(0.95),
		LMB._mat(Color("#d8b4fe"), Color("#a78bfa"), 2.2), Vector3(5.8, y0 + 6.9, 0))

	# Converging plasma bridges into the shared golden latent fusion sphere.
	for side in [-1.0, 1.0]:
		var beam_mat := LMB._mat(Color("#38e2f0") if side < 0.0 else Color("#a78bfa"),
			Color("#38e2f0") if side < 0.0 else Color("#a78bfa"), 1.4)
		beam_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		beam_mat.albedo_color = Color(beam_mat.albedo_color, 0.45)
		beam_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		var beam := CylinderMesh.new()
		beam.top_radius = 0.28 if side < 0.0 else 0.18
		beam.bottom_radius = 0.18 if side < 0.0 else 0.28
		beam.height = 5.4
		beam.radial_segments = 10
		var mi := LMB._add_mesh(root, beam, beam_mat, Vector3(side * 2.9, y0 + 6.9, 0))
		mi.rotation.z = PI / 2.0

	var gold_mat := LMB._mat(Color("#ffeaad"), Color("#f2a63b"), 2.4)
	(ctx["accent_mats"] as Array).append(gold_mat)
	var sphere_mesh := SphereMesh.new()
	sphere_mesh.radius = 1.35
	sphere_mesh.height = 2.7
	sphere_mesh.radial_segments = 18
	sphere_mesh.rings = 14
	var fusion_sphere := LMB._add_mesh(root, sphere_mesh, gold_mat, Vector3(0, y0 + 6.9, 0))

	var fusion_rings: Array[MeshInstance3D] = []
	for i in range(2):
		var torus := TorusMesh.new()
		torus.inner_radius = 2.05 + i * 0.45 - 0.065
		torus.outer_radius = 2.05 + i * 0.45 + 0.065
		torus.rings = 10
		torus.ring_segments = 36
		var r := LMB._add_mesh(root, torus, gold_mat, Vector3(0, y0 + 6.9, 0))
		r.rotation.x = PI / 3.0 if i == 0 else -PI / 3.0
		fusion_rings.append(r)

	var tick := func(dt: float, t: float) -> void:
		fusion_sphere.scale = Vector3.ONE * (1.0 + sin(t * 2.4) * 0.06)
		for i in range(fusion_rings.size()):
			fusion_rings[i].rotation.y += dt * (0.9 if i == 0 else -0.65)
			fusion_rings[i].rotation.z += dt * 0.35
	return {"tick": tick}


# ============================================================================
# 3.7 MemoryRingsNode — 同心环星海档案馆
# ============================================================================
static func _build_memory_rings(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var cy := y0 + 5.2

	# Shielded inner gold core (old knowledge).
	var core_mesh := SphereMesh.new()
	core_mesh.radius = 1.2
	core_mesh.height = 2.4
	core_mesh.radial_segments = 18
	core_mesh.rings = 14
	LMB._add_mesh(root, core_mesh, LMB._mat(Color("#ffeaad"), Color("#f2a63b"), 2.3), Vector3(0, cy, 0))

	# 4 concentric rings: amber old-knowledge → cyan new-knowledge.
	var specs := [
		{"r": 2.5, "tube": 0.14, "col": "#f2a63b", "tilt": 0.35},
		{"r": 4.1, "tube": 0.12, "col": "#34d399", "tilt": -0.45},
		{"r": 5.8, "tube": 0.11, "col": "#38e2f0", "tilt": 0.28},
		{"r": 7.4, "tube": 0.10, "col": "#5b8cff", "tilt": -0.22},
	]
	var rings: Array[MeshInstance3D] = []
	for spec_v in specs:
		var spec: Dictionary = spec_v
		var torus := TorusMesh.new()
		torus.inner_radius = float(spec["r"]) - float(spec["tube"])
		torus.outer_radius = float(spec["r"]) + float(spec["tube"])
		torus.rings = 10
		torus.ring_segments = 48
		var mesh := LMB._add_mesh(root, torus,
			LMB._mat(Color(str(spec["col"])), Color(str(spec["col"])), 1.5), Vector3(0, cy, 0))
		var tilt := float(spec["tilt"])
		mesh.rotation = Vector3(PI / 2.0 + tilt, tilt * 0.8, 0)
		rings.append(mesh)

	var tick := func(dt: float, _t: float) -> void:
		for i in range(rings.size()):
			rings[i].rotation.z += dt * (0.45 if i % 2 == 0 else -0.32) * (1.0 + i * 0.15)
	return {"tick": tick}


# ============================================================================
# 3.8 AbyssNode — 故障隔离深渊站
# ============================================================================
static func _build_abyss(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := LMB._new_body(root)
	var stone_mat := LMB._painterly_solid(Color("#8490a2"))
	var alloy_mat := LMB._painterly_solid(Color("#b6c2d4"))
	var brass_mat := LMB._painterly_solid(Color("#d4ae72"))
	var glass_mat := LMB._mat(Color("#38e2f0"), Color("#38e2f0"), 0.38)
	glass_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass_mat.albedo_color = Color("#38e2f0", 0.3)

	# Multi-tiered beveled containment blast-walls with bronze buttresses.
	for wall_v in [[-4.8, 0.14], [4.8, -0.14]]:
		var wall: Array = wall_v
		var wx := float(wall[0])
		var rz := float(wall[1])
		var lower := LMB._add_box(root, body, stone_mat, Vector3(3.1, 3.6, 8.6), Vector3(wx, y0 + 1.8, 0))
		lower.rotation.z = rz
		var upper := LMB._add_box(root, body, alloy_mat, Vector3(2.3, 3.2, 7.6),
			Vector3(wx - signf(wx) * 0.35, y0 + 4.9, 0))
		upper.rotation.z = rz
		var trim := LMB._add_box(root, null, brass_mat, Vector3(2.5, 0.28, 7.8),
			Vector3(wx - signf(wx) * 0.55, y0 + 6.5, 0))
		trim.rotation.z = rz

	# Crimson instability core in a brass cage.
	var core_y := y0 + 3.8
	var core := LMB._add_mesh(root, LMB._make_octahedron(1.15),
		LMB._mat(Color("#ff7075"), Color("#e6323e"), 2.3), Vector3(0, core_y, 0))
	var cages: Array[MeshInstance3D] = []
	for i in range(3):
		var torus := TorusMesh.new()
		torus.inner_radius = 1.85 + i * 0.38 - 0.085
		torus.outer_radius = 1.85 + i * 0.38 + 0.085
		torus.rings = 10
		torus.ring_segments = 36
		var ring := LMB._add_mesh(root, torus, brass_mat, Vector3(0, core_y, 0))
		ring.rotation = Vector3(i * 0.9, i * 1.1, 0)
		cages.append(ring)

	# 4 symptom specimen jars on pedestals.
	var symptom_colors := ["#ef4444", "#f59e0b", "#3b82f6", "#a855f7"]
	for i in range(4):
		var px := -4.5 + i * 3.0
		var pz := 5.4
		LMB._add_cyl(root, body, stone_mat, 0.62, 0.82, 1.35, 8, Vector3(px, y0 + 0.68, pz))
		var collar := TorusMesh.new()
		collar.inner_radius = 0.48
		collar.outer_radius = 0.62
		collar.rings = 8
		collar.ring_segments = 20
		var cm := LMB._add_mesh(root, collar, brass_mat, Vector3(px, y0 + 1.38, pz))
		cm.rotation.x = PI / 2.0
		LMB._add_cyl(root, null, glass_mat, 0.46, 0.5, 1.5, 12, Vector3(px, y0 + 2.1, pz))
		LMB._add_cyl(root, null, brass_mat, 0.54, 0.54, 0.22, 12, Vector3(px, y0 + 2.9, pz))
		LMB._add_mesh(root, LMB._make_octahedron(0.26),
			LMB._mat(Color(symptom_colors[i]), Color(symptom_colors[i]), 2.1), Vector3(px, y0 + 2.08, pz))

	var tick := func(dt: float, t: float) -> void:
		core.scale = Vector3.ONE * (1.0 + sin(t * 3.2) * 0.08)
		for i in range(cages.size()):
			cages[i].rotation.x += dt * (0.55 + i * 0.22)
			cages[i].rotation.y += dt * (-0.6 if i % 2 == 1 else 0.45)
	return {"tick": tick}


# ============================================================================
# 3.9 CommandHubNode — 终极星际指挥中枢
# ============================================================================
static func _build_command_hub(ctx: Dictionary) -> Dictionary:
	var root: Node3D = ctx["root"]
	var y0: float = ctx["deck_y"]
	var body := LMB._new_body(root)
	var hull_mat := LMB._painterly_solid(Color("#dac2b0"))
	var gold_mat := LMB._mat(Color("#ffeaad"), Color("#ffc53d"), 2.1)
	(ctx["accent_mats"] as Array).append(gold_mat)

	# Tiered command tower spire.
	LMB._add_cyl(root, body, hull_mat, 4.2, 5.2, 2.2, 12, Vector3(0, y0 + 1.1, 0))
	LMB._add_cyl(root, body, hull_mat, 2.6, 3.6, 3.2, 12, Vector3(0, y0 + 3.8, 0))
	var spire := CylinderMesh.new()
	spire.top_radius = 0.0
	spire.bottom_radius = 1.1
	spire.height = 4.6
	spire.radial_segments = 8
	LMB._add_mesh(root, spire, gold_mat, Vector3(0, y0 + 7.6, 0))

	# Rotating crown: command ring + 3 orbiting ablation telemetry screens.
	var crown := Node3D.new()
	crown.position = Vector3(0, y0 + 5.4, 0)
	root.add_child(crown)
	var cmd_ring := TorusMesh.new()
	cmd_ring.inner_radius = 6.66
	cmd_ring.outer_radius = 6.94
	cmd_ring.rings = 10
	cmd_ring.ring_segments = 48
	var ring_mi := LMB._add_mesh(crown, cmd_ring, gold_mat, Vector3.ZERO)
	ring_mi.rotation.x = PI / 2.0

	var scr_colors := ["#38e2f0", "#ffc53d", "#34d399"]
	for i in range(3):
		var a := float(i) / 3.0 * TAU
		var scr_mat := LMB._mat(Color(scr_colors[i]), Color(scr_colors[i]), 1.1)
		scr_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		scr_mat.albedo_color = Color(scr_colors[i], 0.62)
		scr_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		var scr := LMB._add_box(crown, null, scr_mat, Vector3(3.4, 2.1, 0.12),
			Vector3(cos(a) * 6.8, 0.9, sin(a) * 6.8))
		scr.look_at_from_position(scr.position, Vector3(0, 0.9, 0), Vector3.UP)

	var tick := func(dt: float, _t: float) -> void:
		crown.rotation.y += dt * 0.35
	return {"tick": tick}
