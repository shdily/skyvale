class_name LabCnnScene
extends Node3D
## 2.2 CNN lab scene — 1:1 port of src/scene3d/scenes/cnn/CnnScene.ts + featureGrid.ts:
## 8×8 hand-drawn digit "3" → 3×3 luminous Sobel kernel cage + projection rays →
## 6×6 relief feature map (real convolution) → 2×2-pool 4×4 → 3 class cores.
## Click an input cell to inspect its 3×3 receptive field & feature landing cell.
##
## All math (digit grid, Sobel response, pool windows, scan timeline, cell
## positions) lives in LabMath — this file only builds geometry & animates.
## Draw-call budget ≈ 27 (cells/outputs/flow are MultiMesh, cages are merged
## SurfaceTool meshes, rays/links are single line meshes).

signal focus_changed(info: Dictionary)

const CELL := LabMath.CNN_CELL
const GAP := LabMath.CNN_GAP
const BASE_Y := LabMath.CNN_BASE_Y
const OUTPUT_X := LabMath.CNN_OUTPUT_X

# CnnScene.ts dark-theme palette (amber + warm wood + cyan-gold painterly system)
const COL_BASE_DARK := Color(0.282, 0.376, 0.475)   # #486079
const COL_WARM_DARK := Color(0.957, 0.710, 0.314)   # #f4b550
const COL_BASE_LIGHT := Color(0.690, 0.722, 0.761)  # #b0b8c2
const COL_WARM_LIGHT := Color(0.761, 0.439, 0.071)  # #c27012
const COL_SLAB_DARK := Color(0.145, 0.180, 0.227)   # #252e3a
const COL_SLAB_LIGHT := Color(0.412, 0.455, 0.510)  # #697482
const COL_KERNEL := Color(0.949, 0.651, 0.231)      # #f2a63b
const COL_RAY := Color(0.949, 0.718, 0.357)         # #f2b75b
const COL_FRAME_BLUE := Color(0.357, 0.620, 1.000)  # #5b9eff
const COL_LINK := Color(0.769, 0.561, 0.282)        # #c48f48
const COL_FLOW := Color(1.000, 0.816, 0.471)        # #ffd078
const OUTPUT_SEMANTICS: Array = [
	Color(0.949, 0.651, 0.231),  # 3 → amber
	Color(0.357, 0.549, 1.000),  # 8 → blue
	Color(0.541, 0.588, 0.651),  # ? → gray
]

var _theme := "dark"
var _manager: Node = null
var _time := 0.0

var _input_cells: Array = []   # [{row, col, value}]
var _feature_cells: Array = []
var _pool_cells: Array = []
var _input_mm: MultiMeshInstance3D = null
var _feature_mm: MultiMeshInstance3D = null
var _pool_mm: MultiMeshInstance3D = null
var _input_tile_mat: Material = null
var _feature_tile_mat: Material = null
var _pool_tile_mat: Material = null
var _slabs: Array = []
var _kernel_cage: MeshInstance3D = null
var _receptive_frame: MeshInstance3D = null
var _feature_frame: MeshInstance3D = null
var _kernel_rays: MeshInstance3D = null
var _output_links: MeshInstance3D = null
var _output_links_mat: StandardMaterial3D = null
var _output_nodes_mm: MultiMeshInstance3D = null
var _output_halos_mm: MultiMeshInstance3D = null
var _flow_mm: MultiMeshInstance3D = null
var _flow_mat: StandardMaterial3D = null
var _floor: Node3D = null
var _labels: Array = []
var _focus_cell: Dictionary = {}
var _pick_body: StaticBody3D = null
var _tile_mesh: BoxMesh = null


func setup(params: Dictionary) -> void:
	_manager = params.get("manager")
	_theme = str(params.get("theme", "dark"))


func _ready() -> void:
	name = "CnnLabScene"
	LabStudioKit.build_study_lights(self, _theme)
	_tile_mesh = BoxMesh.new()
	_tile_mesh.size = Vector3(CELL, CELL, 0.12)

	_build_plane(8, float(LabMath.CNN_LAYER_X[0]), LabMath.CNN_DIGIT_8X8, _input_cells, 1.0)
	_build_plane(6, float(LabMath.CNN_LAYER_X[1]), LabMath.cnn_feature_map(), _feature_cells, 1.0)
	_build_plane(4, float(LabMath.CNN_LAYER_X[2]), LabMath.cnn_pooled_map(), _pool_cells, 1.05)
	_build_output()
	_build_frames()
	_build_flow()
	_build_labels()
	_floor = LabStudioKit.build_stage_floor(22.0, -0.35, _theme)
	add_child(_floor)
	_build_pick_body()


## One display plane: dark slab + amber top trim + MultiMesh tile grid with
## per-instance heat color & relief extrusion (CnnScene.buildPlane).
func _build_plane(size: int, center_x: float, values: Array, collector: Array, _tint: float) -> void:
	var plate_size := size * GAP + 0.64
	var light := _theme == "light"

	var slab := MeshInstance3D.new()
	var slab_mesh := BoxMesh.new()
	slab_mesh.size = Vector3(plate_size, plate_size, 0.24)
	slab.mesh = slab_mesh
	slab.position = Vector3(center_x, BASE_Y, -0.18)
	slab.material_override = LabStudioKit.paint("enamel", COL_SLAB_LIGHT if light else COL_SLAB_DARK)
	add_child(slab)
	_slabs.append(slab)

	# Machined amber perimeter trim (single merged frame mesh, 1 DC).
	var trim := MeshInstance3D.new()
	var trim_st := SurfaceTool.new()
	trim_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var hw := plate_size * 0.5
	var t := 0.055
	LabStudioKit.add_box(trim_st, Vector3(0.0, hw, 0.0), Vector3(plate_size + 0.08, t, 0.28))
	LabStudioKit.add_box(trim_st, Vector3(0.0, -hw, 0.0), Vector3(plate_size + 0.08, t, 0.28))
	LabStudioKit.add_box(trim_st, Vector3(hw, 0.0, 0.0), Vector3(t, plate_size + 0.08, 0.28))
	LabStudioKit.add_box(trim_st, Vector3(-hw, 0.0, 0.0), Vector3(t, plate_size + 0.08, 0.28))
	trim_st.generate_normals()
	trim.mesh = trim_st.commit()
	trim.position = Vector3(center_x, BASE_Y, -0.18)
	trim.material_override = LabStudioKit.paint("metal", Color(0.839, 0.627, 0.294))
	add_child(trim)

	# Tile MultiMesh (1 DC per plane).
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = _tile_mesh
	mm.instance_count = size * size
	var tile_mat := LabStudioKit.instance_color_solid(COL_BASE_DARK)
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.material_override = tile_mat
	add_child(mmi)

	for row in range(size):
		for col in range(size):
			var value := float(values[row][col]) if row < values.size() and col < (values[row] as Array).size() else 0.0
			var pos := LabMath.cnn_cell_position(center_x, size, row, col)
			var idx := row * size + col
			mm.set_instance_transform(idx, Transform3D(Basis.IDENTITY, pos))
			mm.set_instance_color(idx, _heat_color(value))
			collector.append({"row": row, "col": col, "value": value, "mmi": mmi, "index": idx})

	if size == 8:
		_input_mm = mmi
		_input_tile_mat = tile_mat
	elif size == 6:
		_feature_mm = mmi
		_feature_tile_mat = tile_mat
	else:
		_pool_mm = mmi
		_pool_tile_mat = tile_mat


func _heat_color(value: float) -> Color:
	var light := _theme == "light"
	var base := COL_BASE_LIGHT if light else COL_BASE_DARK
	var warm := COL_WARM_LIGHT if light else COL_WARM_DARK
	var k := clampf(value, 0.0, 1.0)
	return base.lerp(warm, k * 0.85)


## Three class cores + halo rings + link strands (CnnScene.buildOutput).
func _build_output() -> void:
	# Cores: 1 MultiMesh (3 faceted spheres, per-instance semantic color).
	var core_mm := MultiMesh.new()
	core_mm.transform_format = MultiMesh.TRANSFORM_3D
	core_mm.use_colors = true
	var core_mesh := SphereMesh.new()
	core_mesh.radius = 0.46
	core_mesh.height = 0.92
	core_mesh.radial_segments = 8
	core_mesh.rings = 6
	core_mm.mesh = core_mesh
	core_mm.instance_count = 3
	var core_mat := LabStudioKit.glow_material(Color.WHITE, 1.0, true, true)
	_output_nodes_mm = MultiMeshInstance3D.new()
	_output_nodes_mm.multimesh = core_mm
	_output_nodes_mm.material_override = core_mat
	add_child(_output_nodes_mm)

	# Halos: vertical torus rings (Godot torus is flat → rotate 90° X).
	var halo_mm := MultiMesh.new()
	halo_mm.transform_format = MultiMesh.TRANSFORM_3D
	halo_mm.use_colors = true
	var halo_mesh := TorusMesh.new()
	halo_mesh.inner_radius = 0.58
	halo_mesh.outer_radius = 0.66
	halo_mesh.rings = 6
	halo_mesh.ring_segments = 32
	halo_mm.mesh = halo_mesh
	halo_mm.instance_count = 3
	var halo_mat := LabStudioKit.glow_material(Color.WHITE, 0.9, true, true)
	_output_halos_mm = MultiMeshInstance3D.new()
	_output_halos_mm.multimesh = halo_mm
	_output_halos_mm.material_override = halo_mat
	add_child(_output_halos_mm)

	for index in range(3):
		var pos := _output_position(index)
		core_mm.set_instance_transform(index, Transform3D(Basis.IDENTITY, pos))
		core_mm.set_instance_color(index, OUTPUT_SEMANTICS[index])
		var halo_basis := Basis(Vector3.RIGHT, PI * 0.5)
		halo_mm.set_instance_transform(index, Transform3D(halo_basis, pos))
		halo_mm.set_instance_color(index, OUTPUT_SEMANTICS[index] * 0.8)

		var tag := LabStudioKit.make_label(["3", "8", "?"][index], OUTPUT_SEMANTICS[index], 40)
		tag.position = pos + Vector3(1.05, 0.0, 0.0)
		add_child(tag)

	# Link strands pool → outputs (single line mesh, 9 segments).
	var pts := PackedVector3Array()
	var layer_x := float(LabMath.CNN_LAYER_X[2])
	for index in range(3):
		var to := _output_position(index)
		for strand in [[3.6, 0.5], [2.4, 0.0], [1.2, -0.5]]:
			var y_off := (float(strand[0]) - BASE_Y) * 0.4 + float(strand[1]) * 0.1
			pts.append(Vector3(layer_x + 1.15, BASE_Y + y_off, 0.0))
			pts.append(Vector3(to.x - 0.55, to.y, 0.0))
	_output_links_mat = StandardMaterial3D.new()
	_output_links_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_output_links_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_output_links_mat.albedo_color = Color(COL_LINK.r, COL_LINK.g, COL_LINK.b, 0.38)
	_output_links_mat.vertex_color_use_as_albedo = false
	_output_links_mat.disable_fog = true
	_output_links = MeshInstance3D.new()
	_output_links.mesh = LabStudioKit.build_line_mesh(pts)
	_output_links.material_override = _output_links_mat
	add_child(_output_links)


func _output_position(index: int) -> Vector3:
	return Vector3(OUTPUT_X, BASE_Y + (1.0 - float(index)) * 1.32, 0.0)


## Kernel cage + projection rays + focus frames (CnnScene.buildFrames).
func _build_frames() -> void:
	var k_span := CELL + 2.0 * GAP + 0.08
	var cage_mesh := LabStudioKit.build_cage_mesh(k_span, 0.075)

	_kernel_cage = MeshInstance3D.new()
	_kernel_cage.mesh = cage_mesh
	_kernel_cage.material_override = LabStudioKit.glow_material(COL_KERNEL, 1.4, false, false)
	_kernel_cage.visible = false
	add_child(_kernel_cage)

	_receptive_frame = MeshInstance3D.new()
	_receptive_frame.mesh = cage_mesh
	_receptive_frame.material_override = LabStudioKit.glow_material(COL_FRAME_BLUE, 1.4, false, false)
	_receptive_frame.visible = false
	add_child(_receptive_frame)

	var small_cage := LabStudioKit.build_cage_mesh(CELL + 0.1, 0.065)
	_feature_frame = MeshInstance3D.new()
	_feature_frame.mesh = small_cage
	_feature_frame.material_override = LabStudioKit.glow_material(COL_FRAME_BLUE, 1.4, false, false)
	_feature_frame.visible = false
	add_child(_feature_frame)

	# 4 projection rays (24-vertex line buffer, updated per frame).
	var ray_mat := LabStudioKit.glow_material(COL_RAY, 0.7, true, true)
	_kernel_rays = MeshInstance3D.new()
	_kernel_rays.mesh = LabStudioKit.build_line_mesh(PackedVector3Array())
	_kernel_rays.material_override = ray_mat
	_kernel_rays.visible = false
	add_child(_kernel_rays)


## Signal-flow particles (CnnScene.buildFlow): 18 glow orbs crossing the stage.
func _build_flow() -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	var orb := SphereMesh.new()
	orb.radius = 0.21
	orb.height = 0.42
	orb.radial_segments = 8
	orb.rings = 6
	mm.mesh = orb
	mm.instance_count = 18
	_flow_mat = LabStudioKit.glow_material(COL_FLOW, 0.92, true, true)
	_flow_mm = MultiMeshInstance3D.new()
	_flow_mm.multimesh = mm
	_flow_mm.material_override = _flow_mat
	add_child(_flow_mm)


## Stage labels (CnnScene.buildLabels) + output class tags.
func _build_labels() -> void:
	var items: Array = [
		[float(LabMath.CNN_LAYER_X[0]), "输入 8×8"],
		[float(LabMath.CNN_LAYER_X[1]), "卷积 6×6"],
		[float(LabMath.CNN_LAYER_X[2]), "池化 4×4"],
		[OUTPUT_X, "输出 3 类"],
	]
	for item in items:
		var label := LabStudioKit.make_label(str(item[1]), Color(0.929, 0.949, 0.969), 34)
		label.position = Vector3(float(item[0]), -0.58, 0.35)
		add_child(label)
		_labels.append(label)


## Invisible collider over the input plane for click → cell picking.
func _build_pick_body() -> void:
	_pick_body = StaticBody3D.new()
	_pick_body.name = "CnnInputPickBody"
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	var span := 8.0 * GAP
	box.size = Vector3(span + 0.4, span + 0.4, 0.4)
	shape.shape = box
	_pick_body.add_child(shape)
	_pick_body.position = Vector3(float(LabMath.CNN_LAYER_X[0]), BASE_Y, 0.0)
	add_child(_pick_body)


# ==============================================================================
# Frame animation (CnnScene.update) — every envelope comes from LabMath.
# ==============================================================================

func update(_dt: float, t: float) -> void:
	_time = t
	_update_kernel(t)
	_update_cells(t)
	_update_output(t)
	_update_flow(t)


func _scan_index(t: float) -> int:
	return LabMath.cnn_scan_index(t)


func _update_kernel(t: float) -> void:
	if _kernel_cage == null or _kernel_rays == null:
		return
	var index := _scan_index(t)
	var visible := t >= LabMath.CNN_KERNEL_VISIBLE_T
	_kernel_cage.visible = visible
	var rc := LabMath.cnn_scan_rowcol(index)
	var row := rc.x
	var col := rc.y
	var in_pos := LabMath.cnn_cell_position(float(LabMath.CNN_LAYER_X[0]), 8, row + 1, col + 1)
	_kernel_cage.position = in_pos

	var rays_active := visible and index >= 0 and index < 36
	_kernel_rays.visible = rays_active
	if rays_active:
		var out_pos := LabMath.cnn_cell_position(float(LabMath.CNN_LAYER_X[1]), 6, row, col)
		var half := (CELL + 2.0 * GAP) * 0.5
		var corners: Array = [
			Vector2(-half, -half), Vector2(half, -half),
			Vector2(half, half), Vector2(-half, half),
		]
		var pts := PackedVector3Array()
		for i in range(4):
			var c: Vector2 = corners[i]
			pts.append(Vector3(in_pos.x + c.x, in_pos.y + c.y, 0.12))
			pts.append(Vector3(out_pos.x, out_pos.y, 0.08))
		_kernel_rays.mesh = LabStudioKit.build_line_mesh(pts)


func _update_cells(t: float) -> void:
	var index := _scan_index(t)
	var pool_progress := LabMath._smoothstep_range(LabMath.CNN_POOL_SMOOTH_A, LabMath.CNN_POOL_SMOOTH_B, t)
	var light := _theme == "light"
	var base_col := COL_BASE_LIGHT if light else COL_BASE_DARK
	var warm_col := COL_WARM_LIGHT if light else COL_WARM_DARK
	var has_focus := not _focus_cell.is_empty()
	var focus_row := int(_focus_cell.get("row", -99))
	var focus_col := int(_focus_cell.get("col", -99))

	# Input cells: hot-pixel relief + focus dimming (CnnScene.updateCells).
	if _input_mm != null:
		var imesh := _input_mm.multimesh
		for cell in _input_cells:
			var value: float = cell["value"]
			var hot: bool = value > 0.4
			var row := int(cell["row"])
			var col := int(cell["col"])
			var col_out: Color = base_col.lerp(warm_col, 0.88 if hot else 0.05)
			var in_focus := has_focus \
				and row >= focus_row - 1 and row <= focus_row + 1 \
				and col >= focus_col - 1 and col <= focus_col + 1
			var alpha := 1.0 if (has_focus and in_focus) else (0.34 if has_focus else 0.96)
			col_out.a = alpha
			imesh.set_instance_color(int(cell["index"]), col_out)
			var z_scale := 1.8 if hot else 0.85
			var pos := LabMath.cnn_cell_position(float(LabMath.CNN_LAYER_X[0]), 8, row, col)
			imesh.set_instance_transform(int(cell["index"]), Transform3D(Basis(Vector3(1, 0, 0), 0.0).scaled_local(Vector3(1.0, 1.0, z_scale)), pos))

	# Feature cells: scan-driven reveal (CnnScene.updateCells).
	if _feature_mm != null:
		var fmesh := _feature_mm.multimesh
		for cell in _feature_cells:
			var reveal := LabMath.cnn_feature_reveal(int(cell["row"]), int(cell["col"]), index)
			var k: float = float(cell["value"]) * reveal
			var col_out2: Color = base_col.lerp(warm_col, k * 0.92)
			col_out2.a = 0.68 + 0.32 * reveal
			fmesh.set_instance_color(int(cell["index"]), col_out2)
			var row2 := int(cell["row"])
			var col2 := int(cell["col"])
			var pos2 := LabMath.cnn_cell_position(float(LabMath.CNN_LAYER_X[1]), 6, row2, col2)
			var s := 0.86 + 0.14 * reveal
			var z2 := 0.8 + k * 2.1
			fmesh.set_instance_transform(int(cell["index"]), Transform3D(Basis.IDENTITY.scaled_local(Vector3(s, s, z2)), pos2))

	# Pool cells: smoothstep reveal (CnnScene.updateCells).
	if _pool_mm != null:
		var pmesh := _pool_mm.multimesh
		for cell in _pool_cells:
			var k3: float = float(cell["value"]) * pool_progress
			var col_out3: Color = base_col.lerp(warm_col, k3 * 0.95)
			col_out3.a = 0.68 + 0.32 * pool_progress
			pmesh.set_instance_color(int(cell["index"]), col_out3)
			var pos3 := LabMath.cnn_cell_position(float(LabMath.CNN_LAYER_X[2]), 4, int(cell["row"]), int(cell["col"]))
			var z3 := 0.8 + k3 * 2.4
			pmesh.set_instance_transform(int(cell["index"]), Transform3D(Basis.IDENTITY.scaled_local(Vector3(1.0, 1.0, z3)), pos3))

	# Output link opacity ramp (CnnScene.updateCells tail).
	if _output_links_mat != null:
		var link_a := 0.3 + 0.55 * LabMath._smoothstep_range(LabMath.CNN_LINK_A, LabMath.CNN_LINK_B, t)
		_output_links_mat.albedo_color = Color(COL_LINK.r, COL_LINK.g, COL_LINK.b, link_a)


func _update_output(t: float) -> void:
	if _output_nodes_mm == null or _output_halos_mm == null:
		return
	var dense := LabMath._smoothstep_range(LabMath.CNN_OUTPUT_DENSE_A, LabMath.CNN_OUTPUT_DENSE_B, t)
	var logits: Array = LabMath.CNN_OUTPUT_LOGITS
	var core_mesh := _output_nodes_mm.multimesh
	var halo_mesh := _output_halos_mm.multimesh
	for index in range(3):
		var score: float = float(logits[index]) * dense
		var intensity := 0.35 + score * 1.3
		var sem: Color = OUTPUT_SEMANTICS[index]
		core_mesh.set_instance_color(index, Color(sem.r * intensity, sem.g * intensity, sem.b * intensity, 1.0))
		var scale := 0.78 + 0.42 * dense * (1.0 if index == 0 else 0.7)
		var pos := _output_position(index)
		core_mesh.set_instance_transform(index, Transform3D(Basis.IDENTITY.scaled_local(Vector3.ONE * scale), pos))
		var halo_scale := scale * (1.0 + sin(_time * 2.2 + index) * 0.04)
		var halo_rot := Basis(Vector3.RIGHT, PI * 0.5) * Basis(Vector3.UP, _time * (0.9 if index == 0 else 0.45))
		halo_mesh.set_instance_transform(index, Transform3D(halo_rot.scaled_local(Vector3.ONE * halo_scale), pos))
		var halo_int := 0.7 + 0.5 * dense
		halo_mesh.set_instance_color(index, Color(sem.r * halo_int, sem.g * halo_int, sem.b * halo_int, 0.85))


func _update_flow(t: float) -> void:
	if _flow_mm == null:
		return
	var active := LabMath._smoothstep_range(LabMath.CNN_FLOW_A, LabMath.CNN_FLOW_B, t) \
		* (1.0 - LabMath._smoothstep_range(LabMath.CNN_FLOW_OUT_A, LabMath.CNN_FLOW_OUT_B, t))
	var mm := _flow_mm.multimesh
	var count := mm.instance_count
	if active < 0.02:
		_flow_mat.albedo_color = Color(COL_FLOW.r, COL_FLOW.g, COL_FLOW.b, 0.0)
		return
	_flow_mat.albedo_color = Color(COL_FLOW.r, COL_FLOW.g, COL_FLOW.b, active * 0.92)
	var layer_x := float(LabMath.CNN_LAYER_X[0])
	for i in range(count):
		var phase := fposmod(_time * 0.34 + float(i) / float(count), 1.0)
		var x := layer_x + phase * (OUTPUT_X - layer_x)
		var wave := sin(float(i) * 2.1 + _time * 2.2) * 0.32
		mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, Vector3(x, BASE_Y + wave, 0.22)))


# ==============================================================================
# Picking (CnnScene.onPointerDown → receptive-field focus)
# ==============================================================================

func handle_press(_local_pos: Vector2) -> bool:
	# CNN scene has no drag interaction — orbit always wins.
	return false


func handle_pick(local_pos: Vector2) -> void:
	var cam := _lab_camera()
	if cam == null or _pick_body == null:
		return
	var space := get_world_3d().direct_space_state
	if space == null:
		return
	var origin := cam.project_ray_origin(local_pos)
	var dir := cam.project_ray_normal(local_pos)
	var query := PhysicsRayQueryParameters3D.create(origin, origin + dir * 200.0)
	var hit := space.intersect_ray(query)
	if hit.is_empty() or hit.get("collider") != _pick_body:
		_clear_focus()
		return
	var point: Vector3 = hit["position"]
	var col := int(round((point.x - float(LabMath.CNN_LAYER_X[0])) / GAP + 3.5))
	var row := int(round(3.5 - (point.y - BASE_Y) / GAP))
	if row < 0 or row > 7 or col < 0 or col > 7:
		_clear_focus()
		return
	_set_focus(row, col)


func _lab_camera() -> Camera3D:
	var vp := get_viewport()
	if vp != null:
		return vp.get_camera_3d()
	return null


func _set_focus(row: int, col: int) -> void:
	_focus_cell = {"row": row, "col": col}
	if _receptive_frame != null:
		_receptive_frame.position = LabMath.cnn_cell_position(float(LabMath.CNN_LAYER_X[0]), 8, row, col)
		_receptive_frame.visible = true
	var fcell := LabMath.cnn_feature_cell_for(row, col)
	if _feature_frame != null:
		_feature_frame.position = LabMath.cnn_cell_position(float(LabMath.CNN_LAYER_X[1]), 6, fcell.x, fcell.y)
		_feature_frame.visible = true
	focus_changed.emit({
		"label": "输入第 %d 行 %d 列" % [row + 1, col + 1],
		"detail": "3×3 感受野覆盖 9 个像素 → 卷积后得到特征图的第 %d 行 %d 列" % [fcell.x + 1, fcell.y + 1],
	})


func _clear_focus() -> void:
	if _focus_cell.is_empty():
		return
	_focus_cell = {}
	if _receptive_frame != null:
		_receptive_frame.visible = false
	if _feature_frame != null:
		_feature_frame.visible = false
	focus_changed.emit({})


# ==============================================================================
# Theme & lifecycle
# ==============================================================================

func apply_theme(theme: String) -> void:
	_theme = theme
	var light := theme == "light"
	for slab in _slabs:
		var mi := slab as MeshInstance3D
		if mi != null:
			mi.material_override = LabStudioKit.paint("enamel", COL_SLAB_LIGHT if light else COL_SLAB_DARK)
	if _floor != null:
		_floor.queue_free()
		_floor = LabStudioKit.build_stage_floor(22.0, -0.35, theme)
		add_child(_floor)
	if _manager != null and _manager.has_method("set_backdrop"):
		if light:
			_manager.call("set_backdrop", Color.html("#e9ecf0"), 40.0, 110.0)
		else:
			_manager.call("set_backdrop", Color.html("#0b0e14"), 28.0, 88.0)


func dispose() -> void:
	# Node-local resources are freed with the node; clear focus state only.
	_focus_cell = {}
	_manager = null