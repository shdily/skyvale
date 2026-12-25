class_name LabLossTerrainScene
extends Node3D
## Loss-terrain lab scene — 1:1 port of
## src/scene3d/scenes/lossTerrain/LossTerrainScene.ts (+ terrain.ts + simulation.ts):
## analytic teaching surface, the SGD "little car" that rolls downhill along a
## scripted optimizer run, gradient wind-field overlay, multi-learning-rate
## ghost balls, goal flag at the valley minimum, car drag-and-drop restart.
##
## All surface math (heights, central-difference gradients, integrators,
## optimizer traces) lives in LabMath / ChapterSimulations — this file only
## builds geometry & animates. Draw-call budget ≈ 21.

signal focus_changed(info: Dictionary)
signal car_dropped(point: Vector2)
signal drag_updated(info: Dictionary)

const WORLD_SIZE := 22.0
const PARAM_RANGE := LabMath.TERRAIN_RANGE
const COORD_SCALE := WORLD_SIZE / (PARAM_RANGE * 2.0)
const HEIGHT_SCALE := LabMath.TERRAIN_HEIGHT_SCALE
const TERRAIN_GRID := 120

# LossTerrainScene.ts COLORS — graphite bowl, amber reserved for flag/path/lowest contour
const COL_LOW := Color(0.106, 0.247, 0.290)   # #1b3f4a
const COL_MID := Color(0.169, 0.227, 0.263)   # #2b3a43
const COL_HIGH := Color(0.357, 0.318, 0.278)  # #5b5147
const COL_ACCENT := Color(0.910, 0.639, 0.239)   # #e8a33d
const COL_ACCENT_LIGHT := Color(0.663, 0.400, 0.059)  # #a9660f
const COL_RIM := Color(0.118, 0.141, 0.173)   # #1e242c
const COL_GHOST_PALETTE: Array = [
	Color(0.173, 0.831, 0.878),  # #2cd4e0
	Color(0.655, 0.545, 0.980),  # #a78bfa
	Color(0.357, 0.549, 1.000),  # #5b8cff
]
const GHOST_MAX_TRAIL := 320

var _theme := "dark"
var _manager: Node = null
var _reduce_motion := false
var _elapsed := 0.0

var _profile_kind := "bowl"
var _profile: Dictionary = {}
var _terrain_mesh: MeshInstance3D = null
var _flag_node: Node3D = null
var _flag_glow: MeshInstance3D = null
var _car: Node3D = null
var _car_body_mat: StandardMaterial3D = null
var _halo: MeshInstance3D = null
var _halo_mat: StandardMaterial3D = null
var _trail_lines: MeshInstance3D = null
var _trail_points_mm: MultiMeshInstance3D = null
var _field_lines: MeshInstance3D = null
var _field_visible := false
var _ghost_group: Node3D = null
var _ghost_lrs: Array = []
var _ghost_timer := 0.0
var _ghosts: Array = []
var _dust_mm: MultiMeshInstance3D = null
var _dust_positions: PackedFloat32Array = PackedFloat32Array()
var _floor: Node3D = null

var _samples: Array = []
var _current_step := -1.0
var _seg_visible_at: Array = []
var _point_visible_at: Array = []
var _trail_segments: PackedVector3Array = PackedVector3Array()
var _trail_point_positions: PackedVector3Array = PackedVector3Array()
var _last_seg_count := -1
var _at_minimum := false
var _flag_glow_value := 0.0
var _focused := false
var _dragging := false
var _drag_point := Vector2.ZERO
var _has_drag_point := false


func setup(params: Dictionary) -> void:
	_manager = params.get("manager")
	_theme = str(params.get("theme", "dark"))
	_reduce_motion = bool(params.get("reduce_motion", false))


func _ready() -> void:
	name = "LossTerrainLabScene"
	_build_stage()
	_build_car()
	set_terrain("bowl")
	_ghost_group = Node3D.new()
	_ghost_group.name = "GhostBalls"
	add_child(_ghost_group)


## Lights + plinth + stage floor + ambient dust (LossTerrainScene.buildStage).
func _build_stage() -> void:
	var light := _theme == "light"
	LabStudioKit.build_study_lights(self, _theme)

	var plinth := MeshInstance3D.new()
	var plinth_mesh := BoxMesh.new()
	plinth_mesh.size = Vector3(WORLD_SIZE + 1.35, 0.64, WORLD_SIZE + 1.35)
	plinth.mesh = plinth_mesh
	plinth.position = Vector3(0.0, -0.34, 0.0)
	plinth.material_override = LabStudioKit.paint("stone", Color(0.871, 0.875, 0.847) if light else Color(0.102, 0.133, 0.173))
	add_child(plinth)

	_floor = LabStudioKit.build_stage_floor(28.0, -0.68, _theme)
	add_child(_floor)

	# Slow ambient dust: 64 soft orbs rising (MultiMesh, 1 DC).
	var dust_mesh := SphereMesh.new()
	dust_mesh.radius = 0.07
	dust_mesh.height = 0.14
	dust_mesh.radial_segments = 6
	dust_mesh.rings = 4
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = dust_mesh
	mm.instance_count = 64
	var rand := LabMath.seeded_sequence(20261222, 64 * 3)
	_dust_positions = PackedFloat32Array()
	_dust_positions.resize(64 * 3)
	for i in range(64):
		_dust_positions[i * 3] = (rand[i * 3] - 0.5) * 20.0
		_dust_positions[i * 3 + 1] = rand[i * 3 + 1] * 6.4 + 0.2
		_dust_positions[i * 3 + 2] = (rand[i * 3 + 2] - 0.5) * 20.0
		mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, Vector3(_dust_positions[i * 3], _dust_positions[i * 3 + 1], _dust_positions[i * 3 + 2])))
		var dust_col := Color(0.486, 0.522, 0.498) if light else Color(0.624, 0.690, 0.753)
		mm.set_instance_color(i, Color(dust_col.r, dust_col.g, dust_col.b, 0.42))
	_dust_mm = MultiMeshInstance3D.new()
	_dust_mm.multimesh = mm
	_dust_mm.material_override = LabStudioKit.glow_material(Color.WHITE, 0.45, true, true)
	add_child(_dust_mm)


## Stylised downhill car: merged body, wheel MultiMesh, glow parts, halo,
## contact shadow (LossTerrainScene.buildCar, simplified to 5 DC).
func _build_car() -> void:
	_car = Node3D.new()
	_car.name = "LossCar"
	add_child(_car)

	# Body + cabin merged (enamel).
	var body_st := SurfaceTool.new()
	body_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	LabStudioKit.add_box(body_st, Vector3(0.0, 0.3, 0.0), Vector3(0.64, 0.26, 0.96), Color(0.945, 0.922, 0.859))
	LabStudioKit.add_box(body_st, Vector3(0.0, 0.5, -0.1), Vector3(0.48, 0.22, 0.44), Color(0.169, 0.196, 0.227))
	body_st.generate_normals()
	var body := MeshInstance3D.new()
	body.mesh = body_st.commit()
	body.material_override = LabStudioKit.paint("enamel", Color.WHITE)
	_car.add_child(body)

	# Wheels: 4-instance MultiMesh (cylinder axis along X).
	var wheel_mesh := CylinderMesh.new()
	wheel_mesh.top_radius = 0.145
	wheel_mesh.bottom_radius = 0.145
	wheel_mesh.height = 0.1
	wheel_mesh.radial_segments = 14
	var wheel_mm := MultiMesh.new()
	wheel_mm.transform_format = MultiMesh.TRANSFORM_3D
	wheel_mm.mesh = wheel_mesh
	wheel_mm.instance_count = 4
	var wheel_rot := Basis(Vector3.RIGHT, PI * 0.5)
	var wheel_spots: Array = [Vector3(-0.33, 0.15, 0.3), Vector3(0.33, 0.15, 0.3), Vector3(-0.33, 0.15, -0.32), Vector3(0.33, 0.15, -0.32)]
	for i in range(4):
		wheel_mm.set_instance_transform(i, Transform3D(wheel_rot, wheel_spots[i]))
	var wheels := MultiMeshInstance3D.new()
	wheels.multimesh = wheel_mm
	wheels.material_override = LabStudioKit.paint("rubber", Color(0.114, 0.133, 0.157))
	_car.add_child(wheels)

	# Glow parts: lamps + visor + antenna tip merged (unshaded vertex color).
	var glow_st := SurfaceTool.new()
	glow_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var lamp_col := Color(0.949, 0.718, 0.357)
	LabStudioKit.add_sphere(glow_st, Vector3(-0.24, 0.29, 0.485), 0.045, 6, 8, lamp_col)
	LabStudioKit.add_sphere(glow_st, Vector3(0.24, 0.29, 0.485), 0.045, 6, 8, lamp_col)
	LabStudioKit.add_box(glow_st, Vector3(0.0, 0.27, 0.482), Vector3(0.34, 0.055, 0.02), lamp_col)
	LabStudioKit.add_sphere(glow_st, Vector3(-0.2, 0.79, -0.42), 0.035, 6, 8, lamp_col)
	glow_st.generate_normals()
	var glow_parts := MeshInstance3D.new()
	glow_parts.mesh = glow_st.commit()
	glow_parts.material_override = LabStudioKit.glow_material(Color.WHITE, 0.7, false, true)
	_car.add_child(glow_parts)

	# Halo ring (flat torus) + contact shadow disc.
	_halo_mat = StandardMaterial3D.new()
	_halo_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_halo_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_halo_mat.albedo_color = Color(COL_ACCENT.r, COL_ACCENT.g, COL_ACCENT.b, 0.3)
	_halo_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	_halo_mat.disable_fog = true
	_halo = MeshInstance3D.new()
	var halo_mesh := TorusMesh.new()
	halo_mesh.inner_radius = 0.56
	halo_mesh.outer_radius = 0.64
	halo_mesh.rings = 2
	halo_mesh.ring_segments = 48
	_halo.mesh = halo_mesh
	_halo.position = Vector3(0.0, 0.03, 0.0)
	_halo.material_override = _halo_mat
	_car.add_child(_halo)

	var shadow := MeshInstance3D.new()
	var shadow_mesh := CylinderMesh.new()
	shadow_mesh.top_radius = 0.78
	shadow_mesh.bottom_radius = 0.78
	shadow_mesh.height = 0.005
	shadow_mesh.radial_segments = 24
	shadow.mesh = shadow_mesh
	shadow.position = Vector3(0.0, 0.012, 0.0)
	var shadow_mat := StandardMaterial3D.new()
	shadow_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	shadow_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	shadow_mat.albedo_color = Color(0.02, 0.027, 0.039, 0.22)
	shadow_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	shadow_mat.disable_fog = true
	shadow.material_override = shadow_mat
	_car.add_child(shadow)

	_car.position = Vector3(0.0, 0.1, 0.0)
	_car.scale = Vector3.ONE * 2.0


# ==============================================================================
# Terrain surface (LossTerrainScene.setTerrain) — vertex-coloured heightfield.
# Deviation: the TS contour shader is baked into vertex colours (no new shader).
# ==============================================================================

func set_terrain(kind: String) -> void:
	var next_kind := "bowl" if not LabMath.TERRAIN_ORDER.has(kind) else kind
	if _terrain_mesh != null and _profile_kind == next_kind:
		return
	_profile_kind = next_kind
	_profile = LabMath.terrain_profile(next_kind)

	if _field_visible and _field_lines != null:
		_build_gradient_field()
	if not _ghosts.is_empty():
		_reset_ghosts()

	if _terrain_mesh != null:
		_terrain_mesh.queue_free()
		_terrain_mesh = null

	# Per-terrain colour normalisation (TS setTerrain heightMax/heightMin scan).
	var height_max := 1.0
	for i in range(49):
		for j in range(49):
			var px := -LabMath.TERRAIN_RANGE + (2.0 * LabMath.TERRAIN_RANGE * float(i)) / 48.0
			var py := -LabMath.TERRAIN_RANGE + (2.0 * LabMath.TERRAIN_RANGE * float(j)) / 48.0
			height_max = maxf(height_max, LabMath.terrain_height(next_kind, px, py))
	var height_min := minf(0.0, LabMath.terrain_height(next_kind, float((_profile["minimum"] as Vector2).x), float((_profile["minimum"] as Vector2).y)))

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rim_start := WORLD_SIZE * 0.5 - 0.75
	var rim_end := WORLD_SIZE * 0.5
	var grid := TERRAIN_GRID
	# Pre-compute the vertex grid (positions + heights + base colours).
	var verts: Array = []
	var cols: Array = []
	for i in range(grid + 1):
		for j in range(grid + 1):
			var wx := -WORLD_SIZE * 0.5 + WORLD_SIZE * float(i) / float(grid)
			var wz := -WORLD_SIZE * 0.5 + WORLD_SIZE * float(j) / float(grid)
			var px2 := wx / COORD_SCALE
			var py2 := wz / COORD_SCALE
			var height := LabMath.terrain_height(next_kind, px2, py2)
			var y := height * HEIGHT_SCALE
			var t := clampf((height - height_min) / maxf(0.0001, height_max - height_min), 0.0, 1.0)
			var color: Color
			if t < 0.5:
				color = COL_LOW.lerp(COL_MID, LabMath._smoothstep_range(0.0, 0.5, t))
			else:
				color = COL_MID.lerp(COL_HIGH, LabMath._smoothstep_range(0.5, 1.0, t))
			# A whisper of terracing, not hard contour bands.
			var shade := 1.0 - 0.009 * float(int(round(t * 22.0)) % 2)
			# Baked anti-aliased elevation contour (TS shader → vertex colour).
			var contour_coord := y * 1.65
			var contour_band := absf(fposmod(contour_coord, 1.0) - 0.5)
			var contour_line := LabMath._smoothstep_range(0.34, 0.48, contour_band)
			color *= (1.0 - contour_line * 0.18) * shade
			# Rim melt into the plinth.
			var rim_dist := maxf(absf(wx), absf(wz))
			if rim_dist > rim_start:
				var rim := LabMath._smoothstep_range(rim_start, rim_end, rim_dist)
				y = y * (1.0 - rim) + -0.42 * rim
				color = color.lerp(COL_RIM, rim)
			verts.append(Vector3(wx, y, wz))
			cols.append(color)

	for i in range(grid):
		for j in range(grid):
			var i00 := i * (grid + 1) + j
			var i10 := (i + 1) * (grid + 1) + j
			var i01 := i * (grid + 1) + j + 1
			var i11 := (i + 1) * (grid + 1) + j + 1
			for idx in [i00, i10, i11, i00, i11, i01]:
				st.set_color(cols[idx])
				st.add_vertex(verts[idx])
	st.generate_normals()

	# Slope shading pass: steep walls darken (TS setTerrain tail). Recompute
	# per-vertex colours using the generated normals.
	var mesh := st.commit()
	var arrays := mesh.surface_get_arrays(0)
	var v_arrays: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var n_arrays: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var c_arrays: PackedColorArray = arrays[Mesh.ARRAY_COLOR]
	for vi in range(v_arrays.size()):
		var up := clampf(n_arrays[vi].y, 0.0, 1.0)
		var slope_shade := 0.78 + 0.22 * up
		var c: Color = c_arrays[vi]
		c_arrays[vi] = Color(c.r * slope_shade, c.g * slope_shade, c.b * slope_shade, 1.0)
	arrays[Mesh.ARRAY_COLOR] = c_arrays
	mesh.surface_update(0, arrays, Mesh.ARRAY_COLOR)

	var mat := PainterlyMaterialFactory.create_solid_material(Color.WHITE, 0.04, true, 0.14)
	mat.set_shader_parameter("use_vertex_color", true)
	_terrain_mesh = MeshInstance3D.new()
	_terrain_mesh.name = "TerrainSurface"
	_terrain_mesh.mesh = mesh
	_terrain_mesh.material_override = mat
	add_child(_terrain_mesh)

	_build_flag()


## Goal flag at the valley minimum (LossTerrainScene.buildFlag): merged metal
## assembly + additive glow disc.
func _build_flag() -> void:
	if _flag_node != null:
		_flag_node.queue_free()
		_flag_node = null
	var min_point := _profile["minimum"] as Vector2
	var height := LabMath.terrain_height(_profile_kind, min_point.x, min_point.y)
	var group := Node3D.new()
	group.name = "GoalFlag"
	group.position = Vector3(min_point.x * COORD_SCALE, height * HEIGHT_SCALE, min_point.y * COORD_SCALE)
	add_child(group)
	_flag_node = group

	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	LabStudioKit.add_cylinder(st, Vector3(0.0, 0.04, 0.0), 0.38, 0.32, 0.08, 20, Color(0.224, 0.259, 0.306))
	LabStudioKit.add_cylinder(st, Vector3(0.0, 0.98, 0.0), 0.032, 0.024, 1.95, 10, Color(0.918, 0.886, 0.816))
	LabStudioKit.add_sphere(st, Vector3(0.0, 1.98, 0.0), 0.06, 8, 10, Color(1.0, 0.878, 0.62))
	# Cloth pennant (double-sided triangle).
	st.set_color(Color(0.918, 0.886, 0.816))
	st.add_vertex(Vector3(0.0, 1.86, 0.0))
	st.set_color(Color(0.918, 0.886, 0.816))
	st.add_vertex(Vector3(0.82, 1.68, 0.0))
	st.set_color(Color(0.918, 0.886, 0.816))
	st.add_vertex(Vector3(0.0, 1.46, 0.0))
	st.generate_normals()
	var assembly := MeshInstance3D.new()
	assembly.mesh = st.commit()
	assembly.material_override = LabStudioKit.paint("metal", Color.WHITE)
	group.add_child(assembly)

	# Amber glow pool under the flag (opacity/scale driven by flag glow).
	var glow_mat := StandardMaterial3D.new()
	glow_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	glow_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glow_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	glow_mat.albedo_color = Color(0.902, 0.635, 0.235, 0.16)
	glow_mat.albedo_texture = LabStudioKit.get_glow_orb_texture()
	glow_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	glow_mat.disable_fog = true
	_flag_glow = MeshInstance3D.new()
	var glow_mesh := QuadMesh.new()
	glow_mesh.size = Vector2(1.24, 1.24)
	_flag_glow.mesh = glow_mesh
	_flag_glow.rotation_degrees = Vector3(-90.0, 0.0, 0.0)
	_flag_glow.position = Vector3(0.0, 0.025, 0.0)
	_flag_glow.material_override = glow_mat
	group.add_child(_flag_glow)
	group.scale = Vector3.ONE * 1.15


# ==============================================================================
# Optimizer trail (LossTerrainScene.buildTrail / setProgress visibility)
# ==============================================================================

func set_run(samples: Array) -> void:
	_samples = samples
	if not samples.is_empty():
		set_terrain(str((samples[0] as Dictionary).get("terrain", "bowl")))
	_build_trail()
	_current_step = -1.0
	_last_seg_count = -1


func _build_trail() -> void:
	if _trail_lines != null:
		_trail_lines.queue_free()
		_trail_lines = null
	if _trail_points_mm != null:
		_trail_points_mm.queue_free()
		_trail_points_mm = null

	# Segments with break detection: a scripted reset teleports the car and
	# connecting that jump would draw a fake straight line through the terrain.
	_trail_segments = PackedVector3Array()
	_trail_point_positions = PackedVector3Array()
	_seg_visible_at = []
	_point_visible_at = []
	var seg_count := 0
	var point_count := 0
	var prev := Vector3.INF
	for sample_v in _samples:
		var sample: Dictionary = sample_v as Dictionary
		var sx := float(sample["x"])
		var sy := float(sample["y"])
		var valid: bool = str(sample["terrain"]) == _profile_kind \
			and is_finite(float(sample["loss"])) \
			and str(sample["status"]) != "diverged" \
			and absf(sx) < LabMath.TERRAIN_RANGE * 1.35 \
			and absf(sy) < LabMath.TERRAIN_RANGE * 1.35
		if valid:
			var wx := sx * COORD_SCALE
			var wz := sy * COORD_SCALE
			var wy := LabMath.terrain_height(_profile_kind, sx, sy) * HEIGHT_SCALE + 0.12
			var point := Vector3(wx, wy, wz)
			_trail_point_positions.append(point)
			point_count += 1
			if prev != Vector3.INF and prev.distance_to(point) < 1.4:
				_trail_segments.append(prev)
				_trail_segments.append(point)
				seg_count += 1
			prev = point
		else:
			prev = Vector3.INF
		_point_visible_at.append(point_count)
		_seg_visible_at.append(seg_count)

	var trail_mat := LabStudioKit.glow_material(_accent_color(), 0.92, true, true)
	_trail_lines = MeshInstance3D.new()
	_trail_lines.name = "OptimizerTrail"
	_trail_lines.mesh = LabStudioKit.build_line_mesh(PackedVector3Array())
	_trail_lines.material_override = trail_mat
	add_child(_trail_lines)

	var point_mesh := SphereMesh.new()
	point_mesh.radius = 0.08
	point_mesh.height = 0.16
	point_mesh.radial_segments = 6
	point_mesh.rings = 4
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = point_mesh
	mm.instance_count = 0
	_trail_points_mm = MultiMeshInstance3D.new()
	_trail_points_mm.name = "TrailPoints"
	_trail_points_mm.multimesh = mm
	var accent := _accent_color()
	_trail_points_mm.material_override = LabStudioKit.glow_material(accent, 0.55, true, true)
	add_child(_trail_points_mm)


func _accent_color() -> Color:
	return COL_ACCENT_LIGHT if _theme == "light" else COL_ACCENT


# ==============================================================================
# Gradient wind field (LossTerrainScene.setGradientField / buildGradientField)
# ==============================================================================

func set_gradient_field(visible: bool) -> void:
	_field_visible = visible
	if _field_lines != null:
		_field_lines.visible = visible
	if visible and (_field_lines == null or _field_lines.mesh == null or (_field_lines.mesh as ArrayMesh).surface_get_array_len(0) == 0):
		_build_gradient_field()


func _build_gradient_field() -> void:
	if _field_lines != null:
		_field_lines.queue_free()
		_field_lines = null
	var grid := 15
	var span := LabMath.TERRAIN_RANGE * 2.0
	var cell := span / float(grid)
	var pts := PackedVector3Array()
	var cols := PackedColorArray()
	var hot := Color(0.957, 0.725, 0.369)  # #f4b95e
	var cold := Color(0.357, 0.420, 0.478)  # #5b6b7a
	for iy in range(grid + 1):
		for ix in range(grid + 1):
			var px := -LabMath.TERRAIN_RANGE + float(ix) * cell
			var py := -LabMath.TERRAIN_RANGE + float(iy) * cell
			var g := LabMath.terrain_gradient(_profile_kind, px, py)
			var mag := g.length()
			if not is_finite(mag) or mag < 0.1:
				continue
			var strength := minf(1.0, mag / 2.6)
			var length := (0.22 + strength * 0.66) * COORD_SCALE * 0.34
			var ux := (-g.x / mag) * length
			var uy := (-g.y / mag) * length
			var x0 := px * COORD_SCALE
			var z0 := py * COORD_SCALE
			var y0 := LabMath.terrain_height(_profile_kind, px, py) * HEIGHT_SCALE + 0.05
			var nx := px + ux / COORD_SCALE
			var nz := py + uy / COORD_SCALE
			var x1 := nx * COORD_SCALE
			var z1 := nz * COORD_SCALE
			var y1 := LabMath.terrain_height(_profile_kind, nx, nz) * HEIGHT_SCALE + 0.05
			pts.append(Vector3(x0, y0, z0))
			pts.append(Vector3(x1, y1, z1))
			var c := cold.lerp(hot, 0.25 + strength * 0.75)
			cols.append(c)
			cols.append(c)
	if pts.is_empty():
		return
	_field_lines = MeshInstance3D.new()
	_field_lines.name = "GradientField"
	_field_lines.mesh = LabStudioKit.build_line_mesh(pts, cols)
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(1.0, 1.0, 1.0, 0.9)
	mat.vertex_color_use_as_albedo = true
	mat.disable_fog = true
	_field_lines.material_override = mat
	_field_lines.visible = _field_visible
	add_child(_field_lines)


# ==============================================================================
# Multi-learning-rate ghost balls (LossTerrainScene.setGhostLrs / stepGhosts)
# ==============================================================================

func set_ghost_lrs(lrs: Array) -> void:
	_ghost_lrs = lrs
	_rebuild_ghosts()


func _rebuild_ghosts() -> void:
	for ghost in _ghosts:
		var g: Dictionary = ghost
		if g["mesh"] != null:
			(g["mesh"] as MeshInstance3D).queue_free()
	_ghosts = []
	if _ghost_lrs.is_empty():
		return
	var ball_mesh := SphereMesh.new()
	ball_mesh.radius = 0.26
	ball_mesh.height = 0.52
	ball_mesh.radial_segments = 14
	ball_mesh.rings = 10
	for i in range(_ghost_lrs.size()):
		var palette_col: Color = COL_GHOST_PALETTE[i % COL_GHOST_PALETTE.size()]
		var mesh_inst := MeshInstance3D.new()
		mesh_inst.mesh = ball_mesh
		mesh_inst.material_override = LabStudioKit.glow_material(palette_col, 0.25, false, false)
		_ghost_group.add_child(mesh_inst)
		var trail_line := MeshInstance3D.new()
		trail_line.mesh = LabStudioKit.build_line_mesh(PackedVector3Array())
		var trail_mat := StandardMaterial3D.new()
		trail_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		trail_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		trail_mat.albedo_color = Color(palette_col.r, palette_col.g, palette_col.b, 0.55)
		trail_mat.disable_fog = true
		trail_line.material_override = trail_mat
		_ghost_group.add_child(trail_line)
		var start := _profile["start"] as Vector2
		_ghosts.append({
			"mesh": mesh_inst,
			"trail": trail_line,
			"trail_points": PackedVector3Array(),
			"lr": float(_ghost_lrs[i]),
			"x": start.x,
			"y": start.y,
			"done": false,
		})
	_ghost_timer = 0.0
	_place_ghosts(true)


func _reset_ghosts() -> void:
	var start := _profile["start"] as Vector2
	for ghost in _ghosts:
		var g: Dictionary = ghost
		g["x"] = start.x
		g["y"] = start.y
		g["done"] = false
		g["trail_points"] = PackedVector3Array()
		(g["trail"] as MeshInstance3D).mesh = LabStudioKit.build_line_mesh(PackedVector3Array())
	_ghost_timer = 0.0
	_place_ghosts(true)


func _place_ghosts(seed_trail: bool) -> void:
	for ghost in _ghosts:
		var g: Dictionary = ghost
		var gx := float(g["x"])
		var gy := float(g["y"])
		var wx := gx * COORD_SCALE
		var wz := gy * COORD_SCALE
		var wy := LabMath.terrain_height(_profile_kind, gx, gy) * HEIGHT_SCALE + 0.26
		(g["mesh"] as MeshInstance3D).position = Vector3(wx, wy, wz)
		if seed_trail:
			var pts: PackedVector3Array = g["trail_points"]
			pts.append(Vector3(wx, LabMath.terrain_height(_profile_kind, gx, gy) * HEIGHT_SCALE + 0.05, wz))
			(g["trail"] as MeshInstance3D).mesh = LabStudioKit.build_line_mesh(pts)


func _step_ghosts(dt: float) -> void:
	if _ghost_lrs.is_empty() or _ghosts.is_empty():
		return
	_ghost_timer += dt
	var interval := LabMath.OPT_GHOST_STEP_INTERVAL
	while _ghost_timer >= interval:
		_ghost_timer -= interval
		for ghost in _ghosts:
			var g: Dictionary = ghost
			if bool(g["done"]):
				continue
			var gx := float(g["x"])
			var gy := float(g["y"])
			var grad := LabMath.terrain_gradient(_profile_kind, gx, gy)
			var mag := grad.length()
			if not is_finite(mag) or mag < 0.08:
				g["done"] = true
				continue
			var lr := float(g["lr"])
			gx -= lr * grad.x
			gy -= lr * grad.y
			var limit := LabMath.TERRAIN_RANGE * 1.15
			if not is_finite(gx) or not is_finite(gy) or Vector2(gx, gy).length() > limit:
				gx = clampf(gx, -limit, limit)
				gy = clampf(gy, -limit, limit)
				g["done"] = true
			g["x"] = gx
			g["y"] = gy
			var wx := gx * COORD_SCALE
			var wz := gy * COORD_SCALE
			var wy := LabMath.terrain_height(_profile_kind, gx, gy) * HEIGHT_SCALE + 0.26
			(g["mesh"] as MeshInstance3D).position = Vector3(wx, wy, wz)
			var pts: PackedVector3Array = g["trail_points"]
			if pts.size() < GHOST_MAX_TRAIL:
				pts.append(Vector3(wx, LabMath.terrain_height(_profile_kind, gx, gy) * HEIGHT_SCALE + 0.05, wz))
				(g["trail"] as MeshInstance3D).mesh = LabStudioKit.build_line_mesh(pts)


# ==============================================================================
# Run playback (LossTerrainScene.setProgress) — car pose + trail visibility
# ==============================================================================

func set_progress(step: float) -> void:
	if _samples.is_empty():
		return
	var max_index := _samples.size() - 1
	var clamped := clampf(step, 0.0, float(max_index))
	if absf(clamped - _current_step) < 0.0001:
		return
	_current_step = clamped

	var i0 := int(floor(clamped))
	var i1 := mini(max_index, i0 + 1)
	var a: Dictionary = _samples[i0] as Dictionary
	var b: Dictionary = _samples[i1] as Dictionary

	# Storyboard terrain switch (bowl → canyon at t=50s) rebuilds surface+trail.
	if str(a["terrain"]) != _profile_kind:
		set_terrain(str(a["terrain"]))
		_build_trail()

	var ax := float(a["x"])
	var ay := float(a["y"])
	var bx := float(b["x"])
	var by := float(b["y"])
	var frac := clamped - float(i0)
	# A scripted reset teleports the car: snap instead of dragging across map.
	var teleport := Vector2(bx - ax, by - ay).length() > 2.0
	var mix := 1.0 if (teleport and frac >= 0.5) else (0.0 if teleport else frac)
	var status := str(a["status"]) if mix < 0.5 else str(b["status"])
	var px := ax + (bx - ax) * mix
	var py := ay + (by - ay) * mix

	var world_x := px * COORD_SCALE
	var world_z := py * COORD_SCALE
	var raw_height := LabMath.terrain_height(_profile_kind, px, py)
	var world_y := raw_height * HEIGHT_SCALE + 0.02 if is_finite(raw_height) else 0.02
	if status == "diverged":
		world_y = clampf(world_y, 3.4, 9.0)

	if _car != null:
		_car.position = Vector3(world_x, world_y, world_z)
		var dx := bx - ax
		var dz := by - ay
		var grad := LabMath.terrain_gradient(_profile_kind, px, py)
		var yaw: float
		if Vector2(dx, dz).length() > 1e-4:
			yaw = atan2(dx, dz)
		else:
			yaw = atan2(-grad.x, -grad.y)
		if status == "diverged":
			_car.rotation = Vector3(-0.4, yaw, 0.6)
		else:
			_car.rotation = Vector3(0.0, yaw, 0.0)
			# Sit on the slope: damped gradient tilt (TS setProgress tail).
			var slope_scale := HEIGHT_SCALE * COORD_SCALE
			var forward_slope := (grad.x * sin(yaw) + grad.y * cos(yaw)) * slope_scale
			var side_slope := (grad.x * cos(yaw) - grad.y * sin(yaw)) * slope_scale
			_car.rotation.x = clampf(-atan(forward_slope) * 0.55, -0.2, 0.2)
			_car.rotation.z = clampf(atan(side_slope) * 0.55, -0.2, 0.2)
		if status == "oscillating":
			_car.position.y += 0.03 * sin(_elapsed * 14.0)

	var min_dist := Vector2(px, py).distance_to(_profile["minimum"] as Vector2)
	_at_minimum = min_dist < 1.1 and status != "diverged"

	# Trail segment / point visibility up to the current step.
	var seg_idx := mini(max_index, int(ceil(clamped)))
	if _trail_lines != null and not _seg_visible_at.is_empty():
		var seg_count: int = _seg_visible_at[seg_idx]
		if seg_count != _last_seg_count:
			_last_seg_count = seg_count
			var shown := PackedVector3Array()
			for si in range(seg_count * 2):
				shown.append(_trail_segments[si])
			_trail_lines.mesh = LabStudioKit.build_line_mesh(shown)
	if _trail_points_mm != null and not _point_visible_at.is_empty():
		var point_count: int = _point_visible_at[seg_idx]
		var mm := _trail_points_mm.multimesh
		mm.instance_count = point_count
		for pi in range(point_count):
			mm.set_instance_transform(pi, Transform3D(Basis.IDENTITY, _trail_point_positions[pi]))
			var accent := _accent_color()
			mm.set_instance_color(pi, accent)


func get_car_param() -> Vector2:
	if _current_step < 0 or _samples.is_empty():
		return _profile["start"] as Vector2
	var index := clampi(int(round(_current_step)), 0, _samples.size() - 1)
	var sample: Dictionary = _samples[index] as Dictionary
	return Vector2(float(sample["x"]), float(sample["y"]))


func set_car_focused(value: bool) -> void:
	_focused = value
	if _car_body_mat != null:
		_car_body_mat.emission_energy_multiplier = 0.26 if value else 0.0


# ==============================================================================
# Frame animation (LossTerrainScene.update)
# ==============================================================================

func update(dt: float, _time: float) -> void:
	_elapsed += dt
	if not _ghost_lrs.is_empty() and _ghost_group != null and _ghost_group.visible:
		_step_ghosts(dt)

	# Eased goal-flag glow: state-driven, not a running loop.
	var target_glow := 1.0 if (_at_minimum or _focused) else 0.0
	_flag_glow_value += (target_glow - _flag_glow_value) * minf(1.0, dt * 4.5)
	if _flag_glow != null and _flag_glow.material_override is StandardMaterial3D:
		var glow_mat := _flag_glow.material_override as StandardMaterial3D
		glow_mat.albedo_color = Color(0.902, 0.635, 0.235, 0.14 + 0.4 * _flag_glow_value)
		_flag_glow.scale = Vector3.ONE * (1.0 + 0.25 * _flag_glow_value)

	# Idle breathing halo (TS update tail).
	var idle := _elapsed - 0.0 > 3.0
	var breathing := idle and not _reduce_motion
	if _halo != null:
		var pulse := 1.0 + (0.055 * sin((_elapsed * TAU) / 2.4) if breathing else 0.0)
		_halo.scale = Vector3.ONE * pulse
		if _halo_mat != null:
			_halo_mat.albedo_color = Color(
				_col_halo().r, _col_halo().g, _col_halo().b,
				(0.24 + 0.1 * (0.5 + 0.5 * sin((_elapsed * TAU) / 2.4))) if breathing else 0.22
			)

	# Slow ambient dust rise (TS update tail). NOTE: PackedFloat32Array is a
	# value type in GDScript — mutate _dust_positions in place, never a copy.
	if _dust_mm != null and not _reduce_motion:
		var mm := _dust_mm.multimesh
		for i in range(mm.instance_count):
			_dust_positions[i * 3 + 1] += dt * 0.06
			if _dust_positions[i * 3 + 1] > 7.0:
				_dust_positions[i * 3 + 1] = 0.2
			mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, Vector3(
				_dust_positions[i * 3], _dust_positions[i * 3 + 1], _dust_positions[i * 3 + 2]
			)))
		_dust_mm.rotation_degrees.y += dt * 0.36


func _col_halo() -> Color:
	if _focused:
		return Color(0.949, 0.718, 0.357)  # #f2b75b
	return COL_ACCENT_LIGHT if _theme == "light" else Color(0.902, 0.635, 0.235)  # #e6a23c


# ==============================================================================
# Car drag-and-drop restart (LossTerrainScene.onPointerDown/Move/End)
# ==============================================================================

func handle_press(local_pos: Vector2) -> bool:
	## Grab the car when the press lands on its screen projection.
	if _car == null:
		return false
	var cam := _lab_camera()
	if cam == null:
		return false
	var car_screen := cam.unproject_position(_car.global_position + Vector3(0.0, 0.5, 0.0))
	if car_screen.distance_to(local_pos) > 70.0:
		return false
	_dragging = true
	_has_drag_point = false
	return true


func handle_drag(local_pos: Vector2) -> void:
	if not _dragging:
		return
	var cam := _lab_camera()
	if cam == null or _terrain_mesh == null:
		return
	var origin := cam.project_ray_origin(local_pos)
	var dir := cam.project_ray_normal(local_pos)
	# Analytic ray ↔ heightfield: iterate plane intersections at the local
	# surface height (cheap and stable for the stylised 45° rim).
	var plane_y := 0.0
	var hit := Vector3.INF
	for _iter in range(3):
		if absf(dir.y) < 1e-5:
			break
		var t := (plane_y - origin.y) / dir.y
		if t < 0.0:
			break
		hit = origin + dir * t
		var px := clampf(hit.x / COORD_SCALE, -LabMath.TERRAIN_RANGE, LabMath.TERRAIN_RANGE)
		var py := clampf(hit.z / COORD_SCALE, -LabMath.TERRAIN_RANGE, LabMath.TERRAIN_RANGE)
		plane_y = LabMath.terrain_height(_profile_kind, px, py) * HEIGHT_SCALE + 0.16
	if hit == Vector3.INF:
		return
	var px2 := clampf(hit.x / COORD_SCALE, -LabMath.TERRAIN_RANGE, LabMath.TERRAIN_RANGE)
	var py2 := clampf(hit.z / COORD_SCALE, -LabMath.TERRAIN_RANGE, LabMath.TERRAIN_RANGE)
	_drag_point = Vector2(px2, py2)
	_has_drag_point = true
	var height := LabMath.terrain_height(_profile_kind, px2, py2)
	# A slight lift while dragging: the car reads as "picked up", not glued.
	_car.position = Vector3(px2 * COORD_SCALE, height * HEIGHT_SCALE + 0.16, py2 * COORD_SCALE)
	drag_updated.emit({"x": px2, "y": py2, "loss": height})


func handle_release(_local_pos: Vector2) -> void:
	if not _dragging:
		return
	_dragging = false
	if _has_drag_point:
		car_dropped.emit(_drag_point)
		_has_drag_point = false
	drag_updated.emit({})


func _lab_camera() -> Camera3D:
	var vp := get_viewport()
	if vp != null:
		return vp.get_camera_3d()
	return null


# ==============================================================================
# Theme & lifecycle
# ==============================================================================

func apply_theme(theme: String) -> void:
	_theme = theme
	if _floor != null:
		_floor.queue_free()
		_floor = LabStudioKit.build_stage_floor(28.0, -0.68, theme)
		add_child(_floor)
	if _trail_lines != null and _trail_lines.material_override is StandardMaterial3D:
		var accent := _accent_color()
		(_trail_lines.material_override as StandardMaterial3D).albedo_color = Color(accent.r, accent.g, accent.b, 0.92)
	if _manager != null and _manager.has_method("set_backdrop"):
		if theme == "light":
			_manager.call("set_backdrop", Color.html("#e9eae4"), 52.0, 112.0)
		else:
			_manager.call("set_backdrop", Color.html("#0b0e12"), 48.0, 96.0)


func dispose() -> void:
	_samples = []
	_ghosts = []
	_dragging = false
	_manager = null