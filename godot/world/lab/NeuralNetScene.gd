class_name LabNeuralNetScene
extends Node3D
## 2.1 Neural-network lab scene — 1:1 port of
## src/scene3d/scenes/neuralNet/NeuralNetScene.ts: three layers of precision
## glass-core neurons + metal pedestals & alignment rods + glow signal flow
## (forward amber → loss → backward red → weight update). Click a neuron to
## keep only its connected weights.
##
## Topology, node positions, edge weights, phase windows & glow envelopes all
## come from LabMath (NN_LAYERS / nn_node_position / nn_edge_weight / nn_phase).
## Draw-call budget ≈ 15 (nodes/shells/rings/particles are MultiMesh, edges are
## one colored line mesh, pedestals/rods/strips are merged SurfaceTool meshes).

signal focus_changed(info: Dictionary)

const NODE_GAP := LabMath.NN_NODE_GAP
const BASE_Y := LabMath.NN_BASE_Y

const COL_CORE_DARK := Color(0.898, 0.922, 0.949)   # #e5ebf2
const COL_CORE_LIGHT := Color(0.353, 0.400, 0.459)  # #5a6675
const COL_SHELL := Color(0.722, 0.839, 0.929)       # #b8d6ed
const COL_RING := Color(0.647, 0.753, 0.796)        # #a5c0cb
const COL_PEDESTAL := Color(0.145, 0.176, 0.220)    # #252d38
const COL_ROD := Color(0.459, 0.573, 0.616)         # #75929d
const COL_FORWARD_PARTICLE := Color(1.0, 0.824, 0.471)   # #ffd278
const COL_FORWARD_PARTICLE_LIGHT := Color(0.788, 0.463, 0.078)
const COL_BACKWARD_PARTICLE := Color(1.0, 0.392, 0.416)  # #ff646a
const COL_BACKWARD_GLOW := Color(0.941, 0.349, 0.369)    # #f0595e

var _theme := "dark"
var _manager: Node = null
var _time := 0.0

var _nodes_mm: MultiMeshInstance3D = null
var _shells_mm: MultiMeshInstance3D = null
var _rings_mm: MultiMeshInstance3D = null
var _node_count := 0
var _node_layer: Array = []
var _node_index: Array = []
var _edges: Array = []
var _edge_lines: MeshInstance3D = null
var _edge_mat: StandardMaterial3D = null
var _particles_mm: MultiMeshInstance3D = null
var _floor: Node3D = null
var _focused: Dictionary = {}


func setup(params: Dictionary) -> void:
	_manager = params.get("manager")
	_theme = str(params.get("theme", "dark"))


func _ready() -> void:
	name = "NeuralNetLabScene"
	LabStudioKit.build_study_lights(self, _theme)
	_build_layer_frames()
	_build_nodes()
	_build_edges()
	_build_particles()
	_floor = LabStudioKit.build_stage_floor(20.0, -0.35, _theme)
	add_child(_floor)


## Pedestals + accent strips + alignment rods (NeuralNetScene.buildLayerFrames),
## merged per material → 3 DC.
func _build_layer_frames() -> void:
	var light := _theme == "light"
	var pedestal_st := SurfaceTool.new()
	pedestal_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rod_st := SurfaceTool.new()
	rod_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var strip_st := SurfaceTool.new()
	strip_st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var pedestal_color := COL_PEDESTAL
	var rod_color := COL_ROD

	for layer_v in LabMath.NN_LAYERS:
		var layer: Dictionary = layer_v as Dictionary
		var lx := float(layer["x"])
		var count := int(layer["count"])
		var span := float(count - 1) * NODE_GAP
		var top_y := BASE_Y + span * 0.5 + 0.5
		var bot_y := -0.25
		var col_h := top_y - bot_y
		LabStudioKit.add_box(pedestal_st, Vector3(lx, -0.22, 0.0), Vector3(1.15, 0.22, 1.15), pedestal_color)
		var accent := Color.html(str(layer["accent"]))
		LabStudioKit.add_box(strip_st, Vector3(lx, -0.09, 0.56), Vector3(0.95, 0.04, 0.08), accent)
		for rz in [-0.42, 0.42]:
			LabStudioKit.add_cylinder(rod_st, Vector3(lx, bot_y + col_h * 0.5, rz), 0.022, 0.022, col_h, 8, rod_color)

	var pedestals := MeshInstance3D.new()
	pedestal_st.generate_normals()
	pedestals.mesh = pedestal_st.commit()
	pedestals.material_override = LabStudioKit.paint("stone", pedestal_color if not light else Color(0.55, 0.58, 0.62))
	add_child(pedestals)

	var rods := MeshInstance3D.new()
	rod_st.generate_normals()
	rods.mesh = rod_st.commit()
	rods.material_override = LabStudioKit.paint("metal", rod_color)
	add_child(rods)

	var strips := MeshInstance3D.new()
	strip_st.generate_normals()
	strips.mesh = strip_st.commit()
	strips.material_override = LabStudioKit.glow_material(Color.WHITE, 0.75, false, true)
	add_child(strips)


## Glass-core neurons: cores + shells + equatorial collar rings (3 MultiMesh).
func _build_nodes() -> void:
	var light := _theme == "dark"
	var core_mm := MultiMesh.new()
	core_mm.transform_format = MultiMesh.TRANSFORM_3D
	core_mm.use_colors = true
	var core_mesh := SphereMesh.new()
	core_mesh.radius = 0.24
	core_mesh.height = 0.48
	core_mesh.radial_segments = 16
	core_mesh.rings = 12
	core_mm.mesh = core_mesh

	var shell_mm := MultiMesh.new()
	shell_mm.transform_format = MultiMesh.TRANSFORM_3D
	shell_mm.use_colors = true
	var shell_mesh := SphereMesh.new()
	shell_mesh.radius = 0.35
	shell_mesh.height = 0.7
	shell_mesh.radial_segments = 14
	shell_mesh.rings = 10
	shell_mm.mesh = shell_mesh

	var ring_mm := MultiMesh.new()
	ring_mm.transform_format = MultiMesh.TRANSFORM_3D
	ring_mm.use_colors = true
	var ring_mesh := TorusMesh.new()
	ring_mesh.inner_radius = 0.384
	ring_mesh.outer_radius = 0.436
	ring_mesh.rings = 6
	ring_mesh.ring_segments = 32
	ring_mm.mesh = ring_mesh

	var idx := 0
	for layer_v in LabMath.NN_LAYERS:
		var layer: Dictionary = layer_v as Dictionary
		var count := int(layer["count"])
		var accent := Color.html(str(layer["accent"]))
		for i in range(count):
			var pos := LabMath.nn_node_position(_layer_index_of(layer), i)
			core_mm.set_instance_transform(idx, Transform3D(Basis.IDENTITY, pos))
			core_mm.set_instance_color(idx, COL_CORE_DARK if light else COL_CORE_LIGHT)
			shell_mm.set_instance_transform(idx, Transform3D(Basis.IDENTITY, pos))
			shell_mm.set_instance_color(idx, COL_SHELL)
			# Collar ring: Godot torus is flat (axis Y) → stand it up around X.
			var ring_basis := Basis(Vector3(0.0, 0.0, 1.0), PI * 0.5)
			ring_mm.set_instance_transform(idx, Transform3D(ring_basis, pos))
			ring_mm.set_instance_color(idx, COL_RING)
			_node_layer.append(_layer_index_of(layer))
			_node_index.append(i)
			idx += 1
	core_mm.instance_count = idx
	shell_mm.instance_count = idx
	ring_mm.instance_count = idx
	_node_count = idx

	var core_mat := StandardMaterial3D.new()
	core_mat.albedo_color = Color.WHITE
	core_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	core_mat.vertex_color_use_as_albedo = true
	core_mat.emission_enabled = true
	core_mat.emission = Color.WHITE
	core_mat.emission_energy_multiplier = 0.6
	_nodes_mm = MultiMeshInstance3D.new()
	_nodes_mm.multimesh = core_mm
	_nodes_mm.material_override = core_mat
	add_child(_nodes_mm)

	var shell_mat := StandardMaterial3D.new()
	shell_mat.albedo_color = Color(COL_SHELL.r, COL_SHELL.g, COL_SHELL.b, 0.24)
	shell_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	shell_mat.roughness = 0.15
	shell_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	shell_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	shell_mat.vertex_color_use_as_albedo = true
	_shells_mm = MultiMeshInstance3D.new()
	_shells_mm.multimesh = shell_mm
	_shells_mm.material_override = shell_mat
	add_child(_shells_mm)

	_rings_mm = MultiMeshInstance3D.new()
	_rings_mm.multimesh = ring_mm
	_rings_mm.material_override = LabStudioKit.paint("metal", COL_RING)
	add_child(_rings_mm)

	# Layer name labels above each column.
	for layer_v in LabMath.NN_LAYERS:
		var layer: Dictionary = layer_v as Dictionary
		var count := int(layer["count"])
		var label := LabStudioKit.make_label(str(layer["name"]), Color.html(str(layer["accent"])), 34)
		label.position = Vector3(float(layer["x"]), BASE_Y + float(count - 1) * 0.5 * NODE_GAP + 0.88, 0.0)
		add_child(label)


func _layer_index_of(layer: Dictionary) -> int:
	for i in range(LabMath.NN_LAYERS.size()):
		if (LabMath.NN_LAYERS[i] as Dictionary) == layer:
			return i
	return 0


## Weight edges as ONE colored line mesh (NeuralNetScene.buildEdges).
func _build_edges() -> void:
	_edges = LabMath.nn_all_edges()
	var pts := PackedVector3Array()
	var cols := PackedColorArray()
	for edge_v in _edges:
		var e: Dictionary = edge_v as Dictionary
		var from_pos := LabMath.nn_node_position(int(e["layer"]), int(e["from"]))
		var to_pos := LabMath.nn_node_position(int(e["layer"]) + 1, int(e["to"]))
		pts.append(from_pos)
		pts.append(to_pos)
		cols.append(Color.WHITE)
		cols.append(Color.WHITE)
	_edge_mat = StandardMaterial3D.new()
	_edge_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_edge_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_edge_mat.albedo_color = Color(1.0, 1.0, 1.0, 0.85)
	_edge_mat.vertex_color_use_as_albedo = true
	_edge_mat.disable_fog = true
	_edge_lines = MeshInstance3D.new()
	_edge_lines.mesh = LabStudioKit.build_line_mesh(pts, cols)
	_edge_lines.material_override = _edge_mat
	add_child(_edge_lines)


## Signal particles riding the edges (NeuralNetScene.buildParticles).
func _build_particles() -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	var orb := SphereMesh.new()
	orb.radius = 0.23
	orb.height = 0.46
	orb.radial_segments = 8
	orb.rings = 6
	mm.mesh = orb
	mm.instance_count = _edges.size()
	_particles_mm = MultiMeshInstance3D.new()
	_particles_mm.multimesh = mm
	_particles_mm.material_override = LabStudioKit.glow_material(Color.WHITE, 0.96, true, true)
	add_child(_particles_mm)


# ==============================================================================
# Frame animation (NeuralNetScene.update) — phases & glow from LabMath.
# ==============================================================================

func update(_dt: float, t: float) -> void:
	_time = t
	var phase := LabMath.nn_phase(t)
	_update_nodes(phase)
	_update_edges(phase, t)
	_update_particles(phase, t)


func _update_nodes(phase: Dictionary) -> void:
	if _nodes_mm == null:
		return
	var build := float(phase["build"])
	var forward := float(phase["forward"])
	var backward := float(phase["backward"])
	var upd := float(phase["update"])
	var light := _theme == "light"
	var core_mesh := _nodes_mm.multimesh
	var shell_mesh := _shells_mm.multimesh
	var ring_mesh := _rings_mm.multimesh
	for idx in range(_node_count):
		var layer := int(_node_layer[idx])
		var index := int(_node_index[idx])
		var appear := LabMath.nn_node_appear(layer, build)
		var focused := not _focused.is_empty() \
			and int(_focused.get("layer", -1)) == layer and int(_focused.get("index", -1)) == index
		var dim := 0.28 if (not _focused.is_empty() and not focused) else 1.0
		var glow := LabMath.nn_node_glow(layer, appear, phase, focused) * dim
		var accent := Color.html(str((LabMath.NN_LAYERS[layer] as Dictionary)["accent"]))
		var emissive := accent
		if backward > 0.4 and layer == 2:
			emissive = COL_BACKWARD_GLOW
		var core_col: Color = (COL_CORE_LIGHT if light else COL_CORE_DARK)
		core_mesh.set_instance_color(idx, Color(
			core_col.r * (0.4 + glow * 0.6),
			core_col.g * (0.4 + glow * 0.6),
			core_col.b * (0.4 + glow * 0.6),
			clampf(appear * dim, 0.05, 1.0)
		))
		var scale := (1.24 if focused else 1.0) * (0.62 + 0.38 * appear)
		var pos := LabMath.nn_node_position(layer, index)
		core_mesh.set_instance_transform(idx, Transform3D(Basis.IDENTITY.scaled_local(Vector3.ONE * scale), pos))
		shell_mesh.set_instance_transform(idx, Transform3D(Basis.IDENTITY.scaled_local(Vector3.ONE * scale), pos))
		shell_mesh.set_instance_color(idx, Color(COL_SHELL.r, COL_SHELL.g, COL_SHELL.b, 0.26 * appear * dim))
		var ring_rot := Basis(Vector3(0.0, 0.0, 1.0), PI * 0.5) * Basis(Vector3.RIGHT, _time * 0.55 + idx * 0.6)
		ring_mesh.set_instance_transform(idx, Transform3D(ring_rot.scaled_local(Vector3.ONE * maxf(scale, 0.05)), pos))
		ring_mesh.set_instance_color(idx, COL_RING * (0.5 + 0.5 * appear))


func _update_edges(phase: Dictionary, t: float) -> void:
	if _edge_lines == null:
		return
	var build := float(phase["build"])
	var backward := float(phase["backward"])
	var upd := float(phase["update"])
	var light := _theme == "light"
	var mesh := _edge_lines.mesh as ArrayMesh
	var arrays := mesh.surface_get_arrays(0)
	var cols: PackedColorArray = arrays[Mesh.ARRAY_COLOR]
	var focus := _focused
	for idx in range(_edges.size()):
		var e: Dictionary = _edges[idx]
		var w: float = float(e["base"]) * (1.0 - upd) + float(e["updated"]) * upd
		var c := LabMath.nn_edge_color(w, light)
		var dim := 1.0
		if not focus.is_empty():
			var touches := (int(e["layer"]) == int(focus.get("layer", -9)) - 1 and int(e["to"]) == int(focus.get("index", -9))) \
				or (int(e["layer"]) == int(focus.get("layer", -9)) and int(e["from"]) == int(focus.get("index", -9)))
			dim = 1.4 if touches else 0.1
		var appear := LabMath.nn_edge_appear(int(e["layer"]), build)
		if backward > 0.0:
			dim *= 0.85 + 0.15 * sin(t * 3.0 + float(idx))
		c *= dim * appear
		cols[idx * 2] = c
		cols[idx * 2 + 1] = c
	arrays[Mesh.ARRAY_COLOR] = cols
	mesh.surface_update(0, arrays, Mesh.ARRAY_COLOR)
	_edge_mat.albedo_color = Color(1.0, 1.0, 1.0, build * 0.78)


func _update_particles(phase: Dictionary, t: float) -> void:
	if _particles_mm == null:
		return
	var forward := float(phase["forward"])
	var backward := float(phase["backward"])
	var light := _theme == "light"
	var fwd_col := COL_FORWARD_PARTICLE_LIGHT if light else COL_FORWARD_PARTICLE
	var mm := _particles_mm.multimesh
	for idx in range(_edges.size()):
		var e: Dictionary = _edges[idx]
		var state := LabMath.nn_particle_state(e, t, forward, backward)
		var from_pos := LabMath.nn_node_position(int(e["layer"]), int(e["from"]))
		var to_pos := LabMath.nn_node_position(int(e["layer"]) + 1, int(e["to"]))
		var p: float = 1.0 - float(state["local"]) if bool(state["reversed"]) else float(state["local"])
		var pos := from_pos.lerp(to_pos, p)
		pos.z = 0.04
		mm.set_instance_transform(idx, Transform3D(Basis.IDENTITY, pos))
		var color: Color = COL_BACKWARD_PARTICLE if bool(state["reversed"]) else fwd_col
		var visible_scale := float(state["visible"]) * (0.2 if not _focused.is_empty() else 1.0)
		mm.set_instance_color(idx, Color(color.r * visible_scale, color.g * visible_scale, color.b * visible_scale, clampf(visible_scale, 0.0, 1.0)))


# ==============================================================================
# Picking (screen-space nearest neuron within radius)
# ==============================================================================

func handle_press(_local_pos: Vector2) -> bool:
	return false


func handle_pick(local_pos: Vector2) -> void:
	var cam := get_viewport().get_camera_3d() if get_viewport() != null else null
	if cam == null:
		return
	var best_idx := -1
	var best_dist := 56.0
	var vp_size := (get_viewport() as SubViewport).size if get_viewport() is SubViewport else Vector2i(1280, 720)
	for idx in range(_node_count):
		var layer := int(_node_layer[idx])
		var pos := LabMath.nn_node_position(layer, int(_node_index[idx]))
		if cam.is_position_behind(pos):
			continue
		var sp := cam.unproject_position(pos)
		var d := sp.distance_to(local_pos)
		if d < best_dist:
			best_dist = d
			best_idx = idx
	if best_idx < 0:
		if not _focused.is_empty():
			_focused = {}
			focus_changed.emit({})
		return
	var layer := int(_node_layer[best_idx])
	var index := int(_node_index[best_idx])
	var same := not _focused.is_empty() \
		and int(_focused.get("layer", -1)) == layer and int(_focused.get("index", -1)) == index
	if same:
		_focused = {}
		focus_changed.emit({})
		return
	_focused = {"layer": layer, "index": index}
	var connections := LabMath.nn_connections(layer, index)
	focus_changed.emit({
		"label": "%s 第 %d 个神经元" % [str(LabMath.NN_LAYER_NAMES[layer]), index + 1],
		"connections": connections,
	})


# ==============================================================================
# Theme & lifecycle
# ==============================================================================

func apply_theme(theme: String) -> void:
	_theme = theme
	var light := theme == "light"
	if _nodes_mm != null:
		var core_mesh := _nodes_mm.multimesh
		for idx in range(_node_count):
			core_mesh.set_instance_color(idx, COL_CORE_LIGHT if light else COL_CORE_DARK)
	if _floor != null:
		_floor.queue_free()
		_floor = LabStudioKit.build_stage_floor(20.0, -0.35, theme)
		add_child(_floor)
	if _manager != null and _manager.has_method("set_backdrop"):
		if light:
			_manager.call("set_backdrop", Color.html("#e9ecf0"), 40.0, 110.0)
		else:
			_manager.call("set_backdrop", Color.html("#0b0e14"), 30.0, 90.0)


func dispose() -> void:
	_focused = {}
	_manager = null