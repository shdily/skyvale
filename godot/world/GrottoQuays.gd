class_name GrottoQuays
extends RefCounted
## 1:1 port of `src/world/render/grottoQuays.ts` (191 lines) plus the grotto
## constants it imports from `painterly/reflectedPool.ts:19-21`.
##
## Three hand-laid quays inside the 溶洞 (SanctuaryCavern / 萤晶洞窟). The outer
## coping and piers stop outside the flyable gaps; bench and garden beds sit on
## the two shoulders outside the 33 m walking width.
##
## Source lines: outline (ts:7-18), grottoQuay (ts:22-75), createGardenStone
## (ts:79-116), lotusCage (ts:119-141), gardenApse (ts:145-191).

const GROTTO_HALF_WIDTH := 17.65
const GROTTO_RADIUS := 1.42
const GROTTO_DEPTHS: Array[float] = [13.85, 11.90, 15.87]
## Court centres along Z (reflectedPool.ts GROTTO_COURTS z column).
const GROTTO_COURTS_Z: Array[float] = [0.0, 27.4, 55.6]

## Masonry courses (ts:37-40): [inset, bottom, top].
const COURSES: Array[Array] = [
	[0.12, -4.0, -0.26],
	[0.02, -0.68, -0.43],
	[0.04, -3.21, -2.79],
	[0.0, -0.39, -0.008],
]
const COPING_BLOCKS := 24
const PIER_STATIONS := 5
const PIER_PITCH := 6.64
const SIDE_COPING_BLOCKS := 18
const CORNER_BLOCKS := 6

## Typed loop tables (Godot infers Variant from untyped array literals).
const _SIDES: Array[float] = [-1.0, 1.0]
const _LOTUS_HOOPS: Array[Vector3] = [Vector3(0.406, 0.0, 0.0), Vector3(0.293, -0.18, 0.0)]
const _APSE_Y: Array[float] = [0.65, 1.1, 5.32, 5.73]
const _APSE_RADII: Array[float] = [5.55, 6.72]

const WALL_TINT := Color(0.5529, 0.6039, 0.5922)
const TRIM_TINT := Color(0.7255, 0.7686, 0.7490)
const DECK_TINT := Color(0.5686, 0.6549, 0.6392)
const BRONZE_TINT := Color(0.6039, 0.4549, 0.2039)
const GLASS_TINT := Color(0.1804, 0.5608, 0.5882)


## ts:7-18 `outline`. A rounded rectangle in the XZ plane: the radius cuts only
## the strips outside the navigable rectangle.
static func outline(depth: float, inset: float) -> PackedVector2Array:
	var pts := PackedVector2Array()
	for i in range(4):
		var x := (1.0 if (i == 0 or i == 3) else -1.0) * (GROTTO_HALF_WIDTH - GROTTO_RADIUS)
		var z := (1.0 if i < 2 else -1.0) * (depth - GROTTO_RADIUS)
		for j in range(7):
			var a := (float(i) + float(j) / 6.0) * PI * 0.5
			pts.append(Vector2(
				x + cos(a) * (GROTTO_RADIUS - inset),
				z + sin(a) * (GROTTO_RADIUS - inset)
			))
	return pts


## Builds one quay's paving skin as a flat triangulated shape (ts:25-29).
static func build_paving(depth: float) -> ArrayMesh:
	var pts := outline(depth, 0.0)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	# Non-indexed fan from the centroid: the outline is convex enough for a clean
	# triangulation, and emitting three vertices per triangle keeps the surface a
	# whole number of triangles for `generate_normals`.
	var centre := Vector2.ZERO
	for p in pts:
		centre += p
	centre /= float(pts.size())
	var centre_v := Vector3(centre.x, 0.0, centre.y)
	for i in range(pts.size()):
		var a: Vector2 = pts[i]
		var b: Vector2 = pts[(i + 1) % pts.size()]
		for v in [centre_v, Vector3(a.x, 0.0, a.y), Vector3(b.x, 0.0, b.y)]:
			st.set_normal(Vector3.UP)
			st.set_uv(Vector2(v.x, v.z))
			st.add_vertex(v)
	st.generate_normals()
	return st.commit()


## ts:31-40. Extrudes the outline between two heights (a masonry course).
static func build_course(depth: float, inset: float, bottom: float, top: float) -> ArrayMesh:
	var pts := outline(depth, inset)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(pts.size()):
		var a: Vector2 = pts[i]
		var b: Vector2 = pts[(i + 1) % pts.size()]
		var v0 := Vector3(a.x, bottom, a.y)
		var v1 := Vector3(b.x, bottom, b.y)
		var v2 := Vector3(b.x, top, b.y)
		var v3 := Vector3(a.x, top, a.y)
		var n := (v1 - v0).cross(v3 - v0).normalized()
		for v in [v0, v1, v2, v0, v2, v3]:
			st.set_normal(n)
			st.set_uv(Vector2(v.x, v.z) * 0.25 + Vector2(v.y, 0.0) * 0.25)
			st.add_vertex(v)
	st.generate_normals()
	return st.commit()


## Builds the whole quay (paving + wall courses + coping + piers) as one
## ArrayMesh, matching the TS two-material merge with a single tint.
## Returns `{"mesh": ArrayMesh, "colliders": Array[Dictionary]}`.
static func build_quay(index: int, material: Material) -> Dictionary:
	var idx := clampi(index, 0, GROTTO_DEPTHS.size() - 1)
	var depth := GROTTO_DEPTHS[idx]
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	_append_mesh(st, build_paving(depth), DECK_TINT)
	for course_v in COURSES:
		var course: Array = course_v
		_append_mesh(st, build_course(depth, float(course[0]), float(course[1]), float(course[2])), WALL_TINT)

	# Coping, piers and corner radii (ts:46-68) — all boxes rotated about Y.
	var colliders: Array[Dictionary] = []
	var span := 2.0 * (GROTTO_HALF_WIDTH - GROTTO_RADIUS)
	for side in _SIDES:
		for j in range(COPING_BLOCKS):
			var x := span * ((float(j) + 0.5) / float(COPING_BLOCKS) - 0.5)
			_append_box(st, Vector3(x, -0.165, side * (depth - 0.035)),
				Vector3(span / float(COPING_BLOCKS) - 0.016, 0.36, 0.32), 0.0, TRIM_TINT)
		for i in range(-2, 3):
			var px := float(i) * PIER_PITCH
			var pz := side * (depth + 0.075)
			_append_box(st, Vector3(px, -1.89, pz), Vector3(0.86, 3.02, 0.47), 0.0, WALL_TINT)
			_append_box(st, Vector3(px, -0.59, pz), Vector3(1.06, 0.34, 0.68), 0.0, TRIM_TINT)
			_append_box(st, Vector3(px, -0.89, pz), Vector3(0.97, 0.25, 0.55), 0.0, TRIM_TINT)
			_append_box(st, Vector3(px, -2.54, pz), Vector3(1.16, 0.36, 0.73), 0.0, TRIM_TINT)
			colliders.append({"pos": Vector3(px, -1.89, pz), "size": Vector3(0.9, 3.1, 0.5)})
		var pitch := 2.0 * (depth - GROTTO_RADIUS) / float(SIDE_COPING_BLOCKS)
		for i in range(SIDE_COPING_BLOCKS):
			_append_box(st,
				Vector3(side * (GROTTO_HALF_WIDTH - 0.24), 0.078,
					-depth + GROTTO_RADIUS + (float(i) + 0.5) * pitch),
				Vector3(0.62, 0.26, pitch - 0.02), 0.0, TRIM_TINT)
		for end in _SIDES:
			for j in range(CORNER_BLOCKS):
				var a := (float(j) + 0.5) * PI / 12.0
				_append_box(st,
					Vector3(side * (GROTTO_HALF_WIDTH - GROTTO_RADIUS + GROTTO_RADIUS * cos(a)),
						-0.13,
						end * (depth - GROTTO_RADIUS + GROTTO_RADIUS * sin(a))),
					Vector3(0.35, 0.32, 0.37), -side * end * a, TRIM_TINT)

	# Walkable deck collider: one slab covering the whole quay footprint.
	colliders.append({"pos": Vector3.ZERO, "size": Vector3(GROTTO_HALF_WIDTH * 2.0, 0.5, depth * 2.0)})

	st.generate_normals()
	return {"mesh": st.commit(), "colliders": colliders, "depth": depth}


## ts:119-141 `lotusCage` — a chalice with overlapping hammered petals,
## not a hovering lens. Eight petals plus twohoops.
static func build_lotus_cage(petal_count: int = 8) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var n := maxi(3, petal_count)
	for k in range(n):
		var a := float(k) * PI / 4.0
		var sphere := SphereMesh.new()
		sphere.radius = 1.0
		sphere.height = 2.0
		sphere.radial_segments = 8
		sphere.rings = 6
		_append_mesh(st, sphere, BRONZE_TINT,
			Transform3D(Basis(Vector3.UP, a) * Basis(Vector3.RIGHT, 0.56), Vector3(0.0, 0.175, 0.345)))
	for hoop_v in _LOTUS_HOOPS:
		var hoop: Vector3 = hoop_v
		var torus := TorusMesh.new()
		torus.inner_radius = float(hoop.x) - 0.036
		torus.outer_radius = float(hoop.x) + 0.036
		torus.rings = 24
		torus.ring_segments = 6
		_append_mesh(st, torus, BRONZE_TINT,
			Transform3D(Basis(Vector3.RIGHT, PI * 0.5), Vector3(0.0, float(hoop.y), 0.0)))
	st.generate_normals()
	return st.commit()


## ts:145-191 `gardenApse` — the fan behind the arena repeats the lamp petals.
## All piers stand beyond the last walkable row, outside both the duel and the
## return gate.
static func build_apse(material: Material) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var center := 5.85
	var r := 6.17
	for side in _SIDES:
		for i in range(6):
			_append_box(st, Vector3(side * r, center - 0.7 - float(i) * 1.4, -57.36),
				Vector3(1.34, 1.39, 1.8), 0.0, WALL_TINT)
		for y_v in _APSE_Y:
			var y: float = float(y_v)
			_append_box(st, Vector3(side * r, y, -57.36), Vector3(1.86, 0.37, 2.17), 0.0, TRIM_TINT)
		_append_box(st, Vector3(side * r, 3.2, -56.44), Vector3(0.16, 3.82, 0.15), 0.0, BRONZE_TINT)
	# Annular wedges keep both mortar beds radial (21 voussoirs).
	for i in range(21):
		var a := (float(i) + 0.5) * PI / 21.0
		var box := BoxMesh.new()
		box.size = Vector3(1.4, 1.0, 1.85)
		_append_mesh(st, box, TRIM_TINT if i % 5 == 0 else WALL_TINT,
			Transform3D(Basis(Vector3.RIGHT, a), Vector3(0.0, center, -57.36)))
	for radius_v in _APSE_RADII:
		var radius: float = float(radius_v)
		var torus := TorusMesh.new()
		torus.inner_radius = float(radius) - 0.094
		torus.outer_radius = float(radius) + 0.094
		torus.rings = 48
		torus.ring_segments = 8
		_append_mesh(st, torus, BRONZE_TINT,
			Transform3D(Basis(), Vector3(0.0, center, -56.43)))
	var hub := TorusMesh.new()
	hub.inner_radius = 1.33 - 0.15
	hub.outer_radius = 1.33 + 0.15
	hub.rings = 40
	hub.ring_segments = 8
	_append_mesh(st, hub, BRONZE_TINT, Transform3D(Basis(), Vector3(0.0, center, -57.22)))
	for i in range(-4, 5):
		var pa := float(i) * 0.348
		var len := 4.16 - 0.23 * absf(float(i))
		var octa := PrismMesh.new()
		octa.size = Vector3(0.9, len, 0.44)
		_append_mesh(st, octa, BRONZE_TINT if i % 2 != 0 else GLASS_TINT,
			Transform3D(Basis(Vector3.RIGHT, pa), Vector3(0.0, center + 1.17 + len * 0.5, -57.22)))
	st.generate_normals()
	return st.commit()


## Accepts any `Mesh` (ArrayMesh or a PrimitiveMesh such as BoxMesh/SphereMesh):
## primitive surfaces are non-indexed and may omit normals or UVs, so every
## channel is read defensively.
static func _append_mesh(st: SurfaceTool, src: Mesh, tint: Color, tf: Transform3D = Transform3D.IDENTITY) -> void:
	if src == null or src.get_surface_count() == 0:
		return
	var arrays: Array = src.surface_get_arrays(0)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	if verts.is_empty():
		return
	var norms: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var uvs: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
	var indices_raw: Variant = arrays[Mesh.ARRAY_INDEX]
	var indices: PackedInt32Array = indices_raw if indices_raw is PackedInt32Array else PackedInt32Array()
	for i in range(verts.size()):
		if norms.size() == verts.size():
			st.set_normal((tf.basis * norms[i]).normalized())
		if uvs.size() == verts.size():
			st.set_uv(uvs[i])
		st.set_color(tint)
		st.add_vertex(tf.basis * verts[i] + tf.origin)
	if indices == null or indices.is_empty():
		for i in range(verts.size()):
			st.add_index(i)
	else:
		for i in range(indices.size()):
			st.add_index(indices[i])


static func _append_box(
	st: SurfaceTool, pos: Vector3, size: Vector3, yaw_rad: float, tint: Color
) -> void:
	var box := BoxMesh.new()
	box.size = size
	_append_mesh(st, box, tint,
		Transform3D(Basis(Vector3.UP, yaw_rad), pos))


## Places the three quays into the cavern cell with Jolt colliders.
static func build_node(parent: Node3D, origin: Vector3, material: Material) -> Node3D:
	var root := Node3D.new()
	root.name = "GrottoQuays"
	parent.add_child(root)
	for i in range(GROTTO_DEPTHS.size()):
		var built := build_quay(i, material)
		var center_z := GROTTO_COURTS_Z[i] if i < GROTTO_COURTS_Z.size() else 0.0
		var mi := MeshInstance3D.new()
		mi.name = "GrottoQuay_%d" % i
		mi.mesh = built["mesh"]
		if material != null:
			mi.material_override = material
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		mi.position = origin + Vector3(0.0, 0.0, center_z)
		root.add_child(mi)

		var body := StaticBody3D.new()
		body.name = "GrottoQuayColliders_%d" % i
		body.collision_layer = 1
		body.collision_mask = 0
		root.add_child(body)
		for c_v in built["colliders"]:
			var c: Dictionary = c_v
			var col := CollisionShape3D.new()
			var sb := BoxShape3D.new()
			sb.size = c["size"]
			col.shape = sb
			col.position = origin + Vector3(0.0, 0.0, center_z) + (c["pos"] as Vector3)
			body.add_child(col)
	return root