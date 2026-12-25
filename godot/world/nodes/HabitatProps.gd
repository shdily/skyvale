class_name HabitatProps
extends RefCounted
## Habitat prop builders — ported from src/world/nodes/HabitatProps.ts.
##
## One baked vertex-colour mesh per rigid assembly; hinged parts keep a local
## pivot. Colour palette follows the amber + warm-wood + lapis rule:
##   brass #ebb970 · honey #ffdc8e · wood #713e29 · leaf #4ca48a
##
## Assemblies:
##   seed_chimes — 籽铃坡 wind-chime branch with 3 instanced bronze bells
##   rain_canopy — 飞瀑花庭 rain-leaf parasol
##   wind_dial   — 风羽台 rotating wind-feather dial

const BRASS := Color("#ebb970")
const HONEY := Color("#ffdc8e")
const WOOD := Color("#713e29")
const LEAF := Color("#4ca48a")


## Merged vertex-coloured part accumulator (mirrors the Pieces class).
class Parts:
	var _st: SurfaceTool = SurfaceTool.new()
	var _started := false

	func begin() -> void:
		_st.begin(Mesh.PRIMITIVE_TRIANGLES)
		_started = true

	func _ensure() -> void:
		if not _started:
			begin()

	## Merges one primitive into the running buffer. Works for both indexed and
	## non-indexed meshes by expanding everything to a flat triangle vertex list
	## (SurfaceTool has no get_vertex_count, and lathe meshes carry no index).
	func add_colored(mesh: Mesh, tint: Color, basis: Basis, offset: Vector3) -> void:
		_ensure()
		var arrays: Array = mesh.surface_get_arrays(0)
		var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var nrms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
		var idx: Variant = arrays[Mesh.ARRAY_INDEX]
		var has_idx := idx is PackedInt32Array and not (idx as PackedInt32Array).is_empty()
		var tri_count := (idx as PackedInt32Array).size() / 3 if has_idx else verts.size() / 3
		for t in range(tri_count):
			for corner in range(3):
				var vi: int = (idx as PackedInt32Array)[t * 3 + corner] if has_idx else t * 3 + corner
				_st.set_color(tint)
				_st.set_normal(basis * nrms[vi])
				_st.set_uv(Vector2.ZERO)
				_st.add_vertex(basis * verts[vi] + offset)

	func add_mesh(mesh: Mesh, tint: Color, pos: Vector3, rot_deg: Vector3 = Vector3.ZERO) -> void:
		add_colored(mesh, tint, Basis.from_euler(Vector3(
			deg_to_rad(rot_deg.x), deg_to_rad(rot_deg.y), deg_to_rad(rot_deg.z))), pos)

	## Rod between two points (cylinder aligned to the segment).
	func rod(start: Vector3, end: Vector3, radius: float, tint: Color) -> void:
		var dir := end - start
		var mesh := CylinderMesh.new()
		mesh.top_radius = radius
		mesh.bottom_radius = radius
		mesh.height = dir.length()
		mesh.radial_segments = 8
		var up_axis := Vector3.UP.cross(dir)
		var basis := Basis.IDENTITY
		if up_axis.length_squared() > 1e-6:
			basis = Basis(up_axis.normalized(),
				acos(clampf(Vector3.UP.dot(dir.normalized()), -1.0, 1.0)))
		add_colored(mesh, tint, basis, start.lerp(end, 0.5))

	func bead(pos: Vector3, radius: float, tint: Color = BRASS) -> void:
		var mesh := SphereMesh.new()
		mesh.radius = radius
		mesh.height = radius * 2.0
		mesh.radial_segments = 10
		mesh.rings = 6
		add_mesh(mesh, tint, pos)

	func finish() -> ArrayMesh:
		_ensure()
		return _st.commit()


## 籽铃坡 seed chimes: a weathered branch carrying 3 instanced bronze bells
## with honey strings and jade clappers. Returns the bell MultiMeshInstance3D.
static func seed_chimes(prop: Node3D) -> MultiMeshInstance3D:
	var frame := Parts.new()
	frame.begin()
	# Lathe-profile bell shell (profile from the source, revolved 18 steps).
	var bell_shell := _lathe_mesh([
		Vector2(0.01, 0.162), Vector2(0.07, 0.13), Vector2(0.117, 0.07),
		Vector2(0.122, -0.035), Vector2(0.166, -0.126), Vector2(0.171, -0.158),
		Vector2(0.142, -0.16), Vector2(0.104, -0.057), Vector2(0.01, 0.07),
	], 18)

	var bells := MultiMeshInstance3D.new()
	bells.name = "seed-bells"
	bells.multimesh = MultiMesh.new()
	# Godot defaults MultiMesh to Transform2D; set_instance_transform() then fails
	# with "Can't set Transform3D on a Multimesh configured to use Transform2D".
	bells.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	bells.multimesh.mesh = bell_shell
	bells.multimesh.use_colors = true
	bells.multimesh.instance_count = 3
	var bell_mat := PainterlyMaterialFactory.create_solid_material(Color.WHITE, 0.05, false, 0.1)
	bells.material_override = bell_mat

	for i in range(3):
		var x := -1.77 + i * 0.515
		var y := 1.03 + i * 0.315
		var top := y + 0.39
		frame.rod(Vector3(x, -0.09, -0.25), Vector3(x, top, -0.25), 0.034, WOOD)
		frame.rod(Vector3(x, top, -0.25), Vector3(x, top, 0.05), 0.036, BRASS)
		frame.bead(Vector3(x, top, -0.25), 0.065)
		frame.rod(Vector3(x, top, 0.03), Vector3(x, y + 0.12, 0.03), 0.018, HONEY)
		frame.add_mesh(_torus_mesh(0.068, 0.015, 12), BRASS, Vector3(x, y + 0.188, 0.03))
		frame.add_mesh(_torus_mesh(0.166, 0.014, 18), HONEY, Vector3(x, y - 0.139, 0.03), Vector3(90, 0, 0))
		frame.rod(Vector3(x, y, 0.03), Vector3(x, y - 0.22, 0.03), 0.013, WOOD)
		frame.bead(Vector3(x, y - 0.205, 0.03), 0.044, HONEY)
		frame.add_mesh(_octa_scaled(0.065, Vector3(0.7, 1.65, 0.32)), Color("#64dccc"), Vector3(x, y - 0.345, 0.03))
		for dir in [-1.0, 1.0]:
			frame.add_mesh(_sphere_scaled(0.127, 0.044, 0.065),
				Color("#9cd468") if dir > 0.0 else LEAF,
				Vector3(x + dir * 0.095, top + 0.035, -0.23), Vector3(0, 0, dir * 29.8))
		bells.multimesh.set_instance_transform(i, Transform3D(Basis.IDENTITY, Vector3(x, y, 0.03)))
		bells.multimesh.set_instance_color(i, Color("#ffc365"))

	var frame_mi := MeshInstance3D.new()
	frame_mi.name = "seed-chime-branches"
	frame_mi.mesh = frame.finish()
	frame_mi.material_override = _enamel_paint()
	frame_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	prop.add_child(frame_mi)
	prop.add_child(bells)
	return bells


## 飞瀑花庭 rain canopy: a parasol of ten curved rain-leaves on a brass-banded
## wood stem with dew beads.
static func rain_canopy(prop: Node3D) -> void:
	var tree := Parts.new()
	tree.begin()
	tree.rod(Vector3(0, -2.14, 0), Vector3(0, 0.15, 0), 0.043, WOOD)
	for y in [-1.76, -0.32, 0.12]:
		tree.add_mesh(_cylinder_mesh(0.07, 0.07, 0.09, 12), BRASS, Vector3(0, y, 0))
	for i in range(10):
		var a := float(i) * 2.0 * PI / 10.0
		var co := cos(a)
		var si := sin(a)
		# Curved rain-leaf: sphere squashed & bent downward along local X.
		var leaf := _curved_leaf_mesh(0.62, 0.087, 0.34)
		tree.add_mesh(leaf, Color("#42977e") if i % 2 == 1 else Color("#77b86a"),
			Vector3(co * 0.48, 0.045, si * 0.48), Vector3(0, -rad_to_deg(a), -7.4))
		tree.rod(Vector3(0, -0.24, 0), Vector3(co * 0.91, -0.09, si * 0.91), 0.016, Color("#e3c379"))
		tree.rod(Vector3(co * 0.91, -0.09, si * 0.91), Vector3(co * 1.09, -0.19, si * 1.09), 0.012, HONEY)
		if i % 2 == 0:
			tree.bead(Vector3(co * 1.09, -0.218, si * 1.09), 0.038, Color("#a5eef0"))
	tree.bead(Vector3(0, 0.15, 0), 0.109, BRASS)
	tree.add_mesh(_octa_scaled(0.091, Vector3(0.8, 1.6, 0.8)), Color("#a2f1db"), Vector3(0, 0.305, 0))
	var mi := MeshInstance3D.new()
	mi.name = "rain-leaf-parasol"
	mi.mesh = tree.finish()
	mi.material_override = _enamel_paint()
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	prop.add_child(mi)


## 风羽台 wind dial: a quarter-arc brass dial with honey graduations on a wood
## post, plus a separate rotating wind-feather arrow child.
static func wind_dial(root: Node3D, prop: Node3D) -> void:
	var frame := Parts.new()
	frame.begin()
	frame.rod(Vector3(0, -1.95, -0.21), Vector3(0, 0.03, -0.21), 0.062, WOOD)
	for y in [-1.45, -1.39, -0.53, -0.46, 0.02]:
		frame.add_mesh(_cylinder_mesh(0.085, 0.085, 0.05, 12), BRASS, Vector3(0, y, -0.21))
	frame.add_mesh(_torus_quarter_mesh(0.78, 0.026, 34), BRASS, Vector3(0, 0, -0.12))
	for i in range(7):
		var a := float(i) * PI / 12.0
		var co := cos(a)
		var si := sin(a)
		frame.rod(Vector3(co * 0.73, si * 0.73, -0.12), Vector3(co * 0.85, si * 0.85, -0.12), 0.021, HONEY)
		frame.bead(Vector3(co * 0.84, si * 0.84, -0.12), 0.056 if i % 3 == 0 else 0.033, Color("#82dadd"))
	frame.rod(Vector3(0, 0, -0.22), Vector3(0, 0, 0.01), 0.099, BRASS)
	var dial := MeshInstance3D.new()
	dial.name = "wind-dial"
	dial.mesh = frame.finish()
	dial.material_override = _enamel_paint()
	dial.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	dial.position = prop.position
	root.add_child(dial)

	# Rotating wind-feather arrow (separate hinged part).
	var arrow := Parts.new()
	arrow.begin()
	arrow.rod(Vector3(-0.68, 0, 0), Vector3(0.73, 0, 0), 0.035, BRASS)
	arrow.add_mesh(_cone_mesh(0.125, 0.32, 6), HONEY, Vector3(0.63, 0, 0), Vector3(0, 0, -90))
	for side in [-1.0, 1.0]:
		for i in range(3):
			arrow.add_mesh(_octa_scaled(1.0, Vector3(0.2, 0.065, 0.04)),
				Color("#2dbbc6") if i % 2 == 1 else Color("#a4e6da"),
				Vector3(-0.65 + i * 0.14, side * 0.087, 0), Vector3(0, 0, -side * 35.0))
	arrow.add_mesh(_torus_mesh(0.13, 0.026, 20), BRASS, Vector3(0, 0, 0.06))
	arrow.bead(Vector3(0, 0, 0.07), 0.1, Color("#50d4d5"))
	var arrow_mi := MeshInstance3D.new()
	arrow_mi.name = "wind-feather"
	arrow_mi.mesh = arrow.finish()
	arrow_mi.material_override = _enamel_paint()
	arrow_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	prop.add_child(arrow_mi)


# ============================================================================
# Primitive mesh helpers
# ============================================================================
static func _enamel_paint() -> ShaderMaterial:
	## Warm enamel paint with vertex colours (relicPaint('enamel') analogue).
	return PainterlyMaterialFactory.create_solid_material(Color.WHITE, 0.042, false, 0.12)


static func _cylinder_mesh(top_r: float, bottom_r: float, height: float, sides: int) -> Mesh:
	var mesh := CylinderMesh.new()
	mesh.top_radius = top_r
	mesh.bottom_radius = bottom_r
	mesh.height = height
	mesh.radial_segments = sides
	return mesh


static func _cone_mesh(radius: float, height: float, sides: int) -> Mesh:
	var mesh := CylinderMesh.new()
	mesh.top_radius = 0.0
	mesh.bottom_radius = radius
	mesh.height = height
	mesh.radial_segments = sides
	return mesh


static func _sphere_scaled(rx: float, ry: float, rz: float) -> Mesh:
	var mesh := SphereMesh.new()
	mesh.radius = 1.0
	mesh.height = 2.0
	mesh.radial_segments = 8
	mesh.rings = 5
	var xf := Transform3D(Basis.from_scale(Vector3(rx, ry, rz)), Vector3.ZERO)
	return _transform_mesh(mesh, xf)


static func _octa_scaled(radius: float, scale: Vector3) -> ArrayMesh:
	# Octahedron via two square pyramids (flat shading kept).
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var top := Vector3(0, radius, 0) * scale
	var bottom := Vector3(0, -radius, 0) * scale
	var ring: Array[Vector3] = [Vector3(radius, 0, 0) * scale, Vector3(0, 0, radius) * scale,
		Vector3(-radius, 0, 0) * scale, Vector3(0, 0, -radius) * scale]
	for i in range(4):
		var a: Vector3 = ring[i]
		var b: Vector3 = ring[(i + 1) % 4]
		var n_top: Vector3 = (a + b + top).normalized()
		var n_bot: Vector3 = (a + b + bottom).normalized()
		st.set_normal(n_top); st.add_vertex(top)
		st.set_normal(n_top); st.add_vertex(a)
		st.set_normal(n_top); st.add_vertex(b)
		st.set_normal(n_bot); st.add_vertex(bottom)
		st.set_normal(n_bot); st.add_vertex(b)
		st.set_normal(n_bot); st.add_vertex(a)
	return st.commit()


static func _torus_mesh(major_r: float, minor_r: float, ring_sides: int) -> Mesh:
	var mesh := TorusMesh.new()
	mesh.inner_radius = major_r - minor_r
	mesh.outer_radius = major_r + minor_r
	mesh.rings = 5
	mesh.ring_segments = ring_sides
	return mesh


## Quarter-arc torus (wind dial frame): 90° sweep around Z.
static func _torus_quarter_mesh(major_r: float, minor_r: float, ring_sides: int) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var tube_sides := 7
	var steps := ring_sides / 4
	for i in range(steps):
		for j in range(tube_sides):
			for k_v in [Vector2i(0, 0), Vector2i(1, 0), Vector2i(0, 1), Vector2i(0, 1), Vector2i(1, 0), Vector2i(1, 1)]:
				var k: Vector2i = k_v
				var ai := i + k.x
				var aj := j + k.y
				var u := float(ai) / float(steps) * (PI * 0.5)
				var v := float(aj) / float(tube_sides) * TAU
				var center := Vector3(cos(u) * major_r, sin(u) * major_r, 0)
				var radial := Vector3(cos(u), sin(u), 0)
				var pos := center + radial * (cos(v) * minor_r) + Vector3(0, 0, sin(v) * minor_r)
				st.set_normal(radial * cos(v) + Vector3(0, 0, sin(v)))
				st.add_vertex(pos)
	return st.commit()


## Lathe revolution of a 2D profile (seed bell shell).
static func _lathe_mesh(profile: Array[Vector2], steps: int) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(steps):
		for p in range(profile.size() - 1):
			for k_v in [Vector2i(0, 0), Vector2i(1, 0), Vector2i(0, 1), Vector2i(0, 1), Vector2i(1, 0), Vector2i(1, 1)]:
				var k: Vector2i = k_v
				var p_idx := p + k.y
				var ai := i + k.x
				var u := float(ai) / float(steps) * TAU
				var pt: Vector2 = profile[mini(p_idx, profile.size() - 1)]
				var pos := Vector3(pt.x * sin(u), pt.y, pt.x * cos(u))
				st.set_normal(Vector3(sin(u), 0, cos(u)))
				st.add_vertex(pos)
	return st.commit()


## Curved rain-leaf: squashed sphere bent downward along local X (y -= 0.42 x²).
static func _curved_leaf_mesh(rx: float, ry: float, rz: float) -> ArrayMesh:
	var mesh := SphereMesh.new()
	mesh.radius = 1.0
	mesh.height = 2.0
	mesh.radial_segments = 14
	mesh.rings = 8
	var arrays := mesh.surface_get_arrays(0)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	for i in range(verts.size()):
		verts[i].y -= 0.42 * verts[i].x * verts[i].x
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var nrms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var idx: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	for i in range(verts.size()):
		st.set_normal(nrms[i])
		st.set_uv(Vector2.ZERO)
		st.add_vertex(verts[i] * Vector3(rx, ry, rz))
	for i in range(0, idx.size(), 3):
		st.add_index(idx[i])
		st.add_index(idx[i + 1])
		st.add_index(idx[i + 2])
	return st.commit()


static func _transform_mesh(mesh: Mesh, xf: Transform3D) -> ArrayMesh:
	var arrays := mesh.surface_get_arrays(0)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var nrms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var idx: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var normal_basis := xf.basis.inverse().transposed()
	for i in range(verts.size()):
		st.set_normal((normal_basis * nrms[i]).normalized())
		st.set_uv(Vector2.ZERO)
		st.add_vertex(xf * verts[i])
	for i in range(0, idx.size(), 3):
		st.add_index(idx[i])
		st.add_index(idx[i + 1])
		st.add_index(idx[i + 2])
	return st.commit()
