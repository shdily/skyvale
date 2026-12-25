class_name PetPlumage
extends RefCounted
## Pet plumage / feathered-body builder — ported from src/world/nodes/PetPlumage.ts.
##
## One baked vertex-coloured mesh per moving part: tapered sphere plumes are
## merged with SurfaceTool so a whole pet body (or wing) renders in 1 draw call.
## Also provides the two reference assemblies from the source:
##   - meadow_sprite  (mob-chrono-bug / mob-imbalance-swarm / default meadow pet)
##   - night_guardian (the violet-cored guardian of the last tide)

const SLICES := 16
const RINGS := 12


## Accumulates tapered, vertex-coloured sphere plumes and bakes them into a
## single ArrayMesh. Mirrors the PetPlumage class (add / bake).
class PlumageBatch:
	var _verts: PackedVector3Array = PackedVector3Array()
	var _colors: PackedColorArray = PackedColorArray()
	var _normals: PackedVector3Array = PackedVector3Array()

	var _index_runs: Array[PackedInt32Array] = []

	## Adds one plume: unit sphere scaled by `size`, tapered along local Y by
	## `taper`, shaded 0.88→1.10 by height, rotated by `rotation` (degrees),
	## moved to `at`. Appends to the running merge buffer.
	func add(color: Color, at: Vector3, size: Vector3,
			rotation_deg: Vector3 = Vector3.ZERO, taper: float = 0.0) -> void:
		var rows := RINGS
		var cols := SLICES
		var base := _verts.size()
		var rot := Basis.from_euler(Vector3(
			deg_to_rad(rotation_deg.x), deg_to_rad(rotation_deg.y), deg_to_rad(rotation_deg.z)))
		for r in range(rows + 1):
			var phi := float(r) / float(rows) * PI
			for c in range(cols + 1):
				var theta := float(c) / float(cols) * TAU
				var dir := Vector3(sin(phi) * sin(theta), cos(phi), sin(phi) * cos(theta))
				var h := dir.y
				var width := 1.0 - taper * h
				var local := Vector3(dir.x * width * size.x, h * size.y, dir.z * width * size.z)
				var shade := 0.88 + 0.22 * h
				_verts.append(rot * local + at)
				_colors.append(Color(color.r * shade, color.g * shade, color.b * shade))
				_normals.append((rot * dir).normalized())
		# Stitch quads (two triangles per cell) as an index run over the grid.
		for r in range(rows):
			for c in range(cols):
				var i00 := base + r * (cols + 1) + c
				var i01 := i00 + 1
				var i10 := i00 + cols + 1
				var i11 := i10 + 1
				_index_runs.append(PackedInt32Array([i00, i10, i01, i01, i10, i11]))

	func is_empty() -> bool:
		return _verts.is_empty()

	func part_count() -> int:
		return _index_runs.size()

	## Merges every accumulated plume into ONE ArrayMesh (vertex-coloured).
	func bake_mesh() -> ArrayMesh:
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		for run_v in _index_runs:
			var run: PackedInt32Array = run_v
			for i in range(run.size()):
				var vi := run[i]
				st.set_color(_colors[vi])
				st.set_normal(_normals[vi])
				st.set_uv(Vector2.ZERO)
				st.add_vertex(_verts[vi])
		return st.commit()


## Meadow sprite assembly (meadowSprite in the source). id selects the palette:
##   mob-chrono-bug → blue/cyan | mob-imbalance-swarm → plum/amber | default → rose.
## Returns the two wing MeshInstances (hinged parts keep local pivots).
static func meadow_sprite(id: String, root: Node3D, paint: Material) -> Array[MeshInstance3D]:
	var bug := id == "mob-chrono-bug"
	var bee := id == "mob-imbalance-swarm"
	var back := Color("#297aaa") if bug else (Color("#613851") if bee else Color("#bd456d"))
	var coat := Color("#65e0dc") if bug else (Color("#ffb638") if bee else Color("#ff8370"))
	var milk := Color("#fff1cb")
	var ink := Color("#271f41")
	var honey := Color("#ffca57")

	var fur := PlumageBatch.new()
	fur.add(back, Vector3(0, -0.1, -0.18), Vector3(1.74, 1.41, 1.52), Vector3.ZERO, 0.11)
	fur.add(coat, Vector3(0, 0.05, 0.27), Vector3(1.7, 1.39, 1.38), Vector3.ZERO, 0.16)
	fur.add(milk, Vector3(0, -0.49, 0.74), Vector3(1.38, 0.97, 1.07))

	var fins: Array[MeshInstance3D] = []
	for s: float in [-1.0, 1.0]:
		var fin := PlumageBatch.new()
		if bee or bug:
			fin.add(Color("#bcf6ff"), Vector3(s * 0.62, 0.62, -0.14), Vector3(0.49, 1.19, 0.16), Vector3(0, 0, -s * 43.6), -0.26)
			fin.add(Color("#67bcca"), Vector3(s * 0.72, -0.04, -0.13), Vector3(0.76, 0.35, 0.14), Vector3(0, 0, s * 9.2))
			fur.add(ink, Vector3(s * 0.61, 1.39, 0.27), Vector3(0.057, 0.57, 0.06), Vector3(0, 0, -s * 29.3))
			fur.add(honey, Vector3(s * 0.88, 1.91, 0.27), Vector3(0.17, 0.17, 0.17))
			fur.add(ink, Vector3(s * 1.47, -0.08, -0.07), Vector3(0.32, 0.92, 0.94))
		else:
			var fin_cols := [back, coat, honey]
			for i in range(3):
				fin.add(fin_cols[i], Vector3(s * (0.52 - i * 0.08), 0.29 - 0.31 * i, 0),
					Vector3(0.27, 0.94 - i * 0.14, 0.18), Vector3(0, 0, -s * (47.5 + i * 23.5)), 0.5)
			fur.add(back, Vector3(s * 0.66, 1.16, 0.11), Vector3(0.42, 0.81, 0.34), Vector3(-22.9, 0, -s * 28.1), 0.44)
			fur.add(honey, Vector3(s * 0.68, 1.22, 0.32), Vector3(0.26, 0.52, 0.18), Vector3(-22.9, 0, -s * 28.1), 0.4)
		var wing := _bake_to(fin, root, paint)
		wing.position = Vector3(s * 1.39, 0.05, -0.12)
		fins.append(wing)
		fur.add(back, Vector3(s * 0.67, -1.26, 0.21), Vector3(0.46, 0.32, 0.75), Vector3(8.6, s * 17.8, 0))
		fur.add(milk, Vector3(s * 0.69, -0.04, 1.02), Vector3(0.82, 0.77, 0.67))
		fur.add(ink, Vector3(s * 0.73, 0.075, 1.59), Vector3(0.27, 0.36, 0.16), Vector3(0, s * 16.6, 0))
		fur.add(Color("#558698"), Vector3(s * 0.74, -0.085, 1.69), Vector3(0.17, 0.11, 0.052))
		fur.add(Color.WHITE, Vector3(s * 0.73 - 0.07, 0.19, 1.736), Vector3(0.09, 0.096, 0.046))
		fur.add(Color("#ff927b"), Vector3(s * 1.08, -0.25, 1.54), Vector3(0.21, 0.089, 0.06), Vector3(0, s * 27.5, 0))
		fur.add(ink, Vector3(s * 0.083, -0.27, 1.795), Vector3(0.11, 0.036, 0.033), Vector3(0, 0, s * 14.9))
		fur.add(honey, Vector3(s * 0.28, 0.89, 1.37), Vector3(0.09, 0.18, 0.068), Vector3(33.8, 0, -s * 25.2))
	fur.add(milk, Vector3(0, 0.97, 1.32), Vector3(0.135, 0.27, 0.11), Vector3(-38.4, 0, 0), 0.46)
	_bake_to(fur, root, paint)
	return fins


## Night guardian assembly (nightGuardian): violet-cored tide guardian with a
## feathered mantle facing the active partner. Returns the two wing meshes.
static func night_guardian(parent: Node3D) -> Array[MeshInstance3D]:
	var midnight := Color("#33234e")
	var amethyst := Color("#71478f")
	var iris := Color("#a878d1")
	var cream := Color("#fff0c3")
	var gilt := Color("#e7a449")
	var ink := Color("#211537")

	var mask := PlumageBatch.new()
	mask.add(midnight, Vector3(0, 0.86, -0.45), Vector3(4.14, 5.29, 3.13), Vector3.ZERO, -0.16)
	mask.add(amethyst, Vector3(0, 3.36, 0.94), Vector3(4.66, 3.54, 3.72))
	mask.add(gilt, Vector3(0, 3.61, 4.99), Vector3(0.66, 1.19, 0.73), Vector3(9.7, 0, 0), -0.53)
	mask.add(Color("#fbe392"), Vector3(0, 6.3, 3.1), Vector3(0.62, 1.26, 0.52), Vector3(4.0, 0, 0), 0.4)

	var wings: Array[MeshInstance3D] = []
	for s: float in [-1.0, 1.0]:
		# Crown, facial disc, eye socket, iris, pupil, catchlight.
		mask.add(midnight, Vector3(s * 3.46, 5.43, 0.9), Vector3(1.32, 3.08, 1.45), Vector3(-16.0, 0, -s * 37.9), 0.55)
		mask.add(gilt, Vector3(s * 3.6, 6.1, 1.9), Vector3(0.61, 2.26, 0.72), Vector3(-15.5, 0, -s * 37.3), 0.49)
		mask.add(cream, Vector3(s * 1.98, 3.48, 3.43), Vector3(2.33, 2.12, 1.47), Vector3(0, s * 18.3, -s * 12.6))
		mask.add(ink, Vector3(s * 1.86, 3.68, 4.51), Vector3(1.49, 1.38, 0.82), Vector3(0, s * 15.5, 0))
		mask.add(Color("#ffb736"), Vector3(s * 1.84, 3.61, 5.00), Vector3(1.06, 1.11, 0.55))
		mask.add(ink, Vector3(s * 1.69, 3.72, 5.44), Vector3(0.46, 0.78, 0.23))
		mask.add(Color("#fffceb"), Vector3(s * 1.9, 4.07, 5.6), Vector3(0.23, 0.24, 0.14))
		mask.add(midnight, Vector3(s * 2.1, 4.98, 4.63), Vector3(2.5, 0.43, 0.71), Vector3(0, s * 16.6, s * 20.1))
		mask.add(gilt, Vector3(s * 2.1, 5.35, 4.44), Vector3(2.37, 0.24, 0.56), Vector3(0, s * 18.3, s * 20.6))
		for j in range(3):
			var col := iris if j == 1 else amethyst
			mask.add(col, Vector3(s * (2.3 + 0.44 * j), 0.37 - 0.83 * j, 2.22 - 0.34 * j),
				Vector3(0.93, 2.45, 0.86), Vector3(-11.5, 0, s * 39.0), -0.65)
		var wing_batch := PlumageBatch.new()
		# Tips sweep back beyond the short coverts; rotate about the shoulder.
		for i in range(6):
			var x := s * (1.08 + 0.87 * i)
			var y := 0.2 * float(i) - 0.88
			wing_batch.add(midnight if i % 2 == 1 else Color("#493572"), Vector3(x, y, -i * 0.53),
				Vector3(1.0, 3.47 - 0.17 * i, 1.32), Vector3(33.2, 0, s * (6.3 + 9.7 * i)), -0.72)
			wing_batch.add(amethyst if i % 2 == 1 else iris, Vector3(x, y + 0.88, 0.77 - i * 0.53),
				Vector3(1.07, 1.92 - 0.08 * i, 1.21), Vector3(27.5, 0, s * (9.2 + 9.7 * i)), -0.39)
			wing_batch.add(gilt, Vector3(x, y + 1.7, 1.32 - i * 0.53), Vector3(0.76, 0.38, 0.66))
		var feathers := _bake_to(wing_batch, parent, _default_paint())
		feathers.position = Vector3(s * 2.65, 1.4, -0.47)
		wings.append(feathers)
	_bake_to(mask, parent, _default_paint())
	return wings


static func _bake_to(batch: PlumageBatch, parent: Node3D, paint: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = batch.bake_mesh()
	mi.material_override = paint
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	parent.add_child(mi)
	return mi


static func _default_paint() -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.roughness = 0.85
	return mat