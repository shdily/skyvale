class_name LabPipelineScene
extends Node3D
## 1.1 Training-pipeline lab scene — 1:1 port of
## src/scene3d/scenes/pipeline/PipelineScene.ts: five machined-industrial
## stations (数据舱 → 特征车间 → 损失台 → 反传回廊 → 更新站) on a beveled
## conveyor with spinning rollers + soft glow batch-sample stream. Click a
## station to read its step explanation.
##
## Station registry & glow envelopes come from LabMath (PIPELINE_STATIONS /
## pipeline_station_glow / pipeline_particle_phases / pipeline_batch_clamp).
## Draw-call budget ≈ 32: per station 3 merged meshes (structure / energy /
## spinner), podiums merged, halos & bars & rollers & legs & particles are
## MultiMesh, rails merged, floor from StudioKit.

signal focus_changed(info: Dictionary)

const BASE_Y := LabMath.PIPELINE_BASE_Y
const COL_METAL := Color(0.459, 0.573, 0.616)       # #75929d
const COL_DARK_METAL := Color(0.42, 0.47, 0.53)     # #6b7888
const COL_LEG := Color(0.196, 0.235, 0.282)         # #323c48
const COL_BELT_DARK := Color(0.133, 0.165, 0.204)   # #222a34
const COL_BELT_LIGHT := Color(0.663, 0.702, 0.749)  # #a9b3bf
const COL_RAIL := Color(1.0, 0.878, 0.62)           # #ffe09e
const COL_GLASS := Color(0.722, 0.847, 0.941, 0.24) # #b8d8f0
const COL_AMBER_PART := Color(1.0, 0.812, 0.439)    # #ffcf70
const COL_AMBER_PART_LIGHT := Color(0.788, 0.463, 0.078)
const COL_RED_PART := Color(1.0, 0.392, 0.361)      # #ff645c

var _theme := "dark"
var _manager: Node = null
var _time := 0.0
var _batch_count := 26
var _focus_index := -1

var _station_roots: Array = []      # per station: {group, spinner, glow_mat, bar_idx}
var _spinner_mms: Array = []        # MultiMeshInstance3D spinners (1 per station)
var _halo_mm: MultiMeshInstance3D = null
var _bar_mm: MultiMeshInstance3D = null
var _roller_mm: MultiMeshInstance3D = null
var _roller_base_x: Array = []
var _particle_mm: MultiMeshInstance3D = null
var _particle_mat: StandardMaterial3D = null
var _belt: MeshInstance3D = null
var _floor: Node3D = null


func setup(params: Dictionary) -> void:
	_manager = params.get("manager")
	_theme = str(params.get("theme", "dark"))


func _ready() -> void:
	name = "PipelineLabScene"
	LabStudioKit.build_study_lights(self, _theme)
	_build_belts()
	_build_stations()
	_build_particles()
	_floor = LabStudioKit.build_stage_floor(24.0, -0.15, _theme)
	add_child(_floor)


## Conveyor chassis + luminous side rails + 18 spinning rollers + gantry legs.
func _build_belts() -> void:
	var light := _theme == "light"
	var belt := MeshInstance3D.new()
	var belt_mesh := BoxMesh.new()
	belt_mesh.size = Vector3(17.8, 0.18, 1.38)
	belt.mesh = belt_mesh
	belt.position = Vector3(0.0, 0.56, 0.0)
	belt.material_override = LabStudioKit.paint("rubber", COL_BELT_LIGHT if light else COL_BELT_DARK)
	add_child(belt)
	_belt = belt

	# Dual glowing rails merged into one mesh.
	var rail_st := SurfaceTool.new()
	rail_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	LabStudioKit.add_box(rail_st, Vector3(0.0, 0.67, 0.7), Vector3(17.7, 0.055, 0.08), COL_RAIL)
	LabStudioKit.add_box(rail_st, Vector3(0.0, 0.67, -0.7), Vector3(17.7, 0.055, 0.08), COL_RAIL)
	rail_st.generate_normals()
	var rails := MeshInstance3D.new()
	rails.mesh = rail_st.commit()
	rails.material_override = LabStudioKit.glow_material(Color.WHITE, 1.2, false, true)
	add_child(rails)

	# Rollers: 1-instance MultiMesh, axis along Z (Godot cylinder axis Y → X-90°).
	var roller_mesh := CylinderMesh.new()
	roller_mesh.top_radius = 0.13
	roller_mesh.bottom_radius = 0.13
	roller_mesh.height = 1.18
	roller_mesh.radial_segments = 12
	var roller_mm := MultiMesh.new()
	roller_mm.transform_format = MultiMesh.TRANSFORM_3D
	roller_mm.mesh = roller_mesh
	roller_mm.instance_count = 18
	var base_rot := Basis(Vector3.RIGHT, PI * 0.5)
	for i in range(18):
		var rx := -8.2 + (float(i) * 16.4) / 17.0
		_roller_base_x.append(rx)
		roller_mm.set_instance_transform(i, Transform3D(base_rot, Vector3(rx, 0.34, 0.0)))
	_roller_mm = MultiMeshInstance3D.new()
	_roller_mm.multimesh = roller_mm
	_roller_mm.material_override = LabStudioKit.paint("metal", COL_DARK_METAL)
	add_child(_roller_mm)

	# Gantry legs: 6-instance MultiMesh.
	var leg_mesh := BoxMesh.new()
	leg_mesh.size = Vector3(0.24, 0.52, 1.12)
	var leg_mm := MultiMesh.new()
	leg_mm.transform_format = MultiMesh.TRANSFORM_3D
	leg_mm.mesh = leg_mesh
	leg_mm.instance_count = 6
	for i in range(6):
		leg_mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, Vector3(-7.5 + float(i) * 3.0, 0.24, 0.0)))
	var legs := MultiMeshInstance3D.new()
	legs.multimesh = leg_mm
	legs.material_override = LabStudioKit.paint("metal", COL_LEG)
	add_child(legs)


## Five stations: podium ring, structure/energy/spinner merged meshes, halo,
## status bar, label (PipelineScene.buildStations + buildStationSculpture).
func _build_stations() -> void:
	# Podiums merged into one mesh (5 truncated cones).
	var podium_st := SurfaceTool.new()
	podium_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for station_v in LabMath.PIPELINE_STATIONS:
		var station: Dictionary = station_v as Dictionary
		LabStudioKit.add_cylinder(podium_st, Vector3(float(station["x"]), 0.22, 0.0), 1.65, 1.38, 0.42, 28, Color.WHITE)
	podium_st.generate_normals()
	var podiums := MeshInstance3D.new()
	podiums.mesh = podium_st.commit()
	podiums.material_override = LabStudioKit.paint("stone", Color(0.149, 0.184, 0.231))
	add_child(podiums)

	# Halo rings (flat torus MultiMesh) + status bars (MultiMesh).
	var halo_mesh := TorusMesh.new()
	halo_mesh.inner_radius = 1.188
	halo_mesh.outer_radius = 1.252
	halo_mesh.rings = 6
	halo_mesh.ring_segments = 44
	var halo_mm := MultiMesh.new()
	halo_mm.transform_format = MultiMesh.TRANSFORM_3D
	halo_mm.use_colors = true
	halo_mm.mesh = halo_mesh
	halo_mm.instance_count = 5
	var bar_mesh := BoxMesh.new()
	bar_mesh.size = Vector3(1.25, 0.07, 0.1)
	var bar_mm := MultiMesh.new()
	bar_mm.transform_format = MultiMesh.TRANSFORM_3D
	bar_mm.use_colors = true
	bar_mm.mesh = bar_mesh
	bar_mm.instance_count = 5

	for index in range(LabMath.PIPELINE_STATIONS.size()):
		var station_v2: Variant = LabMath.PIPELINE_STATIONS[index]
		var station: Dictionary = station_v2 as Dictionary
		var sx := float(station["x"])
		var accent := Color.html(str(station["color"]))

		var group := Node3D.new()
		group.name = "Station_%d" % index
		group.position = Vector3(sx, 0.0, 0.0)
		add_child(group)

		var meshes := _build_station_meshes(index, accent)
		group.add_child(meshes["structure"])
		group.add_child(meshes["energy"])
		var spinner: Node3D = meshes["spinner"]
		group.add_child(spinner)
		_spinner_mms.append(spinner)

		halo_mm.set_instance_transform(index, Transform3D(Basis.IDENTITY, Vector3(sx, BASE_Y - 0.9, 0.0)))
		halo_mm.set_instance_color(index, accent * 0.46)
		bar_mm.set_instance_transform(index, Transform3D(Basis.IDENTITY, Vector3(sx, 0.32, 1.56)))
		bar_mm.set_instance_color(index, Color(accent.r, accent.g, accent.b, 0.3))

		var label := LabStudioKit.make_label(str(station["name"]), accent, 36)
		label.position = Vector3(sx, BASE_Y + 1.95, 0.0)
		add_child(label)

	_station_roots = []  # kept for API symmetry (groups are direct children)
	_halo_mm = MultiMeshInstance3D.new()
	_halo_mm.multimesh = halo_mm
	_halo_mm.material_override = LabStudioKit.glow_material(Color.WHITE, 0.46, true, true)
	add_child(_halo_mm)
	_bar_mm = MultiMeshInstance3D.new()
	_bar_mm.multimesh = bar_mm
	_bar_mm.material_override = LabStudioKit.glow_material(Color.WHITE, 1.0, true, true)
	add_child(_bar_mm)


## Per-station merged meshes: structure (metal/stone), energy (glow+glass,
## vertex-colored), spinner (animated glow parts on a per-station material).
func _build_station_meshes(index: int, accent: Color) -> Dictionary:
	var struct_st := SurfaceTool.new()
	struct_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var energy_st := SurfaceTool.new()
	energy_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var spin_st := SurfaceTool.new()
	spin_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var metal := Color(0.459, 0.573, 0.616)
	var glass_col := Color(0.722, 0.847, 0.941)

	match index:
		0: # 数据舱 — silo with caps + glass vessel + 6 batch cubes (spinner)
			LabStudioKit.add_cylinder(struct_st, Vector3(0.0, BASE_Y + 0.84, 0.0), 0.88, 0.82, 0.18, 20, metal)
			LabStudioKit.add_cylinder(struct_st, Vector3(0.0, BASE_Y - 0.84, 0.0), 0.94, 0.88, 0.22, 20, metal)
			LabStudioKit.add_cylinder(energy_st, Vector3(0.0, BASE_Y, 0.0), 0.76, 0.76, 1.5, 20, glass_col)
			for i in range(6):
				var a := TAU * float(i) / 6.0
				var cube_pos := Vector3(cos(a) * 0.34, BASE_Y + (float(i % 3) - 1.0) * 0.38, sin(a) * 0.34)
				LabStudioKit.add_box(spin_st, cube_pos, Vector3(0.28, 0.28, 0.28), accent)
		1: # 特征车间 — 3-tier filtration rings + octahedron spindle (spinner)
			for tier in range(-1, 2):
				LabStudioKit.add_torus(struct_st, Vector3(0.0, BASE_Y + float(tier) * 0.46, 0.0), 0.82 - absf(float(tier)) * 0.12, 0.075, 8, 28, metal, true)
			# Spindle: stretched octahedron approximated by two cones.
			LabStudioKit.add_cylinder(spin_st, Vector3(0.0, BASE_Y - 0.43, 0.0), 0.0, 0.48, 0.86, 8, accent)
			LabStudioKit.add_cylinder(spin_st, Vector3(0.0, BASE_Y + 0.43, 0.0), 0.48, 0.0, 0.86, 8, accent)
		2: # 损失台 — dual-column comparator arch + delta prism (spinner) + caliper
			LabStudioKit.add_box(struct_st, Vector3(0.0, BASE_Y - 0.78, 0.0), Vector3(1.75, 0.16, 0.5), metal)
			LabStudioKit.add_box(struct_st, Vector3(-0.46, BASE_Y - 0.08, 0.0), Vector3(0.36, 1.25, 0.36), metal)
			LabStudioKit.add_box(struct_st, Vector3(0.46, BASE_Y - 0.34, 0.0), Vector3(0.36, 0.72, 0.36), metal)
			LabStudioKit.add_cylinder(spin_st, Vector3(0.0, BASE_Y + 0.48, 0.0), 0.36, 0.0, 0.85, 6, accent)
			LabStudioKit.add_box(energy_st, Vector3(0.0, BASE_Y + 0.06, 0.0), Vector3(1.05, 0.05, 0.08), accent)
		3: # 反传回廊 — crimson induction torus + inner coil (spinner) + 4 clamps
			LabStudioKit.add_torus(energy_st, Vector3(0.0, BASE_Y, 0.0), 0.84, 0.2, 12, 36, accent, false)
			LabStudioKit.add_torus(spin_st, Vector3(0.0, BASE_Y, 0.0), 0.52, 0.055, 8, 28, metal, false)
			for i in range(4):
				var a := TAU * float(i) / 4.0
				var clamp_pos := Vector3(0.0, BASE_Y + sin(a) * 0.84, cos(a) * 0.84)
				LabStudioKit.add_box(struct_st, clamp_pos, Vector3(0.55, 0.26, 0.18), metal)
		_: # 更新站 — golden weight crystal (spinner) inside twin gimbals
			LabStudioKit.add_sphere(spin_st, Vector3(0.0, BASE_Y, 0.0), 0.58, 6, 8, accent)
			LabStudioKit.add_torus(spin_st, Vector3(0.0, BASE_Y, 0.0), 0.92, 0.06, 8, 32, metal, true)
			LabStudioKit.add_torus(struct_st, Vector3(0.0, BASE_Y, 0.0), 1.08, 0.05, 8, 32, metal, false)

	var structure := MeshInstance3D.new()
	struct_st.generate_normals()
	structure.mesh = struct_st.commit()
	structure.material_override = LabStudioKit.paint("metal", metal)

	var energy := MeshInstance3D.new()
	energy_st.generate_normals()
	energy.mesh = energy_st.commit()
	energy.material_override = LabStudioKit.glow_material(Color.WHITE, 0.8, false, true)

	var glow_mat := LabStudioKit.glow_material(accent, 0.42, false, false)
	var spinner := MeshInstance3D.new()
	spin_st.generate_normals()
	spinner.mesh = spin_st.commit()
	spinner.material_override = glow_mat

	# Ground aura ring under each sculpture.
	var aura := MeshInstance3D.new()
	var aura_mesh := TorusMesh.new()
	aura_mesh.inner_radius = 1.55
	aura_mesh.outer_radius = 1.95
	aura_mesh.rings = 2
	aura_mesh.ring_segments = 44
	aura.mesh = aura_mesh
	aura.position = Vector3(0.0, 0.04, 0.0)
	aura.material_override = LabStudioKit.glow_material(accent, 0.38, true, false)
	structure.add_child(aura)

	return {"structure": structure, "energy": energy, "spinner": spinner, "glow_mat": glow_mat}


## Batch-sample glow stream (PipelineScene.buildParticles + updateParticles).
func _build_particles() -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	var orb := SphereMesh.new()
	orb.radius = 0.26
	orb.height = 0.52
	orb.radial_segments = 8
	orb.rings = 6
	mm.mesh = orb
	mm.instance_count = 64
	_particle_mat = LabStudioKit.glow_material(Color.WHITE, 0.0, true, true)
	_particle_mm = MultiMeshInstance3D.new()
	_particle_mm.multimesh = mm
	_particle_mm.material_override = _particle_mat
	add_child(_particle_mm)


func set_batch_size(batch: int) -> void:
	_batch_count = LabMath.pipeline_batch_clamp(batch)


# ==============================================================================
# Frame animation (PipelineScene.update) — envelopes from LabMath.
# ==============================================================================

func update(_dt: float, t: float) -> void:
	_time = t
	_update_stations(t)
	_update_particles(t)
	_update_machinery(t)


func _update_stations(t: float) -> void:
	var spin := t * 0.75
	var backward_phase := 1.0 if LabMath.pipeline_is_backward_phase(t) else 0.0
	for index in range(LabMath.PIPELINE_STATIONS.size()):
		var glow := LabMath.pipeline_station_glow(index, t)
		var focused := _focus_index == index
		var pulse := 0.78 + 0.22 * sin(t * 2.2 + float(index))
		var intensity := (0.35 + glow * 0.85 * pulse + backward_phase * 0.25) \
			* (1.55 if focused else 1.0) \
			* (1.0 if (_focus_index == -1 or focused) else 0.45)
		var accent := Color.html(str((LabMath.PIPELINE_STATIONS[index] as Dictionary)["color"]))
		var spinner_mesh: MeshInstance3D = _spinner_mms[index] if index < _spinner_mms.size() else null
		if spinner_mesh != null and spinner_mesh.material_override is StandardMaterial3D:
			var mat := spinner_mesh.material_override as StandardMaterial3D
			mat.albedo_color = Color(accent.r * intensity, accent.g * intensity, accent.b * intensity, clampf(intensity, 0.1, 1.0))
		if spinner_mesh != null:
			var dir_sign := -1.1 if (index % 2) == 1 else 1.3
			spinner_mesh.rotation = Vector3(sin(t * 0.9 + float(index)) * 0.22, spin * dir_sign, 0.0)
		var scale := 1.12 if focused else 0.94 + 0.08 * glow
		if index < _spinner_mms.size():
			var group_node: Node = (_spinner_mms[index] as Node).get_parent()
			if group_node != null:
				group_node.scale = Vector3.ONE * scale
		# station/sx 提升到两个 if 块之外（halo 块也要用 sx，原作用域泄漏）
		var station: Dictionary = LabMath.PIPELINE_STATIONS[index] as Dictionary
		var sx := float(station["x"])
		# Status bar fill.
		if _bar_mm != null:
			var bar_mesh := _bar_mm.multimesh
			var fill := 0.4 + 0.6 * clampf(glow, 0.0, 1.0)
			bar_mesh.set_instance_transform(index, Transform3D(Basis.IDENTITY.scaled_local(Vector3(fill, 1.0, 1.0)), Vector3(sx, 0.32, 1.56)))
			bar_mesh.set_instance_color(index, Color(accent.r, accent.g, accent.b, 0.2 + 0.75 * clampf(glow, 0.0, 1.0)))
		# Halo counter-rotation.
		if _halo_mm != null:
			var halo_mesh := _halo_mm.multimesh
			var halo_sign := -1.0 if (index % 2) == 1 else 1.0
			halo_mesh.set_instance_transform(index, Transform3D(Basis(Vector3.UP, spin * halo_sign), Vector3(sx, BASE_Y - 0.9, 0.0)))


func _update_particles(t: float) -> void:
	if _particle_mm == null:
		return
	var phases := LabMath.pipeline_particle_phases(t)
	var forward := float(phases["forward"])
	var backward := float(phases["backward"])
	var active := float(phases["active"])
	var idle := LabMath._smoothstep_range(1.2, 2.4, t) * (1.0 - active)
	var opacity := maxf(active * 0.96, idle * 0.55)
	var light := _theme == "light"
	var color: Color = COL_RED_PART if backward > forward else (COL_AMBER_PART_LIGHT if light else COL_AMBER_PART)
	_particle_mat.albedo_color = Color(color.r * opacity, color.g * opacity, color.b * opacity, clampf(opacity, 0.0, 1.0))
	var mm := _particle_mm.multimesh
	var count := _batch_count
	mm.instance_count = count
	var speed := LabMath.pipeline_flow_speed(active)
	var going_back := backward > 0.5
	for i in range(count):
		var offset := float(i) / float(count)
		var progress := fposmod(t * speed + offset, 1.0)
		var x := 8.2 - progress * 16.4 if going_back else -8.2 + progress * 16.4
		var y := 0.86 + sin(t * 2.4 + float(i)) * 0.06
		var z := sin(float(i) * 1.7) * 0.28
		mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, Vector3(x, y, z)))
		mm.set_instance_color(i, color)


func _update_machinery(t: float) -> void:
	if _roller_mm == null:
		return
	var backward := 1.0 if LabMath.pipeline_is_backward_phase(t) else -1.0
	var angle := t * 2.2 * backward
	var roll_rot := Basis(Vector3(0.0, 0.0, 1.0), angle) * Basis(Vector3.RIGHT, PI * 0.5)
	var mm := _roller_mm.multimesh
	for i in range(_roller_base_x.size()):
		mm.set_instance_transform(i, Transform3D(roll_rot, Vector3(float(_roller_base_x[i]), 0.34, 0.0)))


# ==============================================================================
# Picking (screen-space nearest station within radius)
# ==============================================================================

func handle_press(_local_pos: Vector2) -> bool:
	return false


func handle_pick(local_pos: Vector2) -> void:
	var cam := get_viewport().get_camera_3d() if get_viewport() != null else null
	if cam == null:
		return
	var best := -1
	var best_dist := 90.0
	for index in range(LabMath.PIPELINE_STATIONS.size()):
		var station: Dictionary = LabMath.PIPELINE_STATIONS[index] as Dictionary
		var pos := Vector3(float(station["x"]), BASE_Y, 0.0)
		if cam.is_position_behind(pos):
			continue
		var sp := cam.unproject_position(pos)
		var d := sp.distance_to(local_pos)
		if d < best_dist:
			best_dist = d
			best = index
	if best < 0:
		if _focus_index != -1:
			_focus_index = -1
			focus_changed.emit({})
		return
	_focus_index = best
	var station: Dictionary = LabMath.PIPELINE_STATIONS[best] as Dictionary
	focus_changed.emit({"label": str(station["name"]), "detail": str(station["detail"])})


# ==============================================================================
# Theme & lifecycle
# ==============================================================================

func apply_theme(theme: String) -> void:
	_theme = theme
	var light := theme == "light"
	if _belt != null:
		_belt.material_override = LabStudioKit.paint("rubber", COL_BELT_LIGHT if light else COL_BELT_DARK)
	if _floor != null:
		_floor.queue_free()
		_floor = LabStudioKit.build_stage_floor(24.0, -0.15, theme)
		add_child(_floor)
	if _manager != null and _manager.has_method("set_backdrop"):
		if light:
			_manager.call("set_backdrop", Color.html("#e9ecf0"), 46.0, 120.0)
		else:
			_manager.call("set_backdrop", Color.html("#0b0e14"), 34.0, 96.0)


func dispose() -> void:
	_focus_index = -1
	_manager = null